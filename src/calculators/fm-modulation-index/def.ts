/** FM modulation index — calculator definition (DOM-free). */

import { type CalcDef, type CalcReport, type GraphSpec, type ResultItem, type TableSpec, InputError, errorReport, failReport } from '@/core/calc/types';
import type { FieldSpec } from '@/core/form/form';
import { si } from '@/core/units';
import { U_FREQ } from '@/core/unitsets';
import { besselJn, besselZero, ordersFor, powerOrder, significantOrder } from './model';

export const ID = 'signal/fm-modulation-index';

const U_W: Record<string, number> = { W: 1, kW: 1e3, mW: 1e-3, MW: 1e6 };
// Hz units down to mHz so a tiny solved tone frequency still reads 1–9999
const U_F: Record<string, number> = { ...U_FREQ, mHz: 1e-3 };

export type FmKey = 'beta' | 'df' | 'fm';
export type Preset = 'custom' | 'broadcast' | 'nbfm';

export interface FmState {
  solveFor: FmKey;
  preset: Preset;
  df: number;
  dfUnit: string;
  fm: number;
  fmUnit: string;
  beta: number;
  fc: number;
  fcUnit: string;
  /** Sideband threshold, % of the unmodulated carrier amplitude */
  thr: number;
  bch: number | null;
  bchUnit: string;
  p: number;
  pUnit: string;
}

/** Broadcast FM: ±75 kHz is 100 % modulation (47 CFR §73.310), 15 kHz audio (mono). NBFM 25 kHz channels: ±5 kHz, 3 kHz audio. */
export const PRESETS: Record<Exclude<Preset, 'custom'>, { df: number; fm: number; bch: number }> = {
  broadcast: { df: 75e3, fm: 15e3, bch: 200e3 },
  nbfm: { df: 5e3, fm: 3e3, bch: 25e3 },
};

export const defaults = (): FmState => ({
  solveFor: 'beta',
  preset: 'broadcast',
  df: 75e3,
  dfUnit: 'kHz',
  fm: 15e3,
  fmUnit: 'kHz',
  beta: 5,
  fc: 98.1e6,
  fcUnit: 'MHz',
  thr: 1,
  bch: 200e3,
  bchUnit: 'kHz',
  p: 100,
  pUnit: 'W',
});

const BETA_MAX = 1e5;
const BESSEL_MAX = 2000;
const NAME: Record<string, string> = { df: 'Peak deviation', fm: 'Message frequency', beta: 'Modulation index', fc: 'Carrier frequency', thr: 'Sideband threshold', bch: 'Channel width', p: 'Transmitter power' };

