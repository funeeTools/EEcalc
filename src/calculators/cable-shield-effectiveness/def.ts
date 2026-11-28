/** Cable shield effectiveness — calculator definition (inputs, solve-for, report). DOM-free. */

import { cabs, cadd, cscale, cx, type Cx } from '@/calculators/shielding-effectiveness/model';
import { brent } from '@/core/calc/solve';
import type { CalcDef, CalcReport, ErrorDetailItem, GraphSpec, ResultItem } from '@/core/calc/types';
import { InputError, errorReport } from '@/core/calc/types';
import type { FieldSpec } from '@/core/form/form';
import { si } from '@/core/units';
import { U_COND, U_FREQ, U_OHM } from '@/core/unitsets';
import { C_LIGHT } from '@/physics/constants';
import { braidParams, MAX_DEPTHS, transferImpedance, wireInductance, type ShieldKind, type ShieldSpec } from './model';

export const ID = 'emc/cable-shield-effectiveness';

/** Conductivity at 20 °C: annealed copper IEC 60028; aluminium CRC Handbook (2.65 µΩ·cm). */
export const METALS: Record<string, number | null> = { Custom: null, Copper: 5.8e7, Aluminium: 1 / 2.65e-8 };

const U_DIA: Record<string, number> = { mm: 1e-3, 'µm': 1e-6, mil: 25.4e-6, in: 0.0254 };
const U_WALL: Record<string, number> = { 'µm': 1e-6, mm: 1e-3, mil: 25.4e-6 };
const U_CABLE: Record<string, number> = { m: 1, cm: 1e-2, mm: 1e-3, km: 1e3, ft: 0.3048, in: 0.0254 };
const U_PIG: Record<string, number> = { mm: 1e-3, cm: 1e-2, in: 0.0254, m: 1 };
const U_I: Record<string, number> = { mA: 1e-3, A: 1, 'µA': 1e-6 };
const U_V: Record<string, number> = { mV: 1e-3, V: 1, 'µV': 1e-6, nV: 1e-9, pV: 1e-12, fV: 1e-15 };

export type CsMode = 'v' | 'len' | 'lPig' | 'iS';
export type Termination = '360' | 'pig1' | 'pig2';

export interface CsState {
  /** 'v': coupled voltage · 'len': longest cable · 'lPig': longest pigtail · 'iS': largest shield current (for a voltage) */
  solveFor: CsMode;
  shield: ShieldKind;
  metal: string;
  sigma: number;
  sigmaUnit: string;
  d0: number;
  d0Unit: string;
  d: number;
  dUnit: string;
  n: number;
  c: number;
  /** weave angle, degrees */
  alpha: number;
  tw: number;
  twUnit: string;
  len: number;
  lenUnit: string;
  vf: number;
  f: number;
  fUnit: string;
  iS: number;
  iSUnit: string;
  zc: number;
  zcUnit: string;
  term: Termination;
  lPig: number;
  lPigUnit: string;
  dPig: number;
  dPigUnit: string;
  /** coupled (open-circuit) voltage, V: solved in 'v', the limit otherwise */
  v: number;
  vUnit: string;
}

export const defaults = (): CsState => ({
  solveFor: 'v',
  shield: 'braid',
  metal: 'Copper',
  sigma: 5.8e7,
  sigmaUnit: 'MS/m',
  d0: 2.95e-3,
  d0Unit: 'mm',
  d: 0.127e-3,
  dUnit: 'mm',
  n: 7,
  c: 16,
  alpha: 30,
  tw: 25e-6,
  twUnit: 'µm',
  len: 1,
  lenUnit: 'm',
  vf: 0.66,
  f: 10e6,
  fUnit: 'MHz',
  iS: 10e-3,
  iSUnit: 'mA',
  zc: 50,
  zcUnit: 'Ω',
  term: 'pig1',
  lPig: 25e-3,
  lPigUnit: 'mm',
  dPig: 1e-3,
  dPigUnit: 'mm',
  v: 0.0114,
  vUnit: 'mV',
});

const TERM_LABEL: Record<Termination, string> = { '360': '360° bond at both ends', pig1: 'Pigtail at one end', pig2: 'Pigtails at both ends' };
const nPig = (t: Termination) => (t === 'pig2' ? 2 : t === 'pig1' ? 1 : 0);
const isMode = (m: CsMode) => (_s: any, r: any) => r.solveFor === m;

