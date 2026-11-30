/** Load-cell amplifier — page module: def + theory + the signal chain (load-cell bridge → amplifier → ADC). */

import type { CalcModule } from '@/core/calc/page';
import type { CalcReport } from '@/core/calc/types';
import { si } from '@/core/units';
import { type ArmDraw, bridgeDiagram } from '../wheatstone-bridge/diagram';
import { def, type LoadCellState } from './def';
import { AMPS } from './model';
import { theory } from './theory';

const U_MASS: Record<string, number> = { kg: 1, g: 1e-3, t: 1e3, lb: 0.45359237 };
/** A mass (kg) in the unit the user chose for that field. */
const inUnit = (kg: number, unit: string) => `${+(kg / (U_MASS[unit] ?? 1)).toPrecision(4)} ${U_MASS[unit] ? unit : 'kg'}`;

function circuit(s: LoadCellState, r: CalcReport): SVGSVGElement {
  const num = (k: string): number | undefined => {
    const x = r.results.find((i) => i.key === k)?.value;
    return typeof x === 'number' ? x : undefined;
  };
  const vex = s.solveFor === 'vex' ? num('vex') : s.vex;
  const g = s.solveFor === 'gain' ? num('gain') : s.gain;
  const fill = s.solveFor === 'fill' ? num('fill') : s.fill;
  const tags = ['+ε', '−ε', '+ε', '−ε'];
  const arms = tags.map((tag, i): ArmDraw => ({ name: ['R₁', 'R₂', 'R₃', 'R₄'][i], tag, value: si(s.rb, 'Ω', 3), variable: true })) as [ArmDraw, ArmDraw, ArmDraw, ArmDraw];
  const d = r.ok ? (r.details as { readout: { code: number; clipped: boolean; vAmp: number }; rg: number | null; vref: number }) : null;
  const vo = vex != null && r.ok ? (s.sens * vex * s.load) / s.cap : undefined;
  const p = AMPS[s.amp] ?? AMPS.generic;
  const fillHl = fill != null && fill > 100;
  return bridgeDiagram({
    arms,
    exc: { kind: 'v', value: vex != null && r.ok ? si(vex, 'V', 4) : '?', tone: s.solveFor === 'vex' ? 'solved' : '' },
    vo: vo != null ? si(vo, 'V', 4) : '?',
    amp: {
      name: s.amp === 'generic' ? 'In-amp' : p.label,
      gain: `G = ${g != null && r.ok ? +g.toPrecision(4) : '?'}`,
      tone: s.solveFor === 'gain' ? 'solved' : '',
      extra: d?.rg != null && p.b != null ? `R_G ${si(d.rg, 'Ω', 3)}` : undefined,
      adc: { bits: `${s.bits}-bit`, ref: s.ratiometric ? `ref ${+s.kref.toPrecision(3)}·E` : `ref ${si(s.vref, 'V', 3)}`, code: d ? `code ${d.readout.code}` : undefined, tone: d?.readout.clipped || fillHl ? 'hl' : '' },
    },
    hint: `${inUnit(s.cap, s.capUnit)} cell · ${+(s.sens * 1e3).toPrecision(3)} mV/V · load ${inUnit(s.load, s.loadUnit)} · fill ${fill != null && r.ok ? +fill.toPrecision(3) : '?'} %`,
    hintTone: fillHl ? 'hl' : s.solveFor === 'fill' ? 'solved' : '',
  });
}

const mod: CalcModule = {
  def,
  theory,
  diagram: { title: 'Circuit', draw: (s: LoadCellState, r) => circuit(s, r) },
};

export default mod;
