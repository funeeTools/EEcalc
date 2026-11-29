/** Quantization noise — definition (inputs, solve-for, report). DOM-free. */

import { invert } from '@/core/calc/solve';
import type { CalcDef, CalcReport, ErrorDetailItem, GraphSpec, ResultItem } from '@/core/calc/types';
import { InputError, failReport } from '@/core/calc/types';
import type { FieldSpec } from '@/core/form/form';
import { si } from '@/core/units';
import { U_FREQ } from '@/core/unitsets';
import { DB_1P5, DB_PER_BIT, crestFactor, ditherVar, errorMoments, meanRipple, overloadPower, qTail, quantize, type Dither, type QnInputs, type SignalType } from './model';

const ID = 'signal/quantization-noise';

export interface QnState {
  solveFor: 'snr' | 'n' | 'level';
  snr: number;
  n: number;
  vfs: number;
  fs: number;
  fsUnit: string;
  type: SignalType;
  cf: number;
  level: number;
  dither: Dither;
  sigmaD: number;
}

/** A 12-bit ADC with a 3.3 V span sampling a full-scale sine at 100 kS/s: the textbook 74.0 dB. */
export const defaults = (): QnState => ({
  solveFor: 'snr',
  snr: 74,
  n: 12,
  vfs: 3.3,
  fs: 100e3,
  fsUnit: 'kHz',
  type: 'sine',
  cf: 4,
  level: 0,
  dither: 'none',
  sigmaD: 0.5,
});

const TYPES = [
  { value: 'sine', label: 'Sine (crest factor √2)' },
  { value: 'triangle', label: 'Triangle / uniform (√3)' },
  { value: 'square', label: 'Square / two-level (1)' },
  { value: 'gauss', label: 'Gaussian noise-like (OFDM, audio)' },
  { value: 'custom', label: 'Other: crest factor' },
];
const DITHERS = [
  { value: 'none', label: 'None' },
  { value: 'rpdf', label: 'RPDF, 1 LSB p-p (rectangular)' },
  { value: 'tpdf', label: 'TPDF, 2 LSB p-p (triangular)' },
  { value: 'gauss', label: 'Gaussian, σ in LSB' },
];
const TYPE_NAME: Record<SignalType, string> = { sine: 'sine', triangle: 'triangle', square: 'square wave', gauss: 'Gaussian signal', custom: 'signal' };

