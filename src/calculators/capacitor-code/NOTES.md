# Capacitor Code — design notes

<!-- Read this before changing the calculator. Update it whenever you make a design choice.
     Version: the calculator's `version` in def.ts (SemVer: MAJOR.MINOR.PATCH). -->

**Id:** `unit-conversion/capacitor-code` · **Version:** 0.1.1 · **Files:** `model.ts`, `def.ts`, `theory.ts`, `index.ts`, `tests/calc-capacitor-code.test.ts`

## Purpose and scope
Read a printed capacitance code (3-digit, 4-digit, 1–2 digits, R/p/n/µ letter code, optional tolerance letter) or make the
codes for a value; decode the EIA temperature characteristic (X7R, C0G…); compare with the IEC 60063 E-series.
Out of scope: voltage codes (see below), colour-coded capacitors, date codes, resistor codes (resistor-color-code page).

## Model and why
- Code value in pF: 2 (or 3) significant digits × 10^n, n = 0…7; 9 → ×0.1 and 8 → ×0.01 (KEMET wording quoted in model.ts).
- Letter code: the letter is the decimal point and the unit (R/p pF, n nF, u/µ µF). `m` (mF) is not accepted: it
  would clash with the tolerance letter M.
- Encode rounds to 2 (3) significant digits with Math.round (47.5 → 48, so 4.75 nF → 482, with a warning and the exact
  4-digit 4751 / letter 4n75). A value with no 3-digit code (< 0.1 pF or > 990 µF) is a warning with status NO 3-DIGIT CODE,
  not an error.
- E-series and nearest value: imported read-only from `resistor-color-code/model.ts` (`SERIES`, `nearestIn`, `seriesOf`).

## Deliberate choices — ask before changing
- **Mode select + ◎ on C** (as resistor-color-code): ◎ on the computed capacitance switches to Make; switching keeps the
  part (decode ← encode writes `bestCode(c)` + tolerance into the code; encode ← decode takes the code's tolerance).
- **Unknown dielectric code is a warning**, not an error: the capacitance is still valid (§5b "show a real answer").
- **Class II/III not separated**: the page says "Class II/III" for every letter-digit-letter code; the class boundary is a
  manufacturer/EIA classification, not encoded in the three characters.
- **Tolerance letters only B, C, D, F, G, J, K, M, Z** (the ones the KEMET documents list). P (+100/−0 %), S, Q and the
  IEC 60062 resistor-only letters are left out because they could not be verified for capacitors.
- **Voltage codes not decoded** (builder): the only verified table (KEMET 8 = 10 V, 4 = 16 V, 3 = 25 V, 5 = 50 V …) is a
  KEMET part-number code, not a marking standard; other makers differ. The theory says to use the data sheet.
- **4-digit codes use the same multiplier digits (incl. 8, 9)** by analogy with the 3-digit rule (not separately verified).
- **Drawing**: a leaded ceramic disc with the code and dielectric printed on it (fixed tan body and dark ink as data colours,
  like the resistor bands); the printed text lives in the parts layer because it is part of the body. A decode panel on the
  right; the computed side is green.
- **Graphs**: (1) the chosen E-series around the value on a log axis, value marked, tolerance limits dashed red;
  (2) when a dielectric code is given, the Class II/III ΔC box over its temperature range or the Class I TC band.

## Sources
- KEMET, *SMD MLCC FT-CAP C0G* (C1062, 4/30/2014), ordering information — **verified** (PDF read): code rule with 8 and 9,
  "2.2 pF = 229", "0.5 pF = 508", tolerances B ±0.10 pF, C ±0.25 pF, D ±0.5 pF, F ±1 %, G ±2 %, J ±5 %, K ±10 %, M ±20 %.
- KEMET leaded MLCC catalogue (application notes, Tables 1 and 2; C320 ordering info) — **verified** (PDF read): EIA
  temperature characteristic codes, Z = −20/+80 %, "102" = 1000 pF part numbers. Its Table 1 prints the multiplier for digit
  4 as −100000, an evident typo (the column steps ×10: −1, −10, −100, −1000); the page uses −10 000.
- IEC 60062 letter code (4p7, 4n7, 2µ2) and R as a decimal point for pF: from secondary sources and memory (the standard was
  not read); widely used and consistent with the resistor page.
- IEC 60063 E-series: via core/eseries and the resistor page.
- Python cross-check (independent parser and encoder): 266 cases (160 random codes, 80 random encodes, 18 dielectric codes,
  edge cases), 0 mismatches.

## Known limits and open items
- Class I letters L and V and other EIA-198 entries missing from the KEMET table are not decoded (L is 0.8 in one recollection but L2G = −75 ppm in a DigiKey table: conflicting, unverified).
- Voltage codes and the JIS/EIA electrolytic voltage letters are not decoded.

## Review history
- Builder self-check 2026-11-30: ◎ to Read with C ≈ 0.09 F wrote the letter code "94m8", which the decoder cannot read (harness high flag) → the encoder no longer emits m (mF); printed code moved to the parts layer; Make mode prints the exact code (4751F) on the part instead of the rounded 482F.
- Review 2026-11-30: tolerance letter after a unit letter rejected (“100nJ”, “47pK”, “1µJ”, “p5J”, incl. the page’s own letter codes) → accepted after R/p/n/u/µ too, round-trip test over all letters; ASCII hyphen in “-55 … +125 °C” → typographic minus; impractical letter codes (10 F → “10000000µ”, 1 fF → “p001”) → shown as “none” below 0.1 pF and from 0.1 F (kept only as `bestCode` fallback so Make → Read never leaves a stale code).
- Review item: add Class I letters L = 0.8 and V = 5.6 → **not added**: no fetchable document confirmed them, and a DigiKey forum table lists N75 as “L2G”, which would make L = 7.5, not 0.8. Left out until a document quoting EIA-198 settles it.

## Changelog
- 0.1.0 (2026-11-30) — first release: read/make capacitance codes, tolerance letters, EIA temperature characteristic codes, E-series.
- 0.1.1 (2026-11-30) — review fixes: tolerance letter after a unit letter, typographic minus, no impractical letter codes.
