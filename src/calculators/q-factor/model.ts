/**
 * Q factor — equations (pure, SI in / SI out).
 *
 * Component Q (series model: reactance X in series with its ESR):
 *   Q = |X| / ESR,  X_L = 2πfL,  X_C = 1/(2πfC);  DF = tan δ = 1/Q (capacitor, series model).
 *   Series ↔ parallel equivalent at one frequency: R_p = R_s(1 + Q²), X_p = X_s(1 + 1/Q²).
 *   (D. M. Pozar, Microwave Engineering, 4th ed., §6.1; C. Bowick, RF Circuit Design, 2nd ed., 2008,
 *   ch. 1 (component Q) and ch. 4 (series–parallel transformation); tan δ = ESR/X_C is the series-model
 *   loss factor of capacitor standards such as IEC 60384-1.)
 *
 * Resonator (Pozar §6.1–6.2, eq. 6.22 1/Q_L = 1/Q_U + 1/Q_E; G. L. Matthaei, L. Young, E. M. T. Jones,
 * Microwave Filters, Impedance-Matching Networks and Coupling Structures, 1964, ch. 11; J.-S. Hong,
 * M. J. Lancaster, Microstrip Filters for RF/Microwave Applications, 2001, resonator Q measurement):
 *   Q_L = f₀/BW (−3 dB bandwidth of the loaded response),
 *   a two-port resonator coupled equally to both ports (Q_E is the external Q of both ports together):
 *     S₂₁(f₀) = 1 − Q_L/Q_U = Q_L/Q_E,  S₁₁(f₀) = −Q_L/Q_U,
 *     S₂₁(f) = S₂₁(f₀) / (1 + j Q_L (f/f₀ − f₀/f))   (single-pole response of a lumped resonator).
 */

export const TWO_PI = 2 * Math.PI;

/** Reactance magnitude of an inductor or capacitor. */
export function reactance(kind: 'L' | 'C', value: number, f: number): number {
  return kind === 'L' ? TWO_PI * f * value : 1 / (TWO_PI * f * value);
}

/** Series → parallel equivalent of a lossy reactance with quality factor Q (exact at one frequency). */
export function toParallel(rs: number, xs: number): { rp: number; xp: number; q: number } {
  const q = xs / rs;
  return { rp: rs * (1 + q * q), xp: xs * (1 + 1 / (q * q)), q };
}

/** Exact −3 dB frequencies of a single-pole resonator with loaded Q (series RLC or parallel tank). */
export function halfPower(f0: number, q: number): { f1: number; f2: number } {
  const a = 1 / (2 * q);
  const r = Math.sqrt(1 + a * a);
  return { f1: f0 * (r - a), f2: f0 * (r + a) };
}

/** |Z| of a series R–L–C at f (the component with an ideal partner that resonates it at f₀). */
export function seriesZ(r: number, f0: number, q: number, f: number): number {
  // X(f) = X₀ (f/f₀ − f₀/f), X₀ = Q·R
  const x = q * r * (f / f0 - f0 / f);
  return Math.hypot(r, x);
}

export interface ResonatorQ {
  qL: number;
  qU: number;
  qE: number;
  /** |S21| at resonance (linear) */
  s21: number;
  /** |S11| at resonance (linear) */
  s11: number;
  /** insertion loss at resonance, dB */
  il: number;
  /** return loss at resonance, dB */
  rl: number;
  /** fraction of the incident power dissipated in the resonator */
  pDiss: number;
  /** coupling coefficient of one port, β = Q_U / Q_E1 with Q_E1 = 2 Q_E */
  beta: number;
}

/** Everything from Q_U and Q_E (symmetric two-port). */
export function resonator(qU: number, qE: number): ResonatorQ {
  const qL = 1 / (1 / qU + 1 / qE);
  const s21 = qL / qE; // = 1 − Q_L/Q_U, without the cancellation
  const s11 = qL / qU;
  return { qL, qU, qE, s21, s11, il: -20 * Math.log10(s21), rl: -20 * Math.log10(s11), pDiss: 1 - s21 * s21 - s11 * s11, beta: qU / (2 * qE) };
}

/** |S21| in dB of the symmetric two-port resonator at f. */
export function s21dB(f0: number, qL: number, s21at0: number, f: number): number {
  const y = qL * (f / f0 - f0 / f);
  return 20 * Math.log10(s21at0) - 10 * Math.log10(1 + y * y);
}
