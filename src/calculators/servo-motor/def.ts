/** Servo motor — calculator definition: RC servo pulse/angle/speed/torque, and industrial servo move sizing. DOM-free. */

import type { CalcDef, CalcReport, GraphSpec, ResultItem } from '@/core/calc/types';
import { InputError, errorReport, failReport } from '@/core/calc/types';
import { invert } from '@/core/calc/solve';
import type { FieldSpec } from '@/core/form/form';
import { si } from '@/core/units';
import { G_N, RPM, angleFromPulse, pulseFromAngle, trapezoid, type MoveResult } from './model';

export type Mode = 'rc' | 'industrial';
export type SolveKey = 'angle' | 'pw' | 'tRms' | 'tm';

export interface ServoState {
  mode: Mode;
  solveFor: SolveKey;
  preset: string;
  // RC
  pwUnit: string;
  frameUnit: string;
  nMaxUnit: string;
  pwMin: number;
  pwMax: number;
  span: number;
  frame: number;
  pw: number;
  angle: number;
  deadband: number;
  tick: number | null;
  t60: number;
  tStall: number;
  tStallUnit: string;
  arm: number;
  armUnit: string;
  mass: number;
  massUnit: string;
  moveDeg: number;
  // industrial
  theta: number;
  thetaUnit: string;
  tm: number;
  tmUnit: string;
  fa: number;
  dwell: number;
  dwellUnit: string;
  jM: number;
  jL: number;
  jUnit: string;
  tF: number;
  tRms: number;
  tCont: number;
  tPk: number;
  tUnit: string;
  nMax: number;
  ratioMax: number;
}

const OZ_IN = 0.028349523125 * G_N * 0.0254;
const U_TQ: Record<string, number> = { 'kgf·cm': G_N / 100, 'N·m': 1, 'N·cm': 0.01, 'oz·in': OZ_IN, 'mN·m': 1e-3 };
const U_TQI: Record<string, number> = { 'N·m': 1, 'mN·m': 1e-3, 'kgf·cm': G_N / 100, 'oz·in': OZ_IN };
const U_PW: Record<string, number> = { 'µs': 1e-6, ms: 1e-3 };
const U_ARM: Record<string, number> = { mm: 1e-3, cm: 1e-2, in: 0.0254 };
const U_MASS: Record<string, number> = { g: 1e-3, kg: 1, oz: 0.028349523125, lb: 0.45359237 };
const U_ANG: Record<string, number> = { rev: 2 * Math.PI, '°': Math.PI / 180, rad: 1 };
const U_T: Record<string, number> = { ms: 1e-3, s: 1 };
const U_J: Record<string, number> = { 'kg·cm²': 1e-4, 'g·cm²': 1e-7, 'kg·m²': 1, 'oz·in²': 0.028349523125 * 0.0254 ** 2 };

/** RC servo data (maker's spec sheet). */
export const PRESETS: Record<string, { label: string; v: Partial<ServoState> }> = {
  'hs422-4v8': { label: 'Hitec HS-422 at 4.8 V', v: { pwMin: 900e-6, pwMax: 2100e-6, span: 120, deadband: 5e-6, t60: 0.21, tStall: 3.1 * (G_N / 100) } },
  'hs422-6v': { label: 'Hitec HS-422 at 6.0 V', v: { pwMin: 900e-6, pwMax: 2100e-6, span: 120, deadband: 5e-6, t60: 0.16, tStall: 3.9 * (G_N / 100) } },
};
const PRESET_KEYS = ['pwMin', 'pwMax', 'span', 'deadband', 't60', 'tStall'] as const;

export const defaults = (): ServoState => ({
  mode: 'rc',
  solveFor: 'angle',
  preset: 'hs422-4v8',
  pwUnit: 'µs',
  frameUnit: 'ms',
  nMaxUnit: 'rpm',
  pwMin: 900e-6,
  pwMax: 2100e-6,
  span: 120,
  frame: 20e-3,
  pw: 1800e-6,
  angle: 30,
  deadband: 5e-6,
  tick: null,
  t60: 0.21,
  tStall: 3.1 * (G_N / 100),
  tStallUnit: 'kgf·cm',
  arm: 25e-3,
  armUnit: 'mm',
  mass: 0.2,
  massUnit: 'g',
  moveDeg: 60,
  theta: 10 * Math.PI,
  thetaUnit: 'rev',
  tm: 0.25,
  tmUnit: 'ms',
  fa: 1 / 3,
  dwell: 0.25,
  dwellUnit: 'ms',
  jM: 0.2e-4,
  jL: 1e-4,
  jUnit: 'kg·cm²',
  tF: 0.1,
  tRms: 0.637,
  tCont: 0.637,
  tPk: 2.23,
  tUnit: 'N·m',
  nMax: 6000 * RPM,
  ratioMax: 10,
});

