/** RS-485 termination — calculator definition (inputs, solve-for, report). DOM-free. */

import type { CalcDef, CalcReport, GraphSpec, ResultItem, TableSpec } from '@/core/calc/types';
import { type ErrorDetailItem, InputError, emptyReport, errorReport, failReport } from '@/core/calc/types';
import { eValues } from '@/core/eseries';
import type { FieldSpec } from '@/core/form/form';
import { si } from '@/core/units';
import { U_CAP, U_LEN, U_OHM, withDefault } from '@/core/unitsets';
import {
  C0, LEN_DC, R_LOAD_STD, UL_FAILSAFE, UL_STD, V_TH, ctAc, delay, lenForRate, maxNodes, nodeSpacing, pAc, rDriver, rDriverEdge, rEq, rateMaxAc, rbFor, rbTi, stubMax, vabOf,
  type Termination,
} from './model';

export const ID = 'protocol/rs485-termination';

export interface Rs485State {
  solveFor: 'vab' | 'rb';
  cable: string;
  z0: number;
  vf: number;
  cpm: number;
  cpmUnit: string;
  len: number;
  lenUnit: string;
  rate: number;
  rateUnit: string;
  term: Termination;
  rt: number;
  rtUnit: string;
  vbus: number;
  vab: number;
  rb: number;
  rbUnit: string;
  nodes: number;
  ul: number;
  vod: number;
  tr: number;
  trUnit: string;
  cl: number;
  clUnit: string;
}

/** Cable presets: Z₀, velocity factor, capacitance per metre (manufacturer data, SLLA272 fig. 5-1 for the Belden). */
export const CABLES: Record<string, { z0: number; vf: number; cpm: number } | null> = {
  Custom: null,
  'Belden 3109A (120 Ω, 22 AWG UTP)': { z0: 120, vf: 0.78, cpm: 11e-12 / 0.3048 },
};

const U_LEN_BUS: Record<string, number> = { ...withDefault(U_LEN, 'm'), km: 1e3 };
const U_RATE: Record<string, number> = { 'kbit/s': 1e3, 'Mbit/s': 1e6, 'bit/s': 1 };
const U_TR: Record<string, number> = { ns: 1e-9, 'µs': 1e-6 };
const U_CPM: Record<string, number> = { 'pF/m': 1e-12, 'pF/ft': 1e-12 / 0.3048 };
const U_RB: Record<string, number> = { 'Ω': 1, 'kΩ': 1e3, 'MΩ': 1e6 };

export const defaults = (): Rs485State => ({
  solveFor: 'rb',
  cable: 'Belden 3109A (120 Ω, 22 AWG UTP)',
  z0: 120,
  vf: 0.78,
  cpm: 11e-12 / 0.3048,
  cpmUnit: 'pF/m',
  len: 300,
  lenUnit: 'm',
  rate: 115_200,
  rateUnit: 'kbit/s',
  term: 'parallel',
  rt: 120,
  rtUnit: 'Ω',
  vbus: 4.75,
  vab: 0.25,
  rb: 560,
  rbUnit: 'Ω',
  nodes: 32,
  ul: 0.125,
  vod: 2,
  tr: 100e-9,
  trUnit: 'ns',
  cl: 20e-12,
  clUnit: 'pF',
});

/** Field limits; the bias-resistor range also bounds the solved value. */
const LIM = { rb: [1, 1e7], vab: [1e-6, 100] } as const;

/*
 * Mode-switch harness (2026-11-30, 1353 actions): medium "error-after-edit" flags come only from typed extremes, and
 * are the intended errors: an idle-voltage target at its 1 µV minimum needs a 141 MΩ bias resistor (beyond the 10 MΩ
 * field), a 100 V target exceeds the bias supply, and ÷10 on the node count is not a whole number. "Unreadable" (low)
 * only appears when the user picks mm for a 300 m bus.
 */

