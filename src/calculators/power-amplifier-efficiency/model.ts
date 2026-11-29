/**
 * Power amplifier efficiency — pure model (no DOM). Powers in W, angles in radians.
 *
 * Measured figures (F. H. Raab et al., “Power amplifiers and transmitters for RF and microwave”, IEEE Trans.
 * MTT 50(3), 2002, §II; S. C. Cripps, RF Power Amplifiers for Wireless Communications, 2nd ed., Artech House
 * 2006, ch. 1–3):
 *   drain (collector) efficiency  η_D   = P_out / P_DC
 *   power-added efficiency        PAE   = (P_out − P_in) / P_DC
 *   total (overall) efficiency    η_tot = P_out / (P_DC + P_in)
 *   dissipated in the device      P_diss = P_DC + P_in − P_out   (all RF not delivered to the load is heat)
 *
 * Reduced-conduction-angle analysis (Cripps 2006, §3.2, eqs 3.6–3.9): drain current a truncated cosine of peak
 * I_max conducting for an angle α of each cycle, drain voltage a sinusoid swinging from 0 to 2·V_DC (fundamental
 * load, harmonics shorted). Fourier components
 *   I_DC = I_max/(2π) · (2 sin(α/2) − α cos(α/2)) / (1 − cos(α/2))
 *   I_1  = I_max/(2π) · (α − sin α) / (1 − cos(α/2))
 *   η_max = (V_DC·I_1/2) / (V_DC·I_DC) = (α − sin α) / (2·(2 sin(α/2) − α cos(α/2)))
 * Class A α = 2π → 50 %, class B α = π → π/4 = 78.5 %, class C α → 0 → 100 % (with vanishing output).
 * Ideal class E (Sokal & Sokal 1975) and class F with all harmonics (square voltage, half-sine current): 100 %.
 * Class F with third-harmonic voltage peaking only and class-B current: the largest fundamental a non-negative
 * V_DC − a₁cos θ + a₃cos 3θ allows is a₁ = 2/√3·V_DC (a₃ = a₁/6; Cripps 2006 §7.2), so η = (π/4)(2/√3) = 90.7 %.
 *
 * Back-off (ideal, fixed supply): class A draws constant DC power, so η ∝ P_out: η_A = ½·10^(−OBO/10); class B
 * draws DC current ∝ output amplitude: η_B = (π/4)·10^(−OBO/20) (Cripps 2006 §3.3; Raab 2002 §II-C).
 * Average efficiency of a signal with a Rayleigh envelope (OFDM, many carriers), peak power = saturation, clipped
 * there (F. H. Raab, “Average efficiency of power amplifiers”, Proc. RF Technology Expo 1986; ratio of mean
 * powers): with u = P_peak/P_avg (before clipping), E[min(r,a)²] = 2σ²(1 − e^(−u)), E[min(r,a)] = σ√(π/2)·erf(√u):
 *   η_A,avg = ½·(1 − e^(−u))/u,   η_B,avg = (π/4)·2(1 − e^(−u)) / (√(π u)·erf(√u)).
 */

export const dbmToW = (dbm: number): number => 1e-3 * 10 ** (dbm / 10);
export const wToDbm = (w: number): number => 10 * Math.log10(w / 1e-3);

/** Fourier components of a truncated-cosine current of conduction angle α (rad), per unit I_max. */
export function conduction(alpha: number): { idc: number; i1: number; eta: number } {
  const a = Math.min(Math.max(alpha, 1e-9), 2 * Math.PI);
  const d = 2 * Math.sin(a / 4) ** 2; // = 1 − cos(α/2), without cancellation
  let num1 = a - Math.sin(a);
  let numDc = 2 * Math.sin(a / 2) - a * Math.cos(a / 2);
  if (a < 0.05) {
    // Taylor series (the differences cancel below a few degrees)
    const a2 = a * a;
    num1 = (a ** 3 / 6) * (1 - a2 / 20 + (a2 * a2) / 840);
    numDc = (a ** 3 / 12) * (1 - a2 / 40 + (a2 * a2) / 4480);
  }
  return { idc: numDc / (2 * Math.PI * d), i1: num1 / (2 * Math.PI * d), eta: num1 / (2 * numDc) };
}

export type PaClass = 'A' | 'AB' | 'B' | 'C' | 'E' | 'F' | 'F3';

/** Conduction angle (rad) for a class; AB and C use the given angle. E and F: the device conducts for half a cycle. */
export function classAngle(cls: PaClass, theta: number): number {
  if (cls === 'A') return 2 * Math.PI;
  if (cls === 'AB' || cls === 'C') return theta;
  return Math.PI;
}

/** Theoretical maximum drain efficiency of an ideal amplifier of this class (0…1). */
export function classMaxEff(cls: PaClass, theta: number): number {
  if (cls === 'E' || cls === 'F') return 1;
  if (cls === 'F3') return (Math.PI / 4) * (2 / Math.sqrt(3));
  return conduction(classAngle(cls, theta)).eta;
}

/** Ideal class A / B drain efficiency at an output back-off (dB below the maximum output). */
export const etaABackoff = (obo: number): number => 0.5 * 10 ** (-obo / 10);
export const etaBBackoff = (obo: number): number => (Math.PI / 4) * 10 ** (-obo / 20);

/** erf by series / continued fraction via erfc (Abramowitz & Stegun 7.1.5, 7.1.14). */
export function erf(x: number): number {
  if (x < 0) return -erf(-x);
  if (x < 2.5) {
    let term = x;
    let sum = x;
    for (let n = 1; n < 200; n++) {
      term *= (-x * x) / n;
      const t = term / (2 * n + 1);
      sum += t;
      if (Math.abs(t) < 1e-17 * Math.abs(sum)) break;
    }
    return (2 / Math.sqrt(Math.PI)) * sum;
  }
  // erfc continued fraction (modified Lentz)
  let f = x;
  let C = x;
  let D = 0;
  for (let n = 1; n < 300; n++) {
    const a = n / 2;
    D = 1 / (x + a * D);
    C = x + a / C;
    const delta = C * D;
    f *= delta;
    if (Math.abs(delta - 1) < 1e-16) break;
  }
  return 1 - Math.exp(-x * x) / (Math.sqrt(Math.PI) * f);
}

/** Average efficiency of ideal class A and B for a Rayleigh envelope clipped at the peak, PAPR in dB. */
export function rayleighAvgEff(paprDb: number): { a: number; b: number } {
  const u = 10 ** (paprDb / 10);
  const e = -Math.expm1(-u);
  return { a: (0.5 * e) / u, b: ((Math.PI / 4) * 2 * e) / (Math.sqrt(Math.PI * u) * erf(Math.sqrt(u))) };
}

export interface PaPoint {
  pout: number;
  pin: number;
  pdc: number;
}

/** Measured efficiencies and dissipation of one stage. */
export function stage(p: PaPoint): { etaD: number; pae: number; etaTot: number; pdiss: number } {
  return { etaD: p.pout / p.pdc, pae: (p.pout - p.pin) / p.pdc, etaTot: p.pout / (p.pdc + p.pin), pdiss: p.pdc + p.pin - p.pout };
}
