/** Skin depth & AC resistance — calculator definition (inputs, solve-for, report). DOM-free. */

import { brent } from '@/core/calc/solve';
import { type CalcDef, type CalcReport, type ErrorDetailItem, type GraphSpec, type ResultItem, type TableSpec, InputError, errorReport, failReport } from '@/core/calc/types';
import type { FieldSpec } from '@/core/form/form';
import { si } from '@/core/units';
import { U_LEN, U_LEN_PCB, U_THICK, withDefault } from '@/core/unitsets';
import { awgDiameterM } from '@/physics/awg';
import {
  EPS0, MU0, type ReturnPath, depthForShare, dowell, dowellDelta, freqForDepth, jProfile, layerRatio, onsetDepth, rhoAt, rhoZeroTemp, shareWithin, skinDepth, wireRatioAnnulus, wireRatioSeries, wireZRatio,
} from './model';

export const ID = 'rf/skin-effect';
const OZ = 34.79e-6;
const MIL = 25.4e-6;

export type Solve = 'delta' | 'fDelta' | 'fRatio' | 'x' | 'fShare';
export type Conductor = 'wire' | 'trace';

/**
 * One material model for both conductors: resistivity at 20 °C, its temperature coefficient, and the relative
 * permeability. Copper: IEC 60028. Aluminium 1350: IEC 60889 (61.0 % IACS). Pure metals: CRC Handbook,
 * resistivity of the elements at 293 K (α₂₀ from the same table’s 273–300 K values). Alloys: ASM Handbook
 * conductivity; their tempco is not tabulated there, so α₂₀ = 0 (the 20 °C value is used at any temperature,
 * and the page says so). μr of nickel and steel is a typical small-signal value and very uncertain.
 */
export const MATERIALS: Record<string, { label: string; rho20: number; alpha: number; mur: number } | null> = {
  cu: { label: 'Copper, annealed (IACS)', rho20: 1 / 58e6, alpha: 0.00393, mur: 1 },
  ag: { label: 'Silver', rho20: 1.587e-8, alpha: 0.0038, mur: 1 },
  au: { label: 'Gold', rho20: 2.214e-8, alpha: 0.0037, mur: 1 },
  al: { label: 'Aluminium, pure', rho20: 2.65e-8, alpha: 0.0044, mur: 1 },
  al1350: { label: 'Aluminium 1350 (61 % IACS)', rho20: 2.8264e-8, alpha: 0.00403, mur: 1 },
  al6061: { label: 'Aluminium 6061-T6', rho20: 4.0e-8, alpha: 0, mur: 1 },
  brass: { label: 'Brass 70/30 (C26000)', rho20: 6.16e-8, alpha: 0, mur: 1 },
  ss304: { label: 'Stainless steel 304', rho20: 72e-8, alpha: 0, mur: 1 },
  ni: { label: 'Nickel (μr ≈ 100)', rho20: 6.93e-8, alpha: 0.0056, mur: 100 },
  steel: { label: 'Low-carbon steel (μr ≈ 100)', rho20: 1 / 7.0e6, alpha: 0, mur: 100 },
  custom: null,
};
const ALLOY_NO_TEMPCO = new Set(['al6061', 'brass', 'ss304', 'steel']);

const AWG = [8, 10, 12, 14, 16, 18, 20, 22, 24, 26, 28, 30, 32, 34, 36, 38, 40];
const COPPER: Record<string, number | null> = { '0.5': 0.5 * OZ, '1': OZ, '2': 2 * OZ, '3': 3 * OZ, custom: null };
const COPPER_LABEL: Record<string, string> = { '0.5': '½ oz (17 µm)', '1': '1 oz (35 µm)', '2': '2 oz (70 µm)', '3': '3 oz (105 µm)', custom: 'Custom' };

export const U_F: Record<string, number> = { MHz: 1e6, GHz: 1e9, kHz: 1e3, Hz: 1, mHz: 1e-3, THz: 1e12 };
export const U_DEPTH: Record<string, number> = { 'µm': 1e-6, nm: 1e-9, mm: 1e-3, mil: 25.4e-6, m: 1 };
export const U_RHO: Record<string, number> = { 'µΩ·cm': 1e-8, 'nΩ·m': 1e-9 };

export interface SkinState {
  solveFor: Solve;
  conductor: Conductor;
  f: number;
  fUnit: string;
  delta: number;
  deltaUnit: string;
  ratio: number;
  material: string;
  rho20: number;
  rho20Unit: string;
  alpha: number;
  mur: number;
  tc: number;
  gauge: string;
  d: number;
  dUnit: string;
  len: number;
  lenUnit: string;
  copper: string;
  t: number;
  tUnit: string;
  w: number;
  wUnit: string;
  ret: ReturnPath;
  model: 'layer' | 'dowell';
  x: number;
  xUnit: string;
  shareOf: 'current' | 'loss';
  /** share within x, in percent */
  p: number;
}

/** Copper AWG 18 at 1 MHz, 1 m, 20 °C (the round-wire page’s defaults); trace values ready for a switch. */
export const defaults = (): SkinState => ({
  solveFor: 'delta',
  conductor: 'wire',
  f: 1e6,
  fUnit: 'MHz',
  delta: 66.085e-6,
  deltaUnit: 'µm',
  ratio: 4,
  material: 'cu',
  rho20: 1 / 58e6,
  rho20Unit: 'µΩ·cm',
  alpha: 0.00393,
  mur: 1,
  tc: 20,
  gauge: '18',
  d: awgDiameterM(18),
  dUnit: 'mm',
  len: 1,
  lenUnit: 'm',
  copper: '1',
  t: OZ,
  tUnit: 'oz',
  w: 0.3e-3,
  wUnit: 'mm',
  ret: 'one',
  model: 'layer',
  x: 5e-6,
  xUnit: 'µm',
  shareOf: 'current',
  p: 90,
});

const F_MIN = 1e-3;
const F_MAX = 1e13;
const X_MIN = 10e-9;
const X_MAX = 10e-3;
const isWire = (_s: unknown, r: Record<string, any>) => r.conductor !== 'trace';
const isTrace = (_s: unknown, r: Record<string, any>) => r.conductor === 'trace';
const fSolve = (s: string) => s === 'fDelta' || s === 'fRatio' || s === 'fShare';

