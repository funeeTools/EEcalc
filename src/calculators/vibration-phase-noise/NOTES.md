# Vibration Phase Noise — design notes

<!-- Read this before changing the calculator. Update it whenever you make a design choice.
     Version: the calculator's `version` in def.ts (SemVer: MAJOR.MINOR.PATCH). -->

**Id:** `rf/vibration-phase-noise` · **Version:** 0.1.0 · **Files:** `model.ts`, `def.ts`, `theory.ts`, `diagram.ts`, `index.ts`, `tests/calc-vibration-phase-noise.test.ts`

## Purpose and scope
Oscillator acceleration sensitivity Γ → sinusoidal-vibration sidebands (small-index level, exact Bessel sidebands, peak deviation, index) or random-vibration phase noise ℒ(f) from a flat or piecewise PSD (level at a read-out offset, g rms, rms frequency deviation), the integrated rms phase/jitter from the vibration, frequency multiplication (+20 log N), and comparison with the oscillator's static phase noise (total and degradation). Solve for the level, Γ, the sine amplitude or the flat PSD. Uses `powerLawIntegral` / `levelAt` from `phase-noise-to-jitter/model.ts`.

## Model and why
- Δf/f = Γ·a (Filler 1988). Sine: β = ΓA f₀/f_v, ℒ(f_v) = 20 log(ΓA f₀/(2f_v)); exact J_n(β) by power series (β ≤ 10 only; above that the table is omitted and a warning says so).
- Random: S_φ = (Γf₀)²G/f², ℒ = S_φ/2 → 20 log(Γ f₀ √(2G)/(2f)). The builder derived it from the frequency-PSD definition and it reproduces the CTS table exactly; this is the "exact form and factors" check the brief asked for.
- PSD profile: log-log straight lines between points (constant dB/oct), zero outside; σ_φ² = (ΓNf₀)²∫G/f² df and g_rms² = ∫G df integrated exactly per segment.
- Multiplication by N: f₀ → N f₀ (levels +20 log N, jitter unchanged); the static profile is scaled the same way.

## Deliberate choices — ask before changing
- Two result fields, `spur` (dBc, sine) and `pn` (dBc/Hz, random), so each shows its own unit; the analysis option is a function of the vibration type. Switching the type moves the unknown (amp ↔ psd, spur ↔ pn) and, for random, moves the read-out offset into the band (geometric centre) so the switch is never a red error.
- Amplitude can be entered as peak or rms (× √2); the formulas use peak. (Another calculator converts rms with √2 too.)
- Γ is a magnitude along the vibration (worst-case direction); no 3-axis vector entry (note explains).
- Read-out offset outside the vibration band is an input error (no vibration energy there) rather than −∞.
- Sideband table and the level primary card use the small-index formula (matching the published form, needed for exact solve round trips); exact Bessel levels are in the Sidebands group, with a warning above β = 0.2.
- Warnings: β > 0.2, integrated σ_φ > 0.5 rad (random), degradation > 20 dB.
- Default static profile and the PSD point profile are illustrative inputs (not a datasheet, not a test standard); no standard profile is quoted because none was fetched.
- Default: 100 MHz OCXO, 1 ppb/g, flat 0.04 g²/Hz 20 Hz – 2 kHz (8.9 g rms), read at 100 Hz → −77.0 dBc/Hz, 7.1 ps rms; the default shows the >20 dB degradation warning on purpose (it is the point of the page).

## Sources
- CTS Corporation, "Vibration Induced Phase Noise in Quartz Oscillators" (technical paper), **read** (PDF fetched 2026-11-29): sinusoidal eq. and 200 MHz/1 ppb/g/1 g/100 Hz → −60 dBc; random table 10 MHz/1 ppb/g/0.1 g²/Hz → −53 … −133 dBc/Hz; mount resonance 100 MHz, 2 ppb/g, Q 10 at 500 Hz → −54 dBc vs −74 dBc. All three in the tests.
- Filler, IEEE T-UFFC 35(3) 1988: from memory (not fetched); the CTS paper agrees with it.
- Python reference: Bessel by its integral form, PSD integrals by Gauss–Legendre in ln f; 306 states, worst 1.4e-14 dB (levels), 3e-15 relative (Γ, A, G).

## Known limits and open items
- No mechanical-resonance (Q) model, no isolator transfer function, no PLL bandwidth shaping of the multiplied noise.
- Small-angle ℒ ≈ S_φ/2 overstates the close-in noise when the integrated phase is large (warned).

## Review history
- Harness (builder, 2026-11-29): switching the PSD to points moved the band away from the read-out offset (10 Hz vs 15 Hz) → red error; both the vibration-type and PSD-form selects now move f_m into the band. A solved Γ in a non-SI unit (ppm/ppb/ppt) could read 7.6e-5 → `sync` picks the unit that reads 0.1–9999. Exact duplicate list points are dropped. Fuzz found −∞ at the log-spaced band end (rounding) → 1e-12 slack in `psdAt`. Remaining mediums are typed offsets outside the band and out-of-range solved Γ: legitimate.
- Review 2026-11-29: the sine-vibration level label sat over the carrier (radar-x10) → the level is now printed on both sideband sticks; the random-vibration level moved to the bottom row, clear of the carrier.
- Review 2026-11-29: examples `cts-sine`, `cts-random`, `radar-x10`, `profile` were partial states → full states (spread `defaults()`), computed directly in the test; drawing labels use a real minus sign.

## Changelog
- 0.1.0 (2026-11-29) — first release: sine sidebands and random-vibration phase noise from Γ, multiplication, static comparison, solve for Γ/amplitude/PSD.
