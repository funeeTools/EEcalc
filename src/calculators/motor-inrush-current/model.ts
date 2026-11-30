/**
 * Motor inrush — pure functions, SI.
 *
 * AC: the locked-rotor motor is a series R–L per phase (power factor cos φ_LR, X/R = tan φ_LR). Switching a sinusoid
 * v = √2·V·sin(ωt + α) onto it gives (any circuits text, e.g. Chapman appendix on transients; the same result underlies
 * the IEC 60909 peak factor)
 *   i(t) = √2·I·[sin(ωt + α − φ) − sin(α − φ)·e^(−t/τ)],  τ = L/R = tan φ/ω.
 * The first peak is worst for α − φ = −90° (switching at a voltage zero of a nearly inductive circuit); this page
 * searches all α. The factor k = i_pk/(√2·I) tends to 2 as X/R → ∞ — the "up to 2.8 × the rms locked-rotor current"
 * (2√2) quoted in US DOE Motor Systems Tip Sheet #6 (2012), which also notes that no standard limits the peak.
 * DC: L·di/dt = V(t) − R·i − K·ω, J·dω/dt = K·i − T_L (stuck while K·i ≤ T_L at standstill), V(t) = V·min(1, t/t_r);
 * integrated with the exact 2×2 propagator per step (Hughes & Drury ch. 3; maxon “key information”).
 * NEC Table 430.52(C)(1) (2023; Table 430.52 before): maximum branch-circuit short-circuit and ground-fault device rating
 * in % of the motor full-load current — only the columns verified from EEPower (2024): non-time-delay fuse 300 %,
 * dual-element time-delay fuse 175 %, inverse-time breaker 250 % (AC motors other than wound rotor); 150/150/150 %
 * for wound-rotor and DC motors.
 */

export const SQ3 = Math.sqrt(3);
export const HP = 745.69987158227022;

/** Normalised RL switching current at phase angle x = ωt for closing angle a = α − φ and ωτ = q. */
const iNorm = (x: number, a: number, q: number) => Math.sin(x + a) - Math.sin(a) * Math.exp(-x / q);

/** Worst first-peak factor k (peak / (√2·I_rms)) over every closing angle, and the closing angle a = α − φ that gives it. */
export function peakFactor(pf: number): { k: number; a: number; xPk: number } {
  const phi = Math.acos(Math.min(1, Math.max(1e-6, pf)));
  const q = Math.tan(phi) || 1e-9;
  let best = { k: 1, a: 0, xPk: Math.PI / 2 };
  const peakOf = (a: number) => {
    let mx = 0;
    let xm = 0;
    for (let j = 1; j <= 720; j++) {
      const x = (j * 2 * Math.PI) / 720;
      const v = Math.abs(iNorm(x, a, q));
      if (v > mx) { mx = v; xm = x; }
    }
    // golden refine around the grid maximum
    let lo = Math.max(0, xm - Math.PI / 360), hi = xm + Math.PI / 360;
    for (let i = 0; i < 60; i++) {
      const m1 = hi - 0.618 * (hi - lo), m2 = lo + 0.618 * (hi - lo);
      if (Math.abs(iNorm(m1, a, q)) > Math.abs(iNorm(m2, a, q))) hi = m2; else lo = m1;
    }
    const x = (lo + hi) / 2;
    return { v: Math.abs(iNorm(x, a, q)), x };
  };
  for (let d = -180; d < 180; d += 2) {
    const a = (d * Math.PI) / 180;
    const p = peakOf(a);
    if (p.v > best.k) best = { k: p.v, a, xPk: p.x };
  }
  // refine the angle
  let lo = best.a - Math.PI / 90, hi = best.a + Math.PI / 90;
  for (let i = 0; i < 50; i++) {
    const m1 = hi - 0.618 * (hi - lo), m2 = lo + 0.618 * (hi - lo);
    if (peakOf(m1).v > peakOf(m2).v) hi = m2; else lo = m1;
  }
  const a = (lo + hi) / 2;
  const p = peakOf(a);
  return p.v > best.k ? { k: p.v, a, xPk: p.x } : best;
}

/** Worst-case phase current waveform (A) at times t for rms I, frequency f, power factor pf and closing angle a. */
export const waveform = (t: number, irms: number, f: number, pf: number, a: number) => {
  const q = Math.tan(Math.acos(Math.min(1, Math.max(1e-6, pf)))) || 1e-9;
  return Math.SQRT2 * irms * iNorm(2 * Math.PI * f * t, a, q);
};

export interface DcMotor { v: number; r: number; l: number; k: number; j: number; tl: number }

