/** Motor efficiency — calculator definition (inputs, solve-for, report). DOM-free. */

import type { CalcDef, CalcReport, GraphSpec, ResultItem, TableSpec } from '@/core/calc/types';
import { InputError, errorReport, failReport } from '@/core/calc/types';
import type { FieldSpec } from '@/core/form/form';
import { si } from '@/core/units';
import { U_SPEED } from '@/calculators/dc-motor-speed/def';
import { HP, U_POWER, U_TORQUE } from '@/calculators/induction-motor-slip/def';
import { IE50, IE60, RPM, type Supply, classOf, ieLimits, inputPower, perAmp, rowLimit, windingLoss } from './model';

export type EffSolve = 'eta' | 'i' | 't';
export interface EffState {
  solveFor: EffSolve;
  supply: Supply;
  v: number;
  i: number;
  pf: number;
  t: number;
  tUnit?: string;
  n: number;
  nUnit?: string;
  eta: number;
  etaUnit?: string;
  freq: '50' | '60';
  poles: '2' | '4' | '6' | '8';
  pN: number;
  pNUnit?: string;
  rW: number;
  rWUnit?: string;
  pC: number;
  hours: number;
  price: number;
}

const ID = 'motor/motor-efficiency';
const U_PCT: Record<string, number> = { '%': 0.01, 'p.u.': 1 };
const U_R: Record<string, number> = { 'Ω': 1, 'mΩ': 1e-3 };

/** A 7.5 kW 4-pole 400 V 50 Hz motor measured at full load (typical IE3 catalogue values). */
export const defaults = (): EffState => ({
  solveFor: 'eta', supply: '3ph', v: 400, i: 14.5, pf: 0.82, t: 49.2, tUnit: 'N·m', n: 1460 * RPM, nUnit: 'rpm', eta: 0.913, etaUnit: '%',
  freq: '50', poles: '4', pN: 7500, pNUnit: 'kW', rW: 0.9, rWUnit: 'Ω', pC: 200, hours: 4000, price: 0.2,
});

