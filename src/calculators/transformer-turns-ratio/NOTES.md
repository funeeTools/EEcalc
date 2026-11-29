# Transformer Turns Ratio — design notes

<!-- Read this before changing the calculator. Update it whenever you make a design choice.
     Version: the calculator's `version` in def.ts (SemVer: MAJOR.MINOR.PATCH). -->

**Id:** `power/transformer-turns-ratio` · **Version:** 0.1.0 · **Files:** `model.ts`, `def.ts`, `theory.ts`, `index.ts`, `tests/calc-transformer-turns-ratio.test.ts`

## Purpose and scope
Two-winding transformer: turns ratio ↔ voltages ↔ currents ↔ reflected impedance; solve N₁, N₂, V₁ or V₂, or N₂
for an impedance match. Optional winding R and leakage X (regulation, copper loss), magnetising inductance and
core loss (input current, PF, efficiency), and a Faraday flux check (4.44 f N B A sine, 4 f N B A square).
Not covered: multi-winding / centre-tapped designs, core-loss curves, winding capacitance, saturation
behaviour, wire sizing; flyback (gapped, energy-storing) transformers → `power/flyback-converter`.

## Model and why
- Approximate (cantilever) equivalent circuit referred to the primary (Fitzgerald §2.4, Chapman §2.5):
  Z_eq = R₁ + a²R₂ + j(X₁ + a²X₂) in series; L_m and R_c = V₁²/P_core at the primary terminals.
- Current load at cos φ: exact phasor quadratic for V₂′; impedance load: complex divider. Both exact for this
  circuit (Python cross-check uses bisection on |V₂′| and complex arithmetic: 260 points, worst 2e-14).
- Loaded-target turns by Brent over the field range; V₂(a) is not monotone (rises, peaks, falls), so the root
  nearest the ideal ratio V₁/V₂ is taken; out of reach → error with the peak voltage.

## Deliberate choices — ask before changing
- V₂ box is “given at” full load (default when there is a load and winding impedance) or no load (plain ratio).
  Builder 2026-11-28: a mains transformer’s rated V₂ is at full load.
- Load as current & PF or impedance & PF. Switching between them keeps the operating point (sync keeps the hidden
  form consistent), so the page never errors on that switch (harness high flag fixed).
- Solved turns are exact (not rounded); the card shows the V₂ after rounding to whole turns.
- Magnetising branch does not affect V₂ (cantilever approximation; stated in a note).
- No B_max presets (no single datasheet value fits “silicon steel” or “ferrite”); the help gives typical ranges.
- Departures from other calculators: their “coupling factor = efficiency” output was left out (it is not the
  coupling coefficient); efficiency comes from copper + core loss instead of being an input.
- Default: 230 V → 12 V at 4 A, N₁ = 1200, R₁ 50 Ω / R₂ 0.15 Ω, L_m 50 H, 2.5 W core loss, A_e 6.25 cm²,
  B_max 1.4 T: a small 50 VA EI mains transformer (typical values, not a specific datasheet). Solves N₂ = 69.21.
- Regulation warning only above 25 % (small mains transformers are 10–25 %).
- Kept harness flags: medium roundtrip when a state sits on the starved branch of V₂(a) (e.g. N₁ at its minimum)
  — the solve returns the normal root by design; error-after-edit for typed impossible numbers.

## Sources
- Fitzgerald, Kingsley & Umans, Electric Machinery 6e, Ex. 2.6 (50 kVA 2400:240 V, feeder 0.30 + j1.60 Ω,
  Z_eq,H = 1.42 + j1.82 Ω, rated current at 0.8 PF lag → V_B ≈ 2329 V on the HV side): reproduced as 232.83 V —
  book values from memory, consistent to 0.03 %.
- Chapman, Electric Machinery Fundamentals §2.5–2.7 — from memory.
- McLyman, Transformer and Inductor Design Handbook ch. 1/7 (4.44 / 4.0 form factors) — from memory; the 4.44 is
  2π/√2 exactly from Faraday’s law.
- Ferrite example uses A_e ≈ 76 mm² (ETD29-size) — from memory, labelled “about”.

## Known limits and open items
- Leakage reactance in Ω at the operating frequency (not inductance), as textbooks give it.
- The drawing reuses `transformer()` from `flyback-converter/diagram.ts` (read-only import; a shared symbol is a
  known open item).

## Review history
- (builder) Harness: rounding note showed “V₂ NaN V”, unreachable message showed “NaN V” at tiny V₁; fixed.
- (builder) Harness: switching the audio example to a current load errored (4 A through 150 Ω); fixed by
  converting the load.
- (review R) default → Load None → Current changed I₂ 4 → 3.652 A and N₂ 69.21 → 68.58 (converted from a stale
  impedance): conversion now only between Current and Impedance (state `lastLoad`, set by sync).
- (review R) Diagram drew L_m after R₁/X₁ (T circuit); moved to the primary terminals (cantilever, as modelled).
- (review R) “most the windings can deliver” came from the scan sample (1.544 vs 1.548 V); refined by golden-section
  search. A target below the turns range now says “the lowest it reaches is …” instead.

## Changelog
- 0.1.0 (2026-11-28) — first release: turns ratio solves, impedance match, regulation with winding impedance, magnetising current, flux check.
- 0.1.1 (2026-11-29) — section notes cut to the few that state a convention or a rule across values (style guide §4).
