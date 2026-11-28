/**
 * Solar panel sizing (stand-alone PV with a battery) — pure model, SI-ish units noted per field, no DOM.
 *
 * Energy balance in the peak-sun-hour form (IEEE Std 1562-2007, Guide for Array and Battery Sizing in
 * Stand-Alone PV Systems; Sandia SAND87-7023, Stand-Alone PV Systems: Handbook of Recommended Design Practices):
 *   E_bus  = E_DC + E_AC / η_inv                       energy the loads take from the DC bus per day
 *   y      = PSH · f_T · f_loss · η_ctrl              daily energy delivered to the bus per watt of STC array
 *   P_STC  = E_bus / (η_batt · y)                     all load energy is taken to cycle through the battery
 *   C_Ah   = E_bus · N_days / (V_sys · DoD · f_cold)   battery for N days of autonomy
 * Losses not modelled explicitly are combined as in PVWatts V5 (Dobos, NREL/TP-6A20-62641, 2014, Eq. 9):
 *   f_loss = Π (1 − L_i/100)   with the Table 6 defaults (soiling 2, shading 3, snow 0, mismatch 2, wiring 2,
 *   connections 0.5, light-induced degradation 1.5, nameplate 1, age 0 %; availability 3 % is a grid-tie item, left out).
 * Module temperature (NOCT model, Duffie & Beckman, Solar Engineering of Thermal Processes, §23.3):
 *   T_cell = T_amb + (NOCT − 20 °C) · G / 800 W/m², taken at G = 1000 W/m² (the peak-sun-hour picture puts the whole
 *   day's energy at 1000 W/m²), f_T = 1 + γ_P (T_cell − 25 °C); γ_P defaults per module type from PVWatts V5 Table 3.
 * Controller: MPPT → its efficiency; PWM → the array is pulled down to the battery voltage, so the string delivers
 *   ≈ I_mp · V_charge: η_PWM = V_charge / (N_s · V_mp) (the temperature factor is then not applied: I_mp barely moves).
 * Currents: array short-circuit current N_par · I_sc; the PV circuit and a PWM controller are rated for 1.25 × that
 *   (NEC 690.8(A)(1)); an MPPT controller's battery-side current is P_installed · η / V_sys.
 */

export interface Load {
  name: string;
  /** power, W */
  p: number;
  /** hours per day */
  h: number;
  kind: 'dc' | 'ac';
}

/** PVWatts V5 Table 6 loss keys (availability omitted for an off-grid system) */
export const LOSS_KEYS = ['lSoil', 'lShade', 'lSnow', 'lMismatch', 'lWiring', 'lConn', 'lLid', 'lPlate', 'lAge'] as const;
export type LossKey = (typeof LOSS_KEYS)[number];
export const PVWATTS_LOSSES: Record<LossKey, number> = { lSoil: 2, lShade: 3, lSnow: 0, lMismatch: 2, lWiring: 2, lConn: 0.5, lLid: 1.5, lPlate: 1, lAge: 0 };

/** f_loss = Π(1 − L_i/100) (PVWatts V5 Eq. 9); losses in % */
export const lossFactor = (losses: number[]) => losses.reduce((a, l) => a * (1 - l / 100), 1);

export interface SolarInputs {
  loads: Load[];
  etaInv: number; // 0…1
  psh: number; // h/day at 1 kW/m²
  tAmb: number; // °C
  noct: number; // °C
  gamma: number; // 1/°C (e.g. −0.0040)
  fLoss: number; // 0…1
  ctrl: 'mppt' | 'pwm';
  etaCtrl: number; // 0…1 (MPPT)
  vCharge: number; // V (PWM)
  vmp: number; // module V_mp, V
  ns: number; // modules per string
  etaBatt: number; // 0…1 round trip
}

export const cellTemp = (tAmb: number, noct: number) => tAmb + (noct - 20) * (1000 / 800);

export interface Energy {
  eDc: number;
  eAc: number;
  /** load energy at the loads, Wh/day */
  eLoad: number;
  /** energy taken from the DC bus, Wh/day */
  eBus: number;
  tCell: number;
  fT: number;
  etaCtrl: number;
  /** Wh/day delivered to the bus per W of STC array */
  yieldPerW: number;
}

export function energy(p: SolarInputs): Energy {
  let eDc = 0;
  let eAc = 0;
  for (const l of p.loads) {
    if (l.kind === 'ac') eAc += l.p * l.h;
    else eDc += l.p * l.h;
  }
  const eBus = eDc + eAc / p.etaInv;
  const tCell = cellTemp(p.tAmb, p.noct);
  const pwm = p.ctrl === 'pwm';
  const fT = pwm ? 1 : 1 + p.gamma * (tCell - 25);
  const etaCtrl = pwm ? p.vCharge / (p.ns * p.vmp) : p.etaCtrl;
  return { eDc, eAc, eLoad: eDc + eAc, eBus, tCell, fT, etaCtrl, yieldPerW: p.psh * fT * p.fLoss * etaCtrl };
}

/** STC array power (W) that covers E_bus with the battery round-trip loss */
export const arrayPower = (eBus: number, yieldPerW: number, etaBatt: number) => eBus / (etaBatt * yieldPerW);
/** Battery capacity (Ah) for N days */
export const batteryAh = (eBus: number, days: number, vSys: number, dod: number, fCold: number) => (eBus * days) / (vSys * dod * fCold);
/** Days of autonomy of a battery of C Ah */
export const autonomy = (cAh: number, eBus: number, vSys: number, dod: number, fCold: number) => (cAh * vSys * dod * fCold) / eBus;
