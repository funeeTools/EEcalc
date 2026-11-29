/** Rise time ↔ bandwidth — calculator definition (inputs, solve-for, report). DOM-free. */

import type { CalcDef, CalcReport, ErrorDetailItem, GraphSpec, ResultItem, TableSpec } from '@/core/calc/types';
import { InputError, failReport } from '@/core/calc/types';
import type { FieldSpec } from '@/core/form/form';
import { si } from '@/core/units';
import { U_FREQ } from '@/core/unitsets';
import { K_GAUSS, K_SINGLE, erf as erfLike, kOf, rss, singleMarks, stepGauss, stepSingle, type Response } from './model';

export const ID = 'signal/rise-time-bandwidth';

export type Unknown = 'bw' | 'tr' | 'tSig' | 'bwScope';

export interface RtState {
  solveFor: Unknown;
  edge: Response;
  kEdge: number;
  tr: number;
  trUnit: string;
  bw: number;
  bwUnit: string;
  scope: Response;
  kScope: number;
  bwScope: number;
  bwScopeUnit: string;
  bwProbe: number | null;
  bwProbeUnit: string;
  tOther: number | null;
  tOtherUnit: string;
  tMeas: number;
  tMeasUnit: string;
  /** measurement error in % (t_meas / t_r − 1) */
  err: number;
}

const U_TIME: Record<string, number> = { ns: 1e-9, ps: 1e-12, fs: 1e-15, 'µs': 1e-6, ms: 1e-3, s: 1 };
const U_F: Record<string, number> = { ...U_FREQ, THz: 1e12, mHz: 1e-3 };

/** A 1 ns logic edge seen through a 1 GHz scope with a 1.5 GHz active probe. */
export const defaults = (): RtState => ({
  solveFor: 'bw',
  edge: 'single',
  kEdge: 0.35,
  tr: 1e-9,
  trUnit: 'ns',
  bw: K_SINGLE / 1e-9,
  bwUnit: 'MHz',
  scope: 'gauss',
  kScope: 0.35,
  bwScope: 1e9,
  bwScopeUnit: 'GHz',
  bwProbe: 1.5e9,
  bwProbeUnit: 'GHz',
  tOther: null,
  tOtherUnit: 'ps',
  tMeas: 1.2e-9,
  tMeasUnit: 'ns',
  err: 20,
});

const RESP_EDGE = [
  { value: 'single', label: 'Single pole (RC): 0.350' },
  { value: 'gauss', label: 'Gaussian: 0.340' },
  { value: 'custom', label: 'Custom K' },
];
const RESP_SCOPE = [
  { value: 'gauss', label: 'Gaussian roll-off: 0.340' },
  { value: 'flat40', label: 'Flat (brick-wall): 0.40' },
  { value: 'flat45', label: 'Very flat: 0.45' },
  { value: 'single', label: 'Single pole: 0.350' },
  { value: 'custom', label: 'Custom K' },
];

const notIn = (...keys: Unknown[]) => (_s: any, root: any) => !keys.includes(root.solveFor);
const isIn = (...keys: Unknown[]) => (_s: any, root: any) => keys.includes(root.solveFor);

