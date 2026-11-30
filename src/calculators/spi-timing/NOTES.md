# SPI Timing — design notes

<!-- Read this before changing the calculator. Update it whenever you make a design choice.
     Version: the calculator's `version` in def.ts (SemVer: MAJOR.MINOR.PATCH). -->

**Id:** `protocol/spi-timing` · **Version:** 0.1.1 · **Files:** `model.ts`, `def.ts`, `theory.ts`, `index.ts` (diagram), `tests/calc-spi-timing.test.ts`

## Purpose and scope
Edge timing of a 4-wire SPI link from data-sheet times and the board: maximum SCLK (◎, default), longest trace at a given SCLK (◎), or setup/hold margins at a given SCLK (analysis). All four CPOL/CPHA modes with any duty cycle, standard (opposite-edge) or delayed-capture sampling, isolators, RC loading, daisy chains, CS lead/lag/idle, frame time, throughput and the longest chain for a frame-rate target. Not covered: transmission-line effects, termination, crosstalk, QSPI/DDR modes, CS-to-SCLK requirements of the slave other than the CPHA-0 first bit.

## Model and why
- Edges from the ATmega8A Table 23-2 (modes 0/3 launch on falling and sample on rising, 1/2 the reverse); launch → sample = low phase (modes 0, 3) or high phase (modes 1, 2); delayed capture = one full period.
- Read loop t_loop = t_CK + 2·(t_line + t_iso + t_RC) + t_V (TI SBAS707B delay budget, AN4375 eq. 2). MISO setup = t_s − t_loop,max − t_su,M; hold = (T − t_s) + t_loop,min − t_h,M with t_OH.
- MOSI: SCLK and MOSI delays cancel (routed together); setup = kT − t_V,MOSI − t_su,S, hold = (1−k)T + t_H,MOSI − t_h,S.
- Chain hop: slave-to-slave on the same edges plus the hop trace and RC; SCLK assumed simultaneous at all devices.
- t_RC = ln2·R_o·C_L for extra load only (data-sheet delays already include their test load); edge time 2.2·R_o·C_L with a warning when it exceeds the shorter SCLK phase.
- All margins are linear in T, so f_max and L_max are exact closed forms (no iteration); the Results tab lists each check's own f limit.

## Deliberate choices — ask before changing
- Other calculators model SPI speed as an RC edge from "drive strength" (V/I as a resistance, f_max = 1/(4.4τ)). Not adopted: a CMOS driver is not a current source and the loop delay, not the edge, usually limits SPI. The RC delay is kept as an optional extra-load term with a real output resistance (builder, 2026-11-30).
- Delayed capture changes only the MISO path (the master samples later); MOSI stays half-period. AN4375 treats its output side as a full period too (its eSPI timing is referenced to an internal clock); the AN4375 example therefore reproduces only T_in = 10 ns → 100 MHz, while this page's MOSI check gives 53 MHz for the same parts. Documented in the test.
- Defaults are AN4375's verified numbers (P1022 master, AT25DF641 flash) on a 100 mm, 6.5 ps/mm trace, mode 0, standard sampling → 44.25 MHz limited by MISO setup. The trace delay 6.5 ps/mm is a typical value (help text), not from a cited source.
- CS lead/lag/idle defaults (20/20/50 ns) and the 25 Ω driver resistance are illustrative, not from a data sheet.
- CPHA-0 first-bit check needs the optional CS-to-output time; skipped when blank.
- Margins below 1 fs are snapped to 0 so a solved limit shows "0 ns", not −1e-24 s.

## Sources
- Microchip ATmega8A data sheet §23.4 Table 23-2: **verified** (online page read).
- TI ADS891xB data sheet SBAS707B "Timing Considerations": **verified in text** (equations are images; the terms and the half-period rule were read).
- NXP AN4375 Rev. 1 §2 eq. 1–6 and Tables 1–2 (P1022, AT25DF641): **verified** (PDF read).
- First-bit behaviour for CPHA = 0 (data on the line when CS falls): from the data-sheet figures / common knowledge, **not verified in text**.
- ADI AN-1248 and Motorola/NXP SPI block guides: could not be downloaded; not used.

## Known limits and open items
- No min/max split for trace and isolator delays (one value each); no SCLK skew along a daisy chain; no slave CS setup/hold/deselect checks beyond lead/lag/idle as entered.
- Could add presets for common flash/ADC parts once their data sheets are fetched.

## Review history
- (review WC2, 2026-11-30) First-bit margin counted the RC delay once and left out t_CK; now t_CK + t_CSV + 2·(trace + isolator + RC) + setup.
- (review WC2) The AN4375 example was titled as if it reproduced 100 MHz; the label now says it gives 53 MHz on purpose (write path half period).
- (builder) Margin graph started at 0 Hz, so the huge low-frequency margins hid the crossing; now starts at 0.3 × min(f, f_max).

## Changelog
- 0.1.1 (2026-11-30) — review fixes: first-bit margin, AN4375 example label.
- 0.1.0 (2026-11-30) — first release: SPI loop timing, f_max / trace-length solves, margins, frame time and daisy chains, timing diagram.
