/**
 * Bit and symbol error rates of uncoded modulations in AWGN with ideal synchronisation (pure functions).
 * γ_b = E_b/N₀, γ_s = E_s/N₀ = k γ_b (linear), k = log₂ M bits per symbol, Q(x) = ½ erfc(x/√2).
 *
 *  BPSK, QPSK (Gray)       P_b = Q(√(2γ_b))                                   exact
 *  QPSK symbol error       P_s = 2Q(√γ_s) − Q²(√γ_s)                         exact
 *  M-PSK symbol error      P_s = (1/π) ∫₀^{(M−1)π/M} exp(−γ_s sin²(π/M)/sin²φ) dφ   exact (Craig 1991)
 *  M-PSK bit error (Gray)  P_b = (1/k) Σ_j P(sector j) · d_j                  exact: sector probabilities from
 *                          P(ψ < θ < π) = (1/2π) ∫₀^{π−ψ} exp(−γ_s sin²ψ / sin²φ) dφ  (Pawula, Rice & Roberts 1982),
 *                          d_j the mean Hamming distance of the binary-reflected Gray code between symbols j apart
 *  Square M-QAM symbol     P_s = 1 − (1 − P_√M)², P_√M = 2(1 − 1/√M) Q(√(3γ_s/(M−1)))   exact
 *  Square M-QAM bit (Gray) exact: each rail is a Gray-coded √M-PAM; the bit errors are summed over the Gaussian
 *                          interval probabilities (equivalent to the closed form of Cho & Yoon 2002)
 *  Cross / rectangular QAM P_s ≤ 1 − (1 − 2Q(√(3γ_s/(M−1))))²  upper bound; P_b ≈ P_s/k (Gray, high SNR)
 *  BFSK coherent           P_b = Q(√γ_b)                                       exact (orthogonal tones)
 *  BFSK non-coherent       P_b = ½ exp(−γ_b/2)                                exact
 *  DBPSK                   P_b = ½ exp(−γ_b)                                  exact
 *  OOK coherent            P_b = Q(√γ_b)  (E_b the mean energy per bit)       exact
 *  OOK non-coherent        P_b = ½[exp(−b²/2) + 1 − Q₁(a, b)], a = 2√γ_b, optimum threshold b from
 *                          I₀(ab) = exp(a²/2)  — exact, by numerical integration of the Rician density
 *
 * J. G. Proakis & M. Salehi, Digital Communications, 5th ed. (2008), §4.3 (PSK, QAM), §4.5 (orthogonal FSK),
 * §4.6 (non-coherent, DPSK); B. Sklar, Digital Communications, 2nd ed. (2001), §4.7–4.9, §9.4 (bandwidth
 * efficiency plane); J. W. Craig, MILCOM 1991; R. F. Pawula, S. O. Rice, J. H. Roberts, IEEE Trans. Commun. 30(8),
 * 1982; K. Cho & D. Yoon, IEEE Trans. Commun. 50(7), 2002. Shannon: E_b/N₀ ≥ (2^η − 1)/η, → ln 2 (−1.59 dB) as
 * η → 0 (C. E. Shannon 1948; Proakis & Salehi §6.5).
 */

import { erfc } from '@/calculators/clock-jitter/model';
import { brent } from '@/core/calc/solve';

export type Mod = 'bpsk' | 'qpsk' | 'mpsk' | 'qam' | 'fsk' | 'fskNc' | 'dbpsk' | 'ook' | 'ookNc';

export const Q = (x: number): number => 0.5 * erfc(x / Math.SQRT2);

// ── Gauss–Legendre nodes (Newton on P_n, Numerical Recipes §4.6)
function gaussLegendre(n: number): { x: number[]; w: number[] } {
  const x: number[] = [];
  const w: number[] = [];
  for (let i = 0; i < n; i++) {
    let z = Math.cos((Math.PI * (i + 0.75)) / (n + 0.5));
    let dp = 1;
    for (let it = 0; it < 100; it++) {
      let p1 = 1;
      let p2 = 0;
      for (let j = 1; j <= n; j++) {
        const p3 = p2;
        p2 = p1;
        p1 = ((2 * j - 1) * z * p2 - (j - 1) * p3) / j;
      }
      dp = (n * (z * p1 - p2)) / (z * z - 1);
      const dz = p1 / dp;
      z -= dz;
      if (Math.abs(dz) < 1e-15) break;
    }
    x.push(z);
    w.push(2 / ((1 - z * z) * dp * dp));
  }
  return { x, w };
}
const GL = gaussLegendre(10);

