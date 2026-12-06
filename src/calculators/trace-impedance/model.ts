/**
 * Trace impedance — quasi-static models of one PCB trace (pure, SI in / SI out).
 *
 * Bare microstrip
 *  - E. Hammerstad, Ø. Jensen, “Accurate Models for Microstrip Computer-Aided Design”, IEEE MTT-S Int.
 *    Microwave Symp. Digest, 1980, pp. 407–409: Z₀₁(u), εe(u, εr) and the strip-thickness correction
 *    (Δu₁, Δu_r). Stated: εe within 0.2 % for εr ≤ 128 and 0.01 ≤ W/h ≤ 100; Z₀₁ within 0.03 % to W/h 1000.
 *  - M. Kirschning, R. H. Jansen, Electronics Letters 18(6), 1982, pp. 272–273: εeff(f), 0.6 % for
 *    0.1 ≤ W/h ≤ 100, 1 ≤ εr ≤ 20, h/λ₀ ≤ 0.13.
 * Microstrip under solder mask / embedded under a cover dielectric
 *  - C. Wan, A. Hoorfar, “Improved Design Equations for Multilayer Microstrip Lines”, IEEE MGWL 10(6), 2000,
 *    pp. 223–224 (extending J. Svačina, IEEE T-MTT 40(4), 1992): filling factor q₂ of the layer between the
 *    substrate top (h) and the cover top (h₂), wide (W ≥ h) and narrow branches; Δq = q₂(h₂) − q₂(h). Papers not
 *    read (paywalled); forms cross-checked against KiCad’s open-source implementation (see NOTES for the v term).
 *  - I. J. Bahl, S. S. Stuchly, IEEE T-MTT 28(2), 1980: the cover displaces air, εeff = εeff,bare + Δq(εc − 1).
 * Stripline (homogeneous dielectric, εeff = εr)
 *  - S. B. Cohn, IRE T-MTT 2, July 1954, pp. 52–57: exact zero-thickness centred strip, Z₀√εr = (η₀/4)K(k)/K(k′),
 *    k = sech(πW/2b).
 *  - H. A. Wheeler, IEEE T-MTT 26(11), 1978, pp. 866–876: thick strip (W′ = W + ΔW), used only as the ratio
 *    Z(t)/Z(0) at the same face-to-plane distance, so t = 0 is Cohn’s exact value.
 *  - S. B. Cohn, IRE T-MTT 8(6), Nov. 1960, pp. 633–637: broadside-coupled strips; the odd mode of one strip
 *    is the off-centre strip (electric wall at the midplane). Exact for wide strips; the edge interaction it
 *    leaves out is taken from the exact centred line at the near height (ratio Cohn 1954 / Cohn 1960 there).
 *    Copper thickness adds, on each side, half the thickness increment of a centred line with that spacing.
 * Grounded coplanar waveguide
 *  - G. Ghione, C. Naldi, IEEE T-MTT 35(3), 1987; R. N. Simons, Coplanar Waveguide Circuits, Components, and
 *    Systems, Wiley 2001, §2.4: k = W/(W+2G), k₃ = tanh(πW/4h)/tanh(π(W+2G)/4h). Copper thickness as the
 *    parallel-plate capacitance of the two gap walls, ε₀t/G each, in air (S. B. Cohn 1955; Gupta, Garg, Bahl,
 *    Bhartia, Microstrip Lines and Slotlines, 2nd ed., ch. 7).
 * Loss
 *  - Dielectric: D. M. Pozar, Microwave Engineering, 4th ed., eq. 3.198 (filling factor form).
 *  - Conductor: H. A. Wheeler, “Formulas for the Skin Effect”, Proc. IRE 30, 1942 — incremental-inductance
 *    rule α_c = R_s/(2Z₀η₀)·∂Z₀,air/∂n on this page’s own Z₀,air; roughness factor of Hammerstad & Bekkadal
 *    (Microstrip Handbook, 1975), K = 1 + (2/π)·atan(1.4(Δ/δ)²).
 */

import { brent } from '@/core/calc/solve';

export const C0 = 299792458;
export const MU0 = 1.25663706212e-6;
export const ETA0 = MU0 * C0;
const PI = Math.PI;

// ─── elliptic-integral ratios ─────────────────────────────────────────────────

