/** Equalizer Q factor — calculator definition (inputs, linked Q / octaves / bandwidth, report). DOM-free. */

import type { CalcDef, CalcReport, GraphSpec, ResultItem, TableSpec } from '@/core/calc/types';
import { InputError, errorReport, failReport } from '@/core/calc/types';
import type { FieldSpec, NumberField } from '@/core/form/form';
import { si } from '@/core/units';
import { U_FREQ } from '@/core/unitsets';
import { type Spacing, SPACING_OCT, biquadDb, bellDb, digitalMidEdges, edges, isoBands, logspace, nFromQ, peakingBiquad, qDigital, qFromN, threeDbEdges } from './model';

export type Given = 'q' | 'n' | 'bw';

export interface EqState {
  /** Which of Q, octaves and bandwidth is typed; the other two are computed */
  given: Given;
  f0: number;
  f0Unit: string;
  q: number;
  /** bandwidth in octaves */
  n: number;
  /** bandwidth f₂ − f₁ in Hz */
  bw: number;
  bwUnit: string;
  gain: number;
  realisation: 'analog' | 'digital';
  fs: number;
  fsUnit: string;
  spacing: Spacing;
}

export const defaults = (): EqState => ({
  given: 'q',
  f0: 1000,
  f0Unit: 'kHz',
  q: 2,
  n: nFromQ(2),
  bw: 500,
  bwUnit: 'Hz',
  gain: 6,
  realisation: 'analog',
  fs: 48000,
  fsUnit: 'kHz',
  spacing: '1/3',
});

const ID = 'audio/equalizer-q-factor';
// Q and octave limits map exactly onto each other (nFromQ is the exact inverse of qFromN).
export const Q_MIN = 0.01;
export const Q_MAX = 1e5;
const N_MIN = nFromQ(Q_MAX);
const N_MAX = nFromQ(Q_MIN);
const F0_MIN = 0.01;
const F0_MAX = 1e9;
const U_F = { ...U_FREQ, mHz: 1e-3 };

/** ◎ on a typed row hands the input over to Q (or octaves); ◎ on a computed row makes it the input. */
const linked = (key: Given): Pick<NumberField, 'solvable' | 'solvedWhen' | 'onSolve' | 'onUnsolve'> => ({
  solvable: true,
  solvedWhen: (_s, root) => root.given !== key,
  onSolve: (_s, root) => (root.given = key === 'q' ? 'n' : 'q'),
  onUnsolve: (_s, root) => (root.given = key),
});

