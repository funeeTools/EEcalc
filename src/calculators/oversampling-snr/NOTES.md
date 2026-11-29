# Oversampling SNR — design notes

<!-- Read this before changing the calculator. Update it whenever you make a design choice.
     Version: the calculator's `version` in def.ts (SemVer: MAJOR.MINOR.PATCH). -->

**Id:** `signal/oversampling-snr` · **Version:** 0.1.0 · **Files:** `model.ts`, `def.ts`, `theory.ts`, `index.ts`, `diagram.ts`, `tests/calc-oversampling-snr.test.ts`

## Purpose and scope
In-band SQNR of an oversampled quantizer and of an L-th order ΔΣ modulator (linear model, NTF (1 − z⁻¹)^L), with the oversampling ratio, the modulator clock and the signal band linked by f_s = 2·OSR·f_B; solve the OSR, the order or the quantizer bits for a target SQNR/ENOB. Decimation: output rate, bits gained, output word, sinc^(L+1) register width, and a table of the alias bands k·f_out ± f_B with their shaped noise. Not here: the quantizer itself and dither (signal/quantization-noise), thermal/jitter noise and plain processing gain on a real ADC (signal/adc-snr).

## Model and why
- SQNR = 6.02N + 1.76 + A_in − 10 log(π^{2L}/(2L + 1)) + (2L + 1)·10 log OSR (Schreier & Temes §2.2–2.3), L = 0 is plain oversampling (MT-001).
- The exact in-band integral of (2 sin πf/fs)^{2L} (Simpson, 400 intervals) is shown and a warning fires when it differs from the formula by > 0.5 dB (low OSR).
- CIC register width N + K·log2(OSR), K = L + 1, differential delay 1 (Hogenauer 1981).
- OSR and N solve in closed form (N rounded up), L by search over 0…8 (SQNR is not monotonic in L at low OSR).
- Accuracy: independent Python (ref_os.py: signal power from the DAC peak (2^N − 1)q/2 over q²/12, bisection/search, midpoint exact integral; 250 cases, ≥ 57 per option) agrees to 2.8e-15; exact integral to 1e-6 dB.

## Deliberate choices — ask before changing
- **0 dBFS = the feedback DAC reference** when L ≥ 1: the textbook 6.02N + 1.76 assumes a sine of peak 2^(N−1)q, beyond the DAC’s outer levels ±(2^N − 1)q/2, so the page adds 20·log((2^N − 1)/2^N) (−6.02 dB for 1 bit). 1-bit MOD1 = 30·log OSR − 3.4 dB, MOD2 = 50·log OSR − 11.1 dB (Schreier & Temes binary forms, from memory; matched by the formula). The textbook-form value is a labelled comparison row. L = 0 keeps the ADC convention (no loop). (reviewer 2026-11-29)
- **Band or clock given** (`rateAs`): f_B and f_s are both shown; the one that follows from the OSR is green, ◎ on it makes it the given one (API control `rateAs`). Replaces separate "bandwidth for a clock" solve options. (builder, 2026-11-29)
- **Target as SQNR or ENOB** (`targetAs`), adc-snr pattern.
- OSR is a real number when solved (note gives the next power of two and its SQNR); L and N are whole and rounded up, so round trips through them give a higher SQNR than the target (legitimate).
- A derived clock above 10 THz (huge band × OSR) or a band below 1 mHz is refused with its own message instead of the core’s range error.
- Input level ≤ 0 dBFS; default 0 dBFS (peak SQNR). A note says single-bit loops overload a few dB below full scale; a warning says the pure NTF with a 1-bit quantizer and L ≥ 3 is unstable and the formula is then an upper bound.
- Default: 1-bit, 2nd order, OSR 128, 20 kHz → 5.12 MHz, 94.2 dB at the DAC reference (100.2 dB textbook form).
- Graphs: SQNR vs OSR for L = 0…5 (+ the current L) with the operating point and target; |NTF| in dB vs frequency with f_B marked.
- Diagram: ΔΣ loop (Σ, H(z) with L, N-bit quantizer with e entering, feedback DAC) and the ↓OSR sinc decimator; L = 0 drops the loop.

## Sources
- Schreier & Temes, *Understanding Delta-Sigma Data Converters* (2005), ch. 2 — the SQNR formula: from memory (as quoted in the brief); re-derived from the NTF integral with the small-angle step and checked against the exact integral.
- Kester, ADI MT-001 / MT-022 — processing gain and ΔΣ basics: from memory.
- Hogenauer 1981 — CIC register growth: from memory.
- Lee’s ‖NTF‖∞ ≈ 1.5 stability rule of thumb mentioned in a warning and the theory: from memory, stated qualitatively only.

## Known limits and open items
- Linear model only: no MSA, idle tones or NTF optimisation (zeros spread over the band).
- The alias-band table gives the shaped noise per band; it does not design the decimation filter.

## Review history
- Review 2026-11-29: full-scale convention — default MOD2 showed 100.25 dB (textbook full scale above the DAC levels); now 94.23 dB re the DAC reference, textbook value listed. Bits solve now bisects the continuous form (the DAC term is not linear in N).
- Review 2026-11-29: section note “Give the target as SQNR or ENOB.” removed (§4).
- Fuzz (builder): a huge band × OSR gave a clock above the field range (core range error); now a specific error (> 10 THz).
- Drawing: the f_s label overlapped the NTF note; superscripts for sinc³ and (1 − z⁻¹)²; NTF graph legend moved below, the empty 0 dB reference line removed.

## Changelog
- 0.1.0 (2026-11-29) — first release: SQNR/ENOB of oversampling and L-th order noise shaping; solve OSR, order or bits; clock/band link; decimation figures and alias bands.
