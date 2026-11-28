/** Solar panel sizing — calculator definition (inputs, solve-for, report). DOM-free. */

import type { CalcDef, CalcReport, GraphSpec, ResultItem, TableSpec } from '@/core/calc/types';
import { InputError, errorReport, failReport } from '@/core/calc/types';
import type { FieldSpec } from '@/core/form/form';
import { si } from '@/core/units';
import { LOSS_KEYS, type Load, type LossKey, PVWATTS_LOSSES, type SolarInputs, arrayPower, autonomy, batteryAh, energy, lossFactor } from './model';

export type SolarSolve = 'pArray' | 'days' | 'eMax';

export interface SolarState extends Record<LossKey, number> {
  solveFor: SolarSolve;
  loads: Load[];
  etaInv: number;
  psh: number;
  tAmb: number;
  module: string;
  gamma: number;
  noct: number;
  ctrl: 'mppt' | 'pwm';
  etaCtrl: number;
  vCharge: number;
  pMod: number;
  vmp: number;
  isc: number;
  ns: number;
  pArray: number;
  eMax: number;
  chem: string;
  vSys: number;
  dod: number;
  etaBatt: number;
  fCold: number;
  days: number;
  cBatt: number;
}

const ID = 'power/solar-panel-sizing';

/** PVWatts V5 Table 3 temperature coefficients of power, %/°C */
export const MODULES: Record<string, { label: string; gamma: number }> = {
  standard: { label: 'Standard crystalline (−0.47 %/°C)', gamma: -0.47 },
  premium: { label: 'Premium, AR glass (−0.35 %/°C)', gamma: -0.35 },
  thin: { label: 'Thin film (−0.20 %/°C)', gamma: -0.2 },
};

/**
 * Battery presets: usable depth of discharge and round-trip energy efficiency, typical design values (see NOTES.md
 * for their status): deep-cycle lead-acid sized at 50 % DoD for cycle life, ~80 % round trip; LiFePO₄ and NMC
 * Li-ion 80 % DoD, ~95 % round trip.
 */
export const BATTERIES: Record<string, { label: string; dod: number; eta: number }> = {
  lead: { label: 'Lead-acid, deep cycle (AGM/flooded)', dod: 50, eta: 80 },
  lfp: { label: 'LiFePO₄', dod: 80, eta: 95 },
  nmc: { label: 'Li-ion (NMC)', dod: 80, eta: 95 },
};

const load = (name: string, p: number, h: number, kind: 'dc' | 'ac' = 'dc'): Load => ({ name, p, h, kind });

export const defaults = (): SolarState => ({
  solveFor: 'pArray',
  loads: [load('Fridge (average)', 45, 24), load('LED lighting', 30, 5), load('Laptop', 60, 3, 'ac'), load('Router', 10, 24)],
  etaInv: 90,
  psh: 4,
  tAmb: 25,
  module: 'standard',
  gamma: -0.47,
  noct: 45,
  ctrl: 'mppt',
  etaCtrl: 97,
  vCharge: 27,
  pMod: 400,
  vmp: 31,
  isc: 13.9,
  ns: 2,
  pArray: 600,
  eMax: 1500,
  chem: 'lfp',
  vSys: 24,
  dod: 80,
  etaBatt: 95,
  fCold: 100,
  days: 3,
  cBatt: 200,
  ...PVWATTS_LOSSES,
});

const anyAc = (_s: any, r: any) => Array.isArray(r.loads) && r.loads.some((l: Load) => l.kind === 'ac');
const isPwm = (_s: any, r: any) => r.ctrl === 'pwm';

const WHY = {
  psh: 'Peak sun hours are the day’s solar energy on the modules divided by 1 kW/m²: about 1 in a northern winter up to 7 in a desert summer. With none there is nothing to collect.',
  pct: 'Efficiencies and depth of discharge are shares from just above 0 up to 100 %.',
  loss: 'Each loss is a share of the array’s energy, from 0 up to below 100 %.',
  days: 'Days of autonomy is how long the battery alone carries the loads with no sun; it must be more than 0.',
  cBatt: 'The battery capacity is in ampere-hours at the system voltage, more than 0.',
  pArray: 'The array power is its rating at standard test conditions (1000 W/m², 25 °C cell), more than 0.',
  gamma: 'The power temperature coefficient of a PV module is negative: about −0.3 to −0.5 %/°C for silicon, −0.2 to −0.3 %/°C for thin film.',
} as const;

const LOSS_LABEL = {} as Record<LossKey, string>;
const lossField = (key: LossKey, symbol: string, label: string, help: string): FieldSpec => ((LOSS_LABEL[key] = label), { kind: 'number', key, symbol, label, suffix: '%', min: 0, max: 99, limitNote: WHY.loss, help });