const fields: FieldSpec[] = [
  {
    kind: 'section',
    title: 'Band',
    fields: [
      { kind: 'number', key: 'f0', symbol: 'f₀', label: 'Centre frequency', units: U_F, unitKey: 'f0Unit', min: F0_MIN, max: F0_MAX, limitNote: 'A band needs a centre frequency above 0 Hz; the band edges sit an equal number of octaves either side of it.', help: 'Geometric centre of the band: f₀ = √(f₁·f₂). For a peaking EQ this is where the boost or cut is largest.' },
      { kind: 'number', key: 'q', symbol: 'Q', label: 'Quality factor', min: Q_MIN, max: Q_MAX, limitNote: 'Q from 0.01 (about 13 octaves wide) to 100 000 covers every practical filter.', ...linked('q'), help: 'Q = f₀/(f₂ − f₁). Higher Q is a narrower band. Type here, or click ◎ on octaves or bandwidth to enter that instead.' },
      { kind: 'number', key: 'n', symbol: 'N', label: 'Bandwidth', suffix: 'oct', min: N_MIN, max: N_MAX, limitNote: 'Bandwidths from about 0.00001 to 13 octaves match the Q range 100 000 … 0.01.', ...linked('n'), help: 'Width of the band in octaves: f₂/f₁ = 2^N. 1/3 octave is the classic graphic-EQ band.' },
      { kind: 'number', key: 'bw', symbol: 'BW', label: 'Bandwidth', units: U_F, unitKey: 'bwUnit', min: F0_MIN / Q_MAX, max: F0_MAX / Q_MIN, limitNote: 'The bandwidth must be more than 0 Hz.', ...linked('bw'), help: 'Width of the band in hertz, f₂ − f₁ = f₀/Q.' },
    ],
  },
  {
    kind: 'section',
    title: 'Bell filter',
    fields: [
      { kind: 'number', key: 'gain', symbol: 'G', label: 'Boost / cut at f₀', suffix: 'dB', min: -60, max: 60, help: 'Peak gain of the peaking (bell) filter; negative for a cut. The cookbook bell reaches half this gain in dB at f₁ and f₂.' },
      {
        kind: 'select', key: 'realisation', label: 'Filter',
        options: [
          { value: 'analog', label: 'Analog prototype' },
          { value: 'digital', label: 'Digital biquad (RBJ)' },
        ],
        help: 'Analog: the cookbook’s s-domain bell. Digital: its bilinear-transform biquad at the sample rate below, with coefficients in the Tables tab.',
        // switching to digital must not turn a working band into an error: raise the sample rate above 2·f₀ if needed
        apply: (v, s) => {
          if (v === 'digital' && Number.isFinite(s.f0) && !(s.fs > 2 * s.f0)) s.fs = [44100, 48000, 96000, 192000, 384000].find((r) => r > 2.2 * s.f0) ?? Math.ceil((4 * s.f0) / 1000) * 1000;
        },
      },
      { kind: 'number', key: 'fs', symbol: 'F_s', label: 'Sample rate', units: U_FREQ, unitKey: 'fsUnit', min: 1, max: 1e10, limitNote: 'A sample rate must be more than 0 Hz.', visible: (s) => s.realisation === 'digital', help: 'Sample rate of the digital filter (44.1 kHz, 48 kHz, 96 kHz…). f₀ must stay below F_s/2.' },
    ],
  },
  {
    kind: 'section',
    title: 'Graphic EQ',
    fields: [
      {
        kind: 'select', key: 'spacing', label: 'Band spacing',
        options: [
          { value: '1', label: '1 octave (10 bands)' },
          { value: '2/3', label: '2/3 octave (15 bands)' },
          { value: '1/3', label: '1/3 octave (31 bands)' },
        ],
        help: 'Band centres follow the ISO 266 preferred frequencies. The table lists them with the Q at which neighbouring bands meet at their edges.',
      },
    ],
  },
];

const finite = (x: unknown): x is number => typeof x === 'number' && Number.isFinite(x);
const fmtF = (f: number) => si(f, 'Hz', 4);
const fmtQ = (q: number) => +q.toPrecision(5) + '';
const fmtN = (n: number) => `${+n.toPrecision(5)} oct`;
const dB = (x: number) => `${x >= 0 ? '+' : '−'}${Math.abs(x).toFixed(2)} dB`;
const LABEL: Record<string, string> = { f0: 'Centre frequency', q: 'Quality factor', n: 'Bandwidth in octaves', bw: 'Bandwidth', gain: 'Boost or cut', fs: 'Sample rate' };

export function compute(st: EqState): CalcReport {
  try {
    return run(st);
  } catch (e) {
    return errorReport(ID, e);
  }
}

