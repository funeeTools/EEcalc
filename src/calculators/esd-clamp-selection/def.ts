/** ESD clamp selection — calculator definition (inputs, solve-for, report). DOM-free. */

import type { CalcDef, CalcReport, ErrorDetailItem, GraphSpec, ResultItem, TableSpec } from '@/core/calc/types';
import { InputError, emptyReport, errorReport, failReport } from '@/core/calc/types';
import { brent } from '@/core/calc/solve';
import { bracketE } from '@/core/eseries';
import type { FieldSpec } from '@/core/form/form';
import { si } from '@/core/units';
import { U_CAP, U_OHM } from '@/core/unitsets';
import { LEVELS } from '@/calculators/esd-tvs-diode/def';
import { V_REF, WAVE } from '@/calculators/esd-tvs-diode/model';
import { type Clamp, R_HBM, cMaxFromLoss, cMaxFromRise, shuntLoss, split } from './model';

export const ID = 'emc/esd-clamp-selection';

export type Kind = 'tvs' | 'vvm' | 'steer';
export const KIND_LABEL: Record<Kind, string> = { tvs: 'TVS diode', vvm: 'Polymer / varistor', steer: 'Steering array' };

export interface Cand {
  part: string;
  kind: Kind;
  /** clamp onset (TVS: V_BR; polymer/varistor: clamp voltage) */
  v0: number;
  /** steering array: clamp onset above V_DD (diode + rail clamp) */
  vOff: number;
  r1: number;
  c: number;
  cUnit: string;
  /** leakage (null = not stated) */
  leak: number | null;
  leakUnit: string;
  /** standoff / maximum working voltage (TVS, polymer/varistor) */
  vmax: number;
  /** IEC 61000-4-2 contact rating */
  rating: number;
  ratingUnit: string;
  /** IEC 61000-4-2 air-discharge rating */
  ratingA: number;
  ratingAUnit: string;
}

type CandData = Pick<Cand, 'kind' | 'v0' | 'vOff' | 'r1' | 'c' | 'leak' | 'vmax' | 'rating' | 'ratingA'>;
/**
 * TI datasheet values (TPD4E05U06, TPD1E10B06, ESD2CANFD24-Q1: V_BR min, TLP R_dyn, C typ, I_leak max, IEC contact;
 * TPD2E001: a straight line through two datasheet maxima of the contact test only — onset V_CC + V_F (0.95 V max at
 * 10 mA, the upper steering diode into the rail) and V_CC + 60 V at 24 A (±8 kV contact) → R = 59.05/24 Ω. The
 * V_CC + 100 V at 45 A point is the 15 kV air test and is not mixed in. IEC ratings 8 kV contact / 15 kV air.
 * Littelfuse PGB1010603: 24 V DC, clamp 150 V typical, 0.06 pF, 8 kV contact / 15 kV air (distributor parametrics;
 * one clamp point, so R = 0; its first-nanosecond trigger peak is not modelled).
 */
export const PARTS: Record<string, CandData | null> = {
  'TVS · TI TPD4E05U06 (0.5 pF)': { kind: 'tvs', v0: 6.5, vOff: 0, r1: 0.8, c: 0.5e-12, leak: 10e-9, vmax: 5.5, rating: 12e3, ratingA: 15e3 },
  'TVS · TI TPD1E10B06 (12 pF)': { kind: 'tvs', v0: 6, vOff: 0, r1: 0.38, c: 12e-12, leak: 100e-9, vmax: 5.5, rating: 30e3, ratingA: 30e3 },
  'TVS · TI ESD2CANFD24-Q1 (24 V)': { kind: 'tvs', v0: 25.5, vOff: 0, r1: 0.45, c: 2.5e-12, leak: 50e-9, vmax: 24, rating: 25e3, ratingA: 25e3 },
  'Steering · TI TPD2E001 (1.5 pF)': { kind: 'steer', v0: 0, vOff: 0.95, r1: (60 - 0.95) / 24, c: 1.5e-12, leak: 1e-9, vmax: 0, rating: 8e3, ratingA: 15e3 },
  'Polymer · Littelfuse PGB1010603': { kind: 'vvm', v0: 150, vOff: 0, r1: 0, c: 0.06e-12, leak: null, vmax: 24, rating: 8e3, ratingA: 15e3 },
  'Custom TVS': null,
  'Custom polymer / varistor': null,
  'Custom steering array': null,
};
const CUSTOM_KIND: Record<string, Kind> = { 'Custom TVS': 'tvs', 'Custom polymer / varistor': 'vvm', 'Custom steering array': 'steer' };

export const cand = (part: string): Cand => ({ part, ...(PARTS[part] as CandData), cUnit: 'pF', leakUnit: 'nA', ratingUnit: 'kV', ratingAUnit: 'kV' });

/** Interfaces: bit rate, single-ended (odd-mode) impedance to ground, highest working voltage. */
export const IFACES: Record<string, { rate: number; z0: number; vWork: number } | null> = {
  Custom: null,
  'GPIO / UART, 3.3 V': { rate: 10e6, z0: 50, vWork: 3.3 },
  'USB 2.0 High Speed': { rate: 480e6, z0: 45, vWork: 3.3 },
  'USB 3.2 Gen 1 (5 Gb/s)': { rate: 5e9, z0: 45, vWork: 3.3 },
  'HDMI 1.4 TMDS (3.4 Gb/s)': { rate: 3.4e9, z0: 50, vWork: 3.3 },
  'CAN FD 5 Mb/s, 24 V system': { rate: 5e6, z0: 60, vWork: 24 },
};

