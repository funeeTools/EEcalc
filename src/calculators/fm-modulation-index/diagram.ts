/**
 * FM block diagram: the tone drives a VCO (the FM modulator) that swings ±Δf about f_c, and a sketch of the
 * resulting line spectrum (|J_n(β)| to scale) with the Carson bandwidth and the channel marked.
 */

import type { CalcReport } from '@/core/calc/types';
import { Schematic } from '@/core/schematic/schematic';
import { si } from '@/core/units';
import type { FmState } from './def';
import { besselJn, ordersFor } from './model';

const W = 460;
const H = 236;

export function fmDiagram(s: FmState, r: CalcReport): SVGSVGElement {
  const sch = new Schematic(W, H);
  const failed = !r.ok;
  const d = r.ok ? (r.details as { beta: number; carson: number; b1: number; n1: number }) : undefined;
  const tone = (k: string) => (k === s.solveFor ? (failed ? 'hl' : 'solved') : '');
  const show = (k: string, v: string) => (k === s.solveFor && failed ? '—' : v);
  const beta = d ? d.beta : s.beta;
  const fm = s.solveFor === 'fm' && d && beta > 0 ? s.df / beta : s.fm;
  const dfShown = s.solveFor === 'df' && d ? beta * s.fm : s.df;

  // ── modulator chain
  sch.block(8, 64, 92, 44, { label: 'Tone', value: `f_m = ${show('fm', si(fm, 'Hz', 4))}`, tone: tone('fm') });
  sch.arrow([100, 86], [128, 86]);
  sch.block(128, 62, 96, 48, { label: 'VCO', value: `Δf = ±${show('df', si(dfShown, 'Hz', 4))}`, tone: tone('df') });
  sch.text(176, 128, `f_c = ${si(s.fc, 'Hz', 4)}`, 'sch-value', 'middle');
  sch.arrow([224, 86], [252, 86]);
  sch.text(116, 156, `β = Δf / f_m = ${show('beta', beta >= 1e4 ? beta.toExponential(2) : `${+beta.toPrecision(4)}`)}`, `sch-label ${tone('beta')}`.trim(), 'middle');
  sch.text(116, 174, beta < 0.5 ? 'narrow-band' : 'wide-band', 'sch-hint', 'middle');
  sch.text(8, 16, 's(t) = A cos(ω_c t + β sin ω_m t)', 'sch-hint', 'start');

  // ── spectrum sketch
  const X0 = 262;
  const X1 = 452;
  const YB = 176; // baseline
  const HT = 96; // height for |J| = 1
  const xc = (X0 + X1) / 2;
  sch.shape('line', { x1: X0, y1: YB, x2: X1, y2: YB, class: 'sch-line' }, 'back');
  sch.text(xc, YB + 14, 'f_c', 'sch-hint', 'middle');
  if (d && beta <= 2000) {
    const J = besselJn(beta, ordersFor(beta));
    const carsonHalf = d.carson / 2;
    const chHalf = s.bch != null ? s.bch / 2 : 0;
    const span = Math.max(carsonHalf * 1.25, chHalf * 1.1, 2.5 * fm);
    const px = (f: number) => xc + (f / span) * ((X1 - X0) / 2);
    const nShow = Math.min(J.length - 1, Math.floor(span / fm));
    // skip lines that would be closer than 2 px
    const step = Math.max(1, Math.ceil((2 * span) / fm / ((X1 - X0) / 2.5)));
    for (let n = -nShow; n <= nShow; n++) {
      if (n % step) continue;
      const a = Math.abs(J[Math.abs(n)]);
      if (a < 0.002) continue;
      sch.shape('line', { x1: px(n * fm), y1: YB, x2: px(n * fm), y2: YB - HT * a, class: 'sch-line', 'stroke-width': 2 }, 'back');
    }
    // Carson bandwidth
    sch.dim([px(-carsonHalf), YB + 30], [px(carsonHalf), YB + 30], `Carson ${si(d.carson, 'Hz', 4)}`, { off: -14 });
    if (s.bch != null) {
      const over = d.carson > s.bch;
      for (const sg of [-1, 1]) sch.shape('line', { x1: px(sg * chHalf), y1: YB - HT - 8, x2: px(sg * chHalf), y2: YB + 4, class: `sch-dim ${over ? 'hl' : ''}`.trim(), 'stroke-dasharray': '5 3' }, 'back');
      sch.text(Math.min(px(chHalf) + 3, X1 - 2), YB - HT - 10, `B_ch ${si(s.bch, 'Hz', 3)}`, `sch-hint ${over ? 'hl' : ''}`.trim(), px(chHalf) + 60 > W ? 'end' : 'start');
    }
    sch.text(X0, 40, `|J_n(β)|, lines every f_m`, 'sch-hint', 'start');
  } else if (d) sch.text(xc, YB - 40, 'β too large to draw the lines', 'sch-hint', 'middle');
  return sch.svg();
}
