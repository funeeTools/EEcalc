# Motor Inrush Current — design notes

**Id:** `motor/motor-inrush-current` · **Version:** 0.1.1 · **Files:** `model.ts`, `def.ts`, `theory.ts`, `diagram.ts`, `index.ts`, `tests/calc-motor-inrush-current.test.ts`

## Purpose and scope
Switch-on current of motors: AC induction locked-rotor current (ratio or code letter), the worst-case asymmetrical
first peak, NEC 430.52 maximum fuse/breaker ratings; brushed DC start with a voltage ramp (peak current, or the ramp
for a peak limit). Not covered: capacitor / hot-plug inrush (`power/inrush-overshoot`, linked from the theory),
run-up time and reduced-voltage starters (`motor/motor-starting-torque`), transformer magnetising inrush.

## Model and why
- AC first peak: series R–L switching transient, maximised numerically over the closing angle (grid + golden search).
  Chosen over the IEC 60909 κ fit (1.02 + 0.98e^(−3R/X)) because that fit could not be verified and the exact
  transient is simple; κ → 2 as X/R → ∞ matches the DOE "up to 2.8 × I_LR".
- Code-letter table and I_LR formula imported from `motor-starting-torque/model.ts`.
- DC: the motor is linear, so each step uses the exact propagator e^{Ah} (own 2×2 expm, complex eigenvalues allowed) with the mid-step input; stable for stiff motors (the fuzz found K 8 N·m/A with J 2.4e-6 kg·m² blowing up an explicit RK4). Steps min(τ_e, τ_m, t_r)/40, at most 20 000; run to t_r + 10·max(τ).
  falls monotonically with t_r; bracket grown from the ramp estimate J·V/(K²(I − I_load)).

## Deliberate choices — ask before changing
- Only the NEC columns verified from a fetched source are shown (non-time-delay fuse, time-delay fuse, inverse-time
  breaker). The instantaneous-trip column (800/1100 %) is left out on purpose (unverified) and the table note says so.
- AC is three-phase only (the code-letter formula with √3). The AC page has one solve option (analysis); the DC-only
  "ramp time" option is reset by the motor-type select and by `sync`.
- The worst single phase is reported (needs worst point-on-wave closure); a note says three poles cannot all hit it.
- Locked-rotor PF default 0.35 (15 kW class); warning above 0.6 (implausible for an induction motor).
- DC load cannot drive the shaft backwards (breakaway model); ideal supply (no source impedance).
- Defaults: 15 kW 400 V motor as on the starting-torque page; DC 24 V, 0.1 Ω, 80 µH, K 0.05 N·m/A, 2e-4 kg·m².

## Sources
- DOE Motor Systems Tip Sheet #6 (2012), "up to 2.8 times the RMS locked rotor current", no standard limits the peak:
  **verified** (fetched PDF 2026-11-30).
- NEC Table 430.52(C)(1) percentages: **verified** from EEPower (L. Mari, 2024) for the three columns shown; 2023
  renumbering verified from EC&M (Mike Holt, 2023). Code letters: see `motor-starting-torque/NOTES.md`.
- RL switching transient and DC motor equations: textbook results (Chapman, Hughes & Drury), from memory.

## Known limits and open items
- No source impedance (a weak supply lowers both the peak and the steady inrush); no rotor-flux transient beyond R–L.
- The DC soft start is a voltage ramp, not a current-limit chopper.

## Review history
- 2026-11-30 review: Code-letter top used the next letter's lower bound (G → 6.30) — now 6.29; V worded as the open band's bottom.

## Changelog
- 0.1.0 (2026-11-30) — first release: AC locked-rotor current and first peak, NEC 430.52 device maxima, DC ramp start.
- 0.1.1 (2026-11-30) — code-letter top value and V wording (review).
