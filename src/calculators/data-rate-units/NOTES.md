# Data Rate Units — design notes

<!-- Read this before changing the calculator. Update it whenever you make a design choice.
     Version: the calculator's `version` in def.ts (SemVer: MAJOR.MINOR.PATCH). -->

**Id:** `unit-conversion/data-rate-units` · **Version:** 0.1.1 · **Files:** `def.ts`, `theory.ts`, `index.ts`, `tests/calc-data-rate-units.test.ts` (no `model.ts`: the shared converter kit is the model; `def.ts` wraps it to add the transfer-time section)

## Purpose and scope
Converts a data rate between bit/s with SI prefixes, B/s with SI prefixes and IEC binary prefixes (Kibit/s …
GiB/s), kept in separate sections. A transfer-time section takes a file size (SI or binary units) and a link
efficiency and gives t = 8D/(ηR) with a graph over file sizes. Baud vs bit/s is explained in the theory only.

## Model and why
Exact ratios: SI prefixes 10^3k, binary prefixes 2^10k, 1 B = 8 bit; all exactly representable.

## Deliberate choices — ask before changing
- Link efficiency is a user input (default 100 %), no invented protocol presets. The examples use only
  well-defined figures: UART 8N1 = 8 of 10 bits (80 %), PCIe 3.0 128b/130b.
- Byte = octet (8 bits).
- Transfer time shown as a primary card right after the SI card, in s/min/h/days; seconds also in a row.
- Warning when the transfer would take more than a year (usually a bit/B or k/M slip).
- Rate 0 is allowed: transfer time ∞ (null), graph hidden, note.
- Diagram ticks spelled out (kbit/s … Tbit/s).

## Sources
- IEC 80000-13:2008 binary prefixes: quoted via NIST SP 811 (2008) reference [5] note (“1 KiB = 2¹⁰ B =
  1024 B”, kibi … exbi) — **verified** in the SP 811 text; the IEC standard itself not fetched.
- SI Brochure 9th ed. (SI prefixes are powers of ten only): from memory.
- 8b/10b = 80 %, 128b/130b, UART 8N1 = 10 bits per byte, baud × log₂M: standard knowledge, **from memory**.

## Known limits and open items
- No Pbit/s, PiB rows; range caps at 10¹⁶ bit/s.
- Transfer time ignores latency, protocol windows and the slower end (stated in theory).

## Self-check (2026-11-30)
- Independent Python vs def.compute: 750 cases incl. transfer time at random sizes/efficiencies, worst 3.3e-16.
- Tests: IEC/SI factors, Python values (50 MiB/s = 419.4304 Mbit/s …), round trip, transfer-time scaling,
  duration text, year warning, error texts, examples, fuzz.
- Mode-switch harness: 4403 actions; low graphs-vanished at 0 bit/s (deliberate) and low “unreadable” file-size boxes after the harness picked extreme units (e.g. 4.7e+9 B) — the user’s own unit choice, kept.
- Browser: all examples drawn, label-overlap check clean on every example, no console errors; phone width and dark mode checked on the energy page (kit layout shared by all).

## Review history
- (none yet)
- Kit review (2026-11-30): range errors printed plain 10-digit limits, no unit on the typed value, doubled brackets (“Mils (thou) (7.9e13)”), a generic message for negative values, and a thin explanation; the summary lower-cased unit names (e.g. `kohm` 2e15, `mil` −1). Fixed in the shared kit with regression tests.

## Changelog
- 0.1.0 (2026-11-30) — first release: data rate in 15 units (SI and IEC prefixes), transfer time with graph.
- 0.1.1 (2026-11-30) — PATCH (shared kit fix): range errors give the value with its unit (“2 × 10⁹ V”), a specific message for negative values and a 3-item explanation; the summary keeps the input row’s label as written.
