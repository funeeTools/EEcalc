/**
 * Rectangular ↔ polar form of a complex number — pure model (no DOM).
 *
 *   z = a + jb = |z|∠θ = |z|·e^{jθ},   |z| = √(a² + b²) (computed with hypot, no overflow),
 *   θ = atan2(b, a) ∈ (−π, π]  (the two-argument arctangent picks the right quadrant),
 *   a = |z| cos θ,  b = |z| sin θ.
 * The angle of z = 0 is undefined (atan2(0, 0) = 0 is a convention, not a value), so it is reported as such.
 * Related forms: z* = a − jb = |z|∠−θ;  1/z = conj(z) / |z|² = (1/|z|)∠−θ.
 * Impedance Z = R + jX: admittance Y = 1/Z = G + jB with G = R/|Z|², B = −X/|Z|²; at frequency f a positive X
 * is an inductance L = X/(2πf), a negative X a capacitance C = −1/(2πfX); the parallel equivalent has
 * R_p = |Z|²/R and X_p = |Z|²/X; Q = |X|/R; power factor cos θ.
 * Sources: E. Kreyszig, Advanced Engineering Mathematics, 10th ed., §13.2 (polar form, argument, principal value);
 * J. W. Nilsson & S. A. Riedel, Electric Circuits, 10th ed., ch. 9 (phasors, impedance, admittance);
 * ISO 80000-2:2019, clause on complex numbers (modulus, argument, conjugate).
 */

import { norm180, norm360, trig } from '@/calculators/angle-units/model';

export type AngleRange = 'pm180' | '0to360';

export interface Polar {
  mag: number;
  /** degrees in the chosen range; null when z = 0 */
  deg: number | null;
}

/** Rectangular → polar. The angle is null for z = 0. */
export function toPolar(a: number, b: number, range: AngleRange = 'pm180'): Polar {
  const mag = Math.hypot(a, b);
  if (mag === 0) return { mag: 0, deg: null };
  let deg = (Math.atan2(b, a) * 180) / Math.PI;
  // exact axis angles (atan2 gives exactly 0, ±π/2, π only for exact inputs; keep them exact in degrees)
  if (b === 0) deg = a > 0 ? 0 : 180;
  else if (a === 0) deg = b > 0 ? 90 : -90;
  return { mag, deg: range === '0to360' ? norm360(deg) : norm180(deg) };
}

/** Polar (angle in degrees) → rectangular, exact on the axes (sin 180° = 0, not 1.2e-16). */
export function toRect(mag: number, deg: number): { a: number; b: number } {
  const t = trig(deg);
  return { a: mag * t.cos, b: mag * t.sin };
}

export const normDeg = (deg: number, range: AngleRange): number => (range === '0to360' ? norm360(deg) : norm180(deg));

/** Quadrant of z (1–4), or 0 on an axis. */
export function quadrantOf(a: number, b: number): 0 | 1 | 2 | 3 | 4 {
  if (a === 0 || b === 0) return 0;
  return a > 0 ? (b > 0 ? 1 : 4) : b > 0 ? 2 : 3;
}

/** 1/z, or null for z = 0. */
export function reciprocal(a: number, b: number): { a: number; b: number } | null {
  // scale first so |z|² cannot overflow or underflow
  const s = Math.max(Math.abs(a), Math.abs(b));
  if (s === 0) return null;
  const as = a / s;
  const bs = b / s;
  const d = as * as + bs * bs;
  return { a: as / d / s, b: -bs / d / s };
}
