/** Directional Coupler — page module: definition + theory + the coupler with its ports. */

import type { CalcModule } from '@/core/calc/page';
import type { CalcReport } from '@/core/calc/types';
import { Schematic } from '@/core/schematic/schematic';
import { si } from '@/core/units';
import { tline, vtline } from '../wilkinson-power-divider/tline';
import { type CouplerState, def } from './def';
import { theory } from './theory';

const val = (r: CalcReport, k: string) => r.results.find((x) => x.key === k);
const dbTxt = (r: CalcReport, k: string) => {
  const it = val(r, k);
  return it && typeof it.value === 'number' ? (it.value > 150 ? '< −150 dB' : `${(k === 'iso' ? -it.value : it.value).toFixed(2).replace('-', '−')} dB`) : '';
};

/** Coupled-line coupler: two strips, port leads bent away at the ends (as laid out). */
function coupledDrawing(s: CouplerState, r: CalcReport): SVGSVGElement {
  const sch = new Schematic(460, 270);
  const ok = r.ok;
  const x0 = 120;
  const x1 = 340;
  const yA = 112; // strip A centre
  const yB = 148; // strip B centre
  const hS = 18;
  const tone = s.solveFor === 'ws' ? (ok ? 'solved' : 'hl') : '';
  // strips
  sch.shape('rect', { x: x0, y: yA - hS / 2, width: x1 - x0, height: hS, rx: 2, class: 'sch-body', fill: 'var(--sch-fill)' });
  sch.shape('rect', { x: x0, y: yB - hS / 2, width: x1 - x0, height: hS, rx: 2, class: 'sch-body', fill: 'var(--sch-fill)' });
  // port leads
  const lead = (x: number, y: number, dx: number, dy: number) => sch.wire([[x, y], [x + dx, y + dy], [x + dx + (dx > 0 ? 50 : -50), y + dy]]);
  lead(x0, yA, -40, -40);
  lead(x0, yB, -40, 40);
  lead(x1, yA, 40, -40);
  lead(x1, yB, 40, 40);
  const pA = [x0 - 90, yA - 40] as const;
  const pB = [x0 - 90, yB + 40] as const;
  const pC = [x1 + 90, yA - 40] as const;
  const pD = [x1 + 90, yB + 40] as const;
  for (const p of [pA, pB, pC, pD]) sch.terminal(p[0], p[1]);
  sch.text(pA[0] + 4, pA[1] - 12, '1 input', 'sch-caption', 'start');
  sch.text(pB[0] + 4, pB[1] + 20, '3 coupled', 'sch-caption', 'start');
  sch.text(pC[0] - 4, pC[1] - 12, '2 through', 'sch-caption', 'end');
  sch.text(pD[0] - 4, pD[1] + 20, '4 isolated', 'sch-caption', 'end');
  if (ok) {
    sch.text(pB[0] + 4, pB[1] + 34, dbTxt(r, 'cAct'), 'sch-value', 'start');
    sch.text(pC[0] - 4, pC[1] - 26, dbTxt(r, 'thru'), 'sch-value', 'end');
    sch.text(pD[0] - 4, pD[1] + 34, dbTxt(r, 'iso'), 'sch-value', 'end');
  }
  // dimensions: length above, gap at the right end, width at the left
  const len = val(r, 'len');
  sch.dim([x0, yA - hS / 2 - 14], [x1, yA - hS / 2 - 14], `ℓ = λ/4 = ${ok && len ? len.display : '—'}`);
  sch.dim([x0 + 30, yA + hS / 2], [x0 + 30, yB - hS / 2], '', { tone });
  sch.text(x0 + 38, (yA + yB) / 2 + 4, `S = ${ok || s.solveFor !== 'ws' ? si(s.s, 'm', 3) : '—'}`, `sch-label ${tone}`.trim(), 'start');
  sch.text((x0 + x1) / 2 + 30, yA + 4, `W = ${ok || s.solveFor !== 'ws' ? si(s.w, 'm', 3) : '—'} each`, `sch-value sch-halo ${tone}`.trim());
  const ze = val(r, 'ze');
  const zo = val(r, 'zo');
  const cTone = s.solveFor === 'c' ? (ok ? 'solved' : 'hl') : '';
  sch.text(16, 236, `C = ${ok || s.solveFor !== 'c' ? `${s.c.toFixed(2)} dB` : '—'}`, `sch-caption ${cTone}`.trim(), 'start');
  if (ok && ze && zo) sch.text(16, 252, `Z₀ₑ ${ze.display} · Z₀ₒ ${zo.display} · ports ${si(s.z0, 'Ω', 3)}`, 'sch-value', 'start');
  sch.text(16, 22, `Coupled-line coupler, ${s.structure === 'ms' ? 'microstrip' : 'stripline'} (top view)`, 'sch-caption', 'start');
  return sch.svg();
}

