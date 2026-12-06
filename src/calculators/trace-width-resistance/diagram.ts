/**
 * Trace width, current & resistance — drawing: a top view (current, length, drop) above a cross-section
 * (layer, planes, W × T on one scale, skin layer at AC, heated zone). PCB material kit (style guide §7b).
 */

import type { CalcReport } from '@/core/calc/types';
import { type PcbMat, pcbLegend, pcbRect } from '@/core/schematic/pcb';
import { Schematic } from '@/core/schematic/schematic';
import { si } from '@/core/units';
import { STACKS, type TwrState } from './def';
import { OZ } from './model';

const fLen = (m: number) => si(m, 'm', 3);
const degC = (x: number) => `${Math.abs(x) >= 1e4 ? x.toFixed(0) : +x.toPrecision(3)} °C`.replace('-', '−');

export function traceDiagram(s: TwrState, r: CalcReport): SVGSVGElement {
  const st = STACKS[s.stack] ?? STACKS['outer-plane'];
  const outer = st.layer === 'external';
  const solve = s.solveFor;
  const wSolved = solve === 'w' || solve === 'wR' || solve === 'wV';
  const lSolved = solve === 'lenR' || solve === 'lenV';
  const failed = !r.ok;
  const tone = (on: boolean) => (on ? (failed ? 'hl' : 'solved') : '');
  const val = (k: string) => r.results.find((x) => x.key === k);
  const det = (r.ok ? r.details : undefined) as { rise?: number; tc?: number; delta?: number; r?: number; drop?: number; skin?: number } | undefined;
  const ok = (v: number) => Number.isFinite(v) && v > 0;
  const W = ok(s.w) ? s.w : 1e-3;
  const T = ok(s.t) ? s.t : OZ;
  const hints: string[] = [];

  const xL = 20;
  const xR = 420;
  const cx = 220;
  // ── cross-section: one scale for W and T (style guide §7b)
  let k = Math.min(40 / T, 300 / W);
  if (T * k < 5) k = 5 / T;
  let tPx = T * k;
  let wPx = W * k;
  let runsOff = false;
  if (wPx > 300) {
    runsOff = true;
    wPx = xR - xL;
    hints.push('to scale · runs past both edges');
  } else if (wPx < 3) {
    wPx = 3;
    hints.push('W widened to be visible');
  } else hints.push('W and T to scale');
  tPx = Math.min(tPx, 40);
  const pT = Math.min(Math.max(tPx, 4), 8); // plane thickness (not to scale)
  const gap = outer ? 34 : 26; // laminate between trace and plane (not to scale)
  const yAir = 126; // top of the cross-section frame
  // outer: the trace sits ON the laminate (its bottom is the board surface); inner: it is buried in laminate
  const yTr = outer ? yAir + 46 : yAir + 18 + gap + (st.ret === 'both' ? pT : 0) + 10;
  const yTrBot = yTr + tPx;
  const ySurf = outer ? yTrBot : yAir + 18; // board surface (outer) or top of the stack (inner)
  const yEnd = Math.max(yTrBot + gap + pT + 18, yAir + 128);
  const height = yEnd + (outer ? 0 : 18) + 44;
  const x1 = cx - wPx / 2;

  const sch = new Schematic(440, height);

  // ── header
  const oz = T / OZ;
  const ozTxt = Math.abs(oz - Math.round(oz * 2) / 2) < 1e-6 ? `${Math.round(oz * 2) / 2 === 0.5 ? '½' : Math.round(oz * 2) / 2} oz` : fLen(T);
  sch.text(xL, 16, `${outer ? 'Outer' : 'Inner'} layer · ${ozTxt} copper`, 'sch-caption', 'start');

  // ── top view: trace between two pads, current arrow, drop
  const yTop = 44;
  const hTop = 40;
  const yc = yTop + hTop / 2;
  const th = 12;
  const xa = 64;
  const xb = 376;
  pcbRect(sch, 'mask', xL, yTop, xR - xL, hTop, { layer: 'back' });
  pcbRect(sch, outer ? 'maskCu' : 'cuHidden', xa, yc - th / 2, xb - xa, th);
  for (const x of [xa, xb]) pcbRect(sch, 'gold', x - 11, yc - 11, 22, 22, { rx: 2 });
  sch.text(xa, yc + 4, '+', 'sch-sign sch-halo', 'middle');
  sch.text(xb, yc + 4, '−', 'sch-sign sch-halo', 'middle');
  const iTxt = solve === 'i' && failed ? 'I = —' : `I = ${si(s.i, 'A', 3)}`;
  sch.text(xL, yTop - 4, iTxt, `sch-label ${tone(solve === 'i')}`.trim(), 'start');
  const xArr = xL + iTxt.length * 7 + 8;
  sch.arrow([xArr, yTop - 8], [xArr + 44, yTop - 8], { tone: tone(solve === 'i') });
  const vRes = val('v');
  const rRes = val('r');
  const vTxt = r.ok && vRes ? vRes.display : solve === 'wV' || solve === 'lenV' ? `${si(s.v, 'V', 3)} max` : '—';
  const rTxt = r.ok && rRes ? rRes.display : solve === 'wR' || solve === 'lenR' ? `${si(s.r, 'Ω', 3)} max` : '—';
  const vTarget = solve === 'wV' || solve === 'lenV';
  const rTarget = solve === 'wR' || solve === 'lenR';
  sch.text(xR, yTop - 4, `ΔV = ${vTxt} · R = ${rTxt}`, `sch-label ${!r.ok ? 'muted' : vTarget || rTarget ? '' : 'solved'}`.trim(), 'end');
  // ℓ between the pad centres
  const lTxt = lSolved && failed ? 'ℓ = —' : `ℓ = ${fLen(s.len)}`;
  sch.dim([xa, yTop + hTop + 10], [xb, yTop + hTop + 10], lTxt, { off: -12, tone: tone(lSolved) });
  sch.text(xL, yTop + hTop + 26, 'top view (not to scale)', 'sch-hint', 'start');

  // heated zone: a tint behind the materials
  const rise = det?.rise ?? (Number.isFinite(s.dT) ? s.dT : 0);
  if (rise > 0) sch.shape('ellipse', { cx, cy: (yTr + yTrBot) / 2, rx: Math.min(wPx / 2 + 34, 210), ry: 30, class: 'xs-hot', 'fill-opacity': Math.min(0.08 + rise / 300, 0.35) }, 'back');

  // laminate: below an outer trace; around an inner trace
  const lamTop = ySurf;
  pcbRect(sch, 'fr4', xL, lamTop, xR - xL, yEnd - lamTop, { layer: 'back' });
  // planes
  const planeBelow = st.ret === 'one' || st.ret === 'both';
  const planeAbove = st.ret === 'both';
  const yPlaneB = yTrBot + gap;
  if (planeBelow) pcbRect(sch, 'cu', xL, yPlaneB, xR - xL, pT);
  const yPlaneA = yTr - gap - pT;
  if (planeAbove) pcbRect(sch, 'cu', xL, yPlaneA, xR - xL, pT);
  // the trace
  const trTone = wSolved && failed ? 'hl' : '';
  pcbRect(sch, 'cu', runsOff ? xL : x1, yTr, wPx, tPx, { tone: trTone as '' | 'hl' });
  // solder mask over an outer trace (about 25 µm, drawn 4 px)
  if (outer) {
    const m = 4;
    const xl = runsOff ? xL : x1;
    const xr = runsOff ? xR : x1 + wPx;
    if (!runsOff) {
      pcbRect(sch, 'mask', xL, ySurf - m, xl - xL, m);
      pcbRect(sch, 'mask', xr, ySurf - m, xR - xr, m);
      pcbRect(sch, 'mask', xl - m, yTr - m, m, tPx + m);
      pcbRect(sch, 'mask', xr, yTr - m, m, tPx + m);
    }
    pcbRect(sch, 'mask', xl - (runsOff ? 0 : m), yTr - m, xr - xl + (runsOff ? 0 : 2 * m), m);
  }
  // skin layer at AC: dashed line at δ from each face that carries current
  const delta = det?.delta;
  if (s.f > 0 && delta && Number.isFinite(delta) && (det?.skin ?? 1) > 1.0005) {
    const dPx = delta * k;
    const xl = runsOff ? xL : x1;
    const xr = runsOff ? xR : x1 + wPx;
    const line = (y: number) => sch.shape('line', { x1: xl + 1, y1: y, x2: xr - 1, y2: y, class: 'sch-dim', 'stroke-dasharray': '3 2' });
    if (st.ret === 'one') line(yTrBot - Math.max(dPx, 1.5));
    else if (st.ret === 'both') {
      line(yTr + Math.max(dPx, 1.5));
      line(yTrBot - Math.max(dPx, 1.5));
    } else if (dPx < tPx / 2) sch.shape('rect', { x: xl + Math.max(dPx, 1.5), y: yTr + Math.max(dPx, 1.5), width: Math.max(xr - xl - 2 * Math.max(dPx, 1.5), 1), height: Math.max(tPx - 2 * Math.max(dPx, 1.5), 1), class: 'sch-dim', fill: 'none', 'stroke-dasharray': '3 2' });
    sch.text(xR - 4, yEnd - 8, `skin layer δ = ${fLen(delta)} (dashed)`, 'sch-hint sch-halo', 'end');
  }

  // dimensions: W above (outer: over the mask), T at the right edge of the trace
  const wTxt = wSolved && failed ? 'W = —' : `W = ${fLen(s.w)}`;
  const yW = (outer ? yTr - 4 : yTr) - 14;
  if (runsOff) {
    sch.arrow([cx - 44, yW], [xL, yW], { tone: tone(wSolved) });
    sch.arrow([cx + 44, yW], [xR, yW], { tone: tone(wSolved) });
    sch.text(cx, yW + 4, wTxt, `sch-label sch-halo ${tone(wSolved)}`.trim(), 'middle');
  } else {
    sch.dim([x1, yW], [x1 + wPx, yW], '', { tone: tone(wSolved) });
    sch.text(cx, yW - 6, wTxt, `sch-label sch-halo ${tone(wSolved)}`.trim(), 'middle');
  }
  // T: a vertical dimension beside the trace, label on whichever side has room (inside the laminate otherwise)
  const tLab = `T = ${fLen(T)}`;
  const labW = tLab.length * 6.6 + 8;
  const gapX = outer ? 14 : 10;
  const right = !runsOff && x1 + wPx + gapX + labW < xR + 16;
  const left = !runsOff && !right && x1 - gapX - labW > 0;
  const xT = runsOff ? cx + 70 : right ? x1 + wPx + gapX : left ? x1 - gapX : x1 + wPx - 4;
  sch.dim([xT, yTr], [xT, yTrBot], '', {});
  if (right) sch.text(xT + 6, (yTr + yTrBot) / 2 + 4, tLab, 'sch-label sch-halo', 'start');
  else if (left) sch.text(xT - 6, (yTr + yTrBot) / 2 + 4, tLab, 'sch-label sch-halo', 'end');
  else sch.text(xT - 6, yTrBot + 16, tLab, 'sch-label sch-halo', 'end');

  // temperatures: ambient in the air (outer) or at the left; rise and copper temperature beside the trace
  const dtTone = solve === 'w' || solve === 'i' ? '' : failed ? 'hl' : 'solved';
  const dtTxt = !r.ok && dtTone ? '—' : degC(rise);
  sch.text(xL + 4, outer ? yAir + 12 : yEnd + 14, `T_A = ${degC(s.ta)}`, 'sch-value', 'start');
  const yInfo = outer ? yAir + 12 : yEnd + 14;
  const tc = det?.tc ?? (s.tcMode === 'fixed' ? s.tc : s.ta + rise);
  sch.text(xR, yInfo, `ΔT = ${dtTxt} · T_c = ${!r.ok && s.tcMode !== 'fixed' ? '—' : degC(tc)}`, `sch-label ${dtTone}`.trim(), 'end');
  if (st.ret === 'none') sch.text(xL + 4, yEnd - 8, 'no plane nearby', 'sch-hint sch-halo', 'start');
  else sch.text(xL + 4, (planeBelow ? yPlaneB : yPlaneA) + pT + 12, st.ret === 'both' ? 'planes above and below' : 'plane', 'sch-hint sch-halo', 'start');
  hints.push('laminate not to scale');
  sch.text(xR, 16, hints.join(' · '), 'sch-hint', 'end');

  // legend: only the materials shown, in the kit's order
  const mats: PcbMat[] = ['mask', ...(outer ? (['maskCu'] as PcbMat[]) : []), 'cu', 'gold', 'fr4', ...(outer ? [] : (['cuHidden'] as PcbMat[]))];
  pcbLegend(sch, xL, height - 22, mats, { cols: 3, colW: 140, names: outer ? {} : { cuHidden: 'Inner trace (top view)' } });
  return sch.svg();
}