const fields: FieldSpec[] = [
  {
    kind: 'section',
    title: 'Modulation',
    fields: [
      {
        kind: 'select',
        key: 'preset',
        label: 'Standard',
        options: [
          { value: 'broadcast', label: 'Broadcast FM: ±75 kHz, 15 kHz audio' },
          { value: 'nbfm', label: 'NBFM 25 kHz channel: ±5 kHz, 3 kHz' },
          { value: 'custom', label: 'Custom' },
        ],
        apply: (v: string, s: any) => {
          const p = PRESETS[v as keyof typeof PRESETS];
          if (!p) return;
          Object.assign(s, { df: p.df, fm: p.fm, bch: p.bch, solveFor: 'beta', dfUnit: 'kHz', fmUnit: 'kHz', bchUnit: 'kHz' });
        },
        help: 'Fills the peak deviation, the highest audio frequency and the channel. Broadcast FM: ±75 kHz is 100 % modulation, 15 kHz mono audio, 200 kHz channel raster. Narrow-band FM for 25 kHz land-mobile channels: ±5 kHz, 3 kHz audio.',
      },
      { kind: 'number', key: 'df', symbol: 'Δf', label: 'Peak deviation', units: U_F, unitKey: 'dfUnit', solvable: true, min: 0, max: 1e10, help: 'Largest swing of the instantaneous frequency away from the carrier, k_f·A_m.', limitNote: 'The deviation is a peak magnitude: it cannot be negative.' },
      { kind: 'number', key: 'fm', symbol: 'f_m', label: 'Message frequency', units: U_F, unitKey: 'fmUnit', solvable: true, min: 1e-3, max: 1e10, help: 'Frequency of the modulating tone (the highest audio frequency for a bandwidth estimate).', limitNote: 'A modulating tone needs a frequency above 0.' },
      { kind: 'number', key: 'beta', symbol: 'β', label: 'Modulation index', solvable: true, min: 0, max: BETA_MAX, help: 'β = Δf / f_m, the peak phase deviation in radians. β < 0.5 is narrow-band (one sideband pair); larger β spreads the power over many lines.', limitNote: 'The index is a ratio of magnitudes, 0 or more; this page stops at 100 000.' },
      { kind: 'number', key: 'fc', symbol: 'f_c', label: 'Carrier frequency', units: U_FREQ, unitKey: 'fcUnit', min: 1, max: 1e12, help: 'Centre frequency, for the absolute frequencies of the lines.', limitNote: 'A carrier needs a frequency above 0.' },
    ],
  },
  {
    kind: 'section',
    title: 'Spectrum and channel',
    fields: [
      { kind: 'number', key: 'thr', symbol: 'ε', label: 'Sideband threshold', suffix: '%', min: 1e-4, max: 20, help: 'Lines with |J_n| at or above this fraction of the unmodulated carrier amplitude count as significant for the threshold bandwidth (1 % is −40 dB, 0.1 % is −60 dB). The 1 % bandwidth is always shown too.', limitNote: 'The threshold is a small fraction of the carrier amplitude, above 0 and up to 20 %: a higher threshold ignores sidebands that carry much of the power.' },
      { kind: 'number', key: 'bch', symbol: 'B_ch', label: 'Channel width', units: U_FREQ, unitKey: 'bchUnit', min: 1, max: 1e11, optional: true, zeroHint: 'no check', help: 'Optional: the allotted channel. The page sums the power of the lines inside f_c ± B_ch/2. Leave blank to skip.', limitNote: 'A channel needs a width above 0.' },
      { kind: 'number', key: 'p', symbol: 'P', label: 'Transmitter power', units: U_W, unitKey: 'pUnit', min: 1e-9, max: 1e9, help: 'Total output power. FM has a constant envelope, so it stays the same with modulation; only its share between the lines changes.', limitNote: 'Power must be more than 0.' },
    ],
  },
];

const fHz = (v: number) => si(v, 'Hz', 5);
const fW = (v: number) => si(v, 'W', 4);
const dBs = (x: number, u = 'dB') => `${x.toFixed(2)} ${u}`.replace('-', '−');
const nice = (x: number) => (x === 0 ? '0' : Math.abs(x) >= 1e5 || Math.abs(x) < 1e-3 ? x.toExponential(4) : `${+x.toPrecision(5)}`);

export function compute(st: FmState): CalcReport {
  try {
    return run(st);
  } catch (err) {
    return errorReport(ID, err);
  }
}

const BETA_EQ = { eq: 'β = Δf / f_m' };

