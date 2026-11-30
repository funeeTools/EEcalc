/** Strain-gauge bridge — page module: def + theory + the bridge drawing with the gauges marked. */

import type { CalcModule } from '@/core/calc/page';
import type { CalcReport } from '@/core/calc/types';
import { si } from '@/core/units';
import { type ArmDraw, bridgeDiagram } from '../wheatstone-bridge/diagram';
import { armFactors, CONFIGS } from './model';
import { armTags, def, type StrainState } from './def';
import { theory } from './theory';

const NAMES = ['R₁', 'R₂', 'R₃', 'R₄'];

function circuit(s: StrainState, r: CalcReport): SVGSVGElement {
  const num = (k: string): number | undefined => {
    const x = r.results.find((i) => i.key === k)?.value;
    return typeof x === 'number' ? x : undefined;
  };
  // a solved value is only known when the page has an answer; typed inputs are always shown
  const eps = s.solveFor === 'strain' ? (r.ok ? num('strain') : undefined) : s.strain;
  const gf = s.solveFor === 'gf' ? (r.ok ? num('gf') : undefined) : s.gf;
  const known = eps != null && gf != null && r.ok;
  const tags = armTags(s.config);
  const k = armFactors(s.config, s.nu);
  // lead wires in series with the arms they sit in (same placement as model.ts arms())
  const L = CONFIGS[s.config].leads;
  const on = s.rLead > 0;
  const leadsOf = (i: number): ('a' | 'b')[] | undefined => {
    if (!on) return undefined;
    if (L === 'quarter') return s.threeWire ? (i === 0 || i === 3 ? ['a'] : undefined) : i === 0 || (i === 3 && s.config === 'qd') ? ['a', 'b'] : undefined;
    if (L === 'half') return i === 0 ? ['a'] : i === 3 ? ['b'] : undefined;
    if (L === 'opposite') return i === 0 || i === 2 ? ['a', 'b'] : undefined;
    return undefined;
  };
  const arms = tags.map((tag, i): ArmDraw => {
    const gauge = tag !== '';
    const rv = known && gauge ? s.rg * (1 + gf! * k[i] * eps!) : s.rg;
    return { name: NAMES[i], leads: leadsOf(i), tag: tag || undefined, value: si(rv, 'Ω', gauge && known ? 5 : 3), variable: gauge && tag !== 'dummy', tone: gauge && tag !== 'dummy' ? '' : 'muted' };
  }) as [ArmDraw, ArmDraw, ArmDraw, ArmDraw];
  const vo = s.solveFor === 'vout' ? num('vout') : s.vout;
  const ro = r.ok && s.readout ? (r.details?.readout as { code: number; clipped: boolean } | null) : null;
  const lead = s.rLead > 0 ? ` · leads ${si(s.rLead, 'Ω', 3)} (${CONFIGS[s.config].leads === 'quarter' ? (s.threeWire ? '3-wire' : '2-wire') : CONFIGS[s.config].leads === 'full' ? (s.sense ? '6-wire' : '4-wire') : CONFIGS[s.config].leads === 'half' ? '3-wire' : '2-wire'})` : '';
  const epsText = eps != null ? `ε = ${+(eps * 1e6).toPrecision(5)} µε` : 'ε = ?';
  return bridgeDiagram({
    arms,
    exc: { kind: 'v', value: si(s.vex, 'V', 3) },
    excLeads: on && L === 'full' && !s.sense,
    vo: vo != null && Number.isFinite(vo) ? si(vo, 'V', 4) : '?',
    voTone: s.solveFor === 'vout' ? 'solved' : '',
    amp: s.readout ? { gain: `G = ${+s.gain.toPrecision(4)}`, adc: { bits: `${s.bits}-bit`, ref: `ref ${si(s.vref, 'V', 3)}`, code: ro ? `code ${ro.code}` : undefined, tone: ro?.clipped ? 'hl' : '' } } : undefined,
    hint: `${epsText} · GF ${gf != null ? +gf.toPrecision(4) : '?'}${lead}`,
    hintTone: s.solveFor === 'strain' || s.solveFor === 'gf' ? 'solved' : '',
  });
}

const mod: CalcModule = {
  def,
  theory,
  diagram: { title: 'Circuit', draw: (s: StrainState, r) => circuit(s, r) },
};

export default mod;
