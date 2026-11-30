/** Temperature converter — calculator definition (inputs, report). DOM-free. */

import type { CalcDef, CalcReport, GraphSpec, ResultItem } from '@/core/calc/types';
import { InputError, emptyReport, errorReport } from '@/core/calc/types';
import type { FieldSpec, NumberField } from '@/core/form/form';
import { fmtNum } from '@/calculators/angle-units/def';
import { si } from '@/core/units';
import { ABS_ZERO, K_B, T0, T_UNITS, type TUnit, convertDT, convertT, noiseDbmHz, thermalVoltage } from './model';

export const ID = 'unit-conversion/temperature-converter';

export type Mode = 'abs' | 'diff';

export interface TempState {
  /** 'abs': a temperature (a point on the scale); 'diff': a temperature difference (an interval) */
  mode: Mode;
  /** Which unit the user typed (absolute mode); the other three are computed */
  given: TUnit;
  c: number;
  k: number;
  f: number;
  r: number;
  /** Which unit the user typed (difference mode) */
  dGiven: TUnit;
  dc: number;
  dk: number;
  df: number;
  dr: number;
}

export const defaults = (): TempState => ({
  mode: 'abs',
  given: 'c',
  c: 25,
  k: 298.15,
  f: 77,
  r: 536.67,
  dGiven: 'c',
  dc: 10,
  dk: 10,
  df: 18,
  dr: 18,
});

export const NAME: Record<TUnit, string> = { c: 'Celsius', k: 'Kelvin', f: 'Fahrenheit', r: 'Rankine' };
export const SYM: Record<TUnit, string> = { c: '°C', k: 'K', f: '°F', r: '°R' };
const DNAME: Record<TUnit, string> = { c: 'Celsius degrees', k: 'Kelvins', f: 'Fahrenheit degrees', r: 'Rankine degrees' };
const DKEY: Record<TUnit, 'dc' | 'dk' | 'df' | 'dr'> = { c: 'dc', k: 'dk', f: 'df', r: 'dr' };

/** Upper limit of every field: 10⁹ K (far above any engineering temperature; the formulas themselves have no limit). */
const T_MAX_K = 1e9;

const absField = (u: TUnit, label: string, help: string, limitNote: string): NumberField => ({
  kind: 'number',
  key: u,
  symbol: u === 'k' ? 'T' : `t_${SYM[u].replace('°', '')}`,
  label,
  suffix: SYM[u],
  min: ABS_ZERO[u],
  max: convertT(T_MAX_K, 'k', u),
  limitNote,
  help,
  solvable: true,
  digits: 12,
  solvedWhen: (_s, root) => root.given !== u,
  onSolve: (_s, root) => (root.given = u === 'c' ? 'k' : 'c'),
  onUnsolve: (_s, root) => (root.given = u),
});

const ABS0_NOTE = 'Absolute zero (0 K = −273.15 °C = −459.67 °F = 0 °R) is the lowest temperature there is: thermodynamic temperature cannot be negative, so no scale reading below it exists.';

const diffField = (u: TUnit, label: string, help: string): NumberField => ({
  kind: 'number',
  key: DKEY[u],
  symbol: u === 'k' ? 'ΔT' : `Δt_${SYM[u].replace('°', '')}`,
  label,
  suffix: SYM[u],
  min: -convertDT(T_MAX_K, 'k', u),
  max: convertDT(T_MAX_K, 'k', u),
  help,
  solvable: true,
  digits: 12,
  solvedWhen: (_s, root) => root.dGiven !== u,
  onSolve: (_s, root) => (root.dGiven = u === 'c' ? 'k' : 'c'),
  onUnsolve: (_s, root) => (root.dGiven = u),
});

const isAbs = (s: any) => s.mode !== 'diff';

