/** dB converter — page module: definition + theory + a drawing of the ratio (two-port) and the level (source into Z₀). */

import type { CalcModule } from '@/core/calc/page';
import type { CalcReport } from '@/core/calc/types';
import { Schematic } from '@/core/schematic/schematic';
import { si } from '@/core/units';
import { type DbState, def } from './def';
import { theory } from './theory';

const fmt = (v: unknown, unit: string, d = 4) => (typeof v === 'number' && Number.isFinite(v) ? si(v, unit, d) : '?');
const dbt = (v: unknown, unit: string) => (typeof v === 'number' && Number.isFinite(v) ? `${+v.toFixed(2)} ${unit}`.replace('-', '−') : '?');

export function dbDrawing(s: DbState, r: CalcReport): SVGSVGElement {
  const d = (r.ok ? r.details : undefined) as Record<string, number> | undefined;
  const sch = new Schematic(460, 236);
  // ── left: the ratio as a two-port (gain block)
  const by = 104;
  sch.text(20, 24, 'Ratio', 'sch-caption', 'start');
  sch.arrow([16, by], [56, by]);
  sch.block(58, by - 26, 86, 52, { label: 'G', value: dbt(d?.db, 'dB') });
  sch.arrow([146, by], [186, by]);
  sch.text(36, by - 10, 'P₁', 'sch-label');
  sch.text(166, by - 10, 'P₂', 'sch-label');
  sch.text(101, by + 50, `P₂/P₁ ×${d ? +d.pr.toPrecision(4) : '?'}`, 'sch-value');
  sch.text(101, by + 66, `V₂/V₁ ×${d ? +d.vr.toPrecision(4) : '?'}`, 'sch-value');

  // ── right: the level, a source delivering P into Z₀
  const xs = 262;
  const xl = 390;
  const top = 64;
  const bot = 174;
  sch.text(232, 24, 'Level', 'sch-caption', 'start');
  sch.source(xs, top, bot, { kind: 'ac' });
  sch.wire([[xs, top], [xl, top]]).wire([[xs, bot], [xl, bot]]);
  sch.resistor([xl, top], [xl, bot], { label: 'Z₀', value: si(s.z0, 'Ω', 4) });
  sch.arrow([300, top - 10], [350, top - 10]);
  sch.text(325, top - 16, `I ${fmt(d?.i, 'A')}`, 'sch-value');
  // the voltage across Z₀: a + / − pair beside the resistor and the value to its left
  sch.text(xl - 14, top + 24, '+', 'sch-hint', 'end');
  sch.text(xl - 14, bot - 14, '−', 'sch-hint', 'end');
  sch.text(xl - 14, 116, `V ${fmt(d?.v, 'V')}`, 'sch-value', 'end');
  sch.text(xl - 14, 132, 'rms across Z₀', 'sch-hint', 'end');
  sch.text(326, bot + 26, `P ${fmt(d?.p, 'W')} = ${dbt(d?.dbm, 'dBm')}`, 'sch-label');
  sch.text(326, bot + 42, `${dbt(d?.dbuv, 'dBµV')} · ${dbt(d?.dbua, 'dBµA')}`, 'sch-value');
  return sch.svg();
}

const mod: CalcModule = {
  def,
  theory,
  diagram: { title: 'Diagram', draw: (s: DbState, r) => dbDrawing(s, r) },
};

export default mod;