const fields: FieldSpec[] = [
  {
    kind: 'section',
    title: 'Edge',
    fields: [
      { kind: 'select', key: 'edge', label: 'Response (t_r·BW)', options: RESP_EDGE, help: 'The shape of the system that makes the edge. One pole (an RC, a simple amplifier): t_r·BW = ln 9/2π = 0.350. A Gaussian response (many cascaded stages): 0.340. Custom: any product you know from a datasheet.' },
      { kind: 'number', key: 'kEdge', symbol: 'K', label: 'Rise-time constant', min: 0.2, max: 0.6, visible: (s) => s.edge === 'custom', help: 'Rise time × bandwidth product. 0.35 for one pole, 0.34 Gaussian, up to 0.45 for very flat (sharp roll-off) responses.' },
      {
        kind: 'number', key: 'tr', symbol: 't_r', label: 'Rise time (10–90 %)', units: U_TIME, unitKey: 'trUnit', min: 1e-16, max: 10, solvable: true,
        solvedWhen: isIn('tr', 'tSig'),
        onSolve: (_s, root) => (root.solveFor = 'tr'),
        onUnsolve: (_s, root) => (root.solveFor = 'bw'),
        limitNote: 'A rise time is a duration, so it must be more than 0.',
        help: 'The true 10–90 % rise time of the edge (or of the system’s step response). When the measured rise time is the input, this is the de-embedded value.',
      },
      {
        kind: 'number', key: 'bw', symbol: 'BW', label: 'Bandwidth (−3 dB)', units: U_F, unitKey: 'bwUnit', min: 1e-3, max: 1e16, solvable: true,
        solvedWhen: notIn('tr'),
        onSolve: (_s, root) => (root.solveFor = 'bw'),
        onUnsolve: (_s, root) => (root.solveFor = 'tr'),
        limitNote: 'A bandwidth must be more than 0.',
        help: 'The −3 dB bandwidth that goes with the rise time for the chosen response: BW = K / t_r.',
      },
    ],
  },
  {
    kind: 'section',
    title: 'Scope and probe',
    fields: [
      { kind: 'select', key: 'scope', label: 'Scope response', options: RESP_SCOPE, help: 'Scopes below about 1 GHz roll off gently (Gaussian, t_r ≈ 0.35/BW). Faster scopes use a flat, sharp roll-off: t_r ≈ 0.40–0.45/BW. The datasheet usually states the rise time; then use Custom K = t_r × BW.' },
      { kind: 'number', key: 'kScope', symbol: 'K_s', label: 'Scope constant', min: 0.2, max: 0.6, visible: (s) => s.scope === 'custom', help: 'The scope’s rise time × bandwidth from its datasheet.' },
      {
        kind: 'number', key: 'bwScope', symbol: 'BW_s', label: 'Scope bandwidth', units: U_F, unitKey: 'bwScopeUnit', min: 1e-3, max: 1e16, solvable: true,
        onUnsolve: (_s, root) => (root.solveFor = 'bw'),
        limitNote: 'A bandwidth must be more than 0.',
        help: 'The scope’s −3 dB bandwidth. When solved: the smallest bandwidth that keeps the measurement error within the allowed error ε.',
      },
      { kind: 'number', key: 'bwProbe', symbol: 'BW_p', label: 'Probe bandwidth', units: U_F, unitKey: 'bwProbeUnit', min: 1e-3, max: 1e16, optional: true, zeroHint: 'none', limitNote: 'A bandwidth must be more than 0. Leave the box blank for no probe (a direct 50 Ω connection).', help: 'Optional. Its rise time 0.35/BW_p adds root-sum-square. Leave blank for a direct coaxial connection.' },
      { kind: 'number', key: 'tOther', symbol: 't_x', label: 'Other rise time', units: U_TIME, unitKey: 'tOtherUnit', min: 1e-16, max: 10, optional: true, zeroHint: 'none', limitNote: 'A rise time must be more than 0. Leave the box blank to leave it out.', help: 'Optional: any other stage in the path (cable, fixture, amplifier), as a 10–90 % rise time.' },
    ],
  },
  {
    kind: 'section',
    title: 'Measurement',
    fields: [
      {
        kind: 'number', key: 'tMeas', symbol: 't_meas', label: 'Measured rise time', units: U_TIME, unitKey: 'tMeasUnit', min: 1e-16, max: 1e3, solvable: true,
        solvedWhen: notIn('tSig'),
        onSolve: (_s, root) => (root.solveFor = 'bw'),
        onUnsolve: (_s, root) => (root.solveFor = 'tSig'),
        limitNote: 'A rise time is a duration, so it must be more than 0.',
        help: 'What the scope shows: √(t_r² + t_p² + t_s² + t_x²). Click ◎ to type a measured value instead and find the true rise time.',
      },
      {
        // min 0: an analysed error can be tiny (1 µs edge on a 1 GHz scope: 8.5e-6 %), §5a output ranges
        kind: 'number', key: 'err', symbol: 'ε', label: 'Measurement error', suffix: '%', min: 0, max: 1e12, solvable: true,
        solvedWhen: notIn('bwScope'),
        onSolve: (_s, root) => (root.solveFor = 'bw'),
        onUnsolve: (_s, root) => (root.solveFor = 'bwScope'),
        limitNote: 'The measuring system always adds some rise time, so the error is always more than 0.',
        help: 'How much longer the measured rise time is than the true one: t_meas / t_r − 1. Click ◎ to type an allowed error and find the scope bandwidth it needs.',
      },
    ],
  },
];

