/**
 * Fade margin ↔ outage probability for fading radio links (pure functions, dB in / probabilities out).
 *
 * The fade margin M (dB) is the local-mean received power above the receiver threshold (sensitivity).
 * x = 10^(−M/10) is the threshold as a fraction of the mean power of one branch.
 *
 *  - Rayleigh: the received power is exponential, P_out = 1 − exp(−x)
 *    (T. S. Rappaport, Wireless Communications, 2nd ed., §5.6.1, eq. 5.49 (CDF of the Rayleigh envelope);
 *    A. Goldsmith, Wireless Communications, 2005, §3.2.4 and eq. 6.46).
 *  - Rician with K-factor: the power is a scaled non-central χ² with 2 degrees of freedom; its CDF is
 *    1 − Q₁(√(2K), √(2(K+1)x)) with Q₁ the Marcum Q-function (M. K. Simon, M.-S. Alouini, Digital
 *    Communication over Fading Channels, 2nd ed., eq. 2.16 and §4.2; J. G. Proakis, Digital Communications,
 *    5th ed., §2.3-3). Evaluated here as the Poisson mixture of regularised gamma functions
 *    1 − Q₁(a, b) = Σⱼ e^(−a²/2) (a²/2)ʲ / j! · P(j+1, b²/2), which is accurate for tiny outages.
 *  - Log-normal shadowing of the local mean, standard deviation σ dB: P_out = Q(M/σ)
 *    (Rappaport §4.9.2 eq. 4.71; Goldsmith eq. 2.47).
 *  - Combination (Suzuki composite, fast fading on a shadowed local mean): the fast-fading outage averaged
 *    over the normal distribution of the shadow offset in dB (G. L. Stüber, Principles of Mobile
 *    Communication, 3rd ed., §2.4.2), by a trapezoid on a 0.2 dB grid of the local margin (outageGrid).
 *  - Diversity, L independent identically faded branches (Goldsmith §7.2.2–7.2.3; Simon & Alouini §9.2, §9.6):
 *      selection combining  P_out = P₁(x)^L;
 *      maximal-ratio        P_out = P(L, x) for Rayleigh (Erlang CDF), and for Rician the non-central χ²
 *                           with 2L degrees of freedom, Σⱼ Pois(j; LK) · P(L+j, (K+1)x).
 *    Shadowing is common to all branches (co-located antennas), so diversity does not reduce it.
 */

import { brent } from '@/core/calc/solve';

export type FastFading = 'none' | 'rayleigh' | 'rician';
export type Combining = 'sc' | 'mrc';

export interface FadingModel {
  fast: FastFading;
  /** Rician K-factor, linear (power in the steady component / power in the scattered part) */
  k: number;
  /** Log-normal shadowing standard deviation (dB); 0 = none */
  sigma: number;
  /** Number of diversity branches (1 = none) */
  branches: number;
  combining: Combining;
}

// ── special functions ───────────────────────────────────────────────────────────

/** Complementary error function (Numerical Recipes erfcc; fractional error < 1.2e-7 everywhere). */
export function erfc(x: number): number {
  const z = Math.abs(x);
  const t = 1 / (1 + 0.5 * z);
  const r =
    t *
    Math.exp(
      -z * z - 1.26551223 + t * (1.00002368 + t * (0.37409196 + t * (0.09678418 + t * (-0.18628806 + t * (0.27886807 + t * (-1.13520398 + t * (1.48851587 + t * (-0.82215223 + t * 0.17087277)))))))),
    );
  return x >= 0 ? r : 2 - r;
}

/** Gaussian tail Q(x) = P(N(0,1) > x). */
export const qfunc = (x: number) => 0.5 * erfc(x / Math.SQRT2);

/** Inverse of qfunc: the x with Q(x) = p (0 < p < 1), by bisection on the monotone Q (60 halvings → ~1e-15). */
export function qinv(p: number): number {
  if (!(p > 0 && p < 1)) return NaN;
  let lo = -40;
  let hi = 40;
  for (let i = 0; i < 200 && hi - lo > 1e-13; i++) {
    const m = 0.5 * (lo + hi);
    if (qfunc(m) > p) lo = m;
    else hi = m;
  }
  return 0.5 * (lo + hi);
}

