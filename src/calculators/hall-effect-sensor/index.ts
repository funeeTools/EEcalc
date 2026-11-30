/** Hall-effect sensor — page module: definition + theory + a side-view diagram (magnet, gap, sensor, read-out). */

import type { CalcModule } from '@/core/calc/page';
import type { CalcReport } from '@/core/calc/types';
import { Schematic } from '@/core/schematic/schematic';
import { si } from '@/core/units';
import { LINEAR, SWITCHES, def, type HallState } from './def';
import { theory } from './theory';

const fmm = (m: number) => si(m, 'm', 3);

function diagram(s: HallState, r: CalcReport): SVGSVGElement {
  const sch = new Schematic(460, 250);
  const d = (r.ok ? r.details : undefined) as { b: number } | undefined;
  const mag = s.shape !== 'none';
  const tGap = s.solveFor === 'gapB' || s.solveFor === 'gapV' ? 'solved' : '';
  const tB = mag ? (s.solveFor !== 'gapB' ? 'solved' : '') : s.solveFor === 'gapV' ? 'solved' : '';
  const tV = s.solveFor !== 'gapV' ? 'solved' : '';
  const clipped = r.ok && r.results.some((x) => x.key === 'vout' && x.tone === 'fail');
  const yc = 118;
  // sensor package (side view): marked face on the left, Hall element at the element depth
  const pkW = 22;
  const pkH = 64;
  let xFace = 250;
  if (mag) {
    const width = s.shape === 'cyl' ? s.dia : s.wa;
    const span = s.len + s.gap + s.elem;
    const k = Math.min(200 / Math.max(span, 1e-9), 120 / Math.max(width, 1e-9));
    const mw = Math.max(18, Math.min(170, s.len * k));
    const mh = Math.max(26, Math.min(130, width * k));
    let gw = s.gap * k;
    const scaled = gw >= 14 && s.len * k >= 18 && width * k >= 26 && s.len * k <= 170;
    gw = Math.max(14, Math.min(150, gw));
    const x0 = Math.max(24, xFace - gw - mw);
    xFace = x0 + mw + gw;
    // field lines: closed loops leaving the north face and returning to the south face
    const nRight = s.pole === 'N';
    const xm = x0 + mw / 2;
    for (const f of [0.55, 0.9]) {
      const ry = (mh / 2) * (1 + f);
      const rx = (mw / 2) * (1 + 0.9 * f) + 6;
      for (const sgn of [-1, 1]) sch.shape('path', { d: `M ${xm - mw / 2} ${yc + sgn * mh * 0.22} C ${xm - rx} ${yc + sgn * ry}, ${xm + rx} ${yc + sgn * ry}, ${xm + mw / 2} ${yc + sgn * mh * 0.22}`, class: 'xs-air', fill: 'none' }, 'back');
    }
    // magnet halves: the facing pole is the right half
    const half = mw / 2;
    sch.shape('rect', { x: x0, y: yc - mh / 2, width: half, height: mh, class: nRight ? 'xs-sub' : 'sch-block' });
    sch.shape('rect', { x: x0 + half, y: yc - mh / 2, width: half, height: mh, class: nRight ? 'sch-block' : 'xs-sub' });
    sch.text(x0 + half / 2, yc + 5, nRight ? 'S' : 'N', 'sch-sign sch-halo');
    sch.text(x0 + 1.5 * half, yc + 5, nRight ? 'N' : 'S', 'sch-sign sch-halo');
    const grade = s.grade !== 'custom' ? s.grade.replace(/^n(\d)/, 'N$1').replace('smco5', 'SmCo₅').replace('smco17', 'Sm₂Co₁₇').replace('ferrite', 'ferrite') : `B_r ${si(s.br, 'T', 3)}`;
    sch.dim([x0, yc + mh / 2 + 14], [x0 + mw, yc + mh / 2 + 14], `L ${fmm(s.len)}`, { off: -14 });
    const right = x0 + mw > 140;
    sch.text(right ? x0 + mw - 2 : x0, yc - mh / 2 - 6, `${grade} · ${s.shape === 'cyl' ? `Ø${fmm(s.dia)}` : `${fmm(s.wa)} × ${fmm(s.depthB)}`}`, 'sch-value', right ? 'end' : 'start');
    // axis and the gap
    sch.shape('path', { d: `M ${x0 - 8} ${yc} L ${xFace + pkW + 10} ${yc}`, class: 'xs-air', fill: 'none' }, 'back');
    // gap dimension above both the magnet and the package, its label left-aligned so a narrow gap stays legible
    const yDim = Math.min(yc - mh / 2 - 18, yc - pkH / 2) - 14;
    sch.dim([x0 + mw, yDim], [xFace, yDim], '', { tone: tGap });
    sch.text(x0 + mw, yDim - 8, `g ${fmm(s.gap)}`, `sch-label ${tGap}`.trim(), 'start');
    if (!scaled) sch.text(18, 244, 'not to scale', 'sch-hint', 'start');
  } else {
    for (const dy of [-18, 0, 18]) sch.arrow([150, yc + dy], [xFace - 6, yc + dy], { tone: tB });
    sch.text(120, yc - 34, 'field given', 'sch-hint');
  }
  // package and element
  sch.block(xFace, yc - pkH / 2, pkW, pkH, {});
  const ex = xFace + Math.min(pkW - 6, 4 + (s.elem / 1e-3) * 6);
  sch.shape('rect', { x: ex - 2, y: yc - 7, width: 4, height: 14, class: tB === 'solved' ? 'sch-fill-solved' : 'sch-fill-hl' });
  const part = s.kind === 'switch' ? (SWITCHES[s.sw] ? s.sw.toUpperCase() : 'Hall switch') : s.kind === 'element' ? 'Hall plate' : LINEAR[s.part] ? s.part.replace(/-\d$/, '').toUpperCase() : 'Hall IC';
  sch.text(xFace, yc + pkH / 2 + 16, part, 'sch-label', 'start');
  const bTxt = `B ${si(d?.b ?? s.b, 'T', 3)}`;
  sch.text(xFace, yc + pkH / 2 + 32, bTxt, `sch-label ${tB}`.trim(), 'start');
  // output chain
  const xo = xFace + pkW;
  if (s.kind === 'switch') {
    sch.wire([[xo, yc], [xo + 40, yc]]);
    const st = r.ok ? (r.results.find((x) => x.key === 'state')?.display ?? '') : '';
    sch.block(xo + 40, yc - 22, 112, 44, { label: 'output', value: st.split(' (')[0] || '—', tone: st.startsWith('On') ? 'solved' : '' });
    sch.text(xo + 96, yc - 32, `B_OP ${si(s.bop, 'T', 3)} · B_RP ${si(s.brp, 'T', 3)}`, 'sch-hint');
  } else {
    let x = xo;
    if (s.kind === 'element') {
      sch.wire([[x, yc], [x + 14, yc]]);
      sch.amp(x + 30, yc, { size: 32 });
      sch.text(x + 30, yc - 26, `G ${Number(s.gain.toPrecision(3))}`, 'sch-value');
      x += 46;
    }
    sch.wire([[x, yc], [x + 84, yc]]);
    sch.text(x + 4, yc + 18, `V_out ${si(s.vout, 'V', 3)}`, `sch-label ${clipped ? 'hl' : tV}`.trim(), 'start');
    sch.block(x + 84, yc - 24, 52, 48, { label: 'ADC', value: `${s.bits} bit` });
    sch.text(x + 110, yc + 40, `V_ref ${si(s.vref, 'V', 3)}`, 'sch-hint');
  }
  return sch.svg();
}

const mod: CalcModule = {
  def,
  theory,
  diagram: { title: 'Diagram', draw: (s: HallState, r) => diagram(s, r) },
};

export default mod;
