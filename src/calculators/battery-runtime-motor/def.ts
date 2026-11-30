/** Battery runtime of a motor load — calculator definition (inputs, solve-for, report). DOM-free. */

import { invert } from '@/core/calc/solve';
import type { CalcDef, CalcReport, GraphSpec, ResultItem, TableSpec } from '@/core/calc/types';
import { InputError, errorReport, failReport } from '@/core/calc/types';
import type { FieldSpec } from '@/core/form/form';
import { si } from '@/core/units';
import { CHEMS, U_CAPY, U_TIME, fCap, fT } from '../battery-life/def';
import { HOUR } from '../battery-life/model';
import { type MotorLoad, type PackIn, avgBatteryCurrent, loadBatteryCurrent, runtime, runtimePerLoad } from './model';

export type BrmSolve = 'tRun' | 'cap';

export interface BrmState {
  solveFor: BrmSolve;
  chem: string;
  ns: number;
  cap: number;
  capUnit: string;
  vNom: number;
  vEnd: number;
  vCut: number;
  hRated: number;
  k: number;
  dod: number;
  fTemp: number;
  loads: MotorLoad[];
  tRun: number;
  tRunUnit: string;
}

/** Pack chemistries for motor systems (shared presets of the battery life page). */
const CHEM_KEYS = ['liion', 'lfp', 'nimh', 'lead'] as const;

const motor = (name: string, i: number, v: number, duty: number, eff = 90): MotorLoad => ({ name, kind: 'motor', i, v, duty, eff });
const other = (name: string, i: number, duty = 100): MotorLoad => ({ name, kind: 'other', i, v: 0, duty, eff: 100 });

export const defaults = (): BrmState => ({
  solveFor: 'tRun',
  chem: 'liion',
  ns: 2,
  cap: 2200 * 3.6,
  capUnit: 'mAh',
  vNom: CHEMS.liion.v[0],
  vEnd: CHEMS.liion.v[1],
  vCut: 2 * CHEMS.liion.v[1],
  hRated: CHEMS.liion.h * HOUR,
  k: 1,
  dod: 100,
  fTemp: 100,
  loads: [motor('Left motor', 0.6, 5, 70), motor('Right motor', 0.6, 5, 70), other('Controller', 0.08)],
  tRun: 2 * HOUR,
  tRunUnit: 'h',
});

const WHY = {
  cap: 'The capacity is the charge the pack delivers from full to its end voltage; with no capacity there is nothing to run on.',
  dod: 'The usable depth is the share of the capacity you allow to be used: 100 % down to the end voltage, less for long cycle life (lead-acid is often limited to 50 %).',
  fTemp: 'The temperature factor is the share of the rated capacity available at your operating temperature, read from the data-sheet curve; 0 % would mean no capacity.',
  k: 'Peukert’s exponent is 1 for an ideal cell and 1.1–1.3 for lead-acid; below 1 a cell would give more capacity the harder it is driven, which no real cell does.',
  tRun: 'The runtime is how long the pack lasts: 1 s to 10 years covers any battery-powered motor.',
  vCut: 'The cutoff is the pack voltage at which the driver or battery protection switches off.',
};

