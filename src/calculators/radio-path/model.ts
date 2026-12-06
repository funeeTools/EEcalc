/**
 * Line of sight and Fresnel clearance over a smooth effective earth — equations only (SI in/out).
 *
 * Geometry: the effective-earth model (ITU-R P.834 §4, P.452/P.530 path profiles). Refraction bends the
 * ray with a constant curvature; replacing the earth radius a by a_e = k·a makes the ray straight, with
 * distances along the ground kept. On that sphere everything here is exact plane geometry: the two
 * antennas sit at radii a_e + h₁ and a_e + h₂, an angle θ = d/a_e apart, and the ray is the straight
 * line between them. In polar form (angle φ from antenna 1) that line is
 *     1/r(φ) = [sin(θ−φ)/r₁ + sin φ/r₂] / sin θ,
 * which gives the ray height above the ground. Its small-angle limit is the familiar parabolic profile
 * (linear ray minus the earth bulge x(d−x)/(2a_e)), used by P.530 and P.452 for path profiles.
 *
 * Radio horizon: the tangent from a height h to the sphere touches it at a ground distance
 * a_e·arctan(√(h(2a_e+h))/a_e), the tangent itself being √(h(2a_e+h)) long (ITU-R P.526-16 §1 uses the
 * same sphere; the ≈ 4.12√h km rule for k = 4/3 is its small-height limit). Two antennas see each other
 * exactly when the path (ground distance) is no longer than the sum of their horizon ground distances.
 *
 * Fresnel zones: rₙ = √(n λ d₁ d₂ / d) (ITU-R P.526-16 eq. 2). Knife edge: v = h√((2/λ)(1/d₁+1/d₂))
 * = −√2·c/r₁ (P.526-16 eq. 26), loss J(v) from the Fresnel integrals (P.526-16 eq. 30; Fresnel–Kirchhoff
 * theory, e.g. Rappaport §4.9), and the closed-form approximation of P.526-16 eq. 31.
 * Fresnel integrals: power series for |x| ≤ 1.5 (Abramowitz & Stegun 7.3.11, 7.3.13) and the continued
 * fraction of the complementary error function beyond (A&S 7.1.14; Numerical Recipes §6.9 frenel).
 */

/** Mean earth radius used by ITU-R for the effective-earth model (P.834, P.452). */
export const EARTH_RADIUS = 6371e3;
export const C0 = 299_792_458;
/** P.526 / P.530 percentage of the first Fresnel zone usually kept clear */
export const CLEAR_FRACTION = 0.6;

export const effRadius = (k: number) => k * EARTH_RADIUS;

/** Ground (great-circle) distance from a point at height h to its radio horizon on a sphere of radius ae. */
export function horizonArc(h: number, ae: number): number {
  return ae * Math.atan2(Math.sqrt(h * (2 * ae + h)), ae);
}

/** Straight (slant) length of the tangent from height h to the sphere. */
export function horizonSlant(h: number, ae: number): number {
  return Math.sqrt(h * (2 * ae + h));
}

/**
 * Radio horizon of an antenna at height h for an earth-radius factor k (ground distance, m).
 * Shared helper for other pages (the link budget's horizon warning).
 */
export function radioHorizon(h: number, k = 4 / 3): number {
  return horizonArc(h, effRadius(k));
}

/** Height whose horizon lies a ground distance D away (inverse of horizonArc); Infinity when D ≥ π a_e / 2. */
export function heightForArc(D: number, ae: number): number {
  const t = D / ae;
  if (t >= Math.PI / 2) return Infinity;
  const s = Math.sin(t / 2);
  return (2 * ae * s * s) / Math.cos(t);
}

/** Line-of-sight distance (ground) between two antennas: sum of the two horizon distances. */
export function losArc(h1: number, h2: number, ae: number): number {
  return horizonArc(h1, ae) + horizonArc(h2, ae);
}

/** The path geometry on the effective earth (angles in radians). */
export interface Path {
  ae: number;
  d: number;
  h1: number;
  h2: number;
  /** central angle d/a_e */
  th: number;
}

