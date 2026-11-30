/** Motor with its power flow on the left, the winding-to-air thermal ladder on the right (§7a), and the cooling air. */

import type { CalcReport } from '@/core/calc/types';
import { Schematic } from '@/core/schematic/schematic';
import { thermalLadder } from '@/core/schematic/thermal';
import { si } from '@/core/units';
import type { HeatState } from './def';

import { m3h } from './model';
const degC = (t: number) => `${t.toFixed(1).replace('-', '−')} °C`;

export function heatDiagram(st: HeatState, r: CalcReport): SVGSVGElement {
  const d = r.ok ? (r.details as { pL: number; pIn: number; tw: number; ta: number; rth: number; flow: number; pass: boolean; lim: number | null }) : undefined;
  const sv = st.solveFor;
  const over = d != null && !d.pass;
  const s = new Schematic(460, 300);
  // motor and power flow
  const cx = 96;
  const cy = 112;
  s.text(cx, 34, `P_in ${d ? si(d.pIn, 'W', 3) : '—'}`, 'sch-value');
  s.arrow([cx, 42], [cx, cy - 34]);
  s.shape('circle', { cx, cy, r: 30, class: `sch-line ${over ? 'hl' : ''}`.trim(), fill: 'none' });
  s.text(cx, cy + 6, 'M', 'sch-label');
  s.shape('rect', { x: cx - 76, y: cy - 4, width: 46, height: 8, class: 'sch-block' });
  s.text(12, cy + 50, `P_out ${si(st.pOut, 'W', 3)}`, 'sch-value', 'start');
  s.text(12, cy + 66, st.mode === 'eta' ? `η ${(100 * st.eta).toFixed(1)} %` : 'shaft', 'sch-hint', 'start');
  // heat path to the ladder
  const lad = thermalLadder(s, {
    x: 236, y: 4, w: 220, h: 292,
    hint: d?.lim != null ? `rise limit ${d.lim} K` : `class ${st.ins}`,
    column: 0.45,
    source: { label: 'P_L', value: d ? si(d.pL, 'W', 3) : '—', tone: over ? 'hl' : '' },
    steps: [{ label: 'R_th', value: `${(sv === 'rth' && d ? d.rth : st.rth).toPrecision(3)} K/W`, tone: sv === 'rth' ? 'solved' : '' }],
    nodes: [
      { name: 'T_W', temp: d ? degC(d.tw) : '—', tone: sv === 'tw' ? (over ? 'hl' : 'solved') : over ? 'hl' : '' },
      { name: 'T_A', temp: d ? degC(d.ta) : degC(st.ta), tone: sv === 'ta' ? 'solved' : '' },
    ],
  });
  const [ex, ey] = lad.sourceIn;
  s.shape('path', { d: `M ${cx} ${cy + 32} L ${cx} ${ey} L ${ex - 3} ${ey}`, class: `sch-arrow dashed ${over ? 'hl' : ''}`.trim(), fill: 'none' }, 'back');
  s.arrow([ex - 14, ey], [ex - 2, ey], { tone: over ? 'hl' : '', dashed: true });
  s.text(cx + 8, ey - 8, 'heat', 'sch-hint', 'start');
  // cooling air
  s.text(cx + 12, 196, `air ${d ? m3h(d.flow * 3600) : '—'} m³/h`, 'sch-value', 'start');
  s.text(cx + 12, 212, `ΔT_air ${st.dTair} K`, 'sch-hint', 'start');
  return s.svg();
}
