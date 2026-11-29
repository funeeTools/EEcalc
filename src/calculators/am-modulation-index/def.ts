/** AM modulation index — calculator definition (DOM-free). */

import { type CalcDef, type CalcReport, type GraphSpec, type ResultItem, type TableSpec, InputError, errorReport, failReport } from '@/core/calc/types';
import type { FieldSpec } from '@/core/form/form';
import { si } from '@/core/units';
import { U_FREQ, U_OHM } from '@/core/unitsets';
import { TAU, clippedEnvelope, envelopePower, foldedEnvelope, mFromAmp, mFromEnv, mFromPower, powers, thd } from './model';

export const ID = 'signal/am-modulation-index';

// nV, pV and nW, pW so solved values near the lower limits still read 1–9999 (harness 'unreadable')
export const U_V: Record<string, number> = { V: 1, mV: 1e-3, 'µV': 1e-6, nV: 1e-9, pV: 1e-12, kV: 1e3, MV: 1e6 };
export const U_W: Record<string, number> = { W: 1, kW: 1e3, mW: 1e-3, 'µW': 1e-6, nW: 1e-9, pW: 1e-12, MW: 1e6, GW: 1e9 };

export type Given = 'amp' | 'env' | 'power';
export type AmKey = 'm' | 'ac' | 'am' | 'vmax' | 'vmin' | 'pc' | 'pt';

export interface AmState {
  solveFor: AmKey;
  given: Given;
  ac: number;
  acUnit: string;
  am: number;
  amUnit: string;
  vmax: number;
  vmaxUnit: string;
  vmin: number;
  vminUnit: string;
  pc: number;
  pcUnit: string;
  pt: number;
  ptUnit: string;
  /** Modulation index in percent */
  m: number;
  fc: number;
  fcUnit: string;
  fm: number;
  fmUnit: string;
  r: number;
  rUnit: string;
  /** Channel width, optional (null = no channel check) */
  bch: number | null;
  bchUnit: string;
}

export const defaults = (): AmState => ({
  solveFor: 'm',
  given: 'env',
  ac: 100,
  acUnit: 'V',
  am: 80,
  amUnit: 'V',
  vmax: 180,
  vmaxUnit: 'V',
  vmin: 20,
  vminUnit: 'V',
  pc: 100,
  pcUnit: 'W',
  pt: 132,
  ptUnit: 'W',
  m: 80,
  fc: 1e6,
  fcUnit: 'kHz',
  fm: 5e3,
  fmUnit: 'kHz',
  r: 50,
  rUnit: 'Ω',
  bch: 10e3,
  bchUnit: 'kHz',
});

const FORM_KEYS: Record<Given, AmKey[]> = { amp: ['ac', 'am'], env: ['vmax', 'vmin'], power: ['pc', 'pt'] };
const NAME: Record<string, string> = { m: 'Modulation index', ac: 'Carrier amplitude', am: 'Message amplitude', vmax: 'Envelope maximum', vmin: 'Envelope minimum', pc: 'Carrier power', pt: 'Total power', fc: 'Carrier frequency', fm: 'Message frequency', r: 'Load resistance', bch: 'Channel width' };
const M_MAX = 1000; // %

const vis = (g: Given) => (_s: unknown, r: any) => r.given === g;