export interface ClampState {
  solveFor: 'iic' | 'rs';
  mode: 'contact' | 'air';
  level: '1' | '2' | '3' | '4' | 'x';
  vEsd: number;
  vEsdUnit: string;
  iface: string;
  rate: number;
  rateUnit: string;
  z0: number;
  vWork: number;
  budget: 'il' | 'tr';
  ilMax: number;
  tr: number;
  trUnit: string;
  trPct: number;
  leakMax: number | null;
  leakMaxUnit: string;
  vdd: number;
  cands: Cand[];
  pick: '1' | '2' | '3' | '4';
  rs: number;
  rsUnit: string;
  vInt: number;
  rInt: number;
  hbm: number;
  hbmUnit: string;
  /** current into the IC at the first peak: calculated in analysis, the target when solving for R_s */
  iic: number;
}

export const defaults = (): ClampState => ({
  solveFor: 'rs',
  mode: 'contact',
  level: '4',
  vEsd: 8000,
  vEsdUnit: 'kV',
  iface: 'USB 2.0 High Speed',
  rate: 480e6,
  rateUnit: 'Mb/s',
  z0: 45,
  vWork: 3.3,
  budget: 'il',
  ilMax: 0.5,
  tr: 500e-12,
  trUnit: 'ps',
  trPct: 10,
  leakMax: null,
  leakMaxUnit: 'µA',
  vdd: 3.3,
  cands: ['TVS · TI TPD4E05U06 (0.5 pF)', 'Steering · TI TPD2E001 (1.5 pF)', 'Polymer · Littelfuse PGB1010603', 'TVS · TI TPD1E10B06 (12 pF)'].map(cand),
  pick: '1',
  rs: 10,
  rsUnit: 'Ω',
  vInt: 4,
  rInt: 1,
  hbm: 2000,
  hbmUnit: 'kV',
  iic: 1,
});

const U_KV: Record<string, number> = { kV: 1e3, V: 1 };
const U_RATE: Record<string, number> = { 'Mb/s': 1e6, 'Gb/s': 1e9, 'kb/s': 1e3 };
const U_T: Record<string, number> = { ps: 1e-12, ns: 1e-9 };
const U_LEAK: Record<string, number> = { nA: 1e-9, 'µA': 1e-6, pA: 1e-12, mA: 1e-3 };

