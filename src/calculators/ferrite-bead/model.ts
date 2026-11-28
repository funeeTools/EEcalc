/**
 * Ferrite bead — equations (pure, SI in / SI out).
 *
 * Equivalent circuit (J. Eco, A. Limjoco, "Ferrite Bead Demystified", Analog Devices AN-1368, 2016;
 * the same simplified model is used in Würth Elektronik ANP045 and TI's bead application notes):
 *
 *   Z_bead(ω) = R_dc + ( 1/R_ac + 1/(jωL) + jωC_p )⁻¹
 *
 *   L dominates below the self-resonance f₀ = 1/(2π√(L·C_p)), R_ac (the core loss) at f₀, C_p above.
 *   AN-1368 fits a TE BMB2A1000LN2: R_dc 300 mΩ, R_ac 1.082 kΩ, L 1.208 µH (X_L 233 Ω at 30.7 MHz),
 *   C_p 1.678 pF (|X_C| 118.1 Ω at 803 MHz).
 *
 * Fit from three datasheet numbers (Würth WE-CBF datasheets list |Z| at 100 MHz, Z_max and the frequency of
 * Z_max): at f₀ the parallel part is purely resistive, so R_ac = Z_max − R_dc and L·C_p = 1/(2πf_max)².
 * |Z(100 MHz)| = Z₁₀₀ then fixes L in closed form. With G = 1/R_ac, a = R_dc and the parallel susceptance
 * B = ωC_p − 1/(ωL):
 *
 *   |a + 1/(G + jB)|² = Z₁₀₀²   ⇔   G² + B² = (1 + 2aG) / (Z₁₀₀² − a²)
 *
 * (multiply out with v = G² + B²: the quadratic in v loses its constant term), and B = (x² − 1)/(ωL) with
 * x = f/f₀, so L = |x² − 1| / (ω·|B|), C_p = 1/((2πf₀)²·L).
 *
 * DC bias: the ferrite's permeability falls with DC current, so L falls (AN-1368 §"DC bias"). The page takes the
 * derating from the datasheet's bias curve, either as L(I)/L(0) or as |Z(100 MHz)| at the bias current; for the
 * latter the parallel part keeps R_ac and C_p and 1/(ωL_b) = ωC_p + |B| (the inductive branch: a lower L puts
 * f₀ above 100 MHz).
 *
 * Filter: source R_s → bead → shunt (decoupling C with ESR + ESL, load R_L, optional damping). The transfer is
 * compared with the source wired straight to the load (CISPR 17-style insertion loss), so a negative insertion
 * loss is gain: the bead–capacitor resonance peaking.
 *
 * Damping (R. W. Erickson, D. Maksimović, Fundamentals of Power Electronics, 2nd ed., 2001, §10.4.1, after
 * R. D. Middlebrook): an R_d–C_d branch across C (n = C_d/C) has the optimum
 *   R_d,opt = R₀ √( (2 + n)(4 + 3n) / (2n²(4 + n)) ),   peak output impedance R₀ √(2(2 + n)) / n,  R₀ = √(L/C).
 */

import { type Cx, abs, add, cx, div, inv } from '@/core/math/complex';

export const TWO_PI = 2 * Math.PI;
export const F_DS = 100e6; // datasheet reference frequency for |Z|

export interface BeadParams {
  l: number;
  cp: number;
  rac: number;
  rdc: number;
}

/** Bead impedance at f, with the inductance multiplied by kL (DC-bias derating, 1 = none). */
export function zBead(p: BeadParams, f: number, kL = 1): Cx {
  const w = TWO_PI * f;
  const y = cx(1 / p.rac, w * p.cp - 1 / (w * p.l * kL));
  return add(cx(p.rdc), inv(y));
}

export const selfResonance = (l: number, cp: number) => 1 / (TWO_PI * Math.sqrt(l * cp));

/** |B| of the parallel part that gives |Z| = zT with series a and parallel conductance g (null when impossible). */
export function susceptanceFor(zT: number, a: number, g: number): number | null {
  const v = (1 + 2 * a * g) / (zT * zT - a * a);
  const b2 = v - g * g;
  if (!(zT > a) || !(b2 >= 0)) return null;
  return Math.sqrt(b2);
}

export type FitResult = { ok: true; p: BeadParams } | { ok: false; why: 'zmax' | 'rdc' | 'f100' };

/** L, C_p, R_ac from |Z| at 100 MHz, Z_max and its frequency, and R_dc. */
export function fitDatasheet(z100: number, zmax: number, fmax: number, rdc: number): FitResult {
  if (!(zmax > rdc)) return { ok: false, why: 'rdc' };
  const rac = zmax - rdc;
  if (Math.abs(fmax / F_DS - 1) < 0.01) return { ok: false, why: 'f100' };
  if (!(z100 < zmax) || !(z100 > rdc)) return { ok: false, why: 'zmax' };
  const b = susceptanceFor(z100, rdc, 1 / rac);
  if (b == null || !(b > 0)) return { ok: false, why: 'zmax' };
  const x = F_DS / fmax;
  const l = Math.abs(x * x - 1) / (TWO_PI * F_DS * b);
  const cp = 1 / ((TWO_PI * fmax) ** 2 * l);
  return { ok: true, p: { l, cp, rac, rdc } };
}

