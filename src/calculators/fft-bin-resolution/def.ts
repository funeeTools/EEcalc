/** FFT bin resolution — calculator definition (inputs, solve-for, report). DOM-free. */

import type { CalcDef, CalcReport, GraphSpec, ResultItem } from '@/core/calc/types';
import { InputError, failReport } from '@/core/calc/types';
import type { FieldSpec } from '@/core/form/form';
import { si } from '@/core/units';
import { U_FREQ } from '@/core/unitsets';
import { WINDOWS, coherentCycles, kernel, windowProps, type WinKey } from './model';

export const ID = 'signal/fft-bin-resolution';

export interface FftState {
  solveFor: 'df' | 'n' | 'fs';
  /** which form of the target the user types when solving for N or f_s */
  targetAs: 'df' | 'tRec';
  fs: number;
  fsUnit: string;
  n: number;
  pow2: boolean;
  df: number;
  dfUnit: string;
  tRec: number;
  tRecUnit: string;
  win: WinKey;
  snr: number;
  fin: number;
  finUnit: string;
}

const U_F: Record<string, number> = { ...U_FREQ, THz: 1e12, mHz: 1e-3, 'µHz': 1e-6 };
// enough prefixes for every solved value the field limits allow (§5a readable units)
const U_DF: Record<string, number> = { Hz: 1, kHz: 1e3, MHz: 1e6, GHz: 1e9, THz: 1e12, mHz: 1e-3, 'µHz': 1e-6, nHz: 1e-9, pHz: 1e-12 };
const U_T: Record<string, number> = { ms: 1e-3, s: 1, 'µs': 1e-6, ns: 1e-9, ps: 1e-12, ks: 1e3, Ms: 1e6, Gs: 1e9 };
const N_MAX = 2 ** 30;

/** A 12-bit ADC at 1 MSPS, 4096-point FFT with a Blackman-Harris window, 10 kHz test tone. */
export const defaults = (): FftState => ({
  solveFor: 'df',
  targetAs: 'df',
  fs: 1e6,
  fsUnit: 'MHz',
  n: 4096,
  pow2: true,
  df: 1e6 / 4096,
  dfUnit: 'Hz',
  tRec: 4096e-6,
  tRecUnit: 'ms',
  win: 'bh4',
  snr: 74,
  fin: 10e3,
  finUnit: 'kHz',
});

const targetIsSolved = (form: 'df' | 'tRec') => (_s: any, root: any) => root.solveFor === 'df' || root.targetAs !== form;

const fields: FieldSpec[] = [
  {
    kind: 'section',
    title: 'Acquisition',
    fields: [
      { kind: 'number', key: 'fs', symbol: 'f_s', label: 'Sample rate', units: U_F, unitKey: 'fsUnit', min: 1e-3, max: 1e15, solvable: true, limitNote: 'A sample rate must be more than 0. Below 1 mHz the bins would be finer than the bin-width box can show.', help: 'When solved: the sample rate that gives the target resolution with N points (f_s = N·Δf).' },
      { kind: 'number', key: 'n', symbol: 'N', label: 'FFT length', suffix: 'points', integer: true, min: 2, max: N_MAX, solvable: true, help: 'Number of samples in one FFT. When solved: the smallest N that reaches the target bin width (rounded up to a power of 2 if chosen below).' },
      { kind: 'toggle', key: 'pow2', label: 'Solved N is a power of 2', help: 'Radix-2 FFTs need N = 2^k. Off: any whole N (mixed-radix FFTs).' },
      {
        kind: 'number', key: 'df', symbol: 'Δf', label: 'Bin width', units: U_DF, unitKey: 'dfUnit', min: 1e-13, max: 1e15, solvable: true,
        solvedWhen: targetIsSolved('df'),
        onSolve: (_s, root) => (root.solveFor = 'df'),
        onUnsolve: (_s, root) => {
          if (root.solveFor === 'df') root.solveFor = 'n';
          root.targetAs = 'df';
        },
        limitNote: 'A bin width must be more than 0.',
        help: 'Spacing of the FFT bins, f_s/N. Click ◎ to type a target bin width and solve for N or f_s.',
      },
      {
        kind: 'number', key: 'tRec', symbol: 'T', label: 'Record time', units: U_T, unitKey: 'tRecUnit', min: 1e-15, max: 1e13, solvable: true,
        solvedWhen: targetIsSolved('tRec'),
        onSolve: (_s, root) => (root.solveFor = 'df'),
        onUnsolve: (_s, root) => {
          if (root.solveFor === 'df') root.solveFor = 'n';
          root.targetAs = 'tRec';
        },
        limitNote: 'A record time must be more than 0.',
        help: 'Length of the captured record, N/f_s = 1/Δf. Click ◎ to type a target record time instead of a bin width.',
      },
    ],
  },
  {
    kind: 'section',
    title: 'Window and signal',
    fields: [
      { kind: 'select', key: 'win', label: 'Window', options: (Object.keys(WINDOWS) as WinKey[]).map((k) => ({ value: k, label: WINDOWS[k].name })), help: 'Rectangular: narrowest bins, worst leakage. Hann: general purpose. Blackman-Harris: −92 dB sidelobes for spurs near strong tones. Flat-top: amplitude accurate to ±0.005 dB anywhere between bins, at about 4 bins of width.' },
      { kind: 'number', key: 'snr', symbol: 'SNR', label: 'ADC SNR', suffix: 'dB', min: -100, max: 300, help: 'Signal-to-noise ratio of the converter over DC…f_s/2 for a full-scale sine (6.02·N_bits + 1.76 dB for an ideal ADC). Sets the noise floor per bin.' },
      { kind: 'number', key: 'fin', symbol: 'f_in', label: 'Tone frequency', units: U_F, unitKey: 'finUnit', min: 0, max: 1e15, help: 'A test tone: shows its bins and amplitude error, and the nearby frequency that puts a prime number of whole cycles in the record (coherent sampling).' },
    ],
  },
];