function run(st: FmState): CalcReport {
  const s: FmState = { ...st };
  if (!['beta', 'df', 'fm'].includes(s.solveFor)) throw new InputError(`Unknown solve-for choice "${String(s.solveFor)}".`, ['Choose the index, the deviation or the tone frequency as the unknown.']);
  for (const k of ['df', 'fm', 'beta', 'fc', 'thr', 'p'] as const) if (typeof s[k] !== 'number' || !Number.isFinite(s[k])) throw new InputError(`${NAME[k]} is not a number.`, [`${NAME[k]} needs a finite number.`]);
  if (s.solveFor !== 'df' && s.df < 0) throw new InputError('Peak deviation cannot be negative.', ['The deviation is the peak swing of the frequency, a magnitude.']);
  if (s.solveFor !== 'fm' && !(s.fm > 0)) throw new InputError('Message frequency must be more than 0.', ['Enter the frequency of the modulating tone.']);
  if (s.solveFor !== 'beta' && s.beta < 0) throw new InputError('Modulation index cannot be negative.', ['β is the peak phase deviation in radians, a magnitude.']);
  if (!(s.fc > 0)) throw new InputError('Carrier frequency must be more than 0.', ['Enter the centre frequency.']);
  if (!(s.thr > 0 && s.thr <= 20)) throw new InputError('Sideband threshold must be more than 0 % and at most 20 %.', ['Enter the line amplitude, as a percentage of the unmodulated carrier, that counts as significant: 1 % is the usual choice.']);
  if (!(s.p > 0)) throw new InputError('Transmitter power must be more than 0.', ['Enter the output power, such as 100 W.']);
  if (s.bch != null && !(s.bch > 0)) throw new InputError('Channel width must be more than 0.', ['Enter the channel width, or leave it blank to skip the check.']);
  const fail = (msg: string, detail: (string | { eq: string })[]) => failReport(ID, msg, detail, { solveFor: s.solveFor });

  if (s.solveFor === 'beta') s.beta = s.df / s.fm;
  else if (s.solveFor === 'df') s.df = s.beta * s.fm;
  else {
    if (s.beta === 0) return fail('With a modulation index of 0 the message frequency cannot be found from the deviation.', ['The index is the deviation divided by the tone frequency; an index of 0 means no deviation, which fits every tone.', BETA_EQ, 'Enter the index, or solve for the deviation instead.']);
    if (s.df === 0) return fail('With a deviation of 0 the message frequency would be 0.', ['The index is the deviation divided by the tone frequency.', BETA_EQ, 'Enter the deviation, or solve for the index instead.']);
    s.fm = s.df / s.beta;
  }
  if (s.beta > BETA_MAX) return fail(`A deviation of ${fHz(s.df)} at a tone of ${fHz(s.fm)} gives an index of ${nice(s.beta)}, more than this calculator accepts (100 000).`, ['The index is the deviation divided by the tone frequency.', BETA_EQ, 'Check the two frequencies and their units.']);

  const beta = s.beta;
  const carson = 2 * (s.df + s.fm);
  const bessel = beta <= BESSEL_MAX;
  const J = bessel ? besselJn(beta, ordersFor(beta)) : [];
  const n1 = bessel ? significantOrder(J, 0.01) : NaN;
  const nT = bessel ? significantOrder(J, s.thr / 100) : NaN;
  const n99 = bessel ? powerOrder(J, 0.99) : NaN;
  const b1 = 2 * n1 * s.fm;
  const bT = 2 * nT * s.fm;
  const b99 = 2 * n99 * s.fm;
  const solved = s.solveFor;
  const results: ResultItem[] = [];
  const warnings: string[] = [];
  const notes: string[] = [];
  const item = (key: string, label: string, value: number, unit: string, display: string, extra: Partial<ResultItem> = {}): ResultItem => ({ key, label, value, unit, display, ...extra });
  const narrow = beta < 0.5;
  if (solved === 'df') results.push(item('df', NAME.df, s.df, 'Hz', `±${fHz(s.df)}`, { symbol: 'Δf', primary: true, solved: true }));
  if (solved === 'fm') results.push(item('fm', NAME.fm, s.fm, 'Hz', fHz(s.fm), { symbol: 'f_m', primary: true, solved: true }));
  results.push(item('beta', NAME.beta, beta, '', nice(beta), { symbol: 'β', primary: true, solved: solved === 'beta', note: narrow ? 'narrow-band (β < 0.5)' : 'wide-band' }));
  results.push(item('carson', 'Carson bandwidth', carson, 'Hz', fHz(carson), { symbol: 'B_C', primary: true, note: '2 (Δf + f_m)' }));
  if (bessel) {
    results.push(
      item('b1', '1 % bandwidth', b1, 'Hz', fHz(b1), { symbol: 'B_1%', primary: true, note: `${n1} sideband pair${n1 === 1 ? '' : 's'} with |J_n| ≥ 0.01` }),
      item('b99', '99 % power bandwidth', b99, 'Hz', fHz(b99), { symbol: 'B_99', primary: true, note: `±${n99} lines hold 99 % of the power` }),
      item('bT', `Bandwidth at ${+s.thr.toPrecision(3)} %`, bT, 'Hz', fHz(bT), { symbol: 'B_ε', group: 'Bandwidth', note: nT === 0 ? `no sideband reaches ${+s.thr.toPrecision(3)} %: only the carrier` : `${nT} pair${nT === 1 ? '' : 's'} with |J_n| ≥ ${+(s.thr / 100).toPrecision(3)} (${dBs(20 * Math.log10(s.thr / 100), 'dB')})` }),
    );
  }
  const j0 = bessel ? J[0] : NaN;
  results.push(item('dfOut', 'Peak deviation', s.df, 'Hz', `±${fHz(s.df)}`, { symbol: 'Δf', group: 'Bandwidth' }), item('fmOut', 'Message frequency', s.fm, 'Hz', fHz(s.fm), { symbol: 'f_m', group: 'Bandwidth' }));
  if (solved === 'df') results.splice(results.findIndex((r) => r.key === 'dfOut'), 1);
  if (solved === 'fm') results.splice(results.findIndex((r) => r.key === 'fmOut'), 1);
  if (bessel) {
    const pIn1 = (J[0] ** 2 + 2 * (J[1] ?? 0) ** 2) * s.p;
    results.push(
      item('j0', 'Carrier amplitude', j0, '', `J₀(β) = ${j0.toFixed(5)}`.replace('-', '−'), { symbol: 'J₀', group: 'Power', note: Math.abs(j0) < 1e-3 ? 'carrier null' : `${dBs(20 * Math.log10(Math.abs(j0)), 'dB')} vs unmodulated` }),
      item('pCar', 'Carrier power', j0 * j0 * s.p, 'W', fW(j0 * j0 * s.p), { symbol: 'P_c', group: 'Power', note: `J₀² = ${(j0 * j0 * 100).toPrecision(4)} % of P` }),
      item('pSb', 'Power in all sidebands', (1 - j0 * j0) * s.p, 'W', fW((1 - j0 * j0) * s.p), { symbol: 'P_SB', group: 'Power' }),
      item('p1', 'First sideband pair', 2 * (J[1] ?? 0) ** 2 * s.p, 'W', fW(2 * (J[1] ?? 0) ** 2 * s.p), { symbol: '2 J₁² P', group: 'Power', note: `${(pIn1 / s.p * 100).toPrecision(4)} % within f_c ± f_m` }),
      item('pCarson', 'Power inside Carson', (() => {
        const k = Math.floor(carson / 2 / s.fm + 1e-9);
        let t = J[0] ** 2;
        for (let n = 1; n <= Math.min(k, J.length - 1); n++) t += 2 * J[n] ** 2;
        return t * 100;
      })(), '%', '', { symbol: 'P_B_C', group: 'Power' }),
    );
    const pc = results[results.length - 1];
    pc.display = `${(pc.value as number).toPrecision(5)} %`;
  }
  // ── SNR improvement above threshold (tone)
  const gBase = 1.5 * beta * beta;
  const gCnr = 3 * beta * beta * (beta + 1);
  if (beta > 0) {
    results.push(
      item('gBase', 'Output SNR vs baseband', 10 * Math.log10(gBase), 'dB', dBs(10 * Math.log10(gBase)), { symbol: 'G_FM', group: 'Noise (above threshold)', note: '(3/2) β², same received power and noise density' }),
      item('gCnr', 'Output SNR vs CNR', 10 * Math.log10(gCnr), 'dB', dBs(10 * Math.log10(gCnr)), { symbol: 'SNR_o/CNR', group: 'Noise (above threshold)', note: '3 β² (β + 1), CNR in the Carson bandwidth' }),
    );
  }
  let inCh: number | null = null;
  if (s.bch != null && bessel) {
    const k = Math.floor(s.bch / 2 / s.fm + 1e-9);
    let t = J[0] ** 2;
    for (let n = 1; n <= Math.min(k, J.length - 1); n++) t += 2 * J[n] ** 2;
    inCh = Math.min(1, t);
    const out = J.filter((x, n) => n > k && Math.abs(x) >= 0.01).length * 2;
    results.push(
      item('chPower', 'Power inside the channel', inCh * 100, '%', `${(inCh * 100).toPrecision(5)} %`, { symbol: 'P_in/P', group: 'Channel', tone: inCh >= 0.99 ? 'pass' : 'fail', note: `lines within f_c ± ${fHz(s.bch / 2)}` }),
      item('chOut', 'Significant lines outside', out, '', `${out}`, { symbol: 'N_out', group: 'Channel', tone: out ? 'warn' : 'pass', note: '|J_n| ≥ 0.01 beyond the channel edges' }),
      item('chCarson', 'Carson vs channel', carson / s.bch, '', `${fHz(carson)} in ${fHz(s.bch)}`, { symbol: 'B_C/B_ch', group: 'Channel', tone: carson <= s.bch ? 'pass' : 'warn' }),
    );
    if (inCh < 0.99) warnings.push(`Only ${(inCh * 100).toPrecision(4)} % of the power falls inside the ${fHz(s.bch)} channel (99 % is the usual occupied-bandwidth limit). Reduce the deviation or the audio bandwidth: a 99 % fit needs B_99 = ${fHz(b99)} or less.`);
  }
  if (!bessel) notes.push(`With β above ${BESSEL_MAX} the line spectrum is not computed: the lines are spaced so closely (f_m) that the spectrum is practically the distribution of the instantaneous frequency over ±Δf, and Carson’s rule (≈ 2Δf) gives the bandwidth.`);
  if (bessel && nT === 0 && beta > 0) notes.push(`No sideband reaches the ${+s.thr.toPrecision(3)} % threshold (the largest is ${(Math.max(...J.slice(1).map(Math.abs)) * 100).toPrecision(3)} %), so the threshold bandwidth is 0: lower the threshold.`);
  if (bessel && Math.abs(j0) < 0.01) notes.push(`β is close to a carrier null (J₀ = 0 at β = 2.4048, 5.5201, 8.6537…): the carrier line vanishes, which is used to calibrate the deviation with a spectrum analyser.`);
  if (narrow) notes.push('Narrow-band FM (β < 0.5): the spectrum is like AM, one sideband pair at f_c ± f_m of relative amplitude ≈ β/2, but in quadrature with the carrier, and the bandwidth is about 2 f_m.');
  if (s.fm + s.df >= s.fc) warnings.push(`The deviation plus the tone (${fHz(s.df + s.fm)}) reaches the carrier frequency (${fHz(s.fc)}): the lower lines fold through 0 Hz and the spectrum is no longer the textbook one. Use a carrier far above Δf + f_m.`);
  notes.push('The noise gains hold above the FM threshold (CNR above about 10 dB in the Carson bandwidth) and leave out pre-emphasis, which adds a further gain (about 13 dB for 75 µs and 15 kHz audio).');

  const tables: TableSpec[] = [];
  if (bessel) tables.push(linesTable(s, J));
  tables.push(nullsTable(s));
  const report: CalcReport = { calc: ID, ok: true, solveFor: solved, results, graphs: graphs(s, J, n1), tables, warnings, notes };
  if (inCh != null) report.status = inCh >= 0.99 ? { text: 'IN CHANNEL', tone: 'pass' } : { text: 'OUT OF CHANNEL', tone: 'fail' };
  report.summary = `β = ${nice(beta)} · Δf = ±${fHz(s.df)}, f_m = ${fHz(s.fm)} · Carson ${fHz(carson)}${bessel ? ` · 1 % ${fHz(b1)}` : ''}`;
  report.details = { beta, carson, b1, bT, b99, n1, nT, n99, j0, J: bessel ? J.slice(0, Math.min(J.length, n1 + 4)) : [], inChannel: inCh };
  return report;
}

