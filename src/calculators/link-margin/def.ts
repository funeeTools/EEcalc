/** Link margin: the fade margin a link needs for an availability — calculator definition. DOM-free. */

import { type CalcDef, type CalcReport, type GraphSpec, type ResultItem, type TableSpec, InputError, errorReport, failReport } from '@/core/calc/types';
import type { FieldSpec } from '@/core/form/form';
import { type Combining, type FadingModel, type FastFading, M_HI, M_LO, marginFor as marginForRaw, outage } from './model';

// one compute asks for the same (availability, model) margin several times (cards, table, graphs)
const memo = new Map<string, number | null>();
function marginFor(p: number, m: FadingModel, tol = 1e-10): number | null {
  const key = `${p}|${m.fast}|${m.k}|${m.sigma}|${m.branches}|${m.combining}|${tol}`;
  if (!memo.has(key)) {
    if (memo.size > 400) memo.clear();
    memo.set(key, marginForRaw(p, m, tol));
  }
  return memo.get(key)!;
}

export interface LinkMarginState {
  solveFor: 'margin' | 'avail';
  fast: FastFading;
  /** Rician K-factor (dB) */
  kDb: number;
  /** Log-normal shadowing σ (dB), 0 = none */
  sigma: number;
  branches: number;
  combining: Combining;
  /** Availability target (%) */
  avail: number;
  /** Fade margin (dB) */
  margin: number;
  /** Margin the link budget leaves (dB); null = not given */
  budget: number | null;
}

export const defaults = (): LinkMarginState => ({
  solveFor: 'margin',
  fast: 'rayleigh',
  kDb: 6,
  sigma: 6,
  branches: 1,
  combining: 'mrc',
  avail: 99,
  margin: 24.01,
  budget: 25,
});

const ID = 'rf/link-margin';
const MIN_PER_YEAR = 365.25 * 24 * 60;
/**
 * Smallest outage written back as an availability (99.9999999999 %). A larger margin then round-trips to the
 * margin for 1e-12 outage, not to itself: the harness's medium "roundtrip" flag on huge margins is expected.
 */
const P_FLOOR = 1e-12;

const fields: FieldSpec[] = [
  {
    kind: 'section',
    title: 'Fading',
    fields: [
      {
        kind: 'select',
        key: 'fast',
        label: 'Fast fading',
        options: [
          { value: 'rayleigh', label: 'Rayleigh (no direct path)' },
          { value: 'rician', label: 'Rician (direct path + scatter)' },
          { value: 'none', label: 'None (shadowing only)' },
        ],
        // shadowing only with σ = 0 would be a link that never fades: give it the common 8 dB
        apply: (v, s) => {
          if (v === 'none' && !(s.sigma > 0)) s.sigma = 8;
        },
        help: 'Multipath fading of the signal over a few wavelengths. Rayleigh: many reflections and no dominant path (urban mobile, NLOS). Rician: a steady direct or specular path plus scatter (LOS microwave, satellite, indoor LOS).',
      },
      { kind: 'number', key: 'kDb', symbol: 'K', label: 'Rician K-factor', suffix: 'dB', min: -20, max: 20, visible: (s) => s.fast === 'rician', help: 'Power in the steady component over the power in the scattered part. −∞ dB is Rayleigh; 6–12 dB is typical of LOS links; above 20 dB the signal barely fades.', limitNote: 'Below −20 dB the steady part is negligible (choose Rayleigh); above 20 dB the fades are under about 1 dB deep at 99.9 %, so choose no fast fading and model the slow effects instead.' },
      { kind: 'number', key: 'sigma', symbol: 'σ_SF', label: 'Shadowing std. dev.', suffix: 'dB', min: 0, max: 20, help: 'Log-normal shadowing of the local mean by buildings, terrain and foliage. 0 = none. 4–8 dB outdoors (TR 38.901 gives 4 dB LOS, 6–8 dB NLOS), 3–8 dB indoors.', limitNote: 'A standard deviation cannot be negative, and measured shadowing never exceeds about 12–14 dB.' },
    ],
  },
  {
    kind: 'section',
    title: 'Diversity',
    fields: [
      { kind: 'number', key: 'branches', symbol: 'L', label: 'Diversity branches', integer: true, min: 1, max: 8, visible: (s) => s.fast !== 'none', help: 'Number of independently fading receive branches (antennas spaced ≳ λ/2 in rich scatter, or polarisation / frequency / time diversity). 1 = no diversity.', limitNote: 'At least one branch is needed; beyond 8 branches the gain is marginal and the independence assumption breaks down.' },
      {
        kind: 'select',
        key: 'combining',
        label: 'Combining',
        options: [
          { value: 'mrc', label: 'Maximal-ratio (MRC)' },
          { value: 'sc', label: 'Selection (best branch)' },
        ],
        visible: (s) => s.fast !== 'none' && s.branches > 1,
      },
    ],
  },
  {
    kind: 'section',
    title: 'Requirement',
    fields: [
      { kind: 'number', key: 'avail', symbol: 'A', label: 'Availability', suffix: '%', solvable: true, digits: 10, min: 0, max: 100, help: 'Fraction of locations (or of the time, for a moving or time-varying link) at which the received power must exceed the threshold. Outage = 100 % − A.', limitNote: 'Availability is a percentage of locations or time, so it lies between 0 % and 100 %.' },
      { kind: 'number', key: 'margin', symbol: 'M', label: 'Fade margin', suffix: 'dB', solvable: true, min: M_LO, max: M_HI, help: 'Mean received power above the receiver threshold (sensitivity), per branch with diversity. Negative means the mean is below the threshold.', limitNote: 'Margins below −150 dB or above 150 dB are outside the range of any real link.' },
    ],
  },
  {
    kind: 'section',
    title: 'Link budget',
    fields: [
      { kind: 'number', key: 'budget', symbol: 'M_lb', label: 'Budget margin', suffix: 'dB', min: -100, max: 300, optional: true, zeroHint: 'none', help: 'Optional: the margin your link budget gives (mean received power − sensitivity, e.g. from the RF link budget page). Leave blank to skip.', limitNote: 'Margins outside −100…300 dB are typing errors for any real link.' },
    ],
  },
];

