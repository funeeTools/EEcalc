/** Rise time ↔ bandwidth — measurement chain: edge source → probe → (other stage) → scope, with the edges it shows. */

import type { CalcReport } from '@/core/calc/types';
import { Schematic } from '@/core/schematic/schematic';
import { si } from '@/core/units';
import type { RtState } from './def';

const W = 460;
const H = 236;

/** A small step glyph: flat, ramp of width `rise`, flat (x0..x0+w at baseline y) */
function edge(s: Schematic, x0: number, y: number, w: number, h: number, rise: number, tone = ''): void {
  const r = Math.max(2, Math.min(w - 8, rise));
  const xa = x0 + (w - r) / 2;
  s.shape('path', { d: `M ${x0} ${y} L ${xa} ${y} C ${xa + r * 0.35} ${y} ${xa + r * 0.25} ${y - h} ${xa + r} ${y - h} L ${x0 + w} ${y - h}`, class: `sch-line ${tone}`.trim(), fill: 'none' });
}

export function riseDiagram(st: RtState, r: CalcReport): SVGSVGElement {
  const s = new Schematic(W, H);
  const v = (k: string): number | null => {
    const it = r.results.find((x) => x.key === k);
    return typeof it?.value === 'number' ? it.value : null;
  };
  const d = (r.ok ? r.details : undefined) as { tScope: number; tProbe: number; tOther: number; tSys: number } | undefined;
  const sf = st.solveFor;
  const tone = (on: boolean) => (on ? (r.ok ? 'solved' : 'hl') : '');
  const lab = (t: string) => `sch-label ${t}`.trim();
  const val = (t: string) => `sch-value ${t}`.trim();
  const tr = v('tr') ?? st.tr;
  const bw = v('bw') ?? st.bw;
  const bwS = sf === 'bwScope' ? v('bwScope') : st.bwScope;
  const tMeas = v('tMeas') ?? st.tMeas;
  const err = v('err') ?? st.err;
  const Y = 118;
  const fmt = (x: number | null, u: string) => (x == null ? '?' : si(x, u, 3));

  // ── edge source
  const sx = 14;
  const sw = 104;
  s.block(sx, Y - 26, sw, 52, { label: 'Edge', value: [`t_r ${fmt(tr, 's')}`], tone: tone(sf === 'tr' || sf === 'tSig') });
  s.text(sx + sw / 2, Y + 44, `BW ${fmt(bw, 'Hz')}`, val(tone(sf !== 'tr')));
  s.text(sx + sw / 2, Y + 58, `f_knee ${tr ? si(0.5 / tr, 'Hz', 3) : '?'}`, 'sch-hint');
  edge(s, sx + 22, Y - 40, 60, 22, 8, tone(sf === 'tr' || sf === 'tSig'));

  // ── probe
  const px = 150;
  const pw = 78;
  const hasP = st.bwProbe != null;
  s.wire([[sx + sw, Y], [px, Y]]);
  s.block(px, Y - 22, pw, 44, { label: hasP ? 'Probe' : 'Direct', value: hasP ? si(st.bwProbe!, 'Hz', 3) : '50 Ω coax', tone: hasP ? '' : 'muted' });
  if (hasP && d) s.text(px + pw / 2, Y + 40, `t_p ${si(d.tProbe, 's', 3)}`, 'sch-value');

  // ── optional other stage
  let x = px + pw;
  if (st.tOther != null) {
    const ox = 252;
    const ow = 60;
    s.wire([[x, Y], [ox, Y]]);
    s.block(ox, Y - 22, ow, 44, { label: 'Other', value: si(st.tOther, 's', 3) });
    x = ox + ow;
  }

  // ── scope
  const cx = st.tOther != null ? 336 : 272;
  const cw = W - 14 - cx;
  s.wire([[x, Y], [cx, Y]]);
  const scTone = tone(sf === 'bwScope');
  s.block(cx, Y - 26, cw, 52, { label: 'Scope', value: `BW ${fmt(bwS, 'Hz')}`, tone: scTone });
  if (d) s.text(cx + cw / 2, Y + 40, `t_s ${si(d.tScope, 's', 3)}`, 'sch-value');
  edge(s, cx + cw / 2 - 34, Y - 40, 68, 22, 30, tone(sf !== 'tSig'));
  s.text(cx + cw / 2, Y + 58, `t_meas ${fmt(tMeas, 's')}`, lab(tone(sf !== 'tSig')));

  // ── the RSS sum
  const eqY = 212;
  s.text(14, eqY, 't_meas = √(t_r² + t_p² + t_s²' + (st.tOther != null ? ' + t_x²' : '') + ')', 'sch-label', 'start');
  s.text(W - 14, eqY, `ε = +${err == null ? '?' : err < 10 ? err.toPrecision(3) : err.toFixed(1)} %`, lab(tone(sf !== 'bwScope') || (err != null && err > 10 ? 'hl' : '')), 'end');
  if (d) s.text(W - 14, eqY - 16, `system ${si(d.tSys, 's', 3)}`, 'sch-hint', 'end');
  s.text(14, 24, 'Signal path: every stage adds its rise time root-sum-square', 'sch-hint', 'start');
  return s.svg();
}
