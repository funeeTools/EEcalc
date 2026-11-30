/** 4–20 mA Transmitter Loop — calculator definition (scaling, loop voltage budget, NAMUR NE 43, readout, transmitter power). DOM-free. */

import type { CalcDef, CalcReport, GraphSpec, ResultItem, TableSpec } from '@/core/calc/types';
import { InputError, failReport } from '@/core/calc/types';
import type { FieldSpec } from '@/core/form/form';
import { si } from '@/core/units';
import { U_OHM } from '@/core/unitsets';
import { type Loop, type Scale, NE43, ZONE_TEXT, awgOhmPerM, currentOf, lenMax, mm2OhmPerM, ne43Zone, pvOf, rCable, rLoop, rLoopMax, vTx, vsMin } from './model';

export type LoopSolve = 'iLoop' | 'pv' | 'vs' | 'len';
type Gauge = 'awg24' | 'awg22' | 'awg20' | 'awg18' | 'awg16' | 'awg14' | 'mm05' | 'mm075' | 'mm1' | 'mm15' | 'custom';

export interface LoopState {
  solveFor: LoopSolve;
  pvUnit: string;
  pvLo: number;
  pvHi: number;
  iLo: number;
  iLoUnit: string;
  iHi: number;
  iHiUnit: string;
  pv: number;
  iLoop: number;
  iLoopUnit: string;
  vs: number;
  vtxMin: number;
  iMax: number;
  iMaxUnit: string;
  gauge: Gauge;
  rWire: number;
  rWireUnit: string;
  len: number;
  lenUnit: string;
  rSense: number;
  rSenseUnit: string;
  rBarrier: number;
  rBarrierUnit: string;
  rOther: number;
  rOtherUnit: string;
  vOther: number;
  adcVref: number;
  adcBits: number;
  iMinTx: number;
  iMinTxUnit: string;
  vReg: number;
}

const ID = 'sensor/4-20ma-transmitter';
const GAUGE: Record<Exclude<Gauge, 'custom'>, number> = {
  awg24: awgOhmPerM(24), awg22: awgOhmPerM(22), awg20: awgOhmPerM(20), awg18: awgOhmPerM(18), awg16: awgOhmPerM(16), awg14: awgOhmPerM(14),
  mm05: mm2OhmPerM(0.5), mm075: mm2OhmPerM(0.75), mm1: mm2OhmPerM(1), mm15: mm2OhmPerM(1.5),
};

export const defaults = (): LoopState => ({
  solveFor: 'iLoop',
  pvUnit: 'bar',
  pvLo: 0,
  pvHi: 10,
  iLo: 4e-3,
  iLoUnit: 'mA',
  iHi: 20e-3,
  iHiUnit: 'mA',
  pv: 6.25,
  iLoop: 14e-3,
  iLoopUnit: 'mA',
  vs: 24,
  vtxMin: 10.5,
  iMax: 22e-3,
  iMaxUnit: 'mA',
  gauge: 'awg22',
  rWire: GAUGE.awg22,
  rWireUnit: 'Ω/km',
  len: 300,
  lenUnit: 'm',
  rSense: 100,
  rSenseUnit: 'Ω',
  rBarrier: 0,
  rBarrierUnit: 'Ω',
  rOther: 0,
  rOtherUnit: 'Ω',
  vOther: 0,
  adcVref: 2.5,
  adcBits: 16,
  iMinTx: 3.6e-3,
  iMinTxUnit: 'mA',
  vReg: 3.3,
});

const U_MA: Record<string, number> = { mA: 1e-3, 'µA': 1e-6, A: 1 };
const U_RW: Record<string, number> = { 'Ω/km': 1e-3, 'Ω/m': 1, 'Ω/kft': 1 / 304.8 };
const U_L: Record<string, number> = { m: 1, km: 1e3, ft: 0.3048 };
const scaleOf = (s: LoopState): Scale => ({ pvLo: s.pvLo, pvHi: s.pvHi, iLo: s.iLo, iHi: s.iHi });
const loopOf = (s: LoopState): Loop => ({ vs: s.vs, len: s.len, rWire: s.rWire, rSense: s.rSense, rBarrier: s.rBarrier, rOther: s.rOther, vOther: s.vOther });

