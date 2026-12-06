/** Trace width, current & resistance — calculator definition (inputs, solve-for, report). DOM-free. */

import { brent } from '@/core/calc/solve';
import { type CalcDef, type CalcReport, type ErrorDetailItem, type GraphSpec, type ResultItem, InputError, errorReport, failReport } from '@/core/calc/types';
import type { FieldSpec } from '@/core/form/form';
import { si } from '@/core/units';
import { U_FREQ, U_LEN, U_LEN_PCB, U_ROUGH, U_THICK } from '@/core/unitsets';
import { ALPHA20_CU, RHO20_CU, type ReturnPath, rhoAt, rhoZeroTemp } from '@/calculators/skin-effect/model';
import { EXP_A, K_IPC, type Layer, MIL, MIL2, OZ, type TraceIn, type TraceOut, analyse, ipcCurrent, ipcRise, otherLayerWidth } from './model';

export const ID = 'pcb/trace-width-resistance';

export type Solve = 'dT' | 'w' | 'i' | 'wR' | 'wV' | 'lenR' | 'lenV';
export type Stack = 'outer-plane' | 'outer-free' | 'inner-plane' | 'inner-both' | 'inner-free';

/** The layer choice sets both the IPC-2221 chart (outer = external, inner = internal) and where the return current flows. */
export const STACKS: Record<Stack, { label: string; layer: Layer; ret: ReturnPath }> = {
  'outer-plane': { label: 'Outer, plane below', layer: 'external', ret: 'one' },
  'outer-free': { label: 'Outer, no plane', layer: 'external', ret: 'none' },
  'inner-plane': { label: 'Inner, plane on one side', layer: 'internal', ret: 'one' },
  'inner-both': { label: 'Inner, planes both sides', layer: 'internal', ret: 'both' },
  'inner-free': { label: 'Inner, no plane', layer: 'internal', ret: 'none' },
};

/** Copper weights (oz/ft²) at the project's 34.79 µm per ounce. */
export const COPPER: Record<string, number | null> = { '0.5': 0.5 * OZ, '1': OZ, '2': 2 * OZ, '3': 3 * OZ, custom: null };
const COPPER_LABEL: Record<string, string> = { '0.5': '½ oz (17 µm)', '1': '1 oz (35 µm)', '2': '2 oz (70 µm)', '3': '3 oz (105 µm)', custom: 'Custom' };

export const U_RES: Record<string, number> = { 'mΩ': 1e-3, 'Ω': 1, 'µΩ': 1e-6, 'kΩ': 1e3, 'MΩ': 1e6 };
export const U_VOLT: Record<string, number> = { mV: 1e-3, V: 1, 'µV': 1e-6, kV: 1e3 };
/** Resistivity: two common units, no family conversion (Ω·m reads badly at 1e-8). */
export const U_RHO: Record<string, number> = { 'µΩ·cm': 1e-8, 'nΩ·m': 1e-9 };

export interface TwrState {
  solveFor: Solve;
  stack: Stack;
  w: number;
  wUnit: string;
  copper: string;
  t: number;
  tUnit: string;
  len: number;
  lenUnit: string;
  i: number;
  ta: number;
  dT: number;
  /** 'rise': copper at T_A + ΔT (calculated); 'fixed': copper temperature entered */
  tcMode: 'rise' | 'fixed';
  tc: number;
  r: number;
  rUnit: string;
  v: number;
  vUnit: string;
  f: number;
  fUnit: string;
  rough: number;
  roughUnit: string;
  rho20: number;
  rho20Unit: string;
  alpha: number;
}

/** Outer layer, 1 oz, 3 A, 10 °C rise over 25 °C, 50 mm: the IPC width is 54.15 mil (1.375 mm). */
export const defaults = (): TwrState => ({
  solveFor: 'w',
  stack: 'outer-plane',
  w: 1.375e-3,
  wUnit: 'mm',
  copper: '1',
  t: OZ,
  tUnit: 'oz',
  len: 50e-3,
  lenUnit: 'mm',
  i: 3,
  ta: 25,
  dT: 10,
  tcMode: 'rise',
  tc: 35,
  r: 0.02,
  rUnit: 'mΩ',
  v: 0.05,
  vUnit: 'mV',
  f: 0,
  fUnit: 'MHz',
  rough: 0,
  roughUnit: 'µm',
  rho20: RHO20_CU,
  rho20Unit: 'µΩ·cm',
  alpha: ALPHA20_CU,
});

const W_MIN = 1e-6;
const W_MAX = 1;
const I_MIN = 1e-6;
const I_MAX = 1e5;
const L_MIN = 1e-6;
const L_MAX = 100;
const DT_MAX = 500;
/** Field range of ΔT: an entered copper temperature lets the IPC estimate exceed 500 °C (shown, not used). */
const DT_FIELD_MAX = 1e9;

const widthSolve = (s: string) => s === 'w' || s === 'wR' || s === 'wV';
const lenSolve = (s: string) => s === 'lenR' || s === 'lenV';
/** ΔT is a target only when it sets the width or the current; otherwise it is calculated. */
const dtTarget = (s: string) => s === 'w' || s === 'i';
const rTarget = (s: string) => s === 'wR' || s === 'lenR';
const vTarget = (s: string) => s === 'wV' || s === 'lenV';

