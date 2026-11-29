/** Wavelength / frequency — calculator definition (inputs, report). DOM-free. */

import { DIELECTRICS } from '@/calculators/coax-impedance/def';
import type { CalcDef, CalcReport, ErrorDetailItem, GraphSpec, ResultItem, TableSpec } from '@/core/calc/types';
import { InputError, emptyReport, errorReport } from '@/core/calc/types';
import type { FieldSpec, NumberField } from '@/core/form/form';
import { si } from '@/core/units';
import { C0, type FreqForm, type LenForm, lineOf, vfOf, wave } from './model';

export const ID = 'rf/wavelength-frequency';

export interface WaveState {
  givenF: FreqForm;
  f: number;
  fUnit: string;
  period: number;
  periodUnit: string;
  lambda: number;
  lambdaUnit: string;
  lambda0: number;
  lambda0Unit: string;
  /** Medium preset name (a key of PRESETS) */
  preset: string;
  mediumBy: 'eps' | 'vf';
  er: number;
  mur: number;
  vf: number;
  givenLen: LenForm;
  len: number;
  lenUnit: string;
  deg: number;
  turns: number;
  delay: number;
  delayUnit: string;
}

/** Vacuum plus the coax dielectric presets of the coax page (Pozar's dielectric table; foams εr = 1/VF²). */
export const PRESETS: Record<string, { er: number } | null> = {
  'Vacuum (εr = 1)': { er: 1 },
  ...Object.fromEntries(Object.entries(DIELECTRICS).filter(([k]) => k !== 'Custom').map(([k, v]) => [k, v ? { er: v.er } : null])),
  Custom: null,
};

export const defaults = (): WaveState => ({
  givenF: 'f',
  f: 2.45e9,
  fUnit: 'GHz',
  period: 1 / 2.45e9,
  periodUnit: 'ps',
  lambda: (C0 / Math.sqrt(2.08)) / 2.45e9,
  lambdaUnit: 'mm',
  lambda0: C0 / 2.45e9,
  lambda0Unit: 'mm',
  preset: 'PTFE (VF 0.69)',
  mediumBy: 'eps',
  er: 2.08,
  mur: 1,
  vf: 1 / Math.sqrt(2.08),
  givenLen: 'len',
  len: 0.1,
  lenUnit: 'mm',
  deg: (360 * 0.1) / ((C0 / Math.sqrt(2.08)) / 2.45e9),
  turns: 0.1 / ((C0 / Math.sqrt(2.08)) / 2.45e9),
  delay: 0.1 / (C0 / Math.sqrt(2.08)),
  delayUnit: 'ps',
});

const F_MIN = 1;
const F_MAX = 1e13;
const U_F: Record<string, number> = { GHz: 1e9, MHz: 1e6, kHz: 1e3, Hz: 1, THz: 1e12 };
const U_T: Record<string, number> = { ns: 1e-9, ps: 1e-12, 'µs': 1e-6, ms: 1e-3, s: 1, fs: 1e-15 };
const U_L: Record<string, number> = { mm: 1e-3, m: 1, cm: 1e-2, km: 1e3, 'µm': 1e-6, nm: 1e-9, in: 0.0254, ft: 0.3048, mil: 25.4e-6, Mm: 1e6 };
/** Wavelengths: no mil (a solved wavelength in mil is rarely readable; the core keeps imperial units as chosen). */
const U_WL: Record<string, number> = Object.fromEntries(Object.entries(U_L).filter(([k]) => k !== 'mil'));

const asInput = (givenKey: 'givenF' | 'givenLen', key: string, other: string): Pick<NumberField, 'solvable' | 'solvedWhen' | 'onSolve' | 'onUnsolve' | 'digits'> => ({
  solvable: true,
  digits: 10,
  solvedWhen: (_s, root) => root[givenKey] !== key,
  onSolve: (_s, root) => (root[givenKey] = other),
  onUnsolve: (_s, root) => (root[givenKey] = key),
});
const RANGE_NOTE = 'The page covers 1 Hz to 10 THz; the other limits follow from that range and the medium.';

