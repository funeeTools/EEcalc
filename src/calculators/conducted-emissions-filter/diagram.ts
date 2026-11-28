/** Conducted emissions filter circuit: LISN, X cap, DM inductors, CM choke, Y caps to earth, converter with C_p. */

import type { CalcReport } from '@/core/calc/types';
import { Schematic } from '@/core/schematic/schematic';
import { si } from '@/core/units';
import { CONDUCTED_STDS, TABLES } from '@/calculators/emi-margin-budget/limits';
import type { CefState } from './def';

export function cefDiagram(s: CefState, r: CalcReport): SVGSVGElement {
  const sch = new Schematic(460, 236);
  const ok = r.ok;
  const solved = s.solveFor;
  const get = (k: string) => r.results.find((x) => x.key === k);
  // an exceeded limit (Y-cap leakage) outranks the solved colour
  const tone = (k: keyof CefState, failTone = false) => (failTone ? 'hl' : solved === k ? (ok ? 'solved' : 'hl') : '');
  const val = (k: keyof CefState, unit: string) => (solved === k && !ok ? '—' : (s[k] as number) > 0 ? si(s[k] as number, unit, 3) : 'none');
  const fitted = (k: keyof CefState) => (s[k] as number) > 0 || (solved === k && !ok);
  const y1 = 70;
  const y2 = 138;
  const ym = (y1 + y2) / 2;
  const lisn5 = TABLES[CONDUCTED_STDS[s.std] ?? 'cispr32-b-cond']?.lisn === '5uH';

  // LISN (context)
  sch.block(10, y1 - 18, 54, y2 - y1 + 36, { label: lisn5 ? 'AN' : 'LISN', value: [lisn5 ? '5 µH' : '50 µH', '50 Ω'], tone: 'muted' });
  // the LISN is bonded to the earth (ground plane): that closes the common-mode loop through C_p and C_Y
  sch.wire([[37, y2 + 18], [37, y2 + 30]], 'muted');
  sch.ground(37, y2 + 30);
  // X capacitor
  const xX = 90;
  sch.wire([[64, y1], [112, y1]]).wire([[64, y2], [112, y2]]);
  if (fitted('cX')) {
    sch.capacitor([xX, y1], [xX, y2], { label: `C_X ${val('cX', 'F')}`, tone: tone('cX') });
    sch.dot(xX, y1).dot(xX, y2);
  } else sch.text(xX + 4, ym + 4, 'no C_X', 'sch-hint');
  // DM inductors
  const a = 112;
  const b = 160;
  if (fitted('lDm')) {
    sch.inductor([a, y1], [b, y1], { label: `L_DM ${val('lDm', 'H')}`, tone: tone('lDm') });
    sch.inductor([a, y2], [b, y2], { tone: tone('lDm') });
  } else sch.wire([[a, y1], [b, y1]]).wire([[a, y2], [b, y2]]);
  // CM choke
  const c0 = 184;
  const c1 = 240;
  sch.wire([[b, y1], [c0, y1]]).wire([[b, y2], [c0, y2]]);
  const leakHigh = get('iLeak')?.tone === 'fail';
  if (fitted('lCm')) {
    const t = tone('lCm');
    sch.inductor([c0, y1], [c1, y1], { body: 52, tone: t });
    sch.inductor([c0, y2], [c1, y2], { body: 52, tone: t });
    for (const yb of [ym - 5, ym + 3]) sch.shape('line', { x1: c0 + 4, y1: yb, x2: c1 - 4, y2: yb, class: `sch-line ${t}`.trim() });
    sch.shape('circle', { cx: c0 + 7, cy: y1 - 11, r: 2.8, class: 'sch-dot' });
    sch.shape('circle', { cx: c0 + 7, cy: y2 - 11, r: 2.8, class: 'sch-dot' });
    sch.text((c0 + c1) / 2, y2 + 24, `L_CM ${val('lCm', 'H')}`, `sch-label ${t}`.trim());
  } else {
    sch.wire([[c0, y1], [c1, y1]]).wire([[c0, y2], [c1, y2]]);
    sch.text((c0 + c1) / 2, y2 + 24, 'no CM choke', 'sch-hint');
  }
  // Y capacitors: line → earth ← line, midpoint to earth
  const xY = 282;
  sch.wire([[c1, y1], [370, y1]]).wire([[c1, y2], [370, y2]]);
  if (fitted('cY')) {
    const t = tone('cY', leakHigh);
    sch.capacitor([xY, y1], [xY, ym], { label: `C_Y ${val('cY', 'F')}`, tone: t });
    sch.capacitor([xY, ym], [xY, y2], { tone: t });
    sch.dot(xY, y1).dot(xY, y2).dot(xY, ym);
    sch.wire([[xY, ym], [256, ym], [256, ym + 6]]);
    sch.ground(256, ym + 6);
  } else sch.text(xY + 18, ym + 4, 'no C_Y', 'sch-hint');
  // converter with C_in and the parasitic C_p to earth
  const bx = 370;
  sch.block(bx, y1 - 18, 450 - bx, y2 - y1 + 36, { label: 'Converter', value: [si(s.fsw, 'Hz', 3), `C_in ${si(s.cin, 'F', 2)}`] });
  const xp = 410;
  sch.wire([[xp, y2 + 18], [xp, y2 + 30]]);
  sch.capacitor([xp, y2 + 30], [xp, y2 + 62], { tone: 'muted' });
  sch.text(xp - 20, y2 + 44, `C_p ${si(s.cp, 'F', 3)}`, 'sch-label', 'end');
  sch.text(xp - 20, y2 + 60, `V_sw ${si(s.vsw, 'V', 3)}`, 'sch-value', 'end');
  sch.wire([[xp, y2 + 62], [xp, y2 + 70]]);
  sch.ground(xp, y2 + 70);
  sch.text(xp - 14, y2 + 82, 'earth', 'sch-hint', 'end');
  // margins on top
  const mDm = get('mDm');
  const mCm = get('mCm');
  const lk = get('iLeak');
  const parts: [string, string][] = [];
  if (ok && mDm) parts.push([`DM margin ${mDm.display}`, mDm.tone === 'fail' ? 'hl' : '']);
  if (ok && mCm) parts.push([`CM margin ${mCm.display}`, mCm.tone === 'fail' ? 'hl' : '']);
  if (ok && lk) parts.push([`leakage ${lk.display}`, lk.tone === 'fail' ? 'hl' : '']);
  parts.forEach(([t, cl], i) => sch.text(10 + i * 150, 22, t, `sch-label ${cl}`.trim(), 'start'));
  sch.text(64, y2 + 82, 'From the LISN: C_X, L_DM, CM choke, C_Y', 'sch-hint', 'start');
  return sch.svg();
}