const fields: FieldSpec[] = [
  {
    kind: 'section',
    title: 'Trace',
    fields: [
      {
        kind: 'select',
        key: 'stack',
        label: 'Layer',
        options: (Object.keys(STACKS) as Stack[]).map((k) => ({ value: k, label: STACKS[k].label })),
        help: 'Outer or inner layer sets the IPC-2221 heating chart (an inner trace carries about half the current for the same rise). The plane sets where the return current flows, which matters only for the AC resistance: one skin layer on the face toward a plane, both faces between two planes, the whole perimeter with no plane nearby.',
      },
      {
        kind: 'number', key: 'w', symbol: 'W', label: 'Trace width', units: U_LEN_PCB, unitKey: 'wUnit', solvable: true, min: W_MIN, max: W_MAX,
        solvedWhen: (_s, r) => widthSolve(r.solveFor),
        onSolve: (_s, r) => (r.solveFor = r.solveFor === 'lenR' ? 'wR' : r.solveFor === 'lenV' ? 'wV' : 'w'),
        help: 'Finished copper width. Solved from the temperature rise, or from the resistance or voltage-drop limit when that one is the target.',
        limitNote: 'Traces narrower than 1 µm do not exist on circuit boards (about 75 µm is a fine-line limit), and a 1 m wide conductor is a plane, not a trace.',
      },
      {
        kind: 'select',
        key: 'copper',
        label: 'Copper weight',
        options: Object.keys(COPPER).map((k) => ({ value: k, label: COPPER_LABEL[k] })),
        apply: (v, s) => {
          const t = COPPER[v];
          if (t != null) s.t = t;
        },
        help: 'Copper weight in ounces per square foot; 1 oz = 34.79 µm (1.37 mil). Plating on outer layers often adds 20–35 µm: enter the finished thickness.',
      },
      { kind: 'number', key: 't', symbol: 'T', label: 'Copper thickness', units: U_THICK, unitKey: 'tUnit', min: 1e-6, max: 1e-3, help: 'Finished copper thickness. Picks the copper weight when it matches one.', limitNote: 'Board copper runs from about 5 µm (thin foil) to a few hundred µm (heavy copper); 1 mm is a busbar.' },
      {
        kind: 'number', key: 'len', symbol: 'ℓ', label: 'Trace length', units: U_LEN, unitKey: 'lenUnit', solvable: true, min: 0, max: L_MAX,
        solvedWhen: (_s, r) => lenSolve(r.solveFor),
        onSolve: (_s, r) => (r.solveFor = r.solveFor === 'wR' ? 'lenR' : 'lenV'),
        help: 'Length of the trace end to end. It sets the resistance and drop, not the heating (the IPC charts are per unit length). Solved from the resistance or drop limit.',
        limitNote: 'A length cannot be negative, and 100 m is far beyond any circuit board; 0 gives no resistance or drop.',
      },
    ],
  },
  {
    kind: 'section',
    title: 'Current & temperature',
    fields: [
      { kind: 'number', key: 'i', symbol: 'I', label: 'Current (rms)', unit: 'A', solvable: true, min: I_MIN, max: I_MAX, help: 'Continuous rms current. Solved as the largest current for the temperature rise.', limitNote: 'Below 1 µA nothing heats; 100 kA is far beyond any trace (a 1 m wide, 1 mm thick plane carries about 23 kA at a 500 °C rise).' },
      { kind: 'number', key: 'ta', symbol: 'T_A', label: 'Ambient temperature', suffix: '°C', min: -100, max: 300, help: 'Temperature of the board and air around the trace. The copper sits at T_A + ΔT.', limitNote: 'Below −100 °C or above 300 °C no circuit board survives.' },
      {
        kind: 'number', key: 'dT', symbol: 'ΔT', label: 'Temperature rise', suffix: '°C', solvable: true, min: 0, max: DT_FIELD_MAX,
        solvedWhen: (_s, r) => !dtTarget(r.solveFor),
        onSolve: (_s, r) => (r.solveFor = 'dT'),
        onUnsolve: (_s, r) => {
          if (!(r.dT >= 0.01 && r.dT <= DT_MAX)) r.dT = 10; // a calculated rise that cannot be a limit: start from 10 °C
          r.solveFor = 'w';
        },
        help: 'Rise of the copper above ambient (IPC-2221). The design limit when solving the width or the current; calculated otherwise. 10 °C is a common conservative choice, 20–30 °C usual for power.',
        limitNote: 'A rise of 0 needs zero current. As a design limit it must stay at or below 500 °C (FR-4 decomposes near 300 °C); larger values only appear as the IPC estimate when the copper temperature is entered.',
      },
      {
        kind: 'number', key: 'tc', symbol: 'T_c', label: 'Copper temperature', suffix: '°C', solvable: true, min: -100, max: 800,
        solvedWhen: (_s, r) => r.tcMode !== 'fixed',
        onSolve: (_s, r) => (r.tcMode = 'rise'),
        onUnsolve: (_s, r) => (r.tcMode = 'fixed'),
        help: 'Temperature at which the resistance is taken. Calculated as T_A + ΔT; click ◎ to enter it yourself (a worst case, or a measured value). The heating is then still estimated, but no longer sets the resistance.',
        limitNote: 'The linear resistivity law is only checked from about −50 °C to +300 °C; −100 °C to 800 °C covers every state this page can calculate.',
      },
    ],
  },
  {
    kind: 'section',
    title: 'Resistance & drop',
    fields: [
      {
        kind: 'number', key: 'r', symbol: 'R', label: 'Resistance', units: U_RES, unitKey: 'rUnit', solvable: true, min: 0, max: 1e12,
        solvedWhen: (_s, r) => !rTarget(r.solveFor),
        onSolve: (_s, r) => (r.solveFor = 'dT'),
        onUnsolve: (_s, r) => {
          // a written-back R of 0 (zero length) cannot be a limit: start from 10 mΩ, and with no length solve the length
          if (!(r.r > 0)) r.r = 0.01;
          r.solveFor = r.solveFor === 'lenV' || !(r.len > 0) ? 'lenR' : 'wR';
        },
        help: 'Resistance of the trace at the copper temperature (AC resistance when a frequency is set). Calculated; as a target it is a maximum, and the page finds the narrowest width (or with ◎ on ℓ, the longest length) that meets it.',
        limitNote: 'A resistance cannot be negative; 1 TΩ is far above any copper trace.',
      },
      {
        kind: 'number', key: 'v', symbol: 'ΔV', label: 'Voltage drop', units: U_VOLT, unitKey: 'vUnit', solvable: true, min: 0, max: 1e12,
        solvedWhen: (_s, r) => !vTarget(r.solveFor),
        onSolve: (_s, r) => (r.solveFor = 'dT'),
        onUnsolve: (_s, r) => {
          if (!(r.v > 0)) r.v = 0.05;
          r.solveFor = r.solveFor === 'lenR' || !(r.len > 0) ? 'lenV' : 'wV';
        },
        help: 'Resistive drop I·R along the trace (rms at AC; the inductive part of an AC drop is not included). As a target it is a maximum, and the page finds the narrowest width or the longest length that meets it.',
        limitNote: 'A drop cannot be negative; 1 TV is far above anything a trace can carry.',
      },
    ],
  },
  {
    kind: 'section',
    title: 'AC & material',
    collapsed: true,
    fields: [
      { kind: 'number', key: 'f', symbol: 'f', label: 'Frequency', units: U_FREQ, unitKey: 'fUnit', min: 0, max: 1e11, zeroHint: 'DC', help: 'Frequency of a sinusoidal current, for the skin effect. Leave empty (0) for DC. For a switching waveform use its fundamental; harmonics add more loss.', limitNote: 'A frequency cannot be negative; above 100 GHz the classical skin-effect model is no longer reliable.' },
      { kind: 'number', key: 'rough', symbol: 'Δ_rms', label: 'Copper roughness', units: U_ROUGH, unitKey: 'roughUnit', min: 0, max: 20e-6, zeroHint: 'smooth', help: 'Rms roughness of the copper surface that carries the current (the treated side of the foil faces the laminate). About 0.3–0.5 µm for very-low-profile foil, 1–2 µm for standard foil. Only used at AC.', limitNote: 'Foil roughness is a few micrometres at most; 20 µm would be rougher than the foil is thick for ½ oz copper.' },
      { kind: 'number', key: 'rho20', symbol: 'ρ₂₀', label: 'Resistivity at 20 °C', units: U_RHO, unitKey: 'rho20Unit', unitFamily: 'none', min: 1e-9, max: 1e-5, help: 'Annealed copper (IEC 60028): 1.7241 µΩ·cm. Electrodeposited board copper is often 2–10 % higher.', limitNote: 'No metal conducts better than about 1.6 µΩ·cm (silver); 1000 µΩ·cm would be a resistive film, not copper.' },
      { kind: 'number', key: 'alpha', symbol: 'α₂₀', label: 'Tempco at 20 °C', suffix: '/°C', min: 0, max: 0.01, help: 'Temperature coefficient of resistance referred to 20 °C. Annealed copper: 0.00393 /°C (IEC 60028).', limitNote: 'Pure metals lie between about 0.003 and 0.007 /°C; a negative value would mean a semiconductor, not copper.' },
    ],
  },
];

