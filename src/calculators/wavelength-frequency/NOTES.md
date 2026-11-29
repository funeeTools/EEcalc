# Wavelength / Frequency — design notes

<!-- Read this before changing the calculator. Update it whenever you make a design choice.
     Version: the calculator's `version` in def.ts (SemVer: MAJOR.MINOR.PATCH). -->

**Id:** `rf/wavelength-frequency` · **Version:** 0.1.0 · **Files:** `model.ts`, `def.ts`, `theory.ts`, `index.ts`, `tests/calc-wavelength-frequency.test.ts`

## Purpose and scope
f ↔ T ↔ λ (in the medium) ↔ λ₀, phase velocity, wavenumbers, λ/2 and λ/4 (medium and free space), and a line
length ↔ electrical length (°) ↔ length in wavelengths ↔ delay, in vacuum or a uniform medium given as εr and µr or
as a velocity factor. Not covered: microstrip εeff (→ `pcb/effective-dielectric-constant`), waveguide λg
(→ `rf/waveguide-cutoff`), loss and dispersion; the theory links both pages.

## Model and why
- Plane wave in a lossless, uniform, non-dispersive medium (Pozar 4th ed. §1.4, §2.1): v = c/√(εr µr), λ = v/f,
  k = 2π/λ, θ = 360°·ℓ/λ, τ = ℓ/v; c = 299 792 458 m/s exactly (BIPM SI Brochure). Exact.
- The given form is returned unchanged and the others are computed directly from it (λ₀ = c/f, not via λ), so
  every round trip is exact to ~1e-15.

## Deliberate choices — ask before changing
- **Two "given" pairs, no `def.solve`**: frequency forms (`givenF`: f, T, λ, λ₀) and length forms (`givenLen`: ℓ,
  θ, ℓ/λ, τ), each with one white input row, the rest green with 10 digits; ◎ swaps the input (angle-units
  pattern). "Solve f, λ or ℓ" is ◎ on that row. (builder, 2026-11-29)
- **No `def.solve` / `solve.analysis`:** every row is either the typed form or computed from it; nothing is a target
  held fixed, so there is no analysis mode (the core fallback would have nothing to fall back to).
- **Typed λ is in the medium**; changing εr then changes f (λ is held). λ₀ is the separate free-space row.
- **Medium presets are imported read-only from `coax-impedance` (`DIELECTRICS`, Pozar's table; foams εr = 1/VF²)**
  plus "Vacuum". Typing εr/µr/VF switches the preset to Custom. `sync` mirrors εr·µr ↔ VF into the hidden fields so
  switching "Given as" keeps the velocity (µr is folded into εr when switching from VF).
- Range 1 Hz … 10 THz; very wide limits on θ (10²⁵ °) and ℓ/λ so computed values never exceed their boxes; a line
  longer than 100 000 km is an error. Huge lengths print as 5.774×10¹⁷ m.
- Graphs: λ, λ₀ and λ/4 vs f (log-log, ±2 decades), θ vs f (linear, 0–2f). Reference table 1 MHz … 100 GHz in the
  current medium (other calculators show one).
- Drawing: 1¼ wavelengths of a sine over the medium band with λ/4, λ/2, λ dimensions; the line drawn to the same
  scale when ≤ 1¼ λ, otherwise broken and marked "not to scale".
- Wavelength unit lists have no mil (a solved λ in mil was unreadable; the core keeps an imperial unit the user
  picked). Kept harness flags: "unreadable" solved values in in/ft/mil chosen by the user, errors from typed
  values at the limits (a line longer than 100 000 km).
- Defaults: 2.45 GHz in PTFE (εr 2.08) with 100 mm of cable (424°).

## Sources
- Pozar §1.4, §2.1 equations — from memory (standard results). BIPM c — exact by definition.
- Dielectric values: inherited from the coax page's Pozar appendix table (that page's NOTES record their status).
- Feature checklist: another calculator's page (λ₀, λ, λ/2, λ/4, k, reference table, GPS L1 PTFE stub example).

## Self-checks (2026-11-29)
- Python `wave_ref.py`: 240 random states across every frequency form × length form, εr 1–1000, µr 1–10, VF
  0.05–1; worst relative deviation 4.2e-16.
- Round trips for all 8 forms at 4 media × 5 frequencies ≤ 1e-12; fuzz 400 runCompute states.

## Known limits and open items
- No loss, no dispersion, no TEM-line geometry. Above 300 GHz a warning says εr is frequency dependent.

## Review history
- Switching "Given as" εr/µr → VF → back rewrote the inputs (εr 4, µr 2 came back as εr 8, µr 1; εr = µr = 10⁴ came back as εr 10⁸ above its limit, hidden VF 10⁻⁴ below its limit): εr/µr are now rewritten only when the VF itself changed, a typed VF fills εr up to 10⁴ and the rest into µr, and the VF minimum is 10⁻⁴; a preset survives the switch.
- No `solve.analysis`: the page has no solve block (no target, only "given" forms), so there is no analysis mode to fall back to; the core fallback cannot apply (reviewer asked, 2026-11-29).

## Changelog
- 0.1.0 (2026-11-29) — first release: f/T/λ/λ₀ conversion in a medium, electrical length and delay of a line.
