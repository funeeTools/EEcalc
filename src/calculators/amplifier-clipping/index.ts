/** Amplifier clipping — page module: definition, theory and the amplifier-between-rails drawing with the clipped output. */

import type { CalcModule } from '@/core/calc/page';
import type { CalcReport } from '@/core/calc/types';
import { Schematic } from '@/core/schematic/schematic';
import { si } from '@/core/units';
import { def, type ClipState } from './def';
import { theory } from './theory';

interface Details { c: number; sigPk: number; H: number; rail: number; a: number; vin: number; limitedBy: 'rail' | 'current' }

function circuit(s: ClipState, r: CalcReport): SVGSVGElement {
  const d = r.ok ? (r.details as unknown as Details) : null;
  const btl = s.topology === 'btl';
  const split = s.supply !== 'single';
  const tone = (k: ClipState['solveFor']) => (s.solveFor === k ? 'solved' : '');
  const clipping = !!d && d.H < 0;
  const sch = new Schematic(460, 250);
  const yTop = 34;
  const yBot = 222;
  const xA = 160;
  const yA = btl ? 104 : 128;
  const rail = d ? d.rail : s.rail;

  // rails
  const rTone = tone('rail');
  sch.wire([[96, yTop], [btl ? 290 : 236, yTop]], rTone);
  sch.text(92, yTop + 4, split ? `+V_S ${si(rail, 'V', 3)}` : `V_CC ${si(rail, 'V', 3)}`, `sch-label ${rTone}`.trim(), 'end');
  sch.wire([[96, yBot], [btl ? 290 : 236, yBot]], split ? rTone : '');
  sch.text(92, yBot + 4, split ? `−V_S ${si(rail, 'V', 3)}` : '0 V', `sch-label ${split ? rTone : ''}`.trim(), 'end');

  // master amplifier, powered from both rails
  const gTone = tone('gainDb');
  const amp = sch.amp(xA, yA, { size: 64, tone: gTone, inside: btl ? '' : 'A_v' });
  const hh = 64 * 0.6;
  sch.wire([[xA, yTop], [xA, yA - hh / 2]]);
  if (!btl) sch.wire([[xA, yA + hh / 2], [xA, yBot]]);
  sch.text(btl ? xA - 36 : xA + 44, btl ? yA - 30 : yA - 24, `${(d ? 20 * Math.log10(d.a) : s.gainDb).toFixed(1)} dB`, `sch-value ${gTone}`.trim(), btl ? 'end' : 'start');

  // input source
  const vTone = tone('vin');
  const xIn = 76;
  sch.source(xIn, yA, yA + 64, { kind: 'ac', tone: vTone });
  sch.ground(xIn, yA + 68);
  sch.wire([[xIn, yA], amp.in]);
  sch.text(xIn - 22, yA + 26, 'V_in', `sch-label ${vTone}`.trim(), 'end');
  sch.text(xIn - 22, yA + 41, si(d ? d.vin : s.vin, 'V', 3), `sch-value ${vTone}`.trim(), 'end');

  // load: own labels (15 px apart) right of the speaker, clear of its cone on the left
  const loadLabel = (x: number, y: number) => {
    sch.text(x, y - 3, 'R_L', 'sch-label', 'start');
    sch.text(x, y + 13, si(s.rl, 'Ω', 3), 'sch-value', 'start');
  };
  const xL = 252;
  if (!btl) {
    sch.wire([amp.out, [xL, yA]]);
    sch.speaker([xL, yA], [xL, 196]);
    loadLabel(xL + 18, (yA + 196) / 2);
    sch.ground(xL, 200);
  } else {
    // slave half: unity-gain inverter fed from the master output, driving the speaker's other terminal
    // both halves are powered from both rails
    const ySl = 176;
    const xT = 200;
    const xS = 230;
    const xB = 266;
    const slave = sch.amp(xS, ySl, { size: 36, inside: '−1' });
    sch.wire([[xS, yTop], [xS, ySl - 10.8]]).wire([[xS, ySl + 10.8], [xS, yBot]]);
    sch.wire([[xA, yA + hh / 2], [xA, yBot]]);
    sch.wire([amp.out, [xB, yA]]).dot(xT, yA);
    sch.wire([[xT, yA], [xT, ySl], slave.in]);
    sch.wire([slave.out, [xB, ySl]]);
    sch.speaker([xB, yA], [xB, ySl]);
    loadLabel(xB + 18, (yA + ySl) / 2);
  }

  // output waveform panel: load voltage over two cycles, flattened at ±V_clip
  const x0 = 318;
  const x1 = 452;
  const yM = 128;
  const half = 76;
  sch.text((x0 + x1) / 2, yM - half - 8, btl ? 'Voltage across the load' : 'Load voltage', 'sch-hint');
  sch.wire([[x0, yM], [x1, yM]], 'muted');
  if (d) {
    const amp0 = d.sigPk;
    const showRails = !btl && split;
    const vmax = Math.max(amp0, d.c, showRails ? rail : 0) * 1.04;
    const k = half / vmax;
    const yOf = (v: number) => yM - v * k;
    const n = 120;
    const ideal: [number, number][] = [];
    const out: [number, number][] = [];
    for (let i = 0; i <= n; i++) {
      const x = x0 + ((x1 - x0) * i) / n;
      const v = amp0 * Math.sin((4 * Math.PI * i) / n);
      ideal.push([x, yOf(v)]);
      out.push([x, yOf(Math.max(-d.c, Math.min(d.c, v)))]);
    }
    if (amp0 > d.c) sch.shape('polyline', { points: ideal.map((p) => p.join(',')).join(' '), class: 'sch-dim muted', fill: 'none', 'stroke-dasharray': '2 3' });
    if (showRails) {
      sch.shape('line', { x1: x0, y1: yOf(rail), x2: x1, y2: yOf(rail), class: 'sch-dim muted', 'stroke-dasharray': '2 3' });
      sch.shape('line', { x1: x0, y1: yOf(-rail), x2: x1, y2: yOf(-rail), class: 'sch-dim muted', 'stroke-dasharray': '2 3' });
    }
    const cTone = clipping ? 'hl' : '';
    for (const sgn of [1, -1]) sch.shape('line', { x1: x0, y1: yOf(sgn * d.c), x2: x1, y2: yOf(sgn * d.c), class: `sch-dim ${clipping ? 'hl' : ''}`.trim(), 'stroke-dasharray': '5 4' });
    sch.shape('polyline', { points: out.map((p) => p.join(',')).join(' '), class: `sch-line ${tone('headroom')}`.trim(), fill: 'none' });
    sch.text(x1, yOf(d.c) + 13, `±V_clip ${si(d.c, 'V', 3)}`, `sch-value sch-halo ${cTone}`.trim(), 'end');
    const hTone = tone('headroom') || (clipping ? 'hl' : '');
    sch.text((x0 + x1) / 2, yM + half + 16, d.H >= 0 ? `headroom ${d.H.toFixed(1)} dB` : `clipping by ${(-d.H).toFixed(1)} dB`, `sch-label ${hTone}`.trim());
    if (d.limitedBy === 'current') sch.text((x0 + x1) / 2, yM + half + 29, 'set by the current limit', 'sch-hint hl');
  }
  return sch.svg();
}

const mod: CalcModule = {
  def,
  theory,
  diagram: { title: 'Circuit', draw: (s: ClipState, r) => circuit(s, r) },
};

export default mod;
