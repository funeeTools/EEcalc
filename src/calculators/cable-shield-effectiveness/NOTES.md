# Cable Shield Effectiveness — design notes

<!-- Read this before changing the calculator. Update it whenever you make a design choice.
     Version: the calculator's `version` in def.ts (SemVer: MAJOR.MINOR.PATCH). -->

**Id:** `emc/cable-shield-effectiveness` · **Version:** 0.1.0 · **Files:** `model.ts`, `def.ts`, `diagram.ts`, `theory.ts`, `index.ts`, `tests/calc-cable-shield-effectiveness.test.ts`

## Purpose and scope
Transfer impedance Z_T(f) of a braid, a foil or a solid tube, the coupled voltage V = |Z_T·ℓ + n·jωL_p|·I_s for an electrically short cable, a coupling ratio, and the pigtail penalty. Solve the coupled voltage, the longest cable, the longest pigtail or the largest shield current for a voltage limit. Flat-wall shielding is on `emc/shielding-effectiveness`.

## Model and why
- Braid: Vance (1975). Diffusion R₀·γd/sinh γd with R₀ = 4/(πd²NCσ cos α), plus the hole inductance of an elliptical hole with the rhombus's diagonals. In closed form, (πμ₀/6C)(1−K)^{3/2}·e²/(E − (1−e²)K) below 45°, and e²/((K − E)√(1−e²)) above. D_m = D₀ + 2d. These closed forms were derived from Verpoorte et al. 2018 eqs. (2), (4), (5), (10), (14)–(18), (25), and reproduced in Python by the independent polarizability route (ν·μ₀·m/(2π²D_m²), Simpson elliptic integrals) to 1e-14.
- Foil and tube: Schelkunoff thin-wall diffusion R_dc·γt/sinh γt, with the exact annulus R_dc = 1/(π(D₀+t)σt). A warning fires for t > D₀/10.
- Pigtail: straight-wire partial self-inductance (μ₀ℓ/2π)(ln(2ℓ/r) − 1), clamped at ≥ 0, the whole L_p added to Z_T·ℓ (Verpoorte et al. §V). Upper-bound style, as stated in the theory.
- Coupling ratio SE = 20 log(Z_c/|Z|): a figure of merit, labelled as not the IEC 62153-4-4 screening attenuation (its formula could not be verified).

## Deliberate choices — ask before changing
- **Braid inductance (porpoising) left out** (builder, 2026-11-28). Tyni's approximation M_b = μ₀h(1 − tan²α)/(4πD_m) with h = 2d/(1 + b/d) (Verpoorte eq. 28–29) was implemented first, entering as M = M_h − M_b. The review states that below 45° the hole and braid inductances have opposite signs, so M_b opposes the holes below 45° and adds above; the theory text says the same. It gave M_b ≈ 2 nH/m on the RG-58-style default, 7× the hole term, so the net was −1.8 nH/m, 3.5× the published RG-58 magnitude (≈ 0.5 nH/m) and of the wrong sign. Options for the user: (1) keep Vance only (current); (2) add Kley's empirical braid/skin inductance (needs Kley 1993, not read); (3) add Tyni as an "uncertain" option with a warning.
- The coupled-voltage field V is the solved output in analysis and the limit in the other modes (as in SE / skin-depth).
- The defaults are an RG-58-style braid (16 carriers × 7 × 0.127 mm, 30°, D₀ = 2.95 mm), 1 m, 10 mA at 10 MHz, one 25 mm pigtail. **The braid construction is illustrative, not from a datasheet.** It gives R₀ 14 mΩ/m, M_h 0.29 nH/m and coverage 96.6 %, within 2× of the published RG-58 figures. The pigtail adds 35.7 dB, which is the lesson of the page.
- Tiny-leakage guards: a thick tube far above its δ frequency underflows Z_T to 0. The coupling ratio is then computed with a 1e-300 floor, the pigtail penalty shows "—", and solving the current fails with "Any shield current up to 10 kA…".
- V(ℓ) and V(ℓ_p) are not monotonic when Z_T has a negative imaginary part (diffusion-dominated foil or tube), which partly cancels the pigtail reactance. "Longest" is the upper end of the range where V ≤ the limit, and an entered length that already meets the limit exactly is kept. Harness bug found: foil + ◎ on the length went red. Fixed, with a test.
- The diffusion factor is held at its 40δ value beyond 40 skin depths, so the leakage shown is an upper bound with a warning. Without the cap, values underflow to 10⁻³⁰⁰ and e-notation appears in the inputs (harness bad-text).
- Harness (2026-11-28): no high flags. The kept medium flags are errors after typed extreme numbers (carrier overlap, limits unreachable), and unreadable solved V for very thick walls (true values below 1 fV).
- No named cable presets: no sourced braid constructions were available.

## Sources
- Verpoorte, Schippers, Lansink Rotgerink, IEEE EMC Europe 2018 (NLR report PDF): **verified** (read the text). Vance's Z_d, R₀, F, the hole-inductance structure, ν = PC, Schippers' 0.5079 correction, Tyni eq. 28–29, the RG-58 Z_T ≈ 0.01 + jω·0.5 nH Ω/m (Démoulin), the termination section.
- Vance 1975 / 1978, Schelkunoff 1934 (tube formula): from memory, consistent with the review's diffusion form.
- Grover / Paul partial inductance: from memory.
- A&S table 17.1 elliptic values (test): from memory, and they agree with the Simpson integration.
- Other calculators' feature list checked once: Z_T = R + jωM_T inputs, SE = 20 log(Z₁/(|Z_T|ℓ)), no pigtail model. This page derives Z_T from the construction and adds pigtails.

## Known limits and open items
- Braid inductance and Kley's corrections are missing (above). **The HF braid Z_T reads LOW**: the default gives 18.9 vs ≈ 33 mΩ/m from the published RG-58 figures at 10 MHz, and 184 vs 314 mΩ/m at 100 MHz (about −5 dB). The page note and the theory say so plainly (reviewer, 2026-11-28). Adding Tyni's term (with the review's sign) would not close the gap at α < 45°.
- Foil overlap seam, drain wire, multi-layer shields, connector leakage and transfer admittance are not modelled.
- Electrically short cables only (a warning fires above λ/10 in the cable).

## Review history
- Length solve blamed the pigtail for any failure: foil, t = 5 µm, D₀ = 1 mm, 1 kHz, 3 mm pigtail, 1 A, limit 100 µV gave "The pigtails alone couple 5.598 µV…", although the foil itself couples 1.09 mV. Now it compares V_pig with the limit first. Fixed, with a test.
- The braid caveat called Vance conservative; the page actually reads low against RG-58 measurements. Reworded in the note, the theory and NOTES.
- The Z_c labels touched the enclosure outlines. The resistors moved inward.
- Example id `foil-50um` (25 µm foil) renamed `foil-25um`. A pigtail no longer than its radius (L_p clamped to 0) now gets its own note.

## Changelog
- 0.1.0 (2026-11-28) — first release: Vance braid / Schelkunoff foil and tube transfer impedance, coupled voltage with pigtail penalty, four solve modes.
