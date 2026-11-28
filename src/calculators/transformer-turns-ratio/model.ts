/**
 * Transformer turns ratio — pure model (no DOM), SI in/out, rms phasors.
 *
 * Ideal transformer (Faraday's law, both windings on one flux): V₁/V₂ = N₁/N₂ = a, I₁/I₂ = 1/a, and an
 * impedance on the secondary appears on the primary as a²·Z (A. E. Fitzgerald, C. Kingsley, S. D. Umans,
 * Electric Machinery 6e, §2.2–2.3).
 *
 * Real windings — the approximate (cantilever) equivalent circuit referred to the primary (Fitzgerald §2.4,
 * Fig. 2.12; S. J. Chapman, Electric Machinery Fundamentals 5e §2.5): series Z_eq = (R₁ + a²R₂) + j(X₁ + a²X₂)
 * between the primary terminals and an ideal a:1 transformer, with the magnetising branch (jX_m = jωL_m,
 * core-loss resistance R_c = V₁²/P_core) moved to the primary terminals, so it draws current but does not
 * change the secondary voltage. The load is either an impedance Z_L (solved as a divider) or a current
 * I₂ at a power factor (secondary voltage from the exact phasor triangle
 *   V₁² = (V₂' + I'(R cos φ + X sin φ))² + (I'(X cos φ − R sin φ))²,  φ > 0 lagging).
 * Regulation VR = (V₂,nl − V₂,fl)/V₂,fl with V₂,nl = V₁/a.
 *
 * Core flux (Faraday's law for a sinusoid, Fitzgerald §1.3; C. W. T. McLyman, Transformer and Inductor Design
 * Handbook 4e, ch. 1): V_rms = 4.44·f·N·B_pk·A_e, the 4.44 being 2π/√2 (exactly 4.4429); for a square
 * wave of ±V the flux ramps linearly and V = 4·f·N·B_pk·A_e.
 */

export interface Cx {
  re: number;
  im: number;
}
export const cx = (re: number, im = 0): Cx => ({ re, im });
export const add = (a: Cx, b: Cx): Cx => cx(a.re + b.re, a.im + b.im);
export const mul = (a: Cx, b: Cx): Cx => cx(a.re * b.re - a.im * b.im, a.re * b.im + a.im * b.re);
export const div = (a: Cx, b: Cx): Cx => {
  const d = b.re * b.re + b.im * b.im;
  return cx((a.re * b.re + a.im * b.im) / d, (a.im * b.re - a.re * b.im) / d);
};
export const abs = (a: Cx) => Math.hypot(a.re, a.im);
export const scale = (a: Cx, k: number): Cx => cx(a.re * k, a.im * k);
export const polar = (m: number, ang: number): Cx => cx(m * Math.cos(ang), m * Math.sin(ang));

export interface Windings {
  r1: number;
  x1: number;
  r2: number;
  x2: number;
}

export type Load = { kind: 'none' } | { kind: 'z'; z: number; phi: number } | { kind: 'i'; i: number; phi: number };

export interface Operating {
  /** turns ratio N₁/N₂ */
  a: number;
  /** secondary voltage at the load, V rms (NaN when the load current cannot be delivered) */
  v2: number;
  /** open-circuit secondary voltage V₁/a */
  v2nl: number;
  /** secondary (load) current magnitude */
  i2: number;
  /** load current phasor referred to the primary (V₁ = reference) */
  i1Load: Cx;
  /** secondary voltage phasor (on the secondary side, V₁ = reference) */
  v2ph: Cx;
  /** load power factor angle (positive lagging) */
  phi: number;
}

/** Load-side solution of the cantilever circuit for primary voltage v1 and ratio a. */
export function operate(v1: number, a: number, w: Windings, load: Load): Operating {
  const v2nl = v1 / a;
  const zeq = cx(w.r1 + a * a * w.r2, w.x1 + a * a * w.x2);
  if (load.kind === 'none') return { a, v2: v2nl, v2nl, i2: 0, i1Load: cx(0), v2ph: cx(v2nl), phi: 0 };
  if (load.kind === 'z') {
    const zl = polar(load.z * a * a, load.phi);
    const i1 = div(cx(v1), add(zeq, zl));
    const v2p = mul(i1, zl);
    return { a, v2: abs(v2p) / a, v2nl, i2: abs(i1) * a, i1Load: i1, v2ph: scale(v2p, 1 / a), phi: load.phi };
  }
  // current load: V₂' real, I' lags it by φ; then rotate so that V₁ is the reference
  const ip = load.i / a;
  const c = Math.cos(load.phi);
  const s = Math.sin(load.phi);
  const disc = v1 * v1 - (ip * (zeq.im * c - zeq.re * s)) ** 2;
  const v2p = disc >= 0 ? -ip * (zeq.re * c + zeq.im * s) + Math.sqrt(disc) : NaN;
  if (!(v2p > 0)) return { a, v2: NaN, v2nl, i2: load.i, i1Load: cx(NaN), v2ph: cx(NaN), phi: load.phi };
  const iph = polar(ip, -load.phi);
  const v1c = add(cx(v2p), mul(iph, zeq));
  const rot = polar(1, -Math.atan2(v1c.im, v1c.re));
  return { a, v2: v2p / a, v2nl, i2: load.i, i1Load: mul(iph, rot), v2ph: scale(mul(cx(v2p), rot), 1 / a), phi: load.phi };
}

/** Largest load current a current-type load can draw before V₂ collapses (V₂' → 0): I' = V₁/|Z_eq|. */
export const maxLoadCurrent = (v1: number, a: number, w: Windings) => (a * v1) / Math.hypot(w.r1 + a * a * w.r2, w.x1 + a * a * w.x2);

/** Primary voltage that gives secondary voltage v2 at the load (closed form for both load kinds). */
export function primaryFor(v2: number, a: number, w: Windings, load: Load): number {
  if (load.kind === 'none') return v2 * a;
  const zeq = cx(w.r1 + a * a * w.r2, w.x1 + a * a * w.x2);
  if (load.kind === 'z') {
    const zl = polar(load.z * a * a, load.phi);
    return (v2 * a * abs(add(zeq, zl))) / abs(zl);
  }
  const ip = load.i / a;
  return abs(add(cx(v2 * a), mul(polar(ip, -load.phi), zeq)));
}

/** Input side: magnetising and core-loss currents at the primary terminals, total input current and power. */
export function inputSide(v1: number, f: number, lm: number | null, pCore: number | null, i1Load: Cx) {
  const im = lm != null && lm > 0 ? cx(0, -v1 / (2 * Math.PI * f * lm)) : cx(0);
  const ic = pCore != null && pCore > 0 && v1 > 0 ? cx(pCore / v1) : cx(0);
  const i1 = add(add(i1Load, im), ic);
  const p1 = v1 * i1.re;
  const s1 = v1 * abs(i1);
  return { im: abs(im), ic: ic.re, i1: abs(i1), i1ph: i1, p1, s1, pf1: s1 > 0 ? p1 / s1 : 1, lag: i1.im <= 0 };
}

/** Peak flux density for an rms (sine) or flat-top (square) primary voltage. */
export const waveK = (wave: 'sine' | 'square') => (wave === 'sine' ? (2 * Math.PI) / Math.SQRT2 : 4);
export const bPeak = (v1: number, f: number, n1: number, ae: number, wave: 'sine' | 'square') => v1 / (waveK(wave) * f * n1 * ae);
