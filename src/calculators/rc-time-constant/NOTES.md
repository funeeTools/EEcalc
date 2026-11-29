# RC Time Constant — design notes

<!-- Read this before changing the calculator. Update it whenever you make a design choice.
     Version: the calculator's `version` in def.ts (SemVer: MAJOR.MINOR.PATCH). -->

**Id:** `general/rc-time-constant` · **Version:** 0.2.0 · **Files:** `model.ts`, `def.ts`, `theory.ts`, `index.ts`, `diagram.ts`, `tests/calc-rc-time-constant.test.ts`

## Purpose and scope
RC charge or discharge between any two voltages (V₀ to V∞): τ, time to reach a threshold, voltage at a time, R or C for a design target, and the RC corner frequency with a low-pass/high-pass Bode plot. Optional extra resistor at the capacitor node (pull-up to V_pu, pull-down, or both; push-pull or open-drain source) and a Waveform graph (square/PWM or sine source) with steady-state ripple, average and gain.

## Model and why
- v(t) = V∞ + (V₀ − V∞)e^(−t/τ), τ = RC; t(v) = τ·ln[(V₀ − V∞)/(v − V∞)]. Single-pole filter f_c = 1/(2πRC) (Horowitz & Hill §1.7).
- Every inversion is an exact rearrangement, so a solved R, C, t or V_th typed back reproduces the target.
- Ideal source, ideal capacitor (no leakage, ESR, dielectric absorption), no load on the node.
- Extra resistors: Thévenin reduction of the node, V_T = Σ(V/R)/Σ(1/R), R_T = R∥R_pu∥R_pd, τ = R_T·C. Source fields are now the source before/after the step; the capacitor's own start and final voltages are results.
- Waveform: square = exact piecewise exponentials, steady state as the fixed point of the one-period affine map (expm1 for τ ≫ T); sine = single-pole steady state k·A/√(1+(ωτ)²) at lag atan(ωτ), plus the decaying transient for start-up. The source sine is M − A·cos ωt between V₀ and V∞, so it starts at V₀.
- Accuracy: extra-resistor step, open-drain release, square-wave min/max/mean and sine min/max match an RK4 integration of C·dv/dt = Σ(V_k − v)/R_k to 7–9 digits (scratch script, values in the tests).
- Accuracy: the maths matches an independent reference to 1e-9 (200 random cases, every solve-for, both target types) and an RK4 integration of a 1 V → −2 V step to 1e-12.

## Deliberate choices — ask before changing
- **Solve-for set:** `t` (default), `vth`, `r`, `c`. For R and C a `target` select picks "V_th at time t" or "τ"; ◎ on the green τ makes τ the typed target. (builder)
- **Unreachable threshold** (wrong side of V∞, past it, or equal to V₀): t is `null` and the page warns. It is never NaN. The input box shows "—" but the state keeps its last t, so a round trip from that state "fails" on purpose. A threshold that cannot be designed for gives an error. (builder, harness flag kept 2026-11-23)
- **Asymptote warning beyond 3τ (95 %)**, to match the page's own advice "use a threshold below about 95 %". It had fired only past 99 %. (reviewer, 2026-11-22)
- **One rule for "Charging" vs "Discharge"** (does |V| grow, shrink or stay the same) drives the summary and the graph title, so `{v0:-5, vInf:0}` reads "Discharge" in both. (reviewer, 2026-11-22)
- **Unit lists include ps, GΩ, mF, F.** A solved C of 1 F had shown as "1e+6 µF". τ or t above 9999 s stays in s because no readable larger unit is meant; the harness "unreadable" flag there is legitimate (comment in def.ts). (builder, 2026-11-23)
- **t input is labelled "Time after step"**, with help covering both its meanings (result or given). (reviewer fix, 2026-11-22)
- Charging efficiency is stated as exactly 50 % from 0 V and (V∞+V₀)/(2V∞) in general, not "at best 50 %". (reviewer, 2026-11-22)
- E12/E24/E96 rounding of a solved R or C also shows the τ and time to V_th that value gives.
- The τ-multiples table and the "R = small / C = small / R > 10 MΩ" notes are reference/advice only. The table is deliberately not row-toned (reference data). (coordinator, 2026-11-23)
- Diagram "Circuit": step source → R → v_C(t) → C → GND. Solved: R or C; τ unless it is the target; V_th when solving it; t when solving t or when τ is the target. Red: R above 10 MΩ, V_th never reached or beyond 3τ, t shown as "never". (builder, 2026-11-22; labels set by coordinator)

