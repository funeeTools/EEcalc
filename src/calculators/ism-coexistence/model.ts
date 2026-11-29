/**
 * 2.4 GHz ISM coexistence — channel plans and transmit masks (pure, frequencies in MHz).
 *
 * Sources (checked against the documents, 2026-11-29):
 *  - IEEE Std 802.15.4-2006, §6.1.2.1: Fc = 2405 + 5(k − 11) MHz, k = 11…26; §6.5.3.1 Table 25: relative limit
 *    −20 dB and absolute −30 dBm for |f − fc| > 3.5 MHz. Annex E (coexistence), Figure E.1: IEEE 802.11b
 *    non-overlapping channels 1/6/11 (2412/2437/2462 MHz) and 1/7/13 (2412/2442/2472 MHz), 22 MHz wide;
 *    Table E.1: the 802.11b (DSSS) mask −30 dBr for 11 < |f − fc| < 22 MHz, −50 dBr beyond 22 MHz;
 *    E.4.1.4: receiver bandwidths 22 MHz (802.11b), 1 MHz (802.15.1), 2 MHz (802.15.4).
 *  - Bluetooth Core Specification 5.4, Vol 2 Part A §2 Table 2.1: BR/EDR f = 2402 + k MHz, k = 0…78, band
 *    2400–2483.5 MHz; §3.1.2.1 Table 3.2: −20 dBc at ±500 kHz, −20 dBm at |M − N| = 2, −40 dBm at ≥ 3.
 *    Vol 6 Part A §2: LE uses 40 RF channels at 2 MHz spacing, 2402…2480 MHz; §3.2.2 Table 3.2 (LE 1M):
 *    −20 dBm at 2 MHz, −30 dBm at ≥ 3 MHz. Vol 6 Part B §1.4.1 Table 1.3: channel index 37 = 2402 MHz,
 *    0…10 = 2404…2424, 38 = 2426, 11…36 = 2428…2478, 39 = 2480 MHz (primary advertising 37/38/39).
 *  - IEEE 802.11 2.4 GHz channels: Fc = 2407 + 5n MHz, n = 1…13 (consistent with every 802.11b centre
 *    frequency in 802.15.4-2006 Fig. E.1); channel 14 = 2484 MHz (DSSS only) is from secondary sources.
 *    OFDM 20 MHz mask (0 dBr to ±9 MHz, −20 dBr at ±11, −28 dBr at ±20, −40 dBr at ±30 MHz) and the HT/HE
 *    40 MHz mask (±19, ±21, ±40, ±60 MHz) are the IEEE 802.11 OFDM (clause 17) and HT (clause 19) transmit
 *    masks from secondary sources; the 0 dBr width and the −20/−28 dBr points of the 20 MHz mask are confirmed by
 *    an IEEE 802.11 working-group text. The floor is −40 dBr for 802.11g and −45 dBr for 802.11n/ax (HT/HE 20 and
 *    40 MHz; the standard also allows max(−45 dBr, −53 dBm/MHz), not modelled) — per a reviewer, not checked against
 *    the standard (see NOTES.md).
 */

export type WifiWidth = 'dsss' | 'g20' | 'ofdm20' | 'ht40p' | 'ht40m';

export const BAND = { lo: 2400, hi: 2483.5 };

/** Centre frequency of 2.4 GHz Wi-Fi channel n (1…14). */
export const wifiFc = (n: number): number => (n === 14 ? 2484 : 2407 + 5 * n);

/** Centre and occupied width of a Wi-Fi transmission on primary channel n. */
export function wifiSignal(n: number, w: WifiWidth): { fc: number; width: number } {
  const f = wifiFc(n);
  if (w === 'dsss') return { fc: f, width: 22 };
  // OFDM: the occupied band is the 0 dBr part of the mask (18 MHz of a 20 MHz channel, 38 MHz of 40 MHz)
  if (w === 'ofdm20' || w === 'g20') return { fc: f, width: 18 };
  return { fc: w === 'ht40p' ? f + 10 : f - 10, width: 38 };
}

