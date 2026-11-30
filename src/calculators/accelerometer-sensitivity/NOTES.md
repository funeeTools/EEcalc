# Accelerometer Sensitivity — design notes

**Id:** `sensor/accelerometer-sensitivity` · **Version:** 0.1.1 · **Files:** `model.ts`, `def.ts`, `theory.ts`, `index.ts`, `tests/calc-accelerometer-sensitivity.test.ts`

## Purpose and scope
Signal chain of an accelerometer — analog MEMS (V/g, ratiometric), digital MEMS (LSB/g), IEPE (V/g on a bias) and
charge output (pC/g into a charge amplifier) — to an output voltage or code and an ADC code; noise density →
rms / p-p resolution in a bandwidth with the filter's noise-bandwidth factor; quantisation; single-axis tilt and its
resolution near 0° and 90°; resonance and usable band. Solve for the acceleration (or angle) from a reading, or the
bandwidth for a target resolution. Not covered: multi-axis tilt (atan2), offset/drift budgets, 1/f noise shapes.

## Model and why
- Analog: V = V_0g + S·a, S and V_0g × V_S/V_nom when ratiometric; output swing limits; gain about V_0g into a
  unipolar ADC. Digital: code = round(S_d·a), signed N-bit word. IEPE: S·a on a bias, AC-coupled to a bipolar ADC,
  f_L = 1/(2πτ). Charge: V = q/C_f, f_L = 1/(2πR_fC_f), noise e_n·(C_s + C_c + C_f)/S_q.
- σ = √(a_nd²·K·BW + (LSB/√12)²), K = 1, π/2, (π/2n)/sin(π/2n); p-p ≈ 6.6σ.
- Tilt: a = g sin θ; resolution Δθ = |θ| − arcsin(sin|θ| − σ/g), exact at every angle (reviewer WN).
- SDOF |H| = 1/√((1 − r²)² + (2ζr)²); usable band where |H − 1| first reaches the tolerance.

## Deliberate choices — ask before changing
- π/2 for a single pole, not the ADXL335's rounded 1.6 (0.9 % difference; the example and test say so).
- Bandwidth solve is the exact inverse of the noise sum; when quantisation dominates the page warns (the solved
  bandwidth is then ill-conditioned: the harness's bw round-trip medium flag with "Sensitivity min" is this case).
- A reading exactly at an output limit is a clipped output and has no answer; switching to "solve acceleration"
  from a clipped state moves the reading to 95 % of the way to the limit (was a high harness flag).
- Digital codes are rounded, so an angle round trip through the code is good to one LSB (harness medium flag
  "theta 10.894 vs 10.8785" with the LIS3DH at 1 mg/LSB is this rounding).
- Piezo sensors: the tilt input is hidden and ignored (they are AC-coupled); their fourth card is the usable band.
- m/s² dropped from the resolution units (small values in an unprefixed unit were unreadable).
- Default ζ = 0.05; presets do not set ζ (data sheets do not give it). LIS3DH preset leaves f_n unchanged (no
  resonance in its data sheet).

## Sources
- ADXL335 Rev. 0 data sheet: 300 mV/g at 3 V (ratiometric), 1.5 V 0 g, 150 µg/√Hz, ±3.6 g typ, swing 0.1–2.8 V,
  5.5 kHz, rms noise = density × √(1.6·BW), peak table — **verified**.
- ADXL354/355 Rev. A: 256 000 LSB/g (±2 g), 3.9 µg/LSB, 25 µg/√Hz, 2.4 kHz resonance — **verified** (Rev. C gives
  22.5 µg/√Hz per a search snippet; not used).
- LIS3DH: 1 mg/digit ±2 g high-resolution 12-bit, 220 µg/√Hz, BW = ODR/2 — **verified**.
- PCB 352C33 Rev. H: 100 mV/g, ±50 g, ≥ 50 kHz, 7–12 V bias, DTC 1.0–2.5 s, 1.4 µg/√Hz at 1 kHz — **verified**
  (scanned sheet, OCR). PCB 357B11: 3.0 pC/g, ±2300 g, 485 pF, ≥ 50 kHz — **verified**.
- ADI AN-1057 (tilt) — could not be fetched (site timed out); a = g sin θ and its resolution are elementary.
- TI SLOA033A, Serridge & Licht (B&K) — charge amplifier and SDOF response, from memory.

## Known limits and open items
- White noise assumed; piezo sensors and charge amps have 1/f noise (352C33: 39 µg/√Hz at 1 Hz).
- Charge-amp noise uses e_n only (no current noise, no R_f thermal noise).
- No cross-axis, offset or temperature drift terms.

## Review history
- Builder harness pass 2026-11-30: error after "solve acceleration" from a clipped output → unclip; clipped
  readings now refused at the limit, not only beyond it. Diagram labels re-laid after the overlap check.
- Review WN 2026-11-30: tilt resolution min(σ/(g cos θ), arccos(1 − σ/g)) was up to 1.62× pessimistic at 75–90°
  (σ/g 1e-3 at 88°: 1.64° vs 1.25°) → exact Δθ = θ − arcsin(sin θ − σ/g); tilt input selectable for IEPE/charge
  (static output an AC-coupled sensor cannot give) → hidden and ignored for piezo; charge-amp feedback labels
  cramped → feedback network spread out.

## Changelog
- 0.1.0 (2026-11-30) — first release: MEMS/IEPE/charge chains, noise and resolution, tilt, resonance, three solve options.
- 0.1.1 (2026-11-30) — review fixes: exact tilt resolution, tilt only for MEMS sensors, roomier charge-amplifier drawing.
