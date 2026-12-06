/** RF Link Budget (Standard) — calculator definition: inputs, solve-for, report. DOM-free. */

import { type CalcDef, type CalcReport, type ErrorDetailItem, type GraphSpec, type ResultItem, type TableSpec, InputError, errorReport, failReport } from '@/core/calc/types';
import type { FieldSpec } from '@/core/form/form';
import { si } from '@/core/units';
import { U_FREQ } from '@/core/unitsets';
import { type Budget, type BudgetIn, C0, type PathModel, type PathParams, allowedPathLoss, budget, crossover, dbmToW, fspl, lastPeak, pathDistance, pathLoss, radioHorizon } from './model';

export const ID = 'rf/link-budget';

export type SolveFor = 'margin' | 'd' | 'pt' | 'gt' | 'gr';

export interface LinkState {
  solveFor: SolveFor;
  pt: number;
  ltx: number;
  gt: number;
  f: number;
  fUnit: string;
  d: number;
  dUnit: string;
  model: PathModel;
  n: number;
  d0: number;
  d0Unit: string;
  ht: number;
  htUnit: string;
  hr: number;
  hrUnit: string;
  lpol: number;
  lbody: number;
  latm: number;
  lo: number;
  gr: number;
  lrx: number;
  nf: number;
  B: number;
  BUnit: string;
  snrReq: number;
  margin: number;
  mReq: number;
}

export const defaults = (): LinkState => ({
  solveFor: 'margin',
  pt: 20,
  ltx: 1.5,
  gt: 14,
  f: 2.44e9,
  fUnit: 'GHz',
  d: 2000,
  dUnit: 'km',
  model: 'fs',
  n: 3,
  d0: 100,
  d0Unit: 'm',
  ht: 30,
  htUnit: 'm',
  hr: 10,
  hrUnit: 'm',
  lpol: 0,
  lbody: 0,
  latm: 0.5,
  lo: 0,
  gr: 14,
  lrx: 1.5,
  nf: 6,
  B: 20e6,
  BUnit: 'MHz',
  snrReq: 10,
  margin: 23.25,
  mReq: 10,
});

/** Field limits; solved values must stay inside them. */
export const LIM = { pt: [-150, 100], g: [-60, 80], d: [1e-3, 1e9], f: [1e3, 3e12], margin: [-1e4, 1e4] } as const;
const U_DIST: Record<string, number> = { km: 1e3, m: 1, mm: 1e-3, mi: 1609.344, nmi: 1852, ft: 0.3048, Mm: 1e6 };
const U_H: Record<string, number> = { m: 1, ft: 0.3048, km: 1e3 };
const U_BW: Record<string, number> = { MHz: 1e6, kHz: 1e3, Hz: 1, GHz: 1e9, mHz: 1e-3 };
const MODELS: { value: PathModel; label: string }[] = [
  { value: 'fs', label: 'Free space (Friis)' },
  { value: 'logd', label: 'Log-distance, exponent n' },
  { value: 'pe', label: 'Plane earth (two-ray)' },
];
const MODEL_NAME: Record<PathModel, string> = { fs: 'free space', logd: 'log-distance', pe: 'plane earth' };

const solveBtn = (key: SolveFor) => ({ solvable: true, onSolve: (_s: unknown, r: Record<string, any>) => (r.solveFor = key), onUnsolve: (_s: unknown, r: Record<string, any>) => (r.solveFor = 'margin') });
const LOSS_NOTE = 'A loss is 0 dB or more; a negative loss would be a gain.';

