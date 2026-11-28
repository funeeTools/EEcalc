# Supercapacitor Backup — design notes

<!-- Read this before changing the calculator. Update it whenever you make a design choice.
     Version: the calculator's `version` in def.ts (SemVer: MAJOR.MINOR.PATCH). -->

**Id:** `power/supercapacitor-backup` · **Version:** 0.1.0 · **Files:** `model.ts`, `def.ts`, `diagram.ts`, `theory.ts`, `index.ts`, `tests/calc-supercapacitor-backup.test.ts`

## Purpose and scope
Hold-up of a supercapacitor (EDLC) bank after the supply fails, for a constant-power (DC-DC) or constant-current (LDO/direct) load, with ESR drop, leakage, converter efficiency, n_s × n_p banks, capacitance/ESR end-of-life factors and recharge times. Solves for hold-up time, cell capacitance, the lowest voltage reached, or the charge voltage. `general/capacitor-energy` also has a constant-power hold-up (no leakage, no CC load, no balancing); it was not imported because this page needs leakage and a CC load, but the closed form is the same and is used as a test.

## Model and why
- C dv/dt = −(i + I_leak), v_t = v − iR; CP: i = 2P/(v + √(v² − 4RP)) (stable root), CC: i = I. Leakage flows inside the cells (no ESR drop).
- End: v_end = V_min + IR (CC) or V_min + PR/V_min (CP); if V_min < √(PR) the converter collapses at the maximum-power point v = 2√(PR) (reported, warned; not an error).
- t = C∫dv/(i + I_leak): CC closed form; CP 48-point Gauss–Legendre after v = v_end + Δ·u² (removes the √ behaviour at the collapse point). Matches the closed form to 1e-12 (no leakage) and an independent Python composite-Simpson/closed-form reference to 5e-10 (220 random states, all four modes).
- Energies: released ½C(V₁² − v_end²) = to terminals + ESR loss + leakage loss (checked in a test).

## Deliberate choices — ask before changing
- Cell capacitance is solved exactly by scaling (t ∝ C); V_min and V_start by Brent on the same integral. Next E6 value shown for the capacitance (supercap catalogues largely follow E3/E6 plus a few odd values).
- Capacitance kept (f_C, %) and ESR growth (k_ESR, ×) default to 1 (as new); a note asks for end-of-life values. Defaults: 2 × 10 F 2.7 V cells, 50 mΩ, 20 µA, 5 V → 2 V, 2 W at 90 % — illustrative, not a specific part.
- Leakage is constant (datasheet 72 h value); the note says it is higher just after charging.
- Recharge times use the constant charge current minus leakage (load off during recharge).
- Error vs answer: the CP "ESR too high to start" (V_start² < 4RP) and "start not above the stop voltage" are errors; the collapse before V_min is an answer with a warning.
- Other calculators' features covered: backup time with PASS/CHECK-like target (here as solve-for), usable energy, charge time (here from a real charge current, not a convention), self-discharge (here datasheet leakage), standard values (E6), last-gasp/RTC/ride-through examples. Their constant-current-only model is replaced by CP + CC with ESR.

## Sources
- IEC 62391-1 (definitions/test methods of C, ESR, leakage) — from memory.
- Maxwell / Eaton sizing application notes (t = C(V₁² − V₂²)/2P, balancing practice, life vs voltage/temperature) — from memory, not re-read.
- Miller & Burke, ECS Interface 2008 — from memory.
- KVL/charge-balance derivation — derived here; checked against the closed form and Python.

## Known limits and open items
- No temperature model of C/ESR (user factors only); no charge-redistribution (fast-pulse) effects; converter efficiency is constant over the input range.
- Balancing is a note (no balancing-resistor sizing; would need a leakage-spread figure).

## Review history
- (harness, high) RTC example (30 Ω cell) → Load type = constant power asked the leftover 2 W → load type switch now carries the load over at the mean bank voltage; RTC example sets 10 µW.
- (harness, high) V_min solve with zero possible hold-up printed "Infinity × as much" → separate explanation when the maximum hold-up is 0.
- (harness, medium) solved hold-up shown as 0.00026 d / 2e-6 ms → `sync` picks a readable time unit (ns…d).
- Kept flag: roundtrip V_min from the 'esr-limit' example (below the collapse point every V_min gives the same time; comment in def.ts).
- (review 2026-11-28) ESR 0, V_min 0, constant power → "Current at the end = Infinity A" (and NaN in the terminal-voltage trace) → null, "unbounded", trace guarded.
- (review, §5a) defaults, solve V_min, Load type → constant current → constant power: 2 → 2.02 W, V_min 2.000 → 1.943 V → the conversion pair is remembered (`loadPair`), switching back restores the entered load exactly.
- (review) constant current with I·ESR ≥ V_start in the V_min solve said "only 0 s" → names the ESR drop.
- (review) leakage was a bank figure among per-cell inputs and not scaled by n_p → now per cell, bank leakage = n_p × I_leak (series cells share it).
- Reviewer re-derived the constant-power closed form and confirmed it.

## Changelog
- 0.1.0 (2026-11-28) — first release: CP/CC hold-up with ESR, leakage, bank and end-of-life factors; solve t, C, V_min, V_start.
