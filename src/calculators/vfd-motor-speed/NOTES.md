# VFD Motor Speed — design notes

<!-- Read this before changing the calculator. Update it whenever you make a design choice.
     Version: the calculator's `version` in def.ts (SemVer: MAJOR.MINOR.PATCH). -->

**Id:** `motor/vfd-motor-speed` · **Version:** 0.1.1 · **Files:** `model.ts`, `def.ts`, `theory.ts`, `diagram.ts`, `index.ts`, `tests/calc-vfd-motor-speed.test.ts`

## Purpose and scope
Steady-state scalar V/f control: motor and output speed at a drive frequency (with load-dependent slip), the frequency for a target output speed, drive voltage with low-speed boost, available continuous and pull-out torque across the constant-torque and field-weakening regions, gearbox/pulley ratio. Not covered: vector control, slip compensation, dynamics, inverter losses, motor heating model.

## Model and why
- Hughes & Drury ch. 7: below base V/f constant → flux constant → the slip **speed** for a torque is the same at every frequency (Δn = Δn_N·T/T_N). Above base V = V_N, flux ∝ f_N/f, slip speed ∝ (f/f_N)², continuous torque T_N·f_N/f, pull-out T_b·(f_N/f)².
- Quadratic (fan/pump) load T ∝ n²: speed found in closed form (positive root of a quadratic).
- Frequency for a target speed: Brent on (0, f_max].
- Rejected: constant slip **percentage** (n = n_s(1 − s_N)), which other calculators use; it is wrong under V/f (40 Hz gives 1164 rpm instead of 1155 rpm for the default motor).

## Deliberate choices — ask before changing
- Solve options: `nOut` (speed from frequency, analysis) and `f` (frequency for a target output speed). Option key `nOut` matches the output-speed field so ◎ works without `solvedWhen`.
- Load torque entered as a share of rated torque (p.u. or %), rated torque from P_N/ω_N.
- Boost: linear V/f line from V_boost (share of V_N) at 0 Hz to V_N at f_N; the boost is assumed to make up the stator drop (flux kept at rated).
- Default motor: 7.5 kW, 400 V, 50 Hz, 4 poles, 1455 rpm — a typical IEC nameplate, not a specific catalogue motor; T_b/T_N = 2.5 and boost 3 % are illustrative inputs (no datasheet behind them).
- Pull-out exceeded or n ≤ 0 → NO SOLUTION with a specific message (no steady operating point).
- Harness: ◎ on f after typing f_max below f is a ◎ error (legitimate, comment in code); typed-number errors left as is.

## Sources
- Hughes & Drury, Electric Motors and Drives 4th ed., ch. 6–7: from memory (constant-flux shift of the torque–speed curve, field weakening, boost, cooling at low speed).
- Chapman 4th ed. §7-9: from memory.
- No published numeric worked example of V/f speed with slip was available; tests use the Python reference and the analytic constant-slip-speed property instead.

## Known limits and open items
- The (f/f_N)² slip growth assumes the linear low-slip region; near pull-out the real slip is larger.
- Low-speed cooling derating is a warning only (no derating curve, as none was sourced).

## Review history
- (review 2026-11-30) T_L 3 p.u. at 40 Hz: pull-out message spoke of field weakening and (f_N/f)²; text now depends on the region.
- (review) ratio 0, T_L 2, f_max 1 kHz, target 3000 rpm refused (n(f) peaks in field weakening); the solve now brackets up to the speed maximum.
- (review) ratio 0 at 1 kHz: slip 60 % with no warning; warning when slip > 3 × rated slip, note when no pull-out limit is applied.
- (review) diagram showed a single-phase source and two diodes; now a three-phase source (one-line “/3”) and a six-pulse bridge, load block reads “Fan” for quadratic loads. DC-bus theory line corrected (√2·V_LL with a capacitor, 1.35·V_LL average without).

## Self-check record (2026-11-30)
Python (bisection for the fan load, written from Hughes & Drury) vs page at 122 random points (61 per option): worst relative error 4e-13. Fuzz 320 states. Harness: 2447 actions; one high flag triaged as legitimate (◎ after impossible typed f_max).

## Changelog
- 0.1.0 (2026-11-30) — first release: V/f speed with slip, field weakening, boost, available torque, gear ratio, frequency for a target speed.
- 0.1.1 (2026-11-30) — review fixes: region-dependent pull-out error, frequency solve on the rising branch, slip-validity warning, three-phase bridge drawing, DC-bus text, illustrative defaults labelled in help.
