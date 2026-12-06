/**
 * Trace width, current & resistance — pure model (no DOM), SI in/out.
 *
 * Heating: the IPC-2221 empirical fit (IPC-2221A §6.2, Fig. 6-4, from the NBS report 4283 charts of
 * 1956 via MIL-STD-275 / IPC-D-275):
 *   I = k · ΔT^0.44 · A^0.725     (I in A, ΔT in °C, A in mil²)
 *   k = 0.048 for external (outer-layer) conductors, 0.024 for internal ones (the external chart derated by half).
 * Chart span: ΔT 10–100 °C, up to 35 A external (17.5 A internal), A ≤ 700 mil², W ≤ 400 mil, ½–3 oz copper.
 *
 * Resistance: R = ρ(T_c) · ℓ / A_ac · K, with ρ linear in temperature, the uniform-layer AC area and the
 * Hammerstad–Jensen roughness factor K (all in `@/calculators/skin-effect/model`, the shared conductor model).
 *
 * The temperature chain (builder 2026-12-05): the copper sits at T_c = T_A + ΔT. At AC the trace dissipates
 * I²·R_ac instead of I²·R_dc, so the heating uses the DC current that gives the same loss,
 *   I_eq = I · √(R_ac / R_dc),
 * which is energy conservation: the IPC fit relates a DC current to a rise, and the heat per length is what
 * the board sees. Because R_ac/R_dc itself depends on T_c (δ ∝ √ρ), T_c is the root of
 *   T_c − T_A − ΔT_IPC(I · √(R_ac/R_dc at T_c)) = 0,
 * which is strictly increasing in T_c (the ratio falls as the copper warms), so it has exactly one root,
 * bracketed by [T_A, T_A + ΔT at the T_A ratio].
 */

import { brent } from '@/core/calc/solve';
import { type ReturnPath, freqForDepth, hjFactor, layerArea, onsetDepth, rhoAt, skinDepth } from '@/calculators/skin-effect/model';

export const MIL = 25.4e-6;
export const MIL2 = MIL * MIL;
/** The project's copper weight: 1 oz/ft² = 34.79 µm (1.37 mil). */
export const OZ = 34.79e-6;
export const EXP_DT = 0.44;
export const EXP_A = 0.725;

export type Layer = 'external' | 'internal';
export const K_IPC: Record<Layer, number> = { external: 0.048, internal: 0.024 };

/** IPC-2221 current for a rise ΔT (°C) and a cross-section `area` (m²). */
export function ipcCurrent(layer: Layer, dT: number, area: number): number {
  return K_IPC[layer] * dT ** EXP_DT * (area / MIL2) ** EXP_A;
}

/** IPC-2221 rise (°C) for a current and a cross-section (m²). */
export function ipcRise(layer: Layer, i: number, area: number): number {
  return (i / (K_IPC[layer] * (area / MIL2) ** EXP_A)) ** (1 / EXP_DT);
}

/** IPC-2221 cross-section (m²) for a current and rise. */
export function ipcArea(layer: Layer, i: number, dT: number): number {
  return (i / (K_IPC[layer] * dT ** EXP_DT)) ** (1 / EXP_A) * MIL2;
}

export interface TraceIn {
  layer: Layer;
  ret: ReturnPath;
  /** width, thickness, length (m) */
  w: number;
  t: number;
  len: number;
  /** rms current (A) */
  i: number;
  /** ambient (°C) */
  ta: number;
  /** a copper temperature entered by the user (°C), or null for T_A + ΔT */
  tcFixed: number | null;
  /** frequency (Hz), 0 = DC */
  f: number;
  /** rms roughness (m) */
  rough: number;
  rho20: number;
  alpha: number;
}

/** R_ac / R_dc at copper temperature tc: geometry (skin) factor and roughness factor. */
export function acFactors(p: TraceIn, tc: number): { delta: number; skin: number; rough: number; ratio: number } {
  if (!(p.f > 0)) return { delta: Infinity, skin: 1, rough: 1, ratio: 1 };
  const delta = skinDepth(rhoAt(p.rho20, p.alpha, tc), p.f);
  const skin = (p.w * p.t) / layerArea(p.w, p.t, delta, p.ret);
  const rough = hjFactor(p.rough, delta);
  return { delta, skin, rough, ratio: skin * rough };
}

/** Copper temperature and rise for these inputs (see the header: one root of an increasing function). */
export function copperTemp(p: TraceIn): { tc: number; rise: number; ratio: number } {
  const area = p.w * p.t;
  const riseAt = (ratio: number) => ipcRise(p.layer, p.i * Math.sqrt(ratio), area);
  if (p.tcFixed != null) {
    const ratio = acFactors(p, p.tcFixed).ratio;
    return { tc: p.tcFixed, rise: riseAt(ratio), ratio };
  }
  if (!(p.f > 0)) {
    const rise = riseAt(1);
    return { tc: p.ta + rise, rise, ratio: 1 };
  }
  const h = (tc: number) => tc - p.ta - riseAt(acFactors(p, tc).ratio);
  const hi = p.ta + riseAt(acFactors(p, p.ta).ratio);
  // h(T_A) < 0 and h(hi) ≥ 0 in exact arithmetic; when rounding leaves h(hi) ≤ 0, hi is the root to float precision
  const tc = hi > p.ta && Number.isFinite(hi) && h(hi) > 0 ? brent(h, p.ta, hi, 1e-12 * Math.max(1, Math.abs(hi))) : hi;
  const ratio = acFactors(p, tc).ratio;
  return { tc, rise: tc - p.ta, ratio };
}

export interface TraceOut {
  area: number;
  areaMil2: number;
  rise: number;
  tc: number;
  /** loss-equivalent DC current used for the heating */
  iEq: number;
  rho: number;
  /** DC resistance at T_c and at 20 °C */
  rdc: number;
  rdc20: number;
  /** resistance at f (= rdc at DC) */
  r: number;
  ratio: number;
  skin: number;
  roughK: number;
  delta: number;
  drop: number;
  loss: number;
  /** current density (A/m²) */
  j: number;
  /** R at f per metre */
  rPerLen: number;
  /** DC sheet resistance (Ω/□) and number of squares */
  sheet: number;
  squares: number;
  /** frequency at which the skin layer starts to narrow the current path */
  fOnset: number;
}

export function analyse(p: TraceIn): TraceOut {
  const area = p.w * p.t;
  const { tc, rise, ratio } = copperTemp(p);
  const ac = acFactors(p, tc);
  const rho = rhoAt(p.rho20, p.alpha, tc);
  const rdcPer = rho / area;
  const rPerLen = rdcPer * ratio;
  const r = rPerLen * p.len;
  return {
    area,
    areaMil2: area / MIL2,
    rise,
    tc,
    iEq: p.i * Math.sqrt(ratio),
    rho,
    rdc: rdcPer * p.len,
    rdc20: (p.rho20 * p.len) / area,
    r,
    ratio,
    skin: ac.skin,
    roughK: ac.rough,
    delta: ac.delta,
    drop: p.i * r,
    loss: p.i * p.i * r,
    j: p.i / area,
    rPerLen,
    sheet: rho / p.t,
    squares: p.len / p.w,
    fOnset: freqForDepth(rho, onsetDepth(p.w, p.t, p.ret)),
  };
}

/** Width that the other layer type (internal ↔ external) needs for the same DC current and rise. */
export function otherLayerWidth(layer: Layer, w: number): number {
  const other: Layer = layer === 'external' ? 'internal' : 'external';
  return w * (K_IPC[layer] / K_IPC[other]) ** (1 / EXP_A);
}