const fields: FieldSpec[] = [
  {
    kind: 'section',
    title: 'Transmitter',
    fields: [
      { kind: 'number', key: 'pt', symbol: 'P_t', label: 'Tx power', suffix: 'dBm', min: LIM.pt[0], max: LIM.pt[1], ...solveBtn('pt'), help: 'Power at the transmitter output, in dBm (20 dBm = 100 mW, 30 dBm = 1 W). Click ◎ to find the power that gives the required margin.', limitNote: 'From −150 dBm (far below any real transmitter) to 100 dBm (10 MW).' },
      { kind: 'number', key: 'ltx', symbol: 'L_tx', label: 'Tx cable loss', suffix: 'dB', min: 0, max: 100, help: 'Feeder, connectors and filters between the transmitter and its antenna.', limitNote: LOSS_NOTE },
      { kind: 'number', key: 'gt', symbol: 'G_t', label: 'Tx gain', suffix: 'dBi', min: LIM.g[0], max: LIM.g[1], ...solveBtn('gt'), help: 'Peak gain over an isotropic antenna, pointed at the receiver (0 dBi isotropic, 2.15 dBi dipole). Click ◎ to find the gain needed.', limitNote: 'Antenna gains run from about −60 dBi (a tiny embedded antenna) to 80 dBi (a large dish).' },
    ],
  },
  {
    kind: 'section',
    title: 'Path',
    fields: [
      { kind: 'number', key: 'f', symbol: 'f', label: 'Frequency', units: U_FREQ, unitKey: 'fUnit', min: LIM.f[0], max: LIM.f[1], help: 'Carrier frequency. Free-space loss grows by 6 dB per doubling of f.', limitNote: 'Radio links run from about 1 kHz (VLF) to a few THz.' },
      { kind: 'number', key: 'd', symbol: 'd', label: 'Distance', units: U_DIST, unitKey: 'dUnit', unitFamily: 'none', min: LIM.d[0], max: LIM.d[1], ...solveBtn('d'), help: 'Path length between the antennas. Click ◎ to find the range at which the margin equals the required margin.', limitNote: 'From 1 mm to 1 million km (beyond the Moon); deep-space links need their own tools.' },
      {
        kind: 'select',
        key: 'model',
        label: 'Path-loss model',
        options: MODELS,
        // §5a: a law switch must land on a valid page; when the solve's target is unreachable with the new law
        // (the 38 000 km GEO power solve under plane earth needs > 100 dBm), go back to the analysis.
        apply: (_v, _s, r) => {
          if (r.solveFor !== 'margin' && !compute({ ...(r as LinkState) }).ok) r.solveFor = 'margin';
        },
        help: 'Free space: clear line of sight, no ground. Log-distance: loss grows as 10·n·log d beyond d₀ (cluttered paths). Plane earth: direct wave plus a ground reflection, 40 dB/decade beyond the crossover.',
      },
      { kind: 'number', key: 'n', symbol: 'n', label: 'Exponent', min: 1, max: 8, visible: (_s, r) => r.model === 'logd', help: '2 in free space, about 2.7–3.5 urban, 3–5 shadowed urban, 4–6 inside buildings (Rappaport Table 4.2).', limitNote: 'Measured exponents lie between about 1.6 (corridors) and 6 (obstructed buildings); 1 to 8 is accepted.' },
      { kind: 'number', key: 'd0', symbol: 'd₀', label: 'Ref. distance', units: U_DIST, unitKey: 'd0Unit', unitFamily: 'none', min: 1e-3, max: 1e6, visible: (_s, r) => r.model === 'logd', help: 'Close-in distance where the path is still free space (1 m indoors, 100 m–1 km for cells).', limitNote: 'The reference distance must be a real distance, 1 mm to 1000 km.' },
      { kind: 'number', key: 'ht', symbol: 'h_t', label: 'Tx height', units: U_H, unitKey: 'htUnit', unitFamily: 'none', min: 0.01, max: 1e4, visible: (_s, r) => r.model === 'pe', help: 'Height of the Tx antenna above flat, reflecting ground.', limitNote: 'From 1 cm to 10 km above the ground.' },
      { kind: 'number', key: 'hr', symbol: 'h_r', label: 'Rx height', units: U_H, unitKey: 'hrUnit', unitFamily: 'none', min: 0.01, max: 1e4, visible: (_s, r) => r.model === 'pe', help: 'Height of the Rx antenna above the ground.', limitNote: 'From 1 cm to 10 km above the ground.' },
    ],
  },
  {
    kind: 'section',
    title: 'Extra losses',
    collapsed: false,
    fields: [
      { kind: 'number', key: 'lpol', symbol: 'L_pol', label: 'Polarisation', suffix: 'dB', min: 0, max: 60, help: 'Polarisation mismatch: 0 dB matched, 3 dB linear to circular, 20 dB or more crossed linear.', limitNote: LOSS_NOTE },
      { kind: 'number', key: 'lbody', symbol: 'L_body', label: 'Body / hand', suffix: 'dB', min: 0, max: 60, help: 'Absorption by a head, hand or body near a handheld antenna (typically 3–10 dB).', limitNote: LOSS_NOTE },
      { kind: 'number', key: 'latm', symbol: 'L_atm', label: 'Rain & gas', suffix: 'dB', min: 0, max: 300, help: 'Total gas and rain loss over the whole path (not per km): see ITU-R P.676 and P.838 for values.', limitNote: LOSS_NOTE },
      { kind: 'number', key: 'lo', symbol: 'L_o', label: 'Other losses', suffix: 'dB', min: 0, max: 300, help: 'Pointing, radome, foliage, building penetration, diffraction (ITU-R P.526, P.530).', limitNote: LOSS_NOTE },
    ],
  },
  {
    kind: 'section',
    title: 'Receiver',
    fields: [
      { kind: 'number', key: 'gr', symbol: 'G_r', label: 'Rx gain', suffix: 'dBi', min: LIM.g[0], max: LIM.g[1], ...solveBtn('gr'), help: 'Peak gain of the receive antenna, pointed at the transmitter. Click ◎ to find the gain needed.', limitNote: 'Antenna gains run from about −60 dBi to 80 dBi.' },
      { kind: 'number', key: 'lrx', symbol: 'L_rx', label: 'Rx cable loss', suffix: 'dB', min: 0, max: 100, help: 'Feeder between the antenna and the receiver, counted as a plain loss (its own noise is not added to the noise figure).', limitNote: LOSS_NOTE },
      { kind: 'number', key: 'nf', symbol: 'NF', label: 'Noise figure', suffix: 'dB', min: 0, max: 60, help: 'Receiver noise figure at its input (1–3 dB for an LNA, 6–10 dB for a typical radio).', limitNote: 'A noise figure cannot be below 0 dB (a noiseless receiver); 60 dB is far beyond any real one.' },
      { kind: 'number', key: 'B', symbol: 'B', label: 'Bandwidth', units: U_BW, unitKey: 'BUnit', min: 1e-3, max: 1e11, help: 'Noise bandwidth of the receiver (about the channel or symbol rate bandwidth).', limitNote: 'From 1 mHz to 100 GHz.' },
      { kind: 'number', key: 'snrReq', symbol: 'SNR_req', label: 'SNR needed', suffix: 'dB', min: -60, max: 100, help: 'SNR the demodulator needs for the target error rate (negative for spread-spectrum such as LoRa).', limitNote: 'From −60 dB (deep spread spectrum) to 100 dB.' },
    ],
  },
  {
    kind: 'section',
    title: 'Margin',
    fields: [
      { kind: 'number', key: 'margin', symbol: 'M', label: 'Link margin', suffix: 'dB', output: true, min: LIM.margin[0], max: LIM.margin[1], help: 'Received power minus the sensitivity (= SNR − required SNR). Always calculated; in a solve it equals the required margin.' },
      { kind: 'number', key: 'mReq', symbol: 'M_req', label: 'Req. margin', suffix: 'dB', min: 0, max: 200, help: 'Fade margin the link must keep above the sensitivity (10 dB typical; about 20 dB for 99 % availability on a Rayleigh-fading path). The target of every ◎ solve.', limitNote: 'A required margin is 0 dB or more; 200 dB is far beyond any fade.' },
    ],
  },
];

