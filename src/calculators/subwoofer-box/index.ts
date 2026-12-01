/** Subwoofer box — page module: definition + theory + a box cross-section with the driver and the port to scale. */

import type { CalcModule } from '@/core/calc/page';
import type { CalcReport } from '@/core/calc/types';
import { Schematic } from '@/core/schematic/schematic';
import { si } from '@/core/units';
import { def, type SubState } from './def';
import { theory } from './theory';

const fLen = (x: number) => si(x, 'm', 3).replace('-', '−');

function draw(s: SubState, r: CalcReport): SVGSVGElement {
  const sch = new Schematic(460, 256);
  const vented = s.box === 'vented';
  const val = (k: string) => r.results.find((x) => x.key === k)?.value as number | undefined;
  const vb = (r.ok ? val('vb') : undefined) ?? (Number(s.vb) > 0 ? s.vb : 0.05);
  const fb = (r.ok ? val('fb') : undefined) ?? s.fb;
  const lv = r.ok ? val('portLength') : undefined;
  const side = Math.cbrt(vb); // drawn as a cube of the same net volume
  const designSolved = s.solveFor === 'design';
  // geometry: the box is a square section; the scale fits the cube side or the port, whichever is longer
  const wall = 10;
  const x0 = 64;
  const y0 = 44;
  const room = 160;
  const k = room / Math.max(side, Math.min(lv ?? 0, side * 1.6));
  const a = side * k;
  // walls (thick outline = panels)
  sch.shape('rect', { x: x0 - wall, y: y0 - wall, width: a + 2 * wall, height: a + 2 * wall, class: 'sch-block', rx: 2 });
  sch.shape('rect', { x: x0, y: y0, width: a, height: a, class: 'xs-air' });
  // driver on the front baffle (left wall): cone to scale, clamped to fit
  const dEff = 2 * Math.sqrt(Math.max(Number(s.sd) || 0, 1e-6) / Math.PI);
  const dc = Math.min(dEff * k, a * (vented ? 0.55 : 0.8));
  const cy = vented ? y0 + a * 0.34 : y0 + a / 2;
  const depth = Math.max(dc * 0.45, 12);
  sch.shape('path', { d: `M ${x0 - wall} ${cy - dc / 2} L ${x0 + depth} ${cy - dc / 6} L ${x0 + depth} ${cy + dc / 6} L ${x0 - wall} ${cy + dc / 2} Z`, class: 'sch-body', fill: 'var(--sch-fill)' });
  sch.shape('rect', { x: x0 + depth, y: cy - dc / 5, width: Math.max(dc * 0.22, 8), height: (2 * dc) / 5, class: 'sch-block' });
  sch.dim([x0 - wall - 12, cy - dc / 2], [x0 - wall - 12, cy + dc / 2], `S_d`, { off: 4, anchor: 'end' });
  // port: a tube through the front baffle along the bottom
  if (vented && lv != null && lv > 0) {
    const dpx = Math.max(Math.min(Number(s.portD) * k, a * 0.3), 6);
    const py = y0 + a - dpx / 2 - 6;
    const lpx = lv * k;
    const tooLong = lv > side;
    const inside = Math.min(lpx, a - dpx - 6);
    const cls = 'sch-line';
    const line = (pts: [number, number][]) => sch.shape('polyline', { points: pts.map((p) => p.join(',')).join(' '), class: cls, fill: 'none', 'stroke-width': 2 });
    if (tooLong) {
      // the rest of the length turned up along the back wall (an elbow)
      const rest = Math.min(lpx - inside, a * 0.6);
      const xr = x0 + inside;
      line([[x0 - wall, py - dpx / 2], [xr, py - dpx / 2], [xr, py - dpx / 2 - rest]]);
      line([[x0 - wall, py + dpx / 2], [xr + dpx, py + dpx / 2], [xr + dpx, py - dpx / 2 - rest]]);
    } else {
      line([[x0 - wall, py - dpx / 2], [x0 + inside, py - dpx / 2]]);
      line([[x0 - wall, py + dpx / 2], [x0 + inside, py + dpx / 2]]);
    }
    sch.arrow([x0 + inside * 0.2, py], [x0 + inside * 0.55, py], { head: 5 });
    // a dimension line only when the port is drawn straight (to scale); a folded port gets a plain label
    const tone = designSolved ? 'solved' : '';
    if (!tooLong) sch.dim([x0 - wall, y0 + a + wall + 12], [x0 + inside, y0 + a + wall + 12], `L_v ${fLen(lv)}`, { off: -14, tone });
    else sch.text(x0 + a / 2, y0 + a + wall + 22, `L_v ${fLen(lv)}, folded`, `sch-label${tone ? ` ${tone}` : ''}`, 'middle');
  }
  // dimensions of the equivalent cube
  sch.dim([x0, y0 - wall - 8], [x0 + a, y0 - wall - 8], `${fLen(side)} cube`, { off: 6 });
  // legend on the right
  const lx = Math.max(x0 + a + wall + 26, 290);
  let y = 46;
  const line = (t: string, cls = 'sch-value') => {
    sch.text(lx, y, t, cls, 'start');
    y += 16;
  };
  line(vented ? 'Vented box' : 'Sealed box', 'sch-caption');
  line(`V_b ${Number((vb * 1e3).toPrecision(3))} L`, `sch-label${designSolved ? ' solved' : ''}`);
  if (vented) {
    line(`f_b ${Number(Number(fb).toPrecision(3))} Hz`, `sch-label${designSolved ? ' solved' : ''}`);
    line(`port ${s.nPorts} × ⌀${fLen(Number(s.portD))}`, 'sch-value');
  } else {
    const q = val('qtc');
    if (q != null) line(`Q_tc ${q.toFixed(3)}`, `sch-label${!designSolved ? ' solved' : ''}`);
  }
  const f3 = r.ok ? val('f3') : undefined;
  if (f3 != null) line(`f_3 ${Number(f3.toPrecision(3))} Hz`, 'sch-value');
  line(`driver ⌀${fLen(dEff)} eff.`, 'sch-hint');
  line('drawn as a cube of V_b', 'sch-hint');
  if (vented && lv != null && lv > side) line('port folded (elbow)', 'sch-hint');
  const vp = r.ok ? val('vPort') : undefined;
  if (vp != null) line(`port ${vp.toFixed(1)} m/s at X_max`, `sch-hint${r.results.find((x) => x.key === 'vPort')?.tone === 'warn' ? ' hl' : ''}`);
  if (!r.ok) line('no result: see Notes', 'sch-caption hl');
  return sch.svg();
}

const mod: CalcModule = {
  def,
  theory,
  diagram: { title: 'Cross-section', draw: (s: SubState, r) => draw(s, r) },
};

export default mod;
