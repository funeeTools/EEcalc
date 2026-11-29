/**
 * PLL block diagram: reference → PFD / charge pump → passive loop filter (C2 shunt, R1–C1 to ground, and for
 * 3rd order R3 in series with C3 at the VCO) → VCO → output, with the ÷N divider feeding back to the PFD.
 */

import type { CalcReport } from '@/core/calc/types';
import { Schematic } from '@/core/schematic/schematic';
import { si } from '@/core/units';
import type { PartKey, PllState } from './def';

const W = 460;
const H = 252;

export function pllDiagram(s: PllState, r: CalcReport): SVGSVGElement {
  const sch = new Schematic(W, H);
  const third = s.order === '3';
  const des = s.solveFor === 'c1';
  const d = r.ok ? (r.details as { parts: Record<PartKey, number>; fc: number; pm: number }) : undefined;
  const v = (k: PartKey) => (d ? d.parts[k] : s[k]);
  const partTone = des ? (r.ok ? 'solved' : 'hl') : '';
  const val = (k: PartKey) => (des && !r.ok ? '—' : si(v(k), k[0] === 'r' ? 'Ω' : 'F', 3));
  const YT = 70; // top signal line
  const YG = 168; // ground rail

  // ── reference and PFD / charge pump
  sch.text(8, YT - 22, 'f_PD', 'sch-label', 'start');
  sch.text(8, YT - 8, si(s.fpd, 'Hz', 4), 'sch-value', 'start');
  sch.arrow([8, YT], [70, YT]);
  sch.block(70, YT - 26, 62, 52, { label: 'PFD', value: ['+ CP', si(s.icp, 'A', 3)] });
  sch.wire([[132, YT], [168, YT]]);
  sch.dot(168, YT);
  // C2 shunt
  sch.wire([[168, YT], [168, YT + 22]]);
  sch.capacitor([168, YT + 22], [168, YG], { label: 'C2', value: val('c2'), tone: partTone });
  // R1 + C1 to ground
  sch.wire([[168, YT], [246, YT]]);
  sch.dot(246, YT);
  sch.resistor([246, YT], [246, YT + 50], { label: 'R1', value: val('r1'), tone: partTone, body: 30 });
  sch.capacitor([246, YT + 50], [246, YG], { label: 'C1', value: val('c1'), tone: partTone });
  let x = 246;
  if (third) {
    sch.resistor([246, YT], [300, YT], { label: 'R3', value: val('r3'), tone: partTone, body: 30 });
    sch.dot(316, YT);
    sch.wire([[300, YT], [338, YT]]);
    sch.wire([[316, YT], [316, YT + 22]]);
    sch.capacitor([316, YT + 22], [316, YG], { label: 'C3', value: val('c3'), tone: partTone });
    x = 338;
  } else {
    sch.wire([[246, YT], [330, YT]]);
    x = 330;
  }
  sch.wire([[154, YG], [third ? 324 : 262, YG]]);
  sch.ground(third ? 242 : 208, YG);
  sch.box(146, 26, third ? 182 : 160, YG - 8, 'Loop filter');
  // ── VCO and output
  sch.block(x, YT - 24, 66, 48, { label: 'VCO', value: si(s.kvco, 'Hz/V', 3) });
  sch.wire([[x + 66, YT], [x + 84, YT]]);
  sch.dot(x + 84, YT);
  sch.arrow([x + 84, YT], [W - 6, YT]);
  sch.text(W - 6, YT - 24, 'f_out', 'sch-label', 'end');
  sch.text(W - 6, YT - 9, si(s.n * s.fpd, 'Hz', 4), 'sch-value', 'end');
  // ── feedback divider
  const YF = 222;
  sch.wire([[x + 84, YT], [x + 84, YF]]);
  sch.arrow([x + 84, YF], [x + 2, YF]);
  sch.block(x - 70, YF - 18, 72, 36, { label: '÷N', value: `${+s.n.toPrecision(6)}` });
  sch.wire([[x - 70, YF], [101, YF]]);
  sch.arrow([101, YF], [101, YT + 26]);
  // ── headline
  const tFc = des ? '' : r.ok ? 'solved' : 'hl';
  const fc = d ? d.fc : s.fc;
  const pm = d ? d.pm : s.pm;
  sch.text(8, 16, `f_c = ${!des && !r.ok ? '—' : si(fc, 'Hz', 4)} · φ_M = ${!des && !r.ok ? '—' : `${pm.toFixed(1)}°`}${des && s.series !== 'ideal' ? ` (${s.series} parts)` : ''}`, `sch-label ${tFc}`.trim(), 'start');
  sch.text(W - 6, 16, des ? 'designed for the target f_c, φ_M' : 'analysis of the entered parts', 'sch-hint', 'end');
  return sch.svg();
}
