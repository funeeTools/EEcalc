/**
 * Reflective optical sensor (emitter + photodiode looking at a diffuse target) — pure link-budget model, SI in/out.
 *
 * Emitter: generalized Lambertian beam I(θ) = I₀·cosᵐθ with m = −ln 2 / ln cos φ½ (φ½ = angle of half intensity),
 *   total radiant power P_e = 2π·I₀/(m + 1) (m = 1 is a Lambertian LED, φ½ = 60°).
 * Target: flat, perpendicular to the axis at distance d, Lambertian with reflectance ρ (radiance L = ρE/π), a disc of
 *   diameter D centred on the axis (or larger than everything the receiver sees).
 * Receiver: aperture A_r beside the emitter (separation ≪ d), facing the target, hard field of view β.
 * Integrating over the illuminated disc out to the half-angle α = min(atan(D/2d), β) (inverse-square law and Lambert’s
 *   cosine law at the target and at the receiver; irradiance E = I₀cos^{m+3}θ/d², path length d/cos θ):
 *     P_r = 2ρ·A_r·I₀·(1 − cos^{m+5}α) / ((m + 5)·d²)
 *   small target (α → 0): P_r → ρ·A_r·I₀·A_t/(π·d⁴); large target: P_r → 2ρ·A_r·I₀/((m + 5)·d²).
 *   (McCluney, Introduction to Radiometry and Photometry, 2nd ed., ch. 2–3; Wolfe, Introduction to Radiometry, SPIE 1998.)
 * Ambient: a scene of reflectance ρ under in-band irradiance E_a has radiance ρE_a/π; a receiver with field of view β
 *   collects P_a = ρ·E_a·A_r·sin²β (= ρE_aA_r for a full hemisphere).
 * Detection: photocurrents I = ℛ·τ·P; noise i_n² = 2q(I_s + I_a + I_d)·B + i_amp²·B. The required signal is a fixed
 *   current, or the current that reaches a given SNR, I_s = S²qB + √((S²qB)² + S²(2q(I_a + I_d)B + i_amp²B)).
 */

export const Q_E = 1.602176634e-19;

/** Beam order m from the angle of half intensity (radians). */
export const beamOrder = (half: number): number => -Math.LN2 / Math.log(Math.cos(half));

/** Total radiant power of a cosᵐ beam with on-axis intensity I₀ (W/sr). */
export const totalPower = (i0: number, m: number): number => (2 * Math.PI * i0) / (m + 1);

export interface Link {
  /** on-axis radiant intensity, W/sr */
  i0: number;
  /** beam order */
  m: number;
  /** reflectance 0…1 */
  rho: number;
  /** target diameter (m); Infinity = larger than the field of view */
  diam: number;
  /** receiver aperture area, m² */
  ar: number;
  /** receiver half field of view (rad), ≤ π/2 */
  fov: number;
}

/** Half-angle of the part of the target the receiver collects from. */
export function alphaOf(l: Link, d: number): number {
  const at = Number.isFinite(l.diam) ? Math.atan(l.diam / 2 / d) : Math.PI / 2;
  return Math.min(at, l.fov);
}

/** Received optical power at distance d (W). */
export function received(l: Link, d: number): number {
  const a = alphaOf(l, d);
  // 1 − cos^{m+5}α, accurate for small α too: −expm1((m+5)·ln cos α) with ln cos α = log1p(−2 sin²(α/2));
  // below ~1e-150 rad that underflows, where it equals (m+5)·α²/2
  const sh = Math.sin(a / 2);
  let frac = a >= Math.PI / 2 ? 1 : -Math.expm1((l.m + 5) * Math.log1p(-2 * sh * sh));
  if (!(frac > 0)) frac = ((l.m + 5) * a * a) / 2;
  return (2 * l.rho * l.ar * l.i0 * frac) / ((l.m + 5) * d * d);
}

/** Ambient optical power collected (W). */
export const ambient = (l: Link, ea: number): number => l.rho * ea * l.ar * Math.sin(l.fov) ** 2;

/** rms noise current (A) for signal, background current, bandwidth and amplifier noise density. */
export const noiseCurrent = (is: number, ib: number, b: number, iamp: number): number => Math.sqrt(2 * Q_E * (is + ib) * b + iamp * iamp * b);

/** Signal current that reaches an amplitude SNR S (ratio) with background current ib. */
export function currentForSnr(s: number, ib: number, b: number, iamp: number): number {
  const a = s * s * Q_E * b;
  return a + Math.sqrt(a * a + s * s * (2 * Q_E * ib * b + iamp * iamp * b));
}
