# ESD TVS Diode — design notes

<!-- Read this before changing the calculator. Update it whenever you make a design choice.
     Version: the calculator's `version` in def.ts (SemVer: MAJOR.MINOR.PATCH). -->

**Id:** `emc/esd-tvs-diode` · **Version:** 0.1.0 · **Files:** `model.ts`, `def.ts`, `diagram.ts`, `theory.ts`, `index.ts`, `tests/calc-esd-tvs-diode.test.ts`

## Purpose and scope
One TVS analysed in depth against IEC 61000-4-2: the clamped pulse at the IC including the stub inductance,
the ratings (standoff, IEC level, 8/20 µs surge) and the capacitance load on the signal. Choosing between
approaches (TVS vs polymer vs steering array, series-resistor split) is `emc/esd-clamp-selection`; the model
(waveform, WAVE constants) is imported from here by that page.

## Model and why
- Current: IEC 61000-4-2:2008 eq. for Figure 2 (two Heidler terms), scaled linearly with the test voltage.
  Reproduces Table 3 at 4 kV: 14.92 A, t_r 0.811 ns, 8.01 A @30 ns, 4.02 A @60 ns (within the tolerances).
- Clamp: V_BR + R_dyn·I (TLP fit as datasheets quote it), plus L_stub·di/dt for the IC node.
- IC voltage judged "at 30 ns" (datasheet convention, default) or "whole pulse" (peak incl. the spike).
- 8/20 µs energy: i = I_p(t/τ)³e^(3−t/τ)/27, τ = 3.911 µs (T1 8.02 µs, T2 19.94 µs, checked in tests), linear clamp
  from V_BR to P_PP/I_PP. Peak power is shown but not judged (1000× shorter pulse); energy is.
- Capacitance: shunt C on a matched line sees Z₀/2: IL, f_3dB = 1/(πZ₀C), t_r = 2.2·Z₀C/2.

## Deliberate choices — ask before changing
- Air discharge uses the contact waveform at the air voltage (the standard defines no air current): an upper
  estimate, noted on the page (builder, 2026-11-28).
- Pass/fail is against an "IC voltage limit" the user enters (abs max is the safe choice); no TVS keeps a DC
  abs max during IEC, so the page shows both measures and a "PASS (spike above limit)" warn status.
- Solve-for: test voltage (closed form, IC voltage − V_BR ∝ V_ESD), R_dyn and L_stub (Brent). The L_stub solve
  always judges the whole-pulse peak: at 30 ns di/dt < 0 so a longer stub would *lower* V_30 (onSolve sets the
  metric; choosing "at 30 ns" while solving L_stub returns to the analysis).
- Target IC voltage at or below V_BR is an error (the line always rises above breakdown). A target never reached (any level passes) is a capped answer, ≥ 50 kV, with the reason in a note (reviewer, 2026-11-28).
- Other calculators used V_BR = 1.1·V_RWM and a clamp multiplier and HBM 1500 Ω; replaced by datasheet V_BR,
  R_dyn and the standard's waveform. HBM is not offered here (it is a component, not a system, test).
- Default: CAN line with ESD2CANFD24-Q1, 1 nH stub, ±58 V transceiver: passes at 30 ns, spike warns.

## Sources
- IEC 61000-4-2:2008 Ed. 2.0 Tables 1, 3, Figure 2 equation, 150 pF/330 Ω — **verified** (PDF text).
- TI datasheets ESD2CANFD24-Q1, TPD1E10B06 (SLLSEB1G), TPD4E05U06 — **verified** (PDF text). R_dyn: the
  worse direction where two are given (TPD1E10B06 0.38 Ω; TPD4E05U06 0.8 Ω I/O→GND).
- 8/20 t³e^(−t/τ) form (IEEE C62.41.2 Annex B, τ = 3.911 µs) — from memory; T1/T2 **verified numerically**
  against the IEC 61000-4-5 front/duration definitions (virtual-origin form; Ed. 3 redefined duration, few %).
- Johnson & Graham shunt-C loading — from memory.
- ±58 V CAN transceiver bus rating (default limit) — from memory (TI TCAN1042-class parts).

## Known limits and open items
- No turn-on overshoot model (first-ns overshoot of real TVSs); IC branch not modelled here (see clamp selection).
- Datasheet comparison: ESD2CANFD24-Q1 measured 27.3 V @30 ns (+8 kV); the V_BR(min)+R_dyn model gives 32.7 V.
- The voltage trace starts at V_BR at t = 0 (the clamp line), although the line is below V_BR before conduction.

## Review history
- (review) solve test voltage, at 30 ns, R_dyn 0 + L_stub 1 nH, target 40 V: said "no dynamic resistance and no stub inductance"; the cause is the falling current (L·di/dt < 0 at 30 ns). Now a real answer (≥ 50 kV, every level passes) worded by cause; > 50 kV likewise (was NO SOLUTION).
- (review) header said 3.75 A/kV while the equation gives 3.73 A/kV — header now states both; bidirectional parts (ESD2CANFD24-Q1, TPD1E10B06) drawn back-to-back (new `bidir` toggle in the presets).
- (harness) 1 µH stub at 30 ns gave −248 V, refused by the V_IC field's min 0 — min is now −1 MV (a valid answer).
- (harness, kept low) round trip to L_stub from a 30 ns state fails: the L_stub solve judges the peak, a different quantity from the 30 ns target.
- (builder) L_stub solve with the 30 ns measure had no root (V_30 falls with L) — fixed by judging the peak.
- (builder) f_3dB = ∞ with C_j = 0 leaked into a result value — now null, shown as ∞.

## Changelog
- 0.1.0 (2026-11-28) — first release: IEC 61000-4-2 pulse into a TVS with stub inductance, ratings, 8/20 energy, signal loading.
- 0.1.1 (2026-11-29) — section notes cut to the few that state a convention or a rule across values (style guide §4).
