/** Sensor accuracy budget (error budget of a measurement chain, GUM) — calculator definition. DOM-free. */

import type { CalcDef, CalcReport, GraphSpec, ResultItem, TableSpec } from '@/core/calc/types';
import { InputError, emptyReport, errorReport, failReport } from '@/core/calc/types';
import { brent } from '@/core/calc/solve';
import type { FieldSpec } from '@/core/form/form';
import { type Chain, type Dist, type Stage, type Term, type TermUnit, budget, isTempco, normalCoverage } from './model';

export const ID = 'sensor/sensor-accuracy-budget';

export interface SabState {
  /** total: budget at the reading (analysis) · reading: lowest reading for a target % of reading · dt: largest ΔT for a target % FS */
  solveFor: 'total' | 'reading' | 'dt';
  /** measurand unit, display only */
  mu: string;
  fs: number;
  reading: number;
  /** °C */
  dt: number;
  bits: number;
  /** coverage factor */
  k: number;
  terms: Term[];
  /** expanded uncertainty, % FS (answer, or the target when solving ΔT) */
  uFs: number;
  /** expanded uncertainty, % of reading (answer, or the target when solving the reading) */
  uRdg: number | null;
}

const T = (name: string, stage: Stage, value: number, unit: TermUnit, dist: Dist = 'rect'): Term => ({ name, stage, value, unit, dist });

/** A 0–100 kPa pressure sensor, amplifier and 16-bit ADC with typical data-sheet figures. */
const pressureTerms = (): Term[] => [
  T('Offset', 'sensor', 0.1, 'pctFs'),
  T('Span (gain)', 'sensor', 0.2, 'pctRdg'),
  T('Nonlinearity', 'sensor', 0.1, 'pctFs'),
  T('Hysteresis', 'sensor', 0.05, 'pctFs'),
  T('Repeatability', 'sensor', 0.03, 'pctFs', 'norm2'),
  T('Offset tempco', 'sensor', 0.01, 'pctFsC'),
  T('Span tempco', 'sensor', 0.01, 'pctRdgC'),
  T('Amplifier gain', 'cond', 0.05, 'pctRdg'),
  T('Reference tempco', 'ref', 10, 'ppmRdgC'),
  T('ADC INL', 'adc', 2, 'lsb'),
  T('Quantisation', 'adc', 0.5, 'lsb'),
  T('ADC noise (rms)', 'adc', 1.5, 'lsb', 'norm1'),
];

export const defaults = (): SabState => ({
  solveFor: 'total',
  mu: 'kPa',
  fs: 100,
  reading: 50,
  dt: 20,
  bits: 16,
  k: 2,
  terms: pressureTerms(),
  uFs: 0.4,
  uRdg: 0.8,
});

export const UNIT_LABEL: Record<TermUnit, string> = {
  pctFs: '% FS', pctRdg: '% reading', ppmFs: 'ppm FS', ppmRdg: 'ppm reading', lsb: 'LSB', abs: 'abs. (unit)',
  pctFsC: '% FS/°C', pctRdgC: '% reading/°C', ppmFsC: 'ppm FS/°C', ppmRdgC: 'ppm reading/°C', absC: 'abs./°C',
};
export const DIST_LABEL: Record<Dist, string> = { rect: 'Limits (rectangular)', tri: 'Limits (triangular)', norm1: '1σ (normal)', norm2: '2σ (normal)', norm3: '3σ (normal)', conf95: '95 % (normal)' };
export const STAGE_LABEL: Record<Stage, string> = { sensor: 'Sensor', cond: 'Conditioning', ref: 'Reference', adc: 'ADC', other: 'Other' };
const opts = <K extends string>(m: Record<K, string>) => (Object.keys(m) as K[]).map((value) => ({ value, label: m[value] }));

