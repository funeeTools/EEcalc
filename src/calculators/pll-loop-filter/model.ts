/**
 * Charge-pump PLL with a passive loop filter (pure functions, SI in / SI out).
 *
 * Filter (names on this page): from the charge-pump node, C2 to ground, R1 in series with C1 to ground, then
 * (3rd order) R3 in series to the VCO input with C3 to ground. Its transimpedance is exactly
 *   Z(s) = (1 + s T2) / (s (A0 + A1 s + A2 s²)),   T2 = R1 C1,  A0 = C1 + C2 + C3,
 *   A1 = R1 C1 (C2 + C3) + R3 C3 (C1 + C2),  A2 = R1 R3 C1 C2 C3          (A1 = R1 C1 C2, A2 = 0 for 2nd order)
 * and A0 + A1 s + A2 s² = A0 (1 + s T1)(1 + s T3). Open-loop gain, K = I_CP·K_VCO/N (K_VCO in Hz/V, the 2π of
 * K_φ = I_CP/2π and of 2π·K_VCO cancel):  G(s) = K Z(s) / s.
 *
 * Design (W. O. Keese, National Semiconductor AN-1001, 1996; D. Banerjee, PLL Performance, Simulation and Design,
 * 5th ed., 2017, passive 2nd- and 3rd-order filters, γ = 1): for loop bandwidth ω_c and phase margin φ,
 *   φ = atan(1/(ω_c T1 (1 + T31))) − atan(ω_c T1) − atan(ω_c T1 T31)  solved for T1 (closed form for T31 = 0:
 *   T1 = (sec φ − tan φ)/ω_c),  T3 = T31 T1,  T2 = 1/(ω_c² (T1 + T3)),
 *   A0 = K/ω_c² · √((1 + ω_c² T2²) / ((1 + ω_c² T1²)(1 + ω_c² T3²)))  (so |G(jω_c)| = 1 exactly),
 *   2nd order: C2 = A0 T1/T2, C1 = A0 − C2, R1 = T2/C1;
 *   3rd order (Banerjee; checked here by substituting back into A0, A1, A2, T2):
 *   C2 = A2/T2² · (1 + √(1 + T2 (T2 A0 − A1)/A2)), C3 = (−T2² C2² + T2 A1 C2 − A2 A0)/(T2² C2 − A2),
 *   C1 = A0 − C2 − C3, R1 = T2/C1, R3 = A2/(C2 C3 T2)   (Banerjee’s C1 ↔ this page’s C2, his R2 = R1).
 *
 * Lock time: the linear continuous-time loop simulated for a frequency step (exact matrix-exponential steps on the
 * circuit's state equations), compared with the second-order estimate t = −ln(tol·√(1 − ζ²)/Δf)/(ζ ω_n), ω_n = √(K/A0),
 * ζ = T2 ω_n/2 (Banerjee, lock-time chapter; Keese AN-1001).
 */

import { brent } from '@/core/calc/solve';

export interface Parts {
  r1: number;
  c1: number;
  c2: number;
  /** 0 for a 2nd-order filter */
  r3: number;
  c3: number;
}

export interface Coeffs {
  t2: number;
  a0: number;
  a1: number;
  a2: number;
}

export function coeffs(p: Parts): Coeffs {
  const third = p.r3 > 0 && p.c3 > 0;
  const c3 = third ? p.c3 : 0;
  const r3 = third ? p.r3 : 0;
  return {
    t2: p.r1 * p.c1,
    a0: p.c1 + p.c2 + c3,
    a1: p.r1 * p.c1 * (p.c2 + c3) + r3 * c3 * (p.c1 + p.c2),
    a2: p.r1 * r3 * p.c1 * p.c2 * c3,
  };
}

/** The two filter poles T1 ≥ T3 from A0 (1 + s T1)(1 + s T3) = A0 + A1 s + A2 s². */
export function poles(c: Coeffs): { t1: number; t3: number } {
  const b = c.a1 / c.a0;
  const q = c.a2 / c.a0;
  if (q === 0) return { t1: b, t3: 0 };
  const disc = Math.sqrt(Math.max(0, b * b - 4 * q));
  const t1 = (b + disc) / 2;
  // product of the roots is q: avoids the cancellation of (b − disc)/2 when T3 ≪ T1
  return { t1, t3: q / t1 };
}

