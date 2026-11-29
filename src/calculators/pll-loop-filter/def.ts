/** PLL loop filter (charge pump, passive 2nd/3rd order) — calculator definition (DOM-free). */

import { type CalcDef, type CalcReport, type GraphSpec, type ResultItem, type TableSpec, InputError, errorReport, failReport } from '@/core/calc/types';
import type { FieldSpec, NumberField } from '@/core/form/form';
import { nearestE } from '@/core/eseries';
import { si } from '@/core/units';
import { U_CAP, U_FREQ, U_OHM } from '@/core/unitsets';
import { type Coeffs, type Parts, closedLoop, coeffs, crossover, design, openLoop, phaseMargin, poles, stepResponse } from './model';

export const ID = 'signal/pll-loop-filter';

const U_I: Record<string, number> = { mA: 1e-3, 'µA': 1e-6, A: 1 };
const U_KV: Record<string, number> = { 'MHz/V': 1e6, 'kHz/V': 1e3, 'GHz/V': 1e9, 'Hz/V': 1 };
const U_F: Record<string, number> = { ...U_FREQ, mHz: 1e-3 };
const U_R: Record<string, number> = { ...U_OHM, GΩ: 1e9 };

export type PartKey = 'r1' | 'c1' | 'c2' | 'r3' | 'c3';
export type Series = 'ideal' | 'E6' | 'E12' | 'E24' | 'E48' | 'E96';

export interface PllState {
  /** 'c1': design the parts from the bandwidth and phase margin; 'fc': analyse the entered parts */
  solveFor: 'c1' | 'fc';
  order: '2' | '3';
  fpd: number;
  fpdUnit: string;
  n: number;
  icp: number;
  icpUnit: string;
  kvco: number;
  kvcoUnit: string;
  fc: number;
  fcUnit: string;
  pm: number;
  t31: number;
  series: Series;
  r1: number;
  r1Unit: string;
  c1: number;
  c1Unit: string;
  c2: number;
  c2Unit: string;
  r3: number;
  r3Unit: string;
  c3: number;
  c3Unit: string;
  fstep: number;
  fstepUnit: string;
  ftol: number;
  ftolUnit: string;
}

export const defaults = (): PllState => ({
  solveFor: 'c1',
  order: '2',
  fpd: 10e6,
  fpdUnit: 'MHz',
  n: 240,
  icp: 2.5e-3,
  icpUnit: 'mA',
  kvco: 40e6,
  kvcoUnit: 'MHz/V',
  fc: 100e3,
  fcUnit: 'kHz',
  pm: 50,
  t31: 0.5,
  series: 'E24',
  r1: 1.8e3,
  r1Unit: 'kΩ',
  c1: 2.4e-9,
  c1Unit: 'nF',
  c2: 390e-12,
  c2Unit: 'pF',
  r3: 1e3,
  r3Unit: 'Ω',
  c3: 100e-12,
  c3Unit: 'pF',
  fstep: 10e6,
  fstepUnit: 'MHz',
  ftol: 1e3,
  ftolUnit: 'kHz',
});

const designMode = (r: any) => r.solveFor === 'c1';
/** A passive RC ladder has distinct poles; near T3/T1 = 1 the 3rd-order parts diverge (R3 → ∞, C3 → 0). */
const T31_MAX = 0.95;
const third = (r: any) => r.order === '3';
const R_MIN = 1e-2;
const R_MAX = 1e9;
const C_MIN = 1e-15;
const C_MAX = 1;

/** A filter part: computed (green) when designing; an input when analysing. ◎ switches between the two. */
const part = (key: PartKey, symbol: string, label: string, isR: boolean, help: string, extra: Partial<NumberField> = {}): NumberField => ({
  kind: 'number',
  key,
  symbol,
  label,
  units: isR ? U_R : U_CAP,
  unitKey: `${key}Unit`,
  min: isR ? R_MIN : C_MIN,
  max: isR ? R_MAX : C_MAX,
  solvable: true,
  solvedWhen: (_s, r) => designMode(r),
  onSolve: (_s, r) => (r.solveFor = 'c1'),
  onUnsolve: (_s, r) => (r.solveFor = 'fc'),
  help,
  limitNote: isR ? 'A resistor between 10 mΩ and 1 GΩ: outside that, the loop filter is not buildable.' : 'A capacitor between 1 fF and 1 F.',
  ...extra,
});
/** Bandwidth and phase margin: targets when designing, computed from the parts when analysing. */
const target = (f: Omit<NumberField, 'kind'>): NumberField => ({
  kind: 'number',
  ...f,
  solvable: true,
  solvedWhen: (_s, r) => !designMode(r),
  onSolve: (_s, r) => (r.solveFor = 'fc'),
  onUnsolve: (_s, r) => (r.solveFor = 'c1'),
});

