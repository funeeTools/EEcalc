# Ferrite Bead — design notes

<!-- Read this before changing the calculator. Update it whenever you make a design choice.
     Version: the calculator's `version` in def.ts (SemVer: MAJOR.MINOR.PATCH). -->

**Id:** `emc/ferrite-bead` · **Version:** 0.1.0 · **Files:** `model.ts`, `def.ts`, `diagram.ts`, `theory.ts`, `index.ts`, `tests/calc-ferrite-bead.test.ts`

## Purpose and scope
Model a chip ferrite bead from its datasheet, derate it for DC current, and look at it with the decoupling
capacitor after it: insertion loss, the LC resonance peaking, and the damping that removes it. Not covered:
common-mode chokes (`emc/common-mode-choke`), whole decoupling networks (`pcb/decoupling-cap`), plane pairs.

## Model and why
- Bead = R_dc + (R_ac ∥ L ∥ C_p) (ADI AN-1368). One resonance; real permeability is frequency dependent, so
  far from the fit points expect tens of percent (datasheet |Z| tolerance is ±25 % anyway).
- Datasheet fit in closed form from |Z(100 MHz)|, Z_max, f_max and R_dc: R_ac = Z_max − R_dc, LC from f_max,
  L from the quadratic G² + B² = (1 + 2R_dc·G)/(Z₁₀₀² − R_dc²). Exact at both datasheet points.
- DC bias lowers L only (R_ac, C_p kept); derating entered from the datasheet curve as % of L or as |Z(100 MHz)|
  at the current (closed form 1/(ωL_b) = ωC_p + |B|, inductive branch).
- Filter: R_s → bead → (C with ESR+ESL) ∥ R_L ∥ damping; insertion loss vs a direct connection (CISPR 17).
- Peak gain: 200-point log scan from 1 kHz to the bead self-resonance + the textbook f_LC seeds + golden
  section. Searched only up to f₀ of the bead: above it C_p resonates with the capacitor ESL (a GHz peak that
  depends on layout) — reported in a note, not counted.
- Damping optimum: Erickson & Maksimović §10.4.1 R–C_b formulas (verified by direct minimisation in Python).

## Deliberate choices — ask before changing
- Solve-for is the damping resistor for a target peak (builder, 2026-11-28). No other unknown makes sense:
  the bead itself comes from the datasheet. With an R_d–C_d branch the peak vs R_d has two roots; the root
  nearest the Erickson optimum is taken (nearest R₀ = √(L/C) for the other two networks).
- A target already met without damping is a NO SOLUTION with "no resistor needed" (the resistor only lowers
  the peak, so "any R_d" is the honest answer and cannot be written into one box).
- "Bead given as" datasheet ⇄ circuit carries the same bead across (apply converts), so A→B→A is stable.
  In datasheet mode `sync` keeps l/cp/rac equal to the fit.
- No invented DC-bias curve: derating is user data. AN-1368's 742792510 point (70 → 15 Ω at 3 A) is a preset.
- Other calculators model only bead-alone insertion loss (with an R_AC fitted to Z100 with fixed L, C); this
  page adds the bias, the capacitor and the damping, which are what matter on a rail.
- Rated current: Würth presets use I_R1 (ΔT = 20 K, e.g. 5 A for 742792510), the conservative heating limit; AN-1368 quotes I_R2 = 6 A (40 K) for the same part, so its "half the rating" bias point is 3 A.
- Default: Würth 742792040 + 1 µF MLCC, 20 mΩ source, 100 Ω load: a common rail filter that peaks ~15 dB —
  the warning is the lesson.

## Sources
- ADI AN-1368 (Eco, Limjoco, 2016): model, BMB2A1000LN2 fit, DC-bias numbers, peaking and damping options —
  **verified** (Analog Dialogue / All About Circuits text of the same article).
- Würth WE-CBF datasheets 742792040, 742792641, 742792510 — **verified** (PDF text): Z100, Z_max@f, R_dc, I_R1.
- TE BMB2A1000LN2 rated 350 mA, 1 kΩ — distributor listing (element14), not the TE datasheet.
- Erickson & Maksimović §10.4.1 formulas — from memory, **verified numerically** (Python minimisation).
- CISPR 17 insertion-loss definition — from memory (same as the common-mode-choke page).
- Ott chapter references — from memory, cited without chapter numbers.

## Known limits and open items
- Single-resonance model; multi-resonance or frequency-dependent µ fits (Murata/TDK SPICE models) not done.
- Bias derates L only; at high bias R_ac also falls.
- No temperature derating of the rated current.

## Review history
- (review) R_d across the bead, target −3 dB: suggested R_d + C_d "below 1 dB"; a peak can never be below the low-frequency gain (≈ 0 dB) — now says so.
- (review) "without damping" quoted max(g(1 mΩ), g(100 kΩ)); with R_d across the bead 1 mΩ shorts it (0.00 dB). Now the undamped filter is computed (R_d across the bead, target 20 dB → +14.73 dB).
- (review) R_dc label touched the parallel node — back to a two-line label.
- (harness) R_d in series with C while C = 0: R_d does nothing, the solve wandered — R_d hidden and solve falls back to the analysis.
- (harness, kept) medium error-after-edit flags are typed impossible numbers (|Z| at 100 MHz above the peak, targets below the reachable peak): real §5b errors.
- (builder) Python reference's golden refine stepped outside the scan range — fixed in the reference, the page was right.

## Changelog
- 0.1.0 (2026-11-28) — first release: datasheet-fitted bead model, DC-bias derating, bead + capacitor peaking, damping and R_d solve.
- 0.1.1 (2026-11-29) — section notes cut to the few that state a convention or a rule across values (style guide §4).
