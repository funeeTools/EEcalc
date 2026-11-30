/** Battery Runtime (Motor) — page module: definition, theory and a battery → driver → motor drawing with the currents. */

import type { CalcModule } from '@/core/calc/page';
import type { CalcReport } from '@/core/calc/types';
import { Schematic } from '@/core/schematic/schematic';
import { si } from '@/core/units';
import { fCap, fT } from '../battery-life/def';
import { battery } from '../battery-life/diagram';
import { type BrmState, def } from './def';
import { theory } from './theory';

function diagram(s: BrmState, r: CalcReport): SVGSVGElement {
  const d = r.ok ? (r.details as { iBat: number; vBat: number; cap: number; t: number; loads: number[] } | undefined) : undefined;
  const W = 440;
  const loads = s.loads.slice(0, 4);
  const rowH = 52;
  const H = Math.max(200, 40 + loads.length * rowH + 30);
  const sch = new Schematic(W, H);
  const xb = 52;
  const top = 46;
  const bot = H - 30;
  const capTone = s.solveFor === 'cap' ? 'solved' : '';
  battery(sch, xb, top, bot, capTone);
  sch.text(xb, top - 26, `${s.ns}S pack`, `sch-label ${capTone}`.trim());
  sch.text(xb, top - 11, s.solveFor === 'cap' ? (d ? fCap(d.cap) : '—') : fCap(s.cap), `sch-value ${capTone}`.trim());
  sch.text(xb + 22, (top + bot) / 2 + 4, si(s.ns * s.vNom, 'V', 3), 'sch-value', 'start');
  const xBus = 150;
  sch.wire([[xb, top], [xBus, top]]).wire([[xb, bot], [xBus, bot]]);
  if (d) {
    sch.arrow([xb + 26, top - 18], [xb + 60, top - 18]);
    sch.text(xb + 64, top - 14, `I_bat ${si(d.iBat, 'A', 3)}`, 'sch-label', 'start');
  }
  sch.wire([[xBus, top], [xBus, top + 14 + (loads.length - 1) * rowH]]).wire([[xBus, bot], [xBus, top + 34 + (loads.length - 1) * rowH]]);
  loads.forEach((l, j) => {
    const y = top + 14 + j * rowH;
    const yR = y + 20;
    sch.dot(xBus, y).dot(xBus, yR);
    const ib = d?.loads[j];
    if (l.kind === 'motor') {
      sch.wire([[xBus, y], [204, y]]).wire([[xBus, yR], [204, yR]]);
      sch.block(204, y - 10, 62, 40, { label: 'PWM', value: `η ${l.eff} %` });
      sch.wire([[266, y + 10], [276, y + 10]]);
      sch.circleSym([276, y + 10], [308, y + 10], 'M');
      sch.text(316, y + 6, ((n) => (n.length > 14 ? `${n.slice(0, 13)}…` : n))(l.name || 'Motor'), 'sch-label', 'start');
      sch.text(316, y + 21, `${si(l.i, 'A', 3)} · ${si(l.v, 'V', 3)} · ${+l.duty.toPrecision(3)} %`, 'sch-hint', 'start');
    } else {
      sch.wire([[xBus, y], [204, y]]).wire([[xBus, yR], [204, yR]]);
      sch.block(204, y - 10, 62, 40, { label: 'Load' });
      sch.text(276, y + 6, (l.name || 'Load').slice(0, 20), 'sch-label', 'start');
      sch.text(276, y + 21, `${si(l.i, 'A', 3)} · ${+l.duty.toPrecision(3)} %`, 'sch-hint', 'start');
    }
    if (ib != null) sch.text(xBus + 6, y - 5, si(ib, 'A', 3), 'sch-hint', 'start');
  });
  if (s.loads.length > loads.length) sch.text(260, H - 8, `+ ${s.loads.length - loads.length} more`, 'sch-hint');
  const tTone = s.solveFor === 'tRun' ? 'solved' : '';
  sch.text(W - 8, 18, `t ${d ? fT(d.t) : '—'}`, `sch-label ${tTone}`.trim(), 'end');
  sch.text(xb, bot + 20, `cutoff ${si(s.vCut, 'V', 3)}`, 'sch-hint');
  return sch.svg();
}

const mod: CalcModule = {
  def,
  theory,
  diagram: { title: 'Diagram', draw: (s: BrmState, r) => diagram(s, r) },
};

export default mod;
