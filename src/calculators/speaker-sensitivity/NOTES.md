# Speaker Sensitivity — design notes

<!-- Read this before changing the calculator. Update it whenever you make a design choice.
     Version: the calculator's `version` in def.ts (SemVer: MAJOR.MINOR.PATCH). -->

**Id:** `audio/speaker-sensitivity` · **Version:** 0.1.1 · **Files:** `model.ts`, `def.ts`, `theory.ts`, `index.ts` (sketch drawn there), `tests/calc-speaker-sensitivity.test.ts`

## Purpose and scope
SPL at a listener from a loudspeaker's sensitivity, the power per speaker and the distance; or the power for a target
level, or the distance at which it is reached. Converts 1 W/1 m ↔ 2.83 V/1 m sensitivity through the nominal impedance,
adds N identical speakers (power or pressure sum), and sizes the amplifier sine rating for the programme peaks
(crest factor). Not covered: room acoustics (reverberant field, critical distance → the RT60 and room-modes pages),
power handling and compression, directivity off axis (only as a manual placement correction), air absorption.

## Model and why
- L = S_1W + 10·log₁₀ P − 20·log₁₀ d + G_N + G_b (free-field point source; JBL SSDRM 1999 ch. 2; Beranek & Mellow ch. 4).
- S_2.83V = S_1W + 10·log₁₀(2.83²/Z), with the literal 2.83 V (so +0.0048 dB at 8 Ω, not 0).
- G_N = 10·log N (uncorrelated / power sum) or 20·log N (in phase / pressure sum); each speaker gets P.
- Amplifier rating per speaker = P·CF²/2: the sine whose peak equals the programme peak (same as the power-amplifier page's programme headroom).
- All inversions closed form; round trips exact to 1e-12.

## Deliberate choices — ask before changing
- **P is the average electrical power per speaker**, not the amplifier's rating: the level is an average (rms) level and the peaks are L + CF. The amplifier rating is a result. (builder, 2026-11-30)
- **Placement gain is a user number, default 0 dB**, not a half-space/free-field switch: whether a boundary adds +3 or +6 dB depends on frequency and on whether the maker measured in 2π or 4π; a switch would pretend to know. Explained in help and theory. (builder)
- **Coherent sum is offered only with an explicit assumption note** (equidistant, path differences ≪ λ). (builder)
- **SPL box −200 … 400 dB** so every reachable answer fits (§5a); typed values are still sane. Random-target fuzz therefore fails often; fuzz threshold lowered with a comment. (builder)
- Distance units are a local table (m, cm, km, ft; no miles, see def.ts), `unitFamily: 'none'`: listening distances in PCB millimetres would be unreadable. (builder)
- Sensitivity "given as" is a select; the other form is a plain result (not written back into its hidden box, whose range it could leave — harness flag); switching converts the value (as on the headphone page). (builder)
- Warnings: peak above 194 dB SPL, near field (< 1 m), sensitivity outside 70–120 dB/W (horn drivers reach 118 dB, JBL example), amplifier rating > 5 kW. Notes: 4 Ω at 2.83 V, coherent assumption, long throw (> 50 m), CF < 3 dB, free-field/room caveat. Only the near-field example warns.
- Diagram: amp block → up to three speakers (× N label) → wave arcs → listener head, dimension line d; the solved value is green (amp block, L, or d). Text inside the amp block is the block's own label (TP hits on `rect.sch-block` are intended).

## Sources
- JBL Professional, *Sound System Design Reference Manual* (1999), ch. 2 — **verified** (PDF text): inverse-square exercises 113 dB → 83.5 dB at 30 m; 118 dB + 20 dB − 42 dB = 96 dB at 120 m (nomograph; exact 96.42); power addition 90 + 84 → 91 dB. Used in tests.
- Beranek & Mellow, *Acoustics: Sound Fields and Transducers* (2012) ch. 4 — point source, half-space: **from memory**.
- Everest & Pohlmann, *Master Handbook of Acoustics* — critical distance / reverberant field (note only): **from memory**.
- Small (1972) JAES and IEC 60268-5 — sensitivity and rated impedance definitions: **from memory**.
- 2.83 V = √8 V convention: common industry practice, **from memory**; the page uses 2.83 V literally.

## Known limits and open items
- No reverberant-field option (Hopkins–Stryker); could be added with a room constant input.
- No speaker power-handling check (needs AES2/IEC 60268-5 power ratings as inputs).
- No air absorption (ISO 9613-1) for long throws.

## Review history
- Reviewer (2026-11-30): 1000 in-phase speakers × 1 MW at 1 cm showed 330 dB SPL without comment → warning when the peak level passes 194 dB SPL (one atmosphere). Regression test.
- Builder harness (2026-11-30): solved other-form sensitivity written back past its box (sensW ×10 → sensV 150.005 > 150) → now a plain result; ft-only big solved distances and mi-small ones unreadable → miles dropped. Remaining flags: typed-number errors only.

## Changelog
- 0.1.1 (2026-11-30) — warning above 194 dB SPL peak (non-linear air), from review.
- 0.1.0 (2026-11-30) — first release: SPL at a distance, power or distance for a target level, 1 W ↔ 2.83 V, N speakers, peak headroom and amplifier rating.
