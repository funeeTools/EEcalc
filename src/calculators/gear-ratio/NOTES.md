# Gear Ratio — design notes

<!-- Read this before changing the calculator. Update it whenever you make a design choice.
     Version: the calculator's `version` in def.ts (SemVer: MAJOR.MINOR.PATCH). -->

**Id:** `motor/gear-ratio` · **Version:** 0.1.1 · **Files:** `model.ts`, `def.ts`, `diagram.ts`, `theory.ts`, `index.ts`, `tests/calc-gear-ratio.test.ts`

## Purpose and scope
Simple and compound gear trains of 1–4 stages (external gears with 0–3 idlers, a pinion in a ring gear, belt or
chain): total ratio, output speed and torque with per-mesh efficiency, direction of rotation, power loss, reflected
inertia and the optimum ratio for the fastest acceleration of an inertia load. Solves the motor speed/torque for a
wanted output, or the last driven gear (whole teeth) for a target output speed. Lead screws and belt-driven linear
axes are left to `motor/stepper-motor`, which already converts rotation to travel (linked in the theory).

## Model and why
- i = Π z₂/z₁; reversals = external meshes + idlers; internal and belt keep the direction (Shigley ch. 13).
- T_out = η·i·T_in with η = Π η_mesh^(meshes); an external stage with n idlers has 1 + n meshes.
- Reflected inertia J_L/i²; load acceleration α_L = T_M/(J_M·i + J_L/(η·i)); optimum i = √(J_L/J_M) (lossless,
  Hughes & Drury) and √(J_L/(η·J_M)) from the same torque balance with the efficiency in the driving direction.
- Undercut warning below 17 teeth: 2/sin²20° = 17.1 for a rack-cut full-depth 20° pinion (ISO 53 basic rack).

## Deliberate choices — ask before changing
- Solve options: `out` (analysis), `in` (n_in and T_in both solved from n_out and T_out), `z2` (last stage only,
  rounded to the nearest whole tooth; the achieved speed is shown, warning when > 1 % off). Builder, 2026-11-30.
- Round trips from a `z2`-solved state return the rounded speed, not the typed target (harness flags expected).
- Efficiency is per mesh in %, default 98 % (typical spur/helical figure, user-editable; no table of values is
  shown because no primary table was fetched). Worm, bevel and planetary stages are left out: their direction is not
  a simple CW/CCW in one plane and their efficiency depends on lead angle/friction — they need their own model.
- The acceleration figures use T_in as the motor torque with no load torque; gear inertias are neglected.
- Speed and torque fields keep wide input limits; a solved value beyond them (e.g. a 500:1 step-up at 1e6 rad/s)
  is caught by the core range guard. Only reachable with extreme typed values.
- Internal stages: either gear may drive; the one with more teeth is the ring (pinion → ring reduces, ring → pinion
  steps up, same direction). Only equal counts are an error; switching an equal-count stage to internal doubles the
  driven gear (no swap of unequal counts, so a switch never inverts the ratio). z₂-solve keeps the role of an internal
  last stage and fails with a plain message when the target needs the other role. Reviewer, 2026-11-30.
- Ring − pinion < 10 teeth: warning, worded as a typical guideline (from memory, unverified; KHK-type gear
  references give interference limits that depend on profile shift).
- Belts take whole numbers only (field is integer); flat/V-belt diameters are entered as a whole-number ratio (25 : 75).
- Drawing: front view, radius ∝ teeth with one scale factor (largest gear 64 px, others clamped at ≥ 11 px). Each
  stage picks a direction from 0°, ±35°, ±60°, ±85° that least overlaps the gears already placed; overlaps no
  placement can avoid (compound gears on one shaft, a short belt inside a ring) remain, as in a real front view.
  Filled gears are drawn largest first (every small gear stays visible), then rings unfilled and belts (outer
  tangents) on top. Input taken as clockwise. Labels of shafts closer than 110 px alternate rows.
- Unit tables `U_SPEED`, `U_TORQUE` and `RPM` are imported read-only from `dc-motor-speed`.

## Sources
- Budynas & Nisbett, Shigley’s Mechanical Engineering Design, 10th ed., ch. 13 — train value, idlers, undercut
  (from memory; the formulas are elementary kinematics and were re-derived).
- Hughes & Drury, Electric Motors and Drives, 4th ed., ch. 1 — optimum ratio √(J_L/J_M) (from memory; the chapter
  number is unverified, the result was re-derived in the theory and checked numerically in a test).
- ISO 53 basic rack (20°, addendum 1 m) — from memory.
- No published numerical worked example was fetched; the checks are the Python re-implementation and derivations.

## Known limits and open items
- No planetary sets, worm or bevel stages, backlash, shaft stiffness, belt slip or gear inertias.
- The optimum ratio ignores load torque and the motor speed limit.

## Self-check record (0.1.0)
- Python re-implementation (`scratchpad/M6/check.py`, written from the equations): 166 random states over the three
  solve options, all results equal to 1e-9; 9 expected z₂-range failures agree.
- Tests: Python reference values, direction rules, optimum is a maximum, round trips (in ↔ out, z₂), every error
  message, undercut and whole-teeth warnings, monotonicity, examples, 360-state fuzz through runCompute.

## Review history
- Builder diagram pass: the fit loop grew the scale until every gear hit the radius clamp (all gears equal size);
  now it only shrinks. Ring gears were filled and hid their pinion; now unfilled and drawn first.

- Review 0.1.0 → 0.1.1: ring driving pinion was rejected ({90, 18, internal}) and the mesh switch swapped 72:18;
  z₂-solve on an internal last stage quoted a computed 14-tooth "ring"; belt help promised any-unit diameters;
  no warning for 18 in 19; J_L = 0 note said "no load torque"; four-stage drawing hid the shaft-2 pulley and showed
  the ring as a lens. All fixed with a regression test each (drawing checked on PNG).

## Changelog
- 0.1.1 (2026-11-30) — review fixes: ring may drive its pinion (step-up), no silent swap, role-aware z₂ solve, ring–pinion
  difference warning, belt help, J_L = 0 note, drawing layout and draw order.
- 0.1.0 (2026-11-30) — first release: gear-train ratio, speed, torque, direction, inertia matching, whole-teeth solve.