/** ∫_a^b f with `pieces` equal sub-intervals of 10-point Gauss–Legendre. */
export function integrate(f: (x: number) => number, a: number, b: number, pieces = 16): number {
  if (!(b > a)) return 0;
  const h = (b - a) / pieces;
  let s = 0;
  for (let p = 0; p < pieces; p++) {
    const c = a + h * (p + 0.5);
    for (let i = 0; i < GL.x.length; i++) s += GL.w[i] * f(c + (h / 2) * GL.x[i]);
  }
  return (s * h) / 2;
}

/** P(ψ < θ < π) for the phase of a carrier with E_s/N₀ = γ_s in AWGN, 0 ≤ ψ ≤ π (Pawula et al. 1982). */
export function phaseTail(psi: number, gs: number): number {
  if (psi >= Math.PI) return 0;
  const c = gs * Math.sin(psi) ** 2;
  if (psi <= 0) return 0.5;
  return integrate((p) => Math.exp(-c / Math.sin(p) ** 2), 0, Math.PI - psi, 24) / (2 * Math.PI);
}

const popcount = (v: number) => {
  let c = 0;
  for (let x = v; x; x >>= 1) c += x & 1;
  return c;
};
const gray = (i: number) => i ^ (i >> 1);
const HAM_PSK = new Map<number, number[]>();
/** Mean Hamming distance d_j between Gray-coded PSK symbols j apart (averaged over the transmitted symbol). */
function pskDistances(M: number): number[] {
  let d = HAM_PSK.get(M);
  if (d) return d;
  d = [];
  for (let j = 0; j < M; j++) {
    let s = 0;
    for (let i = 0; i < M; i++) s += popcount(gray(i) ^ gray((i + j) % M));
    d.push(s / M);
  }
  HAM_PSK.set(M, d);
  return d;
}

export function mpskSer(M: number, gs: number): number {
  if (M === 2) return Q(Math.sqrt(2 * gs));
  return 2 * phaseTail(Math.PI / M, gs);
}

export function mpskBer(M: number, gs: number): number {
  const k = Math.log2(M);
  if (M === 2) return Q(Math.sqrt(2 * gs));
  if (M === 4) return Q(Math.sqrt(gs));
  const d = pskDistances(M);
  const T = (j: number) => phaseTail(((2 * j + 1) * Math.PI) / M, gs);
  let ber = 0;
  let prev = T(0);
  for (let j = 1; j < M / 2; j++) {
    const next = T(j);
    ber += (prev - next) * (d[j] + d[M - j]);
    prev = next;
  }
  ber += 2 * prev * d[M / 2];
  return ber / k;
}

/** Square-QAM rail: Gray-coded L-PAM BER with levels ±1, ±3 … and Es/N0 of the full QAM symbol. */
function pamGrayBer(L: number, gs: number, M: number): number {
  // d_min/2 = 1 in level units; σ² per rail: Es = (M−1)·2/3 (levels ±1, ±3 … on both rails) ⇒ σ² = Es/(2γ_s)
  const sigma = Math.sqrt(((2 * (M - 1)) / 3) / (2 * gs));
  const bits = Math.log2(L);
  // every decision boundary is an odd number of half-distances from every level: Q((2d − 1)/σ), d = 1 … L
  const qd = Array.from({ length: L + 1 }, (_, d) => (d === 0 ? 0.5 : Q((2 * d - 1) / sigma)));
  qd.push(0);
  let errs = 0;
  for (let i = 0; i < L; i++) {
    for (let j = 0; j < L; j++) {
      if (j === i) continue;
      // P(level i lands in the decision interval of level j), from the nearer tail without cancellation
      const d = Math.abs(j - i);
      const outer = j === 0 || j === L - 1;
      const p = qd[d] - (outer ? 0 : qd[d + 1]);
      errs += p * popcount(gray(i) ^ gray(j));
    }
  }
  return errs / (L * bits);
}

export const isSquare = (M: number) => Number.isInteger(Math.log2(M) / 2);

export function qamSer(M: number, gs: number): number {
  if (isSquare(M)) {
    const p = 2 * (1 - 1 / Math.sqrt(M)) * Q(Math.sqrt((3 * gs) / (M - 1)));
    return p * (2 - p);
  }
  const p = 2 * Q(Math.sqrt((3 * gs) / (M - 1)));
  return Math.min(1, p * (2 - p));
}

