# Differential Pair Impedance — design notes

<!-- Read this before changing the calculator. Update it whenever you make a design choice.
     Version: the calculator's `version` in def.ts (SemVer: MAJOR.MINOR.PATCH). -->

**Id:** `pcb/differential-impedance` · **Version:** 0.1.1 · **Files:** `model.ts`, `def.ts`, `bands.ts`, `diagram.ts`, `theory.ts`, `index.ts`, `tests/calc-differential-impedance.test.ts`

## Purpose and scope
Zdiff, Zcm, odd/even modes and coupling of a trace pair for five topologies chosen at the top: surface microstrip,
embedded microstrip (under prepreg/mask), centred stripline, off-centre stripline, broadside stripline. Solves W, S or a
height (H, b, H₁, H₂) for a target Zdiff. Replaces the old pages `differential-pair`, `edge-coupled-embedded`,
`stripline-diff`, `stripline-diff-asym` and `broadside-coupled`. Not covered: a single trace (trace-impedance page),
loss, dispersion, trapezoidal etch, lateral broadside offset, coplanar pairs, crosstalk between pairs.

## Model and why
- **Microstrip (surface and embedded are one model).** Kirschning–Jansen 1984 static even/odd on Hammerstad–Jensen
  (formulas cross-read against KiCad's transcription; Steer Ex. 5.6.1 reproduced). Thickness on capacitances: each
  mode gains Jansen's share j = 1 − ½exp(−0.69ΔWr/Δt), Δt = 2TH/(Sεr), of the H&J single-line increment in C and
  C_air, plus Cohn's side wall 2εT/S in the odd mode with ε of the gap filler. Cover: filling factors with
  F = 1 − exp(−2H_c/H), H_c over the copper top (Wadell §3.5.4 form, from memory, **unverified**); counting T in the
  depth double-counts the gap (review). H_c = 0, εr,c = 1 is bit-identical to the surface pair (test).
- **Centred stripline.** Cohn 1955 exact at T = 0 (verified: Rogers DN 3.2.1 table to 0.07 %, the 30π rounding);
  thickness by Cohn's eqs. (S ≥ 5T / S < 5T) in normalised-capacitance form with Cohn 1954 C_f′ and Wheeler 1978.
- **Broadside.** Cohn 1960 as printed in Rogers DN 3.2.1 (verified: all nine rows, Z₀ ≤ 0.01 Ω, k ≤ 0.007 dB).
  Odd mode = the offset single trace between its plane and the mirror plane (nearer wall in Cohn's mirror position)
  with max(Cohn, exact thin-wire limit, radius W/4, line charges between planes). FD showed Cohn's odd mode
  reads −1…−19 % for narrow strips and the wire limit is exact there; both read low, so the larger is the closer
  (worst −0.7 % at the crossover). The even mode keeps Cohn (wire even reads high once W ≳ S/2), so Zcm reads low
  for narrow strips (band and warning). Thickness: each face that sees a wall adds ½[C(W,T,2d+T) − C(W,0,2d+T)]
  (Wheeler), zero-thickness strips on the copper centre planes.
- **Off-centre stripline.** No published closed form. Single offset trace = broadside odd mode with the near wall
  as mirror plane (+ face increments); b_eq = centred spacing with the same single-trace Z (Brent); pair = Cohn 1955
  at b_eq. Exact at H₁ = H₂ (bit-identical to centred, test) and S → ∞. Rejected: image method (FD: +4…+11 %).
- **Accuracy** (model − FD, %): see `bands.ts`; shown on the Zdiff/Zcm cards for the geometry. FD tool: graded-mesh
  finite volume + CG, two resolutions with Richardson, calibrated on Cohn exact stripline (−0.005 %) and centred
  offset strip (−0.08 %). Scratch only, not in the repo.

## Deliberate choices — ask before changing
- One microstrip model for bare and buried (builder, 2026-12-05): the two old pages disagreed for the same bare pair;
  the side-wall term uses the gap filler's ε, so a zero cover is exactly the bare pair (spec requirement).
- Thickness on capacitances, not widths (kept user/reviewer decision 2026-11-24); 2εT/S credited to Cohn.
- Copper limits: microstrip refuses T > H (both topologies; the old surface page had none); stripline family refuses
  copper > 45 % of the space to any wall it faces (T/(2d+T) > 0.45) and warns above 0.2 (as the trace-impedance page);
  FD −0.8 % at T/b 0.35.
- Microstrip ratio limits W/H 0.02–12 (K–J Zdiff(S) stops being monotonic above W/H ≈ 15; old DP pitfall), S/H
  0.02–50; stripline W/b, S/b 1e-4–100. εr field 1–100 with a warning above 18 for microstrip (one field for all
  topologies); cover εr 1–18.
- Embedded topology can solve H (old page could not; Zdiff rises monotonically with H).
- S = 5T step kept; a target inside it answers S = 5T with status IN MODEL STEP (user/harness decision 2026-11-23).
- One laminate list (data-sheet design Dk; FR-4 nominal 4.4 generic, 4.2 prepreg). Dropped "FR-4 stripline 4.0",
  "IS410 4.0" (not verified). Megtron 6 R-5775(N) 3.34 and (K) 3.62 at 13 GHz from Panasonic's product web page. Cover presets: same / prepreg 4.2 / LPI mask 3.5
  (nominal); the cover εr box is disabled while it follows the substrate.
- Topology switch goes back to analysis (§5a, review 2026-12-05); if the entered geometry fails in the new topology,
  that topology's mainstream geometry is loaded (no red error after a switch).
- Interface table for all topologies (85 PCIe/DDR5, 90 USB, 100 Ethernet/LVDS/HDMI, nominal).
- A solved dimension below 0.01 in with `in` selected switches to mil (old EE reviewer).
- Diagram: one scale for W and T (≥ 5 px copper, 6 px broadside); wide pairs run past the edges with an outward W
  arrow; S widened to 14 px or shortened to 150 px with a hint; heights clamped with "heights not to scale".

## Sources
Rogers DN 3.2.1 (PDF read, verified). KiCad `c_microstrip.cpp` (read; transcription of K–J/Jansen used to cross-check
memory). Steer, Microwave and RF Design II §5.6 (H&J coupled lines, Example 5.6.1; read online). Pozar 4th ed. Ex. 3.5,
§3.6 (from memory). From memory, **not read**: K&J 1984, H&J 1980, Jansen 1978, Cohn 1954/1955 thickness formulas,
Wheeler 1978, Wadell §3.5.4. The thin-wire Green's function is textbook image theory. Panasonic Megtron 6 page (read).

## Known limits and open items
- Off-centre bands are wide (Zdiff reads +1…+9 % high beyond H_far/H_near = 2); a better closed form is wanted.
- FD sample counts behind `bands.ts`: microstrip 8 bare + 70 embedded, centred 36, off-centre 36, broadside 62;
  stripline bands are the union with the old pages' independently measured bands for the same models.
- Not carried over: the off-centre "plain image-method estimate" row (FD +4…+11 %), the embedded bare-pair εeff rows.
- Broadside Zcm reads low for narrow strips (−6 % at W < S/2, −25 % at W < S/4; Cohn's even mode). The thin-wire even
  limit fixes T = 0 but reads up to +8 % high with thick copper, so it is not used.
- Embedded: narrow traces (W/H < 0.5) with thick copper read up to +10 % high; W/H ≥ 0.5 −3.5…+5.5 %.
- Solder mask is drawn and modelled flat; etch trapezoid and glass weave not modelled.

## Review history
- Phase-2 comparison with the old pages (2026-12-05, builder): surface pair identical to old `differential-pair`
  (265 states, 0.00 %); centred stripline identical to `stripline-diff` (±0.01 %); off-centre −0.5…+0.3 % from
  `stripline-diff-asym` (offset single trace: Cohn odd + thin-wire max vs the old narrow-strip fix; same FD rms 3.3 %);
  broadside Zdiff −1.5…+0.2 % from `broadside-coupled` (new rms 0.57 % vs old 0.70 % against FD); embedded −1.1…+3.5 %
  Zdiff, −4.6…0 % Zcm from `edge-coupled-embedded` (old rms 2.2 % vs new 2.7 % on 14 FD cases; kept the unified
  model so a zero cover equals the bare pair).
- Fixed in phase 2: first build widened K–J by the H&J increment for thickness (bare thick pairs −2.2…−2.6 % vs FD);
  now the old surface page's composition (single-line increment × j), FD −0.3…+0.8 %. Cover depth now H_c + T
  (embedded thick cases had reached +9.6 %).
- Harness: Zdiff(S) is not monotonic across the S = 5T step; the solve searches each side and keeps the true root
  nearest the present value.

- Review 2026-12-05 (independent FD solver): embedded band too narrow (14 samples; −7.2 % at W=S=H=100 µm,
  T 35, H_c 10, εr 3, cover 4.5) → cover depth H_c only, band re-measured on 70 cases; broadside odd −2.9 % at S 871,
  H 105, W 142 µm → offset-trace odd mode (0.0 %); Zcm −23 % at W 60 µm → band −25 % with warning; S = 5T solve
  returned the jump (SS b 0.4, T 0.1, W 0.1064 mm, 85.19 Ω) → search each side of the step; theory had single
  backslashes (KaTeX errors); red error after topology switch; broadside drawing gap narrower than W at W 60, S 870.

## Changelog
- 0.1.1 (2026-12-05) — review fixes: cover depth, broadside odd mode, S = 5T solve, topology switch, warnings, bands, Megtron 6.
- 0.1.0 (2026-12-05) — first release: merged pair page with five topologies, solve W/S/heights, FD-measured bands.
