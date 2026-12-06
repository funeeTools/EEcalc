/**
 * Waveguide model: a hollow metal pipe, rectangular (broad wall a × narrow wall b) or circular (inner
 * radius a), filled with one homogeneous dielectric. Pure functions, SI in and out.
 *
 * Mode-index convention (one rule for both shapes): a mode is written TE or TM followed by its two indices
 * in the textbook order, and the inputs are entered in that same order.
 *   Rectangular TE_mn / TM_mn: m = half-wave variations across the broad wall a, n = across the narrow wall b
 *     (Pozar §3.3). k_c = π·√((m/a)² + (n/b)²).
 *   Circular TE_nm / TM_nm: n = full periods around the circumference (azimuthal), m = radial order, the m-th
 *     zero of J_n′ (TE, x = 0 excluded) or of J_n (TM) (Pozar §3.4). k_c = p′_nm / a or p_nm / a.
 *
 * Sources
 *  - D. M. Pozar, Microwave Engineering, 4th ed., Wiley, 2012: §3.1 (general TE/TM solution: β, Z_TE = kη/β,
 *    Z_TM = βη/k, evanescent decay, dielectric loss α_d = k² tan δ / 2β, eq. 3.29), §3.3 (rectangular guide;
 *    TE10 conductor loss eq. 3.96, TE10 fields), §3.4 (circular guide; TE11 loss eq. 3.133; Tables 3.4, 3.5).
 *  - Conductor loss of any mode by the perturbation (power-loss) method, α_c = P_loss / 2P with the lossless
 *    fields and R_s = √(ωμ₀/2σ): R. E. Collin, Foundations for Microwave Engineering, 2nd ed., 1992, §3.? and
 *    S. Ramo, J. R. Whinnery, T. Van Duzer, Fields and Waves in Communication Electronics, 3rd ed., 1994, §8.4
 *    (rectangular TE/TM closed forms); N. Marcuvitz, Waveguide Handbook, 1951, §2.2 and §2.3 (circular TE_nm,
 *    TM_nm attenuation). The rectangular expression below is the wall integral written out for any m, n
 *    (including m = 0 or n = 0); it reduces to Pozar 3.96 for TE10.
 *  - Bessel functions by Miller's backward recurrence (NIST DLMF §3.6(vi), recurrence §10.6.1, normalisation
 *    J₀ + 2ΣJ₂ₖ = 1, §10.12.4). Zeros by bisection on the sign of J_n or J_n′; checked against Abramowitz &
 *    Stegun Table 9.5. Exact mode counting uses the interlacing of zeros (DLMF §10.21(i)): between orders n and
 *    n + 1 the number of zeros of J below x drops by 0 or 1, the zeros of J_n′ and J_n alternate, and the sign
 *    of J_n(x) (or J_n′(x)) gives the parity of the count.
 *  - TE10 power capacity from the peak field at the centre of the broad wall, P = a·b·E²/(4·Z_TE10) (from the
 *    TE10 fields of Pozar §3.3), matched load, no derating.
 */

export const C0 = 299_792_458;
export const MU0 = 1.25663706212e-6;
export const ETA0 = MU0 * C0;
/** dB per neper */
export const NP_DB = 20 / Math.LN10;

export type Shape = 'rect' | 'circ';
export type ModeType = 'TE' | 'TM';

/** A mode: type and its two indices in the written order (rect m, n; circular n, m). */
export interface Mode {
  type: ModeType;
  i: number;
  j: number;
}

export interface ModeInfo extends Mode {
  /** cutoff wavenumber k_c (rad/m) */
  kc: number;
  /** cutoff frequency in the filling (Hz) */
  fc: number;
  /** circular: the Bessel zero p′_nm or p_nm */
  p?: number;
  name: string;
}

const SUB = '₀₁₂₃₄₅₆₇₈₉';
const sub = (k: number) => String(k).replace(/\d/g, (d) => SUB[+d]);

/** "TE₁₀", or "TE₁₀,₁" when an index has two digits. */
export function modeName(type: ModeType, i: number, j: number): string {
  return i < 10 && j < 10 ? `${type}${sub(i)}${sub(j)}` : `${type}${sub(i)},${sub(j)}`;
}

/** Same name with the `_` subscript syntax of drawings and field symbols ("TE_10", "TE_10,1"). */
export function modeNameSub(type: ModeType, i: number, j: number): string {
  return i < 10 && j < 10 ? `${type}_${i}${j}` : `${type}_${i},${j}`;
}