const fields: FieldSpec[] = [
  {
    kind: 'section',
    title: 'Shield',
    fields: [
      {
        kind: 'select',
        key: 'shield',
        label: 'Shield type',
        structural: true,
        options: [
          { value: 'braid', label: 'Braid' },
          { value: 'foil', label: 'Foil (thin wall)' },
          { value: 'tube', label: 'Solid tube' },
        ],
        help: 'Braid: woven carriers of fine wires (Vance model: diffusion plus leakage through the diamond-shaped holes). Foil: a laminated metal tape, modelled as a thin closed tube (its overlap seam and drain wire are not modelled). Solid tube: semi-rigid coax or conduit.',
      },
      {
        kind: 'select',
        key: 'metal',
        label: 'Metal',
        options: Object.keys(METALS),
        apply: (v, s) => {
          const m = METALS[v];
          if (m) s.sigma = m;
        },
        help: 'Annealed copper (IEC 60028) or pure aluminium (CRC Handbook) at 20 °C. Tinned wires conduct a few per cent less than bare copper.',
      },
      { kind: 'number', key: 'sigma', symbol: 'σ', label: 'Conductivity', units: U_COND, unitKey: 'sigmaUnit', min: 1e5, max: 1e8, limitNote: 'Cable shields are metals: about 10 MS/m (some alloys) to 63 MS/m (silver).' },
      { kind: 'number', key: 'd0', symbol: 'D₀', label: 'Diameter under shield', units: U_DIA, unitKey: 'd0Unit', unitFamily: 'none', min: 1e-5, max: 0.2, help: 'Outer diameter of the dielectric (or inner jacket) that the shield lies on; 2.95 mm for RG-58.' },
      { kind: 'number', key: 'd', symbol: 'd', label: 'Braid wire diameter', units: U_DIA, unitKey: 'dUnit', unitFamily: 'none', min: 1e-6, max: 2e-3, visible: (s) => s.shield === 'braid', help: '0.127 mm is AWG 36, 0.16 mm AWG 34, 0.2 mm AWG 32.' },
      { kind: 'number', key: 'n', symbol: 'N', label: 'Wires per carrier', integer: true, min: 1, max: 40, visible: (s) => s.shield === 'braid', help: 'Number of wires laid side by side in each carrier (also called ends).' },
      { kind: 'number', key: 'c', symbol: 'C', label: 'Carriers', integer: true, min: 2, max: 144, visible: (s) => s.shield === 'braid', limitNote: 'A braid has at least one carrier in each direction; the count is even (16, 24, 32 … are common).', help: 'Total number of carriers (belts), half in each direction; typically 16, 24 or 32.' },
      { kind: 'number', key: 'alpha', symbol: 'α', label: 'Weave angle', suffix: '°', min: 5, max: 85, visible: (s) => s.shield === 'braid', limitNote: 'The weave angle is between the carriers and the cable axis; real braids are about 15° to 60°.', help: 'Angle between a carrier and the cable axis, usually 20°–45°. tan α = π·D_m / lay length.' },
      { kind: 'number', key: 'tw', symbol: 't', label: 'Wall thickness', units: U_WALL, unitKey: 'twUnit', unitFamily: 'none', min: 1e-7, max: 0.02, visible: (s) => s.shield !== 'braid', help: 'Aluminium foil tapes are typically 9–50 µm; semi-rigid coax copper walls about 0.2–0.5 mm.' },
    ],
  },
  {
    kind: 'section',
    title: 'Cable and shield current',
    fields: [
      { kind: 'number', key: 'len', symbol: 'ℓ', label: 'Cable length', units: U_CABLE, unitKey: 'lenUnit', unitFamily: 'none', min: 1e-3, max: 1e4, solvable: true, solvedWhen: isMode('len'), onSolve: (_s, r) => (r.solveFor = 'len'), onUnsolve: (_s, r) => (r.solveFor = 'v') },
      { kind: 'number', key: 'vf', symbol: 'VF', label: 'Velocity factor', min: 0.3, max: 1, limitNote: 'Signals travel slower than light in the cable dielectric: 0.66 for solid PE, about 0.8 for foam, 1 in air.', help: 'Only sets the wavelength in the cable, used to check that the cable is electrically short.' },
      { kind: 'number', key: 'f', symbol: 'f', label: 'Frequency', units: U_FREQ, unitKey: 'fUnit', min: 1, max: 1e10 },
      { kind: 'number', key: 'iS', symbol: 'I_s', label: 'Shield current', units: U_I, unitKey: 'iSUnit', min: 1e-9, max: 1e4, solvable: true, solvedWhen: isMode('iS'), onSolve: (_s, r) => (r.solveFor = 'iS'), onUnsolve: (_s, r) => (r.solveFor = 'v'), help: 'Interference current flowing along the outside of the shield: common-mode current, ground-loop current or current induced by an external field.' },
      { kind: 'number', key: 'zc', symbol: 'Z_c', label: 'Circuit impedance', units: U_OHM, unitKey: 'zcUnit', min: 0.1, max: 1e6, help: 'Impedance of the inner circuit (50 Ω for coax). Only used for the coupling ratio SE = 20·log(Z_c / |Z_T·ℓ + Z_pig|).' },
    ],
  },
  {
    kind: 'section',
    title: 'Shield termination',
    fields: [
      {
        kind: 'select',
        key: 'term',
        label: 'Termination',
        options: (Object.keys(TERM_LABEL) as Termination[]).map((k) => ({ value: k, label: TERM_LABEL[k] })),
        apply: (v, _s, root) => {
          if (v === '360' && root.solveFor === 'lPig') root.solveFor = 'v';
        },
        help: 'A 360° bond (backshell, clamp or connector) keeps the shield current on the outside. A pigtail forces it through a wire whose inductance couples into the circuit.',
      },
      { kind: 'number', key: 'lPig', symbol: 'ℓ_p', label: 'Pigtail length', units: U_PIG, unitKey: 'lPigUnit', unitFamily: 'none', min: 1e-4, max: 1, visible: (s) => s.term !== '360', solvable: true, solvedWhen: isMode('lPig'), onSolve: (_s, r) => (r.solveFor = 'lPig'), onUnsolve: (_s, r) => (r.solveFor = 'v') },
      { kind: 'number', key: 'dPig', symbol: 'd_p', label: 'Pigtail wire diameter', units: U_DIA, unitKey: 'dPigUnit', unitFamily: 'none', min: 1e-5, max: 0.01, visible: (s) => s.term !== '360', help: 'Diameter of the drain wire or the twisted braid.' },
    ],
  },
  {
    kind: 'section',
    title: 'Coupled noise',
    fields: [
      { kind: 'number', key: 'v', symbol: 'V', label: 'Coupled voltage', units: U_V, unitKey: 'vUnit', min: 0, max: 1e7, solvable: true, solvedWhen: isMode('v'), onSolve: (_s, r) => (r.solveFor = 'v'), onUnsolve: (_s, r) => (r.solveFor = 'len'), help: 'Open-circuit voltage in series with the inner circuit, V = |Z_T·ℓ + Z_pig|·I_s. With equal impedances at both ends each end sees half of it. Click ◎ on the length, the pigtail or the current to make this the limit.' },
    ],
  },
];

