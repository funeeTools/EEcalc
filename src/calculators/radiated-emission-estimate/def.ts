/** Radiated emission estimate — calculator definition (inputs, solve-for, report). DOM-free. */

import type { CalcDef, CalcReport, ErrorDetailItem, GraphSpec, ResultItem, TableSpec } from '@/core/calc/types';
import { InputError, emptyReport, errorReport, failReport } from '@/core/calc/types';
import type { FieldSpec } from '@/core/form/form';
import { si } from '@/core/units';
import { U_FREQ } from '@/core/unitsets';
import { RADIATED_STDS, distCorr, limitLine, radiatedLimit, radiatedLimitFn } from '@/calculators/emi-margin-budget/limits';
import { C0, type Spectrum, dBuV, eCable, eLoop, trapHarmonic } from './model';

export const ID = 'emc/radiated-emission-estimate';

export type Unknown = 'margin' | 'area' | 'iDm' | 'iCm' | 'len';

export interface RadState {
  solveFor: Unknown;
  std: string;
  dist: number;
  gnd: boolean;
  fMax: number;
  source: 'clock' | 'single';
  f0: number;
  f0Unit: string;
  duty: number;
  tr: number;
  trUnit: string;
  spectrum: Spectrum;
  f: number;
  fUnit: string;
  iDm: number;
  iDmUnit: string;
  area: number;
  areaUnit: string;
  iCm: number;
  iCmUnit: string;
  len: number;
  lenUnit: string;
  margin: number;
}

const U_I: Record<string, number> = { mA: 1e-3, 'µA': 1e-6, A: 1 };
const U_ICM: Record<string, number> = { 'µA': 1e-6, nA: 1e-9, mA: 1e-3, A: 1 };
// no 'm²' entry: the core reads its leading m as milli when it picks a readable prefix
const U_AREA: Record<string, number> = { 'cm²': 1e-4, 'mm²': 1e-6 };
const U_T: Record<string, number> = { ns: 1e-9, ps: 1e-12, 'µs': 1e-6 };
// own table (no mil/in): the core's prefix fitting treats the m of mil as milli
const U_L: Record<string, number> = { m: 1, cm: 1e-2, mm: 1e-3, ft: 0.3048 };

export const defaults = (): RadState => ({
  solveFor: 'area',
  std: 'CISPR 32 Class B',
  dist: 3,
  gnd: true,
  fMax: 1e9,
  source: 'clock',
  f0: 25e6,
  f0Unit: 'MHz',
  duty: 50,
  tr: 1e-9,
  trUnit: 'ns',
  spectrum: 'envelope',
  f: 100e6,
  fUnit: 'MHz',
  iDm: 20e-3,
  iDmUnit: 'mA',
  area: 1e-4,
  areaUnit: 'cm²',
  iCm: 1e-6,
  iCmUnit: 'µA',
  len: 1,
  lenUnit: 'm',
  margin: 6,
});

