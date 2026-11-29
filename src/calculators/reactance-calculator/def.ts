/** Reactance calculator — calculator definition (inputs, solve-for, report). DOM-free. */

import type { CalcDef, CalcReport, ErrorDetailItem, GraphSpec, ResultItem } from '@/core/calc/types';
import { InputError, errorReport, failReport } from '@/core/calc/types';
import { nearestE } from '@/core/eseries';
import type { FieldSpec } from '@/core/form/form';
import { si } from '@/core/units';
import { U_CAP, U_FREQ, U_IND } from '@/core/unitsets';
import { type Topology, cFor, f0Of, fFor, impedance, lFor, omega, xNet, xc, xl } from './model';

export const ID = 'rf/reactance-calculator';

export type SolveKey = 'xMag' | 'xNet' | 'l' | 'c' | 'f';

export interface ReactState {
  solveFor: SolveKey;
  topology: Topology;
  f: number;
  fUnit: string;
  l: number;
  lUnit: string;
  c: number;
  cUnit: string;
  /** series resistance (ESR of a single part, or the loop resistance of the series circuit) */
  rs: number;
  /** resistance across the parallel tank; null = none */
  rp: number | null;
  /** |X| of a single part: the result, or the target when solving for L, C or f */
  xMag: number;
  /** signed reactance of the L–C combination */
  xNet: number;
  eseries: 'E6' | 'E12' | 'E24' | 'E96' | 'none';
}

export const defaults = (): ReactState => ({
  solveFor: 'xMag',
  topology: 'L',
  f: 100e6,
  fUnit: 'MHz',
  l: 100e-9,
  lUnit: 'nH',
  c: 10e-12,
  cUnit: 'pF',
  rs: 0,
  rp: null,
  xMag: 2 * Math.PI * 100e6 * 100e-9,
  xNet: 2 * Math.PI * 100e6 * 100e-9,
  eseries: 'E12',
});

const single = (t: Topology) => t === 'L' || t === 'C';
const analysisOf = (t: Topology): SolveKey => (single(t) ? 'xMag' : 'xNet');
const U_L = { ...U_IND, H: 1, fH: 1e-15 };
const U_C = { ...U_CAP, F: 1, aF: 1e-18 };
const U_F = { ...U_FREQ, mHz: 1e-3 };
const X_MAX = 1e21;

const fields: FieldSpec[] = [
  {
    kind: 'section',
    title: 'Circuit',
    fields: [
      {
        kind: 'select', key: 'topology', label: 'Parts',
        options: [
          { value: 'L', label: 'Inductor' },
          { value: 'C', label: 'Capacitor' },
          { value: 'series', label: 'L and C in series' },
          { value: 'parallel', label: 'L and C in parallel' },
        ],
        // a reactance target means something else in another circuit: go back to analysing the parts
        apply: (v, _s, root) => (root.solveFor = analysisOf(v as Topology)),
        help: 'One part, or an L–C pair. For resonance, Q and bandwidth of a tuned circuit see the LC resonance page.',
      },
      { kind: 'number', key: 'f', symbol: 'f', label: 'Frequency', units: U_F, unitKey: 'fUnit', solvable: true, min: 1e-3, max: 1e12, limitNote: 'Reactance is defined for a sine at a frequency above 0 Hz; at DC an inductor is a short and a capacitor an open.' },
      { kind: 'number', key: 'l', symbol: 'L', label: 'Inductance', units: U_L, unitKey: 'lUnit', solvable: true, min: 1e-15, max: 1e3, limitNote: 'An inductance is positive; 1 fH to 1 kH covers bond wires to mains chokes.', visible: (s) => s.topology !== 'C' },
      { kind: 'number', key: 'c', symbol: 'C', label: 'Capacitance', units: U_C, unitKey: 'cUnit', solvable: true, min: 1e-18, max: 10, limitNote: 'A capacitance is positive; 1 aF to 10 F covers stray capacitance to supercapacitors.', visible: (s) => s.topology !== 'L' },
      { kind: 'number', key: 'rs', symbol: 'R_s', label: 'Series resistance', unit: 'Ω', min: 0, max: 1e9, limitNote: 'A loss resistance cannot be negative; 0 Ω is an ideal part.', visible: (s) => s.topology !== 'parallel', help: 'ESR of the part (or loop resistance of the series circuit). Adds to the impedance, not to the reactance. 0 = ideal.' },
      { kind: 'number', key: 'rp', symbol: 'R_p', label: 'Parallel resistance', unit: 'Ω', optional: true, zeroHint: 'none', min: 1e-3, max: 1e15, limitNote: 'A 0 Ω resistor across the parts would short them; leave the box blank for none.', visible: (s) => s.topology === 'parallel', help: 'Resistance across the L–C pair (load or loss). Blank = none.' },
    ],
  },
  {
    kind: 'section',
    title: 'Reactance',
    fields: [
      { kind: 'number', key: 'xMag', symbol: '|X|', label: 'Reactance', unit: 'Ω', solvable: true, min: 0, max: X_MAX, visible: (s) => single(s.topology), limitNote: 'The size of a reactance is 0 Ω or more.', help: 'X_L = 2πfL or X_C = 1/(2πfC), as a positive number. Target value when solving for the part or the frequency.' },
      { kind: 'number', key: 'xNet', symbol: 'X', label: 'Net reactance', unit: 'Ω', solvable: true, min: -X_MAX, max: X_MAX, visible: (s) => !single(s.topology), limitNote: 'The page covers reactances up to 10²¹ Ω either way.', help: 'Reactance of the L–C pair without the resistance: positive = inductive, negative = capacitive. Target value when solving for L, C or f.' },
      { kind: 'select', key: 'eseries', label: 'Standard values', options: [{ value: 'E6', label: 'E6' }, { value: 'E12', label: 'E12' }, { value: 'E24', label: 'E24' }, { value: 'E96', label: 'E96' }, { value: 'none', label: 'Off' }], help: 'Nearest preferred value (IEC 60063) for a solved L or C, and the reactance it gives.' },
    ],
  },
];

