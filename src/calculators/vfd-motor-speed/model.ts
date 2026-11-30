/**
 * V/f (scalar) control of an induction motor from a variable-frequency drive — steady state.
 *
 * Sources: A. Hughes & B. Drury, Electric Motors and Drives, 4th ed. (Newnes 2013), ch. 7 (inverter-fed induction
 * motor drives): below base frequency the drive keeps V/f, hence the air-gap flux, constant, so the torque–slip-speed
 * curve keeps its shape and simply shifts along the speed axis — the slip speed for a given torque is the same at every
 * frequency, and full (rated) torque is available at every speed; extra voltage ("low-speed boost") makes up for the
 * stator resistance drop at low frequency. Above base frequency the voltage is held at its rated value, the flux falls
 * as f_N/f, the current-limited torque falls as f_N/f (constant power) and the pull-out torque as (f_N/f)².
 * Chapman, Electric Machinery Fundamentals 4th ed. §7-9 (speed control by changing the line frequency) gives the same.
 *
 * Linear (low-slip) region: T ∝ Φ²·f_slip, so with Φ ∝ V/f the slip speed at torque T is
 *   Δn = Δn_N · (T/T_N) · (Φ_N/Φ)²  →  Δn_N·T/T_N below base, Δn_N·(T/T_N)·(f/f_N)² above base.
 */

import { syncRpm } from '@/calculators/induction-motor-slip/model';

export interface VfdMotor {
  vN: number; // rated line voltage, V
  fN: number; // base (rated) frequency, Hz
  p: number; // poles
  nN: number; // rated speed, rpm
  tN: number; // rated torque, N·m
  kb: number; // breakdown torque / rated torque (0: not given)
  boost: number; // boost voltage at 0 Hz as a fraction of V_N
}

/** Drive output voltage at frequency f: linear boost profile up to base frequency, then constant. */
export const voltageAt = (m: VfdMotor, f: number) => (f >= m.fN ? m.vN : m.boost * m.vN + (1 - m.boost) * m.vN * (f / m.fN));

/** Flux relative to rated (1 below base, f_N/f above). The boost is taken as making up the stator drop, not as extra flux. */
export const fluxAt = (m: VfdMotor, f: number) => (f <= m.fN ? 1 : m.fN / f);

/** Continuous torque available (rated current): T_N below base, T_N·f_N/f above, capped by the pull-out torque. */
export function torqueAvail(m: VfdMotor, f: number) {
  const cont = m.tN * fluxAt(m, f);
  const pull = m.kb > 0 ? m.kb * m.tN * fluxAt(m, f) ** 2 : Infinity;
  return { cont: Math.min(cont, pull), pull };
}

/** Rated slip speed (rpm) from the nameplate. */
export const ratedSlipRpm = (m: VfdMotor) => syncRpm(m.fN, m.p) - m.nN;

/** Slip speed (rpm) needed for torque T at frequency f (linear region). */
export const slipRpm = (m: VfdMotor, f: number, t: number) => (ratedSlipRpm(m) * (t / m.tN)) / fluxAt(m, f) ** 2;

export type LoadKind = 'ct' | 'fan';

/** Load torque at motor speed n (rpm): constant, or quadratic in speed (fans, centrifugal pumps; affinity laws). */
export const loadTorque = (kind: LoadKind, tLoad: number, n: number, nN: number) => (kind === 'ct' ? tLoad : tLoad * (Math.max(n, 0) / nN) ** 2);

/**
 * Steady-state motor speed (rpm) at drive frequency f under the load. For a quadratic load the speed and torque are
 * found together: n = n_s − Δn(T(n)) is a quadratic in n, solved in closed form (the positive root).
 */
export function speedAt(m: VfdMotor, f: number, kind: LoadKind, tLoad: number): { n: number; t: number } {
  const ns = syncRpm(f, m.p);
  const k = ratedSlipRpm(m) / m.tN / fluxAt(m, f) ** 2; // rpm per N·m
  if (kind === 'ct') return { n: ns - k * tLoad, t: tLoad };
  // n = ns − k·tLoad·(n/nN)²  →  a·n² + n − ns = 0, a = k·tLoad/nN²
  const a = (k * tLoad) / (m.nN * m.nN);
  const n = a > 0 ? (-1 + Math.sqrt(1 + 4 * a * ns)) / (2 * a) : ns;
  return { n, t: loadTorque(kind, tLoad, n, m.nN) };
}
