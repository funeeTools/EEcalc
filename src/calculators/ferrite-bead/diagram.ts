/**
 * Ferrite bead filter: the bead drawn as its equivalent circuit (R_dc, then L ∥ R_ac ∥ C_p) in a dashed box,
 * the decoupling capacitor with ESR/ESL, the damping network for the chosen option, and the load.
 */

import type { CalcReport } from '@/core/calc/types';
import { Schematic } from '@/core/schematic/schematic';
import { si } from '@/core/units';
import type { BeadState } from './def';
import { beadOf } from './def';

export function beadDiagram(s: BeadState, r: CalcReport): SVGSVGElement {
  const sch = new Schematic(460, 276);
  const y = 128; // main line
  const yG = 236; // ground rail
  const b = beadOf(s);
  const d = r.ok ? (r.details as { lEff: number; kL: number; peak: { g: number; f: number } }) : null;
  const solvedRd = s.solveFor === 'rd' && s.damping !== 'none';
  const rdTone = solvedRd ? (r.ok ? 'solved' : 'hl') : '';
  const over = s.idc > s.irated;

  // source side
  sch.terminal(20, y);
  sch.text(14, 210, `source R_s ${si(s.rs, 'Ω', 3)}`, 'sch-hint', 'start');
  sch.wire([[24, y], [44, y]]);

  // bead equivalent circuit
  const bx0 = 40;
  const bx1 = 206;
  sch.box(bx0, 52, bx1 - bx0, 140, undefined, over ? 'hl' : '');
  const xa = 100;
  const xb = 196;
  sch.resistor([44, y], [xa, y], { label: 'R_dc', value: si(s.rdc, 'Ω', 3), body: 30, tone: over ? 'hl' : '' });
  sch.wire([[xa, 80], [xa, 172]]).wire([[xb, 80], [xb, 172]]);
  sch.dot(xa, y).dot(xb, y);
  const lTxt = b ? (d && d.kL < 1 ? `L ${si(b.l, 'H', 3)} → ${si(d.lEff, 'H', 3)}` : `L ${si(b.l, 'H', 3)}`) : 'L —';
  sch.inductor([xa, 80], [xb, 80], { label: lTxt, body: 40 });
  sch.resistor([xa, y], [xb, y], { label: b ? `R_ac ${si(b.rac, 'Ω', 3)}` : 'R_ac —', body: 34 });
  sch.capacitor([xa, 172], [xb, 172], { label: b ? `C_p ${si(b.cp, 'F', 3)}` : 'C_p —', flip: true });
  sch.text((bx0 + bx1) / 2, 230, s.preset !== 'Custom' ? s.preset.split(' · ')[0] : 'ferrite bead model', 'sch-hint');

  // R_d across the bead
  if (s.damping === 'par') {
    sch.wire([[32, y], [32, 34], [100, 34]], rdTone);
    sch.wire([[150, 34], [216, 34], [216, y]], rdTone);
    sch.resistor([100, 34], [150, 34], { label: `R_d ${solvedRd && !r.ok ? '—' : si(s.rd, 'Ω', 3)}`, body: 30, tone: rdTone });
    sch.dot(32, y).dot(216, y);
  }

  // main line to the load
  const xc = 236;
  const xd = 342;
  const xl = 428;
  sch.wire([[bx1, y], [xl, y]]);
  sch.wire([[xc, yG], [xl, yG]]);
  sch.ground((xc + xl) / 2, yG + 4);

  if (s.c > 0) {
    sch.dot(xc, y);
    const capLines = [si(s.c, 'F', 3), `ESR ${si(s.esr, 'Ω', 3)}`, `ESL ${si(s.esl, 'H', 3)}`];
    if (s.damping === 'esr') {
      sch.resistor([xc, y], [xc, 182], { label: `R_d ${solvedRd && !r.ok ? '—' : si(s.rd, 'Ω', 3)}`, tone: rdTone });
      sch.capacitor([xc, 182], [xc, yG], { label: 'C', value: capLines });
    } else sch.capacitor([xc, y], [xc, yG], { label: 'C', value: capLines });
  } else sch.text(xc + 6, 190, 'no capacitor', 'sch-hint', 'start');

  if (s.damping === 'rc') {
    sch.dot(xd, y);
    sch.resistor([xd, y], [xd, 182], { label: 'R_d', value: solvedRd && !r.ok ? '—' : si(s.rd, 'Ω', 3), tone: rdTone });
    sch.capacitor([xd, 182], [xd, yG], { label: 'C_d', value: si(s.cd, 'F', 3) });
  }

  sch.resistor([xl, y], [xl, yG], { tone: 'muted' });
  sch.text(452, y - 12, `R_L ${si(s.rl, 'Ω', 3)}`, 'sch-label', 'end');
  sch.text(452, y - 26, 'load', 'sch-hint', 'end');

  // the answer
  if (d && s.c > 0) {
    const g = d.peak.g;
    sch.text(20, 266, g > 0.05 ? `peak ${g.toFixed(1)} dB at ${si(d.peak.f, 'Hz', 3)}` : 'no resonance peaking', `sch-caption ${s.solveFor !== 'rd' || s.damping === 'none' ? 'solved' : ''}`.trim(), 'start');
  } else if (!r.ok) sch.text(20, 266, 'no answer for these inputs', 'sch-caption hl', 'start');
  sch.text(440, 266, `I_dc ${si(s.idc, 'A', 3)} of ${si(s.irated, 'A', 3)} rated`, `sch-hint ${over ? 'hl' : ''}`.trim(), 'end');
  return sch.svg();
}
