/** Voltage Drop — calculator definition (inputs, solve-for, report). DOM-free. */

import type { CalcDef, CalcReport, ErrorDetailItem, GraphSpec, ResultItem, TableSpec } from '@/core/calc/types';
import { InputError, emptyReport, errorReport, failReport } from '@/core/calc/types';
import type { FieldSpec } from '@/core/form/form';
import { si } from '@/core/units';
import { MATERIALS, type Material } from '../wire-gauge/model';
import { LIMITS, bFactor, conductor, currentFromPower, dropApprox, lossOf, matchSize, powerFromCurrent, receivingExact, sizesOf, type RBasis, type Size, type System } from './model';

export const ID = 'power/voltage-drop';

export type VdSolve = 'dropPct' | 'len' | 'size' | 'current';

export interface VdState {
  solveFor: VdSolve;
  system: System;
  v: number;
  vUnit: string;
  loadBy: 'i' | 'p';
  i: number;
  iUnit: string;
  p: number;
  pUnit: string;
  pf: number;
  f: number;
  len: number;
  lenUnit: string;
  material: Material;
  sizeStd: 'iec' | 'awg';
  /** preset names of the standard size (IEC and AWG lists), or 'Custom' */
  sizeIec: string;
  sizeAwg: string;
  /** conductor cross-section, m² */
  area: number;
  areaUnit: string;
  parallel: number;
  temp: number;
  rBasis: RBasis;
  /** reactance per metre of one conductor, Ω/m */
  x: number;
  xUnit: string;
  skin: boolean;
  limitStd: string;
  /** drop limit, % */
  limit: number;
  /** calculated drop, % */
  dropPct: number;
}

export const defaults = (): VdState => ({
  solveFor: 'dropPct',
  system: 'ac1',
  v: 230,
  vUnit: 'V',
  loadBy: 'i',
  i: 20,
  iUnit: 'A',
  p: 4140,
  pUnit: 'kW',
  pf: 0.9,
  f: 50,
  len: 30,
  lenUnit: 'm',
  material: 'cu',
  sizeStd: 'iec',
  sizeIec: '2.5 mm²',
  sizeAwg: 'Custom',
  area: 2.5e-6,
  areaUnit: 'mm²',
  parallel: 1,
  temp: 70,
  rBasis: 'table',
  x: 0.08e-3,
  xUnit: 'mΩ/m',
  skin: true,
  limitStd: 'iec-a-other',
  limit: 5,
  dropPct: 4.2,
});

const U_V: Record<string, number> = { V: 1, kV: 1e3, mV: 1e-3 };
const U_I: Record<string, number> = { A: 1, kA: 1e3, mA: 1e-3 };
const U_P: Record<string, number> = { kW: 1e3, W: 1, MW: 1e6 };
const U_LEN: Record<string, number> = { m: 1, km: 1e3, ft: 0.3048, cm: 1e-2, mm: 1e-3 };
const U_AREA: Record<string, number> = { 'mm²': 1e-6, kcmil: 0.506707479e-6, 'cm²': 1e-4 };
const U_X: Record<string, number> = { 'mΩ/m': 1e-3, 'Ω/kft': 1 / 304.8, 'µΩ/m': 1e-6, 'Ω/m': 1 };

const LIM = { len: [1e-3, 1e6] as const, i: [1e-6, 1e6] as const, p: [1e-6, 1e10] as const, area: [1e-9, 1e-2] as const };
const isAc = (s: Record<string, any>) => s.system !== 'dc';
const SYS: Record<System, string> = { dc: 'DC (2-wire)', ac1: 'Single-phase AC', ac3: 'Three-phase AC' };
const sizeNames = (std: 'iec' | 'awg') => ['Custom', ...sizesOf(std).map((z) => z.name)];
const sizeSelect = (std: 'iec' | 'awg'): FieldSpec => ({
  kind: 'select', key: std === 'iec' ? 'sizeIec' : 'sizeAwg', label: 'Standard size', options: sizeNames(std), visible: (s) => s.sizeStd === std,
  apply: (v, _s, root) => {
    const z = sizesOf(std).find((q) => q.name === v);
    if (z) root.area = z.area;
    if (root.solveFor === 'size') root.solveFor = 'dropPct';
  },
  help: 'Pick a standard conductor size; the area box follows. An area that is not a standard size shows “Custom”.',
});

