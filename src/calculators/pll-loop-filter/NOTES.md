# PLL Loop Filter — design notes

<!-- Read this before changing the calculator. Update it whenever you make a design choice.
     Version: the calculator's `version` in def.ts (SemVer: MAJOR.MINOR.PATCH). -->

**Id:** `signal/pll-loop-filter` · **Version:** 0.1.0 · **Files:** `model.ts`, `def.ts`, `diagram.ts`, `theory.ts`, `index.ts`, `tests/calc-pll-loop-filter.test.ts`

## Purpose and scope
Charge-pump PLL with a passive 2nd-order (R1, C1, C2) or 3rd-order (+ R3, C3) loop filter. Design mode: parts
from loop bandwidth, phase margin (and T3/T1), rounded to E6…E96, then the rounded filter is analysed. Analysis
mode: f_c and φ_M of entered parts. Outputs: as-built f_c/φ_M, zero and poles, ζ/ω_n (2nd-order approx.),
closed-loop −3 dB and peaking, simulated lock time and the 2nd-order estimate, loop gain at f_PD and the extra
pole's spur attenuation. Graphs: open-loop gain/phase (Bode), closed loop, frequency settling.
Not covered: active filters, phase-noise budget, fractional-N ΣΔ noise, PFD sampling delay, cycle slips.

## Model and why
- Exact transimpedance Z(s) = (1 + sT2)/(s(A0 + A1s + A2s²)) of the drawn network (checked against nodal analysis
  in Python to 1e-16). One forward model for design checks, analysis and plots.
- Design (Keese AN-1001; Banerjee, γ = 1): T1 from the phase equation (closed form for 2nd order, Brent for 3rd),
  T2 = 1/(ω_c²(T1 + T3)), A0 sets |G(jω_c)| = 1. Ideal parts hit f_c and φ_M exactly (tests, 1e-10).
- 3rd-order parts: Banerjee's closed form **from memory**, verified by substituting back into A0, A1, A2, T2 (tests).
  For 0 < T3/T1 < 1 it is positive, but R3 → ∞ and C3 → 0 as the ratio approaches 1.
- Lock time: the circuit's state equations (θ_e, v_C2, v_C1, v_C3) stepped exactly with e^{MΔt} (200/ω_c window,
  8000 steps, interpolated band exit); agrees with an independent Python RK4 circuit simulation to < 0.1 %.

## Deliberate choices — ask before changing
- Part names follow the user's brief (R1–C1 zero branch, C2 shunt, R3/C3); Banerjee's names differ (his C1 = C2
  here, his R2 = R1), stated in the theory. Builder, 2026-11-29.
- Design/analysis is one solve-for switch (solveFor 'c1' / 'fc') with solvedWhen on the parts and on f_c/φ_M.
  In design the rounded parts are written back, so switching to analysis shows the as-built loop.
- Changing the filter order returns to design (§5a: parts of one order mean nothing for the other).
- f_c ≥ f_PD/π is NO SOLUTION (Gardner's region); above f_PD/10 a warning (continuous-time model optimistic).
- T3/T1 ≤ 0.95; warnings when C3 < 10 pF (VCO input capacitance) or R3 > 100 kΩ (noise, leakage). Reviewer, 2026-11-29.
- Lock-time section collapsed (step 10 MHz, tolerance 1 kHz).
- Kept harness flags (medium, round trip): design with E-series parts → analysis gives the as-built f_c/φ_M, not
  the targets; analysis → design gives the γ = 1 filter for that f_c/φ_M, not the analysed parts (3 parts, 2
  targets). Error-after-edit flags all come from typed extremes (f_PD 1 Hz, I_CP 1 nA …).
- Default: 10 MHz PFD, N = 240 (2.4 GHz), 2.5 mA, 40 MHz/V, 100 kHz, 50°, E24, 2nd order.

## Sources
- W. O. Keese, National Semiconductor AN-1001 (1996): design equations, **from memory** (checked by the exact
  |G| = 1 and phase identities). D. Banerjee, PLL Performance, Simulation and Design 5th ed.: 3rd-order closed
  form and lock-time formula, **from memory** (closed form verified by substitution).
- Gardner 1980 (stability limit near f_PD/π), ADI MT-086: cited for context only, **from memory**.
- No published worked example with complete numbers could be checked here; replaced by the independent Python
  circuit model (120 random design/analysis states: f_c to 4e-15, φ_M to 3e-14) and its lock-time simulation.

## Known limits and open items
- No VCO input capacitance field (user adds it to C3), no resistor-noise or phase-noise output.
- Gain margin of 3rd-order loops not reported.

## Review history
- (builder) Unstable loops overflowed the lock simulation (NaN in the settling graph): stop at |e| > 10³.
- (builder) T3 from (b − √disc)/2 cancelled to 0 for tiny R3·C3 (infinite pole frequency): now q/T1.
- (review) RK4 capped at 20 000 steps went unstable for a fast R3–C3 pole (default parts, R3 = 100 Ω, C3 = 10 pF → "> 94 µs, not settled"); now exact matrix-exponential steps on the circuit equations (21.0 µs).
- (review) T3/T1 = 1 gave "at most 1" or absurd parts (R3 ≈ 9e18 Ω) blamed on the bandwidth: ratio capped at 0.95 (RC ladders have distinct poles), warnings for C3 < 10 pF and R3 > 100 kΩ, part-range errors on R3/C3 blame the ratio.
- (review) Text said unstable near f_PD/π but only f_PD/2 was refused (f_c = f_PD/2.1 passed): now refused from f_PD/π, text agrees.
- (review) Theory: phase peak exactly at ω_c only for 2nd order (3rd: 0.9–1 ω_c); f3 comment said "last crossing".

## Changelog
- 0.1.0 (2026-11-29) — first release: passive 2nd/3rd-order loop-filter design and analysis, E-series rounding,
  Bode/closed-loop/settling graphs, lock time, reference-spur attenuation.
