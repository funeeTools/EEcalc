/** dB converter — calculator definition (inputs, report). DOM-free. */

import type { CalcDef, CalcReport, ErrorDetailItem, GraphSpec, ResultItem, TableSpec } from '@/core/calc/types';
import { InputError, emptyReport, errorReport } from '@/core/calc/types';
import type { FieldSpec, NumberField } from '@/core/form/form';
import { si } from '@/core/units';
import { LEVEL_FORMS, type LevelForm, RATIO_FORMS, type RatioForm, coherentSumDbm, levelsFrom, powerDiffDbm, powerSumDbm, ratioFrom } from './model';

export const ID = 'rf/db-converter';

export interface DbState {
  /** Which level form the user typed; every other one is computed */
  givenLevel: LevelForm;
  zPreset: '50' | '75' | '600' | 'custom';
  z0: number;
  dbm: number;
  dbw: number;
  dbuv: number;
  dbmv: number;
  dbv: number;
  dbu: number;
  dbua: number;
  p: number;
  pUnit: string;
  v: number;
  vUnit: string;
  i: number;
  iUnit: string;
  /** Which ratio form the user typed */
  givenRatio: RatioForm;
  db: number;
  pr: number;
  vr: number;
  levels: { l: number }[];
}

export const defaults = (): DbState => ({
  givenLevel: 'dbm',
  zPreset: '50',
  z0: 50,
  dbm: 0,
  dbw: -30,
  dbuv: 106.98970004336019,
  dbmv: 46.98970004336019,
  dbv: -13.010299956639813,
  dbu: -13.010299956639813 - 20 * Math.log10(Math.sqrt(0.6)),
  dbua: 73.01029995663981,
  p: 1e-3,
  pUnit: 'mW',
  v: 0.22360679774997896,
  vUnit: 'mV',
  i: 0.0044721359549995795,
  iUnit: 'mA',
  givenRatio: 'db',
  db: 3,
  pr: 1.9952623149688795,
  vr: 1.4125375446227544,
  levels: [{ l: -10 }, { l: -13 }],
});

/** Power 1e-30 … 1e20 W in a 1 mΩ … 1 MΩ system: every other limit follows from these. */
const P_MIN = 1e-30;
const P_MAX = 1e20;
const U_P: Record<string, number> = { W: 1, mW: 1e-3, 'µW': 1e-6, nW: 1e-9, pW: 1e-12, fW: 1e-15, kW: 1e3, MW: 1e6, GW: 1e9 };
const U_V: Record<string, number> = { V: 1, mV: 1e-3, 'µV': 1e-6, nV: 1e-9, pV: 1e-12, kV: 1e3, MV: 1e6 };
const U_I: Record<string, number> = { A: 1, mA: 1e-3, 'µA': 1e-6, nA: 1e-9, pA: 1e-12, kA: 1e3 };

const LEVEL_NAME: Record<LevelForm, string> = { dbm: 'Level in dBm', dbw: 'Level in dBW', dbuv: 'Level in dBµV', dbmv: 'Level in dBmV', dbv: 'Level in dBV', dbu: 'Level in dBu', dbua: 'Level in dBµA', p: 'Power', v: 'Voltage', i: 'Current' };
const RATIO_NAME: Record<RatioForm, string> = { db: 'Ratio in dB', pr: 'Power ratio', vr: 'Amplitude ratio' };

/** A computed row is the converter's answer: 12 digits; ◎ on it makes it the input. */
const asInput = (givenKey: 'givenLevel' | 'givenRatio', key: string, other: string): Pick<NumberField, 'solvable' | 'solvedWhen' | 'onSolve' | 'onUnsolve' | 'digits'> => ({
  solvable: true,
  digits: 12,
  solvedWhen: (_s, root) => root[givenKey] !== key,
  onSolve: (_s, root) => (root[givenKey] = other),
  onUnsolve: (_s, root) => (root[givenKey] = key),
});
const lvl = (key: LevelForm, symbol: string, label: string, min: number, max: number, help: string, extra: Partial<NumberField> = {}): NumberField => ({
  kind: 'number', key, symbol, label, min, max, help, ...asInput('givenLevel', key, key === 'dbm' ? 'p' : 'dbm'), ...extra,
});
const PWR_NOTE = 'The converter covers 10⁻³⁰ W to 10²⁰ W in a 1 mΩ to 1 MΩ system; the other limits follow from that range.';

