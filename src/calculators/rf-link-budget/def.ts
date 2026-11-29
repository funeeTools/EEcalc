/** RF link budget: transmitter → cable → antenna → path → antenna → cable → receiver. DOM-free. */

import { type CalcDef, type CalcReport, type GraphSpec, type ResultItem, type TableSpec, InputError, errorReport, failReport } from '@/core/calc/types';
import type { FieldSpec } from '@/core/form/form';
import { brent } from '@/core/calc/solve';
import { si } from '@/core/units';
import { U_FREQ } from '@/core/unitsets';
import { C0, dbmToW, fsplDb } from '@/calculators/free-space-path-loss/model';
import { horizon } from '@/calculators/line-of-sight/model';
import { type Budget, type PathModel, type PathParams, budget, crossover, pathLoss } from './model';

const U_DIST: Record<string, number> = { km: 1e3, m: 1, mm: 1e-3, mi: 1609.344, nmi: 1852, ft: 0.3048, Mm: 1e6 };
const U_H: Record<string, number> = { m: 1, ft: 0.3048, km: 1e3 };
const U_BW: Record<string, number> = { MHz: 1e6, kHz: 1e3, Hz: 1, GHz: 1e9 };

export type Solve = 'margin' | 'd' | 'pt' | 'gt' | 'gr';

export interface LinkBudgetState {
  solveFor: Solve;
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
  lother: number;
  gr: number;
  lrx: number;
  nf: number;
  bw: number;
  bwUnit: string;
  snrReq: number;
  /** Link margin: the result in analysis, the target when solving for d, P_t or a gain */
  margin: number;
}

export const defaults = (): LinkBudgetState => ({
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
  lother: 0,
  gr: 14,
  lrx: 1.5,
  nf: 6,
  bw: 20e6,
  bwUnit: 'MHz',
  snrReq: 10,
  margin: 23.25,
});

const ID = 'rf/rf-link-budget';
const LIM = { d: [1e-3, 1e9] as [number, number], pt: [-150, 100] as [number, number], g: [-60, 80] as [number, number] };
const visModel = (m: PathModel) => (s: Record<string, any>) => s.model === m;
/** ◎ on a solvable input: solve for it, with the margin (the analysis result until now) rounded to 0.01 dB as the target. */
const solveWithTarget = (key: Solve) => ({ onSolve: (_scope: Record<string, any>, root: Record<string, any>) => {
  if (root.solveFor === 'margin' && Number.isFinite(root.margin)) root.margin = Math.round(root.margin * 100) / 100;
  root.solveFor = key;
} });

