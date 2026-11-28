/** Shielding effectiveness — calculator definition (inputs, solve-for, report). DOM-free. */

import { brent } from '@/core/calc/solve';
import type { CalcDef, CalcReport, ErrorDetailItem, GraphSpec, ResultItem } from '@/core/calc/types';
import { InputError, errorReport } from '@/core/calc/types';
import type { FieldSpec } from '@/core/form/form';
import { si } from '@/core/units';
import { U_COND, U_FREQ } from '@/core/unitsets';
import { C_LIGHT } from '@/physics/constants';
import { apertureSE, cabs, combineSE, conductorRatio, ottReflection, sheetSE, waveImpedance, type HoleShape, type SourceKind } from './model';

export const ID = 'emc/shielding-effectiveness';

/**
 * Metal presets: σ relative to annealed copper (σ_r, 5.8·10⁷ S/m) and μ_r as tabulated by Ott (EMC Engineering,
 * 2009, table of relative conductivity and permeability, ch. 6). μ_r of steel and mu-metal is the low-frequency
 * (≈ 1 kHz) value: it falls with frequency and with field strength (see the warning).
 */
export const METALS: Record<string, { sr: number; mur: number } | null> = {
  Custom: null,
  Copper: { sr: 1, mur: 1 },
  Aluminium: { sr: 0.61, mur: 1 },
  Brass: { sr: 0.26, mur: 1 },
  'Steel (SAE 1045)': { sr: 0.1, mur: 1000 },
  'Mu-metal': { sr: 0.03, mur: 20000 },
};
const SIGMA_CU = 5.8e7;

const U_T: Record<string, number> = { mm: 1e-3, 'µm': 1e-6, nm: 1e-9, mil: 25.4e-6, in: 0.0254, m: 1 };
const U_L: Record<string, number> = { mm: 1e-3, 'µm': 1e-6, cm: 1e-2, m: 1, in: 0.0254, mil: 25.4e-6 };
const U_R: Record<string, number> = { cm: 1e-2, mm: 1e-3, m: 1, in: 0.0254, ft: 0.3048 };

export type SeMode = 'se' | 't' | 'len';
export type ApType = 'none' | 'slot' | 'wbc';

export interface SeState {
  /** 'se': SE of the given shield · 't': sheet thickness for a target SE · 'len': longest aperture for a target SE */
  solveFor: SeMode;
  source: SourceKind;
  f: number;
  fUnit: string;
  r: number;
  rUnit: string;
  metal: string;
  sigma: number;
  sigmaUnit: string;
  mur: number;
  t: number;
  tUnit: string;
  apType: ApType;
  shape: HoleShape;
  len: number;
  lenUnit: string;
  n: number;
  depth: number;
  depthUnit: string;
  /** total shielding effectiveness, dB (solved in 'se', the target otherwise) */
  se: number;
}

export const defaults = (): SeState => ({
  solveFor: 'se',
  source: 'plane',
  f: 100e6,
  fUnit: 'MHz',
  r: 0.3,
  rUnit: 'cm',
  metal: 'Aluminium',
  sigma: 0.61 * SIGMA_CU,
  sigmaUnit: 'MS/m',
  mur: 1,
  t: 1e-3,
  tUnit: 'mm',
  apType: 'slot',
  shape: 'rect',
  len: 10e-3,
  lenUnit: 'mm',
  n: 1,
  depth: 10e-3,
  depthUnit: 'mm',
  se: 43.52,
});

const SOURCE_LABEL: Record<SourceKind, string> = { plane: 'Plane wave (far field)', electric: 'Electric near field (high Z)', magnetic: 'Magnetic near field (low Z)' };