function run(st: EqState): CalcReport {
  const s: EqState = { ...st };
  if (!['q', 'n', 'bw'].includes(s.given)) s.given = 'q';
  for (const k of ['f0', s.given, 'gain'] as const) if (!finite(s[k])) throw new InputError(`${LABEL[k]} is not a number.`, ['The band is described by numbers: a frequency in hertz, a Q or a width in octaves, and a gain in dB.', `Type a finite number into ${LABEL[k].toLowerCase()}, such as 1k, 2 or 0.333.`]);
  if (!(s.f0 > 0)) throw new InputError('Centre frequency must be more than 0.', ['The band edges sit an equal number of octaves above and below the centre frequency, so it must be above 0 Hz.', 'Enter the frequency the band is centred on, such as 1 kHz.']);
  const digital = s.realisation === 'digital';
  if (digital && !(finite(s.fs) && s.fs > 0)) throw new InputError('Sample rate must be more than 0.', ['A digital filter processes samples taken at a fixed rate, which is above 0 Hz.', 'Enter the sample rate of the system, such as 44.1 kHz or 48 kHz.']);
  if (digital && s.f0 >= s.fs / 2)
    throw new InputError(`The centre frequency (${fmtF(s.f0)}) must be below half the sample rate (${fmtF(s.fs / 2)}).`, [
      'A sampled signal can only represent frequencies below half the sample rate (the Nyquist frequency); the biquad’s response repeats above it, so a bell cannot be centred there.',
      { eq: 'f₀ < F_s / 2' },
      `Lower the centre frequency below ${fmtF(s.fs / 2)}, or raise the sample rate above ${fmtF(2 * s.f0)}.`,
    ]);

  // ── the linked trio: one typed, two computed
  let q: number;
  if (s.given === 'q') {
    if (!(s.q > 0)) throw new InputError('Quality factor must be more than 0.', ['Q = f₀/(f₂ − f₁) is positive for any band of finite width.', 'Enter a Q above 0 (0.7 is broad, 10 is narrow).']);
    q = s.q;
  } else if (s.given === 'n') {
    if (!(s.n > 0)) throw new InputError('Bandwidth in octaves must be more than 0.', ['A band from f₁ to f₂ is log₂(f₂/f₁) octaves wide, which is above 0 for any real band.', 'Enter a width above 0 octaves, such as 1/3 (0.333).']);
    q = Math.min(Q_MAX, Math.max(Q_MIN, qFromN(s.n))); // the clamp only absorbs rounding at the limits
  } else {
    if (!(s.bw > 0)) throw new InputError('Bandwidth must be more than 0.', ['The bandwidth f₂ − f₁ of a real band is above 0 Hz.', 'Enter a bandwidth above 0 Hz.']);
    q = s.f0 / s.bw;
    if (q < Q_MIN)
      return failReport(ID, `The bandwidth (${fmtF(s.bw)}) is more than 100 times the centre frequency (${fmtF(s.f0)}).`, [
        'The band edges sit symmetrically on a log scale around f₀, so the lower edge can never reach 0 Hz; a band more than 100 times wider than f₀ would need a Q below 0.01 (over 13 octaves), beyond this page’s range.',
        { eq: 'Q = f₀ / BW' },
        `Use a bandwidth below ${fmtF(s.f0 / Q_MIN)}, or a higher centre frequency.`,
      ]);
    if (q > Q_MAX)
      return failReport(ID, `The bandwidth (${fmtF(s.bw)}) is too narrow for a ${fmtF(s.f0)} centre frequency.`, [
        'Q is the centre frequency divided by the bandwidth; this band would need a Q above 100 000, far beyond any audio filter and outside this page’s range.',
        { eq: 'Q = f₀ / BW' },
        `Use a bandwidth above ${fmtF(s.f0 / Q_MAX)}.`,
      ]);
  }
  const n = s.given === 'n' ? s.n : nFromQ(q);
  const bw = s.given === 'bw' ? s.bw : s.f0 / q;
  const { f1, f2 } = edges(s.f0, n);
  const f0 = s.f0;
  const g = s.gain;
  const warnings: string[] = [];
  const notes: string[] = [];

  const item = (key: string, label: string, value: number | null, unit: string, display: string, extra: Partial<ResultItem> = {}): ResultItem => ({ key, label, value: value != null && Number.isFinite(value) ? value : null, unit, display, ...extra });
  const solved = (k: Given) => s.given !== k;
  const results: ResultItem[] = [
    item('q', 'Quality factor', q, '', fmtQ(q), { symbol: 'Q', primary: true, solved: solved('q'), note: 'f₀ / (f₂ − f₁)' }),
    item('n', 'Bandwidth in octaves', n, 'oct', fmtN(n), { symbol: 'N', primary: true, solved: solved('n'), note: `log₂(f₂/f₁) · ${+(n * 12).toPrecision(4)} semitones` }),
    item('bw', 'Bandwidth', bw, 'Hz', si(bw, 'Hz', 4), { symbol: 'BW', primary: true, solved: solved('bw'), note: `${+((bw / f0) * 100).toPrecision(4)} % of f₀` }),
    item('f1', 'Lower edge', f1, 'Hz', fmtF(f1), { symbol: 'f₁', primary: true, note: 'f₀ · 2^(−N/2)' }),
    item('f2', 'Upper edge', f2, 'Hz', fmtF(f2), { symbol: 'f₂', primary: true, note: 'f₀ · 2^(N/2)' }),
  ];

  // ── bell filter (analog prototype)
  const gb = 'Bell filter (cookbook peaking EQ)';
  const e3 = threeDbEdges(f0, q, g);
  results.push(
    item('gainF0', 'Gain at f₀', bellDb(f0, f0, q, g), 'dB', dB(bellDb(f0, f0, q, g)), { group: gb }),
    item('gainEdge', 'Gain at f₁ and f₂', bellDb(f1, f0, q, g), 'dB', dB(bellDb(f1, f0, q, g)), { group: gb, note: 'half the gain in dB — the cookbook’s bandwidth definition' }),
    item('f1x3', 'Lower edge, 3 dB from the peak', e3?.f1 ?? null, 'Hz', e3 ? fmtF(e3.f1) : '— (|G| ≤ 3 dB)', { group: gb }),
    item('f2x3', 'Upper edge, 3 dB from the peak', e3?.f2 ?? null, 'Hz', e3 ? fmtF(e3.f2) : '— (|G| ≤ 3 dB)', { group: gb }),
    item('q3', 'Q measured 3 dB from the peak', e3?.q3 ?? null, '', e3 ? fmtQ(e3.q3) : '—', { group: gb, note: e3 ? `${fmtN(nFromQ(e3.q3))} wide` : 'needs a boost or cut of more than 3.01 dB' }),
  );
  if (g === 0) notes.push('0 dB gain: the bell is flat. Q, octaves and the band edges still describe the band the filter will act on.');
  else if (!e3) notes.push('With a boost or cut of 3 dB or less there are no “3 dB from the peak” edges; the cookbook’s half-gain edges f₁ and f₂ still apply.');

  // ── digital biquad
  const tables: TableSpec[] = [];
  let bq: ReturnType<typeof peakingBiquad> | null = null;
  let dEdges: { f1: number; f2: number } | null = null;
  if (digital) {
    bq = peakingBiquad(f0, q, g, s.fs);
    dEdges = digitalMidEdges(bq, f0, g, s.fs);
    const qd = qDigital(n, f0, s.fs);
    const gd = 'Digital biquad';
    results.push(
      item('gainF0Digital', 'Gain at f₀ (digital)', biquadDb(bq, f0, s.fs), 'dB', dB(biquadDb(bq, f0, s.fs)), { group: gd }),
      item('f1Digital', 'Half-gain lower edge (digital)', dEdges?.f1 ?? null, 'Hz', dEdges ? fmtF(dEdges.f1) : '—', { group: gd }),
      item('f2Digital', 'Half-gain upper edge (digital)', dEdges?.f2 ?? null, 'Hz', dEdges ? fmtF(dEdges.f2) : '—', { group: gd }),
      item('nDigital', 'Bandwidth of the digital bell', dEdges ? Math.log2(dEdges.f2 / dEdges.f1) : null, 'oct', dEdges ? fmtN(Math.log2(dEdges.f2 / dEdges.f1)) : '—', { group: gd, note: 'with the Q above' }),
      item('qDigital', 'Cookbook digital Q for N octaves', qd, '', fmtQ(qd), { group: gd, note: 'approximate: 1/Q = 2 sinh(ln2/2 · N · ω₀/sin ω₀)' }),
    );
    const c = bq;
    tables.push({
      id: 'biquad',
      title: 'Biquad coefficients (normalised, a₀ = 1)',
      columns: [{ key: 'coef', label: 'Coefficient', align: 'left' }, { key: 'value', label: 'Value' }],
      rows: (['b0', 'b1', 'b2', 'a1', 'a2'] as const).map((k) => ({ coef: k, value: c[k] })),
      display: (['b0', 'b1', 'b2', 'a1', 'a2'] as const).map((k) => ({ coef: k.replace(/(\d)/, (d) => '₀₁₂'[+d]), value: c[k].toPrecision(12) })),
      note: `y[n] = b₀x[n] + b₁x[n−1] + b₂x[n−2] − a₁y[n−1] − a₂y[n−2] at F_s = ${fmtF(s.fs)}. Direct form I; the signs of a₁ and a₂ follow the cookbook.`,
    });
    if (dEdges && g !== 0 && Math.abs(Math.log2(dEdges.f2 / dEdges.f1) / n - 1) > 0.05)
      warnings.push(`Near the Nyquist frequency the digital bell is ${Math.abs((Math.log2(dEdges.f2 / dEdges.f1) / n - 1) * 100).toFixed(1)} % ${Math.log2(dEdges.f2 / dEdges.f1) > n ? 'wider' : 'narrower'} than the analog one with the same Q. For about the intended width use the cookbook digital Q (${fmtQ(qd)}, an approximation that is less exact close to Nyquist), or a higher sample rate.`);
    if (f2 >= s.fs / 2) warnings.push(`The analog upper edge (${fmtF(f2)}) lies above F_s/2 = ${fmtF(s.fs / 2)}: the digital bell is squeezed against the Nyquist frequency and cannot match the analog shape.`);
  }

  // ── graphic EQ
  const sp = SPACING_OCT[s.spacing] ?? 1 / 3;
  const bands = isoBands(s.spacing);
  const qm = qFromN(sp);
  const near = bands.reduce((a, b) => (Math.abs(Math.log(b.exact / f0)) < Math.abs(Math.log(a.exact / f0)) ? b : a));
  const ge = 'Graphic EQ';
  results.push(
    item('qMatch', `Q of a ${s.spacing}-octave band`, qm, '', fmtQ(qm), { group: ge, note: 'neighbouring bands meet at their edges' }),
    item('nearestBand', 'Nearest ISO 266 band', near.nominal, 'Hz', `${fmtF(near.nominal)} (exact ${si(near.exact, 'Hz', 6)})`, { group: ge }),
    item('bandCount', 'Bands, 20 Hz to 20 kHz', bands.length, '', `${bands.length}`, { group: ge }),
  );
  tables.push({
    id: 'iso',
    title: `ISO 266 band centres, ${s.spacing} octave`,
    columns: [{ key: 'nominal', label: 'Nominal', unit: 'Hz' }, { key: 'exact', label: 'Exact 1000·10^(k/10)', unit: 'Hz' }, { key: 'f1', label: 'Lower edge', unit: 'Hz' }, { key: 'f2', label: 'Upper edge', unit: 'Hz' }],
    rows: bands.map((b) => ({ nominal: b.nominal, exact: b.exact, f1: b.exact * 10 ** (-sp * 0.15), f2: b.exact * 10 ** (sp * 0.15) })),
    display: bands.map((b) => ({ nominal: si(b.nominal, 'Hz', 3), exact: si(b.exact, 'Hz', 6), f1: si(b.exact * 10 ** (-sp * 0.15), 'Hz', 4), f2: si(b.exact * 10 ** (sp * 0.15), 'Hz', 4) })),
    note: `Base-10 series: one third-octave is a ratio of 10^0.1 = 1.2589 (2^(1/3) = 1.2599). Edges at 10^(±${s.spacing === '1' ? '0.15' : s.spacing === '2/3' ? '0.1' : '0.05'}) times the exact centre. A matching band has Q = ${fmtQ(qm)}.`,
  });
  const refN: [string, number][] = [['2', 2], ['1½', 1.5], ['1', 1], ['2/3', 2 / 3], ['1/2', 0.5], ['1/3', 1 / 3], ['1/6', 1 / 6], ['1/12', 1 / 12]];
  tables.push({
    id: 'reference',
    title: `Q and octaves at f₀ = ${fmtF(f0)}`,
    columns: [{ key: 'n', label: 'Octaves' }, { key: 'q', label: 'Q' }, { key: 'f1', label: 'f₁', unit: 'Hz' }, { key: 'f2', label: 'f₂', unit: 'Hz' }, { key: 'bw', label: 'BW', unit: 'Hz' }],
    rows: refN.map(([, nn]) => ({ n: nn, q: qFromN(nn), f1: edges(f0, nn).f1, f2: edges(f0, nn).f2, bw: f0 / qFromN(nn) })),
    display: refN.map(([lab, nn]) => ({ n: lab, q: qFromN(nn).toFixed(3), f1: fmtF(edges(f0, nn).f1), f2: fmtF(edges(f0, nn).f2), bw: fmtF(f0 / qFromN(nn)) })),
  });

  if (f2 > 20e3 && f0 <= 20e3) notes.push(`The upper edge (${fmtF(f2)}) is above 20 kHz, the top of the audio band.`);
  if (f1 < 20 && f0 >= 20) notes.push(`The lower edge (${fmtF(f1)}) is below 20 Hz, the bottom of the audio band.`);
  notes.push('f₁ and f₂ are the band edges of the Q definition: the −3 dB points of a band-pass filter, or the half-gain (dBgain/2) points of the cookbook bell.');

  return {
    calc: ID,
    ok: true,
    results,
    graphs: graphs(s, f0, q, n, f1, f2, g, bq, qm, bands, near.k),
    tables,
    warnings,
    notes,
    summary: `f₀ = ${fmtF(f0)} · Q = ${fmtQ(q)} · ${fmtN(n)} · ${dB(g)} ${digital ? `· biquad at ${fmtF(s.fs)}` : '· analog'}`,
    details: { q, n, bw, f1, f2, e3, biquad: bq, digitalEdges: dEdges },
  };
}

