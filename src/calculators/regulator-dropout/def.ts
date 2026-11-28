/** Voltage-regulator dropout / headroom — calculator definition (inputs, solve-for, report). DOM-free. */

import { ldoPower } from '@/calculators/ldo-thermal/model';
import type { CalcDef, CalcReport, GraphSpec, ResultItem } from '@/core/calc/types';
import { InputError, emptyReport, errorReport, failReport, type ErrorDetailItem } from '@/core/calc/types';
import type { FieldSpec } from '@/core/form/form';
import { si } from '@/core/units';
import { type DropModel, type DropParams, type Source, batterySource, dcSource, iForVdo, margin, vdoAt } from './model';

export const ID = 'general/voltage-regulator-dropout';

export type DropSolve = 'margin' | 'iout' | 'vout' | 'vin' | 'vEnd';

export interface DropState {
  solveFor: DropSolve;
  vout: number;
  iout: number;
  model: DropModel;
  vdo: number;
  vdo1: number;
  i1: number;
  vdo2: number;
  i2: number;
  ignd: number;
  source: 'dc' | 'battery';
  vin: number;
  /** ± % */
  vinTol: number;
  /** Peak-to-peak ripple on the input, V */
  ripple: number;
  chem: string;
  cells: number;
  vFull: number;
  vNom: number;
  vEnd: number;
  /** Headroom margin: result in analysis, target otherwise */
  margin: number;
}

/**
 * Per-cell voltages (full / nominal / end of discharge), typical values from D. Linden, T. B. Reddy,
 * Handbook of Batteries, 4th ed. (McGraw-Hill, 2011), ch. 1 and the chemistry chapters. Cells differ:
 * Li-ion end-of-discharge is 2.5–3.0 V by maker, alkaline cut-off 0.8–1.1 V by application. The lead-acid
 * “full” value is the absorption-charge voltage (worst-case dissipation with a charger connected).
 */
export const CELLS: Record<string, [number, number, number] | null> = {
  'Li-ion / LiPo (4.2 / 3.7 / 3.0 V)': [4.2, 3.7, 3.0],
  'LiFePO₄ (3.65 / 3.2 / 2.5 V)': [3.65, 3.2, 2.5],
  'NiMH (1.4 / 1.2 / 1.0 V)': [1.4, 1.2, 1.0],
  'Alkaline (1.6 / 1.5 / 0.9 V)': [1.6, 1.5, 0.9],
  'Lead-acid (2.4 charging / 2.0 / 1.75 V)': [2.4, 2.0, 1.75],
  Custom: null,
};

export const defaults = (): DropState => ({
  solveFor: 'margin',
  vout: 3.3,
  iout: 0.5,
  model: 'rdson',
  vdo: 2,
  vdo1: 0.3,
  i1: 0.5,
  vdo2: 0.6,
  i2: 1,
  ignd: 1e-3,
  source: 'dc',
  vin: 5,
  vinTol: 5,
  ripple: 0,
  chem: 'Li-ion / LiPo (4.2 / 3.7 / 3.0 V)',
  cells: 1,
  vFull: 4.2,
  vNom: 3.7,
  vEnd: 3.0,
  margin: 1.15,
});

const MODELS: { value: DropModel; label: string }[] = [
  { value: 'rdson', label: 'MOS pass: V_DO ∝ I (R_DS(on))' },
  { value: 'points', label: 'Two data-sheet points' },
  { value: 'fixed', label: 'Fixed V_DO (78xx, LM317)' },
];

const isDc = (_s: unknown, r: Record<string, any>) => r.source === 'dc';
const isBat = (_s: unknown, r: Record<string, any>) => r.source === 'battery';

