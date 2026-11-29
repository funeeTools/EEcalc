/** Balun / transformer drawings: one circuit per type, redrawn from the state and the report. */

import type { CalcReport } from '@/core/calc/types';
import { Schematic } from '@/core/schematic/schematic';
import { si } from '@/core/units';
import { transformer } from '../flyback-converter/diagram';
import { tline, vtline } from '../wilkinson-power-divider/tline';
import type { BalunState } from './def';

const W = 460;
const res = (r: CalcReport, k: string) => r.results.find((x) => x.key === k);
const ohm = (v: number) => si(v, 'Ω', 3);

/** Source V_s with its impedance Z_S; returns the node it drives. */
function source(sch: Schematic, s: BalunState, T: number, B: number, xOut: number, label = 'Z_S'): void {
  sch.source(30, T, B, { kind: 'ac', tone: 'muted' });
  sch.resistor([30, T], [100, T], { label, value: ohm(s.zs), tone: 'muted' });
  sch.wire([[100, T], [xOut, T]]);
  sch.ground(30, B);
}

/** A two-wire line on a core: conductors a (top) and b (bottom) from x0 to x1, a dashed core outline around. */
function wound(sch: Schematic, x0: number, x1: number, ya: number, yb: number, label: string, value: string): void {
  sch.shape('rect', { x: x0 + 8, y: ya - 12, width: x1 - x0 - 16, height: yb - ya + 24, rx: 6, class: 'sch-dim', fill: 'none', 'stroke-dasharray': '5 4' }, 'back');
  sch.wire([[x0, ya], [x1, ya]]).wire([[x0, yb], [x1, yb]]);
  sch.shape('line', { x1: x0 + 14, y1: ya, x2: x1 - 14, y2: ya, class: 'sch-body' });
  sch.shape('line', { x1: x0 + 14, y1: yb, x2: x1 - 14, y2: yb, class: 'sch-body' });
  // short hatching between the conductors marks a transmission line
  for (let x = x0 + 24; x < x1 - 16; x += 16) sch.shape('line', { x1: x, y1: ya + 4, x2: x + 6, y2: yb - 4, class: 'sch-dim' });
  sch.text((x0 + x1) / 2, ya - 18, label, 'sch-label');
  sch.text((x0 + x1) / 2, yb + 26, value, 'sch-value');
}

