/** Side view of the shielded cable between two enclosures: shield current, transfer impedance, pigtails, loads. */

import type { CalcReport } from '@/core/calc/types';
import { Schematic } from '@/core/schematic/schematic';
import { si } from '@/core/units';
import { fmt, type CsState } from './def';

export function csDiagram(s: CsState, r: CalcReport): SVGSVGElement {
  const sch = new Schematic(440, 236);
  const v = (k: string) => r.results.find((x) => x.key === k)?.value as number | undefined;
  const ok = r.ok;
  const solved = (k: string) => s.solveFor === k;
  const cls = (k: string, base = 'sch-label') => (solved(k) ? `${base} solved` : base);
  const val = (k: string, fmt: (x: number) => string, fallback: number) => (solved(k) ? (ok && v(k) != null ? fmt(v(k)!) : '—') : fmt(fallback));
  const np = s.term === 'pig2' ? 2 : s.term === 'pig1' ? 1 : 0;

  // ── enclosures (metal boxes: the shield's reference) and the loads inside them
  const yIn = 112;
  const yFloor = 186;
  const bl = [8, 78];
  const br = [362, 432];
  for (const [x0, x1] of [bl, br]) sch.shape('rect', { x: x0, y: 58, width: x1 - x0, height: yFloor - 58, rx: 3, class: 'sch-body', fill: 'none' }, 'back');
  sch.text((bl[0] + bl[1]) / 2, 50, 'source', 'sch-hint', 'middle');
  sch.text((br[0] + br[1]) / 2, 50, 'load', 'sch-hint', 'middle');
  const xl = 56;
  const xr = 414;
  sch.resistor([xl, yIn], [xl, yFloor], { label: 'Z_c', flip: true });
  sch.resistor([xr, yIn], [xr, yFloor], { label: 'Z_c', flip: true });
  sch.dot(xl, yIn).dot(xr, yIn);

  // ── shield
  const pigL = s.term !== '360';
  const pigR = s.term === 'pig2';
  const sx0 = bl[1] + (pigL ? 26 : 0);
  const sx1 = br[0] - (pigR ? 26 : 0);
  const y0 = yIn - 12;
  const y1 = yIn + 12;
  sch.shape('rect', { x: sx0, y: y0, width: sx1 - sx0, height: y1 - y0, class: s.shield === 'tube' ? 'xs-cu' : 'xs-cu-soft' }, 'back');
  if (s.shield === 'braid') {
    let d = '';
    for (let x = sx0 - 24; x < sx1; x += 12) {
      const a = Math.max(x, sx0);
      const b = Math.min(x + 24, sx1);
      // ╱ and ╲ strands clipped to the shield
      d += `M ${a} ${y1 - (a - x)} L ${b} ${y1 - (b - x)} M ${a} ${y0 + (a - x)} L ${b} ${y0 + (b - x)} `;
    }
    sch.shape('path', { d, class: 'xs-dim', fill: 'none', 'stroke-width': 0.8 }, 'back');
  }
  sch.shape('rect', { x: sx0, y: y0, width: sx1 - sx0, height: y1 - y0, class: 'sch-body', fill: 'none' }, 'back');
  // inner conductor: solid where it is bare, dashed inside the shield
  sch.wire([[xl, yIn], [sx0, yIn]]).wire([[sx1, yIn], [xr, yIn]]);
  sch.shape('line', { x1: sx0, y1: yIn, x2: sx1, y2: yIn, class: 'xs-air' }, 'back');

  // pigtails: the shield end gathered into a wire that lands on the enclosure wall
  const pen = r.results.find((x) => x.key === 'penalty')?.value as number | undefined;
  const bad = ok && pen != null && pen > 20;
  const pig = (xs: number, xw: number) => {
    sch.shape('path', { d: `M ${xs} ${y1} C ${xs} ${y1 + 22}, ${xw + 6} ${y1 + 12}, ${xw} ${y1 + 30}`, class: `sch-line${bad ? ' hl' : ''}`, fill: 'none', 'stroke-width': 2 });
    sch.dot(xw, y1 + 30);
  };
  if (pigL) pig(sx0, bl[1]);
  if (pigR) pig(sx1, br[0]);

  // ── labels
  const det = ok ? r.details as { zt?: { re: number; im: number } } : undefined;
  const ztAbs = v('zt');
  sch.text(220, 18, s.shield === 'braid' ? `Braid ${s.c} × ${s.n} × ${si(s.d, 'm', 3)}, α = ${s.alpha}°${v('coverage') != null ? `, K = ${(100 * (v('coverage') as number)).toFixed(1)} %` : ''}` : `${s.shield === 'foil' ? 'Foil' : 'Solid tube'}, t = ${si(s.tw, 'm', 3)}`, 'sch-hint', 'middle');
  sch.text(220, 34, `Z_T = ${det && ztAbs != null ? `${fmt(ztAbs, 'Ω', 3)}/m` : '—'} at ${si(s.f, 'Hz', 3)}`, 'sch-value', 'middle');
  sch.arrow([150, 80], [290, 80]);
  sch.text(220, 72, `I_s = ${val('iS', (x) => si(x, 'A', 3), s.iS)}`, cls('iS'), 'middle');
  sch.dim([sx0, 158], [sx1, 158], '', { tone: solved('len') ? 'solved' : '' });
  sch.text(220, 176, `ℓ = ${val('len', (x) => si(x, 'm', 3), s.len)}`, cls('len'), 'middle');
  if (np) {
    const lp = v('lp');
    sch.text(bl[1] + 4, 214, `ℓ_p = ${val('lPig', (x) => si(x, 'm', 3), s.lPig)}${lp != null && ok ? ` · L_p = ${si(lp, 'H', 3)}` : ''}${np > 1 ? ' (each end)' : ''}`, cls('lPig', bad ? 'sch-label hl' : 'sch-label'), 'start');
    if (bad) sch.text(bl[1] + 4, 228, `pigtail adds ${(pen as number).toFixed(1)} dB of coupling`, 'sch-hint hl', 'start');
  } else sch.text(220, 214, '360° bonds at both ends', 'sch-hint', 'middle');
  sch.text(br[1] - 2, 230, `V = ${ok && v('v') != null ? fmt(v('v')!, 'V', 3) : '—'}`, cls('v'), 'end');
  return sch.svg();
}
