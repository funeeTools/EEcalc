/**
 * FFT bin resolution and window figures of merit — pure model (no DOM).
 *
 * Bin width Δf = f_s/N, record length T = N/f_s = 1/Δf (Harris 1978, eq. 16).
 * Windows are cosine sums w_j = Σ_k (−1)^k c_k cos(2πkj/N), j = 0…N − 1 (DFT-even form, as Harris 1978 §V and
 *   Heinzel, Rüdiger & Schilling 2002 write them). Coefficients:
 *   rectangular 1; Hann 0.5, 0.5; Hamming 0.54, 0.46; Blackman 0.42, 0.50, 0.08 (Harris §V);
 *   minimum 4-term Blackman-Harris 0.35875, 0.48829, 0.14128, 0.01168 (Harris Table; Heinzel eq. 80, verified);
 *   flat-top HFT95 1, 1.9383379, 1.3045202, 0.4028270, 0.0350665 (Heinzel eq. 166, verified).
 * Figures of merit are computed here from the coefficients, not copied from a table, using the large-N transform
 *   W(b)/N = c0·sinc(b) + Σ_{k≥1} (c_k/2)[sinc(b − k) + sinc(b + k)], b in bins, sinc x = sin(πx)/(πx):
 *   coherent gain c0/Σc_k; ENBW = (c0² + ½Σc_k²)/c0² bins (Harris eq. 11); scallop loss −20·log10|W(½)/W(0)|;
 *   worst-case processing loss = scallop loss + 10·log10(ENBW); full widths at 3.0 and 6.0 dB down (as Harris and
 *   Heinzel define them); highest sidelobe.
 *   They reproduce Heinzel Table 2 to 4 digits and Harris 1978 Table I to its 2 digits, except four cells that differ
 *   from Harris (Blackman 3/6 dB widths, Blackman-Harris 6 dB width, Hamming scallop loss): a direct finite-N DFT and
 *   Heinzel agree with this page there; the cause of the difference is not known (see NOTES.md). Sidelobe fall-off is from those tables.
 * Two equal tones are resolved when they are at least the 6 dB bandwidth apart (Harris 1978 §IV, verified).
 * FFT noise floor (Kester, ADI MT-001): the per-bin noise of a full-scale-referred spectrum lies
 *   SNR + 10·log10(N/2) below full scale for a rectangular window; a window raises it by 10·log10(ENBW).
 */

export type WinKey = 'rect' | 'hann' | 'hamming' | 'blackman' | 'bh4' | 'hft95';

export const WINDOWS: Record<WinKey, { name: string; c: number[]; falloff: number; src: string }> = {
  rect: { name: 'Rectangular', c: [1], falloff: -6, src: 'Harris 1978' },
  hann: { name: 'Hann', c: [0.5, 0.5], falloff: -18, src: 'Harris 1978' },
  hamming: { name: 'Hamming', c: [0.54, 0.46], falloff: -6, src: 'Harris 1978' },
  blackman: { name: 'Blackman', c: [0.42, 0.5, 0.08], falloff: -18, src: 'Harris 1978' },
  bh4: { name: 'Blackman-Harris 4-term', c: [0.35875, 0.48829, 0.14128, 0.01168], falloff: -6, src: 'Harris 1978' },
  hft95: { name: 'Flat-top (HFT95)', c: [1, 1.9383379, 1.3045202, 0.402827, 0.0350665], falloff: -6, src: 'Heinzel 2002' },
};

const sinc = (x: number) => (Math.abs(x) < 1e-12 ? 1 : Math.sin(Math.PI * x) / (Math.PI * x));

/** Window transform normalised to 1 at b = 0 (b in bins) */
export function kernel(c: number[], b: number): number {
  let w = c[0] * sinc(b);
  for (let k = 1; k < c.length; k++) w += (c[k] / 2) * (sinc(b - k) + sinc(b + k));
  return w / c[0];
}

export interface WinProps {
  cg: number;
  enbw: number;
  bw3: number;
  bw6: number;
  scallop: number;
  /** largest amplitude error (dB, signed) for a tone 0…½ bin off a bin centre */
  emax: number;
  wcpl: number;
  psll: number;
  psllAt: number;
  firstNull: number;
  falloff: number;
}

const cache = new Map<WinKey, WinProps>();

function bisect(f: (x: number) => number, a: number, b: number): number {
  let fa = f(a);
  for (let i = 0; i < 80; i++) {
    const m = (a + b) / 2;
    const fm = f(m);
    if (fa * fm <= 0) b = m;
    else {
      a = m;
      fa = fm;
    }
  }
  return (a + b) / 2;
}

export function windowProps(key: WinKey): WinProps {
  const hit = cache.get(key);
  if (hit) return hit;
  const { c, falloff } = WINDOWS[key];
  const g = (b: number) => kernel(c, b);
  const sum = c.reduce((a, x) => a + x, 0);
  const enbw = (c[0] ** 2 + 0.5 * c.slice(1).reduce((a, x) => a + x * x, 0)) / c[0] ** 2;
  // first zero of the main lobe
  let b = 0;
  const step = 0.005;
  while (g(b + step) > 0) b += step;
  const firstNull = bisect(g, b, b + step);
  const width = (db: number) => 2 * bisect((x) => g(x) - 10 ** (-db / 20), 0, firstNull);
  // highest sidelobe: scan past the main lobe, then refine with a golden-section search
  let best = 0;
  let at = firstNull;
  for (let x = firstNull; x < firstNull + 60; x += 0.01) {
    const v = Math.abs(g(x));
    if (v > best) {
      best = v;
      at = x;
    }
  }
  let lo = at - 0.01;
  let hi = at + 0.01;
  const gr = (Math.sqrt(5) - 1) / 2;
  for (let i = 0; i < 60; i++) {
    const m1 = hi - gr * (hi - lo);
    const m2 = lo + gr * (hi - lo);
    if (Math.abs(g(m1)) > Math.abs(g(m2))) hi = m2;
    else lo = m1;
  }
  const psllAt = (lo + hi) / 2;
  const scallop = -20 * Math.log10(Math.abs(g(0.5)));
  // largest amplitude error for a tone anywhere between two bins (a flat-top's is a small gain, not at ½ bin)
  let emax = 0;
  for (let i = 0; i <= 200; i++) {
    const e = 20 * Math.log10(Math.abs(g(i / 400)));
    if (Math.abs(e) > Math.abs(emax)) emax = e;
  }
  const p: WinProps = {
    cg: c[0] / sum,
    enbw,
    bw3: width(3),
    bw6: width(6),
    emax,
    scallop,
    wcpl: scallop + 10 * Math.log10(enbw),
    psll: 20 * Math.log10(Math.abs(g(psllAt))),
    psllAt,
    firstNull,
    falloff,
  };
  cache.set(key, p);
  return p;
}

/** The prime nearest to m (lower one on a tie) that does not divide n and stays below n/2; null if none */
export function coherentCycles(m: number, n: number): number | null {
  const isPrime = (k: number) => {
    if (k < 2) return false;
    if (k % 2 === 0) return k === 2;
    for (let d = 3; d * d <= k; d += 2) if (k % d === 0) return false;
    return true;
  };
  const ok = (k: number) => k >= 1 && k < n / 2 && isPrime(k) && n % k !== 0;
  const m0 = Math.round(m);
  for (let d = 0; d < Math.max(200, n / 2); d++) {
    if (ok(m0 - d)) return m0 - d;
    if (ok(m0 + d)) return m0 + d;
    if (m0 - d < 2 && m0 + d >= n / 2) break;
  }
  return null;
}
