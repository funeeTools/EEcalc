/**
 * Signal-to-noise ratio — pure model (no DOM), SI in/out (watts, volts, hertz), levels in dB.
 *
 * Power and voltage: P = V²/R across a resistance R; dBm = 10·log10(P / 1 mW).
 * Densities: a white noise of N₀ W/Hz (or e_n V/√Hz) gives N = N₀·B (or e_n²·B/R) in a noise bandwidth B.
 * Receiver noise: N = k·B·(T_s + (F − 1)·T₀), T₀ = 290 K (IEEE noise-factor definition; Pozar, *Microwave
 *   Engineering*, 4th ed., §10.2), so a source at T₀ gives the familiar kT₀B·F (−174 dBm/Hz + NF).
 * Uncorrelated noises add in power (the variance of a sum of independent variables).
 * Link metrics (Sklar, *Digital Communications*, 2nd ed., §4.3 and §9.7; Proakis & Salehi, *Digital
 *   Communications*, 5th ed., §4): C/N₀ = S/(N/B) [dB-Hz], E_b/N₀ = C/N₀ − 10·log10(R_b),
 *   E_s/N₀ = E_b/N₀ + 10·log10(k) for k bits per symbol, so SNR = E_b/N₀ + 10·log10(R_b/B).
 * Shannon capacity C = B·log2(1 + SNR); E_b/N₀ cannot fall below ln 2 (−1.59 dB) for reliable transmission.
 * ENOB equivalent of an SNR: (SNR − 1.76 dB)/6.02 dB (W. Kester, ADI MT-003; see signal/adc-snr).
 */

export const K_B = 1.380649e-23; // J/K (exact, SI 2019)
export const T0 = 290; // K, standard noise temperature
export const DB_PER_BIT = 20 * Math.log10(2);
export const DB_1P5 = 10 * Math.log10(1.5);

export type NoiseForm = 'dbm' | 'v' | 'dbmhz' | 'vhz' | 'nf';

export const dbmToW = (d: number) => 1e-3 * 10 ** (d / 10);
export const wToDbm = (p: number) => 10 * Math.log10(p / 1e-3);
export const db = (x: number) => 10 * Math.log10(x);

/** One noise contribution in one of its forms, in W within the noise bandwidth B. */
export interface NoiseValue {
  form: NoiseForm;
  /** dBm in B */
  p?: number;
  /** V rms in B */
  v?: number;
  /** dBm/Hz */
  d?: number;
  /** V/√Hz */
  e?: number;
  /** noise figure, dB, and source temperature, K (form 'nf') */
  nf?: number;
  ts?: number;
}

export function noisePower(n: NoiseValue, bw: number, r: number): number {
  switch (n.form) {
    case 'dbm':
      return dbmToW(n.p!);
    case 'v':
      return (n.v! * n.v!) / r;
    case 'dbmhz':
      return dbmToW(n.d!) * bw;
    case 'vhz':
      return (n.e! * n.e! * bw) / r;
    case 'nf':
      return K_B * bw * (n.ts! + (10 ** (n.nf! / 10) - 1) * T0);
  }
}

/** True when the power of this form grows with the bandwidth (a density or a receiver noise figure). */
export const scalesWithB = (f: NoiseForm) => f === 'dbmhz' || f === 'vhz' || f === 'nf';

/** Every form of a noise power P (W) in bandwidth B across R; nf is null when P is below the source noise k·T_s·B. */
export function noiseForms(p: number, bw: number, r: number, ts: number) {
  const f = 1 + (p / (K_B * bw) - ts) / T0;
  return { p: wToDbm(p), v: Math.sqrt(p * r), d: wToDbm(p / bw), e: Math.sqrt((p * r) / bw), nf: f >= 1 ? db(f) : null };
}

export interface LinkMetrics {
  snr: number;
  cn0: number;
  ebn0: number;
  esn0: number;
}

/** The four forms of the same signal-to-noise ratio (dB) for a noise bandwidth B, bit rate R_b and k bits/symbol. */
export function metrics(snrDb: number, bw: number, rb: number, bps: number): LinkMetrics {
  const cn0 = snrDb + db(bw);
  const ebn0 = cn0 - db(rb);
  return { snr: snrDb, cn0, ebn0, esn0: ebn0 + db(bps) };
}

/** Offset (dB) from the SNR to the chosen metric: metric = SNR + offset. */
export function metricOffset(form: keyof LinkMetrics, bw: number, rb: number, bps: number): number {
  const m = metrics(0, bw, rb, bps);
  return m[form];
}

export const enobOf = (snrDb: number) => (snrDb - DB_1P5) / DB_PER_BIT;
export const shannon = (snrDb: number, bw: number) => bw * Math.log2(1 + 10 ** (snrDb / 10));
