/**
 * The circuit (Circuit tab), redrawn from state: the source on the left (voltage, current, or voltage source with
 * R_s; open terminals when nothing drives it), then
 *   series    a loop with up to 4 parts along the top, the rest back along the bottom (right to left)
 *   parallel  horizontal rungs between two rails; each rung’s name, value and current on its right
 * Solved part green, a part beyond a 2512 chip red.
 */

import type { CalcReport } from '@/core/calc/types';
import { type Pt, Schematic } from '@/core/schematic/schematic';
import { si } from '@/core/units';
import type { RnState } from './def';

const SUB = '₀₁₂₃₄₅₆₇₈₉';
const rName = (j: number) => `R${String(j + 1).split('').map((c) => SUB[+c]).join('')}`;
const fR = (r: number) => (Number.isFinite(r) ? si(r, 'Ω', 4) : '—');

interface Details {
  j: number;
  rs: number[];
  op: { v: number[]; i: number[]; p: number[]; iTot: number; vNet: number };
  chips: (string | null)[];
  sv: string;
}

function drawSource(s: Schematic, st: RnState, x: number, yT: number, yB: number, d: Details | undefined): void {
  if (st.drive === 'v' || st.drive === 'vs') {
    s.source(x, yT, yB, { kind: 'dc', label: st.drive === 'vs' ? 'V_s' : 'V', value: si(st.v, 'V', 3) });
  } else if (st.drive === 'i') {
    const cy = (yT + yB) / 2;
    s.circleSym([x, yB], [x, yT], '', { label: 'I', value: si(st.i, 'A', 3), flip: true });
    s.arrow([x, cy + 9], [x, cy - 10], { head: 6 });
    if (d) s.text(x, yB + 16, `needs ${si(Math.abs(d.op.vNet), 'V', 3)}`, 'sch-hint');
  } else {
    s.wire([[x, yT], [x + 14, yT]]).wire([[x, yB], [x + 14, yB]]);
    s.terminal(x, yT).terminal(x, yB);
    s.text(x - 8, (yT + yB) / 2 + 4, 'R_eq', 'sch-label', 'end');
  }
}

export function circuit(st: RnState, r: CalcReport): SVGSVGElement {
  const d = r.ok ? (r.details as Details | undefined) : undefined;
  const parts = Array.isArray(st.parts) ? st.parts : [];
  const n = parts.length;
  const solvedIdx = d && d.sv !== 'req' ? d.j : st.solveFor !== 'req' ? parts.findIndex((p) => p.id === st.k) : -1;
  const rOf = (i: number) => (d ? d.rs[i] : parts[i]?.r);
  // over power (beyond a 2512) wins over the solved tone; a solved part that is too hot says "solved" in its label
  const hot = (i: number) => !!d && st.drive !== 'none' && d.chips[i] == null && d.op.p[i] > 0;
  const tone = (i: number) => (hot(i) ? 'hl' : i === solvedIdx ? 'solved' : '');
  const tag = (i: number) => (hot(i) && i === solvedIdx ? ' (solved)' : '');
  const reqTxt = r.results.find((x) => x.key === 'req');
  const head = `R_eq = ${reqTxt ? reqTxt.display : '—'}`;
  const W = 440;

  if (st.conn === 'parallel') {
    const P = 42;
    const y0 = st.drive === 'vs' ? 66 : 56;
    const ys = parts.map((_, i) => y0 + i * P);
    const yLast = ys[ys.length - 1] ?? y0;
    const yB = Math.max(yLast + 34, y0 + 90);
    const H = yB + (st.drive === 'i' ? 30 : 16);
    const s = new Schematic(W, H);
    s.text(8, 18, head, 'sch-hint', 'start');
    const xS = 74;
    const xL = 190;
    const xR = 296;
    drawSource(s, st, xS, y0, yB, d);
    if (st.drive === 'vs') s.resistor([xS, y0], [xL, y0], { label: 'R_s', value: fR(st.rs), tone: 'muted' });
    else s.wire([[xS + (st.drive === 'none' ? 14 : 0), y0], [xL, y0]]);
    s.wire([[xL, y0], [xL, yLast]]).wire([[xR, y0], [xR, yB], [xS + (st.drive === 'none' ? 14 : 0), yB]]);
    ys.forEach((y, i) => {
      const t = tone(i);
      s.resistor([xL, y], [xR, y], { tone: t, body: 34 });
      if (i > 0) s.dot(xL, y);
      if (i < n - 1) s.dot(xR, y);
      s.text(xR + 10, y - 2, `${rName(i)} ${fR(rOf(i))}${tag(i)}`, `sch-label ${t}`.trim(), 'start');
      if (d && st.drive !== 'none') s.text(xR + 10, y + 11, `${si(d.op.i[i], 'A', 3)} · ${si(d.op.p[i], 'W', 3)}`, `sch-value ${t}`.trim(), 'start');
    });
    return s.svg();
  }

  // series: top row left → right, bottom row right → left
  const top = Math.min(n, 4);
  const bot = n - top;
  const yT = 74;
  const yB = 190;
  const H = bot > 0 ? 262 : 222;
  const s = new Schematic(W, H);
  s.text(8, 18, head, 'sch-hint', 'start');
  const xS = 64;
  const x0 = 104;
  const x1 = 424;
  const few = n <= 3;
  const lines = (i: number): string[] => {
    const v = [fR(rOf(i))];
    if (d && st.drive !== 'none') v.push(few ? `${si(d.op.v[i], 'V', 3)} · ${si(d.op.p[i], 'W', 3)}` : si(d.op.v[i], 'V', 3));
    return v;
  };
  if (st.drive === 'vs') {
    // the source and its R_s share the left side
    drawSource(s, st, xS, yT, (yT + yB) / 2 + 4, d);
    s.resistor([xS, (yT + yB) / 2 + 4], [xS, yB], { label: 'R_s', value: fR(st.rs), tone: 'muted' });
  } else drawSource(s, st, xS, yT, yB, d);
  const xa = xS + (st.drive === 'none' ? 14 : 0);
  s.wire([[xa, yT], [x0, yT]]);
  const slot = (x1 - x0) / top;
  for (let k = 0; k < top; k++) {
    const a: Pt = [x0 + k * slot, yT];
    const b: Pt = [x0 + (k + 1) * slot, yT];
    s.resistor(a, b, { label: rName(k) + tag(k), value: lines(k), tone: tone(k), body: Math.min(36, slot - 22) });
  }
  if (bot > 0) {
    const slotB = (x1 - x0) / bot;
    s.wire([[x1, yT], [x1, yB]]);
    for (let k = 0; k < bot; k++) {
      const i = top + k;
      const a: Pt = [x1 - k * slotB, yB];
      const b: Pt = [x1 - (k + 1) * slotB, yB];
      // labels below the bottom row, set clear of the zigzag (the flipped part label sits too close)
      s.resistor(a, b, { tone: tone(i), body: Math.min(36, slotB - 22) });
      const cx = (a[0] + b[0]) / 2;
      [rName(i) + tag(i), ...lines(i)].forEach((t, q) => s.text(cx, yB + 28 + 13 * q, t, `${q === 0 ? 'sch-label' : 'sch-value'} ${tone(i)}`.trim()));
    }
    s.wire([[x0, yB], [xa, yB]]);
  } else s.wire([[x1, yT], [x1, yB], [xa, yB]]);
  if (d && st.drive !== 'none') s.text((x0 + x1) / 2, bot > 0 ? (yT + yB) / 2 + 4 : yB - 10, `I = ${si(d.op.iTot, 'A', 3)} through every part`, 'sch-hint');
  return s.svg();
}
