/** EMI filter LC circuit: source and load (muted), the LC / CL / π / T section and the optional R_d–C_d damping leg. */

import type { CalcReport } from '@/core/calc/types';
import { Schematic } from '@/core/schematic/schematic';
import { si } from '@/core/units';
import { type LcState, TOPOS } from './def';
import { r0Of, rdOptimum } from './model';

type Slot = 'L' | 'C' | 'D';
const SEQ: Record<LcState['topo'], Slot[]> = { lc: ['L', 'C', 'D'], cl: ['D', 'C', 'L'], pi: ['C', 'L', 'C', 'D'], t: ['L', 'C', 'D', 'L'] };
const WIDTH: Record<Slot, number> = { L: 80, C: 76, D: 76 };

export function lcDiagram(s: LcState, r: CalcReport): SVGSVGElement {
  const W = 460;
  const sch = new Schematic(W, 236);
  const k = s.solveFor;
  const failed = !r.ok;
  const solvedTone = failed ? 'hl' : 'solved';
  const yT = 78;
  const yG = 178;
  const xs0 = 10;
  const bw = 62;
  const xL0 = W - 10 - bw;
  const slots = SEQ[s.topo].filter((x) => x !== 'D' || s.damp === 'rc');
  const total = slots.reduce((a, x) => a + WIDTH[x], 0);
  const free = xL0 - (xs0 + bw);
  let x = xs0 + bw + (free - total) / 2;

  sch.block(xs0, yT - 10, bw, yG - yT + 20, { label: 'Source', value: `R_s ${si(s.rs, 'Ω', 3)}`, tone: 'muted' });
  sch.block(xL0, yT - 10, bw, yG - yT + 20, { label: 'Load', value: `R_l ${si(s.rl, 'Ω', 3)}`, tone: 'muted' });
  sch.wire([[xs0 + bw, yG], [xL0, yG]]);
  let xPrev = xs0 + bw;
  const lTone = k === 'l' ? solvedTone : '';
  const cTone = k === 'c' ? solvedTone : '';
  const lVal = k === 'l' && failed ? '—' : si(s.l, 'H', 4);
  const cVal = k === 'c' && failed ? '—' : si(s.c, 'F', 4);
  for (const slot of slots) {
    const w = WIDTH[slot];
    if (slot === 'L') {
      const a = x + 10;
      const b = x + w - 10;
      sch.wire([[xPrev, yT], [a, yT]]);
      sch.inductor([a, yT], [b, yT], { body: 44, label: 'L', value: lVal, tone: lTone });
      xPrev = b;
    } else {
      const xc = x + 18;
      sch.wire([[xPrev, yT], [xc, yT]]);
      sch.dot(xc, yT).dot(xc, yG);
      if (slot === 'C') {
        sch.capacitor([xc, yT], [xc, yG], { label: 'C', value: cVal, tone: cTone });
      } else {
        const ym = (yT + yG) / 2;
        const rd = s.rd ?? rdOptimum(r0Of(s.l, s.c), s.n);
        // short labels on the leg, values under the rail (long values ran into the Load block on π, review 2026-11-28)
        sch.resistor([xc, yT], [xc, ym], { body: 30, label: 'R_d' });
        sch.capacitor([xc, ym], [xc, yG], { label: 'C_d' });
        sch.text(xc, yG + 22, `R_d ${si(rd, 'Ω', 3)} · C_d ${si(s.n * s.c, 'F', 3)}`, 'sch-value');
      }
      xPrev = xc;
    }
    x += w;
  }
  sch.wire([[xPrev, yT], [xL0, yT]]);

  // header: the answer, and the section's corner
  const il = r.results.find((q) => q.key === 'il');
  const head = r.ok && il ? `IL = ${il.display} at ${si(s.f, 'Hz', 4)}` : `IL at ${si(s.f, 'Hz', 4)}: —`;
  sch.text(12, 20, head, `sch-caption ${k === 'il' ? (failed ? 'hl' : 'solved') : ''}`.trim(), 'start');
  const f0 = r.results.find((q) => q.key === 'f0');
  const pk = r.results.find((q) => q.key === 'peak');
  const name = TOPOS.find((t) => t.value === s.topo)!.label.split(':')[0];
  sch.text(W - 12, 20, `${name}${f0 ? ` · f₀ ${f0.display}` : ''}`, 'sch-hint', 'end');
  if (pk && pk.value != null && (pk.value as number) >= 0.05) sch.text(W - 12, 36, `resonance peak ${pk.display}`, `sch-hint ${(pk.value as number) > 3 ? 'hl' : ''}`.trim(), 'end');
  sch.text(W / 2, 222, `R_dc ${si(s.rdc, 'Ω', 3)} · C_p ${si(s.cp, 'F', 3)} · ESR ${si(s.esr, 'Ω', 3)} · ESL ${si(s.esl, 'H', 3)}`, 'sch-hint');
  return sch.svg();
}