const ID = 'motor/servo-motor';
const rc = (s: any) => s.mode !== 'industrial';
const ind = (s: any) => s.mode === 'industrial';
const analysisOf = (s: ServoState): SolveKey => (s.mode === 'industrial' ? 'tRms' : 'angle');

const fields: FieldSpec[] = [
  {
    kind: 'select', key: 'mode', label: 'Servo type',
    options: [{ value: 'rc', label: 'RC / hobby servo (PWM)' }, { value: 'industrial', label: 'Industrial servo: move sizing' }],
    structural: true,
    apply: (_v, s: any) => (s.solveFor = analysisOf(s)),
  },
  {
    kind: 'section', title: 'Pulse command', visible: rc,
    fields: [
      {
        kind: 'select', key: 'preset', label: 'Servo',
        options: [...Object.entries(PRESETS).map(([value, x]) => ({ value, label: x.label })), { value: 'custom', label: 'Custom' }],
        apply: (v: string, s: any) => {
          if (PRESETS[v]) Object.assign(s, PRESETS[v].v);
        },
        help: 'Fills the pulse range, travel, dead band, speed and torque from the maker’s spec sheet. Editing one of them switches to Custom.',
      },
      { kind: 'number', key: 'pwMin', symbol: 't_min', label: 'Pulse at one end', units: U_PW, unitKey: 'pwUnit', defaultUnit: 'µs', min: 1e-6, max: 0.1, limitNote: 'A pulse must have some width.', help: 'Pulse width at one end of the stated travel (from the servo’s spec sheet; 900, 1000 or 500 µs are common).' },
      { kind: 'number', key: 'pwMax', symbol: 't_max', label: 'Pulse at other end', units: U_PW, unitKey: 'pwUnit', defaultUnit: 'µs', min: 1e-6, max: 0.1, limitNote: 'A pulse must have some width.', help: 'Pulse width at the other end of the stated travel (2100, 2000 or 2500 µs are common).' },
      { kind: 'number', key: 'span', symbol: 'Θ', label: 'Travel for that range', suffix: '°', min: 1, max: 3600, limitNote: 'The travel is the angle the pulse range covers and must be more than 0.', help: 'Rotation between the two end pulses (HS-422: 120°, i.e. ±60°). Many servos turn further than the stated range; check before driving past it.' },
      { kind: 'number', key: 'frame', symbol: 'T_F', label: 'Frame period', units: U_PW, unitKey: 'frameUnit', defaultUnit: 'ms', min: 1e-4, max: 1, limitNote: 'The pulses repeat every frame, so the frame must be longer than a pulse.', help: 'Pulse repetition period: 20 ms (50 Hz) is the classic rate; many digital servos accept shorter frames.' },
      { kind: 'number', key: 'pw', symbol: 't_p', label: 'Pulse width', units: U_PW, unitKey: 'pwUnit', defaultUnit: 'µs', min: 1e-6, max: 1, solvable: true, help: 'Commanded pulse width. ◎ solves for the pulse that gives the angle.' },
      { kind: 'number', key: 'angle', symbol: 'θ', label: 'Angle from centre', suffix: '°', min: -3600, max: 3600, solvable: true, help: 'Horn angle from the centre position (positive towards the longer pulses). ◎ solves for it from the pulse width.' },
      { kind: 'number', key: 'deadband', symbol: 't_db', label: 'Dead band', units: U_PW, unitKey: 'pwUnit', defaultUnit: 'µs', min: 0, max: 1e-3, help: 'Smallest pulse change the servo responds to (spec sheet). 0 if not given.' },
      { kind: 'number', key: 'tick', symbol: 't_tick', label: 'PWM timer step', units: U_PW, unitKey: 'pwUnit', defaultUnit: 'µs', min: 1e-9, max: 1e-3, optional: true, zeroHint: 'not set', help: 'Resolution of the timer that makes the pulse (e.g. 20 ms/65536 = 0.305 µs for a 16-bit timer at 50 Hz). Leave blank to skip.' },
    ],
  },
  {
    kind: 'section', title: 'Speed, torque and load', visible: rc,
    fields: [
      { kind: 'number', key: 't60', symbol: 't₆₀', label: 'Speed rating', suffix: 's/60°', min: 1e-3, max: 100, limitNote: 'The speed rating is a time per 60° and must be more than 0.', help: 'Spec-sheet no-load speed: seconds per 60° of travel (HS-422: 0.21 s at 4.8 V).' },
      { kind: 'number', key: 'moveDeg', symbol: 'Δθ', label: 'Move angle', suffix: '°', min: 0, max: 3600, help: 'Angle of a move, for its time at the rated (no-load) speed.' },
      { kind: 'number', key: 'tStall', symbol: 'T_s', label: 'Stall torque', units: U_TQ, unitKey: 'tStallUnit', min: 1e-6, max: 1e4, limitNote: 'A servo with no stall torque cannot hold anything.', help: 'Spec-sheet stall torque (kgf·cm: 1 kgf·cm = 0.098 066 5 N·m). Running torque should be well below it.' },
      { kind: 'number', key: 'arm', symbol: 'r', label: 'Arm length', units: U_ARM, unitKey: 'armUnit', min: 1e-4, max: 10, limitNote: 'The arm length is the distance from the shaft to the load and must be more than 0.', help: 'Distance from the output shaft to where the load acts (the horn hole or linkage).' },
      { kind: 'number', key: 'mass', symbol: 'm', label: 'Load mass', units: U_MASS, unitKey: 'massUnit', min: 0, max: 1e4, help: 'Mass hanging at the end of the arm. The torque is largest with the arm horizontal: T = m·g·r.' },
    ],
  },
  {
    kind: 'section', title: 'Move profile', visible: ind,
    fields: [
      { kind: 'number', key: 'theta', symbol: 'θ_m', label: 'Move distance', units: U_ANG, unitKey: 'thetaUnit', min: 1e-6, max: 1e6, limitNote: 'A move must have some distance.', help: 'Motor-shaft rotation per move (for a screw: travel/lead × gear ratio).' },
      { kind: 'number', key: 'tm', symbol: 't_m', label: 'Move time', units: U_T, unitKey: 'tmUnit', min: 1e-5, max: 1e5, solvable: true, help: 'Time from start to stop of one move. ◎ solves for the shortest move whose RMS torque equals the value entered for T_rms.' },
      { kind: 'number', key: 'fa', symbol: 'a', label: 'Accel. fraction', min: 1e-3, max: 0.5, limitNote: 'Acceleration and deceleration each take a fraction of the move; together they cannot exceed the whole move (0.5 each is a triangle).', help: 'Acceleration time ÷ move time; deceleration takes the same. 1/3 = the classic 1/3–1/3–1/3 trapezoid, 0.5 = triangle.' },
      { kind: 'number', key: 'dwell', symbol: 't_dw', label: 'Dwell time', units: U_T, unitKey: 'dwellUnit', min: 0, max: 1e5, help: 'Standstill time after each move. The cycle is t_m + t_dw; the motor makes no torque while it dwells.' },
    ],
  },
  {
    kind: 'section', title: 'Inertia and load', visible: ind,
    fields: [
      { kind: 'number', key: 'jM', symbol: 'J_M', label: 'Motor inertia', units: U_J, unitKey: 'jUnit', min: 1e-9, max: 10, limitNote: 'Every rotor has some inertia.', help: 'Rotor inertia from the motor data sheet.' },
      { kind: 'number', key: 'jL', symbol: 'J_L', label: 'Load inertia', units: U_J, unitKey: 'jUnit', min: 0, max: 1e3, help: 'Load inertia referred to the motor shaft (through a gear of ratio i: J/i²; a mass on a screw of lead p: m·(p/2π)²).' },
      { kind: 'number', key: 'tF', symbol: 'T_f', label: 'Friction torque', units: U_TQI, unitKey: 'tUnit', min: 0, max: 1e4, help: 'Friction and process torque at the motor shaft while moving. It adds to the acceleration torque and helps the deceleration.' },
    ],
  },
  {
    kind: 'section', title: 'Motor ratings', visible: ind,
    fields: [
      { kind: 'number', key: 'tRms', symbol: 'T_rms', label: 'RMS torque', units: U_TQI, unitKey: 'tUnit', min: 1e-9, max: 1e5, solvable: true, help: 'Solved: the RMS torque of the cycle, which heats the motor. When the move time is solved, enter the RMS torque to allow (usually the rated torque).' },
      { kind: 'number', key: 'tCont', symbol: 'T_N', label: 'Rated torque', units: U_TQI, unitKey: 'tUnit', min: 1e-6, max: 1e5, limitNote: 'A motor rating must be more than 0.', help: 'Continuous (rated) torque from the motor data sheet. T_rms must stay below it.' },
      { kind: 'number', key: 'tPk', symbol: 'T_max', label: 'Peak torque', units: U_TQI, unitKey: 'tUnit', min: 1e-6, max: 1e5, limitNote: 'A motor rating must be more than 0.', help: 'Instantaneous maximum torque of the motor (with its drive).' },
      { kind: 'number', key: 'nMax', symbol: 'n_max', label: 'Max speed', units: { rpm: RPM, 'rad/s': 1 }, unitKey: 'nMaxUnit', defaultUnit: 'rpm', min: 1e-3, max: 1e6, limitNote: 'A motor rating must be more than 0.', help: 'Maximum speed of the motor.' },
      { kind: 'number', key: 'ratioMax', symbol: 'J_L/J_M', label: 'Inertia ratio limit', min: 0.1, max: 1e4, limitNote: 'The ratio limit must be more than 0.', help: 'Largest load-to-motor inertia ratio you accept. Makers recommend limits that depend on the drive and the stiffness of the mechanics; take yours from the motor’s selection guide.' },
    ],
  },
];

