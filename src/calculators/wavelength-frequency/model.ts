/**
 * Wavelength / frequency — equations only (SI in/out).
 *
 * Plane wave in a lossless, unbounded, non-dispersive medium (Pozar, Microwave Engineering 4th ed., §1.4):
 *   v = c / √(εr µr),  λ = v / f,  k = β = 2π / λ = ω √(µε),  T = 1 / f,  λ₀ = c / f.
 * Electrical length of a line of physical length ℓ: θ = β ℓ = 360° · ℓ / λ; delay τ = ℓ / v (so θ = 360° · f · τ).
 * c = 299 792 458 m/s exactly (SI definition of the metre, BIPM SI Brochure 9th ed.).
 */

export const C0 = 299792458;

export type FreqForm = 'f' | 'period' | 'lambda' | 'lambda0';
export type LenForm = 'len' | 'deg' | 'turns' | 'delay';

/** Relative velocity v/c of the medium: 1/√(εr µr), or the velocity factor itself. */
export const vfOf = (er: number, mur: number) => 1 / Math.sqrt(er * mur);

/** Frequency from any one frequency form, in a medium of velocity factor vf. */
export function freqOf(form: FreqForm, x: number, vf: number): number {
  switch (form) {
    case 'f': return x;
    case 'period': return 1 / x;
    case 'lambda': return (vf * C0) / x;
    case 'lambda0': return C0 / x;
  }
}

export interface Wave {
  f: number;
  period: number;
  lambda0: number;
  lambda: number;
  v: number;
  k: number;
  k0: number;
  omega: number;
}

export function wave(form: FreqForm, x: number, vf: number): Wave {
  const f = freqOf(form, x, vf);
  const v = vf * C0;
  const lambda = form === 'lambda' ? x : v / f;
  return {
    f,
    period: form === 'period' ? x : 1 / f,
    lambda0: form === 'lambda0' ? x : C0 / f,
    lambda,
    v,
    k: (2 * Math.PI) / lambda,
    k0: (2 * Math.PI * f) / C0,
    omega: 2 * Math.PI * f,
  };
}

export interface Line {
  len: number;
  deg: number;
  /** length in wavelengths ℓ/λ */
  turns: number;
  delay: number;
}

/** Physical length, electrical length (°), length in wavelengths and delay from any one of them. */
export function lineOf(form: LenForm, x: number, w: Wave): Line {
  const len = form === 'len' ? x : form === 'deg' ? (x / 360) * w.lambda : form === 'turns' ? x * w.lambda : x * w.v;
  return {
    len,
    deg: form === 'deg' ? x : form === 'turns' ? 360 * x : form === 'delay' ? 360 * w.f * x : (360 * len) / w.lambda,
    turns: form === 'turns' ? x : form === 'deg' ? x / 360 : form === 'delay' ? w.f * x : len / w.lambda,
    delay: form === 'delay' ? x : len / w.v,
  };
}