/** Is the mode possible at all? Rect: TE needs (m, n) ≠ (0, 0), TM needs m, n ≥ 1. Circular: m ≥ 1 (radial). */
export function modeExists(shape: Shape, m: Mode): boolean {
  if (!Number.isInteger(m.i) || !Number.isInteger(m.j) || m.i < 0 || m.j < 0) return false;
  if (shape === 'rect') return m.type === 'TE' ? m.i + m.j > 0 : m.i >= 1 && m.j >= 1;
  return m.j >= 1;
}

// ── Bessel functions ────────────────────────────────────────────────────────────────────────────────

/** J₀(x) … J_nMax(x) for x > 0 by Miller's backward recurrence, normalised with J₀ + 2ΣJ₂ₖ = 1. */
export function besselJs(x: number, nMax: number): Float64Array {
  const out = new Float64Array(nMax + 1);
  if (x === 0) {
    out[0] = 1;
    return out;
  }
  // Start far enough above max(n, x) that the unwanted (Y-like) solution has died out (J_N/J_x < 1e-16).
  const N = Math.ceil(Math.max(nMax, x) + 30 + 25 * Math.cbrt(x));
  let jp = 0; // J_{k+1}
  let j = 1e-280; // J_k
  let sum = 0;
  for (let k = N; k >= 1; k--) {
    const jm = ((2 * k) / x) * j - jp;
    jp = j;
    j = jm; // J_{k-1}
    const idx = k - 1;
    if (idx <= nMax) out[idx] = j;
    if (idx % 2 === 0) sum += idx === 0 ? j : 2 * j;
    if (Math.abs(j) > 1e250) {
      j *= 1e-250;
      jp *= 1e-250;
      sum *= 1e-250;
      for (let i = idx; i <= nMax; i++) out[i] *= 1e-250;
    }
  }
  for (let i = 0; i <= nMax; i++) out[i] /= sum;
  return out;
}

/** J_n(x) */
export function besselJ(n: number, x: number): number {
  return besselJs(x, n + 1)[n];
}

/** J_n′(x) = (J_{n−1} − J_{n+1}) / 2, J₀′ = −J₁ */
export function besselJp(n: number, x: number): number {
  const v = besselJs(x, n + 1);
  return n === 0 ? -v[1] : (v[n - 1] - v[n + 1]) / 2;
}

/** Orders and roots kept in the zero table: covers every selectable mode and the 16 lowest modes. */
export const ZT_N = 12;
export const ZT_M = 12;
let ZEROS: { J: number[][]; Jp: number[][] } | null = null;

/** Zeros of J_n (TM) and of J_n′ with x = 0 excluded (TE), n = 0…ZT_N, m = 1…ZT_M (bisection, |err| < 1e-14). */
export function zeroTable(): { J: number[][]; Jp: number[][] } {
  if (ZEROS) return ZEROS;
  const J: number[][] = Array.from({ length: ZT_N + 1 }, () => []);
  const Jp: number[][] = Array.from({ length: ZT_N + 1 }, () => []);
  const fJ = (n: number, x: number) => besselJs(x, n + 1)[n];
  const fJp = (n: number, x: number) => {
    const v = besselJs(x, n + 1);
    return n === 0 ? -v[1] : (v[n - 1] - v[n + 1]) / 2;
  };
  const bisect = (g: (x: number) => number, lo: number, hi: number) => {
    let glo = g(lo);
    for (let it = 0; it < 200 && hi - lo > 1e-15 * hi; it++) {
      const mid = 0.5 * (lo + hi);
      const gm = g(mid);
      if (gm === 0) return mid;
      if (gm > 0 === glo > 0) {
        lo = mid;
        glo = gm;
      } else hi = mid;
    }
    return 0.5 * (lo + hi);
  };
  const step = 0.05;
  let prev = besselJs(step, ZT_N + 1);
  for (let x = 2 * step; ; x += step) {
    const cur = besselJs(x, ZT_N + 1);
    for (let n = 0; n <= ZT_N; n++) {
      if (J[n].length < ZT_M && prev[n] !== 0 && (cur[n] > 0) !== (prev[n] > 0)) J[n].push(bisect((t) => fJ(n, t), x - step, x));
      const dp = n === 0 ? -prev[1] : (prev[n - 1] - prev[n + 1]) / 2;
      const dc = n === 0 ? -cur[1] : (cur[n - 1] - cur[n + 1]) / 2;
      if (Jp[n].length < ZT_M && dp !== 0 && (dc > 0) !== (dp > 0)) Jp[n].push(bisect((t) => fJp(n, t), x - step, x));
    }
    prev = cur;
    if (J.every((z) => z.length >= ZT_M) && Jp.every((z) => z.length >= ZT_M)) break;
  }
  ZEROS = { J, Jp };
  return ZEROS;
}