function linesTable(s: FmState, J: number[]): TableSpec {
  const N = Math.min(J.length - 1, Math.max(significantOrder(J, 0.001), 3), 60);
  const rows: Record<string, number | string>[] = [];
  const disp: Record<string, string>[] = [];
  for (let n = 0; n <= N; n++) {
    const a = J[n];
    const lv = Math.abs(a) > 0 ? 20 * Math.log10(Math.abs(a)) : -999;
    rows.push({ n, f: s.fc + n * s.fm, j: a, dbc: lv, p: (n === 0 ? 1 : 2) * a * a * s.p });
    disp.push({ n: n === 0 ? 'carrier' : `±${n}`, f: n === 0 ? fHz(s.fc) : `${fHz(s.fc - n * s.fm)} / ${fHz(s.fc + n * s.fm)}`, j: a.toFixed(5).replace('-', '−'), dbc: Math.abs(a) > 0 ? dBs(lv, 'dBc') : '—', p: fW((n === 0 ? 1 : 2) * a * a * s.p) });
  }
  return {
    id: 'lines',
    title: 'Spectral lines',
    columns: [
      { key: 'n', label: 'Order', align: 'left' },
      { key: 'f', label: 'Frequency (lower / upper)', unit: 'Hz' },
      { key: 'j', label: 'J_n(β)' },
      { key: 'dbc', label: 'Level', unit: 'dBc' },
      { key: 'p', label: 'Power (pair)', unit: 'W' },
    ],
    rows,
    display: disp,
    note: 'Levels relative to the unmodulated carrier. The lower line of order n has amplitude (−1)ⁿ J_n, the same power. Shown down to 0.1 % (−60 dBc).',
  };
}

