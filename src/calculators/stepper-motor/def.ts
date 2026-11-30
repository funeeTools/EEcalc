/** Stepper motor — calculator definition (inputs, solve-for, report). DOM-free. */

import type { CalcDef, CalcReport, ErrorDetailItem, GraphSpec, ResultItem } from '@/core/calc/types';
import { InputError, errorReport, failReport } from '@/core/calc/types';
import type { FieldSpec } from '@/core/form/form';
import { si } from '@/core/units';
import {
  F_E_CHECKED, K_SQUARE, RPM, availableTorque, availableTorqueLOnly, cornerSpeed, cornerSpeedLOnly, iPeak, kt, microstepTorque, pullout,
  requiredTorque, rotorTeeth, staticLagDeg, topSpeed, type Drive, type StepperMotor,
} from './model';

export type Trans = 'direct' | 'screw' | 'belt';
export type SpeedForm = 'n' | 'f' | 'v';
export type SolveKey = 'tAcc' | 'n' | 'tL' | 'vS';

export interface StepperState {
  solveFor: SolveKey;
  motor: string;
  stepDeg: number;
  tH: number;
  tHUnit: string;
  tD: number;
  tDUnit: string;
  iR: number;
  r: number;
  l: number;
  lUnit: string;
  jR: number;
  jRUnit: string;
  vS: number;
  iD: number;
  kV: number;
  micro: number;
  trans: Trans;
  lead: number;
  leadUnit: string;
  teeth: number;
  pitch: number;
  pitchUnit: string;
  speedForm: SpeedForm;
  n: number;
  nUnit: string;
  f: number;
  fUnit: string;
  v: number;
  vUnit: string;
  tL: number;
  tLUnit: string;
  jL: number;
  jLUnit: string;
  tAcc: number;
  tAccUnit: string;
  sf: number;
}

const OZ_IN = 0.028349523125 * 9.80665 * 0.0254; // ounce-force inch, exact from the avoirdupois ounce, g_n and the inch
export const U_TQ: Record<string, number> = { 'N·m': 1, 'mN·m': 1e-3, 'N·cm': 1e-2, 'kgf·cm': 9.80665e-2, 'oz·in': OZ_IN };
export const U_J: Record<string, number> = { 'g·cm²': 1e-7, 'kg·cm²': 1e-4, 'kg·m²': 1, 'oz·in²': 0.028349523125 * 0.0254 ** 2 };
const U_SPD: Record<string, number> = { rpm: RPM, 'rev/s': 2 * Math.PI, 'rad/s': 1 };
const U_STEPF: Record<string, number> = { kHz: 1e3, Hz: 1, MHz: 1e6 };
const U_VLIN: Record<string, number> = { 'mm/s': 1e-3, 'µm/s': 1e-6, 'm/s': 1, 'm/min': 1 / 60, 'in/s': 0.0254 };
const U_LEAD: Record<string, number> = { mm: 1e-3, in: 0.0254, m: 1 };
const U_L: Record<string, number> = { mH: 1e-3, 'µH': 1e-6, H: 1 };
const U_T: Record<string, number> = { ms: 1e-3, s: 1, 'µs': 1e-6 };

/** Data-sheet motors (values as printed). Holding torque is the two-phase-on figure. */
export const MOTORS: Record<string, { label: string; m: Pick<StepperState, 'stepDeg' | 'tH' | 'tD' | 'iR' | 'r' | 'l' | 'jR'> }> = {
  '17hs19-2004s1': { label: 'NEMA 17 · 17HS19-2004S1 (1.8°, 2 A)', m: { stepDeg: 1.8, tH: 0.59, tD: 0, iR: 2.0, r: 1.6, l: 3.0e-3, jR: 82e-7 } },
  '23ky-k040b': { label: 'NEMA 23 · Minebea 23KY-K040B (0.9°, 2.8 A)', m: { stepDeg: 0.9, tH: 1.05, tD: 0.043, iR: 2.8, r: 0.9, l: 3.8e-3, jR: 200e-7 } },
  '23ky-k740b': { label: 'NEMA 23 · Minebea 23KY-K740B (0.9°, 2.8 A)', m: { stepDeg: 0.9, tH: 1.58, tD: 0.05, iR: 2.8, r: 1.35, l: 5.7e-3, jR: 360e-7 } },
};
const MOTOR_KEYS = ['stepDeg', 'tH', 'tD', 'iR', 'r', 'l', 'jR'] as const;

/** 3D-printer belt axis: 17HS19-2004S1 on a 24 V, 1/16-step chopper, GT2 20-tooth pulley, 150 mm/s, 3000 mm/s². */
export const defaults = (): StepperState => ({
  solveFor: 'tAcc',
  motor: '17hs19-2004s1',
  ...MOTORS['17hs19-2004s1'].m,
  tHUnit: 'N·m',
  tDUnit: 'mN·m',
  lUnit: 'mH',
  jRUnit: 'g·cm²',
  vS: 24,
  iD: 1.4,
  kV: K_SQUARE,
  micro: 16,
  trans: 'belt',
  lead: 8e-3,
  leadUnit: 'mm',
  teeth: 20,
  pitch: 2e-3,
  pitchUnit: 'mm',
  speedForm: 'v',
  n: 225 * RPM,
  nUnit: 'rpm',
  f: 12e3,
  fUnit: 'kHz',
  v: 0.15,
  vUnit: 'mm/s',
  tL: 0.05,
  tLUnit: 'N·m',
  jL: 0.5 * (0.04 / (2 * Math.PI)) ** 2,
  jLUnit: 'g·cm²',
  tAcc: 0.05,
  tAccUnit: 'ms',
  sf: 2,
});

