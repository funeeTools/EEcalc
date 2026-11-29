/** Sampling / Nyquist — calculator definition (inputs, solve-for, report). DOM-free. */

import type { CalcDef, CalcReport, ErrorDetailItem, GraphSpec, ResultItem, TableSpec } from '@/core/calc/types';
import { InputError, failReport } from '@/core/calc/types';
import type { FieldSpec } from '@/core/form/form';
import { si } from '@/core/units';
import { U_FREQ } from '@/core/unitsets';
import { alias, bandpassCheck, bandpassZone, bandpassZones, nMaxOf, butterAtten, butterOrder, butterRatio, eps2, fsCentred } from './model';

export const ID = 'signal/sampling-nyquist';

export type Mode = 'baseband' | 'bandpass';
export type Unknown = 'ast' | 'n' | 'fs' | 'fmax' | 'zone' | 'fsBp';

export interface SnState {
  mode: Mode;
  solveFor: Unknown;
  fs: number;
  fsUnit: string;
  fmax: number;
  fmaxUnit: string;
  n: number;
  ap: number;
  ast: number;
  fin: number;
  finUnit: string;
  fl: number;
  flUnit: string;
  fh: number;
  fhUnit: string;
  fsBp: number;
  fsBpUnit: string;
  zone: number;
  finBp: number;
  finBpUnit: string;
}

const U_F: Record<string, number> = { ...U_FREQ, THz: 1e12, mHz: 1e-3 };

/** A 12-bit ADC at 1 MSPS digitising a 100 kHz band behind a 4th-order Butterworth; a 70 MHz IF for undersampling. */
export const defaults = (): SnState => ({
  mode: 'baseband',
  solveFor: 'ast',
  fs: 1e6,
  fsUnit: 'MHz',
  fmax: 100e3,
  fmaxUnit: 'kHz',
  n: 4,
  ap: 3,
  ast: 76.3,
  fin: 930e3,
  finUnit: 'kHz',
  fl: 60e6,
  flUnit: 'MHz',
  fh: 80e6,
  fhUnit: 'MHz',
  fsBp: 56e6,
  fsBpUnit: 'MHz',
  zone: 3,
  finBp: 72e6,
  finBpUnit: 'MHz',
});

const base = (s: any) => s.mode !== 'bandpass';
const bp = (s: any) => s.mode === 'bandpass';

const fields: FieldSpec[] = [
  {
    kind: 'select', key: 'mode', label: 'Signal', options: [{ value: 'baseband', label: 'Baseband (DC to f_max)' }, { value: 'bandpass', label: 'Bandpass (undersampling)' }],
    // a different question: start from the analysis of the values entered for that mode (§5a)
    apply: (v, _s, root) => (root.solveFor = v === 'bandpass' ? 'zone' : 'ast'),
    help: 'Baseband: the signal runs from DC to f_max and is sampled above 2·f_max. Bandpass: a band f_L…f_H far from DC is sampled below 2·f_H, using aliasing on purpose.',
  },
  {
    kind: 'section',
    title: 'Sampling',
    visible: base,
    fields: [
      { kind: 'number', key: 'fs', symbol: 'f_s', label: 'Sample rate', units: U_F, unitKey: 'fsUnit', min: 1e-3, max: 1e15, solvable: true, limitNote: 'A sample rate must be more than 0.', help: 'Samples per second. When solved: the lowest rate at which the anti-alias filter reaches the stopband attenuation at f_s − f_max.' },
      { kind: 'number', key: 'fmax', symbol: 'f_max', label: 'Signal bandwidth', units: U_F, unitKey: 'fmaxUnit', min: 1e-3, max: 1e15, solvable: true, limitNote: 'The signal bandwidth must be more than 0.', help: 'Highest frequency of interest (the band runs from DC to f_max). The Nyquist rate is 2·f_max. When solved: the widest band this sample rate and filter allow.' },
    ],
  },
  {
    kind: 'section',
    title: 'Anti-alias filter (Butterworth)',
    visible: base,
    fields: [
      { kind: 'number', key: 'n', symbol: 'n', label: 'Filter order', integer: true, min: 1, max: 100, solvable: true, help: 'Number of poles. Each adds 20 dB/decade (6 dB/octave) of roll-off. When solved: the smallest whole order that meets the stopband attenuation.' },
      { kind: 'number', key: 'ap', symbol: 'A_p', label: 'Loss at f_max', suffix: 'dB', min: 0.001, max: 20, limitNote: 'A Butterworth filter always loses some signal at the band edge; 3 dB is the usual −3 dB corner.', help: 'How much the filter may attenuate the band edge f_max. 3 dB puts the −3 dB corner at f_max; 0.1 dB keeps the band flat but needs more order.' },
      { kind: 'number', key: 'ast', symbol: 'A_s', label: 'Atten. at f_s − f_max', suffix: 'dB', min: 0.001, max: 1e5, solvable: true, help: 'Attenuation at f_s − f_max, the lowest frequency that folds back onto the band. For an N-bit ADC use its dynamic range, 6.02·N + 1.76 dB (74 dB for 12 bits). When analysing: what the filter achieves.' },
    ],
  },
  { kind: 'section', title: 'Tone', visible: base, fields: [{ kind: 'number', key: 'fin', symbol: 'f_in', label: 'Input frequency', units: U_F, unitKey: 'finUnit', min: 0, max: 1e15, help: 'Any tone, in or out of band: shows where it lands after sampling and how much the filter attenuates it.' }] },
  {
    kind: 'section',
    title: 'Band',
    visible: bp,
    fields: [
      { kind: 'number', key: 'fl', symbol: 'f_L', label: 'Lower band edge', units: U_F, unitKey: 'flUnit', min: 1e-3, max: 1e15, limitNote: 'The lower edge must be above 0; a band that starts at DC is a baseband signal.', help: 'Lowest frequency of the band to keep (include the filter transition you need).' },
      { kind: 'number', key: 'fh', symbol: 'f_H', label: 'Upper band edge', units: U_F, unitKey: 'fhUnit', min: 1e-3, max: 1e15, help: 'Highest frequency of the band to keep.' },
    ],
  },
  {
    kind: 'section',
    title: 'Undersampling',
    visible: bp,
    fields: [
      { kind: 'number', key: 'fsBp', symbol: 'f_s', label: 'Sample rate', units: U_F, unitKey: 'fsBpUnit', min: 1e-3, max: 1e15, solvable: true, limitNote: 'A sample rate must be more than 0.', help: 'When solved: the rate that puts the band centre at f_s/4 in the chosen zone, with equal guard bands on both sides.' },
      // max covers any analysed zone (f_L / (f_s/2) with the field limits), so a mode switch never trips the range guard
      { kind: 'number', key: 'zone', symbol: 'n', label: 'Nyquist zone', integer: true, min: 1, max: 1e19, solvable: true, help: 'Zone n spans (n − 1)·f_s/2 to n·f_s/2. Even zones fold with the spectrum reversed. When analysing: the zone the band falls in at this sample rate.' },
      { kind: 'number', key: 'finBp', symbol: 'f_in', label: 'Input frequency', units: U_F, unitKey: 'finBpUnit', min: 0, max: 1e15, help: 'Any tone: shows where it lands after sampling.' },
    ],
  },
];