// ── formatting
const fLen = (m: number) => si(m, 'm', 4);
const mil = (m: number) => `${num(m / MIL, 4)} mil`;
/** A number without e-notation (it is easily misread next to a unit). */
function num(x: number, d = 4): string {
  if (x === 0 || !Number.isFinite(x)) return String(x);
  const a = Math.abs(x);
  if (a >= 1e4 || a < 1e-3) {
    const e = Math.floor(Math.log10(a));
    const s = x.toFixed(Math.max(0, d - 1 - e));
    return s.includes('.') ? s.replace(/0+$/, '').replace(/\.$/, '') : s;
  }
  return String(+x.toPrecision(d));
}
const degC = (x: number) => `${num(x, 4).replace('-', '−')} °C`;
const fA = (x: number) => si(x, 'A', 4);

const NAME: Record<string, string> = {
  w: 'Trace width', t: 'Copper thickness', len: 'Trace length', i: 'Current', ta: 'Ambient temperature', dT: 'Temperature rise', tc: 'Copper temperature',
  r: 'Resistance', v: 'Voltage drop', f: 'Frequency', rough: 'Copper roughness', rho20: 'Resistivity at 20 °C', alpha: 'Tempco at 20 °C',
};
const IPC_IS = 'IPC-2221 relates the current a trace carries to its temperature rise and cross-section with an empirical fit to the 1956 NBS measurements:';
const IPC_EQ = { eq: 'I = k × ΔT^0.44 × A^0.725   (A in mil², k = 0.048 outer, 0.024 inner)' };
const R_EQ = { eq: 'R = ρ(T_c) × ℓ / (W × T)' };

function stop(s: TwrState, msg: string, detail: ErrorDetailItem[]): CalcReport {
  return failReport(ID, msg, detail, { solveFor: s.solveFor });
}

export function compute(st: TwrState): CalcReport {
  try {
    return run(st);
  } catch (err) {
    return { ...errorReport(ID, err), solveFor: st.solveFor };
  }
}

