/** Coax loss — drawing: source → cable run (side view, length, loss) → load, with forward and reflected power. */

import type { CalcReport } from '@/core/calc/types';
import { Schematic } from '@/core/schematic/schematic';
import { si } from '@/core/units';
import { CABLES } from './cables';
import type { CoaxLossState } from './def';

export function coaxLossDiagram(s: CoaxLossState, r: CalcReport): SVGSVGElement {
  const sch = new Schematic(440, 236);
  const failed = !r.ok;
  const tone = (k: string) => (s.solveFor === k ? (failed ? 'hl' : 'solved') : '');
  const res = (k: string) => r.results.find((x) => x.key === k);
  const yc = 92;
  const xs = 58;
  const xa = 110;
  const xb = 330;
  const xl = 384;
  // source
  sch.sourceBetween([xs, yc - 2], [xs, yc + 50], { kind: 'ac', label: 'TX', tone: 'muted' });
  sch.wire([[xs, yc - 2], [xs, yc - 20], [xa - 6, yc - 20], [xa - 6, yc]]);
  sch.wire([[xs, yc + 50], [xs, yc + 70], [xl, yc + 70]]);
  sch.ground(xs, yc + 70);
  // cable side view: jacket/shield, dielectric, centre conductor
  sch.shape('rect', { x: xa, y: yc - 11, width: xb - xa, height: 22, rx: 3, class: 'xs-cu' }, 'back');
  sch.shape('rect', { x: xa, y: yc - 7, width: xb - xa, height: 14, class: 'xs-sub' }, 'back');
  sch.shape('rect', { x: xa - 6, y: yc - 1.6, width: xb - xa + 12, height: 3.2, class: 'xs-cu' }, 'back');
  sch.shape('line', { x1: xa, y1: yc + 11, x2: xa, y2: yc + 70, class: 'sch-line' });
  sch.shape('line', { x1: xb, y1: yc + 11, x2: xb, y2: yc + 70, class: 'sch-line' });
  sch.dot(xa, yc + 70).dot(xb, yc + 70);
  const name = s.source === 'cable' ? s.cable : s.source === 'custom' ? 'cable (own k₁, k₂)' : `D ${si(s.D, 'm', 3)} / d ${si(s.d, 'm', 3)}, εr ${+s.er.toPrecision(3)}`;
  sch.text((xa + xb) / 2, yc - 20, name, 'sch-hint', 'middle');
  const lenTxt = s.solveFor === 'len' && failed ? '—' : si(s.len, 'm', 4);
  sch.dim([xa, yc + 34], [xb, yc + 34], `ℓ = ${lenTxt}`, { tone: tone('len'), off: 8 });
  const att = res('atten');
  const fTxt = s.solveFor === 'f' && failed ? '—' : si(s.f, 'Hz', 4);
  sch.text((xa + xb) / 2, yc + 56, `f = ${fTxt}${att ? ` · ${att.display}` : ''}`, `sch-value ${tone('f')}`.trim(), 'middle');
  // load
  sch.wire([[xb + 6, yc], [xl, yc]]);
  sch.resistor([xl, yc], [xl, yc + 70], { label: 'Z_L', tone: s.vswr > 1 ? '' : 'muted' });
  sch.text(424, yc + 84, s.vswr > 1 ? `load VSWR ${+s.vswr.toPrecision(3)}` : 'matched load', 'sch-value', 'end');
  // power flow
  const loss = res('loss');
  const pOut = res('pOut');
  sch.arrow([xa + 10, yc - 38], [xb - 10, yc - 38], {});
  sch.text(xa, yc - 46, `P_in = ${s.pIn.toFixed(1)} dBm`, 'sch-label', 'start');
  sch.text(xb, yc - 46, `P_L = ${!failed && pOut ? pOut.display : '—'}`, 'sch-label', 'end');
  if (s.vswr > 1) {
    sch.arrow([xb - 30, yc + 88], [xa + 10, yc + 88], { dashed: true });
    sch.text((xa + xb) / 2 - 10, yc + 104, 'reflected power, partly lost on the way back', 'sch-hint', 'middle');
  }
  sch.text(20, 222, `Total loss L = ${failed && s.solveFor === 'loss' ? '—' : loss?.display ?? '—'}`, `sch-label ${tone('loss')}`.trim(), 'start');
  const c = s.source === 'cable' ? CABLES[s.cable] : null;
  if (c) sch.text(420, 222, `${c.z0} Ω · VF ${c.vf} · OD ${si(c.od, 'm', 3)}`, 'sch-hint', 'end');
  return sch.svg();
}
