/**
 * Fading sketch: received level over time (or position) around its mean, the receiver threshold M dB below,
 * and the fades that cross it in red. The trace is an illustration built from a fixed sum of sinusoids
 * (Jakes-style), shaped by the chosen model (Rayleigh / Rician K, shadowing, diversity); it is not a
 * statistically exact sample, so the labels carry the computed numbers.
 */

import type { CalcReport } from '@/core/calc/types';
import { Schematic } from '@/core/schematic/schematic';
import type { LinkMarginState } from './def';

const N_SIN = 8;
// fixed pseudo-random Doppler frequencies (cycles over the window) and phases per branch
const freqs = (b: number) => Array.from({ length: N_SIN }, (_, n) => 3 * (3.1 + 2.7 * Math.cos((2 * Math.PI * (n + 0.5 + 0.37 * b)) / N_SIN) * (1 + 0.6 * Math.sin(1.7 * n + b))));
const phases = (b: number) => Array.from({ length: N_SIN }, (_, n) => (2 * Math.PI * ((n * 0.618 + b * 0.414) % 1)));

/** Power gain (linear, unit mean) of one branch at t ∈ [0, 1]. */
function branch(t: number, b: number, kLin: number): number {
  const f = freqs(b);
  const ph = phases(b);
  let re = 0;
  let im = 0;
  for (let n = 0; n < N_SIN; n++) {
    re += Math.cos(2 * Math.PI * f[n] * t + ph[n]);
    im += Math.sin(2 * Math.PI * f[n] * t * 0.93 + 1.3 * ph[n]);
  }
  re /= Math.sqrt(N_SIN);
  im /= Math.sqrt(N_SIN);
  const los = Math.sqrt(kLin / (kLin + 1));
  const sc = 1 / Math.sqrt(kLin + 1);
  return (los + sc * re) ** 2 + (sc * im) ** 2;
}

export function fadingDiagram(s: LinkMarginState, r: CalcReport): SVGSVGElement {
  const W = 440;
  const H = 246;
  const sch = new Schematic(W, H);
  const solvedM = s.solveFor === 'margin';
  const failed = !r.ok;
  const M = s.margin;
  const kLin = s.fast === 'rician' ? 10 ** (s.kDb / 10) : 0;
  const L = s.fast === 'none' ? 1 : Math.max(1, Math.min(8, Math.round(s.branches)));
  const sigma = s.sigma > 0 ? s.sigma : 0;

  // plot box
  const x0 = 46;
  const x1 = 330;
  const yTop = 34;
  const yBot = 182;
  // a negative margin puts the threshold above the mean: make room for it and its labels
  const dbTop = Number.isFinite(M) && M < 0 ? Math.round(-M + 22) : 12;
  const dbBot = Math.min(-36, -(Number.isFinite(M) ? Math.min(Math.max(M, 0), 60) : 20) - 8);
  const yOf = (db: number) => yTop + ((dbTop - Math.max(Math.min(db, dbTop), dbBot)) / (dbTop - dbBot)) * (yBot - yTop);
  sch.shape('rect', { x: x0, y: yTop, width: x1 - x0, height: yBot - yTop, class: 'sch-box', fill: 'none' }, 'back');
  sch.text(x0 - 6, yTop + 4, `+${dbTop}`, 'sch-hint', 'end');
  sch.text(x0 - 6, yBot, `${Math.round(dbBot)}`.replace('-', '−'), 'sch-hint', 'end');
  sch.text(x0, yBot + 16, 'time or position →', 'sch-hint', 'start');
  sch.text(x0, yTop - 10, 'received level, dB re. mean', 'sch-hint', 'start');

  // trace
  const n = 600;
  const pts: [number, number, number][] = [];
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    let g = 0;
    if (s.fast === 'none') g = 1;
    else if (L === 1) g = branch(t, 0, kLin);
    else if (s.combining === 'sc') for (let b = 0; b < L; b++) g = Math.max(g, branch(t, b, kLin));
    else for (let b = 0; b < L; b++) g += branch(t, b, kLin);
    const shadow = sigma * (0.9 * Math.sin(2 * Math.PI * (0.55 * t + 0.12)) + 0.45 * Math.sin(2 * Math.PI * (1.4 * t + 0.6)));
    const db = 10 * Math.log10(Math.max(g, 1e-6)) + shadow;
    pts.push([x0 + t * (x1 - x0), yOf(db), db]);
  }
  sch.shape('polyline', { points: pts.map((p) => `${p[0].toFixed(1)},${p[1].toFixed(1)}`).join(' '), class: 'sch-line', fill: 'none' }, 'back');

  // mean and threshold
  const yMean = yOf(0);
  sch.shape('line', { x1: x0, y1: yMean, x2: x1, y2: yMean, class: 'sch-dim', 'stroke-dasharray': '5 4' }, 'back');
  const below = Number.isFinite(M) && M < 0; // threshold above the mean: swap the label sides
  sch.text(x1 + 8, below ? yMean + 13 : yMean - 4, 'mean level', 'sch-value', 'start');
  if (Number.isFinite(M) && !failed) {
    const yTh = yOf(-M);
    // fades below the threshold in red
    let seg: string[] = [];
    const flush = () => {
      if (seg.length > 1) sch.shape('polyline', { points: seg.join(' '), class: 'sch-line hl', fill: 'none' }, 'back');
      seg = [];
    };
    for (const p of pts) {
      if (p[2] < -M) seg.push(`${p[0].toFixed(1)},${p[1].toFixed(1)}`);
      else flush();
    }
    flush();
    sch.shape('line', { x1: x0, y1: yTh, x2: x1, y2: yTh, class: 'sch-dim hl', 'stroke-dasharray': '6 3' }, 'back');
    sch.text(x1 + 8, below ? yTh - 17 : yTh + 13, 'threshold', 'sch-value hl', 'start');
    sch.text(x1 + 8, below ? yTh - 4 : yTh + 26, '(sensitivity)', 'sch-hint', 'start');
    if (Math.abs(yTh - yMean) > 10) sch.dim([426, yMean], [426, yTh], '', { tone: solvedM ? 'solved' : '' });
    sch.text(430, yTop - 10, `M = ${M.toFixed(1).replace('-', '−')} dB`, `sch-label ${solvedM ? 'solved' : ''}`.trim(), 'end');
  }

  // caption: model and the numbers
  const res = (k: string) => r.results.find((x) => x.key === k);
  const model = s.fast === 'rayleigh' ? 'Rayleigh' : s.fast === 'rician' ? `Rician K = ${s.kDb} dB` : 'no fast fading';
  const parts = [model, sigma > 0 ? `σ = ${sigma} dB` : '', L > 1 ? `${L}-branch ${s.combining === 'mrc' ? 'MRC' : 'selection'}` : ''].filter(Boolean);
  sch.text(x0, H - 22, parts.join(' · '), 'sch-label', 'start');
  const out = res('outage');
  const av = res(s.solveFor === 'avail' ? 'avail' : 'outage');
  if (out && av) sch.text(x0, H - 6, `outage ${out.display} · availability ${s.solveFor === 'avail' ? av.display : (res('margin')?.note ?? '').replace(/^for /, '').replace(/ availability$/, '')}`, `sch-value ${s.solveFor === 'avail' ? 'solved' : ''}`.trim(), 'start');
  else if (failed) sch.text(x0, H - 6, 'no margin found for this availability', 'sch-value hl', 'start');
  return sch.svg();
}
