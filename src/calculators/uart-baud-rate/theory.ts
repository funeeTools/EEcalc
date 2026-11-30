import type { TheoryContent } from '@/core/calc/types';

export const theory: TheoryContent = {
  intro: {
    title: 'UART baud rate — how this calculator works',
    lead:
      'A UART has no clock line: each end makes its own bit rate by dividing a local clock, and the receiver times every bit from the falling edge of the start bit. This page finds the divisor for four common generator types, the bit rate and error that divisor really gives, and whether the two ends stay close enough for the receiver to sample the last bit of every character correctly.',
  },
  sections: [
    {
      title: 'Baud-rate generators',
      html: `<p>Every generator here divides the peripheral clock $f_{clk}$ by an oversampling factor $OS$ and a divisor $D_{eff}$:</p>
$$B = \\frac{f_{clk}}{OS \\cdot D_{eff}}, \\qquad e = \\frac{B_{actual}}{B_{target}} - 1$$
<table class="kv" style="max-width:640px"><tr><th>Generator</th><th>$OS$</th><th>$D_{eff}$</th><th>Register</th></tr>
<tr><td>16550-type UART</td><td>16</td><td>DL, whole number 1…65535</td><td>DLM:DLL</td></tr>
<tr><td>STM32 USART, OVER8 = 0</td><td>16</td><td>USARTDIV = mantissa + fraction/16</td><td>BRR = 16·USARTDIV</td></tr>
<tr><td>STM32 USART, OVER8 = 1</td><td>8</td><td>USARTDIV = mantissa + fraction/8</td><td>BRR = mantissa·16 + fraction (bit 3 = 0)</td></tr>
<tr><td>AVR USART, U2X = 0 / 1</td><td>16 / 8</td><td>UBRR + 1, UBRR 0…4095</td><td>UBRRH:UBRRL</td></tr></table>
<p>The exact divisor $f_{clk}/(OS\\,B)$ is rounded to the nearest register step, as the vendors’ own examples do (USARTDIV 25.62 becomes 25.625: BRR 0x19A with OVER8 = 0, 0x195 with OVER8 = 1). A fractional divisor makes the bit time a whole number of clock cycles, so the error is at most half a clock cycle per bit; a whole-number divisor can be off by half a step of 16 or 8 cycles, which is why 115 200 Bd from 16 MHz on an AVR is 3.5 % off (UBRR 8) while 14.7456 MHz divides exactly. With OVER8 = 1 the page rounds to the nearest 1/8 as RM0402 does; the newer STM32 families (RM0360, RM0351) round USARTDIV in 1/16 steps and then drop the last bit, so an odd number of sixteenths goes down to the 1/8 below; their divisor can then be 1/8 lower than shown here (a 0.95 fraction gives 8.875 there and 9 here).</p>`,
    },
    {
      title: 'What the receiver tolerates',
      html: `<p>The receiver samples each bit $S$ times (its oversampling). It detects the start edge to within one sample period, then decides each bit by a majority vote of samples $S_F$, $S_F+1$, $S_F+2$ near the bit centre (8, 9, 10 of 16; 4, 5, 6 of 8). Because it restarts its timing on every start bit, a bit-rate mismatch only has to be survived for one character: up to and including the first stop bit. The AVR data sheets give the window for $D$ data + parity bits as the ratio of the incoming bit rate to the receiver’s own:</p>
$$R_{slow} = \\frac{(D+1)\\,S}{S - 1 + D\\,S + S_F}, \\qquad R_{fast} = \\frac{(D+2)\\,S}{(D+1)\\,S + S_M}$$
<p>$R_{slow}$ keeps the first voting sample of the stop bit inside the stop bit when the stream is slow; $R_{fast}$ keeps the middle sample inside it when the stream is fast. For 8 data bits, no parity and 16× sampling this is −4.64 % … +4.58 %; with 8× sampling −4.00 % … +3.90 %. A single-sample receiver uses $S_F = S_M = S/2 + 1$. Only the first stop bit is sampled, so a second stop bit adds idle time but no tolerance. The page applies this model to the AVR and to the 16550, whose data sheet does not give its sample positions in that detail.</p>
<p>For the STM32 USART the page uses ST’s own tolerance table instead (RM0402 Tables 150/151, also in RM0090): the total deviation the receiver accepts, by oversampling, single-sample mode (ONEBIT), word length (M = 0: 8 data + parity bits; M = 1: 9) and whether the divisor has a fractional part. For M = 0 it is ±3.75 % at 16× with 3-sample voting (±3.33 % with a fraction), ±4.375 % (±3.88 %) with ONEBIT, and ±2.50 % (±2.00 %) or ±3.75 % (±3.00 %) at 8×. These follow $(\tfrac12 - \text{sampling loss})/N$ with $N = 10$ or 11 bits, so they are tighter than the AVR window, which counts the stop bit only to its sample point.</p>`,
    },
    {
      title: 'The budget for both ends',
      html: `<p>This end runs at $B(1+e)(1\\pm\\delta_{clk})$, the other at $B(1\\pm\\delta_{far})$, where $\\delta_{far}$ is the other device’s total error (its own divisor error plus its clock tolerance). The page takes the worst combination in both directions:</p>
$$\\frac{1-\\delta_{far}}{(1+e)(1+\\delta_{clk})} \\ge R_{slow}, \\qquad \\frac{1+\\delta_{far}}{(1+e)(1-\\delta_{clk})} \\le R_{fast}$$
<p>and the mirrored pair for the data this end sends. The headroom is the smallest distance to the window; negative headroom means characters will be lost at the worst-case corner. The page also reports the largest clock tolerance this end may have. The data sheets recommend splitting the window evenly, roughly ±2 % per end for an 8-bit frame, which is why errors over half the window are flagged even when the total still fits.</p>`,
    },
    {
      title: 'Solving',
      html: `<ul><li><b>Divisor</b>: rounds $f_{clk}/(OS\\,B) - $ offset to the register step and reports the rate it really gives.</li>
<li><b>Clock</b>: for a divisor you choose, the clock that makes the rate exact, $f_{clk} = OS\\,D_{eff}\\,B$ (UBRR 7 at 115 200 Bd needs 14.7456 MHz).</li>
<li><b>Baud rate</b>: the rate an existing clock and register setting produce (the analysis mode). Its error is measured against the nominal rate, the rate the link is meant to run at, which appears as its own input in this mode.</li></ul>
<p>Changing the generator recomputes the divisor for the target rate, because a register value means something else in another generator.</p>`,
    },
    {
      title: 'Practical notes',
      html: `<ul><li>An RC oscillator at ±1–3 % uses most of the window by itself: pair it with a crystal at the other end, calibrate it, or use auto-baud on the sync character.</li>
<li>Crystal frequencies that are multiples of 1.8432 MHz (7.3728, 11.0592, 14.7456, 18.432 MHz) divide exactly into the standard rates.</li>
<li>The window above is about the clock only. Slow edges, transceiver propagation skew and input filters move the sample point too; at several MBd they dominate.</li>
<li>Both ends are assumed to sample the same way. A receiver with a different sample position shifts $S_F$ and $S_M$ by a sample or two, about ±0.6 % at 16× for an 8-bit frame.</li></ul>`,
    },
    {
      title: 'References',
      html: `<ul><li>Texas Instruments, <i>TL16C550D Asynchronous Communications Element</i>, data sheet SLWS163, “Programmable baud generator”.</li>
<li>STMicroelectronics, RM0402 (STM32F412) and RM0090 (STM32F405/407) reference manuals, USART chapter, “Fractional baud rate generation”, the error tables for 8 and 12 MHz, and “USART receiver tolerance to clock deviation” (Tables 150/151 in RM0402).</li>
<li>Microchip (Atmel), <i>ATmega8A data sheet</i>, USART “Internal clock generation” (UBRR equations), §24.8.3 “Asynchronous operational range” (R_slow, R_fast, Tables 24-2/24-3) and §24.12 “Examples of baud rate setting”.</li></ul>`,
    },
  ],
};
