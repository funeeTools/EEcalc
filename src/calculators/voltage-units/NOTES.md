# Voltage unit converter — design notes

<!-- Read this before changing the calculator. Update it whenever you make a design choice.
     Version: the calculator's `version` in def.ts (SemVer: MAJOR.MINOR.PATCH). -->

**Id:** `unit-conversion/voltage-units` · **Version:** 0.1.1 · **Files:** `def.ts` (spec), `theory.ts`, `index.ts`, shared `../resistance-units/kit.ts`, `tests/calc-voltage-units.test.ts` (+ `tests/conv-kit-suite.ts`)

## Purpose and scope
Converts a voltage (signed) between nV … MV and the CGS abvolt and statvolt, and gives the levels dBV, dBµV and
dBu with a level plot. Power levels (dBm) need an impedance and stay on the dB converter page (said in theory).

## Model and why
V in unit b = x·s_a/s_b (SI Brochure; SP 811 App. B.9: abvolt 1e−8 V exact, statvolt = c·10⁻⁸ V = 299.792 458 V).
Levels 20·log10(|V|/V₀), V₀ = 1 V, 1 µV, √0.6 V (dBu; same reference as db-converter). Graph: the three levels over
6 decades of |V|, dBu dashed purple because it runs only 2.2 dB above dBV.
Accuracy: conversions agree with exact rational arithmetic to ≤ 4e−16 relative (double rounding only).

## Deliberate choices — ask before changing
- Built on the shared converter kit `resistance-units/kit.ts` (builder U1, 2026-11-30): every unit is a ◎ row with
  `digits: 12` (the `angle-units` pattern: `given` names the typed row, all others are computed and written back).
  Each SI prefix is its own row, so the page reads like a conversion table; rows have a fixed suffix, not a unit
  dropdown, so the harness readability rule (which only checks dropdown fields) does not apply and a far-off
  prefix may show e-notation on purpose.
- Unit sizes are mantissa × 10^exponent and powers of ten are applied as one exact multiply or divide, so prefix
  conversions have no float noise (4.7 kΩ → exactly 4.7e9 µΩ). Cross-dimension (reciprocal) values are 1/(x·s_a·s_b).
- Two automatic headline cards show the value (and its reciprocal, if any) with the best SI prefix, 12 digits.
- ESU (“stat-”) sizes are computed from c = 299 792 458 m/s, not typed from SP 811's 7-digit roundings; tests
  check they agree with SP 811 to 7 digits. CGS↔SI correspondences are conventional; the 2019 SI change of μ₀
  moves them by < 10⁻⁹ (said in theory).
- Limits are a typo guard (stated in `limitNote`), not physics. Errors: not a number, unknown unit, out of range
  (also caught by the core first in the UI).
- The diagram is a log-scale ruler with SI-prefix ticks and an arrow at the value (red “off the scale” beyond
  the ruler), a part symbol with the value, and a readout; there is no circuit to draw for a unit.
- Defaults: 3.3 V logic supply. Examples set only `given` and the typed value; the other rows follow from it.
- No validity warnings: a linear unit conversion has no model limits.
- Negative voltages are accepted (polarity); levels use |V| with a note. 0 V gives −∞ levels (value null).
- dB levels are results, not input rows (decided by builder, 2026-11-30): keeps every row linear and leaves
  level entry to the dB converter.

## Sources
- BIPM SI Brochure, 9th ed. (2019), Tables 1, 4, 7, 8 — from memory of the tables (definitions are standard).
- NIST SP 811 (2008), Appendix B.9 (electricity and magnetism; time) — **verified** (WebFetch of nist.gov Appendix B.9 on 2026-11-30; exact factors marked bold there).

## Known limits and open items
- dBu reference √0.6 V taken from the db-converter page and the 1 mW/600 Ω definition; no standard fetched.
- Diagram labels are ~10 px at phone width (440-wide viewBox, as on angle-units).

## Review history
- Builder self-check (U1, 2026-11-30): Python reference (exact rationals, ESU from c) at 60 random typed values per
  row: worst relative error ≤ 3.4e−16 (dB levels ≤ 6e−14 dB absolute). Found and fixed: the statampere formula text
  said 1/(10c) with c in cm/s (value was right; text now 10/c).
- Mode-switch harness: no high/medium flags.
- Kit review (2026-11-30): range errors printed plain 10-digit limits, no unit on the typed value, doubled brackets (“Mils (thou) (7.9e13)”), a generic message for negative values, and a thin explanation; the summary lower-cased unit names (e.g. `kohm` 2e15, `mil` −1). Fixed in the shared kit with regression tests.

## Changelog
- 0.1.0 (2026-11-30) — first release: voltage unit converter on the shared kit.
- 0.1.1 (2026-11-30) — PATCH (shared kit fix): range errors give the value with its unit (“2 × 10⁹ V”), a specific message for negative values and a 3-item explanation; the summary keeps the input row’s label as written. Diagram: a neutral voltage marker (terminals, +/−, arrow) instead of a DC source, since the value may be rms (review 2026-11-30).
