# Sensor Accuracy Budget — design notes

<!-- Read this before changing the calculator. Update it whenever you make a design choice.
     Version: the calculator's `version` in def.ts (SemVer: MAJOR.MINOR.PATCH). -->

**Id:** `sensor/sensor-accuracy-budget` · **Version:** 0.1.1 · **Files:** `model.ts`, `def.ts`, `theory.ts`, `index.ts`, `tests/calc-sensor-accuracy-budget.test.ts`

## Purpose and scope
Error budget of a measurement chain (sensor, conditioning, reference, ADC, other): a list of terms, each in its
natural unit (% FS, % reading, ppm FS/reading, LSB, absolute, and the same per °C × ΔT) with its distribution;
worst case, RSS of the entered values, GUM combined and expanded uncertainty, in the measurand's unit, % FS and %
reading. Solves the lowest reading for a % reading target (turn-down) and the largest ΔT for a % FS target. Not
covered: correlated terms (the user merges them), sensitivity coefficients other than 1, degrees of freedom.

## Model and why
Each bound = c + d·|x| (fixed and reading-proportional parts). GUM (JCGM 100:2008): u = a/√3 rectangular (§4.3.7),
a/√6 triangular (§4.3.9), a/k for 1σ/2σ/3σ (§4.3.3), a/1.96 for a 95 % normal interval (§4.3.4); u_c = √Σu²
(§5.1.2), U = k·u_c (§6.2.1), k = 2 ≈ 95 %, 3 ≈ 99 % (§6.3.3). The coverage shown beside k is erf(k/√2) (normal).

## Deliberate choices — ask before changing
- Worst case adds rectangular/triangular terms at their limits and **normal terms at 3σ** (a 1σ noise figure is not
  a bound). Other calculators add the entered values as they are; this page also shows "RSS of the entered values"
  √Σa² for comparison with those. (builder, 2026-11-30)
- The measurand unit is a free text used for display only; FS, reading and absolute terms are in it (section note).
- LSB = FS/2ᴺ: assumes the ADC full scale spans the measurement range (field help says so).
- Reading 0 is allowed: % reading is then null ("—"), % FS still valid. Negative readings use |x|.
- Reading solve: U(x)/x falls monotonically with |x| to the floor of the proportional terms; fails with a message
  when the floor ≥ target or when no fixed term exists. ΔT solve on 0…1000 °C, three specific failures.
- The U (% FS) and U (% reading) boxes are answers, or the target of the reading/ΔT solves (◎ toggles), the same
  pattern as the bandwidth boxes of `opamp-bandwidth`.
- Diagram rather than a graph is the main view: the chain blocks with each block's k·RSS, and a Pareto bar per term
  (length ∝ u_i, share of the variance, the largest in red). A plot cannot carry the term names, and the core plot has
  no bar chart. The graphs show U vs reading and vs ΔT. Block labels inside blocks are by design (TP flags).
- Defaults: a 0–100 kPa sensor + amplifier + 16-bit ADC with typical data-sheet-style figures (illustrative, not one
  specific part). The RTD example uses the IEC 60751 class A tolerance ±(0.15 + 0.002|t|) °C.

## Sources
- JCGM 100:2008 clauses above — **verified** from the BIPM PDF (pdftotext, 2026-11-30).
- IEC 60751 class A tolerance — from memory (widely quoted; the standard itself was not fetched).
- Quantization u = q/√12 — standard (Kester, *Data Conversion Handbook*), from memory; also follows from §4.3.7.

## Known limits and open items
- No correlation coefficients; no sensitivity coefficients (all terms add directly to the reading).
- No Welch–Satterthwaite effective degrees of freedom; k is entered.
- Ideas: a "two-point calibrated" switch that drops offset/gain at the calibration temperature; long-term drift × years.

## Review history
- Harness 2026-11-30: % FS / % reading outputs could exceed the field max (1e-12 span with absolute terms) → max
  1e30; ΔT round trips at 0 and 1000 °C failed by rounding → endpoint tolerance; a target met at every reading now
  has its own message (was a plain brent error). Kept: error-after-edit on typed extremes (fractional bits).

- Review WN 2026-11-30: blocks showed k·u, bars showed u, only the total was labelled → both captioned and in k·u.

## Changelog
- 0.1.1 (2026-11-30) — review fix: the drawing labels both the blocks and the bars as expanded k·u (bars were u).
- 0.1.0 (2026-11-30) — first release: GUM error budget of a measurement chain with unit conversion, worst case,
  RSS, expanded uncertainty, turn-down and ΔT solves, chain diagram with Pareto bars.
