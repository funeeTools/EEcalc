/**
 * BLDC / PMSM concentrated (tooth-coil) winding design — equations only (pure, SI in/out).
 *
 * Winding layout and winding factor from the star of slots (EMF phasor method): slot k carries an EMF phasor at
 * the electrical angle k·p·360°/Q. A tooth coil around tooth j has its go side in slot j and its return side in
 * slot j+1, so its EMF is e^{jθ_j} − e^{jθ_{j+1}}. Each coil is given to the phase whose 60° belt (A+, C−, B+, A−,
 * C+, B−) contains its phasor, reversing the coils in a negative belt. The fundamental winding factor of a phase is
 *   k_w = |Σ ± coil phasors| / (2·N_coils),   k_p = sin(p·π/Q) (one-slot coil pitch),   k_d = k_w / k_p
 * (N. Bianchi, M. Dai Prè, "Use of the star of slots in designing fractional-slot single-layer synchronous
 * motors", IEE Proc. Electr. Power Appl. 153(3), 2006; J. Cros, P. Viarouge, "Synthesis of high performance PM
 * motors with concentrated windings", IEEE Trans. Energy Conv. 17(2), 2002; Hendershot & Miller, Design of
 * Brushless Permanent-Magnet Machines, 2010, ch. on windings).
 * Balanced (double layer): Q/(3·t) integer with t = gcd(Q, p) (Bianchi & Dai Prè); checked here numerically too.
 *
 * Cogging: the fundamental cogging frequency per revolution is LCM(Q, 2p); goodness factor C_T = 2p·Q/LCM(Q, 2p)
 * (Z. Q. Zhu, D. Howe, "Influence of design parameters on cogging torque in permanent magnet machines", IEEE
 * Trans. Energy Conv. 15(4), 2000).
 *
 * Back-EMF: E_ph,pk = ω_e·N_ph·k_w·Φ₁ with ω_e = p·ω, Φ₁ = B̂₁·D·L/p (fundamental flux per pole, pole pitch
 * πD/2p, (2/π)·B̂₁·τ_p·L), B̂₁ = (4/π)·B_g·sin(α_m·π/2) for a flat-top gap field over a magnet arc α_m
 * (Fourier series of a rectangular wave). Line-to-line: wye √3·E_ph, delta E_ph. K_v = 1/K_e,LL.
 * Gap flux density from the magnet (surface PM, no leakage, no slotting): B_g = B_r / (1 + μ_rec·g/l_m)
 * (D. Hanselman, Brushless Permanent Magnet Motor Design, 2nd ed., 2006, ch. 4; J. Gieras, Permanent Magnet
 * Motor Technology, 3rd ed., 2010).
 * Wire: AWG per ASTM B258; copper ρ₂₀ = 1/58 Ω·mm²/m (IEC 60028) — imported from the Wire Gauge page.
 */

export interface Coil {
  /** tooth number (0-based); the coil is wound around it */
  tooth: number;
  phase: 0 | 1 | 2;
  /** +1 or −1 (reversed) */
  sign: 1 | -1;
  /** coil EMF phasor angle, electrical degrees in [0, 360) */
  angle: number;
}

export interface Layout {
  coils: Coil[];
  /** per phase: phasor sum (re, im) of the signed coils, in units of one slot side */
  sums: [number, number][];
  perPhase: [number, number, number];
  kw: number;
  kp: number;
  kd: number;
  balanced: boolean;
}

export const gcd = (a: number, b: number): number => (b === 0 ? Math.abs(a) : gcd(b, a % b));
export const lcm = (a: number, b: number): number => (a / gcd(a, b)) * b;

const PH_OF_BELT: [0 | 1 | 2, 1 | -1][] = [
  [0, 1], // 0°   A+
  [1, -1], // 60°  B− (B+ lags A by 120°: at 240°)
  [2, 1], // 120° C+
  [0, -1], // 180° A−
  [1, 1], // 240° B+
  [2, -1], // 300° C−
];

