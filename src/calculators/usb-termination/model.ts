/**
 * USB 2.0 data-line termination and USB Type-C CC termination. Pure functions, SI in and out.
 *
 * Sources (checked against the documents):
 *  - Universal Serial Bus Specification Rev. 2.0 (2000), chapter 7: Z₀ = 90 Ω ± 15 % (§7.1.1.1); full-speed driver
 *    impedance Z_DRV 28–44 Ω including R_S, high-speed-capable drivers Z_HSDRV 40.5–49.5 Ω (45 Ω ± 10 %, which is
 *    also the HS termination); HS current 17.78 mA into 22.5 Ω → 400 mV (V_HSOH 400 mV ± 10 %); R_PU 1.5 kΩ ± 5 %
 *    to V_TERM 3.0–3.6 V, R_PD 15 kΩ ± 5 %; V_IHZ 2.7–3.6 V, V_IH 2.0 V, V_IL 0.8 V (Table 7-7).
 *  - USB 2.0 Pull-up/pull-down Resistors ECN: R_PD 14.25–24.8 kΩ, R_PU 900–1575 Ω idle.
 *  - USB Type-C Cable and Connector Specification Release 1.3 (2017): Rp per Table 4-20 (80/180/330 µA; 56/22/10 kΩ
 *    to 4.75–5.5 V; 36/12/4.7 kΩ to 3.3 V ± 5 %), Rd 5.1 kΩ (Table 4-21), Ra 800–1200 Ω (Table 4-22), source-side
 *    windows (Tables 4-28…4-30) and sink detection windows/thresholds (Table 4-32).
 */

export type Speed = 'hs' | 'fs' | 'ls';
export type CcImpl = 'r5' | 'r33' | 'isrc';
export type Adv = 'def' | '1a5' | '3a0';

/** Driver output impedance window (including R_S), USB 2.0 §7.1.1.1. */
export const ZWIN: Record<Speed, [number, number]> = { hs: [40.5, 49.5], fs: [28, 44], ls: [28, 44] };
export const Z0_USB = 90;
export const I_HS = 17.78e-3;
export const V_HSOH: [number, number] = [0.36, 0.44];
export const V_IHZ: [number, number] = [2.7, 3.6];
export const V_TERM: [number, number] = [3.0, 3.6];
export const TOL_PU = 0.05;

/** Type-C Table 4-20: nominal Rp / current and its tolerance, per implementation and advertisement. */
export const RP_TABLE: Record<CcImpl, Record<Adv, { v: number; tol: number }>> = {
  isrc: { def: { v: 80e-6, tol: 0.2 }, '1a5': { v: 180e-6, tol: 0.08 }, '3a0': { v: 330e-6, tol: 0.08 } },
  r5: { def: { v: 56e3, tol: 0.2 }, '1a5': { v: 22e3, tol: 0.05 }, '3a0': { v: 10e3, tol: 0.05 } },
  r33: { def: { v: 36e3, tol: 0.2 }, '1a5': { v: 12e3, tol: 0.05 }, '3a0': { v: 4.7e3, tol: 0.05 } },
};
/** Pull-up supply range of the resistor implementations (Table 4-20 headers). */
export const VPU_RANGE: Record<'r5' | 'r33', [number, number]> = { r5: [4.75, 5.5], r33: [3.3 * 0.95, 3.3 * 1.05] };
export const RD_NOM = 5.1e3;
export const RD_TOL = 0.1;
export const RA_RANGE: [number, number] = [800, 1200];

/** Table 4-32: voltage on the sink CC pin, multiple advertisements (min, max, threshold). */
export const SINK_WIN: Record<Adv, [number, number]> = { def: [0.25, 0.61], '1a5': [0.7, 1.16], '3a0': [1.31, 2.04] };
export const SINK_TH = { ra: 0.2, usb: 0.66, a15: 1.23 } as const;
/** Tables 4-28…4-30: what the source must see across Rd and across Ra. */
export const SRC_RD: Record<Adv, [number, number]> = { def: [0.25, 1.5], '1a5': [0.45, 1.5], '3a0': [0.85, 2.45] };
export const SRC_RA_MAX: Record<Adv, number> = { def: 0.15, '1a5': 0.35, '3a0': 0.75 };

export const ADV_LABEL: Record<Adv, string> = { def: 'Default USB power', '1a5': '1.5 A @ 5 V', '3a0': '3.0 A @ 5 V' };

/** Which advertisement a sink reads from a CC voltage (Table 4-32 thresholds). */
export function sinkReads(v: number): Adv | 'none' {
  if (v < SINK_TH.ra) return 'none';
  if (v < SINK_TH.usb) return 'def';
  if (v < SINK_TH.a15) return '1a5';
  return '3a0';
}

/** CC voltage across a termination R (Rd or Ra) from a resistor pull-up or a current source. */
export function vcc(impl: CcImpl, vpu: number, rp: number, ip: number, r: number): number {
  return impl === 'isrc' ? ip * r : (vpu * r) / (rp + r);
}

/** Extremes of the CC voltage over the given tolerances (monotonic in each variable, so the corners suffice). */
export function vccRange(impl: CcImpl, vpu: [number, number], rp: [number, number], ip: [number, number], r: [number, number]): [number, number] {
  if (impl === 'isrc') return [ip[0] * r[0], ip[1] * r[1]];
  return [vcc(impl, vpu[0], rp[1], 0, r[0]), vcc(impl, vpu[1], rp[0], 0, r[1])];
}

/** Idle voltage of the pulled-up data line: V_TERM through R_PU against the host's R_PD. */
export const idleV = (vterm: number, rpu: number, rpd: number) => (vterm * rpd) / (rpu + rpd);

/** High-speed swing on the driven line: 17.78 mA into our Z ∥ the far end’s 45 Ω. */
export const vHs = (z: number, zFar = 45) => (I_HS * z * zFar) / (z + zFar);

/** Reflection at our end for the odd (differential) mode: each line sees Z₀/2. */
export const gammaSrc = (z: number) => (z - Z0_USB / 2) / (z + Z0_USB / 2);
