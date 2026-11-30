# RTD Temperature — design notes

**Id:** `sensor/rtd-temperature` · **Version:** 0.1.1 · **Files:** `model.ts`, `def.ts`, `diagram.ts`, `theory.ts`, `index.ts`, `tests/calc-rtd-temperature.test.ts`

## Purpose and scope
Platinum RTD (Pt100 / Pt500 / Pt1000 / any R₀) on the IEC 60751 curve: T ↔ R ↔ measured voltage, tolerance class,
2/3/4-wire lead error, self-heating and an error budget. The roadmap entry `sensor/pt100-resistance` opens this page,
so the default is a Pt100 lookup at 100 °C and the R–T table covers the range. NTCs live in `ntc-thermistor`;
nickel / copper RTDs are left out (no verified coefficient source fetched).

## Model and why
- IEC 60751:2022 §4.2 Callendar–Van Dusen with A, B, C; optional calibrated A, B, C (certificate values).
- Inverse: exact quadratic above 0 °C (cancellation-free form 2x/(A + √(A² + 4Bx))); Newton safeguarded by
  bisection on [−200, 0] °C below. Round trip to 1e-9 °C.
- Lead residual R_x in series with the element: 2-wire 2R_L; 3-wire current excitation m·R_L (lead-compensating
  input: matched currents / two-step); 3-wire divider R_L (sense lead removes one lead only); 4-wire 0.
  Divider: V = V_S (R + R_x)/(R + 2R_L + R_ref), inverted in closed form.
- Self-heating ΔT = I²R/δ (TI SBAA275A eq. 14); IEC §5.3 25 % rule as a warning.
- Valid −200…850 °C (the standard's range); custom coefficients must give a rising R over that range.

## Deliberate choices — ask before changing
- Tolerance class select AA/A/B/C, plus "Device" (thermometer = Table 2, bare element = Table 1, W/F classes) and
  construction (film/wire) because the validity ranges differ (builder, 2026-11-30).
- T is the element temperature; self-heating is reported, not subtracted (builder).
- "Lead error if uncorrected" = T(R + R_x) − T, i.e. what an instrument that ignores the leads would read high.
  "Temperature from V_m" subtracts the known R_x (builder).
- Worst case = tolerance + |lead| + self-heating; RSS shown beside it.
- Defaults: Pt100 class B film, 3-wire, 1 mA, 0.5 Ω leads, 1 % mismatch, δ = 2 mW/K, T = 100 °C (classic 138.51 Ω).
- Graph 1 shows the tolerance band on a second axis in Ω (on the R axis it would be invisible: ±0.3 Ω on 100–175 Ω).
- No ADC field (the brief asked for output voltage and sensitivity only; ADC work is in other pages).

## Sources
- IEC 60751:2022 §4.2, §5.3, §5.5, Tables 1–2 — **verified** (iTeh preview PDF of the standard).
- Isotech "Industrial PRT tables, IEC 60751 Ed2 2008" — **verified**: all 1051 entries match the model within
  0.005 Ω (one PDF typo "8427" at −40 °C row end).
- TI SBAA275A (coefficients, Table 1-1 tolerance at 0 and 100 °C, self-heating eq. 14) — **verified** (PDF).
- TE Connectivity FAQ gives class F0.6 as ±(0.6 + 0.007|t|); IEC 60751:2022 Table 1/2 says 0.01 — the standard wins.

## Known limits and open items
- 3-wire models assume equal lead currents (current excitation) or a plain divider; real bridge circuits differ.
- Lead resistance is entered directly (no gauge/length helper, no copper temperature coefficient).
- No ITS-90 deviation functions (SPRT) — out of scope for industrial sensors.

## Review history
- (builder) diagram label overlaps fixed before release: two-line source labels → one line; V_m label moved above
  the sense-lead label in 4-wire; V_S label clipped at the left edge (source moved right).

- (review 2026-11-30) 3-wire current drawing showed one source with the meter across lead + R_T (a whole lead in
  the reading) while the model used matched currents: now two matched sources, meter between leads 1 and 2. The
  3-wire divider drawing sensed at the RTD bottom while the caption said "return lead remains": sense lead now at
  the top; only the leads left in the reading turn red.
- (review) 1000 V divider / 1 mΩ R_ref / δ 1 µW/K gave 4.9e10 K self-heating as a warning: self-heating beyond the
  1050 K range is now a §5b error.

## Changelog
- 0.1.0 (2026-11-30) — first release: IEC 60751 R↔T (both ranges, calibrated coefficients), tolerance classes with
  validity, 2/3/4-wire leads, current or divider excitation, self-heating, error budget, R–T table.
- 0.1.1 (2026-11-30) — review fixes: 3-wire drawings match the model; impossible self-heating is an error.
