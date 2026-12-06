/**
 * Junction temperature & heatsink — equations only (pure, °C, W and °C/W).
 *
 * Every method is the same steady-state, one-dimensional relation (TI SPRA953D, March 2024):
 *
 *   T_J = T_ref + P · θ
 *
 *   θJA method        T_ref = T_A, θ = θJA                                          (SPRA953D eq. 1)
 *   heatsink stack    T_ref = T_A, θ = θJC + θCS + Σθ_layers + n·θSA               (eq. 5; SLVA118A eq. 8–10)
 *     + board path    θ = θJA ∥ (θJC + θCS + Σθ_layers + n·θSA)                    (eq. 6)
 *   ΨJT / ΨJB         T_ref = measured top / board temperature, θ = ΨJT / ΨJB, P = total power (eq. 8, 9)
 *
 * n identical devices share one heatsink: the heatsink carries n times the heat of one device, so its
 * temperature rise is n·P·θSA and, per device, the heatsink counts as n·θSA. With the board path each device
 * is assumed to have its own board path to the air (identical devices, no coupling through the board).
 *
 * θJA here always means the same thing: junction to ambient with no heatsink, for the board the part sits on
 * (a data-sheet θJA is that number for the JEDEC test board). Eq. 6 is SPRA953D's approximation "if θJA is known
 * for the system configuration"; it counts the package top twice (the heatsink replaces part of it), which is
 * why a JEDEC θJA in parallel with a heatsink gives a junction temperature that is too low.
 *
 * All solves are exact closed-form inverses of these equations.
 */

export type Method = 'ja' | 'sink' | 'jt' | 'jb';

export interface PathIn {
  method: Method;
  /** Junction–ambient with no heatsink (°C/W); null = not given (heatsink method only) */
  thetaJA: number | null;
  thetaJC: number;
  thetaCS: number;
  /** Extra series layers between case and heatsink (°C/W each) */
  layers: number[];
  thetaSA: number;
  /** Identical devices on the heatsink */
  n: number;
  /** Board path in parallel with the heatsink stack (SPRA953D eq. 6) */
  board: boolean;
  psiJT: number;
  psiJB: number;
}

/** Parallel combination; ∞ ∥ x = x */
export function par(a: number, b: number): number {
  if (!Number.isFinite(a)) return b;
  if (!Number.isFinite(b)) return a;
  return (a * b) / (a + b);
}

/** Junction to heatsink, per device: θJC + θCS + Σ layers */
export function fixedStack(p: PathIn): number {
  return p.thetaJC + p.thetaCS + p.layers.reduce((a, b) => a + b, 0);
}

/** Heatsink stack seen by one device, junction to ambient: θJC + θCS + Σ + n·θSA (eq. 5, n devices) */
export function stackPath(p: PathIn, thetaSA = p.thetaSA): number {
  return fixedStack(p) + p.n * thetaSA;
}

/** The thermal path θ from the junction to the reference temperature, per device (°C/W). */
export function pathTheta(p: PathIn, thetaSA = p.thetaSA): number {
  switch (p.method) {
    case 'ja':
      return p.thetaJA ?? NaN;
    case 'jt':
      return p.psiJT;
    case 'jb':
      return p.psiJB;
    case 'sink': {
      const st = stackPath(p, thetaSA);
      return p.board && p.thetaJA != null ? par(p.thetaJA, st) : st;
    }
  }
}

/** Share of one device’s heat that flows through the heatsink stack (1 without the board path). */
export function sinkShare(p: PathIn, thetaSA = p.thetaSA): number {
  if (!(p.board && p.thetaJA != null)) return 1;
  const st = stackPath(p, thetaSA);
  if (!Number.isFinite(st)) return 0;
  return p.thetaJA / (p.thetaJA + st);
}

/**
 * θSA that makes the per-device path equal `thetaNeed`. +∞ when the board path alone is already at or below it
 * (no heatsink needed); negative when even θSA = 0 is not enough.
 */
export function requiredThetaSA(p: PathIn, thetaNeed: number): number {
  let st = thetaNeed;
  if (p.board && p.thetaJA != null) {
    if (thetaNeed >= p.thetaJA) return Infinity;
    st = 1 / (1 / thetaNeed - 1 / p.thetaJA);
  }
  return (st - fixedStack(p)) / p.n;
}

/** Node temperatures along the heatsink stack, junction first: J, C, after each layer, S, A. */
export function stackNodes(p: PathIn, P: number, ta: number, thetaSA = p.thetaSA): { tj: number; nodes: number[]; q: number } {
  const theta = pathTheta(p, thetaSA);
  const tj = ta + P * theta;
  const q = P * sinkShare(p, thetaSA); // heat of one device through its stack
  const nodes = [tj];
  let t = tj - q * p.thetaJC;
  nodes.push(t);
  t -= q * p.thetaCS;
  for (const l of p.layers) {
    nodes.push(t);
    t -= q * l;
  }
  nodes.push(ta + p.n * q * thetaSA);
  nodes.push(ta);
  return { tj, nodes, q };
}
