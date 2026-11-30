/** BLDC motor operating point — calculator definition (inputs, solve-for, report). DOM-free. */

import type { CalcDef, CalcReport, ErrorDetailItem, GraphSpec, ResultItem, TableSpec } from '@/core/calc/types';
import { InputError, errorReport, failReport } from '@/core/calc/types';
import type { FieldSpec } from '@/core/form/form';
import { si } from '@/core/units';
import { U_KT, U_KV, U_SPEED as U_SPEED_DC, U_TORQUE } from '../dc-motor-speed/def';
import { windingResistance } from '../dc-motor-speed/model';
import { RPM, bldcPoint, kFor, loadTorque, maxSpeedAnyK, modCeiling, motorFigures, operatingPoint, phaseCurrents, voltageFor, type Drive, type Load, type MotorParams } from './model';

export interface BldcMotorState {
  solveFor: 'n' | 'v' | 'kv' | 'tL';
  drive: Drive;
  /** which motor constant is entered; the other is derived */
  kForm: 'kv' | 'kt';
  /** speed constant, rad/s per V */
  kv: number;
  kvUnit: string;
  /** torque constant (line-to-line / DC-equivalent convention), N·m/A */
  kt: number;
  ktUnit: string;
  /** line-to-line terminal resistance at 25 °C, Ω */
  r: number;
  i0: number;
  p: number;
  v: number;
  load: Load;
  /** constant load: the shaft torque; fan load: the torque at nRef */
  tL: number;
  tLUnit: string;
  nRef: number;
  nRefUnit: string;
  n: number;
  nUnit: string;
  tW: number;
  iMax: number | null;
}

const ID = 'motor/bldc-motor';
/** krad/s lets the core rescale a large solved speed shown in rad/s. */
const U_SPEED: Record<string, number> = { ...U_SPEED_DC, 'krad/s': 1000 };

/** maxon EC 45 flat 70 W, 24 V winding (651614, catalogue page EN 21-299): K_v 236 rpm/V, R 0.573 Ω, I₀ 270 mA, 8 pole pairs, nominal torque 134 mN·m. */
export const defaults = (): BldcMotorState => ({
  solveFor: 'n',
  drive: 'block',
  kForm: 'kv',
  kv: 236 * RPM,
  kvUnit: 'rpm/V',
  kt: 1 / (236 * RPM),
  ktUnit: 'mN·m/A',
  r: 0.573,
  i0: 0.27,
  p: 8,
  v: 24,
  load: 'const',
  tL: 0.134,
  tLUnit: 'mN·m',
  nRef: 5000 * RPM,
  nRefUnit: 'rpm',
  n: 5000 * RPM,
  nUnit: 'rpm',
  tW: 25,
  iMax: null,
});

const DRIVE_LABEL: Record<Drive, string> = {
  block: 'Block (six-step, trapezoidal)',
  svpwm: 'Sinusoidal, space-vector PWM',
  spwm: 'Sinusoidal, sine-triangle PWM',
};

const kvGiven = (root: any) => root.kForm !== 'kt';
const unsolveK = (root: any, form: 'kv' | 'kt') => {
  root.kForm = form;
  if (root.solveFor === 'kv') root.solveFor = 'n';
};

