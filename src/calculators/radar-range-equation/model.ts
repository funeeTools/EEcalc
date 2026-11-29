/**
 * Monostatic radar range equation with pulse integration (pure, SI in / SI out).
 *
 *  - Single-pulse SNR  SNR₁ = P_t G_t G_r λ² σ / ((4π)³ R⁴ k T_s B L)
 *    M. I. Skolnik, Introduction to Radar Systems, 3rd ed. (2001), ch. 2 (with T_s = T₀ F_n, T₀ = 290 K);
 *    M. A. Richards, Fundamentals of Radar Signal Processing, 2nd ed. (2014), ch. 2 (B ≈ 1/τ for a
 *    matched filter, i.e. SNR = E/N₀ = P_t τ … / (k T_s)).
 *  - Coherent integration of N pulses: SNR gain N (Richards, ch. 6).
 *  - Non-coherent integration and the SNR needed for a probability of detection P_d at a false-alarm
 *    probability P_fa: Albersheim's closed-form fit to Robertson's curves for a non-fluctuating target and
 *    a linear envelope detector (W. J. Albersheim, Proc. IEEE 69(7), 1981, p. 839; quoted by Richards):
 *      A = ln(0.62 / P_fa),  B = ln(P_d / (1 − P_d))
 *      SNR₁[dB] = −5 log₁₀ N + (6.2 + 4.54 / √(N + 0.44)) · log₁₀(A + 0.12 A B + 1.7 B)
 *    stated accuracy about 0.2 dB for 10⁻⁷ ≤ P_fa ≤ 10⁻³, 0.1 ≤ P_d ≤ 0.9, 1 ≤ N ≤ 8096.
 *    It inverts in closed form for P_d.
 *  - Boltzmann constant k = 1.380 649 × 10⁻²³ J/K (SI 2019, exact).
 */

import { C_LIGHT } from '@/physics/constants';

export const K_B = 1.380649e-23;
export const T0 = 290;
export const FOUR_PI_CUBED = (4 * Math.PI) ** 3;

export const db = (x: number) => 10 * Math.log10(x);
export const undb = (x: number) => 10 ** (x / 10);

export interface RadarInputs {
  pt: number;
  /** Linear gains */
  gt: number;
  gr: number;
  f: number;
  sigma: number;
  /** System noise temperature (K) */
  ts: number;
  /** Noise bandwidth (Hz) */
  b: number;
  /** Linear system loss (≥ 1) */
  loss: number;
}

/** Everything in the single-pulse SNR except R⁻⁴: SNR₁ = K / R⁴. */
export function radarConstant(p: RadarInputs): number {
  const lambda = C_LIGHT / p.f;
  return (p.pt * p.gt * p.gr * lambda * lambda * p.sigma) / (FOUR_PI_CUBED * K_B * p.ts * p.b * p.loss);
}

export const snrAt = (p: RadarInputs, r: number) => radarConstant(p) / r ** 4;
/** Range (m) at which the single-pulse SNR equals snr1 (linear). */
export const rangeFor = (p: RadarInputs, snr1: number) => (radarConstant(p) / snr1) ** 0.25;

/** Albersheim: single-pulse SNR (dB) needed for P_d, P_fa with N pulses integrated non-coherently. */
export function albersheim(pd: number, pfa: number, n: number): number {
  const A = Math.log(0.62 / pfa);
  const B = Math.log(pd / (1 - pd));
  return -5 * Math.log10(n) + (6.2 + 4.54 / Math.sqrt(n + 0.44)) * Math.log10(A + 0.12 * A * B + 1.7 * B);
}

/** Inverse of `albersheim` for P_d; null where the fit has no answer (argument of the log ≤ 0). */
export function albersheimPd(snrDb: number, pfa: number, n: number): number | null {
  const A = Math.log(0.62 / pfa);
  const z = 10 ** ((snrDb + 5 * Math.log10(n)) / (6.2 + 4.54 / Math.sqrt(n + 0.44)));
  const B = (z - A) / (0.12 * A + 1.7);
  const pd = 1 / (1 + Math.exp(-B));
  return Number.isFinite(pd) ? pd : null;
}

export type Integration = 'none' | 'coherent' | 'noncoherent';

/** Integration gain (linear) of N pulses; non-coherent from Albersheim at the given P_d, P_fa. */
export function integrationGain(kind: Integration, n: number, pd: number, pfa: number): number {
  if (kind === 'none' || n <= 1) return 1;
  if (kind === 'coherent') return n;
  return undb(albersheim(pd, pfa, 1) - albersheim(pd, pfa, n));
}
