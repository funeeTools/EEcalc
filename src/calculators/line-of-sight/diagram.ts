/**
 * Line-of-sight sketch: the curved (effective) earth between the two antennas, each antenna's tangent ray
 * to its radio horizon, and the direct ray. Drawn in the parabolic earth approximation (ground height
 * −u²/2a_e about mid-path), in which the tangent from height h touches √(2a_e h) away — the same geometry
 * as the results. Heights and distances use separate scales (the earth curvature is exaggerated).
 */

import type { CalcReport } from '@/core/calc/types';
import { Schematic } from '@/core/schematic/schematic';
import type { LosState } from './def';
import { fmtDist, fmtH } from './def';
import { effRadius } from './model';

const W = 460;
const H = 266;

export function losDiagram(s: LosState, r: CalcReport): SVGSVGElement | null {
  if (!(s.d > 0) || !(s.k > 0) || !Number.isFinite(s.h1) || !Number.isFinite(s.h2)) return null;
  const sch = new Schematic(W, H);
  const failed = !r.ok;
  const tone = (k: string) => (k === s.solveFor ? (failed ? 'hl' : 'solved') : '');
  const shown = (k: string, v: string) => (k === s.solveFor && failed ? '—' : v);
  const h1 = Math.max(0, s.h1);
  const h2 = Math.max(0, s.h2);
  const ae = effRadius(s.k);
  const c = s.d / 2;
  const ground = (x: number) => -((x - c) ** 2) / (2 * ae);
  const t1 = Math.sqrt(2 * ae * h1);
  const t2 = s.d - Math.sqrt(2 * ae * h2);
  const lo = Math.max(Math.min(0, t2), -0.35 * s.d);
  const hi = Math.min(Math.max(s.d, t1), 1.35 * s.d);
  const X0 = 40;
  const X1 = W - 40;
  const px = (x: number) => X0 + ((x - lo) / (hi - lo || 1)) * (X1 - X0);
  const top1 = ground(0) + h1;
  const top2 = ground(s.d) + h2;
  const yHi = Math.max(top1, top2, ground(Math.min(Math.max(c, lo), hi)));
  const yLo = Math.min(ground(lo), ground(hi));
  const Y0 = 54;
  const Y1 = 166;
  const py = (y: number) => Y1 - ((y - yLo) / (yHi - yLo || 1)) * (Y1 - Y0);

  // ── earth
  const n = 60;
  const pts: string[] = [];
  for (let i = 0; i <= n; i++) {
    const X = (W * i) / n;
    const x = lo + ((X - X0) / (X1 - X0)) * (hi - lo);
    pts.push(`${X.toFixed(1)},${Math.min(py(ground(x)), 175).toFixed(1)}`);
  }
  sch.shape('polygon', { points: `0,176 ${pts.join(' ')} ${W},176`, class: 'xs-sub' }, 'back');

  // ── rays: tangents to the horizon (clipped at the drawing edge), and the direct ray
  const within = r.ok && r.results.find((x) => x.key === 'within')?.value === 'yes';
  const ray = (x0: number, y0: number, xt: number, edge: number): [number, number, boolean] => {
    if ((xt - edge) * (xt - x0) <= 0) return [xt, ground(xt), false];
    const yt = ground(xt);
    const y = y0 + ((yt - y0) * (edge - x0)) / (xt - x0);
    return [edge, y, true];
  };
  const [e1x, e1y, cut1] = ray(0, top1, t1, hi);
  const [e2x, e2y, cut2] = ray(s.d, top2, t2, lo);
  if (h1 > 0) sch.shape('line', { x1: px(0), y1: py(top1), x2: px(e1x), y2: py(e1y), class: 'sch-arrow dashed' });
  if (h2 > 0) sch.shape('line', { x1: px(s.d), y1: py(top2), x2: px(e2x), y2: py(e2y), class: 'sch-arrow dashed' });
  if (!cut1 && h1 > 0) sch.dot(px(e1x), py(e1y), 'muted');
  if (!cut2 && h2 > 0) sch.dot(px(e2x), py(e2y), 'muted');
  sch.shape('line', { x1: px(0), y1: py(top1), x2: px(s.d), y2: py(top2), class: `sch-line ${within || failed ? '' : 'hl'}`.trim() });

  // ── masts and antennas
  for (const [x, top, key] of [[0, top1, 'h1'], [s.d, top2, 'h2']] as const) {
    const yb = py(ground(x));
    const yt = Math.min(py(top), yb - 2);
    sch.wire([[px(x), yb], [px(x), yt]], tone(key));
    sch.antenna(px(x), yt, { size: 16, tone: tone(key) });
  }
  sch.text(8, 16, `h₁ = ${shown('h1', fmtH(h1))}`, `sch-label ${tone('h1')}`.trim(), 'start');
  sch.text(W - 8, 16, `h₂ = ${shown('h2', fmtH(h2))}`, `sch-label ${tone('h2')}`.trim(), 'end');
  sch.text(W / 2, 16, `d_LOS = ${shown('dLos', fmtDist(s.dLos))}`, `sch-label ${tone('dLos')}`.trim());

  // ── distances
  const dimRow = (a: number, b: number, y: number, label: string, cls = '') => {
    for (const x of [a, b]) sch.shape('line', { x1: px(x), y1: 176, x2: px(x), y2: y + 4, class: 'sch-dim' }, 'back');
    sch.dim([px(a), y], [px(b), y], '', { tone: cls });
    const xm = Math.min(Math.max((px(a) + px(b)) / 2, 70), W - 70);
    sch.text(xm, y - 5, label, `sch-label sch-halo ${cls}`.trim());
  };
  dimRow(0, s.d, 198, `path d = ${fmtDist(s.d)}`, within || failed ? '' : 'hl');
  dimRow(0, e1x, 220, `d_h1 = ${fmtDist(t1)}${cut1 ? ' →' : ''}`);
  dimRow(e2x, s.d, 242, `${cut2 ? '← ' : ''}d_h2 = ${fmtDist(s.d - t2)}`);
  const kTxt = Math.abs(s.k - 4 / 3) < 1e-9 ? '4/3' : `${+s.k.toPrecision(3)}`;
  sch.text(W / 2, 260, `k = ${kTxt}, a_e = ${Math.round(ae / 1e3)} km · curvature exaggerated${within || failed ? '' : ' · beyond the horizon'}`, `sch-hint ${within || failed ? '' : 'hl'}`.trim());
  return sch.svg();
}
