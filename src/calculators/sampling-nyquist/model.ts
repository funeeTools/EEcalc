/**
 * Sampling / Nyquist — pure model (no DOM), SI units (Hz, dB).
 *
 * Aliasing (Oppenheim & Schafer, Discrete-Time Signal Processing, 3rd ed., §4.2; W. Kester, ADI MT-002
 *   “What the Nyquist Criterion Means to Your Sampled Data System Design”): a real tone at f sampled at f_s appears at
 *   f_a = |f − f_s·round(f/f_s)| in 0…f_s/2. Nyquist zone z = ⌊f/(f_s/2)⌋ + 1; tones in even zones are folded
 *   with the spectrum reversed (spectral inversion).
 * Anti-alias filter (MT-002): anything at f_s − f_max folds onto the band edge f_max, so the filter must attenuate
 *   f_s − f_max by the dynamic range wanted. Butterworth order (Van Valkenburg, Analog Filter Design, 1982;
 *   Williams & Taylor, Electronic Filter Design Handbook): A(f) = 10·log10(1 + ε²(f/f_p)^(2n)), ε² = 10^(A_p/10) − 1,
 *   so n ≥ log10[(10^(A_s/10) − 1)/(10^(A_p/10) − 1)] / (2·log10(f_stop/f_p)).
 * Bandpass sampling (R. G. Vaughan, N. L. Scott, D. R. White, “The theory of bandpass sampling,” IEEE Trans.
 *   Signal Processing 39(9), 1991, eq. (5)): a band [f_L, f_H] of width B = f_H − f_L is sampled without overlap when
 *   2·f_H/n ≤ f_s ≤ 2·f_L/(n − 1), for integer 1 ≤ n ≤ ⌊f_H/B⌋ (n = 1: f_s ≥ 2·f_H). n is the Nyquist zone that
 *   holds the band. f_s = 4·f_c/(2n − 1) puts the band centre f_c at f_s/4 with equal guard bands on both sides
 *   (R. G. Lyons, Understanding Digital Signal Processing, 3rd ed., §2.3).
 */

/** Alias (folded) frequency of a real tone, its Nyquist zone and whether it is spectrally inverted */
export function alias(f: number, fs: number): { fa: number; zone: number; inverted: boolean } {
  const r = f - fs * Math.floor(f / fs); // 0 ≤ r < fs
  const fa = r <= fs / 2 ? r : fs - r;
  const zone = Math.floor(f / (fs / 2)) + 1;
  return { fa, zone, inverted: zone % 2 === 0 };
}

/** ε² of a Butterworth whose loss at the passband edge is ap dB */
export const eps2 = (ap: number) => 10 ** (ap / 10) - 1;

/** log10(10^x − 1) without overflow for large x */
const lg10m1 = (x: number) => (x > 15 ? x : Math.log10(10 ** x - 1));

/** Butterworth attenuation (dB) at f for passband edge fp with loss ap (dB) there, order n (log form: no overflow) */
export function butterAtten(f: number, fp: number, ap: number, n: number): number {
  if (!(f > 0)) return 0;
  const lt = Math.log10(eps2(ap)) + 2 * n * Math.log10(f / fp);
  return lt > 15 ? 10 * lt : 10 * Math.log10(1 + 10 ** lt);
}

/** f_stop / f_p a Butterworth of order n needs to go from ap to as (dB) */
export function butterRatio(as: number, ap: number, n: number): number {
  return 10 ** ((lg10m1(as / 10) - Math.log10(eps2(ap))) / (2 * n));
}

/** Exact (non-integer) Butterworth order for ap at fp and as at fstop */
export function butterOrder(as: number, ap: number, fp: number, fstop: number): number {
  return (lg10m1(as / 10) - Math.log10(eps2(ap))) / (2 * Math.log10(fstop / fp));
}

export interface BpZone {
  n: number;
  fsMin: number;
  /** Infinity for zone 1 */
  fsMax: number;
  inverted: boolean;
}

/** Highest Nyquist zone that can hold the band: ⌊f_H / B⌋ */
export const nMaxOf = (fl: number, fh: number) => Math.max(1, Math.floor(fh / (fh - fl) + 1e-12));

/** Valid sample-rate range in zone n (Vaughan et al. 1991) */
export function bandpassZone(fl: number, fh: number, n: number): BpZone {
  return { n, fsMin: (2 * fh) / n, fsMax: n === 1 ? Infinity : (2 * fl) / (n - 1), inverted: n % 2 === 0 };
}

/** Valid bandpass sample-rate ranges for zones from…to (default: all, at most the 60 highest) */
export function bandpassZones(fl: number, fh: number, from = 1, to = nMaxOf(fl, fh)): BpZone[] {
  const out: BpZone[] = [];
  for (let n = Math.max(from, to - 59, 1); n <= to; n++) out.push(bandpassZone(fl, fh, n));
  return out;
}

/** Where a band lands for a given f_s: the zone of f_L, whether the whole band fits in it, and the guard bands */
export function bandpassCheck(fl: number, fh: number, fs: number): { zone: number; valid: boolean; guardLo: number; guardHi: number } {
  const half = fs / 2;
  const zone = Math.floor(fl / half) + 1;
  const guardLo = fl - (zone - 1) * half;
  const guardHi = zone * half - fh;
  return { zone, valid: guardHi >= -1e-9 * fh, guardLo, guardHi };
}

/** Sample rate that puts the band centre at f_s/4 in zone n (equal guard bands) */
export const fsCentred = (fl: number, fh: number, n: number) => (2 * (fl + fh)) / (2 * n - 1);
