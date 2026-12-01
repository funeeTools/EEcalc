# Audio Transformer — design notes

<!-- Read this before changing the calculator. Update it whenever you make a design choice.
     Version: the calculator's `version` in def.ts (SemVer: MAJOR.MINOR.PATCH). -->

**Id:** `audio/audio-transformer` · **Version:** 0.1.1 · **Files:** `model.ts`, `def.ts`, `diagram.ts`, `theory.ts`, `index.ts`, `tests/calc-audio-transformer.test.ts`

## Purpose and scope
Two applications on one page (select "Transformer"): (1) line / matching transformers — turns ratio ↔ impedances,
level change, insertion loss, frequency response from L_p, L_lk and C₂ with the source and load; (2) 70 V / 100 V
constant-voltage speaker lines — tap power ↔ impedance, total load, amplifier loading. Power transformers
(regulation, flux) are the transformer-turns-ratio page, linked from the theory.

## Model and why
- Ideal: Z₁ = n²Z₂, V₂ = V₁/n (n = N₁/N₂). Solve n/Z₁/Z₂ in closed form from this one relation.
- Real: exact AC analysis of the primary-referred ladder R_s → R₁ → shunt L_p → L_lk → n²R₂ → C₂/n² ‖ n²R_L.
  −3 dB points found on that response relative to the mid-band (resistive) gain: grid 1 mHz…10 GHz + bisection.
  Closed-form first-order estimates shown in a group for intuition.
- V₁ is the mid-band primary-terminal voltage (not the source EMF) — what one measures.
- Insertion loss = 20 log[(R_s + n²R_L)/(R_s + R₁ + n²(R₂ + R_L))]: output vs an ideal transformer of the same ratio
  between the same source and load.
- CV: Z = V²/P, Z_tot = V²/ΣP, V_spk = √(P·Z_spk), minimum amplifier load V²/P_amp.

## Deliberate choices — ask before changing
- One page, two modes; switching the mode resets solveFor to that mode's analysis (z1 / ztap). Sections have no
  `visible`, so the mode-specific fields are spread over two shared sections ("Transformer", "Circuit") with
  per-field `visible` (builder, 2026-11-30).
- Default: valve output transformer 5 kΩ : 8 Ω (solve n = 25), R_s 2 kΩ, R₁ 150 Ω, R₂ 0.4 Ω, L_p 15 H,
  L_lk 10 mH, C₂ 200 nF, V₁ 150 V → 5.56 V / 3.9 W, −3 dB 16 Hz…119 kHz. Parasitics are illustrative typical values,
  not a specific data sheet; the examples' parasitics likewise (builder).
- No part presets: no data-sheet values (Jensen etc.) could be fetched; impedance pairs are examples only.
- CV tap power solved outside 0.1 mW…100 kW is a NO SOLUTION with a message (field ranges close both directions).
- Ranges: n 1e-3…1e3, Z₂ 1 mΩ…1 GΩ, Z₁ 1 nΩ…1 PΩ = n²·Z₂ over both, so the analysis (Z₁ from n and Z₂) never
  leaves its range after a mode switch (harness high flag, fixed). Solving n or Z₂ can still hit the core guard.
- Loads ≤ 32 Ω are drawn as a loudspeaker, higher as a resistor.

## Sources
- Ideal relations and referred equivalent circuit: Fitzgerald, Kingsley & Umans §2.2–2.4 — from memory.
- Whitlock, "Audio Transformers" (Ballou ch. 11) for the audio equivalent circuit, LF corner from L_p against
  source ‖ reflected load, leakage/capacitance HF resonance and damping, insertion-loss definition — **from memory**:
  the Jensen-hosted PDF could not be fetched (HTML returned). Should be re-checked against the chapter.
- 70.7 V / 100 V / 25 V line conventions and Z = V²/P: from memory; no manufacturer tap table was found online.

## Self-check (2026-11-30)
- Python reference (nodal analysis of the network with Gaussian elimination, own −3 dB search): 180 line states
  (60 per solve option) and 120 CV states; all results agree ≤ 3e-11 (f_L, f_H) and to rounding otherwise.
- No published worked example verified (Whitlock chapter not available); checked against the ideal relation, the
  first-order corner formula (equal to 1e-8 when L_lk = C₂ = 0) and the Python model.

## Known limits and open items
- Linear model: no core loss, saturation, level-dependent permeability, or distortion; maximum level vs frequency not
  computed. Leakage modelled as one series element after L_p.
- Verify the insertion-loss definition and typical numbers against Whitlock / Jensen when the PDF is available.

## Review history
- Review 2026-11-30: CV drawing shorted the line at the amplifier; V₁ drawn at the source; windings only as text;
  band() decided "no passband" before refining the grid maximum (now golden-section first). The reviewer's case
  (n 0.4748, Z₂ 1783 Ω, R_s 6397 Ω, L_p 64.7 mH, L_lk 61.4 mH) is in fact no passband: the response is flat at −5.53 dB
  around 4.1 kHz (both the page and my nodal Python); the reported 4121–4169 Hz band was the reviewer script bisecting
  between two grid points that were both below −3 dB. Regression tests for both.
- Harness (builder): V₁ = 0 printed “−Infinity dBu” in the V₂ note → dBu shown only for V₁, V₂ > 0 (test).
- Python cross-check: no model bug found; the first Python version mis-modelled L_lk = 0 (a 1 TS “short” spoiled
  the elimination), fixed in the reference, not the page.
- Drawing: Z₂ label clipped at the right edge → load moved left. Remaining TT/TP checker hits are the known false
  positives (subscript label/value pairs; transformed part groups), confirmed on the PNGs.

## Changelog
- 0.1.1 (2026-11-30) — review fixes: drawings (CV line no longer shorted; line mode shows R₁, L_p, L_lk, R₂ and V₁ at the primary), band() refines the peak first, line-voltage limit note.
- 0.1.0 (2026-11-30) — first release: line/matching transformer ratio, levels, insertion loss and response; 70/100 V lines.
