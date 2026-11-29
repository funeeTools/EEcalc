/**
 * Sampling / Nyquist — spectrum sketch: frequency axis cut into Nyquist zones, the signal band and its images,
 * the anti-alias filter (baseband) and a tone folding onto its alias. Far-away content is drawn past an axis break.
 */

import type { CalcReport } from '@/core/calc/types';
import { Schematic } from '@/core/schematic/schematic';
import { si } from '@/core/units';
import type { SnState } from './def';
import { alias, butterAtten } from './model';

const W = 460;
const H = 250;
const X0 = 26;
const X1 = 446;
const AY = 186; // axis
const TOP = 80; // 0 dB / full height

interface Seg {
  f0: number;
  f1: number;
  x0: number;
  x1: number;
}

/** Map frequency to x over one or two axis segments (two when something sits far above the first zones) */
function mapper(half: number, near: number, far: [number, number] | null): { segs: Seg[]; x: (f: number) => number | null } {
  const segs: Seg[] = far ? [{ f0: 0, f1: near, x0: X0, x1: X0 + 150 }, { f0: far[0], f1: far[1], x0: X0 + 176, x1: X1 }] : [{ f0: 0, f1: near, x0: X0, x1: X1 }];
  void half;
  const x = (f: number) => {
    for (const s of segs) if (f >= s.f0 - 1e-9 * s.f1 && f <= s.f1 * (1 + 1e-9)) return s.x0 + ((f - s.f0) / (s.f1 - s.f0)) * (s.x1 - s.x0);
    return null;
  };
  return { segs, x };
}

const ZLBL = (k: number) => (k === 0 ? '0' : k === 1 ? 'f_s/2' : k === 2 ? 'f_s' : k % 2 === 0 ? `${k / 2}f_s` : `${k}f_s/2`);

function axis(s: Schematic, segs: Seg[], half: number): void {
  for (const g of segs) {
    s.shape('line', { x1: g.x0, y1: AY, x2: g.x1, y2: AY, class: 'sch-line' });
    const k0 = Math.ceil(g.f0 / half - 1e-9);
    const k1 = Math.floor(g.f1 / half + 1e-9);
    const step = Math.max(1, Math.ceil((k1 - k0 + 1) / 7));
    for (let k = k0; k <= k1; k++) {
      const x = g.x0 + ((k * half - g.f0) / (g.f1 - g.f0)) * (g.x1 - g.x0);
      s.shape('line', { x1: x, y1: AY - 4, x2: x, y2: AY + 4, class: 'sch-line' });
      s.shape('line', { x1: x, y1: TOP - 14, x2: x, y2: AY, class: 'xs-air' });
      // far segment (after the axis break): one label only, at its middle tick, so long multiples never collide
      const farMid = g.f0 > 0 ? Math.round((k0 + k1) / 2) : null;
      if (farMid != null ? k === farMid : (k - k0) % step === 0) s.text(x, AY + 17, ZLBL(k), 'sch-value', x > X1 - 20 ? 'end' : x < X0 + 10 ? 'start' : 'middle');
      // zone number between ticks
      if (k < k1 && (k - k0) % step === 0) {
        const xm = x + ((half / (g.f1 - g.f0)) * (g.x1 - g.x0)) / 2;
        if ((half / (g.f1 - g.f0)) * (g.x1 - g.x0) > 22) s.text(xm, TOP - 18, k === 0 ? 'zone 1' : `${k + 1}`, 'sch-hint');
      }
    }
  }
  if (segs.length > 1) {
    const xb = (segs[0].x1 + segs[1].x0) / 2;
    s.shape('path', { d: `M ${xb - 9} ${AY + 6} L ${xb - 3} ${AY - 6} M ${xb + 3} ${AY + 6} L ${xb + 9} ${AY - 6}`, class: 'sch-line', fill: 'none' });
  }
}

/** A band drawn as a sloped wedge: tall at fa, short at fb (so a reversed copy is visible), clipped to the axis segments */
function band(s: Schematic, x: (f: number) => number | null, fa: number, fb: number, cls: string, hA = 0.95, hB = 0.45): void {
  const xa = x(fa);
  const xb = x(fb);
  if (xa == null || xb == null) return;
  const h = AY - TOP;
  s.shape('path', { d: `M ${xa} ${AY} L ${xa} ${AY - h * hA} L ${xb} ${AY - h * hB} L ${xb} ${AY} Z`, class: cls }, 'back');
}

