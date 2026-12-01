/**
 * Amplifier clipping and headroom — equations only (pure, SI in/out).
 *
 * Clip level. The output stage cannot swing closer to a rail than its dropout V_od (rail minus clip level at the
 * peak current). The largest undistorted peak at the load is the power-amplifier page's rail model
 * (`maxCleanPower`, after the TI LM3886 data sheet SNAS091C eq. 9): single-ended split V_S − V_od; single-ended
 * single supply (capacitor coupled) V_CC/2 − V_od; bridge (BTL) split 2V_S − 2V_od; BTL single V_CC − 2V_od.
 * A current limit I_lim caps the load voltage at I_lim·R_L as well (the same current flows through the load and
 * the conducting output devices); the clip level is the smaller of the two.
 *
 * Headroom. A signal of rms level V_in, crest factor CF (peak/rms) and gain A_v peaks at A_v·V_in·CF at the load:
 *   H = 20·log₁₀(V_clip / (A_v·V_in·CF))        (H < 0: the peaks clip by −H dB)
 * Largest undistorted sine: V_rms = V_clip/√2, P = V_clip²/(2R_L); programme average power at the clip point
 * V_clip²/(CF²·R_L). (D. Self, Audio Power Amplifier Design, 6th ed., 2013, ch. 1 and 3; AES17 / IEC 60268-3 rate
 * the maximum output at a stated distortion.)
 *
 * Hard-clipped sine. A sine of amplitude a clipped symmetrically at ±c (c < a), θ = asin(c/a), over a quarter period:
 *   mean square  ⟨v²⟩ = (2/π)·[a²(θ/2 − sin2θ/4) + c²(π/2 − θ)]
 *   fundamental  b₁   = (4/π)·[a(θ/2 − sin2θ/4) + c·cos θ]
 *   THD = √(⟨v²⟩ − b₁²/2) / (b₁/√2),   fraction of time clipped = 1 − 2θ/π
 * Fourier series of the clipped wave (odd, half-wave symmetric); checked against a numerical FFT in the tests' Python.
 */

import { type Supply, type Topology, dropCount, maxCleanPower, rails } from '@/calculators/audio-amp-gain/model';

export { dropCount, rails };
export type { Supply, Topology };

export interface ClipPoint {
  /** Peak load voltage the rails allow (after dropout), V */
  vSwing: number;
  /** Peak load voltage the current limit allows (I_lim·R_L), V; Infinity if no limit */
  vCurrent: number;
  /** Clip level: the smaller of the two, V (≤ 0 when the dropout eats the rail) */
  vpk: number;
  limitedBy: 'rail' | 'current';
}

export function clipPoint(rail: number, vdrop: number, r: number, t: Topology, s: Supply, ilim: number | null): ClipPoint {
  const vSwing = maxCleanPower(rail, vdrop, r, t, s).vpk;
  const vCurrent = ilim != null ? ilim * r : Infinity;
  return vCurrent < vSwing ? { vSwing, vCurrent, vpk: vCurrent, limitedBy: 'current' } : { vSwing, vCurrent, vpk: vSwing, limitedBy: 'rail' };
}

/** Headroom (dB) of a signal peak vSigPk against the clip level vClip. */
export const headroomDb = (vClip: number, vSigPk: number) => 20 * Math.log10(vClip / vSigPk);

export interface ClippedSine {
  /** rms of the clipped wave */
  vrms: number;
  /** amplitude of its fundamental */
  b1: number;
  /** total harmonic distortion re the fundamental (ratio) */
  thd: number;
  /** fraction of the period spent clipped (0 … 1) */
  frac: number;
}

/** Sine of amplitude a hard-clipped at ±c. */
export function clippedSine(a: number, c: number): ClippedSine {
  if (!(a > c)) return { vrms: a / Math.SQRT2, b1: a, thd: 0, frac: 0 };
  if (!(c > 0)) return { vrms: 0, b1: 0, thd: 0, frac: 1 };
  const th = Math.asin(c / a);
  const k = th / 2 - Math.sin(2 * th) / 4;
  const ms = (2 / Math.PI) * (a * a * k + c * c * (Math.PI / 2 - th));
  const b1 = (4 / Math.PI) * (a * k + c * Math.cos(th));
  const h2 = Math.max(0, ms - (b1 * b1) / 2);
  return { vrms: Math.sqrt(ms), b1, thd: Math.sqrt(h2) / (b1 / Math.SQRT2), frac: 1 - (2 * th) / Math.PI };
}
