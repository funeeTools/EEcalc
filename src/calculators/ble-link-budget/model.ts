/**
 * Bluetooth LE link budget (pure functions, SI / dB / dBm in and out).
 *
 * Bluetooth Core Specification v5.4 (2023), Vol 6 (Low Energy Controller):
 *  - Part A §2: 40 RF channels, 2402–2480 MHz, band 2400–2483.5 MHz.
 *  - Part A §3: power at the maximum setting between 0.01 mW (−20 dBm) and 100 mW (+20 dBm) (lower settings are
 *    allowed); Table 3.1 power classes by that maximum, in mW: 1 (> 10 … 100), 1.5 (> 2.5 … 10), 2 (> 1 … 2.5), 3 (0.01 … 1).
 *  - Part A §1 / §4.6: 1 Msym/s modulation carries LE 1M (1 Mb/s) and LE Coded (S = 2: 500 kb/s, S = 8: 125 kb/s);
 *    2 Msym/s carries LE 2M (2 Mb/s).
 *  - Part A §4.1 Table 4.2: actual sensitivity ≤ −70 dBm (uncoded PHYs), ≤ −75 dBm (Coded S = 2), ≤ −82 dBm
 *    (Coded S = 8), at the BER of Table 4.1 (0.1 % for payloads up to 37 bytes, down to 0.017 % up to 255 bytes).
 *  - Part B §2.1: uncoded packet = preamble (1 octet LE 1M, 2 octets LE 2M) + access address 4 + PDU 2…258 + CRC 3
 *    octets, all at the PHY bit rate (44…2128 µs).
 *  - Part B §2.2 Table 2.1: coded packet = preamble 80 µs + FEC block 1 (access address 32 bits, CI 2, TERM1 3,
 *    always S = 8: 256 + 16 + 24 µs) + FEC block 2 (PDU, CRC 24 bits, TERM2 3 bits at S µs per bit) (462…17040 µs).
 *  - Part B §2.4: data PDU = 16-bit header + payload ≤ 251 octets + 4-octet MIC on encrypted links with a payload.
 *  - Part B §4.1.1: inter frame space T_IFS = 150 µs.
 * Typical receiver sensitivities: Nordic nRF52840 Product Brief v2.0; TI CC2652R data sheet SWRS207J (Nov 2023) §8.10.
 * Path loss: free space or log-distance, imported from the RF link-budget page; indoor exponents from
 * ITU-R P.1238-9 (2017) Table 2 at 2.4 GHz (N = 28 residential, 30 office, d₀ = 1 m).
 */

import { type PathParams, pathLoss } from '@/calculators/rf-link-budget/model';

export type Phy = '1m' | '2m' | 's2' | 's8';
export const PHYS: Phy[] = ['1m', '2m', 's2', 's8'];
export const PHY_NAME: Record<Phy, string> = { '1m': 'LE 1M', '2m': 'LE 2M', s2: 'LE Coded S=2', s8: 'LE Coded S=8' };
/** Data rate of the PDU (bit/s). */
export const RATE: Record<Phy, number> = { '1m': 1e6, '2m': 2e6, s2: 500e3, s8: 125e3 };

export type Radio = 'spec' | 'nrf52840' | 'cc2652r' | 'custom';
/** Receiver sensitivity per PHY (dBm). */
export const SENS: Record<Exclude<Radio, 'custom'>, Record<Phy, number>> = {
  spec: { '1m': -70, '2m': -70, s2: -75, s8: -82 }, // Core 5.4 Vol 6 Part A Table 4.2 (minimum requirement)
  nrf52840: { '1m': -96, '2m': -92, s2: -99, s8: -103 }, // nRF52840 Product Brief v2.0
  cc2652r: { '1m': -97, '2m': -91, s2: -100, s8: -105 }, // CC2652R SWRS207J §8.10, BER 1e-3
};
/** Maximum output power of the radio (dBm), same sources. */
export const PMAX: Partial<Record<Radio, number>> = { nrf52840: 8, cc2652r: 5 };

export const T_IFS = 150e-6;
export const PAYLOAD_MAX = 251;
export const MIC = 4;
export const PT_SPEC: [number, number] = [-20, 20];

/** Bytes of the PDU: 2-byte header + payload + MIC (encrypted links, non-empty payload). */
export const pduBytes = (payload: number, mic: boolean) => 2 + payload + (mic && payload > 0 ? MIC : 0);

/** Air time of one packet (s) carrying a PDU of `pdu` bytes. */
export function airtime(phy: Phy, pdu: number): number {
  if (phy === '1m') return (8 * (1 + 4 + pdu + 3)) / 1e6;
  if (phy === '2m') return (8 * (2 + 4 + pdu + 3)) / 2e6;
  const s = phy === 's2' ? 2 : 8;
  return (80 + 256 + 16 + 24 + s * (8 * pdu + 24 + 3)) * 1e-6;
}

/**
 * Air-time ceiling on one-way throughput (bit/s): one data packet, T_IFS, an empty acknowledgement, T_IFS, repeated
 * back to back (connection events filling the whole interval). Real stacks reach less.
 */
export function throughputCeiling(phy: Phy, payload: number, mic: boolean): number {
  const cycle = airtime(phy, pduBytes(payload, mic)) + T_IFS + airtime(phy, 2) + T_IFS;
  return (8 * payload) / cycle;
}

/**
 * Bluetooth LE power class of the output power at the maximum setting (Core 5.4 Vol 6 Part A Table 3.1, boundaries in
 * mW: Class 1 100 ≥ P > 10, Class 1.5 10 ≥ P > 2.5, Class 2 2.5 ≥ P > 1, Class 3 1 ≥ P ≥ 0.01), or null outside 0.01–100 mW.
 */
export function powerClass(pDbm: number): string | null {
  const mw = 10 ** (pDbm / 10);
  const eps = 1e-9;
  if (mw > 100 * (1 + eps) || mw < 0.01 * (1 - eps)) return null;
  if (mw > 10 * (1 + eps)) return '1';
  if (mw > 2.5 * (1 + eps)) return '1.5';
  if (mw > 1 * (1 + eps)) return '2';
  return '3';
}

export interface BudgetIn {
  pt: number;
  gt: number;
  gr: number;
  /** Body and enclosure loss, both ends together (dB) */
  lb: number;
  /** Walls, floors and other losses (dB) */
  lx: number;
}

export interface Budget {
  eirp: number;
  pl: number;
  pr: number;
  sens: number;
  margin: number;
}

export function budget(d: number, sens: number, path: PathParams, b: BudgetIn): Budget {
  const pl = pathLoss(d, path);
  const eirp = b.pt + b.gt;
  const pr = eirp - b.lb - pl - b.lx + b.gr;
  return { eirp, pl, pr, sens, margin: pr - sens };
}
