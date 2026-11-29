/**
 * Directional couplers — pure model (no DOM, SI in/out).
 *
 * Coupled-line (backward-wave) λ/4 coupler — D. M. Pozar, Microwave Engineering, 4th ed., Wiley 2012, §7.6:
 *   c = 10^(−C/20),   Z₀ₑ = Z₀·√((1 + c)/(1 − c)),   Z₀ₒ = Z₀·√((1 − c)/(1 + c)),
 * so Z₀ₑZ₀ₒ = Z₀² (matched) and (Z₀ₑ − Z₀ₒ)/(Z₀ₑ + Z₀ₒ) = c (coupling at f₀).
 * Response: even/odd-mode decomposition of the symmetric 4-port (Pozar §7.6). Each mode is a single line of
 * impedance Z_m and electrical length θ_m = β_m·ℓ between Z₀ terminations, with
 *   Δ_m = 2cos θ_m + j sin θ_m (Z_m/Z₀ + Z₀/Z_m),   Γ_m = j sin θ_m (Z_m/Z₀ − Z₀/Z_m)/Δ_m,   T_m = 2/Δ_m,
 * and S₁₁ = (Γₑ + Γₒ)/2, S₃₁ = (Γₑ − Γₒ)/2 (coupled), S₂₁ = (Tₑ + Tₒ)/2 (through), S₄₁ = (Tₑ − Tₒ)/2 (isolated).
 * This is exact for any symmetric pair in the quasi-TEM even/odd model, including microstrip, whose odd mode
 * travels faster than the even mode (εeff,o < εeff,e): then θₑ ≠ θₒ, the isolated port is no longer a null and
 * the directivity is finite. In stripline (homogeneous) θₑ = θₒ and the ideal coupler results.
 * The length is λ/4 at f₀ for the mean phase constant, ℓ = c₀/(2f₀(√εeff,e + √εeff,o)).
 * Coupled-line models (imported read-only): microstrip — Kirschning & Jansen 1984 with Jansen 1978 thickness
 * (differential-pair/model.ts); stripline — Cohn 1955 (stripline-diff/model.ts).
 *
 * Branch-line hybrid — Pozar §7.5: series arms Z₀/√2, shunt arms Z₀, all λ/4. For a general coupling c
 * (|S₃₁| = c, |S₂₁| = √(1 − c²)) the arms are Z_a = Z₀·√(1 − c²) and Z_b = Z_a/c, which satisfy the matching
 * condition (Z₀/Z_a)² − (Z₀/Z_b)² = 1. That general form is this builder's even/odd derivation (the method of
 * J. Reed, G. J. Wheeler, IRE Trans. MTT-4, Oct. 1956, as in Pozar §7.5); it reduces to Pozar's Z₀/√2, Z₀ at
 * 3 dB and is confirmed by the exact nodal solution of the four ideal lines (network.ts) that gives the response.
 */

import { invert } from '@/core/calc/solve';
import { coupledMicrostrip } from '../differential-pair/model';
import { coupledStripline } from '../stripline-diff/model';
import { type Cx, type Element, abs, add, cx, div, scale, sMatrix, sub } from '../wilkinson-power-divider/network';

export const C0 = 299_792_458;

export type Structure = 'ms' | 'sl';

export interface EvenOdd {
  ze: number;
  zo: number;
  /** effective permittivities of the even and odd modes */
  ee: number;
  eo: number;
}

/** Pozar 7.80: even/odd impedances for a voltage coupling c = 10^(−C/20). */
export function evenOddFor(z0: number, cDb: number): { c: number; ze: number; zo: number } {
  const c = 10 ** (-cDb / 20);
  return { c, ze: z0 * Math.sqrt((1 + c) / (1 - c)), zo: z0 * Math.sqrt((1 - c) / (1 + c)) };
}

/** Even/odd parameters of the physical pair. `h` is the substrate height (microstrip) or plane spacing b (stripline). */
export function pair(structure: Structure, w: number, s: number, h: number, t: number, er: number): EvenOdd {
  if (structure === 'ms') {
    const r = coupledMicrostrip(w, s, h, t, er);
    return { ze: r.ze, zo: r.zo, ee: r.ee, eo: r.eo };
  }
  const r = coupledStripline(w, s, h, t, er);
  return { ze: r.ze, zo: r.zo, ee: er, eo: er };
}

/** Coupled length: λ/4 at f₀ for the mean of the even and odd phase constants. */
export const coupledLength = (f0: number, ee: number, eo: number) => C0 / (2 * f0 * (Math.sqrt(ee) + Math.sqrt(eo)));

/** Γ and T of one mode line (Z, θ) between Z₀ terminations. */
function mode(z: number, z0: number, th: number): { g: Cx; t: Cx } {
  const sn = Math.sin(th);
  const d = cx(2 * Math.cos(th), sn * (z / z0 + z0 / z));
  return { g: div(cx(0, sn * (z / z0 - z0 / z)), d), t: div(cx(2), d) };
}

export interface FourPort {
  s11: Cx;
  /** through */
  s21: Cx;
  /** coupled */
  s31: Cx;
  /** isolated */
  s41: Cx;
}

