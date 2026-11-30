# Thermal Resistance Network — design notes

<!-- Read this before changing the calculator. Update it whenever you make a design choice.
     Version: the calculator's `version` in def.ts (SemVer: MAJOR.MINOR.PATCH). -->

**Id:** `thermal/thermal-resistance-network` · **Version:** 0.1.1 · **Files:** `model.ts`, `def.ts`, `theory.ts`, `diagram.ts`, `network-drawing.ts`, `index.ts`, `tests/calc-thermal-resistance-network.test.ts`

## Purpose and scope
One heat source, a list of elements: shared series elements from the junction to a split node, then up to three parallel paths (A–C) to the ambient. Each element is a direct R, conduction L/(kA), convection 1/(hA) or a spreader plate on a sink (Lee). Node temperatures, heat per path, the bottleneck element; solve T_J, max P, max T_A, or one element’s R for a target T_J.
Not covered: several heat sources (the solution would no longer be a simple ladder; kept to one source as the brief allowed), transient behaviour, 2-D/3-D plane spreading, radiation as its own element (help text says to add ~5 W/m²K to h), contact resistance (enter it as an element).

## Model and why
- Electrical analogy (Incropera ch. 3): R_total = R_shared + (Σ 1/R_b)⁻¹; q_b = P·R_par/R_b; T_J = T_A + P·R_total.
- Spreading: Lee, Song, Au, Moran (1995) closed form, ψ_max version (peak source temperature), with R = R₀ + R_c. Only ψ_max is used because the Lee (1998) worked example (R_c ≈ 0.66, total 1.66 °C/W) reproduces with it; the ψ_avg form was not verified and is left out. Lee states ≈ 5 % for aspect ratios ≤ 2.5 (from the article text); the review (2026-11-30, exact Bessel series) found that holds only for τ ≥ 0.1 and Bi ≤ 0.1: +25 % at ε 0.05, τ 0.02, Bi 1 (1 mm Cu on a 0.01 °C/W cold plate +16 %), −9.8 % at ε 0.05, τ 0.1, Bi 0.01. The page warns outside that range (overestimate corner, underestimate corner, otherwise generic); the exact series was not adopted (a warning was judged enough).
- Solve P and T_A: exact closed forms. Solve one R: `invert()` on the same forward model over [1e-9, 1e7] °C/W, after checking both ends (0 °C/W too hot → error; element on a parallel path not needed → error; series element can be > 10 M°C/W → error).

## Deliberate choices — ask before changing
- Flat list with a "Path" select per element (S/A/B/C), not nested lists: the form handles one list cleanly, and the order within a path is the list order from the junction side (section note says so; it is a rule across several values).
- Only "Thermal resistance" elements are solvable (◎ on R_θ via solvedWhen/onSolve with `solveItem`); switching that element to another kind returns to analysis. Results key `items.<i>.r` writes back.
- A zero-R path takes all the heat (split equally among zero-R paths).
- "Not needed" for a parallel element is a §5b error (no finite answer exists), not an ok report.
- Material presets: Incropera 3rd ed. Tables A.1–A.2 at 300 K as reproduced in Çengel & Ghajar 5th ed. Tables A-3/A-4 (copper 401, Al 237, Al 2024-T6 177, Si 148, SiC 490, BeO 272, alumina 36.0, tin 66.6, SS304 14.9, fused silica 1.38). No FR-4 or TIM preset: no primary source was fetched (a laminate data sheet fetch failed); the help says to use the data-sheet k.
- Default: TO-220-like stack, 10 W, 40 °C: θJC 1, 1 mm alumina insulator (160 mm²), 4 °C/W heatsink on path A, 30 °C/W leads+board on path B → T_J 86.6 °C, 87.8 % through the heatsink.
- T_J field max 1e14 so no analysed answer trips the range guard.
- Drawing: `network-drawing.ts` is a local extension of `thermalLadder` for parallel paths (same frame, source at the bottom, ambient rail at the top, node temperatures left of the first column; nodes on other columns get one-line labels right of the dot). A single path is drawn by `thermalLadder` itself. Also used by junction-temperature. No core change needed.

## Sources
- Çengel & Ghajar, Heat and Mass Transfer 5th ed., Appendix 1 (McGraw-Hill free PDF), Tables A-3/A-4, credited to Incropera & DeWitt 3rd ed.: **verified** (PDF read) for every k in the list.
- S. Lee, Electronics Cooling Jan. 1998: **text verified** (accuracy statement, worked example numbers, reference to Lee/Song/Au/Moran 1995); the equations were images in the web copy, so the formula is **from memory**, confirmed by reproducing the article’s worked example (0.657 / 1.657 °C/W).
- Incropera eqs. 3.6/3.9 numbering, Table 1.1 h ranges: **from memory**.
- Python re-implementation (`scratchpad/T1/net_ref.py`, written from the equations, bisection for the R solve): 240 random networks over all 4 solve options, 389 comparisons, worst relative difference 2.8e-15.

## Known limits and open items
- 1-D elements with uniform face temperatures; board planes are optimistic (theory says so and links to via and trace pages).
- The spreading element assumes a centred source; off-centre correction (Lee’s C_f) not included.
- One heat source only.

## Review history
- (builder) Diagram: branch node labels collided with the resistor label above (moved to the node’s centre line); path share < 1 % showed "0 %".

- Review 2026-11-30 (regression tests `review 2026-11-30 regressions`): (6) the ≈5 % Lee accuracy was claimed everywhere → range-specific warnings and corrected theory/notes; (7) shared 1 °C/W + path A 5 °C/W, P 1e-7 W, solve A’s R said "the other paths keep the junction at 41.0 °C" with no other path → treated as series.

## Changelog
- 0.1.0 (2026-11-30) — first release: series + up to three parallel thermal paths, conduction/convection/spreading helpers, node temperatures and heat shares, solve P, T_A or one R.
- 0.1.1 (2026-11-30) — review fixes: Lee spreading accuracy stated by range with warnings outside τ ≥ 0.1, Bi ≤ 0.1; "not needed" message for an element on the only parallel path.