const r2 = (x: number) => (Math.round(x * 100) / 100).toFixed(2).replace('-', '−');
const dB = (x: number, u = 'dB') => `${r2(x)} ${u}`;
/** Values beyond the SI prefixes in plain powers of ten ("7.544 × 10²⁹ m"). */
const SUP = '⁰¹²³⁴⁵⁶⁷⁸⁹';
const pow10 = (v: number, unit: string) => {
  const e = Math.floor(Math.log10(Math.abs(v)));
  const m = v / 10 ** e;
  return `${+m.toPrecision(4)} × 10${e < 0 ? '⁻' : ''}${String(Math.abs(e)).replace(/\d/g, (x) => SUP[+x])} ${unit}`;
};
const fmtD = (m: number) => (!Number.isFinite(m) ? '∞' : m >= 1e13 || (m > 0 && m < 1e-9) ? pow10(m, 'm') : m >= 1e3 ? `${+(m / 1e3).toPrecision(5)} km` : si(m, 'm', 4));
const fmtW = (dbm: number) => si(dbmToW(dbm), 'W', 3);
const NAME: Record<string, string> = { pt: 'Tx power', ltx: 'Tx cable loss', gt: 'Tx antenna gain', f: 'Frequency', d: 'Distance', n: 'Path-loss exponent', d0: 'Reference distance', ht: 'Tx antenna height', hr: 'Rx antenna height', lpol: 'Polarisation loss', lbody: 'Body loss', latm: 'Atmosphere loss', lo: 'Other losses', gr: 'Rx antenna gain', lrx: 'Rx cable loss', nf: 'Noise figure', B: 'Noise bandwidth', snrReq: 'Required SNR', mReq: 'Required margin' };
const BUDGET_IS = 'The link margin is what is left of the received power above the receiver sensitivity:';
const BUDGET_EQ = { eq: 'M = P_t − L_tx + G_t − L_path − L_extra + G_r − L_rx − (kT₀B + NF + SNR_req)' };

export function compute(st: LinkState): CalcReport {
  try {
    return run(st);
  } catch (err) {
    return errorReport(ID, err);
  }
}

const inputsOf = (s: LinkState): BudgetIn => ({ pt: s.pt, ltx: s.ltx, gt: s.gt, gr: s.gr, lrx: s.lrx, lpol: s.lpol, lbody: s.lbody, latm: s.latm, lo: s.lo, nf: s.nf, B: s.B, snrReq: s.snrReq });
export const pathOf = (s: LinkState): PathParams => ({ model: s.model, f: s.f, n: s.n, d0: s.d0, ht: s.ht, hr: s.hr });

