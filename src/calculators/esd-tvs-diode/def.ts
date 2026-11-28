/** ESD TVS diode — calculator definition (inputs, solve-for, report). DOM-free. */

import type { CalcDef, CalcReport, ErrorDetailItem, GraphSpec, ResultItem, TableSpec } from '@/core/calc/types';
import { InputError, emptyReport, errorReport, failReport } from '@/core/calc/types';
import { brent } from '@/core/calc/solve';
import type { FieldSpec } from '@/core/form/form';
import { si } from '@/core/units';
import { U_CAP, U_FREQ, U_IND, withDefault } from '@/core/unitsets';
import { type ClampParams, V_REF, WAVE, esdEnergy, iec4kV, lineLoading, peakAtIc, surgeEnergy, vIcAt, waveform } from './model';

export const ID = 'emc/esd-tvs-diode';

/** IEC 61000-4-2 Table 1 test levels (V). */
export const LEVELS: Record<'contact' | 'air', Record<string, number>> = {
  contact: { '1': 2000, '2': 4000, '3': 6000, '4': 8000 },
  air: { '1': 2000, '2': 4000, '3': 8000, '4': 15000 },
};

export interface TvsPreset {
  vrwm: number;
  vbr: number;
  rdyn: number;
  cj: number;
  ileak: number;
  ipp: number;
  ppp: number;
  ratC: number;
  ratA: number;
  /** bidirectional (back-to-back) TVS */
  bidir: boolean;
}
/** TI datasheet values: V_BR minimum, R_dyn typical (TLP fit, worse direction), C typical, I_leak maximum, 8/20 ratings, IEC ratings. */
export const PRESETS: Record<string, TvsPreset | null> = {
  Custom: null,
  'TI ESD2CANFD24-Q1 · 24 V · 2.5 pF': { vrwm: 24, vbr: 25.5, rdyn: 0.45, cj: 2.5e-12, ileak: 50e-9, ipp: 3.5, ppp: 133, ratC: 25e3, ratA: 25e3, bidir: true },
  'TI TPD1E10B06 · 5.5 V · 12 pF': { vrwm: 5.5, vbr: 6, rdyn: 0.38, cj: 12e-12, ileak: 100e-9, ipp: 6, ppp: 90, ratC: 30e3, ratA: 30e3, bidir: true },
  'TI TPD4E05U06 · 5.5 V · 0.5 pF': { vrwm: 5.5, vbr: 6.5, rdyn: 0.8, cj: 0.5e-12, ileak: 10e-9, ipp: 2.5, ppp: 40, ratC: 12e3, ratA: 15e3, bidir: false },
};

export type Solve = 'vPk' | 'vEsd' | 'rdyn' | 'lStub';

export interface TvsState extends TvsPreset {
  solveFor: Solve;
  mode: 'contact' | 'air';
  level: '1' | '2' | '3' | '4' | 'x';
  vEsd: number;
  vEsdUnit: string;
  preset: string;
  rdynUnit: string;
  cjUnit: string;
  ileakUnit: string;
  ratCUnit: string;
  ratAUnit: string;
  vWork: number;
  lStub: number;
  lStubUnit: string;
  metric: 'peak' | 't30';
  vAbs: number;
  vPk: number;
  fSig: number;
  fSigUnit: string;
  z0: number;
  iSurge: number | null;
}

const P0 = 'TI ESD2CANFD24-Q1 · 24 V · 2.5 pF';

export const defaults = (): TvsState => ({
  solveFor: 'vPk',
  mode: 'contact',
  level: '4',
  vEsd: 8000,
  vEsdUnit: 'kV',
  preset: P0,
  ...(PRESETS[P0] as TvsPreset),
  rdynUnit: 'Ω',
  cjUnit: 'pF',
  ileakUnit: 'nA',
  ratCUnit: 'kV',
  ratAUnit: 'kV',
  vWork: 12,
  lStub: 1e-9,
  lStubUnit: 'nH',
  metric: 't30',
  vAbs: 58,
  vPk: 32.5,
  fSig: 5e6,
  fSigUnit: 'MHz',
  z0: 60,
  iSurge: null,
});

const U_KV: Record<string, number> = { kV: 1e3, V: 1 };
const U_R: Record<string, number> = { 'Ω': 1, 'mΩ': 1e-3 };
const U_LEAK: Record<string, number> = { nA: 1e-9, 'µA': 1e-6, pA: 1e-12, mA: 1e-3 };
const METRIC = { peak: 'whole pulse', t30: 'at 30 ns' } as const;

const toAnalysis = (s: Record<string, any>) => {
  if (s.solveFor === 'vEsd') s.solveFor = 'vPk';
};

