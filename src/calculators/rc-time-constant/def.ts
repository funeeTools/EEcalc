/** RC Time Constant — calculator definition (inputs, solve-for, report). DOM-free. */

import type { CalcDef, CalcReport, ErrorDetailItem, GraphSpec, ResultItem, TableSpec } from '@/core/calc/types';
import { InputError, errorReport, failReport } from '@/core/calc/types';
import { nearestE } from '@/core/eseries';
import type { FieldSpec } from '@/core/form/form';
import { TIME_UNITS, si } from '@/core/units';
import { U_CAP, U_FREQ, U_OHM, withDefault } from '@/core/unitsets';
import { type Phase, type Pulls, cornerHz, highPass, iAt, logspace, lowPass, nodeThevenin, phaseAt, sineSteady, squareStats, tauMultiple, vAt } from './model';

const ID = 'general/rc-time-constant';

export type RcSolve = 't' | 'vth' | 'r' | 'c';

export interface RcState {
  /** The unknown: time to reach V_th, voltage at t, or R / C for a design target */
  solveFor: RcSolve;
  /** When solving R or C: the target is the time constant τ or "reach V_th at time t" */
  target: 'threshold' | 'tau';
  r: number;
  rUnit: string;
  c: number;
  cUnit: string;
  tau: number;
  tauUnit: string;
  v0: number;
  vInf: number;
  vth: number;
  t: number;
  tUnit: string;
  eseries: 'E12' | 'E24' | 'E96' | 'none';
  /** Extra resistor at the capacitor node */
  extra: 'none' | 'pullup' | 'pulldown' | 'both';
  /** Open-drain: the source drives only its low level and is open (released) at its high level */
  driver: 'pushpull' | 'opendrain';
  rpu: number;
  rpuUnit: string;
  vpu: number;
  rpd: number;
  rpdUnit: string;
  /** Waveform graph: the source repeats a square (PWM) or sine wave between two levels */
  wave: 'square' | 'sine';
  freq: number;
  freqUnit: string;
  /** Square-wave duty cycle, % of the period at V∞ (the waveform switches between V₀ and V∞) */
  duty: number;
  /** 'steady': the periodic steady state; 'startup': capacitor settled with the source at V₀ before t = 0 */
  wfStart: 'steady' | 'startup';
}

export const defaults = (): RcState => ({
  solveFor: 't',
  target: 'threshold',
  r: 10e3,
  rUnit: 'kΩ',
  c: 100e-9,
  cUnit: 'nF',
  tau: 1e-3,
  tauUnit: 'ms',
  v0: 0,
  vInf: 5,
  vth: 2.5,
  t: 693.147e-6,
  tUnit: 'ms',
  eseries: 'E24',
  extra: 'none',
  driver: 'pushpull',
  rpu: 10e3,
  rpuUnit: 'kΩ',
  vpu: 3.3,
  rpd: 100e3,
  rpdUnit: 'kΩ',
  wave: 'square',
  freq: 100,
  freqUnit: 'Hz',
  duty: 50,
  wfStart: 'steady',
});

// Solved values reach the field limits (R up to 1 TΩ, C up to 100 F, τ down to fs): give the core enough
// prefixes to show them readably (it can only move a solved value to a prefix that is in the list).
// Above 9999 s (R and C near their maxima) a solved τ or t stays in s: no time unit beyond s is meant for
// reading, so "100000 s" is expected (the harness reports it as unreadable).
const U_TIME = { ...withDefault(TIME_UNITS, 'ms'), ps: 1e-12 };
const U_R = { ...U_OHM, 'GΩ': 1e9 };
const U_C = { ...U_CAP, mF: 1e-3, F: 1 };
const solvingRC = (s: RcState) => s.solveFor === 'r' || s.solveFor === 'c';
/** τ is typed only when solving R or C for a τ target. */
const tauGiven = (s: RcState) => solvingRC(s) && s.target === 'tau';
const hasUp = (s: RcState) => s.extra === 'pullup' || s.extra === 'both';
const hasDown = (s: RcState) => s.extra === 'pulldown' || s.extra === 'both';