function agm(a: number, b: number): number {
  for (let i = 0; i < 80; i++) {
    const a1 = (a + b) / 2;
    b = Math.sqrt(a * b);
    a = a1;
    if (Math.abs(a - b) <= 4 * Number.EPSILON * a) break;
  }
  return a;
}

/**
 * K(k)/K(k′) from ln k and ln k′ (either may be far below the double range of k itself).
 * K(k) = π/(2·agm(1, k′)), so the ratio is agm(1, k)/agm(1, k′); the logarithmic limits take over
 * where k or k′ is below 1e-13 (relative error < 1e-25 there).
 */
export function kkp(lnK: number, lnKp: number): number {
  if (lnKp < -30) return (2 / PI) * (Math.log(4) - lnKp); // k′ → 0: K(k) ≈ ln(4/k′), K(k′) → π/2
  if (lnK < -30) return PI / (2 * (Math.log(4) - lnK));
  return agm(1, Math.exp(lnK)) / agm(1, Math.exp(lnKp));
}

/** ln sinh x, ln cosh x, ln tanh x for x > 0 without overflow. */
const lnSinh = (x: number) => x + Math.log(-Math.expm1(-2 * x)) - Math.LN2;
const lnCosh = (x: number) => x + Math.log1p(Math.exp(-2 * x)) - Math.LN2;

// ─── bare microstrip (Hammerstad & Jensen 1980) ───────────────────────────────

/** Air impedance of a zero-thickness strip, u = W/h. */
export function hjZ01(u: number): number {
  const f = 6 + (2 * PI - 6) * Math.exp(-Math.pow(30.666 / u, 0.7528));
  return (ETA0 / (2 * PI)) * Math.log(f / u + Math.sqrt(1 + 4 / (u * u)));
}

/** Static effective permittivity of a zero-thickness strip. */
export function hjEps(u: number, er: number): number {
  const u4 = u ** 4;
  const a = 1 + Math.log((u4 + (u / 52) ** 2) / (u4 + 0.432)) / 49 + Math.log(1 + (u / 18.1) ** 3) / 18.7;
  const b = 0.564 * Math.pow((er - 0.9) / (er + 3), 0.053);
  return (er + 1) / 2 + ((er - 1) / 2) * Math.pow(1 + 10 / u, -a * b);
}

export interface MsStatic {
  z0: number;
  epsEff: number;
  /** air impedance of the same (thick) strip */
  zAir: number;
}

/** Microstrip with thickness t (t = 0: no correction). */
export function microstrip(w: number, h: number, t: number, er: number): MsStatic {
  const u = w / h;
  if (!(t > 0)) {
    const z1 = hjZ01(u);
    const e = hjEps(u, er);
    return { z0: z1 / Math.sqrt(e), epsEff: e, zAir: z1 };
  }
  const tb = t / h;
  const cth = 1 / Math.tanh(Math.sqrt(6.517 * u));
  const du1 = (tb / PI) * Math.log(1 + (4 * Math.E) / (tb * cth * cth));
  const dur = 0.5 * (1 + 1 / Math.cosh(Math.sqrt(Math.max(er - 1, 0)))) * du1;
  const u1 = u + du1;
  const ur = u + dur;
  const z1r = hjZ01(ur);
  const z11 = hjZ01(u1);
  const er_ = hjEps(ur, er);
  return { z0: z1r / Math.sqrt(er_), epsEff: er_ * (z11 / z1r) ** 2, zAir: z11 };
}

/** Kirschning–Jansen εeff(f); u = W/h, f in Hz, h in m. */
export function kjEps(f: number, u: number, h: number, er: number, eps0: number): number {
  const fn = f * h * 1e-6; // GHz·mm
  const p1 = 0.27488 + (0.6315 + 0.525 / Math.pow(1 + 0.0157 * fn, 20)) * u - 0.065683 * Math.exp(-8.7513 * u);
  const p2 = 0.33622 * (1 - Math.exp(-0.03442 * er));
  const p3 = 0.0363 * Math.exp(-4.6 * u) * (1 - Math.exp(-Math.pow(fn / 38.7, 4.97)));
  const p4 = 1 + 2.751 * (1 - Math.exp(-Math.pow(er / 15.916, 8)));
  const p = p1 * p2 * Math.pow((0.1844 + p3 * p4) * fn, 1.5763);
  return er - (er - eps0) / (1 + p);
}

// ─── cover filling factor (Wan & Hoorfar 2000 / Svačina 1992) ─────────────────