export function samplingDiagram(st: SnState, r: CalcReport): SVGSVGElement {
  const s = new Schematic(W, H);
  const num = (k: string, d: number): number => {
    const it = r.results.find((q) => q.key === k);
    return typeof it?.value === 'number' && Number.isFinite(it.value) ? it.value : d;
  };
  const solvedTone = r.ok ? 'solved' : 'hl';
  if (st.mode === 'bandpass') return bandpass(s, st, r, num);

  const fs = st.solveFor === 'fs' ? num('fs', st.fs) : st.fs;
  const fmax = st.solveFor === 'fmax' ? num('fmax', st.fmax) : st.fmax;
  const n = st.solveFor === 'n' ? num('n', st.n) : st.n;
  if (!(fs > 0 && fmax > 0)) return s.svg();
  const half = fs / 2;
  const zIn = alias(st.fin, fs).zone;
  const far: [number, number] | null = zIn > 5 ? [(zIn - 2) * half, (zIn + 1) * half] : null;
  const near = far ? 2 * fs : Math.max(2 * fs, Math.ceil((st.fin * 1.05) / half) * half);
  const { segs, x } = mapper(half, near, far);
  axis(s, segs, half);
  // images of the band around k·f_s (muted, reversed below k·f_s), then the band itself
  const overlap = fs - fmax < fmax;
  for (const g of segs)
    for (let k = Math.max(1, Math.floor(g.f0 / fs), Math.floor((g.f0 - fmax) / fs)), k0 = k; k * fs - fmax <= g.f1 && k < k0 + 12; k++) {
      band(s, (f) => x(Math.min(Math.max(f, g.f0), g.f1)), Math.max(k * fs - fmax, g.f0), Math.min(k * fs, g.f1), overlap ? 'xs-hot' : 'xs-air', 0.45, 0.95);
      band(s, (f) => x(Math.min(Math.max(f, g.f0), g.f1)), Math.max(k * fs, g.f0), Math.min(k * fs + fmax, g.f1), overlap ? 'xs-hot' : 'xs-air', 0.95, 0.45);
    }
  band(s, x, 0, Math.min(fmax, segs[0].f1), 'xs-cool');
  // anti-alias filter (linear magnitude) over the first segment
  const g0 = segs[0];
  const pts: string[] = [];
  for (let i = 0; i <= 120; i++) {
    const f = g0.f0 + ((g0.f1 - g0.f0) * i) / 120;
    const m = 10 ** (-butterAtten(f, fmax, st.ap, n) / 20);
    pts.push(`${i ? 'L' : 'M'} ${(x(f) ?? 0).toFixed(1)} ${(AY - (AY - TOP) * m).toFixed(1)}`);
  }
  s.shape('path', { d: pts.join(' '), class: `sch-line ${st.solveFor === 'n' ? solvedTone : ''}`.trim(), fill: 'none' });
  s.text(X0 + 4, TOP - 5, 'signal', 'sch-hint', 'start');
  s.text(X0, H - 8, `Butterworth filter, n = ${n}`, `sch-value ${st.solveFor === 'n' ? solvedTone : ''}`.trim(), 'start');
  // first alias f_s − f_max (dashed) and the attenuation the filter has there
  const xs = x(fs - fmax);
  if (xs != null && fs - fmax > 0) {
    const tone = st.solveFor === 'ast' ? solvedTone : overlap ? 'hl' : '';
    s.shape('line', { x1: xs, y1: TOP - 4, x2: xs, y2: AY, class: `sch-line ${tone || ''}`.trim(), 'stroke-dasharray': '4 3' });
    const ast = num('ast', st.ast);
    s.text(X1, H - 8, `dashed: f_s − f_max, A_s ${ast.toFixed(1)} dB`, `sch-label ${tone}`.trim(), 'end');
  }
  // tone and its alias
  toneFold(s, x, st.fin, fs, st.fin > 0 ? butterAtten(st.fin, fmax, st.ap, n) : 0, xs ?? null);
  s.text(X0, 22, `f_s ${si(fs, 'Hz', 4)}`, `sch-label ${st.solveFor === 'fs' ? solvedTone : ''}`.trim(), 'start');
  s.text(X0 + 120, 22, `f_max ${si(fmax, 'Hz', 4)}`, `sch-label ${st.solveFor === 'fmax' ? solvedTone : ''}`.trim(), 'start');
  s.text(X1, 22, overlap ? 'images overlap the band' : 'images (dashed) are what the filter removes', overlap ? 'sch-caption hl' : 'sch-hint', 'end');
  return s.svg();
}

