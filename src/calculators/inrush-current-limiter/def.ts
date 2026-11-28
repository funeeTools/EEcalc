/** Inrush current limiter — calculator definition (inputs, solve-for, report). DOM-free. */

import type { CalcDef, CalcReport, ErrorDetailItem, GraphSpec, ResultItem, TableSpec } from '@/core/calc/types';
import { InputError, errorReport, failReport } from '@/core/calc/types';
import { bracketE } from '@/core/eseries';
import type { FieldSpec } from '@/core/form/form';
import { U_CAP, U_OHM } from '@/core/unitsets';
import { si } from '@/core/units';
import { K0, T25, V_CTEST, fitBeta, rAt, rcCharge, selfHeat, vPeak } from './model';

export type IclSolve = 'iPk' | 'r25' | 'cBulk';

export interface IclState {
  solveFor: IclSolve;
  supply: 'ac' | 'dc';
  vIn: number;
  lineTol: number;
  rSrc: number;
  rSrcUnit: string;
  cBulk: number;
  cBulkUnit: string;
  kind: 'ntc' | 'res';
  part: string;
  r25: number;
  r25Unit: string;
  tolR: number;
  beta: number;
  tAmb: number;
  delta: number;
  iMaxRated: number;
  rating: 'ctest' | 'energy';
  cTest: number;
  cTestUnit: string;
  eRated: number;
  steady: 'heat' | 'power';
  kFit: number;
  nFit: number;
  bypass: boolean;
  iLoad: number;
  iLim: number;
  iPk: number;
}

const ID = 'power/inrush-current-limiter';
const DELTA_S237 = 17e-3; // W/K, S237 datasheet (in air)

/**
 * TDK (EPCOS) S237 series, B57237S0***M0** datasheet (Oct. 2013): R25, I_max (0…25 °C), C_test at 230 V AC,
 * R_min at I_max (25 °C). δ_th ≈ 17 mW/K for the whole series. B is fitted to (I_max, R_min) with δ_th (fitBeta).
 */
const S237: [number, number, number, number][] = [
  [1, 9.0, 700e-6, 0.038],
  [2.2, 7.0, 700e-6, 0.064],
  [2.5, 6.5, 700e-6, 0.074],
  [4.7, 5.1, 700e-6, 0.12],
  [5, 5.0, 700e-6, 0.125],
  [7, 4.2, 700e-6, 0.172],
  [10, 3.7, 700e-6, 0.223],
  [15, 3.0, 700e-6, 0.346],
  [22, 2.8, 700e-6, 0.383],
  [33, 2.5, 900e-6, 0.507],
  [60, 2.0, 400e-6, 0.66],
];
export interface NtcPart {
  label: string;
  r25: number;
  iMax: number;
  cTest: number;
  rMin: number;
  beta: number;
  /** tangent power law at I_max: R = k·Iⁿ */
  k: number;
  n: number;
}
export const PARTS: Record<string, NtcPart> = Object.fromEntries(
  S237.map(([r25, iMax, cTest, rMin]) => {
    const beta = Math.round(fitBeta(r25, iMax, rMin, DELTA_S237));
    const h = selfHeat(r25, beta, DELTA_S237, iMax, T25);
    const n = Math.round(h.n * 1000) / 1000;
    return [`s237-${r25}`, { label: `TDK S237 ${r25} Ω (B57237S)`, r25, iMax, cTest, rMin, beta, n, k: +(h.r / iMax ** n).toPrecision(4) }];
  }),
);

const applyPart = (r: any, v: string) => {
  const p = PARTS[v];
  if (!p) return;
  Object.assign(r, { iMaxRated: p.iMax, cTest: p.cTest, beta: p.beta, delta: DELTA_S237 * 1000, tolR: 20, rating: 'ctest', kFit: p.k, nFit: p.n });
  if (r.solveFor !== 'r25') r.r25 = p.r25;
};

export const defaults = (): IclState => {
  const p = PARTS['s237-15'];
  return {
    solveFor: 'iPk',
    supply: 'ac',
    vIn: 230,
    lineTol: 10,
    rSrc: 0,
    rSrcUnit: 'Ω',
    cBulk: 220e-6,
    cBulkUnit: 'µF',
    kind: 'ntc',
    part: 's237-15',
    r25: 15,
    r25Unit: 'Ω',
    tolR: 20,
    beta: p.beta,
    tAmb: 40,
    delta: 17,
    iMaxRated: p.iMax,
    rating: 'ctest',
    cTest: p.cTest,
    cTestUnit: 'µF',
    eRated: 50,
    steady: 'heat',
    kFit: p.k,
    nFit: p.n,
    bypass: false,
    iLoad: 1.3,
    iLim: 60,
    iPk: 48,
  };
};

const isNtc = (_s: any, r: any) => r.kind === 'ntc';
const WHY = {
  v: 'The supply voltage is the DC voltage, or the AC line RMS voltage, that is switched on: more than 0.',
  c: 'The bulk capacitance is the capacitor bank charged at switch-on, more than 0.',
  r: 'The limiter resistance is what holds the first current peak down. It must be more than 0; with none, only the wiring and the capacitor’s ESR limit the current.',
  tol: 'The tolerance is the spread of the part’s resistance at 25 °C (±20 % is usual for NTC inrush limiters), from 0 to below 100 %.',
  beta: 'The B value describes how fast the NTC’s resistance falls with temperature: 2500–5000 K for power NTCs.',
  delta: 'The dissipation factor is the power that heats the thermistor body 1 K above the ambient, from its datasheet (S237: about 17 mW/K).',
  ipk: 'The peak inrush current is the first current maximum at switch-on, more than 0.',
} as const;

