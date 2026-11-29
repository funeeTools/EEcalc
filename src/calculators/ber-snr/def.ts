/** BER vs SNR — calculator definition (DOM-free). */

import { type CalcDef, type CalcReport, type GraphSpec, type ResultItem, type TableSpec, InputError, errorReport, failReport } from '@/core/calc/types';
import type { FieldSpec, NumberField } from '@/core/form/form';
import { si } from '@/core/units';
import { type Mod, bitsPerSymbol, ber, dB, ebn0For, exact, lin, ser, shannonEbN0 } from './model';

export const ID = 'signal/ber-snr';

export type SnrKey = 'ebn0' | 'esn0' | 'snr';
export type BerKey = 'ber' | SnrKey;

export interface BerState {
  solveFor: BerKey;
  /** Which SNR form is typed in when the BER is computed */
  given: SnrKey;
  mod: Mod;
  mpskM: number;
  qamM: number;
  ebn0: number;
  esn0: number;
  snr: number;
  ber: number;
  rb: number;
  rbUnit: string;
  alpha: number;
  /** Measurement (noise) bandwidth for the SNR; null = the occupied bandwidth */
  bw: number | null;
  bwUnit: string;
}

const U_RATE: Record<string, number> = { 'Mbit/s': 1e6, 'kbit/s': 1e3, 'bit/s': 1, 'Gbit/s': 1e9 };
const U_BW: Record<string, number> = { MHz: 1e6, kHz: 1e3, Hz: 1, GHz: 1e9 };

export const defaults = (): BerState => ({
  solveFor: 'ber',
  given: 'ebn0',
  mod: 'qpsk',
  mpskM: 8,
  qamM: 16,
  ebn0: 9.6,
  esn0: 12.61,
  snr: 11.31,
  ber: 1e-5,
  rb: 2e6,
  rbUnit: 'Mbit/s',
  alpha: 0.35,
  bw: null,
  bwUnit: 'MHz',
});

const MOD_LABEL: Record<Mod, string> = {
  bpsk: 'BPSK',
  qpsk: 'QPSK (Gray)',
  mpsk: 'M-PSK (Gray)',
  qam: 'M-QAM (Gray)',
  fsk: 'BFSK, coherent',
  fskNc: 'BFSK, non-coherent',
  dbpsk: 'DBPSK (differential)',
  ook: 'OOK, coherent',
  ookNc: 'OOK, non-coherent (envelope)',
};
const FORMULA: Record<Mod, string> = {
  bpsk: 'P_b = Q(√(2E_b/N₀)), exact',
  qpsk: 'P_b = Q(√(2E_b/N₀)), P_s = 2Q(√(E_s/N₀)) − Q², exact',
  mpsk: 'P_s exact (Craig integral); P_b exact from the phase-sector probabilities with Gray coding',
  qam: 'square M: exact (Gray-coded √M-PAM rails); cross M: union-type bound on P_s, P_b ≈ P_s/k',
  fsk: 'P_b = Q(√(E_b/N₀)), orthogonal tones, exact',
  fskNc: 'P_b = ½ exp(−E_b/2N₀), exact',
  dbpsk: 'P_b = ½ exp(−E_b/N₀), exact',
  ook: 'P_b = Q(√(E_b/N₀)), E_b = mean energy per bit, exact',
  ookNc: 'P_b = ½[e^{−b²/2} + 1 − Q₁(a, b)], a = 2√(E_b/N₀) with E_b the mean energy per bit, optimum threshold b, exact (numerical)',
};
const NAME: Record<string, string> = { ebn0: 'Eb/N0', esn0: 'Es/N0', snr: 'SNR', ber: 'Bit error rate', rb: 'Bit rate', alpha: 'Roll-off', bw: 'Noise bandwidth' };
const SNR_MIN = -60;
const SNR_MAX = 130;
/** The SNR in a bandwidth adds 10 log(R_s/B), which any bandwidth can make large: a much wider range. */
const RANGE: Record<SnrKey, [number, number]> = { ebn0: [SNR_MIN, SNR_MAX], esn0: [SNR_MIN, SNR_MAX], snr: [-300, 300] };
const rangeTxt = (k: SnrKey) => `${RANGE[k][0]} to ${RANGE[k][1]} dB`.replace(/-/g, '−');

