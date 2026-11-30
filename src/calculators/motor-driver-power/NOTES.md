# Motor Driver Power — design notes

<!-- Read this before changing the calculator. Update it whenever you make a design choice.
     Version: the calculator's `version` in def.ts (SemVer: MAJOR.MINOR.PATCH). -->

**Id:** `motor/motor-driver-power` · **Version:** 0.1.1 · **Files:** `model.ts`, `def.ts`, `theory.ts`, `index.ts` (drawing), `tests/calc-motor-driver-power.test.ts`; the bridge model, presets and inputs are imported from `../h-bridge-selection/` (`model.ts`, `bridge-fields.ts`).

## Purpose and scope
Power dissipated in a motor driver IC or a discrete H-bridge at one operating point, the junction temperature, the
largest motor current for a T_J limit and the largest θ_JA (board) for it; slow against fast decay. Choosing a driver
for a motor (stall current, voltage rating, pass/fail table) is the h-bridge-selection page.

## Model and why
- Operating point from the mean motor voltage: slow D = V_mot/V_M, fast D = (1 + V_mot/V_M)/2; ripple of the R–L
  winding under a square wave of height V_M (slow) or 2V_M (fast), exact periodic steady state
  (V_step/R)(1 − e^(−Dx))(1 − e^(−(1−D)x))/(1 − e^(−x)), x = R/(L f), → small-ripple form for x → 0 (Mohan ch. 7);
  I_rms² = I² + ⟨ĩ²⟩ from the closed-form integral of the two exponential segments (→ ΔI²/12 for x → 0, → ΔI²/4
  for x → ∞). R_M must be > 0 (bounds the ripple).
- Per-switch losses and T_J: shared model (see h-bridge-selection NOTES). Slow decay: HS-A switches, LS-A
  recirculates, LS-B stays on; fast decay: HS-A and LS-B switch, LS-A and HS-B carry the off-time current →
  twice the switching and dead-time loss, double ripple. Reproduces TI SLVA504A §2.1.2 exactly (0.474 + 0.135 W) and
  the DRV8874 data-sheet example (0.194 W, 92 °C).
- iM and θ_JA solves by Brent on the same model (T_J monotonic in both).

## Deliberate choices — ask before changing
- The motor voltage, not the duty, is the input: it keeps the same motor operating point when the decay mode
  changes, so the slow/fast comparison is fair (builder, 2026-11-30).
- Switch drops neglected in D; valley current clamped at 0 for the turn-on loss (as mosfet-dissipation).
- Fast decay modelled with synchronous rectification (opposite diagonal on); diode-only (coast) decay not modelled.
- θ_JA solve range 0.1–1000 °C/W (the field's range); "any board will do" above 1000 °C/W is reported as an error.
- The thermal drawing is `thermalLadder` with one θ_JA step (per FET for a discrete bridge, hottest FET's loss).
- R_on tempco presets: see h-bridge-selection NOTES. SLVA504A states R_ON roughly doubles from 25 to 150 °C
  (≈0.8 %/°C) — quoted in the theory as a rule of thumb for custom parts.

## Sources
- TI SLVA504A, "Calculating power dissipation for a H-bridge or half bridge driver" (verified, PDF read): eq. 1–3,
  tables 2-1/2-2 and the H-bridge examples (100 mΩ, 1 A, 13.5 V, 50 %, 20 kHz, 13.5 V/µs, 1 V, 100 ns, 10 mA).
- TI DRV8874 SLVSF66A §8.2.1.2.2 (verified): P_VM, P_SW, P_RDS, T_J example.
- Mohan, Undeland & Robbins, Power Electronics 3e (from memory): ripple of the step-down and full bridge.
- TI SLUA618A via ../mosfet-dissipation (discrete gate-charge switching).

## Known limits and open items
- No current-regulation (chopping) mode: the operating point is a steady PWM duty.
- No transient thermal impedance (start-up pulses); no body-diode reverse recovery for ICs; LDO output loads of some
  drivers (SLVA504A P_LDO) not included.
- Python cross-check covers all three solve options (≥ 46 random points each, max rel. error ≈ 4e-14).

## Review history
- 2026-11-30 review: small-ripple ΔI unbounded (L 1 µH, 20 kHz, 24 V: 300 A p-p, then runaway) → exact first-order R–L ripple with a new winding-resistance input (bounded by V/R), warning when L/R < T.
- 2026-11-30 re-verify: I_rms still used the triangle ΔI²/12 with the exact ripple (L 1 µH, x = 100: I_rms 3.47 A vs 6.07 A, conduction 2.8× low) → closed-form RMS of the exponential segments; R_M = 0 (unbounded small-ripple) now refused.
- 2026-11-30 review: SLVA504A example omits the app note's 0.0425 W LDO load → said in the example label.
- 2026-11-30 review: "already reaches runaway" wording in the iM zero-current error → own sentence.
- 2026-11-30 review: shared-model fixes (separate R_HS/R_LS, DRV8833 PWM, L298 I_q, two-bridge note, solve kept) — see h-bridge-selection.

## Changelog
- 0.1.0 (2026-11-30) — first release: per-switch losses for slow/fast decay, T_J, max current and θ_JA solves, loss bars + thermal ladder drawing.
- 0.1.1 (2026-11-30) — review fixes: exact R–L ripple and its exact RMS, with winding resistance R_M (state key rM), R_HS + R_LS result, SLVA504A label, runaway wording, shared-model fixes.
