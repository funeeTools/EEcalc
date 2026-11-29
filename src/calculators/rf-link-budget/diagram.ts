/** Link chain: Tx → cable → antenna ⟶ path ⟶ antenna → cable → Rx, with the level after each stage. */

import type { CalcReport } from '@/core/calc/types';
import { Schematic } from '@/core/schematic/schematic';
import { si } from '@/core/units';
import type { LinkBudgetState } from './def';
import type { Budget } from './model';

const n2 = (v: number) => `${+v.toFixed(1)}`.replace('-', '−');
const fmtDist = (m: number) => (m < 1 ? si(m, 'm', 3) : m < 1e3 ? `${+m.toPrecision(4)} m` : m < 1e8 ? `${+(m / 1e3).toPrecision(4)} km` : `${(m / 1e3).toExponential(2)} km`);

export function linkDiagram(s: LinkBudgetState, r: CalcReport): SVGSVGElement {
  const W = 460;
  const H = 244;
  const sch = new Schematic(W, H);
  const b = r.ok ? ((r.details as { budget?: Budget } | undefined)?.budget ?? null) : null;
  const sv = s.solveFor;
  const tone = (k: string) => (k === sv ? (r.ok ? 'solved' : 'hl') : '');
  const val = (k: string, txt: string) => (k === sv && !r.ok ? '—' : txt);

  const y = 112;
  const xa = 140; // Tx antenna
  const xb = 320; // Rx antenna
  // ── Tx side
  sch.block(8, y - 16, 54, 32, { label: 'Tx' });
  sch.wire([[62, y], [xa, y]]);
  sch.text(99, y - 7, `L_tx ${n2(s.ltx)} dB`, 'sch-value');
  sch.antenna(xa, y, { tone: tone('gt') });
  sch.text(xa, y + 18, `G_t ${val('gt', n2(s.gt))} dBi`, `sch-label ${tone('gt')}`.trim());
  // ── Rx side
  sch.block(398, y - 16, 54, 32, { label: 'Rx' });
  sch.wire([[xb, y], [398, y]]);
  sch.text(361, y - 7, `L_rx ${n2(s.lrx)} dB`, 'sch-value');
  sch.antenna(xb, y, { tone: tone('gr') });
  sch.text(xb, y + 18, `G_r ${val('gr', n2(s.gr))} dBi`, `sch-label ${tone('gr')}`.trim());
  // ── path
  sch.arrow([xa + 22, 70], [xb - 22, 70], { dashed: true });
  const pathTxt = b ? `L_path ${n2(b.pl)} dB` : 'L_path —';
  sch.text((xa + xb) / 2, 58, pathTxt, 'sch-label');
  const sub = s.model === 'logd' ? `log-distance n = ${s.n}, d₀ = ${fmtDist(s.d0)}` : s.model === 'tworay' ? `plane earth, h_t ${si(s.ht, 'm', 3)} · h_r ${si(s.hr, 'm', 3)}` : `free space at ${si(s.f, 'Hz', 4)}`;
  sch.text((xa + xb) / 2, 88, sub, 'sch-hint');
  const extra = s.lpol + s.lbody + s.latm + s.lother;
  sch.text((xa + xb) / 2, 102, extra > 0 ? `+ ${n2(extra)} dB extra losses` : 'no extra losses', 'sch-hint');
  // ── distance
  const yd = 168;
  for (const x of [xa, xb]) sch.shape('line', { x1: x, y1: yd - 10, x2: x, y2: yd + 4, class: 'sch-dim' });
  sch.dim([xa, yd], [xb, yd], `d = ${val('d', fmtDist(s.d))}`, { tone: tone('d') });
  // ── levels
  const yl = 146;
  sch.text(35, y + 30, `P_t ${val('pt', n2(s.pt))}`, `sch-label ${tone('pt')}`.trim());
  sch.text(35, y + 44, 'dBm', 'sch-hint');
  if (b) {
    sch.text(xa, yl + 6, `EIRP ${n2(b.eirp)} dBm`, 'sch-value');
    sch.text(xb, yl + 6, `P_ant ${n2(b.pAnt)} dBm`, 'sch-value');
    sch.text(425, y + 30, `P_r ${n2(b.pr)}`, `sch-label ${b.margin < 0 ? 'hl' : ''}`.trim());
    sch.text(425, y + 44, 'dBm', 'sch-hint');
    // ── receiver noise and margin
    const y0 = 196;
    sch.text(8, y0, `noise floor kT₀B + NF = ${n2(b.noise)} dBm   (B ${si(s.bw, 'Hz', 3)}, NF ${n2(s.nf)} dB)`, 'sch-value', 'start');
    sch.text(8, y0 + 15, `sensitivity ${n2(b.sens)} dBm = noise + SNR_req ${n2(s.snrReq)} dB  ·  SNR ${n2(b.snr)} dB`, 'sch-value', 'start');
    sch.text(8, y0 + 34, `link margin M = ${n2(b.margin)} dB${sv !== 'margin' ? ' (target)' : ''}`, `sch-label ${b.margin < 0 ? 'hl' : sv === 'margin' ? 'solved' : ''}`.trim(), 'start');
  } else {
    sch.text(8, 214, 'no answer for these inputs (see Notes)', 'sch-value hl', 'start');
  }
  return sch.svg();
}
