/**
 * Bit timing diagram: the nominal bit as Sync / Prop / Phase 1 / Phase 2 segments on a time-quantum grid, the sample
 * point with its ±SJW resynchronisation range, and the bus round trip that Prop_Seg must cover. For CAN FD a second
 * row shows the data bit and the transmitter's loop delay with the secondary sample point (TDC).
 */

import type { CalcReport } from '@/core/calc/types';
import { Schematic } from '@/core/schematic/schematic';
import { si } from '@/core/units';
import type { CanState } from './def';

interface Ph {
  seg: { brp: number; tseg1: number; tseg2: number; sjw: number };
  tq: number;
  nbt: number;
  rate: number;
  sp: number;
  prop: number;
  ps1: number;
}

const X0 = 20;
const X1 = 440;
const fT = (t: number) => si(t, 's', 3);
const FILL: Record<string, string> = { sync: 'var(--sch-box)', prop: 'var(--amber-soft)', ps1: 'var(--accent-soft)', ps2: 'var(--pass-soft)' };

function rect(sch: Schematic, x: number, y: number, w: number, h: number, fill: string, tone: string) {
  const stroke = tone === 'solved' ? 'var(--solved)' : tone === 'hl' ? 'var(--red-line)' : 'var(--sch-ink)';
  sch.shape('rect', { x, y, width: Math.max(w, 0.8), height: h, style: `fill: ${fill}; stroke: ${stroke}; stroke-width: ${tone ? 1.8 : 1.1}` }, 'back');
}

/** One bit row: segments, tq ticks, sample point, ±SJW. Returns the x of the sample point. */
function bitRow(sch: Schematic, y: number, p: Ph, pxPerS: number, o: { tone: string; spTone: string; data: boolean; bits: number }): number {
  const h = 26;
  const px = p.tq * pxPerS;
  const segs: [string, number, number][] = [
    ['sync', 0, 1],
    ...(p.prop > 0 ? ([['prop', 1, 1 + p.prop]] as [string, number, number][]) : []),
    ['ps1', 1 + p.prop, 1 + p.seg.tseg1],
    ['ps2', 1 + p.seg.tseg1, p.nbt],
  ];
  for (const [k, a, b] of segs) if (b > a) rect(sch, X0 + a * px, y, (b - a) * px, h, FILL[k], o.tone);
  // following bits (data row when the SSP lies beyond the first bit): outlines only
  for (let i = 1; i < o.bits; i++) rect(sch, X0 + i * p.nbt * px, y, Math.min(p.nbt * px, X1 - (X0 + i * p.nbt * px)), h, 'var(--sch-fill)', '');
  if (px >= 4.5) for (let k = 1; k < p.nbt; k++) sch.shape('line', { x1: X0 + k * px, y1: y + h - 5, x2: X0 + k * px, y2: y + h, class: 'sch-dim' }, 'back');
  for (const [k, a, b] of segs) {
    const n = b - a;
    const w = n * px;
    if (w >= 16) sch.text(X0 + ((a + b) / 2) * px, y + 17, String(n), 'sch-value sch-halo', 'middle');
    void k;
  }
  const xs = X0 + (1 + p.seg.tseg1) * px;
  sch.shape('line', { x1: xs, y1: y - 6, x2: xs, y2: y + h + 6, class: `sch-line ${o.spTone}`.trim() }, 'back');
  sch.text(xs, y - 9, `SP ${+(p.sp * 100).toFixed(1)} %`, `sch-label ${o.spTone}`.trim(), xs > 380 ? 'end' : xs < 80 ? 'start' : 'middle');
  const sj = p.seg.sjw * px;
  const yj = y + h + 12;
  sch.dim([Math.max(X0, xs - sj), yj], [Math.min(X1 + 10, xs + sj), yj], '', { tone: o.tone === 'solved' ? 'solved' : '' });
  const lab = `±SJW ${p.seg.sjw} tq`;
  if (xs + sj + 8 + 66 <= X1 + 16) sch.text(xs + sj + 8, yj + 4, lab, 'sch-hint', 'start');
  else sch.text(Math.max(X0, xs - sj) - 6, yj + 4, lab, 'sch-hint', 'end');
  return xs;
}

