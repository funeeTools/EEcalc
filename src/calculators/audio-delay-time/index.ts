/** Audio delay time — page module: definition + theory + main system, delayed loudspeaker and listener with path lengths. */

import type { CalcModule } from '@/core/calc/page';
import type { CalcReport } from '@/core/calc/types';
import { Schematic } from '@/core/schematic/schematic';
import { si } from '@/core/units';
import { def, type DelayState } from './def';
import { alignDelay, soundSpeed } from './model';
import { theory } from './theory';

const fT = (t: number) => si(t, 's', 4).replace('-', '−');
const fM = (d: number) => si(d, 'm', 4).replace('-', '−');

function speaker(sch: Schematic, x: number, y: number, w: number, h: number, tone = ''): void {
  sch.shape('rect', { x, y, width: w, height: h, rx: 2, class: `sch-body ${tone}`.trim(), fill: 'var(--sch-fill)' });
  const r = Math.min(w, h / 2) * 0.32;
  sch.shape('circle', { cx: x + w / 2, cy: y + h * 0.3, r: r * 0.7, class: 'sch-body', fill: 'none' });
  sch.shape('circle', { cx: x + w / 2, cy: y + h * 0.68, r, class: 'sch-body', fill: 'none' });
}

function draw(s: DelayState, r: CalcReport): SVGSVGElement {
  const sch = new Schematic(460, 262);
  const d = r.ok ? (r.details as { c: number; dMain: number; dFill: number; delay: number; offset: number; tMain: number; tFill: number }) : undefined;
  const c = d?.c ?? soundSpeed(Number.isFinite(s.temp) ? s.temp : 20);
  const dMain = d?.dMain ?? (Number(s.dMain) || 0);
  const dFill = d?.dFill ?? (Number(s.dFill) || 0);
  const offset = d?.offset ?? (Number(s.offset) || 0);
  const delay = d?.delay ?? alignDelay(dMain, dFill, c, offset);
  const gy = 168;
  const xm = 30;
  const xl = 420;
  // ground
  sch.shape('line', { x1: 12, y1: gy, x2: 448, y2: gy, class: 'sch-body', opacity: 0.5 }, 'back');
  // main system: a stack at the left
  speaker(sch, xm, 92, 24, 76, 'muted');
  sch.text(xm + 12, 82, 'Main', 'sch-label', 'middle');
  // listener
  sch.shape('circle', { cx: xl, cy: 134, r: 8, class: 'sch-body', fill: 'var(--sch-fill)' });
  sch.shape('path', { d: `M ${xl - 10} ${gy} L ${xl - 8} 146 L ${xl + 8} 146 L ${xl + 10} ${gy}`, class: 'sch-body', fill: 'var(--sch-fill)' });
  sch.text(xl, 116, 'Listener', 'sch-label', 'middle');
  // main path
  const solvedMain = s.solveFor === 'dMain';
  const solvedFill = s.solveFor === 'dFill';
  const solvedDelay = s.solveFor === 'delay';
  sch.arrow([xm + 28, 150], [xl - 14, 150], { tone: solvedMain ? 'solved' : '', dashed: true });
  sch.text((xm + xl) / 2 + 30, 186, `d_main ${fM(dMain)} · ${fT(dMain / c)}`, `sch-value${solvedMain ? ' solved' : ''}`, 'middle');
  // delayed loudspeaker on a tower (only when it is not at the listener)
  if (dFill > 0) {
    const frac = dMain > 0 ? Math.min(Math.max((dMain - dFill) / dMain, 0.25), 0.72) : 0.25;
    const xf = xm + 30 + (xl - xm - 60) * frac;
    sch.shape('line', { x1: xf, y1: 82, x2: xf, y2: gy, class: 'sch-body' });
    sch.shape('line', { x1: xf - 12, y1: gy, x2: xf + 12, y2: gy, class: 'sch-body' });
    speaker(sch, xf - 10, 50, 20, 32, solvedDelay ? 'solved' : '');
    sch.arrow([xf + 14, 72], [xl - 12, 128], { tone: solvedFill ? 'solved' : '', dashed: true });
    const mx = (xf + 14 + xl - 12) / 2;
    const my = (72 + 128) / 2;
    sch.text(446, my - 24, `d_fill ${fM(dFill)} · ${fT(dFill / c)}`, `sch-value${solvedFill ? ' solved' : ''}`, 'end');
    void mx;
    sch.text(xf - 16, 58, `delay ${fT(delay)}`, `sch-label${solvedDelay ? ' solved' : ''}${delay < 0 ? ' hl' : ''}`, 'end');
    sch.text(xf - 16, 73, `incl. t_H ${si(offset, 's', 3)}`, 'sch-hint', 'end');
  } else {
    sch.text(xl - 14, 98, 'delayed speaker at the listener', 'sch-hint', 'end');
  }
  // arrival timeline at the listener
  const tMainArr = dMain / c;
  const tFillArr = dFill / c + delay;
  const tMax = Math.max(tMainArr, tFillArr, 1e-6) * 1.08;
  const ax0 = 60;
  const ax1 = 440;
  const ty = 226;
  const xOf = (t: number) => ax0 + ((ax1 - ax0) * Math.max(t, 0)) / tMax;
  sch.arrow([ax0, ty], [ax1 + 8, ty], { head: 6 });
  sch.text(ax0 - 6, ty + 4, 'arrival', 'sch-hint', 'end');
  sch.shape('line', { x1: ax0, y1: ty - 5, x2: ax0, y2: ty + 5, class: 'sch-body' });
  const xa = xOf(tMainArr);
  const xb = xOf(tFillArr);
  sch.shape('line', { x1: xa, y1: ty - 9, x2: xa, y2: ty + 9, class: 'sch-body', 'stroke-width': 2.4 });
  sch.wire([[xb, ty - 9], [xb, ty + 9]], solvedDelay ? 'solved' : '');
  const anc = (x: number) => (x > 250 ? 'end' : 'start');
  const nudge = (x: number) => (x > 250 ? 5 : -5);
  sch.text(xa + nudge(xa), ty - 12, `main ${fT(tMainArr)}`, 'sch-value', anc(xa));
  if (dFill > 0 || delay !== 0) sch.text(xb + nudge(xb), ty + 24, `delayed ${fT(tFillArr)}`, `sch-value${solvedDelay ? ' solved' : ''}`, anc(xb));
  if (!r.ok) sch.text(230, 22, 'no result: see Notes', 'sch-caption hl', 'middle');
  return sch.svg();
}

const mod: CalcModule = {
  def,
  theory,
  diagram: { title: 'Diagram', draw: (s: DelayState, r) => draw(s, r) },
};

export default mod;
