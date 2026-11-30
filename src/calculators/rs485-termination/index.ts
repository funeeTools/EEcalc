/** RS-485 termination — page module: definition + theory + the bus drawing (terminations, bias, nodes). */

import type { CalcModule } from '@/core/calc/page';
import type { CalcReport } from '@/core/calc/types';
import { Schematic } from '@/core/schematic/schematic';
import { si } from '@/core/units';
import { def, type Rs485State } from './def';
import { theory } from './theory';

function circuit(s: Rs485State, r: CalcReport): SVGSVGElement {
  const sch = new Schematic(460, 300);
  const d = (r.ok ? r.details : undefined) as { ctE: number; stub: number; rDrv: number; nMax: number; td: number } | undefined;
  const yA = 100;
  const yB = 180;
  const x0 = 34;
  const x1 = 440;
  const solvedRb = s.solveFor === 'rb' ? (r.ok ? 'solved' : 'hl') : '';
  const mismatch = Math.abs(s.rt - s.z0) / (s.rt + s.z0) > 0.1 ? 'hl' : '';
  sch.wire([[x0, yA], [x1, yA]]).wire([[x0, yB], [x1, yB]]);
  sch.terminal(x0, yA, 'A').terminal(x0, yB, 'B');

  // fail-safe bias at the left end
  const xb = 70;
  sch.text(xb, 20, `V_bus ${si(s.vbus, 'V', 3)}`, 'sch-label');
  sch.wire([[xb - 16, 30], [xb + 16, 30]]);
  const rbV = r.ok || s.solveFor !== 'rb' ? si(s.rb, 'Ω', 3) : '—';
  sch.resistor([xb, 30], [xb, yA], { label: 'R_B', value: rbV, tone: solvedRb });
  sch.dot(xb, yA).dot(xb, yB);
  sch.resistor([xb, yB], [xb, 250], { label: 'R_B', value: rbV, tone: solvedRb });
  sch.ground(xb, 252);

  // terminations
  const term = (x: number, flip: boolean) => {
    sch.dot(x, yA).dot(x, yB);
    if (s.term === 'parallel') sch.resistor([x, yA], [x, yB], { label: 'R_T', value: si(s.rt, 'Ω', 3), tone: mismatch, flip });
    else {
      sch.resistor([x, yA], [x, 140], { label: 'R_T', value: si(s.rt, 'Ω', 3), tone: mismatch, flip, body: 26 });
      sch.capacitor([x, 140], [x, yB], { label: 'C_T', value: d ? si(d.ctE, 'F', 2) : '', flip });
    }
  };
  term(120, false);
  term(416, true);

  // transceivers on stubs below the trunk
  const ul = s.ul === 1 ? '1 UL' : `1/${Math.round(1 / s.ul)} UL`;
  for (const [x, name] of [[198, 'node 1'], [342, `node ${s.nodes}`]] as [number, string][]) {
    sch.dot(x - 8, yA).dot(x + 8, yB);
    sch.wire([[x - 8, yA], [x - 8, 214]]).wire([[x + 8, yB], [x + 8, 214]]);
    sch.block(x - 30, 214, 60, 34, { label: name, value: ul });
  }
  sch.text(270, 236, s.nodes > 2 ? `⋯ ${s.nodes - 2} more` : '', 'sch-hint');
  if (d) sch.text(270, 272, `stubs ≤ ${si(d.stub, 'm', 2)} · driver load ${si(d.rDrv, 'Ω', 3)} · N ≤ ${d.nMax}`, d.nMax < s.nodes || d.rDrv < 54 ? 'sch-value hl' : 'sch-value');

  // cable and idle voltage
  sch.text(270, yA - 10, `L = ${si(s.len, 'm', 3)} · Z₀ = ${si(s.z0, 'Ω', 3)}${d ? ` · t_d = ${si(d.td, 's', 3)}` : ''}`, 'sch-value');
  const vTone = !r.ok ? 'hl' : s.vab < 0.2 ? 'hl' : s.solveFor === 'vab' ? 'solved' : '';
  sch.text(270, (yA + yB) / 2 + 4, `idle V_AB = ${r.ok || s.solveFor !== 'vab' ? si(s.vab, 'V', 3) : '—'}`, `sch-label ${vTone}`.trim());
  return sch.svg();
}

const mod: CalcModule = { def, theory, diagram: { title: 'Circuit', draw: (s: Rs485State, r) => circuit(s, r) } };

export default mod;
