/** Thermocouple Voltage — hot junction, the two alloy legs, the isothermal cold-junction block, copper to the amplifier. */

import type { CalcReport } from '@/core/calc/types';
import { Schematic } from '@/core/schematic/schematic';
import { si } from '@/core/units';
import type { TcState } from './def';
import { LEGS } from './model';

const ok = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const fC = (c: number) => `${c.toFixed(Math.abs(c) < 100 ? 1 : 0).replace('-', '−')} °C`;

export function tcDiagram(s: TcState, r: CalcReport): SVGSVGElement {
  const res = (k: string) => r.results.find((i) => i.key === k)?.value;
  const thot = s.solveFor === 'thot' ? (r.ok ? (res('thot') as number) : NaN) : s.thot;
  const v = s.solveFor === 'v' ? (r.ok ? (res('vMeas') as number) : NaN) : s.vMeas;
  const eHot = r.ok ? (res('eHot') as number) : NaN;
  const eCj = r.ok ? (res('eCj') as number) : NaN;
  const gain = r.ok ? (res('gain') as number) : NaN;
  const vOut = r.ok ? (res('vOut') as number) : NaN;
  const tolHl = r.warnings.some((w) => /tolerance .* is not specified|defines no class/.test(w));
  const [pos, neg] = LEGS[s.tcType];

  const W = 460;
  const sch = new Schematic(W, 288);
  const hx = 44; // hot junction
  const hy = 140;
  const yP = 96; // + leg / upper copper
  const yN = 184; // − leg / lower copper
  const bx = 246; // cold-junction block
  const bw = 58;
  const ax = 404; // amplifier centre

  // process (hot) side
  sch.box(10, 52, 74, 176, `type ${s.tcType}`);
  sch.wire([[hx, hy], [96, yP], [bx + 14, yP]]);
  sch.wire([[hx, hy], [96, yN], [bx + 14, yN]], 'muted');
  sch.dot(hx, hy, s.solveFor === 'thot' ? 'solved' : '');
  sch.text(hx, hy + 28, 'T_hot', `sch-label ${s.solveFor === 'thot' ? 'solved' : tolHl ? 'hl' : ''}`.trim());
  sch.text(hx, hy + 46, ok(thot) ? fC(thot) : '?', `sch-value ${s.solveFor === 'thot' ? 'solved' : tolHl ? 'hl' : ''}`.trim());
  sch.text(165, yP - 8, `+ ${pos}`, 'sch-label');
  sch.text(165, yN + 18, `− ${neg}`, 'sch-label');

  // isothermal cold-junction block with its temperature sensor
  sch.box(bx, 64, bw, 152, 'T_cj');
  sch.dot(bx + 14, yP).dot(bx + 14, yN);
  sch.text(bx + bw / 2, hy - 4, fC(s.tcj), 'sch-value');
  sch.text(bx + bw / 2, hy + 10, 'isothermal', 'sch-hint');

  // copper to the amplifier
  // the gain is inside the triangle; below it the cold-junction compensation adds E(T_cj) − E(T_lo) before the gain
  // (def.ts vOut = G·(V_m + E(T_cj) − E(T_lo)))
  const amp = sch.amp(ax, hy, { size: 54, inside: ok(gain) ? `×${gain.toPrecision(3)}` : '×G' });
  const cjc = r.ok ? -(res('offset') as number) : NaN;
  sch.block(318, 214, 96, 28, { label: 'CJC + offset' });
  sch.arrow([bx + bw / 2, 216], [318, 228], { dashed: true });
  sch.arrow([386, 214], [386, 169]);
  sch.text(366, 256, ok(cjc) ? `adds ${si(cjc, 'V', 4)}` : '', 'sch-value');
  sch.wire([[bx + 14, yP], [ax - 52, yP], [ax - 52, amp.inN[1]], amp.inN]);
  sch.wire([[bx + 14, yN], [ax - 52, yN], [ax - 52, amp.inP[1]], amp.inP]);
  sch.text(bx + bw + 14, yP - 6, 'Cu', 'sch-hint', 'start');
  sch.text(bx + bw + 14, yN + 14, 'Cu', 'sch-hint', 'start');
  const vTone = s.solveFor === 'v' ? 'solved' : '';
  sch.text(bx + bw + 10, hy - 8, 'V_m', `sch-label ${vTone}`.trim(), 'start');
  sch.text(bx + bw + 10, hy + 10, ok(v) ? si(v, 'V', 4) : '?', `sch-value ${vTone}`.trim(), 'start');
  sch.wire([amp.out, [W - 14, hy]]).terminal(W - 14, hy);

  const paren = (x: number) => (x < 0 ? `(${si(x, 'V', 4)})` : si(x, 'V', 4));
  const eq = ok(eHot) && ok(eCj) ? `V_m = E(T_hot) − E(T_cj) = ${si(eHot, 'V', 4)} − ${paren(eCj)}` : 'V_m = E(T_hot) − E(T_cj)';
  sch.text(W / 2, 274, eq, 'sch-hint');
  if (ok(vOut)) sch.text(W - 14, hy + 30, si(vOut, 'V', 3), 'sch-value', 'end');
  return sch.svg();
}