const fields: FieldSpec[] = [
  {
    kind: 'section',
    title: 'Conductor',
    fields: [
      {
        kind: 'select',
        key: 'conductor',
        label: 'Conductor',
        options: [
          { value: 'wire', label: 'Round wire' },
          { value: 'trace', label: 'PCB trace' },
        ],
        // the AC/DC ratio of a wire and of a trace are different quantities: analyse the new conductor
        apply: (_v, s) => (s.solveFor = 'delta'),
        help: 'Round wire: the exact Bessel-function solution. PCB trace: a rectangle with the return current in a plane on one or both sides.',
      },
      { kind: 'select', key: 'gauge', label: 'Wire gauge', visible: isWire, options: [...AWG.map((n) => ({ value: String(n), label: `AWG ${n}` })), { value: 'custom', label: 'Custom' }], apply: (v, s) => { if (v !== 'custom') s.d = awgDiameterM(Number(v)); }, help: 'Solid wire diameter from ASTM B258: d = 0.005 in · 92^((36 − n)/39).' },
      { kind: 'number', key: 'd', symbol: 'd', label: 'Wire diameter', visible: isWire, units: U_LEN_PCB, unitKey: 'dUnit', min: 0.1e-6, max: 1, help: 'Diameter of a solid round wire. Stranded and litz wire behave differently (proximity effect between strands).', limitNote: 'From a 0.1 µm bonding filament to a 1 m bar; outside that the page’s round-wire model is not useful.' },
      { kind: 'number', key: 'len', symbol: 'ℓ', label: 'Wire length', visible: isWire, units: withDefault(U_LEN, 'm'), unitKey: 'lenUnit', min: 0, max: 1e7, help: 'For the total resistance; 0 shows per-metre values only.', limitNote: 'A length cannot be negative; 10 000 km is beyond any single wire.' },
      { kind: 'select', key: 'copper', label: 'Copper weight', visible: isTrace, options: Object.keys(COPPER).map((k) => ({ value: k, label: COPPER_LABEL[k] })), apply: (v, s) => { const t = COPPER[v]; if (t != null) s.t = t; }, help: 'Copper weight in ounces per square foot; 1 oz = 34.79 µm.' },
      { kind: 'number', key: 't', symbol: 'T', label: 'Copper thickness', visible: isTrace, units: U_THICK, unitKey: 'tUnit', min: 1e-6, max: 1e-3, help: 'Finished copper thickness.', limitNote: 'Board copper runs from about 5 µm to a few hundred µm.' },
      { kind: 'number', key: 'w', symbol: 'W', label: 'Trace width', visible: isTrace, units: U_LEN_PCB, unitKey: 'wUnit', min: 10e-6, max: 0.1, help: 'Finished trace width. Only the narrow-trace warning and the no-plane model use it.', limitNote: 'From a 10 µm fine line to a 100 mm pour.' },
      {
        kind: 'select', key: 'ret', label: 'Return path', visible: isTrace,
        options: [
          { value: 'one', label: 'Plane on one side' },
          { value: 'both', label: 'Planes both sides' },
          { value: 'none', label: 'No nearby plane' },
        ],
        apply: (_v, s) => { if (s.solveFor === 'fRatio') s.solveFor = 'delta'; },
        help: 'Where the return current flows: the trace current gathers on the face toward a plane (microstrip), on both broad faces between two planes (stripline), or round the whole perimeter with no plane nearby.',
      },
      {
        kind: 'select', key: 'model', label: 'R_ac model', visible: isTrace,
        options: [
          { value: 'layer', label: 'Uniform δ layer' },
          { value: 'dowell', label: 'Exact 1-D (Dowell)' },
        ],
        apply: (_v, s) => { if (s.solveFor === 'fRatio') s.solveFor = 'delta'; },
        help: 'Uniform layer: the current is uniform in one skin depth under each carrying face (the estimate the trace-resistance page uses). Exact 1-D: the field solution across the copper thickness (Dowell). They differ by at most 8.6 %, at δ = T.',
      },
    ],
  },
  {
    kind: 'section',
    title: 'Material',
    fields: [
      {
        kind: 'select', key: 'material', label: 'Metal',
        options: Object.keys(MATERIALS).map((k) => ({ value: k, label: MATERIALS[k]?.label ?? 'Custom' })),
        apply: (v, s) => { const m = MATERIALS[v]; if (m) { s.rho20 = m.rho20; s.alpha = m.alpha; s.mur = m.mur; } },
        help: 'Fills the resistivity, tempco and permeability. Copper: IEC 60028; aluminium 1350: IEC 60889; pure metals: CRC Handbook; alloys: ASM Handbook. The permeability of nickel and steel varies widely with alloy, field and frequency.',
      },
      { kind: 'number', key: 'rho20', symbol: 'ρ₂₀', label: 'Resistivity at 20 °C', units: U_RHO, unitKey: 'rho20Unit', unitFamily: 'none', min: 1e-9, max: 1e-3, help: 'Annealed copper 1.7241 µΩ·cm (58 MS/m). Poor conductors (graphite, resistive alloys) are accepted; the page warns when the good-conductor formula no longer holds.', limitNote: 'No metal conducts better than about 1.6 µΩ·cm (silver); above 0.1 Ω·m (σ below 1 kS/m) a material is not a conductor in the sense of this page.' },
      { kind: 'number', key: 'alpha', symbol: 'α₂₀', label: 'Tempco at 20 °C', suffix: '/°C', min: 0, max: 0.01, help: 'Temperature coefficient of resistance referred to 20 °C; copper 0.00393 /°C.', limitNote: 'Pure metals lie between about 0.003 and 0.007 /°C; a negative value would mean a semiconductor.' },
      { kind: 'number', key: 'mur', symbol: 'μᵣ', label: 'Relative permeability', min: 1, max: 1e5, help: '1 for copper, aluminium, gold, silver and austenitic stainless steel. Iron, nickel and most steels are ferromagnetic: tens to thousands, falling at high frequency.', limitNote: 'Below 1 would be diamagnetic beyond any metal; above 100 000 only special alloys at low field.' },
      { kind: 'number', key: 'tc', symbol: 'T_c', label: 'Temperature', suffix: '°C', min: -200, max: 500, help: 'Conductor temperature; sets the resistivity through the tempco.', limitNote: 'The linear law is only checked from −50 to +300 °C for copper; −200 to 500 °C is the most the page accepts.' },
    ],
  },
  {
    kind: 'section',
    title: 'Frequency & skin depth',
    fields: [
      {
        kind: 'number', key: 'f', symbol: 'f', label: 'Frequency', units: U_F, unitKey: 'fUnit', unitFamily: 'none', solvable: true, min: F_MIN, max: F_MAX,
        solvedWhen: (_s, r) => fSolve(r.solveFor),
        onSolve: (_s, r) => {
          if (r.solveFor === 'x' && !(r.p > 1e-4 && r.p < 99.9999)) r.p = 90;
          r.solveFor = r.solveFor === 'x' ? 'fShare' : 'fDelta';
        },
        help: 'Frequency of the sinusoidal current. For a digital edge use the knee frequency 0.5/t_r (Johnson & Graham). Solved for a skin depth, an AC/DC ratio or a share.',
        limitNote: 'Below 1 mHz the current is DC for any conductor; above 10 THz the classical conductivity model has long stopped working.',
      },
      {
        kind: 'number', key: 'delta', symbol: 'δ', label: 'Skin depth', units: U_DEPTH, unitKey: 'deltaUnit', solvable: true, min: 0.1e-9, max: 10,
        solvedWhen: (_s, r) => r.solveFor !== 'fDelta',
        onSolve: (_s, r) => (r.solveFor = 'delta'),
        onUnsolve: (_s, r) => (r.solveFor = 'fDelta'),
        help: 'Depth at which the current density has fallen to 1/e (37 %). Calculated; ◎ makes it a target and solves the frequency.',
        limitNote: 'From 0.1 nm to 10 m covers every metal from 1 mHz to 10 THz.',
      },
      {
        kind: 'number', key: 'ratio', symbol: 'R_ac/R_dc', label: 'AC/DC resistance', solvable: true, min: 1, max: 1e10,
        solvedWhen: (_s, r) => r.solveFor !== 'fRatio',
        onSolve: (_s, r) => (r.solveFor = 'delta'),
        onUnsolve: (_s, r) => {
          // a ratio of exactly 1 (DC) has no frequency: start from “where does R double”
          if (!(r.ratio > 1 + 1e-9)) r.ratio = 2;
          r.solveFor = 'fRatio';
        },
        help: 'Ratio of the AC to the DC resistance. Calculated; ◎ makes it a target and solves the frequency at which the resistance reaches it.',
        limitNote: 'The AC resistance is never below the DC value; 10¹⁰ is beyond any conductor in the range of this page.',
      },
      {
        kind: 'number', key: 'x', symbol: 'x', label: 'Depth from surface', visible: isTrace, units: U_DEPTH, unitKey: 'xUnit', solvable: true, min: X_MIN, max: X_MAX,
        solvedWhen: (_s, r) => r.solveFor === 'x',
        onSolve: (_s, r) => {
          // the share written back by an analysis can be 0 or 100 % (or round to it): no depth holds that, start from 90 %
          if (!(r.p > 1e-4 && r.p < 99.9999)) r.p = 90;
          r.solveFor = 'x';
        },
        help: 'Depth below the copper surface for the share below (plating thickness, roughness, a damaged layer). Solved as the depth that holds the share.',
        limitNote: 'From 10 nm (a flash plating) to 10 mm (far deeper than any trace).',
      },
      { kind: 'select', key: 'shareOf', label: 'Share of', visible: isTrace, options: [{ value: 'current', label: 'Current (|J|)' }, { value: 'loss', label: 'Loss (|J|², heat)' }], apply: (_v, s) => { if (s.solveFor === 'x' || s.solveFor === 'fShare') s.solveFor = 'delta'; }, help: 'Current: share of the current density magnitude. Loss: share of the dissipated power, which falls twice as fast with depth.' },
      {
        kind: 'number', key: 'p', symbol: 'p', label: 'Share within x', visible: isTrace, suffix: '%', solvable: true, min: 0, max: 100,
        solvedWhen: (_s, r) => r.solveFor !== 'x' && r.solveFor !== 'fShare',
        onSolve: (_s, r) => (r.solveFor = 'delta'),
        onUnsolve: (_s, r) => {
          if (!(r.p > 0 && r.p < 100)) r.p = 90;
          r.solveFor = 'x';
        },
        help: 'Share of the current (or loss) that lies within depth x of the surface, for a conductor much thicker than δ. As a target, the page solves the depth (or with ◎ on f, the frequency).',
        limitNote: 'A share is between 0 and 100 %.',
      },
    ],
  },
];

