/** Thevenin battery model: V_oc behind the cell resistance and the interconnect, feeding the load. */

import type { CalcReport } from '@/core/calc/types';
import { Schematic } from '@/core/schematic/schematic';
import { si } from '@/core/units';
import { battery } from '../battery-life/diagram';
import type { BirState } from './def';

export function birCircuit(s: BirState, r: CalcReport): SVGSVGElement {
  const d = r.ok ? (r.details as Record<string, number> | undefined) : undefined;
  const W = 440;
  const top = 64;
  const bot = 184;
  const sch = new Schematic(W, bot + 30);
  const sv = r.solveFor ?? s.solveFor;
  const warn = (re: RegExp) => r.warnings.some((w) => re.test(w));
  const step = s.rMode === 'step';

  // the pack, drawn as one Thevenin source inside a dashed box
  const xb = 64;
  sch.box(16, top - 40, 206, bot - top + 64, `Pack ${s.ns}s${s.np}p`);
  battery(sch, xb, top, bot);
  sch.text(xb + 22, (top + bot) / 2 + 4, `V_oc ${d ? si(d.vocP, 'V', 4) : si(s.ns * s.vOc, 'V', 3)}`, 'sch-value', 'start');
  const rTone = sv === 'rCell' || step ? 'solved' : '';
  sch.resistor([xb, top], [146, top], { label: 'R_int', value: `${s.ns} × ${si(d ? d.rCell : s.rCell, 'Ω', 3)}${s.np > 1 ? ` / ${s.np}` : ''}`, tone: rTone, body: 34 });
  sch.resistor([146, top], [214, top], { label: 'R_x', value: si(s.rx, 'Ω', 3), body: 30, tone: 'muted' });
  sch.terminal(222, top).terminal(222, bot);
  sch.wire([[xb, bot], [222, bot]]);

  // load
  const xl = 340;
  const vTone = sv === 'vLoad' ? 'solved' : warn(/below its/) ? 'hl' : '';
  const iTone = sv === 'iLoad' ? 'solved' : '';
  sch.wire([[226, top], [xl, top]]).wire([[226, bot], [xl, bot]]);
  sch.block(xl - 30, top + 26, 60, bot - top - 52, { label: 'Load', value: d ? si(d.iLoad * d.vLoad, 'W', 3) : '' });
  sch.wire([[xl, top], [xl, top + 26]]).wire([[xl, bot - 26], [xl, bot]]);
  sch.arrow([250, top - 12], [290, top - 12], { tone: iTone });
  sch.text(296, top - 8, `I ${d ? si(d.iLoad, 'A', 3) : '—'}`, `sch-label ${iTone}`.trim(), 'start');
  // terminal voltage
  sch.arrow([262, bot - 8], [262, top + 8], { tone: vTone });
  sch.text(270, (top + bot) / 2 - 4, 'V_load', `sch-label ${vTone}`.trim(), 'start');
  sch.text(270, (top + bot) / 2 + 11, d ? si(d.vLoad, 'V', 4) : '—', `sch-value ${vTone}`.trim(), 'start');
  if (d) sch.text(W - 8, 18, `P_loss ${si(d.pLoss, 'W', 3)} · I_sc ${si(d.iSc, 'A', 3)}`, 'sch-hint', 'end');
  if (step) sch.text(120, bot + 18, `step: ${si(s.v1, 'V', 4)} @ ${si(s.i1, 'A', 3)} → ${si(s.v2, 'V', 4)} @ ${si(s.i2, 'A', 3)}`, 'sch-hint', 'middle');
  return sch.svg();
}