const LABEL = { sigma: 'Conductivity', d0: 'Diameter under shield', d: 'Braid wire diameter', n: 'Wires per carrier', c: 'Carriers', alpha: 'Weave angle', tw: 'Wall thickness', len: 'Cable length', vf: 'Velocity factor', f: 'Frequency', iS: 'Shield current', zc: 'Circuit impedance', lPig: 'Pigtail length', dPig: 'Pigtail wire diameter', v: 'Coupled voltage' } as const;

const spec = (s: CsState): ShieldSpec => ({ kind: s.shield, sigma: s.sigma, d0: s.d0, d: s.d, n: s.n, c: s.c, alpha: (s.alpha * Math.PI) / 180, tw: s.tw });
/** si() with an exponent below femto (a thick tube at high frequency leaks ~10⁻²⁰ V) */
export const fmt = (v: number, u: string, d = 4) => (v !== 0 && Math.abs(v) < 1e-15 ? `${v.toExponential(d - 1).replace('e', '·10^')} ${u}` : si(v, u, d));
const fmtV = (v: number) => fmt(v, 'V');
const fmtL = (m: number) => si(m, 'm', 4);
const db = (v: number) => `${v < 0 && Math.abs(v) >= 0.05 ? '−' : ''}${Math.abs(v).toFixed(1)} dB`;

function fail(msg: string, detail: ErrorDetailItem[]): never {
  throw new InputError(msg, detail, 'NO SOLUTION');
}

/** Total series impedance seen by the shield current: Z_T·ℓ plus the pigtails. */
function totalZ(zt: Cx, len: number, f: number, lp: number, nP: number): Cx {
  return cadd(cscale(zt, len), cx(0, 2 * Math.PI * f * lp * nP));
}

export function compute(st: CsState): CalcReport {
  try {
    return computeInner(st);
  } catch (e) {
    return { ...errorReport(ID, e), solveFor: st.solveFor };
  }
}