/** The SNR rows: the one typed in is an input, the other two are computed; ◎ solves it from a target BER. */
const snrField = (key: SnrKey, symbol: string, label: string, help: string): NumberField => ({
  kind: 'number',
  key,
  symbol,
  label,
  suffix: 'dB',
  min: RANGE[key][0],
  max: RANGE[key][1],
  solvable: true,
  solvedWhen: (_s, root) => root.solveFor !== 'ber' || root.given !== key,
  // clicked while it is the typed input: solve it for the target BER
  onSolve: (_s, root) => (root.solveFor = key),
  // clicked while computed: when solving for a target, solve this form instead (one click); when the BER is the
  // unknown, or when it is already the solved form, make it the typed input
  onUnsolve: (_s, root) => {
    if (root.solveFor !== 'ber' && root.solveFor !== key) {
      root.solveFor = key;
      return;
    }
    root.given = key;
    root.solveFor = 'ber';
  },
  help,
  limitNote: key === 'snr' ? 'This page works between −300 dB and 300 dB.' : 'This page works between −60 dB and 130 dB, far beyond any real link.',
});

const fields: FieldSpec[] = [
  {
    kind: 'section',
    title: 'Modulation',
    fields: [
      {
        kind: 'select',
        key: 'mod',
        label: 'Modulation',
        options: (Object.keys(MOD_LABEL) as Mod[]).map((m) => ({ value: m, label: MOD_LABEL[m] })),
        help: 'Coherent schemes need a carrier-phase reference at the receiver; non-coherent and differential ones do not, at a cost of about 1–3 dB. Gray coding: neighbouring symbols differ in one bit.',
      },
      { kind: 'select', key: 'mpskM', label: 'Order M', options: [8, 16, 32, 64].map((m) => ({ value: m, label: `${m}-PSK, ${Math.log2(m)} bit` })), visible: (_s, r) => r.mod === 'mpsk', help: 'Number of phases.' },
      { kind: 'select', key: 'qamM', label: 'Order M', options: [16, 32, 64, 128, 256, 512, 1024].map((m) => ({ value: m, label: `${m}-QAM, ${Math.log2(m)} bit${Math.log2(m) % 2 ? ', cross' : ''}` })), visible: (_s, r) => r.mod === 'qam', help: 'Square constellations (16, 64, 256, 1024) are computed exactly; cross constellations (32, 128, 512) from the standard upper bound.' },
    ],
  },
  {
    kind: 'section',
    title: 'Error rate',
    fields: [
      snrField('ebn0', 'E_b/N₀', 'Per-bit SNR', 'E_b/N₀: received energy per bit over the noise power density, the fair measure for comparing modulations.'),
      snrField('esn0', 'E_s/N₀', 'Per-symbol SNR', 'E_s/N₀ = E_b/N₀ + 10 log₁₀ k, with k bits per symbol. Equal to the SNR after an ideal matched filter.'),
      snrField('snr', 'SNR', 'SNR in bandwidth', 'Signal-to-noise ratio measured in the noise bandwidth below (by default the occupied bandwidth): SNR = E_s/N₀ × R_s / B.'),
      { kind: 'number', key: 'ber', symbol: 'P_b', label: 'Bit error rate', min: 0, max: 0.5, solvable: true, onSolve: (_s, root) => (root.solveFor = 'ber'), help: 'Probability that a bit is wrong. Type a target (1e-6) and press ◎ on E_b/N₀, E_s/N₀ or SNR to find what it needs.', limitNote: 'A bit error rate is a probability between 0 and 0.5: 0.5 is what guessing gives.' },
    ],
  },
  {
    kind: 'section',
    title: 'Signal',
    fields: [
      { kind: 'number', key: 'rb', symbol: 'R_b', label: 'Bit rate', units: U_RATE, unitKey: 'rbUnit', min: 1e-3, max: 1e12, help: 'Uncoded bit rate. Sets the symbol rate R_s = R_b / k and the occupied bandwidth.', limitNote: 'A link needs a bit rate above 0.' },
      { kind: 'number', key: 'alpha', symbol: 'α', label: 'Roll-off', min: 0, max: 1, help: 'Excess bandwidth of the root-raised-cosine pulse: occupied bandwidth (1 + α) R_s. 0.35 for DVB-S, 0.2 for DVB-S2, 0.22 for UMTS.', limitNote: 'Raised-cosine roll-off runs from 0 (brick-wall Nyquist) to 1 (twice the minimum bandwidth).' },
      { kind: 'number', key: 'bw', symbol: 'B', label: 'Noise bandwidth', units: U_BW, unitKey: 'bwUnit', min: 1e-3, max: 1e12, optional: true, zeroHint: 'occupied', help: 'Optional: the bandwidth the SNR is measured in (a receiver filter or a spectrum-analyser channel). Blank uses the occupied bandwidth. The matched filter itself has a noise bandwidth of R_s, where SNR = E_s/N₀.', limitNote: 'A bandwidth must be more than 0.' },
    ],
  },
];