const fmtDb = (v: number) => `${v.toFixed(2)} dB`;
const BW_EQ = { eq: 'A(f) = 10 log₁₀[1 + (10^(A_p/10) − 1)(f / f_max)^(2n)]' };

function fail(s: SnState, msg: string, detail: ErrorDetailItem[]): CalcReport {
  return failReport(ID, msg, detail, { solveFor: s.solveFor });
}

export function compute(st: SnState): CalcReport {
  const s: SnState = { ...st };
  const LABEL: Record<string, string> = { fs: 'Sample rate', fmax: 'Signal bandwidth', n: 'Filter order', ap: 'Loss at f_max', ast: 'Attenuation at f_s − f_max', fin: 'Input frequency', fl: 'Lower band edge', fh: 'Upper band edge', fsBp: 'Sample rate', zone: 'Nyquist zone', finBp: 'Input frequency' };
  for (const k of Object.keys(LABEL) as (keyof SnState)[]) {
    if (typeof s[k] !== 'number' || !Number.isFinite(s[k] as number)) throw new InputError(`${LABEL[k]} is not a number.`, [`${LABEL[k]} needs a finite number, such as 1M, 100k or 4.`, 'Engineering suffixes are accepted: 1k, 2.2M, 10n.']);
  }
  if (s.mode === 'bandpass') {
    if (s.solveFor !== 'zone' && s.solveFor !== 'fsBp') s.solveFor = 'zone';
    return computeBandpass(s);
  }
  if (s.solveFor === 'zone' || s.solveFor === 'fsBp') s.solveFor = 'ast';
  return computeBaseband(s);
}