const isClock = (_s: unknown, r: Record<string, any>) => r.source === 'clock';
const fields: FieldSpec[] = [
  {
    kind: 'section',
    title: 'Limit',
    fields: [
      { kind: 'select', key: 'std', label: 'Standard', options: Object.keys(RADIATED_STDS), help: 'CISPR 32 (multimedia equipment, EN 55032) or FCC Part 15.109 (unintentional radiators). Quasi-peak limits from 30 MHz to 1 GHz; above 1 GHz the average limit (3 m).' },
      { kind: 'select', key: 'dist', label: 'Antenna distance', options: [{ value: 3, label: '3 m' }, { value: 10, label: '10 m' }], help: 'Distance r from the product to the measuring antenna. CISPR 32 gives a limit column for both 3 m and 10 m; an FCC limit given at the other distance is scaled at 20 dB/decade (§15.31(f)).' },
      { kind: 'toggle', key: 'gnd', label: 'Ground-plane reflection', on: '×2 (test site)', off: 'Free space', help: 'An open-area test site or semi-anechoic chamber has a metal floor. With the antenna height scanned, the direct and reflected waves can add in phase, doubling the field (+6 dB). Free space gives the lower value.' },
      { kind: 'select', key: 'fMax', label: 'Highest frequency', options: [{ value: 1e9, label: '1 GHz' }, { value: 6e9, label: '6 GHz' }], help: 'Harmonics are checked from 30 MHz up to this frequency. Above 1 GHz the average limit is used: a steady harmonic reads the same on every detector.' },
      { kind: 'number', key: 'margin', symbol: 'M', label: 'Design margin', suffix: 'dB', solvable: true, min: -100, max: 100, help: 'Margin below the limit the design should keep, for part spread, cables and the estimate’s own uncertainty (6 dB is common). Solved, it shows the margin the entered design achieves at its worst harmonic.' },
    ],
  },
  {
    kind: 'section',
    title: 'Source spectrum',
    fields: [
      { kind: 'select', key: 'source', label: 'Current waveform', options: [{ value: 'clock', label: 'Trapezoidal clock' }, { value: 'single', label: 'Single frequency' }], help: 'Trapezoidal clock: the currents are pulses of the clock’s shape, and every harmonic in the band is checked. Single frequency: the currents are a sine wave at one frequency (one harmonic you already know).' },
      { kind: 'number', key: 'f0', symbol: 'f₀', label: 'Clock frequency', units: U_FREQ, unitKey: 'f0Unit', min: 1e6, max: 6e9, visible: isClock, limitNote: 'The page checks every harmonic from 30 MHz up, so the clock must be at least 1 MHz (at most 6000 harmonics) and have a harmonic below 6 GHz. For a slower switching waveform, enter the harmonic you want to check with the single-frequency waveform.' },
      { kind: 'number', key: 'duty', symbol: 'D', label: 'Duty cycle', suffix: '%', min: 1, max: 99, visible: isClock, limitNote: 'A clock is high for part of each period, so the duty cycle lies between 0 and 100 %.', help: 'Share of the period the signal is high (at the 50 % points). A 50 % clock has no even harmonics in the exact spectrum.' },
      { kind: 'number', key: 'tr', symbol: 't_r', label: 'Rise / fall time', units: U_T, unitKey: 'trUnit', min: 1e-12, max: 1e-6, visible: isClock, limitNote: 'Edges from 1 ps (fastest logic) to 1 µs (slow switching) are covered.', help: '10–90 % edge time, taken equal for rise and fall. Above 1/(π t_r) the harmonics fall at 40 dB/decade, so slower edges are the cheapest cure for high-frequency emissions.' },
      { kind: 'select', key: 'spectrum', label: 'Harmonics', options: [{ value: 'envelope', label: 'Envelope (bound)' }, { value: 'exact', label: 'Exact trapezoid' }], visible: isClock, help: 'Envelope: the upper bound with corners at 1/(πτ) and 1/(πt_r), the usual design estimate because real duty cycles and edges vary. Exact: the sinc × sinc harmonics, with nulls (e.g. no even harmonics at 50 %).' },
      { kind: 'number', key: 'f', symbol: 'f', label: 'Frequency', units: U_FREQ, unitKey: 'fUnit', min: 30e6, max: 6e9, visible: (_s, r) => r.source === 'single', limitNote: 'Radiated limits start at 30 MHz; this page goes up to 6 GHz.' },
    ],
  },
  {
    kind: 'section',
    title: 'Differential mode: current loop',
    note: 'Signal current round a loop of area A (trace and its return path).',
    fields: [
      { kind: 'number', key: 'iDm', symbol: 'I_DM', label: 'Loop current (peak)', units: U_I, unitKey: 'iDmUnit', solvable: true, min: 0, max: 10, limitNote: 'Loop currents above 10 A are outside what this estimate is meant for.', help: 'Amplitude of the current pulses round the loop (clock) or peak of the sine (single frequency), e.g. 3.3 V into a 100 Ω line ≈ 33 mA. 0 leaves out the loop.' },
      { kind: 'number', key: 'area', symbol: 'A', label: 'Loop area', units: U_AREA, unitKey: 'areaUnit', solvable: true, min: 0, max: 1, limitNote: 'The small-loop formula is for board-sized loops; areas above 1 m² are far outside it.', help: 'Area enclosed by the signal trace and its return. Over a solid plane: trace length × height above the plane.' },
    ],
  },
  {
    kind: 'section',
    title: 'Common mode: cable',
    note: 'Net current on an attached cable, which radiates as a short antenna.',
    fields: [
      { kind: 'number', key: 'iCm', symbol: 'I_CM', label: 'CM current (peak)', units: U_ICM, unitKey: 'iCmUnit', solvable: true, min: 0, max: 1, limitNote: 'Common-mode currents above 1 A are outside what this estimate is meant for.', help: 'Net current on the whole cable, as a current probe clamped round it reads (same waveform shape as the clock). A few µA is typical; 0 leaves out the cable.' },
      { kind: 'number', key: 'len', symbol: 'L', label: 'Cable length', units: U_L, unitKey: 'lenUnit', solvable: true, min: 0, max: 100, limitNote: 'Cables over 100 m are far outside the short-antenna model.' },
    ],
  },
];

const LABEL: Record<Unknown, string> = { margin: 'Design margin', area: 'Loop area', iDm: 'Loop current', iCm: 'CM current', len: 'Cable length' };
const fA = (a: number) => (a === 0 ? '0 cm²' : a >= 1e-2 ? `${+a.toPrecision(4)} m²` : a >= 1e-6 ? `${+(a * 1e4).toPrecision(4)} cm²` : `${+(a * 1e6).toPrecision(4)} mm²`);
const fdb = (v: number, d = 1) => `${v.toFixed(d)} dB`;
const fE = (v: number) => `${v.toFixed(1)} dBµV/m`;
const fF = (f: number) => si(f, 'Hz', 4);

export interface Harm {
  n: number;
  f: number;
  /** harmonic peak amplitude per unit of source amplitude */
  c: number;
  eDm: number;
  eCm: number;
  /** limit referred to the measurement distance r, dBµV/m */
  lim: number;
}

