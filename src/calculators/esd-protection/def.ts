/** ESD Protection (TVS) — calculator definition (inputs, solve-for, report). DOM-free. */

import type { CalcDef, CalcReport, ErrorDetailItem, GraphSpec, ResultItem, TableSpec } from '@/core/calc/types';
import { InputError, emptyReport, errorReport, failReport } from '@/core/calc/types';
import { E_SERIES } from '@/core/eseries';
import type { FieldSpec } from '@/core/form/form';
import { si } from '@/core/units';
import { U_CAP, U_FREQ, U_IND } from '@/core/unitsets';
import { type Clamp, type IcPin, IEC_LEVELS, T30, T60, cForLoss, cForRise, hbmCurrent, iecCurrent, iecSlope, type PulseSummary, discharge, shuntF3db, shuntLoss, shuntRise, simulate, surgeEnergy } from './model';

export const ID = 'emc/esd-protection';

export type Kind = 'tvs' | 'poly' | 'steer';
export type SolveKey = 'an' | 'vesd' | 'rdyn' | 'lstub' | 'rs';

export interface Part {
  preset: string;
  /** kind of the part (kept so a switch to a custom kind can carry the onset across) */
  kind: Kind;
  /** clamp onset, V (TVS: V_BR minimum; polymer: datasheet clamp voltage; steering array: onset above V_DD) */
  v0: number;
  /** dynamic resistance, Ω */
  r: number;
  c: number;
  cUnit: string;
  /** leakage at the working voltage, A; null = not stated */
  ir: number | null;
  irUnit: string;
  /** standoff (working) voltage, V (not used for steering arrays: V_DD + 0.3 V) */
  vrwm: number;
  bidir: boolean;
  /** IEC 61000-4-2 ratings, V; null = not stated */
  vc: number | null;
  vcUnit: string;
  va: number | null;
  vaUnit: string;
  /** 8/20 µs peak pulse current (A) and power (W), TVS only */
  ipp: number;
  ppp: number;
}

export interface EsdState {
  view: 'one' | 'compare';
  solveFor: SolveKey;
  mode: 'contact' | 'air';
  level: '1' | '2' | '3' | '4' | 'x';
  vesd: number;
  vesdUnit: string;
  iface: string;
  vwork: number;
  z0: number;
  fsig: number;
  fsigUnit: string;
  budget: 'loss' | 'rise';
  ilmax: number;
  tr: number;
  trUnit: string;
  dtr: number;
  irmax: number | null;
  irmaxUnit: string;
  vdd: number;
  lstub: number;
  lstubUnit: string;
  part: Part;
  isurge: number | null;
  cands: Part[];
  /** analysed candidate, 1-based */
  pick: number;
  pin: 'open' | 'clamp';
  vicmax: number;
  vint: number;
  rint: number;
  vhbm: number | null;
  vhbmUnit: string;
  rs: number;
  rsUnit: string;
  measure: 't30' | 'peak';
  /** voltage at the IC (open pin): an answer, or the target of the solves */
  vic: number;
  /** current into the IC pin (pin with its own clamp): an answer, or the target */
  iic: number;
}

interface PartData {
  label: string;
  kind: Kind;
  v0: number;
  r: number;
  c: number;
  ir: number | null;
  vrwm: number;
  bidir: boolean;
  vc: number | null;
  va: number | null;
  ipp: number;
  ppp: number;
}

/**
 * Part data from the makers' datasheets (checked 2026-12-05): V₀ = V_BR minimum, R = typical TLP dynamic
 * resistance (worse direction), C typical, leakage maximum, ratings from the absolute-maximum table.
 * TI SLVSFW5D (ESD2CANFD24-Q1), SLLSEB1G (TPD1E10B06), SLVSBO7O (TPD4E05U06), SLLS684I (TPD2E001: onset
 * V_F max 0.95 V at 10 mA, the only stated value; R_dyn 1.2 Ω typical from TI's product parametrics, like the
 * other presets' typical values; the datasheet maximum V_CC + 60 V at 24 A would give 2.46 Ω);
 * Littelfuse PGB1010603 from the maker's product page (150 V typical clamp, 0.06 pF, 24 V DC, 8 kV).
 */
export const PARTS: Record<string, PartData> = {
  esd2canfd24: { label: 'TVS · TI ESD2CANFD24-Q1 (24 V, 2.5 pF)', kind: 'tvs', v0: 25.5, r: 0.45, c: 2.5e-12, ir: 50e-9, vrwm: 24, bidir: true, vc: 25e3, va: 25e3, ipp: 3.5, ppp: 133 },
  tpd1e10b06: { label: 'TVS · TI TPD1E10B06 (5.5 V, 12 pF)', kind: 'tvs', v0: 6, r: 0.38, c: 12e-12, ir: 100e-9, vrwm: 5.5, bidir: true, vc: 30e3, va: 30e3, ipp: 6, ppp: 90 },
  tpd4e05u06: { label: 'TVS · TI TPD4E05U06 (5.5 V, 0.5 pF)', kind: 'tvs', v0: 6.5, r: 0.8, c: 0.5e-12, ir: 10e-9, vrwm: 5.5, bidir: false, vc: 12e3, va: 15e3, ipp: 2.5, ppp: 40 },
  tpd2e001: { label: 'Steering array · TI TPD2E001 (1.5 pF)', kind: 'steer', v0: 0.95, r: 1.2, c: 1.5e-12, ir: 1e-9, vrwm: 5.5, bidir: false, vc: 8e3, va: 15e3, ipp: 1, ppp: 1 },
  pgb1010603: { label: 'Polymer · Littelfuse PGB1010603 (0.06 pF)', kind: 'poly', v0: 150, r: 0, c: 0.06e-12, ir: null, vrwm: 24, bidir: true, vc: 8e3, va: null, ipp: 1, ppp: 1 },
  'custom-tvs': { label: 'Custom TVS diode', kind: 'tvs', v0: 6, r: 0.5, c: 1e-12, ir: null, vrwm: 5, bidir: false, vc: 8e3, va: 15e3, ipp: 5, ppp: 70 },
  'custom-poly': { label: 'Custom polymer / varistor', kind: 'poly', v0: 150, r: 0, c: 0.1e-12, ir: null, vrwm: 24, bidir: true, vc: 8e3, va: 15e3, ipp: 1, ppp: 1 },
  'custom-steer': { label: 'Custom steering-diode array', kind: 'steer', v0: 1, r: 1, c: 1e-12, ir: null, vrwm: 5, bidir: false, vc: 8e3, va: 15e3, ipp: 1, ppp: 1 },
};
const COMPARED: (keyof PartData)[] = ['v0', 'r', 'c', 'ir', 'vrwm', 'vc', 'va'];
const kindOf = (p: Part): Kind => PARTS[p.preset]?.kind ?? 'tvs';
const nameOf = (p: Part) => (PARTS[p.preset]?.label ?? 'Custom').replace(/^(TVS|Polymer|Steering array) · /, '');

export function partFrom(key: string, prev?: Part): Part {
  const d = PARTS[key] ?? PARTS['custom-tvs'];
  return { preset: key, kind: d.kind, v0: d.v0, r: d.r, c: d.c, cUnit: prev?.cUnit ?? 'pF', ir: d.ir, irUnit: prev?.irUnit ?? 'nA', vrwm: d.vrwm, bidir: d.bidir, vc: d.vc, vcUnit: 'kV', va: d.va, vaUnit: 'kV', ipp: d.ipp, ppp: d.ppp };
}

/** Interface presets: Nyquist frequency (half the bit rate), single-ended impedance (half the differential) and working voltage. */
const IFACES: Record<string, { label: string; f: number; z0: number; v: number }> = {
  gpio: { label: 'GPIO / UART, 3.3 V, 10 Mb/s', f: 5e6, z0: 50, v: 3.3 },
  usb2: { label: 'USB 2.0 High Speed, 480 Mb/s', f: 240e6, z0: 45, v: 3.3 },
  usb3: { label: 'USB 3.2 Gen 1, 5 Gb/s', f: 2.5e9, z0: 45, v: 3.3 },
  hdmi: { label: 'HDMI 1.4 TMDS, 3.4 Gb/s', f: 1.7e9, z0: 50, v: 3.3 },
  canfd: { label: 'CAN FD, 5 Mb/s, 24 V system', f: 2.5e6, z0: 60, v: 24 },
};

const U_KV: Record<string, number> = { kV: 1e3, V: 1 };
const U_LEAK: Record<string, number> = { nA: 1e-9, 'µA': 1e-6, pA: 1e-12, mA: 1e-3 };
const U_T: Record<string, number> = { ps: 1e-12, ns: 1e-9 };
const U_RS = { 'Ω': 1, 'kΩ': 1e3, 'mΩ': 1e-3 };
const U_L = { ...U_IND };

const VESD_MIN = 100;
const VESD_MAX = 50e3;
const R_MAX = 100;
const L_MAX = 1e-6;
const RS_MAX = 100e3;

export function defaults(): EsdState {
  return {
    view: 'one',
    solveFor: 'an',
    mode: 'contact',
    level: '4',
    vesd: 8000,
    vesdUnit: 'kV',
    iface: 'canfd',
    vwork: 24,
    z0: 60,
    fsig: 2.5e6,
    fsigUnit: 'MHz',
    budget: 'loss',
    ilmax: 0.5,
    tr: 500e-12,
    trUnit: 'ps',
    dtr: 10,
    irmax: null,
    irmaxUnit: 'µA',
    vdd: 3.3,
    lstub: 1e-9,
    lstubUnit: 'nH',
    part: partFrom('esd2canfd24'),
    isurge: null,
    cands: ['esd2canfd24', 'pgb1010603', 'tpd1e10b06', 'tpd2e001'].map((k) => partFrom(k)),
    pick: 1,
    pin: 'open',
    vicmax: 58,
    vint: 4,
    rint: 1,
    vhbm: 2000,
    vhbmUnit: 'kV',
    rs: 0,
    rsUnit: 'Ω',
    measure: 't30',
    vic: 32.7,
    iic: 1,
  };
}

const isOne = (r: Record<string, any>) => r.view === 'one';
const isClampPin = (r: Record<string, any>) => r.pin === 'clamp';

