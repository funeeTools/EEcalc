# Charge Pump Voltage — design notes

<!-- Read this before changing the calculator. Update it whenever you make a design choice.
     Version: the calculator's `version` in def.ts (SemVer: MAJOR.MINOR.PATCH). -->

**Id:** `power/charge-pump-voltage` · **Version:** 0.1.0 · **Files:** `model.ts`, `def.ts`, `theory.ts`, `index.ts`, `tests/calc-charge-pump-voltage.test.ts`

## Purpose and scope
Unregulated switched-capacitor converters: inverter (−1), series-parallel ×(n+1) (n = 1 doubler, n = 2
tripler) and N-stage Dickson ×(N+1) with switches or diodes. Loaded output, output resistance, ripple,
efficiency, loss split, part ratings; solves C_fly, f_sw or I_out,max for a target output and C_out for a target
ripple. Not covered: regulated pumps (skip/linear control), gate-drive/switching loss, dead time, start-up.

## Model and why
- Seeman & Sanders (IEEE TPEL 2008) ideal ratio M + R_out with R_SSL = n_C/(C f), R_FSL = 2·n_S·R_on + 4·n_C·ESR
  (every element carries the output charge, a = 1, in these three topologies), R_out = √(R_SSL² + R_FSL²).
- Checked against an independent switched RK4 simulation (scratch `P1/cp_ref.py`) of a single flying cap: the
  exact R_out is coth(1/(4fRC))/(fC); RSS is +7.7 % at the corner, < 0.01 % at both ends; the datasheet sum
  R_SSL + R_FSL is +52 % at the corner. RSS chosen (published, near-exact), sum shown as “datasheet sum”.
- Dickson (JSSC 1976) open circuit V_in − V_d + N(V_in·C/(C+C_s) − V_d); stray uses C + C_s in R_SSL; clock
  drivers charge the strays: N·C_s·V_in²·f added to the input power (bottom-plate loss).
- Ripple ΔV = I/(2fC_out) + 2·I·ESR_out (ICL7660S datasheet form), for all topologies (output fed half the time).
- I_in = |M|·I_out + I_q (charge conservation).

## Deliberate choices — ask before changing
- One consistent model for all topologies (RSS), not the exact coth for single-cap ones (builder, 2026-11-28).
- ESR_out is not part of R_out (it carries no DC; it is in the ripple). The ICL7660 datasheet adds it to R_O.
- V_out is signed (negative for the inverter); a target of the wrong sign is an input error, not silently flipped.
- f_sw is one full cycle; help notes ICL7660 f_pump = f_osc/2.
- Topology switch resets solveFor to the analysis (§5a: targets do not carry over).
- Solves: f and I_out and C_out closed form; C_fly by Brent on the signed output (|V_out| would have a second,
  spurious root past zero for tiny C — a bug caught by the Python cross-check).
- Default: −5 V rail from +5 V at 20 mA, 100 kHz, 10 µF/10 µF, R_on 0.8 Ω (generic inverter IC class).
- Departures from other calculators: they model only Dickson with R_out = N/(fC) + 2R_on·(3N+1) + …; this page has
  three topologies, the RSS combination, strays, diode drops and the four solves. No min/nom/max triplets.
- Kept harness flags: medium error-after-edit flags are typed numbers that make the target impossible (§5a);
  low roundtrip-error flags at the open-circuit / FSL boundaries are legitimate.

## Sources
- Seeman & Sanders 2008 — from memory (SSL/FSL definitions and the RSS approximation).
- Dickson 1976 — from memory; test reproduces his equation exactly with R_on = ESR = 0.
- Renesas ICL7660S datasheet FN3179 (R_O terms, ripple) — from memory.
- Tanzawa, On-chip High-Voltage Generator Design (bottom-plate loss) — from memory.
- No published numeric worked example used; second source = the switched RK4 simulation above.
- Python re-implementation: 170 random points, all five solve options; worst 2e-14 (analysis), 6e-6 for C_fly/f
  in two cases deep in the FSL limit where the solve is ill-conditioned (target drop barely above R_FSL·I).

## Known limits and open items
- Switch counts assume the textbook topologies; IC pumps with shared switches differ — users can match R_on to
  the datasheet R_out.
- Dickson drawing shows at most 5 stages (3 + ⋯ + last) for N > 5.

## Review history
- (builder) C_fly solve used |V_out| and found a spurious root for tiny C; now signed.
- (builder) Harness: Dickson V_in label overlapped the first diode label at low V_in; moved into the hint line.
- (review R) Dickson drawing had ~14 px gaps after each node dot; chain now wired through.
- (review R) Series-parallel φ₂: “+” was on the plate wired to V_in; now on the output side.
- (review R) Beyond-V_oc text said “A inverter (−1) multiplies the input by -1 … use more stages”; rewritten per
  topology. ◎I_out with target = V_oc now gives 0 A instead of an error.
- (review R) “…at 20 mA (5 Ω)” reworded: “is more than the 5 Ω output resistance this target allows at 20 mA”.
- (review R) Added a warning when a Dickson V_oc is below V_in (n = 1, V_d 1.8 V, 3.3 V → 3.0 V); examples carry
  their own V_out so a headless ◎f works; ESR_out exclusion from R_out documented in the theory.

## Changelog
- 0.1.0 (2026-11-28) — first release: inverter / series-parallel / Dickson pumps with Seeman–Sanders R_out, ripple, efficiency and four solves.
- 0.1.1 (2026-11-29) — section notes cut to the few that state a convention or a rule across values (style guide §4).