function computeBaseband(s: SnState): CalcReport {
  const pos = (k: 'fs' | 'fmax', why: string) => {
    if (s.solveFor !== k && !(s[k] > 0)) throw new InputError(`${k === 'fs' ? 'Sample rate' : 'Signal bandwidth'} must be more than 0.`, [why, 'To fix it, enter a positive value in that box.']);
  };
  pos('fs', 'The sample rate is the number of samples per second; it must be more than 0.');
  pos('fmax', 'The signal bandwidth is the highest frequency to keep; it must be more than 0.');
  if (!(s.ap > 0)) throw new InputError('Loss at f_max must be more than 0.', ['A Butterworth filter always attenuates the band edge a little; enter how much it may (3 dB is the usual corner).', 'To fix it, enter a positive value in that box.']);
  if (s.solveFor !== 'n' && !(s.n >= 1)) throw new InputError('Filter order must be at least 1.', ['The order is the number of poles of the filter.', 'To fix it, enter a whole number at least that large.']);
  if (s.fin < 0) throw new InputError('Input frequency cannot be negative.', ['Enter the tone frequency as a positive number.', 'To fix it, enter 0 or a positive value.']);
  const solving = s.solveFor !== 'ast';
  if (solving && !(s.ast > s.ap))
    return fail(s, `The attenuation at f_s − f_max (${+s.ast.toPrecision(4)} dB) must be more than the loss at f_max (${+s.ap.toPrecision(4)} dB).`, [
      'A low-pass filter attenuates more and more above its band edge. The attenuation where aliases start (f_s − f_max) is therefore always larger than the loss allowed at the band edge f_max:',
      BW_EQ,
      'To fix it, enter the dynamic range you need at f_s − f_max (for an N-bit ADC, 6.02·N + 1.76 dB), which is larger than the passband loss.',
    ]);

  const warnings: string[] = [];
  const notes: string[] = [];
  let nExact: number | null = null;
  if (s.solveFor === 'fs' || s.solveFor === 'fmax') {
    const ratio = butterRatio(s.ast, s.ap, s.n);
    if (s.solveFor === 'fs') s.fs = s.fmax * (1 + ratio);
    else s.fmax = s.fs / (1 + ratio);
    const bad = s.solveFor === 'fs' ? !(s.fs <= 1e15) : !(s.fmax >= 1e-3);
    if (bad)
      return fail(s, s.solveFor === 'fs' ? 'The sample rate would have to be above 1000 THz, more than this calculator accepts.' : 'The signal bandwidth would have to be below 1 mHz, less than this calculator accepts.', [
        `An order-${s.n} Butterworth needs f_s − f_max to be ${ratio < 1e6 ? `${ratio.toPrecision(4)} times` : 'far more than a million times'} f_max to fall from ${+s.ap.toPrecision(3)} dB to ${+s.ast.toPrecision(4)} dB:`,
        BW_EQ,
        'To fix it, raise the filter order or lower the attenuation needed.',
      ]);
  }
  const fstop = s.fs - s.fmax;
  if (fstop <= s.fmax * (1 + 1e-12)) {
    return fail(s, `The sample rate (${si(s.fs, 'Hz', 4)}) is not more than twice the signal bandwidth (${si(2 * s.fmax, 'Hz', 4)}).`, [
      'Sampling at f_s folds every frequency above f_s/2 back into 0…f_s/2. A tone at f_s − f_max lands exactly on the band edge f_max, and anything between f_s/2 and f_max lands inside the band.',
      `Here f_s − f_max = ${si(fstop, 'Hz', 4)} is not above the band edge, so the aliases that must be removed sit inside the band itself, where no filter can remove them without removing the signal too.`,
      `To fix it, sample faster than the Nyquist rate 2·f_max = ${si(2 * s.fmax, 'Hz', 4)} (in practice 2.5× or more, to leave room for the filter), or narrow the band.`,
    ]);
  }
  if (s.solveFor === 'n') {
    nExact = butterOrder(s.ast, s.ap, s.fmax, fstop);
    const n = Math.max(1, Math.ceil(nExact - 1e-9));
    if (n > 100)
      return fail(s, `The filter would need order ${Math.ceil(nExact)}, more than this calculator accepts (100).`, [
        `Each order of a Butterworth filter adds 6 dB per octave. Between f_max (${si(s.fmax, 'Hz', 3)}) and f_s − f_max (${si(fstop, 'Hz', 3)}) there are only ${Math.log2(fstop / s.fmax).toFixed(3)} octaves to fall ${(s.ast - s.ap).toFixed(1)} dB.`,
        BW_EQ,
        'To fix it, sample faster (the usual answer: oversample and filter digitally), accept less attenuation, or use an elliptic filter, which is much steeper for its order.',
      ]);
    s.n = n;
  }
  const astHit = butterAtten(fstop, s.fmax, s.ap, s.n);
  if (s.solveFor === 'ast') s.ast = astHit;
  nExact ??= butterOrder(Math.max(s.ast, s.ap + 1e-9), s.ap, s.fmax, fstop);
  const fc = s.fmax * eps2(s.ap) ** (-1 / (2 * s.n));
  const tone = alias(s.fin, s.fs);
  const toneAtt = s.fin > 0 ? butterAtten(s.fin, s.fmax, s.ap, s.n) : 0;
  const nyq = 2 * s.fmax;
  const osr = s.fs / nyq;
  const bits = ((s.solveFor === 'ast' ? astHit : s.ast) - 1.76) / 6.02;

  if (osr < 1.25) warnings.push(`The sample rate is only ${osr.toFixed(2)}× the Nyquist rate: the filter has ${Math.log2(fstop / s.fmax).toFixed(2)} octaves to roll off. Oversample (2.5× or more) and filter the rest digitally.`);
  if (astHit > 300) warnings.push(`${astHit.toFixed(0)} dB is far beyond anything measurable (about 150 dB at best): the filter is much steeper than the converter needs.`);
  if (s.n > 10) warnings.push(`A ${s.n}th-order analog filter is hard to build and tune. Sample faster, or use an elliptic or Chebyshev response (steeper for the same order).`);
  if (s.fin > s.fmax && tone.fa <= s.fmax) warnings.push(`The tone at ${si(s.fin, 'Hz', 4)} aliases to ${si(tone.fa, 'Hz', 4)}, inside the band, attenuated ${fmtDb(toneAtt)} by the filter.`);
  notes.push('The filter is an ideal Butterworth with its passband edge at f_max; real filters have component tolerances, and the ADC’s own input bandwidth adds roll-off.');
  notes.push('Aliases above f_s + f_max are attenuated more, so f_s − f_max is the frequency that sets the filter.');

  const item = (key: string, label: string, value: number | string | boolean | null, unit: string, display: string, extra: Partial<ResultItem> = {}): ResultItem => ({ key, label, value, unit, display, ...extra });
  const cards: Record<string, ResultItem> = {
    ast: item('ast', s.solveFor === 'ast' ? 'Attenuation at f_s − f_max' : 'Attenuation achieved', astHit, 'dB', fmtDb(astHit), { symbol: 'A_s', note: `at ${si(fstop, 'Hz', 4)}` }),
    n: item('n', 'Filter order', s.n, '', `${s.n}`, { symbol: 'n', note: `exact ${nExact.toFixed(2)}` }),
    fs: item('fs', 'Minimum sample rate', s.fs, 'Hz', si(s.fs, 'Hz', 4), { symbol: 'f_s', note: `${osr.toFixed(2)}× the Nyquist rate` }),
    fmax: item('fmax', 'Maximum bandwidth', s.fmax, 'Hz', si(s.fmax, 'Hz', 4), { symbol: 'f_max' }),
    nyq: item('nyq', 'Nyquist rate', nyq, 'Hz', si(nyq, 'Hz', 4), { symbol: '2f_max' }),
    osr: item('osr', 'Oversampling ratio', osr, '', `${osr.toPrecision(4)} ×`, { symbol: 'f_s/2f_max' }),
    fa: item('fa', 'Alias of f_in', tone.fa, 'Hz', si(tone.fa, 'Hz', 4), { symbol: 'f_a', note: `zone ${tone.zone}${tone.inverted ? ', inverted' : ''}`, tone: s.fin > s.fmax && tone.fa <= s.fmax ? 'warn' : '' }),
  };
  // Harness round-trip flags from a solved-n state (e.g. the audio example) are expected: n is rounded up, so the
  // attenuation analysed from it is above the typed target, and f_s / f_max solved for that target differ slightly.
  // Bandpass: from an ALIASING analysis the zone is that of f_L, so the centred rate for it is a different f_s.
  const PRIMARY: Record<string, string[]> = { ast: ['ast', 'nyq', 'osr', 'fa'], n: ['n', 'ast', 'nyq', 'fa'], fs: ['fs', 'nyq', 'ast', 'fa'], fmax: ['fmax', 'nyq', 'osr', 'fa'] };
  const prim = PRIMARY[s.solveFor];
  const results: ResultItem[] = prim.map((k) => ({ ...cards[k], primary: true, solved: k === s.solveFor }));
  for (const k of ['nyq', 'osr', 'ast'] as const) if (!prim.includes(k)) results.push({ ...cards[k], group: 'Sampling' });
  const ga = 'Anti-alias filter';
  results.push(
    item('fstop', 'First alias at', fstop, 'Hz', si(fstop, 'Hz', 4), { symbol: 'f_s − f_max', group: ga }),
    item('fc', '−3 dB corner', fc, 'Hz', si(fc, 'Hz', 4), { symbol: 'f_c', group: ga }),
    item('nExact', 'Exact order', nExact, '', nExact.toFixed(3), { group: ga, note: s.solveFor === 'ast' ? `for ${fmtDb(astHit)}` : `for ${fmtDb(s.ast)}` }),
    item('bits', 'Dynamic range in bits', bits, 'bit', `${bits.toFixed(1)} bits`, { group: ga, note: '(A_s − 1.76)/6.02' }),
    item('zoneIn', 'Nyquist zone of f_in', tone.zone, '', `${tone.zone}${tone.inverted ? ' (inverted)' : ''}`, { group: 'Tone' }),
    item('toneAtt', 'Filter attenuation at f_in', toneAtt, 'dB', fmtDb(toneAtt), { group: 'Tone' }),
  );
  const report: CalcReport = { calc: ID, ok: true, solveFor: s.solveFor, results, graphs: basebandGraphs(s, fstop, astHit, tone.fa), tables: [], warnings, notes };
  report.summary = `f_s ${si(s.fs, 'Hz', 4)} for a ${si(s.fmax, 'Hz', 4)} band (${osr.toFixed(2)}× Nyquist) · order-${s.n} Butterworth: ${fmtDb(astHit)} at ${si(fstop, 'Hz', 4)}`;
  report.details = { fstop, astHit, nExact, fc, fa: tone.fa, zoneIn: tone.zone, inverted: tone.inverted, toneAtt };
  return report;
}

