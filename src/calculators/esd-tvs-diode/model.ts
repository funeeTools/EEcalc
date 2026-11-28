/**
 * ESD TVS diode — equations (pure, SI in / SI out).
 *
 * IEC 61000-4-2:2008 (Ed. 2.0), §6.2, the idealised contact-discharge current (Figure 2, 4 kV):
 *
 *   I(t) = I₁/k₁ · (t/τ₁)ⁿ/(1 + (t/τ₁)ⁿ) · e^(−t/τ₂)  +  I₂/k₂ · (t/τ₃)ⁿ/(1 + (t/τ₃)ⁿ) · e^(−t/τ₄)
 *   k₁ = exp(−τ₁/τ₂ · (n τ₂/τ₁)^(1/n)),  k₂ = exp(−τ₃/τ₄ · (n τ₄/τ₃)^(1/n))
 *   τ₁ = 1.1 ns, τ₂ = 2 ns, τ₃ = 12 ns, τ₄ = 37 ns, I₁ = 16.6 A, I₂ = 9.3 A (at 4 kV), n = 1.8
 *
 * scaled in proportion to the test voltage (Table 3 nominal: 3.75 A/kV first peak, 2 A/kV at 30 ns, 1 A/kV at 60 ns;
 * the equation itself gives 3.73, 2.00 and 1.00 A/kV — the page uses the equation,
 * times measured from the 10 % point of the first peak). The standard specifies no air-discharge current; the
 * page uses the contact waveform at the air test voltage as an upper estimate (real air discharges at high
 * voltage rise more slowly).
 *
 * Clamp (TLP model, as TVS datasheets quote R_dyn from a fit of the TLP curve):
 *   v_TVS(t) = V_BR + R_dyn · i(t),      v_IC(t) = v_TVS(t) + L_stub · di/dt
 * L_stub is the inductance of the path from the protected line through the TVS to ground, shared with the IC.
 *
 * 8/20 µs surge (IEC 61000-4-5): the current shape i = I_p · (t/τ)³ e^(3 − t/τ)/27, τ = 3.911 µs (the
 * t³·e^(−t/τ) form of IEEE C62.41.2 Annex B; it gives T₁ = 1.25·(t₉₀ − t₁₀) = 8.02 µs and T₂ = 19.94 µs from the
 * virtual origin, checked in the tests). ∫i dt = 6τ·e³/27 · I_p and ∫i² dt = (720/128)·τ·e⁶/729 · I_p².
 * With the datasheet rating (I_PP, P_PP → V_C = P_PP/I_PP) and a linear clamp from V_BR, the energy the TVS
 * absorbs in its rated pulse is  E = V_BR·∫i dt + (V_C − V_BR)/I_PP · ∫i² dt.
 *
 * Signal loading: a shunt C on a matched line of impedance Z₀ sees Z₀/2 (both directions), so
 *   |S₂₁| = 1/|1 + jωCZ₀/2|,  f₃dB = 1/(πZ₀C),  added 10–90 % rise time = 2.2·(Z₀/2)·C
 * (H. Johnson, M. Graham, High-Speed Digital Design, 1993, §4.6 capacitive loads).
 */

export const T1 = 1.1e-9;
export const T2 = 2e-9;
export const T3 = 12e-9;
export const T4 = 37e-9;
export const I1 = 16.6;
export const I2 = 9.3;
export const N = 1.8;
export const V_REF = 4000;
const K1 = Math.exp(-(T1 / T2) * ((N * T2) / T1) ** (1 / N));
const K2 = Math.exp(-(T3 / T4) * ((N * T4) / T3) ** (1 / N));

/** Contact-discharge current at t (s) for a 4 kV discharge (A). */
export function iec4kV(t: number): number {
  if (!(t > 0)) return 0;
  const x1 = (t / T1) ** N;
  const x3 = (t / T3) ** N;
  return (I1 / K1) * (x1 / (1 + x1)) * Math.exp(-t / T2) + (I2 / K2) * (x3 / (1 + x3)) * Math.exp(-t / T4);
}

/** d/dt of iec4kV (A/s). */
export function diec4kV(t: number): number {
  if (!(t > 0)) return 0;
  const term = (I: number, K: number, ta: number, tb: number) => {
    const x = (t / ta) ** N;
    const dx = (N * x) / t; // d(x)/dt
    return (I / K) * Math.exp(-t / tb) * (dx / (1 + x) ** 2 - x / (1 + x) / tb);
  };
  return term(I1, K1, T1, T2) + term(I2, K2, T3, T4);
}

/** Time grid: fine through the first peak, coarser on the tail (0 … 400 ns). */
const GRID: number[] = (() => {
  const g: number[] = [];
  for (let t = 0; t < 10e-9; t += 0.005e-9) g.push(t);
  for (let t = 10e-9; t <= 400e-9 + 1e-15; t += 0.25e-9) g.push(t);
  return g;
})();
const IG = GRID.map(iec4kV);
const DG = GRID.map(diec4kV);

