/**
 * RF Link Budget, Basic version — free-space path loss with an optional quick budget. DOM-free.
 * Imports only @/core and this folder (style guide §13a).
 */

import { type CalcDef, type CalcReport, type ErrorDetailItem, type GraphSpec, type ResultItem, InputError, errorReport, failReport } from '@/core/calc/types';
import type { FieldSpec } from '@/core/form/form';
import { si } from '@/core/units';
import { C0, ETA0, dbmToW, distanceForLoss, farField, fspl, frequencyForLoss } from './model';

export const ID = 'rf/link-budget@basic';

export type SolveFor = 'lfs' | 'd' | 'f';

export interface BasicLinkState {
  solveFor: SolveFor;
  lfs: number;
  d: number;
  dUnit: string;
  f: number;
  fUnit: string;
  dAnt: number;
  dAntUnit: string;
  link: boolean;
  pt: number;
  gt: number;
  gr: number;
  lo: number;
  pmin: number;
  mReq: number;
}

export const defaults = (): BasicLinkState => ({
  solveFor: 'lfs',
  lfs: 80.23,
  d: 100,
  dUnit: 'm',
  f: 2.45e9,
  fUnit: 'GHz',
  dAnt: 0,
  dAntUnit: 'cm',
  link: true,
  pt: 20,
  gt: 2,
  gr: 2,
  lo: 2,
  pmin: -82,
  mReq: 15,
});

export const LIM = { lfs: [-300, 450], d: [1e-6, 1e13], f: [1, 1e15] } as const;
// mi, nmi and ft have no prefixed forms: a solved distance far from their scale reads in exponent form in that unit
// (the user's choice; the harness "unreadable" flag for them is expected).
const U_D: Record<string, number> = { km: 1e3, m: 1, mm: 1e-3, 'µm': 1e-6, Mm: 1e6, Gm: 1e9, mi: 1609.344, nmi: 1852, ft: 0.3048 };
// No PHz: the core moves a solved value only between SI prefixes it knows (k…T), and 1 PHz reads as 1000 THz.
const U_F: Record<string, number> = { GHz: 1e9, MHz: 1e6, kHz: 1e3, Hz: 1, THz: 1e12 };
const U_ANT: Record<string, number> = { cm: 1e-2, m: 1, mm: 1e-3, km: 1e3 };
const onLink = (_s: unknown, r: Record<string, any>) => !!r.link;