export const orderOf = (s: Pick<BerState, 'mod' | 'mpskM' | 'qamM'>): number => (s.mod === 'mpsk' ? Number(s.mpskM) : s.mod === 'qam' ? Number(s.qamM) : s.mod === 'qpsk' ? 4 : 2);
export const modName = (s: Pick<BerState, 'mod' | 'mpskM' | 'qamM'>): string => (s.mod === 'mpsk' ? `${s.mpskM}-PSK` : s.mod === 'qam' ? `${s.qamM}-QAM` : MOD_LABEL[s.mod]);

/** Occupied bandwidth: (1 + α) R_s for PSK, QAM, OOK; 2 R_s for orthogonal BFSK (tone spacing R_s, Sklar §9.4). */
const occupied = (mod: Mod, rs: number, alpha: number) => (mod === 'fsk' || mod === 'fskNc' ? 2 * rs : (1 + alpha) * rs);

export const fmtP = (p: number): string => {
  if (p === 0) return '< 10⁻³⁰⁰';
  if (p >= 1e-3) return `${+p.toPrecision(4)}`;
  let e = Math.floor(Math.log10(p));
  let m = p / 10 ** e;
  if (+m.toFixed(3) >= 10) {
    m /= 10;
    e += 1;
  }
  const sup = `${e}`.replace(/-/g, '⁻').replace(/\d/g, (d) => '⁰¹²³⁴⁵⁶⁷⁸⁹'[+d]);
  return `${m.toFixed(3)} × 10${sup}`;
};
const fdB = (x: number) => `${x.toFixed(2)} dB`.replace('-', '−');

export function compute(st: BerState): CalcReport {
  try {
    return run(st);
  } catch (err) {
    return errorReport(ID, err);
  }
}

// required E_b/N₀ for the comparison table and plane: pure functions of (mod, M, BER), cached
const REQ = new Map<string, number | null>();
function req(mod: Mod, M: number, p: number): number | null {
  const k = `${mod}|${M}|${p}`;
  if (!REQ.has(k)) {
    if (REQ.size > 2000) REQ.clear();
    REQ.set(k, ebn0For(mod, M, p));
  }
  return REQ.get(k)!;
}

const LIST: { mod: Mod; M: number; name: string }[] = [
  { mod: 'bpsk', M: 2, name: 'BPSK / QPSK' },
  { mod: 'mpsk', M: 8, name: '8-PSK' },
  { mod: 'mpsk', M: 16, name: '16-PSK' },
  { mod: 'qam', M: 16, name: '16-QAM' },
  { mod: 'qam', M: 64, name: '64-QAM' },
  { mod: 'qam', M: 256, name: '256-QAM' },
  { mod: 'qam', M: 1024, name: '1024-QAM' },
  { mod: 'fsk', M: 2, name: 'BFSK coherent / OOK coherent' },
  { mod: 'fskNc', M: 2, name: 'BFSK non-coherent' },
  { mod: 'dbpsk', M: 2, name: 'DBPSK' },
  { mod: 'ookNc', M: 2, name: 'OOK non-coherent' },
];

