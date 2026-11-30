/**
 * RTD (platinum resistance thermometer) — equations only, SI / °C, DOM-free.
 *
 * Sources (verified against the documents):
 * - IEC 60751:2022 §4.2: Callendar–Van Dusen relation
 *     −200…0 °C:  R_t = R₀ [1 + A t + B t² + C (t − 100 °C) t³]
 *     0…850 °C:   R_t = R₀ (1 + A t + B t²)
 *   with A = 3.9083e-3 °C⁻¹, B = −5.775e-7 °C⁻², C = −4.183e-12 °C⁻⁴, for any R₀ (tables scale by R₀/100 Ω).
 * - IEC 60751:2022 Table 1 (platinum resistors, W/F classes) and Table 2 (thermometers, AA/A/B/C):
 *   tolerance ±(a + b|t|) and the temperature range of validity for wire-wound and film elements.
 * - IEC 60751:2022 §5.3 (self-heating ≤ 25 % of the class tolerance) and §5.5 (classes better than B need
 *   3- or 4-wire connection).
 * - TI SBAA275A “A Basic Guide to RTD Measurements” §1.5.2: self-heating ΔT = I²·R / E (E in mW/°C).
 */

export interface Cvd {
  a: number;
  b: number;
  c: number;
}

/** IEC 60751 coefficients (α = 0.003 850 55 °C⁻¹ between 0 and 100 °C). */
export const IEC: Cvd = { a: 3.9083e-3, b: -5.775e-7, c: -4.183e-12 };

/** Range of the IEC 60751 relation. */
export const T_LO = -200;
export const T_HI = 850;

/** R(t) in ohms, t in °C. */
export function rOfT(t: number, r0: number, k: Cvd = IEC): number {
  if (t < 0) return r0 * (1 + k.a * t + k.b * t * t + k.c * (t - 100) * t * t * t);
  return r0 * (1 + k.a * t + k.b * t * t);
}

/** dR/dt in Ω/°C. */
export function dRdT(t: number, r0: number, k: Cvd = IEC): number {
  if (t < 0) return r0 * (k.a + 2 * k.b * t + k.c * (4 * t * t * t - 300 * t * t));
  return r0 * (k.a + 2 * k.b * t);
}

/**
 * t(R) in °C. Above R₀ (t ≥ 0) the quadratic is inverted exactly, in the cancellation-free form
 * t = 2x / (A + √(A² + 4Bx)), x = R/R₀ − 1. Below R₀ the quartic is solved by Newton's method from the
 * quadratic estimate, safeguarded by bisection on [−200, 0] °C (R is monotonic there). Returns null
 * when R lies outside R(−200 °C)…R(850 °C) or the curve has no real temperature for it.
 */
export function tOfR(r: number, r0: number, k: Cvd = IEC): number | null {
  if (!(r > 0) || !(r0 > 0)) return null;
  const x = r / r0 - 1;
  if (x >= 0) {
    const disc = k.a * k.a + 4 * k.b * x;
    if (disc < 0) return null;
    const t = (2 * x) / (k.a + Math.sqrt(disc));
    return Number.isFinite(t) && t <= T_HI + 1e-9 ? t : null;
  }
  let lo = T_LO;
  let hi = 0;
  if (rOfT(lo, r0, k) > r) return null;
  const disc = k.a * k.a + 4 * k.b * x;
  let t = disc >= 0 ? (2 * x) / (k.a + Math.sqrt(disc)) : (lo + hi) / 2;
  if (!(t > lo && t < hi)) t = (lo + hi) / 2;
  for (let i = 0; i < 100; i++) {
    const f = rOfT(t, r0, k) - r;
    if (f > 0) hi = t;
    else lo = t;
    const d = dRdT(t, r0, k);
    let tn = t - f / d;
    if (!(tn > lo && tn < hi) || !Number.isFinite(tn)) tn = (lo + hi) / 2;
    if (Math.abs(tn - t) < 1e-13 * Math.max(1, Math.abs(t))) return tn;
    t = tn;
  }
  return t;
}

