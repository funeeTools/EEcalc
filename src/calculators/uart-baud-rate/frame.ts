/**
 * Asynchronous serial (UART) character framing — shared by the UART baud-rate, LIN and Modbus pages.
 * Pure functions, SI units (seconds, bit/s).
 *
 * A character is 1 start bit, 5–9 data bits sent LSB first, an optional parity bit and 1, 1.5 or 2 stop
 * bits, so it occupies N = 1 + D + P + S bit times. The receiver resynchronises on the falling edge of
 * every start bit, so clock errors only accumulate across one character.
 *
 * Receiver tolerance (the data-recovery model of the Microchip/Atmel AVR USART data sheets, e.g. ATmega8A
 * §24.8.3 "Asynchronous Operational Range", Tables 24-2/24-3): with S samples per bit, numbered 1…S, the
 * bit value is the majority of samples SF, SF+1, SF+2 (SM = SF+1 is the middle one). The start edge is
 * found to within one sample period. The data stream from the other end may be slower or faster than the
 * receiver by the ratios
 *     R_slow = (D + 1)·S / (S − 1 + D·S + S_F)
 *     R_fast = (D + 2)·S / ((D + 1)·S + S_M)
 * where D = data + parity bits. R_slow keeps the first voting sample of the stop bit inside it when the
 * stream is slow; R_fast keeps the middle sample inside it when the stream is fast. Only the first stop
 * bit is sampled, so a second stop bit does not widen the window. A single-sample receiver is the same
 * model with S_F = S_M.
 */

import { InputError } from '@/core/calc/types';

export type Parity = 'none' | 'even' | 'odd';

/** Baud-rate units shared by the serial-bus pages. */
export const U_BAUD: Record<string, number> = { kBd: 1e3, Bd: 1, MBd: 1e6 };

export interface Frame {
  /** Data bits per character (5–9) */
  data: number;
  parity: Parity;
  /** Stop bits: 1, 1.5 or 2 */
  stop: number;
}

/** Bit times per character: start + data + parity + stop. */
export function frameBits(f: Frame): number {
  return 1 + f.data + (f.parity === 'none' ? 0 : 1) + f.stop;
}

/** Data and parity bits: the "D" of the receiver-tolerance equations. */
export function dataParityBits(f: Frame): number {
  return f.data + (f.parity === 'none' ? 0 : 1);
}

/** Time of one character at `baud` bit/s. */
export function charTime(f: Frame, baud: number): number {
  return frameBits(f) / baud;
}

export interface Sampling {
  /** Samples per bit (oversampling), S */
  s: number;
  /** First voting sample, S_F (1-based) */
  sf: number;
  /** Middle (deciding) sample, S_M */
  sm: number;
}

/** 3-sample majority centred on the bit (AVR: 8, 9, 10 of 16; 4, 5, 6 of 8) or one sample at S/2 + 1. */
export function sampling(os: number, majority: boolean): Sampling {
  return majority ? { s: os, sf: os / 2, sm: os / 2 + 1 } : { s: os, sf: os / 2 + 1, sm: os / 2 + 1 };
}

export interface Tolerance {
  /** Slowest incoming bit rate the receiver accepts, as a ratio to its own bit rate (< 1) */
  rSlow: number;
  /** Fastest incoming bit rate it accepts (> 1) */
  rFast: number;
}

/** AVR data-sheet receiver window for D data + parity bits. */
export function receiverTolerance(d: number, sm: Sampling): Tolerance {
  const S = sm.s;
  return {
    rSlow: ((d + 1) * S) / (S - 1 + d * S + sm.sf),
    rFast: ((d + 2) * S) / ((d + 1) * S + sm.sm),
  };
}

/** The bits of one character, in the order sent (1 = mark/idle/recessive, 0 = space/dominant). */
export function characterBits(f: Frame, value: number): { level: number; name: string }[] {
  const out: { level: number; name: string }[] = [{ level: 0, name: 'St' }];
  let ones = 0;
  for (let i = 0; i < f.data; i++) {
    const b = (value >> i) & 1;
    ones += b;
    out.push({ level: b, name: `${i}` });
  }
  if (f.parity !== 'none') out.push({ level: f.parity === 'even' ? ones & 1 : (ones & 1) ^ 1, name: 'P' });
  out.push({ level: 1, name: 'Sp' });
  if (f.stop > 1) out.push({ level: 1, name: f.stop === 2 ? 'Sp' : '½' });
  return out;
}

/** Parse "4A 55 93 E5", "0x4A,0x55" or "4A5593E5" into bytes; null for an empty box. */
export function parseHex(text: string): number[] | null {
  const t = (text ?? '').trim();
  if (!t) return null;
  const parts = t.split(/[\s,;:]+/).filter(Boolean);
  const out: number[] = [];
  for (let p of parts) {
    p = p.replace(/^0x/i, '');
    if (!/^[0-9a-f]+$/i.test(p)) throw new InputError(`"${p}" in the data is not a hex byte.`, ['Type the bytes in hex, separated by spaces or commas, e.g. "4A 55 93 E5" or "0x4A,0x55".']);
    if (p.length % 2) p = '0' + p;
    for (let i = 0; i < p.length; i += 2) out.push(parseInt(p.slice(i, i + 2), 16));
  }
  return out;
}
