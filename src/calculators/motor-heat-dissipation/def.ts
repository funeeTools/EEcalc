/** Motor heat dissipation — calculator definition. DOM-free. */

import type { CalcDef, CalcReport, GraphSpec, ResultItem } from '@/core/calc/types';
import { InputError, errorReport, failReport } from '@/core/calc/types';
import type { FieldSpec } from '@/core/form/form';
import { si } from '@/core/units';
import { U_POWER } from '@/calculators/induction-motor-slip/def';
import { effectiveRise, m3h, CFM, CLASS_T, RULE_NAME, T_REF_COOLANT, type Ins, type Rule, airDensity, airflow, riseLimit, CP_AIR } from './model';

export type HeatSolve = 'tw' | 'rth' | 'ta';
export interface HeatState {
  solveFor: HeatSolve;
  mode: 'eta' | 'pio';
  pOut: number;
  pOutUnit?: string;
  eta: number;
  etaUnit?: string;
  pIn: number;
  pInUnit?: string;
  rth: number;
  ta: number;
  tw: number;
  ins: Ins;
  rule: Rule;
  dTair: number;
}

const ID = 'motor/motor-heat-dissipation';
const U_PCT: Record<string, number> = { '%': 0.01, 'p.u.': 1 };

/** 7.5 kW IE3 motor (90.4 %), class F insulation, about 0.085 K/W winding-to-air — a typical class-B rise at full load. */
export const defaults = (): HeatState => ({
  solveFor: 'tw', mode: 'eta', pOut: 7500, pOutUnit: 'kW', eta: 0.904, etaUnit: '%', pIn: 8296, pInUnit: 'kW', rth: 0.085, ta: 40, tw: 120, ins: 'F', rule: 'iec', dTair: 10,
});

const fields: FieldSpec[] = [
  {
    kind: 'section', title: 'Losses', fields: [
      {
        kind: 'select', key: 'mode', label: 'Losses from', options: [{ value: 'eta', label: 'Output power and efficiency' }, { value: 'pio', label: 'Input and output power' }],
        // carry the same losses across the switch (a stale input power gave errors after the switch: harness 2026-11-30)
        apply: (v, s, r) => {
          if (v === 'pio' && s.eta > 0) r.pIn = s.pOut / s.eta;
          if (v === 'eta' && s.pIn > 0 && s.pIn >= s.pOut && s.pOut / s.pIn >= 0.01) r.eta = s.pOut / s.pIn;
        },
      },
      { kind: 'number', key: 'pOut', symbol: 'P_out', label: 'Shaft output', units: U_POWER, unitKey: 'pOutUnit', min: 0, max: 1e8, help: 'Mechanical power delivered at the operating point (the rated output at full load).' },
      { kind: 'number', key: 'eta', symbol: 'η', label: 'Efficiency', units: U_PCT, unitKey: 'etaUnit', min: 0.01, max: 1, visible: (s) => s.mode === 'eta', help: 'Efficiency at this load (nameplate or catalogue value at rated load).', limitNote: 'Efficiency is the share of the input that reaches the shaft, so it lies between 0 and 100 %; at 0 % the motor would turn all of an infinite input into heat.' },
      { kind: 'number', key: 'pIn', symbol: 'P_in', label: 'Electrical input', units: U_POWER, unitKey: 'pInUnit', min: 0, max: 1e8, visible: (s) => s.mode === 'pio', help: 'Measured electrical input power (real power, W).' },
    ],
  },
  {
    kind: 'section', title: 'Thermal path', fields: [
      { kind: 'number', key: 'rth', symbol: 'R_th', label: 'Thermal resistance', suffix: 'K/W', min: 1e-6, max: 1e4, solvable: true, help: 'Winding temperature rise per watt of total loss, from a heat run: R_th = (T_W − T_A)/P_L. Typical TEFC motors: about 1 K/W at 100 W down to 0.01 K/W at 100 kW.', limitNote: 'Zero thermal resistance would mean a winding exactly at the air temperature whatever the loss; every real motor heats up.' },
      { kind: 'number', key: 'ta', symbol: 'T_A', label: 'Cooling air', suffix: '°C', min: -60, max: 200, solvable: true, help: 'Temperature of the air entering the motor (the coolant). The standard rise limits assume at most 40 °C.' },
      { kind: 'number', key: 'tw', symbol: 'T_W', label: 'Winding temperature', suffix: '°C', min: -60, max: 1000, solvable: true, help: 'Average winding temperature (resistance method). Solved here, or a target when solving for R_th or the air temperature.' },
    ],
  },
  {
    kind: 'section', title: 'Insulation limit', fields: [
      { kind: 'select', key: 'ins', label: 'Insulation class', options: [{ value: 'B', label: 'B (130 °C)' }, { value: 'F', label: 'F (155 °C)' }, { value: 'H', label: 'H (180 °C)' }] },
      { kind: 'select', key: 'rule', label: 'Rise limit', options: (Object.keys(RULE_NAME) as Rule[]).map((k) => ({ value: k, label: RULE_NAME[k] })) },
    ],
  },
  {
    kind: 'section', title: 'Cooling air', fields: [
      { kind: 'number', key: 'dTair', symbol: 'ΔT_air', label: 'Air temperature rise', suffix: 'K', min: 0.1, max: 200, help: 'How much the air may warm up while carrying the losses away, e.g. through a cabinet or motor room (5–15 K typical).', limitNote: 'Air that does not warm up at all carries no heat away, whatever the flow.' },
    ],
  },
];

