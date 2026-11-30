/**
 * Piezoresistive pressure-sensor bridge: output vs pressure and temperature from data-sheet coefficients.
 *
 *   V_o(P, T) = V_b(T) · [ O + TCO·ΔT + S·(1 + TCS·ΔT)·P/P_FS ],   ΔT = T − T_ref
 *
 * S (span) and O (offset) per volt of bridge voltage, TCS the temperature coefficient of span, TCO of
 * offset (per volt), all as defined in ratiometric data sheets (NXP MPX10 Rev. 15, Table 7 and notes 3–5;
 * SenSym SPX series). V_b is the excitation voltage, or with constant current I·R_b(T),
 * R_b(T) = R_b(1 + TCR·ΔT) (TCR = temperature coefficient of the bridge input resistance). A positive TCR
 * then raises the bridge voltage as the (negative) TCS lowers the span: the classic constant-current
 * self-compensation of silicon sensors. Coefficients are linear end-point slopes: real curves are slightly
 * curved, so the model is as good as the data sheet’s linear tempcos over the stated range.
 *
 * Thermal error after calibration of offset and span at T_ref, in % of the full-scale span at T_ref.
 */

export interface PressureSensor {
  /** Full-scale pressure (Pa) */
  pfs: number;
  /** Span and offset per volt (V/V) */
  span: number;
  off: number;
  /** TCS (1/°C), TCO (V/V/°C), TCR (1/°C) */
  tcs: number;
  tco: number;
  tcr: number;
  /** Bridge input resistance at T_ref (Ω) */
  rb: number;
  tRef: number;
}

export type Excitation = { kind: 'v'; v: number } | { kind: 'i'; i: number };

export function bridgeVolts(s: PressureSensor, x: Excitation, t: number): number {
  return x.kind === 'v' ? x.v : x.i * s.rb * (1 + s.tcr * (t - s.tRef));
}

export const rBridge = (s: PressureSensor, t: number): number => s.rb * (1 + s.tcr * (t - s.tRef));

/** Bridge output at pressure p (Pa) and temperature t (°C). tcoSign flips TCO for worst-case bands. */
export function vOut(s: PressureSensor, x: Excitation, p: number, t: number, tcoSign = 1): number {
  const dt = t - s.tRef;
  return bridgeVolts(s, x, t) * (s.off + tcoSign * s.tco * dt + s.span * (1 + s.tcs * dt) * (p / s.pfs));
}

/** Exact inverse of vOut for pressure. */
export function pressureFrom(s: PressureSensor, x: Excitation, v: number, t: number): number {
  const dt = t - s.tRef;
  return (s.pfs * (v / bridgeVolts(s, x, t) - s.off - s.tco * dt)) / (s.span * (1 + s.tcs * dt));
}

/** Full-scale span at T_ref (V). */
export const spanRef = (s: PressureSensor, x: Excitation): number => bridgeVolts(s, x, s.tRef) * s.span;

/** Thermal error (fraction of the T_ref span) at (p, t) after calibration at T_ref. */
export function thermalError(s: PressureSensor, x: Excitation, p: number, t: number, tcoSign = 1): number {
  return (vOut(s, x, p, t, tcoSign) - vOut(s, x, p, s.tRef)) / spanRef(s, x);
}

/** Span change vs T_ref (fraction): (V_FS − V_0)(T)/(V_FS − V_0)(T_ref) − 1. */
export function spanChange(s: PressureSensor, x: Excitation, t: number): number {
  return (vOut(s, x, s.pfs, t) - vOut(s, x, 0, t)) / spanRef(s, x) - 1;
}

/** Largest |thermal error| over p ∈ {0, P_FS} and t in [tMin, tMax], either TCO sign. */
export function thermalBand(s: PressureSensor, x: Excitation, tMin: number, tMax: number): { band: number; atT: number; atP: number } {
  let best = { band: 0, atT: s.tRef, atP: 0 };
  const n = 60;
  for (let i = 0; i <= n; i++) {
    const t = tMin + ((tMax - tMin) * i) / n;
    for (const p of [0, s.pfs])
      for (const sg of [1, -1]) {
        const e = Math.abs(thermalError(s, x, p, t, sg));
        if (e > best.band) best = { band: e, atT: t, atP: p };
      }
  }
  return best;
}
