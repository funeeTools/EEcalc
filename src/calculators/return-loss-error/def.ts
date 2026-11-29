/** Return-loss measurement error — calculator definition (inputs, solve-for, report). DOM-free. */

import type { CalcDef, CalcReport, ErrorDetailItem, GraphSpec, ResultItem, TableSpec } from '@/core/calc/types';
import { InputError, emptyReport, errorReport, failReport } from '@/core/calc/types';
import { brent, invert } from '@/core/calc/solve';
import type { FieldSpec } from '@/core/form/form';
import { band, dbOf, firstOrder, lin, terms } from './model';

export const ID = 'rf/return-loss-error';

export interface RleState {
  solveFor: 'errMax' | 'dir' | 'rlTrue';
  rlTrue: number;
  dir: number;
  /** worst-case error: the result, or the target when solving for directivity or the largest RL */
  errMax: number;
  srcRl: number | null;
  adRl: number | null;
  cableDb: number;
}

export const defaults = (): RleState => ({
  solveFor: 'errMax',
  rlTrue: 20,
  dir: 35,
  errMax: 3.18,
  srcRl: 30,
  adRl: null,
  cableDb: 0,
});

const fields: FieldSpec[] = [
  {
    kind: 'section',
    title: 'Measurement',
    fields: [
      { kind: 'number', key: 'rlTrue', symbol: 'RL', label: 'True return loss', suffix: 'dB', solvable: true, min: 0, max: 200, limitNote: 'A passive device returns at most the power it receives, so its return loss is 0 dB or more.', onSolve: (_s, root) => {
          root.solveFor = 'rlTrue';
          if (!Number.isFinite(root.errMax)) root.errMax = 1; // an ∞ error is no target
        }, help: 'Return loss of the device under test. When solved: the largest return loss this setup measures within the error target.' },
      { kind: 'number', key: 'dir', symbol: 'D', label: 'Directivity', suffix: 'dB', solvable: true, min: 0, max: 200, limitNote: 'Directivity is how far the leakage of the incident wave into the coupled port is below the reflected signal of a short: 0 dB or more.', onSolve: (_s, root) => {
          root.solveFor = 'dir';
          if (!Number.isFinite(root.errMax)) root.errMax = 1;
        }, help: 'Coupler or bridge directivity at the test frequency (data sheet; typically 30–45 dB for a bridge, 20–30 dB for a broadband coupler).' },
      { kind: 'number', key: 'errMax', symbol: 'ΔRL', label: 'Worst-case error', suffix: 'dB', solvable: true, min: 0, max: 1e4, limitNote: 'The error is the largest distance between the measured and the true return loss, so it is 0 dB or more.', help: 'Largest difference between the reading and the true return loss. Target value when solving for directivity or the largest measurable return loss.' },
    ],
  },
  {
    kind: 'section',
    title: 'Test port',
    fields: [
      { kind: 'number', key: 'srcRl', symbol: 'M_S', label: 'Source match', suffix: 'dB', optional: true, zeroHint: 'ideal', min: 1, max: 200, limitNote: 'Source match is a return loss; at 0 dB the port would send every reflection back and nothing could be measured, so the page starts at 1 dB. Leave it blank for an ideal test port.', help: 'Return loss of the test port looking back into the coupler (its source match). Blank = ideal.' },
      { kind: 'number', key: 'cableDb', symbol: 'α', label: 'Test cable loss', suffix: 'dB', min: 0, max: 20, limitNote: 'A passive cable loses 0 dB or more; above 20 dB its directivity penalty (twice the loss) leaves nothing to measure.', help: 'One-way loss of a well-matched cable between the coupler and the DUT, normalised at its far end: it costs 2α of directivity and gains 2α of source match. 0 = none.' },
      { kind: 'number', key: 'adRl', symbol: 'RL_a', label: 'Adapter return loss', suffix: 'dB', optional: true, zeroHint: 'none', min: 1, max: 200, limitNote: 'An adapter of 0 dB return loss is an open or a short, so the page starts at 1 dB. Leave it blank when there is none.', help: 'Return loss of an adapter or connector saver at the DUT. Its reflection adds to the directivity and the source match. Blank = none.' },
    ],
  },
];

