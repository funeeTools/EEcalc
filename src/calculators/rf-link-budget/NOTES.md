# RF Link Budget — design notes

<!-- Read this before changing the calculator. Update it whenever you make a design choice.
     Version: the calculator's `version` in def.ts (SemVer: MAJOR.MINOR.PATCH). -->

**Id:** `rf/rf-link-budget` · **Version:** 0.1.0 · **Files:** `model.ts`, `def.ts`, `diagram.ts`, `theory.ts`, `index.ts`, `tests/calc-rf-link-budget.test.ts`

## Purpose and scope
The full point-to-point chain: Tx power, Tx feeder, antenna gains, path loss, extra losses, Rx feeder, receiver
NF and bandwidth → noise floor, received power, SNR, sensitivity, link margin. Solves range, Tx power, Tx gain or
Rx gain for a target margin. Distinct from `rf/free-space-path-loss` (free space only, sensitivity typed in) and
from `rf/link-margin` (how much margin a fading link *needs*; this page computes the margin it *has*).

## Model and why
- Path loss, three laws: free space (imported `fsplDb` from free-space-path-loss: Friis, ITU-R P.525-4);
  log-distance L_fs(d₀) + 10n·log(d/d₀), free space below d₀ (Rappaport 2nd ed. §4.9.1 eq. 4.68–4.69);
  plane earth 40 log d − 20 log(h_t h_r) beyond the crossover d_c = 4π h_t h_r/λ where it equals free space,
  free space closer (Rappaport §4.6 eq. 4.52; Parsons §2.4). The loss is continuous and monotone in d for all three.
- Noise kT₀B·F at 290 K (k_B and T₀ imported from nf-cascade/def), sensitivity = N + SNR_req, M = P_r − sensitivity.
- Range: Brent on ln d over 1 mm … 10⁹ m. P_t / G_t / G_r: closed form (the budget is linear in each).
- Accuracy: exact formulas; agreement with an independent Python budget to 1e-13 dB (500 random points).

## Deliberate choices — ask before changing
- The `margin` field doubles as result (analysis) and target (solves), the pattern of other margin pages
  (builder, 2026-11-29). The status chip (LINK OK / LOW MARGIN < 10 dB / NO LINK) only shows in analysis, because in
  a solve the margin is the user's own target.
- Two-ray is the asymptotic plane-earth law with a free-space segment below d_c, not the exact two-ray
  interference sum: the oscillating near region is what nobody designs to, and the warning explains it.
- Atmospheric / rain loss is one total dB input (not per km, not ITU-R P.838): keeps the page a budget, the
  rain-rate models belong to a dedicated page.
- The Rx cable is a plain loss before the receiver (its noise is not added to NF); noted in help and a note.
- Extra losses split into polarisation, body, atmospheric & rain, other (pointing/foliage/penetration): the
  rows people actually budget; other calculators offer pointing and up to 4 free "extra" terms — "Other" covers them.
- Field limits: margin box ±10⁴ dB so every analysable result fits (worst cases reach about ±2400 dB).
- Defaults: 2.44 GHz 2 km free-space hop, 20 dBm, 14 dBi panels, 1.5 dB feeders, NF 6 dB, 20 MHz, SNR 10 dB
  → margin 23.2 dB.
- Harness (2026-11-29): no high flags. Medium flags kept: typed extremes (power, frequency, distance, cable
  loss at min/max) in a solve mode give honest NO SOLUTION errors; a solved range shown in ft can read
  "1.48e+6 ft" because ft has no prefixed forms (the user's unit choice).

## Sources
- ITU-R P.525-4 (2019) free-space formula — verified (formula and 32.45 constant, via the existing FSPL page tests).
- Rappaport, Wireless Communications 2nd ed., §4.6 (two-ray, eq. 4.52) and §4.9.1 (log-distance, Table 4.2) — from memory.
- Parsons, The Mobile Radio Propagation Channel 2nd ed. §2.4 — from memory.
- Friis 1944 (noise figure), kT₀ = −173.975 dBm/Hz — computed from k_B (CODATA exact) and 290 K.
- No complete published link-budget worked example was available to reproduce; the tests use the P.525 formula,
  the plane-earth formula and the builder's independent Python budget (scratchpad R3/py/lb_ref.py).

## Known limits and open items
- No antenna-temperature input (sky noise); the 290 K note says so.
- Exact two-ray (with ground permittivity) and Earth curvature beyond the horizon are not modelled (warning only).

## Review history
- 0.1.0 review (2026-11-29): error messages printed targets unrounded (−1.816955804824829 dB) and ◎ from the analysis kept the full-precision margin as target → rounded to 0.01 dB in messages and on ◎ (onSolve).
- 0.1.0 review: two-ray warning said the loss oscillates everywhere inside d_c; between the last peak 4h_t·h_r/λ and d_c it is monotone and up to 6 dB below free space → two warnings, theory updated.
- 0.1.0 review: plane-earth example showed d_max = 77 km with no warning although the radio horizon is ≈ 34 km → d_max is checked against the horizon (line-of-sight model).

## Changelog
- 0.1.0 (2026-11-29) — first release: full chain budget with free-space / log-distance / plane-earth path loss,
  noise floor, SNR, sensitivity and margin; solve range, P_t, G_t or G_r; waterfall table; chain diagram.
