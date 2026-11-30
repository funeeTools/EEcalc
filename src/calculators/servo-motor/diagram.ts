/** Servo diagrams: RC servo pulse train and horn with arm and load; industrial servo motor–load with the move profile. */

import type { CalcReport } from '@/core/calc/types';
import { Schematic } from '@/core/schematic/schematic';
import { si } from '@/core/units';
import type { ServoState } from './def';
import { RPM, type MoveResult } from './model';

const W = 460;

export function servoDiagram(st: ServoState, r: CalcReport): SVGSVGElement {
  return st.mode === 'industrial' ? industrial(st, r) : rcServo(st, r);
}

function rcServo(st: ServoState, r: CalcReport): SVGSVGElement {
  const H = 262;
  const s = new Schematic(W, H);
  const val = (k: string) => r.results.find((x) => x.key === k)?.value;
  const pw = typeof val('pw') === 'number' ? (val('pw') as number) : st.pw;
  const ang = typeof val('angle') === 'number' ? (val('angle') as number) : st.angle;
  const pwT = st.solveFor === 'pw' ? 'solved' : '';
  const aT = st.solveFor === 'angle' ? 'solved' : Math.abs(ang) > st.span / 2 + 1e-9 ? 'hl' : '';

  // pulse train: the pulse region (0 … 1.25·t_max) to scale, then a break to the end of the frame
  const x0 = 24;
  const yb = 196;
  const yh = 150;
  const pxPer = 96 / Math.max(1.25 * st.pwMax, pw * 1.05);
  const xp = x0 + Math.min(pw * pxPer, 110);
  const xBreak = x0 + 120;
  const xF = x0 + 160;
  const d = `M ${x0 - 10} ${yb} L ${x0} ${yb} L ${x0} ${yh} L ${xp} ${yh} L ${xp} ${yb} L ${xBreak - 4} ${yb} M ${xBreak + 4} ${yb} L ${xF} ${yb} L ${xF} ${yh} L ${xF + 12} ${yh}`;
  s.shape('path', { d, class: 'sch-body', fill: 'none' });
  s.shape('path', { d: `M ${xBreak - 8} ${yb + 6} L ${xBreak - 2} ${yb - 6} M ${xBreak} ${yb + 6} L ${xBreak + 6} ${yb - 6}`, class: 'sch-body', fill: 'none' });
  s.dim([x0, yh - 12], [xp, yh - 12], `t_p ${pw > 0 ? si(pw, 's', 4) : '—'}`, { tone: pwT, off: 8, anchor: 'start' });
  s.dim([x0, yb + 16], [xF, yb + 16], `T_F ${si(st.frame, 's', 3)} (${si(1 / st.frame, 'Hz', 3)})`, { off: -16 });
  s.text(x0 + 80, 40, 'Pulse command', 'sch-label');
  s.text(x0 + 80, 56, `${si(st.pwMin, 's', 3)} … ${si(st.pwMax, 's', 3)} = ${+st.span.toPrecision(4)}°`, 'sch-hint');
  s.text(x0 + 80, 70, `duty ${+((pw / st.frame) * 100).toPrecision(3)} %`, 'sch-hint');

  // servo body seen from above, horn at the output shaft; 0° = centre = arm pointing up
  const cx = 334;
  const cy = 120;
  s.shape('rect', { x: cx - 52, y: cy - 30, width: 104, height: 92, rx: 6, class: 'sch-block' });
  const R = 74;
  const half = Math.min(st.span / 2, 179);
  const pol = (a: number, rr: number): [number, number] => [cx + rr * Math.sin((a * Math.PI) / 180), cy - rr * Math.cos((a * Math.PI) / 180)];
  const [ax, ay] = pol(-half, R + 12);
  const [bx, by] = pol(half, R + 12);
  s.shape('path', { d: `M ${ax} ${ay} A ${R + 12} ${R + 12} 0 ${half > 90 ? 1 : 0} 1 ${bx} ${by}`, class: 'sch-dim', fill: 'none', 'stroke-dasharray': '3 3' });
  const a = Math.max(-150, Math.min(150, ang)); // drawn angle, clamped so the load stays clear of the labels below
  const [ex, ey] = pol(a, R);
  const [nx, ny] = [Math.cos((a * Math.PI) / 180) * 5, Math.sin((a * Math.PI) / 180) * 5];
  s.shape('path', { d: `M ${cx - nx * 1.6} ${cy - ny * 1.6} L ${ex - nx} ${ey - ny} L ${ex + nx} ${ey + ny} L ${cx + nx * 1.6} ${cy + ny * 1.6} Z`, class: `sch-block ${aT}`.trim() });
  s.shape('circle', { cx, cy, r: 11, class: 'sch-body', fill: 'none' });
  s.shape('line', { x1: cx, y1: cy - R - 18, x2: cx, y2: cy - R - 4, class: 'sch-dim', 'stroke-dasharray': '2 2' });
  // load hanging at the arm end
  const tooHeavy = r.status?.text === 'STALLS';
  s.arrow([ex, ey], [ex, ey + 30], { tone: tooHeavy ? 'hl' : '' });
  const side = a >= 0 ? 'start' : 'end';
  const lx = ex + (a >= 0 ? 10 : -10);
  s.text(lx, ey + 22, `m ${massText(st.mass)}`, `sch-label ${tooHeavy ? 'hl' : ''}`.trim(), side);
  s.text(cx, H - 24, `θ ${+ang.toPrecision(3)}° · r ${si(st.arm, 'm', 3)}`, `sch-label ${aT}`.trim());
  const tl = typeof val('tLoad') === 'number' ? (val('tLoad') as number) : NaN;
  s.text(cx, H - 8, `T_L ${Number.isFinite(tl) ? si(tl, 'N·m', 3) : '—'} of T_s ${si(st.tStall, 'N·m', 3)}`, `sch-value ${tooHeavy ? 'hl' : ''}`.trim());
  s.text(cx, cy - R - 22, `travel ±${+(st.span / 2).toPrecision(3)}° · centre ${si((st.pwMin + st.pwMax) / 2, 's', 3)}`, 'sch-hint'); // above the dashed centre tick of the travel arc
  return s.svg();
}