const termFields: FieldSpec[] = [
  { kind: 'text', key: 'name', label: 'Name', maxLength: 24 },
  { kind: 'select', key: 'stage', label: 'Block', options: opts(STAGE_LABEL), help: 'Where in the chain the error arises (groups the drawing).' },
  { kind: 'number', key: 'value', symbol: 'a', label: 'Value (±)', min: 0, max: 1e9, limitNote: 'Enter the size of the error; the sign does not matter in a budget.', help: 'Half-width of the error band, in the unit chosen below: the data-sheet maximum, or the σ multiple for a normal term.' },
  { kind: 'select', key: 'unit', label: 'Unit', options: opts(UNIT_LABEL), help: '% FS and ppm FS of the full-scale span; % and ppm of the reading; LSB of the ADC; abs. in the measurand’s unit. The …/°C forms are multiplied by ΔT.' },
  { kind: 'select', key: 'dist', label: 'Distribution', options: opts(DIST_LABEL), help: 'Limits: a max/min data-sheet figure (u = a/√3; triangular a/√6). Normal: a typical figure quoted as 1σ, 2σ, 3σ or a 95 % interval (u = a/k).' },
];

const fields: FieldSpec[] = [
  {
    kind: 'section',
    title: 'Measurement',
    note: 'Span, reading and absolute errors are in the measurand’s unit.',
    fields: [
      { kind: 'text', key: 'mu', label: 'Measurand unit', maxLength: 8, help: 'Unit of the measured quantity (kPa, °C, N, %RH…); used for display only.' },
      { kind: 'number', key: 'fs', symbol: 'FS', label: 'Full-scale span', min: 1e-12, max: 1e12, limitNote: 'The full-scale span must be more than 0.', help: 'Upper minus lower range value; % FS terms and LSBs refer to it.' },
      { kind: 'number', key: 'reading', symbol: 'x', label: 'Reading', solvable: true, min: -1e12, max: 1e12, onUnsolve: (_s, r) => (r.solveFor = 'total'), help: 'The reading at which the budget is evaluated; % reading terms scale with its size. Solved: the lowest reading that meets the % reading target.' },
      { kind: 'number', key: 'dt', symbol: 'ΔT', label: 'Temperature change', suffix: '°C', solvable: true, min: 0, max: 1000, limitNote: 'Enter the size of the temperature excursion from the calibration temperature (0–1000 °C).', onUnsolve: (_s, r) => (r.solveFor = 'total'), help: 'Largest difference from the calibration temperature; multiplies the …/°C terms. Solved: the largest excursion that meets the % FS target.' },
      { kind: 'number', key: 'bits', symbol: 'N', label: 'ADC resolution', suffix: 'bit', integer: true, min: 1, max: 32, limitNote: 'ADCs have 1 to 32 bits.', help: '1 LSB = FS/2ᴺ: assumes the ADC’s full scale spans the measurement range.' },
      { kind: 'number', key: 'k', symbol: 'k', label: 'Coverage factor', min: 0.1, max: 6, limitNote: 'Coverage factors are 1 to 3 in practice; this page accepts 0.1 to 6.', help: 'Expanded uncertainty U = k·u_c: k = 2 gives about 95 % coverage, k = 3 about 99.7 % (normal).' },
    ],
  },
  {
    kind: 'section',
    title: 'Error terms',
    fields: [
      {
        kind: 'list',
        key: 'terms',
        addLabel: 'Add term',
        minItems: 1,
        maxItems: 16,
        itemTitle: (t, i) => `${i + 1} · ${t.name || 'Term'}`,
        create: (prev) => (prev ? { ...structuredClone(prev), name: 'Term' } : T('Term', 'sensor', 0.1, 'pctFs')),
        canRemove: (_t, items) => (items.length > 1 ? true : 'A budget needs at least one term'),
        fields: [{ kind: 'group', fields: termFields }],
      },
    ],
  },
  {
    kind: 'section',
    title: 'Total',
    fields: [
      { kind: 'number', key: 'uFs', symbol: 'U_FS', label: 'Expanded, % FS', suffix: '%', solvable: true, min: 0, max: 1e30, solvedWhen: (_s, r) => r.solveFor !== 'dt', onSolve: (_s, r) => (r.solveFor = 'total'), onUnsolve: (_s, r) => (r.solveFor = 'dt'), help: 'Expanded uncertainty k·u_c in % of the span. An answer; the target when solving for ΔT.' },
      { kind: 'number', key: 'uRdg', symbol: 'U_rdg', label: 'Expanded, % reading', suffix: '%', solvable: true, min: 0, max: 1e30, solvedWhen: (_s, r) => r.solveFor !== 'reading', onSolve: (_s, r) => (r.solveFor = 'total'), onUnsolve: (_s, r) => (r.solveFor = 'reading'), help: 'Expanded uncertainty in % of the reading. An answer; the target when solving for the reading.' },
    ],
  },
];