// ── formatting
const fLen = (m: number) => si(m, 'm', 4);
function num(x: number, d = 4): string {
  if (x === 0 || !Number.isFinite(x)) return String(x);
  const a = Math.abs(x);
  if (a >= 1e5 || a < 1e-3) {
    const e = Math.floor(Math.log10(a));
    const s = x.toFixed(Math.max(0, d - 1 - e));
    return s.includes('.') ? s.replace(/0+$/, '').replace(/\.$/, '') : s;
  }
  return String(+x.toPrecision(d));
}
/** A share in percent, readable near 0 and 100 % without e-notation. */
export function pct(p: number): string {
  if (!(p > 0)) return '0 %';
  if (p >= 100) return '100 %';
  if (p > 99.9999) return '> 99.9999 %';
  if (p > 99) return `${p.toFixed(Math.min(6, Math.max(2, 1 - Math.floor(Math.log10(100 - p))))).replace(/0+$/, '').replace(/\.$/, '')} %`;
  if (p < 1e-4) return '< 0.0001 %';
  return `${num(p, 4)} %`;
}
const degC = (x: number) => `${num(x, 4).replace('-', '−')} °C`;

const NAME: Record<string, string> = { f: 'Frequency', delta: 'Skin depth', ratio: 'AC/DC resistance', rho20: 'Resistivity at 20 °C', alpha: 'Tempco at 20 °C', mur: 'Relative permeability', tc: 'Temperature', d: 'Wire diameter', len: 'Wire length', t: 'Copper thickness', w: 'Trace width', x: 'Depth from surface', p: 'Share within x' };
const DELTA_IS = 'At frequency f the current in a good conductor crowds toward the surface, falling to 1/e within the skin depth:';
const DELTA_EQ = { eq: 'δ = √(ρ / (π f μ₀ μᵣ))' };

function stop(s: SkinState, msg: string, detail: ErrorDetailItem[]): CalcReport {
  return failReport(ID, msg, detail, { solveFor: s.solveFor });
}

export function compute(st: SkinState): CalcReport {
  try {
    return run(st);
  } catch (err) {
    return { ...errorReport(ID, err), solveFor: st.solveFor };
  }
}

interface Ctx {
  rho: number;
  mur: number;
}

