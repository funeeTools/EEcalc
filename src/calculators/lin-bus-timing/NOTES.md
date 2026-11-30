# LIN Bus Timing — design notes

<!-- Read this before changing the calculator. Update it whenever you make a design choice.
     Version: the calculator's `version` in def.ts (SemVer: MAJOR.MINOR.PATCH). -->

**Id:** `protocol/lin-bus-timing` · **Version:** 0.1.1 · **Files:** `model.ts`, `def.ts`, `theory.ts`, `index.ts`, `tests/calc-lin-bus-timing.test.ts` (imports `../uart-baud-rate/frame.ts` and `wave.ts`)

## Purpose and scope
LIN 2.2A / ISO 17987 timing: nominal and maximum frame time, schedule slot (eq. 9–10), clock tolerances
(master, slave with and without synchronisation, slave to slave, break detection, byte sampling) and the bus
RC (C_BUS, R_BUS, τ, longest bus, most slaves). Protected identifier and classic/enhanced checksum as extras.
Not covered: transceiver duty cycles D1–D4 (need waveform thresholds), diagnostics transport layer, wake-up.

## Model and why
- T_Header = 34·T_bit, T_Response = 10(N+1)·T_bit, maxima 1.4× each (eq. 3–8, exact from the spec).
- Slot: T_slot > jitter + T_Frame_Max, solved at equality for slot, bit rate or jitter. The schedule slot is the
  smallest whole number of time-base ticks strictly above the requirement.
- Break: slave threshold 11 local bits vs a 13-bit break and the longest 9-bit dominant run of a byte, at the
  worst master corner: window 9/11(1+m)−1 … 13/11(1−m)−1.
- Byte sampling window: the shared UART receiver model (16×, samples 8–10), which matches Table 6.4/6.5
  (t_EBS 7/16, t_LBS = 10/16 − t_BFS).
- Bus: C_BUS = C_MASTER + n·C_SLAVE + C′·LEN, R_BUS = R_master ∥ n·R_slave, τ = R·C (eq. 13–15); longest bus
  from C_BUS ≤ 10 nF and τ ≤ 5 µs, capped at 40 m; most slaves at this length, ≤ 15 (16 nodes).

## Deliberate choices — ask before changing
- Solve options slot / rate / jitter all sit on eq. 10 at equality, so they round-trip into each other; the
  "longest bus" is a result, not a solve option (it is a maximum, not an inverse of an input).
- Because every option meets eq. 10, there is no "slot too short" state; the spare time and bus load use the
  tick-rounded schedule slot in slot mode and the entered slot otherwise.
- Bit-rate field is 1…20 kbit/s; a slot so long that even 1 kbit/s fits returns 1 kbit/s with a note (a bound,
  so a round trip from there does not return the typed slot — known harness false positive).
- Synchronising slave: the "after sync" tolerance is relative to the master (F_TOL_SYNC), not to nominal.
- Slave-to-slave check uses 2 × the slave tolerance (two slaves at opposite limits) and counts only when
  "Slave-to-slave frames" is on (Table 6.3 applies to such data streams).
- Data hex box is optional and only feeds the checksums; its byte count is not tied to N (a note says so).
- Defaults: 19.2 kbit/s, 8 bytes, 0.1 ms jitter, 5 ms base; master + 4 slaves on 10 m of 100 pF/m.
- The 10.4 kbit/s example uses 10 416.67 bit/s, the 96 µs bit of Table 6.9.

## Sources
- LIN Specification Package Revision 2.2A (31 Dec 2010), fetched as PDF and read as text — **verified**:
  §2.3.1.1 break, §2.3.1.3 PID equations and the §2.8.2 PID table, §2.3.1.5 checksum and Table 2.5 example,
  §2.3.2 eq. 3–8, §2.4.2 eq. 9–10, §6.3 Tables 6.1–6.3 and the 1–20 kbit/s range, §6.4.3 Table 6.4/6.5,
  §6.5.4 Table 6.7 (pull-ups), Tables 6.8/6.9 (bus loads 1 nF/1 kΩ … 10 nF/500 Ω), §6.5.5 eq. 13–15, Table 6.11.
- ISO 17987: not read; cited as the standardised form (from memory).

## Known limits and open items
- Response-space / inter-byte-space split of the 40 % allowance is not modelled (the spec only limits the sum).
- τ checks the rising edge only; D1–D4 duty-cycle checks need V_SUP and the thresholds (open item).
- Event-triggered collision resolution and sporadic frames are not modelled.

## Review history
- Review 1 (2026-11-30): "Lowest bit rate" went below 1 kbit/s (150 ms slot, 1 byte → 504 bit/s; 1 s slot →
  out of range). Now clamped at 1 kbit/s with a note; field min 1 kbit/s matches the limit note.
- Review 1: F_TOL_SL_to_SL always fed the status (synced slave at ±1.5 % showed CHECK). Table 6.3 is for data
  from one slave to another: now behind a "Slave-to-slave frames" toggle (default No).
- Review 1: the drawing ignored bus and clocks (long-bus example looked like the default) and the ×1.4
  response bar was red without a failure. Added bus/clock status lines (red when failing); neutral bars.
- Review 1: break window rewritten exactly in frequency terms (Table 6.1 uses F/F_nom): −15.0 … +21.6 % at
  m = 0.5 % (was ±18 % in bit-time terms). Jitter error wording; shorter symbols for phone width.
- Review 1 (kept): "the bit tolerances are included in the maximum length" is in §2.3.2, now cited as such.

## Changelog
- 0.1.1 (2026-11-30) — review fixes: 1 kbit/s floor for the rate solve, slave-to-slave toggle, exact break window, bus/clock status in the drawing, shorter labels.
- 0.1.0 (2026-11-30) — first release: LIN 2.2A frame/slot timing with slot, bit-rate and jitter solving, clock-tolerance and break checks, bus RC limits, PID and checksums, frame/slot timing diagram.
