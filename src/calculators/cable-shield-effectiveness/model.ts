/**
 * Cable shield transfer impedance — equations (pure, SI in / SI out).
 *
 * Transfer impedance Z_T (Ω/m): the voltage induced per metre in the circuit inside a shield, per ampere flowing on
 * the shield. For an electrically short cable of length ℓ the open-circuit voltage in series with the inner circuit is
 * V = Z_T·ℓ·I_s (E. F. Vance, Coupling to Shielded Cables, Wiley, 1978; Ott, EMC Engineering, 2009, ch. 2).
 *
 * Solid tube or foil (thin wall t ≪ radius): Schelkunoff's diffusion result
 *     Z_T = R_dc · γt / sinh(γt),   γ = (1 + j)/δ,   R_dc = 1/(π (D₀ + t) σ t)
 * (S. A. Schelkunoff, "The electromagnetic theory of coaxial transmission lines and cylindrical shields", Bell Syst.
 * Tech. J. 13 (1934) 532; same form as Vance's braid diffusion term below).
 *
 * Braid (E. F. Vance, "Shielding effectiveness of braided-wire shields", IEEE Trans. EMC 17 (1975) 71), with C
 * carriers of N wires of diameter d, weave angle α, diameter under the braid D₀ and mean diameter D_m = D₀ + 2d.
 * As summarised in J. Verpoorte, H. Schippers, J. H. G. J. Lansink Rotgerink, "Advanced models for the transfer
 * impedance of metal braids in cable harnesses", IEEE EMC Europe 2018 (eqs. 2, 4, 5, 10, 14–18, 25, 28, 29):
 *     Z_T = Z_d + jω M
 *     Z_d = R₀ · γd / sinh(γd),            R₀ = 4 / (π d² N C σ cos α)
 *     F = N C d / (2π D_m cos α) (fill),    K = 2F − F² (optical coverage)
 *     hole inductance (Vance; rhombic hole as an ellipse, field along the minor axis for α < 45°):
 *       ν = C² tan α / (2π D_m) holes per metre, M_h = ν μ₀ m / (2π² D_m²), m the hole's magnetic polarizability.
 *       With the hole diagonals b/sin α and b/cos α (b = (2π D_m/C) cos α − N d) this closes to
 *       α < 45°:  M_h = (π μ₀ / 6C) (1 − K)^{3/2} e² / (E(e) − (1 − e²) K(e)),        e = √(1 − tan²α)
 *       α > 45°:  M_h = (π μ₀ / 6C) (1 − K)^{3/2} e² / ((K(e) − E(e)) √(1 − e²)),   e = √(1 − cot²α)
 *       (K(e), E(e): complete elliptic integrals of modulus e; both branches → (π μ₀/6C)(1 − K)^{3/2}·4/π at 45°.)
 * Left out (see NOTES.md): the braid ("porpoising") inductance between the two carrier layers (Tyni, Kley, Sali),
 * which the review shows to be very sensitive to the carrier height, and Kley's empirical skin inductance. The review
 * also reports that Vance's ellipse overestimates the rhombic hole's polarizability (Schippers: factor 0.51 × 1.08).
 *
 * Pigtail: a shield brought out to a wire of length ℓ_p and radius r_p adds its partial self-inductance in series with
 * the shield path (Verpoorte et al. §V: termination impedance adds to Z_T·ℓ):
 *     L_p = (μ₀ ℓ_p / 2π) (ln(2ℓ_p / r_p) − 1)   (straight round wire, ℓ_p ≫ r_p, high-frequency (external) value;
 *     F. W. Grover, Inductance Calculations, 1946; C. R. Paul, Inductance: Loop and Partial, Wiley, 2010, ch. 5).
 */

import { cabs, cadd, cdiv, cexp, cmul, csub, cx, type Cx } from '@/calculators/shielding-effectiveness/model';
import { skinDepth } from '@/calculators/skin-depth/model';
import { MU0 } from '@/physics/constants';

/** Complete elliptic integrals K(k), E(k) of modulus k (0 ≤ k < 1) by the arithmetic-geometric mean. */
export function ellipKE(k: number): { K: number; E: number } {
  let a = 1;
  let b = Math.sqrt(1 - k * k);
  let c = k;
  let sum = 0.5 * c * c;
  let pow = 0.5;
  for (let i = 0; i < 40 && Math.abs(c) > 1e-17; i++) {
    const an = (a + b) / 2;
    c = (a - b) / 2;
    b = Math.sqrt(a * b);
    a = an;
    pow *= 2;
    sum += pow * c * c;
  }
  const K = Math.PI / (2 * a);
  return { K, E: K * (1 - sum) };
}

/** Wall thicknesses beyond this many skin depths are evaluated at it (the leakage is then an upper bound). */
export const MAX_DEPTHS = 40;