function graphs(s: EqState, f0: number, q: number, n: number, f1: number, f2: number, g: number, bq: ReturnType<typeof peakingBiquad> | null, qm: number, bands: ReturnType<typeof isoBands>, kNear: number): GraphSpec[] {
  const half = Math.max(2, Math.min(n * 1.5, 8));
  let lo = f0 * 2 ** -half;
  let hi = f0 * 2 ** half;
  if (bq) hi = Math.min(hi, (s.fs / 2) * 0.999);
  if (hi <= lo) lo = hi / 4;
  const fs = logspace(lo, hi, 400);
  const out: GraphSpec[] = [];
  const series = [{ label: bq ? 'Analog prototype' : 'Bell response', x: fs, y: fs.map((f) => bellDb(f, f0, q, g)), axis: 'db', width: bq ? 1.4 : 2.2, color: bq ? '#9a8f7a' : '#1f4e5f', ...(bq ? { dash: [5, 3] } : {}) }];
  if (bq) series.push({ label: `Digital, F_s = ${si(s.fs, 'Hz', 3)}`, x: fs, y: fs.map((f) => biquadDb(bq, f, s.fs)), axis: 'db', width: 2.2, color: '#1f4e5f' });
  out.push({
    id: 'bell',
    title: 'Peaking (bell) filter response',
    subtitle: `RBJ cookbook, Q = ${fmtQ(q)}, ${dB(g)}`,
    x: { label: 'Frequency', unit: 'Hz', log: true },
    y: [{ id: 'db', label: 'Gain', unit: 'dB' }],
    series,
    hlines: g !== 0 ? [{ value: g / 2, label: `G/2 = ${dB(g / 2)}`, axis: 'db', color: '#9a8f7a', dash: [3, 3] }] : [],
    vlines: [{ value: f0, label: `f₀ ${si(f0, 'Hz', 3)}` }],
    markers: [f1, f2].filter((f) => f > lo && f < hi).map((f, i) => ({ x: f, y: bellDb(f, f0, q, g), axis: 'db', label: `${i === 0 && f < f0 ? 'f₁' : 'f₂'} ${si(f, 'Hz', 3)}`, color: '#8b1e1e' })),
  });

  const ns = logspace(0.02, 6, 200);
  out.push({
    id: 'qn',
    title: 'Q versus bandwidth in octaves',
    x: { label: 'Bandwidth', unit: 'oct', log: true },
    y: [{ id: 'q', label: 'Q', unit: '', log: true }],
    series: [{ label: 'Q = 1/(2 sinh(N·ln2/2))', x: ns, y: ns.map(qFromN), axis: 'q', width: 2, color: '#1f4e5f' }],
    markers: [
      ...(n >= 0.02 && n <= 6 ? [{ x: n, y: q, axis: 'q', label: `Q ${fmtQ(q)}`, color: '#8b1e1e' }] : []),
      ...([[1 / 3, '⅓ oct'], [2 / 3, '⅔ oct'], [1, '1 oct']] as [number, string][]).map(([nn, lab]) => ({ x: nn, y: qFromN(nn), axis: 'q', label: lab, color: '#9a8f7a' })),
    ],
  });

  // neighbouring graphic-EQ bands around f₀, each at the same gain and the matching Q
  const i0 = bands.findIndex((b) => b.k === kNear);
  const sel = bands.slice(Math.max(0, i0 - 2), i0 + 3);
  const gg = g !== 0 ? g : 6;
  const fa = logspace(sel[0].exact / 2, sel[sel.length - 1].exact * 2, 300);
  out.push({
    id: 'geq',
    title: `Neighbouring ${s.spacing}-octave graphic-EQ bands`,
    subtitle: `ISO 266 centres, Q = ${fmtQ(qm)}, each at ${dB(gg)}`,
    x: { label: 'Frequency', unit: 'Hz', log: true },
    y: [{ id: 'db', label: 'Gain', unit: 'dB' }],
    series: [
      ...sel.map((b) => ({ label: `Band ${si(b.nominal, 'Hz', 3)}`, x: fa, y: fa.map((f) => bellDb(f, b.exact, qm, gg)), axis: 'db', width: 1.2, color: '#9a8f7a' })),
      { label: 'All together', x: fa, y: fa.map((f) => sel.reduce((acc, b) => acc + bellDb(f, b.exact, qm, gg), 0)), axis: 'db', width: 2.2, color: '#1f4e5f' },
    ],
    vlines: sel.map((b) => ({ value: b.exact, label: si(b.nominal, 'Hz', 3), color: '#9a8f7a', dash: [2, 3] })),
    legend: 'below',
  });
  return out;
}

