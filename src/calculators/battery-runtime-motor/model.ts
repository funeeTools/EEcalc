/**
 * Battery runtime of a motor system. Pure, SI in/out. The battery model is ../battery-life/model.ts (Peukert's
 * law above the rated current C/H, usable depth, temperature factor); this file adds the motor loads.
 *
 * A motor driven by a PWM bridge draws, by power balance through the driver at the nominal pack voltage (the
 * driver seen as a lossy DC-DC converter; Mohan, Undeland & Robbins, Power Electronics 3e, ch. 13, chopper drives):
 *   I_bat,k = V_k·I_k / (η_k·V_bat)            while it runs, for a share D_k of the time
 * Other loads (controller, lights) take their current straight from the battery: I_bat,k = I_k.
 * Average battery current I_bat = Σ D_k·I_bat,k.
 * Peukert's law is a constant-current law, so it is applied to each load's own battery current while it runs
 * (coulomb counting with Peukert): the rated capacity is used at the rate Σ D_k·I_bat,k / f_P(I_bat,k), with
 * f_P(I) = (I_ref/I)^(k−1) above I_ref = C/H (../battery-life `peukertFactor`). By Jensen's inequality this is never
 * less than applying f_P to the average current, which battery-life `life` does and which is kept as an optimistic
 * bound. Loads that run at the same time add their currents, so overlapping bursts cost somewhat more again.
 *   t = C·DoD·f_T / Σ D_k·I_bat,k/f_P(I_bat,k)
 */

import { type LifeInputs, life, peukertFactor } from '../battery-life/model';

export type LoadKind = 'motor' | 'other';

export interface MotorLoad {
  name: string;
  kind: LoadKind;
  /** current in the load (motor winding current for a motor), A */
  i: number;
  /** mean voltage across the motor, V (motor loads only) */
  v: number;
  /** share of the time it runs, % */
  duty: number;
  /** driver efficiency, % (motor loads only) */
  eff: number;
}

/** Battery current of one load while it runs, at pack voltage vBat. */
export function loadBatteryCurrent(l: MotorLoad, vBat: number): number {
  return l.kind === 'motor' ? (l.v * l.i) / ((l.eff / 100) * vBat) : l.i;
}

export function avgBatteryCurrent(loads: MotorLoad[], vBat: number): number {
  return loads.reduce((a, l) => a + (l.duty / 100) * loadBatteryCurrent(l, vBat), 0);
}

export interface PackIn {
  /** rated capacity, A·s */
  cap: number;
  /** rated discharge time, s */
  hRated: number;
  k: number;
  /** 0…1 */
  dod: number;
  fTemp: number;
}

/** Runtime (s) and the battery-life outputs for an average battery current. */
export function runtime(iBat: number, p: PackIn) {
  const li: LifeInputs = { cap: p.cap, hRated: p.hRated, k: p.k, dod: p.dod, fTemp: p.fTemp, fAge: 1, sd: 0, reg: 'none', vLoad: 0, vBat: 1, eff: 1, iq: 0 };
  return life(iBat, li);
}

/** Runtime with Peukert applied to each load's own battery current (scale multiplies every load current). */
export function runtimePerLoad(loads: MotorLoad[], vBat: number, p: PackIn, scale = 1) {
  const iRef = p.cap / p.hRated;
  let iBat = 0;
  let drain = 0;
  for (const l of loads) {
    const ib = scale * loadBatteryCurrent(l, vBat);
    iBat += (l.duty / 100) * ib;
    if (ib > 0) drain += ((l.duty / 100) * ib) / peukertFactor(ib, iRef, p.k);
  }
  const fP = drain > 0 ? iBat / drain : 1;
  const capUsable = p.cap * p.dod * p.fTemp * fP;
  return { iBat, iRef, fP, capUsable, t: drain > 0 ? (p.cap * p.dod * p.fTemp) / drain : Infinity };
}