function run(st: SkinState): CalcReport {
  const wire = st.conductor === 'wire';
  if (st.conductor !== 'wire' && st.conductor !== 'trace') throw new InputError(`Unknown conductor choice “${String(st.conductor)}”.`, ['Choose a round wire or a PCB trace.']);
  const nums = ['f', 'delta', 'ratio', 'rho20', 'alpha', 'mur', 'tc', ...(wire ? ['d', 'len'] : ['t', 'w', 'x', 'p'])] as (keyof SkinState & keyof typeof NAME)[];
  for (const k of nums) if (typeof st[k] !== 'number' || !Number.isFinite(st[k] as number)) throw new InputError(`${NAME[k]} is not a number.`, [`${NAME[k]} needs a finite number, such as 1M, 35u or 90.`]);
  const solve = st.solveFor;
  const valid: Solve[] = wire ? ['delta', 'fDelta', 'fRatio'] : ['delta', 'fDelta', 'fRatio', 'x', 'fShare'];
  if (!valid.includes(solve)) throw new InputError(`Unknown solve-for choice “${String(solve)}” for a ${wire ? 'round wire' : 'PCB trace'}.`, ['Click ◎ beside the frequency, the skin depth, the AC/DC ratio or (for a trace) the depth or the share to choose what to solve for.']);
  if (!wire) {
    if (st.ret !== 'one' && st.ret !== 'both' && st.ret !== 'none') throw new InputError(`Unknown return-path choice “${String(st.ret)}”.`, ['Pick the return path from the list: a plane on one side, planes on both sides, or no plane nearby.']);
    if (st.model !== 'layer' && st.model !== 'dowell') throw new InputError(`Unknown R_ac model “${String(st.model)}”.`, ['Pick the uniform δ layer or the exact 1-D (Dowell) model.']);
    if (st.shareOf !== 'current' && st.shareOf !== 'loss') throw new InputError(`Unknown share choice “${String(st.shareOf)}”.`, ['Pick the share of the current or of the loss.']);
  }
  if (!(st.rho20 > 0)) throw new InputError('Resistivity at 20 °C must be more than 0.', ['Every metal has some resistance: annealed copper is 1.7241 µΩ·cm. With zero resistivity the skin depth would be zero and no field would enter the metal.']);
  if (st.alpha < 0) throw new InputError('Tempco at 20 °C cannot be negative.', ['Metals get more resistive as they warm: copper’s coefficient is 0.00393 /°C. Enter 0 to ignore the temperature.']);
  if (!(st.mur >= 1)) throw new InputError(`Relative permeability (${num(st.mur)}) cannot be less than 1.`, ['Metals are either non-magnetic (μᵣ = 1: copper, aluminium, gold) or ferromagnetic (μᵣ well above 1: iron, nickel, steel). The diamagnetism of copper changes μᵣ by about 10⁻⁵ and is negligible.']);
  if (wire && !(st.d > 0)) throw new InputError('Wire diameter must be more than 0.', ['The resistance is that of a round wire of diameter d. Enter the wire diameter, or pick a gauge.']);
  if (wire && st.len < 0) throw new InputError('Wire length cannot be negative.', ['Enter the wire length, or 0 to show the per-metre values only.']);
  if (!wire && !(st.t > 0)) throw new InputError('Copper thickness must be more than 0.', ['The current flows through the copper. Enter the finished copper thickness, such as 35 µm (1 oz).']);
  if (!wire && !(st.w > 0)) throw new InputError('Trace width must be more than 0.', ['Enter the finished trace width.']);
  if (!(rhoAt(st.rho20, st.alpha, st.tc) > 0)) {
    const tz = rhoZeroTemp(st.alpha);
    throw new InputError(`The temperature (${degC(st.tc)}) is below ${degC(tz)}, where the linear resistivity law reaches zero.`, [
      'The resistivity is taken from a straight-line law, ρ(T) = ρ₂₀ × (1 + α₂₀ × (T − 20 °C)), which is good to about 2 % from −50 °C to +300 °C for copper.',
      `With a tempco of ${st.alpha} /°C the line reaches zero at ${degC(tz)}; a real metal keeps some resistance down to absolute zero. Use a warmer temperature or a smaller tempco.`,
    ]);
  }
  if (!fSolve(solve) && !(st.f > 0)) throw new InputError('Frequency must be more than 0.', [DELTA_IS, DELTA_EQ, 'At DC (f = 0) the skin depth is infinite and the current is uniform. Enter the frequency of the current.']);
  if (solve === 'fDelta' && !(st.delta > 0)) throw new InputError('The skin-depth target must be more than 0.', [DELTA_IS, DELTA_EQ, 'A skin depth of 0 would need an infinite frequency. Enter the depth you want, such as 2 µm.']);
  if (solve === 'fRatio' && !(st.ratio > 1)) throw new InputError('The AC/DC resistance target must be more than 1.', ['The skin effect can only raise the resistance above its DC value, and it reaches exactly the DC value only at DC (f = 0), where there is no frequency to give. Enter a ratio above 1, such as 2 (where the resistance has doubled).']);
  if (!wire && solve !== 'x' && !(st.x > 0)) throw new InputError('Depth from surface must be more than 0.', ['The share is measured from the copper surface down to depth x. Enter a depth, such as the plating thickness, or click ◎ to solve for it.']);
  if (!wire && (solve === 'x' || solve === 'fShare') && !(st.p > 0 && st.p < 100))
    throw new InputError(st.p >= 100 ? 'The share target must be less than 100 %.' : 'The share target must be more than 0 %.', [
      'The current density falls exponentially below the surface, so 100 % of it is reached only at infinite depth (or infinite frequency), and 0 % only at zero depth:',
      { eq: 'p = 1 − e^(−x/δ)   (current),   p = 1 − e^(−2x/δ)   (loss)' },
      'Enter a share such as 90 % or 99 %.',
    ]);

  const s: SkinState = { ...st };
  const rho = rhoAt(s.rho20, s.alpha, s.tc);
  const ctx: Ctx = { rho, mur: s.mur };
  const dAt = (f: number) => skinDepth(rho, f, s.mur);
  const fRange = `${si(F_MIN, 'Hz')} to ${si(F_MAX, 'Hz')}`;
  const fail = (what: string, f: number, detail: ErrorDetailItem[]) =>
    stop(s, `The ${what} would need a frequency of ${f > F_MAX ? 'more than' : 'less than'} ${si(f > F_MAX ? F_MAX : F_MIN, 'Hz')}.`, [...detail, `This page accepts ${fRange}. ${f > F_MAX ? 'Choose a larger target' : 'Choose a smaller target'} or check its unit.`]);

  // ── solve the frequency
  const ratioAt = (f: number) => (wire ? wireZRatio(s.d / 2 / dAt(f)).re : traceRatios(s, dAt(f)).active);
  if (solve === 'fDelta') {
    const f = freqForDepth(rho, s.delta, s.mur);
    if (!(f >= F_MIN && f <= F_MAX)) return fail(`skin depth of ${fLen(s.delta)}`, f, [DELTA_IS, DELTA_EQ, `In this metal (ρ = ${num(rho / 1e-8, 4)} µΩ·cm, μᵣ = ${num(s.mur)}) a skin depth of ${fLen(s.delta)} occurs at ${si(f, 'Hz', 4)}.`]);
    s.f = f;
  } else if (solve === 'fRatio') {
    // Mode-switch harness: from a state whose ratio is within ~1e-13 of 1 (a 0.1 µm wire at 1 MHz: ratio − 1 ≈ (a/δ)⁴/48),
    // the stored ratio carries only a few significant digits of (ratio − 1), so the frequency solved back from it is off
    // by a percent or so (“roundtrip” medium flag). That is double precision, not the model; real targets are ≥ 1.001.
    // Typed extremes (a 0.1 µm wire, ratio ÷ 10, share 0 or 100 %) report their own errors (“error-after-edit”), as §5a asks.
    const lo = ratioAt(F_MIN);
    const hi = ratioAt(F_MAX);
    if (s.ratio > hi) return fail(`AC/DC resistance of ${num(s.ratio)}`, Infinity, [`The resistance rises with frequency, but at ${si(F_MAX, 'Hz')} this ${wire ? 'wire' : 'trace'} reaches only ${num(hi)} times its DC value.`]);
    if (s.ratio < lo) return fail(`AC/DC resistance of ${num(s.ratio)}`, 0, [`Even at ${si(F_MIN, 'Hz')} this ${wire ? 'wire' : 'trace'} is already at ${num(lo, 12)} times its DC value.`]);
    s.f = Math.exp(brent((u) => ratioAt(Math.exp(u)) - s.ratio, Math.log(F_MIN), Math.log(F_MAX), 1e-13));
  } else if (solve === 'fShare') {
    // share within x grows with frequency (δ shrinks): δ for the share, then f
    const dNeed = (s.x * (s.shareOf === 'current' ? 1 : 2)) / -Math.log1p(-s.p / 100);
    const f = freqForDepth(rho, dNeed, s.mur);
    if (!(f >= F_MIN && f <= F_MAX)) return fail(`share of ${pct(s.p)} within ${fLen(s.x)}`, f, [DELTA_IS, DELTA_EQ, `${num(s.p)} % of the ${s.shareOf === 'current' ? 'current' : 'loss'} lies within ${fLen(s.x)} when the skin depth is ${fLen(dNeed)}, which this metal reaches at ${si(f, 'Hz', 4)}.`]);
    s.f = f;
  }
  const delta = dAt(s.f);
  if (solve === 'x') {
    const x = depthForShare(s.p / 100, delta, s.shareOf);
    if (!(x >= X_MIN && x <= X_MAX))
      return stop(s, `A share of ${pct(s.p)} would need a depth of ${x > X_MAX ? 'more than 10 mm' : 'less than 10 nm'}.`, [
        `The ${s.shareOf === 'current' ? 'current density' : 'loss density'} falls ${s.shareOf === 'current' ? 'as e^(−x/δ)' : 'as e^(−2x/δ)'} below the surface; with δ = ${fLen(delta)} the share of ${num(s.p)} % lies within ${fLen(x)}.`,
        { eq: s.shareOf === 'current' ? 'x = −δ × ln(1 − p)' : 'x = −(δ/2) × ln(1 − p)' },
        `This page accepts depths from 10 nm to 10 mm. ${x > X_MAX ? 'Use a smaller share or a higher frequency.' : 'Use a larger share or a lower frequency.'}`,
      ]);
    s.x = x;
  }
  return wire ? wireReport(s, ctx, delta) : traceReport(s, ctx, delta);
}