const NAME: Record<string, string> = { f: 'Frequency', l: 'Inductance', c: 'Capacitance', rs: 'Series resistance', rp: 'Parallel resistance', xMag: 'Reactance', xNet: 'Net reactance' };
const fx = (v: number) => (Number.isFinite(v) ? si(v, 'Ω', 4) : v > 0 ? '∞ Ω' : '−∞ Ω');
const PARTS: ErrorDetailItem[] = [
  'An inductor’s reactance grows with frequency and a capacitor’s falls; in series they subtract, in parallel their susceptances subtract.',
  { eq: 'X_L = 2π f L,  X_C = 1 / (2π f C)' },
];

function num(k: string, v: unknown): number {
  if (typeof v !== 'number' || !Number.isFinite(v)) throw new InputError(`${NAME[k]} is not a number.`, [`${NAME[k]} needs a finite number, such as 100n, 10p or 100M.`]);
  return v;
}

interface Solved {
  t: Topology;
  f: number;
  l: number;
  c: number;
}

/** The part values with the unknown solved; the error report when no positive value exists. */
function solve(s: ReactState): Solved | CalcReport {
  const t = s.topology;
  if (!['L', 'C', 'series', 'parallel'].includes(t)) throw new InputError(`Unknown circuit "${String(t)}".`, ['Choose an inductor, a capacitor, or L and C in series or in parallel.']);
  const sv = s.solveFor;
  if (sv === 'l' && t === 'C') throw new InputError('This circuit has no inductor to solve for.', ['Choose a circuit with an inductor, or solve for the capacitance or the frequency.']);
  if (sv === 'c' && t === 'L') throw new InputError('This circuit has no capacitor to solve for.', ['Choose a circuit with a capacitor, or solve for the inductance or the frequency.']);
  if ((sv === 'xMag' && !single(t)) || (sv === 'xNet' && single(t))) throw new InputError('This reactance is not shown for the chosen circuit.', ['Solve for the reactance shown in the Reactance section.']);
  let f = sv === 'f' ? NaN : num('f', s.f);
  let l = t === 'C' || sv === 'l' ? NaN : num('l', s.l);
  let c = t === 'L' || sv === 'c' ? NaN : num('c', s.c);
  for (const [k, v] of [['f', f], ['l', l], ['c', c]] as const) if (!Number.isNaN(v) && !(v > 0)) throw new InputError(`${NAME[k]} must be more than 0.`, [...PARTS, 'At 0 the formulas divide by zero: an inductor at DC is a short, a 0 F capacitor is an open.']);
  if (sv === 'xMag' || sv === 'xNet') return { t, f, l, c };
  const xt = single(t) ? num('xMag', s.xMag) * (t === 'C' ? -1 : 1) : num('xNet', s.xNet);
  if (single(t) && !(Math.abs(xt) > 0)) return failReport(ID, `Reactance must be more than 0 to solve for the ${sv === 'f' ? 'frequency' : NAME[sv].toLowerCase()}.`, [...PARTS, `A reactance of 0 Ω would need ${t === 'L' ? 'no inductance or a frequency of 0 Hz' : 'an infinite capacitance or frequency'}. Enter the reactance you want, such as 50 Ω.`], { solveFor: sv });
  const fail = (msg: string, fix: string) => failReport(ID, msg, [...PARTS, fix], { solveFor: sv });
  const DC_ONLY = 'At every frequency above 0 Hz the pair has a reactance: inductive below resonance, infinite at resonance and capacitive above. Enter a non-zero target.';
  if (t === 'parallel' && xt === 0) return fail('A parallel L–C pair has zero reactance only at DC (0 Hz).', DC_ONLY);
  // the other part alone gives the target to ~9 digits: the solved part is too small to matter (ill-conditioned)
  const swamped = (part: 'l' | 'c') => {
    const w = omega(f);
    if (part === 'l') return t === 'series' ? Math.abs(xt + 1 / (w * c)) <= 1e-9 * Math.abs(xt) : Math.abs(1 + xt * w * c) <= 1e-9;
    return t === 'series' ? Math.abs(w * l - xt) <= 1e-9 * Math.abs(xt) : Math.abs(1 - (w * l) / xt) <= 1e-9;
  };
  const tooSmall = (part: 'l' | 'c') => {
    const other = part === 'l' ? `capacitor alone (${fx(-xc(f, c))})` : `inductor alone (${fx(xl(f, l))})`;
    return fail(`At this frequency the ${other} already sets the reactance to nine digits, so the ${part === 'l' ? 'inductance' : 'capacitance'} cannot be found from it.`, `The ${part === 'l' ? 'inductor' : 'capacitor'} changes the reactance by less than a part in a billion here, so any value of it that small fits the target. Choose a frequency where both parts matter (near ${si(f0Of(part === 'l' ? s.l : l, part === 'c' ? s.c : c), 'Hz', 3)} for the present values), or enter the part directly.`);
  };
  if (sv === 'l') {
    const v = lFor(t, xt, f, c);
    if (v == null) {
      if (swamped('l')) return tooSmall('l');
      const xC = xc(f, c);
      return t === 'series'
        ? fail(`The capacitor alone gives ${fx(-xC)}: no inductance in series brings the reactance down to ${fx(xt)}.`, `A series inductor only adds positive reactance. To reach ${fx(xt)}, use a smaller capacitor (its reactance must be at least ${fx(Math.abs(xt))}) or aim for a reactance above ${fx(-xC)}.`)
        : fail(`An inductor in parallel with this capacitor cannot give ${fx(xt)}: a capacitive parallel pair is always above ${fx(xC)} (the capacitor alone).`, 'Above resonance a parallel L–C pair acts as a capacitor whose reactance is larger than the capacitor’s own. Aim for a larger negative reactance, a positive one, or change the capacitor.');
    }
    l = v;
  } else if (sv === 'c') {
    const v = cFor(t, xt, f, l);
    if (v == null) {
      if (swamped('c')) return tooSmall('c');
      const xL = xl(f, l);
      return t === 'series'
        ? fail(`The inductor alone gives ${fx(xL)}: no capacitor in series raises the reactance to ${fx(xt)}.`, `A series capacitor only subtracts reactance. To reach ${fx(xt)}, use a larger inductor (above ${si(xt / omega(f), 'H', 3)}) or aim below ${fx(xL)}.`)
        : fail(`A capacitor in parallel with this inductor cannot give ${fx(xt)}: an inductive parallel pair is always above ${fx(xL)} (the inductor alone).`, 'Below resonance a parallel L–C pair acts as an inductor whose reactance is larger than the inductor’s own. Aim for a larger positive reactance, a negative one, or change the inductor.');
    }
    c = v;
  } else {
    const v = fFor(t, xt, l, c);
    if (v == null) return fail('A parallel L–C pair has zero reactance only at DC (0 Hz).', DC_ONLY);
    f = v;
  }
  return { t, f, l, c };
}

