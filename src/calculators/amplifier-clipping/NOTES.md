# Amplifier Clipping — design notes

<!-- Read this before changing the calculator. Update it whenever you make a design choice.
     Version: the calculator's `version` in def.ts (SemVer: MAJOR.MINOR.PATCH). -->

**Id:** `audio/amplifier-clipping` · **Version:** 0.1.1 · **Files:** `model.ts`, `def.ts`, `theory.ts`, `index.ts` (circuit drawn there), `tests/calc-amplifier-clipping.test.ts`

## Purpose and scope
Where an amplifier clips and how much headroom a signal has: rail and dropout (single-ended / BTL, split / single
supply) and an optional current limit → clip level, largest clean sine, programme power at clip, input sensitivity;
headroom of a signal (input level, gain, crest factor); solve the rail, input level or gain for a headroom target;
THD and clipped time of a sine overdriven to the same peak. Distinct from `audio/power-amplifier-gain` (directory
`audio-amp-gain`), which sizes rails and gain from a rated power; this page starts from the rails and the signal.
Not covered: soft clipping, rail sag dynamics, reactive loads, thermal limits.

## Model and why
- Clip level = `maxCleanPower` of the power-amplifier page (imported, not copied): SE split V_S − V_od, SE single V_CC/2 − V_od, BTL single V_CC − 2V_od, BTL split 2V_S − 2V_od (LM3886 SNAS091C eq. 9 used backwards); capped by I_lim·R_L.
- H = 20·log₁₀(V_clip/(A_v·V_in·CF)); P_max = V_clip²/(2R_L); P_avg at clip = V_clip²/(CF²R_L).
- Hard-clipped sine: closed-form mean square and fundamental from the Fourier series (θ = asin(c/a)); THD = harmonic rms / fundamental rms.
- All solves closed form (rail via `rails()` of the power-amplifier page).

## Deliberate choices — ask before changing
- **Headroom is relative to the signal's own peak** (crest factor included), not to a sine rating. A sine test is CF = 3.01 dB. (builder, 2026-11-30)
- **The overdrive figures use a sine with the same peak as the signal**, as an indication of how hard it clips; a programme's real THD depends on its statistics. Labelled "sine with the same peak". (builder)
- **Current-limited clip level**: the rail solve fails with a specific message when I_lim·R_L is below the needed peak (no rail helps); the rail round-trip test skips current-limited states for that reason. (builder)
- Gain only in dB, input only in V (dBu/dBV shown as notes): keeps the page lean; the power-amplifier page has the multi-form inputs. (builder)
- Headroom box −100 … +200 dB so solved/analysed values fit; random fuzz fails often (wide boxes) and the threshold is lowered with a comment.
- Warnings: clipping (H < 0, with the rail that would fix it), current-limited, load < 2 Ω (R_L/2 in a bridge). Notes: < 1 dB headroom, single-supply coupling capacitor, CF < 3 dB, constant-dropout and hard-clip caveats.
- Drawing: amplifier between its rails (BTL: slave inverter fed from the master output), speaker, and a panel with the load voltage over two cycles flattened at ±V_clip (rails dotted for SE split). Clip lines red when clipping; solved quantity green. The core speaker's "R_L / value" TT overlap flag is the subscript bbox (false positive).

## Sources
- TI LM3886 data sheet SNAS091C — rail rule (via the power-amplifier page, whose NOTES record it as verified); the 40 W/4 Ω design (17.9 V peak + 4 V) is reproduced backwards in a test.
- Clipped-sine closed forms: derived here; **verified numerically** against a pure-Python DFT (16384 samples, odd harmonics to 199): THD agrees to 2e-5 relative, clipped fraction to sample resolution.
- D. Self, *Audio Power Amplifier Design* (6th ed.) — clipping/headroom background: **from memory**.
- AES17 / IEC 60268-3 (rated output at stated distortion), IEC 60268-5 (0.8 × rated impedance): **from memory**.

## Known limits and open items
- Dropout taken as constant; real dropout rises with current and rails sag under load.
- No soft-clip model and no programme-statistics THD.
- Dropout constant; see the review history for the harness run.

## Review history
- Reviewer (2026-11-30): car-btl "R_L / 4 Ω" ran into the speaker (flipped label on the cone side; core label/value TT on all examples) → own labels right of the speaker, panel moved to x = 318; BTL slave amplifier had no line to the top rail → both halves drawn on both rails; rail solve with 0 V dropout and 90 µV input hit the generic range error → specific "rail would have to be only …" message. Regression test for the message.
- Builder harness (2026-11-30): HIGH solve option key 'gain' ≠ field key 'gainDb' (◎ on the gain gave "Unknown solve-for choice") → key renamed; HIGH split → single on a 4.39 V rail left no swing → the supply switch now keeps the total supply (±V ↔ 2V). Kept: roundtrip on the current-limit example (rail not unique when the current limit sets the clip; commented in def.ts); typed-number errors.

## Changelog
- 0.1.1 (2026-11-30) — review fixes: BTL drawing (labels, slave supply), specific message for a rail below 0.1 V.
- 0.1.0 (2026-11-30) — first release: clip level, headroom, rail / input / gain solves, current limit, SE vs BTL, clipped-sine THD.