const fields: FieldSpec[] = [
  {
    kind: 'section',
    title: 'Signal range',
    fields: [
      { kind: 'text', key: 'pvUnit', label: 'Process unit', maxLength: 8, help: 'Unit of the measured quantity (bar, °C, %, m³/h…); used only for display.' },
      { kind: 'number', key: 'pvLo', symbol: 'PV_lo', label: 'Range low value', min: -1e12, max: 1e12, help: 'Process value that gives the low current (lower range value).' },
      { kind: 'number', key: 'pvHi', symbol: 'PV_hi', label: 'Range high value', min: -1e12, max: 1e12, help: 'Process value that gives the high current (upper range value). It may be below the low value for a reverse-acting transmitter.' },
      { kind: 'number', key: 'iLo', symbol: 'I_lo', label: 'Current at low value', units: U_MA, unitKey: 'iLoUnit', min: 0, max: 0.05, help: '4 mA for a standard loop; 0 mA for a 0–20 mA signal.' },
      { kind: 'number', key: 'iHi', symbol: 'I_hi', label: 'Current at high value', units: U_MA, unitKey: 'iHiUnit', min: 1e-6, max: 0.05, help: '20 mA for a standard loop.' },
    ],
  },
  {
    kind: 'section',
    title: 'Operating point',
    fields: [
      { kind: 'number', key: 'pv', symbol: 'PV', label: 'Process value', min: -1e13, max: 1e13, solvable: true, solvedWhen: (_s, root) => root.solveFor === 'pv', onSolve: (_s, root) => (root.solveFor = 'pv'), onUnsolve: (_s, root) => (root.solveFor = 'iLoop'), help: 'Type it to get the loop current.' },
      { kind: 'number', key: 'iLoop', symbol: 'I', label: 'Loop current', units: U_MA, unitKey: 'iLoopUnit', min: -1, max: 1, solvable: true, solvedWhen: (_s, root) => root.solveFor !== 'pv', onSolve: (_s, root) => (root.solveFor = 'iLoop'), onUnsolve: (_s, root) => (root.solveFor = 'pv'), help: 'Type a measured current to get the process value.' },
    ],
  },
  {
    kind: 'section',
    title: 'Loop',
    fields: [
      { kind: 'number', key: 'vs', symbol: 'V_S', label: 'Loop supply', unit: 'V', min: 0, max: 1000, solvable: true, help: 'Usually 24 V DC (industrial), 12–36 V. Solve it for the minimum supply that still drives the design current.' },
      { kind: 'number', key: 'vtxMin', symbol: 'V_tx,min', label: 'Transmitter minimum voltage', unit: 'V', min: 0, max: 100, help: 'Lowest terminal voltage at which the transmitter still regulates its current (lift-off or compliance voltage, from its data sheet; often 7–12 V, more with HART or a display).' },
      { kind: 'number', key: 'iMax', symbol: 'I_max', label: 'Design max current', units: U_MA, unitKey: 'iMaxUnit', min: 1e-6, max: 0.05, help: 'Highest current the loop must carry: 20 mA, the 20.5 mA over-range limit, or the transmitter’s upscale alarm (21 mA or more under NAMUR NE 43, often 21.5–23 mA).' },
      {
        kind: 'select', key: 'gauge', label: 'Cable conductor',
        options: [
          { value: 'awg24', label: 'AWG 24 copper' },
          { value: 'awg22', label: 'AWG 22 copper' },
          { value: 'awg20', label: 'AWG 20 copper' },
          { value: 'awg18', label: 'AWG 18 copper' },
          { value: 'awg16', label: 'AWG 16 copper' },
          { value: 'awg14', label: 'AWG 14 copper' },
          { value: 'mm05', label: '0.5 mm² copper' },
          { value: 'mm075', label: '0.75 mm² copper' },
          { value: 'mm1', label: '1.0 mm² copper' },
          { value: 'mm15', label: '1.5 mm² copper' },
          { value: 'custom', label: 'Other (enter R/length)' },
        ],
        apply: (v: Gauge, s) => {
          if (v !== 'custom') s.rWire = GAUGE[v];
        },
        help: 'Copper at 20 °C from the gauge’s nominal diameter (AWG) or cross-section, resistivity 1/58 Ω·mm²/m (IEC 60028). Copper rises about 0.4 %/K.',
      },
      { kind: 'number', key: 'rWire', symbol: 'r_w', label: 'Resistance per conductor', units: U_RW, unitKey: 'rWireUnit', min: 0, max: 100, help: 'Of one conductor; the loop has two (out and back).' },
      { kind: 'number', key: 'len', symbol: 'ℓ', label: 'Cable length (one way)', units: U_L, unitKey: 'lenUnit', min: 0, max: 1e6, solvable: true, help: 'Distance from the control room to the transmitter. Solve it for the longest cable this supply allows.' },
      { kind: 'number', key: 'rSense', symbol: 'R_s', label: 'Sense resistor', units: U_OHM, unitKey: 'rSenseUnit', min: 0, max: 1e5, help: '250 Ω gives 1–5 V and is the minimum load for HART; 100 Ω gives 0.4–2 V.' },
      { kind: 'number', key: 'rBarrier', symbol: 'R_bar', label: 'Barrier / isolator', units: U_OHM, unitKey: 'rBarrierUnit', min: 0, max: 1e5, help: 'End-to-end resistance of an intrinsic-safety zener barrier (often 300–350 Ω) or an isolator input. 0 if none.' },
      { kind: 'number', key: 'rOther', symbol: 'R_o', label: 'Other resistance', units: U_OHM, unitKey: 'rOtherUnit', min: 0, max: 1e6, help: 'Any other load in series: a second receiver, a HART resistor, a recorder input.' },
      { kind: 'number', key: 'vOther', symbol: 'V_o', label: 'Other fixed drops', unit: 'V', min: 0, max: 100, help: 'Voltage dropped regardless of current: loop-powered indicators (often 1–3 V), reverse-polarity diodes.' },
    ],
  },
  {
    kind: 'section',
    title: 'ADC & transmitter power',
    collapsed: true,
    fields: [
      { kind: 'number', key: 'adcVref', symbol: 'V_ref', label: 'ADC reference', unit: 'V', min: 1e-3, max: 100, help: 'Full scale of the ADC reading the sense resistor (single-ended, 0…V_ref).' },
      { kind: 'number', key: 'adcBits', symbol: 'N', label: 'ADC resolution', suffix: 'bit', integer: true, min: 1, max: 32 },
      { kind: 'number', key: 'iMinTx', symbol: 'I_q', label: 'Lowest transmitter current', units: U_MA, unitKey: 'iMinTxUnit', min: 1e-6, max: 0.05, help: 'Least current the transmitter ever draws: its downscale alarm (≤ 3.6 mA under NE 43). Its own electronics must run on less than this.' },
      { kind: 'number', key: 'vReg', symbol: 'V_reg', label: 'Electronics supply', unit: 'V', min: 0, max: 100, help: 'Internal regulator output that powers the transmitter electronics (e.g. 3.3 V).' },
    ],
  },
];