const NAME: Record<string, string> = { rlTrue: 'True return loss', dir: 'Directivity', errMax: 'Worst-case error', srcRl: 'Source match', adRl: 'Adapter return loss', cableDb: 'Test cable loss' };
const dB = (v: number, d = 2) => (Number.isFinite(v) ? `${(+v.toFixed(d)).toString().replace('-', '−')} dB` : v > 0 ? '∞' : '−∞');
const MODEL: ErrorDetailItem[] = [
  'A coupler or bridge separates the wave reflected by the device from the incident wave, but not perfectly: a small part of the incident wave leaks into the coupled port (the directivity error). It adds to the true reflection with an unknown phase, so the reading can be higher or lower than the truth.',
  { eq: 'ρ_m = ρ ± (10^(−D/20) + M_S × ρ²)' },
];
const CAP = 1e6;

function num(k: string, v: unknown, optional = false): number | null {
  if (optional && v == null) return null;
  if (typeof v !== 'number' || !Number.isFinite(v)) throw new InputError(`${NAME[k]} is not a number.`, [`${NAME[k]} needs a finite number of dB, such as 20 or 35.`]);
  return v;
}

/** Inputs, checked; also used by `sync` to write an infinite error into the (computed) error box. */
function evaluate(st: RleState) {
  const rl = num('rlTrue', st.rlTrue)!;
  const dir = num('dir', st.dir)!;
  if (st.solveFor !== 'errMax' && st.errMax === Infinity)
    throw new InputError('Enter a finite worst-case error as the target.', [...MODEL, 'When the page solves for the directivity or the largest return loss, the worst-case error is the target you want to meet, such as 1 dB.']);
  const target = st.solveFor === 'errMax' ? NaN : num('errMax', st.errMax)!;
  if (target === 0) throw new InputError('Worst-case error must be more than 0 as a target.', [...MODEL, 'Only a perfect coupler and a perfect test port measure with no error at all. Enter the error you can accept, such as 0.5 dB.']);
  const src = num('srcRl', st.srcRl, true);
  const ad = num('adRl', st.adRl, true);
  const cab = num('cableDb', st.cableDb)!;
  for (const [k, v] of [['rlTrue', rl], ['dir', dir], ['srcRl', src], ['adRl', ad], ['cableDb', cab], ['errMax', target]] as const) {
    if (v != null && (v as number) < 0) throw new InputError(`${NAME[k]} cannot be negative.`, [...MODEL, `${NAME[k]} is a ratio of a smaller wave to a larger one, expressed as a positive number of dB.`]);
  }
  const t = terms(dir, src, ad, cab);
  if (t.s >= 1)
    throw new InputError(ad == null ? 'The source match reflects all of the power back to the device.' : 'The source match and the adapter together reflect more than all of the power.', [
      ...MODEL,
      ad == null ? 'A source match of 0 dB sends every reflected wave straight back, so the reading is unbounded.' : 'Their reflections are added in the worst case; with a source match and an adapter both near 0 dB the sum passes 1 and the bound means nothing.',
      'Enter realistic return losses (10 dB or more).',
    ]);
  const at = (rlDb: number, dDb: number) => {
    const tt = terms(dDb, src, ad, cab);
    return band({ rho: lin(rlDb), d: tt.d, s: tt.s });
  };
  return { rl, dir, target, src, ad, cab, at };
}

export function compute(st: RleState): CalcReport {
  try {
    return run(st);
  } catch (e) {
    return errorReport(ID, e);
  }
}