/** Harmonics in [30 MHz, fMax] with their fields (rms, V/m) at r, and the limit referred to r. */
export function harmonics(s: RadState): Harm[] {
  const g = s.gnd ? 2 : 1;
  const r = s.dist;
  const std = RADIATED_STDS[s.std] ?? 'cispr32-b';
  const out: Harm[] = [];
  const limFn = radiatedLimitFn(std, r);
  const one = (n: number, f: number, c: number) => {
    const lim = limFn(f);
    if (lim == null) return;
    const i = c / Math.SQRT2;
    out.push({ n, f, c, eDm: eLoop(i * s.iDm, s.area, f, r, g), eCm: eCable(i * s.iCm, s.len, f, r, g), lim });
  };
  if (s.source === 'single') {
    one(1, s.f, 1);
    return out;
  }
  const n0 = Math.max(1, Math.ceil((30e6 * (1 - 1e-12)) / s.f0));
  const n1 = Math.floor((s.fMax * (1 + 1e-12)) / s.f0);
  const D = s.duty / 100;
  for (let n = n0; n <= n1; n++) {
    const c = trapHarmonic(n, D, s.tr, s.f0, s.spectrum);
    if (c > 1e-12) one(n, n * s.f0, c);
  }
  return out;
}

export function compute(st: RadState): CalcReport {
  try {
    return run(st);
  } catch (e) {
    return { ...errorReport(ID, e), solveFor: st.solveFor };
  }
}

function check(s: RadState) {
  const num = (name: string, v: unknown) => {
    if (typeof v !== 'number' || !Number.isFinite(v)) throw new InputError(`${name} is not a number.`, [`${name} needs a finite number, such as 25 MHz, 1 ns or 2 cm².`]);
  };
  num('Clock frequency', s.f0);
  num('Duty cycle', s.duty);
  num('Rise time', s.tr);
  num('Frequency', s.f);
  num('Antenna distance', s.dist);
  for (const k of ['iDm', 'area', 'iCm', 'len', 'margin'] as const) if (s.solveFor !== k) num(LABEL[k], s[k]);
  if (!(s.dist > 0)) throw new InputError('Antenna distance must be more than 0.', ['The field falls as 1/r with distance from the product, so the estimate needs a real antenna distance: 3 m or 10 m on a test site.']);
  if (s.source === 'clock') {
    if (!(s.f0 > 0)) throw new InputError('Clock frequency must be more than 0.', ['The harmonics sit at whole multiples of the clock frequency, so it must be a real frequency, such as 25 MHz.']);
    if (!(s.duty > 0 && s.duty < 100)) throw new InputError('Duty cycle must be between 0 and 100 %.', ['The duty cycle is the share of each period the clock is high. At 0 % or 100 % there are no edges and nothing radiates.']);
    if (!(s.tr > 0)) throw new InputError('Rise time must be more than 0.', ['Real edges always take some time; a 0 s edge would have harmonics that never fall off. Use the 10–90 % time from the driver’s data sheet or a scope, e.g. 1 ns.']);
    const D = s.duty / 100;
    const pulse = Math.min(D, 1 - D) / s.f0;
    if (s.tr > pulse * (1 + 1e-9))
      throw new InputError(`The rise time (${si(s.tr, 's', 3)}) is longer than the shorter part of the clock period (${si(pulse, 's', 3)}).`, [
        'A trapezoidal clock rises, stays high, falls and stays low. Each edge has to fit inside the high or the low part of the period, so the rise time cannot be longer than the shorter of the two.',
        { eq: `t_r ≤ min(D, 1 − D) / f₀ = ${si(pulse, 's', 3)}` },
        `To fix it, use a rise time below ${si(pulse, 's', 3)}, a lower clock frequency, or a duty cycle nearer 50 %. A signal whose edges take the whole period is closer to a sine wave: use the single-frequency waveform instead.`,
      ]);
  }
}