const fields: FieldSpec[] = [
  {
    kind: 'section',
    title: 'Incident field',
    fields: [
      {
        kind: 'select',
        key: 'source',
        label: 'Source',
        options: (Object.keys(SOURCE_LABEL) as SourceKind[]).map((k) => ({ value: k, label: SOURCE_LABEL[k] })),
        help: 'Far from any source (beyond about λ/2π) the field is a plane wave with 377 Ω wave impedance. Close to a high-voltage, low-current source (a short wire, a clock trace) the field is mostly electric and its impedance is high; close to a high-current loop (a transformer, a switching loop) it is magnetic and low. Low-impedance magnetic fields are the hardest to shield.',
      },
      { kind: 'number', key: 'f', symbol: 'f', label: 'Frequency', units: U_FREQ, unitKey: 'fUnit', min: 1, max: 1e11 },
      { kind: 'number', key: 'r', symbol: 'r', label: 'Source distance', units: U_R, unitKey: 'rUnit', unitFamily: 'none', min: 1e-4, max: 1e3, visible: (s) => s.source !== 'plane', help: 'Distance from the source (a small dipole or loop) to the shield. Beyond λ/2π the wave impedance approaches 377 Ω and the result tends to the plane-wave value.' },
    ],
  },
  {
    kind: 'section',
    title: 'Solid sheet',
    fields: [
      {
        kind: 'select',
        key: 'metal',
        label: 'Metal preset',
        options: Object.keys(METALS),
        apply: (v, s) => {
          const m = METALS[v];
          if (m) {
            s.sigma = m.sr * SIGMA_CU;
            s.mur = m.mur;
          }
        },
        help: 'Relative conductivity and permeability as tabulated by Ott. The permeability of steel and mu-metal is a low-frequency value: it falls with frequency (mu-metal is little better than steel above about 100 kHz) and with field strength.',
      },
      { kind: 'number', key: 'sigma', symbol: 'σ', label: 'Conductivity', units: U_COND, unitKey: 'sigmaUnit', min: 1e3, max: 1e9, limitNote: 'Below about 1 kS/m the material is not a metal and this good-conductor model does not apply.' },
      { kind: 'number', key: 'mur', symbol: 'μᵣ', label: 'Relative permeability', min: 1, max: 1e6, limitNote: 'Metals have a relative permeability of at least 1: 1 for copper, aluminium and brass, about 1000 for steel and up to about 100 000 for nickel-iron alloys at low frequency.' },
      { kind: 'number', key: 't', symbol: 't', label: 'Sheet thickness', units: U_T, unitKey: 'tUnit', unitFamily: 'none', min: 1e-9, max: 0.1, solvable: true, solvedWhen: (_s, r) => r.solveFor === 't', onSolve: (_s, r) => (r.solveFor = 't'), onUnsolve: (_s, r) => (r.solveFor = 'se'), limitNote: 'The sheet needs a real thickness; this page accepts 1 nm (a sputtered film) to 100 mm.' },
    ],
  },
  {
    kind: 'section',
    title: 'Apertures',
    fields: [
      {
        kind: 'select',
        key: 'apType',
        label: 'Aperture type',
        structural: true,
        options: [
          { value: 'none', label: 'None (solid sheet)' },
          { value: 'slot', label: 'Slots or holes' },
          { value: 'wbc', label: 'Waveguide below cutoff' },
        ],
        apply: (v, _s, root) => {
          if (v === 'none' && root.solveFor === 'len') root.solveFor = 'se';
        },
        help: 'Slots or holes: seams, vents and openings in a thin wall. Waveguide below cutoff: a deep hole, a tube or a honeycomb cell, which adds attenuation that grows with its depth.',
      },
      { kind: 'select', key: 'shape', label: 'Hole shape', options: [{ value: 'rect', label: 'Rectangular (slot)' }, { value: 'round', label: 'Round' }], visible: (s) => s.apType === 'wbc', help: 'Sets the cutoff: a rectangular hole cuts off at λ = 2L (L the long side), a round hole at λ = 1.706·D.' },
      { kind: 'number', key: 'len', symbol: 'L', label: 'Longest dimension', units: U_L, unitKey: 'lenUnit', unitFamily: 'none', min: 1e-6, max: 10, visible: (s) => s.apType !== 'none', solvable: true, solvedWhen: (_s, r) => r.solveFor === 'len', onSolve: (_s, r) => (r.solveFor = 'len'), onUnsolve: (_s, r) => (r.solveFor = 'se'), help: 'The longest dimension of each aperture: the length of a slot or seam gap, the diagonal of a rectangular hole, the diameter of a round one. Leakage depends on this, not on the area.' },
      { kind: 'number', key: 'n', symbol: 'n', label: 'Number of apertures', integer: true, min: 1, max: 1e6, visible: (s) => s.apType !== 'none', limitNote: 'Count at least one aperture, or choose "None" as the aperture type.', help: 'Equal apertures close together (within half a wavelength), e.g. a vent pattern. Shielding falls by 20·log₁₀√n.' },
      { kind: 'number', key: 'depth', symbol: 'd', label: 'Aperture depth', units: U_L, unitKey: 'depthUnit', unitFamily: 'none', min: 0, max: 1, visible: (s) => s.apType === 'wbc', help: 'Length of the hole, tube or honeycomb cell along the direction of the wave.' },
    ],
  },
  {
    kind: 'section',
    title: 'Shielding',
    fields: [
      { kind: 'number', key: 'se', symbol: 'SE', label: 'Shielding effectiveness', suffix: 'dB', min: 0, max: 1e11, solvable: true, solvedWhen: (_s, r) => r.solveFor === 'se', onSolve: (_s, r) => (r.solveFor = 'se'), onUnsolve: (_s, r) => {
          r.solveFor = 't';
          // A written-back 0 dB (apertures leaking everything) is no usable target: start from 20 dB instead.
          if (!(r.se > 0)) r.se = 20;
        }, limitNote: 'Shielding effectiveness is the ratio of the field without the shield to the field with it; a passive metal wall cannot make the field stronger, so it is not negative.', help: 'Total, with the apertures. Click ◎ on the thickness or the aperture length to make this the target.' },
    ],
  },
];