const fields: FieldSpec[] = [
  {
    kind: 'section',
    title: 'ESD test (IEC 61000-4-2)',
    fields: [
      {
        kind: 'select',
        key: 'mode',
        label: 'Discharge',
        options: [
          { value: 'contact', label: 'Contact' },
          { value: 'air', label: 'Air' },
        ],
        apply: (v: 'contact' | 'air', s) => {
          if (s.level !== 'x') s.vEsd = LEVELS[v][s.level];
          toAnalysis(s);
        },
        help: 'Contact discharge (to metal, the reference method) or air discharge (to insulating surfaces). The standard defines the current only for contact; air is estimated with the same waveform at the air voltage.',
      },
      {
        kind: 'select',
        key: 'level',
        label: 'Test level',
        options: [
          { value: '1', label: 'Level 1' },
          { value: '2', label: 'Level 2' },
          { value: '3', label: 'Level 3' },
          { value: '4', label: 'Level 4' },
          { value: 'x', label: 'Custom (x)' },
        ],
        apply: (v: string, s) => {
          if (v !== 'x') s.vEsd = LEVELS[s.mode as 'contact' | 'air'][v];
          toAnalysis(s);
        },
        help: 'Table 1: contact 2 / 4 / 6 / 8 kV, air 2 / 4 / 8 / 15 kV. Most products need level 4 at user-accessible ports.',
      },
      { kind: 'number', key: 'vEsd', symbol: 'V_ESD', label: 'Test voltage', units: U_KV, unitKey: 'vEsdUnit', solvable: true, min: 100, max: 50e3, help: 'Charge voltage of the ESD gun (150 pF, 330 Ω). Solve (◎) for the highest level that keeps the IC voltage at the target below.' },
    ],
  },
  {
    kind: 'section',
    title: 'TVS diode',
    fields: [
      {
        kind: 'select',
        key: 'preset',
        label: 'Part',
        options: Object.keys(PRESETS),
        apply: (v, s) => {
          const p = PRESETS[v];
          if (p) Object.assign(s, p);
        },
        help: 'TI datasheet values: breakdown minimum, dynamic resistance from the TLP fit, capacitance typical, leakage maximum, 8/20 µs and IEC ratings.',
      },
      { kind: 'number', key: 'vrwm', symbol: 'V_RWM', label: 'Standoff voltage', unit: 'V', min: 0.5, max: 600, help: 'Reverse working (standoff) voltage: the highest voltage the TVS blocks with only leakage flowing. Must be at least the signal’s working voltage.' },
      { kind: 'number', key: 'vbr', symbol: 'V_BR', label: 'Breakdown voltage', unit: 'V', min: 0.5, max: 700, help: 'Where the TVS starts to conduct (datasheet minimum, at 1–10 mA). For a snapback device enter its holding voltage.' },
      { kind: 'number', key: 'rdyn', symbol: 'R_dyn', label: 'Dynamic resistance', units: U_R, unitKey: 'rdynUnit', solvable: true, min: 0, max: 100, help: 'Slope of the TLP curve (datasheets fit it between about 10 and 20 A). Solve (◎) for the largest R_dyn that meets the target.' },
      { kind: 'toggle', key: 'bidir', label: 'Bidirectional', help: 'Back-to-back TVS that clamps both polarities alike (drawn as two diodes). The page analyses the positive strike either way; a unidirectional TVS clamps the negative strike at about a diode drop plus R_dyn·I.' },
      { kind: 'number', key: 'cj', symbol: 'C_j', label: 'Capacitance', units: U_CAP, unitKey: 'cjUnit', min: 0, max: 1e-6, help: 'I/O capacitance at the working bias. It loads the signal line.' },
      { kind: 'number', key: 'ileak', symbol: 'I_R', label: 'Leakage', units: U_LEAK, unitKey: 'ileakUnit', min: 0, max: 0.1, help: 'Reverse leakage at the standoff voltage (datasheet maximum).' },
    ],
  },
  {
    kind: 'section',
    title: 'Protected line',
    note: 'Click ◎ to choose the unknown.',
    fields: [
      { kind: 'number', key: 'vWork', symbol: 'V_work', label: 'Working voltage', unit: 'V', min: 0, max: 600, help: 'Highest normal voltage on the line (signal high level, bus fault voltage you must survive without conducting).' },
      { kind: 'number', key: 'lStub', symbol: 'L_stub', label: 'Stub inductance', units: withDefault(U_IND, 'nH'), unitKey: 'lStubUnit', solvable: true, min: 0, max: 1e-6, onSolve: (_s, root) => (root.metric = 'peak'), help: 'Inductance of the path from the line through the TVS to ground: the trace stub plus the ground via, roughly 1 nH per mm. It adds L·di/dt (about 40 V per nH at 8 kV) during the rising edge. Solving (◎) for it judges the whole-pulse peak, where the stub matters.' },
      {
        kind: 'select',
        key: 'metric',
        label: 'Judge the IC voltage',
        options: [
          { value: 't30', label: 'At 30 ns (datasheet clamp)' },
          { value: 'peak', label: 'Whole pulse, incl. spike' },
        ],
        apply: (v, s) => {
          if (v === 't30' && s.solveFor === 'lStub') s.solveFor = 'vPk';
        },
        help: 'TVS datasheets compare the clamp voltage 30 ns into the IEC pulse; the first-nanosecond spike (L·di/dt and the first peak) is shared with the IC’s own ESD diodes. “Whole pulse” is the strict check.',
      },
      { kind: 'number', key: 'vAbs', symbol: 'V_IC,max', label: 'IC voltage limit', unit: 'V', min: 0.1, max: 2000, help: 'Highest voltage the protected pin survives: its absolute maximum rating is the safe choice (bus-fault-protected CAN transceivers tolerate ±58 V). For nanosecond pulses the IC maker may give a higher TLP limit.' },
      { kind: 'number', key: 'vPk', symbol: 'V_IC', label: 'Voltage at the IC', unit: 'V', solvable: true, min: -1e6, max: 1e6 /* a long stub drives the line negative at 30 ns, when the current is falling */, help: 'Calculated in analysis (by the chosen measure). When solving for another quantity this is the target voltage to design to, usually the IC voltage limit.' },
    ],
  },
  {
    kind: 'section',
    title: 'Signal',
    note: 'The TVS capacitance on a matched line.',
    fields: [
      { kind: 'number', key: 'fSig', symbol: 'f_sig', label: 'Signal frequency', units: withDefault(U_FREQ, 'MHz'), unitKey: 'fSigUnit', min: 1, max: 1e11, help: 'Highest important frequency: about half the bit rate (Nyquist) for data lines.' },
      { kind: 'number', key: 'z0', symbol: 'Z_0', label: 'Line impedance', unit: 'Ω', min: 1, max: 1000, help: 'Single-ended impedance to ground: 50 Ω, or half the differential impedance for a pair (45 Ω for USB, 60 Ω for CAN).' },
    ],
  },
  {
    kind: 'section',
    title: 'Ratings and surge',
    collapsed: true,
    note: 'Datasheet ratings; leave the surge current blank to skip it.',
    fields: [
      { kind: 'number', key: 'ratC', symbol: 'V_ESD,c', label: 'IEC rating, contact', units: U_KV, unitKey: 'ratCUnit', min: 0, max: 100e3, help: 'IEC 61000-4-2 contact-discharge rating of the TVS (datasheet ESD ratings table).' },
      { kind: 'number', key: 'ratA', symbol: 'V_ESD,a', label: 'IEC rating, air', units: U_KV, unitKey: 'ratAUnit', min: 0, max: 100e3, help: 'IEC 61000-4-2 air-gap rating of the TVS.' },
      { kind: 'number', key: 'ipp', symbol: 'I_PP', label: 'Peak pulse current', unit: 'A', min: 0.01, max: 1e4, help: 'IEC 61000-4-5 8/20 µs peak pulse current rating.' },
      { kind: 'number', key: 'ppp', symbol: 'P_PP', label: 'Peak pulse power', unit: 'W', min: 0.1, max: 1e6, help: '8/20 µs peak pulse power rating: the clamp voltage at I_PP times I_PP.' },
      { kind: 'number', key: 'iSurge', symbol: 'I_surge', label: 'Surge current', unit: 'A', optional: true, zeroHint: 'skip', min: 0, max: 1e4, help: 'Peak 8/20 µs current of an IEC 61000-4-5 surge test on this line (short-circuit current of the generator through its coupling network). Leave blank to skip.' },
    ],
  },
];

