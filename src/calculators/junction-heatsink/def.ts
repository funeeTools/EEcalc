/** Junction Temperature & Heatsink — calculator definition (inputs, solve-for, report). DOM-free. */

import type { CalcDef, CalcReport, ErrorDetailItem, GraphRef, GraphSpec, ResultItem, TableSpec } from '@/core/calc/types';
import { InputError, errorReport, failReport } from '@/core/calc/types';
import type { FieldSpec } from '@/core/form/form';
import { si } from '@/core/units';
import { type Method, type PathIn, fixedStack, pathTheta, requiredThetaSA, sinkShare, stackNodes, stackPath } from './model';

export type Solve = 'tj' | 'p' | 'ta' | 'thetaSA' | 'tt' | 'tb';

export interface Layer {
  name: string;
  theta: number;
}

export interface JhState {
  method: Method;
  solveFor: Solve;
  pkg: string;
  thetaJA: number;
  thetaJC: number;
  psiJT: number;
  psiJB: number;
  tjMax: number;
  p: number;
  n: number;
  ta: number;
  tt: number;
  tb: number;
  tj: number;
  tim: string;
  thetaCS: number;
  thetaSA: number;
  board: boolean;
  layers: Layer[];
}

/**
 * Data-sheet thermal tables (TI, read from the PDFs 2026-12-05): θJA, θJC, ΨJT, ΨJB (°C/W) and T_J,max (°C).
 * θJC is RθJC(bot) (tab / exposed pad, the face a heatsink touches) where the table gives it, else RθJC(top).
 * T_J,max is the top of the recommended operating range, except LM358 whose table gives only the absolute maximum.
 *   LM317 SLVS044Z (Apr 2025) §6.3, §6.4 legacy chip, §6.5 new chip · LM358 SLOS068AB (Oct 2024) §5.2, §5.4 ·
 *   TLV755P SBVS320D (Sep 2024) §5.3, §5.4 (EVM rows have no RθJC: the JEDEC value is used).
 */
export const PACKAGES: Record<string, { ja: number; jc: number; jt: number; jb: number; tjMax: number } | null> = {
  Custom: null,
  'LM317 SOT-223 (DCY), new chip': { ja: 59.6, jc: 39.3, jt: 1.8, jb: 8.3, tjMax: 125 },
  'LM317 TO-220 (KCS), legacy chip': { ja: 23.5, jc: 0.1, jt: 3.0, jb: 7.8, tjMax: 125 },
  'LM317 TO-263 (KTT), legacy chip': { ja: 38.0, jc: 1.1, jt: 6.9, jb: 17.9, tjMax: 125 },
  'LM317 TO-263 (KTT), new chip': { ja: 41.0, jc: 0.9, jt: 10.4, jb: 22.6, tjMax: 125 },
  'LM358 SOIC-8 (D)': { ja: 124.7, jc: 66.9, jt: 19.2, jb: 67.2, tjMax: 150 },
  'TLV755P SOT-23-5 (DBV), JEDEC board': { ja: 231.1, jc: 118.4, jt: 28.4, jb: 63.8, tjMax: 125 },
  'TLV755P SOT-23-5 (DBV), TI EVM': { ja: 100.8, jc: 118.4, jt: 23.3, jb: 67.8, tjMax: 125 },
};

/**
 * Case-to-heatsink interface θCS (°C/W), onsemi AN1040/D (Roehr), Table 1: measured in onsemi’s laboratory, case
 * temperature under the die; TO-220AB at 8 in-lb with 2-mil mica, TO-204AA (TO-3) at 6 in-lb with 3-mil mica,
 * TO-126 at 6 in-lb with 2-mil mica. A pad soldered to copper: θCS ≈ 0 (TI SLVA118A §5).
 */
export const INTERFACES: Record<string, number | null> = {
  Custom: null,
  'TO-220, bare, dry': 1.2,
  'TO-220, bare, grease': 1.0,
  'TO-220, mica, dry': 3.4,
  'TO-220, mica + grease': 1.6,
  'TO-3, bare, dry': 0.5,
  'TO-3, bare, grease': 0.1,
  'TO-3, mica, dry': 1.3,
  'TO-3, mica + grease': 0.36,
  'TO-126, bare, dry': 2.0,
  'TO-126, bare, grease': 1.3,
  'TO-126, mica, dry': 4.3,
  'TO-126, mica + grease': 3.3,
  'Soldered pad': 0,
};

export const METHODS: { value: Method; label: string }[] = [
  { value: 'ja', label: 'θJA, no heatsink' },
  { value: 'sink', label: 'Heatsink stack (θJC + θCS + θSA)' },
  { value: 'jt', label: 'ΨJT from measured top' },
  { value: 'jb', label: 'ΨJB from measured board' },
];

export const SOLVES: Record<Method, Solve[]> = { ja: ['tj', 'p', 'ta'], sink: ['tj', 'p', 'ta', 'thetaSA'], jt: ['tj', 'tt'], jb: ['tj', 'tb'] };

const ID = 'thermal/junction-heatsink';
const ABS0 = -273.15;
const LIM = { p: 1e5, ta: 500, tt: 1000, tb: 1000, thetaSAmin: 1e-3, thetaSAmax: 1e4 };
/** Below this a required θSA is beyond natural-convection extrusions (rule of thumb, see NOTES) */
const SA_FORCED = 0.3;
/** Margin under which the result is MARGINAL (builder’s choice, see NOTES) */
const MARGIN = 10;
/** Heatsink surface temperature above which it is noted as a burn hazard (see NOTES) */
const HOT_TOUCH = 70;

export const defaults = (): JhState => ({
  method: 'ja',
  solveFor: 'tj',
  pkg: 'LM317 SOT-223 (DCY), new chip',
  thetaJA: 59.6,
  thetaJC: 39.3,
  psiJT: 1.8,
  psiJB: 8.3,
  tjMax: 125,
  p: 1,
  n: 1,
  ta: 50,
  tt: 70,
  tb: 75,
  tj: 109.6,
  tim: 'Custom',
  thetaCS: 0.5,
  thetaSA: 10,
  board: false,
  layers: [],
});

const isM = (...m: Method[]) => (_s: unknown, r: Record<string, any>) => m.includes(r.method);
const absZero = '−273.15 °C is absolute zero, the coldest temperature there is.';

