/** VSWR / return loss — calculator definition (inputs, report). DOM-free. */

import type { CalcDef, CalcReport, ErrorDetailItem, GraphSpec, ResultItem, TableSpec } from '@/core/calc/types';
import { InputError, emptyReport, errorReport } from '@/core/calc/types';
import type { FieldSpec, NumberField } from '@/core/form/form';
import { si } from '@/core/units';
import { FORMS, type Form, type Match, RHO_ONE, VSWR_MAX, matchOf, rhoOf, snapRho, uncertainty } from './model';

/** Largest finite mismatch loss: the value at RHO_ONE (≈ 104 dB) */
const ML_MAX = matchOf(RHO_ONE, 1).ml;

export const ID = 'rf/vswr-return-loss';

export interface VswrState {
  /** Which form the user typed; every other one is computed (and may be ∞ in the state) */
  given: Form;
  z0: number;
  vswr: number;
  gMag: number;
  rl: number;
  ml: number;
  pRefl: number;
  pTrans: number;
  rLoad: number;
  vswrS: number;
}

const D = matchOf(0.2, 50);
export const defaults = (): VswrState => ({
  given: 'vswr',
  z0: 50,
  vswr: 1.5,
  gMag: 0.2,
  rl: D.rl,
  ml: D.ml,
  pRefl: D.pRefl,
  pTrans: D.pTrans,
  rLoad: 75,
  vswrS: 1.3,
});

const LIM: Record<Form, [number, number]> = { vswr: [1, VSWR_MAX], gMag: [0, 1], rl: [0, 300], ml: [0, ML_MAX], pRefl: [0, 100], pTrans: [0, 100], rLoad: [0, 1e20] };
const NAME: Record<Form | 'z0' | 'vswrS', string> = { vswr: 'VSWR', gMag: 'Reflection coefficient', rl: 'Return loss', ml: 'Mismatch loss', pRefl: 'Reflected power', pTrans: 'Transmitted power', rLoad: 'Load resistance', z0: 'Reference impedance', vswrS: 'Source VSWR' };

/** ◎ on a computed row makes it the input; one shown as ∞ starts from its largest finite value. */
const asInput = (key: Form, other: Form): Pick<NumberField, 'solvable' | 'solvedWhen' | 'onSolve' | 'onUnsolve' | 'digits'> => ({
  solvable: true,
  digits: 10,
  solvedWhen: (_s, root) => root.given !== key,
  // hand over to a form with a finite value (a total reflection has VSWR ∞, a perfect match RL ∞)
  onSolve: (_s, root) => (root.given = [other, 'rl', 'gMag', 'pRefl', 'vswr'].find((k) => k !== key && Number.isFinite(root[k])) ?? 'gMag'),
  onUnsolve: (_s, root) => {
    root.given = key;
    if (!Number.isFinite(root[key])) root[key] = LIM[key][1];
  },
});
const PASSIVE = 'A passive load reflects at most the power it receives: |Γ| from 0 (matched) to 1 (open, short or pure reactance).';