function run(st: RleState): CalcReport {
  const e = evaluate(st);
  let rl = e.rl;
  let dir = e.dir;
  const solve = st.solveFor;
  if (solve === 'dir') {
    // Only directivities whose leakage stays below the device's reflection are meaningful: below that a null (∞ error) is
    // possible and the reading follows the leakage, not the device. On that branch the error falls steadily with D.
    const rho = lin(rl);
    const t0 = terms(200, e.src, e.ad, e.cab);
    const tLo = rho / (1 + t0.s * rho);
    const ra = e.ad == null ? 0 : lin(e.ad);
    const k = 10 ** ((2 * e.cab) / 20);
    if (tLo - ra <= 0)
      return failReport(ID, `The adapter (${dB(e.ad!, 1)}) reflects at least as much as the device (${dB(rl, 1)}): no coupler can measure this return loss.`, [
        ...MODEL,
        'The adapter’s reflection adds to the leakage with any phase, so it can cancel the device’s reflection completely, whatever the coupler.',
        'To fix it, use an adapter with a return loss well above the device’s (10 dB more keeps its error near ±3 dB), or remove it.',
      ], { solveFor: solve });
    const dNull = dbOf((tLo - ra) / k);
    const g = (D: number) => e.at(rl, D).worst;
    // a perfect coupler has no leakage at all: only the adapter and the source match remain
    const perfect = band({ rho, d: ra, s: t0.s }).worst;
    if (!(perfect <= e.target))
      return failReport(ID, `Even a perfect coupler leaves an error of ${dB(perfect)} at this return loss, more than the target (${dB(e.target)}).`, [
        ...MODEL,
        'The source match and any adapter add their own error, which no directivity removes.',
        'To fix it, improve the source match (a pad or an isolator at the port), drop the adapter, or accept a larger error.',
      ], { solveFor: solve });
    if (dNull >= 200 || !(g(200) <= e.target))
      return failReport(ID, `The directivity would have to be more than 200 dB, the most this calculator accepts.`, [
        ...MODEL,
        `At a return loss of ${dB(rl, 1)}${e.cab > 0 ? ` behind ${dB(2 * e.cab, 1)} of round-trip cable loss` : ''} the device’s reflection is so small that only a leakage below −200 dB would keep the error within ${dB(e.target)}.`,
        'Such a return loss cannot be measured with a coupler or bridge; check the value, or accept a larger error.',
      ], { solveFor: solve });
    const lo = Math.max(0, dNull + 1e-9);
    // a target looser than the error just above the null (or at 0 dB) is met by any directivity on this branch
    dir = g(lo) <= e.target ? lo : brent((D) => Math.min(g(D), CAP) - e.target, lo, 200, 1e-12);
  } else if (solve === 'rlTrue') {
    // Search only return losses whose reflection stays above the leakage (beyond that a null is possible).
    const t = terms(dir, e.src, e.ad, e.cab);
    const rlNull = t.s * t.d < 1 ? dbOf(t.d / (1 - t.s * t.d)) : -Infinity;
    if (!(rlNull > 0))
      return failReport(ID, `The leakage (directivity ${dB(dir, 1)}) is as large as a full reflection: no return loss can be measured.`, [
        ...MODEL,
        'With the leakage as large as the reflection of a short, the coupled port says nothing about the device.',
        'To fix it, use a coupler or bridge with a directivity well above the return loss you want to measure.',
      ], { solveFor: solve });
    const h = (R: number) => Math.min(e.at(R, dir).worst, CAP);
    const hi = rlNull * (1 - 1e-12);
    // a target above the error just below the null is met by every RL up to the null: that is the largest
    const r = h(hi) <= e.target ? { ok: true, roots: [hi] } : invert(h, e.target, { lo: 0, hi, log: false, samples: 800 });
    if (!r.ok) {
      let best = 0;
      for (let i = 1; i <= 800; i++) if (h((hi * i) / 800) < h(best)) best = (hi * i) / 800;
      return failReport(ID, `No return loss can be measured within ${dB(e.target)} with this setup (the smallest error is ${dB(h(best))}, at ${dB(best, 1)}).`, [
        ...MODEL,
        'The error grows towards high return loss (the leakage) and, with a poor source match, also towards 0 dB.',
        'To fix it, accept a larger error or improve the directivity and the source match.',
      ], { solveFor: solve });
    }
    rl = Math.max(...r.roots);
  }
  const b = e.at(rl, dir);
  const t = terms(dir, e.src, e.ad, e.cab);
  const fo = firstOrder({ rho: lin(rl), d: t.d, s: t.s });
  const dOnly = band({ rho: lin(rl), d: t.d, s: 0 });

  const report: CalcReport = { ...emptyReport(ID), solveFor: solve };
  const item = (key: string, label: string, value: number | null, unit: string, display: string, extra: Partial<ResultItem> = {}): ResultItem => ({ key, label, value, unit, display, ...extra });
  const nullPossible = !Number.isFinite(b.rlHi);
  const worst = Number.isFinite(b.worst) ? b.worst : Infinity;
  const res: ResultItem[] = [];
  if (solve === 'dir') res.push(item('dir', 'Directivity needed', dir, 'dB', dB(dir, 2), { primary: true, symbol: 'D', solved: true, note: `for ±${dB(e.target)} at RL ${dB(rl, 1)}` }));
  if (solve === 'rlTrue') res.push(item('rlTrue', 'Largest measurable RL', rl, 'dB', dB(rl, 2), { primary: true, symbol: 'RL_max', solved: true, note: `within ${dB(e.target)} at D ${dB(dir, 1)}` }));
  res.push(
    item('rlRange', 'Measured return loss', b.rlLo, 'dB', `${dB(b.rlLo)} … ${nullPossible ? '∞' : dB(b.rlHi)}`, { primary: true, symbol: 'RL_m', note: `true ${dB(rl)}` }),
    // the computed error is written to its box by `sync` (it is ∞ when a null is possible)
    item(solve === 'errMax' ? 'errOut' : 'errWorst', 'Worst-case error', worst, 'dB', nullPossible ? '∞ (a null is possible)' : `${dB(worst)}`, { primary: true, symbol: 'ΔRL', tone: solve === 'errMax' ? 'solved' : '', note: `reads up to ${dB(b.errLow)} low, ${nullPossible ? '∞' : dB(b.errHigh)} high` }),
    item('dirError', 'Error from directivity alone', dOnly.worst, 'dB', Number.isFinite(dOnly.worst) ? dB(dOnly.worst) : '∞', { group: 'Contributions', note: 'source match and adapter ideal' }),
    item('dEff', 'Effective directivity term', t.d, '', t.d.toPrecision(4), { group: 'Contributions', symbol: '|E_D|', note: `${dB(dbOf(t.d), 2)} at the DUT plane` }),
    item('sEff', 'Effective source match', t.s, '', t.s.toPrecision(4), { group: 'Contributions', symbol: '|E_S|', note: t.s > 0 ? `${dB(dbOf(t.s), 2)} at the DUT plane` : 'ideal' }),
    item('rhoTrue', 'True reflection', lin(rl), '', lin(rl).toPrecision(5), { group: 'Reflection', symbol: 'ρ' }),
    item('gMax', 'Largest measured reflection', b.gMax, '', b.gMax.toPrecision(5), { group: 'Reflection', symbol: 'ρ_m,max' }),
    item('gMin', 'Smallest measured reflection', b.gMin, '', b.gMin.toPrecision(5), { group: 'Reflection', symbol: 'ρ_m,min' }),
    item('foMax', 'First-order bound ρ + (d + sρ²)', fo.gMax, '', fo.gMax.toPrecision(5), { group: 'Reflection', note: 'the usual app-note expression' }),
    item('vswrRange', 'Measured VSWR', (1 + b.gMax) / (1 - b.gMax), '', `${vs(b.gMin)} … ${vs(b.gMax)}`, { group: 'Reflection', note: `true ${vs(lin(rl))}` }),
  );
  report.results = res;
  report.summary = `True RL ${dB(rl, 1)} with D ${dB(dir, 1)}${e.src != null ? ` and source match ${dB(e.src, 0)}` : ''} reads ${dB(b.rlLo)} … ${nullPossible ? '∞' : dB(b.rlHi)}`;
  if (t.d >= lin(rl) * 0.5) report.warnings.push(`The directivity term (${dB(dbOf(t.d))}) is within 6 dB of the device’s reflection: the reading says little about the true return loss. Use a coupler with at least 10 dB more directivity than the return loss you measure, or a vector-corrected network analyser.`);
  if (e.cab > 0 && 2 * e.cab > 0.5 * Math.max(dir - rl, 1)) report.warnings.push(`The test cable costs ${dB(2 * e.cab, 1)} of directivity. Put the coupler at the DUT, or calibrate with a vector error correction at the end of the cable.`);
  if (b.gMax > 1) report.notes.push('The largest measured reflection is above 1: an uncorrected reading of a near-total reflection can show a negative return loss.');
  report.notes.push('Worst case: all error terms add with the phase that hurts most. A vector-corrected (12-term or one-port) calibration removes most of the directivity and source-match error; this page is for scalar and uncorrected measurements.');
  report.details = { ...b, d: t.d, s: t.s, rl, dir, firstOrder: fo };
  report.graphs = [bandGraph(e, rl, dir), dirGraph(e, rl, dir)];
  report.tables = [table(e, dir)];
  return report;
}

