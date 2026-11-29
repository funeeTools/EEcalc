/** Oversampling SNR — definition (inputs, solve-for, report). DOM-free. */

import type { CalcDef, CalcReport, ErrorDetailItem, GraphSpec, ResultItem, TableSpec } from '@/core/calc/types';
import { InputError, failReport } from '@/core/calc/types';
import type { FieldSpec } from '@/core/form/form';
import { si } from '@/core/units';
import { DB_1P5, DB_PER_BIT, bandFraction, dacRef, enobOf, ntfDb, osrFor, shapingPenalty, sqnr, sqnrExact, sqnrTextbook } from './model';

const ID = 'signal/oversampling-snr';

export interface OsState {
  solveFor: 'sqnr' | 'osr' | 'l' | 'n';
  targetAs: 'sqnr' | 'enob';
  sqnr: number;
  enob: number;
  n: number;
  l: number;
  osr: number;
  /** which of the signal bandwidth and the modulator clock is given (the other follows from the OSR) */
  rateAs: 'bw' | 'fs';
  bw: number;
  bwUnit: string;
  fs: number;
  fsUnit: string;
  ain: number;
}

/** A classic audio modulator: 1-bit, second order, OSR 128 for a 20 kHz band (5.12 MHz clock). */
export const defaults = (): OsState => ({
  solveFor: 'sqnr',
  targetAs: 'sqnr',
  sqnr: 100,
  enob: 16,
  n: 1,
  l: 2,
  osr: 128,
  rateAs: 'bw',
  bw: 20e3,
  bwUnit: 'kHz',
  fs: 5.12e6,
  fsUnit: 'MHz',
  ain: 0,
});

const U_F: Record<string, number> = { kHz: 1e3, MHz: 1e6, Hz: 1, GHz: 1e9, mHz: 1e-3 };
const targetIsSolved = (form: 'sqnr' | 'enob') => (_s: any, root: any) => root.solveFor === 'sqnr' || root.targetAs !== form;

