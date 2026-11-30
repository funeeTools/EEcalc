/** Capacitive proximity sensor — calculator definition (inputs, solve-for, report). DOM-free. */

import { brent } from '@/core/calc/solve';
import type { CalcDef, CalcReport, GraphSpec, ResultItem } from '@/core/calc/types';
import { InputError, emptyReport, errorReport, failReport, type ErrorDetailItem } from '@/core/calc/types';
import type { FieldSpec } from '@/core/form/form';
import { si } from '@/core/units';
import { U_CAP, U_IND, U_LEN, U_OHM, withDefault } from '@/core/unitsets';
import { EPS0, type Geometry, type Stack, areaEff, cDiscOverPlane, capacitance, dCdd, dEq, fLc, fRc } from './model';

export const ID = 'sensor/capacitive-proximity';

export type Solve = 'c' | 'd' | 'size';
export type Readout = 'cdc' | 'rc' | 'lc';

export interface CapState {
  solveFor: Solve;
  shape: 'disc' | 'rect';
  /** Disc diameter or rectangle width, m */
  w: number;
  wUnit: string;
  /** Rectangle length, m */
  l: number;
  lUnit: string;
  guard: 'guarded' | 'bare' | 'ideal';
  /** Guard gap and guard ring width, m */
  g: number;
  gUnit: string;
  gw: number;
  gwUnit: string;
  /** Gap to the target, m */
  d: number;
  dUnit: string;
  matM: string;
  em: number;
  /** Cover layer on the electrode */
  matC: string;
  tc: number;
  tcUnit: string;
  ec: number;
  /** Dielectric layer on the grounded target */
  matT: string;
  tt: number;
  ttUnit: string;
  et: number;
  /** Sensor capacitance, F */
  c: number;
  cUnit: string;
  readout: Readout;
  /** Parasitic capacitance to ground (traces, cable), F */
  cp: number;
  cpUnit: string;
  /** CDC: rms noise of one reading, input range ±, maximum offset (F) */
  sigC: number;
  sigCUnit: string;
  cdcRange: number;
  cdcRangeUnit: string;
  cdcOff: number;
  cdcOffUnit: string;
  /** RC oscillator: R and the circuit constant k (f = 1/kRC) */
  rOsc: number;
  rOscUnit: string;
  kOsc: number;
  /** LC oscillator inductance, H */
  lOsc: number;
  lOscUnit: string;
  /** LC tank capacitor in parallel with the sensor, F */
  cTank: number;
  cTankUnit: string;
  /** Counter gate time, s */
  tg: number;
  tgUnit: string;
}

/** Relative permittivities (typical values at kHz–MHz; see NOTES for their sources). */
export const MATS: Record<string, { label: string; er: number }> = {
  air: { label: 'Air (1.0)', er: 1 },
  ptfe: { label: 'PTFE (2.1)', er: 2.1 },
  pc: { label: 'Polycarbonate (3.0)', er: 3.0 },
  fr4: { label: 'FR-4, typical (4.4)', er: 4.4 },
  glass: { label: 'Borosilicate glass (4.6)', er: 4.6 },
  water: { label: 'Water, 20 °C (80.1)', er: 80.1 },
};
const matOpts = [...Object.entries(MATS).map(([value, m]) => ({ value, label: m.label })), { value: 'custom', label: 'Custom' }];

const U_MM = withDefault(U_LEN, 'mm');
const U_THIN: Record<string, number> = { mm: 1e-3, 'µm': 1e-6, mil: 25.4e-6, in: 0.0254 };
const U_C = withDefault(U_CAP, 'pF');
const U_T: Record<string, number> = { ms: 1e-3, s: 1, 'µs': 1e-6 };

export const defaults = (): CapState => ({
  solveFor: 'c',
  shape: 'disc',
  w: 20e-3,
  wUnit: 'mm',
  l: 20e-3,
  lUnit: 'mm',
  guard: 'guarded',
  g: 0.5e-3,
  gUnit: 'mm',
  gw: 10e-3,
  gwUnit: 'mm',
  d: 5e-3,
  dUnit: 'mm',
  matM: 'air',
  em: 1,
  matC: 'air',
  tc: 0,
  tcUnit: 'mm',
  ec: 1,
  matT: 'air',
  tt: 0,
  ttUnit: 'mm',
  et: 1,
  c: 0.58435e-12,
  cUnit: 'pF',
  readout: 'cdc',
  cp: 10e-12,
  cpUnit: 'pF',
  sigC: 0.25e-15,
  sigCUnit: 'fF',
  cdcRange: 15e-12,
  cdcRangeUnit: 'pF',
  cdcOff: 100e-12,
  cdcOffUnit: 'pF',
  rOsc: 1e6,
  rOscUnit: 'MΩ',
  kOsc: 2 * Math.LN2,
  lOsc: 18e-6,
  lOscUnit: 'µH',
  cTank: 33e-12,
  cTankUnit: 'pF',
  tg: 0.1,
  tgUnit: 'ms',
});