const ID = 'motor/stepper-motor';

/** Speed rows: given as one of n, f, v; all three are solved when the speed itself is the unknown. */
const speedRow = (key: SpeedForm) => ({
  solvable: true,
  solvedWhen: (_s: any, root: any) => root.solveFor === 'n' || root.speedForm !== key,
  onSolve: (_s: any, root: any) => (root.solveFor = 'n'),
  onUnsolve: (_s: any, root: any) => {
    root.speedForm = key;
    if (root.solveFor === 'n') root.solveFor = 'tAcc';
  },
});

const fields: FieldSpec[] = [
  {
    kind: 'section',
    title: 'Motor (data sheet)',
    fields: [
      {
        kind: 'select', key: 'motor', label: 'Motor',
        options: [...Object.entries(MOTORS).map(([value, x]) => ({ value, label: x.label })), { value: 'custom', label: 'Custom' }],
        // A motor swap can leave the motor short of torque for the load (e.g. a 0.9° motor at 12 V): that error is
        // the honest answer to "use this motor here", so the harness's error-after-switch flag for it is kept.
        apply: (v: string, s: any) => {
          const p = MOTORS[v];
          if (p) Object.assign(s, p.m);
        },
        help: 'Fills the motor values from the maker’s data sheet. Editing any of them switches to Custom.',
      },
      { kind: 'number', key: 'stepDeg', symbol: 'θ_s', label: 'Full-step angle', suffix: '°', min: 0.1, max: 90, limitNote: 'Two-phase steppers have full steps of 0.9° or 1.8° (hybrid) up to 7.5–15° (can-stack); 90° is one full step of a two-pole motor.', help: 'Rotation per full step: 1.8° (200 steps/rev) or 0.9° (400) for hybrid motors, 7.5° or 15° for can-stack motors.' },
      { kind: 'number', key: 'tH', symbol: 'T_H', label: 'Holding torque', units: U_TQ, unitKey: 'tHUnit', min: 1e-5, max: 1e3, limitNote: 'A motor with no holding torque makes no torque at all.', help: 'Data-sheet holding torque with both phases at rated current (the usual rating). It sets the torque constant K_t = T_H/(√2·I_R).' },
      { kind: 'number', key: 'tD', symbol: 'T_D', label: 'Detent torque', units: U_TQ, unitKey: 'tDUnit', min: 0, max: 1e2, help: 'Torque that holds the unpowered rotor (magnet cogging). It is a loss while turning. 0 if the data sheet does not give it.' },
      { kind: 'number', key: 'iR', symbol: 'I_R', label: 'Rated current', unit: 'A', min: 1e-3, max: 100, limitNote: 'The rated phase current is what the holding torque is measured at; it must be more than 0.', help: 'Rated phase current (per phase, both phases on), from the data sheet.' },
      { kind: 'number', key: 'r', symbol: 'R', label: 'Phase resistance', unit: 'Ω', min: 1e-3, max: 1e4, limitNote: 'Every winding has some resistance.', help: 'Resistance of one phase winding at 25 °C.' },
      { kind: 'number', key: 'l', symbol: 'L', label: 'Phase inductance', units: U_L, unitKey: 'lUnit', min: 1e-6, max: 10, limitNote: 'Every winding has some inductance; a value is needed to find where the current stops reaching its set value.', help: 'Inductance of one phase (data sheets measure it at 1 kHz). It limits how fast the current can change.' },
      { kind: 'number', key: 'jR', symbol: 'J_R', label: 'Rotor inertia', units: U_J, unitKey: 'jRUnit', min: 1e-9, max: 1, limitNote: 'Every rotor has some inertia.', help: 'Moment of inertia of the rotor, from the data sheet.' },
    ],
  },
  {
    kind: 'section',
    title: 'Driver',
    fields: [
      { kind: 'number', key: 'vS', symbol: 'V_S', label: 'Supply voltage', unit: 'V', min: 0.1, max: 1000, solvable: true, limitNote: 'A chopper drive needs a supply above 0 V to push current into the windings.', help: 'Driver supply (motor bridge) voltage. Higher voltage keeps the torque up to a higher speed. Solve for it to find the voltage a speed and load need.' },
      { kind: 'number', key: 'iD', symbol: 'I_D', label: 'Drive current', unit: 'A', min: 1e-3, max: 100, limitNote: 'With no phase current the motor makes no torque.', help: 'Current set on the driver, rms per phase (sine microstepping); peak = √2 × I_D. Setting I_D = I_R gives the same heating and torque as full-step drive at rated current.' },
      { kind: 'number', key: 'kV', symbol: 'k_V', label: 'Voltage factor', min: 0.3, max: 1.3, limitNote: 'A bridge cannot put a fundamental above 4/π of its supply on a phase (a full-duty square wave), and a factor near 0 would mean no drive at all.', help: 'Largest phase-voltage amplitude per volt of supply. 4/π = 1.273 (default): the fundamental of the ±V_S square wave a chopper reaches at full duty above the corner. 1 for a drive that stays in sine PWM.' },
      {
        kind: 'select', key: 'micro', label: 'Microstepping',
        options: [1, 2, 4, 8, 16, 32, 64, 128, 256].map((m) => ({ value: m, label: m === 1 ? 'Full step' : `1/${m} step` })),
        help: 'Microsteps per full step set on the driver. It sets the STEP pulse rate and the resolution, not the torque–speed limit.',
      },
    ],
  },
  {
    kind: 'section',
    title: 'Motion and load',
    fields: [
      {
        kind: 'select', key: 'trans', label: 'Transmission',
        options: [{ value: 'direct', label: 'Direct (rotary)' }, { value: 'screw', label: 'Lead screw' }, { value: 'belt', label: 'Belt and pulley' }],
        // A new transmission changes what a given linear speed means for the motor; keep the motor speed instead
        // (the solved n is written back, so it is current), so the switch does not ask a different load of the motor.
        apply: (_v: Trans, s: any) => {
          if (s.speedForm === 'v') s.speedForm = 'n';
        },
      },
      { kind: 'number', key: 'lead', symbol: 'p_h', label: 'Screw lead', units: U_LEAD, unitKey: 'leadUnit', min: 1e-5, max: 1, visible: (s) => s.trans === 'screw', limitNote: 'The lead is the travel per screw turn and must be more than 0.', help: 'Travel per turn of the screw (lead = pitch × number of starts). T8 trapezoidal: 8 mm; ball screws 5–20 mm.' },
      { kind: 'number', key: 'teeth', symbol: 'z', label: 'Pulley teeth', min: 6, max: 500, integer: true, visible: (s) => s.trans === 'belt', limitNote: 'Timing pulleys have at least about 6 teeth.', help: 'Teeth on the motor pulley. Travel per turn = teeth × belt pitch.' },
      { kind: 'number', key: 'pitch', symbol: 'p_b', label: 'Belt pitch', units: U_LEAD, unitKey: 'pitchUnit', min: 1e-4, max: 0.1, visible: (s) => s.trans === 'belt', limitNote: 'The belt pitch must be more than 0.', help: 'Tooth pitch of the timing belt: GT2 = 2 mm, T5 = 5 mm, HTD 3M = 3 mm.' },
      { kind: 'number', key: 'n', symbol: 'n', label: 'Speed', units: U_SPD, unitKey: 'nUnit', min: 1e-4, max: 1e5, ...speedRow('n'), help: 'Motor shaft speed. Give the speed as rpm, as STEP rate or as linear speed: the other two follow. ◎ solves for the top speed the load and ramp allow.' },
      { kind: 'number', key: 'f', symbol: 'f_STEP', label: 'STEP pulse rate', units: U_STEPF, unitKey: 'fUnit', min: 1e-3, max: 1e9, ...speedRow('f'), help: 'STEP input frequency of the driver (microsteps per second).' },
      { kind: 'number', key: 'v', symbol: 'v', label: 'Linear speed', units: U_VLIN, unitKey: 'vUnit', min: 1e-7, max: 1e4, visible: (s) => s.trans !== 'direct', ...speedRow('v'), help: 'Speed of the carriage, nut or belt.' },
      { kind: 'number', key: 'tL', symbol: 'T_L', label: 'Load torque', units: U_TQ, unitKey: 'tLUnit', min: 0, max: 1e3, solvable: true, help: 'Friction and load torque at the motor shaft. A force F through a screw or pulley: T = F·(travel per rev)/(2π·η).' },
      { kind: 'number', key: 'jL', symbol: 'J_L', label: 'Load inertia', units: U_J, unitKey: 'jLUnit', min: 0, max: 10, help: 'Load inertia at the motor shaft. A mass m on a screw or belt: J = m·(travel per rev / 2π)²; add pulleys or the screw itself.' },
      { kind: 'number', key: 'tAcc', symbol: 't_acc', label: 'Ramp time', units: U_T, unitKey: 'tAccUnit', min: 1e-7, max: 1e4, solvable: true, limitNote: 'A ramp time of 0 would need infinite torque.', help: 'Time of a linear speed ramp from standstill to the speed. Solved by default: the shortest ramp the torque allows.' },
      { kind: 'number', key: 'sf', symbol: 'SF', label: 'Safety factor', min: 1, max: 10, limitNote: 'A safety factor below 1 would plan on more torque than the model gives.', help: 'Required torque × SF must fit under the available torque. Stepper sizing guides use about 1.5–2, because a stepper that lacks torque loses steps instead of slowing down.' },
    ],
  },
];

