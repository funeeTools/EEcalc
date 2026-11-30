/**
 * Sensor / measurement-chain accuracy budget — pure model (no DOM).
 *
 * Every error term is entered in its natural unit and converted to the measurand’s unit at the chosen reading x:
 *   % FS → v/100·FS, % reading → v/100·|x|, ppm FS / ppm reading → v·10⁻⁶·(FS or |x|), LSB → v·FS/2ᴺ,
 *   absolute → v; the temperature-coefficient forms (…/°C) are multiplied by |ΔT|.
 * The entered value is the half-width a of the term’s interval. Standard uncertainty (JCGM 100:2008, GUM):
 *   rectangular (bounds only) u = a/√3 (§4.3.7), triangular u = a/√6 (§4.3.9),
 *   a stated multiple of σ: u = a/k (§4.3.3), a normal 95 % interval: u = a/1.96 (§4.3.4).
 * Uncorrelated terms with unit sensitivity: u_c = √Σu² (§5.1.2); expanded U = k·u_c (§6.2.1), k = 2 ≈ 95 % and
 *   k = 3 ≈ 99 % for a near-normal result (§6.3.3).
 * Worst case adds the bounds linearly: a for rectangular and triangular terms, 3σ for normal ones (a choice of this
 *   page: a 1σ noise figure is not a bound). “RSS of the bounds” √Σa² is the common engineering shortcut, shown for
 *   comparison.
 */

export type TermUnit = 'pctFs' | 'pctRdg' | 'ppmFs' | 'ppmRdg' | 'lsb' | 'abs' | 'pctFsC' | 'pctRdgC' | 'ppmFsC' | 'ppmRdgC' | 'absC';
export type Dist = 'rect' | 'tri' | 'norm1' | 'norm2' | 'norm3' | 'conf95';
export type Stage = 'sensor' | 'cond' | 'ref' | 'adc' | 'other';

export interface Term {
  name: string;
  stage: Stage;
  value: number;
  unit: TermUnit;
  dist: Dist;
}

export interface Chain {
  /** full-scale span, measurand unit */
  fs: number;
  /** reading, measurand unit */
  x: number;
  /** temperature change from calibration, °C (magnitude used) */
  dt: number;
  /** ADC bits for LSB terms */
  bits: number;
}

/** Divisor from the entered half-width to the standard uncertainty. */
export const DIVISOR: Record<Dist, number> = { rect: Math.sqrt(3), tri: Math.sqrt(6), norm1: 1, norm2: 2, norm3: 3, conf95: 1.96 };
const NORMAL: Record<Dist, boolean> = { rect: false, tri: false, norm1: true, norm2: true, norm3: true, conf95: true };

/** Split a term into a fixed part and a part proportional to |reading|: bound = c + d·|x|. */
export function parts(t: Term, c: Chain): { c: number; d: number } {
  const v = Math.abs(t.value);
  const T = Math.abs(c.dt);
  switch (t.unit) {
    case 'pctFs': return { c: (v / 100) * c.fs, d: 0 };
    case 'pctRdg': return { c: 0, d: v / 100 };
    case 'ppmFs': return { c: v * 1e-6 * c.fs, d: 0 };
    case 'ppmRdg': return { c: 0, d: v * 1e-6 };
    case 'lsb': return { c: (v * c.fs) / 2 ** c.bits, d: 0 };
    case 'abs': return { c: v, d: 0 };
    case 'pctFsC': return { c: (v / 100) * c.fs * T, d: 0 };
    case 'pctRdgC': return { c: 0, d: (v / 100) * T };
    case 'ppmFsC': return { c: v * 1e-6 * c.fs * T, d: 0 };
    case 'ppmRdgC': return { c: 0, d: v * 1e-6 * T };
    case 'absC': return { c: v * T, d: 0 };
  }
}

export const isTempco = (u: TermUnit): boolean => u.endsWith('C');

export interface TermResult {
  /** entered half-width in the measurand unit */
  bound: number;
  /** standard uncertainty */
  u: number;
  /** worst-case contribution */
  wc: number;
}

export function termAt(t: Term, c: Chain): TermResult {
  const p = parts(t, c);
  const bound = p.c + p.d * Math.abs(c.x);
  const u = bound / DIVISOR[t.dist];
  return { bound, u, wc: NORMAL[t.dist] ? 3 * u : bound };
}

export interface Budget {
  terms: TermResult[];
  uc: number;
  /** expanded */
  U: number;
  wc: number;
  rssBounds: number;
}

export function budget(terms: Term[], c: Chain, k: number): Budget {
  const tr = terms.map((t) => termAt(t, c));
  const uc = Math.sqrt(tr.reduce((a, r) => a + r.u * r.u, 0));
  return { terms: tr, uc, U: k * uc, wc: tr.reduce((a, r) => a + r.wc, 0), rssBounds: Math.sqrt(tr.reduce((a, r) => a + r.bound * r.bound, 0)) };
}

/** Coverage probability of ±k·σ for a normal distribution: erf(k/√2) (Abramowitz & Stegun 7.1.26 is too coarse; series). */
export function normalCoverage(k: number): number {
  const x = k / Math.SQRT2;
  // erf by its Maclaurin series (converges for all x; x ≤ ~4 here)
  let sum = 0;
  let term = x;
  for (let n = 0; n < 200; n++) {
    const add = term / (2 * n + 1);
    sum += add;
    if (Math.abs(add) < 1e-17 * Math.abs(sum)) break;
    term *= (-x * x) / (n + 1);
  }
  return Math.min(1, (2 / Math.sqrt(Math.PI)) * sum);
}
