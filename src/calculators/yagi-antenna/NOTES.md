# Yagi Antenna — design notes

<!-- Read this before changing the calculator. Update it whenever you make a design choice.
     Version: the calculator's `version` in def.ts (SemVer: MAJOR.MINOR.PATCH). -->

**Id:** `antenna/yagi-antenna` · **Version:** 0.1.1 · **Files:** `model.ts`, `def.ts`, `diagram.ts`, `theory.ts`, `index.ts`, `tests/calc-yagi-antenna.test.ts`

## Purpose and scope
Physical dimensions of one of the six gain-optimised Yagis of NBS TN 688 (0.4–4.2λ booms, 7.1–14.2 dBd) for a frequency, element diameter and boom diameter. Picks a design by target gain if asked. No feed impedance, pattern or bandwidth (would need a moment-method solver); stacking not modelled.

## Model and why
- TN 688 Table 1 (verified against the scanned table, all 6 columns): director/reflector lengths at d/λ = 0.0085, spacings, gains in dBd.
- TN 688 Sec. 4 procedure, done exactly: Table 1 points placed on the Fig. 9 curve, first director = curve value at the user's d/λ, other directors stepped down the curve by the same **paper arc length** as between their Table 1 points ("with a pair of dividers"); reflector from its curve; Fig. 10 boom correction added to every parasitic element. The arc length uses the printed figure's aspect (1 decade = 0.09907λ on paper, measured on the scan).
- **Fig. 9 and Fig. 10 were digitised by the builder** (2026-11-30) from a 400-dpi `pdftoppm` render of NIST's PDF: stroke centre row by row, tick calibration (residual 0.0002λ / 0.002 decade), scan skew (0.1–0.15°) corrected, gaps under data circles bridged linearly, 9-point moving average; curves end where drawn (just before their label circles). Estimated accuracy ±0.0005λ (stroke width). Scripts in the builder's scratch folder, not in the repo.
- Validation: TN example 1 (0.8λ, 50.1 MHz) reproduced to 0.001λ (cut lengths 0.4470/0.4439/0.4470, R 0.4897 vs TN 0.447/0.443/0.447/0.490); example 2 (4.2λ, 827 MHz) to 0.0012λ (D8–13 0.4036 vs 0.403; R 0.4988 vs 0.499). Table 1 recovered at d/λ = 0.0085 within 0.0016λ (except the 0.4λ director, below).
- Driven element: TN gives no length (λ/2 folded dipole, matched). The page shows the straight-dipole free-space resonance (dipole page's induced-EMF model) labelled "start length, trim".

## Deliberate choices — ask before changing
- **Curve B/C swap (builder, 2026-11-30):** Table 1's design-curve row says 0.8/1.2/3.2λ → B and 2.2λ → C; the Fig. 9 legend says the reverse. The legend is used: Table 1 lengths at 0.0085 sit on the legend's curves (B 0.432 = 2.2λ D1; C 0.429 = 0.8λ D1) and worked example 1 (0.442λ at d/λ 0.0042) only matches curve C. Shown on the page (Design curve row + theory).
- **0.4λ design follows curve A** (0.4425λ at 0.0085) although Table 1 lists 0.424λ; the procedure says so. A warning tells the user. (builder; flag for the user)
- Designs end where the curves end: a director may run at most 0.002λ (paper metric) past the drawn end (warning); beyond that a §5b error gives the largest usable element diameter. This limits 2.2λ/3.2λ designs to d/λ ≲ 0.0095 and 4.2λ to ≲ 0.0135 — TN 688 says its data are valid only "within the limits shown".
- **Switching the design or the boom type never gives a red error** (§5a): elements too thick for the newly chosen design are thinned to just under the largest diameter its curve accepts; a metal boom too thick for Fig. 10 is thinned to D/λ = 0.04. "Shortest one for a target gain" picks the shortest design that reaches the gain *and* accepts the elements. Typed values still give §5b errors. (builder, harness 2026-11-30)
- Boom options: metal (Fig. 10) or non-conducting/insulated (no correction; TN measured on plexiglass). Insulated-through-metal is not covered by TN 688 — said in a note, no invented factor.
- Curve E (1.25λ, 3 directors at 0.35λ) is not offered: Table 1 has no lengths for it.
- Measured beamwidths/F-B only where the TN text states them (0.4λ: 57°/72°, 8 dB; 0.8λ: 48°/56°, 15 dB); other designs show none (figures only).
- dBi = dBd + 2.16 shown as a note (TN 688's own conversion, Sec. 2; reviewer 2026-11-30); TN gains are over a dipole at the same height (3λ above ground).
- No solve-for: the designs are a discrete table; "Shortest one for a target gain" is the inverse.
- Defaults: 2 m band (144.3 MHz) 5-element, 6 mm rods, 20 mm metal boom — a common home-built Yagi.

## Sources
- P. P. Viezbicke, NBS TN 688 (1976), NIST PDF — **verified** (fetched; Table 1, Figs. 9/10, Sec. 4, both examples, text on patterns).
- Balanis §10.3.3 (reproduces TN 688) — from memory, cited only. Thiele 1969 — cited for MoM, not opened.

## Known limits and open items
- Digitised curves ±0.0005λ; TN reading in its examples is ±0.001λ.
- Ask the user about the 0.4λ inconsistency (follow curve A, or Table 1 shifted along the curve?).
- Driven-element start length ignores mutual coupling (labelled as a start length).

## Review history
- Builder's harness 2026-11-30: design switch 4.2λ → 2.2λ with 4.8 mm elements at 827 MHz, and insulated → metal boom at 1296 MHz with a 20 mm boom, gave red errors (now thinned by `fitDesign`, regression tests). Diagram: labels clipped and footer overlapping on long booms (layout now follows the element height).
- Reviewer 2026-11-30 (own Python, TN 688 read): confirmed the B/C swap and curve A ≈ 0.442λ at 0.0085; digitised curves within 0.0004λ of theirs. Bugs: auto mode at d/λ ≈ 0.0137 suggested the 4.2λ design, which also refuses it (fix text now only names a design that accepts the elements); dBi used 2.15 instead of TN 688's 2.16.

## Changelog
- 0.1.0 (2026-11-30) — first release: TN 688 designs scaled by its Sec. 4 procedure on digitised Fig. 9/10 curves; to-scale top view; design-curve, length and gain graphs.
- 0.1.1 (2026-11-30) — review fixes: too-thick-element advice names only a design that accepts the elements; dBd → dBi with TN 688's 2.16 dB.