const T_EQ = { eq: 't_meas = √(t_r² + t_p² + t_s² + t_x²)' };

export function compute(st: RtState): CalcReport {
  const s: RtState = { ...st };
  const LABEL: Record<string, string> = { tr: 'Rise time', bw: 'Bandwidth', bwScope: 'Scope bandwidth', tMeas: 'Measured rise time', err: 'Measurement error', kEdge: 'Rise-time constant', kScope: 'Scope constant' };
  for (const k of ['tr', 'bw', 'bwScope', 'tMeas', 'err', 'kEdge', 'kScope'] as const) {
    if (typeof s[k] !== 'number' || !Number.isFinite(s[k])) throw new InputError(`${LABEL[k]} is not a number.`, [`${LABEL[k]} needs a finite number, such as 1n, 350M or 5.`, 'Engineering suffixes are accepted: 1n is 1 ns, 350M is 350 MHz.']);
  }
  const need = (ok: boolean, key: string, what: string) => {
    if (!ok) throw new InputError(`${LABEL[key]} must be more than 0.`, [what, 'Enter a positive value, such as 1n for 1 ns or 350M for 350 MHz.']);
  };
  const kE = kOf(s.edge, s.kEdge);
  const kS = kOf(s.scope, s.kScope);
  if (s.edge === 'custom') need(s.kEdge > 0, 'kEdge', 'The rise time × bandwidth product of a real system lies between about 0.3 and 0.5.');
  if (s.scope === 'custom') need(s.kScope > 0, 'kScope', 'The rise time × bandwidth product of a real scope lies between about 0.3 and 0.5.');
  if (s.solveFor !== 'tr' && s.solveFor !== 'tSig') need(s.tr > 0, 'tr', 'A rise time is a duration, so it must be more than 0.');
  if (s.solveFor === 'tr') need(s.bw > 0, 'bw', 'A bandwidth must be more than 0.');
  if (s.solveFor !== 'bwScope') need(s.bwScope > 0, 'bwScope', 'A bandwidth must be more than 0.');
  if (s.solveFor === 'tSig') need(s.tMeas > 0, 'tMeas', 'A rise time is a duration, so it must be more than 0.');
  if (s.solveFor === 'bwScope') need(s.err > 0, 'err', 'The measuring system always adds some rise time, so the measured edge is always slower than the true one.');
  if (s.bwProbe != null && !(s.bwProbe > 0)) throw new InputError('Probe bandwidth must be more than 0.', ['A probe’s bandwidth is a positive frequency; its rise time 0.35/BW_p adds to the measurement.', 'Leave the box blank for no probe (a direct 50 Ω connection).']);
  if (s.tOther != null && !(s.tOther > 0)) throw new InputError('Other rise time must be more than 0.', ['A rise time is a duration, so it must be more than 0.', 'Leave the box blank to leave it out.']);

  const tP = s.bwProbe != null ? K_SINGLE / s.bwProbe : 0;
  const tX = s.tOther ?? 0;
  const fail = (msg: string, detail: ErrorDetailItem[]) => failReport(ID, msg, detail, { solveFor: s.solveFor });
  const warnings: string[] = [];
  const notes: string[] = [];

  let tS = s.solveFor === 'bwScope' ? 0 : kS / s.bwScope;
  if (s.solveFor === 'tr') s.tr = kE / s.bw;
  if (s.solveFor === 'tSig') {
    const sys = rss(tP, tS, tX);
    const d2 = s.tMeas * s.tMeas - sys * sys;
    // A true rise time below ~1e-7 of the system’s is lost in double-precision rounding of t_meas² − t_sys², so
    // ◎ on t_meas from such an analysed state lands here (harness round-trip flags): the reading carries no information.
    if (!(d2 > 1e-14 * s.tMeas * s.tMeas))
      return fail(`The measured rise time (${si(s.tMeas, 's', 4)}) is not measurably longer than the measuring system’s own rise time (${si(sys, 's', 4)}).`, [
        'The scope, probe and any other stage slow every edge down. Their rise times add root-sum-square to the true rise time of the signal:',
        T_EQ,
        `A system with ${si(sys, 's', 3)} of its own can never show an edge faster than that, so a reading of ${si(s.tMeas, 's', 3)} cannot come from a real signal through it. The edge is too fast to measure with this set-up, or a value is mistyped.`,
        'To fix it, check the measured value and the scope and probe bandwidths, or use a faster scope and probe.',
      ]);
    s.tr = Math.sqrt(d2);
    if (s.tr < sys) warnings.push(`The true rise time is shorter than the measuring system’s own (${si(sys, 's', 3)}), so it comes from a small difference of squares: a 5 % error in the scope or probe rise time shifts it by about ${(((sys / s.tr) ** 2) * 5).toFixed(0)} %. Measure with a faster scope.`);
  }
  if (s.solveFor === 'bwScope') {
    const target = s.tr * (1 + s.err / 100);
    const rest = rss(s.tr, tP, tX);
    const d2 = target * target - rest * rest;
    if (!(d2 > 1e-14 * target * target)) {
      const used = (rss(s.tr, tP, tX) / s.tr - 1) * 100;
      const pc = (v: number) => (v < 1e4 ? `${+v.toPrecision(3)} %` : 'more than 10 000 %');
      return fail(`The probe${tX > 0 ? ' and the other stage' : ''} alone already add${tX > 0 ? '' : 's'} ${pc(used)} to the rise time, more than the allowed error (${pc(s.err)}).`, [
        'Every stage in the path slows the edge. Their rise times add root-sum-square, so the scope can only use what the probe and other stages leave of the error budget:',
        T_EQ,
        `With t_r = ${si(s.tr, 's', 3)}, the allowed error leaves a total of ${si(target, 's', 4)}, but the probe${tX > 0 ? ' and other stage' : ''} already reach ${si(rest, 's', 4)} even with an infinitely fast scope.`,
        'To fix it, allow a larger error, or use a faster probe (or a direct 50 Ω connection).',
      ]);
    }
    tS = Math.sqrt(d2);
    s.bwScope = kS / tS;
  }
  s.bw = kE / s.tr;
  if (s.solveFor !== 'tSig') s.tMeas = rss(s.tr, tP, tS, tX);
  if (s.solveFor !== 'bwScope') s.err = (s.tMeas / s.tr - 1) * 100;
  const tSys = rss(tP, tS, tX);
  const fKnee = 0.5 / s.tr;
  const ratio = s.bwScope / s.bw;

  // ── warnings at the model's limits
  if ((s.scope === 'flat40' || s.scope === 'flat45') && tS > s.tr / 2)
    warnings.push('A flat-response scope with a rise time near the signal’s rings and overshoots on the edge, and root-sum-square is then only a rough guide. Use a scope at least 3× faster than the edge.');
  if (s.err > 20 && s.solveFor !== 'bwScope') {
    const b3 = rssBw(s, 3, kS, tP, tX);
    warnings.push(`The measurement is ${s.err.toFixed(0)} % slow: the measuring system dominates what you see. ${Number.isFinite(b3) ? `Use a scope with about ${si(b3, 'Hz', 3)} or more for a 3 % error.` : 'The probe or other stage alone exceed a 3 % error: use a faster probe as well as a faster scope.'}`);
  }
  if (s.edge !== 'gauss' || (s.scope !== 'gauss' && s.scope !== 'custom')) notes.push('Root-sum-square of rise times is exact only for Gaussian responses; with single-pole or flat stages it is a good approximation (within a few %) when one stage dominates or all are similar.');
  notes.push('Rise times are 10–90 %. A probe’s rise time is taken as 0.35 / BW_p.');

  const item = (key: string, label: string, value: number | string | null, unit: string, display: string, extra: Partial<ResultItem> = {}): ResultItem => ({ key, label, value, unit, display, ...extra });
  const pct = (v: number) => `${v < 10 ? v.toPrecision(3) : v.toFixed(1)} %`;
  const results: ResultItem[] = [];
  const cards: Record<string, ResultItem> = {
    tr: item('tr', s.solveFor === 'tSig' ? 'True rise time' : 'Rise time', s.tr, 's', si(s.tr, 's', 4), { symbol: 't_r', note: '10–90 %' }),
    bw: item('bw', 'Bandwidth', s.bw, 'Hz', si(s.bw, 'Hz', 4), { symbol: 'BW', note: `K = ${kE.toFixed(3)}` }),
    bwScope: item('bwScope', 'Scope bandwidth needed', s.bwScope, 'Hz', si(s.bwScope, 'Hz', 4), { symbol: 'BW_s', note: `for ${+s.err.toPrecision(4)} % error` }),
    fKnee: item('fKnee', 'Knee frequency', fKnee, 'Hz', si(fKnee, 'Hz', 4), { symbol: 'f_knee', note: '0.5 / t_r' }),
    tMeas: item('tMeas', 'Measured rise time', s.tMeas, 's', si(s.tMeas, 's', 4), { symbol: 't_meas' }),
    err: item('err', 'Measurement error', s.err, '%', pct(s.err), { symbol: 'ε', tone: s.err > 10 ? 'warn' : '' }),
  };
  const PRIMARY: Record<Unknown, string[]> = {
    bw: ['bw', 'fKnee', 'tMeas', 'err'],
    tr: ['tr', 'fKnee', 'tMeas', 'err'],
    tSig: ['tr', 'bw', 'err', 'fKnee'],
    bwScope: ['bwScope', 'bw', 'fKnee', 'tMeas'],
  };
  const order = PRIMARY[s.solveFor];
  for (const k of order) results.push({ ...cards[k], primary: true });
  for (const k of ['tr', 'bw', 'tMeas', 'err', 'fKnee']) if (!order.includes(k)) results.push({ ...cards[k], group: k === 'tMeas' || k === 'err' ? 'Measurement' : 'Edge' });
  // every computed field is written back (solved) so its input box shows it in green
  const solvedSet = new Set<string>([...(s.solveFor === 'tr' || s.solveFor === 'tSig' ? ['tr'] : []), ...(s.solveFor === 'tr' ? [] : ['bw']), ...(s.solveFor === 'bwScope' ? ['bwScope'] : []), ...(s.solveFor === 'tSig' ? [] : ['tMeas']), ...(s.solveFor === 'bwScope' ? [] : ['err'])]);
  for (const r of results) if (solvedSet.has(r.key)) r.solved = true;
  const gs = 'Measuring system';
  results.push(
    item('tScope', 'Scope rise time', tS, 's', si(tS, 's', 4), { symbol: 't_s', group: gs, note: `${kS.toFixed(3)} / BW_s` }),
    item('tProbe', 'Probe rise time', tP, 's', tP > 0 ? si(tP, 's', 4) : '— (none)', { symbol: 't_p', group: gs }),
    item('tSys', 'System rise time (RSS)', tSys, 's', si(tSys, 's', 4), { symbol: 't_sys', group: gs }),
    item('bwSys', 'System bandwidth', K_GAUSS / tSys, 'Hz', si(K_GAUSS / tSys, 'Hz', 4), { symbol: 'BW_sys', group: gs, note: 'Gaussian equivalent' }),
    item('ratio', 'Scope BW / edge BW', ratio, '', `${ratio.toPrecision(3)} ×`, { group: gs }),
    item('bwSingle', 'BW if single pole', K_SINGLE / s.tr, 'Hz', si(K_SINGLE / s.tr, 'Hz', 4), { group: 'Edge' }),
    item('bwGauss', 'BW if Gaussian', K_GAUSS / s.tr, 'Hz', si(K_GAUSS / s.tr, 'Hz', 4), { group: 'Edge' }),
  );

  const report: CalcReport = { calc: ID, ok: true, solveFor: s.solveFor, results, graphs: graphs(s, kE, tS, tP, tX), tables: [errTable(s, kS, tP, tX)], warnings, notes };
  report.summary = `t_r ${si(s.tr, 's', 4)} ↔ BW ${si(s.bw, 'Hz', 4)} · knee ${si(fKnee, 'Hz', 3)} · measured ${si(s.tMeas, 's', 4)} (+${pct(s.err)})`;
  report.details = { kEdge: kE, kScope: kS, tScope: tS, tProbe: tP, tOther: tX, tSys };
  return report;
}