const fields: FieldSpec[] = [
  {
    kind: 'section',
    title: 'Loads',
    note: 'Average power and hours per day of each load.',
    fields: [
      {
        kind: 'list',
        key: 'loads',
        addLabel: 'Add load',
        minItems: 1,
        maxItems: 10,
        variant: 'sub',
        itemTitle: (l, i) => l.name || `Load ${i + 1}`,
        create: (prev) => (prev ? { ...prev, name: 'Load' } : load('Load', 10, 4)),
        fields: [
          { kind: 'text', key: 'name', label: 'Name', maxLength: 24 },
          { kind: 'number', key: 'p', symbol: 'P', label: 'Power', unit: 'W', min: 0, max: 1e6, help: 'Average power while on. For a cycling load (fridge) enter its 24 h average, or the running power with its daily running hours.' },
          { kind: 'number', key: 'h', symbol: 't', label: 'Hours per day', suffix: 'h/d', min: 0, max: 24, help: 'Hours the load is on in an average day of the design month.' },
          { kind: 'select', key: 'kind', label: 'Supply', options: [{ value: 'dc', label: 'DC (from the battery bus)' }, { value: 'ac', label: 'AC (through the inverter)' }] },
        ],
      },
      { kind: 'number', key: 'etaInv', symbol: 'η_inv', label: 'Inverter efficiency', suffix: '%', min: 1, max: 100, limitNote: WHY.pct, visible: anyAc, help: 'At the typical AC load, from the inverter datasheet curve (usually 85–95 %; lower at light load).' },
    ],
  },
  {
    kind: 'section',
    title: 'Site and modules',
    fields: [
      { kind: 'number', key: 'psh', symbol: 'PSH', label: 'Peak sun hours', suffix: 'h/d', min: 0.1, max: 12, limitNote: WHY.psh, help: 'Daily irradiation on the tilted array in kWh/m² (= hours at 1 kW/m²) for the design month, usually the worst month of the year. From NREL PVWatts / NSRDB or PVGIS.' },
      { kind: 'number', key: 'tAmb', symbol: 'T_amb', label: 'Daytime ambient', suffix: '°C', min: -40, max: 55, help: 'Average ambient temperature during sun hours in the design month.' },
      {
        kind: 'select',
        key: 'module',
        label: 'Module type',
        options: [...Object.entries(MODULES).map(([value, m]) => ({ value, label: m.label })), { value: 'custom', label: 'Custom' }],
        apply: (v: string, _s, r) => {
          const m = MODULES[v];
          if (m) r.gamma = m.gamma;
        },
        help: 'Sets the power temperature coefficient to the PVWatts V5 value for the module type. Use your module’s datasheet γ_Pmax for a final design.',
      },
      { kind: 'number', key: 'gamma', symbol: 'γ_P', label: 'Power temp. coeff.', suffix: '%/°C', min: -0.8, max: 0, limitNote: WHY.gamma, help: 'Temperature coefficient of P_max from the module datasheet (e.g. −0.35 %/°C).' },
      { kind: 'number', key: 'noct', symbol: 'NOCT', label: 'Nominal cell temp.', suffix: '°C', min: 35, max: 60, help: 'Datasheet NOCT/NMOT: cell temperature at 800 W/m², 20 °C air, 1 m/s wind (typically 42–48 °C). Roof-mounted modules with little air gap run hotter: add a few °C.' },
      { kind: 'number', key: 'pMod', symbol: 'P_mod', label: 'Module power', unit: 'W', min: 1, max: 1000, help: 'STC rating of one module.' },
      { kind: 'number', key: 'vmp', symbol: 'V_mp', label: 'Module V_mp', unit: 'V', min: 1, max: 100, help: 'Maximum-power voltage of one module at STC (a 36-cell “12 V” module ≈ 18 V; 60-cell ≈ 31 V).' },
      { kind: 'number', key: 'isc', symbol: 'I_sc', label: 'Module I_sc', unit: 'A', min: 0.01, max: 30, help: 'Short-circuit current of one module at STC: sets the PV circuit and PWM controller current.' },
      { kind: 'number', key: 'ns', symbol: 'N_s', label: 'Modules per string', min: 1, max: 30, integer: true, help: 'Modules in series in each string. With a PWM controller the string voltage must suit the battery (one 36-cell module per 12 V). With MPPT, keep the cold V_oc below the controller’s PV input limit.' },
    ],
  },
  {
    kind: 'section',
    title: 'Array and controller',
    fields: [
      {
        kind: 'select',
        key: 'ctrl',
        label: 'Charge controller',
        options: [{ value: 'mppt', label: 'MPPT' }, { value: 'pwm', label: 'PWM (array at battery voltage)' }],
        // switching to PWM starts from a lead-acid charging voltage for this system (2.25 V/cell), not one left over from another system
        apply: (v: string, _s, r) => {
          if (v === 'pwm') r.vCharge = +((r.vSys * 13.5) / 12).toPrecision(4);
        },
      },
      { kind: 'number', key: 'etaCtrl', symbol: 'η_ctrl', label: 'MPPT efficiency', suffix: '%', min: 1, max: 100, limitNote: WHY.pct, visible: (_s, r) => r.ctrl === 'mppt', help: 'Conversion plus tracking efficiency from the controller datasheet, typically 95–99 %.' },
      { kind: 'number', key: 'vCharge', symbol: 'V_ch', label: 'Battery charging voltage', unit: 'V', min: 1, max: 100, visible: isPwm, help: 'Average battery voltage while charging. A PWM controller holds the array at this voltage, so the string gives about I_mp × V_ch. Lead-acid ≈ 2.25 V/cell (13.5 V per 12 V); LiFePO₄ ≈ 3.4 V/cell.' },
      { kind: 'number', key: 'pArray', symbol: 'P_STC', label: 'Array power (STC)', unit: 'W', min: 1e-6, max: 1e12, limitNote: WHY.pArray, solvable: true, solvedWhen: (_s, r) => r.solveFor !== 'eMax', onSolve: (_s, r) => (r.solveFor = 'days'), onUnsolve: (_s, r) => (r.solveFor = 'eMax'), help: 'Calculated: the array that covers the daily load in the design month. Given, when checking an existing system.' },
      { kind: 'number', key: 'eMax', symbol: 'E_max', label: 'Max daily load', suffix: 'Wh/d', min: 0, max: 1e10, solvable: true, visible: (_s, r) => r.solveFor === 'eMax', help: 'Largest daily load (with the same mix of loads) the given array supports in the design month.' },
    ],
  },
  {
    kind: 'section',
    title: 'Battery',
    fields: [
      {
        kind: 'select',
        key: 'chem',
        label: 'Battery type',
        options: [...Object.entries(BATTERIES).map(([value, b]) => ({ value, label: b.label })), { value: 'custom', label: 'Custom' }],
        apply: (v: string, _s, r) => {
          const b = BATTERIES[v];
          if (b) Object.assign(r, { dod: b.dod, etaBatt: b.eta });
        },
        help: 'Fills a typical usable depth of discharge and round-trip efficiency. Use the maker’s cycle-life curve to choose DoD for your target life.',
      },
      { kind: 'number', key: 'vSys', symbol: 'V_sys', label: 'System voltage', unit: 'V', min: 1, max: 1000, help: 'Nominal battery bank voltage: 12, 24 or 48 V. Higher voltage means less current and thinner cables.' },
      { kind: 'number', key: 'dod', symbol: 'DoD', label: 'Usable depth', suffix: '%', min: 1, max: 100, limitNote: WHY.pct, help: 'Share of the rated capacity used at the end of the autonomy period: 50 % for long lead-acid life, 80 % for lithium.' },
      { kind: 'number', key: 'etaBatt', symbol: 'η_batt', label: 'Round-trip efficiency', suffix: '%', min: 1, max: 100, limitNote: WHY.pct, help: 'Energy out ÷ energy in: lead-acid about 80 %, lithium about 95 %. The page charges every load watt-hour through the battery (conservative for daytime loads).' },
      { kind: 'number', key: 'fCold', symbol: 'f_T', label: 'Capacity at temp.', suffix: '%', min: 1, max: 120, limitNote: 'The capacity at temperature is a share of the rated capacity: above 0, up to 120 % for a battery kept warmer than its rating temperature.', help: 'Capacity available at the battery’s coldest temperature, from the datasheet: lead-acid loses roughly a fifth near 0 °C.' },
      { kind: 'number', key: 'days', symbol: 'N_d', label: 'Days of autonomy', suffix: 'd', min: 1e-6, max: 1e6, limitNote: WHY.days, solvable: true, solvedWhen: (_s, r) => r.solveFor !== 'pArray', onSolve: (_s, r) => (r.solveFor = 'days'), onUnsolve: (_s, r) => (r.solveFor = 'pArray'), help: 'Days the battery carries the loads with no sun. Longer for critical loads and cloudy climates.' },
      { kind: 'number', key: 'cBatt', symbol: 'C', label: 'Battery capacity', suffix: 'Ah', min: 1e-6, max: 1e9, limitNote: WHY.cBatt, solvable: true, solvedWhen: (_s, r) => r.solveFor === 'pArray', onSolve: (_s, r) => (r.solveFor = 'pArray'), onUnsolve: (_s, r) => (r.solveFor = 'days'), help: 'Rated capacity of the bank at the system voltage (parallel strings add up).' },
    ],
  },
  {
    kind: 'section',
    title: 'PV losses (PVWatts defaults)',
    collapsed: true,
    note: 'Combined as Π(1 − L), as in PVWatts V5.',
    fields: [
      lossField('lSoil', 'L_soil', 'Soiling', 'Dirt, dust, pollen on the modules (PVWatts default 2 %). Dusty, rarely cleaned sites: 5 % or more.'),
      lossField('lShade', 'L_shade', 'Shading', 'Shade from trees, buildings and other rows (default 3 %). Use a site survey.'),
      lossField('lSnow', 'L_snow', 'Snow', 'Snow cover in the design month (default 0 %).'),
      lossField('lMismatch', 'L_mm', 'Mismatch', 'Module-to-module differences in a string (default 2 %).'),
      lossField('lWiring', 'L_wire', 'DC wiring', 'Resistive loss in the DC cables (default 2 %). Long runs at 12 V lose more: check with the voltage-drop page.'),
      lossField('lConn', 'L_conn', 'Connections', 'Connectors and terminals (default 0.5 %).'),
      lossField('lLid', 'L_LID', 'Light-induced degradation', 'Initial power loss in the first months of exposure (default 1.5 %).'),
      lossField('lPlate', 'L_np', 'Nameplate rating', 'Real modules below their label (default 1 %).'),
      lossField('lAge', 'L_age', 'Age', 'Long-term degradation, about 0.5 %/year: e.g. 5 % for a design at year 10 (default 0 %).'),
    ],
  },
];

