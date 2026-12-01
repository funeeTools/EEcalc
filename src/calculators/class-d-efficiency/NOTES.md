# Class-D Efficiency — design notes

<!-- Read this before changing the calculator. Update it whenever you make a design choice.
     Version: the calculator's `version` in def.ts (SemVer: MAJOR.MINOR.PATCH). -->

**Id:** `audio/class-d-efficiency` · **Version:** 0.1.1 · **Files:** `model.ts`, `def.ts`, `theory.ts`, `index.ts` (circuit drawn there), `tests/calc-class-d-efficiency.test.ts`

## Purpose and scope
Loss budget of a class-D output stage (full or half bridge, N channels): conduction, inductor DCR, switching edges,
C_oss, gate drive, quiescent → efficiency, heat in the amplifier and in the filter, unclipped power limit; compared
with an ideal class-B + bias stage on the same supply. Solve for the largest R_DS(on) that meets an efficiency
target. Presets: TI TPA3116D2 and TPA3255. Not covered: core loss, Q_rr, dead time, ripple beyond I_q, junction
temperature (use the thermal pages with the heat figure).

## Model and why
- AN-1070 terms per device: P_cond = I_rms²·R_DS(on); P_sw = ½·I·V_bus·(t_r+t_f)·f_sw + ½·C_oss·V_bus²·f_sw; P_gate = 2·Q_g·V_drv·f_sw.
- Applied per leg (k = 1 half bridge, 2 full bridge): one conducting switch per leg (k·R_DS·I_rms²); one hard-switched device per leg with I = mean |i| = 2I_pk/π; C_oss of both switches per leg; AN-1070's 2·Q_g·V_drv·f read as the two gates of a leg.
- Unclipped limit: TPA3116D2 SLOS708G eq. 2, (V_P·R_L/(R_L + 2R_S))²/(2R_L), R_S = R_DS(on) + DCR; half bridge V_P = V_bus/2, one R_S.
- Class AB: `supplyPower` of the power-amplifier page (ideal class B) + V_bus·I_q,AB; worst case via its `maxDissipation`.
- R_DS(on) solve is closed form (losses are linear in R_DS(on)).

## Deliberate choices — ask before changing
- **IC presets have t_r + t_f, Q_g and C_oss = 0**: the data sheets don't publish them; idle switching loss is inside I_q. A note says efficiency is then slightly optimistic at high power. No invented values. (builder, 2026-11-30)
- **TPA3116D2 preset at 24 V** because its I_q (32 mA) is specified at 24 V; the eq. 2 example uses 21 V (data-sheet feature line "2 × 50 W into 4 Ω at 21 V").
- **TPA3255 I_q = 2.5 W / 51 V = 49.0 mA**, from P_idle = 2.5 W (§7.6, 4 channels switching = the device in 2 × BTL). (The 24 mA row in §7.5 is the GVDD gate-supply current; the PVDD row is 5 mA in reset, not switching — reviewer, 2026-11-30.) The 12 V GVDD/VDD supply is a separate rail and not included.
- **P_max assumes 100 % modulation**; real parts are lower (TPA3255: 255 W at 1 % THD vs 299 W from eq. 2). Warning above 90 % of P_max. The presets show their tabulated ratings (TPA3116D2 50 W at 10 % THD, 21 V; TPA3255 255 W / 315 W at 1 / 10 % THD) beside P_max; the ×1.25 rule of TPA3116D2 eq. 2 is not used (it disagrees with both tables — reviewer).
- **Part / output-stage switches clamp P_out** only when it is above the new P_max, to 80 % of it, and remember the typed value; switching back restores it if the power was not edited (A → B → A, §5a). Typed P_out above the limit is still an error. Choosing a part also returns to the efficiency analysis (a target R_DS(on) would overwrite the part's value).
- **R_DS(on) solve is capped by the output-power limit**: a low efficiency target can allow an R_DS(on) so large the stage clips at P_out; the page then gives the largest R_DS(on) that still delivers P_out, says which limit binds (warning), and the efficiency shown is above the target (no exact round trip from such a state).
- Class-AB comparison ignores the AB stage's dropout (optimistic for AB); said in theory.
- Custom (discrete) example values (R_DS 50 mΩ, 20 ns, 20 nC, 300 pF, 12 V drive, 20 mA) are illustrative inputs, not data from a specific MOSFET.
- Inductor DCR default 20 mΩ is a user input (typical choke), not from a data sheet.
- Drawing: H-bridge (Q₁…Q₄, two L, two C, speaker) or half bridge with a DC-blocking capacitor; η and R_DS(on) above the load (solved one green), f_sw below. MOSFET labels carry only the names to keep the inductor labels clear.

## Sources
- IR AN-1070, J. Cerezo, "Class D Audio Amplifier Performance Relationship to MOSFET Parameters" — **verified** (PDF text): equations above.
- TI TPA3116D2 SLOS708G (Dec 2017) — **verified**: r_DS(on) 120 mΩ (21 V, 25 °C, pin to pin), I_CC 20 mA @12 V / 32 mA @24 V (no load or filter), 400 kHz, GVDD 6.9 V, eq. 2, §6.6 50 W at 10 % THD (21 V, 4 Ω), 4.5–26 V.
- TI TPA3255 SLASEA8A (Oct 2016) — **verified**: R_DS(on) 85 mΩ HS/LS typ, PVDD 51 V (4 Ω), f_S 450 kHz, P_idle 2.5 W (4 channels switching), 255/315 W at 1/10 % THD into 4 Ω.
- Sedra & Smith §12.3 (class B) — **from memory** (shared with the power-amplifier page).

## Known limits and open items
- No temperature dependence of R_DS(on) (user enters the hot value).
- No inductor core loss or ripple-current conduction loss beyond I_q.
- Could add a discrete MOSFET preset once a data sheet is fetched (e.g. a dual class-D MOSFET).

## Review history
- Reviewer (2026-11-30): TPA3255 24 mA misread (GVDD row) → I_q = 2.5 W/51 V; ×1.25 rule vs tables (TPA3255 ≈367 W vs 315 W) → tabulated ratings; R_DS(on) solve at 50 W, 50 % target, 1 ch, I_q 0 gave a supply error → capped at ≈0.38 Ω; discrete-rds example → TPA3116D2 part kept solving R_DS(on) and flipped to Custom → part apply sets efficiency analysis; full → half → full bridge lowered 20 W to 8.4 W for good → clamp only above the limit, restore on return. Regression tests for each.
- Builder harness (2026-11-30): only typed-number errors (P_out beyond P_max, unreachable η target, non-integer channels). Part/stage switches clamp P_out (added before the run).

## Changelog
- 0.1.1 (2026-11-30) — review fixes: TPA3255 I_q from P_idle (not the GVDD row); data-sheet ratings instead of the ×1.25 rule; R_DS(on) solve capped by the power limit; part switch → efficiency analysis; stage switches clamp/restore P_out.
- 0.1.0 (2026-11-30) — first release: class-D loss budget, efficiency and heat vs output, R_DS(on) solve, class-AB comparison, TPA3116D2/TPA3255 presets.
