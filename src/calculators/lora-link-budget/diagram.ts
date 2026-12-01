/** The link: node → cable → antenna ⟶ path ⟶ antenna → cable → gateway, with the budget terms and the LoRa settings. */

import type { CalcReport } from '@/core/calc/types';
import { Schematic } from '@/core/schematic/schematic';
import { si } from '@/core/units';
import { type LoraState, grp } from './def';
import type { Budget, Modulation } from './model';

const n1 = (v: number) => `${+v.toFixed(2)}`.replace('-', '−');
const f1 = (v: number) => v.toFixed(1).replace('-', '−');
const fmtDist = (m: number) => (m < 1e3 ? `${grp(m)} m` : `${grp(m / 1e3)} km`);
const CR_TXT = ['', '4/5', '4/6', '4/7', '4/8'];

export function loraDiagram(s: LoraState, r: CalcReport): SVGSVGElement {
  const W = 460;
  const H = 236;
  const sch = new Schematic(W, H);
  const det = r.ok ? (r.details as { budget?: Budget; mod?: Modulation; sf?: number; d?: number } | undefined) : undefined;
  const b = det?.budget ?? null;
  const mod = det?.mod ?? null;
  const sv = s.solveFor;
  const tone = (k: string) => (k === sv ? (r.ok ? 'solved' : 'hl') : '');
  const sf = det?.sf ?? s.sf;
  const d = det?.d ?? s.d;

  const y = 108;
  const xa = 132; // node antenna
  const xb = 328; // gateway antenna
  // ── node
  sch.block(8, y - 18, 62, 36, { label: 'Node' });
  sch.wire([[70, y], [xa, y]]);
  sch.text(101, y - 7, `L_tx ${n1(s.ltx)}`, 'sch-value');
  sch.antenna(xa, y);
  sch.text(xa, y + 18, `G_t ${n1(s.gt)} dBi`, 'sch-label');
  sch.text(8, y + 34, `P_t ${n1(s.pt)} dBm`, 'sch-label', 'start');
  sch.text(8, y + 52, `SF${sv === 'sf' && !r.ok ? '—' : sf} · ${si(s.bw, 'Hz', 3)}`, `sch-label ${tone('sf')}`.trim(), 'start');
  // ── gateway
  sch.block(390, y - 18, 62, 36, { label: 'Gateway' });
  sch.wire([[xb, y], [390, y]]);
  sch.text(354, y - 7, `L_rx ${n1(s.lrx)}`, 'sch-value');
  sch.antenna(xb, y);
  sch.text(xb, y + 18, `G_r ${n1(s.gr)} dBi`, 'sch-label');
  sch.text(452, y + 34, b ? `P_r ${f1(b.pr)} dBm` : 'P_r —', `sch-label ${b && b.margin < 0 ? 'hl' : ''}`.trim(), 'end');
  sch.text(452, y + 52, `NF ${n1(s.nf)} dB`, 'sch-hint', 'end');
  // ── path
  sch.arrow([xa + 22, 62], [xb - 22, 62], { dashed: true });
  sch.text((xa + xb) / 2, 50, b ? `L_path ${f1(b.pl)} dB` : 'L_path —', 'sch-label');
  sch.text((xa + xb) / 2, 80, s.model === 'logd' ? `log-distance n = ${s.n} from ${fmtDist(s.d0)}` : `free space at ${si(s.f, 'Hz', 4)}`, 'sch-hint');
  sch.text((xa + xb) / 2, 94, s.lx > 0 ? `+ L_x ${n1(s.lx)} dB extra losses` : 'no extra losses', 'sch-hint');
  // ── distance
  const yd = 160;
  for (const x of [xa, xb]) sch.shape('line', { x1: x, y1: yd - 10, x2: x, y2: yd + 4, class: 'sch-dim' });
  sch.dim([xa, yd], [xb, yd], `d = ${sv === 'd' && !r.ok ? '—' : fmtDist(d)}`, { tone: tone('d') });
  // ── receiver and packet summary
  const y0 = 188;
  if (b && mod) {
    sch.text(8, y0, `sensitivity ${f1(b.sens)} dBm = −174 + 10 log BW + NF ${n1(s.nf)} + SNR ${n1(b.sens - b.noise)} dB`, 'sch-value', 'start');
    sch.text(8, y0 + 15, `${s.pl} B, CR ${CR_TXT[s.cr] ?? ''}: time on air ${si(mod.toa, 's', 3)} · T_s ${si(mod.ts, 's', 3)}${mod.de ? ' · LDRO' : ''} · ${si(mod.rb, 'bit/s', 3)}`, 'sch-value', 'start');
    const lbl = `fade margin M = ${f1(b.margin)} dB${sv !== 'margin' ? ` (target ${n1(s.margin)} dB)` : ''}`;
    sch.text(8, y0 + 34, lbl, `sch-label ${b.margin < 0 ? 'hl' : sv === 'margin' ? 'solved' : ''}`.trim(), 'start');
  } else {
    sch.text(8, y0 + 15, 'no answer for these inputs (see Notes)', 'sch-value hl', 'start');
  }
  return sch.svg();
}
