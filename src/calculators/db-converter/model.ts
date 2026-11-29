/**
 * dB converter — equations only (SI in/out).
 *
 * Definitions (IEC 60027-3:2002 "Logarithmic and related quantities, and their units"; ISO 80000-3 Annex;
 * IEEE Std 100 entries for dBm, dBW, dBµV):
 *   power quantity       L = 10·log10(P₁/P₂) dB
 *   root-power quantity  L = 20·log10(F₁/F₂) dB   (voltage, current, field strength: P ∝ F²)
 *   1 Np = ln(F₁/F₂) and 1 Np = 20/ln 10 dB ≈ 8.686 dB.
 * Absolute levels use fixed references: dBm 1 mW, dBW 1 W, dBµV 1 µV, dBmV 1 mV, dBV 1 V, dBµA 1 µA (all rms).
 * Power and rms voltage/current in a resistive system impedance Z₀: P = V²/Z₀ = I²·Z₀.
 * Incoherent (uncorrelated) signals add in power; coherent in-phase signals add in amplitude (worst case).
 */

export type LevelForm = 'dbm' | 'dbw' | 'dbuv' | 'dbmv' | 'dbv' | 'dbu' | 'dbua' | 'p' | 'v' | 'i';
export type RatioForm = 'db' | 'pr' | 'vr';

export const LEVEL_FORMS: LevelForm[] = ['dbm', 'dbw', 'dbuv', 'dbmv', 'dbv', 'dbu', 'dbua', 'p', 'v', 'i'];

/** dBu reference: 0.7746 V, the rms voltage of 1 mW in 600 Ω (√0.6 V); dBu = dBV + 2.2185 */
export const DBU_REF = Math.sqrt(0.6);
const DBU_OFFSET = -20 * Math.log10(DBU_REF);
export const RATIO_FORMS: RatioForm[] = ['db', 'pr', 'vr'];

const lg = Math.log10;

export interface Levels {
  p: number;
  v: number;
  i: number;
  dbm: number;
  dbw: number;
  dbuv: number;
  dbmv: number;
  dbv: number;
  dbu: number;
  dbua: number;
}

/** Power in W from any one level form, in system impedance z0 (Ω). */
export function powerOf(form: LevelForm, x: number, z0: number): number {
  switch (form) {
    case 'dbm': return 10 ** (x / 10) * 1e-3;
    case 'dbw': return 10 ** (x / 10);
    case 'dbuv': return (10 ** (x / 20) * 1e-6) ** 2 / z0;
    case 'dbmv': return (10 ** (x / 20) * 1e-3) ** 2 / z0;
    case 'dbv': return (10 ** (x / 20)) ** 2 / z0;
    case 'dbu': return (10 ** (x / 20) * DBU_REF) ** 2 / z0;
    case 'dbua': return (10 ** (x / 20) * 1e-6) ** 2 * z0;
    case 'p': return x;
    case 'v': return (x * x) / z0;
    case 'i': return x * x * z0;
  }
}

/**
 * Every level form from one given form. The given value is returned unchanged and the logs are taken
 * from the most direct quantity (dBµV from V, not from P), so a value fed back in round-trips exactly.
 */
export function levelsFrom(form: LevelForm, x: number, z0: number): Levels {
  const p = powerOf(form, x, z0);
  const v = form === 'v' ? x : Math.sqrt(p * z0);
  const i = form === 'i' ? x : Math.sqrt(p / z0);
  const dbm = form === 'dbm' ? x : form === 'dbw' ? x + 30 : 10 * lg(p / 1e-3);
  const dbv = form === 'dbv' ? x : form === 'dbuv' ? x - 120 : form === 'dbmv' ? x - 60 : form === 'dbu' ? x - DBU_OFFSET : 20 * lg(v);
  const out: Levels = {
    p,
    v,
    i,
    dbm,
    dbw: form === 'dbw' ? x : dbm - 30,
    dbv,
    dbmv: form === 'dbmv' ? x : dbv + 60,
    dbuv: form === 'dbuv' ? x : dbv + 120,
    dbu: form === 'dbu' ? x : dbv + DBU_OFFSET,
    dbua: form === 'dbua' ? x : 20 * lg(i / 1e-6),
  };
  return out;
}

export interface Ratio {
  db: number;
  pr: number;
  vr: number;
  np: number;
}

/** dB, power ratio and amplitude (root-power) ratio from any one of them. */
export function ratioFrom(form: RatioForm, x: number): Ratio {
  const db = form === 'db' ? x : form === 'pr' ? 10 * lg(x) : 20 * lg(x);
  const pr = form === 'pr' ? x : 10 ** (db / 10);
  const vr = form === 'vr' ? x : form === 'pr' ? Math.sqrt(x) : 10 ** (db / 20);
  return { db, pr, vr, np: (db * Math.LN10) / 20 };
}

/** Incoherent power sum of levels in dBm (uncorrelated signals or noise). */
export function powerSumDbm(levels: number[]): number {
  const m = Math.max(...levels);
  // factor out the largest to stay accurate at extreme levels
  return m + 10 * lg(levels.reduce((a, l) => a + 10 ** ((l - m) / 10), 0));
}

/** In-phase (coherent) amplitude sum in the same impedance: the largest possible total. */
export function coherentSumDbm(levels: number[]): number {
  const m = Math.max(...levels);
  return m + 20 * lg(levels.reduce((a, l) => a + 10 ** ((l - m) / 20), 0));
}

/** Power subtraction a ⊖ b (dBm): what is left when an uncorrelated b is removed from a; null if b ≥ a. */
export function powerDiffDbm(a: number, b: number): number | null {
  if (!(a > b)) return null;
  return a + 10 * lg(1 - 10 ** ((b - a) / 10));
}
