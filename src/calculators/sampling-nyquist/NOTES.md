# Sampling / Nyquist — design notes

<!-- Read this before changing the calculator. Update it whenever you make a design choice.
     Version: the calculator's `version` in def.ts (SemVer: MAJOR.MINOR.PATCH). -->

**Id:** `signal/sampling-nyquist` · **Version:** 0.1.0 · **Files:** `model.ts`, `def.ts`, `theory.ts`, `diagram.ts`, `index.ts`, `tests/calc-sampling-nyquist.test.ts`

## Purpose and scope
Where a sampled tone lands (alias, Nyquist zone, spectral inversion); the Butterworth anti-alias filter that reaches a
dynamic range at f_s − f_max (attenuation, order, minimum f_s, maximum bandwidth); bandpass undersampling: valid f_s
ranges per zone, guard bands, the centred rate. Not covered: ADC noise budgets (ADC SNR, clock-jitter pages), filter
synthesis (Filter Designer), digital-filter orders (Digital Filter Order page).

## Model and why
- Alias: fold f into 0…f_s/2; zone ⌊f/(f_s/2)⌋ + 1; even zones inverted (O&S §4.2, ADI MT-002).
- AA filter: Butterworth A(f) = 10·log10[1 + (10^(A_p/10) − 1)(f/f_max)^2n], passband edge at f_max with loss A_p.
  Evaluated in log form (no overflow for absurd ratios/orders). Solves are closed-form inverses of the same formula.
- Bandpass: Vaughan, Scott & White (1991): 2f_H/n ≤ f_s ≤ 2f_L/(n − 1), n ≤ ⌊f_H/B⌋. Centred rate 4f_c/(2n − 1).
- Butterworth was chosen as the reference response because its order formula is closed-form and conservative;
  steeper responses are compared on the Digital Filter Order page (linked from the theory).

## Deliberate choices — ask before changing
- Two modes (Signal select: baseband / bandpass) with separate fields for f_s and f_in (`fs`/`fsBp`, `fin`/`finBp`),
  so switching mode never inherits an invalid rate (builder, 2026-11-29). The select’s `apply` returns to that mode’s
  analysis (§5a); `solve.analysis` is a function of the mode.
- Bandpass analysis: a band split across a zone edge is a status ALIASING (fail tone) plus warnings with nearby valid
  ranges — not an error, because the analysis has a real answer (§5b item 4).
- Bandpass solve: ◎ on f_s gives the centred rate for the typed zone (band centre at f_s/4, equal guard bands). Zone 1
  then gives 2(f_L + f_H). The lowest valid rate is a result card, not a solve (it has zero guard band).
- "Atten. at f_s − f_max" field max is 1e5 dB so every analysed value fits (§5a output ranges); > 300 dB warns.
- n is rounded up to a whole order; the achieved attenuation is shown (round trip: solved n meets the target, n − 1 does not).
- Zones table shows at most the 60 highest zones (GPS-like bands have ~800).
- Diagram: a spectrum sketch (zones, band, dashed images, filter curve, tone → alias arc); content far above the first
  zones is drawn past an axis break. Defaults: 12-bit ADC at 1 MSPS, 100 kHz band, 4th-order filter (76.3 dB ≥ 74 dB).

## Sources
- Vaughan, Scott & White 1991 range formula — from memory (well-known; reproduced by the Python bisection check).
- Lyons §2.3 centred rate — from memory; verified algebraically (equal guard bands ⇔ f_s = 4f_c/(2n − 1)).
- MT-002 (f_s − f_max rule), O&S §4.2 — from memory. Butterworth order — standard (Van Valkenburg), from memory.
- No published numeric worked example was fetched (MT-002 fetch timed out); tests use an independent Python
  re-implementation (fold by reflection, numeric bisection for f_s / f_max / n) as the second source.

## Known limits and open items
- Only a Butterworth AA filter; no Chebyshev/elliptic AA option, no ADC input bandwidth or sinc droop.
- Bandpass mode has no filter-order estimate for the band-pass AA filter (guard bands are reported instead).
- Ideas: f_s from ADC bits (6.02N + 1.76) as a helper; jitter link to the clock-jitter page for undersampling.

## Review history
- (builder self-check) fuzz found overflow of (f/f_max)^2n for f_s/f_max ≈ 1e12, n = 46 → log-form formulas.
- (builder self-check) fuzz found "Invalid array length": zones list and folding graph for B ≪ f_H with tiny f_s →
  zones capped at 60, folding graph at 400 folds, diagram image loop at 12.
- (review 2026-11-29) “Dynamic range in bits” dropped the 1.76 dB term in the analysis (defaults showed 12.7, now 12.39).
- (review 2026-11-29) Theory said 250 kSPS reaches 11 dB; the page computes 14.23 dB. Text fixed; a test checks it against compute.
- (review 2026-11-29) Zone error printed “zones 1 to 1” (f_L 60, f_H 200 MHz, zone 2); single-zone wording added.
- (review 2026-11-29) Diagram: alias label crossed the filter and arc, f_in sat on the f_s − f_max line, the alias arrow was full height though 77 dB down. Alias arrow now scaled by the filter attenuation (min 7 %), numbers on an info line under the header, f_in label kept off the dashed line.

## Changelog
- 0.1.0 (2026-11-29) — first release: alias/zone of a tone, Butterworth anti-alias order/f_s/f_max, bandpass sampling ranges.
