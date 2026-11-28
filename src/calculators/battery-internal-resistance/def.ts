/** Battery internal resistance — calculator definition (inputs, solve-for, report). DOM-free. */

import type { CalcDef, CalcReport, ErrorDetailItem, GraphSpec, ResultItem } from '@/core/calc/types';
import { InputError, errorReport, failReport } from '@/core/calc/types';
import type { FieldSpec } from '@/core/form/form';
import { U_OHM } from '@/core/unitsets';
import { si } from '@/core/units';
import { iFor, pack, stepR, stepVoc, vUnder } from './model';

export type BirSolve = 'vLoad' | 'iLoad' | 'rCell';

export interface BirState {
  solveFor: BirSolve;
  chem: string;
  rMode: 'value' | 'step';
  vOc: number;
  rCell: number;
  rCellUnit: string;
  v1: number;
  i1: number;
  v2: number;
  i2: number;
  vCut: number;
  ns: number;
  np: number;
  rx: number;
  rxUnit: string;
  iLoad: number;
  vLoad: number;
}

const ID = 'power/battery-internal-resistance';

interface Cell {
  label: string;
  voc: number;
  r: number;
  cut: number;
  ns: number;
  /** a typical pack load current for the preset, A */
  i: number;
  /** what the datasheet figure is */
  kind: string;
}
/**
 * Presets, per cell at about 25 °C and a high state of charge (sources and status in NOTES.md):
 * Samsung SDI, “Introduction of INR18650-25R” (March 2013): 3.6 V nominal, 2.5 V cut-off, DC-IR (10 A − 1 A) 19.23 ± 2 mΩ typ.,
 *   ≤ 30 mΩ; AC 1 kHz 12.93 mΩ typ.;
 * A123 ANR26650M1B datasheet: 3.3 V, cut-off 2.0 V, 6 mΩ typical at 1 kHz AC;
 * Yuasa NP7-12 datasheet: 25 mΩ at 1 kHz for the 6-cell 12 V block (4.17 mΩ per cell), 1.75 V/cell end voltage;
 * Energizer alkaline: 150–300 mΩ for fresh cylindrical cells of all sizes (dual-pulse method); 0.214 Ω, the bulletin’s worked
 *   example on an AA, is used for the AA preset.
 * V_oc is the nominal (mid-discharge) voltage; the resistances are datasheet values measured on charged cells.
 */
export const CELLS: Record<string, Cell> = {
  liion25r: { label: 'Li-ion 18650 (Samsung 25R)', voc: 3.6, r: 0.01923, cut: 2.5, ns: 4, i: 10, kind: 'DC (datasheet typ.)' },
  lfp26650: { label: 'LiFePO₄ 26650 (A123 M1B)', voc: 3.3, r: 0.006, cut: 2.0, ns: 4, i: 20, kind: '1 kHz AC (typ.)' },
  np712: { label: 'Lead-acid 12 V 7 Ah (Yuasa NP7-12)', voc: 2.0, r: 0.025 / 6, cut: 1.75, ns: 6, i: 9, kind: '1 kHz (block ÷ 6)' },
  e91: { label: 'Alkaline AA (Energizer E91)', voc: 1.5, r: 0.214, cut: 0.8, ns: 2, i: 0.5, kind: 'dual pulse (fresh)' },
};

export const defaults = (): BirState => ({
  solveFor: 'vLoad',
  chem: 'liion25r',
  rMode: 'value',
  vOc: 3.6,
  rCell: 0.01923,
  rCellUnit: 'mΩ',
  v1: 3.62,
  i1: 0.5,
  v2: 3.567,
  i2: 2.5,
  vCut: 2.5,
  ns: 4,
  np: 1,
  rx: 0.01,
  rxUnit: 'mΩ',
  iLoad: 10,
  vLoad: 13.5,
});

const isStep = (_s: any, r: any) => r.rMode === 'step';
const WHY = {
  r: 'The internal resistance is a few milliohms for a large lithium cell up to tens of ohms for a coin cell; it must be more than 0.',
  v: 'Cell voltages are a fraction of a volt up to a few volts; the open-circuit voltage must be more than 0.',
  i: 'The load current is drawn from the pack; 0 A (no load) is allowed.',
} as const;