const fields: FieldSpec[] = [
  {
    kind: 'section',
    title: 'Modulation',
    note: 'Amplitudes are peak values.',
    fields: [
      {
        kind: 'select',
        key: 'given',
        label: 'Given as',
        options: [
          { value: 'env', label: 'Envelope V_max, V_min (scope)' },
          { value: 'amp', label: 'Carrier and message amplitude' },
          { value: 'power', label: 'Carrier and total power' },
        ],
        // a target from another form means nothing here: go back to analysis (§5a)
        apply: (_v: string, s: any) => (s.solveFor = 'm'),
        help: 'Envelope: read the largest and smallest peaks of the modulated envelope on an oscilloscope (the ratio works for peak-to-peak too). Amplitudes: the carrier peak A_c and the message peak A_m it is modulated by. Powers: the unmodulated carrier power and the total power with modulation, e.g. from a power meter.',
      },
      { kind: 'number', key: 'vmax', symbol: 'V_max', label: 'Envelope maximum', units: U_V, unitKey: 'vmaxUnit', solvable: true, min: 1e-9, max: 1e7, visible: vis('env'), help: 'Largest peak of the envelope, A_c (1 + m).', limitNote: 'The envelope maximum is a peak voltage, so it must be more than 0.' },
      { kind: 'number', key: 'vmin', symbol: 'V_min', label: 'Envelope minimum', units: U_V, unitKey: 'vminUnit', solvable: true, min: 0, max: 1e7, visible: vis('env'), help: 'Smallest peak of the envelope, A_c (1 − m). 0 means 100 % modulation; an overmodulated envelope also reads 0, so this method stops at 100 %.', limitNote: 'The envelope minimum is a peak voltage: it cannot be negative.' },
      { kind: 'number', key: 'ac', symbol: 'A_c', label: 'Carrier amplitude', units: U_V, unitKey: 'acUnit', solvable: true, min: 1e-9, max: 1e7, visible: vis('amp'), help: 'Peak voltage of the unmodulated carrier.', limitNote: 'Without a carrier there is no AM signal to modulate.' },
      { kind: 'number', key: 'am', symbol: 'A_m', label: 'Message amplitude', units: U_V, unitKey: 'amUnit', solvable: true, min: 0, max: 1e8, visible: vis('amp'), help: 'Peak of the modulating tone, scaled to the same units as the carrier: the envelope swings by ±A_m.', limitNote: 'An amplitude is a magnitude: it cannot be negative.' },
      { kind: 'number', key: 'pc', symbol: 'P_c', label: 'Carrier power', units: U_W, unitKey: 'pcUnit', solvable: true, min: 1e-12, max: 1e9, visible: vis('power'), help: 'Power of the unmodulated carrier (mean over a carrier cycle).', limitNote: 'Without carrier power there is no AM signal.' },
      { kind: 'number', key: 'pt', symbol: 'P_t', label: 'Total power', units: U_W, unitKey: 'ptUnit', solvable: true, min: 1e-12, max: 1e11, visible: vis('power'), help: 'Mean power with the tone modulation on: carrier plus both sidebands, P_c (1 + m²/2).', limitNote: 'Power must be more than 0.' },
      { kind: 'number', key: 'm', symbol: 'm', label: 'Modulation index', suffix: '%', solvable: true, min: 0, max: M_MAX, help: 'Depth of modulation, m = A_m / A_c. Above 100 % the transmitter is overmodulated: the carrier is cut off for part of every message cycle.', limitNote: 'The modulation index is a ratio of magnitudes: 0 % (no modulation) to this page’s limit of 1000 %.' },
    ],
  },
  {
    kind: 'section',
    title: 'Signal',
    fields: [
      { kind: 'number', key: 'fc', symbol: 'f_c', label: 'Carrier frequency', units: U_FREQ, unitKey: 'fcUnit', min: 1, max: 1e12, help: 'Frequency of the carrier; the sidebands sit at f_c ± f_m.', limitNote: 'A carrier needs a frequency above 0.' },
      { kind: 'number', key: 'fm', symbol: 'f_m', label: 'Message frequency', units: U_FREQ, unitKey: 'fmUnit', min: 1e-3, max: 1e11, help: 'Frequency of the modulating tone (the highest audio frequency for a bandwidth estimate).', limitNote: 'A modulating tone needs a frequency above 0.' },
      { kind: 'number', key: 'r', symbol: 'R', label: 'Load resistance', units: U_OHM, unitKey: 'rUnit', min: 1e-3, max: 1e9, help: 'Resistance the signal drives (50 Ω for a transmitter into its antenna or a dummy load). Links the voltages to the powers.', limitNote: 'A load of 0 Ω is a short circuit: no voltage, so no power.' },
      { kind: 'number', key: 'bch', symbol: 'B_ch', label: 'Channel width', units: U_FREQ, unitKey: 'bchUnit', min: 1, max: 1e11, optional: true, zeroHint: 'no check', help: 'Optional: the allotted channel (9 kHz or 10 kHz for MW broadcast, 8.33 or 25 kHz for VHF airband). Leave blank to skip the check.', limitNote: 'A channel needs a width above 0.' },
    ],
  },
];

/** Index in percent with enough digits that a value just above (or below) 100 % never prints as 100. */
const mPct = (x: number) => {
  let p = 4;
  while (p < 12 && x !== 100 && +x.toPrecision(p) === 100) p++;
  return `${+x.toPrecision(p)}`;
};
const fV = (v: number) => si(v, 'V', 4);
const fW = (v: number) => si(v, 'W', 4);
const fHz = (v: number) => si(v, 'Hz', 5);
const pct = (x: number, d = 3) => `${+(x * 100).toPrecision(d)} %`;
const dB = (x: number) => (x > 0 ? `${(10 * Math.log10(x)).toFixed(2)} dB`.replace('-', '−') : '−∞ dB');

/** Highest envelope harmonic whose sideband is above −60 dBc. */
const lastLine = (c: number[]) => {
  for (let k = c.length - 1; k > 0; k--) if (Math.abs(c[k]) / 2 / c[0] > 1e-3) return k;
  return 0;
};

export function compute(st: AmState): CalcReport {
  try {
    return run(st);
  } catch (err) {
    return errorReport(ID, err);
  }
}