const fields: FieldSpec[] = [
  {
    kind: 'section',
    title: 'Battery pack',
    fields: [
      {
        kind: 'select', key: 'chem', label: 'Chemistry',
        options: [...CHEM_KEYS.map((value) => ({ value, label: CHEMS[value].label })), { value: 'custom', label: 'Custom' }],
        apply: (v: string, _s, r) => {
          const c = CHEMS[v];
          if (!c) return;
          // keep the pack voltage about the same (the motors were sized for it): 2S Li-ion → 6S NiMH
          if (r.vNom > 0) r.ns = Math.min(200, Math.max(1, Math.round((r.ns * r.vNom) / c.v[0])));
          Object.assign(r, { vNom: c.v[0], vEnd: c.v[1], hRated: c.h * HOUR, k: c.k, dod: c.dod, vCut: r.ns * c.v[1] });
        },
        help: 'Fills typical cell voltages, the rated discharge time, the Peukert exponent and the usable depth (shared with the battery life page). Replace them with your cells’ data-sheet values.',
      },
      { kind: 'number', key: 'ns', symbol: 'N_s', label: 'Cells in series', min: 1, max: 200, integer: true, help: '2S, 3S… Series cells add voltage, not capacity. For parallel strings enter the total capacity.' },
      { kind: 'number', key: 'cap', symbol: 'C', label: 'Rated capacity', units: U_CAPY, unitKey: 'capUnit', min: 0.036, max: 3.6e9, limitNote: WHY.cap, solvable: true, help: 'Data-sheet capacity of the pack, rated at the discharge time below. When solved: the capacity for the target runtime.' },
      { kind: 'number', key: 'vNom', symbol: 'V_nom', label: 'Nominal cell voltage', unit: 'V', min: 0.5, max: 5, help: 'Mid-discharge plateau of one cell; the pack voltage N_s·V_nom sets the battery current of the motor loads.' },
      { kind: 'number', key: 'vEnd', symbol: 'V_end', label: 'End-of-discharge', unit: 'V', min: 0.1, max: 5, help: 'Cell voltage at which the rated capacity ends.' },
      { kind: 'number', key: 'vCut', symbol: 'V_cut', label: 'Cutoff (pack)', unit: 'V', min: 0.1, max: 1000, limitNote: WHY.vCut, help: 'Pack voltage at which the driver’s undervoltage lockout or the battery protection stops the system. It is checked against N_s·V_end and the motor voltages but does not change the runtime: above N_s·V_end lower the usable depth by the share the discharge curve gives.' },
    ],
  },
  {
    kind: 'section',
    title: 'Derating',
    collapsed: true,
    fields: [
      { kind: 'number', key: 'dod', symbol: 'DoD', label: 'Usable depth', suffix: '%', min: 1, max: 100, limitNote: WHY.dod, help: 'Share of the rated capacity you allow to be used.' },
      { kind: 'number', key: 'fTemp', symbol: 'f_T', label: 'Capacity at temp.', suffix: '%', min: 1, max: 120, limitNote: WHY.fTemp, help: 'Capacity available at the operating temperature, from the cell data sheet (cold costs most). 100 % at 20–25 °C.' },
      { kind: 'number', key: 'k', symbol: 'k', label: 'Peukert exponent', min: 1, max: 2, limitNote: WHY.k, help: 'Lead-acid 1.1–1.3 (fit from two data-sheet points: k = ln(t₂/t₁)/ln(I₁/I₂)). Leave 1 for lithium and NiMH and enter the capacity at your current instead.' },
      { kind: 'number', key: 'hRated', symbol: 'H', label: 'Rated at (hours)', units: { h: 3600 }, unitKey: 'hUnit', defaultUnit: 'h', unitFamily: 'none', min: 360, max: 3.6e8, help: 'Discharge time at which C is rated: 20 h for lead-acid, 5 h (0.2 C) for Li-ion and NiMH. Sets the Peukert reference current C/H.' },
    ],
  },
  {
    kind: 'section',
    title: 'Loads',
    note: 'Each duty is that load’s share of the operating time.',
    fields: [
      {
        kind: 'list', key: 'loads', addLabel: 'Add load', minItems: 1, maxItems: 6, variant: 'sub',
        itemTitle: (p, i) => p.name || `Load ${i + 1}`,
        create: (prev) => (prev ? { ...prev, name: 'Load' } : motor('Motor', 1, 6, 50)),
        fields: [
          { kind: 'text', key: 'name', label: 'Name', maxLength: 24 },
          {
            kind: 'select', key: 'kind', label: 'Type', options: [{ value: 'motor', label: 'Motor via PWM driver' }, { value: 'other', label: 'Other (from battery)' }],
            // a load turned into a motor needs a motor voltage and a driver efficiency to draw anything
            apply: (v: string, sc, r) => {
              if (v === 'motor' && !(sc.v > 0)) sc.v = +(0.6 * r.ns * r.vNom).toPrecision(2);
              if (v === 'motor' && !(sc.eff > 0 && sc.eff < 100)) sc.eff = 90;
            },
          },
          { kind: 'number', key: 'i', symbol: 'I', label: 'Current', unit: 'A', min: 0, max: 1000, help: 'Motor: the mean winding current at the working load (torque / K_t). Other: its current from the battery.' },
          { kind: 'number', key: 'v', symbol: 'V_mot', label: 'Motor voltage', unit: 'V', min: 0, max: 1000, visible: (s) => s.kind === 'motor', help: 'Mean voltage across the motor (back-EMF at the working speed plus I·R); the driver makes it from the pack by PWM.' },
          { kind: 'number', key: 'duty', symbol: 'D', label: 'Duty', suffix: '%', min: 0, max: 100, help: 'Share of the time this load runs (a motor that runs 6 s of every 10 s: 60 %).' },
          { kind: 'number', key: 'eff', symbol: 'η', label: 'Driver efficiency', suffix: '%', min: 1, max: 100, visible: (s) => s.kind === 'motor', help: 'Share of the battery power that reaches the motor: bridge conduction and switching losses (motor driver power page). 85–95 % is typical.' },
        ],
      },
    ],
  },
  {
    kind: 'section',
    title: 'Runtime',
    fields: [{ kind: 'number', key: 'tRun', symbol: 't', label: 'Runtime', units: U_TIME, unitKey: 'tRunUnit', min: 1, max: 3.2e8, limitNote: WHY.tRun, solvable: true, help: 'Calculated, or the target runtime when solving for the capacity.' }],
  },
];