function computeBandpass(s: SnState): CalcReport {
  if (!(s.fl > 0)) throw new InputError('Lower band edge must be more than 0.', ['A band that starts at DC is a baseband signal: choose Baseband in Signal.', 'To fix it, enter a positive value in that box.']);
  if (!(s.fh > s.fl))
    throw new InputError(`The upper band edge (${si(s.fh, 'Hz', 4)}) must be above the lower band edge (${si(s.fl, 'Hz', 4)}).`, ['The band runs from the lower edge f_L up to the upper edge f_H. Swap the two values, or widen the band.', 'An upper edge equal to the lower one would be a band of zero width, which carries no signal.']);
  if (s.solveFor === 'zone' && !(s.fsBp > 0)) throw new InputError('Sample rate must be more than 0.', ['The sample rate is the number of samples per second.', 'To fix it, enter a positive value in that box.']);
  if (s.solveFor === 'fsBp' && !(s.zone >= 1)) throw new InputError('Nyquist zone must be at least 1.', ['Zone 1 runs from DC to f_s/2, zone 2 from f_s/2 to f_s, and so on.', 'To fix it, enter a whole number at least that large.']);
  if (s.finBp < 0) throw new InputError('Input frequency cannot be negative.', ['Enter the tone frequency as a positive number.', 'To fix it, enter 0 or a positive value.']);
  const b = s.fh - s.fl;
  const nMax = nMaxOf(s.fl, s.fh);
  const zones = bandpassZones(s.fl, s.fh);
  const warnings: string[] = [];
  const notes: string[] = [];
  const RANGE_EQ = { eq: '2 f_H / n ≤ f_s ≤ 2 f_L / (n − 1)' };
  if (s.solveFor === 'fsBp') {
    if (s.zone > nMax)
      return fail(s, `Zone ${s.zone} is too high for this band: a ${si(b, 'Hz', 4)} wide band up to ${si(s.fh, 'Hz', 4)} fits only in ${nMax === 1 ? 'zone 1' : `zones 1 to ${nMax}`}.`, [
        'A Nyquist zone is f_s/2 wide, and the whole band must fit inside one zone, so f_s/2 must be at least the bandwidth. Higher zones need lower sample rates, and the band then no longer fits between two zone edges:',
        RANGE_EQ,
        `With f_H / B = ${(s.fh / b).toFixed(3)} the highest usable zone is ${nMax}, at f_s = ${si(bandpassZone(s.fl, s.fh, nMax).fsMin, 'Hz', 4)} or a little more.`,
        nMax === 1 ? 'This band is too wide to undersample: its upper edge is less than twice its width. To fix it, choose zone 1 (sample above 2·f_H) or narrow the band.' : `To fix it, choose zone ${nMax} or lower, or narrow the band.`,
      ]);
    s.fsBp = fsCentred(s.fl, s.fh, s.zone);
  }
  const chk = bandpassCheck(s.fl, s.fh, s.fsBp);
  if (s.solveFor === 'zone') s.zone = chk.zone;
  const z = chk.zone <= nMax ? bandpassZone(s.fl, s.fh, chk.zone) : undefined;
  const lo = alias(s.fl, s.fsBp);
  const hi = alias(s.fh, s.fsBp);
  const tone = alias(s.finBp, s.fsBp);
  const status = chk.valid ? undefined : { text: 'ALIASING', tone: 'fail' as const };
  if (!chk.valid) {
    const k = chk.zone;
    warnings.push(`The band crosses ${k}·f_s/2 = ${si((k * s.fsBp) / 2, 'Hz', 4)}: its two parts fold on top of each other. ${nMax >= 1 ? `Valid rates nearby: ${bandpassZones(s.fl, s.fh, Math.max(1, Math.min(k, nMax) - 3), Math.min(k, nMax)).reverse().map((q) => `${si(q.fsMin, 'Hz', 4)}–${Number.isFinite(q.fsMax) ? si(q.fsMax, 'Hz', 4) : '∞'}`).join(', ')}.` : ''}`);
  } else {
    const g = Math.min(chk.guardLo, chk.guardHi);
    if (g < 0.1 * b) warnings.push(`A guard band is only ${si(g, 'Hz', 3)} (${((g / b) * 100).toFixed(1)} % of the bandwidth): the band-pass filter needs that room to roll off, and clock drift moves the band edges. Pick a rate nearer the middle of the zone’s range.`);
    if (z && Number.isFinite(z.fsMax) && (z.fsMax - z.fsMin) / z.fsMin < 0.02) warnings.push(`The valid range in zone ${z.n} is only ${(((z.fsMax - z.fsMin) / z.fsMin) * 100).toFixed(2)} % wide, so the clock must be very accurate. A lower zone gives more room.`);
  }
  if (chk.zone > 1) notes.push('Undersampling does not relax the clock: jitter noise is set by the analog input frequency, not by the alias. Check the ADC’s analog input bandwidth too.');
  notes.push('Assumes a band-pass filter in front of the ADC removes everything outside the zone; the guard bands are the room it has to roll off.');

  const item = (key: string, label: string, value: number | string | boolean | null, unit: string, display: string, extra: Partial<ResultItem> = {}): ResultItem => ({ key, label, value, unit, display, ...extra });
  const results: ResultItem[] = [];
  const fsMinAll = bandpassZone(s.fl, s.fh, nMax).fsMin;
  if (s.solveFor === 'fsBp') results.push(item('fsBp', 'Sample rate', s.fsBp, 'Hz', si(s.fsBp, 'Hz', 5), { symbol: 'f_s', solved: true, primary: true, note: `band centre at f_s/4 in zone ${s.zone}` }));
  results.push(item('zone', 'Nyquist zone', chk.zone, '', `${chk.zone}${chk.valid ? (chk.zone % 2 === 0 ? ' (inverted)' : '') : ' — band split'}`, { symbol: 'n', primary: true, solved: s.solveFor === 'zone', tone: chk.valid ? '' : 'fail' }));
  results.push(
    item('aliasBand', 'Band after sampling', `${si(Math.min(lo.fa, hi.fa), 'Hz', 4)} – ${si(Math.max(lo.fa, hi.fa), 'Hz', 4)}`, 'Hz', chk.valid ? `${si(Math.min(lo.fa, hi.fa), 'Hz', 4)} – ${si(Math.max(lo.fa, hi.fa), 'Hz', 4)}` : 'overlapping', { primary: true, note: chk.valid ? (chk.zone % 2 === 0 ? 'spectrum reversed' : 'not reversed') : 'aliases fold onto the band' }),
    item('fsMinAll', 'Lowest valid rate', fsMinAll, 'Hz', si(fsMinAll, 'Hz', 4), { symbol: 'f_s,min', primary: s.solveFor !== 'fsBp', note: `zone ${nMax}: 2·f_H/${nMax}` }),
  );
  const gz = 'Zone and guard bands';
  results.push(
    item('bw', 'Bandwidth', b, 'Hz', si(b, 'Hz', 4), { symbol: 'B', group: gz }),
    item('nMax', 'Highest usable zone', nMax, '', `${nMax}`, { symbol: 'n_max', group: gz, note: '⌊f_H / B⌋' }),
    item('rangeLo', 'This zone: lowest f_s', z ? z.fsMin : null, 'Hz', z ? si(z.fsMin, 'Hz', 5) : '— (no valid rate)', { group: gz }),
    item('rangeHi', 'This zone: highest f_s', z && Number.isFinite(z.fsMax) ? z.fsMax : null, 'Hz', z ? (Number.isFinite(z.fsMax) ? si(z.fsMax, 'Hz', 5) : '∞') : '—', { group: gz }),
    item('guardLo', 'Lower guard band', chk.guardLo, 'Hz', si(chk.guardLo, 'Hz', 4), { group: gz, note: 'f_L − (n − 1)·f_s/2' }),
    item('guardHi', 'Upper guard band', chk.guardHi, 'Hz', si(chk.guardHi, 'Hz', 4), { group: gz, note: 'n·f_s/2 − f_H', tone: chk.valid ? '' : 'fail' }),
    item('fa', 'Alias of f_in', tone.fa, 'Hz', si(tone.fa, 'Hz', 4), { symbol: 'f_a', group: 'Tone', note: `zone ${tone.zone}${tone.inverted ? ', inverted' : ''}` }),
  );
  const table: TableSpec = {
    id: 'zones',
    title: 'Valid sample rates, zone by zone',
    columns: [
      { key: 'n', label: 'Zone n' },
      { key: 'fsMin', label: 'Lowest f_s', unit: 'Hz' },
      { key: 'fsMax', label: 'Highest f_s', unit: 'Hz' },
      { key: 'centre', label: 'Centred f_s', unit: 'Hz' },
      { key: 'inv', label: 'Spectrum' },
    ],
    rows: zones.slice().reverse().map((q) => ({ n: q.n, fsMin: q.fsMin, fsMax: Number.isFinite(q.fsMax) ? q.fsMax : null, centre: fsCentred(s.fl, s.fh, q.n), inv: q.inverted ? 'reversed' : 'normal' })),
    note: 'Ranges from Vaughan, Scott & White (1991); the centred rate puts the band centre at f_s/4 with equal guard bands. Yellow: the range is under 2 % wide, so the clock must be very accurate.',
  };
  table.display = table.rows.map((r) => ({ n: String(r.n), fsMin: si(r.fsMin as number, 'Hz', 5), fsMax: r.fsMax == null ? '∞' : si(r.fsMax as number, 'Hz', 5), centre: si(r.centre as number, 'Hz', 5), inv: String(r.inv) }));
  table.rowTones = table.rows.map((r) => (r.fsMax != null && ((r.fsMax as number) - (r.fsMin as number)) / (r.fsMin as number) < 0.02 ? 'warn' : 'pass'));
  if (nMax > 60) table.note += ` Showing the 60 highest of ${nMax} zones.`;
  const report: CalcReport = { calc: ID, ok: true, solveFor: s.solveFor, status, results, graphs: bandpassGraphs(s, nMax, chk.zone), tables: [table], warnings, notes };
  report.summary = `${si(s.fl, 'Hz', 4)}–${si(s.fh, 'Hz', 4)} at f_s ${si(s.fsBp, 'Hz', 4)}: zone ${chk.zone}, ${chk.valid ? 'no overlap' : 'band split — aliasing'} · lowest valid f_s ${si(fsMinAll, 'Hz', 4)}`;
  report.details = { b, nMax, zone: chk.zone, valid: chk.valid, guardLo: chk.guardLo, guardHi: chk.guardHi, faL: lo.fa, faH: hi.fa, fa: tone.fa };
  return report;
}

