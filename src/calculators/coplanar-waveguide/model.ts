/**
 * Coplanar waveguide — quasi-static model (pure, SI in / SI out).
 *
 * Centre strip W, gaps G to coplanar grounds (taken as wide), on a substrate of height h and εr.
 * Conformal mapping, partial-capacitance method:
 *  - C. P. Wen, “Coplanar Waveguide: A Surface Strip Transmission Line Suitable for Nonreciprocal
 *    Gyromagnetic Device Applications”, IEEE T-MTT 17(12), 1969, pp. 1087–1090 (k₁ = W/(W+2G), the
 *    half-plane solution).
 *  - G. Ghione, C. Naldi, “Analytical Formulas for Coplanar Lines in Hybrid and Monolithic MICs”,
 *    Electronics Letters 20(4), 1984, pp. 179–181 (finite substrate h: k₂ = sinh(πW/4h)/sinh(π(W+2G)/4h));
 *    “Parameters of Coplanar Waveguides with Lower Common Planes”, Electronics Letters 19(18), 1983,
 *    pp. 734–735 (conductor backing: k₃ = tanh(πW/4h)/tanh(π(W+2G)/4h)); and IEEE T-MTT 35(3), 1987,
 *    pp. 260–267 (upper shielding and conductor backing).
 *  - R. N. Simons, Coplanar Waveguide Circuits, Components, and Systems, Wiley 2001, ch. 2.
 * A top cover at height h_c above the metal maps exactly like the backing (k₄ with h_c in place of h), in air.
 * Copper thickness: the parallel-plate capacitance of the two gap side walls, ε₀·t/G each, added in air —
 * the same correction the controlled-impedance page uses for CPWG (Cohn 1955), so the two pages agree; the
 * CPWG branch calls that page’s model directly.
 *
 * Normalised capacitances (C/ε₀) are summed per region; εeff = C/C_air and Z₀ = η₀ / √((C/ε₀)(C_air/ε₀)).
 */

import { C0, ETA0, cpwgParts, kRatioLn } from '../controlled-impedance/model';
import { kRatio } from '../stripline-diff/model';

// the same constants as the controlled-impedance page (μ₀ = 1.25663706212e-6, CODATA 2018), so both agree to the last digit
export { C0, ETA0 };

export type CpwKind = 'cpw' | 'cpwg';

export interface CpwGeom {
  kind: CpwKind;
  w: number;
  g: number;
  h: number;
  t: number;
  er: number;
  /** top cover height above the metal (m), or 0 / null for none */
  hc: number | null;
}

/** ln sinh x without overflow (x > 0). */
const lnSinh = (x: number) => x + Math.log(-Math.expm1(-2 * x)) - Math.LN2;

/** 2K(k)/K(k′) of the half-plane (air above or below the metal, no ground plane): k = W/(W+2G). */
export function halfPlane(w: number, g: number): number {
  const k = w / (w + 2 * g);
  return 2 * kRatio(k, Math.sqrt((1 - k) * (1 + k)));
}

/** 2K(k₂)/K(k₂′) of a dielectric slab of height h under the metal, open below (Ghione & Naldi 1984). */
export function slabOpen(w: number, g: number, h: number): number {
  const A = (Math.PI * w) / (4 * h);
  const B = (Math.PI * (w + 2 * g)) / (4 * h);
  const lnK = lnSinh(A) - lnSinh(B);
  // 1 − k₂² = sinh(B − A)·sinh(B + A)/sinh²B, exactly (no cancellation for narrow gaps)
  const lnKp = 0.5 * (lnSinh(B - A) + lnSinh(B + A) - 2 * lnSinh(B));
  return 2 * kRatioLn(Math.exp(lnK), lnKp);
}

/** 2K(k₃)/K(k₃′) of a region of height h closed by a ground plane (backing, or a cover at h_c in air). */
export const slabShorted = (w: number, g: number, h: number): number => cpwgParts(w, g, h, 0).sub;

export interface CpwResult {
  z0: number;
  epsEff: number;
  zAir: number;
  /** normalised capacitances: above the metal (air), gap walls, below (air-filled), below (filled) */
  cTop: number;
  cWall: number;
  cBotAir: number;
  cBot: number;
  /** filling factor q: εeff = 1 + q(εr − 1) */
  q: number;
}

export function analyse(p: CpwGeom): CpwResult {
  const { w, g, h, t, er } = p;
  const cover = p.hc != null && p.hc > 0;
  const cWall = t > 0 ? (2 * t) / g : 0;
  let cTop: number;
  let cBotAir: number;
  let cBot: number;
  if (p.kind === 'cpwg') {
    const parts = cpwgParts(w, g, h, t);
    cTop = cover ? slabShorted(w, g, p.hc!) : parts.air - parts.wall;
    cBotAir = parts.sub;
    cBot = er * parts.sub;
  } else {
    const half = halfPlane(w, g);
    cTop = cover ? slabShorted(w, g, p.hc!) : half;
    const slab = slabOpen(w, g, h);
    cBotAir = half;
    cBot = half + (er - 1) * slab;
  }
  const ca = cTop + cWall + cBotAir;
  const c = cTop + cWall + cBot;
  const epsEff = c / ca;
  return { z0: ETA0 / Math.sqrt(c * ca), epsEff, zAir: ETA0 / ca, cTop, cWall, cBotAir, cBot, q: er > 1 ? (epsEff - 1) / (er - 1) : 0 };
}

/**
 * Dielectric attenuation of a quasi-TEM line with filling factor q (Np/m):
 * α_d = (k₀ εr (εeff − 1) tan δ) / (2 √εeff (εr − 1)) — Pozar, Microwave Engineering, 4th ed., eq. 3.198
 * (written there for microstrip; it holds for any line with one dielectric and a filling factor).
 */
export function alphaDielectric(f: number, er: number, epsEff: number, tanD: number): number {
  const k0 = (2 * Math.PI * f) / C0;
  if (!(er > 1)) return (k0 * Math.sqrt(er) * tanD) / 2;
  return (k0 * er * (epsEff - 1) * tanD) / (2 * Math.sqrt(epsEff) * (er - 1));
}

/** TE₁ surface-wave cutoff of a grounded dielectric slab, c / (4h√(εr − 1)) (Pozar §3.6). */
export const fTE1 = (h: number, er: number): number => (er > 1 ? C0 / (4 * h * Math.sqrt(er - 1)) : Infinity);
