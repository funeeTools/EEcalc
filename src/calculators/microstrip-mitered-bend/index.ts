/** Microstrip Mitered Bend — page module: definition + theory + a to-scale top view of the mitered corner. */

import type { CalcModule } from '@/core/calc/page';
import type { CalcReport } from '@/core/calc/types';
import { pcbLegend, pcbShape } from '@/core/schematic/pcb';
import { Schematic } from '@/core/schematic/schematic';
import { si } from '@/core/units';
import { type BendState, def } from './def';
import { optimumMiter } from './model';
import { theory } from './theory';

/**
 * Top view: both legs W wide (fixed 84 px, so every miter dimension, which scales with W only, is to scale),
 * the corner cut perpendicular to the diagonal at x = M·d from the outer corner. The removed triangle is
 * shown as an air outline.
 */
function topView(s: BendState, r: CalcReport): SVGSVGElement {
  const sch = new Schematic(460, 300);
  const failed = !r.ok;
  const wh = s.w / s.h;
  const m = failed ? Math.min(optimumMiter(wh), 1) : optimumMiter(wh);
  const Wp = 84;
  const O: [number, number] = [340, 86];
  const yBot = 262;
  const xL = 10;
  const a = Math.min(2 * m * Wp, yBot - O[1] - 10);
  const I: [number, number] = [O[0] - Wp, O[1] + Wp];
  const P: [number, number] = [O[0] - m * Wp, O[1] + m * Wp];
  const tone = failed ? 'hl' : '';
  // board, trace, removed corner
  pcbShape(sch, 'fr4Bare', 'rect', { x: xL, y: 50, width: 440, height: yBot - 50 }, { layer: 'back' });
  const poly = [[xL, O[1]], [O[0] - a, O[1]], [O[0], O[1] + a], [O[0], yBot], [I[0], yBot], [I[0], I[1]], [xL, I[1]]];
  pcbShape(sch, 'cu', 'polygon', { points: poly.map((p) => p.join(',')).join(' ') }, { tone: failed ? 'hl' : '' });
  pcbShape(sch, 'air', 'polygon', { points: [[O[0] - a, O[1]], O, [O[0], O[1] + a]].map((p) => p.join(',')).join(' ') });
  // the corner diagonal d (outer to inner corner)
  sch.shape('line', { x1: O[0], y1: O[1], x2: I[0], y2: I[1], class: 'sch-dim', 'stroke-dasharray': '4 3' });
  const fx = (k: string) => {
    const it = r.results.find((x) => x.key === k);
    return failed || !it ? '—' : it.display;
  };
  // x along the diagonal (outer corner → cut) and d − x (cut → inner corner)
  sch.dim(O, P, '', { tone: failed ? 'hl' : 'solved' });
  sch.text(O[0] + 10, O[1] + m * Wp * 0.5 + 4, `x = ${fx('x')}`, `sch-label sch-halo ${failed ? 'hl' : 'solved'}`, 'start');
  sch.text(O[0] + 10, O[1] + m * Wp * 0.5 + 18, `M = ${failed ? '—' : `${(m * 100).toFixed(1)} %`} of d`, 'sch-value sch-halo', 'start');
  sch.dim(P, I, '');
  sch.text(I[0] - 8, I[1] + 18, `d − x = ${fx('rest')}`, 'sch-label sch-halo', 'end');
  // chamfer a along the top outer edge
  sch.dim([O[0] - a, O[1] - 8], [O[0], O[1] - 8], '');
  sch.text(O[0] - a / 2, O[1] - 14, `a = ${fx('a')}`, `sch-label sch-halo ${tone}`.trim());
  // width of the horizontal leg
  sch.dim([60, O[1]], [60, I[1]], '');
  sch.text(68, (O[1] + I[1]) / 2 + 4, `W = ${s.solveFor === 'w' && failed ? '—' : si(s.w, 'm', 4)}`, `sch-label sch-halo ${s.solveFor === 'w' ? (failed ? 'hl' : 'solved') : ''}`.trim(), 'start');
  const z0 = r.results.find((x) => x.key === 'z0' || x.key === 'z0Line');
  sch.text(20, yBot - 26, `Z₀ ${failed ? si(s.z0, 'Ω', 4) : z0?.display ?? ''} · H ${s.solveFor === 'h' && failed ? '—' : si(s.h, 'm', 3)}`, 'sch-value sch-halo', 'start');
  sch.text(20, yBot - 12, `εᵣ ${+s.er.toPrecision(4)} · d = W√2 = ${si(s.w * Math.SQRT2, 'm', 4)}`, 'sch-value sch-halo', 'start');
  sch.text(16, 22, `90° bend, optimum miter${failed ? '' : ` M = ${(m * 100).toFixed(1)} %`}`, `sch-caption ${tone}`.trim(), 'start');
  sch.text(16, 36, 'top view, to scale (all miter sizes scale with W)', 'sch-hint', 'start');
  pcbLegend(sch, 16, 288, ['cu', 'fr4Bare'], { names: { fr4Bare: 'Laminate' } });
  sch.text(250, 288, 'removed corner (dashed)', 'sch-hint', 'start');
  return sch.svg();
}

const mod: CalcModule = {
  def,
  theory,
  diagram: { title: 'Diagram', draw: (s: BendState, r: CalcReport) => topView(s, r) },
};

export default mod;
