# H-Bridge Selection — design notes

<!-- Read this before changing the calculator. Update it whenever you make a design choice.
     Version: the calculator's `version` in def.ts (SemVer: MAJOR.MINOR.PATCH). -->

**Id:** `motor/h-bridge-selection` · **Version:** 0.1.1 · **Files:** `model.ts` (shared bridge model + driver presets), `bridge-fields.ts` (shared bridge inputs), `def.ts`, `diagram.ts`, `theory.ts`, `index.ts`, `tests/calc-h-bridge-selection.test.ts`

## Purpose and scope
Choosing an H-bridge for a brushed DC motor: start-up/stall current, the voltage rating with bus rise, losses and T_J
at the continuous current, and a pass/fail table of five integrated drivers (and of the MOSFET presets in discrete
mode). The detailed operating-point loss/thermal analysis (ripple, slow/fast decay, θ_JA solve) is the
motor-driver-power page, which imports `model.ts` and `bridge-fields.ts` from here.

## Model and why
- Stall/start-up I = V_bus/(R_M + R_HS+LS) (cold resistances; bipolar: (V − V₀)/(R_M + r)).
- Per-switch conduction s·I²·R(T_J), R linear in T (α); switching ½·V·(I_v·t_r + I_pk·t_f)·f on the hard-switched
  device (TI SLVSF66A eq. 12–13, SLVA504A eq. 2); dead-time V_F·t_dt·f·(I_pk + I_v); quiescent V_M·I_VM.
- Discrete MOSFETs: edge energy from gate charges via `../mosfet-dissipation/model.ts` `edges()` (SLUA618A) plus
  C_oss·V² + Q_rr·V; gate power Q_g·V_drv·f per gated FET goes to the driver, not the FETs.
- T_J closed form (linear in T), runaway when θ·α·P_cond,25 ≥ 1. IC: one die; discrete: hottest FET.
- This page runs forward PWM, slow decay, no ripple (I_rms = I_cont); the ripple/decay detail lives on the other page.

## Deliberate choices — ask before changing
- Separate high-side and low-side resistances where the data sheet gives them (reviewer 2026-11-30); L298 fit per
  transistor: source 0.7 V + 0.65 Ω, sink 0.7 V + 0.5 Ω; L298 I_q 25 mA = half the whole-chip 50 mA.
- DRV8833 and L298 are two-bridge packages: θ_JA is the package value and only one bridge's loss is counted (note).
- Driver presets only where the data sheet was read (Nov 2026): DRV8833, DRV8871, DRV8874, L298, VNH5019A-E. TB6612FNG
  was dropped: no θ_JA, no R_on tempco, logic-supply current only (builder, 2026-11-30).
- Null data-sheet values stay null: DRV8871 has no t_r/t_f (switching loss excluded, note shown); DRV8833/L298 have no
  body-diode V_F (dead-time diode loss excluded); VNH5019A-E has no single θ_JA (copper-area curve) → its table T_J
  is "board" (yellow) and the user's θ_JA is used when selected.
- Tempco α: DRV8874 ×1.25 at 85 °C (its own example); DRV8871 0.565 → 0.72 Ω taken at T_J ≈ 80 °C (the example's
  58 °C is the ambient; using it would give 0.83 %/°C);
  DRV8833 and VNH5019A-E typical-25 °C → maximum-hot envelope (conservative); L298 α = 0 (no data).
- L298 total drop fitted V₀ + r·I through the typical 1 A (2.55 V) and 2 A (3.7 V) points, split equally over HS/LS.
- Bus rise % and V_DS use % are user design margins, not standard values (defaults 20 % and 80 % are builder choices).
- Table thresholds: yellow when T_J within 20 °C of T_J,max or peak above 80 % of the rating (builder choice).
- The T_J limit is a design value, so editing it does not switch a preset to Custom.
- iCont solve: when the bridge stays below T_J,max even at stall, the answer is the stall current with a note.
- Custom driver: always a MOSFET bridge (V₀ hidden).

