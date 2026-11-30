# Ethernet Cable — design notes

<!-- Read this before changing the calculator. Update it whenever you make a design choice.
     Version: the calculator's `version` in def.ts (SemVer: MAJOR.MINOR.PATCH). -->

**Id:** `protocol/ethernet-cable` · **Version:** 0.1.1 · **Files:** `model.ts`, `def.ts`, `theory.ts`, `index.ts`, `tests/calc-ethernet-cable.test.ts`

## Purpose and scope
Checks a twisted-pair Ethernet channel for one PHY (10BASE-T … 10GBASE-T) and one cable category: insertion loss at
a frequency against a budget, 802.3 length, delay and skew, plus the PoE power budget (Types 1–4, 2 or 4 pairs).
Solves the longest cable that meets both a PD power and a loss budget. Not covered: NEXT/alien crosstalk (only as
the 55 m Cat 6 rule), return loss, PoE classification/LLDP, fibre.

## Model and why
- Cat 5e IL = (L/100 + 0.02)(1.967√f + 0.023f + 0.05/√f) + n·0.04√f (802.3bz task-force form of TIA-568-C.2), f in MHz.
- Cat 6 / 6A IL = (L/100)·1.05(1.82√f + 0.0169f + 0.25/√f) + n·0.02√f: 802.3 eq. 55-11 at L = 100, n = 4 (ISO Class E
  extended to 500 MHz); linear length scaling as 55.7.2.1 states. Cat 6 and 6A share it because that is the
  limit 802.3 sets for both; the difference (55 m unscreened Cat 6) is alien crosstalk, carried by the length table.
- PHY limit = Class D 100 m channel (10/100/1000/2.5G/5G) or eq. 55-11 (10G), at 4 connections.
- PoE as 802.3 sizes it: I = P_PSE/V_PSE, R = r·L (pairset) or r·L/2 (4-pair), P_PD = P_PSE − I²R. Gives 12.95 / 25.5 /
  51 W exactly and 71.28 W for Type 4 (quoted as 71.3 W) on the 20 / 12.5 / 6.25 Ω channels; the class-power check
  allows 0.05 W of rounding (PD_SLACK).
- Length solve = min(L_PoE, L_IL, 802.3 length for PHY/cable, 570 ns delay length); the card names the binding limit,
  and the P_PD card shows what arrives at that length (the target is in its note).

## Deliberate choices — ask before changing
- Delay limit 570 ns and skew 50 ns for every PHY: verified for clause 55 only; the page says "assumed for <PHY>" on
  the other PHYs (10BASE-T may allow more, about 1000 ns from the reviewer's memory, unverified).
- 10/100BASE-T limits are taken as the Class D channel, stricter than their own (a note says so).
- The PHY select fills f and the loss budget (top of its band, its 100 m limit); the PSE select fills V, P, pairs and,
  in the length solve, the class PD power as target.
- Cable lengths only in m/ft/km and frequency in MHz/GHz (harness: mil and kHz were unreadable).
- Default: 1000BASE-T + Type 4 90 W on 90 m of unscreened Cat 6 with the 802.3 12.5 Ω channel → 73.1 W at the PD.
- Harness flags reviewed in the def.ts comment (round trips of the min() solve, one ◎ error, typed extremes).

## Sources
- IEEE P802.3an D2.2 (2005) §55.7 (public draft) — **verified**: eq. 55-11, Table 55-11 distances, 570 ns, 50 ns,
  35.9 dB at 250 MHz. The published 802.3 clause 55 was not read (GET program not used); same equation expected.
- G. Zimmerman, IEEE 802.3bz May 2015 "Link Segment Specifications" — **verified**: Class D basis, Cat 5e length-scaled IL.
- TI TPS2373 / TPS23731 data sheets (PoE overview table) via search snippets — **partly verified**: 20/12.5/6.25 Ω,
  PSE 15.4/30/60/90 W at 44/50/50/52 V, PD 13/25.5/51/71.3 W; consistent with the I = P/V arithmetic.
- 802.3 clause 40 (1000BASE-T IL 2.1f^0.529 + 0.4/f) and clause 14 (10BASE-T) — from memory, **not used** on the page.
- AWG resistance from the AWG diameter definition and ρ = 1.7241e-8 Ω·m (IEC 60028 annealed copper).

## Known limits and open items
- Cat 5e above 100 MHz (5GBASE-T to 250 MHz) is an extrapolation of the TIA formula (warned).
- No temperature derating of IL or resistance (presets: 802.3 worst-case channel vs 20 °C copper).
- Per-pairset current limits are implied by P/V, not checked against the class tables.

## Review history
- 0.1.0 af-100m example: 12.95 W at the PD warned "less than 13 W"; Type 4 at 100 m (71.28 W) warned below 71.3 W. Fixed 0.1.1.
- 0.1.0 bt-max-len: length solve returned 139.6 m (arbitrary 30 dB budget), beyond 100 m and 570 ns. Fixed 0.1.1.
- 0.1.0 error advice suggested Type 4 when Type 4 was selected and "four pairs" when four were in use. Fixed 0.1.1.
- 0.1.0 diagram showed P_PD to 3 digits in the solved tone while the card warned. Fixed 0.1.1.

## Changelog
- 0.1.0 (2026-11-30) — first release: insertion loss, length/delay/skew limits, PoE budget and max-length solve.
- 0.1.1 (2026-11-30) — review fixes: Type 1 PD power 12.95 W and 0.05 W slack, length solve capped by the 802.3 length and 570 ns delay with the binding limit named, delay limit marked as clause 55's, settings-aware error advice, P_PD to 4 digits with the card's tone.