const solvedIs = (k: Solve) => (_s: any, r: any) => r.solveFor === k;
const matApply = (erKey: 'em' | 'ec' | 'et') => (v: unknown, s: any) => {
  const m = MATS[v as string];
  if (m) s[erKey] = m.er;
};

const fields: FieldSpec[] = [
  {
    kind: 'section',
    title: 'Electrode',
    fields: [
      { kind: 'select', key: 'shape', label: 'Shape', options: [{ value: 'disc', label: 'Disc' }, { value: 'rect', label: 'Rectangle' }], help: 'Shape of the sensing electrode (a pad on a PCB, a plate).' },
      {
        kind: 'number', key: 'w', symbol: 'D', label: 'Diameter', units: U_MM, unitKey: 'wUnit', min: 1e-5, max: 2, visible: (_s, r) => r.shape === 'disc',
        solvable: true, solvedWhen: solvedIs('size'), onSolve: (_s, r) => (r.solveFor = 'size'), onUnsolve: (_s, r) => (r.solveFor = 'c'),
        help: 'Electrode diameter. Click ◎ to find the size that gives the target capacitance at the given distance.',
      },
      {
        kind: 'number', key: 'w', symbol: 'W', label: 'Width', units: U_MM, unitKey: 'wUnit', min: 1e-5, max: 2, visible: (_s, r) => r.shape === 'rect',
        solvable: true, solvedWhen: solvedIs('size'), onSolve: (_s, r) => (r.solveFor = 'size'), onUnsolve: (_s, r) => (r.solveFor = 'c'),
        help: 'Electrode width. Click ◎ to find the width (at the given length) for the target capacitance.',
      },
      { kind: 'number', key: 'l', symbol: 'ℓ', label: 'Length', units: U_MM, unitKey: 'lUnit', min: 1e-5, max: 2, visible: (_s, r) => r.shape === 'rect', help: 'Electrode length.' },
      {
        kind: 'select', key: 'guard', label: 'Guard',
        options: [{ value: 'guarded', label: 'Guard ring (driven)' }, { value: 'bare', label: 'No guard (fringing)' }, { value: 'ideal', label: 'Ideal plate (no edges)' }],
        help: 'A guard ring around (and behind) the electrode, driven at the electrode’s voltage, keeps the field uniform and hides the parasitic capacitance. Without it the field fringes at the edges and the electrode also sees everything around it.',
      },
      { kind: 'number', key: 'g', symbol: 'g', label: 'Guard gap', units: U_THIN, unitKey: 'gUnit', min: 1e-7, max: 0.1, visible: (_s, r) => r.guard === 'guarded', help: 'Gap between the electrode and the guard ring. The effective electrode reaches the middle of the gap; keep it below a fifth of the distance.' },
      { kind: 'number', key: 'gw', symbol: 'w_g', label: 'Guard width', units: U_MM, unitKey: 'gwUnit', min: 1e-6, max: 1, visible: (_s, r) => r.guard === 'guarded', help: 'Width of the guard ring. It should be at least about twice the distance, so the fringing at its outer edge does not reach the electrode.' },
    ],
  },
  {
    kind: 'section',
    title: 'Gap and target',
    fields: [
      {
        kind: 'number', key: 'd', symbol: 'd', label: 'Distance', units: U_MM, unitKey: 'dUnit', min: 1e-7, max: 10,
        solvable: true, solvedWhen: solvedIs('d'), onSolve: (_s, r) => (r.solveFor = 'd'), onUnsolve: (_s, r) => (r.solveFor = 'c'),
        help: 'Gap between the cover (or the electrode) and the target. Click ◎ to find the distance from a measured capacitance.',
      },
      { kind: 'select', key: 'matM', label: 'Gap medium', options: matOpts, apply: matApply('em'), help: 'What fills the gap: air, or a liquid for level sensing.' },
      { kind: 'number', key: 'em', symbol: 'ε_m', label: 'Medium εr', suffix: '', min: 1, max: 200, limitNote: 'No material has a relative permittivity below 1 (vacuum); water, at about 80, is near the top of common materials.', help: 'Relative permittivity of the medium in the gap.' },
      { kind: 'select', key: 'matC', label: 'Cover', options: matOpts, apply: matApply('ec'), help: 'Material of a cover or enclosure wall over the electrode.' },
      { kind: 'number', key: 'tc', symbol: 't_c', label: 'Cover thickness', units: U_THIN, unitKey: 'tcUnit', min: 0, max: 0.1, help: 'Thickness of the cover over the electrode; 0 for none. It adds t/εr to the distance.' },
      { kind: 'number', key: 'ec', symbol: 'ε_c', label: 'Cover εr', suffix: '', min: 1, max: 200, visible: (_s, r) => r.tc > 0, help: 'Relative permittivity of the cover.' },
      { kind: 'select', key: 'matT', label: 'Target layer', options: matOpts, apply: matApply('et'), help: 'A dielectric layer on the grounded target (a plastic part on a metal conveyor, a film). Leave the thickness 0 for a bare metal target.' },
      { kind: 'number', key: 'tt', symbol: 't_t', label: 'Layer thickness', units: U_THIN, unitKey: 'ttUnit', min: 0, max: 1, help: 'Thickness of the dielectric layer on the target; 0 for a bare metal target.' },
      { kind: 'number', key: 'et', symbol: 'ε_t', label: 'Layer εr', suffix: '', min: 1, max: 200, visible: (_s, r) => r.tt > 0, help: 'Relative permittivity of the target layer.' },
      {
        kind: 'number', key: 'c', symbol: 'C_s', label: 'Sensor capacitance', units: U_C, unitKey: 'cUnit', min: 1e-18, max: 1e-6,
        solvable: true, solvedWhen: (_s, r) => r.solveFor === 'c', onSolve: (_s, r) => (r.solveFor = 'c'), onUnsolve: (_s, r) => (r.solveFor = 'd'),
        help: 'Capacitance between the electrode and the grounded target. An input when solving for the distance or the electrode size.',
      },
    ],
  },
  {
    kind: 'section',
    title: 'Readout',
    fields: [
      { kind: 'select', key: 'readout', label: 'Readout', options: [{ value: 'cdc', label: 'Capacitance-to-digital (CDC)' }, { value: 'rc', label: 'RC oscillator + counter' }, { value: 'lc', label: 'LC oscillator + counter' }], help: 'A CDC (FDC1004, AD7745) reports capacitance directly; an oscillator turns it into a frequency that a counter measures.' },
      { kind: 'number', key: 'cp', symbol: 'C_p', label: 'Parasitic C', units: U_C, unitKey: 'cpUnit', min: 0, max: 1e-6, help: 'Capacitance of the trace or cable to ground, in parallel with the sensor. A driven guard or shield hides it from the reading.' },
      { kind: 'number', key: 'sigC', symbol: 'σ_C', label: 'CDC noise (rms)', units: U_C, unitKey: 'sigCUnit', min: 0, max: 1e-9, visible: (_s, r) => r.readout === 'cdc', help: 'Rms noise of one reading. FDC1004: 33.2 aF/√Hz at 100 S/s, about 0.2–0.3 fF rms; AD7745: about 4 aF/√Hz.' },
      { kind: 'number', key: 'cdcRange', symbol: 'C_FS', label: 'CDC range (±)', units: U_C, unitKey: 'cdcRangeUnit', min: 1e-15, max: 1e-6, visible: (_s, r) => r.readout === 'cdc', help: 'Input range around the offset: ±15 pF for the FDC1004.' },
      { kind: 'number', key: 'cdcOff', symbol: 'C_off', label: 'Max. offset', units: U_C, unitKey: 'cdcOffUnit', min: 0, max: 1e-6, visible: (_s, r) => r.readout === 'cdc', help: 'Largest fixed capacitance the CDC can subtract: 100 pF for the FDC1004.' },
      { kind: 'number', key: 'rOsc', symbol: 'R', label: 'Timing resistor', units: withDefault(U_OHM, 'MΩ'), unitKey: 'rOscUnit', min: 1, max: 1e10, visible: (_s, r) => r.readout === 'rc', help: 'Resistor that charges the sensor capacitance.' },
      { kind: 'number', key: 'kOsc', symbol: 'k', label: 'Circuit constant', suffix: '', min: 0.01, max: 100, visible: (_s, r) => r.readout === 'rc', help: 'f = 1/(k·R·C): 2·ln 2 = 1.386 for a CMOS 555 whose output charges C through R (thresholds V_CC/3 and 2V_CC/3); 2·ln((V_DD−V_T−)/(V_DD−V_T+)·V_T+/V_T−) for a Schmitt inverter.' },
      { kind: 'number', key: 'lOsc', symbol: 'L', label: 'Tank inductor', units: U_IND, unitKey: 'lOscUnit', min: 1e-9, max: 1, visible: (_s, r) => r.readout === 'lc', help: 'Inductor of the LC tank. 18 µH with a 33 pF tank capacitor is an example value, not a data-sheet one: choose them for the converter’s frequency range.' },
      { kind: 'number', key: 'cTank', symbol: 'C_tank', label: 'Tank capacitor', units: U_C, unitKey: 'cTankUnit', min: 0, max: 1e-6, visible: (_s, r) => r.readout === 'lc', help: 'Fixed capacitor across the inductor; the sensor capacitance adds to it. It sets the base frequency and dilutes the change, like C_p.' },
      { kind: 'number', key: 'tg', symbol: 't_g', label: 'Gate time', units: U_T, unitKey: 'tgUnit', min: 1e-6, max: 100, visible: (_s, r) => r.readout !== 'cdc', help: 'Time the counter counts oscillator cycles; the frequency resolution is ±1 count, 1/t_g.' },
    ],
  },
];