const fields: FieldSpec[] = [
  {
    kind: 'section',
    title: 'Regulator',
    note: 'Click ◎ to choose the unknown. Use the dropout at your worst temperature (usually hot).',
    fields: [
      { kind: 'number', key: 'vout', symbol: 'V_out', label: 'Output voltage', unit: 'V', solvable: true, min: 0.01, max: 1000, limitNote: 'A regulator with no output voltage regulates nothing.', onUnsolve: (_s, r) => (r.solveFor = 'margin'), help: 'Regulated output. Solving for it gives the highest output this input can hold with the target margin.' },
      { kind: 'number', key: 'iout', symbol: 'I_out', label: 'Load current', unit: 'A', solvable: true, min: 0, max: 100, visible: (_s, r) => r.model !== 'fixed', onUnsolve: (_s, r) => (r.solveFor = 'margin'), help: 'Maximum steady load current: dropout is worst at full load. Solving for it gives the largest load that keeps the target margin.' },
      // A fixed dropout does not depend on the load, so there is nothing to solve the current for: same state key, no ◎.
      { kind: 'number', key: 'iout', symbol: 'I_out', label: 'Load current', unit: 'A', min: 0, max: 100, visible: (_s, r) => r.model === 'fixed', help: 'Maximum steady load current (for the dissipation; a fixed dropout does not depend on it).' },
      {
        kind: 'select',
        key: 'model',
        label: 'Dropout model',
        options: MODELS,
        apply: (v, _s, r) => {
          // a fixed dropout does not depend on the load: there is no maximum current to solve for
          if (v === 'fixed' && r.solveFor === 'iout') r.solveFor = 'margin';
        },
        help: 'MOS pass (PMOS/NMOS LDO): dropout is the channel resistance times the current, so give one data-sheet point. Two points: a straight line through two dropout specs (bipolar LDOs). Fixed: NPN/Darlington regulators need about 2–3 V regardless of load.',
      },
      { kind: 'number', key: 'vdo', symbol: 'V_DO', label: 'Dropout voltage', unit: 'V', min: 0, max: 50, visible: (_s, r) => r.model === 'fixed', help: '78xx: 2 V typical at 1 A; LM317: up to 3 V headroom. Use the worst-case data-sheet value.' },
      { kind: 'number', key: 'vdo1', symbol: 'V_DO,1', label: 'Dropout at I₁', unit: 'V', min: 0, max: 50, visible: (_s, r) => r.model !== 'fixed', help: 'Data-sheet dropout voltage, typically specified at the rated current (e.g. 300 mV at 500 mA).' },
      { kind: 'number', key: 'i1', symbol: 'I₁', label: 'at current I₁', unit: 'A', min: 1e-6, max: 100, visible: (_s, r) => r.model !== 'fixed', help: 'The load current of that dropout spec.' },
      { kind: 'number', key: 'vdo2', symbol: 'V_DO,2', label: 'Dropout at I₂', unit: 'V', min: 0, max: 50, visible: (_s, r) => r.model === 'points', help: 'A second data-sheet point (another load current, or read from the dropout-vs-current curve).' },
      { kind: 'number', key: 'i2', symbol: 'I₂', label: 'at current I₂', unit: 'A', min: 1e-6, max: 100, visible: (_s, r) => r.model === 'points' },
      { kind: 'number', key: 'ignd', symbol: 'I_GND', label: 'Ground current', unit: 'A', min: 0, max: 1, help: 'Quiescent/ground-pin current at this load: counts in the input current, efficiency and dissipation.' },
    ],
  },
  {
    kind: 'section',
    title: 'Input source',
    fields: [
      {
        kind: 'select',
        key: 'source',
        label: 'Source',
        options: [
          { value: 'dc', label: 'DC supply (tolerance, ripple)' },
          { value: 'battery', label: 'Battery' },
        ],
        apply: (v, _s, r) => {
          // the other source's unknown is hidden now: go back to the headroom analysis
          if ((v === 'dc' && r.solveFor === 'vEnd') || (v === 'battery' && r.solveFor === 'vin')) r.solveFor = 'margin';
        },
      },
      { kind: 'number', key: 'vin', symbol: 'V_in', label: 'Supply (average)', unit: 'V', solvable: true, min: 0, max: 1000, visible: isDc, onUnsolve: (_s, r) => (r.solveFor = 'margin'), help: 'Nominal (average) input. Solving for it gives the lowest nominal supply that keeps the target margin at low line and in the ripple valley.' },
      { kind: 'number', key: 'vinTol', symbol: 'tol', label: 'Supply tolerance', suffix: '%', min: 0, max: 50, visible: isDc, help: 'Low-line tolerance of the supply (±5 % for USB VBUS at the host connector, wider after cable drop).' },
      { kind: 'number', key: 'ripple', symbol: 'V_pp', label: 'Ripple peak-to-peak', unit: 'V', min: 0, max: 1000, visible: isDc, help: 'Ripple on the input (rectifier/bulk-capacitor ripple, switcher ripple). Its valley, V_in − V_pp/2, is what the regulator sees at the worst instant.' },
      {
        kind: 'select',
        key: 'chem',
        label: 'Chemistry',
        options: Object.keys(CELLS),
        visible: isBat,
        apply: (v, s) => {
          const c = CELLS[v];
          if (!c) return;
          [s.vFull, s.vNom, s.vEnd] = c;
          if (s.solveFor === 'vEnd') s.solveFor = 'margin';
        },
        help: 'Fills typical full / nominal / end-of-discharge voltages per cell (Linden’s Handbook of Batteries). Use your cell’s data sheet and your cut-off.',
      },
      { kind: 'number', key: 'cells', symbol: 'n', label: 'Cells in series', min: 1, max: 200, integer: true, visible: isBat },
      { kind: 'number', key: 'vFull', symbol: 'V_full', label: 'Full cell voltage', unit: 'V', min: 0.1, max: 10, visible: isBat, help: 'Highest cell voltage: sets the worst dissipation. Li-ion 4.2 V at end of charge; lead-acid 2.4 V while charging (2.25–2.3 V float, 2.1 V open circuit). Use the charge or float voltage if the charger stays connected.' },
      { kind: 'number', key: 'vNom', symbol: 'V_nom', label: 'Nominal cell voltage', unit: 'V', min: 0.1, max: 10, visible: isBat, help: 'Mid-discharge plateau: used for the typical efficiency.' },
      { kind: 'number', key: 'vEnd', symbol: 'V_end', label: 'End-of-discharge', unit: 'V', min: 0, max: 10, solvable: true, visible: isBat, onUnsolve: (_s, r) => (r.solveFor = 'margin'), help: 'Cell voltage at the end of use (under load). Solving for it gives the lowest cell voltage at which the regulator still holds V_out with the target margin.' },
    ],
  },
  {
    kind: 'section',
    title: 'Headroom',
    fields: [
      { kind: 'number', key: 'margin', symbol: 'ΔV', label: 'Headroom margin', unit: 'V', solvable: true, min: -1e12, max: 2000 /* analysis covers V_DO = 50 V/1 µA × 100 A */, help: 'Lowest input minus (V_out + V_DO). Calculated in analysis; when solving for something else it is the margin to design to (0 = exactly at dropout).' },
    ],
  },
];

