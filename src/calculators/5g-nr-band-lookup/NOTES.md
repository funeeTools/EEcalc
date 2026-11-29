# 5G NR Band Lookup — design notes

<!-- Read this before changing the calculator. Update it whenever you make a design choice.
     Version: the calculator's `version` in def.ts (SemVer: MAJOR.MINOR.PATCH). -->

**Id:** `rf/5g-nr-band-lookup` · **Version:** 0.1.0 · **Files:** `bands.ts` (generated data), `model.ts`, `def.ts`, `diagram.ts`, `theory.ts`, `index.ts`, `tests/calc-5g-nr-band-lookup.test.ts`

## Purpose and scope
Lookup page (no solve-for): band → UL/DL, duplex, rasters, SS raster, channel bandwidths/N_RB; frequency → every
band containing it + nearest NR-ARFCN/GSCN; NR-ARFCN → F_REF + per-band raster check; GSCN → SS_REF + bands;
list with duplex / FR filters. Channel section: SCS + bandwidth → N_RB, transmission bandwidth, band support.

## Model and why
- **Spec versions:** TS 38.101-1 V20.1.0 (2026-09), TS 38.101-2 V20.1.0 (2026-09), cross-check TS 38.104 V20.1.0
  (2026-09). Downloaded from 3gpp.org/ftp/Specs/archive (38101-1-k10, 38101-2-k10, 38104-k10).
- `bands.ts` is machine-generated from the .docx tables (builder scripts parse_bands.py → gen_ts.py in the
  scratchpad R3/scripts): Table 5.2-1 (79 bands), 5.3.2-1, 5.3.5-1, 5.4.2.3-1…-5, 5.4.3.3-1/-2, n263 tables.
  No row was typed by hand. Footnote superscripts were kept as note numbers.
- Cross-check vs TS 38.104: every FR1/FR2 band range identical (n47 is UE-only, absent from 38.104 as expected);
  ARFCN tables identical apart from 38.104 merging the 10 kHz enhanced raster rows into its table (here kept
  separate from 38.101-1 Table 5.4.2.3-5); SS raster identical except note numbering.
- Formulas: F_REF = F_REF-Offs + ΔF_Global(N − N_REF-Offs) (38.104 §5.4.2.1 Table 5.4.2.1-1); GSCN ↔ SS_REF
  (38.104 Table 5.4.3.1-1, -2; 38.101-1 Table 5.4.3.1-3 for n100; 38.101-2 Table 5.4.3.3-2 n263 formulas).

## Deliberate choices — ask before changing
- Band and bandwidth note texts are short paraphrases (BAND_NOTE_FR1 etc. in model.ts), not spec quotes.
- n46/n96/n102 ARFCN hits only for the listed N_REF (Tables 5.4.2.3-2…4); note-1 "DL only" values are not UL hits.
- Enhanced raster (10 kHz) shown separately; "mandatory" only where the spec column says Yes.
- An SCS/bandwidth pair missing from Table 5.3.2-1 is a warning with N_RB "—", not an error (select switches
  must not turn red).
- Duplex spacing "variable" for bands with note 9 (n91–n94, n109).
- Graph: the global raster F_REF vs NR-ARFCN with the current point (no other numeric curve exists for a lookup).
  The drawing is the spectrum map (UL dashed, DL solid, looked-up band/frequency green, marker red).
- Harness (2026-11-29): no high flags; mediums are non-whole NR-ARFCN / GSCN typed by the harness (core
  integer check) and a log-axis tick overlap (fixed: ticks thinned to ≥ 46 px, kept clear of the caption and edge).

## Sources
- All tables above — **verified** (extracted from the official .docx of the stated versions).
- SS-block pattern cases refer to TS 38.213 §4.1 — not fetched (names only).

## Known limits and open items
- 3 MHz-channel GSCN table and n100 extras are supported in GSCN lookups; frequency → nearest GSCN uses only
  the above-3-MHz table.
- CA / band combinations, V2X (5.3E) and LP-WUS tables are out of scope.

## Review history
- 0.1.0 review (2026-11-29): a band/mode switch kept a stale SCS × bandwidth (n257 120 kHz/400 MHz → n1 warned "not defined") → `sync` snaps to a pair the band (Table 5.3.5-1) or FR (Table 5.3.2-1) has.
- 0.1.0 review: anything ≥ 24.25 GHz counted as FR2, including 100 GHz → FR2 bounded at 71 GHz, note above it.

## Changelog
- 0.1.0 (2026-11-29) — first release: band / frequency / NR-ARFCN / GSCN lookups and filtered band list from
  TS 38.101-1/-2 V20.1.0, spectrum map, raster graph.
