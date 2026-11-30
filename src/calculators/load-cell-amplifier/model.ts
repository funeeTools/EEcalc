/**
 * Load-cell signal chain: rated output → full-scale signal → in-amp gain → ADC, with noise-free resolution.
 *
 * - Full-scale output V_FS = C·E (C = rated output in V/V, E = excitation), proportional to load.
 * - In-amp presets: gain equations and input noise from the TI data sheets (INA128/INA129 SBOS051,
 *   INA125 SBOS060, INA333 SBOS445) and the HX711 data sheet (Avia Semiconductor).
 * - Input noise: white density e_n plus 1/f noise. The 1/f coefficient K (V²) is fitted to the data
 *   sheet’s 0.1–10 Hz peak-to-peak figure using the 6.6 peak-to-peak/rms factor (Analog Devices MT-048,
 *   “Op amp noise relationships”): (V_pp/6.6)² = K·ln(10/0.1) + e_n²·9.9 Hz.
 *   Over a noise band f_L…f_H: σ² = K·ln(f_H/f_L) + e_n²(f_H − f_L)  (MT-048 eq. for 1/f + white).
 * - Bridge thermal noise 4kTR_out·Δf (Johnson); ADC noise and quantisation (LSB/√12) referred back ÷ G.
 * - Noise-free counts = V_FS/(6.6σ), the usual sigma-delta data-sheet definition (peak-to-peak = 6.6 σ).
 * - Scale: n = Max/e and the accuracy-class limits of OIML R 76-1:2006 Table 3; signal per interval
 *   Δu = V_FS/n (R 76-1 C.1.5).
 */

export const K_B = 1.380649e-23;
export const T_REF = 298.15;
export const PP_RMS = 6.6;
export const LN100 = Math.log(100);

export type AmpKey = 'generic' | 'ina128' | 'ina129' | 'ina125' | 'ina333' | 'hx711';

export interface AmpPreset {
  label: string;
  /** Gain equation G = a + b/R_G (null for a PGA with fixed gains) */
  a?: number;
  b?: number;
  /** Fixed PGA gains */
  gains?: number[];
  /** Input voltage noise density (V/√Hz) and 0.1–10 Hz peak-to-peak noise (V) */
  en: number;
  vpp: number;
  /** HX711: total input noise is specified directly (V rms, at gain 128, 10 SPS) */
  totalRms?: number;
  source: string;
}

export const AMPS: Record<AmpKey, AmpPreset> = {
  generic: { label: 'Generic in-amp', en: 10e-9, vpp: 0.3e-6, source: 'your values' },
  ina128: { label: 'INA128', a: 1, b: 50e3, en: 8e-9, vpp: 0.2e-6, source: 'TI SBOS051: G = 1 + 50 kΩ/R_G; 8 nV/√Hz at 1 kHz, 0.2 µV p-p 0.1–10 Hz (G = 1000)' },
  ina129: { label: 'INA129', a: 1, b: 49.4e3, en: 8e-9, vpp: 0.2e-6, source: 'TI SBOS051: G = 1 + 49.4 kΩ/R_G (AD620-compatible); noise as INA128' },
  ina125: { label: 'INA125', a: 4, b: 60e3, en: 38e-9, vpp: 0.8e-6, source: 'TI SBOS060: G = 4 + 60 kΩ/R_G; 38 nV/√Hz at 1 kHz, 0.8 µV p-p 0.1–10 Hz' },
  ina333: { label: 'INA333', a: 1, b: 100e3, en: 50e-9, vpp: 1e-6, source: 'TI SBOS445: G = 1 + 100 kΩ/R_G; 50 nV/√Hz (zero-drift, no 1/f), 1 µV p-p 0.1–10 Hz (G = 100)' },
  hx711: { label: 'HX711', gains: [32, 64, 128], en: 0, vpp: 0, totalRms: 50e-9, source: 'HX711 data sheet: PGA 32/64/128, input range ±0.5·AVDD/G, 50 nV rms input noise at gain 128, 10 SPS' },
};

/** 1/f coefficient K (V²) from e_n and the 0.1–10 Hz peak-to-peak noise; 0 when the white noise already explains it. */
export function flickerK(en: number, vpp: number): number {
  return Math.max(0, ((vpp / PP_RMS) ** 2 - en * en * 9.9) / LN100);
}

/** 1/f corner frequency (Hz): where the 1/f density equals the white density. */
export const cornerHz = (en: number, k: number): number => (en > 0 ? k / (en * en) : Infinity);

export interface NoiseParts {
  white: number;
  flicker: number;
  bridge: number;
  adc: number;
  total: number;
}

/** Input-referred rms noise contributions over f_L…f_H. adcRms is at the ADC input (V rms), lsb the ADC step. */
export function noise(en: number, k: number, fL: number, fH: number, rOut: number, gain: number, adcRms: number, lsb: number): NoiseParts {
  const bw = fH - fL;
  const white = Math.sqrt(en * en * bw);
  const flicker = Math.sqrt(k * Math.log(fH / fL));
  const bridge = Math.sqrt(4 * K_B * T_REF * rOut * bw);
  const adc = Math.sqrt(adcRms * adcRms + (lsb * lsb) / 12) / gain;
  return { white, flicker, bridge, adc, total: Math.sqrt(white ** 2 + flicker ** 2 + bridge ** 2 + adc ** 2) };
}

/** R_G for gain G on a resistor-set in-amp (null if G ≤ a). */
export const rgFor = (p: AmpPreset, g: number): number | null => (p.b != null && p.a != null && g > p.a ? p.b / (g - p.a) : null);
export const gainFor = (p: AmpPreset, rg: number): number => (p.a ?? 1) + (p.b ?? 0) / rg;

// ── OIML R 76-1:2006 Table 3: accuracy classes (e in grams) ─────────────────────────────────────────
export interface ClassRow {
  cls: 'I' | 'II' | 'III' | 'IIII';
  eMin: number;
  eMax: number;
  nMin: number;
  nMax: number;
}
export const R76_TABLE3: ClassRow[] = [
  { cls: 'I', eMin: 0.001, eMax: Infinity, nMin: 50000, nMax: Infinity },
  { cls: 'II', eMin: 0.001, eMax: 0.05, nMin: 100, nMax: 100000 },
  { cls: 'II', eMin: 0.1, eMax: Infinity, nMin: 5000, nMax: 100000 },
  { cls: 'III', eMin: 0.1, eMax: 2, nMin: 100, nMax: 10000 },
  { cls: 'III', eMin: 5, eMax: Infinity, nMin: 500, nMax: 10000 },
  { cls: 'IIII', eMin: 5, eMax: Infinity, nMin: 100, nMax: 1000 },
];

/** Accuracy classes whose Table 3 row admits this e (grams) and n. */
export function classesFor(eGram: number, n: number): string[] {
  const tol = 1e-9;
  const out = R76_TABLE3.filter((r) => eGram >= r.eMin * (1 - tol) && eGram <= r.eMax * (1 + tol) && n >= r.nMin * (1 - tol) && n <= r.nMax * (1 + tol)).map((r) => r.cls);
  return [...new Set(out)];
}
