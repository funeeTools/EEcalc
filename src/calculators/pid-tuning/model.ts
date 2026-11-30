/**
 * PID tuning for a first-order-plus-dead-time (FOPDT) process G(s) = K·e^(−θs)/(τs + 1) — pure functions, SI (s).
 *
 * Rules (all returned in the ideal/standard form u = Kp·(e + 1/Ti·∫e dt + Td·de/dt)):
 *  - Ziegler–Nichols step response (reaction curve), a = Kθ/τ: P 1/a; PI 0.9/a, θ/0.3 = 3.33θ; PID 1.2/a, 2θ, θ/2
 *    (PI integral time as in the 1942 paper; Åström–Hägglund's later tables round it to 3θ)
 *    (Ziegler & Nichols 1942; the PID values as quoted in Åström & Hägglund, Advanced PID Control, 2006, ch. 7).
 *  - Ziegler–Nichols ultimate gain: P 0.5Ku; PI 0.45Ku, Pu/1.2; PID (ideal form) 0.6Ku, Pu/2, Pu/8
 *    (as quoted in Skogestad 2003, §5); Ku and Pu of the FOPDT model computed exactly from its phase crossover.
 *  - Cohen–Coon (1953), r = θ/τ (from the textbook tables, e.g. Seborg et al., Process Dynamics and Control).
 *  - SIMC (Skogestad 2003, eqs. 23–24, 28): Kc = τ/(K(τc + θ)), τI = min(τ, 4(τc + θ)), τc = θ recommended.
 *    For a first-order model SIMC gives a PI controller (derivative action only for a second-order model).
 *  - AMIGO (Åström & Hägglund 2006, eqs. 7.5 PI and 7.7 PID).
 * Smith's two-point step-test fit: y(θ + τ/3) = 1 − e^(−1/3) = 28.3 %, y(θ + τ) = 63.2 % ⇒ τ = 1.5(t₆₃ − t₂₈), θ = t₆₃ − τ.
 */

import { brent } from '@/core/calc/solve';

export type Ctrl = 'P' | 'PI' | 'PID';
export type RuleKey = 'zn-step' | 'zn-ult' | 'cc' | 'simc' | 'amigo';

export interface Fopdt {
  k: number;
  tau: number;
  theta: number;
}

/** Ideal-form gains; Ti = Infinity means no integral action, Td = 0 no derivative. null: the rule has no such controller. */
export interface Gains {
  kp: number;
  ti: number;
  td: number;
}

export const RULES: { key: RuleKey; name: string; short: string }[] = [
  { key: 'zn-step', name: 'Ziegler–Nichols step response', short: 'ZN step' },
  { key: 'zn-ult', name: 'Ziegler–Nichols ultimate gain', short: 'ZN ultimate' },
  { key: 'cc', name: 'Cohen–Coon', short: 'Cohen–Coon' },
  { key: 'simc', name: 'SIMC (Skogestad)', short: 'SIMC' },
  { key: 'amigo', name: 'AMIGO (Åström–Hägglund)', short: 'AMIGO' },
];

/** Ultimate (critical) gain and period of the FOPDT model: the phase −180° at ω_u, Ku = 1/|G(jω_u)|. */
export function ultimate(p: Fopdt): { ku: number; pu: number; wu: number } {
  const f = (w: number) => Math.atan(w * p.tau) + w * p.theta - Math.PI;
  const wu = brent(f, 1e-12 / p.theta, Math.PI / p.theta);
  return { ku: Math.sqrt(1 + (wu * p.tau) ** 2) / p.k, pu: (2 * Math.PI) / wu, wu };
}

