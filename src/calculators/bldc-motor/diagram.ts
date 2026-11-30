/** Three-phase bridge feeding a wye-connected BLDC motor, with the conducting switches of one block step (Circuit tab). */

import type { CalcReport } from '@/core/calc/types';
import { Schematic } from '@/core/schematic/schematic';
import { si } from '@/core/units';
import type { BldcMotorState } from './def';
import { RPM } from './model';

const W = 460;
const H = 262;
const TOP = 36;
const BOT = 222;
const YH = 84; // high-side switch centres
const YL = 172; // low-side switch centres
const LEGS = [100, 165, 230]; // switch centres; the leg wire runs at x + 10
const TAKE = [120, 128, 136]; // where each phase leaves its leg (A, B, C)
const COIL_Y = [72, 128, 184];
const XC0 = 300; // coil start
const XC1 = 352; // coil end = star bus

const rpm = (w: number) => `${(w / RPM).toFixed(Math.abs(w / RPM) < 100 ? 2 : 0)} rpm`;

export function bldcCircuit(st: BldcMotorState, r: CalcReport): SVGSVGElement {
  const d = r.ok ? (r.details as { speed: number; current: number; iDc: number; torque: number; k: number; rHot: number; phRms: number } | undefined) : undefined;
  const res = (k: string) => r.results.find((x) => x.key === k);
  const num = (k: string, f: (v: number) => string) => {
    const it = res(k);
    return typeof it?.value === 'number' ? f(it.value) : (it?.display ?? '—');
  };
  const solved = st.solveFor;
  const stalled = r.status?.text === 'STALLED';
  const overI = d != null && st.iMax != null && st.iMax > 0 && Math.abs(d.current) > st.iMax;
  const block = st.drive === 'block';
  const s = new Schematic(W, H);

  // DC supply between the rails
  const xs = 30;
  const vTone = solved === 'v' ? 'solved' : '';
  s.wire([[xs, 66], [xs, TOP], [LEGS[2] + 10, TOP]]).wire([[xs, 192], [xs, BOT], [LEGS[2] + 10, BOT]]);
  s.source(xs, 66, 192, { kind: 'dc', tone: vTone });
  s.text(xs + 24, 122, 'V_dc', `sch-label ${vTone}`.trim(), 'start').text(xs + 24, 139, solved === 'v' ? num('v', (v) => si(v, 'V', 4)) : si(st.v, 'V', 3), `sch-value ${vTone}`.trim(), 'start');
  s.arrow([46, TOP - 9], [74, TOP - 9], { tone: overI ? 'hl' : '' });
  s.text(80, TOP - 6, `I_dc ${d ? si(d.iDc, 'A', 3) : '—'}`, `sch-value ${overI ? 'hl' : ''}`.trim(), 'start');

  // three half-bridges; in block mode one step (A+ and B− on) is drawn, the other switches muted
  const on = (leg: number, high: boolean) => !block || (high ? leg === 0 : leg === 1);
  LEGS.forEach((x, i) => {
    const xl = x + 10;
    const hi = s.mosfet(x, YH, { type: 'n', tone: on(i, true) ? '' : 'muted' });
    const lo = s.mosfet(x, YL, { type: 'n', tone: on(i, false) ? '' : 'muted' });
    s.wire([[xl, TOP], hi.d]).wire([hi.s, lo.d]).wire([lo.s, [xl, BOT]]);
    s.dot(xl, TOP).dot(xl, BOT).dot(xl, TAKE[i]);
    s.wire([hi.g, [hi.g[0] - 6, hi.g[1]]]).wire([lo.g, [lo.g[0] - 6, lo.g[1]]]);
  });

  // phase wires to the motor, hopping over the legs they cross
  const xBend = 276;
  TAKE.forEach((y, i) => {
    let path = `M ${LEGS[i] + 10} ${y}`;
    for (let j = i + 1; j < 3; j++) {
      const xc = LEGS[j] + 10;
      path += ` L ${xc - 5} ${y} A 5 5 0 0 1 ${xc + 5} ${y}`;
    }
    path += ` L ${xBend + i * 0} ${y} L ${xBend} ${COIL_Y[i]} L ${XC0} ${COIL_Y[i]}`;
    s.shape('path', { d: path, class: 'sch-line', fill: 'none' }, 'back');
  });

  // motor: three phase windings to a star point
  s.box(286, 26, 170, 218, 'Motor (wye)');
  ['A', 'B', 'C'].forEach((ph, i) => {
    s.inductor([XC0, COIL_Y[i]], [XC1, COIL_Y[i]]);
    s.text(XC0 + 2, COIL_Y[i] - 10, ph, 'sch-label', 'start');
  });
  s.wire([[XC1, COIL_Y[0]], [XC1, COIL_Y[2]]]).dot(XC1, COIL_Y[1]);
  s.text(326, COIL_Y[2] + 24, `R_LL ${si(d?.rHot ?? st.r, 'Ω', 3)}`, 'sch-hint', 'middle');

  // current path of the drawn step: in on A, out on B
  const iTone = overI ? 'hl' : '';
  if (block) {
    s.arrow([284, 92], [284, 76], { tone: iTone });
    s.arrow([302, 140], [288, 140], { tone: iTone });
  }
  // block: the lead current is the DC-equivalent current; sinusoidal drive: show the phase rms current
  s.text(292, 99, d ? (block ? `I ${si(d.current, 'A', 3)}` : `I_ph ${si(d.phRms, 'A', 3)} rms`) : 'I —', `sch-label ${iTone}`.trim(), 'start');

  // speed, load and motor constant
  const xt = 372;
  const nTone = solved === 'n' ? 'solved' : stalled ? 'hl' : '';
  const kTone = solved === 'kv' ? 'solved' : '';
  const tTone = solved === 'tL' ? 'solved' : '';
  const lines: [string, string, string][] = [
    ['n', d ? (stalled ? 'stalled' : rpm(d.speed)) : solved === 'n' ? '—' : rpm(st.n), nTone],
    ['T_L', solved === 'tL' ? num('tL', (v) => si(v, 'N·m', 3)) : d ? si(d.torque, 'N·m', 3) : si(st.tL, 'N·m', 3), tTone],
    ['K_v', d ? `${(1 / d.k / RPM).toPrecision(4)} rpm/V` : solved === 'kv' ? '—' : `${(st.kv / RPM).toPrecision(4)} rpm/V`, kTone],
    ['p', `${st.p} pole pairs`, ''],
  ];
  lines.forEach(([lab, val, tone], i) => {
    const y = 70 + i * 40;
    s.text(xt, y, lab, `sch-label ${tone}`.trim(), 'start').text(xt, y + 16, val, `sch-value ${tone}`.trim(), 'start');
  });

  s.text(W / 2, H - 6, block ? 'Block commutation: one of six steps shown (A+ and B− on)' : `${st.drive === 'spwm' ? 'Sine-triangle' : 'Space-vector'} PWM: all six switches modulate`, 'sch-hint');
  return s.svg();
}
