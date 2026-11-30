/**
 * Rectangular microstrip patch — pure model (no DOM), SI in/out.
 *
 * Dimensions, εreff, fringing extension ΔL, slot conductances G1/G12, edge resistance, inset-feed law and the
 * two-slot directivity: transmission-line model of C. A. Balanis, Antenna Theory: Analysis and Design, 3rd/4th
 * ed., Wiley, ch. 14 (§14.2: design width, εreff and ΔL after Hammerstad, slot conductance G1 and mutual
 * conductance G12, R_in = 1/[2(G1 + G12)], R_in(y0) = R_in(0)·cos²(πy0/L), D₂ = 2D₀/(1 + g12)).
 * Bandwidth, radiation efficiency, a second (cavity) edge resistance and directivity, and the probe reactance:
 * the CAD formulas of D. R. Jackson & N. G. Alexopoulos, "Simple approximate formulas for input resistance,
 * bandwidth, and efficiency of a resonant rectangular patch", IEEE Trans. AP-39(3), 1991, pp. 407–410, as
 * reproduced in D. R. Jackson, "Overview of Microstrip Antennas" (University of Houston lecture slides).
 * Feed and transformer lines: Hammerstad & Jensen microstrip (imported from the microstrip page).
 */

import { besselJ } from '@/calculators/fm-modulation-index/model';
import { Si } from '@/calculators/dipole-antenna/model';

export const C0 = 299_792_458;
export const MU0 = 1.25663706212e-6;
export const ETA0 = MU0 * C0; // 376.730… Ω
export const SIGMA_CU = 5.8e7;
const EULER = 0.5772156649015329;

/** Width for an efficient radiator (Balanis ch. 14). */
export const widthOpt = (f: number, er: number): number => (C0 / (2 * f)) * Math.sqrt(2 / (er + 1));

/** Effective permittivity of a wide strip, W/h > 1 (Balanis ch. 14, after Hammerstad). */
export const epsEff = (er: number, h: number, w: number): number => (er + 1) / 2 + ((er - 1) / 2) / Math.sqrt(1 + (12 * h) / w);

/** Fringing extension of each radiating edge (Hammerstad, as in Balanis ch. 14). */
export function deltaL(h: number, w: number, ee: number): number {
  const u = w / h;
  return (0.412 * h * (ee + 0.3) * (u + 0.264)) / ((ee - 0.258) * (u + 0.8));
}

/** Patch length that resonates at f (TM010, transmission-line model). */
export function lengthFor(f: number, w: number, h: number, er: number): number {
  const ee = epsEff(er, h, w);
  return C0 / (2 * f * Math.sqrt(ee)) - 2 * deltaL(h, w, ee);
}

/** Resonant frequency of a patch of length L including fringing. */
export function freqFor(l: number, w: number, h: number, er: number): number {
  const ee = epsEff(er, h, w);
  return C0 / (2 * (l + 2 * deltaL(h, w, ee)) * Math.sqrt(ee));
}

/** I1 = ∫₀^π [sin(X/2·cosθ)/cosθ]² sin³θ dθ = −2 + cos X + X·Si(X) + sin X / X, X = k0·W. */
export function i1(x: number): number {
  return -2 + Math.cos(x) + x * Si(x) + Math.sin(x) / x;
}

/** ∫₀^π [sin(X/2·cosθ)/cosθ]² J0(kS·sinθ) sin³θ dθ by composite Simpson (smooth integrand). */
export function i12(x: number, kS: number, n = 240): number {
  const g = (th: number): number => {
    const c = Math.cos(th);
    const s = Math.sin(th);
    const a = Math.abs(c) < 1e-12 ? x / 2 : Math.sin((x / 2) * c) / c;
    return a * a * besselJ(0, kS * s) * s * s * s;
  };
  const hstep = Math.PI / n;
  let sum = g(0) + g(Math.PI);
  for (let i = 1; i < n; i++) sum += (i % 2 ? 4 : 2) * g(i * hstep);
  return (sum * hstep) / 3;
}

export interface PatchInputs {
  f: number;
  w: number;
  l: number;
  h: number;
  er: number;
  tanD: number;
  sigma?: number;
}

export interface PatchResult {
  lambda0: number;
  k0: number;
  ee: number;
  dL: number;
  leff: number;
  /** slot self- and mutual conductance (S) */
  g1: number;
  g12: number;
  /** Balanis edge resistance 1/[2(G1 + G12)] */
  rEdge: number;
  /** without the mutual term, 1/(2G1) */
  rEdgeNoMutual: number;
  /** single-slot and two-slot directivity (Balanis) */
  d0: number;
  d2: number;
  /** Jackson CAD quantities */
  c1: number;
  p: number;
  eHed: number;
  rs: number;
  bw: number;
  effRad: number;
  rEdgeCad: number;
  dCad: number;
  q: number;
}