const fields: FieldSpec[] = [
  {
    kind: 'section',
    title: 'Supply and capacitor',
    fields: [
      { kind: 'select', key: 'supply', label: 'Supply', options: [{ value: 'ac', label: 'AC line → rectifier → bulk C' }, { value: 'dc', label: 'DC bus (hot-plug)' }], help: 'AC: switch-on at the crest of the highest line voltage is the worst case. DC: a step of the full voltage.' },
      { kind: 'number', key: 'vIn', symbol: 'V', label: 'Supply voltage', unit: 'V', min: 1e-3, max: 1e5, limitNote: WHY.v, help: 'AC: line RMS voltage (230, 120 V). DC: bus voltage.' },
      { kind: 'number', key: 'lineTol', symbol: 'Δ_line', label: 'High-line tolerance', suffix: '%', min: 0, max: 50, help: 'How far above nominal the supply can be: +10 % for mains (IEC 60038).' },
      { kind: 'number', key: 'rSrc', symbol: 'R_s', label: 'Source resistance', units: U_OHM, unitKey: 'rSrcUnit', min: 0, max: 1e4, help: 'Line, fuse, bridge rectifier and capacitor ESR in series. 0 is the worst case; a few hundred mΩ is typical for a mains input.' },
      { kind: 'number', key: 'cBulk', symbol: 'C', label: 'Bulk capacitance', units: U_CAP, unitKey: 'cBulkUnit', min: 1e-12, max: 1e6, limitNote: WHY.c, solvable: true, help: 'Total input capacitance charged at switch-on. Solve for it to get the largest bank the limiter’s energy rating allows.' },
    ],
  },
  {
    kind: 'section',
    title: 'Limiter',
    fields: [
      { kind: 'select', key: 'kind', label: 'Limiter', options: [{ value: 'ntc', label: 'NTC thermistor' }, { value: 'res', label: 'Fixed resistor' }], help: 'An NTC is cold (high R) at switch-on and heats to a low resistance in operation. A fixed resistor keeps its value; it is usually bypassed by a relay or MOSFET once the capacitor is charged.' },
      {
        kind: 'select',
        key: 'part',
        label: 'NTC part',
        visible: isNtc,
        options: [...Object.entries(PARTS).map(([value, p]) => ({ value, label: p.label })), { value: 'custom', label: 'Custom' }],
        apply: (v: string, _s, r) => applyPart(r, v),
        help: 'Fills R25, I_max, C_test, δ_th and a B value for a TDK S237 disk (datasheet B57237S, 2013; B fitted to the datasheet R_min at I_max).',
      },
      { kind: 'number', key: 'r25', symbol: 'R₂₅', label: 'Resistance at 25 °C', units: U_OHM, unitKey: 'r25Unit', min: 1e-3, max: 1e9, limitNote: WHY.r, solvable: true, help: 'NTC: zero-power resistance at 25 °C. Fixed resistor: its value. Solve for it to meet a peak-current target in the worst case.' },
      { kind: 'number', key: 'tolR', symbol: 'tol_R', label: 'Resistance tolerance', suffix: '%', min: 0, max: 99, limitNote: WHY.tol, help: 'The low end sets the worst-case peak.' },
      { kind: 'number', key: 'tAmb', symbol: 'T_A', label: 'Max ambient', suffix: '°C', min: -55, max: 170, help: 'Hottest ambient at switch-on and in operation. A warm NTC starts at a lower resistance.' },
      { kind: 'number', key: 'beta', symbol: 'B', label: 'B value', suffix: 'K', min: 500, max: 10000, limitNote: WHY.beta, visible: isNtc, help: 'B₂₅/₁₀₀ from the datasheet. Sets the cold resistance at the ambient and the self-heating curve.' },
      { kind: 'select', key: 'rating', label: 'Energy rating given as', visible: isNtc, options: [{ value: 'ctest', label: 'Max capacitance at 230 V AC (C_test)' }, { value: 'energy', label: 'Max energy (J)' }], help: 'TDK lists the capacitance the part can switch at 230 V AC (IEC 60539-1 test); Ametherm and Eaton list joules.' },
      { kind: 'number', key: 'cTest', symbol: 'C_test', label: 'Max C at 230 V AC', units: U_CAP, unitKey: 'cTestUnit', min: 1e-9, max: 10, visible: (_s, r) => r.kind === 'ntc' && r.rating === 'ctest', help: 'Datasheet test capacitance at 230 V AC (375 V across the NTC at the start). Taken as an energy ½·C_test·(375 V)².' },
      { kind: 'number', key: 'eRated', symbol: 'E_max', label: 'Max energy', unit: 'J', min: 1e-6, max: 1e6, visible: (_s, r) => r.kind === 'res' || r.rating === 'energy', help: 'NTC: datasheet maximum energy. Fixed resistor: its single-pulse energy rating for a pulse as long as the charge (from the pulse-load curve).' },
      { kind: 'number', key: 'iMaxRated', symbol: 'I_max', label: 'Max steady current', unit: 'A', min: 1e-3, max: 1e3, visible: isNtc, help: 'Datasheet maximum continuous current (DC or RMS) for the ambient range; derate above it per the datasheet curve.' },
      { kind: 'number', key: 'delta', symbol: 'δ_th', label: 'Dissipation factor', suffix: 'mW/K', min: 0.1, max: 1e4, limitNote: WHY.delta, visible: (_s, r) => r.kind === 'ntc' && r.steady === 'heat', help: 'Power per kelvin of self-heating, from the datasheet (in air).' },
      { kind: 'select', key: 'steady', label: 'Steady-state model', visible: isNtc, options: [{ value: 'heat', label: 'Self-heating (B and δ_th)' }, { value: 'power', label: 'Power law R = k·Iⁿ (datasheet fit)' }], help: 'Self-heating solves I²R(T) = δ_th(T − T_A). The power law uses a fit of the datasheet resistance–current curve: from two points, n = ln(R₂/R₁)/ln(I₂/I₁), k = R₁/I₁ⁿ.' },
      { kind: 'number', key: 'kFit', symbol: 'k', label: 'Power-law k', unit: 'Ω', min: 1e-6, max: 1e6, visible: (_s, r) => r.kind === 'ntc' && r.steady === 'power', help: 'Resistance at 1 A of the fit R = k·Iⁿ. The presets use the tangent of the self-heating curve at I_max.' },
      { kind: 'number', key: 'nFit', symbol: 'n', label: 'Power-law exponent', min: -3, max: 0, visible: (_s, r) => r.kind === 'ntc' && r.steady === 'power', help: 'Negative: the resistance falls as the current rises (about −1 to −1.5 for disk NTCs).' },
      { kind: 'toggle', key: 'bypass', label: 'Bypassed after start-up', visible: (_s, r) => r.kind === 'res', help: 'A relay or MOSFET shorts the resistor once the capacitor is charged, so it dissipates nothing in operation.' },
    ],
  },
  {
    kind: 'section',
    title: 'Load and target',
    fields: [
      { kind: 'number', key: 'iLoad', symbol: 'I_load', label: 'Load current', unit: 'A', min: 0, max: 1e3, help: 'Steady input current through the limiter (DC, or line RMS for AC): about P / (η · PF · V_min).' },
      { kind: 'number', key: 'iLim', symbol: 'I_lim', label: 'Allowed peak', unit: 'A', min: 1e-6, max: 1e9, limitNote: WHY.ipk, help: 'Largest switch-on peak you accept: from the supply spec, the fuse or breaker, the switch or relay rating, or the upstream supply’s current limit.' },
      { kind: 'number', key: 'iPk', symbol: 'I_pk', label: 'Worst-case peak', unit: 'A', min: 1e-9, max: 1e12, solvable: true, solvedWhen: () => true, onSolve: (_s, r) => (r.solveFor = 'iPk'), help: 'Calculated first current peak at the high-line crest with the cold limiter at its low tolerance and the hottest ambient.' },
    ],
  },
];

