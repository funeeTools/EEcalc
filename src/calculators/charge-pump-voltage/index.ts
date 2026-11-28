/** Charge Pump Voltage — page module: definition + theory + the topology drawing. */

import type { CalcModule } from '@/core/calc/page';
import type { CalcReport } from '@/core/calc/types';
import { Schematic } from '@/core/schematic/schematic';
import { si } from '@/core/units';
import { def, type CpState } from './def';
import type { Pump, PumpParams } from './model';
import { theory } from './theory';

const W = 460;

interface Det {
  p: PumpParams;
  pm: Pump;
  voc: number;
}

function drawing(s: CpState, r: CalcReport): SVGSVGElement {
  const d = r.ok ? (r.details as Det | undefined) : undefined;
  const t = (k: CpState['solveFor']) => (s.solveFor === k ? 'solved' : '');
  const cfly = si(d ? d.p.cfly : s.cfly, 'F', 3);
  const cout = si(d ? d.p.cout : s.cout, 'F', 3);
  const vout = d ? si(d.pm.vout, 'V', 4) : '—';
  const iout = d ? si(d.p.iout, 'A', 3) : si(s.iout, 'A', 3);
  const vTone = s.solveFor === 'vout' || s.solveFor === 'cout' ? 'solved' : '';
  const n = s.topo === 'inv' ? 1 : Math.max(1, Math.round(s.n));
  const sch = new Schematic(W, s.topo === 'dickson' ? 262 : 250);
  const out = (x: number, y: number) => {
    sch.wire([[x, y], [x + 34, y]]).terminal(x + 38, y);
    sch.text(x + 38, y - 16, 'V_out', `sch-label ${vTone}`.trim(), 'middle');
    sch.text(x + 38, y + 24, vout, `sch-value ${vTone}`.trim(), 'middle');
    sch.text(x + 38, y + 38, `I ${iout}`, `sch-value ${t('iout')}`.trim(), 'middle');
  };
  const vin = `V_in ${si(s.vin, 'V', 3)}`;
  const hint = `${si(d ? d.p.f : s.f, 'Hz', 3)} · 50 % clocks`;

  if (s.topo === 'dickson') {
    const T = 70;
    const P1 = 160;
    const P2 = 186;
    const G = 222;
    const xs = 26;
    sch.source(xs, T, G, { kind: 'dc', tone: 'muted' });
    const stages = n <= 5 ? Array.from({ length: n }, (_, i) => i + 1) : [1, 2, 3, 0, n];
    const pitch = 56;
    let x = 50;
    const diode = s.sw === 'diode';
    const link = (a: number, b: number, first: boolean) => {
      if (diode) sch.diode([a, T], [b, T], first ? { label: `D ×${n + 1}`, value: si(s.vd, 'V', 3) } : {});
      else sch.switch([a, T], [b, T], first ? { label: `S ×${n + 1}`, value: si(s.rsw, 'Ω', 3) } : {});
    };
    sch.wire([[xs, T], [x, T]]);
    stages.forEach((k, i) => {
      const xn = x + pitch - 14;
      if (k === 0) {
        sch.text(x + pitch / 2, T + 4, '⋯', 'sch-label', 'middle');
        x += pitch;
        return;
      }
      link(x, xn - 8, i === 0);
      sch.wire([[xn - 8, T], [xn, T]]).dot(xn, T);
      const rail = k % 2 ? P1 : P2;
      sch.capacitor([xn, T], [xn, rail], i === 0 ? { label: 'C', value: cfly, tone: t('cfly'), flip: true } : { tone: t('cfly') });
      sch.dot(xn, rail);
      sch.wire([[xn, T], [xn + 14, T]]);
      x = xn + 14;
    });
    const xLast = x - 14;
    link(x, x + pitch - 22, false);
    const xo = x + pitch - 8;
    sch.wire([[x + pitch - 22, T], [xo, T]]).dot(xo, T);
    sch.wire([[64, P1], [xLast, P1]]).wire([[64, P2], [xLast, P2]]);
    sch.text(58, P1 + 4, 'φ_1', 'sch-label', 'end').text(58, P2 + 4, 'φ_2', 'sch-label', 'end');
    sch.capacitor([xo, T], [xo, G], { label: 'C_out', value: cout, tone: t('cout') });
    sch.wire([[xs, G], [xo, G]]).ground((xs + xo) / 2, G + 4);
    out(xo, T);
    sch.text(26, G + 30, `${vin} · ${si(d ? d.p.f : s.f, 'Hz', 3)} antiphase clocks · N = ${n}${s.cs > 0 ? ` · C_s ${si(s.cs, 'F', 2)}` : ''}`, `sch-hint ${t('f')}`.trim(), 'start');
    return sch.svg();
  }

  // two-phase sketch: φ1 charge (left), φ2 transfer (right)
  const T = 80;
  const B = 200;
  sch.text(20, 24, 'φ_1 charge', 'sch-label', 'start');
  sch.text(244, 24, 'φ_2 transfer', 'sch-label', 'start');
  sch.shape('line', { x1: 230, y1: 14, x2: 230, y2: 236, class: 'sch-dim' });
  sch.text(20, 44, vin, 'sch-value', 'start');
  // φ1: source with the flying caps in parallel
  const xs = 40;
  sch.source(xs, T, B, { kind: 'dc', tone: 'muted' });
  const shown = Math.min(n, 3);
  const xc = (i: number) => 92 + i * 32;
  sch.wire([[xs, T], [xc(shown - 1), T]]).wire([[xs, B], [xc(shown - 1), B]]);
  for (let i = 0; i < shown; i++) {
    const last = i === shown - 1;
    sch.capacitor([xc(i), T], [xc(i), B], last ? { label: n > 1 ? `C_fly ×${n}` : 'C_fly', value: cfly, tone: t('cfly') } : { tone: t('cfly') });
    sch.text(xc(i) - 8, (T + B) / 2 - 10, '+', 'sch-hint', 'end');
    if (i > 0) sch.dot(xc(i - 1), T).dot(xc(i - 1), B);
  }
  if (n > 3) sch.text(xc(1) + 16, B - 18, '⋯', 'sch-label', 'middle');
  sch.ground((xs + xc(0)) / 2, B + 4);
  sch.text(20, B + 34, hint, `sch-hint ${t('f')}`.trim(), 'start');

  const x2 = 256;
  const xo = 380;
  if (s.topo === 'inv') {
    // flying cap with its + plate on ground: the top plate is −V_in
    const xf = 296;
    sch.wire([[xf, T], [xo, T]]).dot(xo, T);
    sch.capacitor([xf, T], [xf, B], { label: 'C_fly', value: cfly, tone: t('cfly'), flip: true });
    sch.text(xf + 10, (T + B) / 2 + 22, '+', 'sch-hint', 'start');
    sch.capacitor([xo, T], [xo, B], { label: 'C_out', value: cout, tone: t('cout'), flip: true });
    sch.wire([[xf, B], [xo, B]]).ground((xf + xo) / 2, B + 4);
    out(xo, T);
    return sch.svg();
  }
  // series-parallel: V_in + n caps in series to the output
  sch.source(x2, T, B, { kind: 'dc', tone: 'muted' });
  const pitch = Math.min(38, (xo - x2 - 20) / Math.max(shown + (n > 3 ? 1 : 0), 1));
  let x = x2;
  sch.wire([[x2, T], [x2 + 8, T]]);
  x = x2 + 8;
  for (let i = 0; i < shown + (n > 3 ? 1 : 0); i++) {
    if (n > 3 && i === 2) {
      sch.text(x + pitch / 2, T + 4, '⋯', 'sch-label', 'middle');
      x += pitch;
      continue;
    }
    sch.capacitor([x, T], [x + pitch, T], { tone: t('cfly') });
    // V_in sits below the stack, so each cap's + plate faces the output (right)
    sch.text(x + pitch / 2 + 9, T - 12, '+', 'sch-hint', 'middle');
    x += pitch;
  }
  sch.wire([[x, T], [xo, T]]).dot(xo, T);
  sch.capacitor([xo, T], [xo, B], { label: 'C_out', value: cout, tone: t('cout'), flip: true });
  sch.wire([[x2, B], [xo, B]]).ground((x2 + xo) / 2, B + 4);
  out(xo, T);
  return sch.svg();
}

const mod: CalcModule = {
  def,
  theory,
  diagram: { title: 'Circuit', draw: (s: CpState, r) => drawing(s, r) },
};

export default mod;
