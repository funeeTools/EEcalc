/**
 * Shared induction-machine model (used by the slip, VFD, Steinmetz and rotary-converter pages).
 *
 * Synchronous speed and slip: n_s = 120·f/p, s = (n_s − n)/n_s, f_r = s·f (Chapman, Electric Machinery
 * Fundamentals, 4th ed., §7-3; Fitzgerald & Kingsley, Electric Machinery, 6th ed., §6.2).
 *
 * Per-phase equivalent circuit (IEEE recommended form: R₁ + jX₁, magnetising branch jX_M, rotor R₂/s + jX₂, all
 * referred to the stator; Chapman §7-3, Fitzgerald §6.4–6.5; IEEE Std 112). Core loss is not in the circuit; it is
 * lumped with friction and windage into P_rot, taken off the converted power as Chapman does.
 *   Thevenin: V_TH = V_φ·jX_M/(R₁ + j(X₁ + X_M)), Z_TH = jX_M(R₁ + jX₁)/(R₁ + j(X₁ + X_M))
 *   T_ind = 3·V_TH²·(R₂/s) / (ω_s·[(R_TH + R₂/s)² + (X_TH + X₂)²])
 *   s_max = R₂/√(R_TH² + (X_TH + X₂)²),  T_max = 3·V_TH² / (2ω_s·[R_TH + √(R_TH² + (X_TH + X₂)²)])
 *
 * Unbalanced supply (Steinmetz connection, rotary converter idler): symmetrical components with the positive-sequence
 * impedance Z(s) and the negative-sequence impedance Z(2 − s) (Fitzgerald & Kingsley §9.6 / appendix on
 * unbalanced operation; Chapman's single-phase chapter, cross-field/double-revolving-field theory). The rotor sees
 * the negative-sequence field at slip 2 − s, so its torque is T = 3/ω_s·(|I₂₊|²R₂/s − |I₂₋|²R₂/(2 − s)).
 *
 * All values SI; parameters are per phase of the equivalent star (Y), at the supply frequency.
 */

export const RPM = (2 * Math.PI) / 60; // 1 rpm in rad/s
export const SQ3 = Math.sqrt(3);

/** Synchronous speed in rpm for frequency f (Hz) and p poles. */
export const syncRpm = (f: number, p: number) => (120 * f) / p;
export const slipOf = (n: number, ns: number) => (ns - n) / ns;

// ── complex helpers (tiny, local)
export type C = [number, number];
export const cx = (re: number, im = 0): C => [re, im];
export const add = (a: C, b: C): C => [a[0] + b[0], a[1] + b[1]];
export const sub = (a: C, b: C): C => [a[0] - b[0], a[1] - b[1]];
export const mul = (a: C, b: C): C => [a[0] * b[0] - a[1] * b[1], a[0] * b[1] + a[1] * b[0]];
export const div = (a: C, b: C): C => {
  const d = b[0] * b[0] + b[1] * b[1];
  return [(a[0] * b[0] + a[1] * b[1]) / d, (a[1] * b[0] - a[0] * b[1]) / d];
};
export const abs = (a: C) => Math.hypot(a[0], a[1]);
export const arg = (a: C) => Math.atan2(a[1], a[0]);
export const polar = (r: number, th: number): C => [r * Math.cos(th), r * Math.sin(th)];
export const conj = (a: C): C => [a[0], -a[1]];
const A: C = polar(1, (2 * Math.PI) / 3); // a = 1∠120°
const A2: C = polar(1, (-2 * Math.PI) / 3);

/** Equivalent-circuit parameters per phase (Y equivalent), ohms at the supply frequency. */
export interface Machine {
  r1: number;
  x1: number;
  r2: number;
  x2: number;
  xm: number;
}

/** Rotor branch impedance R₂/s + jX₂; at s → 0 it is an open circuit (returned as null). */
const rotorZ = (m: Machine, s: number): C | null => (s === 0 ? null : [m.r2 / s, m.x2]);

