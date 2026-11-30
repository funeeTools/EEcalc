/** Accelerometer sensitivity — page module: definition + theory + the signal chain (with a tilt sketch in tilt mode). */

import type { CalcModule } from '@/core/calc/page';
import type { CalcReport } from '@/core/calc/types';
import { Schematic } from '@/core/schematic/schematic';
import { si } from '@/core/units';
import { G0 } from './model';
import { PARTS, def, type AccState } from './def';
import { theory } from './theory';

const fg = (a: number) => {
  const g = a / G0;
  return Math.abs(g) >= 0.1 || g === 0 ? `${+g.toPrecision(3)} g` : `${+(g * 1e3).toPrecision(3)} mg`;
};

function diagram(s: AccState, r: CalcReport): SVGSVGElement {
  const sch = new Schematic(460, 240);
  const mems = s.sensor === 'analog' || s.sensor === 'digital';
  // the tilt sketch only for MEMS parts: piezo sensors cannot measure a static tilt (the page warns)
  const tilt = s.input === 'tilt' && mems;
  const det = (r.ok ? r.details : undefined) as { a: number; theta: number } | undefined;
  const tAcc = s.solveFor === 'acc' ? 'solved' : '';
  const tOut = s.solveFor !== 'acc' ? 'solved' : '';
  const yc = tilt ? 150 : 120;
  // centre the chain when there is no tilt sketch beside it
  let x = tilt ? 150 : s.sensor === 'charge' ? 40 : s.sensor === 'iepe' ? 60 : 90;
  if (tilt) {
    // tilt sketch: horizontal reference through the pivot, the board tilted by θ, its sensing axis and gravity
    const th = ((det?.theta ?? s.theta) * Math.PI) / 180;
    const cx = 74;
    const cy = 66;
    sch.shape('path', { d: `M 14 ${cy} L 134 ${cy}`, class: 'xs-air', fill: 'none' }, 'back');
    const L = 46;
    const ux = Math.cos(th);
    const uy = -Math.sin(th);
    const p = (u: number, v: number): [number, number] => [cx + u * ux - v * uy, cy + u * uy + v * ux];
    sch.shape('polygon', { points: [p(-L, -6), p(L, -6), p(L, 6), p(-L, 6)].map((c) => c.join(',')).join(' '), class: 'sch-block' });
    sch.arrow(p(-L * 0.5, 0), p(L * 0.95, 0), { tone: tAcc });
    sch.arrow([136, cy - 40], [136, cy + 2]);
    sch.text(130, cy - 24, 'g', 'sch-label', 'end');
    sch.text(cx, cy + 72, `θ ${(det?.theta ?? s.theta).toFixed(1)}°`, `sch-label ${tAcc}`.trim());
    sch.text(cx, cy + 88, `a = g·sin θ = ${fg(det?.a ?? G0 * Math.sin(th))}`, 'sch-hint');
  } else {
    sch.arrow([x + 8, yc - 56], [x + 62, yc - 56], { tone: tAcc });
    sch.text(x + 35, yc - 64, `a ${fg(det?.a ?? s.acc)}`, `sch-label ${tAcc}`.trim());
  }
  const part = PARTS[s.part] ? s.part.replace(/^pcb/, '').toUpperCase() : 'sensor';
  const outTxt = s.sensor === 'digital' ? `${s.code} LSB` : `V_out ${si(s.vout, 'V', 3)}`;
  const toAdc = (x0: number, y: number) => {
    // output wire with its value under it, then the ADC
    sch.wire([[x0, y], [x0 + 84, y]]);
    sch.text(x0 + 4, y + 18, outTxt, `sch-label ${tOut}`.trim(), 'start');
    sch.block(x0 + 84, y - 24, 52, 48, { label: 'ADC', value: `${s.bits} bit` });
    const range = s.sensor === 'analog' ? `0…${si(s.vref, 'V', 3)}` : `±${si(s.vref, 'V', 3)}`;
    // the charge chain has no room for a separate gain stage: its gain is noted under the ADC
    sch.text(x0 + 110, y + 40, s.sensor === 'charge' ? `G ${+s.gain.toPrecision(3)} · ${range}` : range, 'sch-hint');
  };
  if (s.sensor === 'charge') {
    // charge source with C_s, cable, charge amplifier with C_f ∥ R_f
    sch.block(x, yc - 28, 70, 56, { label: part, value: `${si(s.sensQ * G0, 'C', 3)}/g` });
    x += 70;
    sch.wire([[x, yc], [x + 60, yc]]);
    sch.text(x + 4, yc - 8, `C_c ${si(s.cc, 'F', 3)}`, 'sch-hint', 'start');
    x += 60;
    const amp = sch.amp(x + 60, yc + 10, { size: 44, opamp: true });
    sch.wire([[x, yc], [x, amp.inN[1]], [amp.inN[0], amp.inN[1]]]);
    sch.wire([[amp.inP[0], amp.inP[1]], [amp.inP[0] - 8, amp.inP[1]], [amp.inP[0] - 8, amp.inP[1] + 12]]);
    sch.ground(amp.inP[0] - 8, amp.inP[1] + 12);
    // feedback C_f (inner) and R_f (outer) with room for their labels above each part
    const yf1 = yc - 40;
    const yf2 = yc - 88;
    const xo = amp.out[0] + 8;
    sch.wire([[x, amp.inN[1]], [x, yf2]]);
    sch.capacitor([x, yf1], [xo, yf1], { label: `C_f ${si(s.cf, 'F', 3)}` });
    sch.resistor([x, yf2], [xo, yf2], { label: `R_f ${si(s.rf, 'Ω', 3)}` });
    sch.wire([[amp.out[0], amp.out[1]], [xo, amp.out[1]], [xo, yf2]]);
    toAdc(xo, amp.out[1]);
    return sch.svg();
  }
  // sensor block
  const bw = tilt ? 72 : 86;
  sch.block(x, yc - 30, bw, 60, { label: part, value: s.sensor === 'digital' ? [`${s.lsbg} LSB/g`, `${s.word}-bit`] : `${+(s.sensV * G0 * 1e3).toPrecision(4)} mV/g` });
  x += bw;
  if (s.sensor === 'digital') {
    sch.wire([[x, yc], [x + 60, yc]]);
    sch.text(x + 30, yc - 8, 'SPI/I²C', 'sch-hint');
    sch.block(x + 60, yc - 24, 96, 48, { label: 'code', value: s.solveFor === 'acc' ? `${s.code}` : outTxt, tone: tOut });
    return sch.svg();
  }
  if (s.sensor === 'iepe') {
    // constant-current supply into the signal line, then the coupling capacitor
    sch.wire([[x, yc], [x + 26, yc]]);
    sch.dot(x + 16, yc);
    sch.wire([[x + 16, yc], [x + 16, yc - 30]]);
    sch.shape('circle', { cx: x + 16, cy: yc - 42, r: 11, class: 'sch-block' });
    sch.arrow([x + 16, yc - 35], [x + 16, yc - 50]);
    sch.text(x + 32, yc - 56, `bias ${si(s.vbias, 'V', 3)}`, 'sch-hint', 'start');
    sch.capacitor([x + 26, yc], [x + 56, yc], {});
    x += 56;
  }
  sch.wire([[x, yc], [x + 14, yc]]);
  sch.amp(x + 32, yc, { size: 34 });
  sch.text(x + 32, yc - 28, `G ${+s.gain.toPrecision(3)}`, 'sch-value');
  toAdc(x + 49, yc);
  return sch.svg();
}

const mod: CalcModule = {
  def,
  theory,
  diagram: { title: 'Diagram', draw: (s: AccState, r) => diagram(s, r) },
};

export default mod;