type M2 = [[number, number], [number, number]];
/** e^{A·h} for any real 2×2 matrix (real, repeated or complex eigenvalues). */
function expm2(A: M2, h: number): M2 {
  const s = (A[0][0] + A[1][1]) / 2;
  const det = A[0][0] * A[1][1] - A[0][1] * A[1][0];
  const disc = s * s - det;
  let p: number, q: number; // e^{Ah} = p·I + q·(A − sI)
  if (disc > 1e-12 * s * s) {
    const d = Math.sqrt(disc);
    const e1 = Math.exp((s + d) * h), e2 = Math.exp((s - d) * h);
    p = (e1 + e2) / 2;
    q = (e1 - e2) / (2 * d);
  } else if (disc < -1e-12 * s * s) {
    const w = Math.sqrt(-disc);
    const e = Math.exp(s * h);
    p = e * Math.cos(w * h);
    q = (e * Math.sin(w * h)) / w;
  } else {
    p = Math.exp(s * h);
    q = p * h;
  }
  return [[p + q * (A[0][0] - s), q * A[0][1]], [q * A[1][0], p + q * (A[1][1] - s)]];
}

/**
 * Start-up of a DC motor with a linear voltage ramp of t_r; returns the peak current and sampled traces.
 * The motor is linear, x' = A·x + u(t) with x = [i, ω]: each step uses the exact propagator e^{Ah} with the input held at
 * its mid-step value (exact for a constant input, second order for the ramp, stable for any step, so stiff motors with
 * τ_m ≪ τ_e or τ_e ≪ τ_m are handled). While the load holds the rotor (ω = 0, K·i ≤ T_L) the current follows L, R alone.
 * Steps of min(τ_e, τ_m, t_r)/40, at most 20 000.
 */
export function dcStart(m: DcMotor, tr: number, samples = 0) {
  const te = m.l / m.r;
  const tm = (m.j * m.r) / (m.k * m.k);
  const tEnd = tr + 10 * Math.max(te, tm);
  const volt = (t: number) => (tr > 0 ? m.v * Math.min(1, t / tr) : m.v);
  const fast = Math.min(m.l > 0 ? te : Infinity, tm, tr > 0 ? tr : Infinity);
  const n = Math.max(1, Math.min(20000, Math.ceil((tEnd / fast) * 40)));
  const h = tEnd / n;
  let i = m.l > 0 ? 0 : volt(0) / m.r;
  let w = 0;
  let ipk = i, tpk = 0;
  const out: { t: number[]; i: number[]; w: number[] } = { t: [0], i: [i], w: [0] };
  const every = samples > 0 ? Math.max(1, Math.floor(n / samples)) : 0;
  // free-running propagators
  let E: M2 | null = null, G: M2 | null = null, eL = 0, eM = 0;
  if (m.l > 0) {
    const A: M2 = [[-m.r / m.l, -m.k / m.l], [m.k / m.j, 0]];
    E = expm2(A, h);
    const det = A[0][0] * A[1][1] - A[0][1] * A[1][0];
    const Ai: M2 = [[A[1][1] / det, -A[0][1] / det], [-A[1][0] / det, A[0][0] / det]];
    const EI: M2 = [[E[0][0] - 1, E[0][1]], [E[1][0], E[1][1] - 1]];
    G = [[Ai[0][0] * EI[0][0] + Ai[0][1] * EI[1][0], Ai[0][0] * EI[0][1] + Ai[0][1] * EI[1][1]], [Ai[1][0] * EI[0][0] + Ai[1][1] * EI[1][0], Ai[1][0] * EI[0][1] + Ai[1][1] * EI[1][1]]];
    eL = Math.exp(-h / te);
  } else eM = Math.exp(-h / tm);
  for (let s = 1; s <= n; s++) {
    const v = volt((s - 0.5) * h);
    if (m.l > 0) {
      const locked = (iv: number) => v / m.r + (iv - v / m.r) * eL;
      if (w <= 0 && m.k * i <= m.tl) { i = locked(i); w = 0; }
      else {
        const u0 = v / m.l, u1 = -m.tl / m.j;
        const i2 = E![0][0] * i + E![0][1] * w + G![0][0] * u0 + G![0][1] * u1;
        const w2 = E![1][0] * i + E![1][1] * w + G![1][0] * u0 + G![1][1] * u1;
        if (w2 < 0) { i = locked(i); w = 0; } else { i = i2; w = w2; }
      }
    } else {
      // no inductance: i = (V − Kω)/R, so ω relaxes with τ_m towards (V − R·T_L/K)/K
      const wss = (v - (m.r * m.tl) / m.k) / m.k;
      w = wss > 0 || w > 0 ? Math.max(0, wss + (w - wss) * eM) : 0;
      i = (volt(s * h) - m.k * w) / m.r;
    }
    if (i > ipk) { ipk = i; tpk = s * h; }
    if (every && s % every === 0) { out.t.push(s * h); out.i.push(i); out.w.push(w); }
  }
  return { ipk, tpk, iEnd: i, wEnd: w, te, tm, tEnd, trace: out };
}

export type NecType = 'ac' | 'wound' | 'dc';
/** NEC Table 430.52(C)(1) maxima in % of full-load current (verified columns only). */
export const NEC: Record<NecType, { ntd: number; td: number; itb: number }> = {
  ac: { ntd: 300, td: 175, itb: 250 },
  wound: { ntd: 150, td: 150, itb: 150 },
  dc: { ntd: 150, td: 150, itb: 150 },
};