const fields: FieldSpec[] = [
  {
    kind: 'section',
    title: 'Path',
    fields: [
      { kind: 'number', key: 'lfs', symbol: 'L_fs', label: 'Path loss', suffix: 'dB', min: LIM.lfs[0], max: LIM.lfs[1], solvable: true, solvedWhen: (_s, r) => r.solveFor === 'lfs', onSolve: (_s, r) => (r.solveFor = 'lfs'), onUnsolve: (_s, r) => (r.solveFor = 'd'), help: 'Free-space loss between two isotropic antennas, 20·log(4πd/λ). Calculated; click ◎ to make it a target and solve the distance (or then ◎ on f to solve the frequency).', limitNote: 'From −300 dB to 450 dB, which covers every distance and frequency this page accepts.' },
      { kind: 'number', key: 'd', symbol: 'd', label: 'Distance', units: U_D, unitKey: 'dUnit', unitFamily: 'none', min: LIM.d[0], max: LIM.d[1], solvable: true, solvedWhen: (_s, r) => r.solveFor === 'd', onSolve: (_s, r) => (r.solveFor = 'd'), onUnsolve: (_s, r) => (r.solveFor = 'lfs'), help: 'Line-of-sight distance between the antennas. Click ◎ to find the distance for the path loss entered.', limitNote: 'From 1 µm to 10¹³ m (beyond Pluto).' },
      { kind: 'number', key: 'f', symbol: 'f', label: 'Frequency', units: U_F, unitKey: 'fUnit', unitFamily: 'freq', min: LIM.f[0], max: LIM.f[1], solvable: true, solvedWhen: (_s, r) => r.solveFor === 'f', onSolve: (_s, r) => (r.solveFor = 'f'), onUnsolve: (_s, r) => (r.solveFor = 'lfs'), help: 'Carrier frequency. Click ◎ to find the frequency for the path loss entered.', limitNote: 'From 1 Hz to 10¹⁵ Hz (ultraviolet light).' },
      { kind: 'number', key: 'dAnt', symbol: 'D_ant', label: 'Antenna size', units: U_ANT, unitKey: 'dAntUnit', unitFamily: 'none', min: 0, max: 1e4, zeroHint: 'unknown', help: 'Largest dimension of the bigger antenna, for the far-field check 2D²/λ. Leave 0 to skip it.', limitNote: 'An antenna size is 0 (not checked) or positive, up to 10 km.' },
    ],
  },
  {
    kind: 'section',
    title: 'Link budget',
    fields: [
      { kind: 'toggle', key: 'link', label: 'Calculate link budget', on: 'On', off: 'Off' },
      { kind: 'number', key: 'pt', symbol: 'P_t', label: 'Tx power', suffix: 'dBm', min: -200, max: 120, visible: onLink, help: 'Transmitter output in dBm (20 dBm = 100 mW, 30 dBm = 1 W).', limitNote: 'From −200 dBm to 120 dBm (1 GW).' },
      { kind: 'number', key: 'gt', symbol: 'G_t', label: 'Tx antenna gain', suffix: 'dBi', min: -100, max: 100, visible: onLink, help: 'Gain over an isotropic antenna, pointed at the receiver.', limitNote: 'From −100 dBi to 100 dBi.' },
      { kind: 'number', key: 'gr', symbol: 'G_r', label: 'Rx antenna gain', suffix: 'dBi', min: -100, max: 100, visible: onLink, help: 'Gain of the receive antenna, pointed at the transmitter.', limitNote: 'From −100 dBi to 100 dBi.' },
      { kind: 'number', key: 'lo', symbol: 'L_o', label: 'Other losses', suffix: 'dB', min: 0, max: 300, visible: onLink, help: 'Cables, connectors, polarisation mismatch, radome, body: everything between the two antenna gains except the free-space loss.', limitNote: 'A loss is 0 dB or more; a negative loss would be a gain.' },
      { kind: 'number', key: 'pmin', symbol: 'P_min', label: 'Rx sensitivity', suffix: 'dBm', min: -250, max: 100, visible: onLink, help: 'Lowest input power at which the receiver still works, from its data sheet (−82 dBm for Wi-Fi at 54 Mb/s, −137 dBm for LoRa SF12).', limitNote: 'From −250 dBm to 100 dBm.' },
      { kind: 'number', key: 'mReq', symbol: 'M_req', label: 'Required margin', suffix: 'dB', min: 0, max: 200, visible: onLink, help: 'Fade margin the link must keep above the sensitivity (10–20 dB is common).', limitNote: 'A required margin is 0 dB or more.' },
    ],
  },
];

const r2 = (x: number) => (Math.round(x * 100) / 100).toFixed(2).replace('-', '−');
/** Values beyond the SI prefixes in plain powers of ten ("7.544 × 10²⁹ m"). */
const SUP = '⁰¹²³⁴⁵⁶⁷⁸⁹';
const pow10 = (v: number, unit: string) => {
  const e = Math.floor(Math.log10(Math.abs(v)));
  const m = v / 10 ** e;
  return `${+m.toPrecision(4)} × 10${e < 0 ? '⁻' : ''}${String(Math.abs(e)).replace(/\d/g, (x) => SUP[+x])} ${unit}`;
};
const fmtD = (m: number) => (!Number.isFinite(m) ? '∞' : m >= 1e13 || (m > 0 && m < 1e-9) ? pow10(m, 'm') : m >= 1e3 ? `${+(m / 1e3).toPrecision(5)} km` : si(m, 'm', 4));
const fmtF = (f: number) => (f >= 1e16 || (f > 0 && f < 1e-3) ? pow10(f, 'Hz') : si(f, 'Hz', 4));
/** area with a squared unit (si() would prefix the m, not m²) */
const fmtArea = (a: number) => (a >= 1 ? `${+a.toPrecision(4)} m²` : a >= 1e-4 ? `${+(a * 1e4).toPrecision(4)} cm²` : `${+(a * 1e6).toPrecision(4)} mm²`);
const FS_IS = 'Free-space loss is the spreading of the power over a sphere, seen by an isotropic receive antenna of aperture λ²/4π:';
const FS_EQ = { eq: 'L_fs = 20 log(4π d / λ) = 20 log d + 20 log f − 147.55 dB' };

export function compute(st: BasicLinkState): CalcReport {
  try {
    return run(st);
  } catch (err) {
    return errorReport(ID, err);
  }
}

const snap = (v: number, lo: number, hi: number) => (v < lo && v >= lo * (1 - 1e-9) ? lo : v > hi && v <= hi * (1 + 1e-9) ? hi : v);

