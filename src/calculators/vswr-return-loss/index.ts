/** VSWR / return loss — page module: definition + theory + the standing wave on a line ending in the load. */

import type { CalcModule } from '@/core/calc/page';
import type { CalcReport } from '@/core/calc/types';
import { Schematic } from '@/core/schematic/schematic';
import { si } from '@/core/units';
import { type VswrState, def } from './def';
import { theory } from './theory';

const f = (v: number, d = 4) => (Number.isFinite(v) ? String(+v.toPrecision(d)) : '∞');

export function vswrDrawing(s: VswrState, r: CalcReport): SVGSVGElement {
  const d = (r.ok ? r.details : undefined) as Record<string, number> | undefined;
  const rho = d ? d.rho : NaN;
  const sch = new Schematic(460, 262);
  const xs = 44;
  const x1 = 96;
  const xl = 392;
  const top = 160;
  const bot = 214;
  // source (context), line, load
  sch.source(xs, top, bot, { kind: 'ac', tone: 'muted' });
  sch.wire([[xs, top], [xl, top]]).wire([[xs, bot], [xl, bot]]);
  // label and value placed by hand: the stacked part label let the R_L subscript touch the value line
  sch.resistor([xl, top], [xl, bot]);
  sch.text(xl - 16, (top + bot) / 2 - 6, 'R_L', 'sch-label', 'end');
  sch.text(xl - 16, (top + bot) / 2 + 14, d ? (s.given === 'rLoad' ? si(s.rLoad, 'Ω', 4) : `|Γ| ${f(rho, 3)}`) : '?', 'sch-value', 'end');
  sch.text((x1 + xl) / 2, (top + bot) / 2 + 4, `line Z₀ = ${si(s.z0, 'Ω', 4)}`, 'sch-hint');
  sch.arrow([140, top - 12], [210, top - 12]);
  sch.text(214, top - 8, 'incident 100 %', 'sch-value', 'start');
  if (d && rho > 0) {
    sch.arrow([350, bot + 16], [280, bot + 16], { tone: rho >= 1 ? 'hl' : '' });
    sch.text(276, bot + 20, `reflected ${f(d.pRefl, 3)} %`, `sch-value ${rho >= 1 ? 'hl' : ''}`.trim(), 'end');
  }

  // standing-wave envelope |V(z)| = |1 + Γ e^(−j2βz)|, z from the load; a real load above Z₀ has a maximum at the load
  const base = 132;
  const k = 44; // px per |V⁺|
  if (d) {
    const phase = s.given === 'rLoad' && s.rLoad < s.z0 ? Math.PI : 0;
    const pts: [number, number][] = [];
    const L = xl - x1;
    for (let i = 0; i <= 160; i++) {
      const z = (1.25 * i) / 160; // wavelengths from the load
      const a = phase - 4 * Math.PI * z;
      const m = Math.hypot(1 + rho * Math.cos(a), rho * Math.sin(a));
      pts.push([xl - (L * i) / 160, base - k * m]);
    }
    sch.wire(pts, rho >= 1 ? 'hl' : '');
    sch.wire([[x1, base], [xl, base]], 'muted');
    const yMax = base - k * (1 + rho);
    const yMin = base - k * (1 - rho);
    sch.shape('path', { d: `M ${x1} ${yMax} L ${xl} ${yMax} M ${x1} ${yMin} L ${xl} ${yMin}`, class: 'sch-dim', 'stroke-dasharray': '3 3', fill: 'none' }, 'back');
    sch.text(x1 - 6, yMax - 2, 'V_max', 'sch-value', 'end');
    sch.text(x1 - 6, yMin + 14, 'V_min', 'sch-value', 'end');
    sch.text(xl + 10, base - 32, '|V(z)|', 'sch-hint', 'start');
    sch.text(230, 20, `VSWR = V_max / V_min = ${f(d.vswr)} : 1 · RL ${Number.isFinite(d.rl) ? `${+d.rl.toFixed(2)} dB` : '∞'}`, 'sch-label');
  }
  return sch.svg();
}

const mod: CalcModule = {
  def,
  theory,
  diagram: { title: 'Diagram', draw: (s: VswrState, r) => vswrDrawing(s, r) },
};

export default mod;
