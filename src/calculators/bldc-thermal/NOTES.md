# BLDC Thermal — design notes

<!-- Read this before changing the calculator. Update it whenever you make a design choice.
     Version: the calculator's `version` in def.ts (SemVer: MAJOR.MINOR.PATCH). -->

**Id:** `motor/bldc-thermal` · **Version:** 0.1.1 · **Files:** `model.ts`, `def.ts`, `diagram.ts`, `theory.ts`, `index.ts`, `tests/calc-bldc-thermal.test.ts`

## Purpose and scope
Winding temperature of a (BLDC or brushed) motor from data-sheet thermal data: steady state for a constant current, cycle-peak temperature for an on/off duty cycle, continuous current for a temperature limit, time to the limit from cold, hottest ambient. Graphs: temperature vs time from cold (winding and housing, limit dashed); steady winding temperature vs constant current with I_cont. Drawing: the current profile and the winding resistor feeding a two-step `thermalLadder` (P_Cu → R_th1 → R_th2 → ambient).
Not covered: magnet temperature, iron-loss models (P_o is a constant input; see `motor/bldc-efficiency`), forced-cooling correlations, multi-segment load profiles.

## Model and why
- Two lumped bodies, C_w = τ_w/R_th1, C_s = τ_s/R_th2, heat P_Cu into the winding and P_o (iron + friction) into the housing. Copper loss k·I²·R(T_W) with R(T) = R₂₅·[1 + α₂₀(T − 20)]/[1 + 5α₂₀], α₂₀ = 0.00393 (IEC 60028; `ALPHA_CU` imported from `dc-motor-speed/model.ts`, same as `windingResistance`). k = 1 block/DC-equivalent with R phase-to-phase, 1.5 for sinusoidal phase rms.
- P_Cu is affine in T_W, so the network is linear: exact 2×2 matrix exponential per constant-current segment (eigenvalues real because A = C⁻¹G with G symmetric), exact periodic state x₀ = (I − Φ_off·Φ_on)⁻¹c, runaway when R_th·b ≥ 1 (continuous) or the cycle map has an eigenvalue ≥ 1. No numerical integration, so compute stays < 20 ms.
- Alternative rejected: maxon's decoupled sum of two first-order responses (τ_w and τ_s separately). It is the limit τ_w ≪ τ_s of this network and cannot treat cooling between pulses consistently.
- Continuous current in closed form; duty on-current by Brent on the monotonic cycle peak; max ambient from two evaluations (T_W affine in T_A).

## Deliberate choices — ask before changing
- Default: maxon EC 45 flat 70 W 24 V (651614), catalogue page EN 21-299 (**verified** from the PDF): R 0.573 Ω, R_th1 6.64 K/W, R_th2 2.55 K/W, τ_w 43.1 s, τ_s 127 s, max winding 125 °C, nominal current 3.29 A. Default and EC 45 examples include P_o = K·I₀·ω_N = 0.0404 × 0.27 × 497.4 = 5.43 W at the housing node (same method as the RE 40 check): 115.8 °C at 3.29 A, I_cont 3.44 A vs maxon 3.29 A (+4.4 %). With copper loss only it would be 98.0 °C and 3.70 A — 27 K of margin the motor does not have (reviewer, 2026-11-30). The defaults therefore show the "within 10 K" warning, which is honest. The RE 40 example and tests show the method reproduces maxon's continuous currents when P_o = K·I₀·ω_N.
- The time to the limit is for the on-current held constant from cold; "never" when the steady temperature is at or below the limit.
- The winding-temperature field is the analysis result and the target for the current / ambient solves; the separate ϑ_max is the insulation limit for warnings, I_cont and the time to limit.
- **Thermal runaway in the analysis is a result, not an error**: status RUNAWAY, ϑ_W blank, time to the limit and the plot (capped past the limit) still shown. Steady temperatures above 400 °C are shown with a warning; the ϑ_W field max is 1e5 °C so every possible output fits. Both were NO SOLUTION errors at first; the harness flagged the duty → continuous profile switch (6 A pulses become 6 A continuous) as a red error after a setting switch (builder, 2026-11-30). Runaway stays an error for the ambient solve and when the off-time current alone runs away.
- Long runs of short cycles (> 150 cycles in 5·τ_s) plot only the cycle peaks (subtitle says so).
- Status badge OK / TOO HOT against ϑ_max (an explicit pass/fail check).
- Drawing: no third line under T_W (it ran into the source block); a duty cycle names the node T_W,peak.

## Sources
- maxon RE 40 150 W catalogue page (48 V windings 148877, 218011, 218014): R, I₀, K, nominal speed and current, R_th1 1.9 / R_th2 4.7 K/W, τ_w 41.5 s, τ_s 809 s, 155 °C — **verified** from the PDF; I_N reproduced within 2 % (148877: 3.22 vs 3.17 A).
- maxon EC 45 flat catalogue page EN 21-299: **verified** (values above).
- τ = C·R_th reading of maxon/Faulhaber time constants: from memory of maxon's formula collection, not re-read.
- IEC 60028 α₂₀; IEC 60085 classes B/F/H (130/155/180 °C): from memory. Incropera (lumped capacitance): from memory.
- Python re-implementation (RK4 time stepping, cycles run until periodic, fixed-point steady state, bisection): 120 random states, 40 per solve option, max relative difference 1.2e-8 (RK4/sampling).

## Known limits and open items
- Two nodes only; large motors with a separate rotor heat path or liquid cooling need more.
- R_th2 is the free-air data-sheet value unless the user enters a measured one.
- Load profile limited to one on/off pair.

## Review history
- Review 2026-11-30: default ignored the no-load loss (98.0 °C at nominal, see above); NOTES wrongly said P_o would give 2.62 A (true only with P_o in the winding node); ambient solve with I_off 20 A blamed the on-current and advised a shorter on time; runaway text mixed W and W/K; P_o was only a hint line → now an arrow into the housing node of the ladder.
- Harness 2026-11-30: profile switch duty → continuous on the 6 A example gave a red error (729 °C); runaway/overheat now results. Duty sketch labels overlapped for t_on ≫ t_off; now one line.
- Drawing check 2026-11-30: "cycle peak" note under T_W overlapped the P_Cu block; removed.

## Changelog
- 0.1.1 (2026-11-30) — review fixes: P_o 5.43 W in the EC 45 default/examples, runaway messages name the causing current with fitting advice and W/K wording, P_o drawn into the housing node.
- 0.1.0 (2026-11-30) — first release: two-body winding temperature model with steady, duty-cycle and transient results; continuous current and max ambient solves.
