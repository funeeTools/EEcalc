/**
 * Hall-effect sensor — equations (pure, SI in/out).
 *
 * Magnet on its axis (uniformly magnetised, rigid magnetisation, μ_r ≈ 1): the equivalent-charge model,
 * where each pole face carries a surface charge σ = M = B_r/μ₀, gives on the axis outside the magnet
 *   B(z) = (B_r / 4π)·[Ω_near(z) − Ω_far(z + L)],   Ω = solid angle of a pole face seen from the point.
 * Disc of radius R:        Ω = 2π(1 − z/√(z² + R²))      → cylinder formula
 * Rectangle a × b:         Ω = 4·atan(ab / (2z·√(4z² + a² + b²)))   → block formula
 * (E. P. Furlani, Permanent Magnet and Electromechanical Devices, Academic Press 2001, ch. 4, charge model;
 * the solid angle of a rectangle seen from a point on its axis is a standard result.)
 *
 * Reversible temperature drift of B_r: B_r(T) = B_r,20·(1 + α(T − 20 °C)) (MMPA 0100-00 tables III-5, IV-4;
 * Eclipse Magnetics NdFeB data sheet).
 *
 * Linear Hall IC: V_out = V_Q + S·B·(1 + STC·(T − 25 °C)), valid inside the linear output range (TI DRV5055
 * data sheet SBAS640C eq. 1); ratiometric parts scale V_Q and S with V_CC / V_CC,nom.
 * Bare Hall plate: V_H = I·B / (n·q·t) (ideal long plate, Hall factor 1; R. S. Popović, Hall Effect Devices, 2nd ed.).
 */

export const Q_E = 1.602176634e-19;
export const MU0 = 4e-7 * Math.PI;

/** Axial field of a cylinder (radius R, length L along the magnetisation) at distance z ≥ 0 from its face. */
export function bCylinder(br: number, r: number, len: number, z: number): number {
  const far = z + len;
  return (br / 2) * (far / Math.hypot(r, far) - z / Math.hypot(r, z));
}

/** Axial field of a block (a × b face, length L along the magnetisation) at distance z ≥ 0 from its face. */
export function bBlock(br: number, a: number, b: number, len: number, z: number): number {
  const om = (zz: number) => Math.atan2(a * b, 2 * zz * Math.sqrt(4 * zz * zz + a * a + b * b));
  return (br / Math.PI) * (om(z) - om(z + len));
}

export type Shape = 'cyl' | 'block';
export interface Magnet {
  shape: Shape;
  br: number;
  /** cylinder: diameter; block: width a */
  a: number;
  /** block: depth b (unused for a cylinder) */
  b: number;
  len: number;
}
/** Axial field (T) at distance z (m) from the facing pole face, for B_r already at temperature. */
export function bAxis(m: Magnet, z: number): number {
  return m.shape === 'cyl' ? bCylinder(m.br, m.a / 2, m.len, z) : bBlock(m.br, m.a, m.b, m.len, z);
}

/** Remanence at temperature T (°C) from its 20 °C value and the reversible coefficient α (1/°C). */
export const brAt = (br20: number, alpha: number, t: number) => br20 * (1 + alpha * (t - 20));

/** Hall plate sensitivity (V/T) after an amplifier of gain G: G·I/(n q t). */
export const plateSens = (i: number, n: number, t: number, g: number) => (g * i) / (n * Q_E * t);

/** Linear output, clipped to the linear output range [vl, vh]. */
export function linearOut(vq: number, s: number, b: number, vl: number, vh: number): { v: number; clipped: -1 | 0 | 1 } {
  const v = vq + s * b;
  if (v < vl) return { v: vl, clipped: -1 };
  if (v > vh) return { v: vh, clipped: 1 };
  return { v, clipped: 0 };
}

/** Unipolar N-bit ADC on 0…V_ref: code = floor(V/V_ref · 2^N), clamped. */
export function adcCode(v: number, vref: number, bits: number): { code: number; clipped: boolean } {
  const full = 2 ** bits;
  const raw = Math.floor((v / vref) * full);
  const code = Math.min(full - 1, Math.max(0, raw));
  return { code, clipped: raw !== code };
}

/** Distance from the magnet face where the axial field |B| falls to `target` (T); null when out of reach. */
export function gapFor(m: Magnet, target: number, zMax = 1): number | null {
  const f = (z: number) => bAxis(m, z) - target;
  if (!(target > 0) || f(0) < 0) return null;
  if (f(0) === 0) return 0;
  if (f(zMax) > 0) return null;
  // bisection on the monotone axial field, then a few secant polish steps
  let lo = 0;
  let hi = zMax;
  for (let i = 0; i < 200 && hi - lo > 1e-15 * Math.max(1, hi); i++) {
    const mid = 0.5 * (lo + hi);
    if (f(mid) > 0) lo = mid;
    else hi = mid;
  }
  return 0.5 * (lo + hi);
}