function run(st: TwrState): CalcReport {
  for (const k of ['w', 't', 'len', 'i', 'ta', 'dT', 'tc', 'r', 'v', 'f', 'rough', 'rho20', 'alpha'] as const)
    if (typeof st[k] !== 'number' || !Number.isFinite(st[k])) throw new InputError(`${NAME[k]} is not a number.`, [`${NAME[k]} needs a finite number, such as 1.5m, 3 or 10.`]);
  const solve = st.solveFor;
  if (!['dT', 'w', 'i', 'wR', 'wV', 'lenR', 'lenV'].includes(solve)) throw new InputError(`Unknown solve-for choice “${String(solve)}”.`, ['Click ◎ beside the width, current, length or temperature rise to choose what to solve for.']);
  const stack = STACKS[st.stack];
  if (!stack) throw new InputError(`Unknown layer choice “${String(st.stack)}”.`, ['Pick the layer from the list: outer or inner, with or without a plane next to the trace.']);
  if (st.tcMode !== 'rise' && st.tcMode !== 'fixed') throw new InputError(`Unknown copper-temperature mode “${String(st.tcMode)}”.`, ['The copper temperature is either calculated as ambient plus rise (“rise”) or entered (“fixed”).']);
  if (!(st.t > 0)) throw new InputError('Copper thickness must be more than 0.', ['The current flows through the copper cross-section, width times thickness. Enter the finished copper thickness, such as 35 µm (1 oz).']);
  if (!(st.rho20 > 0)) throw new InputError('Resistivity at 20 °C must be more than 0.', ['Every metal has some resistance: annealed copper is 1.7241 µΩ·cm. Enter the resistivity of the trace metal.']);
  for (const k of ['alpha', 'len', 'f', 'rough'] as const) if (st[k] < 0) throw new InputError(`${NAME[k]} cannot be negative.`, [k === 'alpha' ? 'Metals get more resistive as they warm: copper’s coefficient is 0.00393 /°C. Enter 0 to ignore the temperature.' : k === 'len' ? 'Enter the trace length end to end, or 0 to skip the resistance and drop.' : k === 'f' ? 'Enter 0 (empty) for DC, or the frequency of the current.' : 'Enter the rms roughness of the copper, or 0 for smooth copper.']);
  if (solve !== 'i' && !(st.i > 0)) throw new InputError('Current must be more than 0.', ['The temperature rise, the drop and the loss all follow from the current. Enter the continuous (rms) current the trace carries.']);
  if (!widthSolve(solve) && !(st.w > 0)) throw new InputError('Trace width must be more than 0.', ['The current flows through the copper cross-section, width times thickness. Enter the trace width, or click ◎ beside it to solve for it.']);
  if (dtTarget(solve) && st.dT > DT_MAX)
    throw new InputError(`The temperature rise limit (${degC(st.dT)}) is above 500 °C.`, [IPC_IS, IPC_EQ, 'The IPC charts end at 100 °C, and FR-4 decomposes near 300 °C, so a design rise above 500 °C has no meaning. Enter the rise you allow, such as 10–30 °C.']);
  if (dtTarget(solve) && !(st.dT > 0)) throw new InputError('The temperature rise must be more than 0 when it sets the design.', [IPC_IS, IPC_EQ, 'Any current warms the trace a little, so a rise of 0 would need an infinitely wide trace (or zero current). Enter the rise you allow, such as 10 °C.']);
  if (rTarget(solve) && !(st.r > 0)) throw new InputError('The resistance limit must be more than 0.', ['Every copper trace has some resistance:', R_EQ, 'A limit of 0 would need an infinitely wide or zero-length trace. Enter the largest resistance you allow, such as 10 mΩ.']);
  if (vTarget(solve) && !(st.v > 0)) throw new InputError('The voltage-drop limit must be more than 0.', ['A current through any copper trace drops some voltage (ΔV = I × R). A limit of 0 would need an infinitely wide or zero-length trace. Enter the largest drop you allow, such as 50 mV.']);
  if ((solve === 'wR' || solve === 'wV') && !(st.len > 0)) throw new InputError('Trace length must be more than 0 when a resistance or drop limit sets the width.', ['A trace of zero length has no resistance and no drop, so any width meets the limit. Enter the trace length.']);
  const tLow = st.tcMode === 'fixed' ? st.tc : st.ta;
  if (!(rhoAt(st.rho20, st.alpha, tLow) > 0)) {
    const tz = rhoZeroTemp(st.alpha);
    throw new InputError(`The ${st.tcMode === 'fixed' ? 'copper' : 'ambient'} temperature (${degC(tLow)}) is below ${degC(tz)}, where the linear resistivity law reaches zero.`, [
      'The resistance is taken from a straight-line law, ρ(T) = ρ₂₀ × (1 + α₂₀ × (T − 20 °C)), which is good to about 2 % from −50 °C to +300 °C for copper.',
      `With a tempco of ${st.alpha} /°C the line reaches zero at ${degC(tz)}; real copper keeps a small resistance down to absolute zero. Use a warmer temperature or a smaller tempco.`,
    ]);
  }

  const s: TwrState = { ...st };
  const base = (): TraceIn => ({ layer: stack.layer, ret: stack.ret, w: s.w, t: s.t, len: s.len, i: s.i, ta: s.ta, tcFixed: s.tcMode === 'fixed' ? s.tc : null, f: s.f, rough: s.rough, rho20: s.rho20, alpha: s.alpha });
  const at = (o: Partial<TraceIn>) => analyse({ ...base(), ...o });
  const ln = Math.log;
  /** Root of g(x) = target over [lo, hi] (log scale); g monotone. Returns 'low'/'high' when the target lies outside. */
  const solveLog = (g: (x: number) => number, target: number, lo: number, hi: number, rising: boolean): number | 'low' | 'high' => {
    const glo = g(lo);
    const ghi = g(hi);
    if (rising ? target < glo : target > glo) return 'low';
    if (rising ? target > ghi : target < ghi) return 'high';
    // a target equal to an end value can round to the wrong side of it: that end is the root
    if ((glo - target) * (ghi - target) >= 0) return Math.abs(glo - target) <= Math.abs(ghi - target) ? lo : hi;
    return Math.exp(brent((u) => g(Math.exp(u)) - target, ln(lo), ln(hi), 1e-13));
  };
  const layerWord = stack.layer === 'external' ? 'outer' : 'inner';

  // ── solve
  // Mode-switch harness: typing a field's min or max (1 µA, 100 kA, a 0 °C rise target) is flagged medium
  // “error-after-edit”. Those are typed numbers with no answer, which §5a says must report their own error.
  if (solve === 'w') {
    const x = solveLog((w) => at({ w }).rise, s.dT, W_MIN, W_MAX, false);
    if (x === 'high') return stop(s, `The current (${fA(s.i)}) would need a trace wider than 1 m to stay within a ${degC(s.dT)} rise.`, [IPC_IS, IPC_EQ, `Even a 1 m wide ${layerWord}-layer trace of this copper heats up by ${degC(at({ w: W_MAX }).rise)}. Allow a larger rise, use thicker copper, or split the current over several layers.`]);
    if (x === 'low') return { ...stop(s, `Heating does not limit the width: even a 1 µm trace stays within a ${degC(s.dT)} rise at ${fA(s.i)}.`, [IPC_IS, IPC_EQ, `A 1 µm wide trace of this copper heats up by only ${degC(at({ w: W_MIN }).rise)} at this current, so the width is set by fabrication (about 0.1 mm), the resistance or the voltage drop instead. Click ◎ on the drop or the resistance to size the width for that.`]) };
    s.w = x;
  } else if (solve === 'i') {
    const x = solveLog((i) => at({ i }).rise, s.dT, I_MIN, I_MAX, true);
    if (x === 'high') return stop(s, `This trace would carry more than 100 kA before heating up by ${degC(s.dT)}.`, [IPC_IS, IPC_EQ, 'That is beyond the range of this page and of any real conductor fit. Check the width and thickness units.']);
    if (x === 'low') return stop(s, `Even 1 µA heats this trace by more than ${degC(s.dT)}.`, [IPC_IS, IPC_EQ, `At 1 µA the rise is ${degC(at({ i: I_MIN }).rise)}. The trace is too small to carry any useful current within this rise: widen it or allow a larger rise.`]);
    s.i = x;
  } else if (solve === 'wR' || solve === 'wV') {
    const byV = solve === 'wV';
    const target = byV ? s.v : s.r;
    const g = (w: number) => (byV ? at({ w }).drop : at({ w }).r);
    const what = byV ? `drop limit (${si(target, 'V', 4)})` : `resistance limit (${si(target, 'Ω', 4)})`;
    const x = solveLog(g, target, W_MIN, W_MAX, false);
    if (x === 'high') return stop(s, `Even a 1 m wide trace exceeds the ${what} over ${fLen(s.len)}.`, [`A 1 m wide trace of this copper ${byV ? `drops ${si(g(W_MAX), 'V', 4)}` : `has ${si(g(W_MAX), 'Ω', 4)}`} over this length:`, R_EQ, 'No trace width reaches the limit. Use thicker copper, a shorter trace, or a larger limit.']);
    if (x === 'low') return stop(s, `The ${byV ? 'drop' : 'resistance'} does not set the width: even a 1 µm trace stays within the ${what}.`, [`A 1 µm wide trace ${byV ? `drops only ${si(g(W_MIN), 'V', 4)}` : `has only ${si(g(W_MIN), 'Ω', 4)}`} over ${fLen(s.len)}, so the width is set by heating or fabrication instead. Click ◎ on the temperature rise to size the width for heating.`]);
    s.w = x;
  } else if (solve === 'lenR' || solve === 'lenV') {
    const byV = solve === 'lenV';
    const o = at({ len: 1 });
    const perLen = byV ? o.drop : o.r;
    const target = byV ? s.v : s.r;
    const len = target / perLen;
    const what = byV ? `drop limit (${si(target, 'V', 4)})` : `resistance limit (${si(target, 'Ω', 4)})`;
    const per = byV ? `${si(perLen, 'V', 4)}/m` : `${si(perLen, 'Ω', 4)}/m`;
    const lenEq = { eq: byV ? 'ℓ_max = ΔV_max / (I × R′)' : 'ℓ_max = R_max / R′' };
    if (len < L_MIN) return stop(s, `The ${what} is reached within 1 µm of trace.`, [`The resistance grows in proportion to the length. This trace ${byV ? 'drops' : 'has'} ${per}, so the limit allows only ${fLen(len)} of it:`, lenEq, 'Raise the limit, or widen the trace or use thicker copper to lower the resistance per metre.']);
    if (len > L_MAX) return stop(s, `The trace could be longer than 100 m before reaching the ${what}.`, [`The resistance grows in proportion to the length. This trace ${byV ? 'drops' : 'has'} only ${per}, so the limit allows ${fLen(len)}:`, lenEq, 'No circuit board is that long, so the limit does not constrain the length. Size the width for heating instead (◎ on the temperature rise).']);
    s.len = len;
  }

  const o: TraceOut = at({});
  // With the copper temperature entered, the rise is only an estimate beside R, ΔV and P: show it (fail tone, warning)
  // instead of refusing the page, unless it is beyond any readable number.
  const fixedHot = s.tcMode === 'fixed' && o.rise > DT_MAX * (1 + 1e-9) && o.rise <= DT_FIELD_MAX;
  if (!(o.rise <= DT_MAX * (1 + 1e-9)) && !fixedHot)
    return stop(s, `The trace would heat up by more than 500 °C: ${fA(s.i)} is far too much current for a ${fLen(s.w)} wide trace.`, [
      IPC_IS,
      IPC_EQ,
      `This trace would rise by ${o.rise > 1e4 ? 'over 10 000 °C' : degC(o.rise)}: it would fuse, and FR-4 decomposes near 300 °C. Widen the trace (the width for a 10 °C rise is ${fLen(ipcAreaW(stack.layer, o.iEq, 10, s.t))}), use thicker copper or reduce the current.`,
    ]);
  if (solve === 'dT') s.dT = o.rise;
  if (s.tcMode !== 'fixed') s.tc = o.tc;
  if (!rTarget(solve)) s.r = o.r;
  if (!vTarget(solve)) s.v = o.drop;

  const warnings: string[] = [];
  const notes: string[] = [];
  const ac = s.f > 0;
  // IPC-2221 chart span
  const iLim = stack.layer === 'external' ? 35 : 17.5;
  const span: string[] = [];
  // the rise is checked against the charts only where it sets the answer (a 2 °C estimate is not a risk)
  if (dtTarget(solve) && (o.rise < 10 * (1 - 1e-9) || o.rise > 100 * (1 + 1e-9))) span.push(`rise ${degC(o.rise)} (charts: 10–100 °C)`);
  if (o.iEq > iLim * (1 + 1e-9)) span.push(`current ${fA(o.iEq)} (charts: up to ${iLim} A ${layerWord})`);
  if (o.areaMil2 > 700) span.push(`cross-section ${num(o.areaMil2, 4)} mil² (charts: up to 700 mil²)`);
  if (s.w > 400 * MIL) span.push(`width ${mil(s.w)} (charts: up to 400 mil)`);
  if (s.t < 0.5 * OZ * (1 - 1e-9) || s.t > 3 * OZ * (1 + 1e-9)) span.push(`copper ${num(s.t / OZ, 3)} oz (charts: ½–3 oz)`);
  if (span.length) warnings.push(`Outside the IPC-2221 chart span: ${span.join('; ')}. The fit is extrapolated there; check the result against IPC-2152 data or a thermal simulation.`);
  if (fixedHot) warnings.push(`At ${fA(s.i)} the IPC estimate puts this trace ${degC(o.rise)} above ambient: it would fuse. The resistance, drop and loss are shown at the entered ${degC(s.tc)}, but the trace cannot carry this current; widen it or use thicker copper.`);
  else if (o.rise > 100) warnings.push(`The rise (${degC(o.rise)}) is beyond the IPC charts and most laminate ratings: widen the trace, use thicker copper or reduce the current.`);
  if (o.tc > 105) warnings.push(`The copper reaches ${degC(o.tc)}, above about 105 °C, a common limit for FR-4 boards. Check the laminate’s maximum operating temperature, or allow less rise.`);
  if (s.w < 0.1e-3) warnings.push(`The width (${fLen(s.w)}, ${mil(s.w)}) is below 0.1 mm (4 mil), a common fabrication minimum. Check with the board maker.`);
  if (o.tc < -50 || o.tc > 300) warnings.push(`At ${degC(o.tc)} the copper is outside −50 to +300 °C, where the linear resistivity law is no longer within about 2 %.`);
  if (ac && o.roughK > 1.9) warnings.push(`The roughness factor (${o.roughK.toFixed(3)}) is near its saturation at 2: the roughness (${si(s.rough, 'm', 3)}) is well above the skin depth (${si(o.delta, 'm', 3)}). The Hammerstad–Jensen model is coarse here; a Huray-type model or smoother foil gives a better estimate.`);
  if (ac && o.skin > 1.05 && s.w < 4 * o.delta) warnings.push(`The trace is only ${num(s.w / o.delta, 3)} skin depths wide: current crowding at the edges makes the skin-layer estimate rough.`);
  if (s.tcMode === 'fixed' && s.ta + o.rise > s.tc + 1) notes.push(`The IPC estimate puts the copper at ${degC(s.ta + o.rise)}, above the entered ${degC(s.tc)}: the resistance is about ${num(((rhoAt(s.rho20, s.alpha, s.ta + o.rise) / o.rho) - 1) * 100, 2)} % low. Click ◎ on the copper temperature to use ambient plus rise.`);
  notes.push('IPC-2221 charts describe a single trace in still air: neighbouring hot traces, enclosures and altitude raise the real temperature; planes and pours under the trace lower it.');
  notes.push(`IPC-2152 (2009) replaces these charts with more detailed ones; it is not uniformly more permissive: about 25 % less current for outer traces in still air, much more for inner traces and traces near planes (Brooks & Adam).`);
  if (ac) notes.push(`AC: the current is taken as uniform within one skin depth ${stack.ret === 'one' ? 'on the face toward the plane' : stack.ret === 'both' ? 'on both broad faces' : 'round the perimeter'}; edge crowding and the return-plane loss are ignored, so R_ac is good to some tens of percent. The heating uses the DC current with the same loss, I × √(R_ac/R_dc).`);

  // ── results
  const solvedKey = solve === 'dT' ? 'dT' : widthSolve(solve) ? 'w' : solve === 'i' ? 'i' : 'len';
  const item = (key: string, label: string, value: number, unit: string, display: string, extra: Partial<ResultItem> = {}): ResultItem => ({ key, label, value, unit, display, ...extra });
  const dtIt = item('dT', 'Temperature rise', o.rise, '°C', degC(o.rise), { symbol: 'ΔT', solved: !dtTarget(solve), tone: o.rise > 100 ? 'fail' : o.rise > 30 ? 'warn' : '', note: `${s.tcMode === 'fixed' ? `IPC estimate · resistance at the entered ${degC(s.tc)}` : `copper at ${degC(o.tc)}`}${ac && o.ratio > 1.0005 ? ` · heats like ${fA(o.iEq)} DC` : ''}` });
  const areaIt = item('area', 'Cross-section', o.area, 'm²', `${num(o.areaMil2, 4)} mil²`, { symbol: 'A', note: `${num(o.area * 1e6, 4)} mm² · ${num(s.w / s.t, 3)} : 1 width to thickness` });
  const rIt = item('r', ac ? `Resistance at ${si(s.f, 'Hz', 3)}` : 'Resistance', o.r, 'Ω', si(o.r, 'Ω', 4), { symbol: 'R', solved: !rTarget(solve), note: `${ac ? `DC ${si(o.rdc, 'Ω', 4)} · ` : ''}at ${degC(o.tc)}; ${si(o.rdc20, 'Ω', 4)} DC at 20 °C${rTarget(solve) ? ' · limit' : ''}` });
  const vIt = item('v', 'Voltage drop', o.drop, 'V', si(o.drop, 'V', 4), { symbol: 'ΔV', solved: !vTarget(solve), note: `${si(o.drop / Math.max(s.len, 1e-300), 'V', 3)}/m${vTarget(solve) ? ' · limit' : ''}` });
  const pIt = item('p', 'Power loss', o.loss, 'W', si(o.loss, 'W', 4), { symbol: 'P', note: `${si(o.loss / Math.max(s.len, 1e-300), 'W', 3)}/m` });
  if (!(s.len > 0)) {
    vIt.note = 'zero length';
    pIt.note = 'zero length';
  }
  const first: ResultItem =
    solvedKey === 'w' ? item('w', 'Trace width', s.w, 'm', fLen(s.w), { symbol: 'W', note: `${mil(s.w)}${solve === 'w' ? ` for ${degC(s.dT)} rise` : ''}` })
    : solvedKey === 'i' ? item('i', 'Current', s.i, 'A', fA(s.i), { symbol: 'I', note: `for ${degC(s.dT)} rise` })
    : solvedKey === 'len' ? item('len', 'Trace length', s.len, 'm', fLen(s.len), { symbol: 'ℓ', note: `longest for the ${solve === 'lenV' ? 'drop' : 'resistance'} limit · ${num(s.len / 0.0254, 4)} in` })
    : dtIt;
  first.solved = true;
  first.primary = true;
  const fifth = solvedKey === 'dT' || dtTarget(solve) ? areaIt : dtIt;
  const primary = [first, rIt, vIt, pIt, fifth].map((x) => ({ ...x, primary: true }));
  const used = new Set(primary.map((x) => x.key));
  const other = otherLayerWidth(stack.layer, s.w);
  const G1 = 'Conductor';
  const G2 = 'Resistance';
  const G3 = 'Skin effect';
  const G4 = 'Heating (IPC-2221)';
  const rest: ResultItem[] = [
    ...(solvedKey === 'w' ? [] : [item('wOut', 'Width', s.w, 'm', fLen(s.w), { symbol: 'W', group: G1, note: mil(s.w) })]),
    ...(used.has('area') ? [] : [{ ...areaIt, group: G1 }]),
    item('j', 'Current density', o.j, 'A/m²', `${num(o.j / 1e6, 4)} A/mm²`, { symbol: 'J', group: G1, note: `${num(s.i / (o.areaMil2 / 1e3), 4)} A per 1000 mil²` }),
    // the copper temperature is also an input row: calculated (written back) unless entered
    item('tc', 'Copper temperature', o.tc, '°C', degC(o.tc), { symbol: 'T_c', group: G1, solved: s.tcMode !== 'fixed', tone: o.tc > 105 ? 'warn' : '', note: s.tcMode === 'fixed' ? 'entered' : `${degC(s.ta)} ambient + ${degC(o.rise)} rise` }),
    item('rho', 'Resistivity at T_c', o.rho, 'Ω·m', `${num(o.rho / 1e-8, 5)} µΩ·cm`, { symbol: 'ρ', group: G1, note: `σ = ${si(1 / o.rho, 'S/m', 4)}` }),
    item('rdc', 'DC resistance at T_c', o.rdc, 'Ω', si(o.rdc, 'Ω', 4), { symbol: 'R_dc', group: G2 }),
    item('rdc20', 'DC resistance at 20 °C', o.rdc20, 'Ω', si(o.rdc20, 'Ω', 4), { symbol: 'R₂₀', group: G2 }),
    item('rPerLen', 'Resistance per length', o.rPerLen, 'Ω/m', `${si(o.rPerLen * 1e-3, 'Ω', 4)}/mm`, { symbol: "R'", group: G2, note: `${si(o.rPerLen * 0.0254, 'Ω', 4)}/in` }),
    item('sheet', 'Sheet resistance', o.sheet, 'Ω', `${si(o.sheet, 'Ω', 4)}/□`, { symbol: 'R_□', group: G2, note: `DC at T_c · ${num(o.squares, 4)} squares` }),
    item('fOnset', 'Skin effect sets in', o.fOnset, 'Hz', si(o.fOnset, 'Hz', 3), { symbol: 'f_δ', group: G3, note: stack.ret === 'one' ? 'skin depth = copper thickness' : stack.ret === 'both' ? 'skin depth = half the thickness' : 'skin depth = half the smaller side' }),
    ...(ac
      ? [
          item('delta', 'Skin depth', o.delta, 'm', fLen(o.delta), { symbol: 'δ', group: G3, note: `${num(o.delta / s.t, 3)} × T` }),
          item('ratio', 'R_ac / R_dc', o.ratio, '', num(o.ratio, 4), { symbol: 'R_ac/R_dc', group: G3, note: `skin ${num(o.skin, 4)} × roughness ${num(o.roughK, 4)}` }),
        ]
      : []),
    ...(used.has('dT') ? [] : [{ ...dtIt, group: G4 }]),
    ...(ac ? [item('iEq', 'DC-equivalent current', o.iEq, 'A', fA(o.iEq), { symbol: 'I_eq', group: G4, note: 'same loss as I at f' })] : []),
    item('wOther', `Width on an ${stack.layer === 'external' ? 'inner' : 'outer'} layer`, other, 'm', fLen(other), { symbol: 'W′', group: G4, note: 'same DC current and rise' }),
    item('k', 'IPC constant', K_IPC[stack.layer], '', String(K_IPC[stack.layer]), { symbol: 'k', group: G4, note: `${layerWord} layer` }),
  ];
  const results = [...primary, ...rest];

  const copperName = COPPER[s.copper] != null ? COPPER_LABEL[s.copper].replace(/ \(.*\)/, '') : `${si(s.t, 'm', 3)} copper`;
  const report: CalcReport = {
    calc: ID,
    ok: true,
    solveFor: solve,
    results,
    graphs: graphs(s, stack, o),
    tables: [],
    warnings,
    notes,
    summary: `${stack.label} · ${copperName} · ${fA(s.i)} · ΔT ${degC(o.rise)} · k = ${K_IPC[stack.layer]} · ${ac ? si(s.f, 'Hz', 3) : 'DC'}`,
    details: { ...o, solved: { w: s.w, i: s.i, len: s.len, dT: o.rise, r: o.r, v: o.drop, tc: o.tc } },
  };
  return report;
}

