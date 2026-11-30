/**
 * I²S timing — page module with the timing diagram: one frame (WS and the data word in each slot for the chosen
 * format) above a zoom of four SCK cycles around the WS edge, with SD as seen at the receiver, its latching rising
 * edges and the setup and hold margins.
 */

import type { CalcModule } from '@/core/calc/page';
import type { CalcReport } from '@/core/calc/types';
import { Schematic, type Pt } from '@/core/schematic/schematic';
import { si } from '@/core/units';
import { def, type I2sState } from './def';
import { slotBitLabel } from './model';
import { theory } from './theory';

const X0 = 70;
const X1 = 450;
const A = 11;
const fT = (t: number) => (t === 0 ? '0 ns' : si(t, 's', 3));

function diagram(s: I2sState, r: CalcReport): SVGSVGElement | null {
  const det = r.details as { T: number; sck: number; d: number; ch: number; setup: number; hold: number; arrive: number; cTx: number; cRx: number; sd: number; htr: number; msb: number } | undefined;
  if (!r.ok || !det) return null;
  const { T, d, ch } = det;
  const sch = new Schematic(460, 314);
  const solved = s.solveFor === 'fs';

  // ── frame view
  sch.text(X0, 14, `${s.format === 'tdm' ? 'TDM' : s.format === 'i2s' ? 'I²S' : s.format === 'lj' ? 'Left-justified' : 'Right-justified'} frame: ${ch} × ${s.slot} SCK = 1/f_s = ${fT(1 / s.fs)}`, `sch-caption ${solved ? 'solved' : ''}`.trim(), 'start');
  const yW = 48;
  const yD = 80;
  sch.text(8, yW + 4, 'WS', 'sch-label', 'start');
  sch.text(8, yD + 4, 'SD', 'sch-label', 'start');
  const slotW = (X1 - X0) / ch;
  const bitW = slotW / s.slot;
  // WS: I²S/LJ/RJ toggle per channel (low = left in I²S); TDM: one-SCK frame-sync pulse
  if (s.format === 'tdm') sch.wire([[X0, yW + A], [X0, yW - A], [X0 + Math.max(bitW, 3), yW - A], [X0 + Math.max(bitW, 3), yW + A], [X1, yW + A]]);
  else sch.wire([[X0, yW + A], [X0 + slotW, yW + A], [X0 + slotW, yW - A], [X1, yW - A]]);
  for (let c = 0; c < ch; c++) {
    const xs = X0 + c * slotW;
    const a = xs + det.msb * bitW;
    const b = Math.min(a + s.word * bitW, X0 + (c + 1) * slotW);
    sch.shape('rect', { x: a, y: yD - A, width: Math.max(b - a, 1), height: 2 * A, class: 'sch-block' });
    if (c > 0) sch.shape('line', { x1: xs, y1: yW - A - 4, x2: xs, y2: yD + A + 4, class: 'sch-dim', 'stroke-dasharray': '3 3' }, 'back');
    if (ch <= 8 && slotW > 34) sch.text(xs + slotW / 2, yD + A + 14, s.format === 'tdm' ? `slot ${c}` : c === 0 ? 'left' : 'right', 'sch-hint', 'middle');
  }
  sch.text(X0 + det.msb * bitW, yW - A - 5, det.msb === 0 ? 'MSB at the WS edge' : `MSB ${det.msb} SCK after WS`, 'sch-hint', 'start');

  // ── zoom: 4 SCK cycles, receiver latches on rising edges R0…R3 (WS changes in the cycle before R0)
  const y0 = 142;
  const t0 = -1.35 * T;
  const tEnd = 2.85 * T;
  const px = (X1 - X0) / (tEnd - t0);
  const X = (t: number) => Math.min(Math.max(X0 + (t - t0) * px, X0), X1);
  sch.text(X0, y0 - 14, `At the receiver: SCK period T = ${fT(T)} (${si(det.sck, 'Hz', 4)}), latched on ↑`, 'sch-caption', 'start');
  const rows = { SCK: y0 + 14, WS: y0 + 58, SD: y0 + 102 };
  for (const [k, y] of Object.entries(rows)) sch.text(8, y + 4, k, 'sch-label', 'start');
  const pts: Pt[] = [[X0, rows.SCK + A]];
  for (let k = -1; k <= 3; k++) {
    const rise = k * T;
    const fall = rise + d * T;
    if (rise >= t0) pts.push([X(rise), rows.SCK + A], [X(rise), rows.SCK - A]);
    else pts[0] = [X0, rows.SCK - A];
    if (fall <= tEnd && fall >= t0) pts.push([X(fall), rows.SCK - A], [X(fall), rows.SCK + A]);
  }
  pts.push([X1, pts[pts.length - 1][1]]);
  sch.wire(pts, solved ? 'solved' : '');
  for (let k = 0; k <= 2; k++) sch.shape('line', { x1: X(k * T), y1: rows.SCK + A, x2: X(k * T), y2: rows.SD - A - 1, class: 'sch-dim', 'stroke-dasharray': '2 3' }, 'back');

  // SD (and WS) change in a window after each receiver rising edge: [htr arrival, t_dtr arrival]
  const hs = det.cTx + det.htr + det.sd - det.cRx;
  const win = (k: number): [number, number] => [k * T + hs, k * T + det.arrive];
  const bus = (y: number, ks: number[], names: string[]) => {
    let x = X0;
    ks.forEach((k, i) => {
      const [a, b] = win(k);
      const xa = Math.max(Math.min(X(a), X1), X0);
      const xb = Math.max(Math.min(X(b), X1), X0);
      sch.wire([[x, y - A], [xa, y - A], [xb, y + A]]);
      sch.wire([[x, y + A], [xa, y + A], [xb, y - A]]);
      if (i > 0 && xa - x > 26) sch.text(x + 4, y + 4, names[i - 1], 'sch-value', 'start');
      x = xb;
    });
    sch.wire([[x, y - A], [X1, y - A]]);
    sch.wire([[x, y + A], [X1, y + A]]);
    if (X1 - x > 26) sch.text(x + 4, y + 4, names[ks.length - 1], 'sch-value', 'start');
  };
  // WS: one change, in the cycle before R0
  const [wa, wb] = win(-1);
  if (s.format === 'tdm') {
    // frame sync: a one-SCK pulse, high from window −1 to window 0
    const [fa, fb] = win(0);
    sch.wire([[X0, rows.WS + A], [X(wa), rows.WS + A], [X(wb), rows.WS - A], [X(fa), rows.WS - A], [X(fb), rows.WS + A], [X1, rows.WS + A]]);
    if (X(fb) + 70 < X1) sch.text(X(fb) + 6, rows.WS + 4, 'frame sync', 'sch-value', 'start');
  } else {
    sch.wire([[X0, rows.WS + A], [X(wa), rows.WS + A], [X(wb), rows.WS - A], [X1, rows.WS - A]]);
    sch.wire([[X0, rows.WS - A], [X(wa), rows.WS - A], [X(wb), rows.WS + A], [X1, rows.WS + A]]);
    if (X(wa) - X0 > 30) sch.text(X0 + 4, rows.WS + 4, 'left', 'sch-value', 'start');
    if (X1 - X(wb) > 40) sch.text(X(wb) + 4, rows.WS + 4, 'right', 'sch-value', 'start');
  }
  const lab = (j: number) => slotBitLabel(s.format, s.slot, s.word, j);


  // bit latched at R_j was launched in window j − 1
  bus(rows.SD, [-2, -1, 0, 1, 2], [-1, 0, 1, 2, 3].map(lab));

  // margins around R1
  const R1 = T;
  const ok = det.setup >= 0;
  const xs1 = X(Math.min(det.arrive, R1 - s.tSu));
  const xs2 = X(Math.max(det.arrive, R1 - s.tSu));
  const yM = rows.SD - A - 7;
  sch.shape('rect', { x: xs1, y: yM, width: Math.max(xs2 - xs1, 1.5), height: 5, class: ok ? 'sch-fill-solved' : 'sch-fill-hl' });
  const h1 = X(R1 + Math.min(s.tH, hs));
  const h2 = X(R1 + Math.max(s.tH, hs));
  sch.shape('rect', { x: h1, y: rows.SD + A + 3, width: Math.max(h2 - h1, 1.5), height: 5, class: det.hold >= 0 ? 'sch-fill-solved' : 'sch-fill-hl' });
  const yL = rows.SD + A + 26;
  sch.text(X1, yL, `setup margin ${fT(det.setup)} · hold margin ${fT(det.hold)}`, `sch-label ${ok && det.hold >= 0 ? '' : 'hl'}`.trim(), 'end');
  sch.text(X1, yL + 15, `SD valid ${fT(det.arrive)} after ↑, t_su ${fT(s.tSu)}, t_h ${fT(s.tH)}`, 'sch-hint', 'end');
  return sch.svg();
}

const mod: CalcModule = { def, theory, diagram: { title: 'Diagram', draw: (s: I2sState, r) => diagram(s, r) } };

export default mod;
