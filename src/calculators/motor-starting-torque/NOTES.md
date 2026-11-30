# Motor Starting Torque — design notes

**Id:** `motor/motor-starting-torque` · **Version:** 0.1.1 · **Files:** `model.ts`, `def.ts`, `theory.ts`, `diagram.ts`, `index.ts`, `tests/calc-motor-starting-torque.test.ts`

## Purpose and scope
Starting an induction motor: starting torque and current for DOL, star–delta, autotransformer and soft starter, the
breakaway check, and the run-up time with the load inertia (or the largest inertia for a time). Not covered: the
running operating point and power flow (`motor/induction-motor-slip`), the current waveform and protective devices
(`motor/motor-inrush-current`), VFD starting (`motor/vfd-motor-speed`).

## Model and why
- Equivalent-circuit mode imports `torqueAt`/`operate` from `induction-motor-slip/model.ts` (shared model, not copied).
- Catalogue mode: Kloss through rated and breakdown points (stable branch) + straight line breakdown → T_LR.
  Rejected: one Kloss curve through T_LR and T_b (gives 0.3 × T_N at rated slip for typical data) and a Kloss through
  rated/breakdown alone (0.8 × T_N at standstill instead of the catalogue 2.3 ×).
- Torque ∝ V² at every slip; line-current ratios 1, 1/3, k², u.
- Run-up: scan for the crossing (4000 steps + bisection), Simpson (2000 intervals) up to min(n_N, 0.98·n_x).
  Reduced voltage held to 98 % of its own crossing, then full voltage (changeover); changeover transient ignored.

## Deliberate choices — ask before changing
- Verdict: NO START (T_st ≤ T_L0), HANGS (full voltage cannot reach 95 % of n_N), else STARTS. A reduced-voltage
  start that stalls early is a warning (below 80 % of n_N), not a failure: the starter then switches to full voltage.
- Code letter uses the top of the band (worst case); V uses 22.4 kVA/hp ("and up").
- Table row tones: yellow when T_st < 1.3·T_L0 (margin for a supply dip: −10 % voltage ≈ −19 % torque) or changeover
  below 80 % speed. Thresholds are the builder's, stated in the table note.
- Solve: run-up time (analysis) and largest inertia (linear in J). In "largest inertia" a non-start is an error
  (no inertia works); in analysis it is a result with a NO START / HANGS status, not an error.
- Harness 2026-11-30: one high flag kept — ◎ on the inertia in the "soft starter does not start" example gives the
  no-start error; legitimate (§5a: ◎ clicks report their own errors). Medium flags are typed values (f ÷ 10 puts n_N above
  n_s, J at its limits gives run-up times outside the field range): legitimate.
- Long run-up (> 10 s) warning mentions the overload class 10 trip time (IEC 60947-4-1, from memory).
- Defaults: 15 kW 4-pole 400 V 50 Hz IE3-like ratios (I_LR/I_N 7, T_LR/T_N 2.3, T_b/T_N 2.8), fan load 0.9 T_N, J 2.5 kg·m².

## Sources
- Code letters A–H: **verified** (US DOE Motor Systems Tip Sheet #6, Table 1 — A–H only; its J–L are shifted, not used;
  A–D and V also EEPower citing NEC 430.7(B)). J–U: **from memory**, consistent with the R20 series and DOE's 12 % step.
- Reduced-voltage ratios, acceleration integral: Chapman §7-9, Hughes & Drury — from memory (textbook standard results).
- Kloss formula: from memory (Boldea & Nasar). Chapman equivalent-circuit data: via the induction-motor-slip page.

## Known limits and open items
- No pull-up torque input for catalogue mode (would improve the run-up estimate); no supply impedance / voltage dip.
- Soft starter modelled as a fixed voltage, not a ramp or current limit.
- Catalogue mode has no current-vs-speed curve (no data for its shape); the current graph shows in circuit mode only.

## Review history
- 2026-11-30 review: Code-letter top used the next letter's lower bound (G → 6.30, note "code letter H (top of G)") — now 6.29 (NEC 430.7(B) style); V worded as the bottom of the open band.
- 2026-11-30 review: Soft-no-start example showed "changeover at 0 rpm" — no changeover when the motor does not start.
- 2026-11-30 review: Help said run-up to rated speed while it runs to min(n_N, 0.98·n_x) — help and theory corrected; warning added when the Kloss breakdown clamps to standstill (n_N 1000 rpm, 4-pole 50 Hz).

## Changelog
- 0.1.0 (2026-11-30) — first release: four starting methods, code letters, breakaway check, run-up time / max inertia.
- 0.1.1 (2026-11-30) — code-letter top value and wording, no changeover without a start, run-up wording, Kloss clamp warning (review).