const ac = (s: any) => s.supply !== 'dc';
const fields: FieldSpec[] = [
  {
    kind: 'section', title: 'Electrical input', fields: [
      {
        kind: 'select', key: 'supply', label: 'Supply', options: [{ value: '3ph', label: 'Three-phase AC' }, { value: '1ph', label: 'Single-phase AC' }, { value: 'dc', label: 'DC' }],
        // The measured current belongs to the old supply; keep the efficiency (written back by the last solve) and work out
        // the current the new supply needs, instead of comparing the old current with the new supply (mode-switch harness).
        apply: (_v, _s, r) => { if (r.solveFor === 'eta') r.solveFor = 'i'; },
      },
      { kind: 'number', key: 'v', symbol: 'V', label: 'Voltage', unit: 'V', min: 1, max: 1e5, help: 'Three-phase: the line-to-line rms voltage. Single-phase: the rms supply voltage. DC: the terminal voltage.' },
      { kind: 'number', key: 'i', symbol: 'I', label: 'Current', unit: 'A', min: 0, max: 1e5, solvable: true, help: 'Line current (rms on AC), measured at the operating point.' },
      { kind: 'number', key: 'pf', symbol: 'cos φ', label: 'Power factor', min: 0.05, max: 1, visible: ac, help: 'Displacement power factor at the operating point (a power analyser shows it; the nameplate value applies at rated load only).', limitNote: 'An induction motor’s power factor is between about 0.1 at no load and 0.9 at full load; below 0.05 the input power cannot be measured meaningfully from V, I and cos φ.' },
    ],
  },
  {
    kind: 'section', title: 'Mechanical output', fields: [
      { kind: 'number', key: 't', symbol: 'T', label: 'Shaft torque', units: U_TORQUE, unitKey: 'tUnit', min: 0, max: 1e7, solvable: true, help: 'Torque measured at the shaft (torque transducer or dynamometer).' },
      { kind: 'number', key: 'n', symbol: 'n', label: 'Speed', units: U_SPEED, unitKey: 'nUnit', min: 0, max: 1e5, help: 'Shaft speed at the same operating point.' },
      { kind: 'number', key: 'eta', symbol: 'η', label: 'Efficiency', units: U_PCT, unitKey: 'etaUnit', min: 0, max: 1, solvable: true, help: 'Output over input power. Solved here, or entered as a target to find the current or torque.', limitNote: 'A motor cannot deliver more power than it takes in, so its efficiency lies between 0 and 100 %.' },
    ],
  },
  {
    kind: 'section', title: 'IEC 60034-30-1 class', fields: [
      { kind: 'number', key: 'pN', symbol: 'P_N', label: 'Rated output', units: U_POWER, unitKey: 'pNUnit', min: 1, max: 1e8, help: 'Nameplate rated power: it selects the row of the efficiency-class table.' },
      { kind: 'select', key: 'freq', label: 'Rated frequency', options: [{ value: '50', label: '50 Hz' }, { value: '60', label: '60 Hz' }] },
      { kind: 'select', key: 'poles', label: 'Poles', options: [{ value: '2', label: '2 poles (3000/3600 rpm)' }, { value: '4', label: '4 poles (1500/1800 rpm)' }, { value: '6', label: '6 poles (1000/1200 rpm)' }, { value: '8', label: '8 poles (750/900 rpm)' }] },
    ],
  },
  {
    kind: 'section', title: 'Loss breakdown', note: 'Enter 0 to leave a loss out.', fields: [
      { kind: 'number', key: 'rW', symbol: 'R_W', label: 'Winding resistance', units: U_R, unitKey: 'rWUnit', min: 0, max: 1e5, help: 'Hot winding resistance at the operating temperature: line-to-line on three-phase (P_Cu = 1.5·I²·R_LL for Y or Δ), the main or armature winding otherwise.' },
      { kind: 'number', key: 'pC', symbol: 'P_c', label: 'Constant losses', unit: 'W', min: 0, max: 1e8, help: 'Iron plus friction and windage losses from a no-load test (no-load input power minus its winding loss).' },
    ],
  },
  {
    kind: 'section', title: 'Energy cost', fields: [
      { kind: 'number', key: 'hours', symbol: 't_op', label: 'Running hours', suffix: 'h/yr', min: 0, max: 8784, help: 'Hours per year at this operating point (8760 h is continuous duty).', limitNote: 'A year has at most 8784 hours (366 days).' },
      { kind: 'number', key: 'price', symbol: 'c_E', label: 'Energy price', suffix: '/kWh', min: 0, max: 100, help: 'Price per kWh in your currency; costs are shown in the same currency.' },
    ],
  },
];

const pct = (x: number) => `${(100 * x).toFixed(2)} %`;
const money = (x: number) => (Math.abs(x) >= 1e5 ? x.toPrecision(4) : x.toFixed(Math.abs(x) >= 100 ? 0 : 2)).replace('-', '−');
const NAME: Record<string, string> = { v: 'Voltage', i: 'Current', pf: 'Power factor', t: 'Shaft torque', n: 'Speed', eta: 'Efficiency', pN: 'Rated output', rW: 'Winding resistance', pC: 'Constant losses', hours: 'Running hours', price: 'Energy price' };

export function compute(st: EffState): CalcReport {
  try {
    return run(st);
  } catch (err) {
    return errorReport(ID, err);
  }
}