/** Uniform-layer and Dowell R_ac/R_dc of the trace, and the one the model option selects. */
function traceRatios(s: SkinState, delta: number): { layer: number; dowell: number; active: number } {
  const layer = layerRatio(s.w, s.t, delta, s.ret);
  const dw = dowell(dowellDelta(s.t, delta, s.ret));
  return { layer, dowell: dw, active: s.model === 'dowell' ? dw : layer };
}

const item = (key: string, label: string, value: number, unit: string, display: string, extra: Partial<ResultItem> = {}): ResultItem => ({ key, label, value, unit, display, ...extra });

function common(s: SkinState, ctx: Ctx, delta: number, warnings: string[], notes: string[]) {
  const omegaEps = 2 * Math.PI * s.f * EPS0;
  if (s.mur > 1) warnings.push(`μᵣ = ${num(s.mur)}: the metal is ferromagnetic. Its permeability depends strongly on the alloy, the field strength and the frequency (it falls toward 1 at high frequency), so the skin depth and AC resistance are estimates.`);
  if (1 / ctx.rho / omegaEps < 100) warnings.push(`σ/(ωε₀) = ${num(1 / ctx.rho / omegaEps, 3)} is below 100: the material is not a good conductor at this frequency and the skin-depth formula underestimates δ.`);
  if (s.f > 100e9) warnings.push('Above about 100 GHz surface roughness, the anomalous skin effect and carrier relaxation raise the real loss: treat the classical skin depth and resistance as lower bounds.');
  if (ALLOY_NO_TEMPCO.has(s.material) && s.alpha === 0 && Math.abs(s.tc - 20) > 0.5) notes.push(`No tempco is given for ${MATERIALS[s.material]!.label}; its 20 °C resistivity is used at ${degC(s.tc)}.`);
  if (s.f < 1) notes.push(`At ${si(s.f, 'Hz', 3)} the current is effectively DC: the skin depth (${fLen(delta)}) is far larger than any ordinary conductor.`);
}

function wireReport(s: SkinState, ctx: Ctx, delta: number): CalcReport {
  const warnings: string[] = [];
  const notes: string[] = [];
  common(s, ctx, delta, warnings, notes);
  const a = s.d / 2;
  const x = a / delta;
  const z = wireZRatio(x);
  const ratio = z.re;
  const rs = ctx.rho / delta;
  const rdc = ctx.rho / (Math.PI * a * a);
  const omega = 2 * Math.PI * s.f;
  const lInt = (z.im * rdc) / omega;
  const lIntDc = (MU0 * s.mur) / (8 * Math.PI);
  const ann = wireRatioAnnulus(x);
  const ser = x >= 2 ? wireRatioSeries(x) : null;
  if (x < 1) notes.push(`The radius is smaller than the skin depth (a/δ = ${num(x, 3)}): the current is nearly uniform and R_ac ≈ R_dc.`);
  notes.push('Isolated straight solid wire, local conductivity (good-conductor) model; no proximity effect from a return conductor or neighbouring turns. Stranded and litz wire differ.');
  if (s.solveFor === 'delta') s.delta = delta;
  if (s.solveFor !== 'fRatio') s.ratio = ratio;

  const solve = s.solveFor;
  const results: ResultItem[] = [];
  const fIt = item('f', 'Frequency', s.f, 'Hz', si(s.f, 'Hz', 4), { symbol: 'f', solved: true, primary: true, note: solve === 'fDelta' ? 'for the skin depth' : 'for the AC/DC ratio' });
  if (fSolve(solve)) results.push(fIt);
  results.push(
    item('delta', 'Skin depth', delta, 'm', fLen(delta), { symbol: 'δ', primary: true, solved: solve !== 'fDelta', note: `${num(delta / MIL, 4)} mil${solve === 'fDelta' ? ' · target' : ''}` }),
    item('rs', 'Surface resistance', rs, 'Ω', `${si(rs, 'Ω', 4)}/□`, { symbol: 'R_s', primary: true, note: 'ρ/δ, a thick conductor' }),
    item('ratio', 'AC/DC resistance', ratio, '', num(ratio, 6), { symbol: 'R_ac/R_dc', primary: true, solved: solve !== 'fRatio', note: `exact (Bessel) · a/δ = ${num(x, 4)}${solve === 'fRatio' ? ' · target' : ''}` }),
  );
  const G1 = 'Plating / sheet thickness';
  const G2 = 'Round wire per metre';
  const G3 = 'Approximations';
  results.push(
    item('t3', '3δ: |J| down to 5 %', 3 * delta, 'm', fLen(3 * delta), { symbol: '3δ', group: G1, note: 'a slab this thick has R_s about 0.34 % high' }),
    item('t5', '5δ: |J| down to 0.7 %', 5 * delta, 'm', fLen(5 * delta), { symbol: '5δ', group: G1, note: 'R_s within about 0.013 % of a thick conductor' }),
    item('rdcPer', 'DC resistance', rdc, 'Ω/m', `${si(rdc, 'Ω', 4)}/m`, { symbol: "R'_dc", group: G2, note: `at ${degC(s.tc)}` }),
    item('racPer', 'AC resistance', rdc * ratio, 'Ω/m', `${si(rdc * ratio, 'Ω', 4)}/m`, { symbol: "R'_ac", group: G2 }),
    item('lInt', 'Internal inductance', lInt, 'H/m', `${si(lInt, 'H', 4)}/m`, { symbol: "L'_int", group: G2, note: `${si(lIntDc, 'H', 3)}/m at DC (μ/8π)` }),
    item('aOverDelta', 'Radius / skin depth', x, '', num(x, 4), { symbol: 'a/δ', group: G2 }),
    item('sigma', 'Conductivity at T_c', 1 / ctx.rho, 'S/m', si(1 / ctx.rho, 'S/m', 4), { symbol: 'σ', group: G2, note: `${num(ctx.rho / 1e-8, 5)} µΩ·cm at ${degC(s.tc)}` }),
    item('annulus', 'One-δ annulus', ann, '', num(ann, 5), { symbol: 'R_ac/R_dc', group: G3, note: `${num((ann / ratio - 1) * 100, 3)} % vs exact` }),
    item('series', 'Large-wire series', ser ?? NaN, '', ser == null ? '—' : num(ser, 6), { symbol: 'R_ac/R_dc', group: G3, note: ser == null ? 'needs a ≥ 2δ' : `${num((ser / ratio - 1) * 100, 3)} % vs exact` }),
  );
  if (ser == null) results[results.length - 1].value = null;
  if (s.len > 0) {
    const G4 = `Over ℓ = ${fLen(s.len)}`;
    results.push(
      item('rdc', 'DC resistance', rdc * s.len, 'Ω', si(rdc * s.len, 'Ω', 4), { symbol: 'R_dc', group: G4 }),
      item('rac', 'AC resistance', rdc * ratio * s.len, 'Ω', si(rdc * ratio * s.len, 'Ω', 4), { symbol: 'R_ac', group: G4 }),
    );
  }
  const mat = MATERIALS[s.material]?.label ?? 'Custom metal';
  return {
    calc: ID,
    ok: true,
    solveFor: solve,
    results,
    graphs: wireGraphs(s, ctx, delta, ratio),
    tables: [],
    warnings,
    notes,
    summary: `${mat} · round wire d = ${fLen(s.d)}${s.gauge !== 'custom' ? ` (AWG ${s.gauge})` : ''} · ${si(s.f, 'Hz', 4)} · ${degC(s.tc)}`,
    details: { rho: ctx.rho, delta, ratio, x, rs, lInt, solved: { f: s.f, delta, ratio } },
  };
}

