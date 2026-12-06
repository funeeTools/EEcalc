/**
 * Accuracy bands (model − field solver, %) shown on the Zdiff and Z_cm cards. Measured by the builder with a 2-D
 * finite-volume Laplace solver (graded mesh, Richardson-extrapolated; checked against Cohn’s exact stripline and
 * the thin-wire limits to 0.1 %) over the regions named below, widened to cover earlier independent measurements of
 * the same stripline models, and checked again on the reviewer's independent solver (70 embedded, 62 broadside
 * cross-sections, 2026-12-05); see NOTES.md. Each band is the measured range rounded outward.
 */

import type { DiffState, Pair } from './def';

export type Range = [number, number];

export interface Band {
  zd: Range;
  zc: Range;
  /** "−0.5…+1.2 %" */
  text: (b: Range) => string;
}

const fmt = (x: number) => `${x > 0 ? '+' : x < 0 ? '−' : '±'}${Math.abs(x).toFixed(1)}`;
const text = (b: Range) => (b[0] === -b[1] ? `±${Math.abs(b[1]).toFixed(1)} %` : `${fmt(b[0])}…${fmt(b[1])} %`);

/** Bands by region; see NOTES.md for the sample counts. */
export const BANDS = {
  msThin: { zd: [-0.6, 0.6], zc: [-0.6, 0.6] } as { zd: Range; zc: Range },
  msThick: { zd: [-1, 2], zc: [-4, 0.5] } as { zd: Range; zc: Range },
  ems: { zd: [-3.5, 5.5], zc: [-6, 7] } as { zd: Range; zc: Range },
  emsNarrow: { zd: [-3.5, 10], zc: [-9, 5] } as { zd: Range; zc: Range },
  ssThin: { zd: [-0.1, 0.1], zc: [-0.1, 0.1] } as { zd: Range; zc: Range },
  ssWide: { lt5: { zd: [-2, 3.5], zc: [-3.5, 0.5] }, lt8: { zd: [-1, 4], zc: [-1.5, 0.5] }, ge8: { zd: [-1, 2], zc: [-1, 0.5] } } as Record<string, { zd: Range; zc: Range }>,
  ssNarrow: { lt5: { zd: [-1, 4.5], zc: [-11, 0.5] }, lt8: { zd: [-0.5, 6.5], zc: [-3.5, 0.5] }, ge8: { zd: [-0.5, 3.5], zc: [-2.5, 0.5] } } as Record<string, { zd: Range; zc: Range }>,
  oss: { r2: { zd: [0, 3], zc: [-3, 0] }, r3: { zd: [0, 3.5], zc: [-5, 0] }, r5: { zd: [0, 9], zc: [-4.5, 0] }, far: { zd: [0, 11], zc: [-4.5, 0] } } as Record<string, { zd: Range; zc: Range }>,
  bc: { thin: { zd: [-0.1, 0.1], zc: [-0.1, 0.1] }, wide: { zd: [-0.5, 0.5], zc: [-1.5, 0.1] }, mid: { zd: [-0.5, 1], zc: [-2.5, 0.1] }, narrow: { zd: [-1, 2], zc: [-6, 0] }, veryNarrow: { zd: [-1, 1], zc: [-25, 0] } } as Record<string, { zd: Range; zc: Range }>,
};

export function bandOf(s: DiffState, p: Pair): Band {
  const mk = (b: { zd: Range; zc: Range }): Band => ({ zd: b.zd, zc: b.zc, text });
  void p;
  switch (s.topology) {
    case 'ms':
      return mk(s.t > 0 ? BANDS.msThick : BANDS.msThin);
    case 'ems':
      if (s.t === 0 && s.hc === 0 && s.erc === 1) return mk(BANDS.msThin);
      return mk(s.w / s.h < 0.5 ? BANDS.emsNarrow : BANDS.ems);
    case 'ss': {
      if (!(s.t > 0)) return mk(BANDS.ssThin);
      const set = s.w / (s.b - s.t) < 0.35 ? BANDS.ssNarrow : BANDS.ssWide;
      return mk(s.s < 5 * s.t ? set.lt5 : s.s < 8 * s.t ? set.lt8 : set.ge8);
    }
    case 'oss': {
      const r = Math.max(s.h1, s.h2) / Math.min(s.h1, s.h2);
      if (r <= 1 + 1e-9) return bandOf({ ...s, topology: 'ss', b: s.h1 + s.h2 + s.t }, p);
      return mk(r <= 2 ? BANDS.oss.r2 : r <= 3 ? BANDS.oss.r3 : r <= 5 ? BANDS.oss.r5 : BANDS.oss.far);
    }
    case 'bc': {
      if (!(s.t > 0) && s.w >= s.s) return mk(BANDS.bc.thin);
      return mk(s.w >= s.s ? BANDS.bc.wide : s.w >= s.s / 2 ? BANDS.bc.mid : s.w >= s.s / 4 ? BANDS.bc.narrow : BANDS.bc.veryNarrow);
    }
  }
}
