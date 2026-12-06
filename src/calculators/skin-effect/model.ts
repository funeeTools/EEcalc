/**
 * Skin depth and AC resistance — pure model (no DOM), SI in/out.
 *
 * This file is the one implementation of the conductor physics shared by `rf/skin-effect` and
 * `pcb/trace-width-resistance` (coordinator 2026-11-24: one skin-depth and AC-area model).
 *
 * Material: resistivity linear in temperature,
 *   ρ(T) = ρ₂₀ · [1 + α₂₀ · (T − 20 °C)]
 * Annealed copper ρ₂₀ = 1/58 Ω·mm²/m = 1.7241e-8 Ω·m, α₂₀ = 0.00393 /°C (IEC 60028, International
 * Annealed Copper Standard). Within about 2 % of Matula’s recommended copper data (J. Phys. Chem. Ref.
 * Data 8, 1979) from −50 to +300 °C.
 *
 * Skin depth of a good conductor (Ramo, Whinnery & Van Duzer, Fields and Waves, 3rd ed., §3.16–3.17):
 *   δ = √(ρ / (π f μ₀ μᵣ)),  surface resistance R_s = ρ / δ.
 *
 * Uniform-layer AC model of a rectangular trace (Johnson & Graham, High-Speed Digital Design §4.5;
 * Bogatin, Signal and Power Integrity — Simplified, ch. 9): the current is taken as uniform in one skin
 * depth under each surface that carries it —
 *   plane on one side:  A_ac = W · min(δ, T)          (the face toward the plane)
 *   planes both sides:  A_ac = W · min(2δ, T)         (both broad faces)
 *   no nearby plane:    A_ac = W·T − (W − 2δ)⁺(T − 2δ)⁺  (a δ-thick ring round the perimeter)
 * Continuous, and equal to the DC area below the onset. Edge crowding and proximity are ignored.
 *
 * Roughness (Hammerstad & Jensen, IEEE MTT-S Digest 1980, pp. 407–409):
 *   K = 1 + (2/π) · atan(1.4 · (Δ_rms / δ)²), which saturates at 2.
 */

export const MU0 = 4e-7 * Math.PI;
export const EPS0 = 8.8541878128e-12;
/** Annealed copper at 20 °C (IEC 60028): 1/58 Ω·mm²/m */
export const RHO20_CU = 1 / 58e6;
export const ALPHA20_CU = 0.00393;

/** Where the return current flows relative to a PCB trace: plane on one side, planes on both sides, none. */
export type ReturnPath = 'one' | 'both' | 'none';

/** Resistivity at temperature T (°C) from the linear law; ≤ 0 means the law has left its range. */
export function rhoAt(rho20: number, alpha20: number, tC: number): number {
  return rho20 * (1 + alpha20 * (tC - 20));
}

/** Temperature (°C) at which the linear law reaches zero resistivity (−∞ for α = 0). */
export function rhoZeroTemp(alpha20: number): number {
  return alpha20 > 0 ? 20 - 1 / alpha20 : -Infinity;
}

/** Skin depth δ = √(ρ/(π f μ₀ μᵣ)); +∞ at DC. */
export function skinDepth(rho: number, f: number, mur = 1): number {
  return f > 0 ? Math.sqrt(rho / (Math.PI * f * MU0 * mur)) : Infinity;
}

/** Frequency at which the skin depth equals `delta`. */
export function freqForDepth(rho: number, delta: number, mur = 1): number {
  return rho / (Math.PI * MU0 * mur * delta * delta);
}

/** Current-carrying area of a W × T trace in the uniform-layer model. */
export function layerArea(w: number, t: number, delta: number, ret: ReturnPath): number {
  if (!(delta < Infinity)) return w * t;
  if (ret === 'one') return w * Math.min(delta, t);
  if (ret === 'both') return w * Math.min(2 * delta, t);
  return w * t - Math.max(w - 2 * delta, 0) * Math.max(t - 2 * delta, 0);
}

