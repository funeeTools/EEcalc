/**
 * Axial-mode helical antenna — pure model (no DOM), SI in/out, angles in radians unless stated.
 *
 * Geometry: circumference C = πD, spacing S, pitch angle α = atan(S/C), N turns, axial length N·S, wire per
 * turn √(C² + S²). C_λ = C/λ, S_λ = S/λ.
 *
 * Kraus's empirical design formulas (J. D. Kraus, "Helical beam antennas", Electronics 1947; Kraus & Marhefka,
 * Antennas, ch. on helical antennas; Balanis §10.3.1), for 3/4 < C_λ < 4/3, 12° ≤ α ≤ 14°, N > 3:
 *   directivity D = 15 C_λ² N S_λ, HPBW = 52° / (C_λ √(N S_λ)), axial-feed input resistance R = 140 C_λ Ω,
 *   axial ratio AR = (2N + 1)/(2N) (increased-phase-velocity / Hansen–Woodyard condition).
 * King & Wong (IEEE Trans. AP-28, pp. 291–296, 1980): fit to measured peak gains of uniform helices 1 to 8
 *   wavelengths long, G = 8.3 (πD/λp)^(√(N+2) − 1) (N S/λp)^0.8 [tan 12.5° / tan α]^(√N / 2), λp = wavelength at
 *   peak gain. Kraus's D is known to be optimistic by up to several dB for long helices.
 * Emerson (ARRL Antenna Compendium vol. 4, pp. 64–68, 1995): NEC-2 study of about 10 000 helices, the maximum
 *   realisable gain vs axial length L = N S/λ (S = 0.24λ, best turn radius, half-wave ground plane nearly as good
 *   as infinite): G_max = 10.25 + 1.22 L − 0.0726 L² dBi, valid for 2 ≤ L ≤ 7.
 * The King & Wong form and Kraus's formulas were checked against Ghoreishian, "The spiro-helical antenna",
 * M.S. thesis, Virginia Tech, 1999 (eqs. 2.8–2.13); Emerson's against his own web version of the article.
 */

export const C0 = 299_792_458;
const DEG = Math.PI / 180;

export interface HelixGeom {
  /** helix diameter (wire centre), m */
  dia: number;
  /** turn spacing (pitch distance), m */
  s: number;
  /** number of turns (may be fractional) */
  n: number;
  f: number;
}

export const lambdaOf = (f: number) => C0 / f;
export const circLambda = (g: HelixGeom) => (Math.PI * g.dia) / lambdaOf(g.f);
export const spaceLambda = (g: HelixGeom) => g.s / lambdaOf(g.f);
export const pitchAngle = (g: HelixGeom) => Math.atan(g.s / (Math.PI * g.dia));

/** Kraus directivity (linear). */
export const krausD = (g: HelixGeom) => 15 * circLambda(g) ** 2 * g.n * spaceLambda(g);

/** King & Wong peak gain (linear), evaluated with λp = λ. */
export function kingWongG(g: HelixGeom): number {
  const c = circLambda(g);
  const ns = g.n * spaceLambda(g);
  const a = pitchAngle(g);
  return 8.3 * c ** (Math.sqrt(g.n + 2) - 1) * ns ** 0.8 * (Math.tan(12.5 * DEG) / Math.tan(a)) ** (Math.sqrt(g.n) / 2);
}

/** Emerson maximum realisable gain (dBi) at axial length L = N·S/λ; null outside 2 ≤ L ≤ 7. */
export function emersonDbi(L: number): number | null {
  if (!(L >= 2 - 1e-9 && L <= 7 + 1e-9)) return null;
  return 10.25 + 1.22 * L - 0.0726 * L * L;
}

/** Kraus half-power beamwidth, degrees. */
export const krausHpbw = (g: HelixGeom) => 52 / (circLambda(g) * Math.sqrt(g.n * spaceLambda(g)));
/** Kraus axial-feed input resistance, Ω. */
export const krausR = (g: HelixGeom) => 140 * circLambda(g);
/** Kraus axial ratio (linear) on axis. */
export const krausAR = (n: number) => (2 * n + 1) / (2 * n);

export type GainModel = 'kraus' | 'kw' | 'emerson';

/** Gain in dBi by the chosen model (null where the model has no value). */
export function gainDbi(g: HelixGeom, m: GainModel): number | null {
  if (m === 'kraus') return 10 * Math.log10(krausD(g));
  if (m === 'kw') return 10 * Math.log10(kingWongG(g));
  return emersonDbi(g.n * spaceLambda(g));
}

export const dB = (x: number) => 10 * Math.log10(x);
