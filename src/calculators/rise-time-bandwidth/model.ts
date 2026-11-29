/**
 * Rise time ↔ bandwidth — pure model (no DOM), SI units (s, Hz).
 *
 * 10–90 % rise time of a system with −3 dB bandwidth BW:  t_r = K / BW
 *   Single pole (RC): step 1 − e^(−t/τ), τ = 1/(2π·BW) → t_r = τ·ln 9 → K = ln 9 / (2π) = 0.3497
 *     (the classic 0.35/BW; e.g. H. Johnson & M. Graham, High-Speed Digital Design, Prentice Hall 1993, App. B;
 *     Tektronix “ABCs of Probes”).
 *   Gaussian response H(f) = exp(−2π²σ²f²): impulse response a Gaussian of std σ, |H(BW)|² = ½ → σ = √(ln 2)/(2π·BW);
 *     the step is the normal CDF, 10–90 % = 2·z₀.₉·σ (z₀.₉ = Φ⁻¹(0.9) = 1.28155) → K = z₀.₉·√(ln 2)/π = 0.3396.
 *   Oscilloscopes: Gaussian-like roll-off ≈ 0.35, maximally flat (“brick-wall”) front ends 0.40–0.45
 *     (Keysight application note 5989-5733EN, “Evaluating Oscilloscope Bandwidths for your Application”; Tektronix
 *     “XYZs of Oscilloscopes”). These two are vendor conventions, not derivations.
 * Knee frequency (Johnson & Graham §1.1): f_knee = 0.5 / t_r (10–90 %), the frequency below which most of a digital
 *   edge’s energy lies.
 * Cascade: rise times of stages add root-sum-square, t = √(Σ t_i²). Exact for Gaussian stages (their impulse
 *   responses convolve and the variances add); an approximation otherwise (Johnson & Graham App. B; Tektronix).
 * Measurement: t_meas = √(t_sig² + t_probe² + t_scope² + t_other²); error ε = t_meas/t_sig − 1.
 */

import { erfc } from '@/calculators/clock-jitter/model';

/** Φ⁻¹(0.9): the 90 % quantile of the standard normal distribution */
export const Z90 = 1.2815515655446004;
export const K_SINGLE = Math.log(9) / (2 * Math.PI);
export const K_GAUSS = (Z90 * Math.sqrt(Math.LN2)) / Math.PI;

export type Response = 'single' | 'gauss' | 'flat40' | 'flat45' | 'custom';

export function kOf(resp: Response, custom: number): number {
  switch (resp) {
    case 'single':
      return K_SINGLE;
    case 'gauss':
      return K_GAUSS;
    case 'flat40':
      return 0.4;
    case 'flat45':
      return 0.45;
    default:
      return custom;
  }
}

/** Root-sum-square of rise times (null/0 entries skipped) */
export function rss(...t: (number | null | undefined)[]): number {
  return Math.sqrt(t.reduce<number>((a, x) => a + (x ? x * x : 0), 0));
}

/** Single-pole step response normalised to 1, starting at t = 0, for bandwidth bw */
export function stepSingle(t: number, bw: number): number {
  return t <= 0 ? 0 : 1 - Math.exp(-2 * Math.PI * bw * t);
}

/** erf via erfc from the clock-jitter model (A&S 7.1.5 / 7.1.14) */
export const erf = (x: number): number => 1 - erfc(x);

/** Gaussian-system step response for bandwidth bw, 50 % point at t = 0 */
export function stepGauss(t: number, bw: number): number {
  const sigma = Math.sqrt(Math.LN2) / (2 * Math.PI * bw);
  return 0.5 * (1 + erf(t / (sigma * Math.SQRT2)));
}

/** 10 % and 90 % times of the single-pole step (t from the start of the step) */
export function singleMarks(bw: number): { t10: number; t50: number; t90: number } {
  const tau = 1 / (2 * Math.PI * bw);
  return { t10: tau * Math.log(1 / 0.9), t50: tau * Math.LN2, t90: tau * Math.log(10) };
}
