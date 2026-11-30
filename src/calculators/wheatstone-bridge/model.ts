/**
 * Four-arm (Wheatstone) bridge — the shared model for the bridge pages (Wheatstone bridge, strain-gauge
 * bridge, load-cell amplifier, pressure-sensor bridge). Pure functions, SI in and out.
 *
 * Arm numbering follows Vishay Micro-Measurements Tech Note TN-507-1, “Errors due to Wheatstone bridge
 * nonlinearity” (Table 1): the arms are numbered around the ring R₁ → R₂ → R₃ → R₄, so R₁/R₃ and R₂/R₄
 * are opposite arms. R₁ and R₄ form one half (one voltage divider across the excitation) and meet at
 * output node A; R₂ and R₃ form the other half and meet at node B. R₁ and R₂ meet at the + excitation
 * corner, R₃ and R₄ at the − corner. The output is taken B − A, so it rises when R₁ or R₃ rises:
 *
 *     V_o = E·(R₁R₃ − R₂R₄) / ((R₁ + R₄)(R₂ + R₃))            voltage excitation E
 *     V_o = I·(R₁R₃ − R₂R₄) / (R₁ + R₂ + R₃ + R₄)            current excitation I
 *
 * Both follow from Kirchhoff’s laws (Pallás-Areny & Webster, Sensors and Signal Conditioning, 2nd ed.,
 * §3.4; Horowitz & Hill, The Art of Electronics 3e, §1.2). The output resistance seen by a load across
 * A–B is R₁∥R₄ + R₂∥R₃ with an ideal voltage source (it shorts the + and − corners) and
 * (R₁ + R₂)∥(R₃ + R₄) with an ideal current source (open circuit). A load R_L across the output then
 * sees V_L = V_o·R_L/(R_L + R_th) (Thévenin).
 */

export type Arms = [number, number, number, number];
export type ExcKind = 'v' | 'i';

export interface Bridge {
  /** Open-circuit output V_B − V_A */
  vo: number;
  /** Node voltages above the − excitation corner */
  va: number;
  vb: number;
  /** Voltage across the excitation corners */
  vBridge: number;
  /** Current drawn from the excitation */
  iBridge: number;
  /** Resistance seen by the excitation source */
  rIn: number;
  /** Thévenin output resistance */
  rOut: number;
  /** Current in each half (R₁–R₄ and R₂–R₃) */
  iLeft: number;
  iRight: number;
}

export const par = (a: number, b: number): number => (a * b) / (a + b);
export const sumArms = (r: Arms): number => r[0] + r[1] + r[2] + r[3];
export const rInput = (r: Arms): number => par(r[0] + r[3], r[1] + r[2]);
export const rOutput = (r: Arms, kind: ExcKind): number => (kind === 'v' ? par(r[0], r[3]) + par(r[1], r[2]) : par(r[0] + r[1], r[2] + r[3]));

/** Solve the bridge for excitation `exc` (volts for 'v', amperes for 'i'). */
export function bridge(r: Arms, kind: ExcKind, exc: number): Bridge {
  const [r1, r2, r3, r4] = r;
  const rIn = rInput(r);
  const vBridge = kind === 'v' ? exc : exc * rIn;
  const iLeft = vBridge / (r1 + r4);
  const iRight = vBridge / (r2 + r3);
  const va = iLeft * r4;
  const vb = iRight * r3;
  // Product form (no cancellation between two nearly equal node voltages near balance)
  const num = r1 * r3 - r2 * r4;
  const vo = kind === 'v' ? (exc * num) / ((r1 + r4) * (r2 + r3)) : (exc * num) / sumArms(r);
  return { vo, va, vb, vBridge, iBridge: iLeft + iRight, rIn, rOut: rOutput(r, kind), iLeft, iRight };
}

/** Loaded output: the Thévenin source V_o, R_th into R_L (null = no load). */
export function loadedOut(vo: number, rOut: number, rl: number | null): number {
  return rl == null ? vo : (vo * rl) / (rl + rOut);
}