/** Open-loop gain magnitude and phase (degrees) at ω. */
export function openLoop(K: number, c: Coeffs, w: number): { mag: number; phase: number } {
  // G(jω) = K (1 + jωT2) / ((jω)² (A0 − A2 ω² + j A1 ω))
  const nr = 1;
  const ni = w * c.t2;
  const dr = c.a0 - c.a2 * w * w;
  const di = c.a1 * w;
  const mag = (K * Math.hypot(nr, ni)) / (w * w * Math.hypot(dr, di));
  let ph = -180 + (Math.atan2(ni, nr) - Math.atan2(di, dr)) * (180 / Math.PI);
  if (ph > 0) ph -= 360;
  return { mag, phase: ph };
}

/** Closed-loop |T(jω)| = |G/(1 + G)| (multiply by N for output/reference). */
export function closedLoop(K: number, c: Coeffs, w: number): number {
  const gr = K;
  const gi = K * w * c.t2;
  // denominator (jω)²(A0 − A2ω² + jA1ω) = −ω²(A0 − A2ω²) − jA1ω³
  const dr = -w * w * (c.a0 - c.a2 * w * w);
  const di = -c.a1 * w * w * w;
  return Math.hypot(gr, gi) / Math.hypot(dr + gr, di + gi);
}

/** Crossover ω where |G| = 1 (|G| falls monotonically for this loop). */
export function crossover(K: number, c: Coeffs): number | null {
  const f = (lw: number) => Math.log(openLoop(K, c, Math.exp(lw)).mag);
  const lo = Math.log(2 * Math.PI * 1e-3);
  const hi = Math.log(2 * Math.PI * 1e13);
  if (!(f(lo) > 0 && f(hi) < 0)) return null;
  return Math.exp(brent(f, lo, hi, 1e-13));
}

/** Phase margin (degrees) at ω_c. */
export const phaseMargin = (K: number, c: Coeffs, wc: number): number => 180 + openLoop(K, c, wc).phase;

/** T1 for the target phase margin φ (rad) at ω_c with T3 = T31·T1 and γ = 1. */
export function designT1(wc: number, phi: number, t31: number): number {
  if (t31 === 0) return (1 / Math.cos(phi) - Math.tan(phi)) / wc;
  const pm = (t1: number) => Math.atan(1 / (wc * t1 * (1 + t31))) - Math.atan(wc * t1) - Math.atan(wc * t1 * t31) - phi;
  // pm falls from +90° − φ (T1 → 0) to −(90° + φ)… as T1 grows
  return brent(pm, 1e-9 / wc, 10 / wc, 1e-16 / wc);
}

export interface Design {
  t1: number;
  t2: number;
  t3: number;
  a0: number;
  a1: number;
  a2: number;
  parts: Parts | null;
  /** Why the 3rd-order parts do not exist (negative or complex values) */
  infeasible?: string;
}

export function design(K: number, wc: number, phi: number, third: boolean, t31: number): Design {
  const t1 = designT1(wc, phi, third ? t31 : 0);
  const t3 = third ? t31 * t1 : 0;
  const t2 = 1 / (wc * wc * (t1 + t3));
  const a0 = (K / (wc * wc)) * Math.sqrt((1 + wc * wc * t2 * t2) / ((1 + wc * wc * t1 * t1) * (1 + wc * wc * t3 * t3)));
  const a1 = a0 * (t1 + t3);
  const a2 = a0 * t1 * t3;
  const base = { t1, t2, t3, a0, a1, a2 };
  if (!third) {
    const c2 = (a0 * t1) / t2;
    const c1 = a0 - c2;
    return { ...base, parts: { r1: t2 / c1, c1, c2, r3: 0, c3: 0 } };
  }
  const rad = 1 + (t2 * (t2 * a0 - a1)) / a2;
  if (!(rad >= 0)) return { ...base, parts: null, infeasible: 'complex' };
  const c2 = (a2 / (t2 * t2)) * (1 + Math.sqrt(rad));
  const c3 = (-t2 * t2 * c2 * c2 + t2 * a1 * c2 - a2 * a0) / (t2 * t2 * c2 - a2);
  const c1 = a0 - c2 - c3;
  if (!(c1 > 0 && c2 > 0 && c3 > 0)) return { ...base, parts: null, infeasible: 'negative' };
  return { ...base, parts: { r1: t2 / c1, c1, c2, r3: a2 / (c2 * c3 * t2), c3 } };
}