const LABEL = { f: 'Frequency', r: 'Source distance', sigma: 'Conductivity', mur: 'Relative permeability', t: 'Sheet thickness', len: 'Longest dimension', n: 'Number of apertures', depth: 'Aperture depth', se: 'Shielding effectiveness' } as const;

/** dB with one decimal, without e-notation for the huge values of thick sheets */
export const fmtDb = (v: number) => {
  const t = Math.abs(v) < 1e5 ? Math.abs(v).toFixed(1) : Math.round(Math.abs(v)).toLocaleString('en-US');
  return `${v < 0 && Math.abs(v) >= 0.05 ? '−' : ''}${t} dB`;
};
const fmtLen = (m: number) => si(m, 'm', 4);
/** Two dB values with enough decimals to tell them apart (an error comparing 43.52 with 43.52 must not read "43.5 < 43.5"). */
export function pairDb(a: number, b: number): [string, string] {
  for (let d = 1; d < 9; d++) {
    const x = Math.abs(a).toFixed(d);
    const y = Math.abs(b).toFixed(d);
    if (x !== y || d === 8) return [`${a < 0 ? '−' : ''}${x} dB`, `${b < 0 ? '−' : ''}${y} dB`];
  }
  return [fmtDb(a), fmtDb(b)];
}

function fail(msg: string, detail: ErrorDetailItem[]): never {
  throw new InputError(msg, detail, 'NO SOLUTION');
}

interface Eval {
  sheet: ReturnType<typeof sheetSE>;
  ap: ReturnType<typeof apertureSE> | null;
  total: number;
}

function evaluate(s: SeState): Eval {
  const zw = waveImpedance(s.source, s.f, s.r);
  const sheet = sheetSE(s.f, s.t, s.sigma, s.mur, zw);
  const ap = s.apType === 'none' ? null : apertureSE(s.f, s.len, s.n, s.apType === 'wbc', s.shape, s.depth);
  // In-phase addition of two nearly transparent paths can dip below 0 dB; a passive wall never amplifies.
  return { sheet, ap, total: ap ? Math.max(0, combineSE(sheet.total, ap.total)) : sheet.total };
}

/** First crossing of g (decreasing → increasing target) on a log grid, polished with Brent. */
function crossing(g: (lx: number) => number, lo: number, hi: number, n = 240): number | null {
  let a = lo;
  let ga = g(a);
  for (let i = 1; i <= n; i++) {
    const b = lo + ((hi - lo) * i) / n;
    const gb = g(b);
    if (ga === 0) return a;
    if (ga * gb <= 0) return brent(g, a, b, 1e-13);
    a = b;
    ga = gb;
  }
  return null;
}

export function compute(st: SeState): CalcReport {
  try {
    return computeInner(st);
  } catch (e) {
    return { ...errorReport(ID, e), solveFor: st.solveFor };
  }
}

