/** Power flow through the motor: electrical input → motor → shaft output, with the losses leaving as heat (Diagram tab). */

import type { CalcReport } from '@/core/calc/types';
import { Schematic } from '@/core/schematic/schematic';
import { si } from '@/core/units';
import type { EffState } from './def';
import { RPM } from './model';

export function flowDiagram(st: EffState, r: CalcReport): SVGSVGElement {
  const d = r.ok ? (r.details as { pIn: number; pOut: number; pL: number; pCu: number; rest: number; eta: number; i: number; t: number; cls: number }) : undefined;
  const sv = st.solveFor;
  const tone = (k: string) => (sv === k ? 'solved' : '');
  const s = new Schematic(460, 250);
  const yc = 92;
  // input block
  const sup = st.supply === 'dc' ? 'DC' : st.supply === '1ph' ? '1~ AC' : '3~ AC';
  s.block(10, yc - 44, 118, 88, { label: `P_in ${d ? si(d.pIn, 'W', 3) : '—'}`, value: [`${sup} ${si(st.v, 'V', 3)}`, `I ${d ? si(d.i, 'A', 3) : '—'}`, ...(st.supply === 'dc' ? [] : [`cos φ ${st.pf}`])], tone: tone('i') });
  s.arrow([132, yc], [176, yc]);
  // motor
  s.shape('circle', { cx: 210, cy: yc, r: 30, class: 'sch-line', fill: 'none' });
  s.text(210, yc + 6, 'M', 'sch-label');
  const ie = d && d.cls > 0 ? ` · IE${d.cls}` : d && d.cls === 0 ? ' · below IE1' : '';
  s.text(210, yc - 42, `η ${d ? (100 * d.eta).toFixed(1) + ' %' : '—'}${ie}`, `sch-value ${d && d.cls === 0 ? 'hl' : tone('eta')}`.trim());
  // shaft and output
  s.shape('rect', { x: 240, y: yc - 4, width: 50, height: 8, class: 'sch-block' });
  s.shape('path', { d: `M 258 ${yc - 14} Q 268 ${yc - 26} 278 ${yc - 14}`, class: 'sch-arrow', fill: 'none' });
  s.arrow([274, yc - 18], [279, yc - 13], { head: 6 });
  s.block(294, yc - 44, 156, 88, { label: `P_out ${d ? si(d.pOut, 'W', 3) : '—'}`, value: [`T ${d ? si(d.t, 'N·m', 3) : '—'}`, `n ${(st.n / RPM).toFixed(0)} rpm`], tone: tone('t') });
  // losses
  s.arrow([210, yc + 32], [210, yc + 84], { dashed: true, tone: 'hl' });
  s.text(222, yc + 64, `P_L ${d ? si(d.pL, 'W', 3) : '—'} heat`, 'sch-value', 'start');
  const parts: string[] = [];
  if (d && st.rW > 0) parts.push(`winding ${si(d.pCu, 'W', 3)}`);
  if (d && st.pC > 0) parts.push(`iron + friction ${si(st.pC, 'W', 3)}`);
  if (d && (st.rW > 0 || st.pC > 0)) parts.push(`${st.supply === '3ph' ? 'rotor + stray' : 'other'} ${si(d.rest, 'W', 3)}`);
  parts.forEach((p, k) => s.text(222, yc + 84 + 16 * k, p, 'sch-hint', 'start'));
  return s.svg();
}
