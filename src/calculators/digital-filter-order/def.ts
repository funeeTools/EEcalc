/** Digital filter order — calculator definition (inputs, solve-for, report). DOM-free. */

import type { CalcDef, CalcReport, ErrorDetailItem, GraphSpec, ResultItem, TableSpec } from '@/core/calc/types';
import { InputError, failReport } from '@/core/calc/types';
import type { FieldSpec } from '@/core/form/form';
import { si } from '@/core/units';
import { U_FREQ } from '@/core/unitsets';
import { TYPES, deltaP, ellipDesign, exactOrder, firResponseDb, harrisTaps, iirKs, iirResponseDb, kaiserA, kaiserBeta, kaiserTaps, multiplies, wholeOrder, type Band, type FType, type Spec } from './model';

export const ID = 'signal/digital-filter-order';
const N_MAX = 100000;

export interface DfState {
  solveFor: 'order' | 'ast' | 'fst';
  band: Band;
  fs: number;
  fsUnit: string;
  fp: number;
  fpUnit: string;
  fst: number;
  fstUnit: string;
  rp: number;
  ast: number;
  type: FType;
  order: number;
}

const U_F: Record<string, number> = { ...U_FREQ, THz: 1e12, mHz: 1e-3 };

/** Audio-rate low-pass: 48 kHz, pass 4 kHz with 0.5 dB ripple, stop 6 kHz at 60 dB. */
export const defaults = (): DfState => ({
  solveFor: 'order',
  band: 'lowpass',
  fs: 48e3,
  fsUnit: 'kHz',
  fp: 4e3,
  fpUnit: 'kHz',
  fst: 6e3,
  fstUnit: 'kHz',
  rp: 0.5,
  ast: 60,
  type: 'kaiser',
  order: 87,
});

const TYPE_KEYS = Object.keys(TYPES) as FType[];

const fields: FieldSpec[] = [
  {
    kind: 'section',
    title: 'Specification',
    fields: [
      {
        kind: 'select', key: 'band', label: 'Response', options: [{ value: 'lowpass', label: 'Low-pass' }, { value: 'highpass', label: 'High-pass' }],
        // keep the edges valid for the new response: swap them so the stopband is on the correct side (§5a)
        apply: (v, _s, root) => {
          if ((v === 'highpass' && root.fst > root.fp) || (v === 'lowpass' && root.fst < root.fp)) {
            [root.fp, root.fst] = [root.fst, root.fp];
            [root.fpUnit, root.fstUnit] = [root.fstUnit, root.fpUnit];
          }
        },
        help: 'Low-pass: pass below f_p, stop above f_stop. High-pass: stop below f_stop, pass above f_p.',
      },
      { kind: 'number', key: 'fs', symbol: 'f_s', label: 'Sample rate', units: U_F, unitKey: 'fsUnit', min: 1e-3, max: 1e15, limitNote: 'A sample rate must be more than 0.', help: 'The digital filter’s sample rate. Both edges must lie below f_s/2.' },
      { kind: 'number', key: 'fp', symbol: 'f_p', label: 'Passband edge', units: U_F, unitKey: 'fpUnit', min: 1e-6, max: 1e15, limitNote: 'An edge frequency must be more than 0.', help: 'Edge of the band to keep.' },
      { kind: 'number', key: 'fst', symbol: 'f_stop', label: 'Stopband edge', units: U_F, unitKey: 'fstUnit', min: 1e-6, max: 1e15, solvable: true, limitNote: 'An edge frequency must be more than 0.', help: 'Where the stopband attenuation must be reached. When solved: the closest stopband edge the chosen order reaches.' },
      { kind: 'number', key: 'rp', symbol: 'R_p', label: 'Passband ripple', suffix: 'dB', min: 1e-6, max: 20, limitNote: 'Every real filter ripples a little in the passband; a ripple of 0 dB would need an infinite order.', help: 'FIR: peak-to-peak ripple (±δp). IIR: the largest passband loss. 0.1–1 dB is typical.' },
      { kind: 'number', key: 'ast', symbol: 'A_s', label: 'Stopband attenuation', suffix: 'dB', min: 1e-3, max: 400, solvable: true, limitNote: 'Attenuation is given as a positive number of dB.', help: 'Minimum attenuation from f_stop on. When solved: what the chosen order reaches.' },
    ],
  },
  {
    kind: 'section',
    title: 'Design',
    fields: [
      // the order means something else for each type: back to analysis when it changes (§5a)
      { kind: 'select', key: 'type', label: 'Filter type', options: TYPE_KEYS.map((k) => ({ value: k, label: TYPES[k].name })), apply: (_v, _s, root) => (root.solveFor = 'order'), help: 'The design the order field refers to. All six are compared in the results and the Tables tab.' },
      { kind: 'number', key: 'order', symbol: 'N', label: 'Order', integer: true, min: 1, max: N_MAX, solvable: true, help: 'FIR: order N = taps − 1. IIR: number of poles. When solved: the smallest whole order that meets the specification (high-pass FIR: even).' },
    ],
  },
];

