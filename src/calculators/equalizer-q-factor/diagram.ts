/** Equalizer Q factor — response sketch: the bell with f₁, f₀, f₂ and the bandwidth marked, drawn from the live values. */

import type { CalcReport } from '@/core/calc/types';
import { Schematic } from '@/core/schematic/schematic';
import { si } from '@/core/units';
import type { EqState } from './def';
import { bellDb, biquadDb, peakingBiquad } from './model';

export function eqSketch(s: EqState, r: CalcReport): SVGSVGElement {
  const W = 440;
  const H = 236;
  const sch = new Schematic(W, H);
  const d = r.details as { q: number; n: number; bw: number; f1: number; f2: number } | undefined;
  if (!r.ok || !d) {
    sch.text(W / 2, H / 2, 'No band — see the error in Results', 'sch-hint');
    return sch.svg();
  }
  const { q } = d;
  const f0 = s.f0;
  const g = s.gain === 0 ? 6 : s.gain; // a flat filter is sketched as a +6 dB bell (noted below)
  // digital mode: sketch the biquad's own response and its half-gain edges (narrower than the analog bell near Nyquist)
  const de = r.details?.digitalEdges as { f1: number; f2: number } | null | undefined;
  const digital = s.realisation === 'digital';
  const bq = digital ? peakingBiquad(f0, q, g, s.fs) : null;
  const f1 = digital && de ? de.f1 : d.f1;
  const f2 = digital && de ? de.f2 : d.f2;
  const n = Math.log2(f2 / f1);
  const bwHz = f2 - f1;
  const resp = (f: number) => (bq ? (f < s.fs / 2 ? biquadDb(bq, f, s.fs) : NaN) : bellDb(f, f0, q, g));
  const xl = 40;
  const xr = W - 40;
  const halfOct = Math.max(Math.max(n, d.n) * 1.1, 0.25);
  const x = (f: number) => (xl + xr) / 2 + (Math.log2(f / f0) / halfOct) * ((xr - xl) / 2) * 0.55;
  const up = g > 0;
  const yBase = up ? 172 : 64;
  const yPeak = up ? 58 : 172;
  const y = (db: number) => yBase + (db / g) * (yPeak - yBase);
  const pts: string[] = [];
  const ptsA: string[] = [];
  for (let i = 0; i <= 160; i++) {
    const xx = xl + ((xr - xl) * i) / 160;
    const f = f0 * 2 ** ((((xx - (xl + xr) / 2) / ((xr - xl) / 2)) * halfOct) / 0.55);
    const v = resp(f);
    if (Number.isFinite(v)) pts.push(`${pts.length ? 'L' : 'M'} ${xx.toFixed(1)} ${y(v).toFixed(1)}`);
    if (bq) ptsA.push(`${i ? 'L' : 'M'} ${xx.toFixed(1)} ${y(bellDb(f, f0, q, g)).toFixed(1)}`);
  }
  if (bq) {
    sch.shape('path', { d: ptsA.join(' '), class: 'sch-dim', fill: 'none', 'stroke-dasharray': '5 4' }, 'back');
    const xN = x(s.fs / 2);
    if (xN < xr) {
      sch.shape('line', { x1: xN, y1: yPeak, x2: xN, y2: yBase, class: 'sch-dim', 'stroke-dasharray': '1 3' }, 'back');
      sch.text(xN + 3, up ? yBase - 6 : yBase + 14, 'F_s/2', 'sch-hint', 'start');
    }
  }
  // axis (0 dB) and the bell
  sch.shape('line', { x1: xl - 10, y1: yBase, x2: xr + 10, y2: yBase, class: 'sch-line' }, 'back');
  sch.text(xl - 12, yBase + 4, '0 dB', 'sch-value', 'end');
  sch.shape('path', { d: pts.join(' '), class: 'sch-line', fill: 'none', 'stroke-width': 2.4 }, 'back');
  // half-gain level and the edges
  const yh = y(g / 2);
  const x1 = x(f1);
  const x2 = x(f2);
  const x0 = x(f0);
  sch.shape('line', { x1: xl, y1: yh, x2: xr, y2: yh, class: 'sch-dim', 'stroke-dasharray': '4 3' }, 'back');
  for (const xx of [x1, x2]) sch.shape('line', { x1: xx, y1: yh, x2: xx, y2: yBase, class: 'sch-dim', 'stroke-dasharray': '3 3' }, 'back');
  sch.shape('line', { x1: x0, y1: yPeak, x2: x0, y2: yBase, class: 'sch-dim', 'stroke-dasharray': '2 3' }, 'back');
  // labels on the axis side
  const yLab = up ? yBase + 18 : yBase - 10;
  sch.text(x1 - 4, yLab, `f₁ ${si(f1, 'Hz', 3)}`, 'sch-label', 'end');
  sch.text(x2 + 4, yLab, `f₂ ${si(f2, 'Hz', 3)}`, 'sch-label', 'start');
  sch.text(x0, up ? yPeak - 10 : yPeak + 20, `f₀ ${si(f0, 'Hz', 4)} · ${s.gain === 0 ? '0 dB (flat; sketched as +6 dB)' : `${s.gain > 0 ? '+' : '−'}${+Math.abs(s.gain).toFixed(2)} dB`}`, 'sch-label', 'middle');
  // bandwidth dimension on the half-gain line
  const solvedTone = (k: 'q' | 'n' | 'bw') => (s.given !== k ? 'solved' : '');
  const yDim = up ? yBase + 40 : yBase - 32;
  sch.dim([x1, yDim], [x2, yDim], '', {});
  sch.text((x1 + x2) / 2, yDim + (up ? 16 : -8), `BW ${si(bwHz, 'Hz', 4)} = ${+n.toPrecision(4)} oct`, s.given === 'q' ? 'sch-label solved' : 'sch-label', 'middle');
  sch.text(xr + 6, yh + (up ? -6 : 14), `G/2`, 'sch-value', 'end');
  sch.text(12, up ? 22 : H - 10, `Q = f₀ / BW = ${+q.toPrecision(4)}`, `sch-label ${solvedTone('q')}`.trim(), 'start');
  if (digital) sch.text(W - 8, up ? 22 : H - 10, 'digital biquad · analog prototype dashed', 'sch-hint', 'end');
  return sch.svg();
}
