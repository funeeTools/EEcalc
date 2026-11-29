# FFT Bin Resolution — design notes

<!-- Read this before changing the calculator. Update it whenever you make a design choice.
     Version: the calculator's `version` in def.ts (SemVer: MAJOR.MINOR.PATCH). -->

**Id:** `signal/fft-bin-resolution` · **Version:** 0.1.0 · **Files:** `model.ts`, `def.ts`, `theory.ts`, `diagram.ts`, `index.ts`, `tests/calc-fft-bin-resolution.test.ts`

## Purpose and scope
Bin width f_s/N and record time N/f_s (or the N / f_s a target resolution needs), the window’s figures of merit, the
two-tone resolution (6 dB width), the FFT noise floor per bin for a given ADC SNR, the amplitude error of a tone and the
coherent-sampling frequency (prime number of cycles). Not covered: averaging/overlap statistics, zoom FFTs, PSD units.

## Model and why
- Δf = f_s/N, T = 1/Δf (Harris 1978 eq. 16).
- Windows as cosine sums (Harris §V / Heinzel form). **All figures are computed from the coefficients** with the
  large-N transform W(b) = c0·sinc b + Σ (c_k/2)[sinc(b − k) + sinc(b + k)], not copied from a table, so no
  transcription errors and every window gets the same definitions. ENBW is closed-form; widths by bisection;
  sidelobe by scan + golden section (cached per window, ~5 ms the first time).
- 3 dB / 6 dB widths are at exactly 3.0 / 6.0 dB down (Heinzel’s definition). Harris’s 3 dB column matches half power
  (3.01 dB) instead — differences ≤ 0.003 bins, tested with a 0.006 tolerance.
- Noise floor per bin (dBFS) = −SNR − 10·log10(N/2) + 10·log10(ENBW) (MT-001 processing gain + window ENBW).
- Two-tone resolution = 6 dB width × Δf (Harris §IV, verified on p. 58 of the paper).
- Coherent sampling: nearest prime M to f_in·N/f_s that does not divide N and is below N/2 (lower prime on a tie).

## Deliberate choices — ask before changing
- Windows offered: rectangular, Hann, Hamming, Blackman (0.42/0.5/0.08), minimum 4-term Blackman-Harris (−92 dB),
  flat-top HFT95 (Heinzel; closest to HP/Agilent analyser flat-tops). Kaiser and other flat-tops left out to keep the
  list short (builder, 2026-11-29).
- Target typed as bin width or record time (`targetAs`, as on the ADC SNR page); the other is shown solved.
- Solved N rounds up, and to a power of two when the toggle is on (default on): the achieved Δf is finer than the
  target, so solving f_s from that state gives a different f_s — not a round-trip error.
- Highest-sidelobe fall-off (dB/octave) is a small table from Harris Table I / Heinzel SLDR (verified), not computed.
- Diagram: time record (samples, window envelope, T) → FFT → bins Δf apart with the tone between bins (log scale).
- Defaults: 12-bit ADC (74 dB) at 1 MSPS, 4096 points, Blackman-Harris, 10 kHz tone.

## Sources
- Harris, Proc. IEEE 66(1), 1978: Table I (p. 55), ENBW eq. 11 (p. 54), Δf eq. 16 and the 6 dB resolution rule
  (pp. 56, 58) — **verified** from the scanned paper.
- Heinzel, Rüdiger & Schilling 2002, Table 2 and eqs. 79–83, 166–169 (BH92, HFT95 coefficients and figures) — **verified**.
- Four Harris Table I cells differ from this page (a direct N = 1024 DFT in Python and Heinzel agree with the page;
  cause unproven): Blackman 3 dB width Harris 1.68 vs 1.64, 6 dB 2.35 vs 2.30; Blackman-Harris 6 dB 2.72 vs 2.66;
  Hamming scallop 1.78 dB vs 1.75. Tests skip these cells and check them against Heinzel / Python instead.
- MT-001 processing gain — from memory. IEEE Std 1241 coherent-sampling rule — from memory.

## Known limits and open items
- Figures are the large-N limits; for N < ~64 the DFT-even window differs slightly.
- The bins graph assumes a full-scale tone with the window’s coherent gain corrected.
- Ideas: Kaiser window with β input; averaging count → noise-floor variance; zero-padding illustration.

## Review history
- (builder self-check) Harris 3 dB widths mismatch at 3.0 dB traced to the half-power definition; documented.
- (review 2026-11-29) Harris cells were called “misprints”; reworded to “differs from Harris” (cause unproven).
- (review 2026-11-29) f_s = 1 µHz with N = 2³⁰ gave OUT OF RANGE bin width (9.3e-16 Hz); f_s min raised to 1 mHz, Δf min 1e-13 Hz, T max 1e13 s.

## Changelog
- 0.1.0 (2026-11-29) — first release: bin width / record time / N / f_s, six windows’ figures, noise floor, coherent tone.
