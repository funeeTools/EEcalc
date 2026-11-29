/**
 * Digital filter order estimates — pure model (no DOM). Frequencies in Hz, attenuations in dB.
 *
 * FIR, Kaiser window method (A. V. Oppenheim & R. W. Schafer, Discrete-Time Signal Processing, 3rd ed., §7.5.3;
 *   J. F. Kaiser, “Nonrecursive digital filter design using the I0-sinh window function,” Proc. IEEE ISCAS 1974):
 *   δ = min(δp, δs), A = −20·log10 δ, order M = (A − 8)/(2.285·Δω), Δω = 2π·|f_stop − f_p|/f_s,
 *   β = 0.1102(A − 8.7) for A > 50; 0.5842(A − 21)^0.4 + 0.07886(A − 21) for 21 ≤ A ≤ 50; 0 below.
 * FIR, equiripple (Parks–McClellan) order estimate, Kaiser’s formula (O&S §7.7.1):
 *   M = (−10·log10(δp·δs) − 13)/(2.324·Δω).
 * FIR rule of thumb (f. j. harris, Multirate Signal Processing for Communication Systems, Prentice Hall 2004, ch. 3): taps ≈
 *   A_s/(22·Δf/f_s). A comparison only.
 * Passband ripple R_p is peak-to-peak for FIR filters (±δp: R_p = 20·log10[(1 + δp)/(1 − δp)]) and the largest
 *   passband loss for IIR filters; δs = 10^(−A_s/20).
 * IIR via the bilinear transform with pre-warping Ω = tan(π f/f_s) (O&S §7.2.2): selectivity k = Ω_p/Ω_s
 *   (low-pass) or Ω_s/Ω_p (high-pass), discrimination k1 = √[(10^(R_p/10) − 1)/(10^(A_s/10) − 1)]
 *   (S. J. Orfanidis, “Lecture notes on elliptic filter design,” Rutgers, 2006; T. W. Parks & C. S. Burrus, Digital
 *   Filter Design, Wiley 1987):
 *   Butterworth N = ln(1/k1)/ln(1/k); Chebyshev I and II N = acosh(1/k1)/acosh(1/k);
 *   elliptic N = K(k)·K′(k1)/(K′(k)·K(k1)), K the complete elliptic integral of the first kind (via the AGM).
 * Magnitude responses for the graph: Butterworth 1/(1 + ε²w^2N); Chebyshev I 1/(1 + ε²T_N²(w)); Chebyshev II
 *   1/(1 + 1/(ε_s²T_N²(w_s/w))); elliptic 1/(1 + ε²R_N²(w)) with the elliptic rational function R_N written with real
 *   Jacobi functions only (Orfanidis eqs. for cd; the transition band through cd(jy, k) = 1/dn(y, k′)); Kaiser FIR
 *   from its actual windowed-sinc taps.
 */

export type FType = 'kaiser' | 'equiripple' | 'butter' | 'cheby1' | 'cheby2' | 'ellip';
export type Band = 'lowpass' | 'highpass';

export const TYPES: Record<FType, { name: string; fir: boolean }> = {
  kaiser: { name: 'FIR, Kaiser window', fir: true },
  equiripple: { name: 'FIR, equiripple', fir: true },
  butter: { name: 'Butterworth', fir: false },
  cheby1: { name: 'Chebyshev I', fir: false },
  cheby2: { name: 'Chebyshev II', fir: false },
  ellip: { name: 'Elliptic', fir: false },
};

export interface Spec {
  band: Band;
  fs: number;
  fp: number;
  fst: number;
  rp: number;
  ast: number;
}

export const deltaP = (rp: number) => (10 ** (rp / 20) - 1) / (10 ** (rp / 20) + 1);
export const deltaS = (ast: number) => 10 ** (-ast / 20);
export const firDw = (s: Spec) => (2 * Math.PI * Math.abs(s.fst - s.fp)) / s.fs;

