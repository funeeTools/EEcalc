# Magnetic Flux Units — design notes

<!-- Read this before changing the calculator. Update it whenever you make a design choice.
     Version: the calculator's `version` in def.ts (SemVer: MAJOR.MINOR.PATCH). -->

**Id:** `unit-conversion/magnetic-flux-units` · **Version:** 0.1.1 · **Files:** `def.ts`, `theory.ts`, `index.ts`, `tests/calc-magnetic-flux-units.test.ts` (no `model.ts`: the shared converter kit is the model; `def.ts` composes three kit converters)

## Purpose and scope
Three separate converters on one page: magnetic flux Φ (nWb … Wb, V·s, Mx, kMx), flux density B (nT … T,
Wb/m², G, mG, kG, γ) and field strength H (A/m, kA/m, A/cm, Oe, kOe). Relations, shown as results and never
as conversions: B₀ = µ₀H and H₀ = B/µ₀ in vacuum, and A = Φ/B (the area carrying the flux at that density).
Core design (B–H curves, saturation) is out of scope.

## Model and why
The kit handles one quantity (plus a reciprocal), so def.ts builds three kit specs and keeps one input key
per section (`gPhi`, `gB`, `gH`); the kit's ◎ rows are re-pointed at these keys. compute runs the kit per
section and merges the results (SI cards renamed phiSI/BSI/HSI). Diagram: the kit's log ruler for B.
µ₀ = 4π × 10⁻⁷ H/m (the 2019 measured value differs by ~10⁻¹⁰). Oe = 1000/4π A/m.

## Deliberate choices — ask before changing
- Flux, flux density and H are separate sections, per the brief; H is labelled “(a separate quantity)”.
- The CGS units are “correspondences” (SP 811 Table 10 note c); exact within each quantity.
- Values may be negative (direction).
- Defaults: 30 µWb, 300 mT, 1 kA/m — a ferrite core of 100 mm² at 0.3 T, so A = Φ/B = 100 mm² on first load.
- Graph area in mm² (0.1 … 10⁶ mm²) because prefixed m² on a log axis reads wrongly (“100µ m²”).
- Typical magnitudes in theory (Earth field, ferrite/steel saturation, NdFeB Br/Hc) are orders of magnitude
  **from memory**, marked as such in the text.
- Examples set one section each; the others keep their defaults.

## Sources
- NIST SP 811 (2008) Table 10 (Mx ≙ 10⁻⁸ Wb, G ≙ 10⁻⁴ T, Oe ≙ 1000/4π A/m) and App. B.9 (gamma 1.0 E−09 T,
  oersted 7.957 747 E+01 A/m, maxwell 1.0 E−08 Wb, gauss 1.0 E−04 T): **verified** against the PDF text.
- SI Brochure 9th ed. (weber, tesla, µ₀ after 2019): from memory.

## Known limits and open items
- Only one diagram (B ruler); Φ and H have no ruler.
- No µᵣ input (B = µ₀µᵣH) — a material relation, deliberately not a converter feature.

## Self-check (2026-11-30)
- Independent Python vs def.compute: 1050 cases over all three sections incl. B₀ = µ₀H, worst 2.2e-16
  (the random Python points above 10⁴ T were correctly rejected as out of range).
- Tests: SP 811 factors, Python values (12 kOe = 954.930 kA/m …), round trip through every row of every
  section, independence of sections, relations, error texts per section, examples, 360-state fuzz.
- Mode-switch harness: 4066 actions, no flags.

## Review history
- (none yet)
- Kit review (2026-11-30): range errors printed plain 10-digit limits, no unit on the typed value, doubled brackets (“Mils (thou) (7.9e13)”), a generic message for negative values, and a thin explanation; the summary lower-cased unit names (e.g. `kohm` 2e15, `mil` −1). Fixed in the shared kit with regression tests.

## Changelog
- 0.1.0 (2026-11-30) — first release: flux, flux density and field strength converters with vacuum relations.
- 0.1.1 (2026-11-30) — PATCH (shared kit fix): range errors give the value with its unit (“2 × 10⁹ V”), a specific message for negative values and a 3-item explanation; the summary keeps the input row’s label as written.