const fmtT = (t: number) => si(t, 'N·m', 3);
const rpmText = (w: number) => `${+(w / RPM).toPrecision(4)} rpm`;

export interface StepperDetails {
  w: number;
  wCorner: number;
  wCornerL: number;
  wTop: number;
  t0: number;
  tAvail: number;
  travel: number;
  nr: number;
  kt: number;
  iPk: number;
  iAt: number;
}

export function compute(st: StepperState): CalcReport {
  try {
    return run(st);
  } catch (e) {
    return { ...errorReport(ID, e), solveFor: st.solveFor };
  }
}

function travelPerRev(s: StepperState): number {
  return s.trans === 'screw' ? s.lead : s.trans === 'belt' ? s.teeth * s.pitch : 0;
}

function run(st: StepperState): CalcReport {
  const s: StepperState = { ...st };
  const m: StepperMotor = { stepDeg: s.stepDeg, tH: s.tH, tD: s.tD, iR: s.iR, r: s.r, l: s.l };
  const nFs = 360 / s.stepDeg;
  const spr = nFs * s.micro;
  const travel = travelPerRev(s);
  const jTot = s.jR + s.jL;
  const t0 = (s.tH * s.iD) / s.iR; // low-speed torque (before detent)

  if (s.tD >= t0)
    throw new InputError(`The detent torque (${fmtT(s.tD)}) is as large as the torque the drive current gives at low speed (${fmtT(t0)}).`, [
      'At standstill and low speed the motor makes the holding torque scaled by the drive current, T_0 = T_H × I_D / I_R. The detent (cogging) torque is lost every time the rotor turns, so the useful torque is T_0 − T_D.',
      { eq: `T_0 − T_D = ${fmtT(t0)} − ${fmtT(s.tD)} ≤ 0` },
      'Check the detent torque (it is normally a few percent of the holding torque) or raise the drive current.',
    ]);

  // speed from the given form (unless the speed is the unknown)
  const fromForm = (): number => {
    if (s.speedForm === 'f') return (2 * Math.PI * s.f) / spr;
    if (s.speedForm === 'v' && travel > 0) return (2 * Math.PI * s.v) / travel;
    return s.n;
  };
  let w = s.solveFor === 'n' ? NaN : fromForm();
  const drv = (): Drive => ({ vS: s.vS, iD: s.iD, kV: s.kV });

  // ── solve
  const tAvailAt = (ww: number) => availableTorque(m, drv(), ww);
  if (s.solveFor === 'vS') {
    const tReq = requiredTorque(s.tL, jTot, w, s.tAcc, s.sf);
    // tolerance: from a state solved for the top speed below the corner the requirement equals T_0 − T_D to rounding
    if (tReq > (t0 - s.tD) * (1 + 1e-9)) return failNoTorque(s, tReq, t0, w, 'vS');
    // the pull-out torque grows with the supply (the voltage disc only grows): bisection on a log scale
    const tAt = (v: number) => availableTorque(m, { vS: v, iD: s.iD, kV: s.kV }, w);
    let lo = 1e-9;
    let hi = 1e9;
    if (tAt(hi) < tReq) return failNoTorque(s, tReq, t0, w, 'vS');
    for (let k = 0; k < 300 && hi / lo > 1 + 1e-15; k++) {
      const mid = Math.sqrt(lo * hi);
      if (tAt(mid) >= tReq) hi = mid;
      else lo = mid;
    }
    s.vS = hi;
  }
  if (s.solveFor === 'n') {
    const h = (ww: number) => tAvailAt(ww) / s.sf - s.tL - (jTot * ww) / s.tAcc;
    if (h(0) <= 0) return failNoTorque(s, requiredTorque(s.tL, 0, 0, 1, s.sf), t0, 0, 'n', tAvailAt(0));
    let lo = 0;
    let hi = Math.max(cornerSpeed(m, drv()), 1);
    for (let k = 0; k < 200 && h(hi) > 0; k++) hi *= 2;
    for (let k = 0; k < 300 && hi - lo > 1e-14 * hi; k++) {
      const mid = 0.5 * (lo + hi);
      if (h(mid) > 0) lo = mid;
      else hi = mid;
    }
    w = 0.5 * (lo + hi);
  }
  const tAvail = tAvailAt(w);
  if (s.solveFor === 'tAcc') {
    const net = tAvail / s.sf - s.tL;
    if (!(net > 0)) return failNoTorque(s, s.sf * s.tL, t0, w, 'tAcc', tAvail);
    s.tAcc = (jTot * w) / net;
  }
  if (s.solveFor === 'tL') {
    s.tL = tAvail / s.sf - (jTot * w) / s.tAcc;
    if (s.tL < 0)
      return failReport(ID, `The motor cannot even accelerate the inertia to ${rpmText(w)} in ${si(s.tAcc, 's', 3)}, with no load at all.`, [
        `Accelerating the rotor and load inertia (${si(jTot * 1e7, 'g·cm²', 3)}) to ${rpmText(w)} in ${si(s.tAcc, 's', 3)} takes J·ω/t = ${fmtT((jTot * w) / s.tAcc)}. With the safety factor of ${s.sf} the motor would need ${fmtT(requiredTorque(0, jTot, w, s.tAcc, s.sf))}, but at that speed it makes ${(tAvail > 0 ? `only ${fmtT(tAvail)}` : 'no torque')}.`,
        { eq: 'T_avail(ω) ≥ SF × (T_L + J × ω / t_acc)' },
        'Lengthen the ramp time, lower the speed, raise the supply voltage, or reduce the load inertia.',
      ], { solveFor: s.solveFor });
  }

  const d = drv();
  const wCorner = cornerSpeed(m, d);
  const wCornerL = cornerSpeedLOnly(m, d);
  const wTop = topSpeed(m, d);
  const wChecked = (2 * Math.PI * F_E_CHECKED) / rotorTeeth(m); // electrical 2 kHz: the end of the pull-out curve check
  const nr = rotorTeeth(m);
  const iPk = iPeak(d);
  const po = pullout(m, d, w);
  const iAt = po.i;
  const rev = w / (2 * Math.PI);
  s.n = w;
  s.f = rev * spr;
  s.v = rev * travel;
  const fFull = rev * nFs;
  const tRise = (s.l * iPk) / s.vS;
  const tReq = requiredTorque(s.tL, jTot, w, s.tAcc, s.sf);

  const warnings: string[] = [];
  const notes: string[] = [];
  if (s.iD > s.iR * 1.0000001) warnings.push(`Drive current ${si(s.iD, 'A', 3)} rms is above the rated ${si(s.iR, 'A', 3)}: the windings run hotter than rated (loss ∝ I²) and the torque rises less than in proportion as the iron saturates. Set I_D ≤ I_R unless the duty is short.`);
  if (wCorner === 0) warnings.push(`The phase voltage the supply allows (k_V·V_S = ${si(s.kV * s.vS, 'V', 3)}) is below I·R = ${si(iPk * s.r, 'V', 3)}: the driver cannot reach its set current even at standstill. Raise V_S or lower I_D.`);
  else if (s.vS < 2 * iPk * s.r) warnings.push(`The supply is less than twice I·R (${si(iPk * s.r, 'V', 3)}): the chopper has little headroom and the torque falls from very low speed. Chopper drives usually run at many times the rated voltage.`);
  if (w > wCorner && wCorner > 0) notes.push(`${rpmText(w)} is above the corner speed (${rpmText(wCorner)}): the supply forces only ${si(iAt, 'A', 3)} of the ${si(iPk, 'A', 3)} set, at a load angle that leads the back-EMF (i_d ${si(po.id, 'A', 3)}).`);
  if (w > wChecked)
    warnings.push(`${rpmText(w)} is beyond the speed range the torque model was checked over (electrical 2 kHz, ${rpmText(wChecked)} for this motor): iron loss and mid-band resonance, which it ignores, cut the real pull-out torque further. Treat the torque as an upper bound and check the maker’s curve.`);
  if (s.micro >= 8 && microstepTorque(t0, s.micro) < s.tL + s.tD) notes.push(`One microstep moves against only ${fmtT(microstepTorque(t0, s.micro))}, less than the load plus detent torque: under that load single microsteps are not resolved; the rotor follows in groups of steps.`);
  if (s.tD === 0) notes.push('Detent torque 0: it is not on every data sheet; with a real value the torque is a little lower at all speeds.');
  notes.push(
    'Torque–speed model: two-phase PM synchronous machine at its best load angle, phase voltage up to k_V·V_S, K_t from the holding torque. Against the Minebea 23KY-K040B/K740B pull-out curves (24 V, 2.8 A) it is within about ±15 % from 30 to 1200 rpm (high near standstill, low at high speed: iron losses, decay mode and resonance are not modelled). Check the maker’s pull-out curve.',
  );

  const item = (key: string, label: string, value: number | null, unit: string, display: string, extra: Partial<ResultItem> = {}): ResultItem => ({ key, label, value, unit, display, ...extra });
  const primary: ResultItem[] = [];
  const solvedSpeed = s.solveFor === 'n';
  if (s.solveFor === 'tAcc') primary.push(item('tAcc', 'Shortest ramp time', s.tAcc, 's', si(s.tAcc, 's', 4), { symbol: 't_acc', solved: true, primary: true, note: `0 → ${rpmText(w)}, ${si(w / s.tAcc / (2 * Math.PI), 'rev/s²', 3)}` }));
  if (solvedSpeed) primary.push(item('n', 'Top speed', w, 'rad/s', rpmText(w), { symbol: 'n', solved: true, primary: true, note: `reached in ${si(s.tAcc, 's', 3)} with SF ${s.sf}` }));
  if (s.solveFor === 'tL') primary.push(item('tL', 'Max load torque', s.tL, 'N·m', fmtT(s.tL), { symbol: 'T_L', solved: true, primary: true, note: `at ${rpmText(w)}, SF ${s.sf}` }));
  if (s.solveFor === 'vS') primary.push(item('vS', 'Supply voltage needed', s.vS, 'V', si(s.vS, 'V', 4), { symbol: 'V_S', solved: true, primary: true, note: `for ${rpmText(w)} at ${fmtT(s.tL)}` }));
  primary.push(item('tAvail', 'Available torque', tAvail, 'N·m', fmtT(tAvail), { symbol: 'T(n)', primary: true, note: `at ${rpmText(w)} · needed ${fmtT(tReq)} with SF` }));
  primary.push(item('nCorner', 'Corner speed', wCorner, 'rad/s', rpmText(wCorner), { symbol: 'n_c', primary: true, note: `torque flat up to here at ${si(s.vS, 'V', 3)}` }));
  primary.push(item('stepsRev', 'Steps per revolution', spr, '', `${+spr.toPrecision(6)}`, { symbol: 'N', primary: true, note: travel > 0 ? `${si(travel / spr, 'm', 3)} per microstep` : `${+(s.stepDeg / s.micro).toPrecision(4)}° per microstep` }));

  const formTone = (k: SpeedForm) => solvedSpeed || s.speedForm !== k;
  const rest: ResultItem[] = [
    ...(solvedSpeed ? [] : [item('n', 'Speed', w, 'rad/s', rpmText(w), { symbol: 'n', group: 'Speed', solved: formTone('n') })]),
    item('f', 'STEP pulse rate', s.f, 'Hz', si(s.f, 'Hz', 4), { symbol: 'f_STEP', group: 'Speed', solved: formTone('f') }),
    ...(travel > 0 ? [item('v', 'Linear speed', s.v, 'm/s', si(s.v, 'm/s', 4), { symbol: 'v', group: 'Speed', solved: formTone('v') })] : []),
    item('fFull', 'Full-step rate', fFull, 'Hz', si(fFull, 'Hz', 4), { symbol: 'f_fs', group: 'Speed' }),
    item('fElec', 'Electrical frequency', fFull / 4, 'Hz', si(fFull / 4, 'Hz', 4), { symbol: 'f_e', group: 'Speed', note: 'phase current frequency, 4 full steps per cycle' }),
    item('nTop', 'Speed at 10 % torque', wTop, 'rad/s', rpmText(wTop), { symbol: 'n_10%', group: 'Speed', tone: wTop > wChecked ? 'warn' : '', note: wTop > wChecked ? `beyond the checked range (${rpmText(wChecked)}): an upper bound` : 'net torque = 10 % of T_0' }),
    item('microDeg', 'Microstep angle', s.stepDeg / s.micro, '°', `${+(s.stepDeg / s.micro).toPrecision(5)}°`, { symbol: 'θ_µ', group: 'Resolution' }),
    item('fullSteps', 'Full steps per rev', nFs, '', `${+nFs.toPrecision(6)}`, { symbol: 'N_fs', group: 'Resolution' }),
    ...(travel > 0
      ? [
          item('travel', 'Travel per revolution', travel, 'm', si(travel, 'm', 4), { symbol: 's', group: 'Resolution' }),
          item('linRes', 'Travel per microstep', travel / spr, 'm', si(travel / spr, 'm', 4), { symbol: 'Δx', group: 'Resolution', note: `${si(travel / nFs, 'm', 3)} per full step` }),
        ]
      : []),
    item('t0', 'Low-speed torque', t0, 'N·m', fmtT(t0), { symbol: 'T_0', group: 'Torque', note: 'T_H × I_D / I_R (before detent)' }),
    item('tReq', 'Required torque', tReq, 'N·m', fmtT(tReq), { symbol: 'T_req', group: 'Torque', note: `SF × (T_L + J·ω/t) · accel. ${fmtT((jTot * w) / s.tAcc)}` }),
    item('tMicro', 'Torque per microstep', microstepTorque(t0, s.micro), 'N·m', fmtT(microstepTorque(t0, s.micro)), { symbol: 'T_µ', group: 'Torque', note: 'T_0·sin(90°/µ)' }),
    item('lag', 'Static lag at T_L', s.tL < t0 ? staticLagDeg(t0, s.tL, s.stepDeg) : null, '°', s.tL < t0 ? `${+staticLagDeg(t0, s.tL, s.stepDeg).toPrecision(3)}°` : '—', { symbol: 'Δθ', group: 'Torque', note: 'rotor behind the commanded position at rest' }),
    item('jRatio', 'Inertia ratio', s.jL / s.jR, '', `${+(s.jL / s.jR).toPrecision(3)}`, { symbol: 'J_L/J_R', group: 'Torque' }),
    item('kt', 'Torque constant', kt(m), 'N·m/A', si(kt(m), 'N·m/A', 4), { symbol: 'K_t', group: 'Torque', note: `= K_e: ${si(kt(m) * w, 'V', 3)} back-EMF at speed` }),
    item('iAt', 'Phase current at speed', iAt, 'A', si(iAt, 'A', 4), { symbol: 'Î(n)', group: 'Drive', note: `set ${si(iPk, 'A', 3)} peak · i_q ${si(po.iq, 'A', 3)}, i_d ${si(po.id, 'A', 3)}` }),
    item('tRise', 'Current rise time', tRise, 's', si(tRise, 's', 3), { symbol: 't_r', group: 'Drive', note: `L·Î/V_S · full step lasts ${fFull > 0 ? si(1 / fFull, 's', 3) : '—'}` }),
    item('nCornerL', 'Corner, inductance only', wCornerL, 'rad/s', rpmText(wCornerL), { symbol: 'n_c,L', group: 'Drive', note: 'no R, no back-EMF: an upper bound' }),
    item('tau', 'Time constant L/R', s.l / s.r, 's', si(s.l / s.r, 's', 3), { symbol: 'τ_e', group: 'Drive' }),
    item('vRated', 'Rated voltage I_R·R', s.iR * s.r, 'V', si(s.iR * s.r, 'V', 3), { symbol: 'V_R', group: 'Drive', note: `supply is ${+(s.vS / (s.iR * s.r)).toPrecision(3)}×` }),
    item('pCu', 'Copper loss at rest', 2 * s.iD * s.iD * s.r, 'W', si(2 * s.iD * s.iD * s.r, 'W', 3), { symbol: 'P_Cu', group: 'Drive', note: 'both phases, 25 °C resistance' }),
  ];

  return {
    calc: ID,
    ok: true,
    solveFor: s.solveFor,
    results: [...primary, ...rest],
    graphs: graphs(m, d, s, w, tAvail, jTot, wCorner, wTop),
    tables: [],
    warnings,
    notes,
    summary: `${s.micro === 1 ? 'full step' : `1/${s.micro} step`} · ${rpmText(w)} = ${si(s.f, 'Hz', 3)} STEP · ${fmtT(tAvail)} available · corner ${rpmText(wCorner)} at ${si(s.vS, 'V', 3)}`,
    details: { w, wCorner, wCornerL, wTop, t0, tAvail, travel, nr, kt: kt(m), iPk, iAt } satisfies StepperDetails,
  };
}

