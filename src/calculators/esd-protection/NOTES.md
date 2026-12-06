# ESD Protection (TVS) — design notes

<!-- Read this before changing the calculator. Update it whenever you make a design choice.
     Version: the calculator's `version` in def.ts (SemVer: MAJOR.MINOR.PATCH). -->

**Id:** `emc/esd-protection` · **Version:** 0.1.0 · **Files:** `model.ts`, `def.ts`, `theory.ts`, `index.ts` (circuit drawing), `tests/calc-esd-protection.test.ts`

## Purpose and scope
Check the ESD protection of one interface against an IEC 61000-4-2 discharge: one clamp in depth (pulse at
the IC, ratings, 8/20 µs energy and surge, capacitance loading) or up to four clamps compared on the same line
and IC, with a series-resistor solve. Replaces `emc/esd-tvs-diode` (one part) and `emc/esd-clamp-selection`
(compare parts). No HBM/CDM/TLP component qualification, no turn-on overshoot, no negative strike.

## Model and why
- IEC 61000-4-2:2008 Annex B contact current (two terms, τ 1.1/2/12/37 ns, 16.6/9.3 A at 4 kV, n 1.8), scaled
  with the test voltage; 30/60 ns counted from the 10 % point. Reproduces Table 3 (3.73 A/kV, 0.81 ns, 2.0 and
  1.0 A/kV). Ideal current source (330 Ω ≫ clamp).
- **One circuit for both views** (builder, 2026-12-05): clamp V₀ + R·I in series with the stub L, in parallel
  with the IC pin behind R_s. The pin either does not conduct (old one-part model: V_IC = V₀ + RI + L di/dt)
  or has its own clamp V_int + R_int·I (old compare model; with L = 0 this is its algebraic split). With both
  L and a conducting pin, the clamp current follows a first-order ODE integrated exactly per step
  (exponential integrator; grid 2.5 ps to 3 ns, 10 ps to 6 ns, 100 ps to 61 ns, 1 ns to 300 ns for energy;
  peaks within 1e−5 of a 2 ps Python reference after the review refinement, 30 ns values within 5e−5).
- Open pin → judge the IC **voltage** against its limit; pin with a clamp → judge the IC **current** against
  the HBM guide V_HBM/1.5 kΩ (indicative: warning only, never a hard fail). The pin choice sets the target
  field (V_IC or I_IC) of every solve; changing it returns to analysis.
- Solves by bisection on the same simulation (monotone targets): test voltage, R_dyn, stub (always whole-pulse
  peak), series resistor (smallest value; 0 Ω if met already). Test voltage capped at 50 kV with a note.
- 8/20 µs: i = I_p (t/τ)³e^(−t/τ)/(27e⁻³), τ = 3.911 µs; rated energy with V rising linearly from V_BR to P_PP/I_PP.
- Capacitance on Z₀/2: loss, f₋₃dB, added rise; budget from loss at f_sig or from an RSS rise-time slow-down.

## Deliberate choices — ask before changing
- Stub inductance and series resistor are shared by both views; the compare view uses the stub too (old
  compare page had none). The one-part view can now also model a pin with its own clamp.
- HBM appears only as the indicative current guide of a clamped pin (old one-part page had none; old compare
  page used it). Spec decision kept: never a hard fail.
- Signal bandwidth is one "signal frequency" (for data, half the bit rate) for both views; interface presets
  fill frequency, Z₀ (half the differential) and working voltage, shared by both views.
- Dropped the old "breakdown within 10 % of the working voltage" warning: leakage is guaranteed at V_RWM,
  and the standoff check covers the real risk.
- One part library for both views (TVS, polymer, steering array + three custom kinds); editing a value of a
  datasheet part turns it into the custom part of the same kind; a custom kind switch carries the onset across
  (absolute ↔ above V_DD). Steering standoff = V_DD + 0.3 V (TPD2E001 abs max).
- Capacitance over budget and leakage over budget are hard fails in the compare table; polymer always warns.
- Default: CAN FD with ESD2CANFD24-Q1, 8 kV contact, 1 nH, open pin, ±58 V transceiver, 30 ns measure →
  PASS (spike above limit). Air discharge uses the contact waveform at the air voltage (upper estimate).
- R_s low-pass warning uses an assumed 3 pF IC input.

## Sources
- IEC 61000-4-2:2008 equation and Table 3 values — from the spec's verified summary; the waveform checked here
  numerically (peak, rise, 30/60 ns) against Table 3.