## Sources
- TI DRV8874 SLVSF66A (verified, PDF read): R_DS(on) 100+100 mΩ, t_r = t_f = 150 ns, t_dead 100 ns, V_SD 0.9 V,
  I_VM 3 mA, R_θJA 36.0 °C/W (PWP), 6 A peak, 4.5–37 V (abs 40 V), f_PWM ≤ 100 kHz, power example eq. 8–22.
- TI DRV8871 SLVSCY9B (verified): HS 307 + LS 258 mΩ, 3.6 A peak, OCP 3.7 A min, R_θJA 41.1, 6.5–45 V (abs 50),
  2 A rms measured on FR-4, example 0.8 A × 0.72 Ω = 0.46 W.
- TI DRV8833 SLVSAR1E (verified): HS+LS 360 mΩ typ, 600 mΩ max at 85 °C, 1.5 A rms/2 A peak, R_θJA 40.5 (PWP),
  t_r 180/t_f 160 ns, t_dead 450 ns, 2.7–10.8 V; its 50 kHz is the internal chopping PWM (no input limit used).
- ST L298 DS0218 rev 5 (verified): V_CE,sat, 2 A DC / 3 A non-repetitive, R_θJA 35 (Multiwatt15), T_op ≤ 130 °C,
  I_S 50 mA, source t_r 0.7/t_f 0.2 µs, f_c 40 kHz max.
- ST VNH5019A-E DocID15701 rev 11 (verified): RON HS 12 + LS 6 mΩ typ, 26.5 + 11.5 max, 30 A, 5.5–24 V (41 abs),
  t_r = t_f = 1 µs (LSD), V_f 0.6 V, 20 kHz, I_S 4 mA on.
- TI SLVA504A (verified): per-FET loss tables; Mohan, Undeland & Robbins (from memory) for eq. 2-6 and blanking time.

## Known limits and open items
- No body-diode reverse recovery for integrated drivers; no transient (start-up) thermal check: the peak rating is
  taken as the start-up limit.
- Overlap with motor-driver-power is intentional at the level of the shared model; this page is the screening view.

## Review history
- 2026-11-30 review: DRV8833 fMax 50 kHz was its internal chopping frequency → input-PWM check dropped (f 60 kHz no longer fails).
- 2026-11-30 review: L298 I_S 50 mA is whole-chip → 25 mA per bridge (at 24 V it overstated P_q by 0.6 W).
- 2026-11-30 review: DRV8871 α — the example's 0.72 Ω is at 58 °C ambient / 80 °C junction; T_J ≈ 80 °C used (0.50 %/°C, 0.83 at 58 °C).
- 2026-11-30 review: HS and LS split equally (DRV8871 showed 282/282 mΩ; VNH5019 slow decay at D 0.5 was 18 instead of 15 mΩ·I²) → separate R_HS, R_LS.
- 2026-11-30 review: two-bridge packages (DRV8833, L298) ignored the second bridge's heat → note added.
- 2026-11-30 review: changing Construction reset solve-for to T_J → kept.
- 2026-11-30 review: duty 0 % gave "(2400000000 %)" in the dead-time warning → skipped at zero mean voltage.
- 2026-11-30 review: "already reaches runaway" wording at zero current → own sentence.

## Changelog
- 0.1.0 (2026-11-30) — first release: stall/voltage requirements, losses and T_J, five driver presets, discrete MOSFETs, H-bridge drawing with current paths.
- 0.1.1 (2026-11-30) — review fixes: separate R_HS/R_LS (state keys rHs/rLs; old rPath is split in sync), DRV8833 no input-PWM limit, L298 I_q per bridge, DRV8871 tempco temperature stated, two-bridge note, solve kept on construction switch, 0 % duty warning, runaway wording; path band drawn as segments.