/** Availability with enough decimals to show its nines (outage 1e-3 → "99.9 %"), trailing zeros dropped. */
export const pct = (p: number) => {
  if (!(p > 0)) return '100 %';
  const dec = Math.min(10, Math.max(0, Math.ceil(-Math.log10(p) - 1e-9) - 1 + 1));
  const t = (100 * (1 - p)).toFixed(dec);
  return `${t.includes('.') ? t.replace(/0+$/, '').replace(/\.$/, '') : t} %`;
};
const prob = (p: number) => (p >= 0.01 ? `${+(100 * p).toPrecision(3)} %` : p >= 1e-30 ? `${p.toExponential(2)} (${+(100 * p).toPrecision(3)} %)` : '< 1e-30');
const db = (v: number) => `${v.toFixed(2)} dB`;
const minutes = (m: number) => (m >= 1440 ? `${+(m / 1440).toPrecision(3)} days` : m >= 60 ? `${+(m / 60).toPrecision(3)} h` : m >= 1 ? `${+m.toPrecision(3)} min` : m * 60 >= 1e-6 ? `${+(m * 60).toPrecision(3)} s` : '< 1 µs');
const modelName = (m: FadingModel) => {
  const f = m.fast === 'rayleigh' ? 'Rayleigh' : m.fast === 'rician' ? `Rician K = ${+(10 * Math.log10(m.k)).toFixed(1)} dB` : '';
  const s = m.sigma > 0 ? `log-normal σ = ${m.sigma} dB` : '';
  const d = m.fast !== 'none' && m.branches > 1 ? `, ${m.branches}-branch ${m.combining === 'mrc' ? 'MRC' : 'selection'}` : '';
  return (f && s ? `${f} + ${s}` : f || s) + d;
};

const NAME: Record<string, string> = { kDb: 'Rician K-factor', sigma: 'Shadowing std. dev.', branches: 'Diversity branches', avail: 'Availability', margin: 'Fade margin', budget: 'Budget margin' };
const HOW = 'A fading signal spends part of the time (or of the area) below its mean. The fade margin is how far the mean sits above the receiver threshold; the larger it is, the rarer the fades that cross the threshold:';

export function compute(st: LinkMarginState): CalcReport {
  try {
    return run(st);
  } catch (err) {
    return errorReport(ID, err);
  }
}

function modelOf(s: LinkMarginState): FadingModel {
  return { fast: s.fast, k: 10 ** (s.kDb / 10), sigma: s.sigma, branches: Math.max(1, Math.round(s.branches)), combining: s.combining === 'sc' ? 'sc' : 'mrc' };
}

