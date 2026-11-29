/**
 * Wilkinson power divider — pure model (no DOM, SI in/out).
 *
 * Design: D. M. Pozar, Microwave Engineering, 4th ed., Wiley 2012, §7.3. Equal split: λ/4 arms of √2·Z₀ and
 * an isolation resistor 2Z₀. Unequal split, K² = P₃/P₂ (Pozar §7.3):
 *   Z₀₃ = Z₀·√((1 + K²)/K³),   Z₀₂ = K²·Z₀₃,   R = Z₀·(K + 1/K),
 * the arms ending in R₂ = Z₀·K and R₃ = Z₀/K, which λ/4 transformers Z_T2 = √(Z₀R₂), Z_T3 = √(Z₀R₃) bring
 * back to Z₀ (Pozar §7.3). E. J. Wilkinson, "An N-Way Hybrid Power Divider", IRE Trans. MTT-8,
 * Jan. 1960, pp. 116–118, is the original.
 *
 * Response: the whole 3-port (arms, resistor, optional transformers) is solved exactly as an ideal lossless
 * TEM network at every frequency (network.ts, nodal analysis), so the band edges, the effect of a rounded
 * resistor and the output match off f₀ are exact for ideal lines; every line is λ/4 at f₀ and scales with f.
 */

import { type Cx, type Element, abs, bandAround, cx, db, sMatrix } from './network';

export interface WilkDesign {
  k: number;
  z02: number;
  z03: number;
  r: number;
  r2: number;
  r3: number;
  zt2: number;
  zt3: number;
  /** share of the input power reaching port 2 / 3 */
  p2: number;
  p3: number;
  equal: boolean;
}

/** Pozar §7.3 with K² = P₃/P₂. */
export function design(z0: number, ratio: number): WilkDesign {
  const k = Math.sqrt(ratio);
  const z03 = z0 * Math.sqrt((1 + ratio) / k ** 3);
  return { k, z03, z02: ratio * z03, r: z0 * (k + 1 / k), r2: z0 * k, r3: z0 / k, zt2: z0 * Math.sqrt(k), zt3: z0 / Math.sqrt(k), p2: 1 / (1 + ratio), p3: ratio / (1 + ratio), equal: Math.abs(ratio - 1) < 1e-12 };
}

/** True when the outputs get λ/4 transformers to Z₀ (only meaningful for an unequal split). */
export const hasTransformers = (d: WilkDesign, transformers: boolean) => transformers && !d.equal;

/**
 * S-matrix (ports 1, 2, 3) at x = f/f₀, with isolation resistor `rIso`. Port references: Z₀ at port 1;
 * Z₀ at ports 2, 3 with transformers, else R₂ and R₃ (what the arms are designed to drive).
 */
export function sAt(z0: number, d: WilkDesign, x: number, rIso: number, transformers: boolean): Cx[][] {
  const th = (Math.PI / 2) * x;
  const els: Element[] = [
    { kind: 'tl', a: 0, b: 1, z: d.z02, theta: th },
    { kind: 'tl', a: 0, b: 2, z: d.z03, theta: th },
    { kind: 'y', a: 1, b: 2, y: cx(1 / rIso) },
  ];
  if (hasTransformers(d, transformers)) {
    els.push({ kind: 'tl', a: 1, b: 3, z: d.zt2, theta: th }, { kind: 'tl', a: 2, b: 4, z: d.zt3, theta: th });
    return sMatrix(5, els, [0, 3, 4], [z0, z0, z0]);
  }
  return sMatrix(3, els, [0, 1, 2], [z0, d.r2, d.r3]);
}

export interface Sweep {
  x: number[];
  s11: number[];
  s21: number[];
  s31: number[];
  s23: number[];
  s22: number[];
  s33: number[];
}

export function sweep(z0: number, d: WilkDesign, rIso: number, transformers: boolean, xs: number[]): Sweep {
  const o: Sweep = { x: xs, s11: [], s21: [], s31: [], s23: [], s22: [], s33: [] };
  for (const x of xs) {
    const S = sAt(z0, d, x, rIso, transformers);
    o.s11.push(db(S[0][0]));
    o.s21.push(db(S[1][0]));
    o.s31.push(db(S[2][0]));
    o.s23.push(db(S[1][2]));
    o.s22.push(db(S[1][1]));
    o.s33.push(db(S[2][2]));
  }
  return o;
}

export interface Bands {
  /** |S11| below the target (input match) */
  input: ReturnType<typeof bandAround>;
  /** |S22| and |S33| below the target (output match) */
  output: ReturnType<typeof bandAround>;
  /** |S23| below the target (isolation) */
  isolation: ReturnType<typeof bandAround>;
}

/** Bands (as f/f₀) where the return losses and the isolation each beat `rl` dB (one S evaluation per point). */
export function bands(z0: number, d: WilkDesign, rIso: number, transformers: boolean, rl: number): Bands {
  const lim = 10 ** (-rl / 20);
  const cache = new Map<number, Cx[][]>();
  const S = (x: number) => {
    let v = cache.get(x);
    if (!v) cache.set(x, (v = sAt(z0, d, x, rIso, transformers)));
    return v;
  };
  const inp = (x: number) => abs(S(x)[0][0]) < lim;
  const out = (x: number) => abs(S(x)[1][1]) < lim && abs(S(x)[2][2]) < lim;
  const iso = (x: number) => abs(S(x)[1][2]) < lim;
  // Every line is λ/4 at f₀, so θ → π − θ (x → 2 − x) only conjugates the network: |S| is symmetric about f₀.
  // Scan upwards and mirror the lower edge.
  const sym = (ok: (x: number) => boolean) => {
    const b = bandAround(ok, 1 - 1e-12, 1.999, 0.004);
    return b && { lo: 2 - b.hi, hi: b.hi, openLo: b.openHi, openHi: b.openHi };
  };
  return { input: sym(inp), output: sym(out), isolation: sym(iso) };
}