function run(st: BasicLinkState): CalcReport {
  const s: BasicLinkState = { ...st };
  const keys = ['lfs', 'd', 'f', 'dAnt', ...(s.link ? ['pt', 'gt', 'gr', 'lo', 'pmin', 'mReq'] : [])] as (keyof BasicLinkState)[];
  const NAME: Record<string, string> = { lfs: 'Path loss', d: 'Distance', f: 'Frequency', dAnt: 'Antenna size', pt: 'Tx power', gt: 'Tx antenna gain', gr: 'Rx antenna gain', lo: 'Other losses', pmin: 'Rx sensitivity', mReq: 'Required margin' };
  for (const k of keys) {
    if (k === s.solveFor) continue;
    const v = s[k];
    if (typeof v !== 'number' || !Number.isFinite(v)) throw new InputError(`${NAME[k]} is not a number.`, [`${NAME[k]} needs a finite number, such as 100, 2.45G or −82.`]);
  }
  if (s.solveFor !== 'd' && !(s.d > 0)) throw new InputError('Distance must be more than 0.', [FS_IS, FS_EQ, 'Enter the distance between the antennas, such as 100 m.']);
  if (s.solveFor !== 'f' && !(s.f > 0)) throw new InputError('Frequency must be more than 0.', [FS_IS, FS_EQ, 'Enter the carrier frequency, such as 2.45 GHz.']);
  if (!(s.dAnt >= 0)) throw new InputError('Antenna size cannot be negative.', ['The antenna size is only used for the far-field check 2D²/λ; enter 0 to skip it.']);
  if (s.link && !(s.lo >= 0)) throw new InputError('Other losses cannot be negative.', ['A loss is 0 dB or more; enter 0 dB for none.']);
  if (s.link && !(s.mReq >= 0)) throw new InputError('Required margin cannot be negative.', ['The required margin is the fade allowance above the sensitivity; enter 0 dB for none.']);
  const fail = (msg: string, detail: ErrorDetailItem[]) => failReport(ID, msg, detail, { solveFor: s.solveFor });
  if (s.solveFor === 'd') {
    const d = snap(distanceForLoss(s.lfs, s.f), LIM.d[0], LIM.d[1]);
    if (!(d >= LIM.d[0] && d <= LIM.d[1]))
      return fail(`A path loss of ${r2(s.lfs)} dB at ${fmtF(s.f)} would need a distance of ${Number.isFinite(d) ? fmtD(d) : 'infinity'}, outside the range this calculator accepts (1 µm to 10¹³ m).`, [FS_IS, FS_EQ, `Every 20 dB of loss is a factor of 10 in distance. To fix it, check the path loss and the frequency (and their units).`]);
    s.d = d;
  } else if (s.solveFor === 'f') {
    const f = snap(frequencyForLoss(s.lfs, s.d), LIM.f[0], LIM.f[1]);
    if (!(f >= LIM.f[0] && f <= LIM.f[1]))
      return fail(`A path loss of ${r2(s.lfs)} dB over ${fmtD(s.d)} would need a frequency of ${Number.isFinite(f) ? fmtF(f) : 'infinity'}, outside the range this calculator accepts (1 Hz to 1 PHz).`, [FS_IS, FS_EQ, 'Every 20 dB of loss is a factor of 10 in frequency. To fix it, check the path loss and the distance (and their units).']);
    s.f = f;
  }
  const L = fspl(s.d, s.f);
  if (s.solveFor === 'lfs') s.lfs = L;
  return report(s, L);
}