export function drawing(s: BalunState, r: CalcReport): SVGSVGElement {
  const H = 290;
  const sch = new Schematic(W, H);
  const ok = r.ok;
  const zcUsed = res(r, 'zcUsed')?.value as number | undefined;
  const lineTxt = `Z_c ${zcUsed ? ohm(zcUsed) : s.zc > 0 ? ohm(s.zc) : 'opt.'} · ℓ ${si(s.len, 'm', 3)}`;
  const caption = (t: string) => sch.text(16, 22, t, 'sch-caption', 'start');
  const load = (x: number, y0: number, y1: number, extra = '') => sch.resistor([x, y0], [x, y1], { label: 'Z_L', value: [ohm(s.zl), ...(extra ? [extra] : [])], tone: 'muted' });
  switch (s.type) {
    case 'qw': {
      const T = 90;
      const B = 210;
      const secs = (r.details?.sections as number[] | undefined) ?? [];
      source(sch, s, T, B, 130);
      const n = Math.max(secs.length, 1);
      const span = 240;
      const wSec = span / n;
      const q = res(r, 'qLen');
      secs.forEach((z, i) => {
        const a = 130 + i * wSec + 4;
        tline(sch, a, a + wSec - 8, T, n === 1 ? `Z₁ ${ohm(z)}` : `Z_${i + 1}`, n === 1 ? ['λ/4', q?.display ?? ''] : [ohm(z)], { tone: 'solved' });
        if (i > 0) sch.wire([[a - 8, T], [a, T]]);
      });
      sch.wire([[370 - 4, T], [396, T]]);
      load(396, T, B);
      sch.wire([[30, B], [396, B]]);
      caption(n === 1 ? 'Quarter-wave transformer' : `${n}-section ${s.profile === 'cheb' ? 'Chebyshev' : 'binomial'} transformer, each λ/4 = ${q?.display ?? ''}`);
      break;
    }
    case 'g11': {
      const T = 90;
      const Bc = 150;
      const G = 220;
      source(sch, s, T, G, 160);
      wound(sch, 160, 320, T, Bc, 'line on core', lineTxt);
      sch.wire([[160, Bc], [140, Bc], [140, G]]).dot(140, G);
      sch.wire([[30, G], [140, G]]);
      sch.wire([[320, T], [384, T]]).wire([[320, Bc], [384, Bc]]);
      load(384, T, Bc, 'balanced');
      caption('Guanella 1:1 current balun');
      break;
    }
    case 'g14': {
      const a1 = 70;
      const b1 = 110;
      const a2 = 170;
      const b2 = 210;
      const G = 260;
      source(sch, s, a1, G, 170);
      wound(sch, 170, 320, a1, b1, '', '');
      wound(sch, 170, 320, a2, b2, '', '');
      sch.text(245, a1 - 18, `two lines: ${lineTxt}`, 'sch-label');
      // inputs in parallel
      sch.wire([[140, a1], [140, a2], [170, a2]]).dot(140, a1);
      sch.wire([[170, b1], [152, b1], [152, G]]).wire([[170, b2], [152, b2]]).dot(152, b2).dot(152, G);
      sch.wire([[30, G], [152, G]]);
      // outputs in series
      sch.wire([[320, b1], [345, b1], [345, a2], [320, a2]]);
      sch.wire([[320, a1], [384, a1]]).wire([[320, b2], [384, b2]]);
      load(384, a1, b2, 'balanced');
      caption('Guanella 1:4 balun (inputs parallel, outputs series)');
      break;
    }
    case 'r14': {
      const T = 90;
      const Bc = 150;
      const G = 230;
      source(sch, s, T, G, 170);
      wound(sch, 170, 320, T, Bc, `line on core · L_w ${s.lw > 0 ? si(s.lw, 'H', 3) : 'ideal'}`, '');
      sch.text(245, Bc + 26, lineTxt, 'sch-value');
      sch.wire([[170, Bc], [158, Bc], [158, G]]).dot(158, G);
      // bootstrap: far end of the bottom conductor back to the input
      sch.wire([[320, Bc], [340, Bc], [340, 196], [136, 196], [136, T]]).dot(136, T);
      sch.wire([[30, G], [400, G]]);
      sch.wire([[320, T], [400, T]]);
      load(400, T, G);
      caption('Ruthroff 1:4 unun (bootstrap)');
      break;
    }
    case 'coax41': {
      const T = 80;
      const Bn = 220;
      const ll = res(r, 'loopLen');
      source(sch, s, T, 170, 260);
      sch.wire([[260, T], [384, T]]).dot(260, T);
      vtline(sch, 260, T + 20, Bn - 20, 'λ/2 coax loop', [ok && ll ? ll.display : '', `Z_c ${zcUsed ? ohm(zcUsed) : ''}`], { left: true, tone: 'solved' });
      sch.wire([[260, T], [260, T + 20]]).wire([[260, Bn - 20], [260, Bn]]).wire([[260, Bn], [400, Bn]]).dot(260, Bn);
      sch.ground(286, (T + Bn) / 2 + 22);
      sch.wire([[267, (T + Bn) / 2 + 22], [286, (T + Bn) / 2 + 22]]);
      sch.text(292, (T + Bn) / 2 + 8, 'shields', 'sch-hint', 'start');
      load(384, T, Bn, 'balanced');
      sch.text(268, T - 10, 'A', 'sch-pin', 'start');
      sch.text(268, Bn + 16, 'B', 'sch-pin', 'start');
      caption('λ/2 coaxial 4:1 balun');
      break;
    }
    case 'sleeve': {
      const yc = 150;
      const x0 = 40;
      const xs = 220;
      const xe = 370;
      const ll = res(r, 'sleeveLen');
      // coax: shield outline and centre conductor; sleeve around the end, shorted at xs
      sch.shape('rect', { x: x0, y: yc - 18, width: xe - x0, height: 36, class: 'sch-body', fill: 'var(--sch-fill)' });
      sch.shape('line', { x1: x0, y1: yc, x2: xe + 30, y2: yc, class: 'sch-body' });
      // sleeve: a tube open at the feed-point end (right), shorted to the shield at the far end (left)
      sch.shape('path', { d: `M ${xe} ${yc - 44} L ${xs} ${yc - 44} L ${xs} ${yc + 44} L ${xe} ${yc + 44}`, class: 'sch-body', fill: 'none' });
      sch.shape('line', { x1: xs, y1: yc - 44, x2: xs, y2: yc - 18, class: 'sch-plate' });
      sch.shape('line', { x1: xs, y1: yc + 18, x2: xs, y2: yc + 44, class: 'sch-plate' });
      sch.text(xe + 6, yc + 40, 'open end', 'sch-hint', 'start');
      sch.wire([[xe, yc - 18], [xe + 30, yc - 18]]);
      sch.terminal(xe + 30, yc - 18).terminal(xe + 30, yc);
      sch.text(xe + 38, yc - 14, 'to the', 'sch-hint', 'start').text(xe + 38, yc + 4, 'antenna', 'sch-hint', 'start');
      sch.dim([xs, yc - 58], [xe, yc - 58], `ℓ = λ/4 = ${ok && ll ? ll.display : '—'}`, { tone: 'solved' });
      sch.dim([xs - 16, yc - 44], [xs - 16, yc + 44], '');
      sch.text(xs - 20, yc - 50, `D ${si(s.dOut, 'm', 3)}`, 'sch-label', 'end');
      sch.dim([x0 + 24, yc - 18], [x0 + 24, yc + 18], '');
      sch.text(x0 + 30, yc + 36, `d ${si(s.dIn, 'm', 3)} (shield)`, 'sch-value', 'start');
      sch.text(xs + 8, yc + 62, `εᵣ ${s.erSl} · Z_s ${res(r, 'zStub')?.display ?? ''}`, 'sch-value', 'start');
      sch.text(xs + 6, yc - 30, 'short', 'sch-hint', 'start');
      sch.text(x0, yc - 26, 'coax from the transmitter', 'sch-hint', 'start');
      caption('λ/4 sleeve (bazooka) balun');
      break;
    }
    case 'wound': {
      const T = 90;
      const B = 210;
      source(sch, s, T, B, 210);
      sch.wire([[30, B], [210, B]]);
      transformer(sch, 210, 250, T, B, { flyback: false, tone: 'solved' });
      sch.wire([[250, T], [380, T]]).wire([[250, B], [380, B]]);
      load(380, T, B);
      const ns = res(r, 'ns');
      sch.text(196, (T + B) / 2 + 4, `N_p ${s.np}`, 'sch-label', 'end');
      sch.text(264, (T + B) / 2 + 4, `N_s ${ok && ns ? ns.display : '—'}`, 'sch-label solved', 'start');
      sch.text(230, B + 22, `L_p ${s.lp > 0 ? si(s.lp, 'H', 3) : 'ideal'}`, 'sch-value');
      caption('Wound (flux-coupled) transformer');
      break;
    }
  }
  return sch.svg();
}
