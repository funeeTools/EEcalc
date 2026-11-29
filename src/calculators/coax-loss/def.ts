/** Coax cable loss — calculator definition (inputs, solve-for, report). DOM-free. */

import { brent } from '@/core/calc/solve';
import { type CalcDef, type CalcReport, type GraphSpec, type ResultItem, type TableSpec, InputError, errorReport, failReport } from '@/core/calc/types';
import type { FieldSpec } from '@/core/form/form';
import { si } from '@/core/units';
import { U_COND, U_FREQ, U_LEN_PCB } from '@/core/unitsets';
import { NP_TO_DB, coaxZ0, lineLoss, te11Cutoff } from '../coax-impedance/model';
import { CABLES, FITS, logInterp } from './cables';
import { fitAtten, fitFreqFor, gammaOf, matchedLossFor, totalLossDb } from './model';

export const ID = 'rf/coax-loss';

export type Source = 'cable' | 'custom' | 'geom';

export interface CoaxLossState {
  solveFor: 'loss' | 'len' | 'f';
  source: Source;
  cable: string;
  k1: number;
  k2: number;
  D: number;
  DUnit: string;
  d: number;
  dUnit: string;
  er: number;
  tanD: number;
  sigma: number;
  sigmaUnit: string;
  f: number;
  fUnit: string;
  len: number;
  lenUnit: string;
  loss: number;
  pIn: number;
  vswr: number;
  compare: 'none' | 'flex' | 'all';
}

export const defaults = (): CoaxLossState => ({
  solveFor: 'loss',
  source: 'cable',
  cable: 'LMR-400 (Times)',
  k1: 0.4,
  k2: 0.001,
  D: 7.24e-3,
  DUnit: 'mm',
  d: 2.74e-3,
  dUnit: 'mm',
  er: 1.384,
  tanD: 0.0002,
  sigma: 5.8e7,
  sigmaUnit: 'MS/m',
  f: 2.4e9,
  fUnit: 'GHz',
  len: 15,
  lenUnit: 'm',
  loss: 3.2,
  pIn: 30,
  vswr: 1,
  compare: 'flex',
});

const U_F: Record<string, number> = { ...U_FREQ };
/** Run length: metric with km for long runs, plus feet; no mil/in (a solved length in mil cannot be made readable). */
const U_RUN: Record<string, number> = { m: 1, km: 1e3, cm: 1e-2, mm: 1e-3, ft: 0.3048 };
const LIM = { f: [1e3, 1e11] as [number, number], len: [1e-3, 1e6] as [number, number] };

const isCable = (_s: unknown, r: Record<string, any>) => r.source === 'cable';
const isCustom = (_s: unknown, r: Record<string, any>) => r.source === 'custom';
const isGeom = (_s: unknown, r: Record<string, any>) => r.source === 'geom';

