# Junction Temperature & Heatsink — design notes

<!-- Read this before changing the calculator. Update it whenever you make a design choice.
     Version: the calculator's `version` in def.ts (SemVer: MAJOR.MINOR.PATCH). -->

**Id:** `thermal/junction-heatsink` · **Version:** 0.1.0 · **Files:** `model.ts`, `def.ts`, `diagram.ts`, `theory.ts`, `index.ts`, `tests/calc-junction-heatsink.test.ts`

## Purpose and scope
Junction temperature from data-sheet package metrics, and the reverse solves (max power, max ambient, required
heatsink θSA, highest top/board reading). Four methods: θJA alone; heatsink stack (θJC + θCS + extra layers + θSA,
n identical devices on one sink, optional board path in parallel); ΨJT and ΨJB with a measured temperature.
Replaces `thermal/junction-temperature` and `thermal/heatsink-calculator`. Not covered: sizing a heatsink
(`thermal/heatsink-selection`), general networks (`thermal/thermal-resistance-network`), LDO dissipation
(`power/ldo-thermal`), transient impedance, different powers per device on one sink.

## Model and why
T_J = T_ref + P·θ (SPRA953D eq. 1, 5, 6, 8, 9; SLVA118A eq. 8–10; AN1040 app. A eq. 3). Heatsink stack per device:
θJC + θCS + Σθ + n·θSA (the sink carries n·P). Board path: θJA ∥ stack (eq. 6), with n devices each assumed to have
its own board path. All solves are closed-form inverses: exact round trips. Steady state, 1-D.

## Deliberate choices — ask before changing
- **One meaning of θJA** (builder 2026-12-05): junction–ambient with no heatsink, for the board the part sits on.
  SPRA953D eq. 6 itself uses that θJA in parallel with the stack, so one field serves both old roles: the θJA method,
  the "no heatsink" comparison in the heatsink method, and the board path. θJA is required (min 0.001) in both θ
  methods; the old heatsink page's "0 = skip" is gone (every data sheet gives θJA).
- **One "no heatsink needed" rule:** T_A + P·θJA ≤ target ⇒ status NO HEATSINK NEEDED, θSA box "—", results for
  the part alone (with or without the board path; with it, this is exactly where the required θSA becomes ∞).
  P = 0 is the same answer. A required θSA above 10 000 °C/W is also NO HEATSINK NEEDED ("almost none", warning
  gives the value; review pitfall 109.6 vs 109.59 °C). Below 0.001 °C/W it is shown, never written back.
