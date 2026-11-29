/**
 * Johnson–Nyquist (thermal) noise — pure model (no DOM), SI in/out.
 *
 * Classical: open-circuit noise voltage density e_n² = 4kTR (V²/Hz), so v_n = √(4kTRB) in a bandwidth B;
 *   Norton form i_n² = 4kT/R; available power into a matched load kTB (J. B. Johnson, “Thermal agitation of
 *   electricity in conductors,” Phys. Rev. 32, 97, 1928; H. Nyquist, “Thermal agitation of electric charge in
 *   conductors,” Phys. Rev. 32, 110, 1928). kT₀ at 290 K = −173.98 dBm/Hz.
 * Networks: independent resistors’ noise powers add, so a network of resistors at one temperature has the noise of
 *   its equivalent resistance (series: e² adds; parallel: i² adds).
 * RC low-pass (resistor driving a capacitor C): S(f) = 4kTR/(1 + (2πfRC)²), whose integral from 0 to B is
 *   (2kT/(πC))·atan(2πRCB) → kT/C as B → ∞, independent of R (the sampled-capacitor “kT/C” noise).
 * Quantum (Planck) correction, Nyquist 1928: kT → hf/(e^{hf/kT} − 1) per hertz of available power, so
 *   v_n² = 4R·∫₀^B hf/(e^{hf/kT} − 1) df = 4kTRB·D(X)/X, X = hB/kT, D(X) = ∫₀^X x/(eˣ − 1) dx.
 *   The available power into a matched load is then kTB·D(X)/X (Nyquist's Planck form).
 *   Callen & Welton (Phys. Rev. 83, 34, 1951): the symmetrized voltage spectral density includes the zero-point term,
 *   S_v(f) = 4R·hf·(½ + 1/(e^{hf/kT} − 1)) = 2R·hf·coth(hf/2kT); the zero-point part carries no available power,
 *   so it is only shown as that labelled density, never in a power or a matched-load voltage.
 */

export const K_B = 1.380649e-23; // J/K (exact)
export const H = 6.62607015e-34; // J·s (exact)
export const T0 = 290;

export type Network = 'single' | 'series' | 'parallel';
export type Load = 'open' | 'matched' | 'cap';

export function rEq(net: Network, r1: number, r2: number): number {
  return net === 'single' ? r1 : net === 'series' ? r1 + r2 : (r1 * r2) / (r1 + r2);
}

/** D(X) = ∫₀^X x/(eˣ − 1) dx (Debye-type integral), to near machine precision. */
export function debye1(X: number): number {
  if (!(X > 0)) return 0;
  if (X < 1) {
    // x/(eˣ − 1) = Σ B_n xⁿ/n!  (Bernoulli numbers; radius 2π) → ∫ = Σ B_n X^{n+1}/((n+1)·n!)
    const B = [1, -1 / 2, 1 / 6, 0, -1 / 30, 0, 1 / 42, 0, -1 / 30, 0, 5 / 66, 0, -691 / 2730, 0, 7 / 6, 0, -3617 / 510, 0, 43867 / 798];
    let sum = 0;
    let fact = 1;
    for (let n = 0; n < B.length; n++) {
      if (n > 0) fact *= n;
      sum += (B[n] * X ** (n + 1)) / ((n + 1) * fact);
    }
    return sum;
  }
  // ∫₀^∞ = π²/6; tail ∫_X^∞ x/(eˣ − 1) dx = Σ_k e^{−kX}(X/k + 1/k²)
  let tail = 0;
  for (let k = 1; k < 200; k++) {
    const t = Math.exp(-k * X) * (X / k + 1 / (k * k));
    tail += t;
    if (t < 1e-18 * tail) break;
  }
  return (Math.PI * Math.PI) / 6 - tail;
}

