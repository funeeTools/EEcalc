/** Stator and rotor cross-section: teeth with their phase coils, and the magnet poles (Diagram tab). */

import type { CalcReport } from '@/core/calc/types';
import { Schematic } from '@/core/schematic/schematic';
import type { WindingState } from './def';
import { layout, type Layout } from './model';

const W = 460;
const H = 330;
const CX = 168;
const CY = 165;
const R_OUT = 140; // stator outside
const R_YOKE = 112; // slot bottoms
const R_TIP = 74; // tooth tips (bore)
const R_MAG = 70; // magnet outside
const R_ROT = 56; // rotor iron

/** Phase colours from the theme (no shared phase classes exist): A teal-blue, B amber, C red (the classic blue/yellow/red set). */
const PH_FILL = ['var(--accent)', 'var(--amber)', 'var(--fail)'];
/** Laminated steel: a light tint of the frame colour, so air (slots, gap) and iron read apart in both themes. */
const IRON = 'fill: var(--border-strong); fill-opacity: 0.45; stroke: var(--sch-ink); stroke-width: 1.2';
const PH = ['A', 'B', 'C'];

const pol = (r: number, a: number): [number, number] => [CX + r * Math.cos(a), CY + r * Math.sin(a)];
const f = (x: number) => x.toFixed(2);
/** Annular sector from angle a0 to a1 between radii r0 < r1 (angles in rad, clockwise on screen). */
function sector(r0: number, r1: number, a0: number, a1: number): string {
  const large = a1 - a0 > Math.PI ? 1 : 0;
  const [x0, y0] = pol(r1, a0);
  const [x1, y1] = pol(r1, a1);
  const [x2, y2] = pol(r0, a1);
  const [x3, y3] = pol(r0, a0);
  return `M ${f(x0)} ${f(y0)} A ${r1} ${r1} 0 ${large} 1 ${f(x1)} ${f(y1)} L ${f(x2)} ${f(y2)} A ${r0} ${r0} 0 ${large} 0 ${f(x3)} ${f(y3)} Z`;
}

export function windingDiagram(st: WindingState, r: CalcReport): SVGSVGElement {
  const s = new Schematic(W, H);
  const Q = Math.max(3, Math.min(72, Math.round(st.slots) || 3));
  const poles = Math.max(2, Math.min(80, 2 * Math.round((st.poles || 2) / 2)));
  const lay: Layout = (r.ok ? (r.details as { layout: Layout }).layout : null) ?? layout(Q, poles / 2, st.layers);
  const bad = !r.ok || r.status?.text === 'UNBALANCED';
  const slotPitch = (2 * Math.PI) / Q;
  const a0 = -Math.PI / 2; // tooth 1 at the top
  const toothHalf = slotPitch * 0.24;

  // stator yoke and teeth
  s.shape('circle', { cx: CX, cy: CY, r: R_OUT, style: IRON }, 'back');
  s.shape('circle', { cx: CX, cy: CY, r: R_YOKE, style: 'fill: var(--sch-fill); stroke: var(--sch-ink); stroke-width: 1' }, 'back');
  for (let j = 0; j < Q; j++) {
    const ac = a0 + j * slotPitch;
    s.shape('path', { d: sector(R_TIP, R_YOKE + 1, ac - toothHalf, ac + toothHalf), style: IRON });
    // tooth tip shoe
    s.shape('path', { d: sector(R_TIP, R_TIP + 5, ac - slotPitch * 0.42, ac + slotPitch * 0.42), style: IRON });
  }
  // coils: a band each side of the wound tooth, in the phase colour (lighter when reversed)
  const coilW = Math.min(slotPitch * 0.22, 0.2);
  for (const c of lay.coils) {
    const ac = a0 + c.tooth * slotPitch;
    const style = `fill: ${PH_FILL[c.phase]}; fill-opacity: ${c.sign > 0 ? 0.85 : 0.4}; stroke: var(--sch-ink); stroke-width: 0.8`;
    s.shape('path', { d: sector(R_TIP + 9, R_YOKE - 3, ac - toothHalf - coilW, ac - toothHalf), style });
    s.shape('path', { d: sector(R_TIP + 9, R_YOKE - 3, ac + toothHalf, ac + toothHalf + coilW), style });
    if (Q <= 36) {
      const [tx, ty] = pol(R_OUT + 12, ac);
      s.text(tx, ty + 4, `${PH[c.phase]}${c.sign > 0 ? '+' : '−'}`, `sch-value ${bad ? 'hl' : ''}`.trim());
    }
  }
  // rotor: magnets N/S alternating, offset so a pole centre faces tooth 1
  const polePitch = (2 * Math.PI) / poles;
  for (let k = 0; k < poles; k++) {
    const am = a0 + (k - 0.5) * polePitch;
    const north = k % 2 === 0;
    s.shape('path', { d: sector(R_ROT, R_MAG, am + polePitch * 0.04, am + polePitch * 0.96), style: `fill: var(${north ? '--fail-soft' : '--accent-soft'}); stroke: var(--sch-ink); stroke-width: 0.8` });
    if (poles <= 24) {
      const [tx, ty] = pol((R_ROT + R_MAG) / 2, am + polePitch / 2);
      s.text(tx, ty + 3.5, north ? 'N' : 'S', 'sch-hint sch-halo');
    }
  }
  s.shape('circle', { cx: CX, cy: CY, r: R_ROT, style: IRON });
  s.shape('circle', { cx: CX, cy: CY, r: 7, style: 'fill: var(--sch-ink)' });

  // legend and figures on the right
  const xl = 336;
  s.text(xl, 30, `${Q} slots · ${poles} poles`, 'sch-label', 'start');
  s.text(xl, 46, st.layers === 'double' ? 'coils on every tooth' : 'coils on alternate teeth', 'sch-hint', 'start');
  PH.forEach((ph, i) => {
    const y = 72 + i * 22;
    s.shape('rect', { x: xl, y: y - 9, width: 14, height: 10, style: `fill: ${PH_FILL[i]}; fill-opacity: 0.85; stroke: var(--sch-ink); stroke-width: 0.8` });
    s.shape('rect', { x: xl + 18, y: y - 9, width: 14, height: 10, style: `fill: ${PH_FILL[i]}; fill-opacity: 0.4; stroke: var(--sch-ink); stroke-width: 0.8` });
    s.text(xl + 38, y, `phase ${ph}  + / −`, 'sch-hint', 'start');
  });
  const res = (k: string) => r.results.find((x) => x.key === k);
  const kvKey = st.solveFor === 'kv' ? 'kv' : 'kvActual';
  const rows: [string, string, string][] = r.ok && !bad
    ? [
        ['k_w', res('kw')?.display ?? '—', ''],
        ['K_v', res(kvKey)?.display ?? '—', st.solveFor === 'kv' ? 'solved' : ''],
        ['N_c', st.solveFor === 'nc' ? `${res('nc')?.display ?? '—'}` : `${st.nc} turns`, st.solveFor === 'nc' ? 'solved' : ''],
        ['LCM', res('cogLcm')?.display ?? '—', ''],
      ]
    : [['', 'unbalanced', 'hl']];
  rows.forEach(([lab, val, tone], i) => {
    const y = 156 + i * 34;
    if (lab) s.text(xl, y, lab, `sch-label ${tone}`.trim(), 'start');
    s.text(xl, y + 16, val, `sch-value ${tone}`.trim(), 'start');
  });
  return s.svg();
}
