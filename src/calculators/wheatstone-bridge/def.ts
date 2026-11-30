/** Wheatstone bridge — general four-arm bridge: output, balance / target solve, Thévenin, load, sensitivity, readout. DOM-free. */

import type { CalcDef, CalcReport, GraphSpec, ResultItem, TableSpec } from '@/core/calc/types';
import { InputError, emptyReport, errorReport, failReport } from '@/core/calc/types';
import { invert } from '@/core/calc/solve';
import type { FieldSpec } from '@/core/form/form';
import { si } from '@/core/units';
import { U_OHM, withDefault } from '@/core/unitsets';
import { type Arms, type ExcKind, balanceValue, bridge, dVo, hexCode, loadedOut, nonlinearity, readout, vLoad, withArm } from './model';

export const ID = 'sensor/wheatstone-bridge';

type ArmKey = 'r1' | 'r2' | 'r3' | 'r4';
export interface WheatstoneState {
  solveFor: 'vout' | ArmKey;
  r1: number;
  r1Unit: string;
  r2: number;
  r2Unit: string;
  r3: number;
  r3Unit: string;
  r4: number;
  r4Unit: string;
  /** Which arm is the sensor (0…3 for R₁…R₄) */
  active: number;
  excKind: ExcKind;
  vex: number;
  iex: number;
  /** Output across the load (open-circuit output when there is no load); the target when solving an arm */
  vout: number;
  rl: number | null;
  rlUnit: string;
  readout: boolean;
  gain: number;
  vref: number;
  bits: number;
  adcRange: 'uni' | 'bi';
}

export const defaults = (): WheatstoneState => ({
  solveFor: 'vout',
  r1: 1010,
  r1Unit: 'kΩ',
  r2: 1000,
  r2Unit: 'kΩ',
  r3: 1000,
  r3Unit: 'kΩ',
  r4: 1000,
  r4Unit: 'kΩ',
  active: 0,
  excKind: 'v',
  vex: 5,
  iex: 1e-3,
  vout: 0,
  rl: null,
  rlUnit: 'kΩ',
  readout: false,
  gain: 10,
  vref: 3.3,
  bits: 12,
  adcRange: 'uni',
});

const ARMS: ArmKey[] = ['r1', 'r2', 'r3', 'r4'];
const ARM_SYM = ['R₁', 'R₂', 'R₃', 'R₄'];
const ARM_LABEL: Record<ArmKey, string> = { r1: 'Arm R1 (top left)', r2: 'Arm R2 (top right)', r3: 'Arm R3 (bottom right)', r4: 'Arm R4 (bottom left)' };
const ARM_NAME = ['arm R1', 'arm R2', 'arm R3', 'arm R4'];
const U_R = { ...withDefault(U_OHM, 'kΩ'), 'GΩ': 1e9 };
const R_MIN = 1e-3;
const R_MAX = 1e12;

const armField = (k: ArmKey, help: string): FieldSpec => ({
  kind: 'number',
  key: k,
  symbol: ARM_SYM[ARMS.indexOf(k)],
  label: ARM_LABEL[k],
  units: U_R,
  unitKey: `${k}Unit`,
  solvable: true,
  min: R_MIN,
  max: R_MAX,
  limitNote: 'A bridge arm of 0 Ω is a plain wire that shorts its half of the bridge; arms above 1 TΩ are open circuits for any practical meter.',
  help,
});