const vs = (g: number) => (g >= 1 ? '∞' : String(+((1 + g) / (1 - g)).toPrecision(4)));

type Ev = ReturnType<typeof evaluate>;

function bandGraph(e: Ev, rl: number, dir: number): GraphSpec {
  const top = Math.min(200, Math.max(50, Math.ceil((Math.max(rl, dir) + 10) / 10) * 10));
  const xs = Array.from({ length: 201 }, (_, k) => (top * k) / 200);
  const bs = xs.map((x) => e.at(x, dir));
  const yTop = top + 20;
  const b = e.at(rl, dir);
  return {
    id: 'band',
    title: 'Measured return loss vs true return loss',
    subtitle: `directivity ${+dir.toFixed(2)} dB`,
    x: { label: 'True return loss', unit: 'dB' },
    y: [{ id: 'm', label: 'Measured return loss', unit: 'dB', min: Math.min(0, ...bs.map((x) => x.rlLo)), max: yTop }],
    series: [
      { label: 'Reads best (upper)', x: xs, y: bs.map((x) => Math.min(x.rlHi, yTop)), axis: 'm', color: '#c47b17', width: 2 },
      { label: 'Reads worst (lower)', x: xs, y: bs.map((x) => x.rlLo), axis: 'm', color: '#1f4e5f', width: 2 },
      { label: 'Ideal (no error)', x: xs, y: xs, axis: 'm', color: '#9a8f7a', width: 1.2, dash: [4, 4] },
    ],
    hlines: [{ value: dir, label: `D ${+dir.toFixed(1)} dB`, axis: 'm', color: '#8b1e1e', dash: [5, 4] }],
    vlines: [{ value: rl, label: `RL ${+rl.toFixed(1)} dB`, color: '#4f8a8b' }],
    markers: [{ x: rl, y: b.rlLo, axis: 'm', color: '#1f4e5f' }, { x: rl, y: Math.min(b.rlHi, yTop), axis: 'm', color: '#c47b17' }],
  };
}