/** First peak of the 4 kV waveform and its time; the 10 % point; the 10–90 % rise. */
export const WAVE = (() => {
  let k = 0;
  while (k + 1 < GRID.length && IG[k + 1] >= IG[k]) k++;
  const pk = golden((t) => iec4kV(t), GRID[Math.max(k - 1, 0)], GRID[k + 1]);
  const ip = iec4kV(pk);
  const cross = (lvl: number) => bisect((t) => iec4kV(t) - lvl * ip, 1e-13, pk);
  const t10 = cross(0.1);
  const t90 = cross(0.9);
  return { ip, tPeak: pk, t10, tr: t90 - t10, i30: iec4kV(t10 + 30e-9), i60: iec4kV(t10 + 60e-9) };
})();

function bisect(f: (x: number) => number, a: number, b: number): number {
  let fa = f(a);
  for (let i = 0; i < 200; i++) {
    const m = (a + b) / 2;
    const fm = f(m);
    if (fm > 0 === fa > 0) {
      a = m;
      fa = fm;
    } else b = m;
    if (b - a < 1e-18) break;
  }
  return (a + b) / 2;
}

/** x in [a, b] that maximises f (golden section). */
function golden(f: (x: number) => number, a: number, b: number): number {
  const phi = (Math.sqrt(5) - 1) / 2;
  let x1 = b - phi * (b - a);
  let x2 = a + phi * (b - a);
  let f1 = f(x1);
  let f2 = f(x2);
  for (let i = 0; i < 80 && b - a > 1e-16; i++) {
    if (f1 > f2) {
      b = x2;
      x2 = x1;
      f2 = f1;
      x1 = b - phi * (b - a);
      f1 = f(x1);
    } else {
      a = x1;
      x1 = x2;
      f1 = f2;
      x2 = a + phi * (b - a);
      f2 = f(x2);
    }
  }
  return (a + b) / 2;
}

export interface ClampParams {
  /** test voltage (V) */
  v: number;
  vbr: number;
  rdyn: number;
  lStub: number;
}

/** Highest voltage at the IC over the pulse, and when (V, s). */
export function peakAtIc(p: ClampParams): { v: number; t: number } {
  const k = p.v / V_REF;
  const g = (j: number) => p.rdyn * IG[j] + p.lStub * DG[j];
  let best = -Infinity;
  let j0 = 0;
  for (let j = 0; j < GRID.length; j++) {
    const v = g(j);
    if (v > best) {
      best = v;
      j0 = j;
    }
  }
  const h = (t: number) => p.rdyn * iec4kV(t) + p.lStub * diec4kV(t);
  const t = golden(h, GRID[Math.max(j0 - 1, 0)], GRID[Math.min(j0 + 1, GRID.length - 1)]);
  const vt = h(t);
  const [bv, bt] = vt >= best ? [vt, t] : [best, GRID[j0]];
  return { v: p.vbr + k * Math.max(bv, 0), t: bt };
}

/** Voltage at the IC at time t (V). */
export const vIcAt = (p: ClampParams, t: number) => p.vbr + (p.v / V_REF) * (p.rdyn * iec4kV(t) + p.lStub * diec4kV(t));

/** Energy delivered into the TVS during the discharge (J), ∫(V_BR + R_dyn i) i dt over 0 … 400 ns. */
export function esdEnergy(v: number, vbr: number, rdyn: number): number {
  const k = v / V_REF;
  let e = 0;
  for (let j = 1; j < GRID.length; j++) {
    const dt = GRID[j] - GRID[j - 1];
    const f = (i: number) => (vbr + rdyn * k * i) * k * i;
    e += 0.5 * dt * (f(IG[j]) + f(IG[j - 1]));
  }
  return e;
}

export const TAU_820 = 3.911e-6;
/** 8/20 µs current normalised to a 1 A peak. */
export const i820 = (t: number) => (t > 0 ? ((t / TAU_820) ** 3 * Math.exp(3 - t / TAU_820)) / 27 : 0);
/** ∫ i dt and ∫ i² dt of the 8/20 pulse per ampere (per A²) of peak. */
export const Q820 = (6 * TAU_820 * Math.exp(3)) / 27;
export const Q2_820 = ((720 / 128) * TAU_820 * Math.exp(6)) / 729;

/** Energy the TVS absorbs in an 8/20 pulse of peak ip with a linear clamp V_BR → vcAtIpp (J). */
export function surgeEnergy(ip: number, vbr: number, rSurge: number): number {
  return vbr * Q820 * ip + rSurge * Q2_820 * ip * ip;
}

/** Shunt capacitance on a matched line: insertion loss (dB), 3 dB frequency, added 10–90 % rise. */
export function lineLoading(c: number, z0: number, f: number): { il: number; f3: number; tr: number } {
  const x = Math.PI * f * c * z0; // ωCZ₀/2
  return { il: 10 * Math.log10(1 + x * x), f3: 1 / (Math.PI * z0 * c), tr: 2.2 * (z0 / 2) * c };
}

/** Time grid and the 4 kV waveform on it (for graphs). */
export const waveform = { t: GRID, i: IG, di: DG };
