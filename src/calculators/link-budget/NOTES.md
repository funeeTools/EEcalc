# RF Link Budget (Standard) — design notes

<!-- Read this before changing the calculator. Update it whenever you make a design choice.
     Version: the calculator's `version` in def.ts (SemVer: MAJOR.MINOR.PATCH). -->

**Id:** `rf/link-budget` · **Version:** 0.1.1 · **Files:** `model.ts`, `def.ts`, `diagram.ts`, `theory.ts`, `index.ts`, `tests/calc-link-budget.test.ts` · Other version: `versions/basic/` (`rf/link-budget@basic`, own NOTES)

## Purpose and scope
Full radio link from the transmitter output to the demodulator: Tx power, feeders, antenna gains, path loss (free
space, log-distance or plane earth), four extra-loss rows, noise figure and bandwidth. Gives EIRP, received power,
noise floor, SNR, sensitivity, link margin and the range at the required margin; solves the range, Tx power or an
antenna gain for the required margin. Replaces `rf/rf-link-budget`; the Basic version replaces `rf/free-space-path-loss`.
Not covered: exact two-ray interference, terrain/diffraction (see `rf/radio-path`), rain and gas models, sky noise.

## Model and why
- dB budget P_r = P_t − L_tx + G_t − L_path − L_extra + G_r − L_rx; N = kT₀B (T₀ 290 K, k exact) + NF; S = N + SNR_req.
- Free space 20 log(4πd/λ) (Friis 1946, ITU-R P.525-4). Log-distance: free space to d₀, then 10n dB/decade
  (Rappaport §4.9.1). Plane earth: 40 log d − 20 log(h_t h_r) beyond d_c = 4πh_th_r/λ, free space closer — continuous,
  monotone, conservative (Rappaport §4.6, Parsons §2.4). Horizon √(2kRh_t) + √(2kRh_r), k = 4/3, R = 6371 km.
- All inverses are exact closed forms (linear in P_t, G_t, G_r; per-segment inverse of the path law), so solved values
  reproduce the target to rounding. The physics is in this folder's `model.ts` (no import from replaced pages).

## Deliberate choices — ask before changing
- **"Margin" means one thing on both versions** (user brief, builder design 2026-12-05): link margin = received power −
  sensitivity, always a result (an output row in the inputs). The **required margin** is an input: the target of every
  ◎ solve, the threshold of the status chip (LINK OK ≥ M_req, LOW MARGIN 0…M_req, NO LINK < 0, analysis only) and of the
  "range at required margin" card. Replaces the old page's margin box that was a result in analysis and a target in
  solves, and its fixed 10 dB chip threshold (the default required margin is 10 dB, so the default chip is unchanged).
- Mode-switch harness: switching from analysis to a ◎ solve uses the *required* margin, not the margin just analysed,
  so a "round-trip" flag from a state whose margin ≠ required margin is expected (the target is not the analysed value).
- ◎ on a solved distance / power / gain returns to the analysis. A path-law switch that makes the solve's target
  unreachable returns to the analysis (§5a; reviewer, 2026-12-05). Status NEAR FIELD closer than one wavelength.
- Atmospheric and rain loss is one total in dB for the path (a budget, not a rain model). Rx feeder is a plain loss
  (no noise added; a note gives the mast-head LNA advice when it matters).
- Plane earth uses free space inside the crossover; two warnings separate "inside the last two-ray peak" (oscillating)
  from "between the peak and the crossover" (smooth, up to 6 dB below free space).
- Ranges: margin box ±10⁴ dB holds every analysable result; d 1 mm–10⁹ m; f 1 kHz–3 THz; B 1 mHz–100 GHz.
- Defaults: 2.44 GHz, 2 km, 20 dBm, 1.5 dB feeders, 14 dBi panels, 0.5 dB atmosphere, NF 6 dB, 20 MHz, SNR 10 dB,
  required margin 10 dB → margin 23.25 dB, LINK OK.
- Examples keep the old targets as required margins (15, 10, 4, 3 dB).

## Sources
- Friis 1946 and ITU-R P.525-4: formula and the 32.45 dB constant reproduced in tests (from memory; constant derived).
- Rappaport 2nd ed. §4.6/§4.9.1, Parsons §2.2/§2.4: from memory, not opened. Friis 1944 noise figure: from memory.
- k = 1.380649e-23 J/K exact (SI 2019).

## Known limits and open items
- Statistical/idealised path laws only; no terrain, Fresnel clearance or rain model. No sky or man-made noise.

## Review history
- Review 2026-12-05 (no wrong numbers): no near-field verdict (10 mm at 2.44 GHz said LINK OK; now NEAR FIELD closer than λ); a path-law switch on the GEO power solve gave a red error (now the switch returns to the analysis when the target becomes unreachable); duplicate horizon warnings when solving the range (merged).
- Phase-2 comparison with `rf/rf-link-budget` (2026-12-05): 3150 random states over 3 laws × 5 solve options and all
  6 old examples agree in margin, P_r, SNR, path loss, EIRP, sensitivity, noise floor, solved d / P_t / G_t / G_r and the
  0 dB range (≤ 1e-3 dB). Differences are by design: the status chip uses the required margin instead of a fixed
  10 dB, and the low-margin warning names the required margin instead of the generic Rayleigh 20 dB advice (the
  theory keeps that advice). No old-page bug found.
- (builder self-check) Python `lb_ref.py` (bisection inverse, written from the formulas): 750 random states over
  3 laws × 5 solve options agree to 6e-14 dB / 7e-15 relative.

## Changelog
- 0.1.0 (2026-12-05) — first release: merged link budget with three path laws, required-margin solves, Basic version.
- 0.1.1 (2026-12-05) — review fixes: NEAR FIELD status below one wavelength, path-law switch falls back to analysis, one horizon warning.
