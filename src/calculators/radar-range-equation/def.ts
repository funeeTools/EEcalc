/** Monostatic radar range equation with pulse integration — calculator definition. DOM-free. */

import { type CalcDef, type CalcReport, type GraphSpec, type ResultItem, InputError, errorReport, failReport } from '@/core/calc/types';
import type { FieldSpec } from '@/core/form/form';
import { si } from '@/core/units';
import { U_FREQ } from '@/core/unitsets';
import { C_LIGHT } from '@/physics/constants';
import { type Integration, K_B, T0, albersheim, albersheimPd, db, integrationGain, radarConstant, undb } from './model';

export const ID = 'rf/radar-range-equation';

const U_PWR: Record<string, number> = { kW: 1e3, W: 1, MW: 1e6, mW: 1e-3, GW: 1e9, 'µW': 1e-6 };
const U_RCS: Record<string, number> = { 'm²': 1, 'cm²': 1e-4, 'mm²': 1e-6, 'km²': 1e6 };
const U_RANGE: Record<string, number> = { km: 1e3, m: 1, nmi: 1852, mi: 1609.344, Mm: 1e6 };
const U_BW: Record<string, number> = { MHz: 1e6, kHz: 1e3, Hz: 1, GHz: 1e9 };
const U_TAU: Record<string, number> = { 'µs': 1e-6, ns: 1e-9, ms: 1e-3, s: 1, ps: 1e-12 };

/**
 * Typical radar cross sections at microwave frequencies: the table "Examples of radar cross sections" in
 * R. M. O'Donnell, Radar Systems Engineering, lecture 7 "Radar cross section" (IEEE New Hampshire Section /
 * MIT Lincoln Laboratory, 2010), marked there "adapted from Skolnik". These are the lecture's values; Skolnik's
 * own table (Introduction to Radar Systems) was not checked and may differ for some entries. Ranges in the
 * lecture table (birds, insects, car/truck) are split into their end values.
 */
export const RCS_PRESETS: { id: string; label: string; sigma: number }[] = [
  { id: 'missile', label: 'Winged missile (0.1 m²)', sigma: 0.1 },
  { id: 'small-aircraft', label: 'Small aircraft / fighter (1 m²)', sigma: 1 },
  { id: 'four-jet', label: 'Four-passenger jet (2 m²)', sigma: 2 },
  { id: 'helicopter', label: 'Helicopter (3 m²)', sigma: 3 },
  { id: 'large-fighter', label: 'Large fighter (6 m²)', sigma: 6 },
  { id: 'airliner', label: 'Medium jet airliner (40 m²)', sigma: 40 },
  { id: 'jumbo', label: 'Jumbo jet (100 m²)', sigma: 100 },
  { id: 'open-boat', label: 'Small open boat (0.02 m²)', sigma: 0.02 },
  { id: 'pleasure-boat', label: 'Pleasure boat 20–30 ft (2 m²)', sigma: 2 },
  { id: 'cabin-cruiser', label: 'Cabin cruiser 40–50 ft (10 m²)', sigma: 10 },
  { id: 'ship', label: 'Ship 5000 t, L band (10⁴ m²)', sigma: 1e4 },
  { id: 'car', label: 'Automobile (100 m²)', sigma: 100 },
  { id: 'truck', label: 'Small truck (200 m²)', sigma: 200 },
  { id: 'bicycle', label: 'Bicycle (2 m²)', sigma: 2 },
  { id: 'man', label: 'Man (1 m²)', sigma: 1 },
  { id: 'bird-large', label: 'Large bird (0.01 m²)', sigma: 0.01 },
  { id: 'bird-medium', label: 'Medium bird (0.001 m²)', sigma: 1e-3 },
  { id: 'locust', label: 'Locust (10⁻⁴ m²)', sigma: 1e-4 },
  { id: 'fly', label: 'Fly (10⁻⁵ m²)', sigma: 1e-5 },
];

export interface RadarState {
  solveFor: 'R' | 'pt' | 'sigma' | 'snr';
  pt: number;
  ptUnit: string;
  sepGain: boolean;
  gt: number;
  gr: number;
  f: number;
  fUnit: string;
  rcsPreset: string;
  sigma: number;
  sigmaUnit: string;
  R: number;
  RUnit: string;
  noiseMode: 'nf' | 'ts';
  nf: number;
  ts: number;
  bwMode: 'bw' | 'tau';
  bw: number;
  bwUnit: string;
  tau: number;
  tauUnit: string;
  loss: number;
  det: 'snr' | 'pdpfa';
  /** Detection SNR after integration (dB): the requirement, or the SNR at R when solved */
  snr: number;
  /** The last typed SNR requirement, restored when the requirement goes back to a typed SNR */
  snrReq: number;
  pd: number;
  pfa: number;
  integ: Integration;
  n: number;
}

