/** Side view: mast, beam centre and −3 dB rays down to user height, target, horizon. Angles and distances not to scale. */

import type { CalcReport } from '@/core/calc/types';
import { Schematic } from '@/core/schematic/schematic';
import { si } from '@/core/units';
import type { TiltState } from './def';

const fD = (v: number) => si(v, 'm', 3);
const fDeg = (v: number, d = 1) => `${v.toFixed(d)}°`.replace('-', '−');

export function tiltDiagram(s: TiltState, r: CalcReport): SVGSVGElement | null {
  const det = r.ok ? (r.details as { tilt: number; d: number; peak: number | null; inner: number | null; outer: number | null; dlos: number | null; mech: number } | undefined) : undefined;
  if (!(s.hb > 0)) return null;
  const failed = !r.ok;
  const tilt = det?.tilt ?? s.tilt;
  const d = det?.d ?? s.d;
  const sch = new Schematic(440, 300);
  const yg = 226;
  const xm = 96;
  const ya = yg - 130;
  // distance → x: logarithmic from 0, so near and far points both fit
  const ref = Math.max(s.hb, 1);
  const far = Math.max(d, det?.outer ?? 0, det?.peak ?? 0, det?.inner ?? 0) * 1.25;
  const xOf = (v: number) => xm + 300 * (Math.log1p(v / ref) / Math.log1p(far / ref));
  const tTilt = s.solveFor === 'tilt' ? (failed ? 'hl' : 'solved') : '';
  const tD = s.solveFor === 'd' ? (failed ? 'hl' : 'solved') : '';

  sch.text(20, 20, `θ_tilt = ${failed && tTilt ? '—' : fDeg(tilt, 2)}`, `sch-label ${tTilt}`.trim(), 'start');
  sch.text(420, 20, `θ_3dB ${fDeg(s.th3)} · ${s.ground === 'curved' ? `k = ${+s.k.toPrecision(3)}` : 'flat earth'}`, 'sch-value', 'end');
  if (det) sch.text(20, 38, `electrical ${fDeg(s.etilt)} + mechanical ${fDeg(det.mech, 2)}`, `sch-hint ${det.mech < 0 ? 'hl' : ''}`.trim(), 'start');

  // ground, mast, antenna
  sch.shape('line', { x1: 16, y1: yg, x2: 424, y2: yg, class: 'sch-body' });
  for (let x = 22; x < 424; x += 14) sch.shape('line', { x1: x, y1: yg, x2: x - 6, y2: yg + 6, class: 'sch-dim' });
  sch.shape('line', { x1: xm, y1: yg, x2: xm, y2: ya + 8, class: 'sch-body', 'stroke-width': 3 });
  sch.shape('rect', { x: xm - 3, y: ya - 12, width: 10, height: 24, rx: 2, class: 'sch-block' });
  sch.dim([xm - 22, ya], [xm - 22, yg], `h_BS ${fD(s.hb)}`, { off: 6, anchor: 'end' });
  // horizontal reference
  sch.shape('line', { x1: xm + 6, y1: ya, x2: 420, y2: ya, class: 'sch-dim', 'stroke-dasharray': '3 4' });
  sch.text(420, ya - 6, 'horizontal', 'sch-hint', 'end');

  const ray = (dist: number | null, cls: string, dash?: string) => {
    if (dist == null) {
      // the ray misses the ground: draw it leaving the picture toward the horizon
      sch.shape('line', { x1: xm + 6, y1: ya, x2: 420, y2: ya + 22, class: `sch-line hl`, ...(dash ? { 'stroke-dasharray': dash } : {}) });
      return;
    }
    sch.shape('line', { x1: xm + 6, y1: ya, x2: xOf(dist), y2: yg, class: cls, ...(dash ? { 'stroke-dasharray': dash } : {}) });
  };
  if (det) {
    const pts = [det.inner ?? 0, det.outer].map((v) => (v == null ? null : xOf(v)));
    const xEnd = pts[1] ?? 420;
    sch.shape('polygon', { points: pts[1] == null ? `${xm + 6},${ya} ${pts[0]},${yg} 420,${yg} 420,${ya + 22}` : `${xm + 6},${ya} ${pts[0]},${yg} ${xEnd},${yg}`, class: 'sch-fill-solved', opacity: 0.18 });
    ray(det.inner, 'sch-line', '6 3');
    ray(det.outer, 'sch-line', '6 3');
    ray(det.peak, 'sch-line solved');
    sch.shape('line', { x1: xOf(det.inner ?? 0), y1: yg, x2: det.outer == null ? 420 : xOf(det.outer), y2: yg, class: 'sch-line solved', 'stroke-width': 4 });
    // tilt arc
    const R = 70;
    const xp = det.peak != null ? xOf(det.peak) : 420;
    const ang = Math.atan2(yg - ya, xp - xm - 6);
    sch.shape('path', { d: `M ${xm + 6 + R} ${ya} A ${R} ${R} 0 0 1 ${xm + 6 + R * Math.cos(ang)} ${ya + R * Math.sin(ang)}`, class: `sch-dim ${tTilt}`.trim(), fill: 'none' });
    // ground marks
    const mark = (v: number | null, t: string) => {
      if (v == null) return;
      const x = xOf(v);
      sch.shape('line', { x1: x, y1: yg - 5, x2: x, y2: yg + 5, class: 'sch-body' });
      sch.text(x, yg + 20, t, 'sch-value');
    };
    mark(det.inner, 'I');
    mark(det.peak, 'P');
    mark(det.outer, 'O');
  }
  // target user
  const xt = xOf(d);
  sch.shape('polygon', { points: `${xt - 6},${yg} ${xt + 6},${yg} ${xt},${yg - 14}`, class: `sch-block ${tD || 'solved'}`.trim() });
  sch.text(xt, yg - 22, `d = ${failed && tD ? '—' : fD(d)}`, `sch-label sch-halo ${tD}`.trim(), xt > 360 ? 'end' : 'middle');
  if (det) {
    const v = (x: number | null, none: string) => (x == null ? none : fD(x));
    sch.text(20, 264, `I inner ${v(det.inner, '—')} · P peak ${v(det.peak, 'over horizon')} · O outer ${v(det.outer, 'over horizon')}`, `sch-value ${det.outer == null ? 'hl' : ''}`.trim(), 'start');
    sch.text(20, 284, `${det.dlos != null ? `horizon ${fD(det.dlos)} · ` : ''}angles and distances not to scale`, 'sch-hint', 'start');
  }
  return sch.svg();
}