const fields: FieldSpec[] = [
  {
    kind: 'section',
    title: 'Cable',
    fields: [
      {
        kind: 'select',
        key: 'source',
        label: 'Attenuation from',
        options: [
          { value: 'cable', label: 'Data-sheet cable' },
          { value: 'custom', label: 'Own k₁, k₂' },
          { value: 'geom', label: 'Geometry (D, d, εr)' },
        ],
        apply: (_v, s) => {
          if (s.solveFor !== 'loss') s.solveFor = 'loss';
        },
        help: 'A cable from the list (fit to its data sheet), your own two-term coefficients, or the loss computed from the dimensions with the coaxial-line model.',
      },
      { kind: 'select', key: 'cable', label: 'Cable', visible: isCable, options: Object.keys(CABLES), help: 'Attenuation fitted to the manufacturer’s data sheet (typical values at about 20 °C, matched load).' },
      { kind: 'number', key: 'k1', symbol: 'k₁', label: 'Conductor term', visible: isCustom, min: 0, max: 100, limitNote: 'k₁ is the √f (conductor) part of the loss in dB/100 m at 1 MHz; it is 0 or more.', help: 'α = k₁√f + k₂f in dB/100 m with f in MHz. Some catalogues give the same form per 100 ft: multiply both by 3.281.' },
      { kind: 'number', key: 'k2', symbol: 'k₂', label: 'Dielectric term', visible: isCustom, min: 0, max: 10, limitNote: 'k₂ is the f (dielectric) part of the loss in dB/100 m per MHz; it is 0 or more.', help: 'Coefficient of f (MHz) in dB/100 m.' },
      { kind: 'number', key: 'D', symbol: 'D', label: 'Dielectric OD', units: U_LEN_PCB, unitKey: 'DUnit', visible: isGeom, min: 1e-5, max: 0.5, limitNote: 'The shield’s inside diameter, 10 µm to 0.5 m.', help: 'Inside diameter of the shield = outside diameter of the dielectric.' },
      { kind: 'number', key: 'd', symbol: 'd', label: 'Centre conductor OD', units: U_LEN_PCB, unitKey: 'dUnit', visible: isGeom, min: 1e-6, max: 0.5, limitNote: 'The centre conductor needs a diameter, 1 µm to 0.5 m.', help: 'Solid conductor diameter (a stranded one acts like a slightly smaller solid wire).' },
      { kind: 'number', key: 'er', symbol: 'εᵣ', label: 'Dielectric εr', visible: isGeom, min: 1, max: 20, limitNote: 'No dielectric is below vacuum (1); cable dielectrics are 1.3–2.3.', help: 'Solid PE 2.25, PTFE 2.08, foam PE about 1.4 (εr = 1/VF²).' },
      { kind: 'number', key: 'tanD', symbol: 'tan δ', label: 'Loss tangent', visible: isGeom, min: 0, max: 0.1, limitNote: 'A loss tangent is 0 (lossless) or more.', help: 'PE and PTFE about 0.0002–0.0004.' },
      { kind: 'number', key: 'sigma', symbol: 'σ', label: 'Conductivity', units: U_COND, unitKey: 'sigmaUnit', visible: isGeom, min: 1e5, max: 1e9, limitNote: 'Metals conduct from about 0.1 MS/m (stainless) to 63 MS/m (silver).', help: 'Both conductors smooth and solid; braid and plating add 10–50 % in practice.' },
    ],
  },
  {
    kind: 'section',
    title: 'Run',
    fields: [
      { kind: 'number', key: 'f', symbol: 'f', label: 'Frequency', units: U_F, unitKey: 'fUnit', solvable: true, min: LIM.f[0], max: LIM.f[1], limitNote: 'This page works from 1 kHz to 100 GHz.', help: 'Calculated when you solve for the highest frequency that keeps the loss within the limit.' },
      { kind: 'number', key: 'len', symbol: 'ℓ', label: 'Cable length', units: U_RUN, unitKey: 'lenUnit', solvable: true, min: LIM.len[0], max: LIM.len[1], limitNote: 'A length from 1 mm to 1000 km.', help: 'Calculated when you solve for the longest cable that keeps the loss within the limit.' },
      { kind: 'number', key: 'loss', symbol: 'L', label: 'Total loss', suffix: 'dB', solvable: true, min: 0, max: 1000, limitNote: 'A passive cable loses power, so its loss is 0 dB or more.', help: 'Net power into the cable over the power absorbed by the load, including the extra loss from a mismatched load. The loss limit when you solve for length or frequency.' },
    ],
  },
  {
    kind: 'section',
    title: 'Power and load',
    fields: [
      { kind: 'number', key: 'pIn', symbol: 'P_in', label: 'Power into cable', suffix: 'dBm', min: -200, max: 100, limitNote: 'From −200 dBm to +100 dBm (10 MW).', help: 'Net power entering the cable (30 dBm = 1 W).' },
      { kind: 'number', key: 'vswr', symbol: 'VSWR', label: 'Load VSWR', min: 1, max: 100, limitNote: 'VSWR is 1 for a matched load and grows towards infinity for an open or short; this page takes 1 to 100.', help: 'Mismatch of the load (antenna) on the cable’s impedance. 1 = matched.' },
      {
        kind: 'select',
        key: 'compare',
        label: 'Compare with',
        options: [
          { value: 'flex', label: 'Similar 50 Ω cables' },
          { value: 'all', label: 'All cables in the list' },
          { value: 'none', label: 'None' },
        ],
        help: 'Cables drawn on the attenuation graph beside the chosen one. The Tables tab always lists them all.',
      },
    ],
  },
];

const NAME: Record<string, string> = { k1: 'Conductor term', k2: 'Dielectric term', D: 'Dielectric OD', d: 'Centre conductor OD', er: 'Dielectric εr', tanD: 'Loss tangent', sigma: 'Conductivity', f: 'Frequency', len: 'Cable length', loss: 'Total loss', pIn: 'Power into cable', vswr: 'Load VSWR' };
const fLen = (m: number) => (m >= 1e4 ? `${+(m / 1000).toPrecision(4)} km` : si(m, 'm', 4));
const dbm = (p: number) => `${p.toFixed(2)} dBm`;
const fmtW = (w: number) => (w < 1e-15 ? '< 1 fW' : si(w, 'W', 4));
const watts = (p: number) => fmtW(10 ** ((p - 30) / 10));
const item = (key: string, label: string, value: number, unit: string, display: string, extra: Partial<ResultItem> = {}): ResultItem => ({ key, label, value, unit, display, ...extra });

