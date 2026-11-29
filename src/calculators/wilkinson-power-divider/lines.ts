/**
 * Physical lines for a wanted impedance — pure, no DOM. Shared by the Wilkinson divider, the directional
 * coupler and the mitered-bend pages. Imports the existing line models read-only:
 *  • microstrip: Hammerstad & Jensen 1980 static Z₀/εeff with thickness, Kirschning & Jansen 1982 εeff(f)
 *    (microstrip/model.ts);
 *  • symmetric stripline: Cohn 1954 + Wheeler 1978 thick strip (controlled-impedance/model.ts), εeff = εr.
 * The width is found by Brent root finding on the forward model (Z₀ falls monotonically with W).
 */

import { invert } from '@/core/calc/solve';
import { ETA0, striplineCap } from '../controlled-impedance/model';
import { C0, epsEffKJ, microstripStatic } from '../microstrip/model';

export { C0 };

export type LineKind = 'ms' | 'sl';

export interface PhysLine {
  /** width (m) */
  w: number;
  /** εeff used for the length (dispersive for microstrip, at f) */
  eeff: number;
  /** λg/4 at f (m) */
  quarter: number;
  /** W/H (microstrip) or W/b (stripline) */
  ratio: number;
}

/** Width range searched: 1 µm … 1 m, the width fields' limits on the microstrip page. */
export const W_LO = 1e-6;
export const W_HI = 1;

/** Z₀ of one line (microstrip: H = substrate height; stripline: H = plane-to-plane spacing b). */
export function lineZ(kind: LineKind, w: number, h: number, t: number, er: number): number {
  if (kind === 'ms') return microstripStatic(w, h, t, er).z0;
  return ETA0 / (Math.sqrt(er) * striplineCap(w, h, t));
}

/** Static εeff of one line. */
export function lineEeff(kind: LineKind, w: number, h: number, t: number, er: number, f: number): number {
  if (kind === 'sl') return er;
  const s = microstripStatic(w, h, t, er);
  return epsEffKJ(s.epsEff, er, w / h, h, f);
}

/** Width and quarter-wave length of a line of impedance z, or null when no width in 1 µm … 1 m gives it. */
export function physLine(kind: LineKind, z: number, h: number, t: number, er: number, f: number): PhysLine | null {
  if (!(z > 0) || !Number.isFinite(z)) return null;
  const r = invert((w) => lineZ(kind, w, h, t, er), z, { lo: W_LO, hi: W_HI, log: true, samples: 120 });
  if (!r.ok) return null;
  const w = r.roots[0];
  const eeff = lineEeff(kind, w, h, t, er, f);
  return { w, eeff, quarter: C0 / (4 * f * Math.sqrt(eeff)), ratio: w / h };
}