const fmtT = (t: number) => si(t, 'N·m', 4);
const deg = (x: number, d = 4) => `${+x.toPrecision(d)}°`.replace('-', '−');
const us = (t: number) => si(t, 's', 4);

export function compute(st: ServoState): CalcReport {
  try {
    return st.mode === 'industrial' ? runIndustrial(st) : runRc(st);
  } catch (e) {
    return { ...errorReport(ID, e), solveFor: st.solveFor };
  }
}

function runRc(st: ServoState): CalcReport {
  const s: ServoState = { ...st };
  if (!(s.pwMax > s.pwMin))
    throw new InputError(`The pulse at the other end (${us(s.pwMax)}) must be longer than the pulse at one end (${us(s.pwMin)}).`, [
      'The servo turns in proportion to the pulse width, between the two end pulses of its range. Enter the shorter pulse first.',
      { eq: 'θ = (t_p − t_c) × Θ / (t_max − t_min)' },
      'For a reversed servo swap the two values and read the angle with the opposite sign.',
    ]);
  if (!(s.pwMax < s.frame))
    throw new InputError(`The pulse range (up to ${us(s.pwMax)}) does not fit in the frame period (${us(s.frame)}).`, ['The pulses repeat once per frame, so every pulse must be shorter than the frame. Use a longer frame (20 ms is the classic 50 Hz) or check the pulse range.']);
  if (s.solveFor === 'pw') s.pw = pulseFromAngle(s.angle, s.pwMin, s.pwMax, s.span);
  else s.angle = angleFromPulse(s.pw, s.pwMin, s.pwMax, s.span);
  if (!(s.pw > 0) || !(s.pw < s.frame))
    return failReport(ID, s.pw <= 0 ? `The angle (${deg(s.angle)}) is so far past the end that the pulse would be ${us(s.pw)}.` : `The angle (${deg(s.angle)}) needs a pulse of ${us(s.pw)}, longer than the frame period (${us(s.frame)}).`, [
      `The servo maps its pulse range linearly onto ${deg(s.span)} of travel. Going further needs a pulse outside that range, and here it would no longer fit between 0 and one frame.`,
      { eq: 't_p = t_c + θ × (t_max − t_min) / Θ' },
      'Enter an angle within the servo’s travel; a servo cannot turn this far.',
    ], { solveFor: s.solveFor });

  const gain = s.span / (s.pwMax - s.pwMin); // degrees per second of pulse
  const half = s.span / 2;
  const beyond = Math.abs(s.angle) > half * (1 + 1e-9);
  const w = (60 * Math.PI) / 180 / s.t60; // rad/s
  const tMove = s.moveDeg / 60 * s.t60;
  const tLoad = s.mass * G_N * s.arm;
  const force = s.tStall / s.arm;
  const ratio = tLoad / s.tStall;

  const warnings: string[] = [];
  const notes: string[] = [];
  let status: CalcReport['status'];
  if (beyond) warnings.push(`${deg(s.angle)} is beyond the stated travel (±${deg(half)}, ${us(s.pwMin)}–${us(s.pwMax)}): the servo may hit its end stop and stall at full current. Check the real travel before commanding it.`);
  if (ratio >= 1 - 1e-12) {
    warnings.push(`The load torque ${fmtT(tLoad)} is at or above the stall torque ${fmtT(s.tStall)}: the servo cannot hold the arm horizontal. Shorten the arm, lighten the load or use a stronger servo.`);
    status = { text: 'STALLS', tone: 'fail' };
  }
  notes.push('The pulse–angle map is the linear one on the spec sheet; real servos deviate by a few degrees and differ between samples.', 'Speed is the no-load rating; under load the servo is slower and the time per move longer.');

  const item = (key: string, label: string, value: number | null, unit: string, display: string, extra: Partial<ResultItem> = {}): ResultItem => ({ key, label, value, unit, display, ...extra });
  const pwItem = item('pw', 'Pulse width', s.pw, 's', us(s.pw), { symbol: 't_p', solved: s.solveFor === 'pw', primary: true, note: `duty ${+((s.pw / s.frame) * 100).toPrecision(4)} % of ${us(s.frame)}` });
  const angItem = item('angle', 'Angle from centre', s.angle, '°', deg(s.angle), { symbol: 'θ', solved: s.solveFor === 'angle', primary: true, tone: beyond ? 'warn' : '', note: `${deg(s.angle + half)} from the ${us(s.pwMin)} end` });
  const results: ResultItem[] = [
    ...(s.solveFor === 'pw' ? [pwItem, angItem] : [angItem, pwItem]),
    item('tMove', 'Move time', tMove, 's', si(tMove, 's', 3), { symbol: 't_Δθ', primary: true, note: `${deg(s.moveDeg)} at ${+(w / RPM).toPrecision(3)} rpm, no load` }),
    item('tLoad', 'Load torque', tLoad, 'N·m', fmtT(tLoad), { symbol: 'T_L', primary: true, tone: ratio >= 1 - 1e-12 ? 'fail' : '', note: `${+(ratio * 100).toPrecision(3)} % of stall · ${+(tLoad / (G_N / 100)).toPrecision(3)} kgf·cm` }),
    item('duty', 'Duty cycle', s.pw / s.frame, '', `${+((s.pw / s.frame) * 100).toPrecision(4)} %`, { symbol: 'D', group: 'Pulse' }),
    item('fFrame', 'Frame rate', 1 / s.frame, 'Hz', si(1 / s.frame, 'Hz', 4), { symbol: 'f_F', group: 'Pulse' }),
    item('centre', 'Centre pulse', (s.pwMin + s.pwMax) / 2, 's', us((s.pwMin + s.pwMax) / 2), { symbol: 't_c', group: 'Pulse' }),
    item('gain', 'Angle per µs', gain * 1e-6, '°/µs', `${+(gain * 1e-6).toPrecision(4)}°/µs`, { symbol: 'dθ/dt_p', group: 'Pulse' }),
    item('dbAngle', 'Dead band angle', gain * s.deadband, '°', deg(gain * s.deadband, 3), { symbol: 'Δθ_db', group: 'Pulse', note: 'smallest step the servo answers' }),
    ...(s.tick != null && s.tick > 0
      ? [item('tickAngle', 'Angle per timer step', gain * s.tick, '°', deg(gain * s.tick, 3), { symbol: 'Δθ_tick', group: 'Pulse', note: `${Math.round((s.pwMax - s.pwMin) / s.tick)} steps over the range` })]
      : []),
    item('omega', 'Angular speed', w, 'rad/s', `${+((w * 180) / Math.PI).toPrecision(4)}°/s`, { symbol: 'ω', group: 'Speed and torque', note: `${+(w / RPM).toPrecision(4)} rpm` }),
    item('tStallNm', 'Stall torque', s.tStall, 'N·m', fmtT(s.tStall), { symbol: 'T_s', group: 'Speed and torque', note: `${+(s.tStall / (G_N / 100)).toPrecision(4)} kgf·cm · ${+(s.tStall / OZ_IN).toPrecision(4)} oz·in` }),
    item('force', 'Stall force at arm', force, 'N', si(force, 'N', 4), { symbol: 'F_s', group: 'Speed and torque', note: `holds ${si(force / G_N * 1000, 'g', 3)} at ${si(s.arm, 'm', 3)}` }),
    item('pMech', 'Power at half stall', (s.tStall / 2) * (w / 2), 'W', si((s.tStall / 2) * (w / 2), 'W', 3), { symbol: 'P', group: 'Speed and torque', note: 'linear speed–torque estimate: ¼·T_s·ω₀' }),
  ];
  return {
    calc: ID,
    ok: true,
    solveFor: s.solveFor,
    status,
    results,
    graphs: rcGraphs(s, half),
    tables: [],
    warnings,
    notes,
    summary: `${us(s.pw)} → ${deg(s.angle)} · ${deg(s.moveDeg)} in ${si(tMove, 's', 3)} · load ${+(ratio * 100).toPrecision(3)} % of stall`,
    details: { gain, half, w, tLoad, force },
  };
}

