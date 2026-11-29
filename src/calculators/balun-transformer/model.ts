/**
 * Impedance transformers and baluns — pure model (no DOM, SI in/out). All responses are exact solutions of
 * the ideal (lossless) equivalent circuit named for each type; what each circuit leaves out is listed in
 * the page notes.
 *
 * Quarter-wave and multi-section transformers — D. M. Pozar, Microwave Engineering, 4th ed., Wiley 2012:
 *  • single section Z₁ = √(Z₀Z_L), fractional bandwidth for a maximum reflection Γm (TEM lines):
 *      Δf/f₀ = 2 − (4/π)·acos[ Γm/√(1 − Γm²) · 2√(Z₀Z_L)/|Z_L − Z₀| ];
 *  • binomial (§5.6): ln(Z_{n+1}/Z_n) ≈ 2^{−N}·C(N,n)·ln(Z_L/Z₀) (with the ln approximation),
 *      Δf/f₀ = 2 − (4/π)·acos[ ½ (Γm/|A|)^{1/N} ],  A = 2^{−N}(Z_L − Z₀)/(Z_L + Z₀);
 *  • Chebyshev (§5.7): sec θm = cosh[(1/N)·acosh(|ln(Z_L/Z₀)/(2Γm)|)], the section reflections Γ_n
 *    from matching 2e^{−jNθ}Σ Γ_n cos((N − 2n)θ) to Γm e^{−jNθ}T_N(sec θm cos θ), and ln Z_{n+1} = ln Z_n + 2Γ_n;
 *    Δf/f₀ = 2 − 4θm/π.
 *  The designs are the small-reflection approximations Pozar uses; the response shown is the exact cascade of
 *  the resulting lines, so the band edges reported are exact for those impedances.
 *
 * Transmission-line transformers (ideal chokes: no common-mode current), lines of impedance Z_c, length ℓ:
 *  • Guanella 1:1 balun — the line simply carries the load: Z_in = Z_line(ℓ; Z_L). Optimum Z_c = √(Z_S Z_L).
 *  • Guanella 1:4 — two lines, inputs in parallel and outputs in series, each loaded by Z_L/2:
 *      Z_in = ½·Z_line(ℓ; Z_L/2), optimum Z_c = √(Z_S Z_L) (G. Guanella, Brown Boveri Review 31, 1944).
 *  • Ruthroff 1:4 (bootstrap unun) — the line’s input voltage is added to its delayed output. Solving the line
 *    equations V₁ = V₂cos βℓ + jZ_c I₂ sin βℓ, I₁ = I₂cos βℓ + j(V₂/Z_c) sin βℓ with V₁ = V_in, the load
 *    across V_in + V₂ and I_in = I₁ + I₂ gives the input impedance; optimum Z_c = Z_L/2 (C. L. Ruthroff,
 *    "Some Broad-Band Transformers", Proc. IRE 47(8), Aug. 1959, pp. 1337–1342). At low frequency the bottom
 *    winding sits directly across the input, so its inductance L shunts the source: the response includes it.
 *  For a flux-coupled (wound) transformer the magnetising inductance shunts the source the same way.
 *
 * Coaxial baluns (W. L. Stutzman, G. A. Thiele, Antenna Theory and Design, 3rd ed., Wiley 2013;
 * C. A. Balanis, Antenna Theory, 4th ed., Wiley 2016, §9.7):
 *  • λ/2 coax 4:1 balun — a half-wave loop of coax from one balanced terminal to the other inverts the voltage, so
 *    the balanced load sees ±V and Z_in = Z_L/4. Exact nodal solution of the loop line and the load.
 *  • λ/4 sleeve (bazooka) — a sleeve shorted to the coax shield a quarter wave back forms a shorted coaxial stub
 *    between the shield’s outer surface and the sleeve: Z_cm = j Z_s tan(βℓ), Z_s = (η₀/2π√εr)·ln(D/d).
 */

import { type Cx, type Element, abs, add, cx, div, inputImpedance, mul, sub } from '../wilkinson-power-divider/network';

export const C0 = 299_792_458;
export const ETA0 = 376.730313668;

/** Input impedance of a lossless line Z, θ terminated in zl. */
export function zLine(z: number, th: number, zl: Cx): Cx {
  const t = Math.tan(th);
  if (!Number.isFinite(t) || Math.abs(t) > 1e15) return div(cx(z * z), zl); // θ = π/2: Z²/Z_L
  return mul(cx(z), div(add(zl, cx(0, z * t)), add(cx(z), mul(zl, cx(0, t)))));
}

