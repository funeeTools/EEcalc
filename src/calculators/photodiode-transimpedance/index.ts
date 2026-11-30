/** Photodiode Transimpedance Amplifier — page module: def + theory + the TIA schematic with live values. */

import type { CalcModule } from '@/core/calc/page';
import type { CalcReport } from '@/core/calc/types';
import { Schematic } from '@/core/schematic/schematic';
import { si } from '@/core/units';
import { type TiaState, def } from './def';
import { theory } from './theory';

const ok = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

export function circuit(st: TiaState, r: CalcReport): SVGSVGElement {
  const s: TiaState = (r.ok && (r.details?.state as TiaState)) || st;
  const d = r.ok ? (r.details as { ip: number; ci: number; pm: number; vTot: number; ngHf: number }) : null;
  const v = (x: unknown, unit: string, solved: boolean) => (ok(x) && (!solved || r.ok) ? si(x, unit, 3) : '?');
  const sch = new Schematic(460, ok(st.vbias) && st.vbias > 0 ? 332 : 290);
  const tRf = s.solveFor === 'rf' ? 'solved' : '';
  const tCf = s.cfMode !== 'manual' ? 'solved' : '';
  const tAmp = s.solveFor === 'gbw' ? 'solved' : d && d.ngHf < s.gmin ? 'hl' : '';
  const p = sch.amp(260, 170, { size: 70, opamp: true, label: s.opamp !== 'Custom' ? s.opamp : 'op-amp', value: `GBW ${v(s.gbw, 'Hz', !!tAmp)}`, tone: tAmp });
  const xN = 190;
  const xO = 330;
  const yR = 40;
  const yC = 96;
  // feedback R_f ∥ C_f
  sch.wire([[xN, p.inN[1]], p.inN]).wire([[xN, p.inN[1]], [xN, yR]]).wire([[xO, p.out[1]], [xO, yR]]);
  sch.resistor([xN, yR], [xO, yR], { label: 'R_f', value: v(s.rf, 'Ω', !!tRf), tone: tRf });
  sch.capacitor([xN, yC], [xO, yC], { label: 'C_f', value: ok(s.cf) && s.cf === 0 && tCf ? 'none needed' : v(s.cf, 'F', !!tCf), tone: tCf });
  sch.dot(xN, yC).dot(xO, yC).dot(xN, p.inN[1]).dot(xO, p.out[1]);
  // output
  sch.wire([p.out, [392, p.out[1]]]).terminal(392, p.out[1]).text(392, p.out[1] + 20, 'V_out', 'sch-label');
  // + input to ground
  sch.wire([p.inP, [205, p.inP[1]], [205, 212]]).ground(205, 212);
  // photodiode: cathode to the summing node, anode to ground
  const xD = 140;
  sch.wire([[xD, 190], [xD, p.inN[1]], [xN, p.inN[1]]]);
  sch.diode([xD, 250], [xD, 190]);
  ['PD', `C_d ${v(s.cd, 'F', false)}`, `I_p ${d ? si(d.ip, 'A', 3) : '?'}`].forEach((t, i) => sch.text(xD - 20, 234 + i * 14, t, i ? 'sch-value' : 'sch-label', 'end'));
  if (ok(s.vbias) && s.vbias > 0) {
    // reverse bias: the cathode sits at the virtual ground, so the anode is taken to −V_R
    sch.sourceBetween([xD, 316], [xD, 256], { label: `−${si(s.vbias, 'V', 3)}`, value: 'V_R' });
    sch.wire([[xD, 250], [xD, 256]]).ground(xD, 316);
  } else {
    sch.wire([[xD, 250], [xD, 258]]).ground(xD, 258);
    sch.text(xD + 14, 268, '0 V (photovoltaic)', 'sch-hint', 'start');
  }
  sch.arrow([78, 180], [127, 211]).arrow([72, 198], [127, 224]);
  sch.text(20, 166, `P_opt ${v(s.popt, 'W', false)}`, 'sch-value', 'start');
  sch.text(xD + 8, 170, `C_i ${d ? si(d.ci, 'F', 3) : '?'}`, 'sch-value', 'start');
  // results column
  const lines: [string, string][] = [
    [`V_out ${v(s.vout, 'V', s.solveFor === 'vout')}`, s.solveFor === 'vout' ? 'solved' : ''],
    [`f_−3dB ${v(s.bw, 'Hz', s.solveFor !== 'gbw')}`, s.solveFor !== 'gbw' ? 'solved' : ''],
    [`φ_m ${d && ok(d.pm) ? `${d.pm.toFixed(0)}°` : '?'}`, d && d.pm < 35 ? 'hl' : ''],
    [`v_n ${d && ok(d.vTot) ? si(d.vTot, 'V', 3) : '?'} rms`, ''],
  ];
  lines.forEach(([t, c], i) => sch.text(346, 120 + i * 15 - 60, t, `sch-value ${c}`.trim(), 'start'));
  return sch.svg();
}

const mod: CalcModule = {
  def,
  theory,
  diagram: { title: 'Circuit', draw: (s: TiaState, r) => circuit(s, r) },
};
export default mod;
