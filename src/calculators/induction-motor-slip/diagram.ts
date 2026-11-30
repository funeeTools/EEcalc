/** Per-phase equivalent circuit of the induction motor (IEEE recommended form), drawn from state. */

import type { CalcReport } from '@/core/calc/types';
import { Schematic } from '@/core/schematic/schematic';
import { si } from '@/core/units';
import type { ImState } from './def';
import { RPM, SQ3, abs, operate } from './model';

const W = 460;
const TOP = 70;
const BOT = 186;

export function imCircuit(st: ImState, r: CalcReport): SVGSVGElement {
  const isC = st.mode === 'circuit';
  const d = r.ok ? (r.details as { s: number; n: number; ns: number; vph?: number } | undefined) : undefined;
  const s = d?.s;
  const sv = st.solveFor;
  const sTone = sv === 's' || sv === 'op' ? 'solved' : '';
  const tone = isC ? '' : 'muted';
  const o = (v: string) => (isC ? v : '');
  const sch = new Schematic(W, 246);
  const xs = 34;
  const xm = 222;
  const xr = 404;
  const vph = st.conn === 'wye' ? st.vl / SQ3 : st.vl;
  let i1 = '';
  let i2 = '';
  if (isC && d && s != null && Number.isFinite(s)) {
    const op = operate({ r1: st.r1, x1: st.x1, r2: st.r2, x2: st.x2, xm: st.xm }, vph, d.ns, s, st.pRot);
    i1 = si(abs(op.i1), 'A', 3);
    i2 = si(op.i2, 'A', 3);
  }
  sch.source(xs, TOP, BOT, { kind: 'ac', tone });
  sch.text(xs, TOP - 34, 'V_φ', `sch-label ${tone}`.trim()).text(xs, TOP - 16, isC ? si(vph, 'V', 4) : 'per phase', `sch-value ${tone}`.trim());
  sch.wire([[xs, TOP], [60, TOP]]);
  sch.resistor([60, TOP], [116, TOP], { label: 'R₁', value: o(si(st.r1, 'Ω', 3)), tone });
  sch.inductor([116, TOP], [176, TOP], { label: 'jX₁', value: o(si(st.x1, 'Ω', 3)), tone });
  sch.wire([[176, TOP], [xm, TOP]]).dot(xm, TOP).dot(xm, BOT);
  sch.inductor([xm, TOP], [xm, BOT], { label: 'jXₘ', value: o(si(st.xm, 'Ω', 3)), tone });
  sch.wire([[xm, TOP], [262, TOP]]);
  sch.inductor([262, TOP], [322, TOP], { label: 'jX₂', value: o(si(st.x2, 'Ω', 3)), tone });
  sch.wire([[322, TOP], [xr, TOP]]);
  const r2s = s != null && s !== 0 ? si(st.r2 / s, 'Ω', 3) : s === 0 ? 'open (s = 0)' : '—';
  sch.resistor([xr, TOP], [xr, BOT], { label: 'R₂/s', value: isC ? r2s : 'rotor', tone: isC ? sTone : tone, flip: true });
  sch.wire([[xs, BOT], [xr, BOT]]);
  // currents
  sch.arrow([64, TOP + 18], [104, TOP + 18], { tone });
  sch.text(84, TOP + 34, i1 ? `I₁ ${i1}` : 'I₁', `sch-label ${tone}`.trim());
  sch.arrow([300, TOP + 18], [340, TOP + 18], { tone });
  sch.text(320, TOP + 34, i2 ? `I₂ ${i2}` : 'I₂', `sch-label ${tone}`.trim());
  sch.text(110, BOT - 22, 'stator', 'sch-hint').text(320, BOT - 22, 'rotor (referred)', 'sch-hint');
  // speed line
  const ns = (120 * st.f) / st.p;
  const sTxt = s != null ? `${(s * 100).toFixed(2).replace('-', '−')} %` : '—';
  const nTxt = d ? `${(d.n / RPM).toFixed(1)} rpm` : '—';
  sch.text(W / 2, BOT + 26, `n_s = ${ns.toFixed(1)} rpm  ·  s = ${sTxt}  ·  n = ${nTxt}`, `sch-label ${sTone}`.trim());
  if (!isC) sch.text(W / 2, BOT + 42, 'Nameplate mode: choose the equivalent circuit for values', 'sch-hint');
  return sch.svg();
}
