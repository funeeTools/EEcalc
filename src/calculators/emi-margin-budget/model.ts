/**
 * EMI margin budget — equations (pure; levels in dB).
 *
 * A receiver reading V_r (dBµV) becomes the quantity the limit is written in by adding the transducer and
 * path corrections of the chain (CISPR 16-2-1 / 16-2-3; Ott, EMC Engineering 2009, §18 measurement):
 *   radiated:  E (dBµV/m) = V_r + AF (dB/m) + cable loss (dB) − preamplifier gain (dB)
 *   conducted: V (dBµV)   = V_r + LISN voltage-division factor (dB) + attenuator/limiter (dB) + cable loss (dB) − preamp gain
 * A level measured at distance d is referred to the limit's distance d_ref by inverse-distance scaling,
 * 20·log10(d/d_ref) (47 CFR §15.31(f)(1), far field). The detector correction is what the user expects
 * between the reading's detector and the limit's (0 dB for a steady narrowband signal, where peak = QP =
 * average). The margin is limit − corrected level; uncertainty and allowances are subtracted from it.
 */

export interface Chain {
  /** receiver reading or predicted level */
  read: number;
  /** antenna factor (radiated) or LISN factor (conducted), dB */
  tf: number;
  cable: number;
  atten: number;
  preamp: number;
}

/** Level at the measurement point in the limit's unit (dBµV/m or dBµV) from a receiver reading. */
export const chainLevel = (c: Chain) => c.read + c.tf + c.cable + c.atten - c.preamp;

/** Inverse-distance correction (dB) added to a level measured at d to refer it to dRef. */
export const distanceCorrection = (d: number, dRef: number) => 20 * Math.log10(d / dRef);

/** Detector rank: a peak reading is never below quasi-peak, which is never below average. */
export const DET_RANK = { pk: 3, qp: 2, av: 1 } as const;
