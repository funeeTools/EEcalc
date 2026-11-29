/** FFT bin resolution — the time record (N samples, window, T = N/f_s) → FFT → bins Δf apart with the tone between them. */

import type { CalcReport } from '@/core/calc/types';
import { Schematic } from '@/core/schematic/schematic';
import { si } from '@/core/units';
import type { FftState } from './def';
import { WINDOWS, kernel } from './model';

const W = 460;
const H = 256;

export function fftDiagram(st: FftState, r: CalcReport): SVGSVGElement {
  const s = new Schematic(W, H);
  const v = (k: string, d: number) => {
    const it = r.results.find((x) => x.key === k);
    return typeof it?.value === 'number' && Number.isFinite(it.value) ? it.value : d;
  };
  const sf = st.solveFor;
  const okTone = r.ok ? 'solved' : 'hl';
  const n = sf === 'n' ? v('n', st.n) : st.n;
  const fs = sf === 'fs' ? v('fs', st.fs) : st.fs;
  const df = v('df', st.df);
  const tRec = v('tRec', st.tRec);
  const c = WINDOWS[st.win]?.c ?? [1];
  const peak = c.reduce((a, x) => a + x, 0);

  // ── time record: a sine sampled N times, shaped by the window
  const x0 = 16;
  const x1 = 196;
  const yc = 120;
  const amp = 42;
  s.shape('line', { x1: x0, y1: yc, x2: x1, y2: yc, class: 'sch-line muted' });
  const M = 28; // drawn samples (representative, not N)
  const cyc = 3.35;
  const wAt = (u: number) => c.reduce((a, ck, k) => a + (k % 2 ? -1 : 1) * ck * Math.cos(2 * Math.PI * k * u), 0) / peak;
  const env: string[] = [];
  for (let i = 0; i <= 60; i++) {
    const u = i / 60;
    env.push(`${i ? 'L' : 'M'} ${(x0 + (x1 - x0) * u).toFixed(1)} ${(yc - amp * wAt(u)).toFixed(1)}`);
  }
  s.shape('path', { d: env.join(' '), class: 'sch-line muted', fill: 'none', 'stroke-dasharray': '4 3' });
  for (let i = 0; i < M; i++) {
    const u = i / M;
    const y = yc - amp * wAt(u) * Math.sin(2 * Math.PI * cyc * u);
    const x = x0 + (x1 - x0) * u;
    s.shape('line', { x1: x, y1: yc, x2: x, y2: y, class: 'sch-line' });
    s.shape('circle', { cx: x, cy: y, r: 2.4, class: 'sch-dot' });
  }
  s.text(x0, 30, `${WINDOWS[st.win]?.name ?? ''} window`, 'sch-hint', 'start');
  const nTone = sf === 'n' ? okTone : '';
  const fTone = sf === 'fs' ? okTone : '';
  s.text(x0, 48, `N = ${Math.round(n).toLocaleString('en-US')} samples`, `sch-label ${nTone}`.trim(), 'start');
  s.text(x0, 66, `at f_s = ${si(fs, 'Hz', 4)}`, `sch-value ${fTone}`.trim(), 'start');
  const tTone = sf === 'df' || st.targetAs !== 'tRec' ? 'solved' : '';
  s.dim([x0, 174], [x1, 174], `T = ${si(tRec, 's', 4)}`, { off: -14, tone: tTone });

  // ── FFT arrow
  s.arrow([206, yc], [246, yc]);
  s.text(226, yc - 10, 'FFT', 'sch-label');

  // ── bins around the tone: stems Δf apart, tone between bins
  const bx0 = 262;
  const bx1 = 448;
  const by = 160;
  const bh = 104;
  const kIn = (r.details as { kIn?: number } | undefined)?.kIn ?? 10.3;
  const off = kIn - Math.floor(kIn);
  const nb = 9;
  const step = (bx1 - bx0) / (nb - 1);
  const xOfBin = (j: number) => bx0 + j * step;
  const mid = Math.floor(nb / 2);
  const toneX = xOfBin(mid) + off * step;
  const level = (b: number) => Math.max(0, 1 + (20 * Math.log10(Math.abs(kernel(c, b)) + 1e-12)) / 100);
  s.shape('line', { x1: bx0 - 6, y1: by, x2: bx1 + 4, y2: by, class: 'sch-line' });
  const envB: string[] = [];
  for (let i = 0; i <= 120; i++) {
    const x = bx0 + ((bx1 - bx0) * i) / 120;
    envB.push(`${i ? 'L' : 'M'} ${x.toFixed(1)} ${(by - bh * level((x - toneX) / step)).toFixed(1)}`);
  }
  s.shape('path', { d: envB.join(' '), class: 'sch-line muted', fill: 'none', 'stroke-dasharray': '4 3' });
  for (let j = 0; j < nb; j++) {
    const x = xOfBin(j);
    const y = by - bh * level((x - toneX) / step);
    s.shape('line', { x1: x, y1: by, x2: x, y2: y, class: 'sch-line' });
    s.shape('circle', { cx: x, cy: y, r: 2.6, class: 'sch-dot' });
  }
  s.arrow([toneX, by + 22], [toneX, by + 4], { tone: 'hl' });
  s.text(toneX, by + 34, 'f_in', 'sch-value hl');
  const dfTone = sf === 'df' || st.targetAs !== 'df' ? 'solved' : '';
  s.dim([xOfBin(mid + 2), by + 18], [xOfBin(mid + 3), by + 18], '', { tone: dfTone });
  s.text(bx1, by + 56, `Δf = ${si(df, 'Hz', 4)}`, `sch-label ${dfTone}`.trim(), 'end');
  s.text(bx1, 30, 'bins (log scale)', 'sch-hint', 'end');
  const res6 = v('res6', NaN);
  if (Number.isFinite(res6)) s.text(bx1, 246, `two tones resolved ≥ ${si(res6, 'Hz', 3)} apart`, 'sch-value', 'end');
  return s.svg();
}
