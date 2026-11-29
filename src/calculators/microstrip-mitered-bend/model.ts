/**
 * Microstrip 90° bend — pure model (no DOM, SI in/out).
 *
 * Optimum miter: R. J. P. Douville, D. S. James, "Experimental Study of Symmetric Microstrip Bends and Their
 * Compensation", IEEE Trans. MTT-26(3), Mar. 1978, pp. 175–182:
 *   M = 52 + 65·exp(−1.35·W/h)  (percent),  for W/h ≥ 0.25 and εr ≤ 25,
 * M being the cut x as a fraction of the corner diagonal d = W√2 (outer corner to inner corner). Their measured
 * range was 0.25 ≤ W/h ≤ 2.75 and 2.5 ≤ εr ≤ 25; within about ±4 % of M the bend VSWR stays below 1.1. The
 * fit does not depend on εr. Cut geometry: x = M·d from the outer corner along the diagonal; the cut meets
 * each outer edge a = x√2 from the corner; d − x of the diagonal is left between the cut and the inner corner.
 *
 * Bend equivalent circuits (T: series L in each arm, shunt C) for the unmitered and the 50 %-mitered 90°
 * bend, as given in the Qucs technical documentation (§ microstrip corner, eqs. 11.84–11.87, attributed there
 * to Kirschning, Jansen & Koster; stated 0.2 ≤ W/h ≤ 6, 2.36 ≤ εr ≤ 10.4, about 0.3 %; qucsator's mscorner.cpp checks f·h ≤ 12 MHz·m), with W, h in
 * metres:
 *   unmitered:  C = W·[(10.35εr + 2.5)·W/h + (2.6εr + 5.64)] pF,   L = 220h·[1 − 1.35·exp(−0.18·(W/h)^1.39)] nH
 *   50 % miter: C = W·[(3.93εr + 0.62)·W/h + (7.6εr + 3.80)] pF,   L = 440h·[1 − 1.062·exp(−0.177·(W/h)^0.947)] nH
 * Line impedance and width: Hammerstad & Jensen (microstrip/model.ts, imported read-only).
 */

import { type Cx, abs, add, cx, div, mul, sub } from '../wilkinson-power-divider/network';

/** Optimum miter fraction (0…1.17) for W/h. */
export const optimumMiter = (wh: number) => (52 + 65 * Math.exp(-1.35 * wh)) / 100;

/** W/h at which the fit gives M = 1 (the cut would reach the inner corner): 65·e^(−1.35u) = 48. */
export const WH_M100 = Math.log(65 / 48) / 1.35;

export interface MiterGeom {
  m: number;
  d: number;
  x: number;
  a: number;
  rest: number;
  /** length of the cut edge, 2x */
  cut: number;
}

export function miterGeometry(w: number, m: number): MiterGeom {
  const d = w * Math.SQRT2;
  const x = m * d;
  return { m, d, x, a: x * Math.SQRT2, rest: d - x, cut: 2 * x };
}

export interface BendLC {
  c: number;
  l: number;
}

/** Equivalent T of a 90° bend (SI: F, H). */
export function bendLC(w: number, h: number, er: number, mitered: boolean): BendLC {
  const u = w / h;
  if (mitered) return { c: w * ((3.93 * er + 0.62) * u + (7.6 * er + 3.8)) * 1e-12, l: 440 * h * (1 - 1.062 * Math.exp(-0.177 * u ** 0.947)) * 1e-9 };
  return { c: w * ((10.35 * er + 2.5) * u + (2.6 * er + 5.64)) * 1e-12, l: 220 * h * (1 - 1.35 * Math.exp(-0.18 * u ** 1.39)) * 1e-9 };
}

/**
 * S₁₁ of the T (series jωL, shunt C, series jωL) between two lines of impedance z0:
 * Z_in = jωL + [1/(jωC) ∥ (jωL + z0)], Γ = (Z_in − z0)/(Z_in + z0).
 */
export function bendS11(lc: BendLC, z0: number, f: number): Cx {
  const w = 2 * Math.PI * f;
  const zl = cx(0, w * lc.l);
  const zc = cx(0, -1 / (w * lc.c));
  const branch = add(zl, cx(z0));
  const par = div(mul(zc, branch), add(zc, branch));
  const zin = add(zl, par);
  return div(sub(zin, cx(z0)), add(zin, cx(z0)));
}

export const rlDb = (g: Cx) => -20 * Math.log10(Math.max(abs(g), 1e-12));

/** Validity limits */
export const DJ = { whMin: 0.25, whMeasMax: 2.75, erMin: 2.5, erMax: 25 };
/** Fit limits as documented by Qucs; the frequency limit is the one qucsator's mscorner.cpp checks, f·h ≤ 12 MHz·m. */
export const KJK = { whMin: 0.2, whMax: 6, erMin: 2.36, erMax: 10.4, fhMax: 12e6 };
/** W/h below which the fitted series L turns negative: 1.35·e^(−0.18u^1.39) = 1 (unmitered), 1.062·e^(−0.177u^0.947) = 1 (50 %). */
export const WH_LNEG = { un: (Math.log(1.35) / 0.18) ** (1 / 1.39), mi: (Math.log(1.062) / 0.177) ** (1 / 0.947) };
