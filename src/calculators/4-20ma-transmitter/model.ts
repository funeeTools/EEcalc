/**
 * 4–20 mA current loop — equations only, SI, DOM-free.
 *
 * Sources:
 * - Live-zero analogue signal, process value ↔ current by linear scaling over the configured range (IEC 60381-1
 *   4–20 mA signal convention).
 * - NAMUR NE 43 signal levels as given in TI DAC161S997 data sheet (SNAS621A, “NAMUR NE43 Recommendation”,
 *   Fig. 26) and TI AFE882H1 data sheet: measurement information 3.8–20.5 mA, failure information below 3.6 mA
 *   or above 21 mA.
 * - Loop voltage budget (Kirchhoff): the transmitter terminals see V_S − I·R_loop − V_other, which must stay at or
 *   above the transmitter's minimum (lift-off / compliance) voltage at the highest current it drives.
 * - Copper wire resistance from the AWG definition d = 0.127 mm × 92^((36 − n)/39) (ASTM B258) and the IEC 60028
 *   annealed-copper resistivity 1/58 Ω·mm²/m at 20 °C.
 */

export const NE43 = { failLo: 3.6e-3, measLo: 3.8e-3, measHi: 20.5e-3, failHi: 21e-3 } as const;

export type Ne43Zone = 'fail-low' | 'undefined-low' | 'under' | 'normal' | 'over' | 'undefined-high' | 'fail-high';

/** NAMUR NE 43 classification of a loop current (A). */
export function ne43Zone(i: number): Ne43Zone {
  if (i <= NE43.failLo) return 'fail-low';
  if (i < NE43.measLo) return 'undefined-low';
  if (i < 4e-3) return 'under';
  if (i <= 20e-3) return 'normal';
  if (i <= NE43.measHi) return 'over';
  if (i < NE43.failHi) return 'undefined-high';
  return 'fail-high';
}

export const ZONE_TEXT: Record<Ne43Zone, string> = {
  'fail-low': 'failure (≤ 3.6 mA)',
  'undefined-low': 'between failure and measurement (3.6–3.8 mA)',
  under: 'under range, still a valid measurement (3.8–4 mA)',
  normal: 'normal measurement (4–20 mA)',
  over: 'over range, still a valid measurement (20–20.5 mA)',
  'undefined-high': 'between measurement and failure (20.5–21 mA)',
  'fail-high': 'failure (≥ 21 mA)',
};

export interface Scale {
  pvLo: number;
  pvHi: number;
  iLo: number;
  iHi: number;
}

export const currentOf = (pv: number, s: Scale): number => s.iLo + ((pv - s.pvLo) / (s.pvHi - s.pvLo)) * (s.iHi - s.iLo);
export const pvOf = (i: number, s: Scale): number => s.pvLo + ((i - s.iLo) / (s.iHi - s.iLo)) * (s.pvHi - s.pvLo);

/** Copper resistance per metre (Ω/m) of an AWG gauge, from its defined diameter and IEC 60028 resistivity. */
export function awgOhmPerM(n: number): number {
  const d = 0.127e-3 * 92 ** ((36 - n) / 39);
  return RHO_CU / ((Math.PI * d * d) / 4);
}
/** IEC 60028 annealed copper at 20 °C, Ω·m */
export const RHO_CU = 1e-6 / 58;
export const mm2OhmPerM = (mm2: number): number => RHO_CU / (mm2 * 1e-6);

export interface Loop {
  vs: number;
  /** one-way cable length, m */
  len: number;
  /** resistance of one conductor per metre, Ω/m */
  rWire: number;
  rSense: number;
  rBarrier: number;
  rOther: number;
  /** fixed voltage drops in the loop (indicators, diodes), V */
  vOther: number;
}

export const rCable = (l: Loop): number => 2 * l.len * l.rWire;
export const rLoop = (l: Loop): number => rCable(l) + l.rSense + l.rBarrier + l.rOther;
/** Voltage left at the transmitter terminals at loop current i. */
export const vTx = (l: Loop, i: number): number => l.vs - i * rLoop(l) - l.vOther;
/** Lowest supply that keeps vTxMin at the transmitter while it drives iMax. */
export const vsMin = (l: Loop, vTxMin: number, iMax: number): number => vTxMin + iMax * rLoop(l) + l.vOther;
/** Largest total loop resistance at this supply. */
export const rLoopMax = (vs: number, vOther: number, vTxMin: number, iMax: number): number => (vs - vOther - vTxMin) / iMax;
/** Longest cable (one way) at this supply; negative when the fixed resistances alone are too much. */
export const lenMax = (l: Loop, vTxMin: number, iMax: number): number => (rLoopMax(l.vs, l.vOther, vTxMin, iMax) - l.rSense - l.rBarrier - l.rOther) / (2 * l.rWire);