const fields: FieldSpec[] = [
  {
    kind: 'section',
    title: 'Cell',
    fields: [
      {
        kind: 'select',
        key: 'chem',
        label: 'Cell preset',
        options: [...Object.entries(CELLS).map(([value, c]) => ({ value, label: c.label })), { value: 'custom', label: 'Custom' }],
        apply: (v: string, _s, r) => {
          const c = CELLS[v];
          if (!c) return;
          // a new cell is a new design: back to the analysis at a load typical for it (targets do not carry over)
          // (capped at a quarter of the short-circuit current, in case the interconnect entered is large)
          const rp = c.ns * c.r + Math.max(r.rx, 0);
          const i = Math.min(c.i, +((0.25 * c.ns * c.voc) / rp).toPrecision(3));
          Object.assign(r, { vOc: c.voc, rCell: c.r, vCut: c.cut, ns: c.ns, np: 1, iLoad: i, rMode: 'value', solveFor: 'vLoad' });
        },
        help: 'Datasheet resistance of a common cell (measured charged, about 25 °C) with its nominal, mid-discharge voltage as V_oc; a full cell rests higher (Li-ion ≈ 4.15 V, LiFePO₄ ≈ 3.35 V, lead-acid ≈ 2.13 V/cell, alkaline ≈ 1.6 V). 1 kHz AC figures are lower than the DC resistance under a pulse of seconds (25R: 12.9 mΩ AC, 19.2 mΩ DC).',
      },
      { kind: 'select', key: 'rMode', label: 'Resistance from', options: [{ value: 'value', label: 'Datasheet or known value' }, { value: 'step', label: 'Measured load step (two points)' }], apply: (v: string, _s, r) => {
          if (v !== 'step') return;
          if (r.solveFor === 'rCell') r.solveFor = 'vLoad';
          // start the two points on the present cell model (I₂ = the per-cell load, I₁ = a fifth of it), so the switch keeps
          // the answer until real readings are typed in, instead of reusing readings from another cell
          const i2 = r.iLoad > 0 ? +(r.iLoad / r.np).toPrecision(3) : 1;
          const i1 = +(i2 / 5).toPrecision(3);
          if (r.vOc > 0 && r.rCell > 0 && r.vOc - i2 * r.rCell > 0) Object.assign(r, { i1, i2, v1: +(r.vOc - i1 * r.rCell).toPrecision(6), v2: +(r.vOc - i2 * r.rCell).toPrecision(6) });
        }, help: 'Two-point DC method (IEC 61960-3 for Li-ion): the cell voltage at a low current I₁ (e.g. 0.2 C for 10 s) and at a high current I₂ (1 C, read after 1 s).' },
      { kind: 'number', key: 'vOc', symbol: 'V_oc', label: 'Open-circuit voltage', unit: 'V', min: 0.01, max: 100, limitNote: WHY.v, visible: (_s, r) => r.rMode === 'value', help: 'Cell voltage at rest (30 min or more without load for lithium) at the state of charge of interest.' },
      { kind: 'number', key: 'rCell', symbol: 'R_cell', label: 'Internal resistance', units: U_OHM, unitKey: 'rCellUnit', min: 1e-7, max: 1e5, limitNote: WHY.r, solvable: true, solvedWhen: (_s, r) => r.solveFor === 'rCell' || r.rMode === 'step', onSolve: (_s, r) => { r.rMode = 'value'; r.solveFor = 'rCell'; }, onUnsolve: (_s, r) => { if (r.rMode === 'step') r.rMode = 'value'; r.solveFor = 'vLoad'; }, help: 'DC resistance of one cell. Solve for it to get the largest resistance that still meets the minimum voltage at the load current, or measure it with a load step.' },
      { kind: 'number', key: 'v1', symbol: 'V₁', label: 'Voltage at I₁', unit: 'V', min: 0.01, max: 100, visible: isStep, help: 'Cell voltage at the end of the low-current period.' },
      { kind: 'number', key: 'i1', symbol: 'I₁', label: 'Low current', unit: 'A', min: 0, max: 1e4, visible: isStep, help: 'IEC 61960-3: 0.2 C for 10 s. 0 A works too (open-circuit voltage, after a rest).' },
      { kind: 'number', key: 'v2', symbol: 'V₂', label: 'Voltage at I₂', unit: 'V', min: 0.01, max: 100, visible: isStep, help: 'Cell voltage at the end of the high-current pulse (1 s). A longer pulse adds polarisation and gives a higher R.' },
      { kind: 'number', key: 'i2', symbol: 'I₂', label: 'High current', unit: 'A', min: 0, max: 1e4, visible: isStep, help: 'IEC 61960-3: 1 C for 1 s.' },
      { kind: 'number', key: 'vCut', symbol: 'V_cut', label: 'Cut-off voltage', unit: 'V', min: 0, max: 100, help: 'Lowest cell voltage the datasheet or the protection allows; checked against the cell voltage under load.' },
    ],
  },
  {
    kind: 'section',
    title: 'Pack',
    fields: [
      { kind: 'number', key: 'ns', symbol: 'n_s', label: 'Cells in series', min: 1, max: 1000, integer: true },
      { kind: 'number', key: 'np', symbol: 'n_p', label: 'Cells in parallel', min: 1, max: 1000, integer: true, help: 'Parallel cells share the current and divide the resistance.' },
      { kind: 'number', key: 'rx', symbol: 'R_x', label: 'Interconnect resistance', units: U_OHM, unitKey: 'rxUnit', min: 0, max: 1e4, help: 'Everything else in series: nickel strips or bus bars, BMS MOSFETs, fuse, connector, wiring.' },
    ],
  },
  {
    kind: 'section',
    title: 'Load',
    fields: [
      { kind: 'number', key: 'iLoad', symbol: 'I', label: 'Load current', unit: 'A', min: 0, max: 1e6, limitNote: WHY.i, solvable: true, help: 'Pack current, steady or a pulse. Solve for it to get the largest pulse that keeps the voltage at or above the value below.' },
      { kind: 'number', key: 'vLoad', symbol: 'V_load', label: 'Voltage under load', unit: 'V', min: 0, max: 1e5, solvable: true, help: 'Pack terminal voltage at the load current (calculated), or the minimum allowed voltage when solving for the current or the resistance.' },
    ],
  },
];

