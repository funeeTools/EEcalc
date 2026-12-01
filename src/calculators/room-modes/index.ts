/** Room modes — page module: definition + theory + the room box and a pressure sketch of one axial mode. */

import type { CalcModule } from '@/core/calc/page';
import type { CalcReport } from '@/core/calc/types';
import { Schematic, type Pt } from '@/core/schematic/schematic';
import { si } from '@/core/units';
import { def, type RoomModesState } from './def';
import { soundSpeed } from './model';
import { theory } from './theory';

const poly = (pts: Pt[]) => pts.map((p) => p.map((v) => +v.toFixed(2)).join(',')).join(' ');
const add = (a: Pt, b: Pt): Pt => [a[0] + b[0], a[1] + b[1]];

function draw(s: RoomModesState, r: CalcReport): SVGSVGElement {
  const sch = new Schematic(460, 260);
  const L = Math.max(Number(s.length) || 1, 1e-3);
  const W = Math.max(Number(s.width) || 1, 1e-3);
  const H = Math.max(Number(s.height) || 1, 1e-3);
  const dim = s.sketchDim === 'W' || s.sketchDim === 'H' ? s.sketchDim : 'L';
  const n = Math.min(Math.max(Math.round(Number(s.sketchN) || 1), 1), 4);

  // ── room box, cabinet projection (depth at half scale, 35°), edges clamped so thin rooms stay legible
  const ca = Math.cos((35 * Math.PI) / 180) * 0.5;
  const sa = Math.sin((35 * Math.PI) / 180) * 0.5;
  const k = Math.min(140 / (L + W * ca), 130 / (H + W * sa));
  const Lp = Math.max(k * L, 30);
  const Hp = Math.max(k * H, 30);
  const Wp = Math.max(k * W, 60);
  const dv: Pt = [Wp * ca, -Wp * sa];
  const x0 = 74;
  const yb = 212;
  const P0: Pt = [x0, yb];
  const P1: Pt = [x0 + Lp, yb];
  const P2 = add(P1, dv);
  const P3 = add(P0, dv);
  const up = (p: Pt): Pt => [p[0], p[1] - Hp];
  sch.shape('polygon', { points: poly([P0, P1, P2, P3]), class: 'xs-sub' }, 'back');
  sch.shape('polygon', { points: poly([P3, P2, up(P2), up(P3)]), class: 'xs-air' }, 'back');
  sch.wire([P0, P1, P2]).wire([up(P0), up(P1), up(P2), up(P3), up(P0)]).wire([P0, up(P0)]).wire([P1, up(P1)]).wire([P2, up(P2)]);
  sch.shape('polyline', { points: poly([P0, P3, P2]), class: 'sch-body', fill: 'none', 'stroke-dasharray': '3 3' }, 'back');
  sch.shape('line', { x1: P3[0], y1: P3[1], x2: up(P3)[0], y2: up(P3)[1], class: 'sch-body', 'stroke-dasharray': '3 3' }, 'back');
  // the sketched dimension's edge in the solved (green) tone
  const hlEdge: [Pt, Pt] = dim === 'L' ? [P0, P1] : dim === 'W' ? [P1, P2] : [P0, up(P0)];
  sch.wire(hlEdge, 'solved');
  sch.dim([P0[0], yb + 12], [P1[0], yb + 12], `L ${si(L, 'm', 3)}`, { off: -16, tone: dim === 'L' ? 'solved' : '' });
  sch.dim([x0 - 12, yb], [x0 - 12, yb - Hp], `H ${si(H, 'm', 3)}`, { off: 4, anchor: 'end', tone: dim === 'H' ? 'solved' : '' });
  const mW: Pt = [(P1[0] + P2[0]) / 2 + 8, (P1[1] + P2[1]) / 2 + 6];
  sch.text(mW[0], mW[1], `W ${si(W, 'm', 3)}`, `sch-label${dim === 'W' ? ' solved' : ''}`, 'start');

  // ── pressure sketch of the chosen axial mode
  const D = dim === 'L' ? L : dim === 'W' ? W : H;
  const c = soundSpeed(Number.isFinite(s.temp) ? s.temp : 20);
  const f = (n * c) / (2 * D);
  const bx = 276;
  const bw = 164;
  const by = 74;
  const bh = 92;
  const cy = by + bh / 2;
  const amp = bh / 2 - 8;
  sch.shape('rect', { x: bx, y: by, width: bw, height: bh, class: 'xs-air' }, 'back');
  sch.shape('line', { x1: bx, y1: by, x2: bx, y2: by + bh, class: 'sch-body', 'stroke-width': 3 });
  sch.shape('line', { x1: bx + bw, y1: by, x2: bx + bw, y2: by + bh, class: 'sch-body', 'stroke-width': 3 });
  sch.shape('line', { x1: bx, y1: cy, x2: bx + bw, y2: cy, class: 'sch-body', 'stroke-dasharray': '2 3', opacity: 0.6 });
  const curve = (sign: number) =>
    Array.from({ length: 81 }, (_, i): Pt => [bx + (bw * i) / 80, cy - sign * amp * Math.cos((n * Math.PI * i) / 80)]);
  sch.wire(curve(1), 'solved');
  sch.shape('polyline', { points: poly(curve(-1)), class: 'sch-body', fill: 'none', 'stroke-dasharray': '4 3', opacity: 0.7 });
  // pressure nodes (nulls) at x = (2j+1)D/2n
  for (let j = 0; j < n; j++) sch.dot(bx + (bw * (2 * j + 1)) / (2 * n), cy, 'solved');
  const idx = dim === 'L' ? `${n},0,0` : dim === 'W' ? `0,${n},0` : `0,0,${n}`;
  sch.text(bx + bw / 2, by - 30, `Axial mode (${idx})`, 'sch-caption', 'middle');
  sch.text(bx + bw / 2, by - 13, `f = ${Number(f.toPrecision(4))} Hz · λ = ${si((2 * D) / n, 'm', 3)}`, 'sch-value solved', 'middle');
  sch.text(bx + 6, by + bh + 16, 'p max at walls', 'sch-hint', 'start');
  sch.text(bx + bw - 6, by + bh + 16, n > 1 ? 'dots: nodes' : 'dot: node', 'sch-hint', 'end');
  sch.dim([bx, by + bh + 30], [bx + bw, by + bh + 30], `${dim} ${si(D, 'm', 3)}`, { off: -16 });
  if (!r.ok) sch.text(bx + bw / 2, 22, 'no result: see Notes', 'sch-caption hl', 'middle');
  return sch.svg();
}

const mod: CalcModule = {
  def,
  theory,
  diagram: { title: 'Diagram', draw: (s: RoomModesState, r) => draw(s, r) },
};

export default mod;