const fields: FieldSpec[] = [
  {
    kind: 'section',
    title: 'Medium',
    fields: [
      {
        kind: 'select', key: 'preset', label: 'Medium',
        options: Object.keys(PRESETS),
        apply: (v, s) => {
          const p = PRESETS[v as string];
          if (p) {
            s.mediumBy = 'eps';
            s.er = p.er;
            s.mur = 1;
          }
        },
        help: 'Fills εr (µr = 1). Solid dielectrics: Pozar’s table at 10 GHz; foamed PE: εr = 1/VF² from typical cable data. Typing εr, µr or a velocity factor switches to Custom.',
      },
      { kind: 'select', key: 'mediumBy', label: 'Given as', options: [{ value: 'eps', label: 'Permittivity εr and µr' }, { value: 'vf', label: 'Velocity factor' }] },
      { kind: 'number', key: 'er', symbol: 'εr', label: 'Relative permittivity', min: 1, max: 1e4, visible: (s) => s.mediumBy === 'eps', limitNote: 'Vacuum has εr = 1 and every ordinary material more; 10 000 covers ferroelectric ceramics.', help: 'For a PCB trace use the effective permittivity of the line (microstrip: between 1 and εr), not the laminate value.' },
      { kind: 'number', key: 'mur', symbol: 'µr', label: 'Relative permeability', min: 1, max: 1e4, visible: (s) => s.mediumBy === 'eps', limitNote: 'Non-magnetic materials have µr = 1; ferrites reach a few thousand at low frequency.', help: '1 for every non-magnetic material (dielectrics, air, copper surroundings).' },
      { kind: 'number', key: 'vf', symbol: 'VF', label: 'Velocity factor', min: 1e-4, max: 1, visible: (s) => s.mediumBy === 'vf', limitNote: 'A wave in a passive medium travels at most at the speed of light (VF = 1); 0.0001 matches the largest εr × µr the page accepts (10⁸).', help: 'v / c from a cable data sheet: 0.66 solid PE, 0.69–0.70 PTFE, 0.80–0.88 foam.' },
    ],
  },
  {
    kind: 'section',
    title: 'Frequency',
    fields: [
      { kind: 'number', key: 'f', symbol: 'f', label: 'Frequency', units: U_F, unitKey: 'fUnit', min: F_MIN, max: F_MAX, limitNote: RANGE_NOTE, ...asInput('givenF', 'f', 'lambda') },
      { kind: 'number', key: 'period', symbol: 'T', label: 'Period', units: U_T, unitKey: 'periodUnit', unitFamily: 'none', min: 1 / F_MAX, max: 1 / F_MIN, limitNote: RANGE_NOTE, ...asInput('givenF', 'period', 'f') },
      { kind: 'number', key: 'lambda', symbol: 'λ', label: 'Wavelength in medium', units: U_WL, unitKey: 'lambdaUnit', unitFamily: 'none', min: 1e-10, max: C0 / F_MIN, limitNote: RANGE_NOTE, help: 'λ = v / f in the medium above.', ...asInput('givenF', 'lambda', 'f') },
      { kind: 'number', key: 'lambda0', symbol: 'λ₀', label: 'Free-space wavelength', units: U_WL, unitKey: 'lambda0Unit', unitFamily: 'none', min: C0 / F_MAX, max: C0 / F_MIN, limitNote: RANGE_NOTE, help: 'λ₀ = c / f in vacuum.', ...asInput('givenF', 'lambda0', 'f') },
    ],
  },
  {
    kind: 'section',
    title: 'Line length',
    fields: [
      { kind: 'number', key: 'len', symbol: 'ℓ', label: 'Physical length', units: U_L, unitKey: 'lenUnit', unitFamily: 'none', min: 0, max: 1e8, limitNote: 'A length cannot be negative; 100 000 km covers any cable or path.', help: 'Length of a cable, trace or path in the medium.', ...asInput('givenLen', 'len', 'deg') },
      { kind: 'number', key: 'deg', symbol: 'θ', label: 'Electrical length', suffix: '°', min: 0, max: 1e25, limitNote: 'An electrical length is 0° or more (360° per wavelength).', help: 'Phase shift along the line, 360° per wavelength (90° = a quarter-wave line).', ...asInput('givenLen', 'deg', 'len') },
      { kind: 'number', key: 'turns', symbol: 'ℓ/λ', label: 'Length in wavelengths', min: 0, max: 1e23, limitNote: 'A length in wavelengths is 0 or more.', help: '0.25 = λ/4, 0.5 = λ/2.', ...asInput('givenLen', 'turns', 'len') },
      { kind: 'number', key: 'delay', symbol: 'τ', label: 'Time delay', units: U_T, unitKey: 'delayUnit', unitFamily: 'none', min: 0, max: 1e4, limitNote: 'A delay is 0 s or more.', help: 'Propagation delay ℓ / v.', ...asInput('givenLen', 'delay', 'len') },
    ],
  },
];