function run(st: RadState): CalcReport {
  const s: RadState = { ...st };
  check(s);
  const fail = (msg: string, detail: ErrorDetailItem[]) => failReport(ID, msg, detail, { solveFor: s.solveFor });
  // unit-amplitude harmonics for the closed-form solves (the field is linear in I·A and in I·L)
  const probe = { ...s };
  for (const k of ['iDm', 'area', 'iCm', 'len'] as const) if (s.solveFor === k) probe[k] = 1;
  if (s.solveFor === 'margin') probe.margin = 0;
  const hs = harmonics(probe);
  if (!hs.length) {
    const hi = s.fMax;
    return fail(`The clock (${fF(s.f0)}) has no harmonics between 30 MHz and ${fF(hi)}.`, [
      'Radiated emissions are measured from 30 MHz up. A clock’s energy sits at whole multiples of its frequency, so a clock above the highest frequency checked has nothing in the band to compare with the limit.',
      `To fix it, raise the highest frequency to 6 GHz, or enter a clock frequency below ${fF(hi)}.`,
    ]);
  }
  const m = s.solveFor === 'margin' ? 0 : s.margin;
  const allowed = (h: Harm) => 10 ** ((h.lim - m) / 20) * 1e-6; // V/m at r
  const dmUnits = s.solveFor === 'area' || s.solveFor === 'iDm';
  if (s.solveFor !== 'margin') {
    // closed form: the solved quantity scales one of the two fields linearly
    let best = Infinity;
    let gov: Harm = hs[0];
    let slack = 0; // room left at the governing harmonic, relative to the allowed field
    for (const h of hs) {
      const per = dmUnits ? h.eDm : h.eCm;
      const other = dmUnits ? h.eCm : h.eDm;
      const room = allowed(h) - other;
      if (per <= 0) continue;
      const x = room / per;
      if (x < best) {
        best = x;
        gov = h;
        slack = room / allowed(h);
      }
    }
    const k = s.solveFor;
    const zeroOther = dmUnits ? (k === 'area' ? s.iDm : s.area) === 0 : (k === 'len' ? s.iCm : s.len) === 0;
    if (zeroOther) {
      // that source radiates nothing whatever the unknown is: keep the entered value (any value works)
      const what = dmUnits ? (k === 'area' ? ['loop current', 'loop area'] : ['loop area', 'loop current']) : k === 'len' ? ['CM current', 'cable length'] : ['cable length', 'CM current'];
      return report(s, harmonics(s), `With a ${what[0]} of 0 the ${what[1]} does not matter: any value meets the margin, so the entered one is kept.`);
    }
    // the other source exactly at the target (e.g. straight after solving for the margin): the answer is 0
    if (!(best > 0) && slack > -1e-9) best = 0;
    if (!(best >= 0)) {
      const lvl = dBuV(dmUnits ? gov.eCm : gov.eDm);
      const by = dmUnits ? 'the cable’s common-mode radiation' : 'the loop’s differential-mode radiation';
      return fail(`At ${fF(gov.f)} ${by} alone (${fE(lvl)}) is already above the limit minus the margin (${fE(gov.lim - m)}).`, [
        'The page adds the loop and cable fields in phase (the worst case) and compares the sum with the limit less the design margin. Here the other source on its own is already above that level, so no value of the unknown leaves room for it.',
        dmUnits
          ? 'To fix it, lower the common-mode current or the cable length first (a ferrite on the cable, a better ground connection), or accept a smaller margin.'
          : 'To fix it, shrink the loop area or the loop current first (a return plane right under the trace), or accept a smaller margin.',
      ]);
    }
    (s as any)[k] = best;
  }
  return report(s, harmonics(s));
}

