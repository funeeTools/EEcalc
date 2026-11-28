/** Ripple filter circuit: switcher (ripple source) — R / L / bead — C with ESR and ESL — load. */

import type { CalcReport } from '@/core/calc/types';
import { Schematic } from '@/core/schematic/schematic';
import { si } from '@/core/units';
import type { RippleState } from './def';

export function rippleDiagram(s: RippleState, r: CalcReport): SVGSVGElement {
  const W = 460;
  const sch = new Schematic(W, 230);
  const k = s.solveFor;
  const failed = !r.ok;
  const tone = (key: string) => (k === key ? (failed ? 'hl' : 'solved') : '');
  const val = (key: 'r' | 'l' | 'c', v: string) => (k === key && failed ? '—' : v);
  const yT = 80;
  const yG = 180;
  const bw = 62;
  const xs0 = 10;
  const xL0 = W - 10 - bw;
  sch.block(xs0, yT - 10, bw, yG - yT + 20, { label: 'Switcher', value: [`${si(s.vdc, 'V', 3)} DC`, `${si(s.vin, 'V', 3)} p-p`, `${si(s.fsw, 'Hz', 3)}`], tone: 'muted' });
  sch.block(xL0, yT - 10, bw, yG - yT + 20, { label: 'Load', value: [si(s.iload, 'A', 3), s.load === 'current' ? 'const. I' : 'resistive'], tone: 'muted' });
  sch.wire([[xs0 + bw, yG], [xL0, yG]]);
  const a = 104;
  const b = 196;
  sch.wire([[xs0 + bw, yT], [a, yT]]);
  if (s.topo === 'rc') sch.resistor([a, yT], [b, yT], { body: 44, label: 'R', value: val('r', si(s.r, 'Ω', 4)), tone: tone('r') });
  else if (s.topo === 'lc') sch.inductor([a, yT], [b, yT], { body: 48, label: 'L', value: [val('l', si(s.l, 'H', 4)), `R_dc ${si(s.rdc, 'Ω', 3)}`], tone: tone('l') });
  else {
    // ferrite bead: a filled block on the line
    const xm = (a + b) / 2;
    sch.wire([[a, yT], [xm - 20, yT]]).wire([[xm + 20, yT], [b, yT]]);
    sch.shape('rect', { x: xm - 20, y: yT - 8, width: 40, height: 16, rx: 3, class: 'sch-body', fill: 'var(--sch-fill)' });
    sch.shape('line', { x1: xm - 12, y1: yT - 8, x2: xm - 12, y2: yT + 8, class: 'sch-body' });
    sch.shape('line', { x1: xm + 12, y1: yT - 8, x2: xm + 12, y2: yT + 8, class: 'sch-body' });
    sch.text(xm, yT - 30, 'FB', 'sch-label');
    sch.text(xm, yT - 17, `L_b ${si(s.bL, 'H', 3)} · R_DC ${si(s.bRdc, 'Ω', 3)}`, 'sch-value');
  }
  // capacitor branch: C, ESR, ESL in series
  const xc = 294;
  sch.wire([[b, yT], [xL0, yT]]);
  if (s.damp === 'rc' && s.topo !== 'rc') {
    // damping leg across C: short labels on the leg, values under the rail
    const xd = 228;
    const ym = (yT + yG) / 2;
    sch.dot(xd, yT).dot(xd, yG);
    sch.resistor([xd, yT], [xd, ym], { body: 30, label: 'R_d' });
    sch.capacitor([xd, ym], [xd, yG], { label: 'C_d' });
    const rd = r.results.find((q) => q.key === 'rdUsed');
    sch.text(xd, yG + 20, `R_d ${rd ? rd.display : s.rd != null ? si(s.rd, 'Ω', 3) : 'opt.'} · C_d ${si(s.n * s.c, 'F', 3)}`, 'sch-value');
  }
  sch.dot(xc, yT).dot(xc, yG);
  const y1 = yT + 34;
  const y2 = yT + 66;
  sch.capacitor([xc, yT], [xc, y1], { label: 'C', value: val('c', si(s.c, 'F', 4)), tone: tone('c') });
  sch.resistor([xc, y1], [xc, y2], { body: 22, label: `ESR ${si(s.esr, 'Ω', 3)}` });
  sch.inductor([xc, y2], [xc, yG], { body: 24, label: `ESL ${si(s.esl, 'H', 3)}` });
  sch.terminal(xL0 - 14, yT, '').text(xL0 - 14, yT - 10, 'V_out', 'sch-hint');

  const v = r.results.find((q) => q.key === 'vout');
  sch.text(12, 22, r.ok && v ? `ΔV_out = ${v.display} p-p` : 'ΔV_out = —', `sch-caption ${k === 'vout' ? (failed ? 'hl' : 'solved') : ''}`.trim(), 'start');
  const pk = r.results.find((q) => q.key === 'peak');
  if (r.ok && pk && (pk.value as number) >= 0.05) sch.text(W - 12, 22, `resonance ${pk.display}`, `sch-hint ${(pk.value as number) > 3 ? 'hl' : ''}`.trim(), 'end');
  const f0 = r.results.find((q) => q.key === 'f0' || q.key === 'fc');
  if (r.ok && f0) sch.text(W - 12, 38, `${f0.key === 'f0' ? 'f₀' : 'f_c'} ${f0.display}`, 'sch-hint', 'end');
  sch.text(W / 2, 218, `source R_src ${si(s.rsrc, 'Ω', 3)} · ripple ${s.shape}`, 'sch-hint');
  return sch.svg();
}