/** The part fields, shared by the one-part section and each candidate of the comparison. */
function partFields(one: boolean): FieldSpec[] {
  const tvs = (s: Record<string, any>) => PARTS[s.preset]?.kind === 'tvs';
  const notSteer = (s: Record<string, any>) => PARTS[s.preset]?.kind !== 'steer';
  return [
    {
      kind: 'select',
      key: 'preset',
      label: 'Part',
      options: Object.entries(PARTS).map(([value, d]) => ({ value, label: d.label })),
      apply: (v: string, s, root) => {
        const d = PARTS[v];
        if (!d) return;
        if (v.startsWith('custom-')) {
          // a custom part keeps the values; only the meaning of the onset changes between kinds
          const wasSteer = s.kind === 'steer';
          if (d.kind === 'steer' && !wasSteer) s.v0 = Math.max(0, Math.min(500, s.v0 - root.vdd)) || d.v0;
          else if (d.kind !== 'steer' && wasSteer) s.v0 = Math.max(0.1, s.v0 + root.vdd);
          if (d.kind === 'poly') s.r = 0;
          // keep the custom part self-consistent: a TVS stays off below its breakdown
          if (d.kind === 'tvs' && !(s.vrwm < s.v0)) s.vrwm = +(0.85 * s.v0).toPrecision(3);
          if (d.kind !== 'steer' && !(s.vrwm > 0)) s.vrwm = d.vrwm;
        } else Object.assign(s, partFrom(v, s as Part));
        s.kind = d.kind;
        if (one && root.solveFor === 'rdyn' && d.kind === 'poly') root.solveFor = 'an';
      },
      help: 'A datasheet part fills the values below; editing any of them turns it into the custom part of the same kind. TVS: a diode that breaks down; polymer or varistor: a gap that fires; steering array: diodes to the supply rail plus a clamp on the rail.',
    },
    {
      kind: 'number',
      key: 'v0',
      symbol: 'V₀',
      label: 'Clamp onset',
      unit: 'V',
      min: 0,
      max: 2000,
      limitNote: 'The onset cannot be negative; above 2 kV it is no ESD clamp.',
      help: 'Where the clamp starts to conduct. TVS: the minimum breakdown voltage V_BR. Polymer or varistor: the datasheet clamp voltage. Steering array: the diode onset above the supply rail V_DD.',
    },
    {
      kind: 'number',
      key: 'r',
      symbol: 'R_dyn',
      label: 'Dynamic resistance',
      unit: 'Ω',
      solvable: one,
      min: 0,
      max: R_MAX,
      limitNote: 'An ESD clamp above 100 Ω would not clamp at all.',
      visible: (s) => PARTS[s.preset]?.kind !== 'poly',
      ...(one ? { solvedWhen: (_s: any, r: any) => r.solveFor === 'rdyn', onSolve: (_s: any, r: any) => (r.solveFor = 'rdyn'), onUnsolve: (_s: any, r: any) => (r.solveFor = 'an') } : {}),
      help: 'Slope of the clamp line from the datasheet TLP fit (V = V₀ + R·I). Solved: the largest R_dyn that still meets the IC target.',
    },
    { kind: 'number', key: 'c', symbol: 'C', label: 'Capacitance', units: U_CAP, unitKey: 'cUnit', min: 0, max: 1e-6, limitNote: 'ESD clamps have from 0.05 pF to a few nF; 1 µF is no clamp.', help: 'Line capacitance at the working voltage (typical).' },
    { kind: 'number', key: 'ir', symbol: 'I_R', label: 'Leakage', units: U_LEAK, unitKey: 'irUnit', optional: true, zeroHint: 'not stated', min: 0, max: 0.1, help: 'Maximum leakage at the standoff voltage. Blank when the datasheet does not state it.' },
    { kind: 'number', key: 'vrwm', symbol: 'V_RWM', label: 'Standoff voltage', unit: 'V', min: 0.1, max: 2000, visible: notSteer, limitNote: 'The standoff is the highest voltage the part tolerates without conducting; it must be more than 0.', help: 'Highest continuous voltage at which the part stays off (polymer: its maximum DC voltage). A steering array tolerates the line up to V_DD + 0.3 V instead.' },
    ...(one ? [{ kind: 'toggle', key: 'bidir', label: 'Bidirectional', on: 'yes', off: 'no', visible: notSteer, help: 'Back-to-back clamp for signals that swing negative. Only the drawing changes: the positive strike is analysed either way.' } as FieldSpec] : []),
    { kind: 'number', key: 'vc', symbol: 'V_IEC,c', label: 'IEC contact rating', units: U_KV, unitKey: 'vcUnit', optional: true, zeroHint: 'not stated', min: 0, max: 100e3, help: 'IEC 61000-4-2 contact-discharge rating from the datasheet.' },
    { kind: 'number', key: 'va', symbol: 'V_IEC,a', label: 'IEC air rating', units: U_KV, unitKey: 'vaUnit', optional: true, zeroHint: 'not stated', min: 0, max: 100e3, help: 'IEC 61000-4-2 air-discharge rating from the datasheet.' },
    ...(one
      ? [
          { kind: 'number', key: 'ipp', symbol: 'I_PP', label: '8/20 µs peak current', unit: 'A', min: 0.01, max: 1e4, visible: tvs, limitNote: 'The peak pulse current must be more than 0.', help: 'IEC 61000-4-5 peak pulse current (8/20 µs) from the absolute-maximum ratings.' } as FieldSpec,
          { kind: 'number', key: 'ppp', symbol: 'P_PP', label: '8/20 µs peak power', unit: 'W', min: 0.1, max: 1e6, visible: tvs, limitNote: 'The peak pulse power must be more than 0.', help: 'IEC 61000-4-5 peak pulse power (8/20 µs); P_PP / I_PP is the clamp voltage at I_PP.' } as FieldSpec,
        ]
      : []),
  ];
}

/**
 * ◎ on the stub: the stub is always judged at the whole-pulse peak, so the target is reseeded with the present
 * peak of the inputs as they stand (also when coming from another solve, whose answer is already written back);
 * otherwise a 30 ns value left in the box would be read as a peak target and have no solution.
 */
function stubSolve(r: EsdState): void {
  const one = r.view !== 'compare';
  const part = one ? r.part : r.cands?.[Math.min(Math.max((r.pick ?? 1) - 1, 0), (r.cands?.length ?? 1) - 1)];
  if (part) {
    try {
      const pin: IcPin = r.pin === 'clamp' ? { vint: r.vint, rint: r.rint, rs: r.rs } : { vint: null, rint: 1, rs: 0 };
      const sm = discharge(r.vesd, clampOf(part, r.vdd), r.lstub, pin, T60 + 1e-9);
      const v = r.pin === 'clamp' ? sm.iicPeak : sm.vicPeak;
      if (Number.isFinite(v)) {
        if (r.pin === 'clamp') r.iic = v;
        else r.vic = v;
      }
    } catch {
      /* leave the target as it is */
    }
  }
  r.measure = 'peak';
  r.solveFor = 'lstub';
}

const levelVolts = (mode: 'contact' | 'air', level: string) => (level === 'x' ? null : IEC_LEVELS[mode][+level - 1]);

