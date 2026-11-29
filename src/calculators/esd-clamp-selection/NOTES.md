# ESD Clamp Selection — design notes

<!-- Read this before changing the calculator. Update it whenever you make a design choice.
     Version: the calculator's `version` in def.ts (SemVer: MAJOR.MINOR.PATCH). -->

**Id:** `emc/esd-clamp-selection` · **Version:** 0.1.0 · **Files:** `model.ts`, `def.ts`, `diagram.ts`, `theory.ts`, `index.ts`, `tests/calc-esd-clamp-selection.test.ts`

## Purpose and scope
Compare up to four protection approaches for one interface (TVS, polymer/varistor, steering array to V_DD with
a supply clamp) on IC current, capacitance budget, standoff, leakage and IEC rating, and size the series
resistor that diverts the ESD current from the IC's own clamp. One TVS in depth (waveform, stub spike, 8/20 µs)
is `emc/esd-tvs-diode`, whose IEC waveform (`WAVE`, `LEVELS`) this page imports read-only.

## Model and why
- Generator = current source (330 Ω ≫ any clamp). Line node shared by the external clamp V₀ + R·I and the IC
  branch R_s + (V_int + R_int·I); solved piecewise in closed form (KCL). Evaluated at the first peak and at 30 ns.
- IC current judged against V_HBM / 1500 Ω only as an indicative warning (HBM does not predict IEC robustness,
  Industry Council White Paper 3), at the first peak and at 30 ns.
- C budget: shunt C on a matched line at Z₀/2 — from loss at Nyquist or from rise-time increase (RSS).
- Steering array (TPD2E001): line from V_CC + V_F (0.95 V max) through V_CC + 60 V (max) at 24 A, ±8 kV contact → R = 2.46 Ω.
  The 45 A point is the 15 kV air test and is not used. Standoff = V_DD + 0.3 V (its I/O abs max).
- Polymer: one datasheet clamp point (150 V typ) → constant clamp (R = 0), noted (no trigger overshoot modelled).

## Deliberate choices — ask before changing
- Candidates are a list (1–4) with part presets per approach plus "Custom TVS / polymer-varistor / steering";
  editing a preset value turns it into the custom part of the same kind (sync).
- Solve-for is R_s for a target IC current on the analysed candidate (Brent; I_IC falls monotonically with
  R_s). If the clamp already meets the target, R_s = 0 is the answer, not an error. Next E24 value shown.
- Default target 1 A (≈75 % of a 2 kV-HBM pin's 1.33 A) so the solved design passes with margin.
- No multilayer-varistor preset: no verified ESD clamp data was retrievable (distributor capacitance values
  conflicted, 760 vs 1270 pF; clamp only at 1 A 8/20). The "Custom polymer / varistor" kind covers it.
- IC clamp onset (default V_DD + 0.7 V = 4 V) and resistance (1 Ω) are illustrative: ICs rarely publish them.
- Interface presets set only bit rate, line impedance to ground (half the differential) and working voltage;
  the loss/rise-time allowance is the user's budget (default 0.5 dB at Nyquist), not a standard's number.
- Other calculators compute I = (V_ESD − V_cl)/Z and compare kV ratings only; this page uses the standard's
  current and judges what reaches the IC.

## Sources
- IEC 61000-4-2:2008 waveform (via the TVS page) — **verified**.
- TI TPD4E05U06, TPD1E10B06, ESD2CANFD24-Q1, TPD2E001 (SLLS684I) datasheets — **verified** (PDF text).
- Littelfuse PGB1010603: 24 V DC, 150 V clamp typ, 0.06 pF — distributor parametrics (DigiKey, Mouser), the
  Littelfuse PDF refused automated download; 8 kV contact rating from a search snippet of the datasheet.
- JS-001 HBM 100 pF / 1500 Ω — from memory (standard network, well known).
- Johnson & Graham shunt-C loading; TI SLVA680 (layout guide, series resistor) — from memory.
- Interface impedances/rates (USB 90 Ω, HDMI 100 Ω, CAN 120 Ω; 480 Mb/s, 5 Gb/s, 3.4 Gb/s) — from memory.

## Known limits and open items
- No stub inductance here; no time-domain split (two instants only).
- Polymer trigger overshoot and MLV data missing (see above).
- A TLP-based IC failure current would replace the HBM rule of thumb if the user has it (could be an input).

## Review history
- (review) air test checked the contact rating (15 kV air: TPD4E05U06, TPD2E001, PGB1010603 showed ✗) — separate air ratings now.
- (review) HBM ÷ 1500 Ω was a hard fail and only the first peak was checked — now an indicative warning (Industry Council WP3), IC current also at 30 ns.
- (review) TPD2E001 fit mixed the 8 kV contact and 15 kV air maxima (onset V_CC + 14.3 V was an artefact) — refit on contact-test maxima only.
- (review) polymer judged at its 150 V clamp although its first-ns trigger peak is hundreds of volts — always flagged with a caveat (peak not modelled: no verified value).
- (review) analysed candidate 3/4 selectable with 2 candidates — sync resets it to the last candidate (options are static in the form; a dynamic list needs a core change).
- (harness) Custom TVS from a steering part kept v0 = 0 → error; apply now carries the onset across kinds.
- (harness) CAN example → ◎ R_s with I_IC 0 → error; a 0 A target is now allowed (R_s = 0 when the clamp takes everything).
- (harness, kept medium) round trip "R_s = 0 but state has …": the solve returns the smallest R_s, 0 Ω when the target is over-met (code comment).

## Changelog
- 0.1.0 (2026-11-28) — first release: compare TVS / polymer / steering approaches, C budget, series-R split solve.
- 0.1.1 (2026-11-29) — section notes cut to the few that state a convention or a rule across values (style guide §4).
