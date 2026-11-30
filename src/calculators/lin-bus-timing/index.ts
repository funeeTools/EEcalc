/** LIN Bus Timing — page module: definition + theory + a frame and schedule-slot timing diagram. */

import type { CalcModule } from '@/core/calc/page';
import type { CalcReport } from '@/core/calc/types';
import { Schematic } from '@/core/schematic/schematic';
import { si } from '@/core/units';
import { characterBits } from '../uart-baud-rate/frame';
import { field, guide, span, wave } from '../uart-baud-rate/wave';
import { type LinState, def } from './def';
import { frameTimes, protectedId } from './model';
import { theory } from './theory';

const W = 460;
const H = 276;
const byteBits = (v: number) => characterBits({ data: 8, parity: 'none', stop: 1 }, v).map((b) => b.level);

function drawing(s: LinState, r: CalcReport): SVGSVGElement {
  const sch = new Schematic(W, H);
  const n = Math.min(8, Math.max(1, Math.round(s.nData) || 1));
  const rate = r.ok && Number.isFinite(s.rate) && s.rate > 0 ? s.rate : 19200;
  const tf = frameTimes(rate, n);
  const jitter = Number.isFinite(s.jitter) && s.jitter >= 0 ? s.jitter : 0;
  const sched = r.ok ? (r.details as { sched?: number }).sched : undefined;
  const slot = sched ?? (Number.isFinite(s.slot) && s.slot > 0 ? s.slot : tf.frameMax + jitter);
  const need = tf.frameMax + jitter;
  const fits = slot > need * (1 - 1e-9);
  const x0 = 14;
  const xR = W - 14;
  // one time axis for the frame rows; the slot row is compressed when the slot is much longer
  // a jitter much longer than the frame is drawn shortened, so the frame keeps its width
  const jd = Math.min(jitter, 0.3 * tf.frameMax);
  const needD = tf.frameMax + jd;
  const span1 = Math.max(needD, Math.min(slot - (jitter - jd), 1.5 * needD));
  const px = (xR - x0) / span1; // px per second
  const xt = (t: number) => x0 + t * px;
  const bitW = tf.tBit * px;
  const fid = Math.min(63, Math.max(0, Math.round(s.fid) || 0));
  const pid = protectedId(fid);
  const solved = (k: string) => (s.solveFor === k ? 'solved' : '');

  sch.text(x0, 14, `${si(rate, 'bit/s', 4)} · ${n} data byte${n > 1 ? 's' : ''} · ID 0x${fid.toString(16).toUpperCase()} → PID 0x${pid.toString(16).toUpperCase().padStart(2, '0')}`, `sch-hint ${solved('rate')}`.trim(), 'start');

  // ── row 1: the bus waveform (recessive high), nominal timing
  const yHi = 34;
  const yLo = 58;
  const tJ = jd; // header starts after the (drawn) jitter
  const xs = xt(tJ);
  sch.wire([[x0, yHi], [xs, yHi]]);
  const levels = [...Array(13).fill(0), 1, ...byteBits(0x55), ...byteBits(pid)];
  wave(sch, xs, bitW, yHi, yLo, levels);
  const xResp = xs + 34 * bitW;
  const yMid = (yHi + yLo) / 2;
  for (let i = 0; i <= n; i++) field(sch, xResp + i * 10 * bitW, xResp + (i + 1) * 10 * bitW, yMid, yLo - yHi, bitW * 10 > 18 ? (i < n ? `D${i + 1}` : 'CS') : '');
  sch.wire([[xResp + (n + 1) * 10 * bitW, yHi], [xt(tJ + tf.frameMax), yHi]]);
  // field names under the waveform
  const lab = (a: number, b: number, t: string) => sch.text(xs + ((a + b) / 2) * bitW, yLo + 13, t, 'sch-hint');
  if (13 * bitW > 26) lab(0, 13, 'break');
  if (10 * bitW > 21) lab(14, 24, 'sync');
  if (10 * bitW > 22) lab(24, 34, 'PID');
  // slave break detection threshold (11 bits)
  sch.shape('line', { x1: xs + 11 * bitW, y1: yLo + 2, x2: xs + 11 * bitW, y2: yLo - 8, class: 'sch-dim' });
  for (const b of [13, 14, 24]) guide(sch, xs + b * bitW, yHi - 6, yLo + 4);
  for (const b of [0, 34]) guide(sch, xs + b * bitW, yHi - 6, 126);

  // ── row 2: header and response, nominal and maximum
  const y2 = 100;
  span(sch, xs, xs + 34 * bitW, y2, 34 * bitW > 84 ? `header ${si(tf.headerNom, 's', 3)}` : si(tf.headerNom, 's', 3));
  span(sch, xResp, xResp + 10 * (n + 1) * bitW, y2, 10 * (n + 1) * bitW > 104 ? `response ${si(tf.responseNom, 's', 3)}` : si(tf.responseNom, 's', 3));
  const y3 = 124;
  sch.shape('rect', { x: xs, y: y3 - 7, width: tf.headerMax * px, height: 14, class: 'xs-cool' });
  sch.shape('rect', { x: xs + tf.headerMax * px, y: y3 - 7, width: tf.responseMax * px, height: 14, class: 'xs-cool' });
  sch.shape('line', { x1: xs + tf.headerMax * px, y1: y3 - 7, x2: xs + tf.headerMax * px, y2: y3 + 7, class: 'sch-dim' });
  sch.text(xs + 4, y3 + 4, `×1.4 ${si(tf.headerMax, 's', 3)}`, 'sch-value sch-halo', 'start');
  sch.text(xs + tf.headerMax * px + 4, y3 + 4, `×1.4 response ${si(tf.responseMax, 's', 3)}`, 'sch-value sch-halo', 'start');

  // ── row 3: the schedule slot
  const y4 = 166;
  const compressed = slot - (jitter - jd) > span1 * (1 + 1e-9) || jd < jitter;
  const xSlotEnd = compressed ? xR : xt(slot - (jitter - jd));
  sch.shape('rect', { x: x0, y: y4 - 9, width: Math.max(xt(tJ) - x0, 1), height: 18, class: 'xs-air' });
  sch.shape('rect', { x: xt(tJ), y: y4 - 9, width: tf.frameMax * px, height: 18, class: fits ? 'sch-block' : 'sch-fill-hl' });
  sch.text(xt(tJ) + (tf.frameMax * px) / 2, y4 + 4, `T_frame,max ${si(tf.frameMax, 's', 3)}`, 'sch-value sch-halo', 'middle');
  if (jd * px > 40) sch.text(x0 + (jd * px) / 2, y4 + 4, 'jitter', `sch-hint sch-halo ${solved('jitter')}`.trim());
  if (compressed) sch.text(xR - 4, y4 - 13, '≈ not to scale', 'sch-hint', 'end');
  const slotLabel = s.solveFor === 'slot' && r.ok ? `T_slot ≥ ${si(s.slot, 's', 3)} → ${si(slot, 's', 3)} (${Math.round(slot / s.tBase)} × ${si(s.tBase, 's', 3)})` : `T_slot ${si(slot, 's', 3)}`;
  span(sch, x0, xSlotEnd, y4 + 24, slotLabel, fits ? solved('slot') : 'hl', false);
  if (!fits) guide(sch, xSlotEnd, y4 - 14, y4 + 14);
  sch.text(x0, y4 - 16, `jitter ${si(jitter, 's', 3)}`, `sch-hint ${solved('jitter')}`.trim(), 'start');
  // status of the parts of the page the timing rows do not show: the bus RC and the node clocks
  const d = r.ok ? (r.details as { bus: { tau: number; cBus: number }; busOk: boolean; tolOk: boolean; len: number; n: number; tolM: number; tolS: number; tolU: number; sync: boolean; brk: { low: number; high: number }; mismatch: number; winMin: number }) : null;
  if (d) {
    const pc = (x: number) => `±${+(x * 100).toPrecision(3)} %`;
    sch.text(x0, 226, `Bus: τ ${si(d.bus.tau, 's', 3)} (1–5 µs) · C_BUS ${si(d.bus.cBus, 'F', 3)} (1–10 nF) · ${+d.len.toPrecision(3)} m, ${d.n + 1} nodes`, d.busOk ? 'sch-value' : 'sch-value hl', 'start');
    const why: string[] = [];
    if (d.tolM >= 0.005) why.push(`master ${pc(d.tolM)} ≥ 0.5 %`);
    if (d.sync && d.tolU >= 0.14) why.push(`unsynced ${pc(d.tolU)} ≥ 14 %`);
    else if (d.sync && (-d.tolU < d.brk.low || d.tolU >= d.brk.high)) why.push('break detection');
    if (d.tolS >= (d.sync ? 0.02 : 0.015)) why.push(`slave ${pc(d.tolS)} ≥ ${d.sync ? 2 : 1.5} %`);
    if (d.mismatch >= d.winMin) why.push('byte sampling');
    if (!why.length && !d.tolOk) why.push('slave to slave ≥ 2 %');
    sch.text(x0, 244, d.tolOk ? `Clocks: master ${pc(d.tolM)} · slave ${pc(d.tolS)}${d.sync ? ' after sync' : ''} · OK` : `Clocks fail: ${why.join(', ')}`, d.tolOk ? 'sch-value' : 'sch-value hl', 'start');
  }
  sch.text(x0, H - 10, 'Tick: slave break detection at 11 bits. Recessive = high.', 'sch-hint', 'start');
  return sch.svg();
}

const mod: CalcModule = {
  def,
  theory,
  diagram: { title: 'Diagram', draw: (s: LinState, r) => drawing(s, r) },
};

export default mod;
