/** Log-log sketch of ℒ(f) with the integrated band shaded, the profile points and the result. */

import type { CalcReport } from '@/core/calc/types';
import { Schematic } from '@/core/schematic/schematic';
import { si } from '@/core/units';
import type { PnState } from './def';
import { type PnPoint, levelAt } from './model';

export function profileSketch(s: PnState, r: CalcReport): SVGSVGElement | null {
  const W = 440;
  const H = 238;
  const sch = new Schematic(W, H);
  // numbers in the drawing use a real minus sign
  const txt = (x: number, y: number, t: string, cls?: string, anchor?: 'start' | 'middle' | 'end') => sch.text(x, y, t.replace(/-(?=\d)/g, '−'), cls, anchor);
  const det = r.ok ? (r.details as { points: PnPoint[]; jitter: number; aDb: number; phi: number }) : null;
  const pts: PnPoint[] = det?.points ?? (s.profile === 'flat' ? [{ f: s.fa, l: s.flat }] : [...(s.points ?? [])].filter((p) => p.f > 0 && Number.isFinite(p.l)).sort((a, b) => a.f - b.f));
  if (!pts.length || !(s.fa > 0) || !(s.fb > s.fa)) return null;
  const x0 = 58;
  const x1 = 420;
  const y0 = 42;
  const y1 = 170;
  const lo = Math.min(s.fa, pts[0].f) / 2;
  const hi = Math.max(s.fb, pts[pts.length - 1].f) * 2;
  const n = 120;
  const fs = Array.from({ length: n + 1 }, (_, i) => lo * (hi / lo) ** (i / n));
  const ls = fs.map((f) => levelAt(pts, f));
  const lMax = Math.ceil((Math.max(...ls) + 5) / 10) * 10;
  const lMin = Math.min(Math.floor((Math.min(...ls) - 5) / 10) * 10, lMax - 20);
  const X = (f: number) => x0 + ((Math.log10(f) - Math.log10(lo)) / (Math.log10(hi) - Math.log10(lo))) * (x1 - x0);
  const Y = (l: number) => y0 + ((lMax - l) / (lMax - lMin)) * (y1 - y0);

  // shaded band: under the curve from f_a to f_b
  const band = fs.filter((f) => f > s.fa && f < s.fb);
  const poly = [s.fa, ...band, ...pts.map((p) => p.f).filter((f) => f > s.fa && f < s.fb), s.fb].sort((a, b) => a - b);
  const d = `M ${X(s.fa)} ${y1} ` + poly.map((f) => `L ${X(f).toFixed(1)} ${Y(levelAt(pts, f)).toFixed(1)}`).join(' ') + ` L ${X(s.fb)} ${y1} Z`;
  sch.shape('path', { d, class: 'xs-cool' }, 'back');
  // axes
  sch.wire([[x0, y0 - 4], [x0, y1], [x1, y1]]);
  const dLo = Math.ceil(Math.log10(lo));
  const dHi = Math.floor(Math.log10(hi));
  const step = dHi - dLo > 7 ? 2 : 1;
  for (let k = dLo; k <= dHi; k += step) {
    const x = X(10 ** k);
    sch.shape('line', { x1: x, y1: y1, x2: x, y2: y1 + 4, class: 'sch-dim' });
    txt(x, y1 + 16, si(10 ** k, 'Hz', 3).replace(' ', ''), 'sch-hint');
  }
  txt(x0 - 6, Y(lMax) + 4, `${lMax}`, 'sch-hint', 'end');
  txt(x0 - 6, Y(lMin) + 4, `${lMin}`, 'sch-hint', 'end');
  txt(16, 16, 'ℒ(f), dBc/Hz · integrated band shaded', 'sch-caption', 'start');
  // curve and points
  sch.wire(fs.map((f, i) => [X(f), Y(ls[i])] as [number, number]));
  if (s.profile === 'points') for (const p of pts) sch.dot(X(p.f), Y(p.l));
  // band edges
  for (const [f, name] of [[s.fa, 'f_a'], [s.fb, 'f_b']] as const) {
    sch.shape('line', { x1: X(f), y1: y0 - 4, x2: X(f), y2: y1, class: 'sch-dim', 'stroke-dasharray': '4 3' }, 'back');
    txt(X(f), y0 - 8, name, 'sch-label');
  }
  // result
  const solvedTone = r.ok ? 'solved' : 'hl';
  const jTxt = s.solveFor === 'jitter' ? `σ_t = ${det ? si(det.jitter, 's', 4) : '—'}` : `ℒ_0 = ${det ? s.flat.toFixed(1) + ' dBc/Hz' : '—'}`;
  txt(16, 228, jTxt, `sch-label ${solvedTone}`, 'start');
  if (det) txt(W - 16, 228, `A = ${det.aDb.toFixed(1)} dBc · σ_φ = ${((det.phi * 180) / Math.PI).toPrecision(3)}°`, 'sch-value', 'end');
  txt(16, 208, `f₀ = ${si(s.f0, 'Hz', 4)} · band ${si(s.fa, 'Hz', 3)} – ${si(s.fb, 'Hz', 3)}`, 'sch-value', 'start');
  return sch.svg();
}
