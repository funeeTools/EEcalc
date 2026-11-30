/**
 * Motor winding temperature — two-body thermal network (pure, SI in/out; temperatures in °C).
 *
 *   winding (C_w) ──R_th1── housing/stator (C_s) ──R_th2── ambient
 *   C_w·dT_w/dt = P_Cu(T_w) − (T_w − T_s)/R_th1
 *   C_s·dT_s/dt = (T_w − T_s)/R_th1 − (T_s − T_a)/R_th2 + P_o
 * with the data-sheet time constants τ_w = C_w·R_th1 and τ_s = C_s·R_th2 (maxon catalogue "thermal data" and the
 * maxon formulae for the thermal model; Faulhaber data sheets give R_th1, R_th2, τ_w1, τ_w2 the same way).
 * Copper loss rises with temperature: P_Cu = k·I²·R(T_w), R(T) = R₂₅·[1 + α₂₀(T − 20)]/[1 + 5·α₂₀],
 * α₂₀ = 0.00393 /K (IEC 60028); k = 1 for a DC-equivalent / block current with the phase-to-phase resistance,
 * 1.5 for a sinusoidal phase current (rms). P_Cu is affine in T_w, so the network is linear: x' = A·x + u, solved
 * exactly per constant-current segment with the 2×2 matrix exponential (real eigenvalues, since A = C⁻¹·G with G
 * symmetric). Steady state: T_w = (T_a + R_th2·P_o + R_th·a)/(1 − R_th·b), R_th = R_th1 + R_th2, P_Cu = a + b·T_w;
 * thermal runaway when R_th·b ≥ 1. A periodic on/off load has the exact cycle-periodic solution
 * x₀ = (I − Φ_off·Φ_on)⁻¹·c (Incropera, Fundamentals of Heat and Mass Transfer, lumped-capacitance method).
 */

import { ALPHA_CU } from '../dc-motor-speed/model';

export type Vec = [number, number];
export type Mat = [[number, number], [number, number]];

export interface ThermalParams {
  /** resistance at 25 °C, Ω */
  r25: number;
  /** current convention factor: 1 block / DC-equivalent, 1.5 sinusoidal rms */
  kc: number;
  rth1: number;
  rth2: number;
  tauW: number;
  tauS: number;
  ta: number;
  /** other losses entering the housing node (iron, friction), W */
  po: number;
}

/** Copper loss as a + b·T_w at current i. */
export function lossCoeffs(m: ThermalParams, i: number): { a: number; b: number } {
  const g = (m.kc * i * i * m.r25) / (1 + 5 * ALPHA_CU);
  return { a: g * (1 - 20 * ALPHA_CU), b: g * ALPHA_CU };
}

export const copperLoss = (m: ThermalParams, i: number, tw: number): number => {
  const { a, b } = lossCoeffs(m, i);
  return a + b * tw;
};

/** Steady state at a constant current; null when the winding runs away. */
export function steady(m: ThermalParams, i: number): { tw: number; ts: number; p: number } | null {
  const { a, b } = lossCoeffs(m, i);
  const rt = m.rth1 + m.rth2;
  if (rt * b >= 1) return null;
  const tw = (m.ta + m.rth2 * m.po + rt * a) / (1 - rt * b);
  const p = a + b * tw;
  return { tw, ts: m.ta + m.rth2 * (p + m.po), p };
}

/** Largest constant current whose steady state is tw (exact): k·I²·R(tw) = (tw − T_a − R_th2·P_o)/R_th. */
export function currentFor(m: ThermalParams, tw: number): number | null {
  const pAllowed = (tw - m.ta - m.rth2 * m.po) / (m.rth1 + m.rth2);
  if (!(pAllowed > 0)) return null;
  const r = (m.r25 * (1 + ALPHA_CU * (tw - 20))) / (1 + 5 * ALPHA_CU);
  return Math.sqrt(pAllowed / (m.kc * r));
}

/** Network matrices for a constant current: x' = A·x + u. */
export function system(m: ThermalParams, i: number): { A: Mat; u: Vec } {
  const { a, b } = lossCoeffs(m, i);
  const cw = m.tauW / m.rth1;
  const cs = m.tauS / m.rth2;
  return {
    A: [[(b - 1 / m.rth1) / cw, 1 / (m.rth1 * cw)], [1 / (m.rth1 * cs), -(1 / m.rth1 + 1 / m.rth2) / cs]],
    u: [a / cw, (m.ta / m.rth2 + m.po) / cs],
  };
}

export const eig = (A: Mat): [number, number] => {
  const tr = A[0][0] + A[1][1];
  const det = A[0][0] * A[1][1] - A[0][1] * A[1][0];
  const d = Math.sqrt(Math.max(0, (tr * tr) / 4 - det));
  return [tr / 2 + d, tr / 2 - d];
};