const NAME: Record<string, string> = { vIn: 'Supply voltage', lineTol: 'High-line tolerance', rSrc: 'Source resistance', cBulk: 'Bulk capacitance', r25: 'Resistance at 25 °C', tolR: 'Resistance tolerance', tAmb: 'Max ambient', beta: 'B value', cTest: 'Max C at 230 V AC', eRated: 'Max energy', iMaxRated: 'Max steady current', delta: 'Dissipation factor', kFit: 'Power-law k', nFit: 'Power-law exponent', iLoad: 'Load current', iLim: 'Allowed peak', iPk: 'Worst-case peak' };

const fJ = (e: number) => si(e, 'J', 3);
const pct = (x: number) => `${+(x * 100).toPrecision(3)} %`;

export function compute(st: IclState): CalcReport {
  try {
    return run(st);
  } catch (e) {
    return { ...errorReport(ID, e), solveFor: st.solveFor };
  }
}

interface Eval {
  vpk: number;
  rCold: number;
  rNom: number;
  ipk: number;
  eTot: number;
  /** cold resistance at the top of its tolerance (sets the largest energy share when R_s > 0) */
  rHi: number;
  eLim: number;
  eRated: number | null;
}

function evaluate(s: IclState, tA: number): Eval {
  const ntc = s.kind === 'ntc';
  const vpk = vPeak(s.vIn, s.lineTol / 100, s.supply === 'ac');
  const fT = ntc ? rAt(1, s.beta, tA) : 1;
  const rCold = s.r25 * (1 - s.tolR / 100) * fT;
  const rNom = s.r25 * fT;
  const ipk = vpk / (rCold + s.rSrc);
  const eTot = 0.5 * s.cBulk * vpk * vpk;
  // the limiter's share of ½CV² grows with its resistance: take the cold value at the top of the tolerance (heating only lowers it)
  const rHi = s.r25 * (1 + s.tolR / 100) * fT;
  const eLim = (eTot * rHi) / (rHi + s.rSrc);
  const eRated = ntc ? (s.rating === 'ctest' ? 0.5 * s.cTest * V_CTEST * V_CTEST : s.eRated) : s.eRated;
  return { vpk, rCold, rNom, ipk, rHi, eTot, eLim, eRated };
}

