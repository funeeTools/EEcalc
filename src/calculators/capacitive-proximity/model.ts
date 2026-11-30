/**
 * Capacitive proximity sensor — equations (pure, SI in/out).
 *
 * Layers in series between the electrode and a grounded target (cover, gap medium, target layer):
 * air-equivalent distance d_eq = Σ tᵢ/εᵢ, ideal plate C = ε₀A/d_eq.
 *
 * Guarded electrode (coplanar guard ring at the electrode potential, gap g ≪ d): the field over the
 * electrode is uniform and the effective electrode reaches the middle of the gap — radius r + g/2
 * (the classic guard-ring rule going back to Maxwell; L. K. Baxter, Capacitive Sensors, IEEE Press 1997,
 * ch. 2 — cited from memory). A 2-D finite-difference check (builder, NOTES) puts the error of the
 * half-gap rule on the edge extension at < 1 % for g/d = 0.1 and < 4 % for g/d = 0.3.
 *
 * Unguarded thin disc of radius R over a grounded plane at distance d: by images, twice the capacitance
 * of two coaxial discs at separation 2d. The two-disc capacitance C = 4πε₀R·C̃(κ), κ = separation/R, uses
 * the asymptotic series of B. Reichert and Z. Ristivojevic, “Analytical results for the capacitance of a
 * circular plate capacitor”, Phys. Rev. Research 2, 013289 (2020): eq. (36) for κ < 2.6 (Kirchhoff 1877
 * plus four further terms) and eq. (41) for κ ≥ 2.6. Checked against a numerical solution of Love’s
 * integral equation: value error < 0.03 % at all κ; slope error < 0.1 % except near the switch-over
 * (κ ≈ 2–3, d ≈ R), where it reaches 1.1 %.
 */

export const EPS0 = 8.8541878128e-12;
const Z3 = 1.2020569031595942;
const Z5 = 1.0369277551433699;

/** Normalised two-disc capacitance C/(4πε₀R) at separation κ = s/R (Reichert & Ristivojevic 2020). */
export function cTilde(k: number): number {
  const p = Math.PI;
  if (k < 2.6) {
    const L = Math.log((16 * p) / k);
    return (
      1 / (4 * k) +
      (L - 1) / (4 * p) +
      (k * (L * L - 2)) / (16 * p * p) +
      (k * k * (2 * L * L - 1 - 3 * Z3)) / (64 * p ** 3) -
      (k ** 3 * (2 * L ** 3 - 6 * L * L - 3 * L * (1 + 3 * Z3) + 24 * Z3)) / (384 * p ** 4) +
      (k ** 4 * (16 * L ** 4 - 96 * L ** 3 - 48 * L * L * (3 * Z3 - 1) + 48 * L * (1 + 19 * Z3) + 6 - 720 * Z3 - 405 * Z5)) / (12288 * p ** 5)
    );
  }
  const u = 1 / k;
  return (
    1 / p +
    (2 * u) / p ** 2 +
    (4 * u ** 2) / p ** 3 -
    (4 * (p ** 2 - 6) * u ** 3) / (3 * p ** 4) -
    (16 * (p ** 2 - 3) * u ** 4) / (3 * p ** 5) +
    (16 * (2 * p ** 4 - 15 * p ** 2 + 30) * u ** 5) / (15 * p ** 6) +
    (32 * (p ** 4 - 4 * p ** 2 + 6) * u ** 6) / (3 * p ** 7) -
    (32 * (45 * p ** 6 - 371 * p ** 4 + 1050 * p ** 2 - 1260) * u ** 7) / (315 * p ** 8) -
    (64 * (128 * p ** 6 - 567 * p ** 4 + 1260 * p ** 2 - 1260) * u ** 8) / (315 * p ** 9)
  );
}

/** Kirchhoff’s two-term formula for two discs (for comparison only). */
export const cTildeKirchhoff = (k: number) => 1 / (4 * k) + (Math.log((16 * Math.PI) / k) - 1) / (4 * Math.PI);

/** Thin disc of radius r at distance d above an infinite grounded plane, in vacuum. */
export const cDiscOverPlane = (r: number, d: number) => 2 * 4 * Math.PI * EPS0 * r * cTilde((2 * d) / r);

export type Shape = 'disc' | 'rect';
export type Guard = 'guarded' | 'bare' | 'ideal';
export interface Geometry {
  shape: Shape;
  /** disc: diameter; rect: width */
  w: number;
  /** rect: length */
  l: number;
  guard: Guard;
  /** guard gap */
  g: number;
}
export interface Stack {
  /** cover layer thickness and εr (0 thickness = none) */
  tc: number;
  ec: number;
  /** εr of the medium in the gap */
  em: number;
  /** dielectric target layer on the grounded backing (0 = bare metal target) */
  tt: number;
  et: number;
}

/** Air-equivalent distance Σ t/ε for a gap d. */
export const dEq = (d: number, st: Stack) => st.tc / st.ec + d / st.em + st.tt / st.et;

/** Electrode area seen by the field (guarded: extended to mid-gap). */
export function areaEff(geo: Geometry): number {
  const ext = geo.guard === 'guarded' ? geo.g : 0;
  return geo.shape === 'disc' ? (Math.PI * (geo.w + ext) ** 2) / 4 : (geo.w + ext) * (geo.l + ext);
}

/** Sensor capacitance (F) at gap d. The unguarded disc keeps its fringing; a rectangle without a guard has
 *  no closed form and is computed as an ideal plate (the caller warns). */
export function capacitance(geo: Geometry, st: Stack, d: number): number {
  const de = dEq(d, st);
  if (geo.guard === 'bare' && geo.shape === 'disc') {
    // uniform medium: C = ε_m·C_vac(d); layers enter through the air-equivalent distance (approximation)
    return st.em * cDiscOverPlane(geo.w / 2, de * st.em);
  }
  return (EPS0 * areaEff(geo)) / de;
}

/** dC/dd by a centred difference (F/m, negative). */
export function dCdd(geo: Geometry, st: Stack, d: number): number {
  const h = Math.max(1e-9, d * 1e-5);
  const lo = Math.max(d - h, d * 0.5);
  return (capacitance(geo, st, d + h) - capacitance(geo, st, lo)) / (d + h - lo);
}

/** RC relaxation oscillator: f = 1/(k·R·C). */
export const fRc = (k: number, r: number, c: number) => 1 / (k * r * c);
/** LC tank (FDC2x1x-style): f = 1/(2π√(L·C)). */
export const fLc = (l: number, c: number) => 1 / (2 * Math.PI * Math.sqrt(l * c));
