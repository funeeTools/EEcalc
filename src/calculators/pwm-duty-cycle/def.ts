/** PWM Duty Cycle — calculator definition (inputs, solve-for, report). DOM-free. */

import type { CalcDef, CalcReport, ErrorDetailItem, GraphSpec, ResultItem } from '@/core/calc/types';
import { InputError, emptyReport, errorReport, failReport } from '@/core/calc/types';
import { invert } from '@/core/calc/solve';
import type { FieldSpec } from '@/core/form/form';
import { si } from '@/core/units';
import { envelopeAt, levels, rcFilter, timer, type RcFilter } from './model';

export const ID = 'power/pwm-duty-cycle';

/** Which two of the four timing values are typed: f & D, t_on & t_off, or f & t_on. */
export type Timing = 'fd' | 'onoff' | 'fon';

export interface PwmState {
  /** vout: analysis · duty: duty for a target average · c / r: filter part for a target ripple */
  solveFor: 'vout' | 'duty' | 'c' | 'r';
  timing: Timing;
  f: number;
  fUnit: string;
  /** duty cycle, % */
  duty: number;
  tOn: number;
  tOnUnit: string;
  tOff: number;
  tOffUnit: string;
  vHigh: number;
  vLow: number;
  /** average (DC) output: of the PWM, or at the filter output when the filter is on */
  vout: number;
  filter: boolean;
  r: number;
  rUnit: string;
  c: number;
  cUnit: string;
  rl: number | null;
  rlUnit: string;
  /** output ripple, V peak-to-peak */
  ripple: number;
  rippleUnit: string;
  /** settling band, % of the final value */
  band: number;
  useTimer: boolean;
  fTim: number;
  fTimUnit: string;
  counterBits: number;
  bitsReq: number | null;
}

export const defaults = (): PwmState => ({
  solveFor: 'duty',
  timing: 'fd',
  f: 10e3,
  fUnit: 'kHz',
  duty: 30.303030303030305,
  tOn: 30.303030303030305e-6,
  tOnUnit: 'µs',
  tOff: 69.6969696969697e-6,
  tOffUnit: 'µs',
  vHigh: 3.3,
  vLow: 0,
  vout: 1,
  filter: true,
  r: 10e3,
  rUnit: 'kΩ',
  c: 1e-6,
  cUnit: 'µF',
  rl: null,
  rlUnit: 'kΩ',
  ripple: 6.9697e-3,
  rippleUnit: 'mV',
  band: 1,
  useTimer: true,
  fTim: 16e6,
  fTimUnit: 'MHz',
  counterBits: 16,
  bitsReq: 8,
});

// Unit lists carry every prefix a solved value can reach (core unit fitting only uses listed prefixes).
const U_F: Record<string, number> = { kHz: 1e3, Hz: 1, MHz: 1e6, mHz: 1e-3, 'µHz': 1e-6, GHz: 1e9 };
const U_T: Record<string, number> = { 'µs': 1e-6, ns: 1e-9, ms: 1e-3, s: 1, ps: 1e-12 };
const U_R: Record<string, number> = { 'kΩ': 1e3, 'Ω': 1, 'MΩ': 1e6, 'mΩ': 1e-3, 'GΩ': 1e9, 'TΩ': 1e12 };
const U_C: Record<string, number> = { nF: 1e-9, 'µF': 1e-6, pF: 1e-12, mF: 1e-3, F: 1, fF: 1e-15 };
const U_V: Record<string, number> = { mV: 1e-3, V: 1, 'µV': 1e-6, nV: 1e-9, pV: 1e-12 };
const U_FT: Record<string, number> = { MHz: 1e6, kHz: 1e3, Hz: 1, GHz: 1e9 };

// Consistent limits: f ≥ 5 µHz covers t_on + t_off ≤ 2·10⁵ s, and t ≤ 10⁵ s covers a whole period at f = 10 µHz,
// so a solved f, t_on or t_off never leaves its range.
const LIM = { f: [5e-6, 1e9], t: [0, 1e5], r: [1e-3, 1e12], c: [1e-15, 10] } as const;

const solvingTarget = (s: PwmState) => s.solveFor === 'c' || s.solveFor === 'r';
const filterOn = (s: Record<string, any>) => !!s.filter;
/** Leave a duty solve when a timing field other than f/D becomes typed. */
const leaveDuty = (root: Record<string, any>) => {
  if (root.solveFor === 'duty') root.solveFor = 'vout';
};