function run(st: LinkMarginState): CalcReport {
  const s: LinkMarginState = { ...st };
  for (const k of ['kDb', 'sigma', 'branches', 'avail', 'margin'] as const) {
    if (typeof s[k] !== 'number' || !Number.isFinite(s[k])) throw new InputError(`${NAME[k]} is not a number.`, [`${NAME[k]} needs a finite number.`]);
  }
  if (s.budget != null && !Number.isFinite(s.budget)) throw new InputError('Budget margin is not a number.', ['Enter the margin of your link budget in dB, or leave the box blank.']);
  if (!['rayleigh', 'rician', 'none'].includes(s.fast)) s.fast = 'rayleigh';
  if (s.fast === 'none' && !(s.sigma > 0))
    throw new InputError('With no fast fading the shadowing standard deviation must be more than 0 dB.', [
      'Without multipath fading and without shadowing the received power never changes, so the link is either always up (margin above 0 dB) or always down. There is no availability to trade against margin.',
      'To fix it, enter the shadowing standard deviation of your environment (4–8 dB outdoors), or choose Rayleigh or Rician fast fading.',
    ]);
  const m = modelOf(s);
  if (s.fast === 'none') m.branches = 1;
  const warnings: string[] = [];
  const notes: string[] = [];

  let p: number;
  if (s.solveFor === 'margin') {
    if (!(s.avail > 0 && s.avail < 100))
      throw new InputError(s.avail >= 100 ? 'Availability must be less than 100 %.' : 'Availability must be more than 0 %.', [
        HOW,
        { eq: 'P_out = P(received power < threshold),  A = 1 − P_out' },
        s.avail >= 100
          ? 'A fading channel has no upper bound on its fade depth, so no finite margin gives 100 %. Enter the availability you need with its nines, such as 99.99 %.'
          : 'An availability of 0 % means the link is never up, which needs no margin at all. Enter a positive availability such as 90 % or 99 %.',
      ]);
    p = 1 - s.avail / 100;
    const M = marginFor(p, m);
    if (M == null) {
      const low = outage(M_LO, m) < p; // even the lowest margin leaves less outage than asked: the answer is below −150 dB
      return failReport(ID, low ? `An availability of ${s.avail} % would need a fade margin below −150 dB with this fading.` : `An availability of ${s.avail} % would need a fade margin above ${M_HI} dB with this fading.`, [
        HOW,
        { eq: `P_out = ${p.toExponential(2)}` },
        low
          ? 'Such a low availability means the mean received power may sit far below the threshold: with this much shadowing the link still closes now and then even at −150 dB. Ask for a higher availability, or reduce the shadowing standard deviation.'
          : 'Deep fades are rare but unbounded: on a single Rayleigh branch every extra nine of availability costs about 10 dB of margin, and wide shadowing adds more. To fix it, add diversity branches (each one cuts the margin needed by tens of dB at high availability), reduce the shadowing, or accept a lower availability.',
      ], { solveFor: s.solveFor });
    }
    s.margin = M;
  } else {
    p = outage(s.margin, m);
    // never write 100 % back: the box would then refuse the margin solve. Below 1e-12 outage it reads 99.9999999999 %.
    s.avail = 100 * (1 - Math.max(p, P_FLOOR));
  }

  const item = (key: string, label: string, value: number | null, unit: string, display: string, extra: Partial<ResultItem> = {}): ResultItem => ({ key, label, value, unit, display, ...extra });
  const primary: ResultItem[] = [];
  if (s.solveFor === 'margin') primary.push(item('margin', 'Required fade margin', s.margin, 'dB', db(s.margin), { symbol: 'M', primary: true, solved: true, note: `for ${pct(p)} availability` }));
  else primary.push(item('avail', 'Availability', s.avail, '%', p < P_FLOOR ? '> 99.9999999999 %' : pct(p), { symbol: 'A', primary: true, solved: true, note: `with ${db(s.margin)} fade margin` }));
  primary.push(item('outage', 'Outage probability', p, '', prob(p), { symbol: 'P_out', primary: true, note: p >= 1e-30 ? `${minutes(p * MIN_PER_YEAR)} per year if time-based` : 'no measurable outage' }));

  const rest: ResultItem[] = [];
  let pBudget: number | null = null;
  const solveM = s.solveFor === 'margin';
  if (s.budget != null) {
    const spare = s.budget - s.margin;
    pBudget = outage(s.budget, m);
    // the spare margin compares the budget with the margin needed: only meaningful when that margin was solved
    if (solveM) primary.push(item('spare', 'Margin left over', spare, 'dB', db(spare), { symbol: 'ΔM', primary: true, tone: spare >= 0 ? 'pass' : 'fail', note: `budget ${db(s.budget)} − needed ${db(s.margin)}` }));
    primary.push(item('availBudget', 'Availability with budget', 100 * (1 - pBudget), '%', pct(pBudget), { symbol: 'A_lb', primary: true, tone: solveM ? (spare >= 0 ? 'pass' : 'fail') : '', note: `outage ${prob(pBudget)}` }));
    if (solveM && spare < 0) warnings.push(`The link budget leaves ${db(s.budget)}, ${db(-spare)} short of the ${db(s.margin)} this fading needs: availability drops to ${pct(pBudget)}. Add power, antenna gain or diversity, or shorten the path.`);
  }

  // ── comparison of the models at the same outage
  const nines = -Math.log10(p);
  const g = 'Same availability, other models';
  const cmp: [string, string, FadingModel][] = [];
  const base = { k: m.k, branches: 1, combining: m.combining };
  cmp.push(['mRay', 'Rayleigh, no shadowing', { ...base, fast: 'rayleigh', sigma: 0 }]);
  if (m.fast === 'rician') cmp.push(['mRic', `Rician K = ${s.kDb} dB, no shadowing`, { ...base, fast: 'rician', sigma: 0 }]);
  if (m.sigma > 0) cmp.push(['mLn', `Log-normal σ = ${s.sigma} dB only`, { ...base, fast: 'none', sigma: m.sigma }]);
  if (m.sigma > 0 && m.fast !== 'none' && m.branches > 1) cmp.push(['mComp', 'Fast fading + shadowing, 1 branch', { ...m, branches: 1 }]);
  for (const [key, label, mm] of cmp) {
    const M = marginFor(p, mm);
    rest.push(item(key, label, M, 'dB', M == null ? `> ${M_HI} dB` : db(M), { group: g }));
  }
  if (m.fast !== 'none' && m.branches > 1) {
    const M1 = marginFor(p, { ...m, branches: 1 });
    if (M1 != null) rest.push(item('divGain', 'Diversity gain', M1 - s.margin, 'dB', db(M1 - s.margin), { symbol: 'G_div', group: 'Diversity', note: `${m.branches} branches, ${m.combining === 'mrc' ? 'MRC' : 'selection'}` }));
  }
  rest.push(
    item('nines', 'Nines of availability', p > 0 ? nines : null, '', p > 0 ? nines.toFixed(2) : '> 300 (no outage in double precision)', { group: 'Availability' }),
    item('downtime', 'Downtime per year', p * MIN_PER_YEAR, 'min', minutes(p * MIN_PER_YEAR), { group: 'Availability', note: 'if the availability is a time fraction' }),
    item('perHour', 'Downtime per hour', p * 3600, 's', minutes(p * 60), { group: 'Availability' }),
  );

  // ── warnings at the model limits
  if (m.fast !== 'none' && m.sigma > 0 && m.branches > 1) notes.push('Diversity branches fade independently but share the shadowing (co-located antennas), so diversity reduces only the fast-fading part of the margin.');
  if (m.fast === 'rician' && s.kDb > 15) warnings.push(`K = ${s.kDb} dB is an almost steady signal: the fast-fading margin is small, and slower effects (rain, ducting, antenna movement) usually set the real availability. Check them separately.`);
  if (solveM && m.fast !== 'none' && m.sigma === 0 && p > 0 && nines > 4 && m.branches === 1) warnings.push(`Single-branch fading at ${pct(p)} needs about 10 dB per extra nine. Space diversity (L = 2 MRC) would save ${(() => { const M2 = marginFor(p, { ...m, branches: 2, combining: 'mrc' }); return M2 == null ? 'a lot' : db(s.margin - M2); })()}.`);
  if (s.solveFor === 'avail' && s.margin < 0) warnings.push('The fade margin is negative: the mean received power is below the threshold, so the link is down most of the time.');
  notes.push(
    'The margin is relative to the local mean power (fast fading) or the median of the area (shadowing), as a path-loss model predicts it.',
    'Availability is a fraction of locations for a fixed user, or of the time for a moving one; a time availability assumes the fading statistics hold over the period.',
  );
  if (m.fast === 'rician' || (m.fast !== 'none' && m.branches > 1)) notes.push('Diversity branches are assumed independent and equally strong (same mean, same K).');

  const report: CalcReport = { calc: ID, ok: true, solveFor: s.solveFor, results: [...primary, ...rest], graphs: [], tables: [], warnings, notes };
  if (solveM && s.budget != null && pBudget != null) report.status = s.budget >= s.margin ? { text: 'MARGIN OK', tone: 'pass' } : { text: 'SHORT', tone: 'fail' };
  report.summary = `${modelName(m)} · ${pct(p)} availability needs ${db(s.margin)}`;
  report.details = { model: m, outage: p, margin: s.margin, availability: s.avail };
  report.graphs = graphs(s, m, p);
  report.tables = [table(p, m)];
  return report;
}