const fields: FieldSpec[] = [
  {
    kind: 'section',
    title: 'Load match',
    fields: [
      { kind: 'number', key: 'z0', symbol: 'Z₀', label: 'Reference impedance', unit: 'Ω', min: 1e-3, max: 1e6, limitNote: 'The reference (line) impedance is a real, positive resistance, usually 50 Ω or 75 Ω.', help: 'Only links the load resistance to the other forms.' },
      { kind: 'number', key: 'vswr', symbol: 'S', label: 'VSWR', min: 1, max: VSWR_MAX, limitNote: 'VSWR is the ratio of the largest to the smallest voltage along the line, so it is 1 (matched) or more.', help: 'Voltage standing-wave ratio V_max / V_min, written 1.5 : 1.', ...asInput('vswr', 'rl') },
      { kind: 'number', key: 'gMag', symbol: '|Γ|', label: 'Reflection coefficient', min: 0, max: 1, limitNote: PASSIVE, help: 'Magnitude of Γ = (Z_L − Z₀)/(Z_L + Z₀), the |S11| a network analyser shows (linear).', ...asInput('gMag', 'vswr') },
      { kind: 'number', key: 'rl', symbol: 'RL', label: 'Return loss', suffix: 'dB', min: 0, max: 300, limitNote: 'A passive load returns at most the power it receives, so its return loss is 0 dB or more.', help: 'Positive dB: how far the reflected wave is below the incident one. S11 in dB is −RL.', ...asInput('rl', 'vswr') },
      { kind: 'number', key: 'ml', symbol: 'ML', label: 'Mismatch loss', suffix: 'dB', min: 0, max: ML_MAX, limitNote: 'Mismatch loss is the drop in delivered power caused by the reflection, so it is 0 dB or more.', help: 'Power lost to the reflection: −10·log10(1 − |Γ|²), relative to a matched load from a matched source.', ...asInput('ml', 'vswr') },
      { kind: 'number', key: 'pRefl', symbol: 'P_r', label: 'Reflected power', suffix: '%', min: 0, max: 100, limitNote: 'The reflected share of the incident power is between 0 % and 100 %.', ...asInput('pRefl', 'vswr') },
      { kind: 'number', key: 'pTrans', symbol: 'P_t', label: 'Transmitted power', suffix: '%', min: 0, max: 100, limitNote: 'The delivered share of the incident power is between 0 % and 100 %.', help: 'Share of the incident power absorbed by the load: 1 − |Γ|².', ...asInput('pTrans', 'vswr') },
      { kind: 'number', key: 'rLoad', symbol: 'R_L', label: 'Load resistance', unit: 'Ω', min: 0, max: 1e20, limitNote: 'A passive resistance is 0 Ω (short) or more.', help: 'A purely resistive load. When calculated it shows the value above Z₀ (Z₀·VSWR); the one below Z₀ is in the results.', ...asInput('rLoad', 'vswr') },
    ],
  },
  {
    kind: 'section',
    title: 'Source mismatch',
    fields: [
      { kind: 'number', key: 'vswrS', symbol: 'S_s', label: 'Source VSWR', min: 1, max: 1e6, limitNote: 'VSWR is 1 (matched) or more.', help: 'Match of whatever drives the load (generator output, amplifier output, power-sensor input when the load is the source). 1 = matched source, no uncertainty.' },
    ],
  },
];

const KEYS: Form[] = FORMS;
const fmt = (v: number, d = 5) => (v === Infinity ? '∞' : v === -Infinity ? '−∞' : String(+v.toPrecision(d)).replace('-', '−'));
const dBt = (v: number, d = 3) => (Number.isFinite(v) ? `${(+v.toFixed(d)).toString().replace('-', '−')} dB` : v > 0 ? '∞' : '−∞');
const EQ: ErrorDetailItem[] = [PASSIVE, { eq: '|Γ| = (VSWR − 1)/(VSWR + 1) = 10^(−RL/20)' }];

function finite(k: Form | 'z0' | 'vswrS', v: unknown): number {
  if (typeof v !== 'number' || !Number.isFinite(v)) throw new InputError(`${NAME[k]} is not a number.`, [`${NAME[k]} needs a finite number, such as 1.5, 0.2 or 14.`]);
  return v;
}