const fields: FieldSpec[] = [
  {
    kind: 'section',
    title: 'Synthesiser',
    fields: [
      { kind: 'number', key: 'fpd', symbol: 'f_PD', label: 'Phase-detector freq.', units: U_FREQ, unitKey: 'fpdUnit', min: 1, max: 1e10, help: 'Comparison frequency at the PFD: the reference after its R divider. Reference spurs appear at multiples of it.', limitNote: 'The phase detector needs a frequency above 0.' },
      { kind: 'number', key: 'n', symbol: 'N', label: 'Feedback divider', min: 1, max: 1e7, help: 'Division ratio of the feedback divider, f_out = N·f_PD. A fractional value is fine (fractional-N).', limitNote: 'The feedback divider divides by 1 or more.' },
      { kind: 'number', key: 'icp', symbol: 'I_CP', label: 'Charge-pump current', units: U_I, unitKey: 'icpUnit', min: 1e-9, max: 1, help: 'Charge-pump output current; the phase-detector gain is K_φ = I_CP / 2π A/rad.', limitNote: 'Without charge-pump current the loop has no gain.' },
      { kind: 'number', key: 'kvco', symbol: 'K_VCO', label: 'VCO gain', units: U_KV, unitKey: 'kvcoUnit', min: 1, max: 1e11, help: 'Tuning sensitivity of the VCO at the operating point (it varies over the band: design at the mid value, check at both ends).', limitNote: 'A VCO that does not tune cannot be locked.' },
    ],
  },
  {
    kind: 'section',
    title: 'Loop',
    fields: [
      {
        kind: 'select',
        key: 'order',
        label: 'Loop filter',
        options: [
          { value: '2', label: '2nd order: R1, C1, C2' },
          { value: '3', label: '3rd order: + R3, C3' },
        ],
        // the entered parts of one order mean nothing for the other: design afresh (§5a)
        apply: (_v: string, s: any) => (s.solveFor = 'c1'),
        help: 'The 3rd-order filter adds an R3–C3 low-pass in front of the VCO that attenuates the reference spurs further, at the cost of a little phase.',
      },
      target({ key: 'fc', symbol: 'f_c', label: 'Loop bandwidth', units: U_F, unitKey: 'fcUnit', min: 1e-2, max: 1e9, help: 'Open-loop unity-gain (crossover) frequency. Typical: f_PD/10 or less; wider settles faster and suppresses VCO noise, narrower filters reference noise and spurs.', limitNote: 'A loop bandwidth must be above 0.' }),
      target({ key: 'pm', symbol: 'φ_M', label: 'Phase margin', suffix: '°', min: -180, max: 90, help: 'Open-loop phase above −180° at the crossover. 45–60° is usual: lower rings and peaks, higher settles slower.', limitNote: 'A passive type-2 loop has a phase margin below 90°; designs use 10–89°.' }),
      { kind: 'number', key: 't31', symbol: 'T3/T1', label: 'Pole ratio', min: 0.01, max: T31_MAX, visible: (_s, r) => third(r) && designMode(r), help: 'Ratio of the extra R3–C3 pole to the main pole. Larger puts the extra pole lower and attenuates spurs more, but as it approaches 1 R3 grows and C3 shrinks without bound; about 0.5 or less usually keeps C3 well above the VCO’s input capacitance.', limitNote: 'A passive RC filter cannot make two equal poles: as T3/T1 approaches 1, R3 grows and C3 shrinks without bound. This page accepts 0.01 to 0.95.' },
      {
        kind: 'select',
        key: 'series',
        label: 'Part values',
        options: [
          { value: 'ideal', label: 'Ideal (exact)' },
          { value: 'E6', label: 'E6' },
          { value: 'E12', label: 'E12' },
          { value: 'E24', label: 'E24' },
          { value: 'E48', label: 'E48' },
          { value: 'E96', label: 'E96' },
        ],
        visible: (_s, r) => designMode(r),
        help: 'Rounds the designed parts to the nearest preferred value; the page then analyses the rounded filter, so you see the bandwidth and phase margin you will build.',
      },
    ],
  },
  {
    kind: 'section',
    title: 'Loop filter parts',
    fields: [
      part('c2', 'C2', 'Shunt capacitor', false, 'From the charge-pump output to ground: sets the main pole with R1. It smooths the current pulses.'),
      part('r1', 'R1', 'Zero resistor', true, 'In series with C1: makes the stabilising zero at 1/(2π R1 C1).'),
      part('c1', 'C1', 'Zero capacitor', false, 'The large integrating capacitor in series with R1.'),
      part('r3', 'R3', 'Pole resistor', true, 'Series resistor of the extra low-pass toward the VCO.', { visible: (_s, r) => third(r) }),
      part('c3', 'C3', 'Pole capacitor', false, 'Capacitor at the VCO tuning input (include the VCO’s own input capacitance).', { visible: (_s, r) => third(r) }),
    ],
  },
  {
    kind: 'section',
    title: 'Lock time',
    collapsed: true,
    fields: [
      { kind: 'number', key: 'fstep', symbol: 'Δf', label: 'Frequency jump', units: U_FREQ, unitKey: 'fstepUnit', min: 1, max: 1e11, help: 'Size of the output-frequency step (a channel change).', limitNote: 'A jump must be more than 0.' },
      { kind: 'number', key: 'ftol', symbol: 'f_tol', label: 'Settled within', units: U_F, unitKey: 'ftolUnit', min: 1e-3, max: 1e11, help: 'Frequency error that counts as locked.', limitNote: 'A tolerance must be more than 0.' },
    ],
  },
];

