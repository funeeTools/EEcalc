/**
 * Stepper motor — equations (pure, SI in/out).
 *
 * Kinematics: a two-phase hybrid stepper with full-step angle θ_s makes N_fs = 360°/θ_s full steps per
 * revolution; a driver with μ microsteps per full step needs N_fs·μ STEP pulses per revolution.
 *
 * Torque–speed limit (voltage-limited chopper drive). The motor is treated as a two-phase permanent-magnet
 * synchronous machine (A. Hughes, Electric Motors and Drives, 3rd ed., 2006, ch. 9: the hybrid stepper as a
 * synchronous machine), in the rotor (d, q) frame with ω_e = N_r·ω, N_r = 90°/θ_s (rotor teeth), E = K_e·ω:
 *     v_d = R·i_d − ω_e·L·i_q,   v_q = R·i_q + ω_e·L·i_d + E,   T = K_t·i_q
 * The driver limits the current amplitude to Î = √2·I_D and can apply at most V_m = k_V·V_S per phase
 * (k_V = 4/π: the fundamental of a ±V_S square wave, which a chopper bridge approaches at full duty above the
 * corner). An open-loop stepper settles at whatever load angle the load needs, so the pull-out torque is the
 * largest K_t·i_q over all current vectors with |i| ≤ Î and |v| ≤ V_m. In the current plane the voltage limit is a
 * disc of radius V_m/|Z| centred at −jE/Z (Z = R + jω_eL), the current limit a disc of radius Î at the origin;
 * the optimum is the highest point of their intersection (closed form below). Above the corner the optimum has
 * i_d < 0 (the current leads the back-EMF, like field weakening), so the torque falls off smoothly instead of
 * stopping where E = V_S.
 * K_t = K_e (SI) is estimated from the holding torque, which data sheets give with both phases on at the rated
 * current: T_H = √2·K_t·I_rated. This is the same estimate as the widely used back-EMF formula
 * E_pk = √2·π·T_H·(rev/s)/I_rated.
 * Detent torque is subtracted as a constant loss while turning (step-motor basics guides: it is "always a loss
 * when the motor is turning").
 * The inductance-only rule (R = E = 0, V_S): the current needs t_r = L·Î/V_S to rise to Î, and the corner falls
 * where ω_e·t_r = 1, i.e. the full-step period is (π/2)·t_r. It is kept only as a comparison curve.
 *
 * Static torque–angle curve: T = T_0·sin((π/2)·θ/θ_s), so one microstep (θ_s/μ) moves against at most
 * T_0·sin(π/(2μ)), and a static load T_L leaves the rotor lagging (2θ_s/π)·asin(T_L/T_0).
 */

export const RPM = (2 * Math.PI) / 60;
/** Fundamental of a ±1 square wave: the phase voltage a chopper bridge reaches at full duty. */
export const K_SQUARE = 4 / Math.PI;

export interface StepperMotor {
  /** full-step angle (degrees) */
  stepDeg: number;
  /** holding torque, both phases at rated current (N·m) */
  tH: number;
  /** detent torque (N·m) */
  tD: number;
  /** rated phase current (A, dc per phase in full step) */
  iR: number;
  /** phase resistance (Ω) */
  r: number;
  /** phase inductance (H) */
  l: number;
}

export interface Drive {
  /** supply voltage (V) */
  vS: number;
  /** drive current, rms per phase (A) */
  iD: number;
  /** phase voltage amplitude per volt of supply (4/π for a saturated chopper bridge) */
  kV: number;
}

/** Torque (= back-EMF) constant per phase, peak current → torque (N·m/A = V·s/rad). */
export const kt = (m: StepperMotor) => m.tH / (Math.SQRT2 * m.iR);
/**
 * Range the pull-out model was checked over: the Minebea 23KY-K comparison reaches 1200 rpm on 100-tooth motors,
 * an electrical frequency of 2 kHz (6.5–10 × their corner speed). Above it iron loss and mid-band resonance, which
 * the model ignores, take a growing share of the torque.
 */
export const F_E_CHECKED = 2000;

/** Electrical (rotor-tooth) multiplier: ω_e = N_r·ω. 1.8° → 50, 0.9° → 100. */
export const rotorTeeth = (m: StepperMotor) => 90 / m.stepDeg;
/** Peak phase current set by the drive (sine microstepping, rms setting). */
export const iPeak = (d: Drive) => Math.SQRT2 * d.iD;

export interface Pullout {
  /** torque-producing current (A) */
  iq: number;
  /** current along the magnet axis (A, negative = leading the back-EMF) */
  id: number;
  /** current amplitude (A) */
  i: number;
  /** false when no current vector meets both limits (the back-EMF alone exceeds what the supply can oppose) */
  feasible: boolean;
}

