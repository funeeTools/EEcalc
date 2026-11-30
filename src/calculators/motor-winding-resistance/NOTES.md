# Motor Winding Resistance — design notes

**Id:** `motor/motor-winding-resistance` · **Version:** 0.1.1 · **Files:** `model.ts`, `def.ts`, `theory.ts`, `diagram.ts`, `index.ts`, `tests/calc-motor-winding-resistance.test.ts`

## Purpose and scope
Winding resistance of a three-phase motor: cold value from a terminal measurement or from the wire, line-to-line ↔
per-phase for Y and Δ, winding temperature from a hot reading (resistance method), and the copper loss. Not covered:
wire ampacity and voltage drop (`general/wire-gauge`), heat and limits (`motor/motor-heat-dissipation`), BLDC
phase resistance from the winding layout (`motor/bldc-winding`).

## Model and why
- R_ph,20 = ρ₂₀·L/(a·A); ρ and AWG diameter imported from `wire-gauge/model.ts` (one source of truth).
- Temperature law (θ + k) ratio, k from the material (235 Cu, 225 Al), editable for IEEE 112 (234.5).
  The same law corrects the wire value from 20 °C to θ₁ (instead of the wire page's linear α = 0.00393 form;
  the two differ by < 0.1 % over 0–150 °C).
- R_LL = 2R_ph (Y), ⅔R_ph (Δ); P_Cu = 1.5·I_L²·R_LL for both.

## Deliberate choices — ask before changing
- k is a number field (set by the material select) so IEEE users can enter 234.5; limited to 200–300 (limitNote).
- No error paths beyond non-numbers: every in-range input has a real answer. A hot reading below the cold one is a
  warning (colder winding), not an error; θ₂ > 180 °C is a warning.
- Switching the cold-resistance source solves for the hot resistance at the current θ₂ (a stale hot reading gave
  −235 °C / 1697 °C after the switch: harness high flags 2026-11-30); wire → measured carries the cold R_LL across.
  Typed cold/hot values that put θ₂ outside −200…1000 °C stay errors (legitimate medium flags).
- Solve options: θ₂ (analysis) and R_LL,2. No "length for a target resistance" solve (not a common design task).
- Default: 7.5 kW star motor, 1.20 Ω → 1.52 Ω, 20 °C cold, 40 °C coolant (88.0 °C, 48 K rise: a class-B rise).
- Drawing: orthogonal Y or Δ with the ohmmeter across U–V; resistors green when R₂ is solved.

## Sources
- IEC 60034-1:2010 clause 8.6.2.2, k = 235 (Cu) / 225 (Al): **verified** (law.resource.org copy, 2026-11-30).
- IEEE 112 k = 234.5: from memory (not fetched).
- IEC 60028 copper 1/58 Ω·mm²/m and ASTM B258 AWG formula: via the wire-gauge page (its NOTES list their status).
- NEC Chapter 9 Table 8 (18 AWG solid uncoated copper, 25.5 Ω/km at 75 °C) used as the published check: **from memory**.
- IEC 60034-1 switch-off delay (30 s up to 50 kW) in the theory: from memory.

## Known limits and open items
- Balanced winding assumed; no unbalance check from three readings (a possible addition: enter U–V, V–W, W–U).
- Skin effect ignored (DC resistance only).

## Review history
- 2026-11-30 review: R₂ ≪ R₁ (0.05 Ω vs 1.2 Ω) gave θ₂ ≈ −224 °C with only a warning — now an error below −200 °C.

## Changelog
- 0.1.0 (2026-11-30) — first release: wire/measured cold resistance, Y/Δ conversion, resistance-method temperature, copper loss.
- 0.1.1 (2026-11-30) — hot reading far below the cold one is an error (review).