export function compute(st: SabState): CalcReport {
  try {
    return run(st);
  } catch (e) {
    return { ...errorReport(ID, e), solveFor: st.solveFor };
  }
}

const g4 = (x: number) => `${+x.toPrecision(4)}`;
const pct = (x: number, d = 3) => `${+x.toPrecision(d)} %`;

// Mode-switch harness: error-after-edit flags left are typed numbers (a fractional bit count, a span of 1e-12 that
// makes the absolute terms 10¹⁰ % of FS); the core reports them.
function run(st: SabState): CalcReport {
  const s: SabState = { ...st, terms: st.terms.map((t) => ({ ...t })) };
  for (const [k, n] of [['fs', 'Full-scale span'], ['reading', 'Reading'], ['dt', 'Temperature change'], ['bits', 'ADC resolution'], ['k', 'Coverage factor']] as const)
    if (typeof s[k] !== 'number' || !Number.isFinite(s[k] as number)) throw new InputError(`${n} is not a number.`, [`${n} needs a finite number.`]);
  if (!s.terms.length) throw new InputError('The budget has no error terms.', ['An accuracy budget adds up the errors of the measurement chain, so it needs at least one term. Click Add term.']);
  s.terms.forEach((t, i) => {
    if (typeof t.value !== 'number' || !Number.isFinite(t.value)) throw new InputError(`The value of term ${i + 1} (${t.name || 'Term'}) is not a number.`, ['Each term needs the size of its error as a number, such as 0.1.']);
  });
  const mu = s.mu?.trim() ? ` ${s.mu.trim()}` : '';
  const fx = (x: number) => `${g4(x)}${mu}`;
  const chainAt = (x: number, dt: number): Chain => ({ fs: s.fs, x, dt, bits: s.bits });
  const at = (x: number, dt: number) => budget(s.terms, chainAt(x, dt), s.k);

  if (s.solveFor === 'reading') {
    const target = s.uRdg;
    if (target == null || !(target > 0)) return failReport(ID, 'Expanded, % reading must be more than 0 when it is the target.', ['Enter the accuracy you need, in percent of the reading, to find the lowest reading that achieves it.'], { solveFor: s.solveFor });
    // U(x)/x falls with |x|: fixed terms shrink relative to the reading, proportional terms stay
    const asym = (100 * at(1e15 * s.fs, s.dt).U) / (1e15 * s.fs);
    const fixed = at(0, s.dt).U;
    if (fixed === 0)
      return failReport(ID, `Every term is proportional to the reading, so the accuracy is ${pct(asym)} of reading at any reading.`, ['% reading and ppm reading terms scale with the reading, so their total in percent of reading does not change with it. Only fixed terms (% FS, LSB, absolute) make the relative error grow at low readings.', 'The lowest usable reading is therefore not defined: any reading gives the same relative accuracy.'], { solveFor: s.solveFor });
    if (asym >= target)
      return failReport(ID, `The reading-proportional terms alone give ${pct(asym)} of reading, more than the ${pct(target)} target at any reading.`, [
        'At a large reading the fixed terms (% FS, LSB, absolute) become negligible, but the % reading terms (gain, span, reference) stay. Their expanded total sets a floor on the relative accuracy:',
        { eq: `U / x → ${pct(asym)} of reading as the reading grows` },
        'To fix it, relax the target or reduce the gain-type terms (calibrate the span, a better reference, a lower span tempco).',
      ], { solveFor: s.solveFor });
    const h = (lx: number) => Math.log((100 * at(Math.exp(lx), s.dt).U) / Math.exp(lx) / target);
    const lo = Math.log(s.fs * 1e-15);
    const hi = Math.log(s.fs * 1e15);
    if (h(lo) <= 0)
      return failReport(ID, `The target (${pct(target)} of reading) is met even at a reading of 10⁻¹⁵ of the span, so there is no lowest reading.`, ['The relative error grows as the reading falls, because the fixed terms stay the same size. A target this loose is met at every reading the page can represent.', 'Enter a realistic target in percent of reading (0.1 % to 10 %).'], { solveFor: s.solveFor });
    s.reading = Math.exp(brent(h, lo, hi, 1e-13));
  } else if (s.solveFor === 'dt') {
    const target = s.uFs;
    if (!s.terms.some((t) => isTempco(t.unit) && t.value !== 0))
      return failReport(ID, 'None of the error terms depends on temperature, so no temperature change can be solved for.', ['The temperature change only enters the budget through the …/°C terms (offset and span tempcos, reference drift). With none of them, the total is the same at any temperature.', 'Add the temperature coefficients from the data sheets, or solve for the total instead.'], { solveFor: s.solveFor });
    const u0 = (100 * at(s.reading, 0).U) / s.fs;
    if (u0 > target * (1 + 1e-12))
      return failReport(ID, `Even with no temperature change the total is ${pct(u0)} of FS, above the ${pct(target)} target.`, ['The terms that do not depend on temperature already use up the whole budget, so no temperature range is left.', 'To fix it, relax the target or reduce the largest fixed terms (see the contributions table).'], { solveFor: s.solveFor });
    const uMax = (100 * at(s.reading, 1000).U) / s.fs;
    if (uMax < target * (1 - 1e-12))
      return failReport(ID, `The total stays below the ${pct(target)} target even 1000 °C from calibration (${pct(uMax)} of FS), farther than this page models.`, ['The temperature coefficients are so small that temperature hardly matters for this target.', 'Check the …/°C values for a unit slip (ppm vs %).'], { solveFor: s.solveFor });
    // the endpoints within rounding of the target are answers (round trips from ΔT = 0 or 1000 °C)
    const g = (dt: number) => (100 * at(s.reading, dt).U) / s.fs - target;
    s.dt = g(0) >= 0 ? 0 : g(1000) <= 0 ? 1000 : brent(g, 0, 1000, 1e-13);
  }

  const b = at(s.reading, s.dt);
  const absX = Math.abs(s.reading);
  const uFs = (100 * b.U) / s.fs;
  const uRdg = absX > 0 ? (100 * b.U) / absX : null;
  s.uFs = uFs;
  s.uRdg = uRdg;
  const wcFs = (100 * b.wc) / s.fs;
  const cov = normalCoverage(s.k);
  const sv = s.solveFor;

  const report: CalcReport = { ...emptyReport(ID), solveFor: sv };
  const { warnings, notes } = report;
  const item = (key: string, label: string, value: number | null, unit: string, display: string, extra: Partial<ResultItem> = {}): ResultItem => ({ key, label, value, unit, display, ...extra });
  const res: ResultItem[] = [];
  if (sv === 'reading') res.push(item('reading', 'Lowest reading for the target', s.reading, s.mu, fx(s.reading), { symbol: 'x_min', solved: true, primary: true, note: `${g4((100 * s.reading) / s.fs)} % of FS` }));
  if (sv === 'dt') res.push(item('dt', 'Largest temperature change', s.dt, '°C', `${g4(s.dt)} °C`, { symbol: 'ΔT_max', solved: true, primary: true }));
  res.push(item('uFs', 'Expanded uncertainty', uFs, '%FS', `± ${pct(uFs, 4)} FS`, { symbol: 'U', solved: sv !== 'dt', primary: true, note: `k = ${s.k} (≈ ${(cov * 100).toPrecision(3)} %)` }));
  res.push(item('uRdg', 'Expanded, of reading', uRdg, '%', uRdg == null ? '— (reading 0)' : `± ${pct(uRdg, 4)} of reading`, { symbol: 'U/x', solved: sv !== 'reading', primary: sv !== 'dt', note: `at ${fx(s.reading)}` }));
  res.push(item('U', 'Expanded, absolute', b.U, s.mu, `± ${fx(b.U)}`, { symbol: 'U = k·u_c', primary: true }));
  res.push(item('wcFs', 'Worst case', wcFs, '%FS', `± ${pct(wcFs, 4)} FS`, { symbol: 'Σ|e|', primary: true, note: `± ${fx(b.wc)}` }));
  const gT = 'Totals';
  res.push(
    item('uc', 'Combined standard uncertainty', b.uc, s.mu, `${fx(b.uc)} (${pct((100 * b.uc) / s.fs)} FS)`, { symbol: 'u_c', group: gT, note: '√Σu_i²' }),
    item('rssBounds', 'RSS of the entered values', b.rssBounds, s.mu, `${fx(b.rssBounds)} (${pct((100 * b.rssBounds) / s.fs)} FS)`, { group: gT, note: 'engineering shortcut √Σa_i², no distributions' }),
    item('wcAbs', 'Worst case, absolute', b.wc, s.mu, `± ${fx(b.wc)}`, { group: gT, note: 'limits added; normal terms at 3σ' }),
    item('wcRatio', 'Worst case / expanded', b.U > 0 ? b.wc / b.U : null, '', b.U > 0 ? `${(b.wc / b.U).toPrecision(3)}×` : '—', { group: gT }),
    item('lsb', '1 LSB', s.fs / 2 ** s.bits, s.mu, `${fx(s.fs / 2 ** s.bits)}`, { group: gT, note: `FS/2^${s.bits}` }),
  );
  // largest contributor and what removing it buys
  const order = b.terms.map((_t, i) => i).sort((i, j) => b.terms[j].u - b.terms[i].u);
  const v2 = b.uc * b.uc;
  if (v2 > 0) {
    const top = order[0];
    const without = s.k * Math.sqrt(Math.max(v2 - b.terms[top].u ** 2, 0));
    res.push(
      item('top', 'Largest contributor', (100 * b.terms[top].u ** 2) / v2, '%', `${s.terms[top].name || `Term ${top + 1}`}: ${pct((100 * b.terms[top].u ** 2) / v2, 3)} of the variance`, { group: 'Sensitivity' }),
      item('without', 'Expanded without it', (100 * without) / s.fs, '%FS', `± ${pct((100 * without) / s.fs, 3)} FS`, { group: 'Sensitivity', note: 'if that term were removed' }),
    );
  }
  report.results = res;

  // Pareto table of contributions
  let runWc = 0;
  let runV = 0;
  const rows = order.map((i) => {
    const t = s.terms[i];
    const r = b.terms[i];
    runWc += r.wc;
    runV += r.u * r.u;
    return { n: i + 1, name: t.name || `Term ${i + 1}`, block: STAGE_LABEL[t.stage], entered: `±${g4(t.value)} ${UNIT_LABEL[t.unit]}`, dist: DIST_LABEL[t.dist], bound: r.bound, u: r.u, uFs: (100 * r.u) / s.fs, share: v2 > 0 ? (100 * r.u * r.u) / v2 : 0, rss: (100 * s.k * Math.sqrt(runV)) / s.fs, wc: (100 * runWc) / s.fs };
  });
  const tbl: TableSpec = {
    id: 'contributions',
    title: 'Contributions (largest first)',
    columns: [
      { key: 'name', label: 'Term', align: 'left' }, { key: 'block', label: 'Block', align: 'left' }, { key: 'entered', label: 'Entered', align: 'left' }, { key: 'dist', label: 'Distribution', align: 'left' },
      { key: 'bound', label: 'Bound', unit: s.mu }, { key: 'u', label: 'u_i', unit: s.mu }, { key: 'uFs', label: 'u_i', unit: '% FS' }, { key: 'share', label: 'Share of u_c²', unit: '%' }, { key: 'rss', label: 'Running k·RSS', unit: '% FS' }, { key: 'wc', label: 'Running worst case', unit: '% FS' },
    ],
    rows,
    display: rows.map((r) => ({ name: r.name, block: r.block, entered: r.entered, dist: r.dist, bound: g4(r.bound), u: g4(r.u), uFs: g4(r.uFs), share: r.share.toFixed(1), rss: g4(r.rss), wc: g4(r.wc) })),
    note: `At a reading of ${fx(s.reading)} and ΔT = ${g4(s.dt)} °C.`,
  };
  report.tables = [tbl];

  // ── warnings & notes
  if (absX > s.fs * (1 + 1e-9)) warnings.push(`The reading (${fx(s.reading)}) is larger than the full-scale span (${fx(s.fs)}): the sensor is over range, where its data-sheet errors no longer apply.`);
  if (uRdg != null && uRdg > 10) warnings.push(`At this reading the uncertainty is ${pct(uRdg)} of the reading: the fixed (% FS) terms swamp a small signal. Use a smaller range, or calibrate the offset.`);
  const nNorm = s.terms.filter((t) => t.dist !== 'rect' && t.dist !== 'tri').length;
  if (v2 > 0 && b.terms[order[0]].u ** 2 / v2 > 0.8 && (s.terms[order[0]].dist === 'rect' || s.terms[order[0]].dist === 'tri'))
    notes.push(`One bounded term carries over 80 % of the variance, so the total is not close to normal and k = ${s.k} covers ${s.terms[order[0]].dist === 'rect' ? 'more than the normal-table probability (a rectangle has no tails)' : 'a little differently from a normal distribution'}.`);
  notes.push('Terms are treated as independent (uncorrelated); errors that move together, such as two gain terms from the same reference, should be added linearly into one term first.');
  if (nNorm) notes.push('Worst case takes normal terms at 3σ; rectangular and triangular terms at their limits.');
  report.summary = `U = ±${pct(uFs, 3)} FS${uRdg != null ? ` (±${pct(uRdg, 3)} of reading)` : ''} at ${fx(s.reading)}, k = ${s.k} · worst case ±${pct(wcFs, 3)} FS · ${s.terms.length} terms`;
  report.details = { budget: b, order, state: s };
  report.graphs = [vsReading(s, at), vsDt(s, at)];
  return report;
}