const fC = (c: number, d = 4) => si(c, 'F', d);
const fmm = (m: number, d = 4) => si(m, 'm', d);
const finite = (name: string, v: unknown): number => {
  if (typeof v !== 'number' || !Number.isFinite(v)) throw new InputError(`${name} is not a number.`, [`${name} needs a finite number, such as 5, 2.5m or 0.1.`]);
  return v;
};
const PP_TXT = 'The electrode and the grounded target form a capacitor. With layers in between, each adds its thickness divided by its permittivity to the distance:';
const PP_EQ = { eq: 'C = ε₀ × A / (t_c/ε_c + d/ε_m + t_t/ε_t)' };

export function compute(st: CapState): CalcReport {
  try {
    return run(st);
  } catch (e) {
    return { ...errorReport(ID, e), solveFor: st.solveFor };
  }
}
function fail(msg: string, detail: ErrorDetailItem[], s: CapState): CalcReport {
  return failReport(ID, msg, detail, { solveFor: s.solveFor });
}

function run(st: CapState): CalcReport {
  const s: CapState = { ...st };
  if (!['c', 'd', 'size'].includes(s.solveFor)) throw new InputError(`Unknown solve-for choice "${String(s.solveFor)}".`, ['Click ◎ beside the capacitance, the distance or the electrode size to choose what to solve for.']);
  const shape = s.shape === 'rect' ? 'rect' : 'disc';
  const guard = s.guard === 'bare' || s.guard === 'ideal' ? s.guard : 'guarded';
  const stack: Stack = { tc: finite('Cover thickness', s.tc), ec: finite('Cover εr', s.ec), em: finite('Medium εr', s.em), tt: finite('Layer thickness', s.tt), et: finite('Layer εr', s.et) };
  if (!(stack.em >= 1) || !(stack.ec >= 1) || !(stack.et >= 1)) throw new InputError('Relative permittivities cannot be below 1.', ['Vacuum has a relative permittivity of 1 and every material is higher (air 1.0006, plastics 2–4, glass 4–8, water 80).']);
  if (stack.tc < 0 || stack.tt < 0) throw new InputError('Layer thicknesses cannot be negative.', ['Enter 0 for no cover or a bare metal target.']);
  const g = finite('Guard gap', s.g);
  const gw = finite('Guard width', s.gw);
  let w = finite(shape === 'disc' ? 'Diameter' : 'Width', s.w);
  const l = finite('Length', s.l);
  let d = finite('Distance', s.d);
  const geo = (ww: number): Geometry => ({ shape, w: ww, l, guard, g });
  if (s.solveFor !== 'size' && !(w > 0)) throw new InputError(`${shape === 'disc' ? 'Diameter' : 'Width'} must be more than 0.`, [PP_TXT, PP_EQ, 'An electrode with no area has no capacitance to the target.']);
  if (shape === 'rect' && !(l > 0)) throw new InputError('Length must be more than 0.', [PP_TXT, PP_EQ, 'An electrode with no area has no capacitance to the target.']);
  if (s.solveFor !== 'd' && !(d > 0)) throw new InputError('Distance must be more than 0.', [PP_TXT, PP_EQ, 'At zero distance the electrode touches the target and the capacitance would be infinite (or the cover sets the distance: enter it as the cover).']);

  if (s.solveFor === 'c') s.c = capacitance(geo(w), stack, d);
  else {
    const target = finite('Sensor capacitance', s.c);
    if (!(target > 0)) throw new InputError('Sensor capacitance must be more than 0.', [PP_TXT, PP_EQ, 'Every electrode has some capacitance to the target. Enter the measured value (without the parasitic capacitance).']);
    if (s.solveFor === 'd') {
      const dMin = 1e-7;
      const dMax = 10;
      const cMax = capacitance(geo(w), stack, dMin);
      const cMin = capacitance(geo(w), stack, dMax);
      if (target > cMax) {
        const layer = stack.tc > 0 || stack.tt > 0;
        return fail(`The capacitance (${fC(target)}) is more than this electrode can reach${layer ? ' through the layers' : ''} (${fC(cMax)}).`, [
          PP_TXT,
          PP_EQ,
          layer ? `Even with the gap closed, the layers keep the plates ${fmm(dEq(0, stack), 3)} apart (air-equivalent), which caps the capacitance.` : 'The capacitance only grows without limit as the gap closes; this value would need a gap below 0.1 µm.',
          'Check the reading for the parasitic capacitance (subtract it), or the electrode size and the layer permittivities.',
        ], s);
      }
      if (target < cMin) {
        const self = guard === 'bare' && shape === 'disc';
        return fail(
          self ? `The capacitance (${fC(target)}) is below the electrode’s own capacitance to distant surroundings (${fC(cMin)}).` : `The capacitance (${fC(target)}) is so small the target would be more than 10 m away.`,
          [
            self
              ? 'An unguarded disc keeps a capacitance of 8·ε₀·R (times the medium’s εr) even when the target is far away: its field lines then end on the distant surroundings. A reading below that cannot come from this electrode.'
              : 'For a guarded or ideal plate the capacitance falls as 1/d, so a tiny value means a huge distance, where the parallel-plate model no longer applies.',
            'Check the reading (perhaps it is in fF, not pF) and the electrode size.',
          ],
          s,
        );
      }
      d = brent((x) => capacitance(geo(w), stack, x) - target, dMin, dMax, 1e-15);
      s.d = d;
    } else {
      const wMin = 1e-5;
      const wMax = 2;
      const cLo = capacitance(geo(wMin), stack, d);
      const cHi = capacitance(geo(wMax), stack, d);
      if (target < cLo || target > cHi)
        return fail(`No electrode between ${fmm(wMin, 2)} and ${fmm(wMax, 2)} gives ${fC(target)} at ${fmm(d, 3)}.`, [
          PP_TXT,
          PP_EQ,
          target > cHi ? `Even a ${fmm(wMax, 2)} electrode only reaches ${fC(cHi)} at this distance. Reduce the distance or the target capacitance.` : `Even a ${fmm(wMin, 2)} electrode has ${fC(cLo)} (its fringing or the guard gap). Lower the target or the guard gap.`,
        ], s);
      w = brent((x) => capacitance(geo(x), stack, d) - target, wMin, wMax, 1e-15);
      s.w = w;
    }
  }
  const G = geo(w);
  const c = s.solveFor === 'c' ? s.c : capacitance(G, stack, d);
  const slope = dCdd(G, stack, d);
  const de = dEq(d, stack);
  const aEff = areaEff(G);
  const cIdeal = (EPS0 * areaEff({ ...G, guard: 'ideal' })) / de;
  const cGuard = (EPS0 * areaEff({ ...G, guard: 'guarded' })) / de;
  const cBare = shape === 'disc' ? stack.em * cDiscOverPlane(w / 2, de * stack.em) : null;

  // readout
  const cp = finite('Parasitic C', s.cp);
  const cSeen = guard === 'guarded' ? c : c + cp;
  const report: CalcReport = { ...emptyReport(ID), solveFor: s.solveFor };
  const { warnings, notes } = report;
  const item = (key: string, label: string, value: number | string | null, unit: string, display: string, extra: Partial<ResultItem> = {}): ResultItem => ({ key, label, value, unit, display, ...extra });
  const pf = (x: number) => `${(x * 1e12 * 1e-3).toPrecision(4)} pF/mm`;
  let resolution: number | null = null;
  const rd: ResultItem[] = [];
  let readCard: ResultItem;
  if (s.readout === 'cdc') {
    const sig = finite('CDC noise', s.sigC);
    resolution = sig > 0 ? sig / Math.abs(slope) : 0;
    if (!Number.isFinite(resolution)) resolution = null;
    const range = finite('CDC range', s.cdcRange);
    const off = finite('Max. offset', s.cdcOff);
    readCard = item('reading', 'CDC reading', cSeen, 'F', fC(cSeen), { primary: true, note: guard === 'guarded' ? 'sensor only (C_p driven by the guard)' : `sensor + C_p ${fC(cp, 3)}`, tone: cSeen > off + range ? 'fail' : '' });
    rd.push(item('dC', 'ΔC for 1 µm', Math.abs(slope) * 1e-6, 'F', fC(Math.abs(slope) * 1e-6, 3), { group: 'Readout' }));
    if (cSeen > off + range) warnings.push(`The CDC sees ${fC(cSeen, 3)}, beyond its offset plus range (${fC(off + range, 3)}): the reading saturates. Shrink the electrode, shorten the trace, or drive a shield to hide C_p.`);
  } else {
    const tg = finite('Gate time', s.tg);
    const df = 1 / tg;
    let f: number;
    let cTankSeen = 0;
    let dfdC: number;
    if (s.readout === 'rc') {
      const k = finite('Circuit constant', s.kOsc);
      const r = finite('Timing resistor', s.rOsc);
      f = fRc(k, r, cSeen);
      dfdC = -f / cSeen;
      rd.push(item('period', 'Period', 1 / f, 's', si(1 / f, 's', 4), { group: 'Readout' }));
    } else {
      const L = finite('Tank inductor', s.lOsc);
      // the tank capacitor is in parallel with the sensor (and C_p when unguarded)
      cTankSeen = finite('Tank capacitor', s.cTank);
      f = fLc(L, cSeen + cTankSeen);
      dfdC = -f / (2 * (cSeen + cTankSeen));
    }
    const dfdd = dfdC * slope;
    resolution = Math.abs(df / dfdd);
    if (!Number.isFinite(resolution)) resolution = null;
    readCard = item('freq', 'Oscillator frequency', f, 'Hz', si(f, 'Hz', 5), { primary: true, note: `${guard === 'guarded' ? 'C_s' : 'C_s + C_p'}${cTankSeen ? ' + C_tank' : ''} = ${fC(cSeen + cTankSeen, 3)}` });
    rd.push(
      item('dfdd', 'Frequency change', dfdd, 'Hz/m', `${si(dfdd * 1e-3, 'Hz', 4)}/mm`, { symbol: 'df/dd', group: 'Readout' }),
      item('counts', 'Counts per gate', f * tg, '', `${Math.round(f * tg)}`, { group: 'Readout', note: `±1 count = ${si(df, 'Hz', 3)}` }),
    );
    if (f * tg < 100) warnings.push(`Only ${Math.round(f * tg)} oscillator cycles per gate: the ±1 count error is ${((100 / (f * tg)) | 0) || '<1'} % of the reading. Lengthen the gate time or count a reference clock over many periods.`);
    if (guard !== 'guarded' && cp > 0) notes.push(`C_p (${fC(cp, 3)}) is in parallel with the sensor, so the oscillator’s relative change per mm shrinks by C_s/(C_s + C_p) = ${(c / cSeen).toFixed(3)}.`);
  }

  const res: ResultItem[] = [];
  const cCard = item('c', 'Sensor capacitance', c, 'F', fC(c), { symbol: 'C_s', note: guard === 'ideal' ? 'ideal plate' : guard === 'guarded' ? 'guarded' : shape === 'disc' ? 'with fringing' : 'ideal plate (no fringing formula)' });
  const dCard = item('d', 'Distance', d, 'm', fmm(d), { symbol: 'd' });
  const wCard = item('w', shape === 'disc' ? 'Electrode diameter' : 'Electrode width', w, 'm', fmm(w), { symbol: shape === 'disc' ? 'D' : 'W' });
  const solvedCard = s.solveFor === 'c' ? cCard : s.solveFor === 'd' ? dCard : wCard;
  res.push({ ...solvedCard, solved: true, primary: true });
  if (s.solveFor !== 'c') res.push({ ...cCard, key: 'cCheck', primary: true });
  res.push(
    item('slope', 'Sensitivity', slope, 'F/m', pf(slope), { symbol: 'dC/dd', primary: true, note: `${((100 * Math.abs(slope) * 1e-3) / c).toPrecision(3)} % of C_s per mm` }),
    item('resolution', 'Distance resolution', resolution, 'm', resolution === null ? '— (C no longer changes with d)' : resolution ? fmm(resolution, 3) : '0 (no noise given)', { symbol: 'Δd', primary: true, note: s.readout === 'cdc' ? 'rms, CDC noise ÷ dC/dd' : '±1 count ÷ df/dd' }),
    readCard!,
  );
  const gg = (group: string) => ({ group });
  res.push(
    ...(s.solveFor === 'c' ? [] : [{ ...(s.solveFor === 'd' ? wCard : dCard), ...gg('Geometry') }]),
    item('aEff', 'Effective area', aEff, 'm²', `${(aEff * 1e6).toPrecision(4)} mm²`, { symbol: 'A_eff', ...gg('Geometry'), note: guard === 'guarded' ? 'to the middle of the guard gap' : '' }),
    item('dEq', 'Air-equivalent distance', de, 'm', fmm(de), { symbol: 'd_eq', ...gg('Geometry'), note: 'Σ t/εr' }),
    item('cIdeal', 'Ideal plate (bare area)', cIdeal, 'F', fC(cIdeal), { ...gg('Guard effect') }),
    item('cGuard', 'With guard ring', cGuard, 'F', fC(cGuard), { ...gg('Guard effect') }),
    ...(cBare !== null ? [item('cBare', 'Without guard (fringing)', cBare, 'F', fC(cBare), { ...gg('Guard effect'), note: `fringing adds ${(((cBare - cIdeal) / cIdeal) * 100).toFixed(1)} %` })] : []),
    ...rd,
  );
  report.results = res;

  // warnings
  if (guard === 'guarded' && g > de / 5) warnings.push(`The guard gap (${fmm(g, 3)}) is more than a fifth of the distance (${fmm(de, 3)} air-equivalent): the half-gap rule overstates the area. The true capacitance lies between ${fC(cIdeal, 3)} (bare area) and ${fC(cGuard, 3)}. Narrow the gap.`);
  if (guard === 'guarded' && gw < 2 * de) warnings.push(`The guard ring (${fmm(gw, 3)}) is narrower than twice the distance: the fringing at its outer edge bends the field over the electrode. Widen the guard to at least ${fmm(2 * de, 2)}.`);
  if (guard === 'bare' && shape === 'rect') warnings.push('There is no closed-form fringing formula for a rectangular plate: the result is the ideal parallel-plate value and underestimates the capacitance. Add a guard ring, or use a disc of the same area for an estimate.');
  if (guard === 'ideal' && cBare !== null && cBare > 1.05 * cIdeal) warnings.push(`At this distance fringing adds ${(((cBare - cIdeal) / cIdeal) * 100).toFixed(0)} % to an unguarded disc (${fC(cBare, 3)}): the ideal-plate value is only a lower bound. Use a guard ring or pick “No guard”.`);
  if (guard === 'bare' && (stack.tc > 0 || stack.tt > 0)) notes.push('With layers, the fringing of the unguarded disc is computed at the air-equivalent distance: an approximation (the fringing field partly runs outside the layers).');
  // far away an unguarded disc's capacitance levels off at its self-capacitance: the slope can round to zero
  if (resolution === null) warnings.push('At this distance the capacitance no longer changes measurably with the distance (it has levelled off at the electrode’s self-capacitance), so the distance cannot be resolved. Move closer or use a larger, guarded electrode.');
  if (de > 0.5 * w) notes.push(`The distance is a large fraction of the electrode size: the target must be well wider than the electrode plus a few distances, or its edges and the surroundings take a large share of the field.`);
  notes.push('The target is a grounded conductor (or a dielectric layer on one) much wider than the electrode. A floating or small target couples through stray capacitances instead.');

  report.summary = `${shape === 'disc' ? `Ø${fmm(w, 3)}` : `${fmm(w, 3)} × ${fmm(l, 3)}`} electrode, ${guard === 'guarded' ? 'guarded' : guard === 'bare' ? 'no guard' : 'ideal'}, at ${fmm(d, 3)} → ${fC(c, 4)}, ${pf(slope)}`;
  report.details = { c, d, w, slope, dEq: de, aEff, cIdeal, cGuard, cBare, cSeen, resolution };
  report.graphs = graphs(G, stack, d, c, s, cp);
  return report;
}