const fields: FieldSpec[] = [
  {
    kind: 'section',
    title: 'Cable',
    fields: [
      {
        kind: 'select',
        key: 'cable',
        label: 'Cable',
        options: Object.keys(CABLES),
        apply: (v, s) => {
          const c = CABLES[v];
          if (c) Object.assign(s, c);
        },
        help: 'Fills Z₀, velocity factor and capacitance from the cable data sheet. Editing any of them selects Custom.',
      },
      { kind: 'number', key: 'z0', symbol: 'Z₀', label: 'Characteristic imp.', unit: 'Ω', min: 20, max: 300, help: 'Differential characteristic impedance of the pair: 120 Ω for RS-485 cable, 100 Ω for Cat 5e.', limitNote: 'Twisted pairs and ribbon cable lie between about 50 Ω and 200 Ω; a value far outside is almost certainly a typo.' },
      { kind: 'number', key: 'vf', symbol: 'v', label: 'Velocity factor', min: 0.4, max: 1, help: 'Signal speed as a fraction of the speed of light: 0.66–0.8 for twisted pair (1.3 ns/ft is 0.78).', limitNote: 'Nothing travels faster than light (1), and no cable insulation slows a signal below about 0.4 c.' },
      { kind: 'number', key: 'cpm', symbol: 'C′', label: 'Capacitance', units: U_CPM, unitKey: 'cpmUnit', min: 1e-12, max: 500e-12, help: 'Capacitance between the two wires per unit length (40 pF/m low-capacitance UTP to 70 pF/m backplanes). Sets the minimum node spacing.' },
      { kind: 'number', key: 'len', symbol: 'L', label: 'Bus length', units: U_LEN_BUS, unitKey: 'lenUnit', min: 0.1, max: 1e4, help: 'Trunk length from one termination to the other.', limitNote: 'RS-485 runs reach about 1.2 km; 10 km is far beyond any RS-485 bus.' },
      { kind: 'number', key: 'rate', symbol: 'f_bit', label: 'Data rate', units: U_RATE, unitKey: 'rateUnit', min: 100, max: 100e6, help: 'Signalling rate in bit/s (baud for UART framing).' },
    ],
  },
  {
    kind: 'section',
    title: 'Termination and bias',
    fields: [
      {
        kind: 'select',
        key: 'term',
        label: 'Termination',
        options: [
          { value: 'parallel', label: 'Parallel R_T at both ends' },
          { value: 'ac', label: 'AC (R_T + C_T) at both ends' },
        ],
        help: 'Parallel: a resistor equal to Z₀ across A–B at each cable end. AC: the same resistor in series with a capacitor, which blocks the DC current (less power, lower maximum rate).',
      },
      { kind: 'number', key: 'rt', symbol: 'R_T', label: 'Termination resistor', units: U_OHM, unitKey: 'rtUnit', min: 10, max: 1e4, help: 'One at each end of the trunk, equal to Z₀ (120 Ω).' },
      { kind: 'number', key: 'vbus', symbol: 'V_bus', label: 'Bias supply (min)', unit: 'V', min: 0.5, max: 15, help: 'Lowest supply of the bias network: 4.75 V for 5 V − 5 %, 3.135 V for 3.3 V − 5 %.' },
      { kind: 'number', key: 'vab', symbol: 'V_AB', label: 'Idle bus voltage', unit: 'V', solvable: true, min: LIM.vab[0], max: LIM.vab[1], help: 'Differential voltage on the idle bus. As a target: 200 mV receiver threshold plus the noise margin you want (250 mV in TI’s example). Solved: what the bias resistors give.' },
      { kind: 'number', key: 'rb', symbol: 'R_B', label: 'Bias resistors', units: U_RB, unitKey: 'rbUnit', solvable: true, min: LIM.rb[0], max: LIM.rb[1], help: 'Pull-up on A to V_bus and pull-down on B to ground, both this value, at one point of the bus. Solved: the largest value that keeps the idle bus at V_AB.' },
    ],
  },
  {
    kind: 'section',
    title: 'Nodes and driver',
    fields: [
      { kind: 'number', key: 'nodes', symbol: 'N', label: 'Transceivers', integer: true, min: 1, max: 1000, help: 'Number of transceivers on the bus, including the master.' },
      {
        kind: 'select',
        key: 'ul',
        label: 'Load per transceiver',
        options: [
          { value: 1, label: '1 UL (standard)' },
          { value: 0.5, label: '1/2 UL' },
          { value: 0.25, label: '1/4 UL' },
          { value: 0.125, label: '1/8 UL' },
        ],
        help: 'Unit loads per transceiver from its data sheet (1 UL ≈ 12 kΩ). 1/8-UL parts allow 256 nodes without fail-safe bias.',
      },
      { kind: 'number', key: 'vod', symbol: 'V_OD', label: 'Driver output', unit: 'V', min: 0.1, max: 12, help: 'Differential driver output into the bus (data sheet, at the load computed here): about 2 V for a 5 V part into 54 Ω. Sets the termination power.' },
      { kind: 'number', key: 'tr', symbol: 't_r', label: 'Driver rise time', units: U_TR, unitKey: 'trUnit', min: 1e-10, max: 1e-4, help: '10–90 % rise time of the driver (data sheet). Slow, slew-limited drivers allow longer stubs.' },
      { kind: 'number', key: 'cl', symbol: 'C_L', label: 'Node capacitance', units: U_CAP, unitKey: 'clUnit', min: 1e-13, max: 1e-8, help: 'Lumped capacitance of one node: transceiver pins (≈ 7 pF at 5 V, 16 pF at 3 V), traces, connector, TVS.' },
    ],
  },
];

