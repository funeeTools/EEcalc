# BLDC Motor — design notes

<!-- Read this before changing the calculator. Update it whenever you make a design choice.
     Version: the calculator's `version` in def.ts (SemVer: MAJOR.MINOR.PATCH). -->

**Id:** `motor/bldc-motor` · **Version:** 0.1.1 · **Files:** `model.ts`, `def.ts`, `diagram.ts`, `theory.ts`, `index.ts`, `tests/calc-bldc-motor.test.ts`

## Purpose and scope
Steady-state operating point of a BLDC motor on its drive, from data-sheet values: K_v ↔ K_t, R_LL, I₀, pole pairs, supply and load (constant or fan/propeller T ∝ n²) → speed, current (DC-equivalent, DC link, phase rms/peak), power, efficiency; no-load, stall, max-power and peak-efficiency points; electrical frequency, eRPM and commutation rate. Solve the supply voltage, K_v or the load for a target speed. Graphs: torque–speed + efficiency with the operating point (and the fan curve); current + power vs torque. Drawing: three-phase bridge with the conducting pair of one block step and the wye winding.
Not covered (and where it lives): loss breakdown with inverter, iron-loss scaling and inductance → `motor/bldc-efficiency`; winding design → `motor/bldc-winding`; winding temperature → `motor/bldc-thermal`; brushed motors → `motor/dc-motor-speed`.

## Model and why
- DC-equivalent model in the line-to-line convention: m·V_dc = K·ω + R_LL·(I₀ + T/K), K = K_t = K_e,LL = 60/(2π·K_v[rpm/V]) exactly (power balance). This is the maxon/Faulhaber data convention (R phase to phase, K_t per DC ampere) and the hobby K_v convention. The equations and `motorFigures`/`operatingPoint` are imported from `dc-motor-speed/model.ts` (read-only), so both pages agree.
- Sinusoidal drive (i_d = 0, L neglected): E_ph,rms = K·ω/√6, T = √1.5·K·I_rms, V_ph = V_dc/√6 (SVPWM) gives exactly the same line and copper loss (derivation in theory). So one DC-equivalent current describes both drives; the phase current differs: √(2/3)·I rms for 120° blocks, I/√1.5 rms (×√2 peak) for sine.
- Voltage ceiling m: 1 for block and SVPWM, √3/2 for sine-triangle PWM (Mohan ch. 8; Holmes & Lipo ch. 5).
- Fan/propeller load: affinity law T = T_ref·(n/n_ref)², a quadratic in ω with one positive root.
- Inverses are closed form (linear in V and T; quadratic in K).

## Deliberate choices — ask before changing
- **No propeller-thrust estimate** (builder, 2026-11-30). Other calculators estimate thrust with fixed generic C_T/C_P coefficients; that is an invented coefficient for an unknown propeller, so it was left out. The fan load uses the user's own torque at a reference speed instead.
- **K_v solve picks the larger K (low-current root)**, operating point above half the no-load speed, and names the other root in a note. R is held fixed (a rewind changes R ∝ N²); the error text and theory say so. Harness round-trip flags from states on the steep side are expected (see the comment at `solve` in def.ts).
- **Load above stall: shaft held at n = 0, I = V/R** (status STALLED, warning). The drive commutates from the rotor position, so being driven backwards is not modelled (unlike the brushed page). Speed min is 0.
- ◎ on the entered motor constant solves K; ◎ on the derived (green) constant switches which one is entered (`kForm`). `solveFor: 'kv'` writes both `kv` and `kt` back.
- Defaults and examples: maxon EC 45 flat 70 W 24 V (651614), catalogue page EN 21-299 (verified from the PDF): K_v 236 rpm/V, R 0.573 Ω, I₀ 270 mA, 8 pole pairs, nominal torque 134 mN·m. I_N is left blank in the defaults because maxon's nominal current 3.29 A is about T_N/K_t (without I₀), so I₀ + T/K = 3.58 A would warn on first load; the stall example sets it.
- The propeller example is labelled illustrative (K_v 920, R 0.12 Ω, I₀ 0.5 A, 0.12 N·m at 8000 rpm are not from a data sheet).
- The torque–speed graph spans 0 to the stall torque like a data-sheet diagram, so a light operating point sits near the left edge.
- `iMax` warning compares the DC-equivalent current; temperatures above 155 °C (class F) warn.

## Sources
- maxon EC 45 flat catalogue page EN 21-299: **verified** (PDF text): n₀ 5600 rpm, I_A 42 A, η_max 84.9 %, gradient 3.35 rpm/mN·m, K_t 40.4 mN·m/A — reproduced within 0.6 % by the tests; peak efficiency is 84.6 % against maxon's 84.9 % (0.3 points low).
- K_t = 60/(2π·K_v), the sine/block equivalence and the convention table: derived here from power balance (theory shows it); matches the √3·K_e,LL,rms servo relation (from memory of servo data sheets, e.g. 0.0165·K_e[V/krpm]).
- Krishnan 2010, Hughes & Drury 2013, Mohan 2003, Holmes & Lipo 2003: cited from memory for the standard results above (not re-read).
- Python re-implementation (bisection on the speed equation, written from the equations): 240 random points, 60 per solve option, max relative difference 2.3e-14.

## Known limits and open items
- Inductance, commutation overlap, inverter drop and magnet temperature are not modelled; at high f_e the real top speed is lower. At the EC 45 flat default point ω_e·L_ph·I_rms ≈ 1.9 V against 9.8 V per phase, so FOC needs about 2 % more voltage than this line (stated in the theory).
- A sinusoidal-EMF motor on block commutation has a K_v a few per cent different from the line-to-line peak value; mentioned, not modelled.
- Possible shared change: none needed.

## Review history
- Harness 2026-11-30: ◎ K_v from the stall example (n = 0) gave a red error → the entered constant is kept with a warning and the card shows the speed it gives; K_v 0.004 rad/s/V wrote K_t 234 > max → K_v range now 0.01…1e6 rad/s/V; load switch to fan while solving T_L gave an error → the switch returns to the speed analysis (and makes a negative load positive); "no-load speed −38654674 rpm" in an error → own message when friction alone stops the motor; krad/s added for large speeds.
- Review 2026-11-30: the phase leads showed the DC-equivalent current for sinusoidal drive (3.58 A instead of 2.92 A rms) → now I_ph rms; 0 V supply warned of a 0 A stall current → status STOPPED with a plain warning; test name states the 0.3-point η_max difference.
- Drawing 2026-11-30: V_dc, motor caption, current label and R_LL text overlapped parts/labels; moved.

## Changelog
- 0.1.1 (2026-11-30) — review fixes: phase-current label for sinusoidal drive, 0 V supply handled as STOPPED, inductance note in theory.
- 0.1.0 (2026-11-30) — first release: BLDC operating point from K_v/K_t, R_LL, I₀, supply and load; solve V, K_v or load for a target speed.