const fV = (v: number, d = 4) => si(v, 'V', d);
const fA = (v: number, d = 3) => si(v, 'A', d);
const fKV = (v: number) => si(v, 'V', 3);
const LABEL: Record<Solve, string> = { vPk: 'Voltage at the IC', vEsd: 'Highest test voltage', rdyn: 'Largest dynamic resistance', lStub: 'Largest stub inductance' };

function finite(name: string, v: unknown): number {
  if (typeof v !== 'number' || !Number.isFinite(v)) throw new InputError(`${name} is not a number.`, [`${name} needs a finite number, such as 8k, 25.5 or 1n.`]);
  return v;
}

/** The IC voltage by the chosen measure. */
export function icVoltage(p: ClampParams, metric: 'peak' | 't30'): number {
  return metric === 'peak' ? peakAtIc(p).v : vIcAt(p, WAVE.t10 + 30e-9);
}

export function compute(st: TvsState): CalcReport {
  try {
    return run(st);
  } catch (e) {
    return { ...errorReport(ID, e), solveFor: st.solveFor };
  }
}

function run(st: TvsState): CalcReport {
  const s: TvsState = { ...st };
  const k = s.solveFor;
  let vEsdCap = '';
  // at 30 ns the current is falling, so a longer stub lowers V_30: the stub is judged by the whole-pulse peak
  if (k === 'lStub') s.metric = 'peak';
  const fail = (msg: string, detail: ErrorDetailItem[]) => failReport(ID, msg, detail, { solveFor: k });
  const pos = (name: string, v: unknown, why: string) => {
    if (!(finite(name, v) > 0)) throw new InputError(`${name} must be more than 0.`, [why]);
  };
  const nonneg = (name: string, v: unknown, why: string) => {
    if (!(finite(name, v) >= 0)) throw new InputError(`${name} cannot be negative.`, [why]);
  };
  if (k !== 'vEsd') pos('Test voltage', s.vEsd, 'The test voltage is the ESD gun’s charge voltage, 2–8 kV contact or 2–15 kV air at the IEC levels.');
  pos('Standoff voltage', s.vrwm, 'The standoff voltage is the highest voltage the TVS blocks in normal operation, from its datasheet.');
  pos('Breakdown voltage', s.vbr, 'The breakdown voltage is where the TVS starts to conduct, from its datasheet (minimum value).');
  if (k !== 'rdyn') nonneg('Dynamic resistance', s.rdyn, 'The dynamic resistance is the slope of the TVS clamp curve, 0 Ω or more (typically 0.2–1 Ω).');
  nonneg('Capacitance', s.cj, 'The TVS capacitance is 0 or more, typically 0.3–30 pF.');
  nonneg('Leakage', s.ileak, 'The leakage current is 0 or more, from the datasheet.');
  nonneg('Working voltage', s.vWork, 'The working voltage is the highest normal signal voltage on the line, 0 V or more.');
  if (k !== 'lStub') nonneg('Stub inductance', s.lStub, 'The stub inductance is 0 or more: about 1 nH per millimetre of trace and via between the line and ground through the TVS.');
  pos('IC voltage limit', s.vAbs, 'The IC voltage limit is the highest voltage the protected pin survives, from the IC datasheet.');
  if (k !== 'vPk') pos('Voltage at the IC', s.vPk, 'When solving for another quantity, the voltage at the IC is the target to design to, usually the IC voltage limit.');
  pos('Signal frequency', s.fSig, 'The signal frequency is the highest important frequency on the line (about half the bit rate).');
  pos('Line impedance', s.z0, 'The line impedance is the single-ended impedance to ground the TVS loads, e.g. 50 Ω.');
  nonneg('IEC contact rating', s.ratC, 'The IEC ratings come from the TVS datasheet’s ESD table, 0 kV or more.');
  nonneg('IEC air rating', s.ratA, 'The IEC ratings come from the TVS datasheet’s ESD table, 0 kV or more.');
  pos('Peak pulse current', s.ipp, 'The 8/20 µs peak pulse current rating is on the TVS datasheet, from a fraction of an ampere to hundreds of amperes.');
  pos('Peak pulse power', s.ppp, 'The 8/20 µs peak pulse power rating is on the TVS datasheet.');
  if (s.iSurge != null) nonneg('Surge current', s.iSurge, 'The surge current is the 8/20 µs peak current, 0 A or more; leave the box blank to skip the surge check.');
  if (s.vrwm > s.vbr)
    return fail(`The standoff voltage (${fV(s.vrwm)}) cannot be above the breakdown voltage (${fV(s.vbr)}).`, [
      'A TVS blocks up to its standoff voltage and starts to conduct at its breakdown voltage, so the standoff is always the lower of the two (typically 10–20 % lower).',
      'Check both against the datasheet: the standoff is V_RWM, the breakdown V_BR (its minimum at 1–10 mA).',
    ]);
  const vc8 = s.ppp / s.ipp;
  if (vc8 < s.vbr)
    return fail(`The peak pulse power (${si(s.ppp, 'W', 3)}) at the peak pulse current (${fA(s.ipp)}) implies a clamp voltage (${fV(vc8, 3)}) below the breakdown voltage (${fV(s.vbr)}).`, [
      'The 8/20 µs rating is the clamp voltage at the peak pulse current times that current:',
      { eq: 'P_PP = V_C × I_PP' },
      `${si(s.ppp, 'W', 3)} / ${fA(s.ipp)} = ${fV(vc8, 3)}, but a TVS cannot clamp below where it starts to conduct. Check the two ratings and the breakdown voltage on the datasheet.`,
    ]);

  const P = (o: Partial<ClampParams> = {}): ClampParams => ({ v: s.vEsd, vbr: s.vbr, rdyn: s.rdyn, lStub: s.lStub, ...o });
  const m = (o: Partial<ClampParams> = {}) => icVoltage(P(o), s.metric);
  const what = METRIC[s.metric];

  // ── solve
  if (k !== 'vPk') {
    finite('Voltage at the IC', s.vPk);
    if (!(s.vPk > s.vbr))
      return fail(`The target voltage at the IC (${fV(s.vPk)}) must be above the TVS breakdown voltage (${fV(s.vbr)}).`, [
        'A TVS only conducts above its breakdown voltage, so during an ESD strike the line always rises above it, whatever the test level, dynamic resistance or layout:',
        { eq: 'V_IC = V_BR + R_dyn × I + L_stub × dI/dt' },
        `To fix it, choose a TVS with a lower breakdown voltage (but still a standoff above the working voltage, ${fV(s.vWork)}), or raise the target if the IC can take more.`,
      ]);
  }
  if (k === 'vEsd') {
    const per = m({ v: V_REF }) - s.vbr; // the excess over V_BR is proportional to the test voltage
    // A real answer even when the target is never reached: every test voltage up to the 50 kV the page
    // accepts passes. Report that (capped at 50 kV) with the reason, not an error.
    if (!(per > 0)) {
      vEsdCap =
        s.rdyn === 0 && s.lStub === 0
          ? 'With no dynamic resistance and no stub inductance the TVS is an ideal clamp: the IC never rises above the breakdown voltage, so every test level passes.'
          : s.metric === 't30'
            ? `At 30 ns the ESD current is falling, so the stub’s L·di/dt (${si(s.lStub, 'H', 3)}) pulls the IC voltage down by more than R_dyn·I adds: at 30 ns it stays at or below the breakdown voltage at every test level. Judge the whole pulse to see the stub’s spike.`
            : 'The IC voltage never rises above the breakdown voltage at any test level.';
      s.vEsd = 50e3;
    } else {
      s.vEsd = (V_REF * (s.vPk - s.vbr)) / per;
      if (s.vEsd > 50e3) {
        vEsdCap = `The IC stays below the target up to about ${fKV(s.vEsd)}, beyond every IEC 61000-4-2 level (15 kV air is the highest): clamp voltage does not limit the level; the TVS’s own IEC rating does.`;
        s.vEsd = 50e3;
      }
    }
    if (!vEsdCap && s.vEsd < 100)
      return fail(`The IC voltage would reach the target already at about ${fKV(s.vEsd)}, below the 100 V this calculator accepts.`, [
        'Even a tiny discharge drives the line past the target, because the target is only just above the breakdown voltage or the dynamic resistance or stub inductance is very large.',
        'Use a TVS with a lower breakdown voltage or dynamic resistance, shorten the stub, or raise the target.',
      ]);
  } else if (k === 'rdyn' || k === 'lStub') {
    const key = k;
    const lo = m({ [key]: 0 });
    if (lo >= s.vPk) {
      const other = key === 'rdyn' ? `the stub inductance (${si(s.lStub, 'H', 3)})` : `the dynamic resistance (${si(s.rdyn, 'Ω', 3)})`;
      return fail(`Even with ${key === 'rdyn' ? 'no dynamic resistance' : 'no stub inductance'} the voltage at the IC (${fV(lo)}) is above the target (${fV(s.vPk)}).`, [
        `During the ESD pulse the line rises to the breakdown voltage plus the drops across the dynamic resistance and the stub inductance. With ${key === 'rdyn' ? 'R_dyn' : 'L_stub'} at zero, ${other} and the breakdown voltage still give ${fV(lo)} ${what}.`,
        key === 'rdyn' ? 'To fix it, shorten the path through the TVS to ground (less stub inductance), lower the test level, or raise the target.' : 'To fix it, use a TVS with a lower breakdown voltage or dynamic resistance, or raise the target.',
      ]);
    }
    const hiX = key === 'rdyn' ? 100 : 1e-6;
    if (m({ [key]: hiX }) <= s.vPk)
      return fail(`The voltage at the IC stays below the target even with ${key === 'rdyn' ? 'a 100 Ω dynamic resistance' : 'a 1 µH stub'}.`, [
        'The target leaves so much room above the breakdown voltage that this quantity hardly matters.',
        'Lower the target to the IC’s real limit, or solve for the test voltage instead.',
      ]);
    s[key] = brent((x) => m({ [key]: x }) - s.vPk, 0, hiX, hiX * 1e-14);
  }

  const p = P();
  const kv = s.vEsd / V_REF;
  const ip = WAVE.ip * kv;
  const i30 = WAVE.i30 * kv;
  const i60 = WAVE.i60 * kv;
  const pk = peakAtIc(p);
  const vTvsPk = s.vbr + s.rdyn * ip;
  const v30 = vIcAt(p, WAVE.t10 + 30e-9);
  const v60 = vIcAt(p, WAVE.t10 + 60e-9);
  const vIC = s.metric === 'peak' ? pk.v : v30;
  if (k === 'vPk') s.vPk = vIC;
  let didt = 0;
  for (const d of waveform.di) didt = Math.max(didt, d);
  didt *= kv;
  const eEsd = esdEnergy(s.vEsd, s.vbr, s.rdyn);
  const rSurge = (vc8 - s.vbr) / s.ipp;
  const eRated = surgeEnergy(s.ipp, s.vbr, rSurge);
  const pEsd = vTvsPk * ip;
  const rating = s.mode === 'contact' ? s.ratC : s.ratA;
  const line = lineLoading(s.cj, s.z0, s.fSig);

  const rep: CalcReport = { ...emptyReport(ID), solveFor: k };
  const item = (key: string, label: string, value: number | null, unit: string, display: string, extra: Partial<ResultItem> = {}): ResultItem => ({ key, label, value, unit, display, ...extra });
  const icFail = vIC > s.vAbs * (1 + 1e-12);
  const spikeFail = pk.v > s.vAbs * (1 + 1e-12);
  const standFail = s.vrwm < s.vWork;
  const ratFail = rating < s.vEsd * (1 - 1e-12);
  const res: ResultItem[] = [];
  if (k === 'vEsd') res.push(item('vEsd', LABEL.vEsd, s.vEsd, 'V', vEsdCap ? `≥ ${fKV(s.vEsd)}` : fKV(s.vEsd), { symbol: 'V_ESD', primary: true, solved: true, note: vEsdCap ? 'every IEC level passes on clamp voltage' : `${s.mode} · IC reaches ${fV(s.vPk, 3)} ${what}` }));
  if (vEsdCap) rep.notes.push(vEsdCap);
  if (k === 'rdyn') res.push(item('rdyn', LABEL.rdyn, s.rdyn, 'Ω', si(s.rdyn, 'Ω', 4), { symbol: 'R_dyn', primary: true, solved: true, note: `IC ${fV(s.vPk, 3)} ${what}` }));
  if (k === 'lStub') res.push(item('lStub', LABEL.lStub, s.lStub, 'H', si(s.lStub, 'H', 4), { symbol: 'L_stub', primary: true, solved: true, note: `≈ ${(s.lStub * 1e9).toPrecision(2)} mm of stub and via` }));
  res.push(
    item('vPk', `Voltage at the IC, ${what}`, s.vPk, 'V', fV(s.vPk), { symbol: 'V_IC', primary: true, solved: k === 'vPk', tone: k === 'vPk' ? (icFail ? 'fail' : 'pass') : '', note: k === 'vPk' ? `limit ${fV(s.vAbs, 3)}` : 'target' }),
    item('vPeak', 'Peak at the IC, incl. spike', pk.v, 'V', fV(pk.v), { symbol: 'V_IC,pk', primary: s.metric === 't30', tone: spikeFail ? 'warn' : '', note: `at ${si(pk.t, 's', 3)} · L·di/dt ${fV(s.lStub * didt, 3)}` }),
    item('ip', 'First peak current', ip, 'A', fA(ip), { symbol: 'I_p', primary: true, note: `${s.mode} ${fKV(s.vEsd)}` }),
  );
  const gW = 'IEC 61000-4-2 pulse';
  res.push(
    item('i30', 'Current at 30 ns', i30, 'A', fA(i30), { symbol: 'I_30', group: gW }),
    item('i60', 'Current at 60 ns', i60, 'A', fA(i60), { symbol: 'I_60', group: gW }),
    item('tr', 'Rise time (10–90 %)', WAVE.tr, 's', si(WAVE.tr, 's', 3), { symbol: 't_r', group: gW }),
    item('didt', 'Steepest current slope', didt, 'A/s', `${(didt * 1e-9).toPrecision(3)} A/ns`, { symbol: 'di/dt', group: gW }),
    item('eEsd', 'Energy into the TVS', eEsd, 'J', si(eEsd, 'J', 3), { symbol: 'E_ESD', group: gW, note: '∫ v·i dt over the pulse' }),
  );
  const gC = 'Clamp';
  res.push(
    item('vTvs', 'TVS voltage at first peak', vTvsPk, 'V', fV(vTvsPk), { symbol: 'V_C,pk', group: gC, note: 'V_BR + R_dyn·I_p' }),
    item('v30', 'IC voltage at 30 ns', v30, 'V', fV(v30), { symbol: 'V_30', group: gC }),
    item('v60', 'IC voltage at 60 ns', v60, 'V', fV(v60), { symbol: 'V_60', group: gC }),
    item('vL', 'Inductive spike', s.lStub * didt, 'V', fV(s.lStub * didt, 3), { symbol: 'L·di/dt', group: gC, note: `${si(s.lStub, 'H', 3)} × steepest slope` }),
    item('margin', 'Margin to the IC limit', s.vAbs - vIC, 'V', fV(s.vAbs - vIC, 3), { symbol: 'ΔV', group: gC, tone: icFail ? 'fail' : 'pass', note: what }),
  );
  const gR = 'Ratings';
  res.push(
    item('standoff', 'Standoff vs working voltage', s.vrwm - s.vWork, 'V', `${fV(s.vrwm, 3)} vs ${fV(s.vWork, 3)}`, { symbol: 'V_RWM', group: gR, tone: standFail ? 'fail' : 'pass' }),
    item('rating', `IEC rating (${s.mode})`, rating, 'V', `${fKV(rating)} vs ${fKV(s.vEsd)}`, { symbol: 'V_ESD,rated', group: gR, tone: ratFail ? 'fail' : 'pass' }),
    item('pEsd', 'Peak power in the ESD pulse', pEsd, 'W', si(pEsd, 'W', 3), { symbol: 'P_pk', group: gR, note: `${(pEsd / s.ppp).toFixed(1)} × the 8/20 µs P_PP (a 1000× shorter pulse)` }),
    item('eRatio', 'ESD energy / rated 8/20 energy', eEsd / eRated, '', `${((eEsd / eRated) * 100).toPrecision(2)} %`, { symbol: 'E/E_PP', group: gR, tone: eEsd > eRated ? 'fail' : 'pass', note: `rated pulse ≈ ${si(eRated, 'J', 3)}` }),
    item('leak', 'Leakage at standoff', s.ileak, 'A', si(s.ileak, 'A', 3), { symbol: 'I_R', group: gR }),
  );
  const gS = `Signal at ${si(s.fSig, 'Hz', 3)}`;
  res.push(
    item('ilSig', 'Insertion loss of C_j', line.il, 'dB', `${line.il.toFixed(3)} dB`, { symbol: 'IL', group: gS, tone: line.il > 1 ? 'warn' : '', note: `on ${s.z0} Ω` }),
    item('f3', '3 dB bandwidth', Number.isFinite(line.f3) ? line.f3 : null, 'Hz', Number.isFinite(line.f3) ? si(line.f3, 'Hz', 3) : '∞', { symbol: 'f_3dB', group: gS, note: '1/(πZ₀C)' }),
    item('trAdd', 'Added rise time (10–90 %)', line.tr, 's', si(line.tr, 's', 3), { symbol: 't_r,C', group: gS, note: '2.2·(Z₀/2)·C' }),
  );
  if (s.iSurge != null) {
    const vS = s.vbr + rSurge * s.iSurge;
    res.push(
      item('vSurge', 'Clamp in the surge', vS, 'V', fV(vS, 3), { symbol: 'V_C,surge', group: 'Surge (IEC 61000-4-5)', tone: vS > s.vAbs ? 'fail' : '', note: 'linear between V_BR and P_PP/I_PP' }),
      item('surge', 'Surge vs rated current', s.iSurge / s.ipp, '', `${fA(s.iSurge)} of ${fA(s.ipp)}`, { symbol: 'I/I_PP', group: 'Surge (IEC 61000-4-5)', tone: s.iSurge > s.ipp ? 'fail' : 'pass' }),
    );
  }
  rep.results = res;

  // verdict
  const surgeFail = s.iSurge != null && s.iSurge > s.ipp;
  const anyFail = icFail || standFail || ratFail || eEsd > eRated || surgeFail;
  rep.status = anyFail ? { text: 'FAIL', tone: 'fail' } : spikeFail ? { text: 'PASS (spike above limit)', tone: 'warn' } : { text: 'PASS', tone: 'pass' };
  const W = rep.warnings;
  if (icFail) W.push(`The IC sees ${fV(vIC, 3)} ${what}, above its limit (${fV(s.vAbs, 3)}). Use a TVS with a lower breakdown voltage or dynamic resistance, shorten the stub to ground, or add a series resistor between TVS and IC so the IC’s own clamp carries less (see the ESD clamp selection page).`);
  else if (spikeFail && s.metric === 't30') W.push(`The first-nanosecond spike reaches ${fV(pk.v, 3)} (above the ${fV(s.vAbs, 3)} limit), mostly L·di/dt of the ${si(s.lStub, 'H', 3)} stub. Place the TVS right at the connector with a direct via to ground, and route the line through the TVS pad to the IC.`);
  if (standFail) W.push(`The standoff voltage (${fV(s.vrwm, 3)}) is below the working voltage (${fV(s.vWork, 3)}): the TVS conducts in normal operation and loads or damages the line. Choose a TVS with V_RWM ≥ ${fV(s.vWork, 3)}.`);
  else if (s.vbr < 1.1 * s.vWork) W.push(`The breakdown voltage (${fV(s.vbr, 3)}) is within 10 % of the working voltage: leakage rises steeply near breakdown and with temperature. Leave more headroom.`);
  if (ratFail) W.push(`The TVS is rated for ${fKV(rating)} ${s.mode}, below the ${fKV(s.vEsd)} test. Choose a part rated for the level.`);
  if (eEsd > eRated) W.push(`The ESD pulse delivers more energy than the TVS’s 8/20 µs rating: check its IEC 61000-4-2 rating.`);
  if (surgeFail) W.push(`The ${fA(s.iSurge!)} surge exceeds the ${fA(s.ipp)} peak pulse current rating: use a larger TVS (or a higher-current surge stage ahead of it).`);
  if (line.il > 1) W.push(`The TVS capacitance (${si(s.cj, 'F', 3)}) costs ${line.il.toFixed(2)} dB at ${si(s.fSig, 'Hz', 3)} on ${s.z0} Ω: choose a lower-capacitance part for this signal.`);
  if (s.mode === 'air') rep.notes.push('IEC 61000-4-2 defines no air-discharge current; the contact waveform at the air voltage is used, an upper estimate (air discharges at high voltage rise more slowly).');
  rep.notes.push(
    'Clamp modelled as V_BR + R_dyn·I (TLP fit) with V_BR at the datasheet minimum; real clamps add a turn-on overshoot in the first nanosecond.',
    'The IC is assumed not to conduct: its own ESD diodes, in parallel with the TVS, take some current and lower the voltage a little (see the clamp selection page for the series-resistor split).',
    `Peak power in the ESD pulse is far above the 8/20 µs P_PP rating, but the pulse is about 1000 times shorter; the energy comparison is the meaningful one, and the IEC rating is the real limit.`,
  );
  rep.summary = `${s.mode} ${fKV(s.vEsd)} · I_p ${fA(ip)} · IC ${fV(vIC, 3)} ${what} (peak ${fV(pk.v, 3)}) vs ${fV(s.vAbs, 3)} · C_j ${si(s.cj, 'F', 3)}`;
  rep.details = { wave: WAVE, kv, pk, vTvsPk, v30, v60, didt, eEsd, eRated, rSurge, line };
  rep.graphs = graphs(s, p);
  rep.tables = [levelTable(s)];
  return rep;
}