const NAME: Record<string, string> = { etaInv: 'Inverter efficiency', psh: 'Peak sun hours', tAmb: 'Daytime ambient', gamma: 'Power temp. coeff.', noct: 'Nominal cell temp.', etaCtrl: 'MPPT efficiency', vCharge: 'Battery charging voltage', pMod: 'Module power', vmp: 'Module V_mp', isc: 'Module I_sc', ns: 'Modules per string', pArray: 'Array power', eMax: 'Max daily load', vSys: 'System voltage', dod: 'Usable depth', etaBatt: 'Round-trip efficiency', fCold: 'Capacity at temp.', days: 'Days of autonomy', cBatt: 'Battery capacity' };
const POSITIVE = ['psh', 'pMod', 'vmp', 'isc', 'ns', 'vSys', 'fCold'] as const;

const fWh = (wh: number) => (Math.abs(wh) >= 1e4 ? `${+(wh / 1000).toPrecision(4)} kWh` : `${+wh.toPrecision(4)} Wh`);
const fAh = (ah: number) => `${+ah.toPrecision(4)} Ah`;
const pct = (x: number) => `${+(x * 100).toPrecision(3)} %`;

function inputs(s: SolarState): SolarInputs {
  return {
    loads: s.loads,
    etaInv: s.etaInv / 100,
    psh: s.psh,
    tAmb: s.tAmb,
    noct: s.noct,
    gamma: s.gamma / 100,
    fLoss: lossFactor(LOSS_KEYS.map((k) => s[k])),
    ctrl: s.ctrl,
    etaCtrl: s.etaCtrl / 100,
    vCharge: s.vCharge,
    vmp: s.vmp,
    ns: s.ns,
    etaBatt: s.etaBatt / 100,
  };
}