export function kaiserBeta(a: number): number {
  if (a > 50) return 0.1102 * (a - 8.7);
  if (a >= 21) return 0.5842 * (a - 21) ** 0.4 + 0.07886 * (a - 21);
  return 0;
}

/** Kaiser-window design attenuation A (dB) for the spec */
export const kaiserA = (s: Spec) => -20 * Math.log10(Math.min(deltaP(s.rp), deltaS(s.ast)));

/** Selectivity k (< 1) and discrimination k1 (< 1) of the pre-warped analog prototype */
export function iirKs(s: Spec): { k: number; k1: number } {
  const op = Math.tan((Math.PI * s.fp) / s.fs);
  const os = Math.tan((Math.PI * s.fst) / s.fs);
  const k = s.band === 'lowpass' ? op / os : os / op;
  const k1 = Math.sqrt((10 ** (s.rp / 10) - 1) / (10 ** (s.ast / 10) - 1));
  return { k, k1 };
}

/** Arithmetic-geometric mean */
export function agm(a: number, b: number): number {
  for (let i = 0; i < 60 && Math.abs(a - b) > 1e-16 * a; i++) [a, b] = [(a + b) / 2, Math.sqrt(a * b)];
  return (a + b) / 2;
}

/** K(k) from its complementary modulus kc = √(1 − k²): π / (2·AGM(1, kc)) */
export const ellipKc = (kc: number) => Math.PI / (2 * agm(1, kc));
const comp = (k: number) => Math.sqrt((1 - k) * (1 + k));

/** Exact (real) order of each design for the spec */
export function exactOrder(t: FType, s: Spec): number {
  const dw = firDw(s);
  switch (t) {
    case 'kaiser':
      return Math.max(0, (kaiserA(s) - 8) / (2.285 * dw));
    case 'equiripple':
      return Math.max(0, (-10 * Math.log10(deltaP(s.rp) * deltaS(s.ast)) - 13) / (2.324 * dw));
    default: {
      const { k, k1 } = iirKs(s);
      if (t === 'butter') return Math.log(1 / k1) / Math.log(1 / k);
      if (t === 'cheby1' || t === 'cheby2') return Math.acosh(1 / k1) / Math.acosh(1 / k);
      // K(k)K'(k1) / (K'(k)K(k1)) = AGM(1,k)·AGM(1,k1') / (AGM(1,k')·AGM(1,k1))
      return (agm(1, k) * agm(1, comp(k1))) / (agm(1, comp(k)) * agm(1, k1));
    }
  }
}

/** Whole order: rounded up; high-pass FIR filters need an even order (type I, O&S §5.7.3) */
export function wholeOrder(t: FType, s: Spec, exact = exactOrder(t, s)): number {
  let n = Math.max(1, Math.ceil(exact - 1e-9));
  if (TYPES[t].fir && s.band === 'highpass' && n % 2) n++;
  return n;
}

/** Multiplies per output sample: FIR direct form (and folded for linear phase); IIR as biquads (5) + one first-order section (3) */
export function multiplies(t: FType, n: number): { direct: number; folded: number | null } {
  if (TYPES[t].fir) return { direct: n + 1, folded: Math.ceil((n + 1) / 2) };
  return { direct: 5 * Math.floor(n / 2) + 3 * (n % 2), folded: null };
}

/** harris rule of thumb: number of taps */
export const harrisTaps = (s: Spec) => s.ast / (22 * (Math.abs(s.fst - s.fp) / s.fs));

// ── Jacobi elliptic functions and the elliptic rational function (real arguments only)

