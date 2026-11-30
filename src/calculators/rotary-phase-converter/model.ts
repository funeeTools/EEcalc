/**
 * Rotary phase converter: sizing rules and the generated leg of an unloaded idler.
 *
 * Sizing: Phase-A-Matic, Inc., “RTN — Guidelines for Sizing Phase-A-Matic Rotary Phase Converters” (2021), a
 * manufacturer’s note for its own converters (an idler with its capacitors):
 *   category 1 (no-load starting, e.g. lathes with a clutch): up to 1 × the converter rating;
 *   category 2 (lathes without a clutch, saws, blowers, flywheel loads, motors below 1000 rpm): converter ≥ 1.5 × motor;
 *   category 3 (pumps or compressors starting under load, instant reversing, design E motors): ≥ 2 ×;
 *   category 4 (hoists, laundry extractors, elevators): ≥ 3 ×;
 *   category 5 (hydraulic loads with momentary overload): ≥ the hp developed at peak, peak amps ÷ 2.8;
 *   several motors: ≥ 1.5 × the largest motor, or the motors started together; up to 3 × the converter rating may run
 *   together if not heavily loaded and not started at the same time.
 * No standard codifies these; they are one manufacturer’s published guidance.
 *
 * Generated leg: the idler is an induction machine running unloaded on a single-phase supply with capacitors from the
 * third terminal to the two supply lines (the shared symmetrical-component model in induction-motor-slip/model.ts;
 * Fitzgerald & Kingsley §9.6). Its no-load slip is where the net torque (positive- minus negative-sequence) covers the
 * rotational losses.
 */

import { brent } from '@/core/calc/solve';
import { type Machine, abs, add, arg, mul, seqTorque, singlePhaseFed, sub } from '@/calculators/induction-motor-slip/model';

export type Category = '1' | '2' | '3' | '4' | '5';
/** Category 5 (hydraulic, momentary overload): converter ≥ the hp actually developed (peak A ÷ 2.8), entered as the motor size. */
export const CAT_FACTOR: Record<Category, number> = { '1': 1, '2': 1.5, '3': 2, '4': 3, '5': 1 };
export const MULTI_FACTOR = 1.5;
export const TOTAL_FACTOR = 3;

/** Minimum converter rating for the loads (W): the starting rule and the total-running rule. */
export function minConverter(largest: number, startGroup: number, total: number, cat: Category) {
  // As written in the note: with several motors the converter is ≥ 1.5 × the largest motor or any combination started at
  // the same moment (review 2026-11-30: it applies whenever more than one motor is connected or started together).
  const multi = Math.max(total, startGroup) > largest * (1 + 1e-9);
  const factor = multi ? Math.max(CAT_FACTOR[cat], MULTI_FACTOR) : CAT_FACTOR[cat];
  const start = factor * Math.max(largest, startGroup);
  const run = total / TOTAL_FACTOR;
  return { factor, start, run, min: Math.max(start, run), multi };
}

/** Largest motor a converter of rating `idler` starts for the category (inverse of the starting rule). */
export function largestFor(idler: number, cat: Category, multi: boolean) {
  return idler / (multi ? Math.max(CAT_FACTOR[cat], MULTI_FACTOR) : CAT_FACTOR[cat]);
}

/** Idler running unloaded on single phase v (L1–L2) with c13 (L1–L3) and c23 (L2–L3). */
export function idlerAt(m: Machine, v: number, f: number, p: number, c13: number, c23: number, s: number) {
  const w = 2 * Math.PI * f;
  const ws = (2 * w) / p;
  const r = singlePhaseFed([{ m, s }], v, w, c13, c23);
  const u = r.units[0];
  const iSup = add(u.ia, mul([0, w * c13], sub(r.v1, r.v3)));
  return {
    v23: abs(sub(r.v2, r.v3)),
    v31: abs(sub(r.v3, r.v1)),
    v3: r.v3,
    vuf: abs(r.vp2) / abs(r.vp1),
    il: [abs(u.ia), abs(u.ib), abs(u.ic)],
    tInd: seqTorque(m, s, ws, u.rotor1, u.rotor2),
    iSup: abs(iSup),
    pf: Math.cos(arg(iSup)),
    pIn: v * iSup[0],
    ws,
  };
}

/** No-load slip: net torque × speed equals the rotational losses. */
export function noLoadSlip(m: Machine, v: number, f: number, p: number, c13: number, c23: number, pRot: number, sMax: number): number | null {
  const h = (s: number) => {
    const a = idlerAt(m, v, f, p, c13, c23, s);
    return a.tInd * (1 - s) * a.ws - pRot;
  };
  const lo = 1e-9;
  if (h(lo) >= 0) return lo;
  // scan upward from s ≈ 0 for the first sign change (net power can dip below zero again near s_max; review 2026-11-30)
  const N = 80;
  let a = lo;
  for (let i = 1; i <= N; i++) {
    const b = lo * (sMax / lo) ** (i / N); // log spacing: the root is usually at a very small slip
    if (h(b) >= 0) return brent(h, a, b, 1e-14);
    a = b;
  }
  return null;
}