function failNoTorque(s: StepperState, tReq: number, t0: number, w: number, solve: SolveKey, tAvail?: number): CalcReport {
  const tAv0 = t0 - s.tD;
  const has = (t: number) => (t > 0 ? fmtT(t) : 'no torque');
  const lowSpeed = solve === 'n' || solve === 'vS';
  const detail: ErrorDetailItem[] = [];
  let msg: string;
  if (lowSpeed && solve === 'n') {
    const low = tAvail ?? tAv0;
    msg = `The load torque with the safety factor (${fmtT(tReq)}) is more than the motor makes even at low speed (${has(low)}).`;
    detail.push(`At low speed the motor gives its holding torque scaled by the drive current, less the detent torque (${fmtT(tAv0)}), and only if the supply can drive the set current through the winding resistance: here it makes ${has(low)}. The load torque times the safety factor (${s.sf}) is ${fmtT(tReq)}, so there is no speed at which the motor can start and accelerate this load.`);
  } else if (solve === 'vS') {
    msg = `The motor needs ${fmtT(tReq)} here, more than it makes at any supply voltage (${fmtT(tAv0)}).`;
    detail.push(`A higher supply only keeps the current at its set value up to a higher speed; it cannot raise the torque above what the drive current gives at low speed, ${fmtT(tAv0)}. The load, the acceleration of the inertia and the safety factor (${s.sf}) together need ${fmtT(tReq)}.`);
  } else {
    msg = (tAvail ?? 0) > 0 ? `At ${rpmText(w)} the motor makes ${fmtT(tAvail ?? 0)}, not more than the load torque with the safety factor (${fmtT(tReq)}).` : `At ${rpmText(w)} the motor has no torque left for the load (the load torque with the safety factor is ${fmtT(tReq)}).`;
    detail.push(`Above the corner speed the supply can no longer force the set current through the winding inductance against the back-EMF, so the torque falls with speed. At ${rpmText(w)} ${(tAvail ?? 0) > 0 ? `only ${fmtT(tAvail ?? 0)} is` : 'nothing is'} left, and the load torque times the safety factor (${s.sf}) is ${fmtT(tReq)}: nothing remains to accelerate the inertia, so no ramp time works.`);
  }
  detail.push({ eq: 'T_avail(ω) ≥ SF × (T_L + J × ω / t_acc)' });
  detail.push('To fix it, lower the load torque or the speed, raise the drive current (up to the rated current), raise the supply voltage (helps only above the corner speed), gear the load down, or choose a larger motor.');
  return failReport(ID, msg, detail, { solveFor: s.solveFor });
}