export function compute(st: SolarState): CalcReport {
  try {
    return run(st);
  } catch (e) {
    return { ...errorReport(ID, e), solveFor: st.solveFor };
  }
}

function validate(st: SolarState): void {
  for (const k of [...Object.keys(NAME), ...LOSS_KEYS] as (keyof SolarState)[]) {
    const v = st[k];
    if (typeof v !== 'number' || !Number.isFinite(v)) throw new InputError(`${NAME[k as string] ?? 'A loss'} is not a number.`, [`${NAME[k as string] ?? 'Each loss'} needs a finite number, such as 4, 95 or 2.5.`]);
  }
  if (!Array.isArray(st.loads) || !st.loads.length) throw new InputError('Add at least one load.', ['The array and battery are sized from the daily energy of the loads: add a load with its power and hours per day.']);
  st.loads.forEach((l, n) => {
    if (!(l.p >= 0)) throw new InputError(`The power of load ${n + 1} cannot be negative.`, ['A load takes power from the system; 0 W is allowed. A source of power (a generator, a second array) is not a load: lower the other loads instead.']);
    if (!(l.h >= 0 && l.h <= 24)) throw new InputError(`The hours of load ${n + 1} (${l.h} h) must be from 0 to 24 a day.`, ['The hours are how long the load runs in one day, so they lie between 0 and 24. For a load that runs part of the time at full power, enter its running hours; for a cycling load, its 24 h average power with 24 h.']);
  });
  for (const k of POSITIVE) if (!(st[k] > 0)) throw new InputError(`${NAME[k]} must be more than 0.`, [k === 'psh' ? WHY.psh : `${NAME[k]} is a physical size that must be positive.`]);
  for (const k of ['etaInv', 'etaCtrl', 'dod', 'etaBatt'] as const) if (!(st[k] > 0 && st[k] <= 100)) throw new InputError(`${NAME[k]} (${st[k]} %) must be more than 0 and at most 100 %.`, [WHY.pct]);
  for (const k of LOSS_KEYS) if (!(st[k] >= 0 && st[k] < 100)) throw new InputError(`Each PV loss must be from 0 to below 100 % (one is ${st[k]} %).`, [WHY.loss]);
}

