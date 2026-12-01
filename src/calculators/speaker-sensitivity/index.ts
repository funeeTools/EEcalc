/** Loudspeaker sensitivity — page module: definition, theory and the amplifier → speaker → listener sketch. */

import type { CalcModule } from '@/core/calc/page';
import type { CalcReport } from '@/core/calc/types';
import { Schematic } from '@/core/schematic/schematic';
import { si } from '@/core/units';
import { def, type SpkState } from './def';
import { theory } from './theory';

const fSpl = (x: number) => `${x.toFixed(1)} dB SPL`;

/** A loudspeaker seen from the side, facing right: magnet block and cone, mouth at x + 26. */
function speakerSide(sch: Schematic, x: number, y: number, h: number, tone: string): void {
  const m = h * 0.22;
  sch.shape('rect', { x, y: y - m, width: 10, height: 2 * m, class: `sch-line ${tone}`.trim(), fill: 'var(--sch-fill)' });
  sch.shape('path', { d: `M ${x + 10} ${y - m} L ${x + 26} ${y - h / 2} L ${x + 26} ${y + h / 2} L ${x + 10} ${y + m} Z`, class: `sch-line ${tone}`.trim(), fill: 'var(--sch-fill)' });
}

function sketch(s: SpkState, r: CalcReport): SVGSVGElement {
  const d = r.ok ? (r.details as Record<string, number>) : null;
  const tone = (k: SpkState['solveFor']) => (s.solveFor === k ? 'solved' : '');
  const sch = new Schematic(460, 236);
  const yC = 104;

  // amplifier
  const pTone = tone('p');
  sch.block(18, yC - 30, 70, 60, { label: 'Amp', value: [s.p > 0 ? si(s.p, 'W', 3) : '—'], tone: pTone });
  sch.text(53, yC + 48, 'per speaker', 'sch-hint');

  // speakers (up to three drawn)
  const n = Math.max(1, Math.round(s.n || 1));
  const shown = Math.min(n, 3);
  const h = shown === 1 ? 52 : shown === 2 ? 40 : 30;
  const gap = shown === 1 ? 0 : shown === 2 ? 50 : 40;
  const xS = 150;
  const ys = Array.from({ length: shown }, (_, i) => yC + (i - (shown - 1) / 2) * gap);
  sch.wire([[88, yC], [118, yC]]);
  if (shown > 1) sch.wire([[118, ys[0]], [118, ys[shown - 1]]]).dot(118, yC);
  for (const y of ys) {
    sch.wire([[118, y], [xS, y]]);
    speakerSide(sch, xS, y, h, '');
  }
  const top = ys[0] - h / 2;
  const sens = s.sensAs === 'v' ? `S = ${(s.sensV ?? 0).toFixed(1)} dB / 2.83 V` : `S = ${(s.sensW ?? 0).toFixed(1)} dB / W`;
  sch.text(xS + 13, top - 22, sens, 'sch-label');
  sch.text(xS + 13, top - 9, `Z = ${si(s.z, 'Ω', 3)}`, 'sch-value');
  if (n > 1) sch.text(xS + 13, ys[shown - 1] + h / 2 + 15, n > shown ? `× ${n} speakers` : `${n} speakers`, 'sch-value');

  // sound waves
  const xM = xS + 26;
  for (let i = 1; i <= 3; i++) {
    const rr = 12 + i * 14;
    const a = 0.55;
    sch.shape('path', { d: `M ${xM + rr * Math.cos(a)} ${yC - rr * Math.sin(a)} A ${rr} ${rr} 0 0 1 ${xM + rr * Math.cos(a)} ${yC + rr * Math.sin(a)}`, class: 'sch-line muted', fill: 'none' });
  }

  // listener: head seen from above, nose towards the speaker
  const xL = 396;
  const lTone = tone('spl');
  sch.shape('circle', { cx: xL, cy: yC, r: 17, class: `sch-line ${lTone}`.trim(), fill: 'var(--sch-fill)' });
  sch.shape('path', { d: `M ${xL - 16} ${yC - 5} L ${xL - 23} ${yC} L ${xL - 16} ${yC + 5}`, class: `sch-line ${lTone}`.trim(), fill: 'var(--sch-fill)' });
  sch.shape('ellipse', { cx: xL, cy: yC - 19, rx: 5, ry: 3, class: `sch-line ${lTone}`.trim(), fill: 'var(--sch-fill)' });
  sch.shape('ellipse', { cx: xL, cy: yC + 19, rx: 5, ry: 3, class: `sch-line ${lTone}`.trim(), fill: 'var(--sch-fill)' });
  sch.text(xL, yC - 46, 'L', `sch-label ${lTone}`.trim());
  sch.text(xL, yC - 33, d ? fSpl(d.spl) : '—', `sch-value ${lTone}`.trim());
  sch.text(xL, yC + 40, 'peaks', 'sch-hint');
  sch.text(xL, yC + 53, d ? fSpl(d.lPk) : '—', 'sch-value');

  // distance
  const dTone = tone('d');
  const yD = 206;
  sch.wire([[xM, ys[shown - 1] + h / 2 + (n > 1 ? 22 : 6)], [xM, yD + 6]], 'muted');
  sch.wire([[xL, yC + 60], [xL, yD + 6]], 'muted');
  sch.dim([xM, yD], [xL, yD], `d = ${d ? si(d.d, 'm', 3) : '—'}`, { tone: dTone, off: 8 });
  return sch.svg();
}

const mod: CalcModule = {
  def,
  theory,
  diagram: { title: 'Diagram', draw: (s: SpkState, r) => sketch(s, r) },
};

export default mod;
