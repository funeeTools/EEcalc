# Rise Time Bandwidth — design notes

<!-- Read this before changing the calculator. Update it whenever you make a design choice.
     Version: the calculator's `version` in def.ts (SemVer: MAJOR.MINOR.PATCH). -->

**Id:** `signal/rise-time-bandwidth` · **Version:** 0.1.0 · **Files:** `model.ts`, `def.ts`, `theory.ts`, `diagram.ts`, `index.ts`, `tests/calc-rise-time-bandwidth.test.ts`

## Purpose and scope
10–90 % rise time ↔ −3 dB bandwidth for a response shape, the knee frequency, and an edge measured through a probe,
an optional extra stage and a scope (root-sum-square): measured rise time and error, scope bandwidth for an allowed
error, and the de-embedded true rise time. Not covered: 20–80 % rise times, ringing/overshoot, probe ground leads
(the Via Step Response page handles a via’s effect on an edge).

## Model and why
- K = t_r·BW: single pole ln 9/2π = 0.3497 (derived); Gaussian Φ⁻¹(0.9)·√ln2/π = 0.3396 (derived); flat scopes 0.40 and
  0.45 (vendor conventions); custom K.
- Knee frequency 0.5/t_r (Johnson & Graham). Probe rise time 0.35/BW_p (single-pole K).
- Cascade √Σt² — exact for Gaussian stages, approximate otherwise (noted on the page).
- Every solve is a closed-form inverse of the same RSS sum, so round trips are exact.

## Deliberate choices — ask before changing
- One `solveFor` with four options (bw analysis, tr, tSig, bwScope). The measured rise time and the error are
  normally outputs shown green in their boxes; ◎ on t_meas makes it an input (de-embedding), ◎ on ε makes it an
  input (scope bandwidth). ◎ on t_r / BW toggles which of that pair is computed. Implemented with `solvedWhen`/
  `onSolve`/`onUnsolve` (builder, 2026-11-29).
- The error ε is stored in % (natural unit). Its range is 0…1e12 % so every analysed value fits (§5a); huge values
  only occur for a scope far slower than the edge and come with a warning.
- Edge response offers single pole / Gaussian / custom; the scope list adds the 0.40 / 0.45 flat conventions.
- Defaults: a 1 ns logic edge, 1 GHz Gaussian scope, 1.5 GHz probe (8.2 % slow) — a common bench set-up.
- Graph 1 shows single-pole and Gaussian steps for the same BW with 10/90 % marks, plus the measured edge drawn as a
  Gaussian with t_meas (an approximation, labelled “Measured”). Graph 2: error vs scope bandwidth (log–log).
- Diagram: block chain Edge → Probe/Direct → (Other) → Scope with step glyphs and the RSS formula.

## Sources
- Single-pole and Gaussian K: derived here and checked by Python (crossings solved numerically): 0.3496991525660598,
  0.3396244462538267.
- Johnson & Graham 1993 (knee 0.5/t_r, RSS cascade) — from memory (standard; not re-read).
- Keysight 5989-5733EN and Tektronix primers (0.35 vs 0.40–0.45 for flat scopes) — **from memory, unverified**: the
  Keysight PDF fetch failed. The 0.40/0.45 options are presented as conventions with a Custom K alternative.

## Known limits and open items
- RSS ignores ringing of flat-response scopes and probe ground-lead resonance.
- No 20–80 % option (single-pole K would be ln 4/2π = 0.2206); ask the user before adding.

## Review history
- (builder self-check) default with a 500 MHz probe made the 3 % hint print “Infinity Hz”; warning now says the probe
  alone exceeds 3 %, and defaults changed to 1 GHz / 1.5 GHz.
- (review 2026-11-29) Error field min 1e-4 % gave OUT OF RANGE for a 1 µs edge on a 1 GHz scope (8.5e-6 %); min is now 0.
- (review 2026-11-29) “Custom t_r·BW” put a symbol into short messages; renamed “Rise-time constant” / “Scope constant”.

## Changelog
- 0.1.0 (2026-11-29) — first release: t_r ↔ BW, knee frequency, RSS measurement error, scope BW for an error, de-embedding.
