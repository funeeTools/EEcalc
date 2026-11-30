# Motor Efficiency — design notes

**Id:** `motor/motor-efficiency` · **Version:** 0.1.1 · **Files:** `model.ts`, `def.ts`, `theory.ts`, `diagram.ts`, `index.ts`, `tests/calc-motor-efficiency.test.ts`

## Purpose and scope
Efficiency of any motor from a direct measurement (electrical in, T·n out), a simple loss breakdown, the IEC 60034-30-1
class for the rated power, and the yearly energy cost against the class limits. Not covered: BLDC/PMSM loss models and
efficiency maps (`motor/bldc-efficiency`), the equivalent-circuit power flow of an induction motor
(`motor/induction-motor-slip`), heat and temperature rise (`motor/motor-heat-dissipation`).

## Model and why
- P_in = V·I (DC), V·I·cos φ (1-ph), √3·V_L·I_L·cos φ (3-ph); P_out = T·ω; η = P_out/P_in (IEC 60034-2-1 direct method).
- Stator copper loss 1.5·I²·R_LL (valid for Y and Δ; derived in the theory). Remainder = rotor copper + stray.
- Class: highest k with η ≥ limit_k for the row of the rated power. Limits stored as printed (one decimal, %).

## Deliberate choices — ask before changing
- 50 Hz non-table powers use the **next higher row** (stricter), because the standard's 50 Hz interpolation formula
  (IEC 60034-30-1 §5.4.5, Tables 11/12) could not be verified; a note says the class may be one step low (builder, 2026-11-30).
- 60 Hz uses the verified midpoint rule; the 60 Hz table covers **1.1–375 kW only** (the SASO 0.75 kW row is wrong: IE3 4-pole 83.5 % vs NEMA Premium 85.5 %; dropped rather than patched, since its IE1/IE2 cells are doubtful too) (rows below/above not verified):
  outside it no class is shown, with a warning.
- 500–1000 kW at 50 Hz is one row in the standard (stored as 500 and 1000 with equal values).
- 60 Hz rows 300 and 335 kW are the SASO "220/250 up to 335/375" ranges expanded (same values as the 250 kW row).
- Two ABB misprints corrected: 5.5 kW IE1 6-pole 93.1 → 83.1 and 18.5 kW IE3 2-pole 82.4 → 92.4 (both break the
  monotonic trend of their column; corrected values from memory of the IEC table — see Sources).
- DC supply: no class (the standard covers AC motors only); efficiency, losses and cost still shown.
- Section note on Loss breakdown ("Enter 0 to leave a loss out.") is an instruction spanning two values (§4).
- Cost is unit-less (any currency per kWh); no currency symbol on purpose.
- Warning when the output is more than ±10 % from P_N (classes are rated-load values), when the speed does not fit
  the pole count (wrong column), and when η > 98.5 %.
- Supply select in efficiency mode switches to solving the current at the same efficiency (harness high flag 2026-11-30:
  3-phase → 1-phase made P_out > P_in). Typed numbers that make P_out > P_in stay errors (harness medium "error-after-edit"
  flags for V ÷ 10, T × 10 etc. are legitimate: the user asked for an impossible measurement).
- No E-series snapping: none of the answers is a part value.

## Sources
- ABB technical note 9AKK107319 EN 05-2018, Table 1 — 50 Hz IE1–IE4, all rows: **verified** (fetched PDF, 2026-11-30).
- SASO IEC 60034-30-1:2017 draft (WTO TBT/SAU 17_5108), Tables 2–5 and clause 4.4.5 — 60 Hz 1.1–375 kW and the
  midpoint rule: **verified** (fetched); its 0.75 kW row contradicts 10 CFR 431.25 Table 5 and is not used. It is a modified national adoption; values match NEMA MG 1 Premium (IE3) levels.
- The two misprint corrections: **from memory** (unverified against the IEC original).
- IEC 60034-2-1 1.5·I²·R form: from memory; the derivation in the theory is independent of it.
- Chapman 4th ed. (power expressions): from memory.

## Known limits and open items
- 50 Hz interpolation formula and 60 Hz rows < 0.75 kW and > 375 kW missing (need the IEC 60034-30-1 text).
- IEC 60034-30-1 Ed. 2 (2025) adds IE5; whether IE1–IE4 values changed was not checked.
- No part-load efficiency model: the class comparison assumes each class limit at the measured output.

## Review history
- 2026-11-30 review: 60 Hz 0.75 kW row IE3 4-pole 83.5 % (SASO draft error; NEMA Premium/10 CFR 431.25 Table 5: 85.5 %): 750 W, η 84 % showed IE3 — row dropped, 60 Hz table now 1.1–375 kW.
- 2026-11-30 review: Solving the current with T = 0 showed a class at zero output — class suppressed without output.
- 2026-11-30 review: Diagram: "below IE1" drawn in the solved tone (now red), rotation arc had no arrowhead.

## Changelog
- 0.1.0 (2026-11-30) — first release: direct-method efficiency, loss breakdown, IE class (50/60 Hz), energy cost and savings.
- 0.1.1 (2026-11-30) — drops the unreliable 60 Hz 0.75 kW row, no class at zero output, diagram tone and arrowhead (review).
