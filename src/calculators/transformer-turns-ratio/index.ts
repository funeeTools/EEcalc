/** Transformer Turns Ratio — page module: definition + theory + the equivalent-circuit drawing. */

import type { CalcModule } from '@/core/calc/page';
import type { CalcReport } from '@/core/calc/types';
import { Schematic } from '@/core/schematic/schematic';
import { si } from '@/core/units';
import { transformer } from '../flyback-converter/diagram';
import { def, type XfState } from './def';
import type { Operating } from './model';
import { theory } from './theory';

interface Det {
  a: number;
  op: Operating;
  n1: number;
  n2: number;
  v1: number;
  bpk: number | null;
}

const W = 460;
const H = 246;
const turns = (n: number) => String(+n.toPrecision(5));

function drawing(s: XfState, r: CalcReport): SVGSVGElement {
  const d = r.ok ? (r.details as Det | undefined) : undefined;
  const sch = new Schematic(W, H);
  const T = 72;
  const B = 190;
  const xs = 34;
  const xP = 214;
  const xS = 254;
  const xLm = 66; // cantilever circuit: the magnetising branch sits at the primary terminals, before R₁/X₁
  const xLoad = 412;
  const tone = (k: string) => (s.solveFor === k || (k === 'n2' && s.solveFor === 'n2z') ? 'solved' : '');
  const val = (k: 'v1' | 'v2' | 'n1' | 'n2') => {
    if (!d) return s.solveFor === k ? '—' : k[0] === 'v' ? si(s[k], 'V', 4) : turns(s[k]);
    if (k === 'v1') return si(d.v1, 'V', 4);
    if (k === 'v2') return si(s.v2At === 'load' && s.loadBy !== 'none' && s.windings ? d.op.v2 : d.op.v2nl, 'V', 4);
    return turns(k === 'n1' ? d.n1 : d.n2);
  };

  // source and primary side
  sch.source(xs, T, B, { kind: 'ac', tone: 'muted' });
  sch.text(12, 30, `V_1 ${val('v1')}`, `sch-label ${tone('v1')}`.trim(), 'start');
  sch.text(12, 44, si(s.f, 'Hz', 3), 'sch-value', 'start');
  const z = (v: number) => si(v, 'Ω', 3);
  if (s.windings) {
    sch.wire([[xs, T], [96, T]]);
    sch.resistor([96, T], [140, T], { label: 'R_1', value: z(s.r1) });
    sch.inductor([146, T], [188, T], { label: 'X_1', value: z(s.x1) });
    sch.wire([[140, T], [146, T]]).wire([[188, T], [xP, T]]);
  } else sch.wire([[xs, T], [xP, T]]);
  sch.wire([[xs, B], [xP, B]]);
  if (s.lm != null) {
    sch.inductor([xLm, T], [xLm, B], { label: 'L_m', value: [si(s.lm, 'H', 3), ...(s.pCore != null ? [`P_core ${si(s.pCore, 'W', 3)}`] : [])], tone: 'muted' });
    sch.dot(xLm, T).dot(xLm, B);
  }
  // transformer
  transformer(sch, xP, xS, T, B, { flyback: false });
  sch.text(xP - 8, B + 18, `N_1 ${val('n1')}`, `sch-label ${tone('n1')}`.trim(), 'end');
  sch.text(xS + 8, B + 18, `N_2 ${val('n2')}`, `sch-label ${tone('n2')}`.trim(), 'start');
  if (d) {
    const a = d.a;
    sch.text((xP + xS) / 2, B + 36, `a = ${a >= 1 ? `${+a.toPrecision(4)} : 1` : `1 : ${+(1 / a).toPrecision(4)}`}`, 'sch-value', 'middle');
  }

  // secondary side and load
  if (s.windings) {
    sch.wire([[xS, T], [270, T]]);
    sch.resistor([270, T], [316, T], { label: 'R_2', value: z(s.r2) });
    sch.inductor([320, T], [362, T], { label: 'X_2', value: z(s.x2) });
    sch.wire([[316, T], [320, T]]).wire([[362, T], [xLoad, T]]);
  } else sch.wire([[xS, T], [xLoad, T]]);
  const v2Tone = s.solveFor === 'v2' || s.solveFor === 'n2z' ? 'solved' : '';
  sch.text(xLoad, 30, `V_2 ${val('v2')}`, `sch-label ${v2Tone}`.trim(), 'middle');
  sch.text(xLoad, 44, s.v2At === 'load' && s.loadBy !== 'none' && s.windings ? 'at the load' : 'open circuit', 'sch-value', 'middle');
  if (s.loadBy === 'none') {
    sch.wire([[xLoad, T], [xLoad, T + 20]]).terminal(xLoad, T + 24);
    sch.wire([[xLoad, B], [xLoad, B - 20]]).terminal(xLoad, B - 24);
    sch.wire([[xS, B], [xLoad, B]]);
    sch.text(xLoad, (T + B) / 2 + 4, 'open', 'sch-hint', 'middle');
  } else {
    const pf = s.pf < 1 ? `PF ${s.pf.toFixed(2)}${s.pfSide === 'lead' ? ' ld' : ''}` : 'PF 1';
    const v = s.loadBy === 'i' ? si(s.i2, 'A', 3) : si(s.zl, 'Ω', 3);
    sch.wire([[xLoad, T], [xLoad, T + 26]]).wire([[xLoad, B - 26], [xLoad, B], [xS, B]]);
    sch.block(xLoad - 27, T + 26, 54, B - T - 52, { label: 'Load', value: [v, pf] });
    if (d && d.op.i2 > 0) {
      sch.arrow([368, T - 8], [398, T - 8]);
      sch.text(383, T - 14, si(d.op.i2, 'A', 3), 'sch-value', 'middle');
    }
  }
  if (s.core && d?.bpk != null) {
    const over = d.bpk > s.bmax;
    sch.text(12, H - 8, `B_pk ${si(d.bpk, 'T', 3)} ${over ? '>' : '≤'} ${si(s.bmax, 'T', 3)}`, `sch-label ${over ? 'hl' : ''}`.trim(), 'start');
  }
  return sch.svg();
}

const mod: CalcModule = {
  def,
  theory,
  diagram: { title: 'Circuit', draw: (s: XfState, r) => drawing(s, r) },
};

export default mod;
