/**
 * 5G NR link budget pieces (pure functions; f in Hz unless named fGHz, distances in m, levels in dB/dBm).
 *
 *  - Path loss: 3GPP TR 38.901 V19.5.0 (2026-09) §7.4.1, Table 7.4.1-1, for RMa, UMa, UMi-Street Canyon and
 *    InH-Office, LOS and NLOS (the non-optional formulas). f_c in GHz, distances in m, c = 3.0·10⁸ m/s in the
 *    breakpoint distances as the table notes state. UMa/UMi use the effective breakpoint
 *    d'_BP = 4 h'_BS h'_UT f_c / c with h' = h − h_E, h_E = 1 m (note 1; for UMa the 1 m value is the case that
 *    has probability 1 when h_UT < 13 m, see validity()). RMa uses d_BP = 2π h_BS h_UT f_c / c (note 5).
 *    Shadow-fading standard deviations from the same table.
 *  - N_RB: TS 38.101-1 / 38.101-2 V20.1.0 Table 5.3.2-1 (data in ../5g-nr-band-lookup/bands.ts).
 *  - Peak data rate: TS 38.306 V19.4.0 §4.1.2,
 *      R = 10⁻⁶ · v · Q_m · f · R_max · N_RB · 12 / T_s^µ · (1 − OH)  Mbit/s,
 *      R_max = 948/1024, T_s^µ = 10⁻³ / (14 · 2^µ), OH = 0.14 / 0.18 (FR1 / FR2 DL), 0.08 / 0.10 (UL).
 *  - Throughput estimate: the same formula with Q_m·R_max (bits per resource element and layer) replaced by
 *    the attenuated, truncated Shannon bound min(α·log₂(1 + SINR), cap), zero below SINR_min = −10 dB
 *    (3GPP TR 36.942 V19.0.0 Annex A.1, Table A.1: α = 0.6 DL / 0.4 UL, SINR_MIN = −10 dB). Departure: the default
 *    cap is the NR peak Q_m·R_max, not the table's LTE baseline Thru_MAX (4.4 / 2.0 bit/s/Hz), which is an option.
 */

import { NRB_FR1, NRB_FR2 } from '@/calculators/5g-nr-band-lookup/bands';

export type Scenario = 'UMa' | 'UMi' | 'RMa' | 'InH';
export type FR = 'FR1' | 'FR2';

const C_SPEC = 3.0e8; // TR 38.901 Table 7.4.1-1 notes 1 and 5
const lg = Math.log10;

export interface PathInputs {
  scenario: Scenario;
  los: boolean;
  /** carrier (Hz) */
  f: number;
  hBS: number;
  hUT: number;
  /** RMa average building height and street width (m) */
  h: number;
  w: number;
}

export const d3dOf = (d2d: number, p: PathInputs) => Math.hypot(d2d, p.hBS - p.hUT);

/** Breakpoint distance (m) used by the scenario's LOS formula (d'_BP for UMa/UMi, d_BP for RMa, none for InH). */
export function breakpoint(p: PathInputs): number | null {
  if (p.scenario === 'RMa') return (2 * Math.PI * p.hBS * p.hUT * p.f) / C_SPEC;
  if (p.scenario === 'UMa' || p.scenario === 'UMi') return Math.max(0, (4 * (p.hBS - 1) * (p.hUT - 1) * p.f) / C_SPEC);
  return null;
}

function rmaPl1(d3: number, fc: number, h: number): number {
  return 20 * lg((40 * Math.PI * d3 * fc) / 3) + Math.min(0.03 * h ** 1.72, 10) * lg(d3) - Math.min(0.044 * h ** 1.72, 14.77) + 0.002 * lg(h) * d3;
}

