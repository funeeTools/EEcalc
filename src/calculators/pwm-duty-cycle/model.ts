/**
 * PWM duty cycle — pure model (no DOM), SI in/out.
 *
 * Timing: T = 1/f, t_on = D·T, t_off = (1 − D)·T.
 *
 * Levels of a two-level rectangular wave between V_L (off) and V_H (on), from the definitions of the mean
 * and the rms value over one period (any circuits text, e.g. Erickson & Maksimović, Fundamentals of Power
 * Electronics 3e, §2.1 and Appendix A "RMS values of commonly observed converter waveforms"):
 *   V_avg = V_L + D·(V_H − V_L)
 *   V_rms = √(D·V_H² + (1 − D)·V_L²)
 *   V_ac,rms = (V_H − V_L)·√(D(1 − D))          (rms of the ripple about the mean)
 *   fundamental amplitude = (2/π)·(V_H − V_L)·sin(πD)  (Fourier series of a rectangular pulse train)
 *
 * RC low-pass (series R from an ideal driver, C to ground, optional load R_L across C). Thévenin: the
 * filter sees the levels scaled by k = R_L/(R + R_L) through R_th = R∥R_L, so τ = R_th·C. With
 * a = e^(−t_on/τ) and b = e^(−t_off/τ) the exact periodic steady state of a first-order section is
 *   V_max = [kV_H(1 − a) + kV_L·a(1 − b)] / (1 − ab),   V_min = kV_L + (V_max − kV_L)·b
 *   ripple ΔV = k(V_H − V_L)·(1 − a)(1 − b)/(1 − ab)      → k(V_H − V_L)·D(1 − D)·T/τ  for τ ≫ T
 * and the mean of the output is exactly k·V_avg (the DC gain of the filter). Power-up from 0 V: the
 * period-start value is V_min(1 − (ab)^n) after n periods, i.e. the mean settles as 1 − e^(−t/τ), so the
 * time to come within a fraction ε of the final value is t_s = τ·ln(1/ε).
 * (The first-order response is the textbook RC charge/discharge, e.g. Horowitz & Hill, The Art of
 * Electronics 3e §1.4; the periodic steady state follows from matching the two exponentials.)
 *
 * Timer quantization (up-counting timer, period register TOP, compare register OCR, as in the
 * "fast PWM" mode of Microchip ATmega328P datasheet §15.9.3): f_PWM = f_tim/(TOP + 1), so one period is
 * N = TOP + 1 = round(T·f_tim) ticks, the on-time M = round(t_on·f_tim) ticks, the duty as set is M/N and
 * the resolution is log₂(N) bits.
 */

export interface Levels {
  avg: number;
  rms: number;
  acRms: number;
  fund: number;
}

export function levels(d: number, vh: number, vl: number): Levels {
  const dv = vh - vl;
  return {
    avg: vl + d * dv,
    rms: Math.sqrt(d * vh * vh + (1 - d) * vl * vl),
    acRms: Math.abs(dv) * Math.sqrt(Math.max(0, d * (1 - d))),
    fund: (2 / Math.PI) * Math.abs(dv) * Math.sin(Math.PI * d),
  };
}

export interface RcFilter {
  /** DC gain R_L/(R + R_L), 1 without a load */
  k: number;
  /** Thévenin resistance R∥R_L */
  rth: number;
  tau: number;
  vmax: number;
  vmin: number;
  ripple: number;
  mean: number;
  /** −3 dB corner 1/(2πτ) */
  fc: number;
}

/** 1 − e^(−x) without cancellation for small x. */
const om = (x: number) => -Math.expm1(-x);

export function rcFilter(tOn: number, tOff: number, vh: number, vl: number, r: number, c: number, rl: number | null): RcFilter {
  const k = rl == null ? 1 : rl / (r + rl);
  const rth = rl == null ? r : (r * rl) / (r + rl);
  const tau = rth * c;
  const H = k * vh;
  const L = k * vl;
  const xa = tOn / tau;
  const xb = tOff / tau;
  const b = Math.exp(-xb);
  // 1 − ab = 1 − e^(−(xa+xb)), computed without cancellation
  const den = om(xa + xb);
  const ripple = den > 0 ? ((H - L) * om(xa) * om(xb)) / den : 0;
  const vmin = den > 0 ? L + ((H - L) * om(xa) * b) / den : L;
  const vmax = vmin + ripple;
  const T = tOn + tOff;
  return { k, rth, tau, vmax, vmin, ripple, mean: T > 0 ? (H * tOn + L * tOff) / T : L, fc: 1 / (2 * Math.PI * tau) };
}

/** Output of the RC filter over time from 0 V at t = 0 (PWM starts with its on phase). Exact piecewise exponentials. */
export function rcWaveform(tOn: number, tOff: number, vh: number, vl: number, f: RcFilter, t0: number, t1: number, n: number): { t: number[]; v: number[]; pwm: number[] } {
  const T = tOn + tOff;
  const H = f.k * vh;
  const L = f.k * vl;
  const ab = Math.exp(-T / f.tau);
  const t: number[] = [];
  const v: number[] = [];
  const pwm: number[] = [];
  for (let i = 0; i <= n; i++) {
    const ti = t0 + ((t1 - t0) * i) / n;
    const m = Math.floor(ti / T);
    const u = ti - m * T;
    // value at the start of period m, from 0 V at t = 0: V_min,∞·(1 − (ab)^m)
    const vs = f.vmin * -Math.expm1(m * Math.log(ab));
    let vi: number;
    if (u < tOn) vi = H + (vs - H) * Math.exp(-u / f.tau);
    else {
      const ve = H + (vs - H) * Math.exp(-tOn / f.tau);
      vi = L + (ve - L) * Math.exp(-(u - tOn) / f.tau);
    }
    t.push(ti);
    v.push(vi);
    pwm.push(u < tOn ? vh : vl);
  }
  return { t, v, pwm };
}

/** Period-start (trough) and on-end (crest) values after n whole periods from 0 V. */
export function envelopeAt(tOn: number, tOff: number, vh: number, f: RcFilter, n: number): { lo: number; hi: number } {
  const T = tOn + tOff;
  const lo = f.vmin * -Math.expm1((n * -T) / f.tau);
  const H = f.k * vh;
  return { lo, hi: H + (lo - H) * Math.exp(-tOn / f.tau) };
}

export interface Timer {
  /** ticks per period (TOP + 1) */
  n: number;
  /** ticks of on-time (compare value) */
  m: number;
  dutySet: number;
  fSet: number;
  bits: number;
}

export function timer(T: number, tOn: number, fTim: number): Timer {
  const n = Math.max(1, Math.round(T * fTim));
  const m = Math.min(n, Math.max(0, Math.round(tOn * fTim)));
  return { n, m, dutySet: m / n, fSet: fTim / n, bits: Math.log2(n) };
}