/** p′_nm (TE) or p_nm (TM) of the circular guide. */
export function besselZero(type: ModeType, n: number, m: number): number {
  const t = zeroTable();
  const v = (type === 'TE' ? t.Jp : t.J)[n]?.[m - 1];
  if (v == null) throw new Error(`zero table holds n ≤ ${ZT_N}, m ≤ ${ZT_M}`);
  return v;
}

// ── Cutoffs, mode lists and exact mode counts ───────────────────────────────────────────────────────

/** Cutoff frequency for cutoff wavenumber kc in a filling of permittivity εr. */
export const fcFromKc = (kc: number, er: number) => (kc * C0) / (2 * Math.PI * Math.sqrt(er));
export const kcFromFc = (fc: number, er: number) => (2 * Math.PI * fc * Math.sqrt(er)) / C0;

export function rectKc(a: number, b: number, m: number, n: number): number {
  return Math.PI * Math.hypot(m / a, n / b);
}

export function modeInfo(shape: Shape, mode: Mode, size: { a: number; b?: number }, er: number): ModeInfo {
  if (shape === 'rect') {
    const kc = rectKc(size.a, size.b!, mode.i, mode.j);
    return { ...mode, kc, fc: fcFromKc(kc, er), name: modeName(mode.type, mode.i, mode.j) };
  }
  const p = besselZero(mode.type, mode.i, mode.j);
  const kc = p / size.a;
  return { ...mode, kc, fc: fcFromKc(kc, er), p, name: modeName(mode.type, mode.i, mode.j) };
}

const order = (x: ModeInfo, y: ModeInfo) => x.kc - y.kc || (x.type === y.type ? 0 : x.type === 'TE' ? -1 : 1) || x.i - y.i || x.j - y.j;

/** The `limit` lowest modes, sorted by cutoff (ties: TE before TM, then by index). Complete for limit ≤ 16. */
export function lowestModes(shape: Shape, size: { a: number; b?: number }, er: number, limit = 16): ModeInfo[] {
  const all: ModeInfo[] = [];
  if (shape === 'rect') {
    // the 16 lowest modes all have m ≤ 16 and n ≤ 16 (TE_k0 and TE_0k for k ≤ 16 already give 16 modes)
    for (let m = 0; m <= limit; m++)
      for (let n = 0; n <= limit; n++) {
        if (m + n > 0) all.push(modeInfo('rect', { type: 'TE', i: m, j: n }, size, er));
        if (m >= 1 && n >= 1) all.push(modeInfo('rect', { type: 'TM', i: m, j: n }, size, er));
      }
  } else {
    // the 16 lowest circular modes have p < 8 (n ≤ 7, m ≤ 2); the table reaches far beyond that
    for (let n = 0; n <= ZT_N; n++)
      for (let m = 1; m <= ZT_M; m++) {
        all.push(modeInfo('circ', { type: 'TE', i: n, j: m }, size, er));
        all.push(modeInfo('circ', { type: 'TM', i: n, j: m }, size, er));
      }
  }
  return all.sort(order).slice(0, limit);
}

export interface ModeCount {
  /** TE + TM mode names with cutoff strictly below f (exact) */
  total: number;
  te: number;
  tm: number;
  /** field patterns, counting both polarisations of circular n ≥ 1 modes */
  patterns: number;
}

/** Exact number of rectangular modes with f_c < f (direct lattice count, same cutoff formula as the table). */
export function rectModeCount(a: number, b: number, er: number, f: number): ModeCount {
  const key = `${a},${b},${er},${f}`;
  if (rectMemo?.key === key) return rectMemo.r;
  const K = kcFromFc(f, er) / Math.PI; // propagates when hypot(m/a, n/b) < K
  const below = (m: number, n: number) => fcFromKc(rectKc(a, b, m, n), er) < f;
  let te = 0;
  let tm = 0;
  for (let m = 0; m / a < K; m++) {
    const t = b * Math.sqrt(Math.max(K * K - (m / a) ** 2, 0));
    let n0 = Math.floor(t);
    // only a lattice point within rounding of the cutoff circle needs the exact cutoff comparison
    if (t - n0 < 1e-9 * (t + 1) || n0 + 1 - t < 1e-9 * (t + 1)) {
      while (n0 >= 0 && !below(m, n0)) n0--;
      while (below(m, n0 + 1)) n0++;
    }
    if (n0 < 0) continue;
    te += m === 0 ? n0 : n0 + 1;
    if (m >= 1) tm += n0;
  }
  const r = { total: te + tm, te, tm, patterns: te + tm };
  rectMemo = { key, r };
  return r;
}
let rectMemo: { key: string; r: ModeCount } | null = null;

