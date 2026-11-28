/**
 * Charge pump — pure model (no DOM), SI in/out.
 *
 * Output-impedance model of a switched-capacitor converter (M. D. Seeman, S. R. Sanders, "Analysis and
 * Optimization of Switched-Capacitor DC–DC Converters", IEEE Trans. Power Electron. 23(2), 2008, 841–851):
 * the converter is an ideal transformer of ratio M followed by an output resistance with two asymptotes,
 *   slow-switching limit  R_SSL = Σ a_c,i² / (C_i · f_sw)         (charge-sharing loss, flying caps)
 *   fast-switching limit  R_FSL = 2 · Σ R_k · a_r,k²             (conduction loss, 50 % duty)
 *   R_out ≈ √(R_SSL² + R_FSL²)
 * with a_c / a_r the charge (multiplier) each cap / resistive element carries per output charge. For every
 * topology here each flying cap and each conducting switch carries exactly the output charge (a = 1), and a
 * flying cap's ESR is in the loop in both phases, so
 *   R_SSL = n_C / (C f),   R_FSL = 2·n_S·R_on + 4·n_C·ESR
 *   inverter (−1):                 n_C = 1, n_S = 4     (R_FSL = 8 R_on + 4 ESR, as in the ICL7660 datasheet)
 *   series-parallel ×(n+1):        n_C = n, n_S = 3n + 1 (n = 1: the 4-switch doubler; n = 2: the 7-switch tripler)
 *   Dickson N stages ×(N+1):       n_C = N, n_S = N + 1 (switches or diodes)
 * Dickson's own analysis (J. F. Dickson, "On-chip high-voltage generation in MNOS integrated circuits using
 * an improved voltage multiplier technique", IEEE J. Solid-State Circuits SC-11(3), 1976, 374–378) adds the
 * stray capacitance C_s of each node and the diode drop V_d:
 *   V_out = V_in − V_d + N·(V_in·C/(C + C_s) − V_d) − N·I_out/((C + C_s)·f)
 * i.e. R_SSL = N/((C + C_s) f), which is the Seeman–Sanders value with C → C + C_s.
 *
 * Output ripple (the output cap alone feeds the load for half of each period, then is recharged; ICL7660S
 * datasheet, Renesas FN3179): ΔV_pp ≈ I_out/(2 f C_out) + 2·I_out·ESR_out.
 * Input current by charge conservation: I_in = |M|·I_out + I_q. A Dickson pump's clock drivers also charge
 * each node's stray capacitance through V_in every cycle, N·C_s·V_in²·f (bottom-plate loss; T. Tanzawa,
 * On-chip High-Voltage Generator Design, Springer 2013, ch. 2).
 */

export type Topology = 'inv' | 'sp' | 'dickson';

export interface PumpParams {
  topo: Topology;
  /** flying caps (series-parallel) or stages (Dickson); ignored for the inverter */
  n: number;
  vin: number;
  iout: number;
  f: number;
  cfly: number;
  cout: number;
  rsw: number;
  esrFly: number;
  esrOut: number;
  /** Dickson: stray capacitance per node, F */
  cs: number;
  /** Dickson with diodes: forward drop per diode, V (0 for switches) */
  vd: number;
  iq: number;
}

export interface Counts {
  /** ideal conversion ratio (−1 for the inverter) */
  m: number;
  nC: number;
  nS: number;
}

export function counts(topo: Topology, n: number): Counts {
  if (topo === 'inv') return { m: -1, nC: 1, nS: 4 };
  if (topo === 'sp') return { m: n + 1, nC: n, nS: 3 * n + 1 };
  return { m: n + 1, nC: n, nS: n + 1 };
}

export interface Pump extends Counts {
  /** open-circuit output (signed) */
  voc: number;
  rssl: number;
  rfsl: number;
  rfslSw: number;
  rfslEsr: number;
  rout: number;
  /** loaded output (signed) */
  vout: number;
  ripple: number;
  iin: number;
  pout: number;
  pin: number;
  eff: number | null;
  /** loss in R_out (switches, ESR, charge sharing) */
  pRout: number;
  /** loss in the diode drops */
  pDiode: number;
  /** loss from the quiescent current */
  pQ: number;
  /** Dickson: clock-driver power that charges the node strays, N·C_s·V_in²·f */
  pStray: number;
}

/** Effective flying capacitance per stage (Dickson adds the node's stray capacitance). */
export const cEff = (p: PumpParams) => (p.topo === 'dickson' ? p.cfly + p.cs : p.cfly);

export function openCircuit(p: PumpParams): number {
  const c = counts(p.topo, p.n);
  if (p.topo === 'inv') return -p.vin;
  if (p.topo === 'sp') return c.m * p.vin;
  // Dickson: input diode plus N stages, each lifting by V_in·C/(C + C_s) − V_d
  return p.vin - p.vd + p.n * ((p.vin * p.cfly) / (p.cfly + p.cs) - p.vd);
}

export const rSSL = (p: PumpParams) => counts(p.topo, p.n).nC / (cEff(p) * p.f);
export function rFSL(p: PumpParams): { sw: number; esr: number; total: number } {
  const c = counts(p.topo, p.n);
  const sw = 2 * c.nS * p.rsw;
  const esr = 4 * c.nC * p.esrFly;
  return { sw, esr, total: sw + esr };
}
export const combine = (rssl: number, rfsl: number) => Math.hypot(rssl, rfsl);

export const rippleOf = (iout: number, f: number, cout: number, esrOut: number) => iout / (2 * f * cout) + 2 * iout * esrOut;

export function pump(p: PumpParams): Pump {
  const c = counts(p.topo, p.n);
  const voc = openCircuit(p);
  const rssl = rSSL(p);
  const fs = rFSL(p);
  const rout = combine(rssl, fs.total);
  const sgn = Math.sign(voc) || 1;
  const vout = voc - sgn * p.iout * rout;
  const iin = Math.abs(c.m) * p.iout + p.iq;
  const pout = Math.abs(vout) * p.iout;
  const pStray = p.topo === 'dickson' ? p.n * p.cs * p.vin * p.vin * p.f : 0;
  const pin = p.vin * iin + pStray;
  const pDiode = p.topo === 'dickson' ? (p.n + 1) * p.vd * p.iout : 0;
  return {
    ...c,
    voc,
    rssl,
    rfsl: fs.total,
    rfslSw: fs.sw,
    rfslEsr: fs.esr,
    rout,
    vout,
    ripple: rippleOf(p.iout, p.f, p.cout, p.esrOut),
    iin,
    pout,
    pin,
    eff: pin > 0 ? pout / pin : null,
    pRout: p.iout * p.iout * rout,
    pDiode,
    pQ: p.vin * p.iq,
    pStray,
  };
}
