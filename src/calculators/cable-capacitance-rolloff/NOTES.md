# Cable Capacitance Roll-off — design notes

<!-- Read this before changing the calculator. Update it whenever you make a design choice.
     Version: the calculator's `version` in def.ts (SemVer: MAJOR.MINOR.PATCH). -->

**Id:** `audio/cable-capacitance-rolloff` · **Version:** 0.1.1 · **Files:** `model.ts`, `def.ts`, `diagram.ts`, `theory.ts`, `index.ts`, `tests/calc-cable-capacitance-rolloff.test.ts`

## Purpose and scope
Treble loss of an audio cable: a resistive line source or a passive magnetic pickup (R + L, self-capacitance)
driving cable capacitance c·ℓ plus input capacitance into a load resistance. Gives f₋₃dB, the pickup resonance, the
response at 20 kHz, and solves the longest cable or highest pF/m for a target bandwidth. Not covered: transmission
lines (RF, video, digital audio — the coax and transmission-line pages), cable resistance/inductance, noise.

## Model and why
- Lumped shunt C: valid while ℓ ≪ λ; warned above λ/10 at max(f₋₃dB, 20 kHz) with velocity factor 0.667 (solid PE).
- H = 1/(A + jωB − ω²D), A = 1 + R_s/R_L, B = L/R_L + R_sC, D = LC: exact divider, first order when L = 0.
- f₋₃dB exact from the quadratic in ω² (stable root form); peak from d|den|²/dω² = 0.
- Solve: Brent on ln C of the same forward f₋₃dB. **f₋₃dB(C) is not monotonic for a heavily loaded pickup** (a
  little C raises it through the resonance). The solver first finds the C of maximum bandwidth (grid + golden section)
  and returns the largest C meeting the target (the "longest cable"). Found by the Python cross-check.

## Deliberate choices — ask before changing
- Default: guitar pickup 2.5 H / 6 kΩ / 100 pF, 6 m GS-6, 200 kΩ load (1 MΩ amp ‖ two 500 kΩ pots): f_peak ≈ 3.0 kHz
  +9 dB, f₋₃dB 4.76 kHz. The pickup numbers are illustrative typical values, not a data sheet (builder, 2026-11-30).
- Balanced preset for Belden 8451 uses the data sheet's 34 pF/ft conductor-to-conductor value, assuming it is
  measured with the shield in place (so it already includes the shield path). The earlier C_cc + C_cs/2 = 50.5 pF/ft
  double-counted it (reviewer, 2026-11-30). Balanced presets are drawn as a pair with a grounded shield.
- Changing the source type sets solveFor back to the analysis (f₋₃dB) — the target does not carry over.
- A line source with R_s = 0 is a real answer (§5b.4): f₋₃dB = ∞ ("no roll-off"), any length, with a note; the solved
  value is null so nothing is written back (reviewer, 2026-11-30).
- Targets beyond what 1 mm of cable (or 0.001 pF/m) allows are a NO SOLUTION naming that limit; "no cable reaches"
  gives the best capacitance as a length (or pF/m).
- Editing c switches the cable preset to Custom (sync).
- "f₋₃dB with no cable" shows ∞ for a line source with no input capacitance (value null).

## Sources
- Canare GS-6: 160 pF/m conductor-to-shield — **verified** (canare.co.jp product table, 2026-11-30).
- Mogami W2524 130 pF/m, W2319 155 pF/m at 1 kHz — **verified** (mogamicable.com guitar bulk page).
- Belden 8451: 34 pF/ft c-c, 67 pF/ft c-to-other-c-and-shield — **verified** (Belden technical data PDF, Farnell mirror).
- Circuit equations: standard divider analysis (Alexander & Sadiku ch. 14) — from memory, re-derived.
- Pickup as series R-L with shunt C (lumped pickup model, e.g. Zollner, *Physik der Elektrogitarre*): from memory.
- Self, Ballou: cited as background, not re-read.

## Self-check (2026-11-30)
- Python reference (complex H scanned + bisection, ternary-search peak): 180 states (60 per solve option); f₋₃dB,
  length, pF/m agree ≤ 1e-14, response at 20 kHz ≤ 3e-7, peak frequency ≤ 2e-8 (Python search tolerance).
- No published worked example found for a pickup; line case checked against the RC formula and Python.

## Known limits and open items
- No cable series R/L, no dielectric loss, no pot taper/tone-control model; pickup eddy-current losses ignored
  (they damp the real peak somewhat).

## Review history
- Review 2026-11-30: balanced 8451 double-counted the shield (line-snake 97 kHz → 144 kHz); R_s = 0 was an error
  though an answer exists; target 1e20 Hz returned a 6 pm cable at the 1e-21 F grid floor; snake drawn single-ended.
- Python cross-check (builder): solve assumed f₋₃dB falls with C; false for heavily loaded pickups (two lengths
  per bandwidth). Fixed with the maximum-then-falling-side solve; test 'a heavily loaded pickup…'.
- Harness: kept medium round-trip flags at L = 100 H (state on the rising side; the solver returns the longer cable,
  explained in a def.ts comment). Solved lengths read 787 400 mil → mil and inch dropped from the length units.
- Drawing: labels clipped at the edges (source, R_L) and pickup frame through C_p's label → re-laid out.

## Changelog
- 0.1.1 (2026-11-30) — review fixes: balanced 8451 34 pF/ft; R_s = 0 answered; unreachable targets explicit; balanced drawing.
- 0.1.0 (2026-11-30) — first release: lumped cable roll-off for line and pickup sources, solve length / pF/m.
