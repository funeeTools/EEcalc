# Series, Parallel & Current Divider — design notes

<!-- Read this before changing the calculator. Update it whenever you make a design choice.
     Version: the calculator's `version` in def.ts (SemVer: MAJOR.MINOR.PATCH). -->

**Id:** `general/resistor-network` · **Version:** 0.1.0 · **Files:** `model.ts`, `def.ts`, `diagram.ts`, `theory.ts`, `index.ts`, `tests/calc-resistor-network.test.ts`

## Purpose and scope
1 to 8 resistors, all in series or all in parallel: R_eq, each part's V, I, P and share, worst-case and RSS
tolerance of R_eq, and one resistor solved for a target R_eq, current share or branch current, rounded to an
IEC 60063 value. Drives: none, ideal voltage, ideal current, voltage source with R_s. Replaces
`general/series-parallel-resistor` and `general/current-divider`. Not covered: mixed networks (reduce one group at a
time), C/L/AC, best two-resistor search, "set R_j so branch k gets X". Dividers: `power/voltage-divider`.

## Model and why
Kirchhoff's laws (Horowitz & Hill §1.2.2; Alexander & Sadiku §2.5–2.6): R_eq = ΣR or 1/ΣG; drive gives V_net and
I_tot (Thévenin source I = V_s/(R_s + R_eq) for either connection); parts V = I·R (series) or I = V/R (parallel).
Solves are closed-form inverses (model.ts header). Worst case exact (R_eq monotonic in each R_i); RSS with log
sensitivities. DC, ideal resistors.

## Deliberate choices — ask before changing
- **R_s applies to series too** (builder 2026-12-05): a voltage source with internal resistance is a Thévenin source
  for any load; in series R_s is one more resistor in the loop (lower current, its own share of the voltage).
  One drive list for both connections: none / voltage across / current through / voltage source with R_s.
- **One E-series rule** (builder 2026-12-05): limit = max(tolerance of the solved part, 0.5 %) for every target
  (R_eq, share, I_k), replacing the old current divider's flat 1 %. Headline "Nearest" card warns above the limit;
  candidate rows (the bracket just below and above) green ≤ limit/2, yellow ≤ limit, red beyond.
- Solve model: `solveFor` ∈ req (analysis) / rReq / rShare / rI; `k` is the **id** of the solved (or, in analysis,
  watched) resistor, so it follows the part through list edits; removing it returns to analysis (sync). ◎ on a
  resistor seeds share and I_k from that resistor's present values (review pitfall: 501 nΩ). ◎ on R_eq / share /
  I_k picks the target. Connection switch → analysis; drive switch drops only a current target.
- Share and I_k targets exist only in parallel (I_k needs a source). A lone parallel branch with a share target, or
  a current target on a current source, is analysis with a note (sync resets the unknown). The harness tries every
  solve option from every state, so round-trip flags from those fallbacks are expected.
- Field ranges: parts 0.1 mΩ … 10 TΩ; R_eq 10 µΩ … 100 TΩ (8 × 0.1 mΩ ∥ = 12.5 µΩ); I_k ±1e11 A so an analysed
  branch current (1 MV across 0.1 mΩ) is never refused; source V ±1 MV, I ±100 kA, R_s 0 … 1 TΩ. Solved R_k outside
  the part range fails with a literal "0.1 mΩ … 10 TΩ" message.
- Chip suggestion: `chipFor` from `voltage-divider/model.ts` (Vishay CRCW, 2× power, element voltage); beyond a 2512
  the part is drawn red with a warning. Compliance warning above 50 V (builder's bench-supply threshold).
- Graphs: R_eq vs R_k (log–log, others' asymptote dashed, target, y headroom); parallel: branch currents vs R_k
  (swept branch amber and thick, others avoid green/red) with the share on the right axis, or share alone with no
  source; R_eq spread vs a common tolerance (worst case, RSS, nominal).
- Diagram: series loop, ≤ 4 parts on top, the rest right-to-left along the bottom (labels drawn below, clear of
  the zigzag); above 3 parts only the voltage is shown. Parallel: rungs between two rails, labels right of the right
  rail. Source on the left: voltage, current (circle + arrow, compliance below), V_s + R_s, or open terminals.
- Defaults: 10 kΩ ∥ 4.7 kΩ (1 %) across 5 V, analysis, watching R₁. Examples span both connections, all drives
  and all three targets (25 % share steer, E24 series solve, 1 kV string, I²C pull-ups without a drive, 1 A compliance case, ammeter shunt, loaded source).

## Sources
- Lessons in Electric Circuits vol. 1 ch. 5 (series 9 V, 3 k/10 k/5 k; parallel 9 V, 10 k/2 k/1 k) and ch. 6
  (current divider 6 V, 6/2/3 mA): **verified** online 2026-12-05, used as published worked examples in the tests.
- Horowitz & Hill 3rd ed. §1.2.2; Alexander & Sadiku 6th ed. §2.5–2.6, §2.9: cited **from memory** (standard laws).
- IEC 60063 values: the core `eseries.ts`. Vishay CRCW table: inherited from voltage-divider, **not re-verified**.
- Python check (`rn_ref.py`, nodal/loop solve + bisection): 1380 states, every connection × drive × target, worst
  relative difference 3e-9 (series solves where R_k ≪ the others: cancellation, inherent).

## Known limits and open items
- Ideal resistors at DC; same-reel parts err together (noted). Ammeter-shunt formula not checked against a book example.

## Review history
- (phase 1) Bottom-row series labels touched the resistor zigzag: drawn manually 28 px below the wire.

- (phase 2, 2026-12-05) Cross-check against the old series-parallel and current-divider pages: ~73 000 comparisons
  (≥ 220 random states per connection/drive/solve, every old example; R_eq, solved R, E-series pick, V/I/P per part,
  sensitivity, tolerance, share, I_k, chip size): 0 disagreements above 0.1 %, same ok/error outcome everywhere.
  Added from the old pages: fA current unit, the "steer 25 %" share example (replacing the parallel R_eq trim, still
  covered by tests), the identity-follows-removal regression test.

- Review 2026-12-05: I_k = V/R_s message said "more than" (now "not less than the most…"); a solved part over
  power was drawn green (red now wins, label says "(solved)"); "it only trim" grammar; compliance (1 A into
  1 kΩ ∥ 2 kΩ) and no-drive (I²C pull-ups) examples added (8 examples).

## Changelog
- 0.1.0 (2026-12-05) — first release: merged series/parallel resistor and current divider calculators.