/** Folding (alias) curve: the exact piecewise-linear triangle wave between x0 and x1 */
function foldCurve(fs: number, x0: number, x1: number): { x: number[]; y: number[] } {
  const half = fs / 2;
  x1 = Math.min(x1, x0 + 400 * half); // at most 400 folds on one graph
  const x = [x0];
  for (let k = Math.ceil(x0 / half + 1e-12); k * half < x1; k++) x.push(k * half);
  x.push(x1);
  return { x, y: x.map((f) => alias(f, fs).fa) };
}

function foldRange(fs: number, f: number): [number, number] {
  return f <= 4 * fs ? [0, Math.max(2 * fs, 1.15 * f)] : [f - 1.5 * fs, f + 1.5 * fs];
}

function basebandGraphs(s: SnState, fstop: number, astHit: number, fa: number): GraphSpec[] {
  const fMaxPlot = Math.max(2.2 * s.fs, s.fin <= 3 * s.fs ? 1.1 * s.fin : 0);
  const xs = Array.from({ length: 301 }, (_, i) => (fMaxPlot * i) / 300);
  const yMin = -Math.ceil((Math.max(s.ast, astHit) + 30) / 10) * 10;
  const att = (f: number) => Math.max(-butterAtten(f, s.fmax, s.ap, s.n), yMin);
  const g1: GraphSpec = {
    id: 'aa-filter',
    title: 'Anti-alias filter vs the first alias',
    subtitle: `order-${s.n} Butterworth, ${s.ap} dB at f_max`,
    x: { label: 'Frequency', unit: 'Hz' },
    y: [{ id: 'db', label: 'Response', unit: 'dB', min: yMin, max: 5 }],
    series: [{ label: 'Filter', x: xs, y: xs.map(att), axis: 'db', width: 2.2 }],
    hlines: [{ value: -s.ast, label: `−A_s ${s.ast.toFixed(1)} dB`, axis: 'db', color: '#8b1e1e', dash: [4, 3] }],
    vlines: [
      { value: s.fmax, label: 'f_max', color: '#2f7d4f', dash: [2, 3] },
      { value: s.fs / 2, label: 'f_s/2', color: '#9a8f7a', dash: [2, 3] },
      { value: fstop, label: 'f_s − f_max', color: '#8b1e1e', dash: [2, 3] },
      { value: s.fs, label: 'f_s', color: '#9a8f7a', dash: [2, 3] },
    ],
    markers: [{ x: fstop, y: -astHit, axis: 'db', label: `${astHit.toFixed(1)} dB` }, ...(s.fin > 0 && s.fin <= fMaxPlot ? [{ x: s.fin, y: att(s.fin), axis: 'db', label: 'f_in', color: '#c47b17' }] : [])],
  };
  const [x0, x1] = foldRange(s.fs, s.fin);
  const c = foldCurve(s.fs, x0, x1);
  const g2: GraphSpec = {
    id: 'folding',
    title: 'Folding: where each input frequency lands',
    subtitle: `f_s = ${si(s.fs, 'Hz', 4)}; the band 0…f_max is shaded by the f_max line`,
    x: { label: 'Input frequency', unit: 'Hz' },
    y: [{ id: 'fa', label: 'Alias frequency', unit: 'Hz', min: 0, max: s.fs / 2 }],
    series: [{ label: 'Alias', x: c.x, y: c.y, axis: 'fa', width: 2 }],
    hlines: [{ value: Math.min(s.fmax, s.fs / 2), label: 'f_max', axis: 'fa', color: '#2f7d4f', dash: [4, 3] }],
    markers: [{ x: s.fin, y: fa, axis: 'fa', label: `f_in → ${si(fa, 'Hz', 3)}` }],
  };
  return [g1, g2];
}

