/** Conducted emissions filter — calculator definition (inputs, solve-for, report). DOM-free. */

import type { CalcDef, CalcReport, ErrorDetailItem, GraphSpec, ResultItem, TableSpec } from '@/core/calc/types';
import { InputError, emptyReport, errorReport, failReport } from '@/core/calc/types';
import { type FieldSpec, lowerFirst } from '@/core/form/form';
import { si } from '@/core/units';
import { U_CAP, U_FREQ, U_IND, withDefault } from '@/core/unitsets';
import { bracketE } from '@/core/eseries';
import { brent } from '@/core/calc/solve';
import { CONDUCTED_STDS, DET_LABEL, type Det, TABLES, bandAt, c25MobileBand, governingAt, limitLine } from '@/calculators/emi-margin-budget/limits';
import { type Net, type Part, type Spectrum, type Wave, cmTransfer, cornerFreq, dBuVpk, dmTransfer, lcProduct, insertionLoss, leakage, partSweep, trapezoid, triangle } from './model';

export const ID = 'emc/conducted-emissions-filter';

export type Unknown = 'margin' | 'lCm' | 'cY' | 'lDm' | 'cX';

export interface CefState {
  solveFor: Unknown;
  std: string;
  margin: number;
  fsw: number;
  fswUnit: string;
  duty: number;
  vsw: number;
  tr: number;
  trUnit: string;
  spectrum: Spectrum;
  wave: Wave;
  ipk: number;
  dI: number;
  cin: number;
  cinUnit: string;
  esr: number;
  esl: number;
  eslUnit: string;
  cp: number;
  cpUnit: string;
  lCm: number;
  lCmUnit: string;
  cY: number;
  cYUnit: string;
  lDm: number;
  lDmUnit: string;
  cX: number;
  cXUnit: string;
  capEsl: number;
  capEslUnit: string;
  cw: number;
  cwUnit: string;
  rp: number;
  supply: 'ac' | 'dc';
  vac: number;
  fLine: number;
  leakPreset: string;
  leakMax: number;
  eseries: string;
}

const U_T: Record<string, number> = { ns: 1e-9, 'µs': 1e-6, ps: 1e-12 };
const U_L = withDefault(U_IND, 'µH');
const U_LH: Record<string, number> = { mH: 1e-3, 'µH': 1e-6, nH: 1e-9, H: 1 };
const U_C = withDefault(U_CAP, 'nF');
const U_SMALL_L: Record<string, number> = { nH: 1e-9, pH: 1e-12, 'µH': 1e-6 };

/** Y-capacitor touch-current limits (IEC 60950-1 Table 5A for ITE; IEC 60601-1 normal-condition touch current). */
export const LEAK_PRESETS: Record<string, number | null> = {
  'Class I, IEC 60950-1 (3.5 mA)': 3.5e-3,
  'Class I hand-held (0.75 mA)': 0.75e-3,
  'Medical touch current, IEC 60601-1 (0.1 mA)': 0.1e-3,
  Custom: null,
};

export const defaults = (): CefState => ({
  solveFor: 'lDm',
  std: 'CISPR 32 Class B',
  margin: 6,
  fsw: 65e3,
  fswUnit: 'kHz',
  duty: 40,
  vsw: 400,
  tr: 50e-9,
  trUnit: 'ns',
  spectrum: 'envelope',
  wave: 'pulse',
  ipk: 1,
  dI: 0.5,
  cin: 47e-6,
  cinUnit: 'µF',
  esr: 1,
  esl: 20e-9,
  eslUnit: 'nH',
  cp: 20e-12,
  cpUnit: 'pF',
  lCm: 10e-3,
  lCmUnit: 'mH',
  cY: 4.7e-9,
  cYUnit: 'nF',
  lDm: 200e-6,
  lDmUnit: 'µH',
  cX: 470e-9,
  cXUnit: 'nF',
  capEsl: 10e-9,
  capEslUnit: 'nH',
  cw: 15e-12,
  cwUnit: 'pF',
  rp: 20e3,
  supply: 'ac',
  vac: 264,
  fLine: 60,
  leakPreset: 'Class I, IEC 60950-1 (3.5 mA)',
  leakMax: 3.5e-3,
  eseries: 'E12',
});

const isAc = (_s: unknown, r: Record<string, any>) => r.supply === 'ac';

