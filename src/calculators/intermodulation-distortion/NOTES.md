# Intermodulation Distortion — design notes

<!-- Read this before changing the calculator. Update it whenever you make a design choice.
     Version: the calculator's `version` in def.ts (SemVer: MAJOR.MINOR.PATCH). -->

**Id:** `rf/intermodulation-distortion` · **Version:** 0.1.0 · **Files:** `model.ts`, `def.ts`, `theory.ts`, `diagram.ts`, `index.ts`, `tests/calc-intermodulation-distortion.test.ts`

## Purpose and scope
Two-tone IM products of one stage: frequencies of every product up to third order (IM3 pair and sums, IM2 sum/difference, 2nd and 3rd harmonics), their levels from IIP3/OIP3 and IIP2/OIP2, IP3 from a measured two-tone test, the largest tone power for an IM3 limit, SFDR₃ and SFDR₂ against a noise floor (NF + bandwidth or typed), a band check, and the P1dB rule of thumb labelled as an estimate. The cascade of IP3 through a chain lives on `rf/noise-figure-cascade` (linked from the theory, not duplicated).

## Model and why
- Memoryless power series y = a₁x + a₂x² + a₃x³ (Razavi 2012 §2.2; Pozar 2012 §10.2): P_IM3 = 3P − 2·IIP3, P_IM2 = 2P − IIP2, OIP = IIP + G; harmonics −6.02 dB vs IM2 and −9.54 dB vs IM3; third-order sums at the IM3 level.
- Solves are the exact inverses IIP3 = P − IM3/2 and P = IIP3 + IM3/2.
- SFDR₃ = ⅔(IIP3 − N), SFDR₂ = ½(IIP2 − N), N = kT₀ (−173.98 dBm/Hz at 290 K) + NF + 10 log B.
- P1dB ≈ IIP3 − 9.64 dB from the same cubic, shown only as "estimate" (the brief asked for this).

## Deliberate choices — ask before changing
- IM3 is entered/shown in dBc relative to one tone (negative). A value at or above 0 dBc (at or past the intercept) is still solved exactly, with the "at or above the intercept" warning: refusing it made ◎ on IP3 after a large drive a red error (harness, 2026-11-29).
- The "Intercepts given at" select converts IP3 and IP2 by ±G when switched, so the physics stays the same (A → B → A safe).
- Per-tone powers throughout; a note says the two-tone total is 3 dB higher.
- Compression warning when the tone is within 3 dB of the cubic P1dB estimate.
- Wide-spacing warning when |f₂ − f₁| > 50 % of the lower tone.
- Band check: products in the band above the noise floor are red (status PRODUCTS IN BAND), below it yellow.
- The second graph is the tone-to-(noise + IM3) ratio vs drive; its peak is SFDR − 2.8 dB at 1 dB below the SFDR drive (derived; stated in the theory).
- Diagram: output spectrum sketch. The four near products sit in four equal slots in frequency order, which is to scale unless 2f₁ − f₂ folds below 0 Hz (the caption says which); far products are shown in frequency order only. Label overlaps for far-apart tones found by the harness were fixed this way.
- Default: gain block, G 20 dB, OIP3 +30, OIP2 +50 dBm, two −20 dBm tones at 100/101 MHz, NF 3 dB in 1 MHz.

## Sources
- Razavi, *RF Microelectronics* 2nd ed. §2.2 and Pozar, *Microwave Engineering* 4th ed. §10.2 — from memory; **verified** by an independent Python time-domain simulation of a cubic (4096-point DFT): IM3 −80.000, −60.915, −40.000 dBc at 40, 30.46 and 20 dB below the IP3 amplitude, exactly 2(P − IIP3).
- No published two-tone worked example with full numbers was fetched; the two-tone-test example (OIP3 = P_out + ΔIM/2) is the textbook definition.

## Known limits and open items
- No fifth- and higher-order products, no cross-modulation, no memory effects (asymmetric IM3).
- Harmonic levels assume the same power series; real devices differ.

## Review history
- Harness (builder, 2026-11-29): ◎ IP3 after a drive past the intercept (IM3 +45 dBc) was a red error → non-negative IM3 now solves with a warning. Spectrum labels overlapped for far-apart or folded tones (2f₁ − f₂ < 0) → equal slots in frequency order. Remaining mediums are typed out-of-range values (band edges swapped, intercept beyond ±100 dBm): legitimate.
- Review 2026-11-29: the drawing printed hyphen-minus ("-55.0", "noise -93.1 dBm") → real minus sign in every drawing label.
- Review 2026-11-29: examples are now full states (spread `defaults()`), computed directly in the test.

## Changelog
- 0.1.0 (2026-11-29) — first release: two-tone products to 3rd order, IP3 from a test, max drive for an IM3 limit, SFDR, band check.