/** LOS path loss (dB) at 2-D distance d2d. */
export function plLos(d2d: number, p: PathInputs): number {
  const fc = p.f / 1e9;
  const d3 = d3dOf(d2d, p);
  const dh = p.hBS - p.hUT;
  switch (p.scenario) {
    case 'UMa': {
      const bp = breakpoint(p)!;
      if (d2d <= bp) return 28.0 + 22 * lg(d3) + 20 * lg(fc);
      return 28.0 + 40 * lg(d3) + 20 * lg(fc) - 9 * lg(bp * bp + dh * dh);
    }
    case 'UMi': {
      const bp = breakpoint(p)!;
      if (d2d <= bp) return 32.4 + 21 * lg(d3) + 20 * lg(fc);
      return 32.4 + 40 * lg(d3) + 20 * lg(fc) - 9.5 * lg(bp * bp + dh * dh);
    }
    case 'RMa': {
      const bp = breakpoint(p)!;
      if (d2d <= bp) return rmaPl1(d3, fc, p.h);
      return rmaPl1(bp, fc, p.h) + 40 * lg(d3 / bp);
    }
    case 'InH':
      return 32.4 + 17.3 * lg(d3) + 20 * lg(fc);
  }
}

/** Path loss (dB) for the chosen LOS / NLOS condition; NLOS is the larger of the LOS and NLOS′ formulas. */
export function pathLoss(d2d: number, p: PathInputs): number {
  const los = plLos(d2d, p);
  if (p.los) return los;
  const fc = p.f / 1e9;
  const d3 = d3dOf(d2d, p);
  let nl: number;
  switch (p.scenario) {
    case 'UMa':
      nl = 13.54 + 39.08 * lg(d3) + 20 * lg(fc) - 0.6 * (p.hUT - 1.5);
      break;
    case 'UMi':
      nl = 35.3 * lg(d3) + 22.4 + 21.3 * lg(fc) - 0.3 * (p.hUT - 1.5);
      break;
    case 'RMa':
      nl = 161.04 - 7.1 * lg(p.w) + 7.5 * lg(p.h) - (24.37 - 3.7 * (p.h / p.hBS) ** 2) * lg(p.hBS) + (43.42 - 3.1 * lg(p.hBS)) * (lg(d3) - 3) + 20 * lg(fc) - (3.2 * lg(11.75 * p.hUT) ** 2 - 4.97);
      break;
    case 'InH':
      nl = 38.3 * lg(d3) + 17.3 + 24.9 * lg(fc);
      break;
  }
  return Math.max(los, nl);
}

/** Shadow-fading standard deviation (dB) from Table 7.4.1-1. */
export function sigmaSF(d2d: number, p: PathInputs): number {
  if (p.scenario === 'RMa') return p.los ? (d2d < (breakpoint(p) ?? Infinity) ? 4 : 6) : 8;
  if (p.scenario === 'UMa') return p.los ? 4 : 6;
  if (p.scenario === 'UMi') return p.los ? 4 : 7.82;
  return p.los ? 3 : 8.03;
}

export interface Validity {
  dMin: number;
  dMax: number;
  /** what d is measured as (2-D outdoors, 3-D for InH) */
  dKind: '2D' | '3D';
  fMaxGHz: number;
  issues: string[];
}

/** Applicability ranges of Table 7.4.1-1 and its notes, with the issues the inputs raise. */
export function validity(d2d: number, p: PathInputs): Validity {
  const fc = p.f / 1e9;
  const issues: string[] = [];
  const fMax = p.scenario === 'RMa' ? 30 : 100;
  if (fc < 0.5 || fc > fMax) issues.push(`the frequency ${+fc.toPrecision(4)} GHz is outside 0.5–${fMax} GHz`);
  let v: Validity;
  if (p.scenario === 'InH') {
    v = { dMin: 1, dMax: 150, dKind: '3D', fMaxGHz: fMax, issues };
    const d3 = d3dOf(d2d, p);
    if (d3 < 1 || d3 > 150) issues.push(`the 3-D distance ${+d3.toPrecision(4)} m is outside 1–150 m`);
    return v;
  }
  const dMax = p.scenario === 'RMa' && p.los ? 10e3 : 5e3;
  v = { dMin: 10, dMax, dKind: '2D', fMaxGHz: fMax, issues };
  if (d2d < 10 || d2d > dMax) issues.push(`the distance ${+d2d.toPrecision(4)} m is outside 10 m–${dMax / 1e3} km`);
  if (p.scenario === 'UMa' || p.scenario === 'UMi') {
    if (p.hUT < 1.5 || p.hUT > 22.5) issues.push(`the UE height ${p.hUT} m is outside 1.5–22.5 m`);
    const hRef = p.scenario === 'UMa' ? 25 : 10;
    if (Math.abs(p.hBS - hRef) > 1e-9) issues.push(`the base-station height ${p.hBS} m differs from the ${hRef} m the ${p.scenario} formulas were fitted for`);
    if (p.scenario === 'UMa' && p.hUT >= 13) issues.push(`with a UE at ${p.hUT} m the environment height h_E is random in the standard (12–${(p.hUT - 1.5).toFixed(1)} m with some probability); this page uses h_E = 1 m`);
  }
  if (p.scenario === 'RMa') {
    if (p.hBS < 10 || p.hBS > 150) issues.push(`the base-station height ${p.hBS} m is outside 10–150 m`);
    if (p.hUT < 1 || p.hUT > 10) issues.push(`the UE height ${p.hUT} m is outside 1–10 m`);
    if (p.h < 5 || p.h > 50) issues.push(`the building height ${p.h} m is outside 5–50 m`);
    if (p.w < 5 || p.w > 50) issues.push(`the street width ${p.w} m is outside 5–50 m`);
  }
  return v;
}