const fields: FieldSpec[] = [
  {
    kind: 'section',
    title: 'Timing',
    note: 'Two of f, D, t_on, t_off are typed; the others are calculated. Click ◎ on a green one to type it instead.',
    fields: [
      {
        kind: 'number', key: 'f', symbol: 'f', label: 'Frequency', units: U_F, unitKey: 'fUnit', unitFamily: 'none', solvable: true, min: LIM.f[0], max: LIM.f[1],
        solvedWhen: (_s, root) => root.timing === 'onoff',
        onSolve: (_s, root) => { root.timing = 'onoff'; leaveDuty(root); },
        onUnsolve: (_s, root) => (root.timing = 'fon'),
        limitNote: 'This page covers PWM frequencies from 10 µHz (periods of a day, slow heater or irrigation control) to 1 GHz.',
        help: 'PWM frequency, 1/T. The period T is shown in the results.',
      },
      {
        kind: 'number', key: 'duty', symbol: 'D', label: 'Duty cycle', suffix: '%', solvable: true, min: 0, max: 100, digits: 6,
        solvedWhen: (_s, root) => root.timing !== 'fd' || root.solveFor === 'duty',
        onSolve: (_s, root) => (root.solveFor = 'duty'),
        onUnsolve: (_s, root) => {
          root.timing = 'fd';
          leaveDuty(root);
        },
        limitNote: 'The duty cycle is the share of each period spent at the high level, so it lies between 0 and 100 %.',
        help: 'Share of the period at the high level: D = t_on/T. Click ◎ (with f and D typed) to solve D for a target average output.',
      },
      {
        kind: 'number', key: 'tOn', symbol: 't_on', label: 'On-time', units: U_T, unitKey: 'tOnUnit', solvable: true, min: LIM.t[0], max: LIM.t[1],
        solvedWhen: (_s, root) => root.timing === 'fd',
        onSolve: (_s, root) => (root.timing = 'fd'),
        onUnsolve: (_s, root) => { root.timing = 'fon'; leaveDuty(root); },
        limitNote: 'A time cannot be negative.',
        help: 'Time at the high level in each period, D·T (the pulse width).',
      },
      {
        kind: 'number', key: 'tOff', symbol: 't_off', label: 'Off-time', units: U_T, unitKey: 'tOffUnit', solvable: true, min: LIM.t[0], max: LIM.t[1],
        solvedWhen: (_s, root) => root.timing !== 'onoff',
        onSolve: (_s, root) => (root.timing = 'fd'),
        onUnsolve: (_s, root) => { root.timing = 'onoff'; leaveDuty(root); },
        limitNote: 'A time cannot be negative.',
        help: 'Time at the low level in each period, (1 − D)·T.',
      },
    ],
  },
  {
    kind: 'section',
    title: 'Levels',
    fields: [
      { kind: 'number', key: 'vHigh', symbol: 'V_H', label: 'High level', unit: 'V', min: -1e4, max: 1e4, limitNote: 'This page covers PWM levels up to ±10 kV.', help: 'Voltage during the on-time (the supply of a push-pull driver or GPIO pin).' },
      { kind: 'number', key: 'vLow', symbol: 'V_L', label: 'Low level', unit: 'V', min: -1e4, max: 1e4, limitNote: 'This page covers PWM levels up to ±10 kV.', help: 'Voltage during the off-time: 0 V for a unipolar output, negative for a bipolar (H-bridge or ±supply) output.' },
      {
        kind: 'number', key: 'vout', symbol: 'V_avg', label: 'Average output', unit: 'V', solvable: true, min: -1e4, max: 1e4, digits: 6,
        solvedWhen: (_s, root) => root.solveFor !== 'duty',
        onSolve: (_s, root) => (root.solveFor = 'vout'),
        onUnsolve: (_s, root) => {
          root.solveFor = 'duty';
          root.timing = 'fd';
        },
        limitNote: 'This page covers PWM levels up to ±10 kV.',
        help: 'DC (average) value: of the PWM itself, or at the filter output when the RC filter is on (a load resistor divides it). Click ◎ to make it a target and solve the duty cycle.',
      },
    ],
  },
  {
    kind: 'section',
    title: 'RC low-pass filter',
    note: 'Series R from the PWM driver, C to ground: turns the PWM into a DC level.',
    fields: [
      { kind: 'toggle', key: 'filter', label: 'RC filter', on: 'On', off: 'Off', apply: (v, _s, root) => { if (!v && (root.solveFor === 'c' || root.solveFor === 'r')) root.solveFor = 'vout'; } },
      { kind: 'number', key: 'r', symbol: 'R', label: 'Series resistor', units: U_R, unitKey: 'rUnit', solvable: true, visible: filterOn, min: LIM.r[0], max: LIM.r[1], onUnsolve: (_s, root) => (root.solveFor = 'vout'), limitNote: 'A 0 Ω resistor is a wire: the capacitor would load the driver directly and nothing would be filtered.', help: 'Include the driver’s output resistance (tens of ohms for a GPIO pin) if R is small.' },
      { kind: 'number', key: 'c', symbol: 'C', label: 'Capacitor', units: U_C, unitKey: 'cUnit', solvable: true, visible: filterOn, min: LIM.c[0], max: LIM.c[1], onUnsolve: (_s, root) => (root.solveFor = 'vout'), limitNote: 'The capacitor must be more than 0 to filter anything; this page goes up to 10 F.' },
      { kind: 'number', key: 'rl', symbol: 'R_L', label: 'Load resistance', units: U_R, unitKey: 'rlUnit', optional: true, zeroHint: 'none (open)', visible: filterOn, min: 1e-3, max: 1e15, limitNote: 'A 0 Ω load shorts the output.', help: 'Whatever reads the filtered voltage (an op-amp input is effectively open). Blank = no load.' },
      {
        kind: 'number', key: 'ripple', symbol: 'ΔV_pp', label: 'Output ripple', units: U_V, unitKey: 'rippleUnit', solvable: true, visible: filterOn, min: 0, max: 2e4,
        solvedWhen: (_s, root) => root.solveFor !== 'c' && root.solveFor !== 'r',
        onSolve: (_s, root) => (root.solveFor = 'vout'),
        onUnsolve: (_s, root) => (root.solveFor = 'c'),
        limitNote: 'Ripple is a peak-to-peak voltage, so it cannot be negative.',
        help: 'Peak-to-peak ripple at the filter output in steady state (exact for a first-order RC). Click ◎ to make it a target and solve C (or then ◎ R).',
      },
      { kind: 'number', key: 'band', symbol: 'ε', label: 'Settling band', suffix: '%', visible: filterOn, min: 0.001, max: 50, limitNote: 'The band is a percentage of the final value between 0.001 % and 50 %.', help: 'Settling time is measured from power-up (0 V) until the average output is within this percentage of its final value: t_s = τ·ln(100 %/ε). 0.4 % ≈ ½ LSB of 8 bits.' },
    ],
  },
  {
    kind: 'section',
    title: 'Timer (MCU)',
    collapsed: false,
    fields: [
      { kind: 'toggle', key: 'useTimer', label: 'Timer quantization', on: 'On', off: 'Off' },
      { kind: 'number', key: 'fTim', symbol: 'f_tim', label: 'Timer clock', units: U_FT, unitKey: 'fTimUnit', unitFamily: 'none', visible: (s) => !!s.useTimer, min: 1, max: 1e11, limitNote: 'The timer clock is the counter’s tick rate after any prescaler, between 1 Hz and 100 GHz here.', help: 'Counter tick rate after the prescaler. One PWM period is N = T·f_tim ticks (rounded).' },
      { kind: 'number', key: 'counterBits', symbol: 'w', label: 'Counter width', suffix: 'bit', integer: true, visible: (s) => !!s.useTimer, min: 1, max: 64, limitNote: 'Timer counters are 1 to 64 bits wide (8, 16 and 32 are common).', help: 'Width of the period register: the period must fit in 2^w ticks.' },
      { kind: 'number', key: 'bitsReq', symbol: 'n_min', label: 'Required resolution', suffix: 'bit', integer: true, optional: true, zeroHint: 'no check', visible: (s) => !!s.useTimer, min: 1, max: 64, limitNote: 'Resolution is a whole number of bits from 1 to 64.', help: 'Optional: the number of duty steps you need, as bits (8 bits = 256 steps). The page checks log₂(N) against it.' },
    ],
  },
];