/** 802.15.4 (2450 MHz O-QPSK) channel centre, k = 11…26. */
export const zbFc = (k: number): number => 2405 + 5 * (k - 11);
/** BR/EDR channel centre, k = 0…78. */
export const btFc = (k: number): number => 2402 + k;
/** LE RF channel of a channel index (Core 5.4 Vol 6 Part B Table 1.3). */
export function bleFc(idx: number): number {
  if (idx === 37) return 2402;
  if (idx === 38) return 2426;
  if (idx === 39) return 2480;
  return idx <= 10 ? 2404 + 2 * idx : 2428 + 2 * (idx - 11);
}

export const WIDTH = { zb: 2, ble: 2, bt: 1 } as const;

/** Piecewise-linear masks: [|Δf| MHz, dBr] corners; beyond the last corner the last level holds. */
const MASK: Record<WifiWidth | 'zb' | 'ble', [number, number][]> = {
  // DSSS: in-band, then the −30 / −50 dBr steps (Table E.1); steps at 11 and 22 MHz (1 nHz-wide ramps)
  dsss: [[0, 0], [11, 0], [11 + 1e-9, -30], [22, -30], [22 + 1e-9, -50]],
  // 802.11g (ERP-OFDM) ends at −40 dBr; 802.11n/ax 20 MHz (HT20/HE20) at −45 dBr (secondary sources)
  g20: [[0, 0], [9, 0], [11, -20], [20, -28], [30, -40]],
  ofdm20: [[0, 0], [9, 0], [11, -20], [20, -28], [30, -45]],
  ht40p: [[0, 0], [19, 0], [21, -20], [40, -28], [60, -45]],
  ht40m: [[0, 0], [19, 0], [21, -20], [40, -28], [60, -45]],
  // 802.15.4: −20 dB beyond 3.5 MHz; in between the standard sets no limit (drawn as a straight line)
  zb: [[0, 0], [1, 0], [3.5, -20]],
  // LE 1M absolute adjacent-channel limits, shown relative to a 0 dBm transmitter (Classic is drawn as one envelope)
  ble: [[0, 0], [1, 0], [2, -20], [3, -30]],
};

export function maskDb(kind: keyof typeof MASK, df: number): number {
  const m = MASK[kind];
  const x = Math.abs(df);
  if (x <= m[0][0]) return m[0][1];
  for (let i = 1; i < m.length; i++) {
    if (x <= m[i][0]) {
      const [x0, y0] = m[i - 1];
      const [x1, y1] = m[i];
      return y0 + ((y1 - y0) * (x - x0)) / (x1 - x0);
    }
  }
  return m[m.length - 1][1];
}

export interface Signal {
  /** e.g. 'Wi-Fi 6', '802.15.4 ch 15' */
  name: string;
  sys: 'wifi' | 'zb' | 'ble' | 'bt';
  mask: keyof typeof MASK;
  fc: number;
  width: number;
}

/** Guard between the occupied bands of two signals (MHz): negative = they overlap. */
export const guard = (a: { fc: number; width: number }, b: { fc: number; width: number }): number => Math.abs(a.fc - b.fc) - (a.width + b.width) / 2;

/**
 * Highest level of interferer i’s mask (dBr) inside victim v’s occupied band: the mask at the victim-band
 * point nearest the interferer’s centre.
 */
export function maskAtVictim(i: Signal, v: { fc: number; width: number }): number {
  // the victim band is taken as open: a mask step exactly at its edge (the 802.11b step at 11 MHz) does not count
  const d = Math.max(0, Math.abs(v.fc - i.fc) - v.width / 2) + 1e-6;
  return maskDb(i.mask, d);
}

/** Corner points of a signal’s mask for plotting (dBr vs MHz), over the span the standard defines, clipped to [lo, hi]. */
export function maskTrace(s: Signal, lo: number, hi: number, floor = -60): { x: number[]; y: number[] } {
  const m = MASK[s.mask];
  const pts = new Set<number>();
  for (const [d] of m) {
    pts.add(s.fc - d);
    pts.add(s.fc + d);
  }
  const xs = [...pts].map((x) => Math.min(Math.max(x, lo), hi)).sort((a, b) => a - b);
  const uniq = xs.filter((x, i) => i === 0 || x !== xs[i - 1]);
  return { x: uniq, y: uniq.map((x) => Math.max(floor, maskDb(s.mask, x - s.fc))) };
}
