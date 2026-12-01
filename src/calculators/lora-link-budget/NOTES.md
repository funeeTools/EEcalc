# LoRa Link Budget — design notes

<!-- Read this before changing the calculator. Update it whenever you make a design choice.
     Version: the calculator's `version` in def.ts (SemVer: MAJOR.MINOR.PATCH). -->

**Id:** `iot/lora-link-budget` · **Version:** 0.1.1 · **Files:** `model.ts`, `def.ts`, `theory.ts`, `diagram.ts`, `index.ts`, `tests/calc-lora-link-budget.test.ts`

## Purpose and scope
Node-to-gateway budget for LoRa / LoRaWAN: SF, BW, CR and packet format → bit rate, time on air, sensitivity;
link budget → fade margin and maximum range; EU868 duty cycle → packets per hour. Solves the range for a fade
margin, or the smallest SF for a distance. The general chain (plane earth, polarisation/body/rain terms) is the
RF link-budget page; fade margin → outage probability is the link-margin page (both linked from the theory).

## Model and why
- Modulation and time on air: SX1276 data sheet §4.1.1 (T_s = 2^SF/BW, n_payload formula with CRC, IH, DE, CR),
  LDRO auto = on when T_s > 16 ms (the data sheet's mandate). Bit rate SF·BW/2^SF·4/(4+CR) reproduces Table 12/15.
- Sensitivity: kT₀B (from `rf-link-budget/model` KT0_DBM_HZ) + NF + demodulator SNR limit (data sheet Table 13).
- Path loss: `pathLoss` imported from `rf-link-budget/model` (free space via `free-space-path-loss/model`, and
  log-distance). Plane earth left out: for LoRa the log-distance exponent is how people work; the RF page has it.
- Duty cycle: packets/h = floor(δ·3600 s / ToA); silence after each packet ToA·(1/δ − 1).

## Deliberate choices — ask before changing
- The solvable "Fade margin" field is the result in analysis and the target in the d / SF solves (same pattern as
  the RF link-budget page; builder, 2026-11-30). ◎ from analysis rounds the margin to 0.01 dB.
- SF solve returns the smallest SF7–12 whose margin ≥ target: the fed-back margin is ≥ target, not equal (SF is
  whole). A harness round-trip flag on `sf` is this, not a bug.
- SF limited to 7–12 (LoRaWAN; SF5/6 need implicit header and special settings). BW 125/250/500 kHz only.
- NF default 6 dB: the computed sensitivity is then 1–2.5 dB better than the SX1276 typical figures; the data-sheet
  value is shown beside it (result row + Tables) rather than replacing the formula.
- EU868 sub-band select (Table B.1 rows, labelled with their EC Decision 2017/1483 band numbers 47, 48, 50, 54, 56a, 56b) with e.r.p. check (EIRP − 2.15 dB vs 25 mW / 500 mW), plus
  Custom and "No limit (US915)". Warns when the frequency is outside the chosen sub-band, and when it is outside 137–1020 MHz (SNR/sensitivity tables are SX127x). Polite spectrum access (LBT + AFA) alternative not modelled.
- Defaults: EU868 868.1 MHz, 14 dBm, 2.15 dBi whip, SF9/125 kHz/4/5, 20-byte PHY payload, gateway 5 dBi with 1.5 dB
  feeder, urban n = 3.5 from 100 m, 5 km → 17.97 dB margin.
- Single "Extra losses" term (building entry, foliage, body) to keep the page short.
- Diagram block labels inside their blocks trip the TP overlap check by design (as on the RF link-budget page).

## Sources
- Semtech SX1276/77/78/79 data sheet Rev. 4 (March 2015) — **verified** (PDF text): Tables 12–15, §4.1.1.5–7,
  LDRO 16 ms rule, §2.5.5 RFS_L125/250/500_HF sensitivities.
- ETSI EN 300 220-2 V3.2.1 (2018-06) Table B.1 — **verified** (PDF text): bands 47, 48, 50, 54, 56a (869.7–870 MHz, 5 mW, no duty-cycle requirement), 56b (same band, 25 mW, 1 %).
- Published ToA values 46.336 ms (SF7, 13 B) and 2465.79 ms (SF12, 51 B), quoted by the reviewer from the Semtech LoRa Calculator / TTN airtime calculator — not fetched by the builder; both match the data-sheet formula.
- One-hour observation period for the duty cycle (EN 300 220-1 §5.4) — **from memory**; Part 2 only refers to Part 1.
- SX126x form of the ToA formula used in the Python check — **from memory** (algebraically identical for SF7–12).
- FCC Part 15 dwell-time remark (US915) — from memory; no number is shown on the page.
- Rappaport §4.9.1 log-distance; ITU-R P.525-4 — via the imported RF/FSPL models (checked there).

## Known limits and open items
- Median path loss only; no Okumura–Hata option (other calculators offer it) — would need its own validated model.
- No SX1262 sensitivity table (only SX1276 fetched); no LoRaWAN max-payload-per-DR limits; no 2.4 GHz SX128x SNR table.

## Review history
- Builder harness 2026-11-30: ◎ SF from example sf12-dutycycle rounded the margin 33.2376 up to 33.24 → "Even SF12 leaves only 33.2 dB" error; now rounds down. Solved range in ft unreadable → ft unit dropped.

- Review 2026-11-30: compute accepted pl 300, preamble −20, nf −5, ltx −10 via the API (now §5b errors); EU sub-band
  applied at 915 MHz / 2.44 GHz without a warning; band 56a missing; SF5/SF6 error text imprecise; "10000 km" vs
  "10 000 km"; P_r wrapped over two lines in the drawing and empty space below it.

## Changelog
- 0.1.0 (2026-11-30) — first release: LoRa modulation, time on air, sensitivity, link budget with range / SF solve,
  EU868 duty cycle; margin-vs-distance and ToA-vs-payload graphs; per-SF table; node → gateway diagram.
- 0.1.1 (2026-11-30) — review fixes: range validation in compute, frequency/sub-band and SX127x-range warnings, band
  56a (5 mW, no duty cycle), precise SF5/SF6 text, grouped distances, P_r on one line and a shorter drawing.
