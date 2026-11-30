/** Dish profile to scale: paraboloid section, focus and feed with its cosⁿ pattern, rim rays, D, F and depth. */

import type { CalcReport } from '@/core/calc/types';
import { Schematic } from '@/core/schematic/schematic';
import { si } from '@/core/units';
import type { DishState } from './def';
import { depth, theta0 } from './model';

export function dishDiagram(s: DishState, r: CalcReport): SVGSVGElement | null {
  if (!(s.diam > 0) || !(s.fd >= 0.25)) return null;
  const failed = !r.ok;
  const det = r.ok ? (r.details as { n: number | null; fe: { edgeDb: number } | null; etaT: number } | undefined) : undefined;
  const dSolved = s.solveFor === 'diam' || s.solveFor === 'diamBw';
  const tone = (on: boolean) => (on ? (failed ? 'hl' : 'solved') : '');
  const D = s.diam;
  const F = s.fd * D;
  const c = depth(D, F);
  const th0 = theta0(s.fd);

  const W = 440;
  const vx = 130;
  const k = Math.min(220 / D, 152 / Math.max(F, c));
  const R = (D / 2) * k;
  const cy = 52 + R;
  const H = cy + R + 62;
  const xRim = vx + c * k;
  const xF = vx + F * k;
  const sch = new Schematic(W, H);

  const gTxt = failed && s.solveFor !== 'diam' ? '—' : `${s.gain.toFixed(1)} dBi`;
  const bTxt = failed && s.solveFor !== 'diamBw' ? '—' : `${s.hpbw.toPrecision(3)}°`;
  sch.text(16, 18, `G = ${gTxt}`, `sch-label ${tone(s.solveFor === 'gain' || s.solveFor === 'diamBw')}`.trim(), 'start');
  sch.text(130, 18, `θ_HP = ${bTxt}`, `sch-label ${tone(s.solveFor === 'gain' || s.solveFor === 'diam')}`.trim(), 'start');
  sch.text(W - 16, 18, `f = ${si(s.f, 'Hz', 4)}`, 'sch-hint', 'end');

  // axis, rim plane, paraboloid section
  sch.shape('line', { x1: vx - 8, y1: cy, x2: Math.max(xF, xRim) + 40, y2: cy, class: 'sch-dim', 'stroke-dasharray': '6 3 1 3' });
  sch.shape('line', { x1: xRim, y1: cy - R - 4, x2: xRim, y2: cy + R + 4, class: 'sch-dim', 'stroke-dasharray': '3 3' });
  let d = '';
  for (let i = 0; i <= 60; i++) {
    const rho = -D / 2 + (D * i) / 60;
    d += `${i ? 'L' : 'M'} ${(vx + ((rho * rho) / (4 * F)) * k).toFixed(1)} ${(cy + rho * k).toFixed(1)} `;
  }
  sch.shape('path', { d, class: 'sch-body', fill: 'none', 'stroke-width': 3 });

  // rays from the focus to the rim and the subtended angle
  sch.shape('line', { x1: xF, y1: cy, x2: xRim, y2: cy - R, class: 'sch-arrow dashed' });
  sch.shape('line', { x1: xF, y1: cy, x2: xRim, y2: cy + R, class: 'sch-arrow dashed' });
  // feed pattern (field ∝ cos^(n/2)), facing the dish, scaled into the space between focus and vertex
  if (det?.n != null) {
    const Rp = Math.min(0.55 * F * k, 70);
    let p = '';
    for (let i = 0; i <= 60; i++) {
      const t = -Math.PI / 2 + (Math.PI * i) / 60;
      const a = Rp * Math.cos(t) ** (det.n / 2);
      p += `${i ? 'L' : 'M'} ${(xF - a * Math.cos(t)).toFixed(1)} ${(cy + a * Math.sin(t)).toFixed(1)} `;
    }
    sch.shape('path', { d: p, class: 'sch-arrow', fill: 'none', opacity: 0.6 }, 'back');
  }
  // feed horn behind the focus, opening toward the dish
  sch.shape('polygon', { points: `${xF},${cy - 7} ${xF + 14},${cy - 4} ${xF + 14},${cy + 4} ${xF},${cy + 7}`, class: 'sch-block' });
  sch.shape('rect', { x: xF + 14, y: cy - 4, width: 14, height: 8, class: 'sch-block' });
  sch.dot(xF, cy);
  sch.text(xF + 34, cy - 8, 'feed', 'sch-hint', 'start');
  sch.text(xF + 34, cy + 16, `2θ₀ = ${((2 * th0 * 180) / Math.PI).toFixed(1)}°`, 'sch-value', 'start');

  // dimensions: D on the left, depth over the top, F under the bottom
  sch.dim([vx - 26, cy - R], [vx - 26, cy + R], `D = ${dSolved && failed ? '—' : si(D, 'm', 4)}`, { off: 8, tone: tone(dSolved) });
  const yTop = cy - R - 14;
  sch.dim([vx, yTop], [xRim, yTop], '', { off: 0 });
  sch.text(xRim + 8, yTop + 4, `depth c = ${si(c, 'm', 3)}`, 'sch-value', 'start');
  const yBot = cy + R + 18;
  sch.shape('line', { x1: vx, y1: cy + 4, x2: vx, y2: yBot + 4, class: 'sch-dim' });
  sch.shape('line', { x1: xF, y1: cy + 10, x2: xF, y2: yBot + 4, class: 'sch-dim' });
  sch.dim([vx, yBot], [xF, yBot], `F = ${si(F, 'm', 4)} (f/D = ${+s.fd.toPrecision(3)})`, { off: -12 });
  const foot = det ? `${det.fe && Number.isFinite(det.fe.edgeDb) ? `edge illumination ${det.fe.edgeDb.toFixed(1).replace('-', '−')} dB · ` : ''}η = ${(det.etaT * 100).toFixed(1)} %` : '';
  sch.text(16, H - 6, foot, 'sch-hint', 'start');
  return sch.svg();
}
