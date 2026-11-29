/** Q factor — drawing: the lossy part (series model ≡ parallel model), or a resonator between two ports. */

import type { CalcReport } from '@/core/calc/types';
import { Schematic } from '@/core/schematic/schematic';
import { si } from '@/core/units';
import type { QState } from './def';

const fin = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const fq = (q: number) => (!fin(q) ? '—' : q >= 1e5 ? q.toExponential(2) : q >= 100 ? q.toFixed(0) : q.toPrecision(3));

export function qDiagram(s: QState, r: CalcReport): SVGSVGElement {
  return s.mode === 'res' ? resonatorDiagram(s, r) : partDiagram(s, r);
}

function partDiagram(s: QState, r: CalcReport): SVGSVGElement {
  const sch = new Schematic(440, 252);
  const d = (r.ok ? r.details : undefined) as { q?: number; esr?: number; rp?: number; xp?: number } | undefined;
  const isCap = s.kind === 'C';
  const sv = s.solveFor;
  const bad = !r.ok;
  const tone = (k: string) => (sv === k ? (bad ? 'hl' : 'solved') : '');
  const val = isCap ? s.c : s.l;
  const vKey = isCap ? 'c' : 'l';
  const vTxt = sv === vKey && bad ? '—' : si(val, isCap ? 'F' : 'H', 4);
  const esr = d?.esr ?? (isCap && s.lossForm === 'df' ? NaN : s.esr);
  const esrTxt = (sv === 'esr' || sv === 'df') && bad ? '—' : fin(esr) ? si(esr, 'Ω', 3) : '—';
  const y = 112;
  // ── series model
  sch.text(30, 22, 'Series model (datasheet)', 'sch-caption', 'start');
  sch.terminal(30, y);
  const part = (a: [number, number], b: [number, number], o: { label: string; value: string; tone?: string }) => (isCap ? sch.capacitor(a, b, o) : sch.inductor(a, b, o));
  part([30, y], [120, y], { label: isCap ? 'C' : 'L', value: vTxt, tone: tone(vKey) });
  sch.resistor([120, y], [200, y], { label: 'ESR', value: isCap && s.lossForm === 'df' ? `tan δ ${+s.df.toPrecision(3)}` : esrTxt, tone: tone(isCap && s.lossForm === 'df' ? 'df' : 'esr') });
  sch.terminal(200, y);
  // ── equivalent parallel model
  sch.text(228, y + 4, '≡', 'sch-label', 'middle');
  const xl = 262;
  const xr = 420;
  const top = 72;
  const bot = 152;
  sch.text(xl, 22, 'Parallel equivalent at f', 'sch-caption', 'start');
  sch.terminal(xl, y).wire([[xl, y], [xl + 18, y]]);
  sch.wire([[xl + 18, top], [xl + 18, bot]]);
  sch.wire([[xl + 18, top], [xr - 30, top]]).wire([[xl + 18, bot], [xr - 30, bot]]);
  sch.wire([[xr - 30, top], [xr - 30, bot]]);
  sch.dot(xl + 18, y);
  const q = d?.q ?? NaN;
  const pv = fin(q) ? (isCap ? s.c / (1 + 1 / (q * q)) : s.l * (1 + 1 / (q * q))) : NaN;
  const xm = (xl + 18 + xr - 30) / 2;
  if (isCap) sch.capacitor([xm - 30, top], [xm + 30, top], { label: `C_p = ${fin(pv) ? si(pv, 'F', 4) : '—'}` });
  else sch.inductor([xm - 30, top], [xm + 30, top], { label: `L_p = ${fin(pv) ? si(pv, 'H', 4) : '—'}` });
  sch.resistor([xm - 30, bot], [xm + 30, bot], { label: `R_p = ${fin(d?.rp) ? si(d!.rp!, 'Ω', 3) : '—'}`, flip: true });
  sch.wire([[xr - 30, y], [xr, y]]).terminal(xr, y).dot(xr - 30, y);

  // ── Q and the frequency
  const qTone = sv === 'q' ? 'solved' : '';
  sch.text(30, 200, `Q = ${fq(q)}`, `sch-label ${bad && sv === 'q' ? 'hl' : qTone}`.trim(), 'start');
  sch.text(30, 218, `f = ${sv === 'f' && bad ? '—' : si(s.f, 'Hz', 4)}`, `sch-label ${tone('f')}`.trim(), 'start');
  const x = r.ok ? (r.results.find((i) => i.key === 'x')?.value as number) : NaN;
  sch.text(160, 200, `X = ${fin(x) ? si(x, 'Ω', 4) : '—'}`, 'sch-value', 'start');
  sch.text(160, 218, isCap ? 'Q = X_C / ESR = 1 / tan δ' : 'Q = X_L / ESR', 'sch-hint', 'start');
  sch.text(30, 242, 'R_p = ESR·(1 + Q²) · both models are the same impedance at f only', 'sch-hint', 'start');
  return sch.svg();
}