const fields: FieldSpec[] = [
  {
    kind: 'section',
    title: 'In-band SQNR',
    fields: [
      {
        kind: 'number', key: 'sqnr', symbol: 'SQNR', label: 'In-band SQNR', suffix: 'dB', min: -1000, max: 2000, solvable: true,
        solvedWhen: targetIsSolved('sqnr'),
        onSolve: (_s, root) => (root.solveFor = 'sqnr'),
        onUnsolve: (_s, root) => {
          if (root.solveFor === 'sqnr') root.solveFor = 'osr';
          root.targetAs = 'sqnr';
        },
        help: 'Signal to quantization noise within the signal band 0…f_B, after ideal filtering. When solving, type the target here or as ENOB.',
      },
      {
        kind: 'number', key: 'enob', symbol: 'ENOB', label: 'Effective bits', suffix: 'bits', min: -200, max: 400, solvable: true,
        solvedWhen: targetIsSolved('enob'),
        onSolve: (_s, root) => (root.solveFor = 'sqnr'),
        onUnsolve: (_s, root) => {
          if (root.solveFor === 'sqnr') root.solveFor = 'osr';
          root.targetAs = 'enob';
        },
        help: 'ENOB = (SQNR − 1.76)/6.02: the resolution of an ideal Nyquist converter with the same in-band SQNR.',
      },
    ],
  },
  {
    kind: 'section',
    title: 'Modulator',
    fields: [
      { kind: 'number', key: 'n', symbol: 'N', label: 'Quantizer bits', suffix: 'bits', integer: true, min: 1, max: 24, solvable: true, limitNote: 'A quantizer has at least 1 bit (two levels).', help: 'Resolution of the modulator’s internal quantizer (1 for a single-bit ΔΣ). When solved: the fewest bits that meet the target.' },
      { kind: 'number', key: 'l', symbol: 'L', label: 'Noise-shaping order', integer: true, min: 0, max: 8, solvable: true, limitNote: 'The order counts integrators in the loop: 0 (plain oversampling) or more.', help: 'Order of the pure-differentiator NTF (1 − z⁻¹)^L. 0 = plain oversampling, no shaping. When solved: the lowest order that meets the target.' },
      { kind: 'number', key: 'osr', symbol: 'OSR', label: 'Oversampling ratio', suffix: '×', min: 1, max: 1e6, solvable: true, limitNote: 'An oversampling ratio below 1 would sample below the Nyquist rate of the signal band.', help: 'f_s / (2·f_B). Usually a power of two (32…256 for audio). When solved: the lowest OSR that meets the target.' },
      { kind: 'number', key: 'ain', symbol: 'A_in', label: 'Input level', suffix: 'dBFS', min: -200, max: 0, limitNote: '0 dBFS is a sine whose peaks reach the quantizer’s full scale; above it the formula does not apply.', help: 'Sine amplitude relative to the quantizer full scale. Real single-bit loops overload a few dB below 0 dBFS (maximum stable amplitude).' },
    ],
  },
  {
    kind: 'section',
    title: 'Rates',
    note: 'Enter the band or the clock; the other follows from the OSR.',
    fields: [
      {
        kind: 'number', key: 'bw', symbol: 'f_B', label: 'Signal bandwidth', units: U_F, unitKey: 'bwUnit', unitFamily: 'none', min: 1e-3, max: 1e12, solvable: true,
        solvedWhen: (_s, r) => r.rateAs === 'fs',
        onSolve: (_s, r) => (r.rateAs = 'fs'),
        onUnsolve: (_s, r) => (r.rateAs = 'bw'),
        limitNote: 'The signal band must have a positive width.',
        help: 'Highest signal frequency kept by the decimation filter. Shown green when it follows from the clock and the OSR.',
      },
      {
        kind: 'number', key: 'fs', symbol: 'f_s', label: 'Modulator clock', units: U_F, unitKey: 'fsUnit', unitFamily: 'none', min: 2e-3, max: 1e13, solvable: true,
        solvedWhen: (_s, r) => r.rateAs === 'bw',
        onSolve: (_s, r) => (r.rateAs = 'bw'),
        onUnsolve: (_s, r) => (r.rateAs = 'fs'),
        limitNote: 'The clock must be positive.',
        help: 'Sampling rate of the modulator, f_s = 2·OSR·f_B. Shown green when it follows from the band and the OSR.',
      },
    ],
  },
];

const SUP: Record<string, string> = { '0': '⁰', '1': '¹', '2': '²', '3': '³', '4': '⁴', '5': '⁵', '6': '⁶', '7': '⁷', '8': '⁸', '9': '⁹', '-': '⁻' };
/** 7.66 × 10¹¹⁰ (no e-notation in text shown to people) */
const sci = (x: number) => {
  const e = Math.floor(Math.log10(x));
  return `${(x / 10 ** e).toFixed(2)} × 10${String(e).split('').map((c) => SUP[c]).join('')}`;
};
const fmtDb = (v: number) => `${v.toFixed(2).replace('-', '−')} dB`;
const LABEL: Record<string, string> = { sqnr: 'In-band SQNR', enob: 'Effective bits', n: 'Quantizer bits', l: 'Noise-shaping order', osr: 'Oversampling ratio', bw: 'Signal bandwidth', fs: 'Modulator clock', ain: 'Input level' };
const ST_EQ = { eq: 'SQNR = 6.02N + 1.76 + 20 log₁₀((2^N − 1)/2^N) − 10 log₁₀(π^{2L} / (2L + 1)) + (2L + 1) × 10 log₁₀(OSR)' };