const fields: FieldSpec[] = [
  {
    kind: 'section',
    title: 'Circuit',
    fields: [
      { kind: 'select', key: 'system', label: 'System', options: Object.entries(SYS).map(([value, label]) => ({ value, label })), apply: (_v, _s, root) => { if (root.solveFor !== 'dropPct') root.solveFor = 'dropPct'; } },
      { kind: 'number', key: 'v', symbol: 'U', label: 'Supply voltage', units: U_V, unitKey: 'vUnit', min: 1e-3, max: 1e6, limitNote: 'The supply voltage must be more than 0; this page goes up to 1 MV.', help: 'Nominal voltage at the source end. Line-to-line for three-phase (400 V, 480 V); line-to-neutral for single-phase.' },
      { kind: 'select', key: 'loadBy', label: 'Load given as', options: [{ value: 'i', label: 'Current' }, { value: 'p', label: 'Power' }], apply: (_v, _s, root) => { if (root.solveFor === 'current') root.solveFor = 'dropPct'; } },
      { kind: 'number', key: 'i', symbol: 'I_B', label: 'Load current', units: U_I, unitKey: 'iUnit', solvable: true, visible: (s) => s.loadBy === 'i', min: LIM.i[0], max: LIM.i[1], solvedWhen: (_s, root) => root.solveFor === 'current', onSolve: (_s, root) => (root.solveFor = 'current'), onUnsolve: (_s, root) => (root.solveFor = 'dropPct'), limitNote: 'The load current must be more than 0 to cause a drop.', help: 'Design (line) current. ◎ solves the largest current that keeps the drop within the limit.' },
      { kind: 'number', key: 'p', symbol: 'P', label: 'Load power', units: U_P, unitKey: 'pUnit', solvable: true, visible: (s) => s.loadBy === 'p', min: LIM.p[0], max: LIM.p[1], solvedWhen: (_s, root) => root.solveFor === 'current', onSolve: (_s, root) => (root.solveFor = 'current'), onUnsolve: (_s, root) => (root.solveFor = 'dropPct'), limitNote: 'The load power must be more than 0.', help: 'Active power of the load; the current is taken at the nominal voltage: I = P/(U·cos φ), P/(√3·U·cos φ) for three-phase.' },
      { kind: 'number', key: 'pf', symbol: 'cos φ', label: 'Power factor', visible: isAc, min: 0, max: 1, limitNote: 'Power factor is cos φ, between 0 and 1.', help: 'Load displacement power factor (lagging). 1 for heaters, about 0.8–0.9 for motors.' },
      { kind: 'number', key: 'f', symbol: 'f', label: 'Frequency', unit: 'Hz', visible: isAc, min: 0, max: 1e4, limitNote: 'Mains frequencies are 50 or 60 Hz; this page accepts 0 to 10 kHz.', help: 'For the skin-effect correction of large conductors.' },
    ],
  },
  {
    kind: 'section',
    title: 'Cable',
    note: 'Click ◎ on the length or the cross-section to solve it for the drop limit.',
    fields: [
      { kind: 'number', key: 'len', symbol: 'L', label: 'Route length', units: U_LEN, unitKey: 'lenUnit', unitFamily: 'none', solvable: true, min: LIM.len[0], max: LIM.len[1], onUnsolve: (_s, root) => (root.solveFor = 'dropPct'), limitNote: 'The one-way route length must be more than 0; this page goes up to 1000 km.', help: 'One-way length from the source to the load (the page counts the return conductor itself).' },
      { kind: 'select', key: 'material', label: 'Conductor', options: [{ value: 'cu', label: 'Copper' }, { value: 'al', label: 'Aluminium' }] },
      {
        kind: 'select', key: 'sizeStd', label: 'Size standard', options: [{ value: 'iec', label: 'IEC 60228 (mm²)' }, { value: 'awg', label: 'AWG / kcmil' }],
        apply: (v, _s, root) => {
          root.areaUnit = v === 'awg' ? 'kcmil' : 'mm²';
        },
      },
      sizeSelect('iec'),
      sizeSelect('awg'),
      { kind: 'number', key: 'area', symbol: 'S', label: 'Cross-section', units: U_AREA, unitKey: 'areaUnit', solvable: true, min: LIM.area[0], max: LIM.area[1], solvedWhen: (_s, root) => root.solveFor === 'size', onSolve: (_s, root) => (root.solveFor = 'size'), onUnsolve: (_s, root) => (root.solveFor = 'dropPct'), limitNote: 'The conductor area must be more than 0; this page goes up to 10 000 mm² (100 cm²).', help: 'Area of one conductor. ◎ picks the smallest standard size (in the chosen standard) that meets the limit.' },
      { kind: 'number', key: 'parallel', symbol: 'n', label: 'Conductors in parallel', integer: true, min: 1, max: 50, limitNote: 'At least one conductor per phase; up to 50 in parallel.', help: 'Parallel conductors per phase (and per return), sharing the current equally.' },
      { kind: 'number', key: 'temp', symbol: 'θ', label: 'Conductor temperature', suffix: '°C', visible: (s) => s.rBasis !== 'annexg', min: -60, max: 250, limitNote: 'Conductor temperatures between −60 °C and 250 °C are covered.', help: 'Operating temperature of the conductor: the insulation rating at full load (70 °C PVC, 90 °C XLPE/EPR; NEC tables use 75 °C), or lower for a lightly loaded cable.' },
      { kind: 'select', key: 'rBasis', label: 'Resistance from', options: [{ value: 'table', label: 'IEC 60228 max R (class 2 Cu)' }, { value: 'rho', label: 'Resistivity at θ ÷ area' }, { value: 'annexg', label: 'IEC 60364 Annex G ρ₁' }], help: 'IEC 60228 gives the maximum DC resistance of standard stranded copper conductors, a few % above ρ/A of the nominal area (aluminium, AWG and non-standard areas fall back to ρ/A). Annex G of IEC 60364-5-52 uses a fixed service resistivity ρ₁ = 1.25·ρ₂₀ (0.0225 Ω·mm²/m Cu, 0.036 Al) and ignores the temperature, as do tables built on it.' },
      { kind: 'number', key: 'x', symbol: 'X′', label: 'Reactance per length', units: U_X, unitKey: 'xUnit', visible: isAc, min: 0, max: 1, limitNote: 'Reactance per length cannot be negative.', help: 'Series reactance of one conductor at the supply frequency. IEC 60364-5-52 Annex G uses 0.08 mΩ/m when nothing better is known (multicore cables); single cores spaced apart reach 0.1–0.2 mΩ/m; take it from the cable datasheet.' },
      { kind: 'toggle', key: 'skin', label: 'Skin effect', on: 'IEC 60287', off: 'Off', visible: isAc },
    ],
  },
  {
    kind: 'section',
    title: 'Limit',
    fields: [
      {
        kind: 'select', key: 'limitStd', label: 'Recommended limit', options: [...Object.entries(LIMITS).map(([value, o]) => ({ value, label: o.label })), { value: 'custom', label: 'Custom' }],
        apply: (v, _s, root) => {
          if (LIMITS[v]) root.limit = LIMITS[v].pct;
        },
      },
      { kind: 'number', key: 'limit', symbol: 'Δu_max', label: 'Drop limit', suffix: '%', min: 0.01, max: 50, limitNote: 'The limit is a percentage of the supply voltage, between 0.01 and 50 %.', help: 'Largest acceptable drop. The target when solving for the length, the size or the current.' },
      { kind: 'number', key: 'dropPct', symbol: 'Δu', label: 'Voltage drop', suffix: '%', output: true, min: 0, max: 1e6, help: 'Calculated drop as a percentage of the supply voltage.' },
    ],
  },
];