function bandpassGraphs(s: SnState, nMax: number, zone: number): GraphSpec[] {
  const b = s.fh - s.fl;
  const xh = s.fh / b;
  // Vaughan et al. Fig. 2: allowed (white) wedges between f_s/B = 2(f_H/B)/n and 2(f_H/B − 1)/(n − 1)
  const nLo = Math.max(1, Math.min(zone, nMax) - 3);
  const nHi = Math.max(nLo + 4, Math.min(zone, nMax) + 2);
  const xa = Math.max(1, Math.floor(xh) - 3);
  const xb = Math.max(xa + 4, Math.ceil(xh) + 2);
  const xs = Array.from({ length: 81 }, (_, i) => xa + ((xb - xa) * i) / 80);
  const series: GraphSpec['series'] = [];
  for (let n = nLo; n <= nHi; n++) {
    series.push({ label: `zone ${n}: 2(f_H/B)/n`, x: xs, y: xs.map((x) => (2 * x) / n), axis: 'r', width: 1.4, color: '#1f4e5f', noReadout: n !== zone });
    if (n > 1) series.push({ label: `zone ${n}: 2(f_H/B − 1)/(n − 1)`, x: xs, y: xs.map((x) => (2 * (x - 1)) / (n - 1)), axis: 'r', width: 1.4, color: '#c47b17', dash: [5, 3], noReadout: n !== zone });
  }
  const yOp = s.fsBp / b;
  const g1: GraphSpec = {
    id: 'wedges',
    title: 'Allowed sample rates (wedge chart)',
    subtitle: 'valid where f_s/B lies between a zone’s solid lower line and dashed upper line',
    x: { label: 'f_H / B', unit: '' },
    y: [{ id: 'r', label: 'f_s / B', unit: '', min: 0, max: Math.max(2 * xb / Math.max(nLo, 1) * 0.6, yOp * 1.4) }],
    series,
    markers: [{ x: xh, y: yOp, axis: 'r', label: `f_s/B = ${yOp.toPrecision(3)}` }],
    legend: 'below',
  };
  const [x0, x1] = (() => {
    const lo = Math.max(0, Math.min(s.fl, s.finBp) - s.fsBp);
    const hi = Math.max(s.fh, s.finBp) + s.fsBp;
    return hi - lo > 12 * s.fsBp ? [Math.max(0, s.fl - 1.5 * s.fsBp), Math.min(s.fh, s.fl + 6 * s.fsBp) + 1.5 * s.fsBp] : [lo, hi];
  })();
  const c = foldCurve(s.fsBp, x0, x1);
  const ma = alias(s.fl, s.fsBp).fa;
  const mb = alias(s.fh, s.fsBp).fa;
  const g2: GraphSpec = {
    id: 'folding',
    title: 'Folding: where the band lands',
    subtitle: `f_s = ${si(s.fsBp, 'Hz', 4)}`,
    x: { label: 'Input frequency', unit: 'Hz' },
    y: [{ id: 'fa', label: 'Alias frequency', unit: 'Hz', min: 0, max: s.fsBp / 2 }],
    series: [{ label: 'Alias', x: c.x, y: c.y, axis: 'fa', width: 2 }],
    vlines: [
      { value: s.fl, label: 'f_L', color: '#2f7d4f', dash: [3, 3] },
      { value: s.fh, label: 'f_H', color: '#2f7d4f', dash: [3, 3] },
    ],
    markers: [
      { x: s.fl, y: ma, axis: 'fa', color: '#2f7d4f' },
      { x: s.fh, y: mb, axis: 'fa', color: '#2f7d4f' },
      ...(s.finBp >= x0 && s.finBp <= x1 ? [{ x: s.finBp, y: alias(s.finBp, s.fsBp).fa, axis: 'fa', label: 'f_in', color: '#c47b17' }] : []),
    ],
  };
  return [g2, g1];
}