function validate(s: LinkState): void {
  const keys = ['pt', 'ltx', 'gt', 'f', 'd', 'lpol', 'lbody', 'latm', 'lo', 'gr', 'lrx', 'nf', 'B', 'snrReq', 'mReq', ...(s.model === 'logd' ? ['n', 'd0'] : []), ...(s.model === 'pe' ? ['ht', 'hr'] : [])] as (keyof LinkState)[];
  for (const k of keys) {
    if (k === s.solveFor) continue;
    const v = s[k];
    if (typeof v !== 'number' || !Number.isFinite(v)) throw new InputError(`${NAME[k]} is not a number.`, [`${NAME[k]} needs a finite number, such as 20, 2.4G or 2k.`]);
  }
  if (!['fs', 'logd', 'pe'].includes(s.model)) throw new InputError('Choose a path-loss model.', ['Pick free space, log-distance or plane earth in the Path-loss model list.']);
  if (!(s.f > 0)) throw new InputError('Frequency must be more than 0.', ['The path loss depends on the wavelength; enter the carrier frequency, such as 2.44 GHz.']);
  if (s.solveFor !== 'd' && !(s.d > 0)) throw new InputError('Distance must be more than 0.', ['Enter the path length between the two antennas, such as 2 km.']);
  if (!(s.B > 0)) throw new InputError('Noise bandwidth must be more than 0.', ['The thermal noise is kT₀B: it needs the receiver’s noise bandwidth, such as 20 MHz.']);
  if (s.model === 'logd' && !(s.d0 > 0)) throw new InputError('Reference distance must be more than 0.', ['The log-distance law starts from the free-space loss at the reference distance d₀; enter it, such as 100 m.']);
  if (s.model === 'logd' && !(s.n > 0)) throw new InputError('Path-loss exponent must be more than 0.', ['The exponent says how fast the loss grows with distance: 2 in free space, 3 to 4 in towns.']);
  if (s.model === 'pe' && !(s.ht > 0 && s.hr > 0)) throw new InputError('Both antenna heights must be more than 0.', ['The plane-earth law depends on the product of the antenna heights above the ground: L = 40 log d − 20 log(h_t h_r). An antenna on the ground would receive nothing in this model.']);
  for (const k of ['ltx', 'lrx', 'lpol', 'lbody', 'latm', 'lo'] as const) if (!(s[k] >= 0)) throw new InputError(`${NAME[k]} cannot be negative.`, [LOSS_NOTE, 'Enter 0 dB to leave it out.']);
  if (!(s.nf >= 0)) throw new InputError('Noise figure cannot be negative.', ['A receiver always adds noise, so its noise figure is 0 dB (noiseless) or more.']);
  if (!(s.mReq >= 0)) throw new InputError('Required margin cannot be negative.', ['The required margin is the fade allowance above the sensitivity; enter 0 dB for none.']);
}

function run(st: LinkState): CalcReport {
  validate(st);
  const s: LinkState = { ...st };
  const x = inputsOf(s);
  const p = pathOf(s);
  const fail = (msg: string, detail: ErrorDetailItem[]) => failReport(ID, msg, detail, { solveFor: s.solveFor });
  const mr = s.mReq;
  // ── solve (closed-form: the budget is linear in P_t, G_t, G_r; the path law has an exact inverse)
  if (s.solveFor === 'd') {
    const L = allowedPathLoss(x, mr);
    const d = pathDistance(L, p);
    const lo = pathLoss(LIM.d[0], p);
    if (!(d >= LIM.d[0] * (1 - 1e-9)))
      return fail(`The link does not reach the required margin (${r2(mr)} dB) even at 1 mm: the budget leaves only ${r2(L)} dB for the path.`, [
        BUDGET_IS,
        BUDGET_EQ,
        `Even the shortest path this page accepts loses ${r2(lo)} dB, so no distance gives a margin of ${r2(mr)} dB. To fix it, raise the transmit power or the antenna gains, cut the losses or the noise, or ask for less margin.`,
      ]);
    if (!(d <= LIM.d[1] * (1 + 1e-9)))
      return fail(`The margin stays above the required ${r2(mr)} dB beyond 1 million km.`, [
        BUDGET_IS,
        BUDGET_EQ,
        `The budget allows ${r2(L)} dB of path loss, which this path law reaches only beyond 10⁹ m. Check the inputs (a gain or power typed in the wrong unit is the usual cause).`,
      ]);
    s.d = Math.min(Math.max(d, LIM.d[0]), LIM.d[1]);
  }
  let lPath = pathLoss(s.d, p);
  const b0 = budget(x, lPath);
  if (s.solveFor === 'pt' || s.solveFor === 'gt' || s.solveFor === 'gr') {
    const k = s.solveFor;
    const need = s[k] + (mr - b0.margin);
    const [lo, hi] = k === 'pt' ? LIM.pt : LIM.g;
    const name = k === 'pt' ? 'a Tx power' : k === 'gt' ? 'a Tx antenna gain' : 'an Rx antenna gain';
    const unit = k === 'pt' ? 'dBm' : 'dBi';
    if (!(need >= lo - 1e-9 && need <= hi + 1e-9))
      return fail(`The required margin (${r2(mr)} dB) would need ${name} of ${r2(need)} ${unit}, outside the range this calculator accepts (${String(lo).replace('-', '−')} to ${hi} ${unit}).`, [
        BUDGET_IS,
        BUDGET_EQ,
        `Every dB of ${k === 'pt' ? 'power' : 'gain'} adds a dB of margin, so the margin of ${r2(b0.margin)} dB at the entered value needs ${r2(mr - b0.margin)} dB more. To fix it, change the distance, the other gains or the losses, or the required margin.`,
      ]);
    s[k] = Math.min(Math.max(need, lo), hi);
  }
  const b = budget(inputsOf(s), lPath);
  s.margin = b.margin;
  return report(s, p, b, lPath);
}