const degC = (t: number) => `${t.toFixed(1).replace('-', '−')} °C`;
const NAME: Record<string, string> = { pOut: 'Shaft output', eta: 'Efficiency', pIn: 'Electrical input', rth: 'Thermal resistance', ta: 'Cooling air', tw: 'Winding temperature', dTair: 'Air temperature rise' };

export function compute(st: HeatState): CalcReport {
  try {
    return run(st);
  } catch (err) {
    return errorReport(ID, err);
  }
}

function run(s0: HeatState): CalcReport {
  for (const k of Object.keys(NAME) as (keyof HeatState)[])
    if (typeof s0[k] !== 'number' || !Number.isFinite(s0[k] as number)) throw new InputError(`${NAME[k]} is not a number.`, [`${NAME[k]} needs a finite number.`]);
  const sv = s0.solveFor;
  let pL: number;
  let pIn: number;
  if (s0.mode === 'pio') {
    if (s0.pOut > s0.pIn)
      return failReport(ID, `The shaft output (${si(s0.pOut, 'W', 4)}) is more than the electrical input (${si(s0.pIn, 'W', 4)}).`, [
        'The losses are the input power minus the output power. A motor cannot deliver more power than it takes in, so the input must be the larger of the two.',
        'Check that the input is the real (active) electrical power in watts and the output the shaft power, both at the same load.',
      ], { solveFor: sv });
    pIn = s0.pIn;
    pL = s0.pIn - s0.pOut;
  } else {
    if (!(s0.eta > 0)) throw new InputError('Efficiency must be more than 0.', ['At 0 % efficiency all of the input becomes heat and none reaches the shaft.']);
    pIn = s0.pOut / s0.eta;
    pL = pIn - s0.pOut;
  }
  let { rth, ta, tw } = s0;
  if (sv === 'tw') tw = ta + pL * rth;
  else if (sv === 'rth') {
    if (!(pL > 0))
      return failReport(ID, 'With no losses the winding stays at the air temperature, so no thermal resistance is needed.', ['The thermal resistance sets how far the losses heat the winding above the air. With zero loss there is nothing to dissipate; enter the output and efficiency (or input) of the real operating point.'], { solveFor: sv });
    if (!(tw > ta))
      return failReport(ID, `The target winding temperature (${degC(tw)}) must be above the cooling air (${degC(ta)}).`, [
        'Heat only flows from hot to cold: a winding that dissipates losses is always warmer than the air that cools it.',
        { eq: `R_th = (T_W − T_A) / P_L = (${tw} − ${ta}) / ${si(pL, 'W', 3)}` },
        'Raise the target winding temperature or lower the air temperature.',
      ], { solveFor: sv });
    rth = (tw - ta) / pL;
  } else {
    ta = tw - pL * rth;
    if (ta <= -273.15)
      return failReport(ID, `The losses (${si(pL, 'W', 3)}) heat the winding ${(pL * rth).toFixed(0)} K above the air, more than the target winding temperature (${degC(tw)}) allows with any cooling air.`, [
        'The winding is always warmer than its cooling air by the losses times the thermal resistance. Here that rise alone is larger than the target temperature above absolute zero, so no air, however cold, can hold the winding at the target.',
        { eq: `T_A = T_W − P_L × R_th = ${tw} − ${si(pL, 'W', 3)} × ${rth} K/W = ${ta.toFixed(0)} °C` },
        'Reduce the losses (load or a more efficient motor), lower the thermal resistance with better cooling, or accept a higher winding temperature.',
      ], { solveFor: sv });
  }

  const dT = tw - ta;
  const lim = riseLimit(s0.rule, s0.ins, s0.pOut);
  const tClass = CLASS_T[s0.ins];
  const limEff = lim != null ? effectiveRise(s0.rule, s0.ins, lim, ta) : null; // coolant-corrected rise limit (review 2026-11-30)
  const tAllowed = limEff != null ? ta + limEff : null;
  const pass = limEff == null || dT <= limEff + 1e-9;
  const riseOk = pass;
  const headroom = limEff;
  const pMax = headroom != null && rth > 0 ? Math.max(0, headroom / rth) : null;
  const v = pL > 0 ? airflow(pL, s0.dTair, ta) : 0;
  const rho = airDensity(ta);

  const R: ResultItem[] = [];
  const warnings: string[] = [];
  const notes: string[] = [];
  const item = (key: string, label: string, value: number | string | null, unit: string, display: string, extra: Partial<ResultItem> = {}): ResultItem => ({ key, label, value, unit, display, ...extra });
  if (sv === 'tw') R.push(item('tw', 'Winding temperature', tw, '°C', degC(tw), { symbol: 'T_W', solved: true, primary: true, tone: pass ? undefined : 'fail', note: `rise ${dT.toFixed(1)} K` }));
  if (sv === 'rth') R.push(item('rth', 'Thermal resistance', rth, 'K/W', `${rth.toPrecision(4)} K/W`, { symbol: 'R_th', solved: true, primary: true, note: 'needed for the target T_W' }));
  if (sv === 'ta') R.push(item('ta', 'Max. cooling air', ta, '°C', degC(ta), { symbol: 'T_A', solved: true, primary: true, note: 'for the target T_W' }));
  R.push(item('pL', 'Heat dissipated', pL, 'W', si(pL, 'W', 4), { symbol: 'P_L', primary: true, note: s0.mode === 'eta' ? 'P_out·(1/η − 1)' : 'P_in − P_out' }));
  R.push(item('flow', 'Cooling air flow', v, 'm³/s', `${m3h(v * 3600)} m³/h`, { symbol: 'V̇', primary: true, note: `${m3h(v / CFM)} CFM for ΔT_air ${s0.dTair} K` }));
  const gT = 'Temperature limit';
  R.push(
    item('rise', 'Winding temperature rise', dT, 'K', `${dT.toFixed(1)} K`, { symbol: 'ΔT', group: gT, tone: lim != null ? (riseOk ? 'pass' : 'fail') : undefined, note: limEff != null ? `limit ${limEff.toFixed(1)} K${Math.abs(limEff - (lim as number)) > 1e-9 ? ` (${lim} K at 40 °C)` : ''} · ${RULE_NAME[s0.rule]}, class ${s0.ins}` : 'no limit in the rule for this class' }),
    item('tAllowed', 'Allowed winding temperature', tAllowed, '°C', tAllowed != null ? degC(tAllowed) : '—', { symbol: 'T_W,max', group: gT, tone: tAllowed != null ? (riseOk ? 'pass' : 'fail') : undefined, note: `T_A + rise limit · class ${s0.ins} hot spot ${tClass} °C` }),
    item('pMax', 'Max. losses at this air', pMax, 'W', pMax != null ? si(pMax, 'W', 4) : '—', { symbol: 'P_L,max', group: gT, note: pMax != null && pL > 0 ? `${((100 * pL) / Math.max(pMax, 1e-30)).toFixed(0)} % used` : 'rise limit ÷ R_th' }),
    item('margin', 'Margin to class temperature', tClass - tw, 'K', `${(tClass - tw).toFixed(1).replace('-', '−')} K`, { symbol: 'ΔT_hs', group: gT, note: `${tClass} °C − T_W (average; hot spot is hotter)` }),
  );
  const gA = 'Air and power';
  R.push(
    item('pIn', 'Input power', pIn, 'W', si(pIn, 'W', 4), { symbol: 'P_in', group: gA }),
    item('mdot', 'Air mass flow', rho * v, 'kg/s', si(rho * v, 'kg/s', 4), { symbol: 'ṁ', group: gA, note: `ρ ${rho.toFixed(4)} kg/m³ at ${degC(ta)}` }),
    item('flowCfm', 'Air flow', v / CFM, '', `${m3h(v / CFM)} CFM`, { symbol: 'V̇', group: gA }),
  );
  if (lim == null) warnings.push(`${RULE_NAME[s0.rule]} gives no rise limit for class ${s0.ins} insulation; only the class temperature (${tClass} °C) is checked.`);
  if (!riseOk) warnings.push(`The winding rise (${dT.toFixed(1)} K) exceeds the ${(limEff as number).toFixed(1)} K allowed for class ${s0.ins}${Math.abs(ta - T_REF_COOLANT) > 1e-9 ? ` with ${degC(ta)} air (${lim} K at 40 °C)` : ''}. Reduce the load, improve cooling (lower R_th)${ta > T_REF_COOLANT ? ', cool the air' : ''}, or use a larger frame or class ${s0.ins === 'B' ? 'F' : 'H'} insulation.`);
  if (tw > tClass) warnings.push(`The average winding temperature (${degC(tw)}) is above the class ${s0.ins} limit of ${tClass} °C: the insulation life drops quickly (roughly halving per 10 K over). Reduce losses or improve cooling.`);
  if (ta > T_REF_COOLANT && sv !== 'ta') notes.push('The standard rise limits assume cooling air of at most 40 °C; hotter air uses up part of the allowed rise (checked here through the allowed winding temperature).');
  notes.push('One lumped thermal resistance from the winding to the air carries all losses. Real motors have a hot spot about 10–15 K above the average winding temperature that the resistance method measures.');
  notes.push(`Air at ${(101.325).toFixed(3)} kPa (sea level), c_p ${CP_AIR} J/(kg·K); at altitude the air is thinner and the volume flow must rise in proportion.`);

  return {
    calc: ID, ok: true, solveFor: sv, results: R, tables: [], warnings, notes,
    status: lim != null ? { text: pass ? 'WITHIN LIMIT' : 'OVER LIMIT', tone: pass ? 'pass' : 'fail' } : undefined,
    summary: `P_L = ${si(pL, 'W', 3)} · T_W = ${degC(tw)} (rise ${dT.toFixed(1)} K${lim != null ? ` of ${lim} K` : ''}, class ${s0.ins}) · air ${m3h(v * 3600)} m³/h`,
    details: { pL, pIn, tw, ta, rth, dT, lim, tAllowed, pMax, flow: v, rho, pass },
    graphs: [tempGraph(pL, rth, ta, tw, limEff, tClass), airGraph(pL, ta, s0.dTair, v)],
  };
}