function run(st: IclState): CalcReport {
  for (const k of Object.keys(NAME) as (keyof IclState)[]) if (typeof st[k] !== 'number' || !Number.isFinite(st[k] as number)) throw new InputError(`${NAME[k as string]} is not a number.`, [`${NAME[k as string]} needs a finite number, such as 230, 4.7 or 220u.`]);
  const s: IclState = { ...st };
  const ntc = s.kind === 'ntc';
  const sv = s.solveFor;
  const fail = (msg: string, detail: ErrorDetailItem[]) => failReport(ID, msg, detail, { solveFor: sv });
  if (!(s.vIn > 0)) throw new InputError('Supply voltage must be more than 0.', [WHY.v]);
  if (sv !== 'cBulk' && !(s.cBulk > 0)) throw new InputError('Bulk capacitance must be more than 0.', [WHY.c]);
  if (sv !== 'r25' && !(s.r25 > 0)) throw new InputError('Resistance at 25 °C must be more than 0.', [WHY.r]);
  if (!(s.tolR >= 0 && s.tolR < 100)) throw new InputError(`Resistance tolerance (${s.tolR} %) must be from 0 to below 100 %.`, [WHY.tol]);
  if (s.rSrc < 0) throw new InputError('Source resistance cannot be negative.', ['The source resistance is the wiring, rectifier and capacitor ESR in series; 0 Ω is the worst case.']);
  if (s.iLoad < 0) throw new InputError('Load current cannot be negative.', ['The load current flows through the limiter once the supply runs; 0 A (no load) is allowed.']);
  if (ntc && !(s.beta > 0)) throw new InputError('B value must be more than 0.', [WHY.beta]);
  if (ntc && s.steady === 'heat' && !(s.delta > 0)) throw new InputError('Dissipation factor must be more than 0.', [WHY.delta]);
  if (ntc && s.steady === 'power' && !(s.kFit > 0)) throw new InputError('Power-law k must be more than 0.', ['k is the fitted resistance at 1 A, so it is positive.']);
  if (ntc && s.steady === 'power' && s.nFit > 0) throw new InputError(`Power-law exponent (${s.nFit}) cannot be positive.`, ['An NTC’s resistance falls as the current heats it, so the exponent n of R = k·Iⁿ is negative (about −1 to −1.5).']);
  const tA = s.tAmb + K0;
  const vpk = vPeak(s.vIn, s.lineTol / 100, s.supply === 'ac');
  const fT = ntc ? rAt(1, s.beta, tA) : 1;
  const fLow = (1 - s.tolR / 100) * fT;

  if (sv === 'r25') {
    if (!(s.iLim > 0)) throw new InputError('Allowed peak must be more than 0.', [WHY.ipk]);
    const rTot = vpk / s.iLim;
    if (rTot <= s.rSrc)
      return fail(`No limiter is needed: the source resistance (${si(s.rSrc, 'Ω', 3)}) alone keeps the peak (${si(vpk / Math.max(s.rSrc, 1e-300), 'A', 3)}) at or below the allowed peak (${si(s.iLim, 'A', 3)}).`, [
        'At switch-on the empty capacitor is a short circuit, so the first current peak is the peak voltage divided by all the resistance in the loop: the limiter plus the source resistance.',
        { eq: `I_pk = V_pk / (R_cold + R_s) = ${si(vpk, 'V', 4)} / (R_cold + ${si(s.rSrc, 'Ω', 3)})` },
        'Here the source resistance by itself already meets the target, so any limiter only adds margin. If that is intended, solve for the peak with the part you plan to fit; otherwise check the source resistance (it is usually well under 1 Ω) or lower the allowed peak.',
      ]);
    s.r25 = (rTot - s.rSrc) / fLow;
  }
  const ev0 = evaluate(s, tA);
  if (sv === 'cBulk') {
    if (ev0.eRated == null || !(ev0.eRated > 0)) throw new InputError('Max energy must be more than 0.', ['The largest capacitance follows from the limiter’s energy rating; enter it from the datasheet.']);
    s.cBulk = (2 * ev0.eRated * (ev0.rHi + s.rSrc)) / (vpk * vpk * ev0.rHi);
  }
  const ev = evaluate(s, tA);
  s.iPk = ev.ipk;
  const rTot = ev.rNom + s.rSrc;
  const tau = rTot * s.cBulk;

  // ── steady state
  let rHot: number;
  let pSteady: number;
  let tBody: number | null = null;
  let nLocal: number | null = null;
  if (!ntc) {
    rHot = s.bypass ? 0 : s.r25;
    pSteady = s.bypass ? 0 : s.iLoad * s.iLoad * s.r25;
  } else if (s.steady === 'heat') {
    const h = selfHeat(s.r25, s.beta, s.delta / 1000, s.iLoad, tA);
    rHot = h.r;
    pSteady = h.p;
    tBody = h.tK - K0;
    nLocal = h.n;
  } else {
    rHot = s.iLoad > 0 ? s.kFit * Math.pow(s.iLoad, s.nFit) : rAt(s.r25, s.beta, tA);
    if (rHot > rAt(s.r25, s.beta, tA)) rHot = rAt(s.r25, s.beta, tA); // the fit never exceeds the zero-power value
    pSteady = s.iLoad * s.iLoad * rHot;
  }
  const iHot = rHot + s.rSrc > 0 ? vpk / (rHot + s.rSrc) : null; // null: a closed bypass with R_s = 0 leaves only wiring and ESR
  const i0 = s.rSrc > 0 ? vpk / s.rSrc : null;

  // ── checks
  const warnings: string[] = [];
  const notes: string[] = [];
  const target = s.iLim;
  const eUse = ev.eRated != null ? ev.eLim / ev.eRated : null;
  if (eUse != null && eUse > 1) warnings.push(`The limiter must absorb ${fJ(ev.eLim)}, more than its rating (${fJ(ev.eRated!)}): it can crack at switch-on. Use a larger disk (higher energy rating or C_test), or two in series, or a resistor with a bypass.`);
  else if (eUse != null && eUse > 0.8 && sv !== 'cBulk') warnings.push(`The switch-on energy (${fJ(ev.eLim)}) is ${pct(eUse)} of the rating: little margin for a hot restart or a high-line surge. Consider the next size up.`);
  if (ntc && s.iLoad > s.iMaxRated) warnings.push(`The load current (${si(s.iLoad, 'A', 3)}) is above the NTC’s maximum steady current (${si(s.iMaxRated, 'A', 3)}): it would overheat. Choose a part with a higher I_max (usually a lower R25 or a bigger disk).`);
  if (ntc && s.tAmb > 25) notes.push('Above 25 °C ambient the datasheet I_max must be derated (S237: from 25 °C; most other TDK series from 65 °C): check the derating curve.');
  if (ntc && tBody != null && tBody > 250) warnings.push(`The self-heating model puts the disk at ${tBody.toFixed(0)} °C, above the roughly 250 °C TDK states for full load: the part is overloaded.`);
  if (ntc && iHot != null && iHot > 3 * ev.ipk) notes.push(`Hot restart: if the supply drops out briefly the NTC is still hot (${si(rHot, 'Ω', 3)}), and the next switch-on peak is ${si(iHot, 'A', 3)}. Allow cooling time (S237: τ ≈ 90 s) or add a bypassed resistor if this matters.`);
  if (!ntc && !s.bypass && pSteady > 0) notes.push(`The fixed resistor dissipates ${si(pSteady, 'W', 3)} in operation and drops ${si(s.iLoad * s.r25, 'V', 3)}: a relay or MOSFET bypass is the usual fix.`);
  if (s.rSrc > 0) notes.push(`Energy share taken at the cold resistance at +${s.tolR} % and ${s.tAmb} °C (${si(ev.rHi, 'Ω', 3)}); a colder start puts more of ½CV² into the limiter, at most all of it (${fJ(ev.eTot)}).`);
  if (ntc && s.rating === 'ctest') notes.push(`C_test rating taken as ½·C_test·(375 V)². TDK’s test puts 375 V across the NTC with 1 Ω in series, so the part survived up to (R₂₅ + 1 Ω)/R₂₅ = ${((s.r25 + 1) / s.r25).toFixed(2)} × that (cold estimate): the page keeps the conservative value.`);
  if (s.rSrc === 0) notes.push('Source resistance 0 Ω: worst case. Line, bridge and ESR (often 0.1–1 Ω) lower the real peak.');
  if (s.supply === 'ac') notes.push('AC: switch-on at the crest of the high line, charge modelled as a step through R (the line inductance and the sine only lower the peak).');
  if (sv !== 'r25' && ev.ipk > target) warnings.push(`The worst-case peak (${si(ev.ipk, 'A', 3)}) is above the allowed peak (${si(target, 'A', 3)}). Solve for R₂₅ to find the resistance needed.`);
  if (tau * 5 > 0.2 && s.supply === 'ac') notes.push(`5τ = ${si(5 * tau, 's', 3)} is several line cycles: the capacitor charges in steps and the NTC heats meanwhile; the peak estimate stays valid.`);

  // ── results
  const res: ResultItem[] = [];
  const pkTone = ev.ipk > target * (1 + 1e-9) ? 'fail' : undefined;
  const ipkItem: ResultItem = { key: 'iPk', label: 'Worst-case peak inrush', symbol: 'I_pk', value: ev.ipk, unit: 'A', display: si(ev.ipk, 'A', 4), primary: true, solved: true, tone: pkTone, note: `V_pk ${si(vpk, 'V', 4)} / ${si(ev.rCold + s.rSrc, 'Ω', 3)} · allowed ${si(target, 'A', 3)}` };
  const rItem: ResultItem = { key: 'r25', label: sv === 'r25' ? 'R₂₅ needed' : 'Resistance at 25 °C', symbol: 'R₂₅', value: s.r25, unit: 'Ω', display: si(s.r25, 'Ω', 4), primary: sv === 'r25', solved: sv === 'r25', group: sv === 'r25' ? undefined : 'Limiter', note: `cold ${si(ev.rCold, 'Ω', 3)} worst case at ${s.tAmb} °C` };
  const cItem: ResultItem = { key: 'cBulk', label: sv === 'cBulk' ? 'Max bulk capacitance' : 'Bulk capacitance', symbol: 'C', value: s.cBulk, unit: 'F', display: si(s.cBulk, 'F', 4), primary: sv === 'cBulk', solved: sv === 'cBulk', group: sv === 'cBulk' ? undefined : 'Switch-on', note: sv === 'cBulk' ? `at the energy rating ${fJ(ev.eRated ?? 0)}` : undefined };
  const eItem: ResultItem = { key: 'eLim', label: 'Energy into the limiter', symbol: 'E', value: ev.eLim, unit: 'J', display: fJ(ev.eLim), primary: true, tone: eUse == null ? undefined : eUse > 1 ? 'fail' : eUse > 0.8 ? 'warn' : 'pass', note: ev.eRated != null ? `${pct(eUse!)} of ${fJ(ev.eRated)} rated` : '½CV_pk², no rating entered' };
  const pItem: ResultItem = { key: 'pSteady', label: 'Steady-state dissipation', symbol: 'P', value: pSteady, unit: 'W', display: si(pSteady, 'W', 3), primary: true, tone: ntc && s.iLoad > s.iMaxRated ? 'fail' : undefined, note: `R ${si(rHot, 'Ω', 3)} at ${si(s.iLoad, 'A', 3)}` };
  if (sv === 'r25') res.push(rItem, ipkItem, eItem, pItem);
  else if (sv === 'cBulk') res.push(cItem, ipkItem, eItem, pItem);
  else res.push(ipkItem, eItem, pItem);
  if (sv !== 'r25') res.push(rItem);
  if (sv !== 'cBulk') res.push(cItem);
  if (ntc) {
    const above = Object.values(PARTS).find((p) => p.r25 >= s.r25 * (1 - 1e-9));
    if (sv === 'r25') res.push({ key: 'rStd', label: 'Next S237 value', value: above?.r25 ?? null, unit: 'Ω', display: above ? `${si(above.r25, 'Ω', 3)} (peak ${si(vpk / (above.r25 * fLow + s.rSrc), 'A', 3)})` : 'none ≥ R₂₅ (max 60 Ω)', group: 'Limiter' });
  } else {
    const up = bracketE('E12', s.r25)[1];
    res.push({ key: 'rStd', label: 'Next E12 value', value: up, unit: 'Ω', display: `${si(up, 'Ω', 3)} (peak ${si(vpk / (up * (1 - s.tolR / 100) + s.rSrc), 'A', 3)})`, group: 'Limiter' });
  }
  res.push({ key: 'vpk', label: 'Peak voltage', symbol: 'V_pk', value: vpk, unit: 'V', display: si(vpk, 'V', 4), group: 'Switch-on', note: s.supply === 'ac' ? `${s.vIn} V × ${(1 + s.lineTol / 100).toFixed(2)} × √2` : undefined });
  res.push({ key: 'i0', label: 'Peak without limiter', symbol: 'I_pk,0', value: i0, unit: 'A', display: i0 == null ? 'only wiring and ESR (R_s = 0)' : si(i0, 'A', 3), group: 'Switch-on' });
  res.push({ key: 'tau', label: 'Time constant', symbol: 'τ', value: tau, unit: 's', display: si(tau, 's', 3), group: 'Switch-on', note: `charged (5τ) in ${si(5 * tau, 's', 3)}` });
  res.push({ key: 'eTot', label: 'Energy stored in C', symbol: '½CV²', value: ev.eTot, unit: 'J', display: fJ(ev.eTot), group: 'Switch-on', note: 'the same again is lost in R + R_s' });
  res.push({ key: 'rCold', label: 'Cold resistance, worst case', symbol: 'R_cold', value: ev.rCold, unit: 'Ω', display: si(ev.rCold, 'Ω', 4), group: 'Limiter', note: ntc ? `R₂₅ × ${(1 - s.tolR / 100).toFixed(2)} × ${fT.toFixed(3)} (${s.tAmb} °C)` : `−${s.tolR} %` });
  res.push({ key: 'rHot', label: ntc ? 'Hot resistance at load' : 'Resistance in operation', symbol: 'R_hot', value: rHot, unit: 'Ω', display: si(rHot, 'Ω', 3), group: 'Steady state', note: !ntc && s.bypass ? 'bypassed' : undefined });
  res.push({ key: 'vDrop', label: 'Voltage drop', value: s.iLoad * rHot, unit: 'V', display: si(s.iLoad * rHot, 'V', 3), group: 'Steady state' });
  if (tBody != null) res.push({ key: 'tBody', label: 'Disk temperature', symbol: 'T_NTC', value: tBody, unit: '°C', display: `${tBody.toFixed(0)} °C`, group: 'Steady state', note: 'self-heating model' });
  if (nLocal != null && s.iLoad > 0) res.push({ key: 'nLocal', label: 'Local power law', value: nLocal, unit: '', display: `R ≈ ${si(rHot / Math.pow(s.iLoad, nLocal), 'Ω', 3)} · I^${nLocal.toFixed(3)}`, group: 'Steady state', note: 'tangent at the load current' });
  res.push({ key: 'iHot', label: 'Hot-restart peak', symbol: 'I_pk,hot', value: iHot, unit: 'A', display: iHot == null ? 'only wiring and ESR limit it' : si(iHot, 'A', 3), group: 'Steady state', note: ntc ? 'switch-on before the NTC cools' : s.bypass ? 'if the bypass stays closed' : undefined });
  if (ntc && ev.eRated != null && s.rating === 'ctest') res.push({ key: 'cMaxHere', label: 'C_test at this voltage', value: s.cTest * (V_CTEST / vpk) ** 2, unit: 'F', display: si(s.cTest * (V_CTEST / vpk) ** 2, 'F', 3), group: 'Limiter', note: `C_test × (375 V / ${si(vpk, 'V', 3)})²` });

  const report: CalcReport = {
    calc: ID,
    ok: true,
    solveFor: sv,
    results: res,
    graphs: [],
    tables: [],
    warnings,
    notes,
    summary: `${s.supply === 'ac' ? `${s.vIn} V AC` : `${si(s.vIn, 'V', 3)} DC`} into ${si(s.cBulk, 'F', 3)} · ${ntc ? 'NTC' : 'resistor'} ${si(s.r25, 'Ω', 3)} · ${s.tAmb} °C`,
  };
  const okAll = ev.ipk <= target * (1 + 1e-9) && (eUse == null || eUse <= 1) && (!ntc || s.iLoad <= s.iMaxRated);
  report.status = okAll ? { text: 'PASS', tone: 'pass' } : { text: 'CHECK', tone: 'fail' };

  // ── table: the S237 range (NTC) against the target, energy and current
  if (ntc) {
    const rows: Record<string, number | string | null>[] = [];
    const disp: Record<string, string>[] = [];
    const tones: ('pass' | 'warn' | 'fail')[] = [];
    for (const p of Object.values(PARTS)) {
      const rc = p.r25 * (1 - s.tolR / 100) * rAt(1, p.beta, tA);
      const ip = vpk / (rc + s.rSrc);
      const rh = p.r25 * (1 + s.tolR / 100) * rAt(1, p.beta, tA);
      const el = (ev.eTot * rh) / (rh + s.rSrc);
      const er = 0.5 * p.cTest * V_CTEST ** 2;
      const h = selfHeat(p.r25, p.beta, DELTA_S237, s.iLoad, tA);
      const bad = ip > target || el > er || s.iLoad > p.iMax;
      rows.push({ r25: p.r25, ipk: ip, e: el, er, rHot: h.r, p: h.p, iMax: p.iMax });
      disp.push({ r25: si(p.r25, 'Ω', 3), ipk: si(ip, 'A', 3), e: `${fJ(el)} / ${fJ(er)}`, er: fJ(er), rHot: si(h.r, 'Ω', 3), p: si(h.p, 'W', 3), iMax: si(p.iMax, 'A', 2) });
      tones.push(bad ? 'fail' : el > 0.8 * er || ip > 0.9 * target ? 'warn' : 'pass');
    }
    const t: TableSpec = {
      id: 's237',
      title: 'TDK S237 range at these conditions',
      columns: [
        { key: 'r25', label: 'R₂₅', unit: 'Ω' },
        { key: 'ipk', label: 'Worst peak', unit: 'A' },
        { key: 'e', label: 'Energy / rated', unit: 'J' },
        { key: 'rHot', label: 'R at load', unit: 'Ω' },
        { key: 'p', label: 'P at load', unit: 'W' },
        { key: 'iMax', label: 'I_max', unit: 'A' },
      ],
      rows,
      display: disp,
      rowTones: tones,
      note: `Fail: peak above ${si(target, 'A', 3)}, energy above the C_test rating or load above I_max. Warn: energy above 80 % of the rating or peak above 90 % of the target. Self-heating with δ_th = 17 mW/K and the fitted B.`,
    };
    report.tables = [t];
  }

  // ── graphs
  const n = 160;
  const tEnd = 5 * (ev.rCold + s.rSrc) * s.cBulk;
  const ts = Array.from({ length: n + 1 }, (_, j) => (tEnd * j) / n);
  const wave = ts.map((t) => rcCharge(vpk, ev.rCold + s.rSrc, s.cBulk, t));
  const g1: GraphSpec = {
    id: 'wave',
    title: 'Switch-on into the capacitor (worst case, cold limiter)',
    x: { label: 'Time', unit: 's' },
    y: [
      { id: 'i', label: 'Current', unit: 'A', includeZero: true },
      { id: 'v', label: 'Capacitor voltage', unit: 'V', side: 'right', includeZero: true },
    ],
    series: [
      { label: 'Current', x: ts, y: wave.map((w) => w.i), axis: 'i', width: 2.2 },
      { label: 'Capacitor voltage', x: ts, y: wave.map((w) => w.v), axis: 'v', color: '#c47b17', width: 1.6 },
    ],
    hlines: [{ value: target, label: `allowed ${si(target, 'A', 3)}`, axis: 'i', color: '#8b1e1e', dash: [5, 4] }],
    vlines: [{ value: (ev.rCold + s.rSrc) * s.cBulk, label: 'τ' }],
    markers: [{ x: 0, y: ev.ipk, axis: 'i', label: si(ev.ipk, 'A', 3) }],
    legend: 'below',
  };
  report.graphs = [g1];
  if (ntc) {
    const iTop = Math.max(s.iMaxRated * 1.3, s.iLoad * 1.5, 1e-3);
    const is = Array.from({ length: 101 }, (_, j) => (iTop * (j + 1)) / 101);
    const rs = is.map((i) => (s.steady === 'heat' ? selfHeat(s.r25, s.beta, s.delta / 1000, i, tA).r : Math.min(s.kFit * Math.pow(i, s.nFit), rAt(s.r25, s.beta, tA))));
    report.graphs.push({
      id: 'rI',
      title: 'NTC resistance and dissipation vs current (steady state)',
      x: { label: 'Current', unit: 'A' },
      y: [
        { id: 'r', label: 'Resistance', unit: 'Ω', log: true },
        { id: 'p', label: 'Dissipation', unit: 'W', side: 'right', includeZero: true },
      ],
      series: [
        { label: 'R', x: is, y: rs, axis: 'r', width: 2.2 },
        { label: 'P = I²R', x: is, y: is.map((i, j) => i * i * rs[j]), axis: 'p', color: '#c47b17', width: 1.6 },
      ],
      vlines: [
        { value: s.iMaxRated, label: 'I_max', color: '#8b1e1e', dash: [5, 4] },
        ...(s.iLoad > 0 ? [{ value: s.iLoad, label: 'load' }] : []),
      ],
      markers: s.iLoad > 0 ? [{ x: s.iLoad, y: rHot, axis: 'r', label: si(rHot, 'Ω', 3) }] : [],
    });
  }
  report.details = { vpk, rCold: ev.rCold, rNom: ev.rNom, ipk: ev.ipk, eTot: ev.eTot, eLim: ev.eLim, eRated: ev.eRated, tau, rHot, pSteady, tBody, iHot, r25: s.r25, cBulk: s.cBulk };
  return report;
}

