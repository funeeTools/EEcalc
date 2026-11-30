/**
 * Twisted-pair Ethernet channel: insertion loss, delay and skew limits, and the PoE power budget. Pure functions,
 * SI in and out except where noted (insertion-loss formulas take f in MHz, as the standards write them).
 *
 * Sources:
 *  - IEEE P802.3an Draft 2.2 (2005, public draft of 802.3 clause 55, 10GBASE-T) §55.7: link-segment insertion loss
 *    IL ≤ 1.05·(1.82√f + 0.0169f + 0.25/√f) + 4·0.02√f dB, 1–500 MHz (ISO/IEC 11801 Class E extended to 500 MHz),
 *    cable loss scaling linearly with length; 570 ns maximum delay, 50 ns skew; Table 55-11 cabling and distances
 *    (Cat 6 unscreened 55 m, screened 100 m, Class F and augmented Cat 6 100 m). Checked against the draft text.
 *  - G. Zimmerman, "Link Segment Specifications", IEEE 802.3bz Task Force, May 2015: 2.5G/5GBASE-T are Class D
 *    (Cat 5e) applications; Cat 5e channel IL with length scaling
 *    IL ≤ (L/100 + 0.02)·(1.967√f + 0.023f + 0.05/√f) + n·0.04√f dB (TIA-568-C.2 Cat 5e), up to 100 MHz.
 *  - PoE: IEEE 802.3af/at/bt power levels as tabulated in TI TPS2373 / TPS23731 data sheets (PoE overview): loop
 *    resistance 20 Ω (Type 1), 12.5 Ω (Type 2, and Type 3 2-pair), 6.25 Ω (Types 3–4, 4-pair); PSE minimum output
 *    15.4 / 30 / 60 / 90 W at 44 / 50 / 50 / 52 V; PD power 13 / 25.5 / 51 / 71.3 W.
 */

export const C0 = 299_792_458;

export type App = '10base-t' | '100base-tx' | '1000base-t' | '2.5gbase-t' | '5gbase-t' | '10gbase-t';
export type Cat = 'cat5e' | 'cat6u' | 'cat6s' | 'cat6a';
export type PoeType = 't1' | 't2' | 't3' | 't4';

export interface AppInfo {
  label: string;
  /** highest frequency of the link-segment specification, Hz */
  fmax: number;
  /** cabling class whose 100 m channel is the insertion-loss limit */
  limit: 'classD' | 'clause55';
  /** supported link-segment length per category, m (0 = not supported) */
  len: Record<Cat, number>;
}

/*
 * Lengths: 100 m channel for every application on its rated cabling; 10GBASE-T per 802.3 Table 55-11. Frequencies:
 * the top of each PHY's link-segment specification (10 MHz for 10BASE-T, 100 MHz for 100/1000/2.5G, 250 MHz for 5G as
 * extended by 802.3bz, 500 MHz for 10G).
 */
export const APPS: Record<App, AppInfo> = {
  '10base-t': { label: '10BASE-T', fmax: 10e6, limit: 'classD', len: { cat5e: 100, cat6u: 100, cat6s: 100, cat6a: 100 } },
  '100base-tx': { label: '100BASE-TX', fmax: 100e6, limit: 'classD', len: { cat5e: 100, cat6u: 100, cat6s: 100, cat6a: 100 } },
  '1000base-t': { label: '1000BASE-T', fmax: 100e6, limit: 'classD', len: { cat5e: 100, cat6u: 100, cat6s: 100, cat6a: 100 } },
  '2.5gbase-t': { label: '2.5GBASE-T', fmax: 100e6, limit: 'classD', len: { cat5e: 100, cat6u: 100, cat6s: 100, cat6a: 100 } },
  '5gbase-t': { label: '5GBASE-T', fmax: 250e6, limit: 'classD', len: { cat5e: 100, cat6u: 100, cat6s: 100, cat6a: 100 } },
  '10gbase-t': { label: '10GBASE-T', fmax: 500e6, limit: 'clause55', len: { cat5e: 0, cat6u: 55, cat6s: 100, cat6a: 100 } },
};