const fields: FieldSpec[] = [
  {
    kind: 'section',
    title: 'Method and device',
    fields: [
      {
        kind: 'select',
        key: 'method',
        label: 'Method',
        options: METHODS,
        apply: (v: Method, s) => {
          // keep the unknown when the new method can still solve for it (it means the same there), else analyse
          if (!SOLVES[v]?.includes(s.solveFor)) s.solveFor = 'tj';
        },
        help: 'θJA: one data-sheet number from junction to air, no heatsink. Heatsink stack: junction → case → interface → heatsink → air, optionally with the board path in parallel. ΨJT / ΨJB: back-calculate the junction from a temperature you measured on the package top or on the board next to the part.',
      },
      {
        kind: 'select',
        key: 'pkg',
        label: 'Data-sheet values',
        options: Object.keys(PACKAGES),
        apply: (v: string, s) => {
          const p = PACKAGES[v];
          if (!p) return;
          s.thetaJA = p.ja;
          s.thetaJC = p.jc;
          s.psiJT = p.jt;
          s.psiJB = p.jb;
          s.tjMax = p.tjMax;
          // a data-sheet θJA is measured on the JEDEC board without a heatsink: never in parallel with one
          s.board = false;
        },
        help: 'Fills θJA, θJC, ΨJT, ΨJB and the junction rating from the Thermal Information table of the TI data sheet. θJC is the bottom (tab or pad) value where the table gives one. Editing a value switches this back to Custom.',
      },
      { kind: 'number', key: 'thetaJA', symbol: 'θ_JA', label: 'Junction–ambient', suffix: '°C/W', min: 1e-3, max: 1e4, visible: isM('ja', 'sink'), limitNote: 'Every package has some thermal resistance to the air; 0 °C/W would be a perfect heatsink. Data-sheet values run from about 20 to 300 °C/W.', help: 'Junction to ambient with no heatsink, on the board the part sits on. The data-sheet value is for the JEDEC test board in still air; your board can differ by a factor of two either way. With a heatsink it gives the “no heatsink” comparison and, with the board path on, the parallel path of SPRA953D eq. 6.' },
      { kind: 'number', key: 'thetaJC', symbol: 'θ_JC', label: 'Junction–case', suffix: '°C/W', min: 0, max: 1e4, visible: isM('sink'), limitNote: 'A thermal resistance cannot be negative.', help: 'Junction to the case face that touches the heatsink: RθJC(bot) for a tab or exposed pad, RθJC(top) for a heatsink on the plastic top.' },
      { kind: 'number', key: 'psiJT', symbol: 'Ψ_JT', label: 'Junction–top Ψ', suffix: '°C/W', min: 0, max: 1e4, visible: isM('jt'), limitNote: 'A characterization parameter cannot be negative: the junction is the hottest point of the package.', help: 'Junction-to-top characterization parameter from the data sheet (JESD51-2A). Not a thermal resistance: it is multiplied by the total power, not by the heat that flows through the top.' },
      { kind: 'number', key: 'psiJB', symbol: 'Ψ_JB', label: 'Junction–board Ψ', suffix: '°C/W', min: 0, max: 1e4, visible: isM('jb'), limitNote: 'A characterization parameter cannot be negative: the junction is the hottest point of the package.', help: 'Junction-to-board characterization parameter from the data sheet (JESD51-6), for a temperature measured on the board right next to the package.' },
      { kind: 'number', key: 'tjMax', symbol: 'T_J,max', label: 'Max junction rating', suffix: '°C', min: ABS0, max: 1000, limitNote: absZero, help: 'Top of the recommended operating junction range from the data sheet (often 125 °C or 150 °C), or a derated design limit.' },
    ],
  },
  {
    kind: 'section',
    title: 'Operating point',
    fields: [
      { kind: 'number', key: 'p', symbol: 'P_D', label: 'Power dissipated', unit: 'W', solvable: true, min: 0, max: LIM.p, visible: isM('ja', 'sink'), limitNote: 'Power dissipated is heat produced in the part; it cannot be negative.', help: 'Steady (average) power turned into heat in the part, at the hot junction (e.g. a MOSFET’s R_DS(on) at 100 °C). With several devices on one heatsink: the power of each device.' },
      { kind: 'number', key: 'p', symbol: 'P_D', label: 'Power dissipated', unit: 'W', min: 0, max: LIM.p, visible: isM('jt', 'jb'), limitNote: 'Power dissipated is heat produced in the part; it cannot be negative.', help: 'Total power dissipated in the part while the temperature was measured. The measured temperature itself depends on it, so it is not solved for here.' },
      { kind: 'number', key: 'ta', symbol: 'T_A', label: 'Ambient temperature', suffix: '°C', solvable: true, min: ABS0, max: LIM.ta, visible: isM('ja', 'sink'), limitNote: absZero, help: 'Air temperature around the part (inside the enclosure), not the room. For a heatsink: the air entering its fins.' },
      { kind: 'number', key: 'tt', symbol: 'T_T', label: 'Measured top temp.', suffix: '°C', solvable: true, min: ABS0, max: LIM.tt, visible: isM('jt'), limitNote: absZero, help: 'Temperature measured at the centre of the package top (fine thermocouple, IR camera), with the part dissipating P_D.' },
      { kind: 'number', key: 'tb', symbol: 'T_B', label: 'Measured board temp.', suffix: '°C', solvable: true, min: ABS0, max: LIM.tb, visible: isM('jb'), limitNote: absZero, help: 'Temperature measured on the board at the package edge, at the pin or pad closest to the die.' },
      { kind: 'number', key: 'tj', symbol: 'T_J', label: 'Junction temperature', suffix: '°C', solvable: true, min: ABS0, max: 1e12 /* covers every analysed T_J: 500 °C + 100 kW × (1e4 + 1e3 + 6e3 + 100 × 1e4) °C/W */, limitNote: absZero, help: 'Result in analysis. When solving for something else, this is the target junction temperature to design to, usually 10–25 °C below the rating.' },
    ],
  },
  {
    kind: 'section',
    title: 'Heatsink',
    visible: isM('sink'),
    fields: [
      { kind: 'number', key: 'n', symbol: 'n', label: 'Devices on heatsink', min: 1, max: 100, integer: true, limitNote: 'Count the identical devices that share this heatsink: at least one.', help: 'Identical devices, each dissipating P_D, on one heatsink. The heatsink then carries n × P_D.' },
      {
        kind: 'select',
        key: 'tim',
        label: 'Mounting',
        options: Object.keys(INTERFACES),
        apply: (v: string, s) => {
          const t = INTERFACES[v];
          if (t != null) s.thetaCS = t;
        },
        help: 'Case-to-heatsink interface measured by onsemi (AN1040, Table 1) at the rated screw torque: “mica” is a 2–3 mil mica washer. Other packages, pads or torques: enter θCS from the interface maker (Custom).',
      },
      { kind: 'number', key: 'thetaCS', symbol: 'θ_CS', label: 'Case–heatsink', suffix: '°C/W', min: 0, max: 1000, limitNote: 'A thermal resistance cannot be negative.', help: 'The interface between the case and the heatsink: grease, pad, insulator, or about 0 for a soldered pad.' },
      { kind: 'number', key: 'thetaSA', symbol: 'θ_SA', label: 'Heatsink–ambient', suffix: '°C/W', solvable: true, min: LIM.thetaSAmin, max: LIM.thetaSAmax, limitNote: 'Every heatsink has some resistance to the air: 0 °C/W would be an infinite one. Real ones run from about 0.1 °C/W (large, forced air) to 50 °C/W (small clip-on).', help: 'From the heatsink data sheet, at your airflow and with the heatsink’s full power. When solving: the largest θSA that still meets the target.' },
      { kind: 'toggle', key: 'board', label: 'Board path in parallel', on: 'On', off: 'Off', help: 'Off: all heat flows through the heatsink (SPRA953D eq. 5, conservative). On: θJA in parallel with the stack (eq. 6), valid only with θJA measured for your board without a heatsink, not the data-sheet JEDEC value.' },
    ],
  },
  {
    kind: 'section',
    title: 'Extra layers',
    collapsed: true,
    visible: isM('sink'),
    fields: [
      {
        kind: 'list',
        key: 'layers',
        addLabel: 'Add layer',
        maxItems: 6,
        variant: 'sub',
        itemTitle: (l, i) => `${i + 1} · ${l.name || 'Layer'}`,
        create: (prev) => (prev ? { ...prev } : { name: 'Spreader', theta: 0.2 }),
        fields: [
          {
            kind: 'group',
            fields: [
              { kind: 'text', key: 'name', label: 'Name', maxLength: 32 },
              { kind: 'number', key: 'theta', symbol: 'θ', label: 'Thermal resistance', suffix: '°C/W', min: 0, max: 1000, limitNote: 'A thermal resistance cannot be negative.', help: 'A spreader plate, insulator or second interface between the case and the heatsink, in series. A flat layer: θ = thickness / (conductivity × area).' },
            ],
          },
        ],
      },
    ],
  },
];

// ── formatting
const minus = (t: string) => t.replace(/-/g, '−');
const degC = (t: number, d = 1) => (!Number.isFinite(t) ? '—' : minus(Math.abs(t) >= 1e5 ? `${t.toExponential(3)} °C` : `${t.toFixed(d)} °C`));
const cw = (x: number) => (!Number.isFinite(x) ? '∞' : minus(x !== 0 && (Math.abs(x) >= 1e5 || Math.abs(x) < 1e-3) ? `${x.toExponential(3)} °C/W` : `${+x.toPrecision(4)} °C/W`));
const W = (x: number) => si(x, 'W', 4);
const pct = (x: number) => `${(x * 100).toFixed(x > 0 && x < 0.01 ? 2 : 1)} %`;