const fV = (v: number, d = 4) => si(v, 'V', d);
const fT = (t: number, d = 4) => si(t, 's', d);
const pc = (x: number, d = 4) => `${+(x * 100).toPrecision(d)} %`;

export function compute(st: PwmState): CalcReport {
  try {
    return run(st);
  } catch (e) {
    return { ...errorReport(ID, e), solveFor: st.solveFor };
  }
}

function num(name: string, v: unknown): number {
  if (typeof v !== 'number' || !Number.isFinite(v)) throw new InputError(`${name} is not a number.`, [`${name} needs a finite number, such as 10k, 3.3 or 50.`]);
  return v;
}

/** Normalise combinations an API call can produce: a duty solve always types f (timing f & D). */
function sync(s: PwmState): void {
  if (s.solveFor === 'duty') s.timing = 'fd';
  if (!s.filter && (s.solveFor === 'c' || s.solveFor === 'r')) s.solveFor = 'vout';
}

function run(st: PwmState): CalcReport {
  const s: PwmState = { ...st };
  sync(s);
  const fail = (msg: string, detail: ErrorDetailItem[]) => failReport(ID, msg, detail, { solveFor: s.solveFor });
  const vh = num('High level', s.vHigh);
  const vl = num('Low level', s.vLow);
  if (!(vl < vh))
    throw new InputError(vl === vh ? `The low level and the high level are the same (${fV(vh)}).` : `The low level (${fV(vl)}) must be below the high level (${fV(vh)}).`, [
      'A PWM signal switches between two voltages: the high level during the on-time and the low level during the off-time. The duty cycle sets how the average falls between them:',
      { eq: 'V_avg = V_L + D × (V_H − V_L)' },
      vl === vh ? 'With equal levels the output is a constant voltage and the duty cycle does nothing.' : 'The high level is the one held during the on-time. If your output idles high, swap the two levels and use 100 % minus the duty cycle.',
      'Enter the on-level as the high level and the off-level (often 0 V) as the low level.',
    ]);

  // ── timing: two typed, two derived
  let f: number;
  let D: number;
  let tOn: number;
  let tOff: number;
  if (s.timing === 'onoff') {
    tOn = num('On-time', s.tOn);
    tOff = num('Off-time', s.tOff);
    if (tOn < 0 || tOff < 0) throw new InputError('On-time and off-time cannot be negative.', ['Both are durations within one period.', 'Enter values of 0 or more.']);
    const T = tOn + tOff;
    if (!(T > 0)) throw new InputError('On-time and off-time cannot both be zero.', ['The period is the on-time plus the off-time, so at least one of them must be longer than zero.', 'Enter the pulse width and the gap between pulses.']);
    f = 1 / T;
    D = tOn / T;
  } else {
    f = num('Frequency', s.f);
    if (!(f > 0)) throw new InputError('Frequency must be more than 0.', ['The frequency sets the period T = 1/f.', 'Enter the PWM frequency.']);
    const T = 1 / f;
    if (s.timing === 'fon') {
      tOn = num('On-time', s.tOn);
      if (tOn < 0) throw new InputError('On-time cannot be negative.', ['The on-time is a duration within one period.', 'Enter 0 or more.']);
      if (tOn > T * (1 + 1e-12))
        return fail(`The on-time (${fT(tOn)}) is longer than the period (${fT(T)}) at ${si(f, 'Hz', 4)}.`, [
          'The on-time is the part of each period at the high level, so it can be at most the whole period:',
          { eq: `t_on ≤ T = 1/f = ${fT(T)}` },
          `Shorten the on-time below ${fT(T)}, or lower the frequency below ${si(1 / tOn, 'Hz', 4)} to fit this pulse.`,
        ]);
      tOn = Math.min(tOn, T);
      D = tOn / T;
    } else {
      D = num('Duty cycle', s.duty) / 100;
      if (D < 0 || D > 1) throw new InputError('Duty cycle must be between 0 and 100 %.', ['The duty cycle is the share of each period at the high level.', 'Enter a value from 0 to 100 %.']);
      tOn = D * T;
    }
  }

  // ── filter
  let filt: RcFilter | null = null;
  let r = s.r;
  let c = s.c;
  const rl = s.filter && s.rl != null ? num('Load resistance', s.rl) : null;
  if (rl != null && !(rl > 0)) throw new InputError('Load resistance must be more than 0.', ['A 0 Ω load shorts the filter output.', 'Leave the box blank for no load.']);
  const k = rl == null ? 1 : rl / (num('Series resistor', s.r) + rl);
  // k depends on R: solved below for the R solve, so recompute after the solves.

  // ── duty solve for a target average output
  if (s.solveFor === 'duty') {
    const target = num('Average output', s.vout);
    const kk = s.filter ? (rl == null ? 1 : rl / (num('Series resistor', s.r) + rl)) : 1;
    const lo = kk * vl;
    const hi = kk * vh;
    const dNeed = (target / kk - vl) / (vh - vl);
    if (dNeed < -1e-12 || dNeed > 1 + 1e-12) {
      return fail(`The average output (${fV(target)}) is outside what this PWM can give (${fV(lo)} to ${fV(hi)}).`, [
        'The average of a PWM signal lies between its two levels: the low level at 0 % duty and the high level at 100 %.',
        kk < 1 ? { eq: `V_avg = k × (V_L + D × (V_H − V_L)),  k = R_L/(R + R_L) = ${kk.toPrecision(4)}` } : { eq: 'V_avg = V_L + D × (V_H − V_L)' },
        kk < 1
          ? `The load resistor forms a divider with the series resistor, so the filtered output only reaches ${fV(lo)} to ${fV(hi)}. Raise the load resistance, lower the series resistor, or buffer the filter with an op-amp.`
          : `Choose a target between ${fV(lo)} and ${fV(hi)}, or change the levels: a target above the high level needs a higher supply, one below the low level needs a negative low level.`,
      ]);
    }
    D = Math.min(1, Math.max(0, dNeed));
    tOn = D / f;
  }
  const T = 1 / f;
  tOff = T - tOn;
  if (s.timing === 'onoff') tOff = num('Off-time', s.tOff);

  if (s.filter) {
    r = num('Series resistor', s.r);
    c = num('Capacitor', s.c);
    if (!(r > 0)) throw new InputError('Series resistor must be more than 0.', ['A 0 Ω resistor ties the capacitor straight to the driver, which then has to charge it instantly.', 'Enter the filter resistor (include the driver’s output resistance).']);
    if (!(c > 0)) throw new InputError('Capacitor must be more than 0.', ['Without a capacitor the RC filter does not filter.', 'Enter the capacitor value.']);
    if (solvingTarget(s)) {
      const target = num('Output ripple', s.ripple);
      const which = s.solveFor === 'c' ? 'capacitor' : 'series resistor';
      if (!(target > 0))
        throw new InputError('Output ripple must be more than 0.', ['A first-order RC filter attenuates the ripple but never removes it completely: zero ripple would need an infinite capacitor.', 'Enter the largest ripple you can accept, for example ½ LSB of the ADC or DAC resolution you need.']);
      if (D <= 0 || D >= 1)
        return fail(`There is no ripple to filter at ${D <= 0 ? '0' : '100'} % duty.`, [
          `At ${D <= 0 ? '0' : '100'} % duty the PWM output sits at one level all the time, so the filter output is a steady DC voltage and the ripple is zero for any ${which}.`,
          'Solve at the duty cycle you will actually run, or the worst case (50 %, where the ripple is largest).',
        ]);
      const rip = (x: number) => (s.solveFor === 'c' ? rcFilter(tOn, tOff, vh, vl, r, x, rl).ripple : rcFilter(tOn, tOff, vh, vl, x, c, rl).ripple);
      const [lo, hi] = s.solveFor === 'c' ? LIM.c : LIM.r;
      const swing = (s.solveFor === 'c' ? k : 1) * (vh - vl);
      if (target >= swing * (1 - 1e-9) || rip(lo) <= target) {
        return fail(`The output ripple (${si(target, 'V', 4)}) is not below the full PWM swing at the filter (${si(swing, 'V', 4)}), so no ${which} is needed.`, [
          'With a very small time constant the filter output follows the PWM almost completely, so the ripple approaches the full swing between the two levels at the filter:',
          { eq: `ΔV_pp → k × (V_H − V_L) = ${fV(swing)}` },
          'Your target is no smaller than that, so no filter is needed for it. Lower the target ripple, or turn the RC filter off.',
        ]);
      }
      if (rip(hi) > target) {
        return fail(`Even a ${s.solveFor === 'c' ? si(hi, 'F', 3) : si(hi, 'Ω', 3)} ${which} leaves more ripple (${si(rip(hi), 'V', 3)}) than the target (${si(target, 'V', 3)}).`, [
          'The ripple of a first-order RC filter falls in proportion to the time constant once τ is much longer than the period:',
          { eq: 'ΔV_pp ≈ k × (V_H − V_L) × D(1 − D) × T/τ' },
          `The ${which} would have to be beyond the largest value this page accepts. Raise the PWM frequency (the ripple falls as 1/f), use a second RC stage or an active filter, or accept a larger ripple.`,
        ]);
      }
      const inv = invert(rip, target, { lo, hi, log: true, samples: 240, rtol: 1e-13 });
      if (!inv.ok || !inv.roots.length)
        return fail(`No ${which} gives exactly this ripple (${si(target, 'V', 3)}).`, ['The ripple falls steadily as the time constant grows, so a solution should exist.', 'Try a slightly different target.']);
      const x = inv.roots[inv.roots.length - 1];
      if (s.solveFor === 'c') c = x;
      else r = x;
      if (s.solveFor === 'r' && rl != null && x > rl) {
        const kk = rl / (x + rl);
        return fail(`The ripple target is only reached with a series resistor (${si(x, 'Ω', 3)}) larger than the load (${si(rl, 'Ω', 3)}), which divides the output down to ${pc(kk, 3)} of the PWM average.`, [
          'With a load across the capacitor, a larger series resistor lowers the ripple partly by filtering and partly by dividing the whole output down:',
          { eq: `k = R_L/(R + R_L) = ${kk.toPrecision(3)}` },
          `Beyond R = R_L most of the ripple reduction is the divider, which also shrinks the DC level you want. Solve the capacitor instead (◎ on C), raise the PWM frequency, or buffer the filter so the load does not divide it.`,
        ]);
      }
    }
    filt = rcFilter(tOn, tOff, vh, vl, r, c, rl);
  }

  // ── report
  const lv = levels(D, vh, vl);
  const kOut = filt ? filt.k : 1;
  const voutAvg = filt ? filt.mean : lv.avg;
  const report: CalcReport = { ...emptyReport(ID), solveFor: s.solveFor };
  const { warnings, notes } = report;
  const it = (key: string, label: string, value: number | string | null, unit: string, display: string, extra: Partial<ResultItem> = {}): ResultItem => ({ key, label, value, unit, display, ...extra });
  const timingSolved = (k: 'f' | 'duty' | 'tOn' | 'tOff') =>
    k === 'f' ? s.timing === 'onoff' : k === 'duty' ? s.timing !== 'fd' || s.solveFor === 'duty' : k === 'tOn' ? s.timing === 'fd' : s.timing !== 'onoff';

  const primary: ResultItem[] = [];
  const res: ResultItem[] = [];
  if (s.solveFor === 'duty') primary.push(it('duty', 'Duty cycle', D * 100, '%', pc(D, 6), { symbol: 'D', solved: true, primary: true, note: `for ${fV(voutAvg)} average` }));
  if (s.solveFor === 'c') primary.push(it('c', 'Capacitor', c, 'F', si(c, 'F', 4), { symbol: 'C', solved: true, primary: true, note: `for ${si(s.ripple, 'V', 3)} p-p ripple` }));
  if (s.solveFor === 'r') primary.push(it('r', 'Series resistor', r, 'Ω', si(r, 'Ω', 4), { symbol: 'R', solved: true, primary: true, note: `for ${si(s.ripple, 'V', 3)} p-p ripple` }));
  primary.push(it('vout', filt ? 'DC output' : 'Average voltage', voutAvg, 'V', fV(voutAvg, 5), { symbol: 'V_avg', solved: s.solveFor !== 'duty', primary: true, note: filt && filt.k < 1 ? `PWM average ${fV(lv.avg)} × k ${filt.k.toPrecision(4)}` : `D = ${pc(D)}` }));
  if (filt) primary.push(it('ripple', 'Output ripple', filt.ripple, 'V', `${si(filt.ripple, 'V', 4)} p-p`, { symbol: 'ΔV_pp', solved: !solvingTarget(s), primary: true, note: filt.mean !== 0 ? `${pc(filt.ripple / Math.abs(filt.mean), 3)} of the DC output` : '' }));
  primary.push(it('vrms', 'RMS voltage', lv.rms, 'V', fV(lv.rms, 5), { symbol: 'V_rms', primary: true, note: 'of the PWM waveform' }));

  // timing (solved ones written back into the boxes)
  if (s.solveFor !== 'duty') res.push(it('duty', 'Duty cycle', D * 100, '%', pc(D, 6), { symbol: 'D', group: 'Timing', solved: timingSolved('duty') }));
  res.push(
    it('f', 'Frequency', f, 'Hz', si(f, 'Hz', 5), { symbol: 'f', group: 'Timing', solved: timingSolved('f') }),
    it('period', 'Period', T, 's', fT(T, 5), { symbol: 'T', group: 'Timing' }),
    it('tOn', 'On-time', tOn, 's', fT(tOn, 5), { symbol: 't_on', group: 'Timing', solved: timingSolved('tOn') }),
    it('tOff', 'Off-time', tOff, 's', fT(tOff, 5), { symbol: 't_off', group: 'Timing', solved: timingSolved('tOff') }),
  );
  res.push(
    it('vavgPwm', 'PWM average', lv.avg, 'V', fV(lv.avg, 5), { symbol: 'V_avg', group: 'PWM waveform', note: 'V_L + D(V_H − V_L)' }),
    it('vacRms', 'AC (ripple) RMS', lv.acRms, 'V', fV(lv.acRms, 4), { symbol: 'V_ac,rms', group: 'PWM waveform', note: '(V_H − V_L)√(D(1 − D))' }),
    it('vfund', 'Fundamental amplitude', lv.fund, 'V', fV(lv.fund, 4), { symbol: 'V_1', group: 'PWM waveform', note: `peak, at ${si(f, 'Hz', 3)}` }),
    it('formFactor', 'Form factor', lv.avg !== 0 ? lv.rms / Math.abs(lv.avg) : null, '', lv.avg !== 0 ? (lv.rms / Math.abs(lv.avg)).toFixed(4) : '— (zero average)', { symbol: 'V_rms/V_avg', group: 'PWM waveform' }),
  );
  if (filt) {
    const eps = s.band / 100;
    const ts = filt.tau * Math.log(1 / eps);
    const att = 20 * Math.log10(1 / Math.sqrt(1 + (2 * Math.PI * f * filt.tau) ** 2));
    res.push(
      it('tau', 'Time constant', filt.tau, 's', fT(filt.tau, 4), { symbol: 'τ', group: 'Filter', note: rl != null ? '(R∥R_L)·C' : 'R·C' }),
      it('fc', 'Corner frequency', filt.fc, 'Hz', si(filt.fc, 'Hz', 4), { symbol: 'f_c', group: 'Filter', note: `${(f / filt.fc).toPrecision(3)}× below f` }),
      it('att', 'Attenuation at f', att, 'dB', `${att.toFixed(1).replace('-', '−')} dB`, { symbol: '|H(f)|', group: 'Filter', note: 'first harmonic, excluding k' }),
      it('tSettle', `Settling to ${+s.band.toPrecision(3)} %`, ts, 's', fT(ts, 4), { symbol: 't_s', group: 'Filter', note: `τ·ln(100/${+s.band.toPrecision(3)}) = ${(ts / T).toPrecision(3)} periods` }),
      it('vmax', 'Output crest', filt.vmax, 'V', fV(filt.vmax, 5), { symbol: 'V_max', group: 'Filter' }),
      it('vmin', 'Output trough', filt.vmin, 'V', fV(filt.vmin, 5), { symbol: 'V_min', group: 'Filter' }),
      it('iPeak', 'Driver peak current', Math.max(vh - filt.vmin, filt.vmax - vl) / r, 'A', si(Math.max(vh - filt.vmin, filt.vmax - vl) / r, 'A', 3), { symbol: 'I_pk', group: 'Filter', note: 'steady state: (V_H − V_min)/R or (V_max − V_L)/R; up to (V_H − V_L)/R at power-up' }),
    );
    if (rl != null) res.push(it('k', 'Load divider', filt.k, '', filt.k.toPrecision(5), { symbol: 'k', group: 'Filter', note: 'R_L/(R + R_L)' }));
    if (s.solveFor !== 'c') res.push(it('cOut', 'Capacitor', c, 'F', si(c, 'F', 4), { symbol: 'C', group: 'Filter' }));
    if (s.solveFor !== 'r') res.push(it('rOut', 'Series resistor', r, 'Ω', si(r, 'Ω', 4), { symbol: 'R', group: 'Filter' }));
    const small = filt.ripple / (kOut * (vh - vl));
    if (small > 0.1) warnings.push(`The ripple is ${pc(small, 3)} of the PWM swing: τ (${fT(filt.tau, 3)}) is not much longer than the period (${fT(T, 3)}). Raise C or R, or raise the PWM frequency.`);
    if (rl != null && filt.k < 0.95) warnings.push(`The load divides the output by ${filt.k.toPrecision(3)} (R_L is only ${(rl / r).toPrecision(3)}× R), so the DC level depends on the load. Use a load at least 100× R or buffer the filter with an op-amp.`);
    if (ts > 1) notes.push(`Settling takes ${fT(ts, 3)}: a first-order filter trades ripple against response time. A second RC stage (or a 2-pole active filter) gives much lower ripple for the same settling time.`);
    notes.push('The driver is ideal (zero output resistance, instant edges); add its output resistance to R when R is small. The steady-state ripple is exact for one RC stage.');
  }

  // timer quantization
  if (s.useTimer) {
    const fTim = num('Timer clock', s.fTim);
    if (!(fTim > 0)) throw new InputError('Timer clock must be more than 0.', ['The timer clock is the rate the PWM counter counts at.', 'Enter it after the prescaler.']);
    const tm = timer(T, tOn, fTim);
    const cap = 2 ** s.counterBits;
    const fits = tm.n <= cap;
    res.push(
      it('ticks', 'Period in ticks', tm.n, '', `${tm.n.toLocaleString('en-US')}`, { symbol: 'N', group: 'Timer', note: `TOP = ${(tm.n - 1).toLocaleString('en-US')}` }),
      it('onTicks', 'On-time in ticks', tm.m, '', `${tm.m.toLocaleString('en-US')}`, { symbol: 'M', group: 'Timer', note: tm.m > 0 ? `compare value OCR = M − 1 = ${(tm.m - 1).toLocaleString('en-US')} (AVR fast PWM)` : '0 % needs the output disabled' }),
      it('bits', 'Resolution', tm.bits, 'bit', `${tm.bits.toFixed(2)} bit`, { symbol: 'log₂N', group: 'Timer', note: `${tm.n.toLocaleString('en-US')} steps of ${pc(1 / tm.n, 3)}`, tone: s.bitsReq != null ? (tm.bits >= s.bitsReq - 1e-9 ? 'pass' : 'fail') : '' }),
      it('dutySet', 'Duty as set', tm.dutySet * 100, '%', pc(tm.dutySet, 6), { symbol: 'D_set', group: 'Timer', note: `error ${((tm.dutySet - D) * 100).toFixed(4).replace('-', '−')} % points` }),
      it('fSet', 'Frequency as set', tm.fSet, 'Hz', si(tm.fSet, 'Hz', 6), { symbol: 'f_set', group: 'Timer', note: `error ${((tm.fSet / f - 1) * 100).toFixed(4).replace('-', '−')} %` }),
      it('voutSet', 'Average as set', kOut * levels(tm.dutySet, vh, vl).avg, 'V', fV(kOut * levels(tm.dutySet, vh, vl).avg, 5), { group: 'Timer' }),
    );
    if (!fits) warnings.push(`One period needs ${tm.n.toLocaleString('en-US')} ticks, more than ${[8, 11, 18].includes(s.counterBits) || String(s.counterBits).startsWith('8') ? 'an' : 'a'} ${s.counterBits}-bit counter holds (${cap.toLocaleString('en-US')}). Divide the timer clock with the prescaler or use a wider timer.`);
    if (tm.n < 2) warnings.push(`The timer clock (${si(fTim, 'Hz', 3)}) is not faster than the PWM frequency: there is no duty resolution at all. Raise the timer clock or lower the PWM frequency.`);
    else if (s.bitsReq != null) {
      const ok = tm.bits >= s.bitsReq - 1e-9;
      report.status = ok ? { text: 'PASS', tone: 'pass' } : { text: 'CHECK', tone: 'warn' };
      if (!ok) warnings.push(`Only ${tm.bits.toFixed(2)} bits of duty resolution (needs ${s.bitsReq}): lower the PWM frequency to ${si(fTim / 2 ** s.bitsReq, 'Hz', 4)} or less, or raise the timer clock to ${si(f * 2 ** s.bitsReq, 'Hz', 4)} or more.`);
    }
  }
  if (D === 0 || D === 1) notes.push(`At ${D === 0 ? '0' : '100'} % duty the output is a steady ${fV(D === 0 ? vl : vh)}.`);

  report.results = [...primary, ...res];
  report.summary = `${si(f, 'Hz', 4)} · D ${pc(D)} · ${fV(vl, 3)} / ${fV(vh, 3)} → ${fV(voutAvg)}${filt ? ` · τ ${fT(filt.tau, 3)}` : ''}`;
  report.details = { f, T, D, tOn, tOff, vh, vl, levels: lv, filter: filt, r, c, rl };
  report.graphs = graphs(s, { f, D, tOn, tOff, vh, vl, r, c, rl, filt });
  return report;
}