function run(st: AmState): CalcReport {
  const s: AmState = { ...st };
  if (!['amp', 'env', 'power'].includes(s.given)) throw new InputError(`Unknown input form "${String(s.given)}".`, ['Choose the envelope, the amplitudes or the powers.']);
  if (!['m', ...FORM_KEYS[s.given]].includes(s.solveFor)) s.solveFor = 'm';
  for (const k of ['ac', 'am', 'vmax', 'vmin', 'pc', 'pt', 'm', 'fc', 'fm', 'r'] as const) {
    if (typeof s[k] !== 'number' || !Number.isFinite(s[k])) throw new InputError(`${NAME[k]} is not a number.`, [`${NAME[k]} needs a finite number.`]);
  }
  const used = (k: AmKey) => k !== s.solveFor && (k === 'm' || FORM_KEYS[s.given].includes(k));
  for (const k of ['ac', 'vmax', 'pc', 'pt'] as const) if (used(k) && !(s[k] > 0)) throw new InputError(`${NAME[k]} must be more than 0.`, [`Enter a positive ${NAME[k].toLowerCase()}.`]);
  for (const k of ['am', 'vmin', 'm'] as const) if (used(k) && s[k] < 0) throw new InputError(`${NAME[k]} cannot be negative.`, [`${NAME[k]} is a magnitude: enter 0 or more.`]);
  if (!(s.fc > 0) || !(s.fm > 0)) throw new InputError(`${s.fc > 0 ? 'Message' : 'Carrier'} frequency must be more than 0.`, ['Enter the carrier and the tone frequency.']);
  if (!(s.r > 0)) throw new InputError('Load resistance must be more than 0.', ['Enter the load the signal drives, such as 50 Ω.']);
  if (s.bch != null && !(s.bch > 0)) throw new InputError('Channel width must be more than 0.', ['Enter the channel width, or leave it blank to skip the check.']);

  const fail = (msg: string, detail: (string | { eq: string })[]) => failReport(ID, msg, detail, { solveFor: s.solveFor });
  let m = s.m / 100;
  // ── solve the unknown of the chosen form
  if (s.given === 'env') {
    if (s.solveFor === 'm') {
      if (s.vmin > s.vmax)
        return fail(`The envelope minimum (${fV(s.vmin)}) is above the envelope maximum (${fV(s.vmax)}).`, ['The envelope of an AM signal swings between A_c (1 + m) at its peaks and A_c (1 − m) at its troughs, so the maximum is always the larger of the two.', { eq: 'm = (V_max − V_min) / (V_max + V_min)' }, 'Swap the two readings, or check that both are read from the same trace.']);
      m = mFromEnv(s.vmax, s.vmin);
    } else if (s.solveFor === 'vmin') {
      if (m > 1)
        return fail(`Above 100 % modulation (${mPct(s.m)} %) the envelope minimum is cut off at 0 V, so it cannot be found from the index.`, ['An overmodulated transmitter cannot make a negative amplitude: the envelope sits at 0 V for part of every message cycle, and the scope shows the same 0 V for every index above 100 %.', 'Use the amplitudes or the powers to work with an index above 100 %, or enter an index of 100 % or less.']);
      s.vmin = (s.vmax * (1 - m)) / (1 + m);
    } else {
      if (m >= 1)
        return fail(`At ${mPct(s.m)} % modulation the envelope minimum is 0 V for any maximum, so the maximum cannot be found from the minimum.`, ['The trough of the envelope, A_c (1 − m), reaches 0 V at 100 % modulation whatever the carrier amplitude.', { eq: 'V_max = V_min × (1 + m) / (1 − m)' }, 'Enter an index below 100 %, or solve for the envelope minimum from the maximum instead.']);
      if (s.vmin === 0) return fail('With an envelope minimum of 0 V below 100 % modulation the carrier amplitude would be 0.', ['The trough is A_c (1 − m): below 100 % it is only 0 V when there is no carrier.', 'Enter the measured minimum, or solve for the minimum from the maximum.']);
      s.vmax = (s.vmin * (1 + m)) / (1 - m);
    }
  } else if (s.given === 'amp') {
    if (s.solveFor === 'm') m = mFromAmp(s.ac, s.am);
    else if (s.solveFor === 'am') s.am = m * s.ac;
    else {
      if (m === 0) return fail('With a modulation index of 0 the carrier amplitude cannot be found from the message amplitude.', ['The index is the message amplitude divided by the carrier amplitude, so an index of 0 fits any carrier.', { eq: 'A_c = A_m / m' }, 'Enter the modulation index, or solve for the message amplitude instead.']);
      s.ac = s.am / m;
      if (s.ac < 1e-9 || s.ac > 1e7) return fail(`A message amplitude of ${fV(s.am)} at ${mPct(s.m)} % would need a carrier amplitude of ${fV(s.ac)}, outside what this calculator accepts (1 nV to 10 MV).`, ['The carrier amplitude is the message amplitude divided by the index.', 'Check the message amplitude and the index and their units.']);
    }
  } else {
    if (s.solveFor === 'm') {
      if (s.pt < s.pc)
        return fail(`The total power (${fW(s.pt)}) is less than the carrier power (${fW(s.pc)}).`, ['AM adds two sidebands to the carrier and leaves the carrier itself unchanged, so the total power can only grow with modulation:', { eq: 'P_t = P_c × (1 + m² / 2)' }, 'Check the two readings: the total power is measured with the modulation on, the carrier power with it off. A total power below the carrier power points to a transmitter whose carrier drops when modulated (downward modulation), which this model does not describe.']);
      m = mFromPower(s.pc, s.pt);
      if (m * 100 > M_MAX) return fail(`The total power (${fW(s.pt)}) is far more than the carrier power (${fW(s.pc)}): it would need a modulation index above 1000 %.`, ['The two sidebands carry m²/4 of the carrier power each, so even 100 % modulation adds only half the carrier power.', { eq: 'm = √(2 × (P_t / P_c − 1))' }, 'Check the units of the two powers.']);
    } else if (s.solveFor === 'pt') s.pt = powers(s.pc, m).pt;
    else s.pc = s.pt / (1 + (m * m) / 2);
  }
  s.m = m * 100;

  // ── derive the full set of waveform values
  let ac: number;
  if (s.given === 'env') ac = (s.vmax + s.vmin) / 2;
  else if (s.given === 'amp') ac = s.ac;
  else ac = Math.sqrt(2 * s.r * s.pc);
  const pc = s.given === 'power' ? s.pc : (ac * ac) / (2 * s.r);
  const P = powers(pc, m);
  const am = m * ac;
  const vmax = ac * (1 + m);
  const vmin = Math.max(0, ac * (1 - m));
  const over = m > 1;
  const bw = 2 * s.fm;
  const solved = s.solveFor;

  const warnings: string[] = [];
  const notes: string[] = [];
  const results: ResultItem[] = [];
  const item = (key: string, label: string, value: number | null, unit: string, display: string, extra: Partial<ResultItem> = {}): ResultItem => ({ key, label, value, unit, display, ...extra });
  const UNIT: Record<string, [string, (v: number) => string]> = { ac: ['V', fV], am: ['V', fV], vmax: ['V', fV], vmin: ['V', fV], pc: ['W', fW], pt: ['W', fW] };
  const SYM: Record<string, string> = { ac: 'A_c', am: 'A_m', vmax: 'V_max', vmin: 'V_min', pc: 'P_c', pt: 'P_t' };
  if (solved !== 'm') results.push(item(solved, NAME[solved], s[solved] as number, UNIT[solved][0], UNIT[solved][1](s[solved] as number), { symbol: SYM[solved], primary: true, solved: true }));
  results.push(item('m', NAME.m, s.m, '%', `${mPct(s.m)} %`, { symbol: 'm', primary: true, solved: solved === 'm', tone: over ? 'fail' : m > 0.95 ? 'warn' : '', note: over ? 'overmodulated' : m === 1 ? 'full modulation' : `m = ${+m.toPrecision(4)}` }));
  // above 100 % the formula values describe an ideal multiplier; a cut-off transmitter's own values are in "Overmodulated"
  const pClipEarly = over ? envelopePower(ac, s.r, clippedEnvelope(m, 40)) : P.pt;
  if (solved === 'pt' && over) results[0].note = `ideal multiplier; cut-off transmitter ${fW(pClipEarly)}`;
  if (solved !== 'pt') results.push(item('ptot', 'Total power', P.pt, 'W', fW(P.pt), { symbol: 'P_t', primary: true, note: over ? `ideal multiplier; cut-off transmitter ${fW(pClipEarly)}` : `P_c (1 + m²/2) into ${si(s.r, 'Ω', 3)}` }));
  results.push(
    item('eta', 'Sideband efficiency', P.eta * 100, '%', pct(P.eta), { symbol: 'η', primary: true, note: over ? 'ideal multiplier (three lines)' : 'share of the power in the sidebands' }),
    item('bw', 'Bandwidth', bw, 'Hz', fHz(bw), { symbol: 'B', primary: true, note: over ? '2 f_m, ideal multiplier; splatter is wider' : '2 f_m' }),
    item('pcar', 'Carrier power', pc, 'W', fW(pc), { symbol: 'P_c', group: 'Power' }),
    item('psb', 'Power in each sideband', P.psb, 'W', fW(P.psb), { symbol: 'P_SB', group: 'Power', note: 'm² P_c / 4' }),
    item('psbTot', 'Both sidebands', 2 * P.psb, 'W', fW(2 * P.psb), { symbol: '2 P_SB', group: 'Power' }),
    item('sbc', 'Sideband to carrier', m > 0 ? 20 * Math.log10(m / 2) : null, 'dB', m > 0 ? `${(20 * Math.log10(m / 2)).toFixed(2)} dBc`.replace('-', '−') : '−∞ dBc', { symbol: 'SB/C', group: 'Power', note: 'each sideband, 20 log(m/2)' }),
    item('pep', 'Peak envelope power', P.pep, 'W', fW(P.pep), { symbol: 'PEP', group: 'Power', note: 'P_c (1 + m)², the crest the amplifier must handle' }),
    item('iratio', 'Antenna current ratio', Math.sqrt(P.pt / pc), '', `${Math.sqrt(P.pt / pc).toFixed(4)}`, { symbol: 'I_t/I_c', group: 'Power', note: '√(1 + m²/2), modulated / unmodulated rms current' }),
    item('acOut', 'Carrier amplitude', ac, 'V', fV(ac), { symbol: 'A_c', group: 'Waveform', note: `${fV(ac / Math.SQRT2)} rms` }),
    item('amOut', 'Message amplitude', am, 'V', fV(am), { symbol: 'A_m', group: 'Waveform' }),
    item('vmaxOut', 'Envelope maximum', vmax, 'V', fV(vmax), { symbol: 'V_max', group: 'Waveform', note: `${fV(2 * vmax)} peak-to-peak` }),
    item('vminOut', 'Envelope minimum', vmin, 'V', fV(vmin), { symbol: 'V_min', group: 'Waveform', note: over ? 'cut off at 0 for part of each cycle' : `${fV(2 * vmin)} peak-to-peak` }),
    item('usb', 'Upper sideband', s.fc + s.fm, 'Hz', fHz(s.fc + s.fm), { symbol: 'f_c + f_m', group: 'Spectrum' }),
    item('lsb', 'Lower sideband', s.fc - s.fm, 'Hz', fHz(s.fc - s.fm), { symbol: 'f_c − f_m', group: 'Spectrum', tone: s.fm >= s.fc ? 'fail' : '' }),
  );
  // the result keyed by the solved state path is the solved item; drop the duplicate in the groups
  for (const [k, dup] of [['ac', 'acOut'], ['am', 'amOut'], ['vmax', 'vmaxOut'], ['vmin', 'vminOut'], ['pc', 'pcar']] as const) if (solved === k) results.splice(results.findIndex((r) => r.key === dup), 1);

  // ── overmodulation: a transmitter that cuts off (clipped envelope) and an ideal multiplier (folded envelope)
  const cClip = clippedEnvelope(m, 40);
  let inChannel: number | null = null;
  if (over) {
    const cFold = foldedEnvelope(m);
    const pClip = envelopePower(ac, s.r, cClip);
    const pSplat = ((ac * ac) / (2 * s.r)) * cClip.slice(2).reduce((a, c) => a + (c * c) / 2, 0);
    results.push(
      item('thdClip', 'Envelope distortion, cut-off', thd(cClip) * 100, '%', pct(thd(cClip)), { symbol: 'THD', group: 'Overmodulated', tone: 'fail', note: 'transmitter output clipped at zero' }),
      item('thdFold', 'Envelope distortion, multiplier', thd(cFold) * 100, '%', pct(thd(cFold)), { symbol: 'THD', group: 'Overmodulated', tone: 'fail', note: 'envelope detector on |1 + m cos ω_m t|' }),
      item('pClip', 'Total power, cut-off', pClip, 'W', fW(pClip), { symbol: 'P_t,clip', group: 'Overmodulated', note: 'from the clipped spectrum' }),
      item('splat', 'Splatter power', pSplat, 'W', fW(pSplat), { symbol: 'P_splat', group: 'Overmodulated', note: `${dB(pSplat / pClip)} of the total, at f_c ± 2f_m, ± 3f_m …` }),
      item('h2', 'Second splatter pair', cClip[2] > 0 ? 20 * Math.log10(cClip[2] / 2 / cClip[0]) : null, 'dB', cClip[2] > 0 ? `${(20 * Math.log10(cClip[2] / 2 / cClip[0])).toFixed(1)} dBc`.replace('-', '−') : '−∞ dBc', { symbol: 'f_c ± 2f_m', group: 'Overmodulated' }),
    );
    warnings.push(`Overmodulated (${mPct(s.m)} %): a transmitter cuts its carrier off for ${pct(1 - Math.acos(-1 / m) / Math.PI)} of every message cycle, the received audio has ${pct(thd(cClip))} distortion and splatter sidebands spread to f_c ± 2f_m, ± 3f_m … beyond the 2f_m bandwidth. Reduce the audio drive (a modulation limiter) to keep m at 100 % or below.`);
  } else if (m > 0.95) notes.push('Close to 100 %: speech and music peaks above the tone level will overmodulate; broadcasters limit positive peaks to about 125 % and negative peaks to 100 %.');
  if (s.bch != null) {
    const lines = [{ k: 0, p: cClip[0] ** 2 }, ...cClip.slice(1).map((c, i) => ({ k: i + 1, p: (c * c) / 2 }))];
    const tot = lines.reduce((a, l) => a + l.p, 0);
    const kMax = Math.floor(s.bch / 2 / s.fm + 1e-9);
    const inside = lines.filter((l) => l.k <= kMax).reduce((a, l) => a + l.p, 0);
    inChannel = inside / tot;
    const fits = bw <= s.bch * (1 + 1e-12);
    results.push(item('chFit', 'Occupied vs channel', bw / s.bch, '', `${fHz(bw)} in ${fHz(s.bch)}`, { symbol: '2f_m / B_ch', group: 'Channel', tone: fits ? (over ? 'warn' : 'pass') : 'fail', note: fits ? 'sidebands inside the channel' : 'sidebands outside the channel' }));
    results.push(item('chPower', 'Power inside the channel', inChannel * 100, '%', `${+(inChannel * 100).toPrecision(5)} %`, { symbol: 'P_in/P_t', group: 'Channel', tone: inChannel >= 0.99 ? 'pass' : 'fail' }));
    if (!fits) warnings.push(`The sidebands at f_c ± ${fHz(s.fm)} fall outside the ${fHz(s.bch)} channel: only ${pct(inChannel, 4)} of the power stays inside. Low-pass the audio below ${fHz(s.bch / 2)}.`);
    else if (over) warnings.push(`Splatter from overmodulation leaves ${pct(1 - inChannel, 3)} of the power outside the ${fHz(s.bch)} channel.`);
  }
  if (s.fm >= s.fc) warnings.push(`The message frequency (${fHz(s.fm)}) is not below the carrier (${fHz(s.fc)}): the lower sideband folds through 0 Hz and an envelope detector cannot recover the tone. Use a carrier far above the message (f_c ≫ f_m).`);
  else if (s.fc < 10 * s.fm) notes.push('The carrier is less than ten times the message frequency: an envelope detector needs f_c ≫ f_m to smooth the carrier ripple without following the tone too slowly.');
  if (s.given === 'env') notes.push('Envelope method: m = (V_max − V_min)/(V_max + V_min); it cannot show more than 100 %, because an overmodulated envelope also reads 0 V at its trough.');
  notes.push('Single-tone modulation. For speech or music, m is the peak modulation and the average sideband power is much lower than the tone values.');

  const tables: TableSpec[] = [compareTable(pc, m, s.fm), spectrumTable(s, ac, cClip)];
  const report: CalcReport = { calc: ID, ok: true, solveFor: solved, results, graphs: graphs(s, ac, m, cClip), tables, warnings, notes };
  report.status = over ? { text: 'OVERMODULATED', tone: 'fail' } : s.bch != null ? (inChannel! >= 0.99 ? { text: 'IN CHANNEL', tone: 'pass' } : { text: 'OUT OF CHANNEL', tone: 'fail' }) : undefined;
  report.summary = `m = ${mPct(s.m)} % · f_c = ${fHz(s.fc)}, f_m = ${fHz(s.fm)} · P_t = ${fW(P.pt)} into ${si(s.r, 'Ω', 3)}`;
  report.details = { m, ac, am, vmax, vmin, ...P, bw, envelope: cClip.slice(0, 8), inChannel };
  return report;
}

