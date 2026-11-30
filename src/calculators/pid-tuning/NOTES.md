# PID Tuning — design notes

<!-- Read this before changing the calculator. Update it whenever you make a design choice.
     Version: the calculator's `version` in def.ts (SemVer: MAJOR.MINOR.PATCH). -->

**Id:** `motor/pid-tuning` · **Version:** 0.1.1 · **Files:** `model.ts`, `def.ts`, `diagram.ts`, `theory.ts`, `index.ts`, `tests/calc-pid-tuning.test.ts`

## Purpose and scope
Classic tuning rules for a first-order-plus-dead-time (FOPDT) process K·e^(−θs)/(τs+1): Ziegler–Nichols step and
ultimate gain, Cohen–Coon, SIMC and AMIGO, for P, PI or PID, in the ideal form with parallel (Ki, Kd) and series
equivalents. Each rule is simulated in closed loop (setpoint or load step) with overshoot, 2 % settling time and IAE,
judged against an overshoot limit. The model can be typed directly or fitted from the 28.3 % / 63.2 % step-test times.
Not covered: integrating or second-order models, relay autotuning, anti-windup, actuator limits.

## Model and why
- Rules exactly as in model.ts header. Ku, Pu from the exact phase crossover of the FOPDT model (brent).
- Smith two-point fit: τ = 1.5(t₆₃ − t₂₈), θ = t₆₃ − τ; forward t₂₈ = θ + τ/3 (y = 1 − e^(−1/3) = 28.35 %).
- Simulation: 20 000 steps over max(12θ + 4·min(τ, 10θ), 10(τc + θ), 5·longest Ti); plant exact for a held input
  (1 − a by expm1), dead time by a buffer with linear interpolation for the fractional step; the load step enters at
  the process input ahead of the dead time (as drawn); IAE is ∫|y∞ − y| (about the final value); P and I on the error, D on the measurement with filter Td/10 (as in
  Skogestad's eq. 2, no derivative kick); no output limit. Unstable = |y| > 1000× reference or still outside the 2 %
  band at 98 % of the horizon (then "not settled").

## Deliberate choices — ask before changing
- One solve option (`gains`); the ◎ buttons switch the model between "typed τ, θ" and "fitted from t₂₈, t₆₃"
  (`modelForm`, the dc-motor K/Kv pattern). Builder, 2026-11-30.
- SIMC with PID selected shows the PI settings plus a note: Skogestad gives derivative action only for a
  second-order model. The "improved SIMC" with τD = θ/3 was left out because it was not verified.
- AMIGO has no P rule: shown as "n/a" with a warning, not an error.
- The overshoot limit applies to setpoint steps only (hidden for load steps, where the peak deviation is shown in % of K).
- P-only: overshoot and settling are measured about the offset final value K·Kp/(1+K·Kp).
- Each time field has its own unit key so a solved time can move to a readable unit. Remaining harness
  "unreadable" flags come from a unit the user picked for a solved box (h with sub-second values) or the 1e9 s limit.
- Harness "error-after-edit" flags on t₂₈/t₆₃ ×10, ÷10, min, max are the intended step-test errors.
- Default: K 1, τ 10 s, θ 2 s, AMIGO PID — a typical lag-dominant loop that shows the rules' spread.
- Text of the diagram blocks is flagged TP/TT by the overlap checker (block labels and subscripts); checked on PNG.

## Sources
- Skogestad, J. Process Control 13 (2003) 291–309 — **verified** (author's preprint): SIMC eqs. 23–24, 28, series
  form eq. 1/36, ZN ultimate settings (ideal form), table 3 case 5 (Kc = 2/k, τI = 4, IAE setpoint 2.17, load 2k).
- Åström & Hägglund, Advanced PID Control (2006), ch. 7 — **verified** (chapter PDF): AMIGO 7.5, 7.7, example 7.1
  table 7.2, ZN step PID aK = 1.2, Ti = 2L, Td = 0.5L.
- ZN step PI uses the 1942 paper's Ti = θ/0.3 = 3.33θ (reviewer, from the Åström–Murray FBS wiki note; Åström–
  Hägglund tables round it to 3θ). ZN step P/PI gains (1/a, 0.9/a) and Cohen–Coon formulas — from memory (standard textbook tables), not checked
  against Ziegler & Nichols 1942 or Cohen & Coon 1953.
- Smith two-point fit — from memory (Seborg et al.); re-derived from the FOPDT step response.

## Known limits and open items
- No set-point weighting, output limits or anti-windup; no second-order (SOPDT) model for SIMC-PID.
- Settling time can jump when a response peak sits right at the 2 % band (sensitive metric).

## Self-check record (0.1.0)
- Python re-implementation (`scratchpad/M6/check.py`): 112 random states, all gains to 1e-6, 515 rule simulations
  with an independent 40 000-step simulator (rounded delay): overshoot within 1 % + 2 %, IAE within 2 %; one
  settling-time difference (ZN step, response peak at the 2 % band).
- Tests: AMIGO ex. 7.1, Skogestad case 5 (IAE 2.17), Python Ku/Pu and Cohen–Coon values, series conversion, fit
  round trip, every error message, every warning (incl. unstable ZN ultimate PID at θ/τ = 30), 320-state fuzz.

## Review history
- Builder: 6000 simulation steps gave 2 % IAE error on aggressive rules; raised to 20 000 (compute ≈ 15 ms).
- Builder: harness flagged unreadable solved times with one shared time unit; split into per-field unit keys.

- Review 0.1.0 → 0.1.1: ZN step PI Ti was 3θ, not the original θ/0.3; the horizon ignored τc (τ 10, θ 0.5, τc 10 flagged
  as not settling, IAE truncated); P-only IAE grew with the horizon and the limit line sat about 1, not the final value;
  exp(−h/τ) rounded to 1 for θ/τ < 1e-14 (τ 1e9 s, θ 1e-9 s); the load step entered after the dead time while the
  drawing put it ahead. All fixed with a regression test each.

## Changelog
- 0.1.1 (2026-11-30) — review fixes: ZN step PI θ/0.3, horizon covers τc and long Ti, IAE about the final value,
  P-only limit line, expm1 plant step, load step ahead of the dead time.
- 0.1.0 (2026-11-30) — first release: FOPDT tuning rules with closed-loop simulation and step-test fit.
