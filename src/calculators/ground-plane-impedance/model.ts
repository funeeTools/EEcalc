/**
 * Ground-plane return-path impedance — equations (pure, SI in / SI out).
 *
 * Surface impedance of a conductor of thickness t carrying current on one face (field on one side only;
 * S. Ramo, J. Whinnery, T. Van Duzer, Fields and Waves in Communication Electronics, 3rd ed., 1994, ch. 5,
 * internal impedance of plane conductors; C. R. Paul, Introduction to EMC, 2nd ed., 2006, skin effect):
 *   Z_s = (1 + j)/(σδ) · coth((1 + j)·t/δ),   δ = 1/√(πfμ₀σ)
 *   → 1/(σt) at DC, (1 + j)/(σδ) once t ≫ δ. Current on both faces (an isolated strip): two half-thickness
 *   slabs in parallel, Z_s = Z_s,1(t/2)/2.
 *
 * Return current under a trace at height h (H. W. Ott, Electromagnetic Compatibility Engineering, 2009,
 * ground-plane current distribution): J(x) = I/(πh) · 1/(1 + (x/h)²). Truncated to a plane strip of width w
 * (U = w/2h) and renormalised to carry I, the resistance per length is
 *   R′ = R_s · (U/(1 + U²) + atan U) / (4h·atan²U)   → R_s/(2πh) for a wide plane, R_s/w for a narrow one.
 *
 * Partial self-inductance of a thin strip (length ℓ, width w, uniform current): the mean of the filament
 * mutual partial inductance M(d) = μ₀/(2π)·[ℓ·asinh(ℓ/d) − √(ℓ² + d²) + d] over the width
 * (A. E. Ruehli, IBM J. Res. Dev. 16(5), 1972; C. R. Paul, Inductance: Loop and Partial, Wiley, 2010, ch. 5):
 *   L_p = (2/w²) ∫₀ʷ (w − u)·M(u) du   (64-point Gauss–Legendre after u = w·s², which removes the log end)
 * For ℓ ≫ w it tends to Grover’s thin-tape formula μ₀ℓ/(2π)·[ln(2ℓ/w) + 1/2 + 0.2235·w/ℓ].
 *
 * Slot crossing: the return current must run round the slot. Seen from the crossing, the slot is a slot line
 * shorted at each closed end (open at an end that runs off the board); the two stubs are in parallel in the
 * return path. The slot line’s inductance per length, from the coplanar-strip conformal map with the copper
 * beside the slot W_e wide (K. C. Gupta, R. Garg, I. Bahl, Microstrip Lines and Slotlines, 2nd ed., 1996, ch. 7):
 *   L′ = μ₀·K(k)/K(k′),  k = g/(g + 2W_e),  Z_sl = L′·v,  v = c/√ε_eff
 *   Z = jZ_sl·tan βa ∥ jZ_sl·tan βb  (closed ends),   → jω·L′·ab/(a + b) at low frequency;
 *   a slot with one open end gives jZ_sl·tan βa ∥ −jZ_sl·cot βb → jω·L′·a.
 *   Half-wave resonance (both ends closed) at f = v/(2(a + b)).
 *
 * Ground bounce: V = L·ΔI/t_r (E. Bogatin, Signal and Power Integrity — Simplified, 3rd ed., 2018, ch. 8).
 */

import { type Cx, cx, div, mul } from '@/core/math/complex';

export const MU0 = 4e-7 * Math.PI;
export const C0 = 299_792_458;

const cmul = mul;
/** coth of a complex number. */
function coth(z: Cx): Cx {
  // coth z = (e^{2z} + 1)/(e^{2z} − 1); for large Re z it is 1
  if (z.re > 30) return cx(1, 0);
  const e = Math.exp(2 * z.re);
  const c = Math.cos(2 * z.im);
  const s = Math.sin(2 * z.im);
  return div(cx(e * c + 1, e * s), cx(e * c - 1, e * s));
}

export const skinDepth = (f: number, sigma: number) => 1 / Math.sqrt(Math.PI * f * MU0 * sigma);

