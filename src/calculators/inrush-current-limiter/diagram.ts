/** Inrush limiter circuit: supply (→ rectifier) → NTC or resistor → bulk capacitor → load, with live values. */

import type { CalcReport } from '@/core/calc/types';
import { Schematic } from '@/core/schematic/schematic';
import { si } from '@/core/units';
import type { IclState } from './def';

export function iclCircuit(s: IclState, r: CalcReport): SVGSVGElement {
  const d = r.ok ? (r.details as Record<string, number> | undefined) : undefined;
  const W = 440;
  const top = 56;
  const bot = 176;
  const sch = new Schematic(W, bot + 26);
  const ac = s.supply === 'ac';
  const ntc = s.kind === 'ntc';
  const warn = (re: RegExp) => r.warnings.some((w) => re.test(w));

  // supply
  const xs = 70;
  sch.source(xs, top, bot, { kind: ac ? 'ac' : 'step', label: 'V', value: ac ? `${+s.vIn.toPrecision(4)} V~` : si(s.vIn, 'V', 3), tone: 'muted' });
  let x0 = xs;
  if (ac) {
    sch.wire([[xs, top], [104, top]]).wire([[xs, bot], [104, bot]]);
    sch.block(104, top - 16, 54, bot - top + 32, { label: 'Bridge' });
    x0 = 158;
  }
  sch.text(x0 + 10, bot + 18, `V_pk ${d ? si(d.vpk, 'V', 4) : '—'}`, 'sch-hint', 'start');
  if (s.rSrc > 0) sch.text(x0 + 10, bot - 8, `R_s ${si(s.rSrc, 'Ω', 3)}`, 'sch-hint', 'start');

  // limiter on the top rail
  const xl1 = x0 + 16;
  const xl2 = 250;
  const lTone = s.solveFor === 'r25' ? 'solved' : warn(/more than its rating|above the NTC’s maximum|overloaded/) ? 'hl' : '';
  sch.wire([[x0, top], [xl1, top]]);
  const val = [si(s.r25, 'Ω', 3), d ? `hot ${si(d.rHot, 'Ω', 3)}` : ''].filter(Boolean);
  if (ntc) sch.thermistor([xl1, top], [xl2, top], { label: 'R₂₅', value: val, tone: lTone, body: 40 });
  else sch.resistor([xl1, top], [xl2, top], { label: 'R', value: s.bypass ? [si(s.r25, 'Ω', 3), 'bypassed'] : [si(s.r25, 'Ω', 3)], tone: lTone, body: 40 });

  // bulk capacitor
  const xc = 290;
  const cTone = s.solveFor === 'cBulk' ? 'solved' : '';
  sch.wire([[xl2, top], [xc, top]]).dot(xc, top);
  sch.capacitor([xc, top], [xc, bot], { label: 'C', value: d ? si(d.cBulk, 'F', 3) : si(s.cBulk, 'F', 3), tone: cTone, polarized: true });
  sch.wire([[x0, bot], [xc, bot]]).dot(xc, bot);
  // inrush arrow beside the capacitor
  const pkTone = r.ok ? (r.results.find((x) => x.key === 'iPk')?.tone === 'fail' ? 'hl' : 'solved') : '';
  sch.arrow([xc + 12, top + 8], [xc + 12, top + 36], { tone: pkTone });
  sch.text(xc + 20, top + 20, 'I_pk', `sch-label ${pkTone}`.trim(), 'start');
  sch.text(xc + 20, top + 34, d ? si(d.ipk, 'A', 3) : '—', `sch-value ${pkTone}`.trim(), 'start');

  // load
  const xb = 350;
  const bw = 78;
  sch.wire([[xc, top], [xb + bw / 2, top], [xb + bw / 2, top + 24]]);
  sch.block(xb, top + 24, bw, bot - top - 48, { label: 'Load', value: [si(s.iLoad, 'A', 3), d ? `${si(d.pSteady, 'W', 3)} in R` : ''].filter(Boolean) as string[] });
  sch.wire([[xb + bw / 2, bot - 24], [xb + bw / 2, bot], [xc, bot]]);
  if (d) sch.text(W - 8, 18, `½CV² ${si(d.eLim, 'J', 3)}${d.eRated ? ` / ${si(d.eRated, 'J', 3)}` : ''}`, `sch-label ${warn(/more than its rating/) ? 'hl' : ''}`.trim(), 'end');
  return sch.svg();
}
