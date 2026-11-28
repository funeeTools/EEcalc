/**
 * ESD clamp selection circuit: the strike at the connector pin, the analysed candidate (TVS, polymer /
 * varistor, or steering diodes to V_DD with a supply clamp), the series resistor and the IC with its own pin
 * clamp, with the currents each path takes at the first peak.
 */

import type { CalcReport } from '@/core/calc/types';
import { Schematic } from '@/core/schematic/schematic';
import { si } from '@/core/units';
import { type ClampState, KIND_LABEL } from './def';

export function clampDiagram(s: ClampState, r: CalcReport): SVGSVGElement {
  const sch = new Schematic(460, 268);
  const y = 128;
  const pick = Math.min(Math.max(Number(s.pick) || 1, 1), s.cands.length) - 1;
  const c = s.cands[pick];
  const get = (k: string) => (r.ok ? r.results.find((x) => x.key === k) : undefined);
  const iic = get('iic');
  const iTone = iic?.tone === 'fail' ? 'hl' : '';
  const rsTone = s.solveFor === 'rs' ? (r.ok ? 'solved' : 'hl') : '';

  // strike
  sch.terminal(22, y);
  sch.text(22, y + 20, 'pin', 'sch-hint', 'middle');
  sch.text(14, y + 40, `ESD ${si(s.vEsd, 'V', 3)}`, 'sch-label', 'start');
  sch.text(14, y + 54, s.mode, 'sch-hint', 'start');
  const ip = get('ip');
  sch.arrow([30, y - 16], [74, y - 16]);
  sch.text(30, y - 22, ip ? `I_p ${ip.display}` : 'I_p —', 'sch-hint', 'start');
  sch.wire([[26, y], [236, y]]);

  // the candidate at the line node
  const xc = 110;
  sch.dot(xc, y);
  const v0 = c.kind === 'steer' ? s.vdd + c.vOff : c.v0;
  const name = c.part.replace(/^(TVS|Steering|Polymer) · /, '');
  const iClamp = get('iClamp');
  if (c.kind === 'steer') {
    // lower diode from ground, upper diode to V_DD, supply clamp on the rail
    sch.diode([xc, y + 74], [xc, y + 14]);
    sch.wire([[xc, y], [xc, y + 14]]).wire([[xc, y + 74], [xc, y + 84]]);
    sch.ground(xc, y + 84);
    sch.diode([xc, y - 10], [xc, y - 64]);
    sch.wire([[xc, y], [xc, y - 10]]);
    sch.wire([[xc, y - 64], [xc + 30, y - 64]]);
    sch.diode([xc + 92, y - 64], [xc + 30, y - 64], { kind: 'zener', label: 'supply clamp' });
    sch.wire([[xc + 92, y - 64], [xc + 104, y - 64], [xc + 104, y - 54]]);
    sch.ground(xc + 104, y - 54);
    sch.text(xc - 8, y - 60, `V_DD ${si(s.vdd, 'V', 3)}`, 'sch-label', 'end');
  } else if (c.kind === 'tvs') {
    sch.diode([xc, y + 74], [xc, y + 14], { kind: 'zener' });
    sch.wire([[xc, y], [xc, y + 14]]).wire([[xc, y + 74], [xc, y + 84]]);
    sch.ground(xc, y + 84);
  } else {
    sch.thermistor([xc, y + 14], [xc, y + 74], { tag: 'V' });
    sch.wire([[xc, y], [xc, y + 14]]).wire([[xc, y + 74], [xc, y + 84]]);
    sch.ground(xc, y + 84);
  }
  // candidate labels right of the clamp, below the line
  const lx = xc + 20;
  sch.text(lx, y + 26, `${pick + 1} · ${KIND_LABEL[c.kind]}`, 'sch-label', 'start');
  sch.text(lx, y + 41, name, 'sch-hint', 'start');
  sch.text(lx, y + 56, `V_0 ${si(v0, 'V', 3)} · R ${si(c.r1, 'Ω', 3)}`, 'sch-value', 'start');
  sch.text(lx, y + 71, `C ${si(c.c, 'F', 3)}`, 'sch-value', 'start');
  if (iClamp) sch.text(lx, y + 86, `I_clamp ${iClamp.display}`, 'sch-value', 'start');

  // series resistor and the IC
  sch.resistor([236, y], [296, y], { label: 'R_s', value: s.solveFor === 'rs' && !r.ok ? '—' : si(s.rs, 'Ω', 3), tone: rsTone });
  sch.wire([[296, y], [372, y]]);
  sch.box(326, 52, 124, 172, 'IC', iTone);
  sch.dot(372, y);
  sch.diode([372, 196], [372, 140], { kind: 'zener', tone: iTone });
  sch.wire([[372, y], [372, 140]]).wire([[372, 196], [372, 206]]);
  sch.ground(372, 206);
  sch.text(388, 160, `V_int ${si(s.vInt, 'V', 3)}`, 'sch-value', 'start');
  sch.text(388, 175, `R_int ${si(s.rInt, 'Ω', 3)}`, 'sch-value', 'start');
  sch.text(338, 86, `I_IC ${iic ? iic.display : '—'}`, `sch-label ${s.solveFor === 'iic' ? (iTone || 'solved') : iTone}`.trim(), 'start');
  sch.text(338, 102, `HBM ${si(s.hbm, 'V', 3)} ≈ ${si(s.hbm / 1500, 'A', 3)}`, 'sch-hint', 'start');
  sch.text(338, 116, '(indicative guide)', 'sch-hint', 'start');
  sch.arrow([300, y - 10], [340, y - 10], { tone: iTone });

  // verdict
  const best = get('best');
  sch.text(14, 256, best && best.value != null ? `first to pass: ${best.display}` : 'no candidate passes every check', `sch-caption ${best && best.value != null ? '' : 'hl'}`.trim(), 'start');
  const cm = get('cMax');
  if (cm) sch.text(446, 256, `C budget ${cm.display}`, 'sch-hint', 'end');
  return sch.svg();
}
