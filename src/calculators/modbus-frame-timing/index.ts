/** Modbus Frame Timing — page module: definition + theory + a request/response timeline with the silent intervals. */

import type { CalcModule } from '@/core/calc/page';
import type { CalcReport } from '@/core/calc/types';
import { Schematic } from '@/core/schematic/schematic';
import { si } from '@/core/units';
import { characterBits } from '../uart-baud-rate/frame';
import { field, guide, span, wave } from '../uart-baud-rate/wave';
import { type ModbusState, def } from './def';
import { modbusFrame } from './model';
import { theory } from './theory';

const W = 460;
const H = 262;

interface Tx {
  tc: number;
  t15: number;
  t35: number;
  reqChars: number;
  respChars: number;
  tReq: number;
  tRespFrame: number;
  delay: number;
  gap: number;
  tTx: number;
}

function drawing(s: ModbusState, r: CalcReport): SVGSVGElement {
  const sch = new Schematic(W, H);
  const tx = r.ok ? (r.details as unknown as Tx) : null;
  const rtu = s.mode === 'rtu';
  const x0 = 58;
  const xR = W - 12;
  sch.text(8, 14, `${rtu ? 'RTU' : 'ASCII'} · ${si(s.baud, 'Bd', 5)} · one transaction, then the next request`, `sch-hint ${s.solveFor === 'baud' ? 'solved' : ''}`.trim(), 'start');
  if (!tx) return sch.svg();

  // time axis: idle t3.5 before, request, delay, reply, gap, start of next request
  const lead = rtu ? tx.t35 : Math.max(tx.tTx * 0.04, tx.tc);
  // very long delays or gaps are drawn shortened, so the frames stay visible
  const cap = Math.max(1.2 * (tx.tReq + tx.tRespFrame), lead);
  // and the short silent intervals get a minimum width, so their labels fit (≈ not to scale either way)
  const base = tx.tReq + tx.tRespFrame + Math.min(tx.delay, cap);
  const minW = 0.075 * base;
  const leadD = rtu ? Math.max(lead, minW) : lead;
  const delayD = Math.max(Math.min(tx.delay, cap), minW);
  const gapD = rtu || tx.gap > 0 ? Math.max(Math.min(tx.gap, cap), minW) : 0;
  const total = leadD + tx.tReq + delayD + tx.tRespFrame + gapD + tx.tReq * 0.25;
  const px = (xR - x0) / total;
  const X = (t: number) => x0 + t * px;
  const tReq0 = leadD;
  const tReq1 = tReq0 + tx.tReq;
  const tRsp0 = tReq1 + delayD;
  const tRsp1 = tRsp0 + tx.tRespFrame;
  const tNext = tRsp1 + gapD;
  const eq = (a: number, b: number) => Math.abs(a - b) <= 1e-12 * Math.max(a, b, 1e-12);
  if (!eq(delayD, tx.delay) || !eq(gapD, tx.gap) || !eq(leadD, lead)) sch.text(xR, 14, '≈ not to scale', 'sch-hint', 'end');

  const yM = 50;
  const yS = 92;
  const hF = 20;
  sch.text(x0 - 8, yM + 4, 'Master', 'sch-label', 'end');
  sch.text(x0 - 8, yS + 4, 'Slave', 'sch-label', 'end');
  sch.wire([[x0, yM], [xR, yM]], 'muted');
  sch.wire([[x0, yS], [xR, yS]], 'muted');
  const pause = s.tPause > 0;
  const cls = s.tPause > (rtu ? tx.t15 : 1) * (1 + 1e-9) ? 'sch-fill-hl' : 'sch-block'; // frame broken by its pauses
  const chars = (t0: number, n: number, y: number, label: string) => {
    const w = (tx.tc + (pause ? s.tPause : 0)) * px;
    // draw single characters when they are wide enough to see, else one block
    if (w >= 6 && n <= 40) for (let i = 0; i < n; i++) field(sch, X(t0) + i * w, X(t0) + i * w + tx.tc * px, y, hF, '', cls);
    else field(sch, X(t0), X(t0) + (n * tx.tc + (n - 1) * (pause ? s.tPause : 0)) * px, y, hF, '', cls);
    const wTot = (n * tx.tc + (n - 1) * (pause ? s.tPause : 0)) * px;
    if (label) sch.text(Math.min(Math.max(X(t0) + wTot / 2, x0 + 70), xR - 70), y - hF / 2 - 4, label, 'sch-value');
  };
  chars(tReq0, tx.reqChars, yM, `request ${tx.reqChars} ${rtu ? 'B' : 'ch'} · ${si(tx.tReq, 's', 3)}`);
  chars(tRsp0, tx.respChars, yS, `reply ${tx.respChars} ${rtu ? 'B' : 'ch'} · ${si(tx.tRespFrame, 's', 3)}`);
  const nextW = Math.min((xR - X(tNext)) / Math.max(tx.tc * px, 1), 3);
  if (nextW >= 1) chars(tNext, Math.floor(nextW), yM, '');

  // silent intervals
  const yD = 126;
  const gapName = rtu && (s.tGap == null || s.tGap <= tx.t35) ? 't3.5' : 'gap';
  for (const t of [tReq0, tReq1, tRsp0, tRsp1, tNext]) guide(sch, X(t), yM - 16, yD + 6);
  if (rtu) span(sch, x0, X(tReq0), yD, X(tReq0) - x0 >= 18 ? 't3.5' : '', '', false);
  span(sch, X(tReq1), X(tRsp0), yD, X(tRsp0) - X(tReq1) > 60 ? `delay ${si(tx.delay, 's', 3)}` : X(tRsp0) - X(tReq1) > 22 ? 'delay' : '', '', false);
  span(sch, X(tRsp1), X(tNext), yD, X(tNext) - X(tRsp1) > 70 ? `${gapName} ${si(tx.gap, 's', 3)}` : X(tNext) - X(tRsp1) > 16 ? gapName : '', '', false);
  span(sch, X(tReq0), X(tNext), 156, `transaction ${si(tx.tTx, 's', 4)} · ×${s.nPoll} = ${si(tx.tTx * s.nPoll, 's', 4)}`, s.solveFor === 'tCycle' ? 'solved' : '', false);

  // one character, to scale with its own axis
  const f = modbusFrame(s.mode, s.parity);
  const bits = characterBits(f, rtu ? 0x03 : 0x33);
  const yHi = 196;
  const yLo = 216;
  const cx0 = x0;
  const bw = Math.min(24, (xR - cx0 - 96) / (bits.length + 2));
  sch.text(x0 - 8, (yHi + yLo) / 2 + 4, 'char', 'sch-label', 'end');
  wave(sch, cx0, bw, yHi, yLo, [1, ...bits.map((b) => b.level), 1]);
  bits.forEach((b, i) => sch.text(cx0 + (i + 1.5) * bw, yLo + 14, b.name, 'sch-hint'));
  sch.text(cx0 + (bits.length + 2) * bw + 6, yHi + 4, `${bits.length} bits`, 'sch-value', 'start');
  sch.text(cx0 + (bits.length + 2) * bw + 6, yLo + 4, `T_char ${si(tx.tc, 's', 3)}`, 'sch-value', 'start');
  if (rtu) sch.text(cx0 + (bits.length + 2) * bw + 6, yLo + 20, `t1.5 ${si(tx.t15, 's', 3)}`, 'sch-hint', 'start');
  return sch.svg();
}

const mod: CalcModule = {
  def,
  theory,
  diagram: { title: 'Diagram', draw: (s: ModbusState, r) => drawing(s, r) },
};

export default mod;