const candFields: FieldSpec[] = [
  {
    kind: 'select',
    key: 'part',
    label: 'Part',
    options: Object.keys(PARTS),
    apply: (v, it, root) => {
      const p = PARTS[v];
      if (p) Object.assign(it, p);
      else {
        // a custom part of another kind starts from the same clamp onset
        const vdd = Number(root.vdd) || 0;
        const onset = it.kind === 'steer' ? vdd + it.vOff : it.v0;
        it.kind = CUSTOM_KIND[v];
        if (it.kind === 'steer') it.vOff = Math.max(onset - vdd, 0);
        else {
          it.v0 = onset > 0.1 ? onset : 6;
          if (!(it.vmax > 0)) it.vmax = +(0.85 * it.v0).toPrecision(3);
        }
      }
    },
    help: 'Real parts with their datasheet values, or a custom TVS, polymer / varistor or steering array to fill in.',
  },
  { kind: 'number', key: 'v0', symbol: 'V_0', label: 'Clamp onset', unit: 'V', min: 0.1, max: 2000, visible: (it) => it.kind !== 'steer', help: 'TVS: breakdown voltage V_BR (minimum; holding voltage for snapback parts). Polymer / varistor: the clamp voltage the datasheet gives (polymers: measured 30 ns into an 8 kV pulse).' },
  { kind: 'number', key: 'vOff', symbol: 'V_0−V_DD', label: 'Onset above V_DD', unit: 'V', min: 0, max: 500, visible: (it) => it.kind === 'steer', help: 'A steering array clamps at V_DD plus its diode and supply-clamp drops. Fit it to the datasheet clamp voltages at two currents together with R_dyn.' },
  { kind: 'number', key: 'r1', symbol: 'R_dyn', label: 'Dynamic resistance', unit: 'Ω', min: 0, max: 100, help: 'Slope of the clamp curve (TLP fit). 0 = a constant clamp voltage (when the datasheet gives only one point).' },
  { kind: 'number', key: 'c', symbol: 'C', label: 'Capacitance', units: U_CAP, unitKey: 'cUnit', min: 0, max: 1e-6, help: 'Line capacitance to ground.' },
  { kind: 'number', key: 'leak', symbol: 'I_R', label: 'Leakage', units: U_LEAK, unitKey: 'leakUnit', optional: true, zeroHint: 'not stated', min: 0, max: 0.1, help: 'Maximum leakage at the working voltage. Leave blank if the datasheet does not state it.' },
  { kind: 'number', key: 'vmax', symbol: 'V_RWM', label: 'Standoff voltage', unit: 'V', min: 0.1, max: 2000, visible: (it) => it.kind !== 'steer', help: 'Highest working voltage (TVS standoff V_RWM; polymer / varistor maximum DC voltage). A steering array’s limit is V_DD + 0.3 V.' },
  { kind: 'number', key: 'rating', symbol: 'V_ESD,c', label: 'IEC contact rating', units: U_KV, unitKey: 'ratingUnit', min: 0, max: 100e3, help: 'IEC 61000-4-2 contact rating from the datasheet.' },
  { kind: 'number', key: 'ratingA', symbol: 'V_ESD,a', label: 'IEC air rating', units: U_KV, unitKey: 'ratingAUnit', min: 0, max: 100e3, help: 'IEC 61000-4-2 air-discharge rating from the datasheet (checked when the test is air).' },
];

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
        },
        help: 'The standard defines the current for contact discharge; air is estimated with the same waveform at the air voltage.',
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
        },
        help: 'Contact 2 / 4 / 6 / 8 kV, air 2 / 4 / 8 / 15 kV.',
      },
      { kind: 'number', key: 'vEsd', symbol: 'V_ESD', label: 'Test voltage', units: U_KV, unitKey: 'vEsdUnit', min: 100, max: 50e3, help: 'ESD gun charge voltage.' },
    ],
  },
  {
    kind: 'section',
    title: 'Signal',
    note: 'Sets the capacitance budget and the standoff needed.',
    fields: [
      {
        kind: 'select',
        key: 'iface',
        label: 'Interface',
        options: Object.keys(IFACES),
        apply: (v, s) => {
          const p = IFACES[v];
          if (p) Object.assign(s, p);
        },
        help: 'Bit rate, impedance of each line to ground (half the differential impedance of a pair) and the highest working voltage.',
      },
      { kind: 'number', key: 'rate', symbol: 'R_b', label: 'Bit rate', units: U_RATE, unitKey: 'rateUnit', min: 1, max: 1e11, help: 'Data rate per line; the Nyquist frequency is half of it.' },
      { kind: 'number', key: 'z0', symbol: 'Z_0', label: 'Line impedance', unit: 'Ω', min: 1, max: 1000, help: 'Single-ended impedance to ground: 45 Ω for a 90 Ω USB pair, 50 Ω for HDMI (100 Ω), 60 Ω for CAN (120 Ω).' },
      { kind: 'number', key: 'vWork', symbol: 'V_work', label: 'Working voltage', unit: 'V', min: 0, max: 2000, help: 'Highest normal voltage on the line, including faults the line must survive without the clamp conducting.' },
      {
        kind: 'select',
        key: 'budget',
        label: 'C budget from',
        options: [
          { value: 'il', label: 'Loss at Nyquist' },
          { value: 'tr', label: 'Rise-time increase' },
        ],
        help: 'Either the insertion loss the clamp may add at half the bit rate, or the increase of the signal’s 10–90 % rise time (added in quadrature).',
      },
      { kind: 'number', key: 'ilMax', symbol: 'IL_max', label: 'Allowed loss', suffix: 'dB', min: 0.001, max: 20, visible: (s) => s.budget === 'il', help: 'Insertion loss the clamp may add at the Nyquist frequency: a share of the channel’s loss budget.' },
      { kind: 'number', key: 'tr', symbol: 't_r', label: 'Signal rise time', units: U_T, unitKey: 'trUnit', min: 1e-12, max: 1e-6, visible: (s) => s.budget === 'tr', help: '10–90 % rise time of the signal at the clamp (USB 2.0 High Speed: 500 ps minimum).' },
      { kind: 'number', key: 'trPct', symbol: 'Δt_r', label: 'Allowed increase', suffix: '%', min: 0.1, max: 1000, visible: (s) => s.budget === 'tr', help: 'Allowed slow-down of the rise time, e.g. 10 %.' },
      { kind: 'number', key: 'leakMax', symbol: 'I_R,max', label: 'Leakage budget', units: U_LEAK, unitKey: 'leakMaxUnit', optional: true, zeroHint: 'not checked', min: 0, max: 0.1, help: 'Largest leakage the line tolerates (high-impedance inputs, battery drain). Leave blank to skip.' },
    ],
  },
  {
    kind: 'section',
    title: 'Candidates',
    note: 'Up to four protection approaches to compare.',
    fields: [
      { kind: 'number', key: 'vdd', symbol: 'V_DD', label: 'Rail for steering', unit: 'V', min: 0, max: 100, help: 'Supply rail a steering array’s upper diodes go to (and its supply clamp sits on).' },
      {
        kind: 'list',
        key: 'cands',
        addLabel: 'Add candidate',
        minItems: 1,
        maxItems: 4,
        itemTitle: (it, i) => `${i + 1} · ${it.part}`,
        create: (prev) => (prev ? structuredClone(prev) : cand('TVS · TI TPD4E05U06 (0.5 pF)')),
        fields: [{ kind: 'group', fields: candFields }],
      },
    ],
  },
  {
    kind: 'section',
    title: 'Series resistor and IC',
    note: 'R_s between clamp and IC diverts ESD current from the IC’s own clamp.',
    fields: [
      {
        kind: 'select',
        key: 'pick',
        label: 'Candidate analysed',
        options: [
          { value: '1', label: 'Candidate 1' },
          { value: '2', label: 'Candidate 2' },
          { value: '3', label: 'Candidate 3' },
          { value: '4', label: 'Candidate 4' },
        ],
        help: 'The candidate drawn in the circuit and used to solve for the series resistor. The table compares all of them at the R_s entered or solved.',
      },
      { kind: 'number', key: 'rs', symbol: 'R_s', label: 'Series resistor', units: U_OHM, unitKey: 'rsUnit', solvable: true, min: 0, max: 1e5, help: 'Resistor between the external clamp and the IC pin. Solve (◎) for the smallest value that keeps the IC current at the target; it also slows the edge with the IC’s input capacitance.' },
      { kind: 'number', key: 'vInt', symbol: 'V_int', label: 'IC clamp onset', unit: 'V', min: 0.1, max: 1000, help: 'Where the IC’s own pin protection starts to conduct: about V_DD + 0.7 V for diodes to the supply. Take it from the IC’s TLP data if published.' },
      { kind: 'number', key: 'rInt', symbol: 'R_int', label: 'IC clamp resistance', unit: 'Ω', min: 0.01, max: 1e4, help: 'On-resistance of the IC’s pin clamp path (TLP slope), typically ohms. Ask the IC maker; 1–2 Ω is a common order of magnitude.' },
      { kind: 'number', key: 'hbm', symbol: 'V_HBM', label: 'IC HBM rating', units: U_KV, unitKey: 'hbmUnit', min: 1, max: 100e3, help: 'The pin’s human-body-model rating. HBM drives the pin through 1500 Ω, so a 2 kV pin has seen about 1.33 A. That is only an indicative guide: HBM robustness does not predict IEC robustness (Industry Council on ESD Target Levels, White Paper 3). The IC maker’s IEC or TLP data is better.' },
      { kind: 'number', key: 'iic', symbol: 'I_IC', label: 'Current into IC', unit: 'A', solvable: true, min: 0, max: 1e4, help: 'IEC first-peak current that reaches the IC pin: calculated in analysis; the target when solving for R_s. The HBM-equivalent current (V_HBM / 1500 Ω) is an indicative guide, e.g. aim for 1 A on a 2 kV pin.' },
    ],
  },
];