const ID = 'motor/battery-runtime-motor';
const NAME: Record<string, string> = { ns: 'Cells in series', cap: 'Rated capacity', vNom: 'Nominal cell voltage', vEnd: 'End-of-discharge', vCut: 'Cutoff (pack)', hRated: 'Rated at (hours)', k: 'Peukert exponent', dod: 'Usable depth', fTemp: 'Capacity at temp.', tRun: 'Runtime' };
const pct = (x: number) => `${(x * 100).toPrecision(3)} %`;

export function compute(st: BrmState): CalcReport {
  try {
    return run(st);
  } catch (e) {
    return { ...errorReport(ID, e), solveFor: st.solveFor };
  }
}

function run(st: BrmState): CalcReport {
  for (const k of Object.keys(NAME)) {
    const v = (st as any)[k];
    if (typeof v !== 'number' || !Number.isFinite(v)) throw new InputError(`${NAME[k]} is not a number.`, [`${NAME[k]} needs a finite number.`]);
  }
  if (!Array.isArray(st.loads) || !st.loads.length) throw new InputError('Add at least one load.', ['The runtime is worked out from the loads: at least one motor or other load with a current and a duty. Click Add load.']);
  st.loads.forEach((l, n) => {
    for (const k of ['i', 'v', 'duty', 'eff'] as const) if (typeof l[k] !== 'number' || !Number.isFinite(l[k])) throw new InputError(`A value of load ${n + 1} is not a number.`, ['Every load needs a current, a duty and (motors) a voltage and efficiency.']);
    if (l.i < 0) throw new InputError(`The current of load ${n + 1} cannot be negative.`, ['A load draws current from the pack; 0 A is allowed. Regenerative braking is not modelled.']);
    if (l.duty < 0 || l.duty > 100) throw new InputError(`The duty of load ${n + 1} (${l.duty} %) must be from 0 to 100 %.`, ['The duty is the share of the time this load runs.']);
    if (l.kind === 'motor' && !(l.eff > 0 && l.eff <= 100)) throw new InputError(`The driver efficiency of load ${n + 1} (${l.eff} %) must be more than 0 and at most 100 %.`, ['The efficiency is the share of the battery power that reaches the motor; it cannot exceed 100 %.']);
    if (l.kind === 'motor' && l.v < 0) throw new InputError(`The motor voltage of load ${n + 1} cannot be negative.`, ['Enter the magnitude of the mean motor voltage.']);
  });
  if (st.solveFor !== 'cap' && !(st.cap > 0)) throw new InputError('Rated capacity must be more than 0.', [WHY.cap]);
  if (!(st.ns >= 1)) throw new InputError(`Cells in series must be 1 or more (not ${st.ns}).`, ['A pack has at least one cell.']);
  if (!(st.vNom > 0)) throw new InputError('Nominal cell voltage must be more than 0.', ['The nominal voltage is the mid-discharge plateau of one cell: 3.6–3.7 V Li-ion, 3.2 V LiFePO₄, 1.2 V NiMH, 2 V lead-acid.']);
  if (!(st.k >= 1)) throw new InputError(`Peukert exponent (${st.k}) must be at least 1.`, [WHY.k]);
  if (!(st.hRated > 0)) throw new InputError('Rated at (hours) must be more than 0.', ['The capacity is always rated at some discharge time.']);
  for (const k of ['dod', 'fTemp'] as const) if (!(st[k] > 0)) throw new InputError(`${NAME[k]} must be more than 0.`, [WHY[k]]);

  const s: BrmState = { ...st, loads: st.loads.map((l) => ({ ...l })) };
  const warnings: string[] = [];
  const notes: string[] = [];
  const vBat = s.ns * s.vNom;
  const iBat = avgBatteryCurrent(s.loads, vBat);
  const pack = (cap: number): PackIn => ({ cap, hRated: s.hRated, k: s.k, dod: s.dod / 100, fTemp: s.fTemp / 100 });

  for (const [n, l] of s.loads.entries())
    if (l.kind === 'motor' && l.v > vBat)
      return failReport(ID, `The motor voltage of load ${n + 1} (${si(l.v, 'V', 3)}) is more than the pack voltage (${si(vBat, 'V', 3)}).`, [
        'A PWM driver chops the battery voltage: the mean voltage it can put across the motor is at most the pack voltage (100 % duty).',
        'To fix it, add cells in series, or lower the motor voltage (a lower speed). A boost converter in front of the driver would also work.',
      ], { solveFor: s.solveFor });
  if (!(iBat > 0))
    return failReport(ID, 'The loads draw no current, so the runtime has no limit.', ['The runtime is the usable charge divided by the average battery current, and here that current is zero (all currents or duties are 0).', 'To fix it, enter the motor currents and duties.'], { solveFor: s.solveFor });

  if (s.solveFor === 'cap') {
    if (!(s.tRun > 0)) throw new InputError('Runtime must be more than 0.', [WHY.tRun]);
    const r = invert((c) => runtimePerLoad(s.loads, vBat, pack(c)).t, s.tRun, { lo: 0.036, hi: 3.6e9, log: true, samples: 160 });
    if (!r.ok)
      return failReport(ID, `No capacity from 0.01 mAh to 1 GAh gives the target runtime (${fT(s.tRun)}).`, ['The runtime is the usable charge divided by the average battery current, so the capacity needed grows in step with the target and the current.', { eq: `C = t × I_bat / (DoD × f_T × f_P), I_bat = ${si(iBat, 'A', 3)}` }, 'Check the target and the load currents for a slipped prefix (mA against A, s against h).'], { solveFor: 'cap' });
    s.cap = r.roots[0];
  }
  const o = runtimePerLoad(s.loads, vBat, pack(s.cap));
  const oAvg = runtime(iBat, pack(s.cap)); // Peukert on the average current: an optimistic bound
  if (s.solveFor === 'tRun') {
    if (!(o.t >= 1 && o.t <= 3.2e8))
      return failReport(ID, o.t < 1 ? `The pack would last under a second (${si(o.t, 's', 3)}).` : `The runtime (${fT(o.t)}) is beyond the 10 years this calculator accepts.`, [
        'The runtime is the usable charge divided by the average battery current:',
        { eq: `t = C × DoD × f_T × f_P / I_bat = ${fCap(o.capUsable)} / ${si(iBat, 'A', 3)}` },
        'Check the capacity and the load currents for a slipped prefix (mAh against Ah, mA against A).',
      ], { solveFor: s.solveFor, status: 'OUT OF RANGE' });
    s.tRun = o.t;
  }

  // ── checks
  const vEndPack = s.ns * s.vEnd;
  const vMotMax = Math.max(0, ...s.loads.filter((l) => l.kind === 'motor').map((l) => l.v));
  if (s.vCut > vEndPack * 1.001) warnings.push(`The cutoff (${si(s.vCut, 'V', 3)}) is above the pack’s end voltage (${si(vEndPack, 'V', 3)}): the system stops before the rated capacity is used. Lower the usable depth to the share the discharge curve gives above ${si(s.vCut, 'V', 3)}.`);
  if (s.vCut < vEndPack * 0.999) warnings.push(`The cutoff (${si(s.vCut, 'V', 3)}) is below the pack’s end voltage (${si(vEndPack, 'V', 3)}): the cells would be over-discharged. Set the driver or protection cutoff at N_s·V_end or above.`);
  if (vMotMax > s.vCut) warnings.push(`Near cutoff the pack (${si(s.vCut, 'V', 3)}) is below the highest motor voltage (${si(vMotMax, 'V', 3)}): the driver runs out of duty and the motor slows down before the system stops.`);
  const pk = Math.max(...s.loads.map((l) => loadBatteryCurrent(l, vBat)));
  const cRate = pk / (s.cap / HOUR);
  if (cRate > 2 && s.k === 1) warnings.push(`Peak battery current ${si(pk, 'A', 3)} is ${cRate.toFixed(1)} C: check that the cells are rated for it and use the data-sheet capacity at that rate.`);
  if (o.fP < 1) notes.push(`Peukert: each load’s battery current is above C/H = ${si(o.iRef, 'A', 3)} while it runs, so the pack gives ${pct(o.fP)} of its rated capacity (k = ${s.k}). Applied to the average current instead it would last ${fT(oAvg.t)} (optimistic); loads that run at the same time cost more again.`);
  notes.push(`Battery currents by power balance at the nominal ${si(vBat, 'V', 3)}; at cutoff the motor loads draw ${pct(vBat / s.vCut)} of that.`);

  // ── results
  const res: ResultItem[] = [];
  if (s.solveFor === 'cap') res.push({ key: 'cap', label: 'Capacity needed', symbol: 'C', value: s.cap, unit: 'C', display: fCap(s.cap), primary: true, solved: true, note: `${((s.cap / 3600) * vBat).toPrecision(3)} Wh` });
  res.push({ key: 'tRun', label: s.solveFor === 'cap' ? 'Runtime (target)' : 'Runtime', symbol: 't', value: o.t, unit: 's', display: fT(o.t), primary: true, solved: s.solveFor === 'tRun', note: `${(o.t / 60).toPrecision(4)} min` });
  res.push({ key: 'iBat', label: 'Average battery current', symbol: 'I_bat', value: iBat, unit: 'A', display: si(iBat, 'A', 4), primary: true, note: `${(iBat / (s.cap / HOUR)).toFixed(2)} C` });
  res.push({ key: 'capUsable', label: 'Usable capacity', symbol: 'C_u', value: o.capUsable, unit: 'C', display: fCap(o.capUsable), primary: true, note: `${pct(o.capUsable / s.cap)} of rated` });
  res.push({ key: 'vBat', label: 'Pack voltage', symbol: 'V_bat', value: vBat, unit: 'V', display: si(vBat, 'V', 3), group: 'Pack' });
  res.push({ key: 'energy', label: 'Usable energy', symbol: 'E', value: o.capUsable * vBat, unit: 'J', display: `${((o.capUsable * vBat) / 3600).toPrecision(4)} Wh`, group: 'Pack' });
  res.push({ key: 'fP', label: 'Peukert factor', symbol: 'f_P', value: o.fP, unit: '', display: o.fP.toFixed(4), group: 'Pack' });
  if (s.k > 1) res.push({ key: 'tAvg', label: 'Runtime, Peukert on average', value: oAvg.t, unit: 's', display: fT(oAvg.t), group: 'Pack', note: 'optimistic bound' });
  res.push({ key: 'iRef', label: 'Rated current C/H', symbol: 'I_ref', value: o.iRef, unit: 'A', display: si(o.iRef, 'A', 3), group: 'Pack' });
  res.push({ key: 'pk', label: 'Largest load current', symbol: 'I_bat,pk', value: pk, unit: 'A', display: si(pk, 'A', 3), group: 'Loads', note: 'one load running' });
  res.push({ key: 'iAll', label: 'All loads running', value: s.loads.reduce((a, l) => a + loadBatteryCurrent(l, vBat), 0), unit: 'A', display: si(s.loads.reduce((a, l) => a + loadBatteryCurrent(l, vBat), 0), 'A', 3), group: 'Loads' });
  res.push({ key: 'pAvg', label: 'Average battery power', symbol: 'P_bat', value: iBat * vBat, unit: 'W', display: si(iBat * vBat, 'W', 3), group: 'Loads' });

  // ── table
  const rows = s.loads.map((l) => {
    const ib = loadBatteryCurrent(l, vBat);
    return { l, ib, avg: (ib * l.duty) / 100 };
  });
  const table: TableSpec = {
    id: 'budget',
    title: 'Current budget',
    columns: [{ key: 'name', label: 'Load', align: 'left' }, { key: 'i', label: 'Load current', unit: 'A' }, { key: 'ib', label: 'From battery', unit: 'A' }, { key: 'duty', label: 'Duty', unit: '%' }, { key: 'avg', label: 'Average', unit: 'A' }, { key: 'share', label: 'Share' }],
    rows: rows.map((r) => ({ name: r.l.name, i: r.l.i, ib: r.ib, duty: r.l.duty, avg: r.avg, share: r.avg / iBat })),
    display: rows.map((r) => ({ name: r.l.name || 'Load', i: si(r.l.i, 'A', 3), ib: si(r.ib, 'A', 3), duty: `${+r.l.duty.toPrecision(4)} %`, avg: si(r.avg, 'A', 3), share: pct(r.avg / iBat) })),
    note: `Motor loads referred to the battery through V_mot·I/(η·V_bat) at ${si(vBat, 'V', 3)}.`,
  };

  // ── graphs: runtime vs capacity, runtime vs load scale
  const c0 = s.cap;
  const cx = Array.from({ length: 81 }, (_, j) => (c0 * 0.1 * Math.pow(30, j / 80)) / 3600);
  const tc = cx.map((c) => runtimePerLoad(s.loads, vBat, pack(c * 3600)).t / HOUR);
  const gCap: GraphSpec = {
    id: 'cap',
    title: 'Runtime vs pack capacity',
    x: { label: 'Rated capacity', unit: 'Ah', log: true },
    y: [{ id: 't', label: 'Runtime', unit: 'h' }],
    series: [{ label: `I_bat ${si(iBat, 'A', 3)}`, x: cx, y: tc, axis: 't', width: 2.2 }],
    hlines: s.solveFor === 'cap' ? [{ value: s.tRun / HOUR, label: 'target', axis: 't', color: '#2f7d4f', dash: [3, 3] }] : [],
    markers: [{ x: s.cap / 3600, y: o.t / HOUR, axis: 't', label: fT(o.t) }],
  };
  const sx = Array.from({ length: 81 }, (_, j) => iBat * 0.1 * Math.pow(50, j / 80));
  const gLoad: GraphSpec = {
    id: 'load',
    title: 'Runtime vs average battery current',
    x: { label: 'Average battery current', unit: 'A', log: true },
    y: [{ id: 't', label: 'Runtime', unit: 'h', log: true }],
    series: [
      { label: 'All loads scaled, with Peukert', x: sx, y: sx.map((i) => runtimePerLoad(s.loads, vBat, pack(s.cap), i / iBat).t / HOUR), axis: 't', width: 2.2 },
      { label: 'Rated C / I', x: sx, y: sx.map((i) => s.cap / i / HOUR), axis: 't', color: '#9a8f7a', width: 1.2, dash: [5, 4] },
    ],
    vlines: [{ value: iBat, label: `I_bat ${si(iBat, 'A', 3)}` }],
    markers: [{ x: iBat, y: o.t / HOUR, axis: 't', label: fT(o.t) }],
  };

  return {
    calc: ID,
    ok: true,
    solveFor: s.solveFor,
    results: res,
    graphs: [gCap, gLoad],
    tables: [table],
    warnings,
    notes,
    summary: `${s.ns}S ${CHEMS[s.chem]?.label ?? 'custom cells'} · ${fCap(s.cap)} · ${s.loads.length} load${s.loads.length > 1 ? 's' : ''}, ${si(iBat, 'A', 3)} average`,
    details: { iBat, vBat, cap: s.cap, t: o.t, capUsable: o.capUsable, fP: o.fP, loads: rows.map((r) => r.ib) },
  };
}

