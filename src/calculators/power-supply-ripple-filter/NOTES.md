# Power Supply Ripple Filter — design notes

<!-- Read this before changing the calculator. Update it whenever you make a design choice.
     Version: the calculator's `version` in def.ts (SemVer: MAJOR.MINOR.PATCH). -->

**Id:** `emc/power-supply-ripple-filter` · **Version:** 0.1.0 · **Files:** `model.ts`, `def.ts`, `theory.ts`, `diagram.ts`, `index.ts`, `tests/calc-power-supply-ripple-filter.test.ts`

## Purpose and scope
A post-regulator RC, LC or ferrite-bead + C filter between a switcher and a sensitive load. The input ripple (triangle, square or sine, V_pp at f_sw) is split into harmonics, passed through the exact transfer function, and rebuilt to give the output peak-to-peak ripple. The page also shows the attenuation at f_sw and 3f_sw, the resonance peak and its damping (ESR ≈ R₀, or an Erickson R–C leg), the DC drop and the loss. It solves C, L (LC) or R (RC) for a target output ripple. Default: 30 mV triangle at 500 kHz → 1 mV, C solved with 2.2 µH. It shows the realistic +19 dB ceramic resonance warning.

Not covered: converter input filters and CISPR limits (`differential-mode-filter`); generic LC sections in a 50 Ω system (`emi-filter-lc`); bead saturation; the switcher's control loop; edge spikes.

## Model and why
- H = Z_sh/(R_src + Z_s + Z_sh), Z_sh = (ESR + jωESL + 1/jωC) ∥ R_load. R_load = V_DC/I_load, or open for a constant-current load (the worst case, no damping).
- Bead: R_DC + (jωL_b ∥ R_ac ∥ 1/jωC_par), the equivalent circuit bead makers fit.
- Ripple Fourier series (odd harmonics): triangle 4V_pp/(π²n²) with alternating sign, square 2V_pp/(πn), sine V_pp/2. 32 odd harmonics (n ≤ 63) are summed on 256 samples with phasor rotation. The best grid extremes are then refined by golden-section search on the continuous sum, so the peak-to-peak value is exact for the truncated series.
- Solve: `invert` on log(ripple) (80 log samples + Brent). It takes the smallest root where a larger part lowers the ripple.

## Deliberate choices — ask before changing
- "Input ripple" is the switcher's unloaded output ripple, with output resistance R_src. The filter is not assumed to leave it unchanged.
- Damping: by ESR, or by an optional R_d + C_d leg (C_d = n·C, blank R_d = Erickson optimum), not shown for RC. Default n = 10 keeps the transfer peak below 3 dB; n = 4 is the EMI-filter habit but peaks at 3.6 dB here (reviewer request plus builder choice, 2026-11-28).
- Default ripple shape is parabolic (buck with ceramic C). Triangle and square are conservative alternatives.
- Switching the topology away from LC (or RC) while solving L (or R) sets `solveFor` to the analysis option (§5a: the unknown stays visible).
- A resistive load sags (divider) instead of failing when I·R ≥ V_DC; a constant-current load fails (reviewer, 2026-11-28).
- No ferrite-bead presets: no data sheet or verified bead model was at hand (the ADI AN-1368 fetch failed). The user enters R_DC, L_b, R_ac and C_par from the |Z| curve, as the help explains.
- E-series rounding goes to the value above for C, L and R. A larger part of any of the three lowers the ripple.

## Sources
- Erickson & Maksimović 2e ch. 10 (LC resonance, R–C damping): from memory. The damping formula was verified numerically (see the emi-filter-lc NOTES).
- Bead equivalent circuit (Murata/TDK/Würth models; ADI AN-1368): from memory, not checked against the document.
- Fourier series of the square and triangle waves: textbook (Kreyszig ch. 11). Rechecked by the DFT in `rip_ref.py`.
- No published numeric worked example was found. The second independent source is an RK4 time-domain simulation in `rip_ref.py`. It agrees with the page to 7e-5 (triangle into LC and into RC) and 8e-4 (square, where truncating to 63 harmonics shows), and it is in the tests. The Python DFT + nodal reference was compared at random states (see report).

## Known limits and open items
- Bead inductance falls with DC current; the page notes this but does not model it.
- Harmonics above n = 63 are dropped. That matters only for a square input with almost no filtering.
- Ripple spikes from the switcher's edges (ESL) are not in the input model.

## Review history
- Independent review (2026-11-28), fixed:
  - The default rang at +19 dB (+29.7 dB with a constant-current load), and the warning recommended an R_d–C_d leg the page could not model. An R_d–C_d damping leg is now an input (optimum R_d shared with emi-filter-lc). The default is now damped: n = 10, R_d optimum ≈ 0.50 Ω, C_d ≈ 12.6 µF, giving +2.5 dB and no warning. The undamped case is kept as the "lc-undamped" example.
  - The message "(1 mV) is below … (at best 1 mV)" now gets more digits when the two values round equal.
  - Ripple shapes were mislabelled. ESR-dominated ripple is ΔI_L·ESR, a triangle; a square comes from ESL steps or pulsed current; capacitive (ceramic) ripple is parabolic, with 1/n³ harmonics. A parabolic shape was added and made the default, checked against numerical integration of a triangular current and against ΔI/(8fC).
  - With a resistive load, I·R ≥ V_DC was an error. Repro: RC, R = 100 Ω, 1 A, 3.3 V. The load now sags through the R_load/(R_load + R) divider and the page warns. The error stays for a constant-current load.
- Re-run of the harness after the fix (hidden pane): every label was flagged "diagram-clipped" because the SVG measured 0 px wide. This is a layout artifact; the viewBox overlap check is clean for all examples.
- Mode-switch harness (512 actions): no high flags. Fixed: a solved R could be large enough to drop the whole supply; that is now a §5b error. Medium flags left on purpose: typed extremes (input ripple min/max, f max, target max) that make the target unreachable report their own errors. The "roundtrip" flag on the bead example after f_sw ×10 is a real multiple root (bead + C is not monotonic in C near resonance). The many low "only for LC/RC" flags come from the harness trying L or R solves on other topologies.
- (builder) Peak-to-peak from 256 raw samples was 6e-5 low (smooth outputs) and up to 2 % low (weakly filtered square waves with narrow Gibbs peaks) against the Python reference. Fixed by a golden-section refinement of the extremes on the continuous Fourier sum.
- (builder) Compute was 112 ms on the default solve. It is now about 10–40 ms (phasor rotation instead of sin() per sample, fewer scan points).

## Changelog
- 0.1.0 (2026-11-28) — first release: RC/LC/bead + C ripple filter with exact harmonic transfer, output waveform, resonance and damping, solve C/L/R for a target ripple.
- 0.1.1 (2026-11-29) — section notes cut to the few that state a convention or a rule across values (style guide §4).