const fV = (v: number, d = 4) => si(v, 'V', d);
const fA = (v: number, d = 3) => si(v, 'A', d);
const fKV = (v: number) => si(v, 'V', 3);

function finite(name: string, v: unknown): number {
  if (typeof v !== 'number' || !Number.isFinite(v)) throw new InputError(`${name} is not a number.`, [`${name} needs a finite number, such as 8k, 4.7 or 1p.`]);
  return v;
}

export const onsetOf = (c: Cand, vdd: number): Clamp => ({ v0: c.kind === 'steer' ? vdd + c.vOff : c.v0, r1: c.r1 });
const standoffOf = (c: Cand, vdd: number) => (c.kind === 'steer' ? vdd + 0.3 : c.vmax);

export function compute(st: ClampState): CalcReport {
  try {
    return run(st);
  } catch (e) {
    return { ...errorReport(ID, e), solveFor: st.solveFor };
  }
}

interface Eval {
  c: Cand;
  clamp: Clamp;
  pk: ReturnType<typeof split>;
  at30: ReturnType<typeof split>;
  ok: { iic: 'pass' | 'warn'; cap: 'pass' | 'fail'; standoff: 'pass' | 'fail'; leak: 'pass' | 'fail' | ''; rating: 'pass' | 'fail' };
  tone: 'pass' | 'warn' | 'fail';
}