const massText = (m: number) => (m >= 1 ? `${+m.toPrecision(3)} kg` : `${+(m * 1000).toPrecision(3)} g`);

function industrial(st: ServoState, r: CalcReport): SVGSVGElement {
  const H = 250;
  const s = new Schematic(W, H);
  const d = r.ok ? (r.details as unknown as MoveResult & { j: number; ratio: number }) : undefined;
  const tmT = st.solveFor === 'tm' ? 'solved' : '';
  const fail = (k: string) => (r.results.find((x) => x.key === k)?.tone === 'fail' ? 'hl' : '');

  // motor, shaft, load
  s.block(24, 20, 120, 76, { label: 'Servo motor', value: `J_M ${+(st.jM * 1e4).toPrecision(3)} kg·cm²`, tone: fail('tRms') || fail('tPeak') });
  s.shape('rect', { x: 144, y: 54, width: 136, height: 8, class: 'sch-block' }); // shaft runs into the load
  s.shape('rect', { x: 196, y: 46, width: 16, height: 24, rx: 2, class: 'sch-body', fill: 'none' });
  s.shape('ellipse', { cx: 300, cy: 58, rx: 22, ry: 48, class: 'sch-block' });
  s.text(340, 40, `J_L ${+(st.jL * 1e4).toPrecision(3)} kg·cm²`, `sch-label ${fail('jRatio')}`.trim(), 'start');
  s.text(340, 56, `T_f ${si(st.tF, 'N·m', 3)}`, 'sch-value', 'start');
  s.text(340, 72, `ratio ${d ? +d.ratio.toPrecision(3) : '—'}`, `sch-value ${fail('jRatio')}`.trim(), 'start');
  s.text(84, 110, d ? `T_rms ${si(d.tRms, 'N·m', 3)} · T_pk ${si(d.tPeak, 'N·m', 3)}` : 'T_rms —', `sch-value ${fail('tRms') || fail('tPeak')}`.trim());

  // move profile: speed (top row) and torque (bottom row, zero line in the middle)
  const gx = 40;
  const gw = 380;
  const gy = 180;
  const gh = 34;
  const gyT = 222;
  const tmv = r.results.find((x) => x.key === 'tm')?.value;
  const tm = typeof tmv === 'number' ? tmv : st.tm;
  const cyc = tm + st.dwell;
  const k = gw / Math.max(cyc, 1e-30);
  const ta = st.fa * tm;
  const xs = [0, ta, tm - ta, tm, cyc].map((t) => gx + t * k);
  s.wire([[gx, gy], [gx + gw, gy]]).wire([[gx, gyT], [gx + gw, gyT]]);
  s.shape('path', { d: `M ${xs[0]} ${gy} L ${xs[1]} ${gy - gh} L ${xs[2]} ${gy - gh} L ${xs[3]} ${gy} L ${xs[4]} ${gy}`, class: `sch-body ${fail('nPk')}`.trim(), fill: 'none' });
  s.text(gx - 6, gy - gh / 2 + 4, 'n', `sch-pin ${fail('nPk')}`.trim(), 'end');
  s.text((xs[1] + xs[2]) / 2, gy - gh + 14, d ? `${+(d.wPk / RPM).toPrecision(3)} rpm` : '—', `sch-pin ${fail('nPk')}`.trim());
  if (d) {
    const tmax = Math.max(Math.abs(d.tAcc), Math.abs(d.tDec), Math.abs(d.tRun), 1e-30);
    const ty = (t: number) => gyT - (18 * t) / tmax;
    const seg = [[xs[0], xs[1], d.tAcc], [xs[1], xs[2], d.tRun], [xs[2], xs[3], d.tDec], [xs[3], xs[4], 0]];
    let p = `M ${xs[0]} ${gyT}`;
    for (const [xa, xb, t] of seg) p += ` L ${xa} ${ty(t)} L ${xb} ${ty(t)}`;
    s.shape('path', { d: p + ` L ${xs[4]} ${gyT}`, class: `sch-body ${fail('tPeak')}`.trim(), fill: 'none' });
  }
  s.text(gx - 6, gyT + 4, 'T', `sch-pin ${fail('tPeak')}`.trim(), 'end');
  const lab = (xa: number, xb: number, t: string, tone = '') => {
    if (xb - xa > 26) s.text((xa + xb) / 2, gy + 13, t, `sch-hint ${tone}`.trim());
  };
  lab(xs[0], xs[1], 't_a');
  lab(xs[1], xs[2], 't_c');
  lab(xs[2], xs[3], 't_a');
  lab(xs[3], xs[4], 't_dw');
  s.dim([xs[0], gy - gh - 14], [xs[3], gy - gh - 14], `t_m ${si(tm, 's', 3)} · ${+(st.theta / (2 * Math.PI)).toPrecision(4)} rev`, { tone: tmT, off: 6 });
  return s.svg();
}
