# Power Amplifier Efficiency — design notes

<!-- Read this before changing the calculator. Update it whenever you make a design choice.
     Version: the calculator's `version` in def.ts (SemVer: MAJOR.MINOR.PATCH). -->

**Id:** `rf/power-amplifier-efficiency` · **Version:** 0.1.0 · **Files:** `model.ts`, `def.ts`, `theory.ts`, `diagram.ts`, `index.ts`, `tests/calc-power-amplifier-efficiency.test.ts`

## Purpose and scope
Measured PA figures (drain efficiency, PAE, total efficiency, line-up efficiency with a driver, DC power, dissipation and the heat to remove) from P_out, gain, V_DC and I_DC; the ideal class limit (A/AB/B/C by conduction angle, F with 3rd harmonic, ideal E and F); ideal class A/B efficiency at an output back-off and the average efficiency of a Rayleigh-envelope (OFDM) signal at a PAPR. Solve for PAE (analysis), I_DC, P_out or gain from a PAE target. Junction temperature is not computed (no θ inputs): the heatsink pages do that from the heat figure.

## Model and why
- η_D = P_out/P_DC, PAE = (P_out − P_in)/P_DC, η_tot = P_out/(P_DC + P_in), P_diss = P_DC + P_in − P_out (Raab et al. 2002). The drive power is counted in the dissipation (other calculators leave it out; it is real heat in a low-gain stage).
- Class limit: reduced-conduction-angle Fourier analysis (Cripps 2006 ch. 3), η = (α − sin α)/(2(2 sin(α/2) − α cos(α/2))); Taylor series below 0.05 rad (cancellation), continuity tested. 1 − cos(α/2) is written 2 sin²(α/4).
- Class F with 3rd-harmonic peaking: (π/4)(2/√3) = 90.7 %. Checked by a brute-force search for the largest a₁ with V_DC − a₁cos θ + a₃cos 3θ ≥ 0 (Python: a₁ = 1.15467 at a₃ ≈ a₁/6).
- Back-off: η_A = ½·10^(−OBO/10), η_B = (π/4)·10^(−OBO/20). Rayleigh average: closed forms with E[min(r,a)²] = 2σ²(1 − e^(−u)) and E[min(r,a)] = σ√(π/2)·erf(√u) (clipped at the peak), derived by the builder and checked by numerical expectation in Python.
- Solves are closed-form inverses of PAE = P_out(1 − 1/G)/(V_DC·I_DC).

## Deliberate choices — ask before changing
- Inputs P_out and **gain** (not P_in): designers think in gain; P_in is a result. (builder, 2026-11-29)
- PAE is the solved box by default and is the target when solving for I_DC, P_out or gain (clock-jitter TJ pattern). Its field range is −10⁶ … 100 % so negative PAE (gain < 0 dB) is a real answer, shown with a warning, not an error.
- Energy check: P_out > P_DC + P_in is refused; η_D > 100 % is allowed with a warning (possible at low gain). η_D above the class maximum is a warning, not an error.
- Class AB angle must be 180–360°, class C below 180°; the class select moves the angle into range (240° / 150°) so a class switch never makes a red error.
- Back-off and PAPR curves are only for ideal A and B (the brief asked for those; AB/C/E/F with fixed bias have no simple back-off law). A note says so.
- The PAPR warning fires when the Rayleigh envelope exceeds the peak > 1 % of the time (PAPR < 6.6 dB).
- No thermal ladder: there are no θ inputs, so no thermal circuit is drawn (§7a rule does not apply). The heat is drawn as a dashed red arrow from the transistor.
- Default: 10 W class-AB GaN stage, 28 V, 0.75 A, 15 dB gain (η_D 47.6 %, PAE 46.1 %).

## Sources
- Cripps, *RF Power Amplifiers for Wireless Communications* 2nd ed. (2006) ch. 3 and 7 — equations from memory, **verified numerically** (Python quadrature of the truncated cosine reproduces the closed form to 1e-12; class B π/4, class A 50 %).
- Raab et al., IEEE T-MTT 50(3) 2002 (definitions) and Raab 1986 (average efficiency) — from memory; the Rayleigh closed form was derived here and verified numerically, not taken from the paper.
- Sokal & Sokal 1975 (class E, 100 % ideal) — from memory.
- Published worked example: none found with full numbers; the test uses the textbook limits (50 %, 78.5 %, 90.7 %, 2/√π average gain) as the reference.

## Known limits and open items
- Ideal-device limits only: no knee voltage, no harmonic-termination loss, no Doherty/ET/outphasing back-off models.
- Harmonics reaching the load are not separated from P_out.

## Review history
- Harness (builder, 2026-11-29): switching the driver on in the class-C example was a red error (default 1.5 W driver DC power < 3.2 W drive needed) → the toggle now gives the driver the DC power of a 30 % efficient stage when it is too small. AB/C angle bounds made inclusive (AB 180–360°, C ≤ 180°) so a value clamped to 360° is valid for AB. Remaining medium flags are typed impossible states (P_out > P_DC + P_in, driver underpowered, solved I_DC out of range): legitimate red errors.
- Review 2026-11-29: a typed PAE was printed raw in error and note text ("target PAE (49.77245330810547 %)") → 4 significant digits (`fPae`), regression test.
- Review 2026-11-29: reviewer flagged the α⁴ (α⁵ overall) Taylor coefficient of I_DC as 1/5376. **Not changed**: an exact rational expansion of 2 sin(α/2) − α cos(α/2) = α³/12 − α⁵/480 + α⁷/53760 gives α⁴/4480 relative; a test now pins the series branch to a 12-term Fraction sum at α = 0.04 (1/5376 would miss it by 9e-11).
- Review 2026-11-29: examples `ofdm-backoff`, `gain-needed` (and the others) were partial states → every example now spreads `defaults()`; test computes them without merging.
- Review 2026-11-29: numbers in the drawing use a real minus sign.

## Changelog
- 0.1.0 (2026-11-29) — first release: PA efficiency figures, class limits vs conduction angle, A/B back-off and OFDM average efficiency, solve for I_DC/P_out/gain.
