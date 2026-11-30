/** RTD Temperature — live circuit: excitation (current source or V_S + R_ref) → 2/3/4 leads → RTD in its sensor head, meter across the sensed nodes. */

import type { CalcReport } from '@/core/calc/types';
import { Schematic } from '@/core/schematic/schematic';
import { si } from '@/core/units';
import type { RtdState } from './def';

const ok = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

export function rtdCircuit(s: RtdState, r: CalcReport): SVGSVGElement {
  const warn = (re: RegExp) => r.warnings.some((w) => re.test(w));
  const res = (k: string) => r.results.find((i) => i.key === k);
  const given = s.solveFor === 'temp' ? 'r' : s.solveFor === 'tempFromV' ? 'vMeas' : 'temp';
  const val = (k: 'temp' | 'r' | 'vMeas'): number => (k === given ? s[k] : r.ok ? (res(k)?.value as number) : NaN);
  const tone = (k: 'temp' | 'r' | 'vMeas', hl = false) => (hl ? 'hl' : k !== given ? 'solved' : '');
  const T = val('temp');
  const R = val('r');
  const V = val('vMeas');

  const W = 460;
  const sch = new Schematic(W, 286);
  const xs = 74; // source
  const xm = 172; // meter
  const xl0 = 196; // lead resistors from xl0 to xl1
  const xl1 = 282;
  const xb = 300; // sensor head (left edge, terminals)
  const xr = 360; // RTD
  const yF = 60; // force +
  const yS = 110; // sense + (4-wire)
  const yQ = 180; // sense − (3- and 4-wire)
  const yR = 230; // return
  const rtTop = 90;
  const rtBot = 200;
  const leadHl = warn(/^The leads add/);
  // 3-wire, current excitation: two matched currents (lead 1 and lead 2), meter between leads 1 and 2, so the
  // leads cancel to their mismatch (model: R_x = m·R_L). 3-wire divider: the sense lead joins the RTD top and the
  // meter reads it against ground, so only the return lead stays (model: R_x = R_L).
  const w3c = s.wires === '3' && s.excite === 'current';
  const w3d = s.wires === '3' && s.excite === 'divider';
  const hasS = s.wires === '4' || w3d;
  const hasQ = s.wires === '4' || w3c;
  const leads: number[] = [yF, ...(hasS ? [yS] : []), ...(hasQ ? [yQ] : []), yR];
  const rl = si(s.rLead, 'Ω', 3);
  // leads whose resistance stays in the reading (red when their error exceeds the tolerance)
  const inReading: number[] = s.wires === '2' ? [yF, yR] : w3c ? [yF, yQ] : w3d ? [yR] : [];

  // sensor head
  const name = s.element === 'custom' ? `R₀ ${si(s.r0, 'Ω', 3)}` : s.element.replace('pt', 'Pt');
  sch.box(xb, 30, W - xb - 6, 228, `${name} sensor`);
  sch.thermistor([xr, rtTop], [xr, rtBot], { tag: '', tone: tone('r', warn(/^Self-heating/)) });
  sch.text(xr - 16, (rtTop + rtBot) / 2 + 4, '+t°', 'sch-hint', 'end');
  const lx = xr + 18;
  sch.text(lx, 128, 'R_T', `sch-label ${tone('r', warn(/^Self-heating/))}`.trim(), 'start');
  sch.text(lx, 147, ok(R) ? si(R, 'Ω', 5) : '?', `sch-value ${tone('r')}`.trim(), 'start');
  sch.text(lx, 165, ok(T) ? `${T.toFixed(1).replace('-', '−')} °C` : '?', `sch-label ${tone('temp', warn(/tolerance .* is not specified/))}`.trim(), 'start');
  // head wiring: top leads join the RTD top, bottom leads its bottom
  sch.wire([[xb, yF], [xr, yF], [xr, rtTop]]);
  sch.wire([[xb, yR], [xr, yR], [xr, rtBot]]);
  if (hasS) sch.wire([[xb, yS], [330, yS], [330, 75], [xr, 75]]).dot(xr, 75);
  if (hasQ) sch.wire([[xb, yQ], [330, yQ], [330, 215], [xr, 215]]).dot(xr, 215);

  // leads (one resistor per conductor), from the instrument to the head terminals
  for (const y of leads) {
    sch.resistor([xl0, y], [xl1, y], { label: `R_L ${rl}`, tone: leadHl && inReading.includes(y) ? 'hl' : '', body: 30 });
    sch.wire([[xl1, y], [xb, y]]);
    sch.terminal(xb, y);
  }

  // excitation
  if (s.excite === 'current') {
    sch.circleSym([xs, yF], [xs, yR], '', { label: `I_exc ${si(s.iExc, 'A', 3)}` });
    sch.arrow([xs, (yF + yR) / 2 + 9], [xs, (yF + yR) / 2 - 10], { head: 6 });
    sch.wire([[xs, yF], [xl0, yF]]);
  } else {
    sch.source(xs, yF, yR, { kind: 'dc', label: `V_S ${si(s.vs, 'V', 3)}` });
    sch.resistor([xs, yF], [xm - 20, yF], { label: `R_ref ${si(s.rRef, 'Ω', 3)}`, body: 30 });
    sch.wire([[xm - 20, yF], [xl0, yF]]);
  }
  sch.wire([[xs, yR], [xl0, yR]]);
  sch.wire([[100, yR], [100, yR + 8]]).ground(100, yR + 8);
  if (w3c) {
    // second, matched current source drives lead 2
    sch.circleSym([128, yR], [128, yQ], '', { label: 'I_exc' });
    sch.arrow([128, (yR + yQ) / 2 + 8], [128, (yR + yQ) / 2 - 9], { head: 6 });
    sch.wire([[128, yQ], [xm, yQ]]);
  }

  // meter across the sensed nodes
  const [ma, mb] = s.wires === '2' ? [yF, yR] : w3c ? [yF, yQ] : w3d ? [yS, yR] : [yS, yQ];
  if (hasS) sch.wire([[xm, yS], [xl0, yS]]);
  if (hasQ) sch.wire([[xm, yQ], [xl0, yQ]]);
  sch.circleSym([xm, ma], [xm, mb], 'V', { tone: tone('vMeas') });
  sch.dot(xm, ma).dot(xm, mb);
  const my = (ma + mb) / 2;
  sch.text(xm + 20, my - 14, 'V_m', `sch-label ${tone('vMeas')}`.trim(), 'start');
  sch.text(xm + 20, my + 2, ok(V) ? si(V, 'V', 4) : '?', `sch-value ${tone('vMeas')}`.trim(), 'start');

  const hint =
    s.wires === '4' ? '4-wire: no current in the sense leads, so they drop out'
      : s.wires === '2' ? `2-wire: both leads (${si(2 * s.rLead, 'Ω', 3)}) add to R_T`
        : w3c ? `3-wire, two matched currents: only the ${s.mismatch} % lead mismatch remains` : '3-wire divider: sense lead at the top, the return lead remains';
  sch.text(W / 2, 274, hint, 'sch-hint');
  return sch.svg();
}
