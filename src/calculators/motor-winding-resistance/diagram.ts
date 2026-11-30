/** Three-phase winding in star or delta with the ohmmeter across U–V (Circuit tab). */

import type { CalcReport } from '@/core/calc/types';
import { Schematic } from '@/core/schematic/schematic';
import { si } from '@/core/units';
import type { WrState } from './def';

export function windingCircuit(st: WrState, r: CalcReport): SVGSVGElement {
  const d = r.ok ? (r.details as { r1: number; r2: number; t2: number; rph1: number; rph2: number }) : undefined;
  const s = new Schematic(460, 270);
  const yU = 60;
  const yV = 200;
  const yW = 130;
  const xT = 70; // U, V terminals
  const xW = 410; // W terminal
  const rTone = st.solveFor === 'r2' ? 'solved' : '';
  const val = d ? [`${si(d.rph1, 'Ω', 3)} cold`, `${si(d.rph2, 'Ω', 3)} hot`] : '—';
  if (st.conn === 'wye') {
    const xs = 300; // star point
    s.wire([[xT, yU], [150, yU]]).resistor([150, yU], [250, yU], { label: 'R_ph', value: val, tone: rTone }).wire([[250, yU], [xs, yU], [xs, yW]]);
    s.wire([[xT, yV], [150, yV]]).resistor([150, yV], [250, yV], { label: 'R_ph', tone: rTone }).wire([[250, yV], [xs, yV], [xs, yW]]);
    s.wire([[xs, yW], [320, yW]]).resistor([320, yW], [390, yW], { label: 'R_ph', tone: rTone }).wire([[390, yW], [xW, yW]]);
    s.dot(xs, yW);
    s.text(xs - 8, yW + 4, 'N', 'sch-hint', 'end');
  } else {
    const xb = 140;
    const xn = 340;
    s.wire([[xT, yU], [xb, yU]]).dot(xb, yU).resistor([xb, yU], [xb, yV], { label: 'R_ph', value: val, tone: rTone }).wire([[xT, yV], [xb, yV]]).dot(xb, yV);
    s.wire([[xb, yU], [190, yU]]).resistor([190, yU], [290, yU], { label: 'R_ph', tone: rTone }).wire([[290, yU], [xn, yU], [xn, yW]]);
    s.wire([[xb, yV], [190, yV]]).resistor([190, yV], [290, yV], { label: 'R_ph', tone: rTone }).wire([[290, yV], [xn, yV], [xn, yW]]);
    s.wire([[xn, yW], [xW, yW]]).dot(xn, yW);
  }
  s.terminal(xT, yU).terminal(xT, yV).terminal(xW, yW, 'W', 'start');
  s.text(xT - 4, yU - 10, 'U', 'sch-label').text(xT - 4, yV - 10, 'V', 'sch-label');
  // ohmmeter across U–V
  const xm = 30;
  s.wire([[xT, yU], [xm, yU], [xm, (yU + yV) / 2 - 16]]).wire([[xm, (yU + yV) / 2 + 16], [xm, yV], [xT, yV]]);
  s.shape('circle', { cx: xm, cy: (yU + yV) / 2, r: 16, class: 'sch-line', fill: 'none' });
  s.text(xm, (yU + yV) / 2 + 5, 'Ω', 'sch-label');
  const t2Tone = st.solveFor === 't2' ? 'solved' : '';
  s.text(14, 236, `R_LL ${si(d?.r1 ?? st.r1, 'Ω', 4)} at ${st.t1} °C → ${d ? si(d.r2, 'Ω', 4) : '—'}`, `sch-value ${rTone}`.trim(), 'start');
  s.text(14, 254, `θ₂ ${d ? d.t2.toFixed(1) + ' °C' : '—'} (${st.mat === 'cu' ? 'Cu' : 'Al'}, k ${st.k})${st.source === 'wire' ? ` · ${st.len.toPrecision(3)} m per phase` : ''}`, `sch-value ${t2Tone}`.trim(), 'start');
  return s.svg();
}