const fields: FieldSpec[] = [
  {
    kind: 'section',
    title: 'Signal-to-noise',
    fields: [
      { kind: 'number', key: 'snr', symbol: 'SNR', label: 'SNR incl. dither, clip', suffix: 'dB', min: -500, max: 1000, solvable: true, help: 'Signal over the total error: quantization noise q²/12, the dither noise and the clipping distortion. Equals the SQNR with no dither and no clipping. Type a target and click ◎ on the bits or the input level.' },
    ],
  },
  {
    kind: 'section',
    title: 'Quantizer',
    fields: [
      { kind: 'number', key: 'n', symbol: 'N', label: 'Resolution', suffix: 'bits', integer: true, min: 1, max: 32, solvable: true, limitNote: 'A quantizer has at least 1 bit (two levels).', help: 'Number of bits: 2^N levels. When solved: the smallest whole number of bits that meets the target.' },
      { kind: 'number', key: 'vfs', symbol: 'V_FS', label: 'Full-scale range (p-p)', unit: 'V', min: 1e-6, max: 1e4, limitNote: 'The full-scale range is the span of all the codes and must be positive.', help: 'Peak-to-peak input span (V_ref for a unipolar ADC, 2·V_ref for a bipolar one). Sets the LSB size q = V_FS/2^N.' },
      { kind: 'number', key: 'fs', symbol: 'f_s', label: 'Sample rate', units: U_FREQ, unitKey: 'fsUnit', min: 1e-3, max: 1e12, limitNote: 'The noise is spread from DC to half the sample rate, which must be positive.', help: 'Spreads the noise over DC…f_s/2: sets the noise density, not the total noise.' },
    ],
  },
  {
    kind: 'section',
    title: 'Signal',
    fields: [
      { kind: 'select', key: 'type', label: 'Signal type', structural: true, options: TYPES, help: 'Sets the crest factor (peak/rms) and so where clipping starts. Gaussian signals clip now and then at any level: the page adds that distortion.' },
      { kind: 'number', key: 'cf', symbol: 'CF', label: 'Crest factor', suffix: '×', min: 1, max: 100, visible: (s) => s.type === 'custom', limitNote: 'The peak of a signal can never be below its rms value, so the crest factor is at least 1.', help: 'Peak / rms of the signal (a ratio, not dB). Only the clipping point is modelled for this type, not the clipping distortion.' },
      { kind: 'number', key: 'level', symbol: 'L', label: 'Input level (rms)', suffix: 'dBFS', min: -300, max: 30, solvable: true, help: 'Signal rms relative to the rms of a full-scale sine (0 dBFS = a sine that just fills the range). Above the clipping point the clipping distortion is added. When solved: the lowest level that meets the target.' },
    ],
  },
  {
    kind: 'section',
    title: 'Dither',
    fields: [
      { kind: 'select', key: 'dither', label: 'Dither', structural: true, options: DITHERS, help: 'Noise added before the quantizer (not subtracted after). It costs SNR but makes the error independent of the signal.' },
      { kind: 'number', key: 'sigmaD', symbol: 'σ_d', label: 'Dither rms', suffix: 'LSB', min: 0, max: 100, visible: (s) => s.dither === 'gauss', help: 'Standard deviation of Gaussian dither in LSB. About 0.5 LSB makes the mean error nearly independent of the signal.' },
    ],
  },
];

const fmtDb = (v: number) => `${v.toFixed(2).replace('-', '−')} dB`;
const LABEL: Record<string, string> = { snr: 'SNR incl. dither, clip', n: 'Resolution', vfs: 'Full-scale range (p-p)', fs: 'Sample rate', cf: 'Crest factor', level: 'Input level (rms)', sigmaD: 'Dither rms' };
const Q_EQ = { eq: 'SQNR = 6.02 × N + 1.76 dB + L   (L = input level in dBFS)' };

const inputsOf = (s: QnState): QnInputs => ({ n: s.n, vfs: s.vfs, fs: s.fs, type: s.type, cf: s.cf, level: s.level, dither: s.dither, sigmaD: s.sigmaD });