/** sn, cn, dn of u for modulus k given as emc = kc² = 1 − k² (descending Landen / AGM; A&S 16.4, NR sncndn) */
export function sncndn(uu: number, emc: number): [number, number, number] {
  if (emc === 0) {
    const cn = 1 / Math.cosh(uu);
    return [Math.tanh(uu), cn, cn];
  }
  const em: number[] = [];
  const en: number[] = [];
  let a = 1;
  let dn = 1;
  let c = 1;
  let l = 0;
  let e = emc;
  for (let i = 0; i < 13; i++) {
    l = i;
    em[i] = a;
    e = Math.sqrt(e);
    en[i] = e;
    c = 0.5 * (a + e);
    if (Math.abs(a - e) <= 1e-12 * a) break;
    e *= a;
    a = c;
  }
  const u = c * uu;
  let sn = Math.sin(u);
  let cn = Math.cos(u);
  if (sn !== 0) {
    a = cn / sn;
    c *= a;
    for (let ii = l; ii >= 0; ii--) {
      const b = em[ii];
      a *= c;
      c *= dn;
      dn = (en[ii] + a) / (b + a);
      a = c / b;
    }
    a = 1 / Math.sqrt(c * c + 1);
    sn = sn >= 0 ? a : -a;
    cn = c * sn;
  }
  return [sn, cn, dn];
}

/** Carlson’s symmetric integral R_F (duplication; NR §6.12) */
function rf(x: number, y: number, z: number): number {
  for (let i = 0; i < 100; i++) {
    const sx = Math.sqrt(x);
    const sy = Math.sqrt(y);
    const sz = Math.sqrt(z);
    const lam = sx * (sy + sz) + sy * sz;
    x = 0.25 * (x + lam);
    y = 0.25 * (y + lam);
    z = 0.25 * (z + lam);
    const ave = (x + y + z) / 3;
    const dx = (ave - x) / ave;
    const dy = (ave - y) / ave;
    const dz = (ave - z) / ave;
    if (Math.max(Math.abs(dx), Math.abs(dy), Math.abs(dz)) < 1e-6) {
      const e2 = dx * dy - dz * dz;
      const e3 = dx * dy * dz;
      return (1 + (e2 / 24 - 0.1 - (3 * e3) / 44) * e2 + e3 / 14) / Math.sqrt(ave);
    }
  }
  return 1 / Math.sqrt((x + y + z) / 3);
}

/** Incomplete elliptic integral F(φ, k) with the modulus given by its complement kc */
export function ellipF(phi: number, kc: number): number {
  const s = Math.sin(phi);
  const c = Math.cos(phi);
  return s * rf(c * c, c * c + kc * kc * s * s, 1);
}

export interface EllipDesign {
  n: number;
  /** selectivity after fitting the whole order (sharper than the spec) */
  k: number;
  k1: number;
  eps: number;
}

/** Fit k to a whole order N for the given k1 (degree equation solved by bisection on a log scale) */
export function ellipDesign(n: number, k1: number, rp: number): EllipDesign {
  // K(k)/K'(k) = N·K(k1)/K'(k1), with K/K' = AGM(1,k)/AGM(1,k')
  const target = (n * agm(1, k1)) / agm(1, comp(k1));
  // u < 0: k = e^u; u > 0: k' = e^−u, so both ends keep full precision
  const kk = (u: number): [number, number] => (u < 0 ? [Math.exp(u), comp(Math.exp(u))] : [comp(Math.exp(-u)), Math.exp(-u)]);
  const f = (u: number) => {
    const [k, kp] = kk(u);
    return agm(1, k) / agm(1, kp) - target;
  };
  let lo = -700;
  let hi = 700;
  for (let i = 0; i < 200; i++) {
    const m = (lo + hi) / 2;
    if (f(m) < 0) lo = m;
    else hi = m;
  }
  const [k] = kk((lo + hi) / 2);
  return { n, k, k1, eps: Math.sqrt(10 ** (rp / 10) - 1) };
}

