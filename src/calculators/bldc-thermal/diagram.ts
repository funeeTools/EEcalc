/** Winding current (with the duty-cycle sketch) heating the two-body thermal ladder (Diagram tab). */

import type { CalcReport } from '@/core/calc/types';
import { Schematic } from '@/core/schematic/schematic';
import { thermalLadder } from '@/core/schematic/thermal';
import { si } from '@/core/units';
import type { ThermalState } from './def';

const W = 460;
const H = 300;
const degC = (t: number) => `${t.toFixed(1)} °C`;
const secs = (t: number) => (t >= 7200 ? `${(t / 3600).toPrecision(3)} h` : t >= 120 ? `${(t / 60).toPrecision(3)} min` : si(t, 's', 3));

export function thermalDiagram(st: ThermalState, r: CalcReport): SVGSVGElement {
  const s = new Schematic(W, H);
  const d = r.ok ? (r.details as { twRes: number | null; pCu: number | null; rHot: number | null; steady: { ts: number } | null; periodic: { x1: [number, number] } | null }) : undefined;
  const res = (k: string) => r.results.find((x) => x.key === k);
  const solved = st.solveFor;
  const over = r.status?.text === 'RUNAWAY' || (d != null && d.twRes != null && d.twRes > st.tMax + 1e-9);
  const duty = st.profile === 'duty' && st.tOff > 0;
  const iVal = solved === 'iOn' ? (typeof res('iOn')?.value === 'number' ? (res('iOn')!.value as number) : NaN) : st.iOn;
  const iText = Number.isFinite(iVal) ? si(iVal, 'A', 3) : '—';
  const iTone = solved === 'iOn' ? 'solved' : '';

  // current profile sketch
  const x0 = 24;
  const yb = 104;
  const yt = 52;
  s.text(x0, 24, duty ? 'Load: on/off cycle' : 'Load: constant current', 'sch-caption', 'start');
  s.shape('line', { x1: x0, y1: yb, x2: 226, y2: yb, class: 'sch-line muted' });
  if (duty) {
    const per = 64;
    const fOn = Math.min(0.85, Math.max(0.15, st.tOn / (st.tOn + st.tOff)));
    const yOff = st.iOn > 0 ? yb - (yb - yt) * Math.min(1, st.iOff / st.iOn) : yb;
    let pts = `${x0},${yOff}`;
    for (let c = 0; c < 3; c++) {
      const xa = x0 + 4 + c * per;
      pts += ` ${xa},${yOff} ${xa},${yt} ${xa + per * fOn},${yt} ${xa + per * fOn},${yOff}`;
    }
    pts += ` ${x0 + 4 + 3 * per},${yOff}`;
    s.shape('polyline', { points: pts, class: `sch-line ${iTone}`.trim(), fill: 'none' });
    s.text(x0 + 4 + (per * fOn) / 2, yt - 6, `I ${iText}`, `sch-value ${iTone}`.trim());
    s.text(x0, yb + 16, `t_on ${secs(st.tOn)} · t_off ${secs(st.tOff)}${st.iOff > 0 ? ` · I_off ${si(st.iOff, 'A', 3)}` : ''}`, 'sch-hint', 'start');
  } else {
    s.shape('polyline', { points: `${x0},${yb} ${x0 + 6},${yb} ${x0 + 6},${yt} 220,${yt}`, class: `sch-line ${iTone}`.trim(), fill: 'none' });
    s.text(120, yt - 6, `I ${iText}`, `sch-value ${iTone}`.trim());
  }

  // the winding: current through R(ϑ)
  const yw = 176;
  s.terminal(30, yw).terminal(206, yw, undefined, 'start');
  s.wire([[30, yw], [76, yw]]).wire([[160, yw], [206, yw]]);
  s.resistor([76, yw], [160, yw], { label: 'R_LL(ϑ_W)', value: d?.rHot != null ? si(d.rHot, 'Ω', 3) : si(st.r25, 'Ω', 3), tone: over ? 'hl' : '' });
  s.arrow([40, yw - 12], [66, yw - 12], { tone: iTone });
  s.text(30, yw + 26, st.conv === 'sine' ? 'P_Cu = 1.5·I²·R_LL(ϑ_W)' : 'P_Cu = I²·R_LL(ϑ_W)', 'sch-hint', 'start');

  // thermal circuit on the right (style guide §7a)
  const lx = 246;
  const ly = 4;
  const lw = 210;
  const lh = H - 8;
  const twTone = solved === 'tw' ? 'solved' : over ? 'hl' : '';
  const twText = d?.twRes != null ? degC(d.twRes) : r.status?.text === 'RUNAWAY' ? 'runaway' : '—';
  const tsVal = d ? (d.periodic ? d.periodic.x1[1] : d.steady?.ts) : undefined;
  const taVal = solved === 'ta' ? (typeof res('ta')?.value === 'number' ? (res('ta')!.value as number) : NaN) : st.ta;
  const lad = thermalLadder(s, {
    x: lx,
    y: ly,
    w: lw,
    h: lh,
    hint: `ϑ_max ${st.tMax.toFixed(0)} °C`,
    column: 0.5,
    source: { label: 'P_Cu', value: d?.pCu != null ? si(d.pCu, 'W', 3) : '—', tone: over ? 'hl' : '' },
    steps: [
      { label: 'R_th1', value: [`${st.rth1.toPrecision(3)} K/W`, `τ_w ${secs(st.tauW)}`] },
      { label: 'R_th2', value: [`${st.rth2.toPrecision(3)} K/W`, `τ_s ${secs(st.tauS)}`] },
    ],
    nodes: [
      // no third line here: it would run into the heat-source block below the node
      { name: duty ? 'T_W,peak' : 'T_W', temp: twText, tone: twTone },
      { name: 'T_H', temp: tsVal != null ? degC(tsVal) : '—', note: duty ? 'end of on' : undefined },
      { name: 'T_A', temp: Number.isFinite(taVal) ? degC(taVal) : '—', tone: solved === 'ta' ? 'solved' : '' },
    ],
  });
  const [ex, ey] = lad.sourceIn;
  s.shape('path', { d: `M 222 ${yw + 4} L 222 ${ey} L ${ex - 3} ${ey}`, class: `sch-arrow dashed ${over ? 'hl' : ''}`.trim(), fill: 'none' }, 'back');
  s.arrow([ex - 14, ey], [ex - 2, ey], { tone: over ? 'hl' : '', dashed: true });
  // other losses (iron, friction) enter at the housing node; its height follows thermalLadder's layout
  if (st.po > 0) {
    const yAmb = ly + 44;
    const yJ = ly + lh - 10 - 26 - 16;
    const yH = yJ - (yJ - yAmb) / 2;
    s.arrow([lad.column + 56, yH], [lad.column + 5, yH], { dashed: true });
    s.text(lad.column + 12, yH + 16, `P_o ${si(st.po, 'W', 3)}`, 'sch-value', 'start');
  }
  s.text(216, (yw + ey) / 2, 'heat', 'sch-hint', 'end');
  return s.svg();
}
