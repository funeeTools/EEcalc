# FM Modulation Index — design notes

<!-- Read this before changing the calculator. Update it whenever you make a design choice.
     Version: the calculator's `version` in def.ts (SemVer: MAJOR.MINOR.PATCH). -->

**Id:** `signal/fm-modulation-index` · **Version:** 0.1.0 · **Files:** `model.ts`, `def.ts`, `diagram.ts`, `theory.ts`, `index.ts`, `tests/calc-fm-modulation-index.test.ts`

## Purpose and scope
Single-tone FM: β = Δf/f_m (solve β, Δf or f_m), Carson bandwidth, Bessel bandwidths (1 % always, a chosen
threshold, 99 % power), carrier and sideband powers for a transmitter power, the line table, carrier-null table
for deviation calibration (zeros of J₀ and J₁), above-threshold noise gains, and an optional channel check.
Presets: broadcast FM (±75 kHz, 15 kHz, 200 kHz) and NBFM 25 kHz (±5 kHz, 3 kHz).
Not covered: stereo multiplex spectra, pre-emphasis gain (note only), FM threshold extension, PM.

## Model and why
- s(t) = A Σ J_n(β) cos(ω_c + nω_m)t (Haykin §2.7, Proakis & Salehi §3.3). Carson 2(Δf + f_m).
- J_n(x): power series below x = 1, Miller downward recurrence normalised by J₀ + 2ΣJ_2k = 1 above
  (A&S 9.1.27/9.1.46). Checked against an 80-digit Python series to ~1e-15 and Σ J_n² = 1.
- Noise gains: (3/2)β² vs baseband and 3β²(β + 1) vs CNR in the Carson bandwidth (Proakis & Salehi §5.3.2,
  tone, above threshold). The other calculator's single "SNR improvement" figure is 3β²(β + 1); both are shown,
  labelled, because they answer different questions.
- Bessel spectrum not computed above β = 2000 (lines f_m apart are a continuum; Carson only, note).

## Deliberate choices — ask before changing
- Threshold counted on line amplitude relative to the unmodulated carrier (|J_n| ≥ ε). Default ε = 1 %, so the
  threshold bandwidth equals the 1 % bandwidth until the user changes it. Builder, 2026-11-29.
- "Narrow-band" label below β = 0.5 (Carson ≈ 2f_m); a label, not a model switch.
- Presets switch back to Custom in `sync` when Δf, f_m or B_ch is edited; choosing a preset returns to solving β.
- Channel status: IN CHANNEL when ≥ 99 % of the power lies within f_c ± B_ch/2.
- Diagram: tone → VCO (Δf) and a line-spectrum sketch with Carson and channel marks (drawn red when Carson
  exceeds the channel). Graphs: line spectrum in dBc with the threshold, and J₀…J₅ vs β.
- Kept harness flags: error-after-edit for typed extremes (β above 100 000 from f_m = 1 mHz); low big-jump flags
  after a preset (the preset changes Δf, f_m and B_ch by design).
- Default: broadcast FM 98.1 MHz, β = 5, 100 W.

## Sources
- Haykin §2.7, Proakis & Salehi §3.3/§5.3, Lathi & Ding §5.2: **from memory**; the Bessel expansion and Carson's
  rule are standard. Noise-gain formulas re-derived from (S/N)_o = (3/2)β²(S/N)_b.
- A&S Tables 9.1/9.5 values (J₀(1), J₁(1), J₀(5), J₁(5), zeros): **from memory**, confirmed by the independent
  80-digit Python series and bisection.
- 47 CFR §73.310 (±75 kHz = 100 %) and NBFM ±5 kHz / 25 kHz: **from memory**, standard values. The 12.5 kHz
  (±2.5 kHz) figure appears in the theory only as "about".

## Known limits and open items
- Tone only. A programme-material (Gaussian) occupied-bandwidth estimate could be added.

## Review history
- (builder) Diagram: f_c and Δf as two value lines in the VCO block overlapped by 1 px; f_c moved under it.
- (review) A 50 % threshold gave "Bandwidth at 50 % = 0 Hz" unexplained: threshold capped at 20 %, and a note explains a 0 Hz result.

## Changelog
- 0.1.0 (2026-11-29) — first release: β, Carson and Bessel bandwidths, line powers, carrier nulls, noise gains,
  channel check, broadcast and NBFM presets.