/** Tooth-coil layout and fundamental winding factor. Double layer: every tooth wound; single: every other tooth. */
export function layout(Q: number, p: number, layers: 'double' | 'single'): Layout {
  const a = (2 * Math.PI * p) / Q;
  const step = layers === 'single' ? 2 : 1;
  const coils: Coil[] = [];
  const sums: [number, number][] = [[0, 0], [0, 0], [0, 0]];
  const perPhase: [number, number, number] = [0, 0, 0];
  for (let j = 0; j < Q; j += step) {
    const re = Math.cos(a * j) - Math.cos(a * (j + 1));
    const im = Math.sin(a * j) - Math.sin(a * (j + 1));
    let deg = (Math.atan2(im, re) * 180) / Math.PI;
    deg = ((deg % 360) + 360) % 360;
    // belts of 60° centred on 0°, 60°, …; the tiny offset puts a phasor on a belt edge into the belt above it
    const belt = Math.floor((((deg + 30 + 1e-7) % 360) + 360) % 360 / 60) % 6;
    const [ph, sg] = PH_OF_BELT[belt];
    coils.push({ tooth: j, phase: ph, sign: sg, angle: deg });
    sums[ph][0] += sg * re;
    sums[ph][1] += sg * im;
    perPhase[ph]++;
  }
  const mag = sums.map(([x, y]) => Math.hypot(x, y));
  const kp = Math.abs(Math.sin((p * Math.PI) / Q));
  const kw = perPhase[0] > 0 ? mag[0] / (2 * perPhase[0]) : 0;
  // balanced: equal coil counts, equal EMF magnitudes and 120° between the phase EMFs
  const ang = sums.map(([x, y]) => Math.atan2(y, x));
  const sep = (u: number, v: number) => {
    const d = Math.abs((((u - v) * 180) / Math.PI) % 360);
    return Math.min(d, 360 - d);
  };
  const balanced =
    perPhase[0] > 0 && perPhase[0] === perPhase[1] && perPhase[1] === perPhase[2] && mag[0] > 1e-9 &&
    Math.abs(mag[1] - mag[0]) < 1e-9 * Math.max(1, mag[0]) && Math.abs(mag[2] - mag[0]) < 1e-9 * Math.max(1, mag[0]) &&
    Math.abs(sep(ang[0], ang[1]) - 120) < 1e-6 && Math.abs(sep(ang[1], ang[2]) - 120) < 1e-6;
  return { coils, sums, perPhase, kw, kp, kd: kp > 0 ? kw / kp : 0, balanced };
}

/** Textbook condition for a balanced three-phase double-layer winding: Q/(3·t) integer, t = gcd(Q, p) (Bianchi & Dai Prè 2006). */
export const feasibleDouble = (Q: number, p: number): boolean => Q % (3 * gcd(Q, p)) === 0;

export interface Cogging {
  lcm: number;
  /** mechanical degrees per cogging period */
  period: number;
  /** Zhu–Howe goodness factor 2p·Q/LCM (1 is best) */
  ct: number;
  /** true when slots and poles share no rotational symmetry (gcd(Q, 2p) = 1): net radial pull */
  ump: boolean;
}

export function cogging(Q: number, poles: number): Cogging {
  const L = lcm(Q, poles);
  return { lcm: L, period: 360 / L, ct: (poles * Q) / L, ump: gcd(Q, poles) === 1 };
}

/** Fundamental of a flat-top gap field of height bg over a magnet arc fraction am of the pole pitch. */
export const bFundamental = (bg: number, am: number): number => (4 / Math.PI) * bg * Math.sin((am * Math.PI) / 2);

/** Surface-magnet gap flux density, no leakage or slotting. */
export const bGapFromMagnet = (br: number, murec: number, g: number, lm: number): number => br / (1 + (murec * g) / lm);

/** Fundamental flux per pole, Wb. */
export const fluxPerPole = (b1: number, d: number, len: number, p: number): number => (b1 * d * len) / p;

/** Line-to-line back-EMF constant (peak, V·s/rad mechanical) for nPh series turns per phase. */
export const keLL = (p: number, nPh: number, kw: number, phi: number, conn: 'wye' | 'delta'): number => (conn === 'wye' ? Math.sqrt(3) : 1) * p * nPh * kw * phi;