const fields: FieldSpec[] = [
  {
    kind: 'section',
    title: 'Motor (datasheet)',
    fields: [
      {
        kind: 'number', key: 'kv', symbol: 'K_v', label: 'Speed/volt', units: U_KV, unitKey: 'kvUnit', min: 0.01, max: 1e6, solvable: true,
        solvedWhen: (_s, root) => root.solveFor === 'kv' || !kvGiven(root), onSolve: (_s, root) => (root.solveFor = 'kv'), onUnsolve: (_s, root) => unsolveK(root, 'kv'),
        limitNote: 'The speed constant is the no-load speed per volt; a motor with none makes no back-EMF and no torque.',
        help: 'Ideal no-load speed per volt of DC supply (line-to-line convention). K_v = 60/(2π·K_t) rpm/V. ◎ on the entered constant solves the motor constant for a target speed.',
      },
      {
        kind: 'number', key: 'kt', symbol: 'K_t', label: 'Torque/amp', units: U_KT, unitKey: 'ktUnit', min: 1e-6, max: 100, solvable: true,
        solvedWhen: (_s, root) => root.solveFor === 'kv' || kvGiven(root), onSolve: (_s, root) => (root.solveFor = 'kv'), onUnsolve: (_s, root) => unsolveK(root, 'kt'),
        limitNote: 'The torque constant is the torque per ampere; a motor with none makes no torque.',
        help: 'Torque per DC-equivalent ampere, equal to the line-to-line back-EMF constant in V·s/rad (maxon and Faulhaber quote it this way). For FOC per phase A_rms it is √1.5 times larger: see the conventions table.',
      },
      { kind: 'number', key: 'r', symbol: 'R_LL', label: 'Resistance L-L', unit: 'Ω', min: 1e-5, max: 1e5, limitNote: 'Every winding has some resistance; it is what limits the stall current.', help: 'Terminal resistance phase to phase at 25 °C (two phases of a wye winding in series). The winding temperature below scales it.' },
      { kind: 'number', key: 'i0', symbol: 'I₀', label: 'No-load current', unit: 'A', min: 0, max: 1e3, help: 'DC supply current with nothing on the shaft. It stands for friction and iron loss, as a constant torque K_t·I₀. 0 = ideal motor.' },
      { kind: 'number', key: 'p', symbol: 'p', label: 'Pole pairs', min: 1, max: 100, integer: true, help: 'Magnet poles ÷ 2 (a 14-magnet outrunner has 7). Sets the electrical frequency and the commutation rate, not the torque.' },
    ],
  },
  {
    kind: 'section',
    title: 'Drive & load',
    fields: [
      { kind: 'select', key: 'drive', label: 'Drive', options: (Object.keys(DRIVE_LABEL) as Drive[]).map((value) => ({ value, label: DRIVE_LABEL[value] })), help: 'Block commutation drives two phases at a time; sinusoidal (FOC) drives all three. Space-vector PWM reaches a line-to-line peak of V_dc, sine-triangle PWM only 0.866·V_dc.' },
      { kind: 'number', key: 'v', symbol: 'V_dc', label: 'Supply voltage', unit: 'V', min: 0, max: 1e4, solvable: true, help: 'DC bus voltage at full throttle (100 % duty). For part throttle enter duty × supply.' },
      {
        kind: 'select', key: 'load', label: 'Load', options: [{ value: 'const', label: 'Constant torque' }, { value: 'fan', label: 'Fan / propeller (T ∝ n²)' }],
        // T_L changes meaning (constant torque ↔ torque at n_ref): a solved load goes back to the speed analysis, and an
        // overhauling (negative) constant load becomes its magnitude, since a fan only takes power
        apply: (v, st) => {
          if (st.solveFor === 'tL') st.solveFor = 'n';
          if (v === 'fan' && st.tL < 0) st.tL = -st.tL;
        },
        help: 'A fan or propeller needs torque rising with the square of speed (the affinity law), so the speed settles where the motor and load curves cross.' },
      { kind: 'number', key: 'tL', symbol: 'T_L', label: 'Load torque', units: U_TORQUE, unitKey: 'tLUnit', min: -1e4, max: 1e4, solvable: true, help: 'Torque at the shaft. Fan/propeller load: the torque it needs at the reference speed n_ref. Negative = the load drives the shaft (constant load only).' },
      { kind: 'number', key: 'nRef', symbol: 'n_ref', label: 'At speed', units: U_SPEED, unitKey: 'nRefUnit', min: 1e-3, max: 1e6, visible: (_s, r) => r.load === 'fan', limitNote: 'The reference speed sets the scale of the n² load curve, so it must be above 0.', help: 'Speed at which the fan or propeller needs T_L (from its data or a measurement).' },
      { kind: 'number', key: 'n', symbol: 'n', label: 'Speed', units: U_SPEED, unitKey: 'nUnit', min: 0, max: 1e6, solvable: true, limitNote: 'This page models the motor turning forwards (the drive commutates from the rotor position).', help: 'Shaft speed. Solve V_dc, K_v or T_L to design for a target speed.' },
    ],
  },
  {
    kind: 'section',
    title: 'Limits & temperature',
    fields: [
      { kind: 'number', key: 'tW', symbol: 'ϑ_W', label: 'Winding temp.', suffix: '°C', min: -60, max: 250, help: 'R rises 0.39 %/K for copper (IEC 60028). Magnet weakening with heat is not modelled. The BLDC Thermal page finds this temperature.' },
      { kind: 'number', key: 'iMax', symbol: 'I_N', label: 'Max continuous I', unit: 'A', min: 0, max: 1e4, optional: true, zeroHint: 'not set', help: 'Thermal current limit, DC-equivalent, for a warning only (maxon quotes its nominal current as about T_N/K_t, without I₀). Leave blank to skip.' },
    ],
  },
];

const NAME: Record<string, string> = { kv: 'Speed constant', kt: 'Torque constant', r: 'Resistance', i0: 'No-load current', p: 'Pole pairs', v: 'Supply voltage', tL: 'Load torque', nRef: 'Reference speed', n: 'Speed', tW: 'Winding temperature' };
const fmtRpm = (w: number) => `${(w / RPM).toFixed(Math.abs(w / RPM) < 100 ? 2 : 0)} rpm`;
const fmtT = (t: number) => si(t, 'N·m', 4);
const pct = (x: number) => `${(x * 100).toFixed(1)} %`;
const MOTOR_EQ: ErrorDetailItem = { eq: 'm·V_dc = K·ω + R_LL·(I₀ + T_L / K)' };

