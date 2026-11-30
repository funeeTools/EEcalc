# Load-Cell Amplifier — design notes

<!-- Read this before changing the calculator. Update it whenever you make a design choice.
     Version: the calculator's `version` in def.ts (SemVer: MAJOR.MINOR.PATCH). -->

**Id:** `sensor/load-cell-amplifier` · **Version:** 0.1.1 · **Files:** `model.ts`, `def.ts`, `theory.ts`, `index.ts`, `tests/calc-load-cell-amplifier.test.ts`
(uses `../wheatstone-bridge/model.ts` readout and `diagram.ts`)

## Purpose and scope
The signal chain of a weighing system: rated output (mV/V) × excitation → full-scale signal; gain to fill the
ADC (solve gain or excitation, or analyse the fill); in-amp presets with their gain equation, exact and E96 R_G;
ratiometric or fixed reference; counts at full load, per kg and at an applied load; input-referred noise
(white + 1/f + bridge 4kTR + ADC/quantisation ÷ G) → noise-free counts/bits and effective resolution; OIML R 76
scale intervals (n, Δu per e, accuracy classes from Table 3, noise in e). Not here: bridge circuit details
(wheatstone/strain pages), creep, drift, amplifier swing.

## Model and why
- fill = G·C·E/V_ref, V_ref = k·E (ratiometric) or fixed. Gain/excitation solves are exact rearrangements.
- Noise per ADI MT-048: σ² = K ln(f_H/f_L) + e_n²(f_H − f_L); K fitted to the data sheet 0.1–10 Hz p-p figure with
  p-p = 6.6 σ. Noise-free counts = V_FS/(6.6 σ). Bandwidth is a brick-wall noise bandwidth (help says ×1.57 for RC).
- Presets (data sheets **verified**, PDFs fetched): INA128 G = 1 + 50 k/R_G, 8 nV/√Hz, 0.2 µV p-p; INA129 49.4 k;
  INA125 G = 4 + 60 k/R_G, 38 nV/√Hz, 0.8 µV p-p; INA333 G = 1 + 100 k/R_G, 50 nV/√Hz, 1 µV p-p; HX711 gains
  32/64/128, ±0.5·AVDD/G, 50 nV rms at gain 128, 10 SPS.

## Deliberate choices — ask before changing
- HX711 total noise is entered as ADC noise at the PGA output (50 nV × 128 = 6.4 µV); its amp noise fields are hidden.
  Switching from the HX711 to an in-amp clears that ADC noise. HX711 preset sets ratiometric k = 0.5, 24-bit, bipolar.
- AD620/AD8221 left out: the analog.com data sheets could not be downloaded; INA129 covers the AD620 gain equation.
- ◎ on the excitation while ratiometric switches the reference to Fixed at its present value (otherwise the
  excitation cancels and there is no answer); turning ratiometric on while solving E returns to the fill.
  The harness’s low round-trip flag for an API-set solveFor = vex in ratiometric mode is expected (code comment).
- Fill is in % of the ADC’s positive range (bipolar ADCs: half the codes); max 1e8 % so any analysed fill fits.
- Load units are mass (kg, g, t, lb) because R 76 classes are in grams; force-rated cells need a mass equivalent.
- Excitation warning above 15 V is a typical data-sheet maximum (from memory), worded as "check the data sheet".
- "Noise > 1 e p-p ⇒ display flickers" is an engineering rule, not an R 76 requirement; R 76 C.3.1.1 is cited only for
  "1 µV/e and below is very low".
- Defaults: 10 kg, 2 mV/V, 350 Ω, 5 V on an HX711 at gain 128, e = 1 g (fill 51 %, 29 960 noise-free counts).

## Sources
- TI SBOS051 (INA128/129), SBOS060 (INA125), SBOS445 (INA333), HX711 data sheet — **verified**.
- OIML R 76-1:2006 Table 3, C.1.5, C.3.1.1, 4.2.2.1 (e = 1, 2 or 5 × 10ᵏ) — **verified** (PDF fetched).
- ADI MT-048 (1/f + white integration, 6.6 factor) — from memory (analog.com not reachable).

## Known limits and open items
- In-amp noise is the high-gain RTI figure; output-stage noise at low gain is ignored (note on the page).
- No offset/drift budget, output-swing or common-mode check; no reverse "code → load" solve.

## Review history
- Review 1 (2026-11-30): choosing Generic in-amp did nothing, so from the HX711 default e_n = 0, v_pp = 0 and σ_ADC = 6.4 µV stayed.
- Review 1: e = 0.3 g was given class III although R 76 4.2.2.1 requires e = 1, 2 or 5 × 10ᵏ (now a warning, no class).
- Review 1: the diagram hint always said kg (now the capacity and load units).

## Changelog
- 0.1.1 (2026-11-30) — review fixes: Generic preset applies its values; R 76 form of e checked (warning); hint in the chosen mass unit.
- 0.1.0 (2026-11-30) — first release: gain/excitation/fill solve, presets, noise-free resolution, OIML scale check.