function resonatorDiagram(s: QState, r: CalcReport): SVGSVGElement {
  const sch = new Schematic(440, 250);
  const det = (r.ok ? r.details : undefined) as { qL?: number; qU?: number; qE?: number; il?: number; bw?: number } | undefined;
  const sv = s.solveFor;
  const bad = !r.ok;
  const solvedK = sv === 'bw' ? ['bw', 'il'] : sv === 'qE' ? ['qE', 'il'] : ['qU', 'qE'];
  const tone = (k: string) => (solvedK.includes(k) ? (bad ? 'hl' : 'solved') : '');
  const top = 70;
  const gnd = 170;
  const xs = 40;
  const xt = 220;
  const xl = 400;
  // source with its port impedance
  sch.source(xs, top + 20, gnd, { kind: 'ac', tone: 'muted' });
  sch.text(xs + 24, gnd - 8, 'port 1', 'sch-hint muted', 'start');
  sch.wire([[xs, top + 20], [xs, top]]);
  sch.resistor([xs, top], [110, top], { label: 'Z₀', tone: 'muted' });
  sch.capacitor([110, top], [165, top], { label: 'k₁' });
  sch.wire([[165, top], [xt - 30, top]]);
  // tank
  sch.inductor([xt - 30, top], [xt - 30, gnd], { label: 'L', flip: true });
  sch.capacitor([xt, top], [xt, gnd], {});
  sch.resistor([xt + 30, top], [xt + 30, gnd], { label: 'R_U' });
  sch.wire([[xt - 30, top], [xt + 30, top]]).wire([[xt - 30, gnd], [xt + 30, gnd]]);
  sch.dot(xt, top).dot(xt, gnd);
  sch.wire([[xt + 30, top], [275, top]]);
  sch.capacitor([275, top], [330, top], { label: 'k₂' });
  sch.resistor([330, top], [xl, top], { label: 'Z₀', tone: 'muted' });
  sch.wire([[xl, top], [xl, gnd]]);
  sch.text(xl - 6, (top + gnd) / 2 + 4, 'port 2', 'sch-hint muted', 'end');
  sch.wire([[xs, gnd], [xt - 30, gnd]]).wire([[xt + 30, gnd], [xl, gnd]]);
  sch.ground(xt, gnd);
  // Q annotations
  sch.text(xt, 36, `Q_U = ${tone('qU') === 'hl' ? '—' : fq(det?.qU ?? s.qU)}`, `sch-label ${tone('qU')}`.trim(), 'middle');
  sch.text(xt, 50, 'resonator’s own loss', 'sch-hint', 'middle');
  sch.text(118, 108, `Q_E = ${tone('qE') === 'hl' ? '—' : fq(det?.qE ?? s.qE)}`, `sch-label ${tone('qE')}`.trim(), 'middle');
  sch.text(118, 122, 'both ports', 'sch-hint', 'middle');
  const qL = det?.qL ?? NaN;
  sch.text(30, 206, `Q_L = ${fq(qL)}  ·  1/Q_L = 1/Q_U + 1/Q_E`, 'sch-label', 'start');
  const bwTxt = tone('bw') === 'hl' ? '—' : si(det?.bw ?? s.bw, 'Hz', 4);
  const ilTxt = tone('il') === 'hl' ? '—' : `${(det?.il ?? s.il).toPrecision(3)} dB`;
  sch.text(30, 226, `f₀ = ${si(s.f0, 'Hz', 4)}`, 'sch-value', 'start');
  sch.text(170, 226, `BW = ${bwTxt}`, `sch-value ${tone('bw')}`.trim(), 'start');
  sch.text(310, 226, `IL = ${ilTxt}`, `sch-value ${tone('il')}`.trim(), 'start');
  return sch.svg();
}
