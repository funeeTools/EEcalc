/** Differential pair — cross-section that follows the topology: traces, planes, dielectric (and cover), dimensions, odd-mode field. */

import type { CalcReport } from '@/core/calc/types';
import { type PcbMat, pcbLegend, pcbRect } from '@/core/schematic/pcb';
import { Schematic } from '@/core/schematic/schematic';
import { si } from '@/core/units';
import type { DiffState } from './def';

const fLen = (m: number) => si(m, 'm', 3);
const XL = 14;
const XR = 446;
const CX = 230;
const PLANE = 7;

export function pairDiagram(s: DiffState, r: CalcReport): SVGSVGElement {
  const failed = !r.ok;
  const tone = (k: string) => (s.solveFor === k ? (failed ? 'hl' : 'solved') : '');
  const val = (k: keyof DiffState) => (failed && s.solveFor === k ? '—' : fLen(s[k] as number));
  const pos = (v: number, d: number) => (Number.isFinite(v) && v > 0 ? v : d);
  const topo = s.topology;
  const bc = topo === 'bc';
  const W = pos(s.w, 0.2e-3);
  const S = pos(s.s, 0.2e-3);
  const T = Number.isFinite(s.t) && s.t > 0 ? s.t : 0;
  const hints: string[] = [];

  // ── one scale k for W and T (style guide §7b) ──
  const span = bc ? W : 2 * W + S;
  // broadside: the stack (gap + both coppers) must fit about 150 px too, so the gap keeps its proportion to W
  let k = Math.min(300 / W, (bc ? 300 : 340) / span, T > 0 ? 40 / T : Infinity, bc ? 150 / (S + 2 * T) : Infinity);
  const tMin = bc ? 6 : 5;
  let past = false;
  if (T > 0 && T * k < tMin) k = tMin / T;
  let wPx = W * k;
  let sPx = S * k;
  const tPx = T > 0 ? T * k : 3;
  if (bc && wPx < 40) {
    wPx = 40;
    hints.push('W widened');
  } else if (wPx < 3) {
    wPx = 3;
    hints.push('W widened to be visible');
  }
  if (!bc) {
    if (sPx < 14) {
      sPx = 14;
      hints.push('S widened');
    } else if (sPx > 150) {
      sPx = 150;
      hints.push('S shortened');
    }
    if (CX - sPx / 2 - wPx < XL + 2) past = true;
  } else if (wPx > XR - XL - 60) past = true;
  if (T === 0) hints.push('T = 0 drawn thin');

  // ── vertical layout ──
  const clampH = (v: number, lo: number, hi: number) => {
    const px = v * k;
    if (px < lo || px > hi) {
      if (!hints.includes('heights not to scale')) hints.push('heights not to scale');
      return Math.min(Math.max(px, lo), hi);
    }
    return px;
  };
  const yTop = 94; // top of the board (plane, cover or copper)
  const legendH = 40;
  let yCu: number; // top of the (upper) copper
  let yBot: number; // top of the bottom plane
  let sch: Schematic;
  const mats: PcbMat[] = [];
  const names: Partial<Record<PcbMat, string>> = {};
  const hDims: { a: number; b: number; label: string; tone: string; at?: number }[] = [];

  const traceRects = (y: number): [number, number][] => {
    if (bc) return past ? [[XL - 2, XR + 2]] : [[CX - wPx / 2, CX + wPx / 2]];
    const l: [number, number] = [CX - sPx / 2 - wPx, CX - sPx / 2];
    const rr: [number, number] = [CX + sPx / 2, CX + sPx / 2 + wPx];
    void y;
    return past ? [[XL - 2, l[1]], [rr[0], XR + 2]] : [l, rr];
  };

  if (topo === 'ms' || topo === 'ems') {
    const hPx = clampH(pos(s.h, 0.2e-3), 36, 110);
    const hcPx = topo === 'ems' ? (s.hc > 0 ? clampH(s.hc, 8, 80) : 0) : 0;
    yCu = yTop + hcPx;
    const ySub = yCu + tPx;
    yBot = ySub + hPx;
    sch = new Schematic(460, yBot + PLANE + 18 + legendH);
    pcbRect(sch, 'fr4', XL, ySub, XR - XL, hPx, { layer: 'back' });
    pcbRect(sch, 'cu', XL, yBot, XR - XL, PLANE, { layer: 'back' });
    if (topo === 'ems') {
      const mask = s.cover === 'mask';
      pcbRect(sch, mask ? 'mask' : 'fr4', XL, yCu - hcPx, XR - XL, hcPx + tPx, { layer: 'back' });
      if (mask) mats.push('mask');
      if (hcPx >= 14) sch.text(XL + 6, yCu - hcPx / 2 + 4, `ε_r,c = ${+s.erc.toPrecision(3)}`, 'sch-label sch-halo', 'start');
      hDims.push({ a: yCu - hcPx, b: yCu, label: `H_c = ${fLen(s.hc)}`, tone: '' });
      names.fr4 = mask ? 'Laminate' : s.cover === 'same' ? 'Laminate (and cover)' : `Laminate; cover ε_r ${+s.erc.toPrecision(3)}`;
    } else names.fr4 = 'Laminate';
    hDims.push({ a: ySub, b: yBot, label: `H = ${val('h')}`, tone: tone('h') });
    sch.text(XL + 6, ySub + hPx / 2 + 16, `ε_r = ${+s.er.toPrecision(4)}`, 'sch-label sch-halo', 'start');
  } else if (topo === 'ss' || topo === 'oss') {
    let aPx: number;
    let bPx: number;
    if (topo === 'ss') {
      const half = clampH((pos(s.b, 0.4e-3) - T) / 2, 26, 80);
      aPx = half;
      bPx = half;
    } else {
      aPx = clampH(pos(s.h2, 0.3e-3), 22, 90);
      bPx = clampH(pos(s.h1, 0.15e-3), 22, 90);
    }
    const yPl = yTop; // top plane top
    const yD = yPl + PLANE;
    yCu = yD + aPx;
    yBot = yCu + tPx + bPx;
    sch = new Schematic(460, yBot + PLANE + 18 + legendH);
    pcbRect(sch, 'cu', XL, yPl, XR - XL, PLANE, { layer: 'back' });
    pcbRect(sch, 'fr4', XL, yD, XR - XL, yBot - yD, { layer: 'back' });
    pcbRect(sch, 'cu', XL, yBot, XR - XL, PLANE, { layer: 'back' });
    if (topo === 'ss') hDims.push({ a: yD, b: yBot, label: `b = ${val('b')}`, tone: tone('b'), at: 0.25 });
    else {
      hDims.push({ a: yD, b: yCu, label: `H₂ = ${val('h2')}`, tone: tone('h2') });
      hDims.push({ a: yCu + tPx, b: yBot, label: `H₁ = ${val('h1')}`, tone: tone('h1') });
      // centre line of the plane spacing
      const yMid = (yD + yBot) / 2;
      sch.shape('line', { x1: XL + 4, y1: yMid, x2: XR - 70, y2: yMid, class: 'sch-dim', 'stroke-dasharray': '3 4' });
      sch.text(XL + 6, yMid - 4, 'centre', 'sch-hint sch-halo', 'start');
    }
    sch.text(XL + 6, yBot - 8, `ε_r = ${+s.er.toPrecision(4)}`, 'sch-label sch-halo', 'start');
    names.fr4 = 'Laminate';
  } else {
    const hPx = clampH(pos(s.h, 0.3e-3), 22, 80);
    const gPx = clampH(S, 16, 150);
    const yPl = yTop;
    const yD = yPl + PLANE;
    yCu = yD + hPx; // upper trace top
    yBot = yCu + tPx + gPx + tPx + hPx;
    sch = new Schematic(460, yBot + PLANE + 18 + legendH);
    pcbRect(sch, 'cu', XL, yPl, XR - XL, PLANE, { layer: 'back' });
    pcbRect(sch, 'fr4', XL, yD, XR - XL, yBot - yD, { layer: 'back' });
    pcbRect(sch, 'cu', XL, yBot, XR - XL, PLANE, { layer: 'back' });
    hDims.push({ a: yD, b: yCu, label: `H = ${val('h')}`, tone: tone('h') });
    hDims.push({ a: yCu + 2 * tPx + gPx, b: yBot, label: `H = ${val('h')}`, tone: tone('h') });
    sch.text(XL + 6, yBot - 8, `ε_r = ${+s.er.toPrecision(4)}`, 'sch-label sch-halo', 'start');
    names.fr4 = 'Laminate';
    // traces: upper (−) and lower (+)
    const [x0, x1] = traceRects(0)[0];
    const yLow = yCu + tPx + gPx;
    pcbRect(sch, 'cu', x0, yCu, x1 - x0, tPx);
    pcbRect(sch, 'cu', x0, yLow, x1 - x0, tPx);
    // gap dimension and odd-mode field, right of the traces (or inside when they run past)
    const xg = past ? CX + 70 : Math.min(x1 + 14, XR - 120);
    sch.dim([xg, yCu + tPx], [xg, yLow], '', { tone: tone('s') });
    sch.text(xg + 6, (yCu + tPx + yLow) / 2 + 4, `S = ${val('s')}`, `sch-label sch-halo ${tone('s')}`.trim(), 'start');
    if (gPx >= 18) sch.arrow([CX, yLow - 1], [CX, yCu + tPx + 1], { head: 6 });
    const xs = past ? XL + 30 : Math.max(x0 - 8, XL + 30);
    sch.text(xs, yCu + tPx / 2 + 4, '−', 'sch-label sch-halo', 'end');
    sch.text(xs, yLow + tPx / 2 + 4, '+', 'sch-label sch-halo', 'end');
    sch.text(CX - 10, (yCu + tPx + yLow) / 2 + 4, 'E, odd mode', 'sch-hint sch-halo', 'end');
    const tLab = T > 0 ? `T = ${fLen(T)}` : 'T = 0';
    if (!past && x1 + 84 < XR - 110) sch.text(x1 + 8, yLow + tPx + 14, tLab, 'sch-value sch-halo', 'start');
    else sch.text(CX + 60, yLow + tPx + 14, tLab, 'sch-value sch-halo', 'middle');
    // W above the top plane, extension lines down to the upper trace
    wDim(sch, x0, x1, yTop - 10, yCu, past, val('w'), tone('w'));
    mats.unshift('cu', 'fr4');
    finish(sch, s, r, hDims, hints, past, mats, names, yBot);
    return sch.svg();
  }

  // ── edge-coupled traces ──
  const tr = traceRects(yCu);
  for (const [a, b] of tr) pcbRect(sch, 'cu', a, yCu, b - a, tPx);
  const gL = CX - sPx / 2;
  const gR = CX + sPx / 2;
  const yDimTop = topo === 'ms' ? yCu - 12 : yTop - 10;
  // S dimension (upper row) and W (lower row)
  sch.dim([gL, yDimTop - 22], [gR, yDimTop - 22], '', { tone: tone('s') });
  for (const x of [gL, gR]) sch.shape('line', { x1: x, y1: yDimTop - 22, x2: x, y2: yCu, class: 'sch-dim' });
  sch.text(CX, yDimTop - 28, `S = ${val('s')}`, `sch-label ${tone('s')}`.trim(), 'middle');
  wDim(sch, tr[0][0], tr[0][1], yDimTop, yCu, past, val('w'), tone('w'));
  // T: beside the right trace when there is room, else above its right end (in the margin over the board)
  const rEnd = Math.min(tr[1][1], XR);
  const tLab = T > 0 ? `T = ${fLen(T)}` : 'T = 0';
  if (!past && rEnd + 84 < XR - 8) sch.text(rEnd + 6, yCu + tPx / 2 + 4, tLab, 'sch-value sch-halo', 'start');
  else sch.text(Math.min(rEnd, XR - 30), yDimTop - 4, tLab, 'sch-value', 'end');
  // odd-mode field: + → − across the gap, and through the dielectric to the plane for microstrip
  const yMidCu = yCu + tPx / 2;
  if (sPx >= 22) sch.arrow([gL + 2, yMidCu], [gR - 2, yMidCu], { head: 6 });
  const xPlus = past ? gL - 30 : tr[0][0] + 0.3 * (tr[0][1] - tr[0][0]);
  // keep clear of the height labels on the right
  const xMinus = Math.min(past ? gR + 30 : tr[1][0] + 0.7 * (tr[1][1] - tr[1][0]), XR - 130);
  const yUnder = yCu + tPx;
  if (topo === 'ms' || topo === 'ems') {
    const yPl = yBot - 2;
    if (yPl - yUnder > 26) {
      sch.arrow([xPlus, yUnder + 3], [xPlus, yPl], { head: 6 });
      sch.arrow([xMinus, yPl], [xMinus, yUnder + 3], { head: 6 });
    }
  }
  // signs under the facing edges when the gap is wide enough, else beside the field arrows
  if (sPx >= 34) {
    sch.text(gL + 4, yUnder + 14, '+', 'sch-label sch-halo', 'start');
    sch.text(gR - 4, yUnder + 14, '−', 'sch-label sch-halo', 'end');
  } else {
    sch.text(xPlus - 8, yUnder + 14, '+', 'sch-label sch-halo', 'end');
    sch.text(xMinus + 8, yUnder + 14, '−', 'sch-label sch-halo', 'start');
  }
  if (yUnder + 36 < yBot) sch.text(CX, yUnder + 30, 'E field, odd mode', 'sch-hint sch-halo', 'middle');
  else hints.push('arrows: odd-mode E field');
  mats.unshift('cu', 'fr4');
  finish(sch, s, r, hDims, hints, past, mats, names, yBot);
  return sch.svg();
}

