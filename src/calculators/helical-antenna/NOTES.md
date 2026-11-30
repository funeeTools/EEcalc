# Helical Antenna — design notes

<!-- Read this before changing the calculator. Update it whenever you make a design choice.
     Version: the calculator's `version` in def.ts (SemVer: MAJOR.MINOR.PATCH). -->

**Id:** `antenna/helical-antenna` · **Version:** 0.1.1 · **Files:** `model.ts`, `def.ts`, `diagram.ts`, `theory.ts`, `index.ts`, `tests/calc-helical-antenna.test.ts`

## Purpose and scope
Axial-mode helix over a ground plane: gain by three models, Kraus beamwidth, input resistance and axial ratio, geometry (C/λ, S/λ, pitch, axial and conductor length, minimum ground plane), validity checks, and the number of turns for a target gain. The normal-mode helix is not covered (no source fetched for it).

## Model and why
- Kraus: D = 15 C²NS, HPBW = 52°/(C√(NS)), R = 140C (axial feed), AR = (2N+1)/2N, valid 3/4 < C/λ < 4/3, 12°–14°, N > 3.
- King & Wong (1980) measured-peak-gain fit G = 8.3 (πD/λp)^(√(N+2)−1)(NS/λp)^0.8 [tan12.5°/tanα]^(√N/2), evaluated with λp = λ (note on the page when C is far from ≈1.1λ). Default model, because it is fitted to measurements.
- Emerson (1995) NEC-2 maximum realisable gain 10.25 + 1.22L − 0.0726L² dBi, 2 ≤ L ≤ 7 (S = 0.24λ, best radius). Shown as "best possible for this length"; outside its range the comparison row is "—" and, if Emerson is the selected model, the gain shown is King & Wong's with a warning (harness: a model switch must not give a red error).
- Turns for a target gain: `invert` (log scan 1–200 turns, Brent) on the selected model; when King & Wong is not monotonic in N (C < λ) the root nearest the entered N. ◎ N with a target the model cannot reach (e.g. a King & Wong value left over in Emerson mode) pulls the target into the reachable range first (like the dipole page).
- Builder's Python (scratch): 60 analysis + 60 solve points agree to 1.6e-15; round trips to 1e-6.

## Deliberate choices — ask before changing
- No FNBW (115°/(C√NS)) and no peripheral-feed resistance (150/√C): only seen in secondary sources/memory, not verified, so left out. (builder, 2026-11-30)
- Wong & King's 1982 beamwidth formula is not used: its constant K_B could not be verified.
- Gain = directivity (losses small); matching loss not included (note).
- Changing the gain model returns to analysis (a target means a different helix in another model).
- Turns are not integer: the solved N is shown with "build ⌈N⌉".
- Errors (not warnings) far outside the axial mode: C/λ outside 0.5–2 or pitch outside 5°–30°. There the formulas mean nothing and King & Wong's power law runs to hundreds of dBi (harness found 162 dBi). Warnings stay at Kraus's 3/4–4/3 and 12°–14°. (builder, 2026-11-30)
- Ground plane: warning below λ/2 (Emerson: λ/2 square nearly as good as infinite).
- Notes when Kraus exceeds King & Wong by > 1.5 dB and when King & Wong exceeds Emerson's maximum by > 1 dB.
- Defaults: 2.4 GHz, D = 40 mm (C ≈ λ), S = 29 mm (13°), 10 turns, 100 mm ground plane — a common Wi-Fi helix.

## Sources
- Kraus formulas and King & Wong's equation: **verified only through a secondary source**, Ghoreishian, M.S. thesis, Virginia Tech 1999, eqs. 2.8–2.13 (PDF fetched). King & Wong's paper itself (IEEE TAP-28, 1980) was **not** accessible.
- Thesis §4.2.1 quotes King & Wong as 14.3 dB for N = 10, α = 12°, C = 1.15λ; its own eq. 2.9 gives 14.08 dB for those inputs (confirmed by the reviewer's Python), so the 14.3 is a slip or a figure reading. The test checks 14.081 dB.
- Emerson's fit, range and remarks: **verified** on his NRAO web copy of the article (cv.nrao.edu/~demerson/cs/helix.htm). It states no accuracy figure.
- Balanis §10.3.1, Kraus & Marhefka ch. 8: cited from memory.

## Known limits and open items
- Check King & Wong against the original paper (exponent √N/2).
- Emerson's optimum-radius fit (Rmax) is not used: its units are not stated on the page.
- King & Wong can exceed Emerson's modelled maximum by ~2 dB for long helices (e.g. 21 turns at 435 MHz); both are shown.

## Review history
- Builder's harness 2026-11-30: model switch to Emerson at 0.93λ gave a red error (now King & Wong + warning); ◎ N after that gave "cannot reach" (target now pulled into range); round trip N 4 → 1.66 (nearest root now); gain 162 dBi from a 60 m helix (axial-mode limits now errors); diagram S label overlapping the ground-plane label and clipped at 90° pitch (moved).
- Reviewer 2026-11-30: the "S = … · α = …" label was drawn across the ground-plane bar in 4 of 5 examples (now starts right of the bar; regression test).

## Changelog
- 0.1.0 (2026-11-30) — first release: Kraus / King & Wong / Emerson gain, Kraus HPBW, R, AR, validity checks, turns for a target gain, side-view drawing.
- 0.1.1 (2026-11-30) — review fixes: S/α label clear of the ground plane; King & Wong thesis example stated as 14.08 dB.