function table(p: number, m: FadingModel): TableSpec {
  const avs = [90, 99, 99.9, 99.99, 99.999];
  const cols: [string, string, FadingModel][] = [
    ['ray', 'Rayleigh', { fast: 'rayleigh', k: 1, sigma: 0, branches: 1, combining: 'mrc' }],
    ['mrc2', 'Rayleigh, 2-br. MRC', { fast: 'rayleigh', k: 1, sigma: 0, branches: 2, combining: 'mrc' }],
    ['ln8', 'Log-normal 8 dB', { fast: 'none', k: 1, sigma: 8, branches: 1, combining: 'mrc' }],
    ['yours', 'Your model', m],
  ];
  const rows = avs.map((a) => {
    const r: Record<string, number | string | null> = { a };
    for (const [k, , mm] of cols) r[k] = marginFor(1 - a / 100, mm);
    return r;
  });
  return {
    id: 'margins',
    title: 'Fade margin needed (dB) for common availabilities',
    columns: [{ key: 'a', label: 'Availability', unit: '%' }, ...cols.map(([key, label]) => ({ key, label, unit: 'dB' }))],
    rows,
    display: rows.map((r) => {
      const d: Record<string, string> = { a: `${r.a} %` };
      for (const [k] of cols) d[k] = r[k] == null ? `> ${M_HI}` : (r[k] as number).toFixed(1);
      return d;
    }),
    note: `Your model: ${modelName(m)}; your target outage is ${prob(p)}.`,
  };
}