function run(s0: EffState): CalcReport {
  for (const k of Object.keys(NAME) as (keyof EffState)[])
    if (typeof s0[k] !== 'number' || !Number.isFinite(s0[k] as number)) throw new InputError(`${NAME[k]} is not a number.`, [`${NAME[k]} needs a finite number.`]);
  const sv = s0.solveFor;
  const sup = s0.supply;
  const pf = sup === 'dc' ? 1 : s0.pf;
  const w = s0.n;
  let { i, t, eta } = s0;
  if (sv === 'eta') {
    const pIn = inputPower(sup, s0.v, i, pf);
    const pOut = t * w;
    if (!(pIn > 0))
      return failReport(ID, 'The current is 0, so there is no input power to compare the output with.', [
        'Efficiency is the shaft output power divided by the electrical input power. With no current the motor takes no power, and the ratio is undefined.',
        'Enter the current measured at the same operating point as the torque and speed.',
      ], { solveFor: sv });
    if (pOut > pIn)
      return failReport(ID, `The shaft output power (${si(pOut, 'W', 4)}) is more than the electrical input power (${si(pIn, 'W', 4)}).`, [
        'A motor converts electrical power into shaft power and loses some as heat on the way, so the output is always less than the input.',
        { eq: `P_in = ${sup === '3ph' ? '√3 × ' : ''}${si(s0.v, 'V', 4)} × ${si(i, 'A', 4)}${sup === 'dc' ? '' : ` × ${pf}`} = ${si(pIn, 'W', 4)},   P_out = T × ω = ${si(pOut, 'W', 4)}` },
        sup === '3ph' ? 'Check that the voltage is line-to-line (not phase), the current is the line current, and the torque and speed units. Measure all of them at the same load.' : 'Check the units of the torque and speed, the power factor, and that all values were measured at the same load.',
      ], { solveFor: sv });
    eta = pOut / pIn;
  } else if (sv === 'i') {
    if (!(eta > 0))
      return failReport(ID, 'The efficiency must be more than 0 to work out the current.', ['At 0 % efficiency no input current, however large, delivers any shaft power. Enter the target efficiency, e.g. the catalogue value.'], { solveFor: sv });
    i = (t * w) / eta / perAmp(sup, s0.v, pf);
  } else {
    if (!(w > 0))
      return failReport(ID, 'The speed must be more than 0 to work out the torque.', ['The shaft power is torque times angular speed. At standstill any torque gives zero power, so the torque cannot be found from the power. Enter the running speed.'], { solveFor: sv });
    t = (eta * inputPower(sup, s0.v, i, pf)) / w;
  }
  const pIn = inputPower(sup, s0.v, i, pf);
  const pOut = t * w;
  const pL = pIn - pOut;

  const warnings: string[] = [];
  const notes: string[] = [];
  const R: ResultItem[] = [];
  const item = (key: string, label: string, value: number | string | null, unit: string, display: string, extra: Partial<ResultItem> = {}): ResultItem => ({ key, label, value, unit, display, ...extra });
  if (sv === 'i') R.push(item('i', 'Current', i, 'A', si(i, 'A', 4), { symbol: 'I', solved: true, primary: true, note: `P_in ${si(pIn, 'W', 4)}` }));
  if (sv === 't') R.push(item('t', 'Shaft torque', t, 'N·m', si(t, 'N·m', 4), { symbol: 'T', solved: true, primary: true, note: `P_out ${si(pOut, 'W', 4)}` }));
  R.push(item('eta', 'Efficiency', eta, '', pct(eta), { symbol: 'η', solved: sv === 'eta', primary: true, note: 'P_out / P_in' }));
  R.push(item('pL', 'Total losses', pL, 'W', si(pL, 'W', 4), { symbol: 'P_L', primary: true, note: 'P_in − P_out' }));

  // ── efficiency class
  const freq = s0.freq === '60' ? 60 : 50;
  const poles = Number(s0.poles);
  const look = sup === 'dc' || !(pOut > 0) ? null : ieLimits(freq, poles, s0.pN); // no class without output (review 2026-11-30)
  let cls = -1;
  if (look) {
    cls = classOf(eta, look.limits);
    const next = cls < 4 ? look.limits[cls] : null;
    R.push(item('ieClass', 'IEC efficiency class', cls, '', cls === 0 ? 'below IE1' : `IE${cls}`, { symbol: 'IE', primary: true, tone: cls === 0 ? 'warn' : undefined, note: next != null ? `IE${cls + 1} needs ${pct(next)}` : 'meets the highest class in the table' }));
  } else R.push(item('ieClass', 'IEC efficiency class', null, '', '—', { symbol: 'IE', primary: true, note: sup === 'dc' ? 'IEC 60034-30-1 covers AC motors only' : !(pOut > 0) ? 'no shaft output' : 'rated output outside the table' }));

  const gP = 'Power';
  R.push(
    item('pIn', 'Input power', pIn, 'W', si(pIn, 'W', 4), { symbol: 'P_in', group: gP, note: sup === 'dc' ? 'V·I' : sup === '1ph' ? 'V·I·cos φ' : '√3·V·I·cos φ' }),
    item('pOut', 'Output power', pOut, 'W', si(pOut, 'W', 4), { symbol: 'P_out', group: gP, note: `T·ω · ${(pOut / HP).toFixed(2)} hp` }),
    item('load', 'Load', s0.pN > 0 ? pOut / s0.pN : null, '', `${((100 * pOut) / s0.pN).toFixed(1)} % of P_N`, { symbol: 'P/P_N', group: gP }),
  );
  if (sup !== 'dc') R.push(item('s', 'Apparent power', pIn / pf, 'VA', si(pIn / pf, 'VA', 4), { symbol: 'S', group: gP }));

  // ── loss breakdown
  const pCu = windingLoss(sup, i, s0.rW);
  const rest = pL - pCu - s0.pC;
  const gL = 'Loss breakdown';
  const share = (x: number) => (pL > 0 ? `${((100 * x) / pL).toFixed(1)} % of P_L` : '');
  if (s0.rW > 0) R.push(item('pCu', sup === 'dc' ? 'Armature copper loss' : 'Stator copper loss', pCu, 'W', si(pCu, 'W', 4), { symbol: 'P_Cu', group: gL, note: `${sup === '3ph' ? '1.5·I²·R_LL' : 'I²·R'} · ${share(pCu)}` }));
  if (s0.pC > 0) R.push(item('pC', 'Iron + friction', s0.pC, 'W', si(s0.pC, 'W', 4), { symbol: 'P_c', group: gL, note: share(s0.pC) }));
  if (s0.rW > 0 || s0.pC > 0) R.push(item('pRest', sup === '3ph' ? 'Rotor copper + stray' : 'Other losses', rest, 'W', si(rest, 'W', 4), { symbol: 'P_rest', group: gL, note: `remainder · ${share(rest)}`, tone: rest < 0 ? 'warn' : undefined }));
  if (rest < -1e-9 * Math.max(1, pIn) && (s0.rW > 0 || s0.pC > 0)) warnings.push(`The winding and constant losses (${si(pCu + s0.pC, 'W', 3)}) add up to more than the total loss (${si(pL, 'W', 3)}). Check the winding resistance (it should be the hot, line-to-line value) and the no-load loss, or the measured efficiency is too high.`);

  // ── energy and cost
  const hrs = s0.hours;
  const ePerYr = (pIn * hrs) / 1000; // kWh
  const gE = 'Energy (at this operating point)';
  R.push(
    item('energy', 'Energy per year', ePerYr * 3.6e6, 'J', `${ePerYr.toFixed(ePerYr < 100 ? 1 : 0)} kWh`, { symbol: 'E', group: gE, note: `${hrs} h × P_in` }),
    item('cost', 'Energy cost per year', ePerYr * s0.price, '', money(ePerYr * s0.price), { symbol: 'C', group: gE, note: `at ${s0.price}/kWh` }),
    item('lossCost', 'Cost of the losses', ((pL * hrs) / 1000) * s0.price, '', money(((pL * hrs) / 1000) * s0.price), { symbol: 'C_L', group: gE, note: `${((pL * hrs) / 1000).toFixed(0)} kWh of heat` }),
  );

  const tables: TableSpec[] = [];
  if (look && pOut > 0) {
    const rows: Record<string, number | string | null>[] = [];
    const disp: Record<string, string>[] = [];
    for (let k = 1; k <= 4; k++) {
      const e = look.limits[k - 1];
      const pin = pOut / e;
      const c = ((pin * hrs) / 1000) * s0.price;
      const d = ((pIn - pin) * hrs * s0.price) / 1000;
      rows.push({ cls: `IE${k}`, eta: e, pIn: pin, loss: pin - pOut, kwh: (pin * hrs) / 1000, cost: c, saving: d });
      disp.push({ cls: `IE${k}`, eta: pct(e), pIn: si(pin, 'W', 4), loss: si(pin - pOut, 'W', 3), kwh: ((pin * hrs) / 1000).toFixed(0), cost: money(c), saving: money(d) });
    }
    tables.push({
      id: 'classes', title: `IE class limits, ${s0.poles}-pole ${freq} Hz, row ${look.row.kw} kW, at this output (${si(pOut, 'W', 3)})`,
      columns: [{ key: 'cls', label: 'Class', align: 'left' }, { key: 'eta', label: 'η limit' }, { key: 'pIn', label: 'P_in' }, { key: 'loss', label: 'Losses' }, { key: 'kwh', label: 'kWh/yr' }, { key: 'cost', label: 'Cost/yr' }, { key: 'saving', label: 'Saving vs this motor' }],
      rows, display: disp,
      note: 'A motor exactly at each class limit delivering the same output for the same hours. A negative saving means that class limit costs more per year than this motor.',
    });
    const up = cls >= 1 && cls < 4 ? rows[cls] : null;
    if (up) R.push(item('saveNext', `Saving at the IE${cls + 1} limit`, up.saving as number, '', money(up.saving as number), { symbol: 'ΔC', group: gE, note: 'per year, same output and hours' }));
    if (cls === 0) R.push(item('saveIE3', 'Saving at the IE3 limit', rows[2].saving as number, '', money(rows[2].saving as number), { symbol: 'ΔC', group: gE, note: 'per year, same output and hours' }));
    if (look.how === 'next-higher') notes.push(`${si(s0.pN, 'W', 3)} is not a power in the 50 Hz table: it is judged against the next higher row (${look.row.kw} kW), whose limits are the stricter ones. The standard interpolates between rows with a formula this page does not reproduce, so the class near a limit may be one step low.`);
    if (look.how === 'midpoint') notes.push(`${si(s0.pN, 'W', 3)} is between table powers: the standard’s 60 Hz rule takes the ${look.row.kw} kW row (the upper row from the midpoint up, otherwise the lower).`);
  }
  if (!look && sup !== 'dc' && pOut > 0) warnings.push(freq === 60 ? 'The 60 Hz class table on this page covers 1.1–375 kW only (the rows below and above could not be checked against the standard), so no class is given.' : 'IEC 60034-30-1 covers 0.12 kW to 1000 kW; no class is given outside that range.');
  if (look && s0.pN > 0 && Math.abs(pOut / s0.pN - 1) > 0.1) warnings.push(`The output (${si(pOut, 'W', 3)}) is ${((100 * pOut) / s0.pN).toFixed(0)} % of the rated output. Efficiency classes are defined at rated load, so the class shown is only indicative: measure at 100 % load (IEC 60034-2-1) to classify the motor.`);
  if (sup !== 'dc' && w > 0) {
    const nsync = (120 * freq) / poles;
    const nr = w / RPM;
    if (nr > nsync * 1.02 || nr < nsync * 0.85) warnings.push(`The speed (${nr.toFixed(0)} rpm) does not fit a ${poles}-pole motor on ${freq} Hz (synchronous ${nsync} rpm). Check the pole count: it selects the class column.`);
  }
  if (eta > 0.985) warnings.push(`An efficiency of ${pct(eta)} is above any industrial motor (the best IE4/IE5 machines reach about 97 %). Check the measurements.`);
  if (sup === 'dc') notes.push('IEC 60034-30-1 efficiency classes apply to AC motors; for a DC motor only the measured efficiency is shown.');
  notes.push('Direct method (IEC 60034-2-1): input and output measured at the same load. A 1 % error in the torque or input power gives about a 1 % error in η, which is a whole class step on large motors.');

  const graphs: GraphSpec[] = [];
  if (sup !== 'dc') graphs.push(classGraph(freq, poles, s0.pN, eta));
  graphs.push(costGraph(pIn, pOut, look?.limits ?? null, s0.price, hrs));
  return {
    calc: ID, ok: true, solveFor: sv, results: R, graphs, tables, warnings, notes,
    summary: `${sup === 'dc' ? 'DC' : sup === '1ph' ? '1-phase' : '3-phase'} ${si(s0.v, 'V', 3)}, ${si(i, 'A', 3)} → ${si(t, 'N·m', 3)} at ${(w / RPM).toFixed(0)} rpm · η = ${pct(eta)}${look ? ` · ${cls === 0 ? 'below IE1' : `IE${cls}`}` : ''}`,
    details: { pIn, pOut, pL, pCu, rest, eta, i, t, cls, limits: look?.limits ?? null, row: look?.row.kw ?? null, how: look?.how ?? null },
  };
}