export function compute(st: OsState): CalcReport {
  const s: OsState = { ...st };
  const solving = s.solveFor !== 'sqnr';
  for (const k of ['sqnr', 'enob', 'n', 'l', 'osr', 'bw', 'fs', 'ain'] as const)
    if (typeof s[k] !== 'number' || !Number.isFinite(s[k])) throw new InputError(`${LABEL[k]} is not a number.`, [`${LABEL[k]} needs a finite number, such as 1, 2, 128 or 20k.`]);
  if (s.solveFor !== 'n' && (!Number.isInteger(s.n) || s.n < 1)) throw new InputError('Quantizer bits must be a whole number of at least 1.', ['The quantizer inside the loop has 2^N levels; a single-bit modulator has N = 1.']);
  if (s.solveFor !== 'l' && (!Number.isInteger(s.l) || s.l < 0)) throw new InputError('Noise-shaping order must be a whole number, 0 or more.', ['The order is the number of integrators in the loop filter; 0 means plain oversampling.']);
  if (s.solveFor !== 'osr' && !(s.osr >= 1)) throw new InputError(`Oversampling ratio (${+s.osr.toPrecision(4)}) must be at least 1.`, ['The oversampling ratio is f_s/(2 f_B). Below 1 the clock is under the Nyquist rate of the signal band and the band aliases.']);
  if (s.rateAs === 'bw' && !(s.bw > 0)) throw new InputError('Signal bandwidth must be more than 0.', ['The signal band sets the clock through f_s = 2·OSR·f_B.']);
  if (s.rateAs === 'fs' && !(s.fs > 0)) throw new InputError('Modulator clock must be more than 0.', ['The clock sets the signal band through f_B = f_s/(2·OSR).']);
  if (s.ain > 0) throw new InputError(`Input level (${+s.ain.toPrecision(4)} dBFS) cannot be above 0 dBFS.`, ['0 dBFS is a sine whose peaks reach the quantizer’s full scale. Above it the quantizer overloads and the loop of a noise-shaping modulator becomes unstable.']);

  const warnings: string[] = [];
  const notes: string[] = [];
  const fail = (why: string, detail: ErrorDetailItem[]) => failReport(ID, why, detail, { solveFor: s.solveFor });
  const target = s.targetAs === 'enob' ? s.enob * DB_PER_BIT + DB_1P5 : s.sqnr;
  const tName = `The target (${fmtDb(target)}${s.targetAs === 'enob' ? `, ${String(+s.enob.toFixed(3)).replace('-', '−')} bits` : ''})`;
  let lExact: number | null = null;
  let nExact: number | null = null;
  if (solving && (target < -1000 || target > 2000 || enobOf(target) < -200 || enobOf(target) > 400))
    throw new InputError(`${tName} is outside the range this calculator handles.`, ['The target is shown both as SQNR and as effective bits, so both must fit: −1000 to 2000 dB and −200 to 400 bits. Real converters reach about 0 to 150 dB.']);

  if (s.solveFor === 'osr') {
    const o = osrFor(target, s.n, s.l, s.ain);
    if (o > 1e6)
      return fail(`${tName} would need an oversampling ratio of ${sci(o)}, more than this calculator accepts (1 000 000).`, [
        `With order ${s.l} each doubling of the OSR adds ${((2 * s.l + 1) * 3.01).toFixed(1)} dB:`,
        ST_EQ,
        'To fix it, raise the noise-shaping order, add quantizer bits, or lower the target.',
      ]);
    s.osr = Math.max(1, o);
    if (o < 1) warnings.push('The target is met without oversampling (OSR = 1): the quantizer alone is enough.');
  } else if (s.solveFor === 'l') {
    let best = -Infinity;
    let bestL = 0;
    let found: number | null = null;
    for (let l = 0; l <= 8; l++) {
      const v = sqnr(s.n, l, s.osr, s.ain);
      if (v > best) {
        best = v;
        bestL = l;
      }
      if (found == null && v >= target - 1e-9 * Math.max(1, Math.abs(target))) found = l;
    }
    if (found == null)
      return fail(`${tName} is above what any order up to 8 reaches at OSR ${+s.osr.toPrecision(4)} (${fmtDb(best)} at order ${bestL}).`, [
        'Each order of noise shaping pushes more quantization noise out of the signal band, but also amplifies it by π² (9.9 dB) per order near the band edge. At a low OSR the second effect wins, so beyond some order more shaping makes things worse.',
        ST_EQ,
        'To fix it, raise the OSR, add quantizer bits, or lower the target.',
      ]);
    lExact = found;
    s.l = found;
  } else if (s.solveFor === 'n') {
    // the DAC-reference term makes SQNR a little steeper than 6.02 dB per bit: bisect the continuous form
    const f = (n: number) => sqnr(n, s.l, s.osr, s.ain) - target;
    let n0 = 1;
    if (f(1) < 0) {
      let a = 1;
      let b = 2;
      while (f(b) < 0 && b < 1e4) b *= 2;
      for (let i = 0; i < 200 && b - a > 1e-12; i++) {
        const m = (a + b) / 2;
        if (f(m) < 0) a = m;
        else b = m;
      }
      n0 = b;
    }
    nExact = n0;
    s.n = Math.max(1, Math.ceil(n0 - 1e-9));
    while (s.n > 1 && f(s.n - 1) >= -1e-9 * Math.max(1, Math.abs(target))) s.n--;
    if (s.n > 24)
      return fail(`The quantizer would need ${n0.toFixed(2)} bits, more than this calculator accepts (24 bits).`, [
        'Each quantizer bit adds 6.02 dB:',
        ST_EQ,
        'To fix it, raise the OSR or the noise-shaping order, or lower the target.',
      ]);
  }
  // the rate that is not given follows from the (solved) OSR
  if (s.rateAs === 'bw') s.fs = 2 * s.osr * s.bw;
  else s.bw = s.fs / (2 * s.osr);
  if (s.fs > 1e13)
    return fail(`The modulator clock would be ${sci(s.fs)} Hz, more than this calculator accepts (10 THz).`, [
      'The clock is twice the oversampling ratio times the signal bandwidth:',
      { eq: 'f_s = 2 × OSR × f_B' },
      `With OSR ${+s.osr.toPrecision(4)} and a ${si(s.bw, 'Hz', 3)} band that is ${sci(s.fs)} Hz; the fastest modulators clock at a few GHz. To fix it, narrow the signal band or lower the OSR (and raise the order or the quantizer bits instead).`,
    ]);
  if (s.bw < 1e-3)
    return fail(`The signal bandwidth would be ${si(s.bw, 'Hz', 3)}, less than this calculator accepts (1 mHz).`, [
      'The signal band is the clock divided by twice the oversampling ratio:',
      { eq: 'f_B = f_s / (2 × OSR)' },
      'To fix it, raise the clock or lower the OSR.',
    ]);

  const v = sqnr(s.n, s.l, s.osr, s.ain);
  const vx = sqnrExact(s.n, s.l, s.osr, s.ain);
  const nyq = DB_PER_BIT * s.n + DB_1P5 + s.ain + dacRef(s.n, s.l);
  const vTb = sqnrTextbook(s.n, s.l, s.osr, s.ain);
  const enob = enobOf(v);
  const fOut = 2 * s.bw;
  const inband = bandFraction(s.l, s.fs, 0, s.bw);
  // ── validity
  if (Math.abs(vx - v) > 0.5) warnings.push(`At OSR ${+s.osr.toPrecision(4)} the small-angle formula is off by ${(v - vx).toFixed(1)} dB: with the exact sin-shaped NTF the in-band SQNR is ${fmtDb(vx)}. The formula assumes OSR ≫ 1.`);
  if (s.n === 1 && s.l >= 3) warnings.push(`A single-bit loop with the pure (1 − z⁻¹)^${s.l} NTF is unstable. Practical high-order designs limit the NTF’s out-of-band gain (about 1.5) and reach clearly less than this upper bound; design the NTF, or use a multi-bit quantizer.`);
  else if (s.l >= 1 && s.n === 1 && s.ain > -3) notes.push('Single-bit noise-shaping loops overload a few dB below full scale; the peak SQNR is reached at their maximum stable amplitude, not at 0 dBFS.');
  if (s.l > 0 && s.osr < 4) notes.push('Noise shaping needs a high OSR to pay off: below about 4× the shaping penalty π^{2L}/(2L+1) outweighs the gain.');
  if (s.solveFor === 'osr') {
    const p2 = 2 ** Math.ceil(Math.log2(s.osr) - 1e-12);
    notes.push(`Next power of two: OSR ${p2} gives ${fmtDb(sqnr(s.n, s.l, p2, s.ain))}.`);
  }

  const it = (key: string, label: string, value: number | string | null, unit: string, display: string, extra: Partial<ResultItem> = {}): ResultItem => ({ key, label, value, unit, display, ...extra });
  const primary: ResultItem[] = [];
  if (s.solveFor === 'osr') primary.push(it('osr', 'Oversampling ratio', s.osr, '', `${+s.osr.toPrecision(5)}×`, { symbol: 'OSR', solved: true, primary: true, note: `for ${fmtDb(target)}` }));
  if (s.solveFor === 'l') primary.push(it('l', 'Noise-shaping order', s.l, '', `L = ${s.l}`, { symbol: 'L', solved: true, primary: true, note: `lowest order for ${fmtDb(target)}` }));
  if (s.solveFor === 'n') primary.push(it('n', 'Quantizer bits', s.n, 'bit', `${s.n} bits`, { symbol: 'N', solved: true, primary: true, note: `exact ${nExact!.toFixed(2)} bits` }));
  if (!solving) {
    primary.push(it('sqnr', 'In-band SQNR', v, 'dB', fmtDb(v), { symbol: 'SQNR', solved: true, primary: true, note: `0…${si(s.bw, 'Hz', 3)}` }));
    primary.push(it('enob', 'ENOB', enob, 'bit', `${enob.toFixed(2)} bits`, { symbol: 'ENOB', solved: true, primary: true, note: `${(enob - s.n).toFixed(2).replace('-', '−')} bits over the quantizer` }));
  } else {
    primary.push(it('sqnrAchieved', 'SQNR achieved', v, 'dB', fmtDb(v), { symbol: 'SQNR', primary: true, note: `target ${fmtDb(target)}` }));
    primary.push(it('enobAchieved', 'ENOB achieved', enob, 'bit', `${enob.toFixed(2)} bits`, { symbol: 'ENOB', primary: true }));
  }
  primary.push(it(s.rateAs === 'bw' ? 'fs' : 'bw', s.rateAs === 'bw' ? 'Modulator clock' : 'Signal bandwidth', s.rateAs === 'bw' ? s.fs : s.bw, 'Hz', si(s.rateAs === 'bw' ? s.fs : s.bw, 'Hz', 4), { symbol: s.rateAs === 'bw' ? 'f_s' : 'f_B', solved: true, primary: true, note: s.rateAs === 'bw' ? '2·OSR·f_B' : 'f_s/(2·OSR)' }));
  const gB = 'SQNR budget';
  const gD = 'Decimation';
  const cicK = s.l + 1;
  const cicBits = s.n + cicK * Math.log2(s.osr);
  const rest: ResultItem[] = [];
  if (solving)
    rest.push(
      it('sqnr', 'Target SQNR', target, 'dB', fmtDb(target), { symbol: 'SQNR', group: 'Target', solved: s.targetAs !== 'sqnr' }),
      it('enob', 'Target ENOB', enobOf(target), 'bit', `${enobOf(target).toFixed(3)} bits`, { symbol: 'ENOB', group: 'Target', solved: s.targetAs !== 'enob' }),
    );
  rest.push(
    it('sqnrNyq', 'Nyquist-rate SQNR', nyq, 'dB', fmtDb(nyq), { symbol: 'SQNR_0', group: gB, note: s.l > 0 ? '6.02N + 1.76 + DAC ref. + A_in, no oversampling' : '6.02N + 1.76 + A_in, no oversampling' }),
    it('osGain', 'Oversampling gain', (2 * s.l + 1) * 10 * Math.log10(s.osr), 'dB', fmtDb((2 * s.l + 1) * 10 * Math.log10(s.osr)), { group: gB, note: `(2L + 1)·10·log OSR, ${((2 * s.l + 1) * 3.01).toFixed(2)} dB per octave` }),
    it('penalty', 'Shaping penalty', shapingPenalty(s.l), 'dB', fmtDb(-shapingPenalty(s.l)), { group: gB, note: '−10·log(π^{2L}/(2L+1))' }),
    it('improvement', 'Improvement', v - nyq, 'dB', fmtDb(v - nyq), { group: gB, note: `${((v - nyq) / DB_PER_BIT).toFixed(2)} bits` }),
    it('sqnrExact', 'Exact-NTF SQNR', vx, 'dB', fmtDb(vx), { group: gB, note: '∫(2 sin)^{2L}, no small-angle step' }),
    ...(s.l > 0
      ? [
        it('dacRef', 'DAC reference', dacRef(s.n, s.l), 'dB', fmtDb(dacRef(s.n, s.l)), { group: gB, note: '20·log((2^N − 1)/2^N): 0 dBFS = DAC outer levels' }),
        it('sqnrTextbook', 'Textbook form', vTb, 'dB', fmtDb(vTb), { group: gB, note: 'sine of peak 2^(N−1)·q, beyond the DAC levels' }),
      ]
      : []),
    it('outOfBand', 'Noise outside the band', 1 - inband, '', `${(100 * (1 - inband)).toPrecision(6)} % (${fmtDb(-10 * Math.log10(inband))} re in-band)`, { group: gB }),
    it('fOut', 'Output rate', fOut, 'Hz', si(fOut, 'S/s', 4), { symbol: 'f_out', group: gD, note: 'f_s / OSR = 2 f_B' }),
    it('extraBits', 'Bits gained', enob - s.n, 'bit', `${(enob - s.n).toFixed(2)} bits`, { group: gD, note: 'ENOB − N' }),
    it('outWord', 'Output word', Math.ceil(enob), 'bit', `≥ ${Math.max(1, Math.ceil(enob))} bits`, { group: gD, note: 'to carry the in-band SQNR' }),
    it('cicBits', `sinc^${cicK} register width`, cicBits, 'bit', `${Math.ceil(cicBits - 1e-9)} bits`, { group: gD, note: `N + ${cicK}·log₂ OSR (Hogenauer)` }),
  );

  // alias bands that fold onto 0…f_B when the output is decimated to f_out
  const rows: TableSpec['rows'] = [];
  const disp: Record<string, string>[] = [];
  const kMax = Math.min(8, Math.floor(s.osr / 2));
  for (let k = 1; k <= kMax; k++) {
    const f1 = k * fOut - s.bw;
    const f2 = Math.min(k * fOut + s.bw, s.fs / 2);
    const rel = 10 * Math.log10(bandFraction(s.l, s.fs, f1, f2) / inband);
    rows.push({ k, f1, f2, rel });
    disp.push({ k: String(k), f1: si(f1, 'Hz', 4), f2: si(f2, 'Hz', 4), rel: `${rel.toFixed(1)} dB` });
  }
  const tables: TableSpec[] = kMax
    ? [{
      id: 'alias-bands', title: 'Bands that fold onto the signal band',
      columns: [{ key: 'k', label: 'k' }, { key: 'f1', label: 'From', unit: 'Hz', align: 'right' }, { key: 'f2', label: 'To', unit: 'Hz', align: 'right' }, { key: 'rel', label: 'Shaped noise re in-band', unit: 'dB', align: 'right' }],
      rows, display: disp,
      note: 'Bands k·f_out ± f_B alias onto 0…f_B at the output rate. The decimation filter must attenuate each by more than the noise it holds relative to the in-band noise (plus a margin, about 10 dB) so the folded noise does not raise the in-band floor.',
    }]
    : [];
  const report: CalcReport = { calc: ID, ok: true, solveFor: s.solveFor, results: [...primary, ...rest], graphs: [], tables, warnings, notes };
  report.summary = `${s.n}-bit quantizer, order ${s.l}, OSR ${+s.osr.toPrecision(5)} · f_s ${si(s.fs, 'Hz', 4)}, f_B ${si(s.bw, 'Hz', 4)} · SQNR ${fmtDb(v)} (${enob.toFixed(2)} bits)`;
  notes.push('Linear model: the quantization error is white, of power q²/12, and independent of the signal; idle tones and overload of real loops are not modelled.');
  report.details = { sqnr: v, sqnrExact: vx, enob, nyq, lExact, nExact, inband, osr: s.osr, fs: s.fs, bw: s.bw };
  report.graphs = graphs(s, v, solving ? target : null);
  return report;
}

