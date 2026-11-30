/** Beam sketch: the −3 dB cone in the E-plane with its footprint (square plane or ground), and the linear array below. */

import type { CalcReport } from '@/core/calc/types';
import { Schematic } from '@/core/schematic/schematic';
import { si } from '@/core/units';
import type { BeamState } from './def';

const fL = (v: number) => si(v, 'm', 3);
const D2R = Math.PI / 180;
const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));

export function beamDiagram(s: BeamState, r: CalcReport): SVGSVGElement | null {
  const det = r.ok ? (r.details as { G: number; thE: number; thH: number; arrayHpbw: { hpbw: number } | null; arrayD: number; grating: number[] } | undefined) : undefined;
  const failed = !r.ok || r.results.some((x) => x.solved && x.value == null);
  const thE = det?.thE ?? s.thE;
  const thH = det?.thH ?? s.thH;
  if (!(thE > 0) || !(thH > 0)) return null;
  const omni = s.beam === 'omni';
  const sch = new Schematic(440, 372);
  const tE = s.solveFor === 'thE' ? (failed ? 'hl' : 'solved') : '';
  const tG = s.solveFor === 'g' ? (failed ? 'hl' : 'solved') : '';
  const thTxt = (v: number, solved: boolean) => (solved && failed ? '—' : `${+v.toPrecision(4)}°`);

  // headline
  sch.text(20, 20, `G = ${det && !(s.solveFor === 'g' && failed) ? `${det.G.toFixed(2)} dBi` : '—'}`, `sch-label ${tG}`.trim(), 'start');
  sch.text(420, 20, omni ? 'omnidirectional' : `θ_H = ${thTxt(thH, s.solveFor === 'thH')}`, `sch-value ${s.solveFor === 'thH' ? (failed ? 'hl' : 'solved') : ''}`.trim(), 'end');

  const top = 32;
  const H = 208;
  const vis = clamp(thE, 8, 70); // drawn cone angle (deg)
  const notToScale = vis !== thE;
  if (omni) {
    sch.box(14, top, 412, H, 'Elevation cut (side view)');
    const cx = 220;
    const cy = top + 112;
    sch.shape('line', { x1: cx, y1: cy - 70, x2: cx, y2: cy + 70, class: 'sch-body' });
    sch.antenna(cx, cy - 30, { size: 26 });
    for (const dir of [-1, 1]) {
      const L = 170;
      const a = (vis / 2) * D2R;
      const x2 = cx + dir * L * Math.cos(a);
      sch.shape('polygon', { points: `${cx},${cy} ${x2},${cy - L * Math.sin(a)} ${x2},${cy + L * Math.sin(a)}`, class: 'sch-fill-solved', opacity: 0.25 });
      sch.shape('line', { x1: cx, y1: cy, x2: cx + dir * (L + 10), y2: cy, class: 'sch-dim', 'stroke-dasharray': '6 3 1 3' });
    }
    const xa = cx + 120;
    sch.shape('path', { d: `M ${xa} ${cy - 120 * Math.tan((vis / 2) * D2R)} A 120 120 0 0 1 ${xa} ${cy + 120 * Math.tan((vis / 2) * D2R)}`, class: 'sch-dim', fill: 'none' });
    sch.text(cx + 136, cy - 4 - 120 * Math.tan((vis / 2) * D2R), `θ_E = ${thTxt(thE, s.solveFor === 'thE')}`, `sch-label sch-halo ${tE}`.trim(), 'start');
    sch.text(cx - 200, cy + 54, 'uniform in azimuth', 'sch-hint', 'start');
  } else if (s.fp === 'perp') {
    sch.box(14, top, 412, H, 'E-plane (side view), footprint square to the beam');
    const x0 = 56;
    const y0 = top + 104;
    const xp = 330;
    const L = xp - x0;
    const half = Math.min(L * Math.tan((vis / 2) * D2R), 82);
    sch.antenna(x0 - 8, y0 + 4, { size: 22 });
    sch.shape('polygon', { points: `${x0},${y0} ${xp},${y0 - half} ${xp},${y0 + half}`, class: 'sch-fill-solved', opacity: 0.22 });
    sch.shape('line', { x1: x0, y1: y0, x2: xp, y2: y0 - half, class: 'sch-body' });
    sch.shape('line', { x1: x0, y1: y0, x2: xp, y2: y0 + half, class: 'sch-body' });
    sch.shape('line', { x1: x0, y1: y0, x2: xp + 14, y2: y0, class: 'sch-dim', 'stroke-dasharray': '6 3 1 3' });
    sch.shape('line', { x1: xp, y1: y0 - half - 12, x2: xp, y2: y0 + half + 12, class: 'sch-body' });
    const ra = 70;
    const ah = (vis / 2) * D2R;
    sch.shape('path', { d: `M ${x0 + ra * Math.cos(ah)} ${y0 - ra * Math.sin(ah)} A ${ra} ${ra} 0 0 1 ${x0 + ra * Math.cos(ah)} ${y0 + ra * Math.sin(ah)}`, class: 'sch-dim', fill: 'none' });
    // above the upper beam edge, so the label never sits on the line (narrow, clamped cones)
    sch.text(x0 + ra + 8, y0 - (ra + 8) * Math.tan(ah) - 8, `θ_E ${thTxt(thE, s.solveFor === 'thE')}`, `sch-label sch-halo ${tE}`.trim(), 'start');
    const wE = 2 * s.R * Math.tan((thE / 2) * D2R);
    sch.dim([xp + 22, y0 - half], [xp + 22, y0 + half], `w_E ${failed && tE ? '—' : fL(wE)}`, { off: -6, anchor: 'start' });
    sch.dim([x0, y0 + half + 26], [xp, y0 + half + 26], `R = ${fL(s.R)}`, { off: 8 });
    sch.text(xp + 26, y0 + half + 6 > top + H - 30 ? top + 28 : y0 + half + 18, `w_H ${fL(2 * s.R * Math.tan((thH / 2) * D2R))}`, 'sch-value', 'start');
  } else {
    sch.box(14, top, 412, H, 'Vertical plane: footprint on flat ground');
    const x0 = 84;
    const yg = top + H - 34;
    const eps = s.eps;
    // drawn angles: steep enough to read, the near edge never past vertical, the far edge inside the box
    const visEps = clamp(eps, 20, 72);
    const vh = Math.min(vis, visEps - 6, 2 * (88 - visEps)) / 2;
    const hPx = Math.min(130, (410 - x0) * Math.tan((visEps - vh) * D2R));
    const y0 = yg - hPx;
    const xAt = (ang: number) => (ang >= 89.999 ? x0 : x0 + hPx / Math.tan(ang * D2R));
    const near = xAt(visEps + vh);
    const centre = xAt(visEps);
    const farTrue = eps - thE / 2 > 0;
    const farX = farTrue ? xAt(visEps - vh) : 410;
    sch.shape('line', { x1: 20, y1: yg, x2: 420, y2: yg, class: 'sch-body' });
    sch.shape('line', { x1: x0, y1: y0, x2: x0, y2: yg, class: 'sch-body' });
    sch.antenna(x0, y0, { size: 18 });
    const yFar = farTrue ? yg : y0 + 18;
    sch.shape('polygon', { points: farTrue ? `${x0},${y0} ${near},${yg} ${farX},${yFar}` : `${x0},${y0} ${near},${yg} 410,${yg} 410,${yFar}`, class: 'sch-fill-solved', opacity: 0.22 });
    sch.shape('line', { x1: x0, y1: y0, x2: near, y2: yg, class: 'sch-body' });
    sch.shape('line', { x1: x0, y1: y0, x2: farX, y2: yFar, class: farTrue ? 'sch-body' : 'sch-line hl' });
    sch.shape('line', { x1: x0, y1: y0, x2: centre, y2: yg, class: 'sch-dim', 'stroke-dasharray': '6 3 1 3' });
    sch.shape('line', { x1: near, y1: yg, x2: farTrue ? farX : 410, y2: yg, class: 'sch-line solved', 'stroke-width': 4 });
    sch.dim([x0 - 16, y0], [x0 - 16, yg], `h ${fL(s.R * Math.sin(eps * D2R))}`, { off: 6, anchor: 'end' });
    sch.text(centre + 6, yg - 8, `ε ${+eps.toPrecision(4)}°`, 'sch-value sch-halo', 'start');
    sch.text(x0 + 12, y0 - 18, `θ_E ${thTxt(thE, s.solveFor === 'thE')}`, `sch-label sch-halo ${tE}`.trim(), 'start');
    const fp = r.results;
    const v = (k: string) => fp.find((x) => x.key === k)?.display ?? '—';
    sch.text(220, yg + 20, `near ${v('near')} · far ${v('far')}`, `sch-value ${farTrue ? '' : 'hl'}`.trim(), 'middle');
  }
  if (notToScale || (s.fp === 'ground' && !omni && (s.eps < 20 || s.eps > 72))) sch.text(420, top + H - 6, 'angle not to scale', 'sch-hint', 'end');

  // ── linear array
  const ya = 300;
  sch.box(14, 250, 412, 116, 'Uniform linear array');
  const N = Math.max(2, Math.round(s.N));
  const shown = Math.min(N, 12);
  const pitch = Math.min(28, 200 / (shown - 1));
  const xa0 = 220 - (pitch * (shown - 1)) / 2;
  sch.shape('line', { x1: xa0 - 30, y1: ya, x2: xa0 + pitch * (shown - 1) + 30, y2: ya, class: 'sch-dim', 'stroke-dasharray': '6 3 1 3' });
  for (let i = 0; i < shown; i++) {
    const x = xa0 + i * pitch;
    if (N > 12 && i === 6) sch.text(x, ya + 4, '…', 'sch-value');
    else sch.shape('circle', { cx: x, cy: ya, r: 4, class: 'sch-block' });
  }
  sch.dim([xa0, ya + 16], [xa0 + pitch, ya + 16], `d ${+s.dLam.toPrecision(3)}λ`, { off: -12 });
  const th0 = s.arr === 'broadside' ? 90 : s.arr === 'endfire' ? 0 : s.th0;
  const xc = 220;
  const L = 40;
  const tip: [number, number] = [xc + L * Math.cos(th0 * D2R) * (th0 < 1 || th0 > 179 ? 3.2 : 1), ya - L * Math.sin(th0 * D2R)];
  sch.arrow([xc, ya], tip, { tone: 'solved' });
  for (const g of det?.grating ?? []) sch.arrow([xc, ya], [xc + 36 * Math.cos(g * D2R) * (g < 1 || g > 179 ? 3.2 : 1), ya - 36 * Math.sin(g * D2R)], { tone: 'hl', dashed: true });
  const hp = det?.arrayHpbw?.hpbw;
  sch.text(24, 356, `N = ${N} · θ₀ = ${+th0.toPrecision(4)}° · −3 dB ${hp != null ? `${hp.toFixed(1)}°` : '—'} · D ${det ? `${(10 * Math.log10(det.arrayD)).toFixed(1)} dBi` : '—'}`, 'sch-value', 'start');
  if (det?.grating.length) sch.text(420, 356, 'grating lobe', 'sch-label hl', 'end');
  return sch.svg();
}