- **One status rule** for every method and solve: the junction (analysed, or the target when solving) against
  T_J,max: TOO HOT (over), MARGINAL (< 10 °C, builder's threshold), PASS; NO HEATSINK NEEDED / NOT LIMITING override
  PASS/MARGINAL but not TOO HOT.
- **NO SOLUTION is an error report** (style guide §5/§5a: "—" boxes, no graphs), not the old heatsink page's ok
  status with best-case graphs. Even θSA = 0 too hot: the message gives T_J at θSA = 0 and the power that works.
- **NOT LIMITING** (ok): max power above 100 kW, max ambient above 500 °C, top/board limit above 1000 °C; the page
  computes at that limit and shows "> limit". The state keeps its old number, so a harness round trip from such a
  state is a known false positive.
- Presets switch the board path off (JEDEC θJA counts the package surface twice); warning when on with a preset.
- Method switch keeps the unknown if the new method offers it, else analysis (P is not solvable with Ψ).
- P row exists twice (solvable for θ methods, not for Ψ); T_J max 1e12 °C so an analysed answer is never refused.
- Defaults: LM317 SOT-223 new chip, 1 W at 50 °C, θJA method (mainstream regulator). Sink-method fields default
  to θCS 0.5 (Custom), θSA 10, n 1.
- Diagram: shared `thermalLadder`; parallel paths (board path, Ψ methods) use `thermalNetwork` from
  `thermal-resistance-network/network-drawing.ts` (read-only import). T_J two lines ("T_J target" in solve modes);
  layers drawn singly up to 4, 5–6 as one Σθ; θSA muted "none needed"; Ψ drawn on the junction→measured-point
  segment with "not a θ: × total P", branch captions 5–40 % / 60–95 % of P (SPRA953D §1, §2.2, §5.1).
- Stack table is not row-toned. Graphs: T_J (+ T_C, T_S, no-heatsink) vs power; max power vs ambient; T_J vs θSA
  (sink only, log x, subtitle with the θSA → 0 floor); Ψ: T_J vs measured temperature.
- Interface presets: all of AN1040 Table 1 for TO-220/TO-3/TO-126 (dry/grease, bare/mica) + soldered pad (0,
  SLVA118A §5). The old "TO-3 silicone pad 0.6" was a rounded typical value of AN1040 Table 2 (pads 0.37–0.79 °C/W at 3 mil, e.g. Chomerics 1674 0.592, mean ≈ 0.62); dropped because the pads differ by 2:1, so Custom with the pad's own value is better.
- Added preset: LM317 TO-263 new chip (41.0 / 0.9 / 10.4 / 22.6), from the same table.

## Sources
- TI SPRA953D (Mar 2024): **verified** (PDF read 2026-12-05): eq. 1, 5, 6, 7, 8, 9; §1 (70–95 %), §2.2 (60–95 %),
  §3.2, §5.1 (75–95 %); ΨJT 0.5–2 vs θJC 4–15 °C/W.
- TI SLVA118A (2008) §5, eq. 8–10, θCS ≈ 0 soldered, ex. 3 (θJA ≤ 35.7 °C/W): **verified**. It has no numeric
  heatsink example.
- onsemi AN1040/D Table 1, Table 2, app. A eq. 3: **verified**.
- TI data sheets LM317 SLVS044Z §6.3–6.5, LM358 SLOS068AB §5.2/5.4, TLV755P SBVS320D §5.3/5.4/7.1.5: **verified**.
- From memory / rule of thumb (unverified): θSA < 0.3 °C/W needs forced air; 70 °C heatsink burn hazard
  (ISO 13732-1 territory); 10–25 °C design margin; interface > 40 % of rise warning threshold (builder).

## Known limits and open items
- Board path with n > 1 assumes independent board paths. No published numeric example found for the heatsink or
  Ψ methods; those are checked against the Python reference only.

## Review history
- (phase 1) Limits (max power, θSA at rating) used the typed ambient instead of the solved one in solve-ambient
  mode; recompute changed the display. Fixed before release (fuzz test).

- (phase 2, 2026-12-05) Cross-check against the old junction-temperature and heatsink pages: 9520 comparisons
  (≥ 200 random states per method/solve, every old example). All agree to 0.1 % except 522 θSA solves, every one
  the deliberate "no heatsink needed" rule (old pages returned the eq.-5 θSA although the part alone met the target).
  Old heatsink page and its tests cite "SLVA118A ex. 3 with θJC 3, θCS 1 → 31.71 °C/W": not in SLVA118A (ex. 3
  only derives θJA ≤ 35.7 °C/W and picks a 32 °C/W TO-263); not ported. Old "TO-3 silicone pad 0.6" is a rounded Table 2 typical (dropped, see above).
  Added from the old pages: LM358 too-hot example, R_DS(on)-at-temperature hint in the power help.

- Review 2026-12-05: (1) heatsink TOO HOT advice said "no heatsink can fix it" when a smaller θSA or none worked
  (θJA 62, θJC 1, θCS 1.6, θSA 100, 1 W, 40 °C, rating 125: now "θSA ≤ 82.4 °C/W … or none at all, 102 °C"; the
  limits row too); (2) examples extended to 11 (θJA max power, TO-3, board path, no-solution error, ΨJB); the
  spec's d2pak, HS default 8 W and the LM317 TO-220 sink examples are covered by the ones kept, so they are left
  out; (3) diagram showed the target on T_J when no heatsink is needed: now the reached temperature; (4) no θSA
  above 10 000 °C/W quoted in the no-heatsink note.

## Changelog
- 0.1.0 (2026-12-05) — first release: merged junction-temperature and heatsink calculators.