const fields: FieldSpec[] = [
  {
    kind: 'section',
    title: 'Limit',
    fields: [
      {
        kind: 'select',
        key: 'std',
        label: 'Standard',
        options: Object.keys(CONDUCTED_STDS),
        // vehicle components are DC-supplied, mains products AC: set both ways so A → B → A returns
        apply: (v: string, s) => {
          s.supply = v.startsWith('CISPR 25') ? 'dc' : 'ac';
        },
        help: 'Mains limits of CISPR 32, CISPR 11 Group 1 and FCC 15.107 (150 kHz – 30 MHz, 50 µH LISN), or CISPR 25 voltage-method limits for vehicle components (5 µH artificial network). For CISPR 25 this page checks only the broadcast bands (LW, MW, SW, TV band I, FM); the mobile-service bands are not included and are only flagged. Every detector’s limit (peak, quasi-peak, average) must be met; switching harmonics read the same on each, so the lowest (average) limit governs.',
      },
      { kind: 'number', key: 'margin', symbol: 'M', label: 'Design margin', suffix: 'dB', solvable: true, min: -200, max: 200, help: 'Margin below the limit the filter must leave (6 dB is common). Solving for a part sizes it for this margin in its own mode (CM or DM). Solved, it shows the worse of the DM and CM margins of the entered filter.' },
    ],
  },
  {
    kind: 'section',
    title: 'Switcher (noise source)',
    fields: [
      { kind: 'number', key: 'fsw', symbol: 'f_sw', label: 'Switching frequency', units: U_FREQ, unitKey: 'fswUnit', min: 20e3, max: 10e6, limitNote: 'Every harmonic in the band is checked, so the page needs at least 20 kHz between harmonics; switchers above 10 MHz are outside its scope.' },
      { kind: 'number', key: 'duty', symbol: 'D', label: 'Duty cycle', suffix: '%', min: 1, max: 99, limitNote: 'The switch is on for part of each period, so the duty cycle lies between 0 and 100 %.' },
      { kind: 'number', key: 'vsw', symbol: 'V_sw', label: 'Switch-node swing', unit: 'V', min: 0, max: 2000, limitNote: 'Switch nodes up to 2 kV are covered.', help: 'Peak-to-peak voltage step at the switching node: the input voltage for a buck, the drain swing (input + reflected voltage) for a flyback. 0 leaves out the CM noise.' },
      { kind: 'number', key: 'tr', symbol: 't_r', label: 'Rise / fall time', units: U_T, unitKey: 'trUnit', min: 100e-12, max: 10e-6, limitNote: 'Switching edges from 100 ps (GaN) to 10 µs are covered.', help: 'Edge time of the switch node (and of the input current pulses). Above 1/(π t_r) the harmonics fall at 40 dB/decade.' },
      { kind: 'select', key: 'wave', label: 'Input current', options: [{ value: 'pulse', label: 'Pulsed (buck, flyback)' }, { value: 'triangle', label: 'Triangular ripple (boost, PFC)' }], help: 'Pulsed: the converter draws current only while the switch is on (buck, flyback, forward). Triangular: an input inductor carries the current continuously and only its ripple reaches the input capacitor (boost, CCM PFC).' },
      { kind: 'number', key: 'ipk', symbol: 'I_pk', label: 'Pulse current', unit: 'A', min: 0, max: 1000, visible: (_s, r) => r.wave === 'pulse', help: 'Height of the input current pulses: about the output current for a buck, the average primary current during the on-time for a flyback. 0 leaves out the DM noise.' },
      { kind: 'number', key: 'dI', symbol: 'ΔI', label: 'Ripple current (p-p)', unit: 'A', min: 0, max: 1000, visible: (_s, r) => r.wave === 'triangle', help: 'Peak-to-peak ripple of the input inductor current. 0 leaves out the DM noise.' },
      { kind: 'select', key: 'spectrum', label: 'Harmonics', options: [{ value: 'envelope', label: 'Envelope (bound)' }, { value: 'exact', label: 'Exact waveform' }], help: 'Envelope: the upper bound of the spectrum, the usual design estimate because duty cycle and edges change with line and load. Exact: the waveform’s own harmonics, with nulls.' },
    ],
  },
  {
    kind: 'section',
    title: 'Input capacitor and parasitic',
    fields: [
      { kind: 'number', key: 'cin', symbol: 'C_in', label: 'Input capacitor', units: withDefault(U_CAP, 'µF'), unitKey: 'cinUnit', min: 1e-9, max: 0.1, limitNote: 'From a 1 nF ceramic to a 100 mF bank.', help: 'Bulk capacitor at the converter input that shunts most of the pulsed current: the DM noise is mainly its ripple voltage.' },
      { kind: 'number', key: 'esr', symbol: 'ESR', label: 'Input cap ESR', unit: 'Ω', min: 0, max: 100, help: 'Equivalent series resistance at the switching frequency. Electrolytics: 0.05–2 Ω; ceramics: a few mΩ. Usually sets the DM noise level.' },
      { kind: 'number', key: 'esl', symbol: 'ESL', label: 'Input cap ESL', units: U_SMALL_L, unitKey: 'eslUnit', min: 0, max: 1e-6, help: 'Series inductance of the input capacitor and its leads: 5–30 nH.' },
      { kind: 'number', key: 'cp', symbol: 'C_p', label: 'Switch-node to earth', units: withDefault(U_CAP, 'pF'), unitKey: 'cpUnit', min: 1e-15, max: 1e-6, limitNote: 'Parasitic capacitances lie between a fraction of a pF and about 1 nF; 1 µF would be a real capacitor.', help: 'Capacitance from the switching node (MOSFET tab, transformer winding) to the earthed heatsink or chassis. A TO-220 tab through a 0.25 mm silicone pad: about 20 pF (C = ε₀εᵣA/d).' },
    ],
  },
  {
    kind: 'section',
    title: 'Filter',
    note: 'From the LISN: C_X, L_DM per line, CM choke, C_Y to earth, converter. 0 = not fitted.',
    fields: [
      { kind: 'number', key: 'lCm', symbol: 'L_CM', label: 'CM choke', units: U_LH, unitKey: 'lCmUnit', solvable: true, min: 0, max: 1, limitNote: 'Common-mode chokes go up to tens of mH; 1 H is far beyond any real part.', help: 'Common-mode inductance of the choke (the data-sheet inductance per winding).' },
      { kind: 'number', key: 'cY', symbol: 'C_Y', label: 'Y capacitors (each)', units: U_C, unitKey: 'cYUnit', solvable: true, min: 0, max: 10e-6, limitNote: 'Y capacitors are limited by leakage current to a few nF on mains; 10 µF is far beyond any real part.', help: 'One capacitor from each line to earth (protective earth or chassis), on the converter side of the choke.' },
      { kind: 'number', key: 'lDm', symbol: 'L_DM', label: 'DM inductor (each line)', units: U_L, unitKey: 'lDmUnit', solvable: true, min: 0, max: 1, limitNote: 'DM filter inductors go up to a few mH; 1 H is far beyond any real part.', help: 'Inductance in series with each line. The CM choke’s leakage inductance (0.5–2 % of L_CM) acts as DM inductance: include it here.' },
      { kind: 'number', key: 'cX', symbol: 'C_X', label: 'X capacitor', units: U_C, unitKey: 'cXUnit', solvable: true, min: 0, max: 0.01, limitNote: 'X capacitors range from nF to tens of µF; 10 mF is far beyond any filter part.', help: 'Capacitor across the lines on the LISN side of the inductors.' },
      { kind: 'select', key: 'eseries', label: 'Preferred values', options: ['E6', 'E12', 'E24'], help: 'Series used to round a solved part up to a value you can buy.' },
    ],
  },
  {
    kind: 'section',
    title: 'Part parasitics',
    collapsed: true,
    fields: [
      { kind: 'number', key: 'capEsl', symbol: 'ESL_X,Y', label: 'X/Y capacitor ESL', units: U_SMALL_L, unitKey: 'capEslUnit', min: 0, max: 1e-6, help: 'Series inductance of the filter capacitors with their leads: 5–20 nH. It limits their attenuation above their self-resonance.' },
      { kind: 'number', key: 'cw', symbol: 'C_w', label: 'Choke winding cap', units: withDefault(U_CAP, 'pF'), unitKey: 'cwUnit', min: 0, max: 1e-9, help: 'Capacitance across the CM choke windings: 5–30 pF. Above the choke’s self-resonance 1/(2π√(L_CM C_w)) it acts as this capacitor.' },
      { kind: 'number', key: 'rp', symbol: 'R_p', label: 'Choke core loss', unit: 'Ω', min: 10, max: 1e9, limitNote: 'A parallel loss resistance of 10 Ω to 1 GΩ covers lossy ferrite to an almost lossless core.', help: 'Parallel resistance for the ferrite’s loss: about the peak impedance on the choke’s |Z| curve, at its self-resonance (several kΩ for 1–20 mH parts).' },
    ],
  },
  {
    kind: 'section',
    title: 'Y-capacitor leakage',
    fields: [
      { kind: 'select', key: 'supply', label: 'Supply', options: [{ value: 'ac', label: 'AC mains' }, { value: 'dc', label: 'DC (no mains leakage)' }], help: 'On AC mains the Y capacitors pass mains current to earth, which safety standards limit. On a DC supply (vehicles, telecom) there is no such limit here.' },
      { kind: 'number', key: 'vac', symbol: 'V_ac', label: 'Mains voltage (max)', unit: 'V', min: 1, max: 1000, visible: isAc, help: 'Highest rated mains voltage ×1.06–1.1, as the touch-current test uses: 264 V for a 240 V product.' },
      { kind: 'number', key: 'fLine', symbol: 'f_line', label: 'Mains frequency', unit: 'Hz', min: 16, max: 1000, visible: isAc, help: '60 Hz gives the higher leakage of 50/60 Hz.' },
      {
        kind: 'select',
        key: 'leakPreset',
        label: 'Leakage limit',
        options: Object.keys(LEAK_PRESETS),
        visible: isAc,
        apply: (v: string, s) => {
          const p = LEAK_PRESETS[v];
          if (p != null) s.leakMax = p;
        },
        help: 'Touch-current limits with the Y capacitors to protective earth: IEC 60950-1 Table 5A (3.5 mA Class I, 0.75 mA Class I hand-held); IEC 60601-1 normal-condition touch current 0.1 mA. A Class II product has no protective earth: its Y capacitor goes from primary to secondary (0.25 mA limit), a topology this page does not model. Check the standard your product is certified to (IEC 62368-1 replaces 60950-1).',
      },
      { kind: 'number', key: 'leakMax', symbol: 'I_leak,max', label: 'Leakage limit', unit: 'A', min: 1e-6, max: 0.1, visible: isAc },
    ],
  },
];