interface Op {
  f: number;
  D: number;
  tOn: number;
  tOff: number;
  vh: number;
  vl: number;
  r: number;
  c: number;
  rl: number | null;
  filt: RcFilter | null;
}

const logspace = (a: number, b: number, n: number) => Array.from({ length: n }, (_, i) => a * (b / a) ** (i / (n - 1)));

function graphs(s: PwmState, o: Op): GraphSpec[] {
  const T = 1 / o.f;
  const out: GraphSpec[] = [];
  const tScale = T < 1e-6 ? { k: 1e9, u: 'ns' } : T < 1e-3 ? { k: 1e6, u: 'µs' } : T < 1 ? { k: 1e3, u: 'ms' } : { k: 1, u: 's' };
  // PWM waveform: exact corners over 3 periods
  const px: number[] = [];
  const py: number[] = [];
  for (let n = 0; n < 3; n++) {
    const t0 = n * T;
    px.push(t0, t0, t0 + o.tOn, t0 + o.tOn);
    py.push(o.vl, o.vh, o.vh, o.vl);
  }
  px.push(3 * T);
  py.push(o.vl);
  const lv = levels(o.D, o.vh, o.vl);
  if (o.filt) {
    const f = o.filt;
    // steady state: start at the trough
    const tw = Array.from({ length: 361 }, (_, i) => (3 * T * i) / 360);
    const H = f.k * o.vh;
    const L = f.k * o.vl;
    const ss = tw.map((t) => {
      const u = t - Math.min(2, Math.floor(t / T)) * T;
      return u < o.tOn ? H + (f.vmin - H) * Math.exp(-u / f.tau) : L + (f.vmax - L) * Math.exp(-(u - o.tOn) / f.tau);
    });
    out.push({
      id: 'waveform',
      title: 'Waveform',
      subtitle: 'Steady state over three periods: PWM (left axis) and filter output (right axis, zoomed)',
      x: { label: 'Time', unit: tScale.u },
      y: [
        { id: 'p', label: 'PWM', unit: 'V', includeZero: true },
        { id: 'o', label: 'Filter output', unit: 'V', side: 'right', zeroLine: false },
      ],
      series: [
        { label: 'PWM', x: px.map((t) => t * tScale.k), y: py, axis: 'p', color: '#9a8f7a', width: 1.4, dash: [3, 3] },
        { label: 'Filter output', x: tw.map((t) => t * tScale.k), y: ss, axis: 'o', color: '#1f4e5f', width: 2.2 },
      ],
      hlines: [{ value: f.mean, label: `mean ${fV(f.mean, 4)}`, axis: 'o', color: '#c47b17', dash: [5, 3] }],
      legend: 'below',
    });
    // power-up settling: crest/trough envelopes at the period boundaries
    const ts = f.tau * Math.log(1 / (s.band / 100));
    const tEnd = Math.max(1.25 * ts, 3 * T);
    const nPer = Math.max(1, Math.ceil(tEnd / T));
    const step = Math.max(1, Math.floor(nPer / 300));
    const tt: number[] = [];
    const lo: number[] = [];
    const hi: number[] = [];
    for (let n = 0; n <= nPer; n += step) {
      const e = envelopeAt(o.tOn, o.tOff, o.vh, f, n);
      tt.push(n * T);
      lo.push(e.lo);
      hi.push(e.hi);
    }
    const sScale = tEnd < 1e-6 ? { k: 1e9, u: 'ns' } : tEnd < 1e-3 ? { k: 1e6, u: 'µs' } : tEnd < 1 ? { k: 1e3, u: 'ms' } : { k: 1, u: 's' };
    out.push({
      id: 'settling',
      title: 'Power-up',
      subtitle: `Output from 0 V: crest and trough of each period · band ±${+s.band.toPrecision(3)} %`,
      x: { label: 'Time', unit: sScale.u },
      y: [{ id: 'v', label: 'Filter output', unit: 'V', includeZero: true }],
      series: [
        { label: 'Crest (end of on-time)', x: tt.map((t) => t * sScale.k), y: hi, axis: 'v', color: '#c47b17', width: 1.6 },
        { label: 'Trough (end of off-time)', x: tt.map((t) => t * sScale.k), y: lo, axis: 'v', color: '#1f4e5f', width: 1.6 },
      ],
      hlines: f.mean !== 0 ? [
        { value: f.mean * (1 + s.band / 100), label: `+${+s.band.toPrecision(3)} %`, axis: 'v', color: '#8b1e1e', dash: [4, 4], width: 1 },
        { value: f.mean * (1 - s.band / 100), label: `−${+s.band.toPrecision(3)} %`, axis: 'v', color: '#8b1e1e', dash: [4, 4], width: 1 },
      ] : [],
      vlines: [{ value: ts * sScale.k, label: `t_s = ${fT(ts, 3)}`, color: '#9a8f7a' }],
      legend: 'below',
    });
    // ripple and settling time vs C
    const cs = logspace(o.c / 1000, o.c * 1000, 151);
    const rip = cs.map((cc) => rcFilter(o.tOn, o.tOff, o.vh, o.vl, o.r, cc, o.rl).ripple);
    if (rip.every((v) => v > 0)) {
      out.push({
        id: 'ripple-vs-c',
        title: 'Ripple vs C',
        subtitle: `R = ${si(o.r, 'Ω', 3)} fixed: ripple falls and settling time grows with C`,
        x: { label: 'Capacitor C', unit: 'F', log: true },
        y: [
          { id: 'r', label: 'Ripple p-p', unit: 'V', log: true },
          { id: 't', label: 'Settling time', unit: 's', side: 'right', log: true },
        ],
        series: [
          { label: 'Ripple p-p', x: cs, y: rip, axis: 'r', width: 2.2 },
          { label: `Settling to ${+s.band.toPrecision(3)} %`, x: cs, y: cs.map((cc) => rcFilter(o.tOn, o.tOff, o.vh, o.vl, o.r, cc, o.rl).tau * Math.log(100 / s.band)), axis: 't', color: '#c47b17', width: 1.6, dash: [5, 3] },
        ],
        hlines: solvingTarget(s) ? [{ value: s.ripple, label: `target ${si(s.ripple, 'V', 3)}`, axis: 'r', color: '#8b1e1e', dash: [4, 4], width: 1 }] : [],
        vlines: [{ value: o.c, label: `C = ${si(o.c, 'F', 3)}`, color: '#9a8f7a' }],
        markers: [{ x: o.c, y: f.ripple, axis: 'r', label: si(f.ripple, 'V', 3) }],
      });
    }
  } else {
    out.push({
      id: 'waveform',
      title: 'Waveform',
      subtitle: 'Three periods of the PWM signal with its average and RMS',
      x: { label: 'Time', unit: tScale.u },
      y: [{ id: 'p', label: 'Voltage', unit: 'V', includeZero: true }],
      series: [{ label: 'PWM', x: px.map((t) => t * tScale.k), y: py, axis: 'p', width: 2 }],
      hlines: [
        { value: lv.avg, label: `avg ${fV(lv.avg, 4)}`, axis: 'p', color: '#c47b17', dash: [5, 3] },
        { value: lv.rms, label: `rms ${fV(lv.rms, 4)}`, axis: 'p', color: '#4f8a8b', dash: [2, 3] },
      ],
      legend: 'below',
    });
  }
  // average and rms vs duty
  const ds = Array.from({ length: 101 }, (_, i) => i / 100);
  out.push({
    id: 'vs-duty',
    title: 'Average & RMS vs D',
    x: { label: 'Duty cycle D', unit: '%' },
    y: [{ id: 'v', label: 'Voltage', unit: 'V', includeZero: true }],
    series: [
      { label: o.filt && o.filt.k < 1 ? 'DC output (with load)' : 'Average', x: ds.map((d) => d * 100), y: ds.map((d) => (o.filt ? o.filt.k : 1) * levels(d, o.vh, o.vl).avg), axis: 'v', width: 2.2 },
      { label: 'RMS', x: ds.map((d) => d * 100), y: ds.map((d) => levels(d, o.vh, o.vl).rms), axis: 'v', color: '#c47b17', width: 1.6 },
      { label: 'AC RMS', x: ds.map((d) => d * 100), y: ds.map((d) => levels(d, o.vh, o.vl).acRms), axis: 'v', color: '#4f8a8b', width: 1.3, dash: [5, 3] },
    ],
    vlines: [{ value: o.D * 100, label: `D = ${pc(o.D, 4)}`, color: '#9a8f7a' }],
    markers: [{ x: o.D * 100, y: (o.filt ? o.filt.k : 1) * lv.avg, axis: 'v', label: fV((o.filt ? o.filt.k : 1) * lv.avg, 3) }],
  });
  return out.slice(0, 3);
}