/** IPC width for a current and rise at thickness t (for the advice in the overheating error). */
function ipcAreaW(layer: Layer, i: number, dT: number, t: number): number {
  return ((i / (K_IPC[layer] * dT ** 0.44)) ** (1 / EXP_A) * MIL2) / t;
}

const logspace = (a: number, b: number, n: number) => Array.from({ length: n }, (_, k) => a * (b / a) ** (k / (n - 1)));
const RISES = [10, 20, 30, 45, 60, 100];
const LIMIT = '#8b1e1e';

function graphs(s: TwrState, stack: (typeof STACKS)[Stack], o: TraceOut): GraphSpec[] {
  const base: TraceIn = { layer: stack.layer, ret: stack.ret, w: s.w, t: s.t, len: s.len, i: s.i, ta: s.ta, tcFixed: s.tcMode === 'fixed' ? s.tc : null, f: s.f, rough: s.rough, rho20: s.rho20, alpha: s.alpha };
  const ac = s.f > 0;
  const solve = s.solveFor;
  const out: GraphSpec[] = [];

  // 1. IPC chart: current vs width for the standard rises, at this copper and layer
  const wLo = Math.max(1e-6, s.w / 30);
  const wHi = Math.min(1, s.w * 30);
  const ws = [...logspace(wLo, wHi, 120), s.w].sort((a, b) => a - b);
  const userRise = !RISES.some((r) => Math.abs(r - o.rise) < 1e-6 * r);
  out.push({
    id: 'ipc',
    title: 'Current vs width',
    subtitle: `IPC-2221, ${stack.layer === 'external' ? 'outer' : 'inner'} layer, ${num(s.t * 1e6, 3)} µm copper`,
    x: { label: 'Trace width', unit: 'm', log: true },
    y: [{ id: 'i', label: ac ? 'DC current (or DC-equivalent)' : 'Current', unit: 'A', log: true }],
    series: [
      ...RISES.map((r, k) => ({ label: `ΔT = ${r} °C`, x: ws, y: ws.map((w) => ipcCurrent(stack.layer, r, w * s.t)), axis: 'i', width: 1.3, color: ['#4f8a8b', '#1f4e5f', '#6b5b95', '#c47b17', '#2f7d4f', '#9a8f7a'][k] })),
      ...(userRise ? [{ label: `ΔT = ${num(o.rise, 3)} °C (this trace)`, x: ws, y: ws.map((w) => ipcCurrent(stack.layer, o.rise, w * s.t)), axis: 'i', width: 2.2, dash: [6, 3], color: LIMIT }] : []),
    ],
    vlines: [{ value: s.w, label: `W = ${fLen(s.w)}`, color: '#9a8f7a' }],
    markers: [{ x: s.w, y: o.iEq, axis: 'i', label: ac && o.ratio > 1.0005 ? `I_eq = ${fA(o.iEq)}` : `I = ${fA(s.i)}` }],
    legend: 'below',
  });

  // 2. Drop and rise vs width: the two halves of the page against the width
  const wl = Math.max(1e-6, s.w / 10);
  const wh = Math.min(1, s.w * 10);
  const ws2 = [...logspace(wl, wh, 100), s.w].sort((a, b) => a - b);
  const pts = ws2.map((w) => analyse({ ...base, w }));
  const keep = pts.map((p) => p.rise <= 2000);
  const xs2 = ws2.filter((_, k) => keep[k]);
  const p2 = pts.filter((_, k) => keep[k]);
  const hl2: GraphSpec['hlines'] = [{ value: 100, label: '100 °C chart limit', axis: 'dt', color: LIMIT, dash: [5, 4] }];
  if (solve === 'w') hl2.push({ value: s.dT, label: `ΔT limit`, axis: 'dt', color: LIMIT, dash: [2, 3] });
  if (vTarget(solve)) hl2.push({ value: s.v, label: `ΔV limit ${si(s.v, 'V', 3)}`, axis: 'v', color: LIMIT, dash: [5, 4] });
  if (rTarget(solve)) hl2.push({ value: s.r * s.i, label: `R limit × I`, axis: 'v', color: LIMIT, dash: [5, 4] });
  if (s.len > 0 && xs2.length > 1)
    out.push({
      id: 'vs-width',
      title: 'Drop and rise vs width',
      subtitle: `${fA(s.i)} over ${fLen(s.len)}${s.tcMode === 'fixed' ? `, resistance at ${degC(s.tc)}` : ', copper at T_A + ΔT'}`,
      x: { label: 'Trace width', unit: 'm', log: true },
      y: [
        { id: 'v', label: 'Voltage drop', unit: 'V', log: true },
        { id: 'dt', label: 'Temperature rise', unit: '°C', side: 'right', log: true },
      ],
      series: [
        { label: 'ΔV', x: xs2, y: p2.map((p) => p.drop), axis: 'v', width: 2.2, color: '#1f4e5f' },
        { label: 'ΔT', x: xs2, y: p2.map((p) => p.rise), axis: 'dt', width: 1.6, color: '#c47b17' },
      ],
      hlines: hl2,
      vlines: [{ value: s.w, label: `W = ${fLen(s.w)}`, color: '#9a8f7a' }],
      markers: [{ x: s.w, y: o.drop, axis: 'v', label: `ΔV = ${si(o.drop, 'V', 3)}` }, { x: s.w, y: o.rise, axis: 'dt', label: degC(o.rise) }],
      legend: 'below',
    });

  // 3. AC: resistance vs frequency; DC: rise and drop vs current
  if (ac) {
    const fLo = Math.max(1, Math.min(s.f, o.fOnset) / 100);
    const fHi = Math.min(1e12, Math.max(s.f, o.fOnset) * 100);
    const fs = [...logspace(fLo, fHi, 160), s.f].sort((a, b) => a - b);
    const tcFix = o.tc;
    const L = s.len > 0 ? s.len : 1;
    const rAt = (f: number, rough: number) => analyse({ ...base, f, rough, tcFixed: tcFix, len: L }).r;
    const rough = s.rough > 0;
    const rdc = analyse({ ...base, f: 0, tcFixed: tcFix, len: L }).r;
    const rOp = rAt(s.f, s.rough);
    out.push({
      id: 'vs-freq',
      title: 'Resistance vs frequency',
      subtitle: `${s.len > 0 ? `${fLen(s.len)} of trace` : 'per metre'}, copper at ${degC(tcFix)}`,
      x: { label: 'Frequency', unit: 'Hz', log: true },
      y: [{ id: 'r', label: 'Resistance', unit: s.len > 0 ? 'Ω' : 'Ω/m', log: true }],
      series: [
        { label: rough ? 'Smooth copper' : 'R(f)', x: fs, y: fs.map((f) => rAt(f, 0)), axis: 'r', width: rough ? 1.4 : 2.2, color: rough ? '#4f8a8b' : '#1f4e5f', ...(rough ? { dash: [5, 3] } : {}) },
        ...(rough ? [{ label: `Rough, Δ = ${si(s.rough, 'm', 3)}`, x: fs, y: fs.map((f) => rAt(f, s.rough)), axis: 'r', width: 2.2, color: '#1f4e5f' }] : []),
      ],
      hlines: [{ value: rdc, label: 'R_dc', axis: 'r', color: '#9a8f7a', dash: [4, 3] }],
      vlines: [
        { value: o.fOnset, label: `onset ${si(o.fOnset, 'Hz', 3)}`, color: '#6b5b95', dash: [3, 3] },
        { value: s.f, label: `f = ${si(s.f, 'Hz', 3)}`, color: '#9a8f7a' },
      ],
      markers: [{ x: s.f, y: rOp, axis: 'r', label: si(rOp, s.len > 0 ? 'Ω' : 'Ω/m', 3) }],
    });
  } else {
    const iMax = s.i * 2;
    const is = Array.from({ length: 101 }, (_, k) => (iMax * k) / 100);
    const other: Layer = stack.layer === 'external' ? 'internal' : 'external';
    const riseOf = (layer: Layer, i: number) => (i > 0 ? ipcRise(layer, i, s.w * s.t) : 0);
    const drop = is.map((i) => (i > 0 ? analyse({ ...base, i }).drop : 0));
    out.push({
      id: 'vs-current',
      title: 'Rise and drop vs current',
      subtitle: `${fLen(s.w)} × ${si(s.t, 'm', 3)} trace${s.len > 0 ? `, ${fLen(s.len)} long` : ''}`,
      x: { label: 'Current', unit: 'A' },
      y: [
        { id: 'dt', label: 'Temperature rise', unit: '°C', includeZero: true },
        ...(s.len > 0 ? [{ id: 'v', label: 'Voltage drop', unit: 'V', side: 'right' as const, includeZero: true }] : []),
      ],
      series: [
        { label: `ΔT, ${stack.layer === 'external' ? 'outer' : 'inner'} layer`, x: is, y: is.map((i) => riseOf(stack.layer, i)), axis: 'dt', width: 2.4, color: '#c47b17' },
        { label: `ΔT, ${other === 'external' ? 'outer' : 'inner'} layer`, x: is, y: is.map((i) => riseOf(other, i)), axis: 'dt', width: 1.2, color: '#9a8f7a', dash: [5, 3] },
        ...(s.len > 0 ? [{ label: 'ΔV (copper at T_A + ΔT)', x: is, y: drop, axis: 'v', width: 2, color: '#1f4e5f' }] : []),
      ],
      hlines: [{ value: 100, label: '100 °C chart limit', axis: 'dt', color: LIMIT, dash: [5, 4] }],
      vlines: [{ value: s.i, label: `I = ${fA(s.i)}`, color: '#9a8f7a' }],
      markers: [{ x: s.i, y: o.rise, axis: 'dt', label: degC(o.rise) }, ...(s.len > 0 ? [{ x: s.i, y: o.drop, axis: 'v', label: si(o.drop, 'V', 3) }] : [])],
      legend: 'below',
    });
  }
  return out;
}

