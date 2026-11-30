# Energy Units — design notes

<!-- Read this before changing the calculator. Update it whenever you make a design choice.
     Version: the calculator's `version` in def.ts (SemVer: MAJOR.MINOR.PATCH). -->

**Id:** `unit-conversion/energy-units` · **Version:** 0.1.1 · **Files:** `def.ts`, `theory.ts`, `index.ts`, `tests/calc-energy-units.test.ts` (no `model.ts`: the shared converter kit `resistance-units/kit.ts` is the model; `def.ts` wraps it to add the battery rows)

## Purpose and scope
Converts an energy between SI joules (µJ … MJ), watt hours, calories (thermochemical and IT, labelled),
kcal_IT (the food Calorie), Btu_IT, ft·lbf, eV and erg. A battery section converts a capacity in mAh to
energy at a stated voltage, both ways. Run time with load profiles and Peukert is the battery-life page.

## Model and why
Exact ratios to the joule. Battery: E = Q·V with 1 mAh = 3.6 C. The kit has fixed unit sizes, so the
voltage-dependent mAh row is added by a wrapper in def.ts: the capacity row is a ◎ row with its own
input state `given: 'mAh'`; the wrapper computes J from it and calls the kit, then re-marks J as solved. The
diagram (index.ts) draws a capacity input as the energy it gives.

## Deliberate choices — ask before changing
- eV uses the exact 2019 SI value 1.602 176 634 × 10⁻¹⁹ J, not SP 811's (2008) rounded 1.602 176 E−19.
- Btu_IT = 1055.055 852 62 J exactly (SP 811 footnote 9); mean and temperature-specific calories/Btus left out
  (they differ in the 4th digit and confuse more than help); theory says so.
- The battery voltage is a plain input (default 3.6 V), not solvable; help says to use the average voltage.
- Default: 10.8 Wh = a 3000 mAh, 3.6 V 18650 cell — shows the helper on first load.
- Graph: run time t = E/P vs power, marked at 1 W; hidden at E = 0.
- Unit row names: “Calories (thermo.)” abbreviated to stay under the label width.

## Sources
- NIST SP 811 (2008) Appendix B.9 and footnote 9 (cal_IT 4.1868, cal_th 4.184, kcal_IT 4.1868 E+03, Btu_IT
  1.055 056 E+03 with exact 1.055 055 852 62 kJ, kW·h 3.6 E+06, erg 1.0 E−07, ft·lbf 1.355 818): **verified**
  against the PDF text. The Python check rebuilt Btu_IT from cal_IT × lb × 5/9 and hit the footnote value exactly.
- SI Brochure 9th ed. Table 8 (eV, hour): from memory (standard content).

## Known limits and open items
- With a capacity input the diagram readout shows J in bold (as if typed): the kit draws the capacity as its energy in J.
- No therm, quad, ton of TNT, or kWh at other voltages; add if asked.
- The mAh helper ignores the voltage curve and conversion losses (stated in theory and notes).

## Self-check (2026-11-30)
- Independent Python vs def.compute: 750 cases incl. the mAh result at random voltages, worst 4.4e-16.
- Tests: SP 811 factors, Python values (20 000 mAh at 3.7 V = 74 Wh …), round trip through every row and
  through the capacity row, error texts (range, voltage, capacity), examples, 360-state fuzz incl. mAh input.
- Mode-switch harness: 3899 actions; kept medium flag “error-after-edit” at Capacity max (10²⁰ mAh × 3.7 V > 10¹⁸ J): the specific overflow error is intended (a static max cannot depend on the voltage). Low graphs-vanished at 0 (deliberate).
- Browser: all examples drawn, label-overlap check clean on every example, no console errors; phone width and dark mode checked on the energy page (kit layout shared by all).

## Review history
- Wh at its max (10¹⁸ J) gave a capacity above the old 10¹² mAh row limit (harness medium flag): capacity range raised to 10²⁰ mAh and a specific energy-overflow error added for capacity input.
- Diagram returned nothing for a capacity input (kit did not know the mAh row): fixed in index.ts before release.
- Kit review (2026-11-30): range errors printed plain 10-digit limits, no unit on the typed value, doubled brackets (“Mils (thou) (7.9e13)”), a generic message for negative values, and a thin explanation; the summary lower-cased unit names (e.g. `kohm` 2e15, `mil` −1). Fixed in the shared kit with regression tests.

## Changelog
- 0.1.0 (2026-11-30) — first release: energy in 15 units, mAh ↔ Wh at a voltage, run-time graph.
- 0.1.1 (2026-11-30) — PATCH (shared kit fix): range errors give the value with its unit (“2 × 10⁹ V”), a specific message for negative values and a 3-item explanation; the summary keeps the input row’s label as written. The battery capacity row's own errors follow the same style (negative → “Capacity cannot be negative”, too large → value with its unit) (lead, review 2026-11-30).
