/**
 * Differential-mode input filter for a switching converter — pure model (no DOM, SI in/out).
 *
 * Noise source. The converter's input current is periodic and piecewise linear (buck: trapezoidal pulses of
 * height ≈ I_out with the inductor ripple on top and finite edges; boost: a continuous triangle round I_L). Its
 * Fourier amplitudes are computed exactly, segment by segment (∫(p + m·t)e^(−jkt)dt in closed form), so the
 * square-wave value 2I·sin(πD)/π of TI AN-2162 (SNVA489C, eq. 3) and the trapezoid envelope of C. R. Paul,
 * Introduction to EMC, 2nd ed., §3.2 are special cases.
 *
 * DM circuit per harmonic (TI AN-2162 Fig. 4; Erickson & Maksimović ch. 10):
 *   current source I_n ∥ Z_B  →  series Z_f (L_DM + CMC leakage, with DCR and winding C)  →  Z_A = C_x ∥ 2·Z_LISN
 *   Z_B = C_in (ESR) ∥ optional damping leg (R_d + C_d).
 * Each LISN carries the DM current, so the receiver on one line reads V = I_LISN·Z_LISN = V_A / 2.
 *
 * LISN impedance (terminal to ground, one line):
 *   CISPR 16-1-2 V-network 50 Ω ∥ (50 µH + 5 Ω)  (CISPR 32 mains-port tests)
 *   CISPR 25 artificial network 50 Ω ∥ 5 µH
 *   ideal 50 Ω
 *
 * Limits (dBµV, narrow-band: a steady harmonic reads its rms value on every detector):
 *   CISPR 32 (= CISPR 22) mains port, Class B: QP 66→56 (0.15–0.5 MHz, linear in log f), 56 (0.5–5), 60 (5–30);
 *     AV 56→46, 46, 50. Class A: QP 79 (0.15–0.5), 73 (0.5–30); AV 66, 60.
 *   CISPR 25 voltage method, Class 5 (PK/QP/AV): LW 0.15–0.30 MHz 70/57/50, MW 0.53–1.8 54/41/34,
 *     SW 5.9–6.2 53/40/33, CB 26–28 44/31/24; each class below adds 10 (LW), 8 (MW) or 6 dB (SW, CB).
 *
 * Middlebrook: the converter's input looks like a negative resistance R_N = −V²/P; the filter's output impedance
 * seen from the converter (stiff source) must stay well below |R_N| (Erickson & Maksimović 2e §10.2).
 */

import { type Cx, abs, add, cx, div, inv, mul, scale } from '@/core/math/complex';

export type Topology = 'buck' | 'boost';

/** One period of the input current as (t, i) corners, t from 0 to T. */
export type Wave = [number, number][];

/** Buck input current: pulses of I_out ± ΔI/2 during D·T with linear edges of t_r (centred on the 50 % points). */
export function buckWave(iout: number, ripple: number, d: number, fsw: number, tr: number): Wave {
  const T = 1 / fsw;
  const ton = d * T;
  const e = Math.min(tr, 0.98 * ton, 0.98 * (T - ton));
  const i1 = iout - ripple / 2;
  const i2 = iout + ripple / 2;
  // ramp of the flat top continued through the edges
  const top = (t: number) => i1 + ((i2 - i1) * t) / ton;
  return [
    [0, 0],
    [e, top(e / 2)],
    [ton, top(ton - e / 2)],
    [ton + e, 0],
    [T, 0],
  ];
}

/** Boost (continuous) input current: triangle round I_L, rising during D·T. */
export function boostWave(il: number, ripple: number, d: number, fsw: number): Wave {
  const T = 1 / fsw;
  return [
    [0, il - ripple / 2],
    [d * T, il + ripple / 2],
    [T, il - ripple / 2],
  ];
}

/** Peak amplitude of harmonic n of a piecewise-linear periodic wave: |c_n| = (2/T)|∫ i(t) e^(−jnωt) dt|. */
export function harmonic(w: Wave, n: number): number {
  const T = w[w.length - 1][0];
  const k = (2 * Math.PI * n) / T;
  let re = 0;
  let im = 0;
  for (let i = 1; i < w.length; i++) {
    const [ta, ia] = w[i - 1];
    const [tb, ib] = w[i];
    if (tb <= ta) continue;
    const m = (ib - ia) / (tb - ta);
    // ∫_a^b (ia + m(t − ta)) e^(−jkt) dt = [ (i(t))·(j/k)·e^(−jkt) ]_a^b + (m/k²)[ e^(−jkt) ]_a^b
    const ea = cx(Math.cos(k * ta), -Math.sin(k * ta));
    const eb = cx(Math.cos(k * tb), -Math.sin(k * tb));
    const termB = mul(cx(0, ib / k), eb);
    const termA = mul(cx(0, ia / k), ea);
    re += termB.re - termA.re + (m / (k * k)) * (eb.re - ea.re);
    im += termB.im - termA.im + (m / (k * k)) * (eb.im - ea.im);
  }
  return (2 / T) * Math.hypot(re, im);
}

