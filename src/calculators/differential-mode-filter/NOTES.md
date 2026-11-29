# Differential Mode Filter — design notes

<!-- Read this before changing the calculator. Update it whenever you make a design choice.
     Version: the calculator's `version` in def.ts (SemVer: MAJOR.MINOR.PATCH). -->

**Id:** `emc/differential-mode-filter` · **Version:** 0.1.0 · **Files:** `model.ts`, `def.ts`, `theory.ts`, `diagram.ts`, `index.ts`, `tests/calc-differential-mode-filter.test.ts`

## Purpose and scope
The input DM filter of a switching converter. The page computes the exact harmonic spectrum of the input current (buck trapezoid or boost triangle), follows it through C_in → L_DM + CMC leakage → C_x ∥ 2·LISN, and compares the level on one LISN with CISPR 32 Class A/B or CISPR 25 Class 1–5 limits (or a flat limit). It solves L_DM or C_x for a target worst-harmonic margin and checks Middlebrook stability (stiff-source output impedance against |R_N| = V²/P), with an R_d–C_d damping leg. Default: 24 V → 5 V, 3 A buck at 500 kHz, CISPR 32 Class B AV, size L_DM for 6 dB.

Not covered: common-mode noise (Y caps, CMC impedance: `common-mode-choke`); bands above 30 MHz; ringing or broadband noise. A generic LC section in a resistive system is on `emi-filter-lc`, and post-regulator ripple on `power-supply-ripple-filter`.

## Model and why
- Fourier series of the piecewise-linear current, integrated in closed form per segment. It reduces to AN-2162's 2I·sin(πD)/π and Paul's trapezoid sinc envelope (both tested).
- Buck: pulses of I_out ± ΔI/2 during D·T, linear edges t_r centred on the 50 % points (clipped to fit, with a note). Boost: triangle round I_L = P_in/V_in. Ideal duty D = V_out/V_in or 1 − V_in/V_out. Efficiency enters only P_in.
- Receiver level = |V_A|/2, because the two LISNs share the DM voltage. Shown in dBµV rms (receivers are calibrated to the rms of a sine). AN-2162's peak-across-C_in shortcut reads about 9 dB higher; the page shows it as a separate "hand estimate".
- LISN: 50 Ω ∥ (50 µH + 5 Ω) (CISPR 16-1-2 V-network), 50 Ω ∥ 5 µH (CISPR 25 AN), or ideal 50 Ω. Choosing a standard sets the matching LISN.
- Stability: ‖Z_o‖ = max|Z_f ∥ Z_B| with the supply shorted, against R_N = V_in²/P_in. Status needs ≥ 6 dB. The damping needed for 6 dB comes from inverting Erickson's ‖Z_o‖mm = R₀√(2(2+n))/n. That formula was verified numerically on the EMI Filter LC page.
- Solve: harmonic currents are computed once. `invert` (90 log samples + Brent) finds the smallest root on the rising branch of the worst-harmonic margin.

## Deliberate choices — ask before changing
- "Unfiltered" = the converter with only its own C_in, no damping leg. The required attenuation is the largest (unfiltered − limit) over in-band harmonics (builder).
- The Average limit is the default. A steady harmonic reads the same on every detector. CISPR 32 has no peak limit, so Peak is judged against QP.
- Only harmonics inside limit bands ≤ 30 MHz are judged. CISPR 25 gaps are not judged, which is a real design tool. If no harmonic falls in a band, that is an error with an explanation.
- L_DM is the total discrete DM inductance in the loop. CMC leakage is added as the data-sheet value, taken as the DM loop inductance; this matches the `common-mode-choke` page's L_DM ≈ L_lk.
- No harmonic inside a limit band (CISPR 25 gaps) is a pass for the analysis: the margin shows "no in-band harmonic" and the stability check stays (reviewer, 2026-11-28).
- If the target margin is already met with the solved part at 0, the page fails with "no … needed" rather than showing 0. An exact-target solve has no answer there.
- The AN-2162 hand estimate is shown for buck only: its square-wave assumption does not fit a boost.
- The default L_DM is the solved value (5.936 µH).

