/**
 * LoRa modulation and link budget (pure functions, SI / dB / dBm in and out).
 *
 * Modulation (Semtech SX1276/77/78/79 data sheet, Rev. 4, March 2015, §4.1.1):
 *  - symbol rate R_s = BW / 2^SF, symbol time T_s = 2^SF / BW (§4.1.1.5);
 *  - coding rate 4/(4+CR), CR = 1…4 for 4/5…4/8 (Table 14);
 *  - equivalent bit rate R_b = SF · R_s · 4/(4+CR), which reproduces the "Nominal Rb" column of Tables 12 and 15
 *    (293 bit/s at SF12, 125 kHz, 4/5);
 *  - demodulator SNR limit per SF: −7.5 dB at SF7 falling 2.5 dB per SF to −20 dB at SF12 (Table 13);
 *  - time on air (§4.1.1.7): T_preamble = (n_preamble + 4.25)·T_s,
 *    n_payload = 8 + max(ceil((8PL − 4SF + 28 + 16CRC − 20IH) / (4(SF − 2DE)))·(CR + 4), 0),
 *    T_packet = T_preamble + n_payload·T_s; low-data-rate optimisation (DE = 1) is mandated when T_s > 16 ms (§4.1.1.6).
 * Sensitivity: thermal noise k·T₀ = −173.98 dBm/Hz (T₀ = 290 K) over the channel bandwidth, plus the receiver
 * noise figure and the demodulator SNR limit (the same k·T₀·B·F + SNR form as the RF link-budget page).
 * Path loss: free space or log-distance, imported from the RF link-budget page.
 * Duty cycle: ETSI EN 300 220-2 V3.2.1 (2018-06) Table B.1 (bands L, M, N, P, Q in 863–870 MHz).
 */

import { KT0_DBM_HZ, type PathParams, pathLoss } from '@/calculators/rf-link-budget/model';

export const SF_MIN = 7;
export const SF_MAX = 12;
export const SFS = [7, 8, 9, 10, 11, 12];

/** Demodulator SNR limit (dB), SX1276 data sheet Table 13. */
export const SNR_LIMIT: Record<number, number> = { 6: -5, 7: -7.5, 8: -10, 9: -12.5, 10: -15, 11: -17.5, 12: -20 };

/** Typical RF sensitivity (dBm) of the SX1276, HF port, highest LNA gain, SX1276 data sheet §2.5.5 (RFS_L125/250/500_HF). */
export const DS_SENS: Record<number, Record<number, number>> = {
  125e3: { 7: -123, 8: -126, 9: -129, 10: -132, 11: -133, 12: -136 },
  250e3: { 7: -120, 8: -123, 9: -125, 10: -128, 11: -130, 12: -133 },
  500e3: { 7: -116, 8: -119, 9: -122, 10: -125, 11: -128, 12: -130 },
};

/** Symbol time above which the data sheet mandates low-data-rate optimisation (s). */
export const LDRO_TS = 16e-3;

export type Ldro = 'auto' | 'on' | 'off';

export interface LoraParams {
  sf: number;
  /** Channel bandwidth (Hz) */
  bw: number;
  /** 1…4 for 4/5…4/8 */
  cr: number;
  /** Payload bytes */
  pl: number;
  /** Programmed preamble length (symbols) */
  preamble: number;
  /** true = explicit header (IH = 0) */
  header: boolean;
  crc: boolean;
  ldro: Ldro;
}

export interface Modulation {
  ts: number;
  rs: number;
  rb: number;
  de: 0 | 1;
  nPayload: number;
  tPreamble: number;
  tPayload: number;
  toa: number;
}

export const symbolTime = (sf: number, bw: number) => 2 ** sf / bw;

export function modulation(p: LoraParams): Modulation {
  const ts = symbolTime(p.sf, p.bw);
  const de: 0 | 1 = p.ldro === 'on' ? 1 : p.ldro === 'off' ? 0 : ts > LDRO_TS ? 1 : 0;
  const num = 8 * p.pl - 4 * p.sf + 28 + 16 * (p.crc ? 1 : 0) - 20 * (p.header ? 0 : 1);
  const nPayload = 8 + Math.max(Math.ceil(num / (4 * (p.sf - 2 * de))) * (p.cr + 4), 0);
  const tPreamble = (p.preamble + 4.25) * ts;
  const tPayload = nPayload * ts;
  return { ts, rs: 1 / ts, rb: (p.sf / ts) * (4 / (4 + p.cr)), de, nPayload, tPreamble, tPayload, toa: tPreamble + tPayload };
}

/** Receiver sensitivity (dBm): k·T₀·BW + NF + demodulator SNR limit. */
export const sensitivity = (sf: number, bw: number, nf: number) => KT0_DBM_HZ + 10 * Math.log10(bw) + nf + SNR_LIMIT[sf];

export interface BudgetIn {
  pt: number;
  ltx: number;
  gt: number;
  gr: number;
  lrx: number;
  /** Extra losses (building entry, foliage, body) dB */
  lx: number;
  nf: number;
  bw: number;
}

export interface Budget {
  eirp: number;
  pl: number;
  pr: number;
  noise: number;
  sens: number;
  snr: number;
  margin: number;
}

export function budget(d: number, sf: number, path: PathParams, b: BudgetIn): Budget {
  const pl = pathLoss(d, path);
  const eirp = b.pt - b.ltx + b.gt;
  const pr = eirp - pl - b.lx + b.gr - b.lrx;
  const noise = KT0_DBM_HZ + 10 * Math.log10(b.bw) + b.nf;
  const sens = noise + SNR_LIMIT[sf];
  return { eirp, pl, pr, noise, sens, snr: pr - noise, margin: pr - sens };
}

/** Duty-cycle bookkeeping: longest silence after each packet and whole packets per hour. */
export function dutyCycle(toa: number, dc: number): { off: number; perHour: number } {
  if (!(dc > 0) || dc >= 1) return { off: 0, perHour: Math.floor(3600 / toa) };
  return { off: toa * (1 / dc - 1), perHour: Math.floor((dc * 3600) / toa + 1e-9) };
}