const fields: FieldSpec[] = [
  {
    kind: 'section',
    title: 'Circuit',
    note: 'Click ◎ to pick the unknown. τ is computed unless it is the design target.',
    fields: [
      { kind: 'number', key: 'r', symbol: 'R', label: 'Resistance', units: U_R, unitKey: 'rUnit', solvable: true, min: 1e-3, max: 1e12, limitNote: 'A 0 Ω resistance is a plain wire: the capacitor would follow the step instantly. Add the source’s own output resistance to R.', help: 'Total series resistance, including the source’s output resistance.' },
      { kind: 'number', key: 'c', symbol: 'C', label: 'Capacitance', units: U_C, unitKey: 'cUnit', solvable: true, min: 1e-15, max: 100, limitNote: 'With no capacitance there is nothing to charge, so there is no time constant; stray capacitance alone is a few pF.', help: 'Use the effective value at the operating voltage: class-2 ceramics (X7R, X5R) lose much of their capacitance under DC bias.' },
      {
        kind: 'number', key: 'tau', symbol: 'τ', label: 'Time constant', units: U_TIME, unitKey: 'tauUnit', solvable: true, min: 1e-15, max: 1e9,
        solvedWhen: (_s, root) => !tauGiven(root as RcState),
        onSolve: (_s, root) => (root.target = 'threshold'),
        onUnsolve: (_s, root) => {
          if (!solvingRC(root as RcState)) root.solveFor = 'r';
          root.target = 'tau';
        },
        help: 'τ = R·C. Click ◎ on the green value to make τ the design target (then R or C is solved for it).',
      },
      {
        kind: 'select', key: 'target', label: 'Design target', visible: (s) => solvingRC(s as RcState),
        options: [
          { value: 'threshold', label: 'Reach V_th at time t' },
          { value: 'tau', label: 'Time constant τ' },
        ],
      },
    ],
  },
  {
    kind: 'section',
    title: 'Step & threshold',
    note: 'The source steps from V₀ to V∞ at t = 0: up when V₀ < V∞, down when V₀ > V∞ (e.g. 5 V → 0 V).',
    fields: [
      { kind: 'number', key: 'v0', symbol: 'V₀', label: 'Source before step', unit: 'V', min: -1e6, max: 1e6, help: 'Source voltage before the step. The capacitor has settled there, so it is also the capacitor’s voltage at t = 0 (with an extra resistor, the divided voltage shown in Results).' },
      { kind: 'number', key: 'vInf', symbol: 'V∞', label: 'Source after step', unit: 'V', min: -1e6, max: 1e6, help: 'Source voltage after the step (0 V for a discharge to ground). Without an extra resistor the capacitor settles to it.' },
      {
        kind: 'number', key: 'vth', symbol: 'V_th', label: 'Threshold voltage', unit: 'V', solvable: true, min: -1e6, max: 1e6,
        onUnsolve: (_s, root) => (root.solveFor = 't'),
        help: 'Voltage of interest, e.g. a logic or comparator threshold. It must lie between the capacitor’s start and final voltages to be reached (V₀ and V∞ without an extra resistor).',
      },
      {
        kind: 'number', key: 't', symbol: 't', label: 'Time after step', units: U_TIME, unitKey: 'tUnit', solvable: true, min: 0, max: 1e9, limitNote: 'Time is counted from the moment of the step, so it cannot be negative.',
        solvedWhen: (_s, root) => root.solveFor === 't' || tauGiven(root as RcState),
        onUnsolve: (_s, root) => {
          if (root.solveFor === 't') root.solveFor = 'vth';
          else root.target = 'threshold';
        },
        help: 'Time to reach V_th when that is the unknown; otherwise the time at which v(t) is evaluated (or the design target).',
      },
    ],
  },
  {
    kind: 'section',
    title: 'Extra resistor',
    collapsed: true,
    note: 'A resistor from the capacitor node to a supply (pull-up), to ground (pull-down), or both. A load, a bleeder or capacitor leakage is a pull-down.',
    fields: [
      {
        kind: 'select', key: 'extra', label: 'Extra resistor',
        options: [{ value: 'none', label: 'None' }, { value: 'pullup', label: 'Pull-up' }, { value: 'pulldown', label: 'Pull-down' }, { value: 'both', label: 'Pull-up and pull-down' }],
        help: 'The node then settles to a divided voltage and the time constant uses R in parallel with the extra resistors.',
      },
      { kind: 'number', key: 'rpu', symbol: 'R_pu', label: 'Pull-up resistance', units: U_R, unitKey: 'rpuUnit', min: 1e-3, max: 1e12, visible: (s) => hasUp(s as RcState), limitNote: 'A 0 Ω pull-up would tie the capacitor straight to the pull-up supply.', help: 'From the capacitor node to the pull-up voltage.' },
      { kind: 'number', key: 'vpu', symbol: 'V_pu', label: 'Pull-up voltage', unit: 'V', min: -1e6, max: 1e6, visible: (s) => hasUp(s as RcState), help: 'Supply the pull-up resistor goes to.' },
      { kind: 'number', key: 'rpd', symbol: 'R_pd', label: 'Pull-down resistance', units: U_R, unitKey: 'rpdUnit', min: 1e-3, max: 1e12, visible: (s) => hasDown(s as RcState), limitNote: 'A 0 Ω pull-down would short the capacitor to ground.', help: 'From the capacitor node to ground. Also use it for a resistive load or capacitor leakage.' },
      {
        kind: 'select', key: 'driver', label: 'Source type', visible: (s) => (s as RcState).extra !== 'none',
        options: [{ value: 'pushpull', label: 'Push-pull (drives both levels)' }, { value: 'opendrain', label: 'Open-drain or switch (drives only the low level)' }],
        help: 'Open-drain: the source pulls the node low through R and lets go (open) at its high level, so the pull resistors alone move the capacitor then, as with a button, an open-drain output or I²C. The high level’s voltage is not used. A sine wave is always push-pull.',
      },
    ],
  },
  {
    kind: 'section',
    title: 'Waveform',
    collapsed: true,
    note: 'In the Waveform graph the source switches back and forth between V₀ and V∞ (4 cycles), through the same circuit and extra resistors. It does not change the step results.',
    fields: [
      { kind: 'select', key: 'wave', label: 'Waveform', options: [{ value: 'square', label: 'Square (PWM)' }, { value: 'sine', label: 'Sine' }] },
      { kind: 'number', key: 'freq', symbol: 'f', label: 'Frequency', units: U_FREQ, unitKey: 'freqUnit', min: 1e-6, max: 1e12, limitNote: 'A repeating waveform needs a frequency above 0.', help: 'Repetition rate of the source waveform (the PWM frequency for a square wave).' },
      { kind: 'number', key: 'duty', symbol: 'D', label: 'Duty cycle', suffix: '%', min: 0.1, max: 99.9, visible: (s) => (s as RcState).wave === 'square', limitNote: 'At 0 % or 100 % the source never switches, so there is no waveform.', help: 'Share of each period the source spends at V∞ (Source after step); the rest is at V₀.' },
      {
        kind: 'select', key: 'wfStart', label: 'Show',
        options: [{ value: 'steady', label: 'Steady state (after many cycles)' }, { value: 'startup', label: 'Start-up (from rest at V₀)' }],
        help: 'Start-up: the capacitor has settled with the source at V₀ (Source before step), and the waveform starts at t = 0.',
      },
    ],
  },
  {
    kind: 'section',
    title: 'Options',
    collapsed: true,
    fields: [
      {
        kind: 'select', key: 'eseries', label: 'Standard values',
        options: [{ value: 'E12', label: 'E12 (10 %)' }, { value: 'E24', label: 'E24 (5 %)' }, { value: 'E96', label: 'E96 (1 %)' }, { value: 'none', label: 'Off' }],
        help: 'Rounds a solved R or C to the nearest preferred value (IEC 60063) and shows the timing it gives.',
      },
    ],
  },
];

const fmtT = (s: number) => si(s, 's', 4);
/** One rule for summary and graph title: stored energy rises (charge), falls (discharge) or is unchanged (step, e.g. −5 V → +5 V). */
const stepKind = (v0: number, vInf: number) => (Math.abs(vInf) > Math.abs(v0) ? 'Charge' : Math.abs(vInf) < Math.abs(v0) ? 'Discharge' : 'Step');
const fmtV = (v: number) => si(v, 'V', 4);
const finite = (x: unknown) => typeof x === 'number' && Number.isFinite(x);
/** Fixed-point text with a real minus sign and no "−0.00"; exponent form when huge. */
const pm = (x: number, d: number) => (Math.abs(x) >= 1e9 ? x.toPrecision(4) : (Math.abs(x) < 0.5 * 10 ** -d ? 0 : x).toFixed(d)).replace('-', '−');

/** Why a threshold cannot be designed for (short message, explanation). a0 / aF: the capacitor's start and final voltages. */
function unreached(s: RcState, a0: number, aF: number, extra: boolean): [string, ErrorDetailItem[]] {
  const th = fmtV(s.vth), a = fmtV(a0), b = fmtV(aF);
  const fix = `To fix it, choose a threshold between ${a} and ${b}; below about 95 % of the way (${fmtV(a0 + 0.95 * (aF - a0))}) the timing is also well defined.`;
  const curveEq = extra ? { eq: 'v(t) = V_∞ + (V_0 − V_∞) × e^(−t/τ),  τ = R_eq × C' } : CURVE_EQ;
  const divided = extra ? [`With the extra resistor the capacitor does not move between the source voltages: it starts at ${a} and settles at ${b}, set by the divider the resistors form.`] : [];
  if (s.vth === a0)
    return [`The threshold voltage (${th}) is the same as the capacitor’s start voltage, so it is reached at once.`, ['The capacitor already sits at the threshold when the step arrives, so the time to reach it is 0 for any resistor and capacitor: there is nothing to design.', ...divided, fix]];
  if (s.vth === aF)
    return [`The threshold voltage (${th}) is the same as the capacitor’s final voltage, which it never quite reaches.`, [CURVE, curveEq, 'The exponential gets ever closer to the final voltage but never arrives, so the time to reach it is infinite for any R and C.', ...divided, fix]];
  return [`The threshold voltage (${th}) is not between the capacitor’s start voltage (${a}) and its final voltage (${b}).`, [CURVE, curveEq, `The voltage only ever passes through the values between ${a} and ${b}. A threshold outside that range is never crossed, whatever R and C are.`, ...divided, fix]];
}

const NAME: Record<string, string> = {
  r: 'Resistance', c: 'Capacitance', tau: 'Time constant', v0: 'Source before step', vInf: 'Source after step', vth: 'Threshold voltage', t: 'Time after step',
  rpu: 'Pull-up resistance', vpu: 'Pull-up voltage', rpd: 'Pull-down resistance', freq: 'Frequency', duty: 'Duty cycle',
};
const CURVE = 'After the step the capacitor voltage moves from its start voltage towards its final voltage along an exponential curve, fast at first and then ever more slowly:';
const CURVE_EQ = { eq: 'v(t) = V_∞ + (V_0 − V_∞) × e^(−t/τ),  τ = R × C' };

/** The capacitor node with the extra resistors: what it starts at, settles to, and its conductance after the step, for a given R. */
interface Net {
  extra: boolean;
  /** Open-drain source (only with an extra resistor) */
  od: boolean;
  pulls: Pulls;
  /** Source voltage as seen through R, null when the open-drain source is released */
  drive: (v: number, high: number) => number | null;
  at: (r: number) => { vc0: number; vcf: number; g: number };
  /** R is not connected after the step (open-drain released at the step) */
  rOutAfter: boolean;
}