function logspace(a: number, b: number, n: number): number[] {
  return Array.from({ length: n }, (_, i) => a * (b / a) ** (i / (n - 1)));
}

const ORDER_COLORS = ['#9a8f7a', '#4f8a8b', '#1f4e5f', '#c47b17', '#6b5b95', '#2f7d4f', '#8b6b3d', '#5b7d95', '#7a5b6b'];

function graphs(s: OsState, v: number, target: number | null): GraphSpec[] {
  const oHi = Math.max(4096, s.osr * 4);
  const osrs = logspace(1, oHi, 181);
  const orders = [...new Set([0, 1, 2, 3, 4, 5, s.l])].sort((a, b) => a - b);
  const g1: GraphSpec = {
    id: 'sqnr-vs-osr',
    title: 'SQNR vs oversampling ratio',
    subtitle: `${s.n}-bit quantizer at ${s.ain} dBFS: (2L + 1)·3 dB per doubling of the OSR`,
    x: { label: 'Oversampling ratio', unit: '×', log: true },
    y: [{ id: 'db', label: 'In-band SQNR', unit: 'dB', min: 0, max: Math.ceil(Math.max(v + 40, 160, (target ?? 0) + 20) / 20) * 20 }],
    series: orders.map((l) => ({ label: `L = ${l}`, x: osrs, y: osrs.map((o) => sqnr(s.n, l, o, s.ain)), axis: 'db', color: l === s.l ? '#1f4e5f' : ORDER_COLORS[l % ORDER_COLORS.length], width: l === s.l ? 2.6 : 1.2, dash: l === s.l ? undefined : [5, 3] })),
    hlines: target != null ? [{ value: target, label: `target ${target.toFixed(1)} dB`, axis: 'db', color: '#8b1e1e', dash: [4, 3] }] : [],
    vlines: [{ value: s.osr, label: `OSR ${+s.osr.toPrecision(4)}` }],
    markers: [{ x: s.osr, y: v, axis: 'db', label: `${v.toFixed(1)} dB` }],
  };
  const fs = logspace(s.fs * 1e-6, s.fs / 2, 241);
  const g2: GraphSpec = {
    id: 'ntf',
    title: 'Noise transfer function |1 − z⁻¹|^L',
    subtitle: `f_s = ${si(s.fs, 'Hz', 3)}: noise pushed out of 0…f_B, amplified up to 2^L (${(6.02 * s.l).toFixed(1)} dB) at f_s/2`,
    x: { label: 'Frequency', unit: 'Hz', log: true },
    y: [{ id: 'db', label: '|NTF|', unit: 'dB', min: Math.max(-300, Math.floor(ntfDb(Math.max(1, s.l), fs[0], s.fs) / 20) * 20), max: Math.ceil((6.03 * Math.max(...orders)) / 10) * 10 + 10 }],
    series: orders.filter((l) => l > 0 || s.l === 0).map((l) => ({ label: `L = ${l}`, x: fs, y: fs.map((f) => ntfDb(l, f, s.fs)), axis: 'db', color: l === s.l ? '#1f4e5f' : ORDER_COLORS[l % ORDER_COLORS.length], width: l === s.l ? 2.6 : 1.1, dash: l === s.l ? undefined : [5, 3] })),
    vlines: [{ value: s.bw, label: `fB = ${si(s.bw, 'Hz', 3)}` }],
    legend: 'below',
  };
  return [g1, g2];
}