function rcGraphs(s: ServoState, half: number): GraphSpec[] {
  const lo = Math.min(s.pwMin, s.pw) - 0.1 * (s.pwMax - s.pwMin);
  const hi = Math.max(s.pwMax, s.pw) + 0.1 * (s.pwMax - s.pwMin);
  const x = [lo, hi].map((t) => t * 1e6);
  return [
    {
      id: 'pulse-angle',
      title: 'Angle vs pulse width',
      x: { label: 'Pulse width', unit: 'µs' },
      y: [{ id: 'a', label: 'Angle from centre', unit: '°' }],
      series: [{ label: 'Angle', x, y: [lo, hi].map((t) => angleFromPulse(t, s.pwMin, s.pwMax, s.span)), axis: 'a', width: 2.2 }],
      vlines: [
        { value: s.pwMin * 1e6, label: 't_min', color: '#8b1e1e', dash: [6, 4] },
        { value: s.pwMax * 1e6, label: 't_max', color: '#8b1e1e', dash: [6, 4] },
      ],
      hlines: [{ value: half, label: '', color: '#8b1e1e', dash: [2, 3] }, { value: -half, label: '', color: '#8b1e1e', dash: [2, 3] }],
      markers: [{ x: s.pw * 1e6, y: s.angle, axis: 'a', label: `${+(s.pw * 1e6).toPrecision(4)} µs → ${+s.angle.toPrecision(3)}°` }],
    },
  ];
}