function computeInner(st: CsState): CalcReport {
  for (const k of Object.keys(LABEL) as (keyof typeof LABEL)[]) {
    if (typeof st[k] !== 'number' || !Number.isFinite(st[k])) throw new InputError(`${LABEL[k]} is not a number.`, [`${LABEL[k]} needs a finite number, such as 1, 30M or 2.95m.`]);
  }
  const pos = (k: keyof typeof LABEL, why: string) => {
    if (!(st[k] > 0)) throw new InputError(`${LABEL[k]} must be more than 0.`, [why]);
  };
  pos('sigma', 'The shield carries the interference current, so it must conduct. Pick copper or aluminium.');
  pos('d0', 'The shield is a tube around the inner conductors; it needs a real diameter.');
  pos('f', 'At DC the transfer impedance is just the shield resistance; enter a frequency above 0 to see the leakage terms.');
  pos('zc', 'The coupling ratio compares the coupled voltage with the circuit impedance, which must be more than 0.');
  pos('vf', 'The velocity factor is the signal speed relative to light, between 0 and 1.');
  if (st.shield === 'braid') {
    pos('d', 'Each carrier is a band of round wires; they need a real diameter.');
    if (!(Number.isInteger(st.n) && st.n >= 1)) throw new InputError('Wires per carrier must be a whole number of at least 1.', ['A carrier is a flat band of one or more wires side by side.']);
    if (!(Number.isInteger(st.c) && st.c >= 2)) throw new InputError('Carriers must be a whole number of at least 2.', ['A braid has carriers running in both directions, so at least 2.']);
    if (!(st.alpha > 0 && st.alpha < 90)) throw new InputError(`Weave angle (${st.alpha}°) must be between 0° and 90°.`, ['The weave angle is measured between a carrier and the cable axis.']);
  } else pos('tw', 'A foil or tube needs a wall thickness.');
  const s: CsState = { ...st };
  const sp = spec(s);
  const bp = s.shield === 'braid' ? braidParams({ d0: s.d0, d: s.d, n: s.n, c: s.c, alpha: sp.alpha }, s.sigma) : null;
  if (bp && bp.fill >= 1)
    throw new InputError(`The braid carriers overlap: ${s.c} carriers of ${s.n} wires (${si(s.n * s.d, 'm', 3)} wide) need more room than the shield circumference allows.`, [
      'Each carrier is a band N·d wide laid at the weave angle. Around the circumference there is room for C/2 bands per direction of width π·D_m·cos α / (C/2), so the fill factor must stay below 1:',
      { eq: `F = N·C·d / (2π·D_m·cos α) = ${bp.fill.toFixed(3)}` },
      `To fix it, use fewer wires per carrier or fewer carriers, a thinner wire, a smaller weave angle or a larger diameter under the braid. Real braids have F of about 0.6 to 0.9.`,
    ]);
  const ti = transferImpedance(sp, s.f);
  const np = nPig(s.term);
  const lp = np ? wireInductance(s.lPig, s.dPig) : 0;
  const warnings: string[] = [];
  const notes: string[] = [];

  // ── solve
  if (s.solveFor !== 'v' && !(s.v > 0)) throw new InputError('Coupled voltage must be more than 0 to solve.', ['The coupled voltage is the limit the answer must meet: enter the largest noise voltage the circuit tolerates, for example 1 mV.']);
  if (s.solveFor === 'iS') {
    const z = cabs(totalZ(ti.zt, s.len, s.f, lp, np));
    if (!(s.v / z <= 1e4))
      fail(`Any shield current up to 10 kA keeps the coupled voltage below ${fmtV(s.v)}.`, [
        `This shield leaks so little at ${si(s.f, 'Hz', 3)} (|Z_T|·ℓ = ${fmt(z, 'Ω')}) that even 10 kA, the largest current this page accepts, couples less than the limit. A solid wall many skin depths thick is effectively perfect; in practice the connectors and their bonding set the limit.`,
      ]);
    s.iS = s.v / z;
  } else if (s.solveFor === 'len' || s.solveFor === 'lPig') {
    if (s.solveFor === 'lPig' && !np) throw new InputError('Choose a pigtail termination to solve for the pigtail length.', ['With 360° bonds there is no pigtail. Choose "Pigtail at one end" or "Pigtails at both ends".']);
    // V(ℓ) is not always monotonic: a diffusion-dominated Z_T has a negative imaginary part that partly cancels the
    // pigtail's reactance. "Longest" is the upper end of the range where V ≤ the limit. An entered length that
    // already meets the limit exactly is kept (round trip).
    const isLen = s.solveFor === 'len';
    const vAt = (x: number) => cabs(isLen ? totalZ(ti.zt, x, s.f, lp, np) : totalZ(ti.zt, s.len, s.f, wireInductance(x, s.dPig), np)) * s.iS;
    const cur = isLen ? s.len : s.lPig;
    const g = (lx: number) => vAt(10 ** lx) - s.v;
    if (!(cur > 0 && Math.abs(vAt(cur) / s.v - 1) <= 1e-9)) {
      const lo = isLen ? -3 : Math.log10(Math.max(1e-4, 1.36 * (s.dPig / 2)));
      const hi = isLen ? 4 : 0;
      const n = 280;
      const xs = Array.from({ length: n + 1 }, (_, i) => lo + ((hi - lo) * i) / n);
      const gs = xs.map(g);
      let last = -1;
      for (let i = n; i >= 0; i--)
        if (gs[i] <= 0) {
          last = i;
          break;
        }
      if (last === n) {
        if (isLen) fail(`A cable of any length up to 10 km stays below the allowed ${fmtV(s.v)}.`, [`At 10 km the coupled voltage is only ${fmtV(vAt(1e4))}. There is no length limit within the range this page accepts (and a cable this long is far from electrically short, so the simple model no longer applies).`]);
        fail(`A pigtail of any length up to 1 m keeps the coupled voltage below ${fmtV(s.v)}.`, [`Even a 1 m pigtail couples only ${fmtV(vAt(1))} at this frequency and current: there is no length limit within the range this page accepts. (At higher frequencies or currents there would be.)`]);
      }
      if (last < 0) {
        const vPig = 2 * Math.PI * s.f * lp * np * s.iS;
        if (isLen && np && vPig > s.v) {
          fail(`The pigtails alone couple ${fmtV(vPig)}, more than the allowed ${fmtV(s.v)}, whatever the cable length.`, [
            'All the shield current flows through the pigtail, and the voltage across its inductance appears in series with the inner circuit, however short the cable.',
            { eq: `V_pig = 2π·f·L_p·I_s = ${fmtV(vPig)}` },
            'To fix it, shorten the pigtail (or use a 360° bond), reduce the shield current, or accept a larger coupled voltage.',
          ]);
        }
        if (isLen)
          fail(`Even a 1 mm cable couples ${fmtV(vAt(1e-3))}, more than the allowed ${fmtV(s.v)}.`, [
            `The transfer impedance of this shield (${fmt(cabs(ti.zt), 'Ω')}/m at ${si(s.f, 'Hz', 3)}) is too high for this shield current and voltage limit${np ? `; the pigtail${np > 1 ? 's' : ''} alone would couple only ${fmtV(vPig)}` : ''}.`,
            { eq: `V = |Z_T·ℓ${np ? ' + Z_pig' : ''}|·I_s = ${fmtV(vAt(1e-3))} at ℓ = 1 mm` },
            'Use a better shield (a thicker wall, higher braid coverage, a double braid or a solid tube) or reduce the shield current.',
          ]);
        const v0 = cabs(cscale(ti.zt, s.len)) * s.iS;
        if (v0 > s.v)
          fail(`The cable shield alone couples ${fmtV(v0)}, more than the allowed ${fmtV(s.v)}, even with no pigtail.`, [
            'A pigtail adds coupling. With 360° bonds the coupled voltage is set by the transfer impedance of the shield over the cable length:',
            { eq: `V = |Z_T|·ℓ·I_s = ${fmtV(v0)}` },
            'To fix it, use a better shield, a shorter cable or a lower shield current, or accept a larger coupled voltage.',
          ]);
        fail(`Even the shortest pigtail couples more than the allowed ${fmtV(s.v)}.`, ['Use a 360° bond instead of a pigtail.']);
      }
      const x = 10 ** brent(g, xs[last], xs[last + 1], 1e-13);
      if (isLen) s.len = x;
      else s.lPig = x;
    }
  }
  const lpS = np ? wireInductance(s.lPig, s.dPig) : 0;
  const zTot = totalZ(ti.zt, s.len, s.f, lpS, np);
  const zCable = cabs(ti.zt) * s.len;
  const vOut = cabs(zTot) * s.iS;
  s.v = vOut;
  // A thick tube far above its skin-depth frequency leaks less than 10⁻³⁰⁰ Ω (underflow): the ratios are then capped.
  const tiny = 1e-300;
  const se = 20 * Math.log10(s.zc / Math.max(cabs(zTot), tiny));
  const penalty = zCable > tiny ? 20 * Math.log10(cabs(zTot) / zCable) : null;
  const lambdaCable = (s.vf * C_LIGHT) / s.f;

  // ── warnings
  if (s.len > lambdaCable / 10) warnings.push(`The cable (${fmtL(s.len)}) is longer than λ/10 in the cable (${fmtL(lambdaCable / 10)}) at ${si(s.f, 'Hz', 3)}: it is electrically long, the shield current is not uniform and the coupling resonates. V = Z_T·ℓ·I_s is then only an order-of-magnitude estimate; use a transmission-line coupling model.`);
  if (se < 0) warnings.push(`The coupled impedance (${si(cabs(zTot), 'Ω', 3)}) is larger than the circuit impedance: the weak-coupling assumption behind V = Z_T·ℓ·I_s no longer holds.`);
  if (s.shield === 'braid' && bp && bp.coverage < 0.7) warnings.push(`Optical coverage is only ${(100 * bp.coverage).toFixed(1)} %: large holes leak strongly and Vance’s small-hole model becomes doubtful. Commercial braids are typically 85–97 %.`);
  if (s.shield === 'braid' && s.f > 1e7) notes.push('Above about 10 MHz this braid Z_T is likely LOW: Vance’s hole term alone gives about half the transfer inductance measured on RG-58 (0.29 vs ≈ 0.5 nH/m for the default braid, about 5 dB less coupling at 100 MHz), and the braid (porpoising) inductance is left out. Allow up to about 2× (6 dB) more coupling than shown; measure for critical designs.');
  if (s.shield === 'foil') notes.push('Foil: modelled as a closed thin tube. A real foil has an overlap seam (and often a drain wire), which raise Z_T at high frequency; foil shields are usually combined with a braid.');
  if (s.shield !== 'braid' && s.tw / ti.delta > MAX_DEPTHS) warnings.push(`The wall is ${Math.round(s.tw / ti.delta)} skin depths thick: the diffusion leakage is below 10⁻¹⁵ of the DC resistance and is shown as an upper bound (its ${MAX_DEPTHS}δ value). In practice the connectors and joints set the leakage.`);
  if (s.shield !== 'braid' && s.tw > 0.1 * s.d0) warnings.push('The wall is thicker than a tenth of the diameter: the thin-wall formula is approximate (Schelkunoff’s exact thick-wall result uses Bessel functions).');
  if (np && lpS === 0) notes.push('The pigtail is no longer than its own radius: the straight-wire formula gives no inductance (L_p shown as 0 H), so it is treated like a 360° bond. A real short strap still has a fraction of a nH.');
  else if (np && s.lPig < 5 * (s.dPig / 2)) notes.push('The pigtail is short compared with its radius: the inductance formula assumes a long thin wire and is approximate.');
  notes.push('Electrically short cable, uniform shield current, transfer admittance (electric coupling through the holes) neglected.');
  if (np && penalty != null && penalty > 6) notes.push(`The pigtail${np > 1 ? 's' : ''} raise${np > 1 ? '' : 's'} the coupling by ${db(penalty)} compared with 360° bonds.`);

  // ── results
  const mode = s.solveFor;
  const item = (key: string, label: string, value: number, unit: string, display: string, extra: Partial<ResultItem> = {}): ResultItem => ({ key, label, value, unit, display, ...extra });
  const results: ResultItem[] = [];
  if (mode === 'len') results.push(item('len', 'Longest cable', s.len, 'm', fmtL(s.len), { symbol: 'ℓ', primary: true, solved: true }));
  if (mode === 'lPig') results.push(item('lPig', 'Longest pigtail', s.lPig, 'm', fmtL(s.lPig), { symbol: 'ℓ_p', primary: true, solved: true }));
  if (mode === 'iS') results.push(item('iS', 'Largest shield current', s.iS, 'A', si(s.iS, 'A', 4), { symbol: 'I_s', primary: true, solved: true }));
  results.push(item('v', 'Coupled voltage', vOut, 'V', fmtV(vOut), { symbol: 'V', primary: true, solved: mode === 'v', note: `${fmtV(vOut / 2)} at each end (equal loads)` }));
  results.push(item('zt', 'Transfer impedance', cabs(ti.zt), 'Ω/m', `${fmt(cabs(ti.zt), 'Ω')}/m`, { symbol: '|Z_T|', primary: true, note: `at ${si(s.f, 'Hz', 3)}` }));
  results.push(item('se', 'Coupling ratio', se, 'dB', db(se), { symbol: 'SE', primary: true, tone: se < 20 ? 'warn' : '', note: `20·log(Z_c / |Z|), Z_c = ${si(s.zc, 'Ω', 3)}` }));
  if (np) results.push({ key: 'penalty', label: 'Pigtail penalty', value: penalty, unit: 'dB', display: penalty == null ? '—' : db(penalty), symbol: 'ΔSE', primary: true, tone: penalty != null && penalty > 20 ? 'warn' : '', note: penalty == null ? 'the shield itself leaks nothing measurable' : `vs 360° bonds (${fmtV(zCable * s.iS)})` });
  const gZ = `Transfer impedance at ${si(s.f, 'Hz', 3)}`;
  results.push(
    item('rdc', 'DC resistance', ti.rdc, 'Ω/m', `${si(ti.rdc, 'Ω', 4)}/m`, { symbol: 'R₀', group: gZ }),
    item('zd', 'Diffusion term', cabs(ti.zd), 'Ω/m', `${fmt(cabs(ti.zd), 'Ω')}/m`, { symbol: '|Z_d|', group: gZ, note: 'R₀·γd / sinh γd' }),
    item('ztRe', 'Z_T real part', ti.zt.re, 'Ω/m', `${fmt(ti.zt.re, 'Ω')}/m`, { symbol: 'Re Z_T', group: gZ }),
    item('ztIm', 'Z_T imaginary part', ti.zt.im, 'Ω/m', `${fmt(ti.zt.im, 'Ω')}/m`, { symbol: 'Im Z_T', group: gZ }),
    item('delta', 'Skin depth', ti.delta, 'm', fmtL(ti.delta), { symbol: 'δ', group: gZ, note: `${s.shield === 'braid' ? 'd' : 't'}/δ = ${((s.shield === 'braid' ? s.d : s.tw) / ti.delta).toPrecision(3)}` }),
  );
  if (bp) {
    const gB = 'Braid';
    results.push(
      item('lh', 'Hole inductance', bp.lh, 'H/m', `${si(bp.lh, 'H', 4)}/m`, { symbol: 'M_h', group: gZ, note: 'Vance, elliptical hole' }),
      item('fCorner', 'Inductive corner', bp.r0 / (2 * Math.PI * bp.lh), 'Hz', si(bp.r0 / (2 * Math.PI * bp.lh), 'Hz', 3), { symbol: 'f_L', group: gZ, note: 'R₀ = ω·M_h: leakage dominates above' }),
      item('coverage', 'Optical coverage', bp.coverage, '', `${(100 * bp.coverage).toFixed(1)} %`, { symbol: 'K', group: gB, note: `fill F = ${bp.fill.toFixed(3)}` }),
      item('b', 'Gap between carriers', bp.b, 'm', fmtL(bp.b), { symbol: 'b', group: gB }),
      item('holes', 'Holes per metre', bp.holesPerM, '1/m', Math.round(bp.holesPerM).toLocaleString('en-US'), { symbol: 'ν', group: gB }),
      item('lay', 'Lay length', bp.lay, 'm', fmtL(bp.lay), { symbol: 'ℓ_lay', group: gB, note: 'one carrier turn' }),
      item('dm', 'Mean braid diameter', bp.dm, 'm', fmtL(bp.dm), { symbol: 'D_m', group: gB }),
    );
  }
  if (np) {
    const gP = 'Termination';
    results.push(
      item('lp', 'Pigtail inductance', lpS, 'H', si(lpS, 'H', 4), { symbol: 'L_p', group: gP, note: `each, ${fmtL(s.lPig)} × ${fmtL(s.dPig)}` }),
      item('xp', 'Pigtail reactance', 2 * Math.PI * s.f * lpS * np, 'Ω', si(2 * Math.PI * s.f * lpS * np, 'Ω', 4), { symbol: 'X_pig', group: gP, note: np > 1 ? 'both ends' : '' }),
      item('vCable', 'Voltage with 360° bonds', zCable * s.iS, 'V', fmtV(zCable * s.iS), { symbol: 'V_360', group: gP }),
    );
  }
  results.push(
    item('ztl', 'Cable transfer impedance', zCable, 'Ω', fmt(zCable, 'Ω'), { symbol: '|Z_T|·ℓ', group: 'Cable' }),
    item('lam10', 'Electrically short below', lambdaCable / 10, 'm', fmtL(lambdaCable / 10), { symbol: 'λ/10', group: 'Cable', tone: s.len > lambdaCable / 10 ? 'warn' : '', note: `VF = ${s.vf}` }),
  );

  return {
    calc: ID,
    ok: true,
    solveFor: s.solveFor,
    results,
    graphs: graphs(s, lpS, np),
    tables: [],
    warnings,
    notes,
    summary: `${s.shield === 'braid' ? `${s.c} × ${s.n} × ${si(s.d, 'm', 3)} braid at ${s.alpha}°` : `${si(s.tw, 'm', 3)} ${s.shield}`} · ${fmtL(s.len)} · ${si(s.iS, 'A', 3)} at ${si(s.f, 'Hz', 3)} · ${TERM_LABEL[s.term].toLowerCase()}`,
    details: { zt: ti.zt, zTotal: zTot, braid: bp, lambdaCable },
  };
}

