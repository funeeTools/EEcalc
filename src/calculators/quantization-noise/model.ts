/**
 * Quantization noise — pure model (no DOM), SI in/out, levels in dB.
 *
 * Uniform mid-tread quantizer, step q = V_FS / 2^N over a full-scale range V_FS (peak-to-peak), clipping at ±V_FS/2.
 * Granular noise: for a busy input the error is uniform over ±q/2, power q²/12, rms q/√12, white over DC…fs/2
 *   (W. R. Bennett, “Spectra of quantized signals,” BSTJ 27, 1948; W. Kester, ADI MT-001, 2009).
 * Signal level: dBFS = signal rms relative to the rms of a full-scale sine, so SQNR = 6.02N + 1.76 dB + L for any
 *   signal while it does not clip; the crest factor CF = peak/rms sets where clipping starts:
 *   L_clip = 20·log10(√2 / CF), and SQNR at peak full scale = 6.02N + 4.77 − 20·log10(CF)
 *   (N. S. Jayant and P. Noll, *Digital Coding of Waveforms*, 1984, ch. 4).
 * Overload (clipping) error power E[(|x| − V)², |x| > V] for clip level V:
 *   sine of amplitude A > V:  (2/π)·[A²(π/4 − θ₀/2 + sin 2θ₀ /4) − 2AV·cos θ₀ + V²(π/2 − θ₀)], θ₀ = asin(V/A)
 *   triangle (uniform over ±A): (A − V)³/(3A);  square: (A − V)²
 *   Gaussian σ (loading factor k = V/σ): 2σ²[(1 + k²)·Q(k) − k·φ(k)]  (Jayant & Noll ch. 4)
 *   derived here by direct integration of the amplitude distributions.
 * Dither (L. Schuchman 1964; S. P. Lipshitz, R. A. Wannamaker and J. Vanderkooy, “Quantization and dither: a
 *   theoretical survey,” JAES 40(5), 1992; R. M. Gray and T. G. Stockham, “Dithered quantizers,” IEEE Trans. IT
 *   39(3), 1993): non-subtractive dither ν adds its variance to the error power. RPDF of 1 LSB p-p (variance
 *   q²/12) makes the mean error independent of the input; TPDF of 2 LSB p-p (variance q²/6) makes the first two
 *   moments independent, total error power q²/4 (−4.77 dB vs no dither). Gaussian dither only approximately.
 */

import { erfc } from '@/calculators/clock-jitter/model';

export const DB_PER_BIT = 20 * Math.log10(2);
export const DB_1P5 = 10 * Math.log10(1.5);

export type SignalType = 'sine' | 'triangle' | 'square' | 'gauss' | 'custom';
export type Dither = 'none' | 'rpdf' | 'tpdf' | 'gauss';

/** Crest factor (peak/rms) of each signal type; Gaussian has no peak (null). */
export function crestFactor(t: SignalType, custom: number): number | null {
  return t === 'sine' ? Math.SQRT2 : t === 'triangle' ? Math.sqrt(3) : t === 'square' ? 1 : t === 'gauss' ? null : custom;
}

/** Standard normal pdf and upper tail Q(k). */
export const phi = (x: number) => Math.exp(-0.5 * x * x) / Math.sqrt(2 * Math.PI);
export const qTail = (x: number) => 0.5 * erfc(x / Math.SQRT2);

/** Overload (clipping) error power, V², for a signal of rms `rms` clipped at ±v. Custom signals: not modelled (0). */
export function overloadPower(t: SignalType, rms: number, v: number, custom: number): number {
  if (t === 'gauss') {
    const k = v / rms;
    return 2 * rms * rms * Math.max(0, (1 + k * k) * qTail(k) - k * phi(k));
  }
  const a = rms * (crestFactor(t, custom) ?? 1);
  if (!(a > v) || t === 'custom') return 0;
  if (t === 'square') return (a - v) ** 2;
  if (t === 'triangle') return (a - v) ** 3 / (3 * a);
  const th = Math.asin(v / a);
  return Math.max(0, (2 / Math.PI) * (a * a * (Math.PI / 4 - th / 2 + Math.sin(2 * th) / 4) - 2 * a * v * Math.cos(th) + v * v * (Math.PI / 2 - th)));
}

/** Dither variance in LSB² (q = 1). */
export function ditherVar(d: Dither, sigmaLsb: number): number {
  return d === 'rpdf' ? 1 / 12 : d === 'tpdf' ? 1 / 6 : d === 'gauss' ? sigmaLsb * sigmaLsb : 0;
}

export interface QnInputs {
  n: number;
  vfs: number;
  fs: number;
  type: SignalType;
  cf: number;
  /** signal rms relative to a full-scale sine, dB */
  level: number;
  dither: Dither;
  sigmaD: number;
}