export const gammaOf = (zin: Cx, z0: number): Cx => div(sub(zin, cx(z0)), add(zin, cx(z0)));

// ── multi-section quarter-wave transformers ─────────────────────────────────────────────────────────

export type Profile = 'binomial' | 'cheb';

const binom = (n: number, k: number) => {
  let r = 1;
  for (let i = 1; i <= k; i++) r = (r * (n - k + i)) / i;
  return r;
};

/** Section impedances, from the source (Z₀) side to the load side. */
export function sections(z0: number, zl: number, n: number, profile: Profile, gm: number): { z: number[]; secM?: number } {
  if (n === 1) return { z: [Math.sqrt(z0 * zl)] };
  const lnr = Math.log(zl / z0);
  if (profile === 'binomial') {
    const z: number[] = [];
    let lz = Math.log(z0);
    for (let k = 0; k < n; k++) {
      lz += 2 ** -n * binom(n, k) * lnr;
      z.push(Math.exp(lz));
    }
    return { z };
  }
  const secM = chebSec(z0, zl, n, gm);
  // Γm covers the whole step: no Chebyshev band edge exists (sec θm ≤ 1); use the binomial design instead
  if (secM <= 1) return sections(z0, zl, n, 'binomial', gm);
  const g = chebGammas(n, secM, gm);
  const z: number[] = [];
  let lz = Math.log(z0);
  for (let k = 0; k < n; k++) {
    lz += 2 * g[k] * Math.sign(lnr);
    z.push(Math.exp(lz));
  }
  return { z, secM };
}

/** Pozar §5.7 (≥ 1; 1 when Γm already covers the whole step, i.e. no band limit). */
export function chebSec(z0: number, zl: number, n: number, gm: number): number {
  const a = Math.abs(Math.log(zl / z0) / (2 * gm));
  return a <= 1 ? 1 : Math.cosh(Math.acosh(a) / n);
}

/** Chebyshev T_N(x) coefficients in powers of x (index = power). */
function chebPoly(n: number): number[] {
  let a = [1];
  let b = [0, 1];
  if (n === 0) return a;
  for (let k = 1; k < n; k++) {
    const c = new Array(k + 2).fill(0);
    b.forEach((v, i) => (c[i + 1] += 2 * v));
    a.forEach((v, i) => (c[i] -= v));
    a = b;
    b = c;
  }
  return b;
}

/**
 * Section reflections Γ₀…Γ_N (magnitudes, symmetric) of the Chebyshev design: expand T_N(sec θm cos θ) in
 * cos(kθ) using cosᵖθ = 2^{1−p} Σ_j C(p, j) cos((p − 2j)θ) (half the middle term for even p), then
 * 2Γ_n = Γm·a_{N−2n} (Γ_{N/2} = Γm·a₀ for the middle term of even N).
 */
export function chebGammas(n: number, secM: number, gm: number): number[] {
  const t = chebPoly(n);
  const coef = new Array(n + 1).fill(0); // coefficient of cos(kθ)
  t.forEach((tp, p) => {
    if (!tp) return;
    const s = tp * secM ** p;
    for (let j = 0; j <= p; j++) {
      const k = Math.abs(p - 2 * j);
      coef[k] += (s * binom(p, j)) / 2 ** p;
    }
  });
  const g = new Array(n + 1).fill(0);
  // Pozar §5.7: 2Γ_i multiplies cos((N − 2i)θ); for even N the middle term is ½Γ_{N/2}, so Γ_{N/2} = Γm·a₀
  for (let i = 0; 2 * i < n; i++) g[i] = g[n - i] = (gm * coef[n - 2 * i]) / 2;
  if (n % 2 === 0) g[n / 2] = gm * coef[0];
  return g;
}