function compareTable(pc: number, m: number, fm: number): TableSpec {
  const psb = (m * m * pc) / 4;
  const amPt = pc + 2 * psb;
  const rows = [
    { mode: 'AM (DSB with carrier)', bw: 2 * fm, pt: amPt, pep: pc * (1 + m) ** 2, eff: amPt > 0 ? (2 * psb) / amPt : 0 },
    { mode: 'DSB-SC', bw: 2 * fm, pt: 2 * psb, pep: m * m * pc, eff: 1 },
    { mode: 'SSB (one sideband)', bw: fm, pt: psb, pep: psb, eff: 1 },
  ];
  return {
    id: 'compare',
    title: 'AM, DSB-SC and SSB with the same sidebands',
    columns: [
      { key: 'mode', label: 'Modulation', align: 'left' },
      { key: 'bw', label: 'Bandwidth', unit: 'Hz' },
      { key: 'pt', label: 'Total power', unit: 'W' },
      { key: 'pep', label: 'PEP', unit: 'W' },
      { key: 'eff', label: 'Power in sidebands' },
      { key: 'save', label: 'Saving vs AM' },
    ],
    rows: rows.map((r) => ({ mode: r.mode, bw: r.bw, pt: r.pt, pep: r.pep, eff: r.eff, save: amPt > 0 ? 1 - r.pt / amPt : 0 })),
    display: rows.map((r) => ({ mode: r.mode, bw: fHz(r.bw), pt: fW(r.pt), pep: fW(r.pep), eff: pct(r.eff), save: amPt > 0 ? pct(1 - r.pt / amPt) : '0 %' })),
    note: 'Same sideband amplitudes (m A_c / 2) as the AM signal; SSB keeps the upper or the lower one. Suppressing the carrier needs a coherent (synchronous) detector instead of an envelope detector.',
  };
}