function report(s: RadState, hs: Harm[], keptNote?: string): CalcReport {
  const rep: CalcReport = { ...emptyReport(ID), solveFor: s.solveFor };
  if (keptNote) rep.warnings.push(keptNote);
  const { warnings, notes } = rep;
  // worst harmonic
  let worst = hs[0];
  let mWorst = Infinity;
  let worstDm = hs[0];
  let worstCm = hs[0];
  for (const h of hs) {
    const tot = h.eDm + h.eCm;
    const mm = tot > 0 ? h.lim - dBuV(tot) : Infinity;
    if (mm < mWorst) {
      mWorst = mm;
      worst = h;
    }
    if (h.lim - dBuV(h.eDm) < worstDm.lim - dBuV(worstDm.eDm)) worstDm = h;
    if (h.lim - dBuV(h.eCm) < worstCm.lim - dBuV(worstCm.eCm)) worstCm = h;
  }
  const nothing = !Number.isFinite(mWorst);
  if (nothing)
    return failReport(ID, 'Both the loop and the cable are switched off, so nothing radiates.', ['The loop field needs a loop current and a loop area, the cable field a CM current and a cable length. With 0 in one of each pair there is no emission to compare with the limit, so there is no margin to show.', 'To fix it, enter a loop current and area or a cable current and length.'], { solveFor: s.solveFor });
  if (s.solveFor === 'margin') s.margin = mWorst;
  // with the margin as the unknown there is no target: judge against the limit itself
  const tgt = s.solveFor === 'margin' ? 0 : s.margin;
  const solved = s.solveFor;
  const item = (key: string, label: string, value: number | string | null, unit: string, display: string, extra: Partial<ResultItem> = {}): ResultItem => ({ key, label, value, unit, display, ...extra });
  const sym: Record<Unknown, string> = { margin: 'M', area: 'A', iDm: 'I_DM', iCm: 'I_CM', len: 'L' };
  const disp: Record<Unknown, (v: number) => string> = { margin: (v) => fdb(v), area: fA, iDm: (v) => si(v, 'A', 4), iCm: (v) => si(v, 'A', 4), len: (v) => si(v, 'm', 4) };
  const unit: Record<Unknown, string> = { margin: 'dB', area: 'm²', iDm: 'A', iCm: 'A', len: 'm' };
  const tot = worst.eDm + worst.eCm;
  // over the limit is a fail whatever margin was asked for (a negative target must not turn it green)
  const verdict = mWorst < 0 ? 'fail' : mWorst < tgt - 1e-9 ? 'warn' : 'pass';
  const results: ResultItem[] = [
    item(solved, LABEL[solved], s[solved], unit[solved], disp[solved](s[solved]), {
      symbol: sym[solved],
      solved: true,
      primary: true,
      note: solved === 'margin' ? `at ${fF(worst.f)}` : `largest value for ${fdb(tgt)} margin`,
      tone: solved === 'margin' ? verdict : '',
    }),
  ];
  if (solved !== 'margin') results.push(item('mWorst', 'Margin at worst harmonic', mWorst, 'dB', fdb(mWorst), { symbol: 'M', primary: true, note: `at ${fF(worst.f)}`, tone: verdict }));
  results.push(
    item('eWorst', 'Field at worst harmonic', dBuV(tot), 'dBµV/m', fE(dBuV(tot)), { symbol: 'E', primary: true, note: `limit ${fE(worst.lim)} at ${s.dist} m` }),
    item('fWorst', 'Worst frequency', worst.f, 'Hz', fF(worst.f), { symbol: 'f', primary: true, note: s.source === 'clock' ? `harmonic ${worst.n}` : 'single frequency' }),
  );
  // breakdown at the worst harmonic
  const g = 'At the worst harmonic';
  const db = (v: number) => (v > 0 ? fE(dBuV(v)) : '—');
  results.push(
    item('eDm', 'Loop (DM) field', worst.eDm > 0 ? dBuV(worst.eDm) : null, 'dBµV/m', db(worst.eDm), { symbol: 'E_DM', group: g }),
    item('eCm', 'Cable (CM) field', worst.eCm > 0 ? dBuV(worst.eCm) : null, 'dBµV/m', db(worst.eCm), { symbol: 'E_CM', group: g }),
    item('eTot', 'Sum, in phase', dBuV(tot), 'dBµV/m', fE(dBuV(tot)), { symbol: 'E', group: g, note: 'worst case' }),
    item('lim', 'Limit at r', worst.lim, 'dBµV/m', fE(worst.lim), { symbol: 'E_lim', group: g, note: `${s.std}, ${s.dist} m, ${worst.f > 1e9 ? 'average' : 'quasi-peak'}` }),
    item('iHarm', 'Harmonic current, DM', (worst.c * s.iDm) / Math.SQRT2, 'A', `${si((worst.c * s.iDm) / Math.SQRT2, 'A', 3)} rms`, { group: g, note: `${(worst.c * 100).toPrecision(3)} % of the pulse amplitude (peak)` }),
  );
  // the other maxima (closed form, for the same margin)
  const lim = (k: 'area' | 'iDm' | 'iCm' | 'len') => {
    const unitHs = harmonics({ ...s, [k]: 1 });
    const dm = k === 'area' || k === 'iDm';
    let best = Infinity;
    unitHs.forEach((h, i) => {
      const per = dm ? h.eDm : h.eCm;
      const other = dm ? hs[i].eCm : hs[i].eDm;
      if (per > 0) best = Math.min(best, (1e-6 * 10 ** ((h.lim - tgt) / 20) - other) / per);
    });
    return best;
  };
  const gm = `Largest values for ${fdb(tgt)} margin`;
  // only in analysis: after a solve the other factors are exactly at their largest values already
  for (const k of ['area', 'iDm', 'iCm', 'len'] as const) {
    if (solved !== 'margin') break;
    const v = lim(k);
    if (!Number.isFinite(v)) results.push(item(`max_${k}`, LABEL[k], null, unit[k], 'no effect (other factor is 0)', { group: gm }));
    else if (v <= 0) results.push(item(`max_${k}`, LABEL[k], 0, unit[k], 'none: the other source is too high', { group: gm, tone: 'fail' }));
    else results.push(item(`max_${k}`, LABEL[k], v, unit[k], disp[k](v), { group: gm, note: `now ${disp[k](s[k])}`, tone: v < s[k] ? 'fail' : '' }));
  }
  // spectrum corners
  if (s.source === 'clock') {
    const D = s.duty / 100;
    const tau = D / s.f0;
    const de = Math.min(D, 1 - D);
    const gs = 'Spectrum';
    results.push(
      item('fc1', 'First corner 1/(πτ)', 1 / (Math.PI * de / s.f0), 'Hz', fF(1 / ((Math.PI * de) / s.f0)), { symbol: 'f_1', group: gs, note: `τ = ${si(tau, 's', 3)}${D > 0.5 ? ' (low part used, 1 − D)' : ''}` }),
      item('fc2', 'Second corner 1/(πt_r)', 1 / (Math.PI * s.tr), 'Hz', fF(1 / (Math.PI * s.tr)), { symbol: 'f_2', group: gs, note: '−40 dB/decade above' }),
      item('nHarm', 'Harmonics checked', hs.length, '', String(hs.length), { group: gs, note: `${fF(hs[0].f)} … ${fF(hs[hs.length - 1].f)}` }),
    );
  }
  rep.results = results;
  rep.status = { text: verdict === 'pass' ? 'PASS' : verdict === 'warn' ? 'MARGINAL' : 'FAIL', tone: verdict };

  // ── warnings
  const fTop = hs[hs.length - 1].f;
  if (s.area > 0 && s.iDm > 0) {
    const per = 4 * Math.sqrt(s.area);
    const fLoop = C0 / (4 * per);
    if (fLoop < fTop) warnings.push(`The loop (perimeter about ${si(per, 'm', 3)} if square) is no longer small compared with a wavelength above ${fF(fLoop)} (perimeter > λ/4). There the small-loop formula overestimates and the loop behaves as an antenna in its own right; shrink the loop or treat results above that frequency as rough.`);
  }
  if (s.len > 0 && s.iCm > 0) {
    const fCab = C0 / (4 * s.len);
    if (fCab < fTop) warnings.push(`The ${si(s.len, 'm', 3)} cable is longer than λ/4 above ${fF(fCab)}. The short-antenna formula then keeps growing with length while the real field levels off and shows nulls, so the estimate there is pessimistic; the current along the cable is also no longer uniform.`);
  }
  if (verdict === 'fail') warnings.push(`The estimate is ${fdb(-mWorst)} over the limit at ${fF(worst.f)}. ${worst.eDm >= worst.eCm ? 'The loop dominates there: shrink its area (return plane directly under the trace), lower the current, or slow the edges.' : 'The cable dominates there: reduce the common-mode current with a ferrite or common-mode choke on the cable, a better chassis bond, or filtering at the connector.'}`);
  else if (verdict === 'warn') warnings.push(`Below the limit but with only ${fdb(mWorst)} of the ${fdb(tgt)} margin at ${fF(worst.f)}.`);
  notes.push(
    'Fields are rms (the receiver is calibrated in rms for a sine wave) in the worst direction: in the plane of the loop and broadside to the cable.',
    'Loop and cable fields are added in phase at each harmonic: the worst case. Their real phases differ, so the true sum can be up to 6 dB lower.',
  );
  if (s.gnd) notes.push('Ground-plane reflection ×2 (+6 dB) is the most the direct and reflected waves can add; the antenna height scan on a test site looks for it.');
  if (s.source === 'clock' && s.spectrum === 'envelope') notes.push('Harmonics use the spectral envelope (an upper bound); the exact trapezoid harmonics are equal or lower.');
  notes.push('Spread-spectrum clocking, which lowers the quasi-peak reading of each harmonic, is not modelled.');

  rep.summary = `${s.source === 'clock' ? `${fF(s.f0)} clock, t_r ${si(s.tr, 's', 3)}` : `${fF(s.f)} sine`} · ${s.std} at ${s.dist} m · worst ${fdb(mWorst)} margin at ${fF(worst.f)}`;
  rep.details = { worstN: worst.n, harmonics: hs.length, mWorst };
  rep.tables = [harmTable(hs, tgt), allLimitsTable(s, hs, tgt)];
  rep.graphs = graphs(s, hs, worst);
  return rep;
}

