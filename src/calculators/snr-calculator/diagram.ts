/** SNR calculator — block diagram: the signal and every noise source summed, then the noise bandwidth B. */

import type { CalcReport } from '@/core/calc/types';
import { Schematic, svgEl } from '@/core/schematic/schematic';
import { si } from '@/core/units';
import type { SnrState } from './def';

const W = 460;
const BX = 300; // noise bus
const ROW = 17;

const dbm = (p: number) => `${(10 * Math.log10(p / 1e-3)).toFixed(1).replace('-', '−')} dBm`;
const short = (t: string, n = 20) => (t.length > n ? `${t.slice(0, n - 1)}…` : t);

export function snrDiagram(st: SnrState, r: CalcReport): SVGSVGElement {
  const d = r.ok ? (r.details as { S: number; N: number; contrib: { name: string; p: number; main: boolean }[]; dominant: string; metrics: { snr: number; ebn0: number } } | undefined) : undefined;
  const rows = d?.contrib ?? [{ name: st.noiseAs === 'nf' ? 'Receiver (NF)' : 'Main noise', p: NaN, main: true }, ...(st.others ?? []).map((o, i) => ({ name: o.name || `Noise ${i + 2}`, p: NaN, main: false }))];
  const n = rows.length;
  const y0 = 24;
  const ys = y0 + (n - 1) * ROW + 44; // signal line / Σ centre
  const s = new Schematic(W, ys + 92);
  const parts = s.svg().querySelector('g.sch-parts')!;
  const domIdx = d && n > 1 ? rows.findIndex((c) => c.p === Math.max(...rows.map((x) => x.p))) : -1;

  s.text(BX - 12, y0 - 8, 'Uncorrelated noise (power in B)', 'sch-hint', 'end');
  rows.forEach((c, i) => {
    const y = y0 + 8 + i * ROW;
    const tone = i === 0 && st.solveFor === 'noise' ? 'solved' : i === domIdx ? 'hl' : '';
    const extra = i === 0 && st.noiseAs === 'nf' ? ` NF ${+st.nf.toFixed(2)} dB` : '';
    const val = Number.isFinite(c.p) && d ? `${dbm(c.p)} · ${((c.p / d.N) * 100).toFixed(0)} %` : '';
    s.text(BX - 12, y + 4, `${short(extra ? c.name.replace(' (NF)', '') : c.name, extra ? 14 : 20)}${extra}  ${val}`.trim(), tone ? `sch-value ${tone}` : 'sch-value', 'end');
    s.wire([[BX - 8, y], [BX, y]]);
    if (i > 0) s.dot(BX, y);
  });
  s.arrow([BX, y0 + 8], [BX, ys - 10]);

  // signal source
  const sx = 70;
  const sigTone = st.solveFor === 'sig' ? 'solved' : '';
  s.source(sx, ys, ys + 50, { kind: 'ac', tone: sigTone });
  s.ground(sx, ys + 50);
  const sTxt = d ? (st.sigAs === 'v' ? `V_s ${si(Math.sqrt(d.S * st.r), 'V', 3)}` : `S ${dbm(d.S)}`) : 'S ?';
  s.text(sx + 24, ys - 8, sTxt, `sch-label ${sigTone}`.trim(), 'start');
  s.wire([[sx, ys], [BX - 10, ys]]);

  // summing node
  const g = svgEl('g', { class: 'sch-part' });
  g.append(
    svgEl('circle', { cx: BX, cy: ys, r: 10, class: 'sch-body', fill: 'var(--sch-fill)' }),
    svgEl('path', { d: `M ${BX - 5} ${ys} L ${BX + 5} ${ys} M ${BX} ${ys - 5} L ${BX} ${ys + 5}`, class: 'sch-line', fill: 'none' }),
  );
  parts.appendChild(g);

  // noise bandwidth
  const bx = 336;
  const bTone = st.solveFor === 'bw' ? 'solved' : '';
  const bw = st.bw;
  s.wire([[BX + 10, ys], [bx, ys]]);
  s.block(bx, ys - 20, 64, 40, { label: 'B', value: d || st.solveFor !== 'bw' ? si(bw, 'Hz', 3) : '?', tone: bTone });
  s.wire([[bx + 64, ys], [440, ys]]).terminal(440, ys, 'out', 'middle');

  const outTone = st.solveFor === 'snr' ? 'solved' : '';
  if (d) {
    s.text(W - 12, ys + 44, `SNR ${d.metrics.snr.toFixed(1).replace('-', '−')} dB`, `sch-label ${outTone}`.trim(), 'end');
    s.text(W - 12, ys + 58, `E_b/N₀ ${d.metrics.ebn0.toFixed(1).replace('-', '−')} dB`, `sch-value ${outTone}`.trim(), 'end');
    if (domIdx >= 0) s.text(12, ys + 84, `Limited by ${short(rows[domIdx].name, 26)} (${((rows[domIdx].p / d.N) * 100).toFixed(0)} %)`, 'sch-caption hl', 'start');
  } else s.text(W - 12, ys + 58, 'No solution: see Notes', 'sch-caption hl', 'end');
  return s.svg();
}