const fields: FieldSpec[] = [
  {
    kind: 'section',
    title: 'Bridge arms',
    fields: [
      armField('r1', 'Between the + excitation corner and output node A. With R₄ it forms the left half of the bridge.'),
      armField('r2', 'Between the + excitation corner and output node B. With R₃ it forms the right half.'),
      armField('r3', 'Between output node B and the − excitation corner. Opposite R₁: a rise in R₁ or R₃ raises V_o.'),
      armField('r4', 'Between output node A and the − excitation corner. Opposite R₂: a rise in R₂ or R₄ lowers V_o.'),
      {
        kind: 'select',
        key: 'active',
        label: 'Sensor arm',
        options: [
          { value: 0, label: 'R₁' },
          { value: 1, label: 'R₂' },
          { value: 2, label: 'R₃' },
          { value: 3, label: 'R₄' },
        ],
        help: 'The arm whose resistance changes with the measured quantity. Sensitivity, nonlinearity, the graphs and the table follow this arm.',
      },
    ],
  },
  {
    kind: 'section',
    title: 'Excitation and output',
    fields: [
      { kind: 'select', key: 'excKind', label: 'Excitation', options: [{ value: 'v', label: 'Constant voltage' }, { value: 'i', label: 'Constant current' }], help: 'An ideal voltage source across the + and − corners, or an ideal current source driven into them. Current drive halves the single-arm nonlinearity of an equal-arm bridge.',
        // A non-zero target output belongs to the old drive: switching drive goes back to analysing the arms (§5a).
        // A 0 V (balance) target means the same thing under either drive, so that solve is kept.
        apply: (_v, _s, root) => {
          if (root.solveFor !== 'vout' && root.vout !== 0) root.solveFor = 'vout';
        },
      },
      { kind: 'number', key: 'vex', symbol: 'E', label: 'Excitation voltage', unit: 'V', min: 1e-3, max: 1e4, visible: (s) => s.excKind === 'v', limitNote: 'With no excitation the bridge gives no output; a bridge needs a positive supply.', help: 'Voltage across the + and − corners.' },
      { kind: 'number', key: 'iex', symbol: 'I_ex', label: 'Excitation current', unit: 'A', min: 1e-9, max: 10, visible: (s) => s.excKind === 'i', limitNote: 'With no excitation current the bridge gives no output.', help: 'Current driven into the + corner and out of the − corner. It splits between the two halves.' },
      { kind: 'number', key: 'vout', symbol: 'V_o', label: 'Output voltage', unit: 'V', solvable: true, min: -1e4, max: 1e4, help: 'V_B − V_A, across the load when one is given. When you solve for an arm, type the output you want here: 0 V balances the bridge.' },
      { kind: 'number', key: 'rl', symbol: 'R_L', label: 'Load resistance', units: U_R, unitKey: 'rlUnit', optional: true, zeroHint: 'none (open circuit)', min: 1e-3, max: 1e15, limitNote: 'A 0 Ω load shorts the output. Leave the box blank for an open-circuit output.', help: 'Resistance across the output, such as an amplifier’s differential input resistance. Leave blank for an ideal voltmeter.' },
    ],
  },
  {
    kind: 'section',
    title: 'Readout',
    fields: [
      { kind: 'toggle', key: 'readout', label: 'Amplifier and ADC', on: 'Yes', off: 'No', help: 'Follow the output through an ideal amplifier into an ADC.' },
      { kind: 'number', key: 'gain', symbol: 'G', label: 'Amplifier gain', suffix: 'V/V', min: 1e-3, max: 1e6, visible: (s) => s.readout, help: 'Differential gain from the bridge output to the ADC input.' },
      { kind: 'number', key: 'vref', symbol: 'V_ref', label: 'ADC reference', unit: 'V', min: 1e-3, max: 100, visible: (s) => s.readout, help: 'Full-scale input of the ADC (unipolar 0…V_ref, or bipolar ±V_ref).' },
      { kind: 'number', key: 'bits', symbol: 'N', label: 'ADC resolution', suffix: 'bit', integer: true, min: 1, max: 32, visible: (s) => s.readout },
      { kind: 'select', key: 'adcRange', label: 'ADC input range', options: [{ value: 'uni', label: '0 … V_ref' }, { value: 'bi', label: '± V_ref' }], visible: (s) => s.readout, help: 'Bipolar keeps the sign of an unbalanced bridge in either direction; codes are two’s complement.' },
    ],
  },
];