export const path = (d: number, h1: number, h2: number, ae: number): Path => ({ ae, d, h1, h2, th: d / ae });

/** 4 sin((θ−φ)/2) sin(φ/2) sin(θ/2): sin(θ−φ) + sin φ − sin θ, written without cancellation. */
function bulgeTerm(th: number, ph: number): number {
  return 4 * Math.sin((th - ph) / 2) * Math.sin(ph / 2) * Math.sin(th / 2);
}

/**
 * Earth bulge at ground distance x: height of the earth surface above the straight chord joining the two
 * antenna feet (measured along the local vertical). ≈ x(d−x)/(2a_e).
 */
export function bulge(p: Path, x: number): number {
  const ph = x / p.ae;
  const den = Math.sin(p.th - ph) + Math.sin(ph);
  return den > 0 ? (p.ae * bulgeTerm(p.th, ph)) / den : 0;
}

/** Height of the direct ray above the (smooth) ground at ground distance x from antenna 1. */
export function rayHeight(p: Path, x: number): number {
  const ph = x / p.ae;
  const a = Math.sin(p.th - ph);
  const b = Math.sin(ph);
  const r1 = p.ae + p.h1;
  const r2 = p.ae + p.h2;
  return (-bulgeTerm(p.th, ph) + (a * p.h1) / r1 + (b * p.h2) / r2) / (a / r1 + b / r2);
}

/**
 * Antenna-1 height that puts the ray at height H above the ground at x (exact inverse of rayHeight).
 * NaN when no height works (the denominator is not positive: even an infinitely high antenna 1 cannot
 * lift the ray that far at that point).
 */
export function h1ForRay(p: Path, x: number, H: number): number {
  const ph = x / p.ae;
  const a = Math.sin(p.th - ph);
  const b = Math.sin(ph);
  const B = bulgeTerm(p.th, ph);
  const q = (b * (p.h2 - H)) / (p.ae + p.h2);
  const den = a - B + q;
  if (!(den > 0)) return NaN;
  return (a * H + p.ae * B - p.ae * q) / den;
}

/** Antenna-2 height that puts the ray at height H above the ground at x (mirror of h1ForRay). */
export function h2ForRay(p: Path, x: number, H: number): number {
  return h1ForRay({ ...p, h1: p.h2, h2: p.h1 }, p.d - x, H);
}

/** Elevation angles (rad) of the ray above the local horizontal at antenna 1 and antenna 2. */
export function elevations(p: Path): [number, number] {
  const s = Math.sin(p.th / 2);
  const c2 = 2 * p.ae * s * s;
  const ct = Math.cos(p.th);
  const st = Math.sin(p.th);
  const e1 = Math.atan2(p.h2 * ct - p.h1 - c2, (p.ae + p.h2) * st);
  const e2 = Math.atan2(p.h1 * ct - p.h2 - c2, (p.ae + p.h1) * st);
  return [e1, e2];
}

/** Radius of Fresnel zone n at distances d1, d2 from the two ends (P.526 eq. 2). */
export function fresnelRadius(n: number, lambda: number, d1: number, d2: number): number {
  return Math.sqrt(Math.max(0, (n * lambda * d1 * d2) / (d1 + d2))); // ends of a sampled profile may round a hair past 0
}

/** Knife-edge diffraction parameter from the clearance (metres) and the first-zone radius: v = −√2·c/r₁. */
export const vFromClearance = (clr: number, r1: number) => (-Math.SQRT2 * clr) / r1;

// ── Fresnel integrals ──────────────────────────────────────────────────────────────────────────────

/** Power series C(x), S(x) for small |x| (A&S 7.3.11, 7.3.13). */
function fresnelSeries(x: number): { c: number; s: number } {
  const t = (Math.PI / 2) * x * x;
  let c = 0;
  let s = 0;
  let term = x; // x·t^k / k!
  for (let k = 0; k < 80; k++) {
    const add = term / (2 * k + 1);
    if (k % 4 === 0) c += add;
    else if (k % 4 === 1) s += add;
    else if (k % 4 === 2) c -= add;
    else s -= add;
    term *= t / (k + 1);
    if (Math.abs(term) < 1e-18 * (Math.abs(c) + Math.abs(s) + 1e-300) && k > 4) break;
  }
  return { c, s };
}