function graphs(m: StepperMotor, d: Drive, s: StepperState, w: number, tAvail: number, jTot: number, wCorner: number, wTop: number): GraphSpec[] {
  // the pull-out torque only tends to zero, so show up to 5 × the corner (or the top speed if sooner) and past the operating point
  const wMax = Math.max(w * 1.15, wCorner > 0 ? Math.min(wTop, 5 * wCorner) : wTop, 1e-6);
  const N = 241;
  const ws = Array.from({ length: N }, (_, i) => (wMax * i) / (N - 1));
  const x = ws.map((ww) => ww / RPM);
  const g: GraphSpec = {
    id: 'torque-speed',
    title: 'Available torque vs speed',
    x: { label: 'Speed', unit: 'rpm' },
    y: [{ id: 't', label: 'Torque', unit: 'N·m', includeZero: true }],
    series: [
      { label: 'Available torque', x, y: ws.map((ww) => Math.max(0, availableTorque(m, d, ww))), axis: 't', width: 2.2 },
      { label: 'Inductance only (L·I/V)', x, y: ws.map((ww) => Math.max(0, availableTorqueLOnly(m, d, ww))), axis: 't', color: '#9a8f7a', width: 1.4, dash: [5, 4] },
      // the requirement rises without bound: draw it only up to a little above the low-speed torque so it does not squash the plot
      (() => {
        const cap = 1.25 * Math.max(availableTorque(m, d, 0), s.sf * s.tL, 1e-12);
        const k = ws.findIndex((ww) => requiredTorque(s.tL, jTot, ww, s.tAcc, s.sf) > cap);
        const n = k < 0 ? N : Math.max(k + 1, 2);
        return { label: 'Required (with SF)', x: x.slice(0, n), y: ws.slice(0, n).map((ww) => requiredTorque(s.tL, jTot, ww, s.tAcc, s.sf)), axis: 't', color: '#c47b17', width: 1.8 };
      })(),
    ],
    hlines: [{ value: s.tL, label: `T_L ${fmtT(s.tL)}`, color: '#8b1e1e', dash: [6, 4] }],
    vlines: [
      { value: w / RPM, label: `${+(w / RPM).toPrecision(3)} rpm` },
      ...(wCorner > 0 ? [{ value: wCorner / RPM, label: 'corner', color: '#4f8a8b', dash: [2, 3] }] : []),
    ],
    markers: [{ x: w / RPM, y: Math.max(0, tAvail), axis: 't', label: fmtT(tAvail) }],
    xRange: [0, wMax / RPM],
  };
  return [g];
}

