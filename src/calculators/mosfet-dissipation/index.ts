/** MOSFET Power Dissipation — page module: definition, theory and a drawing of the half-bridge + thermal path. */

import type { CalcModule } from '@/core/calc/page';
import type { CalcReport } from '@/core/calc/types';
import { Schematic } from '@/core/schematic/schematic';
import { thermalLadder } from '@/core/schematic/thermal';
import { si } from '@/core/units';
import { def, type FetState } from './def';
import type { FetResult } from './model';
import { theory } from './theory';

const W = 460;
const H = 266;

function diagram(st: FetState, r: CalcReport): SVGSVGElement {
  const d = r.ok ? (r.details as (FetResult & { inputs: { rth: number } }) | undefined) : undefined;
  const solvedOk = d && !r.status?.text.startsWith('NO');
  const s = new Schematic(W, H);
  const sw = st.role === 'switch';
  const x = 150; // drain/source column of both FETs
  const yTop = 34;
  const ySw = 136;
  const yGnd = 236;

  // the leg: buck = control FET on top, rectifier below; boost = control FET below, rectifier on top
  const buck = st.topo !== 'boost';
  const anaTop = buck ? sw : !sw; // where the analysed FET sits
  const rectTop = !buck; // where the rectifier sits
  const diode = sw && st.rect === 'diode';
  s.wire([[x, yTop], [x, 62]]);
  s.text(x - 6, yTop - 4, `${buck ? 'V_in' : 'V_out'} ${si(st.v, 'V', 3)}`, 'sch-label', 'end');
  s.dot(x, yTop);
  const name = st.part === 'Custom' ? 'FET' : st.part.split(' · ')[0];
  const fetOpts = (top: boolean) =>
    top === anaTop
      ? { label: name, value: `${si(st.rds25, 'Ω', 3)} @25 °C` }
      : { label: top === rectTop ? 'Q_sync' : 'Q_ctrl', tone: 'muted' };
  const gates: [number, number, boolean][] = [];
  for (const top of [true, false]) {
    const yc = top ? 92 : 196;
    const yA = top ? 62 : ySw + 30; // upper lead end
    const yB = top ? ySw - 14 : yGnd - 10; // lower lead end
    if (diode && top === rectTop) {
      // Schottky rectifier: anode at the lower node, cathode at the upper one
      s.diode([x, yB], [x, yA], { kind: 'schottky', label: 'D', value: 'Schottky', tone: 'muted' });
    } else {
      const q = s.mosfet(x - 10, yc, fetOpts(top));
      gates.push([q.g[0], q.g[1], top === anaTop || (sw && top !== rectTop)]);
    }
  }
  s.wire([[x, ySw - 14], [x, ySw + 30]]).wire([[x, yGnd - 10], [x, yGnd]]).ground(x, yGnd);
  s.dot(x, ySw);
  s.inductor([x, ySw], [x + 74, ySw], { tone: st.solveFor === 'iL' ? 'solved' : '' });
  s.wire([[x + 74, ySw], [x + 84, ySw]]);
  s.text(x + 88, ySw + 4, buck ? 'V_out' : 'V_in', 'sch-hint', 'start');
  s.text(x + 10, ySw + 20, `I_L ${si(st.iL, 'A', 3)} ± ${si(st.dIL / 2, 'A', 2)}`, `sch-value ${st.solveFor === 'iL' ? 'solved' : ''}`.trim(), 'start');

  // gate drivers with the resistances that set the edges (the analysed FET's drive is drawn solid)
  for (const [gx, gy, on] of gates) {
    const rx = gx - 44;
    s.resistor([rx, gy], [gx, gy], { label: on ? 'R_G' : '', value: on ? `${si(st.rgExt + st.rgInt, 'Ω', 2)}` : undefined, body: 26, tone: on ? '' : 'muted' });
    s.block(rx - 40, gy - 11, 40, 22, { label: 'DRV', tone: on ? '' : 'muted' });
  }
  s.text(56, yGnd + 2, `V_drv ${si(st.vdrv, 'V', 3)}`, 'sch-value', 'middle');
  s.text(56, yGnd + 18, `${si(st.fsw, 'Hz', 3)} · D ${st.duty.toFixed(0)} %`, `sch-value ${st.solveFor === 'fsw' ? 'solved' : ''}`.trim(), 'middle');

  // thermal circuit on the right (style guide §7a): P_D at the bottom, up through R_θ to the ambient air
  const tj = d ? d.tj : NaN;
  const hot = Number.isFinite(tj) && tj > st.tjMax;
  const tjTone = st.solveFor === 'tj' ? 'solved' : hot ? 'hl' : '';
  const rtone = (k: string) => (st.solveFor === k ? 'solved' : '');
  const fmt = (v: number) => (Number.isFinite(v) ? `${v.toPrecision(3)} °C/W` : '—');
  const p = d?.loss.total ?? NaN;
  const ja = st.path === 'ja';
  const lad = thermalLadder(s, {
    x: 292,
    y: 4,
    w: 164,
    h: H - 8,
    source: { label: 'P_D', value: d ? si(p, 'W', 3) : '—', tone: hot ? 'hl' : '' },
    steps: ja
      ? [{ label: 'R_θJA', value: fmt(st.solveFor === 'rthJA' ? (solvedOk ? st.rthJA : NaN) : st.rthJA), tone: rtone('rthJA') }]
      : [
          { label: 'R_θJC', value: fmt(st.rthJC) },
          { label: 'R_θCS', value: fmt(st.rthCS) },
          { label: 'R_θSA', value: fmt(st.solveFor === 'rthSA' ? (solvedOk ? st.rthSA : NaN) : st.rthSA), tone: rtone('rthSA') },
        ],
    nodes: [
      { name: 'T_J', temp: solvedOk ? `${tj.toFixed(0)} °C` : '—', tone: tjTone },
      ...(ja ? [] : [{ name: 'T_C', temp: solvedOk ? `${(tj - p * st.rthJC).toFixed(0)} °C` : '—' }, { name: 'T_S', temp: solvedOk ? `${(st.ta + p * st.rthSA).toFixed(0)} °C` : '—' }]),
      { name: 'T_A', temp: `${st.ta.toFixed(0)} °C` },
    ],
    column: 0.4,
  });
  // heat from the analysed FET (its lower lead) to the heat source of the thermal circuit
  const fy = (anaTop ? 92 : 196) + 22;
  const xh = 276;
  const [ex, ey] = lad.sourceIn;
  s.dot(x, fy, hot ? 'hl' : '');
  s.shape('path', { d: `M ${x} ${fy} L ${xh} ${fy} L ${xh} ${ey}`, class: `sch-arrow dashed ${hot ? 'hl' : ''}`.trim(), fill: 'none' }, 'back');
  s.arrow([xh, ey], [ex - 2, ey], { tone: hot ? 'hl' : '', dashed: true });
  return s.svg();
}

const mod: CalcModule = {
  def,
  theory,
  diagram: { title: 'Circuit', draw: (s: FetState, r) => diagram(s, r) },
};

export default mod;