// Mode-switch harness note: the length, current and size solves aim at the drop LIMIT, not at the drop of the
// state they start from, so their medium "roundtrip" flags (len ≠ state, dropPct = limit) are expected; the size
// solve also snaps to a standard size. The limit is an input of every mode; the drop % is always an output.
function sync(s: VdState): void {
  // Keep the other load form at the same operating point, so switching "Load given as" changes nothing (§5a).
  const pf = s.system === 'dc' ? 1 : s.pf;
  if (s.v > 0 && pf > 0) {
    if (s.loadBy === 'i' && s.i > 0) s.p = powerFromCurrent(s.system, s.i, s.v, pf);
    else if (s.loadBy === 'p' && s.p > 0) s.i = currentFromPower(s.system, s.p, s.v, pf);
  }
  s.sizeIec = matchSize('iec', s.area)?.name ?? 'Custom';
  s.sizeAwg = matchSize('awg', s.area)?.name ?? 'Custom';
  if (s.limitStd !== 'custom' && (!LIMITS[s.limitStd] || LIMITS[s.limitStd].pct !== s.limit)) s.limitStd = 'custom';
}

const fV = (v: number, d = 4) => si(v, 'V', d);
const fA = (v: number, d = 4) => si(v, 'A', d);
const pc = (x: number, d = 2) => `${x.toFixed(d)} %`;
const fLen = (m: number) => (m >= 1e3 ? si(m, 'm', 4) : `${+m.toPrecision(4)} m`);
const fArea = (a: number) => `${+(a * 1e6).toPrecision(4)} mm²`;

function num(name: string, v: unknown): number {
  if (typeof v !== 'number' || !Number.isFinite(v)) throw new InputError(`${name} is not a number.`, [`${name} needs a finite number, such as 230, 16 or 2.5.`]);
  return v;
}

export function compute(st: VdState): CalcReport {
  try {
    return run(st);
  } catch (e) {
    return { ...errorReport(ID, e), solveFor: st.solveFor };
  }
}

interface Ctx {
  sys: System;
  v: number;
  pf: number;
  f: number;
  temp: number;
  m: Material;
  nPar: number;
  x: number;
  basis: RBasis;
}

const cond = (c: Ctx, area: number) => conductor(c.m, area, c.temp, c.f, c.basis);
/** drop % of a run of length len with current i on conductor area */
function pctOf(c: Ctx, area: number, i: number, len: number): number {
  const k = cond(c, area);
  return (100 * dropApprox(c.sys, i, len, k.r / c.nPar, c.x / c.nPar, c.pf)) / c.v;
}