const LABEL: Record<DropSolve, string> = { margin: 'Headroom margin', iout: 'Maximum load current', vout: 'Maximum output voltage', vin: 'Minimum supply (average)', vEnd: 'Cell voltage at dropout' };
const SYM: Record<DropSolve, string> = { margin: 'ΔV', iout: 'I_out,max', vout: 'V_out,max', vin: 'V_in', vEnd: 'V_end' };

const fV = (v: number, d = 4) => si(v, 'V', d);
const fI = (i: number) => si(i, 'A', 3);
const fP = (p: number) => si(p, 'W', 3);
const pct = (x: number) => `${(x * 100).toFixed(1)} %`;

function fail(msg: string, detail: ErrorDetailItem[], s: DropState): CalcReport {
  return failReport(ID, msg, detail, { solveFor: s.solveFor });
}

const NAME: Record<string, string> = {
  vout: 'Output voltage', iout: 'Load current', vdo: 'Dropout voltage', vdo1: 'Dropout at I₁', i1: 'Current I₁', vdo2: 'Dropout at I₂', i2: 'Current I₂', ignd: 'Ground current',
  vin: 'Supply (average)', vinTol: 'Supply tolerance', ripple: 'Ripple peak-to-peak', cells: 'Cells in series', vFull: 'Full cell voltage', vNom: 'Nominal cell voltage', vEnd: 'End-of-discharge', margin: 'Headroom margin',
};
const HEADROOM = 'A linear regulator can only hold its output while the input stays above the output by at least the dropout voltage, the smallest voltage its pass transistor needs across it. The headroom margin is what is left over at the lowest input:';
const HEADROOM_EQ = { eq: 'ΔV = V_in,min − V_out − V_DO(I_out)' };

const dropParams = (s: DropState): DropParams => ({ model: s.model, vdo: s.vdo, ron: s.vdo1 / s.i1, i1: s.i1, vdo1: s.vdo1, i2: s.i2, vdo2: s.vdo2 });
const sourceOf = (s: DropState): Source => (s.source === 'battery' ? batterySource(s.cells, s.vFull, s.vNom, s.vEnd) : dcSource(s.vin, s.vinTol / 100, s.ripple));

export function compute(st: DropState): CalcReport {
  try {
    return run(st);
  } catch (e) {
    return { ...errorReport(ID, e), solveFor: st.solveFor };
  }
}

