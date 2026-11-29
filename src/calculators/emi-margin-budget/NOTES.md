# EMI Margin Budget — design notes

<!-- Read this before changing the calculator. Update it whenever you make a design choice.
     Version: the calculator's `version` in def.ts (SemVer: MAJOR.MINOR.PATCH). -->

**Id:** `emc/emi-margin-budget` · **Version:** 0.1.0 · **Files:** `limits.ts`, `model.ts`, `def.ts`, `diagram.ts`, `theory.ts`, `index.ts`, `tests/calc-emi-margin-budget.test.ts`

## Purpose and scope
Turn receiver readings (or predicted levels) at several frequencies into a dB budget against a standard's
limit: transducer and path corrections, detector correction, distance scaling, uncertainty and named
allowances, a design target margin, pass / marginal / fail per row, and the highest reading that still
meets the target. Radiated (CISPR 32, FCC 15.109) and conducted (CISPR 32, CISPR 11 Group 1, FCC 15.107,
CISPR 25 voltage method). Source-side design lives in `conducted-emissions-filter` and
`radiated-emission-estimate`.

`limits.ts` is the shared limit-line module; the two other EMC pages import it. Change it with care.

## Model and why
- Level = V_r + AF (or VDF + attenuator) + cable loss − preamp gain + Δ_det + 20·log10(d/d_ref).
- Margin = limit − level; remaining = margin − U − ΣA; row passes when remaining ≥ target.
- Limits are piecewise log-linear segments; at a boundary the lower limit applies (FCC 15.107 note, CISPR
  table notes); overlapping CISPR 25 bands (TV I / FM, 76–88 MHz) → the lower one.

## Deliberate choices — ask before changing
- Rows outside every limit are shown unjudged (status NOT JUDGED), never a red error.
- No solve-for (builder, 2026-11-28): a budget has one unknown per row; the "max reading" column and the
  primary card give the solved answer for every row instead.
- CISPR 32 at exactly 3 m or 10 m uses its own column (3 m = 10 m + 10 dB, not 10.46); other distances
  scale from the 10 m column (3 m above 1 GHz) at 20 dB/decade; FCC scales from its single distance.
- Uncertainty is a plain guard band the user enters; the CISPR 16-4-2 U_cispr comparison is explained
  in help/theory, not computed, because the U_cispr table values could not be verified.
- Detector handling: a user detector correction (default 0, right for narrowband harmonics); a warning
  when the reading's detector ranks below the limit's (av < qp < pk), and when the correction is negative.
- Radiated limit detector is QP ≤ 1 GHz; above 1 GHz the user picks average or peak.
- AF and LISN factor are separate row keys (`af`, `vdf`) so each port keeps its own values.
- Features from other calculators: named allowances list (unit-to-unit, cable layout, site correlation,
  temperature & ageing), raw vs adjusted margin, reduction needed. Their manual limit entry was replaced
  by the standards' tables.
- Defaults: a realistic 3 m peak pre-compliance scan with typical biconical/log-periodic factors and a
  20 dB preamp; one row marginal.

## Sources
- 47 CFR §15.107, §15.109 — **verified** (law.cornell.edu mirror of eCFR). §15.35 (peak = average + 20 dB
  above 1 GHz) and §15.31(f)(1) (20 dB/decade) — from memory.
- CISPR 32 / CISPR 11 Group 1 / CISPR 22 mains tables — **verified** against the Tekbox pre-compliance
  limit summary (secondary). CISPR 32 radiated — **verified graphically**, TI SSZT671 fig. 3/4.
- CISPR 25:2016 Table 5 broadcast bands, classes 1–5, peak/QP/AV — **verified** against the reproduction in
  Rohde & Schwarz application note 1EE29 (fig. 7); class-5 peaks also in TI SLLA569 table 3.
- CISPR 16-2-1/-2-3/-4-2 and Ott ch. 18 — concepts, from memory.

## Known limits and open items
- CISPR 25 mobile-service bands (CB, VHF, 2 m, 4G …) of Table 5 not included (only class-5 peaks found, in
  TI SLLA569; a site of another calculator was not used as a source). `C25_MOBILE` lists the band edges
  for the warnings;
  CISPR 25 radiated limits not included.
- CISPR 32 FAR (fully anechoic room) rows not included. CISPR 11 Group 2 and Class A > 20 kVA not included. CISPR 32 above-1 GHz peak values from memory.

## Review history
- Review: 0.5 m allowed with a far-field claim; now a warning at every row closer than λ/2π.
- Review: CISPR 25 network is an AN: labels say "LISN / AN"; conducted chain diagram now shows the preamp;
  budget text in the diagram one size larger. CISPR 25 mobile-band rows flagged; FAR rows noted as absent.
- Harness (builder): Test radiated → conducted kept the MHz rows → red "no limit" error. Fixed: separate
  `rows` / `rowsCond` lists, one per test type.
- Harness: peak limit detector with CISPR 32/11/FCC conducted (no peak limit) → error. Fixed: falls back
  to quasi-peak with a warning (`condDet`).
- Harness: deleting the in-band rows of a CISPR 25 budget → red error. Fixed: no row with a limit is a
  NOT JUDGED report with a warning, not an error.
- Harness: distance shown as "500m" (auto SI prefix on unit m) → `suffix: 'm'`.

## Changelog
- 0.1.0 (2026-11-28) — first release: per-frequency dB budget against CISPR 32/11/25 and FCC Part 15 limits.
- 0.1.1 (2026-11-29) — section notes cut to the few that state a convention or a rule across values (style guide §4).