const fields: FieldSpec[] = [
  {
    kind: 'select',
    key: 'view',
    label: 'Show',
    options: [
      { value: 'one', label: 'One part in detail' },
      { value: 'compare', label: 'Compare parts' },
    ],
    structural: true,
    apply: (_v, _s, r) => (r.solveFor = 'an'),
    help: 'One part: the clamped pulse, ratings, surge and signal loading of a single clamp. Compare parts: up to four clamps side by side on the same line and IC.',
  },
  {
    kind: 'section',
    title: 'IEC 61000-4-2 test',
    fields: [
      {
        kind: 'select',
        key: 'mode',
        label: 'Discharge',
        options: [
          { value: 'contact', label: 'Contact' },
          { value: 'air', label: 'Air' },
        ],
        apply: (_v, s) => {
          const v = levelVolts(s.mode, s.level);
          if (v != null) s.vesd = v;
          if (s.solveFor === 'vesd') s.solveFor = 'an';
        },
        help: 'Contact discharge is the reference test. The standard defines no air-discharge current; this page drives the contact waveform at the air voltage, an upper estimate.',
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
        apply: (_v, s) => {
          const v = levelVolts(s.mode, s.level);
          if (v != null) s.vesd = v;
          if (s.solveFor === 'vesd') s.solveFor = 'an';
        },
        help: 'IEC 61000-4-2 Table 1: contact 2, 4, 6, 8 kV; air 2, 4, 8, 15 kV.',
      },
      { kind: 'number', key: 'vesd', symbol: 'V_ESD', label: 'Test voltage', units: U_KV, unitKey: 'vesdUnit', solvable: true, min: VESD_MIN, max: VESD_MAX, limitNote: 'The standard’s levels run from 2 to 15 kV; this page accepts 100 V to 50 kV.', onUnsolve: (_s, r) => (r.solveFor = 'an'), help: 'Charge voltage of the 150 pF / 330 Ω generator. Solved: the highest test voltage that still meets the IC target.' },
    ],
  },
  {
    kind: 'section',
    title: 'Line',
    fields: [
      {
        kind: 'select',
        key: 'iface',
        label: 'Interface',
        options: [{ value: 'custom', label: 'Custom' }, ...Object.entries(IFACES).map(([value, d]) => ({ value, label: d.label }))],
        apply: (v: string, s) => {
          const d = IFACES[v];
          if (d) Object.assign(s, { fsig: d.f, z0: d.z0, vwork: d.v });
        },
        help: 'Fills the signal frequency (half the bit rate), the line impedance (half the differential impedance) and the working voltage.',
      },
      { kind: 'number', key: 'vwork', symbol: 'V_work', label: 'Working voltage', unit: 'V', min: 0, max: 2000, limitNote: 'Enter the highest normal voltage on the line as a positive number.', help: 'Highest voltage the line carries in normal use, including faults it must survive without the clamp conducting (a CAN bus in a 24 V vehicle: 24 V or more).' },
      { kind: 'number', key: 'z0', symbol: 'Z₀', label: 'Line impedance', unit: 'Ω', min: 1, max: 1000, limitNote: 'Line impedances run from a few ohms to a few hundred.', help: 'Single-ended impedance to ground; for a differential pair, half the differential impedance.' },
      { kind: 'number', key: 'fsig', symbol: 'f_sig', label: 'Signal frequency', units: U_FREQ, unitKey: 'fsigUnit', min: 1, max: 100e9, limitNote: 'The frequency must be more than 0.', help: 'Highest frequency that matters: for data, half the bit rate (the Nyquist frequency).' },
      {
        kind: 'select',
        key: 'budget',
        label: 'Capacitance budget',
        options: [
          { value: 'loss', label: 'From the loss at f_sig' },
          { value: 'rise', label: 'From the rise-time increase' },
        ],
        help: 'How much clamp capacitance the line can take: a loss allowance at the signal frequency, or a slow-down of the signal edge.',
      },
      { kind: 'number', key: 'ilmax', symbol: 'IL_max', label: 'Allowed loss', suffix: 'dB', min: 0.001, max: 20, visible: (s) => s.budget === 'loss', help: 'Insertion loss the clamp may add at the signal frequency: your own budget (0.5 dB is a common allowance on fast lines).' },
      { kind: 'number', key: 'tr', symbol: 't_r', label: 'Signal rise time', units: U_T, unitKey: 'trUnit', min: 1e-12, max: 1e-6, visible: (s) => s.budget === 'rise', help: '10–90 % rise time of the signal at the clamp.' },
      { kind: 'number', key: 'dtr', symbol: 'Δt_r', label: 'Allowed slow-down', suffix: '%', min: 0.1, max: 1000, visible: (s) => s.budget === 'rise', help: 'How much the clamp capacitance may lengthen the rise time (root-sum-square).' },
      { kind: 'number', key: 'irmax', symbol: 'I_R,max', label: 'Leakage budget', units: U_LEAK, unitKey: 'irmaxUnit', optional: true, zeroHint: 'not checked', min: 0, max: 0.1, help: 'Largest leakage the line tolerates (high-impedance inputs, battery life). Blank: not checked.' },
      { kind: 'number', key: 'vdd', symbol: 'V_DD', label: 'Supply rail', unit: 'V', min: 0, max: 100, help: 'Rail a steering-diode array clamps to. Used only by steering arrays.' },
      { kind: 'number', key: 'lstub', symbol: 'L_stub', label: 'Stub inductance', units: U_L, unitKey: 'lstubUnit', solvable: true, min: 0, max: L_MAX, limitNote: 'The stub cannot be negative; 1 µH would be metres of wire.', onSolve: (_s, r) => stubSolve(r as EsdState), onUnsolve: (_s, r) => (r.solveFor = 'an'), help: 'Inductance of the trace and via from the line to the clamp and on to ground, about 1 nH per mm. Solved: the largest stub that keeps the whole-pulse peak at the target.' },
    ],
  },
  { kind: 'section', title: 'Part', at: 'part', visible: (_s, r) => isOne(r), fields: partFields(true) },
  { kind: 'section', title: 'Surge (8/20 µs)', collapsed: true, visible: (_s, r) => isOne(r) && PARTS[r.part?.preset]?.kind === 'tvs', fields: [{ kind: 'number', key: 'isurge', symbol: 'I_surge', label: 'Surge test current', unit: 'A', optional: true, zeroHint: 'none', min: 0, max: 1e4, help: 'Peak of an IEC 61000-4-5 surge the line must survive (8/20 µs). Blank: no surge check.' }] },
  {
    kind: 'section',
    title: 'Candidates',
    visible: (_s, r) => !isOne(r),
    fields: [
      {
        kind: 'list',
        key: 'cands',
        addLabel: 'Add candidate',
        minItems: 1,
        maxItems: 4,
        itemTitle: (s, i) => `${i + 1} · ${nameOf(s as Part)}`,
        create: (prev) => (prev ? structuredClone(prev) : partFrom('custom-tvs')),
        fields: [{ kind: 'group', fields: partFields(false) }],
      },
      { kind: 'select', key: 'pick', label: 'Candidate analysed', options: [1, 2, 3, 4].map((n) => ({ value: n, label: `Candidate ${n}` })), help: 'The candidate shown in the drawing, the pulse details and the series-resistor solve.' },
    ],
  },
  {
    kind: 'section',
    title: 'Protected IC',
    fields: [
      {
        kind: 'select',
        key: 'pin',
        label: 'IC pin',
        options: [
          { value: 'open', label: 'Does not conduct (judge voltage)' },
          { value: 'clamp', label: 'Has its own clamp (judge current)' },
        ],
        apply: (_v, _s, r) => (r.solveFor = 'an'),
        help: 'High-voltage pins (CAN, RS-485 transceivers) stay off up to their rating: then the voltage at the pin is what matters. Most logic pins have diodes to the rails: then the current that the clamp lets through into the pin is what matters, and a series resistor helps.',
      },
      { kind: 'number', key: 'vicmax', symbol: 'V_IC,max', label: 'IC voltage limit', unit: 'V', min: 0.1, max: 2000, visible: (_s, r) => !isClampPin(r), limitNote: 'The limit must be more than 0.', help: 'Voltage the pin survives: its absolute maximum is the safe choice (bus-fault-rated CAN transceivers tolerate about ±58 V).' },
      { kind: 'number', key: 'vint', symbol: 'V_int', label: 'IC clamp onset', unit: 'V', min: 0.1, max: 1000, visible: (_s, r) => isClampPin(r), limitNote: 'The onset of the pin’s own clamp must be more than 0.', help: 'Where the pin’s own ESD diode starts to conduct, about V_DD + 0.7 V for a diode to the rail. ICs rarely publish it.' },
      { kind: 'number', key: 'rint', symbol: 'R_int', label: 'IC clamp resistance', unit: 'Ω', min: 0.01, max: 1e4, visible: (_s, r) => isClampPin(r), limitNote: 'The resistance must be more than 0.', help: 'Resistance of the pin’s own clamp path; about 1 Ω is typical of on-chip ESD diodes (illustrative).' },
      { kind: 'number', key: 'vhbm', symbol: 'V_HBM', label: 'IC HBM rating', units: U_KV, unitKey: 'vhbmUnit', optional: true, zeroHint: 'not used', min: 1, max: 100e3, visible: (_s, r) => isClampPin(r), help: 'Human-body-model rating of the pin. V_HBM / 1.5 kΩ gives an indicative current the pin survives; HBM does not predict system-level robustness, so it is a guide only.' },
      { kind: 'number', key: 'rs', symbol: 'R_s', label: 'Series resistor', units: U_RS, unitKey: 'rsUnit', solvable: true, min: 0, max: RS_MAX, visible: (_s, r) => isClampPin(r), limitNote: 'The series resistor cannot be negative; above 100 kΩ it would block the signal.', onUnsolve: (_s, r) => (r.solveFor = 'an'), help: 'Resistor between the clamp and the IC pin: it diverts current into the clamp. Solved: the smallest value that meets the IC-current target.' },
      {
        kind: 'select',
        key: 'measure',
        label: 'Judge the IC at',
        options: [
          { value: 't30', label: '30 ns (datasheet clamp)' },
          { value: 'peak', label: 'Whole pulse (peak)' },
        ],
        // the measure changes what a typed target means: back to analysis (style guide §5a)
        apply: (_v: string, _s, r) => (r.solveFor = 'an'),
        help: 'Datasheets quote the clamp voltage 30 ns after the strike. The whole-pulse peak includes the first-nanosecond spike from the stub inductance, which no clamp holds to a DC limit.',
      },
      { kind: 'number', key: 'vic', symbol: 'V_IC', label: 'Voltage at the IC', unit: 'V', solvable: true, min: -1e6, max: 1e6, visible: (_s, r) => !isClampPin(r), solvedWhen: (_s, r) => r.solveFor === 'an', onSolve: (_s, r) => (r.solveFor = 'an'), help: 'Voltage at the IC pin by the chosen measure. An answer, or the target when solving the test voltage, R_dyn or the stub.' },
      { kind: 'number', key: 'iic', symbol: 'I_IC', label: 'Current into the IC', unit: 'A', solvable: true, min: 0, max: 1e4, visible: (_s, r) => isClampPin(r), solvedWhen: (_s, r) => r.solveFor === 'an', onSolve: (_s, r) => (r.solveFor = 'an'), help: 'Current into the IC pin by the chosen measure. An answer, or the target when solving the series resistor, the test voltage, R_dyn or the stub (about 75 % of V_HBM / 1.5 kΩ is a common goal).' },
    ],
  },
];

// ── formatting
const fV = (v: number, d = 4) => si(v, 'V', d);
const fA = (v: number, d = 3) => si(v, 'A', d);
const fkV = (v: number) => `${+(v / 1e3).toPrecision(4)} kV`;
const fR = (v: number) => si(v, 'Ω', 4);
const fL = (v: number) => si(v, 'H', 4);
const fC = (v: number) => si(v, 'F', 3);

function finite(name: string, v: unknown): number {
  if (typeof v !== 'number' || !Number.isFinite(v)) throw new InputError(`${name} is not a number.`, [`${name} needs a finite number.`]);
  return v;
}

/** The analysed clamp of a part on this line. */
function clampOf(p: Part, vdd: number): Clamp {
  const k = kindOf(p);
  return { v0: k === 'steer' ? vdd + p.v0 : p.v0, r: k === 'poly' ? 0 : p.r };
}

const standoffOf = (p: Part, vdd: number) => (kindOf(p) === 'steer' ? vdd + 0.3 : p.vrwm);

interface Ctx {
  s: EsdState;
  pin: IcPin;
  open: boolean;
  measure: 't30' | 'peak';
}

/** The judged quantity (V_IC for an open pin, I_IC for a clamped pin) by a measure. */
function metric(c: Ctx, vEsd: number, cl: Clamp, L: number, rs: number, measure = c.measure): number {
  const sm = discharge(vEsd, cl, L, { ...c.pin, rs }, T60 + 1e-9);
  if (c.open) return measure === 't30' ? sm.vic30 : sm.vicPeak;
  return measure === 't30' ? sm.iic30 : sm.iicPeak;
}

/** Bisection on a monotone predicate: the boundary between `ok(lo)` and `!ok(hi)`. */
function boundary(ok: (x: number) => boolean, lo: number, hi: number, log = false): number {
  for (let i = 0; i < 200; i++) {
    const m = log && lo > 0 ? Math.sqrt(lo * hi) : (lo + hi) / 2;
    if (ok(m)) lo = m;
    else hi = m;
    if (Math.abs(hi - lo) <= 1e-14 * Math.max(Math.abs(hi), 1e-30)) break;
  }
  return lo;
}

export function compute(st: EsdState): CalcReport {
  try {
    return run(st);
  } catch (e) {
    return { ...errorReport(ID, e), solveFor: st.solveFor };
  }
}

