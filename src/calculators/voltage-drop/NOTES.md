# Voltage Drop — design notes

<!-- Read this before changing the calculator. Update it whenever you make a design choice.
     Version: the calculator's `version` in def.ts (SemVer: MAJOR.MINOR.PATCH). -->

**Id:** `power/voltage-drop` · **Version:** 0.1.0 · **Files:** `model.ts`, `def.ts`, `theory.ts`, `index.ts`, `tests/calc-voltage-drop.test.ts`

## Purpose and scope
Cable-run voltage drop for DC, single-phase and balanced three-phase circuits: conductor R at temperature
(Cu/Al), reactance per length, power factor, parallel conductors, IEC 60287 skin effect; % against the IEC
60364-5-52 / NEC recommendations; solves the maximum length, the minimum standard size (IEC 60228 or
AWG/kcmil) and the maximum current/power. Not covered: ampacity and short-circuit sizing (named in the theory as
the other two criteria), proximity effect, unbalanced loads, motor starting. Plain DC wire sizing with AWG ↔ mm
↔ diameter conversion stays on `general/wire-gauge`.

## Model and why
- u = b·I·L·(R′ cos φ + X′ sin φ)/n, b = 2 (DC, 1φ) or √3 (3φ, line-to-line) — IEC 60364-5-52 Annex G (G.52.1),
  same form as NEC Ch. 9 Table 9 note 2. The code formula drives the % and all solves (linear → closed-form
  length and current); the exact phasor receiving voltage is shown as a check, with a note when they differ by
  > 0.2 % of U.
- R′ basis (select): IEC 60228 class-2 maximum (Cu metric sizes; others fall back to ρ/A), ρ(θ)/A (IEC 60028 /
  IEC 60889), or Annex G ρ₁ = 1.25 ρ₂₀ = 0.0225 / 0.036 Ω·mm²/m (ignores θ, matches tables built on Annex G).
- Conductor data imported read-only from `wire-gauge/model.ts` (MATERIALS, resistivity, IEC60228, AWG formula).
- Skin effect IEC 60287-1-1: y_s = x_s⁴/(192 + 0.8x_s⁴) to x_s = 2.8, then the standard's large-conductor
  formulas (−0.136 − 0.0177x_s + 0.0563x_s² to 3.8, 0.354x_s − 0.733 above), k_s = 1.

## Deliberate choices — ask before changing
- Default X′ = 0.08 mΩ/m (Annex G’s “in the absence of other information”).
- Default θ = 70 °C (PVC at full load); default basis IEC 60228 table. Default run 230 V, 20 A, 30 m, 2.5 mm²,
  PF 0.9 → 4.18 % against 5 % (NEAR LIMIT).
- Status: OK ≤ 80 % of the limit, NEAR LIMIT ≤ limit, OVER LIMIT above; same thresholds tone the size table.
- Load by power uses the nominal voltage (I = P/(U cos φ), /√3 for 3φ), as code calculations do.
- Size presets: two selects (IEC list, AWG/kcmil list) driving one area field; sync shows “Custom” for other areas.
  AWG list 22 AWG … 4/0 + 250 … 1000 kcmil; IEC list 0.5 … 300 mm² (the imported table ends at 300).
- Size solve picks the smallest standard size in the chosen standard; if none, the error suggests a parallel count.
- Departures from other calculators: adds AC/3φ, PF, reactance, temperature, skin effect, parallel runs, size and
  current solves; keeps their max-length-for-limit, size comparison table and limit status.
- Kept harness flags: medium roundtrip flags for len/current/size (they target the limit, not the current drop;
  size snaps) — commented in def.ts; error-after-edit for typed impossible values.

## Sources
- IEC 60364-5-52:2009 Annex G (formula, ρ₁, λ = 0.08 mΩ/m, Table G.52.1 3/5/6/8 %) — from memory.
- NEC 210.19(A) / 215.2(A) informational notes (3 %, 5 %), Ch. 9 Tables 8 and 9 — from memory; test checks
  12 AWG solid Cu 1.93 Ω/kft at 75 °C.
- IEC 60287-1-1 §2.1.2 skin effect — from memory.
- Worked example: Schneider Electric, Electrical Installation Guide, voltage-drop chapter: 35 mm² Cu, 50 m,
  100 A at 0.8, 400 V motor → table value 1 V/A/km → 5 V; this page gives 0.974 V/A/km → 4.87 V with Annex G ρ₁
  (the guide rounds its table). From memory.
- Python re-implementation (scratch `P1/vd_ref.py`): 236 random points over every solve, system, basis; worst 7e-16.

## Known limits and open items
- No proximity effect, no cable-type reactance presets (user enters X′ from the datasheet).
- IEC 60228 sizes above 300 mm² and aluminium IEC 60228 resistances are not in the imported table.
- Solved lengths in results are shown in metres; the drawing uses the length unit chosen.

## Review history
- (builder) vrExact was NaN (not null) when the exact phasor collapsed; fuzz caught it.
- (review R) x_s > 2.8 kept the small-conductor skin fit (300 mm² Cu, 70 °C: 1 kHz 0.147 vs 0.170 Ω/km; 10 kHz
  0.162 vs 0.495): IEC 60287-1-1 large-conductor formulas added (from memory, matching the reviewer’s citation);
  the x_s warning became a note.
- (review R) “Load given as” switch restored a stale value (lighting example 5.96 A → 20 A, 10.07 %): sync keeps
  I and P at the same operating point.
- (review R) Drawing “3 × 2.5 mm²” read like a 3-core cable; now “2.5 mm² Cu · 3 in parallel per phase”.

## Changelog
- 0.1.0 (2026-11-28) — first release: DC/1φ/3φ cable voltage drop with R(θ), X, PF, skin effect, limits and length/size/current solves.
- 0.1.1 (2026-11-29) — section notes cut to the few that state a convention or a rule across values (style guide §4).