const fR = (r: number) => si(r, 'Ω', 4);
const fV = (v: number) => si(v, 'V', 4);
const fLen = (m: number) => si(m, 'm', 3);
const ulTxt = (u: number) => (u === 1 ? '1 UL' : `1/${Math.round(1 / u)} UL`);

const need = (ok: boolean, msg: string, ...detail: ErrorDetailItem[]) => {
  if (!ok) throw new InputError(msg, detail);
};
function finite(name: string, v: unknown): number {
  if (typeof v !== 'number' || !Number.isFinite(v)) throw new InputError(`${name} is not a number.`, [`${name} needs a finite number in the unit shown beside the box.`]);
  return v;
}

const DIVIDER =
  'On an idle bus no driver is active, so the bias resistors and the bus form a divider: the supply pulls line A up through one bias resistor, line B is pulled down through the other, and the DC load between A and B (both terminations in parallel and the receivers) sits in the middle:';
const DIV_EQ = { eq: 'V_AB = V_bus × R_eq / (2·R_B + R_eq)' };

export function compute(st: Rs485State): CalcReport {
  try {
    return run(st);
  } catch (e) {
    return { ...errorReport(ID, e), solveFor: st.solveFor };
  }
}

function run(st: Rs485State): CalcReport {
  const s: Rs485State = { ...st };
  for (const [k, n] of [['z0', 'Characteristic impedance'], ['vf', 'Velocity factor'], ['len', 'Bus length'], ['rate', 'Data rate'], ['rt', 'Termination resistor'], ['vbus', 'Bias supply'], ['vod', 'Driver output'], ['tr', 'Driver rise time'], ['cl', 'Node capacitance'], ['cpm', 'Capacitance']] as const) {
    need(finite(n, s[k]) > 0, `${n} must be more than 0.`, 'This value describes a physical part of the bus (a cable property, a resistor, a supply or a driver figure), and none of them can be zero or negative. Enter the value from the cable or transceiver data sheet.');
  }
  need(finite('Transceivers', s.nodes) >= 1 && Number.isInteger(s.nodes), 'Transceivers must be a whole number of at least 1.', 'Count every transceiver on the bus, the master included.');
  need([1, 0.5, 0.25, 0.125].includes(Number(s.ul)), 'Load per transceiver must be 1, 1/2, 1/4 or 1/8 unit load.', 'Transceiver data sheets give their input load as a fraction of the standard unit load (12 kΩ). Pick the value from the data sheet.');
  s.ul = Number(s.ul);
  const ulTot = s.nodes * s.ul;
  const req = rEq(s.term, s.rt, ulTot);

  if (s.solveFor === 'rb') {
    need(finite('Idle bus voltage', s.vab) > 0, 'Idle bus voltage must be more than 0.', 'The idle bus voltage is the differential voltage the bias network must hold between A and B: at least the 200 mV receiver threshold.');
    if (s.vab >= s.vbus)
      return failReport(
        ID,
        `The idle bus voltage (${fV(s.vab)}) must be lower than the bias supply (${fV(s.vbus)}).`,
        [DIVIDER, DIV_EQ, 'Even with bias resistors of 0 Ω the divider can only pass the full supply to the bus, so the idle voltage is always a fraction of the supply.', `Ask for an idle voltage well below ${fV(s.vbus)} (250–300 mV is plenty: 200 mV threshold plus noise margin), or raise the bias supply.`],
        { solveFor: s.solveFor },
      );
    s.rb = rbFor(s.vbus, s.vab, req);
  } else {
    need(finite('Bias resistors', s.rb) > 0, 'Bias resistors must be more than 0 Ω.', 'Each bias resistor connects one bus line to the supply or ground. At 0 Ω the lines would be shorted to the supply rails, and no driver could move them.');
    s.vab = vabOf(s.vbus, s.rb, req);
  }
  return report(s, ulTot, req);
}