const FREQ_KEYS: FreqForm[] = ['f', 'period', 'lambda', 'lambda0'];
const LEN_KEYS: LenForm[] = ['len', 'deg', 'turns', 'delay'];
const NAME: Record<string, string> = { f: 'Frequency', period: 'Period', lambda: 'Wavelength in medium', lambda0: 'Free-space wavelength', er: 'Relative permittivity', mur: 'Relative permeability', vf: 'Velocity factor', len: 'Physical length', deg: 'Electrical length', turns: 'Length in wavelengths', delay: 'Time delay' };
const WAVE_EQ: ErrorDetailItem[] = [
  'Frequency, period and wavelength describe the same wave: the wave travels one wavelength in one period, at the speed of light divided by √(εr µr) in the medium.',
  { eq: 'λ = v / f = c / (f × √(εr × µr)),  T = 1 / f' },
];

function finite(k: string, v: unknown): number {
  if (typeof v !== 'number' || !Number.isFinite(v)) throw new InputError(`${NAME[k]} is not a number.`, [`${NAME[k]} needs a finite number, such as 2.45G, 100m or 2.1.`]);
  return v;
}

export function compute(st: WaveState): CalcReport {
  try {
    return run(st);
  } catch (e) {
    return errorReport(ID, e);
  }
}

const n = (v: number, d = 5) => String(+v.toPrecision(d)).replace('-', '−');
const SUP: Record<string, string> = { '-': '⁻', '+': '', 0: '⁰', 1: '¹', 2: '²', 3: '³', 4: '⁴', 5: '⁵', 6: '⁶', 7: '⁷', 8: '⁸', 9: '⁹' };
/** 5.774×10¹⁷ m rather than 5.774e+5 Tm */
export const sci = (v: number, d = 4) => {
  const [m, e] = v.toExponential(d - 1).split('e');
  return `${+m}×10${[...e].map((c) => SUP[c] ?? c).join('')}`;
};
export const fmtLen = (m: number, d = 5) => (m >= 1e3 && m < 1e9 ? `${+(m / 1e3).toPrecision(d)} km` : m >= 1e9 ? `${sci(m, d)} m` : si(m, 'm', d));