function graphs(s: TvsState, p: ClampParams): GraphSpec[] {
  const kv = s.vEsd / V_REF;
  const ts = waveform.t.filter((t) => t <= 100e-9);
  const g1: GraphSpec = {
    id: 'waveform',
    title: 'Clamped ESD pulse',
    subtitle: `${s.mode} ${fKV(s.vEsd)} · IEC 61000-4-2 current`,
    x: { label: 'Time', unit: 's' },
    y: [
      { id: 'v', label: 'Voltage at the IC', unit: 'V', includeZero: true },
      { id: 'i', label: 'Current', unit: 'A', side: 'right', includeZero: true },
    ],
    series: [
      { label: 'V at the IC', x: ts, y: ts.map((t) => vIcAt(p, t)), axis: 'v', width: 2.2 },
      { label: 'V of the TVS', x: ts, y: ts.map((t) => s.vbr + s.rdyn * kv * iec4kV(t)), axis: 'v', color: '#4f8a8b', width: 1.4, dash: [5, 3] },
      { label: 'ESD current', x: ts, y: ts.map((t) => kv * iec4kV(t)), axis: 'i', color: '#c47b17', width: 1.4 },
    ],
    hlines: [{ value: s.vAbs, label: `IC limit ${fV(s.vAbs, 3)}`, axis: 'v', color: '#8b1e1e', dash: [6, 4] }],
    vlines: [{ value: WAVE.t10 + 30e-9, label: '30 ns', color: '#9a8f7a', dash: [2, 3] }],
    markers: [{ x: WAVE.t10 + 30e-9, y: vIcAt(p, WAVE.t10 + 30e-9), axis: 'v', label: fV(vIcAt(p, WAVE.t10 + 30e-9), 3) }],
    legend: 'below',
  };
  const vmax = Math.max(16e3, s.vEsd * 1.3);
  const vs = Array.from({ length: 81 }, (_, i) => (vmax * i) / 80);
  const g2: GraphSpec = {
    id: 'vs-level',
    title: 'IC voltage vs test voltage',
    x: { label: 'Test voltage', unit: 'V' },
    y: [{ id: 'v', label: 'Voltage at the IC', unit: 'V', includeZero: true }],
    series: [
      { label: 'at 30 ns', x: vs, y: vs.map((v) => vIcAt({ ...p, v }, WAVE.t10 + 30e-9)), axis: 'v', width: 2.2 },
      { label: 'peak incl. spike', x: vs, y: vs.map((v) => peakAtIc({ ...p, v }).v), axis: 'v', color: '#c47b17', width: 1.5, dash: [5, 3] },
    ],
    hlines: [{ value: s.vAbs, label: `IC limit ${fV(s.vAbs, 3)}`, axis: 'v', color: '#8b1e1e', dash: [6, 4] }],
    vlines: [{ value: s.vEsd, label: fKV(s.vEsd) }],
    markers: [{ x: s.vEsd, y: icVoltage(p, s.metric), axis: 'v', label: fV(icVoltage(p, s.metric), 3) }],
  };
  return [g1, g2];
}