function network(s: RcState): Net {
  const up = hasUp(s);
  const down = hasDown(s);
  const pulls: Pulls = { gpu: up ? 1 / s.rpu : 0, vpu: up ? s.vpu : 0, gpd: down ? 1 / s.rpd : 0 };
  const extra = up || down;
  const od = extra && s.driver === 'opendrain';
  const drive = (v: number, high: number) => (od && v === high ? null : v);
  const high = Math.max(s.v0, s.vInf);
  return {
    extra,
    od,
    pulls,
    drive,
    rOutAfter: od && s.vInf === high,
    at: (r) => {
      if (!extra) return { vc0: s.v0, vcf: s.vInf, g: 1 / r };
      const a = nodeThevenin(drive(s.v0, high), r, pulls);
      const b = nodeThevenin(drive(s.vInf, high), r, pulls);
      return { vc0: a.v, vcf: b.v, g: b.g };
    },
  };
}

/**
 * R for a target when the extra resistors make the timing a non-linear function of R. Scans log R from
 * 1 mΩ to 1 TΩ (32 points per decade) plus `breaks`: the resistances where the threshold starts or stops
 * being reachable (closed form, so a reachable band narrower than a grid step is not missed). Each sign
 * change is bisected; a finite / NaN edge is located first so a root right beside it is kept; and where
 * |timing − target| dips between two neighbours without changing sign, the dip is minimised (golden
 * section) so a pair of roots straddling a peak is found too. Returns every root, smallest first.
 */
function solveR(f: (r: number) => number, want: number, breaks: number[]): number[] {
  const lo = -3;
  const hi = 12;
  const tol = 1e-12 * Math.abs(want);
  const g = (x: number) => {
    const d = f(10 ** x) - want;
    return Math.abs(d) <= tol ? 0 : d;
  };
  const xs = Array.from({ length: (hi - lo) * 32 + 1 }, (_, i) => lo + i / 32);
  for (const r of breaks) {
    const x = Math.log10(r);
    if (x > lo && x < hi) xs.push(x - 1e-9, x + 1e-9);
  }
  xs.sort((p, q) => p - q);
  const ys = xs.map(g);
  const bisect = (a: number, b: number, fa: number): number => {
    for (let k = 0; k < 200 && b - a > 1e-15; k++) {
      const m = (a + b) / 2;
      const fm = g(m);
      if (fm === 0) return m;
      if (fa * fm < 0) b = m;
      else {
        a = m;
        fa = fm;
      }
    }
    return (a + b) / 2;
  };
  /** Last x on the finite side of the edge between a (finite) and b (NaN). */
  const edge = (a: number, b: number): number => {
    for (let k = 0; k < 60; k++) {
      const m = (a + b) / 2;
      if (Number.isFinite(g(m))) a = m;
      else b = m;
    }
    return a;
  };
  const roots: number[] = [];
  const bracket = (a: number, va: number, b: number, vb: number) => {
    if (va === 0) roots.push(a);
    else if (vb === 0) roots.push(b);
    else if (va * vb < 0) roots.push(bisect(a, b, va));
  };
  for (let i = 0; i + 1 < xs.length; i++) {
    let [a, b, va, vb] = [xs[i], xs[i + 1], ys[i], ys[i + 1]];
    if (Number.isFinite(va) && !Number.isFinite(vb)) {
      b = edge(a, b);
      vb = g(b);
    } else if (!Number.isFinite(va) && Number.isFinite(vb)) {
      a = edge(b, a);
      va = g(a);
    }
    if (Number.isFinite(va) && Number.isFinite(vb)) bracket(a, va, b, vb);
    // a dip towards the target between neighbours of the same sign: look for a hidden pair of roots
    if (i > 0 && [ys[i - 1], ys[i], ys[i + 1]].every(Number.isFinite) && ys[i - 1] * ys[i] > 0 && ys[i] * ys[i + 1] > 0 && Math.abs(ys[i]) < Math.abs(ys[i - 1]) && Math.abs(ys[i]) < Math.abs(ys[i + 1])) {
      const sg = Math.sign(ys[i]);
      let [p, q] = [xs[i - 1], xs[i + 1]];
      const phi = (Math.sqrt(5) - 1) / 2;
      for (let k = 0; k < 80; k++) {
        const m1 = q - phi * (q - p);
        const m2 = p + phi * (q - p);
        if (sg * g(m1) < sg * g(m2)) q = m2;
        else p = m1;
      }
      const xm = (p + q) / 2;
      const vm = g(xm);
      if (Number.isFinite(vm) && sg * vm <= 0) {
        bracket(xs[i - 1], ys[i - 1], xm, vm);
        if (vm !== 0) bracket(xm, vm, xs[i + 1], ys[i + 1]);
      }
    }
  }
  return [...new Set(roots.map((x) => 10 ** x))].sort((p, q) => p - q).filter((r, i, all) => i === 0 || r / all[i - 1] - 1 > 1e-9);
}

/** Resistance R at which the capacitor voltage, driven from `d` through R with the pull resistors, equals v (closed form). */
function rAtVoltage(d: number | null, v: number, p: Pulls): number {
  if (d == null || d === v) return NaN;
  const gR = (p.vpu * p.gpu - v * (p.gpu + p.gpd)) / (v - d);
  return gR > 0 ? 1 / gR : NaN;
}

export function compute(st: RcState): CalcReport {
  try {
    return run(st);
  } catch (e) {
    return errorReport(ID, e);
  }
}

