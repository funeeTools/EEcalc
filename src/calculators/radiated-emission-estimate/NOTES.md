# Radiated Emission Estimate — design notes

<!-- Read this before changing the calculator. Update it whenever you make a design choice.
     Version: the calculator's `version` in def.ts (SemVer: MAJOR.MINOR.PATCH). -->

**Id:** `emc/radiated-emission-estimate` · **Version:** 0.1.0 · **Files:** `model.ts`, `def.ts`, `diagram.ts`, `theory.ts`, `index.ts`, `tests/calc-radiated-emission-estimate.test.ts`
Limit tables are shared from `../emi-margin-budget/limits.ts` (read-only import).

## Purpose and scope
Order-of-magnitude design estimate of the radiated field of a board: a differential-mode current loop and a
common-mode cable current, driven by a trapezoidal clock (or one sine), against CISPR 32 / FCC 15.109 at
3 m or 10 m; solves for the largest loop area, loop current, CM current or cable length for a margin.
Not a field solver: no resonant structures, no shielding (see `shielding-effectiveness`), no conducted
emissions (`conducted-emissions-filter`), no measurement budget (`emi-margin-budget`).

## Model and why
- Loop: E = (η₀π/c²)·I·A·f²/r = 1.3169×10⁻¹⁴·I·A·f²/r (small magnetic dipole, maximum in the loop plane). Cable:
  E = (η₀/2c)·I·f·L/r = 6.283×10⁻⁷·I·f·L/r for the **net** CM current (Hertzian dipole). ×2 with ground
  reflection. Both re-derived from Balanis' dipole/loop fields in the Python reference.
- Paul writes the cable field as 1.257×10⁻⁶·I_C·f·L/r with I_C the current **per wire** (I₁ = I_C + I_D,
  net 2I_C); Ott's 4π×10⁻⁷ form (ch. 12) is the net-current monopole over a ground plane. Same physics; the page
  asks for the net current (what a probe reads) and applies ×2 with the toggle, like the loop (Ott's 263×10⁻¹⁶).
- Spectrum: trapezoid envelope 2XD_e·min(1,1/nπD_e)·min(1,1/nπf₀t_r), D_e = min(D,1−D) (tighter, same
  spectrum), or the exact sinc·sinc. Harmonics are converted to rms (÷√2) before comparing with limits.
- Loop and cable fields are added in phase per harmonic (worst case); margin = worst harmonic.

## Deliberate choices — ask before changing
- Net CM current input, free-space constant 6.283×10⁻⁷, ×2 ground toggle (builder, 2026-11-28): avoids the
  per-wire vs net ambiguity between Paul and Ott; the brief's 1.257×10⁻⁶ is the toggle-on value.
- rms harmonics (−3 dB vs peak) — receivers are calibrated in rms of a sine. Other calculators compare the
  peak field; this page is 3 dB lower and says so in the notes. (builder)
- Envelope is the default spectrum (design bound); exact is an option. (builder)
- Clock ≥ 1 MHz (≤ 6000 harmonics) keeps compute < 20 ms; slower switchers use single-frequency mode.
- No cap on electrically long loops/cables: no published correction with stated accuracy was found, so the
  page warns from the frequency where perimeter or length exceeds λ/4 instead of inventing one.
- Solves are closed form (fields linear in I·A and I·L), so round trips are exact. The other maxima are
  shown only in margin (analysis) mode; after a solve they equal the entered values.
- With the margin as unknown the verdict is against the limit (0 dB), not the solved value.
- Features from other calculators: single frequency, max current/area, "all limits" table (worst margin
  under every standard/distance). Their peak-field comparison was not copied (rms is correct).

## Sources
- Paul, *Introduction to EMC* 2e (2006) §3.2, §10.1; Ott, *EMC Engineering* (2009) ch. 12 (equation numbers not verified, so not cited) —
  equation forms **from memory**, constants **verified by derivation** (Balanis dipole/loop) and in tests.
- Paul's 8 µA / 1 m / 30 MHz / FCC B example — from memory; reproduced in the tests.
- FCC §15.109 table — **verified** (eCFR mirror, law.cornell.edu). CISPR 32 radiated 10 m/3 m and >1 GHz
  average — **verified graphically** against TI SSZT671 fig. 3/4; >1 GHz peak (= average + 20 dB) from memory.

## Known limits and open items
- The defaults show the cable > λ/4 warning: any realistic cable is longer than λ/4 somewhere in
  30 MHz – 1 GHz, so the warning is kept rather than hidden by an unrealistically short default cable.
- No near-field correction (r = 3 m is far field above ~16 MHz); no cable resonance model; no
  spread-spectrum; ±6 dB order-of-magnitude accuracy (stated in theory).

## Review history
- Review: margin −5 with the area solved (5 dB over at the worst harmonic) and single-300 → ◎ CM current
  (−1.9 dB) showed PASS. Fixed: verdict FAIL below 0 dB; over-limit warning shown.
- Review: "broadside" for the loop was wrong (a small loop's maximum is in its plane, zero on axis).
- Review: all-limits table used the solved margin as yellow threshold in margin mode; now 0 dB.
- Review: Ott equation numbers dropped (not verified); chapters cited instead.
- Harness: single-300 example → ◎ CM current gave "loop alone uses up the limit" with the loop exactly at
  the target (room 0). Fixed: the answer is 0.
- Harness: solving the area with loop current 0 (or length with CM current 0) was an error. Now any value
  works: the entered value is kept with a warning. Round-trip flags from such states are expected.
- Harness: area unit m² and length unit mil were unreadable after solves (the core reads their leading m
  as milli). Removed: areas in cm²/mm², lengths in m/cm/mm/ft.

## Changelog
- 0.1.0 (2026-11-28) — first release: loop + cable radiation from a clock spectrum vs CISPR 32 / FCC limits, closed-form solves.
- 0.1.1 (2026-11-29) — section notes cut to the few that state a convention or a rule across values (style guide §4).
