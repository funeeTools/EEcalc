# PWM Duty Cycle — design notes

<!-- Read this before changing the calculator. Update it whenever you make a design choice.
     Version: the calculator's `version` in def.ts (SemVer: MAJOR.MINOR.PATCH). -->

**Id:** `power/pwm-duty-cycle` · **Version:** 0.1.0 · **Files:** `model.ts`, `def.ts`, `theory.ts`, `index.ts`, `tests/calc-pwm-duty-cycle.test.ts`

## Purpose and scope
Generic PWM: frequency ↔ duty ↔ on/off time, average / RMS / AC-RMS / fundamental of a two-level wave (with a
non-zero low level), the first-order RC low-pass that turns PWM into DC (exact ripple, settling, corner), and
MCU timer quantization (ticks, bits, duty and frequency as set). Not covered: motor current ripple and speed
(→ `motor/pwm-duty-cycle-motor`), multi-pole filters, edge rise/fall times.

## Model and why
- Mean and rms from their definitions (Erickson & Maksimović App. A). Fundamental (2/π)ΔV·sin(πD).
- RC filter: Thévenin k = R_L/(R+R_L), τ = (R∥R_L)C; exact periodic steady state by matching the two
  exponentials, ΔV = kΔV_pwm(1−a)(1−b)/(1−ab), computed with expm1 so τ ≫ T does not cancel. Chosen over the
  small-ripple approximation D(1−D)T/τ, which is wrong when τ ~ T (the page warns above 10 % of the swing).
- Settling: power-up from 0 V to within ε of the final mean, t_s = τ·ln(1/ε) (the period-start values follow
  1 − e^(−nT/τ) exactly).
- Timer: up-counting fast PWM, N = round(T·f_tim) = TOP + 1, M = round(t_on·f_tim), bits = log₂N.

## Deliberate choices — ask before changing
- Timing uses the “two typed, two calculated” pattern (state `timing`: fd / onoff / fon, settable by the API
  through `controls`). ◎ on a green timing field makes it typed; the mapping is fixed (from fd: t_on → fon,
  t_off → onoff, f → onoff). A duty solve always uses timing fd (sync enforces it). Builder, 2026-11-28.
- Period T is a result card, not a fifth input (frequency has the unit dropdown instead).
- The “Average output” target is the DC at the filter output when the filter is on (k·V_avg with a load), so the
  duty solve compensates the load divider; with the filter off it is the PWM average.
- The ripple field is solved except when ◎ C or ◎ R; ◎ on the green ripple makes it a target and solves C.
- Default: 3.3 V MCU PWM DAC at 10 kHz, 10 kΩ/1 µF, solve D for 1.0 V (30.3 %), 16 MHz timer 10.6 bits.
- The driver is ideal (no output resistance); stated in a note and the theory.
- Departures from other calculators: adds the low level, AC-RMS, the RC filter (ripple/settling/solve C or R),
  counter-width overflow check; keeps their timer resolution check (required bits → PASS/CHECK badge).
- Warnings: ripple > 10 % of the swing, load divider k < 0.95, too few bits, period overflows the counter,
  no resolution (N < 2). Notes: settling > 1 s, 0/100 % duty.

## Sources
- Erickson & Maksimović, Fundamentals of Power Electronics 3e, App. A — from memory (standard definitions).
- Horowitz & Hill, Art of Electronics 3e §1.4 (RC) — from memory.
- Microchip ATmega328P datasheet §15.9.3 fast PWM f = f_clk/(N(1+TOP)) — from memory; test uses 16 MHz,
  TOP 255 → 62.5 kHz, 8 bits.
- TI SPRAA88 (PWM as a DAC on the F280x) cited for the ripple/settling trade-off — from memory, not re-read.
- No published numeric worked example of the exact RC ripple was found; the second source is an independent
  Python RK4 time-domain simulation (scratch `P1/pwm_ref.py`): 240 random points, all four solve options,
  worst error 9e-12.

## Known limits and open items
- No edge rise/fall times, no driver resistance, no second-order filter (would be a natural extension).
- Settling is from power-up; a duty-step settling uses the same τ·ln(1/ε) on the step size (theory says so).
- Harness (1300 actions): no high flags; 17 medium error-after-edit flags, all typed impossible values.

## Review history
- (builder) setInputs ignored `timing` until it was added to `controls`.
- (builder) Harness: servo example → On-time max solved f = 0.1 mHz below the 1 mHz minimum; f min is now 10 µHz
  (covers t_on + t_off ≤ 20 000 s). Remaining medium flags are typed impossible numbers (§5a).
- (builder) Diagram: D label was clipped at the right edge; moved under V_L.
- (review R) f = 10 µHz at 50 % → t_on 50 ks OUT OF RANGE: time max raised to 10⁵ s, f min 5 µHz (consistent).
- (review R) Driver peak current used (V_H − V_L)/R (default 330 µA); now the steady-state edge current
  max(V_H − V_min, V_max − V_L)/R = 230 µA (±12 V, 50 %, 10 k/1 µF: 1.2 mA).
- (review R) ◎R with a load reached a 1 nV target by dividing the output (R = 82.5 GΩ, R_L 10 k): now an error when
  the solved R exceeds R_L, pointing to ◎C or a buffer.
- (review R) Error texts: “at least the ripple with the smallest capacitor” → names the full PWM swing; “Target
  ripple” → “Output ripple” (field label).
- (review R) Diagram: the average line is labelled; compare-value note is OCR = M − 1 (AVR fast PWM).

## Changelog
- 0.1.0 (2026-11-28) — first release: PWM timing, levels, RC filter ripple/settling with C/R/duty solves, timer resolution.
- 0.1.1 (2026-11-29) — section notes cut to the few that state a convention or a rule across values (style guide §4).
