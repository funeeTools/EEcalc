/**
 * Temperature conversion — pure model (no DOM).
 *
 * Exact defined relations (NIST SP 811, 2008 ed., §4.2.1.1 and §8.5 and Appendix B.9 "Temperature" and
 * "Temperature interval"; BIPM SI Brochure, 9th ed. 2019, Table 4 (degree Celsius) and §2.3.1 (kelvin)):
 *   t/°C = T/K − 273.15                (T₀ = 273.15 K by definition)
 *   T/K  = (t/°F + 459.67) / 1.8       t/°C = (t/°F − 32) / 1.8
 *   T/K  = (T/°R) / 1.8                so t/°F = T/°R − 459.67
 * Temperature intervals (differences) convert without the offsets:
 *   1 °C interval = 1 K;  1 °F interval = 1 °R interval = 5/9 K (SP 811 lists 5.555 556 E−01).
 * Absolute zero: 0 K = −273.15 °C = −459.67 °F = 0 °R.
 * Thermal voltage and noise floor use the exact SI defining constants (SI Brochure 2019, Table 1):
 *   k = 1.380 649 × 10⁻²³ J/K, e = 1.602 176 634 × 10⁻¹⁹ C.
 */

export type TUnit = 'c' | 'k' | 'f' | 'r';
export const T_UNITS: TUnit[] = ['c', 'k', 'f', 'r'];

/** Offsets and ratio, all exact by definition. */
export const T0 = 273.15;
export const F_ABS0 = 459.67;
export const RATIO = 1.8; // 9/5

export const K_B = 1.380649e-23;
export const Q_E = 1.602176634e-19;

/** Convert a temperature (a point on the scale) from unit a to unit b, with one direct formula per pair. */
export function convertT(x: number, a: TUnit, b: TUnit): number {
  if (a === b) return x;
  switch (a + b) {
    case 'ck': return x + T0;
    case 'cf': return x * RATIO + 32;
    case 'cr': return (x + T0) * RATIO;
    case 'kc': return x - T0;
    case 'kf': return x * RATIO - F_ABS0;
    case 'kr': return x * RATIO;
    case 'fc': return (x - 32) / RATIO;
    case 'fk': return (x + F_ABS0) / RATIO;
    case 'fr': return x + F_ABS0;
    case 'rc': return x / RATIO - T0;
    case 'rk': return x / RATIO;
    case 'rf': return x - F_ABS0;
  }
  throw new Error(`convertT: bad units ${a} → ${b}`);
}

/** Convert a temperature difference (interval): only the ratio, no offset. */
export function convertDT(x: number, a: TUnit, b: TUnit): number {
  if (a === b) return x;
  const perK = (u: TUnit) => (u === 'f' || u === 'r' ? RATIO : 1);
  return (x * perK(b)) / perK(a);
}

/** Absolute zero in each unit. */
export const ABS_ZERO: Record<TUnit, number> = { c: -T0, k: 0, f: -F_ABS0, r: 0 };

/** Thermal voltage kT/q (V) at T kelvin. */
export const thermalVoltage = (tK: number): number => (K_B * tK) / Q_E;

/** Thermal noise power density kT in dBm/Hz (null at 0 K, where it is −∞). */
export const noiseDbmHz = (tK: number): number | null => (tK > 0 ? 10 * Math.log10((K_B * tK) / 1e-3) : null);
