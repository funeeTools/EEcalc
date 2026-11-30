# Modbus Frame Timing — design notes

<!-- Read this before changing the calculator. Update it whenever you make a design choice.
     Version: the calculator's `version` in def.ts (SemVer: MAJOR.MINOR.PATCH). -->

**Id:** `protocol/modbus-frame-timing` · **Version:** 0.1.1 · **Files:** `model.ts`, `def.ts`, `theory.ts`, `index.ts`, `tests/calc-modbus-frame-timing.test.ts` (imports `../uart-baud-rate/frame.ts` and `wave.ts`)

## Purpose and scope
Modbus serial line (RTU and ASCII) timing: character time, t1.5/t3.5 (fixed above 19200 Bd), request and reply
length for function codes 01–06, 15, 16, transaction and polling-cycle time, throughput, inter-character pause
check, and a CRC-16 / LRC check of a typed frame. Not covered: Modbus TCP, RS-485 electrical design
(see rs485-termination), exception handling and retries.

## Model and why
- Character: RTU 11 bits (8 data + parity + 1 stop, or no parity + 2 stop); ASCII 10 bits; "none, 1 stop" is
  offered as a non-standard option with a warning. Built on the shared `frame.ts` character model.
- t1.5 = 1.5·T_char, t3.5 = 3.5·T_char; above 19200 Bd 750 µs / 1.75 ms when the toggle is on (spec "should").
- Frames: RTU = PDU + 3 bytes; ASCII = 2·(PDU + 2) + 3 characters; pauses add (n − 1)·t_pause.
- Transaction = request + max(response delay, t3.5) + reply + max(gap, t3.5); cycle = n transactions.
- Lowest baud for a cycle: `invert` (log scan + Brent) on the one forward model; the cycle falls monotonically
  with baud rate but drops in a step just above 19200 Bd (fixed t3.5). A target inside the step returns
  19200·(1 + 1e−9) Bd with a note (round trip from there is a known false positive, commented in def.ts).

## Deliberate choices — ask before changing
- RTU response delays and gaps below t3.5 are raised to t3.5 with a note/warning: a slave cannot see the end
  of a request sooner, and a shorter gap merges frames.
- Function select clamps the quantity to the new function's maximum (§5a: no error after a setting switch).
- FC05/06 ignore the quantity (always one item); the quantity row is hidden for them.
- Frame check: a typed frame whose CRC over all bytes is 0 (≥ 4 bytes) is reported valid; otherwise the CRC
  to append is shown. ASCII: bytes summing to 0 mod 256 are valid. ASCII frames may be pasted with ':'.
- Defaults: RTU 19200 8E1 (the spec's default), FC03 × 10 registers, 5 ms slave delay, 4 slaves.

## Sources
- Modbus over Serial Line V1.02 (20 Dec 2006), fetched PDF read as text — **verified**: §2.4 time-outs and
  turnaround, §2.5.1 RTU 11-bit format, §2.5.1.1 t1.5/t3.5 and fixed values, §2.5.2 ASCII format and 1 s rule,
  §6.2.1 LRC, §6.2.2 CRC (0xFFFF, 0xA001, low byte first), baud-rate requirement (9600/19200, 19200 default).
- Modbus Application Protocol V1.1b (PDF text) — **verified**: §4.1 PDU ≤ 253 bytes, §6.1–6.6, 6.11, 6.12
  field sizes and quantity limits. V1.1b3 assumed identical for these functions (from memory).
- CRC-16/MODBUS check value 0x4B37 for "123456789" (CRC catalogue) — from memory, reproduced by the Python.

## Known limits and open items
- Exception replies (5 bytes) are mentioned, not modelled; FC 23 (read/write) and file records left out.
- Response time-out suggestion not computed (the spec gives only typical values).

## Review history
- Review 1 (2026-11-30): t3.5 spans lost their labels above 19200 Bd and the ASCII delay span was unlabelled.
  Short silent intervals now get a minimum drawn width (≈ not to scale) so the labels fit.
- Review 1: "Pause between characters" and "Fixed timers above 19200 Bd" wrapped at phone width → "Pause in a
  frame", "Fixed t1.5/t3.5".

## Changelog
- 0.1.1 (2026-11-30) — review fixes: silent-interval labels in the drawing, shorter labels.
- 0.1.0 (2026-11-30) — first release: RTU/ASCII character and silent-interval timing, frame sizes for FC 01–06/15/16, transaction and polling cycle with lowest-baud solve, CRC/LRC check, request/response timeline.