function harmTable(hs: Harm[], tgt: number): TableSpec {
  // the 40 worst harmonics, in frequency order
  const ranked = hs
    .map((h) => ({ h, m: h.lim - dBuV(h.eDm + h.eCm) }))
    .sort((a, b) => a.m - b.m)
    .slice(0, 40)
    .sort((a, b) => a.h.f - b.h.f);
  const rows = ranked.map(({ h, m }) => ({ n: h.n, f: h.f, eDm: h.eDm > 0 ? dBuV(h.eDm) : null, eCm: h.eCm > 0 ? dBuV(h.eCm) : null, eTot: dBuV(h.eDm + h.eCm), lim: h.lim, m }));
  const d = (v: number | null) => (v == null ? '—' : v.toFixed(1));
  return {
    id: 'harmonics',
    title: hs.length > 40 ? `The 40 worst of ${hs.length} harmonics` : 'Harmonics in the band',
    columns: [
      { key: 'n', label: 'n' },
      { key: 'f', label: 'f', unit: 'Hz' },
      { key: 'eDm', label: 'E_DM', unit: 'dBµV/m' },
      { key: 'eCm', label: 'E_CM', unit: 'dBµV/m' },
      { key: 'eTot', label: 'E (sum)', unit: 'dBµV/m' },
      { key: 'lim', label: 'Limit', unit: 'dBµV/m' },
      { key: 'm', label: 'Margin', unit: 'dB' },
    ],
    rows,
    display: rows.map((r) => ({ n: String(r.n), f: fF(r.f), eDm: d(r.eDm), eCm: d(r.eCm), eTot: d(r.eTot), lim: d(r.lim), m: d(r.m) })),
    rowTones: rows.map((r) => (r.m < 0 ? 'fail' : r.m < tgt ? 'warn' : 'pass')),
    note: `Red: over the limit. Yellow: under the limit but with less than the ${fdb(tgt)} design margin.`,
  };
}

function allLimitsTable(s: RadState, hs: Harm[], tgt: number): TableSpec {
  const rows: Record<string, number | string | null>[] = [];
  const disp: Record<string, string>[] = [];
  const tones: ('pass' | 'warn' | 'fail' | '')[] = [];
  for (const std of Object.keys(RADIATED_STDS)) {
    for (const d of [3, 10]) {
      // the fields scale as 1/r; only the limit changes with the standard
      const limFn = radiatedLimitFn(RADIATED_STDS[std], d);
      let m = Infinity;
      let fw = 0;
      for (const h of hs) {
        const t = ((h.eDm + h.eCm) * s.dist) / d;
        const l = limFn(h.f);
        if (t <= 0 || l == null) continue;
        const mm = l - dBuV(t);
        if (mm < m) {
          m = mm;
          fw = h.f;
        }
      }
      if (!Number.isFinite(m)) continue;
      rows.push({ std, d, m, f: fw });
      disp.push({ std, d: `${d} m`, m: fdb(m), f: fF(fw) });
      tones.push(m < 0 ? 'fail' : m < tgt ? 'warn' : 'pass');
    }
  }
  return {
    id: 'all-limits',
    title: 'Worst margin under each limit',
    columns: [
      { key: 'std', label: 'Standard', align: 'left' },
      { key: 'd', label: 'Distance', unit: 'm' },
      { key: 'm', label: 'Worst margin', unit: 'dB' },
      { key: 'f', label: 'At', unit: 'Hz' },
    ],
    rows,
    display: disp,
    rowTones: tones,
    note: `Same design against every limit (ground reflection ${s.gnd ? 'on' : 'off'}). Red: over the limit; yellow: less than the ${fdb(tgt)} margin.`,
  };
}

