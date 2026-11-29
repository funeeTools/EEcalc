/** Wavelength / frequency — page module: definition + theory + a sketch of one wavelength and the line. */

import type { CalcModule } from '@/core/calc/page';
import type { CalcReport } from '@/core/calc/types';
import { Schematic } from '@/core/schematic/schematic';
import { si } from '@/core/units';
import { type WaveState, def, fmtLen as fmtL } from './def';
import { theory } from './theory';

const fmtLen = (m: number) => fmtL(m, 4);

export function waveDrawing(s: WaveState, r: CalcReport): SVGSVGElement {
  const d = (r.ok ? r.details : undefined) as Record<string, number> | undefined;
  const sch = new Schematic(460, 262);
  const x0 = 40;
  const LP = 280; // one wavelength in px
  const yc = 78;
  const amp = 30;
  const er = d ? 1 / (d.vf * d.vf) : NaN;
  // medium band behind the wave
  if (d && er > 1 + 1e-9) {
    sch.shape('rect', { x: 20, y: yc - amp - 10, width: 420, height: 2 * amp + 20, rx: 4, class: 'xs-sub' }, 'back');
  }
  // 1¼ wavelengths of a sine
  const pts: [number, number][] = [];
  for (let k = 0; k <= 200; k++) {
    const t = (1.25 * k) / 200;
    pts.push([x0 + LP * t, yc - amp * Math.sin(2 * Math.PI * t)]);
  }
  sch.wire(pts);
  sch.wire([[x0 - 10, yc], [x0 + LP * 1.25 + 10, yc]], 'muted');
  const tone = (k: string) => (s.givenF === k ? '' : 'solved');
  sch.dim([x0, 140], [x0 + LP / 4, 140], `λ/4 ${d ? fmtLen(d.lambda / 4) : '?'}`, { off: 8 });
  sch.dim([x0, 166], [x0 + LP / 2, 166], `λ/2 ${d ? fmtLen(d.lambda / 2) : '?'}`, { off: 8 });
  sch.dim([x0, 192], [x0 + LP, 192], `λ ${d ? fmtLen(d.lambda) : '?'}`, { off: 8, tone: tone('lambda') });
  sch.text(436, 24, `f ${d ? si(d.f, 'Hz', 5) : '?'}`, `sch-label ${tone('f')}`.trim(), 'end');
  sch.text(24, 24, d ? (er > 1 + 1e-9 ? `medium εr·µr ${+er.toPrecision(4)} · VF ${+d.vf.toPrecision(3)}` : 'vacuum · VF 1') : 'medium ?', 'sch-hint', 'start');
  sch.text(436, 140, `λ₀ ${d ? fmtLen(d.lambda0) : '?'}`, `sch-value ${tone('lambda0')}`.trim(), 'end');
  sch.text(436, 156, `T ${d ? si(d.period, 's', 4) : '?'}`, `sch-value ${tone('period')}`.trim(), 'end');

  // the line, drawn to the same scale when it fits (≤ 1¼ λ)
  const yl = 228;
  const lt = s.givenLen === 'len' ? '' : 'solved';
  if (d) {
    const frac = d.turns;
    const fits = frac <= 1.25;
    const wpx = fits ? Math.max(LP * frac, 3) : 330;
    sch.shape('rect', { x: x0, y: yl - 5, width: wpx, height: 10, rx: 2, class: 'xs-cu' });
    if (!fits) sch.shape('path', { d: `M ${x0 + 160} ${yl - 9} l 6 18 M ${x0 + 168} ${yl - 9} l 6 18`, class: 'sch-body', fill: 'none' });
    sch.text(x0, yl + 22, `ℓ ${fmtLen(d.len)}`, `sch-label ${lt}`.trim(), 'start');
    sch.text(x0 + 110, yl + 22, `θ ${+d.deg.toPrecision(5)}° · ${+frac.toPrecision(4)} λ · τ ${si(d.delay, 's', 4)}`, `sch-value ${s.givenLen === 'len' ? 'solved' : ''}`.trim(), 'start');
    if (!fits) sch.text(x0 + 335, yl + 4, 'not to scale', 'sch-hint', 'start');
  }
  return sch.svg();
}

const mod: CalcModule = {
  def,
  theory,
  diagram: { title: 'Diagram', draw: (s: WaveState, r) => waveDrawing(s, r) },
};

export default mod;
