/**
 * Servo motor — equations (pure, SI in/out; angles of the RC map in degrees).
 *
 * RC (hobby) servo: the position command is the width of a pulse repeated every frame (typically 20 ms,
 * 50 Hz). The servo maps the width linearly onto its travel: the maker states the pulse range and the angle
 * it covers (e.g. Hitec HS-422 spec sheet v2.2: 900–2100 µs for ±60°, centre 1500 µs, dead band 5 µs).
 *     θ = (t_p − t_c)·Θ/(t_max − t_min),  t_c = (t_min + t_max)/2
 * No range is assumed: 1–2 ms and 0.5–2.5 ms are both common, so the range and travel are inputs.
 * Speed rating "t₆₀ s/60°" (no load) → ω = 60°/t₆₀. Torque in kgf·cm: 1 kgf = 9.806 65 N exactly (CGPM 1901;
 * NIST SP 811 App. B), so 1 kgf·cm = 0.098 066 5 N·m.
 *
 * Industrial servo sizing (trapezoidal move, the method of servo makers' sizing guides): a move of θ in t_m
 * with equal acceleration and deceleration times t_a = a·t_m:
 *     ω_pk = θ/(t_m − t_a),  α = ω_pk/t_a
 *     T_acc = J·α + T_f,  T_run = T_f,  T_dec = −J·α + T_f   (friction opposes motion)
 *     T_rms = √[(T_acc²·t_a + T_run²·(t_m − 2t_a) + T_dec²·t_a)/(t_m + t_dwell)]
 * with zero torque during the dwell (a horizontal axis with no holding load).
 */

export const G_N = 9.80665; // standard acceleration of gravity, m/s² (exact)
export const RPM = (2 * Math.PI) / 60;

/** Pulse width → angle from centre (degrees). */
export const angleFromPulse = (tp: number, tMin: number, tMax: number, span: number) => ((tp - (tMin + tMax) / 2) * span) / (tMax - tMin);
/** Angle from centre → pulse width. */
export const pulseFromAngle = (deg: number, tMin: number, tMax: number, span: number) => (tMin + tMax) / 2 + (deg * (tMax - tMin)) / span;

export interface Move {
  /** move angle (rad) */
  theta: number;
  /** move time (s) */
  tm: number;
  /** acceleration fraction t_a/t_m (0 < a ≤ 0.5) */
  fa: number;
  /** dwell after the move (s) */
  dwell: number;
  /** total inertia at the motor shaft (kg·m²) */
  j: number;
  /** friction / load torque while moving (N·m) */
  tF: number;
}

export interface MoveResult {
  ta: number;
  tc: number;
  wPk: number;
  alpha: number;
  tAcc: number;
  tRun: number;
  tDec: number;
  tRms: number;
  tPeak: number;
  pPeak: number;
}

export function trapezoid(m: Move): MoveResult {
  const ta = m.fa * m.tm;
  const tc = m.tm - 2 * ta;
  const wPk = m.theta / (m.tm - ta);
  const alpha = wPk / ta;
  const tAcc = m.j * alpha + m.tF;
  const tRun = m.tF;
  const tDec = -m.j * alpha + m.tF;
  const tRms = Math.sqrt((tAcc * tAcc * ta + tRun * tRun * tc + tDec * tDec * ta) / (m.tm + m.dwell));
  const tPeak = Math.max(Math.abs(tAcc), Math.abs(tDec));
  return { ta, tc, wPk, alpha, tAcc, tRun, tDec, tRms, tPeak, pPeak: tAcc * wPk };
}
