/** Circuit sketch: (driver) → input match → transistor fed through an RF choke → DC block → output match → load. */

import type { CalcReport } from '@/core/calc/types';
import { Schematic } from '@/core/schematic/schematic';
import { si } from '@/core/units';
import type { PaState } from './def';

const CLS: Record<string, string> = { A: 'class A', AB: 'class AB', B: 'class B', C: 'class C', E: 'class E', F: 'class F', F3: 'class F' };

export function paCircuit(s: PaState, r: CalcReport): SVGSVGElement {
  const W = 440;
  const H = 246;
  const sch = new Schematic(W, H);
  // numbers in the drawing use a real minus sign
  const txt = (x: number, y: number, t: string, cls?: string, anchor?: 'start' | 'middle' | 'end') => sch.text(x, y, t.replace(/-(?=\d)/g, '−'), cls, anchor);
  const d = r.ok ? (r.details as { pout: number; pin: number; pdc: number; etaD: number; pae: number; pdiss: number }) : null;
  const tone = (k: string) => (k === s.solveFor ? (r.ok ? 'solved' : 'hl') : '');
  const y = 140;
  const yD = 100;

  // input: terminal, optional driver, input match
  sch.terminal(16, y, '', 'end');
  let x = 16;
  if (s.driver) {
    sch.wire([[x, y], [40, y]]);
    const a = sch.amp(62, y, { size: 44, label: 'Driver', value: `${s.gd} dB` });
    x = a.out[0];
  }
  sch.wire([[x, y], [104, y]]);
  sch.block(104, y - 16, 42, 32, { label: 'IMN' });
  const q = sch.mosfet(212, y, { label: 'Q₁', value: CLS[s.cls] });
  sch.wire([[146, y], q.g]);
  sch.wire([q.s, [q.s[0], q.s[1] + 6]]);
  sch.ground(q.s[0], q.s[1] + 6);

  // drain: RF choke to the supply rail, DC block to the output match
  const xd = q.d[0];
  sch.wire([q.d, [xd, yD]]);
  sch.dot(xd, yD);
  sch.inductor([xd, yD], [xd, 44]);
  txt(xd - 12, 76, 'RFC', 'sch-hint', 'end');
  sch.wire([[xd, 44], [xd, 36], [150, 36]]);
  sch.source(150, 36, 100, { label: 'V_DC', value: si(s.vdc, 'V', 3) });
  sch.ground(150, 100);
  sch.arrow([xd + 14, 52], [xd + 14, 86], { tone: tone('idc') });
  txt(xd + 22, 60, `I_DC = ${s.solveFor === 'idc' && !r.ok ? '—' : si(s.idc, 'A', 3)}`, `sch-label ${tone('idc')}`.trim(), 'start');
  txt(xd + 22, 75, `P_DC = ${d ? si(d.pdc, 'W', 3) : '—'}`, 'sch-value', 'start');
  sch.wire([[xd, yD], [256, yD]]);
  sch.capacitor([256, yD], [282, yD]);
  sch.wire([[282, yD], [298, yD]]);
  sch.block(298, yD - 16, 44, 32, { label: 'OMN' });
  sch.wire([[342, yD], [400, yD], [400, 112]]);
  sch.resistor([400, 112], [400, 168], { label: 'R_L' });
  sch.ground(400, 168);
  sch.arrow([352, yD - 12], [388, yD - 12], { tone: tone('pout') });
  txt(370, yD - 20, `P_out ${s.solveFor === 'pout' && !r.ok ? '—' : `${s.pout.toFixed(1)} dBm`}`, `sch-label ${tone('pout')}`.trim());

  // heat out of the transistor
  sch.arrow([xd + 16, y + 22], [xd + 40, y + 42], { tone: 'hl', dashed: true });
  txt(xd + 44, y + 46, `P_diss ${d ? si(d.pdiss, 'W', 3) : '—'}`, 'sch-value hl', 'start');

  // budget rows
  const pinTxt = d ? `${(s.pout - s.gain).toFixed(1)} dBm` : '—';
  txt(16, 216, `P_in ${pinTxt}`, 'sch-value', 'start');
  txt(110, 216, `G = ${s.solveFor === 'gain' && !r.ok ? '—' : `${s.gain.toFixed(2)} dB`}`, `sch-label ${tone('gain')}`.trim(), 'start');
  txt(16, 236, `η_D = ${d ? (d.etaD * 100).toFixed(1) + ' %' : '—'}`, 'sch-value', 'start');
  txt(110, 236, `PAE = ${d ? (d.pae * 100).toFixed(1) + ' %' : '—'}`, `sch-label ${tone('pae')}`.trim(), 'start');
  return sch.svg();
}