/** Skin depth at which the uniform-layer model starts to differ from DC (the onset). */
export function onsetDepth(w: number, t: number, ret: ReturnPath): number {
  if (ret === 'one') return t;
  if (ret === 'both') return t / 2;
  return Math.min(w, t) / 2;
}

/** Hammerstad–Jensen roughness factor (1 … 2). */
export function hjFactor(roughRms: number, delta: number): number {
  if (!(roughRms > 0) || !(delta < Infinity)) return 1;
  return 1 + (2 / Math.PI) * Math.atan(1.4 * (roughRms / delta) ** 2);
}

// ─────────────────────────────────────────────────────────────────────────────────────────────────
// Round wire: exact internal impedance of an isolated straight solid wire (Schelkunoff 1934; Ramo,
// Whinnery & Van Duzer §5.12):
//   Z_i / R_dc = (z/2) · J₀(z) / J₁(z),   z = (1 − j) · a/δ   (e^{jωt}),   R_dc = ρ/(πa²)
// Re → R_ac/R_dc, Im → ωL_int/R_dc. Power series for a/δ ≤ 30; above it the Hankel asymptotic expansion
// (Abramowitz & Stegun 9.2.5–9.2.10), where e^{−2a/δ} < 1e-26 lets J₀/J₁ = i·(P₀ + iQ₀)/(P₁ + iQ₁).

interface Cx {
  re: number;
  im: number;
}
const cx = (re: number, im = 0): Cx => ({ re, im });
const cmul = (a: Cx, b: Cx): Cx => cx(a.re * b.re - a.im * b.im, a.re * b.im + a.im * b.re);
const cdiv = (a: Cx, b: Cx): Cx => {
  const d = b.re * b.re + b.im * b.im;
  return cx((a.re * b.re + a.im * b.im) / d, (a.im * b.re - a.re * b.im) / d);
};
const cadd = (a: Cx, b: Cx): Cx => cx(a.re + b.re, a.im + b.im);

/** J₀(z) and J₁(z) by their power series (fine for |z| ≲ 45 at double precision for this argument). */
function besselSeries(z: Cx): { j0: Cx; j1: Cx } {
  const h = cmul(z, cx(0.5));
  const h2 = cmul(h, h);
  let t0 = cx(1);
  let t1 = h;
  let j0 = t0;
  let j1 = t1;
  for (let m = 1; m < 400; m++) {
    t0 = cmul(t0, cmul(h2, cx(-1 / (m * m))));
    t1 = cmul(t1, cmul(h2, cx(-1 / (m * (m + 1)))));
    j0 = cadd(j0, t0);
    j1 = cadd(j1, t1);
    if (Math.hypot(t0.re, t0.im) < 1e-18 * Math.hypot(j0.re, j0.im) && Math.hypot(t1.re, t1.im) < 1e-18 * Math.hypot(j1.re, j1.im)) break;
  }
  return { j0, j1 };
}

/** Hankel P_ν(z), Q_ν(z) (A&S 9.2.9–9.2.10), μ = 4ν². */
function hankelPQ(nu: number, z: Cx): { p: Cx; q: Cx } {
  const mu = 4 * nu * nu;
  const inv8z = cdiv(cx(1), cmul(z, cx(8)));
  let p = cx(1);
  let q = cx(0);
  let term = cx(1); // (μ−1)(μ−9)…/(k!(8z)^k)
  for (let k = 1; k < 40; k++) {
    term = cmul(term, cmul(inv8z, cx((mu - (2 * k - 1) ** 2) / k)));
    const mag = Math.hypot(term.re, term.im);
    if (k % 2 === 1) q = (k - 1) % 4 === 0 ? cadd(q, term) : cadd(q, cmul(term, cx(-1)));
    else p = k % 4 === 2 ? cadd(p, cmul(term, cx(-1))) : cadd(p, term);
    if (mag < 1e-17) break;
  }
  return { p, q };
}