export function compute(st: BldcMotorState): CalcReport {
  try {
    return run(st);
  } catch (e) {
    return { ...errorReport(ID, e), solveFor: st.solveFor };
  }
}

function run(st: BldcMotorState): CalcReport {
  for (const k of ['kv', 'kt', 'r', 'i0', 'p', 'v', 'tL', 'nRef', 'n', 'tW'] as const) {
    if (typeof st[k] !== 'number' || !Number.isFinite(st[k])) throw new InputError(`${NAME[k]} is not a number.`, [`${NAME[k]} needs a finite number for the motor equations to give an answer.`, 'Type a number (SI prefixes such as 4k7 or 2.2m work), taking the motor values from its datasheet.']);
  }
  if (!(st.r > 0)) throw new InputError('Resistance must be more than 0.', ['Every winding has some resistance, and it is what limits the stall current (V / R); with none the motor would draw an unlimited current at standstill.', 'Take the phase-to-phase value from the datasheet, or measure it between two motor leads with the shaft held.']);
  if (st.i0 < 0) throw new InputError('No-load current cannot be negative.', ['The no-load current is what the motor draws spinning with nothing on the shaft, to overcome its own friction and iron loss, so it is 0 A or more.', 'Enter the datasheet value, or 0 for an ideal motor.']);
  if (!(st.p >= 1)) throw new InputError('Pole pairs must be 1 or more.', ['A permanent-magnet rotor has at least one north and one south pole, so at least one pole pair.', 'Count the magnets and halve the number (a 14-magnet outrunner has 7 pole pairs).']);
  const s: BldcMotorState = { ...st };
  const m = modCeiling(s.drive);
  const rHot = windingResistance(s.r, s.tW);
  if (!(rHot > 0)) throw new InputError(`The winding temperature (${String(s.tW).replace('-', '−')} °C) is too low for this resistance model.`, ['Copper resistance is scaled linearly with temperature (about 0.4 % per kelvin), and that line reaches zero near −235 °C, where the model no longer means anything.', 'Enter a winding temperature of −60 °C or more.']);
  if (s.load === 'fan' && s.tL < 0 && s.solveFor !== 'tL') throw new InputError('A fan or propeller load torque cannot be negative.', ['A fan or propeller always takes power from the shaft, so the torque it needs at the reference speed is positive.', 'Enter it as a positive number, or pick the constant-torque load for a load that drives the shaft.']);
  if (s.load === 'fan' && !(s.nRef > 0)) throw new InputError('Reference speed must be more than 0.', ['The fan or propeller torque is scaled from its value at the reference speed with the square of speed, so the reference speed must be above 0.', 'Enter the speed at which the load torque was measured or specified.']);

  let k = s.kForm === 'kt' ? s.kt : 1 / s.kv;
  if (s.solveFor !== 'kv' && !(k > 0 && Number.isFinite(k)))
    throw new InputError(`${s.kForm === 'kt' ? 'Torque constant' : 'Speed constant'} must be more than 0.`, ['The torque constant is the torque per ampere, and the speed constant (its inverse) the speed per volt. A motor with neither makes no torque and no back-EMF.', 'Take it from the datasheet, or measure the no-load speed at a known voltage.']);

  const warnings: string[] = [];
  const notes: string[] = [];
  const tAt = (w: number) => loadTorque(s.load, s.tL, s.nRef, w);

  // ── solve-for (closed-form inverses of the one forward model)
  let kOther: number | null = null;
  // A target speed of 0 (a stalled state) does not fix the motor constant: keep the entered one and analyse it.
  const kvAtStall = s.solveFor === 'kv' && !(s.n > 0);
  if (kvAtStall && !(k > 0 && Number.isFinite(k))) throw new InputError('The target speed must be more than 0 to find the motor constant.', ['At standstill there is no back-EMF, so the speed does not depend on the motor constant and no single value can be found.', 'Enter the speed the motor should reach under the load.']);
  if (s.solveFor === 'kv' && !kvAtStall) {
    const vEff = m * s.v;
    const t = tAt(s.n);
    if (!(vEff > rHot * s.i0)) return failReport(ID, `The supply voltage (${si(s.v, 'V', 3)}) is too low to overcome friction (needs more than ${si((rHot * s.i0) / m, 'V', 3)}).`, ['With any motor constant, the no-load current alone drops R_LL·I₀ across the winding before any back-EMF is left for speed:', MOTOR_EQ, 'Raise the supply voltage or check the no-load current and resistance.'], { solveFor: s.solveFor });
    const roots = kFor(vEff, rHot, s.i0, s.n, t);
    if (!roots) {
      const wMax = s.load === 'fan' ? Math.cbrt(((vEff - rHot * s.i0) ** 2 * s.nRef * s.nRef) / (4 * rHot * s.tL)) : maxSpeedAnyK(vEff, rHot, s.i0, t);
      return failReport(ID, `No speed constant reaches ${fmtRpm(s.n)} at this load on ${si(s.v, 'V', 3)}: with this resistance the most is ${fmtRpm(wMax)}.`, [
        'A higher speed constant (fewer turns) raises the no-load speed but also the current the load needs, and the resistance drop eats the voltage. With the resistance held fixed, the best constant puts the operating point at half the no-load speed:',
        MOTOR_EQ,
        `Here that peak is ${fmtRpm(wMax)}. A rewound motor with fewer turns also has a lower resistance (R scales with turns²), so lower the resistance with the constant, raise the supply, or lower the speed or load.`,
      ], { solveFor: s.solveFor });
    }
    k = roots.hi;
    kOther = roots.lo;
    s.kv = 1 / k;
    s.kt = k;
  } else {
    s.kv = 1 / k;
    s.kt = k;
  }
  if (s.solveFor === 'v') {
    const vEff = voltageFor(k, rHot, s.i0, s.n, tAt(s.n));
    s.v = vEff / m;
    if (s.v < 0)
      return failReport(ID, `The load torque (${fmtT(s.tL)}) alone drives the shaft faster than ${fmtRpm(s.n)}, so the supply would have to be negative (${si(s.v, 'V', 3)}).`, [
        'The supply must cover the back-EMF, which rises with speed, plus the voltage the current drops across the winding:',
        MOTOR_EQ,
        `A negative load torque is an overhauling load. To hold only ${fmtRpm(s.n)} the drive would have to brake it, which this page does not model. Raise the speed target or check the sign of the load torque.`,
      ], { solveFor: s.solveFor });
  }
  if (s.solveFor === 'tL') {
    if (s.load === 'fan' && !(s.n > 0)) return failReport(ID, 'The speed must be more than 0 to find a fan or propeller load.', ['A fan or propeller needs no torque at standstill, so every load curve passes through 0 rpm and none can be picked out.', 'Enter the speed the motor should reach.'], { solveFor: s.solveFor });
    const t = k * ((m * s.v - k * s.n) / rHot - s.i0);
    s.tL = s.load === 'fan' ? t * (s.nRef / s.n) ** 2 : t;
    const n0 = (m * s.v - rHot * s.i0) / k;
    if (s.load === 'fan' && s.tL < 0)
      return failReport(ID, n0 > 0 ? `The motor cannot reach ${fmtRpm(s.n)} on ${si(s.v, 'V', 3)} even with no load (no-load speed ${fmtRpm(n0)}).` : `The motor cannot turn on ${si(s.v, 'V', 3)} at all: friction alone needs more than ${si((rHot * s.i0) / m, 'V', 3)}.`, [
        'Without load the motor runs at its no-load speed, where the back-EMF plus the friction drop equal the supply:',
        MOTOR_EQ,
        'A fan or propeller only adds load, so the speed target must be below the no-load speed. Raise the supply voltage, use a higher speed constant, or lower the speed.',
      ], { solveFor: s.solveFor });
  }

  const mp: MotorParams = { v: m * s.v, r: rHot, k, i0: s.i0 };
  const op = bldcPoint(mp, s.load, s.tL, s.nRef);
  if (s.solveFor === 'n') s.n = op.speed;
  const fig = motorFigures(mp);
  const tShaft = op.torque;

  let status: CalcReport['status'];
  if (!(s.v > 0)) {
    // no supply: nothing to stall against, the motor simply stands still
    status = { text: 'STOPPED', tone: 'warn' };
    warnings.push('No supply voltage: the motor stands still and draws no current. Enter the supply (DC bus) voltage.');
  } else if (op.regime === 'held') {
    status = { text: 'STALLED', tone: 'fail' };
    if (!fig.valid) warnings.push(`The supply does not overcome friction: the drive needs more than ${si((s.i0 * rHot) / m, 'V', 3)}. The motor will not turn and draws the stall current ${si(op.current, 'A', 3)} unless the controller limits it.`);
    else warnings.push(`The load torque ${fmtT(s.tL)} is above the stall torque ${fmtT(fig.stallTorque)}: the motor stalls and draws ${si(op.current, 'A', 3)} unless the controller limits the current. Raise the supply, gear down, or use a larger motor.`);
  }
  const overI = s.iMax != null && s.iMax > 0 && Math.abs(op.current) > s.iMax;
  if (overI) warnings.push(`Current ${si(op.current, 'A', 3)} is above the continuous rating ${si(s.iMax!, 'A', 3)}: the winding overheats in continuous duty. Only short bursts are allowed (check them on the BLDC Thermal page).`);
  if (kvAtStall) warnings.push('A target speed of 0 does not fix the motor constant (any motor that stalls gives it), so the entered constant is kept. Enter the speed the motor should reach.');
  if (s.tW > 155) warnings.push(`Winding temperature ${s.tW} °C is above the 155 °C of insulation class F, the usual limit for small motors.`);
  if (fig.valid && s.i0 > 0.5 * fig.stallCurrent) warnings.push('The no-load current is more than half the stall current: check R and I₀; the constant-friction model is doubtful here.');
  if (tShaft < 0 && op.speed > 0) notes.push('Negative load torque: the load drives the shaft; where the current is negative the motor generates back into the supply.');
  if (kOther != null && Number.isFinite(kOther) && kOther > 0)
    notes.push(`A second speed constant, ${((1 / kOther) / RPM).toPrecision(4)} rpm/V, also gives this speed, but on the steep side of the characteristic (below half the no-load speed) with ${si(s.i0 + tShaft / kOther, 'A', 3)}; the page shows the low-current one.`);

  const ph = phaseCurrents(s.drive, op.current);
  const iDc = m * op.current; // power balance through an ideal inverter: V_dc·I_dc = m·V_dc·I
  const fe = (s.p * op.speed) / (2 * Math.PI);
  const item = (key: string, label: string, value: number | null, unit: string, display: string, extra: Partial<ResultItem> = {}): ResultItem => ({ key, label, value, unit, display, ...extra });
  const primary: ResultItem[] = [];
  if (s.solveFor === 'v') primary.push(item('v', 'Supply voltage', s.v, 'V', si(s.v, 'V', 4), { symbol: 'V_dc', solved: true, primary: true, note: `for ${fmtRpm(s.n)} at ${fmtT(tShaft)}` }));
  const kvItem = item('kv', 'Speed constant', 1 / k, 'rad/s/V', `${(1 / k / RPM).toPrecision(4)} rpm/V`, { symbol: 'K_v', solved: s.solveFor === 'kv' || s.kForm === 'kt' });
  if (s.solveFor === 'kv') primary.push({ ...kvItem, primary: true, note: `K_t = ${si(k, 'N·m/A', 4)}` });
  if (s.solveFor === 'tL') primary.push(item('tL', s.load === 'fan' ? 'Load at n_ref' : 'Load torque', s.tL, 'N·m', fmtT(s.tL), { symbol: 'T_L', solved: true, primary: true, note: s.load === 'fan' ? `${fmtT(tShaft)} at ${fmtRpm(s.n)}` : `at ${fmtRpm(s.n)} on ${si(s.v, 'V', 3)}` }));
  const pctNoLoad = fig.valid && fig.noLoadSpeed > 0 ? ` · ${((op.speed / fig.noLoadSpeed) * 100).toFixed(1)} % of no-load` : '';
  // with a K_v solve at a 0 target the entered constant is kept, so show the speed it actually gives
  const nShow = kvAtStall ? op.speed : s.n;
  primary.push(item('n', 'Speed', nShow, 'rad/s', fmtRpm(nShow), { symbol: 'n', solved: s.solveFor === 'n', primary: true, tone: status ? 'fail' : '', note: `${si(nShow, 'rad/s', 4)}${pctNoLoad}` }));
  primary.push(item('current', 'Current', op.current, 'A', si(op.current, 'A', 4), { symbol: 'I', primary: true, tone: overI ? 'warn' : '', note: s.drive === 'block' ? 'DC link = phase (block)' : `DC-equiv. · phase ${si(ph.rms, 'A', 3)} rms` }));
  primary.push(item('pOut', 'Output power', op.pOut, 'W', si(op.pOut, 'W', 4), { symbol: 'P_out', primary: true, note: `input ${si(op.pIn, 'W', 4)}` }));
  primary.push(item('efficiency', 'Efficiency', op.pIn > 0 && op.pOut > 0 ? op.efficiency : null, '', op.pIn > 0 && op.pOut > 0 ? pct(op.efficiency) : '—', { symbol: 'η', primary: true, note: fig.valid ? `max ${pct(fig.maxEfficiency)}` : undefined }));

  const gC = 'Motor constants';
  const gX = `Characteristic at ${si(s.v, 'V', 3)}`;
  const gO = 'Operating point';
  const dash = (x: ResultItem): ResultItem => (fig.valid ? x : { ...x, value: null, display: '—', note: 'motor cannot overcome friction at this supply' });
  const rest: ResultItem[] = [
    item('kt', 'Torque constant', k, 'N·m/A', si(k, 'N·m/A', 4), { symbol: 'K_t', group: gC, solved: s.solveFor === 'kv' || s.kForm === 'kv', note: `= ${(k * RPM * 1000).toPrecision(4)} V/krpm L-L` }),
    ...(s.solveFor === 'kv' ? [] : [{ ...kvItem, group: gC }]),
    item('rHot', 'Resistance at ϑ_W', rHot, 'Ω', si(rHot, 'Ω', 4), { symbol: 'R_LL(ϑ)', group: gC, note: s.tW !== 25 ? `${si(s.r, 'Ω', 4)} at 25 °C` : 'phase to phase' }),
    item('gradient', 'Speed–torque gradient', fig.gradient, 'rad/s/(N·m)', `${(fig.gradient / RPM / 1000).toPrecision(4)} rpm/mN·m`, { symbol: 'Δn/ΔT', group: gC, note: 'R_LL/K²' }),
    item('vEff', 'Line-line voltage ceiling', m * s.v, 'V', si(m * s.v, 'V', 4), { symbol: 'm·V_dc', group: gC, note: s.drive === 'spwm' ? 'sine-triangle PWM: 0.866·V_dc' : 'L-L peak = V_dc' }),
    dash(item('noLoadSpeed', 'No-load speed', fig.noLoadSpeed, 'rad/s', fmtRpm(fig.noLoadSpeed), { symbol: 'n₀', group: gX, note: `ideal K_v·V: ${fmtRpm((m * s.v) / k)}` })),
    item('noLoadCurrent', 'No-load current', s.i0, 'A', si(s.i0, 'A', 4), { symbol: 'I₀', group: gX }),
    item('stallCurrent', 'Stall current', fig.stallCurrent, 'A', si(fig.stallCurrent, 'A', 4), { symbol: 'I_A', group: gX, note: 'm·V_dc / R_LL, unless current-limited' }),
    dash(item('stallTorque', 'Stall torque', fig.stallTorque, 'N·m', fmtT(fig.stallTorque), { symbol: 'T_H', group: gX })),
    dash(item('maxPower', 'Max output power', fig.maxPower, 'W', si(fig.maxPower, 'W', 4), { symbol: 'P_max', group: gX, note: `at ${fmtT(fig.maxPowerTorque)}` })),
    dash(item('maxEfficiency', 'Peak efficiency', fig.maxEfficiency, '', pct(fig.maxEfficiency), { symbol: 'η_max', group: gX, note: `at ${fmtT(fig.maxEffTorque)}, ${si(fig.maxEffCurrent, 'A', 3)}, ${fmtRpm((m * s.v - rHot * fig.maxEffCurrent) / k)}` })),
    item('torque', 'Shaft torque', tShaft, 'N·m', fmtT(tShaft), { symbol: 'T', group: gO, note: s.load === 'fan' ? 'fan/propeller load at this speed' : undefined }),
    item('backEmf', 'Back-EMF (L-L)', k * op.speed, 'V', si(k * op.speed, 'V', 4), { symbol: 'E_LL', group: gO, note: s.drive === 'block' ? 'flat-top' : 'peak' }),
    item('iDc', 'DC-link current', iDc, 'A', si(iDc, 'A', 4), { symbol: 'I_dc', group: gO, note: 'ideal inverter' }),
    item('iPhRms', 'Phase current rms', ph.rms, 'A', si(ph.rms, 'A', 4), { symbol: 'I_ph', group: gO, note: `peak ${si(ph.peak, 'A', 3)}` }),
    item('pCu', 'Copper loss', op.pCu, 'W', si(op.pCu, 'W', 4), { symbol: 'P_Cu', group: gO, note: 'I²·R_LL' }),
    item('pFric', 'Friction & iron loss', k * s.i0 * op.speed, 'W', si(k * s.i0 * op.speed, 'W', 4), { symbol: 'P_f', group: gO, note: 'K·I₀·ω' }),
    item('fElec', 'Electrical frequency', fe, 'Hz', si(fe, 'Hz', 4), { symbol: 'f_e', group: gO, note: `p·n · ${Math.round((s.p * op.speed) / RPM)} eRPM` }),
    item('fComm', 'Commutation rate', 6 * fe, '1/s', `${6 * fe >= 100 ? Math.round(6 * fe) : (6 * fe).toPrecision(3)} steps/s`, { symbol: 'f_comm', group: gO, note: s.drive === 'block' ? '6 steps per electrical cycle' : 'Hall edges (6 per cycle)' }),
  ];

  const kRms = Math.sqrt(1.5) * k;
  const conv: [string, string, number, string, string][] = [
    ['Torque per DC-equivalent A (block, this page)', 'K_t', k, 'N·m/A', si(k, 'N·m/A', 4)],
    ['Torque per phase A_rms (sinusoidal FOC)', 'K_t,rms', kRms, 'N·m/A', si(kRms, 'N·m/A', 4)],
    ['Back-EMF L-L flat-top / peak', 'K_e,LL', k, 'V·s/rad', `${(k * RPM * 1000).toPrecision(4)} V/krpm`],
    ['Back-EMF L-L rms (sinusoidal motor)', 'K_e,LL,rms', k / Math.SQRT2, 'V·s/rad', `${((k / Math.SQRT2) * RPM * 1000).toPrecision(4)} V/krpm`],
    ['Back-EMF per phase, flat-top (trapezoidal motor)', 'K_e,ph', k / 2, 'V·s/rad', `${((k / 2) * RPM * 1000).toPrecision(4)} V/krpm`],
    ['Back-EMF per phase, peak (sinusoidal motor)', 'K_e,ph,pk', k / Math.sqrt(3), 'V·s/rad', `${((k / Math.sqrt(3)) * RPM * 1000).toPrecision(4)} V/krpm`],
    ['Speed constant', 'K_v', 1 / k, 'rad/s/V', `${(1 / k / RPM).toPrecision(4)} rpm/V`],
  ];
  const tables: TableSpec[] = [
    {
      id: 'conventions',
      title: 'Motor constants in other conventions',
      columns: [{ key: 'what', label: 'Convention', align: 'left' }, { key: 'sym', label: 'Symbol', align: 'left' }, { key: 'value', label: 'Value' }],
      rows: conv.map(([what, sym, value]) => ({ what, sym, value })),
      display: conv.map(([what, sym, , , d]) => ({ what, sym, value: d })),
      note: 'Wye winding, wye-equivalent for delta. K_t,rms = √1.5·K_t and K_e,LL,rms = K/√2 hold for a sinusoidal back-EMF; the per-phase flat-top value K/2 for a trapezoidal one.',
    },
  ];

  const report: CalcReport = {
    calc: ID,
    ok: true,
    solveFor: s.solveFor,
    status,
    results: [...primary, ...rest],
    graphs: graphs(s, mp, fig, op.speed, tShaft, op.current, op.efficiency),
    tables,
    warnings,
    notes,
    summary: `${DRIVE_LABEL[s.drive].split(',')[0].split(' (')[0]} · ${si(s.v, 'V', 3)} · ${fmtT(tShaft)} → ${fmtRpm(op.speed)}, ${si(op.current, 'A', 3)} · K_v ${(1 / k / RPM).toPrecision(4)} rpm/V`,
    details: { ...fig, ...op, k, rHot, m, iDc, fe, phRms: ph.rms, phPeak: ph.peak },
  };
  notes.push(
    'Steady-state DC-equivalent model in the line-to-line convention: m·V_dc = K·ω + R_LL·I, T = K·(I − I₀). For sinusoidal drive with i_d = 0 the same line holds exactly when the winding inductance is neglected; at high electrical frequency the inductance needs extra voltage (see BLDC Efficiency).',
    'Inverter drops, commutation overlap and magnet temperature (K falls about 0.1 %/K for NdFeB) are not modelled.',
  );
  return report;
}

