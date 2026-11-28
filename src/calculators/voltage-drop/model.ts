/**
 * Cable-run voltage drop — pure model (no DOM), SI in/out.
 *
 * Conductor data are imported read-only from the wire-gauge page (general/wire-gauge/model.ts):
 *   resistivity ρ(T) = ρ₂₀·[1 + α₂₀(T − 20 °C)]: annealed copper 1/58 Ω·mm²/m, α 0.00393/K (IEC 60028);
 *   aluminium 1350 0.028264 Ω·mm²/m, α 0.00403/K (IEC 60889);
 *   AWG diameters (ASTM B258) and the IEC 60228 class-2 copper sizes with their maximum DC resistance at 20 °C.
 *
 * AC resistance: skin effect by IEC 60287-1-1 §2.1.2, R_ac = R_dc·(1 + y_s),
 *   x_s² = 8πf·10⁻⁷·k_s / R′_dc (R′ in Ω/m),  y_s = x_s⁴ / (192 + 0.8·x_s⁴) for x_s ≤ 2.8,
 *   y_s = −0.136 − 0.0177·x_s + 0.0563·x_s² for 2.8 < x_s ≤ 3.8,  y_s = 0.354·x_s − 0.733 above,  k_s = 1
 * (round stranded or solid conductors). Proximity effect is not included (it needs the cable geometry).
 *
 * Voltage drop (IEC 60364-5-52:2009 Annex G, eq. G.52.1; the same form as NEC Chapter 9 Table 9 Note 2):
 *   u = b·(R′·cos φ + X′·sin φ)·L·I_B,   b = 2 for DC and single-phase (out and back), b = √3 for the
 *   line-to-line drop of a balanced three-phase circuit (IEC writes b = 1 for the phase-to-neutral drop);
 *   Δu % = 100·u/U, with the reactance per conductor λ = 0.08 mΩ/m when nothing better is known (Annex G).
 * This is the in-phase projection of the series impedance drop. The exact receiving-end voltage for a constant
 * current at power factor cos φ, per phase with loop impedance Z = R + jX, is
 *   V_r = −I(R cos φ + X sin φ) + √(V_s² − I²(X cos φ − R sin φ)²)
 * (phasor triangle; reported as a check).
 * Recommended limits: IEC 60364-5-52 Table G.52.1 (type A, supplied from the public LV network: lighting 3 %,
 * other uses 5 %; type B, own LV supply: 6 % / 8 %); NEC 210.19(A) and 215.2(A) informational notes
 * (3 % branch circuit or feeder, 5 % feeder + branch).
 */

import { IEC60228, MATERIALS, areaOf, awgDiameter, awgLabel, resistivity, type Material } from '../wire-gauge/model';

export type System = 'dc' | 'ac1' | 'ac3';

export interface Size {
  name: string;
  /** cross-section, m² */
  area: number;
  /** IEC 60228 class-2 maximum DC resistance at 20 °C, Ω/m (copper metric sizes only) */
  r20Table?: number;
}

export const IEC_SIZES: Size[] = IEC60228.map(([mm2, ohmKm]) => ({ name: `${mm2} mm²`, area: mm2 * 1e-6, r20Table: ohmKm * 1e-3 }));
const KCMIL = 0.506707479e-6;
export const AWG_SIZES: Size[] = [
  ...[22, 20, 18, 16, 14, 12, 10, 8, 6, 4, 3, 2, 1, 0, -1, -2, -3].map((n) => ({ name: `${awgLabel(n)} AWG`, area: areaOf(awgDiameter(n)) })),
  ...[250, 300, 350, 400, 500, 600, 750, 1000].map((k) => ({ name: `${k} kcmil`, area: k * KCMIL })),
];
export const sizesOf = (std: 'iec' | 'awg') => (std === 'iec' ? IEC_SIZES : AWG_SIZES);

/** Standard size whose area equals `area` (within 0.01 %), if any. */
export function matchSize(std: 'iec' | 'awg', area: number): Size | undefined {
  return sizesOf(std).find((z) => Math.abs(z.area / area - 1) < 1e-4);
}

/** Skin-effect factor y_s of IEC 60287-1-1 for a DC resistance per metre and frequency (k_s = 1). */
export function skinYs(rdcPerM: number, f: number): number {
  if (!(f > 0)) return 0;
  const xs2 = (8 * Math.PI * f * 1e-7) / rdcPerM;
  const xs = Math.sqrt(xs2);
  // IEC 60287-1-1 §2.1.2: the rational fit up to x_s = 2.8, then its large-conductor formulas
  if (xs <= 2.8) return (xs2 * xs2) / (192 + 0.8 * xs2 * xs2);
  if (xs <= 3.8) return -0.136 - 0.0177 * xs + 0.0563 * xs2;
  return 0.354 * xs - 0.733;
}
export const skinXs = (rdcPerM: number, f: number) => Math.sqrt((8 * Math.PI * f * 1e-7) / rdcPerM);

