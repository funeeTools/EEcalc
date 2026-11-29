# SNR Calculator — design notes

<!-- Read this before changing the calculator. Update it whenever you make a design choice.
     Version: the calculator's `version` in def.ts (SemVer: MAJOR.MINOR.PATCH). -->

**Id:** `signal/snr-calculator` · **Version:** 0.1.0 · **Files:** `model.ts`, `def.ts`, `theory.ts`, `index.ts`, `diagram.ts`, `tests/calc-snr-calculator.test.ts`

## Purpose and scope
General signal-to-noise budget: a signal (dBm, W or V rms) against a main noise (noise figure from a source temperature, power, rms voltage, or a density in dBm/Hz or V/√Hz) plus up to 8 other uncorrelated noise sources, in a noise bandwidth B. Shows SNR, Eb/N0, C/N0, Es/N0, Shannon capacity, the ENOB equivalent and which source dominates; solves the signal, the main noise or the bandwidth for a target in any of the four forms. Not here: converter noise (signal/adc-snr), resistor noise (signal/johnson-noise), BER curves (signal/ber-snr), cascaded receiver NF (nf-cascade). The theory links them.

## Model and why
- Everything converted to watts: P = V²/R, densities × B, receiver noise k·B·(T_s + (F − 1)·290 K) (IEEE noise-factor definition, Pozar §10.2). With T_s = 290 K this is kT₀BF; other calculators’ “kTB + NF” is the special case and is wrong for cold sources, so the source temperature is an input.
- Uncorrelated sources add in power.
- C/N0 = SNR + 10 log B, Eb/N0 = C/N0 − 10 log R_b, Es/N0 = Eb/N0 + 10 log k (Sklar §4.3, §9.7).
- Signal and noise solves are closed form; the bandwidth solve is `invert` (Brent) over 1 Hz…1 THz: N(B) = a + bB makes SNR monotonic falling and C/N0, Eb/N0, Es/N0 monotonic rising in B.
- Accuracy: independent Python (ref_snr.py, 240 cases, 60 per solve option, every form) agrees to 6.5e-13.

## Deliberate choices — ask before changing
- **"Given as" selects, not parallel input rows** for the signal (3 forms), the main noise (5 forms) and each other source (4 forms); `sync` keeps the hidden forms equal to the typed one, so switching the form never changes the answer (tested). (builder, 2026-11-29)
- **A noise given as a power or rms voltage is "in B"** and does not change with B; densities and the NF do. This is what makes the bandwidth solve well defined; the page refuses a bandwidth solve where nothing depends on B (SNR target, only fixed powers) or where B cancels (C/N0-type target, only densities). (builder)
- **Target as SNR / Eb/N0 / C/N0 / Es/N0** (`targetAs`, set by ◎ on the green rows, API control). Same pattern as adc-snr. (builder)
- NF solve returns the highest NF; an answer below 0 dB (source noise alone too much) is an error, not a negative NF.
- Bit rate and bits per symbol are always numbers (no blank = "no Eb/N0"): a blank would turn a target-form switch into a red error.
- Default: a 1 MHz receiver channel (−90 dBm, NF 6 dB, LO reciprocal mixing −112 dBm, ADC floor −170 dBm/Hz), QPSK 1.5 Mb/s, so the noise budget and "limited by" have something to show.
- Warnings: Eb/N0 below the Shannon limit (−1.59 dB), bit rate above the Shannon capacity; note when the symbol rate exceeds B.
- Diagram: block diagram (signal source → Σ fed by a list of noise rows → B block → out), dominant row red, solved quantity green. The impedance row is hidden unless a voltage form is used.

## Sources
- Pozar, *Microwave Engineering* 4th ed., ch. 10 — noise temperature, F, T₀ = 290 K: from memory (standard definitions), reproduced −173.98 dBm/Hz numerically.
- Sklar, *Digital Communications* 2nd ed. — Eb/N0, C/N0 relations; 9.6 dB for BPSK at BER 1e-5: from memory (textbook standard value).
- Proakis & Salehi; Shannon 1948 — capacity and the −1.59 dB limit: from memory (ln 2, exact).
- Kester, ADI MT-003 — ENOB: from memory (same constants as adc-snr).
- No document was opened during the build; all relations are definitional and were cross-checked by the independent Python.

## Known limits and open items
- No correlated noise, interference, implementation loss or fading.
- The noise bandwidth is the user’s input; the page does not convert a 3 dB bandwidth (theory gives the factors).

## Review history
- Review 2026-11-29: section note “Give the target in any one of the four forms.” removed (§4).
- Review 2026-11-29: “correlated sources can add up to 6 dB” was ambiguous; now: fully correlated equal sources in phase are 3 dB above their power sum (6 dB above one alone), in antiphase they cancel (note and theory).
- Harness (builder, 2026-11-29): ◎ bandwidth with only densities and an Eb/N0/C/N0/Es/N0 target (or only fixed powers and an SNR target) was an error after a switch; ◎ on B now switches the target to a form that depends on B, and clicking a green target row that cannot depend on B while solving B moves the solve to the signal.
- Harness: a hidden "given as" form could hold a value its box refuses (+113 dBm from volts across a small R), shown after a form switch; `sync` now clamps hidden forms to the box limits (only extreme states, and then a form switch changes the answer — kept low "big-jump" flags).
- Harness: the bandwidth solve took the density part as total − fixed and lost a tiny density in rounding; the parts are now summed separately, and a target equal to the present value keeps the present B.
- Harness: ◎ main noise when it is ~1e-10 of the total said the others use up the budget; it now keeps the present main noise.
- Kept flags (legitimate): errors after typed edits at field extremes; round trips from ill-conditioned states (SNR nearly independent of B, NF ≈ 0 to 1e-12 dB); a NF form cannot show a noise below the source’s own kT_sB, so switching to it then changes the answer.

## Changelog
- 0.1.0 (2026-11-29) — first release: SNR / Eb/N0 / C/N0 / Es/N0 from a signal and a list of uncorrelated noise sources in any form; solve signal, main noise or bandwidth.