/**
 * Exact number of circular modes with p_nm < x = k·a (TM) and p′_nm < x (TE), for any x.
 * One Miller pass gives the sign of J_n(x) and J_n′(x) for every order n ≤ x. Then (DLMF §10.21(i)):
 *  - C₀ (zeros of J₀ below x) from (m − ¼)π < j₀,ₘ < (m − ¼)π + 0.05, the parity fixed by the sign of J₀(x);
 *  - C_{n+1} = C_n or C_n − 1 (zeros of J_n and J_{n+1} interlace), the parity being the sign of J_{n+1}(x);
 *  - TE: D_n = C_n or C_n + 1 (zeros of J_n′ and J_n alternate, j′_n,1 < j_n,1), parity from the sign of J_n′(x);
 *    D₀ = C₁ (J₀′ = −J₁).
 */
export function circModeCount(x: number): ModeCount {
  if (!(x > 1.8)) return { total: 0, te: 0, tm: 0, patterns: 0 }; // p′₁₁ = 1.8412 is the lowest zero
  if (countMemo && countMemo.x === x) return countMemo.r;
  const nTop = Math.floor(x) + 2;
  const sJ = new Int8Array(nTop + 2); // sign of J_n(x) (up to the overall sign g)
  const sD = new Int8Array(nTop + 2); // sign of J_n′(x)
  const N = Math.ceil(x + 30 + 25 * Math.cbrt(x));
  const inv = 2 / x;
  let jp = 0;
  let j = 1e-280;
  let sum = 0;
  for (let k = N; k >= 1; k--) {
    const jm = k * inv * j - jp;
    // jp = J_{k+1}, j = J_k, jm = J_{k−1}: J_k′ = (J_{k−1} − J_{k+1}) / 2
    if (k <= nTop) {
      const d = jm - jp;
      sD[k] = d > 0 ? 1 : d < 0 ? -1 : 0;
      sJ[k - 1] = jm > 0 ? 1 : jm < 0 ? -1 : 0;
    }
    if ((k & 1) === 1) sum += k === 1 ? jm : 2 * jm; // even index k − 1
    jp = j;
    j = jm;
    if (j > 1e250 || j < -1e250) {
      j *= 1e-250;
      jp *= 1e-250;
      sum *= 1e-250;
    }
  }
  const g = sum > 0 ? 1 : -1; // true sign = stored sign × g
  sD[0] = -sJ[1]; // J₀′ = −J₁
  // parity check: a count c of zeros below x means sign (−1)^c
  const even = (s: number, c: number) => s * g > 0 === ((c & 1) === 0);
  const e = x / Math.PI + 0.25;
  const k0 = Math.floor(e);
  let C = e - k0 > 0.1 || k0 === 0 ? k0 : sJ[0] !== 0 && even(sJ[0], k0) ? k0 : k0 - 1;
  let tm = 0;
  let te = 0;
  let patterns = 0;
  let D0 = -1;
  for (let n = 0; n <= nTop; n++) {
    if (n > 0) C = sJ[n] !== 0 && even(sJ[n], C) ? C : Math.max(C - 1, 0);
    if (n === 1) D0 = C;
    const D = n === 0 ? 0 : sD[n] === 0 || even(sD[n], C) ? C : C + 1;
    if (C === 0 && D === 0 && n > 1) break;
    const w = n === 0 ? 1 : 2;
    tm += C;
    te += D;
    patterns += w * (C + D);
  }
  if (D0 < 0) D0 = 0;
  te += D0; // TE₀ₘ: zeros of J₀′ = −J₁, i.e. the TM₁ₘ count
  patterns += D0;
  const r = { total: te + tm, te, tm, patterns };
  countMemo = { x, r };
  return r;
}
let countMemo: { x: number; r: ModeCount } | null = null;

// ── Propagation and loss ────────────────────────────────────────────────────────────────────────────

