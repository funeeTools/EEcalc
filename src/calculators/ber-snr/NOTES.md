# BER vs SNR — design notes

<!-- Read this before changing the calculator. Update it whenever you make a design choice.
     Version: the calculator's `version` in def.ts (SemVer: MAJOR.MINOR.PATCH). -->

**Id:** `signal/ber-snr` · **Version:** 0.1.0 · **Files:** `model.ts`, `def.ts`, `diagram.ts`, `theory.ts`, `index.ts`, `tests/calc-ber-snr.test.ts`

## Purpose and scope
Uncoded AWGN bit and symbol error rates for BPSK, QPSK, M-PSK (8–64), M-QAM (16–1024, square and cross),
coherent and non-coherent BFSK, DBPSK, coherent and non-coherent OOK. Converts E_b/N₀ ↔ E_s/N₀ ↔ SNR in a
bandwidth (occupied (1 + α)R_s by default, or a typed noise bandwidth), solves the E_b/N₀ (or E_s/N₀, SNR) for a
target BER, and shows the Shannon limit at the spectral efficiency and the gap to it. Graphs: waterfall with the
operating point and Shannon lines; bandwidth-efficiency plane at the operating BER. Table: E_b/N₀ for 10⁻³/10⁻⁶/10⁻⁹.
Not covered: fading, coding gain, M-FSK, OQPSK/MSK/GMSK, phase noise, implementation loss (note).

## Model and why
- Exact forms wherever they exist (see `model.ts` header): Q-function forms; M-PSK SER by Craig's integral and
  BER by Pawula's phase-sector tails weighted with the mean Gray distance of symbols j apart (averaged over the
  transmitted symbol: the binary-reflected Gray code is not distance-invariant around the ring for j ≥ 3);
  square QAM by summing Gaussian interval probabilities of Gray-coded √M-PAM rails (equals Cho & Yoon 2002);
  non-coherent OOK by integrating the Rician density (scaled I₀, A&S 9.7.1 asymptotic above 15) at the optimum
  threshold I₀(ab) = e^{a²/2}. Cross QAM: the Proakis bound on P_s and P_b ≈ P_s/k (flagged "bound" in the card).
- erfc from `clock-jitter/model` (A&S 7.1.5/7.1.14, ~1e-15). Quadrature: 10-point Gauss–Legendre, composite.
- Inverse: Brent on ln P_b over −60…80 dB (the E_b/N₀ field range, so every computed BER solves back). Shannon (2^η − 1)/η.

## Deliberate choices — ask before changing
- The three SNR rows use solvedWhen: with the BER as unknown, the row named in `given` is the input and the other
  two are computed; ◎ on an SNR row solves it from the target BER (all three are then computed). Builder, 2026-11-29.
- Occupied bandwidth (1 + α)R_s; orthogonal BFSK 2R_s (Sklar §9.4), α ignored for FSK (note).
- BER shown as "m × 10⁻ⁿ"; a BER that underflows double precision shows "< 10⁻³⁰⁰". Targets below 10⁻³⁰⁰ are
  refused with an explanation.
- Required-E_b/N₀ results for the table and the plane are cached per (modulation, M, BER) — pure, deterministic.
  The first compute after loading costs ~50 ms (filling the cache), later ones < 1 ms.
- Kept harness flags: error-after-edit for typed extremes (a derived form beyond its range, a target of 0 or 0.5).
- Default: QPSK at 9.6 dB, 2 Mbit/s, α = 0.35 (DVB-S-like).

## Sources
- Proakis & Salehi, Digital Communications 5th ed. §4.3–4.6, §6.5; Sklar 2nd ed. §4.7–4.9, §9.4: **from memory**.
- Craig 1991, Pawula–Rice–Roberts 1982, Cho & Yoon 2002: **from memory**; verified numerically against an
  independent Python model (phase-pdf integration for M-PSK, the Cho–Yoon formula for QAM, golden-section
  optimum threshold and Simpson integration for OOK): agreement 1e-14 (Q forms, QAM), 4e-8 (M-PSK), 3e-5 (OOK nc,
  limited by the Python Simpson grid).
- Published values: BPSK 9.6 dB at 10⁻⁵, 10.5 dB at 10⁻⁶, 3.87 × 10⁻⁶ at 10 dB (in tests).

## Known limits and open items
- Cross-QAM BER is a bound/approximation; an exact cross-constellation Gray mapping is not standardised.
- Spectral efficiency of FSK is a convention (2R_s); MSK would be 1.5R_s null-to-null.

## Review history
- (builder) A denormal target (1e-320) made the inverse return 80 dB: the bracket now needs g(hi) < 0, and
  targets below 10⁻³⁰⁰ are refused.
- (review) At 375 px the long "Expression used" result row scrolled sideways: the expression is now the first note.
- (review) While solving E_b/N₀, ◎ on E_s/N₀ went back to BER mode: one click now solves that form; ◎ on the solved form makes it the input.
- (review) E_b/N₀ = −50 dB with OOK failed (derived SNR −51.3 dB): SNR field ±300 dB, E_b/N₀ and E_s/N₀ −60…130 dB.
- (review) The non-coherent OOK expression now says E_b is the mean energy per bit.

## Changelog
- 0.1.0 (2026-11-29) — first release: exact AWGN BER/SER for nine modulation families, SNR conversions, target
  solve, Shannon limit, waterfall and bandwidth-efficiency plane.
