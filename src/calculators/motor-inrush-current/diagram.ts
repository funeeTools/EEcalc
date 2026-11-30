/** AC: supply → protective device → contactor → locked-rotor R + jX of one phase. DC: ramped source → R, L → back-EMF (Circuit tab). */

import type { CalcReport } from '@/core/calc/types';
import { Schematic } from '@/core/schematic/schematic';
import { si } from '@/core/units';
import type { InState } from './def';

export function inrushCircuit(st: InState, r: CalcReport): SVGSVGElement {
  const s = new Schematic(460, 230);
  const top = 70;
  const bot = 190;
  const res = (k: string) => r.results.find((x) => x.key === k);
  if (st.kind === 'ac') {
    const d = r.ok ? (r.details as { iLR: number; iPk: number; tau: number; xr: number }) : undefined;
    s.source(36, top, bot, { kind: 'ac' });
    s.text(36, top - 26, 'V_L/√3', 'sch-label').text(36, top - 12, si(st.vl / Math.sqrt(3), 'V', 3), 'sch-value');
    s.wire([[36, top], [70, top]]);
    s.block(70, top - 16, 64, 32, { label: 'SCPD' });
    s.wire([[134, top], [160, top]]);
    s.switch([160, top], [210, top], { label: 'K', closed: true });
    s.wire([[210, top], [236, top]]);
    s.resistor([236, top], [306, top], { label: 'R_LR' });
    s.inductor([306, top], [376, top], { label: 'X_LR', value: `X/R ${d ? d.xr.toFixed(2) : '—'}` });
    s.wire([[376, top], [420, top], [420, bot], [36, bot]]);
    s.shape('rect', { x: 226, y: top - 46, width: 160, height: 66, class: 'sch-line muted', fill: 'none', 'stroke-dasharray': '4 3' }, 'back');
    s.arrow([150, top + 24], [200, top + 24], { tone: 'hl' });
    s.text(150, top + 50, `I_LR ${d ? si(d.iLR, 'A', 3) : '—'} rms`, 'sch-value', 'start');
    s.text(150, top + 68, `first peak ${d ? si(d.iPk, 'A', 3) : '—'}`, 'sch-value hl', 'start');
    s.text(150, top + 86, `τ ${d ? si(d.tau, 's', 2) : '—'} (DC offset)`, 'sch-hint', 'start');
    s.text(306, top + 36, 'motor at standstill', 'sch-hint');
    s.text(230, bot + 26, 'one phase (star equivalent)', 'sch-hint');
  } else {
    const d = r.ok ? (r.details as { iStall: number; ipk: number; tr: number; wEnd: number }) : undefined;
    const trTone = st.solveFor === 'tr' ? 'solved' : '';
    s.source(40, top, bot, { kind: 'dc' });
    s.text(40, top - 26, 'V', 'sch-label').text(40, top - 12, si(st.v, 'V', 3), 'sch-value');
    s.wire([[40, top], [80, top]]);
    s.block(80, top - 18, 86, 36, { label: 'ramp', value: d ? si(d.tr, 's', 3) : '—', tone: trTone });
    s.wire([[166, top], [190, top]]);
    s.resistor([190, top], [260, top], { label: 'R', value: si(st.r, 'Ω', 3) });
    s.inductor([260, top], [330, top], { label: 'L', value: si(st.l, 'H', 3) });
    s.wire([[330, top], [400, top], [400, bot - 46]]);
    s.shape('circle', { cx: 400, cy: bot - 26, r: 20, class: 'sch-line', fill: 'none' });
    s.text(400, bot - 21, 'M', 'sch-label');
    s.text(372, bot - 22, 'E = K·ω', 'sch-hint', 'end');
    s.wire([[400, bot - 6], [400, bot], [40, bot]]);
    const pkTone = st.solveFor === 'ipk' ? 'solved' : '';
    s.arrow([200, top + 26], [250, top + 26]);
    s.text(130, top + 52, `I_pk ${d ? si(d.ipk, 'A', 3) : '—'}`, `sch-value ${pkTone}`.trim(), 'start');
    s.text(130, top + 70, `stall V/R ${d ? si(d.iStall, 'A', 3) : '—'}`, 'sch-hint', 'start');
    void res;
  }
  return s.svg();
}