export interface QnResult {
  q: number;
  /** granular noise power q²/12 (V²) and rms */
  pq: number;
  vq: number;
  pd: number;
  po: number;
  psig: number;
  vrms: number;
  /** peak amplitude (null for Gaussian) */
  peak: number | null;
  /** SQNR of granular noise only, without dither and clipping */
  sqnrGran: number;
  /** without dither, with clipping */
  sqnr: number;
  /** with dither and clipping: the page's SNR */
  snr: number;
  /** level at which clipping starts (null for Gaussian) */
  lClip: number | null;
  /** SQNR with the peaks at full scale (null for Gaussian) */
  sqnrPeakFs: number | null;
  enob: number;
  /** noise density of granular + dither noise over DC…fs/2, V/√Hz and dBFS/Hz */
  nsd: number;
  nsdDbfs: number;
}

export function quantize(i: QnInputs): QnResult {
  const q = i.vfs / 2 ** i.n;
  const v = i.vfs / 2;
  const pfs = (v * v) / 2; // full-scale sine power
  const psig = pfs * 10 ** (i.level / 10);
  const vrms = Math.sqrt(psig);
  const cf = crestFactor(i.type, i.cf);
  const pq = (q * q) / 12;
  const pd = ditherVar(i.dither, i.sigmaD) * q * q;
  const po = overloadPower(i.type, vrms, v, i.cf);
  const sqnrGran = 10 * Math.log10(psig / pq);
  const sqnr = 10 * Math.log10(psig / (pq + po));
  const snr = 10 * Math.log10(psig / (pq + pd + po));
  return {
    q, pq, vq: Math.sqrt(pq), pd, po, psig, vrms,
    peak: cf == null ? null : vrms * cf,
    sqnrGran, sqnr, snr,
    lClip: cf == null ? null : 20 * Math.log10(Math.SQRT2 / cf),
    sqnrPeakFs: cf == null ? null : DB_PER_BIT * i.n + 10 * Math.log10(3) - 20 * Math.log10(cf),
    enob: (snr - DB_1P5) / DB_PER_BIT,
    nsd: Math.sqrt((pq + pd) / (i.fs / 2)),
    nsdDbfs: 10 * Math.log10((pq + pd) / pfs) - 10 * Math.log10(i.fs / 2),
  };
}

/** Dither CDF in LSB (q = 1). */
function ditherCdf(d: Dither, sigma: number, u: number): number {
  if (d === 'rpdf') return Math.min(1, Math.max(0, u + 0.5));
  if (d === 'tpdf') return u <= -1 ? 0 : u >= 1 ? 1 : u < 0 ? 0.5 * (1 + u) ** 2 : 1 - 0.5 * (1 - u) ** 2;
  return 0.5 * erfc(-u / (sigma * Math.SQRT2));
}

/**
 * Conditional moments of the total error ε = Q(x + ν) − x of a mid-tread quantizer (q = 1, no clipping) at input
 * x (LSB): mean E[ε|x] and rms √E[ε²|x], exact from the probability of each output level,
 * P(Q = m) = F(m + ½ − x) − F(m − ½ − x) with F the dither CDF.
 */
export function errorMoments(xs: number[], d: Dither, sigma: number): { mean: number[]; rms: number[] } {
  const none = d === 'none' || (d === 'gauss' && !(sigma > 0));
  const span = d === 'gauss' ? Math.ceil(9 * sigma) + 2 : 2;
  const mean: number[] = [];
  const rms: number[] = [];
  for (const x of xs) {
    if (none) {
      const e = Math.round(x) - x;
      mean.push(e);
      rms.push(Math.abs(e));
      continue;
    }
    const c = Math.round(x);
    let m1 = 0;
    let m2 = 0;
    for (let m = c - span; m <= c + span; m++) {
      const p = ditherCdf(d, sigma, m + 0.5 - x) - ditherCdf(d, sigma, m - 0.5 - x);
      m1 += p * (m - x);
      m2 += p * (m - x) ** 2;
    }
    mean.push(m1);
    rms.push(Math.sqrt(Math.max(0, m2)));
  }
  return { mean, rms };
}

/** Residual mean-error ripple (peak, LSB) of the first Fourier term: (1/π)·|Φ_ν(1/q)| (Lipshitz et al. 1992). */
export function meanRipple(d: Dither, sigma: number): number {
  if (d === 'rpdf' || d === 'tpdf') return 0; // sinc zeros at every multiple of 1/q
  if (d === 'gauss') return Math.exp(-2 * Math.PI * Math.PI * sigma * sigma) / Math.PI;
  return 1 / Math.PI;
}
