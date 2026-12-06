/**
 * ESD protection with a shunt clamp — equations only (SI in/out).
 *
 * Generator: the IEC 61000-4-2:2008 (Ed. 2) idealised contact-discharge current (Annex B equation),
 *   i(t) = I₁/k₁ · (t/τ₁)ⁿ/(1+(t/τ₁)ⁿ) · e^(−t/τ₂) + I₂/k₂ · (t/τ₃)ⁿ/(1+(t/τ₃)ⁿ) · e^(−t/τ₄),
 *   kⱼ = exp(−(τ_a/τ_b)(n τ_b/τ_a)^(1/n)), τ = 1.1, 2, 12, 37 ns, I₁ = 16.6 A, I₂ = 9.3 A at 4 kV, n = 1.8,
 * scaled linearly with the test voltage. It reproduces the standard's Table 3 (3.73 A/kV first peak at
 * 1.46 ns, 0.81 ns rise, 2.0 A/kV at 30 ns and 1.0 A/kV at 60 ns, both counted from the 10 % point).
 * The 330 Ω discharge resistor is far above any clamp, so the generator is an ideal current source.
 *
 * Circuit (the same for one part and for a comparison): the current enters the line node; a shunt clamp
 * branch (onset V₀ + R·i, in series with the stub inductance L of its trace and via to ground) and the IC
 * branch (series resistor R_s, then the IC pin's own clamp V_int + R_int·i, or no conduction at all) share
 * it. With L = 0 the split is algebraic; with L > 0 the clamp current follows
 *   L di_c/dt = V_int + R_b(i − i_c) − V₀ − R i_c   (R_b = R_s + R_int, while both conduct),
 * integrated exactly step by step (exponential integrator, the source current linear within a step).
 * A pin that does not conduct takes no current, so the line node is V₀ + R i + L di/dt.
 *
 * 8/20 µs surge (IEC 61000-4-5 test current): i(t) = I_p (t/τ)³ e^(−t/τ) / (27 e⁻³), τ = 3.911 µs
 * (the closed form of IEEE C62.41.2-2002 Annex B; front 8.02 µs and duration 19.94 µs checked numerically).
 * Shunt capacitance on a matched line sees Z₀/2: |S₂₁|² = 1/(1 + (π f C Z₀)²), f₋₃dB = 1/(π Z₀ C),
 * 10–90 % rise of 2.2·(Z₀/2)·C, added in quadrature to the signal edge (circuit theory; Johnson & Graham §4).
 */

/** IEC 61000-4-2 Annex B parameters at 4 kV */
const T1 = 1.1e-9;
const T2 = 2e-9;
const T3 = 12e-9;
const T4 = 37e-9;
const I1 = 16.6;
const I2 = 9.3;
const NX = 1.8;
const K1 = Math.exp(-(T1 / T2) * ((NX * T2) / T1) ** (1 / NX));
const K2 = Math.exp(-(T3 / T4) * ((NX * T4) / T3) ** (1 / NX));

/** Contact-discharge current (A) at time t (s) for a test voltage v (V). */
export function iecCurrent(t: number, v: number): number {
  if (t <= 0) return 0;
  const a = (t / T1) ** NX;
  const b = (t / T3) ** NX;
  return (v / 4000) * ((I1 / K1) * (a / (1 + a)) * Math.exp(-t / T2) + (I2 / K2) * (b / (1 + b)) * Math.exp(-t / T4));
}

/** d i/dt (A/s) of the contact-discharge current, analytic. */
export function iecSlope(t: number, v: number): number {
  if (t <= 0) return 0;
  const term = (I: number, K: number, ta: number, tb: number) => {
    const x = (t / ta) ** NX;
    const g = x / (1 + x);
    const dg = (NX * x) / (t * (1 + x) ** 2);
    return (I / K) * Math.exp(-t / tb) * (dg - g / tb);
  };
  return (v / 4000) * (term(I1, K1, T1, T2) + term(I2, K2, T3, T4));
}

/** Time of the 10 % point of the first peak (the origin of the standard's 30 ns and 60 ns values). */
export const T10 = (() => {
  let lo = 0;
  let hi = 1.5e-9;
  const peak = iecCurrent(1.46e-9, 4000);
  for (let i = 0; i < 80; i++) {
    const m = (lo + hi) / 2;
    if (iecCurrent(m, 4000) < 0.1 * peak) lo = m;
    else hi = m;
  }
  return (lo + hi) / 2;
})();
export const T30 = T10 + 30e-9;
export const T60 = T10 + 60e-9;

/** IEC 61000-4-2 Table 1 test levels (V): contact and air discharge, levels 1–4. */
export const IEC_LEVELS = { contact: [2000, 4000, 6000, 8000], air: [2000, 4000, 8000, 15000] } as const;

