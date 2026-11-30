/** PID loop block diagram (Diagram tab): setpoint, summing junction, PID block with the gains, load input, FOPDT process, feedback. */

import type { CalcReport } from '@/core/calc/types';
import { Schematic } from '@/core/schematic/schematic';
import { si } from '@/core/units';
import type { PidState } from './def';
import { RULES } from './model';

const W = 460;
const H = 214;
const Y = 86;

export function pidDiagram(st: PidState, r: CalcReport): SVGSVGElement {
  const res = (k: string) => r.results.find((x) => x.key === k);
  const s = new Schematic(W, H);
  const short = RULES.find((x) => x.key === st.rule)?.short ?? '';
  const load = st.test === 'load';
  const fs = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? si(v, 's', 3) : '—');

  // setpoint and summing junction
  const xs = 62;
  s.text(14, Y - 8, 'r', `sch-label ${load ? 'muted' : ''}`.trim());
  s.arrow([8, Y], [xs - 12, Y]);
  s.shape('circle', { cx: xs, cy: Y, r: 11, class: 'sch-body', fill: 'var(--sch-fill)' });
  s.text(xs - 18, Y - 10, '+', 'sch-value');
  s.text(xs - 12, Y + 26, '−', 'sch-label');
  s.text(xs + 20, Y - 8, 'e', 'sch-value');

  // controller
  const cx0 = 92;
  const cw = 112;
  s.arrow([xs + 11, Y], [cx0, Y]);
  const kp = res('kp')?.display ?? '—';
  const ti = res('ti')?.display ?? '—';
  const td = res('td')?.display ?? '—';
  s.block(cx0, Y - 42, cw, 84, { label: `${st.ctrl} · ${short}`, value: [`K_p ${kp}`, `T_i ${ti}`, `T_d ${td}`], tone: r.ok ? 'solved' : '' });

  // controller output, load disturbance
  const xd = 250;
  s.arrow([cx0 + cw, Y], [xd - 11, Y]);
  s.text((cx0 + cw + xd - 11) / 2, Y - 8, 'u', 'sch-value');
  s.shape('circle', { cx: xd, cy: Y, r: 11, class: 'sch-body', fill: 'var(--sch-fill)' });
  s.arrow([xd, 18], [xd, Y - 11], { tone: load ? '' : 'muted' });
  s.text(xd + 10, 26, load ? 'd (load step)' : 'd', `sch-label ${load ? '' : 'muted'}`.trim(), 'start');
  s.text(xd - 14, Y - 14, '+', 'sch-value');

  // process
  const px = 284;
  const pw = 130;
  s.arrow([xd + 11, Y], [px, Y]);
  const tau = st.modelForm === 'step' ? fs(res('tau')?.value) : si(st.tau, 's', 3);
  const theta = st.modelForm === 'step' ? fs(res('theta')?.value) : si(st.theta, 's', 3);
  const fit = st.modelForm === 'step' ? 'solved' : '';
  s.block(px, Y - 42, pw, 84, { label: 'Process', value: [`K ${+st.k.toPrecision(3)}`, `τ ${tau}`, `θ ${theta}`], tone: fit });

  // output and feedback
  const xo = 446;
  s.wire([[px + pw, Y], [xo - 14, Y]]);
  s.arrow([xo - 14, Y], [xo, Y]);
  s.text(xo - 8, Y - 8, 'y', 'sch-label');
  s.dot(xo - 20, Y);
  const yb = Y + 70;
  s.wire([[xo - 20, Y], [xo - 20, yb], [xs, yb]]);
  s.arrow([xs, yb], [xs, Y + 11]);
  s.text((xs + xo) / 2, yb + 15, 'measurement fed back', 'sch-hint');
  s.text(8, H - 10, 'Ideal form: u = K_p·(e + ∫e dt / T_i − T_d·dy/dt)', 'sch-hint', 'start');
  return s.svg();
}