const fV = (v: number, d = 4) => si(v, 'V', d);
const fR = (r: number, d = 4) => si(r, 'Ω', d);
/** mV/V with 5 digits; a balanced bridge (round-off residue below 1 nV/V) shows 0. */
const mvPerV = (x: number) => (Math.abs(x) < 1e-12 ? '0 mV/V' : `${(x * 1e3).toPrecision(5)} mV/V`);
const pct = (x: number, d = 3) => `${x >= 0 ? '+' : '−'}${Math.abs(x * 100).toFixed(d)} %`;

export function compute(st: WheatstoneState): CalcReport {
  try {
    return run(st);
  } catch (e) {
    return { ...errorReport(ID, e), solveFor: st.solveFor };
  }
}

function num(name: string, v: unknown): number {
  if (typeof v !== 'number' || !Number.isFinite(v)) throw new InputError(`${name} is not a number.`, [`${name} needs a finite number, such as 1k, 350 or 3.3.`]);
  return v;
}

function run(st: WheatstoneState): CalcReport {
  const s: WheatstoneState = { ...st };
  const kind: ExcKind = s.excKind === 'i' ? 'i' : 'v';
  const exc = kind === 'v' ? num('Excitation voltage', s.vex) : num('Excitation current', s.iex);
  if (!(exc > 0)) throw new InputError(kind === 'v' ? 'Excitation voltage must be more than 0.' : 'Excitation current must be more than 0.', ['A bridge without excitation has no output at all. Enter the supply that drives it.']);
  const rl = s.rl == null ? null : num('Load resistance', s.rl);
  if (rl != null && !(rl > 0)) throw new InputError('Load resistance must be more than 0.', ['A 0 Ω load is a short across the output, which then always reads 0 V. Leave the box blank for an open-circuit output.']);
  const active = [0, 1, 2, 3].includes(Number(s.active)) ? Number(s.active) : 0;
  const solveIdx = ARMS.indexOf(s.solveFor as ArmKey);
  const arms = ARMS.map((k, i) => (i === solveIdx ? 1 : num(ARM_LABEL[k], s[k]))) as Arms;
  arms.forEach((r, i) => {
    if (i !== solveIdx && !(r > 0)) throw new InputError(`${ARM_LABEL[ARMS[i]]} must be more than 0.`, ['A bridge arm of 0 Ω is a plain wire that shorts its half of the bridge. Enter the arm’s real resistance.']);
  });

  if (s.solveFor === 'vout') {
    s.vout = vLoad(arms, kind, exc, rl);
  } else if (solveIdx >= 0) {
    const target = num('Output voltage', s.vout);
    const g = (x: number) => vLoad(withArm(arms, solveIdx, x), kind, exc, rl);
    const res = invert(g, target, { lo: R_MIN, hi: R_MAX, log: true, samples: 240 });
    if (!res.ok || !res.roots.length) {
      const lo = g(R_MIN);
      const hi = g(R_MAX);
      const [a, b] = lo < hi ? [lo, hi] : [hi, lo];
      const name = ARM_NAME[solveIdx];
      const excText = kind === 'v' ? `${fV(exc, 3)} excitation` : `${si(exc, 'A', 3)} excitation`;
      return failReport(
        ID,
        `No value of ${name} gives an output of ${fV(target, 3)}: with these arms it can only reach ${fV(a, 3)} to ${fV(b, 3)}.`,
        [
          `Each half of the bridge is a voltage divider, so each output node sits somewhere between the two excitation corners. Changing one arm from almost 0 Ω to almost infinite moves only its own node, so the output can only sweep between two limits set by the other three arms and the ${excText}.`,
          { eq: kind === 'v' ? 'V_o = E × (R₁R₃ − R₂R₄) / ((R₁ + R₄)(R₂ + R₃))' : 'V_o = I × (R₁R₃ − R₂R₄) / (R₁ + R₂ + R₃ + R₄)' },
          `Here those limits are ${fV(a, 4)} and ${fV(b, 4)}${rl != null ? ` across the ${fR(rl, 3)} load` : ''}. To reach ${fV(target, 3)}, change another arm, raise the excitation, or ask for an output inside that range (0 V balances the bridge).`,
        ],
        { solveFor: s.solveFor },
      );
    }
    const cur = Number.isFinite(st[s.solveFor as ArmKey]) && (st[s.solveFor as ArmKey] as number) > 0 ? (st[s.solveFor as ArmKey] as number) : 1e3;
    const root = res.roots.reduce((p, x) => (Math.abs(Math.log(x / cur)) < Math.abs(Math.log(p / cur)) ? x : p));
    arms[solveIdx] = root;
    s[s.solveFor as ArmKey] = root;
  } else {
    throw new InputError(`Unknown solve-for choice "${String(s.solveFor)}".`, ['Click ◎ beside the output or one of the four arms to choose what to solve for.']);
  }

  const b = bridge(arms, kind, exc);
  const vL = loadedOut(b.vo, b.rOut, rl);
  const nl = nonlinearity(arms, kind, exc, active);
  const slope = dVo(arms, kind, exc, active);
  const loadK = rl == null ? 1 : rl / (rl + b.rOut);
  // slope of the loaded output (R_th also moves with the arm): central difference
  const h = arms[active] * 1e-6;
  const slopeL = (vLoad(withArm(arms, active, arms[active] + h), kind, exc, rl) - vLoad(withArm(arms, active, arms[active] - h), kind, exc, rl)) / (2 * h);
  const rBal = balanceValue(arms, active);
  const dev = arms[active] / rBal - 1;
  // load factor at the balance point: the same tangent line the graph draws
  const loadBal = rl == null ? 1 : rl / (rl + bridge(withArm(arms, active, rBal), kind, exc).rOut);
  const vBr = b.vBridge;

  const report: CalcReport = { ...emptyReport(ID), solveFor: s.solveFor };
  const it = (key: string, label: string, value: number | string | null, unit: string, display: string, extra: Partial<ResultItem> = {}): ResultItem => ({ key, label, value, unit, display, ...extra });
  const results: ResultItem[] = [];
  if (s.solveFor === 'vout') {
    results.push(it('vout', rl != null ? 'Output across load' : 'Output voltage', vL, 'V', fV(vL, 5), { symbol: 'V_o', solved: true, primary: true, note: `${mvPerV(vL / vBr)} of the bridge voltage` }));
  } else {
    const k = solveIdx;
    results.push(it(s.solveFor, `Arm ${ARM_SYM[k]}`, arms[k], 'Ω', fR(arms[k], 5), { symbol: ARM_SYM[k], solved: true, primary: true, note: s.vout === 0 ? 'balances the bridge' : `for ${fV(s.vout, 4)} out` }));
  }
  results.push(
    it('ratio', kind === 'v' ? 'Output per volt' : 'Output per ampere', vL / exc, kind === 'v' ? 'V/V' : 'Ω', kind === 'v' ? mvPerV(vL / exc) : si(vL / exc, 'V/A', 4), { primary: true, symbol: kind === 'v' ? 'V_o/E' : 'V_o/I', note: kind === 'i' ? `bridge voltage ${fV(vBr, 4)}` : undefined }),
    it('rOut', 'Output resistance', b.rOut, 'Ω', fR(b.rOut, 4), { primary: true, symbol: 'R_th', note: kind === 'v' ? 'R₁∥R₄ + R₂∥R₃' : '(R₁ + R₂)∥(R₃ + R₄)' }),
    it('eta', `Nonlinearity of ${ARM_SYM[active]}`, nl.eta, '', nl.eta == null ? 'at balance' : pct(nl.eta, 3), { primary: true, symbol: 'η', note: nl.eta == null ? '' : `vs the tangent at balance (${pct(dev, 2)} from ${fR(rBal, 4)})`, tone: nl.eta != null && Math.abs(nl.eta) > 0.01 ? 'warn' : '' }),
  );
  results.push(
    it('vo', 'Open-circuit output', b.vo, 'V', fV(b.vo, 5), { group: 'Bridge', symbol: 'V_o,oc' }),
    it('va', 'Node A voltage', b.va, 'V', fV(b.va, 5), { group: 'Bridge', symbol: 'V_A', note: 'above the − corner' }),
    it('vb', 'Node B voltage', b.vb, 'V', fV(b.vb, 5), { group: 'Bridge', symbol: 'V_B' }),
    it('vBridge', 'Bridge voltage', vBr, 'V', fV(vBr, 5), { group: 'Bridge', symbol: 'E', note: kind === 'i' ? 'I_ex × R_in' : undefined }),
    it('rIn', 'Input resistance', b.rIn, 'Ω', fR(b.rIn, 4), { group: 'Bridge', symbol: 'R_in', note: '(R₁ + R₄)∥(R₂ + R₃)' }),
    it('iBridge', 'Excitation current', b.iBridge, 'A', si(b.iBridge, 'A', 4), { group: 'Bridge', symbol: 'I' }),
    it('power', 'Bridge power', vBr * b.iBridge, 'W', si(vBr * b.iBridge, 'W', 3), { group: 'Bridge', symbol: 'P' }),
    it('balanceRatio', 'Balance ratio', (arms[0] * arms[2]) / (arms[1] * arms[3]), '', ((arms[0] * arms[2]) / (arms[1] * arms[3])).toPrecision(6), { group: 'Bridge', symbol: 'R₁R₃/R₂R₄', note: '1 at balance' }),
  );
  const pArm = [b.iLeft ** 2 * arms[0], b.iRight ** 2 * arms[1], b.iRight ** 2 * arms[2], b.iLeft ** 2 * arms[3]];
  const sg = `Sensor arm ${ARM_SYM[active]}`;
  results.push(
    it('rBal', 'Value for balance', rBal, 'Ω', fR(rBal, 5), { group: sg, symbol: `${ARM_SYM[active]},bal` }),
    it('dev', 'Change from balance', dev, '', pct(dev, 3), { group: sg, symbol: 'ΔR/R' }),
    it('slope', 'Sensitivity', slopeL, 'V/Ω', si(slopeL, 'V/Ω', 4), { group: sg, symbol: 'dV_o/dR', note: rl != null ? 'at the load' : 'open circuit' }),
    it('slopePct', 'Output per 1 % change', slopeL * arms[active] * 0.01, 'V', fV(slopeL * arms[active] * 0.01, 4), { group: sg, note: `${((slopeL * arms[active] * 0.01) / vBr * 1e3).toPrecision(4)} mV/V` }),
    it('vLin', 'Linear prediction', nl.vLin * loadBal, 'V', fV(nl.vLin * loadBal, 4), { group: sg, note: 'tangent at balance' }),
    it('pActive', 'Power in the arm', pArm[active], 'W', si(pArm[active], 'W', 3), { group: sg, symbol: 'P' }),
  );
  if (rl != null) {
    results.push(
      it('loadLoss', 'Loading loss', loadK - 1, '', pct(loadK - 1, 3), { group: 'Load', note: 'R_L/(R_L + R_th) − 1', tone: loadK < 0.99 ? 'warn' : '' }),
      it('iLoad', 'Load current', vL / rl, 'A', si(vL / rl, 'A', 3), { group: 'Load', symbol: 'I_L' }),
    );
  }
  let ro: ReturnType<typeof readout> | null = null;
  if (s.readout) {
    const bits = Math.round(num('ADC resolution', s.bits));
    const gain = num('Amplifier gain', s.gain);
    const vref = num('ADC reference', s.vref);
    ro = readout(vL, gain, vref, bits, s.adcRange === 'bi' ? 'bi' : 'uni');
    results.push(
      it('vAmp', 'Amplifier output', ro.vAmp, 'V', fV(ro.vAmp, 4), { group: 'Readout', symbol: 'G·V_o', tone: ro.clipped ? 'fail' : '' }),
      it('code', 'ADC code', ro.code, '', `${ro.code} (${hexCode(ro.code, bits)})`, { group: 'Readout', tone: ro.clipped ? 'fail' : '', note: ro.clipped ? 'clipped' : undefined }),
      it('lsbIn', 'LSB at the bridge', ro.lsbIn, 'V', fV(ro.lsbIn, 4), { group: 'Readout' }),
      it('ohmPerLsb', 'Resolution', Math.abs(ro.lsbIn / slopeL), 'Ω', `${fR(Math.abs(ro.lsbIn / slopeL), 4)} per LSB`, { group: 'Readout', note: `of ${ARM_SYM[active]} at this point` }),
    );
  }
  report.results = results;

  const w = report.warnings;
  if (rl != null && loadK < 0.99) w.push(`The load takes ${((1 - loadK) * 100).toFixed(1)} % of the output: the output resistance (${fR(b.rOut, 3)}) is not small next to the ${fR(rl, 3)} load. Use an amplifier with a higher input resistance (an in-amp has gigaohms), or lower the arm resistances.`);
  if (nl.eta != null && Math.abs(nl.eta) > 0.01) w.push(`The output is ${Math.abs(nl.eta * 100).toFixed(1)} % off the straight line through balance because the arm is ${pct(dev, 1)} from its balance value. ${kind === 'v' ? 'Constant-current excitation roughly halves this; ' : ''}a linear calibration over this range would be off by that much, so calibrate with the exact curve or use two active arms.`);
  const pMax = Math.max(...pArm);
  if (pMax > 0.25) w.push(`One arm dissipates ${si(pMax, 'W', 3)}: it will self-heat and drift. Lower the excitation or use higher arm resistances.`);
  if (ro?.clipped) w.push(`The amplified output (${fV(ro.vAmp, 3)}) is outside the ADC range, so the code is clipped. Lower the gain${s.adcRange === 'uni' && ro.vAmp < 0 ? ' or use a bipolar ADC range (the output is negative)' : ''}.`);
  report.notes.push('Arms are ideal resistors; the excitation source is ideal (no source resistance, no lead resistance). Nonlinearity is measured against the straight line through the balance point with the slope there (TN-507).');

  report.summary = `${kind === 'v' ? fV(exc, 3) : si(exc, 'A', 3)} excitation · V_o ${fV(vL, 4)} · R_th ${fR(b.rOut, 3)} · sensor ${ARM_SYM[active]} ${pct(dev, 2)} from balance`;
  report.details = { arms, kind, exc, ...b, vL, rBal, slope, slopeL, eta: nl.eta, vLin: nl.vLin, readout: ro };
  report.graphs = graphs(arms, kind, exc, rl, active, vL, b.rOut);
  report.tables = [table(arms, kind, exc, rl, active, s, ro != null)];
  return report;
}

