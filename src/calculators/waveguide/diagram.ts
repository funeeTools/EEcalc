/**
 * Waveguide cross-section: the rectangular or round pipe to scale (aspect ratio clamped), the filling,
 * the transverse E-field pattern of the selected mode as arrows, the size dimension (green when solved,
 * red when the solve failed) and a header with the mode, cutoff and wavelengths.
 */

import type { CalcReport } from '@/core/calc/types';
import { type PcbMat, pcbShape } from '@/core/schematic/pcb';
import { Schematic } from '@/core/schematic/schematic';
import { si } from '@/core/units';
import { FILLS, METALS, WR, type WaveguideState, selectedMode } from './def';
import { C0, circEField, modeExists, modeInfo, modeNameSub, rectEField } from './model';

const fmtLen = (m: number) => si(m, 'm', 4);

export function waveguideDiagram(s: WaveguideState, r: CalcReport): SVGSVGElement {
  const W = 440;
  const H = 302;
  const sch = new Schematic(W, H);
  const rect = s.shape === 'rect';
  const md = selectedMode(s);
  const valid = modeExists(s.shape, md) && (rect ? md.i <= 10 && md.j <= 10 : md.i <= 10 && md.j <= 10);
  const sizeSolved = s.solveFor === 'size' || s.solveFor === 'sizeLg';
  const failed = !r.ok;
  const sizeTone = sizeSolved ? (failed ? 'hl' : 'solved') : '';
  const det = r.ok ? (r.details as { fc: number; beta: number; alphaEv: number } | undefined) : undefined;
  const cutoff = det ? !(det.beta > 0) : false;
  const name = valid ? modeNameSub(md.type, md.i, md.j) : `${md.type}_${md.i},${md.j}`;

  // ── header: mode, cutoff, f, λg, free-space λ
  const fcTxt = det ? si(det.fc, 'Hz', 4) : '—';
  sch.text(W / 2, 18, `${name} · f_c = ${fcTxt}${cutoff ? ' · cut off' : ''}`, `sch-label${cutoff || failed ? ' hl' : ''}`);
  const lgTxt = det && !cutoff ? fmtLen((2 * Math.PI) / det.beta) : 'cut off';
  sch.text(W / 2, 34, `f = ${si(s.f, 'Hz', 4)} · λ_g = ${det ? lgTxt : '—'} · λ_0 = ${fmtLen(C0 / s.f)}`, `sch-value${s.solveFor === 'f' ? (failed ? ' hl' : ' solved') : ''}`);

  const cx = 190;
  // wall colour follows the metal (shared material colours: gold and brass gold, silver and aluminium grey)
  const wallMat: PcbMat = ({ Gold: 'gold', Brass: 'gold', Silver: 'solder', Aluminium: 'steel' } as Record<string, PcbMat>)[s.metal] ?? 'cu';
  const cy = 152;
  const wall = 7;
  const arrowsIn = (x0: number, y0: number, w: number, h: number, field: (u: number, v: number) => [number, number] | null, inside: (u: number, v: number) => boolean) => {
    // grid of sample points (u, v ∈ 0…1); arrow length ∝ |E| / max |E|
    const order = Math.max(md.i, md.j, 1);
    const nx = Math.max(6, Math.min(15, Math.round((w / Math.max(w, h)) * (6 + 2 * order))));
    const ny = Math.max(3, Math.min(11, Math.round((h / Math.max(w, h)) * (6 + 2 * order))));
    const pts: { x: number; y: number; ex: number; ey: number; mag: number }[] = [];
    let max = 0;
    for (let ix = 0; ix < nx; ix++)
      for (let iy = 0; iy < ny; iy++) {
        const u = (ix + 0.5) / nx;
        const v = (iy + 0.5) / ny;
        if (!inside(u, v)) continue;
        const e = field(u, v);
        if (!e) continue;
        const mag = Math.hypot(e[0], e[1]);
        max = Math.max(max, mag);
        pts.push({ x: x0 + u * w, y: y0 + v * h, ex: e[0], ey: e[1], mag });
      }
    const cell = Math.min(w / nx, h / ny);
    for (const p of pts) {
      if (!(max > 0) || p.mag < 0.12 * max) continue;
      const L = 0.82 * cell * (0.35 + 0.65 * (p.mag / max));
      const ux = p.ex / p.mag;
      const uy = -p.ey / p.mag; // field y up → SVG y down
      sch.arrow([p.x - (ux * L) / 2, p.y - (uy * L) / 2], [p.x + (ux * L) / 2, p.y + (uy * L) / 2], { head: Math.min(6, 0.35 * L + 2) });
    }
  };

  if (rect) {
    const a = s.a > 0 ? s.a : 1;
    const b = s.b > 0 ? s.b : 0.5;
    const ratio = Math.min(Math.max(b / a, 0.15), 2);
    const w = Math.min(250, 165 / ratio);
    const h = w * ratio;
    const x0 = cx - w / 2;
    const y0 = cy - h / 2;
    // metal wall as a frame (outer minus inner), so an air-filled bore shows the background
    const ro = `M ${x0 - wall} ${y0 - wall} h ${w + 2 * wall} v ${h + 2 * wall} h ${-(w + 2 * wall)} Z`;
    const ri = `M ${x0} ${y0} v ${h} h ${w} v ${-h} Z`;
    pcbShape(sch, wallMat, 'path', { d: `${ro} ${ri}`, 'fill-rule': 'evenodd' }, { layer: 'back' });
    if (s.er > 1) sch.shape('rect', { x: x0, y: y0, width: w, height: h, class: 'xs-sub' }, 'back');
    if (valid) arrowsIn(x0, y0, w, h, (u, v) => rectEField(md, 1, ratio, u, (1 - v) * ratio), () => true);
    const ya = y0 + h + wall + 16;
    sch.shape('line', { x1: x0, y1: y0 + h + wall + 2, x2: x0, y2: ya + 4, class: 'sch-dim' });
    sch.shape('line', { x1: x0 + w, y1: y0 + h + wall + 2, x2: x0 + w, y2: ya + 4, class: 'sch-dim' });
    sch.dim([x0, ya], [x0 + w, ya], `a = ${sizeSolved && failed ? '—' : fmtLen(s.a)}`, { off: -12, tone: sizeTone || (s.b > s.a ? 'hl' : '') });
    const xb = x0 + w + wall + 16;
    sch.shape('line', { x1: x0 + w + wall + 2, y1: y0, x2: xb + 4, y2: y0, class: 'sch-dim' });
    sch.shape('line', { x1: x0 + w + wall + 2, y1: y0 + h, x2: xb + 4, y2: y0 + h, class: 'sch-dim' });
    sch.dim([xb, y0], [xb, y0 + h], `b = ${fmtLen(s.b)}`, { off: -10, anchor: 'start', tone: s.b > s.a ? 'hl' : '' });
    if (b / a !== ratio) sch.text(cx, y0 - wall - 6, 'aspect ratio clamped for drawing', 'sch-hint');
  } else {
    const R = 80;
    const ring = (r: number, sweep: number) => `M ${cx - r} ${cy} a ${r} ${r} 0 1 ${sweep} ${2 * r} 0 a ${r} ${r} 0 1 ${sweep} ${-2 * r} 0 Z`;
    pcbShape(sch, wallMat, 'path', { d: `${ring(R + wall, 1)} ${ring(R, 0)}`, 'fill-rule': 'evenodd' }, { layer: 'back' });
    if (s.er > 1) sch.shape('circle', { cx, cy, r: R, class: 'xs-sub' }, 'back');
    if (valid) {
      const pz = modeInfo('circ', md, { a: 1 }, 1).p!;
      arrowsIn(
        cx - R,
        cy - R,
        2 * R,
        2 * R,
        (u, v) => {
          const x = 2 * u - 1;
          const y = 1 - 2 * v;
          const rho = Math.hypot(x, y);
          const phi = Math.atan2(y, x);
          const [er, ep] = circEField(md, pz, rho, phi);
          return [er * Math.cos(phi) - ep * Math.sin(phi), er * Math.sin(phi) + ep * Math.cos(phi)];
        },
        (u, v) => Math.hypot(2 * u - 1, 1 - 2 * v) < 0.93,
      );
    }
    // the bore (inner diameter 2a): extension lines start just outside the wall ring, with a small gap
    const yd = cy + R + wall + 16;
    const ye = cy + Math.sqrt((R + wall) ** 2 - R * R) + 3;
    sch.shape('line', { x1: cx - R, y1: ye, x2: cx - R, y2: yd + 4, class: 'sch-dim' });
    sch.shape('line', { x1: cx + R, y1: ye, x2: cx + R, y2: yd + 4, class: 'sch-dim' });
    sch.dim([cx - R, yd], [cx + R, yd], `2a = ${sizeSolved && failed ? '—' : fmtLen(2 * s.rad)}`, { off: -12, tone: sizeTone });
  }

  // ── legend: arrows are the E field; the filling
  sch.arrow([14, 48], [30, 48], { head: 5 });
  sch.text(36, 52, 'E field', 'sch-hint', 'start');
  sch.text(W - 14, 52, s.er > 1 ? `filling ε_r = ${+s.er.toPrecision(4)}` : 'air filled', 'sch-hint', 'end');

  // ── footer: filling, wall metal, standard size
  const fill = FILLS[s.fill] ? s.fill : `custom fill, tan δ ${+s.tanD.toPrecision(3)}`;
  const metal = METALS[s.metal] ? s.metal.toLowerCase() : `σ = ${si(s.sigma, 'S/m', 3)}`;
  const std = rect && WR[s.wr] ? ` · ${s.wr}` : !rect ? ` · radius a = ${sizeSolved && failed ? '—' : fmtLen(s.rad)}` : '';
  sch.text(W / 2, H - 5, `${fill} · ${metal} walls${std}`, 'sch-hint');
  return sch.svg();
}
