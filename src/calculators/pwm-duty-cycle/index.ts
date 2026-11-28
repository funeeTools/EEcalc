/** PWM Duty Cycle — page module: definition + theory + a drawing of the waveform and the RC filter. */

import type { CalcModule } from '@/core/calc/page';
import type { CalcReport } from '@/core/calc/types';
import { Schematic } from '@/core/schematic/schematic';
import { si } from '@/core/units';
import { def, type PwmState } from './def';
import type { RcFilter } from './model';
import { theory } from './theory';

interface D {
  f: number;
  T: number;
  D: number;
  tOn: number;
  tOff: number;
  vh: number;
  vl: number;
  filter: RcFilter | null;
  r: number;
  c: number;
  rl: number | null;
}

const W = 460;

function drawing(s: PwmState, rep: CalcReport): SVGSVGElement {
  const d = rep.ok ? (rep.details as D | undefined) : undefined;
  const filt = !!s.filter;
  const H = filt ? 258 : 150;
  const sch = new Schematic(W, H);
  const tone = (on: boolean) => (on ? 'solved' : '');
  const solvedT = {
    f: s.timing === 'onoff',
    duty: s.timing !== 'fd' || s.solveFor === 'duty',
    tOn: s.timing === 'fd',
    tOff: s.timing !== 'onoff',
  };

  // ── waveform sketch: 2½ periods, pulse width to scale (kept visible at extreme duty)
  const x0 = 104;
  const P = 124;
  const yH = 40;
  const yL = 92;
  const D0 = d ? d.D : Math.min(1, Math.max(0, s.duty / 100));
  const wOn = D0 <= 0 ? 0 : D0 >= 1 ? P : Math.min(P - 3, Math.max(3, D0 * P));
  const pts: [number, number][] = [[x0 - 14, yL]];
  for (let n = 0; n < 3; n++) {
    const a = x0 + n * P;
    const end = n === 2 ? Math.min(a + wOn, x0 + 2.5 * P) : a + wOn;
    if (a >= x0 + 2.5 * P) break;
    pts.push([a, yL], [a, yH], [end, yH], [end, yL]);
  }
  pts.push([x0 + 2.5 * P + 6, yL]);
  sch.wire(pts);
  sch.text(x0 - 20, yH + 4, `V_H ${si(s.vHigh, 'V', 3)}`, 'sch-label', 'end');
  sch.text(x0 - 20, yL + 4, `V_L ${si(s.vLow, 'V', 3)}`, 'sch-label', 'end');
  // average level (dashed)
  if (d) {
    const ya = yL - D0 * (yL - yH);
    sch.shape('line', { x1: x0 - 8, y1: ya, x2: x0 + 2.5 * P + 6, y2: ya, class: 'sch-dim' });
    // label the average line at its left end, kept clear of the V_H / V_L labels
    const yLab = Math.min(yL - 11, Math.max(yH + 17, ya + 4));
    const avg = d.vl + d.D * (d.vh - d.vl);
    sch.text(x0 - 20, yLab, `avg ${si(avg, 'V', 3)}`, 'sch-hint', 'end');
  }
  // T above the second period, t_on below the first pulse
  sch.dim([x0 + P, 24], [x0 + 2 * P, 24], `T ${d ? si(d.T, 's', 3) : ''} · f ${d ? si(d.f, 'Hz', 3) : ''}`, { off: 8, tone: tone(solvedT.f) });
  if (wOn > 0) sch.dim([x0, yL + 14], [x0 + wOn, yL + 14], `t_on ${d ? si(d.tOn, 's', 3) : ''}`, { off: -14, anchor: wOn < 70 ? 'start' : 'middle', tone: tone(solvedT.tOn) });
  if (wOn < P) sch.dim([x0 + wOn, yL + 14], [x0 + P, yL + 14], '', {});
  sch.text(x0 + wOn + Math.max(4, (P - wOn) / 2), yL + 30 + (wOn < 70 ? 13 : 0), `t_off ${d ? si(d.tOff, 's', 3) : ''}`, `sch-label ${tone(solvedT.tOff)}`.trim(), wOn < 70 ? 'start' : 'middle');
  sch.text(x0 - 20, yL + 28, `D ${d ? `${+(d.D * 100).toPrecision(4)} %` : '—'}`, `sch-label ${tone(solvedT.duty)}`.trim(), 'end');
  if (!filt) return sch.svg();

  // ── circuit: PWM driver → R → C (and R_L) → V_out
  const yw = 176;
  const yg = 232;
  sch.block(20, yw - 24, 72, 48, { label: 'PWM', value: si(s.f, 'Hz', 3) });
  const xr0 = 92;
  const xr1 = 196;
  const xc = 236;
  const xl = 320;
  sch.resistor([xr0, yw], [xr1, yw], { label: 'R', value: si(d ? d.r : s.r, 'Ω', 3), tone: tone(s.solveFor === 'r') });
  sch.wire([[xr1, yw], [xc, yw]]).dot(xc, yw);
  sch.capacitor([xc, yw], [xc, yg], { label: 'C', value: si(d ? d.c : s.c, 'F', 3), tone: tone(s.solveFor === 'c'), flip: true });
  if (s.rl != null) {
    sch.wire([[xc, yw], [xl, yw]]).dot(xl, yw);
    sch.resistor([xl, yw], [xl, yg], { label: 'R_L', value: si(s.rl, 'Ω', 3), tone: 'muted' });
    sch.wire([[xc, yg], [xl, yg]]);
  }
  const xo = s.rl != null ? xl : xc;
  sch.wire([[xo, yw], [xo + 34, yw]]).terminal(xo + 38, yw);
  sch.wire([[56, yw + 24], [56, yg], [xc, yg]]).ground(xc, yg + 4);
  const fo = d?.filter;
  const xt = xo + 48;
  sch.text(xt, yw - 10, 'V_out', 'sch-label', 'start');
  sch.text(xt, yw + 6, fo ? `${si(fo.mean, 'V', 4)} DC` : '—', `sch-value ${tone(s.solveFor !== 'duty')}`.trim(), 'start');
  sch.text(xt, yw + 20, fo ? `${si(fo.ripple, 'V', 3)} p-p` : '', `sch-value ${tone(s.solveFor !== 'c' && s.solveFor !== 'r')}`.trim(), 'start');
  if (fo) sch.text(xr0 + 4, yg + 16, `τ ${si(fo.tau, 's', 3)} · f_c ${si(fo.fc, 'Hz', 3)}`, 'sch-hint', 'start');
  return sch.svg();
}

const mod: CalcModule = {
  def,
  theory,
  diagram: { title: 'Circuit', draw: (s: PwmState, r) => drawing(s, r) },
};

export default mod;