const fields: FieldSpec[] = [
  {
    kind: 'section',
    title: 'Transmitter',
    fields: [
      { ...solveWithTarget('pt'), kind: 'number', key: 'pt', symbol: 'P_t', label: 'Transmit power', suffix: 'dBm', solvable: true, min: LIM.pt[0], max: LIM.pt[1], help: 'Power at the transmitter output. 30 dBm = 1 W, 0 dBm = 1 mW.' },
      { kind: 'number', key: 'ltx', symbol: 'L_tx', label: 'Tx cable loss', suffix: 'dB', min: 0, max: 100, help: 'Feeder, connectors, filters and switches between the transmitter and its antenna.', limitNote: 'A loss is 0 dB or more; a gain belongs in the antenna gain.' },
      { ...solveWithTarget('gt'), kind: 'number', key: 'gt', symbol: 'G_t', label: 'Tx antenna gain', suffix: 'dBi', solvable: true, min: LIM.g[0], max: LIM.g[1], help: 'Gain towards the receiver, relative to an isotropic antenna (dBd + 2.15 = dBi).' },
    ],
  },
  {
    kind: 'section',
    title: 'Path',
    fields: [
      { kind: 'number', key: 'f', symbol: 'f', label: 'Frequency', units: U_FREQ, unitKey: 'fUnit', min: 1e3, max: 3e12, limitNote: 'The far-field path-loss laws need a radio frequency above 1 kHz; above 3 THz it is optics.' },
      { ...solveWithTarget('d'), kind: 'number', key: 'd', symbol: 'd', label: 'Distance', units: U_DIST, unitKey: 'dUnit', unitFamily: 'none', solvable: true, min: LIM.d[0], max: LIM.d[1], limitNote: 'The antennas must be apart (more than 1 mm); beyond 10⁶ km use a deep-space link calculation.' },
      {
        kind: 'select',
        key: 'model',
        label: 'Path-loss model',
        structural: true,
        options: [
          { value: 'fs', label: 'Free space (Friis)' },
          { value: 'logd', label: 'Log-distance, exponent n' },
          { value: 'tworay', label: 'Plane earth (two-ray)' },
        ],
        help: 'Free space: clear line of sight, no ground (satellite, short LOS hops). Log-distance: a measured or typical exponent from a reference distance (indoor, urban). Plane earth: LOS over flat ground beyond the crossover distance, loss rising 40 dB/decade.',
      },
      { kind: 'number', key: 'n', symbol: 'n', label: 'Path-loss exponent', min: 1, max: 8, visible: visModel('logd'), help: '2 free space, 1.6–1.8 LOS in buildings or corridors, 2.7–3.5 urban cellular, 3–5 shadowed urban, 4–6 obstructed in buildings (Rappaport Table 4.2).', limitNote: 'Measured exponents lie between about 1.6 (guided by corridors) and 6 (heavily obstructed); the page accepts 1–8.' },
      { kind: 'number', key: 'd0', symbol: 'd₀', label: 'Reference distance', units: U_DIST, unitKey: 'd0Unit', unitFamily: 'none', min: 1e-3, max: 1e6, visible: visModel('logd'), help: 'Close-in distance where the loss is still free space: 1 m indoors, 100 m–1 km for cells. Must be in the far field of the antennas.', limitNote: 'The reference distance must be more than 1 mm.' },
      { kind: 'number', key: 'ht', symbol: 'h_t', label: 'Tx antenna height', units: U_H, unitKey: 'htUnit', unitFamily: 'none', min: 0.01, max: 1e4, visible: visModel('tworay'), help: 'Height of the transmit antenna above a flat reflecting ground.', limitNote: 'The plane-earth model needs both antennas above the ground (at least 1 cm).' },
      { kind: 'number', key: 'hr', symbol: 'h_r', label: 'Rx antenna height', units: U_H, unitKey: 'hrUnit', unitFamily: 'none', min: 0.01, max: 1e4, visible: visModel('tworay'), help: 'Height of the receive antenna above the same ground.', limitNote: 'The plane-earth model needs both antennas above the ground (at least 1 cm).' },
    ],
  },
  {
    kind: 'section',
    title: 'Extra losses',
    fields: [
      { kind: 'number', key: 'lpol', symbol: 'L_pol', label: 'Polarisation loss', suffix: 'dB', min: 0, max: 60, help: 'Mismatch between the antennas’ polarisations: 0 dB matched, 3 dB linear to circular, 20 log₁₀(1/cos θ) for linear antennas tilted θ apart (cross-polar 20–30 dB in practice).', limitNote: 'A loss is 0 dB or more.' },
      { kind: 'number', key: 'lbody', symbol: 'L_body', label: 'Body / hand loss', suffix: 'dB', min: 0, max: 60, help: 'Absorption by the user’s head, hand or body: 3–10 dB for handsets.', limitNote: 'A loss is 0 dB or more.' },
      { kind: 'number', key: 'latm', symbol: 'L_atm', label: 'Atmospheric & rain', suffix: 'dB', min: 0, max: 300, help: 'Total over the whole path (not per km): gaseous absorption (ITU-R P.676) and rain attenuation (ITU-R P.838/P.530) at the availability you design for.', limitNote: 'A loss is 0 dB or more.' },
      { kind: 'number', key: 'lother', symbol: 'L_o', label: 'Other losses', suffix: 'dB', min: 0, max: 300, help: 'Pointing error, radome, foliage, building penetration, diffraction (see the Fresnel-zone page).', limitNote: 'A loss is 0 dB or more.' },
    ],
  },
  {
    kind: 'section',
    title: 'Receiver',
    fields: [
      { ...solveWithTarget('gr'), kind: 'number', key: 'gr', symbol: 'G_r', label: 'Rx antenna gain', suffix: 'dBi', solvable: true, min: LIM.g[0], max: LIM.g[1] },
      { kind: 'number', key: 'lrx', symbol: 'L_rx', label: 'Rx cable loss', suffix: 'dB', min: 0, max: 100, help: 'Feeder and connectors between the antenna and the receiver input. With a mast-head LNA it adds less noise; this page treats it as a plain loss before the receiver.', limitNote: 'A loss is 0 dB or more.' },
      { kind: 'number', key: 'nf', symbol: 'NF', label: 'Receiver noise figure', suffix: 'dB', min: 0, max: 60, help: 'Noise figure at the receiver input (from the data sheet, or the cascade on the noise-figure page).', limitNote: 'A noise figure of 0 dB is a noiseless receiver; it cannot be lower.' },
      { kind: 'number', key: 'bw', symbol: 'B', label: 'Noise bandwidth', units: U_BW, unitKey: 'bwUnit', unitFamily: 'none', min: 1e-3, max: 1e11, help: 'Equivalent noise bandwidth of the receiver, about the occupied signal bandwidth (20 MHz Wi-Fi, 125 kHz LoRa).', limitNote: 'The noise bandwidth must be more than 0 Hz.' },
      { kind: 'number', key: 'snrReq', symbol: 'SNR_req', label: 'Required SNR', suffix: 'dB', min: -60, max: 100, help: 'SNR the demodulator needs for its error-rate target: about 10 dB for QPSK at BER 10⁻⁶ with coding margin, 20–30 dB for 64–256-QAM, −20 dB for LoRa SF12.' },
      { kind: 'number', key: 'margin', symbol: 'M', label: 'Link margin', suffix: 'dB', solvable: true, min: -1e4, max: 1e4, help: 'Received power above the sensitivity. Solved, it is the margin of the entered link; when you solve for distance, power or a gain it is the target (10–20 dB is common for fading links; see the link-margin page).' },
    ],
  },
];

