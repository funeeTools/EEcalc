# Servo Motor — design notes

<!-- Read this before changing the calculator. Update it whenever you make a design choice.
     Version: the calculator's `version` in def.ts (SemVer: MAJOR.MINOR.PATCH). -->

**Id:** `motor/servo-motor` · **Version:** 0.1.1 · **Files:** `model.ts`, `def.ts`, `diagram.ts`, `theory.ts`, `index.ts`, `tests/calc-servo-motor.test.ts`

## Purpose and scope
Two modes. RC (hobby) servo: pulse width ↔ angle over the maker's range, frame and duty, dead band and timer
resolution in degrees, speed rating → angular speed and move time, stall torque in kgf·cm ↔ N·m ↔ oz·in, force at
the arm and the load torque of a mass on the arm. Industrial servo: trapezoidal move sizing (RMS torque over the
cycle, peak torque, peak speed, inertia ratio) checked against the motor ratings.
Not covered: the brushed-DC speed–torque model other calculators put on this page (it is `motor/dc-motor-speed`;
the theory links it), servo loop tuning, S-curve profiles, gearbox efficiency.

## Model and why
- RC: θ = (t_p − t_c)·Θ/(t_max − t_min). The pulse range and travel are inputs, not a standard (user brief).
- kgf·cm = 9.806 65 × 10⁻² N·m exactly; oz·in from the avoirdupois ounce × g_n × 0.0254 (= NIST SP 811's
  7.061 552 E−03, tested).
- Industrial: ω_pk = θ/(t_m − t_a), α = ω_pk/t_a, T = J·α ± T_f, T_rms over t_m + t_dwell with zero dwell torque.
  The move time is solved for a target RMS torque by `invert` (log scan + Brent), shortest root kept.
- T_rms has a minimum over t_m when friction and dwell are present, so a target can have two move times or none.

## Deliberate choices — ask before changing
- The industrial mode is included because the method is the plain definition of RMS torque over a trapezoidal
  profile; no vendor guide is cited (reviewer, 2026-11-30).
- No inertia-ratio limit is asserted: it is an input (default 10) because makers' recommendations differ.
- No load-to-stall margin is asserted for RC servos; only load ≥ stall fails (STALLS badge). The theory points at
  the HS-422 "peak efficiency torque" (≈ 1/5 of stall) as where it runs best.
- Mode switch (structural) sets solveFor to that mode's analysis (angle / tRms); sync does the same for a
  solveFor from the other mode (API, saved state).
- Round-trip flags for tm from states on the slow branch of the T_rms curve are expected (comment in def).
- Friction acts only while moving; a vertical axis's holding torque must be added by the user (note on page).
- Pulse fields share one unit dropdown key (pwUnit) so the range, pulse, dead band and timer step read alike.
- Defaults: HS-422 at 4.8 V, 1800 µs, 200 g on a 25 mm arm; industrial: a generic 200 W class motor
  (0.2 kg·cm², 0.637/2.23 N·m, 6000 rpm) — typical values from memory, not tied to a named part.

## Sources
- Hitec HS-422 spec sheet v2.2 (2023): 900–2100 µs = ±60°, centre 1500 µs, dead band 5 µs, 0.21/0.16 s/60°,
  3.1/3.9 kgf·cm at 4.8/6.0 V — **verified** (PDF text). Other sites quote 3.3/4.1 kgf·cm; the sheet is used.
- NIST SP 811 App. B (kgf, ozf, inch) and SI Brochure g_n — values **from memory**, exact by definition.
- RMS torque: its definition over the piecewise-constant torque; no vendor sizing guide is cited (none was read).
- Hughes & Drury (referring inertia through gears) — **from memory**.

## Known limits and open items
- Find and reproduce a worked sizing example from a maker's guide (none fetched); the Python time-stepping script
  is the independent check so far (agrees to 2e-4, its discretisation error).
- RC speed under load and acceleration time are not modelled (note on page).

## Review history
- (builder) Diagram: mass label overlapped the torque line for arms pointing down → drawn angle clamped to ±150°,
  labels moved below.

- (review 2026-11-30) Unnamed "Kollmorgen and Yaskawa" citation → removed; RMS stated as the definition.
- (review) Load exactly at stall said "above" → "at or above" (with a 1e-12 tolerance), test.
- (review) Diagram: ±travel label far from the arc → at the arc's centre tick; load disc detached → shaft runs into it;
  industrial view showed speed only → torque profile row added.

## Changelog
- 0.1.0 (2026-11-30) — first release: RC pulse/angle/speed/torque and industrial move sizing.
- 0.1.1 (2026-11-30) — review fixes: citation, stall wording, diagram (travel label, shaft, torque profile).