const fields: FieldSpec[] = [
  {
    kind: 'section',
    title: 'Quantity',
    fields: [
      {
        kind: 'select', key: 'mode', label: 'Convert a', structural: true,
        options: [{ value: 'abs', label: 'Temperature (a reading)' }, { value: 'diff', label: 'Temperature difference' }],
        help: 'A temperature is a point on a scale (25 °C = 77 °F). A difference is a span between two temperatures (a 10 °C rise = an 18 °F rise): it converts without the 32 or 459.67 offset.',
      },
    ],
  },
  {
    kind: 'section',
    title: 'Temperature',
    visible: isAbs,
    fields: [
      absField('c', 'Celsius', 't/°C = T/K − 273.15 exactly (NIST SP 811 §4.2.1.1). One degree Celsius is the same size as one kelvin.', ABS0_NOTE),
      absField('k', 'Kelvin', 'Thermodynamic temperature, the SI base unit. Starts at absolute zero, so it is never negative.', ABS0_NOTE),
      absField('f', 'Fahrenheit', 't/°F = 1.8·t/°C + 32 exactly; water freezes at about 32 °F.', ABS0_NOTE),
      absField('r', 'Rankine', 'Absolute scale with Fahrenheit-sized degrees: T/°R = 1.8·T/K, and t/°F = T/°R − 459.67.', ABS0_NOTE),
    ],
  },
  {
    kind: 'section',
    title: 'Temperature difference',
    visible: (s) => !isAbs(s),
    fields: [
      diffField('c', 'Celsius degrees', 'A difference in °C has the same number as in kelvin (NIST SP 811 §8.5). Negative values are falls.'),
      diffField('k', 'Kelvins', 'ΔT in K equals Δt in °C.'),
      diffField('f', 'Fahrenheit degrees', 'Δt/°F = 1.8 × ΔT/K: no 32 offset for a difference.'),
      diffField('r', 'Rankine degrees', 'A Rankine degree is the same size as a Fahrenheit degree.'),
    ],
  },
];

function finite(name: string, v: unknown): number {
  if (typeof v !== 'number' || !Number.isFinite(v)) throw new InputError(`${name} is not a number.`, [`${name} needs a finite number, such as 25, −40 or 1e3.`]);
  return v;
}

const fmtT = (v: number, u: TUnit) => `${fmtNum(v, 12)}${u === 'k' ? ' K' : ' ' + SYM[u]}`;
const SUPD: Record<string, string> = { '-': '⁻', '0': '⁰', '1': '¹', '2': '²', '3': '³', '4': '⁴', '5': '⁵', '6': '⁶', '7': '⁷', '8': '⁸', '9': '⁹' };
/** Readable magnitude for messages: plain up to a million, then “2 × 10⁹” (never “e+”). */
export function readable(v: number): string {
  const a = Math.abs(v);
  if (a < 1e6) return fmtNum(v, 8);
  const e = Math.floor(Math.log10(a));
  const m = Number((v / 10 ** e).toPrecision(4));
  const ms = m === 1 ? '' : m === -1 ? '−' : `${fmtNum(m, 4)} × `;
  return `${ms}10${String(e).split('').map((c) => SUPD[c]).join('')}`;
}
const fmtR = (v: number, u: TUnit) => `${readable(v)}${u === 'k' ? ' K' : ' ' + SYM[u]}`;
/** Energy with prefixes down to yocto (core si() stops at femto): 4.1164 zJ. */
export function fmtEnergy(j: number): string {
  if (j === 0) return '0 J';
  const P: [string, number][] = [['J', 1], ['mJ', 1e-3], ['µJ', 1e-6], ['nJ', 1e-9], ['pJ', 1e-12], ['fJ', 1e-15], ['aJ', 1e-18], ['zJ', 1e-21], ['yJ', 1e-24]];
  const p = P.find(([, f]) => Math.abs(j) >= f * 0.99995) ?? P[P.length - 1];
  return `${Number((j / p[1]).toPrecision(5))} ${p[0]}`;
}

export function compute(st: TempState): CalcReport {
  try {
    return st.mode === 'diff' ? runDiff(st) : runAbs(st);
  } catch (e) {
    return errorReport(ID, e);
  }
}

/** Every scale value from the given one. A value within 1e-12 of absolute zero (float noise) snaps to it. */
export function allFromGiven(x: number, given: TUnit): Record<TUnit, number> {
  const v = Object.fromEntries(T_UNITS.map((u) => [u, convertT(x, given, u)])) as Record<TUnit, number>;
  for (const u of T_UNITS) if (v[u] < ABS_ZERO[u] && v[u] > ABS_ZERO[u] - 1e-9) v[u] = ABS_ZERO[u];
  v[given] = x;
  // exactly at absolute zero (0 K or 0 °R computed as 0): every scale shows its exact absolute-zero value
  // (also a reading a hair below it, accepted within the 1e-12 tolerance: shown as absolute zero, never as −1e−13 K)
  if (v.k <= 0 || v.r <= 0) for (const u of T_UNITS) v[u] = ABS_ZERO[u];
  return v;
}

