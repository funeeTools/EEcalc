/**
 * Junction temperature from the package thermal metrics. Pure; temperatures in °C, θ and Ψ in °C/W, power in W.
 *
 *   θJA (JESD51-2A, on the JEDEC test board):  T_J = T_A + P·θJA                         (TI SPRA953D eq. 1)
 *   heatsink on the case:                       T_J = T_A + P·(θJC + θCS + θSA)          (SPRA953D eq. 5)
 *   heatsink + board in parallel:               T_J ≈ T_A + P·θJA‖(θJC + θCS + θSA)      (SPRA953D eq. 6)
 *   ΨJT from the measured package-top temperature:  T_J = T_T + P·ΨJT  (JESD51-2A; SPRA953D eq. 8)
 *   ΨJB from the measured board temperature:        T_J = T_B + P·ΨJB  (JESD51-6;  SPRA953D eq. 9)
 *
 * Ψ is not a thermal resistance: it divides the junction-to-surface difference by the whole power although only
 * part of the heat crosses that surface (SPRA953D §3, §5). Every form is T_J = T_ref + P·θ_path, so each
 * solve (P, T_ref, θSA) is an exact closed-form inverse of the one forward equation.
 */

export type JtMethod = 'ja' | 'sink' | 'psiJT' | 'psiJB';

export interface JtInputs {
  method: JtMethod;
  p: number;
  /** Ambient (θ methods) */
  ta: number;
  /** Measured package-top temperature (ΨJT) */
  tt: number;
  /** Measured board temperature (ΨJB) */
  tb: number;
  thetaJA: number;
  thetaJC: number;
  thetaCS: number;
  thetaSA: number;
  psiJT: number;
  psiJB: number;
  /** Heatsink method: include the board path θJA in parallel (SPRA953D eq. 6) */
  board: boolean;
}

/** Series stack junction → case → heatsink → air */
export const sinkStack = (i: JtInputs): number => i.thetaJC + i.thetaCS + i.thetaSA;

/** The resistance (or Ψ) from the junction to the reference node of the chosen method */
export function pathTheta(i: JtInputs): number {
  switch (i.method) {
    case 'ja':
      return i.thetaJA;
    case 'psiJT':
      return i.psiJT;
    case 'psiJB':
      return i.psiJB;
    case 'sink': {
      const s = sinkStack(i);
      return i.board ? (i.thetaJA * s) / (i.thetaJA + s) : s;
    }
  }
}

/** The reference temperature of the method: ambient, measured top or measured board */
export const refTemp = (i: JtInputs): number => (i.method === 'psiJT' ? i.tt : i.method === 'psiJB' ? i.tb : i.ta);

export const junction = (i: JtInputs): number => refTemp(i) + i.p * pathTheta(i);

export interface SinkNodes {
  /** Power through the heatsink path */
  pSink: number;
  /** Power through the board (θJA) path, 0 without it */
  pBoard: number;
  tc: number;
  ts: number;
}

/** Heatsink method: split of the heat and the case and heatsink temperatures */
export function sinkNodes(i: JtInputs): SinkNodes {
  const s = sinkStack(i);
  const frac = i.board ? i.thetaJA / (i.thetaJA + s) : 1;
  const pSink = i.p * frac;
  const ts = i.ta + pSink * i.thetaSA;
  return { pSink, pBoard: i.p - pSink, ts, tc: ts + pSink * i.thetaCS };
}

/** Largest heatsink θSA for a junction target, or Infinity when the board alone is enough (eq. 6 inverted). */
export function thetaSAfor(i: JtInputs, tjTarget: number): number {
  const need = (tjTarget - i.ta) / i.p;
  if (!i.board) return need - i.thetaJC - i.thetaCS;
  if (need >= i.thetaJA) return Infinity;
  return (need * i.thetaJA) / (i.thetaJA - need) - i.thetaJC - i.thetaCS;
}
