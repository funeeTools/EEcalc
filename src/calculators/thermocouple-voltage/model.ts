/**
 * Thermocouple voltage — equations only (t in °C, E in mV), DOM-free.
 *
 * Sources:
 * - NIST ITS-90 thermocouple database (SRD 60, NIST Monograph 175): reference functions E(t) and approximate
 *   inverse functions t(E), coefficients generated into nist.ts from the NIST download file and checked against
 *   every entry of NIST's printed 1 °C tables (types B, E, J, K, N, R, S, T: all within the 0.0005 mV rounding).
 *   The same coefficients are IEC 60584-1:2013 Tables 2–11 (µV units there).
 * - Cold-junction compensation: the loop voltage is E(t_hot) − E(t_cj) (law of intermediate temperatures), so
 *   t_hot = E⁻¹(V + E(t_cj)).
 * - Tolerances: IEC 60584-1:2013 Table 12 as reproduced by a cable manufacturer's data sheet (classes 1–3,
 *   ±max(fixed, k·|t|) over stated ranges). The standard's own table was not available; see NOTES.md.
 */

import { NIST, type TcType } from './nist';

export type { TcType } from './nist';
export const TYPES: TcType[] = ['K', 'J', 'T', 'E', 'N', 'R', 'S', 'B'];

/** Leg alloys (positive / negative), IEC 60584-1 designations. */
export const LEGS: Record<TcType, [string, string]> = {
  B: ['Pt-30%Rh', 'Pt-6%Rh'],
  E: ['NiCr', 'CuNi'],
  J: ['Fe', 'CuNi'],
  K: ['NiCr', 'NiAl'],
  N: ['NiCrSi', 'NiSi'],
  R: ['Pt-13%Rh', 'Pt'],
  S: ['Pt-10%Rh', 'Pt'],
  T: ['Cu', 'CuNi'],
};

export const tRange = (ty: TcType): [number, number] => [NIST[ty].ref[0].lo, NIST[ty].ref[NIST[ty].ref.length - 1].hi];

function refRange(ty: TcType, t: number) {
  const rs = NIST[ty].ref;
  return rs.find((r) => t >= r.lo && t <= r.hi) ?? (t < rs[0].lo ? rs[0] : rs[rs.length - 1]);
}

/** Reference function E(t), mV (t in °C; extrapolates the end polynomial outside the range). */
export function emf(ty: TcType, t: number): number {
  const r = refRange(ty, t);
  let e = 0;
  for (let i = r.c.length - 1; i >= 0; i--) e = e * t + r.c[i];
  const x = NIST[ty].exp;
  if (x && t > 0) e += x[0] * Math.exp(x[1] * (t - x[2]) * (t - x[2]));
  return e;
}

/** Seebeck coefficient dE/dt, mV/°C (analytic derivative of the reference function). */
export function seebeck(ty: TcType, t: number): number {
  const r = refRange(ty, t);
  let d = 0;
  for (let i = r.c.length - 1; i >= 1; i--) d = d * t + i * r.c[i];
  const x = NIST[ty].exp;
  if (x && t > 0) d += x[0] * Math.exp(x[1] * (t - x[2]) * (t - x[2])) * 2 * x[1] * (t - x[2]);
  return d;
}

/**
 * Type B's E(t) falls from 0 °C to a minimum near 21 °C, then rises: below about 42 °C E⁻¹ is two-valued and the
 * inverse returns the upper branch. The mode-switch harness flags a round trip from a typed hot junction below
 * 21 °C (e.g. 4.5 °C → 37.6 °C): that is this physics, warned about on the page, not a bug.
 */
export const B_MIN_T = (() => {
  let lo = 0;
  let hi = 60;
  for (let i = 0; i < 80; i++) {
    const m = (lo + hi) / 2;
    if (seebeck('B', m) < 0) lo = m;
    else hi = m;
  }
  return (lo + hi) / 2;
})();

/** Lowest temperature from which E(t) is single-valued (the range start, or type B's minimum). */
export const tInvLo = (ty: TcType): number => (ty === 'B' ? B_MIN_T : tRange(ty)[0]);

/** NIST's approximate inverse polynomial, °C, or null outside its voltage ranges. */
export function nistInverse(ty: TcType, e: number): { t: number; err: [number, number] } | null {
  const r = NIST[ty].inv.find((q) => e >= q.vlo && e <= q.vhi);
  if (!r) return null;
  let t = 0;
  for (let i = r.d.length - 1; i >= 0; i--) t = t * e + r.d[i];
  return { t, err: r.err };
}

