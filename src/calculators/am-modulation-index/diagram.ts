/**
 * AM block diagram: carrier oscillator and message tone into the modulator, the output into the load R, and
 * an oscilloscope sketch of the envelope with V_max and V_min marked (clipped at zero when overmodulated).
 */

import type { CalcReport } from '@/core/calc/types';
import { Schematic } from '@/core/schematic/schematic';
import { si } from '@/core/units';
import type { AmState } from './def';

const W = 460;
const H = 232;

export function amDiagram(s: AmState, r: CalcReport): SVGSVGElement {
  const sch = new Schematic(W, H);
  const d = r.ok ? (r.details as { m: number; ac: number; am: number; vmax: number; vmin: number; pc: number; pt: number }) : undefined;
  const failed = !r.ok;
  const tone = (k: string) => (k === s.solveFor ? (failed ? 'hl' : 'solved') : '');
  const show = (k: string, v: string) => (k === s.solveFor && failed ? '—' : v);
  const V = (v: number) => si(v, 'V', 3);
  const m = d ? d.m : Math.max(0, s.m / 100);
  const over = m > 1;

  // ── sources and modulator
  const ac = d ? d.ac : s.ac;
  const am = d ? d.am : s.am;
  sch.block(8, 26, 104, 44, { label: 'Carrier osc.', value: `${si(s.fc, 'Hz', 4)} · A_c ${show('ac', V(ac))}`, tone: s.given === 'amp' ? tone('ac') : '' });
  sch.block(8, 150, 104, 44, { label: 'Message tone', value: `${si(s.fm, 'Hz', 4)} · ${show('am', V(am))}`, tone: s.given === 'amp' ? tone('am') : '' });
  sch.block(124, 90, 76, 44, { label: 'Modulator', value: `m = ${show('m', `${+(m * 100).toPrecision(3)} %`)}`, tone: over ? 'hl' : tone('m') });
  sch.wire([[112, 48], [162, 48]]);
  sch.arrow([162, 48], [162, 90]);
  sch.wire([[112, 172], [162, 172]]);
  sch.arrow([162, 172], [162, 134]);
  // ── output into the load
  sch.arrow([200, 112], [236, 112]);
  sch.wire([[236, 112], [246, 112], [246, 122]]);
  sch.resistor([246, 122], [246, 176], { label: 'R', value: si(s.r, 'Ω', 3), flip: true, body: 30 });
  sch.wire([[246, 176], [246, 186]]);
  sch.ground(246, 186);
  const pTone = s.given === 'power' ? (s.solveFor === 'pt' ? tone('pt') : s.solveFor === 'pc' ? tone('pc') : '') : '';
  sch.text(8, 216, `P_c = ${show('pc', si(d ? d.pc : s.pc, 'W', 3))} · P_t = ${show('pt', si(d ? d.pt : s.pt, 'W', 3))}${over ? ' (ideal)' : ''}`, `sch-value ${pTone}`.trim(), 'start');

  // ── envelope sketch: two message periods, 14 carrier cycles
  const X0 = 276;
  const X1 = 420;
  const Y0 = 112;
  const vTop = d ? d.vmax : 1;
  const k = 70 / Math.max(vTop, 1e-30);
  const n = 400;
  let path = '';
  let up = '';
  let lo = '';
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    const e = Math.max(0, 1 + m * Math.cos(2 * Math.PI * 2 * t)) * (d ? d.ac : 0.5);
    const x = X0 + (X1 - X0) * t;
    path += `${i ? 'L' : 'M'} ${x.toFixed(1)} ${(Y0 - k * e * Math.cos(2 * Math.PI * 14 * t)).toFixed(1)} `;
    up += `${i ? 'L' : 'M'} ${x.toFixed(1)} ${(Y0 - k * e).toFixed(1)} `;
    lo += `${i ? 'L' : 'M'} ${x.toFixed(1)} ${(Y0 + k * e).toFixed(1)} `;
  }
  sch.shape('line', { x1: X0 - 6, y1: Y0, x2: X1 + 4, y2: Y0, class: 'sch-dim' }, 'back');
  if (d) {
    sch.shape('path', { d: path, class: `sch-line ${over ? 'hl' : ''}`.trim(), fill: 'none', 'stroke-width': 1 });
    sch.shape('path', { d: up, class: 'sch-dim', fill: 'none', 'stroke-dasharray': '4 3' });
    sch.shape('path', { d: lo, class: 'sch-dim', fill: 'none', 'stroke-dasharray': '4 3' });
    const yMax = Y0 - k * d.vmax;
    const yMin = Y0 - k * d.vmin;
    sch.shape('line', { x1: X0, y1: yMax, x2: X1 + 6, y2: yMax, class: 'sch-dim', 'stroke-dasharray': '2 3' }, 'back');
    sch.shape('line', { x1: X0, y1: yMin, x2: X1 + 6, y2: yMin, class: 'sch-dim', 'stroke-dasharray': '2 3' }, 'back');
    sch.text(X1 + 9, yMax + 4, 'V_max', `sch-hint ${tone('vmax')}`.trim(), 'start');
    sch.text(X1 + 9, Math.max(yMin + 4, yMax + 18), 'V_min', `sch-hint ${tone('vmin')}`.trim(), 'start');
  }
  const envTone = (k2: 'vmax' | 'vmin') => (s.given === 'env' ? tone(k2) : '');
  sch.text(X0 - 8, 22, `V_max = ${show('vmax', V(d ? d.vmax : s.vmax))}`, `sch-label ${envTone('vmax')}`.trim(), 'start');
  sch.text(X0 - 8, 206, `V_min = ${show('vmin', V(d ? d.vmin : s.vmin))}`, `sch-label ${envTone('vmin')}`.trim(), 'start');
  sch.text(X0 - 8, 222, over ? 'overmodulated: carrier cut off' : 'm = (V_max − V_min) / (V_max + V_min)', `sch-hint ${over ? 'hl' : ''}`.trim(), 'start');
  sch.text(8, 16, 's(t) = A_c (1 + m cos ω_m t) cos ω_c t', 'sch-hint', 'start');
  return sch.svg();
}