const NAME: Record<string, string> = { pt: 'Transmit power', ltx: 'Tx cable loss', gt: 'Tx antenna gain', f: 'Frequency', d: 'Distance', n: 'Path-loss exponent', d0: 'Reference distance', ht: 'Tx antenna height', hr: 'Rx antenna height', lpol: 'Polarisation loss', lbody: 'Body / hand loss', latm: 'Atmospheric & rain', lother: 'Other losses', gr: 'Rx antenna gain', lrx: 'Rx cable loss', nf: 'Receiver noise figure', bw: 'Noise bandwidth', snrReq: 'Required SNR', margin: 'Link margin' };
const BUDGET = 'The received power is the transmit power plus the antenna gains minus every loss on the way; the receiver needs it to be above its noise floor by the required SNR:';
const BUDGET_EQ = { eq: 'M = P_t − L_tx + G_t − L_path − L_extra + G_r − L_rx − (kT₀B + NF + SNR_req)' };

const fmtDist = (m: number) => (m < 1 ? si(m, 'm', 4) : m < 1e3 ? `${+m.toPrecision(4)} m` : m < 1e8 ? `${+(m / 1e3).toPrecision(5)} km` : `${(m / 1e3).toExponential(3)} km`);
const db = (v: number) => `${v.toFixed(2)} dB`;
/** A number for a message, with a typographic minus. */
const mn = (v: number | string) => String(v).replace(/^-/, '−');
const dbm = (v: number) => `${v.toFixed(2)} dBm`;
const MODEL_NAME: Record<PathModel, string> = { fs: 'free space', logd: 'log-distance', tworay: 'plane earth' };

export function compute(st: LinkBudgetState): CalcReport {
  try {
    return run(st);
  } catch (err) {
    return errorReport(ID, err);
  }
}

function pathOf(s: LinkBudgetState): PathParams {
  return { model: s.model, f: s.f, n: s.n, d0: s.d0, ht: s.ht, hr: s.hr };
}