/** Attenuation model of the current source: dB/100 m at f (Hz), plus info about it. */
interface AttenModel {
  a: (f: number) => number;
  /** range where the model is backed by data (Hz) */
  fLo: number;
  fHi: number;
  name: string;
  z0: number;
  vf: number;
}

function modelOf(s: CoaxLossState): AttenModel {
  if (s.source === 'cable') {
    const c = CABLES[s.cable];
    const fit = FITS[s.cable];
    if (!c || !fit) throw new InputError(`Unknown cable “${String(s.cable)}”.`, ['Choose a cable from the list, or enter your own k₁ and k₂.']);
    return { a: (f) => fitAtten(fit.k1, fit.k2, f), fLo: fit.fLo * 1e6, fHi: fit.fHi * 1e6, name: s.cable, z0: c.z0, vf: c.vf };
  }
  if (s.source === 'custom') {
    if (!(s.k1 > 0 || s.k2 > 0)) throw new InputError('The conductor and dielectric terms cannot both be 0.', ['The two-term law α = k₁√f + k₂f gives the cable’s loss per 100 m. With both terms 0 the cable would be lossless, so no loss, length or frequency limit follows.', 'Enter the coefficients from the cable’s catalogue (for LMR-400 about k₁ = 0.40 and k₂ = 0.0008 per 100 m).']);
    return { a: (f) => fitAtten(s.k1, s.k2, f), fLo: 0, fHi: Infinity, name: 'own k₁, k₂', z0: NaN, vf: NaN };
  }
  if (!(s.D > s.d)) throw new InputError(`The dielectric OD (${fLen(s.D)}) must be larger than the centre conductor OD (${fLen(s.d)}).`, ['The centre conductor sits inside the dielectric, so the shield’s inside diameter is the larger one. Check that the two diameters are not swapped.']);
  const z0 = coaxZ0(s.D, s.d, s.er);
  return { a: (f) => lineLoss(f, s.D, s.d, s.er, s.sigma, s.tanD).alpha * NP_TO_DB * 100, fLo: 0, fHi: te11Cutoff(s.D, s.d, s.er).exact, name: 'from geometry', z0, vf: 1 / Math.sqrt(s.er) };
}

export function compute(st: CoaxLossState): CalcReport {
  try {
    return run(st);
  } catch (err) {
    return errorReport(ID, err);
  }
}