function run(st: DropState): CalcReport {
  const s: DropState = { ...st };
  for (const k of ['vout', 'iout', 'vdo', 'vdo1', 'i1', 'vdo2', 'i2', 'ignd', 'vin', 'vinTol', 'ripple', 'cells', 'vFull', 'vNom', 'vEnd', 'margin'] as const) {
    if (typeof s[k] !== 'number' || !Number.isFinite(s[k])) throw new InputError(`${NAME[k]} is not a number.`, [`${NAME[k]} needs a finite number, such as 3.3, 0.5 or 300m.`]);
  }
  for (const k of ['vdo', 'vdo1', 'vdo2', 'ignd', 'ripple'] as const)
    if (s[k] < 0) throw new InputError(`${NAME[k]} cannot be negative.`, [k === 'ignd' ? 'The ground current is what the regulator itself draws from the input, 0 A or more. Take it from the data sheet at your load.' : k === 'ripple' ? 'Ripple is a peak-to-peak amplitude, 0 V or more. Enter 0 for a clean DC supply.' : 'A dropout voltage is the smallest voltage the pass transistor needs across it, 0 V or more. Take it from the data sheet at your temperature.']);
  if (s.model !== 'fixed' && !(s.i1 > 0)) throw new InputError('Current I₁ must be more than 0.', ['The dropout model is scaled from the data-sheet point: the dropout at I₁ divided by I₁ gives the pass transistor’s on-resistance. Enter the load current at which the data sheet gives that dropout (often the rated current).']);
  // Two points at the same current define no slope: use the line through the origin instead (and say so),
  // so switching to this model from a state with I₂ = I₁ still gives an answer.
  const samePoint = s.model === 'points' && Math.abs(s.i2 - s.i1) < 1e-12 * Math.max(s.i1, s.i2);
  if (samePoint) s.model = 'rdson';
  if (s.source === 'dc' && (s.vinTol < 0 || s.vinTol >= 100)) throw new InputError(`Supply tolerance (${s.vinTol} %) must be between 0 and 100 %.`, ['The tolerance is how far below its nominal value the supply may sag: ±5 % for USB at the host, wider after cable drop. 100 % or more would let the supply fall to 0 V.']);
  if (s.source === 'battery' && !(s.cells >= 1)) throw new InputError('Cells in series must be 1 or more.', ['A battery has at least one cell. Enter how many cells are in series (a 2S pack has 2).']);
  if (s.solveFor === 'vin' && s.source !== 'dc') s.solveFor = 'margin';
  if (s.solveFor === 'vEnd' && s.source !== 'battery') s.solveFor = 'margin';
  const p = dropParams(s);

  // ── solve: every model is linear in I, V_out and the input, so the inverses are exact.
  // Mode-switch harness: the medium "error-after-edit" flags left are typed numbers whose target has no answer
  // (a cell above 10 V, a supply above 1 kV, an input below the zero-load dropout…): those errors are intended.
  const need = () => s.vout + vdoAt(p, s.iout) + s.margin;
  switch (s.solveFor) {
    case 'margin':
      break;
    case 'iout': {
      if (s.model === 'fixed')
        return fail('A fixed dropout does not depend on the load current, so there is no maximum load to solve for.', [
          'A 78xx or LM317 needs about the same 2–3 V of headroom at any load, so the headroom does not limit the load current: its current limit and its dissipation do.',
          'To fix it, choose a load-dependent dropout model (MOS pass or two data-sheet points), or solve for the headroom margin and check the dissipation.',
        ], s);
      if (s.model === 'points' && !((s.vdo2 - s.vdo1) / (s.i2 - s.i1) > 0))
        return fail(`The two dropout points (${fV(s.vdo1, 3)} at ${fI(s.i1)}, ${fV(s.vdo2, 3)} at ${fI(s.i2)}) give a dropout that does not rise with load.`, [
          'The maximum load is where the dropout grows into the available headroom. Real regulators need more headroom at higher current, so the dropout rises with load. With a flat or falling line there is no such point.',
          'To fix it, check the data-sheet points: the higher current should have the higher dropout. Check also that the currents are not swapped.',
        ], s);
      const x = sourceOf(s).vMin - s.vout - s.margin;
      const unlimited = () =>
        fail('The dropout does not limit the load here: even 100 A would keep the headroom margin.', [
          HEADROOM,
          HEADROOM_EQ,
          `With this input and output the dropout could grow to ${fV(x, 3)} before the margin is used up, which this dropout model only reaches above 100 A. The load is limited by the regulator’s current limit and its dissipation instead.`,
          'Solve for the headroom margin to see the dissipation at your load, or check the dropout data-sheet point.',
        ], s);
      // a 0 V dropout point gives a zero on-resistance: no load current ever uses up the headroom
      if (s.model === 'rdson' && p.ron === 0 && x >= 0) return unlimited();
      const i = iForVdo(p, x);
      if (i == null)
        return fail(
          x < 0
            ? `The lowest input (${fV(sourceOf(s).vMin, 3)}) is below the output voltage plus the headroom margin (${fV(s.vout + s.margin, 3)}), even with no load.`
            : `The lowest input leaves ${fV(x, 3)} for the dropout, less than this regulator needs even with no load (${fV(vdoAt(p, 0), 3)}).`,
          [
            HEADROOM,
            HEADROOM_EQ,
            `The dropout is smallest at zero load (${fV(vdoAt(p, 0), 3)} in this model), and the input leaves only ${fV(x, 3)} for it, so no load current keeps the margin.`,
            `To fix it, raise the input above ${fV(s.vout + s.margin + vdoAt(p, 0), 3)} at its lowest, lower the output voltage, or lower the margin target.`,
          ],
          s,
        );
      if (i > 100) return unlimited();
      s.iout = i;
      break;
    }
    case 'vout': {
      const vMin = sourceOf(s).vMin;
      const v = vMin - vdoAt(p, s.iout) - s.margin;
      if (!(v >= 0.01))
        return fail(`The lowest input (${fV(vMin, 3)}) is used up by the dropout (${fV(vdoAt(p, s.iout), 3)}) and the headroom margin (${fV(s.margin, 3)}), leaving no output.`, [
          HEADROOM,
          { eq: `V_out,max = V_in,min − V_DO − ΔV = ${fV(vMin, 3)} − ${fV(vdoAt(p, s.iout), 3)} − ${fV(s.margin, 3)} = ${fV(v, 3)}` },
          'A regulator cannot raise the voltage, so there is no output it could hold. To fix it, raise the input, reduce the load current (less dropout) or lower the margin target. To get more voltage out than in you need a boost converter.',
        ], s);
      if (v > 1000)
        return fail(`The highest output would be ${fV(v, 3)}, more than this page accepts (1 kV).`, [HEADROOM, HEADROOM_EQ, 'Check the input voltage for a wrong prefix, or raise the margin target.'], s);
      s.vout = v;
      break;
    }
    case 'vin': {
      const v = (need() + s.ripple / 2) / (1 - s.vinTol / 100);
      if (!(v >= 0))
        return fail(`The headroom margin target (${fV(s.margin, 3)}) is so negative that any supply would do.`, [
          HEADROOM,
          HEADROOM_EQ,
          `A negative margin means the regulator is allowed to be in dropout, and this one (${fV(s.margin, 3)}) is more than the output voltage plus the dropout, so even 0 V of input would meet it.`,
          'Enter the margin you want to keep: 0 V means exactly at dropout; 0.2–0.5 V is a sensible design margin.',
        ], s);
      if (v > 1000)
        return fail(`The supply would have to be ${fV(v, 3)} on average, more than this page accepts (1 kV).`, [
          HEADROOM,
          { eq: `V_in = (V_out + V_DO + ΔV + V_pp / 2) / (1 − tol) = ${fV(v, 3)}` },
          'Check the output voltage, the dropout and the margin for a wrong prefix; a supply tolerance near 100 % also makes the required supply grow without limit.',
        ], s);
      s.vin = v;
      break;
    }
    case 'vEnd': {
      const v = need() / s.cells;
      if (!(v >= 0))
        return fail(`The headroom margin target (${fV(s.margin, 3)}) is so negative that any cell voltage would do.`, [
          HEADROOM,
          HEADROOM_EQ,
          `A negative margin means the regulator is allowed to be in dropout, and this one (${fV(s.margin, 3)}) is more than the output voltage plus the dropout, so even flat cells would meet it.`,
          'Enter the margin you want to keep: 0 V means exactly at dropout; 0.2–0.5 V is a sensible design margin.',
        ], s);
      if (v > 10)
        return fail(`${s.cells === 1 ? 'The cell' : `Each of the ${s.cells} cells`} would have to stay above ${fV(v, 3)}, more than any battery cell gives.`, [
          HEADROOM,
          { eq: `V_end = (V_out + V_DO + ΔV) / n = ${fV(need(), 3)} / ${s.cells} = ${fV(v, 3)}` },
          `Cells give 1–4.2 V each. To fix it, use more cells in series (at least ${Math.ceil(need() / 3)} Li-ion cells at a 3 V cut-off), or lower the output voltage.`,
        ], s);
      s.vEnd = v;
      break;
    }
    default:
      throw new InputError(`Unknown solve-for choice "${String(s.solveFor)}".`, ['Click ◎ beside the headroom margin, the load current, the output voltage, the supply or the end-of-discharge voltage to choose what to solve for.']);
  }

  const src = sourceOf(s);
  const vdoI = vdoAt(p, s.iout);
  const vReq = s.vout + vdoI;
  const m0 = margin(src.vMin, s.vout, vdoI);
  // a solved design sits exactly on its target: clear the rounding residue so 0 V margin is not "dropout"
  const m = Math.abs(m0) < 1e-9 * Math.max(1, vReq) ? 0 : m0;
  if (s.solveFor === 'margin') s.margin = m;
  const dropout = m < 0;
  const solved = s.solveFor;
  const op = (vin: number) => ldoPower({ vin, vout: s.vout, iout: s.iout, ignd: s.ignd, thetaJA: 1, ta: 0 });
  const pMax = op(Math.max(src.vMax, vReq));
  const pNom = op(Math.max(src.vNom, vReq));
  const report: CalcReport = { ...emptyReport(ID), solveFor: solved };
  const { warnings, notes } = report;
  const item = (key: string, label: string, value: number | string | null, unit: string, display: string, extra: Partial<ResultItem> = {}): ResultItem => ({ key, label, value, unit, display, ...extra });

  // ── headline
  const sv = s[solved];
  const svDisp = solved === 'iout' ? fI(sv) : fV(sv);
  const svNote: Record<DropSolve, string> = {
    margin: dropout ? 'in dropout at the lowest input' : `above V_out + V_DO at the lowest input`,
    iout: `keeps ${fV(s.margin, 3)} margin`,
    vout: `with ${fV(s.margin, 3)} margin at ${fI(s.iout)}`,
    vin: `±${+s.vinTol.toPrecision(3)} %${s.ripple > 0 ? `, ${fV(s.ripple, 3)} ripple` : ''}, ${fV(s.margin, 3)} margin`,
    vEnd: `${s.cells} cell${s.cells > 1 ? 's' : ''}, ${fV(s.margin, 3)} margin`,
  };
  const primary: ResultItem[] = [
    item(solved, LABEL[solved], sv, solved === 'iout' ? 'A' : 'V', svDisp, { symbol: SYM[solved], solved: true, primary: true, tone: solved === 'margin' ? (dropout ? 'fail' : 'pass') : '', note: svNote[solved] }),
    item('vinReq', 'Minimum input', vReq, 'V', fV(vReq), { symbol: 'V_in,req', primary: true, note: `V_out + V_DO(${fI(s.iout)}) = ${fV(s.vout, 3)} + ${fV(vdoI, 3)}` }),
    item('vinLow', 'Lowest input', src.vMin, 'V', fV(src.vMin), { symbol: 'V_in,min', primary: true, tone: dropout ? 'fail' : '', note: s.source === 'dc' ? (s.ripple > 0 ? 'low line, ripple valley' : 'low line') : `${s.cells} × ${fV(s.vEnd, 3)} end of discharge` }),
  ];
  if (solved !== 'margin') primary.push(item('marginCheck', 'Headroom margin', m, 'V', fV(m), { symbol: 'ΔV', primary: true, tone: dropout ? 'fail' : '' }));
  primary.push(item('pdMax', 'Worst dissipation', pMax.pd, 'W', fP(pMax.pd), { symbol: 'P_D,max', primary: true, note: `at V_in ${fV(Math.max(src.vMax, vReq), 3)}` }));

  const rest: ResultItem[] = [
    item('vdoI', 'Dropout at this load', vdoI, 'V', fV(vdoI), { symbol: 'V_DO', group: 'Dropout' }),
    ...(s.model === 'rdson' ? [item('ron', 'Pass-device resistance', p.ron, 'Ω', si(p.ron, 'Ω', 4), { symbol: 'R_DS(on)', group: 'Dropout', note: 'V_DO,1 / I₁' })] : []),
    ...(s.model === 'points' ? [item('slope', 'Dropout slope', (s.vdo2 - s.vdo1) / (s.i2 - s.i1), 'Ω', si((s.vdo2 - s.vdo1) / (s.i2 - s.i1), 'Ω', 4), { symbol: 'dV_DO/dI', group: 'Dropout' }), item('vdo0', 'Zero-load intercept', s.vdo1 - (s.i1 * (s.vdo2 - s.vdo1)) / (s.i2 - s.i1), 'V', fV(s.vdo1 - (s.i1 * (s.vdo2 - s.vdo1)) / (s.i2 - s.i1)), { group: 'Dropout' })] : []),
    item('vinNom', 'Typical input', src.vNom, 'V', fV(src.vNom), { group: 'Input', symbol: 'V_in,nom' }),
    item('vinMax', 'Highest input', src.vMax, 'V', fV(src.vMax), { group: 'Input', symbol: 'V_in,max', note: s.source === 'dc' ? 'high line, ripple peak' : 'fully charged' }),
    item('iin', 'Input current', pNom.iin, 'A', fI(pNom.iin), { symbol: 'I_in', group: 'Power', note: 'I_out + I_GND' }),
    item('pout', 'Output power', pNom.pout, 'W', fP(pNom.pout), { symbol: 'P_out', group: 'Power' }),
    item('pdNom', 'Dissipation (typical)', pNom.pd, 'W', fP(pNom.pd), { symbol: 'P_D', group: 'Power', note: `at ${fV(Math.max(src.vNom, vReq), 3)}` }),
    item('effNom', 'Efficiency (typical)', pNom.eff, '', pct(pNom.eff), { symbol: 'η', group: 'Power' }),
    item('effMax', 'Efficiency at high input', pMax.eff, '', pct(pMax.eff), { symbol: 'η_min', group: 'Power' }),
  ];
  if (s.source === 'battery') {
    const vCell = vReq / s.cells;
    rest.push(item('vCellDrop', 'Cell voltage at dropout', vCell, 'V', fV(vCell), { symbol: 'V_cell', group: 'Battery', tone: vCell > s.vEnd ? 'warn' : '', note: vCell > s.vNom ? 'above the nominal plateau' : vCell > s.vEnd ? 'before the end of discharge' : 'below the end of discharge' }));
  }
  report.results = [...primary, ...rest];

  // ── verdict, warnings, notes
  const neverOk = s.source === 'battery' && vReq > s.cells * s.vFull * (1 + 1e-12);
  report.status = neverOk ? { text: 'BATTERY TOO LOW', tone: 'fail' } : dropout ? { text: 'DROPOUT', tone: 'fail' } : { text: 'REGULATES', tone: 'pass' };
  if (neverOk) warnings.push(`Even fully charged, ${s.cells} cell${s.cells > 1 ? 's' : ''} give only ${fV(s.cells * s.vFull, 3)}, below the ${fV(vReq, 3)} the regulator needs: this battery can never supply it. Add cells or lower V_out.`);
  if (dropout) {
    const vo = Math.max(src.vMin - vdoI, 0);
    warnings.push(`At the lowest input (${fV(src.vMin, 3)}) the regulator is ${fV(-m, 3)} short of headroom: the output falls to about ${fV(vo, 3)} and input ripple passes through. Raise the input, use a lower-dropout regulator, or reduce the load.`);
  } else if (m < 0.1 * vReq && s.solveFor === 'margin') notes.push(`The margin is under 10 % of the required input: near dropout, ripple rejection (PSRR) and transient response degrade well before the output drops.`);
  if (s.source === 'battery') {
    const vCell = vReq / s.cells;
    if (vCell > s.vNom) warnings.push(`The regulator drops out at ${fV(vCell, 3)} per cell, above the nominal ${fV(s.vNom, 3)}: most of the battery capacity is unusable. Add a cell, choose a lower V_out, or use a buck-boost converter.`);
  }
  if (samePoint) warnings.push('The two dropout points have the same current, so they define no slope: the dropout is taken as proportional to the load through point 1. Enter a second point at another current.');
  if (s.model === 'points') {
    const lo = Math.min(s.i1, s.i2);
    const hi = Math.max(s.i1, s.i2);
    if (s.iout > hi * 1.2 || s.iout < lo * 0.5) notes.push(`I_out ${fI(s.iout)} is outside the two data-sheet points (${fI(lo)} … ${fI(hi)}): the straight line is extrapolated. Read a point near this load from the dropout curve.`);
    if (s.vdo2 < s.vdo1 === s.i2 > s.i1 && s.vdo1 !== s.vdo2) warnings.push('The dropout falls as the current rises between the two points: check the data-sheet values (dropout normally grows with load).');
  }
  if (pMax.pd > 1) warnings.push(`Up to ${fP(pMax.pd)} is dissipated at the highest input: check the junction temperature on the LDO thermal page.`);
  if (pNom.eff < 0.5 && !dropout) notes.push(`Efficiency is ${pct(pNom.eff)}: a linear regulator burns (V_in − V_out)·I_out. A buck converter (or a lower input) saves power if heat or battery life matters.`);
  notes.push('Dropout rises with temperature and current; use the data-sheet maximum at your hottest junction temperature. The model ignores the input’s own source resistance (cables, battery internal resistance): subtract its drop from the input first.');

  report.summary = `${fV(s.vout, 3)} at ${fI(s.iout)} needs ≥ ${fV(vReq, 4)} · lowest input ${fV(src.vMin, 4)} · margin ${fV(m, 3)}`;
  report.details = { src, vdoI, vReq, margin: m, pMax, pNom, ron: p.ron };
  report.graphs = graphs(s, p, src, vdoI);
  return report;
}