/** Z_i/R_dc of a round wire as a function of x = a/δ (exact). */
export function wireZRatio(x: number): { re: number; im: number } {
  if (!(x > 0)) return { re: 1, im: 0 };
  // thin wire: (z/2)J₀/J₁ = 1 − w/8 − w²/192 − w³/3072 − …, w = z² = −2j·x². Below x = 0.02 the complex series
  // loses the imaginary part (≈ x²/4) to rounding against 1, so use these terms (next one is O(x⁸)).
  if (x < 0.02) return { re: 1 + x ** 4 / 48, im: x ** 2 / 4 - x ** 6 / 384 };
  const z = cx(x, -x);
  let ratio: Cx; // J₀/J₁
  if (x <= 30) {
    const { j0, j1 } = besselSeries(z);
    ratio = cdiv(j0, j1);
  } else {
    const a = hankelPQ(0, z);
    const b = hankelPQ(1, z);
    ratio = cmul(cx(0, 1), cdiv(cadd(a.p, cmul(cx(0, 1), a.q)), cadd(b.p, cmul(cx(0, 1), b.q))));
  }
  const r = cmul(cmul(z, cx(0.5)), ratio);
  return { re: r.re, im: r.im };
}

/** Annulus estimate: the current uniform in one δ under the surface. */
export function wireRatioAnnulus(x: number): number {
  return x > 1 ? (x * x) / (2 * x - 1) : 1;
}

/** Large-wire series a/2δ + 1/4 + 3δ/32a (asymptotic in δ/a; used for a ≥ 2δ). */
export function wireRatioSeries(x: number): number {
  return x / 2 + 0.25 + 3 / (32 * x);
}

// ─────────────────────────────────────────────────────────────────────────────────────────────────
// Trace: exact 1-D single-layer solution (Dowell, Proc. IEE 113, 1966): a slab carrying current on one
// face (field on one side only) has
//   R_ac/R_dc = Δ · (sinh 2Δ + sin 2Δ) / (cosh 2Δ − cos 2Δ),  Δ = T/δ;
// with current on both faces (symmetric field) each half behaves like that slab, Δ = T/(2δ).

export function dowell(delta: number): number {
  if (!(delta > 0)) return 1;
  if (delta < 0.05) return 1 + (4 * delta ** 4) / 45; // series, avoids 0/0
  if (delta > 20) return delta; // sinh, cosh → e^{2Δ}/2; the trig terms are negligible
  const a = 2 * delta;
  return (delta * (Math.sinh(a) + Math.sin(a))) / (Math.cosh(a) - Math.cos(a));
}

/** Dowell Δ for a trace of thickness t: one face toward a plane, or current on both faces. */
export function dowellDelta(t: number, delta: number, ret: ReturnPath): number {
  return ret === 'one' ? t / delta : t / (2 * delta);
}

/** Uniform-layer R_ac/R_dc of a trace (= DC area / AC area). */
export function layerRatio(w: number, t: number, delta: number, ret: ReturnPath): number {
  return (w * t) / layerArea(w, t, delta, ret);
}

/** Share of |J| (current) or |J|² (loss) within depth x of the surface of a thick conductor. */
export function shareWithin(x: number, delta: number, of: 'current' | 'loss'): number {
  return of === 'current' ? -Math.expm1(-x / delta) : -Math.expm1((-2 * x) / delta);
}

/** Depth that holds share p (0 < p < 1). */
export function depthForShare(p: number, delta: number, of: 'current' | 'loss'): number {
  return (of === 'current' ? 1 : 0.5) * delta * -Math.log1p(-p);
}

/** |J(z)|/|J(surface)| in a slab of thickness t: thick-conductor exponential and the exact 1-D profile. */
export function jProfile(z: number, t: number, delta: number, ret: ReturnPath): { thick: number; slab: number } {
  const thick = Math.exp(-z / delta);
  // cosh(k·s) with k = (1+j)/δ: |cosh(u + ju)| = √(sinh²u + cos²u)
  const ch = (s: number) => Math.sqrt(Math.sinh(s / delta) ** 2 + Math.cos(s / delta) ** 2);
  const slab = ret === 'one' ? ch(t - z) / ch(t) : ch(z - t / 2) / ch(t / 2);
  return { thick, slab: Number.isFinite(slab) ? slab : thick };
}
