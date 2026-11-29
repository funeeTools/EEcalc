/**
 * BER link diagram: bits → modulator → AWGN adder (N₀) → detector → bits with P_b, and the constellation of the
 * chosen modulation with its decision boundaries (dashed) drawn below.
 */

import type { CalcReport } from '@/core/calc/types';
import { Schematic } from '@/core/schematic/schematic';
import { si } from '@/core/units';
import { type BerState, fmtP, modName, orderOf } from './def';

const W = 460;
const H = 250;

export function berDiagram(s: BerState, r: CalcReport): SVGSVGElement {
  const sch = new Schematic(W, H);
  const d = r.ok ? (r.details as { ebn0: number; esn0: number; snr: number; pb: number; k: number; rs: number }) : undefined;
  const solving = s.solveFor !== 'ber';
  const tone = (on: boolean) => (on ? (r.ok ? 'solved' : 'hl') : '');
  const Y = 58;
  sch.text(8, Y - 14, 'bits', 'sch-hint', 'start');
  sch.text(8, Y + 4, si(s.rb, 'bit/s', 3), 'sch-value', 'start');
  sch.arrow([8, Y + 12], [74, Y + 12]);
  const SHORT: Record<string, string> = { bpsk: 'BPSK', qpsk: 'QPSK', fsk: 'BFSK', fskNc: 'BFSK', dbpsk: 'DBPSK', ook: 'OOK', ookNc: 'OOK' };
  sch.block(74, Y - 12, 98, 48, { label: 'Modulator', value: SHORT[s.mod] ?? modName(s) });
  sch.arrow([172, Y + 12], [206, Y + 12]);
  // AWGN adder
  sch.shape('circle', { cx: 220, cy: Y + 12, r: 13, class: 'sch-block' });
  sch.text(220, Y + 17, '+', 'sch-label', 'middle');
  sch.arrow([220, Y - 26], [220, Y - 1]);
  sch.text(228, Y - 22, 'AWGN, N₀', 'sch-hint', 'start');
  sch.arrow([233, Y + 12], [270, Y + 12]);
  const coherent = !['fskNc', 'dbpsk', 'ookNc'].includes(s.mod);
  sch.block(270, Y - 12, 100, 48, { label: 'Detector', value: coherent ? 'coherent' : s.mod === 'dbpsk' ? 'differential' : 'envelope' });
  sch.arrow([370, Y + 12], [W - 8, Y + 12]);
  sch.text(W - 8, Y - 26, `P_b = ${solving || r.ok ? fmtP(d ? d.pb : s.ber) : '—'}`, `sch-label ${tone(!solving)}`.trim(), 'end');
  // SNR forms under the chain
  const v = (k: 'ebn0' | 'esn0' | 'snr') => (d ? `${d[k].toFixed(2)} dB` : r.ok ? `${s[k]} dB` : '—').replace('-', '−');
  const solvedKey = (k: 'ebn0' | 'esn0' | 'snr') => (solving ? true : s.given !== k);
  sch.text(220, Y + 50, `E_b/N₀ = ${v('ebn0')}`, `sch-label ${solvedKey('ebn0') ? tone(true) : ''}`.trim(), 'middle');
  sch.text(220, Y + 66, `E_s/N₀ = ${v('esn0')} · SNR = ${v('snr')}`, 'sch-value', 'middle');

  // ── constellation sketch
  const cx = 230;
  const cy = 186;
  const R = 46;
  sch.shape('line', { x1: cx - R - 14, y1: cy, x2: cx + R + 14, y2: cy, class: 'sch-dim' }, 'back');
  sch.shape('line', { x1: cx, y1: cy - R - 10, x2: cx, y2: cy + R + 10, class: 'sch-dim' }, 'back');
  const dot = (x: number, y: number) => sch.shape('circle', { cx: x, cy: y, r: 3.2, class: 'sch-block solved' });
  const bnd = (x1: number, y1: number, x2: number, y2: number) => sch.shape('line', { x1, y1, x2, y2, class: 'sch-dim', 'stroke-dasharray': '3 3' }, 'back');
  const M = orderOf(s);
  if (s.mod === 'qam') {
    const L = Math.sqrt(M);
    const sq = Number.isInteger(L);
    // cross constellations (32, 128, 512): the n × n square with its corners cut (6×6 − 4 for 32-QAM)
    const pts: [number, number][] = [];
    if (sq) for (let i = 0; i < L; i++) for (let j = 0; j < L; j++) pts.push([i - (L - 1) / 2, j - (L - 1) / 2]);
    else {
      const n = Math.ceil(Math.sqrt(M * 1.125));
      const cut = (n * n - M) / 4;
      const c = Math.round(Math.sqrt(cut));
      for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) {
        const ci = Math.min(i, n - 1 - i);
        const cj = Math.min(j, n - 1 - j);
        if (ci < c && cj < c) continue;
        pts.push([i - (n - 1) / 2, j - (n - 1) / 2]);
      }
    }
    const span = Math.max(...pts.map((p) => Math.abs(p[0]))) * 2 + 1;
    const st = (2 * R) / span;
    if (span <= 9) for (let i = 1; i < span; i++) {
      const x = cx - R + i * st;
      bnd(x, cy - R, x, cy + R);
      bnd(cx - R, cy - R + i * st, cx + R, cy - R + i * st);
    }
    for (const [a, b] of pts) sch.shape('circle', { cx: cx + a * st, cy: cy + b * st, r: span > 17 ? 0.9 : span > 9 ? 2 : 3, class: 'sch-block solved' });
  } else if (s.mod === 'mpsk' || s.mod === 'qpsk' || s.mod === 'bpsk' || s.mod === 'dbpsk') {
    sch.shape('circle', { cx, cy, r: R, class: 'sch-dim', fill: 'none', 'stroke-dasharray': '2 4' }, 'back');
    for (let i = 0; i < M; i++) {
      const a = (2 * Math.PI * i) / M + (M === 4 ? Math.PI / 4 : 0);
      if (M <= 16) {
        const b = a + Math.PI / M;
        bnd(cx, cy, cx + (R + 10) * Math.cos(b), cy - (R + 10) * Math.sin(b));
      }
      dot(cx + R * Math.cos(a), cy - R * Math.sin(a));
    }
  } else if (s.mod === 'ook' || s.mod === 'ookNc') {
    dot(cx, cy);
    dot(cx + R, cy);
    if (s.mod === 'ook') bnd(cx + R / 2, cy - R, cx + R / 2, cy + R);
    else sch.shape('circle', { cx, cy, r: R * 0.55, class: 'sch-dim', fill: 'none', 'stroke-dasharray': '3 3' }, 'back');
  } else {
    // orthogonal BFSK: one tone per axis
    dot(cx + R, cy);
    dot(cx, cy - R);
    bnd(cx - 10, cy + 10, cx + R + 6, cy - R - 6);
  }
  sch.text(cx + R + 22, cy - 30, s.mod === 'fsk' || s.mod === 'fskNc' ? 'tone 1 / tone 2' : 'constellation', 'sch-hint', 'start');
  sch.text(cx + R + 22, cy - 16, `${d ? d.k : ''} bit/symbol`, 'sch-hint', 'start');
  sch.text(cx + R + 22, cy - 2, d ? `R_s = ${si(d.rs, 'Bd', 3)}` : '', 'sch-hint', 'start');
  sch.text(cx - R - 22, cy - 30, 'dashed: decision', 'sch-hint', 'end');
  sch.text(cx - R - 22, cy - 16, 'boundaries', 'sch-hint', 'end');
  return sch.svg();
}