/** Coupled-line coupler at frequency f: ports 1 in, 2 through (same line), 3 coupled (near end), 4 isolated. */
export function coupledResponse(eo: EvenOdd, z0: number, len: number, f: number): FourPort {
  const k = (2 * Math.PI * f * len) / C0;
  const e = mode(eo.ze, z0, k * Math.sqrt(eo.ee));
  const o = mode(eo.zo, z0, k * Math.sqrt(eo.eo));
  return { s11: scale(add(e.g, o.g), 0.5), s31: scale(sub(e.g, o.g), 0.5), s21: scale(add(e.t, o.t), 0.5), s41: scale(sub(e.t, o.t), 0.5) };
}

/** Branch-line arm impedances for coupling c (voltage). */
export function branchArms(z0: number, c: number): { za: number; zb: number } {
  const za = z0 * Math.sqrt(1 - c * c);
  return { za, zb: za / c };
}

/**
 * Branch-line hybrid at x = f/f₀ (all four arms λ/4 at f₀). Ports: 1 top-left (in), 2 top-right (through),
 * 3 bottom-right (coupled), 4 bottom-left (isolated); series arms 1–2 and 4–3, shunt arms 1–4 and 2–3.
 */
export function branchResponse(z0: number, za: number, zb: number, x: number): FourPort {
  const th = (Math.PI / 2) * x;
  const els: Element[] = [
    { kind: 'tl', a: 0, b: 1, z: za, theta: th },
    { kind: 'tl', a: 3, b: 2, z: za, theta: th },
    { kind: 'tl', a: 0, b: 3, z: zb, theta: th },
    { kind: 'tl', a: 1, b: 2, z: zb, theta: th },
  ];
  const S = sMatrix(4, els, [0, 1, 2, 3], [z0, z0, z0, z0]);
  return { s11: S[0][0], s21: S[1][0], s31: S[2][0], s41: S[3][0] };
}

export const phaseDeg = (a: Cx) => (Math.atan2(a.im, a.re) * 180) / Math.PI;
export { abs };

/** Search ranges of W and S as multiples of h (microstrip: KJ fit 0.1–10, accepted ×2 beyond; stripline: of b). */
export const RANGE: Record<Structure, { u: [number, number]; g: [number, number] }> = {
  ms: { u: [0.05, 20], g: [0.05, 20] },
  sl: { u: [0.01, 20], g: [0.005, 20] },
};
/** Absolute limits of the W and S input fields */
export const ABS = { lo: 1e-6, hi: 0.1 };

export type Synth = { ok: true; w: number; s: number; /** the coupling reached when the target falls in a model step (else null) */ stepC: number | null } | { ok: false; why: 'tight' | 'loose' | 'z'; sLo: number; sHi: number; cAtLo: number; cAtHi: number };

/**
 * W and S for target Z₀ₑ, Z₀ₒ: nested root finding on the forward model. Inner: W such that √(Z₀ₑZ₀ₒ) = Z₀
 * at a given S (falls with W). Outer: S such that (Z₀ₑ − Z₀ₒ)/(Z₀ₑ + Z₀ₒ) = c (falls with S).
 */
export function synthesize(structure: Structure, z0: number, c: number, h: number, t: number, er: number): Synth {
  const r = RANGE[structure];
  const wLo = Math.max(ABS.lo, r.u[0] * h);
  const wHi = Math.min(ABS.hi, r.u[1] * h);
  const sLo = Math.max(ABS.lo, r.g[0] * h);
  const sHi = Math.min(ABS.hi, r.g[1] * h);
  const zm = (w: number, s: number) => {
    const p = pair(structure, w, s, h, t, er);
    return Math.sqrt(p.ze * p.zo);
  };
  const wFor = (s: number) => {
    const q = invert((w) => zm(w, s), z0, { lo: wLo, hi: wHi, log: true, samples: 24, rtol: 1e-13 });
    return q.ok ? q.roots[0] : NaN;
  };
  const kb = (s: number) => {
    const w = wFor(s);
    if (!Number.isFinite(w)) return NaN;
    const p = pair(structure, w, s, h, t, er);
    return (p.ze - p.zo) / (p.ze + p.zo);
  };
  const q = invert(kb, c, { lo: sLo, hi: sHi, log: true, samples: 30, rtol: 1e-12 });
  if (q.ok) {
    // Prefer a genuine root. Cohn's stripline thickness correction switches formula at S = 5T, so the coupling
    // can step there and Brent then converges onto the step instead of a root: report the coupling reached.
    const good = q.roots.filter((x) => Math.abs(kb(x) / c - 1) < 1e-7);
    const s = good.length ? good[good.length - 1] : q.roots[q.roots.length - 1];
    return { ok: true, w: wFor(s), s, stepC: good.length ? null : kb(s) };
  }
  const cAtLo = kb(sLo);
  const cAtHi = kb(sHi);
  const why = !Number.isFinite(cAtLo) && !Number.isFinite(cAtHi) ? 'z' : Number.isFinite(cAtLo) && cAtLo < c ? 'tight' : Number.isFinite(cAtHi) && cAtHi > c ? 'loose' : 'z';
  return { ok: false, why, sLo, sHi, cAtLo, cAtHi };
}