function run(st: BerState): CalcReport {
  const s: BerState = { ...st };
  if (!(s.mod in MOD_LABEL)) throw new InputError(`Unknown modulation "${String(s.mod)}".`, ['Choose one of the listed modulations.']);
  if (!['ber', 'ebn0', 'esn0', 'snr'].includes(s.solveFor)) throw new InputError(`Unknown solve-for choice "${String(s.solveFor)}".`, ['Choose the bit error rate or one of the SNR forms as the unknown.']);
  if (!['ebn0', 'esn0', 'snr'].includes(s.given)) s.given = 'ebn0';
  s.mpskM = Number(s.mpskM);
  s.qamM = Number(s.qamM);
  if (s.mod === 'mpsk' && ![8, 16, 32, 64].includes(s.mpskM)) throw new InputError('The M-PSK order must be 8, 16, 32 or 64.', ['Choose the number of phases from the list.']);
  if (s.mod === 'qam' && ![16, 32, 64, 128, 256, 512, 1024].includes(s.qamM)) throw new InputError('The M-QAM order must be a power of 2 from 16 to 1024.', ['Choose the constellation size from the list.']);
  for (const k of ['ebn0', 'esn0', 'snr', 'ber', 'rb', 'alpha'] as const) if (typeof s[k] !== 'number' || !Number.isFinite(s[k])) throw new InputError(`${NAME[k]} is not a number.`, [`${NAME[k]} needs a finite number.`]);
  if (!(s.rb > 0)) throw new InputError('Bit rate must be more than 0.', ['Enter the bit rate of the link, such as 2 Mbit/s.']);
  if (!(s.alpha >= 0 && s.alpha <= 1)) throw new InputError('Roll-off must be between 0 and 1.', ['A raised-cosine roll-off runs from 0 to 1; 0.2–0.35 is typical.']);
  if (s.bw != null && !(s.bw > 0)) throw new InputError('Noise bandwidth must be more than 0.', ['Enter the bandwidth the SNR is measured in, or leave it blank for the occupied bandwidth.']);

  const M = orderOf(s);
  const k = bitsPerSymbol(s.mod, M);
  const rs = s.rb / k;
  const bOcc = occupied(s.mod, rs, s.alpha);
  const bNoise = s.bw ?? bOcc;
  const kdB = dB(k);
  const rbdB = dB(rs / bNoise);
  const name = modName(s);
  const fail = (msg: string, detail: (string | { eq: string })[]) => failReport(ID, msg, detail, { solveFor: s.solveFor });

  let ebn0: number;
  if (s.solveFor === 'ber') {
    ebn0 = s.given === 'ebn0' ? s.ebn0 : s.given === 'esn0' ? s.esn0 - kdB : s.snr - rbdB - kdB;
  } else {
    if (!(s.ber > 0)) return fail('The target bit error rate must be more than 0.', ['Every receiver in noise makes some errors: the error rate falls steeply with the SNR but never reaches 0.', 'Enter a target such as 1e-6, or press ◎ on the bit error rate to compute it from the SNR.']);
    if (s.ber < 1e-300) return fail('The target bit error rate is below 10⁻³⁰⁰, the smallest this page works with.', ['Error rates below about 10⁻¹⁵ cannot be measured on any link (it would take years of traffic to see one error), and below 10⁻³⁰⁰ the numbers leave the range of ordinary floating point.', 'Enter a realistic target, such as 1e-6 to 1e-12.']);
    const lo = ber(s.mod, M, lin(SNR_MIN));
    if (s.ber >= lo)
      return fail(`The target bit error rate (${fmtP(s.ber)}) is higher than ${name} gives even at −60 dB Eb/N0 (${fmtP(lo)}).`, ['With almost no signal the receiver guesses, and the bit error rate approaches 0.5 (a little less for some schemes); any target above that is met without a signal.', 'Enter a lower target, such as 1e-3 to 1e-9.']);
    const x = ebn0For(s.mod, M, s.ber, SNR_MIN);
    if (x == null) return fail(`The target bit error rate (${fmtP(s.ber)}) would need more than 80 dB Eb/N0 with ${name}.`, ['The error rate falls very steeply with the SNR, so extremely small targets need large but finite SNRs; this page searches up to 80 dB.', 'Enter a realistic target (10⁻¹² is about the lowest any link specifies).']);
    ebn0 = x;
  }
  const esn0 = ebn0 + kdB;
  const snr = esn0 + rbdB;
  const gb = lin(ebn0);
  const pb = s.solveFor === 'ber' ? ber(s.mod, M, gb) : s.ber;
  const ps = ser(s.mod, M, lin(esn0));
  s.ebn0 = ebn0;
  s.esn0 = esn0;
  s.snr = snr;
  if (s.solveFor === 'ber') s.ber = pb;
  for (const [key, v] of [['ebn0', ebn0], ['esn0', esn0], ['snr', snr]] as const)
    if (v < RANGE[key][0] || v > RANGE[key][1]) return fail(`The ${NAME[key]} would be ${fdB(v)}, outside what this page works with (${rangeTxt(key)}).`, ['E_s/N₀ = E_b/N₀ + 10 log k, and the SNR adds 10 log(R_s / B) for the noise bandwidth.', `Check the ${s.bw != null ? 'noise bandwidth and the ' : ''}bit rate and their units.`]);

  const eta = s.rb / bOcc;
  const shan = dB(shannonEbN0(eta));
  const capB = Math.log2(1 + lin(snr) * (bNoise / bOcc)); // C/B in the occupied bandwidth (signal power fixed)
  const solved = s.solveFor;
  const results: ResultItem[] = [];
  const warnings: string[] = [];
  const notes: string[] = [];
  const item = (key: string, label: string, value: number, unit: string, display: string, extra: Partial<ResultItem> = {}): ResultItem => ({ key, label, value, unit, display, ...extra });
  const snrItems: Record<SnrKey, ResultItem> = {
    ebn0: item('ebn0', 'Eb/N0', ebn0, 'dB', fdB(ebn0), { symbol: 'E_b/N₀', solved: !(solved === 'ber' && s.given === 'ebn0'), note: solved === 'ber' ? (s.given === 'ebn0' ? 'entered' : '') : `for P_b = ${fmtP(pb)}` }),
    esn0: item('esn0', 'Es/N0', esn0, 'dB', fdB(esn0), { symbol: 'E_s/N₀', solved: !(solved === 'ber' && s.given === 'esn0'), note: `E_b/N₀ + 10 log ${k}` }),
    snr: item('snr', 'SNR in bandwidth', snr, 'dB', fdB(snr), { symbol: 'SNR', solved: !(solved === 'ber' && s.given === 'snr'), note: `in ${si(bNoise, 'Hz', 4)}${s.bw == null ? ' (occupied)' : ''}` }),
  };
  const pbItem = item('ber', 'Bit error rate', pb, '', fmtP(pb), { symbol: 'P_b', primary: true, solved: solved === 'ber', note: solved === 'ber' ? (exact(s.mod, M) ? 'exact' : 'bound / approximation') : 'target', tone: solved === 'ber' && !exact(s.mod, M) ? 'warn' : '' });
  if (solved === 'ber') results.push(pbItem);
  else results.push({ ...snrItems[solved], primary: true });
  for (const kk of ['ebn0', 'esn0', 'snr'] as SnrKey[]) if (kk !== solved) results.push({ ...snrItems[kk], primary: kk !== 'snr' || solved === 'ber' });
  if (solved !== 'ber') results.push(pbItem);
  results.push(item('ser', 'Symbol error rate', ps, '', fmtP(ps), { symbol: 'P_s', group: 'Error rates', note: k === 1 ? 'binary: equal to P_b' : `≈ ${(ps / Math.max(pb, 1e-320)).toPrecision(3)} × P_b` }));
  results.push(item('log', 'log₁₀ of the bit error rate', pb > 0 ? Math.log10(pb) : -300, '', pb > 0 ? Math.log10(pb).toFixed(3).replace('-', '−') : '< −300', { symbol: 'log P_b', group: 'Error rates' }));
  results.push(
    item('k', 'Bits per symbol', k, '', `${k}`, { symbol: 'k', group: 'Signal', note: name }),
    item('rs', 'Symbol rate', rs, 'Bd', si(rs, 'Bd', 4), { symbol: 'R_s', group: 'Signal' }),
    item('bOcc', 'Occupied bandwidth', bOcc, 'Hz', si(bOcc, 'Hz', 4), { symbol: 'B_occ', group: 'Signal', note: s.mod === 'fsk' || s.mod === 'fskNc' ? '2 R_s (two tones R_s apart)' : `(1 + α) R_s` }),
    item('eta', 'Spectral efficiency', eta, 'bit/s/Hz', `${eta.toPrecision(4)} bit/s/Hz`, { symbol: 'η', group: 'Signal', note: 'R_b / B_occ' }),
  );
  results.push(
    item('shannon', 'Shannon limit at η', shan, 'dB', fdB(shan), { symbol: 'E_b/N₀,min', group: 'Shannon limit', note: `(2^η − 1)/η; ${fdB(dB(Math.LN2))} as η → 0` }),
    item('gap', 'Gap to the Shannon limit', ebn0 - shan, 'dB', fdB(ebn0 - shan), { symbol: 'Δ', group: 'Shannon limit', tone: ebn0 < shan ? 'warn' : '', note: `room for coding gain at P_b = ${fmtP(pb)}` }),
    item('cap', 'Capacity at this SNR', capB * bOcc, 'bit/s', `${si(capB * bOcc, 'bit/s', 4)}`, { symbol: 'C', group: 'Shannon limit', note: `B_occ log₂(1 + S/N) = ${capB.toPrecision(4)} bit/s/Hz` }),
  );
  if (ebn0 < shan) warnings.push(`E_b/N₀ (${fdB(ebn0)}) is below the Shannon limit for ${eta.toPrecision(3)} bit/s/Hz (${fdB(shan)}): no code at this rate and bandwidth can make the errors arbitrarily rare. The uncoded error rate shown still applies.`);
  if (!exact(s.mod, M)) notes.push(`${M}-QAM is a cross constellation: P_s is the standard upper bound 1 − (1 − 2Q(√(3E_s/((M − 1)N₀))))², tight at low error rates, and P_b ≈ P_s/k assumes one bit error per symbol error.`);
  if (s.mod === 'mpsk' && pb > 1e-2) notes.push('At high error rates the simple estimate P_s/k underestimates M-PSK bit errors; the exact Gray-coded value is shown.');
  if (s.mod === 'ookNc') notes.push('Non-coherent OOK uses the optimum threshold for the actual SNR; a fixed threshold (half the on amplitude) costs a few tenths of a dB.');
  if (s.mod === 'fsk' || s.mod === 'fskNc') notes.push('BFSK bandwidth is taken as 2 R_s (orthogonal tones R_s apart, Sklar §9.4); continuous-phase FSK (MSK) is narrower.');
  notes.unshift(`Expression used: ${FORMULA[s.mod]}.`);
  notes.push('AWGN channel, ideal timing and carrier recovery, uncoded. Real modems lose 1–3 dB to implementation; fading needs far more SNR.');

  const plotP = Math.min(Math.max(pb, 1e-12), 1e-2);
  const report: CalcReport = { calc: ID, ok: true, solveFor: solved, results, graphs: graphs(s, M, ebn0, pb, eta, shan, plotP), tables: [reqTable(s.alpha)], warnings, notes };
  report.summary = `${name} at E_b/N₀ = ${fdB(ebn0)} · P_b = ${fmtP(pb)} · ${si(s.rb, 'bit/s', 4)} in ${si(bOcc, 'Hz', 4)}`;
  report.details = { ebn0, esn0, snr, pb, ps, k, rs, bOcc, bNoise, eta, shannon: shan };
  return report;
}

