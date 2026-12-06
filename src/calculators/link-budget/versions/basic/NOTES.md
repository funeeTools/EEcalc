# RF Link Budget (Basic) — design notes

<!-- Read this before changing the calculator. Update it whenever you make a design choice.
     Version: the calculator's `version` in def.ts (SemVer: MAJOR.MINOR.PATCH). -->

**Id:** `rf/link-budget@basic` · **Version:** 0.1.1 · **Files:** `model.ts`, `def.ts`, `theory.ts`, `index.ts` (with the link sketch), `tests/calc-link-budget-basic.test.ts`

## Purpose and scope
The quick free-space version of the RF Link Budget: Friis path loss between isotropic antennas, solvable for the loss,
the distance or the frequency, with an optional budget against a typed-in receiver sensitivity: received power, link
margin, range at the required margin, EIRP, power flux density, field strength, receive aperture, far-field check.
Replaces `rf/free-space-path-loss`. Noise floor, path laws other than free space and extra loss rows live in the
Standard version (`rf/link-budget`). Imports only `@/core` and this folder (style guide §13a).

## Model and why
- L_fs = 20 log(4πd/λ) (Friis 1946; ITU-R P.525-4 eq. 4). Inverses d = λ·10^(L/20)/4π, f = c·10^(L/20)/4πd (exact).
- Budget P_r = P_t + G_t − L_fs − L_o + G_r; link margin = P_r − sensitivity; range where L_fs = P_t + G_t + G_r − L_o −
  P_min − M_req. S = EIRP/4πd², E = √(Sη₀), A_e = G_rλ²/4π. Far field 2D²/λ (Balanis §2.2.4).

## Deliberate choices — ask before changing
- Margin has the same meaning as on the Standard version (builder, 2026-12-05): link margin = P_r − sensitivity (result),
  required margin = the fade allowance (input) that sets LINK OK / LOW MARGIN / NO LINK and the range card.
- A distance under one wavelength (which includes a loss ≤ 0 dB, d ≤ λ/4π) is NEAR FIELD, never LINK OK; the range is never quoted inside max(10λ, 2D²/λ)
  ("no far-field link").
- Ranges: L_fs −300…450 dB, d 1 µm…10¹³ m, f 1 Hz…1 PHz hold every analysis; a solved d or f outside them is an error
  (values within 1e-9 of a limit snap onto it, so a value typed at a limit survives its own inverse). Values beyond the
  SI prefixes are written as powers of ten in messages.
- Local distance unit list (km, m, mm, µm, Mm, Gm, mi, nmi, ft), no unit-preference family; frequency list adds THz (no PHz: the core cannot re-prefix it). A solved distance shown in mi/nmi/ft can read in
  exponent form (no prefixed forms; harness flag accepted).
- EIRP and the flux density use P_t + G_t; the "other losses" row (cables, polarisation, radome, body) is applied only to
  the received power, because it lumps losses at both ends.
- Defaults: 2.45 GHz Wi-Fi, 100 m, 20 dBm, 2 dBi each, 2 dB other loss, −82 dBm, 15 dB required margin.

## Sources
- Friis 1946, ITU-R P.525-4: formula and constant 32.45 checked in tests (constant derived from 4π/c). From memory.
- Balanis, Antenna Theory 4th ed. §2.2.4, §2.15; IEEE Std 145-2013: from memory, not opened.

## Known limits and open items
- Free space only: no ground, atmosphere, rain, foliage or obstruction; isotropic definition, matched polarisation.

## Review history
- Review 2026-12-05: NEAR FIELD status now also below one wavelength (same rule as Standard), not only at L ≤ 0.
- Phase-2 comparison with `rf/free-space-path-loss` (2026-12-05): 1250 random states (3 solve options × link on/off)
  and the old examples agree in L_fs, d, f, P_r, margin, EIRP, range, flux density, E-field and aperture. Difference by
  design: NEAR FIELD now also shows with the budget off. Ported: field-range and LoRa-range regression tests.
- (builder self-check) Python `lb_ref.py`: 300 random states (3 solve options × link on/off) agree to 4e-15.

## Changelog
- 0.1.0 (2026-12-05) — first release as the Basic version of the merged RF Link Budget.
- 0.1.1 (2026-12-05) — NEAR FIELD status closer than one wavelength, matching the Standard version.