export const defaults = (): RadarState => ({
  solveFor: 'R',
  pt: 25e3,
  ptUnit: 'kW',
  sepGain: false,
  gt: 30,
  gr: 30,
  f: 9.41e9,
  fUnit: 'GHz',
  rcsPreset: 'small-aircraft',
  sigma: 1,
  sigmaUnit: 'm²',
  R: 10.62e3,
  RUnit: 'km',
  noiseMode: 'nf',
  nf: 5,
  ts: 917,
  bwMode: 'tau',
  bw: 1e6,
  bwUnit: 'MHz',
  tau: 1e-6,
  tauUnit: 'µs',
  loss: 6,
  det: 'snr',
  snr: 13,
  snrReq: 13,
  pd: 0.9,
  pfa: 1e-6,
  integ: 'none',
  n: 1,
});

const LIM = { R: [1, 1e10], pt: [1e-6, 1e10], sigma: [1e-10, 1e8], snr: [-500, 700] } as const;
const showPdPfa = (r: Record<string, unknown>) => r.det === 'pdpfa' || r.integ === 'noncoherent';

const fields: FieldSpec[] = [
  {
    kind: 'section',
    title: 'Radar',
    fields: [
      { kind: 'number', key: 'pt', symbol: 'P_t', label: 'Peak transmit power', units: U_PWR, unitKey: 'ptUnit', solvable: true, min: LIM.pt[0], max: LIM.pt[1], help: 'Peak power during the pulse, at the antenna port. For an FMCW or CW radar use the continuous power and the observation time as the pulse width.' },
      { kind: 'toggle', key: 'sepGain', label: 'Separate Rx antenna', on: 'Yes', off: 'No', help: 'Off: one antenna transmits and receives (G_t = G_r = G). On: give the receive gain separately.' },
      { kind: 'number', key: 'gt', symbol: 'G_t', label: 'Antenna gain', suffix: 'dBi', min: -30, max: 80, help: 'Gain toward the target (beam peak for a target on boresight).' },
      { kind: 'number', key: 'gr', symbol: 'G_r', label: 'Rx antenna gain', suffix: 'dBi', min: -30, max: 80, visible: (_s, r) => !!r.sepGain },
      { kind: 'number', key: 'f', symbol: 'f', label: 'Frequency', units: { ...U_FREQ, THz: 1e12 }, unitKey: 'fUnit', min: 1e6, max: 1e12, limitNote: 'The range equation with a fixed antenna gain covers radars from HF (a few MHz) to sub-millimetre waves (1 THz).' },
    ],
  },
  {
    kind: 'section',
    title: 'Target',
    fields: [
      {
        kind: 'select',
        key: 'rcsPreset',
        label: 'Target type',
        options: [{ value: 'custom', label: 'Custom σ' }, ...RCS_PRESETS.map((p) => ({ value: p.id, label: p.label }))],
        apply: (v: string, s) => {
          const p = RCS_PRESETS.find((x) => x.id === v);
          if (!p) return;
          s.sigma = p.sigma;
          s.sigmaUnit = p.sigma < 1e-2 ? 'cm²' : 'm²';
          // a preset fixes σ: if σ was the unknown, go back to the range
          if (s.solveFor === 'sigma') s.solveFor = 'R';
        },
        help: 'Typical cross sections at microwave frequencies, from the table in O’Donnell’s MIT Lincoln Laboratory radar lecture (adapted from Skolnik). Real targets fluctuate by 10–20 dB with aspect and frequency.',
      },
      { kind: 'number', key: 'sigma', symbol: 'σ', label: 'Radar cross section', units: U_RCS, unitKey: 'sigmaUnit', solvable: true, min: LIM.sigma[0], max: LIM.sigma[1], help: 'Area of an isotropic reflector that would return the same power. 1 m² ≈ a person or a small aircraft; a metal sphere of radius a has πa² when a ≫ λ.' },
      { kind: 'number', key: 'R', symbol: 'R', label: 'Range', units: U_RANGE, unitKey: 'RUnit', solvable: true, min: LIM.R[0], max: LIM.R[1], help: 'Distance to the target. Solved: the maximum range at which the detection SNR is reached.' },
    ],
  },
  {
    kind: 'section',
    title: 'Receiver',
    fields: [
      { kind: 'select', key: 'noiseMode', label: 'Noise given as', options: [{ value: 'nf', label: 'Noise figure' }, { value: 'ts', label: 'System temperature' }], help: 'Noise figure F: system noise k·T₀·F·B with T₀ = 290 K (antenna at 290 K). System temperature T_s: antenna, line and receiver noise referred to the antenna port.' },
      { kind: 'number', key: 'nf', symbol: 'F_n', label: 'Noise figure', suffix: 'dB', min: 0, max: 40, visible: (_s, r) => r.noiseMode !== 'ts' },
      { kind: 'number', key: 'ts', symbol: 'T_s', label: 'System temperature', suffix: 'K', min: 1, max: 1e6, visible: (_s, r) => r.noiseMode === 'ts', limitNote: 'Even a cryogenic receiver looking at cold sky has a few kelvin of system noise; 10⁶ K is far beyond any receiver.' },
      { kind: 'select', key: 'bwMode', label: 'Bandwidth from', options: [{ value: 'tau', label: 'Pulse width (B = 1/τ)' }, { value: 'bw', label: 'Noise bandwidth' }], help: 'A matched filter has a noise bandwidth about 1/τ, so SNR = pulse energy / noise density. A compressed pulse uses its uncompressed length τ (the compression gain is then included).' },
      { kind: 'number', key: 'tau', symbol: 'τ', label: 'Pulse width', units: U_TAU, unitKey: 'tauUnit', min: 1e-12, max: 10, visible: (_s, r) => r.bwMode === 'tau', help: 'Transmitted pulse length (before compression), or the coherent observation time of a CW / FMCW chirp.' },
      { kind: 'number', key: 'bw', symbol: 'B', label: 'Noise bandwidth', units: U_BW, unitKey: 'bwUnit', min: 1e-3, max: 1e11, visible: (_s, r) => r.bwMode !== 'tau' },
      { kind: 'number', key: 'loss', symbol: 'L_s', label: 'System losses', suffix: 'dB', min: 0, max: 100, help: 'Transmit and receive line losses, radome, beam-shape and processing losses, atmospheric loss over the path. 5–10 dB is common for a first estimate.' },
    ],
  },
  {
    kind: 'section',
    title: 'Detection',
    fields: [
      { kind: 'select', key: 'det', label: 'Requirement', options: [{ value: 'snr', label: 'SNR' }, { value: 'pdpfa', label: 'P_d and P_fa (Albersheim)' }], apply: (v: string, s) => { if (v === 'snr' && Number.isFinite(s.snrReq)) s.snr = s.snrReq; }, help: 'Enter the SNR the detector needs, or let Albersheim’s equation find it from the probabilities of detection and false alarm (steady target, envelope detector).' },
      {
        kind: 'number',
        key: 'snr',
        symbol: 'SNR',
        label: 'Detection SNR',
        suffix: 'dB',
        solvable: true,
        min: LIM.snr[0],
        max: LIM.snr[1],
        // With P_d/P_fa the requirement comes from Albersheim, not from this box: after "SNR at a range" the box holds the
        // achieved SNR, so solving R, P_t or σ from there aims at the requirement instead (harness round-trip flag, kept).
        solvedWhen: (_s, r) => r.solveFor === 'snr' || r.det === 'pdpfa',
        onSolve: (_s, r) => (r.solveFor = 'snr'),
        onUnsolve: (_s, r) => {
          if (r.det === 'pdpfa') r.det = 'snr';
          if (r.solveFor === 'snr') r.solveFor = 'R';
          // the box held a computed SNR (Albersheim or the SNR at R): give back the requirement typed before
          if (Number.isFinite(r.snrReq)) r.snr = r.snrReq;
        },
        help: 'Single-pulse-equivalent SNR at the detector after integration. As a requirement 13 dB gives P_d = 0.9 at P_fa = 10⁻⁶ for a steady target. Solved: the SNR reached at the range R.',
      },
      { kind: 'number', key: 'pd', symbol: 'P_d', label: 'Probability of detection', min: 0.001, max: 0.9999, visible: (_s, r) => showPdPfa(r) },
      { kind: 'number', key: 'pfa', symbol: 'P_fa', label: 'False-alarm probability', min: 1e-15, max: 0.1, visible: (_s, r) => showPdPfa(r) },
      { kind: 'select', key: 'integ', label: 'Pulse integration', options: [{ value: 'none', label: 'None (single pulse)' }, { value: 'coherent', label: 'Coherent (×N)' }, { value: 'noncoherent', label: 'Non-coherent (Albersheim)' }], help: 'Coherent integration (Doppler FFT, chirp sequence) adds N pulses in phase: N times the SNR. Non-coherent (after the envelope detector) gains less; its gain is taken from Albersheim’s equation at the P_d and P_fa below.' },
      { kind: 'number', key: 'n', symbol: 'N', label: 'Pulses integrated', integer: true, min: 1, max: 1e6, visible: (_s, r) => r.integ !== 'none' },
    ],
  },
];

