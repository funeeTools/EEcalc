/**
 * Amplitude modulation by a single tone (pure functions, SI in / SI out).
 *
 *   s(t) = A_c [1 + m cos(ω_m t)] cos(ω_c t),   m = A_m / A_c
 *
 *  - Envelope (oscilloscope) method: V_max = A_c (1 + m), V_min = A_c (1 − m)  ⇒  m = (V_max − V_min)/(V_max + V_min).
 *  - Powers into a resistance R (A_c peak): P_c = A_c²/(2R), each sideband m² P_c / 4, total P_t = P_c (1 + m²/2),
 *    efficiency η = m²/(2 + m²), peak envelope power PEP = P_c (1 + m)². Hence m = √(2 (P_t/P_c − 1)).
 *    B. P. Lathi & Z. Ding, Modern Digital and Analog Communication Systems, 4th ed. (2009), §4.3;
 *    J. G. Proakis & M. Salehi, Communication Systems Engineering, 2nd ed. (2002), §3.2.2 (conventional AM);
 *    S. Haykin, Communication Systems, 4th ed. (2001), §2.2 (oscilloscope envelope / trapezoid method).
 *  - Overmodulation (m > 1) of a real transmitter: the output amplitude cannot go below zero, so the envelope is
 *    the clipped cosine e(θ) = max(0, 1 + m cos θ). Its Fourier coefficients are found here in closed form
 *    (conduction angle θ₀ = arccos(−1/m)); the extra harmonics k·f_m are the "splatter" sidebands. An ideal
 *    multiplier instead keeps the three lines but the envelope detector recovers |1 + m cos θ| (folded), whose
 *    coefficients follow from the same clipped-cosine integral. THD is summed over the first 40 harmonics.
 */

export const TAU = 2 * Math.PI;

export const mFromAmp = (ac: number, am: number): number => am / ac;
export const mFromEnv = (vmax: number, vmin: number): number => (vmax - vmin) / (vmax + vmin);
export const mFromPower = (pc: number, pt: number): number => Math.sqrt(2 * (pt / pc - 1));

export interface AmPowers {
  pc: number;
  /** Power in one sideband */
  psb: number;
  pt: number;
  eta: number;
  pep: number;
}

export function powers(pc: number, m: number): AmPowers {
  const psb = (m * m * pc) / 4;
  return { pc, psb, pt: pc + 2 * psb, eta: (m * m) / (2 + m * m), pep: pc * (1 + m) ** 2 };
}

/**
 * Fourier cosine coefficients of max(0, a + m cos θ) for m > 0 (conduction where cos θ > −a/m):
 * c₀ = (a θ₀ + m sin θ₀)/π, c_k = (1/π) ∫_{−θ₀}^{θ₀} (a + m cos θ) cos kθ dθ, θ₀ = arccos(−a/m) clamped to [0, π].
 */
function clippedCos(a: number, m: number, K: number): number[] {
  const c = new Array(K + 1).fill(0);
  if (m <= 0) {
    c[0] = Math.max(0, a);
    return c;
  }
  const t0 = Math.acos(Math.max(-1, Math.min(1, -a / m)));
  // (1/π)·∫_{−θ₀}^{θ₀} cos(jθ) dθ = 2 sin(jθ₀)/(jπ), = 2θ₀/π for j = 0
  const I = (j: number) => (j === 0 ? (2 * t0) / Math.PI : (2 * Math.sin(j * t0)) / (j * Math.PI));
  c[0] = (a * t0 + m * Math.sin(t0)) / Math.PI;
  for (let k = 1; k <= K; k++) c[k] = a * I(k) + (m / 2) * (I(k - 1) + I(k + 1));
  return c;
}

/**
 * Fourier cosine coefficients c₀ (DC), c₁ … c_K of the transmitter envelope max(0, 1 + m cos θ):
 * e(θ) = c₀ + Σ c_k cos kθ. For m ≤ 1: c₀ = 1, c₁ = m, the rest 0.
 */
export function clippedEnvelope(m: number, K = 40): number[] {
  if (m <= 1) {
    const c = new Array(K + 1).fill(0);
    c[0] = 1;
    if (K >= 1) c[1] = m;
    return c;
  }
  return clippedCos(1, m, K);
}

/**
 * Fourier coefficients of the folded envelope |1 + m cos θ| (what an envelope detector gives from an ideal
 * multiplier): |e| = e + 2 max(0, −e), and max(0, −1 − m cos θ) is max(0, −1 + m cos φ) shifted by π (φ = θ − π),
 * whose k-th coefficient changes sign with (−1)^k.
 */
export function foldedEnvelope(m: number, K = 40): number[] {
  const neg = clippedCos(-1, m, K);
  return neg.map((x, k) => (k === 0 ? 1 : k === 1 ? m : 0) + 2 * (k % 2 ? -x : x));
}

/** Total harmonic distortion of an envelope's coefficient list, relative to its fundamental (ratio). */
export function thd(c: number[]): number {
  let s = 0;
  for (let k = 2; k < c.length; k++) s += c[k] * c[k];
  return c[1] > 0 ? Math.sqrt(s) / c[1] : 0;
}

/** Mean power of A_c e(θ) cos ω_c t into R, from the envelope coefficients: (A_c²/2R)(c₀² + Σ c_k²/2). */
export function envelopePower(ac: number, r: number, c: number[]): number {
  let s = c[0] * c[0];
  for (let k = 1; k < c.length; k++) s += (c[k] * c[k]) / 2;
  return ((ac * ac) / (2 * r)) * s;
}
