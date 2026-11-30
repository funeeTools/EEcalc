/** VFD block diagram: supply → rectifier → DC bus → inverter → motor → gearbox → load, with live values. */

import type { CalcReport } from '@/core/calc/types';
import { Schematic } from '@/core/schematic/schematic';
import { si } from '@/core/units';
import type { VfdState } from './def';

const W = 460;
const Y = 96;

export function vfdDiagram(st: VfdState, r: CalcReport): SVGSVGElement {
  const d = r.ok ? (r.details as { f: number; v: number; n: number; nOut: number; tLoad: number; tAvail: number } | undefined) : undefined;
  const fTone = st.solveFor === 'f' ? 'solved' : '';
  const nTone = st.solveFor === 'f' ? '' : 'solved';
  const over = d != null && d.tLoad > d.tAvail * (1 + 1e-9);
  const s = new Schematic(W, 236);
  // three-phase supply into a six-pulse diode bridge
  s.shape('circle', { cx: 24, cy: Y, r: 15, class: 'sch-body', fill: 'var(--sch-fill)' });
  s.text(24, Y + 5, '3~', 'sch-sym');
  s.text(24, Y + 36, 'mains', 'sch-hint').text(24, Y + 50, si(st.vN, 'V', 3), 'sch-hint');
  s.block(52, Y - 44, 64, 88, {});
  const legs = [64, 84, 104];
  for (const x of legs) {
    s.diode([x, Y - 6], [x, Y - 36]).diode([x, Y + 36], [x, Y + 6]);
    s.wire([[x, Y - 6], [x, Y + 6]]).dot(x, Y);
  }
  // one-line notation: a single line with a slash and “3” stands for the three phases, one to each leg midpoint
  s.wire([[39, Y], [52, Y]], 'muted');
  s.wire([[42, Y + 5], [48, Y - 5]], 'muted');
  s.text(45, Y - 9, '3', 'sch-hint');
  s.wire([[legs[0], Y - 36], [legs[2], Y - 36]]).wire([[legs[0], Y + 36], [legs[2], Y + 36]]);
  s.text(84, Y - 54, 'Rectifier', 'sch-caption');
  // DC bus
  s.wire([[legs[2], Y - 36], [116, Y - 36], [116, Y - 30], [158, Y - 30]]).wire([[legs[2], Y + 36], [116, Y + 36], [116, Y + 30], [158, Y + 30]]);
  s.capacitor([138, Y - 30], [138, Y + 30], { polarized: true });
  s.dot(138, Y - 30).dot(138, Y + 30);
  s.text(140, Y - 54, 'DC bus', 'sch-caption').text(140, Y + 54, `≈ ${si(Math.SQRT2 * st.vN, 'V', 3)}`, 'sch-hint');
  // inverter
  s.block(158, Y - 40, 70, 80, {});
  s.text(193, Y - 50, 'Inverter', 'sch-caption');
  s.shape('path', { d: `M 170 ${Y} Q 181.5 ${Y - 22} 193 ${Y} T 216 ${Y}`, class: 'sch-body', fill: 'none' });
  s.text(193, Y + 30, 'PWM', 'sch-hint');
  // output to motor
  s.wire([[228, Y], [282, Y]]);
  s.text(255, Y - 22, d ? si(d.f, 'Hz', 4) : 'f —', `sch-label ${fTone}`.trim()).text(255, Y - 8, d ? si(d.v, 'V', 3) : '', 'sch-value');
  s.circleSym([282, Y], [318, Y], 'M', {});
  s.text(300, Y + 34, `${st.p}-pole`, 'sch-hint');
  // shaft, gearbox, load
  s.shape('rect', { x: 315, y: Y - 3, width: 28, height: 6, class: 'sch-block' });
  s.text(326, Y - 40, d ? `${d.n.toFixed(0)} rpm` : 'n —', 'sch-value');
  s.text(326, Y - 26, 'motor', 'sch-hint');
  s.block(343, Y - 24, 42, 48, { label: `${+st.ratio.toPrecision(3)}:1` });
  s.shape('rect', { x: 385, y: Y - 3, width: 22, height: 6, class: 'sch-block' });
  s.block(407, Y - 22, 44, 44, { label: st.load === 'fan' ? 'Fan' : 'Load', tone: over ? 'hl' : '' });
  s.text(429, Y - 34, d ? `${d.nOut.toFixed(d.nOut < 100 ? 1 : 0)} rpm` : '—', `sch-label ${nTone}`.trim());
  // V/f sketch strip
  const x0 = 40;
  const y0 = 212;
  const fw = 200;
  const fN = st.fN;
  const fTop = Math.max(st.fMax, fN * 1.05, d?.f ?? 0);
  const X = (f: number) => x0 + (fw * f) / fTop;
  const vh = 30;
  s.wire([[x0, y0], [x0 + fw + 6, y0]], 'muted').wire([[x0, y0], [x0, y0 - vh - 8]], 'muted');
  s.shape('path', { d: `M ${x0} ${y0 - vh * st.boost} L ${X(fN)} ${y0 - vh} L ${X(fTop)} ${y0 - vh}`, class: 'sch-body', fill: 'none' });
  s.text(x0 + fw + 10, y0 + 4, 'f', 'sch-hint', 'start').text(x0 - 6, y0 - vh, 'V', 'sch-hint', 'end');
  s.text(X(fN), y0 + 14, 'f_N', 'sch-hint');
  if (d) s.dot(X(d.f), y0 - (vh * d.v) / st.vN, fTone);
  s.text(x0 + fw + 30, y0 - 14, d && d.f > fN ? 'field weakening' : 'constant V/f', 'sch-hint', 'start');
  return s.svg();
}
