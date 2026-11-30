/** Yagi top view to scale: boom, reflector, driven element and directors with their lengths and spacings. */

import type { CalcReport } from '@/core/calc/types';
import { Schematic } from '@/core/schematic/schematic';
import { si } from '@/core/units';
import type { YagiState } from './def';
import { C0, DESIGNS, REFLECTOR_SPACING, designForGain, type DesignKey } from './model';

const fLen = (v: number) => si(v, 'm', 4);

interface Det {
  key: DesignKey;
  lam: number;
  refl: number;
  dirs: number[];
  pos: number[];
  de: number | null;
}

export function yagiDiagram(s: YagiState, r: CalcReport): SVGSVGElement | null {
  if (!(s.f > 0)) return null;
  const det = r.ok ? (r.details as unknown as Det) : undefined;
  // after an error, still draw the Table 1 geometry of the chosen design (lengths shown as "—")
  const key: DesignKey | null = det?.key ?? (s.design === 'auto' ? designForGain(s.gainTarget) : s.design);
  if (!key) return null;
  const des = DESIGNS[key];
  const lam = C0 / s.f;
  const dirs = det?.dirs ?? des.directors;
  const refl = det?.refl ?? des.reflector;
  const pos = det?.pos ?? [0, REFLECTOR_SPACING, ...des.directors.map((_, i) => REFLECTOR_SPACING + des.spacing * (i + 1))];
  const boomLen = pos[pos.length - 1];
  const lens = [refl, (det?.de ?? lam / 2) / lam, ...dirs];

  const W = 440;
  const x0 = 78;
  const xMax = 350;
  const hMax = 150;
  const k = Math.min((xMax - x0) / boomLen, hMax / Math.max(...lens));
  const bx = x0 + (xMax - x0 - boomLen * k) / 2;
  const X = (p: number) => bx + p * k;
  const hPx = Math.max(...lens) * k;
  const cy = 50 + hPx / 2;
  const yDim = 50 + hPx + 24;
  const H = yDim + 76;
  const sch = new Schematic(W, H);
  const n = dirs.length;

  sch.text(16, 18, `${key}λ Yagi · ${n + 2} elements · ${des.gainDbd} dBd`, 'sch-label', 'start');
  sch.text(W - 16, 18, `f = ${si(s.f, 'Hz', 4)}`, 'sch-hint', 'end');

  // boom (thickness to scale, clamped) and elements
  const metal = s.boomType === 'metal';
  const bPx = Math.min(Math.max((metal ? s.bd : 0.006 * lam) * k / lam, 3), 9);
  sch.shape('rect', { x: X(0) - 6, y: cy - bPx / 2, width: boomLen * k + 12, height: bPx, class: metal ? 'sch-block' : 'xs-air' }, 'back');
  const ePx = Math.min(Math.max((s.d * k) / lam, 2), 6);
  const failed = !r.ok;
  pos.forEach((p, i) => {
    const h = lens[i] * k;
    const x = X(p);
    if (i === 1) {
      // driven element: folded dipole, fed at the centre
      sch.shape('rect', { x: x - 3, y: cy - h / 2, width: 6, height: h, rx: 3, class: 'sch-body', fill: 'none' });
      sch.shape('rect', { x: x - 5, y: cy - 3, width: 10, height: 6, class: 'sch-block' });
    } else sch.shape('rect', { x: x - ePx / 2, y: cy - h / 2, width: ePx, height: h, class: 'xs-cu' });
  });

  // element names above: always R, DE, D1 and the last; others when there is room
  const step = des.spacing * k;
  const every = step >= 26 ? 1 : step >= 13 ? 2 : 4;
  pos.forEach((p, i) => {
    const name = i === 0 ? 'R' : i === 1 ? 'DE' : `D${i - 1}`;
    const di = i - 1;
    const show = i < 3 || di === n || (di % every === 0 && n - di >= every);
    if (show) sch.text(X(p), cy - (lens[i] * k) / 2 - 7, name, 'sch-hint');
  });

  // reflector length at the left, last director length at the right
  const hR = lens[0] * k;
  sch.dim([X(0) - 14, cy - hR / 2], [X(0) - 14, cy + hR / 2], '', { off: 0 });
  sch.text(X(0) - 20, cy - 4, 'L_R', 'sch-label', 'end');
  sch.text(X(0) - 20, cy + 12, failed ? '—' : fLen(refl * lam), 'sch-value', 'end');
  const xl = X(pos[n + 1]);
  const hL = lens[n + 1] * k;
  sch.dim([xl + 14, cy - hL / 2], [xl + 14, cy + hL / 2], '', { off: 0 });
  sch.text(xl + 20, cy - 4, `L_D${n}`, 'sch-label', 'start');
  sch.text(xl + 20, cy + 12, failed ? '—' : fLen(dirs[n - 1] * lam), 'sch-value', 'start');

  // spacings and the boom length below
  const yS = yDim;
  sch.dim([X(0), yS], [X(REFLECTOR_SPACING), yS], '', { off: 0 });
  sch.dim([X(REFLECTOR_SPACING), yS], [X(REFLECTOR_SPACING + des.spacing), yS], '', { off: 0 });
  sch.text(X(0), yS + 16, `0.2λ = ${fLen(REFLECTOR_SPACING * lam)}`, 'sch-value', 'start');
  sch.text(X(REFLECTOR_SPACING + des.spacing) + 4, yS - 6, `S = ${des.spacing}λ = ${fLen(des.spacing * lam)}`, 'sch-value', 'start');
  const yB = yS + 34;
  sch.dim([X(0), yB], [X(boomLen), yB], `L_boom = ${fLen(boomLen * lam)}`, { off: -10 });
  sch.text(16, H - 9, failed ? 'lengths: —' : `L_D1 = ${fLen(dirs[0] * lam)} · DE ≈ ${det?.de ? fLen(det.de) : '—'} (trim)`, 'sch-hint', 'start');
  sch.text(W - 16, H - 9, `d = ${si(s.d, 'm', 3)}${metal ? ` · boom ${si(s.bd, 'm', 3)}` : ' · insulated'}`, 'sch-hint', 'end');
  return sch.svg();
}