const fields: FieldSpec[] = [
  {
    kind: 'section',
    title: 'Absolute level',
    note: 'Voltages and currents are rms.',
    fields: [
      {
        kind: 'select', key: 'zPreset', label: 'System impedance',
        options: [{ value: '50', label: '50 Ω (RF)' }, { value: '75', label: '75 Ω (video, CATV)' }, { value: '600', label: '600 Ω (audio, telephone)' }, { value: 'custom', label: 'Custom' }],
        apply: (v, s) => { if (v !== 'custom') s.z0 = Number(v); },
        help: 'The resistance the power is delivered into. It links the power forms (dBm, W) to the voltage and current forms.',
      },
      { kind: 'number', key: 'z0', symbol: 'Z₀', label: 'Impedance', unit: 'Ω', min: 1e-3, max: 1e6, limitNote: 'The power, voltage and current are linked through a real, positive resistance; 1 mΩ to 1 MΩ covers shunts to high-impedance probes.', help: 'Typing a value switches the preset to Custom.' },
      lvl('dbm', 'L', 'dBm', -270, 230, 'Power relative to 1 mW: 0 dBm = 1 mW, 30 dBm = 1 W.', { suffix: 'dBm', limitNote: PWR_NOTE }),
      lvl('dbw', 'L', 'dBW', -300, 200, 'Power relative to 1 W: dBW = dBm − 30.', { suffix: 'dBW', limitNote: PWR_NOTE }),
      lvl('dbuv', 'L', 'dBµV', -240, 400, 'Voltage relative to 1 µV (EMC receivers, TV signal levels): 20·log10(V / 1 µV).', { suffix: 'dBµV', limitNote: PWR_NOTE }),
      lvl('dbmv', 'L', 'dBmV', -300, 340, 'Voltage relative to 1 mV (CATV in 75 Ω): dBmV = dBµV − 60.', { suffix: 'dBmV', limitNote: PWR_NOTE }),
      lvl('dbv', 'L', 'dBV', -360, 280, 'Voltage relative to 1 V rms.', { suffix: 'dBV', limitNote: PWR_NOTE }),
      lvl('dbu', 'L', 'dBu', -360, 285, 'Audio voltage level relative to 0.7746 V rms (1 mW in 600 Ω): dBu = dBV + 2.218.', { suffix: 'dBu', limitNote: PWR_NOTE }),
      lvl('dbua', 'L', 'dBµA', -260, 360, 'Current relative to 1 µA (current-probe EMC measurements): 20·log10(I / 1 µA).', { suffix: 'dBµA', limitNote: PWR_NOTE }),
      lvl('p', 'P', 'Power', P_MIN, P_MAX, 'Average power delivered into the system impedance.', { units: U_P, unitKey: 'pUnit', unitFamily: 'none', limitNote: `${PWR_NOTE} A power of 0 W would be −∞ dBm.` }),
      lvl('v', 'V', 'Voltage', 1e-18, 1e14, 'Rms voltage across the system impedance (for a sine, the peak is √2 × rms).', { units: U_V, unitKey: 'vUnit', unitFamily: 'none', limitNote: `${PWR_NOTE} A voltage of 0 V would be −∞ dBV.` }),
      lvl('i', 'I', 'Current', 1e-19, 1e12, 'Rms current through the system impedance.', { units: U_I, unitKey: 'iUnit', unitFamily: 'none', limitNote: `${PWR_NOTE} A current of 0 A would be −∞ dBµA.` }),
    ],
  },
  {
    kind: 'section',
    title: 'Ratio (gain or loss)',
    fields: [
      { kind: 'number', key: 'db', symbol: 'G', label: 'Ratio in dB', suffix: 'dB', min: -300, max: 300, help: 'Gain (positive) or loss (negative). The same dB value means a power ratio 10^(dB/10) and an amplitude ratio 10^(dB/20).', ...asInput('givenRatio', 'db', 'pr') },
      { kind: 'number', key: 'pr', symbol: 'P₂/P₁', label: 'Power ratio', min: 1e-30, max: 1e30, limitNote: 'A power ratio is positive: 0 would be −∞ dB. The page covers ±300 dB.', help: 'Ratio of two powers (or of any power quantity: energy, power density).', ...asInput('givenRatio', 'pr', 'db') },
      { kind: 'number', key: 'vr', symbol: 'V₂/V₁', label: 'Amplitude ratio', min: 1e-15, max: 1e15, limitNote: 'An amplitude ratio is a ratio of magnitudes, so it is positive: 0 would be −∞ dB. The page covers ±300 dB.', help: 'Ratio of two root-power quantities (voltage, current, field strength, pressure) in the same impedance.', ...asInput('givenRatio', 'vr', 'db') },
    ],
  },
  {
    kind: 'section',
    title: 'Add levels',
    collapsed: true,
    fields: [
      {
        kind: 'list', key: 'levels', addLabel: 'Add level', minItems: 1, maxItems: 12, variant: 'sub',
        itemTitle: (_s, i) => `Level ${i + 1}`,
        create: (prev) => ({ l: prev ? prev.l : -10 }),
        fields: [{ kind: 'number', key: 'l', symbol: 'L', label: 'Level', suffix: 'dBm', min: -300, max: 300, help: 'Signals or noise to combine. The first two also give a difference.' }],
      },
    ],
  },
];