function report(s: Rs485State, ulTot: number, req: number): CalcReport {
  const rep: CalcReport = { ...emptyReport(ID), solveFor: s.solveFor };
  const td = delay(s.len, s.vf);
  // the driver's load is what each edge sees (R_T at both ends even with AC termination); the DC load only matters at idle
  const rDrv = rDriverEdge(s.rt, ulTot, s.rb);
  const rDrvDc = rDriver(s.term, s.rt, ulTot, s.rb);
  const iBias = s.vbus / (2 * s.rb + req);
  const nMax = maxNodes(s.ul);
  const lMax = lenForRate(s.rate);
  const stub = stubMax(s.tr, s.vf);
  const dMin = nodeSpacing(s.cl, s.cpm);
  const gamma = (s.rt - s.z0) / (s.rt + s.z0);
  const ac = s.term === 'ac';
  const ct = ctAc(td, s.z0);
  const ctE = eValues('E12', ct / 20, ct * 1.0000001).filter((c) => c <= ct * (1 + 1e-9)).pop() ?? ct;
  const rateMax = rateMaxAc(s.rt, ctE);
  const pRt = ac ? pAc(ctE, s.vod, s.rate) : (s.vod * s.vod) / s.rt;
  const iDrv = s.vod / rDrv;
  const it = (key: string, label: string, value: number, unit: string, display: string, x: Partial<ResultItem> = {}): ResultItem => ({ key, label, value, unit, display, ...x });
  const solved = s.solveFor;
  const vabTone = s.vab < V_TH ? 'fail' : s.vab < V_TH + 0.03 ? 'warn' : 'pass';

  const prim: ResultItem[] = [];
  if (solved === 'rb') prim.push(it('rb', 'Bias resistors', s.rb, 'Ω', fR(s.rb), { symbol: 'R_B', solved: true, primary: true, note: `largest value for V_AB = ${fV(s.vab)} · use ${fR(eDown(s.rb))} (E24, below)` }));
  prim.push(it('vab', 'Idle bus voltage', s.vab, 'V', fV(s.vab), { symbol: 'V_AB', solved: solved === 'vab', primary: true, tone: vabTone, note: s.vab >= V_TH ? `${si(s.vab - V_TH, 'V', 3)} above the 200 mV threshold` : 'below the 200 mV receiver threshold' }));
  if (solved === 'vab') prim.push(it('rbIn', 'Bias resistors', s.rb, 'Ω', fR(s.rb), { symbol: 'R_B', primary: true, note: `idle bias current ${si(iBias, 'A', 3)}` }));
  prim.push(it('rdrv', 'Load on the driver', rDrv, 'Ω', fR(rDrv), { symbol: 'R_L', primary: true, tone: rDrv < R_LOAD_STD ? 'warn' : '', note: `${ac ? 'on edges: ' : ''}R_T/2 ∥ ${ulTot.toPrecision(3)} UL ∥ 2·R_B · spec load 54 Ω` }));
  prim.push(it('nmax', 'Maximum transceivers', nMax, '', `${nMax}`, { symbol: 'N_max', primary: true, tone: s.nodes > nMax ? 'fail' : '', note: `(32 − 20 UL bias)/${ulTxt(s.ul)} · ${s.nodes} fitted` }));

  const sec: ResultItem[] = [
    it('req', 'Idle DC load A–B', req, 'Ω', fR(req), { symbol: 'R_eq', group: 'Bias', note: ac ? 'unit loads only (C_T blocks DC)' : 'R_T/2 ∥ unit loads' }),
    it('ibias', 'Idle bias current', iBias, 'A', si(iBias, 'A', 3), { symbol: 'I_B', group: 'Bias', note: `${si(iBias * s.vbus, 'W', 3)} from the bias supply` }),
    it('ultot', 'Bus loading', ulTot, 'UL', `${+ulTot.toPrecision(4)} UL + ${UL_FAILSAFE} UL bias`, { symbol: 'UL', group: 'Bias', tone: ulTot + UL_FAILSAFE > UL_STD ? 'fail' : '', note: `standard driver: ${UL_STD} UL` }),
    it('gamma', 'Termination mismatch', gamma, '', `Γ = ${gamma.toFixed(3)}`, { symbol: 'Γ', group: 'Termination', tone: Math.abs(gamma) > 0.1 ? 'warn' : '', note: `(R_T − Z₀)/(R_T + Z₀), Z₀ = ${fR(s.z0)}` }),
    it('prt', ac ? 'Power per AC termination' : 'Power per terminator', pRt, 'W', si(pRt, 'W', 3), { symbol: 'P_T', group: 'Termination', note: ac ? `≈ 2·C_T·V_OD²·f_bit (one edge per bit)` : `V_OD²/R_T while a driver is on` }),
    it('idrv', ac ? 'Driver current on edges' : 'Driver current', iDrv, 'A', si(iDrv, 'A', 3), { symbol: 'I_OD', group: 'Termination', note: ac ? `V_OD/R_L while C_T charges; ${si(s.vod / rDrvDc, 'A', 3)} once it has (DC load ${fR(rDrvDc)})` : `V_OD/R_L at ${fV(s.vod)}` }),
    it('td', 'Cable delay (one way)', td, 's', si(td, 's', 3), { symbol: 't_d', group: 'Cable', note: `round trip ${si(2 * td, 's', 3)} · ${si(td / s.len, 's', 3)}/m` }),
    it('lmax', 'Length for this rate', lMax, 'm', fLen(lMax), { symbol: 'L_max', group: 'Cable', tone: s.len > lMax ? 'warn' : '', note: lMax >= LEN_DC ? 'DC-loss limit (≈ 1200 m)' : 'L·f_bit < 10⁷ m·bit/s (rule of thumb)' }),
    it('stub', 'Maximum stub length', stub, 'm', fLen(stub), { symbol: 'L_stub', group: 'Cable', note: `t_r·v·c/10 at t_r = ${si(s.tr, 's', 3)}` }),
    it('dmin', 'Minimum node spacing', dMin, 'm', fLen(dMin), { symbol: 'd_min', group: 'Cable', note: s.nodes > 1 ? `C_L/(5.25·C′) · average spacing ${fLen(s.len / (s.nodes - 1))}` : 'C_L/(5.25·C′)' }),
  ];
  if (!ac) sec.splice(2, 0, it('rbTi', 'R_B by SLLA272 eq. 2', rbTi(s.vbus, s.vab, s.z0), 'Ω', fR(rbTi(s.vbus, s.vab, s.z0)), { group: 'Bias', note: '32 UL, R_T = Z₀, R_eq left out of the divider' }));
  if (ac) {
    sec.push(it('ct', 'AC termination capacitor', ct, 'F', si(ct, 'F', 4), { symbol: 'C_T', group: 'AC termination', note: `round-trip delay/Z₀ · use ${si(ctE, 'F', 2)} (E12, below)` }));
    sec.push(it('ratemax', 'Highest rate with C_T', rateMax, 'bit/s', si(rateMax, 'bit/s', 3), { symbol: 'f_max', group: 'AC termination', tone: s.rate > rateMax ? 'fail' : '', note: `R_T·C_T = ${si(s.rt * ctE, 's', 3)} ≤ 10 % of a bit` }));
  }
  rep.results = [...prim, ...sec];
  rep.status = s.vab >= V_TH ? { text: 'IDLE BUS DEFINED', tone: 'pass' } : { text: 'IDLE BUS UNDEFINED', tone: 'fail' };
  rep.summary = `${s.nodes} × ${ulTxt(s.ul)} on ${fLen(s.len)} of ${fR(s.z0)} cable · ${ac ? 'AC' : 'parallel'} ${fR(s.rt)} at both ends · ${si(s.rate, 'bit/s', 3)}`;

  // ── warnings
  if (s.vab < V_TH) rep.warnings.push(`The idle bus sits at ${fV(s.vab)}, inside the ±200 mV band where receivers may output either state: use bias resistors of ${fR(rbFor(s.vbus, 0.25, req))} or less for 250 mV.`);
  else if (solved === 'rb' && s.vab < V_TH + 0.03) rep.warnings.push(`A target of ${fV(s.vab)} leaves almost no margin over the 200 mV threshold for noise: aim for 250 mV or more.`);
  if (rDrv < R_LOAD_STD) rep.warnings.push(`The driver sees ${fR(rDrv)}, less than the 54 Ω the standard guarantees 1.5 V into: check the driver’s output at this load, or use larger bias resistors and fewer unit loads.`);
  if (s.nodes > nMax) rep.warnings.push(`${s.nodes} transceivers of ${ulTxt(s.ul)} plus the 20 UL of the fail-safe network exceed the 32 UL a standard driver can drive: at most ${nMax}. Use lower-UL transceivers (1/8 UL) or a repeater.`);
  if (s.len > LEN_DC) rep.warnings.push(`${fLen(s.len)} is beyond the ≈ 1200 m where the resistance of a 22 AWG pair equals the termination and halves the signal: use a repeater or thicker cable.`);
  else if (s.len > lMax) rep.notes.push(`${fLen(s.len)} is longer than TI’s conservative rule of thumb allows at ${si(s.rate, 'bit/s', 3)} (length × rate < 10⁷ m·bit/s → ${fLen(lMax)}); good cable usually does better, so check its attenuation and the receiver jitter at this rate.`);
  if (Math.abs(gamma) > 0.1) rep.warnings.push(`R_T = ${fR(s.rt)} on ${fR(s.z0)} cable reflects ${Math.abs(100 * gamma).toFixed(0)} % of each edge: use a terminator equal to Z₀.`);
  if (ac && s.rate > rateMax) rep.warnings.push(`AC termination: R_T·C_T = ${si(s.rt * ctE, 's', 3)} is more than 10 % of the ${si(1 / s.rate, 's', 3)} bit, so the capacitor filters the data. Use parallel termination above ${si(rateMax, 'bit/s', 3)}.`);
  if (s.rate > 10e6) rep.warnings.push('Above 10 Mbit/s the standard no longer applies; only fast transceivers specified for this rate (up to about 50 Mbit/s) will work, over a few metres.');
  if (s.nodes > 1 && s.len / (s.nodes - 1) < dMin) rep.warnings.push(`Nodes closer than ${fLen(dMin)} lower the loaded bus impedance below 0.4·Z₀: spread them out or reduce node capacitance.`);
  rep.notes.push('Bias network at one point only (usually the master): a second set halves R_B in effect and loads the bus twice.');
  rep.notes.push(`Unit-load model: ${ulTot.toPrecision(3)} UL ≈ ${fR((2 * 12e3) / ulTot)} between A and B. Real receivers bias their inputs internally, so the idle voltage is a few percent off; measure if the margin is thin.`);
  if (ac) rep.notes.push('C_T is rounded down to E12 because AN-903 sets C_T ≤ round-trip delay/Z₀; a much smaller capacitor charges before the edge has passed and terminates it less well.');
  if (ac) rep.notes.push('With AC termination the idle bus carries no current through R_T, so much larger bias resistors hold V_AB and the driver dissipates only on edges.');

  rep.tables = [biasTable(s, req)];
  rep.graphs = graphs(s, req, ulTot, lMax);
  rep.details = { req, rDrv, rDrvDc, iBias, td, ct, ctE, rateMax, stub, dMin, lMax, nMax, gamma };
  return rep;
}

