/** Headphone power — page module: definition + theory + the amplifier → R_out → headphone circuit. */

import type { CalcModule } from '@/core/calc/page';
import type { CalcReport } from '@/core/calc/types';
import { Schematic } from '@/core/schematic/schematic';
import { si } from '@/core/units';
import { def, type HpState } from './def';
import { theory } from './theory';

interface Details {
  vr: number;
  vpk: number;
  ipk: number;
  vsrcPk: number;
  rail: number;
  vmax: number;
  headroom: number | null;
  L: number;
}

function circuit(s: HpState, r: CalcReport): SVGSVGElement {
  const d = r.ok ? (r.details as unknown as Details) : null;
  const btl = s.topology === 'btl';
  const sch = new Schematic(460, 250);
  const solved = (k: HpState['solveFor']) => (s.solveFor === k ? 'solved' : '');
  const clip = !!d && d.vmax < d.vpk * (1 - 1e-9);
  const xA = 96; // amplifier centre
  const yT = btl ? 70 : 96; // top (hot) line
  const yB = 196; // bottom line: ground return or the inverted half
  const xR1 = 165;
  const xR2 = 245;
  const xH = 330; // headphone
  const rText = (v: number) => si(v, 'Ω', 3);

  // driving amplifier (hot side)
  const a = sch.amp(xA, yT, { size: 64 });
  sch.wire([[a.in[0] - 22, yT], a.in]);
  sch.text(a.in[0] - 24, yT - 8, 'in', 'sch-hint', 'start');
  sch.wire([a.out, [xR1, yT]]);
  const railTxt = d ? (s.supply === 'split' ? `±${si(d.rail, 'V', 3)}` : `V_CC ${si(d.rail, 'V', 3)}`) : '';
  const railTone = s.solveFor === 'vsup' ? 'solved' : clip ? 'hl' : '';
  const ampInfo = [railTxt, `V_od ${si(s.vdrop, 'V', 3)}${s.ilim != null ? ` · I_lim ${si(s.ilim, 'A', 3)}` : ''}`];

  // output impedance (split across both legs when balanced)
  const rLeg = btl ? s.rout / 2 : s.rout;
  sch.resistor([xR1, yT], [xR2, yT], { label: btl ? 'R_out/2' : 'R_out', value: rText(rLeg), tone: 'muted' });
  sch.wire([[xR2, yT], [xH, yT]]).dot(xR2 + 12, yT);
  sch.text(xR2 + 8, yT - 10, d ? `V_HP ${si(d.vr, 'V', 3)} rms` : 'V_HP', `sch-label ${solved('vrms')}`.trim(), 'start');

  // headphone
  sch.speaker([xH, yT], [xH, yB], { label: 'Z', value: [rText(s.z), s.zpk != null ? `Z_pk ${rText(s.zpk)}` : ''].filter(Boolean) as string[] });
  const lTxt = d ? `L ${d.L.toFixed(1)} dB SPL` : 'L';
  sch.text(xH + 18, yB - 4, lTxt, `sch-label ${solved('spl')}`.trim(), 'start');
  sch.text(xH + 18, yB + 11, d ? `I_pk ${si(d.ipk, 'A', 3)}` : '', 'sch-value', 'start');

  if (!btl) {
    sch.wire([[xH, yB], [xH, yB + 8]]).ground(xH, yB + 12);
    sch.text(xA, yT + 56, railTxt, `sch-value ${railTone}`.trim());
    sch.text(xA, yT + 72, ampInfo[1], 'sch-value');
    sch.text(xA, yT + 92, d ? `V_s ${si(d.vsrcPk, 'V', 3)} pk` : '', `sch-value ${clip ? 'hl' : ''}`.trim());
  } else {
    // inverted half drives the other headphone wire
    const b = sch.amp(xA, yB, { size: 64, inside: '−1' });
    sch.wire([[a.in[0] - 22, yT], [a.in[0] - 22, yB], b.in]).dot(a.in[0] - 22, yT);
    sch.wire([b.out, [xR1, yB]]);
    sch.resistor([xR1, yB], [xR2, yB], { label: 'R_out/2', value: rText(rLeg), tone: 'muted' });
    sch.wire([[xR2, yB], [xH, yB]]);
    sch.text(a.in[0] - 10, (yT + yB) / 2 - 5, railTxt, `sch-value ${railTone}`.trim(), 'start');
    sch.text(a.in[0] - 10, (yT + yB) / 2 + 11, ampInfo[1], 'sch-value', 'start');
  }
  return sch.svg();
}

const mod: CalcModule = {
  def,
  theory,
  diagram: { title: 'Circuit', draw: (s: HpState, r) => circuit(s, r) },
};

export default mod;