/** Imperial units for a solved width or length: keep the user's unit system but pick a readable unit (2.5e6 mil → ft). */
const IMPERIAL: Record<string, number> = { mil: 25.4e-6, in: 0.0254, ft: 0.3048 };
function fitImperial(st: Record<string, any>, key: string, unitKey: string, table: Record<string, number>) {
  const u = st[unitKey];
  const v = st[key];
  if (!(u in IMPERIAL) || !(v > 0)) return;
  const m = v / table[u];
  if (m >= 0.1 && m < 1e4) return;
  const cands = Object.keys(IMPERIAL).filter((x) => x in table);
  const fits = cands.filter((x) => v / table[x] >= 1 && v / table[x] < 1e4).sort((a, b) => table[b] - table[a]);
  st[unitKey] = fits[0] ?? cands.sort((a, b) => Math.abs(Math.log10(v / table[a]) - 1) - Math.abs(Math.log10(v / table[b]) - 1))[0];
}

export const def: CalcDef<TwrState> = {
  id: ID,
  version: '0.1.1',
  method:
    'Heating: IPC-2221A §6.2 empirical fit I = k·ΔT^0.44·A^0.725 (A in mil², k = 0.048 outer, 0.024 inner); copper at T_A + ΔT. Resistance: R = ρ₂₀[1 + α₂₀(T − 20 °C)]·ℓ/A with annealed copper (IEC 60028); at AC the current is uniform in one skin depth δ = √(ρ/πfμ₀) on the faces that carry it (Ramo–Whinnery–Van Duzer §3.16; Johnson & Graham §4.5) times the Hammerstad–Jensen roughness factor, and the heating uses the DC current with the same loss. Width, current and length are solved by Brent’s method on the same forward equations.',
  fields,
  defaults,
  solve: {
    default: 'w',
    analysis: 'dT',
    options: [
      { key: 'dT', label: 'Rise, resistance, drop and loss of this trace (analysis)' },
      { key: 'w', label: 'Width for the current and temperature rise' },
      { key: 'i', label: 'Current for the width and temperature rise' },
      { key: 'wR', label: 'Width for a maximum resistance' },
      { key: 'wV', label: 'Width for a maximum voltage drop' },
      { key: 'lenR', label: 'Length for a maximum resistance' },
      { key: 'lenV', label: 'Length for a maximum voltage drop' },
    ],
  },
  compute,
  sync: (s) => {
    const cur = COPPER[s.copper];
    if (cur == null || Math.abs(cur - s.t) > 1e-9 * cur) {
      const hit = Object.keys(COPPER).find((k) => COPPER[k] != null && Math.abs(COPPER[k]! - s.t) <= 1e-9 * COPPER[k]!);
      s.copper = hit ?? 'custom';
    }
    if (widthSolve(s.solveFor)) fitImperial(s, 'w', 'wUnit', U_LEN_PCB);
    if (lenSolve(s.solveFor)) fitImperial(s, 'len', 'lenUnit', U_LEN);
  },
  examples: [
    { id: 'default', label: 'Width for 3 A at 10 °C rise, outer 1 oz', state: defaults() },
    { id: 'max-current', label: 'Largest current in a 10 mil, ½ oz outer trace (10 °C)', state: { ...defaults(), solveFor: 'i', stack: 'outer-plane', w: 10 * MIL, wUnit: 'mil', copper: '0.5', t: 0.5 * OZ, tUnit: 'oz', dT: 10, ta: 25, len: 100e-3, lenUnit: 'mm' } },
    { id: 'len-drop', label: 'Longest 0.25 mm, ½ oz trace for a 50 mV drop at 0.5 A', state: { ...defaults(), solveFor: 'lenV', stack: 'outer-plane', w: 0.25e-3, wUnit: 'mm', copper: '0.5', t: 0.5 * OZ, tUnit: 'oz', i: 0.5, ta: 40, v: 0.05, vUnit: 'mV', len: 0.1, lenUnit: 'mm' } },
    { id: 'rail-drop', label: '5 A rail, 2 oz, copper entered at 60 °C: width for a 50 mV drop over 80 mm', state: { ...defaults(), solveFor: 'wV', stack: 'outer-plane', copper: '2', t: 2 * OZ, tUnit: 'oz', i: 5, ta: 25, tcMode: 'fixed', tc: 60, v: 0.05, vUnit: 'mV', len: 80e-3, lenUnit: 'mm' } },
    { id: 'dc-analysis', label: 'DC analysis: 0.5 mm × 100 mm, 1 oz outer trace (no plane) at 1 A', state: { ...defaults(), solveFor: 'dT', stack: 'outer-free', w: 0.5e-3, wUnit: 'mm', copper: '1', t: OZ, tUnit: 'oz', i: 1, ta: 25, len: 0.1, lenUnit: 'mm' } },
    { id: 'stripline-5g', label: '5 GHz stripline: AC resistance of rough ½ oz copper', state: { ...defaults(), solveFor: 'dT', stack: 'inner-both', w: 0.15e-3, wUnit: 'mm', copper: '0.5', t: 0.5 * OZ, tUnit: 'µm', i: 0.02, ta: 25, len: 50e-3, lenUnit: 'mm', f: 5e9, fUnit: 'GHz', rough: 1.5e-6 } },
  ],
};