const finite = (x: unknown) => typeof x === 'number' && Number.isFinite(x);
const fmtI = (i: number) => `${(i * 1e3).toFixed(3).replace('-', '−')} mA`;
const fmtPV = (v: number, u: string) => `${+v.toPrecision(6)}`.replace('-', '−') + (u ? ` ${u}` : '');
const LABEL: Record<string, string> = { pvLo: 'Range low value', pvHi: 'Range high value', iLo: 'Current at low value', iHi: 'Current at high value', pv: 'Process value', iLoop: 'Loop current', vs: 'Loop supply', vtxMin: 'Transmitter minimum voltage', iMax: 'Design max current', rWire: 'Resistance per conductor', len: 'Cable length', rSense: 'Sense resistor', rBarrier: 'Barrier / isolator', rOther: 'Other resistance', vOther: 'Other fixed drops', adcVref: 'ADC reference', adcBits: 'ADC resolution', iMinTx: 'Lowest transmitter current', vReg: 'Electronics supply' };

function sync(s: LoopState): void {
  if (s.gauge !== 'custom' && Math.abs(s.rWire / GAUGE[s.gauge] - 1) > 1e-9) s.gauge = 'custom';
}

export function compute(st: LoopState): CalcReport {
  const s: LoopState = { ...st };
  for (const k of Object.keys(LABEL) as (keyof LoopState)[]) if (!finite(s[k])) throw new InputError(`${LABEL[k]} is not a number.`, [`${LABEL[k]} needs a finite number, such as 24, 250 or 4m.`]);
  for (const k of ['rWire', 'len', 'rSense', 'rBarrier', 'rOther', 'vOther', 'vtxMin', 'iLo', 'vReg'] as const) if (s[k] < 0) throw new InputError(`${LABEL[k]} cannot be negative.`, ['Enter its size; 0 means none.']);
  if (s.pvHi === s.pvLo) throw new InputError(`The range high value must differ from the low value (both ${fmtPV(s.pvLo, s.pvUnit)}).`, ['The two range values set the span that maps onto the current range. With no span every current would mean the same process value.']);
  if (!(s.iHi > s.iLo)) throw new InputError(`The current at the high value (${fmtI(s.iHi)}) must be above the current at the low value (${fmtI(s.iLo)}).`, ['The signal rises from the low current to the high current: 4 to 20 mA in a standard loop. For a reverse-acting transmitter swap the two process values instead.']);
  if (!(s.iMax > 0)) throw new InputError('Design max current must be more than 0.', ['This is the highest current the loop has to carry, at least the top of the signal range.']);
  if (!(s.iMinTx > 0)) throw new InputError('Lowest transmitter current must be more than 0.', ['A 2-wire transmitter always draws some current: that is what powers it.']);
  const sc = scaleOf(s);
  const warnings: string[] = [];
  const notes: string[] = [];

  // ── operating point
  if (s.solveFor === 'pv') s.pv = pvOf(s.iLoop, sc);
  else s.iLoop = currentOf(s.pv, sc);
  if (s.iLoop < 0 || s.iLoop > 0.05)
    return failReport(ID, s.solveFor === 'pv' ? `The loop current (${fmtI(s.iLoop)}) is outside what a current loop carries (0 to 50 mA).` : `The process value (${fmtPV(s.pv, s.pvUnit)}) is far outside the range: the current would be ${fmtI(s.iLoop)}.`, s.solveFor === 'pv' ? [
      'A 4–20 mA loop carries a few to a few tens of milliamps: transmitters saturate at about 3.8 and 20.5 mA and signal faults below 3.6 or above 21 mA (NAMUR NE 43). A reading this far out is a wiring or meter fault, not a process value.',
      'Enter the current you measured in the loop, in mA.',
    ] : [
      `The transmitter maps ${fmtPV(s.pvLo, s.pvUnit)} to ${fmtI(s.iLo)} and ${fmtPV(s.pvHi, s.pvUnit)} to ${fmtI(s.iHi)} on a straight line; extended this far the line gives a current no loop can carry.`,
      'A real transmitter stops at its saturation limits (3.8 and 20.5 mA under NAMUR NE 43). Enter a process value near the range, or widen the range.',
    ], { solveFor: s.solveFor });

  // ── loop budget
  const iDesign = s.iMax;
  if (s.solveFor === 'vs') s.vs = vsMin(loopOf(s), s.vtxMin, iDesign);
  if (s.solveFor === 'len') {
    if (!(s.rWire > 0))
      return failReport(ID, 'With zero resistance per conductor, any cable length works.', ['The cable length only matters through the resistance of its two conductors. Enter the conductor resistance (or pick a gauge) to find the longest cable.'], { solveFor: 'len' });
    const fixed = s.rSense + s.rBarrier + s.rOther;
    const rmax = rLoopMax(s.vs, s.vOther, s.vtxMin, iDesign);
    // No cable length works: show the loop with no cable (0 m) and the FAIL verdict instead of a red error, so
    // clicking ◎ on the length from an already failing loop (12 V example) lands on a readable page (§5a).
    if (rmax < fixed) {
      const need = vsMin({ ...loopOf(s), len: 0 }, s.vtxMin, iDesign);
      return failReport(ID, `The loop supply (${si(s.vs, 'V', 3)}) is too low for the transmitter minimum (${si(s.vtxMin, 'V', 3)}) plus the fixed loads (${si(fixed, 'Ω', 3)}${s.vOther > 0 ? ` and ${si(s.vOther, 'V', 3)}` : ''}) at ${fmtI(iDesign)}, even with no cable.`, [
        'A 2-wire transmitter takes its power from the loop. The supply has to cover its minimum terminal voltage plus the drop on every resistance in the loop, at the highest current it will drive:',
        { eq: `V_S ≥ V_tx,min + I_max × (R_s + R_bar + R_o) + V_o = ${si(need, 'V', 4)} with no cable` },
        `So no cable length works. Raise the supply above ${si(need, 'V', 3)}, use a smaller sense resistor or fewer series loads, or a transmitter with a lower minimum voltage.`,
      ], { solveFor: 'len' });
    }
    s.len = lenMax(loopOf(s), s.vtxMin, iDesign);
  }
  const L = loopOf(s);
  const rc = rCable(L);
  const rl = rLoop(L);
  const vTxMax = vTx(L, iDesign);
  const vTxNow = vTx(L, s.iLoop);
  const margin = vTxMax - s.vtxMin;
  const passMax = margin >= -1e-9 * Math.max(1, s.vs);
  // the current actually evaluated (a typed reading may exceed the design max) must be reachable too
  const passNow = vTxNow >= s.vtxMin - 1e-9 * Math.max(1, s.vs);
  const pass = passMax && passNow;
  const fixedR = s.rSense + s.rBarrier + s.rOther;
  /** what is at fault when the loop fails: the supply itself, the fixed loads, or the cable */
  const fault = pass ? '' : s.vs - s.vOther <= s.vtxMin ? 'supply' : fixedR > rLoopMax(s.vs, s.vOther, s.vtxMin, Math.max(iDesign, s.iLoop)) ? 'loads' : 'cable';
  const liveZero = s.iLo >= NE43.measLo;
  const rMax = rLoopMax(s.vs, s.vOther, s.vtxMin, iDesign);
  const vsNeed = vsMin(L, s.vtxMin, iDesign);
  const lMax = s.rWire > 0 ? lenMax(L, s.vtxMin, iDesign) : null;
  const vSense = s.iLoop * s.rSense;
  const vSenseMax = iDesign * s.rSense;
  const full = 2 ** s.adcBits;
  const code = Math.min(Math.max(Math.round((vSense / s.adcVref) * full), 0), full - 1);
  const pvPerLsb = s.rSense > 0 ? (s.adcVref / full / s.rSense / (s.iHi - s.iLo)) * Math.abs(s.pvHi - s.pvLo) : null;
  const zone = liveZero ? ne43Zone(s.iLoop) : 'normal';
  const vQ = vTx(L, s.iMinTx);
  const pTerm = vQ * s.iMinTx;
  const pGuar = s.vtxMin * s.iMinTx;
  const pLin = s.vReg * s.iMinTx;

  // ── checks
  if (!passMax) {
    if (s.vs - s.vOther <= s.vtxMin) warnings.push(`The loop supply (${si(s.vs, 'V', 3)}) is not above the transmitter’s minimum voltage (${si(s.vtxMin, 'V', 3)})${s.vOther > 0 ? ` plus the fixed drops (${si(s.vOther, 'V', 3)})` : ''}: no loop resistance makes it work. Raise the supply to at least ${si(vsNeed, 'V', 3)}.`);
    else warnings.push(`At ${fmtI(iDesign)} the transmitter gets only ${si(vTxMax, 'V', 3)}, below its minimum ${si(s.vtxMin, 'V', 3)}: the current will stop short of ${fmtI(iDesign)}. Raise the supply to ${si(vsNeed, 'V', 3)}, or cut the loop resistance to ${si(Math.max(rMax, 0), 'Ω', 3)}${lMax != null && lMax > 0 ? ` (cable ≤ ${si(lMax, 'm', 3)})` : ''}.`);
  }
  if (!passNow && s.iLoop > iDesign) warnings.push(`At the present loop current (${fmtI(s.iLoop)}, above the design max) the transmitter gets only ${si(vTxNow, 'V', 3)}, below its minimum ${si(s.vtxMin, 'V', 3)}: the loop cannot actually carry this current. Raise the supply to ${si(vsMin(L, s.vtxMin, s.iLoop), 'V', 3)}.`);
  if (iDesign < s.iHi) warnings.push(`The design max current (${fmtI(iDesign)}) is below the top of the signal range (${fmtI(s.iHi)}): check the loop at least at ${fmtI(Math.max(s.iHi, NE43.measHi))}, better at the upscale alarm current.`);
  if (liveZero && iDesign >= s.iHi && iDesign < NE43.failHi) warnings.push(`The design max current (${fmtI(iDesign)}) is below the NAMUR NE 43 upscale alarm (21 mA or more): the loop may not reach the alarm current. Check it at the transmitter’s alarm level, often 21.5–23 mA.`);
  if (!liveZero) notes.push('NAMUR NE 43 levels apply to live-zero 4–20 mA signals only; with this range the failure limits are not used.');
  if (zone !== 'normal') (zone.startsWith('fail') ? warnings : notes).push(`${fmtI(s.iLoop)} is ${ZONE_TEXT[zone]} under NAMUR NE 43.${zone === 'fail-low' || zone === 'fail-high' ? ' A receiver should treat it as a transmitter fault, not a process value.' : zone.startsWith('undefined') ? ' Receivers should not rely on it as a measurement.' : ''}`);
  if (vSenseMax > s.adcVref) warnings.push(`At ${fmtI(iDesign)} the sense resistor gives ${si(vSenseMax, 'V', 3)}, above the ADC reference (${si(s.adcVref, 'V', 3)}): alarm and over-range currents would clip. Use a smaller sense resistor or a higher reference.`);
  if (vSenseMax < 0.5 * s.adcVref) notes.push(`The sense voltage reaches only ${((vSenseMax / s.adcVref) * 100).toFixed(0)} % of the ADC reference at ${fmtI(iDesign)}; a larger sense resistor (if the loop budget allows) uses more of the ADC range.`);
  if (vQ < s.vReg) warnings.push(`At its lowest current (${fmtI(s.iMinTx)}) the transmitter gets ${si(vQ, 'V', 3)}, below its electronics supply (${si(s.vReg, 'V', 3)}).`);
  if (s.rSense < 250 && s.rSense + s.rOther + s.rBarrier < 230) notes.push('HART needs at least 230–250 Ω of loop resistance across which the modem signal is read; below that use a separate HART resistor.');
  notes.push('Copper resistance rises about 0.4 %/K: at 60 °C the cable has about 16 % more resistance than at 20 °C.');

  const item = (key: string, label: string, value: number | string | null, unit: string, display: string, extra: Partial<ResultItem> = {}): ResultItem => ({ key, label, value, unit, display, ...extra });
  const pct = ((s.iLoop - s.iLo) / (s.iHi - s.iLo)) * 100;
  const iItem = item('iLoop', 'Loop current', s.iLoop, 'A', fmtI(s.iLoop), { symbol: 'I', primary: true, solved: s.solveFor !== 'pv', tone: zone.startsWith('fail') ? 'fail' : zone.startsWith('undefined') ? 'warn' : '', note: liveZero ? `${pct.toFixed(2)} % of span · ${ZONE_TEXT[zone].replace(/ \(.*\)$/, '')}` : `${pct.toFixed(2)} % of span` });
  const pvItem = item('pv', 'Process value', s.pv, '', fmtPV(s.pv, s.pvUnit), { symbol: 'PV', primary: true, solved: s.solveFor === 'pv', note: `range ${fmtPV(s.pvLo, '')}…${fmtPV(s.pvHi, s.pvUnit)}` });
  const vsItem = item('vs', s.solveFor === 'vs' ? 'Minimum loop supply' : 'Loop supply', s.vs, 'V', si(s.vs, 'V', 4), { symbol: 'V_S', primary: s.solveFor === 'vs', solved: s.solveFor === 'vs', group: s.solveFor === 'vs' ? undefined : 'Loop', note: `for ${fmtI(iDesign)} with V_tx ≥ ${si(s.vtxMin, 'V', 3)}` });
  const lenItem = item('len', s.solveFor === 'len' ? 'Longest cable (one way)' : 'Cable length', s.len, 'm', si(s.len, 'm', 4), { symbol: 'ℓ', primary: s.solveFor === 'len', solved: s.solveFor === 'len', group: s.solveFor === 'len' ? undefined : 'Loop', note: `${si(rc, 'Ω', 3)} for both conductors` });
  const lead = s.solveFor === 'vs' ? [vsItem] : s.solveFor === 'len' ? [lenItem] : [];
  const results: ResultItem[] = [
    ...lead,
    ...(s.solveFor === 'pv' ? [pvItem, iItem] : [iItem, pvItem]),
    item('vTxMax', `Transmitter voltage at ${fmtI(iDesign)}`, vTxMax, 'V', si(vTxMax, 'V', 4), { symbol: 'V_tx', primary: true, tone: passMax ? 'pass' : 'fail', note: `${margin >= 0 ? 'margin' : 'short by'} ${si(Math.abs(margin), 'V', 3)} vs ${si(s.vtxMin, 'V', 3)} minimum` }),
    item('rLoopMax', 'Maximum loop resistance', rMax, 'Ω', rMax > 0 ? si(rMax, 'Ω', 4) : 'none', { primary: lead.length === 0, group: lead.length ? 'Loop' : undefined, tone: rl > rMax ? 'fail' : '', note: `at ${si(s.vs, 'V', 3)}; this loop has ${si(rl, 'Ω', 4)}` }),
    ...(s.solveFor === 'vs' ? [lenItem] : s.solveFor === 'len' ? [vsItem] : [vsItem, lenItem]),
    item('rCable', 'Cable resistance (2 conductors)', rc, 'Ω', si(rc, 'Ω', 4), { group: 'Loop' }),
    item('rLoop', 'Total loop resistance', rl, 'Ω', si(rl, 'Ω', 4), { symbol: 'R_loop', group: 'Loop', note: 'cable + sense + barrier + other' }),
    item('vsMin', 'Minimum supply', vsNeed, 'V', si(vsNeed, 'V', 4), { group: 'Loop', note: `V_tx,min + I_max·R_loop + V_o` }),
    ...(s.solveFor === 'len' ? [] : [item('lenMax', 'Longest cable at this supply', lMax, 'm', lMax == null ? '— (no wire resistance)' : lMax < 0 ? 'none' : si(lMax, 'm', 4), { group: 'Loop' })]),
    item('vTxNow', 'Transmitter voltage now', vTxNow, 'V', si(vTxNow, 'V', 4), { group: 'Loop', tone: passNow ? '' : 'fail', note: `at ${fmtI(s.iLoop)}` }),
    item('vSense', 'Sense voltage', vSense, 'V', si(vSense, 'V', 4), { symbol: 'V_sense', group: 'Readout', note: `${si(s.iLo * s.rSense, 'V', 3)} … ${si(s.iHi * s.rSense, 'V', 3)} over the range` }),
    item('adcCode', 'ADC code', code, '', `${code} of ${full}`, { group: 'Readout', note: `reference ${si(s.adcVref, 'V', 3)}` }),
    item('pvPerLsb', 'Process value per LSB', pvPerLsb, '', pvPerLsb == null ? '— (no sense resistor)' : fmtPV(pvPerLsb, s.pvUnit), { group: 'Readout', note: `${((s.iLo * s.rSense) / s.adcVref * 100).toFixed(0)}–${((s.iHi * s.rSense) / s.adcVref * 100).toFixed(0)} % of the ADC range used` }),
    item('vSenseMax', `Sense voltage at ${fmtI(iDesign)}`, vSenseMax, 'V', si(vSenseMax, 'V', 4), { group: 'Readout', tone: vSenseMax > s.adcVref ? 'warn' : '', note: `${si(iDesign * iDesign * s.rSense, 'W', 3)} in the resistor` }),
    ...(liveZero ? [] : [item('zone', 'Signal state', 'NE 43 not applicable', '', 'NE 43 not applicable', { group: 'NAMUR NE 43', note: 'live-zero 4–20 mA signals only' })]),
    ...(!liveZero ? [] : [item('pvMeasLo', 'PV at 3.8 mA (lowest valid)', pvOf(NE43.measLo, sc), '', fmtPV(pvOf(NE43.measLo, sc), s.pvUnit), { group: 'NAMUR NE 43' }),
    item('pvMeasHi', 'PV at 20.5 mA (highest valid)', pvOf(NE43.measHi, sc), '', fmtPV(pvOf(NE43.measHi, sc), s.pvUnit), { group: 'NAMUR NE 43' }),
    item('zone', 'Signal state', ZONE_TEXT[zone], '', ZONE_TEXT[zone], { group: 'NAMUR NE 43', tone: zone.startsWith('fail') ? 'fail' : zone.startsWith('undefined') ? 'warn' : '' })]),
    item('pGuar', 'Guaranteed transmitter power', pGuar, 'W', si(pGuar, 'W', 3), { group: 'Transmitter power', note: `V_tx,min × I_q = ${si(s.vtxMin, 'V', 3)} × ${fmtI(s.iMinTx)}: what any compliant loop gives` }),
    item('vQ', `Terminal voltage at ${fmtI(s.iMinTx)}`, vQ, 'V', si(vQ, 'V', 4), { group: 'Transmitter power', tone: vQ < s.vReg ? 'fail' : '' }),
    item('pTerm', 'Power at this supply', pTerm, 'W', si(pTerm, 'W', 3), { group: 'Transmitter power', note: 'this loop only; design with the guaranteed figure' }),
    item('pLin', 'Power for the electronics', pLin, 'W', si(pLin, 'W', 3), { group: 'Transmitter power', note: `linear regulator: ${si(s.vReg, 'V', 3)} × ${fmtI(s.iMinTx)}` }),
  ];

  // ── table: NAMUR NE 43 levels and range points
  const pts: [string, number][] = [['Failure, low (≤)', NE43.failLo], ['Lowest valid measurement', NE43.measLo], ['Range low', s.iLo], ['25 %', s.iLo + 0.25 * (s.iHi - s.iLo)], ['50 %', s.iLo + 0.5 * (s.iHi - s.iLo)], ['75 %', s.iLo + 0.75 * (s.iHi - s.iLo)], ['Range high', s.iHi], ['Highest valid measurement', NE43.measHi], ['Failure, high (≥)', NE43.failHi], ['Design max', iDesign]];
  const rows = pts.filter(([name]) => liveZero || !/Failure|valid measurement/.test(name)).map(([name, i]) => ({ name, i, pv: pvOf(i, sc), vs: i * s.rSense, code: Math.min(Math.round(((i * s.rSense) / s.adcVref) * full), full - 1), vtx: vTx(L, i) }));
  const tables: TableSpec[] = [
    {
      id: 'levels',
      title: 'Signal levels',
      columns: [
        { key: 'name', label: 'Level', align: 'left' },
        { key: 'i', label: 'I', unit: 'A' },
        { key: 'pv', label: `PV (${s.pvUnit || '–'})` },
        { key: 'vs', label: 'V_sense', unit: 'V' },
        { key: 'code', label: 'ADC code' },
        { key: 'vtx', label: 'V_tx', unit: 'V' },
      ],
      rows,
      display: rows.map((r) => ({ name: r.name, i: fmtI(r.i), pv: fmtPV(r.pv, ''), vs: si(r.vs, 'V', 4), code: String(r.code), vtx: si(r.vtx, 'V', 4) })),
      rowTones: rows.map((r) => (r.vtx < s.vtxMin - 1e-9 ? 'fail' : r.vs > s.adcVref ? 'warn' : 'pass')),
      note: `Red: the transmitter would get less than its ${si(s.vtxMin, 'V', 3)} minimum at that current. Yellow: the sense voltage exceeds the ADC reference. NAMUR NE 43 levels from the TI DAC161S997 data sheet.`,
    },
  ];
  return {
    calc: ID,
    ok: true,
    solveFor: s.solveFor,
    status: { text: pass ? 'LOOP OK' : 'NOT ENOUGH VOLTAGE', tone: pass ? 'pass' : 'fail' },
    results,
    graphs: graphs(s, L, rl, iDesign, liveZero),
    tables,
    warnings,
    notes,
    summary: `${fmtPV(s.pv, s.pvUnit)} ↔ ${fmtI(s.iLoop)} · ${si(s.vs, 'V', 3)} supply, ${si(rl, 'Ω', 4)} loop · ${pass ? 'enough' : 'not enough'} voltage at ${fmtI(iDesign)}`,
    details: { fault, liveZero, pGuar, rCable: rc, rLoop: rl, vTxMax, margin, rLoopMax: rMax, vsMin: vsNeed, lenMax: lMax, vSense, code, zone, pTerm, pLin },
  };
}

