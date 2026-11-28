# Chassis Resonance — design notes

<!-- Read this before changing the calculator. Update it whenever you make a design choice.
     Version: the calculator's `version` in def.ts (SemVer: MAJOR.MINOR.PATCH). -->

**Id:** `emc/chassis-resonance` · **Version:** 0.1.0 · **Files:** `model.ts`, `def.ts`, `diagram.ts`, `theory.ts`, `index.ts`, `tests/calc-chassis-resonance.test.ts`

## Purpose and scope
Cavity modes of a closed rectangular enclosure (empty or completely filled with εr), the lowest-12 mode table, the number of modes up to f_max, the largest width/depth/height that keeps the first mode at a target, plus slot/seam resonance and the λ/20 ground-stitch spacing at f_max. Shielding of the wall itself is on `emc/shielding-effectiveness`. Waveguide modes are on `rf/waveguide-cutoff`.

## Model and why
- f_mnp = c/(2√εr)·√((m/a)² + (n/b)² + (p/d)²). TE (p ≥ 1, m n not both 0) and TM (m, n ≥ 1) are taken relative to the height axis z = d, so a triple with ≤ 1 zero is a mode and a triple with no zero is a TE + TM pair.
- f₁ uses the two largest dimensions (closed form in `firstMode`). It matches the brute-force minimum (test).
- Mode count: exact by enumeration over (m, n) with the p count in closed form (budget 10⁶ (m, n) pairs). Above that, Weyl + edge term (Liu, Chang & Ma), marked "≈". It is within 3 % of exact for a 3 × 2.5 × 2 m room at 1 GHz (test).
- The lowest-12 table enumerates indices 0…12: every triple among the 12 lowest has all indices ≤ 12 (proof in a code comment).

## Deliberate choices — ask before changing
- The f₁ field is the solved output in analysis and the target in the a/b/d modes. f_max is a separate input for the count, slot and stitch checks. The 2.5 GHz example sets f₁ = 2.5 GHz above f_max = 2.4 GHz to show a margin (builder, 2026-11-28).
- Modes exactly at f_max count as "below" (≤). Status: PASS only when f₁ > f_max.
- Slot and stitch use the free-space λ (screws and seams in air). The theory says to divide by √εr for via fences in FR-4.
- Solving a dimension: "other two already resonate below the target" and "any length up to 100 m works" are NO SOLUTION errors with explanations. The field cannot show ∞.
- "Largest dimension" means the largest value with f₁ ≥ target (bisection on the predicate, target tolerance 1e-12). For a dimension that is not among the two largest, f₁ is flat, so ◎ returns the size at which it starts to matter. From the defaults, ◎ on the height gives 100 mm, not 40 mm, with a note. The harness reports this as a medium round-trip flag; it is kept because it is the defined answer. Harness bug found: ◎ on the height went red ("already resonate at 1.768 GHz, below 1.768 GHz"). Fixed, with tests.
- Drawing: oblique box, sides shorter than 1/6 of the largest are widened (with a "not to scale" note). Up to 60 stitch dots are drawn along the bottom front edge. The slot is drawn on the front face.
- Defaults: 160 × 100 × 40 mm instrument box, f_max 1 GHz, 12 mm slot and stitch spacing. This gives TM₁₁₀ at 1.768 GHz, PASS and no warnings.

## Sources
- Pozar §6.3 and Harrington §4.3 (mode formula, index rules): from memory. Pozar ex. 6.3 (WR-187 filled with polyethylene, TE₁₀₁/TE₁₀₂ at 5 GHz for d = 2.20/4.40 cm) is reproduced in a test.
- Weyl / Liu-Chang-Ma NBS TN 1066 (mode count), Hill 2009: from memory. The count is checked against brute force.
- Ott ch. 6 (slot λ/2, 20 log(λ/2L)), Montrose 2000 (λ/20 stitching): from memory. They are the standard rules.
- Other calculators' feature list was not fetched for this page (budget). The brief's feature list was followed instead.
- Independent Python brute-force enumeration: 60 points per solve option, f₁ and the solved dimension agree to 1e-14, and all 240 mode counts match exactly.

## Known limits and open items
- Ideal empty box: no PCB/cable loading, no Q or field-strength estimate, no partial dielectric fill.
- No apertures' effect on the resonances.

## Review history
- "already resonate at 1.768 GHz, below the target 1.768 GHz": the two values now print with enough digits to differ. The defaults store the exact f₁, because 1.768e9 made a headless ◎ on the height from the defaults fail. Fixed, with a test.
- The method and theory said Brent root finding; the code bisects on the predicate. Text corrected.

## Changelog
- 0.1.0 (2026-11-28) — first release: cavity modes with TE/TM rules and dielectric fill, mode table and count, largest dimension for a first-mode target, slot resonance and λ/20 stitching.
