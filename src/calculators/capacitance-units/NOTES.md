# Capacitance unit converter — design notes

<!-- Read this before changing the calculator. Update it whenever you make a design choice.
     Version: the calculator's `version` in def.ts (SemVer: MAJOR.MINOR.PATCH). -->

**Id:** `unit-conversion/capacitance-units` · **Version:** 0.1.1 · **Files:** `def.ts` (spec), `theory.ts`, `index.ts`, shared `../resistance-units/kit.ts`, `tests/calc-capacitance-units.test.ts` (+ `tests/conv-kit-suite.ts`)

## Purpose and scope
Converts a capacitance between fF … F and the CGS abfarad/statfarad, names the legacy markings (mfd = µF,
mmfd/µµF = pF) in the row labels, and gives the reactance |X_C| at 1 kHz and 1 MHz, the 50 Ω frequency and a
reactance plot. Capacitor marking codes (104, 4n7) are on the capacitor-code page.

## Model and why
C in unit b = x·s_a/s_b (SI Brochure Table 7; SP 811 App. B.9: abfarad 1e9 F exact, statfarad = 1/(c²·10⁻⁹) F).
|X_C| = 1/(2πfC). Graph: |X_C| over 6 decades of frequency centred on the 50 Ω frequency, point at 50 Ω.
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
- Defaults: 100 nF, the usual decoupling capacitor. Examples set only `given` and the typed value; the other rows follow from it.
- No validity warnings: a linear unit conversion has no model limits.
- 0 F is valid (open circuit): no reactance results and no graph (harness low flag “graphs-vanished” after a
  row's min = 0 is expected and kept).
- No elastance (daraf) row: not in SP 811 and not met in practice.

## Sources
- BIPM SI Brochure, 9th ed. (2019), Tables 1, 4, 7, 8 — from memory of the tables (definitions are standard).
- NIST SP 811 (2008), Appendix B.9 (electricity and magnetism; time) — **verified** (WebFetch of nist.gov Appendix B.9 on 2026-11-30; exact factors marked bold there).

## Known limits and open items
- “mfd/mmfd/µµF” and “1 cm = 1 statF (Gaussian)” are from memory (well-known, not in SP 811); unverified.
- Diagram labels are ~10 px at phone width (440-wide viewBox, as on angle-units).

## Review history
- Builder self-check (U1, 2026-11-30): Python reference (exact rationals, ESU from c) at 60 random typed values per
  row: worst relative error ≤ 3.4e−16 (dB levels ≤ 6e−14 dB absolute). Found and fixed: the statampere formula text
  said 1/(10c) with c in cm/s (value was right; text now 10/c).
- Mode-switch harness: no high/medium flags.
- Kit review (2026-11-30): range errors printed plain 10-digit limits, no unit on the typed value, doubled brackets (“Mils (thou) (7.9e13)”), a generic message for negative values, and a thin explanation; the summary lower-cased unit names (e.g. `kohm` 2e15, `mil` −1). Fixed in the shared kit with regression tests.

## Changelog
- 0.1.0 (2026-11-30) — first release: capacitance unit converter on the shared kit.
- 0.1.1 (2026-11-30) — PATCH (shared kit fix): range errors give the value with its unit (“2 × 10⁹ V”), a specific message for negative values and a 3-item explanation; the summary keeps the input row’s label as written.