const fmtDb = (v: number, d = 2) => `${v.toFixed(d).replace('-', '−')} dB`;

export function compute(st: FftState): CalcReport {
  const s: FftState = { ...st };
  const LABEL: Record<string, string> = { fs: 'Sample rate', n: 'FFT length', df: 'Bin width', tRec: 'Record time', snr: 'ADC SNR', fin: 'Tone frequency' };
  for (const k of Object.keys(LABEL) as (keyof FftState)[]) {
    if (typeof s[k] !== 'number' || !Number.isFinite(s[k] as number)) throw new InputError(`${LABEL[k]} is not a number.`, [`${LABEL[k]} needs a finite number, such as 1M, 4096 or 74.`, 'Engineering suffixes are accepted: 1k, 2.2M, 10n.']);
  }
  if (!WINDOWS[s.win]) s.win = 'hann';
  if (s.solveFor !== 'fs' && !(s.fs > 0)) throw new InputError('Sample rate must be more than 0.', ['The sample rate is the number of samples per second.', 'To fix it, enter a positive value in that box.']);
  if (s.solveFor !== 'n' && !(s.n >= 2)) throw new InputError('FFT length must be at least 2 points.', ['An FFT needs at least two samples; real analyses use hundreds to millions.', 'To fix it, enter a whole number at least that large.']);
  if (s.fin < 0) throw new InputError('Tone frequency cannot be negative.', ['Enter the tone frequency as a positive number.', 'To fix it, enter 0 or a positive value.']);
  const solving = s.solveFor !== 'df';
  if (solving) {
    if (s.targetAs === 'tRec' && !(s.tRec > 0)) throw new InputError('Record time must be more than 0.', ['The record time is how long one FFT’s worth of samples takes to capture.', 'To fix it, enter a positive value in that box.']);
    if (s.targetAs !== 'tRec' && !(s.df > 0)) throw new InputError('Bin width must be more than 0.', ['The bin width is the frequency spacing of the FFT output.', 'To fix it, enter a positive value in that box.']);
  }
  // N is rounded up (and to a power of 2): from a solved-N state the achieved Δf is finer than the target, so the
  // harness’s round trips from such states (e.g. the audio example) differ by design.
  const dfT = s.targetAs === 'tRec' ? 1 / s.tRec : s.df;
  let nExact: number | null = null;
  if (s.solveFor === 'n') {
    nExact = s.fs / dfT;
    let n = Math.max(2, Math.ceil(nExact * (1 - 1e-12)));
    if (s.pow2) n = 2 ** Math.ceil(Math.log2(n) - 1e-12);
    if (n > N_MAX)
      return failReport(ID, `The FFT would need ${si(nExact, '', 4)} points, more than this calculator accepts (2³⁰).`, [
        `The bin width is the sample rate divided by the number of points, so a ${si(dfT, 'Hz', 3)} bin at ${si(s.fs, 'S/s', 3)} needs f_s/Δf = ${si(nExact, '', 4)} points.`,
        { eq: 'Δf = f_s / N' },
        'To fix it, lower the sample rate (decimate first: a zoom FFT), or accept a coarser bin width.',
      ], { solveFor: s.solveFor });
    s.n = n;
  }
  if (s.solveFor === 'fs') s.fs = s.n * dfT;
  s.df = s.fs / s.n;
  s.tRec = s.n / s.fs;
  const w = windowProps(s.win);
  const wn = WINDOWS[s.win].name;
  const pg = 10 * Math.log10(s.n / 2);
  const floor = -s.snr - pg + 10 * Math.log10(w.enbw);
  const res6 = w.bw6 * s.df;
  const warnings: string[] = [];
  const notes: string[] = [];

  // tone: its bin, the amplitude error, coherent frequency
  const half = s.fs / 2;
  const r = s.fin - s.fs * Math.floor(s.fin / s.fs);
  const fa = r <= half ? r : s.fs - r;
  const kIn = fa / s.df;
  const off = kIn - Math.round(kIn);
  const ampErr = 20 * Math.log10(Math.abs(kernel(WINDOWS[s.win].c, off)));
  const mCoh = fa > 0 && fa < half ? coherentCycles(fa / s.df, s.n) : null;
  const fCoh = mCoh != null ? mCoh * s.df : null;
  if (s.fin > half) warnings.push(`The tone (${si(s.fin, 'Hz', 4)}) is above f_s/2 and appears at its alias, ${si(fa, 'Hz', 4)}.`);
  if (kIn < w.firstNull && fa > 0) warnings.push(`The tone is only ${kIn.toFixed(1)} bins from DC: its main lobe overlaps the DC bin. Use a longer record or remove the DC offset first.`);
  if (s.win === 'rect' && fCoh != null && Math.abs(off) > 1e-6) notes.push('A rectangular window is only leakage-free when the record holds a whole number of cycles: sample coherently (see the coherent frequency) or use a window.');
  if (s.snr + pg > 200) notes.push('A noise floor below about −200 dBFS is far under the double-precision rounding of a real FFT.');
  notes.push('Window figures are for large N (DFT-even windows) and are computed from the window coefficients; the noise floor assumes white noise over DC…f_s/2.');

  const item = (key: string, label: string, value: number | string | null, unit: string, display: string, extra: Partial<ResultItem> = {}): ResultItem => ({ key, label, value, unit, display, ...extra });
  const results: ResultItem[] = [];
  if (s.solveFor === 'n') results.push(item('n', 'FFT length', s.n, 'points', `${s.n.toLocaleString('en-US')}`, { symbol: 'N', solved: true, primary: true, note: `exact ${nExact!.toPrecision(6)}${s.pow2 ? ', next power of 2' : ''}` }));
  if (s.solveFor === 'fs') results.push(item('fs', 'Sample rate', s.fs, 'Hz', si(s.fs, 'Hz', 5), { symbol: 'f_s', solved: true, primary: true }));
  results.push(
    item('df', solving && s.targetAs === 'df' ? 'Bin width achieved' : 'Bin width', s.df, 'Hz', si(s.df, 'Hz', 5), { symbol: 'Δf', primary: true, solved: targetIsSolved('df')(null, s), note: 'f_s / N' }),
    item('tRec', solving && s.targetAs === 'tRec' ? 'Record time achieved' : 'Record time', s.tRec, 's', si(s.tRec, 's', 5), { symbol: 'T', primary: !solving, group: solving ? 'Acquisition' : undefined, solved: targetIsSolved('tRec')(null, s), note: 'N / f_s' }),
    item('res6', 'Two-tone resolution', res6, 'Hz', si(res6, 'Hz', 4), { symbol: 'Δf_6dB', primary: true, note: `${wn}: ${w.bw6.toFixed(2)} bins (6 dB width)` }),
    item('floor', 'Noise floor per bin', floor, 'dBFS', `${floor.toFixed(1).replace('-', '−')} dBFS`, { primary: !solving, group: solving ? 'Noise floor' : undefined, note: `SNR + ${pg.toFixed(1)} dB processing gain` }),
  );
  const gw = `Window: ${wn}`;
  results.push(
    item('enbw', 'Noise bandwidth', w.enbw, 'bins', `${w.enbw.toFixed(4)} bins = ${si(w.enbw * s.df, 'Hz', 4)}`, { symbol: 'ENBW', group: gw }),
    item('bw3', '3 dB bandwidth', w.bw3, 'bins', `${w.bw3.toFixed(3)} bins`, { group: gw }),
    item('bw6', '6 dB bandwidth', w.bw6, 'bins', `${w.bw6.toFixed(3)} bins`, { group: gw }),
    item('scallop', 'Scallop loss (½ bin)', w.scallop, 'dB', fmtDb(w.scallop, 4), { group: gw, note: s.win === 'hft95' ? `largest error ${w.emax >= 0 ? '+' : ''}${fmtDb(w.emax, 4)}` : undefined }),
    item('wcpl', 'Worst-case processing loss', w.wcpl, 'dB', fmtDb(w.wcpl), { group: gw }),
    item('psll', 'Highest sidelobe', w.psll, 'dB', fmtDb(w.psll, 1), { group: gw, note: `fall-off ${w.falloff} dB/octave` }),
    item('cg', 'Coherent gain', w.cg, '', w.cg.toFixed(4), { group: gw, note: `${fmtDb(20 * Math.log10(w.cg))}; amplitudes are corrected for it` }),
  );
  const gn = 'Noise floor';
  if (solving) results.find((x) => x.key === 'floor')!.group = gn;
  results.push(
    item('pg', 'FFT processing gain', pg, 'dB', fmtDb(pg, 1), { group: gn, note: '10·log10(N/2)' }),
    item('enbwDb', 'Window noise penalty', 10 * Math.log10(w.enbw), 'dB', fmtDb(10 * Math.log10(w.enbw)), { group: gn, note: '10·log10(ENBW)' }),
  );
  const gt = 'Tone and coherent sampling';
  results.push(
    item('kIn', 'Tone position', kIn, 'bins', `bin ${kIn.toFixed(3)}`, { group: gt, note: s.fin > half ? `alias at ${si(fa, 'Hz', 4)}` : undefined }),
    item('ampErr', 'Amplitude error at f_in', ampErr, 'dB', fmtDb(ampErr, 3), { group: gt, note: `${Math.abs(off).toFixed(3)} bin from a bin centre` }),
    item('mCoh', 'Cycles in record (prime)', mCoh, '', mCoh == null ? '—' : String(mCoh), { group: gt, note: 'prime, so it shares no factor with N' }),
    item('fCoh', 'Coherent tone frequency', fCoh, 'Hz', fCoh == null ? '— (needs 0 < f_in < f_s/2)' : si(fCoh, 'Hz', 7), { group: gt, note: 'M·f_s/N: falls exactly on bin M' }),
  );
  const report: CalcReport = { calc: ID, ok: true, solveFor: s.solveFor, results, graphs: graphs(s, kIn, floor), tables: [], warnings, notes };
  report.summary = `${s.n.toLocaleString('en-US')} points at ${si(s.fs, 'S/s', 4)}: Δf ${si(s.df, 'Hz', 4)}, T ${si(s.tRec, 's', 4)} · ${wn}: resolves tones ${si(res6, 'Hz', 3)} apart`;
  report.details = { ...w, pg, floor, kIn, fa, ampErr, mCoh, fCoh, nExact };
  return report;
}