function computeInner(st: SeState): CalcReport {
  for (const k of ['f', 'r', 'sigma', 'mur', 't', 'len', 'n', 'depth', 'se'] as const) {
    if (typeof st[k] !== 'number' || !Number.isFinite(st[k])) throw new InputError(`${LABEL[k]} is not a number.`, [`${LABEL[k]} needs a finite number, such as 100M, 1m or 40.`]);
  }
  if (!(st.f > 0)) throw new InputError('Frequency must be more than 0.', ['At DC a metal sheet does not reflect or absorb a static magnetic field (only a high-permeability material diverts it), so the wave model has no answer at 0 Hz. Enter the frequency of the interference.']);
  if (!(st.sigma > 0)) throw new InputError('Conductivity must be more than 0.', ['Absorption and reflection both come from currents induced in the metal, so the sheet must conduct. Pick a metal from the list (aluminium is about 35 MS/m).']);
  if (!(st.mur >= 1)) throw new InputError(`Relative permeability (${st.mur}) must be at least 1.`, ['Copper, aluminium and brass have a relative permeability of 1; steel is about 1000 and mu-metal about 20 000 at low frequency. No metal is usefully below 1.']);
  if (st.source !== 'plane' && !(st.r > 0)) throw new InputError('Source distance must be more than 0.', ['The near-field wave impedance depends on how far the shield is from the source; at zero distance it is undefined. Enter the distance from the source to the shield.']);
  if (st.apType !== 'none' && !(st.len > 0)) throw new InputError('Longest dimension must be more than 0.', ['An aperture leaks according to its longest dimension. For no aperture, choose "None" as the aperture type.']);
  if (st.apType !== 'none' && !(st.n >= 1 && Number.isInteger(st.n))) throw new InputError('Number of apertures must be a whole number of at least 1.', ['Count the equal apertures in the wall, or choose "None" as the aperture type.']);
  if (!(st.depth >= 0)) throw new InputError('Aperture depth cannot be negative.', ['The depth is the length of the hole along the wave; 0 means a hole in a thin sheet.']);
  if (!(st.t > 0) && st.solveFor !== 't') throw new InputError('Sheet thickness must be more than 0.', ['A sheet of zero thickness carries no current, so it does not shield. Enter the wall thickness.']);

  const s: SeState = { ...st };
  const lambda = C_LIGHT / s.f;
  const warnings: string[] = [];
  const notes: string[] = [];

  // ── solve
  if (s.solveFor === 't' || s.solveFor === 'len') {
    if (!(s.se > 0)) throw new InputError('Shielding effectiveness must be more than 0 to solve for a size.', ['0 dB means no shielding at all, which any wall (or none) gives. Enter the shielding you need, for example 40 dB.']);
  }
  // When the entered size already gives the target (to 1e-9), keep it. This matters where the target is flat in the
  // unknown: with the apertures setting the SE, every thick enough sheet gives the same total (◎ from the defaults).
  const already = (k: 't' | 'len') => s[k] > 0 && Math.abs(evaluate(s).total - s.se) <= 1e-9 * Math.max(1, s.se);
  if (s.solveFor === 't' && already('t')) {
    if (s.apType !== 'none') notes.push('The apertures set the shielding here: a thicker sheet would not change it, so the entered thickness is kept.');
  } else if (s.solveFor === 'len' && already('len')) {
    notes.push('The solid sheet sets the shielding here: shorter apertures would not change it, so the entered length is kept.');
  } else if (s.solveFor === 't') {
    const ap = s.apType === 'none' ? null : apertureSE(s.f, s.len, s.n, s.apType === 'wbc', s.shape, s.depth);
    if (ap && ap.total <= s.se) {
      const [x, y] = pairDb(ap.total, s.se);
      const wg = s.apType === 'wbc';
      fail(`The apertures alone let through too much: they limit the shielding to ${x}, less than the ${y} required.`, [
        'Energy leaks through two paths in parallel: through the metal and through the apertures. A thicker sheet only closes the first path, so the shielding can never exceed what the apertures allow.',
        { eq: `SE_aperture = 20·log₁₀(λ / 2L) − 20·log₁₀√n${wg ? ' + A_wg' : ''} = ${fmtDb(ap.slot)} − ${fmtDb(ap.multi)}${wg ? ` + ${fmtDb(ap.wg)}` : ''} = ${x}${ap.clamped ? ' (limited to 0 dB)' : ''}` },
        `To fix it, make the apertures shorter (each halving of L adds 6 dB), use fewer of them, make them deep enough to act as waveguides below cutoff, or lower the requirement.`,
      ]);
    }
    const g = (lt: number) => evaluate({ ...s, t: 10 ** lt }).total - s.se;
    const lo = Math.log10(1e-9);
    const hi = Math.log10(0.1);
    if (g(lo) >= 0) {
      // Any thickness meets the target: report the thinnest this page accepts (§5b: a real answer exists).
      const e1 = evaluate({ ...s, t: 1e-9 });
      s.t = 1e-9;
      notes.push(`Any sheet meets the target: even a 1 nm film gives ${fmtDb(e1.total)}, because the wave impedance (${si(cabs(e1.sheet.zw), 'Ω', 3)}) is far above the metal's (${si(cabs(e1.sheet.etaM), 'Ω', 3)}) and the surface reflects almost everything. The thinnest thickness this page accepts is shown; choose the real one for mechanical reasons.`);
    } else if (g(hi) < 0) {
      const [x, y] = pairDb(evaluate({ ...s, t: 0.1 }).total, s.se);
      fail(`Even a 100 mm sheet gives only ${x}, less than the required ${y}.`, [
        'At low frequency the skin depth is large, so absorption grows only slowly with thickness, and a low-impedance magnetic field is hardly reflected at all.',
        { eq: `δ = 1 / √(π·f·μ·σ) = ${fmtLen(evaluate(s).sheet.delta)}` },
        'To fix it, use a high-permeability metal (steel, mu-metal) to shorten the skin depth, move the shield away from the source, or reduce the field at its source (a twisted pair or a smaller loop).',
      ]);
    } else s.t = 10 ** (crossing(g, lo, hi) as number);
  } else if (s.solveFor === 'len') {
    if (s.apType === 'none') throw new InputError('Choose an aperture type to solve for the aperture length.', ['With no apertures there is no length to find. Choose "Slots or holes" or "Waveguide below cutoff".']);
    const sheet = evaluate({ ...s, apType: 'none' }).total;
    if (sheet <= s.se)
      fail(`The solid sheet alone gives only ${pairDb(sheet, s.se)[0]}, less than the required ${pairDb(sheet, s.se)[1]}, even with no apertures.`, [
        'Apertures can only add leakage, so the wall with holes can never shield better than the solid sheet.',
        'To fix it, use a thicker sheet or a metal with a higher conductivity or permeability, or lower the requirement.',
      ]);
    const g = (ll: number) => evaluate({ ...s, len: 10 ** ll }).total - s.se;
    const lo = Math.log10(1e-6);
    const hi = Math.log10(Math.min(10, (lambda / 2) * (1 + 1e-9)));
    if (g(lo) < 0) {
      const one = evaluate({ ...s, len: 1e-6, n: 1 }).total;
      const all = evaluate({ ...s, len: 1e-6 }).total;
      if (s.n > 1 && one >= s.se)
        fail(`With ${s.n.toLocaleString('en-US')} apertures even 1 µm ones leak too much: together they give ${pairDb(all, s.se)[0]}, less than the required ${pairDb(all, s.se)[1]}.`, [
          `One 1 µm aperture would give ${fmtDb(one)}, but n equal apertures close together leak 20·log₁₀√n more (${fmtDb(10 * Math.log10(s.n))} here).`,
          'Reduce the number of apertures, make them deep enough to act as waveguides below cutoff, or lower the requirement.',
        ]);
      fail(`Even a 1 µm aperture leaks too much at ${si(s.f, 'Hz', 3)}: it gives ${pairDb(one, s.se)[0]}, less than the required ${pairDb(one, s.se)[1]}.`, [
        'A slot shields according to how short it is compared with the wavelength:',
        { eq: `SE = 20·log₁₀(λ / 2L) = 20·log₁₀(${fmtLen(lambda)} / 2 µm) = ${fmtDb(20 * Math.log10(lambda / 2e-6))}` },
        s.apType === 'wbc' ? 'The requirement is higher than even the smallest aperture of this depth gives at this frequency. Make the openings deeper (each depth equal to the width adds about 27 dB for a slot, 32 dB for a round hole), or lower the requirement.' : 'The requirement is higher than any plain slot can give at this frequency. Make the opening deep (waveguide below cutoff, which adds about 27 dB per depth equal to its width), or lower the requirement.',
      ]);
    }
    if (g(hi) > 0) fail(`Apertures of any length up to 10 m meet the requirement (${fmtDb(evaluate({ ...s, len: 10 }).total)} at 10 m).`, ['At this low frequency the wavelength is so long that even a very long slot leaks little. There is no size limit within the range this page accepts.']);
    s.len = 10 ** (crossing((ll) => -g(ll), lo, hi) as number);
  }

  const ev = evaluate(s);
  const { sheet, ap } = ev;
  s.se = ev.total;

  // ── warnings
  const kr = ((2 * Math.PI) / lambda) * s.r;
  if (s.source !== 'plane' && kr > 1) notes.push(`r = ${si(s.r, 'm', 3)} is beyond λ/2π (${si(lambda / (2 * Math.PI), 'm', 3)}): the field is nearly a plane wave there, so the near-field result is close to the plane-wave one.`);
  if (s.mur > 1 && s.f > 1e5) warnings.push(`μr = ${+s.mur.toPrecision(4)} at ${si(s.f, 'Hz', 3)}: the permeability of steel and nickel-iron alloys falls with frequency (and with field strength), so the absorption here is optimistic. Measure, or check the material's μr at this frequency; above a few MHz use μr ≈ 1 for a conservative estimate.`);
  if (s.source === 'magnetic' && sheet.r < 10) warnings.push(`Reflection loss is only ${fmtDb(sheet.r)}: a low-impedance magnetic field is barely reflected by a metal wall. The shielding comes from absorption, so it needs thickness and permeability; at low frequency a high-μ path around the victim (or reducing the source loop) works better.`);
  if (s.t < sheet.delta) notes.push(`The sheet is thinner than one skin depth (t/δ = ${(s.t / sheet.delta).toPrecision(3)}): absorption is small and the multiple-reflection correction B (${fmtDb(sheet.b)}) is negative.`);
  if (conductorRatio(s.f, s.sigma) < 100) warnings.push(`σ/ωε₀ = ${conductorRatio(s.f, s.sigma).toPrecision(3)}: the material is not a good conductor at this frequency, so the metal-sheet model does not apply.`);
  if (ap) {
    if (s.len >= lambda / 2) warnings.push(`The apertures (${fmtLen(s.len)}) are at least half a wavelength long (λ/2 = ${fmtLen(lambda / 2)}): they resonate and give no shielding. Keep the longest aperture well below λ/20 (${fmtLen(lambda / 20)}) for about 20 dB.`);
    if (s.apType === 'wbc' && s.f < ap.fc && s.f > 0.5 * ap.fc) warnings.push(`The frequency is more than half the waveguide cutoff (${si(ap.fc, 'Hz', 3)}): the attenuation per unit depth is falling fast. Design waveguide-below-cutoff vents for f below about fc/3.`);
    if (ap.clamped) notes.push('So many apertures that the formula would give less than 0 dB: the aperture path is taken as giving no shielding (0 dB).');
    if (s.source !== 'plane') warnings.push('The aperture formula 20·log₁₀(λ/2L) is a far-field (plane-wave) estimate. Close to a magnetic source a hole leaks more than this; close to an electric source, less.');
    if (sheet.total > ap.total + 20) notes.push(`The apertures set the shielding: the solid sheet alone would give ${fmtDb(sheet.total)}.`);
  }
  if (s.se > 120) notes.push('Above about 100–120 dB a real enclosure is limited by seams, gaskets and cable penetrations, not by the wall: treat the value as theoretical.');
  notes.push('Infinite flat homogeneous sheet, normal incidence, Schelkunoff transmission-line model; conductivity and permeability are constant (no saturation).');

  // ── results
  const mode = s.solveFor;
  const item = (key: string, label: string, value: number, unit: string, display: string, extra: Partial<ResultItem> = {}): ResultItem => ({ key, label, value, unit, display, ...extra });
  const results: ResultItem[] = [];
  if (mode === 't') results.push(item('t', 'Sheet thickness', s.t, 'm', fmtLen(s.t), { symbol: 't', primary: true, solved: true, note: `${(s.t / sheet.delta).toPrecision(3)} skin depths` }));
  if (mode === 'len') results.push(item('len', 'Longest aperture', s.len, 'm', fmtLen(s.len), { symbol: 'L', primary: true, solved: true, note: `λ/${(lambda / s.len).toPrecision(3)}` }));
  results.push(item('se', 'Shielding effectiveness', ev.total, 'dB', fmtDb(ev.total), { symbol: 'SE', primary: true, solved: mode === 'se', note: ap ? 'sheet and apertures together' : 'solid sheet' }));
  results.push(item('seSheet', 'Solid sheet', sheet.total, 'dB', fmtDb(sheet.total), { symbol: 'SE_sheet', primary: true, note: 'A + R + B' }));
  if (ap) results.push(item('seAp', 'Aperture leakage', ap.total, 'dB', fmtDb(ap.total), { symbol: 'SE_ap', primary: true, tone: ap.total < 20 ? 'warn' : '', note: `${s.n} × ${fmtLen(s.len)}${s.apType === 'wbc' ? `, ${fmtLen(s.depth)} deep` : ''}` }));
  const gS = 'Solid sheet (Schelkunoff)';
  results.push(
    item('a', 'Absorption loss', sheet.a, 'dB', fmtDb(sheet.a), { symbol: 'A', group: gS, note: '8.686·t/δ' }),
    item('r', 'Reflection loss', sheet.r, 'dB', fmtDb(sheet.r), { symbol: 'R', group: gS }),
    item('b', 'Multiple-reflection correction', sheet.b, 'dB', fmtDb(sheet.b), { symbol: 'B', group: gS, note: sheet.a > 10 ? 'negligible once A > 10 dB' : 'negative for thin sheets' }),
    item('delta', 'Skin depth', sheet.delta, 'm', fmtLen(sheet.delta), { symbol: 'δ', group: gS }),
    item('tOverDelta', 'Thickness / skin depth', s.t / sheet.delta, '', (s.t / sheet.delta).toPrecision(4), { symbol: 't/δ', group: gS }),
    item('zw', 'Wave impedance', cabs(sheet.zw), 'Ω', si(cabs(sheet.zw), 'Ω', 4), { symbol: '|Z_w|', group: gS, note: s.source === 'plane' ? 'free space' : `at kr = ${kr.toPrecision(3)}` }),
    item('zs', 'Shield impedance', cabs(sheet.etaM), 'Ω', si(cabs(sheet.etaM), 'Ω', 4), { symbol: '|Z_s|', group: gS, note: '√(ωμ/σ)' }),
  );
  const rOtt = ottReflection(s.source, s.f, s.r, s.sigma, s.mur);
  results.push(item('rOtt', 'Reflection, Ott closed form', rOtt, 'dB', fmtDb(rOtt), { symbol: 'R_Ott', group: 'Comparison', note: rOtt < 0 ? 'shortcut below 0 dB: |Z_w| < 4|Z_s|, use the exact R' : s.source === 'plane' ? '168 + 10·log(σr/μr f)' : s.source === 'electric' ? '322 + 10·log(σr/μr f³r²), r ≪ λ/2π' : '14.6 + 10·log(f r² σr/μr), r ≪ λ/2π' }));
  if (ap) {
    const gA = 'Apertures';
    results.push(
      item('lambda', 'Wavelength', lambda, 'm', fmtLen(lambda), { symbol: 'λ', group: gA }),
      item('slot', 'Single aperture', ap.slot, 'dB', fmtDb(ap.slot), { symbol: '20·log(λ/2L)', group: gA, note: s.len >= lambda / 2 ? 'resonant: no shielding' : '' }),
      item('multi', 'Several apertures', -ap.multi, 'dB', fmtDb(-ap.multi), { symbol: '−20·log√n', group: gA }),
    );
    if (s.apType === 'wbc') results.push(item('fc', 'Waveguide cutoff', ap.fc, 'Hz', si(ap.fc, 'Hz', 4), { symbol: 'f_c', group: gA, note: s.shape === 'rect' ? 'TE₁₀, λc = 2L' : 'TE₁₁, λc = 1.706·D' }), item('wg', 'Waveguide attenuation', ap.wg, 'dB', fmtDb(ap.wg), { symbol: 'A_wg', group: gA, note: s.f < ap.fc ? `${(ap.wg / Math.max(s.depth / s.len, 1e-300)).toPrecision(3)} dB per depth/L` : 'above cutoff' }));
    results.push(item('lHalf', 'Resonant length λ/2', lambda / 2, 'm', fmtLen(lambda / 2), { symbol: 'λ/2', group: gA }), item('l20', 'Length for 20 dB (λ/20)', lambda / 20, 'm', fmtLen(lambda / 20), { symbol: 'λ/20', group: gA }));
  }

  const rep: CalcReport = {
    calc: ID,
    ok: true,
    solveFor: s.solveFor,
    results,
    graphs: graphs(s, ev),
    tables: [],
    warnings,
    notes,
    summary: `${SOURCE_LABEL[s.source]}${s.source !== 'plane' ? ` at ${si(s.r, 'm', 3)}` : ''} · ${fmtLen(s.t)} ${METALS[s.metal] ? s.metal.toLowerCase() : 'metal'} at ${si(s.f, 'Hz', 4)} · SE ${fmtDb(ev.total)}`,
    details: { lambda, kr, zw: sheet.zw, etaM: sheet.etaM, sheet: sheet.total, aperture: ap },
  };
  return rep;
}

