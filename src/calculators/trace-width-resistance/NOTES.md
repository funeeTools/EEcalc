# Trace Width, Current & Resistance — design notes

<!-- Read this before changing the calculator. Update it whenever you make a design choice.
     Version: the calculator's `version` in def.ts (SemVer: MAJOR.MINOR.PATCH). -->

**Id:** `pcb/trace-width-resistance` · **Version:** 0.1.1 · **Files:** `model.ts`, `def.ts`, `diagram.ts`, `theory.ts`, `index.ts`, `tests/calc-trace-width-resistance.test.ts`

## Purpose and scope
Sizes a PCB trace for heating and for electrical loss on one page: IPC-2221 width ↔ current ↔ rise, and the
resistance, voltage drop and power loss at the copper temperature (AC resistance with skin effect and roughness
when a frequency is set); width or length for a resistance or drop limit. Replaces `pcb/trace-width-current`
and `pcb/trace-resistance` (both kept as “(old)” for now). Not covered: fusing/pulse current
(`pcb/fusing-current`), IPC-2152, inductive drop, impedance, vias, edge crowding and proximity.

## Model and why
- IPC-2221A §6.2: I = k·ΔT^0.44·A^0.725 (A in mil², k 0.048 outer / 0.024 inner). Chart span 10–100 °C, ≤ 35 A outer
  (17.5 A inner), ≤ 700 mil², ≤ 400 mil, ½–3 oz; outside it the page warns.
- R = ρ₂₀[1 + α₂₀(T_c − 20)]·ℓ/A_ac·K; annealed copper 1.7241 µΩ·cm, 0.00393 /°C (IEC 60028).
- AC: uniform current in one skin depth on the faces that carry it, Hammerstad–Jensen roughness K. The physics
  lives in `skin-effect/model.ts`, shared with `rf/skin-effect` (one implementation, coordinator 2026-11-24).
- Width, current: Brent on ln x over the field range on the same forward model; length: exact (R ∝ ℓ).

## Deliberate choices — ask before changing
- **One temperature chain** (user idea, builder 2026-12-05): T_c = T_A + ΔT_IPC drives R by default. T_c is an
  input row shown as calculated (green); ◎ on it makes it an entered value (`tcMode: 'fixed'`), for a worst case or a
  measurement. The rise is still estimated then, and a note says when the estimate is hotter than the entry.
- **AC heating** (builder): the IPC fit is a DC chart, so the rise uses the loss-equivalent current
  I·√(R_ac/R_dc). T_c is the single root of an increasing function (ratio falls as δ grows), solved by Brent.
- **Layer and return path are one selector** (builder): outer + plane below, outer + no plane, inner + one plane,
  inner + planes both sides, inner + no plane. Outer/inner picks k; the plane picks the AC area. This removes the
  impossible “outer layer between two planes” and any option that silently changes another.
- **Targets are “given-as” rows** (style guide §5): ΔT, R and ΔV are calculated (green) unless they are the limit.
  ◎ on R or ΔV makes it the limit (width solve, or length solve if ℓ was the unknown); ◎ on a limit, or on ΔT, returns
  to analysis; ◎ on a calculated ΔT makes it the limit for a width solve. Solve keys: dT (analysis), w, i, wR, wV,
  lenR, lenV.
- R and ΔV are at the operating frequency (R_dc at DC), resistive only; the inductive drop is stated as excluded.
- Field ranges cover every output: ΔT 0–500 °C, T_c −100–800 °C, R and ΔV from 0, ℓ from 0 (zero length allowed),
  I to 100 kA (1 m × 1 mm at 500 °C carries about 23 kA). Zero limits are refused in compute.
- Rise > 500 °C is NO SOLUTION in every mode (the trace fuses; R at that temperature is meaningless).
- “Not limiting” outcomes (width < 1 µm) report status NO SOLUTION with a message that says “does not limit”,
  so the mode-switch harness treats them like other no-answer states.
- Chart-span warning for the rise only when the rise sets the answer (w / i solves); a 2 °C estimate is not a risk.
- Copper oz = 34.79 µm (project convention); presets ½, 1, 2, 3 oz + Custom, synced from the thickness.
- Solved widths/lengths in mil/in/ft move to a readable imperial unit in `sync` (2.5e6 mil → ft).
- Default: width for 3 A, 10 °C, outer 1 oz, 25 °C, 50 mm → 54.145 mil (1.375 mm), the regression point.
- Drawing: W and T on one scale (user 2026-11-24), rectangular trace, PCB kit, heated zone tinted behind the
  materials, top view with I, ℓ, ΔV and R; laminate and plane thickness not to scale (no height input).
