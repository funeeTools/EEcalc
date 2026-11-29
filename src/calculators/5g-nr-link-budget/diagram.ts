/** Cell-edge geometry: gNB mast, UE at distance d, LOS ray or NLOS over a building, the budget's key numbers. */

import type { CalcReport } from '@/core/calc/types';
import { Schematic } from '@/core/schematic/schematic';
import { si } from '@/core/units';
import type { NrLinkState } from './def';

const n1 = (v: number) => `${+v.toFixed(1)}`.replace('-', '−');
const fmtD = (m: number) => (m < 1e3 ? `${+m.toPrecision(4)} m` : `${+(m / 1e3).toPrecision(4)} km`);

export function nrDiagram(s: NrLinkState, r: CalcReport): SVGSVGElement {
  const W = 450;
  const H = 262;
  const sch = new Schematic(W, H);
  const det = r.ok ? (r.details as { link?: { sinr: number; pl: number; sf: number }; nrb?: number; peak?: number; est?: number } | undefined) : undefined;
  const L = det?.link;
  const dl = s.dir !== 'UL';
  const solvedD = s.solveFor === 'd';
  const yG = 178; // ground
  const xB = 84;
  const xU = 392;
  const hpx = Math.min(Math.max(28 + 3.2 * s.hBS, 40), 100);
  const upx = Math.min(Math.max(10 + 4 * s.hUT, 14), 60);
  const yA = yG - hpx;
  const yU = yG - upx;

  // ground and (indoor) room
  sch.shape('line', { x1: 14, y1: yG, x2: W - 14, y2: yG, class: 'sch-rail' }, 'back');
  if (s.scenario === 'InH') sch.shape('rect', { x: 20, y: yA - 18, width: W - 40, height: yG - yA + 18, class: 'sch-box', fill: 'none', 'stroke-dasharray': '6 4' }, 'back');
  // gNB mast
  sch.shape('line', { x1: xB, y1: yG, x2: xB, y2: yA, class: 'sch-line' }, 'back');
  sch.antenna(xB, yA, { size: 22 });
  sch.text(xB + 16, yA - 18, s.scenario === 'InH' ? 'gNB (ceiling)' : 'gNB', 'sch-label', 'start');
  sch.text(xB + 16, yA - 4, dl ? `${n1(s.pGnb)} dBm · ${n1(s.gGnb)} dBi` : `${n1(s.gGnb)} dBi · NF ${n1(s.nfGnb)} dB`, 'sch-value', 'start');
  sch.text(xB - 8, (yA + yG) / 2 + 4, `h_BS ${si(s.hBS, 'm', 3)}`, 'sch-hint', 'end');
  // UE
  if (s.lPen > 0 && s.scenario !== 'InH') {
    sch.shape('path', { d: `M ${xU - 30} ${yG} L ${xU - 30} ${yU - 22} L ${xU} ${yU - 42} L ${xU + 30} ${yU - 22} L ${xU + 30} ${yG}`, class: 'sch-box', fill: 'none' }, 'back');
    sch.text(xU - 36, yU - 30, `L_pen ${n1(s.lPen)} dB`, 'sch-value', 'end');
  }
  sch.block(xU - 9, yU - 14, 18, 26, { rx: 3 });
  sch.text(xU + 16, yU + 2, 'UE', 'sch-label', 'start');
  sch.text(xU - 15, yU + 8, `h ${si(s.hUT, 'm', 2)}`, 'sch-hint', 'end');
  // ray
  const los = s.los === 'LOS';
  const xm = (xB + xU) / 2;
  if (!los && s.scenario !== 'InH') {
    const top = Math.min(yA + 8, yG - 40);
    sch.shape('rect', { x: xm - 24, y: top, width: 48, height: yG - top, class: 'sch-block' }, 'back');
    sch.shape('path', { d: `M ${xB + 6} ${yA + 2} L ${xm} ${top - 10} L ${xU - 10} ${yU - 10}`, class: 'sch-dim', fill: 'none', 'stroke-dasharray': '5 4' }, 'back');
  } else if (!los) {
    sch.shape('line', { x1: xm, y1: yA - 6, x2: xm, y2: yG, class: 'sch-line' }, 'back');
    sch.shape('path', { d: `M ${xB + 6} ${yA + 2} L ${xm + 20} ${yA + 30} L ${xU - 10} ${yU - 10}`, class: 'sch-dim', fill: 'none', 'stroke-dasharray': '5 4' }, 'back');
  } else sch.shape('line', { x1: xB + 6, y1: yA + 2, x2: xU - 10, y2: yU - 10, class: 'sch-dim' }, 'back');
  sch.arrow(dl ? [xm - 44, 26] : [xm + 44, 26], dl ? [xm + 44, 26] : [xm - 44, 26]);
  sch.text(xm, 18, dl ? 'downlink' : 'uplink', 'sch-hint');
  sch.text(xm, 44, L ? `PL ${n1(L.pl)} dB (${s.scenario} ${s.los})` : 'PL —', 'sch-label');
  // UE side numbers
  sch.text(W - 10, 44, dl ? `${n1(s.gUe)} dBi · NF ${n1(s.nfUe)} dB` : `${n1(s.pUe)} dBm · ${n1(s.gUe)} dBi`, 'sch-value', 'end');
  sch.text(W - 10, 58, `body ${n1(s.lBody)} dB`, 'sch-hint', 'end');
  // distance
  sch.dim([xB, yG + 16], [xU, yG + 16], `d = ${solvedD && !r.ok ? '—' : fmtD(s.d)}`, { tone: solvedD ? (r.ok ? 'solved' : 'hl') : '', off: -14 });
  // results
  const y0 = yG + 52;
  if (L && det) {
    sch.text(14, y0, `SINR ${n1(L.sinr)} dB${solvedD ? ' (target)' : ''} · shadow margin ${n1(L.sf)} dB · M_I ${n1(s.mI)} dB`, `sch-label ${L.sinr < -10 ? 'hl' : !solvedD ? 'solved' : ''}`.trim(), 'start');
    sch.text(14, y0 + 16, `${det.nrb} RB × ${s.scs} kHz · estimate ${si(det.est ?? 0, 'bit/s', 3)} · peak ${si(det.peak ?? 0, 'bit/s', 3)}`, 'sch-value', 'start');
  } else sch.text(14, y0, 'no answer for these inputs (see Notes)', 'sch-value hl', 'start');
  return sch.svg();
}
