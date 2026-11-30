/**
 * Photodiode transimpedance amplifier (TIA) — pure model (no DOM), SI in/out.
 *
 * Circuit: photodiode (capacitance C_d, shunt resistance R_sh, dark current I_d) from the inverting input to
 * ground, feedback R_f ∥ C_f, non-inverting input grounded. All capacitance at the inverting node is lumped as
 * C_i = C_d + C_cm + C_diff + C_stray. Op-amp: single-pole voltage-feedback, A(s) = ω_t/s, ω_t = 2π·GBW
 * (J. G. Graeme, Photodiode Amplifiers: Op Amp Solutions, McGraw-Hill 1996, ch. 2–4; TI SBOA055A, “Compensate
 * transimpedance amplifiers intuitively”).
 *
 * With Z_f = R_f/(1 + sR_fC_f) and Y_i = 1/R_sh + sC_i, the noise gain is 1/β = 1 + Z_f·Y_i and
 *   Z_T(s) = −Z_f / (1 + (1 + Z_f·Y_i)·s/ω_t) = −R_f / (1 + b₁s + b₂s²),
 *   b₁ = R_fC_f + g/ω_t,  b₂ = R_f(C_f + C_i)/ω_t,  g = 1 + R_f/R_sh   (exact for this model).
 * So ω₀ = 1/√b₂, Q = √b₂/b₁. Butterworth (Q = 1/√2, b₁² = 2b₂) solves to
 *   C_f = [√(2R_fC_iω_t − 2g + 1) − (g − 1)] / (R_fω_t)   (→ √(C_i/(πR_f·GBW)) for R_sh → ∞, the familiar form),
 * and C_f = 0 when 2R_fC_iω_t ≤ g² (already damped without one). The 45° option solves the loop-gain phase
 * margin numerically. SBOA055 eq. 5, C_f = [1 + √(1 + 8πR_fC_i·GBW)]/(4πR_f·GBW), is given for comparison.
 *
 * Noise (output densities, V²/Hz): currents into the inverting node (R_f thermal 4kT/R_f, R_sh thermal 4kT/R_sh,
 * shot 2q(I_p + I_d), op-amp i_n²) see |Z_T|²; the op-amp e_n sees the closed-loop noise gain
 * |(1 + Z_f·Y_i) / (1 + (1 + Z_f·Y_i)·s/ω_t)|², which peaks at 1 + C_i/C_f. The rms noise integrates these
 * from 0 to ∞ (or to a brick-wall limit) on a log grid with analytic end corrections.
 */

export const Q_E = 1.602176634e-19; // C (exact)
export const K_B = 1.380649e-23; // J/K (exact)

export interface Tia {
  rf: number;
  cf: number;
  /** total capacitance at the inverting input, excluding C_f (F) */
  ci: number;
  /** diode shunt resistance (Ω); Infinity = none */
  rsh: number;
  gbw: number;
}

const wt = (t: Tia) => 2 * Math.PI * t.gbw;
const gDc = (t: Tia) => 1 + (Number.isFinite(t.rsh) ? t.rf / t.rsh : 0);

/** Second-order coefficients of Z_T = −R_f/(1 + b₁s + b₂s²). */
export function coeffs(t: Tia): { b1: number; b2: number; f0: number; q: number } {
  const b1 = t.rf * t.cf + gDc(t) / wt(t);
  const b2 = (t.rf * (t.cf + t.ci)) / wt(t);
  return { b1, b2, f0: 1 / (2 * Math.PI * Math.sqrt(b2)), q: Math.sqrt(b2) / b1 };
}

/** Exact −3 dB frequency of a 1/(1 + s/(ω₀Q) + s²/ω₀²) response. */
export function f3dB(t: Tia): number {
  const { f0, q } = coeffs(t);
  const x = 1 - 1 / (2 * q * q);
  const r = Math.sqrt(x * x + 1);
  // x + √(x² + 1) cancels for a heavily overdamped loop (x ≪ 0): use 1/(√(x² + 1) − x) there
  return f0 * Math.sqrt(x >= 0 ? x + r : 1 / (r - x));
}

/** |Z_T(jω)|² (Ω²) */
export function zt2(t: Tia, f: number): number {
  const { b1, b2 } = coeffs(t);
  const w = 2 * Math.PI * f;
  const re = 1 - b2 * w * w;
  const im = b1 * w;
  return (t.rf * t.rf) / (re * re + im * im);
}

/** Open-loop-style noise gain 1/β = 1 + Z_f·Y_i, as [re, im]. */
function invBeta(t: Tia, f: number): [number, number] {
  const w = 2 * Math.PI * f;
  // Z_f = R_f/(1 + jωR_fC_f)
  const d = 1 + (w * t.rf * t.cf) ** 2;
  const zr = t.rf / d;
  const zi = (-t.rf * w * t.rf * t.cf) / d;
  const yr = Number.isFinite(t.rsh) ? 1 / t.rsh : 0;
  const yi = w * t.ci;
  return [1 + zr * yr - zi * yi, zr * yi + zi * yr];
}

/** |1/β| — the noise gain without the op-amp roll-off (for the stability graph). */
export function noiseGainMag(t: Tia, f: number): number {
  const [a, b] = invBeta(t, f);
  return Math.hypot(a, b);
}

/** |closed-loop gain from e_n to the output|² */
export function enGain2(t: Tia, f: number): number {
  const [a, b] = invBeta(t, f);
  const k = (2 * Math.PI * f) / wt(t);
  // (a + jb) / (1 + jk(a + jb)) = (a + jb) / ((1 − kb) + jka)
  const dr = 1 - k * b;
  const di = k * a;
  return (a * a + b * b) / (dr * dr + di * di);
}

