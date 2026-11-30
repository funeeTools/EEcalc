# RS-485 Termination — design notes

<!-- Read this before changing the calculator. Update it whenever you make a design choice.
     Version: the calculator's `version` in def.ts (SemVer: MAJOR.MINOR.PATCH). -->

**Id:** `protocol/rs485-termination` · **Version:** 0.1.1 · **Files:** `model.ts`, `def.ts`, `theory.ts`, `index.ts`, `tests/calc-rs485-termination.test.ts`

## Purpose and scope
Sizes the fail-safe bias resistors of an RS-485 bus and checks the rest of the physical layer around them: parallel or
AC termination, unit loads and node count, driver load, termination power, cable length vs data rate, stub length and
node spacing. Not covered: UART/Modbus framing (`protocol/modbus-frame-timing`, `protocol/uart-baud-rate`), cable
attenuation curves, isolation and grounding.

## Model and why
- Idle bus: V_AB = V_bus·R_eq/(2R_B + R_eq) with R_eq = (R_T/2 for parallel, ∞ for AC) ∥ 24 kΩ/UL_total, solved in
  closed form for R_B. TI SLLA272 eq. 2 (R_B = V_bus/(V_AB(1/375 + 4/Z₀))) assumes 32 UL and drops R_eq from the
  denominator; it is shown beside the exact value (528 Ω vs 500 Ω for TI's own example).
- Unit load: 12 kΩ per line (two in series across A–B). Linear approximation; real receivers bias their inputs.
- Driver load R_L = R_T/2 ∥ unit loads ∥ 2R_B, checked against the 54 Ω test load (1.5 V guaranteed). With AC
  termination this is the edge load (C_T is a short during the edge); the DC load is shown in the driver-current note.
- N_max = (32 − 20)/UL (SLLA272 eq. 3): the bias network is booked as 20 UL as TI does, whatever R_B is.
- Stub L ≤ t_r·v·c/10 (eq. 1); node spacing d > C_L/(5.25·C′) (eq. 4); length × rate < 10⁷ m·bit/s and 1200 m (§9).
- AC termination: C_T = 2·t_d/Z₀ (AN-903 eq. 1), rounded down to E12; max rate 0.1/(R_T·C_T). Power ≈ 2·C_T·V_OD²·f_bit
  (½C(2V_OD)² per edge, one edge per bit worst case) — derived here, not from the app note.

## Deliberate choices — ask before changing
- Bias network modelled at one point of the bus; termination identical at both ends (builder, 2026-11-30).
- The 10⁷ rule is a note, not a warning: SLLA272D itself calls it far more conservative than real cable; only > 1200 m
  warns (builder). Older SLLA272 revisions say 10⁸; the current revision D says 10⁷ — we follow D.
- Default: 32 × 1/8-UL nodes, 300 m Belden 3109A, 115.2 kbit/s, 4.75 V bias, 250 mV target → R_B = 535 Ω.
- E24 table rounds the bias resistor down (lower R_B = more idle voltage); C_T rounded down to E12 (AN-903 says C_T ≤).
- The diagram draws two transceivers and "⋯ N more" rather than all N.
- Only two solve options (V_AB analysis, R_B design); length, C_T and stub are direct results, not solvable fields.

## Sources
- TI SLLA272D "The RS-485 Design Guide" (2021) — **verified** (PDF text): eqs. 1–4, §4 levels, §9 graph and rule,
  Belden 3109A data (120 Ω, 11 pF/ft, 78 %), table 6-1 stub examples.
- TI SNLA034B (AN-903) — **verified**: AC termination C_T ≤ round trip/Z₀, R_T·C_T ≤ 10 % UI, 100 ft/1.7 ns/ft example.
- TI SLLA070D — **verified**: unit-load current definition (1 mA at +12 V, −0.8 mA at −7 V).
- TIA/EIA-485-A itself — not read (paywalled); its numbers are taken through the TI documents above.
- Belden 9841 and Cat 5e presets were from memory and were removed in 0.1.1; only the SLLA272-verified Belden 3109A remains.

## Known limits and open items
- Unit loads treated as resistors to a common node; the receivers' internal bias shifts V_AB by a few percent.
- No cable DC resistance in the idle divider (matters only for km-long buses with bias at one end).
- The 20 UL booked for the bias network is TI's round figure; large R_B (AC termination) loads the bus far less.

## Review history
- 0.1.0 AC termination: "Load on the driver" showed the open DC load (ac-term example 2.27 kΩ) although each edge sees R_T/2. Fixed 0.1.1.
- 0.1.0 cable presets Belden 9841 / Cat 5e were unverified (a vendor sheet gives Cat 5e NVP 0.64). Removed 0.1.1.

## Changelog
- 0.1.0 (2026-11-30) — first release: fail-safe bias solve, termination/AC termination, unit loads, stub, spacing, length vs rate.
- 0.1.1 (2026-11-30) — review fixes: driver load on edges for AC termination, unverified cable presets removed, note that a smaller C_T terminates less well.