export const def: CalcDef<EqState> = {
  id: ID,
  version: '0.1.1',
  method: 'Q ↔ octaves from 1/Q = 2 sinh(ln2/2 · N) with f₁,₂ = f₀·2^(∓N/2) (RBJ Audio EQ Cookbook; Bohn, RaneNote 170); peaking EQ from the cookbook analog prototype H(s) = (s² + sA/Q + 1)/(s² + s/(AQ) + 1) and its bilinear biquad; graphic-EQ centres from the ISO 266 base-10 series.',
  fields,
  defaults,
  load: (raw) => {
    const d = defaults();
    const s = { ...d, ...(raw && typeof raw === 'object' ? raw : {}) } as EqState;
    if (!['q', 'n', 'bw'].includes(s.given)) s.given = 'q';
    if (!['1', '2/3', '1/3'].includes(s.spacing)) s.spacing = d.spacing;
    if (s.realisation !== 'analog' && s.realisation !== 'digital') s.realisation = d.realisation;
    for (const k of Object.keys(d) as (keyof EqState)[]) if (typeof d[k] === 'number' && !finite(s[k])) (s as any)[k] = d[k];
    return s;
  },
  compute,
  controls: {
    given: (raw) => {
      if (!['q', 'n', 'bw'].includes(raw as string)) throw new Error('given must be one of q, n, bw');
      return raw;
    },
  },
  examples: [
    { id: 'default', label: 'Parametric bell: 1 kHz, Q = 2, +6 dB', state: defaults() },
    { id: 'third-octave', label: '1/3-octave band at 1 kHz (Q = 4.318, RaneNote 170)', state: { given: 'n', f0: 1000, f0Unit: 'kHz', n: 1 / 3, gain: 6, realisation: 'analog', spacing: '1/3' } },
    { id: 'presence', label: 'Vocal presence: 5 kHz, 1 octave wide, +4 dB', state: { given: 'n', f0: 5000, f0Unit: 'kHz', n: 1, gain: 4, realisation: 'analog', spacing: '1' } },
    { id: 'hum-notch', label: 'Hum cut: 60 Hz, 2 Hz wide, −24 dB', state: { given: 'bw', f0: 60, f0Unit: 'Hz', bw: 2, bwUnit: 'Hz', gain: -24, realisation: 'analog', spacing: '1/3' } },
    { id: 'digital-high', label: 'Digital bell at 15 kHz, Q = 1.41, 48 kHz (warping)', state: { given: 'q', f0: 15000, f0Unit: 'kHz', q: 1.41, gain: 9, realisation: 'digital', fs: 48000, fsUnit: 'kHz', spacing: '1/3' } },
    { id: 'kick', label: 'Kick drum low end: 60 Hz, Q = 1.5, +5 dB, digital 44.1 kHz', state: { given: 'q', f0: 60, f0Unit: 'Hz', q: 1.5, gain: 5, realisation: 'digital', fs: 44100, fsUnit: 'kHz', spacing: '2/3' } },
  ],
};