function report(s: LinkState, p: PathParams, b: Budget, lPath: number): CalcReport {
  const warnings: string[] = [];
  const notes: string[] = [];
  const lam = C0 / s.f;
  const x = inputsOf(s);
  const analysis = s.solveFor === 'margin';
  const solveD = s.solveFor === 'd';
  const rangeAt = (m: number) => {
    const d = pathDistance(allowedPathLoss(x, m), p);
    return d < LIM.d[0] ? -1 : d > LIM.d[1] ? Infinity : d;
  };
  const dReq = rangeAt(s.mReq);
  const d0dB = rangeAt(0);
  const R: ResultItem[] = [];
  const add = (it: ResultItem) => R.push(it);
  const rangeTxt = (d: number) => (d < 0 ? 'never closes' : d === Infinity ? 'above 10⁶ km' : fmtD(d));

  if (solveD) add({ key: 'd', label: 'Range', symbol: 'd', value: s.d, unit: 'm', display: fmtD(s.d), primary: true, solved: true, note: `at the required margin of ${r2(s.mReq)} dB · ${(s.d / lam).toPrecision(3)} λ` });
  if (s.solveFor === 'pt') add({ key: 'pt', label: 'Tx power needed', symbol: 'P_t', value: s.pt, unit: 'dBm', display: dB(s.pt, 'dBm'), primary: true, solved: true, note: fmtW(s.pt) });
  if (s.solveFor === 'gt') add({ key: 'gt', label: 'Tx gain needed', symbol: 'G_t', value: s.gt, unit: 'dBi', display: dB(s.gt, 'dBi'), primary: true, solved: true, note: `with G_r = ${r2(s.gr)} dBi` });
  if (s.solveFor === 'gr') add({ key: 'gr', label: 'Rx gain needed', symbol: 'G_r', value: s.gr, unit: 'dBi', display: dB(s.gr, 'dBi'), primary: true, solved: true, note: `with G_t = ${r2(s.gt)} dBi` });
  const mTone = !analysis ? '' : b.margin < 0 ? 'fail' : b.margin < s.mReq ? 'warn' : 'pass';
  add({ key: 'margin', label: 'Link margin', symbol: 'M', value: b.margin, unit: 'dB', display: dB(b.margin), primary: true, solved: true, tone: mTone, note: analysis ? `required ${r2(s.mReq)} dB` : 'equals the required margin' });
  add({ key: 'pr', label: 'Received power', symbol: 'P_r', value: b.pr, unit: 'dBm', display: dB(b.pr, 'dBm'), primary: true, note: fmtW(b.pr) });
  add({ key: 'snr', label: 'SNR at receiver', symbol: 'SNR', value: b.snr, unit: 'dB', display: dB(b.snr), primary: true, note: `required ${r2(s.snrReq)} dB` });
  if (analysis) add({ key: 'range', label: 'Range at required margin', symbol: 'd_max', value: dReq > 0 && dReq !== Infinity ? dReq : null, unit: 'm', display: rangeTxt(dReq), primary: true, note: `${MODEL_NAME[s.model]} · M = ${r2(s.mReq)} dB` });

  const GT = 'Transmit';
  add({ key: 'eirp', label: 'EIRP', symbol: 'EIRP', value: b.eirp, unit: 'dBm', display: dB(b.eirp, 'dBm'), group: GT, note: fmtW(b.eirp) });
  const GP = 'Path';
  add({ key: 'lPath', label: `Path loss (${MODEL_NAME[s.model]})`, symbol: 'L_path', value: lPath, unit: 'dB', display: dB(lPath), group: GP });
  add({ key: 'lfs', label: 'Free-space loss', symbol: 'L_fs', value: fspl(s.d, s.f), unit: 'dB', display: dB(fspl(s.d, s.f)), group: GP, note: s.model === 'fs' ? undefined : `${r2(lPath - fspl(s.d, s.f))} dB more with ${MODEL_NAME[s.model]}` });
  add({ key: 'lambda', label: 'Wavelength', symbol: 'λ', value: lam, unit: 'm', display: si(lam, 'm', 4), group: GP });
  add({ key: 'lExtra', label: 'Extra losses', symbol: 'L_extra', value: b.lExtra, unit: 'dB', display: dB(b.lExtra), group: GP });
  let dc = NaN;
  let dh = NaN;
  if (s.model === 'pe') {
    dc = crossover(s.ht, s.hr, s.f);
    dh = radioHorizon(s.ht, s.hr);
    add({ key: 'dCross', label: 'Crossover distance', symbol: 'd_c', value: dc, unit: 'm', display: fmtD(dc), group: GP, tone: s.d < dc ? 'warn' : '', note: '4π h_t h_r / λ' });
    add({ key: 'dHorizon', label: 'Radio horizon (k = 4/3)', symbol: 'd_h', value: dh, unit: 'm', display: fmtD(dh), group: GP, tone: s.d > dh ? 'fail' : '' });
  }
  add({ key: 'range0', label: 'Range at 0 dB margin', symbol: 'd_0dB', value: d0dB > 0 && d0dB !== Infinity ? d0dB : null, unit: 'm', display: rangeTxt(d0dB), group: GP });
  const GR = 'Receive';
  add({ key: 'kTB', label: 'Thermal noise kT₀B', symbol: 'N₀', value: b.kTB, unit: 'dBm', display: dB(b.kTB, 'dBm'), group: GR, note: `B = ${si(s.B, 'Hz', 4)}, 290 K` });
  add({ key: 'noiseFloor', label: 'Noise floor', symbol: 'N', value: b.noiseFloor, unit: 'dBm', display: dB(b.noiseFloor, 'dBm'), group: GR, note: `kT₀B + NF ${r2(s.nf)} dB` });
  add({ key: 'sens', label: 'Sensitivity', symbol: 'S', value: b.sens, unit: 'dBm', display: dB(b.sens, 'dBm'), group: GR, note: `noise floor + ${r2(s.snrReq)} dB SNR` });
  add({ key: 'pAnt', label: 'Power at Rx antenna', symbol: 'P_ant', value: b.pAnt, unit: 'dBm', display: dB(b.pAnt, 'dBm'), group: GR, note: `before ${r2(s.lrx)} dB of Rx cable` });

  // ── warnings
  if (s.d < 10 * lam) warnings.push(`The distance (${fmtD(s.d)}) is under 10 wavelengths (${fmtD(10 * lam)}): the antennas are in each other’s near field, where the path-loss laws do not hold. Use a near-field coupling model or measure.`);
  if (s.model === 'logd') {
    if (s.d < s.d0) warnings.push(`The distance (${fmtD(s.d)}) is inside the reference distance d₀ (${fmtD(s.d0)}): free-space loss is used there. Lower d₀ if the clutter starts closer.`);
    if (s.d0 < 10 * lam) warnings.push(`The reference distance d₀ (${fmtD(s.d0)}) is under 10 wavelengths: the free-space anchor of the log-distance law is in the near field. Use a d₀ of at least ${fmtD(10 * lam)}.`);
  }
  if (s.model === 'pe') {
    const pk = lastPeak(s.ht, s.hr, s.f);
    if (s.d < pk) warnings.push(`The distance (${fmtD(s.d)}) is inside the last two-ray peak (${fmtD(pk)}): the real signal swings up to 6 dB above and deep nulls below free space as the direct and reflected waves interfere. The page uses free space here.`);
    else if (s.d < dc) warnings.push(`The distance (${fmtD(s.d)}) lies between the last two-ray peak (${fmtD(pk)}) and the crossover (${fmtD(dc)}): the real loss there is smooth and up to 6 dB below free space; the page uses the conservative free-space value.`);
    if (s.d < 10 * Math.max(s.ht, s.hr)) warnings.push(`The distance is not much larger than the antenna heights (under 10 × ${fmtD(Math.max(s.ht, s.hr))}): the grazing-angle assumption of the plane-earth law fails.`);
    if (s.d > dh) warnings.push(`The path (${fmtD(s.d)}) is beyond the radio horizon of the two antennas (${fmtD(dh)} at k = 4/3): there is no line of sight and the loss is far higher (diffraction). Raise the antennas or shorten the path.`);
    if (!solveD && dReq > dh && dReq !== Infinity) warnings.push(`The range at the required margin (${rangeTxt(dReq)}) is beyond the radio horizon (${fmtD(dh)}): the real range is limited to about the horizon.`);
  }
  if (analysis) {
    if (b.margin < 0) warnings.push(`The link does not close: the received power is ${r2(-b.margin)} dB below the sensitivity. ${d0dB > 0 && d0dB !== Infinity ? `It would close at ${fmtD(d0dB)} with this path law` : 'No distance in range closes it'}; or add power, gain or a quieter receiver.`);
    else if (b.margin < s.mReq) warnings.push(`The margin (${r2(b.margin)} dB) is below the required ${r2(s.mReq)} dB: fades will drop the link more often than planned. Shorten the path (range at the required margin: ${rangeTxt(dReq)}) or add gain.`);
  }
  // ── notes
  if (s.lrx > 3 && s.nf < 3) notes.push(`The Rx cable loses ${r2(s.lrx)} dB before a low-noise receiver: in a real system that loss adds directly to the noise figure; put the LNA at the antenna (mast-head amplifier).`);
  notes.push('Noise floor at 290 K with no sky, antenna or man-made noise; gains are peak gains, pointed at each other.');
  if (s.model === 'logd') notes.push(`Log-distance: free-space loss up to d₀ = ${fmtD(s.d0)}, then ${r2(10 * s.n)} dB per decade (n = ${s.n}).`);
  if (s.model === 'pe') notes.push('Plane earth: flat, perfectly reflecting ground; 40 dB per decade beyond the crossover, free space closer.');

  // Closer than one wavelength no path law applies (Friis even turns into a gain below λ/4π): never LINK OK there.
  const status = !analysis ? undefined : s.d < lam ? { text: 'NEAR FIELD', tone: 'fail' as const } : b.margin < 0 ? { text: 'NO LINK', tone: 'fail' as const } : b.margin < s.mReq ? { text: 'LOW MARGIN', tone: 'warn' as const } : { text: 'LINK OK', tone: 'pass' as const };
  const summary = `${fmtD(s.d)} at ${si(s.f, 'Hz', 4)} · ${MODEL_NAME[s.model]} ${r2(lPath)} dB · P_r ${r2(b.pr)} dBm · SNR ${r2(b.snr)} dB`;
  const rep: CalcReport = { calc: ID, ok: true, solveFor: s.solveFor, status, summary, results: R, warnings, notes, graphs: graphs(s, p, b, dReq, d0dB, dc), tables: [waterfall(s, b, lPath)] };
  rep.details = { ...b, lPath, lambda: lam, rangeReq: dReq, range0: d0dB, crossover: dc, horizon: dh, solved: { d: s.d, pt: s.pt, gt: s.gt, gr: s.gr } };
  return rep;
}