/** Scope bandwidth for an allowed error (%), given the rest of the chain; Infinity when the rest already exceeds it */
function rssBw(s: RtState, errPct: number, kS: number, tP: number, tX: number): number {
  const target = s.tr * (1 + errPct / 100);
  const d2 = target ** 2 - s.tr ** 2 - tP ** 2 - tX ** 2;
  return d2 > 0 ? kS / Math.sqrt(d2) : Infinity;
}

function errTable(s: RtState, kS: number, tP: number, tX: number): TableSpec {
  const errs = [1, 2, 3, 5, 10, 20];
  const rows = errs.map((e) => {
    const b = rssBw(s, e, kS, tP, tX);
    return { err: e, bw: Number.isFinite(b) ? b : null, ratio: Number.isFinite(b) ? b / s.bw : null };
  });
  return {
    id: 'scope-bw',
    title: 'Scope bandwidth for an allowed error',
    columns: [
      { key: 'err', label: 'Error', unit: '%' },
      { key: 'bw', label: 'Scope BW needed', unit: 'Hz' },
      { key: 'ratio', label: '× edge BW' },
    ],
    rows,
    display: rows.map((r) => ({ err: `${r.err} %`, bw: r.bw == null ? 'not possible (probe too slow)' : si(r.bw, 'Hz', 3), ratio: r.ratio == null ? '—' : r.ratio.toFixed(2) })),
    note: `For t_r = ${si(s.tr, 's', 3)} with the probe and other stage as entered and K_s = ${kS.toFixed(3)}.`,
  };
}