/**
 * Arrow at f (if drawn), arrow at its alias scaled by what the filter leaves of it (attDb, linear magnitude with a
 * visible minimum), a dashed fold arc between them, and the numbers on an info line under the header.
 * avoidX: a vertical line the f_in label must not sit on (the f_s − f_max marker).
 */
function toneFold(s: Schematic, x: (f: number) => number | null, f: number, fs: number, attDb: number, avoidX: number | null): void {
  if (!(f > 0)) return;
  const a = alias(f, fs);
  const xf = x(f);
  const xa = x(a.fa);
  const top = TOP + 4;
  const hA = (AY - top) * Math.max(10 ** (-attDb / 20), 0.07);
  const tipA = AY - hA;
  if (xf != null) {
    s.arrow([xf, AY], [xf, top], { tone: '' });
    const near = avoidX != null && Math.abs(xf - avoidX) < 26;
    s.text(near ? (xf < avoidX! ? xf - 4 : xf + 4) : xf, top - 6, 'f_in', 'sch-label', near ? (xf < avoidX! ? 'end' : 'start') : 'middle');
  }
  if (xa != null) s.arrow([xa, AY], [xa, tipA], { tone: 'hl', head: Math.min(7, hA * 0.6) });
  if (xf != null && xa != null && Math.abs(xf - xa) > 8)
    s.shape('path', { d: `M ${xf} ${top + 2} Q ${(xf + xa) / 2} ${top - 28} ${xa} ${tipA - 2}`, class: 'sch-line hl', fill: 'none', 'stroke-dasharray': '4 3' });
  const att = attDb > 0.05 ? `, ${attDb.toFixed(1)} dB down after the filter` : '';
  s.text(X0, 44, `f_in ${si(f, 'Hz', 4)} → alias ${si(a.fa, 'Hz', 4)} (zone ${a.zone}${a.inverted ? ', inverted' : ''})${att}`, 'sch-value hl', 'start');
}

function bandpass(s: Schematic, st: SnState, r: CalcReport, num: (k: string, d: number) => number): SVGSVGElement {
  const fs = st.solveFor === 'fsBp' ? num('fsBp', st.fsBp) : st.fsBp;
  if (!(fs > 0 && st.fh > st.fl && st.fl > 0)) return s.svg();
  const half = fs / 2;
  const d = r.details as { zone: number; valid: boolean } | undefined;
  const zone = d?.zone ?? Math.floor(st.fl / half) + 1;
  const valid = d?.valid ?? true;
  const far: [number, number] | null = zone > 4 ? [(zone - 2) * half, (zone + 1) * half] : null;
  const near = far ? half * 2 : (zone + 1) * half;
  const { segs, x } = mapper(half, near, far);
  axis(s, segs, half);
  // the real band (tall at f_L) and its copy folded into zone 1
  band(s, x, st.fl, st.fh, valid ? 'xs-cool' : 'xs-hot');
  const lo = alias(st.fl, fs).fa;
  const hi = alias(st.fh, fs).fa;
  if (valid) band(s, x, lo, hi, 'sch-fill-solved');
  else {
    band(s, x, lo, half, 'xs-hot');
    band(s, x, hi, half, 'xs-hot', 0.45, 0.45);
  }
  const xl = x(st.fl);
  const xh = x(st.fh);
  if (xl != null && xh != null) s.text(X1, AY + 46, `band f_L…f_H ${si(st.fl, 'Hz', 4)} – ${si(st.fh, 'Hz', 4)}`, 'sch-value', 'end');
  const xa = x(Math.min(lo, hi));
  if (xa != null) s.text(X0 + 4, AY + 32, valid ? `after sampling ${si(Math.min(lo, hi), 'Hz', 3)}–${si(Math.max(lo, hi), 'Hz', 3)}${zone % 2 === 0 ? ', reversed' : ''}` : 'after sampling: halves overlap', valid ? 'sch-value' : 'sch-value hl', 'start');
  toneFold(s, x, st.finBp, fs, 0, null);
  const ft = st.solveFor === 'fsBp' ? (r.ok ? 'solved' : 'hl') : '';
  s.text(X0, 22, `f_s ${si(fs, 'Hz', 4)}`, `sch-label ${ft}`.trim(), 'start');
  s.text(X1, 22, valid ? `band in zone ${zone}${zone % 2 === 0 ? ' (inverted)' : ''}` : `band crosses ${zone}·f_s/2: aliasing`, `sch-label ${valid ? (st.solveFor === 'zone' ? 'solved' : '') : 'hl'}`.trim(), 'end');
  return s.svg();
}