function run(st: CoaxLossState): CalcReport {
  const s: CoaxLossState = { ...st };
  if (!['cable', 'custom', 'geom'].includes(s.source)) throw new InputError('Choose where the attenuation comes from.', ['Pick a data-sheet cable, your own k₁ and k₂, or the geometry.']);
  const need = ['f', 'len', 'loss', 'pIn', 'vswr', ...(s.source === 'custom' ? ['k1', 'k2'] : s.source === 'geom' ? ['D', 'd', 'er', 'tanD', 'sigma'] : [])] as (keyof CoaxLossState)[];
  for (const k of need) {
    if (k === s.solveFor) continue;
    const v = s[k] as unknown as number;
    if (typeof v !== 'number' || !Number.isFinite(v)) throw new InputError(`${NAME[k as string]} is not a number.`, [`${NAME[k as string]} needs a finite number.`]);
  }
  if (s.solveFor !== 'f' && !(s.f > 0)) throw new InputError('Frequency must be more than 0.', ['The loss of a cable depends on the frequency; enter the frequency it carries.']);
  if (s.solveFor !== 'len' && !(s.len > 0)) throw new InputError('Cable length must be more than 0.', ['Enter the length of the run.']);
  if (!(s.vswr >= 1)) throw new InputError(`Load VSWR (${s.vswr}) cannot be below 1.`, ['VSWR is 1 for a perfect match and larger for any mismatch.']);
  if (s.source === 'geom') for (const k of ['D', 'd', 'sigma'] as const) if (!(s[k] > 0)) throw new InputError(`${NAME[k]} must be more than 0.`, ['The coaxial-line model needs real, positive dimensions and conductivity.']);
  if (s.source === 'custom' && (s.k1 < 0 || s.k2 < 0)) throw new InputError('The conductor and dielectric terms cannot be negative.', ['A negative term would make the cable gain power at some frequency.']);

  const m = modelOf(s);
  const g = gammaOf(s.vswr);
  const sv = s.solveFor;
  const LOSS_LIMIT = 'A cable’s loss grows with its length and with frequency. With the load mismatch included, the loss from the power entering the cable to the power absorbed by the load is';
  const LOSS_EQ = { eq: 'L = 10·log[(e^(2αℓ) − |Γ|²·e^(−2αℓ)) / (1 − |Γ|²)]' };

  if (sv === 'len' || sv === 'f') {
    if (!(s.loss > 0)) return failReport(ID, 'The loss limit must be more than 0 dB to find a length or frequency.', [LOSS_LIMIT, LOSS_EQ, 'Every real cable loses some power, so a limit of 0 dB allows no cable at all. Enter the loss you can afford, such as 3 dB.'], { solveFor: sv });
    const aMatched = matchedLossFor(s.loss, g); // dB of matched loss allowed
    if (sv === 'len') {
      s.len = aMatched / (m.a(s.f) / 100);
      if (!(s.len <= LIM.len[1])) return failReport(ID, `The loss limit allows more than ${fLen(LIM.len[1])} of cable at ${si(s.f, 'Hz', 4)}.`, [LOSS_LIMIT, LOSS_EQ, 'The cable loses so little at this frequency that the limit is not reached within the longest run this page accepts. Lower the limit or raise the frequency.'], { solveFor: sv });
    } else {
      const aReq = (aMatched / s.len) * 100; // dB/100 m
      let f: number;
      if (s.source === 'geom') {
        const [lo, hi] = LIM.f;
        if (m.a(lo) > aReq) f = NaN;
        else if (m.a(hi) < aReq) f = Infinity;
        else f = Math.exp(brent((x) => m.a(Math.exp(x)) - aReq, Math.log(lo), Math.log(hi), 1e-13));
      } else {
        const k1 = s.source === 'cable' ? FITS[s.cable].k1 : s.k1;
        const k2 = s.source === 'cable' ? FITS[s.cable].k2 : s.k2;
        f = fitFreqFor(k1, k2, aReq);
      }
      if (!(f >= LIM.f[0]))
        return failReport(ID, `This ${fLen(s.len)} cable already loses more than the limit (${+s.loss.toPrecision(4)} dB) at ${si(LIM.f[0], 'Hz')}.`, [LOSS_LIMIT, LOSS_EQ, `The run is too long for this limit at any frequency the page covers. Shorten the cable, allow more loss or use a lower-loss cable.`], { solveFor: sv });
      if (!(f <= LIM.f[1]))
        return failReport(ID, `The loss stays below the limit (${+s.loss.toPrecision(4)} dB) up to ${si(LIM.f[1], 'Hz')}, the highest frequency this page covers.`, [LOSS_LIMIT, LOSS_EQ, 'The cable is short enough that the limit is not reached within the frequency range. Lower the limit or lengthen the cable.'], { solveFor: sv });
      s.f = f;
    }
  }

  const aPer100 = m.a(s.f);
  const aDb = (aPer100 / 100) * s.len; // matched loss
  const total = totalLossDb(aDb, g);
  if (!(total <= 1000))
    return failReport(ID, `This run would lose more than 1000 dB (${+aPer100.toPrecision(4)} dB/100 m over ${fLen(s.len)}).`, [
      LOSS_LIMIT,
      LOSS_EQ,
      'Beyond about 200 dB no measurable signal arrives, and this page shows losses up to 1000 dB. To fix it, shorten the cable, lower the frequency or check the attenuation coefficients.',
    ], { solveFor: sv });
  if (sv === 'loss') s.loss = total;
  const extra = total - aDb;
  const pOut = s.pIn - total;
  const x = 10 ** (aDb / 10);
  const gIn = g / x; // |Γ_in| = |Γ_L| e^{−2αℓ}
  const vswrIn = (1 + gIn) / (1 - gIn);
  const pInW = 10 ** ((s.pIn - 30) / 10);
  const pFwdW = pInW / (1 - gIn * gIn); // forward power at the cable input
  const pOutW = 10 ** ((pOut - 30) / 10);
  const pReflW = (pOutW * g * g) / (1 - g * g);

  const warnings: string[] = [];
  const notes: string[] = [];
  const cable = s.source === 'cable' ? CABLES[s.cable] : null;
  const fit = s.source === 'cable' ? FITS[s.cable] : null;
  if (cable && fit) {
    if (s.f < m.fLo) {
      const tableLo = cable.atten[0][0] * 1e6;
      const ds = s.f >= tableLo ? logInterp(cable.atten, s.f / 1e6) : NaN;
      warnings.push(`${si(s.f, 'Hz', 3)} is below the fitted range of the data (${si(m.fLo, 'Hz', 3)}–${si(m.fHi, 'Hz', 3)}).${Number.isFinite(ds) ? ` The data sheet gives about ${ds.toPrecision(3)} dB/100 m here, the fit ${aPer100.toPrecision(3)} dB/100 m: the √f law under-reads at low frequency, where the current reaches the steel core or the resistance approaches its DC value.` : ' The loss here is extrapolated: treat it as approximate.'}`);
    } else if (s.f > m.fHi * 1.0001) warnings.push(`${si(s.f, 'Hz', 3)} is above the highest data-sheet point (${si(m.fHi, 'Hz', 3)}): the loss is extrapolated from the fit.`);
    if (cable.fRated && s.f > cable.fRated) warnings.push(`${si(s.f, 'Hz', 3)} is above the frequency range the data sheet gives for ${cable.part} (up to ${si(cable.fRated, 'Hz', 3)}). Use a smaller cable rated for the frequency.`);
    if (cable.power) {
      const pMax = logInterp(cable.power, s.f / 1e6);
      // ratings are for a matched line: compare the forward power at the input, P_in / (1 − |Γ_in|²)
      if (pFwdW > pMax)
        warnings.push(`The ${s.vswr > 1 ? 'forward' : 'input'} power (${si(pFwdW, 'W', 3)}${s.vswr > 1 ? `, ${si(pInW, 'W', 3)} net into the mismatched load` : ''}) is above the data sheet’s maximum CW input power at ${si(s.f, 'Hz', 3)} (about ${si(pMax, 'W', 3)}): the centre conductor would overheat. Use a larger cable or less power.`);
      else if (s.vswr > 1.5 && pFwdW > 0.5 * pMax) notes.push('The power rating assumes a matched line; with standing waves the current maxima run hotter than average, so keep a margin below the rating.');
    }
  }
  if (s.source === 'geom' && s.f >= m.fHi) warnings.push(`${si(s.f, 'Hz', 3)} is above the TE₁₁ cutoff of this coax (${si(m.fHi, 'Hz', 3)}): the cable is no longer single-mode and the loss figure loses meaning.`);
  if (s.source === 'geom') notes.push('Geometry loss assumes smooth, solid conductors; braided shields, stranding and plating add 10–50 % in real cables, so treat it as a lower bound.');
  if (s.vswr > 1) notes.push(`The mismatch adds ${extra.toFixed(3)} dB: the power the load reflects travels back through the cable and is partly dissipated on the way. At the source the VSWR looks better (${vswrIn.toFixed(3)}) because the cable loss hides the mismatch.`);
  notes.push('Attenuation is the data sheet’s typical value at about 20 °C into a matched load; loss rises by roughly 0.2 % per °C with conductor temperature, which the sheets used here do not tabulate.');

  const results: ResultItem[] = [];
  if (sv === 'len') results.push(item('len', 'Longest cable', s.len, 'm', fLen(s.len), { symbol: 'ℓ', solved: true, primary: true, note: `${(s.len / 0.3048).toPrecision(4)} ft for ${+s.loss.toPrecision(4)} dB` }));
  if (sv === 'f') results.push(item('f', 'Highest frequency', s.f, 'Hz', si(s.f, 'Hz', 4), { symbol: 'f', solved: true, primary: true, note: `for ${+s.loss.toPrecision(4)} dB over ${fLen(s.len)}` }));
  results.push(item('loss', 'Total loss', total, 'dB', `${total.toFixed(3)} dB`, { symbol: 'L', solved: sv === 'loss', primary: true, note: s.vswr > 1 ? `${aDb.toFixed(3)} dB matched + ${extra.toFixed(3)} dB mismatch` : 'matched load' }));
  results.push(item('pOut', 'Power at the load', pOut, 'dBm', dbm(pOut), { symbol: 'P_L', primary: true, note: `${watts(pOut)} · ${total > 50 ? '< 0.001' : (100 * 10 ** (-total / 10)).toPrecision(3)} % of P_in` }));
  results.push(item('atten', `Attenuation at ${si(s.f, 'Hz', 4)}`, aPer100, 'dB/100 m', `${aPer100.toPrecision(4)} dB/100 m`, { symbol: 'α', primary: true, note: `${(aPer100 * 0.3048).toPrecision(3)} dB/100 ft` }));
  const gM = 'Loss breakdown';
  results.push(item('matched', 'Matched-line loss', aDb, 'dB', `${aDb.toFixed(3)} dB`, { symbol: 'A', group: gM }));
  results.push(item('extra', 'Extra loss from the mismatch', extra, 'dB', `${extra.toFixed(3)} dB`, { symbol: 'ΔL', group: gM }));
  results.push(item('pDiss', 'Power dissipated in the cable', pInW - pOutW, 'W', fmtW(pInW - pOutW), { symbol: 'P_d', group: gM }));
  results.push(item('delivered', 'Share of input power delivered', 10 ** (-total / 10), '', total > 50 ? '< 0.001 %' : `${(100 * 10 ** (-total / 10)).toPrecision(4)} %`, { symbol: 'P_L/P_in', group: gM }));
  if (s.vswr > 1) results.push(item('pFwd', 'Forward power at the input', pFwdW, 'W', fmtW(pFwdW), { symbol: 'P_fwd', group: gM, note: 'net input / (1 − |Γ_in|²)' }));
  if (s.vswr > 1) {
    const gR = 'Mismatched load';
    results.push(item('gammaL', 'Load reflection |Γ_L|', g, '', g.toFixed(4), { symbol: '|Γ_L|', group: gR }));
    results.push(item('vswrIn', 'VSWR seen at the source', vswrIn, '', vswrIn.toFixed(4), { symbol: 'VSWR_in', group: gR, note: `|Γ_in| = ${gIn.toFixed(4)}` }));
    results.push(item('pRefl', 'Power reflected by the load', pReflW, 'W', fmtW(pReflW), { symbol: 'P_r', group: gR }));
  }
  const gC = s.source === 'cable' ? s.cable : s.source === 'custom' ? 'Own coefficients' : 'From geometry';
  if (fit) {
    results.push(item('k1', 'Fit conductor term', fit.k1, 'dB/100 m', fit.k1.toPrecision(5), { symbol: 'k₁', group: gC, note: 'dB/100 m at f in MHz' }));
    results.push(item('k2', 'Fit dielectric term', fit.k2, 'dB/100 m', fit.k2.toPrecision(4), { symbol: 'k₂', group: gC }));
    results.push(item('fitErr', 'Fit error vs data sheet', Math.abs(fit.maxErr), '', `≤ ${(Math.abs(fit.maxErr) * 100).toFixed(1)} %`, { symbol: 'ε', group: gC, note: `${si(fit.fLo * 1e6, 'Hz')}–${si(fit.fHi * 1e6, 'Hz')}, rms ${(fit.rmsErr * 100).toFixed(1)} %` }));
  }
  if (cable) {
    results.push(item('od', 'Jacket OD', cable.od, 'm', fLen(cable.od), { symbol: 'OD', group: gC, note: `${cable.z0} Ω · VF ${cable.vf}` }));
    if (cable.power) results.push(item('pMax', 'Max CW input power', logInterp(cable.power, s.f / 1e6), 'W', si(logInterp(cable.power, s.f / 1e6), 'W', 3), { symbol: 'P_max', group: gC, note: 'data sheet, interpolated' }));
  }
  if (Number.isFinite(m.vf)) results.push(item('delay', 'Delay over the run', s.len / (m.vf * 299792458), 's', si(s.len / (m.vf * 299792458), 's', 4), { symbol: 'τ', group: gC }));
  if (s.source === 'geom') {
    results.push(item('z0', 'Characteristic impedance', m.z0, 'Ω', si(m.z0, 'Ω', 4), { symbol: 'Z₀', group: gC }));
    results.push(item('fc', 'TE₁₁ cutoff', m.fHi, 'Hz', si(m.fHi, 'Hz', 4), { symbol: 'f_c', group: gC }));
  }

  return {
    calc: ID,
    ok: true,
    solveFor: sv,
    results,
    graphs: graphs(s, m, aPer100, total),
    tables: [table(s)],
    warnings,
    notes,
    summary: `${m.name} · ${si(s.f, 'Hz', 4)} · ${fLen(s.len)} · ${aPer100.toPrecision(3)} dB/100 m${s.vswr > 1 ? ` · load VSWR ${s.vswr}` : ''}`,
    details: { aPer100, matched: aDb, total, extra, gammaIn: gIn, vswrIn, solved: { len: s.len, f: s.f, loss: total } },
  };
}