/** q₂ of the layer between the substrate top and h̄ = h₂/h (h̄ ≥ 1), wide-strip branch. */
export function q2Wide(u: number, hb: number): number {
  const we = u + (2 / PI) * Math.log(17.08 * (u / 2 + 0.92));
  // Svačina’s v_e = (2/π)·atan[2π/((π/2)w_e − 2)·(h̄ − 1)]. Some transcriptions print 2π/(πw_e − 4), half as large;
  // this form makes the wide branch meet the narrow one at W = H for thin covers (see NOTES).
  const v = (2 / PI) * Math.atan(((2 * PI) / ((PI / 2) * we - 2)) * (hb - 1));
  const q1 = 1 - Math.log(PI * we - 1) / (2 * we);
  const inner = (2 * we * Math.cos((PI * v) / 2)) / (2 * hb - 1 + v) + Math.sin((PI * v) / 2);
  return 1 - q1 - ((1 - v) / (2 * we)) * Math.log(inner);
}

/** Narrow-strip branch (W < h). */
export function q2Narrow(u: number, hb: number): number {
  const L = Math.log(8 / u);
  const q1 = 0.5 + 0.9 / (PI * L);
  const bj = (hb + 1) / (hb + u / 4 - 1);
  const arg = (Math.sqrt(bj) * (hb - 1 + u / 8)) / hb;
  return 1 - q1 - (Math.log(bj) * Math.acos(Math.min(1, Math.max(-1, arg)))) / (4 * L);
}

/** The two published branches do not meet at W = h (Δq differs by up to ~15 % for covers C/H 0.3–1); they are blended over W/h 0.91–1.1. */
export const BLEND: [number, number] = [0.91, 1.1];

/** Fraction of the field moved from air into a cover of thickness c over the strip plane (u = W/h, c in units of h). */
export function coverDeltaQ(u: number, cOverH: number): number {
  if (!(cOverH > 0)) return 0;
  const hb = 1 + cOverH;
  const wide = () => q2Wide(u, hb) - q2Wide(u, 1);
  const narrow = () => q2Narrow(u, hb) - q2Narrow(u, 1);
  let dq: number;
  if (u >= BLEND[1]) dq = wide();
  else if (u <= BLEND[0]) dq = narrow();
  else {
    const x = Math.log(u / BLEND[0]) / Math.log(BLEND[1] / BLEND[0]);
    const s = x * x * (3 - 2 * x);
    dq = (1 - s) * narrow() + s * wide();
  }
  return Math.max(0, dq);
}

export interface Covered extends MsStatic {
  bareZ0: number;
  bareEps: number;
  /** cover filling factor actually applied (capped so the air fraction never goes negative) */
  dq: number;
}

/** Microstrip with a dielectric layer of relative permittivity ec, total thickness c above the substrate top. */
export function coveredMicrostrip(w: number, h: number, t: number, er: number, c: number, ec: number): Covered {
  const bare = microstrip(w, h, t, er);
  const qBare = er > 1 ? Math.min(1, Math.max(0, (bare.epsEff - 1) / (er - 1))) : 0;
  const dq = Math.min(coverDeltaQ(w / h, c / h), 1 - qBare);
  const eps = bare.epsEff + dq * (ec - 1);
  return { z0: bare.z0 * Math.sqrt(bare.epsEff / eps), epsEff: eps, zAir: bare.zAir, bareZ0: bare.z0, bareEps: bare.epsEff, dq };
}

// ─── stripline (air impedances; Z₀ = Z_air/√εr) ───────────────────────────────

/** Cohn 1954: zero-thickness strip centred between planes b apart. */
export function zCentredThin(w: number, b: number): number {
  const x = (PI * w) / (2 * b);
  // k = sech x, k′ = tanh x
  const lnK = -lnCosh(x);
  const lnKp = lnSinh(x) - lnCosh(x);
  return (ETA0 / 4) * kkp(lnK, lnKp);
}

/** Wheeler 1978 thick centred strip (used only as a thickness ratio). */
export function zWheeler(w: number, t: number, b: number): number {
  let dw = 0;
  if (t > 0) {
    const x = t / b;
    const m = 2 / (1 + ((2 / 3) * x) / (1 - x));
    dw = (x / (PI * (1 - x))) * (1 - 0.5 * Math.log((x / (2 - x)) ** 2 + ((0.0796 * x) / (w / b + 1.1 * x)) ** m)) * (b - t);
  }
  const a = (b - t) / (w + dw);
  const p = (8 / PI) * a;
  return (ETA0 / (4 * PI)) * Math.log(1 + (4 / PI) * a * (p + Math.sqrt(p * p + 6.27)));
}

