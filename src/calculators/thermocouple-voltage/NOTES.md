# Thermocouple Voltage — design notes

**Id:** `sensor/thermocouple-voltage` · **Version:** 0.1.1 · **Files:** `nist.ts` (generated), `model.ts`, `def.ts`, `diagram.ts`, `theory.ts`, `index.ts`, `tests/calc-thermocouple-voltage.test.ts`

## Purpose and scope
Types B, E, J, K, N, R, S, T: hot-junction temperature ↔ terminal voltage with cold-junction compensation, Seebeck
coefficient, IEC 60584-1 tolerance, and (collapsed) the amplifier gain that maps a range onto an ADC span.
Not covered: types C/A (not in the NIST database), extension-wire errors, CJC sensor design (see `ntc-thermistor`,
`rtd-temperature`).

## Model and why
- NIST ITS-90 reference functions E(t) (Monograph 175 / SRD 60), incl. the type K exponential term.
  `nist.ts` is **generated** by a script from `https://its90.nist.gov/downloadFiles/allcoeff.tab.txt`
  (fetched 2026-11-30); no coefficient was typed by hand. Do not edit it by hand.
- Inverse: Newton on the reference function, seeded with the NIST inverse polynomial, inside a bisection bracket →
  exact inverse (round trip 1e-7 °C). The NIST inverse value and its stated error band are shown for reference.
- CJC: V = E(T_hot) − E(T_cj). Seebeck = analytic dE/dt.
- Type B: E(t) has a minimum at 21.02 °C; the inverse uses the branch above it and warns below 50 °C.

## Deliberate choices — ask before changing
- Two solve options only (voltage ↔ hot junction); the cold junction is always an input (builder).
- A type switch clips the range, junctions and, if needed, falls back to forward analysis (`fitToType`), so a
  switch never produces a red error (§5a).
- Tolerance = max(fixed, k·|t|) over the class range; R/S class 1 uses the 1 + 0.003(t − 1100) form above 1100 °C.
  Classes that do not exist (class 1 B, class 3 J/R/S) give "not specified" with a warning, not an error.
- "Adding T_cj instead of E(T_cj)" shown on purpose: it is a common firmware shortcut.
- Defaults: type K, 400 °C, cold junction 25 °C, class 2, range 0–1000 °C onto a 2.5 V 16-bit ADC.

## Sources
- NIST SRD 60 coefficient file and printed tables (type_*.tab) — **verified**: the model reproduces every 1 °C
  table entry of all 8 types within the 0.0005 mV rounding (Python check), and the NIST inverse within its bands.
- IEC 60584-1:2013 preview (iTeh): reference function tables identical to NIST (type B, J, T checked by eye).
- Tolerance classes: IEC 60584-1 Table 12 was **not** in the preview; values taken from SAB Bröckskes'
  "Tolerances of thermocouples" data page (manufacturer restatement of IEC 60584-1). They agree with what the
  builder remembered; treat as secondary until checked against Table 12.
- Leg alloys (NiCr/NiAl …): SAB page and IEC designations.

## Known limits and open items
- Tolerance table from a secondary source (above).
- Amplifier block is ideal (no offset, no CJC sensor error budget); a CJC error budget could be added.
- No extension/compensating cable mismatch model.

## Review history
- (builder) class-3 hint wrongly suggested for type B below 600 °C — fixed before release.
- (harness) type T at −150 °C → switch to R → ◎ T_hot: voltage at the exact −50 °C range end rejected by a rounding
  error (high flag). tOfE now accepts the range ends within 1e-9; regression test added.
- (harness) switch to type B clamped T_hot to 0 °C, in the two-valued region; now clamped to 50 °C.
- Kept: round trip from a typed type-B hot junction below 21 °C returns the upper branch (physics, warned).
- Open (core, reported): graph x axes SI-prefix °C above 1000 (“k°C”); needs a no-prefix option in plot.ts.

- (review 2026-11-30) amplifier showed "out 993 mV" = G·(V_m + E(T_cj) − E(T_lo)) with no compensation drawn: a
  "CJC + offset" block now feeds the amplifier, the result is labelled "after CJC" with its formula.
- (review) type B footer "748.1 nV − −2.493 µV": negative E(T_cj) now in brackets.

## Changelog
- 0.1.0 (2026-11-30) — first release: NIST ITS-90 E(t) and exact inverse for 8 types, CJC, Seebeck, IEC 60584-1
  classes, amplifier gain/ADC resolution, voltage table.
- 0.1.1 (2026-11-30) — review fixes: CJC block in the drawing, labelled amplifier output, footer sign.