const num = (v: number, d = 6) => {
  if (v === 0 || Object.is(v, -0)) return '0';
  const a = Math.abs(v);
  const s = a < 1e-4 || a >= 1e9 ? v.toExponential(d - 1).replace(/\.?0+e/, 'e') : String(+v.toPrecision(d));
  return s.replace(/-/g, '−');
};
const dB = (v: number, unit: string, d = 3) => `${(+v.toFixed(d)).toString().replace('-', '−')} ${unit}`;

function finite(name: string, v: unknown): number {
  if (typeof v !== 'number' || !Number.isFinite(v)) throw new InputError(`${name} is not a number.`, [`${name} needs a finite number, such as 0, −30 or 4.7m.`]);
  return v;
}

const LEVEL_EQ: ErrorDetailItem[] = [
  'Every level form describes the same power delivered into the system impedance: the dB forms are logarithms of a power, a voltage or a current against a fixed reference, and the impedance links power to voltage and current.',
  { eq: 'P = V² / Z₀ = I² × Z₀' },
];

export function compute(st: DbState): CalcReport {
  try {
    return run(st);
  } catch (e) {
    return errorReport(ID, e);
  }
}

function run(s: DbState): CalcReport {
  if (!LEVEL_FORMS.includes(s.givenLevel)) throw new InputError(`Unknown level form "${String(s.givenLevel)}".`, ['Type the level into the row of the unit you have; the other rows are then calculated.']);
  if (!RATIO_FORMS.includes(s.givenRatio)) throw new InputError(`Unknown ratio form "${String(s.givenRatio)}".`, ['Type the ratio into the row you have; the other rows are then calculated.']);
  const z0 = finite('Impedance', s.z0);
  if (!(z0 > 0)) throw new InputError('Impedance must be more than 0.', [...LEVEL_EQ, 'Enter the system impedance, such as 50 Ω for RF or 75 Ω for video.']);
  const x = finite(LEVEL_NAME[s.givenLevel], s[s.givenLevel]);
  if (['p', 'v', 'i'].includes(s.givenLevel) && !(x > 0))
    throw new InputError(`${LEVEL_NAME[s.givenLevel]} must be more than 0.`, [...LEVEL_EQ, 'A level of zero is minus infinity in decibels, so it has no dB form. Enter a small positive value instead.']);
  const L = levelsFrom(s.givenLevel, x, z0);
  if (!(L.p >= P_MIN * (1 - 1e-9) && L.p <= P_MAX * (1 + 1e-9)))
    throw new InputError(`The power (${L.p.toExponential(3)} W) is outside the range this converter covers (10⁻³⁰ W to 10²⁰ W).`, [
      ...LEVEL_EQ,
      `With ${si(z0, 'Ω', 4)} the ${LEVEL_NAME[s.givenLevel].toLowerCase()} you typed corresponds to ${L.p.toExponential(3)} W. Thermal noise in 1 Hz is about 4×10⁻²¹ W, so the range already reaches far below anything measurable.`,
      'To fix it, check the impedance and the value (a slip of a few decades in the unit is the usual cause).',
    ]);
  const rx = finite(RATIO_NAME[s.givenRatio], s[s.givenRatio]);
  if (s.givenRatio !== 'db' && !(rx > 0))
    throw new InputError(`${RATIO_NAME[s.givenRatio]} must be more than 0.`, ['A ratio of magnitudes is positive. As it approaches 0 the decibel value goes to minus infinity, so 0 has no dB form.', { eq: 'G = 10 log₁₀(P₂/P₁) = 20 log₁₀(V₂/V₁)' }, 'Enter a small positive ratio instead, such as 1e-6 (−60 dB of power).']);
  const R = ratioFrom(s.givenRatio, rx);

  const levels = (Array.isArray(s.levels) ? s.levels : []).map((it, k) => finite(`Level ${k + 1}`, it?.l));
  const report: CalcReport = { ...emptyReport(ID) };
  const item = (key: string, label: string, value: number | null, unit: string, display: string, extra: Partial<ResultItem> = {}): ResultItem => ({ key, label, value, unit, display, ...extra });
  const lv = (k: LevelForm, unit: string, display: string, extra: Partial<ResultItem> = {}) => item(k, LEVEL_NAME[k], L[k], unit, display, { group: 'Level', solved: s.givenLevel !== k, ...extra });
  const sinePk = L.v * Math.SQRT2;

  report.results = [
    lv('dbm', 'dBm', dB(L.dbm, 'dBm', 4), { primary: true, symbol: 'P', group: undefined, note: s.givenLevel === 'dbm' ? 'input' : `${dB(L.dbw, 'dBW', 4)}` }),
    lv('p', 'W', si(L.p, 'W', 6), { primary: true, symbol: 'P', group: undefined, note: `in ${si(z0, 'Ω', 4)}` }),
    lv('v', 'V', si(L.v, 'V', 6), { primary: true, symbol: 'V_rms', group: undefined, note: dB(L.dbuv, 'dBµV', 3) }),
    item('ratio', 'Ratio', R.db, 'dB', dB(R.db, 'dB', 4), { primary: true, symbol: 'G', note: `×${num(R.pr, 5)} power · ×${num(R.vr, 5)} amplitude` }),
    lv('dbw', 'dBW', dB(L.dbw, 'dBW', 4)),
    lv('dbuv', 'dBµV', dB(L.dbuv, 'dBµV', 4)),
    lv('dbmv', 'dBmV', dB(L.dbmv, 'dBmV', 4)),
    lv('dbv', 'dBV', dB(L.dbv, 'dBV', 4)),
    lv('dbua', 'dBµA', dB(L.dbua, 'dBµA', 4)),
    lv('i', 'A', si(L.i, 'A', 6), { symbol: 'I_rms' }),
    item('vPeak', 'Peak voltage (sine)', sinePk, 'V', si(sinePk, 'V', 5), { group: 'For a sine wave', symbol: 'V_pk', note: '√2 × V_rms' }),
    item('vPP', 'Peak-to-peak voltage (sine)', 2 * sinePk, 'V', si(2 * sinePk, 'V', 5), { group: 'For a sine wave', symbol: 'V_pp' }),
    lv('dbu', 'dBu', dB(L.dbu, 'dBu', 4), { note: 're 0.7746 V (1 mW in 600 Ω)' }),
    item('db', 'Ratio in dB', R.db, 'dB', dB(R.db, 'dB', 6), { group: 'Ratio', solved: s.givenRatio !== 'db' }),
    item('pr', 'Power ratio', R.pr, '', num(R.pr, 10), { group: 'Ratio', solved: s.givenRatio !== 'pr' }),
    item('vr', 'Amplitude ratio', R.vr, '', num(R.vr, 10), { group: 'Ratio', solved: s.givenRatio !== 'vr' }),
    item('np', 'Ratio in nepers', R.np, 'Np', `${num(R.np, 6)} Np`, { group: 'Ratio', note: 'ln of the amplitude ratio; 1 Np = 8.686 dB' }),
  ];

  // ── combine levels
  if (levels.length) {
    const sum = powerSumDbm(levels);
    const coh = coherentSumDbm(levels);
    report.results.push(
      item('sumDbm', 'Power sum (uncorrelated)', sum, 'dBm', dB(sum, 'dBm', 3), { group: 'Add levels', symbol: 'ΣP', note: `${si(10 ** (sum / 10) * 1e-3, 'W', 4)} · noise or unrelated signals` }),
      item('sumCoherent', 'In-phase sum (coherent, worst case)', coh, 'dBm', dB(coh, 'dBm', 3), { group: 'Add levels', note: 'equal frequency, amplitudes add' }),
    );
    if (levels.length >= 2) {
      const d = levels[0] - levels[1];
      const pd = powerDiffDbm(levels[0], levels[1]);
      report.results.push(
        item('diffDb', 'Difference level 1 − level 2', d, 'dB', dB(d, 'dB', 3), { group: 'Add levels', note: `power ratio ${num(10 ** (d / 10), 5)}` }),
        item('powerDiff', 'Level 1 with level 2 removed', pd, 'dBm', pd == null ? '— (level 2 is not below level 1)' : dB(pd, 'dBm', 3), { group: 'Add levels', note: 'power subtraction, e.g. signal + noise minus noise' }),
      );
    }
  }

  report.summary = `${dB(L.dbm, 'dBm', 3)} = ${si(L.p, 'W', 4)} = ${si(L.v, 'V', 4)} rms in ${si(z0, 'Ω', 4)} · ratio ${dB(R.db, 'dB', 3)}`;
  if (L.p > 1e6) report.warnings.push(`${si(L.p, 'W', 3)} is a broadcast-transmitter or pulsed-radar power: check the value, and note that the voltage (${si(L.v, 'V', 3)}) assumes a matched ${si(z0, 'Ω', 4)} load.`);
  report.notes.push('dB forms of voltage and current use 20·log10, power forms 10·log10; they agree only when both are measured in the same impedance.');
  if (Math.abs(R.db) > 200) report.notes.push('Ratios beyond ±200 dB are mathematically fine but no real measurement spans them.');
  report.details = { ...L, ...R, z0 };
  report.graphs = [levelGraph(L.dbm, z0), ratioGraph(R.db)];
  report.tables = [refTable(z0)];
  return report;
}

