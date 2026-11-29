# Microstrip Mitered Bend — design notes

<!-- Read this before changing the calculator. Update it whenever you make a design choice.
     Version: the calculator's `version` in def.ts (SemVer: MAJOR.MINOR.PATCH). -->

**Id:** `rf/microstrip-mitered-bend` · **Version:** 0.1.0 · **Files:** `model.ts`, `def.ts`, `theory.ts`, `index.ts`, `tests/calc-microstrip-mitered-bend.test.ts`

## Purpose and scope
Optimum miter of a symmetric 90° microstrip bend: M, the cut depth x, the chamfer a along each outer edge, the diagonal left d − x, and the line width (or height, or Z₀) from the Hammerstad–Jensen model; plus the T-equivalent C and L and the reflection of an unmitered and a 50 %-mitered bend.
Not covered: unequal-width bends, other angles, rounded bends, the reflection of the optimum miter itself (no published fit found).

## Model and why
- Douville & James 1978: M = 52 + 65·exp(−1.35 W/h) %, W/h ≥ 0.25, εr ≤ 25 (measured 0.25–2.75, 2.5–25). Independent of εr.
- Geometry: d = W√2, x = M·d, a = x√2, cut length 2x, d − x.
- Bend circuits: Qucs technical documentation "Microstrip corner" (eqs. 11.84–11.87; Qucs attributes to Kirschning/Jansen/Koster 1983), checked against qucsator source mscorner.cpp and msmbend.cpp (same coefficients, T with L in each arm and shunt C, W and h in metres, C in pF, L in nH). Stated 0.2 ≤ W/h ≤ 6, 2.36 ≤ εr ≤ 10.4, ≈ 0.3 %; frequency limit f·h ≤ 12 MHz·m as checked in mscorner.cpp (the docs say 14 GHz).
- Gupta et al. closed forms (C close, L very different: 0.21 nH vs 0.044 nH for the default) were not used: only known from memory and the reference-plane convention is unclear.
- W/H from Z₀: Hammerstad–Jensen (microstrip/model.ts), Brent.

## Deliberate choices — ask before changing
- Solve-for: W (default), H, or Z₀ (analysis). M itself is not a solve target (the other calculator also solves W for a target M; not done — rarely useful).
- M ≥ 100 % (W/H < 0.2246) is an error (the cut would sever the line); 0.2246 ≤ W/H < 0.25 is allowed with a warning.
- Negative fitted L (W/H < 1.44 unmitered, < 0.32 mitered) is shown as is, with a note (an excess over the fit’s reference planes).
- Drawing: top view with W fixed at 84 px; all miter dimensions scale with W only, so the picture is to scale for any W. Title "Diagram" (it is a top view, not a cross-section).
- Default: 50 Ω on 1.6 mm FR-4 at 2.4 GHz (M = 57.1 %).

## Sources
- Douville & James 1978: **unverified** — the paper is paywalled and was not read. The formula matches two secondary transcriptions (Wikipedia "Microstrip", Altium chamfered-routing notes: VSWR < 1.1 within ±4 % of M), but secondary sources disagree on the lower bound of W/h (0.25 vs 0.5); the page uses 0.25. No numerical worked example available.
- Qucs technical documentation node76 and qucsator source: **verified** (fetched 2026-11-29). Original KJK 1983 digest not read.
- Python (scratch R4/ref.py, own H&J and a Z-matrix → S conversion): 150 states, M/x/a/d−x ≤ 3e-15, C/L ≤ 7e-15, RL ≤ 1.2e-8 dB, widths 1e-11.

## Known limits and open items
- Optimum miter reflection unknown; equivalent circuits only for 0 % and 50 %.
- Fit measured only for W/h 0.25–2.75.

## Review history
- (review 2026-11-29) negative-L note said W/H "about 1.1"; the unmitered threshold is 1.44 and the 50 % mitered L also goes negative below 0.32: both notes now computed (WH_LNEG); regression test.
- (review 2026-11-29) frequency validity was f ≤ 14 GHz (Qucs docs); qucsator mscorner.cpp actually checks f·h ≤ 12 MHz·m (verified 2026-11-29): now used (7.5 GHz at h = 1.6 mm); regression test.
- (review 2026-11-29) removed the unsourced claim that the optimum miter reflects less than the 50 % miter.

## Changelog
- 0.1.0 (2026-11-29) — first release: Douville–James optimum miter with cut dimensions, H&J width, KJK bend reflection.