/** Elliptic rational function R_N(w) for w ≥ 0 (normalised so the passband edge is w = 1) */
export function ellipR(d: EllipDesign, w: number): number {
  const { n, k, k1 } = d;
  const kp = comp(k);
  const k1p = comp(k1);
  const K = ellipKc(kp);
  const K1 = ellipKc(k1p);
  if (w <= 1) {
    const x = K - ellipF(Math.asin(Math.min(1, w)), kp);
    const [, cn, dn] = sncndn((n * x * K1) / K, k1p * k1p);
    return cn / dn;
  }
  if (w < 1 / k) {
    const Kp = ellipKc(k);
    const K1p = ellipKc(k1);
    const y = ellipF(Math.asin(Math.min(1, Math.sqrt(1 - 1 / (w * w)) / kp)), k);
    const [, , dn] = sncndn((y * K1p) / Kp, k1 * k1);
    return 1 / dn;
  }
  return 1 / (k1 * ellipR(d, 1 / (k * w)));
}

const cheb = (n: number, x: number) => (Math.abs(x) <= 1 ? Math.cos(n * Math.acos(x)) : Math.cosh(n * Math.acosh(Math.abs(x))) * (x < 0 && n % 2 ? -1 : 1));

/** Response (dB, ≤ 0) of the IIR design of whole order n at frequency f */
export function iirResponseDb(t: FType, s: Spec, n: number, f: number, ell?: EllipDesign): number {
  const op = Math.tan((Math.PI * s.fp) / s.fs);
  const om = Math.tan((Math.PI * Math.min(f, s.fs / 2 * (1 - 1e-12))) / s.fs);
  const w = s.band === 'lowpass' ? om / op : om > 0 ? op / om : Infinity;
  const e2 = 10 ** (s.rp / 10) - 1;
  let h2: number;
  if (t === 'butter') h2 = 1 / (1 + e2 * w ** (2 * n));
  else if (t === 'cheby1') h2 = 1 / (1 + e2 * cheb(n, w) ** 2);
  else if (t === 'cheby2') {
    const { k } = iirKs(s);
    const es2 = 1 / (10 ** (s.ast / 10) - 1);
    h2 = w === 0 ? 1 : 1 / (1 + 1 / (es2 * cheb(n, 1 / k / w) ** 2));
  } else {
    const d = ell ?? ellipDesign(n, iirKs(s).k1, s.rp);
    if (!Number.isFinite(w)) h2 = 1 / (1 + e2 / (d.k1 * d.k1));
    else h2 = 1 / (1 + e2 * ellipR(d, w) ** 2);
  }
  return 10 * Math.log10(h2);
}

/** Zeroth-order modified Bessel function I0 (power series; converges for all x used here) */
export function besselI0(x: number): number {
  let sum = 1;
  let term = 1;
  const q = (x / 2) ** 2;
  for (let k = 1; k < 500; k++) {
    term *= q / (k * k);
    sum += term;
    if (term < 1e-17 * sum) break;
  }
  return sum;
}

/** Kaiser-window FIR taps (length M + 1), cutoff mid-way through the transition band */
export function kaiserTaps(s: Spec, m: number): number[] {
  const beta = kaiserBeta(kaiserA(s));
  const wc = (Math.PI * (s.fp + s.fst)) / s.fs;
  const i0b = besselI0(beta);
  const h: number[] = [];
  for (let i = 0; i <= m; i++) {
    const x = i - m / 2;
    const lp = x === 0 ? wc / Math.PI : Math.sin(wc * x) / (Math.PI * x);
    const r = m === 0 ? 0 : (2 * x) / m;
    const win = besselI0(beta * Math.sqrt(Math.max(0, 1 - r * r))) / i0b;
    h.push((s.band === 'lowpass' ? lp : (x === 0 ? 1 : 0) - lp) * win);
  }
  return h;
}

/** |H(e^jω)| in dB of real taps at frequency f */
export function firResponseDb(h: number[], f: number, fs: number): number {
  const w = (2 * Math.PI * f) / fs;
  let re = 0;
  let im = 0;
  for (let i = 0; i < h.length; i++) {
    re += h[i] * Math.cos(w * i);
    im -= h[i] * Math.sin(w * i);
  }
  return 10 * Math.log10(re * re + im * im + 1e-300);
}
