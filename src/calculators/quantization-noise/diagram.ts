/** Quantization noise — the quantizer with its dither input, and the additive-noise model that replaces it. */

import type { CalcReport } from '@/core/calc/types';
import { Schematic, svgEl } from '@/core/schematic/schematic';
import { si } from '@/core/units';
import type { QnState } from './def';
import type { QnResult } from './model';

const W = 460;

function sum(s: Schematic, x: number, y: number): void {
  const g = svgEl('g', { class: 'sch-part' });
  g.append(
    svgEl('circle', { cx: x, cy: y, r: 10, class: 'sch-body', fill: 'var(--sch-fill)' }),
    svgEl('path', { d: `M ${x - 5} ${y} L ${x + 5} ${y} M ${x} ${y - 5} L ${x} ${y + 5}`, class: 'sch-line', fill: 'none' }),
  );
  s.svg().querySelector('g.sch-parts')!.appendChild(g);
}

const db = (v: number) => `${v.toFixed(1).replace('-', '−')} dB`;

export function qnDiagram(st: QnState, r: CalcReport): SVGSVGElement {
  const d = r.ok ? (r.details as QnResult | undefined) : undefined;
  const s = new Schematic(W, 276);
  const hasD = st.dither !== 'none' && !(st.dither === 'gauss' && !(st.sigmaD > 0));
  const dName = st.dither === 'rpdf' ? 'RPDF ±½ LSB' : st.dither === 'tpdf' ? 'TPDF ±1 LSB' : st.dither === 'gauss' ? `Gauss σ ${st.sigmaD} LSB` : 'none';
  const lvTone = st.solveFor === 'level' ? 'solved' : '';
  const nTone = st.solveFor === 'n' ? 'solved' : '';
  const clip = d && d.po > 0.01 * (d.pq + d.pd);

  // ── real quantizer
  const Y = 74;
  s.text(12, 22, 'Quantizer', 'sch-caption', 'start');
  s.source(46, Y, Y + 46, { kind: 'ac', tone: lvTone });
  s.ground(46, Y + 46);
  s.text(70, Y - 30, `x: ${st.type === 'gauss' ? 'Gaussian' : st.type}`, 'sch-value', 'start');
  s.text(70, Y - 16, `${d ? `${st.level.toFixed(1).replace('-', '−')} dBFS` : 'L ?'}`, `sch-label ${lvTone}`.trim(), 'start');
  const sx = 150;
  s.wire([[46, Y], [sx - 10, Y]]);
  sum(s, sx, Y);
  s.arrow([sx, Y + 46], [sx, Y + 10], { tone: hasD ? '' : 'muted', dashed: !hasD });
  s.text(sx, Y + 60, `ν ${dName}`, hasD ? 'sch-value' : 'sch-hint');
  // quantizer block with a staircase glyph
  const qx = 200;
  const qw = 142;
  s.wire([[sx + 10, Y], [qx, Y]]);
  s.block(qx, Y - 34, qw, 68, { tone: clip ? 'hl' : nTone });
  let p = `M ${qx + 14} ${Y + 22}`;
  for (let i = 0; i < 6; i++) p += ` h 7 v -7`;
  p += ' h 7';
  s.shape('path', { d: p, class: 'sch-body', fill: 'none' });
  s.shape('path', { d: `M ${qx + 12} ${Y + 26} L ${qx + 60} ${Y - 26}`, class: 'sch-line', fill: 'none', 'stroke-dasharray': '2 3' });
  s.text(qx + 72, Y - 10, `N = ${d || st.solveFor !== 'n' ? st.n : '?'} bits`, `sch-label ${nTone}`.trim(), 'start');
  s.text(qx + 72, Y + 8, d ? `q ${si(d.q, 'V', 3)}` : '', 'sch-value', 'start');
  s.wire([[qx + qw, Y], [440, Y]]).terminal(440, Y, 'y', 'middle');
  s.text(qx + qw / 2, Y - 42, `V_FS ${si(st.vfs, 'V', 3)} p-p${clip ? ' · clipping' : ''}`, clip ? 'sch-value hl' : 'sch-hint');

  // ── equivalent additive model: input + dither ν + granular error e + clipping error c
  const Y2 = 212;
  const [x1, x2, x3] = [130, 230, 330];
  s.text(12, Y2 - 52, 'Equivalent noise model', 'sch-caption', 'start');
  s.wire([[46, Y2], [x1 - 10, Y2]]).terminal(46, Y2, 'x', 'middle');
  sum(s, x1, Y2);
  s.arrow([x1, Y2 + 40], [x1, Y2 + 10], { tone: hasD ? '' : 'muted', dashed: !hasD });
  s.text(x1, Y2 + 54, hasD && d ? `ν ${si(Math.sqrt(d.pd), 'V', 3)}` : 'ν none', hasD ? 'sch-value' : 'sch-hint');
  s.wire([[x1 + 10, Y2], [x2 - 10, Y2]]);
  sum(s, x2, Y2);
  s.arrow([x2, Y2 + 40], [x2, Y2 + 10]);
  s.text(x2, Y2 + 54, d ? `e ${si(d.vq, 'V', 3)}` : 'e  q/√12', 'sch-value');
  s.text(x2, Y2 - 28, 'e: uniform ±q/2, q/√12, white to f_s/2', 'sch-hint');
  s.wire([[x2 + 10, Y2], [x3 - 10, Y2]]);
  sum(s, x3, Y2);
  // clipping error: drawn red when it matters, grey and dashed when the peaks stay inside full scale
  const hasC = d != null && d.po > 0;
  s.arrow([x3, Y2 + 40], [x3, Y2 + 10], { tone: clip ? 'hl' : 'muted', dashed: !clip });
  s.text(x3, Y2 + 54, hasC ? `c ${(10 * Math.log10(d!.po / d!.psig)).toFixed(1).replace('-', '−')} dBc` : 'c none', clip ? 'sch-value hl' : 'sch-hint');
  s.wire([[x3 + 10, Y2], [440, Y2]]).terminal(440, Y2);
  s.text(W - 12, Y2 - 10, 'y = x + ν + e + c', 'sch-label', 'end');
  if (d) {
    const tone = st.solveFor === 'snr' ? 'solved' : '';
    s.text(W - 12, Y + 44, `SNR ${db(d.snr)}`, `sch-label ${tone}`.trim(), 'end');
    s.text(W - 12, Y + 58, `ENOB ${d.enob.toFixed(2)} bits`, `sch-value ${tone}`.trim(), 'end');
  } else s.text(W - 12, Y + 58, 'No solution: see Notes', 'sch-caption hl', 'end');
  return s.svg();
}