function graphs(s: FftState, kIn: number, floor: number): GraphSpec[] {
  const c = WINDOWS[s.win].c;
  const w = windowProps(s.win);
  const span = Math.max(10, Math.ceil(w.firstNull) + 7);
  const xs = Array.from({ length: 801 }, (_, i) => -span + (2 * span * i) / 800);
  const dB = (v: number, lo: number) => Math.max(20 * Math.log10(Math.abs(v) + 1e-300), lo);
  const yLo = -Math.ceil((Math.max(-w.psll, 13) + 30) / 10) * 10;
  const series: GraphSpec['series'] = [{ label: WINDOWS[s.win].name, x: xs, y: xs.map((b) => dB(kernel(c, b), yLo)), axis: 'db', width: 2.2 }];
  if (s.win !== 'rect') series.push({ label: 'Rectangular', x: xs, y: xs.map((b) => dB(kernel([1], b), yLo)), axis: 'db', width: 1.2, color: '#9a8f7a', dash: [4, 3] });
  const g1: GraphSpec = {
    id: 'window',
    title: 'Window spectrum',
    subtitle: `ENBW ${w.enbw.toFixed(3)} bins, 6 dB width ${w.bw6.toFixed(2)} bins, sidelobes ${w.psll.toFixed(1)} dB`,
    x: { label: 'Offset from the tone', unit: 'bins' },
    y: [{ id: 'db', label: 'Response', unit: 'dB', min: yLo, max: 5 }],
    series,
    hlines: [{ value: w.psll, label: `sidelobe ${w.psll.toFixed(1)} dB`, axis: 'db', color: '#8b1e1e', dash: [4, 3] }],
    markers: [
      { x: w.bw3 / 2, y: -3, axis: 'db', label: `3 dB: ${w.bw3.toFixed(2)} bins` },
      { x: -w.bw6 / 2, y: -6, axis: 'db', label: `6 dB: ${w.bw6.toFixed(2)}` },
    ],
  };
  // bins around the tone (full-scale tone, window gain corrected), as bars standing on the noise floor
  const k0 = Math.round(kIn);
  const half = Math.max(8, Math.ceil(w.firstNull) + 4);
  const bx: number[] = [];
  const by: number[] = [];
  const lo = Math.min(floor - 10, -20);
  for (let k = Math.max(0, k0 - half); k <= k0 + half; k++) {
    const v = Math.max(dB(kernel(c, k - kIn), lo), floor);
    const f = k * s.df;
    bx.push(f - 0.3 * s.df, f - 0.3 * s.df, f + 0.3 * s.df, f + 0.3 * s.df);
    by.push(floor, v, v, floor); // bars stand on the noise floor
  }
  const fx = Array.from({ length: 401 }, (_, i) => (Math.max(0, k0 - half) + ((2 * half) * i) / 400) * s.df);
  const g2: GraphSpec = {
    id: 'bins',
    title: 'Bins around the tone',
    subtitle: `tone at bin ${kIn.toFixed(2)}; full-scale tone, noise floor ${floor.toFixed(1)} dBFS per bin`,
    x: { label: 'Frequency', unit: 'Hz' },
    y: [{ id: 'db', label: 'Level', unit: 'dBFS', min: lo, max: 5 }],
    series: [
      { label: 'FFT bins', x: bx, y: by, axis: 'db', width: 1.8 },
      { label: 'Window response', x: fx, y: fx.map((f) => Math.max(dB(kernel(c, f / s.df - kIn), lo), lo)), axis: 'db', width: 1.2, color: '#9a8f7a', dash: [4, 3], noReadout: true },
    ],
    hlines: [{ value: floor, label: 'noise floor', axis: 'db', color: '#6b5b95', dash: [4, 3] }],
    vlines: [{ value: kIn * s.df, label: 'f_in', color: '#c47b17', dash: [2, 3] }],
  };
  return [g1, g2];
}