/** Keep at most ~400 points: the largest value in each log-frequency bin (the envelope that matters). */
function thin(hs: Harm[], val: (h: Harm) => number): { x: number[]; y: number[] } {
  if (hs.length <= 400) return { x: hs.map((h) => h.f), y: hs.map(val) };
  const f0 = hs[0].f;
  const f1 = hs[hs.length - 1].f;
  const bins = 400;
  const best = new Map<number, Harm>();
  for (const h of hs) {
    const b = Math.min(bins - 1, Math.floor((Math.log(h.f / f0) / Math.log(f1 / f0 || 2)) * bins));
    const cur = best.get(b);
    if (!cur || val(h) > val(cur)) best.set(b, h);
  }
  const pts = [...best.values()].sort((a, b) => a.f - b.f);
  return { x: pts.map((h) => h.f), y: pts.map(val) };
}

function graphs(s: RadState, hs: Harm[], worst: Harm): GraphSpec[] {
  const fa = 30e6;
  const fb = s.fMax;
  const std = RADIATED_STDS[s.std] ?? 'cispr32-b';
  // limit referred to r: one segment set below 1 GHz (QP), one above (AV)
  const limPts = (shift: number) => {
    const x: number[] = [];
    const y: number[] = [];
    const parts: [number, number, 'qp' | 'av'][] = [[fa, Math.min(fb, 1e9), 'qp']];
    if (fb > 1e9) parts.push([1e9, fb, 'av']);
    for (const [a, b, det] of parts) {
      const probe = radiatedLimit(std, Math.sqrt(a * b), det, s.dist);
      if (!probe) continue;
      const l = limitLine(probe.table, det, a, b, shift - distCorr(s.dist, probe.refDist));
      x.push(...l.x);
      y.push(...l.y);
    }
    return { x, y };
  };
  const lim = limPts(0);
  const limM = limPts(-s.margin);
  const tot = thin(hs, (h) => h.eDm + h.eCm);
  const series: GraphSpec['series'] = [
    { label: 'Limit', x: lim.x, y: lim.y, color: '#8b1e1e', dash: [6, 4], width: 1.6 },
    ...(s.margin !== 0 ? [{ label: `Limit − ${fdb(s.margin, 0)}`, x: limM.x, y: limM.y, color: '#c47b17', dash: [3, 3], width: 1.2 }] : []),
  ];
  const dmOn = hs.some((h) => h.eDm > 0);
  const cmOn = hs.some((h) => h.eCm > 0);
  if (dmOn && cmOn) {
    const dm = thin(hs, (h) => h.eDm);
    const cm = thin(hs, (h) => h.eCm);
    series.push({ label: 'Loop (DM)', x: dm.x, y: dm.y.map((v) => (v > 0 ? dBuV(v) : NaN)), color: '#4f8a8b', width: 1.3 }, { label: 'Cable (CM)', x: cm.x, y: cm.y.map((v) => (v > 0 ? dBuV(v) : NaN)), color: '#6b5b95', width: 1.3 });
  }
  series.push({ label: dmOn && cmOn ? 'Sum' : dmOn ? 'Loop (DM)' : 'Cable (CM)', x: tot.x, y: tot.y.map(dBuV), color: '#1f4e5f', width: 2.2 });
  const single = s.source === 'single';
  const g1: GraphSpec = {
    id: 'spectrum',
    title: 'Field vs limit',
    subtitle: `${s.std} at ${s.dist} m${s.gnd ? ', ground reflection' : ''}`,
    x: { label: 'Frequency', unit: 'Hz', log: true },
    y: [{ id: 'e', label: 'Field strength', unit: 'dBµV/m' }],
    series: single ? series.filter((x) => x.label.startsWith('Limit')) : series,
    markers: [{ x: worst.f, y: dBuV(worst.eDm + worst.eCm), axis: 'e', label: `${fdb(worst.lim - dBuV(worst.eDm + worst.eCm))}` }],
    xRange: [fa, fb],
    legend: 'below',
  };
  if (single) g1.markers!.push(...(worst.eDm > 0 && worst.eCm > 0 ? [{ x: worst.f, y: dBuV(worst.eDm), axis: 'e', label: 'DM', color: '#4f8a8b' }, { x: worst.f, y: dBuV(worst.eCm), axis: 'e', label: 'CM', color: '#6b5b95' }] : []));
  const out = [g1];
  if (!single) {
    // current spectrum (dBµA per mA of pulse amplitude → absolute for the loop current)
    const D = s.duty / 100;
    const de = Math.min(D, 1 - D);
    const fc1 = s.f0 / (Math.PI * de);
    const fc2 = 1 / (Math.PI * s.tr);
    const xHi = Math.max(fb, fc2 * 10);
    const N = 240;
    const xs: number[] = [];
    for (let i = 0; i <= N; i++) xs.push(s.f0 * (xHi / s.f0) ** (i / N));
    const env = (f: number) => trapHarmonic(f / s.f0, D, s.tr, s.f0, 'envelope');
    const amp = s.iDm > 0 ? s.iDm : 1e-3;
    const nMax = Math.min(Math.floor(xHi / s.f0), 2000);
    const hx: number[] = [];
    const hy: number[] = [];
    if (s.spectrum === 'exact') {
      for (let n = 1; n <= nMax; n++) {
        const c = trapHarmonic(n, D, s.tr, s.f0, 'exact');
        if (c > 1e-9) {
          hx.push(n * s.f0);
          hy.push(20 * Math.log10((c * amp) / Math.SQRT2 / 1e-6));
        }
      }
    }
    out.push({
      id: 'current',
      title: 'Current spectrum',
      subtitle: `${s.iDm > 0 ? `I_DM = ${si(s.iDm, 'A', 3)}` : 'per 1 mA'} pulse, rms per harmonic`,
      x: { label: 'Frequency', unit: 'Hz', log: true },
      y: [{ id: 'i', label: 'Harmonic current', unit: 'dBµA' }],
      series: [
        { label: 'Envelope', x: xs, y: xs.map((f) => 20 * Math.log10((env(f) * amp) / Math.SQRT2 / 1e-6)), color: '#1f4e5f', width: 2 },
        ...(hx.length ? [{ label: 'Exact harmonics', x: hx, y: hy, color: '#c47b17', width: 1 }] : []),
      ],
      vlines: [
        { value: fc1, label: '1/πτ', color: '#9a8f7a', dash: [4, 3] },
        { value: fc2, label: '1/πt_r', color: '#9a8f7a', dash: [4, 3] },
        { value: 30e6, label: '30 MHz', color: '#8b1e1e', dash: [2, 3] },
      ],
    });
  }
  return out;
}

