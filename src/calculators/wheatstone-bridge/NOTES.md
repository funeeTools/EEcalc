# Wheatstone Bridge — design notes

<!-- Read this before changing the calculator. Update it whenever you make a design choice.
     Version: the calculator's `version` in def.ts (SemVer: MAJOR.MINOR.PATCH). -->

**Id:** `sensor/wheatstone-bridge` · **Version:** 0.1.1 · **Files:** `model.ts`, `diagram.ts`, `def.ts`, `theory.ts`, `index.ts`, `tests/calc-wheatstone-bridge.test.ts`

## Purpose and scope
General four-arm bridge with any arm values: output (open circuit or into a load), voltage or current excitation,
Thévenin output resistance, solve any arm for balance (0 V) or a target output, sensitivity and single-arm
nonlinearity of a chosen sensor arm, optional ideal amplifier + ADC (code, Ω per LSB), sweep table.
Not here: gauge arrangements and lead wires (strain-gauge-bridge), amplifier noise (load-cell-amplifier),
sensor tempcos (pressure-bridge-output). **`model.ts` and `diagram.ts` are shared by those three pages** —
a change here changes them too; run all four test files.

## Model and why
- Exact Kirchhoff solution in product form: V_o = E(R₁R₃ − R₂R₄)/((R₁+R₄)(R₂+R₃)), I(R₁R₃ − R₂R₄)/ΣR (no
  cancellation near balance). R_th = R₁∥R₄ + R₂∥R₃ (E) or (R₁+R₂)∥(R₃+R₄) (I). Load by Thévenin.
- Arm numbering from Vishay TN-507-1 (ring order; R₁/R₄ one half meeting at A, R₂/R₃ the other at B; V_o = V_B − V_A
  rises with R₁ or R₃). Checked: this numbering reproduces every TN-507 Table 1 expression (see strain tests).
- Nonlinearity η = 1 − V_o/V_lin against the tangent at balance (TN-507 definition V_o = V_lin(1 − η)).
- Arm solve: `invert()` (log scan 1 mΩ…1 TΩ + Brent) on the one forward equation vLoad(); root nearest the old value.
  The loaded output is monotonic in each arm (Möbius in the divider fraction), so there is one root.

## Deliberate choices — ask before changing
- Defaults: 1 kΩ bridge, sensor R₁ at +1 %, 5 V — a clean first page (no warnings). The Pt1000-at-100 °C case
  (16 % nonlinear) is an example, not the default (builder, 2026-11-30).
- One solve option per arm (◎ on each arm field) instead of an "unknown arm" select.
- Target output is the output *across the load* when one is given.
- Switching the excitation while solving an arm for a non-zero target goes back to analysis (the target belonged to the
  other drive); a 0 V balance target is kept because balance does not depend on the drive (builder, review 1).
- Readout block (G, V_ref, N, uni/bipolar) is an ideal chain; noise lives on the load-cell page.
- Diagram: diamond with excitation entering at the top (terminal or current source) and the − corner grounded,
  A routed down and under the ground symbol so no wires cross; sensor arm drawn as a variable resistor.
- ADC labels inside the ADC block are flagged TP by the overlap check: intended (block label).
- Harness: medium "error-after-edit" flags are typed numbers that make the target unreachable or a non-integer
  bit count — legitimate per §5a. Low unreadable flags come from the harness picking odd units.

## Sources
- Vishay Micro-Measurements TN-507-1 — **verified** (PDF fetched): numbering, η definition, Table 1, rule of thumb.
- Pallás-Areny & Webster §3.4, Horowitz & Hill §1.2, Kester (ADI) “Bridge circuits” — from memory, used only
  for textbook circuit facts that the Python nodal analysis confirms.

## Known limits and open items
- Ideal sources (no source resistance), no lead resistance (strain page), no self-heating model (power only).
- Other calculators read an ADC code back to R₃; here use ◎ on the arm with the output voltage instead.

## Review history
- Review 1 (2026-11-30): unreachable-arm error under current drive showed the voltage-drive equation (excKind i, solve R₁, V_o 10 V).
- Review 1: switching drive kept a voltage-drive target and solved R₂ = 8.91 Ω (TN-507 example, solve R₂ for 36.9 mV, then current).
- Review 1: “Linear prediction” used the load factor at the present R instead of at balance like the graph tangent.

## Changelog
- 0.1.1 (2026-11-30) — review fixes: drive-specific error equation; drive switch returns to analysis unless the target is 0 V; linear prediction uses the load at balance. Shared diagram can now draw lead resistors.
- 0.1.0 (2026-11-30) — first release: general bridge with E/I drive, load, arm solve, nonlinearity, readout.