function run(st: ClampState): CalcReport {
  const s: ClampState = { ...st, cands: st.cands.map((c) => ({ ...c })) };
  const k = s.solveFor;
  const fail = (msg: string, detail: ErrorDetailItem[]) => failReport(ID, msg, detail, { solveFor: k });
  const pos = (name: string, v: unknown, why: string) => {
    if (!(finite(name, v) > 0)) throw new InputError(`${name} must be more than 0.`, [why]);
  };
  const nonneg = (name: string, v: unknown, why: string) => {
    if (!(finite(name, v) >= 0)) throw new InputError(`${name} cannot be negative.`, [why]);
  };
  if (!s.cands.length) throw new InputError('There are no candidates to compare.', ['The page compares protection approaches side by side, so it needs at least one. Click Add candidate.']);
  pos('Test voltage', s.vEsd, 'The test voltage is the ESD gun’s charge voltage, 2–8 kV contact or 2–15 kV air at the IEC levels.');
  pos('Bit rate', s.rate, 'The bit rate sets the Nyquist frequency the capacitance budget is worked out at.');
  pos('Line impedance', s.z0, 'The line impedance is the impedance of each line to ground the clamp loads, e.g. 45 Ω on a USB pair.');
  nonneg('Working voltage', s.vWork, 'The working voltage is the highest normal voltage on the line, 0 V or more.');
  if (s.budget === 'il') pos('Allowed loss', s.ilMax, 'The allowed loss is the insertion loss the clamp may add at the Nyquist frequency, more than 0 dB.');
  else {
    pos('Signal rise time', s.tr, 'The rise time is the signal’s 10–90 % edge time at the clamp.');
    pos('Allowed rise-time increase', s.trPct, 'The allowed increase is how much slower the edge may become, in percent.');
  }
  if (s.leakMax != null) nonneg('Leakage budget', s.leakMax, 'The leakage budget is the largest leakage the line tolerates, 0 or more; leave it blank to skip the check.');
  nonneg('Rail for steering', s.vdd, 'The rail is the supply the steering array’s upper diodes connect to, 0 V or more.');
  if (k !== 'rs') nonneg('Series resistor', s.rs, 'The series resistor is 0 Ω (none) or more.');
  pos('IC clamp onset', s.vInt, 'The IC clamp onset is where the IC’s own pin protection starts to conduct, about V_DD + 0.7 V.');
  pos('IC clamp resistance', s.rInt, 'The IC clamp resistance is the on-resistance of the IC’s pin protection path, typically ohms.');
  pos('IC HBM rating', s.hbm, 'The HBM rating is on the IC datasheet (ESD ratings table), typically 1–4 kV.');
  if (k === 'rs') nonneg('Current into the IC', s.iic, 'When solving for the series resistor, the current into the IC is the target, usually below the HBM-rating current (V_HBM / 1500 Ω).');
  s.cands.forEach((c, i) => {
    const n = `Candidate ${i + 1}`;
    if (c.kind === 'steer') nonneg(`${n}: onset above the rail`, c.vOff, 'A steering array clamps at the rail voltage plus its diode and supply-clamp drops, 0 V or more above the rail.');
    else {
      pos(`${n}: clamp onset`, c.v0, 'The clamp onset is the breakdown voltage of a TVS, or the clamp voltage of a polymer or varistor, from its datasheet.');
      pos(`${n}: standoff voltage`, c.vmax, 'The standoff is the highest working voltage the part blocks, from its datasheet.');
    }
    nonneg(`${n}: dynamic resistance`, c.r1, 'The dynamic resistance is the slope of the clamp curve, 0 Ω or more.');
    nonneg(`${n}: capacitance`, c.c, 'The capacitance is 0 or more, from the datasheet.');
    if (c.leak != null) nonneg(`${n}: leakage`, c.leak, 'The leakage is 0 or more; leave it blank when the datasheet does not state it.');
    nonneg(`${n}: IEC rating`, c.rating, 'The IEC rating is the part’s IEC 61000-4-2 contact rating, 0 kV or more.');
    nonneg(`${n}: IEC air rating`, c.ratingA, 'The IEC air rating is the part’s IEC 61000-4-2 air-discharge rating, 0 kV or more.');
  });

  const kv = s.vEsd / V_REF;
  const ip = WAVE.ip * kv;
  const i30 = WAVE.i30 * kv;
  const iHbm = s.hbm / R_HBM;
  const fN = s.rate / 2;
  const cMax = s.budget === 'il' ? cMaxFromLoss(s.ilMax, s.rate, s.z0) : cMaxFromRise(s.tr, s.trPct / 100, s.z0);
  const pick = Math.min(Math.max(Number(s.pick) || 1, 1), s.cands.length) - 1;
  const P = s.cands[pick];
  const clampP = onsetOf(P, s.vdd);

  // ── solve for R_s: the IC current at the first peak falls monotonically with R_s
  let rsNote = '';
  if (k === 'rs') {
    finite('Current into the IC', s.iic);
    const i2 = (rs: number) => split(ip, clampP, rs, s.vInt, s.rInt).i2;
    // the smallest resistor that meets the target: 0 Ω when the clamp alone already does. The mode-switch
    // harness then reports a round-trip "failure" (the target is over-met, not met exactly); that is intended.
    if (i2(0) <= s.iic) {
      s.rs = 0;
      rsNote = 'no series resistor needed';
    } else if (i2(1e5) > s.iic)
      return fail(`Even 100 kΩ in series lets more than the target current (${fA(s.iic)}) into the IC with candidate ${pick + 1}.`, [
        `The external clamp holds the line at its clamp voltage, and the IC branch takes (V_clamp − V_int) / (R_s + R_int). With ${P.part} the clamp is so high that a very large resistor would be needed.`,
        'Choose a clamp with a lower clamp voltage for this IC, or raise the target current if the IC is more robust.',
      ]);
    else s.rs = brent((r) => i2(r) - s.iic, 0, 1e5, 1e-9);
  }

  const evals: Eval[] = s.cands.map((c) => {
    const clamp = onsetOf(c, s.vdd);
    const pk = split(ip, clamp, s.rs, s.vInt, s.rInt);
    const at30 = split(i30, clamp, s.rs, s.vInt, s.rInt);
    const ok: Eval['ok'] = {
      // indicative only (HBM does not predict IEC robustness): never a hard fail. Checked at the first peak and at
      // 30 ns; a polymer's first-nanosecond trigger peak is not modelled, so its IC current is always flagged.
      iic: Math.max(pk.i2, at30.i2) > iHbm * (1 + 1e-9) || (c.kind === 'vvm' && c.r1 === 0 && pk.i2 > 0) ? 'warn' : 'pass',
      cap: c.c > cMax ? 'fail' : 'pass',
      standoff: standoffOf(c, s.vdd) < s.vWork ? 'fail' : 'pass',
      leak: s.leakMax == null || c.leak == null ? '' : c.leak > s.leakMax ? 'fail' : 'pass',
      rating: (s.mode === 'air' ? c.ratingA : c.rating) < s.vEsd * (1 - 1e-12) ? 'fail' : 'pass',
    };
    const all = Object.values(ok);
    return { c, clamp, pk, at30, ok, tone: all.includes('fail') ? 'fail' : all.includes('warn') ? 'warn' : 'pass' };
  });
  const E = evals[pick];
  if (k === 'iic') s.iic = E.pk.i2;
  const best = evals.findIndex((e) => e.tone === 'pass');
  const bestWarn = evals.findIndex((e) => e.tone !== 'fail');
  const bestI = best >= 0 ? best : bestWarn;

  const rep: CalcReport = { ...emptyReport(ID), solveFor: k };
  const item = (key: string, label: string, value: number | string | null, unit: string, display: string, extra: Partial<ResultItem> = {}): ResultItem => ({ key, label, value, unit, display, ...extra });
  const res: ResultItem[] = [];
  if (k === 'rs') {
    const [, up] = s.rs > 0 ? bracketE('E24', s.rs * (1 - 1e-9)) : [0, 0];
    res.push(item('rs', 'Series resistor', s.rs, 'Ω', si(s.rs, 'Ω', 4), { symbol: 'R_s', primary: true, solved: true, note: rsNote || `E24: ${si(up, 'Ω', 3)} · candidate ${pick + 1}` }));
  }
  res.push(
    item('iic', 'Current into the IC', s.iic, 'A', fA(s.iic, 4), { symbol: 'I_IC', primary: true, solved: k === 'iic', tone: k === 'iic' ? E.ok.iic : '', note: k === 'iic' ? `HBM guide ${fA(iHbm)} (indicative)` : 'target' }),
    item('best', 'First candidate that passes', bestI >= 0 ? bestI + 1 : null, '', bestI >= 0 ? `${bestI + 1} · ${KIND_LABEL[evals[bestI].c.kind]}` : 'none', { primary: true, tone: best >= 0 ? 'pass' : bestWarn >= 0 ? 'warn' : 'fail', note: bestI >= 0 ? evals[bestI].c.part : 'see the table and warnings' }),
    item('cMax', 'Capacitance budget', cMax, 'F', si(cMax, 'F', 3), { symbol: 'C_max', primary: true, note: s.budget === 'il' ? `${s.ilMax} dB at ${si(fN, 'Hz', 3)}` : `+${s.trPct} % on ${si(s.tr, 's', 3)}` }),
  );
  const gP = `Candidate ${pick + 1} (${KIND_LABEL[P.kind]})`;
  res.push(
    item('vNode', 'Line voltage at the first peak', E.pk.v, 'V', fV(E.pk.v), { symbol: 'V_line', group: gP, note: `I_p ${fA(ip)}` }),
    item('vNode30', 'Line voltage at 30 ns', E.at30.v, 'V', fV(E.at30.v), { symbol: 'V_30', group: gP, note: `I_30 ${fA(i30)}` }),
    item('iic30', 'IC current at 30 ns', E.at30.i2, 'A', fA(E.at30.i2), { symbol: 'I_IC,30', group: gP, note: `I_30 ${fA(i30)}` }),
    item('iClamp', 'Current in the clamp', E.pk.i1, 'A', fA(E.pk.i1), { symbol: 'I_clamp', group: gP, note: `${((E.pk.i1 / ip) * 100).toFixed(1)} % of I_p` }),
    item('vPin', 'IC pin voltage', E.pk.vPin, 'V', fV(E.pk.vPin), { symbol: 'V_pin', group: gP }),
    item('pRs', 'Peak power in R_s', E.pk.i2 * E.pk.i2 * s.rs, 'W', si(E.pk.i2 * E.pk.i2 * s.rs, 'W', 3), { symbol: 'P_Rs', group: gP, note: 'for ~100 ns: pulse-rated or thick-film 0402+ is fine' }),
    item('onset', 'Clamp onset', E.clamp.v0, 'V', fV(E.clamp.v0, 3), { symbol: 'V_0', group: gP, note: P.kind === 'steer' ? `V_DD + ${fV(P.vOff, 3)}` : undefined }),
  );
  const gT = 'Test and limits';
  res.push(
    item('ip', 'First peak current', ip, 'A', fA(ip), { symbol: 'I_p', group: gT, note: `${s.mode} ${fKV(s.vEsd)}` }),
    item('iHbm', 'HBM-equivalent current', iHbm, 'A', fA(iHbm), { symbol: 'I_HBM', group: gT, note: `${fKV(s.hbm)} / 1500 Ω · indicative` }),
    item('fN', 'Nyquist frequency', fN, 'Hz', si(fN, 'Hz', 3), { symbol: 'f_N', group: gT }),
  );
  rep.results = res;
  rep.tables = [table(s, evals, cMax, iHbm)];

  const W = rep.warnings;
  if (Math.max(E.pk.i2, E.at30.i2) > iHbm) W.push(`With candidate ${pick + 1} the IC takes ${fA(E.pk.i2)} at the first peak and ${fA(E.at30.i2)} at 30 ns, more than its HBM-equivalent ${fA(iHbm)}. That is an indicative guide, not a limit (HBM does not predict IEC robustness): ask the IC maker for IEC or TLP data, or add series resistance (click ◎ on R_s) or a lower clamp.`);
  if (P.kind === 'vvm' && P.r1 === 0) W.push(`Candidate ${pick + 1} is judged at its datasheet clamp voltage; in the first nanoseconds a polymer suppressor overshoots to its trigger voltage (hundreds of volts), so the IC takes several times more current then than shown.`);
  if (E.ok.cap === 'fail') W.push(`Candidate ${pick + 1} has ${si(P.c, 'F', 3)}, above the ${si(cMax, 'F', 3)} budget for this signal.`);
  if (E.ok.standoff === 'fail') W.push(`Candidate ${pick + 1} would conduct at the working voltage (${fV(s.vWork, 3)} > ${fV(standoffOf(P, s.vdd), 3)}).`);
  if (E.ok.rating === 'fail') W.push(`Candidate ${pick + 1} is rated for ${fKV(s.mode === 'air' ? P.ratingA : P.rating)} ${s.mode}, below the ${fKV(s.vEsd)} test.`);
  if (E.ok.leak === 'fail') W.push(`Candidate ${pick + 1} leaks up to ${si(P.leak!, 'A', 3)}, above the ${si(s.leakMax!, 'A', 3)} budget.`);
  if (best < 0) W.push(bestWarn >= 0 ? `No candidate passes every check with margin; candidate ${bestWarn + 1} passes but is close to a limit.` : 'No candidate passes every check: see the table for what each one fails.');
  if (s.rs > 0 && s.rs * 2.2 * 2e-12 > 0.1 / s.rate) W.push(`R_s (${si(s.rs, 'Ω', 3)}) with a few pF of IC input capacitance slows the edge noticeably at ${si(s.rate, 'b/s', 3)}: check the signal, or keep R_s for slow lines.`);
  if (P.kind === 'vvm' && P.r1 === 0) rep.notes.push('The polymer / varistor clamp is one datasheet point (taken as constant): polymers also overshoot to a trigger voltage of hundreds of volts for the first nanoseconds.');
  if (s.mode === 'air') rep.notes.push('Air discharge: the contact waveform at the air voltage is used (an upper estimate).');
  rep.notes.push(
    'The generator is treated as a current source (330 Ω is far above any clamp), so the clamp and the IC branch share the IEC current; stub inductance is left out here (see the ESD TVS page).',
    'The HBM-equivalent current (V_HBM / 1500 Ω) is shown as an indicative guide only: HBM robustness does not predict IEC robustness (Industry Council White Paper 3), and the IEC pulse also carries a 30–60 ns hump (2 A/kV at 30 ns), which is checked too. IEC or TLP data from the IC maker is better.',
  );
  rep.summary = `${s.mode} ${fKV(s.vEsd)} (I_p ${fA(ip)}) · C_max ${si(cMax, 'F', 3)} · candidate ${pick + 1}: I_IC ${fA(E.pk.i2)} with R_s ${si(s.rs, 'Ω', 3)} · ${best >= 0 ? `candidate ${best + 1} passes` : 'none passes all checks'}`;
  rep.details = { ip, i30, iHbm, cMax, evals: evals.map((e) => ({ part: e.c.part, v: e.pk.v, i1: e.pk.i1, i2: e.pk.i2, tone: e.tone, ok: e.ok })) };
  rep.graphs = graphs(s, evals, ip, iHbm, cMax, fN, pick);
  return rep;
}

