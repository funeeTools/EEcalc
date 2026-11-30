# Strain-Gauge Bridge — design notes

<!-- Read this before changing the calculator. Update it whenever you make a design choice.
     Version: the calculator's `version` in def.ts (SemVer: MAJOR.MINOR.PATCH). -->

**Id:** `sensor/strain-gauge-bridge` · **Version:** 0.1.1 · **Files:** `model.ts`, `def.ts`, `theory.ts`, `index.ts`, `tests/calc-strain-gauge-bridge.test.ts`
(uses `../wheatstone-bridge/model.ts` and `diagram.ts`)

## Purpose and scope
Strain ↔ bridge output for the seven TN-507 Table 1 arrangements plus a quarter bridge with dummy gauge; exact
nonlinear output, bridge factor N, linear-instrument reading, lead-wire loss (2/3-wire quarter, 3-wire half,
2-wire opposite-arm half, 4/6-wire full), solve strain from a reading or gauge factor from a calibration point,
optional ideal amplifier + ADC (code, µε/LSB). Not here: arbitrary arms / current drive (wheatstone-bridge),
noise (load-cell-amplifier), shunt calibration (TN-514, open item).

## Model and why
- Arms R_g(1 + GF·k·ε) with k ∈ {1, −1, −ν, +ν, 0}, evaluated with the shared exact bridge (not the Table 1
  closed forms, so leads fit in naturally). The closed forms are kept in `tn507()` and a test proves equality.
- Arm positions (TN-507 numbering): quarter R₁; Poisson half R₁ +ε, R₄ −νε; bending half R₁ +ε, R₄ −ε; opposite
  half R₁, R₃; column R₁,R₃ +ε / R₂,R₄ −νε; beam R₁ +ε, R₂ −νε, R₃ +νε, R₄ −ε; bending full ±ε alternating.
  The beam and bending arrangements meet TN-507’s linearity condition (constant current in each half).
- Output = change from the unstrained state (instrument zeroed), unstrained offset reported separately.
- Strain solve: Brent within the domain where every gauge stays positive (∩ ±20 %); GF solve: Brent on [0.1, 300].

## Deliberate choices — ask before changing
- Constant-voltage excitation only (TN-507 assumption); current drive is on the Wheatstone page.
- Lead placement rules above are the standard wiring of each arrangement (builder decision 2026-11-30).
- Defaults: 350 Ω, GF 2.0, 1000 µε, 5 V, 3-wire 0.5 Ω leads, gain 500 into a bipolar 16-bit 2.5 V ADC.
- Strain units µε / mε / %; m/m removed because the core cannot rescale a solved value into it (harness medium flag).
- Copper lead tempco 0.39 %/°C in the 2-wire warning — common handbook value, from memory.
- Harness: remaining medium flags are typed numbers that make the reading or calibration impossible — legitimate.

## Sources
- Vishay TN-507-1 — **verified** (PDF): Table 1 expressions, η, corrections, numerical examples 1–2, Figure 2.
- Vishay TN-514 (shunt calibration), Hoffmann (HBM) *Introduction to Measurements using Strain Gages* ch. 4,
  Pallás-Areny & Webster §2.2 — from memory, cited for wiring practice only; the lead model is plain circuit analysis.

- Drawing: lead resistors are small muted resistors labelled R_ℓ in the arms they sit in (3-wire quarter: next to
  the + corner in R₁ and next to A in R₄; half: R₁ at +, R₄ at −; 2-wire: both ends); 4-wire full bridge: one in
  each excitation line; 6-wire: not drawn (no effect). Two leads meeting at one corner share one label.

## Known limits and open items
- No transverse sensitivity, gauge temperature effects or shunt-calibration resistor calculation (good next feature).
- The 4-wire full-bridge model puts all lead resistance in the two excitation leads; sense leads carry no current.

## Review history
- Review 1 (2026-11-30): unstrained-offset µε equivalent used N = 1 for every arrangement (opposite half, 0.5 Ω leads: 2853 instead of 1427 µε).
- Review 1: solve-strain failure always said ±20 % although the bracket is limited by positive gauge resistance (GF 150 quarter: −0.67 %…20 %).
- Review 1: lead wires were not drawn; on an error the hint showed “GF ?” for a typed gauge factor.

## Changelog
- 0.1.1 (2026-11-30) — review fixes: offset µε with the bridge factor; actual strain bracket in the error; lead resistors drawn in the arms (2/3-wire) or excitation lines (4-wire); typed GF/ε always shown.
- 0.1.0 (2026-11-30) — first release: TN-507 arrangements, exact output, leads, strain/GF solve, readout.