function run(st: RcState): CalcReport {
  const extraKeys = [...(hasUp(st) ? (['rpu', 'vpu'] as const) : []), ...(hasDown(st) ? (['rpd'] as const) : [])];
  for (const k of ['r', 'c', 'tau', 'v0', 'vInf', 'vth', 't', ...extraKeys, 'freq', 'duty'] as const)
    if (!finite(st[k])) throw new InputError(`${NAME[k]} is not a number.`, [`${NAME[k]} needs a finite number, such as 10k, 100n or 2.5.`]);
  const s: RcState = { ...st };
  const warnings: string[] = [];
  const notes: string[] = [];
  const dV = s.vInf - s.v0;
  if (dV === 0)
    throw new InputError(`The source voltages before and after the step are the same (${fmtV(s.v0)}), so the capacitor voltage never changes.`, [
      'An RC circuit only does something when a step changes the voltage driving it: the capacitor then charges or discharges from the initial voltage to the final one. With both equal no current flows and there is no curve to time.',
      'To fix it, set the source before the step to what drove the capacitor until then (often 0 V) and the source after the step to the new voltage (0 V for a discharge to ground).',
    ]);
  const positive = (what: string, why: string) => new InputError(`${what} must be more than 0.`, [why]);
  if (hasUp(s) && !(s.rpu > 0)) throw positive('Pull-up resistance', 'A 0 Ω pull-up ties the capacitor straight to the pull-up supply, so there is no time constant. Enter the pull-up resistor’s value, or set Extra resistor to None.');
  if (hasDown(s) && !(s.rpd > 0)) throw positive('Pull-down resistance', 'A 0 Ω pull-down shorts the capacitor to ground, so it can never charge. Enter the pull-down resistor’s value, or set Extra resistor to None.');
  const net = network(s);
  // pull-down only and a 0 V low level: both sides of the step sit at 0 V
  if (net.od && !hasUp(s) && Math.min(s.v0, s.vInf) === 0)
    throw new InputError('With an open-drain source and only a pull-down, nothing pulls the capacitor up, so its voltage never changes.', [
      'An open-drain source only pulls low; when it lets go, the pull resistors alone drive the capacitor. A pull-down only pulls it towards 0 V, where the source already held it.',
      'To fix it, add a pull-up (Extra resistor: Pull-up or Pull-up and pull-down), or set the source type to push-pull.',
    ]);

  // ── time constant and the solved R / C
  let tauTarget: number | null = null;
  if (solvingRC(s)) {
    const isR = s.solveFor === 'r';
    if (s.target === 'tau') {
      if (!(s.tau > 0)) throw positive('Time constant', 'The time constant τ = R × C is the product of two positive parts, so it is always more than 0. Enter the time constant you want, or switch the design target to "Reach V_th at time t".');
    }
    const needTime = () => {
      if (!(s.t > 0))
        throw new InputError('Time after step must be more than 0 when designing for a threshold.', [
          'The capacitor starts at the initial voltage and needs time to move away from it. Reaching a different threshold in 0 s would need a time constant of 0: no resistor or no capacitor at all.',
          'Enter the time at which the capacitor should reach the threshold voltage.',
        ]);
    };
    if (isR && !(s.c > 0)) throw positive('Capacitance', 'R is worked out from the time constant and C, so it needs a real, positive capacitance. Enter the capacitor value you plan to use.');
    if (!isR && !(s.r > 0)) throw positive('Resistance', 'C is worked out from the time constant and R, so it needs a real, positive resistance. Enter the resistor value you plan to use.');
    if (!isR || !net.extra) {
      // exact rearrangements: without extra resistors R does not move the start or final voltage
      let tau: number;
      if (s.target === 'tau') tau = s.tau;
      else {
        const p = net.at(s.r);
        const n = tauMultiple(p.vc0, p.vcf, s.vth);
        if (!(n > 0)) return failReport(ID, ...unreached(s, p.vc0, p.vcf, net.extra), { solveFor: s.solveFor });
        needTime();
        tau = s.t / n;
      }
      if (isR) s.r = tau / s.c;
      else s.c = net.extra ? tau * net.at(s.r).g : tau / s.r;
      tauTarget = tau;
    } else {
      // with extra resistors R also moves the voltages, so solve numerically
      if (s.target === 'tau' && net.rOutAfter)
        return failReport(ID, 'Resistance has no effect on the time constant here, because the open-drain source lets go at the step.', [
          'After the step the source is open, so only the pull resistors and the capacitor set the time constant: τ = C × (the pull resistors in parallel). The resistance R only sets where the capacitor starts.',
          'To fix it, solve for the capacitance instead, design for "Reach V_th at time t", or change the pull resistors.',
        ], { solveFor: 'r' });
      if (s.target === 'threshold') needTime();
      const want = s.target === 'tau' ? s.tau : s.t;
      const timing = (r: number) => {
        const p = net.at(r);
        const tau = s.c / p.g;
        return s.target === 'tau' ? tau : tau * tauMultiple(p.vc0, p.vcf, s.vth);
      };
      const high = Math.max(s.v0, s.vInf);
      const breaks = [rAtVoltage(net.drive(s.v0, high), s.vth, net.pulls), rAtVoltage(net.drive(s.vInf, high), s.vth, net.pulls)].filter((r) => r > 0);
      const roots = solveR(timing, want, breaks);
      if (!roots.length) {
        const what = s.target === 'tau' ? `time constant (${fmtT(want)})` : `timing (${fmtV(s.vth)} at ${fmtT(want)})`;
        const samples = Array.from({ length: 241 }, (_, i) => timing(10 ** (-3 + i / 16))).filter(Number.isFinite);
        if (!samples.length)
          return failReport(ID, `The threshold voltage (${fmtV(s.vth)}) is never crossed, whatever the resistance, with the extra resistor fitted.`, [
            'R sets where the capacitor starts and where it settles, between the source voltages and the voltage the pull resistors alone give. This threshold lies outside the range the capacitor moves through for every resistance from 1 mΩ to 1 TΩ.',
            'To fix it, choose a threshold between the capacitor’s start and final voltages (shown in Results when solving for the time), or change the pull resistors or source voltages.',
          ], { solveFor: 'r' });
        if (Math.min(...samples) > want)
          return failReport(ID, `No resistance between 1 mΩ and 1 TΩ gives a ${what} this short with this capacitance.`, [
            `Even the smallest resistance gives about ${fmtT(timing(1e-3))}: the capacitance is too large to move that fast.`,
            'To fix it, use a smaller capacitance or a longer target time, or solve for the capacitance instead.',
          ], { solveFor: 'r' });
        const maxTau = s.c / (net.pulls.gpu + net.pulls.gpd);
        return failReport(ID, `No resistance between 1 mΩ and 1 TΩ gives this ${what} with the extra resistor fitted.`, [
          `The extra resistor sits in parallel with R, so the time constant can never be longer than the extra resistor’s own: about ${fmtT(maxTau)} with this capacitance, however large R is.`,
          ...(s.target === 'threshold' ? ['R also moves the voltage the capacitor settles to, so the longest reachable time to this threshold is limited too.'] : []),
          'To fix it, use a larger capacitance, larger extra resistors, or a shorter target; or solve for the capacitance instead.',
        ], { solveFor: 'r' });
      }
      // Several resistances can meet the target (R moves both τ and the voltages). Prefer a root whose
      // threshold lies 5–95 % of the way along the curve (well conditioned), then the one nearest the
      // resistance already entered, so re-solving from a consistent state gives that state back.
      const prev = st.r > 0 ? Math.log(st.r) : 0;
      const conditioned = (r: number) => {
        if (s.target === 'tau') return true;
        const p = net.at(r);
        const fr = (s.vth - p.vc0) / (p.vcf - p.vc0);
        return fr >= 0.05 && fr <= 0.95;
      };
      const ranked = [...roots].sort((x, y) => Number(conditioned(y)) - Number(conditioned(x)) || Math.abs(Math.log(x) - prev) - Math.abs(Math.log(y) - prev));
      // the resistance already entered is itself an answer: keep it (re-solving never changes a design)
      s.r = roots.find((x) => Math.abs(Math.log(x) - prev) < 1e-6) ?? ranked[0];
      if (roots.length > 1) notes.push(`More than one resistance meets this target with the extra resistor fitted: ${roots.map((x) => si(x, 'Ω', 4)).join(', ')}. Shown: ${si(s.r, 'Ω', 4)} (the resistance entered before if it is one of them; otherwise preferring a threshold 5–95 % of the way along the curve, then the nearest value).`);
      if (s.target === 'tau') tauTarget = s.tau;
    }
  } else {
    if (!(s.r > 0)) throw positive('Resistance', 'A 0 Ω resistance is a plain wire: the capacitor would follow the step instantly and there would be no time constant. Include the source’s own output resistance in R.');
    if (!(s.c > 0)) throw positive('Capacitance', 'With no capacitance there is nothing to charge, so the voltage would follow the step instantly. Enter the capacitor value (and add stray capacitance for small parts).');
  }
  const node = net.at(s.r);
  const { vc0, vcf } = node;
  const req = 1 / node.g;
  const tau = tauTarget ?? (net.extra ? s.c * req : s.r * s.c);
  s.tau = tau;
  if (net.extra && vc0 === vcf)
    throw new InputError(`With the extra resistor the capacitor starts and ends at the same voltage (${fmtV(vc0)}), so it never changes.`, [
      'The source and the pull resistors form a divider that gives the capacitor the same voltage before and after the step, so no current flows into it.',
      'To fix it, change the source voltages, the pull-up voltage or the resistor values.',
    ]);

  // ── the threshold pair
  const n = tauMultiple(vc0, vcf, s.vth);
  let tTh: number | null = null;
  if (s.solveFor === 'vth') {
    if (s.t < 0) throw new InputError('Time after step cannot be negative.', ['Time is counted from the moment of the step (t = 0). Before the step the capacitor simply sits at the initial voltage. Enter 0 or a later time.']);
    s.vth = vAt(s.t, tau, vc0, vcf);
    tTh = s.t;
  } else if (s.solveFor === 't' || tauGiven(s)) {
    // Never reached: t shows "—" but the state keeps the last time. Solving V_th from here uses that
    // time, so the harness's round trip "fails" from this no-answer state; that is expected.
    if (Number.isFinite(n)) tTh = n * tau;
    else warnings.push(`V_th = ${fmtV(s.vth)} is never reached: the voltage goes from ${fmtV(vc0)} towards ${fmtV(vcf)} and only approaches it. Pick a threshold strictly between them.`);
  } else tTh = s.t;
  if (tTh != null) s.t = tTh;

  // The frequency view treats the network as linear (push-pull): R ∥ the extra resistors, DC gain R_eq/R.
  // An open-drain source is not linear; f_c and the Bode plot then show the same push-pull network as the sine waveform.
  const gLin = 1 / s.r + net.pulls.gpu + net.pulls.gpd;
  const tauLin = net.extra ? s.c / gLin : tau;
  const kLin = net.extra ? 1 / s.r / gLin : 1;
  const fc = cornerHz(tauLin);
  const frac = (s.vth - vc0) / (vcf - vc0);
  const i0 = net.extra ? (vcf - vc0) / req : dV / s.r;
  const kind = stepKind(vc0, vcf);

  if (tTh != null && tTh > 3 * tau * (1 + 1e-9)) warnings.push(`V_th is ${(frac * 100).toFixed(3)} % of the way to ${net.extra ? 'the final voltage' : 'V∞'} (t = ${(tTh / tau).toFixed(2)} τ). Beyond 3 τ (95 %) the curve is flat near the asymptote, so capacitor leakage, dielectric absorption, source drift and comparator offset dominate the timing — use a threshold below about 95 %.`);
  if (net.extra && tTh != null && Math.abs(frac) < 0.05)
    warnings.push(`V_th is only ${pm(frac * 100, 2)} % of the way from the capacitor’s start voltage (${fmtV(vc0)}). That start voltage is set by the resistor divider, so small resistor or supply tolerances move the timing a lot — prefer a threshold at least 5 % into the step.`);
  if (s.r < 10) notes.push(`R = ${si(s.r, 'Ω', 3)} is small: the source resistance and capacitor ESR are probably comparable and should be added to R.`);
  if (s.r > 10e6 && !net.rOutAfter) warnings.push(`R = ${si(s.r, 'Ω', 3)}: the current through it starts at only ${si(Math.abs((s.vInf - vc0) / s.r), 'A', 3)} and keeps falling, so capacitor and PCB leakage and the input bias of whatever reads the node (nA–µA) can shift the timing. Prefer R ≤ 1–10 MΩ and a larger C.`);
  if (s.c < 100e-12) notes.push(`C = ${si(s.c, 'F', 3)}: stray and input capacitance (a few pF) are a noticeable fraction — add them to C.`);

  const item = (key: string, label: string, value: number | null, unit: string, display: string, extra: Partial<ResultItem> = {}): ResultItem => ({ key, label, value, unit, display, ...extra });
  const reqLin = ['R', ...(hasUp(s) ? ['R_pu'] : []), ...(hasDown(s) ? ['R_pd'] : [])].join(' ∥ ');
  const reqText = [...(net.rOutAfter ? [] : ['R']), ...(hasUp(s) ? ['R_pu'] : []), ...(hasDown(s) ? ['R_pd'] : [])].join(' ∥ ');
  const tauItem = item('tau', 'Time constant', tau, 's', fmtT(tau), { symbol: 'τ', primary: true, solved: !tauGiven(s), note: net.extra ? `R_eq·C = ${si(req, 'Ω', 4)} × ${si(s.c, 'F', 4)} (R_eq = ${reqText})` : `R·C = ${si(s.r, 'Ω', 4)} × ${si(s.c, 'F', 4)}` });
  const tItem = item('t', 'Time to threshold', tTh, 's', tTh == null ? '— (never reached)' : fmtT(tTh), {
    symbol: 't', primary: true, solved: s.solveFor === 't' || tauGiven(s), tone: tTh == null ? 'warn' : '',
    note: tTh == null ? '' : `${(tTh / tau).toPrecision(4)} τ · V_th = ${fmtV(s.vth)} (${pm(frac * 100, 2)} % of the step)`,
  });
  const vItem = item('vth', 'Voltage at time t', s.vth, 'V', fmtV(s.vth), { symbol: 'v(t)', primary: true, solved: true, note: `at t = ${fmtT(s.t)} (${(s.t / tau).toPrecision(4)} τ) · ${pm(frac * 100, 2)} % of the step` });
  const fcItem = item('fc', 'RC corner frequency (−3 dB)', fc, 'Hz', si(fc, 'Hz', 4), { symbol: 'f_c', primary: true, note: net.od ? `as push-pull, 1/(2π·C·(${reqLin})); the open-drain step uses τ` : net.extra ? `1/(2π·R_eq·C), R_eq = ${reqText}` : '1/(2πRC), low-pass or high-pass' });

  const primary: ResultItem[] = [];
  if (s.solveFor === 'r') primary.push(item('r', 'Resistance', s.r, 'Ω', si(s.r, 'Ω', 4), { symbol: 'R', primary: true, solved: true, note: `for C = ${si(s.c, 'F', 4)}` }));
  if (s.solveFor === 'c') primary.push(item('c', 'Capacitance', s.c, 'F', si(s.c, 'F', 4), { symbol: 'C', primary: true, solved: true, note: `for R = ${si(s.r, 'Ω', 4)}` }));
  if (s.solveFor === 'vth') primary.push(vItem, tauItem);
  else if (s.solveFor === 't') primary.push(tItem, tauItem);
  else primary.push(tauItem, tItem);
  if (net.extra) primary.push(item('vcf', 'Capacitor final voltage', vcf, 'V', fmtV(vcf), { symbol: 'v_C(∞)', primary: true, note: `starts at ${fmtV(vc0)} · set by the divider` }));
  primary.push(fcItem);

  const g = 'Transient';
  const more: ResultItem[] = [
    item('fraction', 'Threshold as % of step', frac * 100, '%', `${pm(frac * 100, 3)} %`, { group: g, note: net.extra ? '(V_th − v_C(0))/(v_C(∞) − v_C(0))' : '(V_th − V₀)/(V∞ − V₀)' }),
    item('i0', 'Initial current', i0, 'A', si(i0, 'A', 4), { symbol: 'I₀', group: g, note: net.extra ? 'into the capacitor, (v_C(∞) − v_C(0))/R_eq at t = 0⁺' : '(V∞ − V₀)/R, at t = 0⁺' }),
    item('tRise', '10–90 % rise / fall time', Math.log(9) * tau, 's', fmtT(Math.log(9) * tau), { symbol: 't_r', group: g, note: 'τ·ln 9 ≈ 2.197 τ' }),
    item('t99', 'Settling to 1 %', Math.log(100) * tau, 's', fmtT(Math.log(100) * tau), { symbol: 't₁%', group: g, note: 'τ·ln 100 ≈ 4.6 τ' }),
    item('t999', 'Settling to 0.1 %', Math.log(1000) * tau, 's', fmtT(Math.log(1000) * tau), { symbol: 't₀.₁%', group: g, note: 'τ·ln 1000 ≈ 6.9 τ' }),
  ];
  if (net.extra) {
    const ge = 'Extra resistor';
    more.push(
      item('vc0', 'Capacitor start voltage', vc0, 'V', fmtV(vc0), { symbol: 'v_C(0)', group: ge, note: 'settled before the step' }),
      item('req', 'Equivalent resistance', req, 'Ω', si(req, 'Ω', 4), { symbol: 'R_eq', group: ge, note: `${reqText}, after the step` }),
    );
    const iR = net.rOutAfter ? 0 : (s.vInf - vcf) / s.r;
    more.push(item('iR', 'Current in R after settling', iR, 'A', si(iR, 'A', 4), { symbol: 'I_R', group: ge, note: net.rOutAfter ? 'source open' : '(V∞ − v_C(∞))/R' }));
    if (hasUp(s)) more.push(item('ipu', 'Pull-up current after settling', (s.vpu - vcf) / s.rpu, 'A', si((s.vpu - vcf) / s.rpu, 'A', 4), { symbol: 'I_pu', group: ge, note: '(V_pu − v_C(∞))/R_pu' }));
    if (hasDown(s)) more.push(item('ipd', 'Pull-down current after settling', vcf / s.rpd, 'A', si(vcf / s.rpd, 'A', 4), { symbol: 'I_pd', group: ge, note: 'v_C(∞)/R_pd' }));
  }
  const eCap = 0.5 * s.c * (vcf ** 2 - vc0 ** 2);
  more.push(item('eCap', 'Change in stored energy', eCap, 'J', si(eCap, 'J', 4), { symbol: 'ΔE_C', group: 'Energy', note: net.extra ? '½·C·(v_C(∞)² − v_C(0)²)' : '½·C·(V∞² − V₀²)' }));
  if (!net.extra) more.push(item('eR', 'Energy dissipated in R', 0.5 * s.c * dV ** 2, 'J', si(0.5 * s.c * dV ** 2, 'J', 4), { symbol: 'E_R', group: 'Energy', note: '½·C·(V∞ − V₀)², independent of R' }));
  if (!net.rOutAfter) {
    const pPeak = (s.vInf - vc0) ** 2 / s.r;
    more.push(item('pPeak', 'Peak power in R', pPeak, 'W', si(pPeak, 'W', 4), { symbol: 'P_pk', group: 'Energy', note: net.extra ? '(V∞ − v_C(0))²/R at t = 0⁺' : '(V∞ − V₀)²/R at t = 0⁺' }));
  }
  more.push(
    item('wc', 'Corner angular frequency', 1 / tauLin, 'rad/s', si(1 / tauLin, 'rad/s', 4), { symbol: 'ω_c', group: 'Frequency domain', note: net.extra ? '1/(R_eq·C)' : '1/τ' }),
    item('trBw', 'Rise time × bandwidth', Math.log(9) / (2 * Math.PI), '', (Math.log(9) / (2 * Math.PI)).toFixed(4), { group: 'Frequency domain', note: 'ln 9 / 2π ≈ 0.35 for any single pole' }),
  );
  if (net.extra) more.push(item('kdc', 'DC gain to the capacitor', kLin, '', kLin.toPrecision(4), { group: 'Frequency domain', note: `R_eq/R = ${pm(20 * Math.log10(kLin), 2)} dB` }));

  // ── standard values for a solved R or C
  if (solvingRC(s) && s.eseries !== 'none') {
    const isR = s.solveFor === 'r';
    const std = nearestE(isR ? s.r : s.c, s.eseries);
    const pStd = net.at(isR ? std : s.r);
    const tauStd = net.extra ? (isR ? s.c : std) / pStd.g : isR ? std * s.c : s.r * std;
    const nStd = tauMultiple(pStd.vc0, pStd.vcf, s.vth);
    const grp = `Nearest ${s.eseries} value`;
    more.push(item(isR ? 'rStd' : 'cStd', isR ? `Nearest ${s.eseries} resistor` : `Nearest ${s.eseries} capacitor`, std, isR ? 'Ω' : 'F', si(std, isR ? 'Ω' : 'F', 3), { group: grp, symbol: isR ? 'R_E' : 'C_E' }));
    more.push(item('tauStd', 'τ with that value', tauStd, 's', `${fmtT(tauStd)} (${pm(((tauStd - tau) / tau) * 100, 2)} %)`, { group: grp }));
    if (Number.isFinite(nStd)) more.push(item('tStd', 'Time to V_th with that value', nStd * tauStd, 's', fmtT(nStd * tauStd), { group: grp }));
  }

  // ── table of τ multiples
  const rows: Record<string, number | string | null>[] = [];
  const disp: Record<string, string>[] = [];
  const rI = net.extra ? req : s.r;
  for (const k of [0.5, 0.693, 1, 2, 2.197, 2.303, 3, 4, 4.605, 5]) {
    const tk = k * tau;
    const v = vAt(tk, tau, vc0, vcf);
    const pct = (1 - Math.exp(-k)) * 100;
    rows.push({ n: k, t: tk, pct, v, i: iAt(tk, tau, rI, vc0, vcf) });
    disp.push({ n: `${k} τ`, t: fmtT(tk), pct: `${pct.toFixed(2)} %`, v: fmtV(v), i: si(iAt(tk, tau, rI, vc0, vcf), 'A', 3) });
  }
  const tables: TableSpec[] = [
    {
      id: 'tau-multiples',
      title: 'Response at multiples of τ',
      columns: [
        { key: 'n', label: 't / τ', align: 'left' },
        { key: 't', label: 'Time', unit: 's' },
        { key: 'pct', label: '% of step', unit: '%' },
        { key: 'v', label: 'v_C', unit: 'V' },
        { key: 'i', label: net.extra ? 'i_C' : 'i', unit: 'A' },
      ],
      rows,
      display: disp,
      note: '0.693 τ = 50 %, 2.197 τ = 10→90 %, 2.303 τ = 90 %, 4.605 τ = 99 %.',
    },
  ];

  notes.push(
    'Ideal step source (zero output resistance — or include it in R), ideal capacitor (no leakage, ESR or dielectric absorption).',
    net.extra
      ? 'The extra resistors are folded into one Thévenin source at the capacitor node: it settles to Σ(V/R)/Σ(1/R) through R_eq = R ∥ R_pu ∥ R_pd, so the curve keeps its exponential shape with τ = R_eq·C.'
      : 'A resistive load across C (an ADC input, a bleeder, capacitor leakage) is a pull-down: add it under Extra resistor.',
  );
  if (net.od) notes.push(`Open-drain source: it pulls the node to ${fmtV(Math.min(s.v0, s.vInf))} through R and is open at its high level, where only the extra resistors drive the capacitor.`);

  const wf = waveform(s, net);
  more.push(...wf.items);
  notes.push(...wf.notes);

  const report: CalcReport = {
    calc: ID,
    ok: true,
    solveFor: s.solveFor,
    results: [...primary, ...more],
    graphs: [...graphs(s, tau, tTh, vc0, vcf, rI, fc, kLin, net.extra, net.od), wf.graph],
    tables,
    warnings,
    notes,
    summary: `${kind} ${fmtV(vc0)} → ${fmtV(vcf)} · τ = ${fmtT(tau)} · f_c = ${si(fc, 'Hz', 4)}`,
    details: { tau, n, fc, frac, vc0, vcf, state: s },
  };
  return report;
}

