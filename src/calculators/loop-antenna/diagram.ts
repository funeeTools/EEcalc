/** Small loop: the loop (circle or square, N turns), the tuning capacitor in its top gap and the feed at the bottom. */

import type { CalcReport } from '@/core/calc/types';
import { Schematic } from '@/core/schematic/schematic';
import { si } from '@/core/units';
import type { LoopState } from './def';

interface Det {
  c: number;
  f: number;
  rr: number;
  rLoss: number;
  rc: number;
  eff: number;
  iRms: number;
  vcPk: number;
  lTot: number;
}

export function loopDiagram(s: LoopState, r: CalcReport): SVGSVGElement | null {
  if (!(s.size > 0) || !(s.d > 0)) return null;
  const sch = new Schematic(440, 300);
  const failed = !r.ok;
  const det = !failed ? (r.details as unknown as Det) : undefined;
  const tone = (k: string) => (k === s.solveFor ? (failed ? 'hl' : 'solved') : '');
  const shown = (k: string, txt: string) => (k === s.solveFor && failed ? '—' : txt);

  const cx = 170;
  const cy = 150;
  const R = 98;
  const gapC = 20; // half-gap for the capacitor at the top
  const gapF = 12; // half-gap for the feed at the bottom
  const sw = Math.min(Math.max((s.d / s.size) * 2 * R, 2), 7);
  // Extra turns (up to 5 drawn) as concentric outlines just inside the first, 5 px apart: they never cross each
  // other, the labels or the main loop (the real turns are stacked along the axis, pitch p, as the label says).
  const turns = Math.min(s.n, 5);
  for (let t = turns - 1; t >= 0; t--) {
    const Rt = R - 5 * t;
    let d: string;
    if (s.shape === 'circle') {
      const a1 = Math.asin(gapC / Rt);
      const a2 = Math.asin(gapF / Rt);
      const p = (ang: number) => `${(cx + Rt * Math.sin(ang)).toFixed(1)} ${(cy - Rt * Math.cos(ang)).toFixed(1)}`;
      d = `M ${p(a1)} A ${Rt} ${Rt} 0 0 1 ${p(Math.PI - a2)} M ${p(-a1)} A ${Rt} ${Rt} 0 0 0 ${p(-(Math.PI - a2))}`;
    } else {
      const h = R * 0.9 - 5 * t;
      d = `M ${cx + gapC} ${cy - h} L ${cx + h} ${cy - h} L ${cx + h} ${cy + h} L ${cx + gapF} ${cy + h} M ${cx - gapC} ${cy - h} L ${cx - h} ${cy - h} L ${cx - h} ${cy + h} L ${cx - gapF} ${cy + h}`;
    }
    sch.shape('path', { d, class: t ? 'sch-line muted' : 'sch-body', fill: 'none', 'stroke-width': t ? 1.2 : Math.min(sw, turns > 1 ? 3 : sw), 'stroke-linecap': 'round' }, 'back');
  }
  const yTop = s.shape === 'circle' ? cy - Math.sqrt(R * R - gapC * gapC) : cy - R * 0.9;
  const yBot = s.shape === 'circle' ? cy + Math.sqrt(R * R - gapF * gapF) : cy + R * 0.9;

  // tuning capacitor across the top gap
  sch.capacitor([cx - gapC, yTop], [cx + gapC, yTop], { tone: tone('c') });
  sch.text(cx, yTop - 22, `C = ${shown('c', det ? si(det.c, 'F', 4) : si(s.c, 'F', 4))}`, `sch-label ${tone('c')}`.trim());
  if (det && s.p > 0) sch.text(cx, yTop - 38, `V_C,pk = ${si(det.vcPk, 'V', 3)}`, 'sch-value');

  // size: dimension across the middle
  const half = s.shape === 'circle' ? R : R * 0.9;
  sch.dim([cx - half, cy], [cx + half, cy], `${s.shape === 'circle' ? 'D' : 'side'} = ${si(s.size, 'm', 4)}`, { off: 8 });
  sch.text(cx, cy + 20, `d = ${si(s.d, 'm', 3)}`, 'sch-value');
  if (s.n > 1) sch.text(cx, cy + 36, `N = ${s.n} · p = ${si(s.pitch, 'm', 3)}`, 'sch-value');
  if (det && s.p > 0) {
    // circulating current arrow on the right side
    const a = 0.25 * Math.PI;
    const ax = cx + (R + 14) * Math.sin(a);
    const ay = cy - (R + 14) * Math.cos(a);
    sch.arrow([ax - 10, ay - 12], [ax + 8, ay + 8]);
    sch.text(ax + 12, ay - 6, `I = ${si(det.iRms, 'A', 3)} (rms)`, 'sch-value', 'start');
  }

  // feed at the bottom gap: a matching / coupling network (not modelled) to the line
  const bx = cx;
  const by = 270;
  sch.wire([[cx - gapF, yBot], [cx - gapF, by - 12]]);
  sch.wire([[cx + gapF, yBot], [cx + gapF, by - 12]]);
  sch.box(bx - 54, by - 12, 108, 24, '', 'muted');
  sch.text(bx, by + 4, 'match to Z₀', 'sch-hint');

  // right-hand panel: the numbers that matter
  const x = 300;
  sch.text(424, 20, `f = ${shown('f', det ? si(det.f, 'Hz', 5) : si(s.f, 'Hz', 4))}`, `sch-label ${tone('f')}`.trim(), 'end');
  if (det) {
    const rows: [string, string][] = [
      [`L = ${si(det.lTot, 'H', 4)}`, 'sch-value'],
      [`R_r = ${si(det.rr, 'Ω', 3)}`, 'sch-value'],
      [`R_loss = ${si(det.rLoss, 'Ω', 3)}`, 'sch-value'],
      [`R_C = ${si(det.rc, 'Ω', 3)}`, 'sch-value'],
      [`η = ${det.eff >= 0.001 ? (det.eff * 100).toFixed(1) : (det.eff * 100).toPrecision(2)} %`, 'sch-label'],
    ];
    rows.forEach(([t, c], i) => sch.text(x + 124, 200 + i * 16, t, c, 'end'));
  }
  return sch.svg();
}
