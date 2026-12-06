/**
 * Free-space path loss (Basic link budget). Pure functions, SI in, dB out. Imports nothing outside @/core
 * (style guide §13a), so the Standard version can change without touching this one.
 *
 * Sources
 *  - H. T. Friis, “A Note on a Simple Transmission Formula,” Proc. IRE 34 (1946) 254–256:
 *    P_r/P_t = G_t G_r (λ / 4πd)².
 *  - ITU-R P.525-4 (2019), eq. (4): free-space basic transmission loss L_bf = 20 log(4πd/λ)
 *    = 32.45 + 20 log f[MHz] + 20 log d[km] dB.
 *  - Far-field (Fraunhofer) distance 2D²/λ for an antenna of largest dimension D: C. A. Balanis, Antenna Theory,
 *    4th ed., 2016, §2.2.4; IEEE Std 145-2013.
 *  - Power flux density S = EIRP / 4πd², field strength E = √(S·η₀), effective aperture A_e = Gλ²/4π
 *    (Balanis §2.15; ITU-R P.525 §2).
 */

export const C0 = 299_792_458;
/** impedance of free space μ₀c, Ω */
export const ETA0 = 1.25663706212e-6 * C0;

/** Free-space path loss 20·log10(4πd f / c), dB (negative inside λ/4π, where the formula has no meaning). */
export function fspl(d: number, f: number): number {
  return 20 * Math.log10((4 * Math.PI * d * f) / C0);
}

/** Distance at which the free-space loss is L dB at frequency f. */
export function distanceForLoss(L: number, f: number): number {
  return (C0 * 10 ** (L / 20)) / (4 * Math.PI * f);
}

/** Frequency at which the free-space loss is L dB over distance d. */
export function frequencyForLoss(L: number, d: number): number {
  return (C0 * 10 ** (L / 20)) / (4 * Math.PI * d);
}

/** Far-field (Fraunhofer) distance 2D²/λ. */
export function farField(D: number, f: number): number {
  return (2 * D * D * f) / C0;
}

export const dbmToW = (dbm: number) => 10 ** ((dbm - 30) / 10);