function checkPart(p: Part, label: string): void {
  const k = kindOf(p);
  finite(`${label} clamp onset`, p.v0);
  finite(`${label} capacitance`, p.c);
  if (k !== 'poly') finite(`${label} dynamic resistance`, p.r);
  if (p.ir != null) finite(`${label} leakage`, p.ir);
  if (k !== 'steer' && !(p.v0 > 0)) throw new InputError(`${label} clamp onset must be more than 0.`, ['A TVS breaks down, and a polymer fires, at some positive voltage: enter V_BR (minimum) or the datasheet clamp voltage.']);
  if (p.v0 < 0 || p.r < 0 || p.c < 0 || (p.ir != null && p.ir < 0)) throw new InputError(`${label} values cannot be negative.`, ['Onset, resistance, capacitance and leakage are all zero or more.']);
  if (k !== 'steer' && !(finite(`${label} standoff voltage`, p.vrwm) > 0)) throw new InputError(`${label} standoff voltage must be more than 0.`, ['The standoff is the voltage the part tolerates without conducting.']);
  if (k === 'tvs' && p.vrwm > p.v0)
    throw new InputError(`${label} standoff voltage (${fV(p.vrwm)}) is above its breakdown voltage (${fV(p.v0)}).`, [
      'A TVS stays off up to its standoff voltage V_RWM and starts to conduct at its breakdown voltage V_BR, so V_RWM is always below V_BR (typically 5–15 % below).',
      'Check the two values against the datasheet: the onset here is the minimum breakdown voltage.',
    ]);
}

