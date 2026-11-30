# Optical Sensor Range — design notes

<!-- Read this before changing the calculator. Update it whenever you make a design choice.
     Version: the calculator's `version` in def.ts (SemVer: MAJOR.MINOR.PATCH). -->

**Id:** `sensor/optical-sensor-range` · **Version:** 0.1.1 · **Files:** `model.ts`, `def.ts`, `theory.ts`, `index.ts`, `tests/calc-optical-sensor-range.test.ts`

## Purpose and scope
Link budget of a reflective (LED + photodiode) proximity / presence sensor: emitter radiant intensity and beam angle,
distance, Lambertian target reflectance and size, receiver area, responsivity, optics, field of view, ambient light,
noise → signal photocurrent, SNR, margin, maximum range (and the emitter intensity a range needs). Not covered:
time-of-flight timing, parallax / blind zone at a few cm, cover-glass crosstalk, specular targets, atmosphere. The
receiver amplifier itself is on `photodiode-transimpedance` (its input noise density feeds i_amp here).

## Model and why
cosᵐ beam (m = −ln2/ln cos φ½), flat Lambertian disc square to the axis, emitter and receiver co-located. The exact
integral over the disc (inverse-square and cosine laws at both ends, path d/cos θ) gives
P_r = 2ρA_rI₀(1 − cos^{m+5}α)/((m+5)d²), α = min(atan(D/2d), β): one formula that covers the wall (1/d²) and the small
target (1/d⁴, → ρA_rI₀A_t/(πd⁴)). Rejected: the usual "P_e·ρ·A_r/(πd²)" wall formula alone (wrong for small targets
and for wide beams by (m+1)/(m+5)), and the other calculators' "detection factor √(P·R·ρ)/SF", which is not a range.
Noise: shot of I_s + I_a + I_d plus amplifier i_n, both white over B. SNR criterion solved in closed form (quadratic).

## Deliberate choices — ask before changing
- Safety factor multiplies the required **current** (excess gain), for both criteria. (builder, 2026-11-30)
- Margin M = I_s/(SF·I_req) is a field: an answer in the analysis, the target of the range and intensity solves
  (1 = just detected). The analysis's maximum range and the reflectance table use M = 1. (builder, 2026-11-30)
- Ambient: the scene is assumed to have the target's reflectance and to fill the field of view: P_a = ρE_aA_r sin²β.
  E_a is the in-band irradiance (the user converts sunlight through the filter); the help gives only the 1000 W/m² total.
- Maximum range is searched over 0.1 mm … 10 km; outside it the solve fails with a message (no clamping).
- I_e solve is exact (P_r ∝ I_e, I_req independent of I_e); fails above 10 kW/sr with a specific message.
- Target presets: white 90 % and grey 18 % (the photographic test card sides that sensor data sheets quote).
- The range-by-reflectance table (90/50/18/5 %) replaces the other calculators' "relative factor" table.
- Diagram: beam drawn with a clamped angle (10–70 px half height) and the target scaled against the beam diameter;
  the cone and the sun are on the back layer (decoration, not parts). LED/PD labels sit inside their blocks by design.

## Sources
- Emitters: Vishay TSAL6200 (81010 rev 2.4: 72 mW/sr at 100 mA, 600 mW/sr at 1 A/100 µs, ±17°) and VSLY5850
  (83160 rev 1.2: 600 / 5100 mW/sr, ±3°) — **verified** from the PDFs.
- Receivers: BPW34 (Vishay 81521) and S5971 (Hamamatsu KPIN1025E) — **verified**.
- Radiometry (intensity, radiance, Lambert's law, Φ = πI₀ for a Lambertian source): McCluney, *Introduction to
  Radiometry and Photometry*; Wolfe, *Introduction to Radiometry* — from memory; the disc integral is derived here
  and checked against a brute-force numerical integral in Python.
- No published worked example of a reflective link budget was found (an agent searched Vishay/OSRAM notes); the tests
  use the textbook identities (Φ = πI₀, the 1/d⁴ small-target limit) as the second independent source.

## Known limits and open items
- The cosᵐ fit gives P_e = 27 mW for the TSAL6200 against its 40 mW data-sheet radiant power: real beams have
  side lobes the fit misses. On-axis results are unaffected; wide-angle (wall) returns may be slightly low.
- No parallax: below 2 cm a warning says so. No glossy targets, no tilt.
- Ideas: target tilt angle, emitter–receiver spacing (blind zone), ToF timing jitter → distance noise.

## Review history
- Builder self-check 2026-11-30: the small-angle form of 1 − cos^{m+5}α underflowed to −0 far away, giving
  I_e = −∞ in the solve. Fixed with log1p(−2 sin²(α/2)) and the (m+5)α²/2 limit.
- Harness 2026-11-30: no solved box in the analysis and range/intensity round trips against a fixed margin of 1 →
  added the Margin field M (answer in the analysis, target of the solves), the distance box is solved for 'range';
  removed mil from the distance units (unreadable solved range). Kept: error-after-edit on typed extremes.

- Review WN 2026-11-30: the 10° receiver field of view was not drawn → drawn. Published worked example: still none
  found (Vishay/OSRAM reflective-sensor notes searched once); the tests keep the textbook identities.

## Changelog
- 0.1.1 (2026-11-30) — review fix: the receiver field of view is drawn (dotted cone aimed at the target spot, with
  β); beam and view angles share one compressed scale so their order reads.
- 0.1.0 (2026-11-30) — first release: reflective LED/photodiode link budget, range and intensity solves, SNR or
  current criterion with safety factor, ambient light, range-by-reflectance table.