const LABEL: Record<Unknown, string> = { margin: 'Design margin', lCm: 'CM choke', cY: 'Y capacitors', lDm: 'DM inductor', cX: 'X capacitor' };
const SYM: Record<Unknown, string> = { margin: 'M', lCm: 'L_CM', cY: 'C_Y', lDm: 'L_DM', cX: 'C_X' };
const UNIT: Record<Unknown, string> = { margin: 'dB', lCm: 'H', cY: 'F', lDm: 'H', cX: 'F' };
/** Scan ranges for the part solves (inside the fields' limits) */
const RANGE: Record<Part, [number, number]> = { lCm: [1e-7, 1], cY: [1e-13, 10e-6], lDm: [1e-9, 1], cX: [1e-11, 0.01] };
const MODE: Record<Part, 'cm' | 'dm'> = { lCm: 'cm', cY: 'cm', lDm: 'dm', cX: 'dm' };

/** dB with d decimals; a value that rounds to zero is shown as 0, never −0.0 */
const fdb = (v: number, d = 1) => `${(Number(v.toFixed(d)) || 0).toFixed(d)} dB`;
const fF = (f: number) => si(f, 'Hz', 4);
const fPart = (k: Unknown, v: number) => (k === 'margin' ? fdb(v) : v === 0 ? `0 (none)` : si(v, UNIT[k], 4));

export interface Harm {
  n: number;
  f: number;
  lim: number;
  /** detector whose limit governs (the lowest) */
  det: Det;
  /** DM noise current and CM switch-node voltage, one-sided peak */
  idm: number;
  vcm: number;
}

export function harmonicsOf(s: CefState): Harm[] {
  const table = TABLES[CONDUCTED_STDS[s.std] ?? 'cispr32-b-cond'];
  const fb = Math.max(...table.segs.map((x) => x.f1));
  const D = s.duty / 100;
  const out: Harm[] = [];
  const n1 = Math.floor((fb * (1 + 1e-12)) / s.fsw);
  for (let n = Math.max(1, Math.ceil((150e3 * (1 - 1e-12)) / s.fsw)); n <= n1; n++) {
    const f = n * s.fsw;
    const g = governingAt(table, f);
    if (!g) continue;
    const t = trapezoid(n, D, s.tr, s.fsw, s.spectrum);
    const idm = s.wave === 'pulse' ? s.ipk * t : s.dI * triangle(n, D, s.spectrum);
    out.push({ n, f, lim: g.lim, det: g.det, idm, vcm: s.vsw * t });
  }
  return out;
}

const net = (s: CefState): Net => {
  const an5 = TABLES[CONDUCTED_STDS[s.std] ?? 'cispr32-b-cond'].lisn === '5uH';
  return { lisnL: an5 ? 5e-6 : 50e-6, lisnR: an5 ? 0 : 5, cin: s.cin, esr: s.esr, esl: s.esl, cp: s.cp, lCm: s.lCm, cw: s.cw, rp: s.rp, cY: s.cY, lDm: s.lDm, cX: s.cX, capEsl: s.capEsl };
};

export interface Levels {
  /** dBµV per harmonic, before and after the filter (−Infinity when the source is 0) */
  dm0: number[];
  cm0: number[];
  dm: number[];
  cm: number[];
}

const lv = (v: number) => (v > 0 ? dBuVpk(v) : -Infinity);

export function levels(hs: Harm[], n: Net, bare = true): Levels {
  const b: Net = { ...n, lCm: 0, cY: 0, lDm: 0, cX: 0 };
  const out: Levels = { dm0: [], cm0: [], dm: [], cm: [] };
  for (const h of hs) {
    const w = 2 * Math.PI * h.f;
    if (bare) {
      out.dm0.push(lv(h.idm * dmTransfer(w, b)));
      out.cm0.push(lv(h.vcm * cmTransfer(w, b)));
    }
    out.dm.push(lv(h.idm * dmTransfer(w, n)));
    out.cm.push(lv(h.vcm * cmTransfer(w, n)));
  }
  return out;
}

/** Worst margin (dB) of one mode over the harmonics, and where; +Infinity when that source is 0. */
function worstOf(hs: Harm[], lvls: number[]): { m: number; i: number } {
  let m = Infinity;
  let i = -1;
  hs.forEach((h, k) => {
    const x = h.lim - lvls[k];
    if (x < m) {
      m = x;
      i = k;
    }
  });
  return { m, i };
}

/** x ↦ worst margin (dB) of the mode part `key` acts on, with that part set to x (fast path). */
function modeMarginFn(s: CefState, hs: Harm[], key: Part): (x: number) => number {
  const dm = MODE[key] === 'dm';
  // weight = source amplitude / (limit as a one-sided peak voltage); margin = −20·log10(max weight·|V|)
  const keep = hs.filter((h) => (dm ? h.idm : h.vcm) > 0);
  const weights = keep.map((h) => (dm ? h.idm : h.vcm) / (Math.SQRT2 * 1e-6 * 10 ** (h.lim / 20)));
  const sweep = partSweep(net(s), key, keep.map((h) => h.f), weights);
  return (x: number) => (keep.length ? -20 * Math.log10(sweep(x)) : Infinity);
}

/** Worst margin of one mode with part `key` set to x. */
function modeMargin(s: CefState, hs: Harm[], key: Part, x: number): number {
  return modeMarginFn(s, hs, key)(x);
}

