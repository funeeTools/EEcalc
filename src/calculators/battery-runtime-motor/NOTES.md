# Battery Runtime (Motor) — design notes

<!-- Read this before changing the calculator. Update it whenever you make a design choice.
     Version: the calculator's `version` in def.ts (SemVer: MAJOR.MINOR.PATCH). -->

**Id:** `motor/battery-runtime-motor` · **Version:** 0.1.1 · **Files:** `model.ts`, `def.ts`, `theory.ts`, `index.ts` (drawing), `tests/calc-battery-runtime-motor.test.ts`

## Purpose and scope
Runtime of a battery-powered motor system (robot, winch, drill, AGV) and the pack capacity for a target runtime.
The general battery-life page covers µA sleep loads, regulators and self-discharge; this page is about motor loads
seen through PWM drivers, the C-rate and the cutoff voltage.

## Model and why
- Motor load: I_bat = V_mot·I/(η·V_bat) at the nominal pack voltage (power balance through the driver); other loads
  draw I directly. Average I_bat = Σ D_k·I_bat,k.
- Battery: `life()` from ../battery-life/model.ts (Peukert factor above C/H, usable depth, temperature factor),
  with self-discharge and ageing set to neutral (negligible over hours; ageing goes into the temperature/usable inputs).
- Capacity solve: Brent (`invert`) on the same runtime, so Peukert's non-linearity round-trips.

## Deliberate choices — ask before changing
- A list of loads (motor via PWM driver, or other) instead of one run/idle pair: two-motor robots and a controller
  are the common case (feature list of other calculators); duty is each load's own share of the time.
- Peukert on each load's own battery current while it runs (coulomb counting with Peukert; reviewer 2026-11-30).
  By Jensen this is never below the average-current version, shown as "Runtime, Peukert on average" (optimistic).
  Loads that overlap in time add their currents, which this does not model (it would cost more again).
- Chemistry presets are the battery-life CHEMS subset (Li-ion, LiFePO₄, NiMH, lead-acid); selecting one also sets
  the cutoff to N_s·V_end.
- Cutoff voltage is a check, not a capacity model (its help says it does not change the runtime) (no discharge curve): above N_s·V_end → warning to lower the usable
  depth; below → over-discharge warning; below the highest motor voltage → "runs out of duty" warning.
- Temperature derating is only a user factor from the cell data sheet (no built-in coefficients).
- Runtime field range 1 s – 10 years.

## Sources
- Peukert 1897; Linden & Reddy, Handbook of Batteries 4e (via battery-life, from memory there).
- Mohan, Undeland & Robbins ch. 13 (chopper drives; from memory) for the battery-side current of a PWM drive.

## Known limits and open items
- Battery voltage sag under load and the rising current near cutoff are not integrated (the cutoff current ratio is
  reported in a note).
- No regenerative braking credit.

## Review history
- 2026-11-30 review: Peukert applied to the average current was optimistic (7 Ah lead-acid, k 1.2, 50 % DoD, 5.4 A at 10 %: 5.94 h vs 3.75 h) → Peukert on each load's own battery current; the average-current figure stays as an optimistic bound.
- 2026-11-30 review: cutoff voltage never changes the runtime → said in its help and in the theory.

## Changelog
- 0.1.0 (2026-11-30) — first release: runtime and capacity solve for motor loads through PWM drivers, cutoff checks, runtime graphs, battery → driver → motor drawing.
- 0.1.1 (2026-11-30) — review fixes: per-load (instantaneous-current) Peukert with the average-current runtime as an optimistic bound; cutoff help.