function run(st: LinkBudgetState): CalcReport {
  const s: LinkBudgetState = { ...st };
  for (const k of Object.keys(NAME) as (keyof typeof NAME)[]) {
    const v = (s as any)[k];
    if (typeof v !== 'number' || !Number.isFinite(v)) throw new InputError(`${NAME[k]} is not a number.`, [`${NAME[k]} needs a finite number.`]);
  }
  if (!['fs', 'logd', 'tworay'].includes(s.model)) s.model = 'fs';
  if (!(s.f > 0)) throw new InputError('Frequency must be more than 0.', [BUDGET, 'Enter the carrier frequency, such as 2.44 GHz.']);
  if (s.solveFor !== 'd' && !(s.d > 0)) throw new InputError('Distance must be more than 0.', [BUDGET, 'Enter the distance between the antennas.']);
  if (!(s.bw > 0)) throw new InputError('Noise bandwidth must be more than 0.', [BUDGET, 'The noise power k·T₀·B grows with the bandwidth; 0 Hz has no meaning. Enter the receiver’s noise bandwidth.']);
  if (s.model === 'logd' && !(s.d0 > 0)) throw new InputError('Reference distance must be more than 0.', ['The log-distance model starts from the free-space loss at a close-in reference distance. Enter one in the far field of the antennas, such as 1 m indoors or 100 m outdoors.']);
  if (s.model === 'tworay' && !(s.ht > 0 && s.hr > 0)) throw new InputError('Both antenna heights must be more than 0.', ['The plane-earth loss falls with the product of the antenna heights, so an antenna on the ground (0 m) would have infinite loss. Enter heights above the ground.']);

  const p = pathOf(s);
  const inp = () => ({ pt: s.pt, ltx: s.ltx, gt: s.gt, gr: s.gr, lrx: s.lrx, lpol: s.lpol, lbody: s.lbody, latm: s.latm, lother: s.lother, nf: s.nf, bw: s.bw, snrReq: s.snrReq });
  const marginAt = (d: number) => budget(d, p, inp()).margin;
  const target = s.margin;
  const warnings: string[] = [];
  const notes: string[] = [];

  // ── solve
  if (s.solveFor === 'd') {
    const [lo, hi] = LIM.d;
    const g = (lnD: number) => marginAt(Math.exp(lnD)) - target;
    if (g(Math.log(lo)) < 0)
      return failReport(ID, `Even at 1 mm the link margin would be only ${mn(marginAt(lo).toFixed(1))} dB, below the target (${mn(+target.toFixed(2))} dB).`, [
        BUDGET,
        BUDGET_EQ,
        'Moving the antennas closer cannot reach the target. To fix it, add transmit power or antenna gain, reduce the losses or the receiver noise figure, or lower the target margin.',
      ], { solveFor: s.solveFor });
    if (g(Math.log(hi)) > 0)
      return failReport(ID, `The link keeps more than the target margin (${mn(+target.toFixed(2))} dB) beyond 10⁶ km.`, [
        BUDGET,
        BUDGET_EQ,
        `At 10⁶ km the margin is still ${mn(marginAt(hi).toFixed(1))} dB. That is outside the distances this page accepts; check the power and gains, or raise the target margin.`,
      ], { solveFor: s.solveFor });
    s.d = Math.exp(brent(g, Math.log(lo), Math.log(hi), 1e-13));
  } else if (s.solveFor === 'pt' || s.solveFor === 'gt' || s.solveFor === 'gr') {
    const k = s.solveFor;
    const need = s[k] + (target - marginAt(s.d)); // the budget is linear in each of these
    const [lo, hi] = k === 'pt' ? LIM.pt : LIM.g;
    if (!(need >= lo - 1e-9 && need <= hi + 1e-9)) {
      const what = k === 'pt' ? 'transmit power' : k === 'gt' ? 'Tx antenna gain' : 'Rx antenna gain';
      const unit = k === 'pt' ? 'dBm' : 'dBi';
      return failReport(ID, `The target margin (${mn(+target.toFixed(2))} dB) would need a ${what} of ${mn(need.toFixed(1))} ${unit}, outside the range this page accepts (${mn(lo)} to ${hi} ${unit}).`, [
        BUDGET,
        BUDGET_EQ,
        need > hi ? 'The path is too long or too lossy for any realistic power or antenna. To fix it, shorten the distance, add gain at the other end, reduce the losses, or lower the target margin.' : 'The link is so strong that the answer is far below any real transmitter or antenna; the target margin is easy to meet. Raise the target or solve for the distance instead.',
      ], { solveFor: s.solveFor });
    }
    s[k] = Math.min(Math.max(need, lo), hi);
  }

  const b = budget(s.d, p, inp());
  if (s.solveFor === 'margin') s.margin = b.margin;
  const lambda = C0 / s.f;
  const fs = fsplDb(s.d, s.f);

  // ── ranges: 0 dB margin and (in analysis) the target margin is the computed one
  const rangeFor = (m: number): number | null => {
    const g = (lnD: number) => marginAt(Math.exp(lnD)) - m;
    if (g(Math.log(LIM.d[0])) < 0 || g(Math.log(LIM.d[1])) > 0) return null;
    return Math.exp(brent(g, Math.log(LIM.d[0]), Math.log(LIM.d[1]), 1e-12));
  };
  const dMax0 = rangeFor(0);

  const item = (key: string, label: string, value: number | null, unit: string, display: string, extra: Partial<ResultItem> = {}): ResultItem => ({ key, label, value, unit, display, ...extra });
  const primary: ResultItem[] = [];
  const sv = s.solveFor;
  if (sv === 'd') primary.push(item('d', 'Range at the target margin', s.d, 'm', fmtDist(s.d), { symbol: 'd', primary: true, solved: true, note: `${MODEL_NAME[s.model]} · margin ${target} dB` }));
  if (sv === 'pt') primary.push(item('pt', 'Transmit power needed', s.pt, 'dBm', dbm(s.pt), { symbol: 'P_t', primary: true, solved: true, note: si(dbmToW(s.pt), 'W', 3) }));
  if (sv === 'gt') primary.push(item('gt', 'Tx antenna gain needed', s.gt, 'dBi', `${s.gt.toFixed(2)} dBi`, { symbol: 'G_t', primary: true, solved: true }));
  if (sv === 'gr') primary.push(item('gr', 'Rx antenna gain needed', s.gr, 'dBi', `${s.gr.toFixed(2)} dBi`, { symbol: 'G_r', primary: true, solved: true }));
  primary.push(item('margin', 'Link margin', b.margin, 'dB', db(b.margin), { symbol: 'M', primary: true, solved: sv === 'margin', tone: sv === 'margin' ? (b.margin >= 0 ? '' : 'fail') : '', note: sv === 'margin' ? `above ${dbm(b.sens)} sensitivity` : 'target' }));
  primary.push(item('pr', 'Received power', b.pr, 'dBm', dbm(b.pr), { symbol: 'P_r', primary: true, note: si(dbmToW(b.pr), 'W', 3) }));
  primary.push(item('snr', 'SNR at the receiver', b.snr, 'dB', db(b.snr), { symbol: 'SNR', primary: true, note: `need ${s.snrReq} dB` }));
  if (sv !== 'd' && primary.length < 5) primary.push(dMax0 != null ? item('dMax', 'Maximum range (0 dB margin)', dMax0, 'm', fmtDist(dMax0), { symbol: 'd_max', primary: true, note: MODEL_NAME[s.model] }) : item('dMax', 'Maximum range (0 dB margin)', null, 'm', dMax0 === null && marginAt(LIM.d[0]) < 0 ? '— (never closes)' : '> 10⁶ km', { symbol: 'd_max', primary: true }));

  const rest: ResultItem[] = [
    item('eirp', 'EIRP', b.eirp, 'dBm', `${dbm(b.eirp)} (${si(dbmToW(b.eirp), 'W', 3)})`, { symbol: 'EIRP', group: 'Transmit' }),
    item('pl', `Path loss (${MODEL_NAME[s.model]})`, b.pl, 'dB', db(b.pl), { symbol: 'L_path', group: 'Path' }),
    item('fspl', 'Free-space loss, same distance', fs, 'dB', db(fs), { symbol: 'L_fs', group: 'Path' }),
    item('lambda', 'Wavelength', lambda, 'm', si(lambda, 'm', 4), { symbol: 'λ', group: 'Path' }),
    item('extra', 'Extra losses (total)', b.extra, 'dB', db(b.extra), { symbol: 'ΣL', group: 'Path' }),
    item('ktb', 'Thermal noise kT₀B', b.ktb, 'dBm', dbm(b.ktb), { symbol: 'kT₀B', group: 'Receive', note: `in ${si(s.bw, 'Hz', 4)}` }),
    item('noise', 'Noise floor (with NF)', b.noise, 'dBm', dbm(b.noise), { symbol: 'N', group: 'Receive' }),
    item('sens', 'Sensitivity (SNR_req)', b.sens, 'dBm', dbm(b.sens), { symbol: 'P_min', group: 'Receive' }),
    item('pAnt', 'Power at the Rx antenna', b.pAnt, 'dBm', dbm(b.pAnt), { symbol: 'P_ant', group: 'Receive' }),
  ];
  if (s.model === 'tworay') {
    const dc = crossover(s.f, s.ht, s.hr);
    rest.push(item('dc', 'Crossover distance 4πh_th_r/λ', dc, 'm', fmtDist(dc), { symbol: 'd_c', group: 'Path', tone: s.d < dc ? 'warn' : '' }));
  }
  if (sv === 'd' && dMax0 != null) rest.push(item('dMax', 'Maximum range (0 dB margin)', dMax0, 'm', fmtDist(dMax0), { symbol: 'd_max', group: 'Path' }));

  // ── validity warnings
  if (s.d < 10 * lambda) warnings.push(`The distance is only ${(s.d / lambda).toPrecision(3)} λ: the path-loss laws assume the far field (d ≫ λ). Closer than about 10 λ the antennas couple through their near fields; measure or simulate instead.`);
  if (s.model === 'logd') {
    if (s.d < s.d0) warnings.push(`The distance is inside the reference distance d₀ = ${fmtDist(s.d0)}: free space is used there. The log-distance law only applies beyond d₀.`);
    if (s.d0 < 10 * lambda) warnings.push(`The reference distance d₀ = ${fmtDist(s.d0)} is only ${(s.d0 / lambda).toPrecision(3)} λ: the free-space loss at d₀ is only valid in the far field. Use a larger d₀.`);
  }
  if (s.model === 'tworay') {
    const dc = crossover(s.f, s.ht, s.hr);
    const dPeak = (4 * s.ht * s.hr) / lambda; // last two-ray maximum (phase difference π)
    if (s.d < dPeak) warnings.push(`The distance is inside the last two-ray peak at 4h_t·h_r/λ = ${fmtDist(dPeak)}: there the direct and ground-reflected rays interfere and the loss oscillates about free space (+6 dB peaks, deep nulls). Free space is used; the real value depends on the exact position.`);
    else if (s.d < dc) warnings.push(`The distance is between the last two-ray peak (${fmtDist(dPeak)}) and the crossover (${fmtDist(dc)}): the real loss there falls smoothly and is up to 6 dB below free space, which this page uses (a conservative value). The 40 dB/decade plane-earth law holds beyond the crossover.`);
    if (s.d < 10 * Math.max(s.ht, s.hr)) warnings.push('The distance is not much larger than the antenna heights; the plane-earth approximation needs grazing incidence (d ≫ h).');
    const dLos = horizon(s.ht, 4 / 3) + horizon(s.hr, 4 / 3);
    if (s.d > dLos) warnings.push(`The path (${fmtDist(s.d)}) is beyond the radio horizon of these antennas (${fmtDist(dLos)} with k = 4/3): there is no line of sight and the loss is far higher (diffraction). See the line-of-sight page.`);
    else if (sv !== 'd' && dMax0 != null && dMax0 > dLos) warnings.push(`The maximum range (${fmtDist(dMax0)}) lies beyond the radio horizon of these antennas (${fmtDist(dLos)} with k = 4/3), where the plane-earth law no longer holds: the real range is at most about the horizon. Raise the antennas for more.`);
  }
  if (b.margin < 0 && sv === 'margin') warnings.push(`The received power is ${db(-b.margin)} below the sensitivity: the link does not close. Add power or gain, reduce losses, or shorten the path${dMax0 != null ? ` to ${fmtDist(dMax0)}` : ''}.`);
  else if (sv === 'margin' && b.margin < 10) warnings.push(`A margin of ${db(b.margin)} leaves little for fading: a Rayleigh-fading link needs about 20 dB for 99 % availability (see the link-margin page).`);
  if (s.lrx > 3 && s.nf < 3) notes.push('A long Rx cable before a low-noise receiver adds its loss straight to the system noise figure; a mast-head LNA recovers most of it.');
  notes.push(
    `Noise floor k·T₀·B·F at T₀ = 290 K (${(b.ktb - 10 * Math.log10(s.bw)).toFixed(2)} dBm/Hz). An antenna looking at a colder sky (satellite ground stations) or a hotter one (HF, urban noise) changes it.`,
    'Antenna gains are peak gains, pointed at each other; polarisation, pointing and body losses go in their own rows.',
  );
  if (s.model === 'logd') notes.push('Log-distance: the free-space loss at d₀ plus 10·n dB per decade beyond it (Rappaport §4.9.1).');

  const report: CalcReport = { calc: ID, ok: true, solveFor: sv, results: [...primary, ...rest], graphs: [], tables: [], warnings, notes };
  // in a solve the margin is the user's target, so the verdict chip only judges an analysed link
  if (sv === 'margin') report.status = b.margin >= 0 ? (b.margin < 10 ? { text: 'LOW MARGIN', tone: 'warn' } : { text: 'LINK OK', tone: 'pass' }) : { text: 'NO LINK', tone: 'fail' };
  report.summary = `${fmtDist(s.d)} at ${si(s.f, 'Hz', 4)} · ${MODEL_NAME[s.model]} ${b.pl.toFixed(1)} dB · P_r ${b.pr.toFixed(1)} dBm · SNR ${b.snr.toFixed(1)} dB`;
  report.details = { budget: b, d: s.d, lambda, dMax0 };
  report.tables = [waterfall(s, b)];
  report.graphs = graphs(s, p, b, dMax0);
  return report;
}