/** |Γ| from the given form, with the range checks the input boxes cannot do (API values). */
export function resolve(s: VswrState): { rho: number; z0: number } {
  if (!KEYS.includes(s.given)) throw new InputError(`Unknown input form "${String(s.given)}".`, ['Type the value you have into its row (VSWR, |Γ|, return loss …); the others are then calculated.']);
  const z0 = finite('z0', s.z0);
  if (!(z0 > 0)) throw new InputError('Reference impedance must be more than 0.', ['The reflection is measured against a real, positive reference impedance, usually 50 Ω or 75 Ω.', { eq: 'Γ = (R_L − Z₀)/(R_L + Z₀)' }]);
  const x = finite(s.given, s[s.given]);
  const [lo, hi] = LIM[s.given];
  if (x < lo || x > hi) {
    const msg: Record<Form, string> = {
      vswr: `VSWR (${fmt(x)}) cannot be less than 1.`,
      gMag: `Reflection coefficient (${fmt(x)}) must be between 0 and 1.`,
      rl: `Return loss (${fmt(x)} dB) cannot be negative.`,
      ml: `Mismatch loss (${fmt(x)} dB) cannot be negative.`,
      pRefl: `Reflected power (${fmt(x)} %) must be between 0 % and 100 %.`,
      pTrans: `Transmitted power (${fmt(x)} %) must be between 0 % and 100 %.`,
      rLoad: `Load resistance (${si(x, 'Ω', 4)}) cannot be negative.`,
    };
    throw new InputError(x > hi && s.given === 'vswr' ? `VSWR (${fmt(x)}) is more than this page accepts (10¹¹).` : msg[s.given], [...EQ, 'A value outside this range would describe an active load (one that gives out power, such as an oscillating amplifier). Check the sign and the unit of the value.']);
  }
  return { rho: snapRho(rhoOf(s.given, x, z0)), z0 };
}

const valueOf = (m: Match, k: Form): number => (k === 'gMag' ? m.rho : k === 'rLoad' ? m.rHigh : m[k]);

export function compute(st: VswrState): CalcReport {
  try {
    return run(st);
  } catch (e) {
    return errorReport(ID, e);
  }
}