function waterfall(s: LinkState, b: Budget, lPath: number): TableSpec {
  const rows: { item: string; change: number | null; level: number | null }[] = [];
  let lvl = s.pt;
  const step = (item: string, dv: number) => {
    lvl += dv;
    rows.push({ item, change: dv, level: lvl });
  };
  rows.push({ item: 'Tx power', change: null, level: lvl });
  step('Tx cable', -s.ltx);
  step('Tx antenna gain', s.gt);
  rows.push({ item: '= EIRP', change: null, level: b.eirp });
  step(`Path loss (${MODEL_NAME[s.model]})`, -lPath);
  for (const [k, lab] of [['lpol', 'Polarisation'], ['lbody', 'Body / hand'], ['latm', 'Atmosphere / rain'], ['lo', 'Other losses']] as const) if (s[k] > 0) step(lab, -s[k]);
  step('Rx antenna gain', s.gr);
  step('Rx cable', -s.lrx);
  rows.push({ item: '= Received power', change: null, level: b.pr });
  rows.push({ item: 'Noise floor (kT₀B + NF)', change: null, level: b.noiseFloor });
  rows.push({ item: 'SNR', change: b.snr, level: null });
  rows.push({ item: 'Required SNR → sensitivity', change: s.snrReq, level: b.sens });
  rows.push({ item: 'Link margin', change: b.margin, level: null });
  const fmt = (v: number | null, u = 'dB') => (v == null ? '' : `${v > 0 && u === 'dB' ? '+' : ''}${r2(v)} ${u}`);
  return {
    id: 'waterfall',
    title: 'Budget waterfall',
    columns: [
      { key: 'item', label: 'Item', align: 'left' },
      { key: 'change', label: 'Change', unit: 'dB' },
      { key: 'level', label: 'Level', unit: 'dBm' },
    ],
    rows,
    display: rows.map((r) => ({ item: r.item, change: fmt(r.change), level: fmt(r.level, 'dBm') })),
  };
}