/** Best current vector at shaft speed ω: the highest i_q inside both the current disc and the voltage disc. */
export function pullout(m: StepperMotor, d: Drive, w: number): Pullout {
  const ip = iPeak(d);
  const vm = d.kV * d.vS;
  const x = rotorTeeth(m) * Math.abs(w) * m.l;
  const e = kt(m) * Math.abs(w);
  const z2 = m.r * m.r + x * x;
  const cr = (-e * x) / z2;
  const ci = (-e * m.r) / z2;
  const rho = vm / Math.sqrt(z2);
  const eps = 1e-12 * Math.max(ip, rho, 1);
  const cand: [number, number][] = [];
  if (cr * cr + (ci + rho) ** 2 <= (ip + eps) ** 2) cand.push([cr, ci + rho]);
  if (cr * cr + (ip - ci) ** 2 <= (rho + eps) ** 2) cand.push([0, ip]);
  const dd = Math.hypot(cr, ci);
  if (dd > 0 && dd <= ip + rho && dd >= Math.abs(ip - rho)) {
    const a = (ip * ip - rho * rho + dd * dd) / (2 * dd);
    const h = Math.sqrt(Math.max(0, ip * ip - a * a));
    const px = (a * cr) / dd;
    const py = (a * ci) / dd;
    cand.push([px - (h * ci) / dd, py + (h * cr) / dd], [px + (h * ci) / dd, py - (h * cr) / dd]);
  }
  if (!cand.length) return { iq: 0, id: 0, i: 0, feasible: false };
  const [bid, biq] = cand.reduce((b, c) => (c[1] > b[1] ? c : b));
  return { iq: biq, id: bid, i: Math.hypot(bid, biq), feasible: true };
}

/** Available shaft torque at speed ω (N·m): K_t·i_q,max − detent; at standstill T_H·I_D/I_R − T_D if the supply allows. */
export const availableTorque = (m: StepperMotor, d: Drive, w: number) => kt(m) * pullout(m, d, w).iq - m.tD;

/** The L·I/V rule (R = 0, no back-EMF, phase voltage V_S): for comparison only. */
export function availableTorqueLOnly(m: StepperMotor, d: Drive, w: number): number {
  const ip = iPeak(d);
  const x = rotorTeeth(m) * Math.abs(w) * m.l;
  return kt(m) * (x > 0 ? Math.min(ip, d.vS / x) : ip) - m.tD;
}

/** Corner speed (rad/s): where the voltage needed at the set current, in phase with E, reaches V_m. 0 when V_m ≤ Î·R. */
export function cornerSpeed(m: StepperMotor, d: Drive): number {
  const i = iPeak(d);
  const k = kt(m);
  const vm = d.kV * d.vS;
  const a = k * k + (rotorTeeth(m) * m.l * i) ** 2;
  const b = 2 * i * m.r * k;
  const c = (i * m.r) ** 2 - vm * vm;
  if (c >= 0) return 0;
  return (-b + Math.sqrt(b * b - 4 * a * c)) / (2 * a);
}

/** Corner speed of the L·I/V rule: ω_e·L·Î = V_S. */
export const cornerSpeedLOnly = (m: StepperMotor, d: Drive) => d.vS / (rotorTeeth(m) * m.l * iPeak(d));

/**
 * Speed at which the net available torque (after detent) falls to 10 % of the low-speed torque T_0 = K_t·Î. One rule
 * for every motor: the pull-out torque only tails off as ~1/ω, so "zero torque" is not a usable top speed, and a
 * detent-dependent rule would jump when T_D goes from 0 to a small value. Bisection on the falling curve.
 */
export const TOP_FRACTION = 0.1;
export function topSpeed(m: StepperMotor, d: Drive): number {
  const thr = TOP_FRACTION * kt(m) * iPeak(d);
  const f = (w: number) => availableTorque(m, d, w) - thr;
  if (f(0) <= 0) return 0;
  let hi = Math.max(cornerSpeed(m, d), 1);
  for (let k = 0; k < 200 && f(hi) > 0; k++) hi *= 2;
  let lo = 0;
  for (let k = 0; k < 200 && hi - lo > 1e-13 * hi; k++) {
    const mid = 0.5 * (lo + hi);
    if (f(mid) > 0) lo = mid;
    else hi = mid;
  }
  return 0.5 * (lo + hi);
}

/** Torque the ramp needs at its end: SF·(T_L + J·ω/t). */
export const requiredTorque = (tL: number, j: number, w: number, tAcc: number, sf: number) => sf * (tL + (j * w) / tAcc);

/** Incremental torque of one microstep (sinusoidal torque–angle curve). */
export const microstepTorque = (t0: number, micro: number) => t0 * Math.sin(Math.PI / (2 * micro));

/** Static lag (degrees) under a load T_L < T_0. */
export const staticLagDeg = (t0: number, tL: number, stepDeg: number) => (2 * stepDeg / Math.PI) * Math.asin(Math.min(1, tL / t0));
