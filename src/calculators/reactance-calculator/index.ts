/** Reactance calculator — page module: definition + theory + the circuit for the chosen parts. */

import type { CalcModule } from '@/core/calc/page';
import type { CalcReport } from '@/core/calc/types';
import { Schematic } from '@/core/schematic/schematic';
import { si } from '@/core/units';
import { type ReactState, def } from './def';
import { theory } from './theory';

const ok = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

export function reactanceCircuit(s: ReactState, r: CalcReport): SVGSVGElement {
  const det = (r.ok ? r.details : undefined) as { f: number; l: number; c: number; x: number } | undefined;
  const sv = s.solveFor;
  const val = (k: 'f' | 'l' | 'c'): number => (sv === k ? (det ? det[k] : NaN) : s[k]);
  const fmt = (v: number, u: string) => (ok(v) ? si(v, u, 4) : '?');
  const tone = (k: string) => (sv === k ? (r.ok ? 'solved' : 'hl') : '');
  const sch = new Schematic(460, 262);
  const xs = 90;
  const top = 60;
  const gnd = 196;
  const t = s.topology;
  sch.source(xs, top, gnd, { kind: 'ac', label: 'f', value: fmt(val('f'), 'Hz'), tone: tone('f') });
  const L = { label: 'L', value: fmt(val('l'), 'H'), tone: tone('l') };
  const C = { label: 'C', value: fmt(val('c'), 'F'), tone: tone('c') };
  if (t === 'parallel') {
    const xl = 210;
    const xc = 300;
    const xr = s.rp != null ? 390 : xc;
    sch.wire([[xs, top], [xr, top]]).wire([[xs, gnd], [xr, gnd]]);
    sch.inductor([xl, top], [xl, gnd], L);
    sch.capacitor([xc, top], [xc, gnd], C);
    sch.dot(xl, top).dot(xl, gnd);
    if (s.rp != null) {
      // label and value placed by hand: the stacked part label let the subscript touch the value line
      sch.resistor([xr, top], [xr, gnd]);
      sch.text(xr + 14, (top + gnd) / 2 - 6, 'R_p', 'sch-label', 'start');
      sch.text(xr + 14, (top + gnd) / 2 + 14, si(s.rp, 'Ω', 3), 'sch-value', 'start');
      sch.dot(xc, top).dot(xc, gnd);
    }
  } else {
    const xe = 360;
    let x = xs;
    sch.wire([[xs, top], [xs + 40, top]]);
    x = xs + 40;
    if (s.rs > 0) {
      sch.resistor([x, top], [x + 80, top]);
      sch.text(x + 40, top - 16, 'R_s', 'sch-label');
      sch.text(x + 40, top + 26, si(s.rs, 'Ω', 3), 'sch-value');
      x += 80;
    }
    if (t === 'series') {
      sch.inductor([x, top], [xe, top], L);
      sch.capacitor([xe, top], [xe, gnd], C);
    } else {
      sch.wire([[x, top], [xe, top]]);
      if (t === 'L') sch.inductor([xe, top], [xe, gnd], L);
      else sch.capacitor([xe, top], [xe, gnd], C);
    }
    sch.wire([[xs, gnd], [xe, gnd]]);
  }
  sch.wire([[xs, gnd], [xs, gnd + 6]]).ground(xs, gnd + 6);
  // the answer under the circuit
  const xv = det?.x;
  const xtxt = !det ? '?' : ok(xv) ? si(t === 'L' || t === 'C' ? Math.abs(xv) : xv, 'Ω', 4) : '∞';
  const sym = t === 'L' ? 'X_L' : t === 'C' ? 'X_C' : 'X';
  sch.text(250, gnd + 40, `${sym} = ${xtxt}${t === 'series' || t === 'parallel' ? (ok(xv) ? (xv > 0 ? ' (inductive)' : xv < 0 ? ' (capacitive)' : '') : ' (resonance)') : ''}`, `sch-label ${tone(t === 'L' || t === 'C' ? 'xMag' : 'xNet')}`.trim());
  return sch.svg();
}

const mod: CalcModule = {
  def,
  theory,
  diagram: { title: 'Circuit', draw: (s: ReactState, r) => reactanceCircuit(s, r) },
};

export default mod;
