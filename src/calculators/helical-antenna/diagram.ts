/** Helix side view over its ground plane: turns (front solid, back dashed), D, S, N·S, ground-plane size, feed. */

import type { CalcReport } from '@/core/calc/types';
import { Schematic } from '@/core/schematic/schematic';
import { si } from '@/core/units';
import type { HelixState } from './def';
import { C0 } from './model';

export function helixDiagram(s: HelixState, r: CalcReport): SVGSVGElement | null {
  if (!(s.dia > 0) || !(s.s > 0) || !(s.n > 0) || !(s.f > 0)) return null;
  const failed = !r.ok;
  const nSolved = s.solveFor === 'n';
  const gSolved = s.solveFor === 'gain';
  const tone = (on: boolean) => (on ? (failed ? 'hl' : 'solved') : '');
  const lam = C0 / s.f;
  const n = s.n;
  const len = n * s.s;

  const W = 440;
  const gx = 60; // ground plane x
  const x0 = gx + 22; // first turn starts here (short feed stub)
  const avail = 250;
  // one scale for length and diameter where it fits; otherwise the diameter is clamped (said in a hint)
  const k = Math.min(avail / len, 120 / s.dia, 220 / Math.max(s.gp, s.dia));
  let rPx = (s.dia / 2) * k;
  let scaled = true;
  if (rPx < 18) {
    rPx = 18;
    scaled = false;
  }
  const lenPx = len * k;
  const gpPx = Math.min(Math.max(s.gp * (scaled ? k : rPx / (s.dia / 2)), 8), 240);
  const top = Math.max(gpPx / 2, rPx + 40);
  const cy = 48 + top;
  const H = cy + Math.max(gpPx / 2, rPx + 44) + 30;
  const sch = new Schematic(W, H);

  const det = r.ok ? (r.details as { hp: number; R: number; alpha: number } | undefined) : undefined;
  sch.text(16, 18, `G = ${failed && gSolved ? '—' : `${s.gain.toFixed(1)} dBi`}`, `sch-label ${tone(gSolved)}`.trim(), 'start');
  sch.text(120, 18, det ? `θ_HP ${det.hp.toFixed(0)}° · R_in ≈ ${si(det.R, 'Ω', 3)}` : '', 'sch-value', 'start');
  sch.text(W - 16, 18, `f = ${si(s.f, 'Hz', 4)}`, 'sch-hint', 'end');

  // ground plane (seen edge-on) with hatching behind it, and the feed coax through it
  sch.shape('rect', { x: gx - 4, y: cy - gpPx / 2, width: 4, height: gpPx, class: 'xs-cu' });
  let hatch = '';
  for (let y = cy - gpPx / 2 + 4; y <= cy + gpPx / 2; y += 10) hatch += `M ${gx - 4} ${y} L ${gx - 11} ${y + 7} `;
  sch.shape('path', { d: hatch, class: 'sch-line', fill: 'none' }, 'back');
  sch.shape('line', { x1: gx - 30, y1: cy + rPx, x2: gx - 4, y2: cy + rPx, class: 'sch-body' });
  sch.text(gx - 32, cy + rPx + 4, 'feed', 'sch-hint', 'end');

  // helix: x = x0 + t·S, y = cy + R cos(2πt); the near half (sin > 0) solid, the far half dashed
  sch.shape('line', { x1: gx, y1: cy + rPx, x2: x0, y2: cy + rPx, class: 'sch-body' });
  const pitch = lenPx / n;
  const steps = Math.max(12, Math.min(48, Math.round(pitch)));
  const halves = Math.ceil(2 * n);
  for (let h = 0; h < halves; h++) {
    const t0 = h / 2;
    const t1 = Math.min((h + 1) / 2, n);
    let d = '';
    for (let j = 0; j <= steps; j++) {
      const t = t0 + ((t1 - t0) * j) / steps;
      const x = x0 + t * pitch;
      const y = cy + rPx * Math.cos(2 * Math.PI * t + Math.PI);
      d += `${j ? 'L' : 'M'} ${x.toFixed(1)} ${y.toFixed(1)} `;
    }
    sch.shape('path', { d, class: h % 2 === 0 ? 'sch-body' : 'sch-line', fill: 'none', ...(h % 2 === 0 ? {} : { 'stroke-dasharray': '3 3', opacity: 0.55 }) });
  }
  // axis
  sch.shape('line', { x1: gx, y1: cy, x2: x0 + lenPx + 14, y2: cy, class: 'sch-dim', 'stroke-dasharray': '6 3 1 3' });

  // dimensions: D at the free end, S over the first turn, N·S below, ground plane on the left
  const xe = x0 + lenPx + 22;
  sch.dim([xe, cy - rPx], [xe, cy + rPx], `D = ${si(s.dia, 'm', 3)}`, { off: -8, anchor: 'start' });
  const yS = cy - rPx - 12;
  const pS = Math.min(pitch, lenPx);
  sch.dim([x0, yS], [x0 + pS, yS], '', { off: 0 });
  // label starts at the first turn, right of the ground-plane bar, whatever the pitch
  sch.text(x0 + 2, yS - 8, `S = ${si(s.s, 'm', 3)}${det ? ` · α = ${det.alpha.toFixed(1)}°` : ''}`, 'sch-value', 'start');
  const yL = cy + Math.max(rPx, 10) + 26;
  sch.dim([x0, yL], [x0 + lenPx, yL], `N = ${failed && nSolved ? '—' : +n.toPrecision(4)} turns · N·S = ${failed && nSolved ? '—' : si(len, 'm', 4)}`, { off: -12, tone: tone(nSolved) });
  sch.text(gx - 12, cy - top - 8, `ground plane ${si(s.gp, 'm', 3)}`, s.gp < lam / 2 ? 'sch-hint hl' : 'sch-hint', 'start');
  sch.text(16, H - 8, scaled ? `to scale · λ = ${si(lam, 'm', 4)}` : `diameter enlarged to be visible · λ = ${si(lam, 'm', 4)}`, 'sch-hint', 'start');
  return sch.svg();
}
