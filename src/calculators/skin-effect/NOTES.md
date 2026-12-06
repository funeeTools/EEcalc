# Skin Depth & AC Resistance — design notes

<!-- Read this before changing the calculator. Update it whenever you make a design choice.
     Version: the calculator's `version` in def.ts (SemVer: MAJOR.MINOR.PATCH). -->

**Id:** `rf/skin-effect` · **Version:** 0.1.1 · **Files:** `model.ts`, `def.ts`, `diagram.ts`, `theory.ts`, `index.ts`, `tests/calc-skin-effect.test.ts`

## Purpose and scope
Skin depth and AC resistance of a conductor at frequency f, with a Conductor selector: round wire (exact
Bessel solution, internal inductance, plating thicknesses, two approximations) or PCB trace (share of the
current or loss within a depth, copper used, R_ac/R_dc by two models). Replaces `rf/skin-depth` and
`pcb/skin-depth-percentage` (kept as “(old)” for now). Not covered: roughness, DC resistance, drop and heating
of a trace (`pcb/trace-width-resistance`), proximity effect, litz/stranded wire, coils.

## Model and why
- δ = √(ρ/(π f μ₀ μᵣ)), R_s = ρ/δ (RWV §3.16); ρ(T) = ρ₂₀[1 + α₂₀(T − 20 °C)].
- Wire: Z_i/R_dc = (z/2)·J₀(z)/J₁(z), z = (1 − j)a/δ: complex power series for a/δ ≤ 30, Hankel asymptotic
  (A&S 9.2) above with J₀/J₁ = i(P₀ + iQ₀)/(P₁ + iQ₁) (the e^{−2a/δ} terms are below 1e-26). `wireZRatio(x)` has the
  same signature as the old `skin-depth/model` export used by `coax-impedance`, so that page can be repointed.
- Trace: shares 1 − e^{−x/δ} (|J|) and 1 − e^{−2x/δ} (loss); R_ac/R_dc by the uniform δ layer (shared with
  `pcb/trace-width-resistance`: `layerArea`, `onsetDepth`) or Dowell’s 1-D slab, Δ = T/δ with one plane, T/2δ
  with current on both faces (planes both sides, and no plane).
- This file is the one conductor model for both pages (coordinator 2026-11-24).

## Deliberate choices — ask before changing
- **One material model** (builder 2026-12-05, spec conflict): every preset is ρ₂₀, α₂₀, μᵣ, and one temperature
  T_c applies to both conductors. The wire page’s σ presets became ρ₂₀ = 1/σ; σ at T_c is shown as a result. Default
  T_c = 20 °C, so the wire defaults reproduce the old σ-at-20 °C values; the trace examples use 25 °C.
- Presets: copper (IEC 60028), Al 1350 61 % IACS (IEC 60889), pure Ag/Au/Al/Ni (CRC), alloys 6061-T6, brass C26000,
  SS 304, low-carbon steel (ASM). Alloys get α₂₀ = 0 (no tabulated tempco) and a note when T_c ≠ 20 °C. Both
  aluminiums kept: pure (2.65 µΩ·cm) and the 61 % IACS conductor grade (2.8264 µΩ·cm) are different materials.
- Brass is 28 % IACS (6.16 µΩ·cm), not the old 1.6e7 S/m (6.25 µΩ·cm); 6061-T6 4.0 µΩ·cm (43 % IACS).
- **Given-as rows**: δ, R_ac/R_dc and the share p are calculated (green) and become targets with ◎; f is then
  solved. ◎ on f picks the δ target, or the share target when x was the unknown. Solve keys: delta (analysis),
  fDelta, fRatio, x, fShare (the last two trace only; `sync` moves a wire back to analysis).
- A ratio target of exactly 1 has no frequency: ◎ on a ratio ≤ 1 + 1e-9 starts from 2 (“where R doubles”).
- Frequency, material and temperature are shared: switching the conductor keeps them (A → B → A returns the same
  page), so the trace opens at the wire’s 1 MHz rather than the old trace page’s 1 GHz; the trace examples set 1 GHz.
- Switching conductor always returns to analysis (the AC/DC ratio of a wire and a trace differ); return path,
  model and share type return to analysis only when the target they change is active.
- Frequency 1 mHz–10 THz for both conductors (one range; the old trace page stopped at 1 kHz–1 THz for no stated
  reason). ρ₂₀ up to 1e-3 Ω·m so the σ/(ωε₀) < 100 warning (poor conductor) is reachable.
