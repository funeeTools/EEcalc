# Waveguide — design notes

<!-- Read this before changing the calculator. Update it whenever you make a design choice.
     Version: the calculator's `version` in def.ts (SemVer: MAJOR.MINOR.PATCH). -->

**Id:** `rf/waveguide` · **Version:** 0.1.1 · **Files:** `model.ts`, `def.ts`, `diagram.ts`, `theory.ts`, `index.ts`, `tests/calc-waveguide.test.ts`

## Purpose and scope
Hollow metal guide, rectangular or circular, with a uniform filling: cutoff, λg, β, v_p, v_g, wave impedance,
conductor and dielectric loss, evanescent decay below cutoff (vents), the propagating modes and the TE₁₀ power rating.
Solves the size for a target cutoff, the frequency for a target λg, or the size for a target λg at f.
Replaces `rf/waveguide-cutoff` (Rectangular Waveguide) and `rf/circular-waveguide`.
Not covered: ridged, elliptical, coaxial or partly filled guides, bends and discontinuities, roughness, VSWR derating,
a round-guide power rating (none of the old pages had them).

## Model and why
- Pozar §3.1/3.3/3.4 closed forms for cutoff, β = √(k² − k_c²), λg, v_p, v_g, Z_TE = kη/β, Z_TM = βη/k, decay √(k_c² − k²).
- Conductor loss: power-loss method. Rectangular: the wall integral written out once for any TE_mn / TM_mn (index 0
  handled by the cos²/sin² wall integrals), = Pozar 3.96 for TE10 and RWVD §8.4 for TM. Circular: Marcuvitz closed
  forms (= Pozar 3.133 for TE11). Dielectric loss k²tanδ/2β (Pozar 3.29). Smooth walls, R_s from bulk σ.
- Bessel J_n by Miller's backward recurrence (DLMF 3.6(vi)); zeros by scan + bisection to ~1e-15, table n ≤ 12, m ≤ 12
  built once on first use (~20 ms).
- Exact mode count for any size and frequency. Rect: lattice count row by row. Circular: one Miller pass at x = ka gives
  sign J_n(x), J_n′(x) for all n; interlacing (DLMF 10.21(i)) makes C_{n+1} ∈ {C_n − 1, C_n} and D_n ∈ {C_n, C_n + 1},
  parity from the signs; C₀ from (m − ¼)π bounds + sign of J₀. Cost O(ka): < 1 ms for real guides, ~50–100 ms at the
  absurd corner (5 m radius, 3 THz, εr 100); both counts are memoised for the last input.
- Accuracy: the formulas are exact for the ideal guide; loss assumes f not within a few % of cutoff (warned).

## Deliberate choices — ask before changing
- One index convention (builder, 2026-12-05, per user brief): indices are entered in the order written in the mode name.
  Rect TE_mn: m across a, n across b. Circular TE_nm: n around, m radial (Pozar's letters). A note in the Mode section
  states it per shape. Index ranges: rect 0–10, circular n 0–10, m 1–10 (the old C page stopped at 7/5).
- Circular counts are exact (user brief: no more "at least N"); counts list mode names, and the note gives the number of
  field patterns counting both polarisations of n ≥ 1 (TE11 alone is still "SINGLE MODE").
- solveFor keys: `fc` (analysis: f_c and λg green), `size` (◎ on f_c: target cutoff → a or radius), `f` (◎ on λg:
  target λg → f), `sizeLg` (◎ on the size while λg is the target → size at the entered f). Separate size keys per shape
  (`a`, `b`, `rad`) and index keys (`m`, `n` / `cn`, `cm`) so switching shape and back keeps each shape's own guide.
- Shape and mode-type switches return to the analysis (targets belong to the old mode); TM on the rectangular guide
  bumps a 0 index to 1. A WR preset while solving the size returns to the analysis (or to `f` from `sizeLg`).
- "No solution" is an error naming the limit (old-page decision kept). Solved a / f within 1e-9 of a field limit snap
  onto it. λg is written back only up to 1000 km (field max); above that the card shows the value, the box "—".
- Below cutoff λg has no value: the λg box shows "—" and keeps its stale state value, so a harness round-trip flag from
  cut-off states is legitimate.
- Square guide: single-mode band "none" (TE10/TE01 degenerate), multimode warning says to make a ≠ b.
- Mode-table tones judge single-mode use (cut-off higher modes are not red). Ratios in band messages print 4 decimals.
- Defaults: WR-90, 10 GHz, TE10, air, copper, 1 m (rect); 10.5 mm radius for the circular shape. Breakdown 3 MV/m.
- Loss graph: selected mode total / conductor / dielectric on both shapes; the circular shape adds the TE11, TM01, TE01
  conductor curves (the classic comparison), log y axis instead of the old capped linear one.
- Examples: 6 spanning both shapes (Pozar 3.1, 3.2, a size design, TE01, a vent). Left out of the old 12: WR-90 slot
  array (solve f), WR-90 at 16 GHz, TM01 rotary joint, round-guide radius design — the λg solves are reached with ◎.

## Sources
- Pozar, Microwave Engineering 4th ed. (2012): equations and examples 3.1 / 3.2 — from memory, not opened; the
  example numbers in the tests (9.72 GHz, α_d 0.119 Np/m, α_c 0.050 Np/m; 12.19 / 15.92 GHz, α_d 0.172 Np/m) are
  reproduced by the independent Python field integration, so the formulas are confirmed numerically.
- Collin; Ramo–Whinnery–Van Duzer §8.4; Marcuvitz §2.2–2.3: cited for the loss method, not opened.
- A&S Table 9.5 zeros: from memory, matched by the Python Bessel-integral scan to 1e-9.
- WR table (EIA RS-261-B / IEC 60153-2 / Pozar App. I), metals (Pozar App. F), fillings (Pozar App. G): from memory,
  **unverified** against the documents; WR a values follow from the WR number by definition.

## Known limits and open items
- No surface roughness, plating or joint loss; no round-guide power rating; no partial fills.
- Field arrows in the drawing alias for high-order modes (grid capped at 15 × 11).

## Review history
- Review 2026-12-05 (no wrong numbers): TE₁₀ → TM → TE landed on TE₁₁ (now the bumped TE indices are restored); circular multimode advice always named TM₀₁ (now follows the selected mode); circular dimension spanned the diameter but was labelled a (now "2a", extension lines clear of the wall); every wall drawn copper (now gold / grey per metal); "J10′" lacked a subscript.
- Phase-2 comparison with the old pages (2026-12-05): 1429 random states on both, all of f_c, λg, β, Z, α_c, α_d,
  loss over length, P_max and the status agree within 0.1 %; all 12 old examples agree. Only the mode counts differ:
  the old rectangular page counted only m, n ≤ 10 and showed it as exact (WR 248 × 194 mm, εr 8.15, 229 GHz: old 220,
  exact 1 430 016), the old circular page stopped at 80 ("at least"). New counts confirmed by Python brute force.
- Added after the comparison: inner-diameter row (circular), the rotary-joint TE₁₁-suppression note, regression tests
  for the old review fixes (3.35 THz f_c, 24 THz high-order mode, λg near cutoff, WR-90 16 GHz table tones).

## Changelog
- 0.1.0 (2026-12-05) — first release: rectangular and circular guide in one page, exact Bessel zeros and mode counts.
- 0.1.1 (2026-12-05) — review fixes: TE indices restored after a TM round trip, mode-aware multimode advice, diameter dimension and metal colours in the drawing, J subscript, TM example tests.
