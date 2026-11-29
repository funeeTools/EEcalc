# 2.4 GHz ISM Coexistence — design notes

<!-- Read this before changing the calculator. Update it whenever you make a design choice.
     Version: the calculator's `version` in def.ts (SemVer: MAJOR.MINOR.PATCH). -->

**Id:** `rf/ism-coexistence` · **Version:** 0.1.0 · **Files:** `model.ts`, `def.ts`, `diagram.ts`, `theory.ts`, `index.ts`, `tests/calc-ism-coexistence.test.ts`

## Purpose and scope
Lay the 2.4 GHz channel plans of Wi-Fi (b/g/n/ax, 20/22/40 MHz), Bluetooth Classic, BLE and 802.15.4 over each other:
overlaps, gaps, mask level of each transmitter inside the others’ channels, which 802.15.4 and BLE channels are clear,
and a simple hop-collision estimate. Not covered: power/distance/receiver selectivity (IEEE 802.15.2 models), 5 GHz
UNII (BLE/802.15.4 do not operate there), 868/915 MHz plans (not sourced cleanly in this round).

## Model and why
- Occupied width: DSSS 22 MHz; OFDM = 0 dBr width of the mask (18 MHz for 20 MHz, 38 MHz for 40 MHz); 802.15.4 and BLE
  2 MHz; BR/EDR 1 MHz. Overlap: |Δf| < (w₁+w₂)/2. The 20 MHz nominal width was tried first and wrongly flagged BLE 37
  as inside Wi-Fi 1 (2402 vs 2412 MHz), so the mask’s 0 dBr width is used (builder, 2026-11-29).
- Verdict per channel: overlap (fail) / near (no overlap but another mask above −A_min in the channel) / clear (pass).
  Mask read at the victim-band point nearest the interferer, band taken as open (+1e-6 MHz) so a mask step exactly at
  the edge (the 802.11b step at 11 MHz) does not count — needed to reproduce 802.15.4-2006 Fig. E.1 (15/20/25/26 clear
  of 802.11b 1/6/11).
- Hop estimate: P = (1/N) Σ [1 − (1−a)^m_k], uniform hopping, independent Wi-Fi airtime a per network. Labelled as a
  first look. The other calculator’s capture model 1 − (ΔP−3)/20 and its 2/(N₁+N₂) shared fraction were not copied
  (unsourced; the latter is inconsistent with its own channel plan).

## Deliberate choices — ask before changing
- No solve-for (an analysis page). Default rejection A_min = 20 dB (OFDM mask at ±11 MHz).
- Default Zigbee channel 25 (clear of Wi-Fi 1/6/11 and of BLE advertising); channel 15 is a separate example because
  it sits 1 MHz from BLE advertising 38.
- 40 MHz placed past the band edge (40+ on ch ≥ 10) is a warning, not an error (a select switch must not give red).
- Wi-Fi modes: DSSS, 802.11g 20 MHz, n/ax 20 MHz, n/ax 40± (reviewer, 2026-11-29: g and n/ax floors differ).
- Bluetooth masks are absolute (dBm) in the spec; drawn relative to a 0 dBm transmitter (said in notes).

## Sources
- IEEE Std 802.15.4-2006 (PDF fetched, text extracted): §6.1.2.1 channel formula, §6.5.3.1 Table 25 mask, Annex E
  Fig. E.1 (802.11b 1/6/11 = 2412/2437/2462, 1/7/13 EU = 2412/2442/2472, 22 MHz), Table E.1 (802.11b mask −30/−50 dBr),
  Table E.2 (802.15.1 mask), E.4.1.4 receiver bandwidths — **verified**.
- Bluetooth Core 5.4 HTML (bluetooth.com): Vol 2 Part A §2 Table 2.1 and §3.1.2.1 Table 3.2; Vol 6 Part A §2 and
  §3.2.2 Table 3.2 (LE 1M: −20 dBm at 2 MHz, −30 dBm ≥ 3 MHz); Vol 6 Part B §1.4.1 Table 1.3 — **verified**.
- IEEE 802.11 channel formula 2407 + 5n: consistent with every 802.11b centre in Fig. E.1; **channel 14 = 2484 MHz
  (DSSS only) from secondary sources**. OFDM 20 MHz mask: 0 dBr width 18 MHz, −20 dBr at 11, −28 dBr at 20 MHz confirmed
  by an IEEE 802.11 WG text (search excerpt); ±9 MHz and −40 dBr at 30 MHz from memory. **HT 40 MHz mask corners
  (±19/±21/±40/±60 MHz) from memory, unverified** — the full 802.11 standard is behind IEEE login.
- Independent Python reference (R5/py/ism_ref.py), 80 random plans: 15.4 verdict rows, BLE/BT counts and hop
  probabilities identical (|ΔP| ≤ 1e-15).

## Known limits and open items
- Verify the 802.11 OFDM/HT masks and channel 14 against IEEE 802.11-2020 when access is available.
- Regional channel availability (US 1–11, EU 1–13, JP 14) only noted generically.
- LE 2M PHY mask (4/5/6 MHz offsets) not drawn; LE 1M used.

## Review history
- Builder self-check: occupied width 20 → 18 MHz (BLE 37 false overlap); mask step at the victim edge (Fig. E.1 failed);
  BLE adv 38 hint said “Wi-Fi 2–5” even when the overlapper was the 802.15.4 channel.
- Harness: duplicated Wi-Fi channel labels overlapped (⧉ copy, 40− on ch 3 = centre of ch 1) → coinciding labels merged (“1 / 3−”). Final run: only typed non-integer channel errors.
- Graph: x in MHz showed “kMHz” → axis in Hz; masks extended at their last level across the whole band → drawn only over the span the standard defines.

- Review (2026-11-29): one OFDM mask with a −40 dBr floor was labelled g/n/ax → split into 802.11g (−40 dBr) and n/ax
  20 MHz (−45 dBr at ±30 MHz); HT40 floor −45 dBr at ±60 MHz (reviewer’s values, secondary, not checked against the
  standard; the max(−45 dBr, −53 dBm/MHz) absolute floor not modelled); unused BR/EDR mask (0 dBr to ±0.5 MHz, spec says
  −20 dBc) removed; adv-38 hint (“Wi-Fi 2–5 covers it”) was wrong for DSSS → removed; channel 14 warning says Japan-only;
  channel-14 trapezoid ran off the drawing → clipped at the edges.

## Changelog
- 0.1.0 (2026-11-29) — first release: 2.4 GHz Wi-Fi/BT/BLE/802.15.4 channel overlap, masks, clear-channel recommendations, hop estimate.
