/**
 * Reactance — equations only (SI in/out).
 *
 * Ideal inductor and capacitor in sinusoidal steady state (Hayt, Kemmerly & Durbin, Engineering Circuit Analysis,
 * 8th ed., ch. 10 "Sinusoidal steady-state analysis": phasor impedance and admittance):
 *   Z_L = jωL, X_L = ωL;  Z_C = 1/(jωC) = −j/(ωC), |X_C| = 1/(ωC);  ω = 2πf.
 * Combinations:
 *   series  Z = R + j(ωL − 1/(ωC))
 *   parallel Y = 1/R + j(ωC − 1/(ωL)); the lossless L‖C alone has X = ωL / (1 − ω²LC).
 * X_L = X_C at ω₀ = 1/√(LC).
 * The inverses below are exact algebraic solutions of the same equations (no approximation).
 */

export type Topology = 'L' | 'C' | 'series' | 'parallel';

export interface Cx {
  re: number;
  im: number;
}

/** |1 − ω²LC| below this is treated as exact resonance */
export const RES_TOL = 1e-12;

export const omega = (f: number) => 2 * Math.PI * f;
export const xl = (f: number, l: number) => omega(f) * l;
export const xc = (f: number, c: number) => 1 / (omega(f) * c);

/** Signed reactance of the lossless part (L, C, L+C in series, or L‖C). ±∞ at parallel resonance. */
export function xNet(t: Topology, f: number, l: number, c: number): number {
  const w = omega(f);
  switch (t) {
    case 'L': return w * l;
    case 'C': return -1 / (w * c);
    case 'series': return w * l - 1 / (w * c);
    case 'parallel': {
      // within rounding of resonance (|1 − ω²LC| < 10⁻¹²) the reactance is ∞, not ±10¹⁷ Ω of float noise
      const den = 1 - w * w * l * c;
      return Math.abs(den) < RES_TOL ? Infinity : (w * l) / den;
    }
  }
}

/** Complex impedance including the resistance: series R for L, C and series; R across the tank for parallel (null = none). */
export function impedance(t: Topology, f: number, l: number, c: number, rs: number, rp: number | null): Cx {
  if (t !== 'parallel') return { re: rs, im: xNet(t, f, l, c) };
  const w = omega(f);
  const g = rp == null ? 0 : 1 / rp;
  const den = 1 - w * w * l * c;
  const b = Math.abs(den) < RES_TOL ? 0 : -den / (w * l); // ωC − 1/(ωL), snapped to 0 at resonance
  const m = g * g + b * b;
  if (m === 0) return { re: Infinity, im: 0 };
  return { re: g / m, im: -b / m };
}

/** L for a target signed reactance x at f (null when no positive L exists). */
export function lFor(t: Topology, x: number, f: number, c: number): number | null {
  const w = omega(f);
  let l: number;
  if (t === 'L') l = x / w;
  else if (t === 'series') l = (x + 1 / (w * c)) / w;
  else if (t === 'parallel') l = x / (w * (1 + x * w * c));
  else return null;
  return l > 0 && Number.isFinite(l) ? l : null;
}

/** C for a target signed reactance x at f (null when no positive C exists). */
export function cFor(t: Topology, x: number, f: number, l: number): number | null {
  const w = omega(f);
  let c: number;
  if (t === 'C') c = -1 / (w * x);
  else if (t === 'series') c = 1 / (w * (w * l - x));
  else if (t === 'parallel') c = (1 - (w * l) / x) / (w * w * l);
  else return null;
  return c > 0 && Number.isFinite(c) ? c : null;
}

/** f for a target signed reactance x (null when no positive frequency gives it). */
export function fFor(t: Topology, x: number, l: number, c: number): number | null {
  let w: number;
  if (t === 'L') w = x / l;
  else if (t === 'C') w = -1 / (x * c);
  // series: LC·ω² − xC·ω − 1 = 0, positive root (written to avoid cancellation)
  else if (t === 'series') w = x >= 0 ? (x * c + Math.sqrt(x * x * c * c + 4 * l * c)) / (2 * l * c) : 2 / (Math.sqrt(x * x * c * c + 4 * l * c) - x * c);
  // parallel: xLC·ω² + L·ω − x = 0; the positive root lies below ω₀ for x > 0 and above it for x < 0
  else {
    if (x === 0) return null;
    const q = Math.sqrt(l * l + 4 * l * c * x * x);
    w = x > 0 ? (2 * x) / (l + q) : (l + q) / (2 * -x * l * c);
  }
  const f = w / (2 * Math.PI);
  return f > 0 && Number.isFinite(f) ? f : null;
}

export const f0Of = (l: number, c: number) => 1 / (2 * Math.PI * Math.sqrt(l * c));
