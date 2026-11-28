/**
 * Ground-plane top views (PCB material kit, style guide §7b): a plane strip (neck) between two plane areas,
 * with the signal trace above it when the return current runs under a trace; or a plane with a slot, the
 * trace crossing it and the return current's detour round the slot end.
 */

import type { CalcReport } from '@/core/calc/types';
import { pcbLegend, pcbRect } from '@/core/schematic/pcb';
import { Schematic } from '@/core/schematic/schematic';
import { si } from '@/core/units';
import type { GpState } from './def';

const clamp = (x: number, lo: number, hi: number) => Math.min(Math.max(x, lo), hi);

export function gpDiagram(s: GpState, r: CalcReport): SVGSVGElement {
  const sch = new Schematic(460, 246);
  const y0 = 30;
  const y1 = 190;
  const k = s.solveFor;
  const tone = (key: string) => (k === key ? (r.ok ? 'solved' : 'hl') : '');
  const get = (key: string) => (r.ok ? r.results.find((x) => x.key === key) : undefined);
  const val = (key: string, v: number) => (k === key && !r.ok ? '—' : si(v, 'm', 3));
  const vb = get('vb');
  const L = get('L');
  if (s.mode === 'strip') {
    pcbRect(sch, 'fr4Bare', 20, y0, 420, y1 - y0);
    pcbRect(sch, 'cu', 20, y0, 70, y1 - y0);
    pcbRect(sch, 'cu', 370, y0, 70, y1 - y0);
    // length and width on one scale where it fits
    const kx = 280 / s.len;
    const raw = kx * s.w;
    const wPx = clamp(raw, 6, 140);
    const yc = (y0 + y1) / 2;
    pcbRect(sch, 'cu', 90, yc - wPx / 2, 280, wPx, { tone: k === 'w' || k === 'len' ? (r.ok ? 'solved' : 'hl') : '' });
    if (s.spread === 'trace') pcbRect(sch, 'cuHidden', 20, yc - 3, 420, 6);
    sch.text(55, y0 + 16, 'plane', 'sch-label sch-halo');
    sch.text(405, y0 + 16, 'plane', 'sch-label sch-halo');
    // current
    sch.arrow([150, yc + (s.spread === 'trace' ? 0 : 0)], [230, yc], {});
    // dimensions
    sch.dim([90, y1 + 0], [370, y1 + 0], '', { tone: tone('len') });
    sch.text(230, y1 - 6, `ℓ ${val('len', s.len)}`, `sch-label sch-halo ${tone('len')}`.trim());
    const yt = yc - wPx / 2;
    const yb = yc + wPx / 2;
    sch.dim([330, yt], [330, yb], '', { tone: tone('w') });
    sch.text(336, yc + (wPx > 30 ? -6 : -wPx / 2 - 6), `w ${val('w', s.w)}`, `sch-label sch-halo ${tone('w')}`.trim(), 'start');
    const hint = raw > 140 ? 'w compressed to fit' : raw < 6 ? 'w widened to be visible' : 'ℓ and w to scale';
    sch.text(440, 214, hint, 'sch-hint', 'end');
    if (s.spread === 'trace') sch.text(20, y0 - 8, `signal trace ${si(s.h, 'm', 3)} above (dashed)`, 'sch-hint', 'start');
    else sch.text(20, y0 - 8, s.faces === 'both' ? 'current on both faces' : 'current on one face', 'sch-hint', 'start');
    pcbLegend(sch, 20, 214, s.spread === 'trace' ? ['cu', 'fr4Bare', 'cuHidden'] : ['cu', 'fr4Bare'], { names: { cuHidden: 'Trace (other layer)' }, cols: 3, colW: 100 });
  } else {
    pcbRect(sch, 'cu', 20, y0, 420, y1 - y0);
    const xs = 250;
    const kv = 130 / Math.max(s.slen, 1e-9);
    const sTop = y0 + 16;
    const open = s.ends === 'open';
    const sBot = open ? y1 : sTop + 130;
    const gPx = clamp(kv * s.g, 4, 22);
    pcbRect(sch, 'fr4Bare', xs - gPx / 2, sTop, gPx, sBot - sTop, { tone: k === 'slen' ? (r.ok ? 'solved' : 'hl') : '' });
    const yT = sTop + clamp(kv * s.dEnd, 6, sBot - sTop - 6);
    pcbRect(sch, 'cuHidden', 20, yT - 3, 420, 6);
    // the return current's detour round the near end
    const xa = xs - gPx / 2 - 8;
    const xb = xs + gPx / 2 + 8;
    const yu = sTop - 8;
    sch.arrow([60, yT + 10], [xa, yT + 10], { dashed: true, tone: 'hl' });
    sch.arrow([xa, yT + 10], [xa, yu], { dashed: true, tone: 'hl' });
    sch.arrow([xa, yu], [xb, yu], { dashed: true, tone: 'hl' });
    sch.arrow([xb, yu], [xb, yT + 10], { dashed: true, tone: 'hl' });
    sch.arrow([xb, yT + 10], [420, yT + 10], { dashed: true, tone: 'hl' });
    // dimensions
    sch.dim([xs + 40, sTop], [xs + 40, sBot], '', { tone: tone('slen') });
    sch.text(xs + 48, (sTop + sBot) / 2 + 22, `ℓ_slot ${open ? 'to edge' : val('slen', s.slen)}`, `sch-label sch-halo ${tone('slen')}`.trim(), 'start');
    sch.dim([xs - 50, sTop], [xs - 50, yT], '', {});
    sch.text(xs - 58, (sTop + yT) / 2 + 4, `d ${si(s.dEnd, 'm', 3)}`, 'sch-label sch-halo', 'end');
    sch.text(xs + gPx / 2 + 6, sBot - 8, `g ${si(s.g, 'm', 3)}`, 'sch-value sch-halo', 'start');
    // labels beside the trace: above it, unless the d dimension label sits there (short d) or the trace is low
    const near = yT - sTop < 34;
    const low = yT + 26 > 184;
    sch.text(30, near && !low ? yT + 26 : yT - 8, 'signal trace (other layer)', 'sch-hint sch-halo', 'start');
    sch.text(30, low ? yT - 22 : near ? yT + 42 : yT + 26, 'return current', 'sch-hint sch-halo hl', 'start');
    sch.text(20, y0 - 8, open ? 'slot runs off the plane edge (a split)' : 'slot closed at both ends', 'sch-hint', 'start');
    pcbLegend(sch, 20, 214, ['cu', 'fr4Bare', 'cuHidden'], { names: { fr4Bare: 'Slot (bare laminate)', cuHidden: 'Trace (other layer)' }, cols: 3, colW: 128 });
  }
  if (vb && L) sch.text(440, y0 - 8, `${L.symbol} ${L.display} · V_gb ${vb.display}`, `sch-caption ${k === 'vb' ? 'solved' : ''}`.trim(), 'end');
  else if (!r.ok) sch.text(440, y0 - 8, 'no answer for these inputs', 'sch-caption hl', 'end');
  return sch.svg();
}
