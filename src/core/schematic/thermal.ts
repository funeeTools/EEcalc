/**
 * Thermal circuits, drawn the same way on every page (style guide §7a, user decision 2026-11-28):
 *
 *   ┌ Thermal circuit ─────────┐   shaded, dashed frame (Schematic.thermalBox)
 *   │  T_A      ═══  ambient   │   ambient air at the top
 *   │  40 °C     ⌇   θ_SA      │   thermal resistances stacked upward,
 *   │  T_C       ⌇   θ_JC      │   node temperatures left of the column,
 *   │  T_J       ↑             │   resistor names and values right of it
 *   │        [ P 10 W ]        │   the heat source at the bottom
 *   └──────────────────────────┘
 *
 * Heat flows from the bottom to the top. In a drawing that also has an electrical part, the frame goes
 * on the right; route the heat from the dissipating part to `sourceIn` with a dashed arrow.
 */

import { type Pt, Schematic } from './schematic';

/** One thermal resistance, from one node up to the next */
export interface ThermalStep {
  /** Name, e.g. "θ_JC" or "R_θJA" */
  label: string;
  /** Lines under the name: the value, then any note */
  value?: string | string[];
  tone?: string;
}

/** A node (temperature) of the ladder */
export interface ThermalNode {
  /** e.g. "T_J"; may be empty for an intermediate node */
  name?: string;
  /** e.g. "125.0 °C" */
  temp: string;
  tone?: string;
  /** Optional third line under the temperature ("target", "> T_J,max 125 °C") */
  note?: string;
  noteTone?: string;
}

export interface ThermalLadderOpts {
  /** The frame */
  x: number;
  y: number;
  w: number;
  h: number;
  /** The heat source at the bottom, e.g. { label: 'P_D', value: '855 mW' } */
  source: { label: string; value?: string; tone?: string };
  /** Resistors from the junction (bottom) up to the ambient (top) */
  steps: ThermalStep[];
  /** Node labels from the junction up: steps.length + 1 entries, the last one is the ambient */
  nodes: ThermalNode[];
  /** Short text at the frame's top right, e.g. "T_J,max 125 °C" */
  hint?: string;
  /** Column position as a fraction of the width (default 0.42) */
  column?: number;
  /** Dashed "heat" arrow along the right edge (only when the frame is wide enough for it) */
  heatArrow?: boolean;
}

/** Draws the ladder; returns where a heat-flow arrow from the electrical part should end. */
export function thermalLadder(s: Schematic, o: ThermalLadderOpts): { sourceIn: Pt; column: number } {
  s.thermalBox(o.x, o.y, o.w, o.h);
  if (o.hint) s.text(o.x + o.w - 8, o.y + 14, o.hint, 'sch-hint', 'end');
  const cx = Math.round(o.x + o.w * (o.column ?? 0.42));
  const yAmb = o.y + 44;
  const srcH = 26;
  const ySrc = o.y + o.h - 10 - srcH;
  const yJ = ySrc - 16;
  const n = Math.max(1, o.steps.length);
  const pitch = (yJ - yAmb) / n;

  // ambient air: a rail at the top
  s.shape('line', { x1: cx - 10, y1: yAmb, x2: cx + 24, y2: yAmb, class: 'sch-rail' });
  s.text(cx + 30, yAmb + 4, 'ambient air', 'sch-hint', 'start');

  // resistors, junction (bottom) to ambient (top)
  o.steps.forEach((st, i) => {
    const y1 = yJ - i * pitch;
    const y2 = yJ - (i + 1) * pitch;
    s.resistor([cx, y1], [cx, y2], { label: st.label, value: st.value, tone: st.tone, body: Math.min(32, pitch - 16) });
  });

  // node temperatures, left of the column (two lines: name, temperature [, note])
  o.nodes.forEach((nd, i) => {
    const y = i < o.nodes.length - 1 ? yJ - i * pitch : yAmb;
    if (i < o.nodes.length - 1) s.dot(cx, y, nd.tone === 'muted' ? 'muted' : '');
    const lines: [string, string][] = [];
    if (nd.name) lines.push([nd.name, `sch-label ${nd.tone ?? ''}`.trim()]);
    lines.push([nd.temp, `sch-value ${nd.tone ?? ''}`.trim()]);
    if (nd.note) lines.push([nd.note, nd.noteTone ? `sch-value ${nd.noteTone}` : 'sch-hint']);
    let ty = y + 4 - ((lines.length - 1) * 13) / 2;
    for (const [t, cls] of lines) {
      s.text(cx - 16, ty, t, cls, 'end');
      ty += 13;
    }
  });

  // heat source at the bottom, feeding the junction
  const bw = Math.min(o.w - 24, 112);
  const src = o.source;
  s.block(cx - bw / 2, ySrc, bw, srcH, { label: src.value ? `${src.label} ${src.value}` : src.label, tone: src.tone });
  s.arrow([cx, ySrc], [cx, yJ + 2], { tone: src.tone });

  if (o.heatArrow) {
    const xh = o.x + o.w - 16;
    s.arrow([xh, yJ], [xh, yAmb + 6], { dashed: true });
    s.text(xh, yJ + 14, 'heat', 'sch-hint');
  }
  return { sourceIn: [cx - bw / 2, ySrc + srcH / 2], column: cx };
}
