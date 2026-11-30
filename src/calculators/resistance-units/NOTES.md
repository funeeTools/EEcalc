# Resistance unit converter — design notes

<!-- Read this before changing the calculator. Update it whenever you make a design choice.
     Version: the calculator's `version` in def.ts (SemVer: MAJOR.MINOR.PATCH). -->

**Id:** `unit-conversion/resistance-units` · **Version:** 0.1.1 · **Files:** `def.ts` (spec), `theory.ts`, `index.ts`, shared `../resistance-units/kit.ts`, `tests/calc-resistance-units.test.ts` (+ `tests/conv-kit-suite.ts`)

## Purpose and scope
Converts a resistance between µΩ … GΩ and the CGS abohm/statohm, and shows the conductance G = 1/R in S,
mS, µS, nS, mho and the CGS abmho/statmho (typing into a conductance row sets the resistance). For engineers reading
old texts (mho, CGS) and for quick prefix work. Not covered: resistivity, conductivity, sheet resistance and the
“ohm circular-mil per foot” (a resistivity, not a resistance) — said in theory. Colour codes live on the
resistor-color-code page.

## Model and why
R in unit b = x·s_a/s_b with s from the SI Brochure prefixes and NIST SP 811 App. B.9 (abohm 1e−9 Ω, abmho 1e9 S,
mho = 1 S exact; statohm = c²·10⁻⁹ Ω with c in cm/s). G = 1/R. Graph: G vs R (log-log, 6 decades around the value)
with the point marked; it is the one non-trivial relation on the page.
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
  (also caught by the core first in the UI), and a non-zero value
  below 1 pΩ (or above 10¹² S as a conductance) because its reciprocal would leave the other rows' range. 0 Ω and
  0 S are valid: the reciprocal is ∞ (value null, boxes show —, a note says why).
- The diagram is a log-scale ruler with SI-prefix ticks and an arrow at the value (red “off the scale” beyond
  the ruler), a part symbol with the value, and a readout; there is no circuit to draw for a unit.
- Defaults: 4.7 kΩ (an E12 value). Examples set only `given` and the typed value; the other rows follow from it.
- No validity warnings: a linear unit conversion has no model limits.
- mho rows use ℧ as the suffix; the label says “Mhos”.

## Shared kit (`kit.ts`)
Used by the U1 pages (resistance, capacitance, inductance, current, voltage, time) and the U2 linear converters.
A page writes a `ConverterSpec` (units with m·10^e sizes, sections, range, examples, ruler ticks, `extra()` for
page results/graphs) and calls `makeConverterDef(spec)`; `scaleDiagram(spec, …)` draws the ruler. Treat it as
shared: only backward-compatible additions (new optional fields), and re-run every converter's tests after a change.
Additions after first hand-over (2026-11-30): optional `part: 'wave'`; row limits computed as pow10(hi/m, −e)
so 10¹⁸ Ω shows as exactly 1e27 abΩ (was hi/size, 1 ulp below).
Review fixes (0.1.1): `withUnit()` message formatting, negative-value error, 3-item explanations, summary keeps
the row label (“input in …”, which energy-units rewrites), neutral `part: 'voltage'` marker; tests can pass published
lines to `converterSuite(spec, def, published)`.

## Sources
- BIPM SI Brochure, 9th ed. (2019), Tables 1, 4, 7, 8 — from memory of the tables (definitions are standard).
- NIST SP 811 (2008), Appendix B.9 (electricity and magnetism; time) — **verified** (WebFetch of nist.gov Appendix B.9 on 2026-11-30; exact factors marked bold there).

## Known limits and open items
- No TΩ/pS rows (TΩ appears on the ruler only); add if users ask.
- Diagram labels are ~10 px at phone width (440-wide viewBox, as on angle-units).

## Review history
- Builder self-check (U1, 2026-11-30): Python reference (exact rationals, ESU from c) at 60 random typed values per
  row: worst relative error ≤ 3.4e−16 (dB levels ≤ 6e−14 dB absolute). Found and fixed: the statampere formula text
  said 1/(10c) with c in cm/s (value was right; text now 10/c).
- Mode-switch harness: no high/medium flags.
- Kit review (2026-11-30): range errors printed plain 10-digit limits, no unit on the typed value, doubled brackets (“Mils (thou) (7.9e13)”), a generic message for negative values, and a thin explanation; the summary lower-cased unit names (e.g. `kohm` 2e15, `mil` −1). Fixed in the shared kit with regression tests.

## Changelog
- 0.1.0 (2026-11-30) — first release: resistance unit converter on the shared kit.
- 0.1.1 (2026-11-30) — PATCH (shared kit fix): range errors give the value with its unit (“2 × 10⁹ V”), a specific message for negative values and a 3-item explanation; the summary keeps the input row’s label as written.
