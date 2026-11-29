/**
 * Two-tone intermodulation — pure model (no DOM). Powers in dBm per tone, frequencies in Hz.
 *
 * Memoryless power series y = a₁x + a₂x² + a₃x³ driven by two equal tones of amplitude A
 * (B. Razavi, RF Microelectronics, 2nd ed., Prentice Hall 2012, §2.2; D. M. Pozar, Microwave Engineering,
 * 4th ed., Wiley 2012, §10.2): amplitudes at
 *   f₁, f₂            a₁A                (small-signal)
 *   f₁ ± f₂           a₂A²               (second-order intermodulation, IM2)
 *   2f₁, 2f₂          a₂A²/2             (second harmonic: IM2 − 6.02 dB)
 *   2f₁ ± f₂, 2f₂ ± f₁  (3/4)·a₃A³        (third-order intermodulation, IM3)
 *   3f₁, 3f₂          a₃A³/4             (third harmonic: IM3 − 9.54 dB)
 * Intercepts (extrapolated slope-1 fundamental meets the slope-3 / slope-2 product), input-referred:
 *   P_IM3 = 3·P_in − 2·IIP3,   IM3 (dBc) = P_IM3 − P_in = −2·(IIP3 − P_in)
 *   P_IM2 = 2·P_in − IIP2,     IM2 (dBc) = −(IIP2 − P_in)
 *   output-referred: OIPn = IIPn + G, the same dBc.
 * Two-tone test (inverse): IIP3 = P_in − IM3(dBc)/2 = P_in + ΔIM/2.
 * Spurious-free dynamic range against an input-referred noise floor N (Pozar §10.2):
 *   SFDR₃ = (2/3)(IIP3 − N),  SFDR₂ = (1/2)(IIP2 − N),  N = −174 dBm/Hz + NF + 10·log₁₀B (T₀ = 290 K).
 * 1 dB compression estimate from the same cubic series: A²₁dB/A²_IP3 = 0.1087 → P_1dB ≈ IIP3 − 9.64 dB (Razavi §2.2);
 *   labelled an estimate, since real devices compress through higher-order terms (typically 10–15 dB below IIP3).
 */

/** kT₀ in dBm/Hz at T₀ = 290 K: 10·log₁₀(1.380649e-23 · 290 / 1e-3). */
export const KT0_DBM = 10 * Math.log10((1.380649e-23 * 290) / 1e-3);

/** 20·log₁₀(1/2): second harmonic relative to IM2. */
export const HD2_REL = 20 * Math.log10(0.5);
/** 20·log₁₀(1/3): third harmonic relative to IM3. */
export const HD3_REL = 20 * Math.log10(1 / 3);
/** P_1dB (input) relative to IIP3 for a pure cubic: 10·log₁₀((1 − 10^(−1/20))) — see header. */
export const P1DB_REL = 10 * Math.log10(1 - 10 ** (-1 / 20));

export const im3In = (p: number, iip3: number): number => 3 * p - 2 * iip3;
export const im2In = (p: number, iip2: number): number => 2 * p - iip2;
export const im3Dbc = (p: number, iip3: number): number => -2 * (iip3 - p);
export const iip3FromTest = (p: number, dbc: number): number => p - dbc / 2;
export const pinForIm3 = (iip3: number, dbc: number): number => iip3 + dbc / 2;
export const sfdr3 = (iip3: number, n: number): number => (2 / 3) * (iip3 - n);
export const sfdr2 = (iip2: number, n: number): number => (iip2 - n) / 2;
export const noiseFloor = (nf: number, bw: number): number => KT0_DBM + nf + 10 * Math.log10(bw);

export type ProductKind = 'tone' | 'im2' | 'hd2' | 'im3' | 'im3sum' | 'hd3';

export interface Product {
  name: string;
  order: 1 | 2 | 3;
  kind: ProductKind;
  /** |m·f₁ + n·f₂| */
  f: number;
  /** level relative to one tone at the same port, dB */
  dbc: number;
}

/** All products up to third order with their levels relative to one tone. dbc2 is null when IP2 is not used. */
export function products(f1: number, f2: number, dbc3: number, dbc2: number | null): Product[] {
  const out: Product[] = [
    { name: 'f₁', order: 1, kind: 'tone', f: f1, dbc: 0 },
    { name: 'f₂', order: 1, kind: 'tone', f: f2, dbc: 0 },
    { name: '2f₁−f₂', order: 3, kind: 'im3', f: Math.abs(2 * f1 - f2), dbc: dbc3 },
    { name: '2f₂−f₁', order: 3, kind: 'im3', f: Math.abs(2 * f2 - f1), dbc: dbc3 },
    { name: '2f₁+f₂', order: 3, kind: 'im3sum', f: 2 * f1 + f2, dbc: dbc3 },
    { name: '2f₂+f₁', order: 3, kind: 'im3sum', f: 2 * f2 + f1, dbc: dbc3 },
    { name: '3f₁', order: 3, kind: 'hd3', f: 3 * f1, dbc: dbc3 + HD3_REL },
    { name: '3f₂', order: 3, kind: 'hd3', f: 3 * f2, dbc: dbc3 + HD3_REL },
  ];
  if (dbc2 != null) {
    out.push(
      { name: 'f₂−f₁', order: 2, kind: 'im2', f: Math.abs(f2 - f1), dbc: dbc2 },
      { name: 'f₁+f₂', order: 2, kind: 'im2', f: f1 + f2, dbc: dbc2 },
      { name: '2f₁', order: 2, kind: 'hd2', f: 2 * f1, dbc: dbc2 + HD2_REL },
      { name: '2f₂', order: 2, kind: 'hd2', f: 2 * f2, dbc: dbc2 + HD2_REL },
    );
  }
  return out.sort((a, b) => a.f - b.f);
}