function graphs(s: LoopState, L: Loop, rl: number, iDesign: number, liveZero: boolean): GraphSpec[] {
  const iTop = Math.max(24e-3, iDesign * 1.1, s.iLoop * 1.05);
  const is = Array.from({ length: 121 }, (_, k) => (iTop * k) / 120);
  const zones = [
    { value: NE43.failLo * 1e3, label: '3.6', color: '#8b1e1e', dash: [3, 3] },
    { value: NE43.measLo * 1e3, label: '3.8', color: '#9a8f7a', dash: [3, 3] },
    { value: NE43.measHi * 1e3, label: '20.5', color: '#9a8f7a', dash: [3, 3] },
    { value: NE43.failHi * 1e3, label: '21', color: '#8b1e1e', dash: [3, 3] },
  ];
  const lineGraph: GraphSpec = {
    id: 'load-line',
    title: 'Voltage at the transmitter vs loop current',
    subtitle: `V_S = ${si(s.vs, 'V', 3)}, R_loop = ${si(rl, 'Ω', 4)}${s.vOther ? `, V_o = ${si(s.vOther, 'V', 3)}` : ''} · NAMUR NE 43 limits dotted`,
    x: { label: 'Loop current', unit: 'mA' },
    y: [{ id: 'v', label: 'Transmitter voltage', unit: 'V', includeZero: true }],
    series: [{ label: 'Voltage at the transmitter', x: is.map((i) => i * 1e3), y: is.map((i) => vTx(L, i)), width: 2.2, color: '#1f4e5f' }],
    hlines: [{ value: s.vtxMin, label: `minimum ${si(s.vtxMin, 'V', 3)}`, color: '#8b1e1e', dash: [6, 4] }],
    vlines: [...(liveZero ? zones : []), { value: iDesign * 1e3, label: 'I max', color: '#c47b17', dash: [6, 3] }],
    markers: [{ x: s.iLoop * 1e3, y: vTx(L, s.iLoop), label: `${fmtI(s.iLoop)}`, color: '#c47b17' }],
  };
  const vsTop = Math.max(36, s.vs * 1.2, vsMin(L, s.vtxMin, iDesign) * 1.2);
  const vsLo = s.vtxMin + s.vOther;
  const vss = Array.from({ length: 101 }, (_, k) => vsLo + ((vsTop - vsLo) * k) / 100);
  const loadGraph: GraphSpec = {
    id: 'load-diagram',
    title: 'Maximum loop resistance vs supply',
    subtitle: `at I_max = ${fmtI(iDesign)}, V_tx,min = ${si(s.vtxMin, 'V', 3)}: the allowed region is below the line`,
    x: { label: 'Loop supply', unit: 'V' },
    y: [{ id: 'r', label: 'Max loop resistance', unit: 'Ω', includeZero: true }],
    series: [{ label: 'Max loop resistance', x: vss, y: vss.map((v) => rLoopMax(v, s.vOther, s.vtxMin, iDesign)), width: 2.2, color: '#1f4e5f' }],
    hlines: [{ value: rl, label: `this loop ${si(rl, 'Ω', 3)}`, color: '#c47b17', dash: [5, 3] }],
    markers: [{ x: s.vs, y: rl, label: `${si(s.vs, 'V', 3)}, ${si(rl, 'Ω', 3)}`, color: rl > rLoopMax(s.vs, s.vOther, s.vtxMin, iDesign) ? '#8b1e1e' : '#2f7d4f' }],
  };
  const sc = scaleOf(s);
  const pvA = pvOf(liveZero ? NE43.measLo : s.iLo, sc);
  const pvB = pvOf(liveZero ? NE43.measHi : s.iHi, sc);
  const pvs = Array.from({ length: 101 }, (_, k) => pvA + ((pvB - pvA) * k) / 100);
  const xferGraph: GraphSpec = {
    id: 'transfer',
    title: 'Loop current vs process value',
    subtitle: 'linear over the valid measurement range 3.8–20.5 mA (NAMUR NE 43); failure limits dashed red',
    x: { label: `Process value${s.pvUnit ? ` (${s.pvUnit})` : ''}`, unit: '' },
    y: [{ id: 'i', label: 'I', unit: 'mA', includeZero: true }],
    series: [{ label: 'I(PV)', x: pvs, y: pvs.map((p) => currentOf(p, sc) * 1e3), width: 2.2, color: '#1f4e5f' }],
    hlines: liveZero ? [
      { value: NE43.failLo * 1e3, label: '3.6 mA', color: '#8b1e1e', dash: [6, 4] },
      { value: NE43.failHi * 1e3, label: '21 mA', color: '#8b1e1e', dash: [6, 4] },
    ] : [],
    markers: [{ x: s.pv, y: s.iLoop * 1e3, label: `${fmtPV(s.pv, s.pvUnit)}`, color: '#c47b17' }],
  };
  return [lineGraph, loadGraph, xferGraph];
}

