/**
 * Radiated emission estimate — equations (pure, SI).
 *
 * Differential mode: a small current loop (area A ≪ λ²) is a magnetic dipole. Its far field is largest in the plane of the loop (zero on its axis):
 *   E = (η₀ π / c²) · I · A · f² / r = 1.316×10⁻¹⁴ · I · A · f² / r        (V/m, I in A, A in m², f in Hz, r in m)
 * (C. R. Paul, Introduction to EMC, 2nd ed., 2006, ch. 10; H. W. Ott, EMC Engineering, 2009, ch. 12).
 * A reflecting ground plane can add the direct and reflected rays in phase: up to ×2 (Ott ch. 12 writes 263×10⁻¹⁶).
 *
 * Common mode: a short cable of length L carrying a net common-mode current I_cm (what a current probe round
 * the whole cable reads) is a Hertzian dipole: E = η₀ · I · L / (2 λ r) = (μ₀/2) · I · f · L / r
 * = 6.283×10⁻⁷ · I · f · L / r in free space. Paul ch. 10 writes the same field as 1.257×10⁻⁶ · I_C · f · L / r
 * with I_C the current on each of two wires (net 2 I_C); Ott's 4π×10⁻⁷ · f · L · I_cm / r (ch. 12) is the
 * net-current monopole over a ground plane, i.e. the free-space value ×2. This page therefore uses
 * 6.283×10⁻⁷ for free space and ×2 with the ground plane, the same ×2 as for the loop.
 *
 * Source spectrum: a trapezoidal clock of amplitude X, period T = 1/f₀, pulse width τ = D·T (50 % points),
 * rise = fall time t_r has one-sided harmonic amplitudes (Paul ch. 3, Ott ch. 12)
 *   c_n = 2 X D |sinc(nπD)| · |sinc(nπ t_r f₀)|,  sinc x = sin x / x,
 * bounded by the envelope 2 X D_e · min(1, 1/(nπD_e)) · min(1, 1/(nπ t_r f₀)), D_e = min(D, 1 − D), whose
 * corners are 1/(π τ) and 1/(π t_r). The EMI receiver reads the rms value of each harmonic: c_n / √2.
 */

export const ETA0 = 376.730313412;
export const C0 = 299792458;
/** Loop constant η₀π/c² ≈ 1.3169×10⁻¹⁴ (Paul/Ott write 1.316×10⁻¹⁴) */
export const K_DM = (ETA0 * Math.PI) / (C0 * C0);
/** Short-wire constant η₀/(2c) = μ₀/2 ≈ 6.283×10⁻⁷ for the net current in free space */
export const K_CM = ETA0 / (2 * C0);

export type Spectrum = 'envelope' | 'exact';

const sinc = (x: number) => (Math.abs(x) < 1e-12 ? 1 : Math.sin(x) / x);

/** One-sided peak amplitude of harmonic n of a trapezoid of amplitude 1. */
export function trapHarmonic(n: number, duty: number, tr: number, f0: number, kind: Spectrum): number {
  if (kind === 'exact') return 2 * duty * Math.abs(sinc(n * Math.PI * duty)) * Math.abs(sinc(n * Math.PI * tr * f0));
  const de = Math.min(duty, 1 - duty);
  return 2 * de * Math.min(1, 1 / (n * Math.PI * de)) * Math.min(1, 1 / (n * Math.PI * tr * f0));
}

/** Field (V/m, same measure as I) of a small loop at distance r; g = 1 free space, 2 with ground reflection. */
export const eLoop = (i: number, area: number, f: number, r: number, g: number) => (g * K_DM * i * area * f * f) / r;
/** Field (V/m) of a short cable with net common-mode current i at distance r. */
export const eCable = (i: number, len: number, f: number, r: number, g: number) => (g * K_CM * i * f * len) / r;

export const dBuV = (v: number) => 20 * Math.log10(v / 1e-6);
export const fromdBuV = (db: number) => 1e-6 * 10 ** (db / 20);