export function tune(rule: RuleKey, ctrl: Ctrl, p: Fopdt, tauC: number): Gains | null {
  const { k, tau: T, theta: L } = p;
  const a = (k * L) / T;
  switch (rule) {
    case 'zn-step':
      if (ctrl === 'P') return { kp: 1 / a, ti: Infinity, td: 0 };
      if (ctrl === 'PI') return { kp: 0.9 / a, ti: L / 0.3, td: 0 };
      return { kp: 1.2 / a, ti: 2 * L, td: 0.5 * L };
    case 'zn-ult': {
      const { ku, pu } = ultimate(p);
      if (ctrl === 'P') return { kp: 0.5 * ku, ti: Infinity, td: 0 };
      if (ctrl === 'PI') return { kp: 0.45 * ku, ti: pu / 1.2, td: 0 };
      return { kp: 0.6 * ku, ti: pu / 2, td: pu / 8 };
    }
    case 'cc': {
      const r = L / T;
      const g = T / (k * L);
      if (ctrl === 'P') return { kp: g * (1 + r / 3), ti: Infinity, td: 0 };
      if (ctrl === 'PI') return { kp: g * (0.9 + r / 12), ti: (L * (30 + 3 * r)) / (9 + 20 * r), td: 0 };
      return { kp: g * (4 / 3 + r / 4), ti: (L * (32 + 6 * r)) / (13 + 8 * r), td: (4 * L) / (11 + 2 * r) };
    }
    case 'simc': {
      const kc = T / (k * (tauC + L));
      if (ctrl === 'P') return { kp: kc, ti: Infinity, td: 0 };
      return { kp: kc, ti: Math.min(T, 4 * (tauC + L)), td: 0 };
    }
    case 'amigo':
      if (ctrl === 'P') return null;
      if (ctrl === 'PI') return { kp: 0.15 / k + (0.35 - (L * T) / (L + T) ** 2) * (T / (k * L)), ti: 0.35 * L + (13 * L * T * T) / (T * T + 12 * L * T + 7 * L * L), td: 0 };
      return { kp: (0.2 + (0.45 * T) / L) / k, ti: (L * (0.4 * L + 0.8 * T)) / (L + 0.1 * T), td: (0.5 * L * T) / (0.3 * L + T) };
  }
}

/** Ideal → series (interacting) form: exists only when Ti ≥ 4·Td (Skogestad 2003, eq. 36 inverted). */
export function toSeries(g: Gains): Gains | null {
  if (g.td === 0) return { ...g };
  if (!Number.isFinite(g.ti)) return null;
  const disc = 1 - (4 * g.td) / g.ti;
  if (disc < 0) return null;
  const s = Math.sqrt(disc);
  const ti = (g.ti / 2) * (1 + s);
  const td = (g.ti / 2) * (1 - s);
  return { kp: (g.kp * ti) / g.ti, ti, td };
}

export interface SimResult {
  t: number[];
  y: number[];
  u: number[];
  overshoot: number; // setpoint: (peak − final)/final; load: peak |y| / K
  /** final value: the setpoint (0 after a load step) with integral action, the offset value for P-only */
  final: number;
  settling: number | null; // s, null = not settled within the horizon
  /** ∫|y∞ − y| dt: about the final value, so a P-only offset does not grow it with the horizon */
  iae: number;
  stable: boolean;
  uPeak: number;
}

export const DERIV_N = 10;

/**
 * Closed-loop unit-step response of the FOPDT plant under the ideal-form PID: proportional and integral on the
 * error, derivative on the measurement only (no derivative kick) with a first-order filter Td/N (N = 10).
 * The plant is integrated exactly over each step for a held input (y ← a·y + K(1 − a)·u, a = e^(−h/τ), 1 − a by
 * expm1 so it does not round to 0 when h ≪ τ); the load step enters at the process input, ahead of the dead time; the
 * dead time is a buffer of past inputs with linear interpolation for a fraction of a step.
 * Overshoot and the 2 % settling band are taken about the final value (below the setpoint for a P-only loop).
 * test 'setpoint': r steps 0 → 1 at t = 0. 'load': a unit step adds to the plant input at t = 0 with r = 0.
 */