function runAbs(s: TempState): CalcReport {
  if (!T_UNITS.includes(s.given)) throw new InputError(`Unknown input unit "${String(s.given)}".`, ['Type the temperature into the row of the scale you have; the other rows are then calculated.']);
  const x = finite(NAME[s.given], s[s.given]);
  if (x < ABS_ZERO[s.given] - 1e-12) {
    throw new InputError(`The temperature (${fmtT(x, s.given)}) is below absolute zero (${fmtT(ABS_ZERO[s.given], s.given)}).`, [
      'Temperature measures how much the particles of a body jiggle. At absolute zero they have the least energy they can have, so there is no colder state: 0 K is the bottom of every scale.',
      { eq: '0 K = −273.15 °C = −459.67 °F = 0 °R' },
      `To fix it, enter a value of at least ${fmtT(ABS_ZERO[s.given], s.given)}. If you meant a fall in temperature rather than a reading, switch “Convert a” to Temperature difference.`,
    ]);
  }
  const kMax = convertT(T_MAX_K, 'k', s.given);
  if (x > kMax * (1 + 1e-12))
    throw new InputError(`The temperature (${fmtR(x, s.given)}) is more than this calculator accepts (${fmtR(kMax, s.given)}).`, [
      `The conversion formulas hold for any temperature, but ${fmtR(kMax, s.given)} is far beyond anything on a circuit board or in a lab furnace, so a value this large is almost always a typing slip.`,
      'To fix it, check the exponent of the value you typed.',
    ]);
  const v = allFromGiven(x, s.given);
  const tK = v.k;
  const vt = thermalVoltage(tK);
  const nd = noiseDbmHz(tK);
  const report: CalcReport = { ...emptyReport(ID) };
  const unitItem = (u: TUnit): ResultItem => ({
    key: u,
    label: NAME[u],
    symbol: u === 'k' ? 'T' : 't',
    value: v[u],
    unit: SYM[u],
    display: fmtT(v[u], u),
    primary: true,
    solved: s.given !== u,
    note: s.given === u ? 'input' : undefined,
  });
  report.results = [
    unitItem('c'),
    unitItem('k'),
    unitItem('f'),
    unitItem('r'),
    { key: 'vt', label: 'Thermal voltage kT/q', symbol: 'V_T', value: vt, unit: 'V', display: si(vt, 'V', 5), group: 'At this temperature', note: 'diode and BJT equations' },
    { key: 'kt', label: 'Thermal energy kT', symbol: 'kT', value: tK * K_B, unit: 'J', display: `${fmtEnergy(tK * K_B)} = ${si(vt, 'eV', 5)}`, group: 'At this temperature' },
    { key: 'noise', label: 'Thermal noise kT', symbol: 'N₀', value: nd, unit: 'dBm/Hz', display: nd == null ? '−∞ (no noise at 0 K)' : `${nd.toFixed(2)} dBm/Hz`, group: 'At this temperature', note: 'available noise power density of a resistor' },
  ];
  report.summary = `${fmtT(v.c, 'c')} = ${fmtT(v.k, 'k')} = ${fmtT(v.f, 'f')} = ${fmtT(v.r, 'r')} · input in ${NAME[s.given]}`;
  if (tK === 0) report.notes.push('Absolute zero can be approached but never reached; it is the end point of every scale.');
  report.notes.push('Converting a rise or fall (a difference)? Choose Temperature difference: a 10 °C rise is an 18 °F rise, not 50 °F.');
  report.details = { ...v };
  report.graphs = [absGraph(v.c)];
  report.tables = [refTable()];
  return report;
}

