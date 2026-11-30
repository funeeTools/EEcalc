/** Supply → starter → motor → load, annotated with the starting torque, current and run-up (Diagram tab). */

import type { CalcReport } from '@/core/calc/types';
import { Schematic } from '@/core/schematic/schematic';
import { si } from '@/core/units';
import type { StState } from './def';
import { RPM } from './model';

export function starterDiagram(st: StState, r: CalcReport): SVGSVGElement {
  const d = r.ok ? (r.details as { tStart: number; iLine: number; ta: number | null; j: number; nSw: number | null; starts: boolean; hang: boolean; tN: number }) : undefined;
  const bad = d != null && (!d.starts || d.hang);
  const s = new Schematic(460, 210);
  const yc = 84;
  s.block(6, yc - 34, 84, 68, { label: '3~ supply', value: [si(st.vl, 'V', 3), si(st.f, 'Hz', 3)] });
  s.arrow([92, yc], [110, yc]);
  const name = { dol: 'DOL', yd: 'Star–delta', auto: 'Autotransf.', soft: 'Soft starter' }[st.method];
  const sub = st.method === 'dol' ? 'contactor' : st.method === 'yd' ? 'Y → Δ' : st.method === 'auto' ? `tap ${(100 * st.k).toFixed(0)} %` : `u ${(100 * st.u).toFixed(0)} %`;
  s.block(112, yc - 34, 104, 68, { label: name, value: [sub, d?.nSw != null ? `at ${(d.nSw / RPM).toFixed(0)} rpm` : st.method === 'dol' ? 'full voltage' : 'no changeover'] });
  s.arrow([218, yc], [240, yc]);
  s.text(164, yc + 52, `I_st ${d ? si(d.iLine, 'A', 3) : '—'}`, 'sch-value');
  s.shape('circle', { cx: 270, cy: yc, r: 28, class: `sch-line ${bad ? 'hl' : ''}`.trim(), fill: 'none' });
  s.text(270, yc + 6, 'M', 'sch-label');
  s.text(270, yc + 52, `T_st ${d ? si(d.tStart, 'N·m', 3) : '—'}`, `sch-value ${bad ? 'hl' : ''}`.trim());
  s.text(270, yc + 68, d ? `${(d.tStart / d.tN).toFixed(2)} × T_N` : '', 'sch-hint');
  s.shape('rect', { x: 298, y: yc - 4, width: 34, height: 8, class: 'sch-block' });
  const jTone = st.solveFor === 'j' ? 'solved' : '';
  s.block(334, yc - 34, 120, 68, { label: 'Load', value: [`T_L0 ${si(st.tl0, 'N·m', 3)}`, `J ${(d?.j ?? st.j).toPrecision(3)} kg·m²`], tone: jTone });
  const tTone = st.solveFor === 'ta' ? (bad ? 'hl' : 'solved') : '';
  s.text(394, yc + 52, `t_a ${d?.ta != null ? si(d.ta, 's', 3) : d && !d.starts ? 'no start' : d?.hang ? 'hangs' : '—'}`, `sch-value ${tTone}`.trim());
  return s.svg();
}