- Shares print without e-notation (“> 99.9999 %”, “< 0.0001 %”); solved depths in mil move to µm or mm.
- Drawing: wire to scale with a δ ring (≥ 4 px) and a faded core; trace W × T on one scale with the plane(s), the
  carrying layer(s) in copper, the rest faded, x dashed, and share/copper-used bars. The old page’s J-shaded zoom is
  replaced by the current-density graph (the bars and graph carry the same information more legibly).
- Graphs: wire δ(f) and R_ac/R_dc(f) (exact, annulus, series); trace share(f), R_ac/R_dc(f) (both models), |J|(z).

## Sources
- RWV §3.16–3.17, §5.12; Schelkunoff 1934; A&S 9.2, 9.9; Dowell 1966; Johnson & Graham §4.5; Bogatin ch. 9:
  standard forms, **not re-opened** this session. Terman’s round-wire table values in the test (1.005, 1.078, 2.043,
  3.799 at x = √2·a/δ = 1, 2, 5, 10) are **from memory**; they agree with the independent Kelvin series.
- Material data: IEC 60028 and IEC 60889 values are standard; CRC/ASM values and the pure-metal tempcos (Ag 0.0038,
  Au 0.0037, Al 0.0044, Ni 0.0056, derived from CRC 273–300 K data) are **from memory, unverified**. μᵣ ≈ 100 for
  nickel and steel is a typical small-signal value, very uncertain (warning shown).

## Known limits and open items
- No proximity effect, edge crowding, return-plane loss or roughness (the trace-width page has a roughness factor).
- Ferromagnetic μᵣ is a single number; real steel is nonlinear and frequency dependent.

## Review history
- (builder phase 2) thin-wire internal inductance off by up to a few % at a/δ < 1e-3 (complex series rounding) → series branch.
- (builder self-check) the frequency for a target loss share used δ = x/(2·L) instead of 2x/L (factor 4 in δ) →
  fixed; caught by the independent Python reference.

- Phase 2 vs the old pages (1320 random states + every old example): δ, f, x, p, R_s, R_ac/R_dc (exact, layer, Dowell),
  L_int, R′, sheet values agree to ≤ 1e-9. Differences: at a/δ < 1e-3 our L_int was off by ~2 % (rounding of x²/4
  against 1 in our complex series) while the old wire page was exact → fixed by the thin-wire series branch
  (x < 0.02); not an old-page bug (an earlier note said so wrongly; reviewer 2026-12-05). The old trace page’s no-plane onset uses T/2 even when W < T (should be min(W,T)/2, where the perimeter-layer
  area first departs from W·T). Range differences only: old trace page stops at 1 THz; old wire page’s def.compute
  returns f > 10 THz and relies on the core range guard (ours gives its own NO SOLUTION message).
- Ported: Pozar R_s = 0.026 Ω at 10 GHz, 99 % within 4.605δ, the 1 Hz ratio feed-back and ratio-of-1 → 2 regressions,
  no e-notation for large ratios.

- Review 2026-12-05: ◎ on x (or on f for a share) took a written-back share of 100 % as its target → reseeds 90 %;
  Au/Al tempcos 0.0034/0.0043 → 0.0037/0.0044 (CRC 273–300 K values from memory; a web search did not confirm
  them, still unverified); theory: annulus error at most 5.4 %, no-plane onset min(W,T)/2; T label off the copper for
  a wide trace; halo only on text over laminate; examples now cover fDelta, fRatio, x, fShare, Dowell, stripline and
  no plane.
- Examples (6, style guide §9 limit): AWG 18 analysis, AWG 24 ratio 2, steel fDelta, ½ oz depth for 99 %, stripline
  Dowell fShare, no-plane 2 oz at 500 kHz. Left out of the spec’s 12: the 60 Hz bus bar, gold at 10 GHz, Al δ = 1 µm,
  the 1 GHz share default, the 10 GHz stripline and the 20 MHz Dowell case (each duplicates a covered mode).

## Changelog
- 0.1.1 (2026-12-05) — review fixes: share-target reseed, tempcos, theory wording, drawing labels, examples.
- 0.1.0 (2026-12-05) — first release: merged round-wire skin depth / exact R_ac with the PCB-trace share and R_ac page.
