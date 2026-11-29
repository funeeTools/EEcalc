# Coplanar Waveguide — design notes

<!-- Read this before changing the calculator. Update it whenever you make a design choice.
     Version: the calculator's `version` in def.ts (SemVer: MAJOR.MINOR.PATCH). -->

**Id:** `rf/coplanar-waveguide` · **Version:** 0.1.0 · **Files:** `model.ts`, `def.ts`, `diagram.ts`, `theory.ts`, `index.ts`, `tests/calc-coplanar-waveguide.test.ts`

## Purpose and scope
Z₀ and εeff of CPW (no ground plane below, finite substrate h) and grounded CPW, with an optional metal cover; solve W,
G or h for a target Z₀; dielectric loss, λg, delay, TE₁ surface-wave cutoff. Distinct from controlled-impedance, whose
CPWG mode is the same model (the CPWG branch here calls `cpwgParts` from controlled-impedance/model, and a test checks
they agree to 1e-14): this page adds plain CPW, the cover, h as an unknown and CPW-specific results.

## Model and why
- Conformal mapping with exact K/K′ (AGM, shared `kRatio`/`kRatioLn`): k₁ = W/(W+2G) (Wen 1969), k₂ sinh-map for an
  open substrate (Ghione & Naldi 1984), k₃ tanh-map for a backed substrate (Ghione & Naldi 1983); the cover uses the
  tanh-map with h_c in air (Ghione & Naldi 1987 — same mapping as the backing, by symmetry).
- Copper thickness: side-wall term ε₀t/G per gap (Cohn 1955), **the same as controlled-impedance** so the pages agree.
  Gupta’s Δ-width correction (used by KiCad) rejected there because it diverges as Δ → G; kept rejected here.
- Numerics: log forms of k₂′ and k₃′ (1 − k² = sinh(B−A)sinh(B+A)/sinh²B) so narrow gaps and wide strips stay exact.
- Constants μ₀ = 1.25663706212e-6 imported from controlled-impedance (a first version used 4π·1e-7 via
  @/physics/constants and differed by 5e-10).
- Dielectric loss: filling-factor form (Pozar eq. 3.198). Conductor loss deliberately omitted (edge-singularity
  closed forms depend strongly on t; none verified this round).

## Deliberate choices — ask before changing
- Accuracy figures shown in warnings/theory are controlled-impedance’s field-solver measurements for CPWG (t = 0:
  +0.1…+0.8 % for G ≤ h, +1.9 % at G = 1.5h, +4.7 % at G = 3h; with copper +1.0…+2.4 %). Plain CPW and the cover were
  not field-checked (open item).
- Warnings: G > 1.5h (CPWG), t > G/2, f ≥ f_TE1 (grounded slab, Pozar §3.6). Default: grounded CPW on 0.508 mm RO4350B,
  W 0.9 mm, G 0.3 mm, 1 oz → 49.7 Ω.
- Structure switch returns to analysis (Z₀). Material presets reuse controlled-impedance’s MATERIALS table.
- The other calculator’s fitted side-wall constants (α, β, A, κ) were not used (unsourced fit).

## Sources
- Wen 1969; Ghione & Naldi EL 1983, EL 1984, T-MTT 1987; Simons 2001 ch. 2 — formulas from memory, **cross-checked
  against KiCad’s coplanar.cpp** (fetched; cites Ghione & Naldi EL 1984 eq. 1, 3a and EL 1983 eq. 8 — identical t = 0
  expressions) and against the controlled-impedance CPWG model.
- Exact limits in tests: air CPW with k = 1/√2 → Z₀ = 30π Ω; thick substrate → εeff = (εr+1)/2.
- No published numerical worked example was available; independent Python (R5/py/refs.py, own AGM), 240 points incl.
  W/G/h solves: Z₀ max rel. error 5e-10 (asymptote branch), εeff 5e-16.

- Thickness check (independent reviewer’s 2-D finite-difference solve, 2026-11-29): air CPW W 20 µm, G 10 µm, t 2 µm,
  C(t)/C(0) = 1.147 (field) vs 1.128 (this page, side-wall term) vs 1.227 (Gupta Δ-width, as in KiCad). The page is the
  closer one, about 1–2 % low on C (Z₀ 1–2 % high); with copper, plain CPW here reads 1.8–8.5 % above KiCad.

## Known limits and open items
- Finite-width coplanar grounds (Ghione & Naldi 1987) not implemented; solder mask not modelled; quasi-static only (no
  Frankel dispersion — formula not verified this round).
- Field-solver check of plain CPW with copper and of the cover would let the page state their accuracy.

## Review history
- Builder self-check: μ₀ mismatch with controlled-impedance (5e-10); test caught it.
- Harness: “Infinity Hz” f_TE1 at εr = 1 (high) → row hidden; h solve with εr = 1 on plain CPW was ambiguous → specific error; cover label overlapped the G label → merged into the cover caption. Final run: no flags but typed-target errors; low: h-solve targets exactly at a range end (flat Z₀(h)).

- Review (2026-11-29): plain CPW, εr = 1, cover on, solving h gave a misleading “below what any height gives” → the εr = 1
  branch now applies with or without a cover; on failed W/G solves (narrow drawn strip) the W label overlapped its
  dimension and extension lines → lifted above the G label when it does not fit; thickness accuracy recorded above.

## Changelog
- 0.1.0 (2026-11-29) — first release: CPW and grounded CPW, optional cover, solve W/G/h, dielectric loss, TE₁ cutoff.
