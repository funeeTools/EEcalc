/**
 * Shielding effectiveness of a solid metal sheet, plus aperture leakage — equations (pure, SI in / SI out).
 *
 * Solid sheet (Schelkunoff's transmission-line model). A wave with wave impedance Z_w meets an infinite flat sheet
 * of thickness t, conductivity σ and permeability μ. Inside the metal the propagation constant is γ = (1 + j)/δ and
 * the intrinsic impedance η_m = γ/σ = √(jωμ/σ) (|η_m| = √(ωμ/σ), Ott's |Z_s|). With K = Z_w/η_m:
 *     SE = A + R + B,
 *     A = 20 log₁₀|e^{γt}| = 8.686 t/δ                          (absorption)
 *     R = 20 log₁₀|(1 + K)² / (4K)|                             (reflection at both faces)
 *     B = 20 log₁₀|1 − ((K − 1)/(K + 1))² e^{−2γt}|              (multiple-reflection correction, ≤ 0 for thin sheets)
 * S. A. Schelkunoff, Electromagnetic Waves (Van Nostrand, 1943), ch. 8 (transmission-line view of plane sheets);
 * C. R. Paul, Introduction to Electromagnetic Compatibility, 2nd ed. (Wiley, 2006), §11.2–11.3 (exact far-field form and
 * its near-field extension); H. W. Ott, Electromagnetic Compatibility Engineering (Wiley, 2009), ch. 6.
 * The product A·R·B equals the closed form SE = |cosh γt + ½(K + 1/K) sinh γt|, which is what is evaluated here
 * (scaled by e^{−γt} so thick sheets do not overflow); B is then SE − A − R.
 *
 * Wave impedance. Plane wave: Z_w = η₀ = μ₀c. Near field: the broadside wave impedance at distance r from a small
 * electric dipole (high impedance) or a small loop (low impedance), taken exactly from the Hertzian-dipole fields
 * (C. A. Balanis, Antenna Theory, 3rd ed., §4.2 and §5.2):
 *     electric: Z_w = η₀ (1 + 1/(jkr) − 1/(kr)²) / (1 + 1/(jkr)),   magnetic: its reciprocal times η₀².
 * For kr ≪ 1 these reduce to Ott's and Paul's |Z_E| = 1/(2πfε₀r) and |Z_H| = 2πfμ₀r, and for kr ≫ 1 to η₀
 * (Ott ch. 6). Using the complex Z_w in Schelkunoff's formula is the usual near-field extension; it is an
 * approximation (the near field is not a plane wave), discussed in the theory section.
 *
 * Apertures (Ott ch. 6, apertures and waveguide below cutoff): a slot or hole whose longest dimension is L leaks like a slot antenna,
 * SE ≈ 20 log₁₀(λ/2L) for L ≤ λ/2 (0 dB at and above λ/2, where the slot resonates); n equal apertures close
 * together (within λ/2) reduce it by 20 log₁₀√n. A deep aperture is a waveguide below cutoff, adding
 * A_wg = 8.686·α·depth with α = (2π/λ_c)√(1 − (f/f_c)²): λ_c = 2L for a rectangular hole (TE₁₀, L the longer side)
 * and λ_c = πD/1.8412 for a round hole (TE₁₁, D the diameter); at f ≪ f_c this is Ott's 27.3·depth/L and 32·depth/D.
 * Sheet and aperture leakage are added as field amplitudes in phase (worst case):
 *     SE_total = −20 log₁₀(10^(−SE_sheet/20) + 10^(−SE_ap/20)).
 */

import { skinDepth } from '@/calculators/skin-depth/model';
import { C_LIGHT, EPS0, MU0 } from '@/physics/constants';

export const ETA0 = MU0 * C_LIGHT;
/** 20·log₁₀(e): dB per neper */
export const DB_PER_NP = 20 / Math.LN10;
/** First zero of J₁′ (TE₁₁ cutoff of a round waveguide) */
export const P11 = 1.8411837813406593;

export interface Cx {
  re: number;
  im: number;
}
export const cx = (re: number, im = 0): Cx => ({ re, im });
export const cadd = (a: Cx, b: Cx): Cx => ({ re: a.re + b.re, im: a.im + b.im });
export const csub = (a: Cx, b: Cx): Cx => ({ re: a.re - b.re, im: a.im - b.im });
export const cmul = (a: Cx, b: Cx): Cx => ({ re: a.re * b.re - a.im * b.im, im: a.re * b.im + a.im * b.re });
export const cscale = (a: Cx, k: number): Cx => ({ re: a.re * k, im: a.im * k });
export const cabs = (a: Cx) => Math.hypot(a.re, a.im);
export function cdiv(a: Cx, b: Cx): Cx {
  // Smith's algorithm (no overflow for large |b|)
  if (Math.abs(b.re) >= Math.abs(b.im)) {
    const r = b.im / b.re;
    const d = b.re + b.im * r;
    return { re: (a.re + a.im * r) / d, im: (a.im - a.re * r) / d };
  }
  const r = b.re / b.im;
  const d = b.re * r + b.im;
  return { re: (a.re * r + a.im) / d, im: (a.im * r - a.re) / d };
}
export const cexp = (a: Cx): Cx => {
  const m = Math.exp(a.re);
  return { re: m * Math.cos(a.im), im: m * Math.sin(a.im) };
};