export function compute(st: CefState): CalcReport {
  try {
    return run(st);
  } catch (e) {
    return { ...errorReport(ID, e), solveFor: st.solveFor };
  }
}

function check(s: CefState) {
  const num = (name: string, v: unknown) => {
    if (typeof v !== 'number' || !Number.isFinite(v)) throw new InputError(`${name} is not a number.`, [`${name} needs a finite number, such as 65 kHz, 47 µF or 2.2 nF.`]);
  };
  const names: [keyof CefState, string][] = [['fsw', 'Switching frequency'], ['duty', 'Duty cycle'], ['vsw', 'Switch-node swing'], ['tr', 'Rise time'], ['ipk', 'Pulse current'], ['dI', 'Ripple current'], ['cin', 'Input capacitor'], ['esr', 'Input capacitor ESR'], ['esl', 'Input capacitor ESL'], ['cp', 'Switch-node capacitance'], ['capEsl', 'Capacitor ESL'], ['cw', 'Choke winding capacitance'], ['rp', 'Choke core loss'], ['vac', 'Mains voltage'], ['fLine', 'Mains frequency'], ['leakMax', 'Leakage limit']];
  for (const [k, n] of names) num(n, s[k]);
  for (const k of ['lCm', 'cY', 'lDm', 'cX', 'margin'] as const) if (s.solveFor !== k) num(LABEL[k], s[k]);
  if (!(s.fsw > 0)) throw new InputError('Switching frequency must be more than 0.', ['The noise sits at whole multiples of the switching frequency, so it must be a real frequency, such as 65 kHz.']);
  if (!(s.duty > 0 && s.duty < 100)) throw new InputError('Duty cycle must be between 0 and 100 %.', ['The duty cycle is the share of each period the switch is on. At 0 % or 100 % nothing switches and there is no noise.']);
  if (!(s.tr > 0)) throw new InputError('Rise time must be more than 0.', ['Real switching edges take some time; with a 0 s edge the harmonics would never fall off. Use the switch-node rise time from a scope or the data sheet, e.g. 20–100 ns for silicon MOSFETs.']);
  if (!(s.cin > 0)) throw new InputError('Input capacitor must be more than 0.', ['The input capacitor carries the converter’s pulsed current; without one the whole pulse would flow through the mains and no practical filter could stop it.']);
  if (!(s.cp > 0)) throw new InputError('Switch-node to earth capacitance must be more than 0.', ['Some capacitance from the switching node to earth always exists (the tab to the heatsink, the transformer to the chassis); it is what carries the common-mode noise. Enter an estimate such as 10–50 pF.']);
  const D = s.duty / 100;
  const part = Math.min(D, 1 - D) / s.fsw;
  if (s.tr > part * (1 + 1e-9))
    throw new InputError(`The rise time (${si(s.tr, 's', 3)}) is longer than the shorter part of the switching period (${si(part, 's', 3)}).`, [
      'The switch node rises, stays high, falls and stays low in each period. Each edge has to fit inside the on-time or the off-time, so the rise time cannot be longer than the shorter of the two.',
      { eq: `t_r ≤ min(D, 1 − D) / f_sw = ${si(part, 's', 3)}` },
      `To fix it, use a rise time below ${si(part, 's', 3)}, a lower switching frequency, or a duty cycle nearer 50 %.`,
    ]);
}

function run(st: CefState): CalcReport {
  const s: CefState = { ...st };
  check(s);
  const hs = harmonicsOf(s);
  const fail = (msg: string, detail: ErrorDetailItem[]) => failReport(ID, msg, detail, { solveFor: s.solveFor });
  const table = TABLES[CONDUCTED_STDS[s.std] ?? 'cispr32-b-cond'];
  if (!hs.length) {
    const c25 = table.segs.some((x) => x.band);
    return fail(`No harmonic of ${fF(s.fsw)} falls where this page checks the ${s.std} limits.`, [
      c25
        ? 'For CISPR 25 this page checks only the radio broadcast bands (LW, MW, SW, TV band I, FM). Every harmonic of this switching frequency falls outside them. CISPR 25 also limits the mobile-service bands (CB, VHF and others), which this page does not include, so the noise may still have to be filtered there.'
        : 'Mains limits run from 150 kHz to 30 MHz. A switching frequency above 30 MHz has no harmonic in that band.',
      c25 ? 'To check it, compare the harmonics in the mobile-service bands with the CISPR 25 table by hand, or pick another switching frequency.' : 'To fix it, enter the real switching frequency (most converters switch at 20 kHz – 3 MHz).',
    ]);
  }
  const target = s.margin;
  if (s.solveFor !== 'margin') {
    const k = s.solveFor;
    const mode = MODE[k];
    const src = mode === 'dm' ? (s.wave === 'pulse' ? s.ipk : s.dI) : s.vsw;
    // no noise in this mode: the smallest part that meets the margin is none at all (a real answer, not an error)
    if (!(src > 0)) {
      s[k] = 0;
      return report(s, hs, table);
    }
    const mm = modeMarginFn(s, hs, k);
    const g = (x: number) => mm(x) - target;
    if (g(0) >= 0) s[k] = 0;
    else {
      const [lo, hi] = RANGE[k];
      const N = 84;
      const xs = Array.from({ length: N + 1 }, (_, i) => lo * (hi / lo) ** (i / N));
      const gs = xs.map(g);
      // the smallest value that meets the margin: the first crossing from below (a larger part can be
      // worse again when it moves a self-resonance, so "all larger values work" would miss real answers)
      const first = gs.findIndex((v) => v >= 0);
      if (first < 0) {
        // no part value in the range reaches the margin: report the best one and why
        let bi = 0;
        gs.forEach((v, i) => {
          if (v > gs[bi]) bi = i;
        });
        const best = gs[bi] + target;
        const at = worstAt(s, hs, k, xs[bi]);
        return fail(`No ${lowerFirst(LABEL[k])} ${k === 'cY' ? 'give' : 'gives'} the ${fdb(target)} ${mode.toUpperCase()} margin: the best is ${fdb(best)} at ${fF(at)}.`, solveDetail(s, k, best, at));
      }
      const a = first === 0 ? 0 : xs[first - 1];
      const b = xs[first];
      s[k] = brent(g, a, b, 1e-12 * b);
    }
  }
  return report(s, hs, table);
}

/** Frequency of the worst harmonic of the solved mode with part k = x. */
function worstAt(s: CefState, hs: Harm[], k: Part, x: number): number {
  const L = levels(hs, net({ ...s, [k]: x }), false);
  const w = worstOf(hs, MODE[k] === 'dm' ? L.dm : L.cm);
  return hs[Math.max(w.i, 0)].f;
}

