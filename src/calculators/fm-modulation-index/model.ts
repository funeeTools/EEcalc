/**
 * Frequency modulation by a single tone (pure functions).
 *
 *   s(t) = A cos(ω_c t + β sin ω_m t) = A Σ_n J_n(β) cos((ω_c + n ω_m) t),   β = Δf / f_m
 *
 *  - Line spectrum: Bessel functions of the first kind J_n(β), J_{−n} = (−1)^n J_n, Σ J_n² = 1 (constant envelope:
 *    the total power does not change with modulation). Carson's rule B ≈ 2(Δf + f_m) = 2 f_m (β + 1).
 *    S. Haykin, Communication Systems, 4th ed. (2001), §2.7; J. G. Proakis & M. Salehi, Communication Systems
 *    Engineering, 2nd ed. (2002), §3.3.2; B. P. Lathi & Z. Ding, 4th ed. (2009), §5.2.
 *  - Above-threshold output SNR for a tone (Proakis & Salehi §5.3.2): (S/N)_o = (3/2) β² (S/N)_b with
 *    (S/N)_b = P_R / (N₀ W); relative to the carrier-to-noise ratio in the Carson bandwidth this is 3 β² (β + 1).
 *  - J_n(x): power series for x < 1; for x ≥ 1 Miller's downward recurrence J_{k−1} = (2k/x) J_k − J_{k+1}
 *    normalised by J₀ + 2 Σ J_{2k} = 1 (Abramowitz & Stegun 9.1.27 and 9.1.46; Numerical Recipes 3rd ed. §6.5).
 */

/** J_0(x) … J_N(x) for x ≥ 0. */
export function besselJn(x: number, N: number): number[] {
  const out = new Array(N + 1).fill(0);
  if (x === 0) {
    out[0] = 1;
    return out;
  }
  if (x < 1) {
    const h = x / 2;
    let lead = 1; // (x/2)^n / n!
    for (let n = 0; n <= N; n++) {
      if (n > 0) lead *= h / n;
      if (lead < 1e-300) break;
      let term = lead;
      let sum = term;
      for (let k = 1; k < 60; k++) {
        term *= (-h * h) / (k * (k + n));
        sum += term;
        if (Math.abs(term) < 1e-17 * Math.abs(sum)) break;
      }
      out[n] = sum;
    }
    return out;
  }
  const top = Math.max(N, x);
  let M = Math.ceil(top + 20 + 12 * Math.cbrt(top));
  if (M % 2) M++;
  let jp = 0; // J_{k+1}
  let j = 1e-300; // J_k
  let norm = 0;
  const tmp = new Array(M + 1).fill(0);
  tmp[M] = j;
  for (let k = M; k > 0; k--) {
    const jm = ((2 * k) / x) * j - jp;
    jp = j;
    j = jm;
    tmp[k - 1] = j;
    if (Math.abs(j) > 1e250) {
      // rescale everything computed so far
      for (let i = k - 1; i <= M; i++) tmp[i] *= 1e-250;
      j *= 1e-250;
      jp *= 1e-250;
    }
  }
  for (let k = 0; k <= M; k += 2) norm += (k === 0 ? 1 : 2) * tmp[k];
  for (let n = 0; n <= N; n++) out[n] = tmp[n] / norm;
  return out;
}

export const besselJ = (n: number, x: number): number => besselJn(x, n)[n];

/** Order of the highest line with |J_n(β)| ≥ thr (amplitude relative to the unmodulated carrier); 0 if only the carrier. */
export function significantOrder(J: number[], thr: number): number {
  for (let n = J.length - 1; n >= 1; n--) if (Math.abs(J[n]) >= thr) return n;
  return 0;
}

/** Smallest n whose lines −n … +n hold at least the fraction p of the power. */
export function powerOrder(J: number[], p: number): number {
  let s = J[0] * J[0];
  for (let n = 1; n < J.length; n++) {
    if (s >= p) return n - 1;
    s += 2 * J[n] * J[n];
  }
  return J.length - 1;
}

/** Number of Bessel orders to evaluate so the tail is far below 10⁻⁶ of the carrier. */
export const ordersFor = (beta: number): number => Math.ceil(beta + 12 + 6 * Math.cbrt(Math.max(beta, 1)));

/** k-th positive zero of J_n (n = 0 or 1), by bisection-safe Brent from McMahon's start. */
export function besselZero(n: 0 | 1, k: number): number {
  const guess = (k + n / 2 - 0.25) * Math.PI;
  const f = (x: number) => besselJn(x, n)[n];
  let a = guess - 0.6;
  let b = guess + 0.6;
  if (n === 1 && k === 1) a = 3;
  let fa = f(a);
  // plain bisection then secant polish (the bracket always holds exactly one zero for these orders)
  for (let i = 0; i < 200 && b - a > 1e-15 * b; i++) {
    const mid = (a + b) / 2;
    const fm = f(mid);
    if (fa * fm <= 0) b = mid;
    else {
      a = mid;
      fa = fm;
    }
  }
  return (a + b) / 2;
}