const NAME: Record<string, string> = { vOc: 'Open-circuit voltage', rCell: 'Internal resistance', v1: 'Voltage at I₁', i1: 'Low current', v2: 'Voltage at I₂', i2: 'High current', vCut: 'Cut-off voltage', ns: 'Cells in series', np: 'Cells in parallel', rx: 'Interconnect resistance', iLoad: 'Load current', vLoad: 'Voltage under load' };
const pct = (x: number) => `${+(x * 100).toPrecision(3)} %`;

export function compute(st: BirState): CalcReport {
  try {
    return run(st);
  } catch (e) {
    return { ...errorReport(ID, e), solveFor: st.solveFor };
  }
}

function run(st: BirState): CalcReport {
  for (const k of Object.keys(NAME) as (keyof BirState)[]) if (typeof st[k] !== 'number' || !Number.isFinite(st[k] as number)) throw new InputError(`${NAME[k as string]} is not a number.`, [`${NAME[k as string]} needs a finite number, such as 3.6, 22m or 10.`]);
  const s: BirState = { ...st };
  const step = s.rMode === 'step';
  if (step && s.solveFor === 'rCell') s.solveFor = 'vLoad'; // the step measurement gives R; the resistance cannot also be the unknown
  const sv = s.solveFor;
  const fail = (msg: string, detail: ErrorDetailItem[]) => failReport(ID, msg, detail, { solveFor: sv });
  if (!(s.ns >= 1) || !(s.np >= 1)) throw new InputError('The pack needs at least one cell in series and one in parallel.', ['Cells in series add voltage and resistance; cells in parallel add current capability and divide the resistance. Both are whole numbers of 1 or more.']);
  if (s.rx < 0) throw new InputError('Interconnect resistance cannot be negative.', ['The interconnect resistance is the strips, MOSFETs, fuse and wiring in series with the cells; 0 Ω is allowed.']);
  if (sv !== 'iLoad' && s.iLoad < 0) throw new InputError('Load current cannot be negative.', [WHY.i, 'A negative current would be charging, which this page does not model.']);
  const MEAS = 'The two-point method loads the cell at a low current, then at a high current, and reads the voltage each time. The cell behaves like a fixed voltage behind a resistance, so the voltage falls in proportion to the extra current:';

  if (step) {
    if (s.i2 === s.i1) throw new InputError(`The two currents are equal (${si(s.i1, 'A', 3)}), so the resistance cannot be measured.`, [MEAS, { eq: 'R = (V₁ − V₂) / (I₂ − I₁)' }, 'With equal currents the bottom of the fraction is zero. Use a clearly higher second current: IEC 61960-3 uses 0.2 C, then 1 C.']);
    const r = stepR(s.v1, s.i1, s.v2, s.i2);
    if (!(r > 0))
      throw new InputError(`The voltage did not fall at the higher current (${si(s.v1, 'V', 4)} at ${si(s.i1, 'A', 3)}, ${si(s.v2, 'V', 4)} at ${si(s.i2, 'A', 3)}).`, [
        MEAS,
        { eq: `R = (V₁ − V₂) / (I₂ − I₁) = (${si(s.v1, 'V', 4)} − ${si(s.v2, 'V', 4)}) / (${si(s.i2, 'A', 3)} − ${si(s.i1, 'A', 3)}) = ${si(r, 'Ω', 3)}` },
        'A discharging cell always sags under more current, so a rise means the readings are swapped, the probes measure the wrong points, or the cell was still recovering from an earlier load. Check that V₂ belongs to the higher current and measure at the cell terminals (4-wire).',
      ]);
    s.rCell = r;
    s.vOc = stepVoc(s.v1, s.i1, r);
  } else {
    if (!(s.vOc > 0)) throw new InputError('Open-circuit voltage must be more than 0.', [WHY.v]);
    if (sv !== 'rCell' && !(s.rCell > 0)) throw new InputError('Internal resistance must be more than 0.', [WHY.r]);
  }
  const vocP = s.ns * s.vOc;
  const MODEL = 'Under load the pack’s terminal voltage is its open-circuit voltage minus the drop across its internal resistance (the cells’ plus the interconnect):';

  if (sv === 'iLoad') {
    const p0 = pack(s.vOc, s.rCell, s.ns, s.np, s.rx);
    if (!(s.vLoad < vocP))
      return fail(`The minimum voltage (${si(s.vLoad, 'V', 4)}) is not below the open-circuit voltage (${si(vocP, 'V', 4)}), so no current can be drawn.`, [MODEL, { eq: 'V_load = V_oc − I × R_pack' }, `Any current pulls the voltage below ${si(vocP, 'V', 4)}. To fix it, set the minimum voltage below the open-circuit voltage, e.g. the cut-off: ${s.ns} × ${si(s.vCut, 'V', 3)} = ${si(s.ns * s.vCut, 'V', 3)}.`]);
    s.iLoad = iFor(p0, s.vLoad);
  } else if (sv === 'rCell') {
    if (!(s.iLoad > 0)) throw new InputError('Load current must be more than 0 to solve for the resistance.', [MODEL, { eq: 'R_pack = (V_oc − V_load) / I' }, 'With no current there is no drop, and any resistance meets the voltage. Enter the load current.']);
    if (!(s.vLoad < vocP))
      return fail(`The voltage under load (${si(s.vLoad, 'V', 4)}) is not below the open-circuit voltage (${si(vocP, 'V', 4)}), so no resistance fits.`, [MODEL, { eq: 'R_pack = (V_oc − V_load) / I' }, 'A battery’s voltage only falls under load, so a voltage at or above the open-circuit value would need zero or negative resistance. Check the open-circuit voltage (at the same state of charge) and the reading under load.']);
    const rP = (vocP - s.vLoad) / s.iLoad;
    if (!(rP > s.rx))
      return fail(`The interconnect resistance alone (${si(s.rx, 'Ω', 3)}) already drops more than allowed: the cells would need zero or negative resistance.`, [MODEL, { eq: `R_pack = (V_oc − V_load) / I = ${si(rP, 'Ω', 3)} ≤ R_x = ${si(s.rx, 'Ω', 3)}` }, `To fix it, lower the interconnect resistance below ${si(rP, 'Ω', 3)} (shorter, thicker strips; lower-R MOSFETs), lower the current, or allow a lower voltage.`]);
    s.rCell = ((rP - s.rx) * s.np) / s.ns;
  }
  const p = pack(s.vOc, s.rCell, s.ns, s.np, s.rx);
  const iSc = p.voc / p.r;
  if (sv === 'vLoad') {
    const v = vUnder(p, s.iLoad);
    if (v < 0)
      return fail(`The load current (${si(s.iLoad, 'A', 3)}) is more than the pack can drive: even a short circuit gives only ${si(iSc, 'A', 3)}.`, [MODEL, { eq: `V_load = ${si(p.voc, 'V', 4)} − ${si(s.iLoad, 'A', 3)} × ${si(p.r, 'Ω', 3)} = ${si(v, 'V', 3)}` }, `A negative terminal voltage is impossible for a battery feeding a load: the largest current is the short-circuit current, ${si(iSc, 'A', 3)}. Check the current and the resistance for a missing prefix (mΩ against Ω).`]);
    s.vLoad = v;
  }

  // ── results
  const i = s.iLoad;
  const v = s.vLoad;
  const pLoss = i * i * p.r;
  const pLoad = v * i;
  const iMp = iSc / 2;
  const pMax = (p.voc * p.voc) / (4 * p.r);
  // the cut-off is a cell limit (the protection measures the cells, inside the interconnect): every cut-off check uses the cells
  const vCell = s.vOc - (i / s.np) * s.rCell;
  const vCutP = s.ns * s.vCut;
  const iCut = s.vOc > s.vCut ? (s.np * (s.vOc - s.vCut)) / s.rCell : 0;
  const warnings: string[] = [];
  const notes: string[] = [];
  if (vCell < s.vCut) warnings.push(`At ${si(i, 'A', 3)} each cell sags to ${si(vCell, 'V', 3)}, below its ${si(s.vCut, 'V', 3)} cut-off: the protection would trip. The cells reach the cut-off at ${si(iCut, 'A', 3)}; add cells in parallel or lower the current.`);
  if (i > iMp) warnings.push(`The load current is past the maximum-power point (${si(iMp, 'A', 3)}): more current now gives less power, and over half the energy heats the battery.`);
  if (s.rx > 0.5 * (s.ns * s.rCell) / s.np) notes.push(`The interconnect (${si(s.rx, 'Ω', 3)}) is ${pct(s.rx / p.r)} of the pack resistance: improve the strips, contacts or MOSFETs before buying lower-resistance cells.`);
  if (!step && CELLS[s.chem] && /AC/.test(CELLS[s.chem].kind)) notes.push(`This preset’s resistance is a 1 kHz AC figure; the DC resistance under a pulse of seconds is typically higher (25R: 12.9 mΩ AC, 19.2 mΩ DC). Measure with a load step for a design.`);
  if (step) notes.push(`Open-circuit voltage extrapolated from the step: V₁ + I₁·R = ${si(s.vOc, 'V', 4)} per cell.`);
  notes.push('Internal resistance rises at low temperature, low state of charge and with ageing (often 1.5–2× at end of life); design with the worst case.');

  const res: ResultItem[] = [];
  const vItem: ResultItem = { key: 'vLoad', label: sv === 'vLoad' ? 'Voltage under load' : 'Minimum voltage (target)', symbol: 'V_load', value: v, unit: 'V', display: si(v, 'V', 4), primary: true, solved: sv === 'vLoad', tone: vCell < s.vCut ? 'fail' : undefined, note: `${si(vCell, 'V', 3)} per cell` };
  const iItem: ResultItem = { key: 'iLoad', label: sv === 'iLoad' ? 'Max pulse current' : 'Load current', symbol: 'I', value: i, unit: 'A', display: si(i, 'A', 4), primary: sv === 'iLoad', solved: sv === 'iLoad', group: sv === 'iLoad' ? undefined : 'Load', note: sv === 'iLoad' ? `for V ≥ ${si(v, 'V', 3)}` : undefined };
  const rItem: ResultItem = { key: 'rCell', label: sv === 'rCell' ? 'Max cell resistance' : step ? 'Cell resistance (measured)' : 'Cell resistance', symbol: 'R_cell', value: s.rCell, unit: 'Ω', display: si(s.rCell, 'Ω', 4), primary: sv === 'rCell' || step, solved: sv === 'rCell' || step, group: sv === 'rCell' || step ? undefined : 'Pack', note: step ? `(V₁ − V₂)/(I₂ − I₁)` : undefined };
  if (sv === 'iLoad') res.push(iItem, vItem);
  else if (sv === 'rCell') res.push(rItem, vItem);
  else res.push(...(step ? [rItem] : []), vItem);
  res.push({ key: 'pLoss', label: 'Power lost inside', symbol: 'P_loss', value: pLoss, unit: 'W', display: si(pLoss, 'W', 3), primary: true, note: `${si(pLoss / (s.ns * s.np), 'W', 3)} per cell (cells ${si((i / s.np) ** 2 * s.rCell, 'W', 3)})` });
  res.push({ key: 'pMax', label: 'Maximum power', symbol: 'P_max', value: pMax, unit: 'W', display: si(pMax, 'W', 3), primary: true, note: `at ${si(iMp, 'A', 3)}, V_oc/2` });
  if (sv !== 'iLoad') res.push(iItem);
  if (sv !== 'rCell' && !step) res.push(rItem);
  res.push({ key: 'eff', label: 'Efficiency', symbol: 'η', value: v / p.voc, unit: '', display: pct(v / p.voc), group: 'Load', note: 'V_load / V_oc' });
  res.push({ key: 'pLoad', label: 'Power to the load', value: pLoad, unit: 'W', display: si(pLoad, 'W', 3), group: 'Load' });
  res.push({ key: 'iCut', label: 'Max current at cut-off', value: iCut, unit: 'A', display: si(iCut, 'A', 3), group: 'Load', note: `cells at ${si(s.vCut, 'V', 3)} (inside R_x)` });
  res.push({ key: 'iSc', label: 'Short-circuit current', symbol: 'I_sc', value: iSc, unit: 'A', display: si(iSc, 'A', 3), group: 'Load', note: 'theoretical bound, not a test' });
  res.push({ key: 'vocP', label: 'Pack open-circuit voltage', symbol: 'V_oc', value: p.voc, unit: 'V', display: si(p.voc, 'V', 4), group: 'Pack' });
  res.push({ key: 'rPack', label: 'Pack resistance', symbol: 'R_pack', value: p.r, unit: 'Ω', display: si(p.r, 'Ω', 4), group: 'Pack', note: `${s.ns}s${s.np}p cells ${si((s.ns * s.rCell) / s.np, 'Ω', 3)} + R_x` });
  if (step) res.push({ key: 'vOcCell', label: 'Cell OCV (extrapolated)', value: s.vOc, unit: 'V', display: si(s.vOc, 'V', 4), group: 'Pack' });

  const report: CalcReport = {
    calc: ID,
    ok: true,
    solveFor: sv,
    results: res,
    graphs: [],
    tables: [],
    warnings,
    notes,
    summary: `${s.ns}s${s.np}p ${CELLS[s.chem]?.label ?? 'cells'} · R_pack ${si(p.r, 'Ω', 3)} · ${si(i, 'A', 3)}`,
  };

  // ── graph: terminal voltage and power vs current
  const xs = Array.from({ length: 101 }, (_, j) => (iSc * j) / 100);
  const g: GraphSpec = {
    id: 'vi',
    title: 'Terminal voltage and output power vs load current',
    x: { label: 'Load current', unit: 'A' },
    y: [
      { id: 'v', label: 'Terminal voltage', unit: 'V', includeZero: true },
      { id: 'p', label: 'Output power', unit: 'W', side: 'right', includeZero: true },
    ],
    series: [
      { label: 'V = V_oc − I·R', x: xs, y: xs.map((x) => vUnder(p, x)), axis: 'v', width: 2.2 },
      { label: 'Cells (inside R_x)', x: xs, y: xs.map((x) => p.voc - (x * s.ns * s.rCell) / s.np), axis: 'v', color: '#9a8f7a', width: 1.2, dash: [5, 4] },
      { label: 'P = V·I', x: xs, y: xs.map((x) => vUnder(p, x) * x), axis: 'p', color: '#c47b17', width: 1.6 },
    ],
    hlines: [{ value: vCutP, label: `cells’ cut-off ${si(vCutP, 'V', 3)}`, axis: 'v', color: '#8b1e1e', dash: [5, 4] }],
    vlines: [{ value: i, label: '' }],
    markers: [
      { x: i, y: v, axis: 'v', label: si(v, 'V', 3) },
      { x: iMp, y: pMax, axis: 'p', label: `P_max ${si(pMax, 'W', 3)}` },
    ],
  };
  report.graphs = [g];
  report.details = { vocP: p.voc, rPack: p.r, rCell: s.rCell, vOc: s.vOc, iLoad: i, vLoad: v, iSc, pMax, pLoss, vCell };
  return report;
}