export const def: CalcDef<FftState> = {
  id: ID,
  version: '0.1.0',
  method:
    'Bin width Δf = f_s/N and record time T = N/f_s; window figures (coherent gain, ENBW, 3 dB and 6 dB widths, scallop and worst-case processing loss, highest sidelobe) computed from the cosine-sum coefficients and checked against Harris (Proc. IEEE 1978) and Heinzel, Rüdiger & Schilling (2002); two tones resolved at the 6 dB width (Harris); FFT noise floor −SNR − 10·log10(N/2) + 10·log10(ENBW) dBFS (ADI MT-001); coherent tone M·f_s/N with M prime.',
  fields,
  defaults,
  solve: {
    default: 'df',
    analysis: 'df',
    options: [
      { key: 'df', label: 'Bin width and record time (analysis)' },
      { key: 'n', label: 'FFT length for a target resolution' },
      { key: 'fs', label: 'Sample rate for a target resolution' },
    ],
  },
  compute,
  controls: {
    targetAs: (raw) => {
      const v = String(raw);
      if (!['df', 'tRec'].includes(v)) throw new Error('targetAs must be one of "df", "tRec"');
      return v;
    },
  },
  sync: (s) => {
    if (s.solveFor === 'df') return;
    if (s.targetAs === 'tRec') {
      if (s.tRec > 0) s.df = 1 / s.tRec;
    } else if (s.df > 0) s.tRec = 1 / s.df;
  },
  examples: [
    { id: 'adc-4096', label: '12-bit ADC, 1 MSPS, 4096 points, Blackman-Harris', state: defaults() },
    { id: 'audio-1hz', label: 'Audio: N for 1 Hz bins at 48 kHz (Hann)', state: { ...defaults(), solveFor: 'n', targetAs: 'df', df: 1, dfUnit: 'Hz', fs: 48e3, fsUnit: 'kHz', win: 'hann', snr: 98, fin: 1e3, finUnit: 'kHz' } },
    { id: 'record-10ms', label: 'Sample rate for a 10 ms record of 8192 points', state: { ...defaults(), solveFor: 'fs', targetAs: 'tRec', tRec: 10e-3, tRecUnit: 'ms', n: 8192, win: 'hann' } },
    { id: 'flat-top', label: 'Flat-top for amplitude: tone half-way between bins', state: { ...defaults(), win: 'hft95', fin: (40.5 * 1e6) / 4096, finUnit: 'kHz' } },
    { id: 'rect-leak', label: 'Rectangular window: leakage of a non-coherent tone', state: { ...defaults(), win: 'rect', fin: 10.1e3 } },
  ],
};