export const CAT_LABEL: Record<Cat, string> = { cat5e: 'Cat 5e', cat6u: 'Cat 6 (unscreened)', cat6s: 'Cat 6 (screened)', cat6a: 'Cat 6A' };
/** Highest frequency each cable formula is published for (Hz). */
export const CAT_FMAX: Record<Cat, number> = { cat5e: 100e6, cat6u: 500e6, cat6s: 500e6, cat6a: 500e6 };

/** Insertion loss of a channel: L metres of cable plus n connections, f in Hz → dB. */
export function insertionLoss(cat: Cat, f: number, len: number, n: number): number {
  const m = f / 1e6;
  const r = Math.sqrt(m);
  if (cat === 'cat5e') return (len / 100 + 0.02) * (1.967 * r + 0.023 * m + 0.05 / r) + n * 0.04 * r;
  return (len / 100) * 1.05 * (1.82 * r + 0.0169 * m + 0.25 / r) + n * 0.02 * r;
}

/** The application's insertion-loss limit: its reference channel at 100 m with 4 connections. */
export const ilLimit = (app: App, f: number) => insertionLoss(APPS[app].limit === 'clause55' ? 'cat6a' : 'cat5e', f, 100, 4);

/** 802.3 clause 55.7.2.5/6 (and the same values in clauses 40 and 126). */
export const DELAY_MAX = 570e-9;
export const SKEW_MAX = 50e-9;

export interface PoeInfo {
  label: string;
  /** PSE minimum output power (W) and minimum port voltage (V) */
  ppse: number;
  vpse: number;
  /** PD power the type guarantees at the end of the 100 m channel (W); 802.3bt rounds Type 4's 71.28 W to 71.3 W */
  ppd: number;
  /** pairsets the type is specified on */
  pairs: 2 | 4;
  /** reference channel loop resistance (Ω, per pairset loop, i.e. both directions) of 100 m */
  rch: number;
}

/** Rounding slack when comparing with the guaranteed PD power (71.28 W computed vs 71.3 W quoted). */
export const PD_SLACK = 0.05;

export const POE: Record<PoeType, PoeInfo> = {
  t1: { label: 'Type 1 (802.3af)', ppse: 15.4, vpse: 44, ppd: 12.95, pairs: 2, rch: 20 },
  t2: { label: 'Type 2 (802.3at)', ppse: 30, vpse: 50, ppd: 25.5, pairs: 2, rch: 12.5 },
  t3: { label: 'Type 3 (802.3bt)', ppse: 60, vpse: 50, ppd: 51, pairs: 4, rch: 12.5 },
  t4: { label: 'Type 4 (802.3bt)', ppse: 90, vpse: 52, ppd: 71.3, pairs: 4, rch: 12.5 },
};

/**
 * DC resistance the PoE current sees. A pairset is two pairs: out on both wires of one pair (in parallel) and back on
 * both wires of the other, so its loop is 2·(r·L/2) = r·L; with four pairs two such loops share the current.
 */
export const rLoop = (rpm: number, len: number, pairs: 2 | 4) => (pairs === 4 ? (rpm * len) / 2 : rpm * len);

/** Standard sizing: the PSE delivers P_PSE at its minimum voltage, so I = P/V and the cable takes I²R. */
export function poe(ppse: number, vpse: number, r: number) {
  const i = ppse / vpse;
  const loss = i * i * r;
  return { i, loss, ppd: ppse - loss, vpd: vpse - i * r };
}

/** Longest cable (m) that still leaves `ppd` at the PD. */
export const lenForPower = (ppse: number, vpse: number, ppd: number, rpm: number, pairs: 2 | 4) => {
  const i = ppse / vpse;
  return (ppse - ppd) / (i * i) / rLoop(rpm, 1, pairs);
};

/** Longest cable (m) whose insertion loss at f stays within `il` dB (IL is linear in length). */
export function lenForIl(cat: Cat, f: number, n: number, il: number): number {
  const b = insertionLoss(cat, f, 0, n);
  const a = insertionLoss(cat, f, 1, n) - b;
  return (il - b) / a;
}

/** Wire resistance per metre at 20 °C from the AWG definition (annealed copper, ρ = 1.7241e-8 Ω·m). */
export const awgOhmPerM = (awg: number) => {
  const d = 0.127e-3 * 92 ** ((36 - awg) / 39);
  return 1.7241e-8 / ((Math.PI * d * d) / 4);
};
