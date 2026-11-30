# Pressure Bridge Output — design notes

<!-- Read this before changing the calculator. Update it whenever you make a design choice.
     Version: the calculator's `version` in def.ts (SemVer: MAJOR.MINOR.PATCH). -->

**Id:** `sensor/pressure-bridge-output` · **Version:** 0.1.1 · **Files:** `model.ts`, `def.ts`, `theory.ts`, `index.ts`, `tests/calc-pressure-bridge-output.test.ts`
(uses `../wheatstone-bridge/model.ts` readout and `diagram.ts`)

## Purpose and scope
Piezoresistive (uncompensated) pressure sensor from its data sheet: output vs pressure and temperature with
voltage or current excitation, temperature-corrected pressure from a reading, thermal error after a T_ref
calibration, error band over a temperature range (worst case and RSS), span tempco of the chosen drive, optional
gain + unipolar ADC with offset nulling (code, Pa/LSB, largest gain without clipping).

## Model and why
- V_o = V_b(T)[O + TCO·ΔT + S(1 + TCS·ΔT)P/P_FS], V_b = E or I·R_b(1 + TCR·ΔT). Linear end-point tempcos as data
  sheets define them (MPX10 notes 3–5). Pressure solve is the exact algebraic inverse.
- Error band = max |thermal error| over P ∈ {0, P_FS}, T on a 61-point grid, both TCO signs (data sheets give ±),
  + linearity + hysteresis (worst case); RSS shown alongside.
- Values entered "in mV at a supply" (V_S) or "per volt"; the select converts between the two forms on switch.

## Deliberate choices — ask before changing
- Presets: MPX10 (span 35 mV, offset 20 mV, TCO ±15 µV/°C typ at 3 V; TCS, TCR, Z_in only min/max in the data sheet →
  midpoints −0.19 %/°C, 0.24 %/°C, 475 Ω; linearity 1 %FS max; hysteresis 0.1 + 0.5 %FS) and SPX50 (60 mV, 20 mV,
  −2350 / +1350 ppm/°C, 500 Ω, 0.1 %FS combined NL + hysteresis). Midpoints are marked in the preset help.
- Editing any preset value switches the preset to Custom (`sync`).
- Default temperature 25 °C (clean first page); the 60 °C case is an example.
- Tempco fields limited to ±1 %/°C and temperatures to −200…500 °C (limitNote): beyond that the linear model is meaningless.
- The "constant current would cut the span tempco" hint is a note, not a warning.
- Harness: an absurd typed pressure (2 GPa) shown in psi is flagged unreadable (psi has no prefixed unit) — accepted.
- Harness: medium flags are typed values that push the output beyond ±1 kV, reverse the range or zero the span — legitimate.

## Sources
- NXP MPX10 data sheet Rev. 15 (2021), Table 7 and notes — **verified** (PDF fetched).
- SenSym SPX50D data sheet — **verified** (PDF fetched from artisantg.com, URL in the review history).
- NXP AN840 (temperature compensation) — could not be downloaded; cited as background only.
- Pallás-Areny & Webster §2.2 — from memory.

## Known limits and open items
- Linear tempcos only (no second-order terms), no self-heating, no part-to-part spread or uncalibrated band.
- No compensation-resistor network design (AN840 methods) — a natural next feature.

## Review history
- Review 1 (2026-11-30): thermal-error warning always suggested constant current, even on current drive where it made it worse (MPX10 60 °C: −1.83 %FS V vs +7.02 %FS I).
- Review 1: switching Values given to mV/V and back left the preset on Custom.
- Review 1: reviewer could not reach the SPX50 data sheet and found SX-series values (−2150/+750 ppm/°C). Re-checked: the preset values are from the SenSym SPX50D data sheet fetched from https://www.artisantg.com/info/SenSym_SPX50D_Datasheet_20226219418.pdf (spec table: TCS −2550/−2350/−2050 ppm/°C, TCR 1150/1350/1550 ppm/°C, R_in 400/500/600 Ω, span 40/60/95 mV, TCO ±15 µV/°C, NL+hyst ±0.10 %FS typ); the SX series is a different product. Preset kept.
- Harness after review: “Values given” switch could push a converted tempco out of its field range (tcoAt 0.57 V/°C → 0.19 V/V/°C); the switch now keeps the old form then.

## Changelog
- 0.1.1 (2026-11-30) — review fixes: thermal advice depends on the dominant drift and the present drive; preset restored when values match again; form switch never leaves a field's range.
- 0.1.0 (2026-11-30) — first release: output vs P and T, voltage/current drive, error band, optional ADC.