function solveDetail(s: CefState, k: Part, best: number, at: number): ErrorDetailItem[] {
  const why: Record<Part, string> = {
    lCm: `A common-mode choke’s impedance is at most about its core-loss resistance (R_p = ${si(s.rp, 'Ω', 3)}) at its self-resonance, and above that it behaves as its winding capacitance (C_w = ${si(s.cw, 'F', 3)}). Beyond some size a larger choke only moves that resonance lower and gives no more attenuation.`,
    cY: `Larger Y capacitors shunt more of the common-mode current to earth, but only down to their series inductance (ESL = ${si(s.capEsl, 'H', 3)}): above their self-resonance their impedance is set by the ESL, whatever the capacitance.`,
    lDm: 'A larger DM inductor lowers the corner frequency of the DM filter, but its attenuation also depends on the X capacitor and the input capacitor, whose series inductance limits them at high frequency.',
    cX: `A larger X capacitor shunts more DM current, but only down to its series inductance (ESL = ${si(s.capEsl, 'H', 3)}): above its self-resonance its impedance is set by the ESL, whatever the capacitance.`,
  };
  const dm = MODE[k] === 'dm';
  return [
    `${why[k]} Over the whole range of values the ${dm ? 'DM' : 'CM'} margin never reaches the target; the best is ${fdb(best)}, limited at ${fF(at)}.`,
    dm
      ? `To fix it, also change the other DM part (${k === 'lDm' ? 'a larger X capacitor' : 'a larger DM inductor'}), use an X capacitor with lower ESL (short leads, SMD film), lower the input capacitor’s ESR, add a second filter stage, or accept a smaller margin.`
      : `To fix it, also change the other CM part (${k === 'lCm' ? 'larger Y capacitors, if the leakage limit allows' : 'a larger CM choke'}), use a choke with lower winding capacitance (sectional winding) or add a small high-frequency choke, reduce the switch-node capacitance to earth (thicker pad, shield, slower edges), or accept a smaller margin.`,
  ];
}