/** W dimension at yDim over the trace [x0, x1]; outward arrows to the edges when the trace runs past them. */
function wDim(sch: Schematic, x0: number, x1: number, yDim: number, yCu: number, past: boolean, v: string, tone: string): void {
  const lab = `W = ${v}`;
  if (!past) {
    sch.dim([x0, yDim], [x1, yDim], '', { tone });
    for (const x of [x0, x1]) sch.shape('line', { x1: x, y1: yDim - 5, x2: x, y2: yCu, class: 'sch-dim' });
    const need = lab.length * 6.6 + 6;
    if (x1 - x0 >= need) sch.text((x0 + x1) / 2, yDim - 6, lab, `sch-label ${tone}`.trim(), 'middle');
    else if (x0 - XL >= need) sch.text(x0 - 4, yDim - 6, lab, `sch-label ${tone}`.trim(), 'end');
    else sch.text(x0, yDim - 14, lab, `sch-label ${tone}`.trim(), 'start');
    return;
  }
  // the trace runs past the left edge: arrow from its visible right end out to the edge
  const xa = Math.max(x0, XL + 2);
  sch.arrow([(xa + x1) / 2 + 30, yDim], [xa, yDim], { tone, head: 7 });
  sch.shape('line', { x1, y1: yDim - 5, x2: x1, y2: yCu, class: 'sch-dim' });
  sch.dim([(xa + x1) / 2 + 30, yDim], [x1, yDim], '', { tone });
  sch.text(xa + 4, yDim - 6, `${lab} (runs past the edge)`, `sch-label ${tone}`.trim(), 'start');
}