function run(s: VswrState): CalcReport {
  const { rho, z0 } = resolve(s);
  const m = matchOf(rho, z0);
  const vS = finite('vswrS', s.vswrS);
  if (vS < 1) throw new InputError(`Source VSWR (${fmt(vS)}) cannot be less than 1.`, ['VSWR is the ratio of the largest to the smallest voltage on the line, so it is 1 for a matched source and more otherwise.', { eq: '|Γ_s| = (VSWR_s − 1)/(VSWR_s + 1)' }]);
  const rhoS = (vS - 1) / (vS + 1);
  const u = uncertainty(rhoS, rho);
  /** the textbook form 20·log10(1 ± ρsρL) of the same limits, for comparison with app-note tables */
  const tb = (sg: 1 | -1) => { const v = 20 * Math.log10(1 + sg * rhoS * rho); return Number.isFinite(v) ? `${v >= 0 ? '+' : '−'}${Math.abs(v).toFixed(3)}` : '−∞'; };

  const report: CalcReport = { ...emptyReport(ID) };
  const item = (key: string, label: string, value: number | null, unit: string, display: string, extra: Partial<ResultItem> = {}): ResultItem => ({ key, label, value, unit, display, ...extra });
  // Computed boxes are written by `sync` (they can be ∞, which the core does not write back): no `solved` flag here.
  const shown = (k: Form) => (s.given === k ? { note: 'input' } : {});
  report.results = [
    item('vswrOut', 'VSWR', m.vswr, '', m.vswr === Infinity ? '∞ : 1' : `${fmt(m.vswr, 5)} : 1`, { primary: true, symbol: 'S', ...shown('vswr') }),
    item('rlOut', 'Return loss', m.rl, 'dB', dBt(m.rl), { primary: true, symbol: 'RL', note: rho > 0 ? `S11 = ${dBt(-m.rl)}` : 'perfect match' }),
    item('gammaOut', 'Reflection coefficient', rho, '', fmt(rho, 5), { primary: true, symbol: '|Γ|', ...shown('gMag') }),
    item('mlOut', 'Mismatch loss', m.ml, 'dB', dBt(m.ml, 4), { primary: true, symbol: 'ML', note: `${fmt(m.pTrans, 5)} % delivered` }),
    item('pReflOut', 'Reflected power', m.pRefl, '%', `${fmt(m.pRefl, 5)} %`, { group: 'Power', symbol: 'P_r/P_inc', note: '|Γ|²' }),
    item('pTransOut', 'Transmitted power', m.pTrans, '%', `${fmt(m.pTrans, 5)} %`, { group: 'Power', symbol: 'P_t/P_inc', note: '1 − |Γ|²' }),
    item('vMax', 'Voltage maximum on the line', 1 + rho, '', `${fmt(1 + rho, 5)} × |V⁺|`, { group: 'Standing wave', symbol: 'V_max' }),
    item('vMin', 'Voltage minimum on the line', 1 - rho, '', `${fmt(1 - rho, 5)} × |V⁺|`, { group: 'Standing wave', symbol: 'V_min' }),
    item('rHigh', 'Real load above Z₀', m.rHigh, 'Ω', m.rHigh === Infinity ? '∞ (open)' : si(m.rHigh, 'Ω', 6), { group: 'Resistive loads with this |Γ|', symbol: 'R_hi', note: 'Z₀ × VSWR' }),
    item('rLow', 'Real load below Z₀', m.rLow, 'Ω', m.rLow === 0 ? '0 Ω (short)' : si(m.rLow, 'Ω', 6), { group: 'Resistive loads with this |Γ|', symbol: 'R_lo', note: 'Z₀ / VSWR' }),
    item('gammaS', 'Source reflection coefficient', rhoS, '', fmt(rhoS, 5), { group: 'With the source', symbol: '|Γ_s|', note: `RL ${dBt(rhoS > 0 ? -20 * Math.log10(rhoS) : Infinity, 2)}` }),
    // with |Γ_L| = 1 no power reaches the load, so a ratio to the delivered power means nothing
    item('muUp', 'Mismatch uncertainty, high', rho >= 1 ? null : u.up, 'dB', rho >= 1 ? '— (no power reaches the load)' : `+${dBt(u.up, 3)}`, { group: 'With the source', symbol: 'M_u+', note: rho >= 1 ? undefined : `most power vs a Z₀ source · textbook 20·log(1 ± ρsρL) = ${tb(1)} / ${tb(-1)} dB` }),
    item('muDown', 'Mismatch uncertainty, low', rho >= 1 ? null : u.down, 'dB', rho >= 1 ? '—' : dBt(u.down, 3), { group: 'With the source', symbol: 'M_u−', note: rho >= 1 ? undefined : 'least power vs a Z₀ source' }),
    item('mlMin', 'Mismatch loss, best case', u.mlMin, 'dB', dBt(u.mlMin, 3), { group: 'With the source', note: 'vs available power' }),
    item('mlMax', 'Mismatch loss, worst case', u.mlMax, 'dB', dBt(u.mlMax, 3), { group: 'With the source' }),
  ];
  report.summary = `VSWR ${m.vswr === Infinity ? '∞' : fmt(m.vswr, 4)} = RL ${dBt(m.rl, 2)} = |Γ| ${fmt(rho, 4)} · ${fmt(m.pRefl, 3)} % reflected · with a source of VSWR ${fmt(vS, 3)}: ${rho >= 1 ? 'no power reaches the load' : `+${u.up.toFixed(2)}/${dBt(u.down, 2)}`}`;
  if (rho >= 1) report.warnings.push('Total reflection (|Γ| = 1): an open, a short or a pure reactance. No power reaches the load; a transmitter driving it may be damaged.');
  else if (m.vswr > 3) report.warnings.push(`VSWR ${fmt(m.vswr, 3)}: ${fmt(m.pRefl, 3)} % of the power comes back. Many transmitters fold back their output above VSWR 2–3; match the load (see the Smith Chart page).`);
  report.notes.push('Magnitudes only, real reference impedance. The phase of Γ (where the load sits on the Smith chart) is not needed for these conversions.');
  if (rhoS > 0) report.notes.push('The mismatch uncertainty assumes nothing is known about the phases of the source and load reflections, as on a power meter reading.');
  report.details = { ...m, rhoS, ...u };
  report.graphs = [rlGraph(m.vswr), muGraph(rhoS, m.vswr)];
  report.tables = [refTable()];
  return report;
}