export function simulate(p: Fopdt, g: Gains, test: 'setpoint' | 'load', horizon: number, steps = 20000, keep = 600): SimResult {
  const h = horizon / steps;
  const b = -Math.expm1(-h / p.tau); // 1 − a
  const a = 1 - b;
  const D = p.theta / h;
  const d0 = Math.floor(D);
  const fr = D - d0;
  const buf = new Float64Array(steps + 2);
  const r = test === 'setpoint' ? 1 : 0;
  const dist = test === 'load' ? 1 : 0;
  const tf = g.td / DERIV_N;
  let y = 0;
  let yPrev = 0;
  let I = 0;
  let Dterm = 0;
  let iae = 0;
  let peak = 0;
  let uPeak = 0;
  let stable = true;
  const ref = test === 'setpoint' ? 1 : p.k;
  // final value: the setpoint (or 0 after a load step) with integral action; a P-only loop keeps an offset
  const kl = p.k * g.kp;
  const yf = Number.isFinite(g.ti) ? r : test === 'setpoint' ? kl / (1 + kl) : p.k / (1 + kl);
  let lastOut = 0;
  const every = Math.max(1, Math.round(steps / keep));
  const T: number[] = [];
  const Y: number[] = [];
  const U: number[] = [];
  for (let k = 0; k <= steps; k++) {
    const e = r - y;
    if (g.td > 0) Dterm = (tf / (tf + h)) * Dterm - ((g.kp * g.td) / (tf + h)) * (y - yPrev);
    const u = g.kp * e + I + Dterm;
    if (Number.isFinite(g.ti)) I += ((g.kp * h) / g.ti) * e;
    buf[k] = u + dist; // process input: controller output plus the load step, both delayed by θ
    if (k % every === 0) {
      T.push(k * h);
      Y.push(y);
      U.push(u);
    }
    iae += Math.abs(yf - y) * h;
    const dev = test === 'setpoint' ? y - yf : Math.abs(y);
    if (dev > peak) peak = dev;
    if (Math.abs(u) > uPeak) uPeak = Math.abs(u);
    if (Math.abs(yf - y) > 0.02 * ref) lastOut = (k + 1) * h;
    if (!Number.isFinite(y) || Math.abs(y) > 1e3 * ref) {
      stable = false;
      break;
    }
    // input that reaches the plant now: u(t − θ), zero before t = 0
    const i1 = k - d0;
    const i2 = i1 - 1;
    const u1 = i1 >= 0 ? buf[i1] : 0;
    const u2 = i2 >= 0 ? buf[i2] : 0;
    const ud = (1 - fr) * u1 + fr * u2;
    yPrev = y;
    y = a * y + p.k * b * ud;
  }
  // still moving at the end (growing oscillation that has not hit the bound yet): call it unstable
  const settled = stable && lastOut < horizon * 0.98;
  return { t: T, y: Y, u: U, final: yf, overshoot: test === 'setpoint' ? Math.max(0, peak) / yf : peak / p.k, settling: settled ? lastOut : null, iae, stable, uPeak };
}

/** Simulation horizon: long enough for the slowest rule (scaled to the dead time for lag-dominant plants). */
export function horizonFor(p: Fopdt, tauC = p.theta, gains: (Gains | null)[] = []): number {
  // long enough for the slowest loop: the base scale, a deliberately slow SIMC (τ_c), and long integral times
  const ti = Math.max(0, ...gains.map((g) => (g && Number.isFinite(g.ti) ? g.ti : 0)));
  return Math.max(12 * p.theta + 4 * Math.min(p.tau, 10 * p.theta), 10 * (tauC + p.theta), 5 * ti);
}

/** Smith two-point fit from the times to 28.3 % and 63.2 % of the final step change. */
export const fromStepTest = (t28: number, t63: number): { tau: number; theta: number } => {
  const tau = 1.5 * (t63 - t28);
  return { tau, theta: t63 - tau };
};
export const stepTimes = (tau: number, theta: number): { t28: number; t63: number } => ({ t28: theta + tau / 3, t63: theta + tau });
