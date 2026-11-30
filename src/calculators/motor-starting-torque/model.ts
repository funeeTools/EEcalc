/**
 * Induction-motor starting — pure functions, SI.
 *
 * Locked-rotor code letters (kVA per hp at locked rotor, NEMA MG 1 §10.37 / NEC Table 430.7(B)): A–H verified from the
 * US DOE Motor Systems Tip Sheet #6 (2012) and EEPower (citing NEC Table 430.7(B)); J–U from memory, consistent with the
 * verified ends (D 4.0–4.5, V ≥ 22.4) and DOE's “about 12 % per letter” (the R20 preferred-number series). See NOTES.md.
 *   I_LR = (kVA/hp)·hp·1000/(√3·V_L)  (three-phase).
 *
 * Torque–speed curve:
 *  - equivalent circuit: the shared Thevenin model of `induction-motor-slip` (Chapman §7-5);
 *  - nameplate: stable branch (s ≤ s_k) by the Kloss formula T = 2T_b/(s/s_k + s_k/s) fitted through the rated point and
 *    the breakdown torque, s_k = s_N(m + √(m² − 1)), m = T_b/T_N (Kloss; e.g. Boldea & Nasar, The Induction Machine
 *    Handbook, ch. 11); between breakdown and standstill a straight line in speed to the catalogue T_LR (an explicit
 *    approximation: real curves have a pull-up dip).
 * Reduced-voltage starting: torque ∝ V² at every slip (Chapman §7-9; Hughes & Drury §6.2). Line current at standstill:
 *   DOL 1 · I_LR; star–delta 1/3 (winding voltage 1/√3, line current of a star instead of a delta);
 *   autotransformer tap k: motor current k·I_LR, line current k²·I_LR; soft starter (voltage ratio u): u·I_LR.
 * Acceleration: J·dω/dt = T_m(ω) − T_L(ω) ⇒ t = ∫ J dω / (T_m − T_L) (Hughes & Drury §1.7; Chapman §7-9).
 */

export const RPM = (2 * Math.PI) / 60;
export const SQ3 = Math.sqrt(3);

/** NEMA code letters and the lower bound of their kVA/hp range; a letter spans up to the next letter's bound. */
export const CODE_LETTERS: [string, number][] = [
  ['A', 0], ['B', 3.15], ['C', 3.55], ['D', 4.0], ['E', 4.5], ['F', 5.0], ['G', 5.6], ['H', 6.3], ['J', 7.1], ['K', 8.0],
  ['L', 9.0], ['M', 10.0], ['N', 11.2], ['P', 12.5], ['R', 14.0], ['S', 16.0], ['T', 18.0], ['U', 20.0], ['V', 22.4],
];
/** kVA/hp range of a letter: [low, high) (high = null for V, "22.4 and up"). */
export function letterRange(letter: string): [number, number | null] {
  const i = CODE_LETTERS.findIndex(([l]) => l === letter);
  if (i < 0) return [NaN, NaN];
  return [CODE_LETTERS[i][1], i + 1 < CODE_LETTERS.length ? CODE_LETTERS[i + 1][1] : null];
}
/** kVA/hp used for a letter: the top of its band as NEC Table 430.7(B) lists it (next bound − 0.01), or 22.4 for the open V band. */
export function letterKva(letter: string): number {
  const [lo, hi] = letterRange(letter);
  return hi != null ? Math.round((hi - 0.01) * 100) / 100 : lo;
}
export const letterNote = (l: string) =>
  l === 'V' ? 'Code letter V: 22.4 kVA/hp is used, the bottom of its open-ended band, so the real current may be higher.' : `Code letter ${l}: the top of its band (${letterKva(l)} kVA/hp) is used, the worst case for the supply.`;
/** The letter whose range holds a kVA/hp value. */
export const letterOf = (kvaHp: number) => CODE_LETTERS.reduce((a, [l, lo]) => (kvaHp >= lo - 1e-12 ? l : a), 'A');
export const HP = 745.69987158227022;
/** Locked-rotor line current of a three-phase motor from kVA/hp. */
export const iLrFromKva = (kvaHp: number, pW: number, vl: number) => (kvaHp * (pW / HP) * 1000) / (SQ3 * vl);

export type Method = 'dol' | 'yd' | 'auto' | 'soft';
/** Voltage ratio at the motor winding (torque scales with its square) and line-current ratio at standstill. */
export function methodRatios(m: Method, k: number, u: number): { v: number; iLine: number } {
  if (m === 'yd') return { v: 1 / SQ3, iLine: 1 / 3 };
  if (m === 'auto') return { v: k, iLine: k * k };
  if (m === 'soft') return { v: u, iLine: u };
  return { v: 1, iLine: 1 };
}

/** Nameplate torque curve (per-unit of T_N) vs slip; s_N rated slip, m = T_b/T_N, lr = T_LR/T_N. */
export function plateCurve(sN: number, m: number, lr: number) {
  const sk = Math.min(1, sN * (m + Math.sqrt(Math.max(0, m * m - 1))));
  const kloss = (s: number) => (s <= 0 ? 0 : (2 * m) / (s / sk + sk / s));
  return { sk, t: (s: number) => (s <= sk ? kloss(s) : m + ((lr - m) * (s - sk)) / (1 - sk || 1)) };
}

export type LoadKind = 'const' | 'lin' | 'quad';
/** Load torque at speed n (rad/s): breakaway T_L0 at standstill, T_LN at rated speed, shape by kind. */
export const loadTorque = (kind: LoadKind, tl0: number, tlN: number, n: number, nN: number) =>
  n <= 0 ? tl0 : kind === 'const' ? tlN : tl0 + (tlN - tl0) * (n / nN) ** (kind === 'lin' ? 1 : 2);

/** First speed from standstill where the motor torque no longer exceeds the load (ns if it never does); starts = T_m(0) > T_L(0). */
export function scan(tm: (n: number) => number, tl: (n: number) => number, ns: number) {
  if (!(tm(0) > tl(0))) return { starts: false, nx: 0 };
  const N = 4000;
  let prev = 0;
  for (let k = 1; k <= N; k++) {
    const n = (ns * k) / N;
    if (!(tm(n) - tl(n) > 0)) {
      let a = prev, b = n;
      for (let i = 0; i < 60; i++) { const c = (a + b) / 2; if (tm(c) - tl(c) > 0) a = c; else b = c; }
      return { starts: true, nx: a };
    }
    prev = n;
  }
  return { starts: true, nx: ns };
}

/** ∫ dω/(T_m − T_L) from a to b (s per kg·m² of inertia), Simpson's rule; the integrand is bounded on [a, b] below the crossing. */
export function integ(tm: (n: number) => number, tl: (n: number) => number, a: number, b: number) {
  if (!(b > a)) return 0;
  const M = 2000;
  const h = (b - a) / M;
  let sum = 0;
  for (let k = 0; k <= M; k++) {
    const n = a + k * h;
    sum += (k === 0 || k === M ? 1 : k % 2 ? 4 : 2) / (tm(n) - tl(n === 0 ? 1e-12 : n));
  }
  return (h / 3) * sum;
}
