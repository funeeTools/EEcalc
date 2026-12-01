# BLE Link Budget — design notes

<!-- Read this before changing the calculator. Update it whenever you make a design choice.
     Version: the calculator's `version` in def.ts (SemVer: MAJOR.MINOR.PATCH). -->

**Id:** `iot/ble-link-budget` · **Version:** 0.1.1 · **Files:** `model.ts`, `def.ts`, `theory.ts`, `diagram.ts`, `index.ts`, `tests/calc-ble-link-budget.test.ts`

## Purpose and scope
Device-to-device Bluetooth LE budget: PHY (1M, 2M, Coded S=2/S=8) and receiver → sensitivity; Tx power, antenna gains,
body/enclosure and wall/floor losses, free-space or indoor path loss → fade margin, range per PHY; solves the range
for a margin or the Tx power for a range. Packet air time per PHY and an air-time throughput ceiling. The general RF
chain (plane earth, polarisation, rain) is the RF link-budget page; margin → outage is the link-margin page; channel
plans and Wi-Fi overlap are the ISM-coexistence page.

## Model and why
- Sensitivity: Core 5.4 Vol 6 Part A Table 4.2 minimums, or typical chip figures (presets); no kT₀B + NF formula,
  because BLE chips publish per-PHY sensitivities directly and the coded PHY's implementation gain varies.
- Air time: Part B §2.1 (uncoded octets at 1 or 2 Mb/s) and §2.2 Table 2.1 (coded: 80 µs + 296 µs at S=8 +
  (8·PDU + 27)·S µs). PDU = 2-byte header + payload + 4-byte MIC when encrypted and payload > 0 (Part B §2.4).
- Throughput ceiling: 8·payload / (T_data + T_IFS + T_empty + T_IFS), T_IFS = 150 µs (Part B §4.1.1).
- Path loss: `pathLoss` imported from `rf-link-budget/model`. Indoor presets = log-distance from d₀ = 1 m with
  n = N/10 from ITU-R P.1238-9 Table 2 at 2.4 GHz (28 residential, 30 office).
- M = P_t + G_t − L_body − L_path − L_x + G_r − P_min; range by Brent on ln d (1 m … 10 000 km); P_t solved directly.

## Deliberate choices — ask before changing
- Brief asked for "−70/−75/−82 dBm at 30.8 % PER, 37-byte payload". Core 5.4 states it as BER per Table 4.1 (0.1 % for
  ≤ 37-byte payloads, 0.064/0.034/0.017 % for longer); the page cites the BER, not a PER figure (builder, 2026-11-30).
- No cable-loss fields (BLE devices rarely have feeders): antenna gains are "net of matching and cable".
- One combined body/enclosure loss for both ends; no default number (0 dB) because no citable value fits all products.
  The wearable example uses 6 dB and −3 dBi antennas as illustrative inputs, not data.
- Custom receiver: one sensitivity for the chosen PHY only; the graph and table then show that PHY alone.
- Part A §3's −20…+20 dBm applies to the maximum setting only; lower settings are legal. Only P_t above +20 dBm or above
  the chosen chip's maximum is flagged (warning, red solved card, red P_t in the drawing), never an error. No chip
  minimum is checked (the nRF52840 brief says −20 dBm, the reviewer recalls −40 dBm in the PS).
- Power class by mW per Table 3.1 (Core 5.4: 1 > 10…100, 1.5 > 2.5…10, 2 > 1…2.5, 3 0.01…1 mW; no overlap in 5.4 —
  older versions let Class 1.5 reach down to 0.01 mW); labelled "if P_t is the maximum setting".
- The range solve searches 1 m … 10 000 km only: below 1 m (far-field reference; wearable-to-pocket links) it fails
  with an explanation saying so. Measure such links.
- Connection-interval throughput left out: packets per connection event are stack-dependent; only the back-to-back
  air-time ceiling is shown and labelled as such.
- Floors not a model input: P.1238 Table 3 values at 2.4 GHz are quoted in the help of "Walls / floors / other".
- P.1238 L(1 m) = 20 log f − 28 is 0.45 dB below exact free space; the page uses exact free space at d₀ (shared model).
- Same "◎ from analysis rounds the margin down to 0.01 dB" pattern as the LoRa page. Distance units m/km only (ft
  gave unreadable solved values on the LoRa page).
