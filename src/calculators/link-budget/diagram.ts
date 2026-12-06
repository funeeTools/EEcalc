/**
 * Link-budget block diagram: Tx → feeder → antenna ~ path ~ antenna → feeder → Rx, with the level after each
 * stage, the distance, the path law and loss, and a level ladder of received power, sensitivity and noise floor
 * with the margin and SNR brackets. The solved item is green; a failed solve shows "no answer".
 */

import type { CalcReport } from '@/core/calc/types';
import { Schematic } from '@/core/schematic/schematic';
import { si } from '@/core/units';
import type { LinkState } from './def';
import { budget, pathLoss } from './model';

const r1 = (x: number) => (Math.round(x * 10) / 10).toFixed(1).replace('-', '−');
const fmtD = (m: number) => (m >= 1e3 ? `${+(m / 1e3).toPrecision(4)} km` : si(m, 'm', 3));
const NAME = { fs: 'free space', logd: 'log-distance', pe: 'plane earth' } as const;

export function linkDiagram(s: LinkState, r: CalcReport): SVGSVGElement {
  const W = 460;
  const H = 300;
  const sch = new Schematic(W, H);
  const ok = r.ok;
  const sv = s.solveFor;
  const tone = (k: string) => (sv === k ? (ok ? 'solved' : 'hl') : '');
  const val = (k: string, v: string) => (sv === k && !ok ? '—' : v);
  // levels from the state (the solved value was written back on success)
  let lp = NaN;
  let b: ReturnType<typeof budget> | null = null;
  try {
    lp = pathLoss(s.d, { model: s.model, f: s.f, n: s.n, d0: s.d0, ht: s.ht, hr: s.hr });
    b = budget({ pt: s.pt, ltx: s.ltx, gt: s.gt, gr: s.gr, lrx: s.lrx, lpol: s.lpol, lbody: s.lbody, latm: s.latm, lo: s.lo, nf: s.nf, B: s.B, snrReq: s.snrReq }, lp);
    if (![lp, b.pr, b.sens].every(Number.isFinite)) b = null;
  } catch {
    b = null;
  }
  const show = ok && b;

  // ── chain
  const y = 112;
  sch.block(12, y - 20, 52, 40, { label: 'Tx', tone: tone('pt') });
  sch.text(8, y + 36, `P_t ${val('pt', `${r1(s.pt)} dBm`)}`, `sch-value ${tone('pt')}`.trim(), 'start');
  const xt = 130;
  sch.wire([[64, y], [xt, y]]);
  sch.text(92, y - 8, `${s.ltx > 0 ? '−' : ''}${r1(s.ltx)} dB`, 'sch-hint');
  sch.antenna(xt, y, { size: 28, tone: tone('gt') });
  sch.text(xt, y + 20, `G_t ${val('gt', `${r1(s.gt)} dBi`)}`, `sch-value ${tone('gt')}`.trim());
  if (show) sch.text(xt + 6, y + 52, `EIRP ${r1(b!.eirp)} dBm`, 'sch-hint');

  const xr = 330;
  sch.antenna(xr, y, { size: 28, tone: tone('gr') });
  sch.text(xr, y + 20, `G_r ${val('gr', `${r1(s.gr)} dBi`)}`, `sch-value ${tone('gr')}`.trim());
  sch.wire([[xr, y], [396, y]]);
  sch.text(368, y - 8, `${s.lrx > 0 ? '−' : ''}${r1(s.lrx)} dB`, 'sch-hint');
  sch.block(396, y - 20, 52, 40, { label: 'Rx' });
  sch.text(452, y + 36, `NF ${r1(s.nf)} dB`, 'sch-value', 'end');

  // path: radiated wave from antenna to antenna
  const ya = y - 34;
  sch.arrow([xt + 20, ya], [xr - 20, ya], { dashed: true });
  sch.text((xt + xr) / 2, ya - 26, `${NAME[s.model]} · L = ${b ? `${r1(lp)} dB` : '—'}`, 'sch-label');
  const extra = s.lpol + s.lbody + s.latm + s.lo;
  sch.text((xt + xr) / 2, ya - 12, `f = ${si(s.f, 'Hz', 4)}${extra > 0 ? ` · extra −${r1(extra)} dB` : ''}`, 'sch-hint');
  sch.dim([xt + 20, ya + 22], [xr - 20, ya + 22], `d = ${val('d', fmtD(s.d))}`, { off: -12, tone: tone('d') });
  if (show) sch.text(xr - 6, y + 52, `P_ant ${r1(b!.pAnt)} dBm`, 'sch-hint');

  // ── level ladder: P_r, sensitivity, noise floor
  const x0 = 150;
  const x1 = 300;
  const top = 198;
  const bot = 276;
  if (show) {
    const bb = b!;
    const lv = [
      { v: bb.pr, t: `P_r ${r1(bb.pr)} dBm`, cls: 'sch-label' },
      { v: bb.sens, t: `sensitivity ${r1(bb.sens)} dBm`, cls: 'sch-value' },
      { v: bb.noiseFloor, t: `noise floor ${r1(bb.noiseFloor)} dBm`, cls: 'sch-hint' },
    ];
    // spread by level, clamped so the three lines and labels stay apart
    const span = Math.max(bb.pr, bb.sens, bb.noiseFloor) - Math.min(bb.pr, bb.sens, bb.noiseFloor) || 1;
    const ys = lv.map((l) => top + ((Math.max(bb.pr, bb.sens, bb.noiseFloor) - l.v) / span) * (bot - top));
    // keep at least 22 px between lines in their order
    const order = [0, 1, 2].sort((i, j) => ys[i] - ys[j]);
    for (let k = 1; k < 3; k++) if (ys[order[k]] - ys[order[k - 1]] < 22) ys[order[k]] = ys[order[k - 1]] + 22;
    // and back inside the frame from the bottom
    if (ys[order[2]] > bot) ys[order[2]] = bot;
    for (let k = 1; k >= 0; k--) if (ys[order[k + 1]] - ys[order[k]] < 22) ys[order[k]] = ys[order[k + 1]] - 22;
    lv.forEach((l, i) => {
      sch.shape('line', { x1: x0, y1: ys[i], x2: x1, y2: ys[i], class: i === 1 ? 'sch-line hl' : 'sch-dim' });
      sch.text(x0 - 6, ys[i] + 4, l.t, l.cls, 'end');
    });
    const mTone = sv !== 'margin' ? (ok ? 'solved' : '') : bb.margin < 0 ? 'hl' : bb.margin < s.mReq ? '' : 'solved';
    sch.dim([x1 + 14, ys[0]], [x1 + 14, ys[1]], `margin ${r1(bb.margin)} dB`, { off: -8, anchor: 'start', tone: mTone });
    sch.dim([x1 + 14, ys[1]], [x1 + 14, ys[2]], `SNR_req ${r1(s.snrReq)} dB`, { off: -8, anchor: 'start' });
    sch.text(x0, top - 13, `SNR ${r1(bb.snr)} dB · required margin ${r1(s.mReq)} dB`, 'sch-hint', 'start');
  } else sch.text(W / 2, 230, ok ? '' : 'no answer — see the error', 'sch-label hl');
  return sch.svg();
}
