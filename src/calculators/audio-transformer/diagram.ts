/** Audio transformer — drawings: source → transformer → load (line mode), or a constant-voltage speaker line. */

import { transformer } from '@/calculators/flyback-converter/diagram';
import type { CalcReport } from '@/core/calc/types';
import { Schematic } from '@/core/schematic/schematic';
import { si } from '@/core/units';
import type { XfmrState } from './def';

const ok = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const ratio = (n: number) => (n >= 1 ? `${+n.toPrecision(4)} : 1` : `1 : ${+(1 / n).toPrecision(4)}`);

export function xfmrDiagram(s: XfmrState, r: CalcReport): SVGSVGElement {
  return s.mode === 'cv' ? cvLine(s, r) : lineCircuit(s, r);
}

function lineCircuit(s: XfmrState, r: CalcReport): SVGSVGElement {
  // The model's equivalent circuit, compactly: R_s, R₁ in series, L_p in shunt, L_lk in series, the ideal n : 1
  // transformer, R₂ in series, C₂ across the secondary, the load. V₁ is measured at the primary terminals.
  const W = 460;
  const T = 78;
  const B = 184;
  const sch = new Schematic(W, 250);
  const res = (k: string) => r.results.find((i) => i.key === k)?.value as number | null | undefined;
  const val = (k: 'n' | 'z1' | 'z2') => (s.solveFor === k ? (r.ok ? res(k) : NaN) : s[k]);
  const tone = (k: string) => (s.solveFor === k ? 'solved' : '');
  const n = val('n');
  const z1 = val('z1');
  const z2 = val('z2');
  const xs = 30;
  const xV1 = 88;
  const xLp = 146;
  const xP = 216;
  const xS = 252;
  // source and the primary terminals (V₁)
  sch.source(xs, T, B, { kind: 'ac', tone: 'muted' });
  sch.resistor([xs, T], [xV1 - 6, T], { label: 'R_s', value: si(s.rs, 'Ω', 3), tone: 'muted' });
  sch.wire([[xV1 - 6, T], [xV1, T]]).dot(xV1, T).dot(xV1, B);
  sch.text(xV1 - 4, T + 18, `V₁ ${si(s.v1, 'V', 3)}`, 'sch-label', 'end');
  // winding resistance, magnetising (primary) inductance, leakage
  sch.resistor([xV1, T], [xLp - 6, T], { label: 'R₁', value: si(s.r1, 'Ω', 3) });
  sch.wire([[xLp - 6, T], [xLp, T]]).dot(xLp, T).dot(xLp, B);
  sch.inductor([xLp, T], [xLp, B], { label: 'L_p', value: si(s.lp, 'H', 3), body: 46 });
  if (s.llk) sch.inductor([xLp, T], [xP, T], { label: 'L_lk', value: si(s.llk, 'H', 3) });
  else sch.wire([[xLp, T], [xP, T]]);
  sch.wire([[xs, B], [xP, B]]);
  sch.wire([[xs, B], [xs, B + 8]]).ground(xs, B + 8);
  // ideal transformer
  transformer(sch, xP, xS, T + 14, B - 14, { flyback: false, body: 56 });
  sch.wire([[xP, T], [xP, T + 14]]).wire([[xP, B - 14], [xP, B]]).wire([[xS, T], [xS, T + 14]]).wire([[xS, B - 14], [xS, B]]);
  sch.text((xP + xS) / 2, B + 18, `n = ${ok(n) ? ratio(n) : '?'}`, `sch-label ${tone('n')}`.trim());
  sch.text(xV1 + 4, B + 18, `Z₁ ${ok(z1) ? si(z1, 'Ω', 4) : '?'} →`, `sch-label ${tone('z1')}`.trim(), 'start');
  // secondary: R₂, optional C₂, the load
  const xC = 316;
  const xL = 396;
  sch.resistor([xS, T], [xC - 22, T], { label: 'R₂', value: si(s.r2, 'Ω', 3) });
  sch.wire([[xC - 22, T], [xL, T]]).wire([[xS, B], [xL, B]]);
  if (s.c2) sch.capacitor([xC, T], [xC, B], { label: 'C₂', value: si(s.c2, 'F', 3), tone: 'muted' }).dot(xC, T).dot(xC, B);
  const zLab = { label: 'Z₂', value: ok(z2) ? si(z2, 'Ω', 4) : '?', tone: tone('z2') };
  if (ok(z2) && z2 <= 32) sch.speaker([xL, T + 20], [xL, B - 20], zLab).wire([[xL, T], [xL, T + 20]]).wire([[xL, B - 20], [xL, B]]);
  else sch.resistor([xL, T], [xL, B], zLab);
  // results
  const v2 = res('v2');
  if (r.ok && ok(v2)) sch.text(W - 8, 22, `V₂ ${si(v2, 'V', 3)}`, 'sch-label', 'end');
  const b = r.ok ? (r.details?.band as { fL: number | null; fH: number | null } | undefined) : undefined;
  if (b) sch.text(W / 2 + 60, 240, `−3 dB: ${b.fL != null ? si(b.fL, 'Hz', 3) : '—'} … ${b.fH != null ? si(b.fH, 'Hz', 3) : '∞'}`, `sch-label ${(b.fL ?? 0) > 20 || (b.fH ?? Infinity) < 20e3 ? 'hl' : ''}`.trim());
  return sch.svg();
}

