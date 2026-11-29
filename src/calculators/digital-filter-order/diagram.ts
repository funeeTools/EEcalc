/** Digital filter order — the specification mask (passband ripple box, transition band, stopband floor) with the chosen design’s response. */

import type { CalcReport } from '@/core/calc/types';
import { Schematic } from '@/core/schematic/schematic';
import { si } from '@/core/units';
import type { DfState } from './def';
import { TYPES, ellipDesign, firResponseDb, iirKs, iirResponseDb, kaiserTaps, type FType, type Spec } from './model';

const W = 460;
const H = 256;
const X0 = 58;
const X1 = 440;
const Y0 = 40; // 0 dB
const YP = 66; // −R_p (drawn exaggerated)
const YS = 150; // −A_s
const YB = 190; // floor of the drawing

export function filterDiagram(st: DfState, r: CalcReport): SVGSVGElement {
  const s = new Schematic(W, H);
  const num = (k: string, d: number) => {
    const it = r.results.find((x) => x.key === k);
    return typeof it?.value === 'number' && Number.isFinite(it.value) ? it.value : d;
  };
  const sf = st.solveFor;
  const okT = r.ok ? 'solved' : 'hl';
  const fst = sf === 'fst' ? num('fst', st.fst) : st.fst;
  const ast = sf === 'ast' ? num('ast', st.ast) : st.ast;
  const n = sf === 'order' ? num('order', st.order) : st.order;
  const lp = st.band === 'lowpass';
  const half = st.fs / 2;
  const valid = half > 0 && st.fp > 0 && st.fp < half && fst > 0 && fst < half;
  const fx = (f: number) => X0 + (Math.min(Math.max(f, 0), half) / half) * (X1 - X0);
  // piecewise dB → y: 0…−R_p stretched to [Y0, YP], −R_p…−A_s to [YP, YS], below to YB
  const yOf = (db: number) => {
    const a = -db;
    if (a <= st.rp) return Y0 + (Math.max(a, 0) / st.rp) * (YP - Y0);
    if (a <= ast) return YP + ((a - st.rp) / (ast - st.rp)) * (YS - YP);
    return Math.min(YB, YS + ((a - ast) / Math.max(ast, 20)) * (YB - YS));
  };

  // axes
  s.shape('path', { d: `M ${X0} ${Y0 - 14} L ${X0} ${YB} L ${X1 + 6} ${YB}`, class: 'sch-line', fill: 'none' });
  s.text(X0 - 6, Y0 + 4, '0 dB', 'sch-hint', 'end');
  s.text(X0 - 6, YP + 4, `−${+st.rp.toPrecision(3)}`, 'sch-value', 'end');
  s.text(X0 - 6, YS + 4, `−${+ast.toPrecision(4)}`, `sch-value ${sf === 'ast' ? okT : ''}`.trim(), 'end');
  s.text(X1, YB + 16, 'f_s/2', 'sch-value', 'end');
  if (!valid || !(ast > st.rp)) {
    s.text(W / 2, 120, 'edges outside 0 … f_s/2', 'sch-caption hl');
    return s.svg();
  }
  const xp = fx(st.fp);
  const xs = fx(fst);
  // passband box (ripple band) and stopband region
  const [pa, pb] = lp ? [X0, xp] : [xp, X1];
  const [sa, sb] = lp ? [xs, X1] : [X0, xs];
  s.shape('rect', { x: pa, y: Y0, width: pb - pa, height: YP - Y0, class: 'xs-cool' }, 'back');
  // at least 8 px wide so a narrow stopband (a high-pass near DC) still shows
  const sw = Math.max(sb - sa, 8);
  s.shape('rect', { x: lp ? Math.min(sa, X1 - 8) : sa, y: YS, width: sw, height: YB - YS, class: sf === 'ast' || sf === 'fst' ? 'sch-fill-solved' : 'xs-cool' }, 'back');
  s.shape('rect', { x: Math.min(xp, xs), y: Y0, width: Math.abs(xs - xp), height: YB - Y0, class: 'xs-air' }, 'back');
  // the chosen design’s response
  const sp: Spec = { band: st.band, fs: st.fs, fp: st.fp, fst, rp: st.rp, ast };
  const t: FType = st.type;
  let resp: ((f: number) => number) | null = null;
  if (t === 'kaiser' && n <= 6000) {
    const h = kaiserTaps(sp, n);
    resp = (f) => firResponseDb(h, f, st.fs);
  } else if (!TYPES[t].fir) {
    const ell = t === 'ellip' ? ellipDesign(n, iirKs(sp).k1, st.rp) : undefined;
    resp = (f) => iirResponseDb(t, sp, n, f, ell);
  }
  if (resp && r.ok) {
    const d: string[] = [];
    for (let i = 0; i <= 200; i++) {
      const f = (half * i) / 200;
      d.push(`${i ? 'L' : 'M'} ${fx(f).toFixed(1)} ${yOf(Math.min(resp(f), 0)).toFixed(1)}`);
    }
    s.shape('path', { d: d.join(' '), class: 'sch-line', fill: 'none' });
  }
  // edge labels
  s.shape('line', { x1: xp, y1: YB - 4, x2: xp, y2: YB + 4, class: 'sch-line' });
  s.shape('line', { x1: xs, y1: YB - 4, x2: xs, y2: YB + 4, class: `sch-line ${sf === 'fst' ? okT : ''}`.trim() });
  // each edge label starts at its tick and runs away from the other edge (flipped only if it would leave the drawing)
  const side = (x: number, w: number, away: 'start' | 'end'): 'start' | 'end' => (away === 'end' ? (x - w < 8 ? 'start' : 'end') : x + w > W - 8 ? 'end' : 'start');
  const ap = side(xp, 80, lp ? 'end' : 'start');
  const as = side(xs, 100, lp ? 'start' : 'end');
  s.text(xp + (ap === 'start' ? -2 : 2), YB + 16, `f_p ${si(st.fp, 'Hz', 3)}`, 'sch-value', ap);
  s.text(xs + (as === 'start' ? -2 : 2), YB + 33, `f_stop ${si(fst, 'Hz', 4)}`, `sch-label ${sf === 'fst' ? okT : ''}`.trim(), as);
  if (Math.min(xp, xs) > X0 + 50) s.text(X0, YB + 16, '0', 'sch-value');
  if (lp) s.text(pa + 4, Y0 - 6, `passband, R_p ${+st.rp.toPrecision(3)} dB`, 'sch-hint', 'start');
  else s.text(pb - 4, Y0 - 6, `passband, R_p ${+st.rp.toPrecision(3)} dB`, 'sch-hint', 'end');
  s.text(12, 16, `stopband ≥ ${+ast.toPrecision(4)} dB ${lp ? 'above' : 'below'} f_stop`, `sch-label ${sf === 'ast' ? okT : ''}`.trim(), 'start');
  // orders of all designs
  const d = r.ok ? (r.details as { whole: Record<FType, number> }) : null;
  if (d) {
    const parts = (['kaiser', 'butter', 'cheby1', 'ellip'] as FType[]).map((q) => `${q === 'kaiser' ? 'FIR' : TYPES[q].name.replace('Chebyshev I', 'Cheb. I')} ${q === t ? n : d.whole[q]}`);
    s.text(12, 248, parts.join(' · '), 'sch-value', 'start');
  }
  s.text(W - 12, 16, `${TYPES[t].name}, N = ${n}`, `sch-label ${sf === 'order' ? okT : ''}`.trim(), 'end');
  return s.svg();
}
