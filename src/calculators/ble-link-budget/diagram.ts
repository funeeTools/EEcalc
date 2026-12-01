/** The link: transmitter → antenna ⟶ path (body, walls) ⟶ antenna → receiver, with the budget terms and the PHY. */

import type { CalcReport } from '@/core/calc/types';
import { Schematic } from '@/core/schematic/schematic';
import { si } from '@/core/units';
import type { BleState } from './def';
import { type Budget, PHY_NAME, RATE } from './model';

const n1 = (v: number) => `${+v.toFixed(2)}`.replace('-', '−');
const f1 = (v: number) => v.toFixed(1).replace('-', '−');
const fmtDist = (m: number) => (m < 1e3 ? `${+m.toPrecision(4)} m` : `${+(m / 1e3).toPrecision(4)} km`);
const MODEL: Record<string, string> = { fs: 'free space', res: 'ITU-R P.1238 residential, n = 2.8', office: 'ITU-R P.1238 office, n = 3.0' };

export function bleDiagram(s: BleState, r: CalcReport): SVGSVGElement {
  const W = 460;
  const H = 250;
  const sch = new Schematic(W, H);
  const det = r.ok ? (r.details as { budget?: Budget; d?: number; pt?: number; ptFail?: boolean; tPkt?: number; pdu?: number } | undefined) : undefined;
  const b = det?.budget ?? null;
  const sv = s.solveFor;
  const tone = (k: string) => (k === sv ? (r.ok && !(k === 'pt' && det?.ptFail) ? 'solved' : 'hl') : k === 'pt' && det?.ptFail ? 'hl' : '');
  const d = det?.d ?? s.d;
  const pt = det?.pt ?? s.pt;
  const phy = PHY_NAME[s.phy] ?? '';

  const y = 108;
  const xa = 120; // Tx antenna
  const xb = 340; // Rx antenna
  // ── transmitter
  sch.block(8, y - 18, 62, 36, { label: 'Tx' });
  sch.wire([[70, y], [xa, y]]);
  sch.antenna(xa, y);
  sch.text(xa, y + 18, `G_t ${n1(s.gt)} dBi`, 'sch-label');
  sch.text(8, y + 34, sv === 'pt' && !r.ok ? 'P_t —' : `P_t ${n1(pt)} dBm`, `sch-label ${tone('pt')}`.trim(), 'start');
  sch.text(8, y + 52, `${phy} · ${si(RATE[s.phy] ?? 1e6, 'b/s', 3)}`, 'sch-hint', 'start');
  // ── receiver
  sch.block(390, y - 18, 62, 36, { label: 'Rx' });
  sch.wire([[xb, y], [390, y]]);
  sch.antenna(xb, y);
  sch.text(xb, y + 18, `G_r ${n1(s.gr)} dBi`, 'sch-label');
  sch.text(452, y + 34, b ? `P_r ${f1(b.pr)} dBm` : 'P_r —', `sch-label ${b && b.margin < 0 ? 'hl' : ''}`.trim(), 'end');
  sch.text(452, y + 52, b ? `P_min ${f1(b.sens)} dBm` : '', 'sch-hint', 'end');
  // ── path
  sch.arrow([xa + 22, 56], [xb - 22, 56], { dashed: true });
  sch.text((xa + xb) / 2, 24, b ? `L_path ${f1(b.pl)} dB` : 'L_path —', 'sch-label');
  sch.text((xa + xb) / 2, 41, s.model === 'logd' ? `log-distance n = ${s.n} from ${fmtDist(s.d0)} · ${si(s.f, 'Hz', 4)}` : `${MODEL[s.model] ?? ''} · ${si(s.f, 'Hz', 4)}`, 'sch-hint');
  const extra = [s.lb > 0 ? `L_body ${n1(s.lb)}` : '', s.lx > 0 ? `L_x ${n1(s.lx)}` : ''].filter(Boolean).join(' + ');
  sch.text((xa + xb) / 2, 90, extra ? `+ ${extra} dB` : 'no body or wall losses', 'sch-hint');
  // ── distance
  const yd = 176;
  for (const x of [xa, xb]) sch.shape('line', { x1: x, y1: yd - 10, x2: x, y2: yd + 4, class: 'sch-dim' });
  sch.dim([xa, yd], [xb, yd], `d = ${sv === 'd' && !r.ok ? '—' : fmtDist(d)}`, { tone: tone('d') });
  // ── packet and margin
  const y0 = 196;
  if (b && det?.tPkt != null) {
    sch.text(8, y0, `packet: ${det.pdu} B PDU (${s.payload} B payload) on ${phy} → ${si(det.tPkt, 's', 3)} on air`, 'sch-value', 'start');
    sch.text(8, y0 + 15, `M = P_t + G_t − L_body − L_path − L_x + G_r − P_min`, 'sch-value', 'start');
    const lbl = `fade margin M = ${f1(b.margin)} dB${sv !== 'margin' ? ` (target ${n1(s.margin)} dB)` : ''}`;
    sch.text(8, y0 + 34, lbl, `sch-label ${b.margin < 0 ? 'hl' : sv === 'margin' ? 'solved' : ''}`.trim(), 'start');
  } else {
    sch.text(8, y0 + 15, 'no answer for these inputs', 'sch-value hl', 'start');
  }
  return sch.svg();
}
