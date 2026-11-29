# VSWR / Return Loss — design notes

<!-- Read this before changing the calculator. Update it whenever you make a design choice.
     Version: the calculator's `version` in def.ts (SemVer: MAJOR.MINOR.PATCH). -->

**Id:** `rf/vswr-return-loss` · **Version:** 0.1.0 · **Files:** `model.ts`, `def.ts`, `theory.ts`, `index.ts`, `tests/calc-vswr-return-loss.test.ts`

## Purpose and scope
Convert among VSWR, |Γ|, return loss, mismatch loss, reflected % and transmitted %, and a real load resistance;
give both resistive loads (Z₀·S and Z₀/S) for that |Γ|, the standing-wave V_max/V_min, and the mismatch
uncertainty and mismatch-loss range with a source of given VSWR. Magnitudes only: complex loads, Γ phase, matching
and line transformation are the Smith Chart page (`rf/smith-chart`), linked in the theory.

## Model and why
- Pozar 4th ed. §2.3: Γ = (Z_L − Z₀)/(Z_L + Z₀), S = (1+|Γ|)/(1−|Γ|), RL = −20·log|Γ|, ML = −10·log(1−|Γ|²).
- Source–load mismatch (Pozar §2.6; Agilent AN 1449-3): P_L/P_Z₀ = (1−|Γ_L|²)/|1−Γ_sΓ_L|², phases unknown, so
  the power lies between −20·log(1+ρsρL) and −20·log(1−ρsρL) dB of the matched-source value; mismatch loss vs
  available power uses (1−ρs²)(1−ρL²)/(1∓ρsρL)².
- Precision: 1−ρ² as (1−ρ)(1+ρ) near 1; ML by log1p for small ρ; ML → ρ by expm1. |Γ| > 1−10⁻¹² snaps to 1 and
  < 10⁻¹⁵ to 0 (beyond double resolution), so the boxes can show ∞ cleanly.

## Deliberate choices — ask before changing
- **"Type any one form" (`given`) with ∞ allowed in computed boxes.** A perfect match has RL = ∞, a total
  reflection VSWR = ∞, ML = ∞, R = ∞. The core writes back only finite values, so `sync` writes every computed
  form (including ±∞) and the result items carry no `solved` flag (result keys are `vswrOut`, `rlOut`, …).
  `onUnsolve` on a box showing ∞ starts it at its largest finite limit. (builder, 2026-11-29)
- ◎ on the input row hands over to the first form with a finite value (other, RL, |Γ|, reflected %), so ◎ on
  |Γ| = 1 does not make VSWR = ∞ the input (harness, 2026-11-29). Harness rerun: no flags.
- **The load-resistance box shows the value above Z₀** when computed; the one below Z₀ is in the results. A
  typed R below Z₀ draws the standing wave with a minimum at the load.
- **Uncertainty sign convention:** each limit carries the sign of the power change (+0.23/−0.22 dB for 1.3 and
  1.5); the textbook "20·log(1 ± ρsρL)" has the same magnitudes with the signs swapped. Explained in the theory.
- Field limits chosen so every computed value fits: VSWR ≤ 10¹¹, RL ≤ 300 dB, ML ≤ ≈104 dB, R ≤ 10²⁰ Ω (a computed
  VSWR within the 10⁻⁴ rounding margin above 10¹¹ is shown as 10¹¹).
- Transmitted % cannot resolve |Γ| below ~10⁻⁴ (100 − 10⁻¹⁰ % in a double): the round-trip test skips it there.
- Graphs: RL and ML vs VSWR 1–100 (log x); mismatch-uncertainty band vs load VSWR. Reference table VSWR 1.05–10.
- Drawing: source (muted), line, load, and the |V(z)| envelope over 1¼ λ with V_max/V_min; incident and reflected
  arrows (red at total reflection).

## Sources
- Pozar §2.3, §2.6 — from memory (standard results), checked numerically by brute force over phases.
- Agilent AN 1449-3 — cited from memory for the mismatch-uncertainty usage; not opened.
- Feature checklist: another calculator's page (six linked forms, reference table, worked RL 14 dB example).

## Self-checks (2026-11-29)
- Python `vswr_ref.py`: 420 random states (each of 7 forms; Z₀ 0.01 Ω–100 kΩ; R from Z₀/1000 to 1000·Z₀; source
  VSWR 1.001–33), uncertainty by brute force over 2000 phases; worst relative deviation 1.8e-12.
- Round trip of every form at six |Γ|; fuzz 420 runCompute states (computed boxes in range or ∞).

## Known limits and open items
- Real Z₀ only. Lossy-line effects (RL improvement by cable loss) are in the theory text only.

## Review history
- Uncertainty notes now also give the textbook 20·log(1 ± ρsρL) values next to the signed power change (comparison with AN 1449-3 tables).
- Typed values past float resolution collapsed to ∞ (VSWR 5·10¹² → "∞ : 1", ML 150 dB → ∞): VSWR limited to 10¹¹, ML to its value there (≈ 104 dB); total reflection above |Γ| = (1.0001·10¹¹ − 1)/(1.0001·10¹¹ + 1).
- API `given: 'vswr'` while VSWR was ∞ gave "VSWR is not a number." with every box "—": sync now applies the ◎ fallback.
- Open load with source VSWR 10⁶ showed +114/−6 dB uncertainty relative to zero delivered power: suppressed ("no power reaches the load") when |Γ_L| = 1.
- Diagram: "R_L" touched "|Γ| 0.2"; label and value now placed by hand.

## Changelog
- 0.1.0 (2026-11-29) — first release: VSWR/|Γ|/RL/ML/power conversion, resistive loads, mismatch uncertainty.
