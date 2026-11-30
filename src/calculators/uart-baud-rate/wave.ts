/**
 * Timing-diagram helpers shared by the UART, LIN and Modbus drawings (DOM: Schematic only).
 * A waveform is a list of levels (1 = idle / recessive / mark, 0 = dominant / space), one per bit cell.
 */

import type { Schematic } from '@/core/schematic/schematic';

/** Digital waveform: `levels[i]` drawn from x0 + i·w to x0 + (i + 1)·w, high at yHi, low at yLo. */
export function wave(sch: Schematic, x0: number, w: number, yHi: number, yLo: number, levels: number[], tone = ''): void {
  if (!levels.length) return;
  const y = (l: number) => (l ? yHi : yLo);
  const pts: [number, number][] = [[x0, y(levels[0])]];
  for (let i = 0; i < levels.length; i++) {
    const xa = x0 + i * w;
    if (i > 0 && levels[i] !== levels[i - 1]) pts.push([xa, y(levels[i - 1])], [xa, y(levels[i])]);
  }
  pts.push([x0 + levels.length * w, y(levels[levels.length - 1])]);
  sch.wire(pts, tone);
}

/** Thin dashed vertical guide (bit boundaries, sample instants). */
export function guide(sch: Schematic, x: number, y1: number, y2: number): void {
  sch.shape('line', { x1: x, y1, x2: x, y2, class: 'xs-air' }, 'back');
}

/** A bus-style field box (hexagonal ends) between x1 and x2, centred on y, with a label inside. */
export function field(sch: Schematic, x1: number, x2: number, y: number, h: number, label: string, cls = 'sch-block', textCls = 'sch-value sch-halo'): void {
  const e = Math.min(4, (x2 - x1) / 4);
  const d = `M ${x1} ${y} L ${x1 + e} ${y - h / 2} L ${x2 - e} ${y - h / 2} L ${x2} ${y} L ${x2 - e} ${y + h / 2} L ${x1 + e} ${y + h / 2} Z`;
  sch.shape('path', { d, class: cls });
  if (label) sch.text((x1 + x2) / 2, y + 4, label, textCls);
}

/** Horizontal span with end ticks and a label above it (or below with `above = false`), in the value style. */
export function span(sch: Schematic, x1: number, x2: number, y: number, label: string, tone = '', above = true): void {
  sch.dim([x1, y], [x2, y], '', { tone });
  if (label) sch.text((x1 + x2) / 2, above ? y - 8 : y + 14, label, `sch-value ${tone}`.trim(), 'middle');
}