/** Output across the load, as a function of the arms (the one forward equation every solve inverts). */
export function vLoad(r: Arms, kind: ExcKind, exc: number, rl: number | null): number {
  const b = bridge(r, kind, exc);
  return loadedOut(b.vo, b.rOut, rl);
}

/** ∂V_o/∂R_k (open circuit) in V/Ω, analytic. k = 0…3 for R₁…R₄. */
export function dVo(r: Arms, kind: ExcKind, exc: number, k: number): number {
  const [r1, r2, r3, r4] = r;
  if (kind === 'v') {
    const dl = (r1 + r4) ** 2;
    const dr = (r2 + r3) ** 2;
    return exc * [r4 / dl, -r3 / dr, r2 / dr, -r1 / dl][k];
  }
  const s = sumArms(r);
  const num = r1 * r3 - r2 * r4;
  const dn = [r3, -r4, r1, -r2][k];
  return (exc * (dn * s - num)) / (s * s);
}

/** The value of arm k that balances the bridge (R₁R₃ = R₂R₄) with the other three fixed. */
export function balanceValue(r: Arms, k: number): number {
  const [r1, r2, r3, r4] = r;
  return [(r2 * r4) / r3, (r1 * r3) / r4, (r2 * r4) / r1, (r1 * r3) / r2][k];
}

export const withArm = (r: Arms, k: number, v: number): Arms => r.map((x, i) => (i === k ? v : x)) as Arms;

/**
 * Nonlinearity of a single-arm change: the exact open-circuit output compared with the straight line
 * through the balance point with the slope there, V_lin = ∂V_o/∂R_k|bal · (R_k − R_k,bal).
 * Returns η = 1 − V_o/V_lin (TN-507 writes V_o = V_lin·(1 − η)), or null at balance.
 */
export function nonlinearity(r: Arms, kind: ExcKind, exc: number, k: number): { rBal: number; slopeBal: number; vLin: number; eta: number | null } {
  const rBal = balanceValue(r, k);
  const slopeBal = dVo(withArm(r, k, rBal), kind, exc, k);
  const vLin = slopeBal * (r[k] - rBal);
  const vo = bridge(r, kind, exc).vo;
  const eta = Math.abs(r[k] / rBal - 1) < 1e-12 || vLin === 0 ? null : 1 - vo / vLin;
  return { rBal, slopeBal, vLin, eta };
}

// ── amplifier + ADC readout (shared by the bridge pages) ─────────────────────────────────────────────

export interface Readout {
  /** Amplifier output */
  vAmp: number;
  /** ADC code (floor, clamped to the code range) */
  code: number;
  /** Code range */
  codeMin: number;
  codeMax: number;
  /** One LSB at the ADC input, and referred to the bridge output (÷ G) */
  lsb: number;
  lsbIn: number;
  /** Signal outside the ADC input range */
  clipped: boolean;
}

/**
 * Ideal gain G followed by an N-bit ADC with reference V_ref. 'uni': input 0…V_ref, codes 0…2ᴺ−1;
 * 'bi': input ±V_ref (differential), two’s-complement codes −2ᴺ⁻¹…2ᴺ⁻¹−1. Code = floor(V/LSB), clamped.
 */
export function readout(v: number, gain: number, vref: number, bits: number, range: 'uni' | 'bi'): Readout {
  const vAmp = gain * v;
  const span = range === 'bi' ? 2 * vref : vref;
  const lsb = span / 2 ** bits;
  const codeMin = range === 'bi' ? -(2 ** (bits - 1)) : 0;
  const codeMax = range === 'bi' ? 2 ** (bits - 1) - 1 : 2 ** bits - 1;
  const raw = Math.floor(vAmp / lsb + 1e-9);
  const code = Math.min(codeMax, Math.max(codeMin, raw));
  const clipped = raw > codeMax || raw < codeMin;
  return { vAmp, code, codeMin, codeMax, lsb, lsbIn: lsb / gain, clipped };
}

/** Code in hex (two’s complement for negative codes), padded to the ADC width. */
export function hexCode(code: number, bits: number): string {
  const digits = Math.ceil(bits / 4);
  const u = code < 0 ? 2 ** bits + code : code;
  return '0x' + u.toString(16).toUpperCase().padStart(digits, '0');
}