function graphs(s: DropState, p: DropParams, src: Source, vdoI: number): GraphSpec[] {
  // 1 — required input vs load current, against the lowest available input
  const iTop = Math.max(s.iout * 1.6, s.model === 'fixed' ? 0 : Math.max(s.i1, s.model === 'points' ? s.i2 : 0) * 1.2, 1e-3);
  const is = Array.from({ length: 121 }, (_, k) => (iTop * k) / 120);
  const req = (i: number) => s.vout + vdoAt(p, i);
  const g1: GraphSpec = {
    id: 'vin-vs-load',
    title: 'Required input vs load',
    x: { label: 'Load current I_out', unit: 'A' },
    y: [{ id: 'v', label: 'Input voltage', unit: 'V', includeZero: false }],
    series: [
      { label: 'V_out + V_DO(I)', x: is, y: is.map(req), axis: 'v', width: 2.2 },
      { label: 'V_out', x: [0, iTop], y: [s.vout, s.vout], axis: 'v', color: '#9a8f7a', width: 1.2, dash: [3, 3], noReadout: true },
    ],
    hlines: [
      { value: src.vMin, label: `lowest input ${si(src.vMin, 'V', 3)}`, axis: 'v', color: '#8b1e1e', dash: [4, 4], width: 1.2 },
      ...(src.vNom > src.vMin * 1.0001 ? [{ value: src.vNom, label: `typical ${si(src.vNom, 'V', 3)}`, axis: 'v', color: '#9a8f7a', dash: [2, 3] }] : []),
    ],
    vlines: [{ value: s.iout, label: `I_out ${si(s.iout, 'A', 3)}`, color: '#1f4e5f' }],
    markers: [{ x: s.iout, y: s.vout + vdoI, axis: 'v', label: si(s.vout + vdoI, 'V', 3) }],
  };
  // 2 — dissipation and efficiency across the input range
  const v0 = s.vout + vdoI;
  const v1 = Math.max(src.vMax * 1.15, v0 * 1.3);
  const vs = Array.from({ length: 121 }, (_, k) => v0 + ((v1 - v0) * k) / 120);
  const pw = (v: number) => ldoPower({ vin: v, vout: s.vout, iout: s.iout, ignd: s.ignd, thetaJA: 1, ta: 0 });
  const g2: GraphSpec = {
    id: 'power-vs-vin',
    title: 'Dissipation & efficiency',
    subtitle: `from dropout (${si(v0, 'V', 3)}) upward at I_out ${si(s.iout, 'A', 3)}`,
    x: { label: 'Input voltage V_in', unit: 'V' },
    y: [
      { id: 'p', label: 'Dissipation', unit: 'W', includeZero: true },
      { id: 'e', label: 'Efficiency', unit: '%', side: 'right', min: 0, max: 100 },
    ],
    series: [
      { label: 'P_D', x: vs, y: vs.map((v) => pw(v).pd), axis: 'p', width: 2.2 },
      { label: 'η', x: vs, y: vs.map((v) => pw(v).eff * 100), axis: 'e', color: '#c47b17', width: 1.8 },
    ],
    vlines: [
      { value: Math.max(src.vMin, v0), label: src.vMin >= v0 ? 'lowest' : 'dropout', color: src.vMin >= v0 ? '#9a8f7a' : '#8b1e1e', dash: [3, 3] },
      { value: Math.max(src.vMax, v0), label: 'highest', color: '#9a8f7a', dash: [3, 3] },
    ],
  };
  return [g1, g2];
}

