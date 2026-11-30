/**
 * LIN bus timing — equations only (pure; seconds, bit/s, ohms, farads, metres).
 * Source: LIN Specification Package Revision 2.2A (LIN Consortium, 31 Dec 2010); ISO 17987 carries the same
 * numbers.
 *
 * Frame (§2.3.2, eq. 3–8):
 *   T_Header_Nominal   = 34·T_bit          (break 13 + delimiter 1 + sync 10 + PID 10)
 *   T_Response_Nominal = 10·(N_Data + 1)·T_bit   (data bytes + checksum)
 *   T_Frame_Nominal    = T_Header_Nominal + T_Response_Nominal
 *   T_Header_Maximum   = 1.4·T_Header_Nominal,  T_Response_Maximum = 1.4·T_Response_Nominal
 *   T_Frame_Maximum    = T_Header_Maximum + T_Response_Maximum
 * Schedule (§2.4.2, eq. 9–10): T_Frame_Slot = T_base·n  and  T_Frame_Slot > jitter + T_Frame_Maximum.
 * Break (§2.3.1.1): master break ≥ 13 nominal bits dominant, delimiter ≥ 1 bit; slave detection threshold
 *   11 local bit times (9.5 nominal bits allowed for slaves with a tolerance better than F_TOL_RES_SLAVE).
 * Bit rate 1…20 kbit/s (§6.3). Tolerances (Tables 6.1–6.3): F_TOL_RES_MASTER < 0.5 %, F_TOL_RES_SLAVE < 1.5 %,
 *   F_TOL_UNSYNC < 14 %, F_TOL_SYNC < 2 % (relative to the master), F_TOL_SL_to_SL < 2 %.
 * Bit sampling (§6.4.3, Table 6.4): t_EBS ≥ 7/16 T_bit, t_LBS = 10/16 T_bit − t_BFS, t_BFS ≤ 2/16 T_bit.
 * Bus (§6.5.5, eq. 13–15, Table 6.11): C_BUS = C_MASTER + n·C_SLAVE + C'_LINE·LEN_BUS, τ = C_BUS·R_BUS,
 *   R_BUS = R_master ∥ R_slave1 ∥ … ; LEN_BUS ≤ 40 m, C_BUS 1…10 nF, τ 1…5 µs, ≤ 16 nodes.
 *   Pull-ups (Table 6.7): R_master 900…1100 Ω (1 kΩ typ), R_slave 20…60 kΩ (30 kΩ typ).
 */

export const LIN = {
  rateMin: 1e3,
  rateMax: 20e3,
  breakBits: 13,
  delimBits: 1,
  headerBits: 34,
  maxFactor: 1.4,
  tolMaster: 0.005,
  tolSlaveRes: 0.015,
  tolUnsync: 0.14,
  tolSync: 0.02,
  tolSlToSl: 0.02,
  slaveBreakThreshold: 11,
  lenMax: 40,
  cBusMin: 1e-9,
  cBusMax: 10e-9,
  tauMin: 1e-6,
  tauMax: 5e-6,
  nodesMax: 16,
} as const;

export interface FrameTimes {
  tBit: number;
  headerNom: number;
  responseNom: number;
  frameNom: number;
  headerMax: number;
  responseMax: number;
  frameMax: number;
}

export function frameTimes(rate: number, nData: number): FrameTimes {
  const tBit = 1 / rate;
  const headerNom = LIN.headerBits * tBit;
  const responseNom = 10 * (nData + 1) * tBit;
  return {
    tBit,
    headerNom,
    responseNom,
    frameNom: headerNom + responseNom,
    headerMax: LIN.maxFactor * headerNom,
    responseMax: LIN.maxFactor * responseNom,
    frameMax: LIN.maxFactor * (headerNom + responseNom),
  };
}

/** Bits in T_Frame_Maximum: 1.4·(34 + 10·(N + 1)). */
export const frameMaxBits = (nData: number) => LIN.maxFactor * (LIN.headerBits + 10 * (nData + 1));

/** Lowest bit rate whose T_Frame_Maximum + jitter fits a slot (eq. 10 at equality). */
export function rateForSlot(slot: number, jitter: number, nData: number): number {
  return frameMaxBits(nData) / (slot - jitter);
}

/** Protected identifier: ID in bits 0–5, P0 = ID0⊕ID1⊕ID2⊕ID4, P1 = ¬(ID1⊕ID3⊕ID4⊕ID5) (§2.3.1.3). */
export function protectedId(id: number): number {
  const b = (i: number) => (id >> i) & 1;
  const p0 = b(0) ^ b(1) ^ b(2) ^ b(4);
  const p1 = (b(1) ^ b(3) ^ b(4) ^ b(5)) ^ 1;
  return (id & 0x3f) | (p0 << 6) | (p1 << 7);
}

export interface Bus {
  cBus: number;
  rBus: number;
  tau: number;
}

/** Bus capacitance, pull-up resistance and time constant for a master and n slaves (eq. 13–15). */
export function bus(n: number, rM: number, rS: number, cM: number, cS: number, cLine: number, len: number): Bus {
  const cBus = cM + n * cS + cLine * len;
  const rBus = 1 / (1 / rM + n / rS);
  return { cBus, rBus, tau: cBus * rBus };
}

/** Longest bus that keeps C_BUS ≤ 10 nF and τ ≤ 5 µs (not capped at 40 m; may be negative). */
export function maxLength(n: number, rM: number, rS: number, cM: number, cS: number, cLine: number): { len: number; by: 'cBus' | 'tau' } {
  const rBus = 1 / (1 / rM + n / rS);
  const lc = (LIN.cBusMax - cM - n * cS) / cLine;
  const lt = (LIN.tauMax / rBus - cM - n * cS) / cLine;
  return lc <= lt ? { len: lc, by: 'cBus' } : { len: lt, by: 'tau' };
}

/** Most slaves (≤ 15) whose bus stays within C_BUS ≤ 10 nF and τ ≤ 5 µs at this length. */
export function maxSlaves(rM: number, rS: number, cM: number, cS: number, cLine: number, len: number): number {
  let best = 0;
  for (let n = 1; n <= LIN.nodesMax - 1; n++) {
    const b = bus(n, rM, rS, cM, cS, cLine, len);
    if (b.cBus <= LIN.cBusMax * (1 + 1e-12) && b.tau <= LIN.tauMax * (1 + 1e-12)) best = n;
  }
  return best;
}

/**
 * Break detection window, exact (no linearisation), with tolerances as frequency deviations F/F_nom − 1 as in
 * LIN 2.2A Table 6.1. The master break lasts 13 master bits and the longest dominant run inside a byte is 9 bits
 * (start + eight zeros); the slave flags a break after 11 of its own bits. With bit time T_nom/(1 + dev):
 *   break seen:      13/(1 + m) ≥ 11/(1 + x)  →  x ≥ 11(1 + m)/13 − 1
 *   no false break:   9/(1 + m) < 11/(1 + x)  →  x < 11(1 + m)/9 − 1
 * Returns the lowest and highest slave frequency deviation for a master deviation m.
 */
export function breakLimits(masterDev: number): { low: number; high: number } {
  return { low: (11 / 13) * (1 + masterDev) - 1, high: (11 / 9) * (1 + masterDev) - 1 };
}