function classGraph(freq: 50 | 60, poles: number, pN: number, eta: number): GraphSpec {
  const tab = freq === 50 ? IE50 : IE60;
  const cols = ['#9a8f7a', '#4f8a8b', '#1f4e5f', '#2f7d4f'];
  return {
    id: 'classes', title: `IE class limits (${poles}-pole, ${freq} Hz)`,
    x: { label: 'Rated output', unit: 'W', log: true },
    y: [{ id: 'e', label: 'Nominal efficiency', unit: '%' }],
    series: [1, 2, 3, 4].map((k) => ({ label: `IE${k}`, x: tab.map((r) => r.kw * 1000), y: tab.map((r) => 100 * rowLimit(r, k, poles)), color: cols[k - 1], width: k === 3 ? 2 : 1.4 })),
    markers: [{ x: pN, y: 100 * eta, label: `η ${(100 * eta).toFixed(1)} %`, color: '#c47b17' }],
  };
}

function costGraph(pIn: number, pOut: number, lim: number[] | null, price: number, hrs: number): GraphSpec {
  const xs = Array.from({ length: 41 }, (_, k) => (8760 * k) / 40);
  const series: NonNullable<GraphSpec['series']> = [{ label: 'this motor', x: xs, y: xs.map((h) => (pIn * h * price) / 1000), color: '#c47b17', width: 2.2 }];
  if (lim && pOut > 0) [2, 3, 4].forEach((k, j) => series.push({ label: `IE${k} limit`, x: xs, y: xs.map((h) => ((pOut / lim[k - 1]) * h * price) / 1000), color: ['#4f8a8b', '#1f4e5f', '#2f7d4f'][j], width: 1.3, dash: [5, 3] }));
  return {
    id: 'cost', title: 'Energy cost per year vs running hours',
    x: { label: 'Running hours per year (h)', unit: '' },
    y: [{ id: 'c', label: 'Energy cost per year', unit: '', includeZero: true }],
    series,
    vlines: [{ value: hrs, label: `${hrs} h`, color: '#9a8f7a', dash: [4, 3] }],
  };
}