/** Branch-line hybrid: a square of four λ/4 lines. */
function branchDrawing(s: CouplerState, r: CalcReport): SVGSVGElement {
  const sch = new Schematic(460, 290);
  const xl = 140;
  const xr = 320;
  const yt = 84;
  const yb = 226;
  const za = val(r, 'za');
  const zb = val(r, 'zb');
  const wa = val(r, 'wa');
  const wb = val(r, 'wb');
  const v = (it: ReturnType<typeof val>) => it?.display ?? '—';
  const hlA = !!wa && wa.value == null;
  const hlB = !!wb && wb.value == null;
  tline(sch, xl + 10, xr - 10, yt, `Z_a ${v(za)}`, [`W_a ${v(wa)}`], { tone: hlA ? 'hl' : 'solved' });
  tline(sch, xl + 10, xr - 10, yb, `Z_a ${v(za)}`, [`W_a ${v(wa)}`], { tone: hlA ? 'hl' : 'solved' });
  vtline(sch, xl, yt + 10, yb - 10, `Z_b`, [v(zb), `W_b ${v(wb)}`], { left: true, tone: hlB ? 'hl' : 'solved' });
  vtline(sch, xr, yt + 10, yb - 10, `Z_b`, [v(zb), `W_b ${v(wb)}`], { left: false, tone: hlB ? 'hl' : 'solved' });
  sch.wire([[xl, yt], [xl + 10, yt]]).wire([[xr - 10, yt], [xr, yt]]).wire([[xl, yb], [xl + 10, yb]]).wire([[xr - 10, yb], [xr, yb]]);
  sch.wire([[xl, yt], [xl, yt + 10]]).wire([[xl, yb - 10], [xl, yb]]).wire([[xr, yt], [xr, yt + 10]]).wire([[xr, yb - 10], [xr, yb]]);
  for (const [x, y] of [[xl, yt], [xr, yt], [xl, yb], [xr, yb]]) sch.dot(x, y);
  sch.wire([[40, yt], [xl, yt]]).wire([[40, yb], [xl, yb]]).wire([[xr, yt], [420, yt]]).wire([[xr, yb], [420, yb]]);
  sch.terminal(40, yt).terminal(40, yb).terminal(420, yt).terminal(420, yb);
  sch.text(44, yt - 12, '1 input', 'sch-caption', 'start');
  sch.text(44, yb + 20, '4 isolated', 'sch-caption', 'start');
  sch.text(416, yt - 12, '2 through', 'sch-caption', 'end');
  sch.text(416, yb + 20, '3 coupled', 'sch-caption', 'end');
  const t = val(r, 'thru');
  const c = val(r, 'cAct');
  if (t) sch.text(416, yt - 28, `${t.display.replace('-', '−')} ∠${(t.note ?? '').replace('-', '−')}`, 'sch-value', 'end');
  if (c) sch.text(416, yb + 34, `${c.display.replace('-', '−')} ∠${(c.note ?? '').replace('-', '−')}`, 'sch-value', 'end');
  sch.text(16, 22, `Branch-line hybrid, all arms λ/4 at ${si(s.f0, 'Hz')}`, 'sch-caption', 'start');
  sch.text(16, 282, `C = ${s.c.toFixed(2)} dB · ports ${si(s.z0, 'Ω', 3)} · ${s.structure === 'ms' ? 'microstrip' : 'stripline'}`, 'sch-value', 'start');
  return sch.svg();
}

const mod: CalcModule = {
  def,
  theory,
  diagram: { title: 'Circuit', draw: (s: CouplerState, r: CalcReport) => (s.type === 'branch' ? branchDrawing(s, r) : coupledDrawing(s, r)) },
};

export default mod;
