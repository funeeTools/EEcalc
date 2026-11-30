# Rectangular ↔ Polar — design notes

<!-- Read this before changing the calculator. Update it whenever you make a design choice.
     Version: the calculator's `version` in def.ts (SemVer: MAJOR.MINOR.PATCH). -->

**Id:** `unit-conversion/rectangular-polar` · **Version:** 0.1.1 · **Files:** `model.ts`, `def.ts`, `theory.ts`, `diagram.ts`, `index.ts`, `tests/calc-rectangular-polar.test.ts`

## Purpose and scope
Convert a complex number between a + jb and |z|∠θ (degrees or radians), with the conjugate, reciprocal, |z|² and dB; or,
treated as an impedance R + jX, the admittance G + jB, Q, power factor and the series and parallel L or C at a frequency.
Out of scope: complex arithmetic between two numbers, Smith-chart work (smith page), network matching.

## Model and why
- |z| = hypot(a, b); θ = atan2(b, a); a = |z| cos θ, b = |z| sin θ (Kreyszig §13.2). Exact on the axes: polar → rect uses
  `trig()` from angle-units (sin 180° = 0), and rect → polar returns exactly 0/90/180/−90 when a part is 0.
- 1/z is computed after scaling by max(|a|, |b|) so |z|² cannot overflow or underflow.
- Impedance: Y = 1/Z; L_s = X/ω, C_s = −1/(ωX); R_p = |Z|²/R, X_p = |Z|²/X; Q = |X|/R; PF = R/|Z| (Nilsson & Riedel ch. 9–10).

## Deliberate choices — ask before changing
- **Converter pattern** (as angle-units): `given` = rect | deg | rad; ◎ on a, b, |z|, θ° or θ rad switches the typed form.
  Degrees and radians are two rows (not a unit dropdown) so the core's unit fitting cannot flip ° ↔ rad.
- **Zero vector**: the angle results are `null` with display "not defined (z = 0)" and the angle boxes show "—" (core
  `blankUnsolved`). The word "undefined" is avoided in all text: the harness flags it as a JS leak.
- **Angle range select** (±180° or 0–360°) applies to computed angles; a typed polar angle is kept as typed, and the
  normalised value is a result row. Angles are limited to ±10⁶ turns (as angle-units).
- **Magnitude limit 1e15** with a typo guard: a rect input whose |z| would exceed it fails with a specific message instead
  of the core range guard. Parts are limited to ±1e15 too.
- **Impedance mode** reuses the same a/b/|z| fields (unitless rows; values in Ω, said in the a and b help) instead
  of a second set of Ω fields: duplicate keys would confuse the core's field lookup. A negative R is a warning.
- **Graphs**: (1) a and b as the angle turns at the current |z|, with θ marked (useful view of the projections);
  (2) impedance only: |Z| and phase of the series R–L or R–C equivalent over ±2 decades around f.
- **Drawing**: complex plane with the |z| circle, the phasor as an arrow, dashed projections, the θ arc; |z| label on the
  side away from the arc; a and b labels dropped when the phasor lies on an axis (they would sit on the phasor). Readout
  panel with the forms; green = computed.

## Sources
- E. Kreyszig, *Advanced Engineering Mathematics* §13.2; Nilsson & Riedel, *Electric Circuits* ch. 9–10; ISO 80000-2 —
  from memory (standard textbook definitions; section numbers not re-checked).
- No published worked example was verified; the tests use Python `cmath` (independent) values: 3 + j4 = 5∠53.13010235415598°,
  10∠120° = −5 + j8.660254037844387, 1/(50 − j25) = 0.016 + j0.008 S.
- Python cross-check (`cmath`): 210 random states over all forms, ranges and both quantities, 0 mismatches.

## Known limits and open items
- No complex arithmetic (sum/product of two numbers) and no phasor addition.

## Review history
- Builder self-check 2026-11-30: "a"/"b" overlapped "|z|" for near-axis phasors (harness, −10 − j1) → projection letters dropped within ~17° of an axis; |z| moved to the side away from the θ arc; "undefined" wording replaced by "not defined" (fuzz/harness text check).
- Review 2026-11-30: at Z = 0, R_p said “infinite (open)” while |Y| said “infinite (short circuit)” → R_p is 0/0 there: “not defined” (Q, PF, G, B checked, already not defined; L_p/C_p show “—”); 359.9999999999° printed as “360°” → more digits until it does not; section note “positive X is inductive” moved to the field help (§4); magnitude limit error now carries Ω in impedance mode.

## Changelog
- 0.1.0 (2026-11-30) — first release: rectangular ↔ polar (° and rad), conjugate, reciprocal, impedance extras, phasor drawing.
- 0.1.1 (2026-11-30) — review fixes: Z = 0 parallel R not defined, no “360°” on the 0–360 range, note moved to help, Ω in the magnitude error.