function run(st: EsdState): CalcReport {
  const s: EsdState = structuredClone(st);
  const sf = s.solveFor;
  if (!(['an', 'vesd', 'rdyn', 'lstub', 'rs'] as string[]).includes(sf)) throw new InputError(`Unknown solve-for choice "${String(sf)}".`, ['Click ◎ beside the IC voltage or current, the test voltage, R_dyn, the stub or the series resistor.']);
  const one = s.view !== 'compare';
  if (sf === 'rdyn' && !one) throw new InputError('The dynamic resistance can be solved only in the one-part view.', ['In the comparison each candidate has its own resistance; switch to “One part in detail” to solve it.']);
  const open = s.pin !== 'clamp';
  if (sf === 'rs' && open) throw new InputError('The series resistor can be solved only when the IC pin has its own clamp.', ['A pin that does not conduct takes no current, so a series resistor changes nothing. Choose “Has its own clamp” to size it.']);
  if (sf === 'rdyn' && kindOf(s.part) === 'poly') throw new InputError('A polymer clamp has no dynamic resistance to solve.', ['The polymer is modelled at its datasheet clamp voltage with no slope. Choose a TVS or a steering array.']);
  if (sf !== 'vesd' && !(finite('Test voltage', s.vesd) > 0)) throw new InputError('Test voltage must be more than 0.', ['The generator is charged to the test voltage; it must be positive.']);
  const z0 = finite('Line impedance', s.z0);
  const fsig = finite('Signal frequency', s.fsig);
  const vwork = finite('Working voltage', s.vwork);
  const vdd = finite('Supply rail', s.vdd);
  if (sf !== 'lstub' && finite('Stub inductance', s.lstub) < 0) throw new InputError('Stub inductance cannot be negative.', ['Every trace and via has some inductance, zero or more.']);
  if (!(z0 > 0)) throw new InputError('Line impedance must be more than 0.', ['Enter the single-ended impedance of the line.']);
  if (!(fsig > 0)) throw new InputError('Signal frequency must be more than 0.', ['Enter the highest frequency of the signal (half the bit rate).']);
  if (vwork < 0 || vdd < 0) throw new InputError('Voltages on the line cannot be negative here.', ['Enter the working voltage and the supply rail as positive magnitudes.']);
  const ilmax = finite('Allowed loss', s.ilmax);
  const tr = finite('Signal rise time', s.tr);
  const dtr = finite('Allowed slow-down', s.dtr);
  if (!(ilmax > 0) || !(tr > 0) || !(dtr > 0)) throw new InputError('The capacitance budget values must be more than 0.', ['The allowed loss, the rise time and the allowed slow-down are all positive.']);
  const irmax = s.irmax == null ? null : finite('Leakage budget', s.irmax);
  const vicmax = finite('IC voltage limit', s.vicmax);
  if (open && !(vicmax > 0)) throw new InputError('IC voltage limit must be more than 0.', ['Enter the voltage the IC pin survives, such as its absolute maximum.']);
  const pin: IcPin = open ? { vint: null, rint: 1, rs: 0 } : { vint: finite('IC clamp onset', s.vint), rint: finite('IC clamp resistance', s.rint), rs: sf === 'rs' ? 0 : finite('Series resistor', s.rs) };
  if (!open && (!(pin.vint! > 0) || !(pin.rint > 0))) throw new InputError('The IC clamp onset and resistance must be more than 0.', ['The pin’s own clamp starts at a positive voltage and has some resistance.']);
  if (!open && pin.rs < 0) throw new InputError('Series resistor cannot be negative.', ['Enter 0 Ω for no resistor.']);
  const vhbm = open || s.vhbm == null ? null : finite('IC HBM rating', s.vhbm);
  if (vhbm != null && !(vhbm > 0)) throw new InputError('IC HBM rating must be more than 0.', ['Leave it blank to skip the HBM guide.']);
  const iGuide = vhbm != null ? hbmCurrent(vhbm) : null;

  // the parts
  if (one) checkPart(s.part, 'The part’s');
  else {
    if (!Array.isArray(s.cands) || !s.cands.length) throw new InputError('Add at least one candidate.', ['The comparison needs one to four clamps.']);
    s.cands.forEach((p, i) => checkPart(p, `Candidate ${i + 1}:`));
  }
  const pick = one ? 0 : Math.min(Math.max(Math.round(finite('Candidate analysed', s.pick)), 1), s.cands.length) - 1;
  if (!one) s.pick = pick + 1;
  const part = one ? s.part : s.cands[pick];
  const kind = kindOf(part);
  if (one && kind === 'tvs') {
    finite('8/20 µs peak current', part.ipp);
    finite('8/20 µs peak power', part.ppp);
    if (!(part.ipp > 0) || !(part.ppp > 0)) throw new InputError('The 8/20 µs peak current and power must be more than 0.', ['Both come from the datasheet’s absolute-maximum table.']);
    if (part.ppp / part.ipp < part.v0)
      throw new InputError(`The clamp voltage implied by the 8/20 µs ratings (${fV(part.ppp / part.ipp)}) is below the breakdown voltage (${fV(part.v0)}).`, [
        'P_PP / I_PP is the clamp voltage at the rated surge current, and a clamp only rises above its breakdown voltage as the current grows.',
        'Check P_PP, I_PP and V_BR against the datasheet.',
      ]);
  }
  const ctx: Ctx = { s, pin, open, measure: sf === 'lstub' ? 'peak' : s.measure };
  const fail = (msg: string, detail: ErrorDetailItem[]) => failReport(ID, msg, detail, { solveFor: sf });
  const notes: string[] = [];

  // ── solve
  let cl = clampOf(part, vdd);
  const tName = open ? 'voltage at the IC' : 'current into the IC';
  const tFmt = (x: number) => (open ? fV(x) : fA(x));
  const target = sf === 'an' ? NaN : finite(open ? 'Voltage at the IC' : 'Current into the IC', open ? s.vic : s.iic);
  if (sf !== 'an' && sf !== 'rs' && open && target <= cl.v0 && (ctx.measure === 'peak' || s.lstub === 0))
    return fail(`The target voltage at the IC (${fV(target)}) is not above the clamp onset (${fV(cl.v0)}).`, [
      'During a strike the clamp conducts the whole discharge current, so the line rises above the clamp onset (at 30 ns only a stub, with the current falling, can pull it a little below).',
      `Choose a target above ${fV(cl.v0)}, or a clamp with a lower onset.`,
    ]);
  const L0 = sf === 'lstub' ? 0 : s.lstub;
  if (sf === 'vesd') {
    const m = (v: number) => metric(ctx, v, cl, L0, pin.rs);
    // Harness flags kept (medium "roundtrip"): when the judged value falls with V_ESD (zero-R clamp + stub at
    // 30 ns), the highest passing test voltage is the 50 kV cap, not the present one, and a target the cap
    // over-meets leaves V_IC below it; both are stated in a note. Typed impossible targets stay errors.
    // The judged value need not rise with the test voltage: at 30 ns the current is falling, so a stub can
    // pull the IC voltage down as the strike grows. Scan the whole range, then refine the highest crossing.
    const NS = 64;
    const vs = Array.from({ length: NS + 1 }, (_, i) => VESD_MIN * (VESD_MAX / VESD_MIN) ** (i / NS));
    const ok = vs.map((v) => m(v) <= target);
    const hi = ok.lastIndexOf(true);
    if (hi < 0) {
      let kMin = 0;
      vs.forEach((v, i) => m(v) < m(vs[kMin]) && (kMin = i));
      return fail(`No test voltage from ${fV(VESD_MIN)} to ${fkV(VESD_MAX)} keeps the ${tName} at or below the target (${tFmt(target)}).`, [
        `The lowest ${tName} in that range is ${tFmt(m(vs[kMin]))}, at ${fkV(vs[kMin])}. The clamp onset (${fV(cl.v0)}), its resistance and the stub already put more than the target on the IC.`,
        'Raise the target, use a clamp with a lower onset or resistance, or shorten the stub.',
      ]);
    }
    s.vesd = hi === NS ? VESD_MAX : boundary((v) => m(v) <= target, vs[hi], vs[hi + 1], true);
    if (hi === NS) notes.push(`The target is met up to the top of the range, ${fkV(VESD_MAX)} (here ${tFmt(m(VESD_MAX))}), so the answer is capped there${open && ctx.measure === 't30' ? ': at 30 ns the current is falling, so the stub lowers the voltage as the strike grows' : ''}.`);
    const lo = ok.indexOf(true);
    if (ok.slice(lo, hi + 1).includes(false) || lo > 0) notes.push(`The target is not met at every lower test voltage: it holds ${lo > 0 ? `only from about ${fkV(boundary((v) => !(m(v) <= target), vs[lo - 1], vs[lo], true))}` : 'only in parts of the range'} up to the answer. Check the levels table.`);
  } else if (sf === 'rdyn') {
    const m = (r: number) => metric(ctx, s.vesd, { ...cl, r }, s.lstub, pin.rs);
    if (m(0) > target)
      return fail(`Even with no dynamic resistance the ${tName} (${tFmt(m(0))}) is above the target (${tFmt(target)}).`, [
        ctx.measure === 't30' ? `At 30 ns the current is ${fA(iecCurrent(T30, s.vesd))}; with the onset (${fV(cl.v0)}) and the stub the IC already sees more than the target.` : `The stub inductance adds L·di/dt on the rising edge (${fV(s.lstub * maxSlope(s.vesd))} for ${fL(s.lstub)}), on top of the onset (${fV(cl.v0)}).`,
        'Use a clamp with a lower onset, shorten the stub, or raise the target.',
      ]);
    if (m(R_MAX) <= target) return fail(`Even a dynamic resistance of ${fR(R_MAX)} keeps the ${tName} below the target (${tFmt(target)}).`, ['Any clamp resistance up to 100 Ω meets this target, so there is no largest value to report. Lower the target, or solve for the test voltage instead.']);
    s.part.r = boundary((r) => m(r) <= target, 0, R_MAX);
    cl = { ...cl, r: s.part.r };
  } else if (sf === 'lstub') {
    const m = (L: number) => metric(ctx, s.vesd, cl, L, pin.rs, 'peak');
    if (m(0) > target)
      return fail(`Even with no stub the peak ${tName} (${tFmt(m(0))}) is above the target (${tFmt(target)}).`, [
        `Without any inductance the IC sees the clamp voltage at the first current peak (${fA(iecCurrent(1.46e-9, s.vesd))}).`,
        'Use a clamp with a lower onset or resistance, lower the test voltage, or raise the target.',
      ]);
    if (m(L_MAX) <= target) return fail(`Even a ${fL(L_MAX)} stub keeps the peak ${tName} below the target (${tFmt(target)}).`, ['Any stub up to 1 µH meets this target, so there is no largest value to report. Lower the target.']);
    s.lstub = boundary((L) => m(L) <= target, 0, L_MAX);
  } else if (sf === 'rs') {
    const m = (r: number) => metric(ctx, s.vesd, cl, s.lstub, r);
    if (!(target >= 0)) return fail('The target current into the IC cannot be negative.', ['Enter the current the pin may take, 0 A or more.']);
    if (m(0) <= target) s.rs = 0;
    else if (m(RS_MAX) > target)
      return fail(`Even ${fR(RS_MAX)} in series leaves more current in the IC (${fA(m(RS_MAX))}) than the target (${fA(target)}).`, [
        `The clamp (${fV(cl.v0)} onset) rises above the IC’s own clamp onset (${fV(pin.vint!)}) and drives current through any resistor.`,
        'Use a clamp with a lower onset, raise the target, or lower the test voltage.',
      ]);
    else s.rs = boundary((r) => !(m(r) <= target), 0, RS_MAX, false) ;
    // boundary returns the last failing value; step to the first passing one
    if (s.rs > 0 && m(s.rs) > target) s.rs = nextUp(s.rs, (r) => m(r) <= target);
    pin.rs = s.rs;
  }

  // ── forward analysis of the analysed part
  const L = s.lstub;
  const vesd = s.vesd;
  const pulse = simulate(vesd, cl, L, pin);
  const sm = pulse.sm;
  const vicM = ctx.measure === 't30' ? sm.vic30 : sm.vicPeak;
  const iicM = ctx.measure === 't30' ? sm.iic30 : sm.iicPeak;
  const ipk = iecCurrent(1.46e-9, vesd);
  const slope = maxSlope(vesd);
  const spike = L * slope;
  const rating = s.mode === 'contact' ? part.vc : part.va;
  const standoff = standoffOf(part, vdd);

  // capacitance budget
  const cMax = s.budget === 'loss' ? cForLoss(ilmax, fsig, z0) : cForRise(tr, dtr / 100, z0);
  const verdicts = (one ? [part] : s.cands).map((p) => judge(p, ctx, s, cMax, irmax, iGuide));
  const v0 = verdicts[pick];

  const report: CalcReport = { ...emptyReport(ID), solveFor: sf };
  const { warnings } = report;
  report.notes = notes;
  const item = (key: string, label: string, value: number | string | boolean | null, unit: string, display: string, extra: Partial<ResultItem> = {}): ResultItem => ({ key, label, value, unit, display, ...extra });
  const res: ResultItem[] = [];

  // ── headline
  if (sf === 'vesd') res.push(item('vesd', 'Highest test voltage', s.vesd, 'V', fkV(s.vesd), { symbol: 'V_ESD', solved: true, primary: true, note: `${s.mode} discharge · ${open ? 'V_IC' : 'I_IC'} ≤ ${tFmt(target)}` }));
  if (sf === 'rdyn') res.push(item('part.r', 'Largest dynamic resistance', s.part.r, 'Ω', fR(s.part.r), { symbol: 'R_dyn', solved: true, primary: true, note: `for ${tFmt(target)} at the IC` }));
  if (sf === 'lstub') res.push(item('lstub', 'Largest stub inductance', s.lstub, 'H', fL(s.lstub), { symbol: 'L_stub', solved: true, primary: true, note: `≈ ${+(s.lstub / 1e-9).toPrecision(2)} mm of trace and via · whole-pulse peak` }));
  if (sf === 'rs') {
    const e24 = nextE24(s.rs);
    res.push(item('rs', 'Series resistor', s.rs, 'Ω', fR(s.rs), { symbol: 'R_s', solved: true, primary: true, note: s.rs === 0 ? 'the clamp alone meets the target' : `next E24: ${fR(e24)} · ${nameOf(part)}` }));
  }
  if (open) {
    const pass = vicM <= vicmax;
    res.push(item('vic', 'Voltage at the IC', vicM, 'V', fV(vicM), { symbol: 'V_IC', primary: true, solved: sf === 'an', tone: sf === 'an' ? (pass ? 'pass' : 'fail') : '', note: `${ctx.measure === 't30' ? 'at 30 ns' : 'whole-pulse peak'} · limit ${fV(vicmax)}` }));
    if (ctx.measure === 't30') res.push(item('vicPeak', 'Peak at the IC', sm.vicPeak, 'V', fV(sm.vicPeak), { symbol: 'V_IC,pk', primary: true, tone: sm.vicPeak > vicmax ? 'warn' : '', note: `incl. the ${fV(spike, 3)} stub spike` }));
  } else {
    const ok = iGuide == null || iicM <= iGuide;
    res.push(item('iic', 'Current into the IC', iicM, 'A', fA(iicM), { symbol: 'I_IC', primary: true, solved: sf === 'an', tone: sf === 'an' && iGuide != null ? (ok ? 'pass' : 'warn') : '', note: `${ctx.measure === 't30' ? 'at 30 ns' : 'whole-pulse peak'}${iGuide != null ? ` · HBM guide ${fA(iGuide)}` : ''}` }));
    res.push(item('vicPin', 'Voltage at the IC pin', sm.vicPeak, 'V', fV(sm.vicPeak), { symbol: 'V_IC,pk', primary: false, group: 'Clamp', note: 'peak, set by the pin’s own clamp' }));
  }
  res.push(item('ipk', 'First-peak current', ipk, 'A', fA(ipk), { symbol: 'I_p', primary: true, note: `${fkV(vesd)} ${s.mode}` }));
  if (!one) {
    const first = verdicts.findIndex((v) => !v.fails.length);
    res.push(item('firstPass', 'First candidate that passes', first >= 0 ? first + 1 : null, '', first >= 0 ? `${first + 1} · ${nameOf(s.cands[first])}` : 'none', { primary: true, tone: first >= 0 ? (verdicts[first].warns.length ? 'warn' : 'pass') : 'fail', note: first >= 0 && verdicts[first].warns.length ? 'with warnings' : '' }));
    res.push(item('cMax', 'Capacitance budget', cMax, 'F', fC(cMax), { symbol: 'C_max', primary: true, note: s.budget === 'loss' ? `${ilmax} dB at ${si(fsig, 'Hz', 3)}` : `+${dtr} % on ${si(tr, 's', 3)}` }));
  }

  // ── pulse group
  res.push(
    item('i30', 'Current at 30 ns', iecCurrent(T30, vesd), 'A', fA(iecCurrent(T30, vesd)), { group: 'IEC 61000-4-2 pulse', symbol: 'I₃₀' }),
    item('i60', 'Current at 60 ns', iecCurrent(T60, vesd), 'A', fA(iecCurrent(T60, vesd)), { group: 'IEC 61000-4-2 pulse', symbol: 'I₆₀' }),
    item('rise', 'Rise time 10–90 %', 0.81e-9, 's', '0.81 ns', { group: 'IEC 61000-4-2 pulse', note: 'standard: 0.8 ns ± 25 %' }),
    item('slope', 'Steepest slope', slope, 'A/s', `${+(slope / 1e9).toPrecision(3)} A/ns`, { group: 'IEC 61000-4-2 pulse' }),
    item('energy', 'Energy into the clamp', sm.energy, 'J', si(sm.energy, 'J', 3), { group: 'IEC 61000-4-2 pulse', note: 'first 300 ns' }),
  );
  // ── clamp group
  const g = `Clamp · ${nameOf(part)}`;
  res.push(
    item('vclamp', 'Clamp voltage at first peak', sm.vclampFirst, 'V', fV(sm.vclampFirst), { group: g, note: `V₀ ${fV(cl.v0)} + R·I` }),
    item('vline', 'Line voltage at first peak', sm.vlineFirst, 'V', fV(sm.vlineFirst), { group: g, note: 'incl. the stub' }),
    item('spike', 'Stub spike', spike, 'V', fV(spike, 3), { group: g, symbol: 'L·di/dt', note: 'at the steepest slope' }),
    item('vic30', 'IC voltage at 30 ns', sm.vic30, 'V', fV(sm.vic30), { group: g }),
    item('vic60', 'IC voltage at 60 ns', sm.vic60, 'V', fV(sm.vic60), { group: g }),
  );
  if (open) res.push(item('margin', 'Margin to the IC limit', vicmax - vicM, 'V', fV(vicmax - vicM), { group: g, tone: vicmax - vicM < 0 ? 'fail' : '' }));
  else
    res.push(
      item('iicPeak', 'IC current, peak', sm.iicPeak, 'A', fA(sm.iicPeak), { group: g, tone: iGuide != null && sm.iicPeak > iGuide ? 'warn' : '' }),
      item('iic30', 'IC current at 30 ns', sm.iic30, 'A', fA(sm.iic30), { group: g, tone: iGuide != null && sm.iic30 > iGuide ? 'warn' : '' }),
      item('share', 'Share taken by the clamp', sm.icFirst / ipk, '', `${((sm.icFirst / ipk) * 100).toFixed(1)} %`, { group: g, note: 'at the first peak' }),
      item('prs', 'Peak power in R_s', sm.iicPeak ** 2 * pin.rs, 'W', si(sm.iicPeak ** 2 * pin.rs, 'W', 3), { group: g, note: 'for a few ns: a pulse-rated resistor' }),
    );
  // ── ratings
  res.push(
    item('standoff', 'Standoff vs working', standoff, 'V', `${fV(standoff)} vs ${fV(vwork)}`, { group: 'Ratings', tone: standoff >= vwork ? 'pass' : 'fail', note: kind === 'steer' ? 'V_DD + 0.3 V' : '' }),
    item('iecRating', `IEC ${s.mode} rating`, rating, 'V', rating == null ? 'not stated' : `${fkV(rating)} vs ${fkV(vesd)}`, { group: 'Ratings', tone: rating == null ? 'warn' : rating >= vesd ? 'pass' : 'fail' }),
    item('leak', 'Leakage', part.ir, 'A', part.ir == null ? 'not stated' : fA(part.ir), { group: 'Ratings', tone: irmax != null && (part.ir == null ? 'warn' : part.ir > irmax ? 'fail' : '') || '' }),
  );
  if (one && kind === 'tvs') {
    const eRated = surgeEnergy(part.ipp, part.v0, part.ppp / part.ipp, part.ipp);
    res.push(
      item('pEsd', 'Peak power in the ESD pulse', sm.vclampFirst * sm.icFirst, 'W', `${si(sm.vclampFirst * sm.icFirst, 'W', 3)} (${((sm.vclampFirst * sm.icFirst) / part.ppp).toFixed(1)} × P_PP)`, { group: 'Ratings', note: 'not comparable with the 8/20 µs rating' }),
      item('eRatio', 'ESD energy / rated 8/20 energy', sm.energy / eRated, '', `${si(sm.energy, 'J', 3)} / ${si(eRated, 'J', 3)}`, { group: 'Ratings', tone: sm.energy > eRated ? 'fail' : '' }),
    );
    if (s.isurge != null && s.isurge > 0) {
      const vcS = part.v0 + ((part.ppp / part.ipp - part.v0) * s.isurge) / part.ipp;
      res.push(
        item('vSurge', 'Clamp voltage in the surge', vcS, 'V', fV(vcS), { group: 'Surge', note: 'linear from V_BR to P_PP / I_PP' }),
        item('surgeRatio', 'Surge vs rated current', s.isurge / part.ipp, '', `${fA(s.isurge)} vs ${fA(part.ipp)}`, { group: 'Surge', tone: s.isurge > part.ipp ? 'fail' : 'pass' }),
      );
      if (s.isurge > part.ipp) warnings.push(`The surge current (${fA(s.isurge)}) is above the part’s 8/20 µs rating (${fA(part.ipp)}): it will fail. Use a larger TVS (SMA/SMB package) at the connector, with this part behind a series resistor or inductor.`);
    }
    if (sm.energy > eRated) warnings.push(`The ESD pulse puts ${si(sm.energy, 'J', 3)} into the TVS, more than it absorbs in its rated 8/20 µs pulse (${si(eRated, 'J', 3)}). Choose a part with a higher surge rating.`);
  }
  // ── signal
  const loss = shuntLoss(fsig, part.c, z0);
  const f3 = shuntF3db(part.c, z0);
  res.push(
    item('loss', 'Insertion loss at f_sig', loss, 'dB', `${loss.toFixed(3)} dB`, { group: 'Signal', tone: part.c > cMax ? 'fail' : '' }),
    item('f3db', '−3 dB frequency', Number.isFinite(f3) ? f3 : null, 'Hz', Number.isFinite(f3) ? si(f3, 'Hz', 3) : '∞ (no capacitance)', { group: 'Signal' }),
    item('trAdd', 'Rise time of the clamp alone', shuntRise(part.c, z0), 's', si(shuntRise(part.c, z0), 's', 3), { group: 'Signal', note: '2.2 × Z₀/2 × C' }),
    ...(one ? [item('cMax', 'Capacitance budget', cMax, 'F', `${fC(cMax)} (part ${fC(part.c)})`, { group: 'Signal', tone: part.c > cMax ? 'fail' : 'pass' })] : []),
  );
  if (iGuide != null) res.push(item('iHbm', 'HBM-equivalent current', iGuide, 'A', fA(iGuide), { group: 'Signal', note: 'V_HBM / 1.5 kΩ, indicative' }));
  report.results = res;

  // ── warnings for the analysed part
  for (const w of v0.text) warnings.push(w);
  if (!open && pin.rs > 0) warnings.push(`R_s = ${fR(pin.rs)} with a few pF of IC input capacitance forms a low-pass of about ${si(1 / (2 * Math.PI * pin.rs * 3e-12), 'Hz', 2)} (3 pF): check it against the signal.`);
  report.notes.push(
    s.mode === 'air' ? 'Air discharge: the contact waveform at the air voltage, an upper estimate (the standard defines no air-discharge current).' : 'IEC 61000-4-2 contact waveform (Annex B equation), scaled with the test voltage; the generator is a current source.',
    `Clamp as V₀ + R·I with V₀ at the datasheet minimum and no turn-on overshoot; the stub adds L·di/dt.${open ? ' The IC pin is assumed not to conduct.' : ' The IC pin conducts through its own clamp behind R_s.'}`,
  );

  // ── status
  if (one) {
    report.status = v0.fails.length ? { text: 'FAIL', tone: 'fail' } : v0.spike ? { text: 'PASS (spike above limit)', tone: 'warn' } : v0.warns.length ? { text: 'PASS (see warnings)', tone: 'warn' } : { text: 'PASS', tone: 'pass' };
  } else {
    const n = verdicts.filter((v) => !v.fails.length).length;
    report.status = n ? { text: `${n} OF ${verdicts.length} PASS`, tone: verdicts.some((v) => !v.fails.length && !v.warns.length) ? 'pass' : 'warn' } : { text: 'NONE PASSES', tone: 'fail' };
    if (!n) warnings.push('No candidate passes every check: relax the capacitance budget, add a series resistor, or look for a part with a lower onset and capacitance.');
  }
  report.summary = `${fkV(vesd)} ${s.mode} · ${nameOf(part)} · stub ${fL(L)} · ${open ? `IC limit ${fV(vicmax)}` : `R_s ${fR(pin.rs)}`} · Z₀ ${si(z0, 'Ω', 3)} at ${si(fsig, 'Hz', 3)}`;
  report.details = { pick: pick + 1, iGuide, summary: sm, vesd, lstub: L, rs: pin.rs, r: cl.r, v0: cl.v0, verdicts: verdicts.map((v) => ({ fails: v.fails, warns: v.warns })) };

  // ── tables and graphs
  report.tables = one ? [levelTable(ctx, cl, L, part, vicmax, iGuide)] : [candTable(ctx, s, verdicts)];
  report.graphs = one ? oneGraphs(ctx, pulse, cl, L, vicmax, iGuide) : compareGraphs(ctx, s, cMax, iGuide, pick);
  return report;
}

