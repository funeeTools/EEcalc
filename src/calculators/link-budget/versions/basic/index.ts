/** RF Link Budget, Basic version — page module: definition, theory and the link sketch. Imports only core/ and this folder. */

import type { CalcModule } from '@/core/calc/page';
import type { CalcReport } from '@/core/calc/types';
import { Schematic } from '@/core/schematic/schematic';
import { si } from '@/core/units';
import { type BasicLinkState, def } from './def';
import { C0, farField, fspl } from './model';
import { theory } from './theory';

const r1 = (x: number) => (Math.round(x * 10) / 10).toFixed(1).replace('-', '−');
const fmtD = (m: number) => (m >= 1e3 ? `${+(m / 1e3).toPrecision(5)} km` : si(m, 'm', 4));

/** Two antennas, the distance, the path loss, and with the budget on the levels at each end. */
function sketch(s: BasicLinkState, r: CalcReport): SVGSVGElement {
  const W = 440;
  const H = 260;
  const sch = new Schematic(W, H);
  const ok = r.ok;
  const sv = s.solveFor;
  const tone = (k: string) => (sv === k ? (ok ? 'solved' : 'hl') : '');
  const lam = C0 / s.f;
  const L = s.d > 0 && s.f > 0 ? fspl(s.d, s.f) : NaN;
  const xt = 70;
  const xr = 370;
  const y = 120;
  sch.antenna(xt, y, { size: 30 });
  sch.antenna(xr, y, { size: 30 });
  sch.text(W / 2, 22, `f = ${sv === 'f' && !ok ? '—' : si(s.f, 'Hz', 4)} · λ = ${sv === 'f' && !ok ? '—' : si(lam, 'm', 4)}`, `sch-value ${tone('f')}`.trim());
  sch.arrow([xt + 22, y - 30], [xr - 22, y - 30], { dashed: true });
  // analysis: the computed loss; a d or f solve: the target loss entered
  const shownL = sv === 'lfs' ? L : s.lfs;
  sch.text(W / 2, y - 42, `L_fs = ${Number.isFinite(shownL) ? `${r1(shownL)} dB` : '—'}`, `sch-label ${tone('lfs')}`.trim());
  sch.dim([xt, y + 18], [xr, y + 18], `d = ${sv === 'd' && !ok ? '—' : fmtD(s.d)}`, { off: -12, tone: tone('d') });
  // far-field line: red when the path is inside max(10 λ, 2D²/λ)
  const ff = Math.max(10 * lam, s.dAnt > 0 ? farField(s.dAnt, s.f) : 0);
  const inside = s.d < ff;
  sch.text(W / 2, y + 52, `far field from ${fmtD(ff)}${s.dAnt > 0 ? ' (2D²/λ or 10 λ)' : ' (10 λ)'}`, inside ? 'sch-value hl' : 'sch-hint');
  if (s.link) {
    const eirp = s.pt + s.gt;
    const pr = eirp - L - s.lo + s.gr;
    sch.text(xt, y + 76, `P_t ${r1(s.pt)} dBm`, 'sch-value');
    sch.text(xt, y + 92, `G_t ${r1(s.gt)} dBi`, 'sch-value');
    sch.text(xt, y + 108, `EIRP ${r1(eirp)} dBm`, 'sch-hint');
    sch.text(xr, y + 76, `G_r ${r1(s.gr)} dBi`, 'sch-value');
    sch.text(xr, y + 92, `P_r ${ok ? `${r1(pr)} dBm` : '—'}`, 'sch-label');
    sch.text(xr, y + 108, `sens. ${r1(s.pmin)} dBm`, 'sch-hint');
    const m = pr - s.pmin;
    sch.text(W / 2, y + 92, `L_o ${r1(s.lo)} dB`, 'sch-hint');
    sch.text(W / 2, y + 112, ok ? `margin ${r1(m)} dB (need ${r1(s.mReq)})` : 'no answer', `sch-label ${!ok || m < 0 ? 'hl' : m >= s.mReq ? 'solved' : ''}`.trim());
  }
  return sch.svg();
}

const mod: CalcModule = { def, theory, diagram: { title: 'Diagram', draw: (s: BasicLinkState, r) => sketch(s, r) } };

export default mod;
