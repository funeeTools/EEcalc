/**
 * Spectrum sketch: the looked-up band (green) and the bands around it as UL / DL bars on a frequency axis,
 * with the looked-up frequency (F_REF, SS_REF) as a red marker. List mode draws the filtered bands on a log axis.
 */

import type { CalcReport } from '@/core/calc/types';
import { Schematic } from '@/core/schematic/schematic';
import { BANDS, type BandRow } from './bands';
import type { BandLookupState } from './def';

interface Focus {
  lo: number;
  hi: number;
  mark?: number;
  band?: string;
}

const MAX_ROWS = 9;
const fmtMHz = (v: number) => (v >= 10000 ? `${+(v / 1000).toPrecision(4)} GHz` : `${+v.toPrecision(5)}`);

export function bandDiagram(s: BandLookupState, r: CalcReport): SVGSVGElement {
  const focus = (r.ok ? (r.details as { focus?: Focus } | undefined)?.focus : undefined) ?? { lo: 3300, hi: 3800 };
  const list = s.mode === 'list';
  // window
  let lo = focus.lo;
  let hi = focus.hi;
  if (!(hi > lo)) {
    lo = (focus.mark ?? 1000) * 0.95;
    hi = (focus.mark ?? 1000) * 1.05;
  }
  const pad = list ? 1 : 0.12 * (hi - lo) + 2;
  lo = list ? lo / 1.15 : Math.max(0, lo - pad);
  hi = list ? hi * 1.15 : hi + pad;
  const sel = focus.band ? BANDS.find((b) => b.band === focus.band) : undefined;
  const overlaps = (b: BandRow) => [b.ul, b.dl].some((x) => x && x[0] < hi && x[1] > lo);
  let rows: BandRow[];
  if (list) {
    const low = (b: BandRow) => Math.min(b.ul?.[0] ?? 1e9, b.dl?.[0] ?? 1e9);
    rows = r.ok ? BANDS.filter((b) => (s.duplex === 'all' || b.duplex === s.duplex) && (s.fr === 'all' || b.fr === s.fr)).sort((a, b) => low(a) - low(b)) : [];
  } else {
    const others = BANDS.filter((b) => b !== sel && overlaps(b));
    // nearest to the window centre first
    const c = focus.mark ?? (lo + hi) / 2;
    const dist = (b: BandRow) => Math.min(...[b.ul, b.dl].filter(Boolean).map((x) => (c >= x![0] && c <= x![1] ? 0 : Math.min(Math.abs(c - x![0]), Math.abs(c - x![1])))));
    others.sort((a, b) => dist(a) - dist(b) || a.band.localeCompare(b.band));
    rows = [...(sel ? [sel] : []), ...others];
  }
  const hidden = Math.max(0, rows.length - MAX_ROWS);
  rows = rows.slice(0, MAX_ROWS).sort((a, b) => (a === sel ? -1 : b === sel ? 1 : Math.min(a.ul?.[0] ?? 1e9, a.dl?.[0] ?? 1e9) - Math.min(b.ul?.[0] ?? 1e9, b.dl?.[0] ?? 1e9)));

  const W = 440;
  const ROW = 22;
  const top = 26;
  const H = top + Math.max(rows.length, 1) * ROW + 52;
  const sch = new Schematic(W, H);
  const x0 = 76;
  const x1 = 428;
  const logAx = list && hi / lo > 3;
  const xOf = (f: number) => {
    const t = logAx ? Math.log(f / lo) / Math.log(hi / lo) : (f - lo) / (hi - lo);
    return x0 + Math.min(Math.max(t, 0), 1) * (x1 - x0);
  };
  sch.text(x0, 14, list ? 'filtered bands (log frequency axis)' : sel ? `${sel.band} and overlapping bands` : 'bands at this frequency', 'sch-hint', 'start');
  sch.text(x1, 14, 'UL ▭  DL ▬', 'sch-hint', 'end');

  rows.forEach((b, i) => {
    const y = top + i * ROW;
    const hit = focus.mark != null && [b.ul, b.dl].some((x) => x && focus.mark! >= x[0] && focus.mark! <= x[1]);
    const isSel = b === sel || hit;
    sch.text(x0 - 8, y + 13, `${b.band}`, `sch-label ${isSel ? 'solved' : ''}`.trim(), 'end');
    const bar = (rg: [number, number], kind: 'UL' | 'DL' | 'TDD') => {
      const xa = xOf(rg[0]);
      const xb = Math.max(xOf(rg[1]), xa + 2);
      const h = kind === 'UL' ? 8 : 12;
      const yy = y + (kind === 'UL' ? 6 : 4);
      sch.shape('rect', { x: xa, y: yy, width: xb - xa, height: h, rx: 1.5, class: isSel ? 'sch-fill-solved' : kind === 'UL' ? 'sch-box' : 'sch-block', ...(kind === 'UL' ? { 'stroke-dasharray': '4 2' } : {}) }, 'back');
    };
    if (b.duplex === 'TDD' && b.ul) bar(b.ul, 'TDD');
    else {
      if (b.ul) bar(b.ul, 'UL');
      if (b.dl) bar(b.dl, 'DL');
    }
    // duplex tag in the left gutter
    sch.text(8, y + 13, b.duplex, 'sch-hint', 'start');
  });
  if (!rows.length) sch.text(W / 2, top + 14, 'no band', 'sch-value hl');

  // axis
  const ya = top + Math.max(rows.length, 1) * ROW + 6;
  sch.shape('line', { x1: x0, y1: ya, x2: x1, y2: ya, class: 'sch-dim' }, 'back');
  const ticks: number[] = [];
  if (logAx) {
    for (const t of [500, 700, 1000, 1500, 2000, 3000, 5000, 7000, 10000, 20000, 30000, 50000, 70000]) if (t >= lo && t <= hi) ticks.push(t);
  } else {
    const span = hi - lo;
    const step = [1, 2, 5, 10, 20, 25, 50, 100, 200, 250, 500, 1000, 2000, 5000, 10000].find((v) => span / v <= 5) ?? 10000;
    for (let t = Math.ceil(lo / step) * step; t <= hi; t += step) ticks.push(t);
  }
  let lastX = -Infinity;
  for (const t of ticks) {
    const x = xOf(t);
    if (x - lastX < 46) continue; // keep tick labels apart on the compressed end of a log axis
    if (x < x0 + 20 || x > W - 26) continue; // clear of the "MHz" caption and the right edge
    lastX = x;
    sch.shape('line', { x1: x, y1: ya, x2: x, y2: ya + 4, class: 'sch-dim' }, 'back');
    sch.text(x, ya + 16, fmtMHz(t), 'sch-hint');
  }
  sch.text(x0 - 8, ya + 16, 'MHz', 'sch-hint', 'end');
  if (focus.mark != null && focus.mark >= lo && focus.mark <= hi) {
    const xm = xOf(focus.mark);
    sch.shape('line', { x1: xm, y1: top - 2, x2: xm, y2: ya, class: 'sch-dim hl', 'stroke-dasharray': '4 3' }, 'back');
    sch.text(Math.min(Math.max(xm, x0 + 40), x1 - 40), ya + 32, `${s.mode === 'gscn' ? 'SS_REF' : s.mode === 'arfcn' ? 'F_REF' : 'f'} = ${+focus.mark.toFixed(3)} MHz`, 'sch-label hl');
  } else if (hidden) sch.text(x0, ya + 32, `+ ${hidden} more bands in the table`, 'sch-hint', 'start');
  return sch.svg();
}
