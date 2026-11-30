/** Motor Driver Power — page module: definition, theory and the loss breakdown feeding the thermal ladder. */

import type { CalcModule } from '@/core/calc/page';
import type { CalcReport } from '@/core/calc/types';
import { Schematic } from '@/core/schematic/schematic';
import { thermalLadder } from '@/core/schematic/thermal';
import { si } from '@/core/units';
import { drvOf } from '../h-bridge-selection/bridge-fields';
import type { BridgeOut } from '../h-bridge-selection/model';
import { def, type MdpState } from './def';
import { theory } from './theory';

const W = 440;
const H = 250;

function diagram(s: MdpState, r: CalcReport): SVGSVGElement {
  const det = r.ok ? (r.details as { o: BridgeOut; d: number; dI: number; iM: number; thJA: number } | undefined) : undefined;
  const o = det?.o;
  const sch = new Schematic(W, H);
  const ic = s.build === 'ic';
  const drv = drvOf(s);
  const hot = !!o && o.tj > s.tjMax + 1e-9;

  // left: the dissipating part and its loss breakdown as bars
  const bx = 8;
  const by = 24;
  const bw = 232;
  const bh = H - 44;
  // a frame, not a part: the bars and their labels sit inside it
  sch.box(bx, by, bw, bh, ic ? (drv ? drv.label.replace(/ \(per bridge\)/, '') : 'Custom driver IC') : `Discrete bridge · hottest ${o?.hottest ?? 'FET'}`, hot ? 'hl' : '');
  const sel = o ? (ic ? null : o.sw.find((w) => w.name === o.hottest)) : null;
  const items: [string, number][] = o
    ? sel
      ? [['Conduction', sel.cond], ['Switching', sel.sw], ['Dead time', sel.dt]]
      : [['Conduction', o.cond], ['Switching', o.swLoss], ['Dead time', o.dt], ['Quiescent', o.q]]
    : [];
  // thermal runaway leaves the temperature-dependent loss infinite: draw it as a full bar marked "runaway"
  const pmax = Math.max(...items.map((x) => (Number.isFinite(x[1]) ? x[1] : 0)), 1e-12);
  const x0 = bx + 82;
  const barW = 84;
  items.forEach(([name, v], j) => {
    const y = by + 36 + j * 28;
    sch.text(x0 - 6, y + 4, name, 'sch-label', 'end');
    sch.shape('rect', { x: x0, y: y - 7, width: Number.isFinite(v) ? Math.max((barW * v) / pmax, 1) : barW, height: 12, class: 'sch-headfill', opacity: 0.75 });
    sch.text(x0 + barW + 6, y + 4, Number.isFinite(v) ? si(v, 'W', 3) : 'runaway', `sch-value ${Number.isFinite(v) ? '' : 'hl'}`.trim(), 'start');
  });
  const yInfo = by + 36 + 4 * 28;
  sch.text(bx + 10, yInfo, `${si(s.vs, 'V', 3)} · ${si(det?.iM ?? s.iM, 'A', 3)}${s.solveFor === 'iM' ? ' (max)' : ''}`, `sch-value ${s.solveFor === 'iM' ? 'solved' : ''}`.trim(), 'start');
  sch.text(bx + 10, yInfo + 17, det ? `D ${(det.d * 100).toFixed(0)} % · ΔI ${si(det.dI, 'A', 3)} · ${s.decay} decay` : `${s.decay} decay`, 'sch-hint', 'start');

  // right: thermal circuit (style guide §7a)
  const p = o ? (sel ? sel.total : o.total) : NaN;
  const th = s.solveFor === 'thJA' ? det?.thJA ?? NaN : s.thJA;
  const lad = thermalLadder(sch, {
    x: 268,
    y: 4,
    w: 168,
    h: H - 8,
    source: { label: 'P_D', value: o && Number.isFinite(p) ? si(p, 'W', 3) : o ? 'runaway' : '—', tone: hot ? 'hl' : '' },
    steps: [{ label: ic ? 'θ_JA' : 'θ_JA (each)', value: Number.isFinite(th) ? `${th.toPrecision(3)} °C/W` : '—', tone: s.solveFor === 'thJA' ? 'solved' : '' }],
    nodes: [
      { name: 'T_J', temp: o && Number.isFinite(o.tj) ? `${o.tj.toFixed(0)} °C` : '—', tone: s.solveFor === 'tj' ? 'solved' : hot ? 'hl' : '' },
      { name: 'T_A', temp: `${s.ta.toFixed(0)} °C` },
    ],
    column: 0.42,
    hint: `T_J,max ${s.tjMax} °C`,
  });
  const [ex, ey] = lad.sourceIn;
  sch.arrow([bx + bw, ey], [ex - 2, ey], { tone: hot ? 'hl' : '', dashed: true });
  return sch.svg();
}

const mod: CalcModule = {
  def,
  theory,
  diagram: { title: 'Diagram', draw: (s: MdpState, r) => diagram(s, r) },
};

export default mod;