export const def: CalcDef<PwmState> = {
  id: ID,
  version: '0.1.0',
  method:
    'Rectangular-wave mean and rms (Erickson & Maksimović, Fundamentals of Power Electronics 3e, App. A) with a low level; exact periodic steady state of a first-order RC filter with an optional load (matched exponentials), settling τ·ln(1/ε); duty for a target average in closed form, C or R for a target ripple by Brent inversion; timer quantization N = round(T·f_tim) as in up-counting fast-PWM timers (Microchip ATmega328P datasheet §15.9.3).',
  fields,
  defaults,
  sync,
  controls: {
    timing: (raw) => {
      if (!['fd', 'onoff', 'fon'].includes(raw as string)) throw new Error('timing must be one of "fd" (f and D typed), "onoff" (t_on and t_off typed), "fon" (f and t_on typed)');
      return raw;
    },
  },
  solve: {
    default: 'duty',
    analysis: 'vout',
    options: [
      { key: 'vout', label: 'Average and ripple from the timing (analysis)' },
      { key: 'duty', label: 'Duty cycle for a target average output' },
      { key: 'c', label: 'Filter capacitor for a target ripple' },
      { key: 'r', label: 'Filter resistor for a target ripple' },
    ],
  },
  compute,
  examples: [
    { id: 'pwm-dac', label: 'MCU PWM DAC: 1.0 V from 3.3 V at 10 kHz, 10 k / 1 µF (solve D)', state: defaults() },
    {
      id: 'ripple-c', label: '8-bit PWM DAC: C for ½ LSB ripple (6.4 mV) at 50 % duty',
      state: { ...defaults(), solveFor: 'c', timing: 'fd', f: 62.5e3, fUnit: 'kHz', duty: 50, vHigh: 3.3, vLow: 0, filter: true, r: 10e3, rUnit: 'kΩ', rl: null, ripple: 6.4453125e-3, rippleUnit: 'mV', band: 0.2, useTimer: true, fTim: 16e6, fTimUnit: 'MHz', counterBits: 8, bitsReq: 8 },
    },
    {
      id: 'servo', label: 'RC servo pulse: 1.5 ms every 20 ms (t_on and t_off typed)',
      state: { ...defaults(), solveFor: 'vout', timing: 'onoff', tOn: 1.5e-3, tOnUnit: 'ms', tOff: 18.5e-3, tOffUnit: 'ms', vHigh: 5, vLow: 0, filter: false, useTimer: true, fTim: 2e6, fTimUnit: 'MHz', counterBits: 16, bitsReq: null },
    },
    {
      id: 'bipolar', label: 'Bipolar ±12 V H-bridge at 20 kHz, 75 % duty (RMS with a low level)',
      state: { ...defaults(), solveFor: 'vout', timing: 'fd', f: 20e3, fUnit: 'kHz', duty: 75, vHigh: 12, vLow: -12, filter: false, useTimer: false, bitsReq: null },
    },
    {
      id: 'loaded', label: 'Loaded filter: 10 k / 100 nF into a 47 kΩ input (divider warning)',
      state: { ...defaults(), solveFor: 'vout', timing: 'fd', f: 25e3, fUnit: 'kHz', duty: 40, vHigh: 5, vLow: 0, filter: true, r: 10e3, rUnit: 'kΩ', c: 100e-9, cUnit: 'nF', rl: 47e3, rlUnit: 'kΩ', band: 1, useTimer: false, bitsReq: null },
    },
  ],
};
