/** Capacitive proximity — page module: definition + theory + a cross-section (electrode, guard, layers, target) with the readout. */

import type { CalcModule } from '@/core/calc/page';
import type { CalcReport } from '@/core/calc/types';
import { Schematic } from '@/core/schematic/schematic';
import { si } from '@/core/units';
import { def, type CapState } from './def';
import { theory } from './theory';

const fmm = (m: number) => si(m, 'm', 3);

function diagram(s: CapState, r: CalcReport): SVGSVGElement {
  const sch = new Schematic(460, 270);
  const guarded = s.guard === 'guarded';
  const bare = s.guard === 'bare';
  const tone = (k: CapState['solveFor']) => (s.solveFor === k ? 'solved' : '');
  const xc = 140;
  // horizontal scale: electrode + guard gaps + guard rings within 230 px; vertical gap drawn 40–110 px
  const span = s.w + (guarded ? 2 * (s.g + s.gw) : 0);
  const kx = 230 / Math.max(span, 1e-9);
  let ew = s.w * kx;
  let gp = guarded ? s.g * kx : 0;
  let gwp = guarded ? s.gw * kx : 0;
  if (guarded && gp < 4) gp = 4;
  if (guarded && gwp < 14) gwp = 14;
  ew = Math.max(30, Math.min(ew, 230 - 2 * (gp + gwp)));
  // the layer stack (cover, gap, target layer) fills about 120 px; thin layers get a legible minimum
  const total = s.tc + s.d + s.tt;
  const kz = 120 / Math.max(total, 1e-12);
  let tcp = s.tc > 0 ? Math.max(8, s.tc * kz) : 0;
  let ttp = s.tt > 0 ? Math.max(8, s.tt * kz) : 0;
  const dp = Math.max(30, s.d * kz);
  if (tcp + dp + ttp > 125) {
    const f = (125 - dp) / (tcp + ttp);
    tcp *= f;
    ttp *= f;
  }
  const scaled = Math.abs(kz - kx) < 0.02 * kx && Math.abs(ew - s.w * kx) < 0.5 && dp === s.d * kz;
  const yE = 170; // electrode top
  const yCov = yE - tcp;
  const yTl = yCov - dp; // bottom of the target layer (or target)
  const yT = yTl - ttp; // bottom of the metal target
  const xl = xc - ew / 2;
  const xr = xc + ew / 2;
  const left = xl - gp - gwp - 14;
  const right = xr + gp + gwp + 14;

  // target, its layer and the cover
  sch.shape('rect', { x: left, y: yT - 12, width: right - left, height: 12, class: 'xs-cu' });
  sch.text(left + 4, yT - 18, 'grounded target', 'sch-hint', 'start');
  sch.ground(right + 8, yT - 6 + 10);
  sch.wire([[right, yT - 6], [right + 8, yT - 6], [right + 8, yT + 4]]);
  if (ttp) {
    sch.shape('rect', { x: left, y: yT, width: right - left, height: ttp, class: 'xs-sub' });
    sch.text(right - 4, yT + ttp / 2 + 4, `ε ${s.et}`, 'sch-hint sch-halo', 'end');
  }
  if (tcp) {
    sch.shape('rect', { x: left, y: yCov, width: right - left, height: tcp, class: 'xs-sub' });
    sch.text(right - 4, yCov + tcp / 2 + 4, `cover ε ${s.ec}`, 'sch-hint sch-halo', 'end');
  }
  // field lines: uniform over the electrode (and guard), fringing at the edges of a bare electrode
  const nl = 5;
  for (let i = 0; i < nl; i++) {
    const x = xl + (ew * (i + 0.5)) / nl;
    sch.shape('path', { d: `M ${x} ${yCov} L ${x} ${yTl}`, class: 'xs-air', fill: 'none' }, 'back');
  }
  if (bare) {
    for (const sg of [-1, 1]) {
      const x0 = sg < 0 ? xl : xr;
      for (const f of [0.5, 1]) sch.shape('path', { d: `M ${x0} ${yE + 2} C ${x0 + sg * 30 * f} ${yE}, ${x0 + sg * 30 * f} ${yTl + 10}, ${x0 + sg * 12 * f} ${yTl}`, class: 'xs-air', fill: 'none' }, 'back');
    }
  }
  // electrode and guard
  sch.shape('rect', { x: xl, y: yE, width: ew, height: 7, class: 'xs-cu' });
  if (guarded) {
    sch.shape('rect', { x: xl - gp - gwp, y: yE, width: gwp, height: 7, class: 'xs-cu-soft' });
    sch.shape('rect', { x: xr + gp, y: yE, width: gwp, height: 7, class: 'xs-cu-soft' });
    // back guard (shield) under the electrode, with a hole for the electrode lead
    sch.shape('rect', { x: xl - gp - gwp, y: yE + 16, width: xc - 5 - (xl - gp - gwp), height: 5, class: 'xs-cu-soft' });
    sch.shape('rect', { x: xc + 5, y: yE + 16, width: xr + gp + gwp - xc - 5, height: 5, class: 'xs-cu-soft' });
    sch.text(xl - gp - gwp + 2, yE + 34, 'guard', 'sch-hint', 'start');
  }
  // dimensions
  sch.dim([right + 24, yTl], [right + 24, yCov], `d ${fmm(s.d)}`, { tone: tone('d'), off: -6, anchor: 'start' });
  sch.dim([xl, yE + 50], [xr, yE + 50], `${s.shape === 'disc' ? 'D' : 'W'} ${fmm(s.w)}`, { off: -14, tone: tone('size') });
  const ok = r.ok;
  sch.text(xc, (yCov + yTl) / 2 + 4, `C_s ${ok ? si((r.details as { c: number }).c, 'F', 3) : '—'}`, `sch-label sch-halo ${tone('c')}`.trim());
  if (!scaled) sch.text(452, 262, 'not to scale', 'sch-hint', 'end');

  // readout: the electrode lead runs down (through the back guard) to the converter
  const yW = yE + 36;
  const xe = right + 40;
  sch.wire([[xc, yE + 7], [xc, yW], [xe + 30, yW]]);
  sch.dot(xe, yW);
  const kind = s.readout === 'cdc' ? 'CDC' : s.readout === 'rc' ? 'RC osc.' : 'LC osc.';
  sch.block(xe + 30, yW - 34, 74, 50, { label: kind, value: s.readout === 'cdc' ? `σ ${si(s.sigC, 'F', 2)}` : s.readout === 'rc' ? `R ${si(s.rOsc, 'Ω', 3)}` : [`L ${si(s.lOsc, 'H', 3)}`, `C ${si(s.cTank, 'F', 3)}`] });
  if (guarded) {
    // a unity-gain buffer drives the guard at the electrode’s voltage, so C_p carries no charge
    sch.wire([[xe, yW], [xe, yW + 30], [xe + 7, yW + 30]]);
    sch.amp(xe + 20, yW + 30, { size: 26 });
    sch.wire([[xe + 33, yW + 30], [xe + 44, yW + 30], [xe + 44, yW + 50], [left + 4, yW + 50], [left + 4, yE + 18.5], [left + 14, yE + 18.5]]);
    sch.text(xe + 50, yW + 34, 'guard ×1', 'sch-hint', 'start');
  } else {
    sch.capacitor([xe, yW], [xe, yW + 44], {});
    sch.text(xe + 14, yW + 32, `C_p ${si(s.cp, 'F', 3)}`, 'sch-label', 'start');
    sch.ground(xe, yW + 44);
  }
  return sch.svg();
}

const mod: CalcModule = {
  def,
  theory,
  diagram: { title: 'Cross-section', draw: (s: CapState, r) => diagram(s, r) },
};

export default mod;