/** L under bias from the datasheet |Z(100 MHz)| at that current (R_ac and C_p kept); null if not reachable. */
export function lFromBiasedZ(p: BeadParams, z100b: number): number | null {
  const b = susceptanceFor(z100b, p.rdc, 1 / p.rac);
  if (b == null) return null;
  const w = TWO_PI * F_DS;
  return 1 / (w * (w * p.cp + b));
}

export type Damping = 'none' | 'rc' | 'par' | 'esr';

export interface FilterParams {
  bead: BeadParams;
  kL: number;
  rs: number;
  rl: number;
  /** decoupling capacitor after the bead (0 = none) */
  c: number;
  esr: number;
  esl: number;
  damping: Damping;
  rd: number;
  cd: number;
}

/** Shunt impedance at the bead output (capacitor branch ∥ load ∥ damping branch). */
function shunt(p: FilterParams, f: number): Cx {
  const w = TWO_PI * f;
  let y = cx(1 / p.rl);
  if (p.c > 0) {
    const r = p.esr + (p.damping === 'esr' ? p.rd : 0);
    y = add(y, inv(cx(r, w * p.esl - 1 / (w * p.c))));
  }
  if (p.damping === 'rc' && p.cd > 0) y = add(y, inv(cx(p.rd, -1 / (w * p.cd))));
  return inv(y);
}

/** V_load / V_source with the filter. */
export function transfer(p: FilterParams, f: number): Cx {
  let zb = zBead(p.bead, f, p.kL);
  if (p.damping === 'par') zb = inv(add(inv(zb), cx(1 / p.rd)));
  const zs = shunt(p, f);
  return div(zs, add(cx(p.rs), add(zb, zs)));
}

/** Insertion loss of the whole filter (dB): load voltage with the source wired straight to the load ÷ with the filter. */
export function filterIL(p: FilterParams, f: number): number {
  const h0 = p.rl / (p.rs + p.rl);
  return 20 * Math.log10(h0 / abs(transfer(p, f)));
}

/** Insertion loss of the bead alone between R_s and R_L (dB). */
export function beadIL(b: BeadParams, kL: number, rs: number, rl: number, f: number): number {
  const z = zBead(b, f, kL);
  return 20 * Math.log10(abs(add(cx(rs + rl), z)) / (rs + rl));
}

export const F_LO = 1e3;
export const F_HI = 1e10;

/** Largest gain (−IL, dB) of the filter over fLo … fHi (default 1 kHz … 10 GHz) and its frequency (log scan + golden-section polish). */
export function peakGain(p: FilterParams, fHi = F_HI, fLo = F_LO, n = 200): { g: number; f: number } {
  // a lightly damped LC peak can be narrower than the grid step: also try the textbook resonances
  const seeds = p.c > 0 ? [1 / (TWO_PI * Math.sqrt(p.bead.l * p.kL * p.c)), ...(p.damping === 'rc' ? [1 / (TWO_PI * Math.sqrt(p.bead.l * p.kL * (p.c + p.cd)))] : [])] : [];
  const g = (lf: number) => -filterIL(p, 10 ** lf);
  const a = Math.log10(fLo);
  const b = Math.log10(Math.max(fHi, fLo * 10));
  let best = -Infinity;
  let k0 = 0;
  for (let k = 0; k <= n; k++) {
    const v = g(a + ((b - a) * k) / n);
    if (v > best) {
      best = v;
      k0 = k;
    }
  }
  let lo = a + ((b - a) * Math.max(k0 - 1, 0)) / n;
  let hi = a + ((b - a) * Math.min(k0 + 1, n)) / n;
  let xb = a + ((b - a) * k0) / n;
  for (const f of seeds) {
    const x = Math.log10(f);
    if (!(x > a && x < b)) continue;
    const v = g(x);
    if (v > best) {
      best = v;
      xb = x;
      lo = Math.max(a, x - (b - a) / n);
      hi = Math.min(b, x + (b - a) / n);
    }
  }
  const phi = (Math.sqrt(5) - 1) / 2;
  let x1 = hi - phi * (hi - lo);
  let x2 = lo + phi * (hi - lo);
  let g1 = g(x1);
  let g2 = g(x2);
  for (let i = 0; i < 60 && hi - lo > 1e-12; i++) {
    if (g1 > g2) {
      hi = x2;
      x2 = x1;
      g2 = g1;
      x1 = hi - phi * (hi - lo);
      g1 = g(x1);
    } else {
      lo = x1;
      x1 = x2;
      g1 = g2;
      x2 = lo + phi * (hi - lo);
      g2 = g(x2);
    }
  }
  const xm = (lo + hi) / 2;
  const gm = g(xm);
  if (gm >= best) return { g: gm, f: 10 ** xm };
  return { g: best, f: 10 ** xb };
}

/** Erickson & Maksimović §10.4.1 optimum R–C_b damping: R_opt and the peak output impedance, for n = C_d/C. */
export function optimumDamping(l: number, c: number, n: number): { r0: number; rOpt: number; zPeak: number } {
  const r0 = Math.sqrt(l / c);
  return { r0, rOpt: r0 * Math.sqrt(((2 + n) * (4 + 3 * n)) / (2 * n * n * (4 + n))), zPeak: (r0 * Math.sqrt(2 * (2 + n))) / n };
}
