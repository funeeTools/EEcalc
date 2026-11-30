/**
 * Thermal resistance network: one heat source, a shared series path from the junction to a split node, and up to
 * three parallel paths from there to the ambient air. Pure; temperatures °C, R in °C/W (= K/W), SI lengths.
 *
 * Steady state, the electrical analogy (Incropera, Fundamentals of Heat and Mass Transfer, ch. 3: series and
 * parallel thermal circuits): R in series add, parallel paths combine as conductances, the heat splits in
 * proportion to each path's conductance.
 *
 *   conduction through a slab     R = L/(k·A)         (Incropera eq. 3.6)
 *   convection from a surface     R = 1/(h·A)         (Incropera eq. 3.9)
 *   spreading from a centred source into a plate on a sink (S. Lee, S. Song, V. Au, K. P. Moran, 1995; as
 *   summarised by S. Lee, "Calculating spreading resistance in heat sinks", Electronics Cooling, Jan. 1998):
 *     a = √(A_s/π), b = √(A_p/π), ε = a/b, τ = t/b, Bi = 1/(π·k·b·R₀), λ = π + 1/(ε√π)
 *     Φ = (tanh(λτ) + λ/Bi) / (1 + (λ/Bi)·tanh(λτ))
 *     ψ_max = ετ/√π + (1 − ε)·Φ/√π,   R_c = ψ_max/(√π·k·a),   R_total = R₀ + R_c
 *   R_c includes the 1-D conduction through the plate (the ετ/√π term equals t/(k·A_p)) and refers to the peak
 *   source temperature. Lee (1998) quotes about 5 % for aspect ratios up to 2.5; against an exact Bessel-series solution
 *   (review 2026-11-30) that holds for τ ≥ 0.1 and Bi ≤ 0.1, with +25 % at ε 0.05, τ 0.02, Bi 1 and −10 % at ε 0.05, τ 0.1, Bi 0.01.
 */

export type ElemKind = 'value' | 'cond' | 'conv' | 'spread';
export type PathId = 'S' | 'A' | 'B' | 'C';
export const PATHS: PathId[] = ['S', 'A', 'B', 'C'];
export const BRANCHES: Exclude<PathId, 'S'>[] = ['A', 'B', 'C'];

export interface Elem {
  name: string;
  path: PathId;
  kind: ElemKind;
  /** Direct value, °C/W */
  r: number;
  /** Conductivity, W/(m·K) (conduction, spreading) */
  k: number;
  /** Thickness, m (conduction) */
  l: number;
  /** Area, m² (conduction, convection) */
  a: number;
  /** Heat transfer coefficient, W/(m²·K) (convection) */
  h: number;
  /** Spreading: source area, plate area, plate thickness, sink resistance under the plate */
  as: number;
  ap: number;
  t: number;
  r0: number;
}

export const conductionR = (l: number, k: number, a: number): number => l / (k * a);
export const convectionR = (h: number, a: number): number => 1 / (h * a);

export interface Spreading {
  eps: number;
  tau: number;
  bi: number;
  lambda: number;
  phi: number;
  psiMax: number;
  /** Spreading + plate conduction, °C/W */
  rc: number;
  /** R₀ + R_c */
  total: number;
}

export function leeSpreading(as: number, ap: number, t: number, k: number, r0: number): Spreading {
  const a = Math.sqrt(as / Math.PI);
  const b = Math.sqrt(ap / Math.PI);
  const sp = Math.sqrt(Math.PI);
  const eps = a / b;
  const tau = t / b;
  const bi = 1 / (Math.PI * k * b * r0);
  const lambda = Math.PI + 1 / (eps * sp);
  const th = Math.tanh(lambda * tau);
  const phi = (th + lambda / bi) / (1 + (lambda / bi) * th);
  const psiMax = (eps * tau) / sp + ((1 - eps) * phi) / sp;
  const rc = psiMax / (sp * k * a);
  return { eps, tau, bi, lambda, phi, psiMax, rc, total: r0 + rc };
}

export function elemR(e: Elem): number {
  switch (e.kind) {
    case 'value':
      return e.r;
    case 'cond':
      return conductionR(e.l, e.k, e.a);
    case 'conv':
      return convectionR(e.h, e.a);
    case 'spread':
      return leeSpreading(e.as, e.ap, e.t, e.k, e.r0).total;
  }
}

export interface ElemOut {
  r: number;
  /** Heat through the element, W */
  q: number;
  dT: number;
  /** Temperature on the junction side and on the ambient side */
  tHot: number;
  tCold: number;
}

export interface BranchOut {
  id: Exclude<PathId, 'S'>;
  r: number;
  q: number;
  share: number;
  count: number;
}

export interface NetOut {
  rShared: number;
  rPar: number;
  rTotal: number;
  tj: number;
  tSplit: number;
  branches: BranchOut[];
  elems: ElemOut[];
}

/** Junction-to-ambient resistance of the network (R values given per element) */
export function totalR(rs: number[], paths: PathId[]): { rShared: number; rPar: number; rTotal: number; rb: Map<string, number> } {
  let rShared = 0;
  const rb = new Map<string, number>();
  rs.forEach((r, i) => {
    if (paths[i] === 'S') rShared += r;
    else rb.set(paths[i], (rb.get(paths[i]) ?? 0) + r);
  });
  let rPar = 0;
  if (rb.size) {
    const vals = [...rb.values()];
    rPar = vals.some((v) => v === 0) ? 0 : 1 / vals.reduce((g, v) => g + 1 / v, 0);
  }
  return { rShared, rPar, rTotal: rShared + rPar, rb };
}

export function solveNetwork(rs: number[], paths: PathId[], p: number, ta: number): NetOut {
  const { rShared, rPar, rTotal, rb } = totalR(rs, paths);
  const tSplit = ta + p * rPar;
  const tj = tSplit + p * rShared;
  const zero = [...rb.values()].filter((v) => v === 0).length;
  const branches: BranchOut[] = BRANCHES.filter((id) => rb.has(id)).map((id) => {
    const r = rb.get(id)!;
    const q = zero ? (r === 0 ? p / zero : 0) : (p * rPar) / r;
    return { id, r, q, share: p > 0 ? q / p : rPar > 0 ? rPar / r : 0, count: paths.filter((x) => x === id).length };
  });
  const elems: ElemOut[] = rs.map(() => ({ r: 0, q: 0, dT: 0, tHot: 0, tCold: 0 }));
  // shared path: junction upward to the split node
  let t = tj;
  rs.forEach((r, i) => {
    if (paths[i] !== 'S') return;
    elems[i] = { r, q: p, dT: p * r, tHot: t, tCold: t - p * r };
    t -= p * r;
  });
  // each parallel path: split node upward to the ambient
  for (const b of branches) {
    let tb = tSplit;
    rs.forEach((r, i) => {
      if (paths[i] !== b.id) return;
      elems[i] = { r, q: b.q, dT: b.q * r, tHot: tb, tCold: tb - b.q * r };
      tb -= b.q * r;
    });
  }
  return { rShared, rPar, rTotal, tj, tSplit, branches, elems };
}
