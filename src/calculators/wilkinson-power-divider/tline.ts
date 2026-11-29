/**
 * Transmission-line symbol for circuit drawings (shared by the Wilkinson, coupler and balun pages): a
 * horizontal strip box between x0 and x1 on the wire at y, its name above and value lines below.
 */

import { Schematic } from '@/core/schematic/schematic';

export function tline(sch: Schematic, x0: number, x1: number, y: number, label: string, value: string[] = [], o: { hl?: boolean; tone?: string; h?: number } = {}): void {
  const h = o.h ?? 14;
  const tone = o.hl ? 'hl' : o.tone ?? '';
  sch.shape('rect', { x: x0, y: y - h / 2, width: x1 - x0, height: h, rx: 2, class: `sch-body ${tone}`.trim(), fill: 'var(--sch-fill)' });
  const xm = (x0 + x1) / 2;
  if (label) sch.text(xm, y - h / 2 - 6, label, `sch-label ${tone}`.trim());
  value.forEach((v, i) => sch.text(xm, y + h / 2 + 14 + 13 * i, v, `sch-value ${tone}`.trim()));
}

/** Vertical line symbol between y0 and y1 at x; labels to the right (or left with `left`). */
export function vtline(sch: Schematic, x: number, y0: number, y1: number, label: string, value: string[] = [], o: { hl?: boolean; tone?: string; left?: boolean; w?: number } = {}): void {
  const w = o.w ?? 14;
  const tone = o.hl ? 'hl' : o.tone ?? '';
  sch.shape('rect', { x: x - w / 2, y: y0, width: w, height: y1 - y0, rx: 2, class: `sch-body ${tone}`.trim(), fill: 'var(--sch-fill)' });
  const ym = (y0 + y1) / 2 - (value.length * 14 + 2) / 2 + 4;
  const xt = o.left ? x - w / 2 - 6 : x + w / 2 + 6;
  const anchor = o.left ? 'end' : 'start';
  if (label) sch.text(xt, ym, label, `sch-label ${tone}`.trim(), anchor);
  value.forEach((v, i) => sch.text(xt, ym + 16 + 14 * i, v, `sch-value ${tone}`.trim(), anchor));
}
