/**
 * RF link budget model: transmitter → feeder → antenna → path → antenna → feeder → receiver, in dB.
 * Pure functions, SI in (m, Hz, K), dB / dBm / dBi out.
 *
 * Sources
 *  - Free-space loss (Friis): H. T. Friis, “A Note on a Simple Transmission Formula,” Proc. IRE 34 (1946) 254–256;
 *    ITU-R P.525-4 (2019) eq. (4): L_bf = 32.45 + 20 log f[MHz] + 20 log d[km] dB, i.e. 20 log(4πd/λ).
 *  - Log-distance model: T. S. Rappaport, Wireless Communications, 2nd ed., 2002, §4.9.1 (eq. 4.68), anchored on the
 *    free-space loss at the reference distance d₀ (free space is used closer than d₀).
 *  - Plane-earth (two-ray, far) law: Rappaport §4.6 (eq. 4.52) and J. D. Parsons, The Mobile Radio Propagation
 *    Channel, 2nd ed., 2000, §2.4: L = 40 log d − 20 log(h_t h_r), valid beyond the crossover d_c = 4π h_t h_r / λ
 *    where it meets the free-space line; free space is used closer than d_c (conservative: the real two-ray loss
 *    there oscillates about free space, and between the last peak 4 h_t h_r/λ and d_c is up to 6 dB lower).
 *  - Radio horizon over a smooth earth with effective radius k·R, k = 4/3, R = 6371 km: d = √(2kRh_t) + √(2kRh_r)
 *    (ITU-R P.834 / Parsons §2.2).
 *  - Thermal noise kT₀B with T₀ = 290 K (IEEE noise-figure reference), Boltzmann k = 1.380 649 × 10⁻²³ J/K (exact,
 *    SI 2019); noise floor kT₀B·F (H. T. Friis, “Noise figures of radio receivers,” Proc. IRE 32 (1944) 419–422).
 */

export const C0 = 299_792_458;
/** Boltzmann constant, J/K (exact since the 2019 SI redefinition) */
export const K_B = 1.380649e-23;
/** IEEE reference temperature for noise figure, K */
export const T0 = 290;
/** effective earth radius for the k = 4/3 standard atmosphere, m */
export const R_EFF = (4 / 3) * 6371e3;

export type PathModel = 'fs' | 'logd' | 'pe';

const log10 = Math.log10;

/** Free-space path loss 20·log10(4πd/λ) in dB. */
export function fspl(d: number, f: number): number {
  return 20 * log10((4 * Math.PI * d * f) / C0);
}

/** Distance at which the free-space loss equals L dB. */
export function fsplDistance(L: number, f: number): number {
  return (C0 * 10 ** (L / 20)) / (4 * Math.PI * f);
}

/** Crossover distance of the plane-earth law, where it meets free space: 4π h_t h_r / λ. */
export function crossover(ht: number, hr: number, f: number): number {
  return (4 * Math.PI * ht * hr * f) / C0;
}

/** Last two-ray maximum (path difference λ/2): 4 h_t h_r / λ. */
export function lastPeak(ht: number, hr: number, f: number): number {
  return (4 * ht * hr * f) / C0;
}

export interface PathParams {
  model: PathModel;
  f: number;
  /** log-distance */
  n: number;
  d0: number;
  /** plane earth */
  ht: number;
  hr: number;
}

/** Path loss (dB) of the chosen law at distance d (monotone and continuous in d). */
export function pathLoss(d: number, p: PathParams): number {
  if (p.model === 'logd') return d <= p.d0 ? fspl(d, p.f) : fspl(p.d0, p.f) + 10 * p.n * log10(d / p.d0);
  if (p.model === 'pe') {
    const dc = crossover(p.ht, p.hr, p.f);
    return d <= dc ? fspl(d, p.f) : 40 * log10(d) - 20 * log10(p.ht * p.hr);
  }
  return fspl(d, p.f);
}

/** Exact inverse of pathLoss: the distance at which the chosen law reaches L dB. */
export function pathDistance(L: number, p: PathParams): number {
  if (p.model === 'logd') {
    const L0 = fspl(p.d0, p.f);
    return L <= L0 ? fsplDistance(L, p.f) : p.d0 * 10 ** ((L - L0) / (10 * p.n));
  }
  if (p.model === 'pe') {
    const dc = crossover(p.ht, p.hr, p.f);
    return L <= fspl(dc, p.f) ? fsplDistance(L, p.f) : 10 ** ((L + 20 * log10(p.ht * p.hr)) / 40);
  }
  return fsplDistance(L, p.f);
}

/** Radio horizon (line-of-sight limit) of two antennas over a k = 4/3 smooth earth, m. */
export function radioHorizon(ht: number, hr: number): number {
  return Math.sqrt(2 * R_EFF * ht) + Math.sqrt(2 * R_EFF * hr);
}

/** Thermal noise power kT₀B in dBm. */
export function thermalNoiseDbm(B: number): number {
  return 10 * log10(K_B * T0 * B) + 30;
}

export const dbmToW = (dbm: number) => 10 ** ((dbm - 30) / 10);

export interface BudgetIn {
  pt: number;
  ltx: number;
  gt: number;
  gr: number;
  lrx: number;
  /** polarisation, body, atmospheric/rain, other (dB) */
  lpol: number;
  lbody: number;
  latm: number;
  lo: number;
  nf: number;
  B: number;
  snrReq: number;
}

export interface Budget {
  eirp: number;
  lExtra: number;
  /** power at the receive antenna terminals (after G_r, before the Rx feeder) */
  pAnt: number;
  /** power at the receiver input */
  pr: number;
  kTB: number;
  noiseFloor: number;
  sens: number;
  snr: number;
  margin: number;
}

/** The budget for a given path loss (all dB). Margin = received power − sensitivity = SNR − required SNR. */
export function budget(x: BudgetIn, lPath: number): Budget {
  const eirp = x.pt - x.ltx + x.gt;
  const lExtra = x.lpol + x.lbody + x.latm + x.lo;
  const pAnt = eirp - lPath - lExtra + x.gr;
  const pr = pAnt - x.lrx;
  const kTB = thermalNoiseDbm(x.B);
  const noiseFloor = kTB + x.nf;
  const sens = noiseFloor + x.snrReq;
  return { eirp, lExtra, pAnt, pr, kTB, noiseFloor, sens, snr: pr - noiseFloor, margin: pr - sens };
}

/** Path loss the link can afford for a given margin: everything except the path, minus sensitivity and margin. */
export function allowedPathLoss(x: BudgetIn, margin: number): number {
  const b = budget(x, 0);
  return b.pr - b.sens - margin;
}
