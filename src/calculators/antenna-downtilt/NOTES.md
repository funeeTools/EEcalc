# Antenna Downtilt — design notes

<!-- Read this before changing the calculator. Update it whenever you make a design choice.
     Version: the calculator's `version` in def.ts (SemVer: MAJOR.MINOR.PATCH). -->

**Id:** `antenna/antenna-downtilt` · **Version:** 0.1.1 · **Files:** `model.ts`, `def.ts`, `theory.ts`, `index.ts`, `diagram.ts`, `tests/calc-antenna-downtilt.test.ts`

## Purpose and scope
Base-station tilt planning: the tilt that aims the beam peak or the upper −3 dB edge at a target ground distance (or where a given tilt lands), inner/outer −3 dB footprint radii, flat or effective-radius curved earth, electrical/mechanical split, relative signal vs distance from the 3GPP vertical pattern. Not covered: horizontal pattern, real antenna pattern files, terrain, clutter, full path-loss models (only an exponent for a relative curve). Beamwidth ↔ gain and general footprints are on `antenna/antenna-beamwidth`.

## Model and why
- Exact ray geometry over a sphere of radius kR (R = 6371 km). Depression α = atan2((r₁ − r₂) + 2r₂ sin²(γ/2), r₂ sin γ); a ray lands where it first meets the sphere r₂ = kR + h_UE (closed-form quadratic, cancellation-free root). Flat earth uses atan((h_BS − h_UE)/d). Other calculators use the small-angle form atan(Δh/d + d/2kR); the exact form needs no extra inputs.
- Tilt = α(d) (peak aim) or α(d) + θ_3dB/2 (edge aim). Both directions are closed form, so round trips are exact (no numeric inversion needed).
- Vertical pattern A_V(θ) = −min(12((θ − θ_tilt)/θ_3dB)², SLA_V): TR 36.814 Table A.2.1.1-2 (10°, 20 dB) and TR 38.901 Table 7.3-1 (65°, 30 dB) as presets.
- Mechanical tilt off boresight: the beam-peak plane dips by atan(tan β cos φ) (from TR 38.901 eq. 7.1-18 with θ′ = 90°). Results list ±60° and ±90°; adding the electrical tilt to it is a small-angle approximation (stated in theory).

## Deliberate choices — ask before changing
- **Horizon at user height, not the radio LOS, limits the target** (builder, 2026-11-30): beyond kR·acos(r₂/r₁) the depression angle is no longer monotonic in distance (a ray reaches user height nearer first), so tilt → distance would not round-trip. Physically the path to a farther user skims the bulge lower than h_UE. Both distances are shown (user-height horizon and radio LOS ≈ √(2kR)(√h_BS + √h_UE)).
- **Aim and pattern-preset switches re-solve the tilt** for the same target (`apply` sets solveFor = 'tilt'): a changed aim point means a different tilt, and re-aiming is the least surprising result (no red error after a switch in distance mode).
- **Distance-mode failures are errors, not warnings**: if the aimed ray never reaches user height, the distance box has no value (∞ cannot be written), so failReport with the minimum tilt that would work. The outer edge in the results may be "beyond the horizon" (warning) because it is not a solved box.
- Defaults: 30 m mast, 1.5 m UE (3GPP), 1 km cell edge, 36.814 pattern, k = 4/3, edge aim, 4° electrical tilt (rest mechanical), path-loss exponent 3.5 for the graph.
- Graph 1 x axis is logarithmic from ~1/5 of the inner edge to 3× the outer edge, capped at the user-height horizon; the path-loss curve is normalised to its own peak (relative only).
- Diagram: side view with log-compressed distances and exaggerated angles (stated in the drawing); I/P/O ground ticks with values in one line below to avoid label collisions.
- Warnings: uptilt bracket (electrical > total), large mechanical part (> θ_3dB/2 and > 3°, with the ±60° tilt), outer edge not reaching the ground.

## Sources
- 3GPP TR 36.814 V9.2.0, Table A.2.1.1-2 — **verified** (zip fetched from 3gpp.org, equations read from the embedded images): A_V, θ_3dB = 10°, SLA_V = 20 dB, A_H with φ_3dB = 70°, A_m = 25 dB.
- 3GPP TR 38.901 V16.1.0 (ETSI TR 138 901), Table 7.3-1 and §7.1.4 eqs. 7.1-18…20 — **verified** (PDF text).
- ITU-R F.1336-5 Annex 5 (tilted sector patterns) — **verified** that it covers mechanical/electrical tilt (PDF text); its formulas are not used.
- k = 4/3 effective earth (ITU-R P.834) — from memory, standard value; 4.12(√h₁ + √h₂) km radio-horizon rule — from memory, reproduced in a test from √(2kR).

## Self-check (builder, 2026-11-30)
- Independent Python (law-of-cosines elevation, bisection for landing points): 160 random points (80 per solve option), max relative error 1.3e-9 (distances), tilt 3e-14°.
- Tests: 21 incl. 3GPP table values, horizon rule, round trips, each error message, warnings, monotonicity, 330-state fuzz.

## Known limits and open items
- Parabolic pattern without nulls or upper sidelobe suppression; no horizontal pattern or 3-D combination.
- No terrain/clutter; path loss is a single exponent for a relative curve.
- Electrical + mechanical off-boresight combination is approximate.

## Review history
- Review 2026-11-30: double negative in the distance-mode error (“points −3.00° below the horizontal”, solveFor d, tilt 3°, edge aim). Fixed in 0.1.1.

## Changelog
- 0.1.0 (2026-11-30) — first release: tilt for a target (peak or −3 dB edge), footprint radii, curved earth, electrical/mechanical split, 3GPP pattern vs distance.
- 0.1.1 (2026-11-30) — error text: an aimed ray above the horizontal is now described as “… above the horizontal”, not “−3.00° below”.