export function compute(st: ReactState): CalcReport {
  try {
    return run(st);
  } catch (e) {
    return errorReport(ID, e);
  }
}

function run(st: ReactState): CalcReport {
  const sol = solve(st);
  if ('calc' in sol) return sol;
  const { t, f, l, c } = sol;
  const rs = t === 'parallel' ? 0 : num('rs', st.rs);
  const rp = t === 'parallel' && st.rp != null ? num('rp', st.rp) : null;
  if (rs < 0) throw new InputError('Series resistance cannot be negative.', ['A loss resistance absorbs power; a negative one would supply it. Enter 0 for an ideal part.']);
  if (rp != null && !(rp > 0)) throw new InputError('Parallel resistance must be more than 0.', ['A 0 Ω resistor across the pair would short it. Leave the box blank for none.']);
  const w = omega(f);
  const X = xNet(t, f, l, c);
  const z = impedance(t, f, l, c, rs, rp);
  const zMag = Math.hypot(z.re, z.im);
  const phase = (Math.atan2(z.im, z.re) * 180) / Math.PI;
  const hasL = t !== 'C';
  const hasC = t !== 'L';
  const sv = st.solveFor;
  const warnings: string[] = [];
  const notes: string[] = [];
  const report: CalcReport = { calc: ID, ok: true, solveFor: sv, results: [], graphs: [], tables: [], warnings, notes };
  const item = (key: string, label: string, value: number | null, unit: string, display: string, extra: Partial<ResultItem> = {}): ResultItem => ({ key, label, value, unit, display, ...extra });
  const res: ResultItem[] = [];
  const es = st.eseries;
  if (sv === 'l') res.push(item('l', 'Inductance', l, 'H', si(l, 'H', 5), { primary: true, symbol: 'L', solved: true, note: es !== 'none' ? `${es}: ${si(nearestE(l, es), 'H', 3)} → ${fx(xNet(t, f, nearestE(l, es), c))}` : undefined }));
  if (sv === 'c') res.push(item('c', 'Capacitance', c, 'F', si(c, 'F', 5), { primary: true, symbol: 'C', solved: true, note: es !== 'none' ? `${es}: ${si(nearestE(c, es), 'F', 3)} → ${fx(xNet(t, f, l, nearestE(c, es)))}` : undefined }));
  if (sv === 'f') res.push(item('f', 'Frequency', f, 'Hz', si(f, 'Hz', 6), { primary: true, symbol: 'f', solved: true }));
  if (single(t)) res.push(item('xMag', t === 'L' ? 'Inductive reactance' : 'Capacitive reactance', Math.abs(X), 'Ω', si(Math.abs(X), 'Ω', 5), { primary: true, symbol: t === 'L' ? 'X_L' : 'X_C', solved: sv === 'xMag', note: t === 'L' ? '2πfL' : '1/(2πfC)' }));
  else res.push(item('xNet', 'Net reactance', Number.isFinite(X) ? X : null, 'Ω', Number.isFinite(X) ? si(X, 'Ω', 5) : '∞ (parallel resonance)', { primary: true, symbol: 'X', solved: sv === 'xNet', note: !Number.isFinite(X) || X === 0 ? 'at resonance' : X > 0 ? 'inductive' : 'capacitive' }));
  res.push(item('zMag', 'Impedance magnitude', Number.isFinite(zMag) ? zMag : null, 'Ω', fx(zMag), { primary: true, symbol: '|Z|', note: `∠ ${phase.toFixed(2).replace('-', '−')}°` }));
  if (!single(t)) res.push(item('f0', 'Frequency where X_L = X_C', f0Of(l, c), 'Hz', si(f0Of(l, c), 'Hz', 5), { primary: true, symbol: 'f₀', note: `f/f₀ = ${+(f / f0Of(l, c)).toPrecision(4)}` }));
  if (hasL) res.push(item('xl', 'Reactance of L', xl(f, l), 'Ω', si(xl(f, l), 'Ω', 5), { group: 'Parts', symbol: 'X_L', note: '2πfL' }));
  if (hasC) res.push(item('xc', 'Reactance of C', xc(f, c), 'Ω', si(xc(f, c), 'Ω', 5), { group: 'Parts', symbol: 'X_C', note: '1/(2πfC)' }));
  res.push(item('omega', 'Angular frequency', w, 'rad/s', `${+w.toPrecision(5)} rad/s`, { group: 'Parts', symbol: 'ω' }));
  const zTxt = Number.isFinite(z.re) ? `${si(z.re, 'Ω', 4)} ${z.im >= 0 ? '+' : '−'} j${si(Math.abs(z.im), 'Ω', 4)}` : '∞ (open)';
  const yMag = zMag > 0 && Number.isFinite(zMag) ? 1 / zMag : zMag === 0 ? Infinity : 0;
  const g = Number.isFinite(zMag) && zMag > 0 ? z.re / (zMag * zMag) : 0;
  const b = Number.isFinite(zMag) && zMag > 0 ? -z.im / (zMag * zMag) : 0;
  res.push(
    item('z', 'Impedance', null, 'Ω', zTxt, { group: 'Impedance', symbol: 'Z' }),
    item('phase', 'Phase of Z', phase, '°', `${phase.toFixed(3).replace('-', '−')}°`, { group: 'Impedance', symbol: '∠Z' }),
    item('y', 'Admittance', Number.isFinite(yMag) ? yMag : null, 'S', zMag === 0 ? '∞ (short)' : `${si(g, 'S', 4)} ${b >= 0 ? '+' : '−'} j${si(Math.abs(b), 'S', 4)}`, { group: 'Impedance', symbol: 'Y' }),
  );
  if (t !== 'parallel' && rs > 0) res.push(item('q', 'Q (|X| / R)', Math.abs(X) / rs, '', (Math.abs(X) / rs).toPrecision(4), { group: 'Impedance', symbol: 'Q' }));
  if (t === 'parallel' && rp != null) res.push(item('q', 'Q (R / |X|)', Number.isFinite(X) ? rp / Math.abs(X) : 0, '', Number.isFinite(X) ? (rp / Math.abs(X)).toPrecision(4) : '0 (X infinite)', { group: 'Impedance', symbol: 'Q', note: 'R_p over the pair’s reactance' }));
  if (!single(t) && Number.isFinite(X) && X !== 0) {
    res.push(X > 0
      ? item('leq', 'Acts as an inductor of', X / w, 'H', si(X / w, 'H', 4), { group: 'Equivalent at f', symbol: 'L_eq' })
      : item('ceq', 'Acts as a capacitor of', -1 / (w * X), 'F', si(-1 / (w * X), 'F', 4), { group: 'Equivalent at f', symbol: 'C_eq' }));
  }
  report.results = res;
  report.summary = `${t === 'L' ? `L ${si(l, 'H', 4)}` : t === 'C' ? `C ${si(c, 'F', 4)}` : `L ${si(l, 'H', 3)} ${t === 'series' ? '+' : '‖'} C ${si(c, 'F', 3)}`} at ${si(f, 'Hz', 5)} → X ${Number.isFinite(X) ? si(X, 'Ω', 4) : '∞'}`;
  if (hasL && l < 0.5e-9 && f > 1e8) notes.push('Below about 0.5 nH a pad, via or a few millimetres of trace have as much inductance as the part itself.');
  if (hasC && c < 0.5e-12) notes.push('Below about 0.5 pF the pads and the board add comparable stray capacitance.');
  if (hasL && t !== 'parallel' && sv !== 'f' && f > 1e8) notes.push('Real inductors self-resonate: check that f is well below the part’s self-resonant frequency (SRF) on its data sheet.');
  if (!single(t) && (sv === 'l' || sv === 'c')) {
    // d ln X / d ln(part): how strongly the target fixes the solved part
    const u = w * w * l * c;
    const sens = t === 'series' ? (sv === 'l' ? w * l : 1 / (w * c)) / Math.abs(X) : sv === 'l' ? 1 / Math.abs(1 - u) : Math.abs(u / (1 - u));
    if (sens < 1e-3) warnings.push(`The ${sv === 'l' ? 'inductor' : 'capacitor'} sets only ${+(sens * 100).toPrecision(2)} % of the reactance here: a 1 % change in the target moves it by about ${+(1 / sens).toPrecision(2)} %. The other part dominates; check the target or the frequency.`);
  }
  if (!single(t)) {
    const r = f / f0Of(l, c);
    if (Math.abs(r - 1) < 0.02) warnings.push(`f is within 2 % of the frequency where X_L = X_C (${si(f0Of(l, c), 'Hz', 4)}): the net reactance changes very fast here and part tolerances decide its sign. See the LC resonance page for Q and bandwidth.`);
  }
  report.details = { f, l, c, x: X, z, f0: !single(t) ? f0Of(l, c) : null };
  report.graphs = [xGraph(t, f, l, c, rs, rp), phaseGraph(t, f, l, c, rs, rp)];
  return report;
}

