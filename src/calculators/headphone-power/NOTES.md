# Headphone Power — design notes

<!-- Read this before changing the calculator. Update it whenever you make a design choice.
     Version: the calculator's `version` in def.ts (SemVer: MAJOR.MINOR.PATCH). -->

**Id:** `audio/headphone-power` · **Version:** 0.1.0 · **Files:** `model.ts`, `def.ts`, `theory.ts`, `index.ts`, `tests/calc-headphone-power.test.ts`

## Purpose and scope
Drive needed by a headphone for a listening level, or the level from a drive; the programme peaks (crest factor);
the amplifier's output impedance (level loss, response change at the impedance peak, damping factor); the amplifier's
limits (rail swing, current limit) → the loudest clean level; a brief NIOSH exposure figure. Not covered: speaker
amplifiers (`audio/power-amplifier-gain`), op-amp slew/bandwidth (`general/opamp-bandwidth`), frequency-dependent
impedance curves (only one peak value), DAC/amp noise and dynamic range (`audio/audio-snr`).

## Model and why
- L = S_V + 20·log₁₀V = S_mW + 10·log₁₀(P/1 mW); S_V = S_mW + 10·log₁₀(1000 Ω/Z). OPA1622 data sheet eq. 6–7.
- Programme: V_pk = V_rms·10^(CF/20); sine rating P_sine = V_pk²/2Z; peak level = L + CF.
- Source V_s behind R_out: divider Z/(Z+R_out); response change at Z_pk computed exactly.
- Swing from the rails reuses `audio-amp-gain/model.ts` (`maxCleanPower`, `rails`) for SE/bridged, split/single;
  the current limit caps V_HP at I_lim·Z. Rail solve inverts the same relation (closed form, exact round trip).
- NIOSH 98-126: T = 8 h / 2^((L−85)/3).

## Deliberate choices — ask before changing
- No "1/8 rule" (builder, 2026-11-30): the user allowed it only with a cited source, and none was found within the
  budget (it is a blog rule of thumb). The page computes the response change from Z, Z_pk and R_out instead.
- Drive (V or P) is the voltage **at the headphone**; the amplifier's unloaded output V_s is a result. A "drive given
  at the amplifier" option was left out to keep the page lean.
- The level is the programme's rms level; crest factor is a separate input (default 20 dB, dynamic music). The
  "sine power rating needed" is what an amp data sheet must quote for the peaks.
- Sensitivity "given as" is a select; switching converts the value with the current Z (clamped to 0–200 dB). The
  other form is a result row, not written back (writing back made the hidden box's range circular).
- R_out is total source impedance (both legs for balanced); the drawing splits it R_out/2 per leg.
- Amp preset with `solveFor: 'rail'` switches back to the voltage solve (a data-sheet rail is not a target).
- Defaults: HD 600 (97 dB/V, 300 Ω) on a TPA6120A2 (±15 V, 10 Ω series R), 85 dB SPL, CF 20 dB → 251 mV, 10.5 mW sine.
- Wide solved ranges (level −100…250 dB SPL, power 1e-24…1e6 W) only so solved values are never refused; absurd
  targets needing > 1 kV fail with a specific message.
- Rail solve with a current limit below the peak current is **not** an error (builder, after the harness flagged ◎
  → red error): the rail for the swing is shown and the clipping warning says no rail can lift the current limit.
- Harness: the medium `roundtrip` flag for `vsup` is a known false positive — the rail solve targets 0 dB headroom,
  which is not an input of the other modes. `error-after-edit` flags are typed extremes (sensitivity ÷10 → kV).
  Rail box goes to 1 MV only so solved rails fit; > 40 V solved gets a warning.
- Exposure is a note, not a warning, above 85 dB: it is factual guidance, not a design fault.

## Sources
- TI OPA1622 data sheet SBOS727B (May 2016) — **verified** (PDF text): ±2…±18 V, swing 800 mV (no load) / 900 mV
  (600 Ω) from rail, I_SC +145/−130 mA at ±18 V, §9.2 eq. 6–7 (150 mW into 32 Ω → 2.19 V rms; test).
- TI TPA6120A2 data sheet SLOS431B (Feb 2015) — **verified**: ±5…±15 V, swing at ±15 V/25 Ω min +11.8/−11.5 V
  (3.5 V dropout used), typ 12.5/−12.2 V, I_O 700 mA typ, recommended 10–100 Ω series output resistor.
- NIOSH 98-126 (1998) — **verified** via CDC pages: REL 85 dB(A) 8-h TWA, 3 dB exchange rate.
- Sennheiser HD 600: 97 dB at 1 V, 300 Ω — **verified** (maker's spec page via search).
- ATH-M50x: 99 dB, 38 Ω — **verified** value; the per-mW reference is A-T's usual convention (from memory).
- beyerdynamic DT 770 PRO 250 Ω: 96 dB nominal SPL — **verified** value; the 1 mW (500 Hz) reference is **from
  memory** (the product pages fetched did not state it).

## Known limits and open items
- Impedance treated as resistive at the nominal value; one peak value only (no impedance curve, no phase).
- OPA1622 dropout 0.9 V is the 600 Ω figure; at 32 Ω loads the swing is lower (data sheet Fig. 38–39, not digitised).
- IEC 61938's 120 Ω headphone source impedance and EN 50332 limits are not included (not verified).
- Exposure uses unweighted 1 kHz SPL; coupler levels ≠ free-field (said on the page).

## Review history
- (none yet)

## Changelog
- 0.1.0 (2026-11-30) — first release: headphone drive/level, crest factor, R_out effects, amp limits, NIOSH note.