function logspace(a: number, b: number, n: number): number[] {
  return Array.from({ length: n }, (_, i) => a * (b / a) ** (i / (n - 1)));
}

const FLEX = ['RG-174/U (Belden 8216)', 'RG-58/U (Belden 8240)', 'LMR-240 (Times)', 'LMR-400 (Times)', 'LMR-600 (Times)', '½″ HELIAX LDF4-50A'];
const PALETTE = ['#c47b17', '#4f8a8b', '#6b5b95', '#2f7d4f', '#9a8f7a', '#8b1e1e'];

function graphs(s: CoaxLossState, m: AttenModel, a0: number, total: number): GraphSpec[] {
  const fLo = Math.max(LIM.f[0], Math.min(1e6, s.f / 10));
  const fHi = Math.min(LIM.f[1], Math.max(10e9, s.f * 2));
  const fs = [...logspace(fLo, fHi, 160), s.f].sort((a, b) => a - b);
  const series: GraphSpec['series'] = [{ label: m.name, x: fs, y: fs.map((f) => m.a(f)), axis: 'a', width: 2.4, color: '#1f4e5f' }];
  const others = s.compare === 'none' ? [] : (s.compare === 'all' ? Object.keys(CABLES) : FLEX).filter((k) => !(s.source === 'cable' && k === s.cable));
  others.forEach((k, i) => {
    const fit = FITS[k];
    const fr = fs.filter((f) => f >= fit.fLo * 1e6 && f <= fit.fHi * 1e6);
    if (fr.length > 1) series.push({ label: k, x: fr, y: fr.map((f) => fitAtten(fit.k1, fit.k2, f)), axis: 'a', width: 1.2, color: PALETTE[i % PALETTE.length], dash: [4, 3] });
  });
  const markers: NonNullable<GraphSpec['markers']> = [{ x: s.f, y: a0, axis: 'a', label: `${a0.toPrecision(3)} dB/100 m` }];
  if (s.source === 'cable') for (const [f, a] of CABLES[s.cable].atten) if (f * 1e6 >= fLo && f * 1e6 <= fHi) markers.push({ x: f * 1e6, y: a, axis: 'a', color: '#1f4e5f' });
  const vlines: NonNullable<GraphSpec['vlines']> = [{ value: s.f, label: `f = ${si(s.f, 'Hz', 3)}`, color: '#9a8f7a' }];
  const cable = s.source === 'cable' ? CABLES[s.cable] : null;
  if (cable?.fRated && cable.fRated <= fHi) vlines.push({ value: cable.fRated, label: `rated ${si(cable.fRated, 'Hz', 2)}`, color: '#8b1e1e', dash: [5, 4] });
  if (s.source === 'geom' && m.fHi <= fHi) vlines.push({ value: m.fHi, label: `TE₁₁ ${si(m.fHi, 'Hz', 3)}`, color: '#8b1e1e', dash: [5, 4] });

  const vs = logspace(1, 10, 120);
  const aDb = (a0 / 100) * s.len;
  return [
    {
      id: 'atten',
      title: 'Attenuation vs frequency',
      subtitle: s.source === 'cable' ? 'line: k₁√f + k₂f fit · dots: data-sheet points' : undefined,
      x: { label: 'Frequency', unit: 'Hz', log: true },
      y: [{ id: 'a', label: 'Attenuation', unit: 'dB/100 m', log: true }],
      series,
      vlines,
      markers,
      legend: series.length > 4 ? 'below' : undefined,
    },
    {
      id: 'swr',
      title: 'Loss vs load VSWR',
      subtitle: `${fLen(s.len)} at ${si(s.f, 'Hz', 3)}`,
      x: { label: 'Load VSWR', unit: '', log: true },
      y: [{ id: 'l', label: 'Loss', unit: 'dB', includeZero: true }],
      series: [
        { label: 'Total loss', x: vs, y: vs.map((v) => totalLossDb(aDb, gammaOf(v))), axis: 'l', width: 2.2 },
        { label: 'Matched loss', x: [1, 10], y: [aDb, aDb], axis: 'l', color: '#9a8f7a', width: 1.2, dash: [5, 3] },
      ],
      markers: [{ x: Math.min(Math.max(s.vswr, 1), 10), y: s.vswr <= 10 ? total : totalLossDb(aDb, gammaOf(10)), axis: 'l', label: `${total.toFixed(2)} dB` }],
    },
  ];
}