function logspace(a: number, b: number, n: number): number[] {
  return Array.from({ length: n }, (_, k) => a * (b / a) ** (k / (n - 1)));
}
function span(t: Topology, f: number, l: number, c: number): number[] {
  let lo = f / 100;
  let hi = f * 100;
  if (!single(t)) {
    const f0 = f0Of(l, c);
    lo = Math.min(lo, f0 / 10);
    hi = Math.max(hi, f0 * 10);
  }
  return logspace(Math.max(lo, 1e-4), Math.min(hi, 1e13), 401);
}

function xGraph(t: Topology, f: number, l: number, c: number, rs: number, rp: number | null): GraphSpec {
  const fs = span(t, f, l, c);
  const series: GraphSpec['series'] = [];
  if (t !== 'C') series.push({ label: 'Inductor 2πfL', x: fs, y: fs.map((x) => xl(x, l)), axis: 'x', color: '#1f4e5f', width: single(t) ? 2.2 : 1.4, dash: single(t) ? undefined : [5, 4] });
  if (t !== 'L') series.push({ label: 'Capacitor 1/(2πfC)', x: fs, y: fs.map((x) => xc(x, c)), axis: 'x', color: '#c47b17', width: single(t) ? 2.2 : 1.4, dash: single(t) ? undefined : [5, 4] });
  if (!single(t)) series.push({ label: `|X| of the ${t} pair`, x: fs, y: fs.map((x) => Math.max(Math.min(Math.abs(xNet(t, x, l, c)), 1e25), 1e-25)), axis: 'x', color: '#6b5b95', width: 2.2 });
  const hasR = t === 'parallel' ? rp != null : rs > 0;
  if (hasR) series.push({ label: '|Z| with R', x: fs, y: fs.map((x) => { const z = impedance(t, x, l, c, rs, rp); return Math.max(Math.min(Math.hypot(z.re, z.im), 1e25), 1e-25); }), axis: 'x', color: '#2f7d4f', width: 1.6 });
  const X = Math.abs(xNet(t, f, l, c));
  return {
    id: 'x',
    title: 'Reactance vs frequency',
    x: { label: 'Frequency', unit: 'Hz', log: true },
    y: [{ id: 'x', label: 'Reactance', unit: 'Ω', log: true }],
    series,
    vlines: [{ value: f, label: `f ${si(f, 'Hz', 4)}`, color: '#4f8a8b' }, ...(!single(t) ? [{ value: f0Of(l, c), label: `f₀ ${si(f0Of(l, c), 'Hz', 3)}`, color: '#9a8f7a', dash: [3, 3] }] : [])],
    markers: Number.isFinite(X) && X > 0 ? [{ x: f, y: X, axis: 'x', color: '#8b1e1e' }] : [],
  };
}