function report(s: BasicLinkState, L: number): CalcReport {
  const lam = C0 / s.f;
  const warnings: string[] = [];
  const notes: string[] = [];
  const R: ResultItem[] = [];
  const add = (it: ResultItem) => R.push(it);
  const ff = s.dAnt > 0 ? farField(s.dAnt, s.f) : 0;
  const nearLimit = Math.max(10 * lam, ff);
  const nearField = L <= 0;
  // Status: closer than one wavelength no budget is meaningful (same rule as the Standard version).
  const nearStatus = nearField || s.d < lam;

  if (s.solveFor === 'd') add({ key: 'd', label: 'Distance', symbol: 'd', value: s.d, unit: 'm', display: fmtD(s.d), primary: true, solved: true, note: `${+(s.d / 1609.344).toPrecision(4)} mi · ${(s.d / lam).toPrecision(4)} λ` });
  if (s.solveFor === 'f') add({ key: 'f', label: 'Frequency', symbol: 'f', value: s.f, unit: 'Hz', display: fmtF(s.f), primary: true, solved: true, note: `λ = ${si(lam, 'm', 4)}` });
  add({ key: 'lfs', label: 'Free-space path loss', symbol: 'L_fs', value: L, unit: 'dB', display: `${r2(L)} dB`, primary: true, solved: s.solveFor === 'lfs', tone: nearField ? 'fail' : '', note: s.solveFor === 'lfs' ? `isotropic antennas · ${fmtD(s.d)} at ${fmtF(s.f)}` : 'target' });

  let status: CalcReport['status'] = nearStatus ? { text: 'NEAR FIELD', tone: 'fail' } : undefined;
  let margin = NaN;
  let dReq = NaN;
  if (s.link) {
    const eirp = s.pt + s.gt;
    const pr = eirp - L - s.lo + s.gr;
    margin = pr - s.pmin;
    const budgetFor = (m: number) => eirp + s.gr - s.lo - s.pmin - m; // path loss the link can afford
    dReq = distanceForLoss(budgetFor(s.mReq), s.f);
    const d0 = distanceForLoss(budgetFor(0), s.f);
    const reqOk = dReq >= nearLimit;
    const mTone = margin < 0 ? 'fail' : margin < s.mReq ? 'warn' : 'pass';
    add({ key: 'pr', label: 'Received power', symbol: 'P_r', value: pr, unit: 'dBm', display: `${r2(pr)} dBm`, primary: true, note: si(dbmToW(pr), 'W', 3) });
    add({ key: 'margin', label: 'Link margin', symbol: 'M', value: margin, unit: 'dB', display: `${r2(margin)} dB`, primary: true, tone: nearField ? 'fail' : mTone, note: `P_r − sensitivity · required ${r2(s.mReq)} dB` });
    add({ key: 'range', label: 'Range at required margin', symbol: 'd_max', value: reqOk ? dReq : null, unit: 'm', display: reqOk ? fmtD(dReq) : 'no far-field link', primary: true, note: reqOk ? 'free space: an upper bound' : `below ${fmtD(nearLimit)}, where Friis does not apply` });
    const GLk = 'Link';
    add({ key: 'eirp', label: 'EIRP', symbol: 'EIRP', value: eirp, unit: 'dBm', display: `${r2(eirp)} dBm`, group: GLk, note: si(dbmToW(eirp), 'W', 3) });
    add({ key: 'prW', label: 'Received power', symbol: 'P_r', value: dbmToW(pr), unit: 'W', display: si(dbmToW(pr), 'W', 4), group: GLk });
    const pfd = dbmToW(eirp) / (4 * Math.PI * s.d * s.d);
    add({ key: 'pfd', label: 'Power flux density', symbol: 'S', value: pfd, unit: 'W/m²', display: `${si(pfd, 'W', 4)}/m²`, group: GLk, note: `${r2(10 * Math.log10(pfd))} dBW/m²` });
    const e = Math.sqrt(pfd * ETA0);
    add({ key: 'eField', label: 'Field strength (rms)', symbol: 'E', value: e, unit: 'V/m', display: `${si(e, 'V', 4)}/m`, group: GLk, note: `${r2(20 * Math.log10(e * 1e6))} dBµV/m` });
    const ae = (10 ** (s.gr / 10) * lam * lam) / (4 * Math.PI);
    add({ key: 'aperture', label: 'Rx effective aperture', symbol: 'A_e', value: ae, unit: 'm²', display: fmtArea(ae), group: GLk, note: 'G_r λ² / 4π' });
    if (!nearStatus) status = margin < 0 ? { text: 'NO LINK', tone: 'fail' } : margin < s.mReq ? { text: 'LOW MARGIN', tone: 'warn' } : { text: 'LINK OK', tone: 'pass' };
    if (margin < 0 && !nearField) warnings.push(d0 >= nearLimit ? `The link does not close: the received power is ${r2(-margin)} dB below the sensitivity. It would close at ${fmtD(d0)} in free space; or add power or gain.` : `The link does not close, and cannot close in the far field: even at ${fmtD(nearLimit)} the budget falls short. Add power or gain, or use a more sensitive receiver.`);
    else if (!nearField && d0 < nearLimit) warnings.push(`The link closes only inside the near field (0 dB margin at ${fmtD(d0)}, below ${fmtD(nearLimit)}): Friis does not apply there, so this budget proves nothing.`);
    else if (margin >= 0 && margin < s.mReq) warnings.push(`The margin (${r2(margin)} dB) is below the required ${r2(s.mReq)} dB, and free space is the best case: a real path (ground reflection, foliage, walls) loses more. Shorten the path to ${reqOk ? fmtD(dReq) : 'well inside the range'} or add gain.`);
  }
  const GP = 'Path';
  add({ key: 'lambda', label: 'Wavelength', symbol: 'λ', value: lam, unit: 'm', display: si(lam, 'm', 4), group: GP });
  add({ key: 'dLambda', label: 'Distance in wavelengths', symbol: 'd/λ', value: s.d / lam, unit: '', display: (s.d / lam).toPrecision(4), group: GP, tone: s.d < 10 * lam ? 'warn' : '' });
  add({ key: 'gain', label: 'Path gain (linear)', symbol: 'G_path', value: 10 ** (-L / 10), unit: '', display: (10 ** (-L / 10)).toPrecision(4), group: GP, note: '(λ/4πd)²' });
  add({ key: 'perDoubling', label: 'Loss per doubling of d', symbol: 'ΔL', value: 20 * Math.log10(2), unit: 'dB', display: `${(20 * Math.log10(2)).toFixed(2)} dB`, group: GP, note: '20 dB per decade' });
  if (s.dAnt > 0) add({ key: 'farField', label: 'Far-field distance', symbol: '2D²/λ', value: ff, unit: 'm', display: fmtD(ff), group: GP, tone: s.d < ff ? 'warn' : '' });

  if (nearField) warnings.push(`The path loss is ${r2(L)} dB, at or below 0 dB: the distance (${fmtD(s.d)}) is inside λ/4π = ${fmtD(lam / (4 * Math.PI))}, deep in the reactive near field, where the free-space formula has no meaning. Use a coupling model or measure.`);
  else if (s.d < 10 * lam) warnings.push(`The distance (${fmtD(s.d)}) is under 10 wavelengths (${fmtD(10 * lam)}): near field, the real loss can differ from Friis by several dB.`);
  if (s.dAnt > 0 && s.d < ff && !nearField) warnings.push(`The distance (${fmtD(s.d)}) is inside the far-field distance 2D²/λ = ${fmtD(ff)} of a ${si(s.dAnt, 'm', 3)} antenna: the gain is not fully realised in the radiating near field.`);
  notes.push('Free space only: no ground reflection, atmosphere, rain, foliage or obstruction.');
  notes.push('L_fs is defined between isotropic antennas; the gains are added separately, with matched polarisation and the antennas pointed at each other.');

  const summary = `${fmtD(s.d)} · ${fmtF(s.f)} · λ ${si(lam, 'm', 3)}${s.link ? ` · P_r ${r2(s.pt + s.gt - L - s.lo + s.gr)} dBm` : ''}`;
  const rep: CalcReport = { calc: ID, ok: true, solveFor: s.solveFor, status, summary, results: R, warnings, notes, tables: [], graphs: graphs(s, L, dReq, ff) };
  rep.details = { L, lambda: lam, margin, rangeReq: dReq, farField: ff, solved: { d: s.d, f: s.f } };
  return rep;
}