function run(s: WaveState): CalcReport {
  if (!FREQ_KEYS.includes(s.givenF)) throw new InputError(`Unknown frequency form "${String(s.givenF)}".`, ['Type the frequency, period or a wavelength into its row; the others are then calculated.']);
  if (!LEN_KEYS.includes(s.givenLen)) throw new InputError(`Unknown length form "${String(s.givenLen)}".`, ['Type the physical length, electrical length, wavelengths or delay into its row.']);
  let vf: number;
  if (s.mediumBy === 'vf') {
    vf = finite('vf', s.vf);
    if (!(vf > 0 && vf <= 1)) throw new InputError(`Velocity factor (${n(vf)}) must be more than 0 and at most 1.`, ['The velocity factor is the speed of the wave in the medium divided by the speed of light in vacuum. Nothing passive is faster than light, so it is at most 1; solid PE coax is 0.66, PTFE 0.69, foam 0.8–0.88.']);
  } else {
    const er = finite('er', s.er);
    const mur = finite('mur', s.mur);
    if (er < 1) throw new InputError(`Relative permittivity (${n(er)}) cannot be less than 1.`, ['Vacuum has εr = 1 and every ordinary material more (2.1 for PTFE, 4.3 for FR-4). A value below 1 would make the wave faster than light.']);
    if (mur < 1) throw new InputError(`Relative permeability (${n(mur)}) cannot be less than 1.`, ['Non-magnetic materials have µr = 1 and magnetic ones more. This page does not model diamagnetic or metamaterial media.']);
    vf = vfOf(er, mur);
  }
  const x = finite(s.givenF, s[s.givenF]);
  if (!(x > 0)) throw new InputError(`${NAME[s.givenF]} must be more than 0.`, [...WAVE_EQ, 'A frequency of 0 is DC, which has no wavelength. Enter a positive value.']);
  const w = wave(s.givenF, x, vf);
  if (!(w.f >= F_MIN * (1 - 1e-9) && w.f <= F_MAX * (1 + 1e-9)))
    throw new InputError(`The frequency (${w.f.toExponential(3)} Hz) is outside the range this page covers (1 Hz to 10 THz).`, [...WAVE_EQ, `The ${NAME[s.givenF].toLowerCase()} you typed${s.givenF === 'lambda' ? ` in this medium (VF ${n(vf, 4)})` : ''} corresponds to ${w.f.toExponential(3)} Hz.`, 'To fix it, check the value and its unit (a slip of a few decades is the usual cause).']);
  const y = finite(s.givenLen, s[s.givenLen]);
  if (y < 0) throw new InputError(`${NAME[s.givenLen]} cannot be negative.`, ['A line has a length of 0 or more; the electrical length and the delay grow with it.', { eq: 'θ = 360° × ℓ / λ,  τ = ℓ / v' }]);
  const L = lineOf(s.givenLen, y, w);
  if (L.len > 1e8 * (1 + 1e-9))
    throw new InputError(`The line would be ${fmtLen(L.len, 4)} long, more than this page accepts (100 000 km).`, ['The physical length is the electrical length times the wavelength (or the delay times the velocity).', { eq: 'ℓ = θ / 360° × λ = τ × v' }, 'To fix it, check the electrical length or the delay you typed and its unit.']);

  const er_eff = 1 / (vf * vf);
  const report: CalcReport = { ...emptyReport(ID) };
  const item = (key: string, label: string, value: number | null, unit: string, display: string, extra: Partial<ResultItem> = {}): ResultItem => ({ key, label, value, unit, display, ...extra });
  const wrapped = L.deg % 360;
  report.results = [
    item('lambda', 'Wavelength in medium', w.lambda, 'm', fmtLen(w.lambda, 6), { primary: true, symbol: 'λ', solved: s.givenF !== 'lambda', note: `VF ${n(vf, 4)}` }),
    item('lambda0', 'Free-space wavelength', w.lambda0, 'm', fmtLen(w.lambda0, 6), { primary: true, symbol: 'λ₀', solved: s.givenF !== 'lambda0' }),
    item('quarter', 'Quarter wave in medium', w.lambda / 4, 'm', fmtLen(w.lambda / 4, 5), { primary: true, symbol: 'λ/4', note: `λ/2 ${fmtLen(w.lambda / 2, 5)}` }),
    item('degOut', 'Electrical length', L.deg, '°', `${n(L.deg, 6)}°`, { primary: true, symbol: 'θ', note: `${fmtLen(L.len, 4)} · τ ${si(L.delay, 's', 4)}` }),
    item('f', 'Frequency', w.f, 'Hz', si(w.f, 'Hz', 8), { group: 'Wave', symbol: 'f', solved: s.givenF !== 'f' }),
    item('period', 'Period', w.period, 's', si(w.period, 's', 6), { group: 'Wave', symbol: 'T', solved: s.givenF !== 'period' }),
    item('omega', 'Angular frequency', w.omega, 'rad/s', `${n(w.omega, 6)} rad/s`, { group: 'Wave', symbol: 'ω' }),
    item('v', 'Phase velocity', w.v, 'm/s', `${n(w.v, 7)} m/s`, { group: 'Wave', symbol: 'v', note: `${n(vf * 100, 4)} % of c` }),
    item('k', 'Wavenumber in medium', w.k, 'rad/m', `${n(w.k, 6)} rad/m`, { group: 'Wave', symbol: 'k = β', note: `${n((w.k * 180) / Math.PI, 5)} °/m` }),
    item('k0', 'Free-space wavenumber', w.k0, 'rad/m', `${n(w.k0, 6)} rad/m`, { group: 'Wave', symbol: 'k₀' }),
    item('erEff', 'Effective εr µr', er_eff, '', n(er_eff, 6), { group: 'Wave', note: '1/VF²' }),
    item('half', 'Half wave in medium', w.lambda / 2, 'm', fmtLen(w.lambda / 2, 6), { group: 'Resonant lengths', symbol: 'λ/2' }),
    item('quarterM', 'Quarter wave in medium', w.lambda / 4, 'm', fmtLen(w.lambda / 4, 6), { group: 'Resonant lengths', symbol: 'λ/4' }),
    item('half0', 'Half wave in free space', w.lambda0 / 2, 'm', fmtLen(w.lambda0 / 2, 6), { group: 'Resonant lengths', symbol: 'λ₀/2', note: 'before any end-effect shortening' }),
    item('quarter0', 'Quarter wave in free space', w.lambda0 / 4, 'm', fmtLen(w.lambda0 / 4, 6), { group: 'Resonant lengths', symbol: 'λ₀/4' }),
    item('len', 'Physical length', L.len, 'm', fmtLen(L.len, 6), { group: 'Line', symbol: 'ℓ', solved: s.givenLen !== 'len' }),
    item('deg', 'Electrical length', L.deg, '°', `${n(L.deg, 8)}°`, { group: 'Line', symbol: 'θ', solved: s.givenLen !== 'deg' }),
    item('turns', 'Length in wavelengths', L.turns, '', `${n(L.turns, 8)} λ`, { group: 'Line', symbol: 'ℓ/λ', solved: s.givenLen !== 'turns' }),
    item('delay', 'Time delay', L.delay, 's', si(L.delay, 's', 6), { group: 'Line', symbol: 'τ', solved: s.givenLen !== 'delay' }),
    item('degWrapped', 'Phase modulo 360°', wrapped, '°', `${n(wrapped, 6)}°`, { group: 'Line', note: L.deg >= 360 ? `after ${Math.floor(L.deg / 360)} whole wavelengths` : 'under one wavelength' }),
  ];
  report.summary = `${si(w.f, 'Hz', 5)} → λ ${fmtLen(w.lambda, 4)} in the medium (VF ${n(vf, 3)}), λ₀ ${fmtLen(w.lambda0, 4)} · ${fmtLen(L.len, 4)} = ${n(L.deg, 4)}°`;
  if (w.f > 3e11) report.warnings.push('Above 300 GHz most dielectrics are dispersive and lossy: their εr differs from the low-frequency value. Use the permittivity measured at this frequency.');
  report.notes.push('The medium is lossless, unbounded and uniform (a TEM wave). On a microstrip use its effective permittivity; in a waveguide the guide wavelength is longer than λ.');
  if (s.mediumBy === 'eps' && s.mur !== 1) report.notes.push('With µr > 1 the wave impedance also changes (η = 377 Ω × √(µr/εr)); only the velocity is used here.');
  report.details = { ...w, ...L, vf };
  report.graphs = [lambdaGraph(w.f, vf), thetaGraph(w.f, L.len, w.v)];
  report.tables = [refTable(vf)];
  return report;
}