function report(s: CefState, hs: Harm[], table: (typeof TABLES)[string]): CalcReport {
  const rep: CalcReport = { ...emptyReport(ID), solveFor: s.solveFor };
  const { warnings, notes } = rep;
  const n = net(s);
  const L = levels(hs, n);
  const wDm = worstOf(hs, L.dm);
  const wCm = worstOf(hs, L.cm);
  const tot = hs.map((_h, i) => 20 * Math.log10(10 ** (L.dm[i] / 20) + 10 ** (L.cm[i] / 20)));
  const wTot = worstOf(hs, tot);
  const dmOn = Number.isFinite(wDm.m);
  const cmOn = Number.isFinite(wCm.m);
  if (!dmOn && !cmOn)
    return failReport(ID, 'Both noise sources are 0, so there is nothing to filter.', ['The DM noise comes from the pulse (or ripple) current and the CM noise from the switch-node swing. With both 0 the converter makes no conducted noise and there is no margin to show.', 'To fix it, enter the pulse current and the switch-node swing of your converter.'], { solveFor: s.solveFor });
  if (s.solveFor === 'margin') s.margin = Math.min(wDm.m, wCm.m);
  const solved = s.solveFor;
  // with the margin as the unknown there is no target: judge against the limit itself
  const tgt = solved === 'margin' ? 0 : s.margin;
  const item = (key: string, label: string, value: number | string | null, unit: string, display: string, extra: Partial<ResultItem> = {}): ResultItem => ({ key, label, value, unit, display, ...extra });
  // over the limit is a fail whatever margin was asked for (a negative target must not turn it green)
  const verdict = (m: number) => (m < 0 ? 'fail' : m < tgt - 1e-9 ? 'warn' : 'pass');
  const results: ResultItem[] = [];
  results.push(
    item(solved, LABEL[solved], s[solved], UNIT[solved], fPart(solved, s[solved]), {
      symbol: SYM[solved],
      solved: true,
      primary: true,
      note: solved === 'margin' ? 'worse of DM and CM' : s[solved] === 0 ? `not needed for ${fdb(tgt)} ${MODE[solved].toUpperCase()} margin` : `smallest value for ${fdb(tgt)} ${MODE[solved].toUpperCase()} margin`,
      tone: solved === 'margin' ? verdict(s.margin) : '',
    }),
  );
  if (dmOn) results.push(item('mDm', 'DM margin', wDm.m, 'dB', fdb(wDm.m), { symbol: 'M_DM', primary: true, tone: verdict(wDm.m), note: `at ${fF(hs[wDm.i].f)}` }));
  if (cmOn) results.push(item('mCm', 'CM margin', wCm.m, 'dB', fdb(wCm.m), { symbol: 'M_CM', primary: true, tone: verdict(wCm.m), note: `at ${fF(hs[wCm.i].f)}` }));
  const ac = s.supply === 'ac';
  const iLeak = leakage(s.vac, s.fLine, s.cY);
  if (ac) results.push(item('iLeak', 'Y-cap leakage', iLeak, 'A', si(iLeak, 'A', 3), { symbol: 'I_leak', primary: true, tone: iLeak > s.leakMax ? 'fail' : iLeak > 0.8 * s.leakMax ? 'warn' : 'pass', note: `limit ${si(s.leakMax, 'A', 3)}` }));

  // part rounded to the preferred series
  if (solved !== 'margin' && s[solved] > 0) {
    const [, up] = bracketE(s.eseries, s[solved] * (1 - 1e-9));
    const mStd = modeMargin(s, hs, solved, up);
    results.push(item('partStd', `${s.eseries} value (next up)`, up, UNIT[solved], si(up, UNIT[solved], 3), { symbol: SYM[solved], group: 'Standard part', note: `${MODE[solved].toUpperCase()} margin ${fdb(mStd)}`, tone: mStd < tgt - 1e-9 ? 'warn' : '' }));
    if (mStd < tgt - 1e-9) warnings.push(`Rounding the ${lowerFirst(LABEL[solved])} up to ${si(up, UNIT[solved], 3)} gives ${fdb(mStd)}, less than the exact value: a filter resonance or a part’s self-resonance moves onto a harmonic. Try the next value or the one below.`);
  }
  // required attenuation and corner-frequency rule (no filter)
  const req = (lv0: number[]) => {
    let a = -Infinity;
    let fa = 0;
    let fc = Infinity;
    hs.forEach((h, i) => {
      const att = lv0[i] - (h.lim - tgt);
      if (att > a) {
        a = att;
        fa = h.f;
      }
      if (att > 0) fc = Math.min(fc, cornerFreq(att, h.f));
    });
    return { a, fa, fc };
  };
  const gq = 'Required attenuation (no filter)';
  const pushReq = (mode: 'DM' | 'CM', lv0: number[], on: boolean) => {
    if (!on) return;
    const r = req(lv0);
    const k = mode.toLowerCase();
    const w0 = worstOf(hs, lv0);
    results.push(item(`${k}0`, `${mode} noise, worst`, lv0[w0.i], 'dBµV', `${lv0[w0.i].toFixed(1)} dBµV`, { group: gq, note: `at ${fF(hs[w0.i].f)}, limit ${hs[w0.i].lim.toFixed(1)} dBµV` }));
    results.push(item(`att${mode}`, `${mode} attenuation needed`, Math.max(r.a, 0), 'dB', fdb(Math.max(r.a, 0)), { symbol: `A_${mode}`, group: gq, note: r.a > 0 ? `at ${fF(r.fa)} for ${fdb(tgt)} margin` : 'none' }));
    if (Number.isFinite(r.fc)) {
      const lc = lcProduct(r.fc);
      const hint = mode === 'DM' ? (s.cX > 0 ? `L_DM ≈ ${si(lc / (2 * s.cX), 'H', 3)} with this C_X` : 'enter C_X for an L_DM') : s.cY > 0 ? `L_CM ≈ ${si(lc / (2 * s.cY), 'H', 3)} with this C_Y` : 'enter C_Y for an L_CM';
      results.push(item(`fc${mode}`, `${mode} corner (40 dB/dec)`, r.fc, 'Hz', fF(r.fc), { symbol: `f_c,${mode}`, group: gq, note: hint }));
    }
  };
  pushReq('DM', L.dm0, dmOn);
  pushReq('CM', L.cm0, cmOn);
  // filter facts
  const gf = 'Filter';
  if (s.lDm > 0 && s.cX > 0) results.push(item('f0Dm', 'DM resonance', 1 / (2 * Math.PI * Math.sqrt(2 * s.lDm * s.cX)), 'Hz', fF(1 / (2 * Math.PI * Math.sqrt(2 * s.lDm * s.cX))), { symbol: 'f_0,DM', group: gf, note: '1/(2π√(2·L_DM·C_X))' }));
  if (s.lCm > 0 && s.cY > 0) results.push(item('f0Cm', 'CM resonance', 1 / (2 * Math.PI * Math.sqrt(2 * s.lCm * s.cY)), 'Hz', fF(1 / (2 * Math.PI * Math.sqrt(2 * s.lCm * s.cY))), { symbol: 'f_0,CM', group: gf, note: '1/(2π√(L_CM·2C_Y))' }));
  if (s.lCm > 0 && s.cw > 0) results.push(item('srfChoke', 'Choke self-resonance', 1 / (2 * Math.PI * Math.sqrt(s.lCm * s.cw)), 'Hz', fF(1 / (2 * Math.PI * Math.sqrt(s.lCm * s.cw))), { group: gf, note: 'capacitive above' }));
  if (s.cX > 0 && s.capEsl > 0) results.push(item('srfX', 'X-cap self-resonance', 1 / (2 * Math.PI * Math.sqrt(s.cX * s.capEsl)), 'Hz', fF(1 / (2 * Math.PI * Math.sqrt(s.cX * s.capEsl))), { group: gf, note: 'inductive above' }));
  if (Number.isFinite(wTot.m)) results.push(item('mTot', 'DM + CM in phase', wTot.m, 'dB', fdb(wTot.m), { group: gf, note: `worst case on one line, at ${fF(hs[wTot.i].f)}`, tone: wTot.m < 0 ? 'fail' : wTot.m < tgt ? 'warn' : '' }));
  if (ac) {
    const cyMax = s.leakMax / (2 * Math.PI * s.fLine * s.vac * 2);
    results.push(item('cYmax', 'Largest Y cap for leakage', cyMax, 'F', si(cyMax, 'F', 3), { group: 'Safety', note: `each, at ${s.vac} V ${s.fLine} Hz` }));
  }
  rep.results = results;
  const mAll = Math.min(wDm.m, wCm.m);
  const vAll = verdict(mAll);
  rep.status = { text: vAll === 'pass' ? 'PASS' : vAll === 'warn' ? 'MARGINAL' : 'FAIL', tone: vAll };

  results.push(item('govDet', 'Governing limit', govLabel(hs), '', govLabel(hs), { group: 'Limit', note: 'every detector’s limit must be met; a steady harmonic reads the same on each, so the lowest governs' }));
  // warnings
  const c25 = table.segs.some((x) => x.band);
  if (c25) {
    const mob = new Map<string, number>();
    for (let k = 1; k * s.fsw <= 108e6 * (1 + 1e-12); k++) {
      const b = c25MobileBand(k * s.fsw);
      if (b) mob.set(b, (mob.get(b) ?? 0) + 1);
    }
    if (mob.size) warnings.push(`Harmonics also fall in CISPR 25 mobile-service bands that this page does not check (${[...mob].map(([b, n]) => `${n} in ${b}`).join(', ')}). Compare them with the standard’s table yourself; their limits can be lower than the broadcast-band ones.`);
    const nRbw = Math.floor(120e3 / s.fsw);
    if (nRbw >= 2 && hs.some((h) => h.f > 30e6)) warnings.push(`Above 30 MHz the receiver bandwidth is 120 kHz, which holds ${nRbw} harmonics of ${fF(s.fsw)}: they add in one reading, up to ${fdb(20 * Math.log10(nRbw))} above a single harmonic, which this page does not include.`);
  }
  if (dmOn && wDm.m < 0) warnings.push(`DM noise is ${fdb(-wDm.m)} over the limit at ${fF(hs[wDm.i].f)}: increase L_DM or C_X (click ◎ to size one), or lower the input capacitor’s ESR.`);
  if (cmOn && wCm.m < 0) warnings.push(`CM noise is ${fdb(-wCm.m)} over the limit at ${fF(hs[wCm.i].f)}: increase L_CM or C_Y (click ◎ to size one), or reduce the switch-node capacitance to earth.`);
  if (ac && iLeak > s.leakMax) warnings.push(`The Y capacitors leak ${si(iLeak, 'A', 3)} to earth, over the ${si(s.leakMax, 'A', 3)} limit: use at most ${si(s.leakMax / (2 * Math.PI * s.fLine * s.vac * 2), 'F', 3)} each and get the rest of the CM attenuation from the choke.`);
  if (Number.isFinite(wTot.m) && wTot.m < Math.min(wDm.m, wCm.m) - 3 && wTot.m < tgt) warnings.push(`DM and CM noise are similar at ${fF(hs[wTot.i].f)}: on one line they can add up to leave only ${fdb(wTot.m)} of margin. Design each mode a few dB lower there.`);
  if (s.fsw < 150e3 && hs[0].n > 1) notes.push(`The fundamental (${fF(s.fsw)}) is below 150 kHz and not limited; the ${ordinal(hs[0].n)} harmonic (${fF(hs[0].f)}) is the first one checked.`);
  notes.push(
    'Switching harmonics are steady sine waves: peak, quasi-peak and average detectors read the same, so the levels are compared with the chosen limit directly (rms of each harmonic).',
    'DM and CM are designed separately (the usual practice); the in-phase sum is shown under Filter. Real phases differ, so the sum is a worst case.',
    `LISN: ${table.lisn === '5uH' ? '5 µH ∥ 50 Ω (CISPR 25 artificial network)' : '(50 µH + 5 Ω) ∥ 50 Ω (CISPR 16 V-network)'}, coupling capacitor left out (calibrated out by the voltage-division factor). A diode bridge that conducts only near the mains peak is taken as always conducting (worst case).`,
  );
  if (s.spectrum === 'envelope') notes.push('Harmonics use the spectral envelope (an upper bound); the exact waveform has nulls that move with duty cycle and load.');

  rep.summary = `${fF(s.fsw)} switcher · ${s.std}, ${govLabel(hs)} limit · DM ${dmOn ? fdb(wDm.m) : '—'}, CM ${cmOn ? fdb(wCm.m) : '—'} margin`;
  rep.details = { harmonics: hs.length, worstDm: dmOn ? hs[wDm.i].f : null, worstCm: cmOn ? hs[wCm.i].f : null };
  rep.tables = [harmTable(hs, L, tgt, table)];
  rep.graphs = graphs(s, hs, L, table, n, solved === 'margin' ? s.margin : tgt);
  return rep;
}