/** Centred strip, thickness t, dielectric h between each face and its plane (b = 2h + t). */
export function zCentred(w: number, t: number, h: number): number {
  const z0 = zCentredThin(w, 2 * h);
  if (!(t > 0)) return z0;
  return (z0 * zWheeler(w, t, 2 * h + t)) / zWheeler(w, 0, 2 * h);
}

/**
 * Cohn 1960, odd mode of a broadside pair = zero-thickness strip at hn from one plane and hf from the other
 * (s = 2hn, b = 2(hn + hf)). Returns the air impedance and k. Solved for a = artanh k with every quantity
 * in log form, so very wide strips (W/b in the thousands) neither overflow nor lose precision.
 */
export function cohn60(w: number, hn: number, hf: number): { zOdd: number; zEven: number; k: number } {
  const s = 2 * Math.min(hn, hf);
  return broadsidePair(w, s, s + 2 * Math.max(hn, hf));
}

/**
 * Cohn 1960 broadside pair: two zero-thickness strips of width w, gap s between them, planes b apart
 * (centred stack). zOdd is also the off-centre strip; zEven needs the magnetic wall at the pair’s midplane,
 * so call this with the real gap, not through cohn60’s near/far ordering.
 */
export function broadsidePair(w: number, s: number, b: number): { zOdd: number; zEven: number; k: number } {
  const sb = s / b;
  const target = w / b;
  const wbOf = (a: number) => {
    const k = Math.tanh(a);
    const lnSech2 = 2 * (Math.LN2 - a - Math.log1p(Math.exp(-2 * a)));
    const R = Math.sqrt(Math.max(0, (k * (k - sb)) / (1 - k * sb)));
    const lnOneMinusR = lnSech2 - Math.log(1 - k * sb) - Math.log(1 + R);
    const lnOneMinusRk = Math.log(sb) + lnSech2 - Math.log(1 - k * sb) - Math.log(k + R); // ln(1 − R/k), from k − R = k·sb·sech²a/((1 − k·sb)(k + R))
    const t1 = Math.log(1 + R) - lnOneMinusR;
    const t2 = Math.log((k + R) / k) - lnOneMinusRk;
    return (t1 - sb * t2) / PI;
  };
  const lo = Math.atanh(sb) * (1 + 1e-12) + 1e-300;
  // wide-strip asymptote: ln(2/δ) ≈ (πW/b − sb ln sb)/(1 − sb) − ln(1 − sb), a ≈ ½ ln(2/δ)
  let hi = Math.max(0.5 * ((PI * target - sb * Math.log(sb)) / (1 - sb) - Math.log(1 - sb)) + 4, lo + 4);
  while (wbOf(hi) < target) hi *= 2;
  const a = brent((x) => wbOf(x) - target, lo, hi, 1e-14 * hi);
  const k = Math.tanh(a);
  // Z_odd·√εr = (η₀π/4)(s/b)/artanh k ; Z_even·√εr = (η₀/2)K(k′)/K(k)
  const zOdd = ((ETA0 * PI) / 4) * (sb / a);
  const lnK = Math.log(k);
  const lnKp = 0.5 * (2 * (Math.LN2 - a - Math.log1p(Math.exp(-2 * a)))); // ln sech a
  const zEven = (ETA0 / 2) / kkp(lnK, lnKp);
  return { zOdd, zEven, k };
}

/** Off-centre zero-thickness strip (air): Cohn 1960 with the edge interaction from the exact centred line at the near height. */
export function zOffsetThin(w: number, h1: number, h2: number): number {
  const hn = Math.min(h1, h2);
  const hf = Math.max(h1, h2);
  const z = cohn60(w, hn, hf).zOdd;
  if (hf === hn) return zCentredThin(w, 2 * hn);
  return (z * zCentredThin(w, 2 * hn)) / cohn60(w, hn, hn).zOdd;
}

/** Off-centre strip of thickness t, h1 below and h2 above (air impedance). Symmetric in h1, h2; = zCentred at h1 = h2. */
export function zOffset(w: number, t: number, h1: number, h2: number): number {
  if (h1 === h2) return zCentred(w, t, h1);
  const c0 = ETA0 / zOffsetThin(w, h1, h2);
  if (!(t > 0)) return ETA0 / c0;
  const inc = (h: number) => ETA0 / zCentred(w, t, h) - ETA0 / zCentredThin(w, 2 * h);
  return ETA0 / (c0 + 0.5 * (inc(h1) + inc(h2)));
}

