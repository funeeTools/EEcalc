/**
 * Audio transformer — pure model (no DOM), SI in/out, rms values.
 *
 * Ideal transformer (Faraday’s law, one flux linking both windings): V₂/V₁ = N₂/N₁ = 1/n, I₂/I₁ = n, and a load Z₂
 * on the secondary appears at the primary as Z₁ = n²·Z₂ (A. E. Fitzgerald, C. Kingsley, S. D. Umans, Electric
 * Machinery, 6th ed., §2.2–2.3; B. Whitlock, “Audio Transformers”, ch. 11 in G. Ballou, Handbook for Sound
 * Engineers, 4th ed., 2008).
 *
 * Real audio transformer — the low-frequency/high-frequency equivalent circuit referred to the primary (Whitlock,
 * op. cit.; Fitzgerald §2.4): source R_s, primary winding resistance R₁, primary (magnetising) inductance L_p in
 * shunt, leakage inductance L_lk in series, secondary resistance n²R₂, the secondary shunt capacitance C₂ referred
 * as C₂/n², and the load n²R_L. The page evaluates this ladder exactly at every frequency.
 *   • mid-band (L_p open, L_lk short, C open): V₂/V₁ = n·R_L / (R₁ + n²(R₂ + R_L))
 *   • insertion loss: the mid-band output relative to an ideal transformer with the same ratio, source and load:
 *       IL = 20·log₁₀[(R_s + n²R_L) / (R_s + R₁ + n²(R₂ + R_L))]
 *   • low-frequency corner (L_p against the source and the reflected load in parallel, first order):
 *       f_L = (R_s + R₁) ‖ n²(R₂ + R_L) / (2π L_p)
 *   • high-frequency corner without capacitance: f_H = (R_s + R₁ + n²(R₂ + R_L)) / (2π L_lk); with C₂ the leakage
 *     and capacitance resonate at 1/(2π√(L_lk·C₂/n²)).
 *
 * Constant-voltage (70.7 V / 100 V) distribution: each loudspeaker transformer tap draws P from the line voltage V,
 * so its primary impedance is Z = V²/P, the total load on the amplifier is V²/ΣP, and the speaker winding delivers
 * √(P·Z_spk) (Ballou, op. cit., constant-voltage distribution).
 */

export interface Cx {
  re: number;
  im: number;
}
const cx = (re: number, im = 0): Cx => ({ re, im });
const add = (a: Cx, b: Cx): Cx => cx(a.re + b.re, a.im + b.im);
const mul = (a: Cx, b: Cx): Cx => cx(a.re * b.re - a.im * b.im, a.re * b.im + a.im * b.re);
const div = (a: Cx, b: Cx): Cx => {
  const d = b.re * b.re + b.im * b.im;
  return cx((a.re * b.re + a.im * b.im) / d, (a.im * b.re - a.re * b.im) / d);
};
const par = (a: Cx, b: Cx): Cx => div(mul(a, b), add(a, b));
export const abs = (a: Cx) => Math.hypot(a.re, a.im);

export interface LineXfmr {
  /** turns ratio N₁/N₂ */
  n: number;
  rs: number;
  r1: number;
  r2: number;
  /** load resistance on the secondary */
  rl: number;
  /** primary inductance, H */
  lp: number;
  /** leakage inductance referred to the primary, H (0 = none) */
  llk: number;
  /** shunt capacitance across the secondary, F (0 = none) */
  c2: number;
}

/** Reflected load and series branch at angular frequency w (primary side). */
function branch(k: LineXfmr, w: number) {
  const n2 = k.n * k.n;
  const zc = k.c2 > 0 ? cx(0, -n2 / (w * k.c2)) : null;
  const zl = zc ? par(cx(n2 * k.rl), zc) : cx(n2 * k.rl);
  const zb = add(cx(n2 * k.r2, w * k.llk), zl);
  const za = w > 0 ? par(cx(0, w * k.lp), zb) : cx(0);
  return { zl, zb, za };
}

/** Complex V₂/V_s (source EMF behind R_s) at frequency f. */
export function gainFromSource(k: LineXfmr, f: number): Cx {
  const { zl, zb, za } = branch(k, 2 * Math.PI * f);
  const va = div(za, add(cx(k.rs + k.r1), za)); // V_A / V_s at the node after R₁
  return mul(div(mul(va, zl), zb), cx(1 / k.n)); // V_B = V_A·Z_L'/Z_b, V₂ = V_B/n
}

/** Impedance seen at the primary terminals at frequency f (without the source). */
export function inputImpedance(k: LineXfmr, f: number): Cx {
  return add(cx(k.r1), branch(k, 2 * Math.PI * f).za);
}

