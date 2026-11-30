# Capacitive Proximity — design notes

**Id:** `sensor/capacitive-proximity` · **Version:** 0.1.1 · **Files:** `model.ts`, `def.ts`, `theory.ts`, `index.ts`, `tests/calc-capacitive-proximity.test.ts`

## Purpose and scope
Electrode-to-grounded-target capacitance through a cover, a gap medium and a dielectric layer on the target; guard
ring vs no guard vs ideal plate; slope dC/dd; distance resolution with a CDC (noise) or an RC / LC oscillator and a
counter. Solve for the distance from a reading or the electrode size for a target capacitance. Not covered:
floating or small targets, self-capacitance touch sensing with no grounded target, mutual (projected) capacitance,
humidity drift.

## Model and why
- Series layers: d_eq = t_c/ε_c + d/ε_m + t_t/ε_t, C = ε₀A/d_eq (textbook).
- Guard ring: half-gap rule, electrode extended to mid-gap. A published closed form with stated accuracy (ASTM D150 /
  IEC 60250 guarded-electrode B factor) could not be fetched; the builder checked the half-gap rule with a 2-D
  finite-difference solve (deep slot): edge-extension error 1 % at g/d = 0.1, 3 % at 0.2, 4 % at 0.3. The page
  warns above g/d = 0.2 and gives the bare-area value as the lower bound.
- Unguarded disc over a grounded plane: images → 2 × two-disc capacitance at 2d; two-disc series of Reichert &
  Ristivojevic (2020) eq. (36) (κ < 2.6) and eq. (41) (κ ≥ 2.6). Checked against the builder's Nyström solution of
  Love's equation: value error < 0.03 % everywhere; slope error < 0.1 % except near the switch-over (κ ≈ 2–3,
  d ≈ R) where it reaches 1.1 %. Kirchhoff's two terms alone: −0.8 % at κ = 0.1, −17 % at κ = 1.
- With layers the unguarded fringing uses the air-equivalent distance (approximation, noted on the page); with a
  uniform medium it is exact (C = ε_m·C_vac).
- Readouts: CDC σ_d = σ_C/|dC/dd|; RC f = 1/(kRC); LC f = 1/(2π√LC); ±1 count in the gate time.

## Deliberate choices — ask before changing
- A rectangle without a guard is computed as an ideal plate with a warning (no closed-form fringing for a
  rectangle; no invented correction) (builder, 2026-11-30).
- A driven guard removes C_p from the reading (shield at the electrode potential); unguarded, C_p adds to it.
- Default: Ø20 mm guarded electrode, 0.5 mm guard gap, 10 mm guard ring, 5 mm from a grounded target in air,
  FDC1004-class CDC with 0.25 fF rms (33.2 aF/√Hz at 100 S/s from the FDC1004 data sheet, ~50 Hz noise bandwidth).
- k = 2 ln 2 default for the RC oscillator (CMOS 555 charging C through its output between V_CC/3 and 2V_CC/3).
- aF removed from the capacitance units (the core's unit fitter has no atto prefix; harness medium flag).
- Harness low flags kept: big jumps after a readout switch (different readout, different numbers), unreadable
  values in units the harness chose.

## Sources
- Reichert & Ristivojevic, Phys. Rev. Research 2, 013289 (2020), eqs. (2), (36), (41) — **verified** (arXiv PDF);
  transcription checked against an independent Love-equation solution (errors shrink order by order).
- FDC1004 data sheet (±15 pF, 100 pF offset, 33.2 aF/√Hz, 400 pF shield drive) — **verified**.
- Baxter, Capacitive Sensors (1997): guard ring, readout circuits — from memory (book not fetched).
- Relative permittivities: polycarbonate 3.0 (Covestro Makrolon, 1 MHz), borosilicate 4.6 (SCHOTT Borofloat 33),
  PTFE 2.1, water 80.1 at 20 °C (Malmberg & Maryott 1956) — **verified by reviewer WN**; FR-4 4.4 is a typical value
  (4.2–4.8, laminate-dependent), labelled so.
- LC tank 18 µH ∥ 33 pF: an example value (not sourced); no converter frequency-limit warning because the FDC2214
  limit could not be fetched (open item).

## Known limits and open items
- Guard-gap closed form (ASTM D150) not used: unverifiable here. Guard-width rule (≥ 2d) from the e^(−πx/d) decay of
  an edge disturbance — from memory, used only for a warning.
- No model for a target smaller than the electrode or for fringing of a rectangle.

## Review history
- Builder harness pass 2026-11-30: aF unit made a solved value unreadable → unit removed. Diagram labels moved
  (d dimension to the right, C_p label, guard label) after the overlap check.
- Review WN 2026-11-30: the LC readout had no tank capacitor (18 µH on C_s alone → 49 MHz, 2 nm) → added C_tank
  (default 33 pF, an example value; ~6.5 MHz); polycarbonate 2.9 → 3.0 (Makrolon); FR-4 labelled typical.
- Builder fuzz 2026-11-30: a far unguarded disc whose C has levelled off gave an infinite resolution (slope rounds
  to 0) → resolution shown as "—" with a warning.

## Changelog
- 0.1.0 (2026-11-30) — first release: layered parallel plate, guard ring, unguarded disc fringing, CDC/RC/LC readout.
- 0.1.1 (2026-11-30) — review fixes: LC tank capacitor, permittivity presets and their references, no ∞ resolution far from an unguarded disc.