/** The time grid: fine over the rising edge, coarser on the tail, to 300 ns (energy). */
export const GRID: number[] = (() => {
  const t: number[] = [0];
  const seg = (end: number, dt: number) => {
    let x = t[t.length - 1];
    while (x < end - 1e-18) {
      x = Math.min(end, x + dt);
      t.push(x);
    }
  };
  seg(3e-9, 2.5e-12);
  seg(6e-9, 10e-12);
  seg(T60 + 1e-9, 100e-12);
  seg(300e-9, 1e-9);
  return t;
})();

/** The current and its slope on the grid for a 1 V test voltage (the waveform scales linearly). */
const IG1 = GRID.map((t) => iecCurrent(t, 1));
const SL1 = GRID.map((t) => iecSlope(t, 1));

export interface Clamp {
  /** clamp onset (V, absolute: for a steering array V_DD + its diode onset) */
  v0: number;
  /** dynamic resistance (Ω) */
  r: number;
}

export interface IcPin {
  /** onset of the IC pin's own clamp (V); null = the pin does not conduct */
  vint: number | null;
  /** its resistance (Ω) */
  rint: number;
  /** series resistor between the line and the pin (Ω) */
  rs: number;
}

export interface Pulse {
  t: number[];
  ig: number[];
  /** current in the clamp branch */
  ic: number[];
  /** current into the IC pin */
  iic: number[];
  /** line node (at the clamp, including the stub's L di/dt) */
  vline: number[];
  /** clamp terminal voltage V₀ + R i_c (without the stub) */
  vclamp: number[];
  /** voltage at the IC pin */
  vic: number[];
}

export interface PulseSummary {
  /** whole-pulse peak of the IC voltage and the time */
  vicPeak: number;
  tPeak: number;
  vic30: number;
  vic60: number;
  iicPeak: number;
  iic30: number;
  /** clamp voltage (no stub) and clamp current at the first peak of the source current */
  vclampFirst: number;
  icFirst: number;
  vlineFirst: number;
  /** energy absorbed by the clamp, J */
  energy: number;
}


/**
 * Simulate the discharge into clamp + stub + IC branch. `tEnd` shortens the run when only the first
 * 60 ns matter (solves and sweeps).
 */
/**
 * Simulate the discharge into clamp + stub + IC branch and summarise it in one pass (no allocation unless
 * `rec` asks for the waveforms). `tEnd` shortens the run when only the first 60 ns matter.
 */
export function discharge(vEsd: number, cl: Clamp, L: number, pin: IcPin, tEnd = 300e-9, rec?: Pulse): PulseSummary {
  const rb = pin.rs + pin.rint;
  const hasPin = pin.vint != null;
  const vint = pin.vint ?? Infinity;
  const sm: PulseSummary = { vicPeak: -Infinity, tPeak: 0, vic30: NaN, vic60: NaN, iicPeak: 0, iic30: NaN, vclampFirst: 0, icFirst: 0, vlineFirst: 0, energy: 0 };
  let icPrev = 0;
  let mode: 'all' | 'both' | 'pin' = 'all';
  let tP = 0;
  let vicP = 0;
  let iicP = 0;
  let pwP = 0;
  let iFirst = -1;
  const a = (cl.r + rb) / L;
  let hLast = -1;
  let e = 0;
  for (let k = 0; k < GRID.length && GRID[k] <= tEnd + 1e-15; k++) {
    const tk = GRID[k];
    const i = vEsd * IG1[k];
    const di = vEsd * SL1[k];
    let c: number;
    if (!hasPin) c = i;
    else if (L === 0) {
      // algebraic split: V₀ + R·i_c = V_int + R_b·(i − i_c), clipped to 0 ≤ i_c ≤ i
      c = Math.min(Math.max((vint - cl.v0 + rb * i) / (cl.r + rb), 0), i);
    } else if (k === 0) {
      c = 0;
      mode = vint < cl.v0 ? 'pin' : 'all';
    } else {
      const h = tk - tP;
      const i0 = vEsd * IG1[k - 1];
      c = icPrev;
      if (mode === 'all') {
        // the clamp carries everything; the pin joins once the line rises above its onset
        c = i;
        if (cl.v0 + cl.r * i + L * di > vint) mode = 'both';
      }
      if (mode === 'pin') {
        c = 0;
        if (vint + rb * i > cl.v0) mode = 'both';
      }
      if (mode === 'both') {
        const f0 = (vint - cl.v0 + rb * i0) / L;
        const f1 = (rb * (i - i0)) / (h * L);
        if (h !== hLast) (hLast = h), (e = -Math.expm1(-a * h)); // 1 − e^{−ah}, cached per step size
        c = icPrev * (1 - e) + (f0 * e) / a + f1 * (h / a - e / (a * a));
        if (c >= i) {
          c = i;
          mode = 'all';
        } else if (c <= 0) {
          c = 0;
          mode = 'pin';
        }
      }
    }
    const ip = Math.max(i - c, 0);
    // line node: the pin sets it while it conducts; otherwise the clamp branch with its stub
    const v = i <= 0 ? 0 : ip > 0 && hasPin ? vint + rb * ip : cl.v0 + cl.r * c + L * di;
    const vcl = c > 0 ? cl.v0 + cl.r * c : Math.min(v, cl.v0);
    const vic = ip > 0 ? vint + pin.rint * ip : v;
    if (rec) {
      rec.t.push(tk);
      rec.ig.push(i);
      rec.ic.push(c);
      rec.iic.push(ip);
      rec.vline.push(v);
      rec.vclamp.push(vcl);
      rec.vic.push(vic);
    }
    if (vic > sm.vicPeak) (sm.vicPeak = vic), (sm.tPeak = tk);
    if (ip > sm.iicPeak) sm.iicPeak = ip;
    if (tk < 5e-9 && i > iFirst) (iFirst = i), (sm.vclampFirst = vcl), (sm.icFirst = c), (sm.vlineFirst = v);
    const pw = vcl * c;
    if (k > 0) {
      sm.energy += 0.5 * (pw + pwP) * (tk - tP);
      if (tP < T30 && tk >= T30) {
        const f = (T30 - tP) / (tk - tP);
        sm.vic30 = vicP + f * (vic - vicP);
        sm.iic30 = iicP + f * (ip - iicP);
      } else if (tP < T60 && tk >= T60) sm.vic60 = vicP + ((T60 - tP) / (tk - tP)) * (vic - vicP);
    }
    tP = tk;
    vicP = vic;
    iicP = ip;
    pwP = pw;
    icPrev = c;
  }
  return sm;
}

