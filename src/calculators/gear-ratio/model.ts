/**
 * Gear trains — pure equations, SI in/out.
 *
 * Ratio and direction (kinematics of simple and compound trains): Shigley's Mechanical Engineering Design,
 * 10th ed., §13-13 "Gear trains" (train value e = product of driving teeth / product of driven teeth; each
 * external mesh reverses the direction, an idler changes the direction but not the value, an internal mesh
 * keeps the direction).
 * Torque through a stage: T_out = T_in · i · η (power balance P_out = η · P_in).
 * Reflected inertia J_L/i² and the optimum ratio √(J_L/J_M) for the fastest acceleration of a pure inertia
 * load: Hughes & Drury, Electric Motors and Drives, 4th ed. (2013), ch. 1 (optimum gear ratio).
 * The efficiency-weighted form √(J_L/(η·J_M)) follows from the same torque balance with T_out = η·i·T_gear.
 * Minimum teeth without undercut for a full-depth involute rack-generated pinion: z_min = 2/sin²α (α = 20° → 17.1),
 * Shigley §13-5 / ISO 53 basic rack (addendum = 1 module).
 */

export type Mesh = 'external' | 'internal' | 'belt';

export interface Stage {
  /** driver teeth (or pulley teeth / diameter for a belt) */
  z1: number;
  /** driven teeth */
  z2: number;
  mesh: Mesh;
  /** idler gears in an external mesh: each reverses the direction, none changes the ratio */
  idlers: number;
  /** efficiency per mesh, % */
  eta: number;
}

export const stageRatio = (s: Stage): number => s.z2 / s.z1;
/** meshes the power passes through in a stage (an external stage with idlers has 1 + idlers meshes) */
export const meshes = (s: Stage): number => (s.mesh === 'external' ? 1 + Math.max(0, s.idlers) : 1);
export const stageEff = (s: Stage): number => (s.eta / 100) ** meshes(s);
/** direction reversals in a stage */
export const reversals = (s: Stage): number => (s.mesh === 'external' ? 1 + Math.max(0, s.idlers) : 0);

export interface TrainResult {
  ratio: number;
  eff: number;
  /** +1 output turns the same way as the input, −1 opposite */
  dir: 1 | -1;
  /** cumulative ratio, efficiency and direction after each stage */
  cum: { ratio: number; eff: number; dir: 1 | -1 }[];
}

export function train(stages: Stage[]): TrainResult {
  let ratio = 1;
  let eff = 1;
  let flips = 0;
  const cum: TrainResult['cum'] = [];
  for (const s of stages) {
    ratio *= stageRatio(s);
    eff *= stageEff(s);
    flips += reversals(s);
    cum.push({ ratio, eff, dir: flips % 2 ? -1 : 1 });
  }
  return { ratio, eff, dir: flips % 2 ? -1 : 1, cum };
}

/** Load-shaft acceleration from motor torque T (no load torque, gear inertias neglected): T = J_M·i·α + J_L·α/(η·i). */
export const loadAccel = (tM: number, jM: number, jL: number, i: number, eta: number): number => tM / (jM * i + jL / (eta * i));

/** Ratio that maximises loadAccel: i = √(J_L/(η·J_M)) (η = 1: the textbook √(J_L/J_M)). */
export const optimumRatio = (jM: number, jL: number, eta = 1): number => Math.sqrt(jL / (eta * jM));

/** Fewest teeth a 20° full-depth involute pinion can have without undercut when cut by a rack: 2/sin²α. */
export const minTeethNoUndercut = (alphaDeg = 20): number => 2 / Math.sin((alphaDeg * Math.PI) / 180) ** 2;
