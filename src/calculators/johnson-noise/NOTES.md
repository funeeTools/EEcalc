# Johnson Noise — design notes

<!-- Read this before changing the calculator. Update it whenever you make a design choice.
     Version: the calculator's `version` in def.ts (SemVer: MAJOR.MINOR.PATCH). -->

**Id:** `signal/johnson-noise` · **Version:** 0.1.0 · **Files:** `model.ts`, `def.ts`, `theory.ts`, `index.ts`, `diagram.ts`, `tests/calc-johnson-noise.test.ts`

## Purpose and scope
Thermal (Johnson–Nyquist) noise of one resistor or two in series/parallel at one temperature: density (V/√Hz, A/√Hz), rms voltage and current in B, available power kTB (W, dBm, dBm/Hz), into an open circuit, a matched load or a capacitor (RC-filtered, kT/C, charge noise in electrons), with the Planck correction and the Callen–Welton zero-point term shown only where they matter. Solves R₁, B, T or C for a target given as rms voltage or density. Not here: excess (1/f) and shot noise, amplifier noise (add those on signal/snr-calculator).

## Model and why
- e_n² = 4kTR, v_n = √(4kTRB), i_n² = 4kT/R, P = kTB (Johnson 1928, Nyquist 1928).
- Networks: noise of the equivalent resistance (powers add); each resistor’s own density and its share at the terminals shown.
- RC load: closed form (2kT/πC)·atan(2πRCB) → kT/C.
- Planck: open/matched multiply by D(X)/X, X = hB/kT, D evaluated exactly (Bernoulli series for X < 1, exponential tail series above); RC load: Simpson in ln f (4000 intervals) with the low-frequency part in closed form. Zero-point term (Callen–Welton) adds X/4.
- Solves use `invert` (Brent) on the same classical forward model.
- Accuracy: independent Python (ref_jn.py, 520 cases, ≥ 54 per solve option, RC integral by substitution) agrees to 3.8e-14; D(X)/X vs brute-force Simpson to 1e-12.

## Deliberate choices — ask before changing
- **Classical v_n for the main result and the solves**; the Planck-corrected v_n is an extra row plus a warning when the correction exceeds 0.05 % in voltage. **The available power is always Nyquist’s Planck form kTB·D(X)/X** (equal to kTB to rounding outside the quantum regime). **The zero-point term (Callen–Welton) appears only as a labelled symmetrized density e_n at f = B**, never in a power or load voltage, since it delivers no power. (builder; reviewer 2026-11-29)
- **Target as v_n (rms in B) or e_n (density)** (`targetAs`, ◎ on the green row, API control). B and C cannot be solved for a density target (it does not depend on them): their ◎ switches the target to v_n, and clicking the density row while solving B or C moves the solve to R₁.
- **One temperature for both resistors** (different temperatures left out to keep the page simple).
- **Temperature in kelvin only** (units are multipliers; °C would need an offset). Help says °C + 273.15.
- Output select and the network select reset ◎ to the analysis (targets do not carry over between modes, §5a).
- With a capacitor load the noise in B can never exceed √(kT/C): a v_n target at or above it is a specific error for R₁ and B solves.
- Local unit tables: R up to TΩ, B from mHz to THz (quantum regime), C down to aF.
- Default: 1 kΩ, 300 K, 1 MHz, open circuit (4.07 nV/√Hz — the number every engineer remembers).
- Drawing: each resistor as a noise source e_n in series with a noiseless R inside a dashed box, driving open terminals (v_n arrow), R_L = R (grey), or C. Solved part green.

## Sources
- Johnson 1928, Nyquist 1928 (Phys. Rev. 32) — e_n² = 4kTR and the Planck form: from memory (standard results), values reproduced numerically.
- Callen & Welton 1951 — zero-point term: from memory.
- Pozar ch. 10 — kTB, −174 dBm/Hz: from memory.
- Gray, Hurst, Lewis & Meyer ch. 11 — kT/C: from memory; the closed-form RC integral was checked independently in Python.

## Known limits and open items
- Graph 2 plots v_n vs the equivalent resistance (or vs C with a capacitor load), not vs R₁.
- No different temperatures per resistor; no excess noise.

## Review history
- Review 2026-11-29: the available power stayed classical kTB in the quantum regime (cryo example −115.6 dBm; Planck form −127.2 dBm). Now kTB·D(X)/X in the card, the Power group and the drawing footer (P_av).
- Review 2026-11-29: a "With zero-point term" row added hf/2 to the matched-load voltage; removed, replaced by the symmetrized open-circuit density 2R·hf·coth(hf/2kT) at f = B with the no-power caveat.
- Drawing (builder): e_n labels overlapped the box caption; rails moved down, unicode eₙ labels (no tspan subscript), R_L on one line.
- Density graph in the quantum regime fell to 1e-140 and flooded the log axis with ticks; both traces are floored 80 dB below √(4kTR).
- Harness: only errors after typed edits at field extremes (legitimate). Output field minima widened (v_n 1e-18 V, e_n 1e-15 V/√Hz) to hold every analysed value.
- Builder: the v_n-vs-C sweep evaluated the Planck RC integral at every point (100 ms per compute in the quantum regime); the sweep now uses the classical value only.

## Changelog
- 0.1.0 (2026-11-29) — first release: thermal noise of a resistor or pair, open/matched/capacitor load, kT/C, Planck and zero-point corrections; solve R, B, T or C.
