/**
 * Strain-gauge bridges — the seven gauge arrangements of Vishay Micro-Measurements Tech Note TN-507-1,
 * Table 1 (plus a quarter bridge with a temperature-compensating dummy gauge), evaluated exactly with the
 * shared four-arm bridge model (../wheatstone-bridge/model.ts). Each gauge arm is R_g(1 + GF·ε_i) with
 * ε_i = ±ε or ∓νε; completion and dummy arms stay at R_g. Arm numbering as in TN-507 (R₁…R₄ around the
 * ring, R₁/R₄ one half, R₂/R₃ the other). Lead resistance is added to the arms it sits in:
 *   quarter 2-wire: 2R_ℓ in R₁; quarter 3-wire: R_ℓ in R₁ and R_ℓ in R₄ (the third lead carries no current);
 *   half bridges in one half (R₁, R₄): 3-wire, R_ℓ in each; half bridge in opposite arms: 2R_ℓ in R₁ and R₃;
 *   full bridges: 2R_ℓ in series with the excitation (4-wire) or none with remote sense (6-wire).
 * Constant-voltage excitation, as TN-507 assumes. The output is the change from the unstrained state
 * (an instrument zeroed before loading); the unstrained offset is reported separately.
 */

import { type Arms, bridge } from '../wheatstone-bridge/model';

export type Config = 'q' | 'qd' | 'hPoisson' | 'hBend' | 'hOpp' | 'fColumn' | 'fBeam' | 'fBend';

export interface ConfigInfo {
  label: string;
  /** TN-507 Table 1 case number (0 = the dummy-gauge quarter bridge, electrically case 1) */
  tn: number;
  /** Strain multiplier per arm, in units of ε: 1, −1, 'nu' (−ν), 'pnu' (+ν), 0 = fixed resistor, 'd' = dummy gauge */
  arms: (number | 'nu' | 'pnu' | 'd')[];
  /** Bridge factor N: V_o/E ≈ N·GF·ε/4 for small strain */
  n: (nu: number) => number;
  /** Where the lead resistance goes */
  leads: 'quarter' | 'half' | 'opposite' | 'full';
}

export const CONFIGS: Record<Config, ConfigInfo> = {
  q: { label: 'Quarter bridge', tn: 1, arms: [1, 0, 0, 0], n: () => 1, leads: 'quarter' },
  qd: { label: 'Quarter + dummy gauge', tn: 0, arms: [1, 0, 0, 'd'], n: () => 1, leads: 'quarter' },
  hPoisson: { label: 'Half: axial + Poisson', tn: 2, arms: [1, 0, 0, 'nu'], n: (nu) => 1 + nu, leads: 'half' },
  hBend: { label: 'Half: bending (±ε)', tn: 3, arms: [1, 0, 0, -1], n: () => 2, leads: 'half' },
  hOpp: { label: 'Half: opposite arms', tn: 4, arms: [1, 0, 1, 0], n: () => 2, leads: 'opposite' },
  fColumn: { label: 'Full: Poisson (column)', tn: 5, arms: [1, 'nu', 1, 'nu'], n: (nu) => 2 * (1 + nu), leads: 'full' },
  fBeam: { label: 'Full: Poisson (beam)', tn: 6, arms: [1, 'nu', 'pnu', -1], n: (nu) => 2 * (1 + nu), leads: 'full' },
  fBend: { label: 'Full: bending (±ε)', tn: 7, arms: [1, -1, 1, -1], n: () => 4, leads: 'full' },
};

export interface StrainSetup {
  config: Config;
  rg: number;
  gf: number;
  nu: number;
  vex: number;
  rLead: number;
  /** quarter bridges: 3-wire connection */
  threeWire: boolean;
  /** full bridges: remote sense (6-wire) */
  sense: boolean;
}

/** Relative strain multiplier of each arm (0 for completion resistors and the dummy gauge). */
export function armFactors(c: Config, nu: number): number[] {
  return CONFIGS[c].arms.map((a) => (a === 'nu' ? -nu : a === 'pnu' ? nu : a === 'd' ? 0 : a));
}

/** Strain range in which every gauge keeps a positive resistance: (εmin, εmax). */
export function strainDomain(c: Config, gf: number, nu: number): [number, number] {
  let lo = -Infinity;
  let hi = Infinity;
  for (const k of armFactors(c, nu)) {
    if (k > 0) lo = Math.max(lo, -1 / (gf * k));
    if (k < 0) hi = Math.min(hi, -1 / (gf * k));
  }
  return [lo, hi];
}

export function arms(p: StrainSetup, eps: number, withLeads = true): Arms {
  const a = armFactors(p.config, p.nu).map((k) => p.rg * (1 + p.gf * k * eps)) as Arms;
  if (!withLeads || !(p.rLead > 0)) return a;
  const rl = p.rLead;
  switch (CONFIGS[p.config].leads) {
    case 'quarter':
      if (p.threeWire) {
        a[0] += rl;
        a[3] += rl;
      } else {
        a[0] += 2 * rl;
        if (p.config === 'qd') a[3] += 2 * rl;
      }
      break;
    case 'half':
      a[0] += rl;
      a[3] += rl;
      break;
    case 'opposite':
      a[0] += 2 * rl;
      a[2] += 2 * rl;
      break;
    case 'full':
      break;
  }
  return a;
}

/** Excitation reaching the bridge corners (4-wire full bridges lose some in the two excitation leads). */
export function bridgeVoltage(p: StrainSetup, eps: number): number {
  if (CONFIGS[p.config].leads !== 'full' || p.sense || !(p.rLead > 0)) return p.vex;
  const a = arms(p, eps);
  const rin = ((a[0] + a[3]) * (a[1] + a[2])) / (a[0] + a[1] + a[2] + a[3]);
  return (p.vex * rin) / (rin + 2 * p.rLead);
}

/** Open-circuit output at strain ε (includes any unstrained offset from the leads). */
export function rawOut(p: StrainSetup, eps: number, withLeads = true): number {
  const e = withLeads ? bridgeVoltage(p, eps) : p.vex;
  return bridge(arms(p, eps, withLeads), 'v', e).vo;
}

/** Output change from the unstrained state — what a zeroed instrument reads. */
export function deltaOut(p: StrainSetup, eps: number, withLeads = true): number {
  return rawOut(p, eps, withLeads) - rawOut(p, 0, withLeads);
}

/** Small-strain (linear) output E·N·GF·ε/4. */
export function linearOut(p: StrainSetup, eps: number): number {
  return (p.vex * CONFIGS[p.config].n(p.nu) * p.gf * eps) / 4;
}

/**
 * TN-507 Table 1 closed forms (E_o/E in V/V, ε dimensionless) — kept only as an independent check of the
 * exact bridge evaluation; the page itself uses rawOut().
 */
export function tn507(c: Config, gf: number, nu: number, eps: number): number {
  const x = gf * eps;
  switch (c) {
    case 'q':
    case 'qd':
      return x / (4 + 2 * x);
    case 'hPoisson':
      return (x * (1 + nu)) / (4 + 2 * x * (1 - nu));
    case 'hBend':
      return x / 2;
    case 'hOpp':
      return x / (2 + x);
    case 'fColumn':
      return (x * (1 + nu)) / (2 + x * (1 - nu));
    case 'fBeam':
      return (x * (1 + nu)) / 2;
    case 'fBend':
      return x;
  }
}