/** Surface impedance (Ω/□) of a conductor of thickness t with the current on one face (or both). */
export function surfaceZ(f: number, sigma: number, t: number, faces: 'one' | 'both' = 'one'): Cx {
  if (faces === 'both') {
    const z = surfaceZ(f, sigma, t / 2, 'one');
    return cx(z.re / 2, z.im / 2);
  }
  if (!(f > 0)) return cx(1 / (sigma * t), 0);
  const d = skinDepth(f, sigma);
  const x = t / d;
  if (x < 1e-3) return cx(1 / (sigma * t), (MU0 * 2 * Math.PI * f * t) / 3); // series of coth: 1/z + z/3
  const k = cx(1 / (sigma * d), 1 / (sigma * d));
  return cmul(k, coth(cx(x, x)));
}

/** Resistance factor of the plane strip: Ω per (Ω/□) per metre of length, i.e. R′/R_s (1/m). */
export function spreadFactor(w: number, h: number | null): number {
  if (h == null) return 1 / w;
  const U = w / (2 * h);
  const at = Math.atan(U);
  return (U / (1 + U * U) + at) / (4 * h * at * at);
}

/** Filament mutual partial inductance of two parallel, aligned filaments of length l at distance d. */
export function mFil(l: number, d: number): number {
  if (d <= 0) return Infinity;
  return (MU0 / (2 * Math.PI)) * (l * Math.asinh(l / d) - Math.sqrt(l * l + d * d) + d);
}

// 64-point Gauss–Legendre nodes and weights on [0, 1] (computed once by Newton iteration on P₆₄)
const GL = (() => {
  const n = 64;
  const x: number[] = [];
  const wt: number[] = [];
  for (let i = 1; i <= n; i++) {
    let z = Math.cos((Math.PI * (i - 0.25)) / (n + 0.5));
    let pp = 0;
    for (let it = 0; it < 100; it++) {
      let p1 = 1;
      let p2 = 0;
      for (let j = 1; j <= n; j++) {
        const p3 = p2;
        p2 = p1;
        p1 = ((2 * j - 1) * z * p2 - (j - 1) * p3) / j;
      }
      pp = (n * (z * p1 - p2)) / (z * z - 1);
      const dz = p1 / pp;
      z -= dz;
      if (Math.abs(dz) < 1e-15) break;
    }
    x.push((1 - z) / 2);
    wt.push(1 / ((1 - z * z) * pp * pp));
  }
  return { x, w: wt };
})();

/** Partial self-inductance of a thin strip, length l, width w, uniform current (H). */
export function stripInductance(l: number, w: number): number {
  // L = (2/w²)∫₀ʷ (w − u) M(u) du, u = w s², du = 2ws ds
  let sum = 0;
  for (let i = 0; i < GL.x.length; i++) {
    const s = GL.x[i];
    const u = w * s * s;
    sum += GL.w[i] * (w - u) * mFil(l, u) * 2 * w * s;
  }
  return (2 / (w * w)) * sum;
}

/** Grover’s thin-tape approximation (ℓ ≫ w). */
export const groverTape = (l: number, w: number) => ((MU0 * l) / (2 * Math.PI)) * (Math.log((2 * l) / w) + 0.5 + (0.2235 * w) / l);

/** K(k)/K(k′) by the arithmetic–geometric mean (K(k) = π/(2·AGM(1, k′))). */
export function kRatio(k: number): number {
  const agm = (a: number, b: number) => {
    for (let i = 0; i < 60 && Math.abs(a - b) > 1e-15 * a; i++) [a, b] = [(a + b) / 2, Math.sqrt(a * b)];
    return (a + b) / 2;
  };
  const kp = Math.sqrt(1 - k * k);
  return agm(1, k) / agm(1, kp);
}

/** Slot-line inductance per length (H/m) for a slot of width g with W_e of copper on each side. */
export const slotLprime = (g: number, we: number) => MU0 * kRatio(g / (g + 2 * we));

export interface SlotGeom {
  /** distance from the crossing to the nearer (or the closed) end */
  a: number;
  /** distance to the other end */
  b: number;
  lp: number;
  eeff: number;
  /** 'closed': both ends in copper; 'open': the far end runs off the plane */
  ends: 'closed' | 'open';
}

