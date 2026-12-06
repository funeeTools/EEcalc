/**
 * Trace impedance — cross-section of the chosen line type (style guide §7a, §7b): laminate, copper trace(s),
 * planes, mask or cover, coplanar pours with stitching vias. W and T share one scale k; heights use the same
 * k where they fit and are clamped (and the hint says so) where they cannot.
 */

import type { CalcReport } from '@/core/calc/types';
import { type PcbMat, pcbLegend, pcbRect, pcbShape } from '@/core/schematic/pcb';
import { Schematic } from '@/core/schematic/schematic';
import { si } from '@/core/units';
import type { TzState } from './def';
import { TYPE_LABEL } from './def';
import { isStripline } from './model';

const fLen = (m: number) => si(m, 'm', 3);
const pos = (v: number, d: number) => (Number.isFinite(v) && v > 0 ? v : d);

const VW = 460;
const XL = 14; // board edges
const XR = 446;
const XDIM = XR - 12; // vertical dimension lines
const H_MIN = 24; // smallest drawn dielectric (room for a label)
const H_MAX = 110;

export function traceDiagram(s: TzState, r: CalcReport): SVGSVGElement {
  const type = s.lineType;
  const failed = !r.ok;
  const strip = isStripline(type);
  const dualT = type === 'dsl';
  const tone = (k: string) => (s.solveFor === k ? (failed ? 'hl' : 'solved') : '');
  const val = (k: keyof TzState, v: number) => (failed && (s.solveFor === k || (k === 'w2' && s.solveFor === 'w')) ? '—' : fLen(v));
  const hints: string[] = [];

  const W1 = pos(s.w, 0.3e-3);
  const W2 = pos(s.w2, 0.3e-3);
  const T = Number.isFinite(s.t) && s.t > 0 ? s.t : 0;
  const G = pos(s.g, 0.2e-3);
  const span = type === 'cpwg' ? W1 + 2 * G : dualT ? Math.max(W1, W2) : W1;
  const maxW = dualT ? 130 : type === 'cpwg' ? 300 : 300;

  // one scale for W and T: as large as fits, copper never thinner than 5 px
  let k = Math.min(maxW / span, T > 0 ? 40 / T : Infinity);
  if (T > 0 && T * k < 5) k = 5 / T;
  let runsPast = false;
  let wPx = (w: number) => w * k;
  if (span * k > maxW) {
    if (dualT || type === 'cpwg') {
      const c = maxW / (span * k);
      wPx = (w: number) => w * k * c;
      hints.push(type === 'cpwg' ? 'W and G shrunk to fit' : 'widths shrunk to fit');
    } else runsPast = true;
  }
  const tPx = T > 0 ? T * k : 2;
  const narrow = (px: number) => (px < 3 ? 3 : px);
  // all dielectric heights share one scale kh (= k when they fit), so their ratios stay readable;
  // only a layer that would be thinner than H_MIN is widened to it
  const heights = (type === 'sl' ? [s.h] : type === 'osl' ? [s.h1, s.h2] : type === 'dsl' ? [s.h1, s.d, s.h2] : type === 'emb' ? [s.h, T + pos(s.hc, 0)] : [s.h]).map((h) => pos(h, 0.2e-3));
  const kh = Math.min(k, H_MAX / Math.max(...heights));
  if (kh < k) hints.push('heights compressed to one scale');
  const ht = (h: number) => {
    const px = pos(h, 0.2e-3) * kh;
    if (px < H_MIN) {
      if (!hints.includes('thin layers widened')) hints.push('thin layers widened');
      return H_MIN;
    }
    return px;
  };

  const cx = strip ? 200 : type === 'cpwg' ? 190 : 214;
  const yTop = 52;
  const mats: PcbMat[] = [];
  const legendNames: Partial<Record<PcbMat, string>> = { fr4: strip ? 'Laminate (core, prepreg)' : 'Laminate' };
  let height = 0;

  // build into a tall canvas, the height is known only at the end: draw with a closure list
  const draws: ((sch: Schematic) => void)[] = [];

  /** a trace of width w centred at x, top at y; W dimension above (or below) it */
  const trace = (sch: Schematic, x: number, y: number, w: number, wKey: 'w' | 'w2', label: string, dimY: number, below = false) => {
    const px = narrow(wPx(w));
    if (wPx(w) < 3 && !hints.includes('W widened to be visible')) hints.push('W widened to be visible');
    if (runsPast) {
      pcbRect(sch, 'cu', XL, y, XR - XL, tPx);
      sch.arrow([cx - 44, dimY], [XL + 2, dimY], { tone: tone(wKey) });
      sch.arrow([cx + 44, dimY], [XR - 2, dimY], { tone: tone(wKey) });
      sch.text(cx, dimY + 4, `${label} = ${val(wKey, w)}`, `sch-label sch-halo ${tone(wKey)}`.trim(), 'middle');
      return;
    }
    pcbRect(sch, 'cu', x - px / 2, y, px, tPx);
    const lab = `${label} = ${val(wKey, w)}`;
    const fits = px >= lab.length * 6.4 + 10;
    sch.dim([x - px / 2, dimY], [x + px / 2, dimY], fits ? lab : '', { tone: tone(wKey), off: below ? -6 : 10 });
    if (!fits) sch.text(x + px / 2 + 8, dimY + 4, lab, `sch-label sch-halo ${tone(wKey)}`.trim(), 'start');
  };
  const vdim = (sch: Schematic, y1: number, y2: number, label: string, key: string) => {
    sch.dim([XDIM, y1], [XDIM, y2], '', { tone: tone(key) });
    sch.text(XDIM - 7, (y1 + y2) / 2 + 4, label, `sch-label sch-halo ${tone(key)}`.trim(), 'end');
  };

  if (strip) {
    // from the top: plane, dielectric, copper …, dielectric, plane
    const layers: { kind: 'diel' | 'cu1' | 'cu2'; px: number; label?: string; key?: string }[] = [];
    if (type === 'sl') layers.push({ kind: 'diel', px: ht(s.h), label: `H = ${val('h', s.h)}`, key: 'h' }, { kind: 'cu1', px: tPx }, { kind: 'diel', px: ht(s.h), label: `H = ${val('h', s.h)}`, key: 'h' });
    else if (type === 'osl') layers.push({ kind: 'diel', px: ht(s.h2), label: `H₂ = ${val('h2', s.h2)}`, key: 'h2' }, { kind: 'cu1', px: tPx }, { kind: 'diel', px: ht(s.h1), label: `H₁ = ${val('h1', s.h1)}`, key: 'h1' });
    else layers.push({ kind: 'diel', px: ht(s.h2), label: `H₂ = ${val('h2', s.h2)}`, key: 'h2' }, { kind: 'cu2', px: tPx }, { kind: 'diel', px: ht(s.d), label: `D = ${val('d', s.d)}`, key: 'd' }, { kind: 'cu1', px: tPx }, { kind: 'diel', px: ht(s.h1), label: `H₁ = ${val('h1', s.h1)}`, key: 'h1' });
    let y = yTop + 6; // below the top plane
    const total = layers.reduce((a, l) => a + l.px, 0);
    const yBot = y + total;
    draws.push((sch) => {
      pcbRect(sch, 'fr4', XL, y, XR - XL, total, { layer: 'back' });
      pcbRect(sch, 'cu', XL, yTop, XR - XL, 6, { layer: 'back' });
      pcbRect(sch, 'cu', XL, yBot, XR - XL, 6, { layer: 'back' });
      let yy = y;
      const x1 = dualT ? cx - 78 : cx;
      const x2 = cx + 78;
      layers.forEach((l, i) => {
        if (l.kind === 'diel') {
          vdim(sch, yy, yy + l.px, l.label!, l.key!);
        } else {
          const isTwo = l.kind === 'cu2';
          // W label in the larger neighbouring dielectric
          const above = layers[i - 1]?.px ?? 0;
          const below = layers[i + 1]?.px ?? 0;
          const dimY = above >= below ? yy - 9 : yy + tPx + 11;
          trace(sch, isTwo ? x2 : x1, yy, isTwo ? W2 : W1, isTwo ? 'w2' : 'w', dualT ? (isTwo ? 'W₂' : 'W₁') : 'W', dimY, above < below);
        }
        yy += l.px;
      });
      sch.text(XL + 6, y + Math.min(layers[0].px / 2 + 4, layers[0].px - 4), `ε_r = ${+s.er.toPrecision(4)}`, 'sch-label sch-halo', 'start');
      sch.text(XL + 2, yTop - 5, 'plane', 'sch-hint', 'start');
      
    });
    height = yBot + 6;
    mats.push('cu', 'fr4');
    if (dualT) hints.push('layer 2 drawn beside layer 1');
  } else {
    // microstrip family and CPWG: air on top, trace on the substrate, plane below
    const hPx = ht(s.h);
    const coverPx = type === 'emb' ? Math.max(tPx + 14, ht(T + pos(s.hc, 0))) : type === 'mask' ? Math.max(3, Math.min(14, pos(s.c, 0) * k)) : 0;
    if (type === 'mask' && s.c > 0 && (s.c * k < 3 || s.c * k > 14)) hints.push(s.c * k < 3 ? 'mask enlarged' : 'mask thinned');
    const yS = type === 'emb' ? yTop + 10 + coverPx : yTop + 52; // substrate top
    const yB = yS + hPx;
    draws.push((sch) => {
      pcbRect(sch, 'fr4', XL, yS, XR - XL, hPx, { layer: 'back' });
      pcbRect(sch, 'cu', XL, yB, XR - XL, 6, { layer: 'back' });
      const yT = yS - tPx; // trace top
      if (type === 'emb') {
        pcbRect(sch, 'fr4', XL, yS - coverPx, XR - XL, coverPx, { layer: 'back' });
        sch.shape('line', { x1: XL, y1: yS, x2: XR, y2: yS, class: 'sch-dim', 'stroke-dasharray': '4 3' }, 'back');
        sch.text(XL + 6, yS - coverPx + 16, `cover ε_c = ${+s.ec.toPrecision(3)}`, 'sch-label sch-halo', 'start');
        sch.dim([XDIM, yS - coverPx], [XDIM, yT], '', {});
        sch.text(XDIM - 7, Math.max(yS - coverPx + 16, (yS - coverPx + yT) / 2 + 4), `H_c = ${fLen(s.hc)}`, 'sch-label sch-halo', 'end');
      }
      // trace (and pours)
      const dimY = type === 'emb' ? yT - Math.min(10, (coverPx - tPx) / 2) : yT - 12 - (type === 'mask' ? coverPx : 0);
      if (type === 'cpwg') {
        const wp = narrow(wPx(W1));
        let gp = wPx(G);
        if (gp < 5) {
          gp = 5;
          hints.push('gaps widened to be visible');
        }
        const x1 = cx - wp / 2;
        const x2 = cx + wp / 2;
        pcbRect(sch, 'cu', x1, yT, wp, tPx);
        pcbRect(sch, 'cu', XL, yT, Math.max(0, x1 - gp - XL), tPx);
        pcbRect(sch, 'cu', x2 + gp, yT, Math.max(0, XR - x2 - gp), tPx);
        // stitching vias along the gap edges of the pours
        for (const vx of [x1 - gp - 12, x2 + gp + 4]) if (vx > XL + 2 && vx < XDIM - 86) pcbRect(sch, 'cu', vx, yS, 8, hPx, { layer: 'back' });
        const lab = `W = ${val('w', W1)}`;
        const fits = wp >= lab.length * 6.4 + 10;
        sch.dim([x1, dimY], [x2, dimY], fits ? lab : '', { tone: tone('w') });
        if (!fits) sch.text(cx, dimY - 30, lab, `sch-label ${tone('w')}`.trim(), 'middle');
        sch.dim([x2, dimY - 18], [x2 + gp, dimY - 18], '', { tone: tone('g') });
        sch.shape('line', { x1: x2, y1: dimY - 22, x2: x2, y2: yT, class: 'sch-dim' });
        sch.shape('line', { x1: x2 + gp, y1: dimY - 22, x2: x2 + gp, y2: yT, class: 'sch-dim' });
        sch.text(x2 + gp + 6, dimY - 14, `G = ${val('g', G)}`, `sch-label ${tone('g')}`.trim(), 'start');
        // field across the gaps (E from the trace to the pours)
        if (gp >= 14 && tPx >= 4) {
          const ym = yT + tPx / 2;
          sch.arrow([x2 + 2, ym], [x2 + gp - 2, ym], { head: 5 });
          sch.arrow([x1 - 2, ym], [x1 - gp + 2, ym], { head: 5 });
        }
        hints.push('pours stitched to the plane');
      } else {
        trace(sch, cx, yT, W1, 'w', 'W', dimY);
      }
      if (type === 'mask') {
        const wp = runsPast ? XR - XL : narrow(wPx(W1));
        const x1 = runsPast ? XL : cx - wp / 2;
        const x2 = runsPast ? XR : cx + wp / 2;
        const c = coverPx;
        const d = runsPast
          ? `M ${XL} ${yT - c} L ${XR} ${yT - c} L ${XR} ${yT} L ${XL} ${yT} Z`
          : `M ${XL} ${yS - c} L ${x1 - c} ${yS - c} L ${x1 - c} ${yT - c} L ${x2 + c} ${yT - c} L ${x2 + c} ${yS - c} L ${XR} ${yS - c} L ${XR} ${yS} L ${x2} ${yS} L ${x2} ${yT} L ${x1} ${yT} L ${x1} ${yS} L ${XL} ${yS} Z`;
        pcbShape(sch, 'mask', 'path', { d });
        sch.text(XR - 4, yTop + 2, `mask C = ${fLen(s.c)}, ε_m = ${+s.em.toPrecision(3)}`, 'sch-value', 'end');
      }
      vdim(sch, yS, yB, `H = ${val('h', s.h)}`, 'h');
      sch.text(cx, yS + hPx / 2 + 4, `ε_r = ${+s.er.toPrecision(4)}`, 'sch-label sch-halo', 'middle');
      if (type !== 'emb') sch.text(XL + 2, yTop + 2, 'air', 'sch-hint', 'start');
    });
    height = yB + 6;
    mats.push(...(type === 'mask' ? (['mask', 'cu', 'fr4'] as PcbMat[]) : (['cu', 'fr4'] as PcbMat[])));
    if (type === 'emb') legendNames.fr4 = 'Laminate (substrate, cover)';
  }

  const legY = height + 44;
  const sch = new Schematic(VW, legY + 8);
  for (const d of draws) d(sch);
  if (runsPast) hints.unshift('W and T to scale · runs past both edges');
  else if (!hints.some((h) => h.includes('shrunk'))) hints.unshift(T > 0 ? 'W and T to scale' : 'T = 0 drawn thin');

  const z = r.results.find((x) => x.key === 'z0');
  const z2 = r.results.find((x) => x.key === 'z02');
  const zTxt = failed && (s.solveFor === 'z0' || s.solveFor === 'er') ? '—' : (z?.display ?? `${si(s.z0, 'Ω', 4)}`);
  sch.text(XL, 16, `${TYPE_LABEL[type]} · ${dualT ? 'Z₀₁' : 'Z₀'} = ${zTxt}${dualT ? ` · Z₀₂ = ${failed ? '—' : (z2?.display ?? si(s.z02, 'Ω', 4))}` : ''}`, `sch-caption ${s.solveFor === 'z0' ? tone('z0') : ''}`.trim(), 'start');
  const eps = r.results.find((x) => x.key === 'epsEff');
  sch.text(XL, 31, `${eps ? `ε_eff = ${eps.display} · ` : ''}T = ${T > 0 ? fLen(T) : '0'}${s.solveFor === 'er' ? ` · ε_r = ${failed ? '—' : +s.er.toPrecision(4)}` : ''}`, `sch-value ${s.solveFor === 'er' ? tone('er') : ''}`.trim(), 'start');
  // one hint line, or two when it would not fit the width
  const hintTxt = hints.join(' · ');
  if (hintTxt.length <= 72) sch.text(XR, height + 19, hintTxt, 'sch-hint', 'end');
  else {
    const cut = Math.ceil(hints.length / 2);
    sch.text(XR, height + 15, hints.slice(0, cut).join(' · '), 'sch-hint', 'end');
    sch.text(XR, height + 28, hints.slice(cut).join(' · '), 'sch-hint', 'end');
  }
  pcbLegend(sch, XL, legY, mats, { names: legendNames, colW: 150 });
  return sch.svg();
}
