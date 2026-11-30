/** Sensor Accuracy Budget — page module: def + theory + the chain blocks and a Pareto bar chart of the terms. */

import type { CalcModule } from '@/core/calc/page';
import type { CalcReport } from '@/core/calc/types';
import { Schematic } from '@/core/schematic/schematic';
import { type SabState, STAGE_LABEL, def } from './def';
import type { Budget, Stage } from './model';
import { theory } from './theory';

const g3 = (x: number) => `${+x.toPrecision(3)}`;
const STAGES: Stage[] = ['sensor', 'cond', 'adc', 'ref'];

/**
 * Top: the chain (sensor → conditioning → ADC, reference feeding the ADC) with each block’s expanded contribution
 * k·√Σu² in % FS. Below: one bar per term, longest first, length ∝ u_i, with its share of the variance; the
 * largest is highlighted. The bars are the main view of a budget; a graph cannot carry the term names.
 */
export function chainDiagram(st: SabState, r: CalcReport): SVGSVGElement {
  const s: SabState = (r.ok && (r.details?.state as SabState)) || st;
  const d = r.ok ? (r.details as { budget: Budget; order: number[] }) : null;
  const n = s.terms.length;
  const rowH = 17;
  const yBars = 120;
  const sch = new Schematic(460, yBars + Math.max(n, 1) * rowH + 26);
  // chain blocks
  const stageU = (st2: Stage) => (d ? Math.sqrt(s.terms.reduce((a, t, i) => (t.stage === st2 ? a + d.budget.terms[i].u ** 2 : a), 0)) : NaN);
  const w = 96;
  const xs = [12, 130, 248, 356];
  const y = 26;
  const h = 44;
  sch.text(12, 14, `Expanded uncertainty k·u per block (k = ${s.k})`, 'sch-hint', 'start');
  STAGES.forEach((stg, i) => {
    const u = stageU(stg);
    const used = s.terms.some((t) => t.stage === stg);
    const val = !d ? '?' : used ? `±${g3((100 * s.k * u) / s.fs)} % FS` : '—';
    sch.block(xs[i], y, w, h, { label: STAGE_LABEL[stg], value: val, tone: used ? '' : 'muted' });
  });
  sch.arrow([xs[0] + w, y + h / 2], [xs[1], y + h / 2]).arrow([xs[1] + w, y + h / 2], [xs[2], y + h / 2]).arrow([xs[3], y + h / 2], [xs[2] + w, y + h / 2], { dashed: true });
  sch.text(xs[3] + w / 2, y + h + 14, 'V_ref', 'sch-hint');
  const other = s.terms.some((t) => t.stage === 'other');
  const tot = d ? `U = ±${g3(s.uFs)} % FS (k = ${s.k})${other ? ` · other ±${g3((100 * s.k * stageU('other')) / s.fs)} % FS` : ''}` : 'U = ?';
  sch.text(12, y + h + 30, tot, `sch-value ${s.solveFor === 'total' ? 'solved' : ''}`.trim(), 'start');
  // Pareto bars
  sch.text(12, yBars - 6, `Each term’s k·u_i (k = ${s.k}), largest first · share of the variance`, 'sch-hint', 'start');
  if (!d) return sch.svg();
  const xBar = 168;
  const wMax = 160;
  const uMax = Math.max(...d.budget.terms.map((t) => t.u), 1e-300);
  const v2 = d.budget.uc ** 2;
  d.order.forEach((i, row) => {
    const t = s.terms[i];
    const u = d.budget.terms[i].u;
    const yy = yBars + row * rowH;
    const name = (t.name || `Term ${i + 1}`).slice(0, 22);
    sch.text(xBar - 6, yy + 9, name, 'sch-value', 'end');
    sch.shape('rect', { x: xBar, y: yy, width: Math.max((wMax * u) / uMax, 1), height: rowH - 5, class: `sch-block ${row === 0 && u > 0 ? 'sch-fill-hl' : ''}`.trim() });
    sch.text(xBar + wMax + 6, yy + 9, `±${g3((100 * s.k * u) / s.fs)} % FS · ${v2 > 0 ? ((100 * u * u) / v2).toFixed(0) : 0} %`, 'sch-value', 'start');
  });
  return sch.svg();
}

const mod: CalcModule = {
  def,
  theory,
  diagram: { title: 'Diagram', draw: (s: SabState, r) => chainDiagram(s, r) },
};
export default mod;