/** Steepest slope of the contact current (A/s), at test voltage v. */
function maxSlope(v: number): number {
  let m = 0;
  for (let t = 0.05e-9; t < 2e-9; t += 0.005e-9) m = Math.max(m, iecSlope(t, v));
  return m;
}

function nextE24(r: number): number {
  if (!(r > 0)) return 0;
  const d = Math.floor(Math.log10(r));
  for (const dd of [d, d + 1]) for (const m of E_SERIES.E24) if (+(m * 10 ** dd).toPrecision(3) >= r * (1 - 1e-12)) return +(m * 10 ** dd).toPrecision(3);
  return r;
}

/** Smallest x ≥ x0 with ok(x), stepping up by relative 1e-12 (bisection leaves the boundary a hair on the failing side). */
function nextUp(x0: number, ok: (x: number) => boolean): number {
  let x = x0;
  for (let i = 0; i < 60 && !ok(x); i++) x = x0 * (1 + 1e-13 * 2 ** i);
  return x;
}

interface Verdict {
  fails: string[];
  warns: string[];
  spike: boolean;
  text: string[];
  /** IC quantity by the measure, and peak */
  m: number;
  pk: number;
  sm: PulseSummary;
}

function judge(p: Part, c: Ctx, s: EsdState, cMax: number, irmax: number | null, iGuide: number | null): Verdict {
  const cl = clampOf(p, s.vdd);
  const sm = discharge(s.vesd, cl, s.lstub, c.pin, T60 + 1e-9);
  const fails: string[] = [];
  const warns: string[] = [];
  const text: string[] = [];
  let spike = false;
  const k = kindOf(p);
  const m = c.open ? (c.measure === 't30' ? sm.vic30 : sm.vicPeak) : c.measure === 't30' ? sm.iic30 : sm.iicPeak;
  const pk = c.open ? sm.vicPeak : sm.iicPeak;
  if (c.open) {
    if (m > s.vicmax) {
      fails.push('IC voltage');
      text.push(`The IC sees ${fV(m)} ${c.measure === 't30' ? 'at 30 ns' : 'at the peak'}, above its ${fV(s.vicmax)} limit: use a clamp with a lower breakdown voltage or dynamic resistance, shorten the stub, or choose an IC with a higher rating.`);
    } else if (c.measure === 't30' && sm.vicPeak > s.vicmax) {
      spike = true;
      warns.push('spike');
      text.push(`The first-nanosecond spike reaches ${fV(sm.vicPeak)} at the IC (limit ${fV(s.vicmax)}), mostly the stub’s L·di/dt: place the clamp at the connector, right on the line, with its own short via to ground. Real ICs usually survive a nanosecond above their DC limit, but check the IC maker’s system-level guidance.`);
    }
  } else if (iGuide != null && Math.max(sm.iicPeak, sm.iic30) > iGuide) {
    warns.push('IC current');
    text.push(`The IC pin takes ${fA(sm.iicPeak)} at the peak and ${fA(sm.iic30)} at 30 ns, above the ${fA(iGuide)} its HBM rating suggests (indicative only): add or raise the series resistor, or use a clamp with a lower onset.`);
  }
  const standoff = standoffOf(p, s.vdd);
  if (standoff < s.vwork) {
    fails.push('standoff');
    text.push(`The ${k === 'steer' ? 'steering array tolerates the line only up to V_DD + 0.3 V' : 'standoff voltage'} (${fV(standoff)}) is below the working voltage (${fV(s.vwork)}): the clamp would conduct in normal use and may overheat. Choose a part rated for the working voltage.`);
  }
  const rating = s.mode === 'contact' ? p.vc : p.va;
  if (rating == null) {
    warns.push('rating');
    text.push(`The datasheet states no IEC ${s.mode} rating for ${nameOf(p)}: check that it survives ${fkV(s.vesd)}.`);
  } else if (rating < s.vesd) {
    fails.push('IEC rating');
    text.push(`${nameOf(p)} is rated for ${fkV(rating)} ${s.mode} discharge, below the ${fkV(s.vesd)} test: it may be destroyed. Choose a part rated at least for the test level.`);
  }
  if (p.c > cMax) {
    fails.push('capacitance');
    text.push(`${nameOf(p)} has ${fC(p.c)}, above the ${fC(cMax)} the line allows: the signal would be degraded. Use a lower-capacitance clamp.`);
  }
  if (irmax != null) {
    if (p.ir == null) {
      warns.push('leakage');
      text.push(`The leakage of ${nameOf(p)} is not stated: check it against the ${fA(irmax)} budget.`);
    } else if (p.ir > irmax) {
      fails.push('leakage');
      text.push(`${nameOf(p)} leaks up to ${fA(p.ir)}, above the ${fA(irmax)} budget.`);
    }
  }
  if (k === 'poly') {
    warns.push('polymer');
    text.push(`${nameOf(p)} is judged at its datasheet clamp voltage (${fV(p.v0)}); a polymer fires at a much higher trigger voltage in the first nanosecond (hundreds of volts), which this page does not model.`);
  }
  return { fails, warns, spike, text, m, pk, sm };
}