function graphs(s: LinkMarginState, m: FadingModel, p: number): GraphSpec[] {
  const Ms = Array.from({ length: 71 }, (_, i) => -10 + i);
  const FLOOR = 1e-9;
  const curve = (mm: FadingModel) => Ms.map((M) => Math.max(outage(M, mm), FLOOR));
  const series: NonNullable<GraphSpec['series']> = [{ label: 'Your model', x: Ms, y: curve(m), width: 2.4, color: '#1f4e5f' }];
  const ray: FadingModel = { fast: 'rayleigh', k: 1, sigma: 0, branches: 1, combining: 'mrc' };
  if (!(m.fast === 'rayleigh' && m.sigma === 0 && m.branches === 1)) series.push({ label: 'Rayleigh', x: Ms, y: curve(ray), width: 1.4, dash: [5, 4], color: '#9a8f7a' });
  if (m.fast === 'rician' && (m.sigma > 0 || m.branches > 1)) series.push({ label: `Rician K ${s.kDb} dB`, x: Ms, y: curve({ ...m, sigma: 0, branches: 1 }), width: 1.4, dash: [2, 3], color: '#c47b17' });
  if (m.sigma > 0 && m.fast !== 'none') series.push({ label: `Log-normal ${s.sigma} dB`, x: Ms, y: curve({ ...m, fast: 'none', branches: 1 }), width: 1.4, dash: [6, 3], color: '#6b5b95' });
  if (m.fast !== 'none' && m.branches > 1) series.push({ label: 'No diversity', x: Ms, y: curve({ ...m, branches: 1 }), width: 1.4, dash: [3, 3], color: '#4f8a8b' });
  const vlines: NonNullable<GraphSpec['vlines']> = [];
  if (s.budget != null && s.budget >= -10 && s.budget <= 60) vlines.push({ value: s.budget, label: `budget ${s.budget} dB`, color: s.budget >= s.margin ? '#2f7d4f' : '#8b1e1e', dash: [5, 4] });
  const markers = s.margin >= -10 && s.margin <= 60 && p >= FLOOR ? [{ x: s.margin, y: p, label: `${s.margin.toFixed(1)} dB · ${prob(p)}` }] : [];
  const Ls = [1, 2, 3, 4, 5, 6, 7, 8];
  // graph points to 0.001 dB (the cards keep the full precision)
  const needL = (comb: Combining) => Ls.map((L) => (L === m.branches && comb === m.combining && m.fast !== 'none' ? s.margin : marginFor(p, { ...m, fast: m.fast === 'none' ? 'rayleigh' : m.fast, branches: L, combining: comb }, 1e-3)) ?? M_HI);
  return [
    {
      id: 'outage',
      title: 'Outage probability vs fade margin',
      x: { label: 'Fade margin', unit: 'dB' },
      y: [{ id: 'p', label: 'Outage probability', unit: '', log: true, min: FLOOR, max: 1 }],
      series,
      hlines: [{ value: Math.max(p, FLOOR), label: `target ${prob(p)}`, color: '#8b1e1e', dash: [5, 4] }],
      vlines,
      markers,
    },
    {
      id: 'diversity',
      title: 'Fade margin needed vs diversity branches',
      subtitle: `at ${pct(p)} availability${m.fast === 'none' ? ' (Rayleigh fast fading assumed)' : ''}`,
      x: { label: 'Diversity branches L', unit: '', integer: true },
      y: [{ id: 'm', label: 'Fade margin', unit: 'dB' }],
      series: [
        { label: 'MRC', x: Ls, y: needL('mrc'), width: 2.2, color: '#1f4e5f' },
        { label: 'Selection', x: Ls, y: needL('sc'), width: 2.2, color: '#c47b17', dash: [5, 3] },
      ],
      markers: m.fast !== 'none' ? [{ x: m.branches, y: s.margin, label: `L = ${m.branches}` }] : [],
    },
  ];
}