function legend(sch: Schematic, y: number, p: Ph) {
  const items: [string, string][] = [
    ['sync', 'Sync: 1'],
    ...(p.prop > 0 ? ([['prop', `Prop: ${p.prop}`]] as [string, string][]) : []),
    ['ps1', `Phase 1: ${p.ps1}`],
    ['ps2', `Phase 2: ${p.seg.tseg2}`],
  ];
  let x = X0;
  for (const [k, t] of items) {
    sch.shape('rect', { x, y: y - 9, width: 11, height: 11, style: `fill: ${FILL[k]}; stroke: var(--sch-ink); stroke-width: 1` }, 'back');
    sch.text(x + 17, y, t, 'sch-hint', 'start');
    x += 17 + t.length * 6.4 + 18;
  }
  sch.text(X1, y, 'lengths in tq', 'sch-hint', 'end');
}

export function canDiagram(s: CanState, r: CalcReport): SVGSVGElement | null {
  const det = r.details as { nom: Ph; data: Ph | null; tProp: number; tSsp: number; tdcNeeded: boolean } | undefined;
  if (!r.ok || !det) return null;
  const n = det.nom;
  const d = det.data;
  const sch = new Schematic(460, d ? 300 : 158);
  const solved = s.solveFor === 'timing';
  const tone = solved ? 'solved' : '';
  const spTone = solved ? '' : 'solved';

  // ── nominal bit
  const px = (X1 - X0) / (n.nbt * n.tq);
  sch.text(X0, 16, `${d ? 'Nominal bit' : 'Bit'}: ${n.nbt} tq × ${fT(n.tq)} = ${fT(n.nbt * n.tq)}  (${si(n.rate, 'bit/s', 4)})`, `sch-caption ${spTone}`.trim(), 'start');
  const y = 42;
  bitRow(sch, y, n, px, { tone, spTone, data: false, bits: 1 });
  legend(sch, y + 64, n);
  // round trip that Prop_Seg must cover, from the end of the sync segment
  const yP = y + 80;
  const x1 = X0 + n.tq * px;
  const tpPx = det.tProp * px;
  const propEnd = X0 + (1 + n.prop) * n.tq * px;
  const bad = det.tProp > n.prop * n.tq * (1 + 1e-9) || n.ps1 < 1;
  sch.shape('rect', { x: x1, y: yP, width: Math.min(Math.max(tpPx, 1), X1 - x1 + 10), height: 7, style: `fill: ${bad ? 'var(--fail-soft)' : 'var(--amber-soft)'}; stroke: ${bad ? 'var(--red-line)' : 'var(--sch-ink)'}; stroke-width: 1` }, 'back');
  sch.shape('line', { x1: propEnd, y1: y + 70, x2: propEnd, y2: yP + 10, class: 'sch-dim', 'stroke-dasharray': '3 3' }, 'back');
  sch.text(x1, yP + 22, `round trip T_PROP = 2·(t_loop + t_ext + L·t_cable) = ${fT(det.tProp)}`, `sch-hint ${bad ? 'hl' : ''}`.trim(), 'start');

  if (d) {
    // ── data bit, scaled so that the secondary sample point is visible
    const yD = 196;
    const span = Math.max(d.nbt * d.tq, det.tdcNeeded ? det.tSsp * 1.08 : 0);
    const pxD = (X1 - X0) / span;
    const bits = Math.min(Math.ceil(span / (d.nbt * d.tq) - 1e-9), 6);
    sch.text(X0, yD - 30, `Data bit: ${d.nbt} tq × ${fT(d.tq)} = ${fT(d.nbt * d.tq)}  (${si(d.rate, 'bit/s', 4)})`, `sch-caption ${spTone}`.trim(), 'start');
    bitRow(sch, yD, d, pxD, { tone, spTone, data: true, bits });
    const yL = yD + 56;
    const tNode = det.tSsp - (1 + d.seg.tseg1) * d.tq;
    const xl = X0 + tNode * pxD;
    sch.arrow([X0, yL], [Math.min(xl, X1 + 12), yL], { tone: det.tdcNeeded ? 'hl' : '' });
    sch.text(X0, yL + 15, `loop delay ${fT(tNode)}${det.tdcNeeded ? ' > data SP: TDC needed' : ' < data SP: no TDC needed'}`, `sch-hint ${det.tdcNeeded ? 'hl' : ''}`.trim(), 'start');
    if (det.tdcNeeded) {
      const xs = X0 + det.tSsp * pxD;
      sch.shape('line', { x1: xs, y1: yD - 4, x2: xs, y2: yL + 4, class: 'sch-dim', 'stroke-dasharray': '4 3' }, 'back');
      sch.text(xs > 340 ? xs - 6 : xs + 6, yL - 4, `SSP ${fT(det.tSsp)}`, 'sch-label', xs > 340 ? 'end' : 'start');
    }
  }
  return sch.svg();
}