function run(st: VdState): CalcReport {
  const s: VdState = { ...st };
  sync(s);
  const sol = s.solveFor;
  const fail = (msg: string, detail: ErrorDetailItem[]) => failReport(ID, msg, detail, { solveFor: sol });
  const sys = s.system;
  const v = num('Supply voltage', s.v);
  if (!(v > 0)) throw new InputError('Supply voltage must be more than 0.', ['The drop is a share of the supply voltage.', 'Enter the nominal voltage at the source.']);
  const pf = sys === 'dc' ? 1 : num('Power factor', s.pf);
  if (pf < 0 || pf > 1) throw new InputError('Power factor must be between 0 and 1.', ['The power factor is cos φ of the load: 1 for a resistive load, lower for motors.', 'Enter a value between 0 and 1.']);
  if (sys !== 'dc' && s.loadBy === 'p' && pf === 0)
    throw new InputError('A load given by its power needs a power factor above 0.', ['At a power factor of 0 a load draws current but no active power, so the current cannot be found from the power.', 'Enter the load current instead, or a power factor above 0.']);
  const f = sys === 'dc' || !s.skin ? 0 : num('Frequency', s.f);
  const nPar = num('Conductors in parallel', s.parallel);
  if (!(Number.isInteger(nPar) && nPar >= 1)) throw new InputError('Conductors in parallel must be a whole number of at least 1.', ['Identical conductors in parallel share the current, dividing the resistance and reactance by their number.', 'Enter how many identical conductors share each phase: 1, 2, 3 …']);
  const temp = num('Conductor temperature', s.temp);
  if (temp <= -234) throw new InputError('Conductor temperature is below the range of the resistance model.', ['Conductor resistance falls linearly with temperature and would reach zero near −234 °C for copper; the linear model only holds from about −60 °C to 250 °C.', 'Enter the conductor’s operating temperature.']);
  const x = sys === 'dc' ? 0 : num('Reactance per length', s.x);
  if (x < 0) throw new InputError('Reactance per length cannot be negative.', ['The series reactance of a cable comes from the magnetic field between its conductors and is always positive.', 'Enter the cable’s reactance per metre, typically 0.08 mΩ/m.']);
  const limit = num('Drop limit', s.limit);
  if (!(limit > 0)) throw new InputError('Drop limit must be more than 0.', ['Every cable has some resistance, so a zero drop is impossible.', 'Enter the limit in %, typically 3 or 5 %.']);
  const c: Ctx = { sys, v, pf, f, temp, m: s.material, nPar, x, basis: s.rBasis };

  let i = 0;
  if (sol !== 'current') {
    if (s.loadBy === 'i') i = num('Load current', s.i);
    else {
      const p = num('Load power', s.p);
      i = currentFromPower(sys, p, v, pf);
    }
    if (!(i > 0)) throw new InputError('The load must draw some current.', ['With no load current there is no voltage drop.', 'Enter the load current or power.']);
  }
  let len = sol === 'len' ? 0 : num('Route length', s.len);
  let area = sol === 'size' ? 0 : num('Cross-section', s.area);
  if (sol !== 'len' && !(len > 0)) throw new InputError('Route length must be more than 0.', ['The drop grows with the length of the run; a zero length has no drop at all.', 'Enter the one-way cable length from the source to the load.']);
  if (sol !== 'size' && !(area > 0)) throw new InputError('Cross-section must be more than 0.', ['The current flows through the conductor area; a zero area would have infinite resistance.', 'Enter the conductor size or pick a standard size.']);
  const zEach = (a: number) => {
    const k = cond(c, a);
    return (bFactor(sys) * (k.r * (sys === 'dc' ? 1 : pf) + x * (sys === 'dc' ? 0 : Math.sqrt(1 - pf * pf)))) / nPar;
  };

  // ── solves
  if (sol === 'len') {
    len = (limit / 100) * v / (i * zEach(area));
    if (len > LIM.len[1])
      return fail(`At this current the cable could be longer than 1000 km before the drop reaches ${pc(limit, 1)}.`, ['The drop per metre is so small that the length limit is far beyond any real cable run.', 'Check the load current and the conductor size.']);
  } else if (sol === 'current') {
    i = (limit / 100) * v / (len * zEach(area));
    if (s.loadBy === 'p') s.p = powerFromCurrent(sys, i, v, pf);
    else s.i = i;
  } else if (sol === 'size') {
    const list = sizesOf(s.sizeStd);
    const pick = list.find((z) => pctOf(c, z.area, i, len) <= limit * (1 + 1e-12));
    if (!pick) {
      const big = list[list.length - 1];
      const dBig = pctOf(c, big.area, i, len);
      const nNeed = Math.ceil((nPar * dBig) / limit);
      return fail(`Even the largest ${s.sizeStd === 'iec' ? 'IEC 60228' : 'AWG/kcmil'} size here (${big.name}) drops ${pc(dBig, 2)}, more than the ${pc(limit, 1)} limit.`, [
        'The drop is the current times the impedance of the run, and the impedance falls with the conductor area only until the reactance dominates:',
        { eq: `u = ${sys === 'ac3' ? '√3' : '2'} × I × L × (R′ cos φ + X′ sin φ) / n` },
        `Run conductors in parallel (about ${nNeed} per phase with ${big.name}), shorten the run, raise the supply voltage, or move the load closer to the source.`,
      ]);
    }
    area = pick.area;
  }
  if (sol === 'len') s.len = len;
  if (sol === 'size') s.area = area;

  // ── forward
  const k = cond(c, area);
  const r = k.r / nPar;
  const xe = x / nPar;
  const u = dropApprox(sys, i, len, r, xe, pf);
  const pct = (100 * u) / v;
  const vrExact = receivingExact(sys, v, i, len, r, xe, pf);
  const uExact = v - vrExact;
  const loss = lossOf(sys, i, len, r);
  const pLoad = powerFromCurrent(sys, i, v, pf);
  const lenMax = (limit / 100) * v / (i * zEach(area));
  const iMax = (limit / 100) * v / (len * zEach(area));
  const size = matchSize(s.sizeStd, area);
  const verdict = pct <= limit * (1 + 1e-12) ? (pct <= 0.8 * limit ? 'pass' : 'warn') : 'fail';

  const report: CalcReport = { ...emptyReport(ID), solveFor: sol };
  const { warnings, notes } = report;
  const it = (key: string, label: string, value: number | string | null, unit: string, display: string, extra: Partial<ResultItem> = {}): ResultItem => ({ key, label, value, unit, display, ...extra });
  const primary: ResultItem[] = [];
  if (sol === 'len') primary.push(it('len', 'Maximum length', len, 'm', fLen(len), { symbol: 'L_max', solved: true, primary: true, note: `for ${pc(limit, 1)} drop` }));
  if (sol === 'size') primary.push(it('area', 'Minimum size', area, 'm²', size ? size.name : fArea(area), { symbol: 'S', solved: true, primary: true, note: `${nPar > 1 ? `${nPar} in parallel per ${sys === 'ac3' ? 'phase' : 'conductor'}, ` : ''}${MATERIALS[s.material].name.split(' ')[0].toLowerCase()}, ${pc(pct, 2)} drop` }));
  if (sol === 'current') primary.push(it(s.loadBy === 'p' ? 'p' : 'i', s.loadBy === 'p' ? 'Maximum load power' : 'Maximum load current', s.loadBy === 'p' ? s.p : i, s.loadBy === 'p' ? 'W' : 'A', s.loadBy === 'p' ? si(s.p, 'W', 4) : fA(i), { symbol: s.loadBy === 'p' ? 'P_max' : 'I_max', solved: true, primary: true, note: s.loadBy === 'p' ? `${fA(i, 4)} at ${pc(limit, 1)}` : `for ${pc(limit, 1)} drop` }));
  primary.push(
    it('dropPct', 'Voltage drop', pct, '%', pc(pct, 3), { symbol: 'Δu', solved: true, primary: true, tone: verdict === 'fail' ? 'fail' : verdict === 'warn' ? 'warn' : 'pass', note: `limit ${pc(limit, 1)}` }),
    it('drop', 'Drop', u, 'V', fV(u), { symbol: 'u', primary: true, note: sys === 'ac3' ? 'line-to-line' : 'out and back' }),
    it('vLoad', 'Voltage at the load', v - u, 'V', fV(v - u, 5), { symbol: 'U_load', primary: true }),
    it('loss', 'Power lost in the cable', loss, 'W', si(loss, 'W', 4), { symbol: 'P_loss', primary: true, note: pLoad > 0 ? `${pc((100 * loss) / pLoad, 2)} of the load power` : '' }),
  );
  report.status = verdict === 'fail' ? { text: 'OVER LIMIT', tone: 'fail' } : verdict === 'warn' ? { text: 'NEAR LIMIT', tone: 'warn' } : { text: 'OK', tone: 'pass' };

  const rest: ResultItem[] = [
    it('lenMax', 'Max length for the limit', lenMax, 'm', fLen(lenMax), { symbol: 'L_max', group: 'Limits', note: `${pc(limit, 1)}` }),
    it('iMax', 'Max current for the limit', iMax, 'A', fA(iMax), { symbol: 'I_max', group: 'Limits', note: `at ${fLen(len)}` }),
    it('current', 'Load current', i, 'A', fA(i), { symbol: 'I_B', group: 'Load', note: s.loadBy === 'p' && sol !== 'current' ? `from ${si(pLoad, 'W', 4)}` : '' }),
    it('pLoad', 'Load power', pLoad, 'W', si(pLoad, 'W', 4), { symbol: 'P', group: 'Load', note: 'at nominal voltage' }),
    it('rdc', 'DC resistance', k.rdc, 'Ω/m', `${+(k.rdc * 1e3).toPrecision(4)} Ω/km`, { symbol: 'R′_dc', group: 'Conductor', note: k.basis === 'annexg' ? 'Annex G ρ₁/S, one conductor' : `${k.basis === 'table' ? 'IEC 60228 max' : 'ρ/A'} at ${+temp.toPrecision(4)} °C, one conductor` }),
  ];
  if (sys !== 'dc') {
    rest.push(
      it('rac', 'AC resistance', k.r, 'Ω/m', `${+(k.r * 1e3).toPrecision(4)} Ω/km`, { symbol: 'R′_ac', group: 'Conductor', note: f > 0 ? `skin y_s = ${k.ys.toPrecision(3)}` : 'no skin correction' }),
      it('xOut', 'Reactance', x, 'Ω/m', `${+(x * 1e3).toPrecision(4)} Ω/km`, { symbol: 'X′', group: 'Conductor' }),
      it('vrExact', 'Load voltage (exact phasor)', Number.isFinite(vrExact) ? vrExact : null, 'V', Number.isFinite(vrExact) ? fV(vrExact, 5) : '— (collapses)', { symbol: 'U_r', group: 'Check', note: Number.isFinite(vrExact) ? `drop ${pc((100 * uExact) / v, 3)} vs ${pc(pct, 3)} (code formula)` : '' }),
    );
  }
  rest.push(it('rLoop', 'Run resistance', (sys === 'ac3' ? 1 : 2) * r * len, 'Ω', si((sys === 'ac3' ? 1 : 2) * r * len, 'Ω', 4), { symbol: sys === 'ac3' ? 'R per phase' : 'R loop', group: 'Conductor', note: nPar > 1 ? `${nPar} in parallel` : '' }));
  if (sol !== 'len') rest.push(it('lenOut', 'Route length', len, 'm', fLen(len), { symbol: 'L', group: 'Load' }));

  // warnings
  if (pct > 10) warnings.push(`A ${pc(pct, 1)} drop is far outside normal practice; the load would not see its rated voltage, and a motor would draw more current, so the drop grows further. Use a larger conductor or a shorter run.`);
  else if (verdict === 'fail') warnings.push(`The drop (${pc(pct, 2)}) is over the ${pc(limit, 1)} limit. Use a larger conductor (◎ on the cross-section), keep the run below ${fLen(lenMax)}, or the current below ${fA(iMax, 3)}.`);
  if (k.xs > 2.8) notes.push(`x_s = ${k.xs.toFixed(2)}: the skin effect uses the IEC 60287 large-conductor formula (${k.xs > 3.8 ? 'x_s > 3.8' : '2.8 < x_s ≤ 3.8'}); the AC resistance is ${(1 + k.ys).toFixed(3)} × DC. Proximity effect, not modelled, adds to it for close conductors.`);
  if (sys !== 'dc' && x > 0 && x * Math.sqrt(1 - pf * pf) > k.r * pf) notes.push('The reactance contributes more to the drop than the resistance: a larger conductor helps little; parallel cables, a higher power factor or a higher voltage help more.');
  if (Number.isFinite(vrExact) && sys !== 'dc' && Math.abs(uExact - u) > 0.002 * v) notes.push(`The code formula differs from the exact phasor result by ${pc((100 * Math.abs(uExact - u)) / v, 2)} of the supply here (it neglects the quadrature drop).`);
  if (k.basis === 'rho' && s.material === 'cu' && s.sizeStd === 'iec' && s.rBasis === 'table') notes.push('The area is not an IEC 60228 size, so the resistance comes from the resistivity and the nominal area.');
  if (s.material === 'al' && area < 16e-6) notes.push('Aluminium conductors below 16 mm² are not permitted for fixed wiring in many codes (IEC 60364-5-52 §524).');
  notes.push(`Constant load current, balanced ${sys === 'ac3' ? 'three-phase' : 'circuit'}; resistance ${s.rBasis === 'annexg' ? 'from the Annex G service resistivity' : `at ${+temp.toPrecision(4)} °C`}${sys !== 'dc' ? '; proximity effect and the voltage-dependence of the load are not modelled' : ''}.`);

  report.results = [...primary, ...rest];
  report.summary = `${SYS[sys]} ${fV(v, 4)} · ${fA(i, 3)} · ${fLen(len)} of ${size ? size.name : fArea(area)} ${s.material === 'cu' ? 'Cu' : 'Al'}${nPar > 1 ? ` (${nPar} in parallel per ${sys === 'ac3' ? 'phase' : 'conductor'})` : ''} → ${pc(pct, 2)}`;
  report.details = { sys, v, i, len, area, r, x: xe, pf, u, pct, vrExact: Number.isFinite(vrExact) ? vrExact : null, loss, k, lenMax, iMax, nPar };
  report.tables = [sizeTable(s, c, i, len, limit)];
  report.graphs = graphs(s, c, i, len, area, limit, pct);
  return report;
}