function span(arms: Arms, active: number): [number, number] {
  const rBal = balanceValue(arms, active);
  const d = Math.abs(arms[active] / rBal - 1);
  const m = Math.min(0.95, Math.max(0.2, 1.3 * d));
  return [rBal * (1 - m), rBal * (1 + m)];
}

function graphs(arms: Arms, kind: ExcKind, exc: number, rl: number | null, active: number, vL: number, rOut: number): GraphSpec[] {
  const [lo, hi] = span(arms, active);
  const n = 161;
  const xs = Array.from({ length: n }, (_, i) => lo + ((hi - lo) * i) / (n - 1));
  const rBal = balanceValue(arms, active);
  const nl = nonlinearity(arms, kind, exc, active);
  const kL = (x: number) => (rl == null ? 1 : rl / (rl + bridge(withArm(arms, active, x), kind, exc).rOut));
  const sym = ARM_SYM[active];
  const out: GraphSpec = {
    id: 'output-vs-arm',
    title: `Output vs ${sym}`,
    x: { label: `Sensor arm ${sym}`, unit: 'Ω' },
    y: [{ id: 'v', label: rl != null ? 'Output across load' : 'Output voltage', unit: 'V' }],
    series: [
      { label: 'Exact', x: xs, y: xs.map((x) => vLoad(withArm(arms, active, x), kind, exc, rl)), axis: 'v', width: 2.2 },
      { label: 'Tangent at balance', x: xs, y: xs.map((x) => nl.slopeBal * (x - rBal) * kL(rBal)), axis: 'v', color: '#c47b17', width: 1.4, dash: [5, 3] },
    ],
    vlines: [{ value: rBal, label: 'balance', color: '#9a8f7a', dash: [3, 3] }],
    markers: [{ x: arms[active], y: vL, axis: 'v', label: si(vL, 'V', 3) }],
  };
  // Nonlinearity vs relative change, for both excitations (η does not depend on the excitation level)
  const ds = Array.from({ length: 161 }, (_, i) => -0.5 + i / 160);
  const eta = (k: ExcKind, d: number) => {
    const e = nonlinearity(withArm(arms, active, rBal * (1 + d)), k, 1, active).eta;
    return e == null ? 0 : e * 100;
  };
  const dNow = arms[active] / rBal - 1;
  const nlGraph: GraphSpec = {
    id: 'nonlinearity',
    title: 'Nonlinearity',
    subtitle: `${sym} changed from balance, other arms fixed`,
    x: { label: `Change of ${sym} from balance`, unit: '%' },
    y: [{ id: 'e', label: 'Nonlinearity η', unit: '%' }],
    series: [
      { label: 'Constant voltage', x: ds.map((d) => d * 100), y: ds.map((d) => eta('v', d)), axis: 'e', width: kind === 'v' ? 2.2 : 1.4, color: '#1f4e5f' },
      { label: 'Constant current', x: ds.map((d) => d * 100), y: ds.map((d) => eta('i', d)), axis: 'e', width: kind === 'i' ? 2.2 : 1.4, color: '#c47b17' },
    ],
    markers: Math.abs(dNow) <= 0.5 ? [{ x: dNow * 100, y: eta(kind, dNow), axis: 'e', label: `${eta(kind, dNow).toFixed(2)} %` }] : [],
  };
  const rls = Array.from({ length: 121 }, (_, i) => rOut * 10 ** (-2 + (6 * i) / 120));
  const vo = bridge(arms, kind, exc).vo;
  const loadGraph: GraphSpec = {
    id: 'output-vs-load',
    title: 'Output vs load',
    x: { label: 'Load resistance R_L', unit: 'Ω', log: true },
    y: [{ id: 'v', label: 'Output across load', unit: 'V', includeZero: true }],
    series: [{ label: 'V_o across R_L', x: rls, y: rls.map((r) => loadedOut(vo, rOut, r)), axis: 'v', width: 2.2 }],
    hlines: [{ value: vo, label: 'open circuit', axis: 'v', color: '#9a8f7a', dash: [3, 3] }],
    vlines: [{ value: rOut, label: 'R_th', color: '#9a8f7a', dash: [2, 3] }, ...(rl != null && rl >= rls[0] && rl <= rls[rls.length - 1] ? [{ value: rl, label: `R_L ${si(rl, 'Ω', 3)}`, color: '#1f4e5f' }] : [])],
  };
  return [out, nlGraph, loadGraph];
}