export type SourceKind = 'plane' | 'electric' | 'magnetic';

/** Wave impedance of the incident field (Ω, complex) at distance r (m) and frequency f (Hz). */
export function waveImpedance(kind: SourceKind, f: number, r: number): Cx {
  if (kind === 'plane') return cx(ETA0);
  const x = ((2 * Math.PI * f) / C_LIGHT) * r; // kr
  const a = cx(1, -1 / x); // 1 + 1/(jx)
  const b = cx(1 - 1 / (x * x), -1 / x); // 1 + 1/(jx) − 1/x²
  return cscale(kind === 'electric' ? cdiv(b, a) : cdiv(a, b), ETA0);
}

export interface SheetSE {
  delta: number;
  /** intrinsic impedance of the metal, η_m = (1 + j)/(σδ) */
  etaM: Cx;
  zw: Cx;
  /** absorption, reflection, multiple-reflection correction and total, dB */
  a: number;
  r: number;
  b: number;
  total: number;
}

/** Schelkunoff SE of an infinite flat sheet for an incident wave impedance zw. */
export function sheetSE(f: number, t: number, sigma: number, mur: number, zw: Cx): SheetSE {
  const delta = skinDepth(f, sigma, mur);
  const etaM = cx(1 / (sigma * delta), 1 / (sigma * delta));
  const k = cdiv(zw, etaM);
  const x = t / delta;
  const a = DB_PER_NP * x;
  const r = 20 * Math.log10(cabs(cdiv(cmul(cadd(k, cx(1)), cadd(k, cx(1))), cscale(k, 4))));
  // e^{−γt}·[cosh γt + ½(K + 1/K) sinh γt] = ½(1 + E) + ¼(K + 1/K)(1 − E),  E = e^{−2γt}
  const e = cexp(cx(-2 * x, -2 * x));
  const s = cadd(cx(0.5 * (1 + e.re), 0.5 * e.im), cmul(cscale(cadd(k, cdiv(cx(1), k)), 0.25), cx(1 - e.re, -e.im)));
  const total = a + 20 * Math.log10(cabs(s));
  return { delta, etaM, zw, a, r, b: total - a - r, total };
}

/** Ott's closed-form reflection loss (dB), σ_r relative to copper (5.8·10⁷ S/m), r in metres. */
export function ottReflection(kind: SourceKind, f: number, r: number, sigma: number, mur: number): number {
  const sr = sigma / 5.8e7;
  if (kind === 'plane') return 168 + 10 * Math.log10(sr / (mur * f));
  if (kind === 'electric') return 322 + 10 * Math.log10(sr / (mur * f ** 3 * r * r));
  return 14.6 + 10 * Math.log10((f * r * r * sr) / mur);
}

/** Single-slot term 20·log₁₀(λ/2L), 0 dB at and above L = λ/2. */
export function slotTerm(f: number, len: number): number {
  const lambda = C_LIGHT / f;
  return len >= lambda / 2 ? 0 : 20 * Math.log10(lambda / (2 * len));
}

export type HoleShape = 'rect' | 'round';

/** Cutoff frequency of the aperture seen as a waveguide (TE₁₀ of a slot of long side L, TE₁₁ of a hole of diameter L). */
export const cutoff = (shape: HoleShape, len: number) => (shape === 'rect' ? C_LIGHT / (2 * len) : (P11 * C_LIGHT) / (Math.PI * len));

/** Waveguide-below-cutoff attenuation (dB) of an aperture of depth `depth`; 0 at and above cutoff. */
export function wbcAtten(f: number, shape: HoleShape, len: number, depth: number): number {
  const fc = cutoff(shape, len);
  if (f >= fc || !(depth > 0)) return 0;
  const alpha = ((2 * Math.PI * fc) / C_LIGHT) * Math.sqrt(1 - (f / fc) ** 2);
  return DB_PER_NP * alpha * depth;
}

export interface ApertureSE {
  slot: number;
  multi: number;
  wg: number;
  fc: number;
  /** SE of the aperture leakage path, ≥ 0 dB */
  total: number;
  /** true when the raw sum was negative and was clamped to 0 dB */
  clamped: boolean;
}

export function apertureSE(f: number, len: number, n: number, deep: boolean, shape: HoleShape, depth: number): ApertureSE {
  const slot = slotTerm(f, len);
  const multi = n > 1 ? 10 * Math.log10(n) : 0;
  const wg = deep ? wbcAtten(f, shape, len, depth) : 0;
  const raw = slot - multi + wg;
  return { slot, multi, wg, fc: cutoff(shape, len), total: Math.max(raw, 0), clamped: raw < 0 };
}

/** Two leakage paths added as in-phase field amplitudes (worst case), in dB of shielding. */
export function combineSE(a: number, b: number): number {
  if (!Number.isFinite(a)) return b;
  if (!Number.isFinite(b)) return a;
  const lo = Math.min(a, b);
  return lo - 20 * Math.log10(1 + 10 ** (-Math.abs(a - b) / 20));
}

/** Good-conductor check: σ/(ωε₀) */
export const conductorRatio = (f: number, sigma: number) => sigma / (2 * Math.PI * f * EPS0);