/** e^{A·t} for a 2×2 matrix with real eigenvalues. */
export function expm(A: Mat, t: number): Mat {
  const [l1, l2] = eig(A);
  const I: Mat = [[1, 0], [0, 1]];
  const comb = (p: number, q: number): Mat => [[p * I[0][0] + q * A[0][0], q * A[0][1]], [q * A[1][0], p * I[1][1] + q * A[1][1]]];
  if (Math.abs(l1 - l2) > 1e-9 * Math.max(Math.abs(l1), Math.abs(l2), 1e-300)) {
    const e1 = Math.exp(l1 * t);
    const e2 = Math.exp(l2 * t);
    return comb((l1 * e2 - l2 * e1) / (l1 - l2), (e1 - e2) / (l1 - l2));
  }
  const e = Math.exp(l1 * t);
  return comb(e * (1 - l1 * t), e * t);
}

const mv = (M: Mat, v: Vec): Vec => [M[0][0] * v[0] + M[0][1] * v[1], M[1][0] * v[0] + M[1][1] * v[1]];
const mm = (P: Mat, Q: Mat): Mat => [
  [P[0][0] * Q[0][0] + P[0][1] * Q[1][0], P[0][0] * Q[0][1] + P[0][1] * Q[1][1]],
  [P[1][0] * Q[0][0] + P[1][1] * Q[1][0], P[1][0] * Q[0][1] + P[1][1] * Q[1][1]],
];
const solve2 = (M: Mat, v: Vec): Vec | null => {
  const det = M[0][0] * M[1][1] - M[0][1] * M[1][0];
  if (!(Math.abs(det) > 1e-300)) return null;
  return [(v[0] * M[1][1] - M[0][1] * v[1]) / det, (M[0][0] * v[1] - v[0] * M[1][0]) / det];
};

/** One constant-current segment: equilibrium and propagator; state after time t from x. */
export interface Segment {
  xEq: Vec;
  A: Mat;
  at: (x: Vec, t: number) => Vec;
}
export function segment(m: ThermalParams, i: number): Segment | null {
  const { A, u } = system(m, i);
  const xEq = solve2(A, [-u[0], -u[1]]);
  if (!xEq) return null;
  return {
    xEq,
    A,
    at: (x, t) => {
      const E = expm(A, t);
      const d = mv(E, [x[0] - xEq[0], x[1] - xEq[1]]);
      return [xEq[0] + d[0], xEq[1] + d[1]];
    },
  };
}

export interface Periodic {
  /** state at the start of the on-time */
  x0: Vec;
  /** state at the end of the on-time */
  x1: Vec;
  /** highest and lowest winding temperature over the cycle, and the cycle mean */
  peak: number;
  trough: number;
  mean: number;
}

/** Cycle-periodic solution of an on/off load (null when no periodic state exists: runaway). */
export function periodic(m: ThermalParams, iOn: number, tOn: number, iOff: number, tOff: number): Periodic | null {
  const on = segment(m, iOn);
  const off = segment(m, iOff);
  if (!on || !off) return null;
  const Pon = expm(on.A, tOn);
  const Poff = expm(off.A, tOff);
  const M = mm(Poff, Pon);
  // a periodic state needs every mode to decay over a cycle
  const [l1, l2] = eig(M);
  if (!(Math.abs(l1) < 1 && Math.abs(l2) < 1)) return null;
  // x = xEq_off + Poff·(xEq_on + Pon·(x − xEq_on) − xEq_off)  →  (I − M)·x = c
  const y = mv(Pon, on.xEq);
  const c0: Vec = [on.xEq[0] - y[0] - off.xEq[0], on.xEq[1] - y[1] - off.xEq[1]];
  const c1 = mv(Poff, c0);
  const c: Vec = [off.xEq[0] + c1[0], off.xEq[1] + c1[1]];
  const x0 = solve2([[1 - M[0][0], -M[0][1]], [-M[1][0], 1 - M[1][1]]], c);
  if (!x0) return null;
  const x1 = on.at(x0, tOn);
  // sample the cycle for the extremes and the mean (both segments are sums of two exponentials)
  const N = 200;
  let peak = -Infinity;
  let trough = Infinity;
  let sum = 0;
  for (let k = 0; k <= N; k++) {
    const t1 = on.at(x0, (tOn * k) / N)[0];
    const t2 = off.at(x1, (tOff * k) / N)[0];
    peak = Math.max(peak, t1, t2);
    trough = Math.min(trough, t1, t2);
    if (k < N) sum += t1 * tOn + t2 * tOff;
  }
  return { x0, x1, peak, trough, mean: sum / N / (tOn + tOff) };
}

/** Time from x0 until the winding reaches tLim at a constant current, or null if it never does. */
export function timeTo(m: ThermalParams, i: number, x0: Vec, tLim: number): number | null {
  const seg = segment(m, i);
  if (!seg) return null;
  if (x0[0] >= tLim) return 0;
  const f = (t: number) => seg.at(x0, t)[0] - tLim;
  let hi = Math.min(m.tauW, m.tauS) / 4;
  const cap = 50 * Math.max(m.tauW, m.tauS);
  while (f(hi) < 0) {
    if (hi > cap) return null;
    hi *= 2;
  }
  let lo = 0;
  for (let k = 0; k < 200 && hi - lo > 1e-12 * hi; k++) {
    const mid = (lo + hi) / 2;
    if (f(mid) < 0) lo = mid;
    else hi = mid;
  }
  return (lo + hi) / 2;
}