function nullsTable(s: FmState): TableSpec {
  const rows: Record<string, number | string>[] = [];
  const disp: Record<string, string>[] = [];
  for (let k = 1; k <= 6; k++) {
    const b0 = besselZero(0, k);
    const b1 = besselZero(1, k);
    rows.push({ k, b0, df0: b0 * s.fm, fm0: s.df / b0, b1 });
    disp.push({ k: `${k}`, b0: b0.toFixed(4), df0: `±${fHz(b0 * s.fm)}`, fm0: s.df > 0 ? fHz(s.df / b0) : '—', b1: b1.toFixed(4) });
  }
  return {
    id: 'nulls',
    title: 'Carrier nulls for deviation calibration',
    columns: [
      { key: 'k', label: 'Null', align: 'left' },
      { key: 'b0', label: 'β (J₀ = 0)' },
      { key: 'df0', label: 'Δf at this f_m', unit: 'Hz' },
      { key: 'fm0', label: 'f_m at this Δf', unit: 'Hz' },
      { key: 'b1', label: 'β (J₁ = 0)' },
    ],
    rows,
    display: disp,
    note: 'Modulate with a known tone and raise the audio level until the carrier line disappears on a spectrum analyser for the k-th time: the deviation is then β_k × f_m. The last column gives the first-sideband nulls.',
  };
}

