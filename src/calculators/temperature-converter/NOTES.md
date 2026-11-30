# Temperature Converter — design notes

<!-- Read this before changing the calculator. Update it whenever you make a design choice.
     Version: the calculator's `version` in def.ts (SemVer: MAJOR.MINOR.PATCH). -->

**Id:** `unit-conversion/temperature-converter` · **Version:** 0.1.1 · **Files:** `model.ts`, `def.ts`, `theory.ts`, `diagram.ts`, `index.ts`, `tests/calc-temperature-converter.test.ts`

## Purpose and scope
Convert a temperature reading between K, °C, °F and °R, or a temperature difference (rise, fall, gradient) between the same
units without the offsets. Also gives kT/q, kT and the kT noise floor at the temperature, because electronics engineers
need them. Out of scope: thermocouple and RTD tables (sensor pages), thermal resistance (thermal pages).

## Model and why
- Exact defined relations only (NIST SP 811 §4.2.1.1, §8.5, App. B.9): T/K = t/°C + 273.15, T/K = (t/°F + 459.67)/1.8,
  T/K = (T/°R)/1.8. One direct formula per unit pair (`convertT`), so 98.6 °F → 37 °C does not go through kelvin twice.
- Differences: ΔK = Δ°C, Δ°F = Δ°R = 1.8 ΔK (`convertDT`).
- k = 1.380 649e−23 J/K and e = 1.602 176 634e−19 C are the exact SI defining constants.

## Deliberate choices — ask before changing
- **Converter pattern of angle-units** (builder, 2026-11-30): every unit is a row with ◎; `given` (and `dGiven`) says which
  row is typed; computed rows show 12 digits. No def.solve: the ◎ buttons switch the input row (solvedWhen/onSolve/onUnsolve).
- **Separate difference mode** with its own state keys (`dc/dk/df/dr`, `dGiven`) so switching modes never rewrites a
  reading as a difference or back. The difference mode shows the "wrong" offset answer (`wrongF`, tone warn) on purpose,
  to teach the common error.
- **No Réaumur** (builder): it is not in NIST SP 811 (checked: no entry), and the brief allowed it only if SP 811 lists it.
  Other calculators show it; this is a deliberate departure.
- **Absolute zero**: field minimums are the exact absolute zero in each unit, with a limitNote; compute also throws an
  InputError (API calls bypass the form). A computed value within 1e−9 below absolute zero (float noise, e.g. −459.67 °F →
  −273.15000000000003 °C) snaps to the exact value; 0 K or 0 °R computed exactly sets every scale to its exact zero.
- **Upper limit 10⁹ K** in every unit: a typo guard only; the formulas have no limit.
- **Graph**: °F against °C with the operating point and the −40 crossover, ice point, boiling point (1 atm) and absolute
  zero when in range. A second K axis was tried and dropped: on two auto-scaled linear axes the lines coincide.
  Difference mode plots Δ°F against Δ°C with the wrong (+32) line dashed red.
- **Reference table** (Tables tab): definitional points plus common component rating limits (−55, −40, 85, 125 °C as
  printed in data sheets, e.g. KEMET X7R −55…125 °C). Water boiling is labelled "about" (ITS-90: slightly below 100 °C).
- **Drawing**: four vertical scales on a common kelvin height with absolute zero, ice and boiling lines; the current value
  is a green line with values to the right of each scale. Difference mode: two equal-length rulers (5 K vs 9 °F).

## Sources
- NIST SP 811 (2008) — **verified** (PDF read): §4.2.1.1 (T₀ = 273.15 K by definition), §8.5 (interval; gallium example
  Δt = 29.7546 °C = 29.7546 K), App. B.9 Temperature and Temperature interval entries (5.555 556 E−01 for °F and °R).
- BIPM SI Brochure 9th ed. — exact k and e: from memory (the values are well known and match CODATA 2018 exact values).
- ITS-90 (Preston-Thomas 1990): triple point of water 273.16 K — from memory; consistent with the SP 811 §8.5 example.
- Python cross-check (`fractions`, exact decimals): 480 points over all units and both modes, 0 mismatches
  (near 0 K a °C/°F input carries ~1e−13 K absolute resolution, so kT/q is compared with a 1e−11 K tolerance there).

## Known limits and open items
- Water's boiling point under ITS-90 (≈ 99.97 °C) is not given as a number (not verified from a primary source).
- No Réaumur, Rømer, Delisle or Newton scales.

## Review history
- Builder self-check 2026-11-30: reference names collided at very high T (harness, k = 10⁹ K) → names that would overlap are dropped; scale values moved right of the scale lines and written as 5.000e8 above 10⁶; a K second axis hid behind the °F line → removed.
- Review 2026-11-30: kT showed “0.000014887 fJ” (core si() has no zepto) → local `fmtEnergy` (4.1164 zJ); error messages printed “2000000000 K” / “1e+12 °F” and said “a billion kelvin” → `readable()` (2 × 10⁹ K) in the typed unit; k = −1e−13 K (inside the 1e−12 tolerance) echoed as “−1e−13 K” → clamped to absolute zero for display.

## Changelog
- 0.1.0 (2026-11-30) — first release: K/°C/°F/°R readings and differences, kT/q and kT noise floor, °F-vs-°C graph, scales drawing.
- 0.1.1 (2026-11-30) — review fixes: kT in zJ, readable error magnitudes in the typed unit, a reading a hair below 0 K shown as 0 K.
