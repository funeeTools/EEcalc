# Battery Internal Resistance — design notes

<!-- Read this before changing the calculator. Update it whenever you make a design choice.
     Version: the calculator's `version` in def.ts (SemVer: MAJOR.MINOR.PATCH). -->

**Id:** `power/battery-internal-resistance` · **Version:** 0.1.0 · **Files:** `model.ts`, `def.ts`, `diagram.ts`, `theory.ts`, `index.ts`, `tests/calc-battery-internal-resistance.test.ts`

## Purpose and scope
DC internal resistance of a cell (given, or measured from a two-level load step), the pack (n_s × n_p plus interconnect), voltage under load, internal loss, efficiency, maximum power transfer, short-circuit bound, current at the cut-off, and the largest pulse current or cell resistance for a minimum voltage. Runtime and charging live on `power/battery-life` and `power/battery-charge-time` (not imported: nothing to share but the battery glyph, which is imported from battery-life/diagram.ts).

## Model and why
- Thevenin model: V = V_oc − I·R; two-point R = (V₁ − V₂)/(I₂ − I₁) (IEC 61960-3 DC method: 0.2 C for 10 s, then 1 C for 1 s), extrapolated V_oc = V₁ + I₁R.
- Pack: V_oc,p = n_s·V_oc, R_p = n_s·R/n_p + R_x. P_max = V_oc²/4R at I_sc/2.
- Linear, so all solves are exact closed forms.

## Deliberate choices — ask before changing
- "Voltage under load" is the output in analysis and the minimum-voltage target for the current and resistance solves (one field, like battery-life's runtime).
- Step mode makes R an output (green); if R was the unknown it falls back to the analysis (in `apply` and in compute).
- Presets are per cell; the lead-acid preset divides the 6-cell block's 25 mΩ by 6. Presets of 1 kHz AC values raise a note that DC resistance is higher (25R: 13 mΩ AC vs 22 mΩ DC).
- Warnings: cell below cut-off (with the max current at the cut-off), past the maximum-power point. Note: interconnect > half of the cell resistance.
- Other calculators' features covered: R from OCV and loaded voltage (= step with I₁ = 0), P_loss, efficiency, I_sc, presets (lead-acid, 18650, AA alkaline). Their graph "R vs loaded voltage" replaced by V and P vs current with the maximum-power point and cut-off.

## Sources
- Energizer Technical Bulletin "Battery Internal Resistance" v1.1 (2005) — **verified** (PDF text): dual-pulse example 0.214 Ω, 1 A × 0.1 Ω example, 150–300 mΩ for fresh alkaline cylindrical cells of all sizes (not AA-specific; the AA preset uses the 0.214 Ω AA example).
- Samsung SDI, “Introduction of INR18650-25R” (March 2013): DC-IR (10 A − 1 A) 19.23 ± 2 mΩ typ., ≤ 30 mΩ; AC 12.93 mΩ typ. — values as quoted by the reviewer from that document; 3.6 V, 2.5 V cut-off.
- A123 ANR26650M1B: 6 mΩ at 1 kHz typ. — from distributor copies (secondary). 3.3 V / 2.0 V from memory.
- Yuasa NP7-12: 25 mΩ at 1 kHz (some sheets 23 or 30 mΩ) — from datasheet copies found by web search (secondary).
- IEC 61960-3 DC method (currents/durations) — from memory; clause number not checked.

## Known limits and open items
- No temperature or state-of-charge dependence (note only); no RC polarisation model for long pulses.
- NiMH and coin-cell presets left out: no source checked.

## Review history
- (harness, high) cell preset switch kept the previous pack's load (10 A on 2 × AA) and a solve target → presets set a typical load (capped at ¼ of I_sc), n_p = 1 and the analysis.
- (harness, high) switching to a measured step reused readings typed for another cell → the step starts on the present model (I₂ = per-cell load, I₁ = I₂/5).
- Kept: medium "unreadable" R_cell after the user picks kΩ/MΩ for a solved value (the core keeps a unit the user chose).
- (review 2026-11-28) cut-off checks disagreed: defaults at 47 A gave V_load 9.79 V < 10 V with no warning (cell check without R_x) while "Max current at cut-off" (44.9 A) included R_x → both use the cells (the protection measures cells, inside R_x): I_cut = n_p(V_oc − V_cut)/R_cell; graph adds the cells' line against the cut-off.
- (review) 25R preset 22 mΩ (secondary copy) → manufacturer 19.23 mΩ DC-IR.
- (review) preset OCVs are nominal voltages while the help said "nearly full" → help now says nominal (mid-discharge) and gives full-charge rest voltages; the UPS example uses a full block (2.13 V/cell, 12.8 V).
- (review) the 150–300 mΩ Energizer range is for all cylindrical sizes, not AA → wording fixed.

## Changelog
- 0.1.0 (2026-11-28) — first release: Thevenin cell/pack, two-point measurement, max pulse current and max resistance solves, datasheet presets.