function logspace(a: number, b: number, n: number): number[] {
  return Array.from({ length: n }, (_, k) => a * (b / a) ** (k / (n - 1)));
}

function lambdaGraph(f: number, vf: number): GraphSpec {
  const fs = logspace(Math.max(F_MIN, f / 100), Math.min(F_MAX, f * 100), 121);
  return {
    id: 'lambda',
    title: 'Wavelength vs frequency',
    x: { label: 'Frequency', unit: 'Hz', log: true },
    y: [{ id: 'l', label: 'Wavelength', unit: 'm', log: true }],
    series: [
      { label: 'Free space λ₀', x: fs, y: fs.map((x) => C0 / x), axis: 'l', color: '#9a8f7a', width: 1.6, dash: [5, 4] },
      ...(vf < 1 ? [{ label: `In medium λ (VF ${+vf.toPrecision(3)})`, x: fs, y: fs.map((x) => (vf * C0) / x), axis: 'l', color: '#1f4e5f', width: 2 }] : []),
      { label: 'λ/4 in medium', x: fs, y: fs.map((x) => (vf * C0) / x / 4), axis: 'l', color: '#c47b17', width: 1.6 },
    ],
    vlines: [{ value: f, label: `f ${si(f, 'Hz', 4)}`, color: '#4f8a8b' }],
    markers: [{ x: f, y: (vf * C0) / f, axis: 'l', color: '#1f4e5f' }],
  };
}

