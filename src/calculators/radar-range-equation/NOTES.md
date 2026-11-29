# Radar Range Equation — design notes

<!-- Read this before changing the calculator. Update it whenever you make a design choice.
     Version: the calculator's `version` in def.ts (SemVer: MAJOR.MINOR.PATCH). -->

**Id:** `rf/radar-range-equation` · **Version:** 0.1.0 · **Files:** `model.ts`, `def.ts`, `diagram.ts`, `theory.ts`, `index.ts`, `tests/calc-radar-range-equation.test.ts`

## Purpose and scope
Noise-limited monostatic radar equation: P_t, G (or separate G_t/G_r), f, σ (with presets), noise figure or
system temperature, noise bandwidth or pulse width (B = 1/τ), system losses; detection SNR typed or from
P_d/P_fa (Albersheim); integration none / coherent ×N / non-coherent (Albersheim gain). Solve the maximum
range (default), P_t, the smallest σ, or the SNR at a range (analysis, with P_d there in P_d/P_fa mode).
Graphs: SNR vs range with the threshold; maximum range vs σ. Default: X-band 25 kW marine radar, 30 dBi,
1 µs, F 5 dB, 6 dB losses, 13 dB, 1 m² → 10.62 km.
Not covered: Swerling fluctuation, clutter, multipath/propagation factor, atmospheric loss model, CFAR loss.

## Model and why
- SNR₁ = P_t G_t G_r λ²σ / ((4π)³R⁴ k T_s B L_s), T_s = 290·F or given (Skolnik ch. 2, Richards ch. 2).
- Coherent gain N; non-coherent gain Alb(P_d,P_fa,1) − Alb(P_d,P_fa,N) — a published fit with stated
  accuracy (0.2 dB), chosen instead of an unsourced N^0.8 rule. Albersheim also gives the P_d/P_fa
  requirement and inverts in closed form for P_d at R.
- All solves are closed-form inversions of the one forward equation.

## Deliberate choices — ask before changing
- The SNR field is "detection SNR after integration": the requirement when typed, the Albersheim value
  (shown solved, green) in P_d/P_fa mode, and the achieved SNR when it is the unknown. Its ◎ in P_d/P_fa mode
  switches back to a typed SNR (onUnsolve). Kept harness round-trip flag: after "SNR at a range" in P_d/P_fa
  mode, solving R/P_t/σ aims at the Albersheim requirement, not the achieved SNR in the box (code comment).
- P_d/P_fa fields show for P_d/P_fa mode or non-coherent integration (the gain needs them).
- σ presets only from O'Donnell's lecture table (cited as such; not claimed as Skolnik's own values); a preset while solving σ returns to solving R.
- The last typed SNR requirement is kept in `snrReq` (set in sync while det = SNR and SNR is not the unknown) and restored when the requirement goes back to a typed SNR (select or ◎ on the SNR box).
- R < cτ/2: a warning (eclipsing) for a shared antenna; with separate antennas a note instead (CW/FMCW can receive while transmitting; a pulsed radar that blanks its receiver would still be blind).
- Kept harness flags: error-after-edit for typed values that push the solved R, P_t or σ outside the field
  limits; low big-jump flags when a σ preset changes a solved power by decades (expected).

## Sources
- Albersheim's equation: form **verified** against MathWorks `albersheim` documentation (secondary) and by the
  known Robertson value (P_d 0.9, P_fa 1e-6 → 13.2 dB; fit 13.11 dB); validity ranges and 0.2 dB accuracy
  from memory (Richards).
- RCS presets: **verified** against the table "Examples of radar cross sections" in R. M. O'Donnell, Radar
  Systems Engineering lecture 7 (IEEE NH Section / MIT LL), "adapted from Skolnik" — a secondary reproduction;
  Skolnik's own table not seen. Ranges (birds, insects, car/truck) split into their end values.
- Radar equation, kT₀ = −204 dBW/Hz, beam-shape loss 1.6 dB: textbook, from memory; the dB-form test is the
  second independent source (no published numeric worked example was available to fetch).

## Known limits and open items
- Inputs pane has about 15 rows by default; a lead may want "Receiver" collapsed.
- No Swerling 1–4 detectability; could add Shnidman's equation later.

## Review history
- (review 2026-11-29) RCS presets were labelled "Skolnik's table" but come from O'Donnell's MIT LL slide: relabelled and cited; test names the source.
- (review 2026-11-29) P_d/P_fa → solve SNR at 20 km → requirement back to SNR left the achieved 2.0 dB as the requirement: the typed requirement is now restored.
- (review 2026-11-29) Eclipsing check silent with a separate Rx antenna: now a note in that case.

## Changelog
- 0.1.0 (2026-11-29) — first release: radar equation with integration, Albersheim P_d/P_fa, RCS presets, four solves.