const VS = Array.from({ length: 151 }, (_, k) => 10 ** ((2 * k) / 150)); // 1 … 100

function rlGraph(vswr: number): GraphSpec {
  const ms = VS.map((v) => matchOf((v - 1) / (v + 1), 50));
  const on = Number.isFinite(vswr) && vswr <= 100 && vswr > 1;
  return {
    id: 'rl',
    title: 'Return loss and mismatch loss vs VSWR',
    x: { label: 'VSWR', unit: '', log: true },
    y: [{ id: 'rl', label: 'Return loss', unit: 'dB', min: 0, max: 40 }, { id: 'ml', label: 'Mismatch loss', unit: 'dB', side: 'right', min: 0 }],
    series: [
      { label: 'Return loss', x: VS, y: ms.map((m) => Math.min(m.rl, 40)), axis: 'rl', color: '#1f4e5f', width: 2 },
      { label: 'Mismatch loss', x: VS, y: ms.map((m) => m.ml), axis: 'ml', color: '#c47b17', width: 2 },
    ],
    hlines: [{ value: 9.54, label: 'VSWR 2', axis: 'rl', color: '#9a8f7a', dash: [3, 3] }],
    vlines: on ? [{ value: vswr, label: `${+vswr.toPrecision(3)} : 1`, color: '#4f8a8b' }] : [],
    markers: on ? [{ x: vswr, y: -20 * Math.log10((vswr - 1) / (vswr + 1)), axis: 'rl', color: '#1f4e5f' }] : [],
  };
}

function muGraph(rhoS: number, vswr: number): GraphSpec {
  const us = VS.map((v) => uncertainty(rhoS, (v - 1) / (v + 1)));
  const on = Number.isFinite(vswr) && vswr <= 100;
  const u = on ? uncertainty(rhoS, (vswr - 1) / (vswr + 1)) : null;
  return {
    id: 'mu',
    title: 'Mismatch uncertainty vs load VSWR',
    subtitle: `source VSWR ${+((1 + rhoS) / (1 - rhoS || 1)).toPrecision(3)}`,
    x: { label: 'Load VSWR', unit: '', log: true },
    y: [{ id: 'u', label: 'Power vs Z₀ source', unit: 'dB' }],
    series: [
      { label: 'Highest', x: VS, y: us.map((x) => Math.min(x.up, 20)), axis: 'u', color: '#8b1e1e', width: 2 },
      { label: 'Lowest', x: VS, y: us.map((x) => x.down), axis: 'u', color: '#1f4e5f', width: 2 },
    ],
    vlines: on ? [{ value: vswr, label: `${+vswr.toPrecision(3)} : 1`, color: '#4f8a8b' }] : [],
    markers: u ? [{ x: vswr, y: Math.min(u.up, 20), axis: 'u', color: '#8b1e1e' }, { x: vswr, y: u.down, axis: 'u', color: '#1f4e5f' }] : [],
  };
}

function refTable(): TableSpec {
  const vs = [1.05, 1.1, 1.2, 1.25, 1.5, 1.75, 2, 2.5, 3, 5, 10];
  const ms = vs.map((v) => matchOf((v - 1) / (v + 1), 50));
  return {
    id: 'reference',
    title: 'Reference values',
    columns: [
      { key: 'vswr', label: 'VSWR', align: 'left' },
      { key: 'gamma', label: '|Γ|' },
      { key: 'rl', label: 'RL (dB)' },
      { key: 'ml', label: 'ML (dB)' },
      { key: 'refl', label: 'Reflected' },
      { key: 'rhi', label: 'R in 50 Ω' },
    ],
    rows: ms.map((m, k) => ({ vswr: vs[k], gamma: m.rho, rl: m.rl, ml: m.ml, refl: m.pRefl, rhi: m.rHigh })),
    display: ms.map((m, k) => ({ vswr: `${vs[k]} : 1`, gamma: m.rho.toFixed(4), rl: m.rl.toFixed(2), ml: m.ml.toFixed(3), refl: `${m.pRefl.toFixed(2)} %`, rhi: `${+m.rLow.toPrecision(4)} / ${+m.rHigh.toPrecision(4)} Ω` })),
  };
}