function graphs(s: RtState, kE: number, tS: number, tP: number, tX: number): GraphSpec[] {
  const bw = s.bw;
  // both responses for the same −3 dB bandwidth; 50 % points aligned at t = 0
  const m = singleMarks(bw);
  const tr1 = m.t90 - m.t10;
  const t0 = -1.6 * tr1;
  const t1 = 2.6 * tr1;
  const n = 241;
  const xs = Array.from({ length: n }, (_, i) => t0 + ((t1 - t0) * i) / (n - 1));
  const sigM = s.tMeas / (2 * 1.2815515655446004); // measured edge as a Gaussian with rise time t_meas
  const series: GraphSpec['series'] = [
    { label: `Single pole, ${si(bw, 'Hz', 3)}`, x: xs, y: xs.map((t) => stepSingle(t + m.t50, bw)), axis: 'v', width: 2.2, color: '#1f4e5f' },
    { label: `Gaussian, ${si(bw, 'Hz', 3)}`, x: xs, y: xs.map((t) => stepGauss(t, bw)), axis: 'v', width: 2.2, color: '#c47b17' },
    { label: `Measured, ${si(s.tMeas, 's', 3)}`, x: xs, y: xs.map((t) => 0.5 * (1 + erfLike(t / (sigM * Math.SQRT2)))), axis: 'v', width: 1.4, color: '#6b5b95', dash: [5, 3] },
  ];
  const tg = (K_GAUSS / bw) / 2;
  const g1: GraphSpec = {
    id: 'step',
    title: 'Step responses',
    subtitle: `same −3 dB bandwidth; 10–90 %: single pole ${si(tr1, 's', 3)}, Gaussian ${si(2 * tg, 's', 3)}`,
    x: { label: 'Time from the 50 % point', unit: 's' },
    y: [{ id: 'v', label: 'Normalised output', unit: '', min: -0.05, max: 1.1 }],
    series,
    hlines: [
      { value: 0.1, label: '10 %', axis: 'v', color: '#9a8f7a', dash: [3, 3] },
      { value: 0.9, label: '90 %', axis: 'v', color: '#9a8f7a', dash: [3, 3] },
    ],
    markers: [
      { x: m.t10 - m.t50, y: 0.1, axis: 'v', color: '#1f4e5f' },
      { x: m.t90 - m.t50, y: 0.9, axis: 'v', color: '#1f4e5f', label: `t_r ${si(tr1, 's', 3)}` },
      { x: -tg, y: 0.1, axis: 'v', color: '#c47b17' },
      { x: tg, y: 0.9, axis: 'v', color: '#c47b17' },
    ],
    legend: 'below',
  };
  void kE;
  // measurement error vs scope bandwidth
  const lo = Math.max(1e-3, 0.3 * bw);
  const hi = Math.max(30 * bw, 1.5 * s.bwScope);
  const fx = Array.from({ length: 161 }, (_, i) => lo * (hi / lo) ** (i / 160));
  const kS = s.bwScope * tS;
  const errAt = (b: number) => (rss(s.tr, tP, tX, kS / b) / s.tr - 1) * 100;
  const g2: GraphSpec = {
    id: 'error-vs-scope',
    title: 'Measurement error vs scope bandwidth',
    subtitle: `t_r = ${si(s.tr, 's', 3)}${tP > 0 ? `, probe ${si(tP, 's', 3)}` : ''}${tX > 0 ? `, other ${si(tX, 's', 3)}` : ''}`,
    x: { label: 'Scope bandwidth', unit: 'Hz', log: true },
    y: [{ id: 'e', label: 'Error', unit: '%', log: true }],
    series: [{ label: 'Rise-time error', x: fx, y: fx.map(errAt), axis: 'e', width: 2.2 }],
    vlines: [{ value: s.bw, label: 'edge BW', color: '#9a8f7a', dash: [2, 3] }],
    hlines: s.solveFor === 'bwScope' ? [{ value: s.err, label: `ε = ${+s.err.toPrecision(3)} %`, axis: 'e', color: '#8b1e1e', dash: [4, 3] }] : [],
    markers: [{ x: s.bwScope, y: s.err, axis: 'e', label: `${si(s.bwScope, 'Hz', 3)}: ${s.err.toPrecision(3)} %` }],
  };
  return [g1, g2];
}


