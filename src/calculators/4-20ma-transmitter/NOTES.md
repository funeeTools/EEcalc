# 4–20 mA Transmitter Loop — design notes

**Id:** `sensor/4-20ma-transmitter` · **Version:** 0.1.1 · **Files:** `model.ts`, `def.ts`, `diagram.ts`, `theory.ts`, `index.ts`, `tests/calc-4-20ma-transmitter.test.ts`

## Purpose and scope
Design and check of a 2-wire current loop: process value ↔ current (configurable range, reverse acting allowed),
loop voltage budget against the transmitter's minimum voltage, minimum supply and longest cable (solved), NAMUR
NE 43 classification, sense-resistor voltage → ADC code, and the power a 2-wire transmitter has at its lowest current.
Not covered: HART modem design, transmitter (DAC/BJT) internals, intrinsic-safety entity calculations.

## Model and why
- Linear scaling between (PV_lo, I_lo) and (PV_hi, I_hi).
- KVL: V_tx = V_S − I·R_loop − V_o, R_loop = 2ℓr_w + R_s + R_bar + R_o; checked at the design max current I_max.
  V_S,min, R_loop,max, ℓ_max in closed form (no numeric solver needed).
- Copper per metre from the AWG definition (ASTM B258) and IEC 60028 resistivity 1/58 Ω·mm²/m — computed, not a
  typed table.
- NE 43: ≤ 3.6 mA / ≥ 21 mA failure; 3.8–20.5 mA measurement; 3.6–3.8 and 20.5–21 undefined.

## Deliberate choices — ask before changing
- Solve options: current from PV (analysis), PV from current, minimum supply, longest cable. PV and I swap as the
  given value; supply and length solves keep PV as the given value (builder, 2026-11-30).
- I_max default 22 mA (an upscale alarm) rather than 20 mA: a loop checked only at 20 mA hides alarms.
- Default sense resistor 100 Ω with a 2.5 V reference, so 22 mA (2.2 V) fits; 250 Ω examples show the clipping
  warning on purpose (barrier example).
- A process value whose current falls outside 0–50 mA is an error (failReport); currents inside that range but
  outside 3.8–20.5 mA are shown with an NE 43 note/warning (a real transmitter would saturate).
- Not enough voltage at I_max is a FAIL status with a warning, not an error: the page still shows the loop.
- Fixed drops (V_o) cover indicators and diodes; power for the electronics uses V_reg·I_q (linear regulator) and
  V_tx,min·I_q as the guaranteed figure (reviewer, 2026-11-30); the actual-supply figure is secondary.

## Sources
- NAMUR NE 43 levels — **verified** in TI DAC161S997 data sheet (SNAS621A §“NAMUR NE43 recommendation”, Fig. 26)
  and TI AFE882H1 data sheet (< 3.6 / > 21 mA). NE 43 itself not seen.
- TI DAC161S997 Fig. 28 minimum loop supply table — **verified**, reproduced in a test (eq. 22, 0.0755 Ω/m, 24 mA).
- AWG formula / IEC 60028 resistivity: from memory of the standards' definitions; AWG 24 result (0.0257 Ω/ft)
  matches TI's quoted 0.026 Ω/ft.
- “V_tx,min often 7–12 V”, barrier “300–350 Ω”, indicator “1–3 V”: typical values from memory, used only in help text.

## Known limits and open items
- Copper at 20 °C only (a note gives the 0.4 %/K drift).
- HART minimum load treated as a note (230–250 Ω), not a check.

## Review history
- (harness) 0 Ω sense resistor gave “Infinity” per LSB — now “—”.
- (harness) ◎ cable length from the failing 12 V example gave a red error — briefly 0 m + FAIL (reverted, see below).
- Kept: round-trip flags for the supply and length solves (they find the minimum / longest, not the state value).

- (review 2026-11-30) typed loop current of 60 mA was worded as a process-value error — now about the current.
- (review) 2-wire power headline used the actual supply; now the guaranteed V_tx,min × I_q (37.8 mW at defaults).
- (review) no warning for a design max between 20 and 21 mA (below the NE 43 alarm) — added.
- (review) 0–20 mA signals were classified by NE 43 (0 mA = failure) — NE 43 now only for live-zero ranges.
- (review) PV mode at 24 mA, 16.9 V, 250 Ω said LOOP OK with 10.14 V < 10.5 V — status checks the current too.
- (review) V_S = 5 V advised "cut the loop resistance to 0 Ω" — now says the supply must exceed the minimum.
- (review) longest cable with no possible length: back to a §5b error naming the supply (supersedes the 0 m
  harness fix: a ◎ click may report its own error, §5a). Diagram: R_o label clear of the ADC tap; the part at fault
  (supply, fixed loads or cable) turns red.

## Changelog
- 0.1.0 (2026-11-30) — first release: scaling, loop budget with min supply / max cable solves, NE 43 levels,
  ADC readout, 2-wire transmitter power budget.
- 0.1.1 (2026-11-30) — review fixes: current-mode error text, guaranteed power, alarm-current warning, 0–20 mA, status at the evaluated current, supply advice, no-length error, fault colouring.
