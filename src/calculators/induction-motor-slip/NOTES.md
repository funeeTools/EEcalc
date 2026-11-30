# Induction Motor Slip — design notes

<!-- Read this before changing the calculator. Update it whenever you make a design choice.
     Version: the calculator's `version` in def.ts (SemVer: MAJOR.MINOR.PATCH). -->

**Id:** `motor/induction-motor-slip` · **Version:** 0.1.1 · **Files:** `model.ts`, `def.ts`, `theory.ts`, `diagram.ts`, `index.ts`, `tests/calc-induction-motor-slip.test.ts`

## Purpose and scope
Synchronous speed, slip, rotor frequency from nameplate data; with the per-phase equivalent circuit also the torque–speed curve, breakdown and starting torque, currents, power flow, and the speed for a load torque.
`model.ts` is the **shared induction-machine model** for `vfd-motor-speed`, `steinmetz-connection` and `rotary-phase-converter` (synchronous speed, equivalent circuit, Thevenin torque, and the single-phase-fed symmetrical-component solver). Not covered: transients, double-cage/deep-bar rotors, saturation, NEMA design classes.

## Model and why
- n_s = 120f/p, s = (n_s − n)/n_s, f_r = s·f. IEEE-recommended circuit (R₁ + jX₁, jX_M, R₂/s + jX₂), exact Thevenin for torque, s_max and T_max (Chapman ch. 7). Core loss is lumped with friction and windage in P_rot (Chapman's bookkeeping), so the circuit has no R_c.
- Operating point for a load torque: Brent on the shaft torque between the generating pull-out slip and min(s_max, 1) (stable branch).
- Alternatives rejected: Kloss formula from catalogue breakdown ratio (would need extra catalogue data; the task asked for the nameplate mode to stay with the simple relations).

## Deliberate choices — ask before changing
- Default = Chapman 4th ed. ch. 7 worked-example machine (example numbering unverified; may be 7-5/7-7) (460 V, 25 hp, 60 Hz, 4 poles, Y), s = 2.2 % (n = 1760.4 rpm), P_rot = 1100 W: a textbook machine whose numbers can be checked (builder, 2026-11-30).
- Solve options: `s` (from speed, analysis), `n` (from slip), `op` (speed and slip for a load torque, circuit only). n and s use `solvedWhen` so both are green in `op`; T_L is shown solved (shaft torque) when the speed is given, so `op` round-trips.
- Exact Thevenin (not X_TH ≈ X₁): s_max and T_max differ 1–2 % from Chapman's printed 0.198 / 229 N·m; the test allows 2.5 %.
- When s_max > 1 (high-resistance rotor) the breakdown torque shown is the starting torque (peak of the motoring range), and `op` brackets up to s = 1.
- T_shaft trace drawn only above 20 % of n_s: P_rot/ω diverges at standstill and P_rot is a running loss.
- Pole-count warning only in nameplate mode and only for slip > 10 % (circuit mode may legitimately sit at high slip).
- Slip range −1…1 (speeds 0…2 n_s); n > 2 n_s fails with a specific message.
- Harness flags kept (2026-11-30): `op` round trips from states beyond breakdown (unstable branch) and the matching ◎-on-T_L stall error; slip below 0.001 % unreadable at extreme voltages (no prefixable slip unit). Explained in a code comment.
- Torque units N·m with m/k/M prefixes and lbf·ft (exact 1.355 817 948 331 4 N·m); hp = 745.699 871 582 270 22 W.
- The reference calculator page was consulted once for its feature list (n_s, slip, Δn, f_r, slip graph); all are covered.

## Sources
- Chapman, Electric Machinery Fundamentals 4th ed., ch. 7: equations and Examples 7-4/7-5 — **from memory**, but the printed answers I recalled (18.88 A ∠−33.6°, PF 0.833, 14.1 hp, τ_ind 62.8, τ_load 56.9 N·m, η 84 %; s_max 0.198, τ_max 229, τ_start 104 N·m) are reproduced by the independent Python script, which makes a recall error unlikely. Example numbering not checked against the book.
- Fitzgerald & Kingsley 6th ed. ch. 6 (Thevenin torque), IEEE Std 112 (tests): from memory.
- NIST SP 811 App. B: hp and lbf·ft factors (exact definitions).

## Known limits and open items
- Constant parameters: starting torque of design B/C rotors is underestimated (stated on the page).
- No efficiency-class (IE/NEMA) or code-letter data.

## Review history
- (re-verify 2026-11-30) R₂ 20 Ω, P_rot 1100 W: constant-power loss torque P_rot/ω → ∞ near standstill makes the stall limit pessimistic; now stated in the stall explanation and theory. Stall message uses 4–6 digits when the two torques would round alike (133 vs 133 N·m).
- (review 2026-11-30) R₂ 20 Ω, op, T_L 50 N·m: stall explanation quoted s_max = 1213 % from the unclamped curve; now the motoring-range shaft peak.
- (review) P_rot 15 kW: stall test used shaft torque at s_max (131.15 N·m) instead of the true shaft peak (132.70 N·m at s 0.178); now golden-section on T_shaft.
- (review) Poles implied showed 2 for 1830 rpm at 60 Hz (generating); above n_s it now takes the smallest p with n_s below n.
- (review) P_out = −P_rot at standstill; rotational loss now applies only while turning.
- (builder) sMax > 1 for random high-R₂ machines made T_max disagree with a 0 < s ≤ 1 brute-force search; now the motoring-range peak is reported.

## Self-check record (2026-11-30)
Python (exact circuit solved directly, bisection) vs page at 179 random points (s, n, op ≈ 60 each): worst relative error 1e-14 (s_max 6e-8, grid-limited). Fuzz 320 states via runCompute. Harness: 2018 actions, flags triaged as above.

## Changelog
- 0.1.0 (2026-11-30) — first release: n_s, slip, f_r; equivalent-circuit torque–speed curve, breakdown/starting torque, power flow, operating point for a load torque.
- 0.1.1 (2026-11-30) — review fixes: shaft-torque peak for the stall test, clamped explanation, poles implied when generating, P_out 0 at standstill, shorter labels, footer separators, example numbering marked unverified. Stall explanation notes the constant-power loss limit; enough digits in the stall message.