function logspace(a: number, b: number, n: number): number[] {
  return Array.from({ length: n }, (_, i) => a * (b / a) ** (i / (n - 1)));
}

function graphs(s: SeState, ev: Eval): GraphSpec[] {
  const f0 = Math.max(1, s.f / 1e3);
  const f1 = Math.min(1e11, s.f * 1e3);
  const fs = [...logspace(f0, f1, 181), s.f].sort((a, b) => a - b);
  const evs = fs.map((f) => evaluate({ ...s, f }));
  const top = Math.max(120, 1.5 * s.se, Math.min(300, 1.3 * Math.max(ev.sheet.r, ev.total)));
  const out: GraphSpec[] = [];
  const req = s.solveFor !== 'se' ? [{ value: s.se, label: `target ${fmtDb(s.se)}`, axis: 'se', color: '#8b1e1e', dash: [6, 4] }] : [];
  out.push({
    id: 'se-vs-f',
    title: 'Shielding effectiveness vs frequency',
    subtitle: `${fmtLen(s.t)} sheet${ev.ap ? `, ${s.n} × ${fmtLen(s.len)} aperture${s.n > 1 ? 's' : ''}` : ''}`,
    x: { label: 'Frequency', unit: 'Hz', log: true },
    y: [{ id: 'se', label: 'Shielding effectiveness', unit: 'dB', min: 0, max: top }],
    series: [
      { label: 'Total', x: fs, y: evs.map((e) => e.total), axis: 'se', width: 2.4 },
      { label: 'Solid sheet', x: fs, y: evs.map((e) => e.sheet.total), axis: 'se', color: '#4f8a8b', width: 1.4, dash: [5, 3] },
      ...(ev.ap ? [{ label: 'Apertures', x: fs, y: evs.map((e) => e.ap!.total), axis: 'se', color: '#c47b17', width: 1.4, dash: [2, 3] }] : []),
    ],
    hlines: req,
    vlines: [{ value: s.f, label: `f = ${si(s.f, 'Hz', 3)}`, color: '#9a8f7a' }],
    markers: [{ x: s.f, y: Math.min(ev.total, top), axis: 'se', label: fmtDb(ev.total) }],
  });
  const lo = Math.min(-10, ...evs.map((e) => e.sheet.b)) - 5;
  out.push({
    id: 'arb-vs-f',
    title: 'Absorption, reflection and correction vs frequency',
    subtitle: 'solid sheet only',
    x: { label: 'Frequency', unit: 'Hz', log: true },
    y: [{ id: 'db', label: 'Loss', unit: 'dB', min: Math.max(lo, -100), max: top }],
    series: [
      { label: 'A (absorption)', x: fs, y: evs.map((e) => e.sheet.a), axis: 'db', color: '#1f4e5f', width: 2 },
      { label: 'R (reflection)', x: fs, y: evs.map((e) => e.sheet.r), axis: 'db', color: '#c47b17', width: 2 },
      { label: 'B (multiple reflections)', x: fs, y: evs.map((e) => e.sheet.b), axis: 'db', color: '#6b5b95', width: 1.6, dash: [5, 3] },
    ],
    vlines: [{ value: s.f, label: `f = ${si(s.f, 'Hz', 3)}`, color: '#9a8f7a' }],
  });
  if (ev.ap) {
    const lambda = C_LIGHT / s.f;
    const l1 = Math.min(10, lambda / 2);
    const l0 = Math.max(1e-6, Math.min(s.len, l1) / 300);
    const ls = [...logspace(l0, l1, 161), s.len].filter((l) => l <= l1 || l === s.len).sort((a, b) => a - b);
    const evl = ls.map((len) => evaluate({ ...s, len }));
    out.push({
      id: 'se-vs-len',
      title: 'Shielding vs aperture length',
      subtitle: `at ${si(s.f, 'Hz', 3)}, n = ${s.n}`,
      x: { label: 'Longest aperture dimension', unit: 'm', log: true },
      y: [{ id: 'se', label: 'Shielding effectiveness', unit: 'dB', min: 0, max: Math.max(80, 1.4 * s.se, Math.min(200, 1.1 * evl[0].ap!.total)) }],
      series: [
        { label: 'Total', x: ls, y: evl.map((e) => e.total), axis: 'se', width: 2.4 },
        { label: 'Apertures only', x: ls, y: evl.map((e) => e.ap!.total), axis: 'se', color: '#c47b17', width: 1.4, dash: [2, 3] },
      ],
      hlines: req,
      vlines: [
        { value: s.len, label: `L = ${fmtLen(s.len)}`, color: '#9a8f7a' },
        ...(lambda / 20 > l0 && lambda / 20 < l1 ? [{ value: lambda / 20, label: 'λ/20', color: '#4f8a8b', dash: [4, 3] }] : []),
      ],
      markers: [{ x: s.len, y: ev.total, axis: 'se', label: fmtDb(ev.total) }],
    });
  }
  return out;
}

