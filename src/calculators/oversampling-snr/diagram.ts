/** Oversampling SNR — ΔΣ modulator loop (loop filter, quantizer, feedback DAC) and the decimation filter. */

import type { CalcReport } from '@/core/calc/types';
import { Schematic, svgEl } from '@/core/schematic/schematic';
import { si } from '@/core/units';
import type { OsState } from './def';

const W = 460;
const SUP = '⁰¹²³⁴⁵⁶⁷⁸⁹';
const sup = (n: number) => String(n).split('').map((c) => SUP[+c]).join('');
const Y = 92;

export function osDiagram(st: OsState, r: CalcReport): SVGSVGElement {
  const d = r.ok ? (r.details as { sqnr: number; enob: number; osr: number; fs: number; bw: number } | undefined) : undefined;
  const s = new Schematic(W, 236);
  const parts = s.svg().querySelector('g.sch-parts')!;
  const t = (k: string) => (st.solveFor === k ? 'solved' : '');
  const lab = (tone: string) => `sch-label ${tone}`.trim();
  const shaped = st.l > 0;
  const osr = d ? d.osr : st.osr;
  const fs = d ? d.fs : st.fs;
  const bw = d ? d.bw : st.bw;

  s.text(14, Y - 26, 'x', 'sch-label', 'start');
  s.text(14, Y - 12, `${String(st.ain).replace('-', '−')} dBFS`, 'sch-value', 'start');
  s.terminal(20, Y);
  let x = 20;
  if (shaped) {
    const g = svgEl('g', { class: 'sch-part' });
    g.append(
      svgEl('circle', { cx: 68, cy: Y, r: 10, class: 'sch-body', fill: 'var(--sch-fill)' }),
      svgEl('path', { d: `M 63 ${Y} L 73 ${Y} M 68 ${Y - 5} L 68 ${Y + 5}`, class: 'sch-line', fill: 'none' }),
    );
    parts.appendChild(g);
    s.text(58, Y + 22, '−', 'sch-sign');
    s.wire([[x, Y], [58, Y]]);
    s.wire([[78, Y], [96, Y]]);
    s.block(96, Y - 24, 80, 48, { label: `H(z)`, value: `L = ${st.l}${st.l > 0 ? ' ∫' : ''}`, tone: t('l') });
    x = 176;
  }
  // quantizer with the error entering
  const qx = shaped ? 198 : 120;
  s.wire([[x, Y], [qx, Y]]);
  s.block(qx, Y - 24, 64, 48, { label: `N = ${st.n}`, value: 'bit Q', tone: t('n') });
  s.arrow([qx + 32, Y - 56], [qx + 32, Y - 24]);
  s.text(qx + 32, Y - 62, 'e: q²/12', 'sch-value');
  const nx = qx + 64 + 18;
  s.wire([[qx + 64, Y], [nx, Y]]);
  if (shaped) {
    s.dot(nx, Y);
    const yf = Y + 64;
    s.wire([[nx, Y], [nx, yf], [qx + 70, yf]]);
    s.block(qx - 6, yf - 15, 76, 30, { label: 'DAC' });
    s.wire([[qx - 6, yf], [68, yf], [68, Y + 10]]);
    s.text(W / 2, yf + 56, `NTF = (1 − z⁻¹)${sup(st.l)}: noise pushed above f_B`, 'sch-hint');
  }
  s.text(shaped ? 20 : 60, Y + (shaped ? 100 : 46), `f_s ${si(fs, 'Hz', 3)}`, lab(st.rateAs === 'bw' ? 'solved' : ''), shaped ? 'start' : 'middle');
  // decimator
  const dx = Math.max(nx + 20, 300);
  s.wire([[nx, Y], [dx, Y]]);
  s.block(dx, Y - 24, 82, 48, { label: `↓ ${+osr.toPrecision(4)}`, value: `sinc${sup(st.l + 1)}`, tone: t('osr') });
  s.wire([[dx + 82, Y], [440, Y]]).terminal(440, Y);
  s.text(dx + 41, Y - 32, `OSR ${+osr.toPrecision(4)}`, lab(t('osr')));
  s.text(W - 12, Y + 40, `f_B ${si(bw, 'Hz', 3)}`, lab(st.rateAs === 'fs' ? 'solved' : ''), 'end');
  if (d) {
    const tone = st.solveFor === 'sqnr' ? 'solved' : '';
    s.text(W - 12, Y + 56, `SQNR ${d.sqnr.toFixed(1).replace('-', '−')} dB`, lab(tone), 'end');
    s.text(W - 12, Y + 70, `ENOB ${d.enob.toFixed(2)} bits`, `sch-value ${tone}`.trim(), 'end');
  } else s.text(W - 12, Y + 70, 'No solution: see Notes', 'sch-caption hl', 'end');
  return s.svg();
}