/** Detector(s) whose limit governs, e.g. "average" */
const govLabel = (hs: Harm[]) => [...new Set(hs.map((h) => DET_LABEL[h.det].toLowerCase()))].join(' / ');

const ordinal = (n: number) => `${n}${n % 10 === 1 && n % 100 !== 11 ? 'st' : n % 10 === 2 && n % 100 !== 12 ? 'nd' : n % 10 === 3 && n % 100 !== 13 ? 'rd' : 'th'}`;

function harmTable(hs: Harm[], L: Levels, tgt: number, table: (typeof TABLES)[string]): TableSpec {
  const idx = hs
    .map((h, i) => ({ i, m: Math.min(h.lim - L.dm[i], h.lim - L.cm[i]) }))
    .sort((a, b) => a.m - b.m)
    .slice(0, 40)
    .sort((a, b) => a.i - b.i);
  const fin = (v: number) => (Number.isFinite(v) ? v : null);
  const rows = idx.map(({ i, m }) => ({ n: hs[i].n, f: hs[i].f, lim: hs[i].lim, dm0: fin(L.dm0[i]), cm0: fin(L.cm0[i]), dm: fin(L.dm[i]), cm: fin(L.cm[i]), m }));
  const d = (v: number | null) => (v == null ? '—' : v.toFixed(1));
  const c25 = table.segs.some((x) => x.band);
  return {
    id: 'harmonics',
    title: hs.length > 40 ? `The 40 worst of ${hs.length} harmonics` : 'Harmonics in the band',
    columns: [
      { key: 'n', label: 'n' },
      { key: 'f', label: c25 ? 'f (band)' : 'f', unit: 'Hz' },
      { key: 'lim', label: 'Limit', unit: 'dBµV' },
      { key: 'dm0', label: 'DM before', unit: 'dBµV' },
      { key: 'cm0', label: 'CM before', unit: 'dBµV' },
      { key: 'dm', label: 'DM after', unit: 'dBµV' },
      { key: 'cm', label: 'CM after', unit: 'dBµV' },
      { key: 'm', label: 'Margin', unit: 'dB' },
    ],
    rows,
    display: rows.map((r) => ({ n: String(r.n), f: c25 ? `${fF(r.f)} (${bandAt(table, r.f)})` : fF(r.f), lim: d(r.lim), dm0: d(r.dm0), cm0: d(r.cm0), dm: d(r.dm), cm: d(r.cm), m: d(r.m) })),
    rowTones: rows.map((r) => (r.m < 0 ? 'fail' : r.m < tgt - 1e-9 ? 'warn' : 'pass')),
    note: `Margin = governing (lowest-detector) limit − the larger of DM and CM after the filter. Red: over the limit. Yellow: under it by less than the ${fdb(tgt)} design margin.`,
  };
}

/** Keep at most ~500 points per trace: the highest level in each log-frequency bin. */
function thin(fs: number[], ys: number[]): { x: number[]; y: number[] } {
  const ok = fs.map((_f, i) => i).filter((i) => Number.isFinite(ys[i]));
  if (ok.length <= 500) return { x: ok.map((i) => fs[i]), y: ok.map((i) => ys[i]) };
  const f0 = fs[ok[0]];
  const f1 = fs[ok[ok.length - 1]];
  const best = new Map<number, number>();
  for (const i of ok) {
    const b = Math.min(499, Math.floor((Math.log(fs[i] / f0) / Math.log(f1 / f0)) * 500));
    const cur = best.get(b);
    if (cur == null || ys[i] > ys[cur]) best.set(b, i);
  }
  const pts = [...best.values()].sort((a, b) => a - b);
  return { x: pts.map((i) => fs[i]), y: pts.map((i) => ys[i]) };
}

