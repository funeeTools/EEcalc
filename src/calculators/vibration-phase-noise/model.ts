/**
 * Vibration-induced phase noise of an oscillator — pure model (no DOM). Γ in 1/g, acceleration in g, PSD in g²/Hz.
 *
 * Acceleration sensitivity: Δf/f₀ = Γ·a (R. L. Filler, “The acceleration sensitivity of quartz crystal
 * oscillators: a review”, IEEE Trans. UFFC 35(3), 297–305, 1988). Γ is a vector; its magnitude
 * gives the worst-case direction.
 *
 * Sinusoidal vibration a(t) = A·sin(2π f_v t): FM with peak deviation Δf = Γ·A·f₀ and index β = Γ·A·f₀/f_v.
 *   sideband n at ±n·f_v: J_n(β) relative to the unmodulated carrier; for small β the first pair is
 *   L(f_v) = 20·log₁₀(β/2) = 20·log₁₀(Γ·A·f₀ / (2 f_v))  dBc   (Filler 1988; CTS “Vibration induced phase noise
 *   in quartz oscillators”, eq. 1: 200 MHz, 1 ppb/g, 1 g at 100 Hz → −60 dBc).
 * Random vibration with one-sided acceleration PSD G(f) [g²/Hz]: frequency PSD S_y = Γ²·G, phase PSD
 *   S_φ(f) = (Γ f₀)²·G(f)/f², and L(f) = S_φ/2:
 *   L(f) = 20·log₁₀(Γ·f₀·√(2·G(f)) / (2 f))  dBc/Hz   (Filler 1988; CTS paper: 10 MHz, 1 ppb/g, 0.1 g²/Hz →
 *   −53 dBc/Hz at 1 Hz, −73 at 10 Hz, …, falling 20 dB/decade).
 * Frequency multiplication by N multiplies the phase deviation: +20·log₁₀N on every level (f₀ → N·f₀).
 * Integrated over the vibration band: σ_φ² = ∫ S_φ df = (Γ f₀)²·∫ G(f)/f² df; the PSD is a power law on each
 *   log-log segment, so G/f² is too and each piece integrates exactly (powerLawIntegral). g_rms = √(∫ G df).
 * Bessel J_n by its power series (Abramowitz & Stegun 9.1.10), used for β ≤ 10.
 */

import { powerLawIntegral } from '../phase-noise-to-jitter/model';

export interface PsdPoint {
  f: number;
  /** g²/Hz */
  g: number;
}

export const sineSpur = (gamma: number, a: number, f0: number, fv: number): number => 20 * Math.log10((gamma * a * f0) / (2 * fv));
export const randomL = (gamma: number, f0: number, psd: number, f: number): number => 20 * Math.log10((gamma * f0 * Math.sqrt(2 * psd)) / (2 * f));
export const modIndex = (gamma: number, a: number, f0: number, fv: number): number => (gamma * a * f0) / fv;

/** Bessel function of the first kind J_n(x), power series (x ≤ ~12). */
export function besselJ(n: number, x: number): number {
  const h = x / 2;
  let term = h ** n;
  for (let k = 2; k <= n; k++) term /= k;
  let sum = term;
  for (let k = 1; k < 200; k++) {
    term *= (-h * h) / (k * (k + n));
    sum += term;
    if (Math.abs(term) < 1e-17 * Math.abs(sum) && k > h) break;
  }
  return sum;
}

/** PSD at f: log-log interpolation between sorted points, 0 outside the first … last point. */
export function psdAt(pts: PsdPoint[], f: number): number {
  const n = pts.length;
  // 1e-12 relative slack so a log-spaced end point that lands a rounding error outside still counts
  if (f < pts[0].f * (1 - 1e-12) || f > pts[n - 1].f * (1 + 1e-12)) return 0;
  f = Math.min(Math.max(f, pts[0].f), pts[n - 1].f);
  if (n === 1) return pts[0].g;
  let i = 0;
  while (i < n - 2 && pts[i + 1].f < f) i++;
  const a = pts[i];
  const b = pts[i + 1];
  return a.g * (f / a.f) ** (Math.log(b.g / a.g) / Math.log(b.f / a.f));
}

/** ∫ G(f)·f^k df over the profile (k = 0: g², k = −2: for the phase variance), exact per segment. */
export function psdMoment(pts: PsdPoint[], k: number): number {
  let s = 0;
  for (let i = 0; i + 1 < pts.length; i++) {
    const a = pts[i];
    const b = pts[i + 1];
    const slope = Math.log(b.g / a.g) / Math.log(b.f / a.f);
    s += powerLawIntegral(a.g * a.f ** k, a.f, b.f, slope + k);
  }
  return s;
}