function sizeTable(s: VdState, c: Ctx, i: number, len: number, limit: number): TableSpec {
  const list = sizesOf(s.sizeStd);
  const rows = list.map((z) => {
    const k = cond(c, z.area);
    const u = dropApprox(c.sys, i, len, k.r / c.nPar, c.x / c.nPar, c.pf);
    return { size: z.name, r: k.r * 1e3, u, pct: (100 * u) / c.v, loss: lossOf(c.sys, i, len, k.r / c.nPar) };
  });
  return {
    id: 'sizes',
    title: `Drop for every ${s.sizeStd === 'iec' ? 'IEC 60228' : 'AWG / kcmil'} size at ${fA(i, 3)} over ${fLen(len)}`,
    columns: [
      { key: 'size', label: 'Size', align: 'left' },
      { key: 'r', label: 'R′ (Ω/km)' },
      { key: 'u', label: 'Drop', unit: 'V' },
      { key: 'pct', label: 'Drop', unit: '%' },
      { key: 'loss', label: 'Loss', unit: 'W' },
    ],
    rows,
    rowTones: rows.map((r) => (r.pct > limit ? 'fail' : r.pct > 0.8 * limit ? 'warn' : 'pass')),
    display: rows.map((r) => ({ size: `${r.size}${c.nPar > 1 ? ` (${c.nPar} in parallel)` : ''}`, r: r.r.toPrecision(4), u: fV(r.u, 4), pct: pc(r.pct, 2), loss: si(r.loss, 'W', 3) })),
    note: `Same current, length, temperature and reactance. Green: within 80 % of the ${pc(limit, 1)} limit; yellow: within the limit; red: over it.`,
  };
}