const NAME: Record<string, string> = {
  thetaJA: 'Junction–ambient thermal resistance',
  thetaJC: 'Junction–case thermal resistance',
  thetaCS: 'Case–heatsink thermal resistance',
  thetaSA: 'Heatsink thermal resistance',
  psiJT: 'Junction–top characterization parameter',
  psiJB: 'Junction–board characterization parameter',
  tjMax: 'Max junction rating',
  p: 'Power dissipated',
  n: 'Number of devices',
  ta: 'Ambient temperature',
  tt: 'Measured top temperature',
  tb: 'Measured board temperature',
  tj: 'Junction temperature',
};
const REF_NAME: Record<Method, string> = { ja: 'ambient', sink: 'ambient', jt: 'package top', jb: 'board' };
const SOLVE_LABEL: Record<Solve, string> = { tj: 'Junction temperature', p: 'Max power', ta: 'Max ambient', thetaSA: 'Required θSA', tt: 'Top-temperature limit', tb: 'Board-temperature limit' };

const toPath = (s: JhState): PathIn => ({
  method: s.method,
  thetaJA: s.thetaJA,
  thetaJC: s.thetaJC,
  thetaCS: s.thetaCS,
  layers: s.layers.map((l) => l.theta),
  thetaSA: s.thetaSA,
  n: s.n,
  board: s.board,
  psiJT: s.psiJT,
  psiJB: s.psiJB,
});
const refKey = (m: Method): 'ta' | 'tt' | 'tb' => (m === 'jt' ? 'tt' : m === 'jb' ? 'tb' : 'ta');

export function compute(st: JhState): CalcReport {
  try {
    return run(st);
  } catch (err) {
    return errorReport(ID, err);
  }
}

function validate(st: JhState): void {
  if (!METHODS.some((m) => m.value === st.method)) throw new InputError(`Unknown method “${String(st.method)}”.`, ['The method says which thermal path joins the junction to a known temperature, so the page cannot calculate without one.', 'Choose one of: θJA without heatsink (ja), heatsink stack (sink), ΨJT from a measured top temperature (jt), ΨJB from a measured board temperature (jb).']);
  for (const k of Object.keys(NAME) as (keyof JhState)[]) {
    if (typeof st[k] !== 'number' || !Number.isFinite(st[k] as number)) throw new InputError(`${NAME[k]} is not a number.`, [`Every temperature, power and thermal resistance enters the junction-temperature equation, so each needs a value.`, `Enter ${NAME[k].toLowerCase()} as a finite number, such as 1, 50 or 125.`]);
  }
  if (!Array.isArray(st.layers)) throw new InputError('The extra layers are not a list.', ['Extra layers are thermal resistances in series between the case and the heatsink.', 'Send them as a list of { name, theta } items, or an empty list for none.']);
  st.layers.forEach((l, i) => {
    if (typeof l?.theta !== 'number' || !Number.isFinite(l.theta)) throw new InputError(`Layer ${i + 1} thermal resistance is not a number.`, ['Each extra layer adds its thermal resistance to the path between the case and the heatsink.', 'Enter it in °C/W, such as 0.2 for a thin spreader, or remove the layer.']);
  });
  const sv = st.solveFor;
  if (!SOLVES[st.method].includes(sv)) {
    const m = METHODS.find((x) => x.value === st.method)!.label;
    throw new InputError(`The method “${m}” cannot solve for ${(SOLVE_LABEL[sv] ?? String(sv)).toLowerCase()}.`, [`With this method the page can solve for: ${SOLVES[st.method].map((k) => SOLVE_LABEL[k].toLowerCase()).join(', ')}.`, 'With a measured temperature the power is not solved for, because the measured temperature itself depends on the power; the heatsink θSA exists only in the heatsink method. Pick another unknown or another method.']);
  }
  for (const k of ['tjMax', 'ta', 'tt', 'tb', 'tj'] as const)
    if (st[k] < ABS0) throw new InputError(`${NAME[k]} cannot be below absolute zero (−273.15 °C).`, ['−273.15 °C is absolute zero, the coldest temperature there is.', 'Check the sign and the unit: the page works in °C, not K.']);
  if (sv !== 'p' && st.p < 0) throw new InputError('Power dissipated cannot be negative.', ['The power is the heat produced in the part, and heat only flows out of it.', 'A part that dissipates nothing sits at the ambient (or measured) temperature: enter 0 for that.']);
  if (st.method === 'sink') {
    if (!(Number.isInteger(st.n) && st.n >= 1)) throw new InputError('Number of devices must be a whole number of at least 1.', ['Each device on the heatsink dissipates the power entered, so the heatsink carries n times that heat; a fraction of a device has no meaning.', 'Enter the number of identical devices mounted on this heatsink: 1 or more.']);
    for (const k of ['thetaJC', 'thetaCS'] as const)
      if (st[k] < 0) throw new InputError(`${NAME[k]} cannot be negative.`, ['A thermal resistance is the temperature drop per watt of heat flowing through it. Heat only flows from hot to cold, so it is 0 or more.', 'Enter the data-sheet value, or 0 for a part of the path that does not matter.']);
    st.layers.forEach((l, i) => {
      if (l.theta < 0) throw new InputError(`Layer ${i + 1} thermal resistance cannot be negative.`, ['A spreader, insulator or interface layer adds to the thermal path: its thermal resistance is 0 or more.', 'Enter its value in °C/W, or remove the layer if it is not there.']);
    });
    if (sv !== 'thetaSA' && !(st.thetaSA > 0)) throw new InputError('Heatsink thermal resistance must be more than 0.', ['θSA is how many degrees the heatsink rises above the air per watt it carries. 0 would be an infinitely large heatsink.', 'Enter the value from the heatsink data sheet: about 0.1 °C/W (large, forced air) to 50 °C/W (small clip-on). To find the largest θSA that works, solve for it with ◎.']);
  }
  if ((st.method === 'ja' || st.method === 'sink') && !(st.thetaJA > 0))
    throw new InputError('Junction–ambient thermal resistance must be more than 0.', ['θJA is how many degrees the junction rises above the air per watt dissipated, with no heatsink. Every real package has some; 0 would be a perfect heatsink. Data-sheet values run from about 20 to 300 °C/W.', 'The heatsink method uses it too: for the comparison “do I need a heatsink at all?” and, with the board path on, as the path through the board.']);
  for (const k of ['psiJT', 'psiJB'] as const)
    if (st[k] < 0) throw new InputError(`${NAME[k]} cannot be negative.`, ['The junction is the hottest point of the package, so the temperature measured on the top or the board is never above it: Ψ is 0 or more.', 'Enter the value from the Thermal Information table of the data sheet.']);
}

interface Op {
  /** Power per device */
  p: number;
  /** Reference temperature (ambient, top or board) */
  ref: number;
  /** θSA at the operating point; null = no heatsink (device alone, θJA) */
  thetaSA: number | null;
  /** Path θ per device, junction to reference */
  theta: number;
  tj: number;
}

