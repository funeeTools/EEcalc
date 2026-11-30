/** 4–20 mA loop — supply, barrier, cable (both conductors), 2-wire transmitter, other loads, sense resistor and ADC. */

import type { CalcReport } from '@/core/calc/types';
import { Schematic } from '@/core/schematic/schematic';
import { si } from '@/core/units';
import type { LoopState } from './def';

const ok = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

export function loopCircuit(s: LoopState, r: CalcReport): SVGSVGElement {
  const res = (k: string) => r.results.find((i) => i.key === k)?.value;
  const I = s.solveFor === 'pv' ? s.iLoop : r.ok ? (res('iLoop') as number) : NaN;
  const PV = s.solveFor === 'pv' ? (r.ok ? (res('pv') as number) : NaN) : s.pv;
  const vs = s.solveFor === 'vs' ? (r.ok ? (res('vs') as number) : NaN) : s.vs;
  const len = s.solveFor === 'len' ? (r.ok ? (res('len') as number) : NaN) : s.len;
  const fault = r.ok ? ((r.details?.fault as string) ?? '') : '';
  const rc = 2 * (ok(len) ? len : 0) * s.rWire;

  const W = 460;
  const sch = new Schematic(W, 292);
  const xs = 54;
  const yT = 64;
  const yB = 200;
  const xt = 392; // transmitter centre
  const iTone = s.solveFor === 'pv' ? '' : 'solved';
  const lenTone = s.solveFor === 'len' ? 'solved' : fault === 'cable' ? 'hl' : '';
  const loadTone = fault === 'loads' ? 'hl' : '';

  // supply
  const vsTone = s.solveFor === 'vs' ? 'solved' : fault === 'supply' ? 'hl' : '';
  sch.source(xs, yT, yB, { kind: 'dc', tone: vsTone });
  sch.text(xs + 24, 128, 'V_S', `sch-label ${vsTone}`.trim(), 'start');
  sch.text(xs + 24, 146, ok(vs) ? si(vs, 'V', 3) : '?', `sch-value ${vsTone}`.trim(), 'start');
  // top run: barrier (if any) → cable conductor → transmitter +
  let x = xs;
  if (s.rBarrier > 0) {
    sch.resistor([x, yT], [x + 76, yT], { label: `R_bar ${si(s.rBarrier, 'Ω', 3)}`, body: 30, tone: loadTone });
    x += 76;
  }
  sch.wire([[x, yT], [210, yT]]);
  sch.resistor([210, yT], [290, yT], { label: `R_w ${si(rc / 2, 'Ω', 3)}, ℓ ${ok(len) ? si(len, 'm', 3) : '?'}`, tone: lenTone, body: 30 });
  sch.wire([[290, yT], [xt, yT], [xt, 92]]);
  // transmitter
  sch.block(xt - 44, 92, 88, 76, { label: '2-wire TX', value: [ok(PV) ? `PV ${+PV.toPrecision(4)}${s.pvUnit ? ` ${s.pvUnit}` : ''}`.replace('-', '−') : 'PV ?', `≥ ${si(s.vtxMin, 'V', 3)}`], tone: s.solveFor === 'pv' ? 'solved' : '' });
  sch.pin(xt, 92, '+', 'top').pin(xt, 168, '−', 'bottom');
  sch.wire([[xt, 168], [xt, yB], [300, yB]]);
  sch.resistor([300, yB], [236, yB], { label: 'R_w', tone: lenTone, body: 30, flip: true });
  // bottom run: other loads → sense resistor → supply −
  let xb = 236;
  if (s.rOther > 0 || s.vOther > 0) {
    sch.wire([[236, yB], [228, yB]]);
    xb = 228;
    sch.resistor([xb, yB], [xb - 56, yB], { label: s.rOther > 0 ? `R_o ${si(s.rOther, 'Ω', 3)}${s.vOther > 0 ? ` + ${si(s.vOther, 'V', 2)}` : ''}` : `V_o ${si(s.vOther, 'V', 2)}`, body: 26, flip: true, tone: loadTone });
    xb -= 56;
  }
  const xr = 120; // sense resistor, top end at the loop, bottom end at ground
  sch.wire([[xb, yB], [xr, yB]]);
  sch.dot(xr, yB);
  sch.resistor([xr, yB], [xr, 262], { tone: loadTone });
  sch.text(xr - 18, 226, 'R_s', `sch-label ${loadTone}`.trim(), 'end');
  sch.text(xr - 18, 244, si(s.rSense, 'Ω', 3), `sch-value ${loadTone}`.trim(), 'end');
  sch.wire([[xr, 262], [xs, 262], [xs, yB]]);
  sch.ground(xs, 262);
  // ADC across the sense resistor
  sch.wire([[136, yB], [136, 255], [152, 255]]).dot(136, yB);
  sch.block(152, 240, 60, 30, { label: 'ADC' });
  const vS = ok(I) ? I * s.rSense : NaN;
  sch.text(220, 259, ok(vS) ? `V_sense ${si(vS, 'V', 3)}` : '', `sch-value ${iTone}`.trim(), 'start');

  // loop current
  sch.arrow([xs + 40, yT + 18], [xs + 92, yT + 18]);
  sch.text(xs + 66, yT + 36, ok(I) ? `I ${(I * 1e3).toFixed(2)} mA` : 'I ?', `sch-label ${iTone}`.trim());
  return sch.svg();
}
