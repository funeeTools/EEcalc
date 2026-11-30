# Stepper Motor — design notes

<!-- Read this before changing the calculator. Update it whenever you make a design choice.
     Version: the calculator's `version` in def.ts (SemVer: MAJOR.MINOR.PATCH). -->

**Id:** `motor/stepper-motor` · **Version:** 0.2.0 · **Files:** `model.ts`, `def.ts`, `diagram.ts`, `theory.ts`, `index.ts`, `tests/calc-stepper-motor.test.ts`

## Purpose and scope
Sizing a two-phase stepper on a chopper driver: steps/rev, microstep resolution, rpm ↔ STEP rate ↔ linear speed
(lead screw or belt), the drive-limited torque at speed, and the ramp time / top speed / load / supply voltage that
fit with a safety factor. Also holding vs detent torque, torque per microstep and static lag.
Not covered: resonance and pull-in rate (not predictable from data-sheet values), closed-loop steppers, unipolar
drives, gearboxes (refer the load to the motor shaft by hand; the help texts give the formulas).

## Model and why
- Torque–speed (0.2.0): two-phase PM synchronous machine in d–q, v_d = R·i_d − ω_eL·i_q, v_q = R·i_q + ω_eL·i_d + K_e·ω,
  N_r = 90°/θ_s. Pull-out torque = max K_t·i_q over all current vectors with |i| ≤ √2·I_D and |v| ≤ k_V·V_S: the
  highest point of the intersection of two discs (closed form in `pullout`). An open-loop stepper settles at any load
  angle, so above the corner the best current leads the back-EMF (i_d < 0) and the torque tails off instead of
  stopping at K_e·ω = V_S (reviewer, 2026-11-30).
- k_V = 4/π default (fundamental of a ±V_S square wave, Mohan et al. ch. 8), an input so a sine-PWM drive can use 1.
- K_t = K_e = T_H/(√2·I_R) from the two-phase-on holding torque (= the stepper-FAQ back-EMF estimate, tested).
- Accuracy vs the Minebea 23KY-K040B/K740B 24 V pull-out curves (digitised by the reviewer from the data sheet p. 2):
  within ±15 % from 30 to 1200 rpm, high near standstill/corner, 10–15 % low at the top (test, tolerance 16 %).
- The L·I/V rule (R = 0, no back-EMF, V_S) is kept only as the dashed comparison curve and the "Corner, inductance
  only" row.
- Linear ramp; the worst point is the end of the ramp because T(ω) only falls: T(ω) ≥ SF·(T_L + J·ω/t).
- "Speed at 10 % torque": one rule for every motor, net torque (after detent) = 10 % of T_0 (reviewer, 2026-11-30).
  The pull-out torque tails off as ~1/ω, so a zero-torque or 1 % rule gave 91 000 rpm for the default and jumped
  when T_D went from 0 to 1 mN·m. The graph shows up to 5 × the corner speed.
- Checked range: electrical frequency ≤ 2 kHz (the Minebea comparison ended at 1200 rpm on 100-tooth motors; 2400 rpm
  for 1.8° motors). Beyond it a warning (operating speed) or a warn tone (10 % speed) says the torque is an upper
  bound: iron loss and mid-band resonance are not modelled. Chosen as electrical frequency, not × corner, because
  iron loss scales with it; builder, 2026-11-30.

## Deliberate choices — ask before changing
- Solve options: ramp time (analysis), top speed, load torque, supply voltage. All four make the torque balance
  an equality, so "required torque" always equals the available torque in the results (shown in a group, not a card).