export const def: CalcDef<OsState> = {
  id: ID,
  version: '0.1.0',
  method:
    'Linear model of oversampling and ΔΣ noise shaping with NTF (1 − z⁻¹)^L: SQNR = 6.02N + 1.76 − 10·log10(π^{2L}/(2L+1)) + (2L+1)·10·log10(OSR) (Schreier & Temes, Understanding Delta-Sigma Data Converters, §2), referred to the feedback DAC full scale with + 20·log10((2^N − 1)/2^N) (1-bit MOD1 = 30·log OSR − 3.4 dB), exact in-band integral of (2 sin πf/fs)^{2L} for comparison, plain oversampling gain 10·log10 OSR (ADI MT-001); sinc^K decimator register growth N + K·log2 OSR (Hogenauer 1981). OSR and bits solve in closed form, order by search over 0–8.',
  fields,
  defaults,
  solve: {
    default: 'sqnr',
    analysis: 'sqnr',
    options: [
      { key: 'sqnr', label: 'In-band SQNR and ENOB (analysis)' },
      { key: 'osr', label: 'OSR for a target' },
      { key: 'l', label: 'Noise-shaping order for a target' },
      { key: 'n', label: 'Quantizer bits for a target' },
    ],
  },
  compute,
  controls: {
    targetAs: (raw) => {
      const v = String(raw);
      if (!['sqnr', 'enob'].includes(v)) throw new Error('targetAs must be one of "sqnr", "enob"');
      return v;
    },
    rateAs: (raw) => {
      const v = String(raw);
      if (!['bw', 'fs'].includes(v)) throw new Error('rateAs must be one of "bw", "fs"');
      return v;
    },
  },
  sync: (s) => {
    if (s.solveFor === 'sqnr') return;
    if (s.targetAs === 'enob') s.sqnr = s.enob * DB_PER_BIT + DB_1P5;
    else s.enob = enobOf(s.sqnr);
  },
  examples: [
    { id: 'audio-mod2', label: '1-bit, 2nd order, OSR 128, 20 kHz: 94 dB', state: defaults() },
    { id: 'plain-4x', label: 'Plain oversampling 4× of a 12-bit ADC: +6 dB, 1 bit', state: { solveFor: 'sqnr', targetAs: 'sqnr', n: 12, l: 0, osr: 4, rateAs: 'bw', bw: 12.5e6, bwUnit: 'MHz', ain: 0 } },
    { id: 'osr-for-16', label: 'OSR for 16 ENOB, 1-bit, 2nd order', state: { solveFor: 'osr', targetAs: 'enob', enob: 16, n: 1, l: 2, osr: 64, rateAs: 'bw', bw: 20e3, bwUnit: 'kHz', ain: 0 } },
    { id: 'order-for-24', label: 'Order for 24 bits, 4-bit quantizer, OSR 64', state: { solveFor: 'l', targetAs: 'enob', enob: 24, n: 4, l: 3, osr: 64, rateAs: 'bw', bw: 24e3, bwUnit: 'kHz', ain: 0 } },
    { id: 'bw-from-clock', label: 'Signal band for a 100 MHz clock, OSR 32, 3-bit, 3rd order', state: { solveFor: 'sqnr', targetAs: 'sqnr', n: 3, l: 3, osr: 32, rateAs: 'fs', fs: 100e6, fsUnit: 'MHz', ain: -3 } },
    { id: 'mod1', label: 'MOD1, 1-bit, OSR 64: 30 log OSR − 3.4 = 50.8 dB', state: { solveFor: 'sqnr', targetAs: 'sqnr', n: 1, l: 1, osr: 64, rateAs: 'bw', bw: 20e3, bwUnit: 'kHz', ain: 0 } },
  ],
};
