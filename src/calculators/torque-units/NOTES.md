# Torque Units — design notes

<!-- Read this before changing the calculator. Update it whenever you make a design choice.
     Version: the calculator's `version` in def.ts (SemVer: MAJOR.MINOR.PATCH). -->

**Id:** `unit-conversion/torque-units` · **Version:** 0.1.1 · **Files:** `def.ts`, `theory.ts`, `index.ts`, `tests/calc-torque-units.test.ts` (no `model.ts`: the shared converter kit `resistance-units/kit.ts` is the model)

## Purpose and scope
Converts a torque between SI (µN·m … kN·m, N·cm), US customary (ozf·in, lbf·in, lbf·ft) and gravitational
metric / CGS units (gf·cm, kgf·cm, kgf·m, dyn·cm). The roadmap entry `motor/torque-unit-converter` opens this
page, so the units motor designers meet on data sheets (oz·in on US steppers, kg·cm on hobby servos, mN·m and
N·cm on European catalogues) are all here, with oz·in and kg·cm as headline cards. Motor torque–speed
behaviour belongs to the motor pages.

## Model and why
Every unit is force × length with defined factors: kgf = 9.806 65 N, lbf = 0.453 592 37 kg × g_n, ozf = lbf/16,
gf = kgf/1000, dyn = 10⁻⁵ N; in = 0.0254 m, ft = 0.3048 m. All ratios exact (to binary64). Extras:
P = T·ω at 1000 rpm and F = T/r at 1 cm as results, and two log-log graphs (power vs speed 1–100 000 rpm,
force vs radius 1 mm–1 m). Built on U1's converter kit (each unit a ◎ row with 12 digits).

## Deliberate choices — ask before changing
- Symbols are written ozf·in, lbf·in, kgf·cm (force units), while labels/help mention the data-sheet spellings
  oz·in, kg·cm (builder U2, 2026-11-30).
- Torque taken as a magnitude (0 … 10⁹ N·m): the direction of rotation is not a unit question.
- The 1000 rpm and 1 cm reference points are arbitrary but round; they only mark the graphs and give two
  quick numbers. The graphs say they assume the torque is available at that speed.
- Defaults: a 9.4 kg·cm hobby servo (a common data-sheet figure). Examples: NEMA 17 40 N·cm, 125 oz·in stepper,
  2.5 mN·m coreless motor, 100 lbf·ft wheel nut — round illustrative values, not specific parts.
- Graphs hidden at T = 0 (log axes), with a note.
- Feature list of other calculators: 7 units, reference table, conversion grid, quick-select values. Covered
  the units (and more); the reference table/grid is replaced by the readout diagram and the graphs.

## Sources
- NIST SP 811 (2008) Appendix B.8/B.9 “Moment of force or torque”, footnotes 22–23: **verified** against the
  PDF text (dyn·cm 1.0 E−07, kgf·m 9.806 65, ozf·in 7.061 552 E−03, lbf·in 1.129 848 E−01, lbf·ft 1.355 818;
  lb = 0.453 592 37 kg and lbf = 4.448 221 615 260 5 N exact).
- BIPM SI Brochure 9th ed.: N·m for torque, prefixes — from memory (standard content).

## Known limits and open items
- No ozf·ft, kN·cm, kip·ft; add if asked.
- The kit lower-cases unit names in the summary ("input in kilogram-force cm"): fine here.

## Self-check (2026-11-30)
- Independent Python (Fractions from the SP 811 definitions) vs def.compute: 600 cases (50 per input row),
  worst relative error 4.4e-16.
- Tests: SP 811 table factors, Python reference values, round trip through every row, extras, error texts,
  examples, 360-state fuzz.
- Mode-switch harness: 2889 actions; only low “graphs-vanished” at 0 N·m (deliberate: log graphs hidden at 0, with a note).
- Browser: all examples drawn, label-overlap check clean on every example, no console errors; phone width and dark mode checked on the energy page (kit layout shared by all).

## Review history
- (none yet)
- Kit review (2026-11-30): range errors printed plain 10-digit limits, no unit on the typed value, doubled brackets (“Mils (thou) (7.9e13)”), a generic message for negative values, and a thin explanation; the summary lower-cased unit names (e.g. `kohm` 2e15, `mil` −1). Fixed in the shared kit with regression tests.

## Changelog
- 0.1.0 (2026-11-30) — first release: torque in 12 units (SI, ozf·in, lbf·in/ft, gf/kgf·cm, kgf·m, dyn·cm), power and force graphs.
- 0.1.1 (2026-11-30) — PATCH (shared kit fix): range errors give the value with its unit (“2 × 10⁹ V”), a specific message for negative values and a 3-item explanation; the summary keeps the input row’s label as written.
