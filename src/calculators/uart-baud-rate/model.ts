/**
 * UART baud-rate generators and the clock-error budget — equations only (pure; Hz, bit/s, fractions).
 *
 * Generators (bit rate = f_clk / (OS · D_eff)):
 *   16550    D_eff = DL, 16-bit divisor latch 1…65535, OS = 16
 *            (TI TL16C550D data sheet: "divisor = XIN frequency input ÷ (desired baud rate × 16)")
 *   stm16    STM32 USART, OVER8 = 0: D_eff = USARTDIV = mantissa + fraction/16 (4-bit fraction), OS = 16
 *   stm8     STM32 USART, OVER8 = 1: USARTDIV = mantissa + fraction/8 (3-bit fraction, BRR bit 3 = 0), OS = 8
 *            (RM0402 / RM0090 "Fractional baud rate generation": Tx/Rx baud = f_CK / (8·(2 − OVER8)·USARTDIV);
 *            examples USARTDIV 25.62 → BRR 0x19A (OVER8 = 0) or 0x195 (OVER8 = 1), both 25.625)
 *   avr      AVR USART U2X = 0: D_eff = UBRR + 1, 12-bit UBRR, OS = 16
 *   avr2x    AVR USART U2X = 1: D_eff = UBRR + 1, OS = 8
 *            (ATmega8A data sheet, USART internal clock generation: BAUD = f_OSC / (16·(UBRR + 1)), U2X: f_OSC / (8·(UBRR + 1));
 *            Error[%] = (BaudRate_closest match / BaudRate − 1)·100 %)
 * The register value is rounded to the nearest step, as in the vendors' worked examples.
 *
 * Clock budget: the incoming/receiver bit-rate ratio must stay inside [R_slow, R_fast] (./frame.ts) in both
 * directions. This end runs at B·(1 + e)·(1 ± t₁) (e = divisor error, t₁ = its clock tolerance), the
 * other end at B·(1 ± t₂) (t₂ = its total baud-rate error).
 */

import type { Tolerance } from './frame';

export type GenKind = 'x16' | 'stm16' | 'stm8' | 'avr' | 'avr2x';

export interface Generator {
  label: string;
  /** Oversampling (clocks per bit seen by the receiver) */
  os: number;
  /** Register resolution of the divisor */
  step: number;
  /** Register value range */
  min: number;
  max: number;
  /** D_eff = register value + offset (AVR: UBRR + 1) */
  offset: number;
}

export const GEN: Record<GenKind, Generator> = {
  x16: { label: '16550-type, 16× integer divisor', os: 16, step: 1, min: 1, max: 65535, offset: 0 },
  stm16: { label: 'STM32 USART 16× (4-bit fraction)', os: 16, step: 1 / 16, min: 1, max: 4095 + 15 / 16, offset: 0 },
  stm8: { label: 'STM32 USART 8× (3-bit fraction)', os: 8, step: 1 / 8, min: 1, max: 4095 + 7 / 8, offset: 0 },
  avr: { label: 'AVR UBRR, U2X = 0 (16×)', os: 16, step: 1, min: 0, max: 4095, offset: 1 },
  avr2x: { label: 'AVR UBRR, U2X = 1 (8×)', os: 8, step: 1, min: 0, max: 4095, offset: 1 },
};

/** Divisor register value that is exact for this clock and bit rate (not rounded). */
export function exactDivisor(g: Generator, fclk: number, baud: number): number {
  return fclk / (g.os * baud) - g.offset;
}

/** Nearest register setting (round half up, in steps of g.step). */
export function quantise(g: Generator, div: number): number {
  return Math.floor(div / g.step + 0.5 + 1e-9) * g.step;
}

/** True when `div` is a value the register can hold (a multiple of the step, inside the range). */
export function representable(g: Generator, div: number): boolean {
  const k = div / g.step;
  return Math.abs(k - Math.round(k)) < 1e-6 && div >= g.min - 1e-9 && div <= g.max + 1e-9;
}

export const baudOf = (g: Generator, fclk: number, div: number) => fclk / (g.os * (div + g.offset));
export const clockFor = (g: Generator, baud: number, div: number) => g.os * (div + g.offset) * baud;

/** Highest and lowest bit rates the generator can produce from fclk. */
export function baudRange(g: Generator, fclk: number): { hi: number; lo: number } {
  return { hi: baudOf(g, fclk, g.min), lo: baudOf(g, fclk, g.max) };
}

/** Rounded divisor for a target rate, its actual rate and signed error; null when outside the register range. */
export function design(g: Generator, fclk: number, baud: number): { div: number; actual: number; err: number } | null {
  const q = quantise(g, exactDivisor(g, fclk, baud));
  if (q < g.min - 1e-9 || q > g.max + 1e-9) return null;
  const actual = baudOf(g, fclk, q);
  return { div: q, actual, err: actual / baud - 1 };
}

