/** Patch antenna: top view (W, L, feed and its dimensions, to scale) over a side view of the substrate. */

import type { CalcReport } from '@/core/calc/types';
import { pcbLegend, pcbRect, pcbShape, type PcbMat } from '@/core/schematic/pcb';
import { Schematic } from '@/core/schematic/schematic';
import { si } from '@/core/units';
import type { PatchState } from './def';

interface Det {
  l: number;
  w: number;
  f: number;
  y0: number;
  rin: number;
  wf: number | null;
  zt: number | null;
  wt: number | null;
  lt: number | null;
}

export function patchDiagram(s: PatchState, r: CalcReport): SVGSVGElement | null {
  const failed = !r.ok;
  const det = !failed ? (r.details as unknown as Det) : undefined;
  const L = det?.l ?? s.l;
  const W = det?.w ?? s.w;
  if (!(L > 0) || !(W > 0) || !(s.h > 0)) return null;
  const tone = (on: boolean) => (on ? (failed ? 'hl' : 'solved') : '');
  const shown = (on: boolean, txt: string) => (on && failed ? '—' : txt);
  const wSolved = s.solveFor === 'w';
  const lSolved = s.solveFor === 'w' || s.solveFor === 'l';
  const fSolved = s.solveFor === 'f';
  const posFeed = s.feed !== 'qw';
  const ySolved = posFeed && s.feedSolve === 'y0';
  const rSolved = posFeed && s.feedSolve === 'rin';

  // ── one scale for the top view (W and L to scale), and the same horizontal scale for the side view
  const k = Math.min(190 / L, 118 / W);
  const sy = 252;
  const hRaw = s.h * k;
  const hPx = Math.min(Math.max(hRaw, 8), 24);
  const txtY = sy + hPx + (s.feed === 'probe' ? 33 : 20);
  const legY = txtY + 26;
  const sch = new Schematic(460, legY + 8);
  const lp = L * k;
  const wp = W * k;
  const px0 = 180;
  const px1 = px0 + lp;
  const cy = 122;
  const subX0 = 16;
  const subX1 = px1 + 24;
  const top = cy - wp / 2;
  const bot = cy + wp / 2;

  sch.text(subX0, 14, 'Top view', 'sch-hint', 'start');
  sch.text(444, 14, `f = ${shown(fSolved, si(det?.f ?? s.f, 'Hz', 4))}`, `sch-label ${tone(fSolved)}`.trim(), 'end');

  pcbRect(sch, 'fr4Bare', subX0, 28, subX1 - subX0, 190, { layer: 'back' });
  pcbRect(sch, 'cu', px0, top, lp, wp, { tone: wSolved || lSolved ? (failed ? 'hl' : 'solved') : '' });

  const wf = det?.wf ?? null;
  const wfPx = wf != null ? Math.min(Math.max(wf * k, 2.5), wp * 0.5) : 3;
  const y0 = det?.y0 ?? s.y0;
  const y0Px = Math.min(Math.max(y0 * k, 0), lp / 2);
  const lineLabelY = cy - wfPx / 2 - 7;
  const below = cy + wfPx / 2 + 15;

  if (s.feed === 'inset') {
    // notch (gap not modelled: drawn half a line width each side), then the line running into it
    const gap = Math.max(wfPx * 0.5, 3);
    if (y0Px > 0.5) pcbRect(sch, 'fr4Bare', px0, cy - wfPx / 2 - gap, y0Px, wfPx + 2 * gap);
    pcbRect(sch, 'cu', subX0, cy - wfPx / 2, px0 - subX0 + y0Px, wfPx);
  } else if (s.feed === 'qw') {
    const lt = det?.lt ?? null;
    const wt = det?.wt ?? null;
    const ltPx = lt != null ? Math.min(Math.max(lt * k, 40), 90) : 60;
    const wtPx = wt != null ? Math.min(Math.max(wt * k, 2), wp * 0.8) : wfPx;
    pcbRect(sch, 'cu', subX0, cy - wfPx / 2, px0 - ltPx - subX0, wfPx);
    pcbRect(sch, 'cu', px0 - ltPx, cy - wtPx / 2, ltPx, wtPx);
    const zt = det?.zt;
    sch.text(px0 - ltPx / 2, cy - Math.max(wtPx, wfPx) / 2 - 7, zt != null ? `Z_t = ${si(zt, 'Ω', 4)}` : 'Z_t', 'sch-label sch-halo');
    sch.text(px0 - ltPx / 2, cy + Math.max(wtPx, wfPx) / 2 + 15, lt != null ? `λ/4 = ${si(lt, 'm', 3)}` : 'λ/4', 'sch-value sch-halo');
  } else {
    // coaxial probe seen from above: the pin through a pad
    const xp = px0 + y0Px;
    pcbShape(sch, 'hole', 'circle', { cx: xp, cy, r: Math.min(Math.max((s.dProbe * k) / 2, 2.5), 8) });
  }

  // feed-line labels (left of the patch)
  if (s.feed !== 'probe') {
    sch.text(subX0 + 6, lineLabelY, `Z₀ = ${si(s.z0, 'Ω', 3)}`, 'sch-label sch-halo', 'start');
    sch.text(subX0 + 6, below, `W_f = ${wf != null ? si(wf, 'm', 3) : '—'}`, 'sch-value sch-halo', 'start');
  } else {
    sch.text(px0 + y0Px, cy + 20, `probe ⌀ ${si(s.dProbe, 'm', 3)}`, 'sch-value sch-halo');
  }

  // L above, W at the right, feed position below
  sch.dim([px0, top - 12], [px1, top - 12], `L = ${shown(lSolved, si(L, 'm', 4))}`, { tone: tone(lSolved) });
  sch.dim([px1 + 12, top], [px1 + 12, bot], '', { tone: tone(wSolved) });
  sch.text(px1 + 18, cy - 3, 'W', `sch-label ${tone(wSolved)}`.trim(), 'start');
  sch.text(px1 + 18, cy + 12, shown(wSolved, si(W, 'm', 4)), `sch-value ${tone(wSolved)}`.trim(), 'start');
  if (posFeed) {
    const yD = bot + 12;
    if (y0Px > 1) sch.dim([px0, yD], [px0 + y0Px, yD], '', { tone: tone(ySolved) });
    sch.text(px0 + Math.max(y0Px, 0) + 6, yD + 4, `y₀ = ${shown(ySolved, si(y0, 'm', 4))}`, `sch-label sch-halo ${tone(ySolved)}`.trim(), 'start');
    const rTxt = `R_in = ${shown(rSolved, si(det?.rin ?? s.rin, 'Ω', 4))}`;
    sch.text(px0 + Math.max(y0Px, 0) + 6, yD + 19, rTxt, `sch-value sch-halo ${tone(rSolved)}`.trim(), 'start');
  }

  // ── side view
  const cuPx = 3.5;
  sch.text(subX0, sy - 14, `Side view${Math.abs(hPx - hRaw) > 0.5 ? ' (h not to scale)' : ''}`, 'sch-hint', 'start');
  pcbRect(sch, 'fr4', subX0, sy, subX1 - subX0, hPx, { layer: 'back' });
  pcbRect(sch, 'cu', subX0, sy + hPx, subX1 - subX0, 4, { layer: 'back' });
  pcbRect(sch, 'cu', px0, sy - cuPx, lp, cuPx);
  if (s.feed !== 'probe') pcbRect(sch, 'cu', subX0, sy - cuPx, px0 - subX0, cuPx);
  else {
    const xp = px0 + y0Px;
    sch.shape('line', { x1: xp, y1: sy - cuPx, x2: xp, y2: sy + hPx + 14, class: 'sch-line' });
    sch.text(xp + 6, sy + hPx + 15, 'coax', 'sch-hint', 'start');
  }
  sch.dim([subX1 + 10, sy], [subX1 + 10, sy + hPx], '');
  sch.text(subX1 + 16, sy + hPx / 2 + 4, `h = ${si(s.h, 'm', 3)}`, 'sch-label', 'start');
  sch.text(subX0, txtY, `ε_r = ${+s.er.toPrecision(4)} · tan δ = ${+s.tanD.toPrecision(3)} · ground plane below`, 'sch-value', 'start');

  const mats: PcbMat[] = ['cu', 'fr4', 'fr4Bare'];
  if (s.feed === 'probe') mats.push('hole');
  pcbLegend(sch, subX0, legY, mats, { cols: 4, colW: 110, names: { fr4: 'Substrate', fr4Bare: 'Substrate (top)', hole: 'Probe pin' } });
  return sch.svg();
}