const fmtDb = (v: number) => `${v.toFixed(2)} dB`;

function specOf(s: DfState): Spec {
  return { band: s.band, fs: s.fs, fp: s.fp, fst: s.fst, rp: s.rp, ast: s.ast };
}

function validate(s: DfState): void {
  const LABEL: Record<string, string> = { fs: 'Sample rate', fp: 'Passband edge', fst: 'Stopband edge', rp: 'Passband ripple', ast: 'Stopband attenuation', order: 'Order' };
  for (const k of Object.keys(LABEL) as (keyof DfState)[]) {
    if (typeof s[k] !== 'number' || !Number.isFinite(s[k] as number)) throw new InputError(`${LABEL[k]} is not a number.`, [`${LABEL[k]} needs a finite number, such as 48k, 0.5 or 60.`, 'Engineering suffixes are accepted: 1k, 2.2M, 10n.']);
  }
  if (!(s.fs > 0)) throw new InputError('Sample rate must be more than 0.', ['The sample rate is the number of samples per second.', 'To fix it, enter a positive value in that box.']);
  if (!(s.fp > 0)) throw new InputError('Passband edge must be more than 0.', ['Enter the edge of the band to keep.', 'To fix it, enter a positive value in that box.']);
  if (!(s.fp < s.fs / 2))
    throw new InputError(`The passband edge (${si(s.fp, 'Hz', 4)}) must be below half the sample rate (${si(s.fs / 2, 'Hz', 4)}).`, [
      'A digital filter only sees frequencies from 0 to f_s/2; everything above folds back into that range, so a passband edge must lie inside it.',
      `To fix it, lower the passband edge below ${si(s.fs / 2, 'Hz', 4)} or raise the sample rate.`,
    ]);
  if (!(s.rp > 0)) throw new InputError('Passband ripple must be more than 0.', ['A ripple of 0 dB would need an infinitely long filter.', 'To fix it, enter a positive value in that box.']);
  if (!(s.ast > 0)) throw new InputError('Stopband attenuation must be more than 0.', ['Enter the attenuation as a positive number of dB.', 'To fix it, enter a positive value in that box.']);
  if (s.solveFor !== 'order' && !(s.order >= 1)) throw new InputError('Order must be at least 1.', ['The order is the number of delays (FIR) or poles (IIR).', 'To fix it, enter a whole number at least that large.']);
}