const LOG_FACT: number[] = [0];
function logFact(n: number): number {
  for (let i = LOG_FACT.length; i <= n; i++) LOG_FACT.push(LOG_FACT[i - 1] + Math.log(i));
  return LOG_FACT[n];
}

/**
 * Regularised lower incomplete gamma P(k, z) for a whole k ≥ 1 (the Erlang CDF), accurate for tiny values:
 * the series e^(−z) Σ_{i≥k} zⁱ/i! when z is not far beyond k, else 1 − e^(−z) Σ_{i<k} zⁱ/i!.
 */
export function gammaP(k: number, z: number): number {
  if (!(z > 0)) return 0;
  if (z < k + 1 || z < 30) {
    // tail sum from i = k, in logs to avoid overflow
    let logTerm = -z + k * Math.log(z) - logFact(k);
    let sum = 0;
    for (let i = k; i < k + 2000; i++) {
      const t = Math.exp(logTerm);
      sum += t;
      if ((t < sum * 1e-17 || t === 0) && i > z) break;
      logTerm += Math.log(z) - Math.log(i + 1);
    }
    return Math.min(1, sum);
  }
  let logTerm = -z;
  let q = 0;
  for (let i = 0; i < k; i++) {
    q += Math.exp(logTerm);
    logTerm += Math.log(z) - Math.log(i + 1);
  }
  return Math.max(0, 1 - q);
}

/**
 * CDF of the sum of L independent unit-mean Rician powers (non-central χ², 2L degrees of freedom) at x:
 * Σⱼ Pois(j; λ = LK) · P(L+j, (K+1)x). Only the Poisson window λ ± 9√λ is summed (weights outside it are
 * below 1e-17 of the largest, far under any outage the page reports), and P(a, z) is stepped down from the top of the window with the stable
 * recurrence P(a, z) = P(a+1, z) + e^(−z) z^a / a!, so one evaluation costs one series plus a short loop.
 */
export function ricianSumCdf(x: number, kLin: number, L: number): number {
  if (!(x > 0)) return 0;
  const z = (kLin + 1) * x;
  const lam = L * kLin;
  if (lam === 0) return gammaP(L, z);
  // (K+1)·Σγ has mean L + λ and variance L + 2λ: far above it the CDF is 1 to double precision
  if (z > L + lam + 40 * Math.sqrt(L + 2 * lam) + 50) return 1;
  const sd = Math.sqrt(lam);
  const j0 = Math.max(0, Math.floor(lam - 9 * sd - 10));
  const j1 = Math.ceil(lam + 9 * sd + 30);
  const lz = Math.log(z);
  logFact(L + j1);
  const w = poissonWeights(lam, j0, j1);
  let P = gammaP(L + j1, z);
  // log of the gamma increment e^(−z) z^a / a!, stepped down from a = L + j1 by adding log(a) − log(z)
  let lt = -z + (L + j1) * lz - LOG_FACT[L + j1];
  let s = w[j1 - j0] * Math.min(P, 1);
  for (let j = j1 - 1; j >= j0; j--) {
    const a = L + j;
    lt += LOG_FACT[a + 1] - LOG_FACT[a] - lz; // now log(e^(−z) z^a / a!)
    if (lt > -745) P += Math.exp(lt); // P(a) = P(a+1) + e^(−z) z^a / a!
    s += w[j - j0] * Math.min(P, 1);
  }
  return Math.min(1, s);
}

// Poisson weights e^(−λ) λ^j / j! for j0…j1, cached per λ (they do not depend on the threshold)
const W_CACHE = new Map<string, Float64Array>();
function poissonWeights(lam: number, j0: number, j1: number): Float64Array {
  const key = `${lam}|${j0}|${j1}`;
  let w = W_CACHE.get(key);
  if (!w) {
    if (W_CACHE.size > 64) W_CACHE.clear();
    w = new Float64Array(j1 - j0 + 1);
    const ll = Math.log(lam);
    for (let j = j0; j <= j1; j++) {
      const lw = -lam + j * ll - LOG_FACT[j];
      w[j - j0] = lw > -745 ? Math.exp(lw) : 0;
    }
    W_CACHE.set(key, w);
  }
  return w;
}

