# USB Termination — design notes

<!-- Read this before changing the calculator. Update it whenever you make a design choice.
     Version: the calculator's `version` in def.ts (SemVer: MAJOR.MINOR.PATCH). -->

**Id:** `protocol/usb-termination` · **Version:** 0.1.1 · **Files:** `model.ts`, `def.ts`, `theory.ts`, `index.ts`, `tests/calc-usb-termination.test.ts`

## Purpose and scope
Checks the passive termination of a USB 2.0 port and a Type-C CC line: driver impedance with the series resistor
(solve R_S for a target Z_DRV), HS level and reflection, the 1.5 kΩ / 15 kΩ idle voltage at the specification
corners, and the Type-C Rp/Rd divider against the detection windows, including a cable's Ra. Not covered: USB 3.x
SuperSpeed AC coupling, USB PD messaging, VBUS/VCONN power, ESD parts (the ESD/TVS pages).

## Model and why
- Z_DRV = R_drv + R_S; windows 28–44 Ω (FS/LS, not HS-capable) and 40.5–49.5 Ω (HS-capable), USB 2.0 §7.1.1.1.
  Driver spread ±% gives two corners; E24 table of R_S with corner tones.
- V_HSOH = 17.78 mA × (Z ∥ 45 Ω), far end assumed nominal 45 Ω; Γ against Z₀/2 = 45 Ω per line.
- Idle = V_TERM·R_PD/(R_PU + R_PD); corners with ±5 % parts and V_TERM 3.0/3.6 V (or the user's value when outside).
- CC: V = V_pu·Rd/(Rp + Rd) or I·Rd; corners over the Table 4-20 tolerance, the supply range (4.75–5.5 V scaled to the
  entered nominal; 3.3 V ± 5 %) and Rd ± 10 % or ± 20 % (Table 4-21; ± 20 % checks only the Table 4-31 attach
  window 0.25–2.18 V). Sink windows Table 4-32, source windows Tables 4-28…4-30. Ra checked at max(entered, 1.2 kΩ).

## Deliberate choices — ask before changing
- Window checks on CC allow 5 mV: Table 4-32 quotes 2 decimals and the spec's own corners reach 0.612 / 1.164 /
  2.042 V, so a strict check would fail every compliant design (builder, 2026-11-30).
- Low speed uses the same 28–44 Ω window as full speed (the spec gives one FS/LS buffer impedance; LS is really judged
  by its 75–300 ns edges, which a note says).
- Two solve options only (Z_DRV analysis, R_S design); the CC part is analysis with presets from Table 4-20.
- Speed select moves the Z target to the new window centre only while R_S is solved (§5a, no stale target).
- Resistor unit lists have no mΩ (harness showed "1.5e+6 mΩ"); R_S max raised to 2 kΩ = Z_DRV max so a typed
  extreme target still solves.
- Default: FS MCU with a 10 Ω buffer ± 20 %, target 36 Ω → R_S 26 Ω (27 Ω E24), Type-C 1.5 A with 22 kΩ to 5 V.

## Sources
- USB 2.0 specification (2000) ch. 7 — **verified** (PDF text): §7.1.1.1, §7.1.1.3, §7.1.5, Tables 7-7 and 7-9.
- USB 2.0 Pull-up/pull-down Resistors ECN — **verified**: 14.25–24.8 kΩ, 900–1575 Ω idle, 1425–3090 Ω receiving.
- USB Type-C Cable and Connector Specification Release 1.3 (2017) — **verified**: Tables 4-20 to 4-32. Later releases
  (2.x) keep these values to my knowledge, but that was not re-checked.
- Typical CMOS buffer impedances (5–15 Ω) — engineering experience, **unverified**, used only in help text and examples.

## Known limits and open items
- The far-end HS termination is assumed nominal; a mismatch at both ends is not modelled.
- Rp to 5 V uses the 4.75–5.5 V range from the Table 4-20 header scaled to the entered supply.
- Ra is checked only against the source's vRa threshold, not for VCONN power.

## Review history
- 0.1.0 "R_S range for the window" printed an inverted range ("28 Ω … 4 Ω") at rdrv 20 Ω ± 100 %. Fixed 0.1.1 ("none" + warning).
- 0.1.0 Ra checked only at the entered value, not the 1.2 kΩ worst case; no ± 20 % Rd option. Fixed 0.1.1.
- 0.1.0 LS note said 50–600 pF; §7.1.1.2 gives 200–450 pF. Fixed 0.1.1.
- 0.1.0 LS drawing: the R_PU wire crossed D+ and read as connected to it. Fixed 0.1.1 (wire hop).

## Changelog
- 0.1.0 (2026-11-30) — first release: USB 2.0 driver/series/pull-up checks with R_S solve, Type-C CC Rp/Rd windows.
- 0.1.1 (2026-11-30) — review fixes: R_S range reports when no resistor fits, Ra worst case 1.2 kΩ, Rd ± 20 % option, Table 4-20 note 1 in the Rp help, 5 mV allowance stated on the page, LS capacitance corrected, wire hop over D+ in LS.