/** Input impedance per phase at slip s (positive sequence; use 2 − s for negative sequence). */
export function zIn(m: Machine, s: number): C {
  const zm: C = [0, m.xm];
  const zr = rotorZ(m, s);
  const par = zr ? div(mul(zm, zr), add(zm, zr)) : zm;
  return add([m.r1, m.x1], par);
}

/** Share of the stator current that flows in the rotor branch at slip s. */
export function rotorShare(m: Machine, s: number): C {
  const zr = rotorZ(m, s);
  if (!zr) return [0, 0];
  return div([0, m.xm], add([0, m.xm], zr));
}

export function thevenin(m: Machine, vph: number) {
  const den: C = [m.r1, m.x1 + m.xm];
  const vth = abs(div([0, vph * m.xm], den));
  const zth = div(mul([0, m.xm], [m.r1, m.x1]), den);
  return { vth, rth: zth[0], xth: zth[1] };
}

/** Breakdown (pull-out) torque and its slip, and starting torque, for phase voltage vph and synchronous speed ws (rad/s). */
export function curvePoints(m: Machine, vph: number, ws: number) {
  const { vth, rth, xth } = thevenin(m, vph);
  const zx = Math.hypot(rth, xth + m.x2);
  const sMax = m.r2 / zx;
  const tMax = (3 * vth * vth) / (2 * ws * (rth + zx));
  return { vth, rth, xth, sMax, tMax, tStart: torqueAt(m, vph, ws, 1) };
}

/** Induced (air-gap) torque at slip s, balanced supply (Thevenin form). Negative s → generating. */
export function torqueAt(m: Machine, vph: number, ws: number, s: number): number {
  if (s === 0) return 0;
  const { vth, rth, xth } = thevenin(m, vph);
  const r = m.r2 / s;
  return (3 * vth * vth * r) / (ws * ((rth + r) ** 2 + (xth + m.x2) ** 2));
}

/** Full balanced operating point at slip s (Chapman's power-flow bookkeeping). */
export function operate(m: Machine, vph: number, ws: number, s: number, pRot: number) {
  const z = zIn(m, s);
  const i1 = div([vph, 0], z);
  const i2 = abs(mul(i1, rotorShare(m, s)));
  const iA = abs(i1);
  const pIn = 3 * vph * i1[0];
  const qIn = -3 * vph * i1[1];
  const pScl = 3 * iA * iA * m.r1;
  const pAg = s === 0 ? 0 : (3 * i2 * i2 * m.r2) / s; // air-gap power
  const pRcl = s * pAg;
  const pConv = (1 - s) * pAg;
  const wm = (1 - s) * ws;
  const pOut = wm > 0 ? pConv - pRot : pConv; // rotational loss only while the shaft turns (0 at standstill)
  const tInd = s === 0 ? 0 : pAg / ws;
  const tShaft = wm > 0 ? pOut / wm : tInd;
  const pf = Math.cos(arg(z));
  return { z, i1, iA, i2, pIn, qIn, pScl, pAg, pRcl, pConv, pOut, tInd, tShaft, pf, eta: pIn > 0 && pOut > 0 ? pOut / pIn : 0 };
}

// ── single-phase supply with capacitors on the third terminal ──────────────────────────────────────────

export interface Unit {
  m: Machine;
  s: number;
}

/**
 * Machines (balanced windings, Y-equivalent parameters) fed from a single-phase voltage V between terminals
 * 1 and 2, with capacitor c13 between terminals 1 and 3 and c23 between 2 and 3 (the Steinmetz connection is one
 * capacitor; a rotary converter idler may have both). Terminal 2 is the reference (0 V), V₁ = V.
 * The third terminal floats: its voltage is found from KCL (linear in V₃). Returns terminal voltages, sequence
 * components and, per machine, line currents, winding (Y-phase) currents and torque.
 */