function table(arms: Arms, kind: ExcKind, exc: number, rl: number | null, active: number, s: WheatstoneState, withCode: boolean): TableSpec {
  const [lo, hi] = span(arms, active);
  const rows = Array.from({ length: 11 }, (_, i) => {
    const x = lo + ((hi - lo) * i) / 10;
    const a = withArm(arms, active, x);
    const v = vLoad(a, kind, exc, rl);
    const e = nonlinearity(a, kind, exc, active).eta;
    const row: Record<string, number | string | null> = { r: x, d: x / balanceValue(arms, active) - 1, v, eta: e };
    if (withCode) row.code = readout(v, s.gain, s.vref, Math.round(s.bits), s.adcRange === 'bi' ? 'bi' : 'uni').code;
    return row;
  });
  const sym = ARM_SYM[active];
  return {
    id: 'sweep',
    title: `Output as ${sym} changes`,
    columns: [
      { key: 'r', label: sym, unit: 'Ω' },
      { key: 'd', label: 'ΔR/R', unit: '%' },
      { key: 'v', label: rl != null ? 'V_o (loaded)' : 'V_o', unit: 'V' },
      { key: 'eta', label: 'η', unit: '%' },
      ...(withCode ? [{ key: 'code', label: 'ADC code' }] : []),
    ],
    rows,
    display: rows.map((r) => ({
      r: fR(r.r as number, 5),
      d: pct(r.d as number, 2),
      v: fV(r.v as number, 5),
      eta: r.eta == null ? '—' : pct(r.eta as number, 3),
      ...(withCode ? { code: String(r.code) } : {}),
    })),
    note: 'ΔR/R is measured from the value that balances the bridge with the other three arms as entered.',
  };
}