function thetaGraph(f: number, len: number, v: number): GraphSpec {
  const fs = Array.from({ length: 121 }, (_, k) => (2 * f * k) / 120);
  const deg = (x: number) => (360 * x * len) / v;
  return {
    id: 'theta',
    title: 'Electrical length vs frequency',
    subtitle: `ℓ = ${fmtLen(len, 4)}`,
    x: { label: 'Frequency', unit: 'Hz' },
    y: [{ id: 'd', label: 'Electrical length', unit: '°' }],
    series: [{ label: 'θ = 360° · f · τ', x: fs, y: fs.map(deg), axis: 'd', color: '#1f4e5f', width: 2 }],
    hlines: deg(2 * f) >= 90 ? [{ value: 90, label: '90° (λ/4)', axis: 'd', color: '#9a8f7a', dash: [3, 3] }] : [],
    vlines: [{ value: f, label: `f ${si(f, 'Hz', 4)}`, color: '#4f8a8b' }],
    markers: [{ x: f, y: deg(f), axis: 'd', color: '#1f4e5f' }],
  };
}

function refTable(vf: number): TableSpec {
  const rows: Record<string, number>[] = [];
  const display: Record<string, string>[] = [];
  for (const f of [1e6, 10e6, 30e6, 100e6, 300e6, 1e9, 3e9, 10e9, 30e9, 100e9]) {
    const w = wave('f', f, vf);
    rows.push({ f, lambda0: w.lambda0, lambda: w.lambda, half: w.lambda / 2, quarter: w.lambda / 4, k: w.k });
    display.push({ f: si(f, 'Hz'), lambda0: fmtLen(w.lambda0, 4), lambda: fmtLen(w.lambda, 4), half: fmtLen(w.lambda / 2, 4), quarter: fmtLen(w.lambda / 4, 4), k: `${n(w.k, 4)} rad/m` });
  }
  return {
    id: 'reference',
    title: `Wavelengths in this medium (VF ${+vf.toPrecision(4)})`,
    columns: [
      { key: 'f', label: 'f', align: 'left' },
      { key: 'lambda0', label: 'λ₀' },
      { key: 'lambda', label: 'λ' },
      { key: 'half', label: 'λ/2' },
      { key: 'quarter', label: 'λ/4' },
      { key: 'k', label: 'k' },
    ],
    rows,
    display,
  };
}