- Graphs (three): IPC current vs width; drop and rise vs width (with limit lines); then R vs frequency at AC or
  rise and drop vs current at DC. R vs temperature (a straight line) is left out; R at 20 °C and at T_c are results.

## Sources
- IPC-2221A §6.2 / Fig. 6-4 fit and chart span: **not verified against the document**; from Brooks & Adam and
  common secondary references. IPC-2152 context from Brooks & Adam (2015).
- IEC 60028 copper constants: the 1/58 Ω·mm²/m definition is standard; Matula 1979 2 % range: from memory.
- Skin depth (RWV §3.16), uniform-layer area (Johnson & Graham §4.5, Bogatin ch. 9), Hammerstad–Jensen 1980:
  standard forms, **not re-checked in the books** this session. Checked numbers: 66.09 µm at 1 MHz, 1/58 Ω for
  1 m × 1 mm², 0.505 mΩ/□ for 1 oz at 25 °C (Bogatin’s 0.5 mΩ/□).

## Known limits and open items
- AC model ignores edge crowding, return-plane loss and the dielectric height: tens of percent.
- IPC-2221 is a single isolated trace in still air; no planes or neighbours. No IPC-2152 model (charts not public).
- The etch trapezoid is not drawn (open user decision).

## Review history
- (builder self-check) the T_c root bracket could round to h(hi) ≤ 0 when R_ac/R_dc = 1 at both ends → fixed.
- (builder harness) a typed 500 °C rise target failed by float rounding (rise 500.0000001 > 500) → tolerance added.
- (builder harness) solving I from a state at I = 1 µA threw “root not bracketed” (target equal to the end value
  rounded past it) → an end that matches the target is returned as the root.
- Phase 2 vs the old pages (1665 random states + every old example): R, ΔV, P, W, I, ℓ, IPC rise agree to
  ≤ 5e-15 (A mapped to its ρ₂₀ = 1.724e-8; ours is IEC’s 1/58e6 = 1.72414e-8, 0.006 % apart). Differences, all
  deliberate or old-page faults: A reports a sub-0.01 °C rise as “NOT LIMITING” and out-of-range solves as ok with a
  blank (ours: the small rise is a value; out-of-range is ok:false NO SOLUTION); B’s no-plane onset uses T/2 even when
  W < T (old-page bug: the perimeter-layer area departs from W·T at δ = min(W,T)/2, which ours uses); B’s IPC rise at
  AC used I instead of the loss-equivalent current. Left out on purpose: B’s R-vs-temperature graph (a straight line;
  R₂₀ and R(T_c) are results) and A’s loss curve (P = I·ΔV; the DC graph shows ΔV).

- Review 2026-12-05: with T_c entered, a rise over 500 °C refused the page → R, ΔV, P now shown with the rise in the
  fail tone and a warning (ΔT field range 0–1e9 for that estimate; a typed rise limit above 500 °C is an error); outer
  trace was drawn sunk into the laminate → sits on it; ◎ on R or ΔV after ℓ = 0 used 0 as the limit → reseeds 10 mΩ /
  50 mV and solves the length; ◎ on a calculated ΔT outside 0.01–500 °C reseeds 10 °C; theory 2.6× wording.
- Examples (6, style guide §9 limit): width for 3 A, largest current in 10 mil, longest trace for 50 mV, 5 A rail width
  for 50 mV with T_c entered at 60 °C, DC analysis 0.5 × 100 mm with no plane, 5 GHz rough stripline. Left out of the
  spec’s 12 (modes already covered): USB-C, inner 2 oz, 2 mm/8 A rise, 40 A beyond-chart (warning tested), 2 MHz buck
  node, current-sense width for 10 mΩ (wR, tested).

## Changelog
- 0.1.1 (2026-12-05) — review fixes: fixed-T_c over-temperature report, trace on the laminate, limit reseeds, examples.
- 0.1.0 (2026-12-05) — first release: merged IPC-2221 trace width/current/rise with DC/AC resistance, drop and loss.