/** Every IEC level against the IC limit, by the chosen measure. */
function levelTable(s: TvsState): TableSpec {
  const rows: Record<string, number | string>[] = [];
  const tones: ('pass' | 'warn' | 'fail')[] = [];
  const disp: Record<string, string>[] = [];
  for (const mode of ['contact', 'air'] as const)
    for (const [lv, v] of Object.entries(LEVELS[mode])) {
      const p: ClampParams = { v, vbr: s.vbr, rdyn: s.rdyn, lStub: s.lStub };
      const vic = icVoltage(p, s.metric);
      const pk = peakAtIc(p).v;
      const rated = (mode === 'contact' ? s.ratC : s.ratA) >= v;
      rows.push({ test: `${mode} level ${lv}`, v, ip: WAVE.ip * (v / V_REF), vic, pk });
      tones.push(vic > s.vAbs || !rated ? 'fail' : pk > s.vAbs ? 'warn' : 'pass');
      disp.push({ test: `${mode} L${lv}`, v: fKV(v), ip: fA(WAVE.ip * (v / V_REF)), vic: fV(vic, 3), pk: fV(pk, 3) });
    }
  return {
    id: 'levels',
    title: 'IEC 61000-4-2 levels',
    columns: [
      { key: 'test', label: 'Test', align: 'left' },
      { key: 'v', label: 'V_ESD', unit: 'V' },
      { key: 'ip', label: 'I_p', unit: 'A' },
      { key: 'vic', label: `V_IC ${METRIC[s.metric]}`, unit: 'V' },
      { key: 'pk', label: 'V_IC peak', unit: 'V' },
    ],
    rows,
    display: disp,
    rowTones: tones,
    note: `Red: the IC voltage ${METRIC[s.metric]} exceeds the limit (${fV(s.vAbs, 3)}) or the TVS is not rated for the level. Yellow: only the first-nanosecond spike exceeds it.`,
  };
}