function table(s: ClampState, evals: Eval[], cMax: number, iHbm: number): TableSpec {
  const mark = (t: string) => (t === 'fail' ? ' ✗' : t === 'warn' ? ' !' : '');
  return {
    id: 'candidates',
    title: `Candidates at R_s = ${si(s.rs, 'Ω', 3)}`,
    columns: [
      { key: 'n', label: '#', align: 'left' },
      { key: 'part', label: 'Part', align: 'left' },
      { key: 'v30', label: 'V_line at 30 ns', unit: 'V' },
      { key: 'iic', label: 'I_IC peak', unit: 'A' },
      { key: 'iic30', label: 'I_IC 30 ns', unit: 'A' },
      { key: 'c', label: 'C', unit: 'F' },
      { key: 'stand', label: 'Standoff', unit: 'V' },
      { key: 'leak', label: 'Leakage', unit: 'A' },
      { key: 'rating', label: 'IEC rating', unit: 'V' },
    ],
    rows: evals.map((e, i) => ({ n: i + 1, part: e.c.part, v30: e.at30.v, iic: e.pk.i2, iic30: e.at30.i2, c: e.c.c, stand: standoffOf(e.c, s.vdd), leak: e.c.leak, rating: s.mode === 'air' ? e.c.ratingA : e.c.rating })),
    display: evals.map((e, i) => ({
      n: String(i + 1),
      part: e.c.part,
      v30: fV(e.at30.v, 3),
      iic: fA(e.pk.i2) + mark(e.ok.iic),
      iic30: fA(e.at30.i2),
      c: si(e.c.c, 'F', 3) + mark(e.ok.cap),
      stand: fV(standoffOf(e.c, s.vdd), 3) + mark(e.ok.standoff),
      leak: (e.c.leak == null ? 'not stated' : si(e.c.leak, 'A', 3)) + mark(e.ok.leak),
      rating: fKV(s.mode === 'air' ? e.c.ratingA : e.c.rating) + mark(e.ok.rating),
    })),
    rowTones: evals.map((e) => e.tone),
    note: `✗ fails: capacitance above ${si(cMax, 'F', 3)}, standoff below ${fV(s.vWork, 3)}, leakage above the budget, or IEC ${s.mode} rating below the test. ! IC current above the HBM-equivalent ${fA(iHbm)} (an indicative guide, not a limit), or a polymer whose first-nanosecond trigger peak is not modelled.`,
  };
}

