/** Supercapacitor backup circuit: failing supply → OR diode → cell stack (ESR, balancing) → converter / load. */

import type { CalcReport } from '@/core/calc/types';
import { Schematic } from '@/core/schematic/schematic';
import { si } from '@/core/units';
import { type ScState, fT } from './def';

export function scCircuit(s: ScState, r: CalcReport): SVGSVGElement {
  const d = r.ok ? (r.details as Record<string, number> | undefined) : undefined;
  const W = 440;
  const top = 58;
  const bot = 206;
  const sch = new Schematic(W, bot + 18);
  const sv = s.solveFor;
  const warn = (re: RegExp) => r.warnings.some((w) => re.test(w));

  // supply and OR-ing diode
  const xs = 62;
  sch.source(xs, top, bot, { kind: 'step', label: 'V_in', value: 'fails', tone: 'muted' });
  const xn = 160;
  sch.diode([xs, top], [118, top], { tone: 'muted' });
  sch.wire([[118, top], [xn, top]]).dot(xn, top);
  sch.wire([[xs, bot], [xn, bot]]).dot(xn, bot);
  const vTone = sv === 'vStart' ? 'solved' : warn(/Over-voltage/) ? 'hl' : '';
  sch.text(xn - 8, top - 12, `V_start ${si(d ? d.vStart : s.vStart, 'V', 3)}`, `sch-label ${vTone}`.trim(), 'end');

  // the stack: ESR on top, then up to three cells
  const cTone = sv === 'cCell' ? 'solved' : '';
  const shown = Math.min(s.ns, 3);
  const yEsr = top + 40;
  sch.resistor([xn, top], [xn, yEsr], { label: 'ESR', value: si(s.esrCell, 'Ω', 3), body: 26, flip: true });
  const seg = (bot - yEsr) / shown;
  for (let k = 0; k < shown; k++) {
    const a = yEsr + k * seg;
    const b = a + seg;
    const gap = s.ns > 3 && k === 1;
    if (gap) {
      sch.wire([[xn, a], [xn, a + seg * 0.25]]).wire([[xn, b - seg * 0.25], [xn, b]]);
      sch.text(xn, (a + b) / 2 + 5, '⋮', 'sch-label');
    } else sch.capacitor([xn, a], [xn, b], k === 0 ? { label: 'C_cell', value: si(d ? d.cCell : s.cCell, 'F', 3), tone: cTone, flip: true } : { tone: cTone });
    if (s.ns > 1 && !gap) {
      // balancing resistor across the cell
      const xr = xn + 34;
      sch.wire([[xn, a + 4], [xr, a + 4]]).wire([[xn, b - 4], [xr, b - 4]]);
      sch.resistor([xr, a + 4], [xr, b - 4], { body: Math.min(24, seg - 16) });
      sch.dot(xn, a + 4).dot(xn, b - 4);
    }
  }
  if (s.ns > 1) sch.text(xn + 50, yEsr + 14, 'balance', 'sch-hint', 'start');
  sch.text(xn - 30, bot - 8, `${s.ns}s × ${s.np}p`, 'sch-hint', 'end');

  // load side
  const xl = 260;
  const minTone = sv === 'vMin' ? 'solved' : warn(/collapses/) ? 'hl' : '';
  sch.wire([[xn, top], [xl, top]]);
  if (s.load === 'cp') {
    sch.wire([[xl, top], [xl + 30, top], [xl + 30, top + 30]]);
    sch.block(xl, top + 30, 64, 52, { label: 'DC-DC', value: `η ${s.eta} %` });
    sch.wire([[xl + 64, top + 56], [xl + 92, top + 56]]);
    sch.block(xl + 92, top + 30, 80, 52, { label: 'Load', value: si(s.pOut, 'W', 3) });
    sch.wire([[xl + 30, top + 82], [xl + 30, bot], [xn, bot]]);
    sch.wire([[xl + 132, top + 82], [xl + 132, bot], [xl + 30, bot]]);
  } else {
    sch.wire([[xl, top], [xl + 60, top], [xl + 60, top + 30]]);
    sch.block(xl + 20, top + 30, 80, 52, { label: 'Load', value: si(s.iLoad, 'A', 3) });
    sch.wire([[xl + 60, top + 82], [xl + 60, bot], [xn, bot]]);
  }
  sch.text(xl - 4, top - 8, `V_min ${si(d ? d.vMin : s.vMin, 'V', 3)}`, `sch-label ${minTone}`.trim(), 'end');
  const tTone = sv === 't' ? 'solved' : '';
  sch.text(W - 8, 20, `t_hold ${d ? fT(d.t) : '—'}`, `sch-label ${tTone}`.trim(), 'end');
  if (d) sch.text(W - 8, 36, `C ${si(d.c, 'F', 3)} · R ${si(d.r, 'Ω', 3)}`, 'sch-hint', 'end');
  return sch.svg();
}