export const def: CalcDef<EffState> = {
  id: ID,
  version: '0.1.1',
  method:
    'η = P_out/P_in with P_in = V·I (DC), V·I·cos φ (1-phase) or √3·V_L·I_L·cos φ (3-phase) and P_out = T·ω (IEC 60034-2-1 direct method); stator copper loss 1.5·I²·R_LL; class limits IE1–IE4 from IEC 60034-30-1:2014 as tabulated in ABB technical note 9AKK107319 (50 Hz) and SASO IEC 60034-30-1:2017 Tables 2–5 with the midpoint rule (60 Hz, 1.1–375 kW).',
  fields,
  defaults,
  solve: {
    default: 'eta',
    analysis: 'eta',
    options: [
      { key: 'eta', label: 'Efficiency from input and output' },
      { key: 'i', label: 'Current for a target efficiency' },
      { key: 't', label: 'Torque for a target efficiency' },
    ],
  },
  compute,
  examples: [
    { id: 'default', label: '7.5 kW 4-pole 400 V 50 Hz motor at full load', state: defaults() },
    { id: 'nema-10hp', label: '10 hp 4-pole 460 V 60 Hz motor (7.5 kW row)', state: { ...defaults(), v: 460, i: 12.1, pf: 0.84, t: 40.4, n: 1765 * RPM, freq: '60', pN: 7500, rW: 1.1, pC: 180 } },
    { id: 'old-11kw', label: 'Old 11 kW motor below IE1: savings from an upgrade', state: { ...defaults(), i: 21.6, pf: 0.85, t: 71.6, n: 1465 * RPM, pN: 11000, rW: 0.7, pC: 420, hours: 6000 } },
    { id: '1ph-current', label: 'Single-phase 0.75 kW, 230 V: current for 75 % efficiency', state: { ...defaults(), solveFor: 'i', supply: '1ph', v: 230, pf: 0.9, t: 5.0, n: 1440 * RPM, eta: 0.75, pN: 750, pNUnit: 'W', rW: 3.5, pC: 60 } },
    { id: 'dc-24v', label: 'DC 24 V motor: 10 A, 0.6 N·m at 3000 rpm', state: { ...defaults(), supply: 'dc', v: 24, i: 10, t: 0.6, n: 3000 * RPM, pN: 200, pNUnit: 'W', rW: 0.15, pC: 20, hours: 2000 } },
  ],
};