/** Nearest E24 value at or below x (the safe side for a bias resistor). */
function eDown(x: number): number {
  const v = eValues('E24', x / 2, x * 1.0000001).filter((r) => r <= x * (1 + 1e-9));
  return v.length ? v[v.length - 1] : x;
}

function biasTable(s: Rs485State, req: number): TableSpec {
  const base = eDown(s.rb);
  const all = eValues('E24', base / 3, base * 3.1);
  const i0 = all.findIndex((r) => Math.abs(r - base) < base * 1e-9);
  const pick = all.slice(Math.max(0, i0 - 3), i0 + 4);
  const target = s.solveFor === 'rb' ? s.vab : Math.max(V_TH + 0.05, 0.25);
  const rows = pick.map((r) => ({ rb: r, vab: vabOf(s.vbus, r, req), ib: s.vbus / (2 * r + req) }));
  return {
    id: 'bias',
    title: 'E24 bias resistors',
    columns: [
      { key: 'rb', label: 'R_B', unit: 'Ω' },
      { key: 'vab', label: 'V_AB', unit: 'V' },
      { key: 'ib', label: 'Idle current', unit: 'A' },
    ],
    rows,
    display: rows.map((r) => ({ rb: fR(r.rb), vab: fV(r.vab), ib: si(r.ib, 'A', 3) })),
    rowTones: rows.map((r) => (r.vab >= target ? 'pass' : r.vab >= V_TH ? 'warn' : 'fail')),
    note: `At V_bus = ${fV(s.vbus)} with R_eq = ${fR(req)}. Green: V_AB ≥ ${fV(target)}; yellow: above the 200 mV threshold but below that; red: below 200 mV.`,
  };
}