function graphs(s: CefState, hs: Harm[], L: Levels, table: (typeof TABLES)[string], n: Net, tgt: number): GraphSpec[] {
  const fa = 150e3;
  const fb = Math.max(...table.segs.map((x) => x.f1));
  const fs = hs.map((h) => h.f);
  const lim = limitLine(table, 'gov', fa, fb);
  const limM = limitLine(table, 'gov', fa, fb, -tgt);
  // a gap in a comb of harmonics (CISPR 25 bands) must not be bridged by a straight line
  const gapped = (x: number[], y: number[]) => {
    const X: number[] = [];
    const Y: number[] = [];
    for (let i = 0; i < x.length; i++) {
      if (i > 0 && x[i] > x[i - 1] * 1.0001 + 2.5 * s.fsw) {
        X.push(Math.sqrt(x[i] * x[i - 1]));
        Y.push(NaN);
      }
      X.push(x[i]);
      Y.push(y[i]);
    }
    return { x: X, y: Y };
  };
  const tr = (ys: number[]) => {
    const t = thin(fs, ys);
    return gapped(t.x, t.y);
  };
  const dmOn = L.dm.some(Number.isFinite);
  const cmOn = L.cm.some(Number.isFinite);
  const series: GraphSpec['series'] = [
    { label: `Limit (${govLabel(hs)})`, x: lim.x, y: lim.y, color: '#8b1e1e', dash: [6, 4], width: 1.6 },
    ...(tgt !== 0 ? [{ label: `Limit − ${fdb(tgt)}`, x: limM.x, y: limM.y, color: '#c47b17', dash: [3, 3], width: 1.1 }] : []),
  ];
  if (dmOn) {
    const b = tr(L.dm0);
    const a = tr(L.dm);
    series.push({ label: 'DM, no filter', ...b, color: '#9a8f7a', width: 1 }, { label: 'DM, filtered', ...a, color: '#1f4e5f', width: 2 });
  }
  if (cmOn) {
    const b = tr(L.cm0);
    const a = tr(L.cm);
    series.push({ label: 'CM, no filter', ...b, color: '#c9b9e6', width: 1 }, { label: 'CM, filtered', ...a, color: '#6b5b95', width: 2 });
  }
  const g1: GraphSpec = {
    id: 'spectrum',
    title: 'Noise vs limit',
    subtitle: `${s.std}, harmonics of ${fF(s.fsw)} (rms)`,
    x: { label: 'Frequency', unit: 'Hz', log: true },
    // 0 dBµV is about a receiver's noise floor: lower filtered levels are not measurable
    y: [{ id: 'v', label: 'LISN voltage', unit: 'dBµV', min: 0 }],
    series,
    xRange: [fa, fb],
    legend: 'below',
  };
  // attenuation of the filter vs what is needed
  const N = 300;
  const xs = Array.from({ length: N + 1 }, (_, i) => fa * (fb / fa) ** (i / N));
  const ilDm = xs.map((f) => insertionLoss(2 * Math.PI * f, n, 'dm'));
  const ilCm = xs.map((f) => insertionLoss(2 * Math.PI * f, n, 'cm'));
  const reqDm = hs.map((h, i) => L.dm0[i] - (h.lim - tgt));
  const reqCm = hs.map((h, i) => L.cm0[i] - (h.lim - tgt));
  const g2: GraphSpec = {
    id: 'attenuation',
    title: 'Filter attenuation vs needed',
    subtitle: `needed = noise − (limit − ${fdb(tgt)}) at each harmonic`,
    x: { label: 'Frequency', unit: 'Hz', log: true },
    y: [{ id: 'a', label: 'Attenuation', unit: 'dB' }],
    series: [
      ...(dmOn ? [{ label: 'DM filter', x: xs, y: ilDm, color: '#1f4e5f', width: 2 }, { label: 'DM needed', ...tr(reqDm), color: '#1f4e5f', width: 1, dash: [2, 3] }] : []),
      ...(cmOn ? [{ label: 'CM filter', x: xs, y: ilCm, color: '#6b5b95', width: 2 }, { label: 'CM needed', ...tr(reqCm), color: '#6b5b95', width: 1, dash: [2, 3] }] : []),
    ],
    xRange: [fa, fb],
    legend: 'below',
  };
  return [g1, g2];
}

export const def: CalcDef<CefState> = {
  id: ID,
  version: '0.1.0',
  method:
    'Harmonics of the switcher’s pulsed or triangular input current (DM, shunted by C_in with ESR/ESL) and of its trapezoidal switch-node voltage through the parasitic capacitance to earth (CM) (Paul, Introduction to EMC 2e, ch. 3 & 6; Ott, EMC Engineering 2009, ch. 14), through an X-cap / DM-inductor / CM-choke / Y-cap filter (with ESL, winding capacitance and core loss) into a (50 µH + 5 Ω) or 5 µH LISN, compared with the governing (lowest-detector) CISPR 32/11, FCC 15.107 or CISPR 25 broadcast-band limit; parts solved numerically for the target margin, 40 dB/decade corner rule and Y-capacitor leakage (IEC 60950-1) shown.',
  fields,
  defaults,
  // Mode-switch harness round-trip flags between a CM unknown (L_CM, C_Y) and a DM unknown (L_DM, C_X), or
  // to the margin, are expected and correct: a part solve meets the target in its own mode only, so the
  // other mode usually has more margin than the target, and its smallest part is then smaller than the
  // entered one (the target is not an input of that mode). See NOTES.md, "Deliberate choices".
  solve: {
    default: 'lDm',
    analysis: 'margin',
    options: [
      { key: 'margin', label: 'Margin of the entered filter' },
      { key: 'lCm', label: 'CM choke for the margin' },
      { key: 'cY', label: 'Y capacitors for the margin' },
      { key: 'lDm', label: 'DM inductor for the margin' },
      { key: 'cX', label: 'X capacitor for the margin' },
    ],
  },
  compute,
  sync: (s) => {
    const p = LEAK_PRESETS[s.leakPreset];
    if (p != null && Math.abs(p - s.leakMax) > 1e-12) s.leakPreset = 'Custom';
  },
  load: (raw) => {
    const d = defaults();
    if (!raw || typeof raw !== 'object') return d;
    const m = { ...d, ...(raw as object) } as CefState;
    if (!['margin', 'lCm', 'cY', 'lDm', 'cX'].includes(m.solveFor)) m.solveFor = d.solveFor;
    if (!CONDUCTED_STDS[m.std]) m.std = d.std;
    if (!(m.leakPreset in LEAK_PRESETS)) m.leakPreset = 'Custom';
    return m;
  },
  examples: [
    { id: 'flyback-65k', label: '65 W flyback at 65 kHz, CISPR 32 Class B: size the DM inductor', state: defaults() },
    { id: 'flyback-cm', label: 'Same adapter: smallest CM choke with 4.7 nF Y-caps', state: { ...defaults(), solveFor: 'lCm', lDm: 220e-6 } },
    { id: 'medical', label: 'Medical Class I supply (0.1 mA touch current): the Y caps the 10 mH choke needs leak too much', state: { ...defaults(), solveFor: 'cY', lDm: 220e-6, leakPreset: 'Medical touch current, IEC 60601-1 (0.1 mA)', leakMax: 0.1e-3 } },
    {
      id: 'pfc-boost',
      label: 'CCM PFC boost at 100 kHz, triangular ripple, CISPR 11 Class A: X capacitor',
      state: { ...defaults(), solveFor: 'cX', std: 'CISPR 11 Group 1 Class A (≤ 20 kVA)', fsw: 100e3, duty: 50, vsw: 400, tr: 20e-9, wave: 'triangle', dI: 2, cin: 1e-6, cinUnit: 'µF', esr: 0.01, esl: 10e-9, cp: 30e-12, lCm: 4.7e-3, cY: 4.7e-9, lDm: 100e-6, cX: 1e-6 },
    },
    {
      id: 'auto-buck',
      label: '2.1 MHz automotive buck, CISPR 25 Class 5: π-filter inductor (DM only)',
      state: { ...defaults(), solveFor: 'lDm', std: 'CISPR 25 Class 5', supply: 'dc', fsw: 2.1e6, fswUnit: 'MHz', duty: 40, vsw: 0, tr: 5e-9, wave: 'pulse', ipk: 3, cin: 10e-6, cinUnit: 'µF', esr: 0.005, esl: 1e-9, cp: 5e-12, lCm: 0, cY: 0, lDm: 1e-6, cX: 10e-6, capEsl: 1e-9 },
    },
    { id: 'check', label: 'Check a complete filter: margin of the entered parts', state: { ...defaults(), solveFor: 'margin', lCm: 22e-3, cY: 2.2e-9, lDm: 330e-6, cX: 470e-9 } },
  ],
};
