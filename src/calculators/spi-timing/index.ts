/**
 * SPI timing — page module with the timing diagram: CS, SCLK, MOSI and MISO (as seen at the master) for the first
 * bits of a frame in the chosen mode, launch and sample edges, the read-loop delay and the MISO setup margin.
 */

import type { CalcModule } from '@/core/calc/page';
import type { CalcReport } from '@/core/calc/types';
import { Schematic, type Pt } from '@/core/schematic/schematic';
import { si } from '@/core/units';
import { def, type SpiState } from './def';
import { theory } from './theory';

const X0 = 70;
const X1 = 450;
const fT = (t: number) => (t === 0 ? '0 ns' : si(t, 's', 3));

function diagram(s: SpiState, r: CalcReport): SVGSVGElement | null {
  const det = r.details as { T: number; d: number; mode: number; loopMax: number; loopMin: number; misoSetup: number; ts: number } | undefined;
  if (!r.ok || !det) return null;
  const { T, d } = det;
  const mode = s.mode;
  const cpol = mode >= 2 ? 1 : 0;
  const cpha = mode % 2;
  const lp = mode < 2 ? d : 1 - d; // leading → trailing phase
  const lead = Math.min(Math.max(s.tLead, 0.3 * T), 0.8 * T);
  const leadScaled = lead !== s.tLead;
  const t0 = -0.25 * T;
  const tEnd = lead + 2.9 * T;
  const px = (X1 - X0) / (tEnd - t0);
  const X = (t: number) => X0 + (t - t0) * px;
  const sch = new Schematic(460, 262);
  const solvedF = s.solveFor === 'f';

  // edges
  const leadE = [0, 1, 2, 3].map((n) => lead + n * T);
  const trailE = leadE.map((t) => t + lp * T);
  const launch = cpha === 0 ? [0, ...trailE] : leadE; // CPHA 0: first bit at CS
  const sample = cpha === 0 ? leadE : trailE;
  const mSample = s.sampling === 'half' ? sample : launch.slice(1);

  sch.text(X0, 14, `Mode ${mode}: CPOL ${cpol}, CPHA ${cpha} · launch on ${cpha === 0 ? (cpol ? '↑' : '↓') : cpol ? '↓' : '↑'}, sample on ${cpha === 0 ? (cpol ? '↓' : '↑') : cpol ? '↑' : '↓'} · T = ${fT(T)}`, `sch-caption ${solvedF ? 'solved' : ''}`.trim(), 'start');

  const rows = { cs: 44, sclk: 86, mosi: 130, miso: 176 };
  const A = 13;
  for (const [k, y] of Object.entries(rows)) sch.text(8, y + 4, k.toUpperCase(), 'sch-label', 'start');
  sch.text(8, rows.miso + 18, 'at master', 'sch-hint', 'start');

  // CS: high, falls at 0
  const yc = rows.cs;
  sch.wire([[X0, yc - A], [X(0), yc - A], [X(0), yc + A], [X1, yc + A]]);
  // SCLK
  const ys = rows.sclk;
  const lvl = (hi: boolean) => (hi ? ys - A : ys + A);
  let cur = cpol === 1;
  const pts: Pt[] = [[X0, lvl(cur)]];
  for (let n = 0; n < 4; n++)
    for (const te of [leadE[n], trailE[n]]) {
      if (te > tEnd) break;
      pts.push([X(te), lvl(cur)]);
      cur = !cur;
      pts.push([X(te), lvl(cur)]);
    }
  pts.push([X1, lvl(cur)]);
  sch.wire(pts, solvedF ? 'solved' : '');

  // data bus rows: transition windows [a, b] after each launch
  const bus = (y: number, wins: [number, number][], names: string[], tone = '') => {
    let x = X0;
    const segs: Pt[][] = [[], []];
    wins.forEach(([a, b], i) => {
      const xa = Math.min(X(a), X1);
      const xb = Math.min(X(b), X1);
      sch.wire([[x, y - A], [xa, y - A], [xb, y + A]], tone);
      sch.wire([[x, y + A], [xa, y + A], [xb, y - A]], tone);
      if (i > 0 && names[i - 1] && xa - x > 30) sch.text(x + 5, y + 4, names[i - 1], 'sch-value', 'start');
      x = xb;
    });
    if (x < X1) {
      sch.wire([[x, y - A], [X1, y - A]], tone);
      sch.wire([[x, y + A], [X1, y + A]], tone);
      if (X1 - x > 30) sch.text(x + 5, y + 4, names[wins.length - 1] ?? '', 'sch-value', 'start');
    }
    void segs;
  };
  const names = ['D7', 'D6', 'D5', 'D4'];
  bus(rows.mosi, launch.filter((t) => t < tEnd).map((t) => [t + s.tMoH, t + s.tMoV] as [number, number]), names);
  const misoWins = launch.filter((t) => t < tEnd).map((t) => [t + det.loopMin, t + det.loopMax] as [number, number]);
  bus(rows.miso, misoWins, names);

  // sample edges (master, MISO) and the slave's MOSI sample edges
  for (const t of sample) if (t < tEnd) sch.shape('line', { x1: X(t), y1: rows.sclk + A + 2, x2: X(t), y2: rows.mosi - A - 1, class: 'sch-dim', 'stroke-dasharray': '2 3' }, 'back');
  for (const t of mSample) if (t < tEnd) sch.shape('line', { x1: X(t), y1: rows.mosi + A + 6, x2: X(t), y2: rows.miso - A - 1, class: 'sch-dim', 'stroke-dasharray': '4 3' }, 'back');

  // the first full MISO bit: loop delay and setup margin
  const b = cpha === 0 ? 1 : 0;
  const L = launch[b];
  const S = mSample[b];
  if (S != null && S < tEnd) {
    const valid = L + det.loopMax;
    const suStart = S - s.tSuM;
    const ok = det.misoSetup >= 0;
    const yA = rows.miso + 30;
    sch.arrow([X(L), yA], [X(valid), yA], { tone: '' });
    sch.shape('line', { x1: X(L), y1: rows.sclk + A, x2: X(L), y2: yA + 4, class: 'sch-dim' }, 'back');
    const loopTxt = `t_loop ${fT(det.loopMax)}`;
    sch.text(X(L) - 4, yA + 4, loopTxt, 'sch-hint', 'end');
    const xa = X(Math.min(valid, suStart));
    const xb = X(Math.max(valid, suStart));
    sch.shape('rect', { x: xa, y: rows.miso - A - 7, width: Math.max(xb - xa, 1.5), height: 5, class: ok ? 'sch-fill-solved' : 'sch-fill-hl' });
    sch.shape('rect', { x: X(suStart), y: rows.miso + A + 2, width: Math.max(X(S) - X(suStart), 1), height: 4, class: 'sch-fill-hl', style: 'fill-opacity: .35' });
    const yM = rows.miso + 52;
    const mt = `setup margin ${fT(det.misoSetup)}${s.sampling === 'full' ? ' (delayed capture)' : ''}`;
    sch.text(Math.min(Math.max(X(S), X0 + 120), X1), yM, mt, `sch-label ${ok ? (s.solveFor === 'margin' ? '' : '') : 'hl'}`.trim(), 'end');
    sch.text(Math.min(Math.max(X(S), X0 + 120), X1), yM + 15, `t_su ${fT(s.tSuM)} before the sampling edge`, 'sch-hint', 'end');
  }
  if (leadScaled) sch.text(X(0) + 3, rows.cs - A - 4, 'CS lead not to scale', 'sch-hint', 'start');
  return sch.svg();
}

const mod: CalcModule = { def, theory, diagram: { title: 'Diagram', draw: (s: SpiState, r) => diagram(s, r) } };

export default mod;