const logspace = (a: number, b: number, n: number) => Array.from({ length: n }, (_, i) => a * (b / a) ** (i / (n - 1)));

function graphs(s: Rs485State, req: number, ulTot: number, lMax: number): GraphSpec[] {
  const rbs = logspace(Math.min(50, s.rb / 3), Math.max(50e3, s.rb * 3), 140);
  const other: Termination = s.term === 'parallel' ? 'ac' : 'parallel';
  const reqO = rEq(other, s.rt, ulTot);
  const rates = logspace(1e3, 50e6, 140);
  return [
    {
      id: 'vab-vs-rb',
      title: 'Idle bus voltage vs bias resistors',
      subtitle: `V_bus = ${fV(s.vbus)}, ${s.nodes} × ${ulTxt(s.ul)}`,
      x: { label: 'Bias resistors R_B', unit: 'Ω', log: true },
      y: [{ id: 'v', label: 'Idle differential voltage V_AB', unit: 'V', log: true }],
      series: [
        { label: s.term === 'parallel' ? 'parallel R_T' : 'AC termination', x: rbs, y: rbs.map((r) => vabOf(s.vbus, r, req)), axis: 'v', width: 2.4 },
        { label: other === 'parallel' ? 'parallel R_T' : 'AC termination', x: rbs, y: rbs.map((r) => vabOf(s.vbus, r, reqO)), axis: 'v', width: 1.2, dash: [5, 3], color: '#9a8f7a' },
      ],
      hlines: [{ value: V_TH, label: '200 mV threshold', axis: 'v', color: '#8b1e1e', dash: [6, 4] }],
      vlines: [{ value: s.rb, label: `R_B = ${si(s.rb, 'Ω', 3)}`, color: '#9a8f7a' }],
      markers: [{ x: s.rb, y: s.vab, axis: 'v', label: fV(s.vab) }],
    },
    {
      id: 'len-vs-rate',
      title: 'Bus length vs data rate',
      subtitle: 'TI SLLA272 rule of thumb: L·f_bit < 10⁷, ≈ 1200 m DC limit',
      x: { label: 'Data rate', unit: 'bit/s', log: true },
      y: [{ id: 'l', label: 'Recommended maximum length', unit: 'm', log: true }],
      series: [{ label: 'L_max', x: rates, y: rates.map(lenForRate), axis: 'l', width: 2.2 }],
      vlines: [{ value: 10e6, label: '10 Mbit/s', color: '#8b1e1e' }],
      markers: [{ x: s.rate, y: s.len, axis: 'l', label: `${fLen(s.len)}${s.len > lMax ? ' (too long)' : ''}` }],
      legend: 'below',
    },
  ];
}

