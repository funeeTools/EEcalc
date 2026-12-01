# Equalizer Q Factor — design notes

<!-- Read this before changing the calculator. Update it whenever you make a design choice.
     Version: the calculator's `version` in def.ts (SemVer: MAJOR.MINOR.PATCH). -->

**Id:** `audio/equalizer-q-factor` · **Version:** 0.1.1 · **Files:** `model.ts`, `def.ts`, `diagram.ts`, `theory.ts`, `index.ts`, `tests/calc-equalizer-q-factor.test.ts`

## Purpose and scope
Converts an EQ band between Q, width in octaves and width in Hz, gives the band edges, draws the RBJ-cookbook
peaking (bell) filter for a gain (analog prototype or the digital biquad with its coefficients), and lists the
ISO 266 graphic-EQ centres with the Q at which neighbouring bands meet. Not covered: shelving and pass filters
(the filter page), proportional-Q / product-specific EQ curves.

## Model and why
- Q ↔ N exact: 1/Q = 2 sinh(ln2/2 · N), f₁,₂ = f₀·2^(∓N/2) (RBJ cookbook analog relation = RaneNote 170 eq.).
- Bell: cookbook analog prototype H(s) = (s² + sA/Q + 1)/(s² + s/(AQ) + 1), A = 10^(G/40). |H|² = A² reduces to
  |1 − ω²| = ω/Q, so the cookbook's half-gain (dBgain/2) edges are exactly the band-pass −3 dB edges. Verified
  numerically in the tests.
- “3 dB from the peak” edges (another common convention) in closed form: |1 − ω²| = ωk/Q, k = A/√(A⁴ − 2) for boost,
  A/√(1 − 2A⁴) for cut; "3 dB" means half power (10·log₁₀2 = 3.0103 dB).
- Digital: cookbook biquad (bilinear, ω₀ = 2πf₀/F_s); its half-gain edges found by bisection on the exact response;
  also the cookbook's digital BW form 1/Q = 2 sinh(ln2/2·N·ω₀/sin ω₀).

## Deliberate choices — ask before changing
- Q, octaves and Hz are a linked trio with a `given` key (the angle-units converter pattern), not solve-for: whichever
  is typed drives the other two (green). No `def.solve` (builder, 2026-11-30).
- Q range 0.01…100 000 and the octave range are exact images of each other (N limits = nFromQ(Q limits)); when octaves
  are given the computed Q is clamped to the range only to absorb last-ulp rounding at the limits (builder).
- BW (Hz) given: Q outside 0.01…1e5 is a NO SOLUTION with its own message, not the core range guard (builder).
- Default: 1 kHz, Q = 2, +6 dB, analog — a typical parametric setting with visible edges.
- The diagram is a live sketch of the bell (log-frequency, scaled so the band fills the middle), with f₁, f₀, f₂ and
  BW; at 0 dB the sketch shows a +6 dB bell and says so, because a flat line would show no band (builder).
- 2/3-octave graphic EQ = every second ISO third-octave centre from 1 kHz (25 Hz…16 kHz); octave = every third
  (31.5 Hz…16 kHz). ISO table edges use the base-10 band-edge factor 10^(±0.05·bands).
- The neighbouring-bands graph uses the bell gain, or +6 dB when the gain is 0 (so it is never empty).

## Sources
- RBJ Audio EQ Cookbook (W3C note, w3.org/TR/audio-eq-cookbook): peaking EQ prototype, biquad coefficients, α forms,
  BW definition (midpoint gain), analog and digital BW–Q relations — **verified** (fetched 2026-11-30).
- D. Bohn, RaneNote 170 (2008), Table 1 Q values for 2…1/30 octave — **verified** (fetched), used in a test.
- ISO 266 nominal centres and the base-10 series 1000·10^(k/10): **from memory** (standard not fetched; list is the
  widely reproduced one). IEC 61260-1 base-10 band edges: from memory.
- Ballou: cited as background only, not re-read.

## Self-check (2026-11-30)
- Python reference (Rane quadratic form for Q↔N, complex H(s), numeric 3 dB edges, own biquad): 180 random states
  (60 per given), all results agree ≤ 2.4e-10 relative.
- Published: RaneNote 170 Table 1 reproduced to 3 decimals.

## Known limits and open items
- Real equalizers differ (proportional-Q, different Q definitions); the page describes the cookbook filter only.
- The digital-warping warning threshold (5 % width difference) is a builder choice.

## Review history
- Review 2026-11-30: "−52.7 % narrower" doubled sign (digital-high example); cookbook digital BW form is approximate
  (9.4 % width error at f₀ 7545 Hz, 44.1 kHz, N 3.454); digital sketch showed only the analog bell; RaneNote 101 had
  no year (removed: not used for any value).
- Harness (builder): switching Filter to digital with f₀ ≥ F_s/2 gave a red error → the select now raises F_s to the
  next standard rate above 2.2·f₀ (44.1/48/96/192/384 kHz, else 4·f₀); F_s max raised to 10 GHz. Graphic-EQ legend
  showed empty entries → each band series is labelled.
- Kept: medium error-after-edit flags (typed f₀ above Nyquist, absurd bandwidths) are the intended errors; low
  unreadable flags come from the harness switching unit dropdowns of typed values.

## Changelog
- 0.1.1 (2026-11-30) — review fixes: warning sign, cookbook digital BW form marked approximate, sketch draws the digital bell, RaneNote 101 reference dropped.
- 0.1.0 (2026-11-30) — first release: Q ↔ octaves ↔ Hz, band edges, cookbook bell (analog/digital), ISO graphic-EQ bands.