const logspace = (a: number, b: number, n: number) => Array.from({ length: n }, (_, k) => a * (b / a) ** (k / (n - 1)));

function wireGraphs(s: SkinState, ctx: Ctx, delta: number, ratio: number): GraphSpec[] {
  const a = s.d / 2;
  const fA = freqForDepth(ctx.rho, a, s.mur); // δ = a
  const lo = Math.max(F_MIN, Math.min(s.f, fA) / 100);
  const hi = Math.min(F_MAX, Math.max(s.f, fA) * 100);
  const fs = [...logspace(lo, hi, 160), s.f].sort((p, q) => p - q);
  const ds = fs.map((f) => skinDepth(ctx.rho, f, s.mur));
  const ex = ds.map((d) => wireZRatio(a / d).re);
  const big = fs.filter((_, k) => a / ds[k] >= 2);
  return [
    {
      id: 'delta-f',
      title: 'Skin depth vs frequency',
      x: { label: 'Frequency', unit: 'Hz', log: true },
      y: [{ id: 'd', label: 'Skin depth', unit: 'm', log: true }],
      series: [{ label: 'δ', x: fs, y: ds, axis: 'd', width: 2.2, color: '#1f4e5f' }],
      hlines: [{ value: a, label: `radius ${fLen(a)}`, axis: 'd', color: '#c47b17', dash: [5, 3] }],
      vlines: [{ value: s.f, label: `f = ${si(s.f, 'Hz', 3)}`, color: '#9a8f7a' }],
      markers: [{ x: s.f, y: delta, axis: 'd', label: fLen(delta) }],
    },
    {
      id: 'ratio-f',
      title: 'R_ac/R_dc vs frequency',
      x: { label: 'Frequency', unit: 'Hz', log: true },
      y: [{ id: 'r', label: 'R_ac / R_dc', unit: '', log: true }],
      series: [
        { label: 'Exact (Bessel)', x: fs, y: ex, axis: 'r', width: 2.4, color: '#1f4e5f' },
        { label: 'One-δ annulus', x: fs, y: ds.map((d) => wireRatioAnnulus(a / d)), axis: 'r', width: 1.3, color: '#c47b17', dash: [5, 3] },
        ...(big.length > 1 ? [{ label: 'Large-wire series', x: big, y: big.map((f) => wireRatioSeries(a / skinDepth(ctx.rho, f, s.mur))), axis: 'r', width: 1.3, color: '#6b5b95', dash: [2, 3] }] : []),
      ],
      vlines: [
        { value: s.f, label: `f = ${si(s.f, 'Hz', 3)}`, color: '#9a8f7a' },
        { value: fA, label: `δ = a at ${si(fA, 'Hz', 3)}`, color: '#4f8a8b', dash: [3, 3] },
      ],
      markers: [{ x: s.f, y: ratio, axis: 'r', label: num(ratio, 4) }],
      legend: 'below',
    },
  ];
}

