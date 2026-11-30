/**
 * Motor winding resistance — pure functions, SI (temperatures in °C).
 *
 * Wire: R = ρ₂₀·L/(a·A) at 20 °C (ρ₂₀ copper 1/58 Ω·mm²/m, IEC 60028; aluminium 0.028264 Ω·mm²/m, IEC 60889 —
 * shared with the wire-gauge page), AWG diameter from ASTM B258 (d = 0.005 in · 92^((36 − n)/39)).
 * Temperature: (θ₂ + k)/(θ₁ + k) = R₂/R₁ with k = 235 for copper and 225 for aluminium (IEC 60034-1:2010 clause 8.6.2.2,
 * verified 2026-11-30; IEEE Std 112 uses 234.5 for copper). The same law corrects the wire resistance from 20 °C.
 * Line-to-line resistance of a balanced three-phase winding (measured between two terminals):
 *   star:  R_LL = 2·R_ph;   delta: R_LL = R_ph ∥ 2R_ph = (2/3)·R_ph.
 * Copper loss: P = 3·I_ph²·R_ph = 1.5·I_L²·R_LL for both connections.
 */

import { MATERIALS, areaOf, awgDiameter, type Material } from '@/calculators/wire-gauge/model';

export type Conn = 'wye' | 'delta';
export const K_IEC: Record<Material, number> = { cu: 235, al: 225 };
export { MATERIALS, areaOf, awgDiameter, type Material };

/** Resistance at θ₂ from R₁ at θ₁ (IEC 60034-1 resistance law). */
export const rAt = (r1: number, t1: number, t2: number, k: number) => (r1 * (k + t2)) / (k + t1);
/** Temperature from the resistance ratio. */
export const tempFrom = (r1: number, t1: number, r2: number, k: number) => (r2 / r1) * (k + t1) - k;
/** Per-phase wire resistance at 20 °C. */
export const wireR20 = (mat: Material, len: number, area: number, par: number) => (MATERIALS[mat].rho20 * len) / (area * par);
export const llFromPhase = (rph: number, c: Conn) => (c === 'wye' ? 2 * rph : (2 / 3) * rph);
export const phaseFromLl = (rll: number, c: Conn) => (c === 'wye' ? rll / 2 : 1.5 * rll);
export const copperLoss = (iL: number, rll: number) => 1.5 * iL * iL * rll;
