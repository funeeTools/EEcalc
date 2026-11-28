/** Radiated emission sketch: board with a current loop, attached cable, ground plane, antenna at distance r. */

import type { CalcReport } from '@/core/calc/types';
import { Schematic } from '@/core/schematic/schematic';
import { si } from '@/core/units';
import type { RadState } from './def';

const fA = (a: number) => (a >= 1e-2 ? `${+a.toPrecision(3)} m²` : a >= 1e-6 ? `${+(a * 1e4).toPrecision(3)} cm²` : `${+(a * 1e6).toPrecision(3)} mm²`);

export function radDiagram(s: RadState, r: CalcReport): SVGSVGElement {
  const sch = new Schematic(460, 236);
  const ok = r.ok;
  const v = (k: string) => r.results.find((x) => x.key === k);
  const solved = s.solveFor;
  const tone = (k: string) => (solved === k ? (ok ? 'solved' : 'hl') : '');
  const val = (k: keyof RadState, txt: string) => (solved === k && !ok ? '—' : txt);
  const eDm = v('eDm')?.value;
  const eCm = v('eCm')?.value;
  const dmWorse = typeof eDm === 'number' && (typeof eCm !== 'number' || eDm >= eCm);
  const failing = ok && r.status?.tone === 'fail';
  const hlDm = failing && dmWorse ? 'hl' : '';
  const hlCm = failing && !dmWorse ? 'hl' : '';

  // ground plane
  const yG = 206;
  if (s.gnd) {
    sch.shape('line', { x1: 10, y1: yG, x2: 450, y2: yG, class: 'sch-body' });
    for (let x = 16; x < 450; x += 12) sch.shape('line', { x1: x, y1: yG, x2: x - 7, y2: yG + 7, class: 'sch-line muted' });
    sch.text(450, yG + 22, 'ground plane (reflection ×2)', 'sch-hint', 'end');
  } else sch.text(450, yG + 22, 'free space (no reflection)', 'sch-hint', 'end');

  // board with the loop
  const bx = 14;
  const by = 58;
  const bw = 168;
  const bh = 102;
  sch.box(bx, by, bw, bh, 'PCB');
  const lx0 = 44;
  const lx1 = 156;
  const ly0 = 86;
  const ly1 = 138;
  const dmOn = s.iDm > 0 && s.area > 0;
  const loopTone = tone('area') || tone('iDm') || hlDm || (dmOn ? '' : 'muted');
  sch.wire([[lx0, ly0], [lx1, ly0], [lx1, ly1], [lx0, ly1], [lx0, ly0]], loopTone);
  sch.arrow([lx0 + 30, ly0], [lx0 + 62, ly0], { tone: loopTone });
  sch.arrow([lx1 - 30, ly1], [lx1 - 62, ly1], { tone: loopTone });
  sch.text((lx0 + lx1) / 2, ly0 + 22, `A = ${val('area', fA(s.area))}`, `sch-label ${tone('area') || hlDm}`.trim());
  sch.text((lx0 + lx1) / 2, ly0 + 38, `I_DM = ${val('iDm', si(s.iDm, 'A', 3))}`, `sch-value ${tone('iDm') || hlDm}`.trim());

  // cable from the board edge
  const cmOn = s.iCm > 0 && s.len > 0;
  const cTone = tone('len') || tone('iCm') || hlCm || (cmOn ? '' : 'muted');
  const cy = 182;
  const cx0 = 98;
  const cx1 = 290;
  sch.wire([[cx0, by + bh], [cx0, cy], [cx1, cy]], cTone);
  sch.shape('circle', { cx: cx1, cy, r: 3, class: `sch-body ${cTone}`.trim(), fill: 'var(--sch-fill)' });
  sch.arrow([cx0 + 60, cy], [cx0 + 96, cy], { tone: cTone });
  sch.text((cx0 + cx1) / 2 + 30, cy - 9, `I_CM = ${val('iCm', si(s.iCm, 'A', 3))}`, `sch-value ${tone('iCm') || hlCm}`.trim());
  sch.text(cx0 + 10, cy + 16, `cable L = ${val('len', si(s.len, 'm', 3))}`, `sch-label ${tone('len') || hlCm}`.trim(), 'start');

  // antenna and distance
  const ax = 410;
  sch.antenna(ax, 170, { size: 30 });
  sch.shape('line', { x1: ax, y1: 170, x2: ax, y2: yG, class: 'sch-body' });
  sch.dim([bx + bw, 40], [ax, 40], `r = ${s.dist} m`, { off: 8 });
  // radiated wave
  for (const k of [0, 1, 2]) sch.shape('path', { d: `M ${218 + k * 14} ${84 - k * 8} Q ${228 + k * 14} ${110} ${218 + k * 14} ${136 + k * 8}`, class: 'sch-line muted', fill: 'none' });
  const e = v('eTot')?.value;
  const lim = v('lim')?.value;
  if (ok && typeof e === 'number' && typeof lim === 'number') {
    const mt = v(solved === 'margin' ? 'margin' : 'mWorst');
    const mTone = mt?.tone === 'fail' ? 'hl' : solved === 'margin' ? 'solved' : '';
    sch.text(ax - 18, 74, `E = ${e.toFixed(1)} dBµV/m`, `sch-label ${failing ? 'hl' : ''}`.trim(), 'end');
    sch.text(ax - 18, 90, `limit ${lim.toFixed(1)} dBµV/m`, 'sch-value', 'end');
    sch.text(ax - 18, 106, `margin ${mt?.display ?? ''}`, `sch-value ${mTone}`.trim(), 'end');
    const fw = v('fWorst')?.value;
    if (typeof fw === 'number') sch.text(ax - 18, 122, `at ${si(fw, 'Hz', 4)}`, 'sch-hint', 'end');
  }
  sch.text(14, 20, s.source === 'clock' ? `${si(s.f0, 'Hz', 4)} clock · t_r ${si(s.tr, 's', 3)} · D ${+s.duty.toPrecision(3)} %` : `sine at ${si(s.f, 'Hz', 4)}`, 'sch-hint', 'start');
  return sch.svg();
}