export const def: CalcDef<LinkMarginState> = {
  id: ID,
  version: '0.1.0',
  method:
    'Fade margin ↔ outage: Rayleigh P_out = 1 − exp(−10^(−M/10)) (Rappaport §5.6; Goldsmith §3.2.4), Rician via the Marcum Q-function as a Poisson mixture of gamma CDFs (Simon & Alouini eq. 2.16; Proakis §2.3), log-normal shadowing Q(M/σ) (Rappaport §4.9.2) and the Suzuki composite by a 0.2 dB trapezoid in the local margin (Stüber §2.4.2); L-branch selection (P₁^L) and maximal-ratio combining (non-central χ², 2L degrees of freedom; Goldsmith ch. 7). Solve-for bisects the monotone outage curve.',
  fields,
  defaults,
  solve: {
    default: 'margin',
    analysis: 'avail',
    options: [
      { key: 'margin', label: 'Fade margin for an availability' },
      { key: 'avail', label: 'Availability from a fade margin' },
    ],
  },
  compute,
  examples: [
    { id: 'urban-99', label: 'Urban mobile: Rayleigh + 6 dB shadowing, 99 %, budget 25 dB', state: defaults() },
    { id: 'rayleigh-9999', label: 'Rayleigh, 99.99 % on one antenna: about 40 dB', state: { solveFor: 'margin', fast: 'rayleigh', sigma: 0, branches: 1, combining: 'mrc', avail: 99.99, budget: null } },
    { id: 'mrc-2', label: 'Same 99.99 % with 2-branch MRC diversity', state: { solveFor: 'margin', fast: 'rayleigh', sigma: 0, branches: 2, combining: 'mrc', avail: 99.99, budget: null } },
    { id: 'rician-los', label: 'LOS link, Rician K = 10 dB, 99.9 %', state: { solveFor: 'margin', fast: 'rician', kDb: 10, sigma: 0, branches: 1, combining: 'mrc', avail: 99.9, budget: 15 } },
    { id: 'cell-edge', label: 'Cell-edge shadowing only: σ = 8 dB, 90 % → 10.25 dB', state: { solveFor: 'margin', fast: 'none', sigma: 8, branches: 1, combining: 'mrc', avail: 90, budget: null } },
    { id: 'avail-from-margin', label: 'Availability of a 20 dB margin, Rayleigh + 8 dB shadowing', state: { solveFor: 'avail', fast: 'rayleigh', sigma: 8, branches: 1, combining: 'mrc', margin: 20, budget: null } },
  ],
};