- Defaults: nRF52840 receiver, LE 1M, 27-byte payload, 0 dBm, 0 dBi both ends, office P.1238, 20 m → 16.77 dB.
- Example "spec-floor" deliberately shows NO LINK: the spec-minimum receiver through one office floor.
- Diagram block labels inside their blocks trip the TP overlap check by design (as on the LoRa / RF pages).

## Sources
- Bluetooth Core Specification v5.4, Vol 6 Part A §1, §2, §3 Table 3.1, §4.1 Tables 4.1–4.2; Part B §2.1, §2.2
  Table 2.1, §2.4, §4.1.1 — **verified** (bluetooth.com HTML text, fetched 2026-11-30).
- TI CC2652R data sheet SWRS207J (rev. Nov 2023) §8.10/8.11: −105/−100/−97/−91 dBm (S8/S2/1M/2M, BER 1e-3),
  +5 dBm max — **verified** (PDF text).
- Nordic *nRF52840 Product Brief* Version 2.0 (2-page PDF, "Sensitivity — Bluetooth 5: −103 dBm at 125 kbps, −99 dBm
  at 500 kbps, −96 dBm at 1 Mbps, −92 dBm at 2 Mbps"; "Programmable −20 dBm to +8 dBm") — **verified** (PDF text,
  re-checked 2026-11-30). The Product Specification's RADIO electrical table could not be fetched twice; the reviewer
  recalls −95 dBm for 1M there (ideal transmitter) — **unverified**, so the brief's figures stay.
- ITU-R P.1238-9 (2017) §3.1 eq. (1), Table 2 (N at 2.4 GHz), Table 3 (floor loss) — **verified** (PDF text).
- ITU-R P.525 free space — via the imported FSPL model (checked there).

## Known limits and open items
- No published worked air-time example beyond the spec's own min/max durations (44, 2128, 462, 17040 µs), which the
  tests reproduce; values otherwise checked against an independent Python implementation (240 random states).
- P.1238-9 has no "commercial" value at 2.4 GHz, so only residential and office presets. Newer P.1238 revisions
  use a different site-general model (not checked).
- No CTE, no advertising-specific PDU presets, no Wi-Fi interference or duty-cycle effects.

## Review history
- Review 2026-11-30 (WL2), no wrong numbers; fixed: solve pt at d 1 m → −45.8 dBm shown red and "outside −20…+20"
  (now legal); pt 4 / 3.99 dBm classed 2 (now 1.5, mW boundaries); solved P_t above the chip drawn green (now red);
  "(see Notes)" caption; log-distance hid the frequency; ASCII hyphens in results/waterfall; help "5–12 dB" coded
  gain (now 3 / 7–8 dB real chips) and "20–25 dB" (now 21–27 dB). Regression tests in the "review 2026-11-30" block.
- Builder diagram pass 2026-11-30: path-model hint ran through both antennas (moved above the arrow); PHY label hit
  the distance tick (dimension line lowered to y = 176).
- Builder harness 2026-11-30 (5393 actions): f shown as "2.44e+9 Hz" → units cut to MHz/GHz. Kept: integer-payload
  ÷10 edits, range/power solves beyond the field limits (physically impossible), Tx-power jumps when PHY/receiver/
  model change under ◎ P_t (expected), "5.5e+6 m" when a huge distance is typed in metres.

## Changelog
- 0.1.1 (2026-11-30) — review fixes: low P_t no longer flagged, power class by mW, near-field note on the range
  error, red solved P_t in the drawing, failure caption and log-distance frequency in the drawing, typographic minus,
  coded-PHY gain and chip-vs-spec wording.
- 0.1.0 (2026-11-30) — first release: BLE PHY sensitivity (spec / nRF52840 / CC2652R / custom), link budget with
  range or Tx-power solve, indoor P.1238 presets, packet air time and throughput ceiling; margin-vs-distance and
  air-time graphs; per-PHY table; Tx → Rx diagram.