function run(st: SolarState): CalcReport {
  validate(st);
  const s: SolarState = { ...st, loads: st.loads.map((l) => ({ ...l })) };
  const p = inputs(s);
  const e = energy(p);
  const fail = (msg: string, detail: (string | { eq: string })[]) => failReport(ID, msg, detail, { solveFor: s.solveFor });

  if (s.ctrl === 'pwm' && s.vCharge < s.vSys)
    return fail(`The battery charging voltage (${si(s.vCharge, 'V', 3)}) is below the system voltage (${si(s.vSys, 'V', 3)}).`, [
      'A battery charges only when it is pushed above its own voltage: a nominal 12 V lead-acid battery charges at about 13.5–14.4 V (2.25–2.4 V per cell), a 24 V one at twice that.',
      'A PWM controller holds the modules at this charging voltage, so the page needs it to size the array. It is probably left over from a different system voltage.',
      `To fix it, enter the charging voltage of this battery: about ${si((s.vSys * 13.5) / 12, 'V', 3)} for lead-acid at ${si(s.vSys, 'V', 3)}.`,
    ]);
  if (s.ctrl === 'pwm' && s.vCharge >= s.ns * s.vmp)
    return fail(`The string’s maximum-power voltage (${si(s.ns * s.vmp, 'V', 3)}) is not above the battery charging voltage (${si(s.vCharge, 'V', 3)}): a PWM controller would get only a small, unpredictable part of the modules’ current.`, [
      'A PWM controller connects the array straight to the battery, so the modules run at the battery voltage. Below their maximum-power voltage they deliver nearly their full current; above it the current falls steeply towards zero at the open-circuit voltage, along a curve this page does not model.',
      { eq: `N_s × V_mp = ${s.ns} × ${si(s.vmp, 'V', 3)} = ${si(s.ns * s.vmp, 'V', 3)} ≤ V_ch = ${si(s.vCharge, 'V', 3)}` },
      `To fix it, put more modules in series per string (at least ${Math.floor(s.vCharge / s.vmp) + 1}), use modules with a higher V_mp, or use an MPPT controller.`,
    ]);
  if (s.ctrl === 'mppt' && s.ns * s.vmp <= s.vSys)
    return fail(`The string’s maximum-power voltage (${si(s.ns * s.vmp, 'V', 3)}) is not above the system voltage (${si(s.vSys, 'V', 3)}), so a (step-down) MPPT controller cannot charge the battery from it.`, [
      'An MPPT charge controller is a step-down (buck) converter: it can only lower the array voltage to the battery voltage, so the array must work above the battery at all times, and while charging the battery sits above its nominal voltage.',
      { eq: `N_s × V_mp = ${s.ns} × ${si(s.vmp, 'V', 3)} = ${si(s.ns * s.vmp, 'V', 3)} ≤ V_sys = ${si(s.vSys, 'V', 3)}` },
      `To fix it, put more modules in series per string (at least ${Math.floor((1.2 * s.vSys) / s.vmp) + 1} for some margin when hot), or choose a lower system voltage.`,
    ]);
  if (!(e.eBus > 0))
    return fail('The loads use no energy (0 Wh a day), so there is nothing to size.', [
      'The array and the battery are sized from the energy the loads take each day: the sum of power × hours over all loads.',
      'Every load here has zero power or zero hours. To fix it, enter the loads’ power and their hours per day.',
    ]);

  const pReq = arrayPower(e.eBus, e.yieldPerW, p.etaBatt);
  const dod = s.dod / 100;
  const fc = s.fCold / 100;
  if (s.solveFor === 'pArray' || s.solveFor === 'days') s.pArray = pReq;
  if (s.solveFor === 'pArray') s.cBatt = batteryAh(e.eBus, s.days, s.vSys, dod, fc);
  else s.days = autonomy(s.cBatt, e.eBus, s.vSys, dod, fc);
  const ratio = s.pArray / pReq; // array share of what the profile needs (1 when sized)
  if (s.solveFor === 'eMax') s.eMax = e.eLoad * ratio;

  // ── installed modules and currents
  const strings = Math.max(1, Math.ceil(s.pArray / (s.pMod * s.ns) - 1e-9));
  const nMod = strings * s.ns;
  const pInst = nMod * s.pMod;
  const iscArr = strings * s.isc;
  const iPv = 1.25 * iscArr;
  const iOut = s.ctrl === 'mppt' ? (pInst * p.etaCtrl) / s.vSys : iPv;
  const eArrayDay = s.pArray * e.yieldPerW; // to the bus, Wh/day
  const eInstDay = pInst * e.yieldPerW;
  const cWh = s.cBatt * s.vSys;

  // ── warnings and notes
  const warnings: string[] = [];
  const notes: string[] = [];
  if (s.ctrl === 'pwm') {
    if (e.etaCtrl < 0.7) warnings.push(`PWM uses only ${pct(e.etaCtrl)} of the modules’ power: the string V_mp (${si(s.ns * s.vmp, 'V', 3)}) is far above the battery (${si(s.vCharge, 'V', 3)}). Use an MPPT controller, or modules matched to the battery (36-cell per 12 V).`);
    const vHot = s.ns * s.vmp * (1 + p.gamma * (e.tCell - 25));
    if (vHot < s.vCharge) warnings.push(`On hot days the string V_mp falls to about ${si(vHot, 'V', 3)} at a ${e.tCell.toFixed(0)} °C cell, below the ${si(s.vCharge, 'V', 3)} charging voltage: the PWM controller then charges poorly. Add a module per string or use MPPT. (Estimate: V_mp taken to fall with γ_P.)`);
    notes.push('PWM: the array works at the battery voltage, so it delivers about I_mp × V_ch; module heating barely changes I_mp and is not applied.');
    if (s.vCharge > 1.25 * s.vSys) warnings.push(`The charging voltage (${si(s.vCharge, 'V', 3)}) is far above the ${si(s.vSys, 'V', 3)} system voltage (lead-acid absorption is about 1.2 × nominal): check that it belongs to this battery.`);
  } else {
    const vHot = s.ns * s.vmp * (1 + p.gamma * (e.tCell - 25));
    if (vHot < 1.2 * s.vSys) warnings.push(`On hot days the string V_mp falls to about ${si(vHot, 'V', 3)} at a ${e.tCell.toFixed(0)} °C cell, too close to the battery while it charges (up to about 1.2 × ${si(s.vSys, 'V', 3)}): the MPPT controller cannot track the maximum-power point then. Add a module per string. (Estimate: V_mp taken to fall with γ_P; check the maker’s minimum PV-to-battery voltage margin.)`);
  }
  if (s.days < 1) warnings.push(`Autonomy is under a day (${s.days.toPrecision(3)} d): one cloudy day empties the battery. Stand-alone design guides (IEEE 1562) pick the autonomy from how critical the load is and the site’s weather; enlarge the battery.`);
  if (s.solveFor === 'eMax' && ratio < 1) warnings.push(`The array covers only ${pct(ratio)} of this load profile in the design month: the battery drains day by day. Add ${si(pReq - s.pArray, 'W', 3)} of modules or cut the loads to ${fWh(s.eMax)} a day.`);
  if (s.chem === 'lead' && s.dod > 50) notes.push('Lead-acid above 50 % depth of discharge: cycle life falls steeply; check the maker’s cycle-life curve.');
  if (e.fT > 1) notes.push(`Cold modules (${e.tCell.toFixed(0)} °C cell) give more than their STC power, and a higher V_oc: check the string’s cold V_oc against the controller’s PV input limit.`);
  if (s.psh > 7) notes.push('Over 7 peak sun hours is a desert summer: size for the worst month the system must work in.');
  notes.push('Peak-sun-hour sizing for the design month; every load watt-hour is charged through the battery (conservative for daytime loads).');

  // ── results
  const sv = s.solveFor;
  const res: ResultItem[] = [];
  const pArrayItem: ResultItem = { key: 'pArray', label: sv === 'eMax' ? 'Array power (given)' : 'Array power needed', symbol: 'P_STC', value: s.pArray, unit: 'W', display: si(s.pArray, 'W', 4), primary: true, solved: sv !== 'eMax', note: `${nMod} × ${si(s.pMod, 'W', 3)} modules = ${si(pInst, 'W', 3)}` };
  const cItem: ResultItem = { key: 'cBatt', label: sv === 'pArray' ? 'Battery capacity needed' : 'Battery capacity', symbol: 'C', value: s.cBatt, unit: 'Ah', display: fAh(s.cBatt), primary: sv === 'pArray', solved: sv === 'pArray', group: sv === 'pArray' ? undefined : 'Battery', note: `${fWh(cWh)} at ${si(s.vSys, 'V', 3)}` };
  const daysItem: ResultItem = { key: 'days', label: 'Days of autonomy', symbol: 'N_d', value: s.days, unit: 'd', display: `${+s.days.toPrecision(4)} d`, primary: sv !== 'pArray', solved: sv !== 'pArray', group: sv !== 'pArray' ? undefined : 'Battery', note: s.days < 2 ? `${+(s.days * 24).toPrecision(3)} h` : sv === 'pArray' ? undefined : `${fAh(s.cBatt)} battery` };
  const eLoadItem: ResultItem = { key: 'eLoad', label: 'Daily load energy', symbol: 'E_load', value: e.eLoad, unit: 'Wh', display: `${fWh(e.eLoad)}/day`, primary: sv !== 'eMax', note: e.eAc > 0 ? `${fWh(e.eBus)}/day from the battery bus` : undefined };
  const iItem: ResultItem = { key: 'iCtrl', label: s.ctrl === 'mppt' ? 'Controller output current' : 'Controller current rating', symbol: 'I_ctrl', value: iOut, unit: 'A', display: si(iOut, 'A', 3), primary: true, note: s.ctrl === 'mppt' ? `P_inst·η/V_sys at ${si(s.vSys, 'V', 3)}` : '1.25 × array I_sc (NEC 690.8)' };
  if (sv === 'pArray') res.push(pArrayItem, cItem, eLoadItem, iItem, daysItem);
  else if (sv === 'days') res.push(daysItem, pArrayItem, eLoadItem, iItem, cItem);
  // the hidden max-load box follows the sized array (= the profile), so switching to the check mode round-trips
  if (sv !== 'eMax') res.push({ key: 'eMax', label: 'Max daily load', symbol: 'E_max', value: e.eLoad, unit: 'Wh', display: `${fWh(e.eLoad)}/day`, group: 'Energy', solved: true, note: 'the array is sized for the profile' });
  else {
    res.push({ key: 'eMax', label: 'Max daily load', symbol: 'E_max', value: s.eMax, unit: 'Wh', display: `${fWh(s.eMax)}/day`, primary: true, solved: true, note: 'same mix of loads' });
    res.push({ key: 'profileUse', label: 'Load profile uses', value: 1 / ratio, unit: '', display: `${pct(1 / ratio)} of the array`, primary: true, tone: ratio >= 1 ? 'pass' : 'fail', note: `profile ${fWh(e.eLoad)}/day` });
    res.push(daysItem, iItem, pArrayItem, cItem);
    pArrayItem.primary = false;
    pArrayItem.group = 'Array';
    pArrayItem.solved = false;
    res.push({ key: 'eLoad', label: 'Daily load energy', symbol: 'E_load', value: e.eLoad, unit: 'Wh', display: `${fWh(e.eLoad)}/day`, group: 'Energy' });
  }
  // array side
  res.push({ key: 'pReq', label: 'Array for the load profile', symbol: 'P_req', value: pReq, unit: 'W', display: si(pReq, 'W', 4), group: 'Array' });
  res.push({ key: 'nMod', label: 'Modules', value: nMod, unit: '', display: `${nMod} (${strings} string${strings > 1 ? 's' : ''} of ${s.ns})`, group: 'Array' });
  res.push({ key: 'pInst', label: 'Installed array', symbol: 'P_inst', value: pInst, unit: 'W', display: si(pInst, 'W', 4), group: 'Array', note: `${fWh(eInstDay)}/day to the battery bus` });
  res.push({ key: 'tCell', label: 'Cell temperature', symbol: 'T_cell', value: e.tCell, unit: '°C', display: `${e.tCell.toFixed(1)} °C`, group: 'Array', note: 'NOCT model at 1 kW/m²' });
  res.push({ key: 'fT', label: 'Temperature factor', symbol: 'f_T', value: e.fT, unit: '', display: e.fT.toFixed(4), group: 'Array' });
  res.push({ key: 'fLoss', label: 'PV loss factor', symbol: 'f_loss', value: p.fLoss, unit: '', display: `${p.fLoss.toFixed(4)} (${pct(1 - p.fLoss)} loss)`, group: 'Array' });
  res.push({ key: 'etaCtrlEff', label: s.ctrl === 'mppt' ? 'Controller efficiency' : 'PWM utilisation', symbol: 'η_ctrl', value: e.etaCtrl, unit: '', display: pct(e.etaCtrl), group: 'Array', note: s.ctrl === 'pwm' ? 'V_ch / (N_s·V_mp)' : undefined });
  res.push({ key: 'yieldPerW', label: 'Daily yield per watt', symbol: 'y', value: e.yieldPerW, unit: 'Wh/W', display: `${e.yieldPerW.toPrecision(4)} Wh/W/day`, group: 'Array', note: 'to the battery bus' });
  res.push({ key: 'iscArr', label: 'Array short-circuit current', symbol: 'I_sc,arr', value: iscArr, unit: 'A', display: si(iscArr, 'A', 3), group: 'Currents' });
  res.push({ key: 'iPv', label: 'PV circuit current', symbol: '1.25·I_sc', value: iPv, unit: 'A', display: si(iPv, 'A', 3), group: 'Currents', note: 'NEC 690.8(A)(1)' });
  // energy
  res.push({ key: 'eDc', label: 'DC loads', value: e.eDc, unit: 'Wh', display: `${fWh(e.eDc)}/day`, group: 'Energy' });
  res.push({ key: 'eAc', label: 'AC loads', value: e.eAc, unit: 'Wh', display: `${fWh(e.eAc)}/day`, group: 'Energy', note: e.eAc > 0 ? `${fWh(e.eAc / p.etaInv)}/day at the inverter input` : undefined });
  res.push({ key: 'eBus', label: 'From the battery bus', symbol: 'E_bus', value: e.eBus, unit: 'Wh', display: `${fWh(e.eBus)}/day`, group: 'Energy' });
  res.push({ key: 'eArray', label: 'Array energy to the bus', value: eArrayDay, unit: 'Wh', display: `${fWh(eArrayDay)}/day`, group: 'Energy', note: `${pct(1 - p.etaBatt)} of what is charged is lost in the battery` });
  // battery
  res.push({ key: 'cWh', label: 'Battery energy', value: cWh, unit: 'Wh', display: fWh(cWh), group: 'Battery' });
  res.push({ key: 'cUsable', label: 'Usable energy', value: cWh * dod * fc, unit: 'Wh', display: fWh(cWh * dod * fc), group: 'Battery', note: `DoD ${s.dod} % × f_T ${s.fCold} %` });
  res.push({ key: 'cRate', label: 'Charge current / capacity', value: iOut / s.cBatt, unit: '1/h', display: `C/${+(s.cBatt / iOut).toPrecision(3)}`, group: 'Battery', note: 'at the controller output current' });

  const report: CalcReport = {
    calc: ID,
    ok: true,
    solveFor: sv,
    results: res,
    graphs: [],
    tables: [],
    warnings,
    notes,
    summary: `${fWh(e.eLoad)}/day · ${s.psh} peak sun hours · ${si(s.vSys, 'V', 3)} ${BATTERIES[s.chem]?.label ?? 'battery'} · ${s.ctrl.toUpperCase()}`,
  };
  if (sv === 'eMax') report.status = ratio >= 1 ? { text: 'ARRAY COVERS LOAD', tone: 'pass' } : { text: 'ARRAY TOO SMALL', tone: 'fail' };

  // ── tables
  const loadRows = s.loads.map((l) => ({ name: l.name || 'Load', p: l.p, h: l.h, kind: l.kind.toUpperCase(), e: l.p * l.h, share: e.eLoad > 0 ? (l.p * l.h) / e.eLoad : 0 }));
  const loadTable: TableSpec = {
    id: 'loads',
    title: 'Load energy',
    columns: [
      { key: 'name', label: 'Load', align: 'left' },
      { key: 'p', label: 'Power', unit: 'W' },
      { key: 'h', label: 'Hours/day', unit: 'h' },
      { key: 'kind', label: 'Supply' },
      { key: 'e', label: 'Energy/day', unit: 'Wh' },
      { key: 'share', label: 'Share' },
    ],
    rows: loadRows,
    display: loadRows.map((r) => ({ name: r.name, p: si(r.p, 'W', 3), h: `${+r.h.toPrecision(3)} h`, kind: r.kind, e: fWh(r.e), share: pct(r.share) })),
    note: e.eAc > 0 ? `AC loads are divided by the inverter efficiency (${s.etaInv} %) on the battery side.` : 'All loads on the DC bus.',
  };
  let cum = 1;
  const chain: { name: string; f: number }[] = [
    { name: `Temperature (cell ${e.tCell.toFixed(0)} °C)`, f: e.fT },
    ...LOSS_KEYS.filter((k) => s[k] > 0).map((k) => ({ name: LOSS_LABEL[k], f: 1 - s[k] / 100 })),
    { name: s.ctrl === 'mppt' ? 'MPPT controller' : 'PWM (battery voltage)', f: e.etaCtrl },
    { name: 'Battery round trip', f: p.etaBatt },
    ...(e.eAc > 0 ? [{ name: 'Inverter (AC share only)', f: e.eLoad / e.eBus }] : []),
  ];
  const chainRows = chain.map((c) => ({ name: c.name, f: c.f, cum: (cum *= c.f) }));
  const lossTable: TableSpec = {
    id: 'chain',
    title: 'Loss chain from STC array to the loads',
    columns: [
      { key: 'name', label: 'Stage', align: 'left' },
      { key: 'f', label: 'Factor' },
      { key: 'cum', label: 'Cumulative' },
    ],
    rows: chainRows,
    display: chainRows.map((r) => ({ name: r.name, f: r.f.toFixed(4), cum: pct(r.cum) })),
    note: `Each watt of STC array gives ${(s.psh * cum).toPrecision(4)} Wh a day at the loads (${s.psh} h × ${pct(cum)}).`,
  };
  report.tables = [loadTable, lossTable];

  // ── graphs
  const pshs = Array.from({ length: 81 }, (_, j) => 0.5 + (7.5 * j) / 80);
  const pOf = (h: number) => arrayPower(e.eBus, (e.yieldPerW * h) / s.psh, p.etaBatt);
  const g1: GraphSpec = {
    id: 'psh',
    title: 'Array power needed vs peak sun hours',
    x: { label: 'Peak sun hours', unit: 'h/day' },
    y: [{ id: 'p', label: 'Array power (STC)', unit: 'W', log: true }],
    series: [{ label: `Load ${fWh(e.eLoad)}/day`, x: pshs, y: pshs.map(pOf), axis: 'p', width: 2.2 }],
    hlines: sv === 'eMax' ? [{ value: s.pArray, label: 'given array', axis: 'p', color: '#2f7d4f', dash: [3, 3] }] : [{ value: pInst, label: `installed ${si(pInst, 'W', 3)}`, axis: 'p', color: '#9a8f7a', dash: [4, 4] }],
    vlines: [{ value: s.psh, label: `PSH ${s.psh} h` }],
    markers: [{ x: s.psh, y: pReq, axis: 'p', label: si(pReq, 'W', 3) }],
  };
  const dMax = Math.max(10, 2 * s.days);
  const ds = Array.from({ length: 81 }, (_, j) => (dMax * (j + 1)) / 81);
  const g2: GraphSpec = {
    id: 'days',
    title: 'Battery capacity vs days of autonomy',
    x: { label: 'Days of autonomy', unit: 'd' },
    y: [{ id: 'c', label: 'Battery capacity', unit: 'Ah', includeZero: true }],
    series: [{ label: `DoD ${s.dod} %, f_T ${s.fCold} %`, x: ds, y: ds.map((d) => batteryAh(e.eBus, d, s.vSys, dod, fc)), axis: 'c', width: 2.2 }],
    hlines: sv !== 'pArray' ? [{ value: s.cBatt, label: 'given battery', axis: 'c', color: '#2f7d4f', dash: [3, 3] }] : [],
    markers: [{ x: s.days, y: s.cBatt, axis: 'c', label: `${+s.days.toPrecision(3)} d` }],
  };
  report.graphs = [g1, g2];
  report.details = { ...e, fLoss: p.fLoss, pReq, pArray: s.pArray, cBatt: s.cBatt, days: s.days, eMax: s.eMax, nMod, strings, pInst, iscArr, iPv, iOut, ratio };
  return report;
}