export const def: CalcDef<DropState> = {
  id: ID,
  version: '0.1.1',
  method:
    'Headroom check V_in,min ≥ V_out + V_DO(I_out) (TI SLVA079 dropout definition) with a fixed, R_DS(on)-proportional or two-point linear dropout model; lowest input from supply tolerance and ripple valley or battery end-of-discharge (Linden’s Handbook of Batteries); exact linear inverses for the maximum load, maximum output, minimum supply and cut-off cell voltage; dissipation and efficiency from the LDO thermal model (TI SLVA118A).',
  fields,
  defaults,
  solve: {
    default: 'margin',
    analysis: 'margin',
    options: [
      { key: 'margin', label: 'Headroom margin (analysis)' },
      { key: 'iout', label: 'Maximum load current' },
      { key: 'vout', label: 'Maximum output voltage' },
      { key: 'vin', label: 'Minimum supply voltage (DC supply)' },
      { key: 'vEnd', label: 'Lowest cell voltage (battery)' },
    ],
  },
  compute,
  sync: (s) => {
    const c = CELLS[s.chem];
    // a solved V_end is a result, not an edit of the preset
    const endEdited = c != null && s.solveFor !== 'vEnd' && Math.abs(c[2] - s.vEnd) > 1e-9;
    if (c && (Math.abs(c[0] - s.vFull) > 1e-9 || Math.abs(c[1] - s.vNom) > 1e-9 || endEdited)) s.chem = 'Custom';
  },
  examples: [
    { id: 'default', label: '3.3 V, 0.5 A PMOS LDO from USB 5 V ±5 %', state: defaults() },
    { id: 'liion-3v3', label: '3.3 V LDO on one Li-ion cell: where does it drop out?', state: { ...defaults(), solveFor: 'vEnd', source: 'battery', vout: 3.3, iout: 0.2, model: 'rdson', vdo1: 0.25, i1: 0.3, margin: 0 } },
    { id: 'ripple-valley', label: '5 V, 1 A bipolar LDO after a rectifier: ripple valley', state: { ...defaults(), solveFor: 'margin', vout: 5, iout: 1, model: 'points', vdo1: 0.25, i1: 0.1, vdo2: 0.6, i2: 1, ignd: 10e-3, source: 'dc', vin: 7, vinTol: 10, ripple: 1.2 } },
    { id: '7805-min-vin', label: '7805 at 1 A: minimum supply for 0.5 V margin', state: { ...defaults(), solveFor: 'vin', vout: 5, iout: 1, model: 'fixed', vdo: 2, ignd: 5e-3, source: 'dc', vinTol: 10, ripple: 1, margin: 0.5 } },
    { id: 'max-load', label: '1.8 V from 2.5 V ±5 %: maximum load for the PMOS LDO', state: { ...defaults(), solveFor: 'iout', vout: 1.8, model: 'rdson', vdo1: 0.35, i1: 1, vdo2: 0.07, i2: 0.2, ignd: 0.5e-3, source: 'dc', vin: 2.5, vinTol: 5, ripple: 0, margin: 0.05 } },
    { id: 'alkaline-3', label: '3.3 V from 3 × AA alkaline: drops out at 1.14 V per cell', state: { ...defaults(), solveFor: 'margin', vout: 3.3, iout: 0.1, model: 'rdson', vdo1: 0.2, i1: 0.15, source: 'battery', chem: 'Alkaline (1.6 / 1.5 / 0.9 V)', cells: 3, vFull: 1.6, vNom: 1.5, vEnd: 0.9 } },
  ],
};