function waterfall(s: LinkBudgetState, b: Budget): TableSpec {
  const rows: { item: string; ch: number | null; lvl: number | null; unit?: string }[] = [];
  let lvl = s.pt;
  const step = (item: string, ch: number) => {
    lvl += ch;
    rows.push({ item, ch, lvl });
  };
  rows.push({ item: 'Transmit power P_t', ch: null, lvl });
  step('Tx cable loss', -s.ltx);
  step('Tx antenna gain', s.gt);
  rows.push({ item: '= EIRP', ch: null, lvl: b.eirp });
  step(`Path loss (${MODEL_NAME[s.model]})`, -b.pl);
  if (s.lpol) step('Polarisation loss', -s.lpol);
  if (s.lbody) step('Body / hand loss', -s.lbody);
  if (s.latm) step('Atmospheric & rain', -s.latm);
  if (s.lother) step('Other losses', -s.lother);
  step('Rx antenna gain', s.gr);
  step('Rx cable loss', -s.lrx);
  rows.push({ item: '= Received power P_r', ch: null, lvl: b.pr });
  rows.push({ item: 'Noise floor kT₀B + NF', ch: null, lvl: b.noise });
  rows.push({ item: 'SNR', ch: b.snr, lvl: null, unit: 'dB' });
  rows.push({ item: 'Required SNR → sensitivity', ch: s.snrReq, lvl: b.sens });
  rows.push({ item: 'Link margin', ch: b.margin, lvl: null });
  const sgn = (v: number) => `${v >= 0 ? '+' : '−'}${Math.abs(v).toFixed(2)}`;
  return {
    id: 'waterfall',
    title: 'Budget waterfall',
    columns: [
      { key: 'item', label: 'Item', align: 'left' },
      { key: 'ch', label: 'Change', unit: 'dB' },
      { key: 'lvl', label: 'Level', unit: 'dBm' },
    ],
    rows: rows.map((r) => ({ item: r.item, ch: r.ch, lvl: r.lvl })),
    display: rows.map((r) => ({ item: r.item, ch: r.ch == null ? '' : r.item === 'SNR' || r.item === 'Link margin' || r.item.startsWith('Required') ? `${r.ch.toFixed(2)} dB` : `${sgn(r.ch)} dB`, lvl: r.lvl == null ? '' : `${r.lvl.toFixed(2)} dBm` })),
    note: 'Each row adds its change to the running level; rows with no change are subtotals or reference levels.',
  };
}