export const def: CalcDef<SolarState> = {
  id: ID,
  version: '0.1.0',
  method:
    'Peak-sun-hour energy balance for a stand-alone PV system (IEEE 1562-2007; Sandia SAND87-7023): P_STC = E_bus / (η_batt · PSH · f_T · f_loss · η_ctrl), battery C = E_bus · N_d / (V_sys · DoD · f_T,batt). PV losses combined as Π(1 − L) with the PVWatts V5 defaults (Dobos 2014, NREL/TP-6A20-62641, Table 6, Eq. 9); module temperature by the NOCT model at 1 kW/m² with γ_P from PVWatts Table 3; PWM utilisation V_ch/(N_s·V_mp); PV circuit current 1.25·I_sc (NEC 690.8(A)(1)).',
  fields,
  defaults,
  solve: {
    default: 'pArray',
    analysis: 'pArray',
    options: [
      { key: 'pArray', label: 'Array and battery for the loads (design)' },
      { key: 'days', label: 'Array for the loads, autonomy of a given battery' },
      { key: 'eMax', label: 'Given array and battery: load supported, autonomy' },
    ],
  },
  compute,
  sync: (s) => {
    const m = MODULES[s.module];
    if (m && s.gamma !== m.gamma) s.module = 'custom';
    const b = BATTERIES[s.chem];
    if (b && (s.dod !== b.dod || s.etaBatt !== b.eta)) s.chem = 'custom';
  },
  examples: [
    { id: 'default', label: '24 V LiFePO₄ cabin, MPPT, 4 sun hours: array and battery', state: defaults() },
    {
      id: 'telemetry',
      label: '12 V telemetry site, PWM + 36-cell modules, lead-acid, 5 days',
      state: { ...defaults(), solveFor: 'pArray', loads: [load('Logger + modem', 6, 24), load('Camera burst', 15, 2)], psh: 2.5, tAmb: 15, module: 'standard', gamma: -0.47, noct: 45, ctrl: 'pwm', vCharge: 13.5, pMod: 100, vmp: 18, isc: 6.1, ns: 1, chem: 'lead', vSys: 12, dod: 50, etaBatt: 80, fCold: 80, days: 5 },
    },
    {
      id: 'van',
      label: 'Camper van, 12 V, given 200 Ah lithium: autonomy',
      state: { ...defaults(), solveFor: 'days', loads: [load('Compressor fridge', 40, 10), load('Lights', 20, 4), load('Water pump', 50, 0.5), load('Laptop', 65, 3, 'ac')], etaInv: 88, psh: 5, tAmb: 28, ctrl: 'mppt', etaCtrl: 97, pMod: 200, vmp: 20.5, isc: 12.6, ns: 1, chem: 'lfp', vSys: 12, dod: 80, etaBatt: 95, fCold: 100, cBatt: 200 },
    },
    // A check of an existing system: its 1.2 kW array is larger than the profile needs (1.13 kW), so solving for the
    // array from this state gives 1.13 kW. The harness "roundtrip" flag from here is legitimate (a budget, not a sized design).
    {
      id: 'check',
      label: 'Existing 1.2 kW array + 10 kWh, 48 V, winter: load supported',
      state: { ...defaults(), solveFor: 'eMax', loads: [load('House DC loads', 40, 24), load('AC appliances', 300, 2, 'ac')], etaInv: 93, psh: 1.8, tAmb: 5, module: 'premium', gamma: -0.35, noct: 44, ctrl: 'mppt', etaCtrl: 97, pMod: 400, vmp: 31, isc: 13.9, ns: 3, pArray: 1200, chem: 'lfp', vSys: 48, dod: 80, etaBatt: 95, fCold: 100, cBatt: 208 },
    },
    {
      id: 'pwm-mismatch',
      label: '60-cell module on a 12 V PWM controller: the mismatch warning',
      state: { ...defaults(), solveFor: 'pArray', loads: [load('Lights', 30, 5), load('Pump', 60, 1)], psh: 5, ctrl: 'pwm', vCharge: 13.5, pMod: 300, vmp: 32, isc: 10, ns: 1, chem: 'lead', vSys: 12, dod: 50, etaBatt: 80, fCold: 100, days: 3 },
    },
  ],
};