function run(st0: JhState): CalcReport {
  validate(st0);
  const s: JhState = { ...st0, layers: st0.layers.map((l) => ({ ...l })) };
  const m = s.method;
  const sv = s.solveFor;
  const rk = refKey(m);
  const path = toPath(s);
  const warnings: string[] = [];
  const notes: string[] = [];
  const report: CalcReport = { calc: ID, ok: true, solveFor: sv, results: [], graphs: [], tables: [], warnings, notes };
  const fail = (msg: string, detail: ErrorDetailItem[]) => failReport(ID, msg, detail, { solveFor: sv });
  const TJ_EQ = m === 'sink' ? (s.board ? 'T_J = T_A + P_D × θ_JA ∥ (θ_JC + θ_CS + Σθ + n·θ_SA)' : 'T_J = T_A + P_D × (θ_JC + θ_CS + Σθ + n·θ_SA)') : m === 'ja' ? 'T_J = T_A + P_D × θ_JA' : m === 'jt' ? 'T_J = T_T + P_D × Ψ_JT' : 'T_J = T_B + P_D × Ψ_JB';
  const HEAT = 'In steady state the junction sits above the reference temperature by the power times the thermal path:';

  // ── solve: closed-form inverses of T_J = T_ref + P·θ
  let op: Op;
  let solved: ResultItem | null = null;
  let special: CalcReport['status'] | undefined;
  const theta0 = pathTheta(path);
  const noSinkTj = (p: number) => s.ta + p * s.thetaJA;
  if (sv === 'tj') {
    op = { p: s.p, ref: s[rk], thetaSA: m === 'sink' ? s.thetaSA : null, theta: theta0, tj: s[rk] + s.p * theta0 };
  } else if (sv === 'p') {
    if (s.tj < s.ta)
      return fail(`The target junction temperature (${degC(s.tj)}) is below the ambient temperature (${degC(s.ta)}).`, [
        'A part that dissipates power always runs hotter than the air around it; with no power at all it sits exactly at the ambient. No power, however small, brings the junction below the air.',
        `To fix it, set the target junction temperature above ${degC(s.ta)}, usually 10–25 °C below the rating.`,
      ]);
    let p = (s.tj - s.ta) / theta0;
    let display = W(p);
    let value: number | null = p;
    if (p > LIM.p) {
      special = { text: 'NOT LIMITING', tone: 'pass' };
      warnings.push(`Not thermally limiting: the junction stays below the target even at ${W(LIM.p)} per device (this page’s largest power); the thermal limit would be ${si(p, 'W', 3)}.`);
      display = `> ${si(LIM.p, 'W', 3)}`;
      value = null;
      p = LIM.p;
    }
    op = { p, ref: s.ta, thetaSA: m === 'sink' ? s.thetaSA : null, theta: theta0, tj: s.ta + p * theta0 };
    solved = { key: 'p', label: m === 'sink' && s.n > 1 ? 'Max power per device' : 'Max power', symbol: 'P_D', value, unit: 'W', display, primary: true, solved: true, note: `for T_J = ${degC(s.tj)}` };
  } else if (sv === 'ta' || sv === 'tt' || sv === 'tb') {
    const ref = s.tj - s.p * theta0;
    if (ref < ABS0) {
      const what = sv === 'ta' ? 'ambient' : sv === 'tt' ? 'top temperature' : 'board temperature';
      return fail(`The power (${W(s.p)}) is too large for the target junction temperature (${degC(s.tj)}): the ${what} would have to be ${degC(ref)}, below absolute zero.`, [
        HEAT,
        { eq: TJ_EQ },
        `Here the rise P_D × θ = ${W(s.p)} × ${cw(theta0)} = ${degC(s.p * theta0)} is more than the gap between the target and absolute zero, so no ${what} can give that target.`,
        `To fix it, lower the power below ${W((s.tj - ABS0) / theta0)}, lower the thermal path, or raise the target.`,
      ]);
    }
    let r = ref;
    let value: number | null = ref;
    let display = degC(ref);
    if (ref > LIM[sv]) {
      special = { text: 'NOT LIMITING', tone: 'pass' };
      warnings.push(`Not limiting: the junction stays below the target for any ${REF_NAME[m]} temperature up to ${degC(LIM[sv], 0)} (this page’s limit); it would reach the target at ${degC(ref)}.`);
      display = `> ${degC(LIM[sv], 0)}`;
      value = null;
      r = LIM[sv];
    }
    op = { p: s.p, ref: r, thetaSA: m === 'sink' ? s.thetaSA : null, theta: theta0, tj: r + s.p * theta0 };
    const sym = sv === 'ta' ? 'T_A' : sv === 'tt' ? 'T_T' : 'T_B';
    solved = { key: sv, label: sv === 'ta' ? 'Max ambient' : sv === 'tt' ? 'Max top reading' : 'Max board reading', symbol: sym, value, unit: '°C', display, primary: true, solved: true, note: sv === 'ta' ? `for T_J = ${degC(s.tj)}` : `means T_J = ${degC(s.tj)} at ${W(s.p)}` };
  } else {
    // required θSA (heatsink method)
    if (s.p === 0 && s.tj >= s.ta) {
      special = { text: 'NO HEATSINK NEEDED', tone: 'pass' };
      op = { p: 0, ref: s.ta, thetaSA: null, theta: s.thetaJA, tj: s.ta };
      solved = { key: 'thetaSA', label: 'Heatsink θSA', symbol: 'θ_SA', value: null, unit: '°C/W', display: '—', primary: true, solved: true, note: 'none needed: no power' };
    } else {
      if (!(s.tj > s.ta))
        return fail(`The target junction temperature (${degC(s.tj)}) is not above the ambient temperature (${degC(s.ta)}).`, [
          'Heat only flows from hot to cold, so a junction that dissipates power is always hotter than the air. Even an infinitely large heatsink cannot bring it down to the ambient.',
          `To fix it, set the target junction temperature above ${degC(s.ta)}, usually 10–25 °C below the rating.`,
        ]);
      const need = (s.tj - s.ta) / s.p;
      const req = requiredThetaSA(path, need);
      const alone = noSinkTj(s.p);
      if (alone <= s.tj) {
        special = { text: 'NO HEATSINK NEEDED', tone: 'pass' };
        op = { p: s.p, ref: s.ta, thetaSA: null, theta: s.thetaJA, tj: alone };
        solved = { key: 'thetaSA', label: 'Heatsink θSA', symbol: 'θ_SA', value: null, unit: '°C/W', display: '—', primary: true, solved: true, note: `none needed: ${degC(alone)} without one` };
        notes.push(`Without a heatsink (θJA ${cw(s.thetaJA)}) the junction reaches ${degC(alone)}, at or below the ${degC(s.tj)} target.${Number.isFinite(req) && req > 0 && !s.board ? (req > LIM.thetaSAmax ? ' Any heatsink would also do.' : ` With all heat forced through a heatsink (eq. 5) one of θSA ≤ ${cw(req)} would also do.`) : ''}`);
      } else if (req < 0) {
        const best = s.ta + s.p * pathTheta(path, 0);
        const fx = fixedStack(path);
        const pBest = (s.tj - s.ta) / pathTheta(path, 0);
        return fail(`Even an ideal heatsink (θSA = 0) leaves the junction at ${degC(best)}, above the target junction temperature (${degC(s.tj)}).`, [
          `The heat must first cross the junction–case resistance, the interface and any extra layers (${cw(fx)} per device in total) before it reaches the heatsink. That part of the path is fixed by the package and the mounting, whatever heatsink you choose.`,
          { eq: `T_J(θ_SA = 0) = T_A + P_D × ${s.board ? 'θ_JA ∥ (θ_JC + θ_CS + Σθ)' : '(θ_JC + θ_CS + Σθ)'} = ${degC(s.ta)} + ${W(s.p)} × ${cw(pathTheta(path, 0))} = ${degC(best)}` },
          `To fix it, lower the power below ${W(pBest)} per device, use a better interface (grease instead of a dry joint, no insulator, a soldered pad) or a part with a lower θJC, spread the power over more devices, or raise the target.`,
        ]);
      } else if (req > LIM.thetaSAmax) {
        special = { text: 'NO HEATSINK NEEDED', tone: 'pass' };
        op = { p: s.p, ref: s.ta, thetaSA: req, theta: pathTheta(path, req), tj: s.tj };
        solved = { key: 'thetaSA', label: 'Heatsink θSA', symbol: 'θ_SA', value: null, unit: '°C/W', display: '—', primary: true, solved: true, note: `almost none: θSA ≤ ${cw(req)}` };
        warnings.push(`Almost no heatsink is needed: without one the junction reaches ${degC(alone)}, ${degC(alone - s.tj)} over the target, and any heatsink of θSA ≤ ${cw(req)} (a scrap of metal, or a little more copper) brings it to the target.`);
      } else {
        op = { p: s.p, ref: s.ta, thetaSA: req, theta: pathTheta(path, req), tj: s.tj };
        // a value below the field minimum is reported, never written back into the box
        const value = req >= LIM.thetaSAmin ? req : null;
        solved = { key: 'thetaSA', label: 'Max heatsink θSA', symbol: 'θ_SA', value, unit: '°C/W', display: cw(req), primary: true, solved: true, note: `for T_J = ${degC(s.tj)}` };
        if (req < SA_FORCED) warnings.push(`The heatsink must reach θSA ≤ ${cw(req)}: beyond natural-convection extrusions (roughly 0.3 °C/W and up). Plan on forced air, a liquid cold plate or heat pipes, or lower the power per device.`);
      }
    }
  }
  if (sv === 'tj') s.tj = op.tj;
  // everything below is evaluated at the operating point, including a solved (or range-limited) power or reference
  s.p = op.p;
  s[rk] = op.ref;

  // ── the operating point, from the one forward model
  const pOp = op.p;
  const theta = op.theta;
  const tj = op.tj;
  const analysis = sv === 'tj';
  const margin = s.tjMax - tj;
  const over = tj > s.tjMax + 1e-9;
  const isTheta = m === 'ja' || m === 'sink';
  const pMax = isTheta ? (s.tjMax - s.ta) / theta : NaN; // per device at the rating
  const taMax = s.tjMax - pOp * theta;
  const refMax = s.tjMax - pOp * theta; // Ψ methods: the surface reading that means T_J,max
  const hasSink = m === 'sink' && op.thetaSA != null;
  const sinkPath = { ...path, thetaSA: op.thetaSA ?? Infinity };

  // max θSA at the rating (heatsink method)
  let saMaxText = '';
  let saMax = NaN;
  if (m === 'sink') {
    // from the heatsink model itself (eq. 5 or 6); "no heatsink at all" is a separate check with θJA
    if (pOp === 0) {
      saMax = Infinity;
      saMaxText = 'any (no power)';
    } else if (!(s.tjMax > s.ta)) saMaxText = 'none works (ambient ≥ rating)';
    else {
      saMax = requiredThetaSA(path, (s.tjMax - s.ta) / pOp);
      saMaxText = !Number.isFinite(saMax) ? 'any (no heatsink needed)' : saMax < 0 ? 'none works' : saMax > LIM.thetaSAmax ? 'any (almost none needed)' : cw(saMax);
      if (Number.isFinite(saMax) && noSinkTj(pOp) <= s.tjMax) saMaxText += ' · or none at all';
    }
  }

  // ── status: the junction (analysed or target) against its rating
  if (over) report.status = { text: 'TOO HOT', tone: 'fail' };
  else if (special) report.status = special;
  else if (margin < MARGIN) report.status = { text: 'MARGINAL', tone: 'warn' };
  else report.status = { text: 'PASS', tone: 'pass' };

  // ── warnings
  if (over) {
    if (!analysis) warnings.push(`The target junction temperature (${degC(s.tj)}) is above the ${degC(s.tjMax)} rating: design to a target 10–25 °C below it.`);
    else if (isTheta && s.ta >= s.tjMax) warnings.push(`The ambient (${degC(s.ta)}) is already at or above the junction rating (${degC(s.tjMax)}): no power at all is allowed. Cool the enclosure or choose a part rated for a hotter junction.`);
    else if (m === 'ja') warnings.push(`T_J = ${degC(tj)} exceeds the ${degC(s.tjMax)} rating by ${degC(-margin)}. Keep the power below ${W(pMax)}, lower θJA below ${cw((s.tjMax - s.ta) / pOp)} (more copper, thermal vias, a better package), or add a heatsink (Heatsink stack method).`);
    else if (m === 'sink') {
      const alone = noSinkTj(pOp);
      const orNone = alone <= s.tjMax ? ` Without any heatsink the part alone reaches ${degC(alone)} (θJA ${cw(s.thetaJA)}).` : '';
      if (Number.isFinite(saMax) && saMax >= 0) warnings.push(`T_J = ${degC(tj)} exceeds the ${degC(s.tjMax)} rating by ${degC(-margin)}. Use a heatsink of θSA ≤ ${cw(saMax)} (now ${cw(s.thetaSA)}), or keep the power below ${W(pMax)} per device.${orNone}`);
      else if (saMax === Infinity) warnings.push(`T_J = ${degC(tj)} exceeds the ${degC(s.tjMax)} rating by ${degC(-margin)}.${orNone}`);
      else warnings.push(`T_J = ${degC(tj)} exceeds the ${degC(s.tjMax)} rating, and no heatsink can bring it to the rating: even θSA → 0 leaves ${degC(s.ta + pOp * pathTheta(path, 0))}. Reduce the power below ${W((s.tjMax - s.ta) / pathTheta(path, 0))} per device or improve θJC and the interface.${orNone ? `${orNone} A heatsink should not make the part hotter: check θJC, θCS and θJA, or switch the board path on.` : ''}`);
    }
    else warnings.push(`T_J = ${degC(tj)} exceeds the ${degC(s.tjMax)} rating by ${degC(-margin)}. At this power the ${REF_NAME[m]} reading must stay below ${degC(refMax)}.`);
  } else if (margin < MARGIN && !special) warnings.push(analysis ? `Only ${degC(margin)} of margin to the ${degC(s.tjMax)} rating. Data-sheet θ values and real boards easily differ by that much: aim for 10–25 °C.` : `The target (${degC(s.tj)}) leaves only ${degC(margin)} to the ${degC(s.tjMax)} rating. Data-sheet θ values and real boards easily differ by that much: aim for 10–25 °C.`);

  if (m === 'sink') {
    if (s.board && PACKAGES[s.pkg])
      warnings.push(`The board path uses θJA from the data-sheet preset (${cw(s.thetaJA)}), measured on the JEDEC test board without a heatsink. Eq. 6 needs θJA for your own board; in parallel with a heatsink the JEDEC value counts the package surface twice${s.thetaJC < s.thetaJA / 10 ? ' and, with θJC this small, makes the junction look much cooler than it is' : ''}. Switch the board path off or enter a θJA measured on your board.`);
    if (hasSink) {
      const share = sinkShare(sinkPath);
      if (s.board && share < 0.5) warnings.push(`The board carries ${pct(1 - share)} of the heat, more than the heatsink: the answer depends mostly on θJA. Use a θJA measured on your board, or switch the board path off for the conservative answer.`);
      const st = stackPath(sinkPath);
      if (!s.board && st > s.thetaJA) warnings.push(`The heatsink stack (${cw(st)} per device) is worse than the part alone without a heatsink (θJA ${cw(s.thetaJA)}). Check θSA; with a small heatsink much of the heat still leaves through the board: switch the board path on with a θJA for your board.`);
      const ifc = s.thetaCS + path.layers.reduce((a, b) => a + b, 0);
      const q = pOp * share;
      const rise = tj - s.ta;
      if (rise > 0 && (q * ifc) / rise > 0.4) warnings.push(`The interface and extra layers take ${pct((q * ifc) / rise)} of the temperature rise. Use a better interface (grease or a phase-change pad, a thinner insulator), or isolate the whole heatsink instead of insulating the part.`);
    }
    if (s.n > 1) notes.push(`${s.n} identical devices share the heatsink: each sees the same heatsink temperature, and the heatsink carries ${W(s.n * pOp)}. Devices with different powers need a network calculation.`);
  }

  // ── results
  const R: ResultItem[] = [];
  if (solved) R.push(solved);
  const tjNote = analysis ? `rise ${degC(tj - op.ref)} above the ${REF_NAME[m]}` : sv === 'thetaSA' && op.thetaSA == null ? 'without a heatsink' : Math.abs(tj - s.tj) < 1e-6 * Math.max(1, Math.abs(s.tj)) ? 'target' : `target ${degC(s.tj)} not reached`;
  R.push({ key: 'tj', label: 'Junction temperature', symbol: 'T_J', value: tj, unit: '°C', display: degC(tj), primary: true, solved: analysis, tone: over ? 'fail' : margin < MARGIN ? 'warn' : '', note: tjNote });
  R.push({ key: 'margin', label: 'Margin to T_J,max', symbol: 'ΔT', value: margin, unit: '°C', display: degC(margin), primary: true, tone: over ? 'fail' : margin < MARGIN ? 'warn' : 'pass', note: `T_J,max ${degC(s.tjMax, 0)}` });
  const gL = `Limits at T_J,max ${degC(s.tjMax, 0)}`;
  const pMaxText = isTheta ? (pMax > 0 ? W(pMax) : 'none (ambient ≥ rating)') : '';
  if (isTheta) R.push({ key: 'pMax', label: m === 'sink' && s.n > 1 ? 'Max power per device' : 'Max power', symbol: 'P_max', value: Math.max(pMax, 0), unit: 'W', display: pMaxText, primary: sv !== 'p', group: sv === 'p' ? gL : undefined, tone: pOp > pMax ? 'fail' : '', note: `at T_J,max, T_A ${degC(s.ta)}` });
  else R.push({ key: m === 'jt' ? 'ttMax' : 'tbMax', label: m === 'jt' ? 'Top reading at T_J,max' : 'Board reading at T_J,max', symbol: m === 'jt' ? 'T_T,max' : 'T_B,max', value: refMax, unit: '°C', display: degC(refMax), primary: sv === 'tj', group: sv === 'tj' ? undefined : gL, note: `at ${W(pOp)}` });

  const gP = 'Thermal path';
  if (isTheta) R.push({ key: 'theta', label: 'Junction–ambient θ, total', symbol: 'θ_total', value: theta, unit: '°C/W', display: cw(theta), group: gP, note: m === 'sink' ? (hasSink ? (s.board ? 'θJA ∥ stack (eq. 6)' : `stack incl. ${s.n > 1 ? `${s.n} × ` : ''}θSA (eq. 5)`) : 'no heatsink: θJA') : 'θJA' });
  else R.push({ key: 'psi', label: m === 'jt' ? 'ΨJT used' : 'ΨJB used', symbol: m === 'jt' ? 'Ψ_JT' : 'Ψ_JB', value: theta, unit: '°C/W', display: cw(theta), group: gP, note: 'characterization parameter, not a θ' });
  R.push({ key: 'rise', label: `Rise above the ${REF_NAME[m]}`, symbol: 'ΔT_J', value: tj - op.ref, unit: '°C', display: degC(tj - op.ref), group: gP });
  let table: TableSpec | null = null;
  if (m === 'sink') {
    R.push({ key: 'tjNoSink', label: 'T_J without heatsink', symbol: 'T_J,θJA', value: noSinkTj(pOp), unit: '°C', display: degC(noSinkTj(pOp)), group: gP, tone: noSinkTj(pOp) > s.tjMax ? 'fail' : '', note: `θJA ${cw(s.thetaJA)}` });
    if (hasSink) {
      const sn = stackNodes(sinkPath, pOp, s.ta);
      const tc = sn.nodes[1];
      const ts = sn.nodes[sn.nodes.length - 2];
      R.push({ key: 'tc', label: 'Case temperature', symbol: 'T_C', value: tc, unit: '°C', display: degC(tc), group: gP });
      R.push({ key: 'ts', label: 'Heatsink temperature', symbol: 'T_S', value: ts, unit: '°C', display: degC(ts), group: gP, note: ts > HOT_TOUCH ? 'burn hazard to touch' : undefined });
      if (s.board) {
        const sh = sinkShare(sinkPath);
        R.push({ key: 'shareSink', label: 'Heat through heatsink', value: sh, unit: '', display: `${pct(sh)} · ${si(pOp * sh, 'W', 3)}`, group: gP });
        R.push({ key: 'shareBoard', label: 'Heat through board', value: 1 - sh, unit: '', display: `${pct(1 - sh)} · ${si(pOp * (1 - sh), 'W', 3)}`, group: gP });
      }
      const gR = 'Rise breakdown';
      const q = sn.q;
      const ifc = s.thetaCS + path.layers.reduce((a, b) => a + b, 0);
      R.push({ key: 'stack', label: 'Stack to heatsink', symbol: 'θ_JS', value: fixedStack(path), unit: '°C/W', display: cw(fixedStack(path)), group: gR, note: 'θJC + θCS + Σθ layers' });
      R.push({ key: 'dtJC', label: 'Junction → case', value: q * s.thetaJC, unit: '°C', display: degC(q * s.thetaJC), group: gR });
      R.push({ key: 'dtIf', label: 'Across interface + layers', value: q * ifc, unit: '°C', display: degC(q * ifc), group: gR });
      R.push({ key: 'dtSA', label: 'Heatsink → air', value: ts - s.ta, unit: '°C', display: degC(ts - s.ta), group: gR, note: s.n > 1 ? `all ${s.n} devices` : undefined });
      table = stackTable(s, sinkPath, sn);
    }
  }
  if (isTheta) R.push({ key: 'taMax', label: 'Max ambient', symbol: 'T_A,max', value: taMax, unit: '°C', display: degC(taMax), group: gL, note: `at ${W(pOp)}${m === 'sink' && s.n > 1 ? ' per device' : ''}` });
  if (m === 'sink') R.push({ key: 'thetaSAMax', label: 'Max heatsink θSA', symbol: 'θ_SA,max', value: Number.isFinite(saMax) && saMax >= 0 ? saMax : null, unit: '°C/W', display: saMaxText, group: gL });
  report.results = R;
  if (table) report.tables.push(table);

  // ── notes by method (SPRA953D)
  if (m === 'ja') notes.push('θJA is measured on a JEDEC test board in still air, where about 70–95 % of the heat leaves through the board (SPRA953D §1): it compares packages; your board can be better or worse.');
  if (m === 'sink') notes.push(s.board ? 'Board path on: θJA in parallel with the heatsink stack (SPRA953D eq. 6), an approximation that needs θJA for your board without a heatsink.' : 'All heat is assumed to flow through the heatsink (SPRA953D eq. 5): conservative, and accurate when θJC is small compared with θJA.');
  if (m === 'jt') notes.push('ΨJT is not a thermal resistance: only part of the heat flows through the top, but Ψ is defined with the total power, so T_J = T_T + P·ΨJT (SPRA953D eq. 8). With a heatsink on the top use the heatsink method instead (§3.2), and never θJC with a measured top temperature.');
  if (m === 'jb') notes.push('ΨJB is not a thermal resistance: it is defined with the total power, and is close to θJB because the board carries 75–95 % of the heat (SPRA953D §5.1, eq. 9).');
  notes.push('Steady state, one-dimensional path. For pulsed power use the transient thermal impedance from the data sheet.');

  const mLabel = METHODS.find((x) => x.value === m)!.label;
  report.summary = `${W(pOp)}${m === 'sink' && s.n > 1 ? ` × ${s.n} devices` : ''} · ${mLabel} · ${REF_NAME[m]} ${degC(op.ref)}`;
  report.details = { theta, pMax, taMax, refMax, saMax, noSinkTj: m === 'sink' ? noSinkTj(pOp) : null, op };
  report.graphs = graphs(s, path, op, saMax);
  return report;
}

