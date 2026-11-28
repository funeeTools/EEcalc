/**
 * EMI filter LC — pure model (no DOM, SI in/out).
 *
 * One low-pass section between a resistive source R_s and load R_l, built from series inductors and shunt
 * capacitors with their parasitics, solved exactly with ABCD (chain) matrices:
 *   series Z → [1 Z; 0 1],  shunt Y → [1 0; Y 1]   (Pozar, Microwave Engineering, 4th ed., §4.4).
 *
 * Insertion loss (CISPR 17 definition: load voltage without the filter over load voltage with it):
 *   IL = 20·log₁₀ | (A·R_l + B + C·R_s·R_l + D·R_s) / (R_s + R_l) |
 *
 * Parts:
 *   inductor   Z_L = (R_dc + jωL) ∥ 1/(jωC_p)        (winding capacitance C_p sets its self-resonance)
 *   capacitor  Z_C = ESR + jω·ESL + 1/(jωC)
 *   damping    Z_d = R_d + 1/(jωC_d), across the load-side (or only) capacitor
 *
 * Parallel R_d–C_d damping (Middlebrook; R. W. Erickson, D. Maksimović, Fundamentals of Power Electronics,
 * 2nd ed., Kluwer 2001, §10.4.1), with R₀ = √(L/C), n = C_d/C, for the filter output impedance with the source
 * shorted:
 *   optimum R_d = R₀·√[ (2+n)(4+3n) / (2n²(4+n)) ]
 *   peak ‖Z_o‖  = R₀·√(2(2+n)) / n,   at f_m = f₀·√(2/(2+n))
 * (both checked numerically in this project by a minimax search over R_d; see NOTES.md).
 */

import { type Abcd, type Cx, abcdMul, abcdSeries, abcdShunt, abs, add, cx, div, inv, mul, scale } from '@/core/math/complex';

export type Topo = 'lc' | 'cl' | 'pi' | 't';

export interface LcParts {
  topo: Topo;
  /** inductance of each inductor (H) */
  l: number;
  /** capacitance of each capacitor (F) */
  c: number;
  /** inductor DC resistance (Ω) */
  rdc: number;
  /** inductor winding capacitance (F), 0 = none */
  cp: number;
  /** capacitor ESR (Ω) and ESL (H) */
  esr: number;
  esl: number;
  /** damping leg across the load-side capacitor: null = none */
  damp: { rd: number; cd: number } | null;
}

const W = (f: number) => 2 * Math.PI * f;

export function zInductor(p: LcParts, f: number): Cx {
  const zs = cx(p.rdc, W(f) * p.l);
  if (!(p.cp > 0)) return zs;
  // (R + jωL) ∥ 1/(jωC_p) = Z / (1 + jωC_p·Z)
  return div(zs, add(cx(1), mul(cx(0, W(f) * p.cp), zs)));
}

export function zCapacitor(c: number, esr: number, esl: number, f: number): Cx {
  return cx(esr, W(f) * esl - 1 / (W(f) * c));
}

/** Admittance of the shunt branch at the load-side capacitor (capacitor plus damping leg). */
function yShunt(p: LcParts, f: number, damped: boolean): Cx {
  let y = inv(zCapacitor(p.c, p.esr, p.esl, f));
  if (damped && p.damp) y = add(y, inv(cx(p.damp.rd, -1 / (W(f) * p.damp.cd))));
  return y;
}

/** ABCD matrix of the filter, source side first. */
export function abcd(p: LcParts, f: number): Abcd {
  const zl = abcdSeries(zInductor(p, f));
  const cPlain = abcdShunt(yShunt(p, f, false));
  const cLoad = abcdShunt(yShunt(p, f, true));
  switch (p.topo) {
    case 'lc':
      return abcdMul(zl, cLoad);
    case 'cl':
      // the only capacitor is on the source side; the damping leg sits across it
      return abcdMul(cLoad, zl);
    case 'pi':
      return abcdMul(abcdMul(cPlain, zl), cLoad);
    case 't':
      return abcdMul(abcdMul(zl, cLoad), zl);
  }
}

/** CISPR 17 insertion loss (dB) between resistive source rs and load rl. */
export function insertionLoss(p: LcParts, f: number, rs: number, rl: number): number {
  const [a, b, c, d] = abcd(p, f);
  const den = add(add(scale(a, rl), b), add(scale(c, rs * rl), scale(d, rs)));
  return 20 * Math.log10(abs(den) / (rs + rl));
}

/**
 * Output impedance seen from the load terminals looking back into the filter, with the source impedance rs
 * in place (rs = 0: stiff source). Z_o = (D·R_s + B)/(C·R_s + A) for a two-port driven from R_s.
 */
export function outputImpedance(p: LcParts, f: number, rs: number): Cx {
  const [a, b, c, d] = abcd(p, f);
  return div(add(scale(d, rs), b), add(scale(c, rs), a));
}

export const f0Of = (l: number, c: number) => 1 / (2 * Math.PI * Math.sqrt(l * c));
export const r0Of = (l: number, c: number) => Math.sqrt(l / c);

/** Erickson §10.4.1: optimum damping resistance for C_d = n·C. */
export const rdOptimum = (r0: number, n: number) => r0 * Math.sqrt(((2 + n) * (4 + 3 * n)) / (2 * n * n * (4 + n)));
/** Erickson §10.4.1: peak output impedance with the optimum R_d. */
export const zPeakOptimum = (r0: number, n: number) => (r0 * Math.sqrt(2 * (2 + n))) / n;
/** Inverse of zPeakOptimum: the C_d/C ratio that keeps the peak output impedance at zMax (zMax > 0). */
export function nForPeak(r0: number, zMax: number): number {
  const a = (zMax / r0) ** 2;
  return (1 + Math.sqrt(1 + 4 * a)) / a;
}

/**
 * Q of the ideal two-element sections (lossless parts) between rs and rl, from the second-order denominator:
 *   L facing the source: s²LCR_l + s(L + R_sR_lC) + R_s + R_l
 *   C facing the source: s²LCR_s + s(L + R_sR_lC) + R_s + R_l
 */
export function qIdeal(topo: Topo, l: number, c: number, rs: number, rl: number): number | null {
  if (topo !== 'lc' && topo !== 'cl') return null;
  const r = topo === 'lc' ? rl : rs;
  return Math.sqrt(l * c * r * (rs + rl)) / (l + rs * rl * c);
}

export function logspace(a: number, b: number, n: number): number[] {
  return Array.from({ length: n }, (_, i) => a * (b / a) ** (i / (n - 1)));
}

/** Largest gain (−IL, dB) above the DC value on a log sweep, refined by golden-section search. */
export function peakGain(fn: (f: number) => number, lo: number, hi: number, n = 400): { f: number; db: number } {
  const fs = logspace(lo, hi, n);
  let k = 0;
  let best = -Infinity;
  fs.forEach((f, i) => {
    const v = fn(f);
    if (v > best) {
      best = v;
      k = i;
    }
  });
  let a = Math.log(fs[Math.max(0, k - 1)]);
  let b = Math.log(fs[Math.min(fs.length - 1, k + 1)]);
  const g = (Math.sqrt(5) - 1) / 2;
  for (let i = 0; i < 60; i++) {
    const c = b - g * (b - a);
    const d = a + g * (b - a);
    if (fn(Math.exp(c)) > fn(Math.exp(d))) b = d;
    else a = c;
  }
  const fm = Math.exp((a + b) / 2);
  const v = fn(fm);
  return v >= best ? { f: fm, db: v } : { f: fs[k], db: best };
}
