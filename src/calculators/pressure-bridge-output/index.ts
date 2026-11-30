/** Pressure-sensor bridge — page module: def + theory + the sensor bridge with its excitation and output. */

import type { CalcModule } from '@/core/calc/page';
import type { CalcReport } from '@/core/calc/types';
import { si } from '@/core/units';
import { type ArmDraw, bridgeDiagram } from '../wheatstone-bridge/diagram';
import { def, type PressureState } from './def';
import { theory } from './theory';

const U_P: Record<string, number> = { kPa: 1e3, Pa: 1, mbar: 100, bar: 1e5, psi: 6894.757293168, MPa: 1e6 };

function circuit(s: PressureState, r: CalcReport): SVGSVGElement {
  const num = (k: string): number | undefined => {
    const x = r.results.find((i) => i.key === k)?.value;
    return typeof x === 'number' ? x : undefined;
  };
  const rbT = r.ok ? num('rbT') : undefined;
  const rv = rbT != null ? si(rbT, 'Ω', 4) : si(s.rb, 'Ω', 3);
  // diffused piezoresistors: two along the stress (+ΔR), two across it (−ΔR) — a full active bridge
  const arms = ['+ΔR', '−ΔR', '+ΔR', '−ΔR'].map((tag, i): ArmDraw => ({ name: ['R₁', 'R₂', 'R₃', 'R₄'][i], tag, value: rv, variable: true })) as [ArmDraw, ArmDraw, ArmDraw, ArmDraw];
  const p = s.solveFor === 'p' ? num('p') : s.p;
  const vo = s.solveFor === 'vout' ? num('vout') : s.vout;
  const unit = U_P[s.pUnit] ? s.pUnit : 'kPa';
  const ro = r.ok && s.readout ? (r.details?.readout as { code: number; clipped: boolean } | null) : null;
  return bridgeDiagram({
    arms,
    exc: s.excKind === 'i' ? { kind: 'i', value: si(s.iex, 'A', 3) } : { kind: 'v', value: si(s.vex, 'V', 3) },
    vo: vo != null && Number.isFinite(vo) ? si(vo, 'V', 4) : '?',
    voTone: s.solveFor === 'vout' ? 'solved' : '',
    amp: s.readout ? { gain: `G = ${+s.gain.toPrecision(4)}`, extra: s.offNull ? 'offset nulled' : undefined, adc: { bits: `${s.bits}-bit`, ref: `ref ${si(s.vref, 'V', 3)}`, code: ro ? `code ${ro.code}` : undefined, tone: ro?.clipped ? 'hl' : '' } } : undefined,
    hint: `P = ${p != null && Number.isFinite(p) ? +(p / U_P[unit]).toPrecision(4) : '?'} ${unit} of ${+(s.pfs / U_P[unit]).toPrecision(4)} ${unit} · T = ${+s.temp.toPrecision(4)} °C`,
    hintTone: s.solveFor === 'p' ? 'solved' : '',
  });
}

const mod: CalcModule = {
  def,
  theory,
  diagram: { title: 'Circuit', draw: (s: PressureState, r) => circuit(s, r) },
};

export default mod;