export const def: CalcDef<WheatstoneState> = {
  id: ID,
  version: '0.1.1',
  method:
    'Exact Kirchhoff solution of the four-arm bridge, V_o = E(R₁R₃ − R₂R₄)/((R₁+R₄)(R₂+R₃)) or I(R₁R₃ − R₂R₄)/ΣR, Thévenin output resistance and load; arm numbering and nonlinearity η = 1 − V_o/V_lin after Vishay Micro-Measurements TN-507-1; Pallás-Areny & Webster, Sensors and Signal Conditioning, §3.4. Arms solved by Brent inversion of the same forward equation.',
  fields,
  defaults,
  solve: {
    default: 'vout',
    analysis: 'vout',
    options: [
      { key: 'vout', label: 'Output from the four arms (analysis)' },
      { key: 'r1', label: 'R₁ for a target output (0 V = balance)' },
      { key: 'r2', label: 'R₂ for a target output' },
      { key: 'r3', label: 'R₃ for a target output' },
      { key: 'r4', label: 'R₄ for a target output' },
    ],
  },
  compute,
  examples: [
    { id: 'sensor', label: '1 kΩ bridge, sensor arm R₁ at +1 % (1.01 kΩ), 5 V', state: defaults() },
    { id: 'null', label: 'Classic null measurement: R₁ unknown, ratio arms 1 k / 10 k, R₃ = 4.7 kΩ (solve R₁ for 0 V)', state: { ...defaults(), solveFor: 'r1', r1: 470, r1Unit: 'Ω', r2: 1e3, r3: 4.7e3, r4: 10e3, vout: 0 } },
    { id: 'pt1000', label: 'Pt1000 in R₁ near 100 °C (1385 Ω) with 1 kΩ arms at 3.3 V: 16 % nonlinear', state: { ...defaults(), r1: 1385, vex: 3.3 } },
    { id: 'tn507', label: 'TN-507 case 1: 120 Ω gauge at 15 000 µε, GF 2 (R₁ = 123.6 Ω)', state: { ...defaults(), r1: 123.6, r1Unit: 'Ω', r2: 120, r2Unit: 'Ω', r3: 120, r3Unit: 'Ω', r4: 120, r4Unit: 'Ω', vex: 5 } },
    { id: 'current', label: 'Same gauge with 10 mA constant current (half the nonlinearity)', state: { ...defaults(), r1: 123.6, r1Unit: 'Ω', r2: 120, r2Unit: 'Ω', r3: 120, r3Unit: 'Ω', r4: 120, r4Unit: 'Ω', excKind: 'i', iex: 10e-3 } },
    { id: 'ntc-adc', label: '10 kΩ NTC in R₄ into a 20 kΩ load, gain 10, 12-bit ADC (bipolar)', state: { ...defaults(), r1: 10e3, r2: 10e3, r3: 10e3, r4: 6.53e3, active: 3, vex: 3.3, rl: 20e3, readout: true, gain: 10, vref: 3.3, bits: 12, adcRange: 'bi' } },
  ],
};
