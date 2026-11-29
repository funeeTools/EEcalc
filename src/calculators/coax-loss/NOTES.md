# Coax Cable Loss — design notes

<!-- Read this before changing the calculator. Update it whenever you make a design choice.
     Version: the calculator's `version` in def.ts (SemVer: MAJOR.MINOR.PATCH). -->

**Id:** `rf/coax-loss` · **Version:** 0.1.0 · **Files:** `cables.ts`, `model.ts`, `def.ts`, `diagram.ts`, `theory.ts`, `index.ts`, `tests/calc-coax-loss.test.ts`

## Purpose and scope
Loss of a coax run and power at the load from data-sheet attenuation (10 cables), own k₁/k₂, or the geometry; extra
loss from a mismatched load; longest cable or highest frequency for a loss limit; comparison of all cables. The
impedance/capacitance/TE₁₁ of a coax from dimensions stay on coax-impedance (whose `lineLoss`/`te11Cutoff` are imported).

## Model and why
- α = k₁√f + k₂f (dB/100 m, f in MHz), fitted per cable in code (`fitTable`) by weighted least squares on the relative
  error from the data-sheet table, so the table is the single source. k₂ clamped ≥ 0. Fit range starts at `fitFrom`:
  RG-174 and RG-6 at 50 MHz (copper-covered steel / low-f excess: fitting from 1 MHz gave 50 % / 13 % errors),
  RG-58 and RG-316 at 10 MHz. Below the fit range the page warns and quotes the data sheet (log interpolation).
- Fit errors over the fitted points (max / rms): RG-174 1.5/0.8 %, RG-316 4.6/2.0 %, RG-58 2.6/1.2 %, RG-213 6.4/3.3 %,
  RG-6 4.2/2.0 %, LMR-195 1.1/0.5 %, LMR-240 1.4/0.6 %, LMR-400 2.8/1.2 %, LMR-600 7.2/3.1 % (0.5 dB/100 ft at 50 MHz
  is printed to 1 digit), LDF4-50A 0.1/0.02 %. Belden tables are printed to 0.1 dB/100 ft (±15 % rounding at the bottom).
- Mismatch: L = 10·log[(e^{2αℓ} − |Γ|²e^{−2αℓ})/(1 − |Γ|²)] between net input power and load power (Pozar §2.7).
  Zero length → 0 dB at any VSWR (reflected power returns to the source and is not counted as entering).
- Solves: matched loss from L is a closed-form quadratic inverse; length = A/α; frequency = quadratic in √f (fit) or
  Brent on the geometry model. Exact round trips.

## Deliberate choices — ask before changing
- P_in is the **net** power entering the cable (not forward/available power). Stated in its help.
- No temperature derating input: none of the fetched sheets tabulates it; only a physics note (≈ 0.2 %/°C on the
  conductor part). Ask before adding one (the Times originals have a correction chart, not fetched).
- Max CW power checked where the sheet gives a table (RG-58, RG-174, RG-213, LMR family, LDF4-50A at 40 °C ambient;
  not RG-316, RG-6). The check uses the forward power at the input, P_in/(1 − |Γ_in|²), since ratings assume a matched line.
- Geometry mode is a lower bound (smooth solid conductors) — said in a note; the geometry RG-58 example reads ~15 %
  below Belden 8240 at 1 GHz, as expected.
- The other calculator’s extra cables (LMR-100A/200/900, RG-8X, 9913, LDF5-50A, plenum types) left out this round: not fetched.

## Sources (all fetched 2026-11-29, tables typed in and checked)
- Belden tech data 8240, 8216, 8267, 83284, 1694A (catalog.belden.com) — **verified**.
- Times Microwave LMR-195/240/400/600 via Fairview Microwave republished sheets (Times’ own PDFs returned 403) — **verified copy**.
- ANDREW LDF4-50A data sheet (2026) — **verified** (attenuation at 20 °C, “typical, guaranteed within 5 %”).
- Pozar §2.7 terminated lossy line — from memory (standard result); Python reference agrees.
- Independent Python (R5/py/refs.py + coaxfit.py): own least-squares fits identical; 300 points (loss, len, f solves,
  custom k): max rel. error 3e-14; geometry vs Pozar high-frequency α_c + α_d within 0.35 %.

## Known limits and open items
- Connector loss and ageing not included. Temperature correction (see above). More cables could be added with sheets.

## Review history
- Builder self-check: a “loss limit below the mismatch-only loss” error was wrong for net-power loss (zero length loses
  0 dB) — removed after the Python comparison flagged it. Loss > 1000 dB now fails cleanly instead of showing Infinity.
- Harness: “3.42e-122 %” in the cable table (high) → tiny powers/percentages print “< 0.001 %” / “< 1 fW”; solved length in mil unreadable → run-length units m/km/cm/mm/ft. Typed extreme lengths/limits give their own errors (legit).

- Review (2026-11-29): Belden 8216/8267 power tables were missing (RG-174 at 100 MHz with 1 kW, RG-213 at 1 GHz with
  2 kW did not warn) → added; power check ignored load VSWR → forward power; 83284 frequency range (VSWR spec 1–3000 MHz)
  and 8240 nominal 52 Ω (51.5 ± 1.5) added; “load voltage vs matched lossless” was √(power ratio), wrong with a mismatch
  → replaced by the delivered power share; TX source drawn with “+” on the ground side → flipped.

## Changelog
- 0.1.0 (2026-11-29) — first release: data-sheet fits for 10 cables, own k₁/k₂ or geometry, mismatch loss, length/frequency limits.
