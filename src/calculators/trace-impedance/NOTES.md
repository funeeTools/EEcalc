# Trace Impedance — design notes

<!-- Read this before changing the calculator. Update it whenever you make a design choice.
     Version: the calculator's `version` in def.ts (SemVer: MAJOR.MINOR.PATCH). -->

**Id:** `pcb/trace-impedance` · **Version:** 0.1.0 · **Files:** `model.ts`, `def.ts`, `diagram.ts`, `theory.ts`, `index.ts`, `tests/calc-trace-impedance.test.ts`

## Purpose and scope
Single-ended Z₀ of one PCB trace for every common stack-up, chosen by a "Line type" selector: bare, masked and embedded microstrip, centred / off-centre / dual stripline, grounded CPW. Solves W (both widths on dual), H, H₁, H₂, εr (from a target Z₀, a measured delay or a measured εeff) and the CPWG gap; gives εeff, delay, velocity, wavelength, loss, mode limits. Replaces the old pages `microstrip` (rf/microstrip-impedance), `controlled-impedance`, `asymmetric-stripline`, `dual-stripline` and `eff-dielectric`. Coupled pairs live on the differential-impedance page.

## Model and why
- Bare microstrip: Hammerstad & Jensen 1980 with their thickness correction; dispersion Kirschning & Jansen 1982 (bare only).
- Mask / embedded: bare H&J plus the cover filling factor Δq = q₂(h̄) − q₂(1) of Wan & Hoorfar 2000 (Svačina 1992), applied by the Bahl & Stuchly air-replacement rule; Δq capped at 1 − q_bare (so a thick cover of εr ends at εeff = εr). Wide/narrow branches blended (smoothstep in ln u) over W/H 0.91–1.1. Z₀(W) checked monotonic for εc ≤ 100, εr 1.5–30, C/H 0.01–5, T/H 0–0.2; a W solve that ever finds several roots keeps the nearest and warns; εc > 10 warns.
- Centred stripline: Cohn 1954 exact (T = 0) × Wheeler 1978 thickness ratio at the same face-to-plane distance.
- Off-centre: Cohn 1960 broadside odd mode (= off-centre strip) × [Cohn 1954 / Cohn 1960] at the near height (edge-interaction fix), plus half a centred-line thickness increment per side. Solved in artanh k with log forms (no overflow to W/b ≈ 25 000). Dual stripline = two off-centre strips, other layer taken as dielectric.
- CPWG: Ghione & Naldi conformal map + 2T/G side-wall term.
- Loss (all types): Pozar 3.198 filling-factor dielectric loss; Wheeler incremental-inductance conductor loss on each type's own Z_air (generic recession of every conductor surface), Hammerstad roughness.
- Accuracy measured here with an own 2-D moment-method solver (exact parallel-plate Green's function, Richardson; agrees with Cohn 1954 to 1e-5): see Known limits.

## Deliberate choices — ask before changing
- Type switch keeps the solve option when it exists on the new type (a Z₀ target means the same on every type); otherwise analysis. A measured delay/εeff belongs to one line: a real type change (recorded per live state in `sync`) returns to analysis, but a fresh API state carrying type + measurement keeps it (old eff-dielectric rule, reviewer 2026-11-25).
- Laminate pick while solving εr → analysis and Fit εr to → target Z₀ (review 2026-12-05); εr typed off the preset → "Custom".
- Untouched default copper follows the layer on a type switch: 35 µm outer ↔ 17.5 µm inner (only those exact values; a typed T is kept). Default H₂ 0.25 mm (round).
- H₁/H₂ always mean the dielectric from the nearest copper face to its plane. Offset: H₂ = trace top to upper plane. Dual: H₁ plane→layer 1, D layer 1 top→layer 2 bottom, H₂ layer 2 top→plane. Builder decision (old A and D disagreed).
- Delay/velocity/wavelength of bare microstrip use εeff(f) (what a TDR/VNA sees at f); static shown beside it. Dielectric loss uses the same εeff(f). Other types quasi-static.
- Loss offered for every type (old pages: bare microstrip only); cover loss tangent not modelled (substrate only).
- Validity: microstrip W/H 0.01–100 (H&J's stated range, not the old 0.05–20 solver check); T/H warn > 0.2; T > W warn; T > 3W refused.
- Stripline copper: warn T/(2H_near + T) > 0.2, refuse > 0.45 (reviewer decision 2026-11-24 kept); a height solve stops at that limit and says so.
- Off-centre warning at far/near > 10 (measured +1.7 % worst at W = H_near/20, H₂ = 10H₁); note at W < H_near/4.
- Dual broadside k_b estimate only for mean W ≥ D/3 (MoM: −9 % at 0.42D, −21 % at 0.27D); "not computed" below. Old page used D/4.
- Two targets on dual (Z₀₁, Z₀₂), user decision kept. Errors never leave a stale solved value.
- Drawing: W and T on one scale (§7b), wide traces run past both edges; all heights share one compressed scale (ratios kept), only layers under 24 px are widened (hint); dual draws layer 2 beside layer 1.
- Graphs: bare microstrip Z₀–W, εeff–f, loss–f; mask/embedded/CPWG Z₀–W, Z₀–cover or gap, εeff–W/H; striplines Z₀–W, type graph, loss–f.
- 7 examples, one per line type (bare microstrip is the εr-from-delay example): one over the guide's 3–6 on purpose (review 2026-12-05 asked for off-centre and embedded).
- Laminate presets: Kapton has no tan δ (keeps the present value). FR-4 prepreg tan δ 0.02 is a typical value.

## Sources
- Pozar 4th ed. Ex. 3.5 and 3.7 (verified numbers from the old spec; reproduced in tests within Pozar's ±1 %).
- H&J 1980, K&J 1982, Cohn 1954/1960, Wheeler 1978, Ghione & Naldi 1987: equations from memory of the standard forms; checked by an independent Python version and, for all stripline forms, by the own MoM solver (Cohn 1960 exact for wide strips, confirmed). Papers not re-read.
- Wan & Hoorfar 2000 / Svačina 1992 q₂: equations cited to the papers (paywalled, not read; written from the published forms as recalled), cross-checked against KiCad's open-source transline implementation of the same equations (only equations used; no code taken). **Unverified against the papers.** The narrow branch uses ln(8/u) (sign as needed by the paper's Table I, per that cross-check). The wide-branch v uses 2π/((π/2)w_e − 2) (Svačina's form as recalled by builder and reviewer); KiCad has 2π/(πw_e − 4), half as large. Choice made on evidence (review 2026-12-05): with the larger form the two branches meet at W = H within 4 % for C/H ≤ 0.05 (the smaller form: 30–35 % apart) and Δq rises, the direction the earlier field-solver check pointed (model read high). Remaining uncertainty: for C/H 0.3–1 the larger form overshoots the narrow branch by up to 17 % (the smaller one matched there).
- Yamashita, Atsuki & Ueda, IEEE T-MTT 1979 dispersion formula (ported old test, from memory there): K&J within 2.5 %.
- Laminate Dk/Df: typical data-sheet values from memory (Rogers RO4350B 3.66/0.0037, RO4003C 3.55/0.0027, RO3003 3.00/0.0010, RT/duroid 5880 2.20/0.0009); unverified here.

## Known limits and open items
- Stripline vs own MoM (70 random points, W/H_n 0.25–8, far/near 1–10, copper ratio 0–0.45): centred −1.35…0 %; off-centre W ≥ H_n −1.42…+0.02 %, W < H_n −1.34…+1.83 %; copper ratio ≤ 0.2: −0.49…+1.83 %. Zero thickness, W ≥ H_n: < 0.03 %.
- Wan–Hoorfar branches at W = H: within 4 % for C/H ≤ 0.05, up to 17 % apart for C/H 0.3–1 (blended).
- Mask/embedded and CPWG not checked against a field solver here (no inhomogeneous solver). CPWG matches the old controlled-impedance page to < 0.01 %, so its field-solver band applies; mask/embedded used the smaller v until review, and those bands (below) are for that form — the present form raises Δq (default mask ΔZ₀ −1.08 Ω instead of −0.78 Ω), towards the solver, not re-checked (builder's 3-grid finite-volume solver, reviewer agreed within 0.02–0.22 %): mask +0.35…+2.1 % high (captures 34–84 % of the mask effect), embedded +1.1…+2.8 %, CPWG +0.1…+2.4 % for G ≤ H (+4.7 % at G = 3H).
- Off-centre, wider MoM check (400 random, copper ratio ≤ 0.45, W/H_n ≥ 0.25): narrow thick traces −2.0…+2.8 %.
- Broadside k_b estimate reads 1–10 % low for W ≥ D/2, up to ~20 % low near W = D/3 (MoM).
- Etch trapezoid, roughness on delay, Dk(f), dispersion of covered/coplanar lines: not modelled.

## Review history
- Review 2026-12-05: Z₀(W) rose with W under high-εc covers (εr 2.2, εc 100, H_c 20 µm: 42.09 Ω at W 0.184 mm → 45.88 Ω at 0.218 mm, three W roots); gone with the Svačina v form, test added. Bare-microstrip loss graph was dropped by the 3-graph cap; fixed.
- Phase 2 (2026-12-05), new vs old pages at 250 random points per feature + every old example:
  - microstrip, mask, embedded, CPWG, εeff/delay, losses: agree < 0.011 %.
  - centred stripline: ≤ 0.25 % (thick copper; old CI −0.40 % vs MoM where new −0.63 %; both inside the stated band).
  - off-centre / dual: ≤ 2.5 %; MoM favours the new model for narrow thick traces (old up to +5.4 % high at W = 0.37H_n, T > 2W, outside the old page's checked range); A default W: old 144.86 µm → 49.89 Ω, new 144.03 µm → 50.02 Ω (MoM).
  - return-current share: first build used a plain H ratio; changed to the old page's image half-capacitance share (more physical).
  - broadside k_b: first build used zero thickness (−28 % vs MoM with 66 µm copper) and a swapped even-mode wall when H < D/2 (k_b 49 % vs 7.7 %); fixed (odd mode = offset model with copper, even mode + thickness increment).

## Changelog
- 0.1.0 (2026-12-05) — first release (review fixes folded in before release: Svačina v form, multi-root guard, εc warning, graphs per type, CPWG fine-feature note, shared drawing height scale, laminate resets the εr fit, T per layer, 7 examples): merged single-ended trace impedance with seven line types (replaces microstrip, controlled-impedance, asymmetric-stripline, dual-stripline, eff-dielectric).