function reqTable(alpha: number): TableSpec {
  const targets = [1e-3, 1e-6, 1e-9];
  const rows = LIST.map((m) => {
    const r: Record<string, number | string | null> = { mod: m.name, eta: (m.mod === 'fsk' || m.mod === 'fskNc' ? 0.5 : bitsPerSymbol(m.mod, m.M) / (1 + alpha)) };
    targets.forEach((t, i) => (r[`p${i}`] = req(m.mod, m.M, t)));
    return r;
  });
  return {
    id: 'required',
    title: 'Eb/N0 needed for a bit error rate',
    columns: [
      { key: 'mod', label: 'Modulation', align: 'left' },
      { key: 'p0', label: 'P_b = 10⁻³', unit: 'dB' },
      { key: 'p1', label: 'P_b = 10⁻⁶', unit: 'dB' },
      { key: 'p2', label: 'P_b = 10⁻⁹', unit: 'dB' },
      { key: 'eta', label: 'η at this roll-off', unit: 'bit/s/Hz' },
    ],
    rows,
    display: rows.map((r) => ({ mod: String(r.mod), p0: fdB(r.p0 as number), p1: fdB(r.p1 as number), p2: fdB(r.p2 as number), eta: (r.eta as number).toPrecision(3) })),
    note: 'Uncoded, AWGN, Gray coding, ideal synchronisation. Shannon limit for comparison: −1.59 dB at η → 0, 0 dB at η = 1, 1.76 dB at η = 2, 5.74 dB at η = 4.',
  };
}