function spectrumTable(s: AmState, ac: number, c: number[]): TableSpec {
  const rows: Record<string, number | string>[] = [];
  const disp: Record<string, string>[] = [];
  const K = Math.max(1, lastLine(c));
  for (let k = -Math.min(K, 12); k <= Math.min(K, 12); k++) {
    const a = k === 0 ? ac * c[0] : (ac * Math.abs(c[Math.abs(k)])) / 2;
    const f = s.fc + k * s.fm;
    const lv = a > 0 ? 20 * Math.log10(a / (ac * c[0])) : -999;
    rows.push({ k, f, a, dbc: lv, p: (a * a) / (2 * s.r) });
    disp.push({ k: k === 0 ? 'carrier' : k > 0 ? `+${k}` : `${k}`.replace('-', '−'), f: fHz(f), a: fV(a), dbc: k === 0 ? '0 dBc' : a > 0 ? `${lv.toFixed(2)} dBc`.replace('-', '−') : '—', p: fW((a * a) / (2 * s.r)) });
  }
  return {
    id: 'lines',
    title: 'Spectral lines',
    columns: [
      { key: 'k', label: 'Line', align: 'left' },
      { key: 'f', label: 'Frequency', unit: 'Hz' },
      { key: 'a', label: 'Amplitude (peak)', unit: 'V' },
      { key: 'dbc', label: 'Level', unit: 'dBc' },
      { key: 'p', label: 'Power', unit: 'W' },
    ],
    rows,
    display: disp,
    note: s.m > 100 ? 'Overmodulated: lines of a transmitter whose output is cut off at zero (clipped envelope).' : 'Carrier and the two sidebands at f_c ± f_m.',
  };
}