function graphs(s: FmState, J: number[], n1: number): GraphSpec[] {
  const out: GraphSpec[] = [];
  if (J.length) {
    const K = Math.min(J.length - 1, Math.max(n1 + 3, 3), 80);
    const floor = -80;
    const lv = (n: number) => {
      const a = Math.abs(J[Math.abs(n)]);
      return a > 1e-4 ? 20 * Math.log10(a) : floor;
    };
    const sx: number[] = [];
    const sy: number[] = [];
    for (let n = -K; n <= K; n++) sx.push(n * s.fm, n * s.fm, n * s.fm), sy.push(floor, Math.max(floor, lv(n)), floor);
    const span = Math.max((K + 1) * s.fm, s.bch != null ? s.bch * 0.6 : 0, s.df + 2 * s.fm);
    out.push({
      id: 'spectrum',
      title: `Line spectrum, β = ${nice(s.beta)}`,
      subtitle: `around f_c = ${fHz(s.fc)}`,
      x: { label: 'Offset from carrier', unit: 'Hz' },
      y: [{ id: 'l', label: 'Level', unit: 'dBc', min: floor, max: 5 }],
      series: [{ label: '|J_n(β)|', x: [-span, ...sx, span], y: [floor, ...sy, floor], axis: 'l', width: 2, color: '#1f4e5f' }],
      hlines: [{ value: 20 * Math.log10(s.thr / 100), label: `${+s.thr.toPrecision(3)} %`, color: '#8b1e1e', dash: [4, 4] }],
      vlines: [
        { value: -(s.df + s.fm), label: '', color: '#c47b17', dash: [3, 3] },
        { value: s.df + s.fm, label: 'Carson', color: '#c47b17', dash: [3, 3] },
        ...(s.bch != null ? [{ value: -s.bch / 2, label: '', color: '#8b1e1e', dash: [7, 4] }, { value: s.bch / 2, label: `B_ch`, color: '#8b1e1e', dash: [7, 4] }] : []),
      ],
      markers: [{ x: 0, y: lv(0), axis: 'l', label: `J₀ ${lv(0).toFixed(1)} dB`.replace('-', '−') }],
      xRange: [-span, span],
    });
  }
  // |J_n| vs β
  const bMax = Math.max(10, Math.min(1.4 * s.beta, 40));
  const bs = Array.from({ length: 301 }, (_, i) => (bMax * i) / 300);
  const tab = bs.map((b) => besselJn(b, 5));
  out.push({
    id: 'bessel',
    title: 'Bessel functions J_n(β)',
    subtitle: 'carrier J₀ and sideband pairs J₁ … J₅',
    x: { label: 'Modulation index β', unit: '' },
    y: [{ id: 'j', label: 'J_n(β)', unit: '' }],
    series: [0, 1, 2, 3, 4, 5].map((n) => ({ label: `J${'₀₁₂₃₄₅'[n]}`, x: bs, y: tab.map((t) => t[n]), axis: 'j', width: n === 0 ? 2.4 : 1.5 })),
    vlines: s.beta <= bMax ? [{ value: s.beta, label: `β = ${nice(s.beta)}`, color: '#9a8f7a' }] : [],
  });
  return out;
}