function span(c: number, half: number, lo: number, hi: number): number[] {
  const a = Math.max(lo, Math.min(c - half, hi - 2 * half));
  return Array.from({ length: 161 }, (_, k) => a + (2 * half * k) / 160);
}

function levelGraph(dbm: number, z0: number): GraphSpec {
  const xs = span(dbm, 40, -270, 230);
  const L = xs.map((x) => levelsFrom('dbm', x, z0));
  return {
    id: 'level',
    title: 'Power and voltage vs level',
    subtitle: `in ${si(z0, 'Ω', 4)}`,
    x: { label: 'Level', unit: 'dBm' },
    y: [{ id: 'p', label: 'Power', unit: 'W', log: true }, { id: 'v', label: 'Voltage (rms)', unit: 'V', log: true, side: 'right' }],
    series: [
      { label: 'Power P', x: xs, y: L.map((l) => l.p), axis: 'p', color: '#1f4e5f', width: 2 },
      { label: 'Voltage (rms)', x: xs, y: L.map((l) => l.v), axis: 'v', color: '#c47b17', width: 2 },
    ],
    vlines: [{ value: dbm, label: `${+dbm.toFixed(2)} dBm`.replace('-', '−'), color: '#4f8a8b' }],
    markers: [{ x: dbm, y: 10 ** (dbm / 10) * 1e-3, axis: 'p', color: '#1f4e5f' }],
  };
}