export function average(w: Wave): number {
  const T = w[w.length - 1][0];
  let a = 0;
  for (let i = 1; i < w.length; i++) a += ((w[i][0] - w[i - 1][0]) * (w[i][1] + w[i - 1][1])) / 2;
  return a / T;
}

export type LisnKind = 'amn50' | 'an5' | 'ideal';
export function zLisn(kind: LisnKind, f: number): Cx {
  const w = 2 * Math.PI * f;
  if (kind === 'ideal') return cx(50);
  const branch = kind === 'amn50' ? cx(5, w * 50e-6) : cx(0, w * 5e-6);
  // 50 Ω ∥ branch
  return div(scale(branch, 50), add(cx(50), branch));
}

export interface DmFilter {
  /** total DM inductance in the loop: discrete inductor(s) + CMC leakage (H) */
  lt: number;
  /** total DC resistance in the loop (Ω) */
  rdc: number;
  /** winding capacitance across the DM inductance (F), 0 = none */
  cp: number;
  /** X capacitor (F), 0 = none; with ESL (H) */
  cx: number;
  eslX: number;
  /** converter input capacitance (F) and its ESR (Ω) */
  cin: number;
  esrIn: number;
  /** damping leg across C_in, null = none */
  damp: { rd: number; cd: number } | null;
  lisn: LisnKind;
}

const W = (f: number) => 2 * Math.PI * f;

export function zB(p: DmFilter, f: number): Cx {
  let y = inv(cx(p.esrIn, -1 / (W(f) * p.cin)));
  if (p.damp) y = add(y, inv(cx(p.damp.rd, -1 / (W(f) * p.damp.cd))));
  return inv(y);
}

export function zSeries(p: DmFilter, f: number): Cx {
  const z = cx(p.rdc, W(f) * p.lt);
  if (!(p.cp > 0) || !(p.lt > 0)) return z;
  return div(z, add(cx(1), mul(cx(0, W(f) * p.cp), z)));
}

/** Z_A: X capacitor in parallel with the two LISNs in series (the DM loop). */
export function zA(p: DmFilter, f: number): Cx {
  const zl = scale(zLisn(p.lisn, f), 2);
  if (!(p.cx > 0)) return zl;
  const zc = cx(0, W(f) * p.eslX - 1 / (W(f) * p.cx));
  return div(mul(zl, zc), add(zl, zc));
}

/** Receiver voltage (peak, V) on one LISN per ampere of harmonic source current, with the filter in place. */
export function lisnPerAmp(p: DmFilter, f: number): number {
  const b = zB(p, f);
  const a = zA(p, f);
  const s = zSeries(p, f);
  // current divider: I_f = I·Z_B/(Z_B + Z_f + Z_A); V_A = I_f·Z_A; receiver reads V_A/2
  return abs(div(mul(b, a), add(add(b, s), a))) / 2;
}

/** Same with no filter: the converter with only its own C_in on the LISNs (no damping leg either). */
export function lisnPerAmpBare(p: DmFilter, f: number): number {
  const bare: DmFilter = { ...p, lt: 0, rdc: 0, cp: 0, cx: 0, damp: null };
  return lisnPerAmp(bare, f);
}

/** Filter output impedance seen by the converter, source side shorted (stiff supply): Z_f ∥ Z_B. */
export function zOutStiff(p: DmFilter, f: number): Cx {
  const s = zSeries(p, f);
  const b = zB(p, f);
  return div(mul(s, b), add(s, b));
}

/** Same with the LISN as the source (test setup): (Z_A + Z_f) ∥ Z_B. */
export function zOutLisn(p: DmFilter, f: number): Cx {
  const s = add(zSeries(p, f), zA(p, f));
  const b = zB(p, f);
  return div(mul(s, b), add(s, b));
}

export const dbuv = (vPeak: number) => 20 * Math.log10(vPeak / Math.SQRT2 / 1e-6);

// ── limits ──────────────────────────────────────────────────────────────────────────────────────────────

export type Detector = 'av' | 'qp' | 'pk';
export interface LimitBand {
  f1: number;
  f2: number;
  /** level at f1 and f2 (dBµV), linear in log f between them */
  l1: number;
  l2: number;
  name?: string;
}

const C32: Record<'A' | 'B', Record<'qp' | 'av', LimitBand[]>> = {
  B: {
    qp: [
      { f1: 0.15e6, f2: 0.5e6, l1: 66, l2: 56 },
      { f1: 0.5e6, f2: 5e6, l1: 56, l2: 56 },
      { f1: 5e6, f2: 30e6, l1: 60, l2: 60 },
    ],
    av: [
      { f1: 0.15e6, f2: 0.5e6, l1: 56, l2: 46 },
      { f1: 0.5e6, f2: 5e6, l1: 46, l2: 46 },
      { f1: 5e6, f2: 30e6, l1: 50, l2: 50 },
    ],
  },
  A: {
    qp: [
      { f1: 0.15e6, f2: 0.5e6, l1: 79, l2: 79 },
      { f1: 0.5e6, f2: 30e6, l1: 73, l2: 73 },
    ],
    av: [
      { f1: 0.15e6, f2: 0.5e6, l1: 66, l2: 66 },
      { f1: 0.5e6, f2: 30e6, l1: 60, l2: 60 },
    ],
  },
};