function graphs(G: Geometry, stack: Stack, d: number, c: number, s: CapState, cp: number): GraphSpec[] {
  const n = 121;
  const lo = Math.max(1e-7, d / 10);
  const hi = Math.min(10, d * 10);
  const ds = Array.from({ length: n }, (_, i) => lo * (hi / lo) ** (i / (n - 1)));
  const mm = (m: number) => m * 1e3;
  const pF = (f: number) => f * 1e12;
  const ideal = (x: number) => (EPS0 * areaEff({ ...G, guard: 'ideal' })) / dEq(x, stack);
  const cs = ds.map((x) => capacitance(G, stack, x));
  const series = [{ label: 'C_s', x: ds.map(mm), y: cs.map(pF), axis: 'c', width: 2.2 }];
  if (G.guard !== 'ideal') series.push({ label: 'Ideal plate (bare area)', x: ds.map(mm), y: ds.map((x) => pF(ideal(x))), axis: 'c', color: '#9a8f7a', width: 1.4, dash: [4, 3] } as any);
  const g1: GraphSpec = {
    id: 'c-vs-d',
    title: 'Capacitance vs distance',
    subtitle: G.guard === 'bare' && G.shape === 'disc' ? 'Unguarded disc: fringing keeps C above the ideal plate and levels off at the self-capacitance' : 'C ∝ 1/d_eq for a guarded or ideal electrode',
    x: { label: 'Distance', unit: 'mm', log: true },
    y: [{ id: 'c', label: 'Sensor capacitance', unit: 'pF', log: true }],
    series,
    markers: [{ x: mm(d), y: pF(c), axis: 'c', label: si(c, 'F', 3) }],
  };
  const resAt = (x: number) => {
    const sl = Math.abs(dCdd(G, stack, x));
    if (s.readout === 'cdc') return s.sigC / sl;
    const cc = capacitance(G, stack, x) + (G.guard === 'guarded' ? 0 : cp);
    const ct = cc + (s.readout === 'lc' ? s.cTank : 0);
    const dfdC = s.readout === 'rc' ? 1 / (s.kOsc * s.rOsc * cc * cc) : fLc(s.lOsc, ct) / (2 * ct);
    return 1 / s.tg / (dfdC * sl);
  };
  const rs = ds.map(resAt);
  const g2: GraphSpec | null = rs.every((v) => v > 0 && Number.isFinite(v))
    ? {
        id: 'resolution-vs-d',
        title: 'Distance resolution vs distance',
        subtitle: s.readout === 'cdc' ? 'CDC noise ÷ |dC/dd|: resolution worsens roughly as d²' : '±1 count ÷ |df/dd|',
        x: { label: 'Distance', unit: 'mm', log: true },
        y: [{ id: 'r', label: 'Resolution', unit: 'µm', log: true }],
        series: [{ label: 'Δd', x: ds.map(mm), y: rs.map((v) => v * 1e6), axis: 'r', width: 2.2 }],
        markers: [{ x: mm(d), y: resAt(d) * 1e6, axis: 'r', label: si(resAt(d), 'm', 3) }],
      }
    : null;
  return g2 ? [g1, g2] : [g1];
}