export interface Propagation {
  /** wavenumber in the filling k = ω√εr / c */
  k: number;
  kc: number;
  /** phase constant β (0 at or below cutoff) */
  beta: number;
  /** evanescent decay α = √(k_c² − k²) below cutoff (Np/m), else 0 */
  alphaEv: number;
  cutoff: boolean;
  /** exactly at cutoff (β = 0 and no decay) */
  atCutoff: boolean;
  /** guide wavelength 2π/β (Infinity at or below cutoff) */
  lg: number;
  /** wavelength in the filling */
  lambda: number;
  /** phase and group velocity (m/s; vp Infinity, vg 0 at cutoff) */
  vp: number;
  vg: number;
  /** intrinsic impedance of the filling η = η₀/√εr */
  eta: number;
  /** wave impedance: real part when propagating; reactive part (Ω, + inductive) below cutoff */
  zw: number;
  zReactive: number;
}

export function propagate(f: number, fc: number, er: number, type: ModeType): Propagation {
  const k = kcFromFc(f, er);
  const kc = kcFromFc(fc, er);
  const b2 = (k - kc) * (k + kc);
  const eta = ETA0 / Math.sqrt(er);
  const w = 2 * Math.PI * f;
  const v = C0 / Math.sqrt(er);
  const lambda = v / f;
  if (b2 > 0) {
    const beta = Math.sqrt(b2);
    return { k, kc, beta, alphaEv: 0, cutoff: false, atCutoff: false, lg: (2 * Math.PI) / beta, lambda, vp: w / beta, vg: (v * v * beta) / w, eta, zw: type === 'TE' ? (k * eta) / beta : (beta * eta) / k, zReactive: 0 };
  }
  const a = Math.sqrt(-b2);
  // Below cutoff β → −jα: Z_TE = jωμ/α (inductive), Z_TM = −jα/(ωε) (capacitive).
  const zr = a === 0 ? 0 : type === 'TE' ? (k * eta) / a : -(a * eta) / k;
  return { k, kc, beta: 0, alphaEv: a, cutoff: a > 0, atCutoff: a === 0, lg: Infinity, lambda, vp: Infinity, vg: 0, eta, zw: 0, zReactive: zr };
}

/** Surface resistance R_s = √(ωμ₀/2σ) and skin depth δ = √(2/ωμ₀σ) of a smooth, thick wall. */
export function surface(f: number, sigma: number): { rs: number; delta: number } {
  const w = 2 * Math.PI * f;
  return { rs: Math.sqrt((w * MU0) / (2 * sigma)), delta: Math.sqrt(2 / (w * MU0 * sigma)) };
}

/**
 * Conductor loss α_c (Np/m) of a propagating rectangular TE_mn / TM_mn mode: α_c = P_loss / 2P with the
 * lossless fields integrated over the four walls. With X = mπ/a, Y = nπ/b and the wall integrals
 * c_m = ∫cos², s_m = ∫sin² over a wall (L or L/2, or 0 for sin² with index 0):
 *   TE: α = R_s [X²s_m(a) + Y²s_n(b) + (k_c⁴/β²)(c_m(a) + c_n(b))] / (Z_TE [X²s_m(a)c_n(b) + Y²c_m(a)s_n(b)])
 *   TM: α = 2R_s (Y²a + X²b) / (Z_TM k_c² a b)
 */
export function rectCondLoss(mode: Mode, a: number, b: number, p: Propagation, rs: number): number {
  if (!(p.beta > 0)) return Infinity;
  const X = (mode.i * Math.PI) / a;
  const Y = (mode.j * Math.PI) / b;
  const kc2 = X * X + Y * Y;
  if (mode.type === 'TM') return (2 * rs * (Y * Y * a + X * X * b)) / (p.zw * kc2 * a * b);
  const cos2 = (idx: number, L: number) => (idx === 0 ? L : L / 2);
  const sin2 = (idx: number, L: number) => (idx === 0 ? 0 : L / 2);
  const num = X * X * sin2(mode.i, a) + Y * Y * sin2(mode.j, b) + ((kc2 * kc2) / (p.beta * p.beta)) * (cos2(mode.i, a) + cos2(mode.j, b));
  const den = p.zw * (X * X * sin2(mode.i, a) * cos2(mode.j, b) + Y * Y * cos2(mode.i, a) * sin2(mode.j, b));
  return (rs * num) / den;
}

