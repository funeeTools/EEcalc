/** USB termination — page module: definition + theory + the D+/D− and CC circuits. */

import type { CalcModule } from '@/core/calc/page';
import type { CalcReport } from '@/core/calc/types';
import { Schematic } from '@/core/schematic/schematic';
import { si } from '@/core/units';
import { def, type UsbState } from './def';
import { ADV_LABEL, ZWIN } from './model';
import { theory } from './theory';

function circuit(s: UsbState, r: CalcReport): SVGSVGElement {
  const sch = new Schematic(460, 352);
  const d = (r.ok ? r.details : undefined) as { vIdleLo: number; reads: string; vccLo: number; vccHi: number } | undefined;
  const val = (k: string) => r.results.find((x) => x.key === k);
  const win = ZWIN[s.speed];
  const zBad = r.ok && (s.z < win[0] || s.z > win[1]);

  // ── USB 2.0 data lines: device (left) → cable → host port (right)
  const yP = 78;
  const yM = 126;
  sch.text(14, 14, 'USB 2.0 data lines', 'sch-caption', 'start');
  sch.block(14, 50, 56, 100, { label: 'device', value: s.speed === 'hs' ? 'HS PHY' : s.speed === 'fs' ? 'FS' : 'LS' });
  sch.pin(70, yP, 'D+', 'right').pin(70, yM, 'D−', 'right');
  const rsTone = s.solveFor === 'rs' ? (r.ok ? 'solved' : 'hl') : zBad ? 'hl' : '';
  const rsV = r.ok || s.solveFor !== 'rs' ? si(s.rs, 'Ω', 3) : '—';
  sch.resistor([70, yP], [140, yP], { label: 'R_S', value: rsV, tone: rsTone, body: 30 });
  sch.resistor([70, yM], [140, yM], { label: 'R_S', value: rsV, tone: rsTone, body: 30, flip: true });
  sch.wire([[140, yP], [400, yP]]).wire([[140, yM], [400, yM]]);
  // pull-up on D+ (FS/HS) or D− (LS)
  const xu = 172;
  const yLine = s.speed === 'ls' ? yM : yP;
  sch.text(xu, 20, `V_TERM ${si(s.vterm, 'V', 3)}`, 'sch-label', 'start');
  sch.wire([[xu - 14, 26], [xu + 14, 26]]);
  sch.resistor([xu, 26], [xu, 66], { label: 'R_PU', value: si(s.rpu, 'Ω', 3), body: 26 });
  if (s.speed === 'ls') {
    // to D−: hop over D+ so the wire does not read as connected to it
    sch.wire([[xu, 66], [xu, yP - 7]]);
    sch.shape('path', { d: `M ${xu} ${yP - 7} A 7 7 0 0 1 ${xu} ${yP + 7}`, class: 'sch-line', fill: 'none' }, 'back');
    sch.wire([[xu, yP + 7], [xu, yLine]]).dot(xu, yLine);
  } else sch.wire([[xu, 66], [xu, yLine]]).dot(xu, yLine);
  // cable
  sch.text(262, (yP + yM) / 2 + 4, `cable Z₀ = 90 Ω (45 Ω per line)`, 'sch-hint');
  const vi = val('vidle');
  sch.text(262, yP - 8, `idle ${s.speed === 'ls' ? 'D−' : 'D+'} = ${vi ? si(vi.value as number, 'V', 3) : '—'}`, `sch-value ${d && d.vIdleLo < 2.7 ? 'hl' : ''}`.trim());
  // host pull-downs
  // both pull-downs hang below D− (the D+ one crosses it without connecting)
  for (const [x, y] of [[352, yP], [384, yM]] as [number, number][]) {
    sch.dot(x, y).wire([[x, y], [x, 140]]).resistor([x, 140], [x, 186], { body: 26 });
    sch.ground(x, 188);
  }
  sch.text(368, 220, `R_PD ${si(s.rpd, 'Ω', 3)} ×2`, 'sch-value');
  sch.block(400, 50, 46, 100, { label: 'host', value: 'port' });
  const zTxt = `Z_DRV = R_drv + R_S = ${r.ok || s.solveFor !== 'z' ? si(s.z, 'Ω', 3) : '—'}`;
  sch.text(14, 172, zTxt, `sch-value ${s.solveFor === 'z' && r.ok ? 'solved' : zBad ? 'hl' : ''}`.trim(), 'start');
  sch.text(14, 188, `window ${win[0]}–${win[1]} Ω`, 'sch-hint', 'start');

  // ── Type-C CC: source Rp (or current source) → CC → sink Rd
  const yCC = 292;
  sch.text(14, 232, 'USB Type-C CC', 'sch-caption', 'start');
  sch.block(14, 254, 60, 70, { label: 'source', value: 'DFP' });
  sch.block(392, 254, 54, 70, { label: 'sink', value: 'UFP' });
  const xp = 130;
  if (s.ccImpl === 'isrc') {
    sch.text(xp + 20, 240, '1.7–5.5 V', 'sch-value', 'start');
    sch.wire([[xp - 14, 236], [xp + 14, 236]]);
    sch.circleSym([xp, 236], [xp, yCC], 'I', { label: 'I_p', value: si(s.ip, 'A', 3) });
  } else {
    sch.text(xp, 228, `V_pu ${si(s.vpu, 'V', 3)}`, 'sch-label');
    sch.wire([[xp - 14, 236], [xp + 14, 236]]);
    sch.resistor([xp, 236], [xp, yCC], { label: 'R_p', value: si(s.rp, 'Ω', 3) });
  }
  sch.wire([[74, yCC], [392, yCC]]).dot(xp, yCC);
  const xd = 330;
  sch.dot(xd, yCC).resistor([xd, yCC], [xd, 334], { label: 'R_d', value: si(s.rd, 'Ω', 3), body: 26 });
  sch.ground(xd, 336);
  const cc = val('vcc');
  const ccBad = cc?.tone === 'fail';
  sch.text(236, yCC - 8, `CC = ${cc ? si(cc.value as number, 'V', 3) : '—'}`, `sch-label ${ccBad ? 'hl' : ''}`.trim());
  sch.text(236, yCC + 18, d ? `reads ${d.reads === 'none' ? 'nothing' : ADV_LABEL[d.reads as keyof typeof ADV_LABEL]}` : '', `sch-value ${ccBad ? 'hl' : ''}`.trim());
  sch.text(236, yCC + 32, d ? `range ${si(d.vccLo, 'V', 3)} – ${si(d.vccHi, 'V', 3)}` : '', 'sch-hint');
  return sch.svg();
}

const mod: CalcModule = { def, theory, diagram: { title: 'Circuit', draw: (s: UsbState, r) => circuit(s, r) } };

export default mod;