function vsReading(s: SabState, at: (x: number, dt: number) => { U: number; wc: number }): GraphSpec {
  const xs = Array.from({ length: 161 }, (_, i) => s.fs * 10 ** (-3 + (3 * i) / 160));
  const target = s.solveFor === 'reading' ? s.uRdg : null;
  const x0 = Math.abs(s.reading);
  return {
    id: 'vs-reading',
    title: 'Uncertainty vs reading',
    subtitle: `Expanded (k = ${s.k}) at ΔT = ${g4(s.dt)} °C`,
    x: { label: `Reading${s.mu ? ` (${s.mu})` : ''}`, unit: '', log: true },
    y: [{ id: 'p', label: 'Uncertainty', unit: '%', log: true }],
    series: [
      { label: '% of reading', x: xs, y: xs.map((x) => (100 * at(x, s.dt).U) / x), axis: 'p', color: '#1f4e5f', width: 2.2 },
      { label: '% of FS', x: xs, y: xs.map((x) => (100 * at(x, s.dt).U) / s.fs), axis: 'p', color: '#c47b17', width: 2 },
      { label: 'Worst case, % of reading', x: xs, y: xs.map((x) => (100 * at(x, s.dt).wc) / x), axis: 'p', color: '#9a8f7a', width: 1.4, dash: [5, 3] },
    ],
    hlines: target != null ? [{ value: target, label: 'target', axis: 'p', color: '#8b1e1e', dash: [5, 4] }] : [],
    markers: x0 > 0 ? [{ x: x0, y: (100 * at(x0, s.dt).U) / x0, axis: 'p', label: `${g4((100 * at(x0, s.dt).U) / x0)} %` }] : [],
  };
}