/**
 * Two equal traces stacked broadside (gap d between their faces, h from each to its plane), air impedances.
 * Odd mode: the midplane is an electric wall, so each trace is exactly an off-centre strip (d/2, h) — this page’s
 * offset model, thickness included. Even mode: Cohn 1960 at zero thickness plus half a centred-line thickness
 * increment on the plane side. An estimate (checked against a 2-D moment-method solution: k_b within about 10 %).
 */
export function broadside(w: number, t: number, h: number, d: number): { zOdd: number; zEven: number } {
  const ce = ETA0 / broadsidePair(w, d, d + 2 * h).zEven + 0.5 * (ETA0 / zCentred(w, t, h) - ETA0 / zCentredThin(w, 2 * h));
  return { zOdd: zOffset(w, t, d / 2, h), zEven: ETA0 / ce };
}

// ─── grounded coplanar waveguide ──────────────────────────────────────────────

export interface CpwgParts {
  /** normalised capacitances C/ε₀: air above, gap walls (air), substrate region (per unit εr) */
  top: number;
  wall: number;
  sub: number;
}

export function cpwgParts(w: number, g: number, h: number, t: number): CpwgParts {
  const k = w / (w + 2 * g);
  const lnK = Math.log(k);
  const lnKp = 0.5 * Math.log((1 - k) * (1 + k));
  const A = (PI * w) / (4 * h);
  const B = (PI * (w + 2 * g)) / (4 * h);
  // k₃ = tanh A / tanh B ; 1 − k₃² = sinh(B−A)·sinh(B+A)/(cosh²A·sinh²B)
  const lnK3 = lnSinh(A) - lnCosh(A) - (lnSinh(B) - lnCosh(B));
  const lnK3p = 0.5 * (lnSinh(B - A) + lnSinh(B + A) - 2 * lnCosh(A) - 2 * lnSinh(B));
  return { top: 2 * kkp(lnK, lnKp), wall: t > 0 ? (2 * t) / g : 0, sub: 2 * kkp(lnK3, lnK3p) };
}

export function cpwg(w: number, g: number, h: number, t: number, er: number): MsStatic & { parts: CpwgParts } {
  const p = cpwgParts(w, g, h, t);
  const ca = p.top + p.wall + p.sub;
  const c = p.top + p.wall + er * p.sub;
  return { z0: ETA0 / Math.sqrt(c * ca), epsEff: c / ca, zAir: ETA0 / ca, parts: p };
}

// ─── line types ───────────────────────────────────────────────────────────────

export type LineType = 'ms' | 'mask' | 'emb' | 'sl' | 'osl' | 'dsl' | 'cpwg';
export const LINE_TYPES: LineType[] = ['ms', 'mask', 'emb', 'sl', 'osl', 'dsl', 'cpwg'];

export interface Geom {
  type: LineType;
  w: number;
  w2: number;
  t: number;
  er: number;
  h: number;
  h1: number;
  h2: number;
  d: number;
  c: number;
  em: number;
  hc: number;
  ec: number;
  g: number;
}

export interface LineResult {
  z0: number;
  /** static (quasi-TEM) εeff */
  epsEff: number;
  zAir: number;
  /** microstrip under a cover: values of the same trace without it */
  bareZ0?: number;
  bareEps?: number;
  dq?: number;
}

/** Near and far dielectric distance of a stripline layer (layer 2 only on dual stripline). */
export function striplineSides(g: Geom, layer: 1 | 2 = 1): { w: number; below: number; above: number } {
  if (g.type === 'sl') return { w: g.w, below: g.h, above: g.h };
  if (g.type === 'osl') return { w: g.w, below: g.h1, above: g.h2 };
  // dual stripline: the other layer’s copper is treated as plain dielectric (orthogonal routing)
  return layer === 1 ? { w: g.w, below: g.h1, above: g.d + g.t + g.h2 } : { w: g.w2, below: g.h1 + g.t + g.d, above: g.h2 };
}

export const isStripline = (t: LineType) => t === 'sl' || t === 'osl' || t === 'dsl';
export const isMicrostrip = (t: LineType) => t === 'ms' || t === 'mask' || t === 'emb';

