/** Heatsink Selection — page module: definition + theory + a Diagram (thermal chain with the heatsink block and its fin cross-section). */

import type { CalcModule } from '@/core/calc/page';
import type { CalcReport } from '@/core/calc/types';
import { Schematic } from '@/core/schematic/schematic';
import { thermalLadder } from '@/core/schematic/thermal';
import { si } from '@/core/units';
import { def, type HeatsinkSelState } from './def';
import { theory } from './theory';

const cw = (x: number) => `${Math.abs(x) >= 1000 ? Math.round(x) : x.toPrecision(3)} °C/W`;
const degC = (t: number) => `${t.toFixed(0)} °C`;

function diagram(st: HeatsinkSelState, r: CalcReport): SVGSVGElement {
  const d = r.ok ? (r.details as { tSink: number; tCase: number; theta: number; req: number; solved: { len: number; p: number; tj: number; n: number } } | undefined) : undefined;
  const p = d?.solved.p ?? st.p;
  const len = d?.solved.len ?? st.len;
  const n = Math.max(2, Math.round(d?.solved.n ?? st.n));
  const tj = d?.solved.tj ?? st.tj;
  const fails = d != null && d.req > 0 && d.theta > d.req * (1 + 1e-9);
  const s = new Schematic(460, 300);

  // ── thermal circuit on the right: P at the bottom, up through θJC, θCS and the heatsink's θSA to the air
  const pTone = st.solveFor === 'p' ? 'solved' : '';
  const hsTone = fails ? 'hl' : 'solved';
  thermalLadder(s, {
    x: 294,
    y: 4,
    w: 162,
    h: 292,
    source: { label: 'P', value: r.ok || st.solveFor !== 'p' ? si(p, 'W', 3) : '—', tone: pTone },
    steps: [
      { label: 'θ_JC', value: cw(st.thetaJC) },
      { label: 'θ_CS', value: cw(st.thetaCS) },
      { label: 'θ_SA', value: [d ? cw(d.theta) : '—', ...(d && d.req > 0 ? [`need ≤ ${cw(d.req)}`] : [])], tone: hsTone },
    ],
    nodes: [
      { name: 'T_J', temp: r.ok || st.solveFor !== 'tj' ? degC(tj) : '—', tone: st.solveFor === 'tj' ? (r.status?.text === 'TOO HOT' ? 'hl' : 'solved') : '' },
      { name: 'T_C', temp: d ? degC(d.tCase) : '—' },
      { name: 'T_S', temp: d ? degC(d.tSink) : '—' },
      { name: 'T_A', temp: degC(st.ta) },
    ],
    column: 0.4,
  });

  // ── cross-section of the fins (looking along the air flow), roughly to scale
  const x0 = 66;
  const wPx = 150;
  const yBase = 250;
  const sc = wPx / st.w;
  const hPx = Math.min(Math.max(st.h * sc, 24), 110);
  const tbPx = Math.min(Math.max(st.tb * sc, 4), 18);
  const finPx = Math.max(st.t * sc, 1.2);
  const gap = n > 1 ? (wPx - n * finPx) / (n - 1) : 0;
  s.shape('rect', { x: x0, y: yBase - tbPx, width: wPx, height: tbPx, class: `xs-cu ${fails ? 'sch-fill-hl' : ''}`.trim() });
  if (gap > 0) for (let i = 0; i < n; i++) s.shape('rect', { x: x0 + i * (finPx + gap), y: yBase - tbPx - hPx, width: finPx, height: hPx, class: 'xs-cu' });
  s.dim([x0, yBase + 12], [x0 + wPx, yBase + 12], `W ${si(st.w, 'm', 3)} · ${n} fins${st.nMode === 'opt' ? ' (best)' : ''}`, { off: -14 });
  s.dim([x0 + wPx + 14, yBase - tbPx - hPx], [x0 + wPx + 14, yBase - tbPx], `H ${si(st.h, 'm', 3)}`, { off: -8, anchor: 'start' });
  const lTone = st.solveFor === 'len' ? 'solved' : '';
  s.text(x0 - 8, yBase - tbPx - hPx / 2, `L ${r.ok || st.solveFor !== 'len' ? si(len, 'm', 3) : '—'}`, `sch-label ${lTone}`.trim(), 'end');
  s.text(x0 - 8, yBase - tbPx - hPx / 2 + 13, 'into page', 'sch-hint', 'end');
  s.text(x0 + wPx / 2, yBase - tbPx - hPx - 10, st.mode === 'natural' ? 'air rises along L (fins vertical)' : `air ${st.v} m/s along L`, 'sch-hint');
  return s.svg();
}

const mod: CalcModule = {
  def,
  theory,
  diagram: { title: 'Diagram', draw: (s: HeatsinkSelState, r) => diagram(s, r) },
};

export default mod;
