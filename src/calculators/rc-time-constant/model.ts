/**
 * RC time constant — pure model (no DOM), SI in/out.
 *
 * First-order step response of a series RC driven by an ideal step from V₀ to V∞ (Alexander & Sadiku,
 * Fundamentals of Electric Circuits, ch. 7; Horowitz & Hill, The Art of Electronics 3e, §1.4.2):
 *   v(t) = V∞ + (V₀ − V∞)·e^(−t/τ),  τ = R·C
 *   t(v) = τ·ln[(V₀ − V∞)/(v − V∞)]
 * Single-pole RC filter (AoE §1.7): f_c = 1/(2πRC); low-pass H = 1/(1 + jf/f_c), high-pass H = (jf/f_c)/(1 + jf/f_c).
 *
 * Extra resistors at the capacitor node (pull-up to V_pu, pull-down to ground) keep the circuit first
 * order: by Thévenin's theorem the node sees one source V_T = Σ(V·G)/ΣG through R_T = 1/ΣG, so the same
 * exponential applies with τ = R_T·C and the capacitor settling to V_T instead of the source voltage.
 */

/** Capacitor voltage at time t ≥ 0. */
export function vAt(t: number, tau: number, v0: number, vInf: number): number {
  return vInf + (v0 - vInf) * Math.exp(-t / tau);
}

/** Series current (positive in the charging direction from the source into the capacitor). */
export function iAt(t: number, tau: number, r: number, v0: number, vInf: number): number {
  return ((vInf - v0) / r) * Math.exp(-t / tau);
}

/** ln[(V₀ − V∞)/(V_th − V∞)]: the threshold time in units of τ. NaN when V_th is never reached. */
export function tauMultiple(v0: number, vInf: number, vth: number): number {
  const a = v0 - vInf;
  const b = vth - vInf;
  if (a === 0 || b === 0 || a / b < 1) return NaN; // past the asymptote, on the wrong side, or before the start
  return Math.log(a / b);
}

/** Corner frequency of the single-pole RC filter. */
export const cornerHz = (tau: number) => 1 / (2 * Math.PI * tau);

/**
 * Low-pass (output across C) magnitude in dB and phase in degrees. `k` is the DC gain from the source to
 * the capacitor (R_T/R with extra resistors, 1 without): H = k/(1 + jf/f_c).
 */
export function lowPass(f: number, fc: number, k = 1): { db: number; deg: number } {
  const u = f / fc;
  return { db: 20 * Math.log10(k) - 10 * Math.log10(1 + u * u), deg: (-Math.atan(u) * 180) / Math.PI };
}

/** High-pass (output across R, source minus capacitor) magnitude in dB and phase in degrees: H = 1 − k/(1 + jf/f_c). */
export function highPass(f: number, fc: number, k = 1): { db: number; deg: number } {
  const u = f / fc;
  const deg = ((Math.atan2(u, 1 - k) - Math.atan(u)) * 180) / Math.PI;
  if (k === 1) return { db: 20 * Math.log10(u) - 10 * Math.log10(1 + u * u), deg };
  return { db: 10 * Math.log10((1 - k) ** 2 + u * u) - 10 * Math.log10(1 + u * u), deg };
}

/** Extra resistors at the capacitor node, as conductances (0 when not fitted). */
export interface Pulls {
  /** 1/R_pu */
  gpu: number;
  /** Pull-up supply voltage */
  vpu: number;
  /** 1/R_pd */
  gpd: number;
}

/**
 * Thévenin view of the capacitor node: the source through R (left out when the source is open,
 * `vs = null`), a pull-up to V_pu and a pull-down to ground. Returns the voltage the node settles to and
 * the total conductance g (τ = C/g). With nothing connected g = 0 and v is NaN: the capacitor holds.
 */
export function nodeThevenin(vs: number | null, r: number, p: Pulls): { v: number; g: number } {
  const gr = vs == null ? 0 : 1 / r;
  const g = gr + p.gpu + p.gpd;
  return { v: ((vs ?? 0) * gr + p.vpu * p.gpu) / g, g };
}

/** One part of a switched waveform: the node relaxes towards `v` with time constant `tau` (Infinity: it holds). */
export interface Phase {
  dur: number;
  v: number;
  tau: number;
}

/** Voltage after `t` in a phase that started at `v0`. */
export function phaseAt(p: Phase, v0: number, t: number): number {
  return Number.isFinite(p.tau) ? p.v + (v0 - p.v) * Math.exp(-t / p.tau) : v0;
}

/** Mean voltage over a whole phase that started at `v0` (the exponential integrated exactly). */
export function phaseMean(p: Phase, v0: number): number {
  if (!Number.isFinite(p.tau)) return v0;
  const x = p.dur / p.tau;
  return p.v + ((v0 - p.v) * -Math.expm1(-x)) / x;
}

/**
 * Periodic steady state of a node switched through `phases` (one period): the voltage at the start of
 * each phase. Each phase is the affine map v → v·e + V(1 − e), e = exp(−dur/τ); composing them around
 * the period and taking the fixed point gives the start voltage (expm1 keeps τ ≫ period accurate).
 * NaN when no phase drives the node.
 */
export function periodicStarts(phases: Phase[]): number[] {
  let m = 1; // v_end = m·v_start + c
  let c = 0;
  let x = 0;
  for (const p of phases) {
    if (!Number.isFinite(p.tau)) continue;
    const e = Math.exp(-p.dur / p.tau);
    m *= e;
    c = c * e + p.v * -Math.expm1(-p.dur / p.tau);
    x += p.dur / p.tau;
  }
  const starts = [c / -Math.expm1(-x)];
  for (let i = 0; i < phases.length - 1; i++) starts.push(phaseAt(phases[i], starts[i], phases[i].dur));
  return starts;
}

/** Steady-state statistics of the node over one period. */
export interface WaveStats {
  min: number;
  max: number;
  mean: number;
}

/** Square wave: high for `duty`·T, then low. Each phase is monotonic, so the extremes sit at the phase starts. */
export function squareStats(phases: Phase[]): WaveStats & { starts: number[] } {
  const starts = periodicStarts(phases);
  const T = phases.reduce((a, p) => a + p.dur, 0);
  const mean = phases.reduce((a, p, i) => a + p.dur * phaseMean(p, starts[i]), 0) / T;
  return { min: Math.min(...starts), max: Math.max(...starts), mean, starts };
}

/**
 * Sine drive v_S = M − A·cos ωt (it starts at its low level) into the node, whose Thévenin target is
 * k·v_S + b with time constant τ. Steady state: k·M + b − k·A/√(1 + (ωτ)²)·cos(ωt − φ), φ = atan(ωτ).
 */
export function sineSteady(t: number, w: number, tau: number, k: number, b: number, mid: number, amp: number): number {
  const wt = w * tau;
  return k * mid + b - ((k * amp) / Math.sqrt(1 + wt * wt)) * Math.cos(w * t - Math.atan(wt));
}

export function logspace(a: number, b: number, n: number): number[] {
  return Array.from({ length: n }, (_, i) => a * (b / a) ** (i / (n - 1)));
}