const PART_NAME: Record<PartKey, string> = { r1: 'R1', c1: 'C1', c2: 'C2', r3: 'R3', c3: 'C3' };
const NAME: Record<string, string> = { fpd: 'Phase-detector frequency', n: 'Feedback divider', icp: 'Charge-pump current', kvco: 'VCO gain', fc: 'Loop bandwidth', pm: 'Phase margin', t31: 'Pole ratio', fstep: 'Frequency jump', ftol: 'Lock tolerance', r1: 'R1', c1: 'C1', c2: 'C2', r3: 'R3', c3: 'C3' };
const fHz = (v: number) => si(v, 'Hz', 4);
const fR = (v: number) => si(v, 'Ω', 4);
const fC = (v: number) => si(v, 'F', 4);
const fT = (v: number) => si(v, 's', 3);
const deg = (v: number) => `${v.toFixed(2)}°`.replace('-', '−');

export function compute(st: PllState): CalcReport {
  try {
    return run(st);
  } catch (err) {
    return errorReport(ID, err);
  }
}

function run(st: PllState): CalcReport {
  const s: PllState = { ...st };
  if (s.solveFor !== 'c1' && s.solveFor !== 'fc') throw new InputError(`Unknown solve-for choice "${String(s.solveFor)}".`, ['Design the parts (◎ on a part) or analyse them (◎ on the bandwidth).']);
  if (s.order !== '2' && s.order !== '3') throw new InputError(`Unknown filter order "${String(s.order)}".`, ['Choose the 2nd- or 3rd-order filter.']);
  const isThird = s.order === '3';
  const des = s.solveFor === 'c1';
  for (const k of ['fpd', 'n', 'icp', 'kvco', 'fstep', 'ftol'] as const) if (typeof s[k] !== 'number' || !(s[k] > 0)) throw new InputError(`${NAME[k]} must be more than 0.`, [`Enter a positive ${NAME[k].toLowerCase()}.`]);
  if (s.n < 1) throw new InputError('Feedback divider must be 1 or more.', ['The divider divides the VCO frequency down to the phase-detector frequency.']);
  if (des) {
    if (!(s.fc > 0)) throw new InputError('Loop bandwidth must be more than 0.', ['Enter the crossover frequency of the loop, such as 100 kHz.']);
    if (!(s.pm > 0 && s.pm < 90)) throw new InputError('Phase margin must be between 0° and 90°.', ['A passive type-2 loop has two integrators (−180°) and one zero that adds less than +90°, so the phase margin of a design is always below 90°. Use 45–60°.']);
    if (isThird && !(s.t31 > 0 && s.t31 <= T31_MAX)) throw new InputError('Pole ratio must be more than 0 and at most 0.95.', ['The extra pole T3 is a fraction of the main pole T1. A passive RC ladder always has distinct poles, so T3/T1 = 1 cannot be built; as it approaches 1, R3 grows without bound and C3 shrinks toward 0.', 'Use 0.2–0.6.']);
  } else {
    for (const k of (isThird ? ['r1', 'c1', 'c2', 'r3', 'c3'] : ['r1', 'c1', 'c2']) as PartKey[]) if (typeof s[k] !== 'number' || !(s[k] > 0)) throw new InputError(`${PART_NAME[k]} must be more than 0.`, ['Every part of the loop filter needs a positive value.']);
  }
  const K = (s.icp * s.kvco) / s.n;
  const fout = s.n * s.fpd;
  const fail = (msg: string, detail: (string | { eq: string })[]) => failReport(ID, msg, detail, { solveFor: s.solveFor });

  let ideal: Parts | null = null;
  let built: Parts;
  let dsg: ReturnType<typeof design> | null = null;
  if (des) {
    if (s.fc >= s.fpd / Math.PI)
      return fail(`The loop bandwidth (${fHz(s.fc)}) is not below the phase-detector frequency divided by π (${fHz(s.fpd / Math.PI)}).`, ['The phase detector samples the phase error once per reference cycle. Gardner’s analysis of sampled charge-pump loops puts the stability limit of the loop bandwidth in the region of f_PD/π; there the continuous-time model used here is meaningless.', 'Use a loop bandwidth of f_PD/10 or less: here at most about ' + fHz(s.fpd / 10) + '.']);
    const wc = 2 * Math.PI * s.fc;
    const phi = (s.pm * Math.PI) / 180;
    dsg = design(K, wc, phi, isThird, s.t31);
    if (!dsg.parts) {
      return fail(`A passive 3rd-order filter does not exist for a pole ratio of ${+s.t31.toPrecision(3)} at ${+s.pm.toPrecision(3)}° phase margin.`, ['The filter must make two real poles and one zero with positive parts; for these inputs the equations for R3 and C3 give negative or complex values.', 'Lower the pole ratio, or use the 2nd-order filter.']);
    }
    ideal = dsg.parts;
    const snap = (v: number) => (s.series === 'ideal' ? v : nearestE(v, s.series));
    built = { r1: snap(ideal.r1), c1: snap(ideal.c1), c2: snap(ideal.c2), r3: isThird ? snap(ideal.r3) : 0, c3: isThird ? snap(ideal.c3) : 0 };
    for (const k of (isThird ? ['r1', 'c1', 'c2', 'r3', 'c3'] : ['r1', 'c1', 'c2']) as PartKey[]) {
      const isR = k[0] === 'r';
      const v = built[k];
      if (v < (isR ? R_MIN : C_MIN) || v > (isR ? R_MAX : C_MAX)) {
        const big = v > (isR ? R_MAX : C_MAX);
        return fail(`${PART_NAME[k]} would be ${isR ? fR(v) : fC(v)}, ${big ? 'more' : 'less'} than a buildable part (${isR ? (big ? '1 GΩ' : '10 mΩ') : big ? '1 F' : '1 fF'}).`, ['The capacitors scale with the loop gain I_CP·K_VCO/N divided by the square of the loop bandwidth, and the resistors inversely.', { eq: 'A0 = C1 + C2 + C3 ≈ I_CP × K_VCO / (N × ω_c²)' }, isThird && (k === 'r3' || k === 'c3') && (k === 'r3') === big ? `Lower the pole ratio T3/T1 (${+s.t31.toPrecision(3)}): near 1 it drives R3 up and C3 down without bound.` : big === !isR ? 'Raise the loop bandwidth, or lower the charge-pump current or the VCO gain.' : 'Lower the loop bandwidth, or raise the charge-pump current.']);
      }
    }
  } else built = { r1: s.r1, c1: s.c1, c2: s.c2, r3: isThird ? s.r3 : 0, c3: isThird ? s.c3 : 0 };

  const c = coeffs(built);
  const wcB = crossover(K, c);
  if (wcB == null) return fail('The loop gain never crosses 0 dB between 1 mHz and 10 THz with these parts.', ['The open-loop gain I_CP·K_VCO·Z(s)/(N s) falls with frequency; its crossover is the loop bandwidth.', 'Check the units of the parts, the charge-pump current and the VCO gain.']);
  const fcB = wcB / (2 * Math.PI);
  const pmB = phaseMargin(K, c, wcB);
  const { t1, t3 } = poles(c);
  if (des) {
    s.r1 = built.r1;
    s.c1 = built.c1;
    s.c2 = built.c2;
    if (isThird) {
      s.r3 = built.r3;
      s.c3 = built.c3;
    }
  } else {
    s.fc = fcB;
    s.pm = pmB;
  }
  // ── closed loop
  const wn = Math.sqrt(K / c.a0);
  const zeta = (c.t2 * wn) / 2;
  const fGrid = Array.from({ length: 241 }, (_, i) => fcB * 10 ** (-2.5 + (5 * i) / 240));
  const cl = fGrid.map((f) => closedLoop(K, c, 2 * Math.PI * f));
  const peak = Math.max(...cl);
  const f3 = (() => {
    const g = (lf: number) => Math.log(closedLoop(K, c, 2 * Math.PI * Math.exp(lf))) - Math.log(Math.SQRT1_2);
    const lo = Math.log(fcB * 1e-3);
    const hi = Math.log(fcB * 1e3);
    let a = lo;
    let fa = g(a);
    const n = 300;
    for (let i = 1; i <= n; i++) {
      const b = lo + ((hi - lo) * i) / n;
      const fb = g(b);
      if (fa > 0 && fb <= 0) {
        // first downward crossing of −3 dB (after any peaking the response only falls)
        let x0 = a;
        let x1 = b;
        for (let k = 0; k < 60; k++) {
          const m = (x0 + x1) / 2;
          if (g(m) > 0) x0 = m;
          else x1 = m;
        }
        return Math.exp((x0 + x1) / 2);
      }
      a = b;
      fa = fb;
    }
    return NaN;
  })();
  const step = stepResponse(built, s.icp, s.kvco, s.n, wcB, s.ftol / s.fstep);
  const lockApprox = zeta < 1 && s.ftol < s.fstep ? -Math.log((s.ftol / s.fstep) * Math.sqrt(1 - zeta * zeta)) / (zeta * wn) : NaN;
  const wref = 2 * Math.PI * s.fpd;
  const spurPole = isThird ? 10 * Math.log10(1 + (wref * built.r3 * built.c3) ** 2) : 0;
  const gRef = 20 * Math.log10(openLoop(K, c, wref).mag);

  const results: ResultItem[] = [];
  const warnings: string[] = [];
  const notes: string[] = [];
  const item = (key: string, label: string, value: number | null, unit: string, display: string, extra: Partial<ResultItem> = {}): ResultItem => ({ key, label, value, unit, display, ...extra });
  const partKeys = (isThird ? ['c2', 'r1', 'c1', 'r3', 'c3'] : ['c2', 'r1', 'c1']) as PartKey[];
  if (des) {
    for (const k of partKeys) {
      const v = built[k];
      const isR = k[0] === 'r';
      const id = ideal![k];
      results.push(item(k, PART_NAME[k], v, isR ? 'Ω' : 'F', isR ? fR(v) : fC(v), { symbol: PART_NAME[k], primary: k === 'c2' || k === 'r1' || k === 'c1', solved: true, note: s.series === 'ideal' ? 'exact' : `${s.series} · ideal ${isR ? fR(id) : fC(id)} (${((v / id - 1) * 100).toFixed(1).replace('-', '−')} %)` }));
    }
    const dfc = (fcB / s.fc - 1) * 100;
    results.push(
      item('fcBuilt', 'Loop bandwidth as built', fcB, 'Hz', fHz(fcB), { symbol: 'f_c', primary: true, tone: Math.abs(dfc) > 10 ? 'warn' : '', note: s.series === 'ideal' ? 'exact design' : `${dfc >= 0 ? '+' : ''}${dfc.toFixed(1)} % from the target`.replace('-', '−') }),
      item('pmBuilt', 'Phase margin as built', pmB, '°', deg(pmB), { symbol: 'φ_M', primary: true, tone: pmB < 30 ? 'fail' : Math.abs(pmB - s.pm) > 3 ? 'warn' : '', note: s.series === 'ideal' ? 'exact design' : `${(pmB - s.pm >= 0 ? '+' : '')}${(pmB - s.pm).toFixed(2)}° from the target`.replace('-', '−') }),
    );
  } else {
    results.push(
      item('fc', 'Loop bandwidth', fcB, 'Hz', fHz(fcB), { symbol: 'f_c', primary: true, solved: true, note: 'open-loop crossover' }),
      item('pm', 'Phase margin', pmB, '°', deg(pmB), { symbol: 'φ_M', primary: true, solved: true, tone: pmB <= 0 ? 'fail' : pmB < 30 ? 'warn' : '' }),
    );
  }
  results.push(
    item('lock', 'Lock time', step.lock, 's', step.lock == null ? `> ${fT(step.tEnd)}` : fT(step.lock), { symbol: 't_lock', primary: true, note: `${fHz(s.fstep)} jump to within ${fHz(s.ftol)}, linear loop` }),
    item('fout', 'Output frequency', fout, 'Hz', fHz(fout), { symbol: 'f_out', group: 'Loop', note: 'N · f_PD' }),
    item('ratio', 'Bandwidth / PD frequency', fcB / s.fpd, '', `1 / ${+(s.fpd / fcB).toPrecision(3)}`, { symbol: 'f_c/f_PD', group: 'Loop', tone: fcB > s.fpd / 10 ? 'warn' : 'pass' }),
    item('fz', 'Zero', 1 / (2 * Math.PI * c.t2), 'Hz', fHz(1 / (2 * Math.PI * c.t2)), { symbol: 'f_z', group: 'Loop', note: '1/(2π R1 C1)' }),
    item('fp1', 'Main pole', 1 / (2 * Math.PI * t1), 'Hz', fHz(1 / (2 * Math.PI * t1)), { symbol: 'f_p1', group: 'Loop', note: '1/(2π T1)' }),
    ...(isThird ? [item('fp3', 'Extra pole', 1 / (2 * Math.PI * t3), 'Hz', fHz(1 / (2 * Math.PI * t3)), { symbol: 'f_p3', group: 'Loop', note: `T3/T1 = ${(t3 / t1).toPrecision(3)}` })] : []),
    item('gamma', 'Capacitor ratio', built.c1 / built.c2, '', `${(built.c1 / built.c2).toPrecision(4)}`, { symbol: 'C1/C2', group: 'Loop' }),
    item('a0', 'Total capacitance', c.a0, 'F', fC(c.a0), { symbol: 'A0', group: 'Loop' }),
    item('wn', 'Natural frequency (2nd-order approx.)', wn / (2 * Math.PI), 'Hz', fHz(wn / (2 * Math.PI)), { symbol: 'f_n', group: 'Closed loop', note: '√(K/A0)/2π' }),
    item('zeta', 'Damping (2nd-order approx.)', zeta, '', zeta.toFixed(3), { symbol: 'ζ', group: 'Closed loop', note: 'T2 ω_n / 2' }),
    item('f3', 'Closed-loop −3 dB bandwidth', Number.isFinite(f3) ? f3 : null, 'Hz', Number.isFinite(f3) ? fHz(f3) : '—', { symbol: 'f_3dB', group: 'Closed loop' }),
    item('peak', 'Closed-loop peaking', 20 * Math.log10(peak), 'dB', `${(20 * Math.log10(peak)).toFixed(2)} dB`, { symbol: 'M_p', group: 'Closed loop', tone: 20 * Math.log10(peak) > 3 ? 'warn' : '' }),
    item('lockApprox', 'Lock time, 2nd-order formula', Number.isFinite(lockApprox) ? lockApprox : null, 's', Number.isFinite(lockApprox) ? fT(lockApprox) : '—', { symbol: 't_lock,2', group: 'Closed loop', note: '−ln(tol √(1 − ζ²)/Δf)/(ζ ω_n)' }),
    item('gRef', 'Loop gain at f_PD', gRef, 'dB', `${gRef.toFixed(1)} dB`.replace('-', '−'), { symbol: '|G(f_PD)|', group: 'Reference spurs', note: 'open-loop attenuation of a disturbance at f_PD' }),
  );
  if (isThird) results.push(item('spurPole', 'Extra-pole attenuation at f_PD', spurPole, 'dB', `${spurPole.toFixed(1)} dB`, { symbol: 'A_p3', group: 'Reference spurs', note: '√(1 + (2π f_PD R3 C3)²) on the spurs' }));
  // ── warnings
  if (pmB <= 0) warnings.push(`The phase margin is ${deg(pmB)}: the loop is unstable and will not lock. Increase R1 or C1 (move the zero lower) or reduce the charge-pump current.`);
  else if (pmB < 30) warnings.push(`A phase margin of ${deg(pmB)} gives strong ringing and ${(20 * Math.log10(peak)).toFixed(1)} dB of closed-loop peaking. Aim for 45–60°.`);
  if (fcB > s.fpd / 10) warnings.push(`The loop bandwidth (${fHz(fcB)}) is above f_PD/10 (${fHz(s.fpd / 10)}): the continuous-time model is optimistic, the sampling delay of the phase detector eats phase margin and reference spurs are poorly filtered. Narrow the loop or raise f_PD.`);
  if (step.lock == null) warnings.push(`The loop has not settled to ${fHz(s.ftol)} within ${fT(step.tEnd)} of simulated time: check the phase margin.`);
  if (isThird && built.c3 < 10e-12) warnings.push(`C3 (${fC(built.c3)}) is comparable to a VCO’s own tuning-port capacitance (several pF), which then dominates the extra pole. Lower the pole ratio T3/T1 or the bandwidth, or include the VCO capacitance in C3.`);
  if (isThird && built.r3 > 100e3) warnings.push(`R3 (${fR(built.r3)}) is very large: its thermal noise reaches the VCO unsuppressed above f_c, and leakage at the tuning port shifts the voltage. Lower the pole ratio T3/T1.`);
  if (des && s.series !== 'ideal') notes.push(`Parts rounded to ${s.series}; bandwidth and phase margin are those of the rounded filter. Capacitor tolerance (±5–10 %) and K_VCO across the band move them further.`);
  notes.push('Linear continuous-time model (f_c ≪ f_PD). The lock time is for a small step with the loop in its linear range: large jumps start with cycle slips or a charge-pump-limited slew, and most synthesisers pre-tune the VCO band first.');
  if (isThird) notes.push('Add the VCO’s tuning-port capacitance to C3, and keep R3 moderate: its thermal noise reaches the VCO without loop suppression above f_c.');

  const tables: TableSpec[] = [];
  if (des) {
    tables.push({
      id: 'parts',
      title: 'Ideal and rounded parts',
      columns: [
        { key: 'part', label: 'Part', align: 'left' },
        { key: 'ideal', label: 'Ideal' },
        { key: 'built', label: s.series === 'ideal' ? 'Used' : s.series },
        { key: 'err', label: 'Error', unit: '%' },
      ],
      rows: partKeys.map((k) => ({ part: PART_NAME[k], ideal: ideal![k], built: built[k], err: (built[k] / ideal![k] - 1) * 100 })),
      display: partKeys.map((k) => ({ part: PART_NAME[k], ideal: k[0] === 'r' ? fR(ideal![k]) : fC(ideal![k]), built: k[0] === 'r' ? fR(built[k]) : fC(built[k]), err: `${((built[k] / ideal![k] - 1) * 100).toFixed(2)}`.replace('-', '−') })),
      note: `Designed for f_c = ${fHz(s.fc)}, φ_M = ${s.pm}°; T1 = ${fT(dsg!.t1)}, T2 = ${fT(dsg!.t2)}${isThird ? `, T3 = ${fT(dsg!.t3)}` : ''}.`,
    });
  }
  const report: CalcReport = { calc: ID, ok: true, solveFor: s.solveFor, results, graphs: graphs(s, K, c, fcB, pmB, fGrid, cl, step, f3), tables, warnings, notes };
  report.status = pmB <= 0 ? { text: 'UNSTABLE', tone: 'fail' } : undefined;
  report.summary = `${isThird ? '3rd' : '2nd'}-order filter · f_out = ${fHz(fout)} · f_c = ${fHz(fcB)}, φ_M = ${deg(pmB)} · K = ${si(K, '', 4)}A/(V·s)`;
  report.details = { K, fout, fc: fcB, pm: pmB, t1, t2: c.t2, t3, a0: c.a0, a1: c.a1, a2: c.a2, wn, zeta, lock: step.lock, lockApprox, f3, peak, parts: built, ideal };
  return report;
}

