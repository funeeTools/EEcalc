# Inrush Current Limiter — design notes

<!-- Read this before changing the calculator. Update it whenever you make a design choice.
     Version: the calculator's `version` in def.ts (SemVer: MAJOR.MINOR.PATCH). -->

**Id:** `power/inrush-current-limiter` · **Version:** 0.1.0 · **Files:** `model.ts`, `def.ts`, `diagram.ts`, `theory.ts`, `index.ts`, `tests/calc-inrush-current-limiter.test.ts`

## Purpose and scope
Sizes an NTC thermistor or a fixed resistor that limits the switch-on peak into a bulk capacitor (AC line + bridge, or a DC hot-plug): worst-case peak, R₂₅ for an allowed peak, energy against the part's rating (joules or TDK C_test), largest capacitance the rating allows, steady-state resistance/dissipation/disk temperature, hot-restart peak. Not covered: the RLC time-domain transient with wiring inductance and overshoot — that is the user's own `power/inrush-overshoot` page (linked in the theory, not duplicated, not modified).

## Model and why
- Peak: V_pk/(R₂₅(1 − tol)·e^{B(1/T_A − 1/T₂₅)} + R_s), crest of high line (AC) or full step (DC). The NTC barely heats in the first ms, so the cold value sets the peak.
- Energy: ½CV_pk²·R/(R + R_s), cold R (upper bound). TDK C_test converted as ½·C_test·(375 V)² (datasheet §1.6: 375 V across the NTC at the start of the IEC 60539-1 test); consistent with the datasheet's 110 V column being 4× the 230 V one (tested).
- Steady state: self-heating balance I²R(T) = δ_th(T − T_A) with the β model (unique root, Brent), or a user power law R = k·Iⁿ. The page also reports the local power law (tangent of the self-heating curve: n = −2a/(1 + a), a = BP/(δT²)).
- Waveform graph: ideal RC charge at the cold resistance (DC step; for AC the crest-switched step is the worst case).

## Deliberate choices — ask before changing
- Presets: TDK S237 series (datasheet B57237S, Oct 2013): R₂₅, I_max, C_test, R_min @ I_max, δ_th = 17 mW/K. **B per part is fitted** to (I_max, R_min) with δ_th (fitBeta), because the datasheet lists only a series B range (2700–4000 K, from the TDK ICL overview). The fits span 2581–3926 K; the 1 Ω fit (2581 K) is slightly below the stated range. Builder decision 2026-11-28 — ask the user if per-part datasheet B values should replace them.
- The preset k, n for the power-law option are the tangent of the fitted self-heating curve at I_max, not datasheet numbers (the 2013 datasheet has only R–I curves). Users with a datasheet fit should enter their own.
- I_pk is always an output (green) and I_lim ("Allowed peak") is a separate input, so analysis mode has a pass/fail target. Status PASS/CHECK (peak ≤ allowed, energy ≤ rating, I_load ≤ I_max).
- Next-value suggestion: next S237 R₂₅ ≥ the solved value (NTC), next E12 (fixed resistor).
- Hot-restart peak is a note, not a warning (it fires for every NTC design and was noise).
- Ametherm example: uses the article's numbers (110 V +10 %, 5000 µF, 30 A, 35 °C, coefficient 0.717 ⇒ B = 3057 K, tol 0) and I_load = 0 because the article's part (MS32 10015) has no δ_th here; R₂₅ = 7.956 Ω vs the article's 7.94 (article rounds R_min to 5.70 Ω first).
- Other calculators' features covered: required cold R, peak, time constant, energy, hot-restart peak, tolerance, standard-values table with PASS/CHECK, switch-on waveform.

## Sources
- TDK/EPCOS S237 datasheet (B57237S0***M0**, 2013) — **verified** (PDF text): table values, δ_th, τ_c, C_th, §1.4/§1.6 text.
- TDK ICL sample-kit overview (B range per series) — **verified** (PDF text).
- M. Cuhadar (Ametherm), Electronic Design, Sept 2013 — **verified** via the web page (worked example numbers).
- Eaton ELX1247 (2022) — read the text; its equations are images (not verified).
- IEC 60539-1, Horowitz & Hill §1.4 — from memory.

## Known limits and open items
- The NTC's heating during the charge and the load current during start-up are not modelled (peak is conservative; energy slightly under-counted for long starts).
- Derating of I_max above the datasheet's ambient limit is only a note (the curve is a figure in the datasheet).

## Review history
- (builder) selfHeat threw "root not bracketed" for currents of ~1 kA (search capped at T_A + 1e5 K) → doubling loop without the cap.
- (harness, high) resistor example with source resistance 0 and the bypass closed showed a hot-restart peak of "Infinity A" → null with "only wiring and ESR limit it".
- Kept flags: roundtrip R₂₅/C from the defaults (solves target the allowed peak and the energy rating, not the present design; comment in def.ts); error-after-edit from typed extremes; low "unreadable" pF unit choices.
- (review 2026-11-28) C_test energy ignored TDK's 1 Ω series resistor: the tested energy is about (R₂₅ + 1 Ω)/R₂₅ × ½·C_test·(375 V)² (2× for the 1 Ω part). Kept the conservative ½·C_test·(375 V)²; stated in the model header, theory and a page note with the part's factor (builder decision).
- (review) with R_s > 0 the energy share used the low-tolerance resistance, not an upper bound → share taken at the cold R at +tol (largest share), note that a colder start raises it up to ½CV²; C solve and the S237 table use the same.
- (review) solving for R₂₅ and picking an S237 part flipped the Part select back to Custom → sync ignores R₂₅ while it is the unknown.
- (review) the fitted B values were checked by the reviewer against the digitised S237 R–I curves: within 2 %.

## Changelog
- 0.1.0 (2026-11-28) — first release: NTC/resistor inrush sizing with energy rating, self-heating steady state, S237 presets.
