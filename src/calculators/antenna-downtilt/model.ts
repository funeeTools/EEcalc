/**
 * Base-station antenna downtilt: ray geometry over a flat or curved (effective-radius) earth and the 3GPP vertical pattern.
 * Angles in degrees (depression below the local horizontal at the antenna is positive), lengths in metres.
 *
 * Sources
 * - 3GPP TR 36.814 V9.2.0 (2017-03), Table A.2.1.1-2: A_V(θ) = −min[12((θ − θ_etilt)/θ_3dB)², SLA_V], θ_3dB = 10°, SLA_V = 20 dB
 *   (horizontal A_H(φ) = −min[12(φ/φ_3dB)², A_m], φ_3dB = 70°, A_m = 25 dB). Fetched and read from the specification.
 * - 3GPP TR 38.901 V16.1.0 (ETSI TR 138 901, 2020-11), Table 7.3-1: element pattern A″(θ″) = −min{12((θ″ − 90°)/θ_3dB)², SLA_V},
 *   θ_3dB = 65°, SLA_V = 30 dB (θ″ zenith angle, so θ″ − 90° is the angle below the horizon); §7.1.4 eq. (7.1-18): mechanical
 *   tilt is a rotation of the antenna frame about the y axis, θ′ = arccos(cos φ sin θ sin β + cos θ cos β).
 * - Effective earth radius kR (ITU-R P.834 / P.452 convention, k = 4/3 for the standard atmosphere): exact ray–sphere geometry.
 */

export const R_EARTH = 6_371_000;
const D2R = Math.PI / 180;
const R2D = 180 / Math.PI;

export interface Site {
  hb: number;
  hu: number;
  /** effective earth-radius factor; null = flat earth */
  k: number | null;
}

/** Depression angle (deg) from the antenna to a point at height h_u and ground distance d. */
export function depression(site: Site, d: number): number {
  const { hb, hu, k } = site;
  if (k == null) return Math.atan2(hb - hu, d) * R2D;
  const Re = k * R_EARTH;
  const g = d / Re;
  const r1 = Re + hb;
  const r2 = Re + hu;
  // r₁ − r₂ cos γ written as (r₁ − r₂) + 2r₂ sin²(γ/2): no cancellation of the two 6000 km radii
  return Math.atan2(r1 - r2 + 2 * r2 * Math.sin(g / 2) ** 2, r2 * Math.sin(g)) * R2D;
}

/** Ground distance (m) at which a ray at depression α (deg) reaches height h_u, or null if it never does. ≥ 90° → 0 (under the mast). */
export function distanceAt(site: Site, alphaDeg: number): number | null {
  const { hb, hu, k } = site;
  if (alphaDeg >= 90) return 0;
  const a = alphaDeg * D2R;
  if (k == null) return alphaDeg > 0 ? (hb - hu) / Math.tan(a) : null;
  const Re = k * R_EARTH;
  const r1 = Re + hb;
  const r2 = Re + hu;
  const sa = Math.sin(a);
  const disc = r1 * r1 * sa * sa - (r1 * r1 - r2 * r2);
  if (sa <= 0 || disc < 0) return null;
  // nearer intersection of the ray with the sphere of radius r2; (r1² − r2²) / (r1 sin α + √disc) avoids cancellation
  const t = (r1 * r1 - r2 * r2) / (r1 * sa + Math.sqrt(disc));
  const g = Math.atan2(t * Math.cos(a), r1 - t * sa);
  return Re * g;
}

/** Straight-line (3D) distance from the antenna to the point at ground distance d. */
export function slant(site: Site, d: number): number {
  const { hb, hu, k } = site;
  if (k == null) return Math.hypot(d, hb - hu);
  const Re = k * R_EARTH;
  const g = d / Re;
  const r1 = Re + hb;
  const r2 = Re + hu;
  return Math.sqrt((r1 - r2) ** 2 + 4 * r1 * r2 * Math.sin(g / 2) ** 2);
}

/**
 * Horizon at user height: the farthest ground distance a straight ray from the antenna reaches user height without first
 * dipping below it, kR·acos((kR + h_u)/(kR + h_b)) (the ray is then tangent to the sphere at user height). Past it the
 * path to a user skims closer to the ground than the user height, and every ray reaches user height nearer first.
 */
export function horizon(site: Site): number | null {
  if (site.k == null) return null;
  const Re = site.k * R_EARTH;
  const r1 = Re + site.hb;
  const r2 = Re + site.hu;
  // acos(r₂/r₁) = atan(√((r₁ − r₂)(r₁ + r₂))/r₂), which keeps full precision for h ≪ kR
  return Re * Math.atan(Math.sqrt((r1 - r2) * (r1 + r2)) / r2);
}

/** Radio line-of-sight distance over a smooth earth: kR[acos(kR/(kR+h_b)) + acos(kR/(kR+h_u))] ≈ √(2kR)(√h_b + √h_u). */
export function losHorizon(site: Site): number | null {
  if (site.k == null) return null;
  const Re = site.k * R_EARTH;
  const ang = (h: number) => Math.atan(Math.sqrt(h * (2 * Re + h)) / Re);
  return Re * (ang(site.hb) + ang(site.hu));
}

/** 3GPP vertical pattern (dB, ≤ 0): −min(12((θ − θ_tilt)/θ_3dB)², SLA_V), θ the angle below the horizon. */
export const av = (theta: number, tilt: number, th3: number, sla: number) => -Math.min(12 * ((theta - tilt) / th3) ** 2, sla);

/** Effective mechanical tilt seen at azimuth φ off boresight (38.901 eq. 7.1-18 for the beam plane): atan(tan β · cos φ). */
export const mechTiltAt = (betaDeg: number, phiDeg: number) => Math.atan(Math.tan(betaDeg * D2R) * Math.cos(phiDeg * D2R)) * R2D;