function tempGraph(pL: number, rth: number, ta: number, tw: number, lim: number | null, tClass: number): GraphSpec {
  const pm = Math.max(pL * 1.6, lim != null ? (1.2 * lim) / rth : 0, 1e-3);
  const xs = Array.from({ length: 61 }, (_, k) => (pm * k) / 60);
  const hl: NonNullable<GraphSpec['hlines']> = [{ value: tClass, label: `class ${tClass} °C`, color: '#8b1e1e', dash: [6, 4] }];
  if (lim != null) hl.push({ value: ta + lim, label: `T_A + ${lim.toFixed(0)} K`, color: '#c47b17', dash: [4, 3] });
  return {
    id: 'temp-loss', title: 'Winding temperature vs losses',
    x: { label: 'Losses', unit: 'W' },
    y: [{ id: 't', label: 'Winding temperature', unit: '°C' }],
    series: [{ label: 'T_W', x: xs, y: xs.map((p) => ta + p * rth), color: '#1f4e5f', width: 2 }],
    hlines: hl,
    markers: [{ x: pL, y: tw, label: `${tw.toFixed(1)} °C` }],
  };
}

function airGraph(pL: number, ta: number, dT: number, v: number): GraphSpec {
  const xs = Array.from({ length: 60 }, (_, k) => 1 + (k * 39) / 59);
  return {
    id: 'airflow', title: 'Cooling air flow vs air temperature rise',
    x: { label: 'Air temperature rise', unit: 'K' },
    y: [{ id: 'v', label: 'Air flow (m³/h)', unit: '', includeZero: true }],
    series: [{ label: 'V̇', x: xs, y: xs.map((d) => (pL > 0 ? airflow(pL, d, ta) * 3600 : 0)), color: '#4f8a8b', width: 2 }],
    markers: [{ x: dT, y: v * 3600, label: `${(v * 3600).toPrecision(3)} m³/h` }],
  };
}

