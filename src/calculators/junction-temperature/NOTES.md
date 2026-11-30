# Junction Temperature — design notes

<!-- Read this before changing the calculator. Update it whenever you make a design choice.
     Version: the calculator's `version` in def.ts (SemVer: MAJOR.MINOR.PATCH). -->

**Id:** `thermal/junction-temperature` · **Version:** 0.1.1 · **Files:** `model.ts`, `def.ts`, `theory.ts`, `diagram.ts`, `index.ts`, `tests/calc-junction-temperature.test.ts`

## Purpose and scope
T_J from the data-sheet package metrics, four ways: θJA alone, a heatsink stack θJC + θCS + θSA (optionally with the board as a θJA path in parallel), ΨJT from a measured package-top temperature, ΨJB from a measured board temperature. Solves max power, max ambient, required θSA, and the highest surface reading that still means the target T_J. Derating graph P_max vs T_A.
Not covered here (linked from the theory): several devices on one sink, extra layers and measured interface presets (`thermal/heatsink-calculator`); general series/parallel networks with conduction/convection/spreading (`thermal/thermal-resistance-network`); LDO dissipation (`power/ldo-thermal`). The distinct focus of this page is the metrics themselves (θJA board caveat, Ψ vs θ) with data-sheet presets.

## Model and why
- Every method is T_J = T_ref + P·θ_path (SPRA953D eqs. 1, 5, 6, 8, 9). Eq. 6 is θJA ∥ (θJC + θCS + θSA).
- All solves are exact closed-form inverses of that one linear equation (no second synthesis formula; the round trip is exact). θSA with the board path inverts eq. 6: X = need·θJA/(θJA − need), θSA = X − θJC − θCS; need ≥ θJA means no heatsink is needed.
- Ψ is never added to anything; the diagram shows why (the heat splits; Ψ divides one path’s ΔT by the whole P).

## Deliberate choices — ask before changing
- Methods select: `ja` (default), `sink`, `psiJT`, `psiJB`. Solve options per method: ja {tj, p, ta}; sink {tj, p, ta, thetaSA}; psi {tj, tt/tb}. Switching method keeps solveFor when it still exists, else returns to analysis (builder, 2026-11-30). P is not solvable in Ψ methods (the measured temperature itself depends on P), so the P row is duplicated with `visible` (one solvable, one not), as differential-via does.
- "No heatsink needed" (θSA solve with the board path, board alone cool enough, or a required θSA above the 1e5 °C/W field maximum: "almost no heatsink") is an answer, not an error: ok:true, status NO HEATSINK NEEDED, solved box "—", results for the board alone. Same convention as the heatsink calculator.
- Presets fill θJA, θJC, ΨJT, ΨJB and T_J,max from TI Thermal Information tables, and switch the board path off: their θJA is the JEDEC figure measured without a heatsink, so putting it in parallel with a heatsink counts the package’s own surface/tab twice (review 2026-11-30: LM317 TO-220, 5 W, 50 °C, θCS 0.5, θSA 10 → 86.5 °C vs 103.0 °C). With the board path on and a preset θJA the page warns. LM317 labels name the die (DCY new chip; KCS, KTT legacy chip); `load` maps the 0.1.0 labels. θJC is RθJC(bot) where given (TO-220 0.1, TO-263 1.1 °C/W: the tab), else RθJC(top). The TO-220 0.1 °C/W is TI’s published legacy-chip value; it looks low but is what the table says. TLV755P EVM row has no RθJC; the JEDEC package value (118.4) is kept. T_J,max = top of the recommended range (125) except LM358 (150, absolute maximum; no recommended T_J in its table).
- Default: LM317 SOT-223 (new chip, θJA 59.6), 1 W, 50 °C → 109.6 °C, 15.4 °C margin: a mainstream regulator case with a real answer.
- T_J field max 2e9 °C so an analysed answer never trips the range guard after a switch (harness high flag, 2026-11-30); absurd values are shown with TOO HOT instead.
- Diagram node labels for T_J are two lines only ("T_J target", "125.0 °C > max"): a third line runs into the source block of `thermalLadder`.
- Board-path and Ψ drawings use the local parallel extension `thermal-resistance-network/network-drawing.ts` (single paths still go through `thermalLadder`). The "5–40 % / 60–95 % of P" labels span SPRA953D’s figures (§1 “almost 70%–95%” in the JEDEC θJA test, §2.2 60–95 %, §5.1 75–95 %).

## Sources
- TI SPRA953D (rev. March 2024): **verified** (PDF read): eqs. 1, 4–9, §1 (70–95 % via board), §3 (Ψ not θ, 0.5–2 °C/W typical ΨJT), §3.2 (no Ψ with a heatsink), Table 3-1 board size 114.3 × 76.2 mm.
- TI data sheets **verified** (PDF tables): LM317 SLVS044Z §6.4/6.5, LM358 SLOS068AB §5.4, TLV755P SBVS320D §5.4 and §7.1.5 (ΨJT/ΨJB equations, T_B 1 mm from the package edge).
- TI SLVA118A example 3 (θSA 31.71 °C/W): taken from the heatsink calculator’s NOTES, not re-read.
- JESD51-2A/-3/-6/-7/-14: cited from SPRA953 and memory; the standards themselves were not read.
- Python re-implementation (`scratchpad/T1/jt_ref.py`, from SPRA953): 660 random states over all 11 method/solve pairs; all agree to 1.4e-14 relative except 11 states where the page correctly reports an ambient/surface below absolute zero.

## Known limits and open items
- Steady state; θ constant (no temperature, airflow or power dependence).
- Eq. 6 is an approximation; its accuracy depends on the user’s θJA for their own board.
- Only TI parts in the presets (full θ/Ψ tables, verified). Other makers’ parts could be added from their data sheets.

## Review history
- (builder) Mode-switch harness: high flag "T_J would have to be 42720 °C" after a method switch with P typed at 5 kW → T_J max raised to 2e9 °C.

- Review 2026-11-30 (5 items, regression tests `review 2026-11-30 regressions`): (1) JEDEC θJA paralleled with a heatsink double-counts (LM317 KCS 5 W, 50 °C: 86.5 vs 103.0 °C) → warning, presets turn the board path off, d2pak example now without board path; (2) board alone at 109.6 °C, target 109.59 °C → "θSA would have to be 355100 °C/W" range error → "almost no heatsink" answer; (3) T_A 130 °C > 125 °C rating said "keep the power below 0 W" → says the ambient is above the rating; (4) LM317 preset labels did not name the die; (5) "70–95 %" misquoted SPRA953D → quoted per section.

## Changelog
- 0.1.0 (2026-11-30) — first release: T_J from θJA, a heatsink stack (± board path) or a measured ΨJT/ΨJB surface temperature; solves P, T_A, θSA, surface limit; derating graph; TI data-sheet presets.
- 0.1.1 (2026-11-30) — review fixes: warning and preset default for a JEDEC θJA board path beside a heatsink; "almost no heatsink" instead of a range error; ambient-above-rating message; LM317 labels name the die; SPRA953D percentages quoted accurately.