function edgeError(s: DfState): CalcReport | null {
  const lp = s.band === 'lowpass';
  const fail = (m: string, d: ErrorDetailItem[]) => failReport(ID, m, d, { solveFor: s.solveFor });
  if (lp ? !(s.fst > s.fp) : !(s.fst < s.fp))
    return fail(`For a ${lp ? 'low' : 'high'}-pass filter the stopband edge (${si(s.fst, 'Hz', 4)}) must be ${lp ? 'above' : 'below'} the passband edge (${si(s.fp, 'Hz', 4)}).`, [
      `A ${lp ? 'low' : 'high'}-pass filter passes the ${lp ? 'low' : 'high'} frequencies and stops the ${lp ? 'high' : 'low'} ones, with a transition band between f_p and f_stop where it rolls off.`,
      'To fix it, swap the two edges, or change the response type.',
    ]);
  if (!(s.fst < s.fs / 2))
    return fail(`The stopband edge (${si(s.fst, 'Hz', 4)}) must be below half the sample rate (${si(s.fs / 2, 'Hz', 4)}).`, [
      'A digital filter only sees 0 to f_s/2; the response above repeats it in mirror image. A stopband edge at or above f_s/2 leaves no stopband to attenuate.',
      `To fix it, put the stopband edge below ${si(s.fs / 2, 'Hz', 4)}, or raise the sample rate.`,
    ]);
  if (!(s.ast > s.rp))
    return fail(`The stopband attenuation (${+s.ast.toPrecision(4)} dB) must be more than the passband ripple (${+s.rp.toPrecision(4)} dB).`, [
      'The filter must attenuate the stopband more than it lets the passband sag, otherwise there is nothing to tell the two bands apart.',
      'To fix it, enter a larger stopband attenuation (40–100 dB is typical) or a smaller ripple.',
    ]);
  return null;
}