## Sources
- TI AN-2162 (SNVA489C, 2013): **verified** from the PDF. Eq. 3 (first harmonic), eq. 4 (C_fa reproduces 4.9 µF and 8.3 µF of examples 1–2 → tested), eq. 6 (C_d ≥ 4C_in, ESR ≈ √(L/C_in)). Its listed C_fb values (2.5, 6.4 µF) do not follow from its own eq. 5, so they are not used.
- CISPR 25 voltage-method Class 5 PK/QP/AV and class steps (10/8/6/6 dB): from memory, **cross-checked** against a published reproduction of the CISPR 25:2016 table (secondary source, not the standard).
- CISPR 32/22 Class A/B mains-port limits, CISPR 16-1-2 50 µH+5 Ω network, CISPR 25 5 µH network: from memory (widely reproduced values), not checked against the standards.
- Erickson & Maksimović 2e ch. 10 (R_N, Middlebrook criterion, damping): from memory. Damping formulas verified numerically.
- Python `dm_ref.py` (numerical Fourier integral on a fine grid plus 2-node nodal analysis, limits coded separately). 157 random states: margin within 0.009 dB (the largest gaps are at margins above 70 dB from the Python integral; they shrink to 9e-5 dB with a finer grid), L_DM and C_x within 6e-7 relative.

## Known limits and open items
- Ideal duty cycle. No DCM, no input-voltage ripple feedback, no switch-node ringing.
- The LISN is the impedance seen at the EUT terminal. The receiver coupling network is ignored.
- Parasitics: C_x ESL, inductor winding C, C_in ESR only. Above ~5 MHz layout dominates (a note appears).
- CISPR 25 FM/VHF bands above 30 MHz are not checked.

## Review history
- Independent review (2026-11-28), fixed:
  - No in-band harmonic was a red error that hid the stability result. Repro: default → f_sw 2.561 MHz → CISPR 25 Class 5. The analysis now passes ("no in-band harmonic", stability kept); sizing L_DM or C_x still has no answer (§5b error, with the core falling back to analysis on a setting switch).
  - Follow-up: sizing with no in-band harmonic was still a red error, and the default solve is L_DM, so the repro (default → f_sw 2.561 MHz → CISPR 25 Class 5) landed on it. The L_DM solve now returns 0 H and the C_x solve 0 F, both valid field values that the model treats as "not fitted", noted "no in-band harmonic: none needed for the limit". The stability check is kept.
  - With a negative target, the "no X capacitor needed" text read "keeps the noise −41.9 dB below the limit". Repro: unstable → Boost 5 → 12 V → ◎C_x, target −60 dB. It now says "over the limit".
  - The unstable example's label now says "60 W out" (the input is 66.7 W).
- Mode-switch harness (473 actions). One **high** flag, fixed: switching Buck → Boost on the default (24 V → 5 V) gave a red error. The type switch now swaps V_in and V_out and keeps the output power. Medium flags left on purpose: typed values that make the design impossible (V_in ÷10 below V_out, V_out max, C_p max, f_sw max with no in-band harmonic) report their own §5b errors. The "roundtrip" flags after f_sw ×10 (C_x 2.2 µF → 0.68 µF) and at L_DM max (0.1 H → 6 mH) are real multiple roots: above the X capacitor's ESL resonance or the inductor's SRF the margin is not monotonic, and the page returns the smallest working part.
- (builder) The LISN help text said 34 Ω at 150 kHz. The model gives 32.7 Ω, so the text now says about 33 Ω.
- (builder) Spectrum limit traces: unnamed per-band series showed blank legend entries. CISPR 25 bands are now named, and CISPR 32 is one series.

## Changelog
- 0.1.0 (2026-11-28) — first release: exact converter input-current spectrum vs CISPR 32/25 limits, L_DM or C_x for a margin, Middlebrook stability with R–C damping.
- 0.1.1 (2026-11-29) — section notes cut to the few that state a convention or a rule across values (style guide §4).
