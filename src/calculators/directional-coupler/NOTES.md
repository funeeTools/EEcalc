# Directional Coupler — design notes

<!-- Read this before changing the calculator. Update it whenever you make a design choice.
     Version: the calculator's `version` in def.ts (SemVer: MAJOR.MINOR.PATCH). -->

**Id:** `rf/directional-coupler` · **Version:** 0.1.0 · **Files:** `model.ts`, `def.ts`, `theory.ts`, `index.ts`, `tests/calc-directional-coupler.test.ts`

## Purpose and scope
λ/4 coupled-line (backward) coupler on microstrip or centred stripline: Z₀ₑ/Z₀ₒ from the coupling, trace width and gap (design) or coupling from width and gap (analysis), the exact response with directivity, and the ±1 dB coupling band. Branch-line hybrid (any coupling, 3 dB typical): arm impedances, widths, λ/4 lengths, response, 20 dB band.
Not covered: multi-section couplers, Lange, broadside couplers (see the broadside-coupled page), loss.

## Model and why
- Pozar 4e §7.6: Z₀ₑ = Z₀√((1+c)/(1−c)), Z₀ₒ = Z₀√((1−c)/(1+c)).
- Response: even/odd half-circuits (Γ, T of each mode line between Z₀) with **separate εeff,e and εeff,o**, so microstrip directivity comes out of the model; length λ/4 for the mean phase constant. This is the standard even/odd model; it is exact for a symmetric quasi-TEM pair. Static (not dispersive) mode εeff.
- Coupled-line models imported read-only: differential-pair/model.ts (Kirschning–Jansen 1984 + Jansen thickness), stripline-diff/model.ts (Cohn 1955).
- W, S design: nested Brent (inner W for √(Z₀ₑZ₀ₒ) = Z₀, outer S for the coupling).
- Branch-line, general coupling: Z_a = Z₀√(1−c²), Z_b = Z_a/c — **builder’s even/odd derivation**, reduces to Pozar’s Z₀/√2, Z₀ at 3 dB, and checked by the exact network solution (|S₁₁| = |S₄₁| = 0, |S₃₁| = c at f₀; tests).

## Deliberate choices — ask before changing
- Solve-for: `ws` (design W and S together; both rows green) vs `c` (analysis). In branch-line mode W/S are hidden and the arm widths W_a, W_b are output rows (green) so a solved row is always visible; solveFor is then ignored.
- Directivity is predicted, not an input (the other calculator takes D as an input). Microstrip 20 dB couplers come out at ~5 dB directivity, which is realistic for an uncompensated coupler.
- Analysis on microstrip refuses W/H or S/H outside 0.05–20 (twice beyond the KJ fit, as on the differential-pair page): beyond that the fit gives Z₀ₑ < Z₀ₒ.
- The "too strongly coupled" branch was removed: edge-coupled lines never reach 0.5 dB; the C field’s min guards it.
- Gap warning at 75 µm (3 mil): a common PCB etch limit; warning only.
- Default: 20 dB, 50 Ω, 2.4 GHz on 0.762 mm RO4350B (a typical sampling coupler).

## Sources
- Pozar §7.5, §7.6 and example 7.7 (Z₀ₑ 55.28, Z₀ₒ 45.23 Ω, ℓ = 1.684 cm): from memory, consistent with the formulas. Pozar reads W/b and S/b from a chart; this page computes them exactly (W/b 0.811, S/b 0.306 with Cohn; checked against an independent Python K/K′ evaluation to 3e-12).
- Reed & Wheeler 1956 (even/odd method), KJ 1984, Cohn 1955: citations from memory.
- Independent Python (full 4-port nodal admittance of the coupled pair, not the even/odd formulas): 120 states, S ≤ 2e-15; branch-line nodal 60 states ≤ 5e-16.

## Known limits and open items
- No loss, no dispersion of the mode εeff, no end/bend parasitics; branch-line T-junctions not modelled.
- Directivity compensation (capacitors, overlays, wiggles) not modelled.

## Review history
- (review 2026-11-29) branch-line bandwidth used a 0.002 grid without bisection (up to 3.8 % off; C 2.3 dB, f₀ 4.37 GHz): now bisected; regression test.
- (review 2026-11-29) unprintable shunt arm left the stale W_b in the box: W_a/W_b now always written (0 = no printable width).
- (review 2026-11-29) stripline analysis had no range check (W/b 31 with a 1 µm gap accepted): now refused outside W/b 0.01–20, S/b 0.005–20 (the design search range).
- (builder) analysis with W/H = 10⁴ gave a negative coupling (KJ fit out of range): now refused with the reason.
- (builder) an uncoupled analysed pair printed "Infinity dB": now "immeasurably small".

## Changelog
- 0.1.0 (2026-11-29) — first release: coupled-line coupler (design/analysis, predicted directivity) and branch-line hybrid with exact responses.