export const def: CalcDef<LoopState> = {
  id: ID,
  version: '0.1.1',
  method: 'Linear live-zero scaling PV ↔ I; loop voltage budget V_tx = V_S − I·R_loop − V_o against the transmitter’s minimum voltage at the design max current (minimum supply, maximum loop resistance and cable length solved in closed form); copper cable from AWG / mm² with IEC 60028 resistivity; NAMUR NE 43 levels (3.6 / 3.8 / 20.5 / 21 mA, per TI DAC161S997 data sheet); sense-resistor voltage to ADC code; power available to a 2-wire transmitter at its lowest current.',
  fields,
  defaults,
  sync,
  // The supply and length solves find the minimum supply / longest cable (V_tx = V_tx,min at I_max), not the value
  // already in the state: the harness's round-trip check ("vs = 13.4 but the state has 24") does not apply to them.
  solve: {
    default: 'iLoop',
    analysis: (s) => (s.solveFor === 'pv' ? 'pv' : 'iLoop'),
    options: [
      { key: 'iLoop', label: 'Loop current from the process value' },
      { key: 'pv', label: 'Process value from a loop current' },
      { key: 'vs', label: 'Minimum loop supply' },
      { key: 'len', label: 'Longest cable at this supply' },
    ],
  },
  compute,
  examples: [
    { id: 'pressure', label: '0–10 bar transmitter, 24 V, 300 m AWG 22, 100 Ω sense, 22 mA alarm', state: defaults() },
    { id: 'reading', label: 'Process value from a 7.2 mA reading (same loop)', state: { ...defaults(), solveFor: 'pv', iLoop: 7.2e-3 } },
    { id: 'barrier', label: 'Ex loop: 340 Ω zener barrier, 250 Ω HART sense, 2 V indicator — minimum supply', state: { ...defaults(), solveFor: 'vs', rBarrier: 340, rSense: 250, vOther: 2, vtxMin: 12, adcVref: 5, len: 500 } },
    { id: 'long-run', label: 'Longest AWG 24 cable on 24 V, 12 V transmitter, 100 Ω sense', state: { ...defaults(), solveFor: 'len', gauge: 'awg24', rWire: GAUGE.awg24, vtxMin: 12 } },
    { id: 'temp-ne43', label: 'Temperature −50…150 °C: an upscale alarm at 21.5 mA', state: { ...defaults(), solveFor: 'pv', pvUnit: '°C', pvLo: -50, pvHi: 150, iLoop: 21.5e-3 } },
    { id: 'short', label: 'Edge case: 12 V supply is not enough for 22 mA', state: { ...defaults(), vs: 12, rSense: 250, adcVref: 5 } },
  ],
};