/**
 * For x > 1.5: the complex tail T = ∫ₓ^∞ e^{iπt²/2} dt = (½ − C(x)) + i(½ − S(x)), from the continued
 * fraction of erfc (Lentz's method). Returned as its magnitude² and its components.
 */
function fresnelTail(x: number): { re: number; im: number } {
  // erfc(z)·e^{z²} for z = (1−i)·x·√π/2 by the Laplace continued fraction; then T = (1+i)/2·e^{iπx²/2}·h
  const pix2 = Math.PI * x * x;
  let bR = 1;
  let bI = -pix2;
  const FP = 1e-300;
  let cR = 1 / FP;
  let cI = 0;
  // d = h = 1/b
  let den = bR * bR + bI * bI;
  let dR = bR / den;
  let dI = -bI / den;
  let hR = dR;
  let hI = dI;
  let n = -1;
  for (let k = 2; k < 400; k++) {
    n += 2;
    const a = -n * (n + 1);
    bR += 4;
    // d = 1/(a·d + b)
    let tR = a * dR + bR;
    let tI = a * dI + bI;
    den = tR * tR + tI * tI;
    dR = tR / den;
    dI = -tI / den;
    // c = b + a/c
    den = cR * cR + cI * cI;
    tR = bR + (a * cR) / den;
    tI = bI - (a * cI) / den;
    cR = tR;
    cI = tI;
    // del = c·d ; h = h·del
    const eR = cR * dR - cI * dI;
    const eI = cR * dI + cI * dR;
    const nR = hR * eR - hI * eI;
    const nI = hR * eI + hI * eR;
    hR = nR;
    hI = nI;
    if (Math.abs(eR - 1) + Math.abs(eI) < 1e-15) break;
  }
  // h' = (x − i x)·h
  const gR = x * hR + x * hI;
  const gI = x * hI - x * hR;
  // (½ − C) + i(½ − S) = (1+i)/2 · e^{iπx²/2} · h'
  const ph = pix2 / 2;
  const co = Math.cos(ph);
  const si = Math.sin(ph);
  const pR = co * gR - si * gI;
  const pI = co * gI + si * gR;
  return { re: (pR - pI) / 2, im: (pR + pI) / 2 };
}

/** Fresnel integrals C(x) = ∫₀ˣ cos(πt²/2) dt and S(x) = ∫₀ˣ sin(πt²/2) dt. */
export function fresnelCS(x: number): { c: number; s: number } {
  const ax = Math.abs(x);
  let r: { c: number; s: number };
  if (ax <= 1.5) r = fresnelSeries(ax);
  else {
    const t = fresnelTail(ax);
    r = { c: 0.5 - t.re, s: 0.5 - t.im };
  }
  return x < 0 ? { c: -r.c, s: -r.s } : r;
}

/**
 * Exact single knife-edge loss J(v) in dB (P.526-16 eq. 30):
 *   J(v) = −20 log₁₀( √[(1 − C − S)² + (C − S)²] / 2 ),
 * computed as −20 log₁₀ |T(v)|/√2 with T(v) = (½ − C(v)) + i(½ − S(v)), which needs no phase for large v.
 */
export function knifeEdgeLoss(v: number): number {
  let re: number;
  let im: number;
  if (v > 1.5) {
    const t = fresnelTail(v);
    re = t.re;
    im = t.im;
  } else {
    const { c, s } = fresnelCS(v);
    re = 0.5 - c;
    im = 0.5 - s;
  }
  return -10 * Math.log10((re * re + im * im) / 2);
}

/** P.526-16 eq. 31 approximation: 6.9 + 20 log(√((v−0.1)²+1) + v − 0.1) dB for v > −0.78, else 0. */
export function knifeEdgeApprox(v: number): number {
  if (v <= -0.78) return 0;
  return 6.9 + 20 * Math.log10(Math.sqrt((v - 0.1) ** 2 + 1) + v - 0.1);
}