function runDiff(s: TempState): CalcReport {
  if (!T_UNITS.includes(s.dGiven)) throw new InputError(`Unknown input unit "${String(s.dGiven)}".`, ['Type the difference into the row of the scale you have; the other rows are then calculated.']);
  const key = DKEY[s.dGiven];
  const x = finite(`${NAME[s.dGiven]} difference`, s[key]);
  const lim = convertDT(T_MAX_K, 'k', s.dGiven);
  if (Math.abs(x) > lim * (1 + 1e-12))
    throw new InputError(`The difference (${fmtR(x, s.dGiven)}) is more than this calculator accepts (${fmtR(lim, s.dGiven)} either way).`, [
      `A difference of ${fmtR(lim, s.dGiven)} is far beyond any real temperature change, so a value this large is almost always a typing slip.`,
      'To fix it, check the exponent of the value you typed.',
    ]);
  const v = Object.fromEntries(T_UNITS.map((u) => [u, u === s.dGiven ? x : convertDT(x, s.dGiven, u)])) as Record<TUnit, number>;
  const wrongF = v.c * 1.8 + 32;
  const report: CalcReport = { ...emptyReport(ID) };
  const unitItem = (u: TUnit): ResultItem => ({
    key: DKEY[u],
    label: DNAME[u],
    symbol: u === 'k' ? 'ΔT' : 'Δt',
    value: v[u],
    unit: SYM[u],
    display: fmtT(v[u], u),
    primary: true,
    solved: s.dGiven !== u,
    note: s.dGiven === u ? 'input' : undefined,
  });
  report.results = [
    unitItem('c'),
    unitItem('k'),
    unitItem('f'),
    unitItem('r'),
    { key: 'ratio', label: 'Size of one degree', value: 1.8, unit: '', display: '1 K = 1 °C = 1.8 °F = 1.8 °R', group: 'Difference' },
    { key: 'wrongF', label: 'With the offset (wrong)', value: wrongF, unit: '°F', display: `${fmtNum(wrongF, 12)} °F`, group: 'Difference', tone: 'warn', note: `what ${fmtNum(v.c, 12)} °C reads as a temperature, not the size of the change` },
  ];
  report.summary = `A change of ${fmtT(v.k, 'k')} = ${fmtT(v.c, 'c')} = ${fmtT(v.f, 'f')} = ${fmtT(v.r, 'r')}`;
  report.notes.push('Differences convert with the size of the degree only (1 K = 1 °C, 1 °F = 1 °R = 5/9 K); the 273.15 and 459.67 offsets cancel.');
  report.details = { ...v, wrongF };
  report.graphs = [diffGraph(v.c)];
  return report;
}

const lin = (a: number, b: number, n: number) => Array.from({ length: n + 1 }, (_, i) => a + ((b - a) * i) / n);

function absGraph(c: number): GraphSpec {
  const lo = Math.max(-T0, Math.min(-60, c - 40));
  const hi = Math.max(140, c + 40);
  const xs = lin(lo, hi, 200);
  const inR = (x: number) => x >= lo && x <= hi;
  const keys: { x: number; label: string }[] = [
    { x: -T0, label: 'absolute zero' },
    { x: -40, label: '−40 °C = −40 °F' },
    { x: 0, label: 'water freezes' },
    { x: 100, label: 'water boils (1 atm)' },
  ].filter((p) => inR(p.x));
  return {
    id: 'scales',
    title: 'Fahrenheit against Celsius',
    x: { label: 'Celsius temperature', unit: '°C' },
    y: [{ id: 'f', label: 'Fahrenheit', unit: '°F' }],
    series: [{ label: '°F = 1.8 °C + 32', x: xs, y: xs.map((x) => convertT(x, 'c', 'f')), axis: 'f', color: '#1f4e5f', width: 2 }],
    vlines: [{ value: c, label: `t = ${fmtNum(c, 6)} °C`, color: '#4f8a8b' }],
    markers: [
      ...keys.map((p) => ({ x: p.x, y: convertT(p.x, 'c', 'f'), axis: 'f', label: p.label, color: '#9a8f7a' })),
      { x: c, y: convertT(c, 'c', 'f'), axis: 'f', color: '#2f7d4f' },
    ],
    xRange: [lo, hi],
  };
}

function diffGraph(dc: number): GraphSpec {
  const span = Math.max(Math.abs(dc) * 1.6, 20);
  const xs = lin(-span, span, 100);
  return {
    id: 'diff',
    title: 'Fahrenheit change against Celsius change',
    x: { label: 'Change in Celsius', unit: '°C' },
    y: [{ id: 'f', label: 'Change in Fahrenheit', unit: '°F' }],
    series: [
      { label: 'Δ°F = 1.8 Δ°C (correct)', x: xs, y: xs.map((x) => 1.8 * x), axis: 'f', color: '#1f4e5f', width: 2 },
      { label: 'with +32 (wrong for a change)', x: xs, y: xs.map((x) => 1.8 * x + 32), axis: 'f', color: '#8b1e1e', width: 1.5, dash: [5, 4] },
    ],
    markers: [{ x: dc, y: 1.8 * dc, axis: 'f', label: `${fmtNum(1.8 * dc, 6)} °F`, color: '#2f7d4f' }],
    legend: 'below',
    xRange: [-span, span],
  };
}

