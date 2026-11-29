/**
 * Phase noise → jitter — pure model (no DOM). Frequencies in Hz, L(f) in dBc/Hz, time in s.
 *
 * L(f) is the single-sideband phase-noise spectral density relative to the carrier. For small phase deviations
 * L(f) ≈ S_φ(f)/2, so the rms phase over an offset band [f_a, f_b] is (W. Kester, ADI MT-008, 2008; TI SNAA334,
 * 2020, eqs 6–10; IEEE Std 1139-2008 for the definition of L(f)):
 *   σ_φ² = 2·∫ 10^(L(f)/10) df   (rad², both sidebands),   σ_t = σ_φ / (2π f₀)
 *   integrated phase noise A = 10·log₁₀ ∫ 10^(L/10) df (SSB area, dBc); both sidebands: A + 3.01 dB.
 * The profile is a list of (offset, level) points joined by straight lines on log-log axes, i.e. a power law
 * S(f) = S₀·(f/f₀)^b on each segment with b = ΔL / (10·log₁₀(f₁/f₀)). Each segment is integrated exactly:
 *   ∫_{x₀}^{x₁} S₀ (x/x₀)^b dx = S₀·x₀·(r^(b+1) − 1)/(b+1),  r = x₁/x₀  (→ S₀·x₀·ln r for b = −1),
 * evaluated as S₀·x₀·ln r·expm1(u)/u with u = (b+1)·ln r so the b ≈ −1 case has no cancellation.
 * Outside the given points the level is held flat at the first / last point.
 * Jitter-limited SNR of a full-scale sine at f_in: SNR = −20·log₁₀(2π·f_in·σ_t) (MT-008), with the clock and the
 * ADC aperture jitter added in root-sum-square (TI SNAA334 eq. 11).
 */

export interface PnPoint {
  /** offset from the carrier, Hz */
  f: number;
  /** SSB phase noise, dBc/Hz */
  l: number;
}

/** ∫_{x0}^{x1} s0·(x/x0)^b dx, exact. */
export function powerLawIntegral(s0: number, x0: number, x1: number, b: number): number {
  const lr = Math.log(x1 / x0);
  const u = (b + 1) * lr;
  const k = Math.abs(u) < 1e-12 ? 1 : Math.expm1(u) / u;
  return s0 * x0 * lr * k;
}

/** Level (dB) at f, log-log interpolation between sorted points, flat beyond the ends. */
export function levelAt(pts: PnPoint[], f: number): number {
  if (f <= pts[0].f) return pts[0].l;
  const n = pts.length;
  if (f >= pts[n - 1].f) return pts[n - 1].l;
  let i = 0;
  while (pts[i + 1].f < f) i++;
  const a = pts[i];
  const b = pts[i + 1];
  return a.l + ((b.l - a.l) * Math.log(f / a.f)) / Math.log(b.f / a.f);
}

export interface Segment {
  f0: number;
  f1: number;
  l0: number;
  l1: number;
  /** slope, dB/decade */
  slope: number;
  /** ∫ 10^(L/10) df over the segment (linear, SSB) */
  area: number;
}

/** Exact integral of 10^(L/10) over [fa, fb], split at every point inside. */
export function integrate(pts: PnPoint[], fa: number, fb: number): { area: number; segments: Segment[] } {
  const knots = [fa, ...pts.map((p) => p.f).filter((f) => f > fa && f < fb), fb];
  const segments: Segment[] = [];
  let area = 0;
  for (let i = 0; i + 1 < knots.length; i++) {
    const x0 = knots[i];
    const x1 = knots[i + 1];
    const l0 = levelAt(pts, x0);
    const l1 = levelAt(pts, x1);
    const dec = Math.log10(x1 / x0);
    const slope = (l1 - l0) / dec;
    const a = powerLawIntegral(10 ** (l0 / 10), x0, x1, slope / 10);
    area += a;
    segments.push({ f0: x0, f1: x1, l0, l1, slope, area: a });
  }
  return { area, segments };
}

export const phaseRms = (area: number): number => Math.sqrt(2 * area);
export const jitterFromPhase = (phi: number, f0: number): number => phi / (2 * Math.PI * f0);
export const snrFromJitter = (fin: number, sigma: number): number => -20 * Math.log10(2 * Math.PI * fin * sigma);
/** Flat L (dBc/Hz) over [fa, fb] that gives rms jitter sigma at carrier f0. */
export function flatForJitter(sigma: number, f0: number, fa: number, fb: number): number {
  const phi = 2 * Math.PI * f0 * sigma;
  return 10 * Math.log10((phi * phi) / (2 * (fb - fa)));
}
