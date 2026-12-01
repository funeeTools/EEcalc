/**
 * Cable capacitance roll-off — pure model (no DOM), SI in/out.
 *
 * At audio frequencies a cable is electrically very short (a wavelength in polyethylene coax is about 10 km at
 * 20 kHz), so it acts as one lumped shunt capacitance C_cable = c·ℓ (c from the cable data sheet). The circuit is
 * a source with series resistance R_s (and, for a magnetic pickup, series inductance L), loaded by the total shunt
 * capacitance C = C_pickup + c·ℓ + C_in and the load resistance R_L:
 *
 *   H(jω) = 1 / (A + jωB − ω²D),  A = 1 + R_s/R_L,  B = L/R_L + R_s·C,  D = L·C
 *
 * (series-impedance / shunt-admittance divider, e.g. C. K. Alexander, M. N. O. Sadiku, Fundamentals of Electric
 * Circuits, ch. 14). With L = 0 this is the first-order RC low-pass f₋₃ = 1/(2π·(R_s ‖ R_L)·C). With L > 0 it is the
 * second-order low-pass used for passive guitar pickups (pickup = L in series with its coil resistance, with its
 * self-capacitance across the output): undamped resonance ω_n = √(A/D), Q = √(A·D)/B.
 *
 * Upper −3 dB frequency relative to DC (|H|² = 1/(2A²)), a quadratic in x = ω²:
 *   D²x² + (B² − 2AD)x − A² = 0 → x = 2A² / (P + √(P² + 4A²D²)),  P = B² − 2AD   (stable form, exact).
 * Response peak (only when 2AD > B²): x_p = (2AD − B²)/(2D²).
 */

export interface Circuit {
  /** source (pickup coil) resistance, Ω */
  rs: number;
  /** source series inductance, H (0 for a resistive line source) */
  l: number;
  /** total shunt capacitance, F */
  c: number;
  /** load resistance, Ω */
  rl: number;
}

const coef = (k: Circuit) => ({ A: 1 + k.rs / k.rl, B: k.l / k.rl + k.rs * k.c, D: k.l * k.c });

/** Upper −3 dB frequency (relative to the DC gain), Hz. Infinity when there is neither C nor L. */
export function f3db(k: Circuit): number {
  const { A, B, D } = coef(k);
  if (B === 0 && D === 0) return Infinity;
  const p = B * B - 2 * A * D;
  const disc = Math.sqrt(p * p + 4 * A * A * D * D);
  const x = p >= 0 ? (2 * A * A) / (p + disc) : (disc - p) / (2 * D * D);
  return Math.sqrt(x) / (2 * Math.PI);
}

/** Response in dB relative to the DC gain. */
export function responseDb(k: Circuit, f: number): number {
  const { A, B, D } = coef(k);
  const w = 2 * Math.PI * f;
  const re = A - D * w * w;
  const im = B * w;
  return 20 * Math.log10(A / Math.hypot(re, im));
}

/** Resonant peak of the response (frequency and height in dB above DC), or null when the response is monotonic. */
export function peak(k: Circuit): { f: number; db: number } | null {
  const { A, B, D } = coef(k);
  if (D <= 0 || 2 * A * D <= B * B) return null;
  const x = (2 * A * D - B * B) / (2 * D * D);
  const re = A - D * x;
  return { f: Math.sqrt(x) / (2 * Math.PI), db: 20 * Math.log10(A / Math.sqrt(re * re + B * B * x)) };
}

/** Undamped natural frequency and Q of the second-order (pickup) circuit; null without inductance. */
export function resonance(k: Circuit): { fn: number; q: number } | null {
  const { A, B, D } = coef(k);
  if (D <= 0) return null;
  return { fn: Math.sqrt(A / D) / (2 * Math.PI), q: Math.sqrt(A * D) / B };
}

/** DC gain of the divider R_L/(R_s + R_L), in dB. */
export const dcGainDb = (k: Circuit) => -20 * Math.log10(1 + k.rs / k.rl);

/** Free-space wavelength scaled by a velocity factor. */
export const C0 = 299792458;

export const logspace = (a: number, b: number, n: number) => Array.from({ length: n }, (_, i) => a * (b / a) ** (i / (n - 1)));