function phaseGraph(t: Topology, f: number, l: number, c: number, rs: number, rp: number | null): GraphSpec {
  const fs = span(t, f, l, c);
  const ph = (x: number) => { const z = impedance(t, x, l, c, rs, rp); return (Math.atan2(z.im, Number.isFinite(z.re) ? z.re : 0) * 180) / Math.PI; };
  return {
    id: 'phase',
    title: 'Phase of the impedance',
    x: { label: 'Frequency', unit: 'Hz', log: true },
    y: [{ id: 'p', label: 'Phase of Z', unit: '°', min: -90, max: 90 }],
    series: [{ label: '∠Z', x: fs, y: fs.map(ph), axis: 'p', color: '#1f4e5f', width: 2 }],
    vlines: [{ value: f, label: `f ${si(f, 'Hz', 4)}`, color: '#4f8a8b' }],
    markers: [{ x: f, y: ph(f), axis: 'p', color: '#8b1e1e' }],
  };
}

/** The reactance can be ±∞ (a parallel pair at resonance), which the core does not write back: write it here. */
function sync(s: ReactState): void {
  // the unknown must be a visible field of this circuit (an API call or a stale state may name another one)
  const t = s.topology;
  if ((s.solveFor === 'xMag' && !single(t)) || (s.solveFor === 'xNet' && single(t)) || (s.solveFor === 'l' && t === 'C') || (s.solveFor === 'c' && t === 'L')) s.solveFor = analysisOf(t);
  if (s.solveFor !== 'xMag' && s.solveFor !== 'xNet') return;
  if (!(s.f > 0) || (s.topology !== 'C' && !(s.l > 0)) || (s.topology !== 'L' && !(s.c > 0))) return;
  const x = xNet(s.topology, s.f, s.l, s.c);
  if (s.solveFor === 'xMag') s.xMag = Math.abs(x);
  else s.xNet = x;
}

