/**
 * BLDC motor operating point — equations only (pure, SI in/out).
 *
 * DC-equivalent model in the line-to-line convention (the one maxon, Faulhaber and hobby K_v ratings use):
 *   K   = K_e,LL = flat-top (trapezoidal) or peak (sinusoidal) line-to-line back-EMF per rad/s, V·s/rad
 *   K_v = 1/K rad/s per V = 60/(2π·K) rpm/V, and K_t = K N·m per DC-equivalent ampere (power balance E·I = T·ω)
 *   V_eff = m·V_dc = K·ω + R_LL·(I₀ + T/K)            (the brushed-DC equations, two phases in series)
 * with the drive's voltage ceiling m: block (six-step) and space-vector PWM reach a line-to-line peak of V_dc (m = 1),
 * sine-triangle PWM √3/2 (Mohan, Undeland & Robbins, Power Electronics, 3rd ed., ch. 8; Holmes & Lipo 2003).
 *
 * Block commutation (two phases conduct, 120° blocks): I is the DC-link current and the phase current; phase RMS
 * √(2/3)·I; P_Cu = I²·R_LL (Krishnan, Permanent Magnet Synchronous and Brushless DC Motor Drives, CRC 2010, ch. 9).
 * Sinusoidal drive (i_d = 0, inductance neglected): E_ph,rms = K·ω/√6, T = 3·E_ph,rms·I_rms/ω = √(3/2)·K·I_rms, and
 * V_ph,rms = E_ph,rms + (R_LL/2)·I_rms against V_LL,pk = m·V_dc; substituting gives exactly V_eff = K·ω + R_LL·T/K and
 * P_Cu = 1.5·I_rms²·R_LL = (T/K)²·R_LL, so the same DC-equivalent current I = I₀ + T/K describes both drives, with
 * I_rms = I/√1.5 (derivation in the theory section; Krishnan ch. 2 for the PMSM phasor equations).
 * The friction + iron loss is the constant torque K·I₀ (maxon "Key information"; same model as motor/dc-motor-speed).
 */

import { RPM, operatingPoint, motorFigures, type MotorParams, type OperatingPoint } from '../dc-motor-speed/model';

export { RPM };

export type Drive = 'block' | 'svpwm' | 'spwm';
export type Load = 'const' | 'fan';

/** Line-to-line voltage ceiling as a fraction of V_dc. */
export const modCeiling = (d: Drive): number => (d === 'spwm' ? Math.sqrt(3) / 2 : 1);

/** K_v (rpm/V) → K (V·s/rad), exact: K = 60/(2π·K_v). */
export const kFromKvRpm = (kvRpm: number): number => 60 / (2 * Math.PI * kvRpm);

export interface BldcOp extends OperatingPoint {
  /** load torque actually applied (fan: T_ref·(ω/ω_ref)²) */
  torque: number;
}

/** Load torque at speed w: constant, or quadratic (fan/propeller law) through (wRef, tRef). */
export const loadTorque = (load: Load, tRef: number, wRef: number, w: number): number => (load === 'fan' ? tRef * (Math.max(w, 0) / wRef) ** 2 : tRef);

/**
 * Operating point. A load the motor cannot turn holds the shaft at standstill (the drive commutates from the rotor
 * position, so it is not driven backwards here): ω = 0, I = V/R.
 */
export function bldcPoint(m: MotorParams, load: Load, tRef: number, wRef: number): BldcOp {
  if (load === 'fan') {
    // below the friction voltage the shaft is held (operatingPoint returns ω = 0, I = V/R)
    if (!(m.v > m.i0 * m.r)) return { ...operatingPoint(m, 0), torque: 0 };
    // K·ω + R·I₀ + R·a·ω²/K = V with a = T_ref/ω_ref²: a quadratic in ω with one positive root
    const a = (m.r * tRef) / (wRef * wRef * m.k);
    const c = m.r * m.i0 - m.v;
    const w = a > 0 ? (2 * -c) / (m.k + Math.sqrt(m.k * m.k - 4 * a * c)) : -c / m.k;
    return { ...operatingPoint(m, loadTorque(load, tRef, wRef, w)), torque: loadTorque(load, tRef, wRef, w) };
  }
  const op = operatingPoint(m, tRef);
  if (op.regime === 'backward') {
    const i = m.v / m.r;
    return { ...op, regime: 'held', speed: 0, current: i, pOut: 0, pIn: m.v * i, pCu: i * i * m.r, efficiency: 0 };
  }
  return { ...op, torque: tRef };
}

/** Effective (DC-equivalent) voltage needed for speed w ≥ 0 at shaft torque t. */
export const voltageFor = (k: number, r: number, i0: number, w: number, t: number): number => k * w + r * (i0 + t / k);

/**
 * Motor constant K for speed w > 0 at torque t on voltage v: K²·ω − K·(V − R·I₀) + R·T = 0.
 * Returns both roots (large first: the low-current root, operating point above half the no-load speed), or null.
 */
export function kFor(v: number, r: number, i0: number, w: number, t: number): { hi: number; lo: number } | null {
  const b = v - r * i0;
  const disc = b * b - 4 * w * r * t;
  if (disc < 0) return null;
  const hi = (b + Math.sqrt(disc)) / (2 * w);
  if (!(hi > 0)) return null;
  const lo = hi > 0 ? (r * t) / (w * hi) : NaN; // product of roots = R·T/ω
  return { hi, lo };
}

/** Highest speed any K can reach on voltage v at a constant torque t > 0: ω = (V − R·I₀)²/(4·R·T). */
export const maxSpeedAnyK = (v: number, r: number, i0: number, t: number): number => ((v - r * i0) ** 2) / (4 * r * t);

export { motorFigures, operatingPoint, type MotorParams };

/** Phase-current figures for the drive, from the DC-equivalent current. */
export function phaseCurrents(d: Drive, i: number): { rms: number; peak: number } {
  if (d === 'block') return { rms: Math.sqrt(2 / 3) * Math.abs(i), peak: Math.abs(i) };
  const rms = Math.abs(i) / Math.sqrt(1.5);
  return { rms, peak: Math.SQRT2 * rms };
}