export function compute(st: QnState): CalcReport {
  const s: QnState = { ...st };
  const solving = s.solveFor !== 'snr';
  for (const k of ['snr', 'n', 'vfs', 'fs', 'cf', 'level', 'sigmaD'] as const)
    if (typeof s[k] !== 'number' || !Number.isFinite(s[k])) throw new InputError(`${LABEL[k]} is not a number.`, [`${LABEL[k]} needs a finite number, such as 12, 3.3 or −1.`]);
  if (!(s.vfs > 0)) throw new InputError('Full-scale range (p-p) must be more than 0.', ['The full-scale range is the span of all the codes; the LSB is that span divided by 2^N.']);
  if (!(s.fs > 0)) throw new InputError('Sample rate must be more than 0.', ['The quantization noise spreads from DC to half the sample rate; the sample rate sets its density.']);
  if (s.solveFor !== 'n' && (!Number.isInteger(s.n) || s.n < 1)) throw new InputError('Resolution must be a whole number of at least 1 bit.', ['A quantizer with N bits has 2^N levels; N is a whole number.']);
  if (s.type === 'custom' && s.cf < 1) throw new InputError(`Crest factor (${+s.cf.toPrecision(4)}) cannot be below 1.`, ['The crest factor is peak divided by rms. The peak of a signal is never below its rms value, so the smallest crest factor is 1, a square wave.']);
  if (s.dither === 'gauss' && s.sigmaD < 0) throw new InputError('Dither rms cannot be negative.', ['A standard deviation is never negative. Enter 0 for no dither.']);

  const warnings: string[] = [];
  const notes: string[] = [];
  const fail = (why: string, detail: ErrorDetailItem[]) => failReport(ID, why, detail, { solveFor: s.solveFor });
  const target = s.snr;
  const tName = `The target (${fmtDb(target)})`;
  const snrWith = (p: Partial<QnInputs>) => quantize({ ...inputsOf(s), ...p }).snr;
  let nExact: number | null = null;
  let otherRoot: number | null = null;
  const cf = crestFactor(s.type, s.cf);

  if (s.solveFor === 'n') {
    // every noise term but clipping scales with q²: q² (1/12 + dither) = S/10^(T/10) − P_overload
    const v = s.vfs / 2;
    const psig = ((v * v) / 2) * 10 ** (s.level / 10);
    const po = overloadPower(s.type, Math.sqrt(psig), v, s.cf);
    const room = psig / 10 ** (target / 10) - po;
    if (!(room > 0))
      return fail(`${tName} is above what the clipping distortion allows at any resolution (${fmtDb(10 * Math.log10(psig / po))}).`, [
        `At ${s.level.toFixed(1).replace('-', '−')} dBFS the ${TYPE_NAME[s.type]} clips, and the clipped-off part is an error that more bits cannot remove.`,
        'More bits only shrink the step size, and with it the quantization and dither noise; the clipping distortion stays.',
        'To fix it, lower the input level (more back-off), or lower the target.',
      ]);
    const q2 = room / (1 / 12 + ditherVar(s.dither, s.sigmaD));
    nExact = Math.log2(s.vfs / Math.sqrt(q2));
    s.n = Math.max(1, Math.ceil(nExact - 1e-9));
    // when clipping dominates, room is a small difference of large powers: settle the rounding on the forward model
    while (s.n > 1 && snrWith({ n: s.n - 1 }) >= target - 1e-9 * Math.max(1, Math.abs(target))) s.n--;
    while (s.n < 64 && snrWith({ n: s.n }) < target - 1e-9 * Math.max(1, Math.abs(target))) s.n++;
    if (s.n > 32)
      return fail(`The resolution would be ${nExact.toFixed(2)} bits, more than the largest value this calculator accepts (32 bits).`, [
        'Each bit halves the step size, which lowers the quantization noise by 6.02 dB:',
        Q_EQ,
        'Real converters stop at about 24 bits, where analog noise takes over. To fix it, lower the target or raise the input level.',
      ]);
  } else if (s.solveFor === 'level') {
    // SNR rises 1 dB per dB until clipping sets in, then falls: take the lowest level that meets the target
    // the same range as the analysis (a custom signal above its clipping point is analysed with a warning)
    const hi = 30;
    const lo = -300;
    const r = invert((l) => snrWith({ level: l }), target, { lo, hi, log: false, samples: 660 });
    if (!r.ok && snrWith({ level: lo }) > target)
      return fail(`${tName} is below the SNR even at the lowest level this calculator accepts (${fmtDb(snrWith({ level: lo }))} at −300 dBFS).`, [
        'The level is solved as the lowest input that still meets the target. Every level from −300 dBFS up gives more than this target.',
        Q_EQ,
        'To fix it, raise the target to a realistic value.',
      ]);
    if (!r.ok) {
      // the best the quantizer can do, and at what level
      let bestL = lo;
      let best = -Infinity;
      for (let l = lo; l <= hi; l += 0.05) {
        const v = snrWith({ level: l });
        if (v > best) {
          best = v;
          bestL = l;
        }
      }
      return fail(`${tName} is above the best this quantizer reaches at any level (${fmtDb(best)} at ${bestL.toFixed(1).replace('-', '−')} dBFS).`, [
        'Raising the input level lifts the signal above the fixed quantization noise by 1 dB per dB, until the peaks reach full scale and clipping distortion grows faster than the signal.',
        Q_EQ,
        'To fix it, add bits, use less dither, or lower the target.',
      ]);
    }
    // N is rounded up when solved, so a level solve from there for the same target gives a lower level than the
    // one in the box: a legitimate round-trip difference (harness), not an error.
    const roots = [...r.roots].sort((a, b) => a - b);
    s.level = roots[0];
    otherRoot = roots.length > 1 ? roots[roots.length - 1] : null;
  }

  const o = quantize(inputsOf(s));
  const lsbStr = si(o.q, 'V', 4);
  // ── validity notes and warnings
  if (o.po > 0.01 * (o.pq + o.pd)) {
    const dbc = 10 * Math.log10(o.po / o.psig);
    warnings.push(s.type === 'gauss' ? `Clipping: the peaks of the Gaussian signal exceed full scale ${(200 * qTail((s.vfs / 2) / o.vrms)).toPrecision(2)} % of the time and the clipping distortion (${dbc.toFixed(1)} dBc) is ${o.po > o.pq + o.pd ? 'larger than' : 'a large part of'} the noise. Back off the level for the best SNR.` : `Clipping: the ${TYPE_NAME[s.type]}’s peaks exceed full scale and the clipping distortion (${dbc.toFixed(1)} dBc) dominates the error. Lower the input level below ${o.lClip!.toFixed(2)} dBFS.`);
  }
  if (s.type === 'custom' && o.lClip != null && s.level > o.lClip + 1e-9) warnings.push(`The peaks are above full scale (clipping starts at ${o.lClip.toFixed(2)} dBFS for a crest factor of ${s.cf}); the clipping distortion of this signal type is not modelled, so the SNR shown is too high.`);
  const vLsb = o.vrms / o.q;
  if (s.dither === 'none' && vLsb < 3) warnings.push(`The signal is only ${vLsb.toPrecision(2)} LSB rms: the error is no longer noise-like but harmonic distortion tied to the signal, and q²/12 is only an average. Add dither (TPDF) to make it noise.`);
  if (s.dither === 'gauss' && s.sigmaD > 0 && s.sigmaD < 0.3) notes.push(`Gaussian dither of ${s.sigmaD} LSB leaves a mean-error ripple of ${(meanRipple('gauss', s.sigmaD)).toPrecision(2)} LSB: below about 0.5 LSB it no longer linearises the quantizer.`);
  if (otherRoot != null) notes.push(`The target is also met at ${otherRoot.toFixed(2)} dBFS, on the clipping side; the lower level leaves more headroom.`);
  if (s.n >= 20) notes.push('Above about 20 bits the analog noise of real converters is far above q²/12; see the ADC SNR page for a budget with thermal noise.');

  const it = (key: string, label: string, value: number | string | null, unit: string, display: string, extra: Partial<ResultItem> = {}): ResultItem => ({ key, label, value, unit, display, ...extra });
  const primary: ResultItem[] = [];
  if (s.solveFor === 'n') primary.push(it('n', 'Resolution', s.n, 'bit', `${s.n} bits`, { symbol: 'N', solved: true, primary: true, note: `exact ${nExact!.toFixed(2)} bits for ${fmtDb(target)}` }));
  if (s.solveFor === 'level') primary.push(it('level', 'Lowest input level', s.level, 'dBFS', `${s.level.toFixed(2).replace('-', '−')} dBFS`, { symbol: 'L', solved: true, primary: true, note: `rms re full-scale sine; ${si(o.vrms, 'V', 3)} rms` }));
  primary.push(it(solving ? 'snrAchieved' : 'snr', solving ? 'SNR achieved' : 'SNR', o.snr, 'dB', fmtDb(o.snr), { symbol: 'SNR', solved: !solving, primary: true, note: s.dither !== 'none' || o.po > 0 ? `SQNR ${fmtDb(o.sqnr)} without dither` : '6.02N + 1.76 dB + L' }));
  primary.push(it('lsb', 'LSB size', o.q, 'V', lsbStr, { symbol: 'q', primary: true, note: `V_FS/2^${s.n}` }));
  primary.push(it('vq', 'Quantization noise', o.vq, 'V', `${si(o.vq, 'V', 4)} rms`, { symbol: 'q/√12', primary: true, note: `${(o.vq / o.q).toFixed(4)} LSB` }));
  const gQ = 'Quantizer';
  const gS = 'Signal';
  const gN = 'Noise and SNR';
  const gD = 'Dither';
  const pfs = (s.vfs * s.vfs) / 8;
  const rest: ResultItem[] = [
    it('sqnrFs', 'Ideal SQNR, full-scale sine', DB_PER_BIT * s.n + DB_1P5, 'dB', fmtDb(DB_PER_BIT * s.n + DB_1P5), { symbol: 'SQNR_FS', group: gQ, note: '6.02N + 1.76 dB' }),
    it('pq', 'Noise power q²/12', o.pq, 'V²', `${si(o.pq, 'V²', 4)} · ${(10 * Math.log10(o.pq / pfs)).toFixed(2).replace('-', '−')} dBFS`, { symbol: 'σ_q²', group: gQ }),
    it('codes', 'Levels', 2 ** s.n, '', s.n <= 40 ? (2 ** s.n).toLocaleString('en-US') : (2 ** s.n).toExponential(3), { symbol: '2^N', group: gQ, note: `code range ${fmtDb(20 * Math.log10(2 ** s.n))}` }),
    it('nsd', 'Noise density', o.nsd, 'V/√Hz', si(o.nsd, 'V/√Hz', 4), { symbol: 'e_q', group: gQ, note: `over DC…f_s/2 = ${si(s.fs / 2, 'Hz', 3)}${s.dither !== 'none' ? ', with dither' : ''}` }),
    it('nsdDbfs', 'Noise density', o.nsdDbfs, 'dBFS/Hz', `${o.nsdDbfs.toFixed(2).replace('-', '−')} dBFS/Hz`, { symbol: 'NSD', group: gQ }),
    it('vrms', 'Signal rms', o.vrms, 'V', si(o.vrms, 'V', 4), { symbol: 'V_rms', group: gS, note: `${vLsb.toPrecision(4)} LSB` }),
    it('crest', 'Crest factor', cf, '', cf == null ? 'unbounded (Gaussian)' : `${cf.toPrecision(4)} (${(20 * Math.log10(cf)).toFixed(2)} dB)`, { symbol: 'CF', group: gS }),
  ];
  if (s.type === 'gauss') {
    const k = s.vfs / 2 / o.vrms;
    rest.push(it('loading', 'Loading factor', k, '', `${k.toPrecision(4)} σ (${(20 * Math.log10(k)).toFixed(2)} dB)`, { symbol: 'k', group: gS, note: `full scale / rms; clips ${(200 * qTail(k)).toPrecision(3)} % of the time` }));
  } else {
    rest.push(
      it('peak', 'Peak', o.peak, 'V', si(o.peak!, 'V', 4), { symbol: 'V_pk', group: gS, note: `full scale ±${si(s.vfs / 2, 'V', 3)}` }),
      it('lClip', 'Clipping starts at', o.lClip, 'dBFS', `${o.lClip!.toFixed(2).replace('-', '−')} dBFS`, { symbol: 'L_clip', group: gS, note: `headroom ${(o.lClip! - s.level).toFixed(2).replace('-', '−')} dB` }),
      it('sqnrPeak', 'SQNR, peaks at full scale', o.sqnrPeakFs, 'dB', fmtDb(o.sqnrPeakFs!), { symbol: 'SQNR_pk', group: gS, note: '6.02N + 4.77 − 20·log CF' }),
    );
  }
  rest.push(
    it('sqnrGran', 'SQNR, granular only', o.sqnrGran, 'dB', fmtDb(o.sqnrGran), { symbol: 'SQNR_q', group: gN, note: '6.02N + 1.76 + L' }),
    it('clipDbc', 'Clipping distortion', o.po > 0 ? 10 * Math.log10(o.po / o.psig) : null, 'dBc', o.po > 0 ? `${(10 * Math.log10(o.po / o.psig)).toFixed(2).replace('-', '−')} dBc` : 'none', { group: gN, tone: o.po > o.pq + o.pd ? 'warn' : '' }),
    it('sqnr', 'SQNR (no dither)', o.sqnr, 'dB', fmtDb(o.sqnr), { symbol: 'SQNR', group: gN }),
    it('enob', 'ENOB', o.enob, 'bit', `${o.enob.toFixed(2)} bits`, { symbol: 'ENOB', group: gN, note: '(SNR − 1.76)/6.02' }),
  );
  const dv = ditherVar(s.dither, s.sigmaD);
  const ripple = meanRipple(s.dither, s.sigmaD);
  const indep = s.dither === 'tpdf' ? 'mean and power' : s.dither === 'rpdf' ? 'mean only' : s.dither === 'gauss' && s.sigmaD >= 0.5 ? 'nearly (mean and power)' : 'no';
  rest.push(
    it('ditherRms', 'Dither rms', Math.sqrt(dv) * o.q, 'V', s.dither === 'none' ? 'none' : `${si(Math.sqrt(dv) * o.q, 'V', 4)} (${Math.sqrt(dv).toFixed(4)} LSB)`, { symbol: 'σ_d', group: gD }),
    it('ditherPenalty', 'SNR cost of dither', o.sqnr - o.snr, 'dB', fmtDb(o.sqnr - o.snr), { group: gD, note: s.dither === 'tpdf' ? '4.77 dB with no clipping' : s.dither === 'rpdf' ? '3.01 dB with no clipping' : '' }),
    it('ripple', 'Mean-error ripple', ripple, 'LSB', ripple < 1e-9 ? 'below 10⁻⁹ LSB' : `${ripple.toPrecision(3)} LSB`, { group: gD, note: 'peak of E[ε|x], first harmonic' }),
    it('independent', 'Error independent of x', indep, '', indep, { group: gD }),
  );
  const report: CalcReport = { calc: ID, ok: true, solveFor: s.solveFor, results: [...primary, ...rest], graphs: [], tables: [], warnings, notes };
  report.summary = `${s.n}-bit, LSB ${lsbStr} · ${TYPE_NAME[s.type]} at ${s.level.toFixed(1).replace('-', '−')} dBFS · SNR ${fmtDb(o.snr)}${s.dither !== 'none' ? ` with ${s.dither.toUpperCase()} dither` : ''}`;
  notes.push(
    'Granular noise is q²/12 and white only for a busy signal that spans many LSB; for small or periodic signals the error is distortion unless dither is added.',
    'Non-subtractive dither is assumed (added before the quantizer and left in the output); dither can push peaks into clipping, which is not modelled.',
  );
  report.details = { ...o, nExact, target: solving ? target : null };
  report.graphs = graphs(s, o.snr, solving ? target : null);
  return report;
}