export function compute(st: DfState): CalcReport {
  const s: DfState = { ...st };
  if (!TYPES[s.type]) s.type = 'kaiser';
  validate(s);
  const fail = (m: string, d: ErrorDetailItem[]) => failReport(ID, m, d, { solveFor: s.solveFor });
  const t = s.type;
  const tn = TYPES[t].name;
  const lp = s.band === 'lowpass';
  const warnings: string[] = [];
  const notes: string[] = [];
  const EQ: Record<FType, string> = {
    kaiser: 'N = (A − 8) / (2.285 Δω),  A = −20 log₁₀ min(δp, δs)',
    equiripple: 'N = (−10 log₁₀(δp δs) − 13) / (2.324 Δω)',
    butter: 'N = ln(1/k₁) / ln(1/k)',
    cheby1: 'N = acosh(1/k₁) / acosh(1/k)',
    cheby2: 'N = acosh(1/k₁) / acosh(1/k)',
    ellip: 'N = K(k) K′(k₁) / (K′(k) K(k₁))',
  };

  if (s.solveFor !== 'order' && TYPES[t].fir && s.band === 'highpass' && s.order % 2) {
    s.order += 1;
    notes.push(`A high-pass linear-phase FIR needs an even order (type I): order ${st.order} is used as ${s.order}.`);
  }
  if (s.solveFor === 'ast') {
    const e0 = edgeError({ ...s, ast: s.rp * 2 + 1 });
    if (e0) return e0;
    const g = (a: number) => exactOrder(t, { ...specOf(s), ast: a }) - s.order;
    const lo = s.rp * (1 + 1e-9);
    if (g(lo) > 0) {
      const need = wholeOrder(t, { ...specOf(s), ast: lo + 1e-6 });
      return fail(`Order ${s.order} is too low for even the smallest stopband attenuation with this passband ripple (the ${tn} design needs ${need}).`, [
        TYPES[t].fir && t === 'kaiser'
          ? 'A Kaiser-window filter has the same ripple in both bands, so the passband ripple alone sets a minimum attenuation, and with it a minimum order.'
          : 'The order needed grows with the stopband attenuation and with the steepness of the transition band. Here even an attenuation just above the passband ripple needs more order.',
        { eq: EQ[t] },
        `To fix it, use order ${need} or more, allow more passband ripple, or widen the transition band.`,
      ]);
    }
    if (g(400) < 0) {
      s.ast = 400;
      warnings.push(`Order ${s.order} gives more than 400 dB, far beyond double-precision arithmetic: a lower order will do.`);
    } else {
      let a = lo;
      let b = 400;
      for (let i = 0; i < 200; i++) {
        const m = (a + b) / 2;
        if (g(m) > 0) b = m;
        else a = m;
      }
      s.ast = (a + b) / 2;
    }
  } else if (s.solveFor === 'fst') {
    const e0 = edgeError({ ...s, fst: lp ? (s.fp + s.fs / 2) / 2 : s.fp / 2 });
    if (e0) return e0;
    // the order falls as f_stop moves away from f_p; search between f_p and f_s/2 (low-pass) or 0 and f_p (high-pass)
    const far = lp ? (s.fs / 2) * (1 - 1e-9) : s.fp * 1e-9;
    const g = (f: number) => exactOrder(t, { ...specOf(s), fst: f }) - s.order;
    if (g(far) > 0) {
      const need = wholeOrder(t, { ...specOf(s), fst: far });
      return fail(`Order ${s.order} is too low for this attenuation and ripple at any stopband edge (the ${tn} design needs ${need} even with the widest transition band).`, [
        `Moving the stopband edge away from the passband edge widens the transition band and lowers the order, but it cannot go past ${lp ? 'f_s/2' : '0 Hz'}.`,
        { eq: EQ[t] },
        `To fix it, use order ${need} or more, or relax the attenuation or the ripple.`,
      ]);
    }
    let a = s.fp;
    let b = far;
    for (let i = 0; i < 200; i++) {
      const m = (a + b) / 2;
      if (g(m) > 0) a = m;
      else b = m;
    }
    s.fst = b;
  }
  const e = edgeError(s);
  if (e) return e;
  const sp = specOf(s);
  const exact = Object.fromEntries(TYPE_KEYS.map((k) => [k, exactOrder(k, sp)])) as Record<FType, number>;
  const whole = Object.fromEntries(TYPE_KEYS.map((k) => [k, wholeOrder(k, sp, exact[k])])) as Record<FType, number>;
  // The order is rounded up to a whole (or even) number, so A_s / f_stop solved from an analysed state differ from
  // the typed spec (harness round-trip flags from the O&S examples): the solve answers for the whole order, by design.
  if (s.solveFor === 'order') {
    if (whole[t] > N_MAX)
      return fail(`The ${tn} design would need order ${whole[t].toLocaleString('en-US')}, more than this calculator accepts (${N_MAX.toLocaleString('en-US')}).`, [
        `The transition band is only ${si(Math.abs(s.fst - s.fp), 'Hz', 3)} wide at ${si(s.fs, 'S/s', 3)}, ${((Math.abs(s.fst - s.fp) / s.fs) * 100).toPrecision(2)} % of the sample rate. FIR order grows as the inverse of that fraction.`,
        { eq: EQ[t] },
        'To fix it, widen the transition band, decimate first so the band is a larger fraction of the sample rate (multirate design), or use an IIR filter.',
      ]);
    s.order = whole[t];
  }
  const n = s.order;

  // ── warnings
  if (!TYPES[t].fir && n > 12) warnings.push(`A ${n}-pole IIR filter is sensitive to coefficient rounding: build it as cascaded second-order sections (biquads), never as one high-order polynomial.`);
  if (TYPES[t].fir && exact.kaiser > 0 && kaiserA(sp) < 21) notes.push('Below 21 dB the Kaiser formula is outside the range Kaiser fitted it for; a short rectangular-window filter already meets the spec.');
  if (s.ast > 150) warnings.push('More than 150 dB is below what 24-bit data and single-precision arithmetic can represent; the order is a paper figure.');
  if (t === 'equiripple') notes.push('Kaiser’s formula estimates the Parks–McClellan order to within a few taps; the real design may need one or two more. The graph does not draw this design.');
  if (TYPES[t].fir && s.band === 'highpass') notes.push('High-pass linear-phase FIR filters need an even order (type I): odd orders are rounded up.');
  notes.push('IIR orders are for the bilinear transform with pre-warped edges; FIR ripple is ± around unity gain, IIR ripple is loss below unity.');

  const item = (key: string, label: string, value: number | string | null, unit: string, display: string, extra: Partial<ResultItem> = {}): ResultItem => ({ key, label, value, unit, display, ...extra });
  const mul = multiplies(t, n);
  const results: ResultItem[] = [];
  if (s.solveFor === 'order') results.push(item('order', `${tn} order`, n, '', `${n}`, { symbol: 'N', solved: true, primary: true, note: `exact ${exact[t].toFixed(2)}${TYPES[t].fir ? ` · ${n + 1} taps` : ''}` }));
  if (s.solveFor === 'ast') results.push(item('ast', 'Stopband attenuation', s.ast, 'dB', fmtDb(s.ast), { symbol: 'A_s', solved: true, primary: true, note: `${tn}, order ${n}` }));
  if (s.solveFor === 'fst') results.push(item('fst', 'Stopband edge', s.fst, 'Hz', si(s.fst, 'Hz', 5), { symbol: 'f_stop', solved: true, primary: true, note: `transition ${si(Math.abs(s.fst - s.fp), 'Hz', 3)}` }));
  results.push(item('mults', 'Multiplies per sample', mul.direct, '', `${mul.direct}`, { primary: true, note: mul.folded != null ? `${mul.folded} with symmetric taps` : `${Math.floor(n / 2)} biquad${Math.floor(n / 2) === 1 ? '' : 's'}${n % 2 ? ' + 1 first-order' : ''}` }));
  const best = (['butter', 'cheby1', 'cheby2', 'ellip'] as FType[]).reduce((a, k) => (whole[k] < whole[a] ? k : a), 'ellip');
  results.push(item('firOrder', 'FIR order (Kaiser window)', whole.kaiser, '', `${whole.kaiser}`, { primary: t !== 'kaiser', group: t === 'kaiser' ? 'Orders' : undefined, note: `${whole.kaiser + 1} taps` }));
  results.push(item('ellipOrder', 'Elliptic order', whole.ellip, '', `${whole.ellip}`, { primary: t !== 'ellip', group: t === 'ellip' ? 'Orders' : undefined, note: `${multiplies('ellip', whole.ellip).direct} multiplies` }));
  const go = 'Orders';
  for (const k of ['equiripple', 'butter', 'cheby1', 'cheby2'] as FType[]) results.push(item(`order_${k}`, `${TYPES[k].name}`, whole[k], '', `${whole[k]}`, { group: go, note: `exact ${exact[k].toFixed(2)}` }));
  const ht = harrisTaps(sp);
  results.push(item('harrisTaps', 'FIR taps, harris rule', ht, 'taps', `${Math.ceil(ht)} taps`, { group: go, note: 'A_s / (22·Δf/f_s)' }));
  const { k, k1 } = iirKs(sp);
  const A = kaiserA(sp);
  const gd = 'Design values';
  results.push(
    item('dp', 'Passband ripple δp', deltaP(s.rp), '', deltaP(s.rp).toPrecision(4), { group: gd, note: 'FIR: ±δp' }),
    item('kaiserA', 'Kaiser A', A, 'dB', fmtDb(A), { group: gd, note: '−20·log10 min(δp, δs)' }),
    item('beta', 'Kaiser β', kaiserBeta(A), '', kaiserBeta(A).toFixed(4), { group: gd }),
    item('dfNorm', 'Transition width', Math.abs(s.fst - s.fp) / s.fs, '', `${(Math.abs(s.fst - s.fp) / s.fs).toPrecision(4)} f_s`, { group: gd, note: si(Math.abs(s.fst - s.fp), 'Hz', 4) }),
    item('k', 'Selectivity k', k, '', k.toPrecision(5), { group: gd, note: 'pre-warped' }),
    item('k1', 'Discrimination k₁', k1, '', k1.toPrecision(5), { group: gd }),
  );
  const table: TableSpec = {
    id: 'candidates',
    title: 'All designs for this specification',
    columns: [
      { key: 'type', label: 'Design', align: 'left' },
      { key: 'exact', label: 'Exact order' },
      { key: 'order', label: 'Order' },
      { key: 'mults', label: 'Multiplies / sample' },
      { key: 'phase', label: 'Phase', align: 'left' },
    ],
    rows: TYPE_KEYS.map((q) => ({ type: TYPES[q].name, exact: exact[q], order: whole[q], mults: multiplies(q, whole[q]).folded ?? multiplies(q, whole[q]).direct, phase: TYPES[q].fir ? 'linear' : 'non-linear' })),
    note: `FIR multiplies count symmetric (folded) taps. Least work: ${TYPES[best].name} among the IIR designs; FIR filters cost more but have exactly linear phase.`,
  };
  table.display = table.rows.map((r) => ({ type: String(r.type), exact: (r.exact as number).toFixed(2), order: String(r.order), mults: String(r.mults), phase: String(r.phase) }));
  const report: CalcReport = { calc: ID, ok: true, solveFor: s.solveFor, results, graphs: graphs(s, whole), tables: [table], warnings, notes };
  report.summary = `${lp ? 'Low' : 'High'}-pass ${si(s.fp, 'Hz', 4)} / ${si(s.fst, 'Hz', 4)} at ${si(s.fs, 'S/s', 4)}, ${s.rp} dB / ${+s.ast.toPrecision(4)} dB · FIR ${whole.kaiser} · Butterworth ${whole.butter} · Chebyshev ${whole.cheby1} · elliptic ${whole.ellip}`;
  report.details = { exact, whole, k, k1, kaiserA: A };
  return report;
}