function graphs(s: RcState, tau: number, tTh: number | null, vc0: number, vcf: number, rI: number, fc: number, k: number, extra: boolean, od: boolean): GraphSpec[] {
  const tMax = Math.min(Math.max(5 * tau, (tTh ?? 0) * 1.15), 60 * tau);
  const N = 400;
  const ts = Array.from({ length: N + 1 }, (_, i) => (tMax * i) / N);
  const fs = logspace(fc / 1000, fc * 1000, 241);
  const lp = fs.map((f) => lowPass(f, fc, k));
  const hp = fs.map((f) => highPass(f, fc, k));
  const vlines = [1, 2, 3, 4, 5].filter((m) => m * tau <= tMax).map((m) => ({ value: m * tau, label: `${m}τ`, color: '#9a8f7a', dash: [2, 3] }));
  const transient: GraphSpec = {
    id: 'transient',
    title: { Charge: 'Charging curve', Discharge: 'Discharge curve', Step: 'Step response' }[stepKind(vc0, vcf)],
    x: { label: 'Time', unit: 's' },
    y: [
      { id: 'v', label: 'Capacitor voltage', unit: 'V' },
      { id: 'i', label: 'Current', unit: 'A', side: 'right' },
    ],
    series: [
      { label: 'v_C(t)', x: ts, y: ts.map((t) => vAt(t, tau, vc0, vcf)), axis: 'v', width: 2.2, color: '#1f4e5f' },
      { label: extra ? 'i_C(t)' : 'i(t)', x: ts, y: ts.map((t) => iAt(t, tau, rI, vc0, vcf)), axis: 'i', width: 1.3, color: '#4f8a8b', dash: [5, 3] },
    ],
    hlines: [
      { value: s.vth, label: `V_th = ${fmtV(s.vth)}`, axis: 'v', color: '#c47b17', dash: [5, 3] },
      { value: vcf, label: `${extra ? 'v_C(∞)' : 'V∞'} = ${fmtV(vcf)}`, axis: 'v', color: '#9a8f7a', dash: [3, 3] },
    ],
    vlines,
    markers: tTh != null && tTh <= tMax ? [{ x: tTh, y: s.vth, axis: 'v', label: `t = ${fmtT(tTh)}`, color: '#c47b17' }] : [],
  };
  const bode: GraphSpec = {
    id: 'frequency',
    title: 'Frequency response',
    subtitle: od ? `Open-drain is not linear: shown as push-pull (DC gain ${pm(20 * Math.log10(k), 2)} dB)` : extra ? `Low-pass: output across C (DC gain ${pm(20 * Math.log10(k), 2)} dB) · high-pass: across R` : 'Low-pass: output across C · high-pass: output across R',
    x: { label: 'Frequency', unit: 'Hz', log: true },
    y: [
      { id: 'db', label: 'Gain', unit: 'dB' },
      { id: 'deg', label: 'Phase', unit: '°', side: 'right' },
    ],
    series: [
      { label: 'Low-pass |H|', x: fs, y: lp.map((p) => p.db), axis: 'db', width: 2.2, color: '#1f4e5f' },
      { label: 'High-pass |H|', x: fs, y: hp.map((p) => p.db), axis: 'db', width: 2.2, color: '#c47b17' },
      { label: 'Low-pass phase', x: fs, y: lp.map((p) => p.deg), axis: 'deg', width: 1.2, color: '#1f4e5f', dash: [5, 3] },
      { label: 'High-pass phase', x: fs, y: hp.map((p) => p.deg), axis: 'deg', width: 1.2, color: '#c47b17', dash: [5, 3] },
    ],
    hlines: [{ value: 20 * Math.log10(k) - 10 * Math.log10(2), label: k === 1 ? '−3.01 dB' : `−3.01 dB from DC (${pm(20 * Math.log10(k) - 10 * Math.log10(2), 2)} dB)`, axis: 'db', color: '#8b1e1e', dash: [4, 3] }],
    vlines: [{ value: fc, label: `f_c = ${si(fc, 'Hz', 4)}` }],
  };
  return [transient, bode];
}