function logspace(a: number, b: number, n: number): number[] {
  return Array.from({ length: n }, (_, i) => a * (b / a) ** (i / (n - 1)));
}

function graphs(s: CsState, lp: number, np: number): GraphSpec[] {
  const sp = spec(s);
  const f0 = Math.max(1, Math.min(1e3, s.f / 100));
  const f1 = Math.min(1e10, Math.max(1e9, s.f * 10));
  const fs = [...logspace(f0, f1, 200), s.f].sort((a, b) => a - b);
  const tis = fs.map((f) => transferImpedance(sp, f));
  const zt = tis.map((t) => cabs(t.zt));
  const out: GraphSpec[] = [];
  const series = [
    { label: '|Z_T|', x: fs, y: zt, axis: 'z', width: 2.4 },
    { label: '|Z_d| diffusion', x: fs, y: tis.map((t) => cabs(t.zd)), axis: 'z', color: '#4f8a8b', width: 1.4, dash: [5, 3] },
  ];
  if (s.shield === 'braid') series.push({ label: 'ω|M| leakage', x: fs, y: tis.map((t, i) => Math.max(2 * Math.PI * fs[i] * Math.abs(t.m), 1e-30)), axis: 'z', color: '#6b5b95', width: 1.4, dash: [2, 3] });
  if (np) series.push({ label: 'pigtail ωL_p/ℓ', x: fs, y: fs.map((f) => (2 * Math.PI * f * lp * np) / s.len), axis: 'z', color: '#c47b17', width: 1.6, dash: [6, 3] });
  const all = series.flatMap((x) => x.y).filter((y) => y > 0);
  const zi = transferImpedance(sp, s.f);
  out.push({
    id: 'zt-vs-f',
    title: 'Transfer impedance vs frequency',
    subtitle: 'per metre of cable',
    x: { label: 'Frequency', unit: 'Hz', log: true },
    y: [{ id: 'z', label: 'Transfer impedance', unit: 'Ω/m', log: true, min: Math.max(Math.min(...zt) / 30, 1e-12), max: Math.max(...all) * 2 }],
    series,
    vlines: [{ value: s.f, label: `f = ${si(s.f, 'Hz', 3)}`, color: '#9a8f7a' }],
    markers: [{ x: s.f, y: cabs(zi.zt), axis: 'z', label: `${si(cabs(zi.zt), 'Ω', 3)}/m` }],
  });
  const vs = fs.map((f, i) => cabs(totalZ(tis[i].zt, s.len, f, lp, np)) * s.iS);
  const v360 = fs.map((_, i) => zt[i] * s.len * s.iS);
  const vNow = cabs(totalZ(zi.zt, s.len, s.f, lp, np)) * s.iS;
  out.push({
    id: 'v-vs-f',
    title: 'Coupled voltage vs frequency',
    subtitle: `${si(s.iS, 'A', 3)} on ${fmtL(s.len)}`,
    x: { label: 'Frequency', unit: 'Hz', log: true },
    y: [{ id: 'v', label: 'Coupled voltage', unit: 'V', log: true }],
    series: [{ label: np ? `with pigtail${np > 1 ? 's' : ''}` : '360° bonds', x: fs, y: vs, axis: 'v', width: 2.4 }, ...(np ? [{ label: '360° bonds', x: fs, y: v360, axis: 'v', color: '#4f8a8b', width: 1.4, dash: [5, 3] }] : [])],
    hlines: s.solveFor !== 'v' ? [{ value: s.v, label: `limit ${fmtV(s.v)}`, axis: 'v', color: '#8b1e1e', dash: [6, 4] }] : [],
    vlines: [{ value: s.f, label: `f = ${si(s.f, 'Hz', 3)}`, color: '#9a8f7a' }],
    markers: [{ x: s.f, y: vNow, axis: 'v', label: fmtV(vNow) }],
  });
  return out;
}

