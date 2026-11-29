/** Coplanar waveguide — cross-section: strip, gaps, coplanar grounds, substrate, backing plane and cover. */

import type { CalcReport } from '@/core/calc/types';
import { pcbLegend, pcbRect } from '@/core/schematic/pcb';
import { Schematic } from '@/core/schematic/schematic';
import { si } from '@/core/units';
import type { CpwState } from './def';

const fLen = (m: number) => si(m, 'm', 3);

export function cpwDiagram(s: CpwState, r: CalcReport): SVGSVGElement {
  const failed = !r.ok;
  const tone = (k: string) => (s.solveFor === k ? (failed ? 'hl' : 'solved') : '');
  const val = (k: 'w' | 'g' | 'h', v: number) => (failed && s.solveFor === k ? '—' : fLen(v));
  const ok = (v: number) => Number.isFinite(v) && v > 0;
  const W = ok(s.w) ? s.w : 1e-3;
  const G = ok(s.g) ? s.g : 0.3e-3;
  const H = ok(s.h) ? s.h : 0.5e-3;
  const T = Number.isFinite(s.t) && s.t > 0 ? s.t : 0;
  const hints: string[] = [];

  // one horizontal scale for W and G (strip + gaps at most 260 px, at least 60 px)
  const k = Math.min(260 / (W + 2 * G), 1e12);
  let wPx = W * k;
  let gPx = G * k;
  if (gPx < 6) {
    gPx = 6;
    wPx = Math.max(260 - 12, 20);
    hints.push('gaps widened to be visible');
  }
  if (wPx < 8) {
    wPx = 8;
    hints.push('W widened to be visible');
  }
  let tPx = T * k;
  if (T > 0 && tPx < 3) {
    tPx = 3;
    hints.push('t enlarged');
  } else if (tPx > 24) {
    tPx = 24;
    hints.push('t clamped');
  }
  if (T === 0) tPx = 2;
  let hPx = H * k;
  if (hPx < 34 || hPx > 100) {
    hPx = Math.min(Math.max(hPx, 34), 100);
    hints.push('h not to scale');
  }
  const cx = 214;
  const xL = 20;
  const xR = 408;
  const yS = s.cover ? 146 : 128; // top of the substrate
  const yB = yS + hPx; // bottom of the substrate
  const sch = new Schematic(440, Math.max(262, yB + (s.kind === 'cpwg' ? 7 : 0) + 48));
  const yLeg = sch.height - 10;

  // substrate, backing plane
  pcbRect(sch, 'fr4', xL, yS, xR - xL, hPx, { layer: 'back' });
  if (s.kind === 'cpwg') {
    pcbRect(sch, 'cu', xL, yB, xR - xL, 7, { layer: 'back' });
    // stitching vias at the far ends of the ground pours
    for (const x of [xL + 10, xR - 18]) pcbRect(sch, 'cu', x, yS, 8, hPx, { layer: 'back' });
  }
  // strip and grounds
  const x1 = cx - wPx / 2;
  const x2 = cx + wPx / 2;
  pcbRect(sch, 'cu', x1, yS - tPx, wPx, tPx);
  pcbRect(sch, 'cu', xL, yS - tPx, x1 - gPx - xL, tPx);
  pcbRect(sch, 'cu', x2 + gPx, yS - tPx, xR - x2 - gPx, tPx);

  // W label: on its dimension line when it fits over the strip, otherwise lifted above the G label row
  const wLab = `W = ${val('w', s.w)}`;
  const wFits = wPx >= wLab.length * 6.6 + 8;
  // cover
  if (s.cover) {
    let hcPx = (ok(s.hc) ? s.hc : 1e-3) * k;
    const hcMin = wFits ? 56 : 80;
    if (hcPx < hcMin || hcPx > 96) {
      hcPx = Math.min(Math.max(hcPx, hcMin), 96);
      if (!hints.includes('h not to scale')) hints.push('cover height not to scale');
    }
    const yC = yS - tPx - hcPx;
    pcbRect(sch, 'cu', xL, yC - 6, xR - xL, 6, { layer: 'back' });
    sch.dim([xR + 12, yC], [xR + 12, yS - tPx], '', {});
    sch.text(xL + 4, yC + 16, `metal cover · h_c = ${fLen(s.hc)}`, 'sch-label', 'start');
  }

  // dimensions: W above the strip, G over the right gap, h on the right
  const yDim = yS - tPx - 12;
  sch.dim([x1, yDim], [x2, yDim], wFits ? wLab : '', { tone: tone('w') });
  if (!wFits) sch.text(cx, yDim - 34, wLab, `sch-label ${tone('w')}`.trim(), 'middle');
  sch.dim([x2, yDim - 22], [x2 + gPx, yDim - 22], '', { tone: tone('g') });
  sch.text(x2 + gPx + 6, yDim - 18, `G = ${val('g', s.g)}`, `sch-label ${tone('g')}`.trim(), 'start');
  sch.shape('line', { x1: x2, y1: yDim - 26, x2: x2, y2: yS - tPx, class: 'sch-dim' });
  sch.shape('line', { x1: x2 + gPx, y1: yDim - 26, x2: x2 + gPx, y2: yS - tPx, class: 'sch-dim' });
  sch.dim([xR + 12, yS], [xR + 12, yB], '', { tone: tone('h') });
  sch.text(xR - 26, (yS + yB) / 2 + 4, `h = ${val('h', s.h)}`, `sch-label sch-halo ${tone('h')}`.trim(), 'end');
  sch.text(xL + 8, yS + hPx / 2 + 4, `ε_r = ${+s.er.toPrecision(4)}`, 'sch-label sch-halo', 'start');
  if (T > 0) sch.text(xL + 4, yS - tPx - 6, `t = ${fLen(T)}`, 'sch-value', 'start');
  sch.text(xL + 4, yB + (s.kind === 'cpwg' ? 20 : 14), s.kind === 'cpwg' ? 'ground plane, vias to the top grounds' : 'no ground plane below', 'sch-hint', 'start');

  const z = r.results.find((x) => x.key === 'z0');
  sch.text(xL, 18, `${s.kind === 'cpwg' ? 'Grounded CPW' : 'CPW'} · Z₀ = ${failed && s.solveFor === 'z0' ? '—' : z?.display ?? `${si(s.z0, 'Ω', 4)} (target)`}`, `sch-caption ${tone('z0')}`.trim(), 'start');
  const eps = r.results.find((x) => x.key === 'epsEff');
  if (eps) sch.text(xL, 32, `ε_eff = ${eps.display}`, 'sch-value', 'start');
  if (hints.length) sch.text(xR, 32, hints.join(' · '), 'sch-hint', 'end');
  else sch.text(xR, 32, 'W, G, t and h to scale', 'sch-hint', 'end');
  pcbLegend(sch, xL, yLeg, ['cu', 'fr4'], { names: { fr4: 'Substrate' } });
  return sch.svg();
}
