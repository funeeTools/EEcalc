/**
 * Modbus over serial line — frame timing, equations only (pure; seconds, Bd, bytes).
 *
 * Modbus over Serial Line Specification and Implementation Guide V1.02 (Modbus-IDA, 20 Dec 2006):
 *   RTU character: 11 bits = start + 8 data + parity + stop; no parity requires 2 stop bits (§2.5.1).
 *   ASCII character: 10 bits = start + 7 data + parity + stop; no parity requires 2 stop bits (§2.5.2).
 *   RTU frames are separated by ≥ 3.5 character times of silence (t3.5); a silence of more than 1.5 character
 *   times inside a frame (t1.5) aborts it. Above 19200 Bd fixed values are recommended: t1.5 = 750 µs,
 *   t3.5 = 1.750 ms (§2.5.1.1). RTU frame ≤ 256 bytes: address, PDU, CRC (low byte first).
 *   ASCII frame: ':' + 2 hex chars per byte of address, PDU and LRC + CR LF; up to 1 s between characters.
 *   CRC-16: preset 0xFFFF, reflected polynomial 0xA001 (§6.2.2); LRC: two's complement of the 8-bit sum (§6.2.1).
 * PDU sizes (Modbus Application Protocol Specification V1.1b §6.1–6.6, 6.11, 6.12; same in V1.1b3):
 *   01/02 read coils/inputs:      request 5, response 2 + ⌈N/8⌉   (N ≤ 2000)
 *   03/04 read registers:         request 5, response 2 + 2N      (N ≤ 125)
 *   05/06 write single:           request 5, response 5
 *   15 write multiple coils:      request 6 + ⌈N/8⌉, response 5   (N ≤ 1968)
 *   16 write multiple registers:  request 6 + 2N, response 5      (N ≤ 123)
 */

import { type Frame, frameBits } from '../uart-baud-rate/frame';

export type Mode = 'rtu' | 'ascii';
export type ParityMode = 'even' | 'odd' | 'none' | 'none1';
export type Fn = 1 | 2 | 3 | 4 | 5 | 6 | 15 | 16;

export const FN: Record<Fn, { label: string; max: number; read: boolean; bits: boolean }> = {
  1: { label: '01 Read coils', max: 2000, read: true, bits: true },
  2: { label: '02 Read discrete inputs', max: 2000, read: true, bits: true },
  3: { label: '03 Read holding registers', max: 125, read: true, bits: false },
  4: { label: '04 Read input registers', max: 125, read: true, bits: false },
  5: { label: '05 Write single coil', max: 1, read: false, bits: true },
  6: { label: '06 Write single register', max: 1, read: false, bits: false },
  15: { label: '15 Write multiple coils', max: 1968, read: false, bits: true },
  16: { label: '16 Write multiple registers', max: 123, read: false, bits: false },
};

/** UART character of the chosen mode and parity setting. 'none1' = no parity, 1 stop (outside the spec). */
export function modbusFrame(mode: Mode, parity: ParityMode): Frame {
  return { data: mode === 'rtu' ? 8 : 7, parity: parity === 'even' || parity === 'odd' ? parity : 'none', stop: parity === 'none' ? 2 : 1 };
}

export const charBits = (mode: Mode, parity: ParityMode) => frameBits(modbusFrame(mode, parity));

export const FIXED_T15 = 750e-6;
export const FIXED_T35 = 1.75e-3;

/** t1.5 and t3.5 (RTU). Above 19200 Bd the fixed values apply when `fixed` is set. */
export function silentIntervals(baud: number, bits: number, fixed: boolean): { t15: number; t35: number; fixedUsed: boolean } {
  if (fixed && baud > 19200) return { t15: FIXED_T15, t35: FIXED_T35, fixedUsed: true };
  const tc = bits / baud;
  return { t15: 1.5 * tc, t35: 3.5 * tc, fixedUsed: false };
}

/** Number of data bytes carried: N registers = 2N bytes, N coils = ⌈N/8⌉ bytes. */
export function payloadBytes(fn: Fn, n: number): number {
  if (fn === 5 || fn === 6) return 2;
  return FN[fn].bits ? Math.ceil(n / 8) : 2 * n;
}

/** PDU sizes (function code + data) of the request and the normal response. */
export function pduSizes(fn: Fn, n: number): { req: number; resp: number } {
  const p = payloadBytes(fn, n);
  if (fn === 5 || fn === 6) return { req: 5, resp: 5 };
  if (FN[fn].read) return { req: 5, resp: 2 + p };
  return { req: 6 + p, resp: 5 };
}

/** Characters on the line for a PDU: RTU address + PDU + CRC; ASCII ':' + 2·(address + PDU + LRC) + CR LF. */
export function frameChars(mode: Mode, pdu: number): number {
  return mode === 'rtu' ? pdu + 3 : 2 * (pdu + 2) + 3;
}

/** Time of a frame of `chars` characters with `pause` of silence between characters. */
export function frameTime(chars: number, tChar: number, pause: number): number {
  return chars * tChar + (chars - 1) * pause;
}

/** CRC-16/MODBUS (§6.2.2). Returns the 16-bit value; it is sent low byte first. */
export function crc16(bytes: number[]): number {
  let crc = 0xffff;
  for (const b of bytes) {
    crc ^= b & 0xff;
    for (let i = 0; i < 8; i++) crc = crc & 1 ? (crc >>> 1) ^ 0xa001 : crc >>> 1;
  }
  return crc;
}

/** LRC (§6.2.1): two's complement of the 8-bit sum of the bytes. */
export function lrc(bytes: number[]): number {
  let s = 0;
  for (const b of bytes) s = (s + b) & 0xff;
  return (-s) & 0xff;
}