function traceReport(s: SkinState, ctx: Ctx, delta: number): CalcReport {
  const warnings: string[] = [];
  const notes: string[] = [];
  common(s, ctx, delta, warnings, notes);
  const solve = s.solveFor;
  const rs = traceRatios(s, delta);
  const share = shareWithin(s.x, delta, s.shareOf) * 100;
  if (solve !== 'x' && solve !== 'fShare') s.p = share;
  if (solve === 'delta') s.delta = delta;
  if (solve !== 'fRatio') s.ratio = rs.active;
  const used = 1 / rs.active;
  const rdcPer = ctx.rho / (s.w * s.t);
  const fOn = freqForDepth(ctx.rho, onsetDepth(s.w, s.t, s.ret), s.mur);
  if (s.t < 3 * delta && s.x < s.t) warnings.push(`The copper is only ${num(s.t / delta, 3)} skin depths thick: the share within x is the thick-conductor figure and only approximate here. The AC/DC ratio accounts for the thickness.`);
  if (s.w < 4 * delta && rs.active > 1.05) warnings.push(`The trace is only ${num(s.w / delta, 3)} skin depths wide: current crowding at the edges makes both R_ac models rough.`);
  if (s.tc < -50) warnings.push(`At ${degC(s.tc)} the linear resistivity law is outside its range of about 2 % (−50 to +300 °C).`);
  if (s.x >= s.t) notes.push(`The depth x (${fLen(s.x)}) is deeper than the copper (${fLen(s.t)}): the share is the thick-conductor figure; in this trace all the current is within T.`);
  if (delta < 3e-6 && rs.active > 1.5) notes.push('With δ under 3 µm the foil roughness (typically 0.5–2 µm rms) adds loss that neither model includes; see the trace-width calculator for a roughness factor.');
  notes.push(`R_ac models: ${s.model === 'dowell' ? 'exact 1-D field solution across the thickness (Dowell)' : 'current uniform in one skin depth under each carrying face'}; edge crowding, the return conductor and roughness are ignored, so real microstrip is within some tens of percent.`);

  const results: ResultItem[] = [];
  const shareIt = item('p', `Share of the ${s.shareOf} within x`, share, '%', pct(share), { symbol: 'p', solved: solve !== 'x' && solve !== 'fShare', note: `x = ${fLen(s.x)} · x/δ = ${num(s.x / delta, 4)}` });
  if (solve === 'x') results.push(item('x', 'Depth from surface', s.x, 'm', fLen(s.x), { symbol: 'x', solved: true, primary: true, note: `holds ${pct(s.p)} of the ${s.shareOf}` }));
  else if (fSolve(solve)) results.push(item('f', 'Frequency', s.f, 'Hz', si(s.f, 'Hz', 4), { symbol: 'f', solved: true, primary: true, note: solve === 'fDelta' ? 'for the skin depth' : solve === 'fRatio' ? 'for the AC/DC ratio' : `${pct(s.p)} within ${fLen(s.x)}` }));
  else results.push({ ...shareIt, primary: true });
  results.push(
    item('delta', 'Skin depth', delta, 'm', fLen(delta), { symbol: 'δ', primary: true, solved: solve !== 'fDelta', note: `δ/T = ${num(delta / s.t, 4)}` }),
    item('used', 'Copper carrying current', used * 100, '%', pct(used * 100), { symbol: 'R_dc/R_ac', primary: true, note: 'share of the cross-section the current effectively uses' }),
    item('ratio', 'AC/DC resistance', rs.active, '', num(rs.active, 5), { symbol: 'R_ac/R_dc', primary: true, solved: solve !== 'fRatio', note: `${s.model === 'dowell' ? 'exact 1-D' : 'uniform layer'}${solve === 'fRatio' ? ' · target' : ''}` }),
  );
  if (solve === 'x' || fSolve(solve)) results.push({ ...shareIt, group: 'Skin depth' });
  const G1 = 'Skin depth';
  const G2 = 'Trace resistance';
  results.push(
    item('xOverDelta', 'Depth / skin depth', s.x / delta, '', num(s.x / delta, 4), { symbol: 'x/δ', group: G1 }),
    item('rs', 'Surface resistance', ctx.rho / delta, 'Ω', `${si(ctx.rho / delta, 'Ω', 4)}/□`, { symbol: 'R_s', group: G1, note: 'ρ/δ, a thick conductor' }),
    item('fOnset', 'Skin effect sets in', fOn, 'Hz', si(fOn, 'Hz', 3), { symbol: 'f_δ', group: G1, note: s.ret === 'one' ? 'δ = T: one face carries the current' : s.ret === 'both' ? 'δ = T/2: both faces carry it' : 'δ = half the smaller side' }),
    item('rho', 'Resistivity at T_c', ctx.rho, 'Ω·m', `${num(ctx.rho / 1e-8, 5)} µΩ·cm`, { symbol: 'ρ', group: G1, note: `${degC(s.tc)} · σ = ${si(1 / ctx.rho, 'S/m', 4)}` }),
    item('ratioLayer', 'R_ac/R_dc, uniform layer', rs.layer, '', num(rs.layer, 5), { symbol: 'R_ac/R_dc', group: G2 }),
    item('ratioDowell', 'R_ac/R_dc, exact 1-D', rs.dowell, '', num(rs.dowell, 5), { symbol: 'R_ac/R_dc', group: G2, note: `Δ = ${num(dowellDelta(s.t, delta, s.ret), 4)}` }),
    item('tEq', 'Equivalent thickness', s.t * used, 'm', fLen(s.t * used), { symbol: 'T_eq', group: G2, note: 'copper thickness the AC current uses' }),
    item('rdcPer', 'DC resistance', rdcPer, 'Ω/m', `${si(rdcPer * 1e-3, 'Ω', 4)}/mm`, { symbol: "R'_dc", group: G2 }),
    item('racPer', 'AC resistance', rdcPer * rs.active, 'Ω/m', `${si(rdcPer * rs.active * 1e-3, 'Ω', 4)}/mm`, { symbol: "R'_ac", group: G2 }),
    item('sheetDc', 'Sheet resistance, DC', ctx.rho / s.t, 'Ω', `${si(ctx.rho / s.t, 'Ω', 4)}/□`, { symbol: 'R_□', group: G2, note: `at f: ${si((ctx.rho / s.t) * rs.active, 'Ω', 4)}/□` }),
  );

  const depths: [string, number][] = [['δ', delta], ['2δ', 2 * delta], ['3δ', 3 * delta], ['5δ', 5 * delta], ['x', s.x], ['T', s.t]];
  const table: TableSpec = {
    id: 'shares',
    title: 'Share within depth',
    columns: [{ key: 'at', label: 'Depth', align: 'left' }, { key: 'depth', label: 'Depth', unit: 'm' }, { key: 'current', label: 'Current |J|', unit: '%' }, { key: 'loss', label: 'Loss |J|²', unit: '%' }],
    rows: depths.map(([n, d]) => ({ at: n, depth: d, current: shareWithin(d, delta, 'current') * 100, loss: shareWithin(d, delta, 'loss') * 100 })),
    display: depths.map(([n, d]) => ({ at: n, depth: fLen(d), current: pct(shareWithin(d, delta, 'current') * 100), loss: pct(shareWithin(d, delta, 'loss') * 100) })),
    note: `Thick-conductor (half-space) values. In this ${fLen(s.t)} trace all the current is within T.`,
  };
  const mat = MATERIALS[s.material]?.label ?? 'Custom metal';
  return {
    calc: ID,
    ok: true,
    solveFor: solve,
    results,
    graphs: traceGraphs(s, ctx, delta, share, rs.active),
    tables: [table],
    warnings,
    notes,
    summary: `${mat} · ${fLen(s.w)} × ${fLen(s.t)} trace, ${s.ret === 'one' ? 'plane on one side' : s.ret === 'both' ? 'planes both sides' : 'no plane'} · ${si(s.f, 'Hz', 4)} · ${degC(s.tc)}`,
    details: { rho: ctx.rho, delta, share, ratioLayer: rs.layer, ratioDowell: rs.dowell, ratio: rs.active, used: used * 100, solved: { f: s.f, delta, ratio: rs.active, x: s.x, p: share } },
  };
}