function graphs(s: AmState, ac: number, m: number, c: number[]): GraphSpec[] {
  // ── waveform: two message periods; a carrier far above the tone is drawn at 24 × f_m so the cycles show
  const ratio = s.fc / s.fm;
  const drawRatio = ratio <= 48 ? ratio : 24;
  const T = 2 / s.fm;
  const n = Math.min(2400, Math.max(600, Math.ceil(drawRatio * 2 * 24)));
  const t = Array.from({ length: n + 1 }, (_, i) => (T * i) / n);
  const env = t.map((x) => ac * Math.max(0, 1 + m * Math.cos(TAU * s.fm * x)));
  const sig = t.map((x, i) => env[i] * Math.cos(TAU * drawRatio * s.fm * x));
  const wave: GraphSpec = {
    id: 'wave',
    title: 'AM waveform and envelope',
    subtitle: ratio > 48 ? `carrier drawn at 24 × f_m for clarity (real f_c/f_m = ${+ratio.toPrecision(4)})` : undefined,
    x: { label: 'Time', unit: 's' },
    y: [{ id: 'v', label: 'Voltage', unit: 'V' }],
    series: [
      { label: 's(t)', x: t, y: sig, axis: 'v', width: 1.2, color: '#1f4e5f' },
      { label: 'envelope', x: t, y: env, axis: 'v', width: 1.8, color: '#c47b17', dash: [5, 3] },
      { label: '−envelope', x: t, y: env.map((v) => -v), axis: 'v', width: 1.8, color: '#c47b17', dash: [5, 3], noReadout: true },
      ...(m > 1 ? [{ label: 'unclipped A_c(1 + m cos)', x: t, y: t.map((x) => ac * (1 + m * Math.cos(TAU * s.fm * x))), axis: 'v', width: 1.2, color: '#8b1e1e', dash: [2, 3] }] : []),
    ],
    hlines: [
      { value: ac * (1 + m), label: `V_max = ${fV(ac * (1 + m))}`, color: '#9a8f7a', dash: [2, 3] },
      ...(m <= 1 ? [{ value: ac * (1 - m), label: `V_min = ${fV(ac * (1 - m))}`, color: '#9a8f7a', dash: [2, 3] }] : []),
    ],
    legend: 'below',
  };
  // ── spectrum around the carrier, in dBc, as stems from a floor
  const K = m <= 1 ? 1 : Math.min(12, Math.max(2, lastLine(c)));
  const lv = (k: number) => {
    const a = k === 0 ? c[0] : Math.abs(c[Math.abs(k)]) / 2;
    return a > 0 ? 20 * Math.log10(a / c[0]) : -200;
  };
  const levels = Array.from({ length: 2 * K + 1 }, (_, i) => lv(i - K));
  const floor = Math.max(-80, Math.floor(Math.min(...levels.filter((x) => x > -150), -6) / 10) * 10 - 10);
  const sx: number[] = [];
  const sy: number[] = [];
  for (let k = -K; k <= K; k++) {
    const x = k * s.fm;
    sx.push(x, x, x);
    sy.push(floor, Math.max(floor, lv(k)), floor);
  }
  const span = Math.max((K + 1) * s.fm, s.bch != null ? s.bch * 0.6 : 0);
  const spec: GraphSpec = {
    id: 'spectrum',
    title: `Spectrum around f_c = ${fHz(s.fc)}`,
    subtitle: m > 1 ? 'overmodulated: clipped envelope, splatter at ± k f_m' : undefined,
    x: { label: 'Offset from carrier', unit: 'Hz' },
    y: [{ id: 'l', label: 'Level', unit: 'dBc', min: floor, max: 5 }],
    series: [
      { label: 'lines', x: [-span, ...sx, span], y: [floor, ...sy, floor], axis: 'l', width: 2, color: '#1f4e5f' },
    ],
    markers: [
      { x: 0, y: 0, axis: 'l', label: 'carrier' },
      ...(m > 0 ? [{ x: s.fm, y: lv(1), axis: 'l', label: `${lv(1).toFixed(1)} dBc`.replace('-', '−') }] : []),
    ],
    vlines: s.bch != null ? [{ value: -s.bch / 2, label: '', color: '#8b1e1e', dash: [6, 4] }, { value: s.bch / 2, label: `B_ch = ${fHz(s.bch)}`, color: '#8b1e1e', dash: [6, 4] }] : [],
    xRange: [-span, span],
  };
  return [wave, spec];
}

