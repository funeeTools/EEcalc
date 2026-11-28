/** DM filter circuit: LISN — C_x — L_DM (+ CMC leakage) — C_in (+ R_d–C_d damping) — converter. */

import type { CalcReport } from '@/core/calc/types';
import { Schematic } from '@/core/schematic/schematic';
import { si } from '@/core/units';
import type { DmState } from './def';

type Slot = 'X' | 'L' | 'C' | 'D';
const WIDTH: Record<Slot, number> = { X: 80, L: 84, C: 88, D: 60 };

export function dmDiagram(s: DmState, r: CalcReport): SVGSVGElement {
  const W = 460;
  const sch = new Schematic(W, 236);
  const k = s.solveFor;
  const failed = !r.ok;
  const solvedTone = failed ? 'hl' : 'solved';
  const yT = 78;
  const yG = 178;
  const bw = 62;
  const xs0 = 10;
  const xR0 = W - 10 - bw;
  const slots: Slot[] = [...(s.cx > 0 || k === 'cx' ? (['X'] as Slot[]) : []), 'L', 'C', ...(s.damp === 'rc' ? (['D'] as Slot[]) : [])];
  const total = slots.reduce((a, x) => a + WIDTH[x], 0);
  let x = xs0 + bw + (xR0 - xs0 - bw - total) / 2;
  const lisnName = s.lisn === 'amn50' ? '50 µH' : s.lisn === 'an5' ? '5 µH' : '50 Ω';
  sch.block(xs0, yT - 10, bw, yG - yT + 20, { label: 'LISN', value: ['2 lines', lisnName], tone: 'muted' });
  sch.block(xR0, yT - 10, bw, yG - yT + 20, { label: s.topo === 'buck' ? 'Buck' : 'Boost', value: [`${si(s.vin, 'V', 3)} in`, `${si(s.fsw, 'Hz', 3)}`], tone: 'muted' });
  sch.wire([[xs0 + bw, yG], [xR0, yG]]);
  let xPrev = xs0 + bw;
  const stab = r.results.find((q) => q.key === 'stab');
  const unstable = r.ok && stab != null && (stab.value as number) < 0;
  for (const slot of slots) {
    const w = WIDTH[slot];
    if (slot === 'L') {
      const a = x + 10;
      const b = x + w - 10;
      sch.wire([[xPrev, yT], [a, yT]]);
      const val = k === 'ldm' && failed ? '—' : si(s.ldm, 'H', 4);
      sch.inductor([a, yT], [b, yT], { body: 44, label: `L_DM ${val}`, tone: k === 'ldm' ? solvedTone : unstable ? 'hl' : '' });
      if (s.lleak > 0) sch.text((a + b) / 2, yT + 22, `+ L_lk ${si(s.lleak, 'H', 3)}`, 'sch-value');
      xPrev = b;
    } else {
      const xc = x + 18;
      sch.wire([[xPrev, yT], [xc, yT]]);
      sch.dot(xc, yT).dot(xc, yG);
      if (slot === 'X') sch.capacitor([xc, yT], [xc, yG], { label: `C_x ${k === 'cx' && failed ? '—' : si(s.cx, 'F', 4)}`, tone: k === 'cx' ? solvedTone : '' });
      else if (slot === 'C') sch.capacitor([xc, yT], [xc, yG], { label: `C_in ${si(s.cin, 'F', 3)}` });
      else {
        const ym = (yT + yG) / 2;
        const rd = r.results.find((q) => q.key === 'rdUsed');
        sch.resistor([xc, yT], [xc, ym], { body: 30, label: 'R_d' });
        sch.capacitor([xc, ym], [xc, yG], { label: 'C_d' });
        sch.text(xc, yG + 22, `R_d ${rd ? rd.display : s.rd != null ? si(s.rd, 'Ω', 3) : 'opt.'} · C_d ${si(s.cd, 'F', 3)}`, 'sch-value');
      }
      xPrev = xc;
    }
    x += w;
  }
  sch.wire([[xPrev, yT], [xR0, yT]]);
  // current arrow: noise flows from the converter toward the LISN
  sch.arrow([xR0 - 6, yT - 26], [xR0 - 52, yT - 26], { tone: 'muted' });
  sch.text(xR0 - 4, yT - 34, 'noise', 'sch-hint', 'end');

  const m = r.results.find((q) => q.key === 'margin');
  const head = r.ok && m ? (m.value == null ? `${s.std}: no in-band harmonic` : `margin ${m.display} to ${s.std}`) : `margin to ${s.std}: —`;
  sch.text(12, 20, head, `sch-caption ${failed || (m && (m.value as number) < 0) ? 'hl' : k === 'margin' ? 'solved' : ''}`.trim(), 'start');
  if (stab && r.ok) sch.text(W - 12, 20, `stability ${stab.display}`, `sch-hint ${(stab.value as number) < 6 ? 'hl' : ''}`.trim(), 'end');
  sch.text(W / 2, 222, `ESR_in ${si(s.esrIn, 'Ω', 3)} · ESL_x ${si(s.eslX, 'H', 3)} · R_dc ${si(s.rdc, 'Ω', 3)} · C_p ${si(s.cp, 'F', 3)}`, 'sch-hint');
  return sch.svg();
}
