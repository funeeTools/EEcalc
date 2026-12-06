# Line of Sight & Fresnel Clearance — design notes

<!-- Read this before changing the calculator. Update it whenever you make a design choice.
     Version: the calculator's `version` in def.ts (SemVer: MAJOR.MINOR.PATCH). -->

**Id:** `rf/radio-path` · **Version:** 0.1.0 · **Files:** `model.ts`, `def.ts`, `diagram.ts`, `theory.ts`, `index.ts`, `tests/calc-radio-path.test.ts`

## Purpose and scope
One radio-path page for a terrestrial or airborne link over a smooth earth with refraction factor k: radio
horizons and line-of-sight distance, ray clearance over one obstacle in % of the first Fresnel radius, and the
single knife-edge loss; solves an antenna height (for a clearance or for a line-of-sight distance) or the highest
obstacle. Replaces `rf/line-of-sight` and `rf/fresnel-zone`. Terrain profiles, several or rounded obstacles,
smooth-earth diffraction (P.526 §3–4), ducting and foliage are out of scope; the path-loss budget is on the
link-budget page (`radioHorizon()` in `model.ts` is exported for its horizon warning).

## Model and why
- Effective earth a_e = k·6371 km; the straight ray between the antenna tops is followed **exactly** on that
  sphere (polar line 1/r = [sin(θ−φ)/r₁ + sin φ/r₂]/sin θ, written without cancellation). Its small-angle
  limit is the parabolic P.530/P.452 profile (bulge x(d−x)/2a_e); the exact form makes the line-of-sight test,
  the smooth-earth clearance and the tangent points agree exactly (parabolic differs by < 0.01 % at 300 km).
- Horizon = ground distance to the tangent point, a_e·atan(√(h(2a_e+h))/a_e); tangent length shown beside it.
- Fresnel radius P.526-16 eq. 2 with ground distances d₁, d₂. v = −√2·c/F₁ (eq. 26); exact J(v) (eq. 30)
  from Fresnel integrals by power series (|x| ≤ 1.5) and the erfc continued fraction (A&S 7.3, NR §6.9), not
  Boersma's fit: machine precision everywhere, and the large-v tail is phase-free. Eq. 31 shown beside it
  (max 0.123 dB off for v > −0.7, tested).
- All solves are closed-form inverses of the same forward geometry (ray equation is linear in 1/r₁).

## Deliberate choices — ask before changing
- **One height convention** (builder, 2026-12-05): all heights (antennas and obstacle) are above one datum, the
  smooth earth surface; a site's ground elevation goes into its height, the page adds the bulge to the obstacle.
  With all sites at the datum this is the old LOS "above local ground" meaning, so both old pages fit. Stated
  in the section note. Antenna and obstacle heights 0–100 km (the old FZ 20 km cap dropped: one range).
- **Path length and d_LOS are ground (great-circle) distances**, so the horizon check compares like with like.
  d_LOS is the sum of the horizon ground distances, not of the tangent lengths (old LOS used tangent lengths;
  0.08 % apart at 10 km height, 0.8 % at 100 km). Tangent lengths are a secondary result.
- **The horizon is now checked on every path** (status BEYOND HORIZON, plus the worst smooth-earth clearance
  along the path in % F₁ with a warning when the bulge enters 60 % F₁ away from the obstacle).
- **Two answer/target fields kept** (spec decisions): clearance c (% F₁) and line-of-sight distance d_LOS are
  both answers in the analysis. Solving h₁/h₂ uses the clearance as target (`h1`, `h2`); clicking ◎ on the green
  d_LOS while a height is solved makes d_LOS the target (`h1los`, `h2los`), ◎ on c switches back ("given as"
  pattern, style guide §5). The highest-obstacle solve always uses the clearance.
- **Required clearance c_req** (lead decision after review, 2026-12-05; old LOS feature restored): an input,
  default 60 % F₁. It sets the verdict (CLEAR ≥ c_req with 1e−9 tolerance, PARTLY CLEAR 0 to c_req, OBSTRUCTED
  < 0, BEYOND HORIZON first), the "highest obstacle for c_req" row, the advice heights, the profile line and the
  knife-edge marker, and it is the target of the highest-obstacle solve. The clearance field c stays the answer
  and the target of the antenna-height solves. P.530 designs check 100 % at k = 4/3.
- **Obstacle position strictly between the antennas** (old FZ rule; old LOS allowed the ends): F₁ is 0 at an
  end, so a percentage clearance does not exist there. Field min 1 mm; x ≥ d is an error (real conflict).
- Path longer than half the effective circumference (only possible for k < 0.5) is an error: the effective
  sphere cannot hold it.
- Clearance field range ±1e13 % so that every analysis answer fits (tiny F₁ at 1 THz, 1 m paths).
- Zone number n (1–20) only changes the reported Fₙ; clearance and v always use F₁.
- Defaults: the old FZ case (5.8 GHz, 10 km, 30/25 m masts, 18 m tree line at 4 km, 77 % clear, CLEAR).
- Solved heights within 1e−9 of 0 or 100 km are snapped onto the limit.
- Harness flags kept: error-after-edit for typed real conflicts (path shorter than the obstacle distance, a typed height that makes the solved one impossible), as in the spec.

## Sources
- ITU-R P.526-16 (11/2025): eq. 2, 26, 30, 31 — equation forms checked here against Fresnel–Kirchhoff theory
  and an independent Python integration; equation numbers from the spec (verified there from the PDF).
- ITU-R P.530-19 §2.2.2.1 clearance criteria — from the spec's verified summary, not re-read here.
- ITU-R P.834 / P.453 (k from the refractivity gradient), Freeman ch. 2 (4.12√h, 3.57√h rules) — **from memory**;
  rules checked numerically in tests.
- Rappaport §4.9 ex. 4.8 (λ = 1/3 m, 1 + 1 km, edge 25 m, ≈ 22 dB) — **from memory**, tested loosely (21.5–22.5 dB).
- A&S Table 7.7 Fresnel integral values — from memory, confirmed by Python Simpson integration.

## Known limits and open items
- Fresnel radius and clearance use ground distances and vertical heights: fine below about 5° elevation (warned).
- No P.526 §3 smooth-earth diffraction beyond the horizon, no rounded/multiple obstacles: only warned.

## Review history
- (builder self-checks, 2026-12-05) fuzz found F₁ = NaN at a profile end rounded a hair past d → radius clamped at 0.

- (phase 2, 2026-12-05) compared with the old pages at 250 + 250 random points and all old examples: horizon
  arcs, tangent lengths, Fresnel radius and J(v) agree to 1e−7 (old Boersma J within 1.2e−7 dB). Differences above
  0.1 % come only from the exact geometry against the old parabolic profile on long or steep paths (up to 1.6 % on
  the highest obstacle at 318 km with a 1.6 km mast); the new values are exact for the effective-earth model
  (independent Cartesian Python agrees to 1e−7). Old LOS "line of sight, k = 1" was a tangent-length sum; here a
  ground distance (0.1 % apart at 10 km height). Added from the old LOS page: highest obstacle for 60 % F₁ as an
  analysis result.

- (review, 2026-12-05) required clearance restored as an input (above); grazing loss "about 6 dB" corrected to
  "at least 6 dB"; diagram labels c and F₁ moved under the ground line, horizon tangents only when the tangent
  point lies within the path.

## Changelog
- 0.1.0 (2026-12-05) — first release: merged line of sight / radio horizon and Fresnel clearance with knife-edge loss; solves antenna heights (for a clearance or a line-of-sight distance) and the highest obstacle.