function graphs(s: BasicLinkState, L: number, dReq: number, ff: number): GraphSpec[] {
  const lam = C0 / s.f;
  const dmin = lam / (4 * Math.PI);
  const ref = [s.d, ...(s.link && dReq > dmin && Number.isFinite(dReq) ? [dReq] : [])];
  const lo = Math.max(dmin, Math.min(...ref) / 100, LIM.d[0]);
  const hi = Math.min(Math.max(...ref) * 100, 1e14);
  const N = 200;
  const xs = Array.from({ length: N }, (_, i) => lo * (hi / lo) ** (i / (N - 1)));
  const eirp = s.pt + s.gt;
  const series: GraphSpec['series'] = [{ label: 'L_fs', x: xs, y: xs.map((d) => fspl(d, s.f)), axis: 'l', width: 2.4 }];
  const hl: GraphSpec['hlines'] = [];
  const vl: GraphSpec['vlines'] = [{ value: s.d, label: `d = ${fmtD(s.d)}`, color: '#9a8f7a' }];
  const y: GraphSpec['y'] = [{ id: 'l', label: 'Path loss', unit: 'dB' }];
  if (s.link) {
    y.push({ id: 'p', label: 'Received power', unit: 'dBm', side: 'right' });
    series.push({ label: 'P_r', x: xs, y: xs.map((d) => eirp - fspl(d, s.f) - s.lo + s.gr), axis: 'p', color: '#c47b17', width: 1.6 });
    hl.push({ value: s.pmin, label: `sensitivity ${r2(s.pmin)} dBm`, axis: 'p', color: '#8b1e1e', dash: [6, 4] });
    if (s.mReq > 0) hl.push({ value: s.pmin + s.mReq, label: `+ ${r2(s.mReq)} dB margin`, axis: 'p', color: '#c47b17', dash: [4, 3] });
    if (dReq >= Math.max(10 * lam, ff) && dReq > lo && dReq < hi) vl.push({ value: dReq, label: `d_max ${fmtD(dReq)}`, color: '#2f7d4f', dash: [5, 4] });
  }
  const f0 = Math.max(1e3, s.f / 100);
  const f1 = Math.min(1e15, s.f * 100);
  const fs = Array.from({ length: N }, (_, i) => f0 * (f1 / f0) ** (i / (N - 1)));
  return [
    { id: 'loss-vs-d', title: s.link ? 'Path loss and received power vs distance' : 'Path loss vs distance', x: { label: 'Distance', unit: 'm', log: true }, y, series, hlines: hl, vlines: vl, markers: [{ x: s.d, y: L, axis: 'l', label: `${r2(L)} dB` }] },
    { id: 'loss-vs-f', title: 'Path loss vs frequency', subtitle: `at d = ${fmtD(s.d)}`, x: { label: 'Frequency', unit: 'Hz', log: true }, y: [{ id: 'l', label: 'Path loss', unit: 'dB' }], series: [{ label: 'L_fs', x: fs, y: fs.map((f) => fspl(s.d, f)), axis: 'l', width: 2.2 }], vlines: [{ value: s.f, label: `f = ${fmtF(s.f)}`, color: '#9a8f7a' }], markers: [{ x: s.f, y: L, axis: 'l', label: `${r2(L)} dB` }] },
  ];
}