/** Register contents as text: BRR in hex for STM32, UBRR for AVR, DLM/DLL for the 16550. */
export function registerText(kind: GenKind, div: number): string {
  const hex = (v: number, n: number) => `0x${Math.round(v).toString(16).toUpperCase().padStart(n, '0')}`;
  if (kind === 'x16') return `DLM ${hex(Math.floor(div / 256), 2)}, DLL ${hex(div % 256, 2)}`;
  if (kind === 'avr' || kind === 'avr2x') return `UBRR ${div} (UBRRH ${hex(Math.floor(div / 256), 2)}, UBRRL ${hex(div % 256, 2)})`;
  const m = Math.floor(div + 1e-9);
  const f = Math.round((div - m) * (kind === 'stm16' ? 16 : 8));
  return `BRR ${hex(m * 16 + f, 4)} (mantissa ${m}, fraction ${f}/${kind === 'stm16' ? 16 : 8})`;
}

export interface Budget {
  /** Incoming/receiver ratio range at this end (other end transmits) */
  rx: { lo: number; hi: number };
  /** Ratio range at the other end (this end transmits) */
  tx: { lo: number; hi: number };
  /** Smallest headroom to the window, as a fraction of the bit rate (negative = fails) */
  headroom: number;
  ok: boolean;
}

/** Worst-case bit-rate ratios in both directions. e = divisor error, t1 = this clock ±, t2 = other end ±. */
export function budget(e: number, t1: number, t2: number, tol: Tolerance): Budget {
  const rx = { lo: (1 - t2) / ((1 + e) * (1 + t1)), hi: (1 + t2) / ((1 + e) * (1 - t1)) };
  const tx = { lo: ((1 + e) * (1 - t1)) / (1 + t2), hi: ((1 + e) * (1 + t1)) / (1 - t2) };
  const headroom = Math.min(rx.lo - tol.rSlow, tol.rFast - rx.hi, tx.lo - tol.rSlow, tol.rFast - tx.hi);
  return { rx, tx, headroom, ok: headroom >= 0 };
}

/** Largest clock tolerance t1 of this end that keeps both directions inside the window (may be < 0). */
export function maxClockTolerance(e: number, t2: number, tol: Tolerance): number {
  const k = 1 + e;
  return Math.min(1 - (1 + t2) / (k * tol.rFast), (1 - t2) / (k * tol.rSlow) - 1, (tol.rFast * (1 - t2)) / k - 1, 1 - (tol.rSlow * (1 + t2)) / k);
}

export const STANDARD_BAUDS = [300, 600, 1200, 2400, 4800, 9600, 14400, 19200, 28800, 38400, 57600, 76800, 115200, 230400, 250000, 460800, 500000, 921600, 1e6, 2e6, 3e6];

/**
 * STM32 USART receiver tolerance (RM0402 §"USART receiver tolerance to clock deviation", Tables 150/151;
 * same figures in RM0090 and RM0430). Total deviation the receiver accepts, ± fraction, by oversampling,
 * ONEBIT, word length (M = 0: 8 data + parity bits, 10-bit frame; M = 1: 9, 11-bit frame) and whether
 * DIV_Fraction is 0. The values follow (½ − sampling loss)/N with N = 10 or 11.
 */
const STM_TOL: Record<8 | 16, Record<'maj' | 'one', { m0: [number, number]; m1: [number, number] }>> = {
  16: { maj: { m0: [3.75, 3.33], m1: [3.41, 3.03] }, one: { m0: [4.375, 3.88], m1: [3.97, 3.53] } },
  8: { maj: { m0: [2.5, 2.0], m1: [2.27, 1.82] }, one: { m0: [3.75, 3.0], m1: [3.41, 2.73] } },
};

export function stmTolerance(os: number, onebit: boolean, dataParity: number, fraction: boolean): Tolerance {
  const row = STM_TOL[os === 8 ? 8 : 16][onebit ? 'one' : 'maj'][dataParity >= 9 ? 'm1' : 'm0'];
  const t = row[fraction ? 1 : 0] / 100;
  return { rSlow: 1 - t, rFast: 1 + t };
}

/** True when the STM32 divisor has a non-zero fractional part (DIV_Fraction ≠ 0). */
export const hasFraction = (div: number) => Math.abs(div - Math.round(div)) > 1e-9;

/**
 * The ratio (stream rate / receiver rate) of the budget with the least headroom, and where the receiver's
 * deciding stop-bit sample falls for it, in bits from the stop-bit centre: ±0.5 is exactly the edge of the
 * window, so the drawing and the PASS/FAIL verdict agree.
 *  AVR model: fast stream → middle sample S_M one tick late; slow → first sample S_F with no detection delay.
 *  Vendor-table model (STM32): no sample positions given, so the offset is the share of the half-bit margin used.
 */
export function worstSample(b: Budget, tol: Tolerance, d: number, smp: { s: number; sf: number; sm: number } | null): { ratio: number; offset: number } {
  const rs = [b.rx.lo, b.rx.hi, b.tx.lo, b.tx.hi];
  const margin = (r: number) => Math.min(r - tol.rSlow, tol.rFast - r);
  const ratio = rs.reduce((a, r) => (margin(r) < margin(a) ? r : a));
  const fast = ratio >= 1;
  let offset: number;
  if (smp) {
    const ticks = fast ? (d + 1) * smp.s + smp.sm : (d + 1) * smp.s + smp.sf - 1;
    offset = (ticks / smp.s) * ratio - (d + 1.5);
  } else offset = 0.5 * (ratio - 1) / (fast ? tol.rFast - 1 : 1 - tol.rSlow);
  return { ratio, offset };
}
