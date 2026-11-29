/**
 * Radar sketch: the dish on its pedestal, the beam toward the target, the outgoing pulse and the echo,
 * the target with its cross section, and the range. Labels carry the live values; the solved one is green.
 */

import type { CalcReport } from '@/core/calc/types';
import { Schematic } from '@/core/schematic/schematic';
import { si } from '@/core/units';
import { RCS_PRESETS, type RadarState, fmtR, fmtSigma } from './def';

const W = 460;
const H = 228;

export function radarDiagram(s: RadarState, r: CalcReport): SVGSVGElement | null {
  const sch = new Schematic(W, H);
  const failed = !r.ok;
  const tone = (k: string) => (k === s.solveFor ? (failed ? 'hl' : 'solved') : '');
  const shown = (k: string, v: string) => (k === s.solveFor && failed ? '—' : v);
  const det = r.ok ? (r.details as { snrInt: number; req: number | null; pd: number | null; gInt: number; b: number }) : undefined;
  const below = det != null && det.req != null && det.snrInt < det.req - 1e-9;

  // ── beam (behind) and target
  const xr = 66;
  const yc = 122;
  const xt = 388;
  sch.shape('polygon', { points: `${xr + 8},${yc - 10} ${xt - 6},${yc - 38} ${xt - 6},${yc + 38} ${xr + 8},${yc + 10}`, class: 'xs-cool' }, 'back');
  sch.arrow([104, yc - 9], [330, yc - 9], {});
  sch.arrow([344, yc + 9], [104, yc + 9], { dashed: true, tone: below ? 'hl' : '' });
  sch.text(214, yc - 15, 'pulse P_t', 'sch-hint sch-halo');
  sch.text(214, yc + 25, 'echo ∝ 1/R⁴', 'sch-hint sch-halo');
  // target: a small aircraft seen from the side-top
  sch.shape('path', { d: `M ${xt - 16} ${yc} L ${xt + 18} ${yc} M ${xt - 2} ${yc} L ${xt - 10} ${yc - 14} M ${xt - 2} ${yc} L ${xt - 10} ${yc + 14} M ${xt + 14} ${yc} L ${xt + 18} ${yc - 6}`, class: `sch-body ${tone('sigma')}`.trim(), fill: 'none', 'stroke-width': 3 });
  sch.text(xt, yc - 46, `σ = ${shown('sigma', fmtSigma(s.sigma))}`, `sch-label ${tone('sigma')}`.trim());
  const preset = RCS_PRESETS.find((p) => p.id === s.rcsPreset);
  if (preset) sch.text(xt, yc + 56, preset.label.replace(/\s*\(.*\)$/, ''), 'sch-hint');

  // ── radar: dish, feed and pedestal
  sch.shape('path', { d: `M ${xr + 4} ${yc - 30} Q ${xr - 26} ${yc} ${xr + 4} ${yc + 30}`, class: `sch-body ${tone('pt')}`.trim(), fill: 'none', 'stroke-width': 2.6 });
  sch.wire([[xr - 11, yc], [xr + 14, yc]], tone('pt'));
  sch.shape('circle', { cx: xr + 14, cy: yc, r: 2.5, class: 'sch-block' });
  sch.wire([[xr - 7, yc + 12], [xr - 7, 176]]);
  sch.block(xr - 22, 176, 48, 18, { label: s.sepGain ? 'Tx + Rx' : 'Radar' });

  // ── labels
  const gTxt = s.sepGain ? `G_t = ${s.gt} dBi, G_r = ${s.gr} dBi` : `G = ${s.gt} dBi`;
  sch.text(8, 16, `P_t = ${shown('pt', si(s.pt, 'W', 4))}`, `sch-label ${tone('pt')}`.trim(), 'start');
  sch.text(8, 32, gTxt, 'sch-value', 'start');
  sch.text(8, 47, `f = ${si(s.f, 'Hz', 4)}`, 'sch-value', 'start');
  const snrTxt = det ? `SNR = ${det.snrInt.toFixed(1)} dB` : `SNR = ${shown('snr', `${s.snr} dB`)}`;
  sch.text(W - 8, 16, snrTxt, `sch-label ${below ? 'hl' : tone('snr')}`.trim(), 'end');
  if (det?.req != null) sch.text(W - 8, 32, `threshold ${det.req.toFixed(1)} dB${det.pd != null ? ` · P_d = ${det.pd > 0.9999 ? '>0.9999' : det.pd.toFixed(3)}` : ''}`, `sch-value ${below ? 'hl' : ''}`.trim(), 'end');
  if (det && s.integ !== 'none' && s.n > 1) sch.text(W - 8, 47, `${s.n} pulses ${s.integ === 'coherent' ? 'coherent' : 'non-coherent'} (+${det.gInt.toFixed(1)} dB)`, 'sch-hint', 'end');

  // ── range
  const yd = 200;
  sch.shape('line', { x1: xt, y1: yc + 62, x2: xt, y2: yd + 4, class: 'sch-dim' });
  sch.dim([xr + 30, yd], [xt, yd], `R = ${shown('R', fmtR(s.R))}`, { tone: tone('R') });
  const noise = s.noiseMode === 'ts' ? `T_s = ${s.ts} K` : `F = ${s.nf} dB`;
  const bw = det ? `B = ${si(det.b, 'Hz', 3)}` : '';
  sch.text(W / 2, 217, `${noise} · ${bw}${s.bwMode === 'tau' ? ' (1/τ)' : ''} · L_s = ${s.loss} dB`, 'sch-hint');
  return sch.svg();
}
