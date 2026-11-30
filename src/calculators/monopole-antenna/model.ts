/**
 * Monopole over a perfectly conducting infinite ground plane — pure model (no DOM), SI in/out.
 *
 * Image theory: a monopole of height h over a perfect ground radiates in the upper half-space exactly like a
 * dipole of length 2h, with half its input impedance and twice its directivity (C. A. Balanis, Antenna Theory,
 * 3rd/4th ed., §4.7.4; λ/4 monopole Z ≈ 36.5 + j21.25 Ω). The dipole quantities — sinusoidal current, Si/Ci
 * radiation resistance and directivity (Balanis §4.5), induced-EMF reactance (Carter 1932; Balanis §8.5) and
 * skin-effect loss — are imported from the dipole page's model, so the thickness-dependent resonant length
 * (end-effect shortening) comes from where X_in crosses zero.
 * Base loading: a series inductor X_L = −X_in at the feed (lumped, with a finite coil Q); the current shape of
 * the element is unchanged by a base coil. Efficiency e = R_r/(R_r + R_cond + R_ground + R_coil).
 */

import { C0, MU0, calcDipole, feedImpedance, patternF, patternMax, qIntegral, radiationResistance } from '@/calculators/dipole-antenna/model';

export { C0, patternF, patternMax, qIntegral, radiationResistance };

/** Feed impedance (radiation + induced-EMF reactance) of a monopole of height h, diameter d. */
export function monoImpedance(h: number, f: number, d: number): { rin: number; xin: number } {
  const z = feedImpedance(2 * h, f, d);
  return { rin: z.rin / 2, xin: z.xin / 2 };
}

export interface MonoResult {
  lambda: number;
  kl: number;
  rin: number;
  xin: number;
  /** radiation resistance at the current maximum */
  rm: number;
  /** conductor (skin-effect) loss at the feed */
  rCond: number;
  directivity: number;
  thetaMax: number;
  fMax: number;
  skinDepth: number;
  feedFactor: number;
}

export function calcMonopole(h: number, f: number, d: number, sigma: number): MonoResult {
  const o = calcDipole({ len: 2 * h, f, d, sigma });
  return {
    lambda: o.lambda,
    kl: o.kl,
    rin: o.rin / 2,
    xin: o.xin / 2,
    rm: o.rm / 2,
    rCond: o.rLossIn / 2,
    directivity: 2 * o.directivity,
    thetaMax: o.thetaMax,
    fMax: o.fMax,
    skinDepth: o.skinDepth,
    feedFactor: o.feedFactor,
  };
}

/** Short-monopole limit, triangular current: R_r ≈ 40π²(h/λ)² (η = 120π). */
export const shortMonoR = (hOverLambda: number): number => 40 * Math.PI ** 2 * hOverLambda ** 2;

export { MU0 };