function logspace(a: number, b: number, n: number): number[] {
  return Array.from({ length: n }, (_, i) => a * (b / a) ** (i / (n - 1)));
}

function graphs(s: LinkBudgetState, p: PathParams, b: Budget, dMax0: number | null): GraphSpec[] {
  const lambda = C0 / s.f;
  const ref = dMax0 != null ? Math.max(s.d, dMax0) : s.d;
  const d0 = Math.max(Math.min(s.d, dMax0 ?? s.d) / 30, Math.min(s.d, lambda));
  const d1 = Math.min(Math.max(ref * 5, s.d * 10), 1e10);
  const ds = [...logspace(d0, d1, 241), s.d].sort((a, c) => a - c);
  const k = b.pr + b.pl; // received power = k − L(d)
  const series: NonNullable<GraphSpec['series']> = [{ label: `P_r (${MODEL_NAME[s.model]})`, x: ds, y: ds.map((d) => k - pathLoss(d, p)), width: 2.3, color: '#1f4e5f' }];
  if (s.model !== 'fs') series.push({ label: 'P_r free space', x: ds, y: ds.map((d) => k - fsplDb(d, s.f)), width: 1.3, dash: [4, 4], color: '#9a8f7a' });
  const vlines: NonNullable<GraphSpec['vlines']> = [];
  if (dMax0 != null && dMax0 >= d0 && dMax0 <= d1) vlines.push({ value: dMax0, label: `d_max ${fmtDist(dMax0)}`, color: '#8b1e1e', dash: [5, 4] });
  if (s.model === 'tworay') {
    const dc = crossover(s.f, s.ht, s.hr);
    if (dc > d0 && dc < d1) vlines.push({ value: dc, label: `d_c ${fmtDist(dc)}`, color: '#6b5b95', dash: [2, 3] });
  }
  if (s.model === 'logd' && s.d0 > d0 && s.d0 < d1) vlines.push({ value: s.d0, label: `d₀`, color: '#6b5b95', dash: [2, 3] });
  const hlines: NonNullable<GraphSpec['hlines']> = [{ value: b.sens, label: `sensitivity ${b.sens.toFixed(1)} dBm`, color: '#8b1e1e', dash: [5, 4] }];
  if (s.solveFor !== 'margin' && s.margin > 0) hlines.push({ value: b.sens + s.margin, label: `+ ${s.margin} dB target`, color: '#c47b17', dash: [2, 4] });
  hlines.push({ value: b.noise, label: `noise floor ${b.noise.toFixed(1)} dBm`, color: '#9a8f7a', dash: [1, 3] });

  const models: [PathModel, string, string][] = [
    ['fs', 'Free space', '#1f4e5f'],
    ['logd', `Log-distance n = ${s.n}`, '#c47b17'],
    ['tworay', 'Plane earth', '#4f8a8b'],
  ];
  return [
    {
      id: 'pr-vs-d',
      title: 'Received power vs distance',
      x: { label: 'Distance', unit: 'm', log: true },
      y: [{ id: 'p', label: 'Received power', unit: 'dBm' }],
      series,
      hlines,
      vlines,
      markers: [{ x: s.d, y: b.pr, label: `${b.pr.toFixed(1)} dBm` }],
    },
    {
      id: 'models',
      title: 'Path loss of the three models',
      subtitle: `at ${si(s.f, 'Hz', 4)} · d₀ = ${fmtDist(s.d0)} · h_t = ${si(s.ht, 'm', 3)}, h_r = ${si(s.hr, 'm', 3)}`,
      x: { label: 'Distance', unit: 'm', log: true },
      y: [{ id: 'l', label: 'Path loss', unit: 'dB' }],
      series: models.map(([m, label, color]) => ({ label, x: ds, y: ds.map((d) => pathLoss(d, { ...p, model: m })), width: m === s.model ? 2.4 : 1.3, color, dash: m === s.model ? undefined : [5, 3] })),
      vlines: [{ value: s.d, label: `d = ${fmtDist(s.d)}`, color: '#9a8f7a' }],
      markers: [{ x: s.d, y: b.pl, label: `${b.pl.toFixed(1)} dB` }],
    },
  ];
}