const COLORS = ['#1f4e5f', '#c47b17', '#6b5b95', '#2f7d4f'];

function graphs(s: ClampState, evals: Eval[], ip: number, iHbm: number, cMax: number, fN: number, pick: number): GraphSpec[] {
  const rsHi = Math.max(50, s.rs * 3);
  const rss = Array.from({ length: 121 }, (_, i) => (rsHi * i) / 120);
  const g1: GraphSpec = {
    id: 'iic-vs-rs',
    title: 'IC current vs series resistor',
    subtitle: `first peak ${fA(ip)} · IC clamp ${fV(s.vInt, 3)} + ${si(s.rInt, 'Ω', 3)}`,
    x: { label: 'Series resistor R_s', unit: 'Ω' },
    y: [{ id: 'i', label: 'Current into the IC', unit: 'A', includeZero: true }],
    series: evals.map((e, i) => ({ label: `${i + 1} ${KIND_LABEL[e.c.kind]}`, x: rss, y: rss.map((r) => split(ip, e.clamp, r, s.vInt, s.rInt).i2), axis: 'i', color: COLORS[i], width: i === pick ? 2.4 : 1.4, dash: i === pick ? undefined : [5, 3] })),
    hlines: [{ value: iHbm, label: `HBM guide ${fA(iHbm)}`, axis: 'i', color: '#8b1e1e', dash: [6, 4] }],
    vlines: [{ value: s.rs, label: `R_s ${si(s.rs, 'Ω', 3)}` }],
    markers: [{ x: s.rs, y: evals[pick].pk.i2, axis: 'i', label: fA(evals[pick].pk.i2) }],
  };
  const f0 = Math.max(1e5, fN / 100);
  const fs = Array.from({ length: 161 }, (_, i) => f0 * 1e4 ** (i / 160));
  const g2: GraphSpec = {
    id: 'loss',
    title: 'Insertion loss of each clamp',
    subtitle: `on ${s.z0} Ω · Nyquist ${si(fN, 'Hz', 3)}`,
    x: { label: 'Frequency', unit: 'Hz', log: true },
    y: [{ id: 'il', label: 'Insertion loss', unit: 'dB', includeZero: true }],
    series: evals.map((e, i) => ({ label: `${i + 1} · ${si(e.c.c, 'F', 3)}`, x: fs, y: fs.map((f) => shuntLoss(e.c.c, s.z0, f)), axis: 'il', color: COLORS[i], width: i === pick ? 2.4 : 1.4 })),
    hlines: [{ value: shuntLoss(cMax, s.z0, fN), label: `budget at f_N`, axis: 'il', color: '#8b1e1e', dash: [6, 4] }],
    vlines: [{ value: fN, label: `f_N ${si(fN, 'Hz', 3)}` }],
  };
  return [g1, g2];
}