/**
 * Conductor loss α_c (Np/m) of a propagating circular mode of radius a (Marcuvitz §2.3; Pozar 3.133 for TE11):
 *   TE_nm: α = R_s / (a η √(1 − (f_c/f)²)) · [(f_c/f)² + n² / (p′² − n²)]
 *   TM_nm: α = R_s / (a η √(1 − (f_c/f)²))
 */
export function circCondLoss(mode: Mode, a: number, p: Propagation, rs: number, pz: number): number {
  if (!(p.beta > 0)) return Infinity;
  const q = p.beta / p.k;
  const base = rs / (a * p.eta * q);
  if (mode.type === 'TM') return base;
  const r = p.kc / p.k;
  return base * (r * r + (mode.i * mode.i) / (pz * pz - mode.i * mode.i));
}

/** Dielectric loss α_d = k² tan δ / 2β (Np/m), low-loss filling (Pozar eq. 3.29), any TE or TM mode. */
export function dielLoss(p: Propagation, tanD: number): number {
  if (!(p.beta > 0)) return Infinity;
  return (p.k * p.k * tanD) / (2 * p.beta);
}

/** TE10 power that puts the breakdown field E at the centre of the broad wall: P = a·b·E²/(4·Z_TE10), matched. */
export function te10Power(a: number, b: number, f: number, er: number, eBd: number): number {
  const fc = fcFromKc(Math.PI / a, er);
  const p = propagate(f, fc, er, 'TE');
  if (!(p.beta > 0)) return 0;
  return (a * b * eBd * eBd) / (4 * p.zw);
}

// ── Inverses (exact closed forms of the cutoff relations) ───────────────────────────────────────────

/** Broad wall a that puts the rectangular TE/TM_mn cutoff at fc (NaN when impossible: m = 0 or n/b too large). */
export function rectAForKc(kc: number, m: number, n: number, b: number): number {
  const rem = (kc / Math.PI) ** 2 - (n / b) ** 2;
  return m >= 1 && rem > 0 ? m / Math.sqrt(rem) : NaN;
}

/** Frequency at which a mode of cutoff wavenumber kc has guide wavelength lg: k = √(β² + k_c²). */
export function fForLg(lg: number, kc: number, er: number): number {
  const beta = (2 * Math.PI) / lg;
  return fcFromKc(Math.hypot(beta, kc), er);
}

/** Cutoff wavenumber a mode needs to have guide wavelength lg at frequency f (NaN when lg ≤ λ in the filling). */
export function kcForLg(lg: number, f: number, er: number): number {
  const k = kcFromFc(f, er);
  const beta = (2 * Math.PI) / lg;
  const r = (k - beta) * (k + beta);
  return r > 0 ? Math.sqrt(r) : NaN;
}

/** Field pattern of the transverse E field (for the drawing): returns [Ex, Ey] (rect, x ∈ 0…a, y ∈ 0…b) up to a constant. */
export function rectEField(mode: Mode, a: number, b: number, x: number, y: number): [number, number] {
  const X = (mode.i * Math.PI) / a;
  const Y = (mode.j * Math.PI) / b;
  const cx = Math.cos(X * x);
  const sx = Math.sin(X * x);
  const cy = Math.cos(Y * y);
  const sy = Math.sin(Y * y);
  // Pozar §3.3: TE E_x ∝ Y cos·sin, E_y ∝ −X sin·cos; TM E_x ∝ X cos·sin, E_y ∝ Y sin·cos
  return mode.type === 'TE' ? [Y * cx * sy, -X * sx * cy] : [X * cx * sy, Y * sx * cy];
}

/** Transverse E of a circular mode at (ρ/a, φ) for the drawing: [E_ρ, E_φ] up to a constant (Pozar §3.4, cos nφ polarisation). */
export function circEField(mode: Mode, pz: number, rho: number, phi: number): [number, number] {
  const n = mode.i;
  const x = pz * rho;
  const v = besselJs(Math.max(x, 1e-9), n + 1);
  const Jd = n === 0 ? -v[1] : (v[n - 1] - v[n + 1]) / 2;
  // n·J_n(x)/x = (J_{n−1} + J_{n+1}) / 2, finite at the centre
  const nJx = n === 0 ? 0 : (v[n - 1] + v[n + 1]) / 2;
  const c = Math.cos(n * phi);
  const s = Math.sin(n * phi);
  return mode.type === 'TE' ? [nJx * s, Jd * c] : [Jd * c, -nJx * s];
}