/** Periods drawn in the Waveform graph */
const CYCLES = 4;

/** The Waveform graph and its steady-state results: the source repeats a square or sine wave between V₀ and V∞. */
function waveform(s: RcState, net: Net): { graph: GraphSpec; items: ResultItem[]; notes: string[] } {
  if (!(s.freq > 0)) throw new InputError('Frequency must be more than 0.', ['A repeating waveform needs a frequency above 0. Enter the PWM or signal frequency.']);
  if (s.wave === 'square' && !(s.duty > 0 && s.duty < 100))
    throw new InputError(`Duty cycle must be between 0 and 100 % (not ${s.duty} %).`, ['At 0 % or 100 % the source never switches, so there is no waveform. Enter the share of each period the source is high.']);
  const T = 1 / s.freq;
  const startup = s.wfStart === 'startup';
  const notes: string[] = [];
  const items: ResultItem[] = [];
  const grp = 'Waveform (steady state)';
  const ts: number[] = [];
  const vc: number[] = [];
  const src: number[] = [];
  const tsS: number[] = [];
  const perCycle = Math.floor(8000 / CYCLES);
  let stats: { min: number; max: number; mean: number };
  let tauSettle: number;

  if (s.wave === 'square') {
    // the source sits at V∞ for the duty fraction, then back at V₀ (open-drain: open at the higher one)
    const high = Math.max(s.v0, s.vInf);
    const nodeAt = (v: number) => (net.extra ? nodeThevenin(net.drive(v, high), s.r, net.pulls) : { v, g: 1 / s.r });
    const nh = nodeAt(s.vInf);
    const nl = nodeAt(s.v0);
    const D = s.duty / 100;
    const phases: Phase[] = [
      { dur: D * T, v: nh.v, tau: s.c / nh.g },
      { dur: (1 - D) * T, v: nl.v, tau: s.c / nl.g },
    ];
    const sq = squareStats(phases);
    stats = sq;
    tauSettle = Math.max(...phases.map((p) => (Number.isFinite(p.tau) ? p.tau : 0)));
    let v = startup ? phases[1].v : sq.starts[0];
    let t0 = 0;
    for (let c = 0; c < CYCLES; c++)
      for (const [i, p] of phases.entries()) {
        const n = Math.max(6, Math.round(perCycle * (i === 0 ? D : 1 - D)));
        for (let j = c === 0 && i === 0 ? 0 : 1; j <= n; j++) {
          const dt = (p.dur * j) / n;
          ts.push(t0 + dt);
          vc.push(phaseAt(p, v, dt));
        }
        v = phaseAt(p, v, p.dur);
        const lvl = i === 0 ? s.vInf : s.v0;
        tsS.push(t0, t0 + p.dur);
        src.push(lvl, lvl);
        t0 += p.dur;
      }
    const ripple = sq.max - sq.min;
    items.push(
      item2('wfMin', 'Capacitor minimum', sq.min, 'V', fmtV(sq.min), grp, 'v_C,min', sq.min === sq.starts[0] ? 'at the end of the time at V₀' : 'at the end of the time at V∞'),
      item2('wfMax', 'Capacitor maximum', sq.max, 'V', fmtV(sq.max), grp, 'v_C,max', sq.max === sq.starts[0] ? 'at the end of the time at V₀' : 'at the end of the time at V∞'),
      item2('wfRipple', 'Ripple (peak to peak)', ripple, 'V', fmtV(ripple), grp, 'ΔV', !net.od ? `${((ripple / Math.abs(s.vInf - s.v0)) * 100).toPrecision(3)} % of the source swing` : ''),
      item2('wfMean', 'Average', sq.mean, 'V', fmtV(sq.mean), grp, 'v̄_C', net.extra ? 'over one period' : 'D·V∞ + (1 − D)·V₀ without extra resistors'),
      item2('wfHighTau', 'Time at V∞ in time constants', phases[0].dur / phases[0].tau, '', (phases[0].dur / phases[0].tau).toPrecision(3), grp, 't_on/τ', 'above ~5: the capacitor follows the edges; below ~0.2: small ripple'),
    );
    if (net.od) notes.push('Waveform: at the square wave’s high level the open-drain source is open, so only the extra resistors charge the capacitor then.');
  } else {
    // Linear network: the node's target is k·v_S + b with time constant τ (open-drain does not apply to a sine).
    const g = 1 / s.r + net.pulls.gpu + net.pulls.gpd;
    const k = 1 / s.r / g;
    const b = (net.pulls.vpu * net.pulls.gpu) / g;
    const tau = s.c / g;
    tauSettle = tau;
    const w = 2 * Math.PI * s.freq;
    // swings between V₀ and V∞, starting at V₀
    const mid = (s.v0 + s.vInf) / 2;
    const amp = (s.vInf - s.v0) / 2;
    const ss = (t: number) => sineSteady(t, w, tau, k, b, mid, amp);
    const d0 = startup ? k * s.v0 + b - ss(0) : 0;
    const N = perCycle * CYCLES;
    for (let i = 0; i <= N; i++) {
      const t = (T * CYCLES * i) / N;
      ts.push(t);
      vc.push(ss(t) + d0 * Math.exp(-t / tau));
      tsS.push(t);
      src.push(mid - amp * Math.cos(w * t));
    }
    const gain = k / Math.sqrt(1 + (w * tau) ** 2);
    const aOut = gain * Math.abs(amp);
    const mean = k * mid + b;
    stats = { min: mean - aOut, max: mean + aOut, mean };
    const lag = (Math.atan(w * tau) * 180) / Math.PI;
    items.push(
      item2('wfMin', 'Capacitor minimum', stats.min, 'V', fmtV(stats.min), grp, 'v_C,min'),
      item2('wfMax', 'Capacitor maximum', stats.max, 'V', fmtV(stats.max), grp, 'v_C,max'),
      item2('wfRipple', 'Output peak to peak', 2 * aOut, 'V', fmtV(2 * aOut), grp, 'ΔV', 'k·|V∞ − V₀|/√(1 + (2πfτ)²)'),
      item2('wfMean', 'Average', mean, 'V', fmtV(mean), grp, 'v̄_C'),
      item2('wfGain', 'Gain', 20 * Math.log10(gain), 'dB', `${pm(20 * Math.log10(gain), 2)} dB`, grp, '|H|', `×${gain.toPrecision(4)} at ${si(s.freq, 'Hz', 4)}`),
      item2('wfLag', 'Phase lag', lag, '°', `${lag.toFixed(2)}°`, grp, 'φ', `${((lag / 360) * T > 0 ? fmtT((lag / 360) * T) : '0 s')} behind the source`),
    );
    if (net.od) notes.push('Waveform: a sine source always drives both ways, so the open-drain setting applies to the step and the square wave only.');
  }
  // exp(−T/τ) underflows to ~1e-100 V for very short τ: show that as 0, not as "1e-101 fV"
  const scale = Math.max(Math.abs(s.v0), Math.abs(s.vInf), net.pulls.gpu ? Math.abs(net.pulls.vpu) : 0);
  for (const it of items)
    if (it.unit === 'V' && typeof it.value === 'number' && Math.abs(it.value) < 1e-12 * scale) {
      it.value = 0;
      it.display = fmtV(0);
    }
  const settleCycles = (Math.log(100) * tauSettle) / T;
  if (startup && settleCycles > CYCLES)
    notes.push(`Waveform start-up: the capacitor needs 4.6 τ (${fmtT(Math.log(100) * tauSettle)}${settleCycles < 1e6 ? `, about ${Math.ceil(settleCycles)} cycles` : ''}) to settle within 1 %, longer than the ${CYCLES} cycles drawn; the steady-state view shows where it ends up.`);

  const graph: GraphSpec = {
    id: 'waveform',
    title: 'Waveform',
    subtitle: `${s.wave === 'square' ? 'Square' : 'Sine'} ${si(s.freq, 'Hz', 4)}${s.wave === 'square' ? ` · ${s.duty} % duty` : ''} · ${startup ? 'start-up from rest' : 'steady state'}${net.od && s.wave === 'square' ? ' · open-drain: high = released' : ''}`,
    x: { label: 'Time', unit: 's' },
    y: [{ id: 'v', label: 'Voltage', unit: 'V' }],
    series: [
      { label: 'Source v_S(t)', x: tsS, y: src, axis: 'v', width: 1.3, color: '#c47b17' },
      { label: 'Capacitor v_C(t)', x: ts, y: vc, axis: 'v', width: 2.2, color: '#1f4e5f' },
    ],
    hlines: [{ value: stats.mean, label: `steady-state average ${fmtV(stats.mean)}`, axis: 'v', color: '#9a8f7a', dash: [3, 3] }],
    vlines: [],
  };
  return { graph, items, notes };
}

