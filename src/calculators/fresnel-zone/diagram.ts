/**
 * Path profile: datum and earth bulge, Tx and Rx masts, the straight ray, the n-th Fresnel ellipsoid
 * (with the 60 % first-zone line) and the knife-edge obstacle with its clearance. Heights use their own
 * scale (exaggerated against the distances), as on any path-profile chart.
 */

import type { CalcReport } from '@/core/calc/types';
import { Schematic } from '@/core/schematic/schematic';
import { C_LIGHT } from '@/physics/constants';
import { type FzState, fmtDist, fmtH, fmtPct } from './def';
import { bulge, fresnelRadius, rayHeight } from './model';

const W = 460;
const H = 256;

export function fresnelDiagram(s: FzState, r: CalcReport): SVGSVGElement | null {
  if (!(s.d > 0) || !(s.f > 0) || !(s.k > 0) || !(s.d1 > 0 && s.d1 < s.d)) return null;
  const sch = new Schematic(W, H);
  const failed = !r.ok;
  const tone = (k: string) => (k === s.solveFor ? (failed ? 'hl' : 'solved') : '');
  const shown = (k: string, v: string) => (k === s.solveFor && failed ? '—' : v);
  const ht = Math.max(0, s.ht);
  const hr = Math.max(0, s.hr);
  const ho = Math.max(0, s.ho);
  const lambda = C_LIGHT / s.f;
  const n = Math.max(1, Math.round(s.n) || 1);
  const N = 80;
  const xs = Array.from({ length: N + 1 }, (_, i) => (s.d * i) / N);
  const ray = (x: number) => rayHeight(ht, hr, x, s.d);
  const rn = (x: number) => fresnelRadius(n, lambda, x, s.d - x);
  const r1 = (x: number) => fresnelRadius(1, lambda, x, s.d - x);
  const gnd = (x: number) => bulge(x, s.d, s.k);
  const bo = gnd(s.d1);
  const top = ho + bo;
  const yMax = Math.max(ht, hr, top, ...xs.map((x) => ray(x) + rn(x)), 1e-6);
  const yMin = Math.min(0, ...xs.map((x) => ray(x) - rn(x)));
  const X0 = 50;
  const X1 = W - 50;
  const Y0 = 52;
  const Y1 = 178;
  const px = (x: number) => X0 + (x / s.d) * (X1 - X0);
  const py = (y: number) => Y1 - ((y - yMin) / (yMax - yMin)) * (Y1 - Y0);
  const poly = (pts: [number, number][]) => pts.map(([x, y]) => `${px(x).toFixed(1)},${py(y).toFixed(1)}`).join(' ');

  // ── earth (datum + bulge) and the Fresnel ellipsoid, behind everything
  const yb = Y1 + 8;
  sch.shape('polygon', { points: `${X0 - 30},${yb} ${X0 - 30},${py(0).toFixed(1)} ${poly(xs.map((x) => [x, gnd(x)]))} ${X1 + 30},${py(0).toFixed(1)} ${X1 + 30},${yb}`, class: 'xs-sub' }, 'back');
  sch.shape('polygon', { points: `${poly(xs.map((x) => [x, ray(x) + rn(x)]))} ${poly([...xs].reverse().map((x) => [x, ray(x) - rn(x)]))}`, class: 'xs-cool' }, 'back');
  if (n !== 1) sch.shape('polyline', { points: `${poly(xs.map((x) => [x, ray(x) + r1(x)]))} ${poly([...xs].reverse().map((x) => [x, ray(x) - r1(x)]))}`, class: 'xs-air' }, 'back');
  sch.shape('polyline', { points: poly(xs.map((x) => [x, ray(x) - 0.6 * r1(x)])), class: 'sch-arrow dashed', fill: 'none' }, 'back');

  // ── obstacle (knife edge)
  const clr = r.ok ? (r.results.find((x) => x.key === 'clr')?.value as number) : NaN;
  const blocked = Number.isFinite(clr) && clr < 60 - 1e-7;
  const oCls = s.solveFor === 'ho' ? (failed ? 'sch-fill-hl' : 'sch-fill-solved') : blocked ? 'sch-fill-hl' : 'xs-sub';
  const xo = px(s.d1);
  if (ho > 0) sch.shape('polygon', { points: `${xo - 9},${py(bo) + 1} ${xo},${py(top)} ${xo + 9},${py(bo) + 1}`, class: oCls }, 'back');
  else sch.dot(xo, py(bo), 'muted');

  // ── ray, masts, antennas
  sch.wire([[px(0), py(ht)], [px(s.d), py(hr)]]);
  for (const [x, h, key] of [[0, ht, 'ht'], [s.d, hr, 'hr']] as const) {
    const y0 = py(0);
    const y1 = Math.min(py(h), y0 - 2);
    sch.wire([[px(x), y0], [px(x), y1]], tone(key));
    sch.antenna(px(x), y1, { size: 16, tone: tone(key) });
  }

  // ── clearance dimension at the obstacle
  const yr = py(ray(s.d1));
  const yt = py(top);
  if (Math.abs(yr - yt) > 3) sch.dim([xo + 16, yt], [xo + 16, yr], `c = ${fmtH(ray(s.d1) - top).replace('-', '−')}`, { off: -6, anchor: 'start', tone: blocked && !failed ? 'hl' : tone('clr') });
  else sch.text(xo + 14, Math.min(yr, yt) - 6, `c = ${fmtH(ray(s.d1) - top).replace('-', '−')}`, `sch-label sch-halo ${blocked ? 'hl' : ''}`.trim(), 'start');

  // ── zone label inside the upper half of the ellipsoid (above it when it is thin)
  const xz = (s.d1 / s.d > 0.5 ? 0.15 : 0.85) * s.d;
  const rpx = Math.abs(py(ray(xz) + rn(xz)) - py(ray(xz)));
  sch.text(px(xz), rpx > 16 ? py(ray(xz) + rn(xz) / 2) + 4 : py(ray(xz) + rn(xz)) - 4, n === 1 ? 'F₁' : `F_${n}`, 'sch-label sch-halo');

  // ── labels
  sch.text(6, 16, `h_t = ${shown('ht', fmtH(ht))}`, `sch-label ${tone('ht')}`.trim(), 'start');
  sch.text(W - 6, 16, `h_r = ${shown('hr', fmtH(hr))}`, `sch-label ${tone('hr')}`.trim(), 'end');
  const jv = r.ok ? (r.results.find((x) => x.key === 'j')?.value as number) : NaN;
  sch.text(W / 2, 16, `c/F₁ = ${shown('clr', Number.isFinite(clr) ? fmtPct(clr) : '—')} · J(ν) = ${Number.isFinite(jv) ? `${jv.toFixed(1)} dB` : '—'}`.replace(/-/g, '−'), `sch-label ${blocked ? 'hl' : tone('clr')}`.trim());
  sch.text(W / 2, 33, `h_o = ${shown('ho', fmtH(ho))} at ${fmtDist(s.d1)} · ${(lambda < 1 ? `λ = ${+(lambda * 100).toPrecision(3)} cm` : `λ = ${+lambda.toPrecision(3)} m`)}`, `sch-value ${tone('ho')}`.trim());

  // ── distances
  const dimRow = (a: number, b: number, y: number, label: string) => {
    for (const x of [a, b]) sch.shape('line', { x1: px(x), y1: yb, x2: px(x), y2: y + 4, class: 'sch-dim' });
    sch.dim([px(a), y], [px(b), y], label);
  };
  dimRow(0, s.d1, 206, `d₁ = ${fmtDist(s.d1)}`);
  dimRow(s.d1, s.d, 206, `d₂ = ${fmtDist(s.d - s.d1)}`);
  dimRow(0, s.d, 234, `d = ${fmtDist(s.d)}`);
  const kTxt = Math.abs(s.k - 4 / 3) < 1e-9 ? '4/3' : `${+s.k.toPrecision(3)}`;
  sch.text(W / 2, 251, `k = ${kTxt} · earth bulge ${fmtH(bo)} at the obstacle · dashed: 60 % of F₁ · heights exaggerated`, 'sch-hint');
  return sch.svg();
}