export const def: CalcDef<StepperState> = {
  id: ID,
  version: '0.2.0',
  method:
    'Two-phase stepper: steps/rev = 360°/θ_s × microsteps, STEP rate and linear speed through a screw or belt. Pull-out torque of a chopper drive: two-phase PM synchronous machine in d–q (Hughes, Electric Motors and Drives, 3rd ed., ch. 9), the largest K_t·i_q with |i| ≤ √2·I_D and |v| ≤ k_V·V_S (k_V = 4/π, square-wave fundamental) over all load angles, K_t = K_e = T_H/(√2·I_R), detent torque as a running loss; the L·Î/V_S rise-time rule is shown for comparison. Linear ramp: SF·(T_L + J·ω/t) ≤ T(ω). Solve-for by bisection on the monotone torque curve or exact inverses.',
  fields,
  defaults,
  // Round trips to the supply voltage are not unique below the corner speed (any supply above the minimum gives the
  // same torque there): the solve returns the minimum, so harness "roundtrip vS" flags from such states are expected.
  solve: {
    default: 'tAcc',
    analysis: 'tAcc',
    options: [
      { key: 'tAcc', label: 'Shortest ramp time to the speed' },
      { key: 'n', label: 'Top speed for the load and ramp time' },
      { key: 'tL', label: 'Max load torque at the speed' },
      { key: 'vS', label: 'Supply voltage for the speed and load' },
    ],
  },
  compute,
  controls: {
    speedForm: (raw) => {
      const v = String(raw);
      if (!['n', 'f', 'v'].includes(v)) throw new Error('speedForm must be one of "n", "f", "v"');
      return v;
    },
  },
  sync: (s) => {
    const p = MOTORS[s.motor];
    if (p && MOTOR_KEYS.some((k) => Math.abs(s[k] - p.m[k]) > 1e-9 * Math.abs(p.m[k]))) s.motor = 'custom';
    if (s.trans === 'direct' && s.speedForm === 'v') s.speedForm = 'n';
  },
  examples: [
    { id: 'printer-belt', label: '3D-printer belt axis: NEMA 17, 24 V, 1/16, GT2 20T at 150 mm/s', state: defaults() },
    {
      id: 'cnc-screw-top-speed', label: 'CNC ball-screw axis: top speed in a 0.2 s ramp (23KY-K740B, 48 V)',
      state: { solveFor: 'n', motor: '23ky-k740b', ...MOTORS['23ky-k740b'].m, tHUnit: 'N·m', tDUnit: 'mN·m', lUnit: 'mH', jRUnit: 'g·cm²', vS: 48, iD: 2.8, kV: K_SQUARE, micro: 8, trans: 'screw', lead: 5e-3, leadUnit: 'mm', speedForm: 'v', vUnit: 'mm/s', nUnit: 'rpm', fUnit: 'kHz', tL: 0.3, tLUnit: 'N·m', jL: 4e-5, jLUnit: 'kg·cm²', tAcc: 0.2, tAccUnit: 's', sf: 2 },
    },
    {
      id: 'voltage-for-speed', label: 'Supply voltage for 1000 rpm at 0.15 N·m (NEMA 17, 1/16)',
      state: { solveFor: 'vS', motor: '17hs19-2004s1', ...MOTORS['17hs19-2004s1'].m, tHUnit: 'N·m', tDUnit: 'mN·m', lUnit: 'mH', jRUnit: 'g·cm²', vS: 24, iD: 1.4, kV: K_SQUARE, micro: 16, trans: 'direct', speedForm: 'n', n: 1000 * RPM, nUnit: 'rpm', fUnit: 'kHz', tL: 0.15, tLUnit: 'N·m', jL: 0, jLUnit: 'g·cm²', tAcc: 0.5, tAccUnit: 's', sf: 1.5 },
    },
    {
      id: 'torque-at-speed', label: 'Max load torque at 600 rpm, direct drive (23KY-K040B, 36 V)',
      state: { solveFor: 'tL', motor: '23ky-k040b', ...MOTORS['23ky-k040b'].m, tHUnit: 'N·m', tDUnit: 'mN·m', lUnit: 'mH', jRUnit: 'g·cm²', vS: 36, iD: 2.8, kV: K_SQUARE, micro: 16, trans: 'direct', speedForm: 'n', n: 600 * RPM, nUnit: 'rpm', fUnit: 'kHz', tLUnit: 'N·m', jL: 1e-4, jLUnit: 'kg·cm²', tAcc: 0.25, tAccUnit: 's', sf: 1.5 },
    },
    {
      id: 'low-voltage', label: 'Edge case: 12 V supply, T8 lead screw at 40 mm/s, above the corner',
      state: { solveFor: 'tAcc', motor: '17hs19-2004s1', ...MOTORS['17hs19-2004s1'].m, tHUnit: 'N·m', tDUnit: 'mN·m', lUnit: 'mH', jRUnit: 'g·cm²', vS: 12, iD: 2.0, kV: K_SQUARE, micro: 16, trans: 'screw', lead: 8e-3, leadUnit: 'mm', speedForm: 'v', v: 0.04, vUnit: 'mm/s', nUnit: 'rpm', fUnit: 'kHz', tL: 0.1, tLUnit: 'N·m', jL: 2e-6, jLUnit: 'g·cm²', tAcc: 0.1, tAccUnit: 's', sf: 2 },
    },
  ],
};