export const def: CalcDef<HeatState> = {
  id: ID,
  version: '0.1.1',
  method:
    'P_L = P_in − P_out (or P_out(1/η − 1)); T_W = T_A + P_L·R_th; rise limits by the resistance method from IEC 60034-1:2010 Table 7 and NEMA MG 1 (NEMA “NEMA vs. IEC Motor Standards”), 40 °C reference coolant; cooling air V̇ = P_L/(ρ·c_p·ΔT) with ρ from the ideal-gas law and c_p = 1007 J/(kg·K) (Incropera, Table A.4).',
  fields,
  defaults,
  solve: {
    default: 'tw',
    analysis: 'tw',
    options: [
      { key: 'tw', label: 'Winding temperature from the losses' },
      { key: 'rth', label: 'Thermal resistance for a target winding temperature' },
      { key: 'ta', label: 'Highest cooling-air temperature for a target winding temperature' },
    ],
  },
  compute,
  examples: [
    { id: 'default', label: '7.5 kW IE3 motor at full load, class F insulation, 40 °C air', state: defaults() },
    { id: 'measured', label: 'Heat run: 8.3 kW in, 7.5 kW out, R_th from 115 °C winding', state: { ...defaults(), mode: 'pio', solveFor: 'rth', pIn: 8350, pInUnit: 'kW', tw: 115, ta: 25 } },
    { id: 'hot-room', label: '55 kW 4-pole motor in a 50 °C plant room: over the limit', state: { ...defaults(), pOut: 55000, eta: 0.946, rth: 0.035, ta: 50, ins: 'F', rule: 'iec' } },
    { id: 'max-air', label: 'Class B rise: hottest air for 120 °C winding', state: { ...defaults(), solveFor: 'ta', tw: 120, ins: 'B', rule: 'nema10' } },
    { id: 'small-ic40', label: '370 W fanless (IC40) motor, class B', state: { ...defaults(), pOut: 370, pOutUnit: 'W', eta: 0.73, rth: 0.6, ta: 30, ins: 'B', rule: 'iec40', dTair: 5 } },
  ],
};
