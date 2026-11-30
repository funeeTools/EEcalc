# Motor Heat Dissipation — design notes

**Id:** `motor/motor-heat-dissipation` · **Version:** 0.1.1 · **Files:** `model.ts`, `def.ts`, `theory.ts`, `diagram.ts`, `index.ts`, `tests/calc-motor-heat-dissipation.test.ts`

## Purpose and scope
Steady-state heat of a motor at an operating point: losses, winding temperature through one measured thermal resistance,
check against insulation-class rise limits, and the cooling-air flow. Not covered: transient/duty-cycle heating
(`motor/bldc-thermal`), loss segregation and IE classes (`motor/motor-efficiency`), winding temperature from a
resistance measurement (`motor/motor-winding-resistance`).

## Model and why
- P_L = P_in − P_out or P_out(1/η − 1); T_W = T_A + P_L·R_th (one lumped R_th per watt of total loss, as a heat run gives it).
- Rise limits by rule and class (table in model.ts). IEC machines < 600 W fall to item 1d automatically.
- Pass = rise ≤ coolant-corrected limit: below 40 °C (to 0 °C) + (40 − θ_a)(1 − [T_ref − (40 + limit)]/80) (NEMA: the full
  difference when ≤ 5 K; T_ref = class + 10 K for SF 1.15), verified from the NEMA deck; above 40 °C − (θ_a − 40)
  (IEC 60034-1 Table 10, from memory).
- Air: ideal-gas density at the inlet temperature, sea-level pressure, c_p 1007 J/(kg·K).

## Deliberate choices — ask before changing
- No hot-spot allowance is applied (none could be quoted from a source); the class temperature is shown as a margin
  against the average winding temperature, with a note that the hot spot is hotter (builder, 2026-11-30).
- NEMA SF 1.15 and encapsulated have no class-H rise in the source: the page shows "—" and warns, it does not invent one.
- Thermal ladder from `thermalLadder` (mandatory); motor with P_in/P_out on the left, heat arrow into the source.
- The "Losses from" select carries the losses across (P_in = P_out/η and back): harness high flag 2026-11-30.
  Typed numbers that push T_W or T_A outside the field limits (P_out max, ×10) stay errors (legitimate medium flags).
- Status badge WITHIN LIMIT / OVER LIMIT (pass/fail verdict page).

## Sources
- IEC 60034-1:2010 Table 7 (clause 8.10.1) and Table 4 (40 °C coolant): **verified** (law.resource.org copy, 2026-11-30).
- NEMA "NEMA vs. IEC Motor Standards" deck (MG 1 rises by SF/enclosure, class temperatures): **verified**; MG 1 clause numbers not.
- Incropera 6th ed. Table A.4 c_p = 1.007 kJ/(kg·K) at 300 K: from memory. R_air = 287.05 J/(kg·K): from memory (8.314462618/0.0289647).
- "Life halves per 10 K" rule of thumb in the over-temperature warning: from memory (Montsinger/Arrhenius rule), stated as "roughly".

## Known limits and open items
- One lumped R_th; no copper/iron split, no load-dependent cooling (a self-ventilated motor cools worse at low speed on a VFD).
- Altitude only as a note (no pressure input).

## Review history
- 2026-11-30 review: Cooling-air solve with P_out 300 kW, R_th 0.085 K/W returned T_A = −2588 °C and negative air density — now an error below −273.15 °C.
- 2026-11-30 review: Coolant below 40 °C did not raise the rise limit: class F at 25 °C with 110 K showed OVER LIMIT; the IEC/NEMA increase (40 − θ_a)(1 − [T_class − (40 + limit)]/80) (NEMA: full difference up to 5 K) is now applied.

## Changelog
- 0.1.0 (2026-11-30) — first release: losses, winding temperature, IEC/NEMA rise-limit check, cooling air flow.
- 0.1.1 (2026-11-30) — coolant-corrected rise limit below 40 °C, error for an impossible cooling-air solve (review).