function vsDt(s: SabState, at: (x: number, dt: number) => { U: number; wc: number }): GraphSpec {
  const top = Math.max(50, 2 * s.dt);
  const ts = Array.from({ length: 161 }, (_, i) => (top * i) / 160);
  return {
    id: 'vs-dt',
    title: 'Uncertainty vs temperature change',
    subtitle: `At a reading of ${g4(s.reading)}${s.mu ? ` ${s.mu}` : ''}`,
    x: { label: 'Temperature change ΔT', unit: '°C' },
    y: [{ id: 'p', label: 'Uncertainty', unit: '% FS', includeZero: true }],
    series: [
      { label: `Expanded (k = ${s.k})`, x: ts, y: ts.map((t) => (100 * at(s.reading, t).U) / s.fs), axis: 'p', color: '#1f4e5f', width: 2.2 },
      { label: 'Worst case', x: ts, y: ts.map((t) => (100 * at(s.reading, t).wc) / s.fs), axis: 'p', color: '#9a8f7a', width: 1.4, dash: [5, 3] },
    ],
    hlines: s.solveFor === 'dt' ? [{ value: s.uFs, label: 'target', axis: 'p', color: '#8b1e1e', dash: [5, 4] }] : [],
    markers: [{ x: s.dt, y: (100 * at(s.reading, s.dt).U) / s.fs, axis: 'p', label: `${g4(s.dt)} °C` }],
  };
}

