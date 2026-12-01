/**
 * Equalizer Q factor — pure model (no DOM), SI in/out (Hz, dB).
 *
 * Q ↔ bandwidth in octaves (band edges f₁, f₂ with f₀ = √(f₁f₂), Q = f₀/(f₂ − f₁), f₂/f₁ = 2^N):
 *   1/Q = 2·sinh(ln2/2 · N)  ⇔  Q = √(2^N)/(2^N − 1)
 * (R. Bristow-Johnson, “Cookbook formulae for audio EQ biquad filter coefficients”, W3C Audio EQ Cookbook,
 * analog-prototype relation; D. Bohn, RaneNote 170 “Bandwidth in Octaves Versus Q in Bandpass Filters”, 2008, Table 1).
 *
 * Peaking (bell) EQ, cookbook analog prototype (A = 10^(dBgain/40)):
 *   H(s) = (s² + s·A/Q + 1) / (s² + s/(A·Q) + 1)
 * and its bilinear-transform biquad b₀ = 1 + αA, b₁ = −2cos ω₀, b₂ = 1 − αA, a₀ = 1 + α/A, a₁ = −2cos ω₀,
 * a₂ = 1 − α/A with ω₀ = 2πf₀/F_s and α = sin ω₀/(2Q). The cookbook measures the bandwidth of a peaking EQ
 * between the midpoint (dBgain/2) frequencies; for the analog prototype these are exactly the f₁, f₂ above
 * (|H|² = A² reduces to |1 − ω²| = ω/Q). For a digital filter the cookbook’s BW form is
 *   1/Q = 2·sinh(ln2/2 · N · ω₀/sin ω₀)   (bilinear-warping correction).
 *
 * The “3 dB from the peak” edges (a convention some analog EQs use) follow from the same H(s):
 *   |1 − ω²| = ω·k/Q with k = A/√(A⁴ − 2) (boost > 3.01 dB) or A/√(1 − 2A⁴) (cut deeper than 3.01 dB).
 *
 * Graphic-EQ centres: ISO 266 preferred frequencies (base-10 series f = 1000·10^(k/10) Hz, rounded nominal
 * values), the band set used by IEC 61260-1 fractional-octave filters.
 */

export const LN2 = Math.LN2;

/** Q of a band N octaves wide (exact, analog / bandpass definition). */
export const qFromN = (n: number) => 1 / (2 * Math.sinh((LN2 / 2) * n));
/** Bandwidth in octaves for a given Q (exact inverse of qFromN). */
export const nFromQ = (q: number) => (2 / LN2) * Math.asinh(1 / (2 * q));
/** Band edges N octaves wide, centred geometrically on f₀. */
export const edges = (f0: number, n: number) => ({ f1: f0 * 2 ** (-n / 2), f2: f0 * 2 ** (n / 2) });

/** Gain (dB) of the cookbook analog peaking prototype at frequency f. */
export function bellDb(f: number, f0: number, q: number, gainDb: number): number {
  const a = 10 ** (gainDb / 40);
  const w = f / f0;
  const re = 1 - w * w;
  const num = re * re + ((w * a) / q) ** 2;
  const den = re * re + (w / (a * q)) ** 2;
  return 10 * Math.log10(num / den);
}

/** Edges where the analog bell is 3 dB below its peak (or above its dip); null when |gain| ≤ 3.01 dB. */
export function threeDbEdges(f0: number, q: number, gainDb: number): { f1: number; f2: number; q3: number } | null {
  const a = 10 ** (gainDb / 40);
  const a4 = a ** 4;
  let k: number;
  if (gainDb > 0 && a4 > 2) k = a / Math.sqrt(a4 - 2);
  else if (gainDb < 0 && 2 * a4 < 1) k = a / Math.sqrt(1 - 2 * a4);
  else return null;
  const b = k / q;
  const w2 = (Math.sqrt(b * b + 4) + b) / 2;
  return { f1: f0 / w2, f2: f0 * w2, q3: q / k };
}

export interface Biquad {
  b0: number;
  b1: number;
  b2: number;
  a1: number;
  a2: number;
}

