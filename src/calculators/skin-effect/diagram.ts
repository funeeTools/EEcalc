/**
 * Skin depth & AC resistance — drawing that follows the Conductor choice:
 *  - round wire: the cross-section to scale, the outer ring one skin depth thick in copper, the core faded;
 *  - PCB trace: W × T on one scale (style guide §7b) with the plane(s) of the return path, the carrying skin
 *    layer(s) in copper and the rest faded, the depth x dashed, and bars for the share and the copper used.
 */

import type { CalcReport } from '@/core/calc/types';
import { pcbLegend, pcbRect } from '@/core/schematic/pcb';
import { Schematic, type Pt } from '@/core/schematic/schematic';
import { si } from '@/core/units';
import { MATERIALS, type SkinState, pct } from './def';

const fLen = (m: number) => si(m, 'm', 3);
/** Faded copper: the part of the conductor that carries little current. */
function faded(sch: Schematic, tag: string, attrs: Record<string, number>) {
  sch.shape(tag, { ...attrs, fill: 'var(--sch-fill)', stroke: 'none' });
  sch.shape(tag, { ...attrs, class: 'xs-cu-soft' });
}

export function skinDiagram(s: SkinState, r: CalcReport): SVGSVGElement {
  return s.conductor === 'trace' ? traceSection(s, r) : wireSection(s, r);
}

function solvedTone(_s: SkinState, r: CalcReport, on: boolean): string {
  return on ? (r.ok ? 'solved' : 'hl') : '';
}

function wireSection(s: SkinState, r: CalcReport): SVGSVGElement {
  const sch = new Schematic(440, 270);
  const det = (r.ok ? r.details : undefined) as { delta?: number; ratio?: number; x?: number } | undefined;
  const a = s.d > 0 ? s.d / 2 : 1e-3;
  const delta = det?.delta ?? s.delta;
  const cx = 124;
  const cy = 122;
  const R = 90;
  let ring = (delta / a) * R;
  let hint = 'to scale';
  if (ring >= R) hint = 'δ ≥ radius: current nearly uniform';
  else if (ring < 4) {
    ring = 4;
    hint = 'δ ring widened to be visible';
  }
  sch.shape('circle', { cx, cy, r: R, class: 'xs-cu' });
  if (ring < R) faded(sch, 'circle', { cx, cy, r: R - ring });
  // d below the wire
  const yd = cy + R + 18;
  sch.shape('line', { x1: cx - R, y1: cy, x2: cx - R, y2: yd + 4, class: 'sch-dim' });
  sch.shape('line', { x1: cx + R, y1: cy, x2: cx + R, y2: yd + 4, class: 'sch-dim' });
  sch.dim([cx - R, yd], [cx + R, yd], `d = ${fLen(s.d)}`, { off: -12 });

  // right column with a leader to the ring
  const x0 = 250;
  const ang = (-38 * Math.PI) / 180;
  const pr: Pt = [cx + (R - Math.min(ring, R) / 2) * Math.cos(ang), cy + (R - Math.min(ring, R) / 2) * Math.sin(ang)];
  sch.shape('path', { d: `M ${pr[0]} ${pr[1]} L ${x0 - 14} 74 L ${x0 - 4} 74`, class: 'sch-dim', fill: 'none' });
  const fSolved = s.solveFor === 'fDelta' || s.solveFor === 'fRatio';
  sch.text(x0, 30, MATERIALS[s.material]?.label ?? 'Custom metal', 'sch-caption', 'start');
  sch.text(x0, 48, `f = ${fSolved && !r.ok ? '—' : si(s.f, 'Hz', 4)}`, `sch-label ${solvedTone(s, r, fSolved)}`.trim(), 'start');
  sch.text(x0, 78, `δ = ${!r.ok && s.solveFor === 'delta' ? '—' : fLen(delta)}`, `sch-label ${solvedTone(s, r, s.solveFor === 'delta')}`.trim(), 'start');
  sch.text(x0, 94, 'current within one δ', 'sch-hint', 'start');
  if (det?.x != null) sch.text(x0, 118, `a/δ = ${det.x < 1e5 ? +det.x.toPrecision(4) : Math.round(det.x)}`, 'sch-value', 'start');
  const ratio = det?.ratio;
  sch.text(x0, 136, `R_ac/R_dc = ${ratio == null ? '—' : +ratio.toPrecision(5)}`, `sch-label ${solvedTone(s, r, s.solveFor !== 'fRatio')}`.trim(), 'start');
  sch.text(x0, 152, s.mur > 1 ? `μᵣ = ${+s.mur.toPrecision(4)} (ferromagnetic)` : `${+(s.tc).toPrecision(4)} °C`.replace('-', '−'), 'sch-hint', 'start');
  sch.text(x0, 186, 'faded core: little current', 'sch-hint', 'start');
  sch.text(436, 256, hint, 'sch-hint', 'end');
  return sch.svg();
}

