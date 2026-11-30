/** Stepper drive diagram: driver, the two phase windings, the motor and its transmission, plus the microstep currents. */

import type { CalcReport } from '@/core/calc/types';
import { Schematic } from '@/core/schematic/schematic';
import { si } from '@/core/units';
import type { StepperDetails, StepperState } from './def';
import { RPM } from './model';

const W = 460;
const H = 292;

export function stepperDiagram(st: StepperState, r: CalcReport): SVGSVGElement {
  const d = r.ok ? (r.details as unknown as StepperDetails) : undefined;
  const res = (k: string) => r.results.find((x) => x.key === k)?.value;
  const num = (k: string, fb: number) => (typeof res(k) === 'number' ? (res(k) as number) : fb);
  const tone = (k: string, hl = false) => (st.solveFor === k ? 'solved' : hl ? 'hl' : '');
  const s = new Schematic(W, H);

  // driver
  const vT = tone('vS');
  s.block(16, 44, 112, 140, { label: 'Driver', value: [st.micro === 1 ? 'full step' : `1/${st.micro} step`, `I_D ${si(st.iD, 'A', 3)} rms`], tone: st.iD > st.iR * 1.0000001 ? 'hl' : '' });
  s.arrow([72, 12], [72, 44], { tone: vT });
  s.text(80, 30, `V_S ${r.ok || st.solveFor !== 'vS' ? si(num('vS', st.vS), 'V', 3) : '—'}`, `sch-label ${vT}`.trim(), 'start');
  const nT = tone('n');
  const fText = d ? si(num('f', st.f), 'Hz', 3) : '—';
  s.text(72, 200, `STEP ${fText}`, `sch-label ${st.solveFor === 'n' ? 'solved' : ''}`.trim());

  // phase windings (L and R in series), A on top and B below
  const xm = 330;
  const ym = 118;
  const rm = 44;
  const yA = ym - rm;
  const yB = ym + rm;
  for (const [y, ph] of [[yA, 'A'], [yB, 'B']] as const) {
    s.pin(128, y + 1, `${ph}±`, 'right');
    s.wire([[128, y], [148, y]]);
    s.inductor([148, y], [200, y], { label: 'L', value: si(st.l, 'H', 3), flip: ph === 'B' });
    s.resistor([200, y], [252, y], { label: 'R', value: si(st.r, 'Ω', 3), flip: ph === 'B' });
    s.wire([[252, y], [xm, y]]);
  }

  // motor: stator ring, rotor with magnet poles
  s.shape('circle', { cx: xm, cy: ym, r: rm, class: 'sch-body', fill: 'none' });
  s.shape('circle', { cx: xm, cy: ym, r: 18, class: 'sch-block' });
  s.shape('line', { x1: xm - 18, y1: ym, x2: xm + 18, y2: ym, class: 'sch-body' });
  s.text(xm, ym - 5, 'N', 'sch-pin').text(xm, ym + 13, 'S', 'sch-pin');
  s.text(xm, ym - 24, 'A', 'sch-pin').text(xm, ym + 34, 'B', 'sch-pin');
  const stepsRev = (360 / st.stepDeg) * st.micro;
  s.text(xm, yB + 46, `θ_s ${+st.stepDeg.toPrecision(3)}° · ${+stepsRev.toPrecision(6)} steps/rev`, 'sch-hint');

  // shaft and transmission
  const xs = xm + rm;
  s.shape('rect', { x: xs, y: ym - 4, width: 18, height: 8, class: 'sch-block' });
  const nText = d ? `${+(d.w / RPM).toPrecision(4)} rpm` : '—';
  const x0 = xs + 18;
  if (st.trans === 'screw') {
    s.shape('rect', { x: x0, y: ym - 6, width: W - 10 - x0, height: 12, class: 'sch-body', fill: 'none' });
    for (let x = x0 + 4; x < W - 14; x += 7) s.shape('line', { x1: x, y1: ym + 6, x2: x + 5, y2: ym - 6, class: 'sch-body' });
    s.shape('rect', { x: x0 + 22, y: ym - 15, width: 22, height: 30, rx: 2, class: 'sch-block' });
  } else if (st.trans === 'belt') {
    s.shape('circle', { cx: x0 + 12, cy: ym, r: 13, class: 'sch-block' });
    s.wire([[x0 + 12, ym - 13], [W - 12, ym - 13]]).wire([[x0 + 12, ym + 13], [W - 12, ym + 13]]);
    s.shape('rect', { x: x0 + 34, y: ym - 21, width: 20, height: 12, rx: 2, class: 'sch-block' });
  } else {
    s.block(x0, ym - 22, W - 10 - x0, 44, { label: 'J_L', tone: tone('tL') });
  }
  s.text(xm + 64, ym - 62, `n ${nText}`, `sch-label ${nT}`.trim());
  if (st.trans !== 'direct') {
    s.arrow([x0 + 6, ym + 34], [W - 14, ym + 34], { tone: nT });
    s.text((x0 + W - 10) / 2, ym + 50, d ? `v ${si(num('v', st.v), 'm/s', 3)}` : 'v —', `sch-label ${nT}`.trim());
  }
  const tlT = tone('tL');
  s.text(xm + 64, ym - 48, `T_L ${d || st.solveFor !== 'tL' ? si(num('tL', st.tL), 'N·m', 3) : '—'}`, `sch-value ${tlT}`.trim());
  const taT = tone('tAcc');
  s.text(xm, yB + 60, `t_acc ${d || st.solveFor !== 'tAcc' ? si(num('tAcc', st.tAcc), 's', 3) : '—'} · T ${d ? si(d.tAvail, 'N·m', 3) : '—'}`, `sch-hint ${taT}`.trim());

  // microstep phase currents over one electrical cycle (4 full steps)
  const gx = 30;
  const gw = 200;
  const gyA = 236; // I_A and I_B on their own baselines
  const gyB = 268;
  const ga = 12;
  const per = Math.min(st.micro, 16); // steps drawn per full step
  const pts = (ph: number, gy: number) => {
    const n = 4 * per;
    let p = '';
    for (let k = 0; k < n; k++) {
      const yv = gy - ga * Math.round(1e6 * Math.cos((2 * Math.PI * k) / n - ph)) / 1e6;
      const xa = gx + (gw * k) / n;
      const xb = gx + (gw * (k + 1)) / n;
      p += `${k ? 'L' : 'M'} ${xa} ${yv} L ${xb} ${yv} `;
    }
    return p;
  };
  s.wire([[gx, gyA], [gx + gw, gyA]]).wire([[gx, gyB], [gx + gw, gyB]]);
  s.shape('path', { d: pts(0, gyA), class: 'sch-body', fill: 'none' });
  s.shape('path', { d: pts(Math.PI / 2, gyB), class: 'sch-body', fill: 'none' });
  s.text(gx - 6, gyA + 4, 'I_A', 'sch-pin', 'end').text(gx - 6, gyB + 4, 'I_B', 'sch-pin', 'end');
  s.text(gx + gw + 8, gyA + 4, d ? `Î ${si(d.iAt, 'A', 3)}` : 'Î —', 'sch-value', 'start');
  s.text(gx + gw + 8, gyB + 4, '4 full steps', 'sch-hint', 'start');
  return s.svg();
}
