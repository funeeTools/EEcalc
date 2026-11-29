# Reactance Calculator — design notes

<!-- Read this before changing the calculator. Update it whenever you make a design choice.
     Version: the calculator's `version` in def.ts (SemVer: MAJOR.MINOR.PATCH). -->

**Id:** `rf/reactance-calculator` · **Version:** 0.1.0 · **Files:** `model.ts`, `def.ts`, `theory.ts`, `index.ts`, `tests/calc-reactance-calculator.test.ts`

## Purpose and scope
Reactance of one part (L or C) at a frequency, and of an L–C pair in series or parallel with an optional loss
resistance; solve L, C or f for a target reactance; impedance, admittance, Q, the frequency where X_L = X_C and
the equivalent single L or C of the pair. Distinct focus from `general/lc-resonance` (resonance, Q, bandwidth,
response around f₀), which the theory links. No E-series tables; the nearest preferred value is in the card note.

## Model and why
- Phasor impedances (Hayt, Kemmerly & Durbin, ch. 10): X_L = ωL, |X_C| = 1/(ωC); series Z = R + j(ωL − 1/ωC);
  parallel Y = 1/R + j(ωC − 1/ωL), the lossless pair X = ωL/(1 − ω²LC).
- Inverses are exact algebra on the same equations (linear in L or C; quadratics in ω written without
  cancellation), not a second approximate formula, so round trips are exact.

## Deliberate choices — ask before changing
- **Two target fields:** `xMag` (|X|, positive, single parts: users think of X_C as a positive number) and `xNet`
  (signed, the pair, without R). The analysis option depends on the circuit (`solve.analysis` is a function); the
  circuit select resets `solveFor` to it (targets do not carry over). (builder, 2026-11-29)
- R does not enter the target: series R adds to Z only; R_p across the pair would make Im Z non-monotonic.
- A parallel pair at resonance has X = ±∞: `sync` writes it into the box (the core writes only finite values).
- No-solution cases explain the limiting part: a series C only lowers the reactance of L, a capacitive parallel
  pair is always above the capacitor's own |X|, a parallel pair has X = 0 only at DC.
- Warning when the solved part sets < 0.1 % of the reactance (ill-conditioned: the other part dominates); the
  Python comparison skips those 23 of 600 states for the same reason.
- `sync` moves an unknown the circuit does not show (API, stale state) to the analysis option (§5a, harness).
- When the other part alone gives the target to nine digits the page says the solved part cannot be found from
  it (harness: a 10¹⁷ Ω target with a 0.1 fF capacitor). Kept harness flags: that error after ◎, round trips at
  ill-conditioned states (19 Hz with 100 nH and 10 pF: the inductor sets 10⁻¹⁴ of X), "unreadable" values in units
  the user picked (aF, fH), and typed numbers at the field limits.
- Graphs: |X| vs f (log-log) of each part, of the pair, and |Z| with R; phase of Z. Drawing: the circuit with the
  source at f, solved part green.

## Sources
- Hayt, Kemmerly & Durbin, 8th ed., ch. 10 — from memory (standard results). IEC 60063 E-series via core.
- Feature checklist: another calculator's page (X_L, X_C and f_res from f, L, C; graph of X_L vs f).

## Self-checks (2026-11-29)
- Python `react_ref.py`: complex impedance from jωL and 1/(jωC), unknowns by log-bisection (not the closed forms);
  577 states over 4 circuits × every solve option; worst relative deviation 7.2e-11 (bisection tolerance).
- Round trips of L, C and f in six circuits ≤ 1e-9; fuzz 400 runCompute states.

## Known limits and open items
- Ideal parts: no SRF, ESL of capacitors only via the series circuit, no DC-bias or current derating.

## Review history
- The "choose a frequency near …" hint used a 1 nH / 1 pF placeholder for the solved part (series 100 nH + 10 pF at 100 MHz, solving L for −X_C: said 1.59 GHz, real f₀ 159 MHz); it now uses the entered value.
- Parallel pair, target 0 Ω, solving C or L said "an inductive pair is always above 62.83 Ω"; it now says zero needs DC.
- At exact parallel resonance the display read "−2.2518e+5 TΩ" / "j0.003469 fS"; |1 − ω²LC| < 10⁻¹² now snaps to resonance (X = ∞, B = 0).
- Diagram: the R_p and R_s subscripts touched their values (trap and decap examples); labels placed by hand.

## Changelog
- 0.1.0 (2026-11-29) — first release: reactance of L, C and L–C pairs; solve L, C or f for a reactance.
