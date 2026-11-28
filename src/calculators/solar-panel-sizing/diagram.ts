/** Stand-alone PV block diagram: array → controller → DC bus with battery, DC loads and inverter (live values). */

import type { CalcReport } from '@/core/calc/types';
import { Schematic } from '@/core/schematic/schematic';
import { si } from '@/core/units';
import { battery } from '../battery-life/diagram';
import type { SolarState } from './def';

const fWh = (wh: number) => (Math.abs(wh) >= 1e4 ? `${+(wh / 1000).toPrecision(3)} kWh` : `${+wh.toPrecision(3)} Wh`);

export function solarDiagram(s: SolarState, r: CalcReport): SVGSVGElement {
  const d = r.ok ? (r.details as Record<string, number> | undefined) : undefined;
  const W = 440;
  const H = 250;
  const sch = new Schematic(W, H);
  const sv = s.solveFor;
  const hasAc = Array.isArray(s.loads) && s.loads.some((l) => l.kind === 'ac');
  const warn = (re: RegExp) => r.warnings.some((w) => re.test(w));

  // PV array (a small grid of cells) and its label
  const aTone = sv !== 'eMax' ? 'solved' : warn(/covers only/) ? 'hl' : '';
  const ax = 14;
  const ay = 34;
  sch.block(ax, ay, 104, 60, { tone: aTone });
  for (let i = 1; i < 4; i++) sch.shape('line', { x1: ax + (104 * i) / 4, y1: ay + 4, x2: ax + (104 * i) / 4, y2: ay + 56, class: 'sch-line' });
  sch.shape('line', { x1: ax + 4, y1: ay + 30, x2: ax + 100, y2: ay + 30, class: 'sch-line' });
  sch.text(ax + 52, ay - 20, d ? `${d.nMod} × ${si(s.pMod, 'W', 3)}` : 'PV array', `sch-label ${aTone}`.trim());
  sch.text(ax + 52, ay - 6, `P_STC ${d ? si(d.pArray, 'W', 3) : '—'}`, `sch-value ${aTone}`.trim());
  sch.text(ax + 52, ay + 76, `PSH ${s.psh} h · T_cell ${d ? d.tCell.toFixed(0) : '—'} °C`, 'sch-hint');

  // controller
  const cx = 170;
  const cw = 92;
  sch.wire([[ax + 104, ay + 30], [cx, ay + 30]]);
  sch.block(cx, ay + 6, cw, 48, { label: s.ctrl === 'mppt' ? 'MPPT' : 'PWM', value: d ? `I ${si(d.iOut, 'A', 3)}` : '', tone: warn(/PWM uses only|hot days/) ? 'hl' : '' });
  if (d) sch.text(cx + cw / 2, ay - 6, `${fWh(d.pArray * d.yieldPerW)}/day in`, 'sch-value');

  // DC bus
  const bus = 140;
  const xb = 60;
  const xEnd = W - 20;
  sch.wire([[cx + cw / 2, ay + 54], [cx + cw / 2, bus]]).dot(cx + cw / 2, bus);
  sch.wire([[xb, bus], [xEnd, bus]]);
  sch.text(xEnd, bus - 6, `${si(s.vSys, 'V', 3)} bus`, 'sch-hint', 'end');

  // battery
  const bTone = sv === 'pArray' ? 'solved' : '';
  const dTone = sv !== 'pArray' ? 'solved' : '';
  battery(sch, xb, bus, H - 26, bTone);
  sch.wire([[xb, H - 26], [xb, H - 22]]).ground(xb, H - 22);
  sch.dot(xb, bus);
  const yc = (bus + H - 26) / 2;
  sch.text(xb + 22, yc - 6, `C ${d ? `${+d.cBatt.toPrecision(3)} Ah` : '—'}`, `sch-label ${bTone}`.trim(), 'start');
  sch.text(xb + 22, yc + 9, `N_d ${d ? `${+d.days.toPrecision(3)} days` : '—'}`, `sch-value ${dTone}`.trim(), 'start');
  sch.text(xb + 22, yc + 24, `DoD ${s.dod} %`, 'sch-hint', 'start');

  // loads
  const eTone = sv === 'eMax' ? 'solved' : '';
  const ly = 176;
  const lh = 46;
  if (hasAc) {
    const xd = 186;
    sch.wire([[xd + 40, bus], [xd + 40, ly]]).dot(xd + 40, bus);
    sch.block(xd, ly, 80, lh, { label: 'DC loads', value: d ? `${fWh(d.eDc)}/d` : '' });
    const xi = 282;
    sch.wire([[xi + 32, bus], [xi + 32, ly]]).dot(xi + 32, bus);
    sch.block(xi, ly, 64, lh, { label: 'Inverter', value: `η ${s.etaInv} %` });
    sch.wire([[xi + 64, ly + lh / 2], [xi + 76, ly + lh / 2]]);
    sch.block(xi + 76, ly, 76, lh, { label: 'AC loads', value: d ? `${fWh(d.eAc)}/d` : '' });
  } else {
    const xd = 236;
    sch.wire([[xd + 60, bus], [xd + 60, ly]]).dot(xd + 60, bus);
    sch.block(xd, ly, 120, lh, { label: 'DC loads', value: d ? `${fWh(d.eDc)}/d` : '' });
  }
  sch.text(W - 8, 18, sv === 'eMax' ? `E_max ${d ? fWh(d.eMax) : '—'}/day` : `E_load ${d ? fWh(d.eLoad) : '—'}/day`, `sch-label ${eTone}`.trim(), 'end');
  return sch.svg();
}
