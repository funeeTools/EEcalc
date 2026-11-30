# Encoder Resolution — design notes

<!-- Read this before changing the calculator. Update it whenever you make a design choice.
     Version: the calculator's `version` in def.ts (SemVer: MAJOR.MINOR.PATCH). -->

**Id:** `motor/encoder-resolution` · **Version:** 0.1.1 · **Files:** `model.ts`, `def.ts`, `diagram.ts`, `theory.ts`, `index.ts`, `tests/calc-encoder-resolution.test.ts`

## Purpose and scope
Incremental encoders: lines × ×1/×2/×4 decoding → counts/rev, angular resolution, output resolution through a gear,
linear resolution through a screw or wheel, f_A and count rate at speed against the encoder and counter limits,
max speed. Absolute single-turn: 2^b positions. Speed measurement resolution, M method vs T method, crossover.
Not covered: multi-turn absolute counting, sin/cos encoders and interpolation, index-pulse homing.

## Model and why
- C = k·N (incremental) or 2^b; Δθ = 360°/C; Δx = lead/(C·i) or πD/(C·i).
- f_A = N·n/60 (Broadcom HEDS-55xx data sheet), f_c = k·f_A; n_max = min(60 f_enc/N, 60 f_cnt/(kN)).
- M method Δn = 60/(C·T_s); T method times one whole A period (not ×4 edges, which carry the state-width error),
  Δn_T ≈ n²·N/(60·f_clk) (first order, m ≫ 1). Crossover ω_x = 2π·√(f_clk/(C·N·T_s)).

## Deliberate choices — ask before changing
- Solve options: resolution from lines/bits (analysis) and lines for a target resolution (incremental only). The
  solved line count is left non-integer (exact round trip) with a note giving the whole number to use.
- Absolute mode has no target solve; type switch and sync return solveFor to 'res'.
- Gear ratio is encoder turns per output turn (encoder on the motor). Speed input is the encoder shaft speed.
- Status badge WITHIN LIMIT / OVER LIMIT only when a limit is set (both limits optional).
- Default: HEDS-5540 option A (500 lines, Broadcom "500 CPR"), 100 kHz, ×4, 3000 rpm, T_s 1 ms, 10 MHz timer.
- The "lines for 0.01°" example clears the 100 kHz limit (a 9000-line encoder is not a HEDS).
- Speed-resolution graph is in % of the speed (M falls as 1/n, T rises as n), so the crossover is visible.
- Absolute drawing shows at most 5 Gray-code tracks and 24 word cells, and says so.

## Sources
- Broadcom HEDM-55xx/560x, HEDS-55xx/56xx data sheet: count frequency 100 kHz, f = rpm × N/60, 30 000 rpm
  max, A = 500 CPR option, state-width error up to 45°e — **verified** (PDF text).
- Ohmae et al. 1982 (M/T method) and Briz et al. 1994 — **from memory, not opened**; the equations are
  first-principles (one count / one clock tick).
- SI Brochure (arc units) — from memory, exact definitions.

## Known limits and open items
- No published worked example of the M/T resolutions was fetched; checked against an independent Python script.
- Cable and pull-up limits on open-collector outputs are mentioned, not computed.

## Review history
- (builder) Absolute drawing: inner tracks ran into the hub and the label was clipped → tracks fitted 24–70 px,
  label split.

- (review 2026-11-30) Gray-code tracks used 2^(j+1) sectors for j ≥ 1 (code changed every 22.5° on 3 bits) →
  2^j sectors via `grayTrack`; test checks 2^b distinct codes, one bit change per sector.

## Changelog
- 0.1.0 (2026-11-30) — first release: counts, resolution, frequency limits, M/T speed resolution, absolute bits.
- 0.1.1 (2026-11-30) — absolute-disc drawing: correct reflected Gray-code tracks.