function dirGraph(e: Ev, rl: number, dir: number): GraphSpec {
  const lo = 0;
  const hi = Math.min(200, Math.max(60, rl + 40, dir + 10));
  const xs = Array.from({ length: 241 }, (_, k) => lo + ((hi - lo) * k) / 240);
  const cap = (v: number) => Math.min(v, 20);
  const bs = xs.map((x) => e.at(rl, x));
  const w = e.at(rl, dir).worst;
  return {
    id: 'dir',
    title: 'Worst-case error vs directivity',
    subtitle: `true RL ${+rl.toFixed(1)} dB`,
    x: { label: 'Directivity', unit: 'dB' },
    y: [{ id: 'e', label: 'Error', unit: 'dB', min: 0, max: 20 }],
    series: [
      { label: 'Reads high', x: xs, y: bs.map((b) => cap(Math.max(b.errHigh, 0))), axis: 'e', color: '#c47b17', width: 2 },
      { label: 'Reads low', x: xs, y: bs.map((b) => cap(Math.max(b.errLow, 0))), axis: 'e', color: '#1f4e5f', width: 2 },
    ],
    hlines: Number.isFinite(e.target) ? [{ value: Math.min(e.target, 20), label: `target ${+e.target.toFixed(2)} dB`, axis: 'e', color: '#8b1e1e', dash: [5, 4] }] : [],
    vlines: [{ value: dir, label: `D ${+dir.toFixed(1)} dB`, color: '#4f8a8b' }],
    markers: [{ x: dir, y: cap(w), axis: 'e', color: '#8b1e1e' }],
  };
}

