# Parabolic Dish Antenna — design notes

<!-- Read this before changing the calculator. Update it whenever you make a design choice.
     Version: the calculator's `version` in def.ts (SemVer: MAJOR.MINOR.PATCH). -->

**Id:** `antenna/parabolic-dish-antenna` · **Version:** 0.1.1 · **Files:** `model.ts`, `def.ts`, `diagram.ts`, `theory.ts`, `index.ts`, `tests/calc-parabolic-dish-antenna.test.ts`

## Purpose and scope
Prime-focus paraboloid: gain, beamwidth (with its taper constant), geometry (F, depth, rim angle), feed edge taper → illumination/spillover/aperture efficiency (cosⁿ feed), Ruze surface loss, other losses, sidelobe, far-field distance, effective area; diameter for a target gain or beamwidth. Offset, Cassegrain/Gregorian optics, blockage geometry, defocus and cross-polarisation are not modelled (blockage enters as "other losses").

## Model and why
- G = η_ap η_r η_o (πD/λ)².
- Feed mode: G_f = 2(n+1)cosⁿθ′ (Balanis §15.4.1). η_s = 1 − cos^(n+1)θ₀; η_ap = cot²(θ₀/2)|∫√G_f tan(θ′/2)dθ′|² (Simpson, 400 panels); η_t = η_ap/η_s. Edge illumination = feed taper + 20 log((1+cosθ₀)/2) (path-length/space loss, derived from r′ = 2F/(1+cosθ′)).
- Beam: aperture field √G_f/r′ in the scalar radiation integral ∫E J₀(ut) t dt (Simpson 100 panels; J₀ by the trapezoid rule on Bessel's integral, N = 10 + 0.6|x|). −3 dB by bisection; first minimum by golden section (heavy tapers give a shoulder, not a true null — label says "first minimum"); first sidelobe = next maximum with parabolic refinement.
- Entered mode: η_ap and k given, HPBW = kλ/D (default k = 70°, the usual rule of thumb).
- Ruze: exp(−(4πε/λ)²); ε ≥ λ/4 is an error (−43 dB, theory invalid).
- Solve: D = (λ/π)√(G/η) and D = u₃λ/(π sin(θ/2)) (or kλ/θ): exact inverses, since no efficiency depends on D.
- Accuracy vs the builder's Python, which integrates the aperture directly over ρ (not the cot² formula) with a power-series J₀: 60 random designs, gain 4e-9 dB, beamwidth 2e-8, efficiencies 9e-10, solved D 2e-8; round trips 1e-14.

## Deliberate choices — ask before changing
- Two solve keys for the diameter (`diam` from gain, `diamBw` from beamwidth) with `solvedWhen`/`onSolve`/`onUnsolve` on gain, beamwidth and diameter, so ◎ on a computed gain or beamwidth turns it into a target. (builder, 2026-11-30)
- Feed given as rim taper (default −10 dB) or as n; switching keeps the same feed (apply converts).
- f/D ≥ 0.25 (field min). At exactly 0.25 a rim taper cannot describe the feed (cos θ₀ = 0): the page keeps the last cosⁿ exponent and warns (reviewer: a feed-form switch there gave a red error). n ≤ 200.
- Gain field −50…170 dBi: covers every dish the inputs allow (10 km at 1 THz ≈ 160 dBi); the harness found 120 dBi too small.
- Dish smaller than one wavelength: error; below 10λ: warning (aperture theory rough, blockage).
- Warnings: edge illumination above −6 dB (spillover) or below −20 dB (under-illuminated), ε > λ/16, entered η > 85 %.
- Defaults: 1.2 m Ku-band (11.7 GHz) f/D 0.4, −10 dB feed taper, 0.5 mm rms, 0.5 dB other losses → 41.7 dBi, 1.45°.
- Examples include the four feature-checklist presets (Ku TV, VSAT-class 1.2 m, C-band 3 m, 70 m at 8.42 GHz); the 70 m dish is computed as a prime-focus dish (labelled), real DSN antennas are dual-reflector.

## Sources
- Balanis §15.4.1 (cosⁿ feed, η_ap integral, spillover): **from memory**, but cross-checked: the n = 2 closed form 24{sin²(θ₀/2)+ln cos(θ₀/2)}²cot²(θ₀/2) equals the integral, the maxima (0.829 at 66°, 0.82 at 54°) match Balanis' figure as remembered, and the independent direct aperture integration agrees to 1e-9.
- Ruze 1966: formula from memory; standard.
- Uniform-aperture values (u₃ 1.6163, null 3.8317, −17.57 dB) reproduced (tests).
- Silver 1949, Stutzman & Thiele: cited, not opened.

## Known limits and open items
- No blockage geometry, defocus, offset optics or noise temperature / G/T.
- Pattern is scalar aperture theory (good to the first few sidelobes for D ≳ 10λ).

## Review history
- Builder's harness 2026-11-30: diameter max at 11.7 GHz needed 120.1 dBi (gain range widened). Diagram footer overlapped the F label and the drawing hugged the left edge (re-laid out). First sidelobe of heavily tapered feeds: the pattern has a shoulder, not a zero, so the "null" is now the first minimum (golden section).
- Reviewer 2026-11-30: feed given as n at f/D 0.25, switched to rim taper → red error (now keeps n with a warning); Ruze error explanation garbled ("ε below λ/16 = 160 mm wavelength"); taper error printed "-30 dB" with a hyphen.

## Changelog
- 0.1.0 (2026-11-30) — first release: cosⁿ-feed efficiencies, aperture-integral beam and sidelobe, Ruze loss, diameter for a gain or beamwidth, dish profile drawing.
- 0.1.1 (2026-11-30) — review fixes: rim taper at f/D 0.25 falls back to n with a warning; clearer surface-error advice; proper minus signs.
