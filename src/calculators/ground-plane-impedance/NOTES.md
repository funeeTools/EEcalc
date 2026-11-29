# Ground Plane Impedance — design notes

<!-- Read this before changing the calculator. Update it whenever you make a design choice.
     Version: the calculator's `version` in def.ts (SemVer: MAJOR.MINOR.PATCH). -->

**Id:** `emc/ground-plane-impedance` · **Version:** 0.1.0 · **Files:** `model.ts`, `def.ts`, `diagram.ts`, `theory.ts`, `index.ts`, `tests/calc-ground-plane-impedance.test.ts`

## Purpose and scope
Impedance of a return path in a ground plane and the ground bounce it causes: (1) a plane strip / neck the
current must flow along, uniform or concentrated under a trace; (2) a trace crossing a slot, forcing the return
current round the slot end. Plane-pair cavity impedance and spreading inductance are `pcb/power-plane-impedance`
(linked in the theory and a note), not repeated here.

## Model and why
- Surface impedance (1+j)/(σδ)·coth((1+j)t/δ) on one face; both faces = two t/2 sheets in parallel.
- Ott's return-current density J ∝ 1/(1+(x/h)²), truncated to the strip and renormalised → R′ closed form.
- Partial self-inductance of a thin strip, exact (mean filament mutual M(d) over the width; Ruehli / Paul),
  64-point Gauss–Legendre after u = w·s². Grover thin-tape shown for comparison (agrees to 1e-4 at ℓ/w ≥ 100).
- Under a trace: plane L_p and its mutual M with the trace, both for Ott's distribution, integrated in
  θ = atan(x/h) (where J is uniform); the bounce uses L_p − M. For an infinite plane these cancel exactly
  (shown analytically: both reduce to ln 2h per length), so only finite-size end effects remain (~0.1–1 nH).
- Slot: two slot-line stubs in parallel (shorted at closed ends, open at an end off the plane),
  L′ = μ₀K(k)/K(k′), k = g/(g + 2W_e) (coplanar-strip conformal map); λ/2 (λ/4 with an open end) resonance.
- Ground bounce V = L·ΔI/t_r.

## Deliberate choices — ask before changing
- Partial (not loop) inductance for the uniform strip: it is what sets the voltage between two points of one
  conductor; the page states it is an upper estimate when a signal current runs close by (builder 2026-11-28).
- In "under a trace" mode the inductance is L_p − M; the resistance uses Ott's distribution. Floored at 0
  against rounding (it never went negative in tests).
- Slot: two estimates shown — the slot-line stub model and Hall, Hall & McCall (2000) ch. 6, 5·D·ln(D/W) nH
  (D = half the slot length, or the distance to the closed end of a split; W = slot width; definitions as
  reported by the reviewer, not checked against the book). They differ 2–4×; "Slot estimate" chooses, default
  the larger (conservative). W_e capped at the slot length. FOR THE USER TO DECIDE (reviewer, 2026-11-28).
- W_e (copper beside the slot) is an input because L′ is log-divergent for an infinite plane.
- Solve-for: strip width, strip length, slot length (Brent), edge time and current step (closed form). Slot
  length with an open end has no effect on L → explained error; switching ends to "open" leaves that solve.
- Other calculators model a plane strip as µ₀·h·ℓ/w (a plane pair); that is the plane-pair page's L_edge, so
  it is not repeated.
- Default: a 20 mm × 5 mm neck, 100 mA in 1 ns → 1.06 V (warns: the lesson is that necks are inductive).

## Sources
- Surface impedance formula — standard (Ramo/Whinnery/Van Duzer; Paul), from memory; **verified** limits in tests.
- Ott ground-plane current distribution — from memory; normalisation and limits checked in tests.
- Filament mutual partial inductance and the strip average (Ruehli 1972; Paul 2010) — from memory, **verified**
  against an independent Python tanh-sinh double integral (4e-8) and Grover's thin-tape formula.
- CPS / slot-line L′ = μ₀K(k)/K(k′) (Gupta, Garg, Bahl, Bhartia) — from memory; K checked by quadrature.
- Bogatin ground bounce V = L·dI/dt — standard.

## Known limits and open items
- Slot inductance vs a 2-D/3-D field solver not benchmarked (estimate maybe ±30 %).
- Strip partial inductance assumes uniform current (in strip mode) and zero thickness.
- No mutual coupling between several return paths; no plane resonances (see plane-pair page).

## Review history
- (review) slot model 2–4× below published estimates (default 2.58 nH vs Hall–Hall–McCall ≈ 10 nH; Ott 5–10 nH) and L′ fell without limit with W_e (W_e = 1 m → 1.5 nH) — W_e capped, HHM shown, larger used by default, accuracy stated.
- (review) d = 0.5 mm: "signal trace" label overlapped "d 500 µm" — labels move below the trace for short d.
- (harness, high) ◎ slot length with an open end → error; onSolve now closes the slot ends (help text says so).
- (harness) target exactly at w = 10 µm → "brent: root not bracketed" (exp(log) rounding) — end values now computed the same way.
- (harness) "return current" label overlapped the legend for a slot crossing near its open end — moved above.
- (builder) Python reference's spread integral was inaccurate for h ≪ w (tanh-sinh nodes at the ends) — fixed in the reference.

## Changelog
- 0.1.0 (2026-11-28) — first release: plane strip / slot crossing return-path impedance, skin effect, ground bounce, solves.
- 0.1.1 (2026-11-29) — section notes cut to the few that state a convention or a rule across values (style guide §4).
