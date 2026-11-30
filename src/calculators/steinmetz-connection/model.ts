/**
 * Steinmetz connection: a three-phase induction motor on a single-phase supply, the third terminal fed through a
 * capacitor from one supply line.
 *
 * Analysis (equivalent circuit, symmetrical components): the shared model in induction-motor-slip/model.ts
 * (singlePhaseFed: Z₊ = Z(s), Z₋ = Z(2 − s), node voltage of the floating terminal from KCL; Fitzgerald & Kingsley
 * §9.6 and the unbalanced-operation appendix; Chapman ch. 9 double-revolving-field theory).
 *
 * Balance condition (derived here; the classic Steinmetz result): with V₁₂ = V, V₂₃ = V∠−120°, V₃₁ = V∠120°, KCL at
 * terminal 3 of a balanced Δ of admittance Y per branch with capacitor B_C from 3 to 1 gives
 *   Y·V·(∠60° + ∠120°) + jB_C·V∠120° = 0  →  Y = (B_C/√3)∠−60°
 * so perfect balance needs the motor at a 0.5 lagging power factor, and then B_C = √3·|Y_Δ| = I_L/V, i.e.
 *   C = I_L / (ω·V)   (I_L the motor line current at that point).
 *
 * Rule of thumb: about 70 µF per kW of motor output for 230 V (Springer, Fachkunde Elektrotechnik, 18th ed., 1989,
 * p. 295, after the withdrawn DIN 48501); start capacitor up to twice the run capacitor (Boy, Flachmann, Mai, Die
 * Meisterprüfung Elektrische Maschinen und Steuerungstechnik, 4th ed., 1983, pp. 160–161); output about 80 % of
 * rated (Hille, Fachkunde für Elektroberufe, 7th ed., 1983, p. 251); starting torque 20–50 %, about 30 %, of rated
 * (Fischer & Linse, Elektrotechnik für Maschinenbauer, 10th ed., 2000, p. 273). These were taken from the citations in
 * the German Wikipedia article “Steinmetzschaltung”, not checked against the books. The 70 µF/kW is scaled to other
 * voltages and frequencies with C ∝ P/(f·V²), which follows from C = I/(ωV) with I ∝ P/V.
 */

import { brent } from '@/core/calc/solve';
import { type Machine, type C, SQ3, abs, add, arg, mul, operate, seqTorque, singlePhaseFed, sub, windingCurrents } from '@/calculators/induction-motor-slip/model';

export const RULE_UF_PER_KW = 70; // µF per kW at 230 V, 50 Hz
export const ruleC = (pW: number, v: number, f: number) => RULE_UF_PER_KW * 1e-6 * (pW / 1000) * (230 / v) ** 2 * (50 / f);
export const rulePower = (c: number, v: number, f: number) => (c / (RULE_UF_PER_KW * 1e-6 * (230 / v) ** 2 * (50 / f))) * 1000;
export const balanceC = (iL: number, v: number, f: number) => iL / (2 * Math.PI * f * v);

export type Conn = 'wye' | 'delta';

/** Steinmetz operating point at slip s with run capacitor c (terminal 3 to terminal 1). */
export function steinmetzAt(m: Machine, v: number, f: number, p: number, c: number, s: number, conn: Conn, pRot: number) {
  const w = 2 * Math.PI * f;
  const ws = (2 * w) / p;
  const r = singlePhaseFed([{ m, s }], v, w, c, 0);
  const u = r.units[0];
  const v23 = abs(sub(r.v2, r.v3));
  const v31 = abs(sub(r.v3, r.v1));
  const vuf = abs(r.vp2) / abs(r.vp1);
  const wind = windingCurrents(u, conn);
  const tInd = seqTorque(m, s, ws, u.rotor1, u.rotor2);
  const wm = (1 - s) * ws;
  const pOut = tInd * wm - pRot;
  const iSup: C = add(u.ia, mul([0, w * c], sub(r.v1, r.v3)));
  const pIn = v * iSup[0];
  return { v23, v31, vC: v31, vuf, wind, wMax: Math.max(...wind), tInd, pOut, iSup: abs(iSup), pf: Math.cos(arg(iSup)), pIn, v3: r.v3 };
}

/** Balanced three-phase reference at slip s and line voltage v: winding current and output. */
export function balancedAt(m: Machine, v: number, f: number, p: number, s: number, conn: Conn, pRot: number) {
  const ws = (4 * Math.PI * f) / p;
  const op = operate(m, v / SQ3, ws, s, pRot);
  const iW = conn === 'wye' ? op.iA : op.iA / SQ3;
  return { iW, iL: op.iA, pOut: op.pOut, tInd: op.tInd, pf: op.pf };
}

/** Capacitor that minimises the voltage unbalance |V₋|/|V₊| at slip s (golden-section search on log C). */
export function bestC(m: Machine, v: number, f: number, p: number, s: number, cHi: number): number {
  const g = (lc: number) => steinmetzAt(m, v, f, p, Math.exp(lc), s, 'wye', 0).vuf;
  let a = Math.log(cHi * 1e-4);
  let b = Math.log(cHi);
  const k = (Math.sqrt(5) - 1) / 2;
  let x1 = b - k * (b - a);
  let x2 = a + k * (b - a);
  let f1 = g(x1);
  let f2 = g(x2);
  for (let i = 0; i < 120 && b - a > 1e-10; i++) {
    if (f1 < f2) {
      b = x2;
      x2 = x1;
      f2 = f1;
      x1 = b - k * (b - a);
      f1 = g(x1);
    } else {
      a = x1;
      x1 = x2;
      f1 = f2;
      x2 = a + k * (b - a);
      f2 = g(x2);
    }
  }
  return Math.exp((a + b) / 2);
}

/**
 * Derated output: the largest output at which no winding carries more than its rated current (the rated current
 * being the balanced three-phase current at the rated slip). Returns null when a winding is overloaded at no load.
 */
export function deratedPoint(m: Machine, v: number, f: number, p: number, c: number, conn: Conn, pRot: number, iRated: number, sMax: number) {
  const h = (s: number) => steinmetzAt(m, v, f, p, c, s, conn, pRot).wMax - iRated;
  const s0 = 1e-6;
  if (h(s0) > 0) return null;
  // scan up to the breakdown slip for the first crossing
  const N = 60;
  let lo = s0;
  for (let i = 1; i <= N; i++) {
    const x = s0 + ((sMax - s0) * i) / N;
    if (h(x) > 0) {
      const sd = brent(h, lo, x, 1e-12);
      return { s: sd, ...steinmetzAt(m, v, f, p, c, sd, conn, pRot) };
    }
    lo = x;
  }
  return { s: sMax, ...steinmetzAt(m, v, f, p, c, sMax, conn, pRot), limitedBy: 'breakdown' as const };
}
