# AM Modulation Index — design notes

<!-- Read this before changing the calculator. Update it whenever you make a design choice.
     Version: the calculator's `version` in def.ts (SemVer: MAJOR.MINOR.PATCH). -->

**Id:** `signal/am-modulation-index` · **Version:** 0.1.0 · **Files:** `model.ts`, `def.ts`, `diagram.ts`, `theory.ts`, `index.ts`, `tests/calc-am-modulation-index.test.ts`

## Purpose and scope
Single-tone conventional AM (DSB with full carrier). The index m is given three ways ("Given as"): the
oscilloscope envelope V_max/V_min (default), the carrier and message amplitudes, or the carrier and total
powers. Outputs: carrier/sideband/total power into R, efficiency, PEP, antenna-current ratio, bandwidth 2f_m,
sideband frequencies, an optional channel check (power inside f_c ± B_ch/2), a table comparing AM, DSB-SC and
SSB with the same sidebands, the spectral-line table and, above 100 %, distortion and splatter.
Not covered: speech/music statistics, transmitter non-linearity other than cut-off, AM stereo, VSB.

## Model and why
- s(t) = A_c(1 + m cos ω_m t) cos ω_c t; P_t = P_c(1 + m²/2), η = m²/(2 + m²), PEP = P_c(1 + m)² (Lathi & Ding
  §4.3, Proakis & Salehi §3.2, Haykin §2.2). All solves are closed-form inverses.
- Overmodulation: a real transmitter cannot make a negative amplitude, so the envelope is max(0, 1 + m cos θ);
  its Fourier series is closed form (clipped cosine, θ₀ = arccos(−1/m)). Spectrum, splatter, channel power and
  "Total power, cut-off" use it. The ideal-multiplier case (|1 + m cos θ| at the envelope detector) is the same
  integral with offset −1, shifted by π. THD over the first 40 harmonics.
- The formula powers (P_c(1 + m²/2)) are still shown above 100 %, as the textbook value; the clipped total is a
  separate result.

## Deliberate choices — ask before changing
- Amplitudes are peak values (section note). The envelope method says peak-to-peak works for m too.
- m is stored in percent (field suffix %), max 1000 %. Builder, 2026-11-29.
- Solve options per form: m (analysis), V_min / V_max, A_m / A_c, P_t / P_c. Changing "Given as" returns to m
  (§5a). A solveFor of another form falls back to m inside compute.
- V_min solve above 100 % and V_max solve at ≥ 100 % are NO SOLUTION (the trough is clipped at 0 V).
- Status badge: OVERMODULATED, else IN/OUT OF CHANNEL (≥ 99 % of the power inside) when a channel is given.
- Waveform graph: a carrier above 48 × f_m is drawn at 24 × f_m (subtitle says so) so the cycles show.
- Spectrum graph in dBc as stems from a floor (one polyline; the floor segments are the baseline).
- Diagram: carrier and tone blocks → modulator → R, plus an envelope sketch with V_max/V_min (clipped when
  overmodulated, drawn red).
- Kept harness flags: error-after-edit for typed extremes (V_min above V_max, P_t below P_c, an index above
  1000 % from A_c ÷ 10); low unreadable flags only for units the user picked.
- Default: MW broadcast 1 MHz, 5 kHz tone, scope reading 180 V / 20 V (m = 80 %), 50 Ω, 10 kHz channel.

## Sources
- Lathi & Ding 4th ed. §4.3; Proakis & Salehi, Communication Systems Engineering 2nd ed. §3.2; Haykin 4th ed. §2.2:
  standard results, **from memory** (equations re-derived; all relations are elementary).
- Kennedy & Davis, Electronic Communication Systems 4th ed., ch. 3 examples (400 W at 75 % → 512.5 W; 8 A → 8.93 A
  gives 70 %): **from memory**, reproduced in tests; the numbers follow from the formulas.
- Channel rasters in help/theory (9/10 kHz MW, 25/8.33 kHz airband): from memory, widely published.

## Known limits and open items
- Single tone only. No modulation-limiter or asymmetric-modulation model (theory note only).
- The clipped spectrum is that of an ideal cut-off; real plate/collector modulators also distort below 100 %.

## Review history
- (builder) THD of the folded envelope was first a 4096-point numerical sum (1e-3 error vs Python): replaced by
  the closed form.
- (builder) Diagram: "A" for the carrier amplitude in the envelope form read oddly; always "A_c".
- (review) Overmodulated: headline P_t, η and B (and the diagram P_t) now say "ideal multiplier" next to the cut-off values.
- (review) m = 100.0001 % printed as "Overmodulated (100 %)": the index shows as many digits as needed.

## Changelog
- 0.1.0 (2026-11-29) — first release: AM index from envelope, amplitudes or powers; powers, efficiency,
  bandwidth, channel check, DSB-SC/SSB comparison, overmodulation distortion and splatter.