const COLORS: Record<FType, string> = { kaiser: '#1f4e5f', equiripple: '#4f8a8b', butter: '#c47b17', cheby1: '#6b5b95', cheby2: '#2f7d4f', ellip: '#8b1e1e' };

function graphs(s: DfState, whole: Record<FType, number>): GraphSpec[] {
  const sp = specOf(s);
  const lp = s.band === 'lowpass';
  const yLo = -Math.min(Math.ceil((s.ast + 40) / 10) * 10, 460);
  const nf = 361;
  const fx = Array.from({ length: nf }, (_, i) => ((s.fs / 2) * i) / (nf - 1));
  const clip = (v: number) => Math.max(Math.min(v, 5), yLo);
  const series: GraphSpec['series'] = [];
  const kOrder = s.type === 'kaiser' ? s.order : whole.kaiser;
  if (kOrder <= 6000) {
    const h = kaiserTaps(sp, kOrder);
    series.push({ label: `FIR Kaiser, N = ${kOrder}`, x: fx, y: fx.map((f) => clip(firResponseDb(h, f, s.fs))), axis: 'db', color: COLORS.kaiser, width: s.type === 'kaiser' ? 2.4 : 1.4 });
  }
  for (const t of ['butter', 'cheby1', 'cheby2', 'ellip'] as FType[]) {
    const n = s.type === t ? s.order : whole[t];
    const ell = t === 'ellip' ? ellipDesign(n, iirKs(sp).k1, s.rp) : undefined;
    series.push({ label: `${TYPES[t].name}, N = ${n}`, x: fx, y: fx.map((f) => clip(iirResponseDb(t, sp, n, f, ell))), axis: 'db', color: COLORS[t], width: s.type === t ? 2.4 : 1.4 });
  }
  // the specification mask
  const pass = lp ? [0, s.fp] : [s.fp, s.fs / 2];
  const stop = lp ? [s.fst, s.fs / 2] : [0, s.fst];
  series.push({ label: 'Mask', x: [pass[0], pass[1]], y: [-s.rp, -s.rp], axis: 'db', color: '#9a8f7a', width: 1.6, dash: [5, 3], noReadout: true });
  series.push({ label: 'Mask (stopband)', x: [stop[0], stop[1]], y: [-s.ast, -s.ast], axis: 'db', color: '#9a8f7a', width: 1.6, dash: [5, 3], noReadout: true });
  const g1: GraphSpec = {
    id: 'response',
    title: 'Responses against the mask',
    subtitle: `each design at its own whole order${s.type === 'equiripple' ? '; the equiripple FIR is not drawn' : ''}`,
    x: { label: 'Frequency', unit: 'Hz' },
    y: [{ id: 'db', label: 'Gain', unit: 'dB', min: yLo, max: 5 }],
    series,
    vlines: [
      { value: s.fp, label: 'f_p', color: '#9a8f7a', dash: [2, 3] },
      { value: s.fst, label: 'f_stop', color: '#8b1e1e', dash: [2, 3] },
    ],
    legend: 'below',
  };
  // order vs attenuation
  const a0 = Math.max(s.rp * 1.5, 10);
  const a1 = Math.max(150, s.ast + 30);
  const ax = Array.from({ length: 141 }, (_, i) => a0 + ((a1 - a0) * i) / 140);
  const g2: GraphSpec = {
    id: 'order-vs-atten',
    title: 'Order vs stopband attenuation',
    subtitle: `same edges and ripple (${si(s.fp, 'Hz', 3)} / ${si(s.fst, 'Hz', 3)}, ${s.rp} dB)`,
    x: { label: 'Stopband attenuation', unit: 'dB' },
    y: [{ id: 'n', label: 'Order', unit: '', log: true }],
    series: TYPE_KEYS.map((t) => ({ label: TYPES[t].name, x: ax, y: ax.map((a) => wholeOrder(t, { ...sp, ast: a })), axis: 'n', color: COLORS[t], width: s.type === t ? 2.4 : 1.4 })),
    vlines: [{ value: s.ast, label: `A_s = ${+s.ast.toPrecision(4)} dB`, color: '#9a8f7a', dash: [2, 3] }],
    markers: [{ x: s.ast, y: s.order, axis: 'n', label: `N = ${s.order}` }],
    legend: 'below',
  };
  return [g1, g2];
}

