/** Steinmetz connection drawing: motor windings (Δ or Y) on a single-phase supply, run and start capacitors. */

import type { CalcReport } from '@/core/calc/types';
import { type Pt, Schematic } from '@/core/schematic/schematic';
import { si } from '@/core/units';
import type { StState } from './def';

const W = 460;

export function stDiagram(st: StState, r: CalcReport): SVGSVGElement {
  const d = r.ok ? (r.details as { c: number; op?: { v23: number; v31: number; vuf: number; wind: number[] }; rated?: { iW: number } } | undefined) : undefined;
  const isC = st.mode === 'circuit';
  const c = d?.c ?? st.c;
  const cTone = st.solveFor === 'c' ? 'solved' : '';
  const s = new Schematic(W, 274);
  const t1: Pt = [170, 74];
  const t2: Pt = [170, 204];
  const t3: Pt = [276, 139];
  // supply
  s.source(40, t1[1], t2[1], { kind: 'ac', tone: 'muted' });
  s.text(40, t1[1] - 46, 'V', 'sch-label').text(40, t1[1] - 32, si(st.vS, 'V', 3), 'sch-value').text(40, t1[1] - 18, si(st.f, 'Hz', 3), 'sch-value');
  s.wire([[40, t1[1]], t1]).wire([[40, t2[1]], t2]);
  s.text(76, t1[1] - 6, 'L1', 'sch-hint', 'start').text(76, t2[1] - 6, 'L2 / N', 'sch-hint', 'start');
  // windings
  const wTone = (k: number) => (d?.op && d.rated && d.op.wind[k] > d.rated.iW * 1.0001 ? 'hl' : '');
  if (st.conn === 'delta') {
    s.inductor(t1, t2, { tone: wTone(0) });
    s.inductor(t2, t3, { tone: wTone(1) });
    s.inductor(t3, t1, { tone: wTone(2) });
  } else {
    const n: Pt = [208, 139];
    s.inductor(t1, n, { tone: wTone(0) }).inductor(t2, n, { tone: wTone(1) }).inductor(t3, n, { tone: wTone(2) });
    s.dot(n[0], n[1]);
  }
  s.text(222, 216, st.conn === 'delta' ? 'Δ winding' : 'Y winding', 'sch-hint', 'start');
  for (const p of [t1, t2, t3]) s.dot(p[0], p[1]);
  s.text(t1[0] - 8, t1[1] + 18, 'U1', 'sch-label', 'end').text(t2[0] - 8, t2[1] - 8, 'V1', 'sch-label', 'end').text(t3[0] + 4, t3[1] + 24, 'W1', 'sch-label', 'start');
  // run capacitor W1 → U1 (via the top rail), start capacitor with its switch in parallel
  const xr = 336;
  const xs = 410;
  const yTop = 36;
  s.wire([t3, [xr, t3[1]]]).wire([[xr, yTop], [t1[0], yTop], t1]);
  s.capacitor([xr, t3[1]], [xr, yTop], { tone: cTone });
  s.text(xr - 20, 82, 'C_run', `sch-label ${cTone}`.trim(), 'end').text(xr - 20, 102, d || st.solveFor !== 'c' ? si(c, 'F', 3) : '—', `sch-value ${cTone}`.trim(), 'end');
  s.dot(xr, t3[1]).dot(xr, yTop);
  s.wire([[xr, t3[1]], [xs, t3[1]]]).wire([[xr, yTop], [xs, yTop]]);
  const cs = isC ? st.cStart : 2 * c;
  s.switch([xs, t3[1]], [xs, 104], { closed: false });
  s.capacitor([xs, 104], [xs, yTop], {});
  s.text(xs - 18, 54, 'C_start', 'sch-label', 'end').text(xs - 18, 70, isC ? si(cs, 'F', 3) : `≤ ${si(cs, 'F', 3)}`, 'sch-value', 'end');
  s.text(xs, t3[1] + 18, 'run-up only', 'sch-hint');
  // bottom line
  let line = '';
  if (isC && d?.op) line = `V₂₃ ${si(d.op.v23, 'V', 3)}   V₃₁ ${si(d.op.v31, 'V', 3)}   unbalance ${(100 * d.op.vuf).toFixed(1)} %`;
  else if (!isC) line = `P_N ${si(st.pN, 'W', 3)} → C_run ≈ 70 µF/kW at 230 V`;
  if (line) s.text(W / 2, 250, line, 'sch-value');
  s.text(W / 2, 266, 'Capacitor to the other supply line reverses the rotation', 'sch-hint');
  return s.svg();
}
