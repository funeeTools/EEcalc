# BLDC Winding — design notes

<!-- Read this before changing the calculator. Update it whenever you make a design choice.
     Version: the calculator's `version` in def.ts (SemVer: MAJOR.MINOR.PATCH). -->

**Id:** `motor/bldc-winding` · **Version:** 0.1.1 · **Files:** `model.ts`, `def.ts`, `diagram.ts`, `theory.ts`, `index.ts`, `tests/calc-bldc-winding.test.ts`

## Purpose and scope
First-pass design of a fractional-slot concentrated (tooth-coil) winding: layout and winding factor for a slot/pole count (single or double layer), balance check and the balanced pole counts for the slot count, cogging LCM and Zhu–Howe C_T, unbalanced-magnetic-pull flag, valid parallel paths, K_v from turns (or turns / stack length for a target K_v) via the fundamental flux per pole, wire size from the slot fill (AWG), current density and phase resistance. Tables: pole-count combinations (row tones), coil layout. Graphs: k_w and C_T by pole count; K_v vs turns. Drawing: stator teeth with phase-coloured coils and the rotor magnets.
Not covered: distributed (overlapping) windings, harmonics/sub-harmonics, cogging amplitude, saturation, leakage, end-turn length estimates — anything that needs FEA or invented coefficients.

## Model and why
- Star of slots: slot phasor angle k·p·360°/Q; tooth coil EMF = e^{jθ_j} − e^{jθ_{j+1}}; 60° phase belts centred on 0° (A+), 60° (B−), 120° (C+)… with a 1e-7° offset so phasors on a belt edge (q = 1/2 combinations) go consistently to one belt. k_w = |Σ ± coil phasors|/(2·N_coils); k_p = sin(pπ/Q), k_d = k_w/k_p. Balance is checked numerically (equal counts, equal magnitudes, 120° apart) and the textbook Q/(3·gcd(Q,p)) rule is shown beside it.
- Parallel paths: valid when every path can get the same number of coils at each signed EMF angle (gcd of the group counts). Derived from the requirement of equal path EMFs rather than quoted from a table.
- Back-EMF: E_ph,pk = p·ω·N_ph·k_w·Φ₁, Φ₁ = B̂₁·D·L/p, B̂₁ = (4/π)·B_g·sin(α_m·π/2); K_LL = √3·E_ph/ω (wye) or E_ph/ω (delta); K_v = 1/K_LL (line-to-line peak convention, same as `motor/bldc-motor`).
- Magnet estimate B_g = B_r/(1 + μ_rec·g/l_m): surface PM, no leakage, no Carter factor (note says it reads high).
- Wire: bare-copper fill; conductors per slot 2·N_c (double) or N_c (single); largest AWG that fits (ASTM B258 formula, imported from `wire-gauge/model.ts`); R_ph = ρ₂₀·N_ph·l_turn/(a·A_Cu) with 1/58 Ω·mm²/m (IEC 60028).

## Deliberate choices — ask before changing
- **Unbuildable combinations (unbalanced, or single layer with an odd slot count) are a result, not an error**: status UNBALANCED, the reason and the balanced pole counts as warnings, K_v/turns/k_w blanked, the combinations graph kept. A first version made them NO SOLUTION errors; the mode-switch harness flagged the layer switch (9/8 double → single) as a red error after a setting switch, and the graph is what the user needs then (builder, 2026-11-30).
- **Turns solve rounds to a whole number** and writes it back; the built K_v is a separate result `kvActual` and a note gives the exact turns. Harness round-trip flags for `nc` are therefore expected.
- Not copied from other calculators: a fixed 0.8 T gap density, a slot-area estimate from the bore, and an end-turn length 2L + 0.7D — invented coefficients. Here B_g, A_slot and the mean turn length are inputs (the last optional).
- Phase colours use theme variables (A `--accent`, B `--amber`, C `--fail`; reversed coils at 40 % opacity) because there are no shared phase-colour classes; iron is a tint of `--border-strong`. A shared `sch-phase-a/b/c` class set would be cleaner (reported to the lead).
- Default: an illustrative 12-slot/10-pole Ø40 mm × 30 mm inner-rotor servo (B_g 0.85 T, α_m 83 %, 12 turns, 60 mm² slots, 40 % fill) — design values, not a catalogue part.
- Warnings: q > 1/2, q < 1/4, gcd(Q, 2p) = 1 (unbalanced pull), B_g > 1.2 T (tooth saturation), wire outside 4/0…56 AWG.

## Sources
- Winding factors 0.866 / 0.933 / 0.945 / 0.949 / 0.966 for the usual combinations: published tables (El-Refaie 2010; Hendershot & Miller) **from memory**, confirmed by the closed forms ((2+√3)/4… and sin 75°) and by the independent Python.
- Bianchi & Dai Prè 2006 (star of slots, Q/(3t) rule), Cros & Viarouge 2002, Zhu & Howe 2000 (C_T), Hanselman 2006 (magnet circuit): cited **from memory**, not re-read.
- The unbalanced-pull rule gcd(Q, 2p) = 1 is a symmetry argument written here (no rotational symmetry → net radial force); consistent with the known 9/8 and 15/14 cases.
- Python re-implementation (EMF by time-domain flux linkage and numerical derivative + DFT, phase belts by a search over belt alignments for the balanced layout with the highest k_w, AWG by table search): 150 random balanced designs, 50 per solve option, max relative difference 2.3e-15.

## Known limits and open items
- Fundamental only; a trapezoidal motor's flat-top EMF is lower than the fundamental peak, so its block-commutation K_v is somewhat higher than computed.
- Single-layer balance relies on the numerical check (no textbook single-layer rule is applied).
- No slot-leakage inductance or end-turn estimate.

## Review history
- Review 2026-11-30: note and theory said the flat-top EMF and K_v are both higher (impossible, K_v = 1/K_e); now EMF lower, K_v higher.
- Harness 2026-11-30: layer switch on the 9-slot example gave a red error (single layer, odd Q). Now a status result.

## Changelog
- 0.1.1 (2026-11-30) — review fix: flat-top EMF / K_v direction in the note and theory.
- 0.1.0 (2026-11-30) — first release: tooth-coil winding layout, winding factor, balance, cogging LCM, turns/stack length for a K_v, wire from slot fill.