export const def: CalcDef<DfState> = {
  id: ID,
  version: '0.1.0',
  method:
    'FIR order from Kaiser’s window formula N = (A − 8)/(2.285Δω) with β, and Kaiser’s equiripple estimate (−10 log δpδs − 13)/(2.324Δω) (Oppenheim & Schafer §7.5–7.7), harris’s A/22 rule as a comparison; IIR orders of the bilinear-transformed (pre-warped) Butterworth, Chebyshev I/II and elliptic prototypes from the selectivity k and discrimination k₁, the elliptic one through complete elliptic integrals by the AGM (Orfanidis; Parks & Burrus). Solving the attenuation or stopband edge for an order bisects the same order formulas.',
  fields,
  defaults,
  solve: {
    default: 'order',
    analysis: 'order',
    options: [
      { key: 'order', label: 'Order of the chosen design (analysis)' },
      { key: 'ast', label: 'Stopband attenuation for an order' },
      { key: 'fst', label: 'Narrowest transition for an order' },
    ],
  },
  compute,
  examples: [
    { id: 'audio-lp', label: '48 kHz low-pass, 4 / 6 kHz, 0.5 dB / 60 dB (Kaiser FIR)', state: defaults() },
    { id: 'os-kaiser', label: 'O&S Kaiser example: 0.4π / 0.6π, δ = 0.01 / 0.001 → N = 37', state: { ...defaults(), fs: 2, fsUnit: 'Hz', fp: 0.4, fpUnit: 'Hz', fst: 0.6, fstUnit: 'Hz', rp: 20 * Math.log10(1.01 / 0.99), ast: 60, type: 'kaiser' } },
    { id: 'os-butter', label: 'O&S bilinear Butterworth: 0.2π / 0.3π, 1 dB / 15 dB → N = 6', state: { ...defaults(), fs: 2, fsUnit: 'Hz', fp: 0.2, fpUnit: 'Hz', fst: 0.3, fstUnit: 'Hz', rp: -20 * Math.log10(0.89125), ast: -20 * Math.log10(0.17783), type: 'butter' } },
    { id: 'ellip-atten', label: 'Attenuation a 6th-order elliptic reaches', state: { ...defaults(), solveFor: 'ast', type: 'ellip', order: 6 } },
    { id: 'hp-dc', label: 'High-pass to remove DC: 1 kHz, pass 20 Hz, stop 5 Hz', state: { ...defaults(), band: 'highpass', fs: 1000, fsUnit: 'Hz', fp: 20, fpUnit: 'Hz', fst: 5, fstUnit: 'Hz', rp: 1, ast: 40, type: 'butter' } },
  ],
};
