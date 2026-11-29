# Quantization Noise — design notes

<!-- Read this before changing the calculator. Update it whenever you make a design choice.
     Version: the calculator's `version` in def.ts (SemVer: MAJOR.MINOR.PATCH). -->

**Id:** `signal/quantization-noise` · **Version:** 0.1.0 · **Files:** `model.ts`, `def.ts`, `theory.ts`, `index.ts`, `diagram.ts`, `tests/calc-quantization-noise.test.ts`

## Purpose and scope
The quantizer on its own: LSB, q²/12 and q/√12, SQNR for a sine and for other crest factors (triangle, square, Gaussian, custom), the clipping distortion when the peaks pass full scale (Gaussian loading trade-off), the noise density over DC…fs/2, and non-subtractive dither (RPDF, TPDF, Gaussian): its SNR cost and how it linearises the quantizer. Solves the bits or the input level for a target SNR. Not here: thermal noise, jitter and THD of a real ADC (signal/adc-snr), oversampling and noise shaping (signal/oversampling-snr).

## Model and why
- q = V_FS/2^N (MT-001 convention, not V_FS/(2^N − 1)); mid-tread rounding; granular noise q²/12, white to fs/2.
- Level L = signal rms re a full-scale sine (dBFS). Granular SQNR = 6.02N + 1.76 + L for every signal type; the crest factor sets L_clip = 20 log(√2/CF) and SQNR at peak full scale = 6.02N + 4.77 − 20 log CF (Jayant & Noll ch. 4).
- Clipping error power E[(|x| − V)², |x| > V] in closed form: sine (θ₀ = asin(V/A)), triangle, square, Gaussian 2σ²[(1 + k²)Q(k) − kφ(k)]; added to the noise (SINAD-like). Custom crest factor: clipping point only, no distortion model (warning).
- Dither variance adds (RPDF q²/12, TPDF q²/6, Gaussian σ²). Conditional error moments E[ε|x], E[ε²|x] computed exactly from the output-level probabilities with the dither CDF; ripple (1/π)·exp(−2π²σ²/q²) for Gaussian (first Fourier term).
- Bits solve closed form (everything but clipping scales with q²), rounded up; level solve `invert` over −300…+30 dBFS, lowest root (the other, clipping-side root is noted).
- erfc imported from clock-jitter/model (read-only).
- Accuracy: independent Python (ref_qn.py: clipping by direct numerical averaging of the waveform/density, n by search, level by scan + bisection; 180 cases, ≥ 57 per option) agrees to 4.3e-9 (Python quadrature). Gaussian-dither ripple checked against exact level sums (2.2892e-3 at σ = 0.5 LSB).

## Deliberate choices — ask before changing
- **dBFS = rms re a full-scale sine** (AES-style), so the SQNR formula is the same for every signal and only the clipping point moves. (builder, 2026-11-29)
- **Clipping is added as error power**, allowing levels up to +30 dBFS so the SNR-vs-level peak (loading trade-off) is visible; the page warns when clipping dominates.
- Target is the total SNR (with dither and clipping); SQNR without dither is a secondary row.
- Graphs: SNR vs level (operating point, clip line, target); one period of the quantized signal with its error in LSB (right axis, seeded dither); conditional mean and rms error vs input over ±2 LSB (the linearisation picture). The time waveform at high N shows no visible steps; the error trace carries the information.
- Default: 12-bit, 3.3 V, full-scale sine, 100 kS/s → 74.0 dB (MT-001), no dither.
- Diagram: the real quantizer (x + dither ν → staircase block N, q) above the equivalent model y = x + ν + e. A pure-math page; the block diagram is what an engineer sketches.

## Sources
- Bennett 1948 (BSTJ 27); Kester MT-001 — q²/12, 6.02N + 1.76: from memory, reproduced in tests.
- Jayant & Noll 1984 ch. 4 — loading factor and overload noise: from memory; the closed forms were re-derived here and checked by direct numerical averaging in Python.
- Schuchman 1964; Lipshitz, Wannamaker & Vanderkooy 1992 (JAES 40(5)); Gray & Stockham 1993 (IEEE Trans. IT 39(3)) — RPDF/TPDF properties, the characteristic-function condition: from memory; RPDF noise modulation x(q − x), TPDF constant q²/4 and the Gaussian ripple were verified numerically in Python.

## Known limits and open items
- Dither pushing peaks into clipping is not modelled (note).
- Subtractive dither not modelled.
- No DNL/INL; ideal uniform quantizer.

## Review history
- Review 2026-11-29: theory said the Gaussian-dither ripple at σ = 0.5 LSB is 0.7 % of an LSB; it is (1/π)·exp(−2π²σ²) = 0.229 %.
- Review 2026-11-29: the equivalent noise model in the drawing omitted the clipping error; a third input c (dBc, red when it matters, grey “none” otherwise) and y = x + ν + e + c; SNR/ENOB moved to the top right.
- Harness (builder, 2026-11-29): custom crest factor above its clipping point → ◎ level said the analysed SNR was unreachable (the level solve was capped at the clipping point while the analysis was not); both now use −300…+30 dBFS.
- Harness: heavy clipping (sine at +30 dBFS, TPDF) → ◎ bits asked for 17 bits where 16 gave the target (room = a small difference of large powers); the rounding is now settled on the forward model.
- Harness: a vanishing Gaussian-dither ripple showed as 1.53e-297 LSB (now “below 10⁻⁹ LSB”); a level target below the SNR at −300 dBFS was reported as “above the best” (now its own message).
- Kept flags: N rounding makes level/bits round trips differ (legitimate); dither penalty "jumps" when a signal-type switch moves the level across the clipping point.
- Builder: the first conditional-moment routine used a midpoint quadrature over the dither pdf; its error (1e-3 LSB) swamped the Gaussian ripple. Replaced by exact level probabilities.

## Changelog
- 0.1.0 (2026-11-29) — first release: LSB, q²/12, SQNR with crest factor and clipping, noise density, dither; solve bits or input level.
