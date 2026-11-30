# Rotary Phase Converter — design notes

<!-- Read this before changing the calculator. Update it whenever you make a design choice.
     Version: the calculator's `version` in def.ts (SemVer: MAJOR.MINOR.PATCH). -->

**Id:** `motor/rotary-phase-converter` · **Version:** 0.1.1 · **Files:** `model.ts`, `def.ts`, `theory.ts`, `diagram.ts`, `index.ts`, `tests/calc-rotary-phase-converter.test.ts`

## Purpose and scope
Sizing the idler of a rotary phase converter for a set of three-phase loads, and the generated-leg voltages and balancing capacitor of the unloaded idler on a single-phase supply. Deliberately left out: idler start-capacitor sizing and µF-per-hp balancing rules (only forum lore found), loaded-converter voltages (needs a load-motor model), pony-motor starting.

## Model and why
- Sizing: Phase-A-Matic RTN (2021), a manufacturer's published guideline for its own converters: categories 1/2/3/4 → 1, 1.5, 2, 3 × the motor; category 5 (hydraulic) → ≥ hp developed (peak A ÷ 2.8); several motors (or several started together) → ≥ 1.5 × the largest or any group started together; total running ≤ 3 × converter; hydraulic/resistive loads via amps ÷ 2.8 = hp. Implemented as: factor = category factor (raised to ≥ 1.5 when several motors are connected or started together), minimum = max(factor × start group, total/3).
- Generated leg: the shared `singlePhaseFed` model with capacitors C₁₃ and C₂₃; no-load slip from net (positive − negative sequence) torque × speed = P_rot (Brent). Best C₁₃ = golden-section minimum of |V₋|/|V₊|.
- No standard covers RPC sizing; the page says so.

## Deliberate choices — ask before changing
- Solve options: `check` (analysis of an entered idler: pass/fail), `idler` (minimum rating, default), `largest` (largest motor a converter starts), `c13` (least-unbalance capacitor). `check` has no unknown box; `idler`/`largest` don't round-trip from an undersized check state (inequality rules); `c13` is an optimisation. All explained in a code comment.
- "Converter rating" = idler rating (for a home-built converter); the manufacturer's rating is for its packaged converter.
- Default: 2 hp category-2 lathe, 4 hp in total, 3 hp idler = Krause's 3 hp 220 V machine at 220 V 60 Hz, C₁₃ = 40 µF, P_rot = 0 (Krause gives no loss figure).
- The idler's breakdown slip is clamped to 0.99 for the no-load slip search (high-resistance rotors).

## Sources
- Phase-A-Matic, Inc., RTN — Guidelines for Sizing Rotary Phase Converters (2021), PDF fetched and read 2026-11-30: **verified** (categories, 1.5× multi-motor, 3× total, amps ÷ 2.8, 10 hp compactor → 14.3 hp example, 30 hp → 90 hp example).
- Krause et al. 3 hp machine parameters: from memory (see the Steinmetz NOTES).
- Fitzgerald & Kingsley (unbalanced operation): from memory.
- Vendor/forum pages seen in a search (1.25–2× rules, 50–100 µF/hp) were not used: not primary.

## Known limits and open items
- Generated leg at no load only; under load it sags (stated on the page).
- The amps ÷ 2.8 hp conversion from the note (≈ 230 V three-phase) is shown in an example only, not as an input mode.
- Option for the lead/user: add a load-motor model (second machine scaled from its rating) to show the loaded generated leg.

## Review history
- (re-verify 2026-11-30) case 233 (high-R₂ idler, C₂₃ 33 µF): 'cannot keep running' because net power was negative right at s_max; the no-load slip now takes the first sign change scanning up from s ≈ 0.
- (review 2026-11-30) cat. 1, largest 2 hp, 4 hp started together gave 4 hp; the 1.5 × rule now applies to any combination started together, as the note says (→ 6 hp).
- (review) P_rot 5 kW turned the page into an error and hid the sizing; the leg failure is now a warning plus a failed 'Generated leg' row.
- (review) largest-motor solve with 5 hp started together on a 3 hp idler returned 2 hp and “too small” together; now a clear error.
- (review) Category 5 (hydraulic, peak A ÷ 2.8) added from the PDF and used for the compactor example; the “≈ 230 V” for A ÷ 2.8 marked as our inference; C₂₃ no longer drawn when zero or with the analysis off.

## Self-check record (2026-11-30)
Python phase-domain nodal solve vs page at 255 random points (≥ 50 per option): worst relative error 1.4e-6 (optimiser), ≤ 2e-12 otherwise. Fuzz 320 states. Harness: 939 actions; medium flags triaged (see above).

## Changelog
- 0.1.0 (2026-11-30) — first release: idler sizing from a manufacturer guideline, generated-leg voltages and balancing capacitor of the unloaded idler.
- 0.1.1 (2026-11-30) — review fixes: several-motor rule as written, leg failure kept as a warning, consistent largest-motor solve, category 5, drawing. No-load slip: first sign change from s ≈ 0.