export const def: CalcDef<BirState> = {
  id: ID,
  version: '0.1.0',
  method:
    'Thevenin cell model: R = (V₁ − V₂)/(I₂ − I₁) from a two-level DC load step (IEC 61960-3 method; Energizer Technical Bulletin “Battery internal resistance”, 2005), pack V_oc = n_s·V_oc, R = n_s·R/n_p + R_x; V = V_oc − I·R, P_loss = I²R, P_max = V_oc²/4R at I_sc/2, pulse current for a minimum voltage (V_oc − V_min)/R. Presets from the Samsung 25R, A123 26650M1B, Yuasa NP7-12 and Energizer E91 datasheets.',
  fields,
  defaults,
  solve: {
    default: 'vLoad',
    analysis: 'vLoad',
    options: [
      { key: 'vLoad', label: 'Voltage and losses at this current (analysis)' },
      { key: 'iLoad', label: 'Max pulse current for a minimum voltage' },
      { key: 'rCell', label: 'Max cell resistance for a minimum voltage' },
    ],
  },
  compute,
  sync: (s) => {
    const c = CELLS[s.chem];
    // switching to a measured step replaces R by the measurement, so the harness "roundtrip" flag after that switch is legitimate
    if (c && (s.vOc !== c.voc || s.vCut !== c.cut || (s.solveFor !== 'rCell' && s.rMode === 'value' && Math.abs(s.rCell - c.r) > 1e-12))) s.chem = 'custom';
    if (c && s.rMode === 'step') s.chem = 'custom';
  },
  examples: [
    { id: 'default', label: '4S 18650 pack (Samsung 25R) at 10 A: voltage and losses', state: defaults() },
    {
      id: 'energizer',
      label: 'Energizer bulletin: AA dual pulse 5 mA / 505 mA, 1.485 → 1.378 V',
      state: { ...defaults(), solveFor: 'vLoad', chem: 'custom', rMode: 'step', v1: 1.485, i1: 0.005, v2: 1.378, i2: 0.505, vCut: 0.8, ns: 1, np: 1, rx: 0, iLoad: 1 },
    },
    {
      id: 'pulse',
      label: 'LTE modem 2 A pulses on 1 × 18650: max pulse for 3.2 V',
      state: { ...defaults(), solveFor: 'iLoad', chem: 'custom', rMode: 'value', vOc: 3.5, rCell: 0.04, vCut: 2.5, ns: 1, np: 1, rx: 0.05, iLoad: 2, vLoad: 3.2 },
    },
    {
      id: 'ups',
      label: 'Fully charged 12 V 7 Ah SLA (NP7-12, 12.8 V) feeding a 100 W inverter: sag',
      state: { ...defaults(), solveFor: 'vLoad', chem: 'custom', rMode: 'value', vOc: 2.13, rCell: 0.025 / 6, vCut: 1.75, ns: 6, np: 1, rx: 0.02, iLoad: 9 },
    },
    {
      id: 'ebike',
      label: '13s4p e-bike pack, 30 A at 39 V minimum: max cell resistance',
      state: { ...defaults(), solveFor: 'rCell', chem: 'custom', rMode: 'value', vOc: 3.6, rCell: 0.022, vCut: 2.5, ns: 13, np: 4, rx: 0.03, iLoad: 30, vLoad: 39 },
    },
  ],
};