function stackTable(s: JhState, p: PathIn, sn: { tj: number; nodes: number[]; q: number }): TableSpec {
  // nodes: junction, case, the case side of each extra layer, heatsink, ambient
  const names = ['Junction', 'Case', ...s.layers.map((l, i) => `Into ${l.name || `layer ${i + 1}`}`), 'Heatsink', 'Ambient'];
  const thetas = [s.thetaJC, s.thetaCS, ...s.layers.map((l) => l.theta), p.n * p.thetaSA];
  const steps = ['θJC', 'θCS', ...s.layers.map((l, i) => `θ ${l.name || `layer ${i + 1}`}`), s.n > 1 ? `${s.n} × θSA` : 'θSA'];
  const rise = sn.tj - sn.nodes[sn.nodes.length - 1];
  const rows = names.map((nm, i) => {
    const dT = i < thetas.length ? sn.nodes[i] - sn.nodes[i + 1] : null;
    return { node: nm, t: sn.nodes[i], step: i < steps.length ? steps[i] : '', theta: i < thetas.length ? thetas[i] : null, dT, share: dT != null && rise > 0 ? dT / rise : null };
  });
  return {
    id: 'stack',
    title: 'Thermal stack',
    columns: [
      { key: 'node', label: 'Node', align: 'left' },
      { key: 't', label: 'Temperature', unit: '°C' },
      { key: 'step', label: 'Next θ', align: 'left' },
      { key: 'theta', label: 'θ', unit: '°C/W' },
      { key: 'dT', label: 'ΔT', unit: '°C' },
      { key: 'share', label: 'Share of rise' },
    ],
    rows,
    display: rows.map((r) => ({ node: r.node, t: degC(r.t), step: r.step, theta: r.theta == null ? '' : cw(r.theta), dT: r.dT == null ? '' : degC(r.dT), share: r.share == null ? '' : pct(r.share) })),
    note: `From the junction down to the air, per device${s.board ? `; ${pct(sinkShare(p))} of each device’s heat takes this path, the rest the board` : ''}.${s.n > 1 ? ` The heatsink row carries all ${s.n} devices (n × θSA per device).` : ''}`,
  };
}

