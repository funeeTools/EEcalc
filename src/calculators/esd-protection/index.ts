/** ESD Protection (TVS) — page module: definition + theory + the protection circuit. */

import type { CalcModule } from '@/core/calc/page';
import type { CalcReport } from '@/core/calc/types';
import { Schematic } from '@/core/schematic/schematic';
import { si } from '@/core/units';
import { def, type EsdState, PARTS } from './def';
import { theory } from './theory';

/**
 * The circuit of the analysed clamp: ESD gun striking the pin, the stub to the clamp (TVS, back-to-back TVS,
 * polymer or steering diodes to V_DD), the series resistor and the protected IC (open pin or its own clamp).
 */
function circuit(s: EsdState, r: CalcReport): SVGSVGElement | null {
  const one = s.view !== 'compare';
  const part = one ? s.part : s.cands?.[Math.min(Math.max((s.pick ?? 1) - 1, 0), (s.cands?.length ?? 1) - 1)];
  if (!part) return null;
  const kind = PARTS[part.preset]?.kind ?? 'tvs';
  const clampPin = s.pin === 'clamp';
  const sf = s.solveFor;
  const tone = (on: boolean, hl = false) => (on ? 'solved' : hl ? 'hl' : '');
  const det = (r.details ?? {}) as { summary?: { vic30: number; vicPeak: number; iicPeak: number; iic30: number }; vesd?: number; lstub?: number; rs?: number; r?: number; v0?: number; verdicts?: { fails: string[] }[]; pick?: number; iGuide?: number | null };
  const ok = r.ok && det.summary;
  const vesd = ok && det.vesd != null ? det.vesd : s.vesd;
  const L = ok && det.lstub != null ? det.lstub : s.lstub;
  const rs = ok && det.rs != null ? det.rs : s.rs;
  const rdyn = ok && det.r != null ? det.r : part.r;
  const failed = !!ok && (det.verdicts?.[(det.pick ?? 1) - 1]?.fails.length ?? 0) > 0;

  const sch = new Schematic(460, 270);
  const yL = 70; // the line
  const yG = 222; // ground
  const xG = 128; // gun
  const xP = 172; // connector pin
  const xC = 236; // clamp
  const xI = 378; // IC
  // ESD gun
  sch.source(xG, yL, yG, { kind: 'impulse', label: 'ESD gun', value: [`${+(vesd / 1e3).toPrecision(4)} kV`, s.mode, '150 pF, 330 Ω'], tone: tone(sf === 'vesd') });
  sch.wire([[xG, yL], [xP, yL]]).dot(xP, yL);
  sch.text(xP, yL - 12, 'pin', 'sch-pin');
  sch.arrow([xP + 8, yL - 14], [xP + 44, yL - 14]);
  sch.text(xP + 26, yL - 20, 'I_p', 'sch-value');
  sch.wire([[xP, yL], [xC, yL]]).dot(xC, yL);
  // clamp branch: stub inductance, then the clamp
  const yS = yL + 46;
  sch.inductor([xC, yL + 6], [xC, yS], { label: 'L_stub', value: si(L, 'H', 3), tone: tone(sf === 'lstub'), body: 30 });
  sch.wire([[xC, yL], [xC, yL + 6]]);
  const cTone = tone(sf === 'rdyn', failed);
  const v0Text = kind === 'steer' ? `rail + ${si(part.v0, 'V', 3)}` : si(part.v0, 'V', 3);
  const cVals = [v0Text, ...(kind === 'poly' ? [] : [`${si(rdyn, 'Ω', 3)}`]), si(part.c, 'F', 3)];
  const yB = yG - 14;
  if (kind === 'tvs' && !part.bidir) sch.diode([xC, yB], [xC, yS], { kind: 'zener', label: 'TVS', value: cVals, tone: cTone });
  else if (kind === 'tvs') {
    const ym = (yS + yB) / 2;
    sch.diode([xC, ym], [xC, yS], { kind: 'zener', tone: cTone, body: 18 });
    sch.diode([xC, ym], [xC, yB], { kind: 'zener', label: 'TVS ±', value: cVals, tone: cTone, body: 18 });
  } else if (kind === 'poly') {
    sch.wire([[xC, yS], [xC, yS + 10]]).wire([[xC, yB - 10], [xC, yB]]);
    sch.block(xC - 14, yS + 10, 28, yB - yS - 20, { label: '', tone: cTone });
    sch.text(xC + 22, (yS + yB) / 2 - 8, 'polymer', `sch-label ${cTone}`.trim(), 'start');
    sch.text(xC + 22, (yS + yB) / 2 + 7, cVals[0], `sch-value ${cTone}`.trim(), 'start');
    sch.text(xC + 22, (yS + yB) / 2 + 21, cVals[cVals.length - 1], `sch-value ${cTone}`.trim(), 'start');
  } else {
    // steering array, as modelled: through the stub, the diode up to the V_DD rail, then the rail clamp to
    // ground (V_DD + V₀ + R·I); the lower diode to ground stays off for a positive strike (muted)
    const yM = yS + 40;
    sch.diode([xC, yS], [xC, yM], { tone: cTone, body: 18 });
    sch.dot(xC, yM);
    sch.wire([[xC, yM], [xC - 18, yM]]);
    sch.text(xC - 22, yM + 4, 'V_DD', 'sch-label', 'end');
    sch.diode([xC, yB], [xC, yM], { kind: 'zener', label: 'rail clamp', value: cVals, tone: cTone, body: 22 });
    const xD = xC - 66;
    sch.wire([[xC, yS], [xD, yS]]).dot(xC, yS);
    sch.diode([xD, yG], [xD, yS], { tone: 'muted', body: 18 });
  }
  sch.wire([[xC, yB], [xC, yG]]).ground(xC, yG);
  sch.wire([[xG, yG], [xC, yG]]);
  // series resistor and IC
  const icTone = tone(sf === 'an', failed);
  if (clampPin) {
    sch.resistor([xC + 20, yL], [xI - 20, yL], { label: 'R_s', value: si(rs, 'Ω', 3), tone: tone(sf === 'rs') });
    sch.wire([[xC, yL], [xC + 20, yL]]).wire([[xI - 20, yL], [xI, yL]]);
  } else sch.wire([[xC, yL], [xI, yL]]);
  sch.block(xI, yL - 26, 60, 140, { label: '', tone: '' });
  sch.text(xI + 30, yL - 6, 'IC', 'sch-label sch-halo');
  sch.text(xI + 4, yL + 4, 'IN', 'sch-pin sch-halo', 'start');
  if (clampPin) {
    sch.text(xI + 30, yL + 22, 'own clamp', 'sch-hint sch-halo');
    sch.text(xI + 30, yL + 36, si(s.vint, 'V', 3), 'sch-hint sch-halo');
    sch.text(xI + 30, yL + 50, `+ ${si(s.rint, 'Ω', 2)}`, 'sch-hint sch-halo');
  } else {
    sch.text(xI + 30, yL + 22, 'limit', 'sch-hint sch-halo');
    sch.text(xI + 30, yL + 36, si(s.vicmax, 'V', 3), 'sch-hint sch-halo');
  }
  if (ok) {
    const sm = det.summary!;
    sch.text(xC - 8, yL + 28, `I_c ${si((det.summary as { icFirst?: number }).icFirst ?? 0, 'A', 3)}`, 'sch-value', 'end');
    if (clampPin && det.iGuide != null) sch.text(xI + 30, yL + (s.measure === 't30' && sf !== 'lstub' ? 177 : 163), `HBM guide ${si(det.iGuide, 'A', 3)}`, 'sch-hint');
    const at30 = s.measure === 't30' && sf !== 'lstub';
    const txt = clampPin ? `I_IC ${si(at30 ? sm.iic30 : sm.iicPeak, 'A', 3)}` : `V_IC ${si(at30 ? sm.vic30 : sm.vicPeak, 'V', 3)}`;
    sch.text(xI + 30, yL + 132, txt, `sch-label ${icTone}`.trim());
    sch.text(xI + 30, yL + 149, at30 ? 'at 30 ns' : 'whole-pulse peak', 'sch-hint');
    if (at30) sch.text(xI + 30, yL + 163, `peak ${clampPin ? si(sm.iicPeak, 'A', 3) : si(sm.vicPeak, 'V', 3)}`, 'sch-hint');
  } else sch.text(xI + 30, yL + 132, 'no answer', 'sch-label hl');
  sch.text(230, 262, `${one ? '' : `candidate ${det.pick ?? s.pick} · `}${(PARTS[part.preset]?.label ?? '').replace(/ \(.*\)$/, '')}`, 'sch-hint');
  return sch.svg();
}

const mod: CalcModule = {
  def,
  theory,
  diagram: { title: 'Circuit', draw: (s: EsdState, r) => circuit(s, r) },
};

export default mod;
