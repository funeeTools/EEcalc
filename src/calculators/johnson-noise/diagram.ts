/** Johnson noise — each noisy resistor as a noiseless R with its noise source e_n, driving the chosen load. */

import type { CalcReport } from '@/core/calc/types';
import { Schematic } from '@/core/schematic/schematic';
import { si } from '@/core/units';
import type { JnState } from './def';
import { K_B, johnson, type JnResult } from './model';

const W = 460;
const YT = 100; // top rail
const YB = 204; // bottom rail
const XO = 340; // output node

export function jnDiagram(st: JnState, r: CalcReport): SVGSVGElement {
  let d = r.ok ? (r.details as JnResult | undefined) : undefined;
  if (!d) {
    try {
      d = johnson({ net: st.net, r1: st.r1, r2: st.r2, t: st.t, b: st.b, load: st.load, c: st.c });
    } catch {
      d = undefined;
    }
  }
  const s = new Schematic(W, 262);
  const rTone = st.solveFor === 'r1' ? 'solved' : '';
  const tTone = st.solveFor === 't' ? 'solved' : '';
  const e = (rv: number) => si(Math.sqrt(4 * K_B * st.t * rv), 'V/√Hz', 3);
  const two = st.net !== 'single';
  const pairs: { r: number; tag: string; tone: string }[] = [{ r: st.r1, tag: two ? '₁' : '', tone: rTone }];
  if (two) pairs.push({ r: st.r2, tag: '₂', tone: '' });

  if (st.net === 'parallel') {
    const xs = [120, 240];
    s.box(34, 24, 262, 204, '', 'muted');
    pairs.forEach((p, i) => {
      const x = xs[i];
      s.resistor([x, YT], [x, (YT + YB) / 2 - 2], { label: `R${p.tag}`, value: si(p.r, 'Ω', 3), tone: p.tone, flip: true });
      s.sourceBetween([x, (YT + YB) / 2 - 2], [x, YB], { kind: 'ac', label: `eₙ${p.tag}`, value: e(p.r) });
      s.dot(x, YT).dot(x, YB);
    });
    s.wire([[xs[0], YT], [XO, YT]]).wire([[xs[0], YB], [XO, YB]]);
  } else {
    const step = two ? 62 : 78;
    let x = 52;
    s.box(34, 24, two ? 262 : 192, 110, '', 'muted');
    s.wire([[x, YT], [x, YB], [XO, YB]]);
    pairs.forEach((p) => {
      s.sourceBetween([x, YT], [x + step, YT], { kind: 'ac', label: `eₙ${p.tag}`, value: e(p.r) });
      s.resistor([x + step, YT], [x + 2 * step, YT], { label: `R${p.tag}`, value: si(p.r, 'Ω', 3), tone: p.tone });
      x += 2 * step;
    });
    s.wire([[x, YT], [XO, YT]]);
  }
  s.text(40, 38, `Noisy resistor${two ? 's' : ''} at T = ${+st.t.toPrecision(4)} K`, `sch-caption ${tTone}`.trim(), 'start');

  // load
  const solvedOut = st.solveFor === 'vn' ? 'solved' : '';
  if (st.load === 'open') {
    s.terminal(XO, YT).terminal(XO, YB);
    s.arrow([XO + 14, YB - 6], [XO + 14, YT + 6], { tone: solvedOut });
    s.text(XO + 22, (YT + YB) / 2 - 4, 'v_n', `sch-label ${solvedOut}`.trim(), 'start');
    s.text(XO + 22, (YT + YB) / 2 + 10, 'open', 'sch-hint', 'start');
  } else if (st.load === 'matched') {
    s.dot(XO, YT).dot(XO, YB);
    s.resistor([XO, YT], [XO, YB], { label: d ? `R_L = ${si(d.req, 'Ω', 3)}` : 'R_L = R', tone: 'muted' });
  } else {
    s.dot(XO, YT).dot(XO, YB);
    s.capacitor([XO, YT], [XO, YB], { label: 'C', value: si(st.c, 'F', 3), tone: st.solveFor === 'c' ? 'solved' : '' });
  }
  if (d) {
    const bTone = st.solveFor === 'b' ? 'solved' : '';
    s.text(12, 248, `v_n ${si(d.vOut, 'V', 3)} rms in B = ${si(st.b, 'Hz', 3)}`, `sch-label ${solvedOut || bTone}`.trim(), 'start');
    s.text(W - 12, 248, st.load === 'cap' ? `kT/C ${si(d.vKtc!, 'V', 3)} rms` : `P_av ${(10 * Math.log10(d.pAvailQ / 1e-3)).toFixed(1).replace('-', '−')} dBm`, 'sch-value', 'end');
  } else s.text(W - 12, 248, 'No solution: see Notes', 'sch-caption hl', 'end');
  return s.svg();
}