function ratioGraph(db: number): GraphSpec {
  const xs = span(db, 30, -300, 300);
  return {
    id: 'ratio',
    title: 'Power and amplitude ratio vs dB',
    x: { label: 'Ratio', unit: 'dB' },
    y: [{ id: 'r', label: 'Ratio', unit: '', log: true }],
    series: [
      { label: 'Power ratio 10^(dB/10)', x: xs, y: xs.map((x) => 10 ** (x / 10)), axis: 'r', color: '#1f4e5f', width: 2 },
      { label: 'Amplitude ratio 10^(dB/20)', x: xs, y: xs.map((x) => 10 ** (x / 20)), axis: 'r', color: '#c47b17', width: 2 },
    ],
    vlines: [{ value: db, label: `${+db.toFixed(2)} dB`.replace('-', '−'), color: '#4f8a8b' }],
    markers: [{ x: db, y: 10 ** (db / 10), axis: 'r', color: '#1f4e5f' }, { x: db, y: 10 ** (db / 20), axis: 'r', color: '#c47b17' }],
  };
}

function refTable(z0: number): TableSpec {
  const rows: Record<string, number>[] = [];
  const display: Record<string, string>[] = [];
  for (let dbm = -30; dbm <= 40; dbm += 10) {
    const L = levelsFrom('dbm', dbm, z0);
    rows.push({ dbm, dbw: L.dbw, p: L.p, v: L.v, dbuv: L.dbuv, dbmv: L.dbmv, i: L.i });
    display.push({ dbm: `${dbm}`.replace('-', '−'), dbw: `${L.dbw}`.replace('-', '−'), p: si(L.p, 'W', 4), v: si(L.v, 'V', 4), dbuv: L.dbuv.toFixed(2).replace('-', '−'), dbmv: L.dbmv.toFixed(2).replace('-', '−'), i: si(L.i, 'A', 4) });
  }
  return {
    id: 'reference',
    title: `Reference levels in ${si(z0, 'Ω', 4)}`,
    columns: [
      { key: 'dbm', label: 'dBm', align: 'left' },
      { key: 'dbw', label: 'dBW' },
      { key: 'p', label: 'Power' },
      { key: 'v', label: 'V rms' },
      { key: 'dbuv', label: 'dBµV' },
      { key: 'dbmv', label: 'dBmV' },
      { key: 'i', label: 'I rms' },
    ],
    rows,
    display,
  };
}

