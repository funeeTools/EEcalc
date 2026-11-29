/**
 * Fresnel-zone clearance and single knife-edge diffraction (pure, SI in / SI out).
 *
 *  - Fresnel ellipsoid radius R_n = √(n λ d₁ d₂ / (d₁ + d₂)): ITU-R P.526-16 (11/2025) eq. (2);
 *    practical form R_n = 550 √(n d₁ d₂ / ((d₁ + d₂) f)) m with d in km, f in MHz (eq. 3).
 *  - Knife-edge parameter ν = h √((2/λ)(1/d₁ + 1/d₂)), h = height of the edge above the straight ray
 *    (negative below it): P.526-16 eq. (26). With r₁ the first-zone radius this is ν = √2 · h / r₁.
 *  - Knife-edge loss J(ν) = −20 log10( √((1 − C − S)² + (C − S)²) / 2 ) dB, C and S the Fresnel integrals:
 *    P.526-16 eq. (30); C, S from Boersma's approximation with the coefficients of P.526-16 §2.7, eqs. (8)–(10).
 *    The approximation J(ν) ≈ 6.9 + 20 log10(√((ν − 0.1)² + 1) + ν − 0.1) for ν > −0.78 is eq. (31).
 *  - Earth bulge and effective earth radius: shared with the line-of-sight calculator (../line-of-sight/model).
 */

import { bulge, fresnelRadius, rayHeight } from '../line-of-sight/model';

export { bulge, fresnelRadius, rayHeight };

// Boersma coefficients, ITU-R P.526-16 §2.7
const A = [1.59576914, -0.000001702, -6.808568854, -0.000576361, 6.920691902, -0.016898657, -3.05048566, -0.075752419, 0.850663781, -0.025639041, -0.15023096, 0.034404779];
const B = [-0.000000033, 4.255387524, -0.00009281, -7.7800204, -0.009520895, 5.075161298, -0.138341947, -1.363729124, -0.403349276, 0.702222016, -0.216195929, 0.019547031];
const C = [0, -0.024933975, 0.000003936, 0.005770956, 0.000689892, -0.009497136, 0.011948809, -0.006748873, 0.00024642, 0.002102967, -0.00121793, 0.000233939];
const D = [0.19947114, 0.000000023, -0.009351341, 0.000023006, 0.004851466, 0.001903218, -0.017122914, 0.029064067, -0.027928955, 0.016497308, -0.005598515, 0.000838386];

/** Fresnel integrals C(ν), S(ν) = ∫₀^ν cos/sin(πs²/2) ds (Boersma, P.526-16 eqs. 8–10). */
export function fresnelCS(nu: number): [number, number] {
  const sign = nu < 0 ? -1 : 1;
  const x = 0.5 * Math.PI * nu * nu;
  if (x === 0) return [0, 0];
  let re = 0;
  let im = 0;
  let base: number;
  let p = 1;
  const [P, Q, t] = x < 4 ? [A, B, x / 4] : [C, D, 4 / x];
  for (let i = 0; i < 12; i++) {
    re += P[i] * p;
    im -= Q[i] * p;
    p *= t;
  }
  base = Math.sqrt(t);
  // exp(jx) · √t · (re + j im)
  const cr = Math.cos(x);
  const ci = Math.sin(x);
  let fr = base * (re * cr - im * ci);
  let fi = base * (re * ci + im * cr);
  if (x >= 4) {
    fr += 0.5;
    fi += 0.5;
  }
  return [sign * fr, sign * fi];
}

/** Single knife-edge diffraction loss J(ν) in dB, P.526-16 eq. (30) (negative = slight gain, ν ≲ −0.8). */
export function knifeEdgeLoss(nu: number): number {
  const [c, s] = fresnelCS(nu);
  return -20 * Math.log10(Math.hypot(1 - c - s, c - s) / 2);
}

/** P.526-16 eq. (31): the closed-form approximation, defined for ν > −0.78 (0 dB below that). */
export function knifeEdgeLossApprox(nu: number): number {
  if (nu <= -0.78) return 0;
  return 6.9 + 20 * Math.log10(Math.sqrt((nu - 0.1) ** 2 + 1) + nu - 0.1);
}

/** Knife-edge parameter from the edge height above the ray h (m), eq. (26). */
export const nuOf = (h: number, lambda: number, d1: number, d2: number) => h * Math.sqrt((2 / lambda) * (1 / d1 + 1 / d2));

export interface ClearanceInputs {
  lambda: number;
  /** Path length and obstacle distance from the Tx (m) */
  d: number;
  d1: number;
  /** Antenna heights and obstacle height above the common datum (m) */
  ht: number;
  hr: number;
  ho: number;
  /** Effective earth-radius factor */
  k: number;
  /** Fresnel zone number */
  n: number;
}

export interface Clearance {
  d2: number;
  /** n-th zone radius at the obstacle, and at mid-path (its largest value) */
  rn: number;
  rnMid: number;
  r1: number;
  /** Ray height above the datum at the obstacle */
  ray: number;
  /** Earth bulge at the obstacle */
  b: number;
  /** Obstacle top including the bulge, above the chord between the antenna feet */
  top: number;
  /** Clearance of the ray over the obstacle top (m), positive = clear */
  c: number;
  /** Clearance as a fraction of the first Fresnel radius */
  frac: number;
  nu: number;
  /** Knife-edge loss: exact (eq. 30) and the eq. (31) approximation, dB */
  j: number;
  jApprox: number;
}

export function clearance(p: ClearanceInputs): Clearance {
  const d2 = p.d - p.d1;
  const rn = fresnelRadius(p.n, p.lambda, p.d1, d2);
  const rnMid = fresnelRadius(p.n, p.lambda, p.d / 2, p.d / 2);
  const r1 = fresnelRadius(1, p.lambda, p.d1, d2);
  const ray = rayHeight(p.ht, p.hr, p.d1, p.d);
  const b = bulge(p.d1, p.d, p.k);
  const top = p.ho + b;
  const c = ray - top;
  const nu = nuOf(-c, p.lambda, p.d1, d2);
  return { d2, rn, rnMid, r1, ray, b, top, c, frac: c / r1, nu, j: knifeEdgeLoss(nu), jApprox: knifeEdgeLossApprox(nu) };
}
