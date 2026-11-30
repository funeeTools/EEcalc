/**
 * Accelerometer sensitivity, noise and resolution — equations (pure, SI in/out; accelerations in m/s²).
 *
 * Noise: white noise density a_nd over an equivalent noise bandwidth K·BW, σ = a_nd·√(K·BW), with K = 1
 * (brick wall), π/2 (one pole; ADXL335 data sheet rounds it to 1.6) or, for an n-pole Butterworth,
 * (π/2n)/sin(π/2n) (1.111 for two poles). Peak-to-peak ≈ 6.6·σ (exceeded 0.1 % of the time; the factor
 * TI uses in the DRV5055 data sheet; ADXL335 table 5 gives 6σ at 0.27 %).
 * Charge amplifier: V = q/C_f, low corner 1/(2πR_fC_f); its voltage noise e_n appears at the output
 * multiplied by the noise gain 1 + (C_s + C_c)/C_f (TI SLOA033A; Serridge & Licht, B&K Piezoelectric
 * Accelerometers and Vibration Preamplifiers).
 * Single-axis tilt: a = g·sin θ (Fisher, ADI AN-1057).
 * Spring–mass resonance: |H(r)| = 1/√((1 − r²)² + (2ζr)²), r = f/f_n (single-degree-of-freedom system).
 */

export const G0 = 9.80665;

/** Equivalent-noise-bandwidth factor of the filter that sets the bandwidth. */
export function enbwFactor(filt: string): number {
  if (filt === 'rc1') return Math.PI / 2;
  if (filt === 'bw2') return Math.PI / 4 / Math.sin(Math.PI / 4);
  return 1;
}

/** Amplitude ratio of a single-degree-of-freedom accelerometer at r = f/f_n. */
export const resp = (r: number, zeta: number) => 1 / Math.sqrt((1 - r * r) ** 2 + (2 * zeta * r) ** 2);

/** Highest frequency (Hz) up to which |H − 1| stays within tol (fraction). */
export function usableFreq(fn: number, zeta: number, tol: number): number {
  const err = (r: number) => Math.abs(resp(r, zeta) - 1) - tol;
  // scan up to the resonance (or a little past it) for the first crossing, then bisect
  let prev = 1e-6;
  const n = 4000;
  for (let i = 1; i <= n; i++) {
    const r = (1.5 * i) / n;
    if (err(r) >= 0) {
      let lo = prev;
      let hi = r;
      for (let k = 0; k < 100; k++) {
        const m = 0.5 * (lo + hi);
        if (err(m) >= 0) hi = m;
        else lo = m;
      }
      return fn * 0.5 * (lo + hi);
    }
    prev = r;
  }
  return 1.5 * fn;
}

/**
 * Tilt resolution (rad) at angle θ for an rms acceleration noise σ: the angle change for a reading σ lower, on
 * the side towards 0° where the sine is steeper: Δθ = |θ| − arcsin(sin|θ| − σ/g) (exact at every angle; it is
 * arcsin(σ/g) at 0° and arccos(1 − σ/g) at 90°, AN-1057’s single-axis case).
 */
export function tiltRes(theta: number, sigma: number): number {
  const t = Math.min(Math.PI / 2, Math.abs(theta));
  return t - Math.asin(Math.max(-1, Math.sin(t) - sigma / G0));
}
