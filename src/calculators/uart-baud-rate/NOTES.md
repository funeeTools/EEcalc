# UART Baud Rate — design notes

<!-- Read this before changing the calculator. Update it whenever you make a design choice.
     Version: the calculator's `version` in def.ts (SemVer: MAJOR.MINOR.PATCH). -->

**Id:** `protocol/uart-baud-rate` · **Version:** 0.1.1 · **Files:** `frame.ts` (shared), `wave.ts` (shared drawing), `model.ts`, `def.ts`, `theory.ts`, `index.ts`, `tests/calc-uart-baud-rate.test.ts`

## Purpose and scope
Divisor, actual rate and error of a UART baud-rate generator, plus the clock budget of the link: does the
receiver at each end still sample the stop bit inside it with both clock tolerances at their worst corner?
Not covered: auto-baud, LIN/Modbus framing (own pages, which import `frame.ts` and `wave.ts` from here),
signal-integrity effects (edge rate, transceiver skew).

## Model and why
- B = f_clk / (OS·D_eff), register rounded to the nearest step (round half up), as the vendors' examples do.
  Generators: 16550 (16×, integer DL), STM32 USART OVER8 = 0 / 1 (fraction in 1/16 or 1/8), AVR UBRR with U2X.
- Receiver window (AVR, 16550): the AVR data-sheet equations R_slow = (D+1)S/(S−1+DS+S_F), R_fast = (D+2)S/((D+1)S+S_M),
  generalised to the generator's S with S_F = S/2, S_M = S/2 + 1 (majority) or S_F = S_M = S/2 + 1 (single
  sample). They reproduce Tables 24-2/24-3 exactly.
- STM32: ST's tolerance table (RM0402 Tables 150/151) by OS, ONEBIT, M (D ≥ 9 → M = 1) and DIV_Fraction ≠ 0;
  symmetric window. Cell assignment checked against (½ − loss)/N and the 10/11 ratio of the M rows, because
  the ManualsLib text extraction lost the grid (values themselves verified from it).
- Analysis mode (◎ baud): the error is measured against a separate nominal rate (shown only in that mode;
  ◎ copies the target into it, and a generator switch that cannot reach the target does the same).
- Budget: this end at B(1+e)(1±δ_clk), other end B(1±δ_far); both directions checked against the window;
  headroom = smallest distance. "Largest clock tolerance here" is the closed-form inverse of that budget.

## Deliberate choices — ask before changing
- Shared model in `frame.ts` (character bits, R_slow/R_fast, hex parser, Bd units) and `wave.ts` (waveform,
  field box, span helpers); LIN and Modbus import them (builder, 2026-11-30, per lead's brief).
- Solve options: divisor (default), clock for an exact divisor, baud rate (analysis). The clock-tolerance
  maximum is a result, not a solve option, because it is not the inverse of an input (round trips would fail).
- Changing the generator sets solveFor = 'div' (a register value means something else in another generator, §5a).
- Typed divisors that the register cannot hold are an error with the nearest valid value, not silently rounded.
- Round trip div → fclk does not return the typed clock: the divisor is quantised on purpose (known harness
  false positive, like E-series rounding).
- Generic "8× integer" generator left out: no vendor source checked; AVR U2X covers the 8× integer case.
- NXP LPC fractional divider (DIVADDVAL/MULVAL) left out for now (not verified; open item).
- Defaults: STM32 at 16 MHz, 115 200 8N1, crystal ±0.01 %, an RC-clocked peer at ±1 % — mainstream, passes.

## Sources
- TI TL16C550D data sheet (SLWS163): divisor = XIN / (baud × 16), 1…2¹⁶−1 — **verified** (PDF text).
- ST RM0402 USART "Fractional baud rate generation" examples (25.62 → 0x19A / 0x195, 27.75, 50.99 → 0x330) and
  Table 139 error tables at 8/12 MHz — **verified** via ManualsLib page images of the manual.
- ATmega8A data sheet (Microchip online docs): §24.8.3 equations and Tables 24-2/24-3, §24.12 baud examples
  — **verified**. Table 24-2 prints "−4.54" for D = 8; the equation gives −4.64 (data-sheet typo).
- 12-bit UBRR (0…4095) and STM32 mantissa 12 bits: from memory (register widths), consistent with the tables.
- STM32 receiver: vendor tolerance table, so no sample positions are assumed (drawing shows a linear drift).
- Maxim/ADI tutorial 2141 could not be fetched (timeouts); not used.

## Known limits and open items
- One sampling model for both ends; a receiver sampling one tick earlier/later shifts the window ≈ 0.6 %.
- The 2-stop-bit case uses the 1-stop window (conservative): only the first stop bit is sampled.
- Drawing shows the receiver samples at the worst-case ratio, the deciding sample at S_M − ½ tick.

## Review history
- Review 1 (2026-11-30): analysis mode (◎ baud) overwrote the target, so the error was always 0 (AVR 16 MHz,
  UBRR 8 showed PASS; a generator switch replaced a 1.5 MBd target silently). Fixed with a nominal rate.
- Review 1: STM32 used the AVR window (±4.58 %); now RM0402 Tables 150/151 (±3.75 / 3.33 % at 16×, M = 0).
- Review 1: the drawn stop-bit offset used S_M − ½ while the verdict used S_M (AVR fail example drew +0.48 bit
  with no fail tone). Both now use `worstSample`; ±0.5 bit is exactly the verdict boundary.
- Review 1: "Target baud rate" label truncated at 1400 px → "Baud rate".
- Review 1 (not changed): OVER8 = 1 rounding to the nearest 1/8 follows RM0402's worked example (4.96 → 5);
  newer families (RM0360/RM0351) truncate odd sixteenths. Stated in the theory.

## Changelog
- 0.1.1 (2026-11-30) — review fixes: nominal-rate reference in analysis mode, STM32 tolerance tables, drawing offset = verdict quantity, shorter label.
- 0.1.0 (2026-11-30) — first release: divisor/error for 16550, STM32 and AVR generators, receiver window and two-end clock budget, standard-rate table, error graphs, frame diagram with drifting sample points.
