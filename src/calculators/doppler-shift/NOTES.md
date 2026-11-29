# Doppler Shift — design notes

<!-- Read this before changing the calculator. Update it whenever you make a design choice.
     Version: the calculator's `version` in def.ts (SemVer: MAJOR.MINOR.PATCH). -->

**Id:** `rf/doppler-shift` · **Version:** 0.1.0 · **Files:** `model.ts`, `def.ts`, `diagram.ts`, `theory.ts`, `index.ts`, `tests/calc-doppler-shift.test.ts`

## Purpose and scope
First-order Doppler shift of a monostatic radar echo (2v f cos θ/c) or a one-way link (v f cos θ/c);
solve the shift (analysis), the speed, the carrier frequency or the angle. Speed in m/s, km/h, mph, kn,
km/s (and mm/s, µm/s for tiny solved speeds). A satellite-pass mode computes θ from orbit altitude and
elevation (cos θ = R cos ε/(R + h)) and shows the horizon shift, the zenith shift rate and the circular-orbit
speed. The exact special-relativistic shift and the second-order term are always shown as a check.
Default: K-band traffic radar 24.125 GHz, 100 km/h, 10° to the road. Not covered: PRF aliasing / blind
speeds (theory note only), moving radar platforms, earth rotation on a pass, GNSS-grade modelling.

## Model and why
- Skolnik 3rd ed. §3.1 (f_d = 2v_r/λ); one-way = half. Sign: + closing.
- Exact: radar f(1+βcosθ)/(1−βcosθ) (γ cancels for a monostatic reflection); link: moving transmitter
  f/(γ(1−βcosθ)), or moving receiver γ f(1+βcosθ) (select "Moving end", link mode only).
  Computed without cancellation (γ − 1 = β²/(√(1−β²)(1+√(1−β²)))).
- Pass geometry from the sine rule (Ali et al. 1998 with ω_E = 0); μ = 3.986004418e14 (WGS 84).

## Deliberate choices — ask before changing
- Speed is a magnitude (≥ 0); direction comes from θ (0–180°). A shift whose sign disagrees with θ is NO
  SOLUTION with the fix "use 180° − θ", rather than a negative speed (builder, 2026-11-29).
- Solves use the first-order formula (the headline), so a solved value round-trips exactly; the relativistic
  value is a check. The "negligible" note below 0.1 Hz, else a note that GNSS-class work also models it (and
  the gravitational shift of the same order).
- Switching to a satellite pass while solving θ moves the unknown to f_d (θ is computed there).
- Kept harness flags: error-after-edit for typed shifts that the speed cannot produce or whose sign disagrees
  with θ; a round trip of θ ≈ 0° giving 1e-6° (acos is ill-conditioned there); "unreadable" solved speeds in
  km/h or mph above 10⁶ (those units have no prefixes; km/s shows them) — all from absurd typed shifts.
- Diagram: station, line of sight, target (satellite on a pass, over an earth arc with horizon and ε), velocity
  at θ, radial component v cos θ in the solved colour, labels in the form's speed unit.

## Sources
- Skolnik, Introduction to Radar Systems 3rd ed. §3.1 and the 1.03 v[kt]/λ[m] rule: from memory (rule checked
  numerically). Richards ch. 2, Jackson ch. 11 (relativistic Doppler): from memory, standard results.
- Ali, Al-Dhahir, Hershey, IEEE Trans. Commun. 46(3) 1998: from memory; the cos θ relation was derived
  here from the triangle and verified numerically (Python).
- WGS 84 μ: from memory (standard constant).

## Known limits and open items
- No earth rotation on a pass (note says ±0.46 km/s × cos latitude). No PRF / ambiguity outputs.

## Review history
- (review 2026-11-29) Zenith shift rate used the flat fly-by K f v²/(c h); circular orbit needs × R/(R + h) (leo-pass 152.6 → 140.5 Hz/s, 4× at GNSS height). Test against a numeric 2nd derivative of the range.
- (review 2026-11-29) Pass mode at ε = 90° (solve v/f) named the hidden angle field: now names the elevation.
- (review 2026-11-29) Diagram: v_r arrow was off the dashed line of sight (line started at an offset point); θ label cut by the arc at 180°; v_r text on the v arrow (moved to the header); station always "Rx" in link mode — now a Moving end select (Tx/Rx) labels both ends by role.
- (review 2026-11-29) Exact one-way shift always assumed a moving transmitter: moving receiver γ f (1 + β cos θ) added.
- (builder) Solved f_d of a slow target at 1 kHz read "0.0001825 Hz": mHz/µHz/nHz units added.
- (builder) Wave hint overlapped v_r on a pass: moved under the frequency label.

## Changelog
- 0.1.0 (2026-11-29) — first release: radar and one-way Doppler, satellite pass, relativistic check, four solves.