function cvLine(s: XfmrState, r: CalcReport): SVGSVGElement {
  const W = 460;
  const T = 88;
  const B = 178;
  const sch = new Schematic(W, 250);
  const res = (k: string) => r.results.find((i) => i.key === k)?.value as number | null | undefined;
  const ztap = s.solveFor === 'ztap' ? (r.ok ? res('ztap') : NaN) : s.ztap;
  const ptap = s.solveFor === 'ptap' ? (r.ok ? res('ptap') : NaN) : s.ptap;
  const over = r.ok && (r.details?.use as number) > 1;
  // amplifier
  const amp = sch.amp(46, T, { size: 50, label: 'Amplifier', value: si(s.pamp, 'W', 3), tone: over ? 'hl' : '' });
  // output to the line conductor, amplifier common to the return conductor (grounded)
  sch.wire([amp.out, [W - 20, T]]);
  sch.wire([[100, B], [W - 20, B]]).wire([[100, B], [100, B + 6]]).ground(100, B + 6);
  sch.text(96, B - 6, 'COM', 'sch-hint', 'end');
  sch.text(110, T - 12, `${si(s.vline, 'V', 4)} line`, 'sch-label', 'start');
  // three loudspeaker drops
  const drops = Math.min(3, Math.max(1, Math.round(s.nspk)));
  for (let i = 0; i < drops; i++) {
    const xP = 166 + i * 100;
    const xS = xP + 22;
    transformer(sch, xP, xS, T + 10, B - 10, { flyback: false, body: 46 });
    sch.wire([[xP, T], [xP, T + 10]]).wire([[xP, B - 10], [xP, B]]).dot(xP, T).dot(xP, B);
    sch.wire([[xS, T + 10], [xS + 26, T + 10], [xS + 26, T + 22]]).wire([[xS, B - 10], [xS + 26, B - 10], [xS + 26, B - 22]]);
    sch.speaker([xS + 26, T + 22], [xS + 26, B - 22], {});
  }
  const tTone = s.solveFor === 'ztap' || s.solveFor === 'ptap' ? 'solved' : '';
  sch.text(176, B + 22, `each tap ${ok(ptap) ? si(ptap, 'W', 3) : '?'} = ${ok(ztap) ? si(ztap, 'Ω', 4) : '?'}`, `sch-label ${tTone}`.trim(), 'start');
  sch.text(176, B + 36, `speaker ${si(s.zspk, 'Ω', 3)} · ${Math.round(s.nspk)} on the line${s.nspk > 3 ? ' (3 drawn)' : ''}`, 'sch-value', 'start');
  if (r.ok) {
    const zTot = res('zTot');
    const pTot = res('pTot');
    if (ok(zTot) && ok(pTot)) sch.text(12, 26, `Load ${si(zTot, 'Ω', 4)} · ${si(pTot, 'W', 4)}${over ? ' > rating' : ''}`, `sch-label ${over ? 'hl' : ''}`.trim(), 'start');
  }
  return sch.svg();
}
