/**
 * Radio-path geometry over a smooth spherical earth with an effective-earth-radius factor k (pure, SI).
 * Shared by the line-of-sight and fresnel-zone calculators.
 *
 *  - Effective earth radius a_e = k × 6371 km; with no other information a_e = 8500 km (k ≈ 4/3):
 *    ITU-R P.526-16 (2025) §1 and eq. (44) note; k from the refractivity gradient: ITU-R P.834-9 / P.453-14,
 *    k = 157 / (157 + dN/dh) with dN/dh in N-units/km.
 *  - Radio horizon: the tangent from a point h above a sphere of radius a_e has length √(2 a_e h + h²)
 *    (exact geometry), ≈ √(2 a_e h) for h ≪ a_e — the familiar 4.12 √h[m] km for k = 4/3 and 3.57 √h km
 *    for k = 1 (e.g. Freeman, Radio System Design for Telecommunications, 3rd ed., ch. 2).
 *  - Earth bulge (height of the curved earth above the chord between the path ends) at d₁ from one end
 *    of a path d = d₁ + d₂: b = d₁ d₂ / (2 a_e) — the parabolic approximation used in ITU-R P.530 / P.452
 *    path profiles (b[m] = d₁ d₂ / (12.74 k) with d in km).
 *  - Fresnel ellipsoid radius R_n = √(n λ d₁ d₂ / (d₁ + d₂)): ITU-R P.526-16 eq. (2) (valid for
 *    d₁, d₂ ≫ R_n).
 */

export const EARTH_RADIUS = 6371e3;

/** Effective earth radius (m) for a k-factor. */
export const effRadius = (k: number) => k * EARTH_RADIUS;

/** Distance (m) from an antenna h metres up to its radio horizon (tangent point) over an earth of radius k·a. */
export function horizon(h: number, k: number): number {
  const ae = effRadius(k);
  return Math.sqrt(2 * ae * h + h * h);
}

/** Antenna height (m) whose radio horizon is at distance d (exact inverse of `horizon`). */
export function heightForHorizon(d: number, k: number): number {
  const ae = effRadius(k);
  // √(ae² + d²) − ae, written so it does not cancel when d ≪ ae
  return (d * d) / (Math.sqrt(ae * ae + d * d) + ae);
}

/** Earth bulge (m) at d1 from one end of a path of length d (parabolic approximation). */
export function bulge(d1: number, d: number, k: number): number {
  return (d1 * (d - d1)) / (2 * effRadius(k));
}

/** Radius (m) of the n-th Fresnel ellipsoid at d1 and d2 from the two ends (λ in m). */
export function fresnelRadius(n: number, lambda: number, d1: number, d2: number): number {
  if (!(d1 > 0) || !(d2 > 0)) return 0;
  return Math.sqrt((n * lambda * d1 * d2) / (d1 + d2));
}

/** Height (m) above the datum of the straight ray between antennas at heights h1 (x = 0) and h2 (x = d), at x. */
export const rayHeight = (h1: number, h2: number, x: number, d: number) => h1 + ((h2 - h1) * x) / d;

/** k-factor from the vertical refractivity gradient dN/dh (N-units per km); ITU-R P.453 / P.834. */
export const kFromGradient = (dNdh: number) => 157 / (157 + dNdh);

export interface LosResult {
  /** Radio horizon of each antenna at the chosen k (m) */
  dh1: number;
  dh2: number;
  /** Total line-of-sight distance d_h1 + d_h2 (m) */
  dLos: number;
  /** The same with k = 1 (geometric, no refraction) */
  dh1Geo: number;
  dh2Geo: number;
  dLosGeo: number;
}

export function lineOfSight(h1: number, h2: number, k: number): LosResult {
  const dh1 = horizon(h1, k);
  const dh2 = horizon(h2, k);
  const dh1Geo = horizon(h1, 1);
  const dh2Geo = horizon(h2, 1);
  return { dh1, dh2, dLos: dh1 + dh2, dh1Geo, dh2Geo, dLosGeo: dh1Geo + dh2Geo };
}