function graphs(s: BldcMotorState, mp: MotorParams, fig: ReturnType<typeof motorFigures>, speed: number, tL: number, current: number, eff: number): GraphSpec[] {
  // below the friction voltage there is no characteristic to draw (the warning says so)
  if (!fig.valid) return [];
  const tMax = Math.max(fig.stallTorque, tL > 0 ? tL * 1.05 : 0, 1e-12);
  const N = 241;
  const ts = Array.from({ length: N }, (_, i) => (tMax * i) / (N - 1));
  const pts = ts.map((t) => {
    const o = operatingPoint(mp, t);
    return o.regime === 'forward' ? o : { ...o, speed: 0, pOut: 0, efficiency: 0 };
  });
  const show = tL >= 0 && tL <= tMax;
  const series: GraphSpec['series'] = [
    { label: 'Speed', x: ts, y: pts.map((p) => p.speed / RPM), axis: 'n', width: 2.2 },
    { label: 'Efficiency', x: ts, y: pts.map((p) => Math.max(p.efficiency, 0) * 100), axis: 'e', color: '#2f7d4f', width: 1.8 },
  ];
  if (s.load === 'fan') {
    // load curve n(T) = n_ref·√(T/T_ref), drawn up to the no-load speed
    const nl = fig.noLoadSpeed;
    const ws = Array.from({ length: 81 }, (_, i) => (nl * 1.05 * i) / 80);
    const lt = ws.map((w) => loadTorque('fan', s.tL, s.nRef, w));
    const keep = lt.map((t) => t <= tMax);
    series.push({ label: 'Load (fan)', x: lt.filter((_, i) => keep[i]), y: ws.filter((_, i) => keep[i]).map((w) => w / RPM), axis: 'n', color: '#c47b17', width: 1.6, dash: [5, 4] });
  }
  const g1: GraphSpec = {
    id: 'torque-speed',
    title: 'Torque–speed & efficiency',
    x: { label: 'Shaft torque', unit: 'N·m' },
    y: [
      { id: 'n', label: 'Speed', unit: 'rpm', includeZero: true },
      { id: 'e', label: 'Efficiency', unit: '%', side: 'right', min: 0, max: 100 },
    ],
    series,
    vlines: [...(show ? [{ value: tL, label: `T = ${si(tL, 'N·m', 3)}` }] : []), { value: fig.maxEffTorque, label: 'η max', color: '#2f7d4f', dash: [2, 3] }],
    markers: show ? [{ x: tL, y: speed / RPM, axis: 'n', label: `${(speed / RPM).toFixed(0)} rpm` }, { x: tL, y: Math.max(eff, 0) * 100, axis: 'e', label: pct(Math.max(eff, 0)), color: '#2f7d4f' }] : [],
  };
  const g2: GraphSpec = {
    id: 'current-power',
    title: 'Current & power vs torque',
    x: { label: 'Shaft torque', unit: 'N·m' },
    y: [
      { id: 'i', label: 'Current', unit: 'A', includeZero: true },
      { id: 'p', label: 'Output power', unit: 'W', side: 'right', includeZero: true },
    ],
    series: [
      { label: 'Current', x: ts, y: pts.map((p) => p.current), axis: 'i', color: '#c47b17', width: 2 },
      { label: 'Output power', x: ts, y: pts.map((p) => Math.max(p.pOut, 0)), axis: 'p', width: 2 },
    ],
    hlines: s.iMax != null && s.iMax > 0 ? [{ value: s.iMax, axis: 'i', label: `I_N ${si(s.iMax, 'A', 3)}`, color: '#8b1e1e', dash: [6, 4] }] : [],
    vlines: show ? [{ value: tL, label: `T = ${si(tL, 'N·m', 3)}` }] : [],
    markers: show ? [{ x: tL, y: current, axis: 'i', label: si(current, 'A', 3), color: '#c47b17' }] : [],
  };
  return [g1, g2];
}

