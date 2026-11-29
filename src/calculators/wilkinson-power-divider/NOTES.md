# Wilkinson Power Divider — design notes

<!-- Read this before changing the calculator. Update it whenever you make a design choice.
     Version: the calculator's `version` in def.ts (SemVer: MAJOR.MINOR.PATCH). -->

**Id:** `rf/wilkinson-power-divider` · **Version:** 0.1.0 · **Files:** `model.ts`, `def.ts`, `theory.ts`, `index.ts`, `network.ts`, `lines.ts`, `tline.ts`, `tests/calc-wilkinson-power-divider.test.ts` (+ `tests/r4-helpers.ts`)

## Purpose and scope
Design of the single-section equal and unequal Wilkinson divider: arm impedances, isolation resistor (exact or E24/E96), optional λ/4 output transformers, microstrip widths and λ/4 lengths, and the exact ideal-line S-parameters with the bandwidth for a return-loss target. No solve-for: it is a synthesis page (all outputs follow from the split, Z₀ and f₀).
Not covered: multi-section (Cohn) dividers, N-way dividers, lossy lines, layout parasitics.

## Model and why
- Design: Pozar 4e §7.3 (K² = P₃/P₂; Z₀₃ = Z₀√((1+K²)/K³), Z₀₂ = K²Z₀₃, R = Z₀(K+1/K), R₂ = Z₀K, R₃ = Z₀/K, transformers √(Z₀R₂), √(Z₀R₃)).
- Response: exact nodal analysis of the ideal lossless 3-port (`network.ts`), so rounding the resistor, the transformers and the off-f₀ behaviour are all exact for ideal lines. Bands: scanned upward from f₀ and mirrored (|S| is symmetric in x → 2 − x for λ/4 networks; checked by a test).
- Widths: Hammerstad–Jensen (microstrip/model.ts) inverted with Brent; λ/4 from Kirschning–Jansen εeff at f₀ (each line its own width and εeff).

## Deliberate choices — ask before changing
- `network.ts`, `lines.ts` and `tline.ts` live here and are shared (imported) by the directional-coupler, balun-transformer and microstrip-mitered-bend pages (builder R4, 2026-11-29). Changing them changes those pages.
- 2-section (Cohn 1968) version left out: the paper and its tables could not be fetched, and the formulas known from memory could not be verified (brief: "only if cleanly sourced"). Options: (a) get Cohn 1968 / a textbook table and add it; (b) design the second section numerically (even-mode Chebyshev transformer + optimised resistors) and label it as an optimisation, not Cohn.
- A line that no microstrip width can make is a warning, not an error: the circuit design is still valid (e.g. a 10 dB split’s 295 Ω arm); the example "big-split" shows it.
- "Unequal outputs" select is ignored for an equal split (the transformers would be Z₀ lines).
- Practical-impedance warning 20–150 Ω: the same rule of thumb the microstrip page uses in its error text.
- Port reference without transformers: R₂ and R₃ (what the arms are designed for), so S₂₂/S₃₃ are meaningful.
- Default: equal split, 50 Ω, 2.4 GHz, 1.6 mm FR-4, E24 resistor, 20 dB target (mainstream ISM-band divider).

## Sources
- Pozar, Microwave Engineering 4e, §7.3: equations from memory, cross-checked by example 7.4 (Z₀₃ 131.6, Z₀₂ 43.9, R 115.5, R₂ 28.9, R₃ 86.6 Ω — values from memory, consistent with the formulas and the other calculator’s feature list). Equation numbers deliberately not cited.
- Wilkinson 1960 (original), Cohn 1968 (mentioned only): citations from memory.
- Independent Python (scratch R4/ref.py: nodal Z-matrix solver, own H&J/KJ) agrees at 60 random states: S ≤ 7.5e-16, widths 3e-11, λ/4 5e-13, band edges consistent.

## Known limits and open items
- Ideal lines: no loss, no dispersion across the band (εeff fixed at f₀), no T-junction or resistor-pad parasitics.
- Microstrip only (no stripline option).
- Multi-section broadband divider (see above).

## Review history
- (review 2026-11-29) split limit note said "about 5 Z₀" at 15 dB; the arm is 677 Ω = 13.5 Z₀ (10 dB: 5.9 Z₀). Fixed; regression test.
- (builder) band scan made symmetric; first version scanned both sides (same result, slower).

## Changelog
- 0.1.0 (2026-11-29) — first release: equal/unequal Wilkinson with exact response, bandwidth, microstrip widths and E-series resistor.