const NAME: Record<string, string> = { pt: 'Peak transmit power', gt: 'Antenna gain', gr: 'Rx antenna gain', f: 'Frequency', sigma: 'Radar cross section', R: 'Range', nf: 'Noise figure', ts: 'System temperature', bw: 'Noise bandwidth', tau: 'Pulse width', loss: 'System losses', snr: 'Detection SNR', pd: 'Probability of detection', pfa: 'False-alarm probability', n: 'Pulses integrated' };

export const fmtR = (m: number) => (m < 1e3 ? si(m, 'm', 4) : m < 1e8 ? `${+(m / 1e3).toPrecision(4)} km` : `${(m / 1e3).toExponential(3)} km`);
const fmtDb = (x: number, u = 'dB') => `${x.toFixed(2)} ${u}`.replace('-', '−');
export const fmtSigma = (s: number) => (s >= 0.01 && s < 1e5 ? `${+s.toPrecision(4)} m²` : `${s.toExponential(3)} m²`);
const fmtP = (w: number) => (w >= 1e-15 && w < 1e15 ? si(w, 'W', 4) : `${w.toExponential(3)} W`);

const RE_TXT = 'The echo power falls with the fourth power of the range: the transmitted wave spreads over a sphere on the way out, and the reflected wave spreads again on the way back. The single-pulse SNR is';
const RE_EQ = { eq: 'SNR = P_t G_t G_r λ² σ / ((4π)³ R⁴ k T_s B L_s)' };