export function qamBer(M: number, gs: number): number {
  if (isSquare(M)) return pamGrayBer(Math.sqrt(M), gs, M);
  return Math.min(0.5, qamSer(M, gs) / Math.log2(M));
}

// ── non-coherent OOK
/** e^{−z} I₀(z), z ≥ 0: power series below 15, Hankel asymptotic series (A&S 9.7.1) above. */
export function i0e(z: number): number {
  if (z < 15) {
    const q = (z * z) / 4;
    let t = 1;
    let s = 1;
    for (let k = 1; k < 200; k++) {
      t *= q / (k * k);
      s += t;
      if (t < 1e-17 * s) break;
    }
    return s * Math.exp(-z);
  }
  let t = 1;
  let s = 1;
  const e8 = 8 * z;
  for (let k = 1; k < 40; k++) {
    const nt = (t * (2 * k - 1) ** 2) / (k * e8);
    if (nt > t) break;
    t = nt;
    s += t;
    if (t < 1e-17 * s) break;
  }
  return s / Math.sqrt(2 * Math.PI * z);
}

/** Optimum envelope threshold b (noise σ = 1) for on-amplitude a: ln(e^{−ab}I₀(ab)) + ab − a²/2 = 0. */
export function ookThreshold(a: number): number {
  const h = (b: number) => Math.log(i0e(a * b)) + a * b - (a * a) / 2;
  let lo = 0;
  let hi = a + 10;
  for (let i = 0; i < 100 && hi - lo > 1e-13 * Math.max(1, hi); i++) {
    const mid = (lo + hi) / 2;
    if (h(mid) > 0) hi = mid;
    else lo = mid;
  }
  return (lo + hi) / 2;
}

export function ookNcBer(gb: number): number {
  const a = 2 * Math.sqrt(gb);
  if (a === 0) return 0.5;
  const b = ookThreshold(a);
  const miss = integrate((x) => x * Math.exp(-((x - a) ** 2) / 2) * i0e(a * x), 0, b, 24); // 1 − Q₁(a, b)
  return 0.5 * (Math.exp(-(b * b) / 2) + miss);
}

export function bitsPerSymbol(mod: Mod, M: number): number {
  if (mod === 'qpsk') return 2;
  if (mod === 'mpsk' || mod === 'qam') return Math.log2(M);
  return 1;
}

/** Bit error rate at E_b/N₀ = gb (linear). */
export function ber(mod: Mod, M: number, gb: number): number {
  const k = bitsPerSymbol(mod, M);
  switch (mod) {
    case 'bpsk':
    case 'qpsk':
      return Q(Math.sqrt(2 * gb));
    case 'mpsk':
      return mpskBer(M, k * gb);
    case 'qam':
      return qamBer(M, k * gb);
    case 'fsk':
    case 'ook':
      return Q(Math.sqrt(gb));
    case 'fskNc':
      return 0.5 * Math.exp(-gb / 2);
    case 'dbpsk':
      return 0.5 * Math.exp(-gb);
    case 'ookNc':
      return ookNcBer(gb);
  }
}

/** Symbol error rate at E_s/N₀ = gs (linear); binary schemes: equal to the BER. */
export function ser(mod: Mod, M: number, gs: number): number {
  if (mod === 'qpsk') {
    const q = Q(Math.sqrt(gs));
    return 2 * q - q * q;
  }
  if (mod === 'mpsk') return mpskSer(M, gs);
  if (mod === 'qam') return qamSer(M, gs);
  return ber(mod, M, gs);
}

/** Whether the BER expression is exact (true) or a bound / approximation. */
export const exact = (mod: Mod, M: number): boolean => !(mod === 'qam' && !isSquare(M));

export const dB = (x: number) => 10 * Math.log10(x);
export const lin = (d: number) => 10 ** (d / 10);

/** E_b/N₀ in dB that gives the target BER, searched over [lo, hi] dB; null when out of reach. */
export function ebn0For(mod: Mod, M: number, target: number, lo = -20, hi = 80): number | null {
  const g = (d: number) => Math.log(Math.max(ber(mod, M, lin(d)), 1e-320)) - Math.log(target);
  if (g(lo) < 0 || g(hi) >= 0) return null;
  return brent(g, lo, hi, 1e-11);
}

/** Shannon limit on E_b/N₀ (linear) at spectral efficiency η bit/s/Hz. */
export const shannonEbN0 = (eta: number): number => (eta > 1e-9 ? (2 ** eta - 1) / eta : Math.LN2);