/** e^M for a small dense matrix: Taylor series of M/2^s (‖M/2^s‖ ≤ 0.5) and s squarings (Moler & Van Loan, method 3). */
export function expm(M: number[][]): number[][] {
  let norm = 0;
  for (const row of M) norm = Math.max(norm, row.reduce((a, x) => a + Math.abs(x), 0));
  const sq = Math.max(0, Math.ceil(Math.log2(norm / 0.5)));
  const A = M.map((row) => row.map((x) => x / 2 ** sq));
  const mul = (X: number[][], Y: number[][]) => X.map((r) => Y[0].map((_, j) => r.reduce((a, x, k) => a + x * Y[k][j], 0)));
  let E: number[][] = A.map((r, i) => r.map((_, j) => (i === j ? 1 : 0)));
  let T = E;
  for (let k = 1; k <= 20; k++) {
    T = mul(T, A).map((r) => r.map((x) => x / k));
    E = E.map((r, i) => r.map((x, j) => x + T[i][j]));
  }
  for (let i = 0; i < sq; i++) E = mul(E, E);
  return E;
}

/**
 * Frequency step of the linear loop, from the circuit itself: states are the PFD phase error θ_e, the capacitor
 * voltages v_A (C2), v_1 (C1) and v_B (C3, 3rd order), the reference stepping so the output must move by 1 (relative):
 *   θ_e' = 2π(1 − K_VCO v_t)/N,  C2 v_A' = I_CP θ_e/2π − (v_A − v_1)/R1 − (v_A − v_B)/R3,  C1 v_1' = (v_A − v_1)/R1,
 *   C3 v_B' = (v_A − v_B)/R3,  v_t = v_B (3rd order) or v_A.
 * The affine system is advanced with its exact transition matrix e^{MΔt} (matrix exponential), which is stable for
 * any step however fast the R3–C3 pole, so Δt only sets the time resolution. Returns the relative frequency error
 * e = 1 − K_VCO v_t and the time it last leaves ±tolRel (interpolated between samples).
 */
export function stepResponse(p: Parts, icp: number, kvco: number, nDiv: number, wc: number, tolRel: number): { t: number[]; e: number[]; lock: number | null; tEnd: number } {
  const third = p.r3 > 0 && p.c3 > 0;
  const n = third ? 4 : 3;
  // M = [[A, b], [0, 0]] acting on [θ_e, v_A, v_1, (v_B), 1]
  const M: number[][] = Array.from({ length: n + 1 }, () => new Array(n + 1).fill(0));
  const vt = third ? 3 : 1;
  M[0][vt] = (-2 * Math.PI * kvco) / nDiv;
  M[0][n] = (2 * Math.PI) / nDiv;
  M[1][0] = icp / (2 * Math.PI * p.c2);
  M[1][1] = -1 / (p.r1 * p.c2) - (third ? 1 / (p.r3 * p.c2) : 0);
  M[1][2] = 1 / (p.r1 * p.c2);
  M[2][1] = 1 / (p.r1 * p.c1);
  M[2][2] = -1 / (p.r1 * p.c1);
  if (third) {
    M[1][3] = 1 / (p.r3 * p.c2);
    M[3][1] = 1 / (p.r3 * p.c3);
    M[3][3] = -1 / (p.r3 * p.c3);
  }
  const tEnd = 200 / wc;
  const steps = 8000;
  const dt = tEnd / steps;
  const Phi = expm(M.map((r) => r.map((x) => x * dt)));
  let x = new Array(n + 1).fill(0);
  x[n] = 1;
  const ts: number[] = [0];
  const es: number[] = [1];
  let lock: number | null = 0;
  let prevE = 1;
  const every = 10;
  for (let k = 1; k <= steps; k++) {
    x = Phi.map((r) => r.reduce((a, v, j) => a + v * x[j], 0));
    const e = 1 - kvco * x[vt];
    // an unstable loop grows without bound: stop, it never locks
    if (!(Math.abs(e) < 1e3)) {
      lock = null;
      break;
    }
    if (Math.abs(e) > tolRel) lock = k * dt;
    else if (Math.abs(prevE) > tolRel && lock != null) {
      // interpolate the exit through the band edge (|e| falls from above tol to below it)
      const f = (Math.abs(prevE) - tolRel) / (Math.abs(prevE) - Math.abs(e));
      lock = (k - 1 + f) * dt;
    }
    prevE = e;
    if (k % every === 0) {
      ts.push(k * dt);
      es.push(e);
    }
  }
  // still outside the band near the end: not settled within the simulated time
  if (lock != null && lock > 0.9 * tEnd) lock = null;
  return { t: ts, e: es, lock, tEnd };
}
