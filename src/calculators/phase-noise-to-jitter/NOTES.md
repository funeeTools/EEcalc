# Phase Noise to Jitter — design notes

<!-- Read this before changing the calculator. Update it whenever you make a design choice.
     Version: the calculator's `version` in def.ts (SemVer: MAJOR.MINOR.PATCH). -->

**Id:** `rf/phase-noise-to-jitter` · **Version:** 0.1.0 · **Files:** `model.ts`, `def.ts`, `theory.ts`, `diagram.ts`, `index.ts`, `tests/calc-phase-noise-to-jitter.test.ts`

## Purpose and scope
Integrate an SSB phase-noise profile ℒ(f) (offset/level points, or one flat level) over an offset band → integrated phase noise (SSB area and both sidebands), rms phase (rad, °), rms jitter, the jitter-limited ADC SNR at an input frequency (with the ADC aperture jitter in RSS), and the reverse: the flat level for a target jitter. Peak-to-peak jitter at a BER, period jitter and budgets live on `protocol/clock-jitter` (linked); converter SNR on `signal/adc-snr` (linked). `vibration-phase-noise` imports `powerLawIntegral` and `levelAt` from this model.

## Model and why
- σ_φ² = 2∫10^(ℒ/10) df, σ_t = σ_φ/(2πf₀) (MT-008; TI SNAA334 eqs 6–10). ℒ joined by straight lines on log-log axes, each segment a power law integrated exactly; evaluated with expm1 so the −10 dB/dec case has no cancellation. Band edges cut segments at the interpolated level.
- Beyond the first and last points the level is held flat (warning when the band extends past them). Alternatives: extrapolating the end slopes (rejected: a steep close-in slope extrapolated down blows up), refusing (rejected: most datasheets stop short of 20 MHz).
- SNR = −20 log₁₀(2π f_in √(σ_t² + t_ap²)) (MT-008; SNAA334 eq. 11).

## Deliberate choices — ask before changing
- The ADC SNR uses the **input** frequency, not the carrier (another calculator uses f₀ there, which is wrong).
- No period/cycle-to-cycle jitter: for a coloured profile √2·σ is wrong; it is on the clock-jitter page for white jitter only.
- Spurs not included (note gives the 2·10^(S/10) rad² rule).
- Flat-level solve only with profile = flat; switching to points with that unknown returns to the jitter analysis (select `apply` + `sync`).
- Warnings: band beyond the points, σ_φ > 0.2 rad (small-angle), f_b > f₀/2, SNR ≤ 0 dB.
- The diagram is the shaded ℒ(f) sketch itself (the iconic picture: area under the curve in the band); the graph repeats it with exact axes and adds the cumulative jitter vs upper limit.
- Default: a 100 MHz low-noise XO profile (illustrative numbers, not a specific part; −168 dBc/Hz floor to 100 MHz offset) over 12 kHz – 20 MHz → 40.5 fs.

## Sources
- TI SNAA334 (2020), **read** (PDF fetched 2026-11-29): its equations are images, but example 1 (86 fs clock jitter at 5 GHz ↔ −51 dBc, total ≈ 100 fs with 50 fs aperture at 4 GHz) is reproduced in the test (−51.4 dBc both sidebands, 99.5 fs total). TI's "−51 dBc" is the double-sideband integral 10 log σ_φ², which is why the page shows both conventions.
- ADI MT-008 (Kester 2008): could not be fetched (analog.com refused/timed out); the equations and the 1 ps @ 100 MHz → 64.04 dB value are from memory and agree with SNAA334.
- IEEE Std 1139-2008 (definition of ℒ) and AN-756: from memory.
- Python reference: numerical (Gauss–Legendre in ln f) integration of the interpolated profile, 120 random states, worst relative error 2.4e-15 (jitter).

## Known limits and open items
- No spur list, no PLL/ADC transfer shaping, no aliasing of noise beyond f_s/2.
- Flat hold beyond the end points can under- or overstate the noise outside the data; the warnings say which end.
- Idea: a per-segment slope readout in the sketch (left out to keep the drawing clean at phone width).

## Review history
- Harness (builder, 2026-11-29): the list's duplicate (⧉) button made two identical points → red error; exact copies are now dropped, a same offset with two different levels stays an error. 1e-9 slack at the jitter (1 as, 1 s) and flat-level (0, −250 dBc/Hz) limits for round trips. Remaining mediums are typed impossible bands (f_b ≤ f_a) and out-of-range targets.
- Review 2026-11-29: examples are now full states (spread `defaults()`), computed directly in the test; drawing labels use a real minus sign.

## Changelog
- 0.1.0 (2026-11-29) — first release: piecewise log-log phase-noise integration, rms phase/jitter, ADC SNR with aperture jitter, flat level for a jitter target.
