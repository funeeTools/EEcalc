# Shielding Effectiveness — design notes

<!-- Read this before changing the calculator. Update it whenever you make a design choice.
     Version: the calculator's `version` in def.ts (SemVer: MAJOR.MINOR.PATCH). -->

**Id:** `emc/shielding-effectiveness` · **Version:** 0.1.0 · **Files:** `model.ts`, `def.ts`, `diagram.ts`, `theory.ts`, `index.ts`, `tests/calc-shielding-effectiveness.test.ts`

## Purpose and scope
SE of a flat metal wall (absorption, reflection, multiple-reflection correction) for a plane wave or the near field of an electric or magnetic source, plus leakage through slots, holes and waveguide-below-cutoff vents. Solve the SE, the sheet thickness for a target SE, or the longest aperture for a target SE. Cable shields are on `emc/cable-shield-effectiveness`, and enclosure cavity resonances on `emc/chassis-resonance`.

## Model and why
- Sheet: Schelkunoff transmission-line model, evaluated in closed form as |cosh γt + ½(K + 1/K) sinh γt|, scaled by e^{−γt} so that thick sheets do not overflow. A = 8.686 t/δ, R = 20 log|(1+K)²/4K|, B = rest. This is exact for the model at any thickness, including thin films (→ 20 log(1 + Z_wσt/2)). It also stays valid when |K| → 1, where Ott's shortcuts (168/322/14.6 dB) fail, e.g. low-frequency magnetic fields. Ott's R is shown in the Comparison group.
- Near-field wave impedance: exact broadside Hertzian-dipole and small-loop ratios (complex), not Ott's piecewise |Z_E| = 1/(ωε₀r) / |Z_H| = ωμ₀r. These are the same for kr ≪ 1 and tend to 377 Ω for kr ≫ 1, so there is no jump at λ/2π.
- Apertures: Ott's 20 log(λ/2L) (0 dB for L ≥ λ/2), −20 log√n, plus the exact below-cutoff attenuation 8.686·α·depth (TE₁₀ for rectangular, TE₁₁ for round; reduces to 27.3 d/L and 32 d/D). The aperture path is clamped at ≥ 0 dB.
- Sheet and aperture paths are added as in-phase field amplitudes (worst case). Rejected: "lower of the two" (it overstates SE by up to 6 dB when the two are equal).

## Deliberate choices — ask before changing
- The SE field is the solved output in the analysis mode and the target in the t / L modes (same pattern as skin-depth's δ). There is no separate pass/fail target field, because the solve modes answer "what is needed for X dB" (builder, 2026-11-28).
- Metal presets use Ott's table of relative conductivity / permeability (Cu 1, Al 0.61, brass 0.26, SAE 1045 steel 0.10/1000, mu-metal 0.03/20 000). μr is a low-frequency value. A warning fires for μr > 1 above 100 kHz.
- The thin-sheet aperture formula ignores the wall thickness (conservative). The waveguide credit applies only when "Waveguide below cutoff" is chosen with an explicit depth.
- Several apertures use −20 log√n with no spacing input. Ott's rule assumes they are within λ/2 of each other, which the help text states.
- An "above waveguide cutoff" warning was removed because it is unreachable: a hole above its cutoff is always longer than λ/2, which the resonance warning already covers.
- Thickness is drawn on a log scale (12–32 px). The drawing is a schematic cross-section, not to scale.
- Defaults: 1 mm aluminium, plane wave, 100 MHz, one 10 mm seam slot → 43.5 dB with no warnings. The page shows that the aperture, not the metal, sets the SE.
- dB values print with one decimal and a Unicode minus. Values ≥ 10⁵ dB (thick sheets at high f) print as whole numbers with separators.
- Solving t or L keeps the entered size when it already meets the target to 1e-9. ◎ on t from the defaults would otherwise be degenerate: the apertures set the SE, so every thick sheet gives the same total. The total is clamped at ≥ 0 dB, because in-phase addition of two transparent paths can dip below 0.
- Harness (2026-11-28): no high flags. The kept medium flags are errors after typing extreme numbers (each one names its cause), and one unreadable solved t when the user picks inches for a sub-µm sheet (inches have no prefixes).
- The SE field max is 1e11 dB so that every physically possible solved value fits (100 mm of μr 10⁶ metal at 100 GHz).

## Sources
- Schelkunoff 1943 / Paul ch. 11 (exact A, R, B forms): from memory, cross-checked by an independent Python re-implementation of Paul's product form A·R·B (60 points per solve option, worst 2·10⁻¹⁰ dB / 1.3·10⁻⁹ relative).
- Ott ch. 6 (168/322/14.6 dB shortcuts, 3.34·t·√(f·μr·σr) with t in inches, 20 log(λ/2L), √n, 27.3 d/L, 32 d/D, the material table): from memory. The shortcuts are reproduced numerically by the exact model, within Ott's rounded constants (tests).
- Balanis §4.2/§5.2 dipole and loop fields: from memory. Limits are checked in the tests.
- Other calculators' feature list was checked once (inputs f, t, σ, μr; presets; A, R, B, δ, t/δ; SE vs f graph). Their page lacks near field and apertures. This page adds both.

## Known limits and open items
- The near-field results use the plane-sheet model with a near-field Z_w. They are an estimate, and the theory says so.
- No oblique incidence, no enclosure resonance (see chassis-resonance), no gasket or seam contact-impedance model.
- The aperture formula is far-field. A warning fires for near-field sources.

## Review history
- Plane wave, 1 MHz Cu, solve t for 10 dB: was an error blaming "high-impedance (electric) fields". Any thickness works, so the page now returns the thinnest accepted (1 nm) with a note that names the cause (|Z_w| ≫ |Z_s|). Test added.
- n = 1, 1 GHz, 135 dB, solve L: blamed "this many apertures". The message now names the real cause: one 1 µm slot gives only 103.5 dB at that wavelength. It blames the count only when one aperture alone would meet the target. Test added.
- The aperture-limit equation now includes A_wg for waveguide-below-cutoff vents. Near-equal values print with more decimals (43.516 vs 43.520 dB).
- Diagram: in a failed t / L solve it now shows the target SE, not "—". The sheet stays copper-toned for every metal: the material kit has no general steel or aluminium sheet (its `steel` means stencil foil), so it is left as is and noted here.

## Changelog
- 0.1.0 (2026-11-28) — first release: Schelkunoff sheet SE (plane wave / electric / magnetic near field), apertures and waveguide-below-cutoff vents, solve for thickness or aperture length.
