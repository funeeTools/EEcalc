/**
 * Motor driver power — the operating point of a sign-magnitude PWM H-bridge, then the shared bridge loss and
 * junction-temperature model of ../h-bridge-selection/model.ts. Pure, SI in/out.
 *
 * Mean motor voltage V_mot across the winding (back-EMF plus I·R):
 *   slow decay (off-time: both low sides, motor shorted, 0 V):          V_mot = D·V_M         → D = V_mot/V_M
 *   fast decay (off-time: opposite diagonal, motor sees −V_M):          V_mot = (2D − 1)·V_M  → D = (1 + V_mot/V_M)/2
 * The switch drops are neglected in D (a few % at most). Ripple: the winding (R, L) sees a square wave of height
 * V_step = V_M (slow decay: +V_M / 0) or 2·V_M (fast: +V_M / −V_M) on top of its mean; the periodic steady state of
 * a first-order R–L circuit (continuous conduction, which synchronous rectification keeps) has the exact ripple
 *   ΔI_pp = (V_step/R)·(1 − e^(−D·x))·(1 − e^(−(1−D)·x)) / (1 − e^(−x)),   x = T/τ = R/(L·f)
 * (the exponential intervals of ../pwm-motor, Mohan, Undeland & Robbins ch. 13). It never exceeds V_step/R and for
 * x → 0 (L/R ≫ T) it tends to the small-ripple form V_step·D(1 − D)/(L·f) of Mohan §7-3/§7-6: V_M·D(1−D)/(L·f) slow,
 * 2·V_M·D(1−D)/(L·f) fast (D its own duty).
 * RMS: i = I + ĩ, where the AC part ĩ has zero mean (the mean current is set by the mean voltage), so
 *   I_rms² = I² + ⟨ĩ²⟩, ⟨ĩ²⟩ = ⟨u²⟩ − ū² for the square-wave response u (on: A + (u₀ − A)e^(−t/τ), A = V_step/R;
 *   off: u₁e^(−t/τ)), integrated in closed form over the two exponential segments. ⟨ĩ²⟩ → ΔI²/12 (triangle) for
 *   x → 0 and → ΔI²/4 (square) for x → ∞.
 * Fast decay therefore has more ripple, two hard-switched legs (twice the switching and dead-time loss) and returns
 * energy to the supply during the off-time; slow decay recirculates the current through the low sides.
 * Losses, per switch, and T_J: ../h-bridge-selection/model.ts (TI SLVA504A tables 2-1/2-2; DRV8874 SLVSF66A eq. 8–22).
 */

import type { Decay } from '../h-bridge-selection/model';

export interface OpIn {
  vs: number;
  /** mean motor current, A */
  i: number;
  /** mean motor voltage, V (0 … V_M) */
  vMot: number;
  /** winding inductance, H (0: ripple neglected) */
  l: number;
  /** winding resistance, Ω (0: small-ripple limit) */
  r: number;
  f: number;
  decay: Decay;
}

export interface Op {
  d: number;
  dI: number;
  /** mean square of the AC part of the current, A² (I_rms² = I² + acSq) */
  acSq: number;
  /** mean supply current: on-time current minus (fast decay) the current returned in the off-time, A */
  iSupply: number;
}

export function dutyFor(vMot: number, vs: number, decay: Decay): number {
  const m = vMot / vs;
  return decay === 'slow' ? m : (1 + m) / 2;
}

export function operatingPoint(p: OpIn): Op {
  const d = dutyFor(p.vMot, p.vs, p.decay);
  const vStep = p.decay === 'slow' ? p.vs : 2 * p.vs;
  const dI = p.l > 0 ? rippleRL(vStep, d, p.l, p.r, p.f) : 0;
  const acSq = p.l > 0 ? rippleMsRL(vStep, d, p.l, p.r, p.f) : 0;
  const iSupply = p.decay === 'slow' ? d * p.i : (2 * d - 1) * p.i;
  return { d, dI, acSq, iSupply };
}

/** Peak-to-peak ripple of an R–L load driven by a square wave of height vStep at duty d (periodic steady state). */
export function rippleRL(vStep: number, d: number, l: number, r: number, f: number): number {
  const x = r / (l * f);
  if (!(x > 1e-6)) return (vStep * d * (1 - d)) / (l * f);
  return ((vStep / r) * -Math.expm1(-d * x) * -Math.expm1(-(1 - d) * x)) / -Math.expm1(-x);
}

/** Mean square of the zero-mean AC part of that R–L current (closed form over the two exponential segments), A². */
export function rippleMsRL(vStep: number, d: number, l: number, r: number, f: number): number {
  const x = r / (l * f);
  // small x: the triangle limit (the closed form loses digits to cancellation there)
  if (!(x > 1e-4)) return ((vStep * d * (1 - d)) / (l * f)) ** 2 / 12;
  const A = vStep / r;
  const a = d * x;
  const b = (1 - d) * x;
  const u1 = (A * -Math.expm1(-a)) / -Math.expm1(-x); // peak
  const u0 = u1 * Math.exp(-b); // valley
  const k = u0 - A;
  // ∫ over one period divided by T (τ/T = 1/x)
  const on = A * A * d + (2 * A * k * -Math.expm1(-a)) / x + (k * k * -Math.expm1(-2 * a)) / (2 * x);
  const off = (u1 * u1 * -Math.expm1(-2 * b)) / (2 * x);
  const mean = A * d;
  return Math.max(on + off - mean * mean, 0);
}