/** Jackson's p (radiation-pattern factor of the cosine patch current). */
export function pFactor(k0w: number, k0l: number): number {
  const a2 = -0.16605;
  const a4 = 0.00761;
  const c2 = -0.0914153;
  return 1 + (a2 / 10) * k0w ** 2 + (a2 * a2 + 2 * a4) * (3 / 560) * k0w ** 4 + c2 * (1 / 5) * k0l ** 2 + a2 * c2 * (1 / 70) * k0w ** 2 * k0l ** 2;
}

export function calcPatch(i: PatchInputs): PatchResult {
  const sigma = i.sigma ?? SIGMA_CU;
  const lambda0 = C0 / i.f;
  const k0 = (2 * Math.PI) / lambda0;
  const ee = epsEff(i.er, i.h, i.w);
  const dL = deltaL(i.h, i.w, ee);
  const leff = i.l + 2 * dL;
  const x = k0 * i.w;
  const I1 = i1(x);
  const I12 = i12(x, k0 * i.l);
  // Balanis writes 1/(120π²) (η = 120π); η0 = 376.73 Ω is used here, 0.07 % apart.
  const g1 = I1 / (Math.PI * ETA0);
  const g12 = I12 / (Math.PI * ETA0);
  const rEdge = 1 / (2 * (g1 + g12));
  const d0 = (x * x) / I1;
  const g12e = i12(x, k0 * leff) / I1; // array factor of the two slots spaced Le
  const d2 = (2 * d0) / (1 + g12e);

  const cad = jacksonCad(i.f, i.w, i.l, i.h, i.er, i.tanD, sigma);
  return { lambda0, k0, ee, dL, leff, g1, g12, rEdge, rEdgeNoMutual: 1 / (2 * g1), d0, d2, ...cad };
}

/** Jackson & Alexopoulos CAD formulas: Q, SWR ≤ 2 bandwidth, radiation efficiency, cavity edge resistance, directivity. */
export function jacksonCad(f: number, w: number, l: number, h: number, er: number, tanD: number, sigma = SIGMA_CU) {
  const lambda0 = C0 / f;
  const k0 = (2 * Math.PI) / lambda0;
  const c1 = 1 - 1 / er + 0.4 / (er * er);
  const p = pFactor(k0 * w, k0 * l);
  const k0h = k0 * h;
  const eHed = 1 / (1 + 0.75 * Math.PI * k0h * (1 / c1) * (1 - 1 / er) ** 3);
  const rs = Math.sqrt((2 * Math.PI * f * MU0) / (2 * sigma));
  const hl = h / lambda0;
  const lossTerm = tanD + rs / (Math.PI * ETA0) / hl;
  const radTerm = (16 / 3) * ((p * c1) / er) * hl * (w / l) / eHed;
  const invQ = lossTerm + radTerm;
  const bw = invQ / Math.SQRT2;
  const effRad = eHed / (1 + eHed * lossTerm * (3 / 16) * (er / (p * c1)) * (l / w) / hl);
  const rEdgeCad = ((4 / Math.PI) * ETA0 * (l / w) * hl) / invQ;
  const k1h = k0h * Math.sqrt(er);
  const tanc = Math.tan(k1h) / k1h;
  const dCad = (3 / (p * c1)) * (er / (er + Math.tan(k1h) ** 2)) * tanc * tanc;
  return { c1, p, eHed, rs, bw, effRad, rEdgeCad, dCad, q: 1 / invQ };
}

/**
 * Feed-position law R(y) = R_edge·cosⁿ(πy/L): n = 2 for a coaxial probe (cavity model; Jackson's slides),
 * n = 4 for an inset microstrip feed (L. I. Basilio et al., "The dependence of the input impedance on feed position
 * of probe and microstrip line-fed patch antennas", IEEE Trans. AP-49(1), 2001: the notch makes the measured and
 * full-wave inset resistance fall roughly as cos⁴).
 */
export const feedPosition = (r: number, rEdge: number, l: number, n = 2): number => (l / Math.PI) * Math.acos((r / rEdge) ** (1 / n));
export const feedResistance = (y: number, rEdge: number, l: number, n = 2): number => rEdge * Math.abs(Math.cos((Math.PI * y) / l)) ** n;

/** Probe (feed-pin) reactance, Jackson CAD formula: X = η0/(2π)·k0h·[−γ + ln(2/(√εr·k0·a))]; turns negative (outside its validity) once √εr·k0·a > 2e^−γ ≈ 1.123. */
export const PROBE_KA_MAX = 2 * Math.exp(-EULER);

export function probeReactance(f: number, h: number, er: number, dProbe: number): number {
  const k0 = (2 * Math.PI * f) / C0;
  return (ETA0 / (2 * Math.PI)) * k0 * h * (-EULER + Math.log(2 / (Math.sqrt(er) * k0 * (dProbe / 2))));
}
