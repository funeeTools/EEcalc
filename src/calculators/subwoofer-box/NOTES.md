# Subwoofer Box — design notes

<!-- Read this before changing the calculator. Update it whenever you make a design choice.
     Version: the calculator's `version` in def.ts (SemVer: MAJOR.MINOR.PATCH). -->

**Id:** `audio/subwoofer-box` · **Version:** 0.1.1 · **Files:** `model.ts`, `def.ts`, `theory.ts`, `index.ts`, `tests/calc-subwoofer-box.test.ts`

## Purpose and scope
Sealed and vented boxes from Thiele–Small parameters: sealed volume for a target Qtc (or Qtc of a given box),
vented QB3/B4/C4 alignment (or the response of a given box), port length with end corrections, port air velocity
and the Xmax-limited output. Not covered: bandpass and passive-radiator boxes, thermal limits, electrical
impedance, room gain, filled-box (isothermal) corrections.

## Model and why
- Sealed: Small 1972, lossless box: Qtc = Qts√(1+α), fc = fs√(1+α), 2nd-order high-pass.
- Vented: Small 1973 4th-order response **with leakage QL** (a1…a3 as in model.ts). Alignments:
  QB3 = A1 = A2 = 0 (A3 ≥ 0), B4 = all zero, C4 = monic 4th-order Chebyshev high-pass mapped onto a1…a3
  (solved for the ripple that gives the driver's Qt). Switch at the B4 point for the chosen QL (0.405 at QL 7).
- Port: L_eff = c²Ap/(4π²fb²Vb), Lv = L_eff − k r with k = 0.849 (flanged) + 0.613 (free) etc.
- Large signal from the same circuit: U_port = U_out/(s²Tb²), cone Sd·x = U_out(s²Tb² + sTb/QL + 1)/(s³Tb²);
  drive raised until x = Xmax (max over f ≥ fb vented, f ≥ fc/10 sealed); passband SPL half space 1 m; peak port
  velocity compared with 5 % of c (Small 1973 Part II).

## Deliberate choices — ask before changing
- **QL input (default 7)** (builder): with QL 7 the QB3 definition above reproduces Scan-Speak TN07 to its printed
  digits (23.4 L/37.6 Hz/41.9 Hz and 27.2 L/32.8 Hz/41.3 Hz); lossless alignments would not.
- **C4 ripple cap 3 dB** (ε = 1), warning above 1 dB; beyond the cap → error suggesting a sealed box. With heavy
  losses (QL ≲ 3.5) the mapping onto a real box (α > 0) ends earlier (ε ≈ 0.36, Qt ≈ 0.71 at QL 3): the limit is
  the largest ε that gives α > 0 (`c4EpsMax`). The reviewer's ε ≈ 0.72 is where a real root still exists, but α < 0 there.
- **SBB4 / SC4 not offered**: their definitions could not be verified; QB3/B4/C4 cover all Qt up to ~1.0.
- **Solve modes**: `design` (sealed: Vb from target Qtc; vented: Vb and fb from the alignment) and `analysis`
  (typed box). A box-type switch returns to `design` (a typed box of one type is not a design for the other); switching to
  sealed with a box-Q target not above Qts sets it to max(0.707, 1.1 Qts) (review 2026-11-30).
  Harness roundtrip flags from the analysis example are expected (design ignores the typed box) — code comment in def.ts.
- **Port length is an output row** in the Port section so the vented analysis mode shows a computed value.
- **Excursion limit above fb** (vented): assumes a subsonic filter at the tuning; the graph still shows the rising
  excursion below fb. Sealed: excursion judged from fc/10 up (the plateau; within ~1 % of DC for Qtc ≥ 0.5).
- **Default: one 160 mm port** (16.8 m/s at Xmax, below 5 % c) → no warnings on first load (review 2026-11-30).
  A port longer than the box is a note (folded/elbow ports are normal), drawn folded with a text label, no
  dimension line. The port's own volume is a note when above 5 % of Vb (informational, no pass/fail).
- The RSS315HO-4 (Qts 0.31) example is sealed: its QB3 box (20.7 L) cannot take a port big enough for 5 % c.
- One harness “error-after-switch” is a ◎ click (solve the tuning) with a typed Qts above the C4 limit: a ◎ click
  reports its own error (§5a), kept.
- Length units mm, cm, m, in (no mil); volume units include cm³ and mL so the core can rescale a small solved volume (harness unreadable flag).
- Drawing: section through a cube of the same net volume, driver (effective diameter from Sd) and port to one
  scale; a port longer than the box is drawn with an elbow in red.

## Sources
- Small 1972 (closed box) and 1973 Part I (vented, QL) equations — from memory of the papers, **confirmed numerically**
  against Scan-Speak Technical Note 07 (fetched PDF, 2020): within 0.5 % (23.38 L vs the printed 23.5 L; tunings and f3 to the printed digits).
- Thiele 1971 alignment definitions — QB3 as A1 = A2 = 0 from memory; confirmed by the Scan-Speak match. C4 is the
  textbook Chebyshev; no published C4 table reproduced (Python independent solver agrees to 1e-15).
- End corrections 8/(3π) r and 0.6133 r — Rayleigh / Levine & Schwinger, from memory (standard values).
- 5 % of c port velocity — Small 1973 Part II via secondary sources (web summaries); not verified in the paper.
- Driver presets: RSS315HO-4 **verified** (Dayton spec sheet PDF 295-466); RSS315HF-4 from Dayton’s product page;
  RSS390HF-4 from the Parts Express listing (Vas 7.49 ft³).

## Known limits and open items
- No thermal (power) limit; no voice-coil inductance; QL single value (no absorption/port losses QA, QP).
- Port noise depends on flare and shape; 5 % c is a guideline.
- Possible additions: slot ports, passive radiators, isothermal stuffing factor.

## Review history
- (builder) Port error said “too wide” — a negative length happens when the port is too *narrow* (L_eff ∝ r²,
  end correction ∝ r): message and fix hint corrected.

- (review 2026-11-30) QL 3–3.5: every Qt above the B4 point failed (“C4 alignments end at 0.00”) because ε = 1 does
  not map at such losses — limit now the largest working ε. Test: Qts 0.5, QL 3.
- (review) Vented → sealed switch with Qts 0.8 kept the 0.707 target → red error. Test: box apply with Qts 0.8.
- (review) “needs a box of 3900000 L, more than the 50 m³”: volumes ≥ 1 m³ now print in m³.
- (review) Default warned (43 m/s, port longer than the box); RSS315HO example had two 1.96 m ports in 20.7 L.
- (review) “C4, 0.00 dB ripple”: small ripples now show two significant digits; folded port no longer gets a
  dimension line spanning the box.

## Changelog
- 0.1.0 (2026-11-30) — first release: sealed and vented (QB3/B4/C4 with QL) boxes, port length, port velocity and
  Xmax-limited output, response and excursion graphs, box cross-section.
- 0.1.1 (2026-11-30) — review fixes: C4 limit at heavy box losses, box-type switch target, volume formatting,
  clean default (160 mm port), sealed RSS315HO example, ripple digits, folded-port label; 5 % c marked secondary.
