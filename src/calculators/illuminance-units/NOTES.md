# Illuminance Units — design notes

<!-- Read this before changing the calculator. Update it whenever you make a design choice.
     Version: the calculator's `version` in def.ts (SemVer: MAJOR.MINOR.PATCH). -->

**Id:** `unit-conversion/illuminance-units` · **Version:** 0.1.1 · **Files:** `def.ts`, `theory.ts`, `index.ts`, `tests/calc-illuminance-units.test.ts` (no `model.ts`: the shared converter kit is the model)

## Purpose and scope
Converts illuminance between mlx, lx, klx, lm/m², footcandles and phots, and says clearly that lux is not
convertible to W/m² without a spectrum. Helpers: irradiance if the light were monochromatic 555 nm
(E/683), and the flux on an area (Φ = E·A, as a result for 1 m² and as a graph). Luminance (cd/m², nit,
footlambert) is a different quantity and is not on the page.

## Model and why
Exact ratios: fc = 1 lm/ft² = 1/0.092 903 04 lx; ph = 1 lm/cm² = 10⁴ lx. 555 nm helper from the SI defining
constant K_cd = 683 lm/W at 540 THz.

## Deliberate choices — ask before changing
- The nox (10⁻³ lx) is **not** in NIST SP 811 (searched the text), so it is left out per the brief.
- The W/m² caveat is a permanent note on every result, and the 555 nm row says “only for 540 THz (555 nm)”.
- Graph area range 1 m² … 10 000 m² (m² with SI prefixes on the axis would read as µm² etc.).
- Default 500 lx (a typical desk-lighting level); examples 50 fc, 100 klx daylight, 1 ph, 10 mlx.
- The “direct sunlight ≈ 10⁵ lx” in the limit note and the example values are general orders of magnitude
  (from memory), used only as illustrations.

## Sources
- NIST SP 811 (2008) App. B.9 (footcandle 1.076 391 E+01 lx, phot 1.0 E+04 lx) and Table 10 (1 ph = 10⁴ lx):
  **verified** against the PDF text.
- SI Brochure 9th ed. Table 1 (K_cd = 683 lm/W): from memory (standard content).
- CIE / ISO 23539 V(λ) weighting: cited for the concept, from memory.

## Known limits and open items
- No source spectra / luminous efficacy presets (a white LED's ~300 lm/W of radiation) — would need data sheets.

## Self-check (2026-11-30)
- Independent Python vs def.compute: 300 cases incl. the 555 nm row, worst 2.2e-16.
- Tests: SP 811 factors, Python values (50 fc = 538.195 520 8 lx …), round trip, caveat note, errors, fuzz.
- Mode-switch harness: 3828 actions; only low graphs-vanished at 0 lx (deliberate).
- Browser: all examples drawn, label-overlap check clean on every example, no console errors; phone width and dark mode checked on the energy page (kit layout shared by all).

## Review history
- (none yet)
- Kit review (2026-11-30): range errors printed plain 10-digit limits, no unit on the typed value, doubled brackets (“Mils (thou) (7.9e13)”), a generic message for negative values, and a thin explanation; the summary lower-cased unit names (e.g. `kohm` 2e15, `mil` −1). Fixed in the shared kit with regression tests.

## Changelog
- 0.1.0 (2026-11-30) — first release: illuminance in 6 units, 555 nm irradiance helper, flux-over-area graph.
- 0.1.1 (2026-11-30) — PATCH (shared kit fix): range errors give the value with its unit (“2 × 10⁹ V”), a specific message for negative values and a 3-item explanation; the summary keeps the input row’s label as written.