function runIndustrial(st: ServoState): CalcReport {
  const s: ServoState = { ...st };
  const j = s.jM + s.jL;
  const mv = (tm: number) => trapezoid({ theta: s.theta, tm, fa: s.fa, dwell: s.dwell, j, tF: s.tF });
  if (s.solveFor === 'tm') {
    const r = invert((tm) => mv(tm).tRms, s.tRms, { lo: 1e-5, hi: 1e5, log: true, samples: 400 });
    if (!r.ok || !r.roots.length) {
      const best = r.closestValue;
      return failReport(ID, `No move time gets the RMS torque down to ${fmtT(s.tRms)}: the lowest it reaches is ${fmtT(best)}.`, [
        'A faster move needs more acceleration torque, so the RMS torque rises steeply for short moves. A slow move still needs the friction torque while it moves, so the RMS torque never falls far below the friction torque times √(moving time ÷ cycle time).',
        { eq: 'T_rms² = [T_acc² t_a + T_f² t_c + T_dec² t_a] / (t_m + t_dw)' },
        `With this friction (${fmtT(s.tF)}), inertia and dwell the RMS torque cannot go below ${fmtT(best)}. Allow a higher RMS torque (a larger motor), reduce the friction or lengthen the dwell.`,
      ], { solveFor: s.solveFor });
    }
    s.tm = Math.min(...r.roots);
  }
  const m: MoveResult = mv(s.tm);
  if (s.solveFor === 'tRms') s.tRms = m.tRms;
  const ratio = s.jL / s.jM;
  const okRms = m.tRms <= s.tCont * (1 + 1e-9);
  const okPk = m.tPeak <= s.tPk * (1 + 1e-9);
  const okN = m.wPk <= s.nMax * (1 + 1e-9);
  const okJ = ratio <= s.ratioMax * (1 + 1e-9);
  const warnings: string[] = [];
  if (!okRms) warnings.push(`RMS torque ${fmtT(m.tRms)} is above the rated ${fmtT(s.tCont)}: the motor overheats over many cycles. Lengthen the move or dwell, or choose a larger motor.`);
  if (!okPk) warnings.push(`Peak torque ${fmtT(m.tPeak)} is above the motor’s ${fmtT(s.tPk)}: it cannot follow the profile. Lengthen the acceleration or reduce the inertia (gear down).`);
  if (!okN) warnings.push(`Peak speed ${+(m.wPk / RPM).toPrecision(4)} rpm is above the motor’s ${+(s.nMax / RPM).toPrecision(4)} rpm. Lengthen the move or use a shorter acceleration fraction (more trapezoid, less triangle), or gear differently.`);
  if (!okJ) warnings.push(`Inertia ratio ${+ratio.toPrecision(3)} is above your limit of ${+s.ratioMax.toPrecision(3)}: tuning gets harder and settling slower. Gear down (inertia falls with the ratio squared) or choose a motor with more rotor inertia.`);
  const status: CalcReport['status'] = okRms && okPk && okN && okJ ? { text: 'MOTOR OK', tone: 'pass' } : { text: 'MOTOR TOO SMALL', tone: 'fail' };

  const item = (key: string, label: string, value: number | null, unit: string, display: string, extra: Partial<ResultItem> = {}): ResultItem => ({ key, label, value, unit, display, ...extra });
  const cyc = s.tm + s.dwell;
  const results: ResultItem[] = [
    ...(s.solveFor === 'tm' ? [item('tm', 'Shortest move time', s.tm, 's', si(s.tm, 's', 4), { symbol: 't_m', solved: true, primary: true, note: `RMS torque = ${fmtT(s.tRms)}` })] : []),
    item('tRms', 'RMS torque', m.tRms, 'N·m', fmtT(m.tRms), { symbol: 'T_rms', solved: s.solveFor === 'tRms', primary: true, tone: okRms ? 'pass' : 'fail', note: `${+((m.tRms / s.tCont) * 100).toPrecision(3)} % of rated` }),
    item('tPeak', 'Peak torque', m.tPeak, 'N·m', fmtT(m.tPeak), { symbol: 'T_pk', primary: true, tone: okPk ? 'pass' : 'fail', note: `${+((m.tPeak / s.tPk) * 100).toPrecision(3)} % of the motor’s peak` }),
    item('nPk', 'Peak speed', m.wPk, 'rad/s', `${+(m.wPk / RPM).toPrecision(4)} rpm`, { symbol: 'n_pk', primary: true, tone: okN ? 'pass' : 'fail' }),
    item('jRatio', 'Inertia ratio', ratio, '', `${+ratio.toPrecision(3)}`, { symbol: 'J_L/J_M', primary: true, tone: okJ ? 'pass' : 'fail', note: `limit ${+s.ratioMax.toPrecision(3)}` }),
    item('alpha', 'Acceleration', m.alpha, 'rad/s²', `${si(m.alpha, 'rad/s²', 4)}`, { symbol: 'α', group: 'Profile', note: `${si(m.alpha / (2 * Math.PI), 'rev/s²', 3)}` }),
    item('ta', 'Accel. / decel. time', m.ta, 's', si(m.ta, 's', 4), { symbol: 't_a', group: 'Profile' }),
    item('tc', 'Constant-speed time', m.tc, 's', si(m.tc, 's', 4), { symbol: 't_c', group: 'Profile' }),
    item('cycle', 'Cycle time', cyc, 's', si(cyc, 's', 4), { symbol: 't_cyc', group: 'Profile', note: `${+(60 / cyc).toPrecision(4)} moves/min` }),
    item('tAcc', 'Accelerating torque', m.tAcc, 'N·m', fmtT(m.tAcc), { symbol: 'T_acc', group: 'Torque', note: `J·α ${fmtT(j * m.alpha)} + T_f` }),
    item('tRun', 'Running torque', m.tRun, 'N·m', fmtT(m.tRun), { symbol: 'T_run', group: 'Torque' }),
    item('tDec', 'Decelerating torque', m.tDec, 'N·m', fmtT(m.tDec), { symbol: 'T_dec', group: 'Torque' }),
    item('pPeak', 'Peak power', m.pPeak, 'W', si(m.pPeak, 'W', 4), { symbol: 'P_pk', group: 'Torque', note: 'T_acc × ω_pk at the end of acceleration' }),
    item('jTot', 'Total inertia', j, 'kg·m²', `${+(j * 1e4).toPrecision(4)} kg·cm²`, { symbol: 'J', group: 'Torque' }),
  ];
  return {
    calc: ID,
    ok: true,
    solveFor: s.solveFor,
    status,
    results,
    graphs: profileGraph(s, m),
    tables: [],
    warnings,
    notes: ['Trapezoidal move with equal acceleration and deceleration, rigid coupling, constant friction while moving and no torque during the dwell. For a vertical axis the holding torque during the dwell adds to the RMS value; add it as friction or lengthen the cycle accordingly.'],
    summary: `${+(s.theta / (2 * Math.PI)).toPrecision(4)} rev in ${si(s.tm, 's', 3)} · T_rms ${fmtT(m.tRms)} · T_pk ${fmtT(m.tPeak)} · ${+(m.wPk / RPM).toPrecision(4)} rpm`,
    details: { ...m, j, ratio },
  };
}