const EC45 = { drive: 'block', kForm: 'kv', kv: 236 * RPM, kvUnit: 'rpm/V', ktUnit: 'mN·m/A', r: 0.573, i0: 0.27, p: 8, load: 'const', tLUnit: 'mN·m', nUnit: 'rpm', tW: 25, iMax: null } as const;

export const def: CalcDef<BldcMotorState> = {
  id: ID,
  version: '0.1.1',
  method:
    'Steady-state DC-equivalent BLDC model in the line-to-line convention: m·V_dc = K·ω + R_LL·(I₀ + T/K), K_t = K_e,LL = 60/(2π·K_v); the same line holds for sinusoidal drive with i_d = 0 (I_rms = I/√1.5, K_t,rms = √1.5·K_t) when inductance is neglected (Krishnan, PM Synchronous and Brushless DC Motor Drives, 2010; maxon “Key information”; Hughes & Drury, Electric Motors and Drives, ch. 3). Voltage ceiling m = 1 for block and SVPWM, √3/2 for sine-triangle PWM (Mohan, Undeland & Robbins). Solve-for uses exact closed-form inverses.',
  fields,
  defaults,
  // Round trips of the K_v solve return the low-current root; a state on the steep side of the characteristic
  // (below half the no-load speed) returns the other root, and the note names it. A stalled state (n = 0) has many
  // V, K and T that give it, so round trips from there need not return the entered value.
  solve: {
    default: 'n',
    analysis: 'n',
    options: [
      { key: 'n', label: 'Speed at a given supply and load' },
      { key: 'v', label: 'Supply voltage for a target speed' },
      { key: 'kv', label: 'Speed constant (K_v) for a target speed' },
      { key: 'tL', label: 'Load torque at a given speed' },
    ],
  },
  compute,
  controls: {
    kForm: (raw) => {
      const v = String(raw);
      if (!['kv', 'kt'].includes(v)) throw new Error('kForm must be one of "kv", "kt"');
      return v;
    },
  },
  sync: (s) => {
    if (s.solveFor === 'kv') return;
    if (s.kForm === 'kt') {
      if (s.kt > 0) s.kv = 1 / s.kt;
    } else if (s.kv > 0) s.kt = 1 / s.kv;
  },
  examples: [
    { id: 'ec45-nominal', label: 'maxon EC 45 flat 70 W (24 V) at nominal torque', state: { ...EC45, solveFor: 'n', v: 24, tL: 0.134 } },
    { id: 'voltage-3000', label: 'Supply for 3000 rpm at 134 mN·m (EC 45 flat)', state: { ...EC45, solveFor: 'v', tL: 0.134, n: 3000 * RPM } },
    { id: 'kv-for-speed', label: 'K_v for 4000 rpm at 100 mN·m on 24 V (resistance kept)', state: { ...EC45, solveFor: 'kv', v: 24, tL: 0.1, n: 4000 * RPM } },
    { id: 'prop-4s', label: 'Outrunner K_v 920 on 4S (14.8 V), propeller 0.12 N·m at 8000 rpm (illustrative)', state: { solveFor: 'n', drive: 'block', kForm: 'kv', kv: 920 * RPM, kvUnit: 'rpm/V', ktUnit: 'mN·m/A', r: 0.12, i0: 0.5, p: 7, v: 14.8, load: 'fan', tL: 0.12, tLUnit: 'mN·m', nRef: 8000 * RPM, nRefUnit: 'rpm', nUnit: 'rpm', tW: 25, iMax: null } },
    { id: 'spwm', label: 'EC 45 flat on sine-triangle PWM: 13 % less voltage', state: { ...EC45, drive: 'spwm', solveFor: 'n', v: 24, tL: 0.134 } },
    { id: 'stall', label: 'Edge case: load above the stall torque', state: { ...EC45, solveFor: 'n', v: 12, tL: 1.0, iMax: 3.29 } },
  ],
};