function table(e: Ev, dir: number): TableSpec {
  const rls = [6, 10, 14, 20, 26, 30, 35, 40];
  const bs = rls.map((r) => e.at(r, dir));
  return {
    id: 'byRl',
    title: `Error at common return losses (D ${+dir.toFixed(1)} dB)`,
    columns: [
      { key: 'rl', label: 'True RL (dB)', align: 'left' },
      { key: 'lo', label: 'Reads (dB)' },
      { key: 'hi', label: 'to (dB)' },
      { key: 'worst', label: 'Worst error' },
    ],
    rows: bs.map((b, k) => ({ rl: rls[k], lo: b.rlLo, hi: Number.isFinite(b.rlHi) ? b.rlHi : null, worst: Number.isFinite(b.worst) ? b.worst : null })),
    display: bs.map((b, k) => ({ rl: String(rls[k]), lo: b.rlLo.toFixed(2).replace('-', '−'), hi: Number.isFinite(b.rlHi) ? b.rlHi.toFixed(2) : '∞', worst: Number.isFinite(b.worst) ? `${b.worst.toFixed(2)} dB` : '∞' })),
    rowTones: bs.map((b) => (b.worst <= 1 ? 'pass' : b.worst <= 3 ? 'warn' : 'fail')),
    note: 'Green: worst error ≤ 1 dB; yellow ≤ 3 dB; red above.',
  };
}

/** The computed error can be ∞ (the core writes only finite values back): write it here. */
function sync(s: RleState): void {
  // an ∞ error is no target: start from 1 dB when the page solves for the directivity or the RL (also via the API)
  if (s.solveFor !== 'errMax' && s.errMax === Infinity) s.errMax = 1;
  if (s.solveFor !== 'errMax') return;
  try {
    const e = evaluate(s);
    s.errMax = e.at(e.rl, e.dir).worst;
  } catch {
    /* invalid input: compute reports it */
  }
}

export const def: CalcDef<RleState> = {
  id: ID,
  version: '0.1.0',
  method: 'One-port reflectometer error model Γ_m = E_D + Γ/(1 − E_SΓ) with unknown phases (Agilent AN 1287-3); worst-case bounds d + ρ/(1 − sρ) and ρ/(1 + sρ) − d; cable and adapter added to E_D and E_S; directivity and largest RL by Brent inversion.',
  fields,
  defaults,
  load: (raw) => {
    const d = defaults();
    if (!raw || typeof raw !== 'object') return d;
    const s = { ...d, ...(raw as object) } as RleState;
    if (!['errMax', 'dir', 'rlTrue'].includes(s.solveFor)) s.solveFor = 'errMax';
    for (const k of ['rlTrue', 'dir', 'cableDb'] as const) if (typeof s[k] !== 'number' || !Number.isFinite(s[k])) s[k] = d[k];
    if (typeof s.errMax !== 'number' || (s.solveFor !== 'errMax' && !Number.isFinite(s.errMax))) s.errMax = d.errMax;
    for (const k of ['srcRl', 'adRl'] as const) if (s[k] != null && (typeof s[k] !== 'number' || !Number.isFinite(s[k] as number))) s[k] = d[k];
    return s;
  },
  solve: {
    options: [
      { key: 'errMax', label: 'Worst-case error' },
      { key: 'dir', label: 'Directivity needed' },
      { key: 'rlTrue', label: 'Largest measurable RL' },
    ],
    default: 'errMax',
    analysis: 'errMax',
  },
  sync,
  compute,
  examples: [
    { id: 'default', label: 'RL 20 dB on a 35 dB bridge, source match 30 dB', state: defaults() },
    { id: 'need-dir', label: 'Directivity for ±0.5 dB on a 20 dB RL', state: { solveFor: 'dir', rlTrue: 20, errMax: 0.5, srcRl: null, adRl: null, cableDb: 0 } },
    { id: 'max-rl', label: 'Largest RL within 1 dB on a 40 dB coupler', state: { solveFor: 'rlTrue', dir: 40, errMax: 1, srcRl: 26, adRl: null, cableDb: 0 } },
    { id: 'antenna-cable', label: 'Antenna RL 14 dB through 2 dB of cable', state: { solveFor: 'errMax', rlTrue: 14, dir: 35, srcRl: 25, adRl: null, cableDb: 2 } },
    { id: 'adapter', label: 'A 26 dB adapter spoils a 40 dB bridge (RL 20 dB)', state: { solveFor: 'errMax', rlTrue: 20, dir: 40, srcRl: null, adRl: 26, cableDb: 0 } },
    { id: 'low-dir', label: 'Good load (RL 30 dB) on a 30 dB coupler: a null is possible', state: { solveFor: 'errMax', rlTrue: 30, dir: 30, srcRl: null, adRl: null, cableDb: 0 } },
  ],
};
