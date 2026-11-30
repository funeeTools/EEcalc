/** Rotary phase converter: single-phase supply on L1–L2, idler generating L3, balancing capacitors and the load. */

import type { CalcReport } from '@/core/calc/types';
import { Schematic } from '@/core/schematic/schematic';
import { si } from '@/core/units';
import { HP } from '@/calculators/induction-motor-slip/def';
import type { RpcState } from './def';

const W = 460;
const Y1 = 54;
const Y3 = 104;
const Y2 = 154;

export function rpcDiagram(st: RpcState, r: CalcReport): SVGSVGElement {
  const d = r.ok ? (r.details as { idler: number; largest: number; leg?: { v23: number; v31: number; vuf: number; c13: number } } | undefined) : undefined;
  const s = new Schematic(W, 262);
  const hp = (w: number) => `${(w / HP).toFixed(w / HP < 10 ? 2 : 1)} hp`;
  // supply across L1–L2
  s.source(30, Y1, Y2, { kind: 'ac', tone: 'muted' });
  s.text(8, Y1 - 24, 'single phase', 'sch-hint', 'start').text(30, Y2 + 22, st.leg ? si(st.v, 'V', 3) : '', 'sch-value');
  s.wire([[30, Y1], [440, Y1]]).wire([[30, Y2], [440, Y2]]).wire([[128, Y3], [440, Y3]]);
  s.text(440, Y1 - 5, 'L1', 'sch-label', 'end').text(440, Y2 - 5, 'L2', 'sch-label', 'end').text(440, Y3 - 5, 'L3 generated', 'sch-label', 'end');
  // idler
  const xi = 128;
  const yc = 214;
  const idTone = st.solveFor === 'idler' ? 'solved' : r.results.find((x) => x.key === 'idlerCheck')?.tone === 'fail' ? 'hl' : '';
  s.shape('circle', { cx: xi, cy: yc, r: 22, class: `sch-body ${idTone}`.trim(), fill: 'var(--sch-fill)' });
  s.text(xi, yc + 5, 'M', `sch-sym ${idTone}`.trim());
  s.wire([[xi - 12, yc - 18], [xi - 12, Y1]]).wire([[xi, yc - 22], [xi, Y3]]).wire([[xi + 12, yc - 18], [xi + 12, Y2]]);
  s.dot(xi - 12, Y1).dot(xi + 12, Y2);
  s.text(xi - 30, yc - 4, 'idler', 'sch-label', 'end').text(xi - 30, yc + 10, d ? hp(d.idler) : '—', `sch-value ${idTone}`.trim(), 'end');
  // balancing capacitors
  const cTone = st.solveFor === 'c13' ? 'solved' : '';
  const c13 = d?.leg?.c13 ?? st.c13;
  s.capacitor([236, Y1], [236, Y3], { label: 'C₁₃', value: st.leg ? si(c13, 'F', 3) : '', tone: cTone });
  s.dot(236, Y1).dot(236, Y3);
  if (st.leg && st.c23 > 0) {
    s.capacitor([236, Y3], [236, Y2], { label: 'C₂₃', value: st.leg ? si(st.c23, 'F', 3) : '' });
    s.dot(236, Y2);
  }
  // load motor
  const xl = 360;
  const lTone = st.solveFor === 'largest' ? 'solved' : '';
  s.shape('circle', { cx: xl, cy: yc, r: 22, class: `sch-body ${lTone}`.trim(), fill: 'var(--sch-fill)' });
  s.text(xl, yc + 5, 'M', `sch-sym ${lTone}`.trim());
  s.wire([[xl - 12, yc - 18], [xl - 12, Y1]]).wire([[xl, yc - 22], [xl, Y3]]).wire([[xl + 12, yc - 18], [xl + 12, Y2]]);
  s.dot(xl - 12, Y1).dot(xl, Y3).dot(xl + 12, Y2);
  s.text(xl + 30, yc - 4, 'load', 'sch-label', 'start').text(xl + 30, yc + 10, d ? hp(d.largest) : '—', `sch-value ${lTone}`.trim(), 'start');
  if (d?.leg) s.text(250, 250, `V₂₃ ${si(d.leg.v23, 'V', 3)}   V₃₁ ${si(d.leg.v31, 'V', 3)}   unbalance ${(100 * d.leg.vuf).toFixed(1)} %`, 'sch-value');
  return s.svg();
}
