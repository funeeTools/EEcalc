# Q Factor — design notes

<!-- Read this before changing the calculator. Update it whenever you make a design choice.
     Version: the calculator's `version` in def.ts (SemVer: MAJOR.MINOR.PATCH). -->

**Id:** `rf/q-factor` · **Version:** 0.1.0 · **Files:** `model.ts`, `def.ts`, `diagram.ts`, `theory.ts`, `index.ts`, `tests/calc-q-factor.test.ts`

## Purpose and scope
Q of a single inductor or capacitor (X/ESR, or 1/tan δ), its series ↔ parallel equivalent and the bandwidth it would
give if resonated; and the resonator relations Q_L/Q_U/Q_E ↔ bandwidth ↔ insertion loss of a two-port resonator,
including extracting Q_U from a measured bandwidth and loss. A full lossy RLC with tank analysis is the lc-resonance
page; reactance alone is reactance-calculator.

## Model and why
- Component: series model Q = |X|/ESR; R_p = R_s(1+Q²), X_p = X_s(1+1/Q²); exact half-power points
  f₀(√(1+1/4Q²) ∓ 1/2Q) (not f₀ ± BW/2, which other calculators show).
- Resonator: 1/Q_L = 1/Q_U + 1/Q_E (Pozar eq. 6.22), symmetric two-port: |S21(f₀)| = Q_L/Q_E = 1 − Q_L/Q_U,
  |S11| = Q_L/Q_U, single-pole S21(f). Derived from the port conductances (in the theory); exact for a lumped resonator.
- All solves are closed-form inverses, so round trips are exact to rounding.

## Deliberate choices — ask before changing
- Two modes in one page (builder, 2026-11-29): “Q of a part” (solve Q, ESR, tan δ, f, L or C) and “Resonator”
  (two of Q_U, Q_E, BW, IL given, the other two computed). Resonator mode has **two computed boxes** at once
  (solvedWhen/onSolve/onUnsolve on qE and il): bw → (BW, IL); qE → (Q_E, IL); qU → (Q_U, Q_E).
- Q_E is the external Q of both ports together; IL formula assumes equal coupling at both ports (stated in notes).
- With the loss given as tan δ, ◎ on f or C switches the loss to the equivalent ESR (tan δ·X_C, same Q) and solves with
  the ESR held (harness flagged the former ◎-click error as high). Via the API (solveFor without the switch) it is still an error.
- Harness medium flags kept: typed extreme values (field min/max, ×10) whose solved partner leaves its range, or a
  bandwidth narrower than f₀/Q_U — real impossibilities of typed numbers, reported with their own messages.
- Q-vs-f graph holds the ESR (or tan δ) constant — stated in its subtitle; real ESR rises with f.
- Mode switch, part switch or loss-form switch returns to the analysis option (style guide §5a).
- Defaults: 100 nH chip inductor, 1 Ω at 100 MHz → Q 62.8 (typical 0603 wire-wound). Resonator defaults Q_U 500, Q_E 50 at 1 GHz.
- The other calculator’s Q “target 50” PASS/FAIL badge was not copied: a target is meaningful only per application.

## Sources
- Pozar, Microwave Engineering 4th ed., §6.1–6.2 — from memory (well-known relations; equation number 6.22 from memory).
- Matthaei, Young & Jones 1964 ch. 11; Hong & Lancaster 2001 — cited for Q_E/Q_U extraction; from memory.
- Bowick, RF Circuit Design (series–parallel transformation) — from memory.
- Alexander & Sadiku ch. 14 series RLC example (R 2 Ω, L 1 mH, C 0.4 µF: ω₀ 50 krad/s, Q 25, BW 2 krad/s) — the same
  example the lc-resonance page uses; reproduced in a test.
- Independent Python re-implementation (scratch R5/py/refs.py), 480 points, all solve options: max rel. error 5e-14.

## Known limits and open items
- No self-resonance, no frequency-dependent ESR model, no Cohn multi-resonator dissipation-loss formula (could be added
  with g-values from the filter page).
- Unequal port coupling (asymmetric Q_E1 ≠ Q_E2) not modelled.

## Review history
- Builder self-check: resonator 'mode' select used analysisOf(state) before the value was set in a unit test; now uses the new value.
- Harness (1398 actions after fixes): no high/medium flags except 17 typed-value errors (legit, see above). First run had 2 high (◎ f/C with tan δ) → onSolve switch.
- Diagram: L_p/R_p two-line labels with subscripts overlapped (TT) → single-line labels; “port 1” clipped → moved inside.

- Review (2026-11-29): “Loss given as” DF → ESR used the stale default ESR (C0G example Q 1000 → 15.92) → the select
  now converts ESR ↔ tan δ at the present f and C; resonator-mode input errors explained component Q (X/ESR) → own text.

## Changelog
- 0.1.0 (2026-11-29) — first release: component Q (ESR or tan δ), series↔parallel, resonated BW; resonator Q_L/Q_U/Q_E, BW, IL, Q_U extraction.
