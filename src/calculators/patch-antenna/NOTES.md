# Patch Antenna — design notes

<!-- Read this before changing the calculator. Update it whenever you make a design choice.
     Version: the calculator's `version` in def.ts (SemVer: MAJOR.MINOR.PATCH). -->

**Id:** `antenna/patch-antenna` · **Version:** 0.1.1 · **Files:** `model.ts`, `def.ts`, `theory.ts`, `index.ts`, `diagram.ts`, `tests/calc-patch-antenna.test.ts`

## Purpose and scope
Rectangular microstrip patch, dominant TM₀₁₀ mode: design W and L for a frequency, L for a given W, or the resonant frequency of a W × L patch; edge resistance, inset / probe position for a target resistance (or the resistance at a position), λ/4-transformer alternative, feed-line width, bandwidth, efficiency, directivity and gain. Not covered: circular patches, circular polarisation, arrays, finite ground planes, notch-gap effects, stacked or slot-coupled patches.

## Model and why
- **Transmission-line model (Balanis ch. 14)** for W, εreff, ΔL (Hammerstad), L ↔ f (closed form, exact inverses), G₁ (closed form with Si, from the dipole page), G₁₂ (Simpson, 240 panels, J₀ imported from the FM page), R_edge = 1/[2(G₁+G₁₂)], cos² feed law, D₀ = (k₀W)²/I₁ and D₂ = 2D₀/(1+g₁₂) with L_e in the J₀ term. η₀ = 376.73 Ω instead of Balanis's 120π (0.07 %).
- **Jackson–Alexopoulos CAD formulas** for Q, SWR ≤ 2 bandwidth, radiation efficiency, a cavity-model R_edge, directivity D and probe reactance. They include dielectric, copper (σ = 58 MS/m, smooth) and surface-wave loss, which the slot model lacks. Copied from Jackson's lecture slides (see Sources), checked term by term.
- Feed / transformer widths: Hammerstad–Jensen static microstrip imported from `microstrip/model.ts`; transformer length uses Kirschning–Jansen εeff(f).
- Balanis's 0.3126 cm inset uses the slot value and cos²; it is checked at model level only.
- Accuracy: independent Python (Simpson G₁ without the closed form, Bessel-integral J₀, full 2-D θ–φ integral for D₂) agrees to ≤ 1.3e-8 over 60 random patches; W/L/f inverses to 1e-16. Balanis 10 GHz example reproduced (W 1.186 cm, εreff 1.972, ΔL 0.081 cm, L 0.906 cm, G₁ 0.00157 S, R_in 228 Ω, y₀ 0.312 cm).

## Deliberate choices — ask before changing
- **Two solve axes.** `solveFor` (w / l / f) sets the dimensions; a second key `feedSolve` (y0 / rin, exposed through `controls` and the ◎ on the feed fields via `solvedWhen`) picks whether the feed position or the input resistance is computed. Design mode 'w' marks both W and L solved. (builder, 2026-11-30)
- **Feed design uses the loss-including cavity (Jackson) edge resistance**; the lossless slot value 1/[2(G₁+G₁₂)] is a labelled comparison result (`rEdgeSlot`). On lossy or thin laminates the slot value is far too high (1.6 mm FR-4: 321 vs 130 Ω; 0.2 mm FR-4: 323 vs 22 Ω). (reviewer, 2026-11-30)
- **Feed law: cos⁴ for inset feeds (Basilio et al., IEEE Trans. AP-49(1), 2001), cos² for probes** (Jackson). cos² put the default inset at 10.69 mm; cos⁴ with the cavity R_edge gives 6.10 mm. The Basilio reference was cited by the reviewer and **not read by me**. (reviewer, 2026-11-30)
- **Gain = Jackson D × Jackson e_r** (same model). The slot-model D₂ is shown separately; it ignores the substrate.
- Substrate presets: Rogers data-sheet values at 10 GHz (RO4003C/RO4350B design Dk 3.55/3.66, Df 0.0027/0.0037; RT/duroid 5870/5880 2.33/2.20, 0.0012/0.0009). FR-4 4.4 / 0.02 is a generic typical value, labelled "(typical)". Air for suspended patches.
- Copper thickness is used only for the feed lines; the patch formulas treat copper as thin. Conductor σ is fixed at copper.
- Warnings: thick substrate h/λ₀ > 0.05 (fires on the Balanis example, h = 0.053 λ₀, on purpose), W/h < 1, W ≥ 2L (TM₀₂-type mode across the width), feed line wider than the patch, transformer < 0.1 mm, probe reactance > R_in/2. Probe with √εr·k₀a > 1.12 warns (reactance formula invalid, can turn negative). Notes: h/λ₀ < 0.003, cos⁴ inset law with notch gap not modelled, feed point past the centre (mirror).
- Target R_in above R_edge is a NO SOLUTION whose explanation offers the λ/4 transformer; a position past L/2 is computed as its mirror (note), past L an INPUT ERROR. The thin-FR-4 example uses the λ/4 feed because no inset reaches 50 Ω.
- Diagram: top view to one scale (W, L, feed), side view at the same horizontal scale with h clamped to 8–24 px ("h not to scale"). PCB kit materials: `fr4Bare` top, `fr4` section, `cu`, `hole` for the probe pin.

## Sources
- Balanis, *Antenna Theory* ch. 14 — equations re-derived where possible (I₁ closed form and D₂ = 2D₀/(1+g₁₂) checked against direct integration); the **worked-example numbers and equation forms for G₁₂ (J₀ argument k₀L) and D₂ (L_e) are from memory** of the 3rd edition, not re-read.
- Jackson & Alexopoulos 1991 formulas: **verified** against D. R. Jackson, "Overview of Microstrip Antennas" (University of Houston slides, fetched 2026-11-30): c₁, p (a₂ = −0.16605, a₄ = 0.00761, c₂ = −0.0914153), e_r^hed, BW, e_r, R_edge, D, X_probe.
- Rogers RO4000 and RT/duroid 5870/5880 data sheets: **verified** (fetched 2026-11-30).
- Hammerstad ΔL: as given in Balanis (from memory).

## Known limits and open items
- No published worked example for the Jackson formulas was found; they are checked only against their own transcription in Python and the thin-substrate limit D → 3/(pc₁).
- Notch gap, feed-line step and the patch's own copper loss in the slot model are not modelled. A field solver is the reference for final dimensions.
- No input impedance vs frequency (the CAD BW only); a Smith-chart sweep could be added from the cavity RLC model.

## Review history
- R_edge for feed design ignored loss: thin-fr4 example showed a 10.82 mm inset with SWR 1.000 though the lossy edge is 21.5 Ω (h = 0.2 mm FR-4).
- cos² inset law overestimated the depth (default 10.69 mm); note said the opposite. Now cos⁴ (inset) / cos² (probe).
- Probe reactance shown as "+j−2.81 Ω" (20 GHz, εr 10.2, 2 mm pin); now signed and warned.
- Theory said "even" field distribution; Balanis's + sign in G₁₂ is the odd (antisymmetric) TM₀₁₀ voltage.
- NOTES/page claimed the inset depth is right "within a millimetre or two"; removed.

## Changelog
- 0.1.0 (2026-11-30) — first release: rectangular patch design/analysis with slot-model edge resistance, inset/probe/λ/4 feeds and Jackson CAD bandwidth, efficiency and directivity.
- 0.1.1 (2026-11-30) — review fixes: feed designed on the loss-including edge resistance, cos⁴ inset law, probe-reactance sign and validity warning, theory wording.