export interface Conductor {
  /** DC resistance per metre of one conductor at T */
  rdc: number;
  ys: number;
  xs: number;
  /** AC resistance per metre of one conductor */
  r: number;
  /** basis used */
  basis: RBasis;
}

/**
 * Resistance basis: IEC 60228 class-2 maximum (copper metric sizes; others fall back to ρ/A), resistivity at the
 * conductor temperature over the nominal area, or the simplified service resistivity of IEC 60364-5-52 Annex G,
 * ρ₁ = 1.25·ρ₂₀ = 0.0225 Ω·mm²/m (Cu) / 0.036 Ω·mm²/m (Al), which ignores the temperature input.
 */
export type RBasis = 'table' | 'rho' | 'annexg';
export const RHO1_ANNEX_G: Record<Material, number> = { cu: 0.0225e-6, al: 0.036e-6 };

export function conductor(m: Material, area: number, tC: number, f: number, basis: RBasis): Conductor {
  const z = m === 'cu' && basis === 'table' ? matchSize('iec', area) : undefined;
  const alpha = MATERIALS[m].alpha;
  const rdc = basis === 'annexg' ? RHO1_ANNEX_G[m] / area : z?.r20Table != null ? z.r20Table * (1 + alpha * (tC - 20)) : resistivity(m, tC) / area;
  const ys = skinYs(rdc, f);
  return { rdc, ys, xs: f > 0 ? skinXs(rdc, f) : 0, r: rdc * (1 + ys), basis: basis === 'annexg' ? 'annexg' : z?.r20Table != null ? 'table' : 'rho' };
}

export const bFactor = (sys: System) => (sys === 'ac3' ? Math.sqrt(3) : 2);

/** Approximate (code) voltage drop u, V: line-to-line for three-phase. r, x per metre per conductor of the bundle. */
export function dropApprox(sys: System, i: number, len: number, r: number, x: number, pf: number): number {
  const c = sys === 'dc' ? 1 : pf;
  const s = sys === 'dc' ? 0 : Math.sqrt(Math.max(0, 1 - pf * pf));
  return bFactor(sys) * i * len * (r * c + x * s);
}

/** Exact receiving-end voltage (line-to-line for three-phase) for a constant current at cos φ (lagging); NaN if it collapses. */
export function receivingExact(sys: System, v: number, i: number, len: number, r: number, x: number, pf: number): number {
  if (sys === 'dc') return v - 2 * i * r * len;
  const c = pf;
  const s = Math.sqrt(Math.max(0, 1 - pf * pf));
  const k = sys === 'ac3' ? 1 : 2;
  const R = k * r * len;
  const X = k * x * len;
  const vs = sys === 'ac3' ? v / Math.sqrt(3) : v;
  const disc = vs * vs - (i * (X * c - R * s)) ** 2;
  if (disc < 0) return NaN;
  const vr = -i * (R * c + X * s) + Math.sqrt(disc);
  return vr > 0 ? (sys === 'ac3' ? vr * Math.sqrt(3) : vr) : NaN;
}

/** Copper loss of the run, W. */
export const lossOf = (sys: System, i: number, len: number, r: number) => (sys === 'ac3' ? 3 : 2) * i * i * r * len;

/** Load current from active power at the nominal voltage. */
export function currentFromPower(sys: System, p: number, v: number, pf: number): number {
  if (sys === 'dc') return p / v;
  return sys === 'ac3' ? p / (Math.sqrt(3) * v * pf) : p / (v * pf);
}
export function powerFromCurrent(sys: System, i: number, v: number, pf: number): number {
  if (sys === 'dc') return i * v;
  return sys === 'ac3' ? Math.sqrt(3) * v * i * pf : v * i * pf;
}

export const LIMITS: Record<string, { label: string; pct: number }> = {
  'iec-a-light': { label: 'IEC 60364 type A, lighting (3 %)', pct: 3 },
  'iec-a-other': { label: 'IEC 60364 type A, other uses (5 %)', pct: 5 },
  'iec-b-light': { label: 'IEC 60364 type B, lighting (6 %)', pct: 6 },
  'iec-b-other': { label: 'IEC 60364 type B, other uses (8 %)', pct: 8 },
  'nec-branch': { label: 'NEC branch or feeder (3 %)', pct: 3 },
  'nec-total': { label: 'NEC feeder + branch (5 %)', pct: 5 },
};
