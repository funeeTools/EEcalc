/** Cable capacitance roll-off — circuit: source (pickup R + L ‖ C_p, or R_s) → cable as distributed shunt C → load. */

import type { CalcReport } from '@/core/calc/types';
import { Schematic } from '@/core/schematic/schematic';
import { si } from '@/core/units';
import { CABLES, type CableState } from './def';

const ok = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

export function cableCircuit(s: CableState, r: CalcReport): SVGSVGElement {
  const pickup = s.source === 'pickup';
  // a balanced preset: two signal conductors with a separate, grounded shield
  const balanced = !pickup && !!CABLES[s.cable]?.balanced;
  const W = 460;
  const T = 84;
  const B = 196;
  const sch = new Schematic(W, 236);
  const res = (k: string) => r.results.find((i) => i.key === k)?.value as number | null | undefined;
  const solved = (k: string) => (s.solveFor === k ? 'solved' : '');
  const len = s.solveFor === 'len' ? (r.ok ? res('len') : NaN) : s.len;
  const cpm = s.solveFor === 'cpm' ? (r.ok ? res('cpm') : NaN) : s.cpm;
  const fc = r.ok ? res('fc') : NaN;

  // source
  const xs = 50;
  sch.source(xs, T, B, { kind: 'ac', label: pickup ? undefined : 'V_s', tone: 'muted' });
  const xr2 = pickup ? 116 : 130;
  sch.resistor([xs, T], [xr2, T], { label: 'R_s', value: si(s.rs, 'Ω', 3) });
  let xOut = xr2;
  if (pickup) {
    sch.inductor([xr2, T], [172, T], { label: 'L', value: si(s.lpu, 'H', 3) });
    xOut = 172;
    if (s.cpu) {
      sch.capacitor([xOut, T], [xOut, B], { label: 'C_p', value: si(s.cpu, 'F', 3), tone: 'muted' });
      sch.dot(xOut, T).dot(xOut, B);
    }
    sch.box(16, T - 46, xOut + 58 - 16, B - T + 62, 'Pickup');
  }
  // cable: three shunt capacitors standing for the distributed capacitance, in a dashed frame
  const xc0 = pickup ? 244 : 186;
  const xc1 = pickup ? 352 : 312;
  const xR = 396;
  sch.wire([[xOut, T], [xR, T]]).wire([[xs, B], [xR, B]]);
  const inset = balanced ? 24 : 14; // room for the shield outline inside the frame
  const xsC = [xc0 + inset, (xc0 + xc1) / 2, xc1 - inset];
  xsC.forEach((x) => sch.capacitor([x, T], [x, B], {}).dot(x, T).dot(x, B));
  sch.box(xc0, T - 46, xc1 - xc0, B - T + 62, balanced ? 'Balanced pair' : 'Cable');
  if (balanced) {
    // shield around the pair, grounded at one end; the capacitors sit between the two conductors
    sch.shape('rect', { x: xc0 + 5, y: T - 4, width: xc1 - xc0 - 10, height: B - T + 8, rx: 4, class: 'sch-dim', fill: 'none', 'stroke-dasharray': '5 3' }, 'back');
    sch.wire([[xc1 - 6, B + 4], [xc1 - 6, B + 14]]).ground(xc1 - 6, B + 14);
    sch.text(xc1 - 20, B + 28, 'shield', 'sch-hint', 'end');
  }
  const cTone = s.solveFor === 'len' || s.solveFor === 'cpm' ? 'solved' : '';
  sch.text((xc0 + xc1) / 2, T - 20, `ℓ ${ok(len) ? si(len, 'm', 4) : '?'}`, `sch-label ${solved('len')}`.trim());
  sch.text((xc0 + xc1) / 2, T - 7, `c ${ok(cpm) ? `${+(cpm / 1e-12).toPrecision(4)} pF/m` : '?'}`, `sch-value ${solved('cpm')}`.trim());
  sch.text((xc0 + xc1) / 2 - (balanced ? 14 : 0), B + 14, `C = ${ok(len) && ok(cpm) ? si(len * cpm, 'F', 3) : '?'}`, `sch-value ${cTone}`.trim());
  // load: input capacitance (labelled under the rail, where there is room) and the load resistance
  if (s.cin) {
    const xl = 366;
    sch.capacitor([xl, T], [xl, B], {}).dot(xl, T).dot(xl, B);
    sch.text(xl, B + 14, `C_in ${si(s.cin, 'F', 3)}`, 'sch-value');
  }
  sch.resistor([xR, T], [xR, B], { label: 'R_L', value: si(s.rl, 'Ω', 3) });
  if (!balanced) sch.wire([[xs, B], [xs, B + 8]]).ground(xs, B + 8);
  else sch.text(xs + 8, B + 14, 'differential source', 'sch-hint', 'start');
  // bandwidth
  sch.text(W - 8, 16, `f₋₃dB ${ok(fc) ? si(fc, 'Hz', 4) : '?'}`, `sch-label ${solved('fc')} ${ok(fc) && fc < 20e3 && !pickup ? 'hl' : ''}`.replace(/\s+/g, ' ').trim(), 'end');
  const pk = r.ok ? (r.details?.peak as { f: number; db: number } | null) : null;
  if (pickup && pk) sch.text(W - 8, 30, `peak ${si(pk.f, 'Hz', 3)}, +${pk.db.toFixed(1)} dB`, 'sch-value', 'end');
  return sch.svg();
}