export const def: CalcDef<BrmState> = {
  id: ID,
  version: '0.1.1',
  method:
    'Average battery current from the duty-weighted loads, motors referred to the pack by power balance through the driver (I_bat = V_mot·I/(η·V_bat)); runtime t = C·DoD·f_T / Σ D·I/f_P(I) with Peukert’s factor applied to each load’s own current above the rated current C/H (Peukert 1897; Linden & Reddy, Handbook of Batteries), the battery model of the battery life page; capacity for a target runtime by Brent root finding.',
  fields,
  defaults,
  solve: {
    default: 'tRun',
    analysis: 'tRun',
    options: [
      { key: 'tRun', label: 'Runtime of this pack and load (analysis)' },
      { key: 'cap', label: 'Capacity for a target runtime' },
    ],
  },
  compute,
  sync: (s) => {
    const c = CHEMS[s.chem];
    if (c && (s.vNom !== c.v[0] || s.vEnd !== c.v[1] || s.k !== c.k || s.hRated !== c.h * HOUR)) s.chem = 'custom';
  },
  examples: [
    { id: 'default', label: 'Robot car, 2S 2200 mAh Li-ion, two motors at 70 %', state: defaults() },
    {
      id: 'sla-peukert',
      label: '12 V 7 Ah SLA, 4 A winch motor at 25 %: Peukert, 50 % DoD',
      state: { ...defaults(), chem: 'lead', ns: 6, cap: 7 * 3600, capUnit: 'Ah', vNom: CHEMS.lead.v[0], vEnd: CHEMS.lead.v[1], vCut: 6 * CHEMS.lead.v[1], hRated: 20 * HOUR, k: 1.2, dod: 50, loads: [motor('Winch', 4, 10, 25, 92), other('Controller', 0.05)] },
    },
    {
      id: 'drill',
      label: '18 V cordless drill, 5S 2 Ah Li-ion, 10 A bursts at 30 %',
      state: { ...defaults(), ns: 5, cap: 2 * 3600, capUnit: 'Ah', vCut: 5 * CHEMS.liion.v[1], loads: [motor('Drill motor', 10, 14, 30, 93)], tRunUnit: 'min' },
    },
    {
      id: 'cap-lfp',
      label: 'AGV on 8S LiFePO₄: capacity for an 8 h shift',
      state: { ...defaults(), solveFor: 'cap', chem: 'lfp', ns: 8, cap: 20 * 3600, capUnit: 'Ah', vNom: CHEMS.lfp.v[0], vEnd: CHEMS.lfp.v[1], vCut: 8 * CHEMS.lfp.v[1], hRated: CHEMS.lfp.h * HOUR, k: 1, dod: 80, fTemp: 90, loads: [motor('Drive (2 motors)', 6, 18, 40, 92), motor('Lift', 8, 20, 5, 90), other('Controller + sensors', 0.3)], tRun: 8 * HOUR, tRunUnit: 'h' },
    },
    {
      id: 'cold-cutoff',
      label: '2S Li-ion at 0 °C with a 7 V cutoff: warnings',
      state: { ...defaults(), fTemp: 80, vCut: 7 },
    },
  ],
};