const lin = (a: number, b: number, n: number) => Array.from({ length: n }, (_, i) => a + ((b - a) * i) / (n - 1));

function graphs(s: JhState, path: PathIn, op: Op, saMax: number): GraphSpec[] {
  const m = s.method;
  const sv = s.solveFor;
  const limits: GraphRef[] = [{ value: s.tjMax, label: `T_J,max ${s.tjMax.toFixed(0)} °C`, axis: 't', color: '#8b1e1e', dash: [6, 4] }];
  if (sv !== 'tj') limits.push({ value: s.tj, label: `target ${s.tj.toFixed(0)} °C`, axis: 't', color: '#c47b17', dash: [3, 3] });
  const th = op.theta;
  if (m === 'jt' || m === 'jb') {
    const lim = s.tjMax - op.p * th;
    const lo = Math.min(op.ref, lim, 0) - 10;
    const hi = Math.max(op.ref, lim, s.tjMax) + 15;
    const xs = lin(lo, hi, 101);
    const sym = m === 'jt' ? 'T_T' : 'T_B';
    return [
      {
        id: 'tj-vs-surface',
        title: `T_J vs measured ${m === 'jt' ? 'top' : 'board'} temperature`,
        x: { label: `Measured ${m === 'jt' ? 'top' : 'board'} temperature`, unit: '°C' },
        y: [{ id: 't', label: 'Junction temperature', unit: '°C' }],
        series: [
          { label: `T_J at ${si(op.p, 'W', 3)}`, x: xs, y: xs.map((x) => x + op.p * th), axis: 't', width: 2.2 },
          { label: `T_J = ${sym}`, x: xs, y: xs, axis: 't', color: '#9a8f7a', width: 1, dash: [4, 3] },
        ],
        hlines: limits,
        vlines: [{ value: lim, label: `${sym} limit ${lim.toFixed(1)} °C`, color: '#8b1e1e', dash: [3, 3] }],
        markers: [{ x: op.ref, y: op.tj, axis: 't', label: `${op.tj.toFixed(1)} °C` }],
      },
    ];
  }
  const out: GraphSpec[] = [];
  const hasSink = m === 'sink' && op.thetaSA != null;
  const sp = { ...path, thetaSA: op.thetaSA ?? Infinity };
  const pMax = (s.tjMax - s.ta) / th;
  const pTop = Math.max(op.p * 1.5, pMax > 0 ? pMax * 1.2 : 0, 1e-3);
  const ps = lin(0, pTop, 121);
  const series: GraphSpec['series'] = [{ label: 'T_J', x: ps, y: ps.map((p) => s.ta + p * th), axis: 't', width: 2.2 }];
  if (hasSink) {
    series.push(
      { label: 'T_C', x: ps, y: ps.map((p) => stackNodes(sp, p, s.ta).nodes[1]), axis: 't', color: '#4f8a8b', width: 1.4 },
      { label: 'T_S', x: ps, y: ps.map((p) => s.ta + p * sinkShare(sp) * s.n * (op.thetaSA as number)), axis: 't', color: '#6b5b95', width: 1.4 },
    );
    // the no-heatsink line is usually far steeper: draw it only up to the top of the heatsink curves, so it does not
    // squash them against the axis
    const yTop = Math.max(s.ta + pTop * th, s.tjMax, s.tj) + 0.1 * Math.max(1, Math.max(s.ta + pTop * th, s.tjMax, s.tj) - s.ta);
    const pEnd = Math.min(pTop, (yTop - s.ta) / s.thetaJA);
    const pn = lin(0, pEnd, 41);
    series.push({ label: 'T_J, no heatsink', x: pn, y: pn.map((p) => s.ta + p * s.thetaJA), axis: 't', color: '#9a8f7a', width: 1.2, dash: [5, 3] });
  }
  const vl: GraphRef[] = [{ value: op.p, label: `P ${si(op.p, 'W', 3)}` }];
  if (pMax > 0 && Math.abs(pMax - op.p) > 1e-9 * pTop) vl.push({ value: pMax, label: `P_max ${si(pMax, 'W', 3)}`, color: '#8b1e1e', dash: [3, 3] });
  out.push({
    id: 'tj-vs-p',
    title: hasSink ? 'Temperatures vs power' : 'T_J vs power',
    x: { label: m === 'sink' && s.n > 1 ? 'Power per device' : 'Power dissipated', unit: 'W' },
    y: [{ id: 't', label: 'Temperature', unit: '°C' }],
    series,
    hlines: limits,
    vlines: vl,
    markers: [{ x: op.p, y: op.tj, axis: 't', label: `${op.tj.toFixed(1)} °C` }],
  });

  const taLo = Math.min(-40, s.ta - 10);
  const taHi = Math.max(s.tjMax, s.ta + 10);
  const tas = lin(taLo, taHi, 121);
  out.push({
    id: 'derating',
    title: 'Max power vs ambient',
    x: { label: 'Ambient temperature', unit: '°C' },
    y: [{ id: 'p', label: m === 'sink' && s.n > 1 ? 'Max power per device' : 'Max power', unit: 'W', includeZero: true }],
    series: [
      { label: `at T_J,max ${s.tjMax.toFixed(0)} °C`, x: tas, y: tas.map((t) => Math.max((s.tjMax - t) / th, 0)), axis: 'p', width: 2.2 },
      ...(sv !== 'tj' ? [{ label: `at target ${s.tj.toFixed(0)} °C`, x: tas, y: tas.map((t) => Math.max((s.tj - t) / th, 0)), axis: 'p', color: '#c47b17', width: 1.4, dash: [5, 3] }] : []),
    ],
    hlines: [{ value: op.p, label: `P ${si(op.p, 'W', 3)}`, axis: 'p', color: '#9a8f7a', dash: [3, 3] }],
    vlines: [{ value: op.ref, label: `T_A ${op.ref.toFixed(0)} °C` }],
    markers: [{ x: op.ref, y: op.p, axis: 'p' }],
  });

  if (m === 'sink') {
    const sa0 = s.ta + op.p * pathTheta(path, 0);
    const cur = op.thetaSA;
    const hi = Math.max(100, cur != null && Number.isFinite(cur) ? cur * 3 : 0, Number.isFinite(saMax) && saMax > 0 ? Math.min(saMax * 3, 1e5) : 0);
    const lo = Math.min(0.01, cur != null && cur > 0 ? cur / 3 : 0.01);
    const xs = Array.from({ length: 121 }, (_, i) => lo * (hi / lo) ** (i / 120));
    const hl = [...limits, { value: s.ta + op.p * s.thetaJA, label: 'no heatsink', axis: 't', color: '#9a8f7a', dash: [2, 3] }];
    out.push({
      id: 'tj-vs-thetasa',
      title: 'T_J vs heatsink θSA',
      subtitle: `θSA → 0: T_J = ${sa0.toFixed(1)} °C`,
      x: { label: 'Heatsink–ambient θSA', unit: '°C/W', log: true },
      y: [{ id: 't', label: 'Junction temperature', unit: '°C' }],
      series: [{ label: 'T_J', x: xs, y: xs.map((x) => s.ta + op.p * pathTheta(path, x)), axis: 't', width: 2.2 }],
      hlines: hl,
      markers: cur != null && cur > 0 ? [{ x: cur, y: op.tj, axis: 't', label: `${op.tj.toFixed(1)} °C` }] : [],
    });
  }
  return out;
}

