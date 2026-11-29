/**
 * Doppler shift for monostatic radar (two-way) and a one-way link (pure, SI in / SI out).
 *
 *  - Two-way, radar at rest: f_d = 2 v_r / λ = 2 v f cos θ / c, v_r = v cos θ the closing (radial) speed:
 *    M. I. Skolnik, Introduction to Radar Systems, 3rd ed. (2001), §3.1, eq. (3.2); M. A. Richards,
 *    Fundamentals of Radar Signal Processing, 2nd ed. (2014), ch. 2 (first order in v/c).
 *  - One-way: f_d = v f cos θ / c (half the radar shift).
 *  - Exact (special-relativistic) forms, angles in the frame of the station at rest:
 *      one-way, moving transmitter:  f_r = f / (γ (1 − β cos θ))   (relativistic Doppler, e.g. Jackson,
 *                                     Classical Electrodynamics, 3rd ed., ch. 11)
 *      one-way, moving receiver:     f_r = γ f (1 + β cos θ)
 *      two-way (reflection from a moving target): f_r = f (1 + β cos θ) / (1 − β cos θ)   (γ cancels)
 *    with β = v/c, γ = 1/√(1 − β²). The difference from the first-order shift is of order β² f.
 *  - Satellite overhead pass, ground station at rest on a spherical earth (no earth rotation): the angle
 *    between the orbital velocity and the line of sight at elevation ε satisfies
 *      cos θ = R cos ε / (R + h)
 *    (sine rule in the earth-centre / station / satellite triangle; cf. I. Ali, N. Al-Dhahir, J. E. Hershey,
 *    "Doppler characterization for LEO satellites," IEEE Trans. Commun. 46(3), 1998, with the earth rotation set to zero).
 *    Circular-orbit speed √(μ / (R + h)), μ = 3.986 004 418 × 10¹⁴ m³/s² (WGS 84).
 */

import { C_LIGHT } from '@/physics/constants';

export const C0 = C_LIGHT;
export const R_EARTH = 6371e3;
export const MU_EARTH = 3.986004418e14;

export type DopplerMode = 'radar' | 'link';

/** Factor between the radial speed and the shift: 2 for the round trip of a radar echo, 1 for a link. */
export const factor = (m: DopplerMode) => (m === 'radar' ? 2 : 1);

/** First-order Doppler shift (Hz); positive when the target closes (θ < 90°). */
export const shift = (m: DopplerMode, f: number, v: number, cosT: number) => (factor(m) * v * f * cosT) / C0;

/** Exact (relativistic) shift (Hz), same sign convention. */
export function shiftExact(m: DopplerMode, f: number, v: number, cosT: number, mover: 'tx' | 'rx' = 'tx'): number {
  const b = v / C0;
  const bc = b * cosT;
  if (m === 'radar') return (f * 2 * bc) / (1 - bc); // f (1 + bc)/(1 − bc) − f
  if (mover === 'rx') {
    // moving receiver, transmitter at rest: f γ (1 + β cos θ) − f = f (γ − 1 + γ β cos θ)
    const gm1r = (b * b) / (Math.sqrt(1 - b * b) * (1 + Math.sqrt(1 - b * b)));
    return f * (gm1r + (1 + gm1r) * bc);
  }
  const g = 1 / Math.sqrt(1 - b * b);
  // f / (γ(1 − bc)) − f, written to keep precision when b is tiny: (1 − γ(1 − bc)) / (γ(1 − bc))
  const gm1 = (b * b) / (Math.sqrt(1 - b * b) * (1 + Math.sqrt(1 - b * b))); // γ − 1 without cancellation
  return (f * (bc * g - gm1)) / (g * (1 - bc));
}

/** cos θ of the line of sight to a satellite at altitude h seen at elevation ε (rad) on an overhead pass. */
export const passCos = (h: number, elev: number) => (R_EARTH * Math.cos(elev)) / (R_EARTH + h);

/**
 * Rate of change of the shift at zenith on an overhead pass (Hz/s): K f/c · d²ρ/dt², with the range acceleration
 * of a circular orbit at its closest point d²ρ/dt² = v²/h − v²/(R + h) = R v² / (h (R + h)) (the satellite's own
 * centripetal acceleration points away from the station there).
 */
export const zenithRate = (m: DopplerMode, f: number, v: number, h: number) => (factor(m) * f * R_EARTH * v * v) / (C0 * h * (R_EARTH + h));

/** Circular-orbit speed at altitude h (m/s). */
export const orbitSpeed = (h: number) => Math.sqrt(MU_EARTH / (R_EARTH + h));