- **Extra resistor section** (user request 2026-11-28): None / Pull-up / Pull-down / Both, R_pu, V_pu, R_pd. "Source type" push-pull or open-drain was added by the builder as the common debounce / open-drain / I²C case: the source is open at the higher of its two levels (that level's value is unused). A sine is always push-pull. (builder, 2026-11-28)
- **V₀ / V∞ relabelled** "Source before step" / "Source after step", since with an extra resistor the capacitor no longer reaches them. Without an extra resistor nothing changes numerically. (builder, 2026-11-28)
- **Solved R with an extra resistor is numeric**: log scan 1 mΩ–1 TΩ at 32/decade plus the closed-form resistances where V_th equals the start or final voltage (edges of the reachable band), bisection of every bracket, edge location at finite/NaN boundaries, and a golden-section search of dips that do not change sign (root pairs straddling a peak). All roots are listed in a note. C stays exact. τ target with an open-drain release is an error (R is not in the circuit then). (builder, 2026-11-28)
- **f_c and the Bode plot use the linear (push-pull) network**, R∥extra, with low-pass DC gain k = R_eq/R, also for an open-drain source (which is not linear), so they agree with the sine waveform and do not change with the step direction; the subtitle and f_c note say so. The −3 dB line is relative to the DC gain. (builder; review changed open-drain from the step's τ, 2026-11-28)
- **Solved R with several roots** (e.g. 386 Ω and 10 kΩ both reach 2.5 V in 24.4 µs with both pull resistors): keep the R entered before when it is itself a root; otherwise prefer a root whose threshold is 5–95 % of the way along the curve, then the one nearest the R entered before; all roots are listed in a note. A threshold under 5 % into the step warns (the divider sets the start voltage, so tolerances dominate). (builder after fuzz harness and review, 2026-11-28)
- **No-root errors say why**: threshold never crossed for any R; target too short even at 1 mΩ (use a smaller C); or capped by C × (pull resistors in parallel). (review, 2026-11-28)
- **Underflowed waveform values** (|v| < 1e-12 × the largest level) show as 0 V. (fuzz harness, 2026-11-28)
- **Energy dissipated in R** (½C·ΔV²) is hidden with an extra resistor: steady current flows through the divider forever, so it no longer applies. (builder, 2026-11-28)
- **Waveform section** (user request 2026-11-28): Square (PWM) / Sine, f, duty (square), steady state or start-up from rest at V₀. The graph tab is "Waveform"; it does not change the step results. Sample budget ~8000 points. (builder, 2026-11-28)
- **Waveform levels are V₀ and V∞** (user decision 2026-11-28): the square wave is at V∞ (Source after step) for the duty fraction and at V₀ for the rest; the sine swings between them starting at V₀; start-up settles at V₀. Open-drain is open at the higher of the two, as in the step. Separate low/high level fields were removed. **Always 4 cycles** (user decision 2026-11-28; the Cycles shown field was removed).

## Sources
- Alexander & Sadiku ch. 7; Horowitz & Hill 3e §1.4 and §1.7; Nilsson & Riedel ch. 7; IEC 60063 (E-series). Standard textbook relations; no record that the books were opened, so **treated as from memory**. The numbers are checked by an independent Python reference (see above) and by the standard figures: 63.2 % at τ, 50 % at 0.693τ, 90 % at 2.303τ, 10–90 % rise 2.197τ, −3.01 dB and ±45° at f_c.
- The reference calculator was consulted only for its feature list.

## Known limits and open items
- No source resistance model (add it to R). Leakage and loads go in as a pull-down.
- No diode across R (fast discharge / asymmetric timing) yet: it is non-linear.

## Review history
- 0.2.0 review (2026-11-28, independent RK4 reference, 2,980-case R-solve fuzz, 1,325-state extremes sweep): R solve missed roots in a reachable band narrower than a grid step and root pairs around a peak → closed-form band edges + dip search; near-degenerate root chosen without warning → 5–95 % preference + warning; no-root error advice pointed the wrong way → three causes; open-drain f_c changed with step direction → push-pull network; R > 10 MΩ warning used (V∞ − V₀)/R and fired for a released source → (V∞ − v_C(0))/R, skipped when released; start-up note printed "4.6e+26 cycles"; square min/max notes assumed V_H > V_L; −3 dB line label; V_th help, τ label, unreached() wording and τ formula with extra resistors, "−0.00", huge fractions.
- Asymptote warning fired only past 99 % but advised staying below 95 % / 3τ → warning now beyond 3τ.
- Efficiency wording "at best 50 %" → exact statement.
- `{v0:-5, vInf:0}`: summary said "Discharge", graph title "Charging curve" → one rule.
- Capacitor note called −20/+80 % typical of electrolytics; that is Y5V/Z5U ceramics; aluminium electrolytics are about ±20 %.
- t input kept "Time to threshold" when V_th was the unknown → relabelled.
- Solved C = 1 F displayed as "1e+6 µF" → ps/GΩ/mF/F units added.

## Changelog
- 0.1.0 (2026-11-26) — first numbered version. Before that: built 2026-11-22, reviewed and fixed 2026-11-22 (warning threshold, labels, capacitor note), circuit diagram added 2026-11-22, mode-switch harness 2026-11-23 (readable units, expected-flag comments).
- 0.1.1 (2026-11-28) — errors rewritten in the §5b format (short message + Notes explanation); compute now returns error reports instead of throwing; limit notes on R, C and t.
- 0.2.0 (2026-11-28) — Extra resistor section (pull-up, pull-down, both; push-pull or open-drain source) and Waveform section with a Waveform graph (square/PWM or sine, steady state or start-up); V₀/V∞ renamed to source before/after step; the waveform switches between V₀ and V∞ for a fixed 4 cycles; four new examples. Mode-switch harness run and independent review (fixes listed under Review history).
- 0.2.1 (2026-11-29) — section notes cut to the few that state a convention or a rule across values (style guide §4).
