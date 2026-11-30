/**
 * Small (magnetic) loop antenna — pure model (no DOM), SI in/out.
 *
 * Radiation resistance of an electrically small loop of N turns and area S (uniform current):
 *   R_r = (8π³η/3)·(N S/λ²)²  (= 20π²(C/λ)⁴N² for a circle with η = 120π) — C. A. Balanis, Antenna Theory,
 *   3rd/4th ed., §5.2 (small circular loop; the result depends only on the area for any small plane loop).
 * Ohmic loss with skin effect and Balanis's proximity form R = (ℓ/(πd))·R_s·(1 + R_p/R_0), ℓ = total conductor length;
 *   R_p/R_0 is the user's proximity factor (G. S. Smith, "Proximity effect in systems of parallel conductors",
 *   J. Appl. Phys. 43(5), 1972; plotted in Balanis §5.2), 0 for a single turn.
 * External inductance (current on the conductor surface, round conductor of radius b):
 *   circle  L = μ0·a·[ln(8a/b) − 2]  (Balanis §5.2; F. W. Grover, Inductance Calculations, 1946);
 *   square  four sides minus the opposite sides, from the mutual inductance of parallel filaments of length ℓ
 *           at distance r: M = (μ0ℓ/2π)[asinh(ℓ/r) − √(1 + r²/ℓ²) + r/ℓ] (Grover), giving (2μ0s/π)[ln(s/b) − 0.774]
 *           for b ≪ s.
 *   Extra turns add the mutual inductances of coaxial loops spaced k·p: Maxwell's formula for coaxial circles,
 *   M = μ0·a·[(2/m − m)K(m) − (2/m)E(m)], m² = 4a²/(4a² + z²) (Grover; Smythe, Static and Dynamic Electricity),
 *   and for squares the parallel-filament formula applied side by side.
 * Internal inductance of a skin-effect conductor: X_int = R_skin (Balanis §5.2).
 * Matched bandwidth of a single-resonance antenna of quality factor Q: FBW = (s − 1)/(Q√s) for SWR ≤ s
 *   (A. D. Yaghjian and S. R. Best, IEEE Trans. AP-53(4), 2005), i.e. 1/(√2 Q) for SWR 2 and 2/Q at half power.
 */

export const C0 = 299_792_458;
export const MU0 = 1.25663706212e-6;
export const ETA0 = MU0 * C0;

/** Complete elliptic integrals K(m), E(m) by the arithmetic–geometric mean (m = modulus k, not k²). */
export function ellipKE(k: number): { K: number; E: number } {
  let a = 1;
  let b = Math.sqrt(1 - k * k);
  let c = k;
  let sum = (c * c) / 2;
  let pow = 0.5;
  for (let i = 0; i < 40 && Math.abs(c) > 1e-16; i++) {
    const an = (a + b) / 2;
    const bn = Math.sqrt(a * b);
    c = (a - b) / 2;
    a = an;
    b = bn;
    pow *= 2;
    sum += pow * c * c;
  }
  const K = Math.PI / (2 * a);
  return { K, E: K * (1 - sum) };
}

/** Mutual inductance of two coaxial circular filaments of radius a, axial spacing z (Maxwell). */
export function mCircles(a: number, z: number): number {
  const m = Math.sqrt((4 * a * a) / (4 * a * a + z * z));
  const { K, E } = ellipKE(m);
  return MU0 * a * ((2 / m - m) * K - (2 / m) * E);
}

/** Mutual inductance of two parallel filaments of length l, side by side at distance r (Grover). */
export function mParallel(l: number, r: number): number {
  const q = l / r;
  return ((MU0 * l) / (2 * Math.PI)) * (Math.asinh(q) - Math.sqrt(1 + 1 / (q * q)) + 1 / q);
}

/** Mutual inductance of two coaxial squares of side s, axial spacing z (r = z for the facing sides). */
export const mSquares = (s: number, z: number): number => 4 * (mParallel(s, z) - mParallel(s, Math.hypot(s, z)));

export type Shape = 'circle' | 'square';

export interface LoopInputs {
  f: number;
  shape: Shape;
  /** loop diameter (circle) or side (square), m */
  size: number;
  /** conductor diameter, m */
  d: number;
  n: number;
  /** turn pitch (centre to centre), m */
  pitch: number;
  sigma: number;
  /** proximity factor R_p/R_0 */
  prox: number;
}

export interface LoopGeom {
  area: number;
  perim: number;
  /** total conductor length */
  len: number;
  lExt: number;
}

export function loopGeom(i: Pick<LoopInputs, 'shape' | 'size' | 'd' | 'n' | 'pitch'>): LoopGeom {
  const b = i.d / 2;
  let self: number;
  let mut = 0;
  if (i.shape === 'circle') {
    const a = i.size / 2;
    self = MU0 * a * (Math.log((8 * a) / b) - 2);
    for (let j = 1; j < i.n; j++) mut += 2 * (i.n - j) * mCircles(a, j * i.pitch);
    return { area: Math.PI * a * a, perim: 2 * Math.PI * a, len: i.n * 2 * Math.PI * a, lExt: i.n * self + mut };
  }
  const s = i.size;
  self = mSquares(s, b);
  for (let j = 1; j < i.n; j++) mut += 2 * (i.n - j) * mSquares(s, j * i.pitch);
  return { area: s * s, perim: 4 * s, len: i.n * 4 * s, lExt: i.n * self + mut };
}

/** Radiation resistance of an N-turn small loop of area S. */
export const radiationResistance = (n: number, area: number, lambda: number): number => ((8 * Math.PI ** 3 * ETA0) / 3) * ((n * area) / (lambda * lambda)) ** 2;

export interface LoopResult extends LoopGeom {
  lambda: number;
  rr: number;
  rs: number;
  rSkin: number;
  rLoss: number;
  lInt: number;
  lTot: number;
  xl: number;
  skinDepth: number;
}

export function calcLoop(i: LoopInputs): LoopResult {
  const g = loopGeom(i);
  const lambda = C0 / i.f;
  const omega = 2 * Math.PI * i.f;
  const rs = Math.sqrt((omega * MU0) / (2 * i.sigma));
  const rSkin = (g.len / (Math.PI * i.d)) * rs;
  const rLoss = rSkin * (1 + i.prox);
  const lInt = rSkin / omega;
  const lTot = g.lExt + lInt;
  return { ...g, lambda, rr: radiationResistance(i.n, g.area, lambda), rs, rSkin, rLoss, lInt, lTot, xl: omega * lTot, skinDepth: Math.sqrt(2 / (omega * MU0 * i.sigma)) };
}

/** SWR ≤ s fractional bandwidth of a matched single-resonance antenna (Yaghjian & Best). */
export const matchedBw = (q: number, s: number): number => (s - 1) / (q * Math.sqrt(s));