function finish(sch: Schematic, s: DiffState, r: CalcReport, hDims: { a: number; b: number; label: string; tone: string; at?: number }[], hints: string[], past: boolean, mats: PcbMat[], names: Partial<Record<PcbMat, string>>, yBot: number): void {
  // heights on the right
  const xd = XR - 8;
  for (const d of hDims) {
    if (d.b - d.a < 4) continue;
    sch.dim([xd, d.a], [xd, d.b], '', { tone: d.tone });
    sch.text(xd - 6, d.a + (d.b - d.a) * (d.at ?? 0.5) + 4, d.label, `sch-label sch-halo ${d.tone}`.trim(), 'end');
  }
  const failed = !r.ok;
  const zd = r.results.find((x) => x.key === 'zd');
  const zc = r.results.find((x) => x.key === 'zcm');
  const zTone = s.solveFor === 'zd' ? (failed ? 'hl' : 'solved') : '';
  const zText = failed && s.solveFor === 'zd' ? '—' : (zd?.display ?? `${si(s.zd, 'Ω', 4)} (target)`);
  const name = { ms: 'Surface microstrip pair', ems: 'Embedded microstrip pair', ss: 'Centred stripline pair', oss: 'Off-centre stripline pair', bc: 'Broadside stripline pair' }[s.topology];
  sch.text(XL, 16, `${name} · Z_diff = ${zText}`, `sch-caption ${zTone}`.trim(), 'start');
  if (zc) sch.text(XL, 34, `Z_cm = ${zc.display}`, 'sch-value', 'start');
  const hint = [past ? 'to scale · runs past both edges' : 'W and T to scale', ...hints].join(' · ');
  // a long hint goes under the legend, so it cannot reach the Z_cm line
  if (hint.length <= 46) sch.text(XR, 34, hint, 'sch-hint', 'end');
  else sch.text(XR, yBot + PLANE + 38, hint, 'sch-hint', 'end');
  pcbLegend(sch, XL, yBot + PLANE + 22, mats, { names, colW: mats.length > 2 ? 140 : 160 });
}