/** Planck factor of the band 0…B: (mean of hf/(e^{hf/kT} − 1)) / kT, 1 in the classical limit. */
export const planckFactor = (B: number, T: number) => {
  const X = (H * B) / (K_B * T);
  return X < 1e-8 ? 1 - X / 4 : debye1(X) / X;
};
/** Symmetrized open-circuit voltage density (V/√Hz) at frequency f with the zero-point term (Callen–Welton). */
export const enSymmetrized = (r: number, f: number, T: number) => {
  const x = (H * f) / (K_B * T);
  return Math.sqrt(x < 1e-8 ? 4 * K_B * T * r : 2 * r * H * f / Math.tanh(x / 2));
};

export interface JnInputs {
  net: Network;
  r1: number;
  r2: number;
  t: number;
  b: number;
  load: Load;
  c: number;
}

export interface JnResult {
  req: number;
  /** open-circuit density, V/√Hz, and short-circuit current density, A/√Hz */
  en: number;
  inD: number;
  /** open-circuit rms in B and short-circuit rms current in B */
  vOpen: number;
  iShort: number;
  /** rms voltage at the output (open / across R_L = R / across C) in B */
  vOut: number;
  /** output density at low frequency */
  enOut: number;
  /** available power in B, W: classical kTB and Planck kTB·D(X)/X */
  pAvail: number;
  pAvailQ: number;
  /** kT/C total (cap load) */
  vKtc: number | null;
  /** Planck-corrected output rms in B */
  vOutQ: number;
  /** hB/kT */
  xB: number;
}

/** Planck-weighted RC integral ∫₀^B p(f)/(1 + (2πfRC)²) df, by Simpson in ln f (cap load, quantum regime only). */
function rcPlanckIntegral(B: number, T: number, tau: number): number {
  const f0 = B * 1e-9;
  const n = 4000;
  const a = Math.log(f0);
  const h = (Math.log(B) - a) / n;
  const g = (f: number) => {
    const x = (H * f) / (K_B * T);
    const p = x < 1e-8 ? 1 - x / 2 : x / Math.expm1(x);
    return (p / (1 + (2 * Math.PI * f * tau) ** 2)) * f;
  };
  let sum = g(Math.exp(a)) + g(B);
  for (let i = 1; i < n; i++) sum += (i % 2 ? 4 : 2) * g(Math.exp(a + i * h));
  // below f0 the Planck factor is 1: the RC part integrates in closed form
  return Math.atan(2 * Math.PI * tau * f0) / (2 * Math.PI * tau) + (sum * h) / 3;
}

/** quantum = false skips the Planck-corrected RC integrals (for sweeps that only need the classical value). */
export function johnson(i: JnInputs, quantum = true): JnResult {
  const req = rEq(i.net, i.r1, i.r2);
  const kt = K_B * i.t;
  const en = Math.sqrt(4 * kt * req);
  const vOpen = en * Math.sqrt(i.b);
  const xB = (H * i.b) / kt;
  const pf = planckFactor(i.b, i.t);
  let vOut: number;
  let enOut = en;
  let vKtc: number | null = null;
  let vOutQ: number;
  if (i.load === 'cap') {
    const tau = req * i.c;
    vOut = Math.sqrt(((2 * kt) / (Math.PI * i.c)) * Math.atan(2 * Math.PI * tau * i.b));
    vKtc = Math.sqrt(kt / i.c);
    if (xB < 1e-6 || !quantum) {
      vOutQ = vOut;
    } else {
      vOutQ = Math.sqrt(4 * kt * req * rcPlanckIntegral(i.b, i.t, tau));
    }
  } else {
    const g = i.load === 'matched' ? 0.5 : 1;
    vOut = g * vOpen;
    enOut = g * en;
    vOutQ = vOut * Math.sqrt(pf);
  }
  return { req, en, inD: Math.sqrt((4 * kt) / req), vOpen, iShort: vOpen / req, vOut, enOut, pAvail: kt * i.b, pAvailQ: kt * i.b * pf, vKtc, vOutQ, xB };
}

export const wToDbm = (p: number) => 10 * Math.log10(p / 1e-3);