function graphs(s: LinkState, p: PathParams, b: Budget, dReq: number, d0dB: number, dc: number): GraphSpec[] {
  const x = inputsOf(s);
  const ds = [s.d, dReq > 0 && dReq !== Infinity ? dReq : s.d, d0dB > 0 && d0dB !== Infinity ? d0dB : s.d];
  const lo = Math.max(LIM.d[0], Math.min(...ds) / 30);
  const hi = Math.min(1e10, Math.max(...ds) * 8, Math.max(lo * 1e3, Math.max(...ds) * 8));
  const N = 200;
  const xs = Array.from({ length: N }, (_, i) => lo * (hi / lo) ** (i / (N - 1)));
  const prAt = (d: number, law: PathParams) => budget(x, pathLossAny(d, law)).pr;
  const series: GraphSpec['series'] = [{ label: `P_r (${MODEL_NAME[s.model]})`, x: xs, y: xs.map((d) => prAt(d, p)), axis: 'p', width: 2.4 }];
  if (s.model !== 'fs') series.push({ label: 'P_r (free space)', x: xs, y: xs.map((d) => prAt(d, { ...p, model: 'fs' })), axis: 'p', dash: [5, 4], color: '#9a8f7a', width: 1.2 });
  const hl: GraphSpec['hlines'] = [
    { value: b.sens, label: `sensitivity ${r2(b.sens)} dBm`, axis: 'p', color: '#8b1e1e', dash: [6, 4] },
    { value: b.noiseFloor, label: `noise floor ${r2(b.noiseFloor)} dBm`, axis: 'p', color: '#9a8f7a', dash: [2, 4] },
  ];
  if (s.mReq > 0) hl.push({ value: b.sens + s.mReq, label: `+ ${r2(s.mReq)} dB margin`, axis: 'p', color: '#c47b17', dash: [4, 3] });
  const vl: GraphSpec['vlines'] = [];
  if (dReq > 0 && dReq !== Infinity && s.solveFor !== 'd') vl.push({ value: dReq, label: `d_max ${fmtD(dReq)}`, color: '#2f7d4f', dash: [5, 4] });
  if (s.model === 'pe' && dc > lo && dc < hi) vl.push({ value: dc, label: 'crossover', color: '#6b5b95', dash: [2, 4] });
  if (s.model === 'logd' && s.d0 > lo && s.d0 < hi) vl.push({ value: s.d0, label: 'd₀', color: '#6b5b95', dash: [2, 4] });
  const g1: GraphSpec = {
    id: 'pr-vs-d',
    title: 'Received power vs distance',
    x: { label: 'Distance', unit: 'm', log: true },
    y: [{ id: 'p', label: 'Received power', unit: 'dBm' }],
    series,
    hlines: hl,
    vlines: vl,
    markers: [{ x: s.d, y: b.pr, axis: 'p', label: `${r2(b.pr)} dBm` }],
  };
  // the three laws on one axis
  const laws: PathModel[] = ['fs', 'logd', 'pe'];
  const g2: GraphSpec = {
    id: 'path-models',
    title: 'Path loss of the three models',
    subtitle: `f = ${si(s.f, 'Hz', 3)} · d₀ = ${fmtD(s.d0)}, n = ${s.n} · h_t = ${si(s.ht, 'm', 3)}, h_r = ${si(s.hr, 'm', 3)}`,
    x: { label: 'Distance', unit: 'm', log: true },
    y: [{ id: 'l', label: 'Path loss', unit: 'dB' }],
    series: laws.map((m) => ({ label: MODELS.find((o) => o.value === m)!.label, x: xs, y: xs.map((d) => pathLossAny(d, { ...p, model: m })), axis: 'l', width: m === s.model ? 2.4 : 1.2, dash: m === s.model ? undefined : [5, 4] })),
    vlines: [{ value: s.d, label: `d = ${fmtD(s.d)}`, color: '#9a8f7a' }],
    markers: [{ x: s.d, y: pathLoss(s.d, p), axis: 'l', label: `${r2(pathLoss(s.d, p))} dB` }],
  };
  return [g1, g2];
}