export const zinMid = (k: LineXfmr) => k.r1 + k.n * k.n * (k.r2 + k.rl);
/** Mid-band V₂/V₁ (primary-terminal voltage). */
export const ratioMid = (k: LineXfmr) => (k.n * k.rl) / zinMid(k);
/** Mid-band V₂/V_s. */
export const gainMid = (k: LineXfmr) => (k.n * k.rl) / (k.rs + zinMid(k));
/** Insertion loss in dB (negative = loss) against an ideal transformer of the same ratio, source and load. */
export const insertionLossDb = (k: LineXfmr) => 20 * Math.log10((k.rs + k.n * k.n * k.rl) / (k.rs + zinMid(k)));
/** First-order low-frequency corner set by L_p. */
export const fLowEst = (k: LineXfmr) => {
  const a = k.rs + k.r1;
  const b = k.n * k.n * (k.r2 + k.rl);
  return (a * b) / (a + b) / (2 * Math.PI * k.lp);
};
/** First-order high-frequency corner set by the leakage inductance alone (no capacitance). */
export const fHighLeak = (k: LineXfmr) => (k.llk > 0 ? (k.rs + zinMid(k)) / (2 * Math.PI * k.llk) : Infinity);
/** Leakage-capacitance resonance (Infinity when either is absent). */
export const fRes = (k: LineXfmr) => (k.llk > 0 && k.c2 > 0 ? 1 / (2 * Math.PI * Math.sqrt((k.llk * k.c2) / (k.n * k.n))) : Infinity);

/** Response relative to the mid-band gain, dB. */
export const relDb = (k: LineXfmr, f: number) => 20 * Math.log10(abs(gainFromSource(k, f)) / gainMid(k));

export const logspace = (a: number, b: number, n: number) => Array.from({ length: n }, (_, i) => a * (b / a) ** (i / (n - 1)));

function bisectLog(g: (f: number) => number, lo: number, hi: number): number {
  let a = Math.log(lo);
  let b = Math.log(hi);
  const ga = g(lo);
  for (let i = 0; i < 100 && b - a > 1e-13; i++) {
    const m = (a + b) / 2;
    if (g(Math.exp(m)) * ga > 0) a = m;
    else b = m;
  }
  return Math.exp((a + b) / 2);
}

export interface Band {
  /** −3 dB points relative to mid-band (null: none in 1 mHz … 10 GHz) */
  fL: number | null;
  fH: number | null;
  /** largest response above mid-band (dB) and where */
  peakDb: number;
  fPeak: number;
  /** true when the response never reaches within 3 dB of the mid-band gain */
  noPassband: boolean;
}

/** −3 dB band edges and the response peak, found on the exact ladder response. */
export function band(k: LineXfmr): Band {
  const grid = logspace(1e-3, 1e10, 521);
  const rg = grid.map((f) => relDb(k, f));
  let iG = 0;
  for (let i = 1; i < rg.length; i++) if (rg[i] > rg[iG]) iG = i;
  // Always refine the maximum before deciding whether there is a passband: a narrow passband can peak between
  // grid points (review 2026-11-30). Golden-section search on log f across the neighbouring grid cells.
  let a = Math.log(grid[Math.max(0, iG - 1)]);
  let b = Math.log(grid[Math.min(grid.length - 1, iG + 1)]);
  const gr = (Math.sqrt(5) - 1) / 2;
  for (let i = 0; i < 100 && b - a > 1e-12; i++) {
    const x1 = b - gr * (b - a);
    const x2 = a + gr * (b - a);
    if (relDb(k, Math.exp(x1)) > relDb(k, Math.exp(x2))) b = x2;
    else a = x1;
  }
  let fPeak = Math.exp((a + b) / 2);
  let peakDb = relDb(k, fPeak);
  if (rg[iG] >= peakDb) {
    fPeak = grid[iG];
    peakDb = rg[iG];
  }
  const lim = -10 * Math.log10(2);
  if (peakDb < lim) return { fL: null, fH: null, peakDb, fPeak, noPassband: true };
  // grid with the refined peak inserted, so the −3 dB crossings are bracketed on both sides of it
  const fs = [...grid.filter((f) => f < fPeak), fPeak, ...grid.filter((f) => f > fPeak)];
  const r = fs.map((f) => (f === fPeak ? peakDb : relDb(k, f)));
  const iMax = fs.indexOf(fPeak);
  const g = (f: number) => relDb(k, f) - lim;
  let fL: number | null = null;
  for (let i = iMax; i > 0; i--)
    if (r[i - 1] < lim) {
      fL = bisectLog(g, fs[i - 1], fs[i]);
      break;
    }
  let fH: number | null = null;
  for (let i = iMax; i < fs.length - 1; i++)
    if (r[i + 1] < lim) {
      fH = bisectLog(g, fs[i], fs[i + 1]);
      break;
    }
  return { fL, fH, peakDb, fPeak, noPassband: false };
}

// ── constant-voltage lines
export const tapImpedance = (v: number, p: number) => (v * v) / p;
export const tapPower = (v: number, z: number) => (v * v) / z;
