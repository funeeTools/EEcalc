# Solar Panel Sizing — design notes

<!-- Read this before changing the calculator. Update it whenever you make a design choice.
     Version: the calculator's `version` in def.ts (SemVer: MAJOR.MINOR.PATCH). -->

**Id:** `power/solar-panel-sizing` · **Version:** 0.1.0 · **Files:** `model.ts`, `def.ts`, `diagram.ts`, `theory.ts`, `index.ts`, `tests/calc-solar-panel-sizing.test.ts`

## Purpose and scope
Sizes a stand-alone (off-grid) PV system with a battery: array power from a load list and the design month's peak sun hours, battery capacity for days of autonomy, module count in whole strings, controller and PV-circuit currents. Not covered: grid-tied yield (use PVWatts/PVGIS), hourly or monthly simulation, string voltage design against the controller's PV input limit (only a note), cable sizing (voltage-drop and wire-gauge pages).

## Model and why
- Peak-sun-hour energy balance (IEEE 1562-2007; Sandia SAND87-7023): P_STC = E_bus / (η_batt · PSH · f_T · f_loss · η_ctrl); C = E_bus · N_d / (V_sys · DoD · f_T,batt). Closed form, so all three solve modes are exact inverses of each other.
- PV losses: PVWatts V5 Table 6 defaults, combined as Π(1 − L) (eq. 9). Availability (3 %) is left out: it models grid-tied outages. Total with the defaults 11.42 % (14.08 % with availability — the published figure, checked in a test).
- Module temperature: NOCT model T_cell = T_amb + (NOCT − 20)·1000/800, evaluated at 1 kW/m² because the PSH picture places the whole day's energy at 1 kW/m² (conservative). γ_P presets from PVWatts V5 Table 3. PVWatts itself uses the Fuentes model; rejected as too detailed for a sizing page.
- PWM: utilisation V_ch/(N_s·V_mp), no temperature factor (I_mp barely moves with temperature). Hot-V_mp warning uses γ_P as a proxy for the V_mp coefficient (stated in the warning).
- All load energy is charged through the battery (η_batt applied to all of it): conservative for daytime loads; stated in a note and the theory.

## Deliberate choices — ask before changing
- Three solve modes (builder, 2026-11-28): design (P and C solved), given battery (P and N_d solved), given array + battery (max daily load E_max with the same load mix, and N_d). Two fields are green at once in each mode (solvedWhen/onSolve/onUnsolve), like comparator-hysteresis.
- E_max is the load profile scaled by P_given/P_needed, reported at the loads (AC share through the inverter, same mix). Status ARRAY COVERS LOAD / ARRAY TOO SMALL.
- Energies are stored in Wh/day and capacity in Ah (natural units, suffix fields), not J/C.
- Module count rounds up to whole strings; solved P is exact (never rounded) so round trips hold.
- MPPT current = P_installed·η/V_sys (makers' sizing practice); PWM rating and PV circuit current = 1.25·I_sc (NEC 690.8(A)(1)). No extra margin factor invented.
- Battery presets (DoD 50 % lead-acid, 80 % lithium; round trip 80 % / 95 %) are typical design values, not from a standard table (see Sources).
- Other calculators' feature list covered: load list with hours, PSH, V_sys, autonomy days, battery Ah, controller current, autonomy of a given battery. Their flat 1.25 "loss allowance" and fixed 50 % DoD replaced by the PVWatts chain and inputs.
- Solved-field ranges are wide (days 1e-6…1e6, C 1e-6…1e9 Ah, P 1e-6 W…1 TW) so every physical answer is shown; days < 2 also shows hours.
- Diagram: block diagram (array → controller → bus with battery, DC loads, inverter + AC loads). Block labels sit inside their blocks (the label-overlap check's TP hits on `sch-block` are by design).

## Sources
- PVWatts V5 manual (Dobos, NREL/TP-6A20-62641, 2014): Table 6 losses, eq. 9, Table 3 γ_P, INOCT 45 °C — **verified** against the PDF text.
- NEC 690.8(A)(1) 1.25·I_sc — from memory (well known).
- IEEE 1562-2007, IEEE 1013, SAND87-7023, Duffie & Beckman NOCT model, IEC 61427-1/62509 — cited from memory; not read for this build.
- Battery DoD/efficiency presets — typical values from memory (maker cycle-life curves, Linden & Reddy); not verified against a single document.

## Known limits and open items
- No published end-to-end worked example was found/verified (IEEE 1562 annex or Sandia worksheet would be ideal): the test uses the PVWatts published loss total, the NOCT formula and the independent Python re-implementation instead.
- No string-voltage design (cold V_oc vs controller limit), no battery charge-rate check against maker limits (C-rate shown only), no inverter surge sizing.

## Review history
- (builder) Fuzz: random battery capacities against random loads produced days outside 0.01–1000 → ranges widened.
- (harness, high) van example → Charge controller = PWM kept the 27 V charging voltage of a 24 V system against a 20.5 V module → the controller select now sets V_ch = 2.25 V/cell of V_sys on switching to PWM.
- (harness, medium) hidden "Max daily load" kept a stale 1500 Wh in design mode → written back (= the profile) in the design and given-battery modes.
- Kept flags: roundtrip from the 'check' example (array 1.2 kW given vs 1.13 kW needed: a check, not a sized design; comment in def.ts); error-after-edit from typed extremes (×10, min/max) are legitimate.
- (review 2026-11-28) telemetry example with system 24 V (PWM, one 18 V module, V_ch 13.5 V) was "sized" at 131 W → error when V_ch < V_sys; MPPT error when the string V_mp ≤ V_sys (buck controller) and a warning when the hot V_mp is below 1.2 × V_sys; warning when V_ch > 1.25 × V_sys.
- (review) error text "a PWM controller cannot charge from it" overstated (the string still gives some current above V_mp) → "only a small, unpredictable part of the modules’ current".
- (review) "Capacity at temp." limitNote said up to 100 % while the field allows 120 % → own limitNote.

## Changelog
- 0.1.0 (2026-11-28) — first release: off-grid array and battery sizing with PVWatts losses, NOCT temperature, MPPT/PWM, three solve modes.
- 0.1.1 (2026-11-29) — section notes cut to the few that state a convention or a rule across values (style guide §4).