function graphs(s: PllState, K: number, c: Coeffs, fcB: number, pmB: number, fGrid: number[], cl: number[], step: ReturnType<typeof stepResponse>, f3: number): GraphSpec[] {
  const ol = fGrid.map((f) => openLoop(K, c, 2 * Math.PI * f));
  const open: GraphSpec = {
    id: 'open',
    title: 'Open-loop gain and phase',
    x: { label: 'Frequency', unit: 'Hz', log: true },
    y: [
      { id: 'g', label: 'Gain', unit: 'dB' },
      { id: 'p', label: 'Phase', unit: '°', side: 'right', min: -270, max: -90 },
    ],
    series: [
      { label: '|G|', x: fGrid, y: ol.map((o) => 20 * Math.log10(o.mag)), axis: 'g', width: 2.2, color: '#1f4e5f' },
      { label: '∠G', x: fGrid, y: ol.map((o) => Math.max(-270, o.phase)), axis: 'p', width: 1.8, color: '#c47b17' },
    ],
    hlines: [
      { value: 0, label: '', axis: 'g', color: '#9a8f7a', dash: [3, 3] },
      { value: -180, label: '−180°', axis: 'p', color: '#8b1e1e', dash: [6, 4] },
    ],
    vlines: [{ value: fcB, label: `f_c = ${fHz(fcB)}`, color: '#9a8f7a' }],
    markers: [{ x: fcB, y: pmB - 180, axis: 'p', label: `φ_M = ${pmB.toFixed(1)}°` }],
  };
  const closed: GraphSpec = {
    id: 'closed',
    title: 'Closed-loop response',
    subtitle: 'output / reference, normalised to N',
    x: { label: 'Frequency', unit: 'Hz', log: true },
    y: [{ id: 'g', label: 'Gain', unit: 'dB' }],
    series: [{ label: '|T|', x: fGrid, y: cl.map((v) => 20 * Math.log10(v)), axis: 'g', width: 2.2, color: '#1f4e5f' }],
    hlines: [{ value: -3, label: '−3 dB', axis: 'g', color: '#9a8f7a', dash: [3, 3] }],
    vlines: Number.isFinite(f3) ? [{ value: f3, label: `f_3dB = ${fHz(f3)}`, color: '#9a8f7a' }] : [],
  };
  const tEnd = Math.min(step.tEnd, step.lock != null ? Math.max(step.lock * 1.6, 10 / (2 * Math.PI * fcB)) : step.tEnd);
  const idx = step.t.findIndex((t) => t > tEnd);
  const tt = idx > 0 ? step.t.slice(0, idx) : step.t;
  const ee = idx > 0 ? step.e.slice(0, idx) : step.e;
  // |error| on a log axis shows the exponential tail down to the tolerance; the zero crossings of the ringing are notches
  const floor = s.ftol / 1e3;
  const lockG: GraphSpec = {
    id: 'lock',
    title: 'Frequency settling after a jump',
    subtitle: `${fHz(s.fstep)} step, linear loop`,
    x: { label: 'Time', unit: 's' },
    y: [{ id: 'f', label: '|Frequency error|', unit: 'Hz', log: true, min: floor, max: s.fstep * 2 }],
    series: [{ label: '|f_err|', x: tt, y: ee.map((e) => Math.max(Math.abs(e * s.fstep), floor)), axis: 'f', width: 2, color: '#1f4e5f' }],
    hlines: [{ value: s.ftol, label: `f_tol = ${fHz(s.ftol)}`, axis: 'f', color: '#8b1e1e', dash: [6, 4] }],
    vlines: step.lock != null ? [{ value: step.lock, label: `t_lock = ${fT(step.lock)}`, color: '#2f7d4f' }] : [],
  };
  return [open, closed, lockG];
}

