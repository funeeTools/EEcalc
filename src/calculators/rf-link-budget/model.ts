/**
 * Radio link budget from transmitter to receiver (pure functions, dB / dBm and SI in, dB / dBm out).
 *
 * Path loss (one of three):
 *  - Free space, Friis / ITU-R P.525-4: L = 20 log₁₀(4πd/λ) (imported from the free-space path-loss page).
 *  - Log-distance: L(d) = L_fs(d₀) + 10 n log₁₀(d/d₀) for d ≥ d₀, free space below d₀
 *    (T. S. Rappaport, Wireless Communications, 2nd ed., §4.9.1 eq. 4.68; the reference distance d₀ must be
 *    in the far field and the loss at d₀ is the free-space value, eq. 4.69).
 *  - Plane earth (two-ray, ground reflection, grazing incidence, reflection coefficient −1):
 *    L = 40 log₁₀ d − 20 log₁₀(h_t h_r) for d ≫ √(h_t h_r) (Rappaport §4.6 eq. 4.52; J. D. Parsons, The Mobile
 *    Radio Propagation Channel, 2nd ed., §2.4). It equals free space at the crossover d_c = 4π h_t h_r / λ;
 *    free space is used closer than that, the plane-earth law beyond it.
 *
 * Noise: N = k T₀ B F with T₀ = 290 K (IEEE noise-figure definition; H. T. Friis, Proc. IRE 32, 1944), i.e.
 * −173.98 dBm/Hz + 10 log₁₀ B + NF. Sensitivity = N + SNR_req. Link margin = P_r − sensitivity.
 */

import { C0, fsplDb } from '@/calculators/free-space-path-loss/model';
import { K_B, T0 } from '@/calculators/nf-cascade/def';

export type PathModel = 'fs' | 'logd' | 'tworay';

/** k·T₀ in dBm/Hz (−173.975). */
export const KT0_DBM_HZ = 10 * Math.log10(K_B * T0 * 1e3);

export interface PathParams {
  model: PathModel;
  f: number;
  /** log-distance exponent */
  n: number;
  /** log-distance reference distance (m) */
  d0: number;
  /** antenna heights above a flat ground (m), plane-earth model */
  ht: number;
  hr: number;
}

/** Distance (m) at which the plane-earth loss equals free space: 4π h_t h_r / λ. */
export const crossover = (f: number, ht: number, hr: number) => (4 * Math.PI * ht * hr * f) / C0;

/** Plane-earth (two-ray asymptote) loss in dB. */
export const planeEarthDb = (d: number, ht: number, hr: number) => 40 * Math.log10(d) - 20 * Math.log10(ht * hr);

/** Basic transmission loss (dB) over distance d (m) for the chosen model. */
export function pathLoss(d: number, p: PathParams): number {
  if (p.model === 'logd') return d < p.d0 ? fsplDb(d, p.f) : fsplDb(p.d0, p.f) + 10 * p.n * Math.log10(d / p.d0);
  if (p.model === 'tworay') return d < crossover(p.f, p.ht, p.hr) ? fsplDb(d, p.f) : planeEarthDb(d, p.ht, p.hr);
  return fsplDb(d, p.f);
}

export interface BudgetInputs {
  /** Transmit power (dBm) */
  pt: number;
  /** Tx cable / connector loss (dB) */
  ltx: number;
  gt: number;
  gr: number;
  lrx: number;
  /** Polarisation mismatch, body, atmospheric + rain, other (dB) */
  lpol: number;
  lbody: number;
  latm: number;
  lother: number;
  nf: number;
  /** Noise bandwidth (Hz) */
  bw: number;
  /** Required SNR at the detector (dB) */
  snrReq: number;
}

export interface Budget {
  eirp: number;
  pl: number;
  extra: number;
  /** Power at the receive antenna terminals, before the Rx cable (dBm) */
  pAnt: number;
  pr: number;
  /** k T₀ B (dBm) */
  ktb: number;
  /** Noise floor referred to the receiver input, k T₀ B F (dBm) */
  noise: number;
  snr: number;
  sens: number;
  margin: number;
}

export function budget(d: number, p: PathParams, b: BudgetInputs): Budget {
  const pl = pathLoss(d, p);
  const extra = b.lpol + b.lbody + b.latm + b.lother;
  const eirp = b.pt - b.ltx + b.gt;
  const pAnt = eirp - pl - extra + b.gr;
  const pr = pAnt - b.lrx;
  const ktb = KT0_DBM_HZ + 10 * Math.log10(b.bw);
  const noise = ktb + b.nf;
  const sens = noise + b.snrReq;
  return { eirp, pl, extra, pAnt, pr, ktb, noise, snr: pr - noise, sens, margin: pr - sens };
}