function graphs(s: BerState, M: number, ebn0: number, pb: number, eta: number, shan: number, plotP: number): GraphSpec[] {
  const floor = 1e-12;
  const x0 = Math.min(-2, Math.floor(ebn0 - 4));
  const xEnd = Math.min(80, Math.max(ebn0 + 3, (req(s.mod, M, floor) ?? 20) + 1, 12));
  const n = 121;
  const xs = Array.from({ length: n }, (_, i) => x0 + ((xEnd - x0) * i) / (n - 1));
  const curve = (mod: Mod, m: number, sym = false) => {
    const k = bitsPerSymbol(mod, m);
    const xx: number[] = [];
    const yy: number[] = [];
    for (const x of xs) {
      const y = sym ? ser(mod, m, lin(x + dB(k))) : ber(mod, m, lin(x));
      if (!(y >= floor / 10)) break;
      xx.push(x);
      yy.push(y);
    }
    return { x: xx, y: yy };
  };
  const main = curve(s.mod, M);
  const k = bitsPerSymbol(s.mod, M);
  const series = [{ label: `P_b ${modName(s)}`, ...main, axis: 'p', width: 2.4, color: '#1f4e5f' }];
  if (k > 1) series.push({ label: 'P_s', ...curve(s.mod, M, true), axis: 'p', width: 1.4, color: '#4f8a8b', dash: [6, 3] } as any);
  if (s.mod !== 'bpsk' && s.mod !== 'qpsk') series.push({ label: 'BPSK', ...curve('bpsk', 2), axis: 'p', width: 1.2, color: '#9a8f7a', dash: [3, 3] } as any);
  const shan0 = dB(Math.LN2);
  const water: GraphSpec = {
    id: 'waterfall',
    title: 'Bit error rate vs Eb/N0 (AWGN)',
    x: { label: 'E_b/N₀', unit: 'dB' },
    y: [{ id: 'p', label: 'Error rate', unit: '', log: true, min: Math.min(floor, Math.max(pb / 10, 1e-30)), max: 1 }],
    series,
    markers: pb >= 1e-30 ? [{ x: ebn0, y: pb, axis: 'p', label: fmtP(pb) }] : [],
    hlines: s.solveFor !== 'ber' ? [{ value: pb, label: 'target', axis: 'p', color: '#8b1e1e', dash: [6, 4] }] : [],
    vlines: [
      { value: shan, label: `Shannon, η = ${eta.toPrecision(3)}`, color: '#8b1e1e', dash: [6, 4] },
      ...(shan - shan0 > 0.6 ? [{ value: shan0, label: '−1.59 dB', color: '#8b1e1e', dash: [2, 3] }] : []),
    ],
  };
  // bandwidth-efficiency plane at the operating BER (Sklar fig. 9.6 style)
  const fam = (mod: Mod, Ms: number[]) => {
    const xx: number[] = [];
    const yy: number[] = [];
    for (const m of Ms) {
      const r = req(mod, m, plotP);
      if (r == null) continue;
      xx.push(r);
      yy.push(bitsPerSymbol(mod, m) / (1 + s.alpha));
    }
    return { x: xx, y: yy };
  };
  const etas = Array.from({ length: 80 }, (_, i) => 0.1 * (20 / 0.1) ** (i / 79));
  const cur = req(s.mod, M, plotP);
  const plane: GraphSpec = {
    id: 'plane',
    title: 'Bandwidth-efficiency plane',
    subtitle: `E_b/N₀ needed for P_b = ${fmtP(plotP)}, roll-off ${s.alpha}`,
    x: { label: 'E_b/N₀', unit: 'dB' },
    y: [{ id: 'e', label: 'Spectral efficiency R_b/B', unit: 'bit/s/Hz', log: true, min: 0.1, max: 20 }],
    series: [
      { label: 'Shannon limit', x: etas.map((e) => dB(shannonEbN0(e))), y: etas, axis: 'e', width: 1.8, color: '#8b1e1e', dash: [6, 4] },
      { label: 'M-PSK 2…64', ...fam('mpsk', [2, 4, 8, 16, 32, 64].filter((m) => m > 4)), axis: 'e', width: 1.6, color: '#c47b17' },
      { label: 'M-QAM 4…1024', ...fam('qam', [16, 64, 256, 1024]), axis: 'e', width: 1.6, color: '#1f4e5f' },
    ],
    markers: [
      { x: req('bpsk', 2, plotP) ?? 0, y: 1 / (1 + s.alpha), axis: 'e', label: 'BPSK' },
      { x: req('bpsk', 2, plotP) ?? 0, y: 2 / (1 + s.alpha), axis: 'e', label: 'QPSK' },
      { x: req('fskNc', 2, plotP) ?? 0, y: 0.5, axis: 'e', label: 'BFSK nc' },
      ...(cur != null ? [{ x: cur, y: (s.mod === 'fsk' || s.mod === 'fskNc' ? 0.5 : k / (1 + s.alpha)), axis: 'e', label: modName(s), color: '#2f7d4f' }] : []),
    ],
  };
  // PSK series should start at QPSK and BPSK so the family reads as one line
  const psk = plane.series![1];
  const b = req('bpsk', 2, plotP);
  if (b != null) {
    psk.x.unshift(b, b);
    psk.y.unshift(1 / (1 + s.alpha), 2 / (1 + s.alpha));
    plane.series![2].x.unshift(b);
    plane.series![2].y.unshift(2 / (1 + s.alpha));
  }
  return [water, plane];
}

