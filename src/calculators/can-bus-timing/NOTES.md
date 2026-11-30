# CAN Bus Timing — design notes

<!-- Read this before changing the calculator. Update it whenever you make a design choice.
     Version: the calculator's `version` in def.ts (SemVer: MAJOR.MINOR.PATCH). -->

**Id:** `protocol/can-bus-timing` · **Version:** 0.1.1 · **Files:** `model.ts`, `def.ts`, `diagram.ts`, `theory.ts`, `index.ts`, `tests/calc-can-bus-timing.test.ts`

## Purpose and scope
Classical CAN and CAN FD bit timing: find BRP / TSEG1 / TSEG2 / SJW for a target bit rate and sample point (◎ on any register, default), or analyse entered registers (◎ on the bit rate). Checks the arbitration round trip against Prop_Seg, the longest bus, the oscillator-tolerance conditions, and for CAN FD the data phase and transmitter delay compensation. Not covered: CAN XL, bus termination and cabling (rs485/termination pages), stub-length rules, frame timing and bus load.

## Model and why
- Bosch (Hartwich & Bassemir, iCC 1999): tq = BRP/f_CAN; bit = 1 + TSEG1 + TSEG2; Prop_Seg ≥ 2·(node output + bus + node input delay); conditions I = min(PS1,PS2)/(2(13·bit − PS2)), II = SJW/(20·bit); IPT ≤ 2 tq floors PS2; Table 1 minimum ranges.
- CAN FD: ISO 11898-1:2015 conditions 1–5 as printed in Microchip DS70005629C eq. 14-12…14-16 (ISO itself not accessed). Condition 4 uses PS2 of the data bit (`6·DBT − DPHSEG2`); the builder re-derived it from the error-flag sequence (6 data bits − PS2_D, then 7 nominal bits) and it matches.
- T_PROP = 2·(t_loop + t_ext + L·t_cable) (Microchip eq. 14-9; Bosch Fig. 2 for identical nodes). Prop_Seg = ceil(T_PROP/tq) ≥ 1; the rest of TSEG1 is Phase_Seg1 (Microchip's method), capped at 8 tq for the CAN 2.0 ranges where Prop/PS1 are separate registers.
- TDC needed when loop delay > (1 + DTSEG1)·tq_D (Microchip §14.6.3.3); SSP = loop + data SP offset (Hartwich 2013).

## Deliberate choices — ask before changing
- Inputs are TSEG1/TSEG2 (what most controllers store), not Prop/PS1 separately; the split is derived from the bus delay (builder, 2026-11-30).
- Max bus length = Prop_Seg may grow while PS1 ≥ SJW (Microchip: SJW ≤ min(PS1,PS2)), within the Prop range, and while the tolerance conditions with the shrinking PS1 still cover Δf_osc + bit-rate error. The result note names the limiting rule. In the design mode SJW is set to min(max, PS1, PS2) at the current length, so L_max often equals (about) the entered length: those registers cannot take a longer bus without a smaller SJW. That is intended, not a bug.
- Design ranking: bus fits → exact rate → closest SP (sum of nominal and data deviations) → highest Δf → equal BRPs (FD) → smallest BRP. Bosch §7 recommends highest tolerance; Microchip recommends smallest and equal BRPs; SP closeness is put first because users enter a network-wide SP.
- Inexact rates are considered only when no exact prescaler exists, within 1 %; the error is added to the needed tolerance.
- SJW > TSEG2 or > TSEG1 is an input error; SJW > PS1 (after propagation) is a warning + failed check.
- Register ranges: two presets only ("CAN 2.0 minimum", Bosch Table 1; "CAN FD controller", Microchip Tables 14-5/14-6). Other controllers (bxCAN, SJA1000, MCP2515 with BRP 64) were not added because their ranges were not verified; analysis mode accepts any values and warns when outside the preset.
- CAN FD with the CAN 2.0 preset is rejected; the protocol and range selects keep each other consistent.
- Clock tolerance input is per node (ppm or %), default 100 ppm (crystal); defaults 16 MHz, 500 kbit/s, 87.5 %, 40 m, 255 ns loop (MCP2515-class design).
- Harness round-trip flag ◎ BRP from an analysed state is expected (comment in def.ts): the design may choose different registers giving the same rate/SP.
- Graph 1 plots Δf at the entered length and L_max with SJW = PS2 (independent of the entered length), to show the SP trade-off.
- No CiA 601/301 sample-point recommendations are quoted: not accessible (members only); only the "same SP on all nodes" advice from Microchip is used.

## Sources
- Hartwich & Bassemir 1999 (Bosch, via NXP community mirror): **verified** (PDF read): Table 1, Fig. 2, §4 conditions and the 1.58 % / 125 kbit/s / 40 m statement, §5 register encoding/IPT, §7 procedure.
- Hartwich 2013 iCC paper (Bosch site): **verified**: equal tq, Prop_Seg 0 in data phase, TDC/SSP, Table 1 example.
- Microchip DS70005629C §14.6.3 (online HTML, MathML read): **verified**: eq. 14-7…14-16, 255 ns, 5 ns/m, register ranges, 500 k/2 M example (0.78 %).
- ISO 11898-1:2015 / -2:2016: **not accessed**; cited through Microchip. Mutter 2013 (CiA) could not be downloaded.

## Known limits and open items
- Only lumped delays; no stub, asymmetry, ringing or phase-margin (Mutter) analysis.
- Controller presets are few; a "custom ranges" option could be added.
- TDC offset register encoding varies (Microchip: TDCO = DBRP·DTSEG1); the page gives the offset as time and CAN clocks only.

## Review history
- (review WC2, 2026-11-30) Classical condition labels swapped (Bosch example showed I = 2 %, II = 1.59 %). Fixed; test on labels.
- (review WC2) Length-vs-rate graph ignored the 8 tq Prop limit and the tolerance limit (86.5 m vs card 49 m at defaults). Now uses the card's function.
- (review WC2) 'Prop_Seg (needed)' showed the assigned 5 tq at 0 m; renamed 'assigned' with the needed count in the note. Legend now 'Phase 1: 5'.
- (builder) L_max first equalled the entered length whenever SJW = PS1; changed to the tolerance-aware definition and the graph to SJW = PS2.

## Changelog
- 0.1.1 (2026-11-30) — review fixes: condition labels, graph bus-length limit, Prop_Seg needed vs assigned, legend separators.
- 0.1.0 (2026-11-30) — first release: CAN/CAN FD register design and analysis, propagation and tolerance checks, TDC, bit timing diagram.