export const def: CalcDef<LinkBudgetState> = {
  id: ID,
  version: '0.1.0',
  method:
    'Link budget P_r = P_t − L_tx + G_t − L_path − ΣL + G_r − L_rx with the path loss from free space (Friis; ITU-R P.525-4), log-distance L_fs(d₀) + 10n·log(d/d₀) (Rappaport §4.9.1) or plane earth 40·log d − 20·log(h_t h_r) beyond the crossover 4πh_t h_r/λ (Rappaport §4.6; Parsons §2.4); noise floor kT₀B·F at 290 K, sensitivity = noise + required SNR, margin = P_r − sensitivity. Range is solved by Brent’s method on log d; power and gains in closed form.',
  fields,
  defaults,
  solve: {
    default: 'margin',
    analysis: 'margin',
    options: [
      { key: 'margin', label: 'Link margin of the entered link' },
      { key: 'd', label: 'Range for a target margin' },
      { key: 'pt', label: 'Transmit power for a target margin' },
      { key: 'gt', label: 'Tx antenna gain for a target margin' },
      { key: 'gr', label: 'Rx antenna gain for a target margin' },
    ],
  },
  compute,
  examples: [
    { id: 'ptp-2g4', label: '2.4 GHz point-to-point, 14 dBi panels, 2 km, 20 MHz', state: defaults() },
    { id: 'range-15db', label: 'Same link: range at a 15 dB margin', state: { ...defaults(), solveFor: 'd', margin: 15 } },
    { id: 'lora-urban', label: 'LoRa 868 MHz urban, n = 3.5 from 100 m, SF12 (−20 dB SNR)', state: { ...defaults(), solveFor: 'd', f: 868e6, fUnit: 'MHz', pt: 14, ltx: 0.5, gt: 2.15, gr: 2.15, lrx: 0.5, model: 'logd', n: 3.5, d0: 100, d0Unit: 'm', latm: 0, lbody: 0, lpol: 0, lother: 0, nf: 6, bw: 125e3, bwUnit: 'kHz', snrReq: -20, margin: 10, dUnit: 'km' } },
    { id: 'plane-earth', label: '900 MHz over flat ground, 50 m and 1.5 m masts, 10 km', state: { ...defaults(), solveFor: 'margin', f: 900e6, fUnit: 'MHz', d: 10e3, dUnit: 'km', model: 'tworay', ht: 50, hr: 1.5, pt: 43, ltx: 2, gt: 15, gr: 0, lrx: 0, lbody: 3, latm: 0, lpol: 0, lother: 0, nf: 7, bw: 200e3, bwUnit: 'kHz', snrReq: 9 } },
    { id: 'geo-power', label: 'Ku-band GEO downlink: transmit power for a 4 dB margin', state: { ...defaults(), solveFor: 'pt', f: 12e9, fUnit: 'GHz', d: 38000e3, dUnit: 'km', model: 'fs', ltx: 1, gt: 40, gr: 37, lrx: 0.5, lpol: 0.2, lbody: 0, latm: 3, lother: 0.5, nf: 1, bw: 27e6, bwUnit: 'MHz', snrReq: 6, margin: 4 } },
    { id: 'handset-gain', label: 'Handset 15 km from a 2 GHz mast, 3 dB body loss: Rx gain for 3 dB margin', state: { ...defaults(), solveFor: 'gr', f: 2e9, fUnit: 'GHz', d: 15e3, dUnit: 'km', model: 'logd', n: 3.2, d0: 100, d0Unit: 'm', pt: 43, ltx: 3, gt: 17, lrx: 0, lbody: 3, latm: 0, lpol: 0, lother: 0, nf: 9, bw: 5e6, bwUnit: 'MHz', snrReq: 5, margin: 3 } },
  ],
};
