/**
 * ESD TVS circuit: the IEC 61000-4-2 gun (150 pF / 330 Ω) striking the connector pin, the stub inductance
 * and TVS from the line to ground, and the protected IC with its voltage limit.
 */

import type { CalcReport } from '@/core/calc/types';
import { Schematic } from '@/core/schematic/schematic';
import { si } from '@/core/units';
import type { TvsState } from './def';

export function tvsDiagram(s: TvsState, r: CalcReport): SVGSVGElement {
  const sch = new Schematic(460, 262);
  const y = 96;
  const k = s.solveFor;
  const tone = (key: string) => (k === key ? (r.ok ? 'solved' : 'hl') : '');
  const get = (key: string) => (r.ok ? r.results.find((x) => x.key === key) : undefined);
  const vic = get('vPk');
  const pk = get('vPeak');
  const fail = vic != null && (vic.value as number) > s.vAbs;

  // ESD gun (context)
  sch.block(12, 50, 92, 92, { label: 'ESD gun', value: ['150 pF · 330 Ω', `${k === 'vEsd' && !r.ok ? '—' : si(s.vEsd, 'V', 3)} ${s.mode}`], tone: k === 'vEsd' ? tone('vEsd') : 'muted' });
  sch.wire([[104, y], [132, y]], 'muted');
  sch.terminal(136, y);
  sch.text(136, y + 20, 'pin', 'sch-hint', 'middle');
  sch.wire([[140, y], [340, y]]);
  sch.arrow([150, y - 14], [196, y - 14]);
  sch.text(150, y - 22, `I_p ${r.ok ? si(get('ip')!.value as number, 'A', 3) : '—'}`, 'sch-label', 'start');

  // stub inductance and TVS to ground
  const xt = 220;
  sch.dot(xt, y);
  sch.inductor([xt, y], [xt, 150], { label: 'L_stub', value: k === 'lStub' && !r.ok ? '—' : si(s.lStub, 'H', 3), tone: tone('lStub') });
  const tvsLabel = { label: s.bidir ? 'TVS (bidir.)' : 'TVS', value: [`V_BR ${si(s.vbr, 'V', 3)}`, `R_dyn ${k === 'rdyn' && !r.ok ? '—' : si(s.rdyn, 'Ω', 3)}`, `C_j ${si(s.cj, 'F', 3)}`], tone: tone('rdyn') };
  if (s.bidir) {
    // back-to-back: anodes joined in the middle
    sch.diode([xt, 188], [xt, 160], { kind: 'zener', ...tvsLabel });
    sch.diode([xt, 188], [xt, 216], { kind: 'zener', tone: tone('rdyn') });
    sch.wire([[xt, 150], [xt, 160]]);
  } else {
    sch.diode([xt, 214], [xt, 162], { kind: 'zener', ...tvsLabel });
    sch.wire([[xt, 150], [xt, 162]]);
  }
  sch.wire([[xt, s.bidir ? 216 : 214], [xt, 222]]);
  sch.ground(xt, 222);

  // protected IC
  const icTone = fail ? 'hl' : '';
  sch.block(340, 52, 104, 120, { label: 'IC', value: [`limit ${si(s.vAbs, 'V', 3)}`, `V_RWM ≥ ${si(s.vWork, 'V', 3)}`], tone: icTone });
  sch.pin(340, y, 'I/O', 'left');

  // the answer
  const what = s.metric === 'peak' ? 'peak' : 'at 30 ns';
  if (vic) sch.text(12, 246, `V_IC ${si(s.vPk, 'V', 3)} ${what}`, `sch-caption ${k === 'vPk' ? (fail ? 'hl' : 'solved') : fail ? 'hl' : ''}`.trim(), 'start');
  else sch.text(12, 246, 'no answer for these inputs', 'sch-caption hl', 'start');
  if (pk && s.metric === 't30') sch.text(444, 246, `peak incl. L·di/dt ${pk.display}`, `sch-hint ${(pk.value as number) > s.vAbs ? 'hl' : ''}`.trim(), 'end');
  return sch.svg();
}