export const def: CalcDef<CsState> = {
  id: ID,
  version: '0.1.0',
  method:
    'Transfer impedance Z_T: braids by Vance’s model (diffusion R₀·γd/sinh γd plus elliptical-hole inductance; braid inductance not included), as summarised by Verpoorte, Schippers & Lansink Rotgerink (IEEE EMC Europe 2018); foils and tubes by Schelkunoff’s thin-wall diffusion R_dc·γt/sinh γt (BSTJ 1934). Coupled voltage V = |Z_T·ℓ + jωL_p|·I_s for an electrically short cable (Vance 1978), with the pigtail’s straight-wire partial inductance (Grover; Paul). Lengths are solved by Brent root finding.',
  fields,
  defaults,
  solve: {
    default: 'v',
    analysis: 'v',
    options: [
      { key: 'v', label: 'Coupled voltage from the shield current' },
      { key: 'len', label: 'Longest cable for a voltage limit' },
      { key: 'lPig', label: 'Longest pigtail for a voltage limit' },
      { key: 'iS', label: 'Largest shield current for a voltage limit' },
    ],
  },
  compute,
  sync: (s) => {
    const m = METALS[s.metal];
    if (m && Math.abs(m - s.sigma) > 1e-6 * m) s.metal = 'Custom';
    if (s.term === '360' && s.solveFor === 'lPig') s.solveFor = 'v';
  },
  examples: [
    { id: 'rg58-pigtail', label: 'RG-58-style braid, 1 m, 10 mA at 10 MHz, 25 mm pigtail', state: defaults() },
    { id: 'rg58-360', label: 'Same cable with 360° bonds', state: { ...defaults(), term: '360' } },
    { id: 'pigtail-1mv', label: 'Longest pigtail for 1 mV at 10 MHz', state: { ...defaults(), solveFor: 'lPig', v: 1e-3, vUnit: 'mV', lPig: 5e-3 } },
    { id: 'foil-25um', label: '25 µm aluminium foil, 2 m, 100 mA at 1 MHz', state: { ...defaults(), shield: 'foil', metal: 'Aluminium', sigma: 1 / 2.65e-8, d0: 4e-3, tw: 25e-6, len: 2, f: 1e6, fUnit: 'MHz', iS: 0.1, iSUnit: 'mA', term: '360' } },
    { id: 'semirigid-1mhz', label: 'Semi-rigid copper tube (0.3 mm wall) at 1 MHz', state: { ...defaults(), shield: 'tube', metal: 'Copper', sigma: 5.8e7, d0: 2.98e-3, tw: 0.3e-3, twUnit: 'mm', f: 1e6, iS: 1, iSUnit: 'A', term: '360' } },
    { id: 'max-current', label: 'Largest shield current for 100 µV on 3 m at 1 MHz', state: { ...defaults(), solveFor: 'iS', v: 100e-6, vUnit: 'µV', len: 3, f: 1e6, term: '360' } },
  ],
};
