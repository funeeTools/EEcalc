# Conducted Emissions Filter — design notes

<!-- Read this before changing the calculator. Update it whenever you make a design choice.
     Version: the calculator's `version` in def.ts (SemVer: MAJOR.MINOR.PATCH). -->

**Id:** `emc/conducted-emissions-filter` · **Version:** 0.1.0 · **Files:** `model.ts`, `def.ts`, `diagram.ts`, `theory.ts`, `index.ts`, `tests/calc-conducted-emissions-filter.test.ts`
Limit tables are shared from `../emi-margin-budget/limits.ts` (read-only import).

## Purpose and scope
From a switcher's waveforms, estimate its DM and CM conducted noise at the LISN, compare with a standard's
limit, give the attenuation and LC corner needed per mode, and size a two-stage mains filter (CM choke +
Y caps, X cap + DM inductance) for a margin, with the Y-cap leakage check. Distinct from the generic
LC filter pages (`emi-filter-lc`, `differential-mode-filter`, `power-supply-ripple-filter`): this page
starts from the noise source and a standard; those start from an attenuation target.

## Model and why
- DM: harmonic current source (pulsed trapezoid, or triangular ripple) across C_in (ESR, ESL); network
  C_Y/2 ∥ C_in — 2·L_DM — C_X ∥ 2·Z_LISN; each LISN reads half the line-to-line voltage.
- CM: switch-node trapezoid through C_p into 2·C_Y (ESL/2) — choke (L_CM ∥ C_w ∥ R_p) — Z_LISN/2.
- LISN 50 Ω ∥ (50 µH + 5 Ω) (CISPR 16, CISPR 11/32/FCC) or ∥ 5 µH (CISPR 25 AN); coupling cap omitted. Solved as a two-node ladder per
  harmonic: V_b = I / (Z_s·Y_a·Y_b + Y_a + Y_b). Python reference uses full nodal analysis (2×2 solve).
- Harmonics rms (c_n/√2); envelope default. Narrowband harmonics read the same on peak, QP and AV, and
  all three limits apply, so the lowest (governing) limit is used (reviewer, 2026-11-28).
- Corner rule f_c = min f_n·10^(−A_n/40), L·C = 1/(2πf_c)² (TI AN-2162 eq. 5) shown as a starting point.

## Deliberate choices — ask before changing
- DM and CM designed separately (builder, 2026-11-28): a CM-part solve targets the CM margin, a DM-part
  solve the DM margin; the analysis option (margin) shows min(DM, CM). The in-phase sum is a secondary
  result + warning. Consequence: harness round-trip flags between a CM and a DM unknown are expected when
  the other mode is not exactly at the target (the target is not an input of that mode).
- Solve = smallest part value meeting the margin: 84-point log scan over the part's whole range, first
  crossing from below, refined with Brent. "All larger values work" was rejected: a larger choke can be
  worse again (its self-resonance moves down), which hid real answers. 0 when no part is needed.
- L_DM/2 is **not** added to the CM path (conservative): separate DM inductors without their own C_w
  formed a spurious lossless series resonance with the choke's C_w (found while choosing defaults).
- Choke loss R_p (default 20 kΩ ≈ peak |Z| of a 10 mH ferrite choke) is a user parameter, not a fit.
- Leakage = 2πf·V·(2C_Y): both Y caps from line to earth (open-neutral worst case). Presets IEC 60950-1
  3.5 / 0.75 mA and IEC 60601-1 0.1 mA; no Class II preset (no PE in that topology).
- Bridge rectifier assumed always conducting (worst case). f_sw ≥ 20 kHz keeps compute < 35 ms.
- Spectrum axis floored at 0 dBµV (receiver noise floor). With the margin as unknown the verdict is
  against 0 dB.
- Defaults: 65 W flyback, 65 kHz, 400 V drain swing, 50 ns, 20 pF tab, 47 µF/1 Ω bulk, 10 mH + 2 × 4.7 nF,
  470 nF X cap; L_DM solved (≈ 218 µH, i.e. a separate DM choke or a high-leakage CM choke).
- Departure from other calculators: they size one LC from a typed attenuation; this page derives the
  attenuation from the source and standard. Their E-series snapping kept (E6/E12/E24, next value up).
- Compared with AN-2162, the LISN reading is 9 dB lower than its "ripple in dBµV" (half per LISN, rms).

## Sources
- Paul 2e ch. 3/6, Ott 2009 ch. 14 — structure from memory; equations re-derived in the Python reference.
- TI AN-2162 (SNVA489C) — **verified** (PDF): eq. 3 ripple estimate and eq. 5 corner rule, example 1 in tests.
- Limit tables: see `emi-margin-budget/NOTES.md`. IEC 60950-1 touch-current limits — verified via a
  secondary source (CUI/DigiKey tutorial); IEC 60601-1 0.1 mA from memory.

## Known limits and open items
- No diode-bridge conduction-angle model; no transformer interwinding (primary–secondary Y cap) path;
  real chokes and capacitors above a few MHz follow their measured |Z|, not L–C–R.
- CISPR 25 mobile-service bands missing (see budget NOTES).

## Review history
- Review: sized to the chosen detector (peak) although every detector's limit applies; auto-buck example
  (CISPR 25 cl. 5, peak) gave L_DM = 176 nH, −8.3 dB against average. Fixed: the detector select is gone,
  every harmonic is judged against the governing (lowest) limit, shown as "Governing limit".
- Review: design margin −5 dB, solve L_DM → green PASS while DM was 5 dB over. Fixed: verdict is FAIL
  below 0 dB whatever the target.
- Review: Class II example put Y caps and C_p to protective earth. Replaced by a medical Class I example;
  Class II preset removed (its primary→secondary Y cap is not modelled).
- Review §5a: CISPR 11 → 25 → 11 left the supply on DC (leakage check gone). Std select now sets AC/DC
  both ways.
- Review: LISN had no 5 Ω (now 50 µH + 5 Ω; coupling cap omitted, stated); CISPR 25 mobile bands and the
  120 kHz bandwidth summing harmonics now warned; error texts ("give", 1-decimal target, no −0.0 dB);
  diagram: LISN earthed, Y caps over the leakage limit drawn red.
- Harness: pulse current 0 (or switch-node swing 0) while solving a part of that mode was an error. Now
  the part solves to 0 (none needed).
- Builder: L_DM/2 in the CM path made a lossless notch with C_w (see Deliberate choices).

## Changelog
- 0.1.0 (2026-11-28) — first release: switcher DM/CM noise vs CISPR/FCC limits, two-stage filter sizing, Y-cap leakage.
- 0.1.1 (2026-11-29) — section notes cut to the few that state a convention or a rule across values (style guide §4).