export function compute(st: RadarState): CalcReport {
  try {
    return run(st);
  } catch (err) {
    return errorReport(ID, err);
  }
}

function run(st: RadarState): CalcReport {
  for (const k of ['pt', 'gt', 'gr', 'f', 'sigma', 'R', 'nf', 'ts', 'bw', 'tau', 'loss', 'snr', 'pd', 'pfa', 'n'] as const) {
    if (typeof st[k] !== 'number' || !Number.isFinite(st[k])) throw new InputError(`${NAME[k]} is not a number.`, [`${NAME[k]} needs a finite number, such as 25k, 30 or 1u.`]);
  }
  if (!['R', 'pt', 'sigma', 'snr'].includes(st.solveFor)) throw new InputError(`Unknown solve-for choice "${String(st.solveFor)}".`, ['Choose the range, the transmit power, the cross section or the SNR as the unknown.']);
  if (!['none', 'coherent', 'noncoherent'].includes(st.integ)) throw new InputError(`Unknown integration choice "${String(st.integ)}".`, ['Choose none, coherent or non-coherent integration.']);
  const s: RadarState = { ...st };
  const pos = (k: 'pt' | 'f' | 'sigma' | 'R' | 'ts' | 'bw' | 'tau', why: string) => {
    if (s.solveFor !== k && !(s[k] > 0)) throw new InputError(`${NAME[k]} must be more than 0.`, [why]);
  };
  pos('pt', 'Without transmitted power there is no echo. Enter the peak power, such as 25 kW.');
  pos('f', 'The wavelength sets how much of the echo the antenna collects. Enter the radar frequency, such as 9.41 GHz.');
  pos('sigma', 'A target with no cross section reflects nothing. Enter a cross section, such as 1 m² for a small aircraft.');
  pos('R', 'Enter the distance to the target.');
  if (s.noiseMode === 'ts') pos('ts', 'Every receiver adds noise: enter the system temperature, such as 500 K.');
  if (s.bwMode === 'tau') pos('tau', 'Enter the pulse width, such as 1 µs.');
  else pos('bw', 'Enter the receiver noise bandwidth, such as 1 MHz.');
  if (s.loss < 0) throw new InputError('System losses cannot be negative.', ['Losses are entered as positive dB; 0 dB means an ideal radar.']);
  if (s.nf < 0) throw new InputError('Noise figure cannot be negative.', ['A noise figure of 0 dB is a noiseless receiver; real ones are 1–10 dB.']);
  if (!(s.n >= 1) || !Number.isInteger(s.n)) throw new InputError('Pulses integrated must be a whole number of at least 1.', ['N counts the pulses added together before the detection decision.']);
  const usesPd = s.det === 'pdpfa' || s.integ === 'noncoherent';
  if (usesPd && !(s.pd > 0 && s.pd < 1)) throw new InputError('Probability of detection must be between 0 and 1.', ['P_d is the chance that a target present is detected, for example 0.9.']);
  if (usesPd && !(s.pfa > 0 && s.pfa < 1)) throw new InputError('False-alarm probability must be between 0 and 1.', ['P_fa is the chance that noise alone crosses the threshold in one test, for example 10⁻⁶.']);
  if (usesPd && s.pd <= s.pfa) throw new InputError(`The probability of detection (${s.pd}) must be larger than the false-alarm probability (${s.pfa}).`, ['A detector that finds the target no more often than it is fooled by noise alone needs no signal at all; Albersheim’s fit is meaningless there.', 'Enter a P_d such as 0.9 and a P_fa such as 10⁻⁶.']);

  const lambda = C_LIGHT / s.f;
  const gt = undb(s.gt);
  const gr = undb(s.sepGain ? s.gr : s.gt);
  const ts = s.noiseMode === 'ts' ? s.ts : T0 * undb(s.nf);
  const b = s.bwMode === 'tau' ? 1 / s.tau : s.bw;
  const L = undb(s.loss);
  const nInt = s.integ === 'none' ? 1 : s.n;
  const gInt = integrationGain(s.integ, nInt, s.pd, s.pfa);
  if (!(gInt > 0) || !Number.isFinite(gInt)) throw new InputError('These probabilities are outside what Albersheim’s equation can handle.', ['The fit needs A + 0.12AB + 1.7B > 0, which fails for a very low P_d with a high P_fa. Use P_d ≥ 0.1 and P_fa ≤ 10⁻³, where it is accurate to about 0.2 dB.']);
  const snrPd = s.det === 'pdpfa' ? albersheim(s.pd, s.pfa, 1) : NaN;
  if (s.det === 'pdpfa' && !Number.isFinite(snrPd)) throw new InputError('These probabilities are outside what Albersheim’s equation can handle.', ['The fit needs A + 0.12AB + 1.7B > 0, which fails for a very low P_d with a high P_fa. Use P_d ≥ 0.1 and P_fa ≤ 10⁻³, where it is accurate to about 0.2 dB.']);
  // the requirement (dB, after integration); null when SNR itself is the unknown and no P_d/P_fa is given
  const req: number | null = s.det === 'pdpfa' ? snrPd : s.solveFor === 'snr' ? null : s.snr;
  const p = { pt: s.pt, gt, gr, f: s.f, sigma: s.sigma, ts, b, loss: L };
  const fail = (msg: string, why: string, fix: string) => failReport(ID, msg, [RE_TXT, RE_EQ, why, fix], { solveFor: s.solveFor });

  if (s.solveFor !== 'snr') {
    const snr1Need = undb(req!) / gInt; // linear single-pulse SNR needed
    const k = s.solveFor;
    let v: number;
    if (k === 'R') v = (radarConstant(p) / snr1Need) ** 0.25;
    else {
      const unit = { ...p, [k]: 1 };
      v = (snr1Need * s.R ** 4) / radarConstant(unit);
    }
    const [lo, hi] = LIM[k];
    if (!(v >= lo * (1 - 1e-12) && v <= hi * (1 + 1e-12))) {
      const shown = k === 'R' ? fmtR(v) : k === 'pt' ? fmtP(v) : fmtSigma(v);
      const lim = v > hi ? (k === 'R' ? '10⁷ km' : k === 'pt' ? '10 GW' : '10⁸ m²') : k === 'R' ? '1 m' : k === 'pt' ? '1 µW' : '10⁻¹⁰ m²';
      return fail(`The ${NAME[k].toLowerCase()} would have to be ${shown}, ${v > hi ? 'more' : 'less'} than this calculator accepts (${lim}).`, k === 'R' ? 'Every 12 dB of SNR is a factor of 2 in range, so an extreme power, gain or cross section quickly runs the range off the scale.' : `The ${NAME[k].toLowerCase()} needed grows with the fourth power of the range.`, `To fix it, check the units of the power, the bandwidth or pulse width and the ${k === 'R' ? 'cross section' : 'range'}, or the SNR requirement.`);
    }
    s[k] = Math.min(Math.max(v, lo), hi);
  }
  const pp = { ...p, pt: s.pt, sigma: s.sigma };
  const snr1 = radarConstant(pp) / s.R ** 4;
  const snrInt = snr1 * gInt;
  const snrIntDb = db(snrInt);
  if (s.solveFor === 'snr') {
    if (!(snrIntDb >= LIM.snr[0] && snrIntDb <= LIM.snr[1])) return fail(`The SNR at this range (${snrIntDb.toExponential(3)} dB) is outside the range this calculator shows.`, 'Such a value means the inputs are far from any real radar.', 'Check the units of the power, the range and the bandwidth.');
    s.snr = snrIntDb;
  } else if (s.det === 'pdpfa') s.snr = snrPd;
  const rMax = req != null ? (radarConstant(pp) / (undb(req) / gInt)) ** 0.25 : null;
  // P_d at R from Albersheim: single-pulse SNR with N non-coherent pulses, or the coherently integrated SNR as one pulse
  const pdR = s.det === 'pdpfa' ? (s.integ === 'noncoherent' ? albersheimPd(db(snr1), s.pfa, nInt) : albersheimPd(snrIntDb, s.pfa, 1)) : null;

  const warnings: string[] = [];
  const notes: string[] = [];
  const item = (key: string, label: string, value: number | null, unit: string, display: string, extra: Partial<ResultItem> = {}): ResultItem => ({ key, label, value, unit, display, ...extra });
  const solved = s.solveFor;
  const results: ResultItem[] = [];
  const noiseW = K_B * ts * b;
  const prW = (s.pt * gt * gr * lambda * lambda * s.sigma) / ((4 * Math.PI) ** 3 * s.R ** 4 * L);
  if (solved === 'R') results.push(item('R', 'Maximum range', s.R, 'm', fmtR(s.R), { symbol: 'R_max', primary: true, solved: true, note: `${+(s.R / 1852).toPrecision(4)} nmi for SNR ${fmtDb(req!)}` }));
  if (solved === 'pt') results.push(item('pt', NAME.pt, s.pt, 'W', fmtP(s.pt), { symbol: 'P_t', primary: true, solved: true, note: `${fmtDb(db(s.pt / 1e-3), 'dBm')} for ${fmtR(s.R)}` }));
  if (solved === 'sigma') results.push(item('sigma', 'Smallest detectable σ', s.sigma, 'm²', fmtSigma(s.sigma), { symbol: 'σ_min', primary: true, solved: true, note: `${fmtDb(db(s.sigma), 'dBsm')} at ${fmtR(s.R)}` }));
  results.push(item('snr', solved === 'snr' ? 'SNR at the range' : 'Detection SNR', s.snr, 'dB', fmtDb(s.snr), { symbol: 'SNR', primary: true, solved: solved === 'snr' || s.det === 'pdpfa', note: solved === 'snr' ? `after integration, at ${fmtR(s.R)}` : s.det === 'pdpfa' ? `needed for P_d ${s.pd}, P_fa ${s.pfa.toExponential(0)} (Albersheim)` : 'required' }));
  if (solved === 'snr' && rMax != null) results.push(item('rMax', 'Maximum range', rMax, 'm', fmtR(rMax), { symbol: 'R_max', primary: true, tone: rMax >= s.R ? 'pass' : 'fail', note: `for the required ${fmtDb(req!)}` }));
  if (solved !== 'R' && solved !== 'snr' && rMax != null) results.push(item('rMax', 'Maximum range', rMax, 'm', fmtR(rMax), { symbol: 'R_max', group: 'Detection' }));
  if (pdR != null && s.det === 'pdpfa') results.push(item('pdR', 'Detection probability at R', Math.min(Math.max(pdR, 0), 1), '', pdR > 0.9999 ? '> 0.9999' : pdR < 1e-4 ? '< 0.0001' : pdR.toFixed(4), { symbol: 'P_d(R)', primary: solved === 'snr', group: solved === 'snr' ? undefined : 'Detection', note: 'Albersheim, inverted' }));
  results.push(
    item('snr1', 'Single-pulse SNR at R', db(snr1), 'dB', fmtDb(db(snr1)), { symbol: 'SNR₁', primary: true, note: nInt > 1 ? `+ ${fmtDb(db(gInt))} from ${nInt} pulses` : 'no integration' }),
    item('gInt', 'Integration gain', db(gInt), 'dB', fmtDb(db(gInt)), { symbol: 'G_i', group: 'Detection', note: s.integ === 'coherent' ? `N = ${nInt}, coherent` : s.integ === 'noncoherent' ? `N = ${nInt}, non-coherent (${(db(gInt) / Math.max(db(nInt), 1e-12)).toFixed(2)} × 10 log N)` : 'single pulse' }),
    item('snr1Need', 'Single-pulse SNR needed', req != null ? req - db(gInt) : null, 'dB', req != null ? fmtDb(req - db(gInt)) : '—', { symbol: 'SNR₁,req', group: 'Detection' }),
    item('lambda', 'Wavelength', lambda, 'm', si(lambda, 'm', 4), { symbol: 'λ', group: 'Radar' }),
    item('eirp', 'Peak EIRP', s.pt * gt, 'W', `${fmtP(s.pt * gt)} (${fmtDb(db((s.pt * gt) / 1e-3), 'dBm')})`, { symbol: 'P_t G_t', group: 'Radar' }),
    item('sigmaDb', 'Cross section', db(s.sigma), 'dBsm', fmtDb(db(s.sigma), 'dBsm'), { symbol: 'σ', group: 'Radar' }),
    item('prx', 'Echo power at R', prW, 'W', `${fmtDb(db(prW / 1e-3), 'dBm')}`, { symbol: 'P_r', group: 'Receiver', note: fmtP(prW) }),
    item('ts', 'System noise temperature', ts, 'K', `${+ts.toPrecision(4)} K`, { symbol: 'T_s', group: 'Receiver', note: s.noiseMode === 'nf' ? `T₀ × F, F = ${s.nf} dB` : 'given' }),
    item('bwEff', 'Noise bandwidth', b, 'Hz', si(b, 'Hz', 4), { symbol: 'B', group: 'Receiver', note: s.bwMode === 'tau' ? '1/τ, matched filter' : 'given' }),
    item('noise', 'Noise power', noiseW, 'W', fmtDb(db(noiseW / 1e-3), 'dBm'), { symbol: 'k T_s B', group: 'Receiver' }),
  );
  if (req != null) results.push(item('smin', 'Minimum detectable signal', noiseW * (undb(req) / gInt), 'W', fmtDb(db((noiseW * undb(req)) / gInt / 1e-3), 'dBm'), { symbol: 'S_min', group: 'Receiver', note: 'per pulse, at the threshold' }));

  // ── validity
  if (usesPd) {
    if (s.pd < 0.1 || s.pd > 0.9) warnings.push(`P_d = ${s.pd} is outside 0.1–0.9, where Albersheim’s equation is accurate to about 0.2 dB: treat the required SNR as approximate.`);
    if (s.pfa < 1e-7 || s.pfa > 1e-3) warnings.push(`P_fa = ${s.pfa.toExponential(1)} is outside 10⁻⁷–10⁻³, the stated range of Albersheim’s equation: the required SNR may be off by more than 0.2 dB.`);
    if (s.integ === 'noncoherent' && nInt > 8096) warnings.push(`Albersheim’s fit is stated for up to 8096 pulses (here ${nInt}).`);
  }
  if (s.integ === 'coherent' && nInt > 1) notes.push('Coherent integration assumes the echo phase stays constant over the N pulses (no range or Doppler walk); the gain is then exactly N.');
  if (s.bwMode === 'tau' && s.R < (C_LIGHT * s.tau) / 2) {
    const eclipse = `cτ/2 = ${fmtR((C_LIGHT * s.tau) / 2)}`;
    // a shared antenna cannot receive while it transmits; separate antennas can (CW / FMCW), but a pulsed radar usually blanks its receiver anyway
    if (!s.sepGain) warnings.push(`The target at ${fmtR(s.R)} is closer than half the pulse length (${eclipse}): a monostatic pulsed radar is still transmitting when the echo returns (eclipsing). Use a shorter pulse.`);
    else notes.push(`The target is closer than half the pulse length (${eclipse}). With separate antennas a CW or FMCW radar receives while it transmits (τ is then the observation time); a pulsed radar that blanks its receiver during the pulse would be blind here.`);
  }
  if (s.f < 30e6) notes.push('Below 30 MHz the target’s cross section depends strongly on its resonances and the path on the ionosphere; the free-space range equation is only a starting point.');
  notes.push(
    'Free space and a steady (Swerling 0) target on the beam axis: no multipath, ground reflection, clutter or jamming. A fluctuating target needs several dB more SNR for the same P_d.',
    'The SNR is single-pulse-equivalent after integration; losses (L_s) include everything between the transmitter and the detector.',
  );
  const report: CalcReport = { calc: ID, ok: true, solveFor: solved, results, graphs: [], tables: [], warnings, notes };
  if (req != null) {
    const okDet = snrIntDb >= req - 1e-9;
    report.status = okDet ? { text: 'DETECTED', tone: 'pass' } : { text: 'BELOW THRESHOLD', tone: 'fail' };
  }
  report.summary = `${si(s.f, 'Hz', 4)} · ${fmtP(s.pt)} peak · G ${s.gt} dBi · σ ${fmtSigma(s.sigma)} · ${s.integ === 'none' ? 'single pulse' : `${nInt} pulses ${s.integ}`}`;
  report.details = { snr1: db(snr1), snrInt: snrIntDb, req, gInt: db(gInt), rMax, lambda, ts, b, prW, pd: pdR, R: s.R, pt: s.pt, sigma: s.sigma };
  report.graphs = graphs(s, pp, gInt, req, rMax);
  return report;
}

