# Fresnel Zone — design notes

<!-- Read this before changing the calculator. Update it whenever you make a design choice.
     Version: the calculator's `version` in def.ts (SemVer: MAJOR.MINOR.PATCH). -->

**Id:** `rf/fresnel-zone` · **Version:** 0.1.0 · **Files:** `model.ts`, `def.ts`, `diagram.ts`, `theory.ts`, `index.ts`, `tests/calc-fresnel-zone.test.ts`

## Purpose and scope
Radius of the n-th Fresnel zone at an obstacle d₁ from the Tx (and at mid-path), clearance of the straight
ray over the obstacle plus the earth bulge (k-factor), as metres and % of F₁, the single knife-edge loss
J(ν) of ITU-R P.526, and the heights that give a clearance target. Solve for the clearance (analysis), h_t,
h_r or the obstacle height. Default: 5.8 GHz, 10 km, 30/25 m masts, 18 m tree line at 4 km (77 % clear).
Not covered: multiple or rounded obstacles (P.526 §4.2–4.5), spherical-earth diffraction (§3), foliage loss.

## Model and why
- R_n = √(nλd₁d₂/d) (P.526-16 eq. 2). ν = h√((2/λ)(1/d₁ + 1/d₂)) = −√2·c/r₁ (eq. 26).
- J(ν) exact from the Fresnel integrals (eq. 30) with Boersma's series and the coefficients printed in
  P.526-16 §2.7 (eqs. 8–10; the sign of the exponential checked numerically against direct integration).
  The eq. 31 approximation is shown alongside (0 dB for ν ≤ −0.78). Exact is the headline because it is
  right everywhere, including the up-to-1.4 dB gain near 85 % clearance that eq. 31 cannot show.
- Earth bulge and k from `../line-of-sight/model.ts` (shared, imported read-only).

## Deliberate choices — ask before changing
- All heights are above one datum (section note), so site elevation goes into the antenna heights and the
  bulge is added to the obstacle, as on a P.530 path profile (builder, 2026-11-29).
- The clearance field is the analysis result and the target of the height solves (like the path-loss field
  on the FSPL page). Verdict: CLEAR ≥ 60 % (with 1e-7 tolerance so a solved 60 % target is CLEAR),
  PARTLY CLEAR 0–60 %, OBSTRUCTED < 0. The P.530 100 % criterion is in help, theory and an example.
- A negative solved height is NO SOLUTION (the other antenna already over-clears), never written back.
- Kept harness flags: error-after-edit when a typed path length is shorter than the obstacle distance or a
  typed height makes the solved height negative or > 20 km — real conflicts of typed values.
- Diagram: path profile with the zone, dashed 60 % F₁ line, knife edge (red when < 60 %, green when solved),
  clearance dimension; F₁ label placed on the side away from the obstacle (harness overlap, fixed).

## Sources
- ITU-R P.526-16 (11/2025): **verified** from the PDF — eqs. (1)–(3), (6)–(10) with all Boersma
  coefficients, (26)–(31). Eq. (3)'s 550 is √(c/10³) = 547.5 rounded: the test checks the 0.45 % difference.
- Fresnel integral values C(1), S(1), C(2), S(2) (Abramowitz & Stegun table 7.7): from memory, and
  confirmed by the independent Simpson integration in the builder's Python.
- Rappaport, Wireless Communications 2nd ed., ex. 4.8 (λ = 1/3 m, 1 + 1 km, h = 25 m → ν = 2.74, ≈ 22 dB):
  **from memory**; used only as a loose test (ν to 1e-3, J ≈ 21.7 dB).
- ITU-R P.530-19 §2.2.2.1 clearance criteria: **verified** from the PDF (100 % at median k; at k_e 0 % single
  isolated obstacle, 30 % extended obstruction, 60 % tropical > ~30 km).
- No published numeric knife-edge example could be fetched (searched; lecture PDFs had none): Rappaport remains
  the from-memory check, plus J(0) = 6.02 dB exactly and the Python Simpson reference.

## Known limits and open items
- Single sharp edge only; diffraction angle > 0.2 rad and r_n not ≪ d₁, d₂ are warned.

## Review history
- (review 2026-11-29) P.530 criteria "30–60 %" and k = 2/3 attributed to P.530: corrected to §2.2.2.1.
- (review 2026-11-29) solveFor h_t with clr = −60 %: message said the Rx antenna "already clears the obstacle"; now neutral ("even at 0 m the ray passes the obstacle higher than that").
- (review 2026-11-29) knife-900 example showed h_o = 74.9992 m (75 − bulge): now 75 m.
- (builder) Solved heights at the 20 km limit or at 0 m could land a rounding error outside: snapped.

## Changelog
- 0.1.0 (2026-11-29) — first release: Fresnel radius, clearance with earth bulge, knife-edge loss, height solves.
