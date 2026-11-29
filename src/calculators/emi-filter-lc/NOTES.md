# EMI Filter LC — design notes

<!-- Read this before changing the calculator. Update it whenever you make a design choice.
     Version: the calculator's `version` in def.ts (SemVer: MAJOR.MINOR.PATCH). -->

**Id:** `emc/emi-filter-lc` · **Version:** 0.1.0 · **Files:** `model.ts`, `def.ts`, `theory.ts`, `diagram.ts`, `index.ts`, `tests/calc-emi-filter-lc.test.ts`

## Purpose and scope
One low-pass section (LC, CL, π = C–L–C, T = L–C–L) between a resistive source and load: insertion loss at f, corner frequency, R₀, Q and the resonance peak, output impedance, and an R_d–C_d damping leg. It solves L or C for a target insertion loss at one frequency and rounds the result to E6/E12/E24. Parasitics: inductor DCR and winding capacitance; capacitor ESR and ESL. Default: 40 dB at 150 kHz in 50/50 Ω, solving L with C = 1 µF.

Not covered here, on purpose. The converter noise spectrum against CISPR limits and the Middlebrook check against −V²/P are on `differential-mode-filter`. Post-regulator ripple is on `power-supply-ripple-filter`. Common-mode chokes are on `common-mode-choke`, and a multi-stage line-filter design is on `conducted-emissions-filter`, which another builder owns.

## Model and why
- Exact chain (ABCD) matrices per part. IL = 20·log|(A·R_l + B + C·R_s·R_l + D·R_s)/(R_s + R_l)| (CISPR 17 definition, Pozar §4.4 for ABCD). This is exact for the lumped circuit, so no approximations to state.
- Z_L = (R_dc + jωL) ∥ 1/(jωC_p), Z_C = ESR + jωESL + 1/(jωC), damping leg R_d + 1/(jωC_d) across the load-side capacitor (the only C for LC/CL/T).
- Damping optimum (Erickson & Maksimović 2e §10.4.1, after Middlebrook; valid for sections ending in a capacitor, LC and π): R_d,opt = R₀√((2+n)(4+3n)/(2n²(4+n))), ‖Z_o‖mm = R₀√(2(2+n))/n. **Checked numerically** (`damp_check.py`, a minimax search over R_d for n = 0.5…10). It found the *peak* expression in my memory, √(2(2+n)/n), to be wrong. The page uses the verified √(2(2+n))/n.
- Q for LC/CL from the 2nd-order denominator with ideal parts. The resonance peak in the results is found numerically on the full circuit, parasitics and damping included.
- Solve: `invert` scan of 200 log points plus Brent. It takes the smallest root on a rising branch (dIL/dx ≥ 0). One forward model, so a solved value round-trips exactly.

## Deliberate choices — ask before changing
- π uses two equal C, T two equal L ("each"), so one solve-for unknown describes the section (builder, 2026-11-28).
- C_d = n·C tracks C during a C solve. A blank R_d means the optimum for the current L and C (builder).
- The output-impedance graph shows the stiff source (0 Ω), the case the damping formula is for, and the entered R_s.
- A warning appears when the mirror topology (LC↔CL, π↔T) of the same parts gives ≥ 6 dB more. This teaches the "L toward the low impedance" rule.
- No filter-order rule of thumb ("n × 20 dB at 10 f_c"): other calculators use one, but it is not a model. The exact IL replaces it.
- The constant-k design from f_c and Z₀ = √(R_s R_l) is not offered. Solving L or C for a stated attenuation covers the use case without the false assumption of matched resistive terminations.
- Lossless C_p (no core-loss resistor) gives a sharp spike in IL at the inductor SRF in the graph. It is real for the model. Data-sheet |Z| curves are lower.
- Default L is the solved value (219.5 µH) so that the first load writes back the same number.

## Sources
- Erickson & Maksimović 2e ch. 10: from memory. Both damping formulas were **verified numerically**; the peak formula was corrected that way.
- Pozar 4e §4.4 (ABCD), CISPR 17:2011 (IL definition, 50 Ω and 0.1/100 Ω systems): from memory, standard textbook material.
- Python re-implementation `emi_ref.py` (scratch, E1 folder) uses nodal analysis, not ABCD. 184 random states (80 analysis, 59 L, 45 C): IL to 4e-14 dB, L and C to 2e-15 relative.
- No published numeric worked example was found. In its place: a hand-derived closed form for the ideal LC in 50/50 Ω, and the n = 4 values R_d = 0.612 R₀ and peak 0.866 R₀ from the numeric search.

## Known limits and open items
- Resistive terminations only (CISPR 17 method). Reactive LISN and noise-source impedances are on the DM page.
- No saturation or DC-bias derating model: the user enters derated values.
- No inductor core-loss resistor (an R_p like the CMC page has) is modelled.

## Review history
- Independent review (2026-11-28), fixed:
  - CL and T showed a "Peak output impedance" that was only the sweep-edge value. Repro: converter-lisn example → topology CL: "30 Ω at 477 kHz". These sections end in an inductor, so with a shorted source Z_o rises with f. The page now shows "n/a" and drops the Erickson peak and damping suggestion for CL/T (regression test).
  - π with damping: the "C_d 699 pF" label ran into the Load block. Repro: converter-lisn, π, C = 174.8 pF. The leg now has short labels, with its values under the rail.
  - The error "C_d / C ratio must be more than 0." used symbols. The field is now "Damping C ratio".
  - Ott chapters corrected to ch. 4 (balancing and filtering) and ch. 13 (conducted emissions).
- Mode-switch harness (424 actions): no high flags. Medium flags left on purpose: (1) "roundtrip" on the 30 MHz ESL example. Above the parts' self-resonances IL is not monotonic in L or C, so solving from 30 µH finds 5.56 µH with the same IL, which is a correct and smaller part. (2) "error-after-edit" for typed values (C ×10, f = 1 Hz, IL ×10) that make the target impossible; these are typed numbers with their own §5b errors.
- (builder) Damped-leg labels with subscripts tripped the overlap checker: label and value are now on one line.

## Changelog
- 0.1.0 (2026-11-28) — first release: LC/CL/π/T section with parasitics, insertion loss in a source/load system, R–C damping, solve L or C for a target loss.
- 0.1.1 (2026-11-29) — section notes cut to the few that state a convention or a rule across values (style guide §4).