export const def: CalcDef<SnState> = {
  id: ID,
  version: '0.1.0',
  method:
    'Aliasing f_a = |f − f_s·round(f/f_s)| with Nyquist zones and spectral inversion (Oppenheim & Schafer §4.2; ADI MT-002); anti-alias requirement A_s at f_s − f_max met by a Butterworth of order n = log[(10^(A_s/10) − 1)/(10^(A_p/10) − 1)]/(2 log((f_s − f_max)/f_max)); bandpass sampling ranges 2f_H/n ≤ f_s ≤ 2f_L/(n − 1) (Vaughan, Scott & White, IEEE Trans. SP 1991) and the centred rate 4f_c/(2n − 1) (Lyons). Closed-form inverses for the solves.',
  fields,
  defaults,
  solve: {
    default: 'ast',
    analysis: (s) => (s.mode === 'bandpass' ? 'zone' : 'ast'),
    options: [
      { key: 'ast', label: 'Attenuation at f_s − f_max (analysis)' },
      { key: 'n', label: 'Filter order needed' },
      { key: 'fs', label: 'Minimum sample rate' },
      { key: 'fmax', label: 'Maximum signal bandwidth' },
      { key: 'zone', label: 'Nyquist zone of the band (bandpass analysis)' },
      { key: 'fsBp', label: 'Centred sample rate for a zone (bandpass)' },
    ],
  },
  compute,
  examples: [
    { id: 'adc-12bit', label: '12-bit ADC, 1 MSPS, 100 kHz band, 4th-order filter', state: defaults() },
    { id: 'audio-48k', label: 'Audio at 48 kHz: order for 96 dB at 28 kHz', state: { ...defaults(), solveFor: 'n', fs: 48e3, fsUnit: 'kHz', fmax: 20e3, fmaxUnit: 'kHz', ap: 0.1, ast: 96, fin: 30e3, finUnit: 'kHz' } },
    { id: 'min-fs', label: 'Lowest sample rate for 74 dB with a 6th-order filter', state: { ...defaults(), solveFor: 'fs', n: 6, ast: 74, ap: 3 } },
    { id: 'if-70', label: '70 MHz IF, 20 MHz wide, sampled at 56 MSPS (zone 3)', state: { ...defaults(), mode: 'bandpass', solveFor: 'zone' } },
    { id: 'gps-l1', label: 'GPS L1 (2 MHz band) undersampled in zone 400', state: { ...defaults(), mode: 'bandpass', solveFor: 'fsBp', fl: 1574.42e6, flUnit: 'MHz', fh: 1576.42e6, fhUnit: 'MHz', zone: 400, finBp: 1575.42e6, finBpUnit: 'MHz' } },
  ],
};