function profileGraph(s: ServoState, m: MoveResult): GraphSpec[] {
  const t = [0, m.ta, m.ta, m.ta + m.tc, m.ta + m.tc, s.tm, s.tm, s.tm + s.dwell];
  const t2 = [0, m.ta, m.ta + m.tc, s.tm, s.tm + s.dwell];
  return [
    {
      id: 'move-profile',
      title: 'Move profile: speed and torque',
      x: { label: 'Time', unit: 's' },
      y: [
        { id: 'n', label: 'Speed', unit: 'rpm', includeZero: true },
        { id: 't', label: 'Torque', unit: 'N·m', side: 'right', includeZero: true },
      ],
      series: [
        { label: 'Speed', x: t2, y: [0, m.wPk, m.wPk, 0, 0].map((w) => w / RPM), axis: 'n', width: 2.2 },
        { label: 'Torque', x: t, y: [m.tAcc, m.tAcc, m.tRun, m.tRun, m.tDec, m.tDec, 0, 0], axis: 't', color: '#c47b17', width: 1.8 },
      ],
      hlines: [
        { value: m.tRms, label: `T_rms ${si(m.tRms, 'N·m', 3)}`, axis: 't', color: '#2f7d4f', dash: [4, 3] },
        { value: s.tCont, label: 'rated', axis: 't', color: '#8b1e1e', dash: [6, 4] },
      ],
      legend: 'below',
    },
  ];
}

