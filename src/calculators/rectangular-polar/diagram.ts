/** The phasor on the complex plane: real and imaginary projections, the angle arc, and a readout of the forms. */

import type { CalcReport } from '@/core/calc/types';
import { Schematic, type Pt } from '@/core/schematic/schematic';
import { si } from '@/core/units';
import { fmtNum } from '@/calculators/angle-units/def';
import { type RpState, rectText, solveForms } from './def';
import { trig } from '@/calculators/angle-units/model';

export function phasorDiagram(s: RpState, r: CalcReport): SVGSVGElement {
  const W = 440;
  const H = 286;
  const sch = new Schematic(W, H);
  const cx = 140;
  const cy = 146;
  const R = 100;
  let v: ReturnType<typeof solveForms> | null = null;
  try {
    v = solveForms(s);
  } catch {
    v = null;
  }
  const isImp = s.quantity === 'impedance';
  const num = (x: number, d = 5) => (isImp ? si(x, 'Ω', d) : fmtNum(x, d));
  // axes and the circle of radius |z|
  sch.wire([[cx - R - 18, cy], [cx + R + 18, cy]], 'muted');
  sch.wire([[cx, cy + R + 14], [cx, cy - R - 14]], 'muted');
  sch.text(cx + R + 20, cy + 4, isImp ? 'R' : 'Re', 'sch-hint', 'start');
  sch.text(cx + 6, cy - R - 4, isImp ? 'jX' : 'Im', 'sch-hint', 'start');
  const circ: Pt[] = Array.from({ length: 145 }, (_, i) => [cx + R * Math.cos((i / 144) * 2 * Math.PI), cy - R * Math.sin((i / 144) * 2 * Math.PI)]);
  sch.shape('polyline', { points: circ.map((p) => p.join(',')).join(' '), class: 'sch-dim', fill: 'none', 'stroke-dasharray': '2 4' }, 'back');
  const solvedPolar = s.given === 'rect';
  if (v && v.norm != null) {
    const t = trig(v.norm);
    const px = cx + R * t.cos;
    const py = cy - R * t.sin;
    // projections
    sch.shape('line', { x1: px, y1: cy, x2: px, y2: py, class: 'sch-dim', 'stroke-dasharray': '4 3' }, 'back');
    sch.shape('line', { x1: cx, y1: py, x2: px, y2: py, class: 'sch-dim', 'stroke-dasharray': '2 3' }, 'back');
    // angle arc from 0 to θ (the short way for a negative angle)
    const a = v.norm;
    const n = Math.max(2, Math.ceil(Math.abs(a) / 4));
    const ra = 26;
    const arc: Pt[] = Array.from({ length: n + 1 }, (_, i) => {
      const th = ((a * i) / n) * (Math.PI / 180);
      return [cx + ra * Math.cos(th), cy - ra * Math.sin(th)];
    });
    if (a !== 0) sch.wire(arc, solvedPolar ? 'solved' : '');
    // the phasor
    sch.arrow([cx, cy], [px, py], { tone: solvedPolar ? 'solved' : '' });
    const ah = (a * Math.PI) / 180;
    sch.dot(cx, cy);
    // labels: θ in the middle of the arc; a below or above the axis at the foot of the projection; b beside the vertical
    const mid = (a / 2) * (Math.PI / 180);
    sch.text(cx + 40 * Math.cos(mid), cy - 40 * Math.sin(mid) + 4, 'θ', `sch-label ${solvedPolar ? 'solved' : ''}`.trim());
    const rectCls = solvedPolar ? 'sch-value sch-halo' : 'sch-value sch-halo solved';
    const aLabY = t.sin >= 0 ? cy + 16 : cy - 8;
    if (Math.abs(t.sin) > 0.3) sch.text((cx + px) / 2, aLabY, `a`, rectCls);
    // near an axis a projection runs alongside the phasor and its letter would sit on the |z| label: leave it out
    if (Math.abs(t.cos) > 0.3) sch.text(px + (t.cos >= 0 ? 8 : -8), (cy + py) / 2 + 4, `b`, rectCls, t.cos >= 0 ? 'start' : 'end');
    // |z| beside the middle of the phasor, on its counter-clockwise side
    // the side away from the angle arc: counter-clockwise of the phasor for θ ≥ 0, clockwise for θ < 0
    const side = a < 0 ? -1 : 1;
    const mx = (cx + px) / 2 - side * 14 * Math.sin(ah);
    const my = (cy + py) / 2 - side * 14 * Math.cos(ah) + 4;
    sch.text(mx, my, '|z|', `sch-label sch-halo ${solvedPolar ? 'solved' : ''}`.trim());
  } else {
    sch.dot(cx, cy, v ? 'solved' : '');
    sch.text(cx + 8, cy - 10, v ? 'z = 0' : '?', 'sch-label', 'start');
  }

  // readout panel
  const x0 = 276;
  let y = 34;
  const line = (txt: string, cls: string) => {
    sch.text(x0, y, txt, cls, 'start');
    y += 19;
  };
  if (v) {
    const rc = solvedPolar ? 'sch-label' : 'sch-value solved';
    const pc = solvedPolar ? 'sch-value solved' : 'sch-label';
    line(`a = ${num(v.a)}`, rc);
    line(`b = ${num(v.b)}`, rc);
    line(`|z| = ${num(v.mag)}`, pc);
    line(v.norm == null ? 'θ not defined' : `θ = ${fmtNum(v.norm, 6)}°`, s.given === 'deg' ? 'sch-label' : 'sch-value solved');
    if (v.norm != null) line(`   = ${fmtNum((v.norm * Math.PI) / 180, 6)} rad`, s.given === 'rad' ? 'sch-label' : 'sch-value solved');
    y += 6;
    if (isImp) {
      const G = r.results.find((i) => i.key === 'G');
      const B = r.results.find((i) => i.key === 'B');
      if (G && B && G.value != null) {
        line(`G = ${G.display}`, 'sch-value');
        line(`B = ${B.display}`, 'sch-value');
      }
    } else if (v.mag > 0) {
      line(`z* = ${rectText(v.a, -v.b, 5)}`, 'sch-value');
      const rcp = r.details?.reciprocal as { a: number; b: number } | null | undefined;
      if (rcp) line(`1/z = ${rectText(rcp.a, rcp.b, 4)}`, 'sch-value');
    }
  }
  if (!r.ok) sch.text(x0, H - 12, 'input error', 'sch-hint hl', 'start');
  return sch.svg();
}