export const def: CalcDef<IclState> = {
  id: ID,
  version: '0.1.0',
  method:
    'Worst-case switch-on peak I_pk = V_pk/(R₂₅(1 − tol)·e^{B(1/T_A − 1/T₂₅)} + R_s) at the high-line crest; energy into the limiter ½CV_pk²·R/(R + R_s) against its joule rating or TDK C_test (IEC 60539-1, taken as ½·C_test·(375 V)²); steady state from the self-heating balance I²R(T) = δ_th(T − T_A) with the β model, or a datasheet power law R = k·Iⁿ. Presets: TDK S237 datasheet (2013), B fitted to R_min at I_max. Worked example: Cuhadar (Ametherm), Electronic Design 2013.',
  fields,
  defaults,
  // The R₂₅ and C solves target the allowed peak and the energy rating, not the present design's peak and energy, so
  // the harness "roundtrip" flags from the defaults (R₂₅ 15 → 11.98 Ω, C 220 → 769 µF) are legitimate: a limit, not a sized design.
  solve: {
    default: 'iPk',
    analysis: 'iPk',
    options: [
      { key: 'iPk', label: 'Peak inrush and dissipation of this limiter (analysis)' },
      { key: 'r25', label: 'Resistance for a peak-current target' },
      { key: 'cBulk', label: 'Largest capacitance the energy rating allows' },
    ],
  },
  compute,
  sync: (s) => {
    const p = PARTS[s.part];
    // while R₂₅ is the unknown, its value is not the part's: compare the other datasheet values only
    if (p && s.kind === 'ntc' && ((s.solveFor !== 'r25' && Math.abs(s.r25 - p.r25) > 1e-9 * p.r25) || s.beta !== p.beta || s.iMaxRated !== p.iMax || s.cTest !== p.cTest)) s.part = 'custom';
  },
  examples: [
    { id: 'default', label: '230 V AC SMPS, 220 µF, S237 15 Ω at 40 °C: peak and dissipation', state: defaults() },
    {
      id: 'ametherm',
      label: 'Ametherm worked example: 110 V +10 %, 5000 µF, 30 A at 35 °C → R₂₅',
      state: { ...defaults(), solveFor: 'r25', supply: 'ac', vIn: 110, lineTol: 10, rSrc: 0, cBulk: 5000e-6, kind: 'ntc', part: 'custom', tolR: 0, beta: 3057, tAmb: 35, rating: 'energy', eRated: 250, iMaxRated: 15, delta: 17, iLoad: 0, iLim: 30 },
    },
    {
      id: 'dc48',
      label: '48 V telecom bus hot-plug, 2200 µF, 10 A limit: R₂₅ needed',
      state: { ...defaults(), solveFor: 'r25', supply: 'dc', vIn: 48, lineTol: 25, rSrc: 0.05, cBulk: 2200e-6, kind: 'ntc', part: 's237-10', ...partState('s237-10'), tAmb: 50, iLoad: 2, iLim: 10 },
    },
    {
      id: 'cmax',
      label: 'S237 4.7 Ω on 230 V: largest bulk capacitor it may switch',
      state: { ...defaults(), solveFor: 'cBulk', part: 's237-4.7', ...partState('s237-4.7'), r25: 4.7, iLoad: 3, tAmb: 25, iLim: 120 },
    },
    {
      id: 'resistor',
      label: '400 V DC link, 1 mF, 47 Ω resistor with relay bypass',
      state: { ...defaults(), solveFor: 'iPk', supply: 'dc', vIn: 400, lineTol: 5, rSrc: 0.1, cBulk: 1e-3, cBulkUnit: 'mF', kind: 'res', r25: 47, tolR: 5, eRated: 150, bypass: true, iLoad: 8, iLim: 10 },
    },
  ],
};

function partState(id: string): Partial<IclState> {
  const p = PARTS[id];
  return { r25: p.r25, iMaxRated: p.iMax, cTest: p.cTest, beta: p.beta, delta: 17, tolR: 20, rating: 'ctest', kFit: p.k, nFit: p.n };
}
