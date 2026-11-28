/**
 * Supercapacitor hold-up — pure model, SI, no DOM.
 *
 * A charged bank (internal voltage v_c, capacitance C, ESR R) feeds a load after the supply fails, until the
 * terminal voltage v_t = v_c − i·R falls to the load's minimum V_min (Kirchhoff; ESR and capacitance as defined for
 * EDLCs in IEC 62391-1). Leakage I_leak drains the cells internally (no ESR drop).
 *   constant current  i = I                              (LDO, linear load, or a converter specified by input current)
 *   constant power    v_t·i = P = P_out/η  →  i(v_c) = 2P / (v_c + √(v_c² − 4RP))   (the stable, low-current root)
 *   C dv_c/dt = −(i + I_leak)   →   t = C ∫_{v_end}^{V_start} dv / (i(v) + I_leak)
 *   v_end = V_min + I·R (CC), V_min + P·R/V_min (CP). A constant-power load can draw P only while v_c ≥ 2√(PR)
 *   (maximum power transfer: v_t = v_c/2); if V_min < √(PR) the converter collapses there first, at v_t = √(PR).
 * With R = 0 and no leakage this is the familiar t = C(V₁² − V₂²)/(2P) of supercapacitor sizing notes (Maxwell /
 * Eaton application notes) and t = C(V₁ − V₂)/I for a constant current.
 * The integral is evaluated by 48-point Gauss–Legendre after v = v_end + (V_start − v_end)·u², which removes the
 * square-root behaviour at the maximum-power point; the CC case is closed form.
 * Bank of n_s × n_p identical cells: C = n_p·C_cell/n_s, R = n_s·ESR_cell/n_p (balanced cells assumed).
 */

const GL_N = 48;
/** Gauss–Legendre nodes and weights on [0, 1] (Newton on P_n) */
const GL = (() => {
  const x: number[] = [];
  const w: number[] = [];
  for (let i = 1; i <= GL_N; i++) {
    let z = Math.cos((Math.PI * (i - 0.25)) / (GL_N + 0.5));
    let dp = 0;
    for (let it = 0; it < 100; it++) {
      let p0 = 1;
      let p1 = z;
      for (let k = 2; k <= GL_N; k++) [p0, p1] = [p1, ((2 * k - 1) * z * p1 - (k - 1) * p0) / k];
      dp = (GL_N * (z * p1 - p0)) / (z * z - 1);
      const dz = p1 / dp;
      z -= dz;
      if (Math.abs(dz) < 1e-15) break;
    }
    x.push((1 - z) / 2);
    w.push(1 / ((1 - z * z) * dp * dp));
  }
  return { x, w };
})();

export interface Bank {
  c: number;
  r: number;
}
export const bank = (cCell: number, esrCell: number, ns: number, np: number): Bank => ({ c: (np * cCell) / ns, r: (ns * esrCell) / np });

export interface Load {
  kind: 'cp' | 'cc';
  /** input power of the load at the capacitor terminals (P_out/η), W — CP */
  p: number;
  /** current, A — CC */
  i: number;
  leak: number;
}

/** Load current drawn from the capacitor terminals at internal voltage vc (A) */
export function iLoad(vc: number, l: Load, r: number): number {
  if (l.kind === 'cc') return l.i;
  if (!(r > 0)) return l.p / vc;
  const a = 4 * r * l.p;
  return (2 * l.p) / (vc + Math.sqrt(Math.max(vc * vc - a, 0)));
}

export interface End {
  /** internal voltage at which the load stops, V */
  vcEnd: number;
  /** terminal voltage then (V_min, or √(PR) at a collapse) */
  vtEnd: number;
  /** true when a CP load collapses at the maximum-power point before reaching V_min */
  collapse: boolean;
}

export function endPoint(vMin: number, l: Load, r: number): End {
  if (l.kind === 'cc') return { vcEnd: vMin + l.i * r, vtEnd: vMin, collapse: false };
  if (!(r > 0) || vMin * vMin >= l.p * r) return { vcEnd: vMin + (r > 0 ? (l.p * r) / vMin : 0), vtEnd: vMin, collapse: false };
  const vt = Math.sqrt(l.p * r);
  return { vcEnd: 2 * vt, vtEnd: vt, collapse: true };
}

/** ∫ g(v) dv / (i(v) + I_leak) from a to b (a < b), per farad — the time per farad for g = 1 */
function integral(a: number, b: number, l: Load, r: number, g: (v: number, i: number) => number = () => 1): number {
  if (!(b > a)) return 0;
  const d = b - a;
  let s = 0;
  for (let k = 0; k < GL_N; k++) {
    const u = GL.x[k];
    const v = a + d * u * u;
    const i = iLoad(v, l, r);
    s += (GL.w[k] * 2 * d * u * g(v, i)) / (i + l.leak);
  }
  return s;
}

/** Time per farad to discharge from vStart to vcEnd (s/F) */
export function secondsPerFarad(vStart: number, vcEnd: number, l: Load, r: number): number {
  if (!(vStart > vcEnd)) return 0;
  if (l.kind === 'cc') return (vStart - vcEnd) / (l.i + l.leak);
  return integral(vcEnd, vStart, l, r);
}

export interface Holdup extends End {
  t: number;
  /** current at the start and at the end, A */
  i0: number;
  i1: number;
  /** terminal voltage at the start, under load */
  vt0: number;
  eCap: number;
  eEsr: number;
  eLeak: number;
  /** energy delivered to the load terminals */
  eTerm: number;
}

export function holdup(c: number, r: number, vStart: number, vMin: number, l: Load): Holdup {
  const end = endPoint(vMin, l, r);
  const t = c * secondsPerFarad(vStart, end.vcEnd, l, r);
  const i0 = iLoad(vStart, l, r);
  const i1 = iLoad(end.vcEnd, l, r);
  const eCap = 0.5 * c * (vStart * vStart - end.vcEnd * end.vcEnd);
  const eEsr = c * integral(end.vcEnd, vStart, l, r, (_v, i) => i * i * r);
  const eLeak = c * integral(end.vcEnd, vStart, l, r, (v) => l.leak * v);
  return { ...end, t, i0, i1, vt0: vStart - i0 * r, eCap, eEsr, eLeak, eTerm: eCap - eEsr - eLeak };
}