export const def: CalcDef<CapState> = {
  id: ID,
  version: '0.1.1',
  method:
    'Parallel-plate capacitance through series layers, C = ε₀A/Σ(t/εr); guard ring by the half-gap rule (effective electrode to mid-gap; Baxter, Capacitive Sensors, 1997); unguarded disc over a grounded plane by images from the two-disc series of Reichert & Ristivojevic (Phys. Rev. Research 2, 013289, 2020; Kirchhoff 1877 plus higher terms), < 0.03 % against Love’s equation; distance resolution = CDC noise ÷ |dC/dd|, or ±1 count ÷ |df/dd| for RC (f = 1/kRC) and LC (f = 1/2π√(L(C_tank + C))) oscillators.',
  fields,
  defaults,
  solve: {
    default: 'c',
    analysis: 'c',
    options: [
      { key: 'c', label: 'Capacitance from the distance' },
      { key: 'd', label: 'Distance from a measured capacitance' },
      { key: 'size', label: 'Electrode size for a target capacitance' },
    ],
  },
  compute,
  sync: (s) => {
    for (const [mk, ek] of [['matM', 'em'], ['matC', 'ec'], ['matT', 'et']] as const) {
      const m = MATS[s[mk]];
      if (m && Math.abs(s[ek] - m.er) > 1e-9) s[mk] = 'custom';
      if (!m && s[mk] !== 'custom') s[mk] = 'custom';
    }
  },
  examples: [
    { id: 'default', label: 'Ø20 mm guarded electrode, 5 mm from a grounded target, FDC1004-class CDC', state: defaults() },
    { id: 'touch', label: 'Touch key: Ø12 mm pad under 2 mm glass, finger as grounded target', state: { ...defaults(), w: 12e-3, guard: 'bare', d: 0.1e-3, matC: 'glass', tc: 2e-3, ec: 4.6, cp: 5e-12 } },
    { id: 'bare-far', label: 'Unguarded Ø20 mm disc at 20 mm: fringing is most of the capacitance', state: { ...defaults(), guard: 'bare', d: 20e-3 } },
    { id: 'read-d', label: 'Distance from a reading of 0.9 pF (solve d)', state: { ...defaults(), solveFor: 'd', c: 0.9e-12 } },
    { id: 'size', label: 'Electrode for 1 pF at 3 mm through 1.5 mm polycarbonate (solve D)', state: { ...defaults(), solveFor: 'size', d: 3e-3, matC: 'pc', tc: 1.5e-3, ec: 3.0, c: 1e-12 } },
    { id: 'lc', label: 'LC oscillator (example tank 18 µH ∥ 33 pF) on an unguarded 10 × 30 mm pad, 1 ms gate', state: { ...defaults(), shape: 'rect', w: 10e-3, l: 30e-3, guard: 'bare', d: 2e-3, readout: 'lc', lOsc: 18e-6, cTank: 33e-12, cp: 33e-12, tg: 1e-3 } },
  ],
};