/** pathLoss with defaults that keep the comparison curves finite whatever the other model’s inputs are. */
function pathLossAny(d: number, p: PathParams): number {
  return pathLoss(d, { ...p, n: p.n > 0 ? p.n : 3, d0: p.d0 > 0 ? p.d0 : 100, ht: p.ht > 0 ? p.ht : 30, hr: p.hr > 0 ? p.hr : 10 });
}

export const def: CalcDef<LinkState> = {
  id: ID,
  version: '0.1.1',
  method:
    'Link budget in dB from Tx power to demodulator: P_r = P_t − L_tx + G_t − L_path − L_extra + G_r − L_rx; free-space (Friis 1946, ITU-R P.525-4), log-distance anchored at d₀ (Rappaport §4.9.1) or plane-earth 40 log d − 20 log(h_t h_r) beyond the crossover (Rappaport §4.6, Parsons §2.4); noise floor kT₀B·F at 290 K (Friis 1944, k exact SI); sensitivity = noise floor + required SNR; link margin = P_r − sensitivity; radio horizon at k = 4/3. Solves the range, Tx power or either antenna gain for the required margin with exact inverses.',
  fields,
  defaults,
  // Mode-switch harness: its round trip sets solveFor from an analysed state and expects the analysed margin back.
  // Here every solve targets the *required* margin (an input), not the margin just analysed, so "roundtrip" flags
  // (d, pt, gt, gr ≠ state, margin = M_req) from states where margin ≠ M_req are expected, not a bug (NOTES).
  solve: {
    default: 'margin',
    analysis: 'margin',
    options: [
      { key: 'margin', label: 'Link margin of the entered link (analysis)' },
      { key: 'd', label: 'Range for the required margin' },
      { key: 'pt', label: 'Tx power for the required margin' },
      { key: 'gt', label: 'Tx antenna gain for the required margin' },
      { key: 'gr', label: 'Rx antenna gain for the required margin' },
    ],
  },
  compute,
  examples: [
    { id: 'p2p-24', label: '2.4 GHz point-to-point, 2 km, 14 dBi panels', state: defaults() },
    { id: 'p2p-range', label: 'Same link: range for a 15 dB margin', state: { ...defaults(), solveFor: 'd', mReq: 15 } },
    { id: 'lora', label: 'LoRa 868 MHz, urban log-distance (n = 3.5): range for 10 dB', state: { ...defaults(), solveFor: 'd', f: 868e6, fUnit: 'MHz', pt: 14, ltx: 0.5, gt: 2.15, gr: 2.15, lrx: 0.5, model: 'logd', n: 3.5, d0: 100, lpol: 0, lbody: 0, latm: 0, lo: 0, nf: 6, B: 125e3, BUnit: 'kHz', snrReq: -20, mReq: 10 } },
    { id: 'pe-900', label: '900 MHz over flat ground, 50 m mast to 1.5 m handset, 10 km', state: { ...defaults(), f: 900e6, fUnit: 'MHz', d: 10e3, model: 'pe', ht: 50, hr: 1.5, pt: 43, ltx: 2, gt: 15, gr: 0, lrx: 0, lpol: 0, lbody: 3, latm: 0, lo: 0, nf: 7, B: 200e3, BUnit: 'kHz', snrReq: 9 } },
    { id: 'geo-ku', label: 'Ku-band GEO downlink, 38 000 km: Tx power for 4 dB', state: { ...defaults(), solveFor: 'pt', f: 12e9, d: 38e6, model: 'fs', ltx: 1, gt: 40, gr: 37, lrx: 0.5, lpol: 0.2, lbody: 0, latm: 3, lo: 0.5, nf: 1, B: 27e6, snrReq: 6, mReq: 4 } },
    { id: 'handset', label: 'Handset 15 km from a 2 GHz mast: Rx gain for 3 dB', state: { ...defaults(), solveFor: 'gr', f: 2e9, d: 15e3, model: 'logd', n: 3.2, d0: 100, pt: 43, ltx: 3, gt: 17, lrx: 0, lpol: 0, lbody: 3, latm: 0, lo: 0, nf: 9, B: 5e6, snrReq: 5, mReq: 3 } },
  ],
};