function graphs(s: QnState, snrNow: number, target: number | null): GraphSpec[] {
  const base = inputsOf(s);
  const lClip = quantize(base).lClip;
  const l0 = Math.min(s.level - 20, -60);
  const l1 = Math.max(s.level + 10, 15);
  const ls = Array.from({ length: 241 }, (_, i) => l0 + ((l1 - l0) * i) / 240);
  const pts = ls.map((l) => quantize({ ...base, level: l }));
  const series: GraphSpec['series'] = [{ label: s.dither === 'none' ? 'SQNR' : 'SNR with dither', x: ls, y: pts.map((p) => p.snr), axis: 'db', width: 2.4 }];
  if (s.dither !== 'none') series.push({ label: 'SQNR, no dither', x: ls, y: pts.map((p) => p.sqnr), axis: 'db', color: '#c47b17', width: 1.6 });
  series.push({ label: 'Granular only (6.02N + 1.76 + L)', x: ls, y: pts.map((p) => p.sqnrGran), axis: 'db', color: '#9a8f7a', width: 1.2, dash: [5, 3] });
  const yMax = Math.ceil((Math.max(...pts.map((p) => p.sqnrGran)) + 10) / 10) * 10;
  const yMin = Math.max(Math.floor((Math.min(...pts.map((p) => p.snr)) - 10) / 10) * 10, yMax - 200);
  const g1: GraphSpec = {
    id: 'snr-vs-level',
    title: 'SNR vs input level',
    subtitle: `${s.n} bits, ${TYPE_NAME[s.type]}: 1 dB per dB until the peaks clip`,
    x: { label: 'Input level (rms re full-scale sine)', unit: 'dBFS' },
    y: [{ id: 'db', label: 'SNR', unit: 'dB', min: yMin, max: yMax }],
    series,
    hlines: target != null ? [{ value: target, label: `target ${target.toFixed(1)} dB`, axis: 'db', color: '#8b1e1e', dash: [4, 3] }] : [],
    vlines: [{ value: s.level, label: `L = ${s.level.toFixed(1)} dBFS` }, ...(lClip != null ? [{ value: lClip, label: 'clip', color: '#8b1e1e', dash: [2, 3] }] : [])],
    markers: [{ x: s.level, y: snrNow, axis: 'db', label: `${snrNow.toFixed(1)} dB` }],
  };

  // one period of the signal, quantized (mid-tread, clipped to the code range) with the chosen dither
  const q = s.vfs / 2 ** s.n;
  const v = s.vfs / 2;
  const m = 400;
  const rms = Math.sqrt(((v * v) / 2) * 10 ** (s.level / 10));
  const cf = crestFactor(s.type, s.cf) ?? 1;
  const a = rms * cf;
  let seed = 12345;
  const rnd = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 2 ** 32);
  const gauss = () => Math.sqrt(-2 * Math.log(rnd() + 1e-12)) * Math.cos(2 * Math.PI * rnd());
  const ts = Array.from({ length: m }, (_, i) => i / m);
  const deg = ts.map((t) => 360 * t);
  const xs = ts.map((t) =>
    s.type === 'sine' || s.type === 'custom' ? a * Math.sin(2 * Math.PI * t) : s.type === 'triangle' ? a * (1 - 4 * Math.abs(((t + 0.25) % 1) - 0.5)) : s.type === 'square' ? (t < 0.5 ? a : -a) : rms * gauss(),
  );
  const dith = () => (s.dither === 'rpdf' ? rnd() - 0.5 : s.dither === 'tpdf' ? rnd() - rnd() : s.dither === 'gauss' ? s.sigmaD * gauss() : 0);
  const kMax = 2 ** (s.n - 1) - 1;
  const ys = xs.map((x) => q * Math.min(kMax, Math.max(-kMax - 1, Math.round(x / q + dith()))));
  const err = ys.map((y, i) => (y - xs[i]) / q);
  const g2: GraphSpec = {
    id: 'waveform',
    title: 'Quantized signal and its error',
    subtitle: `one period, ${s.n} bits${s.dither !== 'none' ? `, ${s.dither.toUpperCase()} dither` : ''}; error on the right axis in LSB`,
    x: { label: 'Phase (one period)', unit: '°' },
    y: [
      { id: 'v', label: 'Signal', unit: 'V' },
      { id: 'e', label: 'Error', unit: 'LSB', side: 'right' },
    ],
    series: [
      { label: 'Input', x: deg, y: xs, axis: 'v', color: '#9a8f7a', width: 1.2, dash: [4, 3] },
      { label: 'Quantized', x: deg, y: ys, axis: 'v', color: '#1f4e5f', width: 1.8 },
      { label: 'Error (LSB)', x: deg, y: err, axis: 'e', color: '#c47b17', width: 1.1 },
    ],
    legend: 'below',
  };

  // conditional error moments vs input over ±2 LSB: the dither linearises the quantizer
  const xl = Array.from({ length: 321 }, (_, i) => -2 + (4 * i) / 320);
  const none = errorMoments(xl, 'none', 0);
  const series3: GraphSpec['series'] = [{ label: 'Mean error, no dither', x: xl, y: none.mean, axis: 'l', color: '#9a8f7a', width: 1.2, dash: [5, 3] }];
  if (s.dither !== 'none') {
    const d = errorMoments(xl, s.dither, s.sigmaD);
    series3.push({ label: `Mean error, ${s.dither.toUpperCase()}`, x: xl, y: d.mean, axis: 'l', color: '#1f4e5f', width: 2.2 }, { label: `rms error, ${s.dither.toUpperCase()}`, x: xl, y: d.rms, axis: 'l', color: '#c47b17', width: 1.6 });
  } else series3.push({ label: 'rms error, no dither', x: xl, y: none.rms, axis: 'l', color: '#c47b17', width: 1.6 });
  const g3: GraphSpec = {
    id: 'dither',
    title: 'Error vs input (dither)',
    subtitle: 'mean error E[ε|x] and rms error at each input: flat lines = signal-independent error',
    x: { label: 'Input x', unit: 'LSB' },
    y: [{ id: 'l', label: 'Error', unit: 'LSB', min: -0.6, max: s.dither === 'none' ? 0.6 : 1.2 }],
    series: series3,
    hlines: [{ value: 1 / Math.sqrt(12), label: 'q/√12', axis: 'l', color: '#4f8a8b', dash: [2, 3] }],
    legend: 'below',
  };
  return [g1, g2, g3];
}

