/** Return-loss measurement error — page module: definition + theory + the reflectometer block diagram. */

import type { CalcModule } from '@/core/calc/page';
import type { CalcReport } from '@/core/calc/types';
import { Schematic } from '@/core/schematic/schematic';
import { type RleState, def } from './def';
import { theory } from './theory';

const dB = (v: number | null | undefined, d = 1) => (typeof v === 'number' && Number.isFinite(v) ? `${+v.toFixed(d)} dB`.replace('-', '−') : v === Infinity ? '∞' : '?');

export function rleDrawing(s: RleState, r: CalcReport): SVGSVGElement {
  const det = (r.ok ? r.details : undefined) as Record<string, number> | undefined;
  const sch = new Schematic(460, 250);
  const y = 150;
  const tone = (k: RleState['solveFor']) => (s.solveFor === k ? (r.ok ? 'solved' : 'hl') : '');
  const dir = s.solveFor === 'dir' ? det?.dir : s.dir;
  const rl = s.solveFor === 'rlTrue' ? det?.rl : s.rlTrue;
  // source, coupler (with its coupled port up to the detector), optional cable and adapter, DUT
  sch.block(8, y - 24, 62, 48, { label: 'Source', value: s.srcRl == null ? 'M_S ideal' : `M_S ${dB(s.srcRl, 0)}`, tone: 'muted' });
  sch.wire([[70, y], [112, y]]);
  sch.block(112, y - 30, 104, 60, { label: 'Coupler', value: `D ${dB(dir)}`, tone: tone('dir') });
  sch.wire([[164, y - 30], [164, 74]]);
  sch.block(124, 30, 80, 44, { label: 'Detector', value: 'reads ρ_m' });
  // directivity leakage: incident wave leaking into the coupled port
  const leakHl = det && det.d >= 0.5 * 10 ** (-(rl ?? 0) / 20) ? 'hl' : '';
  sch.arrow([122, y - 34], [154, 80], { dashed: true, tone: leakHl });
  sch.text(116, 92, 'leakage', `sch-hint ${leakHl}`.trim(), 'end');
  sch.text(116, 106, `−${dB(dir)}`, `sch-hint ${leakHl}`.trim(), 'end');
  let x = 216;
  if (s.cableDb > 0) {
    sch.wire([[x, y], [x + 14, y]]);
    sch.shape('rect', { x: x + 14, y: y - 6, width: 56, height: 12, rx: 6, class: 'sch-block' });
    sch.text(x + 42, y + 26, `cable ${dB(s.cableDb)}`, 'sch-value');
    x += 70;
  }
  if (s.adRl != null) {
    sch.wire([[x, y], [x + 10, y]]);
    sch.block(x + 10, y - 12, 28, 24, { label: '' });
    sch.text(x + 24, y - 20, `RL_a ${dB(s.adRl, 0)}`, 'sch-value');
    x += 38;
  }
  sch.wire([[x, y], [370, y]]);
  sch.block(370, y - 28, 82, 56, { label: 'DUT', value: `RL ${dB(rl)}`, tone: tone('rlTrue') });
  // incident and reflected waves along the main line
  sch.arrow([300, y - 40], [352, y - 40]);
  sch.arrow([352, y + 40], [300, y + 40]);
  sch.text(326, y - 48, 'incident', 'sch-hint');
  sch.text(326, y + 56, 'reflected ρ', 'sch-hint');
  // result line
  const lo = det ? dB(det.rlLo, 2) : '?';
  const hi = det ? (Number.isFinite(det.rlHi) ? dB(det.rlHi, 2) : '∞') : '?';
  sch.text(230, 236, `reads ${lo} … ${hi} · worst error ${det ? dB(det.worst, 2) : '?'}`, `sch-label ${s.solveFor === 'errMax' ? 'solved' : ''}`.trim());
  return sch.svg();
}

const mod: CalcModule = {
  def,
  theory,
  diagram: { title: 'Diagram', draw: (s: RleState, r) => rleDrawing(s, r) },
};

export default mod;
