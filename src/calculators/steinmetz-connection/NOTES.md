# Steinmetz Connection — design notes

<!-- Read this before changing the calculator. Update it whenever you make a design choice.
     Version: the calculator's `version` in def.ts (SemVer: MAJOR.MINOR.PATCH). -->

**Id:** `motor/steinmetz-connection` · **Version:** 0.1.1 · **Files:** `model.ts`, `def.ts`, `theory.ts`, `diagram.ts`, `index.ts`, `tests/calc-steinmetz-connection.test.ts`

## Purpose and scope
A three-phase induction motor on a single-phase supply with a run capacitor (and switched start capacitor) on the third terminal. Two methods: the published rule of thumb from the rating, and an equivalent-circuit analysis (unbalance, winding currents, torque, derated output, best capacitor). Larger motors / several motors: `rotary-phase-converter`.

## Model and why
- Rule: 70 µF/kW at 230 V (Springer), scaled ∝ P/(f·V²) — the scaling is derived (C = I/(ωV), I ∝ P/V), not from the source. Start capacitor ≤ 2 × C_run, output ≈ 80 %, start torque 20–50 % (≈ 30 %).
- Balance condition derived in `model.ts` (KCL at the free terminal): exact balance needs motor PF 0.5 and C = I_L/(ωV). Verified numerically (VUF < 1e-9 at the PF-0.5 slip, test).
- Circuit method: shared `singlePhaseFed` (symmetrical components, Z₊ = Z(s), Z₋ = Z(2 − s)), torque from sequence rotor currents, Δ branch or Y line currents as winding currents. Derated output = output at the slip where the hottest winding reaches the balanced rated winding current (at the rated speed and rated voltage). Best C = golden-section minimum of |V₋|/|V₊| over log C at the running speed.
- The task said "typically ~60–70 %": the textbook figure found is ~80 % (Hille). The circuit method gives 73 % for the Krause 3 hp motor with its best C (test asserts 60–80 %); both are shown.

## Deliberate choices — ask before changing
- Default: rule-of-thumb mode, 1.1 kW 230 V Δ motor on 230 V 50 Hz (the common European case); I_N = 4.5 A is a typical nameplate value (illustrative, from memory) used only for the balanced-condition capacitor.
- Circuit-mode parameters default to Krause's 3 hp 220 V 60 Hz machine (reactances given at f_X = 60 Hz and scaled by f/f_X); the circuit examples set 220 V 60 Hz. Default speeds 1425/1458 rpm keep the circuit mode valid at the default 50 Hz; switching to circuit mode also moves speeds below n_s if f or p changed (apply).
- Solve options: `c` (rule C, or least-unbalance C in circuit mode), `pN` (motor power for a C, rule mode), `an` (analysis of the entered C, circuit mode; no unknown box — harness flag explained in code). `c` in circuit mode is an optimisation, so it does not round-trip from a state with another C (harness flag explained).
- Capacitor drawn from W1 to U1 (supply L); the drawing notes that the other line reverses rotation.
- Start torque is computed with C_run + C_start in parallel at s = 1.

## Sources
- German Wikipedia "Steinmetzschaltung" (fetched 2026-11-30) for the citations: Springer, Fachkunde Elektrotechnik 18th ed. 1989 p. 295 (70 µF/kW, DIN 48501); Boy/Flachmann/Mai 1983 pp. 160–161 (start C up to 2×); Hille 1983 p. 251 (≈ 80 %); Fischer/Linse 2000 p. 273 (20–50 %, ≈ 30 %). **Secondary: the books themselves were not checked.**
- Krause, Wasynczuk, Sudhoff, Analysis of Electric Machinery and Drive Systems (3 hp machine: r_s 0.435, X_ls 0.754, X_M 26.13, X'_lr 0.754, r'_r 0.816 Ω, 220 V, 4 poles, rated 1710 rpm): **from memory**.
- Fitzgerald & Kingsley (unbalanced operation): from memory; the balance condition is derived here and checked numerically.

## Known limits and open items
- Saturation, the extra rotor heating of the negative-sequence current (≈ 2f) and capacitor tolerance are not modelled; the derating is a best case (stated on the page).
- No published worked example of a Steinmetz derating with numbers was found; checks are the derivation test and the independent phase-domain Python.

## Review history
- (review 2026-11-30) The rule (160 µF scaled), the balance formula (107 µF, overloads a winding unloaded) and the best C (74.7 µF) disagreed for the Krause motor with no caveat; rule mode now labels the balance formula as exact only at PF 0.5, notes that it overloads at light load, and points to circuit mode; theory no longer claims the per-kW rule comes from I/(ωV).
- (review) circuit mode with 2 poles at 50 Hz kept n_N 1425 rpm (52 % slip) silently; rated-slip warning added, circuit mode says it uses its own motor, reactances scaled from a new 'Circuit data at' frequency (default 60 Hz).
- (review) C_run = 0 was an error; it now gives the single-phase running answer with a warning (§5b item 4).
- (review) supply labels L/N → L1 and L2 / N; help on circuit fields.
- (builder, harness) default → circuit mode failed (rated speed 1710 rpm above 1500 rpm at 50 Hz); fixed with consistent default speeds and the mode apply.
- (builder, harness) NaN µF/kW note at P_N = 0; fixed.

## Self-check record (2026-11-30)
Python phase-domain nodal solve (admittance matrix, air-gap-power torque) vs page at 220 random points (55 per option): worst relative error 4e-7 (best-C optimiser), 1e-12 otherwise. Fuzz 320 states.

## Changelog
- 0.1.0 (2026-11-30) — first release: rule-of-thumb run/start capacitor, balance-condition derivation, equivalent-circuit unbalance, winding currents, derating and best capacitor.
- 0.1.1 (2026-11-30) — review fixes: honest labelling of rule and balance formula, plausibility warnings, reactance frequency scaling (new input f_X), C_run = 0 answered, labels.
