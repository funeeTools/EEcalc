# dB Converter — design notes

<!-- Read this before changing the calculator. Update it whenever you make a design choice.
     Version: the calculator's `version` in def.ts (SemVer: MAJOR.MINOR.PATCH). -->

**Id:** `rf/db-converter` · **Version:** 0.1.0 · **Files:** `model.ts`, `def.ts`, `theory.ts`, `index.ts`, `tests/calc-db-converter.test.ts`

## Purpose and scope
Convert a ratio between dB, power ratio, amplitude ratio (and nepers), and an absolute level between dBm, dBW,
dBµV, dBmV, dBV, dBu, dBµA, W, V rms and A rms in a chosen system impedance (50/75/600 Ω presets or custom); the
sine peak / peak-to-peak voltages as extra results. A collapsed "Add levels" list gives the incoherent power sum,
the in-phase (coherent) worst-case sum, the difference of levels 1 and 2 and the power subtraction 1 ⊖ 2.
A planned unit-conversion "dBm ↔ Watts" page may open this one. Not covered: dBµV/m field strength (needs an
antenna factor), dBc/dBi/dBFS (relative to things the page does not know), noise figure.

## Model and why
- Definitions only (IEC 60027-3, ISO 80000-3): 10·log10 for power, 20·log10 for root-power quantities, fixed
  references 1 mW, 1 W, 1 µV, 1 mV, 1 V, 1 µA; P = V²/Z₀ = I²Z₀ with Z₀ real. Exact; no approximations.
- The given form is returned unchanged and each log is taken from the most direct quantity (dBµV from V, dBW from
  dBm), so feeding any computed form back reproduces the level to ~1e-12.
- Sums factor out the largest level so −300 dBm levels keep their precision.

## Deliberate choices — ask before changing
- **"Type any one form" via `givenLevel` / `givenRatio`** (the angle-units pattern): one white row per section, the
  others green with 12 digits; ◎ on a green row makes it the input. Two independent sections so a ratio and a
  level can be converted at the same time. No `def.solve` block (nothing is a target). (builder, 2026-11-29)
- **Range: 10⁻³⁰ … 10²⁰ W in 1 mΩ … 1 MΩ.** Every other field's limits follow from that, so a computed value is
  never outside its box's range. A typed V or I that implies a power outside the range is an error (the only
  error the fuzz test allows). (builder)
- Kept harness flags: "unreadable" P, V and I at the typed limits (10⁻³⁰ W shows as 1e-15 fW): the core's unit
  fitting knows the prefixes f … T only. Typed values that imply a power outside the range are errors.
- Defaults 0 dBm in 50 Ω and a 3 dB ratio; the default state stores the exact computed forms.
- Section note "Voltages and currents are rms." kept: a convention the names cannot carry (§4).
- Graphs: power and rms voltage vs dBm (±40 dB around the level, two log axes); power and amplitude ratio vs dB.
  A reference table −30 … +40 dBm in the chosen impedance (other calculators list one too).
- Drawing: a gain block for the ratio and a source driving Z₀ with P, V, I for the level (a pure-math page, so a
  simple schematic rather than a graph as the main view).

## Sources
- IEC 60027-3:2002 and ISO 80000-3:2019 definitions — from memory (standard, well-known definitions; not opened).
- 0 dBm in 50 Ω = 223.6 mV = 107 dBµV, 0 dBm in 600 Ω = 0.7746 V = 0 dBu, 0 dBmV in 75 Ω = −48.75 dBm: arithmetic
  checks of the definitions in the tests.
- Keysight AN 150 (noise-floor correction by power subtraction) and Pozar (dB/Np note) cited from memory.
- Feature checklist: another calculator's page (inputs, reference table, graphs); no formula taken from it.

## Self-checks (2026-11-29)
- Python `db_ref.py` (from the definitions, not the TS): 540 random states over all 9 level forms × 3 ratio forms
  and 1–5 summed levels; worst deviation 8.5e-14 dB (absolute) / relative for linear values.
- Round trip of every form at five impedances and five levels: ≤ 1e-9 dB. Fuzz 400 runCompute states.

## Known limits and open items
- Sine figures (V_pk, V_pp) assume a sine; other crest factors are not modelled.
- Complex system impedances are not supported (P = V²/Re… would need the phase).

## Review history
- dBu was output only; it is now a given form like the others (0 dBu = 0.7746 V).
- Diagram: "V 223.6 mV rms" floated mid-loop; now beside Z₀ with +/− marks ("rms across Z₀").

## Changelog
- 0.1.0 (2026-11-29) — first release: dB ↔ ratio, absolute levels in a system impedance, level sums.
