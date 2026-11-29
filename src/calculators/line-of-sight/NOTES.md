# Line of Sight — design notes

<!-- Read this before changing the calculator. Update it whenever you make a design choice.
     Version: the calculator's `version` in def.ts (SemVer: MAJOR.MINOR.PATCH). -->

**Id:** `rf/line-of-sight` · **Version:** 0.1.0 · **Files:** `model.ts`, `def.ts`, `diagram.ts`, `theory.ts`, `index.ts`, `tests/calc-line-of-sight.test.ts`

## Purpose and scope
Radio horizon of two antennas over a smooth earth with a k-factor, the line-of-sight distance (sum of the
horizons, also at k = 1), the antenna height needed for a distance, and at a chosen point of the path the
earth bulge, the ray height above the ground, the first Fresnel radius and the highest obstacle that keeps a
clearance share p. Solve for d_LOS (analysis), h₁ or h₂. Default: 5.8 GHz hop, 40 m and 15 m masts, 25 km.
Not covered: terrain profiles, ducting, diffraction loss (the Fresnel Zone page has the knife-edge loss and
the height for a clearance over a known obstacle; the theory links to it).

## Model and why
- Exact tangent length √(2a_e h + h²) over a sphere of radius a_e = k·6371 km (ITU-R P.526-16 eq. 44 note;
  8500 km basis in §1). The common √(2a_e h) differs by h/(4a_e) relative (0.03 % at 10 km): the exact form
  costs nothing and keeps the inverse exact: h = d²/(√(a_e² + d²) + a_e) (no cancellation).
- Bulge d₁d₂/(2a_e), the parabolic form used in P.530/P.452 profiles; ray height linear between the masts;
  F₁ = √(λd₁d₂/d) from P.526 eq. 2. Clearance p is in % of F₁.
- `model.ts` is the shared earth/Fresnel geometry: `fresnel-zone/model.ts` imports it (one direction only).

## Deliberate choices — ask before changing
- d_LOS is a field (target when solving a height); the path length d is a separate input checked against it
  (status LINE OF SIGHT / LOW CLEARANCE / BEYOND HORIZON). Other calculators solve h₁ also for an obstacle
  target; here that lives on the Fresnel Zone page to avoid two targets for one unknown (builder, 2026-11-29).
- Heights are above the local ground under each antenna (smooth earth), limited to 0–100 km.
- k presets 4/3, 1, 2/3 + custom (sync switches to Custom); k limited to 0.1–100 with a limitNote on ducting.
- Kept harness flags: error-after-edit when a typed path length is shorter than the point, or a typed height
  or distance makes the solved height impossible (antenna alone already reaches the target, > 100 km). These
  are real conflicts of typed values. Low "unreadable" flags come from units the harness picks (1.09e9 Hz).
- Diagram: parabolic earth (−u²/2a_e about mid-path) with separate x/y scales; the tangents touch √(2a_e h)
  away, consistent with the results. Rays beyond the drawing edge are clipped with an arrow in the label.

## Sources
- ITU-R P.526-16 (11/2025): **verified** from the PDF (§1 8500 km, eq. 2, eq. 44 note a_e = k × 6371 km).
- ITU-R P.530-19 (09/2025) §2.2.2.1: **verified** from the PDF — 1.0 F₁ at median k (4/3 if unknown); at k_e
  (99.9 % worst month, Fig. 2 / eq. 4 by path length) 0 % for a single isolated obstacle, 30 % for an extended
  obstruction (temperate), 60 % for tropical paths > ~30 km. k = 2/3 is only an example preset.
- P.453/P.834 k = 157/(157 + dN/dh), the 4.12 √h / 3.57 √h rules and Freeman's book: from memory (the rules
  are checked numerically in the tests).

## Known limits and open items
- No exponential atmosphere for aircraft (a warning says the truth lies between k = 1 and the chosen k).
- Steep paths (> 5°) only warned; no exact slant geometry.

## Review history
- (review 2026-11-29) P.530 criteria were given as "30–60 %" and k ≈ 2/3 "from P.530": corrected to the verified §2.2.2.1 rules.
- (review 2026-11-29) Horizons are slant tangent lengths, not ground arcs (0.8 % at 100 km): labelled, ground-arc d_LOS added.
- (builder) A height solved for a target typed at the 100 km limit came out 1e-10 above it: snapped.

## Changelog
- 0.1.0 (2026-11-29) — first release: radio horizon, line-of-sight distance, height for a distance, bulge and Fresnel clearance at a point.