export const def: CalcDef<TvsState> = {
  id: ID,
  version: '0.1.0',
  method:
    'IEC 61000-4-2:2008 idealised contact-discharge current (two Heidler terms, scaled with the test voltage) into a TVS modelled as V_BR + R_dyn·I (TLP fit), plus L_stub·di/dt of the path to ground; IC voltage at 30 ns or the whole-pulse peak against the IC limit; ESD energy against the rated 8/20 µs pulse (t³e^(−t/τ) shape, IEEE C62.41.2) built from I_PP and P_PP; shunt-C loading of a matched line (Johnson & Graham). Solve-for: test voltage in closed form, R_dyn and L_stub by Brent.',
  fields,
  defaults,
  solve: {
    default: 'vPk',
    analysis: 'vPk',
    options: [
      { key: 'vPk', label: 'Voltage at the IC (analysis)' },
      { key: 'vEsd', label: 'Highest test voltage for a target IC voltage' },
      { key: 'rdyn', label: 'Largest TVS dynamic resistance' },
      { key: 'lStub', label: 'Largest stub inductance' },
    ],
  },
  compute,
  sync: (s) => {
    const p = PRESETS[s.preset];
    if (p && (Object.keys(p) as (keyof TvsPreset)[]).some((k) => (typeof p[k] === 'boolean' ? p[k] !== s[k] : Math.abs((p[k] as number) - (s[k] as number)) > 1e-9 * Math.abs(p[k] as number)))) s.preset = 'Custom';
    if (s.level !== 'x' && Math.abs(LEVELS[s.mode][s.level] - s.vEsd) > 1e-6) s.level = 'x';
  },
  examples: [
    { id: 'default', label: 'CAN bus: ESD2CANFD24-Q1, 8 kV contact, 1 nH stub, ±58 V transceiver', state: defaults() },
    {
      id: 'usb3',
      label: 'USB 3 / HDMI line: TPD4E05U06 (0.5 pF) at 8 kV, 5 Gb/s',
      state: { ...defaults(), preset: 'TI TPD4E05U06 · 5.5 V · 0.5 pF', ...(PRESETS['TI TPD4E05U06 · 5.5 V · 0.5 pF'] as TvsPreset), vWork: 3.6, vAbs: 6, fSig: 2.5e9, fSigUnit: 'GHz', z0: 45, lStub: 0.5e-9, metric: 't30', vPk: 20 },
    },
    {
      id: 'max-stub',
      label: 'GPIO with TPD1E10B06: longest stub that keeps the peak below 40 V',
      state: { ...defaults(), solveFor: 'lStub', preset: 'TI TPD1E10B06 · 5.5 V · 12 pF', ...(PRESETS['TI TPD1E10B06 · 5.5 V · 12 pF'] as TvsPreset), vWork: 3.3, vAbs: 40, vPk: 40, metric: 'peak', fSig: 25e6, z0: 50 },
    },
    {
      id: 'max-level',
      label: 'Highest contact level for a 12 V limit at 30 ns (TPD4E05U06)',
      state: { ...defaults(), solveFor: 'vEsd', mode: 'contact', level: 'x', preset: 'TI TPD4E05U06 · 5.5 V · 0.5 pF', ...(PRESETS['TI TPD4E05U06 · 5.5 V · 0.5 pF'] as TvsPreset), vWork: 3.6, vAbs: 12, vPk: 12, metric: 't30', fSig: 2.5e9, fSigUnit: 'GHz', z0: 45, lStub: 0.5e-9 },
    },
    {
      id: 'wrong-standoff',
      label: '24 V line with a 5.5 V TVS (fails: standoff and surge)',
      state: { ...defaults(), preset: 'TI TPD1E10B06 · 5.5 V · 12 pF', ...(PRESETS['TI TPD1E10B06 · 5.5 V · 12 pF'] as TvsPreset), vWork: 24, vAbs: 40, iSurge: 10 },
    },
  ],
};
