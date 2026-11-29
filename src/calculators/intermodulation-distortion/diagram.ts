/**
 * Output spectrum sketch. Top: the two tones and the IM3 pair, evenly spaced as they really are (to scale),
 * stick heights in dB against a shared scale with the noise floor. Bottom: the far products (IM2, third-order
 * sums, harmonics) in frequency order, not to scale.
 */

import type { CalcReport } from '@/core/calc/types';
import { Schematic } from '@/core/schematic/schematic';
import { si } from '@/core/units';
import type { ImdState } from './def';
import type { Product } from './model';

export function spectrum(s: ImdState, r: CalcReport): SVGSVGElement | null {
  const d = r.ok ? (r.details as { products: Product[]; pin: number; gain: number; nIn: number; iip3: number; d3: number }) : null;
  const W = 440;
  const H = 246;
  const sch = new Schematic(W, H);
  // numbers in the drawing use a real minus sign
  const txt = (x: number, y: number, t: string, cls?: string, anchor?: 'start' | 'middle' | 'end') => sch.text(x, y, t.replace(/-(?=\d)/g, '−'), cls, anchor);
  const tone = (k: string) => (k === s.solveFor ? (r.ok ? 'solved' : 'hl') : '');
  const ipTxt = `${s.ipRef === 'out' ? 'OIP3' : 'IIP3'} ${s.solveFor === 'ip3' && !d ? '—' : `${s.ip3.toFixed(1)} dBm`}`;
  txt(W - 16, 16, ipTxt, `sch-label ${tone('ip3')}`.trim(), 'end');
  if (!d) {
    txt(W / 2, 110, 'no valid two-tone state', 'sch-value hl');
    return sch.svg();
  }
  const g = d.gain;
  const lt = d.pin + g;
  const nOut = d.nIn + g;
  const near = d.products.filter((p) => p.kind === 'tone' || p.kind === 'im3');
  const far = d.products.filter((p) => p.kind !== 'tone' && p.kind !== 'im3');
  const lowest = Math.min(nOut, ...near.map((p) => lt + p.dbc));
  const span = Math.min(Math.max(lt - lowest + 10, 20), 200);
  const yTop = 44;
  const yBase = 150;
  const yOf = (lvl: number) => yBase - Math.max(0, Math.min(1, 1 - (lt - lvl) / span)) * (yBase - yTop);
  const inBand = (f: number) => s.useBand && f >= s.bandLo && f <= s.bandHi;

  // top panel: four slots in frequency order. Without folding (2f₁ > f₂) the products are evenly spaced by
  // the tone spacing, so the slots are to scale; a folded product breaks that and the caption says so.
  const fs = near.map((p) => p.f);
  const step = (fs[3] - fs[0]) / 3;
  const even = step > 0 && fs.every((f, i) => Math.abs(f - (fs[0] + i * step)) <= 1e-9 * fs[3]);
  const slot = (i: number) => 60 + i * 80;
  const xOf = (f: number) => {
    if (f <= fs[0]) return slot(0) - (fs[0] > f ? 40 : 0);
    if (f >= fs[3]) return slot(3) + (f > fs[3] ? 40 : 0);
    let i = 0;
    while (i < 2 && fs[i + 1] < f) i++;
    return slot(i) + ((f - fs[i]) / (fs[i + 1] - fs[i] || 1)) * 80;
  };
  if (s.useBand) {
    const x0 = Math.max(22, Math.min(330, xOf(s.bandLo)));
    const x1 = Math.max(22, Math.min(330, xOf(s.bandHi)));
    if (x1 - x0 > 1) sch.shape('rect', { x: x0, y: yTop - 8, width: x1 - x0, height: yBase - yTop + 8, class: 'xs-cool' }, 'back');
  }
  sch.wire([[22, yBase], [330, yBase]]);
  // noise floor
  const yN = yOf(nOut);
  sch.shape('line', { x1: 22, y1: yN, x2: W - 16, y2: yN, class: 'sch-dim', 'stroke-dasharray': '5 4' }, 'back');
  txt(W - 16, yN > 62 ? yN - 5 : yN + 14, `noise ${nOut.toFixed(1)} dBm`, 'sch-hint', 'end');

  txt(16, 16, `Output near the tones, dBm (${even ? 'to scale' : 'in frequency order'})`, 'sch-caption', 'start');
  for (const [i, p] of near.entries()) {
    const x = slot(i);
    const lvl = lt + p.dbc;
    const y = yOf(lvl);
    const isTone = p.kind === 'tone';
    const hidden = lvl < nOut;
    const t = isTone ? tone('pin') : inBand(p.f) && !hidden ? 'hl' : tone('im3') || (hidden ? 'muted' : '');
    sch.wire([[x, yBase], [x, y]], t);
    sch.dot(x, y, t);
    txt(x, y - 7, `${lvl.toFixed(1)}`, `sch-value sch-halo ${t}`.trim());
    txt(x, yBase + 15, p.name, `sch-label ${t}`.trim());
    txt(x, yBase + 29, si(p.f, 'Hz', 5), 'sch-hint');
  }
  txt(W - 16, 36, `IM3 ${d.d3.toFixed(1)} dBc`, `sch-label ${tone('im3')}`.trim(), 'end');

  // far products, frequency order, not to scale
  const yb = 226;
  txt(16, 196, 'Far products (order only, not to scale)', 'sch-caption', 'start');
  sch.wire([[22, yb], [W - 16, yb]]);
  const n = far.length;
  const pitch = n > 0 ? (W - 60) / n : 0;
  far.forEach((p, i) => {
    const x = 44 + pitch * (i + 0.5);
    const lvl = lt + p.dbc;
    const h = 4 + Math.max(0, Math.min(1, 1 - (lt - lvl) / span)) * 18;
    const t = inBand(p.f) && lvl >= nOut ? 'hl' : lvl < nOut ? 'muted' : '';
    sch.wire([[x, yb], [x, yb - h]], t);
    txt(x, yb + 14, p.name, `sch-value ${t}`.trim());
  });
  return sch.svg();
}
