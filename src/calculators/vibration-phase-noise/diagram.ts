/** Sketch: oscillator on a vibrating mount (→ ×N) → output spectrum with the vibration sidebands or noise skirt. */

import type { CalcReport } from '@/core/calc/types';
import { Schematic } from '@/core/schematic/schematic';
import { si } from '@/core/units';
import type { VibState } from './def';
import { type PsdPoint, psdAt, randomL } from './model';

export function vibDiagram(s: VibState, r: CalcReport): SVGSVGElement {
  const W = 440;
  const H = 222;
  const sch = new Schematic(W, H);
  // numbers in the drawing use a real minus sign
  const txt = (x: number, y: number, t: string, cls?: string, anchor?: 'start' | 'middle' | 'end') => sch.text(x, y, t.replace(/-(?=\d)/g, '−'), cls, anchor);
  const det = r.ok ? (r.details as { fo: number; level: number; pts: PsdPoint[] | null }) : null;
  const tone = (k: string) => (k === s.solveFor ? (r.ok ? 'solved' : 'hl') : '');
  const sine = s.vib === 'sine';
  const ppb = (g: number) => `${+(g * 1e9).toPrecision(3)} ppb/g`;

  // oscillator on its mount
  sch.block(24, 54, 118, 58, { label: 'Oscillator', value: [si(s.f0, 'Hz', 4)] });
  txt(83, 44, `Γ = ${s.solveFor === 'gamma' && !det ? '—' : ppb(s.gamma)}`, `sch-label ${tone('gamma')}`.trim());
  sch.shape('line', { x1: 16, y1: 118, x2: 150, y2: 118, class: 'sch-rail' });
  for (let x = 22; x <= 146; x += 12) sch.shape('line', { x1: x, y1: 118, x2: x - 7, y2: 126, class: 'sch-line' });
  sch.arrow([83, 152], [83, 130], { tone: tone('amp') || tone('psd') });
  sch.arrow([83, 152], [83, 174], { tone: tone('amp') || tone('psd') });
  const vibTxt = sine
    ? [`A = ${s.solveFor === 'amp' && !det ? '—' : `${+s.amp.toPrecision(3)} g ${s.ampForm}`}`, `sine at f_v = ${si(s.fv, 'Hz', 3)}`]
    : [s.psdMode === 'flat' ? `G = ${s.solveFor === 'psd' && !det ? '—' : `${+s.psd.toPrecision(3)} g²/Hz`}` : 'G(f) from points', `random, ${si(s.psdMode === 'flat' ? s.fLo : Math.min(...s.psdPts.map((p) => p.f)), 'Hz', 3)} – ${si(s.psdMode === 'flat' ? s.fHi : Math.max(...s.psdPts.map((p) => p.f)), 'Hz', 3)}`];
  txt(96, 150, vibTxt[0], `sch-label ${tone('amp') || tone('psd')}`.trim(), 'start');
  txt(96, 166, vibTxt[1], 'sch-value', 'start');

  // output path, optional ×N
  const yo = 83;
  let x = 142;
  if (s.mult !== 1) {
    sch.wire([[x, yo], [166, yo]]);
    sch.block(166, yo - 15, 40, 30, { label: `×${+s.mult.toPrecision(3)}` });
    x = 206;
  }
  sch.wire([[x, yo], [236, yo]]);
  sch.arrow([224, yo], [240, yo]);

  // spectrum
  const xc = 336;
  const yb = 150;
  const yt = 36;
  sch.wire([[248, yb], [424, yb]]);
  sch.wire([[xc, yb], [xc, yt]]);
  sch.dot(xc, yt);
  txt(xc, yb + 14, `${si(det?.fo ?? s.f0 * s.mult, 'Hz', 4)}`, 'sch-hint');
  const lvl = det?.level ?? (sine ? s.spur : s.pn);
  const span = Math.max(60, Math.min(220, -lvl + 30));
  const yOf = (l: number) => yt + Math.max(0, Math.min(1, -l / span)) * (yb - yt);
  if (sine) {
    const ys = yOf(lvl);
    for (const sgn of [-1, 1]) {
      const xs = xc + sgn * 48;
      sch.wire([[xs, yb], [xs, ys]], tone('spur'));
      sch.dot(xs, ys, tone('spur'));
    }
    txt(xc - 48, yb + 14, '−f_v', 'sch-hint');
    txt(xc + 48, yb + 14, '+f_v', 'sch-hint');
    // the level sits on the sidebands themselves, clear of the carrier line
    const lv = det ? `${lvl.toFixed(1)} dBc` : '—';
    for (const sgn of [-1, 1]) txt(xc + sgn * 48, ys - 10, lv, `sch-label sch-halo ${tone('spur')}`.trim());
  } else if (det?.pts) {
    const pts = det.pts;
    const lo = Math.log10(pts[0].f);
    const hi = Math.log10(pts[pts.length - 1].f);
    const n = 40;
    const side = (sgn: number) =>
      Array.from({ length: n + 1 }, (_, i) => {
        const f = 10 ** (lo + ((hi - lo) * i) / n);
        const l = randomL(s.gamma, det.fo, psdAt(pts, f), f);
        return [xc + sgn * (8 + (72 * i) / n), yOf(l)] as [number, number];
      });
    for (const sgn of [-1, 1]) {
      const p = side(sgn);
      sch.shape('path', { d: `M ${p[0][0]} ${yb} ` + p.map((q) => `L ${q[0].toFixed(1)} ${q[1].toFixed(1)}`).join(' ') + ` L ${p[n][0]} ${yb} Z`, class: 'xs-hot' }, 'back');
    }
    txt(W - 16, 208, `ℒ_v(${si(s.fm, 'Hz', 3)}) = ${lvl.toFixed(1)} dBc/Hz`, `sch-label ${tone('pn')}`.trim(), 'end');
  }
  txt(W - 16, 188, sine ? 'discrete sidebands at ±f_v' : 'noise skirt over the vibration band', 'sch-hint', 'end');
  txt(16, 208, `Δf/f = Γ·a${s.mult !== 1 ? ` · output ×${+s.mult.toPrecision(3)}: +${(20 * Math.log10(s.mult)).toFixed(1)} dB` : ''}`, 'sch-value', 'start');
  return sch.svg();
}