function logspace(a: number, b: number, n: number): number[] {
  return Array.from({ length: n }, (_, i) => a * (b / a) ** (i / (n - 1)));
}

function graphs(s: RadarState, p: Parameters<typeof radarConstant>[0], gInt: number, req: number | null, rMax: number | null): GraphSpec[] {
  const Kc = radarConstant(p);
  const r0 = Math.max(1, Math.min(s.R, rMax ?? s.R) / 10);
  const r1 = Math.max(s.R, rMax ?? s.R) * 4;
  const rs = [...logspace(r0, r1, 200), s.R].sort((a, b) => a - b);
  const km = (r: number) => r / 1e3;
  const series: NonNullable<GraphSpec['series']> = [{ label: gInt > 1 ? `after ${s.n} pulses` : 'SNR', x: rs.map(km), y: rs.map((r) => db((Kc * gInt) / r ** 4)), width: 2.2 }];
  if (gInt > 1) series.push({ label: 'single pulse', x: rs.map(km), y: rs.map((r) => db(Kc / r ** 4)), width: 1.4, color: '#9a8f7a', dash: [5, 4] });
  const out: GraphSpec[] = [
    {
      id: 'snr-vs-range',
      title: 'SNR vs range',
      x: { label: 'Range', unit: 'km', log: true },
      y: [{ id: 's', label: 'SNR', unit: 'dB' }],
      series,
      hlines: req != null ? [{ value: req, label: `threshold ${req.toFixed(1)} dB`, color: '#8b1e1e', dash: [5, 4] }] : [],
      vlines: [{ value: km(s.R), label: `R = ${fmtR(s.R)}`, color: '#9a8f7a' }, ...(rMax != null && Math.abs(rMax / s.R - 1) > 1e-6 ? [{ value: km(rMax), label: `R_max = ${fmtR(rMax)}`, color: '#8b1e1e', dash: [2, 4] }] : [])],
      markers: [{ x: km(s.R), y: db((Kc * gInt) / s.R ** 4), label: `${db((Kc * gInt) / s.R ** 4).toFixed(1)} dB` }],
    },
  ];
  if (req != null) {
    const sg = logspace(1e-5, 1e4, 181);
    const rOf = (sig: number) => ((Kc / s.sigma) * sig * gInt / undb(req)) ** 0.25;
    out.push({
      id: 'range-vs-rcs',
      title: 'Maximum range vs cross section',
      subtitle: `R ∝ σ^¼ · SNR ${req.toFixed(1)} dB`,
      x: { label: 'Radar cross section', unit: 'm²', log: true },
      y: [{ id: 'r', label: 'Maximum range', unit: 'km' }],
      series: [{ label: 'R_max', x: sg, y: sg.map((x) => km(rOf(x))), width: 2.2 }],
      markers: [{ x: s.sigma, y: km(rOf(s.sigma)), label: fmtSigma(s.sigma) }],
    });
  }
  return out;
}

