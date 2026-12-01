# Audio Delay Time — design notes

<!-- Read this before changing the calculator. Update it whenever you make a design choice.
     Version: the calculator's `version` in def.ts (SemVer: MAJOR.MINOR.PATCH). -->

**Id:** `audio/audio-delay-time` · **Version:** 0.1.0 · **Files:** `model.ts`, `def.ts`, `theory.ts`, `index.ts`, `tests/calc-audio-delay-time.test.ts`

## Purpose and scope
Delay for aligning a delayed loudspeaker (delay tower, front fill, under-balcony, tops vs subwoofer) with a main
system: distance ↔ time with c(T), a precedence (Haas) offset, the delay in samples and as a phase at one
frequency, plus tempo-synced musical delays (note value, dotted, triplet; tempo ↔ note delay). Not covered:
humidity, wind and temperature gradients, processor latency, coverage geometry (where the alignment holds).

## Model and why
- c = 343.2 √(T/293.15 K) imported from `rt60/model.ts` (ISO 9613-1 reference, dry air).
- t_d = (d_main − d_fill)/c + t_H. Samples N = round(t_d f_s). Phase 360° f t_d, shown wrapped to ±180° and unwrapped.
- Beat = quarter note = 60/BPM; note of k beats = 60k/BPM; dotted × 3/2; triplet × 2/3.

## Deliberate choices — ask before changing
- **Humidity left out** (builder, 2026-11-30): the brief allows it only with a cited formula (Cramer 1993 / ISO
  9613-1); its coefficients could not be verified here. The effect is a few tenths of a per cent (stated in the
  theory without a number per RH).
- **Signed delay**: when the delayed speaker is farther than the main one the delay is negative (field range −10…10 s)
  with a warning to delay the main instead — a real answer, so not an error.
- **Solve options**: delay (analysis), main distance, delayed-speaker distance. Tempo ↔ note delay is a separate
  “given as” pair (`tempoBy`, ◎ on either row) so a musical solve never disturbs the alignment unknown.
- **Default precedence offset 10 ms** (typical 5–20 ms for delay towers); warning above 30 ms (echo risk, Haas).
- Default: delay tower 40 m out, listener 60 m from the main PA, 20 °C, 48 kHz, 100 Hz phase, 120 BPM dotted eighth.
- Fuzz threshold > 80 of 400 ok: random delays with a solved distance, and random note delays (tempo out of
  20–400 BPM), are legitimately refused with their own messages.
- Drawing: main stack, delayed speaker on a tower (position only schematic: two distances do not fix a layout),
  listener, both paths labelled with distance and travel time, and an arrival timeline showing the offset.

## Sources
- ISO 9613-1:1993 reference c0 = 343.2 m/s at 293.15 K — verified indirectly (same constant as the RT60 page,
  which cites eq. 1 basis); √T law is ideal-gas physics.
- Haas 1951 / JAES 20(2) 1972 translation: the 5–35 ms fusion window and the “up to about 10 dB louder” figure
  are **from memory** (standard textbook statements, Everest); the page only uses them as guidance (offset help,
  30 ms warning).
- Wallach, Newman & Rosenzweig 1949 citation details from memory.
- Musical note arithmetic: definitions (no source needed beyond the beat convention).

## Known limits and open items
- Humidity term (Cramer 1993) could be added once its coefficients are checked against the paper.
- Alignment holds on one seat only; a coverage map would need positions, not distances.

## Review history
- (builder) Graph labels and result text used `_` subscripts that only the drawing renders: changed to plain text.

## Changelog
- 0.1.0 (2026-11-30) — first release: alignment delay with precedence offset, samples, phase, temperature table,
  tempo-synced delays with tempo solve, three graphs, source/listener drawing with arrival timeline.
