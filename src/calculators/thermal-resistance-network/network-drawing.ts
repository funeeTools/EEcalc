/**
 * A thermal circuit with parallel paths, drawn in the house style of `thermalLadder()` (style guide §7a): shaded
 * "Thermal circuit" frame, heat source at the bottom, ambient air rail at the top, node temperatures left of
 * the first column, resistor names and values right of each column.
 *
 *   ┌ Thermal circuit ───────────────────────┐
 *   │ T_A ══════╤══════════════╤══ ambient air│
 *   │           ⌇ θ_SA         ⌇ θ_board      │   parallel paths from the split node to the air
 *   │ T_C       ⌇ θ_JC         │              │
 *   │ T_J ──────●──────────────┘              │   shared resistors from the junction to the split node
 *   │        [ P 10 W ]                       │
 *   └─────────────────────────────────────────┘
 *
 * One path (no branching) is drawn by the shared `thermalLadder()` itself, so a plain series stack looks exactly
 * like every other page. This file is a local extension for parallel paths; it does not change the core.
 */

import { Schematic } from '@/core/schematic/schematic';
import { type ThermalNode, type ThermalStep, thermalLadder } from '@/core/schematic/thermal';

export interface NetBranch {
  /** Short caption above the column ("path A", "heatsink") */
  title?: string;
  /** Resistors from the split node (bottom) up to the ambient (top) */
  steps: ThermalStep[];
  /** Intermediate nodes between the steps, bottom up: steps.length − 1 entries */
  nodes: ThermalNode[];
  tone?: string;
}

export interface NetOpts {
  x: number;
  y: number;
  w: number;
  h: number;
  source: { label: string; value?: string; tone?: string };
  /** Resistors from the junction up to the split node */
  shared: ThermalStep[];
  /** Junction, the nodes between shared resistors, and the split node: shared.length + 1 entries */
  sharedNodes: ThermalNode[];
  branches: NetBranch[];
  ambient: ThermalNode;
  hint?: string;
  /** Column of a single-path ladder, as a fraction of the width */
  column?: number;
}

const LH = 13;

/** Height a network needs so that every resistor keeps a readable pitch. */
export function networkHeight(nShared: number, branchSteps: number[], pitch = 64): number {
  const rows = nShared + Math.max(0, ...branchSteps);
  return 44 + Math.max(1, rows) * pitch + 16 + 26 + 14;
}

export function thermalNetwork(s: Schematic, o: NetOpts): void {
  const live = o.branches.filter((b) => b.steps.length > 0);
  if (live.length <= 1) {
    const b = live[0];
    const steps = [...o.shared, ...(b?.steps ?? [])];
    const nodes = b ? [...o.sharedNodes, ...b.nodes, o.ambient] : [...o.sharedNodes.slice(0, -1), o.ambient];
    thermalLadder(s, { x: o.x, y: o.y, w: o.w, h: o.h, source: o.source, steps, nodes, hint: o.hint, column: o.column ?? 0.36, heatArrow: false });
    return;
  }

  s.thermalBox(o.x, o.y, o.w, o.h);
  if (o.hint) s.text(o.x + o.w - 8, o.y + 14, o.hint, 'sch-hint', 'end');
  const nb = live.length;
  const c0 = Math.round(o.x + 76);
  const pitchX = Math.min(190, (o.w - 76 - 112) / (nb - 1));
  const cols = live.map((_, k) => Math.round(c0 + k * pitchX));
  const yAmb = o.y + 44;
  const srcH = 26;
  const ySrc = o.y + o.h - 10 - srcH;
  const yJ = ySrc - 16;
  const nS = o.shared.length;
  const maxB = Math.max(...live.map((b) => b.steps.length));
  const rowPitch = (yJ - yAmb) / (nS + maxB);
  const ySplit = yJ - nS * rowPitch;
  const body = (p: number) => Math.max(14, Math.min(32, p - 26));

  // ambient rail across every column
  const last = cols[cols.length - 1];
  s.shape('line', { x1: c0 - 10, y1: yAmb, x2: last + 24, y2: yAmb, class: 'sch-rail' });
  s.text(last + 30, yAmb + 4, 'ambient air', 'sch-hint', 'start');

  // shared resistors on the first column
  o.shared.forEach((st, i) => {
    s.resistor([c0, yJ - i * rowPitch], [c0, yJ - (i + 1) * rowPitch], { label: st.label, value: st.value, tone: st.tone, body: body(rowPitch) });
  });
  // the split: a bus from the first column to the last
  s.wire([[c0, ySplit], [last, ySplit]]);

  live.forEach((b, k) => {
    const c = cols[k];
    const p = (ySplit - yAmb) / b.steps.length;
    b.steps.forEach((st, i) => {
      s.resistor([c, ySplit - i * p], [c, ySplit - (i + 1) * p], { label: st.label, value: st.value, tone: st.tone ?? b.tone, body: body(p) });
    });
    if (k > 0) s.dot(c, ySplit);
    if (b.title) s.text(c + 8, yAmb - 10, b.title, `sch-hint ${b.tone ?? ''}`.trim(), 'start');
    b.nodes.forEach((nd, i) => {
      const y = ySplit - (i + 1) * p;
      s.dot(c, y, nd.tone === 'muted' ? 'muted' : '');
      if (k === 0) leftLabel(s, c, y, nd);
      else s.text(c + 8, y + 4, `${nd.name ? `${nd.name} ` : ''}${nd.temp}`, `sch-value ${nd.tone ?? ''}`.trim(), 'start');
    });
  });

  // shared nodes (junction … split) and the ambient, left of the first column
  o.sharedNodes.forEach((nd, i) => {
    const y = yJ - i * rowPitch;
    s.dot(c0, y, nd.tone === 'muted' ? 'muted' : '');
    leftLabel(s, c0, y, nd);
  });
  leftLabel(s, c0, yAmb, o.ambient);

  // heat source at the bottom, feeding the junction
  const bw = Math.min(o.w - 24, 112);
  s.block(c0 - bw / 2, ySrc, bw, srcH, { label: o.source.value ? `${o.source.label} ${o.source.value}` : o.source.label, tone: o.source.tone });
  s.arrow([c0, ySrc], [c0, yJ + 2], { tone: o.source.tone });
}

function leftLabel(s: Schematic, cx: number, y: number, nd: ThermalNode): void {
  const lines: [string, string][] = [];
  if (nd.name) lines.push([nd.name, `sch-label ${nd.tone ?? ''}`.trim()]);
  lines.push([nd.temp, `sch-value ${nd.tone ?? ''}`.trim()]);
  if (nd.note) lines.push([nd.note, nd.noteTone ? `sch-value ${nd.noteTone}` : 'sch-hint']);
  let ty = y + 4 - ((lines.length - 1) * LH) / 2;
  for (const [t, cls] of lines) {
    s.text(cx - 16, ty, t, cls, 'end');
    ty += LH;
  }
}

export { Schematic };