/**
 * Exact inverse of the reference function, °C: Newton's method from NIST's inverse polynomial (or the bracket
 * midpoint), kept inside a shrinking bisection bracket on the single-valued range. Returns null outside it.
 */
export function tOfE(ty: TcType, e: number): number | null {
  let lo = tInvLo(ty);
  let hi = tRange(ty)[1];
  const eLo = emf(ty, lo);
  const eHi = emf(ty, hi);
  // a voltage computed from a range-end temperature may miss the end by a rounding error: accept it
  const tol = 1e-9 * Math.max(1, Math.abs(eLo), Math.abs(eHi));
  if (!(e >= eLo - tol && e <= eHi + tol)) return null;
  if (e <= eLo) return lo;
  if (e >= eHi) return hi;
  const g = nistInverse(ty, e);
  let t = g && g.t > lo && g.t < hi ? g.t : (lo + hi) / 2;
  for (let i = 0; i < 200; i++) {
    const f = emf(ty, t) - e;
    if (f === 0) return t;
    if (f > 0) hi = t;
    else lo = t;
    const d = seebeck(ty, t);
    let tn = t - f / d;
    if (!(tn > lo && tn < hi) || !Number.isFinite(tn)) tn = (lo + hi) / 2;
    if (Math.abs(tn - t) < 1e-12 * Math.max(1, Math.abs(t)) || hi - lo < 1e-12) return tn;
    t = tn;
  }
  return t;
}

export type TolClass = '1' | '2' | '3';
interface TolSpec {
  lo: number;
  hi: number;
  fixed: number;
  k: number;
  /** R and S class 1: ±1 °C to 1100 °C, then ±[1 + 0.003(t − 1100)] */
  rs?: boolean;
}

/** IEC 60584-1 tolerance classes: ±max(fixed, k·|t|) °C on [lo, hi]. */
export const TOL: Record<TcType, Partial<Record<TolClass, TolSpec>>> = {
  T: { 1: { lo: -40, hi: 350, fixed: 0.5, k: 0.004 }, 2: { lo: -40, hi: 350, fixed: 1, k: 0.0075 }, 3: { lo: -200, hi: 40, fixed: 1, k: 0.015 } },
  J: { 1: { lo: -40, hi: 750, fixed: 1.5, k: 0.004 }, 2: { lo: -40, hi: 750, fixed: 2.5, k: 0.0075 } },
  K: { 1: { lo: -40, hi: 1000, fixed: 1.5, k: 0.004 }, 2: { lo: -40, hi: 1200, fixed: 2.5, k: 0.0075 }, 3: { lo: -200, hi: 40, fixed: 2.5, k: 0.015 } },
  N: { 1: { lo: -40, hi: 1000, fixed: 1.5, k: 0.004 }, 2: { lo: -40, hi: 1200, fixed: 2.5, k: 0.0075 }, 3: { lo: -200, hi: 40, fixed: 2.5, k: 0.015 } },
  E: { 1: { lo: -40, hi: 800, fixed: 1.5, k: 0.004 }, 2: { lo: -40, hi: 900, fixed: 2.5, k: 0.0075 }, 3: { lo: -200, hi: 40, fixed: 2.5, k: 0.015 } },
  R: { 1: { lo: 0, hi: 1600, fixed: 1, k: 0, rs: true }, 2: { lo: 0, hi: 1600, fixed: 1.5, k: 0.0025 } },
  S: { 1: { lo: 0, hi: 1600, fixed: 1, k: 0, rs: true }, 2: { lo: 0, hi: 1600, fixed: 1.5, k: 0.0025 } },
  B: { 2: { lo: 600, hi: 1700, fixed: 1.5, k: 0.0025 }, 3: { lo: 600, hi: 1700, fixed: 4, k: 0.005 } },
};

/** Tolerance ±°C at t, or null when the class is not defined for this type or t is outside its range. */
export function tolerance(ty: TcType, cls: TolClass, t: number): number | null {
  const s = TOL[ty][cls];
  if (!s || t < s.lo || t > s.hi) return null;
  if (s.rs) return t <= 1100 ? 1 : 1 + 0.003 * (t - 1100);
  return Math.max(s.fixed, s.k * Math.abs(t));
}
