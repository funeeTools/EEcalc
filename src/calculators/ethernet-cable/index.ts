/** Ethernet cable — page module: definition + theory + the link drawing with the PoE power flow. */

import type { CalcModule } from '@/core/calc/page';
import type { CalcReport } from '@/core/calc/types';
import { Schematic } from '@/core/schematic/schematic';
import { si } from '@/core/units';
import { def, type EthState } from './def';
import { APPS, CAT_LABEL, POE } from './model';
import { theory } from './theory';

interface D {
  il: number;
  lim: number;
  margin: number;
  delay: number;
  skew: number;
  r: number;
  i: number;
  loss: number;
  lStd: number;
}

function link(s: EthState, rep: CalcReport): SVGSVGElement {
  const sch = new Schematic(460, 300);
  const d = (rep.ok ? rep.details : undefined) as D | undefined;
  const x0 = 84;
  const x1 = 376;
  const ys = [100, 128, 156, 184];
  const names = ['1-2', '3-6', '4-5', '7-8'];
  const four = Number(s.pairs) === 4;
  sch.block(14, 70, 70, 136, { label: 'switch', value: ['PSE', POE[s.ptype]?.label.split(' ')[0] + ' ' + (POE[s.ptype]?.label.split(' ')[1] ?? '')] });
  sch.block(x1, 70, 70, 136, { label: 'device', value: ['PD', APPS[s.app]?.label ?? ''] });
  ys.forEach((y, k) => {
    const powered = four || k < 2;
    sch.wire([[x0, y], [x1, y]], powered ? '' : 'muted');
    sch.wire([[x0, y + 6], [x1, y + 6]], powered ? '' : 'muted');
    sch.text(x0 + 6, y - 4, names[k], 'sch-pin', 'start');
    sch.text(x1 - 6, y - 4, powered ? (k % 2 ? '−' : '+') : '', 'sch-pin', 'end');
  });
  sch.box(118, 70, 224, 128, `${CAT_LABEL[s.cat] ?? ''}`);

  // power flow
  const lenTone = s.solveFor === 'len' ? (rep.ok ? 'solved' : 'hl') : d && (d.lStd === 0 || s.len > d.lStd) ? 'hl' : '';
  // red when the result card warns (less than the type's guaranteed PD power), green when solved and fine
  const ppdWarn = rep.results.find((x) => x.key === 'ppd')?.tone === 'warn';
  const ppdTone = !rep.ok || ppdWarn ? (s.solveFor === 'ppd' || !rep.ok ? 'hl' : '') : s.solveFor === 'ppd' ? 'solved' : '';
  sch.text(14, 26, `P_PSE ${si(s.ppse, 'W', 3)}`, 'sch-label', 'start');
  sch.text(14, 44, `${si(s.vpse, 'V', 3)} · ${d ? si(d.i, 'A', 3) : '—'}`, 'sch-value', 'start');
  sch.text(230, 26, d ? `cable loss ${si(d.loss, 'W', 3)}` : 'cable loss —', 'sch-label');
  sch.text(230, 44, d ? `R_loop ${si(d.r, 'Ω', 3)} · ${four ? '4' : '2'} pairs` : '', 'sch-value');
  sch.text(446, 26, `P_PD ${rep.ok ? si(s.ppd, 'W', 4) : '—'}`, `sch-label ${ppdTone}`.trim(), 'end');
  sch.arrow([96, 58], [364, 58], { tone: 'muted' });

  // length and data-channel figures
  sch.dim([118, 220], [342, 220], `L = ${rep.ok || s.solveFor !== 'len' ? si(s.len, 'm', 3) : '—'}`, { tone: lenTone });
  if (d) {
    sch.text(230, 256, `IL ${d.il.toFixed(1)} dB at ${si(s.f, 'Hz', 3)} · budget ${s.ilb.toFixed(1)} dB`, `sch-value ${d.margin < 0 ? 'hl' : ''}`.trim());
    sch.text(230, 274, `delay ${si(d.delay, 's', 3)} (≤ 570 ns) · skew ${si(d.skew, 's', 2)} (≤ 50 ns)`, `sch-value ${d.delay > 570e-9 || d.skew > 50e-9 ? 'hl' : ''}`.trim());
    sch.text(230, 292, d.lStd ? `802.3 allows ${d.lStd} m for ${APPS[s.app].label}` : `${APPS[s.app].label} not supported on this cable`, `sch-hint ${d.lStd === 0 || s.len > d.lStd ? 'hl' : ''}`.trim());
  }
  return sch.svg();
}

const mod: CalcModule = { def, theory, diagram: { title: 'Diagram', draw: (s: EthState, r) => link(s, r) } };

export default mod;
