/** Encoder drawing: the code disc with its read head, and the A/B quadrature waveforms with the counted edges (or the absolute code tracks and word). */

import type { CalcReport } from '@/core/calc/types';
import { Schematic } from '@/core/schematic/schematic';
import { si } from '@/core/units';
import type { EncoderState } from './def';
import { grayTrack } from './model';

const W = 460;
const H = 250;

const angText = (rad: number) => {
  const dg = (rad * 180) / Math.PI;
  return dg >= 0.1 ? `${+dg.toPrecision(4)}°` : dg >= 1 / 60 ? `${+(dg * 60).toPrecision(4)} arcmin` : `${+(dg * 3600).toPrecision(4)} arcsec`;
};

export function encoderDiagram(st: EncoderState, r: CalcReport): SVGSVGElement {
  const s = new Schematic(W, H);
  const val = (k: string) => r.results.find((x) => x.key === k)?.value;
  const incr = st.type !== 'absolute';
  const cx = 92;
  const cy = 112;
  const R = 74;
  s.shape('circle', { cx, cy, r: R, class: 'sch-body', fill: 'none' });
  s.shape('circle', { cx, cy, r: 10, class: 'sch-block' });
  const resT = st.solveFor === 'res' ? 'solved' : '';
  const pprT = st.solveFor === 'ppr' ? 'solved' : '';
  const ppr = typeof val('ppr') === 'number' ? (val('ppr') as number) : st.ppr;
  const res = typeof val('res') === 'number' ? (val('res') as number) : st.res;
  const cpr = typeof val('cpr') === 'number' ? (val('cpr') as number) : NaN;

  if (incr) {
    // slots on the disc (at most 40 drawn)
    const k = Math.max(1, Math.min(40, Math.round(ppr)));
    let d = '';
    for (let i = 0; i < k; i++) {
      const a0 = (2 * Math.PI * i) / k;
      const a1 = a0 + Math.PI / k;
      const p = (a: number, rr: number) => `${(cx + rr * Math.cos(a)).toFixed(2)} ${(cy + rr * Math.sin(a)).toFixed(2)}`;
      d += `M ${p(a0, 54)} L ${p(a0, 68)} A 68 68 0 0 1 ${p(a1, 68)} L ${p(a1, 54)} A 54 54 0 0 0 ${p(a0, 54)} Z `;
    }
    s.shape('path', { d, class: 'sch-block' });
    // read head straddling the track at the right
    s.shape('rect', { x: cx + 48, y: cy - 16, width: 34, height: 32, rx: 3, class: 'sch-body', fill: 'none' });
    s.text(cx, cy + R + 20, `N ${+ppr.toPrecision(6)} lines${ppr > 40 ? ' (40 drawn)' : ''}`, `sch-label ${pprT}`.trim());

    // quadrature waveforms: two A periods
    const x0 = 214;
    const per = 104;
    const yA = 82;
    const yB = 138;
    const hh = 26;
    const q = per / 4;
    const sq = (y: number, shift: number) => {
      let p = `M ${x0} ${y}`;
      // edges of a 50 % square wave starting low, rising at `shift`
      const edges: number[] = [];
      for (let e = shift; e <= 2 * per + 1e-9; e += per / 2) edges.push(e);
      let high = false;
      for (const e of edges) {
        const xe = x0 + e;
        p += ` L ${xe} ${high ? y - hh : y} L ${xe} ${high ? y : y - hh}`;
        high = !high;
      }
      return p + ` L ${x0 + 2 * per + q} ${high ? y - hh : y}`;
    };
    s.shape('path', { d: sq(yA, q / 2), class: 'sch-body', fill: 'none' });
    s.shape('path', { d: sq(yB, q / 2 + q), class: 'sch-body', fill: 'none' });
    s.text(x0 - 8, yA - 8, 'A', 'sch-label', 'end').text(x0 - 8, yB - 8, 'B', 'sch-label', 'end');
    s.dim([x0 + q / 2, yA - hh - 12], [x0 + q / 2 + per, yA - hh - 12], `1/f_A · ${si(Number(val('fA') ?? 0), 'Hz', 3)}`, { off: 6, tone: r.results.find((x) => x.key === 'fA')?.tone === 'fail' ? 'hl' : '' });
    // counted edges
    const yc = 178;
    s.wire([[x0, yc], [x0 + 2 * per + q, yc]]);
    const step = per / st.decode;
    let n = 0;
    for (let e = q / 2; e <= 2 * per + 1e-9; e += step) {
      s.shape('line', { x1: x0 + e, y1: yc - 7, x2: x0 + e, y2: yc + 7, class: 'sch-body' });
      s.shape('line', { x1: x0 + e, y1: yc - 9, x2: x0 + e, y2: yB + 2, class: 'sch-dim', 'stroke-dasharray': '1 3' });
      n++;
    }
    s.text(x0 - 8, yc + 4, `×${st.decode}`, `sch-label ${resT}`.trim(), 'end');
    s.text(x0 + per + q / 2, yc + 26, `${st.decode * 2} counts in 2 periods · ${Number.isFinite(cpr) ? +cpr.toPrecision(8) : '—'} counts/rev`, 'sch-hint');
    s.text(x0 + per + q / 2, yc + 44, `Δθ ${angText(res)}`, `sch-label ${resT}`.trim());
  } else {
    // absolute: Gray-code tracks (at most 5 drawn)
    const tracks = Math.min(st.bits, 5);
    const rO = R - 4;
    const rI = 24;
    const w = (rO - rI - 2 * (tracks - 1)) / tracks;
    for (let j = 0; j < tracks; j++) {
      const r1 = rO - j * (w + 2);
      const r0 = r1 - w;
      const { sectors, offset } = grayTrack(j);
      const off = 2 * Math.PI * offset;
      let d = '';
      for (let i = 0; i < sectors; i += 2) {
        const a0 = off + (2 * Math.PI * i) / sectors - Math.PI / 2;
        const a1 = a0 + (2 * Math.PI) / sectors;
        const p = (a: number, rr: number) => `${(cx + rr * Math.cos(a)).toFixed(2)} ${(cy + rr * Math.sin(a)).toFixed(2)}`;
        const big = a1 - a0 > Math.PI ? 1 : 0;
        d += `M ${p(a0, r0)} L ${p(a0, r1)} A ${r1} ${r1} 0 ${big} 1 ${p(a1, r1)} L ${p(a1, r0)} A ${r0} ${r0} 0 ${big} 0 ${p(a0, r0)} Z `;
      }
      s.shape('path', { d, class: 'sch-block' });
    }
    s.shape('rect', { x: cx - 6, y: cy - rO - 4, width: 12, height: rO - rI + 8, rx: 2, class: 'sch-body', fill: 'none' });
    s.text(cx, cy + R + 20, `${st.bits}-bit Gray code`, 'sch-label');
    if (st.bits > 5) s.text(cx, cy + R + 36, `${tracks} of ${st.bits} tracks drawn`, 'sch-hint');
    // output word
    const cells = Math.min(st.bits, 24);
    const cw = Math.min(cells < 4 ? 40 : 16, 220 / cells);
    const xm = 324;
    const x0 = xm - (cells * cw) / 2;
    for (let i = 0; i < cells; i++) s.shape('rect', { x: x0 + i * cw, y: 92, width: cw, height: 22, class: 'sch-body', fill: 'none' });
    if (cells >= 4) s.text(x0, 84, 'MSB', 'sch-hint', 'start').text(x0 + cells * cw, 84, st.bits > 24 ? 'LSB (24 drawn)' : 'LSB', 'sch-hint', 'end');
    s.text(xm, 140, `2^${st.bits} = ${Number.isFinite(cpr) ? cpr.toLocaleString('en-US') : '—'} positions`, 'sch-label');
    s.text(xm, 160, 'serial word (SSI, BiSS) or parallel', 'sch-hint');
    s.text(xm, 190, `Δθ ${angText(res)}`, `sch-label ${resT}`.trim());
  }
  return s.svg();
}
