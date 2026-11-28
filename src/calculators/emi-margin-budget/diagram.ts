/** Measurement-chain block diagram for the worst row of the budget, with the dB terms on each block. */

import type { CalcReport } from '@/core/calc/types';
import { Schematic } from '@/core/schematic/schematic';
import { si } from '@/core/units';
import { type BudgetState, type RowOut, activeRows } from './def';
import { CONDUCTED_STDS, DET_LABEL, TABLES } from './limits';

const sg = (v: number) => `${v >= 0 ? '+' : '−'}${Math.abs(v).toFixed(1)} dB`;
const n1 = (v: number) => (v < 0 ? `−${(-v).toFixed(1)}` : v.toFixed(1));

export function budgetDiagram(s: BudgetState, r: CalcReport): SVGSVGElement {
  const sch = new Schematic(460, 236);
  const rows = (r.details?.rows as RowOut[] | undefined) ?? [];
  const judged = rows.filter((o) => o.left != null);
  const worst = judged.length ? judged.reduce((a, b) => (b.left! < a.left! ? b : a)) : undefined;
  const k = worst?.i ?? 0;
  const list = activeRows(s);
  const row = list[Math.min(k, list.length - 1)];
  const rad = s.port === 'radiated';
  const rd = s.input === 'reading';
  const yB = 112;
  // EUT
  sch.block(12, yB - 26, 64, 52, { label: 'EUT', tone: 'muted' });
  if (rad) {
    // radiated: antenna at distance d, then cable → preamp → receiver
    const ax = 150;
    sch.antenna(ax, yB + 24, { size: 30 });
    sch.dim([76, 50], [ax, 50], `d = ${si(s.dist, 'm', 3)}`, { off: 8 });
    for (const j of [0, 1]) sch.shape('path', { d: `M ${92 + j * 12} ${yB - 14 - j * 6} Q ${100 + j * 12} ${yB} ${92 + j * 12} ${yB + 14 + j * 6}`, class: 'sch-line muted', fill: 'none' });
    sch.text(ax + 22, yB - 20, rd && row ? `AF ${sg(row.af)}/m` : 'AF', 'sch-value', 'start');
    sch.wire([[ax, yB + 24], [ax, 186], [222, 186]]);
    sch.text(186, 178, rd && row ? `CL ${sg(row.cable)}` : 'cable', 'sch-value');
    const a = sch.amp(250, 186, { size: 44 });
    sch.text(250, 152, rd && row ? `G ${sg(-row.preamp)}` : 'preamp', 'sch-value');
    sch.wire([a.out, [330, 186]]);
  } else {
    sch.wire([[76, yB], [104, yB]]);
    const an = TABLES[CONDUCTED_STDS[s.stdCond] ?? 'cispr32-b-cond']?.lisn === '5uH';
    sch.block(104, yB - 26, 70, 52, { label: an ? 'AN' : 'LISN', value: rd && row ? `VDF ${sg(row.vdf)}` : '' });
    sch.wire([[174, yB], [196, yB]]);
    sch.block(196, yB - 22, 64, 44, { label: 'Limiter', value: rd && row ? sg(row.atten) : '' });
    sch.wire([[260, yB], [260, 186], [272, 186]]);
    sch.text(254, 166, rd && row ? `CL ${sg(row.cable)}` : 'cable', 'sch-value', 'end');
    const a = sch.amp(294, 186, { size: 44 });
    sch.text(294, 152, rd && row ? `G ${sg(-row.preamp)}` : 'preamp', 'sch-value');
    sch.wire([a.out, [330, 186]]);
  }
  // receiver
  sch.block(330, 150, 118, 72, { label: 'Receiver', value: [rd && row ? `${row.read.toFixed(1)} dBµV` : 'predicted', DET_LABEL[s.readDet].toLowerCase()] });
  // budget lines (top right)
  if (r.ok && worst) {
    const unit = rad ? 'dBµV/m' : 'dBµV';
    const failing = (worst.raw ?? 0) < 0;
    const short = !failing && (worst.left ?? 0) < s.target;
    const t = failing ? 'hl' : short ? '' : 'solved';
    const x = 448;
    sch.text(x, 22, `worst row: ${si(worst.f, 'Hz', 4)}`, 'sch-value', 'end');
    sch.text(x, 40, `level ${worst.level.toFixed(1)} ${unit}${rad && Math.abs(worst.dc) > 1e-9 ? ` (at ${worst.dRef} m)` : ''}`, 'sch-label', 'end');
    sch.text(x, 56, `limit ${worst.limit!.toFixed(1)} ${unit} → margin ${n1(worst.raw!)} dB`, `sch-value ${failing ? 'hl' : ''}`.trim(), 'end');
    sch.text(x, 72, `− allowances ${(worst.raw! - worst.left!).toFixed(1)} dB → ${n1(worst.left!)} dB`, `sch-label ${t}`.trim(), 'end');
    sch.text(x, 88, `target ${s.target.toFixed(1)} dB`, 'sch-value', 'end');
  }
  return sch.svg();
}