/** True when R(t) rises over the whole −200…850 °C range (custom coefficients must describe a PRT). */
export function monotonic(r0: number, k: Cvd): boolean {
  for (let t = T_LO; t <= T_HI; t += 5) if (!(dRdT(t, r0, k) > 0)) return false;
  return dRdT(T_HI, r0, k) > 0;
}

export type TolClass = 'AA' | 'A' | 'B' | 'C';
export type Build = 'wire' | 'film';
export type TolTable = 'thermometer' | 'resistor';

/** IEC 60751:2022 Tables 1 and 2: tolerance ±(a + b|t|) and validity ranges (°C). */
export const CLASSES: Record<TolClass, { a: number; b: number; resistor: string; thermometer: { wire: [number, number]; film: [number, number] }; element: { wire: [number, number]; film: [number, number] } }> = {
  AA: { a: 0.1, b: 0.0017, resistor: '0.1', thermometer: { wire: [-50, 250], film: [0, 150] }, element: { wire: [-100, 350], film: [0, 150] } },
  A: { a: 0.15, b: 0.002, resistor: '0.15', thermometer: { wire: [-100, 450], film: [-30, 300] }, element: { wire: [-100, 450], film: [-30, 300] } },
  B: { a: 0.3, b: 0.005, resistor: '0.3', thermometer: { wire: [-196, 600], film: [-50, 500] }, element: { wire: [-196, 660], film: [-50, 500] } },
  C: { a: 0.6, b: 0.01, resistor: '0.6', thermometer: { wire: [-196, 600], film: [-50, 600] }, element: { wire: [-196, 660], film: [-50, 600] } },
};

export const tolerance = (cls: TolClass, t: number): number => CLASSES[cls].a + CLASSES[cls].b * Math.abs(t);
export const validity = (cls: TolClass, table: TolTable, build: Build): [number, number] => (table === 'thermometer' ? CLASSES[cls].thermometer : CLASSES[cls].element)[build];
/** Class name as marked: AA/A/B/C for thermometers, W 0.1 / F 0.15 … for bare resistors. */
export const className = (cls: TolClass, table: TolTable, build: Build): string => (table === 'thermometer' ? `class ${cls}` : `${build === 'wire' ? 'W' : 'F'} ${CLASSES[cls].resistor}`);

export type Wires = '2' | '3' | '4';
export type Excite = 'current' | 'divider';

export interface Circuit {
  excite: Excite;
  wires: Wires;
  /** resistance of one lead, Ω */
  rLead: number;
  /** 3-wire lead mismatch as a fraction (current excitation with lead compensation) */
  mismatch: number;
  iExc: number;
  vs: number;
  rRef: number;
}

/**
 * Lead resistance left in series with the RTD in the measured voltage, Ω.
 * Current excitation: 2-wire both leads; 3-wire with lead compensation (matched current sources or the
 * two-measurement method) leaves only the lead mismatch; 4-wire none. Divider: the sense wire of a
 * 3-wire connection removes one lead, the return lead stays; 4-wire senses the element directly.
 */
export function leadResidual(c: Circuit): number {
  if (c.wires === '4') return 0;
  if (c.wires === '2') return 2 * c.rLead;
  return c.excite === 'current' ? c.mismatch * c.rLead : c.rLead;
}

/** Current through the RTD, A. */
export function current(r: number, c: Circuit): number {
  return c.excite === 'current' ? c.iExc : c.vs / (r + 2 * c.rLead + c.rRef);
}

/** Voltage the instrument measures, V. */
export function vMeas(r: number, c: Circuit): number {
  return current(r, c) * (r + leadResidual(c));
}

/** dV/dR of the measured voltage, V/Ω. */
export function dVdR(r: number, c: Circuit): number {
  if (c.excite === 'current') return c.iExc;
  const rs = r + 2 * c.rLead + c.rRef;
  return (c.vs * (2 * c.rLead + c.rRef - leadResidual(c))) / (rs * rs);
}

/** RTD resistance from the measured voltage (inverse of vMeas, closed form); NaN if none. */
export function rFromV(v: number, c: Circuit): number {
  const rx = leadResidual(c);
  if (c.excite === 'current') return v / c.iExc - rx;
  // V (R + 2R_L + R_ref) = V_S (R + R_x)
  return (v * (2 * c.rLead + c.rRef) - c.vs * rx) / (c.vs - v);
}
