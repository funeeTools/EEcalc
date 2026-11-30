# Hall Effect Sensor — design notes

**Id:** `sensor/hall-effect-sensor` · **Version:** 0.1.1 · **Files:** `model.ts`, `def.ts`, `theory.ts`, `index.ts`, `tests/calc-hall-effect-sensor.test.ts`

## Purpose and scope
Magnet + Hall sensor design: field of a cylinder or block magnet on its axis, a linear Hall IC (ratiometric or
fixed-offset), a bare Hall plate with an amplifier, or a Hall switch; ADC code, noise and position resolution;
solve for the air gap from a target field or output. Not covered: off-axis fields, angle sensors (2-D/3-D Hall),
current sensors with a concentrator, programmable sensors (MLX9029x etc. — their sensitivity is user-set).

## Model and why
- Magnet: equivalent surface-charge model, B = (B_r/4π)(Ω_near − Ω_far) with the solid angle of a disc / rectangle
  on its axis (Furlani 2001, ch. 4). Exact for rigid uniform magnetisation (μ_rec = 1); NdFeB/SmCo within a few %.
  Alnico deliberately left out (magnetisation sags in short shapes, the model would overstate the field).
- B_r(T) = B_r,20·(1 + α(T − 20)); sensor S(T) = S·(1 + STC(T − 25)) (DRV5055 eq. 1).
- Linear output V_Q + S·B clipped to [V_L, V_H]; ratiometric parts scale S and V_Q by V_CC/V_nom.
- Plate: V_H = I·B/(nqt), Hall and geometry factors 1 (warned in a note).
- Gap solve: bisection on the monotone axial field (gapFor) to 1e-15 m; unique answer.

## Deliberate choices — ask before changing
- Field evaluated at gap + element depth; the gap is magnet face → package face (builder, 2026-11-30).
- Sign convention of the data sheets: south pole towards the marked face = positive B; a "pole facing" select.
- Three solve keys share fields (trace-resistance pattern): `vout` (B and V_out computed), `gapB` (gap from a
  field target), `gapV` (gap, or the field when "Field given directly", from an output target). Every computed
  box is marked solved so it is written back (fixed a stale-B bug found by the harness).
- The gap ◎ picks `gapB` when the output is clipped; un-solving a clipped V_out starts the target at 95 % of the
  way from V_Q to the limit (a clipped output cannot be inverted). Both were high harness flags.
- Switch with "Field given directly" has no unknown: the harness's no-visible-unknown flag there is expected.
- Round-trip "errors" from clipped states (low flags) are expected: the output at a limit has no unique field.
- Switch presets also fill the data-sheet max B_OP / min B_RP (DRV5023 SLIS151G §6.7); the guaranteed
  operate/release distances are the primary cards, typical ones are grouped (reviewer WN, 2026-11-30).
- Presets set data-sheet typical values; the element depth is only set where the package drawing gives it
  (A132x LH: 0.28 mm). TI parts keep the user's depth (TI gives the height from the package bottom).
- Melexis linear parts are not in the presets: the current ones (MLX90290) are programmable; MLX90242 is obsolete.
- Bandwidth from a preset is set to 1 kHz (a measurement bandwidth), not the sensor's 17–20 kHz.

## Sources
- Furlani, Permanent Magnet and Electromechanical Devices (2001): charge model — from memory; the closed forms were
  re-derived from the solid angles and checked by numerical integration of the face charge (Python, 151 cases).
- MMPA 0100-00 tables III-1, III-5, IV-1, IV-4 (ferrite C8 0.385 T / −0.2 %/°C; SmCo 18/30 0.87 T, 26/26 1.07 T;
  −0.040 / −0.035 %/°C) — **verified** (PDF, Duramag copy).
- Eclipse Magnetics NdFeB data sheet: N35/N42/N52 minimum B_r 1.17/1.28/1.43 T, α −0.12 %/°C — **verified**.
- TI DRV5055 SBAS640C (sensitivities, V_Q, V_L 0.2…V_CC−0.2, STC 0.12 %/°C, 130/215 nT/√Hz, worked example
  2685 mV), DRV5053 SLIS153D (±S, V_Q 1.02 V, 0.2–1.8 V, 0.49 mT p-p), DRV5023 SLIS151G (B_OP/B_RP) — **verified**.
- Allegro A1324/5/6 (5/3.125/2.5 mV/G, 2.5 V, 4.7/0.3 V saturation, 1.3 mG/√Hz, LH depth 0.28 mm) — **verified**.
- Popović, Hall Effect Devices (V_H = IB/nqt) — from memory (textbook formula).

## Known limits and open items
- On-axis only; no lateral offset, tilt or steel nearby. No tolerance (min/max) analysis.
- DRV5053 noise density derived from its 0.49 mT p-p in 20 kHz (÷6.6÷√20 kHz), not a data-sheet number.
- Typical values only: a worst-case (min B_r, max B_OP) mode would be a useful addition.

## Review history
- Builder harness pass 2026-11-30: stale B box in forward mode (B not written back) → fixed; gap ◎ and V_out
  un-solve from a clipped output gave a red error → fixed; switch + field given lost its graph → hysteresis graph.
- Review WN 2026-11-30: switch distances used typical B_OP/B_RP only (DRV5023AJ: 11.3 mm typical vs 8.99 mm
  guaranteed) → added B_OP,max / B_RP,min, guaranteed distances are the primary cards; gap for V_out = V_Q said
  "wrong sign" → now "needs an infinite gap"; tempco errors at 150 °C blamed the temperature → now give the
  zero-crossing temperature and blame the tempco; switch with field given lacked a result card → worst-case state
  card; gradient shown as "-0.00001163 mT/mm" → SI prefix and typographic minus.

## Changelog
- 0.1.0 (2026-11-30) — first release: magnet field on axis, linear IC / Hall plate / switch, gap solve, ADC and noise.
- 0.1.1 (2026-11-30) — review fixes: guaranteed switch distances (max B_OP / min B_RP), clearer zero-field and tempco errors, worst-case card for a switch with the field given, gradient formatting.
