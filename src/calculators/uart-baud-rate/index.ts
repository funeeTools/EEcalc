/** UART Baud Rate — page module: definition + theory + one character with the receiver's drifting sample points. */

import type { CalcModule } from '@/core/calc/page';
import type { CalcReport } from '@/core/calc/types';
import { Schematic } from '@/core/schematic/schematic';
import { si } from '@/core/units';
import { type UartState, def } from './def';
import { characterBits, dataParityBits, receiverTolerance, sampling } from './frame';
import { GEN } from './model';
import { guide, span, wave } from './wave';
import { theory } from './theory';

const W = 460;
const H = 236;

function drawing(s: UartState, r: CalcReport): SVGSVGElement {
  const sch = new Schematic(W, H);
  const g = GEN[s.gen] ?? GEN.stm16;
  const data = Math.min(9, Math.max(5, Math.round(s.data) || 8));
  const frame = { data, parity: s.parity, stop: [1, 1.5, 2].includes(s.stop) ? s.stop : 1 };
  const bits = characterBits(frame, 0x55);
  const nCells = bits.length;
  const x0 = 26;
  const xEnd = W - 24;
  // a half stop bit is drawn as half a cell
  const cellW = (xEnd - x0) / (nCells - (frame.stop === 1.5 ? 0.5 : 0) + 1);
  const xs = (i: number) => x0 + cellW * (0.5 + i); // half a cell of idle before the start bit
  const yHi = 46;
  const yLo = 76;
  const det = r.ok ? (r.details as { worstR: number; stopOffset: number; smp: { s: number; sf: number; sm: number } | null; tol: { rSlow: number; rFast: number }; bud: { ok: boolean } }) : null;
  const ok = det ? det.bud.ok : true;
  const ratio = det ? det.worstR : 1;
  const D = dataParityBits(frame);
  const stopIdx = D + 1;

  // stop bit cell (the bit the receiver window is about)
  sch.shape('rect', { x: xs(stopIdx), y: yHi - 8, width: cellW, height: yLo - yHi + 16, class: ok ? 'sch-fill-solved' : 'sch-fill-hl', 'fill-opacity': 0.6 }, 'back');
  for (let i = 0; i <= nCells; i++) {
    const half = frame.stop === 1.5 && i === nCells;
    guide(sch, xs(i - (half ? 0.5 : 0)), yHi - 22, 126);
  }
  // waveform: idle, the character, idle
  const levels = [1, ...bits.map((b) => b.level)];
  wave(sch, x0, cellW / 2, yHi, yLo, [1], '');
  const xsW = xs(0);
  wave(sch, xsW, cellW, yHi, yLo, levels.slice(1), '');
  const xLast = xs(nCells - (frame.stop === 1.5 ? 0.5 : 0));
  sch.wire([[xLast, yHi], [xEnd, yHi]]);
  bits.forEach((b, i) => {
    const half = frame.stop === 1.5 && i === nCells - 1;
    sch.text(xs(i) + (half ? cellW / 4 : cellW / 2), yHi - 12, b.name, 'sch-hint');
  });
  sch.text(x0, 14, `${data}${s.parity === 'none' ? 'N' : s.parity === 'even' ? 'E' : 'O'}${frame.stop} character, 0x55 sent LSB first`, 'sch-hint', 'start');

  // receiver sample points at the worst-case ratio (stream rate / receiver rate), the same quantity the
  // verdict uses: the deciding stop-bit sample sits exactly on the stop-bit edge (±0.5 bit) at the limit
  const S = g.os;
  const smp = det?.smp ?? null;
  const off = det ? det.stopOffset : 0;
  const ySm = 112;
  const fast = ratio >= 1;
  sch.text(x0, ySm + 28, `Receiver samples, ${S}× · stream ${fast ? 'fast' : 'slow'} by ${Math.abs((ratio - 1) * 100).toFixed(2)} %`, 'sch-hint', 'start');
  for (let k = 0; k <= stopIdx; k++) {
    const isStop = k === stopIdx;
    const bad = isStop && Math.abs(off) > 0.5;
    let tDec: number;
    if (smp) {
      // fast: middle sample S_M one tick late; slow: first sample S_F with no detection delay (AVR model)
      tDec = ((k * S + (fast ? smp.sm : smp.sf - 1)) / S) * ratio;
      const tA = ((k * S + smp.sf - 1) / S) * ratio;
      const tB = ((k * S + smp.sf + (smp.sf === smp.sm ? 0 : 2)) / S) * ratio;
      if (tB > tA) sch.shape('rect', { x: xs(0) + tA * cellW, y: ySm - 4, width: Math.max((tB - tA) * cellW, 1.5), height: 8, class: bad ? 'sch-fill-hl' : 'sch-fill-solved' });
    } else {
      // vendor-table receiver: no sample positions published, so the drift grows linearly to the stop-bit offset
      tDec = k + 0.5 + (off * (k + 0.5)) / (stopIdx + 0.5);
      sch.shape('rect', { x: xs(0) + tDec * cellW - 2, y: ySm - 4, width: 4, height: 8, class: bad ? 'sch-fill-hl' : 'sch-fill-solved' });
    }
    const x = xs(0) + tDec * cellW;
    sch.arrow([x, ySm - 6], [x, yLo + 2], { tone: bad ? 'hl' : isStop ? 'solved' : '', head: 5 });
    // ideal centre for comparison
    sch.shape('line', { x1: xs(k) + cellW / 2, y1: ySm + 6, x2: xs(k) + cellW / 2, y2: ySm + 12, class: 'sch-dim' });
  }
  const xStopC = xs(stopIdx) + cellW / 2;
  sch.text(xStopC, ySm + 26, `${off >= 0 ? '+' : '−'}${Math.abs(off).toFixed(2)} bit`, Math.abs(off) <= 0.5 ? 'sch-value solved' : 'sch-value hl', 'middle');

  // time spans
  const actual = r.ok ? (r.results.find((x) => x.key === 'actual' || x.key === 'baud')?.value as number) : s.baud;
  const tBit = actual > 0 ? 1 / actual : NaN;
  const nb = nCells - (frame.stop === 1.5 ? 0.5 : 0);
  span(sch, xs(0), xs(1), 168, Number.isFinite(tBit) ? `T_bit ${si(tBit, 's', 3)}` : 'T_bit');
  span(sch, xs(0), xs(nb), 200, Number.isFinite(tBit) ? `T_char = ${nb} bits = ${si(nb * tBit, 's', 3)}` : 'T_char');
  const tol = det?.tol ?? receiverTolerance(D, sampling(S, s.vote !== 'single'));
  sch.text(xEnd, H - 8, `receiver window −${((1 - tol.rSlow) * 100).toFixed(2)} … +${((tol.rFast - 1) * 100).toFixed(2)} %`, 'sch-hint', 'end');
  return sch.svg();
}

const mod: CalcModule = {
  def,
  theory,
  diagram: { title: 'Diagram', draw: (s: UartState, r) => drawing(s, r) },
};

export default mod;