/** Preset label back to Custom when the impedance no longer matches it. */
function sync(s: DbState): void {
  if (s.zPreset !== 'custom' && Number(s.zPreset) !== s.z0) s.zPreset = 'custom';
}

export const def: CalcDef<DbState> = {
  id: ID,
  version: '0.1.0',
  method: 'Power levels 10·log10(P/P_ref), root-power levels 20·log10(F/F_ref) with references 1 mW, 1 W, 1 µV, 1 mV, 1 V, 1 µA; P = V²/Z₀ = I²Z₀ (IEC 60027-3, ISO 80000-3); incoherent sums in power, coherent in amplitude.',
  fields,
  defaults,
  load: (raw) => {
    const d = defaults();
    if (!raw || typeof raw !== 'object') return d;
    const s = { ...d, ...(raw as object) } as DbState;
    if (!LEVEL_FORMS.includes(s.givenLevel)) s.givenLevel = 'dbm';
    if (!RATIO_FORMS.includes(s.givenRatio)) s.givenRatio = 'db';
    if (!['50', '75', '600', 'custom'].includes(s.zPreset)) s.zPreset = 'custom';
    for (const k of Object.keys(d) as (keyof DbState)[]) {
      if (typeof d[k] === 'number' && (typeof s[k] !== 'number' || !Number.isFinite(s[k] as number))) (s as any)[k] = d[k];
    }
    if (!Array.isArray(s.levels) || !s.levels.length) s.levels = d.levels;
    s.levels = s.levels.map((it) => ({ l: typeof it?.l === 'number' && Number.isFinite(it.l) ? it.l : -10 }));
    return s;
  },
  sync,
  compute,
  controls: {
    givenLevel: (raw) => {
      if (!LEVEL_FORMS.includes(raw as LevelForm)) throw new Error(`givenLevel must be one of ${LEVEL_FORMS.join(', ')}`);
      return raw;
    },
    givenRatio: (raw) => {
      if (!RATIO_FORMS.includes(raw as RatioForm)) throw new Error(`givenRatio must be one of ${RATIO_FORMS.join(', ')}`);
      return raw;
    },
  },
  examples: [
    { id: 'default', label: '0 dBm in 50 Ω, 3 dB gain', state: defaults() },
    { id: 'catv', label: 'CATV: 0 dBmV in 75 Ω', state: { givenLevel: 'dbmv', zPreset: '75', z0: 75, dbmv: 0, givenRatio: 'db', db: -6 } },
    { id: 'audio', label: 'Audio: 0 dBm in 600 Ω (0.775 V, 0 dBu)', state: { givenLevel: 'dbm', zPreset: '600', z0: 600, dbm: 0, vUnit: 'V', givenRatio: 'db', db: 20 } },
    { id: 'sensitivity', label: 'Receiver sensitivity −110 dBm in 50 Ω', state: { givenLevel: 'dbm', zPreset: '50', z0: 50, dbm: -110, givenRatio: 'db', db: -110 } },
    { id: 'emc', label: 'EMC limit 40 dBµV → dBm', state: { givenLevel: 'dbuv', zPreset: '50', z0: 50, dbuv: 40, givenRatio: 'vr', vr: 100 } },
    { id: 'noise-sum', label: 'Two noise sources −90 and −93 dBm add to −88.24 dBm', state: { givenLevel: 'p', zPreset: '50', z0: 50, p: 1e-3, pUnit: 'mW', givenRatio: 'pr', pr: 2, levels: [{ l: -90 }, { l: -93 }] } },
  ],
};