export const def: CalcDef<BasicLinkState> = {
  id: ID,
  version: '0.1.1',
  method: 'Free-space path loss L_fs = 20·log10(4πd/λ) between isotropic antennas (Friis, Proc. IRE 1946; ITU-R P.525-4), with an optional budget P_r = P_t + G_t − L_fs − L_o + G_r, link margin = P_r − sensitivity, and the free-space range at the required margin; far-field check 2D²/λ (Balanis §2.2.4). Distance and frequency are solved by the exact inverse.',
  fields,
  defaults,
  solve: {
    default: 'lfs',
    analysis: 'lfs',
    options: [
      { key: 'lfs', label: 'Path loss from distance and frequency (analysis)' },
      { key: 'd', label: 'Distance for a given path loss' },
      { key: 'f', label: 'Frequency for a given path loss' },
    ],
  },
  compute,
  examples: [
    { id: 'wifi', label: '2.45 GHz Wi-Fi over 100 m', state: defaults() },
    { id: 'itu', label: 'ITU-R P.525 check: 1 km at 1 GHz (92.45 dB)', state: { ...defaults(), d: 1000, dUnit: 'km', f: 1e9, link: false, dAnt: 0 } },
    { id: 'lora', label: 'LoRa 868 MHz over 10 km, −137 dBm receiver', state: { ...defaults(), d: 10e3, dUnit: 'km', f: 868e6, fUnit: 'MHz', link: true, pt: 14, gt: 2.15, gr: 2.15, lo: 1, pmin: -137, mReq: 20, dAnt: 0 } },
    { id: 'geo', label: 'GEO Ku-band, 35 786 km at 12 GHz, 0.9 m dish', state: { ...defaults(), d: 35786e3, dUnit: 'km', f: 12e9, link: true, pt: 50, gt: 30, gr: 37, lo: 3, pmin: -120, mReq: 5, dAnt: 0.9, dAntUnit: 'm' } },
    { id: 'd-for-100', label: 'Distance for 100 dB at 5.8 GHz', state: { ...defaults(), solveFor: 'd', lfs: 100, f: 5.8e9, link: false, dAnt: 0 } },
    { id: 'near', label: 'Near-field check: 5 cm at 2.4 GHz, 30 cm antenna', state: { ...defaults(), d: 0.05, dUnit: 'm', f: 2.4e9, link: false, dAnt: 0.3, dAntUnit: 'm' } },
  ],
};
