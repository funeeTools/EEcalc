/** Monopole over a ground plane: element (to scale against λ/4), standing-wave current, base feed and loading part. */

import type { CalcReport } from '@/core/calc/types';
import { Schematic } from '@/core/schematic/schematic';
import { si } from '@/core/units';
import type { MonopoleState } from './def';
import { C0 } from './model';

export function monopoleDiagram(s: MonopoleState, r: CalcReport): SVGSVGElement | null {
  if (!(s.h > 0) || !(s.f > 0) || !(s.d > 0)) return null;
  const sch = new Schematic(440, 312);
  const res = r.results.find((x) => x.key === s.solveFor && x.solved);
  const failed = !r.ok || (res != null && res.value == null);
  const tone = (k: string) => (k === s.solveFor ? (failed ? 'hl' : 'solved') : '');
  const shown = (k: string, txt: string) => (k === s.solveFor && failed ? '—' : txt);
  const det = r.ok ? (r.details as { rin: number; eff: number; swr: number; lCoil: number; cSeries: number | null; rCoil: number } | undefined) : undefined;

  const lambda = C0 / s.f;
  const q = lambda / 4;
  const MAX = 156;
  const GY = 196;
  const X = 200;
  let hPx: number;
  let qPx: number;
  if (s.h <= q) {
    qPx = MAX;
    hPx = Math.max((MAX * s.h) / q, 24);
  } else {
    hPx = MAX;
    qPx = Math.max((MAX * q) / s.h, 24);
  }
  const toScale = Math.abs(hPx / qPx - s.h / q) < 0.01 * (s.h / q);
  const top = GY - hPx;

  sch.text(20, 20, `f = ${shown('f', si(s.f, 'Hz', 4))}`, `sch-label ${tone('f')}`.trim(), 'start');

  // ground plane with hatching, gap for the feed
  sch.shape('line', { x1: 40, y1: GY, x2: X - 7, y2: GY, class: 'sch-body' });
  sch.shape('line', { x1: X + 7, y1: GY, x2: 400, y2: GY, class: 'sch-body' });
  let hatch = '';
  for (let x = 46; x <= 396; x += 12) if (Math.abs(x - X) > 12) hatch += `M ${x} ${GY} L ${x - 7} ${GY + 7} `;
  sch.shape('path', { d: hatch, class: 'sch-line', fill: 'none' }, 'back');
  sch.text(44, GY + 22, 'ground plane', 'sch-hint', 'start');

  // standing-wave current I(z) = sin k(h − z) beside the element
  const k = (2 * Math.PI) / lambda;
  const n = 100;
  const cur = Array.from({ length: n + 1 }, (_, i) => Math.sin(k * (s.h - (s.h * i) / n)));
  const peak = Math.max(...cur.map(Math.abs)) || 1;
  const A = 34;
  const d = cur.map((c, i) => `${i ? 'L' : 'M'} ${(X + 7 + (A * Math.abs(c)) / peak).toFixed(1)} ${(GY - (hPx * i) / n).toFixed(1)}`).join(' ');
  sch.shape('path', { d, class: 'sch-arrow dashed', fill: 'none' }, 'back');
  sch.text(X + 13 + A, GY - hPx / 2 + 4, 'I(z)', 'sch-hint', 'start');

  // element (thickness clamped)
  const tPx = Math.min(Math.max((hPx * s.d) / s.h, 3), 8);
  sch.shape('rect', { x: X - tPx / 2, y: top, width: tPx, height: hPx - 2, class: 'xs-cu' });
  sch.text(X, top - 8, `d = ${si(s.d, 'm', 3)}`, 'sch-value');

  // height and the quarter-wave reference
  sch.dim([150, GY], [150, top], `h = ${shown('h', si(s.h, 'm', 4))}`, { off: 8, tone: tone('h') });
  sch.dim([300, GY], [300, GY - qPx], `λ/4 = ${si(q, 'm', 4)}${toScale ? '' : ' (not to scale)'}`, { off: -8, anchor: 'start' });
  sch.text(306, GY - qPx / 2 + 18, `h = ${((s.h / q) * 100).toFixed(1)} % of λ/4`, 'sch-hint', 'start');

  // feed below the ground: optional loading part, then the source; the ground plane is the return
  const loaded = s.loading === 'base';
  let y = GY;
  if (loaded) {
    const useCap = det?.cSeries != null;
    const a: [number, number] = [X, GY];
    const b: [number, number] = [X, GY + 48];
    if (useCap) sch.capacitor(a, b, { tone: 'solved' });
    else sch.inductor(a, b, { tone: 'solved' });
    const txt = det ? (useCap ? `C_s = ${si(det.cSeries!, 'F', 3)}` : `L_c = ${si(det.lCoil, 'H', 3)}`) : useCap ? 'C_s' : 'L_c';
    sch.text(X - 20, GY + 20, txt, 'sch-label solved', 'end');
    if (!useCap) sch.text(X - 20, GY + 38, `Q_L = ${+s.qL.toPrecision(4)}`, 'sch-value', 'end');
    y = GY + 48;
  } else sch.wire([[X, GY], [X, GY + 10]]);
  const yTop = loaded ? y : GY + 10;
  const yBot = yTop + 48;
  sch.sourceBetween([X, yTop], [X, yBot], { kind: 'ac' });
  sch.wire([[X, yBot], [X, yBot + 10], [270, yBot + 10], [270, GY]]);
  sch.dot(270, GY);
  sch.text(X - 22, (yTop + yBot) / 2 + 4, `Z₀ = ${si(s.z0, 'Ω', 3)}`, 'sch-value', 'end');

  // feed impedance and efficiency
  const x = s.xin;
  const zTxt = det ? `Z_in = ${si(det.rin, 'Ω', 4)} ${x < 0 ? '−' : '+'} j${si(Math.abs(x), 'Ω', 3)}` : 'Z_in = —';
  sch.text(426, GY + 40, zTxt, `sch-label ${tone('xin')}`.trim(), 'end');
  if (det) {
    sch.text(426, GY + 56, `η = ${det.eff >= 0.01 ? (det.eff * 100).toFixed(1) : (det.eff * 100).toPrecision(2)} %${s.rg > 0 ? ` · R_g = ${si(s.rg, 'Ω', 3)}` : ''}`, det.eff < 0.5 ? 'sch-value hl' : 'sch-value', 'end');
    sch.text(426, GY + 72, `SWR ${Number.isFinite(det.swr) ? (det.swr > 100 ? '> 100' : det.swr.toFixed(2)) : '∞'} on ${si(s.z0, 'Ω', 3)}`, det.swr > 3 ? 'sch-value hl' : 'sch-value', 'end');
  }
  return sch.svg();
}