const rtdTerms = (): Term[] => [
  T('Pt100 class A, fixed', 'sensor', 0.15, 'abs'),
  T('Pt100 class A, 0.002|t|', 'sensor', 0.2, 'pctRdg'),
  T('Lead mismatch (3-wire)', 'sensor', 0.05, 'abs'),
  T('Self-heating', 'sensor', 0.03, 'abs'),
  T('Ref. resistor tempco', 'ref', 5, 'ppmRdgC'),
  T('ADC gain error', 'adc', 0.01, 'pctRdg'),
  T('ADC noise (rms)', 'adc', 0.005, 'abs', 'norm1'),
];

export const def: CalcDef<SabState> = {
  id: ID,
  version: '0.1.1',
  method:
    'Error budget of a measurement chain per JCGM 100:2008 (GUM): each term converted from % FS, % reading, ppm, LSB or absolute (× ΔT for tempcos) to the measurand’s unit; standard uncertainty a/√3 for limits (§4.3.7), a/√6 triangular (§4.3.9), a/k for normal figures (§4.3.3–4.3.4); combined u_c = √Σu² (§5.1.2), expanded U = k·u_c (§6.2.1); worst case as the linear sum. Reading and ΔT solves invert the same budget with Brent’s method.',
  fields,
  defaults,
  solve: {
    default: 'total',
    analysis: 'total',
    options: [
      { key: 'total', label: 'Total uncertainty at the reading (analysis)' },
      { key: 'reading', label: 'Lowest reading for a target % of reading' },
      { key: 'dt', label: 'Largest temperature change for a target % FS' },
    ],
  },
  compute,
  examples: [
    { id: 'default', label: '0–100 kPa sensor + amplifier + 16-bit ADC, ΔT 20 °C', state: defaults() },
    { id: 'rtd', label: 'Pt100 class A + 24-bit ADC at 100 °C (IEC 60751 tolerance)', state: { ...defaults(), mu: '°C', fs: 200, reading: 100, dt: 10, bits: 24, k: 2, terms: rtdTerms() } },
    { id: 'turndown', label: 'Lowest reading for ±1 % of reading (turn-down)', state: { ...defaults(), solveFor: 'reading', uRdg: 1 } },
    { id: 'temp-range', label: 'Largest ΔT for ±0.5 % FS', state: { ...defaults(), solveFor: 'dt', uFs: 0.5 } },
    {
      id: 'datasheet-fs',
      label: 'All terms in % FS limits: RSS vs worst case',
      state: { ...defaults(), dt: 40, terms: [T('Offset', 'sensor', 0.1, 'pctFs'), T('Gain', 'sensor', 0.22, 'pctFs'), T('Nonlinearity', 'sensor', 0.24, 'pctFs'), T('Resolution', 'adc', 0.25, 'pctFs'), T('Temperature', 'sensor', 0.008, 'pctFsC')] },
    },
  ],
};
