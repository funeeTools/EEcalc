/**
 * Battery internal resistance — pure model, SI, no DOM.
 *
 * Thevenin model of a cell: open-circuit voltage V_oc behind a resistance R (ohmic plus the fast part of the
 * polarisation, so R depends on the pulse length). DC resistance from two load levels, as in the DC method of IEC 61960-3
 * (Li-ion; IEC 61951-1/-2 for Ni cells): I₁ for 10 s, then I₂ for 1 s,
 *   R = (V₁ − V₂) / (I₂ − I₁),   V_oc ≈ V₁ + I₁·R (extrapolated)
 * (Energizer, "Battery internal resistance", Technical Bulletin 2005: dual-pulse 5 mA / 505 mA, 1.485 → 1.378 V → 0.214 Ω).
 * Pack of n_s in series × n_p in parallel plus interconnect R_x:  V_oc,p = n_s·V_oc, R_p = n_s·R/n_p + R_x.
 *   V = V_oc,p − I·R_p,  P_loss = I²·R_p,  P_load = V·I,  η = V / V_oc,p,  I_sc = V_oc,p / R_p,
 *   maximum power transfer P_max = V_oc,p² / (4·R_p) at I = I_sc/2 (Thevenin; any circuits text, e.g. Alexander & Sadiku §4.8),
 *   pulse current for a minimum voltage I = (V_oc,p − V_min) / R_p.
 */

export const stepR = (v1: number, i1: number, v2: number, i2: number) => (v1 - v2) / (i2 - i1);
export const stepVoc = (v1: number, i1: number, r: number) => v1 + i1 * r;

export interface Pack {
  voc: number;
  r: number;
}
export const pack = (vocCell: number, rCell: number, ns: number, np: number, rx: number): Pack => ({ voc: ns * vocCell, r: (ns * rCell) / np + rx });

export const vUnder = (p: Pack, i: number) => p.voc - i * p.r;
export const iFor = (p: Pack, v: number) => (p.voc - v) / p.r;