function graphs(s: VdState, c: Ctx, i: number, len: number, area: number, limit: number, pct: number): GraphSpec[] {
  const list = sizesOf(s.sizeStd);
  const here = matchSize(s.sizeStd, area);
  const down = [...list].reverse().find((z) => z.area < area * (1 - 1e-4));
  const near: Size[] = down ? [down] : [];
  const lMax = Math.max(2 * len, 1.3 * (limit / pct) * len);
  const ls = Array.from({ length: 121 }, (_, k) => (lMax * k) / 120);
  const series = [
    { label: here ? here.name : fArea(area), x: ls, y: ls.map((l) => pctOf(c, area, i, l)), width: 2.4 },
    ...near.map((z) => ({ label: z.name, x: ls, y: ls.map((l) => pctOf(c, z.area, i, l)), color: '#9a8f7a', width: 1.3, dash: [5, 3] })),
  ];
  const up = list.find((z) => z.area > area * (1 + 1e-4));
  if (up) series.push({ label: up.name, x: ls, y: ls.map((l) => pctOf(c, up.area, i, l)), color: '#4f8a8b', width: 1.3, dash: [5, 3] });
  const g1: GraphSpec = {
    id: 'drop-vs-length',
    title: 'Drop vs length',
    x: { label: 'Route length L', unit: 'm' },
    y: [{ id: 'p', label: 'Voltage drop', unit: '%', includeZero: true }],
    series: series.map((q) => ({ ...q, axis: 'p' })),
    hlines: [{ value: limit, label: `limit ${pc(limit, 1)}`, axis: 'p', color: '#8b1e1e', dash: [4, 4], width: 1.2 }],
    markers: [{ x: len, y: pct, axis: 'p', label: pc(pct, 2) }],
  };
  const g2: GraphSpec = {
    id: 'drop-vs-size',
    title: 'Drop vs size',
    subtitle: `Standard ${s.sizeStd === 'iec' ? 'IEC 60228' : 'AWG / kcmil'} sizes at ${fA(i, 3)} over ${fLen(len)}`,
    x: { label: 'Conductor cross-section', unit: 'mm²', log: true },
    y: [{ id: 'p', label: 'Voltage drop', unit: '%', log: true }],
    series: [{ label: 'Drop', x: list.map((z) => z.area * 1e6), y: list.map((z) => pctOf(c, z.area, i, len)), axis: 'p', width: 2 }],
    hlines: [{ value: limit, label: `limit ${pc(limit, 1)}`, axis: 'p', color: '#8b1e1e', dash: [4, 4], width: 1.2 }],
    markers: [{ x: area * 1e6, y: pct, axis: 'p', label: here ? here.name : fArea(area) }],
  };
  const out = [g1, g2];
  if (c.sys !== 'dc') {
    const pfs = Array.from({ length: 101 }, (_, k) => 0.3 + (0.7 * k) / 100);
    out.push({
      id: 'drop-vs-pf',
      title: 'Drop vs PF',
      subtitle: 'Same current: the reactive part of the drop grows as the power factor falls',
      x: { label: 'Power factor cos φ', unit: '' },
      y: [{ id: 'p', label: 'Voltage drop', unit: '%', includeZero: true }],
      series: [{ label: 'Drop', x: pfs, y: pfs.map((p) => pctOf({ ...c, pf: p }, area, i, len)), axis: 'p', width: 2 }],
      hlines: [{ value: limit, label: `limit ${pc(limit, 1)}`, axis: 'p', color: '#8b1e1e', dash: [4, 4], width: 1.2 }],
      markers: [{ x: c.pf, y: pct, axis: 'p', label: pc(pct, 2) }],
    });
  }
  return out;
}