export const def: CalcDef<ServoState> = {
  id: ID,
  version: '0.1.1',
  method:
    'RC servo: linear map of pulse width to angle over the maker’s stated range (e.g. Hitec HS-422 spec sheet), speed from the s/60° rating, torque in kgf·cm (1 kgf = 9.806 65 N exactly, NIST SP 811), load torque m·g·r. Industrial servo: trapezoidal move, T = J·α ± T_f per segment, RMS torque over the cycle including dwell, peak torque, peak speed and inertia ratio checked against the motor ratings (RMS by its definition over the cycle). The move time is solved for a target RMS torque by scanning and Brent’s method.',
  fields,
  defaults,
  // The RMS torque has a minimum over the move time (acceleration falls as 1/t_m³, friction time rises), so a target
  // can have two move times; the solve returns the shorter one, and harness round-trip flags from states on the slow
  // branch (t_m beyond the minimum) are expected.
  solve: {
    default: 'angle',
    analysis: analysisOf,
    options: [
      { key: 'angle', label: 'RC: angle from the pulse width' },
      { key: 'pw', label: 'RC: pulse width for an angle' },
      { key: 'tRms', label: 'Industrial: RMS torque of the move' },
      { key: 'tm', label: 'Industrial: shortest move for an RMS torque' },
    ],
  },
  compute,
  sync: (s) => {
    const p = PRESETS[s.preset];
    if (p && PRESET_KEYS.some((k) => Math.abs((s[k] as number) - (p.v[k] as number)) > 1e-9 * Math.abs(p.v[k] as number))) s.preset = 'custom';
    // a solve option of the other mode is not visible: fall back to the analysis of this mode
    const rcKey = s.solveFor === 'angle' || s.solveFor === 'pw';
    if (rcKey !== (s.mode !== 'industrial')) s.solveFor = analysisOf(s);
  },
  examples: [
    { id: 'hs422', label: 'Hitec HS-422 at 4.8 V: 1800 µs, 200 g on a 25 mm arm', state: defaults() },
    { id: 'pulse-for-angle', label: 'Pulse for −45° on a 1000–2000 µs, 90° servo, 16-bit timer', state: { ...defaults(), solveFor: 'pw', preset: 'custom', pwMin: 1000e-6, pwMax: 2000e-6, span: 90, angle: -45, deadband: 0, tick: 20e-3 / 65536 } },
    { id: 'hs422-6v-overload', label: 'HS-422 at 6 V, 0.5 kg on 100 mm: stalls', state: { ...defaults(), preset: 'hs422-6v', ...PRESETS['hs422-6v'].v, mass: 0.5, arm: 0.1, armUnit: 'mm', moveDeg: 90 } },
    { id: 'industrial-rms', label: 'Industrial: 5 rev in 250 ms, 1/3 trapezoid, 250 ms dwell', state: { ...defaults(), mode: 'industrial', solveFor: 'tRms' } },
    { id: 'industrial-fastest', label: 'Industrial: shortest 5 rev move at the rated torque', state: { ...defaults(), mode: 'industrial', solveFor: 'tm', tRms: 0.637 } },
  ],
};