export const def: CalcDef<AmState> = {
  id: ID,
  version: '0.1.0',
  method: 'Single-tone AM s(t) = A_c(1 + m cos ω_m t) cos ω_c t: m from A_m/A_c, from the envelope (V_max − V_min)/(V_max + V_min) or from the powers √(2(P_t/P_c − 1)); P_t = P_c(1 + m²/2), η = m²/(2 + m²), B = 2f_m (Lathi & Ding §4.3; Proakis & Salehi §3.2; Haykin §2.2). Overmodulation modelled as an envelope clipped at zero (closed-form Fourier series) with the folded-envelope distortion of an ideal multiplier. All solves are closed-form inverses.',
  fields,
  defaults,
  // the unknown must be a field of the chosen form (§5a); a solve-for from another form falls back to m
  sync: (s) => {
    if (s.given in FORM_KEYS && !['m', ...FORM_KEYS[s.given]].includes(s.solveFor)) s.solveFor = 'm';
  },
  solve: {
    default: 'm',
    analysis: 'm',
    options: [
      { key: 'm', label: 'Modulation index' },
      { key: 'vmin', label: 'Envelope minimum for an index' },
      { key: 'vmax', label: 'Envelope maximum for an index' },
      { key: 'am', label: 'Message amplitude for an index' },
      { key: 'ac', label: 'Carrier amplitude for an index' },
      { key: 'pt', label: 'Total power for an index' },
      { key: 'pc', label: 'Carrier power for a total power' },
    ],
  },
  compute,
  examples: [
    { id: 'scope-80', label: 'Scope reading: envelope 180 V / 20 V peaks, 1 MHz MW carrier, 5 kHz tone', state: defaults() },
    { id: 'power-50', label: 'Powers: 10.125 kW total from a 9 kW carrier (m = 50 %)', state: { ...defaults(), given: 'power', pc: 9e3, pcUnit: 'kW', pt: 10.125e3, ptUnit: 'kW', fc: 1e6, fm: 4.5e3, bch: 9e3, solveFor: 'm' } },
    { id: 'tx-100', label: 'Total power of a 1 kW carrier at 100 % (1.5 kW, PEP 4 kW)', state: { ...defaults(), given: 'power', pc: 1e3, pcUnit: 'kW', m: 100, fc: 999e3, fm: 4.5e3, bch: 9e3, solveFor: 'pt' } },
    { id: 'drive', label: 'Message amplitude for 60 % on a 10 V carrier, VHF airband 8.33 kHz channel', state: { ...defaults(), given: 'amp', ac: 10, m: 60, fc: 124.5e6, fcUnit: 'MHz', fm: 2.5e3, bch: 8.33e3, solveFor: 'am' } },
    { id: 'overmod', label: 'Overmodulated: 150 % from 15 V on 10 V, splatter out of a 10 kHz channel', state: { ...defaults(), given: 'amp', ac: 10, am: 15, fc: 1e6, fm: 3e3, bch: 10e3, solveFor: 'm' } },
    { id: 'too-wide', label: '10 kHz tone in a 9 kHz MW channel (sidebands outside)', state: { ...defaults(), given: 'env', vmax: 150, vmin: 50, fc: 999e3, fm: 10e3, bch: 9e3, solveFor: 'm' } },
  ],
};
