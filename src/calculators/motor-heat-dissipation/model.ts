/**
 * Motor heat dissipation — losses, temperature rise and cooling air. Pure, SI (temperatures in °C where stated).
 *
 * Losses: P_L = P_in − P_out, or P_L = P_out·(1/η − 1) (IEC 60034-2-1 definitions).
 * Lumped steady-state thermal model: T_W = T_A + P_L·R_th (one thermal resistance from the winding to the cooling air,
 * per watt of total loss; Incropera, Fundamentals of Heat and Mass Transfer, 6th ed., ch. 3 thermal-resistance concept).
 * Rise limits by the resistance method, 40 °C reference coolant (verified 2026-11-30):
 *  - IEC 60034-1:2010 Table 7 (clause 8.10.1): items 1a–1c (≥ 600 W, fan-cooled) 80/105/125 K for classes
 *    130(B)/155(F)/180(H); item 1d (< 600 W) and 1e (IC40 without fan, or encapsulated) 85/110/130 K.
 *  - NEMA MG 1 as summarised in NEMA, "NEMA vs. IEC Motor Standards": SF 1.0 80/105/125 K; SF ≥ 1.15 90/115/– K;
 *    TENV SF 1.0 85/110/130 K; encapsulated SF 1.0 85/110/– K.
 *  - Thermal-class temperatures 130/155/180 °C (IEC 60085 classes, same NEMA deck).
 * Cooling air: P = ṁ·c_p·ΔT = ρ·V̇·c_p·ΔT, ρ = p/(R_air·T) (ideal gas, R_air = 287.05 J/(kg·K)); c_p = 1007 J/(kg·K)
 * (Incropera Table A.4, air at 300 K, 1 atm).
 */

export type Ins = 'B' | 'F' | 'H';
export type Rule = 'iec' | 'iec40' | 'nema10' | 'nema115' | 'nematenv' | 'nemaenc';
export const CLASS_T: Record<Ins, number> = { B: 130, F: 155, H: 180 };
const RISE: Record<Rule, Record<Ins, number | null>> = {
  iec: { B: 80, F: 105, H: 125 },
  iec40: { B: 85, F: 110, H: 130 },
  nema10: { B: 80, F: 105, H: 125 },
  nema115: { B: 90, F: 115, H: null },
  nematenv: { B: 85, F: 110, H: 130 },
  nemaenc: { B: 85, F: 110, H: null },
};
export const RULE_NAME: Record<Rule, string> = {
  iec: 'IEC 60034-1 Table 7, fan-cooled',
  iec40: 'IEC 60034-1 Table 7, no fan / encapsulated',
  nema10: 'NEMA MG 1, service factor 1.0',
  nema115: 'NEMA MG 1, service factor 1.15',
  nematenv: 'NEMA MG 1, TENV, SF 1.0',
  nemaenc: 'NEMA MG 1, encapsulated, SF 1.0',
};
/** Permitted winding temperature rise (K, resistance method, 40 °C coolant); IEC machines below 600 W use item 1d. */
export function riseLimit(rule: Rule, ins: Ins, pOut: number): number | null {
  if (rule === 'iec' && pOut < 600) return RISE.iec40[ins];
  return RISE[rule][ins];
}
export const T_REF_COOLANT = 40;
/**
 * Permitted rise at coolant temperature θ_a. Below 40 °C (down to 0 °C) both IEC 60034-1 and NEMA MG 1 allow more:
 * increase = (40 − θ_a)·(1 − [T_ref − (40 + limit)]/80), T_ref = class temperature (NEMA SF ≥ 1.15: class + 10 K); NEMA
 * adds the full difference when it is 5 K or less (NEMA "NEMA vs. IEC Motor Standards"). Above 40 °C the rise is reduced
 * by the excess, so the total temperature stays at 40 °C + limit (IEC 60034-1 Table 10, from memory).
 */
export function effectiveRise(rule: Rule, ins: Ins, lim: number, ta: number): number {
  if (ta >= T_REF_COOLANT) return lim - (ta - T_REF_COOLANT);
  const d = T_REF_COOLANT - Math.max(0, ta);
  if (rule.startsWith('nema') && d <= 5) return lim + d;
  const ref = CLASS_T[ins] + (rule === 'nema115' ? 10 : 0);
  return lim + d * (1 - (ref - (T_REF_COOLANT + lim)) / 80);
}
export const R_AIR = 287.05;
export const CP_AIR = 1007;
export const P_ATM = 101325;
export const airDensity = (tC: number, p = P_ATM) => p / (R_AIR * (tC + 273.15));
/** Volume flow (m³/s at the inlet temperature) that removes P watts with an air temperature rise dT. */
export const airflow = (p: number, dT: number, tInC: number) => p / (airDensity(tInC) * CP_AIR * dT);
export const CFM = 0.3048 ** 3 / 60; // 1 ft³/min in m³/s (exact)
/** Flow display: whole numbers from 100 up, else 3 significant digits. */
export const m3h = (x: number) => (x >= 100 ? x.toFixed(0) : x.toPrecision(3));
