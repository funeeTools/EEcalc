/**
 * Oversampling and noise shaping — pure model (no DOM), levels in dB.
 *
 * An N-bit quantizer’s error, white with power q²/12 over DC…fs/2, sampled at fs = 2·OSR·f_B and filtered to f_B,
 * keeps 1/OSR of its power: +10·log10(OSR) dB (ADI MT-001). An L-th order ΔΣ modulator with the pure-differentiator
 * noise transfer function NTF(z) = (1 − z⁻¹)^L, |NTF(e^{j2πf/fs})| = (2·sin(πf/fs))^L, leaves in band (small-angle
 * approximation, OSR ≫ 1)
 *   SQNR = 6.02N + 1.76 − 10·log10(π^{2L}/(2L + 1)) + (2L + 1)·10·log10(OSR)  dB
 * for a sine of peak 2^(N−1)·q, the textbook form (R. Schreier and G. C. Temes, *Understanding Delta-Sigma Data
 * Converters*, IEEE Press / Wiley, 2005, §2.2–2.3; 2nd ed. with S. Pavan, 2017).
 * Full scale (review 2026-11-29): a ΔΣ input cannot exceed the feedback DAC's outer levels ±(2^N − 1)·q/2, so with
 * L ≥ 1 the page refers 0 dBFS to the DAC reference: + 20·log10((2^N − 1)/2^N) (−6.02 dB for 1 bit, −2.50 dB for
 * 2, −1.16 dB for 3). For 1 bit this gives MOD1 = 30·log OSR − 3.4 dB and MOD2 = 50·log OSR − 11.1 dB, Schreier &
 * Temes' binary-quantizer forms (from memory). Plain oversampling (L = 0) has no loop and keeps the ADC convention
 * of MT-001 (full scale = 2^N·q peak-to-peak). The exact in-band fraction
 *   (2/π)·∫₀^{π/(2·OSR)} (2·sin u)^{2L} du
 * is also evaluated (Simpson) to show where the approximation breaks down at low OSR.
 * Decimation with a sinc^K (CIC) filter, decimation ratio OSR and differential delay 1, needs N + K·log2(OSR) bits
 * of register width (E. B. Hogenauer, “An economical class of digital filters for decimation and interpolation,”
 * IEEE Trans. ASSP 29(2), 1981).
 */

export const DB_PER_BIT = 20 * Math.log10(2);
export const DB_1P5 = 10 * Math.log10(1.5);

/** Noise-shaping penalty 10·log10(π^{2L}/(2L+1)), dB. */
export const shapingPenalty = (l: number) => 10 * (2 * l * Math.log10(Math.PI) - Math.log10(2 * l + 1));

/** Level of the DAC reference relative to the textbook full scale, dB: 20·log10((2^N − 1)/2^N) with a loop, 0 without. */
export const dacRef = (n: number, l: number) => (l > 0 ? 20 * Math.log10((2 ** n - 1) / 2 ** n) : 0);

/** Textbook Schreier–Temes SQNR (dB), sine of peak 2^(N−1)·q, at input level a dB re that. */
export const sqnrTextbook = (n: number, l: number, osr: number, a = 0) => DB_PER_BIT * n + DB_1P5 + a - shapingPenalty(l) + (2 * l + 1) * 10 * Math.log10(osr);

/** Peak SQNR (dB) for N bits, order L, OSR, at input level a dBFS with 0 dBFS = the DAC reference (L ≥ 1). */
export const sqnr = (n: number, l: number, osr: number, a = 0) => sqnrTextbook(n, l, osr, a) + dacRef(n, l);

/** OSR for a target SQNR (inverse of sqnr in OSR). */
export const osrFor = (target: number, n: number, l: number, a = 0) => 10 ** ((target - sqnr(n, l, 1, a)) / ((2 * l + 1) * 10));

/** Shaped noise power between f1 and f2 (Hz), as a fraction of the total q²/12, for clock fs and order L (exact NTF). */
export function bandFraction(l: number, fs: number, f1: number, f2: number, m = 400): number {
  const a = (Math.PI * Math.max(0, f1)) / fs;
  const b = (Math.PI * Math.min(fs / 2, f2)) / fs;
  if (!(b > a)) return 0;
  const g = (u: number) => (2 * Math.sin(u)) ** (2 * l);
  const h = (b - a) / m;
  let s = g(a) + g(b);
  for (let i = 1; i < m; i++) s += (i % 2 ? 4 : 2) * g(a + i * h);
  return ((2 / Math.PI) * s * h) / 3;
}

/** Exact in-band SQNR with the sin NTF (no small-angle approximation). */
export const sqnrExact = (n: number, l: number, osr: number, a = 0) => DB_PER_BIT * n + DB_1P5 + a + dacRef(n, l) - 10 * Math.log10(bandFraction(l, 1, 0, 1 / (2 * osr)));

/** NTF magnitude in dB at frequency f for clock fs. */
export const ntfDb = (l: number, f: number, fs: number) => 20 * l * Math.log10(2 * Math.sin((Math.PI * f) / fs));

export const enobOf = (s: number) => (s - DB_1P5) / DB_PER_BIT;