/** Preset back to Custom when εr, µr or the velocity factor no longer match it; keep εr and VF consistent. */
function sync(s: WaveState): void {
  const p = PRESETS[s.preset];
  const erMu = s.mediumBy === 'vf' ? 1 / (s.vf * s.vf) : s.er * s.mur;
  if (s.preset !== 'Custom' && (!p || !(Math.abs(erMu - p.er) <= 1e-9 * p.er) || (s.mediumBy === 'eps' && s.mur !== 1))) s.preset = 'Custom';
  // Show the medium in the other form too (the hidden fields), so switching "Given as" keeps the velocity. εr and µr
  // are only rewritten when the velocity factor really changed: switching the form alone leaves them as typed.
  if (s.mediumBy === 'eps' && s.er >= 1 && s.mur >= 1) s.vf = vfOf(s.er, s.mur);
  else if (s.mediumBy === 'vf' && s.vf > 0 && s.vf <= 1 && !(s.er >= 1 && s.mur >= 1 && Math.abs(vfOf(s.er, s.mur) - s.vf) <= 1e-12 * s.vf)) {
    const em = 1 / (s.vf * s.vf);
    // stay inside both fields' limits: εr up to 10⁴, the rest into µr
    s.er = Math.min(em, 1e4);
    s.mur = em / s.er;
  }
}

export const def: CalcDef<WaveState> = {
  id: ID,
  version: '0.1.0',
  method: 'Plane wave in a lossless uniform medium: v = c/√(εr µr), λ = v/f, k = 2π/λ, θ = 360°·ℓ/λ, τ = ℓ/v (Pozar, Microwave Engineering 4th ed. §1.4, §2.1); c = 299 792 458 m/s (BIPM SI Brochure).',
  fields,
  defaults,
  load: (raw) => {
    const d = defaults();
    if (!raw || typeof raw !== 'object') return d;
    const s = { ...d, ...(raw as object) } as WaveState;
    if (!FREQ_KEYS.includes(s.givenF)) s.givenF = 'f';
    if (!LEN_KEYS.includes(s.givenLen)) s.givenLen = 'len';
    if (!['eps', 'vf'].includes(s.mediumBy)) s.mediumBy = 'eps';
    if (!(s.preset in PRESETS)) s.preset = 'Custom';
    for (const k of Object.keys(d) as (keyof WaveState)[]) {
      if (typeof d[k] === 'number' && (typeof s[k] !== 'number' || !Number.isFinite(s[k] as number))) (s as any)[k] = d[k];
    }
    return s;
  },
  sync,
  compute,
  controls: {
    givenF: (raw) => {
      if (!FREQ_KEYS.includes(raw as FreqForm)) throw new Error(`givenF must be one of ${FREQ_KEYS.join(', ')}`);
      return raw;
    },
    givenLen: (raw) => {
      if (!LEN_KEYS.includes(raw as LenForm)) throw new Error(`givenLen must be one of ${LEN_KEYS.join(', ')}`);
      return raw;
    },
  },
  examples: [
    { id: 'default', label: '2.45 GHz in PTFE coax, 100 mm of cable', state: defaults() },
    { id: 'gps-stub', label: 'GPS L1 quarter-wave stub in PTFE (εr 2.1)', state: { givenF: 'f', f: 1575.42e6, fUnit: 'MHz', preset: 'Custom', mediumBy: 'eps', er: 2.1, mur: 1, givenLen: 'deg', deg: 90, lenUnit: 'mm' } },
    { id: 'fm-dipole', label: '100 MHz FM: half-wave in free space', state: { givenF: 'f', f: 100e6, fUnit: 'MHz', preset: 'Vacuum (εr = 1)', mediumBy: 'eps', er: 1, mur: 1, givenLen: 'turns', turns: 0.5, lenUnit: 'm', lambdaUnit: 'm', lambda0Unit: 'm' } },
    { id: 'coax-delay', label: 'RG-58 (VF 0.66): 1 ns of delay is how long?', state: { givenF: 'f', f: 1e9, fUnit: 'GHz', preset: 'Custom', mediumBy: 'vf', vf: 0.66, givenLen: 'delay', delay: 1e-9, delayUnit: 'ns', lenUnit: 'mm' } },
    { id: 'from-lambda', label: '12.5 cm wavelength in air → frequency', state: { givenF: 'lambda0', lambda0: 0.125, lambda0Unit: 'cm', preset: 'Vacuum (εr = 1)', mediumBy: 'eps', er: 1, mur: 1, givenLen: 'len', len: 0.125, lenUnit: 'cm' } },
  ],
};