/** Outage of the fast fading alone (unit-mean branches) at threshold ratio x, with diversity. */
export function fastOutage(x: number, m: Pick<FadingModel, 'fast' | 'k' | 'branches' | 'combining'>): number {
  if (m.fast === 'none') return x >= 1 ? 1 : 0; // a steady signal: in outage only when the mean is below threshold
  const k = m.fast === 'rician' ? m.k : 0;
  const L = Math.max(1, Math.round(m.branches));
  if (L === 1) return ricianSumCdf(x, k, 1);
  if (m.combining === 'sc') return ricianSumCdf(x, k, 1) ** L;
  return ricianSumCdf(x, k, L);
}

/**
 * Composite: the fast-fading outage f(u) of the local margin u saturates at 1 below a few dB and falls as
 * 10^(−L·u/10) above, a steep edge (very steep for high K or many branches) that Gauss–Hermite nodes (spaced
 * ≈ σ/2) cannot resolve. The page integrates f(u)·φ((u − M)/σ)/σ on a uniform u-grid (step ≤ 0.2 dB and ≤ σ/6, trapezoid), with the
 * Gaussian mass below the saturation point u_sat counted as f = 1. f is evaluated once per grid point and
 * shared by every margin asked for the same model (solver iterations, graph points).
 */
interface Grid {
  step: number;
  uSat: number;
  f: Map<number, number>;
}
const GRIDS = new Map<string, Grid>();
function gridOf(m: FadingModel): Grid {
  const key = `${m.fast}|${m.k}|${m.branches}|${m.combining}|${m.sigma}`;
  let g = GRIDS.get(key);
  if (!g) {
    if (GRIDS.size > 32) GRIDS.clear();
    const k = m.fast === 'rician' ? m.k : 0;
    const L = m.combining === 'sc' ? 1 : m.branches;
    // above z_sat = (K+1)·x_sat the CDF is 1 to double precision (see ricianSumCdf); for selection the branch CDF
    const zSat = L + L * k + 40 * Math.sqrt(L + 2 * L * k) + 50;
    g = { step: Math.min(0.2, m.sigma / 6), uSat: -10 * Math.log10(zSat / (k + 1)), f: new Map() };
    GRIDS.set(key, g);
  }
  return g;
}

function outageGrid(M: number, m: FadingModel): number {
  const g = gridOf(m);
  const sig = m.sigma;
  const lo = Math.max(M - 9 * sig, g.uSat);
  const hi = M + 9 * sig;
  const i0 = Math.ceil(lo / g.step);
  const i1 = Math.floor(hi / g.step);
  const phi = (u: number) => Math.exp(-0.5 * ((u - M) / sig) ** 2) / (sig * Math.sqrt(2 * Math.PI));
  const fAt = (i: number) => {
    let v = g.f.get(i);
    if (v === undefined) {
      v = fastOutage(10 ** (-(i * g.step) / 10), m);
      g.f.set(i, v);
    }
    return v;
  };
  let s = 0;
  for (let i = i0; i <= i1; i++) s += (i === i0 || i === i1 ? 0.5 : 1) * fAt(i) * phi(i * g.step);
  s *= g.step;
  // the part of the Gaussian below the grid start: f = 1 there when the start is the saturation point
  if (lo === g.uSat) s += qfunc((M - (i0 * g.step - 0.5 * g.step)) / sig);
  return s;
}

/** Outage probability for a fade margin M (dB) under the full model. */
export function outage(marginDb: number, m: FadingModel): number {
  if (!(m.sigma > 0)) return fastOutage(10 ** (-marginDb / 10), m);
  if (m.fast === 'none') return qfunc(marginDb / m.sigma);
  // shadow offset s ~ N(0, σ²) in dB shifts the local mean: margin to the local mean is M + s
  return Math.min(1, Math.max(0, outageGrid(marginDb, m)));
}

/** Margin range searched when solving (dB). */
export const M_LO = -150;
export const M_HI = 150;

/**
 * The fade margin (dB) whose outage equals p: Brent's method on log P_out(M) − log p, which is monotone
 * in M, over [M_LO, M_HI]. Returns null when p is outside what that range can give.
 */
export function marginFor(p: number, m: FadingModel, tol = 1e-10): number | null {
  const lg = (v: number) => Math.log(Math.max(v, 1e-300));
  const target = lg(p);
  const f = (M: number) => lg(outage(M, m)) - target;
  if (f(M_LO) < 0 || f(M_HI) > 0) return null;
  return brent(f, M_LO, M_HI, tol);
}
