# Return Loss Measurement Error — design notes

<!-- Read this before changing the calculator. Update it whenever you make a design choice.
     Version: the calculator's `version` in def.ts (SemVer: MAJOR.MINOR.PATCH). -->

**Id:** `rf/return-loss-error` · **Version:** 0.1.0 · **Files:** `model.ts`, `def.ts`, `theory.ts`, `index.ts`, `tests/calc-return-loss-error.test.ts`

## Purpose and scope
Worst-case error of a scalar or uncorrected return-loss (VSWR) measurement caused by the coupler/bridge
directivity, the test-port source match, an optional lossy test cable and an optional adapter: measured RL range,
worst-case error, the directivity needed for a target error, and the largest RL measurable within a target. Not
covered: vector-corrected residuals beyond "enter the residual directivity", reflection tracking, noise.

## Model and why
- One-port error model Γ_m = E_D + Γ/(1 − E_SΓ) with tracking normalised to 1 (Agilent AN 1287-3). With all
  phases unknown the exact bounds are |Γ_m|max = d + ρ/(1−sρ) and |Γ_m|min = max(0, ρ/(1+sρ) − d, d − ρ/(1−sρ)).
  The usual app-note expression ρ ± (d + sρ²) is the first-order form; it is shown as a secondary result and the
  tests check that the difference is exactly s²ρ³/(1−sρ). Chosen over the first-order form because it stays
  right for poor source match and large ρ.
- Cable (one-way α, well matched, normalised at its far end): d × 10^(2α/20), s × 10^(−2α/20). Adapter at the DUT:
  ρ_a added to both d and s. These are the standard worst-case bounds (reviewer, 2026-11-29): exact for a matched
  cable (2α each way: a pad improves source match and degrades directivity by twice its loss); the adapter term
  ignores the adapter's own loss and second-order terms.

## Deliberate choices — ask before changing
- **Solve options:** worst-case error (analysis), directivity needed, largest measurable RL; Brent inversion via
  `invert` on the same bounds. For the directivity the largest root is taken (above it every directivity meets the
  target); for the RL the largest root (the error can first fall with RL when the source match dominates).
- **An infinite error is a real answer** (a null is possible when d is between ρ/(1+sρ) and ρ/(1−sρ)). `sync`
  writes ±∞ into the error box; ◎ on directivity or RL from there resets the target to 1 dB.
- **Solves stay on the meaningful branch** (fixed after the harness, 2026-11-29): the directivity search starts where
  the leakage drops below the device's reflection, and the RL search stops where it rises above it. Beyond those
  points a null is possible and the reading follows the leakage, so an "error equal to the target" there means
  nothing (the first version returned D = 3.5 dB or RL = 28 dB on that branch). A target looser than the error just
  above the null returns that directivity. A 0 dB target is an input error.
- Kept harness flags: red errors after ◎ from states where an adapter reflects more than the device (adapter 2–14
  dB on a 20–30 dB load) or the leakage exceeds the reflection: no meaningful answer exists and the ◎ click asked
  for one (§5a). Round-trip "failures" from the null example: its error is ∞, so ◎ starts from a 1 dB target.
- Source match and adapter are optional (blank = ideal / none), minimum 1 dB (0 dB is an open or short and always
  failed); cable loss 0 = none.
- Graphs: measured RL band vs true RL with the ideal line and the directivity level; error (reads high / low) vs
  directivity with the target. Table: error at RL 6–40 dB with pass/warn/fail at 1 dB / 3 dB.
- Drawing: block diagram source → coupler (leakage arrow to the detector, red when d ≥ ρ/2) → cable → adapter → DUT.
- Defaults RL 20 dB, D 35 dB, source match 30 dB (reads 18.56 … 21.73 dB), matching the feature checklist.

## Sources
- Agilent AN 1287-3 (one-port error model) and AN 1287-2 (directivity) — from memory, not opened; the bound is
  derived from the model, and checked by brute force over the E_S and Γ phases.
- Pozar §7.1 (coupler directivity definition) — from memory.
- Feature checklist: another calculator's page (RL, D, source match inputs; RL_min/RL_max, error, chart vs D).

## Self-checks (2026-11-29)
- Python `rle_ref.py`: 200 random states (RL 0–50, D 10–70, optional source match, adapter, cable), E_S and Γ
  phases brute-forced on a 72 × 72 grid; worst relative deviation 1.0e-13.
- Exact = first order with an ideal source match (D 40, RL 20 → 19.17 … 20.92 dB). Solve round trips at 4 setups.
  Fuzz 360 runCompute states: solved setups always meet the target.

## Known limits and open items
- Cable and adapter rules are first-order worst-case additions; reflection tracking error is not modelled.

## Review history
- The source-match error mentioned an adapter when there was none (source match 0 dB, no adapter); field minimum now 1 dB.
- Largest RL with a target above every reachable error (10⁴ dB) reported "smallest error 227.91 dB, at 35 dB"; it now returns the RL just below the null, and the no-solution message reports the real minimum.
- "Even a perfect coupler leaves 3.3 dB" at RL 190 dB, target 0.1 dB, ideal source: that was the 200 dB search cap; the perfect-coupler check now uses no leakage, and the cap has its own message.
- Null directivity above 200 dB (RL 185 dB, cable 10 dB, target 10 dB) gave a reversed Brent bracket and 202.6 dB on the wrong branch; now the 200 dB message.

## Changelog
- 0.1.0 (2026-11-29) — first release: RL measurement band and worst error from directivity, source match, cable and adapter; directivity and largest RL for a target.
