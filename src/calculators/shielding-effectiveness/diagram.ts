/** Cross-section of the shield wall: source, incident / reflected / transmitted waves, the sheet and its aperture. */

import type { CalcReport } from '@/core/calc/types';
import { Schematic } from '@/core/schematic/schematic';
import { si } from '@/core/units';
import { fmtDb, METALS, type SeState } from './def';

export function seDiagram(s: SeState, r: CalcReport): SVGSVGElement {
  const sch = new Schematic(440, 256);
  const v = (k: string) => r.results.find((x) => x.key === k)?.value as number | undefined;
  const ok = r.ok;
  const db = (k: string) => (ok && v(k) != null ? fmtDb(v(k)!) : '—');
  const solvedCls = (k: string, base = 'sch-label') => (s.solveFor === k ? `${base} solved` : base);
  const hasAp = s.apType !== 'none';
  const wbc = s.apType === 'wbc';
  const t = ok && s.solveFor === 't' ? (v('t') ?? s.t) : s.t;
  const len = ok && s.solveFor === 'len' ? (v('len') ?? s.len) : s.len;

  // ── wall (thickness drawn on a log scale: 1 µm → 12 px … 100 mm → 32 px)
  const x0 = 196;
  const tw = 12 + 4 * Math.min(Math.max(Math.log10(t / 1e-6), 0), 5);
  const yTop = 40;
  const yBot = 196;
  const g0 = 106;
  const g1 = 132;
  const metalTone = 'xs-cu';
  if (hasAp) {
    sch.shape('rect', { x: x0, y: yTop, width: tw, height: g0 - yTop, class: metalTone }, 'back');
    sch.shape('rect', { x: x0, y: g1, width: tw, height: yBot - g1, class: metalTone }, 'back');
  } else sch.shape('rect', { x: x0, y: yTop, width: tw, height: yBot - yTop, class: metalTone }, 'back');
  const dpx = wbc ? Math.min(60, 18 + 6 * Math.max(0, Math.log2(1 + s.depth / Math.max(s.len, 1e-9)))) : 0;
  if (wbc && s.depth > 0) {
    // the deep hole drawn as a short tube behind the wall
    sch.shape('rect', { x: x0 + tw, y: g0 - 6, width: dpx, height: 6, class: 'xs-cu' }, 'back');
    sch.shape('rect', { x: x0 + tw, y: g1, width: dpx, height: 6, class: 'xs-cu' }, 'back');
    sch.dim([x0 + tw, g1 + 18], [x0 + tw + dpx, g1 + 18], '', {});
    sch.text(x0 + tw + dpx + 6, g1 + 22, `d = ${si(s.depth, 'm', 3)}`, 'sch-value', 'start');
  }
  sch.text(x0 + tw / 2, yTop - 8, `t = ${s.solveFor === 't' && !ok ? '—' : si(t, 'm', 3)}`, solvedCls('t'), 'middle');
  sch.text(12, 18, METALS[s.metal] ? `${s.metal} sheet` : 'Metal sheet', 'sch-hint', 'start');
  sch.text(12, 32, `σ = ${si(s.sigma, 'S/m', 3)} · μr = ${+s.mur.toPrecision(4)}`, 'sch-value', 'start');

  // ── source
  const sx = 44;
  const sy = 118;
  if (s.source === 'plane') {
    for (const dx of [-12, 0, 12]) sch.shape('path', { d: `M ${sx + dx} ${sy - 26} q 6 13 0 26 q -6 13 0 26`, class: 'sch-body', fill: 'none' });
  } else if (s.source === 'electric') {
    sch.shape('path', { d: `M ${sx} ${sy - 28} L ${sx} ${sy - 6} M ${sx} ${sy + 6} L ${sx} ${sy + 28}`, class: 'sch-body', fill: 'none' });
    sch.shape('circle', { cx: sx, cy: sy, r: 5, class: 'sch-body', fill: 'none' });
  } else {
    sch.shape('path', { d: `M ${sx - 3} ${sy + 17} A 17 17 0 1 1 ${sx + 3} ${sy + 17}`, class: 'sch-body', fill: 'none' });
  }
  const srcName = s.source === 'plane' ? 'plane wave' : s.source === 'electric' ? 'electric source' : 'magnetic loop';
  sch.text(sx, 166, srcName, 'sch-hint', 'middle');
  sch.text(sx, 180, `f = ${si(s.f, 'Hz', 3)}`, 'sch-value', 'middle');
  const zw = (r.details as { zw?: { re: number; im: number } } | undefined)?.zw;
  if (zw) sch.text(sx, 194, `|Z_w| = ${si(Math.hypot(zw.re, zw.im), 'Ω', 3)}`, 'sch-value', 'middle');
  if (s.source !== 'plane') sch.dim([sx, 222], [x0, 222], `r = ${si(s.r, 'm', 3)}`, { off: 8 });

  // ── waves
  sch.arrow([sx + 30, 64], [x0 - 6, 64]);
  sch.text((sx + x0) / 2 + 8, 56, 'incident', 'sch-hint', 'middle');
  sch.arrow([x0 - 6, 82], [sx + 44, 82], { dashed: true });
  sch.text((sx + x0) / 2 + 8, 98, `R = ${db('r')}`, 'sch-value', 'middle');
  const xr = x0 + tw + (wbc ? dpx : 0);
  sch.arrow([x0 + tw + 6, 64], [x0 + tw + 46, 64]);
  sch.text(x0 + tw + 52, 68, `sheet ${db('seSheet')}`, 'sch-value', 'start');
  sch.text(x0 + tw + 8, 178, `A = ${db('a')}`, 'sch-value', 'start');
  sch.text(x0 + tw + 8, 192, `B = ${db('b')}`, 'sch-value', 'start');
  if (hasAp) {
    sch.arrow([xr + 6, (g0 + g1) / 2], [xr + 42, (g0 + g1) / 2], { tone: v('seAp') != null && (v('seAp') as number) < 20 ? 'hl' : '' });
    sch.text(xr + 48, (g0 + g1) / 2 + 4, `apertures ${db('seAp')}`, 'sch-value', 'start');
    sch.dim([x0 - 12, g0], [x0 - 12, g1], `L = ${s.solveFor === 'len' && !ok ? '—' : si(len, 'm', 3)}`, { off: 6, tone: s.solveFor === 'len' ? 'solved' : '' });
    sch.text(x0 - 18, g1 + 16, s.n > 1 ? `× ${s.n}` : '', 'sch-hint', 'end');
  }
  // ── total
  // In the t / L modes the SE is the user's target: show it even when the solve fails.
  sch.text(428, 228, `SE = ${s.solveFor === 'se' ? db('se') : `${fmtDb(s.se)} target`}`, solvedCls('se'), 'end');
  sch.text(428, 244, hasAp ? 'sheet and apertures in parallel' : 'solid sheet', 'sch-hint', 'end');
  return sch.svg();
}