/** Reference temperatures: exact definitions and common component rating limits. */
function refTable() {
  const pts: { c: number; what: string }[] = [
    { c: -T0, what: 'Absolute zero' },
    { c: -55, what: 'Low end of the −55…125 °C component range' },
    { c: -40, what: 'Celsius and Fahrenheit agree' },
    { c: 0, what: 'Ice point (water freezes, 1 atm)' },
    { c: 0.01, what: 'Triple point of water (ITS-90: 273.16 K)' },
    { c: 25, what: 'Data-sheet reference temperature' },
    { c: 85, what: 'Top of the −40…85 °C industrial range' },
    { c: 100, what: 'Water boils at 1 atm (about)' },
    { c: 125, what: 'Top of the −55…125 °C component range' },
  ];
  const rows = pts.map((p) => ({ what: p.what, c: p.c, k: convertT(p.c, 'c', 'k'), f: convertT(p.c, 'c', 'f'), r: convertT(p.c, 'c', 'r') }));
  return {
    id: 'ref',
    title: 'Reference temperatures',
    columns: [
      { key: 'what', label: 'Point', align: 'left' as const },
      { key: 'c', label: '°C', unit: '°C' },
      { key: 'k', label: 'K', unit: 'K' },
      { key: 'f', label: '°F', unit: '°F' },
      { key: 'r', label: '°R', unit: '°R' },
    ],
    rows,
    display: rows.map((r) => ({ what: r.what, c: fmtNum(r.c, 8), k: fmtNum(r.k, 8), f: fmtNum(r.f, 8), r: fmtNum(r.r, 8) })),
    note: 'The Celsius scale is defined from the kelvin (t/°C = T/K − 273.15), not from water: under ITS-90 water at 1 atm boils slightly below 100 °C.',
  };
}

export const def: CalcDef<TempState> = {
  id: ID,
  version: '0.1.1',
  method: `Exact defined relations t/°C = T/K − 273.15, T/K = (t/°F + 459.67)/1.8, T/°R = 1.8·T/K; differences convert by the degree size only (1 °F = 1 °R = 5/9 K): NIST SP 811 (2008) §4.2.1.1, §8.5 and App. B.9; BIPM SI Brochure 9th ed. (k, e exact for kT/q).`,
  fields,
  defaults,
  load: (raw) => {
    const d = defaults();
    if (!raw || typeof raw !== 'object') return d;
    const s = { ...d, ...(raw as object) } as TempState;
    if (s.mode !== 'abs' && s.mode !== 'diff') s.mode = 'abs';
    if (!T_UNITS.includes(s.given)) s.given = 'c';
    if (!T_UNITS.includes(s.dGiven)) s.dGiven = 'c';
    for (const k of Object.keys(d) as (keyof TempState)[]) {
      if (typeof d[k] === 'number' && (typeof s[k] !== 'number' || !Number.isFinite(s[k] as number))) (s as any)[k] = d[k];
    }
    return s;
  },
  compute,
  controls: {
    given: (raw) => {
      if (!T_UNITS.includes(raw as TUnit)) throw new Error(`given must be one of ${T_UNITS.join(', ')}`);
      return raw;
    },
    dGiven: (raw) => {
      if (!T_UNITS.includes(raw as TUnit)) throw new Error(`dGiven must be one of ${T_UNITS.join(', ')}`);
      return raw;
    },
  },
  examples: [
    { id: 'default', label: '25 °C in every scale', state: defaults() },
    { id: 'body', label: '98.6 °F = 37 °C (Fahrenheit in)', state: { mode: 'abs', given: 'f', f: 98.6 } },
    { id: 'noise-290k', label: '290 K: noise floor −174 dBm/Hz', state: { mode: 'abs', given: 'k', k: 290 } },
    { id: 'crossover', label: '−40 °C = −40 °F', state: { mode: 'abs', given: 'c', c: -40 } },
    { id: 'abs-zero', label: '0 °R = absolute zero (Rankine in)', state: { mode: 'abs', given: 'r', r: 0 } },
    { id: 'gallium-diff', label: 'NIST SP 811 §8.5: Δt = 29.7546 °C (difference)', state: { mode: 'diff', dGiven: 'c', dc: 29.7546 } },
  ],
};

