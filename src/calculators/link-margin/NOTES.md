# Link Margin — design notes

<!-- Read this before changing the calculator. Update it whenever you make a design choice.
     Version: the calculator's `version` in def.ts (SemVer: MAJOR.MINOR.PATCH). -->

**Id:** `rf/link-margin` · **Version:** 0.1.0 · **Files:** `model.ts`, `def.ts`, `diagram.ts`, `theory.ts`, `index.ts`, `tests/calc-link-margin.test.ts`

## Purpose and scope
How much fade margin a link *needs*: fade margin ↔ availability/outage for Rayleigh, Rician (K), log-normal
shadowing and their composite, with L-branch selection or MRC diversity, plus the margin left after a given
budget margin. The margin a link *has* is computed on `rf/rf-link-budget`. Other calculators' "link margin"
page is a free-space budget (P_t + gains − FSPL − losses − sensitivity); that feature set lives on the link-budget
and FSPL pages here, and this page deliberately takes the fading-statistics focus the roadmap brief asked for.

## Model and why
- x = 10^(−M/10). Rayleigh 1 − e^(−x); Rician = non-central χ² (2 dof) CDF = 1 − Q₁(√2K, √(2(K+1)x)), computed as
  the Poisson mixture Σ Pois(j;K)·P(j+1,(K+1)x) (positive terms: no cancellation at 1e-12 outages).
- MRC of L Rician branches: Σ Pois(j;LK)·P(L+j,(K+1)x) (Erlang for Rayleigh); selection P₁^L.
- Log-normal alone: Q(M/σ). Composite (Suzuki): fast-fading outage averaged over N(0,σ²) dB shadowing of the local
  mean, by a trapezoid on a 0.2 dB grid of the local margin (f shared across solver/graph calls) for every
  branch count: the fast-fading edge is steep for high K or many branches and Gauss–Hermite nodes miss it
  (see Review history). Shadowing is common to all branches.
- Margin for an availability: Brent on log P_out(M) over −150…150 dB (negative margins are real answers for
  low availabilities with wide shadowing).
- Accuracy vs the independent Python reference (generalised Marcum-Q Bessel series; composite by a converged
  0.05 dB trapezoid): fast fading and log-normal ≤ 1e-6 dB / 1e-7 relative; composite one branch ≤ 1e-3 relative vs a 0.01 dB trapezoid (review);
  composite with diversity ≤ 2.6e-4 dB in margin, ≤ 0.12 % in outage (21 points).

## Deliberate choices — ask before changing
- Inputs: fast-fading select + K (dB) + σ (0 = none) + L + combining, rather than one "model" select, so the
  combination is automatic (builder, 2026-11-29).
- Choosing "None (shadowing only)" with σ = 0 sets σ = 8 dB (select `apply`), so a switch never lands on the
  "never fades" error; typing σ = 0 with no fast fading is an error.
- K capped at 20 dB: beyond it the fades are < 1 dB and the Poisson window gets expensive.
- Availability field has `digits: 10` (nines must show); the solved availability card uses enough decimals for the nines.
- Defaults: Rayleigh + 6 dB shadowing, 99 %, budget margin 25 dB → needs 24.0 dB, 1.0 dB spare.
- Diagram: a fading sketch (fixed sum of sinusoids shaped by the model) with mean, threshold and red fades; it
  is an illustration, the numbers in its caption are the computed ones.
- Compute time: ≤ 20 ms typical; Rician (K ≥ 12 dB) + shadowing with 6–8 branches up to ~200 ms (graph and
  table solves; the first f-grid of a model dominates).
- Harness (2026-11-29): remaining medium flags are typed-number errors (availability ×10 ≥ 100 %, min 0 %,
  non-whole branch counts, σ = 0 with no fast fading) — legitimate errors for typed values. After the review a
  medium "roundtrip" flag on margins beyond the 1e-12 outage cap (150 dB → 127 dB) is expected and kept.

## Sources
- Rappaport 2nd ed. §4.9.2, §5.6; Goldsmith 2005 §3.2.4, ch. 6–7; Simon & Alouini 2nd ed. eq. 2.16, ch. 9;
  Proakis 5th ed. §2.3; Stüber 3rd ed. §2.4.2; Numerical Recipes (gauher, erfcc) — all from memory (standard results).
- No published worked example with Rician/composite numbers was available; tests use the closed forms
  (Rayleigh, Erlang MRC, selection, Q-function 1.2816σ) and the independent Python reference
  (scratchpad R3/py/lm_ref.py: generalised Marcum-Q Bessel series, numeric pdf integration).

## Known limits and open items
- Branches assumed independent and equal; no correlation coefficient input.
- Rain fading statistics (ITU-R P.530/P.837) not modelled.

## Review history
- 0.1.0 review (2026-11-29): one-branch composite used 40-node Gauss–Hermite and missed the high-K Rician edge (K 20 dB, σ 12 dB, M 40 dB: 2.58e-4 vs 4.42e-4; K 18 dB, σ 7.35 dB, 99.9 %: 23.36 vs 22.91 dB) → trapezoid grid for all composites.
- 0.1.0 review: margins below −30 dB were reported as "above 150 dB" (log-normal σ 20 dB, 0.01 % → really −74 dB) → range −150…150 dB and a separate below-range message.
- 0.1.0 review: availability solve wrote exactly 100 % (Rician K 20 dB, 30 dB margin) so ◎ back to the margin gave a red error → written value capped at 99.9999999999 %.
- 0.1.0 review: in the availability solve the budget was compared with the typed margin (SHORT, "short of the 150 dB") and the nines warning fired → both only in the margin solve.
- 0.1.0 review: "Fast fading + shadowing, 1 branch" repeated the result when L = 1 → shown only with diversity.

## Changelog
- 0.1.0 (2026-11-29) — first release: fade margin ↔ availability for Rayleigh / Rician / log-normal / composite with
  SC or MRC diversity, budget-margin check, outage and diversity graphs, margin table.