/** CISPR 25 voltage-method Class 5 (PK, QP, AV) and the step per class, bands below 30 MHz. */
const C25: { name: string; f1: number; f2: number; pk: number; qp: number; av: number; step: number }[] = [
  { name: 'LW', f1: 0.15e6, f2: 0.3e6, pk: 70, qp: 57, av: 50, step: 10 },
  { name: 'MW', f1: 0.53e6, f2: 1.8e6, pk: 54, qp: 41, av: 34, step: 8 },
  { name: 'SW', f1: 5.9e6, f2: 6.2e6, pk: 53, qp: 40, av: 33, step: 6 },
  { name: 'CB', f1: 26e6, f2: 28e6, pk: 44, qp: 31, av: 24, step: 6 },
];

export const STANDARDS = ['CISPR 32 Class B', 'CISPR 32 Class A', 'CISPR 25 Class 5', 'CISPR 25 Class 4', 'CISPR 25 Class 3', 'CISPR 25 Class 2', 'CISPR 25 Class 1', 'Flat limit'] as const;
export type Standard = (typeof STANDARDS)[number];

/** Limit bands for a standard and detector. CISPR 32 has no peak limit: a peak reading is judged against QP. */
export function limitBands(std: Standard, det: Detector, flat: number): LimitBand[] {
  if (std === 'Flat limit') return [{ f1: 0.15e6, f2: 30e6, l1: flat, l2: flat }];
  if (std.startsWith('CISPR 32')) {
    const cls = std.endsWith('A') ? 'A' : 'B';
    return C32[cls][det === 'av' ? 'av' : 'qp'];
  }
  const cls = Number(std.slice(-1));
  return C25.map((b) => {
    const l = b[det] + (5 - cls) * b.step;
    return { f1: b.f1, f2: b.f2, l1: l, l2: l, name: b.name };
  });
}

/** The limit at f (dBµV), or null outside every band. At a band edge shared by two bands the lower limit applies. */
export function limitAt(bands: LimitBand[], f: number): number | null {
  let out: number | null = null;
  for (const b of bands) {
    if (f < b.f1 * (1 - 1e-12) || f > b.f2 * (1 + 1e-12)) continue;
    const l = b.l1 === b.l2 ? b.l1 : b.l1 + ((b.l2 - b.l1) * Math.log10(f / b.f1)) / Math.log10(b.f2 / b.f1);
    out = out == null ? l : Math.min(out, l);
  }
  return out;
}

export const F_MAX = 30e6;

export interface Harm {
  n: number;
  f: number;
  /** source current amplitude (A, peak) */
  i: number;
  limit: number;
  /** receiver level without / with the filter (dBµV) */
  bare: number;
  filt: number;
}

/** Harmonics of the source that fall inside a limit band (≤ 30 MHz), with the receiver levels. */
export function harmonics(w: Wave, fsw: number, p: DmFilter, bands: LimitBand[]): Harm[] {
  const out: Harm[] = [];
  const nMax = Math.floor((F_MAX * (1 + 1e-12)) / fsw);
  for (let n = 1; n <= nMax; n++) {
    const f = n * fsw;
    const lim = limitAt(bands, f);
    if (lim == null) continue;
    const i = harmonic(w, n);
    if (!(i > 0)) continue;
    out.push({ n, f, i, limit: lim, bare: dbuv(i * lisnPerAmpBare(p, f)), filt: dbuv(i * lisnPerAmp(p, f)) });
  }
  return out;
}

/** Margin (dB) of the worst harmonic: limit − level; +∞ when no harmonic falls in a band. */
export function worstMargin(hs: { f: number; i: number; limit: number }[], p: DmFilter): { margin: number; at: number } {
  let m = Infinity;
  let at = -1;
  hs.forEach((h, k) => {
    const v = h.limit - dbuv(h.i * lisnPerAmp(p, h.f));
    if (v < m) {
      m = v;
      at = k;
    }
  });
  return { margin: m, at };
}

/** TI AN-2162 (SNVA489C) eq. 4: X capacitor that puts the filter resonance a decade below f_s; null when C_in alone does. */
export function an2162Cfa(cin: number, lf: number, fs: number): number | null {
  const x = cin * lf * ((2 * Math.PI * fs) / 10) ** 2 - 1;
  return x > 0 ? cin / x : null;
}

/** TI AN-2162 eq. 3: first-harmonic voltage across C_in (V peak) for a square-wave input current of height I. */
export const an2162Vin = (i: number, d: number, fs: number, cin: number) => (i / (Math.PI ** 2 * fs * cin)) * Math.sin(Math.PI * d);
