# Length Units — design notes

<!-- Read this before changing the calculator. Update it whenever you make a design choice.
     Version: the calculator's `version` in def.ts (SemVer: MAJOR.MINOR.PATCH). -->

**Id:** `unit-conversion/length-units` · **Version:** 0.1.1 · **Files:** `def.ts`, `theory.ts`, `index.ts`, `tests/calc-length-units.test.ts` (no `model.ts`: the shared converter kit `resistance-units/kit.ts` is the model)

## Purpose and scope
Converts a length between SI units (Å … km), inch-based units (µin, mil, in, ft, yd, mi), the nautical mile
and the PCB copper weight (oz/ft² as a thickness). Aimed at PCB and mechanical work (mil ↔ mm). Adds the
electrical length: light travel time t = L/c and the frequency whose vacuum wavelength is L. Wavelength ↔
frequency in media and transmission lines live on their own pages.

## Model and why
Exact ratios to the metre (SI prefixes; in = 25.4 mm; all customary units are exact multiples). The copper
weight is the one convention: 1 oz/ft² = 305.152 g/m² exactly, turned into a thickness with the trade figure
1.37 mil, used as **34.79 µm** to match `core/unitsets` U_THICK and `physics/constants.ts` so pages agree.

## Deliberate choices — ask before changing
- oz Cu row marked “≈ convention” and explained in help and theory (pure Cu at 8.96 g/cm³ would give 34.1 µm,
  so the convention is ~2 % thick). Builder U2, 2026-11-30.
- Light-year and astronomical unit left out (not useful for EE; the brief allowed them only if useful).
- US survey foot left out (2 ppm from the international foot), mentioned in help/theory.
- Range 0 … 10⁹ m, magnitudes only.
- Defaults: 10 mil trace width; mm and mil as headline cards.

## Sources
- NIST SP 811 (2008) Appendix B.9: in 2.54 E−02, ft 3.048 E−01, yd 9.144 E−01, mi 1.609 344 E+03,
  nautical mile 1.852 E+03, mil 2.54 E−05, microinch 2.54 E−08, ångström 1.0 E−10 m, micron 1.0 E−06 m:
  **verified** against the PDF text. oz = 28.349 523 125 g (SP 811 lists 2.834 952 E−02 kg; the exact value
  0.028 349 523 125 kg is from memory — it follows from lb/16).
- c = 299 792 458 m/s exact (SI Brochure): from memory (standard).
- 1 oz ≈ 1.37 mil ≈ 34.8 µm copper: trade convention (IPC-2221 trace charts), **from memory**; the site's
  existing constant is the reference used.

## Known limits and open items
- The copper-weight thickness is nominal; finished copper differs after etch and plating.
- No electrical length on a PCB (needs ε_eff): pointed to the transmission-line pages in the theory.

## Self-check (2026-11-30)
- Independent Python vs def.compute: 750 cases, worst relative error 4.4e-16 (incl. t = L/c).
- Tests: SP 811 factors, Python reference values (1.6 mm = 62.992 126 mil …), round trip, errors, examples, fuzz.
- Mode-switch harness: 2528 actions, no flags.
- Browser: all examples drawn, label-overlap check clean on every example, no console errors; phone width and dark mode checked on the energy page (kit layout shared by all).

## Review history
- (none yet)
- Kit review (2026-11-30): range errors printed plain 10-digit limits, no unit on the typed value, doubled brackets (“Mils (thou) (7.9e13)”), a generic message for negative values, and a thin explanation; the summary lower-cased unit names (e.g. `kohm` 2e15, `mil` −1). Fixed in the shared kit with regression tests.

## Changelog
- 0.1.0 (2026-11-30) — first release: length in 15 units incl. mil and oz copper, light travel time graph.
- 0.1.1 (2026-11-30) — PATCH (shared kit fix): range errors give the value with its unit (“2 × 10⁹ V”), a specific message for negative values and a 3-item explanation; the summary keeps the input row’s label as written.