function load(raw: unknown): JhState {
  const d = defaults();
  if (!raw || typeof raw !== 'object') return d;
  const r = raw as Partial<JhState>;
  const s: JhState = { ...d, ...r, layers: Array.isArray(r.layers) ? r.layers.slice(0, 6).map((l) => ({ name: String(l?.name ?? 'Layer'), theta: Number(l?.theta) })) : [] };
  if (!METHODS.some((m) => m.value === s.method)) s.method = d.method;
  if (!SOLVES[s.method].includes(s.solveFor)) s.solveFor = 'tj';
  if (!(s.pkg in PACKAGES)) s.pkg = 'Custom';
  if (!(s.tim in INTERFACES)) s.tim = 'Custom';
  s.board = !!s.board;
  return s;
}

export const def: CalcDef<JhState> = {
  id: ID,
  version: '0.1.0',
  method:
    'T_J = T_ref + P·θ: θJA alone (TI SPRA953D eq. 1); heatsink stack θJC + θCS + Σθ + n·θSA (SPRA953D eq. 5, TI SLVA118A eq. 8–10), optionally θJA in parallel (SPRA953D eq. 6); ΨJT / ΨJB with a measured top or board temperature (eq. 8, 9). Interface presets from onsemi AN1040 Table 1, package presets from TI data sheets. Solves are the exact closed-form inverses.',
  fields,
  defaults,
  load,
  // The options are global, but each method offers only some of them (SOLVES). The mode-switch harness tries every
  // option from every state, so "cannot solve for …" round-trip flags for options the method does not offer are
  // expected (low); the page itself never shows them, because the ◎ buttons are only on the method's fields.
  solve: {
    default: 'tj',
    analysis: 'tj',
    options: [
      { key: 'tj', label: 'Junction temperature (analysis)' },
      { key: 'p', label: 'Max power for a target T_J' },
      { key: 'ta', label: 'Max ambient for a target T_J' },
      { key: 'thetaSA', label: 'Required heatsink θSA for a target T_J' },
      { key: 'tt', label: 'Top-temperature limit for a target T_J' },
      { key: 'tb', label: 'Board-temperature limit for a target T_J' },
    ],
  },
  compute,
  sync: (s) => {
    const p = PACKAGES[s.pkg];
    if (p && (p.ja !== s.thetaJA || p.jc !== s.thetaJC || p.jt !== s.psiJT || p.jb !== s.psiJB)) s.pkg = 'Custom';
    const t = INTERFACES[s.tim];
    if (t != null && Math.abs(t - s.thetaCS) > 1e-12) s.tim = 'Custom';
  },
  examples: [
    { id: 'default', label: 'LM317 SOT-223, 1 W at 50 °C (θJA)', state: defaults() },
    {
      id: 'lm358-too-hot',
      label: 'LM358 SOIC-8 dissipating 0.6 W at 85 °C: too hot',
      state: { ...defaults(), method: 'ja', solveFor: 'tj', pkg: 'LM358 SOIC-8 (D)', thetaJA: 124.7, thetaJC: 66.9, psiJT: 19.2, psiJB: 67.2, tjMax: 150, p: 0.6, ta: 85, tj: 125 },
    },
    {
      id: 'to220-thetasa',
      label: 'TO-220, 10 W at 40 °C, mica + grease: heatsink for T_J 125 °C',
      state: { ...defaults(), method: 'sink', solveFor: 'thetaSA', pkg: 'Custom', thetaJA: 62, thetaJC: 1.0, tjMax: 150, p: 10, n: 1, ta: 40, tj: 125, tim: 'TO-220, mica + grease', thetaCS: 1.6, thetaSA: 5, board: false, layers: [] },
    },
    {
      id: 'four-fets',
      label: 'Four TO-220 FETs on one heatsink, 6 W each, mica + grease',
      state: { ...defaults(), method: 'sink', solveFor: 'tj', pkg: 'Custom', thetaJA: 62, thetaJC: 0.8, tjMax: 175, p: 6, n: 4, ta: 40, tj: 100, tim: 'TO-220, mica + grease', thetaCS: 1.6, thetaSA: 1, board: false, layers: [] },
    },
    {
      id: 'spreader-max-power',
      label: 'TO-220 with dry mica and an Al spreader: max power at 55 °C',
      state: { ...defaults(), method: 'sink', solveFor: 'p', pkg: 'Custom', thetaJA: 62, thetaJC: 1.0, tjMax: 150, p: 10, n: 1, ta: 55, tj: 125, tim: 'TO-220, mica, dry', thetaCS: 3.4, thetaSA: 3, board: false, layers: [{ name: 'Al spreader', theta: 0.15 }] },
    },
    {
      id: 'tlv755p-max-power',
      label: 'TLV755P SOT-23-5 on the JEDEC board: max power at 85 °C',
      state: { ...defaults(), method: 'ja', solveFor: 'p', pkg: 'TLV755P SOT-23-5 (DBV), JEDEC board', thetaJA: 231.1, thetaJC: 118.4, psiJT: 28.4, psiJB: 63.8, tjMax: 125, p: 0.1, ta: 85, tj: 115 },
    },
    {
      id: 'to3-analysis',
      label: 'TO-3, 25 W at 45 °C, mica + grease, θSA 2 °C/W',
      state: { ...defaults(), method: 'sink', solveFor: 'tj', pkg: 'Custom', thetaJA: 35, thetaJC: 1.5, tjMax: 150, p: 25, n: 1, ta: 45, tj: 125, tim: 'TO-3, mica + grease', thetaCS: 0.36, thetaSA: 2, board: false, layers: [] },
    },
    {
      id: 'board-path',
      label: 'TO-263 with a top heatsink and θJA measured on the board (board path)',
      state: { ...defaults(), method: 'sink', solveFor: 'tj', pkg: 'Custom', thetaJA: 45, thetaJC: 1.1, psiJT: 6.9, psiJB: 17.9, tjMax: 125, p: 4, n: 1, ta: 60, tj: 110, tim: 'Custom', thetaCS: 0.5, thetaSA: 20, board: true, layers: [] },
    },
    {
      id: 'no-solution',
      label: '60 W on one TO-220: no heatsink is good enough (error)',
      state: { ...defaults(), method: 'sink', solveFor: 'thetaSA', pkg: 'Custom', thetaJA: 62, thetaJC: 1.0, tjMax: 150, p: 60, n: 1, ta: 40, tj: 125, tim: 'TO-220, mica + grease', thetaCS: 1.6, thetaSA: 5, board: false, layers: [] },
    },
    {
      id: 'tlv755p-psi-top',
      label: 'TLV755P on the TI EVM: 0.4 W, top measured at 85 °C (ΨJT)',
      state: { ...defaults(), method: 'jt', solveFor: 'tj', pkg: 'TLV755P SOT-23-5 (DBV), TI EVM', thetaJA: 100.8, thetaJC: 118.4, psiJT: 23.3, psiJB: 67.8, tjMax: 125, p: 0.4, tt: 85, tj: 100 },
    },
    {
      id: 'lm317-psi-board',
      label: 'LM317 SOT-223, 1 W, board measured at 75 °C (ΨJB)',
      state: { ...defaults(), method: 'jb', solveFor: 'tj', p: 1, tb: 75, tj: 100 },
    },
  ],
};