export const def: CalcDef<PllState> = {
  id: ID,
  version: '0.1.0',
  method: 'Charge-pump PLL with a passive 2nd- or 3rd-order loop filter, exact transimpedance Z(s) = (1 + sT2)/(s(A0 + A1s + A2s²)); design for loop bandwidth and phase margin with γ = 1 (Keese, National AN-1001; Banerjee, PLL Performance, Simulation and Design, 5th ed.), E-series rounding then exact analysis of the rounded filter (crossover by Brent, phase margin, closed loop), lock time by simulating the linear loop’s frequency step (and Banerjee’s 2nd-order estimate), reference-spur attenuation of the extra pole.',
  fields,
  defaults,
  // Harness round-trip flags kept on purpose (§12.3): in design mode f_c and φ_M are targets while the written-back
  // parts are E-series rounded, so analysing them gives the as-built values (101.9 kHz, 49.0° for the defaults);
  // and designing from an analysed f_c/φ_M gives the γ = 1 filter, not the arbitrary parts that were analysed
  // (three parts, two targets).
  solve: {
    default: 'c1',
    analysis: 'fc',
    options: [
      { key: 'c1', label: 'Design the parts for f_c and φ_M' },
      { key: 'fc', label: 'Analyse the entered parts' },
    ],
  },
  compute,
  examples: [
    { id: 'design-2', label: '2.4 GHz synthesiser: 10 MHz PFD, 100 kHz loop, 50°, E24 parts', state: defaults() },
    { id: 'design-3', label: '3rd order for spur suppression: 1 MHz PFD, 20 kHz loop, 55°, T3/T1 = 0.5', state: { ...defaults(), order: '3', fpd: 1e6, n: 2400, icp: 5e-3, kvco: 50e6, fc: 20e3, pm: 55, t31: 0.5, series: 'E12', solveFor: 'c1' } },
    { id: 'ideal', label: 'Ideal parts: 25 MHz PFD, fractional-N 160.4, 200 kHz, 60°', state: { ...defaults(), fpd: 25e6, n: 160.4, icp: 4e-3, kvco: 25e6, fc: 200e3, pm: 60, series: 'ideal', solveFor: 'c1' } },
    { id: 'analyse', label: 'Analyse the built default filter: 1.8 kΩ, 2.4 nF, 390 pF', state: { ...defaults(), solveFor: 'fc' } },
    { id: 'low-pm', label: 'Analyse: C2 = 1.5 nF instead of 390 pF (phase margin drops to 26°)', state: { ...defaults(), c2: 1.5e-9, c2Unit: 'nF', solveFor: 'fc' } },
    { id: 'wide', label: 'Wide loop: 1 MHz bandwidth on a 5 MHz PFD (warning)', state: { ...defaults(), fpd: 5e6, n: 480, fc: 1e6, fcUnit: 'MHz', pm: 50, series: 'E24', solveFor: 'c1' } },
  ],
};