export const def: CalcDef<Rs485State> = {
  id: ID,
  version: '0.1.1',
  method:
    'Idle-bus fail-safe divider V_AB = V_bus·R_eq/(2R_B + R_eq), with R_eq = terminations ∥ unit loads (24 kΩ/UL across A–B), solved exactly for R_B; compared with TI SLLA272 eq. 2. RT = Z₀ (TIA/EIA-485-A), N = (32 − 20)/UL (SLLA272 eq. 3), stub ≤ t_r·v·c/10 (eq. 1), node spacing C_L/(5.25C′) (eq. 4), L·f < 10⁷ and 1200 m (§9); AC termination C_T = 2t_d/Z₀ and R_T·C_T ≤ 0.1 bit (TI AN-903).',
  fields,
  defaults,
  solve: {
    default: 'rb',
    analysis: 'vab',
    options: [
      { key: 'vab', label: 'Idle bus voltage from the bias resistors (analysis)' },
      { key: 'rb', label: 'Bias resistors for an idle bus voltage' },
    ],
  },
  compute,
  sync: (s) => {
    const c = CABLES[s.cable];
    if (c && (Math.abs(c.z0 - s.z0) > 1e-9 || Math.abs(c.vf - s.vf) > 1e-9 || Math.abs(c.cpm - s.cpm) > 1e-18)) s.cable = 'Custom';
    if (!(s.cable in CABLES)) s.cable = 'Custom';
  },
  examples: [
    { id: 'default', label: '32 × 1/8-UL nodes, 300 m, 115.2 kbit/s: bias resistors for 250 mV', state: defaults() },
    { id: 'ti-slla272', label: 'TI SLLA272 example: 4.75 V bias, 250 mV, 32 UL, 120 Ω', state: { ...defaults(), solveFor: 'rb', vbus: 4.75, vab: 0.25, nodes: 32, ul: 1, len: 300, rate: 115_200 } },
    { id: 'modbus-33v', label: 'Modbus RTU at 3.3 V: 680 Ω bias, 1 km at 19.2 kbit/s', state: { ...defaults(), solveFor: 'vab', vbus: 3.135, rb: 680, len: 1000, rate: 19_200, rateUnit: 'kbit/s', nodes: 16, ul: 0.25 } },
    { id: 'ac-term', label: 'AN-903 AC termination: 100 ft of 100 Ω cable, 1.7 ns/ft', state: { ...defaults(), solveFor: 'vab', cable: 'Custom', z0: 100, vf: 0.3048 / (1.7e-9 * C0), len: 30.48, lenUnit: 'ft', rt: 100, term: 'ac', rate: 250e3, rb: 4.7e3, rbUnit: 'kΩ', nodes: 8, ul: 1 } },
    { id: 'weak-bias', label: 'Too weak: 4.7 kΩ bias with parallel termination (undefined idle bus)', state: { ...defaults(), solveFor: 'vab', rb: 4700, rbUnit: 'kΩ' } },
    { id: 'fast', label: '10 Mbit/s over 100 m: length and stub limits', state: { ...defaults(), solveFor: 'rb', rate: 10e6, rateUnit: 'Mbit/s', len: 100, tr: 15e-9, nodes: 8, ul: 0.125 } },
  ],
};