export const def: CalcDef<FmState> = {
  id: ID,
  version: '0.1.0',
  method: 'Single-tone FM: β = Δf/f_m, line amplitudes J_n(β) (Miller recurrence, A&S 9.1.27), Carson bandwidth 2(Δf + f_m), the threshold and 99 %-power Bessel bandwidths, carrier nulls from the zeros of J₀, and the above-threshold noise gains (3/2)β² and 3β²(β + 1) (Haykin §2.7; Proakis & Salehi §3.3, §5.3). Solves are closed form.',
  fields,
  defaults,
  sync: (s) => {
    if (s.preset === 'custom') return;
    const p = PRESETS[s.preset];
    if (!p || s.df !== p.df || s.fm !== p.fm || s.bch !== p.bch) s.preset = 'custom';
  },
  solve: {
    default: 'beta',
    analysis: 'beta',
    options: [
      { key: 'beta', label: 'Modulation index' },
      { key: 'df', label: 'Deviation for an index' },
      { key: 'fm', label: 'Tone frequency for an index' },
    ],
  },
  compute,
  examples: [
    { id: 'broadcast', label: 'Broadcast FM 98.1 MHz: ±75 kHz, 15 kHz audio (β = 5), 200 kHz channel', state: defaults() },
    { id: 'nbfm', label: 'NBFM 25 kHz channel: ±5 kHz, 3 kHz audio (β = 1.67)', state: { ...defaults(), preset: 'nbfm', df: 5e3, fm: 3e3, bch: 25e3, fc: 156.8e6, p: 25, solveFor: 'beta' } },
    { id: 'null-cal', label: 'Calibrate: deviation at the first carrier null with a 1 kHz tone', state: { ...defaults(), preset: 'custom', fm: 1e3, beta: 2.404825557695773, bch: null, fc: 145e6, p: 5, solveFor: 'df' } },
    { id: 'over-dev', label: 'Broadcast over-deviated to ±100 kHz (out of the 200 kHz channel)', state: { ...defaults(), preset: 'custom', df: 100e3, fm: 15e3, bch: 200e3, solveFor: 'beta' } },
    { id: 'narrow', label: 'Narrow-band: ±300 Hz on a 1.5 kHz tone (β = 0.2)', state: { ...defaults(), preset: 'custom', df: 300, dfUnit: 'Hz', fm: 1.5e3, bch: 6.25e3, fc: 446e6, p: 0.5, solveFor: 'beta' } },
  ],
};