/** Loop gain T = A·β at f: [|T|, phase in degrees]. */
export function loopGain(t: Tia, f: number): [number, number] {
  const [a, b] = invBeta(t, f);
  const mag = wt(t) / (2 * Math.PI * f) / Math.hypot(a, b);
  const ph = -90 - (Math.atan2(b, a) * 180) / Math.PI;
  return [mag, ph];
}

/** Loop crossover (|T| = 1) and phase margin. */
export function phaseMargin(t: Tia): { fc: number; pm: number } {
  // |T| falls monotonically (an integrator times a lead-lag); bisect in log f
  let lo = Math.log(1e-6);
  let hi = Math.log(1e15);
  for (let i = 0; i < 200 && hi - lo > 1e-13; i++) {
    const m = (lo + hi) / 2;
    if (loopGain(t, Math.exp(m))[0] > 1) lo = m;
    else hi = m;
  }
  const fc = Math.exp((lo + hi) / 2);
  return { fc, pm: 180 + loopGain(t, fc)[1] };
}

/** Butterworth (Q = 1/√2) feedback capacitor; 0 when the loop is already damped enough without one. */
export function cfButterworth(rf: number, ci: number, rsh: number, gbw: number): number {
  const w = 2 * Math.PI * gbw;
  const g = 1 + (Number.isFinite(rsh) ? rf / rsh : 0);
  const disc = 2 * rf * ci * w - 2 * g + 1;
  const cf = (Math.sqrt(Math.max(disc, 0)) - (g - 1)) / (rf * w);
  return cf > 0 ? cf : 0;
}

/** SBOA055 eq. 5 (zero of 1/β placed on the open-loop curve). */
export function cfSboa055(rf: number, ci: number, gbw: number): number {
  return (1 + Math.sqrt(1 + 8 * Math.PI * rf * ci * gbw)) / (4 * Math.PI * rf * gbw);
}

/** Feedback capacitor for a given phase margin (°); 0 when C_f = 0 already gives it. */
export function cfForPm(rf: number, ci: number, rsh: number, gbw: number, pmTarget: number): number {
  const at = (cf: number) => phaseMargin({ rf, cf, ci, rsh, gbw }).pm - pmTarget;
  if (at(0) >= 0) return 0;
  let lo = Math.log(1e-20);
  let hi = Math.log(Math.max(ci, 1e-15) * 1e3 + 1e-9);
  if (at(Math.exp(hi)) < 0) return NaN;
  for (let i = 0; i < 200 && hi - lo > 1e-12; i++) {
    const m = (lo + hi) / 2;
    if (at(Math.exp(m)) < 0) lo = m;
    else hi = m;
  }
  return Math.exp((lo + hi) / 2);
}

export interface NoiseIn {
  t: Tia;
  /** K */
  temp: number;
  /** signal + dark current for shot noise (A) */
  ishot: number;
  /** op-amp voltage noise density (V/√Hz) */
  en: number;
  /** op-amp current noise density (A/√Hz) */
  inoise: number;
}

export type NoiseKey = 'rf' | 'rsh' | 'shot' | 'in' | 'en';
export const NOISE_KEYS: NoiseKey[] = ['rf', 'rsh', 'shot', 'in', 'en'];

/** Output noise densities (V²/Hz) per source at f. */
export function densities(n: NoiseIn, f: number): Record<NoiseKey, number> {
  const z2 = zt2(n.t, f);
  return {
    rf: ((4 * K_B * n.temp) / n.t.rf) * z2,
    rsh: Number.isFinite(n.t.rsh) ? ((4 * K_B * n.temp) / n.t.rsh) * z2 : 0,
    shot: 2 * Q_E * n.ishot * z2,
    in: n.inoise * n.inoise * z2,
    en: n.en * n.en * enGain2(n.t, f),
  };
}

/** Output rms noise per source (V²) integrated from 0 to fMax (Infinity = whole response). */
export function integrate(n: NoiseIn, fMax: number): Record<NoiseKey, number> {
  const f3 = f3dB(n.t);
  const { fc } = phaseMargin(n.t);
  const fLo = Math.min(f3, fc) * 1e-5;
  const fTop = Math.max(f3, fc, n.t.gbw) * 1e4;
  const fHi = Math.min(fTop, fMax);
  const out: Record<NoiseKey, number> = { rf: 0, rsh: 0, shot: 0, in: 0, en: 0 };
  if (!(fHi > 0) || !(fLo > 0)) return out;
  // 0…fLo: flat (or nearly) part, rectangle rule; when the limit is lower than fLo, just that rectangle
  const start = Math.min(fLo, fHi);
  const d0 = densities(n, start / 2);
  for (const k of NOISE_KEYS) out[k] += d0[k] * start;
  if (fHi > fLo) {
    const N = Math.min(20000, Math.max(200, Math.ceil(Math.log10(fHi / fLo) * 240)));
    const h = Math.log(fHi / fLo) / N;
    let prev = densities(n, fLo);
    for (let i = 1; i <= N; i++) {
      const f1 = fLo * Math.exp(h * (i - 1));
      const f2 = fLo * Math.exp(h * i);
      const cur = densities(n, f2);
      // trapezoid in ln f of S(f)·f
      for (const k of NOISE_KEYS) out[k] += 0.5 * h * (prev[k] * f1 + cur[k] * f2);
      prev = cur;
    }
    // tail above fTop: current terms fall as f⁻⁴ (∫ = S·f/3), e_n as f⁻² (∫ = S·f)
    if (!Number.isFinite(fMax) || fMax > fTop) {
      for (const k of NOISE_KEYS) out[k] += (prev[k] * fTop) / (k === 'en' ? 1 : 3);
    }
  }
  return out;
}