- 8/20 µs closed form (IEEE C62.41.2 Annex B) — from memory; T1 8.02 µs, T2 19.94 µs checked numerically.
- TI datasheets **verified from the PDF text** (2026-12-05): ESD2CANFD24-Q1 SLVSFW5D (V_RWM 24, V_BR min 25.5,
  R_dyn 0.45, C 2.5 pF, I_LEAK 50 nA, I_PP 3.5 A, P_PP 133 W, ±25 kV/±25 kV, bidirectional; §5.9 Fig. 5-10: 27.3 V
  at 30 ns at +8 kV); TPD1E10B06 SLLSEB1G (5.5, 6, 0.38 worse direction, 12 pF, 100 nA, 6 A, 90 W, 30/30 kV);
  TPD4E05U06 SLVSBO7O (5.5, 6.5, 0.8, 0.5 pF, 10 nA, 2.5 A, 40 W, 12/15 kV, unidirectional); TPD2E001 SLLS684I
  (V_F max 0.95 V at 10 mA, V_CC + 60 V max at 24 A in 8 kV contact, 1.5 pF, 1 nA, 8/15 kV, I/O ≤ V_CC + 0.3 V);
  its R_dyn = 1.2 Ω typical from TI's product-page parametrics (read 2026-12-05), as the other presets use
  typical R; the onset stays at V_F max 0.95 V (no typical value is given).
- Littelfuse PGB1010603: **maker's product page** (150 V typical clamp, 0.06 pF, 24 V DC max, ESD capability
  8 kV, trigger 500 V); the PDF datasheet could not be downloaded (blocked), so the air rating and leakage are
  "not stated" and the 8 kV is taken as contact.
- Shunt-C formulas: circuit theory (Johnson & Graham ch. 4 from memory). HBM 1.5 kΩ (JS-001) from memory.
- Interface rates and impedances from memory.

## Known limits and open items
- No TVS turn-on overshoot, no clamp capacitance in the pulse, no polymer trigger peak (warned), no negative
  strike. IC clamp onset and resistance are illustrative (ICs rarely publish them).

## Review history
- (harness, builder) ◎ on the stub from a 30 ns analysis read the 30 ns answer as a peak target → no solution;
  the stub ◎ now refreshes the target to the present peak, and any measure change returns to analysis.
- (harness, kept medium) test-voltage round trip on a falling-V₃₀ clamp returns the 50 kV cap (noted on the page).
- (harness, kept low) round trips the UI cannot reach (R_s with an open pin, R_dyn in the compare view, the
  stub from a 30 ns state, test voltage where V₃₀ falls with V_ESD because of the stub).
- (phase 2, 2026-12-05) old pages compared at 196 + 224 states and all their examples: IC voltages, currents,
  energies, solves and C budgets agree within 0.08 % (peak sampling); the R_dyn solve differs by up to
  2e−4 Ω absolute near R = 0 (peak sampling). Old compare page shows the typed I_IC target when R_s = 0 over-meets
  it; this page shows the achieved current. Fixed here: the datasheet comparison cited the ESD2CAN24-Q1 curve
  (28 V); the ESD2CANFD24-Q1 curve is §5.9 Fig. 5-10, 27.3 V at 30 ns (the old page had it right).

- (review, 2026-12-05) stub ◎ now reseeds its peak target from any mode (was: only from analysis; "Highest
  contact level" example → ◎ stub errored); Custom TVS from a steering part seeded V_RWM above V₀ ("standoff above
  breakdown") — now V_RWM = 0.85 V₀ when needed; the test-voltage solve scans the whole range (with a zero-R clamp
  and a stub the 30 ns voltage falls as V_ESD rises) and notes where the target is not met; steering drawing now
  follows the model (stub → diode → V_DD rail → rail clamp, lower diode muted) and the drawing shows the clamp
  current and the HBM guide; TPD2E001 R 2.46 → 1.2 Ω (typical); early time step refined (peak was 1.4 % high);
  examples: failing 24 V line and GPIO rise-time / series-R comparison replace USB 3 and the CAN comparison.

## Changelog
- 0.1.0 (2026-12-05) — first release: merged one-part TVS analysis and clamp comparison on one circuit model (clamp + stub ∥ IC pin behind R_s); solves test voltage, R_dyn, stub and series resistor.