/** γx / sinh(γx) with γ = (1 + j)/δ, x a thickness: the diffusion factor of a wall. */
export function diffusion(x: number, delta: number): Cx {
  // Beyond 40 skin depths the factor (< 5·10⁻¹⁶) is far below any real leakage (connectors, joints) and would
  // underflow towards 10⁻³⁰⁰; it is held at its 40δ value, so the result is then an upper bound.
  const u = Math.min(x / delta, MAX_DEPTHS);
  if (u < 1e-4) return cx(1, 0);
  const g = cx(u, u);
  // sinh(g) = (e^g − e^−g)/2; for large u use 2·g·e^−g to avoid overflow
  const sh = csub(cexp(g), cexp(cx(-u, -u)));
  return cdiv(cscale2(g, 2), sh);
}
const cscale2 = (a: Cx, k: number): Cx => ({ re: a.re * k, im: a.im * k });

export interface BraidGeometry {
  /** diameter under the braid, wire diameter (m) */
  d0: number;
  d: number;
  /** wires per carrier, carriers */
  n: number;
  c: number;
  /** weave angle (rad) */
  alpha: number;
}

export interface BraidParams {
  dm: number;
  fill: number;
  coverage: number;
  /** split width between neighbouring carriers (m) */
  b: number;
  holesPerM: number;
  picksPerM: number;
  lay: number;
  r0: number;
  /** Vance hole inductance (H/m) and the hole's eccentricity */
  lh: number;
  e: number;
}

export function braidParams(g: BraidGeometry, sigma: number): BraidParams {
  const { d0, d, n, c, alpha } = g;
  const dm = d0 + 2 * d;
  const ca = Math.cos(alpha);
  const ta = Math.tan(alpha);
  const fill = (n * c * d) / (2 * Math.PI * dm * ca);
  const coverage = 2 * fill - fill * fill;
  const b = ((2 * Math.PI * dm) / c) * ca - n * d;
  const picksPerM = (c * ta) / (2 * Math.PI * dm);
  const r0 = 4 / (Math.PI * d * d * n * c * sigma * ca);
  const pre = ((Math.PI * MU0) / (6 * c)) * Math.max(1 - coverage, 0) ** 1.5;
  let shape: number; // e²/(E − (1 − e²)K) or e²/((K − E)√(1 − e²)), → 4/π at 45°
  if (alpha <= Math.PI / 4) {
    const e = Math.sqrt(Math.max(1 - ta * ta, 0));
    if (e < 1e-3) shape = 4 / Math.PI / (1 + (e * e) / 8);
    else {
      const { K, E } = ellipKE(e);
      shape = (e * e) / (E - (1 - e * e) * K);
    }
    return { dm, fill, coverage, b, holesPerM: picksPerM * c, picksPerM, lay: (Math.PI * dm) / ta, r0, lh: pre * shape, e };
  }
  const ct = 1 / ta;
  const e = Math.sqrt(Math.max(1 - ct * ct, 0));
  if (e < 1e-3) shape = 4 / Math.PI / (1 + (3 * e * e) / 8) / Math.sqrt(1 - e * e);
  else {
    const { K, E } = ellipKE(e);
    shape = (e * e) / ((K - E) * Math.sqrt(1 - e * e));
  }
  return { dm, fill, coverage, b, holesPerM: picksPerM * c, picksPerM, lay: (Math.PI * dm) / ta, r0, lh: pre * shape, e };
}

export type ShieldKind = 'braid' | 'foil' | 'tube';

export interface ShieldSpec {
  kind: ShieldKind;
  sigma: number;
  d0: number;
  /** braid */
  d: number;
  n: number;
  c: number;
  alpha: number;
  /** foil / tube wall thickness */
  tw: number;
}

export interface TransferImpedance {
  /** Z_T per metre (complex) */
  zt: Cx;
  /** DC resistance per metre, diffusion term, mutual (leakage) inductance per metre */
  rdc: number;
  zd: Cx;
  m: number;
  delta: number;
}

export function transferImpedance(s: ShieldSpec, f: number): TransferImpedance {
  const delta = skinDepth(f, s.sigma, 1);
  if (s.kind === 'braid') {
    const p = braidParams({ d0: s.d0, d: s.d, n: s.n, c: s.c, alpha: s.alpha }, s.sigma);
    const zd = cmul(cx(p.r0), diffusion(s.d, delta));
    return { zt: cadd(zd, cx(0, 2 * Math.PI * f * p.lh)), rdc: p.r0, zd, m: p.lh, delta };
  }
  const rdc = 1 / (Math.PI * (s.d0 + s.tw) * s.sigma * s.tw);
  const zd = cmul(cx(rdc), diffusion(s.tw, delta));
  return { zt: zd, rdc, zd, m: 0, delta };
}

/** Partial self-inductance of a straight round wire, high-frequency value (≥ 0). */
export function wireInductance(len: number, dia: number): number {
  const r = dia / 2;
  return Math.max(0, ((MU0 * len) / (2 * Math.PI)) * (Math.log((2 * len) / r) - 1));
}

export const magnitude = cabs;