export function singlePhaseFed(units: Unit[], v: number, w: number, c13: number, c23: number) {
  const v1: C = [v, 0];
  const v2: C = [0, 0];
  const per = (v3: C) => {
    // line-to-line voltages → sequence components of the Y-equivalent phase voltages
    const vab = sub(v1, v2);
    const vbc = sub(v2, v3);
    const vca = sub(v3, v1);
    const vl1 = mul([1 / 3, 0], add(vab, add(mul(A, vbc), mul(A2, vca))));
    const vl2 = mul([1 / 3, 0], add(vab, add(mul(A2, vbc), mul(A, vca))));
    const vp1 = div(vl1, polar(SQ3, Math.PI / 6));
    const vp2 = div(vl2, polar(SQ3, -Math.PI / 6));
    const ms = units.map((u) => {
      const z1 = zIn(u.m, u.s);
      const z2 = zIn(u.m, 2 - u.s);
      const i1 = div(vp1, z1);
      const i2 = div(vp2, z2);
      const ia = add(i1, i2);
      const ib = add(mul(A2, i1), mul(A, i2));
      const ic = add(mul(A, i1), mul(A2, i2));
      return { i1, i2, ia, ib, ic };
    });
    const ic = ms.reduce((acc, x) => add(acc, x.ic), [0, 0] as C);
    // current leaving node 3 into the machines must come from the capacitors
    const fromCaps = add(mul([0, w * c13], sub(v1, v3)), mul([0, w * c23], sub(v2, v3)));
    return { ms, f: sub(ic, fromCaps), vp1, vp2 };
  };
  const f0 = per([0, 0]).f;
  const f1 = per([1, 0]).f;
  const fj = per([0, 1]).f;
  // f(v3) = f0 + k·v3 with complex k (the network is linear in V₃): k = f(1) − f(0); check with f(j).
  const k = sub(f1, f0);
  void fj;
  const v3 = div(mul([-1, 0], f0), k);
  const sol = per(v3);
  const units2 = units.map((u, i) => {
    const x = sol.ms[i];
    const r1 = abs(mul(x.i1, rotorShare(u.m, u.s)));
    const r2 = abs(mul(x.i2, rotorShare(u.m, 2 - u.s)));
    return { ...x, rotor1: r1, rotor2: r2 };
  });
  return { v1, v2, v3, vp1: sol.vp1, vp2: sol.vp2, units: units2 };
}

/** Torque of one machine from its positive- and negative-sequence rotor currents. */
export const seqTorque = (m: Machine, s: number, ws: number, r1: number, r2: number) =>
  (3 / ws) * ((s === 0 ? 0 : (r1 * r1 * m.r2) / s) - (r2 * r2 * m.r2) / (2 - s));

/** Winding current magnitudes for a star (line currents) or delta (branch currents) connection. */
export function windingCurrents(u: { i1: C; i2: C; ia: C; ib: C; ic: C }, conn: 'wye' | 'delta'): number[] {
  if (conn === 'wye') return [abs(u.ia), abs(u.ib), abs(u.ic)];
  // Δ branch current for each sequence: I_ab = I_a/(√3∠−30°) for +seq, I_a/(√3∠30°) for −seq
  const k1 = polar(1 / SQ3, Math.PI / 6);
  const k2 = polar(1 / SQ3, -Math.PI / 6);
  const ab1 = mul(u.i1, k1);
  const ab2 = mul(u.i2, k2);
  return [abs(add(ab1, ab2)), abs(add(mul(A2, ab1), mul(A, ab2))), abs(add(mul(A, ab1), mul(A2, ab2)))];
}

/** Defaults shared by the pages that need an equivalent circuit. */
export const CHAPMAN_25HP: Machine = { r1: 0.641, x1: 1.106, r2: 0.332, x2: 0.464, xm: 26.3 }; // 460 V Y, 60 Hz, 4 poles
export const KRAUSE_3HP: Machine = { r1: 0.435, x1: 0.754, r2: 0.816, x2: 0.754, xm: 26.13 }; // 220 V, 60 Hz, 4 poles