export const def: CalcDef<VdState> = {
  id: ID,
  version: '0.1.0',
  method:
    'Code voltage-drop formula u = b·I·L·(R′ cos φ + X′ sin φ), b = 2 (DC, single-phase) or √3 (three-phase line-to-line), with λ = 0.08 mΩ/m default reactance (IEC 60364-5-52:2009 Annex G; NEC Ch. 9 Table 9 note 2) and the exact phasor result as a check; R′ from IEC 60228 class-2 maxima or ρ(T)/A (IEC 60028, IEC 60889), skin effect per IEC 60287-1-1; limits from IEC 60364-5-52 Table G.52.1 and NEC 210.19(A)/215.2(A) notes; length and current solved in closed form, size by search of the standard sizes.',
  fields,
  defaults,
  sync,
  solve: {
    default: 'dropPct',
    analysis: 'dropPct',
    options: [
      { key: 'dropPct', label: 'Voltage drop of the run (analysis)' },
      { key: 'len', label: 'Maximum length for the limit' },
      { key: 'size', label: 'Minimum standard size for the limit' },
      { key: 'current', label: 'Maximum load current (or power) for the limit' },
    ],
  },
  compute,
  examples: [
    { id: 'ac1-230', label: '230 V single-phase, 20 A over 30 m of 2.5 mm² Cu (5 % limit)', state: defaults() },
    {
      id: 'ac3-motor-size', label: '400 V three-phase motor feeder, 63 A at PF 0.85 over 80 m: minimum size for 3 %',
      state: { ...defaults(), solveFor: 'size', system: 'ac3', v: 400, loadBy: 'i', i: 63, pf: 0.85, f: 50, len: 80, lenUnit: 'm', material: 'cu', sizeStd: 'iec', area: 16e-6, areaUnit: 'mm²', parallel: 1, temp: 70, rBasis: 'table', x: 0.08e-3, xUnit: 'mΩ/m', skin: true, limitStd: 'iec-a-light', limit: 3 },
    },
    {
      id: 'us-branch', label: 'US 120 V branch circuit: 15 A over 100 ft of 12 AWG at 75 °C (NEC 3 %)',
      state: { ...defaults(), solveFor: 'dropPct', system: 'ac1', v: 120, loadBy: 'i', i: 15, pf: 1, f: 60, len: 30.48, lenUnit: 'ft', material: 'cu', sizeStd: 'awg', area: sizesOf('awg').find((z) => z.name === '12 AWG')!.area, areaUnit: 'kcmil', parallel: 1, temp: 75, rBasis: 'rho', x: 0.054 / 304.8, xUnit: 'Ω/kft', skin: true, limitStd: 'nec-branch', limit: 3 },
    },
    {
      id: 'dc-12v-len', label: '12 V DC, 10 A on 10 AWG: maximum run for a 3 % drop',
      state: { ...defaults(), solveFor: 'len', system: 'dc', v: 12, loadBy: 'i', i: 10, len: 5, lenUnit: 'm', material: 'cu', sizeStd: 'awg', area: sizesOf('awg').find((z) => z.name === '10 AWG')!.area, areaUnit: 'kcmil', parallel: 1, temp: 30, rBasis: 'rho', limitStd: 'custom', limit: 3 },
    },
    {
      id: 'schneider-g', label: 'Electrical Installation Guide example: 35 mm² Cu, 50 m, 100 A at 0.8 to a 400 V motor (Annex G ρ₁)',
      state: { ...defaults(), solveFor: 'dropPct', system: 'ac3', v: 400, loadBy: 'i', i: 100, pf: 0.8, f: 50, len: 50, lenUnit: 'm', material: 'cu', sizeStd: 'iec', area: 35e-6, areaUnit: 'mm²', parallel: 1, temp: 70, rBasis: 'annexg', x: 0.08e-3, xUnit: 'mΩ/m', skin: false, limitStd: 'iec-a-other', limit: 5 },
    },
    {
      id: 'lighting-pmax', label: '230 V lighting circuit, 1.5 mm² over 40 m: maximum load power for 3 %',
      state: { ...defaults(), solveFor: 'current', system: 'ac1', v: 230, loadBy: 'p', pUnit: 'kW', pf: 1, f: 50, len: 40, lenUnit: 'm', material: 'cu', sizeStd: 'iec', area: 1.5e-6, areaUnit: 'mm²', parallel: 1, temp: 70, rBasis: 'table', x: 0.08e-3, xUnit: 'mΩ/m', skin: true, limitStd: 'iec-a-light', limit: 3 },
    },
  ],
};
