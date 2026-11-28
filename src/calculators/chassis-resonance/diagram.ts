/** Oblique view of the enclosure: a × b × d with the slot and the ground-stitch points, and the key frequencies. */

import type { CalcReport } from '@/core/calc/types';
import { Schematic } from '@/core/schematic/schematic';
import { si } from '@/core/units';
import type { CrState } from './def';

export function crDiagram(s: CrState, r: CalcReport): SVGSVGElement {
  const sch = new Schematic(440, 250);
  const res = (k: string) => r.results.find((x) => x.key === k);
  const ok = r.ok;
  const dimVal = (k: 'a' | 'b' | 'd') => (s.solveFor === k ? (ok ? ((res(k)?.value as number) ?? s[k]) : NaN) : s[k]);
  const a = dimVal('a');
  const b = dimVal('b');
  const d = dimVal('d');
  const fin = (x: number) => (Number.isFinite(x) && x > 0 ? x : null);
  // display sizes: no side drawn shorter than 1/6 of the largest
  const big = Math.max(fin(a) ?? 0, fin(b) ?? 0, fin(d) ?? 0, 1e-9);
  const disp = (x: number) => Math.max(fin(x) ?? big / 2, big / 6);
  const A = disp(a);
  const B = disp(b);
  const D = disp(d);
  const clamped = [a, b, d].some((x) => (fin(x) ?? 0) < big / 6);
  const cos = Math.cos(Math.PI / 6) * 0.5;
  const sin = Math.sin(Math.PI / 6) * 0.5;
  const k = Math.min(215 / (A + B * cos), 136 / (D + B * sin));
  const w = A * k;
  const h = D * k;
  const ox = B * k * cos;
  const oy = B * k * sin;
  const x0 = 92;
  const y0 = 46 + oy; // top-left of the front face
  const P = (x: number, y: number) => `${x.toFixed(1)} ${y.toFixed(1)}`;
  // faces: right and top (metal), front last
  sch.shape('path', { d: `M ${P(x0 + w, y0)} L ${P(x0 + w + ox, y0 - oy)} L ${P(x0 + w + ox, y0 - oy + h)} L ${P(x0 + w, y0 + h)} Z`, class: 'xs-cu-soft' }, 'back');
  sch.shape('path', { d: `M ${P(x0, y0)} L ${P(x0 + ox, y0 - oy)} L ${P(x0 + w + ox, y0 - oy)} L ${P(x0 + w, y0)} Z`, class: 'xs-cu-soft' }, 'back');
  sch.shape('rect', { x: x0, y: y0, width: w, height: h, class: 'xs-cu-soft' }, 'back');
  // hidden edges
  sch.shape('path', { d: `M ${P(x0 + ox, y0 - oy)} L ${P(x0 + ox, y0 - oy + h)} L ${P(x0 + w + ox, y0 - oy + h)} M ${P(x0 + ox, y0 - oy + h)} L ${P(x0, y0 + h)}`, class: 'xs-air' }, 'back');
  // visible edges
  sch.shape('path', { d: `M ${P(x0, y0)} L ${P(x0 + w, y0)} L ${P(x0 + w, y0 + h)} L ${P(x0, y0 + h)} Z M ${P(x0, y0)} L ${P(x0 + ox, y0 - oy)} L ${P(x0 + w + ox, y0 - oy)} L ${P(x0 + w, y0)} M ${P(x0 + w + ox, y0 - oy)} L ${P(x0 + w + ox, y0 - oy + h)} L ${P(x0 + w, y0 + h)}`, class: 'sch-body', fill: 'none' }, 'back');

  // slot on the front face
  const fSlot = res('fSlot')?.value as number | undefined;
  const slotBad = fSlot != null && fSlot <= s.fMax;
  const lsPx = Math.min(Math.max(s.slot * k, 4), 0.8 * w);
  sch.shape('rect', { x: x0 + (w - lsPx) / 2, y: y0 + Math.min(14, h / 3) - 2, width: lsPx, height: 4, rx: 2, class: slotBad ? 'sch-fill-hl' : 'sch-block' }, 'back');
  // ground-stitch points along the bottom front edge
  const sPx = s.stitch * k;
  if (sPx >= 5 && w / sPx <= 60) for (let x = x0 + sPx / 2; x < x0 + w; x += sPx) sch.shape('circle', { cx: x, cy: y0 + h - 5, r: 1.8, class: 'sch-dot' }, 'back');

  // dimensions
  const tone = (k2: string) => (s.solveFor === k2 ? 'solved' : '');
  const lab = (k2: 'a' | 'b' | 'd', v: number) => `${k2} = ${fin(v) ? si(v, 'm', 3) : '—'}`;
  sch.dim([x0, y0 + h + 16], [x0 + w, y0 + h + 16], lab('a', a), { off: -14, tone: tone('a') });
  sch.dim([x0 - 12, y0], [x0 - 12, y0 + h], lab('d', d), { off: 6, tone: tone('d') });
  sch.text(x0 + w + ox / 2 + 8, y0 + h - oy / 2 + 14, lab('b', b), `sch-label ${tone('b')}`.trim(), 'start');
  if (clamped) sch.text(12, 244, 'not to scale (short sides widened)', 'sch-hint', 'start');

  // key frequencies
  const xr = 432;
  const f1 = res('f1');
  const mode = res('mode1')?.display ?? '';
  const f1Bad = f1 && f1.tone === 'fail';
  sch.text(xr, 24, `f₁ = ${ok && f1 ? f1.display : '—'}`, `sch-label ${s.solveFor === 'f1' ? 'solved' : f1Bad ? 'hl' : ''}`.trim(), 'end');
  sch.text(xr, 41, ok ? `${mode} · f_max ${si(s.fMax, 'Hz', 3)}` : `f_max ${si(s.fMax, 'Hz', 3)}`, 'sch-value', 'end');
  const nm = res('nModes');
  if (ok && nm) sch.text(xr, 58, `${nm.display} mode${nm.value === 1 ? '' : 's'} ≤ f_max`, `sch-value ${(nm.value as number) > 0 ? 'hl' : ''}`.trim(), 'end');
  if (ok && fSlot != null) sch.text(xr, 214, `slot L_s = ${si(s.slot, 'm', 3)}: f_s = ${si(fSlot, 'Hz', 3)}`, `sch-value ${slotBad ? 'hl' : ''}`.trim(), 'end');
  const sMax = res('sMax')?.value as number | undefined;
  if (ok && sMax != null) sch.text(xr, 231, `stitch s = ${si(s.stitch, 'm', 3)} (λ/20 = ${si(sMax, 'm', 3)})`, `sch-value ${s.stitch > sMax ? 'hl' : ''}`.trim(), 'end');
  return sch.svg();
}
