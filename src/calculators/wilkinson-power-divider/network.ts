/**
 * Small exact network solver for ideal (lossless TEM) transmission-line circuits — pure, no DOM.
 * Shared by the Wilkinson divider, the directional-coupler and the balun/transformer pages.
 *
 * Nodal analysis: every element adds to the node admittance matrix (ground is node −1). A lossless line
 * of impedance Z and electrical length θ between nodes a and b (both referred to ground) is the 2-port
 *   Y = (1/Z)·[ −j·cot θ   j/sin θ ;  j/sin θ   −j·cot θ ]
 * (Pozar, Microwave Engineering 4e, §4.4). Each port is terminated in its real reference
 * impedance; inverting the terminated matrix gives Z_t, and S_jk = 2·Z_t,jk/√(R_j R_k) − δ_jk
 * (incident power waves a = (V + R·I)/(2√R) for a real reference R).
 */

export interface Cx {
  re: number;
  im: number;
}

export const cx = (re: number, im = 0): Cx => ({ re, im });
export const add = (a: Cx, b: Cx): Cx => ({ re: a.re + b.re, im: a.im + b.im });
export const sub = (a: Cx, b: Cx): Cx => ({ re: a.re - b.re, im: a.im - b.im });
export const mul = (a: Cx, b: Cx): Cx => ({ re: a.re * b.re - a.im * b.im, im: a.re * b.im + a.im * b.re });
export const div = (a: Cx, b: Cx): Cx => {
  const d = b.re * b.re + b.im * b.im;
  return { re: (a.re * b.re + a.im * b.im) / d, im: (a.im * b.re - a.re * b.im) / d };
};
export const abs = (a: Cx): number => Math.hypot(a.re, a.im);
export const scale = (a: Cx, k: number): Cx => ({ re: a.re * k, im: a.im * k });
/** |x| in dB (20·log10), floored at −200 dB so a perfect null stays finite */
export const db = (a: Cx | number): number => 20 * Math.log10(Math.max(typeof a === 'number' ? Math.abs(a) : abs(a), 1e-10));

export type Element =
  /** admittance y between nodes a and b (b = −1: to ground) */
  | { kind: 'y'; a: number; b: number; y: Cx }
  /** lossless line Z, θ (rad) between a and b, both referred to ground */
  | { kind: 'tl'; a: number; b: number; z: number; theta: number };

/** Complex Gaussian elimination with partial pivoting; solves A·X = B for every column of B (A is consumed). */
export function solveMulti(A: Cx[][], B: Cx[][]): Cx[][] {
  const n = A.length;
  const m = B[0].length;
  const M = A.map((r, i) => [...r, ...B[i]]);
  for (let c = 0; c < n; c++) {
    let p = c;
    for (let r = c + 1; r < n; r++) if (abs(M[r][c]) > abs(M[p][c])) p = r;
    [M[c], M[p]] = [M[p], M[c]];
    const piv = M[c][c];
    if (!(abs(piv) > 0)) throw new Error('network: singular nodal matrix');
    for (let r = c + 1; r < n; r++) {
      const f = div(M[r][c], piv);
      if (f.re === 0 && f.im === 0) continue;
      for (let k = c; k < n + m; k++) M[r][k] = sub(M[r][k], mul(f, M[c][k]));
    }
  }
  const X: Cx[][] = Array.from({ length: n }, () => new Array(m));
  for (let j = 0; j < m; j++)
    for (let i = n - 1; i >= 0; i--) {
      let s = M[i][n + j];
      for (let k = i + 1; k < n; k++) s = sub(s, mul(M[i][k], X[k][j]));
      X[i][j] = div(s, M[i][i]);
    }
  return X;
}

/** Single right-hand side. */
export function solveCx(A: Cx[][], rhs: Cx[]): Cx[] {
  return solveMulti(A, rhs.map((v) => [v])).map((r) => r[0]);
}

/** θ nudged off multiples of π, where the line's Y matrix is singular (the answer is continuous there). */
const safeTheta = (t: number) => (Math.abs(Math.sin(t)) < 1e-9 ? t + 1e-9 : t);

/** Node admittance matrix of the elements. */
export function nodalMatrix(n: number, els: Element[]): Cx[][] {
  const Y: Cx[][] = Array.from({ length: n }, () => Array.from({ length: n }, () => cx(0)));
  const put = (i: number, j: number, v: Cx) => {
    if (i >= 0 && j >= 0) Y[i][j] = add(Y[i][j], v);
  };
  for (const e of els) {
    if (e.kind === 'y') {
      put(e.a, e.a, e.y);
      put(e.b, e.b, e.y);
      put(e.a, e.b, scale(e.y, -1));
      put(e.b, e.a, scale(e.y, -1));
    } else {
      const t = safeTheta(e.theta);
      const self = cx(0, -1 / (e.z * Math.tan(t)));
      const mut = cx(0, 1 / (e.z * Math.sin(t)));
      put(e.a, e.a, self);
      put(e.b, e.b, self);
      put(e.a, e.b, mut);
      put(e.b, e.a, mut);
    }
  }
  return Y;
}

/**
 * Full S-matrix of a network: `ports` are node indices, `zref` their real reference impedances.
 * Column k is found by driving port k (Norton current 2/√R_k) with every port terminated.
 */
export function sMatrix(n: number, els: Element[], ports: number[], zref: number[]): Cx[][] {
  const Y = nodalMatrix(n, els);
  ports.forEach((p, j) => (Y[p][p] = add(Y[p][p], cx(1 / zref[j]))));
  const B = Array.from({ length: n }, () => ports.map(() => cx(0)));
  ports.forEach((p, k) => (B[p][k] = cx(2 / Math.sqrt(zref[k]))));
  const V = solveMulti(Y, B);
  return ports.map((p, j) => ports.map((_, k) => sub(scale(V[p][k], 1 / Math.sqrt(zref[j])), cx(j === k ? 1 : 0))));
}

/** Input impedance at node `p` of a network with no other excitation (all other nodes floating or loaded by els). */
export function inputImpedance(n: number, els: Element[], p: number): Cx {
  const Y = nodalMatrix(n, els);
  const rhs = Array.from({ length: n }, () => cx(0));
  rhs[p] = cx(1);
  return solveCx(Y, rhs)[p];
}

/** Return loss (dB, positive) of a reflection coefficient */
export const returnLoss = (g: Cx) => -db(g);

/**
 * Frequency band around x = 1 (f/f₀) in which `ok(x)` holds, scanning outwards on a fine grid and
 * refining each edge by bisection. Returns null when it does not hold at x = 1; an edge that never
 * fails within [xLo, xHi] is returned as that limit with `open` set.
 */
export function bandAround(ok: (x: number) => boolean, xLo = 1e-3, xHi = 1.999, step = 0.002): { lo: number; hi: number; openLo: boolean; openHi: boolean } | null {
  if (!ok(1)) return null;
  const edge = (dir: 1 | -1, lim: number): { x: number; open: boolean } => {
    let a = 1;
    for (let x = 1 + dir * step; dir > 0 ? x <= lim : x >= lim; x += dir * step) {
      if (!ok(x)) {
        let lo = a;
        let hi = x;
        for (let i = 0; i < 30; i++) {
          const m = (lo + hi) / 2;
          if (ok(m)) lo = m;
          else hi = m;
        }
        return { x: (lo + hi) / 2, open: false };
      }
      a = x;
    }
    return { x: lim, open: true };
  };
  const lo = edge(-1, xLo);
  const hi = edge(1, xHi);
  return { lo: lo.x, hi: hi.x, openLo: lo.open, openHi: hi.open };
}