function item2(key: string, label: string, value: number, unit: string, display: string, group: string, symbol?: string, note = ''): ResultItem {
  return { key, label, value, unit, display, group, symbol, note };
}

export const def: CalcDef<RcState> = {
  id: ID,
  version: '0.2.0',
  method: 'First-order RC step response v(t) = V∞ + (V₀ − V∞)e^(−t/RC) and single-pole corner f_c = 1/(2πRC) (Alexander & Sadiku, Fundamentals of Electric Circuits, ch. 7; Horowitz & Hill, The Art of Electronics 3e, §1.4 and §1.7). Solve-for inverts the exponential exactly: t = τ·ln[(V₀ − V∞)/(V_th − V∞)]. A pull-up or pull-down at the capacitor is folded into a Thévenin source (τ = C·R∥R_pu∥R_pd); R is then solved numerically. Waveform graph: exact piecewise exponentials for a square wave (periodic steady state as the fixed point of one period) and the single-pole sinusoidal response for a sine.',
  fields,
  defaults,
  solve: {
    default: 't',
    analysis: 'vth',
    options: [
      { key: 't', label: 'Time to reach V_th (from R and C)' },
      { key: 'vth', label: 'Voltage at time t (from R and C)' },
      { key: 'r', label: 'R for a target (V_th at t, or τ), given C' },
      { key: 'c', label: 'C for a target (V_th at t, or τ), given R' },
    ],
  },
  compute,
  examples: [
    { id: 'half', label: '10 kΩ, 100 nF: time to 50 % (2.5 V of 5 V)', state: { solveFor: 't', target: 'threshold', r: 10e3, c: 100e-9, v0: 0, vInf: 5, vth: 2.5 } },
    { id: 'por', label: 'Reset delay: R for 3.3 V supply to reach 2.0 V in 20 ms, C = 1 µF', state: { solveFor: 'r', target: 'threshold', c: 1e-6, cUnit: 'µF', v0: 0, vInf: 3.3, vth: 2.0, t: 20e-3, tUnit: 'ms' } },
    { id: 'bleeder', label: 'Bleeder: 400 V bus discharged to 50 V, 470 µF via 100 kΩ', state: { solveFor: 't', target: 'threshold', r: 100e3, c: 470e-6, cUnit: 'µF', v0: 400, vInf: 0, vth: 50, tUnit: 's' } },
    { id: 'tau-c', label: 'C for τ = 1 ms with R = 4.7 kΩ (E12)', state: { solveFor: 'c', target: 'tau', r: 4.7e3, tau: 1e-3, eseries: 'E12', v0: 0, vInf: 5, vth: 2.5 } },
    { id: 'v-at-t', label: 'Voltage after 3 τ (5 V step, 1 kΩ, 1 µF)', state: { solveFor: 'vth', r: 1e3, c: 1e-6, cUnit: 'µF', v0: 0, vInf: 5, t: 3e-3, tUnit: 'ms' } },
    { id: 'asymptote', label: 'Edge case: threshold at 99.9 % of the step', state: { solveFor: 't', target: 'threshold', r: 10e3, c: 100e-9, v0: 0, vInf: 5, vth: 4.995 } },
    { id: 'gate-pulldown', label: 'MOSFET gate: 10 V via 100 Ω, 2 nF, 10 kΩ pull-down, time to 4 V', state: { solveFor: 't', target: 'threshold', r: 100, rUnit: 'Ω', c: 2e-9, cUnit: 'nF', v0: 0, vInf: 10, vth: 4, tUnit: 'ns', extra: 'pulldown', rpd: 10e3, rpdUnit: 'kΩ' } },
    { id: 'debounce', label: 'Button debounce: 10 kΩ pull-up to 3.3 V, 1 µF, time to 2.0 V after release', state: { solveFor: 't', target: 'threshold', r: 100, rUnit: 'Ω', c: 1e-6, cUnit: 'µF', v0: 0, vInf: 3.3, vth: 2.0, extra: 'pullup', driver: 'opendrain', rpu: 10e3, rpuUnit: 'kΩ', vpu: 3.3 } },
    { id: 'pwm-dac', label: 'PWM to DC: 10 kHz, 25 %, 3.3 V through 10 kΩ / 1 µF (Waveform graph)', state: { solveFor: 't', target: 'threshold', r: 10e3, c: 1e-6, cUnit: 'µF', v0: 0, vInf: 3.3, vth: 0.825, wave: 'square', freq: 10e3, freqUnit: 'kHz', duty: 25, wfStart: 'steady' } },
    { id: 'sine-lp', label: 'Sine through the RC low-pass at its corner (Waveform graph)', state: { solveFor: 't', target: 'threshold', r: 10e3, c: 100e-9, v0: 0, vInf: 5, vth: 2.5, wave: 'sine', freq: 159.155, wfStart: 'startup' } },
  ],
};