function levelTable(c: Ctx, cl: Clamp, L: number, part: Part, vicmax: number, iGuide: number | null): TableSpec {
  const rows: Record<string, number | string | null>[] = [];
  const disp: Record<string, string>[] = [];
  const tones: ('pass' | 'warn' | 'fail' | '')[] = [];
  for (const mode of ['contact', 'air'] as const)
    IEC_LEVELS[mode].forEach((v, i) => {
      const sm = discharge(v, cl, L, c.pin, T60 + 1e-9);
      const m = c.open ? (c.measure === 't30' ? sm.vic30 : sm.vicPeak) : c.measure === 't30' ? sm.iic30 : sm.iicPeak;
      const pk = c.open ? sm.vicPeak : sm.iicPeak;
      const rating = mode === 'contact' ? part.vc : part.va;
      const lim = c.open ? vicmax : iGuide;
      const over = lim != null && m > lim;
      const tone = over && c.open ? 'fail' : rating != null && rating < v ? 'fail' : (lim != null && pk > lim) || over ? 'warn' : 'pass';
      rows.push({ test: `${mode} level ${i + 1}`, v, ipk: iecCurrent(1.46e-9, v), m, pk });
      disp.push({ test: `${mode === 'contact' ? 'Contact' : 'Air'} level ${i + 1}`, v: fkV(v), ipk: fA(iecCurrent(1.46e-9, v)), m: c.open ? fV(m) : fA(m), pk: c.open ? fV(pk) : fA(pk) });
      tones.push(tone);
    });
  const q = c.open ? 'V_IC' : 'I_IC';
  return {
    id: 'levels',
    title: 'IEC 61000-4-2 levels',
    columns: [
      { key: 'test', label: 'Test', align: 'left' },
      { key: 'v', label: 'Voltage', unit: 'V' },
      { key: 'ipk', label: 'First peak', unit: 'A' },
      { key: 'm', label: `${q} ${c.measure === 't30' ? 'at 30 ns' : 'peak'}`, unit: c.open ? 'V' : 'A' },
      { key: 'pk', label: `${q} peak`, unit: c.open ? 'V' : 'A' },
    ],
    rows,
    display: disp,
    rowTones: tones,
    note: c.open ? 'Red: the IC voltage by the chosen measure is above the limit, or the part is not rated for the level. Yellow: only the whole-pulse spike is above the limit.' : 'Red: the part is not rated for the level. Yellow: the IC current is above the HBM guide (indicative).',
  };
}

function candTable(c: Ctx, s: EsdState, verdicts: Verdict[]): TableSpec {
  const q = c.open ? 'V_IC' : 'I_IC';
  const rows = s.cands.map((p, i) => ({ n: i + 1, part: nameOf(p), m: verdicts[i].m, pk: verdicts[i].pk, c: p.c, standoff: standoffOf(p, s.vdd), ir: p.ir, rating: s.mode === 'contact' ? p.vc : p.va, issues: [...verdicts[i].fails, ...verdicts[i].warns].join(', ') }));
  return {
    id: 'candidates',
    title: `Candidates at ${c.open ? '' : `R_s = ${fR(c.pin.rs)}, `}${fkV(s.vesd)} ${s.mode}`,
    columns: [
      { key: 'n', label: '#' },
      { key: 'part', label: 'Part', align: 'left' },
      { key: 'm', label: `${q} ${c.measure === 't30' ? '30 ns' : 'peak'}`, unit: c.open ? 'V' : 'A' },
      { key: 'pk', label: `${q} peak`, unit: c.open ? 'V' : 'A' },
      { key: 'c', label: 'C', unit: 'F' },
      { key: 'standoff', label: 'Standoff', unit: 'V' },
      { key: 'ir', label: 'Leakage', unit: 'A' },
      { key: 'rating', label: `IEC ${s.mode}`, unit: 'V' },
      { key: 'issues', label: 'Issues', align: 'left' },
    ],
    rows,
    display: rows.map((r) => ({ n: String(r.n), part: r.part, m: c.open ? fV(r.m) : fA(r.m), pk: c.open ? fV(r.pk) : fA(r.pk), c: fC(r.c), standoff: fV(r.standoff), ir: r.ir == null ? 'not stated' : fA(r.ir), rating: r.rating == null ? 'not stated' : fkV(r.rating), issues: r.issues || '—' })),
    rowTones: verdicts.map((v) => (v.fails.length ? 'fail' : v.warns.length ? 'warn' : 'pass')),
    note: 'Red: fails a hard check (IC voltage, standoff, IEC rating, capacitance or leakage budget). Yellow: passes with a warning (spike, IC current above the HBM guide, rating or leakage not stated, polymer trigger not modelled).',
  };
}

const PALETTE = ['#1f4e5f', '#c47b17', '#4f8a8b', '#6b5b95'];

function oneGraphs(c: Ctx, p: ReturnType<typeof simulate>, cl: Clamp, L: number, vicmax: number, iGuide: number | null): GraphSpec[] {
  const s = c.s;
  const keep = p.t.map((t, i) => [t, i] as [number, number]).filter(([t]) => t <= 100e-9);
  const ts = keep.map(([t]) => t);
  const pick = (y: number[]) => keep.map(([, i]) => y[i]);
  const g1: GraphSpec = {
    id: 'pulse',
    title: 'Clamped ESD pulse',
    x: { label: 'Time', unit: 's' },
    y: [
      { id: 'v', label: 'Voltage', unit: 'V' },
      { id: 'i', label: 'Current', unit: 'A', side: 'right' },
    ],
    series: [
      { label: 'At the IC', x: ts, y: pick(p.vic), axis: 'v', color: '#1f4e5f', width: 2.2 },
      { label: 'Clamp (no stub)', x: ts, y: pick(p.vclamp), axis: 'v', color: '#4f8a8b', width: 1.3, dash: [5, 3] },
      { label: 'ESD current', x: ts, y: pick(p.ig), axis: 'i', color: '#c47b17', width: 1.4 },
      ...(c.open ? [] : [{ label: 'Into the IC', x: ts, y: pick(p.iic), axis: 'i', color: '#8b1e1e', width: 1.6 }]),
    ],
    hlines: c.open ? [{ value: vicmax, label: `limit ${fV(vicmax, 3)}`, axis: 'v', color: '#8b1e1e', dash: [5, 4] }] : iGuide != null ? [{ value: iGuide, label: `HBM guide ${fA(iGuide)}`, axis: 'i', color: '#8b1e1e', dash: [5, 4] }] : [],
    vlines: [{ value: T30, label: '30 ns', color: '#9a8f7a', dash: [3, 3] }],
    markers: c.open ? [{ x: T30, y: lerp(ts, pick(p.vic), T30), axis: 'v', label: fV(lerp(ts, pick(p.vic), T30), 3) }] : [{ x: T30, y: lerp(ts, pick(p.iic), T30), axis: 'i', label: fA(lerp(ts, pick(p.iic), T30)) }],
    legend: 'below',
  };
  const top = Math.max(16e3, 1.3 * s.vesd);
  const vs = Array.from({ length: 25 }, (_, i) => 200 + ((top - 200) * i) / 24);
  if (!vs.includes(s.vesd)) vs.push(s.vesd), vs.sort((a, b) => a - b);
  const sums = vs.map((v) => discharge(v, cl, L, c.pin, T60 + 1e-9));
  const yq = (sm: PulseSummary, at30: boolean) => (c.open ? (at30 ? sm.vic30 : sm.vicPeak) : at30 ? sm.iic30 : sm.iicPeak);
  const cur = sums[vs.indexOf(s.vesd)];
  const g2: GraphSpec = {
    id: 'vs-test',
    title: c.open ? 'IC voltage vs test voltage' : 'IC current vs test voltage',
    x: { label: 'Test voltage', unit: 'V' },
    y: [{ id: 'y', label: c.open ? 'Voltage at the IC' : 'Current into the IC', unit: c.open ? 'V' : 'A', includeZero: true }],
    series: [
      { label: 'At 30 ns', x: vs, y: sums.map((x) => yq(x, true)), axis: 'y', color: '#1f4e5f', width: 2.2 },
      { label: 'Whole-pulse peak', x: vs, y: sums.map((x) => yq(x, false)), axis: 'y', color: '#c47b17', width: 1.6, dash: [5, 3] },
    ],
    hlines: c.open ? [{ value: vicmax, label: 'limit', axis: 'y', color: '#8b1e1e', dash: [5, 4] }] : iGuide != null ? [{ value: iGuide, label: 'HBM guide', axis: 'y', color: '#8b1e1e', dash: [5, 4] }] : [],
    vlines: [{ value: s.vesd, label: fkV(s.vesd), color: '#9a8f7a' }],
    markers: [{ x: s.vesd, y: yq(cur, c.measure === 't30'), axis: 'y', label: c.open ? fV(yq(cur, c.measure === 't30'), 3) : fA(yq(cur, c.measure === 't30')) }],
  };
  return [g1, g2, lossGraph(s, [s.part], c, 0)];
}