- Speed is entered as rpm, STEP rate or linear speed (speedForm + ◎ pattern like dc-motor's K_t/K_v). ◎ on a
  given speed row solves for the top speed; clicking a computed row makes it the given one.
- A transmission switch moves a linear-speed input to rpm so the motor sees the same speed (harness 2026-11-30).
- Motor preset switch: the 12 V edge example now solves with both NEMA 23 presets (282 / 269 mN·m); the old high
  harness flag was the in-phase model. A preset can still fail for a load it cannot carry (comment in def).
- Supply-voltage solve (log bisection; the voltage disc only grows with V_S) returns the minimum voltage; below the corner any higher voltage gives the same torque, so
  harness round-trip vS flags from such states are expected (comment in def). A 1e-9 tolerance accepts a
  requirement equal to the low-speed torque (state reached by solving the top speed first).
- Drive current is rms per phase (sine microstepping); I_D = I_R gives T_0 = T_H and the full-step heating.
- Detent torque is a constant running loss (step-motor basics guide). 0 for the 17HS19 (not on its drawing).
- Safety factor default 2; the theory says "about 1.5–2" from sizing guides (not verified to a specific document).
- The required-torque curve is cut at 1.25 × the low-speed torque so it does not squash the plot.
- Defaults: 3D-printer belt axis (17HS19-2004S1, 24 V, 1/16, GT2 20T, 150 mm/s, 0.5 kg, 3000 mm/s² → 50 ms).

## Sources
- STEPPERONLINE 17HS19-2004S1 drawing A0842 rev 0 (2025-01-08): 1.8°, 2.00 A, 1.60 Ω, 3.00 mH, 0.59 N·m,
  82 g·cm² — **verified** (PDF text). Its user manual says 1.4 Ω; the drawing value is used.
- Minebea 23KY-K data sheet: 23KY-K040B and 23KY-K740B (0.9°, 2.8 A, R, holding, L, rotor inertia 200/360 g·cm²,
  detent) — **verified** (PDF table); p. 2 pull-out curves at 24 V used for the accuracy test. Holding torque
  assumed two-phase-on (sheet does not say).
- Geckodrive "Step Motor Basics" (corner speed, constant power above it, detent as a loss, sinusoidal restoring
  torque) — **verified** (text). It gives no corner formula.
- Stepper FAQ back-EMF estimate (√2·π·T_H·rps/I) — via a search excerpt, **not opened**.
- D. W. Jones, Control of Stepping Motors — **verified** for definitions (no equations used from it).
- A. Hughes, Electric Motors and Drives, 3rd ed. (2006; Drury co-authors the 4th, 2013), ch. 9 — **from memory**.
- Mohan, Undeland & Robbins, Power Electronics, 3rd ed., ch. 8 (square-wave fundamental 4/π) — **from memory**.

## Known limits and open items
- Iron losses, decay mode and mid-band resonance are not modelled (the 10–15 % shortfall at high speed).
- At standstill the model allows k_V·V_S/R; a real chopper's dc limit is V_S/R (matters only when V_S < Î·R·π/4).
- Inductance falls at rated current (saturation); the 1 kHz data-sheet value is used as is.
- No published worked example of the corner equation was found; the Python script is the second source.

## Review history
- (builder) Transmission switch with a linear-speed input asked 1125 rpm of the motor → now keeps rpm.
- (builder) Supply solve after a top-speed solve failed on rounding (413 mN·m needed of 413 mN·m) → tolerance.

- (review 2026-11-30) Current held in phase with the back-EMF: torque 0 at K_e·ω = V_S (864 rpm K040B at 24 V);
  −15…−76 % vs the Minebea curve → best-load-angle model with k_V; 17HS19 at 1500 rpm, 24 V now 250 mN·m.
- (review) Preset rotor inertias were 300/480 g·cm²; data sheet 200/360 (23KY-K040B/K740B) → fixed, test.
- (review) No-torque errors quoted T_0 − T_D, not the torque the supply allows, and could show negative torque
  (supply 1.5 V, load 0.15 N·m: now "249 mN·m"; 5000 rpm with detent: "no torque left") → tests.
- (review) Microstep sketch drew I_A and I_B on one baseline → separate baselines.
- (review) Citation "Hughes & Drury, 3rd ed." → Hughes 3rd ed. (Drury from the 4th).
- (review 2026-11-30) "No-load top speed" (1 % of T_0 without detent, zero with detent) gave 91 101 rpm for the
  default and jumped with T_D → 10 % rule, checked-range warning, tests.

## Changelog
- 0.1.0 (2026-11-30) — first release: steps, resolution, STEP rate, voltage-limited torque–speed, ramp sizing.
- 0.2.0 (2026-11-30) — best-load-angle pull-out model with voltage factor k_V = 4/π; Minebea curve test; 23KY-K rotor
  inertias 200/360 g·cm²; error texts quote the real torque; I_A/I_B sketch on separate baselines; graph range;
  speed at 10 % torque replaces the no-load top speed, warning beyond the checked range (f_e > 2 kHz).