/** Design bandwidth (fraction of f₀) for |Γ| ≤ Γm. null: the transformer never reaches Γm (or always does). */
export function designBandwidth(z0: number, zl: number, n: number, profile: Profile, gm: number): number | null {
  if (n === 1) {
    const arg = (gm / Math.sqrt(1 - gm * gm)) * ((2 * Math.sqrt(z0 * zl)) / Math.abs(zl - z0));
    return arg >= 1 ? null : 2 - (4 / Math.PI) * Math.acos(arg);
  }
  if (profile === 'binomial') {
    const A = 2 ** -n * Math.abs((zl - z0) / (zl + z0));
    const arg = 0.5 * (gm / A) ** (1 / n);
    return arg >= 1 ? null : 2 - (4 / Math.PI) * Math.acos(arg);
  }
  const secM = chebSec(z0, zl, n, gm);
  if (secM <= 1) return null;
  return 2 - (4 / Math.PI) * Math.acos(1 / secM);
}

/** Γ at the source port of the cascade at x = f/f₀ (every section λ/4 at f₀). */
export function cascadeGamma(z0: number, zl: number, zs: number[], x: number): Cx {
  const th = (Math.PI / 2) * x;
  let z = cx(zl);
  for (let i = zs.length - 1; i >= 0; i--) z = zLine(zs[i], th, z);
  return gammaOf(z, z0);
}

// ── transmission-line transformers ───────────────────────────────────────────────────────────────────

export type TlType = 'g11' | 'g14' | 'r14';

/** Optimum line impedance for each TL transformer. */
export const optimumZc = (t: TlType, zs: number, zl: number) => (t === 'r14' ? zl / 2 : Math.sqrt(zs * zl));

/** Nominal impedance ratio Z_L/Z_S. */
export const nominalRatio = (t: TlType) => (t === 'g11' ? 1 : 4);

/**
 * Input impedance of a TL transformer at angular frequency ω, line electrical length θ = βℓ.
 * `lw` (H): winding inductance shunting the input (Ruthroff only; Infinity or 0 → ignored).
 */
export function tlZin(t: TlType, zc: number, th: number, zl: number, omega: number, lw: number): Cx {
  if (t === 'g11') return zLine(zc, th, cx(zl));
  if (t === 'g14') return div(zLine(zc, th, cx(zl / 2)), cx(2));
  // Ruthroff: V_in = 1; V2·(cos θ + j zc sin θ/RL) = 1 − j zc sin θ/RL
  const c = Math.cos(th);
  const s = Math.sin(th);
  const a = cx(0, (zc * s) / zl);
  const v2 = div(sub(cx(1), a), add(cx(c), a));
  const i2 = div(add(v2, cx(1)), cx(zl));
  const i1 = add(mul(i2, cx(c)), mul(v2, cx(0, s / zc)));
  let iin = add(i1, i2);
  if (lw > 0 && Number.isFinite(lw)) iin = add(iin, div(cx(1), cx(0, omega * lw)));
  return div(cx(1), iin);
}

// ── coaxial baluns ──────────────────────────────────────────────────────────────────────────────────

/** λ/2 coax balun: input impedance at the unbalanced port for loop line Z_c, θ, balanced load Z_L. */
export function coax41Zin(zc: number, th: number, zl: number): Cx {
  const els: Element[] = [
    { kind: 'tl', a: 0, b: 1, z: zc, theta: th },
    { kind: 'y', a: 0, b: 1, y: cx(1 / zl) },
  ];
  return inputImpedance(2, els, 0);
}

/** Characteristic impedance of the sleeve-over-shield stub (coaxial, εr between). */
export const sleeveZ = (dOuter: number, dInner: number, er: number) => (ETA0 / (2 * Math.PI * Math.sqrt(er))) * Math.log(dOuter / dInner);

/** Common-mode impedance of a shorted stub Z_s, θ: j Z_s tan θ. */
export const stubZ = (zs: number, th: number): Cx => cx(0, zs * Math.tan(th));

// ── wound (flux-coupled) transformer ────────────────────────────────────────────────────────────────

/**
 * Ideal transformer n = N_s/N_p with magnetising inductance L_p across the primary: input impedance seen by the
 * source. Leakage inductance and winding capacitance (the high-frequency limits) are not modelled.
 */
export function woundZin(n: number, zl: number, omega: number, lp: number): Cx {
  const r = cx(zl / (n * n));
  if (!(lp > 0) || !Number.isFinite(lp)) return r;
  const zm = cx(0, omega * lp);
  return div(mul(r, zm), add(r, zm));
}

/** Mismatch (transducer) loss of a lossless network from its input reflection: −10·log₁₀(1 − |Γ|²). */
export const mismatchLossDb = (g: Cx) => -10 * Math.log10(Math.max(1 - abs(g) ** 2, 1e-30));
