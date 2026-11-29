/** Wilkinson Power Divider — page module: definition + theory + the divider circuit. */

import type { CalcModule } from '@/core/calc/page';
import type { CalcReport } from '@/core/calc/types';
import { Schematic } from '@/core/schematic/schematic';
import { si } from '@/core/units';
import { def, type WilkState } from './def';
import type { PhysLine } from './lines';
import type { WilkDesign } from './model';
import { tline } from './tline';
import { theory } from './theory';

interface Det {
  design: WilkDesign;
  rIso: number;
  transformers: boolean;
  lines: { id: string; z: number; line: PhysLine | null }[];
}

function circuit(s: WilkState, r: CalcReport): SVGSVGElement | null {
  const d = r.ok ? (r.details as Det | undefined) : undefined;
  if (!d) return null;
  const tr = d.transformers;
  const sch = new Schematic(460, 300);
  const yT = 66;
  const yB = 214;
  const yM = (yT + yB) / 2;
  const xJ = 70; // junction
  const xA0 = 96;
  const xA1 = 226; // arm line ends
  const xN = 256; // arm end nodes (resistor)
  const xP = tr ? 440 : 330;
  const ln = (id: string) => d.lines.find((l) => l.id === id)?.line ?? null;
  const len = (l: PhysLine | null) => (l ? [`ℓ ${si(l.quarter, 'm', 3)}`, `W ${si(l.w, 'm', 3)}`] : ['no microstrip', 'width']);
  // port 1 and the junction
  sch.terminal(18, yM).text(18, yM - 12, '1', 'sch-caption');
  sch.wire([[18, yM], [xJ, yM]]).dot(xJ, yM);
  sch.text(14, yM + 20, `Z₀ ${si(s.z0, 'Ω', 3)}`, 'sch-value', 'start');
  sch.wire([[xJ, yM], [xJ, yT], [xA0, yT]]).wire([[xJ, yM], [xJ, yB], [xA0, yB]]);
  // the λ/4 arms
  const l02 = ln('02');
  const l03 = ln('03') ?? l02;
  tline(sch, xA0, xA1, yT, `Z₀₂ = ${si(d.design.z02, 'Ω', 4)}`, ['λ/4', ...len(l02)], { hl: !l02 });
  tline(sch, xA0, xA1, yB, `Z₀₃ = ${si(d.design.z03, 'Ω', 4)}`, ['λ/4', ...len(l03)], { hl: !l03 });
  sch.wire([[xA1, yT], [xN, yT]]).wire([[xA1, yB], [xN, yB]]).dot(xN, yT).dot(xN, yB);
  // isolation resistor between the arm ends
  const rTxt = s.eseries === 'ideal' || Math.abs(d.rIso / d.design.r - 1) < 1e-4 ? si(d.rIso, 'Ω', 4) : [si(d.rIso, 'Ω', 3), `exact ${si(d.design.r, 'Ω', 4)}`];
  sch.resistor([xN, yT], [xN, yB], { label: 'R', value: rTxt, tone: 'solved' });
  // outputs: transformers or direct ports
  if (tr) {
    const xT0 = 290;
    const xT1 = 410;
    sch.wire([[xN, yT], [xT0, yT]]).wire([[xN, yB], [xT0, yB]]);
    tline(sch, xT0, xT1, yT, `Z_T2 = ${si(d.design.zt2, 'Ω', 4)}`, ['λ/4', ...len(ln('T2'))], { hl: !ln('T2') });
    tline(sch, xT0, xT1, yB, `Z_T3 = ${si(d.design.zt3, 'Ω', 4)}`, ['λ/4', ...len(ln('T3'))], { hl: !ln('T3') });
    sch.wire([[xT1, yT], [xP, yT]]).wire([[xT1, yB], [xP, yB]]);
  } else sch.wire([[xN, yT], [xP, yT]]).wire([[xN, yB], [xP, yB]]);
  const p2 = (10 * Math.log10(d.design.p2)).toFixed(2).replace('-', '−');
  const p3 = (10 * Math.log10(d.design.p3)).toFixed(2).replace('-', '−');
  const refTxt = (v: number) => (tr || d.design.equal ? `Z₀ ${si(s.z0, 'Ω', 3)}` : `R ${si(v, 'Ω', 3)}`);
  sch.terminal(xP, yT).text(xP, yT - 12, '2', 'sch-caption');
  sch.terminal(xP, yB).text(xP, yB - 12, '3', 'sch-caption');
  sch.text(xP - 4, yT + 20, `${p2} dB`, 'sch-value', 'end').text(xP - 4, yT + 33, refTxt(d.design.r2), 'sch-value', 'end');
  sch.text(xP - 4, yB + 20, `${p3} dB`, 'sch-value', 'end').text(xP - 4, yB + 33, refTxt(d.design.r3), 'sch-value', 'end');
  sch.text(18, 292, `all lines λ/4 at f₀ = ${si(s.f0, 'Hz')} · microstrip on εᵣ ${+s.er.toPrecision(4)}, H ${si(s.h, 'm', 3)}`, 'sch-hint', 'start');
  return sch.svg();
}

const mod: CalcModule = {
  def,
  theory,
  diagram: { title: 'Circuit', draw: (s: WilkState, r: CalcReport) => circuit(s, r) },
};

export default mod;