export const def: CalcDef<RadarState> = {
  id: ID,
  version: '0.1.0',
  method: 'Monostatic radar equation SNR = P_t G_t G_r λ² σ / ((4π)³ R⁴ k T_s B L_s) (Skolnik, Introduction to Radar Systems, 3rd ed., ch. 2; Richards, Fundamentals of Radar Signal Processing, ch. 2) with T_s = 290 K × F or a given system temperature, B = 1/τ for a matched filter, coherent integration gain N, and Albersheim’s equation (Proc. IEEE 1981) for the SNR needed at P_d, P_fa and for non-coherent integration. Range, power, cross section and SNR solve in closed form.',
  fields,
  defaults,
  solve: {
    default: 'R',
    analysis: 'snr',
    options: [
      { key: 'R', label: 'Maximum range for the detection SNR' },
      { key: 'pt', label: 'Transmit power for a range' },
      { key: 'sigma', label: 'Smallest cross section at a range' },
      { key: 'snr', label: 'SNR at a range' },
    ],
  },
  compute,
  controls: { snrReq: (raw) => Number(raw) },
  sync: (s) => {
    // remember the SNR the user typed as a requirement (the box shows computed values in the other modes)
    if (s.det === 'snr' && s.solveFor !== 'snr' && Number.isFinite(s.snr)) s.snrReq = s.snr;
    const p = RCS_PRESETS.find((x) => x.id === s.rcsPreset);
    if (p && Math.abs(p.sigma - s.sigma) > 1e-12 * p.sigma) s.rcsPreset = 'custom';
  },
  examples: [
    { id: 'xband-marine', label: 'X-band 25 kW marine radar, 1 µs pulse: range on a 1 m² target', state: defaults() },
    { id: 'sband-pdpfa', label: 'S-band 1 MW surveillance, P_d 0.9 / P_fa 10⁻⁶, 10 pulses non-coherent, airliner', state: { ...defaults(), solveFor: 'R', pt: 1e6, ptUnit: 'MW', sepGain: false, gt: 34, f: 2.8e9, rcsPreset: 'airliner', sigma: 40, sigmaUnit: 'm²', noiseMode: 'nf', nf: 4, bwMode: 'tau', tau: 1e-6, tauUnit: 'µs', loss: 8, det: 'pdpfa', pd: 0.9, pfa: 1e-6, integ: 'noncoherent', n: 10 } },
    { id: 'auto-77', label: '77 GHz automotive radar: pedestrian, 128 chirps of 50 µs coherent', state: { ...defaults(), solveFor: 'R', pt: 10e-3, ptUnit: 'mW', sepGain: true, gt: 12, gr: 15, f: 77e9, rcsPreset: 'man', sigma: 1, sigmaUnit: 'm²', noiseMode: 'nf', nf: 12, bwMode: 'tau', tau: 50e-6, tauUnit: 'µs', loss: 4, det: 'snr', snr: 13, integ: 'coherent', n: 128 } },
    { id: 'solve-pt', label: 'Solve: power for a 1 m² target at 100 km, S-band, 20 pulses coherent', state: { ...defaults(), solveFor: 'pt', R: 100e3, RUnit: 'km', f: 3e9, gt: 35, sepGain: false, rcsPreset: 'small-aircraft', sigma: 1, sigmaUnit: 'm²', noiseMode: 'ts', ts: 500, bwMode: 'bw', bw: 1e6, bwUnit: 'MHz', loss: 6, det: 'snr', snr: 13, integ: 'coherent', n: 20 } },
    { id: 'solve-sigma', label: 'Solve: smallest cross section at 20 km for the marine radar', state: { ...defaults(), solveFor: 'sigma', R: 20e3, RUnit: 'km', rcsPreset: 'custom' } },
    { id: 'bird-snr', label: 'SNR and P_d of a large bird at 5 km (marine radar, P_d/P_fa)', state: { ...defaults(), solveFor: 'snr', R: 5e3, RUnit: 'km', rcsPreset: 'bird-large', sigma: 0.01, sigmaUnit: 'cm²', det: 'pdpfa', pd: 0.9, pfa: 1e-6, integ: 'none', n: 1 } },
  ],
};
