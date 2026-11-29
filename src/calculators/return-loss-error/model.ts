/**
 * Return-loss measurement error — equations only.
 *
 * One-port error model of a reflectometer (coupler or bridge) normalised with a short/open, so the reflection
 * tracking is 1 (Agilent AN 1287-3 "Applying Error Correction to Network Analyzer Measurements", one-port model;
 * Keysight AN 1287-2 "Exploring the Architectures of Network Analyzers", directivity):
 *   Γ_m = E_D + Γ / (1 − E_S·Γ)
 * E_D is the directivity error (|E_D| = 10^(−D/20)), E_S the source match (test-port mismatch). With the phases of
 * E_D, E_S and Γ unknown, |Γ / (1 − E_S Γ)| lies in [ρ/(1 + sρ), ρ/(1 − sρ)] and E_D adds with any phase, so
 *   |Γ_m|max = d + ρ/(1 − sρ),   |Γ_m|min = max(0, ρ/(1 + sρ) − d, d − ρ/(1 − sρ)).
 * To first order this is the familiar ρ ± (d + sρ²).
 *
 * Optional extras at the test port (worst case, magnitudes add):
 * - a lossy, well-matched test cable of one-way loss α dB after the coupler, normalised at its far end: the leakage is
 *   not attenuated but the DUT signal is, so the effective directivity term grows by 10^(2α/20), and the source
 *   match seen by the DUT improves by the same factor (the reflected wave from the source crosses the cable twice);
 * - an adapter of return loss RL_a at the DUT: its reflection ρ_a adds to both the directivity and the source match.
 */

export interface Setup {
  /** DUT reflection magnitude ρ */
  rho: number;
  /** effective directivity term (linear) at the DUT plane */
  d: number;
  /** effective source match (linear) at the DUT plane */
  s: number;
}

export const lin = (db: number) => 10 ** (-db / 20);
export const dbOf = (g: number) => (g <= 0 ? Infinity : -20 * Math.log10(g));

/** Effective error terms at the DUT plane. srcRl / adRl in dB (null = ideal / none), cable one-way loss in dB. */
export function terms(dirDb: number, srcRl: number | null, adRl: number | null, cableDb: number): { d: number; s: number } {
  const ra = adRl == null ? 0 : lin(adRl);
  const k = 10 ** ((2 * cableDb) / 20);
  return { d: lin(dirDb) * k + ra, s: (srcRl == null ? 0 : lin(srcRl)) / k + ra };
}

export interface Band {
  gMax: number;
  gMin: number;
  /** measured RL range: rlLo from gMax (reads worse), rlHi from gMin (reads better; ∞ when a null is possible) */
  rlLo: number;
  rlHi: number;
  /** errors in dB, both ≥ 0 when the true value is inside the band */
  errLow: number;
  errHigh: number;
  worst: number;
}

export function band(u: Setup): Band {
  const { rho, d, s } = u;
  const tHi = rho / (1 - s * rho);
  const tLo = rho / (1 + s * rho);
  const gMax = d + tHi;
  const gMin = Math.max(0, tLo - d, d - tHi);
  const rl = dbOf(rho);
  const rlLo = dbOf(gMax);
  const rlHi = dbOf(gMin);
  const errLow = rl - rlLo;
  const errHigh = rlHi - rl;
  return { gMax, gMin, rlLo, rlHi, errLow, errHigh, worst: Math.max(errLow, errHigh) };
}

/** First-order bounds ρ ± (d + sρ²), as quoted in application notes (for comparison). */
export function firstOrder(u: Setup): { gMax: number; gMin: number } {
  const e = u.d + u.s * u.rho * u.rho;
  return { gMax: u.rho + e, gMin: Math.max(0, u.rho - e) };
}