/** Low-frequency series inductance the slot adds to the return path (H). */
export const slotInductance = (g: SlotGeom) => (g.ends === 'open' ? g.lp * g.a : (g.lp * g.a * g.b) / (g.a + g.b));

/** Series impedance of the slot (transmission-line stubs in parallel), Ω. Unbounded at resonance → large value. */
export function slotZ(g: SlotGeom, f: number): Cx {
  const v = C0 / Math.sqrt(g.eeff);
  const z0 = g.lp * v;
  const beta = (2 * Math.PI * f) / v;
  const ta = Math.tan(beta * g.a);
  // admittance of the two stubs in parallel (both are purely reactive): Y = −j/z0 (cot βa + cot βb) or (cot βa − tan βb)
  const yb = g.ends === 'open' ? -Math.tan(beta * g.b) : 1 / Math.tan(beta * g.b);
  const y = 1 / ta + yb;
  return cx(0, Math.abs(y) < 1e-300 ? 1e300 : z0 / y);
}

/** First resonance of the slot (Hz): half-wave for closed ends, quarter-wave-like for an open end. */
export function slotResonance(g: SlotGeom): number {
  const v = C0 / Math.sqrt(g.eeff);
  if (g.ends === 'closed') return v / (2 * (g.a + g.b));
  // cot βa = tan βb  →  β(a + b) = π/2
  return v / (4 * (g.a + g.b));
}

/**
 * Return current concentrated under a trace at height h (Ott’s distribution, truncated to the strip width w):
 * partial self-inductance of that current and its mutual partial inductance with the trace (a filament at
 * height h above the centre). The voltage along the plane is (L_p − M)·dI/dt.
 *   L_p = ∫₀ʷ M(u)·C(u) du,  C(u) = 2∫ f(x) f(x + u) dx   (f: the normalised current density)
 *   M   = ∫ f(x)·M(√(x² + h²)) dx
 */
export function traceReturnL(l: number, w: number, h: number): { lp: number; m: number } {
  // In θ = atan(x/h) the Cauchy-like density is uniform: f(x)dx = dθ/(2θₐ), θₐ = atan(w/2h).
  const ta = Math.atan(w / (2 * h));
  const n = GL.x.length;
  let m = 0;
  for (let i = 0; i < n; i++) m += GL.w[i] * mFil(l, h / Math.cos(-ta + 2 * ta * GL.x[i]));
  // ∫∫ M(h|tanθ − tanθ′|) over the square, split at θ′ = θ and clustered towards it (log singularity)
  let lp = 0;
  for (let i = 0; i < n; i++) {
    const th = -ta + 2 * ta * GL.x[i];
    const xt = Math.tan(th);
    let inner = 0;
    for (const [lo, hi] of [[-ta, th], [th, ta]] as const) {
      const span = hi - lo;
      if (span <= 0) continue;
      for (let j = 0; j < n; j++) {
        const sv = GL.x[j];
        // distance from θ grows as s²: θ′ = θ ∓ span·s²
        const tp = lo === -ta ? th - span * sv * sv : th + span * sv * sv;
        inner += GL.w[j] * mFil(l, h * Math.abs(xt - Math.tan(tp))) * 2 * span * sv;
      }
    }
    lp += GL.w[i] * inner * (2 * ta);
  }
  return { lp: lp / (4 * ta * ta), m };
}

/**
 * Published rule of thumb for a trace crossing a slot (S. H. Hall, G. W. Hall, J. A. McCall, High-Speed Digital
 * System Design, Wiley, 2000, ch. 6): L ≈ 5·D·ln(D/W) nH with D in inches — taken here with D the detour each way
 * (half the slot length for a closed slot, the distance to the closed end for a split) and W the slot width.
 * 5 nH/inch = 5e-9/0.0254 H/m ≈ μ₀/(2π).
 */
export function hhmSlot(d: number, w: number): number {
  return d > w ? (5e-9 / 0.0254) * d * Math.log(d / w) : 0;
}