/** Cookbook peaking-EQ biquad, normalised so that a₀ = 1. */
export function peakingBiquad(f0: number, q: number, gainDb: number, fs: number): Biquad {
  const a = 10 ** (gainDb / 40);
  const w0 = (2 * Math.PI * f0) / fs;
  const alpha = Math.sin(w0) / (2 * q);
  const a0 = 1 + alpha / a;
  return { b0: (1 + alpha * a) / a0, b1: (-2 * Math.cos(w0)) / a0, b2: (1 - alpha * a) / a0, a1: (-2 * Math.cos(w0)) / a0, a2: (1 - alpha / a) / a0 };
}

/** Gain (dB) of a biquad at frequency f for sample rate fs. */
export function biquadDb(c: Biquad, f: number, fs: number): number {
  const w = (2 * Math.PI * f) / fs;
  const cr = Math.cos(w);
  const ci = -Math.sin(w);
  const c2r = Math.cos(2 * w);
  const c2i = -Math.sin(2 * w);
  const nr = c.b0 + c.b1 * cr + c.b2 * c2r;
  const ni = c.b1 * ci + c.b2 * c2i;
  const dr = 1 + c.a1 * cr + c.a2 * c2r;
  const di = c.a1 * ci + c.a2 * c2i;
  return 10 * Math.log10((nr * nr + ni * ni) / (dr * dr + di * di));
}

/** Cookbook digital Q for a band N octaves wide at f₀ (sample rate fs). */
export function qDigital(n: number, f0: number, fs: number): number {
  const w0 = (2 * Math.PI * f0) / fs;
  return 1 / (2 * Math.sinh((LN2 / 2) * n * (w0 / Math.sin(w0))));
}

/** Bisection on log f for g(f) = 0 between lo and hi (g changes sign). */
function rootLog(g: (f: number) => number, lo: number, hi: number): number | null {
  let a = Math.log(lo);
  let b = Math.log(hi);
  let ga = g(lo);
  if (!Number.isFinite(ga) || ga * g(hi) > 0) return null;
  for (let i = 0; i < 200 && b - a > 1e-15; i++) {
    const m = (a + b) / 2;
    const gm = g(Math.exp(m));
    if (gm === 0) return Math.exp(m);
    if (gm * ga < 0) b = m;
    else {
      a = m;
      ga = gm;
    }
  }
  return Math.exp((a + b) / 2);
}

/** Midpoint-gain (dBgain/2) edges of the digital biquad, found on its exact response. */
export function digitalMidEdges(c: Biquad, f0: number, gainDb: number, fs: number): { f1: number; f2: number } | null {
  if (gainDb === 0) return null;
  const g = (f: number) => biquadDb(c, f, fs) - gainDb / 2;
  const f1 = rootLog(g, Math.min(f0 * 1e-9, 1e-6), f0);
  const f2 = rootLog(g, f0, fs / 2 * (1 - 1e-12));
  return f1 != null && f2 != null ? { f1, f2 } : null;
}

/** ISO 266 nominal one-third-octave centres from 20 Hz to 20 kHz, with the band index k (exact f = 1000·10^(k/10)). */
export const ISO_THIRDS: { k: number; nominal: number }[] = [
  20, 25, 31.5, 40, 50, 63, 80, 100, 125, 160, 200, 250, 315, 400, 500, 630, 800, 1000, 1250, 1600, 2000, 2500, 3150, 4000, 5000, 6300, 8000, 10000, 12500, 16000, 20000,
].map((nominal, i) => ({ k: i - 17, nominal }));

export type Spacing = '1' | '2/3' | '1/3';
export const SPACING_OCT: Record<Spacing, number> = { '1': 1, '2/3': 2 / 3, '1/3': 1 / 3 };

/**
 * Band centres of a graphic EQ with the given spacing: every ISO third-octave band (1/3), every second one
 * from 1 kHz (2/3: 25 Hz … 16 kHz) or every third one from 1 kHz (1 octave: 31.5 Hz … 16 kHz).
 */
export function isoBands(sp: Spacing): { k: number; nominal: number; exact: number }[] {
  const step = sp === '1' ? 3 : sp === '2/3' ? 2 : 1;
  return ISO_THIRDS.filter((b) => ((b.k % step) + step) % step === 0).map((b) => ({ ...b, exact: 1000 * 10 ** (b.k / 10) }));
}

export const logspace = (a: number, b: number, n: number) => Array.from({ length: n }, (_, i) => a * (b / a) ** (i / (n - 1)));
