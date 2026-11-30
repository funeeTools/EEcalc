# I²S Timing — design notes

<!-- Read this before changing the calculator. Update it whenever you make a design choice.
     Version: the calculator's `version` in def.ts (SemVer: MAJOR.MINOR.PATCH). -->

**Id:** `protocol/i2s-timing` · **Version:** 0.1.1 · **Files:** `model.ts`, `def.ts`, `theory.ts`, `index.ts` (diagram), `tests/calc-i2s-timing.test.ts`

## Purpose and scope
Clocks and timing margins of an I²S (or left/right-justified, TDM) link: SCK from f_s × slot × slots, the MCLK divider and the sample-rate error it causes (with a table of standard rates), setup and hold margins at the receiver from device times and board traces, SCK pulse widths, the UM11732 timing ratios, and the highest sample rate (◎). Not covered: MCLK jitter and its effect on converter SNR (clock-jitter page), PLL/fractional dividers, WS-specific device timings (WS follows the SD rules), signal integrity.

## Model and why
- UM11732 Rev. 3.0: MSB one SCK after WS (§3.1–3.2), receiver latches on the rising edge, t_dtr ≤ 0.8T and t_htr ≥ 0 from the rising edge, t_sr ≤ 0.2T, t_hr ≤ 0, HIGH/LOW ≥ 0.35T (Table 3).
- Margins: setup = T − (t_CK,TX − t_CK,RX + t_dtr + t_SD) − t_su; hold = t_CK,TX − t_CK,RX + t_htr + t_SD − t_h. Falling-edge data-sheet delays are converted with the high time (t_dtr = D·T + t_d,max), as UM11732 note [5] measures from the rising edge.
- SCK traces: role "transmitter is controller" sets t_CK,TX = 0, "receiver is controller" t_CK,RX = 0, a separate controller uses both.
- MCLK divider n = round(MCLK/SCK); actual f_s = MCLK/(n·slot·slots).
- All checks are linear in T → exact f_s,max; each check's own SCK limit is listed.

## Deliberate choices — ask before changing
- The UM11732 ratio checks are shown as a pass/warn group and a note, not a warning or a failed status: modern codecs often need a positive receiver hold (PCM5242: 8 ns) yet work with real margins (builder, 2026-11-30).
- Device presets only from fetched data sheets: PCM1808 as target (t_CKDO −10…40 ns from falling, BCK high/low ≥ 1.5 t_SCKI, computed from MCLK and written back to the disabled field) and as controller (−10…20 ns, 65 ns pulses); the spec's Tables 1/2 devices; PCM5242 receiver (t_DS = t_DH = 8 ns, 16 ns pulses, 24.576 MHz max at 3.3 V). Editing a preset value switches the preset to Custom (`sync`).
- Defaults: 48 kHz, 32-bit slots, 24-bit word, MCLK 12.288 MHz (256 f_s), PCM1808 → PCM5242 clocked by a separate controller, 50/50/80 mm traces at 6.5 ps/mm (typical, not sourced).
- Left/right-justified only move the MSB (0 or slot − word SCK after WS; PCM5102A Figs. 13–14 show I²S and left-justified; right-justified placement is the common definition, **not verified** in a fetched document). WS polarity for LJ/RJ is not drawn.
- TDM is drawn and labelled as one common layout (one-SCK frame-sync pulse, MSB one SCK later); TDM layouts are device-specific and the page says so. The SCK formula is plain arithmetic.
- The receiver latches WS like SD; no separate WS margin is computed. A separate controller's WS output delay is assumed to follow SD's timing (stated in the theory).
- The f_s solve picks SCK = MCLK/n with n = 1 or even (50 % duty), the fastest the timing allows (review 2026-11-30).
- The allowed sample-rate error (default 100 ppm) only colours the divider result and the rate table; it does not fail the timing status.

## Sources
- NXP UM11732 Rev. 3.0 (17 Feb 2022): **verified** (PDF read): §3, §4, Figs. 2–3, Tables 1–3.
- TI PCM1808 SLES177B, PCM5242 SLASE12A §7.8, PCM510xA SLAS859C §9.3.2.2: **verified** (PDFs read).

## Known limits and open items
- No SCK rise-time check (UM11732: ≤ 0.15 T_tr into a target transmitter): no edge-rate input yet.
- Single trace delay per line, no min/max split; no isolators.
- More device presets (MCU I²S peripherals, other codecs) would help once their timing tables are fetched.

## Review history
- (review WC2, 2026-11-30) ◎ sample rate threw 'MCLK slower than the bit clock' when the timing allowed SCK above MCLK (e.g. PCM1808 as controller). The solve now takes the fastest MCLK divider (1 or even) the timing allows; MCLK is named when it limits.
- (review WC2) Right-justified zoom drew the bit before the WS edge as '0'; it is the previous LSB (label logic moved to model.slotBitLabel, tested).
- (review WC2) fs,max example used MCLK/3 (odd divider, not 50 % duty); solve now uses even dividers and the page notes odd ones. Hold warning mentions that a lower SCK helps falling-edge transmitters.
- (builder) Fuzz found non-finite graph values when the SCK limit was extreme; the margin graph now starts at max(0.3 × SCK, top/200) and clamps.

## Changelog
- 0.1.1 (2026-11-30) — review fixes: MCLK-capped even-divider f_s solve, right-justified LSB label, odd-divider note, hold hint, WS assumption stated.
- 0.1.0 (2026-11-30) — first release: I²S/LJ/RJ/TDM clocks, MCLK divider, receiver margins, UM11732 checks, f_s,max solve, two-level timing diagram.