/** The waveforms of a discharge (for plotting) with its summary. */
export function simulate(vEsd: number, cl: Clamp, L: number, pin: IcPin, tEnd = 300e-9): Pulse & { sm: PulseSummary } {
  const rec: Pulse = { t: [], ig: [], ic: [], iic: [], vline: [], vclamp: [], vic: [] };
  const sm = discharge(vEsd, cl, L, pin, tEnd, rec);
  return { ...rec, sm };
}

// ── 8/20 µs surge ───────────────────────────────────────────────────────────────────────────────────

export const TAU_820 = 3.911e-6;
const S820_PEAK = 27 * Math.exp(-3);

/** 8/20 µs current normalised to a 1 A peak. */
export const surgeShape = (t: number) => (t <= 0 ? 0 : ((t / TAU_820) ** 3 * Math.exp(-t / TAU_820)) / S820_PEAK);

/**
 * Energy (J) a clamp absorbs in an 8/20 µs pulse of peak `ip`, with its voltage rising linearly from vbr at
 * 0 A to vc at `ipRef` (the datasheet's clamp at I_PP = P_PP / I_PP).
 */
export function surgeEnergy(ip: number, vbr: number, vc: number, ipRef: number): number {
  const N = 4000;
  const tEnd = 30 * TAU_820;
  const h = tEnd / N;
  let e = 0;
  for (let k = 0; k <= N; k++) {
    const i = ip * surgeShape(k * h);
    const p = (vbr + ((vc - vbr) * i) / ipRef) * i;
    e += (k === 0 || k === N ? 1 : k % 2 ? 4 : 2) * p;
  }
  return (e * h) / 3;
}

// ── capacitance on the line ─────────────────────────────────────────────────────────────────────────

/** Insertion loss (dB) of a shunt capacitance C on a matched line Z₀ at frequency f. */
export const shuntLoss = (f: number, c: number, z0: number) => 10 * Math.log10(1 + (Math.PI * f * c * z0) ** 2);
/** −3 dB frequency (Hz); Infinity for C = 0. */
export const shuntF3db = (c: number, z0: number) => (c > 0 ? 1 / (Math.PI * z0 * c) : Infinity);
/** 10–90 % rise time (s) the capacitance alone adds on the line: 2.2 · (Z₀/2) · C. */
export const shuntRise = (c: number, z0: number) => 1.1 * z0 * c;
/** Largest C for a loss budget at f. */
export const cForLoss = (il: number, f: number, z0: number) => Math.sqrt(10 ** (il / 10) - 1) / (Math.PI * f * z0);
/** Largest C for a rise-time increase `frac` (0.1 = +10 %) on an edge tr (root-sum-square). */
export const cForRise = (tr: number, frac: number, z0: number) => (tr * Math.sqrt((1 + frac) ** 2 - 1)) / (1.1 * z0);

/** Indicative IC current guide from its HBM rating: V_HBM over the 1.5 kΩ of the JS-001 network. */
export const hbmCurrent = (vHbm: number) => vHbm / 1500;