function traceGraphs(s: SkinState, ctx: Ctx, delta: number, share: number, ratio: number): GraphSpec[] {
  const fOn = freqForDepth(ctx.rho, onsetDepth(s.w, s.t, s.ret), s.mur);
  const lo = Math.max(F_MIN, Math.min(s.f, fOn) / 100);
  const hi = Math.min(F_MAX, Math.max(s.f, fOn) * 300);
  const fs = [...logspace(lo, hi, 160), s.f].sort((p, q) => p - q);
  const ds = fs.map((f) => skinDepth(ctx.rho, f, s.mur));
  const rr = ds.map((d) => traceRatios(s, d));
  const target = s.solveFor === 'x' || s.solveFor === 'fShare';
  const zMax = Math.min(s.t, 6 * delta);
  const zs = Array.from({ length: 121 }, (_, k) => (zMax * k) / 120);
  const prof = zs.map((z) => jProfile(z, s.t, delta, s.ret));
  const zLines = [
    ...(delta < s.t ? [{ value: delta, label: `δ = ${fLen(delta)}`, color: '#4f8a8b', dash: [3, 3] }] : []),
    ...(s.x < zMax ? [{ value: s.x, label: `x = ${fLen(s.x)}`, color: '#9a8f7a' }] : []),
  ];
  return [
    {
      id: 'share-f',
      title: 'Share vs frequency',
      subtitle: `within x = ${fLen(s.x)}; copper used by the current`,
      x: { label: 'Frequency', unit: 'Hz', log: true },
      y: [{ id: 'p', label: 'Share', unit: '%', includeZero: true, max: 100 }],
      series: [
        { label: `${s.shareOf === 'current' ? 'Current' : 'Loss'} within x`, x: fs, y: ds.map((d) => shareWithin(s.x, d, s.shareOf) * 100), axis: 'p', width: 2.4, color: '#1f4e5f' },
        { label: 'Copper carrying current', x: fs, y: rr.map((r) => 100 / r.active), axis: 'p', width: 1.6, color: '#c47b17' },
      ],
      hlines: target ? [{ value: s.p, label: `target ${pct(s.p)}`, axis: 'p', color: '#8b1e1e', dash: [5, 4] }] : [],
      vlines: [{ value: s.f, label: `f = ${si(s.f, 'Hz', 3)}`, color: '#9a8f7a' }],
      markers: [{ x: s.f, y: share, axis: 'p', label: pct(share) }, { x: s.f, y: 100 / ratio, axis: 'p', label: pct(100 / ratio) }],
      legend: 'below',
    },
    {
      id: 'ratio-f',
      title: 'R_ac/R_dc vs frequency',
      x: { label: 'Frequency', unit: 'Hz', log: true },
      y: [{ id: 'r', label: 'R_ac / R_dc', unit: '', log: true }],
      series: [
        { label: 'Uniform δ layer', x: fs, y: rr.map((r) => r.layer), axis: 'r', width: s.model === 'layer' ? 2.4 : 1.3, color: '#1f4e5f', ...(s.model === 'layer' ? {} : { dash: [5, 3] }) },
        { label: 'Exact 1-D (Dowell)', x: fs, y: rr.map((r) => r.dowell), axis: 'r', width: s.model === 'dowell' ? 2.4 : 1.3, color: '#c47b17', ...(s.model === 'dowell' ? {} : { dash: [5, 3] }) },
      ],
      vlines: [
        { value: fOn, label: `onset ${si(fOn, 'Hz', 3)}`, color: '#6b5b95', dash: [3, 3] },
        { value: s.f, label: `f = ${si(s.f, 'Hz', 3)}`, color: '#9a8f7a' },
      ],
      markers: [{ x: s.f, y: ratio, axis: 'r', label: num(ratio, 4) }],
      legend: 'below',
    },
    {
      id: 'j-depth',
      title: 'Current density vs depth',
      subtitle: `into the ${s.ret === 'one' ? 'face toward the plane' : 'copper from a carrying face'}`,
      x: { label: 'Depth into the copper', unit: 'm' },
      y: [{ id: 'j', label: '|J| / |J_surface|', unit: '', includeZero: true }],
      series: [
        { label: 'Thick conductor e^(−z/δ)', x: zs, y: prof.map((p) => p.thick), axis: 'j', width: 1.4, color: '#9a8f7a', dash: [5, 3] },
        { label: `This ${fLen(s.t)} trace (1-D)`, x: zs, y: prof.map((p) => p.slab), axis: 'j', width: 2.4, color: '#1f4e5f' },
      ],
      vlines: zLines,
      legend: 'below',
    },
  ];
}

/** Solved depths in mil read badly (0.0002 mil): keep imperial but pick mil or in, readable. */
function fitImperial(st: Record<string, any>, key: string, unitKey: string) {
  if (st[unitKey] !== 'mil' || !(st[key] > 0)) return;
  const m = st[key] / MIL;
  if (m >= 0.1 && m < 1e4) return;
  st[unitKey] = m < 0.1 ? 'µm' : 'mm';
}

export const def: CalcDef<SkinState> = {
  id: ID,
  version: '0.1.1',
  method:
    'Skin depth δ = √(ρ/(πfμ₀μᵣ)) and R_s = ρ/δ (Ramo–Whinnery–Van Duzer §3.16); ρ linear in temperature. Round wire: exact internal impedance (z/2)·J₀(z)/J₁(z), z = (1−j)a/δ (Schelkunoff 1934; RWV §5.12), by power series and the Hankel asymptotic expansion (A&S 9.2). PCB trace: share within depth x from the exponential decay; R_ac/R_dc by a uniform δ layer on the carrying faces (Johnson & Graham §4.5) or the exact 1-D slab solution (Dowell 1966). Frequency targets solved by Brent’s method or exact inverses.',
  fields,
  defaults,
  solve: {
    default: 'delta',
    analysis: 'delta',
    options: [
      { key: 'delta', label: 'Skin depth, AC resistance and share at f (analysis)' },
      { key: 'fDelta', label: 'Frequency for a target skin depth' },
      { key: 'fRatio', label: 'Frequency for a target AC/DC resistance' },
      { key: 'x', label: 'Depth holding a target share (trace)' },
      { key: 'fShare', label: 'Frequency for a target share within x (trace)' },
    ],
  },
  compute,
  sync: (s) => {
    const m = MATERIALS[s.material];
    if (m && (Math.abs(m.rho20 - s.rho20) > 1e-9 * m.rho20 || Math.abs(m.alpha - s.alpha) > 1e-12 || Math.abs(m.mur - s.mur) > 1e-9)) s.material = 'custom';
    if (s.gauge !== 'custom' && Math.abs(awgDiameterM(Number(s.gauge)) - s.d) > 1e-9 * s.d) s.gauge = 'custom';
    const cu = COPPER[s.copper];
    if (cu == null || Math.abs(cu - s.t) > 1e-9 * cu) s.copper = Object.keys(COPPER).find((k) => COPPER[k] != null && Math.abs(COPPER[k]! - s.t) <= 1e-9 * COPPER[k]!) ?? 'custom';
    // the wire has no depth or share solve: fall back to its analysis
    if (s.conductor === 'wire' && (s.solveFor === 'x' || s.solveFor === 'fShare')) s.solveFor = 'delta';
    if (s.solveFor === 'delta') fitImperial(s, 'delta', 'deltaUnit');
    if (s.solveFor === 'x') fitImperial(s, 'x', 'xUnit');
  },
  examples: [
    { id: 'default', label: 'Copper AWG 18 at 1 MHz', state: defaults() },
    { id: 'awg24-double', label: 'AWG 24 copper: where does the resistance double?', state: { ...defaults(), conductor: 'wire', solveFor: 'fRatio', gauge: '24', d: awgDiameterM(24), ratio: 2 } },
    { id: 'steel-fdelta', label: 'Low-carbon steel (μr ≈ 100), AWG 12: frequency for a 0.1 mm skin depth', state: { ...defaults(), conductor: 'wire', solveFor: 'fDelta', material: 'steel', rho20: 1 / 7.0e6, alpha: 0, mur: 100, gauge: '12', d: awgDiameterM(12), delta: 0.1e-3, deltaUnit: 'mm', fUnit: 'kHz' } },
    { id: 'trace-99', label: 'PCB trace: depth holding 99 % of the current at 2.4 GHz (½ oz)', state: { ...defaults(), conductor: 'trace', solveFor: 'x', f: 2.4e9, fUnit: 'GHz', tc: 25, copper: '0.5', t: 0.5 * OZ, w: 0.2e-3, ret: 'one', model: 'layer', shareOf: 'current', p: 99 } },
    { id: 'strip-fshare', label: 'Stripline, exact 1-D model: frequency at which 90 % of the loss lies within 3 µm (1 oz)', state: { ...defaults(), conductor: 'trace', solveFor: 'fShare', f: 1e9, fUnit: 'MHz', tc: 25, copper: '1', t: OZ, w: 0.2e-3, ret: 'both', model: 'dowell', x: 3e-6, shareOf: 'loss', p: 90 } },
    { id: 'noplane-500k', label: 'PCB trace with no plane: 2 oz, 3 mm wide at 500 kHz and 60 °C, current in the top 35 µm', state: { ...defaults(), conductor: 'trace', solveFor: 'delta', f: 500e3, fUnit: 'kHz', tc: 60, copper: '2', t: 2 * OZ, w: 3e-3, ret: 'none', model: 'dowell', x: 35e-6, shareOf: 'current' } },
  ],
};
