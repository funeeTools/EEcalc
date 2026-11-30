# Photodiode Transimpedance Amplifier — design notes

<!-- Read this before changing the calculator. Update it whenever you make a design choice.
     Version: the calculator's `version` in def.ts (SemVer: MAJOR.MINOR.PATCH). -->

**Id:** `sensor/photodiode-transimpedance` · **Version:** 0.1.1 · **Files:** `model.ts`, `def.ts`, `theory.ts`, `index.ts`, `tests/calc-photodiode-transimpedance.test.ts`

## Purpose and scope
Design and check a photodiode TIA: R_f for the output swing, C_f for a flat (Butterworth) or 45° response, bandwidth,
stability, and the noise budget (R_f, R_sh, shot, i_n, e_n with the noise-gain peaking) → output noise, input noise
current, NEP, minimum detectable power, SNR. Not covered: the op-amp's higher poles, 1/f noise, bias current, a
post-amplifier (the optional brick-wall noise limit stands in for a filter). General op-amp bandwidth is on
`opamp-bandwidth`; the optical link budget that feeds the diode is on `optical-sensor-range`.

## Model and why
Single-pole op-amp A = ω_t/s. With Z_f = R_f ∥ C_f and Y_i = 1/R_sh + sC_i the transimpedance is exactly
−R_f/(1 + b₁s + b₂s²), b₁ = R_fC_f + g/ω_t, b₂ = R_f(C_f + C_i)/ω_t, g = 1 + R_f/R_sh. Closed forms for f₀, Q and
the exact −3 dB frequency; Butterworth C_f from b₁² = 2b₂ (a quadratic, derived here; reduces to √(C_i/(πR_f GBW))).
45° uses the loop-gain phase margin numerically (bisection on the crossover and on C_f). Noise densities are
integrated on a log grid (240 points/decade, rectangle below, analytic f⁻⁴ / f⁻² tails above 10⁴× the band).
Rejected: the popular single-formula C_f = √(C_i/(2πR_f GBW)) as "the" 45° answer — it is only approximate;
SBOA055 eq. 5 is shown as a comparison row instead.

## Deliberate choices — ask before changing
- C_i = C_d + C_cm + C_diff + C_s (non-inverting input grounded, so C_diff is to ground). SBOA268 uses C_d + C_cm
  only; its example sets C_diff = 0. (builder, 2026-11-30)
- C_f is an answer unless "Entered value" is chosen; ◎ on C_f toggles the mode (onSolve → Butterworth). C_f = 0 is
  a valid answer ("none needed") when the loop is already damped.
- The GBW solve returns the **smallest** GBW that reaches the target: with an entered C_f, f₋₃dB(GBW) is not
  monotonic (peaking widens it), so a log scan (96 steps over 10³…10¹¹ Hz) brackets the first crossing.
- f₋₃dB is shown solved (green) in all modes except the GBW solve, where it is the target.
- Dark current is not added to V_out (it is an offset, noted in the notes line); it is included in shot noise.
- V_sw is the output above the zero-light level (OPA380 5 V: 4.4 V, 600 mV max from the rail; OPA657 ±5 V: 3.5 V
  into 100 Ω). V_R is display-only: the model takes C_d and I_d as entered, at that bias. (review WN, 2026-11-30)
- Rsh blank = ideal diode (no R_sh noise, g = 1).
- The SBOA268 example sets e_n = i_n = 0 because the note has no noise data (OPA170 noise not verified).
- Presets: only parts whose values were read from the data sheet (OPA380, OPA657, BPW34, S5971). LTC6268 and
  ADA4817 were requested but their PDFs could not be fetched (analog.com timeouts); left out rather than typed
  from memory. AD8015 is a fixed-gain TIA IC, not an op-amp, so it does not fit this page's model.
- Mode-switch harness: see the review history for the flags triaged.

## Sources
- TI SBOS291G (OPA380): GBW 90 MHz, e_n 5.8 nV/√Hz (>1 MHz), i_n 10 fA/√Hz, C_cm 3 pF, C_diff 1.1 pF — **verified** (PDF).
- TI SBOS197F (OPA657): 1.6 GHz, 4.8 nV/√Hz, 1.3 fA/√Hz, 4.5 pF / 0.7 pF, stable at G ≥ 7 — **verified**.
- Vishay 81521 (BPW34): 70 pF at 0 V, 25 pF at 3 V, 2 nA at 10 V, 50 µA at 1 mW/cm² on 7.5 mm² → 0.67 A/W
  (derived) — **verified**. Hamamatsu KPIN1025E (S5971): 3 pF and 0.07 nA at 10 V, 0.6 A/W at 830 nm — **verified**.
- TI SBOA268B worked example (R1 = 100 kΩ, C1 = 150 pF, GBW > 11.03 kHz) and SBOA055A eq. 3–6 — **verified** (PDF).
- Graeme, *Photodiode Amplifiers* (1996): e_nC noise-gain peaking, the general method — from memory.

## Known limits and open items
- Single-pole op-amp: near GBW (bandwidth > 0.3·GBW) a warning says the higher poles take over.
- No 1/f noise, no bias-current noise of the non-inverting side, no R_f parasitic capacitance (a note at C_f < 0.2 pF).
- Op-amp output swing vs supply is not checked (no supply input).
- Possible additions: LTC6268 / ADA4817 presets once their data sheets are fetched; a bootstrap / T-network option.

## Review history
- Builder self-check 2026-11-30: f₋₃dB lost all digits for a heavily overdamped loop (x + √(x²+1) cancellation →
  0 → infinite loop in the noise integral). Fixed with 1/(√(x²+1) − x) and a guard on the grid size.
- Builder self-check: GBW solve with an entered C_f failed on reachable targets (non-monotonic f₋₃dB); fixed by the scan.
- Harness 2026-11-30: kept medium flags — GBW round trip from the SBOA268 example (f₋₃dB ≈ 1/(2πR_fC_f) hardly
  depends on GBW, so the smallest GBW that reaches it, 359 kHz, is returned instead of 1.2 MHz); error-after-edit on
  typed extremes (1 fW, 1 TΩ) that need an out-of-range R_f / V_out. Fixed: a target equal to the scan's peak or to
  the 1 kHz end (golden-section refinement, end tolerance). Noise graph: sources end at the plotted floor.

- Review WN 2026-11-30: 1 mW on an OPA380 gave V_out = 200 V and an SNR of 88.6 dB with no warning → V_sw check
  (test “1 mW on an OPA380 … clips”). The S5971 10 V preset was drawn unbiased while C_d assumed 10 V → V_R drawn.

## Changelog
- 0.1.1 (2026-11-30) — review fixes: output-swing input V_sw (preset values) with an error when the swing target
  exceeds it and a warning plus no SNR when the analysed output clips; reverse-bias input V_R from the diode presets,
  drawn as a −V_R source under the anode (0 V shows “photovoltaic”).
- 0.1.0 (2026-11-30) — first release: photodiode TIA design with R_f, C_f (Butterworth / 45° / entered), GBW solve,
  noise budget, NEP and SNR; op-amp and photodiode presets.