export const def: CalcDef<ClampState> = {
  id: ID,
  version: '0.1.0',
  method:
    'IEC 61000-4-2:2008 contact current (first peak and 30 ns) shared between the external clamp (V₀ + R_dyn·I: TVS, polymer/varistor, or steering diodes to V_DD with a supply clamp) and the IC branch (R_s + the IC’s pin clamp), solved piecewise; an indicative IC-current guide from its HBM rating through the JS-001 1500 Ω network; capacitance budget of a shunt C on a matched line from loss at Nyquist or rise-time increase (Johnson & Graham); R_s solved by Brent.',
  fields,
  defaults,
  solve: {
    default: 'rs',
    analysis: 'iic',
    options: [
      { key: 'iic', label: 'Current into the IC (analysis)' },
      { key: 'rs', label: 'Series resistor for a target IC current' },
    ],
  },
  compute,
  sync: (s) => {
    // the analysed-candidate options are fixed (1–4); keep the choice within the list
    if (Number(s.pick) > s.cands.length) s.pick = String(Math.max(s.cands.length, 1)) as ClampState['pick'];
    const p = IFACES[s.iface];
    if (p && (Math.abs(p.rate - s.rate) > 1e-6 * p.rate || Math.abs(p.z0 - s.z0) > 1e-9 || Math.abs(p.vWork - s.vWork) > 1e-9)) s.iface = 'Custom';
    if (s.level !== 'x' && Math.abs(LEVELS[s.mode][s.level] - s.vEsd) > 1e-6) s.level = 'x';
    for (const c of s.cands) {
      const p = PARTS[c.part];
      if (!p) continue;
      const keys: (keyof CandData)[] = p.kind === 'steer' ? ['vOff', 'r1', 'c', 'leak', 'rating', 'ratingA'] : ['v0', 'r1', 'c', 'leak', 'vmax', 'rating', 'ratingA'];
      const same = c.kind === p.kind && keys.every((key) => (p[key] == null ? c[key] == null : c[key] != null && Math.abs((p[key] as number) - (c[key] as number)) <= 1e-9 * Math.abs(p[key] as number)));
      if (!same) c.part = c.kind === 'tvs' ? 'Custom TVS' : c.kind === 'vvm' ? 'Custom polymer / varistor' : 'Custom steering array';
    }
  },
  examples: [
    { id: 'default', label: 'USB 2.0: four approaches, series R for a 2 kV-HBM PHY', state: defaults() },
    {
      id: 'usb3',
      label: 'USB 3 (5 Gb/s): the capacitance budget rules out 1.5 pF',
      state: { ...defaults(), iface: 'USB 3.2 Gen 1 (5 Gb/s)', rate: 5e9, rateUnit: 'Gb/s', z0: 45, vWork: 3.3, solveFor: 'iic', rs: 0 },
    },
    {
      id: 'can',
      label: 'CAN FD in a 24 V system: standoff decides',
      state: {
        ...defaults(),
        iface: 'CAN FD 5 Mb/s, 24 V system',
        rate: 5e6,
        z0: 60,
        vWork: 24,
        vdd: 5,
        vInt: 58,
        rInt: 2,
        cands: ['TVS · TI ESD2CANFD24-Q1 (24 V)', 'Polymer · Littelfuse PGB1010603', 'TVS · TI TPD1E10B06 (12 pF)'].map(cand),
        solveFor: 'iic',
        rs: 0,
      },
    },
    {
      id: 'rise',
      label: 'GPIO, 2 ns edges, 10 % slow-down allowed: solve R_s for a 4 kV-HBM MCU',
      state: { ...defaults(), iface: 'GPIO / UART, 3.3 V', rate: 10e6, z0: 50, vWork: 3.3, budget: 'tr', tr: 2e-9, trUnit: 'ns', trPct: 10, hbm: 4000, iic: 2, cands: ['TVS · TI TPD1E10B06 (12 pF)', 'Steering · TI TPD2E001 (1.5 pF)'].map(cand) },
    },
  ],
};
