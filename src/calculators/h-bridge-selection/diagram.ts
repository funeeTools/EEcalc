/** H-bridge drawing: four switches around the motor, the conducting path for forward / reverse / brake / coast. */

import type { CalcReport } from '@/core/calc/types';
import { type Pt, Schematic } from '@/core/schematic/schematic';
import { si } from '@/core/units';
import { drvOf } from './bridge-fields';
import type { HbPath, HbState } from './def';
import type { SwName } from './model';

const ON: Record<HbPath, SwName[]> = { fwd: ['HS-A', 'LS-B'], rev: ['HS-B', 'LS-A'], brake: ['LS-A', 'LS-B'], coast: [] };
const CAPTION: Record<HbPath, string> = { fwd: 'Forward: HS-A + LS-B on', rev: 'Reverse: HS-B + LS-A on', brake: 'Brake: both low sides on', coast: 'Coast: all off, current in the body diodes' };

export function hbDiagram(s: HbState, r: CalcReport): SVGSVGElement {
  const d = r.ok ? (r.details as { vBus: number; iPkReq?: number; tj: number; iCont: number } | undefined) : undefined;
  const W = 440;
  const H = 264;
  const sch = new Schematic(W, H);
  const xa = 150;
  const xb = 330;
  const yTop = 40;
  const yHs = 86;
  const yMid = 136;
  const yLs = 186;
  const yGnd = 236;
  const on = ON[s.path] ?? ON.fwd;
  const drv = drvOf(s);
  const ic = s.build === 'ic';
  const rOf = (n: string) => (ic ? (n.startsWith('HS') ? s.rHs : s.rLs) : s.rds);

  // driver outline
  // caption at the bottom middle, between the legs, where no current path runs
  sch.box(xa - 34, yTop + 10, xb - xa + 68, yGnd - yTop - 22, undefined, 'muted');
  sch.text((xa + xb) / 2, yGnd - 20, ic ? (drv ? drv.label.replace(/ \(per bridge\)/, '') : 'Custom driver') : 'Discrete MOSFETs', 'sch-caption');

  // supply
  const xs = 46;
  sch.wire([[xs, yTop], [xb, yTop]]).wire([[xs, yGnd], [xb, yGnd]]);
  sch.source(xs, yTop, yGnd);
  sch.text(xs - 6, yTop - 10, `V_M ${si(s.vs, 'V', 3)}`, 'sch-label', 'start');
  sch.ground(xs, yGnd);
  sch.dot(xa, yTop).dot(xa, yGnd);

  const fet = (x: number, y: number, name: SwName, mirror: boolean) => {
    const isOn = on.includes(name);
    const q = sch.mosfet(mirror ? x + 10 : x - 10, y, { mirror, label: name, value: isOn ? (drv?.kind === 'bjt' ? 'on' : si(rOf(name), 'Ω', 3)) : 'off', tone: isOn ? '' : 'muted' });
    return q;
  };
  fet(xa, yHs, 'HS-A', false);
  fet(xa, yLs, 'LS-A', false);
  fet(xb, yHs, 'HS-B', true);
  fet(xb, yLs, 'LS-B', true);
  for (const x of [xa, xb]) sch.wire([[x, yTop], [x, yHs - 30]]).wire([[x, yHs + 30], [x, yLs - 30]]).wire([[x, yLs + 30], [x, yGnd]]);
  sch.dot(xa, yMid).dot(xb, yMid);
  sch.text(xa - 8, yMid + 4, 'A', 'sch-label', 'end');
  sch.text(xb + 8, yMid + 4, 'B', 'sch-label', 'start');

  // motor between the two half-bridge outputs
  sch.wire([[xa, yMid], [xa + 40, yMid]]).wire([[xb - 40, yMid], [xb, yMid]]);
  sch.circleSym([xa + 40, yMid], [xb - 40, yMid], 'M');

  // current path
  const P: Record<HbPath, Pt[]> = {
    fwd: [[xa, yTop], [xa, yMid], [xb, yMid], [xb, yGnd]],
    rev: [[xb, yTop], [xb, yMid], [xa, yMid], [xa, yGnd]],
    brake: [[xa, yGnd], [xa, yMid], [xb, yMid], [xb, yGnd], [xa, yGnd]],
    coast: [[xa, yGnd], [xa, yMid], [xb, yMid], [xb, yTop]],
  };
  const path = P[s.path] ?? P.fwd;
  // the conducting path as a translucent green band over the wires, one segment at a time (thin bboxes), broken
  // around the motor symbol (the box fill hides anything drawn in the back layer)
  const band = (a: Pt, b: Pt) => sch.shape('line', { x1: a[0], y1: a[1], x2: b[0], y2: b[1], class: 'sch-line solved', 'stroke-width': 6, opacity: 0.4, 'stroke-linecap': 'round', 'stroke-dasharray': s.path === 'coast' ? '6 5' : 'none' });
  for (let k = 0; k + 1 < path.length; k++) {
    const [a, b] = [path[k], path[k + 1]];
    if (a[1] === yMid && b[1] === yMid) {
      const [l, r] = a[0] < b[0] ? [a, b] : [b, a];
      band(l, [xa + 40, yMid]);
      band([xb - 40, yMid], r);
    } else band(a, b);
  }
  const right = s.path !== 'rev';
  const ya = yMid - 24;
  sch.arrow(right ? [xa + 62, ya] : [xb - 62, ya], right ? [xb - 62, ya] : [xa + 62, ya], { tone: 'solved' });
  sch.text((xa + xb) / 2, ya - 8, d ? `I ${si(d.iCont, 'A', 3)}` : 'I', `sch-value ${s.solveFor === 'iCont' ? 'solved' : ''}`.trim());

  // requirements
  sch.text(W - 6, 18, d ? `V_bus,max ${si(d.vBus, 'V', 3)} · I_pk ${si(d.iPkReq ?? 0, 'A', 3)}` : '—', 'sch-label', 'end');
  const hot = d && Number.isFinite(d.tj) && d.tj > s.tjMax;
  sch.text((xa + xb) / 2, yMid + 34, d ? `T_J ${Number.isFinite(d.tj) ? d.tj.toFixed(0) : '∞'} °C` : 'T_J —', `sch-value ${s.solveFor === 'tj' ? 'solved' : hot ? 'hl' : ''}`.trim());
  sch.text((xa + xb) / 2, H - 8, CAPTION[s.path] ?? '', 'sch-hint');
  return sch.svg();
}