export const def: CalcDef<RadState> = {
  id: ID,
  version: '0.1.0',
  method:
    'Small-loop (differential-mode) field E = 1.316×10⁻¹⁴·I·A·f²/r and short-cable (common-mode) field E = 6.28×10⁻⁷·I·f·L/r for the net cable current, ×2 for ground-plane reflection (Paul, Introduction to EMC 2e, ch. 10; Ott, EMC Engineering 2009, ch. 12), driven by the harmonics of a trapezoidal clock (envelope with corners 1/πτ and 1/πt_r, rms), compared with CISPR 32 / FCC 15.109 limits; closed-form solve for the largest loop area, currents or cable length.',
  fields,
  defaults,
  // Mode-switch harness round-trip flags from a state where the other factor of the solved product is 0
  // (loop current 0 while solving the area, cable length 0 while solving the CM current …) are expected:
  // any value of the unknown then meets the margin, the page keeps the entered value, so solving for a
  // different unknown from there need not return the value in the state.
  solve: {
    default: 'area',
    analysis: 'margin',
    options: [
      { key: 'margin', label: 'Margin of the entered design' },
      { key: 'area', label: 'Largest loop area' },
      { key: 'iDm', label: 'Largest loop current' },
      { key: 'iCm', label: 'Largest CM current' },
      { key: 'len', label: 'Longest cable' },
    ],
  },
  compute,
  load: (raw) => {
    const d = defaults();
    if (!raw || typeof raw !== 'object') return d;
    const m = { ...d, ...(raw as object) } as RadState;
    if (!['margin', 'area', 'iDm', 'iCm', 'len'].includes(m.solveFor)) m.solveFor = d.solveFor;
    if (!RADIATED_STDS[m.std]) m.std = d.std;
    if (m.dist !== 3 && m.dist !== 10) m.dist = d.dist;
    if (!(m.areaUnit in U_AREA)) m.areaUnit = d.areaUnit;
    if (!(m.lenUnit in U_L)) m.lenUnit = d.lenUnit;
    return m;
  },
  examples: [
    { id: 'clock-25', label: '25 MHz clock, 1 ns edges: largest loop for CISPR 32 B at 3 m', state: defaults() },
    { id: 'slow-edges', label: 'Same clock with 3 ns edges: how much margin?', state: { ...defaults(), solveFor: 'margin', tr: 3e-9, area: 2e-4 } },
    { id: 'cable-cm', label: 'USB cable on a 48 MHz board: largest CM current (FCC B)', state: { ...defaults(), solveFor: 'iCm', std: 'FCC 15.109 Class B', f0: 48e6, tr: 2e-9, iDm: 10e-3, area: 0.5e-4, iCm: 1e-6, len: 1.5 } },
    { id: 'single-300', label: 'One 300 MHz harmonic, 5 mA in 2 cm², free space at 3 m', state: { ...defaults(), solveFor: 'margin', source: 'single', f: 300e6, fUnit: 'MHz', iDm: 5e-3, area: 2e-4, iCm: 0, gnd: false } },
    { id: 'class-a-10m', label: 'Industrial 100 MHz bus, CISPR 32 Class A at 10 m: longest cable', state: { ...defaults(), solveFor: 'len', std: 'CISPR 32 Class A', dist: 10, f0: 100e6, tr: 0.5e-9, iDm: 15e-3, area: 0.5e-4, iCm: 3e-6, len: 2 } },
  ],
};