export const def: CalcDef<BerState> = {
  id: ID,
  version: '0.1.0',
  method: 'Uncoded AWGN bit and symbol error rates with ideal synchronisation (Proakis & Salehi, Digital Communications 5th ed. §4.3–4.6; Sklar 2nd ed. §4.7–4.9): Q-function forms for BPSK/QPSK/BFSK/OOK, exact M-PSK from Craig’s and Pawula’s phase integrals with Gray coding, exact square M-QAM from Gray-coded PAM rails (≡ Cho & Yoon 2002), the standard bound for cross QAM, ½e^{−γ} forms for DBPSK and non-coherent BFSK, and non-coherent OOK from the Rician density at the optimum threshold. E_b/N₀ ↔ E_s/N₀ ↔ SNR via k and R_s/B; E_b/N₀ for a target by bisection; Shannon limit (2^η − 1)/η.',
  fields,
  defaults,
  solve: {
    default: 'ber',
    analysis: 'ber',
    options: [
      { key: 'ber', label: 'Bit error rate from the SNR' },
      { key: 'ebn0', label: 'Eb/N0 for a target BER' },
      { key: 'esn0', label: 'Es/N0 for a target BER' },
      { key: 'snr', label: 'SNR for a target BER' },
    ],
  },
  compute,
  examples: [
    { id: 'qpsk-96', label: 'QPSK at Eb/N0 = 9.6 dB (BER 10⁻⁵), 2 Mbit/s, roll-off 0.35', state: defaults() },
    { id: 'bpsk-10', label: 'BPSK at 10 dB: the textbook 3.87 × 10⁻⁶', state: { ...defaults(), mod: 'bpsk', ebn0: 10, given: 'ebn0', rb: 1e6, solveFor: 'ber' } },
    { id: '16qam-target', label: 'Solve: Eb/N0 for 16-QAM at BER 10⁻⁶', state: { ...defaults(), mod: 'qam', qamM: 16, ber: 1e-6, rb: 20e6, alpha: 0.2, solveFor: 'ebn0' } },
    { id: '8psk-snr', label: 'Solve: SNR in 26 MHz for 8-PSK at 10⁻⁷ (60 Mbit/s, α = 0.3)', state: { ...defaults(), mod: 'mpsk', mpskM: 8, ber: 1e-7, rb: 60e6, alpha: 0.3, bw: 26e6, bwUnit: 'MHz', solveFor: 'snr' } },
    { id: 'ook-nc', label: 'Non-coherent OOK receiver at 12 dB (433 MHz remote, 10 kbit/s)', state: { ...defaults(), mod: 'ookNc', ebn0: 12, given: 'ebn0', rb: 10e3, rbUnit: 'kbit/s', alpha: 0.5, solveFor: 'ber' } },
    { id: 'shannon', label: '1024-QAM at 16 dB: below the Shannon limit for its 9.1 bit/s/Hz', state: { ...defaults(), mod: 'qam', qamM: 1024, ebn0: 16, given: 'ebn0', rb: 100e6, alpha: 0.1, solveFor: 'ber' } },
  ],
};
