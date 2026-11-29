# 5G NR Link Budget — design notes

<!-- Read this before changing the calculator. Update it whenever you make a design choice.
     Version: the calculator's `version` in def.ts (SemVer: MAJOR.MINOR.PATCH). -->

**Id:** `rf/5g-nr-link-budget` · **Version:** 0.1.0 · **Files:** `model.ts`, `def.ts`, `diagram.ts`, `theory.ts`, `index.ts`, `tests/calc-5g-nr-link-budget.test.ts`

## Purpose and scope
Cell-edge NR budget: SCS + bandwidth → N_RB → occupied bandwidth and noise; gNB/UE power, gains, losses;
TR 38.901 path loss (UMa, UMi-Street Canyon, RMa, InH-Office; LOS/NLOS); shadow margin for an edge reliability;
interference margin → SINR, MAPL, TS 38.306 peak rate and a Shannon-bound throughput estimate. Solves the cell
radius for a target SINR. Generic budgets live on `rf/rf-link-budget`; N_RB tables are shared with the band lookup.

## Model and why
- Path loss: TR 38.901 V19.5.0 (2026-09) Table 7.4.1-1, non-optional formulas, σ_SF from the table; breakpoints
  with c = 3.0e8 (table notes 1 and 5), h_E = 1 m. NLOS = max(LOS, NLOS′). Extracted from the .docx (OMML) and
  checked term by term.
- N_RB: TS 38.101-1/-2 V20.1.0 Table 5.3.2-1 (imported from the band-lookup `bands.ts`).
- Peak: TS 38.306 V19.4.0 §4.1.2 (R_max 948/1024, OH 0.14/0.18/0.08/0.10 verified in the text; the equation itself
  is a MathType image in the .docx, its form is the standard one and reproduces the quoted 2.337 Gbit/s).
- Estimate: per-RE efficiency min(α log₂(1+SINR), η_max), 0 below −10 dB; α 0.6 DL / 0.4 UL and SINR_MIN −10 dB
  from TR 36.942 V19.0.0 Table A.1 (verified; Table A.2 reproduced in the tests). **Departure:** η_max defaults to
  the NR peak Q_m·R_max, not the table's LTE Thru_MAX (4.4 DL / 2.0 UL bit/s/Hz); the latter is an option (`cap`).
- Radius: Brent on ln d over 1 m … 50 km (loss is monotone in every scenario).

## Deliberate choices — ask before changing
- The `sinr` field doubles as result (analysis) and target (radius solve). MAPL is quoted for the target in a
  radius solve and for SINR_min = −10 dB in analysis (a value left in the box from an earlier mode must not move it;
  the harness caught that as an unstable result before release).
- An SCS/bandwidth pair the FR lacks is snapped by `sync` (keep the bandwidth, nearest SCS in octaves; else keep
  the SCS) so select switches and FR changes never turn red; on a change of frequency range the pair last used in
  that range is restored (`numMem`). The FR1/FR2 gap (7.125–24.25 GHz) is a typed-input error.
- Direction switch sets α to the TR 36.942 baseline (0.6 DL / 0.4 UL); scenario switch sets the reference h_BS
  (25/10/35/3 m), keeps h_UT and d in range, and returns a radius solve to analysis.
- Outside TR 38.901 validity the page extrapolates and warns (no error); UMa with h_UT ≥ 13 m keeps h_E = 1 m (warned).
- Power spread over all N_RB (no UL PRB allocation input); TDD split, LOS probability, O2I model and blockage are
  user inputs or left out (penetration loss as dB) — "more than a sensible amount" for one page.
- Defaults: n78 3.5 GHz UMa NLOS, 30 kHz × 100 MHz, 49 dBm, 17 dBi, UE NF 7 dB, 500 m, 90 % edge, 3 dB M_I → 8.4 dB.
- Harness (2026-11-29): after the MAPL fix no high flags; mediums are typed extremes (gNB height 1 m below the
  UE, SINR target ±1000 dB, power at min in a radius solve) giving honest errors.

## Sources
- TR 38.901 V19.5.0, TS 38.101-1/-2 V20.1.0, TS 38.306 V19.4.0, TR 36.942 V19.0.0 — verified against the downloaded
  documents (except the 38.306 equation image, see above).

## Known limits and open items
- RMa LOS has a ~0.007 dB step at d_BP inherent to the table (PL1(d_BP) vs PL1(d_3D)).
- Optional NLOS formulas, InF/SMa scenarios and the stochastic h_E are not offered.

## Review history
- 0.1.0 review (2026-11-29): RMa LOS σ_SF steps 4 → 6 dB at d_BP; a target inside the 2.6 dB SINR jump returned d = d_BP marked solved with SINR ≠ target (700 MHz, 35 m, 57.92 dB) → detected, reported as an error naming the step.
- 0.1.0 review: method cited TR 36.942 Table A.1 but capped at Q_m·R_max → departure stated in method/theory/NOTES, Thru_MAX offered as an option.
- 0.1.0 review: h_UT ≤ 1 m collapsed d′_BP to 0 silently → specific warning; SINR targets printed unrounded → rounded (messages and ◎); FR2 → FR1 → FR2 lost 120 kHz × 400 MHz → remembered per FR.

## Changelog
- 0.1.0 (2026-11-29) — first release: NR numerology noise, TR 38.901 path loss, shadow/interference margins,
  edge SINR, MAPL, 38.306 peak and Shannon estimate, cell radius solve, SINR/throughput graphs, geometry drawing.
