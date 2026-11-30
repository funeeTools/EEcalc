# Loop Antenna — design notes

<!-- Read this before changing the calculator. Update it whenever you make a design choice.
     Version: the calculator's `version` in def.ts (SemVer: MAJOR.MINOR.PATCH). -->

**Id:** `antenna/loop-antenna` · **Version:** 0.1.1 · **Files:** `model.ts`, `def.ts`, `theory.ts`, `index.ts`, `diagram.ts`, `tests/calc-loop-antenna.test.ts`

## Purpose and scope
Electrically small, capacitor-tuned (magnetic) loop, circular or square, one or more turns: radiation and loss resistance, inductance, tuning capacitor for a frequency (or the frequency for a capacitor), efficiency, gain, Q, matched bandwidth, loop current and capacitor voltage at a transmit power. Large (resonant, ~1 λ) loops, ferrite rods and the coupling network are out of scope.

## Model and why
- R_r = (8π³η₀/3)(NS/λ²)² (Balanis §5.2), valid for uniform current; depends only on the area.
- Loss: (ℓ/πd)·R_s·(1 + R_p/R₀), Balanis's multi-turn form; R_p/R₀ is a **user input** (Smith 1972 curves), shown only for N > 1, default 0 with a note.
- Inductance: circle μ₀a[ln(8a/b) − 2]; square from Grover's parallel-filament mutual inductance (exact filament form, → (2μ₀s/π)[ln(s/b) − 0.774]); extra turns add Maxwell coaxial-circle (elliptic integrals by AGM) or square side-by-side mutuals at k·pitch. Internal inductance R_skin/ω.
- Capacitor loss X_C/Q_C in series; Q = X_L/R_tot; matched SWR ≤ s bandwidth (s − 1)/(Q√s) (Yaghjian & Best; re-derived in the theory from the series-RLC reflection coefficient); V_C,pk = √2·I·X_C, I = √(P/R_tot).
- Solve: C for f (closed form) or f for C (Brent on ωL(f) − 1/(ωC)).
- Accuracy: independent Python (numerical Neumann integrals, Balanis 20π²(C/λ)⁴N² form) agrees to ≤ 1e-15 for R_r and R_loss and ≤ 0.3 % for L (the Python self-inductance is a filament pair one radius apart, which differs from ln(8a/b) − 2 by O((b/a)²); worst at a/b = 10), 100 random points over both solve options. Balanis's 100 MHz example (one turn 42.8 %, eight turns with R_p/R₀ = 0.38 81.3 %) reproduced at model level.

## Deliberate choices — ask before changing
- **Validity on total conductor length N·perimeter**, not per-turn circumference: warn above λ/10, INPUT ERROR above λ/2 (near self-resonance). So Balanis's 8-turn example (2 λ of wire) is refused by the page and only checked at model level. (builder, 2026-11-30)
- **Feed drawn as a neutral "match to Z₀" box**: coupling-loop / gamma-match sizing has no source I could verify, so neither is modelled or drawn as an option.
- **Default capacitor Q = 5000** (builder choice; typical of good air/vacuum variables from memory, unverified). The MW receive example uses 1000. Users should enter the data-sheet value.
- Distributed self-capacitance of the loop is ignored (note on the page); tuning C is therefore an upper estimate.
- Turns and spacing: pitch < conductor diameter is an INPUT ERROR (overlapping turns); D/d < 4 an INPUT ERROR, < 10 a warning.
- f solved with too small a C is a NO SOLUTION naming the smallest usable capacitor (not the frequency the user never entered); the size error suggests a diameter or side, and mentions self-resonance. (reviewer, 2026-11-30)
- Diagram: multi-turn loops drawn as up to 5 concentric outlines 5 px inside the first (never crossing labels or each other; the real turns are stacked axially, pitch in the label); current labelled rms; capacitor in the top gap (green when solved), feed box at the bottom; loop drawn in the back layer so the label-overlap check sees only real parts.

## Sources
- Balanis §5.2 (R_r, ohmic loss with proximity, ln(8a/b) − 2, the 100 MHz example): **from memory** of the 3rd edition; the example's answers were reproduced numerically.
- Grover, *Inductance Calculations* (parallel filaments, coaxial circles): formulas from memory, **checked** by numerical Neumann integration and the known limits (close circles → ln form, far circles → dipole limit, square constant 0.774).
- Elliptic integrals: K(1/√2), E(1/√2) checked against A&S table values.
- Yaghjian & Best 2005: bandwidth formula from memory; independently derived in the theory.

## Known limits and open items
- Proximity factor must be read by the user from Smith's curves; a table from Smith 1972 could replace the input if the paper can be obtained.
- No coupling-loop or gamma-match design; no stray capacitance; ground effects ignored.

## Review history
- f solved from a too-small C threw "The loop is too large for 3.217 GHz"; the fix text gave a per-turn perimeter for a diameter field.
- Extra turns (offset outlines) cut through the "I = …" and "d = …" labels and crossed the main loop (rev-loop-sq3, rev-loop-circ10).

## Changelog
- 0.1.0 (2026-11-30) — first release: small tuned loop (circle/square, multi-turn) with R_r, losses, inductance, tuning C, Q, bandwidth and capacitor voltage.
- 0.1.1 (2026-11-30) — review fixes: small-C error text with the minimum capacitor, size suggestion as diameter/side, concentric turns in the drawing, current marked rms.
