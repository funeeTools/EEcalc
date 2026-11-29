/**
 * Coax cable loss — equations (pure, SI in / SI out unless named otherwise).
 *
 *  - Matched attenuation from a data-sheet fit α(f) = k₁√f + k₂f (dB/100 m, f in MHz): the conductor loss of
 *    a line in the skin-effect regime grows as √f and the dielectric loss as f (D. M. Pozar, Microwave
 *    Engineering, 4th ed., §2.7, α_c = R′/2Z₀ with R′ ∝ √f and α_d = k·tanδ/2 ∝ f).
 *  - From geometry: the coaxial-line model of the coax-impedance page (exact γ, Bessel inner conductor,
 *    thick-wall shield, G′ = ωC′tanδ).
 *  - Mismatched load on a lossy line (Pozar §2.7, “power loss on a lossy line with a mismatched load”):
 *      P_in = |V₀⁺|²/(2Z₀)·(e^{2αℓ} − |Γ_L|² e^{−2αℓ}),  P_L = |V₀⁺|²/(2Z₀)·(1 − |Γ_L|²),
 *    so the loss between the net power entering the cable and the power absorbed by the load is
 *      L = 10 log₁₀[(e^{2αℓ} − |Γ|² e^{−2αℓ}) / (1 − |Γ|²)],
 *    and the reflection seen at the input is |Γ_in| = |Γ_L| e^{−2αℓ}.
 */

export const NP_PER_DB = Math.LN10 / 20;

/** Fit attenuation, dB per 100 m, at f in Hz. */
export const fitAtten = (k1: number, k2: number, f: number): number => k1 * Math.sqrt(f / 1e6) + k2 * (f / 1e6);

/** Frequency (Hz) where the fit reaches a (dB/100 m): k₂x² + k₁x − a = 0 with x = √f_MHz. */
export function fitFreqFor(k1: number, k2: number, a: number): number {
  const x = k2 > 0 ? (-k1 + Math.sqrt(k1 * k1 + 4 * k2 * a)) / (2 * k2) : a / k1;
  return x * x * 1e6;
}

export const gammaOf = (vswr: number): number => (vswr - 1) / (vswr + 1);

/** Total loss (dB) between net input power and load power for matched loss A (dB) and load |Γ|. */
export function totalLossDb(aDb: number, g: number): number {
  const x = 10 ** (aDb / 10); // e^{2αℓ}
  return 10 * Math.log10((x - (g * g) / x) / (1 - g * g));
}

/** Matched loss (dB) that gives a total loss L (dB) with load |Γ| (exact inverse of totalLossDb). */
export function matchedLossFor(lDb: number, g: number): number {
  const r = 10 ** (lDb / 10) * (1 - g * g);
  const x = (r + Math.sqrt(r * r + 4 * g * g)) / 2;
  return 10 * Math.log10(x);
}