function lossGraph(s: EsdState, parts: Part[], _c: Ctx, pick: number): GraphSpec {
  const f0 = Math.max(s.fsig / 100, 1e5);
  const fs = Array.from({ length: 121 }, (_, i) => f0 * 10 ** ((4 * i) / 120));
  const cMax = s.budget === 'loss' ? cForLoss(s.ilmax, s.fsig, s.z0) : cForRise(s.tr, s.dtr / 100, s.z0);
  return {
    id: 'loss',
    title: parts.length > 1 ? 'Insertion loss of each clamp' : 'Insertion loss of the clamp',
    x: { label: 'Frequency', unit: 'Hz', log: true },
    y: [{ id: 'l', label: 'Insertion loss', unit: 'dB', includeZero: true }],
    series: [
      ...parts.map((p, i) => ({ label: parts.length > 1 ? `${i + 1} · ${nameOf(p)}` : nameOf(p), x: fs, y: fs.map((f) => shuntLoss(f, p.c, s.z0)), axis: 'l', color: PALETTE[i % 4], width: i === pick ? 2.4 : 1.3 })),
      { label: 'Budget C', x: fs, y: fs.map((f) => shuntLoss(f, cMax, s.z0)), axis: 'l', color: '#8b1e1e', width: 1, dash: [5, 4] },
    ],
    vlines: [{ value: s.fsig, label: 'f_sig', color: '#9a8f7a' }],
  };
}

function compareGraphs(c: Ctx, s: EsdState, _cMax: number, iGuide: number | null, pick: number): GraphSpec[] {
  const out: GraphSpec[] = [];
  const series = s.cands.map((p, i) => {
    const pu = simulate(s.vesd, clampOf(p, s.vdd), s.lstub, c.pin, 100e-9);
    return { label: `${i + 1} · ${nameOf(p)}`, x: pu.t, y: c.open ? pu.vic : pu.iic, axis: 'y', color: PALETTE[i % 4], width: i === pick ? 2.4 : 1.3 };
  });
  out.push({
    id: 'pulses',
    title: c.open ? 'Voltage at the IC, each clamp' : 'Current into the IC, each clamp',
    x: { label: 'Time', unit: 's' },
    y: [{ id: 'y', label: c.open ? 'Voltage at the IC' : 'Current into the IC', unit: c.open ? 'V' : 'A' }],
    series,
    hlines: c.open ? [{ value: s.vicmax, label: 'limit', axis: 'y', color: '#8b1e1e', dash: [5, 4] }] : iGuide != null ? [{ value: iGuide, label: 'HBM guide', axis: 'y', color: '#8b1e1e', dash: [5, 4] }] : [],
    vlines: [{ value: T30, label: '30 ns', color: '#9a8f7a', dash: [3, 3] }],
    legend: 'below',
  });
  if (!c.open) {
    const top = Math.max(50, 3 * c.pin.rs);
    const rs = Array.from({ length: 21 }, (_, i) => (top * i) / 20);
    out.push({
      id: 'vs-rs',
      title: 'IC current vs series resistor',
      x: { label: 'Series resistor', unit: 'Ω' },
      y: [{ id: 'y', label: 'Current into the IC', unit: 'A', includeZero: true }],
      series: s.cands.map((p, i) => ({ label: `${i + 1} · ${nameOf(p)}`, x: rs, y: rs.map((r) => metric(c, s.vesd, clampOf(p, s.vdd), s.lstub, r)), axis: 'y', color: PALETTE[i % 4], width: i === pick ? 2.4 : 1.3 })),
      hlines: iGuide != null ? [{ value: iGuide, label: 'HBM guide', axis: 'y', color: '#8b1e1e', dash: [5, 4] }] : [],
      vlines: [{ value: c.pin.rs, label: `R_s ${fR(c.pin.rs)}`, color: '#9a8f7a' }],
      markers: [{ x: c.pin.rs, y: metric(c, s.vesd, clampOf(s.cands[pick], s.vdd), s.lstub, c.pin.rs), axis: 'y', label: `#${pick + 1}` }],
    });
  }
  out.push(lossGraph(s, s.cands, c, pick));
  return out;
}

function lerp(t: number[], y: number[], x: number): number {
  for (let i = 1; i < t.length; i++) if (t[i] >= x) return y[i - 1] + ((y[i] - y[i - 1]) * (x - t[i - 1])) / (t[i] - t[i - 1]);
  return y[y.length - 1];
}

function syncPart(p: Part): void {
  const d = PARTS[p.preset];
  if (!d || p.preset.startsWith('custom-')) return;
  for (const k of COMPARED) {
    const a = (p as any)[k];
    const b = (d as any)[k];
    if (a === b || (a != null && b != null && Math.abs(a - b) <= 1e-9 * Math.abs(b))) continue;
    p.preset = `custom-${d.kind}`;
    return;
  }
}

export const def: CalcDef<EsdState> = {
  id: ID,
  version: '0.1.0',
  method:
    'IEC 61000-4-2:2008 contact-discharge current (Annex B equation) as a current source into a shunt clamp V₀ + R·I with its stub inductance, in parallel with the IC pin (no conduction, or its own clamp behind a series resistor); clamp data from the makers’ datasheets; 8/20 µs energy check with the IEEE C62.41.2 waveform; shunt-capacitance loading on Z₀/2 (circuit theory).',
  fields,
  defaults,
  load(raw) {
    const d = defaults();
    if (!raw || typeof raw !== 'object') return d;
    const m = { ...d, ...(raw as Partial<EsdState>) } as EsdState;
    if (!(['an', 'vesd', 'rdyn', 'lstub', 'rs'] as string[]).includes(m.solveFor)) m.solveFor = 'an';
    if (!m.part || typeof m.part !== 'object') m.part = d.part;
    if (!Array.isArray(m.cands) || !m.cands.length) m.cands = d.cands;
    return m;
  },
  sync(s) {
    const lv = levelVolts(s.mode, s.level);
    if (lv != null && Math.abs(s.vesd - lv) > 1e-9 * lv && s.solveFor !== 'vesd') s.level = 'x';
    const f = IFACES[s.iface];
    if (f && (Math.abs(s.fsig - f.f) > 1e-9 * f.f || s.z0 !== f.z0 || s.vwork !== f.v)) s.iface = 'custom';
    if (s.part) syncPart(s.part), (s.part.kind = kindOf(s.part));
    if (Array.isArray(s.cands)) {
      s.cands.forEach((p) => (syncPart(p), (p.kind = kindOf(p))));
      if (s.pick > s.cands.length) s.pick = s.cands.length;
      if (!(s.pick >= 1)) s.pick = 1;
    }
  },
  solve: {
    options: [
      { key: 'an', label: 'IC voltage or current (analysis)' },
      { key: 'vesd', label: 'Highest test voltage for the IC target' },
      { key: 'rdyn', label: 'Largest dynamic resistance for the IC target' },
      { key: 'lstub', label: 'Largest stub inductance for the IC target (whole pulse)' },
      { key: 'rs', label: 'Series resistor for the IC current target' },
    ],
    default: 'an',
    analysis: 'an',
  },
  compute,
  examples: [
    { id: 'can', label: 'CAN FD: ESD2CANFD24-Q1 at 8 kV contact, 1 nH stub, ±58 V transceiver', state: defaults() },
    { id: 'wrong-standoff', label: '24 V line with a 5.5 V TVS (TPD1E10B06): fails the standoff and a 10 A surge', state: { ...defaults(), iface: 'custom', vwork: 24, fsig: 5e6, part: partFrom('tpd1e10b06'), vicmax: 40, isurge: 10 } },
    { id: 'stub', label: 'Longest stub for a 40 V peak: TPD1E10B06 on a GPIO, 2 ns edges', state: { ...defaults(), solveFor: 'lstub', iface: 'gpio', fsig: 5e6, z0: 50, vwork: 3.3, budget: 'rise', tr: 2e-9, trUnit: 'ns', dtr: 10, part: partFrom('tpd1e10b06'), vicmax: 40, vic: 40, measure: 'peak' } },
    { id: 'level', label: 'Highest contact level for a 12 V limit at 30 ns: TPD4E05U06, USB 3', state: { ...defaults(), solveFor: 'vesd', level: 'x', iface: 'usb3', fsig: 2.5e9, fsigUnit: 'GHz', z0: 45, vwork: 3.3, lstub: 0.5e-9, part: partFrom('tpd4e05u06'), vicmax: 12, vic: 12 } },
    { id: 'cmp-usb2', label: 'Compare: USB 2.0, four clamps, series R for 1 A into a 2 kV-HBM PHY', state: { ...defaults(), view: 'compare', solveFor: 'rs', iface: 'usb2', fsig: 240e6, z0: 45, vwork: 3.3, lstub: 0.5e-9, cands: ['tpd4e05u06', 'tpd2e001', 'pgb1010603', 'tpd1e10b06'].map((k) => partFrom(k)), pick: 1, pin: 'clamp', vint: 4, rint: 1, vhbm: 2000, rs: 10, iic: 1, measure: 'peak' } },
    { id: 'cmp-gpio', label: 'Compare: GPIO with 2 ns edges (+10 %), series R for 2 A into a 4 kV-HBM pin', state: { ...defaults(), view: 'compare', solveFor: 'rs', iface: 'gpio', fsig: 5e6, z0: 50, vwork: 3.3, budget: 'rise', tr: 2e-9, trUnit: 'ns', dtr: 10, lstub: 0.5e-9, cands: ['tpd1e10b06', 'tpd2e001'].map((k) => partFrom(k)), pick: 1, pin: 'clamp', vint: 4, rint: 1, vhbm: 4000, rs: 10, iic: 2, measure: 'peak' } },
  ],
};