export const def: CalcDef<RtState> = {
  id: ID,
  version: '0.1.0',
  method:
    '10–90 % rise time t_r = K/BW with K = ln 9/2π = 0.350 (single pole) or Φ⁻¹(0.9)·√ln 2/π = 0.340 (Gaussian), 0.40–0.45 for flat-response scopes (Keysight 5989-5733EN, Tektronix); knee frequency 0.5/t_r (Johnson & Graham, High-Speed Digital Design, 1993); stages add root-sum-square (exact for Gaussian responses), giving the measured rise time, its error, the scope bandwidth for an allowed error and the de-embedded true rise time.',
  fields,
  defaults,
  solve: {
    default: 'bw',
    analysis: 'bw',
    options: [
      { key: 'bw', label: 'Bandwidth from the rise time (analysis)' },
      { key: 'tr', label: 'Rise time from the bandwidth' },
      { key: 'tSig', label: 'True rise time from a measured one' },
      { key: 'bwScope', label: 'Scope bandwidth for an allowed error' },
    ],
  },
  compute,
  examples: [
    { id: 'logic-1ns', label: '1 ns edge on a 1 GHz scope, 1.5 GHz probe', state: defaults() },
    { id: 'scope-3pct', label: 'Scope bandwidth for 3 % error on a 1 ns edge (no probe)', state: { ...defaults(), solveFor: 'bwScope', err: 3, bwProbe: null, scope: 'gauss' } },
    { id: 'deembed', label: 'True rise time: 400 ps measured on a 2.5 GHz flat scope', state: { ...defaults(), solveFor: 'tSig', scope: 'flat40', bwScope: 2.5e9, bwScopeUnit: 'GHz', bwProbe: null, tMeas: 400e-12, tMeasUnit: 'ps', trUnit: 'ps' } },
    { id: 'amp-100m', label: 'Rise time of a 100 MHz single-pole amplifier: 3.5 ns', state: { ...defaults(), solveFor: 'tr', edge: 'single', bw: 100e6, bwUnit: 'MHz', bwProbe: null, bwScope: 1e9, bwScopeUnit: 'GHz' } },
    { id: 'serdes-35ps', label: '35 ps edge, 33 GHz flat scope, 10 ps fixture', state: { ...defaults(), solveFor: 'bw', edge: 'gauss', tr: 35e-12, trUnit: 'ps', bwUnit: 'GHz', scope: 'flat45', bwScope: 33e9, bwScopeUnit: 'GHz', bwProbe: null, tOther: 10e-12, tOtherUnit: 'ps', tMeasUnit: 'ps' } },
  ],
};