/** Z₀ and static εeff of the line (layer 2 for the second trace of a dual stripline). */
export function analyse(g: Geom, layer: 1 | 2 = 1): LineResult {
  switch (g.type) {
    case 'ms':
      return microstrip(g.w, g.h, g.t, g.er);
    case 'mask':
      return coveredMicrostrip(g.w, g.h, g.t, g.er, g.c, g.em);
    case 'emb':
      return coveredMicrostrip(g.w, g.h, g.t, g.er, g.t + g.hc, g.ec);
    case 'cpwg':
      return cpwg(g.w, g.g, g.h, g.t, g.er);
    default: {
      const s = striplineSides(g, layer);
      const za = zOffset(s.w, g.t, s.below, s.above);
      return { z0: za / Math.sqrt(g.er), epsEff: g.er, zAir: za };
    }
  }
}

/** Plane spacing of a stripline type. */
export function planeSpacing(g: Geom): number {
  if (g.type === 'sl') return 2 * g.h + g.t;
  if (g.type === 'osl') return g.h1 + g.t + g.h2;
  return g.h1 + g.t + g.d + g.t + g.h2;
}

/** Ratio of copper thickness to the plane spacing of the centred line at the near height: the copper-limit check. */
export function copperRatio(g: Geom, layer: 1 | 2 = 1): number {
  if (!isStripline(g.type) || !(g.t > 0)) return 0;
  const s = striplineSides(g, layer);
  return g.t / (2 * Math.min(s.below, s.above) + g.t);
}

// ─── loss ─────────────────────────────────────────────────────────────────────

export const skinDepth = (f: number, sigma: number) => 1 / Math.sqrt(PI * f * MU0 * sigma);
export const roughness = (rms: number, delta: number) => 1 + (2 / PI) * Math.atan(1.4 * (rms / delta) ** 2);

/** Air impedance of the line with every conductor surface receded by n (Wheeler’s incremental-inductance rule). */
function zAirReceded(g: Geom, n: number, layer: 1 | 2): number {
  const t = g.t - 2 * n;
  switch (g.type) {
    case 'ms':
    case 'mask':
    case 'emb':
      return microstrip(g.w - 2 * n, g.h + 2 * n, t, 1).zAir;
    case 'cpwg':
      return cpwg(g.w - 2 * n, g.g + 2 * n, g.h + 2 * n, t, 1).zAir;
    default: {
      const s = striplineSides(g, layer);
      return zOffset(s.w - 2 * n, t, s.below + 2 * n, s.above + 2 * n);
    }
  }
}

/**
 * Conductor attenuation in Np/m (null when the copper has no thickness: the rule needs a real conductor).
 * α_c = K·R_s/(2 Z₀ η₀) · ∂Z₀,air/∂n, with ∂/∂n a central difference over a recession of 1e-4 of the
 * smallest dimension.
 */
export function alphaConductor(g: Geom, z0: number, f: number, sigma: number, rms: number, layer: 1 | 2 = 1): number | null {
  if (!(g.t > 0)) return null;
  const s = isStripline(g.type) ? striplineSides(g, layer) : null;
  const dims = [g.t, s ? s.w : g.w, s ? Math.min(s.below, s.above) : g.h];
  if (g.type === 'cpwg') dims.push(g.g);
  const n = 1e-4 * Math.min(...dims);
  const dz = (zAirReceded(g, n, layer) - zAirReceded(g, -n, layer)) / (2 * n);
  const d = skinDepth(f, sigma);
  const rs = 1 / (sigma * d);
  return (roughness(rms, d) * rs * dz) / (2 * z0 * ETA0);
}

/** Dielectric attenuation in Np/m from the substrate filling factor q (Pozar eq. 3.198). */
export function alphaDielectric(f: number, er: number, q: number, epsEff: number, tanD: number): number {
  const k0 = (2 * PI * f) / C0;
  return (k0 * er * q * tanD) / (2 * Math.sqrt(epsEff));
}

/** TE₁ surface-wave onset of a grounded slab, c/(4h√(εr − 1)) (Pozar §3.8). */
export const fTE1 = (h: number, er: number) => (er > 1 ? C0 / (4 * h * Math.sqrt(er - 1)) : Infinity);
/** First parallel-plate mode between two planes b apart: half a wavelength across, c/(2b√εr). */
export const fParallelPlate = (b: number, er: number) => C0 / (2 * b * Math.sqrt(er));