/** Write every computed form into its box (∞ shows as ∞ in a computed box); keep the input untouched. */
function sync(s: VswrState): void {
  // An input that is ∞ (an API call naming a form the page shows as ∞) hands over like the ◎ click does.
  if (KEYS.includes(s.given) && typeof s[s.given] === 'number' && !Number.isFinite(s[s.given])) s.given = (['rl', 'gMag', 'pRefl', 'vswr'] as Form[]).find((k) => k !== s.given && Number.isFinite(s[k])) ?? s.given;
  let r: { rho: number; z0: number };
  try {
    r = resolve(s);
  } catch {
    return;
  }
  const m = matchOf(r.rho, r.z0);
  for (const k of KEYS) if (k !== s.given) (s as any)[k] = valueOf(m, k);
  // within the rounding margin of RHO_ONE the VSWR can exceed its limit by < 10⁻⁴: show the limit
  if (s.given !== 'vswr' && Number.isFinite(s.vswr) && s.vswr > VSWR_MAX) s.vswr = VSWR_MAX;
  if (s.given !== 'rLoad' && Number.isFinite(s.rLoad) && s.rLoad > r.z0 * VSWR_MAX) s.rLoad = r.z0 * VSWR_MAX;
}

export const def: CalcDef<VswrState> = {
  id: ID,
  version: '0.1.0',
  method: '|Γ| = (VSWR − 1)/(VSWR + 1), RL = −20·log|Γ|, ML = −10·log(1 − |Γ|²), R = Z₀·VSWR or Z₀/VSWR (Pozar, Microwave Engineering 4th ed. §2.3); mismatch uncertainty 1/(1 ± |Γ_s||Γ_L|)² with unknown phases (Pozar §2.6; Agilent AN 1449-3).',
  fields,
  defaults,
  load: (raw) => {
    const d = defaults();
    if (!raw || typeof raw !== 'object') return d;
    const s = { ...d, ...(raw as object) } as VswrState;
    if (!KEYS.includes(s.given)) s.given = 'vswr';
    // computed forms may be ∞ (saved as null): only the input and the other inputs need a finite value
    for (const k of ['z0', 'vswrS', s.given] as (keyof VswrState)[]) {
      if (typeof s[k] !== 'number' || !Number.isFinite(s[k] as number)) (s as any)[k] = d[k];
    }
    for (const k of KEYS) if (typeof s[k] !== 'number') (s as any)[k] = d[k];
    return s;
  },
  sync,
  compute,
  controls: {
    given: (raw) => {
      if (!KEYS.includes(raw as Form)) throw new Error(`given must be one of ${KEYS.join(', ')}`);
      return raw;
    },
  },
  examples: [
    { id: 'default', label: 'VSWR 1.5 load, source VSWR 1.3', state: defaults() },
    { id: 'rl14', label: 'Return loss 14 dB → VSWR 1.5, 4 % reflected', state: { given: 'rl', rl: 14, z0: 50, vswrS: 1.3 } },
    { id: 'r75', label: '75 Ω load on a 50 Ω line', state: { given: 'rLoad', rLoad: 75, z0: 50, vswrS: 1 } },
    { id: 'power-meter', label: 'Power sensor VSWR 1.15 on a source of VSWR 2', state: { given: 'vswr', vswr: 1.15, z0: 50, vswrS: 2 } },
    { id: 'antenna', label: 'Antenna spec |S11| < −10 dB', state: { given: 'rl', rl: 10, z0: 50, vswrS: 1.5 } },
    { id: 'open', label: 'Open line: total reflection', state: { given: 'gMag', gMag: 1, z0: 50, vswrS: 1.5 } },
  ],
};