export const def: CalcDef<ReactState> = {
  id: ID,
  version: '0.1.0',
  method: 'X_L = 2πfL, X_C = 1/(2πfC); series Z = R + j(X_L − X_C), parallel Y = 1/R + j(1/X_C − 1/X_L) (Hayt, Kemmerly & Durbin, Engineering Circuit Analysis, ch. 10); L, C or f for a target reactance by exact algebraic inversion.',
  fields,
  defaults,
  load: (raw) => {
    const d = defaults();
    if (!raw || typeof raw !== 'object') return d;
    const s = { ...d, ...(raw as object) } as ReactState;
    if (!['L', 'C', 'series', 'parallel'].includes(s.topology)) s.topology = 'L';
    if (!['xMag', 'xNet', 'l', 'c', 'f'].includes(s.solveFor)) s.solveFor = analysisOf(s.topology);
    if ((s.solveFor === 'xMag' && !single(s.topology)) || (s.solveFor === 'xNet' && single(s.topology)) || (s.solveFor === 'l' && s.topology === 'C') || (s.solveFor === 'c' && s.topology === 'L')) s.solveFor = analysisOf(s.topology);
    for (const k of ['f', 'l', 'c', 'rs'] as const) if (typeof s[k] !== 'number' || !Number.isFinite(s[k])) s[k] = d[k];
    for (const k of ['xMag', 'xNet'] as const) if (typeof s[k] !== 'number' || (s.solveFor !== k && !Number.isFinite(s[k]))) s[k] = d[k];
    if (s.rp != null && (typeof s.rp !== 'number' || !Number.isFinite(s.rp))) s.rp = null;
    if (!['E6', 'E12', 'E24', 'E96', 'none'].includes(s.eseries)) s.eseries = 'E12';
    return s;
  },
  solve: {
    options: [
      { key: 'xMag', label: 'Reactance of the part' },
      { key: 'xNet', label: 'Net reactance of the pair' },
      { key: 'l', label: 'Inductance' },
      { key: 'c', label: 'Capacitance' },
      { key: 'f', label: 'Frequency' },
    ],
    default: 'xMag',
    analysis: (s) => analysisOf(s.topology),
  },
  sync,
  compute,
  examples: [
    { id: 'default', label: '100 nH at 100 MHz: X_L = 62.8 Ω', state: defaults() },
    { id: 'cap-50', label: 'Coupling capacitor for 5 Ω at 2.4 GHz', state: { topology: 'C', solveFor: 'c', f: 2.4e9, fUnit: 'GHz', xMag: 5, cUnit: 'pF', rs: 0, eseries: 'E12' } },
    { id: 'choke', label: 'RF choke: L for 1 kΩ at 10 MHz', state: { topology: 'L', solveFor: 'l', f: 10e6, fUnit: 'MHz', xMag: 1000, lUnit: 'µH', rs: 0, eseries: 'E12' } },
    { id: 'decap', label: '100 nF decoupling cap with 1 nH ESL at 30 MHz', state: { topology: 'series', solveFor: 'xNet', f: 30e6, fUnit: 'MHz', l: 1e-9, lUnit: 'nH', c: 100e-9, cUnit: 'nF', rs: 0.02 } },
    { id: 'trap', label: 'Parallel trap 1 µH ‖ 100 pF at 14 MHz', state: { topology: 'parallel', solveFor: 'xNet', f: 14e6, fUnit: 'MHz', l: 1e-6, lUnit: 'µH', c: 100e-12, cUnit: 'pF', rp: 10e3 } },
    { id: 'mains', label: '10 µF at 50 Hz: X_C = 318 Ω', state: { topology: 'C', solveFor: 'xMag', f: 50, fUnit: 'Hz', c: 10e-6, cUnit: 'µF', rs: 0 } },
  ],
};