export const def: CalcDef<SeState> = {
  id: ID,
  version: '0.1.0',
  method:
    'Solid sheet: Schelkunoff transmission-line model SE = A + R + B with A = 8.686 t/δ, R = 20 log|(1+K)²/4K|, B = 20 log|1 − ((K−1)/(K+1))² e^(−2γt)|, K = Z_w/η_m (Schelkunoff 1943; Paul, Introduction to EMC, ch. 11; Ott, EMC Engineering, ch. 6); near-field wave impedance from the exact small-dipole / small-loop fields (Balanis §4.2, §5.2). Apertures: 20 log(λ/2L) − 20 log√n plus waveguide-below-cutoff attenuation 8.686·α·depth (Ott ch. 6), combined with the sheet as in-phase field leakage. Thickness and aperture length are solved by Brent root finding on the same forward model.',
  fields,
  defaults,
  solve: {
    default: 'se',
    analysis: 'se',
    options: [
      { key: 'se', label: 'Shielding effectiveness of the shield' },
      { key: 't', label: 'Sheet thickness for a target SE' },
      { key: 'len', label: 'Longest aperture for a target SE' },
    ],
  },
  compute,
  sync: (s) => {
    const m = METALS[s.metal];
    if (m && (Math.abs(m.sr * SIGMA_CU - s.sigma) > 1e-6 * s.sigma || m.mur !== s.mur)) s.metal = 'Custom';
    if (s.apType === 'none' && s.solveFor === 'len') s.solveFor = 'se';
  },
  examples: [
    { id: 'al-seam-100mhz', label: '1 mm aluminium panel with a 10 mm seam gap at 100 MHz', state: defaults() },
    { id: 'slot-40db-1ghz', label: 'Longest slot for 40 dB at 1 GHz (λ/200)', state: { ...defaults(), solveFor: 'len', f: 1e9, fUnit: 'GHz', se: 40, len: 1.5e-3 } },
    { id: 'cu-film-thin', label: 'Thin film: 1 µm copper at 10 MHz (B < 0)', state: { ...defaults(), solveFor: 'se', f: 10e6, fUnit: 'MHz', metal: 'Copper', sigma: SIGMA_CU, mur: 1, t: 1e-6, tUnit: 'µm', apType: 'none' } },
    { id: 'steel-mag-60hz', label: '1 mm steel 10 cm from a 60 Hz transformer (magnetic field)', state: { ...defaults(), solveFor: 'se', source: 'magnetic', f: 60, fUnit: 'Hz', r: 0.1, rUnit: 'cm', metal: 'Steel (SAE 1045)', sigma: 0.1 * SIGMA_CU, mur: 1000, t: 1e-3, tUnit: 'mm', apType: 'none' } },
    { id: 'mumetal-1khz', label: 'Mu-metal thickness for 30 dB, 1 kHz magnetic field at 5 cm', state: { ...defaults(), solveFor: 't', source: 'magnetic', f: 1e3, fUnit: 'kHz', r: 0.05, rUnit: 'cm', metal: 'Mu-metal', sigma: 0.03 * SIGMA_CU, mur: 20000, t: 0.3e-3, tUnit: 'mm', apType: 'none', se: 30 } },
    { id: 'honeycomb-1ghz', label: 'Vent: 400 round 4 mm holes, 12 mm deep, at 1 GHz', state: { ...defaults(), solveFor: 'se', f: 1e9, fUnit: 'GHz', apType: 'wbc', shape: 'round', len: 4e-3, n: 400, depth: 12e-3 } },
  ],
};