export const def: CalcDef<QnState> = {
  id: ID,
  version: '0.1.0',
  method:
    'Uniform mid-tread quantizer: LSB q = V_FS/2^N, granular noise q²/12 white over DC…f_s/2 (Bennett 1948; ADI MT-001); SQNR = 6.02N + 1.76 dB + L with L the rms level re a full-scale sine, crest factor sets the clipping point (Jayant & Noll ch. 4); clipping distortion integrated from the sine, triangle, square and Gaussian amplitude distributions; non-subtractive RPDF/TPDF/Gaussian dither adds its variance and its effect on the conditional error moments is computed exactly from the output-level probabilities (Lipshitz, Wannamaker & Vanderkooy 1992; Gray & Stockham 1993). Bits solve closed-form, level solve by bracketed Brent root.',
  fields,
  defaults,
  solve: {
    default: 'snr',
    analysis: 'snr',
    options: [
      { key: 'snr', label: 'SNR (analysis)' },
      { key: 'n', label: 'Bits for a target SNR' },
      { key: 'level', label: 'Input level for a target SNR' },
    ],
  },
  compute,
  examples: [
    { id: 'adc12', label: '12-bit, 3.3 V, full-scale sine: 74.0 dB (MT-001)', state: defaults() },
    { id: 'audio-tpdf', label: '16-bit audio, −20 dBFS sine with TPDF dither', state: { solveFor: 'snr', n: 16, vfs: 2, fs: 48e3, fsUnit: 'kHz', type: 'sine', level: -20, dither: 'tpdf' } },
    { id: 'ofdm-loading', label: 'OFDM (Gaussian) into 10 bits at −10 dBFS: best loading', state: { solveFor: 'snr', n: 10, vfs: 1, fs: 245.76e6, fsUnit: 'MHz', type: 'gauss', level: -10, dither: 'none' } },
    { id: 'bits-for-80', label: 'Bits for 80 dB with a −6 dBFS sine', state: { solveFor: 'n', snr: 80, n: 14, vfs: 2, fs: 1e6, fsUnit: 'MHz', type: 'sine', level: -6, dither: 'none' } },
    { id: 'level-for-60', label: 'Lowest level for 60 dB, 12 bits, TPDF', state: { solveFor: 'level', snr: 60, n: 12, vfs: 3.3, fs: 100e3, fsUnit: 'kHz', type: 'sine', level: -6, dither: 'tpdf' } },
    { id: 'tiny-signal', label: 'Tiny signal: 2 LSB sine without dither (distortion)', state: { solveFor: 'snr', n: 16, vfs: 2, fs: 48e3, fsUnit: 'kHz', type: 'sine', level: -84.3, dither: 'none' } },
  ],
};
