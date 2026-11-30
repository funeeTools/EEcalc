/**
 * Four thermometer scales side by side (K, °C, °F, °R) on one common height axis, with absolute zero, the
 * ice point and the boiling point drawn across them and the current temperature as a green line. In
 * difference mode: two rulers showing that 5 K and 9 °F span the same length (one kelvin = 1.8 °F).
 */

import type { CalcReport } from '@/core/calc/types';
import { Schematic } from '@/core/schematic/schematic';
import { fmtNum } from '@/calculators/angle-units/def';
import { type TempState, NAME, SYM, allFromGiven } from './def';
import { T_UNITS, type TUnit, convertDT, convertT } from './model';

const W = 440;
const H = 290;

export function tempDiagram(s: TempState, r: CalcReport): SVGSVGElement {
  return s.mode === 'diff' ? diffDiagram(s, r) : absDiagram(s, r);
}

function absDiagram(s: TempState, r: CalcReport): SVGSVGElement {
  const sch = new Schematic(W, H);
  const x = Number(s[s.given]);
  const ok = r.ok && Number.isFinite(x);
  const v = ok ? allFromGiven(x, s.given) : null;
  const tK = v ? v.k : 298.15;
  const top = 56;
  const bot = 236;
  const kMax = Math.max(420, tK * 1.15);
  const y = (k: number) => bot - ((bot - top) * k) / kMax;
  const order: TUnit[] = ['k', 'c', 'f', 'r'];
  const xs = [150, 220, 290, 360];
  // reference lines across all four scales, named once on the left
  const refs: { k: number; name: string }[] = [
    { k: 0, name: 'absolute zero' },
    { k: 273.15, name: 'water freezes' },
    { k: 373.15, name: 'water boils' },
  ];
  const curY = y(tK);
  // names are dropped where they would collide (a very hot reading squeezes the water points onto absolute zero)
  const named: number[] = [];
  for (const ref of refs) {
    const yy = y(ref.k);
    sch.shape('line', { x1: 96, y1: yy, x2: 392, y2: yy, class: 'sch-dim', 'stroke-dasharray': '3 3' }, 'back');
    if ((Math.abs(yy - curY) > 10 || !v) && named.every((n) => Math.abs(n - yy) > 13)) {
      sch.text(92, yy + 4, ref.name, 'sch-hint', 'end');
      named.push(yy);
    }
  }
  order.forEach((u, i) => {
    sch.wire([[xs[i], top - 8], [xs[i], bot + 4]]);
    sch.text(xs[i], top - 16, SYM[u], 'sch-label');
    // the bottom of the scale: absolute zero in this unit
    sch.text(xs[i], bot + 18, fmtNum(convertT(0, 'k', u), 6), 'sch-hint');
  });
  if (v) {
    sch.wire([[xs[0] - 12, curY], [xs[3] + 12, curY]], 'solved');
    order.forEach((u, i) => {
      sch.dot(xs[i], curY, s.given === u ? '' : 'solved');
      // compact above a million so the four values never run into the next scale
      const lab = Math.abs(v[u]) >= 1e6 ? v[u].toExponential(3).replace('e+', 'e') : fmtNum(v[u], 6);
      sch.text(xs[i] + 5, curY - 7, lab, `sch-value sch-halo ${s.given === u ? '' : 'solved'}`.trim(), 'start');
    });
  }
  sch.text(W / 2, 22, v ? `${fmtNum(v[s.given], 10)} ${SYM[s.given]} (${NAME[s.given]} in)` : 'no valid temperature', `sch-label ${v ? '' : 'hl'}`.trim());
  sch.text(W / 2, H - 12, 'scales drawn to a common kelvin height · bottom row: absolute zero', 'sch-hint');
  return sch.svg();
}

function diffDiagram(s: TempState, r: CalcReport): SVGSVGElement {
  const sch = new Schematic(W, H);
  const key = ({ c: 'dc', k: 'dk', f: 'df', r: 'dr' } as const)[s.dGiven];
  const x = Number(s[key]);
  const ok = r.ok && Number.isFinite(x);
  const x0 = 80;
  const len = 300;
  // ruler 1: 5 kelvins (= 5 °C); ruler 2: 9 °F (= 9 °R); same length
  const ruler = (yy: number, n: number, label: string) => {
    sch.wire([[x0, yy], [x0 + len, yy]]);
    for (let i = 0; i <= n; i++) {
      const xx = x0 + (len * i) / n;
      sch.wire([[xx, yy - 6], [xx, yy + 6]]);
    }
    sch.text(x0 - 10, yy + 4, label, 'sch-label', 'end');
  };
  ruler(70, 5, 'K, °C');
  ruler(130, 9, '°F, °R');
  sch.text(x0 + len / 2, 48, '5 K = 5 °C', 'sch-hint');
  sch.text(x0 + len / 2, 156, '9 °F = 9 °R (same span)', 'sch-hint');
  sch.text(W / 2, 22, 'one kelvin is 1.8 Fahrenheit degrees', 'sch-label');
  let yy = 196;
  if (ok) {
    for (const u of T_UNITS) {
      const val = u === s.dGiven ? x : convertDT(x, s.dGiven, u);
      const cls = u === s.dGiven ? 'sch-label' : 'sch-value solved';
      const xx = u === 'c' || u === 'k' ? 120 : 300;
      sch.text(xx, yy + (u === 'k' || u === 'r' ? 22 : 0), `Δ = ${fmtNum(val, 8)} ${SYM[u]}`, cls);
      if (u === 'k') yy = 196;
    }
    sch.text(W / 2, H - 12, `as a reading, ${fmtNum(convertDT(x, s.dGiven, 'c'), 6)} °C would be ${fmtNum(convertT(convertDT(x, s.dGiven, 'c'), 'c', 'f'), 6)} °F: not the change`, 'sch-hint hl');
  } else sch.text(W / 2, 210, 'no valid difference', 'sch-label hl');
  return sch.svg();
}