function table(s: CoaxLossState): TableSpec {
  const rows = Object.entries(CABLES).map(([k, c]) => {
    const fit = FITS[k];
    const a = fitAtten(fit.k1, fit.k2, s.f);
    const l = (a / 100) * s.len;
    const inRange = s.f >= fit.fLo * 1e6 && s.f <= fit.fHi * 1e6 && (!c.fRated || s.f <= c.fRated);
    return { cable: k, od: c.od, z0: c.z0, a, loss: l, pOut: s.pIn - l, pct: 10 ** (-l / 10), range: inRange ? 'yes' : 'extrapolated' };
  });
  return {
    id: 'compare',
    title: `All cables at ${si(s.f, 'Hz', 4)}, ${fLen(s.len)}, matched`,
    columns: [
      { key: 'cable', label: 'Cable' },
      { key: 'od', label: 'OD', unit: 'mm', align: 'right' },
      { key: 'z0', label: 'Z₀', unit: 'Ω', align: 'right' },
      { key: 'a', label: 'Attenuation', unit: 'dB/100 m', align: 'right' },
      { key: 'loss', label: 'Loss', unit: 'dB', align: 'right' },
      { key: 'pOut', label: 'P out', unit: 'dBm', align: 'right' },
      { key: 'pct', label: 'Delivered', align: 'right' },
      { key: 'range', label: 'In data range' },
    ],
    rows,
    display: rows.map((r) => ({ cable: r.cable, od: (r.od * 1e3).toFixed(2), z0: String(r.z0), a: r.a.toPrecision(3), loss: r.loss.toPrecision(3), pOut: r.pOut.toFixed(1), pct: r.pct < 1e-5 ? '< 0.001 %' : `${(r.pct * 100).toPrecision(3)} %`, range: r.range })),
    note: 'Fit values into a matched load. “Extrapolated”: outside the data sheet’s points or above its stated frequency range.',
  };
}