/** N_RB from Table 5.3.2-1, or null when the SCS / bandwidth pair is not defined in that frequency range. */
export function nrb(fr: FR, scsKhz: number, bwMHz: number): number | null {
  return (fr === 'FR1' ? NRB_FR1 : NRB_FR2)[scsKhz]?.[String(bwMHz)] ?? null;
}

/** Valid (SCS, bandwidth) pairs of a frequency range. */
export function validPairs(fr: FR): [number, number][] {
  const t = fr === 'FR1' ? NRB_FR1 : NRB_FR2;
  return Object.entries(t).flatMap(([scs, row]) => Object.keys(row).map((bw) => [+scs, +bw] as [number, number]));
}

export const R_MAX = 948 / 1024;
export const SINR_MIN_DB = -10;
export const overhead = (fr: FR, dl: boolean) => (fr === 'FR1' ? (dl ? 0.14 : 0.08) : dl ? 0.18 : 0.1);
/** Average OFDM symbol duration (s), normal cyclic prefix. */
export const symbolTime = (mu: number) => 1e-3 / (14 * 2 ** mu);

export interface RateInputs {
  layers: number;
  qm: number;
  /** scaling factor f (1, 0.8, 0.75, 0.4) */
  scale: number;
  nrb: number;
  mu: number;
  fr: FR;
  dl: boolean;
}

/** TS 38.306 §4.1.2 approximate maximum data rate (bit/s) for one carrier. */
export function peakRate(r: RateInputs): number {
  return r.layers * r.qm * r.scale * R_MAX * ((r.nrb * 12) / symbolTime(r.mu)) * (1 - overhead(r.fr, r.dl));
}

export type CapKind = 'nr' | 'tr36942';
/** TR 36.942 Table A.1 Thru_MAX (bit/s/Hz): 4.4 downlink (64-QAM 4/5), 2.0 uplink (16-QAM 3/4). */
export const THRU_MAX_36942 = { dl: 4.4, ul: 2.0 };

/**
 * Ceiling of the efficiency per resource element and layer: 'nr' = the NR peak Q_m·R_max (7.41 bit for 256-QAM,
 * a departure from TR 36.942, whose LTE-era baseline caps at Thru_MAX), 'tr36942' = Thru_MAX of Table A.1.
 */
export const efficiencyCap = (kind: CapKind, qm: number, dl: boolean) => (kind === 'tr36942' ? Math.min(dl ? THRU_MAX_36942.dl : THRU_MAX_36942.ul, qm * R_MAX) : qm * R_MAX);

/** Bits per resource element and layer from the attenuated Shannon bound, truncated at the given ceiling. */
export function shannonEfficiency(sinrDb: number, alpha: number, cap: number): number {
  if (sinrDb < SINR_MIN_DB) return 0;
  return Math.min(alpha * Math.log2(1 + 10 ** (sinrDb / 10)), cap);
}

/** Throughput estimate (bit/s): the 38.306 formula with the Shannon-bound efficiency in place of Q_m·R_max. */
export function rateEstimate(r: RateInputs, sinrDb: number, alpha: number, cap: number): number {
  return r.layers * r.scale * shannonEfficiency(sinrDb, alpha, cap) * ((r.nrb * 12) / symbolTime(r.mu)) * (1 - overhead(r.fr, r.dl));
}
