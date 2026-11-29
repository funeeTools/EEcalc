# Balun Transformer — design notes

<!-- Read this before changing the calculator. Update it whenever you make a design choice.
     Version: the calculator's `version` in def.ts (SemVer: MAJOR.MINOR.PATCH). -->

**Id:** `rf/balun-transformer` · **Version:** 0.1.0 · **Files:** `model.ts`, `def.ts`, `diagram.ts`, `theory.ts`, `index.ts`, `tests/calc-balun-transformer.test.ts`

## Purpose and scope
Matching a resistive source to a resistive load, and feeding a balanced load, with seven types: λ/4 transformer (1–4 sections, binomial or Chebyshev), Guanella 1:1 and 1:4, Ruthroff 1:4 (unun), λ/2 coax 4:1 balun, λ/4 sleeve balun, wound transformer. Each gives its dimensions/turns and the exact response of its ideal equivalent circuit; the drawing follows the type.
Not covered: complex loads, ferrite core selection and loss, winding capacitance/leakage (the real HF limits of wound parts), Ruthroff balun connection, 1:9 and other ratios of TL transformers.

## Model and why
- λ/4 and multi-section: Pozar 4e §5.5–5.7 small-reflection designs (binomial ln formula; Chebyshev sec θm and Γ_n from the cos-expansion of T_N), then the exact line cascade for the band. Design bandwidth (formula) and exact bandwidth both reported.
- Guanella 1:1 / 1:4: ideal chokes, so Z_in = Z_line(ℓ; Z_L) and ½Z_line(ℓ; Z_L/2) — exact for that assumption.
- Ruthroff 1:4: builder’s solution of the TL equations with the bootstrap connection (V₁ = V_in, load across V_in + V₂, I_in = I₁ + I₂); checks: Z_L/4 at βℓ → 0; independent Python agrees to 4e-16. The lower winding’s inductance L_w shunts the input (it is connected straight across it), included in the response: corner (Z_S‖Z_L/4)/(2πL_w).
- Guanella with floating balanced load: the match does not depend on L_w; L_w is shown only as the choking reactance at f₀ (no invented "×10" rule).
- λ/2 coax balun: exact nodal solution of the loop line plus load.
- Sleeve: shorted coaxial stub Z_s = (η₀/2π√εr)ln(D/d), |Z_cm| = Z_s|tan βℓ|; band where |Z_cm| ≥ the user’s choking target.
- Wound: n = √(Z_L/Z_S), N_s rounded to whole turns (actual ratio used), magnetising inductance across the primary.

## Deliberate choices — ask before changing
- Scope chosen by builder R4 (2026-11-29) as "resistive matching and baluns"; the other calculator only gives N = √(Z_L/Z_S).
- No solve-for: synthesis page; line impedance field 0 = optimum (zeroHint "optimum").
- Default: Ruthroff 1:4, 50 → 200 Ω, 0.5 m of 100 Ω line, VF 0.7, L_w 10 µH, 14.2 MHz (HF 4:1 unun) — shows both a low and a high band edge.
- Chebyshev falls back to binomial (with a warning) when Γm is looser than the whole step (sec θm ≤ 1).
- Mismatch-loss axis capped at 10 dB (12 dB clip) so full reflections do not squash the plot.

## Sources
- Pozar §5.5–5.7, examples 5.6 (binomial 54.5/70.7/91.7 Ω, 70 %) and 5.7 (Chebyshev ≈ 57.5/70.7/87.0 Ω, 101 %) and Table 5.2 (1.1475, 1.7429): **from memory**; the page’s values agree with the first two to the printed digits and with Table 5.2 to 0.2 %.
- Guanella 1944, Ruthroff 1959, Sevick, Stutzman & Thiele, Balanis §9.7: citations from memory; physics derived from the line equations and checked independently in Python.
- Python (scratch R4/ref.py) at 90 qw, 90 TL, 60 coax, 60 sleeve states: all ≤ 3e-13 relative.

## Known limits and open items
- HF limits of TL transformers only from line length; winding capacitance, core loss and lead lengths not modelled (warning beyond λ/8).
- Sleeve impedance at f₀ is ideal (infinite); real peak is loss-limited.
- Possible additions: complex load for the λ/4 transformer, core A_L presets, 1:9 Guanella.

## Review history
- (review 2026-11-29) band finder used a fixed 400-point log grid that never tested f₀: a narrow band (sleeve, 1.24 GHz, D/d 1.36, εr 1.44, 8 kΩ, ≈ 3.1 MHz) was reported "not met". Now walks out from f₀ (step 1e-7 doubling to 1 %) and bisects; regression tests for sleeve and λ/2 balun.
- (review 2026-11-29) sleeve drawn as a closed rectangle (feed end looked shorted): now open at the feed end, labelled.
- (builder) Chebyshev `sections()` called directly with sec θm ≤ 1 returned equal impedances (found by the Python comparison): now falls back to binomial inside the model too.

## Changelog
- 0.1.0 (2026-11-29) — first release: seven transformer/balun types with exact ideal-circuit responses and drawings.
