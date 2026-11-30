# Monopole Antenna — design notes

<!-- Read this before changing the calculator. Update it whenever you make a design choice.
     Version: the calculator's `version` in def.ts (SemVer: MAJOR.MINOR.PATCH). -->

**Id:** `antenna/monopole-antenna` · **Version:** 0.1.1 · **Files:** `model.ts`, `def.ts`, `theory.ts`, `index.ts`, `diagram.ts`, `tests/calc-monopole-antenna.test.ts`

## Purpose and scope
Thin vertical monopole over an infinite perfect ground plane: resonant height for a frequency (thickness-dependent shortening), resonant frequency of a height, or the base impedance of any height up to 2.5 λ; base-loading coil (or series capacitor) that resonates it, efficiency with coil, conductor and ground loss, gain, SWR, elevation pattern. Finite ground planes, radial droop, top loading and real-earth patterns are out of scope.

## Model and why
- Image theory (Balanis §4.7): Z = ½ Z_dipole(2h), D = 2 D_dipole. The dipole model is **imported** from `dipole-antenna/model.ts` (sinusoidal current, Si/Ci closed forms, induced-EMF reactance, skin loss), so both pages share one set of equations. Conductor loss is half the 2h-dipole's (only the real half is metal).
- Resonant height = where X_in crosses the target (0 by default), found by `invert` over 0.1–0.375 λ (first resonance only), as on the dipole page.
- Base loading: series element X = −X_in at f; a coil adds X_L/Q_L loss; an inductive element gets a lossless series capacitor. η = R_in/(R_in + R_cond + R_g + R_coil).
- Accuracy: independent Python (pattern integration over the hemisphere, Simpson Si/Ci, bisection) agrees to ≤ 5e-9 over 150 random points (50 per solve option). Balanis λ/4: 36.54 + j21.26 Ω, D = 3.282 (5.16 dBi).

## Deliberate choices — ask before changing
- **No velocity factor input.** Other calculators offer one; it is an empirical insulation correction with no source to tie it to. The thickness shortening comes from the model. (builder, 2026-11-30)
- **No radial-droop model**: no sourced closed-form relation was found (brief: only if sourced). Mentioned qualitatively in the theory.
- **Ground loss is a user resistance R_g** (default 0) rather than a radial-count table: the ARRL/Sevick measurements are only available to me from memory.
- Loading part is computed whenever "Base loading" is on, in every solve mode (zero when resonant); it is drawn green as the solved part.
- ◎ h / ◎ f from analysis resets the X_in target to 0 when the leftover target is unreachable **or the analysed height is outside the 0.1–0.375 λ window** (a 5/8 λ whip's −260 Ω is also met at 0.12 λ and silently shrank the element). (reviewer, 2026-11-30)
- Limits h/λ 0.0025–2.5 (the dipole's 0.005–5 for 2h). Whole half-wavelengths are an INPUT ERROR (infinite ideal feed impedance); near them a warning.
- Efficiency < 50 % warns; a short, strongly capacitive unloaded element gets a note pointing to Base loading.
- Graphs: R/X vs height (metres), efficiency of a base-loaded element vs height (Q = 200 assumed when loading is off, said in the subtitle), elevation pattern vs λ/4.

## Sources
- Balanis, *Antenna Theory* §4.7 (image theory, λ/4 monopole 36.5 + j21.25 Ω), §4.5, §8.5 — section numbers **from memory** of the 3rd edition; the numbers were reproduced by the independent script.
- Carter 1932 (induced EMF), via the dipole page.
- Short-monopole check 40π²(h/λ)²: derived from the short-dipole 20π²(L/λ)² by image theory.

## Known limits and open items
- Infinite perfect ground only; real ground planes raise R_in and tilt the pattern.
- Base coil modelled as a lumped series reactance with constant Q; self-resonance and coil-to-element coupling ignored.
- Top loading and centre loading (which change the current shape) are not modelled.

## Review history
- Example label "5/8 λ whip … (inductive: series capacitor)" was wrong: 106.5 − j261 Ω is capacitive and gets a 284 nH coil.
- ◎ h on the 5/8 λ example kept the −260 Ω target and dropped the height from 1.283 m to 0.243 m.
- Efficiency showed "0.00 %" / "Only 0.0 %" at 0.003 λ; now significant figures.

## Changelog
- 0.1.0 (2026-11-30) — first release: monopole over perfect ground (image of the dipole model) with resonant height, base loading, losses and efficiency.
- 0.1.1 (2026-11-30) — review fixes: 5/8 λ example label, ◎ h/f target reset outside the first-resonance window, efficiency digits.