export const def: CalcDef<CoaxLossState> = {
  id: ID,
  version: '0.1.0',
  method:
    'Matched attenuation α = k₁√f + k₂f fitted (weighted least squares, relative error) to Belden, Times Microwave and ANDREW data-sheet tables, or user k₁/k₂, or the coaxial-line model from geometry (coax-impedance page); total loss with a mismatched load L = 10·log[(e^{2αℓ} − |Γ|²e^{−2αℓ})/(1 − |Γ|²)] (Pozar, Microwave Engineering, §2.7). Length and frequency limits are exact inverses (quadratic in √f for the fit, Brent for geometry).',
  fields,
  defaults,
  solve: {
    default: 'loss',
    analysis: 'loss',
    options: [
      { key: 'loss', label: 'Loss and output power (analysis)' },
      { key: 'len', label: 'Longest cable for a loss limit' },
      { key: 'f', label: 'Highest frequency for a loss limit' },
    ],
  },
  compute,
  examples: [
    { id: 'lmr400-wifi', label: 'LMR-400, 15 m at 2.4 GHz, 1 W', state: defaults() },
    { id: 'rg58-vhf', label: 'RG-58 vs LMR-400: 30 m at 146 MHz into a VSWR 2 antenna', state: { solveFor: 'loss', source: 'cable', cable: 'RG-58/U (Belden 8240)', f: 146e6, fUnit: 'MHz', len: 30, lenUnit: 'm', pIn: 47, vswr: 2, compare: 'flex' } },
    { id: 'len-3db', label: 'Longest LMR-240 for 3 dB at 5.8 GHz', state: { solveFor: 'len', source: 'cable', cable: 'LMR-240 (Times)', f: 5.8e9, fUnit: 'GHz', loss: 3, pIn: 20, vswr: 1, compare: 'flex' } },
    { id: 'heliax-fmax', label: 'Highest frequency for 2 dB over 50 m of ½″ HELIAX', state: { solveFor: 'f', source: 'cable', cable: '½″ HELIAX LDF4-50A', len: 50, lenUnit: 'm', loss: 2, pIn: 40, vswr: 1.2, compare: 'flex' } },
    { id: 'geom-rg58', label: 'From geometry: solid-PE RG-58 dimensions at 1 GHz', state: { solveFor: 'loss', source: 'geom', D: 2.95e-3, d: 0.81e-3, er: 2.25, tanD: 0.0004, sigma: 5.8e7, f: 1e9, fUnit: 'GHz', len: 10, lenUnit: 'm', pIn: 30, vswr: 1, compare: 'flex' } },
    { id: 'rg174-low', label: 'RG-174 at 1 MHz: below the fitted range', state: { solveFor: 'loss', source: 'cable', cable: 'RG-174/U (Belden 8216)', f: 1e6, fUnit: 'MHz', len: 100, lenUnit: 'm', pIn: 30, vswr: 1, compare: 'flex' } },
  ],
};
