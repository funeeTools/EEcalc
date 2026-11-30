# Antenna Beamwidth — design notes

<!-- Read this before changing the calculator. Update it whenever you make a design choice.
     Version: the calculator's `version` in def.ts (SemVer: MAJOR.MINOR.PATCH). -->

**Id:** `antenna/antenna-beamwidth` · **Version:** 0.1.1 · **Files:** `model.ts`, `def.ts`, `theory.ts`, `index.ts`, `diagram.ts`, `tests/calc-antenna-beamwidth.test.ts`

## Purpose and scope
Beamwidth ↔ directivity/gain for directional and omnidirectional patterns (solve gain, or one beamwidth for a target gain), the aperture size that gives a beamwidth for a chosen taper, the −3 dB footprint (square plane or flat ground at a grazing angle) and a uniform linear array (broadside, endfire, scanned) with grating-lobe check. Reflector gain/beamwidth (spillover, blockage, 70λ/D) is **not** duplicated: it lives on `antenna/parabolic-dish-antenna`, linked from the theory. Base-station tilt is on `antenna/antenna-downtilt`.

## Model and why
- Directional: Kraus 4π/(Θ_EΘ_H); Tai & Pereira 32 ln2/(Θ_E² + Θ_H²); ITU-R F.1336-5 Annex 2 sector form (flat azimuth sector × Gaussian elevation), re-derived as 4π/(φθ√(π/4ln2))·exp(θ²/16ln2) (= 38 750/(φθ)·e^{θ²/36 400}). Omnidirectional: Pozar/F.1336 eq. 5a, McDonald, Gaussian elevation (eq. 23a).
- Exact reference: cosⁿ round beam D = 2(n + 1); omnidirectional cosᵐ elevation D = 2Γ((m+3)/2)/(√π Γ((m+2)/2)). Shown in Tables and the graph, and a warning fires when the chosen formula is > 1 dB off it.
- Beamwidth solve: `invert` (log scan + Brent) on the same forward formula; when two beamwidths give the gain (the F.1336 forms turn upward above ~135°) the one nearest the value in the box is kept, so a consistent state solves back to itself (harness round-trip flag fixed this way, 2026-11-30).
- Aperture: half-power point u_h of each taper's pattern solved by bisection, L = kλ/sin(θ/2) (no obliquity factor). Taylor from its product pattern (Taylor 1955), efficiency 1/(1 + 2ΣF(m)²).
- Array: |AF| with exact −3 dB search, exact isotropic directivity N²/(N + 2Σ(N−m) sinc(mkd) cos mβ), grating lobes at ψ = 2πm, d_max = 1/(1 + |cos θ₀|). Balanis' approximate HPBW shown alongside.

## Deliberate choices — ask before changing
- **The F.1336 closed forms are used as published** even above 45° elevation width, with a warning: the published formula replaces the ±90° integral by an infinite one (exact to 0.03 % at 45° per F.1336 Table 1; the builder's Python found 0.07 dB at 106°, 1.5 dB near 125°). (builder, 2026-11-30)
- **Pattern-type switch returns to analysis** (gain), since a gain target for a pencil beam means nothing for an omni. A formula switch keeps the target.
- **θ_H limited to 180°**, so a sector wider than 180° is not modelled; omnis use the omnidirectional type.
- **Footprint on ground** takes the E-plane as vertical; the cross-track width is given at the footprint centre only (exact there).
- **Radiation efficiency η default 100 %**: the taper is already in the beamwidth; η covers ohmic/mismatch loss only.
- Defaults: X-band horn-like beam 18° × 20°, Kraus → 20.59 dBi; cosine taper at 10 GHz; footprint 1 km; 8-element λ/2 broadside array.
- Diagram: angles clamped (8–70° cone, 20–72° grazing) with an "angle not to scale" hint; array strip shows at most 12 elements with "…".
- No other calculator's 70λ/D rule is used; the beam factor comes from the chosen taper.

## Sources
- Balanis, *Antenna Theory* 4th ed. §2.7, ch. 6, §7.6, ch. 12 — **from memory** (no copy fetched); every formula used was re-derived or checked numerically (Kraus/Tai constants are 4π(180/π)² and 32 ln2(180/π)²; array D checked by quadrature). The Balanis §2.7 cos θ example (exact 4, Kraus 2.86, T&P 2.53) is from memory and reproduced from the formulas.
- McDonald omni formula — **secondary source** (lecture slides of Balanis ch. 2 found by search), not the original; label says so in NOTES only.
- ITU-R F.1336-5 (01/2019) eq. 5a, Annex 2 eqs. 21–23, Table 1 — **verified** (PDF text).
- Taylor (1955) product pattern and σ, A definitions — from memory; **checked**: 30 dB/n̄ = 5 design gives −30.0 dB first sidelobes, efficiency 0.855 matches a Parseval integral.
- Hansen's n̄ ≥ 2A² + ½ monotonic-taper condition (warning only) — from memory.

## Self-check (builder, 2026-11-30)
- Independent Python (quadrature of patterns, Fourier integrals of the tapers, J₀ integral Bessel, numerical array D/HPBW): 180 points (60 per solve option); excluding the F.1336 forms above 45°, max errors: gain 2e-11 dB, θ 1e-8, apertures 2.5e-7 (Python Simpson), array 3e-12.
- Tests: 28 (reference values, round trips for all six formulas and θ_H, every error message, every warning, 330-state fuzz, timing).

## Known limits and open items
- Elliptical beams have no exact reference (only round beams).
- Element patterns (obliquity, real array elements) are not included.

## Review history
- Review 2026-11-30: θ_E label on the upper beam-edge line in the square-plane view (examples kraus-30db, satellite-spot; the overlap check does not see text on a line). Fixed in 0.1.1.

## Changelog
- 0.1.0 (2026-11-30) — first release: beamwidth ↔ gain (6 formulas + exact cosⁿ), aperture for a taper, footprint, uniform linear array.
- 0.1.1 (2026-11-30) — diagram: θ_E label moved above the upper beam edge (it sat on the line for narrow, clamped cones); halo on the ground-view label.
