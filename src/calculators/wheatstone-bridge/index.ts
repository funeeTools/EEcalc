/** Wheatstone bridge — page module: def + theory + the live bridge drawing. */

import type { CalcModule } from '@/core/calc/page';
import type { CalcReport } from '@/core/calc/types';
import { si } from '@/core/units';
import { def, type WheatstoneState } from './def';
import { type ArmDraw, bridgeDiagram } from './diagram';
import { theory } from './theory';

const KEYS = ['r1', 'r2', 'r3', 'r4'] as const;
const NAMES = ['R₁', 'R₂', 'R₃', 'R₄'];

function circuit(s: WheatstoneState, r: CalcReport): SVGSVGElement {
  const val = (k: string): number | undefined => {
    const x = r.results.find((i) => i.key === k)?.value;
    return typeof x === 'number' ? x : undefined;
  };
  const arms = KEYS.map((k, i): ArmDraw => {
    const solved = s.solveFor === k;
    const v = solved ? val(k) : s[k];
    return { name: NAMES[i], value: v != null && Number.isFinite(v) ? si(v, 'Ω', 4) : '?', tag: i === Number(s.active) ? 'sensor' : undefined, variable: i === Number(s.active), tone: solved ? 'solved' : '' };
  }) as [ArmDraw, ArmDraw, ArmDraw, ArmDraw];
  const vo = s.solveFor === 'vout' ? val('vout') : s.vout;
  const ro = r.ok && s.readout ? (r.details?.readout as { code: number; clipped: boolean } | null) : null;
  const rBal = r.ok ? val('rBal') : undefined;
  const dev = r.ok ? val('dev') : undefined;
  const hint = rBal != null && dev != null ? `${NAMES[Number(s.active)] ?? 'R₁'} is ${dev >= 0 ? '+' : '−'}${Math.abs(dev * 100).toFixed(2)} % from balance (${si(rBal, 'Ω', 4)})` : undefined;
  return bridgeDiagram({
    hint,
    arms,
    exc: s.excKind === 'i' ? { kind: 'i', value: si(s.iex, 'A', 3) } : { kind: 'v', value: si(s.vex, 'V', 3) },
    vo: vo != null && Number.isFinite(vo) ? si(vo, 'V', 4) : '?',
    voTone: s.solveFor === 'vout' ? 'solved' : '',
    load: s.rl != null && !s.readout ? { value: si(s.rl, 'Ω', 3) } : null,
    amp: s.readout
      ? {
          gain: `G = ${+s.gain.toPrecision(4)}`,
          extra: s.rl != null ? `R_in ${si(s.rl, 'Ω', 3)}` : undefined,
          adc: { bits: `${s.bits}-bit`, ref: `ref ${si(s.vref, 'V', 3)}`, code: ro ? `code ${ro.code}` : undefined, tone: ro?.clipped ? 'hl' : '' },
        }
      : undefined,
  });
}

const mod: CalcModule = {
  def,
  theory,
  diagram: { title: 'Circuit', draw: (s: WheatstoneState, r) => circuit(s, r) },
};

export default mod;
