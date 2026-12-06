/**
 * Series, parallel & current divider — equations only (pure, SI in/out).
 *
 * Kirchhoff’s laws for resistors that are all in series or all in parallel (Horowitz & Hill, The Art of
 * Electronics, 3rd ed., §1.2.2; Alexander & Sadiku, Fundamentals of Electric Circuits, §2.5–2.6):
 *   series    R_eq = Σ R_i        one current, V_i = I·R_i
 *   parallel  1/R_eq = Σ 1/R_i    one voltage, I_i = V·G_i = I·G_i/ΣG (current division)
 *
 * The network can be driven by an ideal voltage, an ideal current, or a voltage source V_s with source resistance
 * R_s (a Thévenin source): I = V_s/(R_s + R_eq), V_net = I·R_eq, for either connection.
 *
 * Solving one resistor R_k is a closed-form inverse of the same equations:
 *   target R_eq   series R_k = R_eq − Σ others;  parallel G_k = 1/R_eq − Σ G_others
 *   target share  (parallel) G_k / (G_k + G_o) = s  ⇒  G_k = s·G_o/(1 − s)
 *   target I_k    (parallel) ideal V: G_k = I_k/V; ideal I: G_k = I_k·G_o/(I − I_k);
 *                 V_s with R_s: G_k = I_k (1 + R_s G_o)/(V_s − I_k R_s)
 *
 * Tolerance: R_eq rises with every R_i, so the worst case is all parts at −tol or all at +tol (exact). The
 * statistical (RSS) spread uses the log sensitivities S_i = ∂ln R_eq/∂ln R_i (series R_i/R_eq, parallel R_eq/R_i;
 * they sum to 1): σ = √Σ(S_i·t_i)².
 */

export type Conn = 'series' | 'parallel';
export type Drive = 'none' | 'v' | 'i' | 'vs';

export function reqOf(conn: Conn, rs: number[]): number {
  if (conn === 'series') return rs.reduce((a, b) => a + b, 0);
  return 1 / rs.reduce((a, r) => a + 1 / r, 0);
}

/** R_eq of all resistors except index k (series: 0 when k is the only one; parallel: ∞) */
export function othersOf(conn: Conn, rs: number[], k: number): number {
  const o = rs.filter((_, i) => i !== k);
  if (!o.length) return conn === 'series' ? 0 : Infinity;
  return reqOf(conn, o);
}

export interface Operating {
  req: number;
  /** Voltage across the network */
  vNet: number;
  /** Current into the network */
  iTot: number;
  /** Per part */
  v: number[];
  i: number[];
  p: number[];
  /** Drop and power in the source resistance */
  vRs: number;
  pRs: number;
}

/** Operating point for a drive. `src` is V (v, vs) or I (i); ignored for 'none'. */
export function operate(conn: Conn, rs: number[], drive: Drive, src: number, rSrc: number): Operating {
  const req = reqOf(conn, rs);
  let vNet = 0;
  let iTot = 0;
  if (drive === 'v') {
    vNet = src;
    iTot = src / req;
  } else if (drive === 'i') {
    iTot = src;
    vNet = src * req;
  } else if (drive === 'vs') {
    iTot = src / (rSrc + req);
    vNet = iTot * req;
  }
  const v = rs.map((r) => (conn === 'series' ? iTot * r : vNet));
  const i = rs.map((r) => (conn === 'series' ? iTot : vNet / r));
  const p = v.map((x, k) => x * i[k]);
  return { req, vNet, iTot, v, i, p, vRs: drive === 'vs' ? iTot * rSrc : 0, pRs: drive === 'vs' ? iTot * iTot * rSrc : 0 };
}

/** Share of the total current in branch k (parallel); 1 for a lone branch. */
export function shareOf(rs: number[], k: number): number {
  const g = rs.reduce((a, r) => a + 1 / r, 0);
  return 1 / rs[k] / g;
}

/** Worst-case R_eq with every part at its −tol and +tol (tolerances as fractions). */
export function worstCase(conn: Conn, rs: number[], tol: number[]): { lo: number; hi: number } {
  return { lo: reqOf(conn, rs.map((r, i) => r * (1 - tol[i]))), hi: reqOf(conn, rs.map((r, i) => r * (1 + tol[i]))) };
}

/** Log sensitivities S_i = ∂ln R_eq / ∂ln R_i */
export function sensitivities(conn: Conn, rs: number[]): number[] {
  const req = reqOf(conn, rs);
  return rs.map((r) => (conn === 'series' ? r / req : req / r));
}

/** Relative RSS spread of R_eq (fraction) for independent part tolerances (fractions, treated as σ-equivalent). */
export function rssSpread(conn: Conn, rs: number[], tol: number[]): number {
  const s = sensitivities(conn, rs);
  return Math.sqrt(s.reduce((a, x, i) => a + (x * tol[i]) ** 2, 0));
}

/** R_k that gives a target R_eq (may be ≤ 0 or ∞ when impossible). */
export function rForReq(conn: Conn, rs: number[], k: number, target: number): number {
  const o = othersOf(conn, rs, k);
  if (conn === 'series') return target - o;
  return 1 / (1 / target - 1 / o);
}

/** R_k (parallel) that takes the share s (0…1) of the total current. */
export function rForShare(rs: number[], k: number, s: number): number {
  const go = 1 / othersOf('parallel', rs, k);
  return (1 - s) / (s * go);
}

/** R_k (parallel) for a target branch current I_k with the given drive (may be ≤ 0 or ∞ when impossible). */
export function rForCurrent(rs: number[], k: number, ik: number, drive: Drive, src: number, rSrc: number): number {
  const go = 1 / othersOf('parallel', rs, k);
  if (drive === 'v') return src / ik;
  if (drive === 'i') return (src - ik) / (ik * go);
  return (src - ik * rSrc) / (ik * (1 + rSrc * go));
}