function traceSection(s: SkinState, r: CalcReport): SVGSVGElement {
  const det = (r.ok ? r.details : undefined) as { delta?: number; share?: number; used?: number } | undefined;
  const W = s.w > 0 ? s.w : 0.3e-3;
  const T = s.t > 0 ? s.t : 35e-6;
  const delta = det?.delta ?? (s.delta > 0 ? s.delta : T);
  const hints: string[] = [];
  let k = Math.min(40 / T, 300 / W);
  if (T * k < 5) k = 5 / T;
  const tPx = Math.min(T * k, 40);
  let wPx = W * k;
  const xL = 20;
  const xR = 420;
  let runsOff = false;
  if (wPx > 300) {
    runsOff = true;
    wPx = xR - xL;
    hints.push('to scale · runs past both edges');
  } else if (wPx < 3) {
    wPx = 3;
    hints.push('W widened to be visible');
  } else hints.push('W and T to scale');
  const cx = 220;
  const x1 = cx - wPx / 2;
  const pT = 7;
  const gap = 30;
  const top = 50;
  const yTr = s.ret === 'both' ? top + pT + gap : top + 14;
  const yTrB = yTr + tPx;
  const yEnd = yTrB + gap + (s.ret === 'none' ? 0 : pT) + 14;
  const height = yEnd + 112;
  const sch = new Schematic(440, height);

  // laminate, planes, trace
  const lamTop = s.ret === 'both' ? top : yTrB;
  pcbRect(sch, 'fr4', xL, lamTop, xR - xL, yEnd - lamTop, { layer: 'back' });
  if (s.ret !== 'none') pcbRect(sch, 'cu', xL, yTrB + gap, xR - xL, pT);
  if (s.ret === 'both') pcbRect(sch, 'cu', xL, top, xR - xL, pT);
  pcbRect(sch, 'cu', x1, yTr, wPx, tPx);
  // the part that carries little current, faded
  const dPx = Math.max(delta * k, 1.5);
  if (s.ret === 'one' && dPx < tPx) faded(sch, 'rect', { x: x1, y: yTr, width: wPx, height: tPx - dPx });
  else if (s.ret === 'both' && 2 * dPx < tPx) faded(sch, 'rect', { x: x1, y: yTr + dPx, width: wPx, height: tPx - 2 * dPx });
  else if (s.ret === 'none' && 2 * dPx < tPx && 2 * dPx < wPx) faded(sch, 'rect', { x: x1 + dPx, y: yTr + dPx, width: wPx - 2 * dPx, height: tPx - 2 * dPx });
  // depth x below the carrying face (the face toward the plane; the top face otherwise)
  const xPx = s.x * k;
  if (s.x > 0 && xPx < tPx) {
    const y = s.ret === 'one' ? yTrB - xPx : yTr + xPx;
    sch.shape('line', { x1: x1, y1: y, x2: x1 + wPx, y2: y, class: `sch-dim ${solvedTone(s, r, s.solveFor === 'x')}`.trim(), 'stroke-dasharray': '4 2' });
  }

  // dimensions
  const yW = yTr - (s.ret === 'both' ? 8 : 12); // between the upper plane and the trace for stripline
  const wTxt = `W = ${fLen(s.w)}`;
  if (runsOff) {
    sch.arrow([cx - 44, yW], [xL, yW]);
    sch.arrow([cx + 44, yW], [xR, yW]);
    sch.text(cx, yW + 4, wTxt, `sch-label${s.ret === 'both' ? ' sch-halo' : ''}`, 'middle');
  } else {
    sch.dim([x1, yW], [x1 + wPx, yW], '', {});
    sch.text(cx, yW - 6, wTxt, `sch-label${s.ret === 'both' ? ' sch-halo' : ''}`, 'middle');
  }
  const tLab = `T = ${fLen(T)}`;
  const labW = tLab.length * 6.6 + 8;
  const right = !runsOff && x1 + wPx + 12 + labW < xR + 16;
  const left = !runsOff && !right && x1 - 12 - labW > 4;
  const xT = runsOff ? cx + 70 : right ? x1 + wPx + 12 : left ? x1 - 12 : x1 + wPx - 4;
  sch.dim([xT, yTr], [xT, yTrB], '', {});
  // beside the trace the label is in air (one plane, no plane) or in laminate (stripline: halo); a trace that runs
  // past the edges or fills the width gets it underneath, in the laminate
  const inLam = s.ret === 'both' ? ' sch-halo' : '';
  if (right) sch.text(xT + 6, (yTr + yTrB) / 2 + 4, tLab, `sch-label${inLam}`, 'start');
  else if (left) sch.text(xT - 6, (yTr + yTrB) / 2 + 4, tLab, `sch-label${inLam}`, 'end');
  else sch.text(xT - 6, yTrB + 16, tLab, 'sch-label sch-halo', 'end');
  sch.text(xL + 4, yEnd + 14, s.ret === 'one' ? 'plane below: current on the bottom face' : s.ret === 'both' ? 'planes both sides: current on both faces' : 'no plane: current round the perimeter', 'sch-hint', 'start');

  // header and readouts
  sch.text(xL, 16, `PCB trace · δ = ${!r.ok && s.solveFor === 'delta' ? '—' : fLen(delta)} at ${si(s.f, 'Hz', 3)}`, `sch-caption ${s.solveFor === 'fDelta' || s.solveFor === 'fRatio' || s.solveFor === 'fShare' ? solvedTone(s, r, true) : ''}`.trim(), 'start');
  sch.text(xR, 16, hints.join(' · '), 'sch-hint', 'end');
  sch.text(xL, 32, `x = ${!r.ok && s.solveFor === 'x' ? '—' : fLen(s.x)} (dashed) · ${s.shareOf === 'current' ? 'current' : 'loss'} share`, `sch-value ${solvedTone(s, r, s.solveFor === 'x')}`.trim(), 'start');

  // bars: share within x, copper carrying current
  const bars: [string, number | undefined, string][] = [
    [`within x`, det?.share, solvedTone(s, r, s.solveFor !== 'x' && s.solveFor !== 'fShare')],
    ['copper used', det?.used, ''],
  ];
  const bx = 250;
  const bw = 150;
  bars.forEach(([name, v, tone], i) => {
    const y = yEnd + 30 + i * 24;
    sch.shape('rect', { x: bx, y, width: bw, height: 12, class: 'sch-dim', fill: 'none' });
    if (v != null) sch.shape('rect', { x: bx, y, width: (bw * Math.min(Math.max(v, 0), 100)) / 100, height: 12, class: 'xs-cu-soft' });
    sch.text(bx - 8, y + 10, `${name}: ${v == null ? '—' : pct(v)}`, `sch-value ${tone}`.trim(), 'end');
  });
  pcbLegend(sch, xL, height - 12, ['cu', 'fr4'], { cols: 2, colW: 90 });
  sch.text(xR, height - 12, 'faded copper: little current', 'sch-hint', 'end');
  return sch.svg();
}
