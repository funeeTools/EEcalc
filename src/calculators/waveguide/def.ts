/** Waveguide (rectangular or circular) — calculator definition: inputs, solve-for, report. DOM-free. */

import { type CalcDef, type CalcReport, type ErrorDetailItem, type GraphSpec, type ResultItem, type TableSpec, InputError, errorReport, failReport } from '@/core/calc/types';
import type { FieldSpec } from '@/core/form/form';
import { si } from '@/core/units';
import { U_COND, U_LEN } from '@/core/unitsets';
import {
  C0,
  type Mode,
  type ModeCount,
  type ModeInfo,
  type ModeType,
  NP_DB,
  type Propagation,
  type Shape,
  circCondLoss,
  circModeCount,
  dielLoss,
  fForLg,
  fcFromKc,
  kcForLg,
  kcFromFc,
  lowestModes,
  modeInfo,
  modeName,
  propagate,
  rectAForKc,
  rectCondLoss,
  rectModeCount,
  surface,
  te10Power,
} from './model';

export const ID = 'rf/waveguide';
const IN = 0.0254;

/**
 * Standard rectangular sizes: inside a × b in inches and the recommended TE10 band in GHz (EIA RS-261-B /
 * IEC 60153-2, also Pozar App. I). The broad wall in hundredths of an inch is the WR number.
 */
export const WR: Record<string, { a: number; b: number; lo: number; hi: number; band?: string } | null> = {
  Custom: null,
  'WR-650': { a: 6.5, b: 3.25, lo: 1.12, hi: 1.7, band: 'L' },
  'WR-430': { a: 4.3, b: 2.15, lo: 1.7, hi: 2.6 },
  'WR-340': { a: 3.4, b: 1.7, lo: 2.2, hi: 3.3 },
  'WR-284': { a: 2.84, b: 1.34, lo: 2.6, hi: 3.95, band: 'S' },
  'WR-229': { a: 2.29, b: 1.145, lo: 3.3, hi: 4.9 },
  'WR-187': { a: 1.872, b: 0.872, lo: 3.95, hi: 5.85, band: 'C' },
  'WR-159': { a: 1.59, b: 0.795, lo: 4.9, hi: 7.05 },
  'WR-137': { a: 1.372, b: 0.622, lo: 5.85, hi: 8.2 },
  'WR-112': { a: 1.122, b: 0.497, lo: 7.05, hi: 10 },
  'WR-90': { a: 0.9, b: 0.4, lo: 8.2, hi: 12.4, band: 'X' },
  'WR-75': { a: 0.75, b: 0.375, lo: 10, hi: 15 },
  'WR-62': { a: 0.622, b: 0.311, lo: 12.4, hi: 18, band: 'Ku' },
  'WR-51': { a: 0.51, b: 0.255, lo: 15, hi: 22 },
  'WR-42': { a: 0.42, b: 0.17, lo: 18, hi: 26.5, band: 'K' },
  'WR-34': { a: 0.34, b: 0.17, lo: 22, hi: 33 },
  'WR-28': { a: 0.28, b: 0.14, lo: 26.5, hi: 40, band: 'Ka' },
  'WR-22': { a: 0.224, b: 0.112, lo: 33, hi: 50, band: 'Q' },
  'WR-19': { a: 0.188, b: 0.094, lo: 40, hi: 60, band: 'U' },
  'WR-15': { a: 0.148, b: 0.074, lo: 50, hi: 75, band: 'V' },
  'WR-12': { a: 0.122, b: 0.061, lo: 60, hi: 90, band: 'E' },
  'WR-10': { a: 0.1, b: 0.05, lo: 75, hi: 110, band: 'W' },
};

/** Wall metals, bulk conductivity in S/m (Pozar App. F). */
export const METALS: Record<string, number | null> = { Custom: null, Silver: 6.173e7, Copper: 5.813e7, Gold: 4.098e7, Aluminium: 3.816e7, Brass: 2.564e7 };

/** Fillings, εr and tan δ near 10 GHz (Pozar App. G). */
export const FILLS: Record<string, { er: number; tanD: number } | null> = {
  Custom: null,
  Air: { er: 1, tanD: 0 },
  'PTFE (Teflon)': { er: 2.08, tanD: 0.0004 },
  Polyethylene: { er: 2.25, tanD: 0.0004 },
  Polystyrene: { er: 2.54, tanD: 0.00033 },
};

export type SolveFor = 'fc' | 'size' | 'f' | 'sizeLg';

export interface WaveguideState {
  shape: Shape;
  solveFor: SolveFor;
  wr: string;
  a: number;
  aUnit: string;
  b: number;
  bUnit: string;
  rad: number;
  radUnit: string;
  mode: ModeType;
  m: number;
  n: number;
  cn: number;
  cm: number;
  f: number;
  fUnit: string;
  fc: number;
  fcUnit: string;
  lg: number;
  lgUnit: string;
  len: number;
  lenUnit: string;
  fill: string;
  er: number;
  tanD: number;
  metal: string;
  sigma: number;
  sigmaUnit: string;
  ebd: number;
  ebdUnit: string;
  /** rectangular TE indices raised by a switch to TM, restored on the way back (not a field) */
  tmBump: { from: number[]; to: number[] } | null;
}

export const defaults = (): WaveguideState => ({
  shape: 'rect',
  solveFor: 'fc',
  wr: 'WR-90',
  a: 0.9 * IN,
  aUnit: 'mm',
  b: 0.4 * IN,
  bUnit: 'mm',
  rad: 10.5e-3,
  radUnit: 'mm',
  mode: 'TE',
  m: 1,
  n: 0,
  cn: 1,
  cm: 1,
  f: 10e9,
  fUnit: 'GHz',
  fc: 6.557e9,
  fcUnit: 'GHz',
  lg: 39.7e-3,
  lgUnit: 'mm',
  len: 1,
  lenUnit: 'm',
  fill: 'Air',
  er: 1,
  tanD: 0,
  metal: 'Copper',
  sigma: 5.813e7,
  sigmaUnit: 'MS/m',
  ebd: 3e6,
  ebdUnit: 'MV/m',
  tmBump: null,
});

// ── limits (solved values must stay inside them) ────────────────────────────────────────────────────
const LIM = { a: [1e-4, 10], b: [1e-5, 10], rad: [5e-5, 5], f: [1e6, 3e12], fc: [1e5, 1e15], lg: [1e-6, 1e6] } as const;
const U_F: Record<string, number> = { GHz: 1e9, MHz: 1e6, kHz: 1e3, Hz: 1, THz: 1e12 };
const U_LG: Record<string, number> = { mm: 1e-3, 'µm': 1e-6, cm: 1e-2, m: 1, km: 1e3, in: IN };
const U_L: Record<string, number> = { m: 1, mm: 1e-3, cm: 1e-2, km: 1e3, in: IN, ft: 0.3048 };
const U_E: Record<string, number> = { 'MV/m': 1e6, 'kV/cm': 1e5, 'kV/mm': 1e6, 'V/m': 1 };

const isRect = (_s: unknown, r: Record<string, any>) => r.shape === 'rect';
const isCirc = (_s: unknown, r: Record<string, any>) => r.shape === 'circ';
const sizeSolved = (_s: unknown, r: Record<string, any>) => r.solveFor === 'size' || r.solveFor === 'sizeLg';
/** Any switch that changes what the targets mean (shape, mode type) returns to the analysis. */
const toAnalysis = (r: Record<string, any>) => {
  if (r.solveFor !== 'fc') r.solveFor = 'fc';
};
/**
 * TM needs both rectangular indices ≥ 1: TE₁₀ → TM₁₁. The TE indices that were bumped are remembered, so
 * switching back to TE restores them (TE₁₀ → TM₁₁ → TE₁₀, style guide §5a A → B → A) unless they were edited.
 */
const fixRectTM = (r: Record<string, any>) => {
  if (r.mode === 'TM') {
    if (!(r.m >= 1 && r.n >= 1)) {
      const from = [r.m, r.n];
      if (!(r.m >= 1)) r.m = 1;
      if (!(r.n >= 1)) r.n = 1;
      r.tmBump = { from, to: [r.m, r.n] };
    }
  } else if (r.tmBump && r.m === r.tmBump.to[0] && r.n === r.tmBump.to[1]) {
    r.m = r.tmBump.from[0];
    r.n = r.tmBump.from[1];
    r.tmBump = null;
  }
};

const SIZE_FIELD = {
  solvable: true,
  solvedWhen: sizeSolved,
  onSolve: (_s: unknown, r: Record<string, any>) => (r.solveFor = r.solveFor === 'f' ? 'sizeLg' : 'size'),
  onUnsolve: (_s: unknown, r: Record<string, any>) => (r.solveFor = r.solveFor === 'sizeLg' ? 'f' : 'fc'),
};

const fields: FieldSpec[] = [
  {
    kind: 'section',
    title: 'Guide',
    fields: [
      {
        kind: 'select',
        key: 'shape',
        label: 'Shape',
        options: [
          { value: 'rect', label: 'Rectangular' },
          { value: 'circ', label: 'Circular' },
        ],
        apply: (_v, _s, r) => {
          toAnalysis(r);
          if (r.shape === 'rect') fixRectTM(r);
        },
        help: 'Rectangular guide (broad wall a, narrow wall b) or round pipe (inner radius a). Switching shape returns to the analysis of the size entered for that shape.',
      },
      {
        kind: 'select',
        key: 'wr',
        label: 'Standard size',
        visible: isRect,
        options: Object.keys(WR).map((k) => {
          const w = WR[k];
          return { value: k, label: w ? `${k} · ${w.lo}–${w.hi} GHz${w.band ? ` (${w.band})` : ''}` : k };
        }),
        apply: (v, _s, r) => {
          const w = WR[v];
          if (!w) return;
          r.a = w.a * IN;
          r.b = w.b * IN;
          if (r.solveFor === 'size' || r.solveFor === 'sizeLg') r.solveFor = r.solveFor === 'sizeLg' ? 'f' : 'fc';
        },
        help: 'EIA WR sizes: inside dimensions and the recommended TE₁₀ band. Choosing one fills a and b.',
      },
      {
        kind: 'number',
        key: 'a',
        symbol: 'a',
        label: 'Broad wall',
        units: U_LEN,
        unitKey: 'aUnit',
        min: LIM.a[0],
        max: LIM.a[1],
        visible: isRect,
        ...SIZE_FIELD,
        help: 'Inside width of the broad wall. It sets the TE₁₀ cutoff, c/(2a√εr). Click ◎ to find the width for a target cutoff (or a target guide wavelength).',
        limitNote: 'Rectangular guides run from about 0.25 mm (WR-1, above 750 GHz) to about 0.6 m (WR-2300, 320 MHz); 0.1 mm to 10 m covers every practical size.',
      },
      {
        kind: 'number',
        key: 'b',
        symbol: 'b',
        label: 'Narrow wall',
        units: U_LEN,
        unitKey: 'bUnit',
        min: LIM.b[0],
        max: LIM.b[1],
        visible: isRect,
        help: 'Inside height. Standard guides use b ≈ a/2, which puts TE₀₁ at twice the TE₁₀ cutoff.',
        limitNote: 'The narrow wall must be a real height: 10 µm to 10 m.',
      },
      {
        kind: 'number',
        key: 'rad',
        symbol: 'a',
        label: 'Inner radius',
        units: U_LEN,
        unitKey: 'radUnit',
        min: LIM.rad[0],
        max: LIM.rad[1],
        visible: isCirc,
        ...SIZE_FIELD,
        help: 'Inside radius of the pipe (half the bore). The TE₁₁ cutoff is 1.8412·c/(2πa√εr). Click ◎ to find the radius for a target cutoff or guide wavelength.',
        limitNote: 'Round guides and vent cells run from fractions of a millimetre to about a metre; 50 µm to 5 m covers them.',
      },
    ],
  },
  {
    kind: 'section',
    title: 'Mode',
    fields: [
      { kind: 'note', text: (_s, r) => (r.shape === 'rect' ? 'TEₘₙ / TMₘₙ: m across a, then n across b (written order).' : 'TEₙₘ / TMₙₘ: n around, then the m-th radial root (written order).') },
      {
        kind: 'select',
        key: 'mode',
        label: 'Mode type',
        options: ['TE', 'TM'],
        apply: (_v, _s, r) => {
          toAnalysis(r);
          if (r.shape === 'rect') fixRectTM(r);
        },
        help: 'TE (no E field along the guide) or TM (no H field along it). A rectangular TM mode needs both indices ≥ 1. Switching returns to the analysis.',
      },
      { kind: 'number', key: 'm', symbol: 'm', label: 'Across a', integer: true, min: 0, max: 10, visible: isRect, help: 'First index: how many half-wave field variations fit across the broad wall (1 for TE₁₀).', limitNote: 'Mode indices are whole numbers; this page lists 0 to 10.' },
      { kind: 'number', key: 'n', symbol: 'n', label: 'Across b', integer: true, min: 0, max: 10, visible: isRect, help: 'Second index: half-wave variations across the narrow wall (0 for TE₁₀).', limitNote: 'Mode indices are whole numbers; this page lists 0 to 10.' },
      { kind: 'number', key: 'cn', symbol: 'n', label: 'Cycles around', integer: true, min: 0, max: 10, visible: isCirc, help: 'First index: full cycles of the field around the circumference (1 for TE₁₁, 0 for the ring-shaped TE₀₁ and TM₀₁).', limitNote: 'Mode indices are whole numbers; this page lists n = 0 to 10.' },
      { kind: 'number', key: 'cm', symbol: 'm', label: 'Radial order', integer: true, min: 1, max: 10, visible: isCirc, help: 'Second index: which root of the Bessel function sets the cutoff (1 = the first, lowest root).', limitNote: 'The radial order counts roots of the Bessel function, starting at 1; this page lists 1 to 10.' },
    ],
  },
  {
    kind: 'section',
    title: 'Frequency',
    fields: [
      { kind: 'number', key: 'f', symbol: 'f', label: 'Frequency', units: U_F, unitKey: 'fUnit', unitFamily: 'freq', min: LIM.f[0], max: LIM.f[1], solvable: true, solvedWhen: (_s, r) => r.solveFor === 'f', onSolve: (_s, r) => (r.solveFor = 'f'), onUnsolve: (_s, r) => (r.solveFor = 'fc'), help: 'Operating frequency. Click ◎ to find the frequency at which the mode has the guide wavelength entered below.', limitNote: 'Hollow guides are used from about 300 MHz to a few THz; this page accepts 1 MHz to 3 THz.' },
      { kind: 'number', key: 'fc', symbol: 'f_c', label: 'Cutoff', units: U_F, unitKey: 'fcUnit', unitFamily: 'freq', min: LIM.fc[0], max: LIM.fc[1], solvable: true, solvedWhen: (_s, r) => r.solveFor !== 'size', onSolve: (_s, r) => (r.solveFor = 'fc'), onUnsolve: (_s, r) => (r.solveFor = 'size'), help: 'Cutoff of the selected mode in this filling. Calculated; click ◎ to make it a target and solve the size.', limitNote: 'A cutoff must be a positive frequency; 100 kHz to 1 PHz covers every mode this page can show.' },
      { kind: 'number', key: 'lg', symbol: 'λ_g', label: 'Guide λ', units: U_LG, unitKey: 'lgUnit', unitFamily: 'none', min: LIM.lg[0], max: LIM.lg[1], solvable: true, solvedWhen: (_s, r) => r.solveFor === 'fc' || r.solveFor === 'size', onSolve: (_s, r) => (r.solveFor = 'fc'), onUnsolve: (_s, r) => (r.solveFor = 'f'), help: 'Wavelength along the guide of the selected mode, always longer than in free space. Calculated; click ◎ to make it a target and solve the frequency (then ◎ on the size to solve the size at this frequency instead).', limitNote: 'A guide wavelength must be positive; 1 µm to 1000 km. Just above cutoff it grows without limit.' },
      { kind: 'number', key: 'len', symbol: 'ℓ', label: 'Guide length', units: U_L, unitKey: 'lenUnit', unitFamily: 'none', min: 0, max: 1e5, help: 'Length of the run, for the total loss (or the decay through a vent cell below cutoff). 0 skips it.', limitNote: 'A length cannot be negative; up to 100 km.' },
    ],
  },
  {
    kind: 'section',
    title: 'Filling and walls',
    fields: [
      {
        kind: 'select',
        key: 'fill',
        label: 'Filling',
        options: Object.keys(FILLS),
        apply: (v, s) => {
          const m = FILLS[v];
          if (m) {
            s.er = m.er;
            s.tanD = m.tanD;
          }
        },
        help: 'Dielectric inside the guide (values near 10 GHz, Pozar App. G). A filling lowers every cutoff by √εr.',
      },
      { kind: 'number', key: 'er', symbol: 'ε_r', label: 'Permittivity', min: 1, max: 100, help: 'Relative permittivity of the filling (1 for air).', limitNote: 'No ordinary material has a relative permittivity below 1 (vacuum); 100 covers ceramics.' },
      { kind: 'number', key: 'tanD', symbol: 'tan δ', label: 'Loss tangent', min: 0, max: 1, help: 'Dielectric loss tangent of the filling (0 for air).', limitNote: 'A loss tangent cannot be negative (that would add power); low-loss fillings are 10⁻⁴ to 10⁻³.' },
      {
        kind: 'select',
        key: 'metal',
        label: 'Wall metal',
        options: Object.keys(METALS).map((k) => ({ value: k, label: METALS[k] ? `${k} (${(METALS[k]! / 1e6).toFixed(1)} MS/m)` : k })),
        apply: (v, s) => {
          if (METALS[v]) s.sigma = METALS[v];
        },
        help: 'Bulk conductivity of the inner wall (Pozar App. F). Plating and roughness raise the real loss.',
      },
      { kind: 'number', key: 'sigma', symbol: 'σ', label: 'Conductivity', units: U_COND, unitKey: 'sigmaUnit', min: 1e5, max: 1e9, help: 'Conductivity of the inner wall surface. Copper 58 MS/m, aluminium 38 MS/m, brass 26 MS/m.', limitNote: 'Wall metals range from about 1 MS/m (stainless steel) to 63 MS/m (silver); 0.1 MS/m to 1000 MS/m is accepted.' },
    ],
  },
  {
    kind: 'section',
    title: 'Power handling',
    collapsed: true,
    visible: isRect,
    fields: [
      { kind: 'number', key: 'ebd', symbol: 'E_bd', label: 'Breakdown E', units: U_E, unitKey: 'ebdUnit', unitFamily: 'none', min: 1e3, max: 1e10, help: 'Peak field at which the filling breaks down: about 3 MV/m for dry air at sea level. Derate at least 2× in practice (VSWR, humidity, altitude).', limitNote: 'A breakdown field must be positive; 1 kV/m to 10 GV/m.' },
    ],
  },
];

// ── formatting helpers ───────────────────────────────────────────────────────────────────────────────
const fmtLen = (m: number) => si(m, 'm', 4);
const fmtF = (f: number) => si(f, 'Hz', 4);
const db = (np: number) => np * NP_DB;
/** dB/m shown in a unit that keeps 3 significant digits readable */
function fmtDbm(x: number): string {
  if (!Number.isFinite(x)) return '—';
  if (x === 0) return '0 dB/m';
  if (x >= 0.1) return `${x.toPrecision(4)} dB/m`;
  if (x >= 1e-3) return `${(x * 100).toPrecision(4)} dB/100 m`;
  return `${(x * 1000).toPrecision(4)} dB/km`;
}
const ratio4 = (r: number) => r.toFixed(4);
/** "6.557–13.11 GHz": both ends in the prefix of the upper one */
function fmtRange(lo: number, hi: number): string {
  const top = si(hi, 'Hz', 4);
  const unit = top.split(' ')[1] ?? 'Hz';
  const k = { THz: 1e12, GHz: 1e9, MHz: 1e6, kHz: 1e3, Hz: 1, PHz: 1e15 }[unit] ?? 1;
  return `${+(lo / k).toPrecision(4)}–${top}`;
}

const NAME: Record<string, string> = {
  a: 'Broad wall', b: 'Narrow wall', rad: 'Inner radius', m: 'Across a', n: 'Across b', cn: 'Cycles around', cm: 'Radial order',
  f: 'Frequency', fc: 'Cutoff frequency', lg: 'Guide wavelength', len: 'Guide length', er: 'Permittivity', tanD: 'Loss tangent', sigma: 'Conductivity', ebd: 'Breakdown E',
};

const FC_IS = 'A mode can only travel down a hollow guide above its cutoff frequency, where half a wavelength (or the matching Bessel root) fits across the pipe:';
const FC_RECT = { eq: 'f_c = c / (2√ε_r) × √((m/a)² + (n/b)²)' };
const FC_CIRC = { eq: 'f_c = p × c / (2π a √ε_r)' };
const LG_IS = 'Inside the guide the wave travels in a zig-zag, so the wavelength along the guide is longer than in the open filling:';
const LG_EQ = { eq: 'λ_g = λ / √(1 − (f_c/f)²),   λ = c / (f √ε_r)' };

export function compute(st: WaveguideState): CalcReport {
  try {
    return run(st);
  } catch (err) {
    return errorReport(ID, err);
  }
}

/** The selected mode in the written order (rect m, n; circular n, m). */
export function selectedMode(s: WaveguideState): Mode {
  return s.shape === 'rect' ? { type: s.mode, i: s.m, j: s.n } : { type: s.mode, i: s.cn, j: s.cm };
}

function validate(st: WaveguideState): void {
  const rect = st.shape === 'rect';
  const keys = ['f', 'fc', 'lg', 'len', 'er', 'tanD', 'sigma', ...(rect ? ['a', 'b', 'm', 'n', 'ebd'] : ['rad', 'cn', 'cm'])] as (keyof WaveguideState)[];
  for (const k of keys) {
    const v = st[k];
    if (typeof v !== 'number' || !Number.isFinite(v)) throw new InputError(`${NAME[k]} is not a number.`, [`${NAME[k]} needs a finite number, such as 22.86m, 10G or 1.`]);
  }
  if (st.shape !== 'rect' && st.shape !== 'circ') throw new InputError('Shape must be rectangular or circular.', ['Choose Rectangular or Circular in the Shape list.']);
  if (st.mode !== 'TE' && st.mode !== 'TM') throw new InputError('Mode type must be TE or TM.', ['Choose TE or TM in the Mode type list.']);
  const sz = st.solveFor === 'size' || st.solveFor === 'sizeLg';
  if (rect) {
    if (!sz && !(st.a > 0)) throw new InputError('Broad wall must be more than 0.', [FC_IS, FC_RECT, 'Enter the inside width of the guide, such as 22.86 mm for WR-90.']);
    if (!(st.b > 0)) throw new InputError('Narrow wall must be more than 0.', [FC_IS, FC_RECT, 'Enter the inside height of the guide, such as 10.16 mm for WR-90.']);
  } else if (!sz && !(st.rad > 0)) throw new InputError('Inner radius must be more than 0.', [FC_IS, FC_CIRC, 'Enter the inside radius of the pipe (half the bore).']);
  if (st.solveFor !== 'f' && !(st.f > 0)) throw new InputError('Frequency must be more than 0.', ['Every guide quantity depends on the operating frequency; enter it, such as 10 GHz.']);
  if (!(st.er >= 1)) throw new InputError(`Permittivity (${+st.er.toPrecision(4)}) cannot be less than 1.`, ['The relative permittivity is 1 for air or vacuum and higher for any dielectric (2.08 for PTFE, 2.25 for polyethylene). No ordinary material is below 1.']);
  if (!(st.tanD >= 0)) throw new InputError('Loss tangent cannot be negative.', ['The loss tangent says how much power the filling absorbs: 0 for air, about 0.0004 for PTFE. A negative value would add power.']);
  if (!(st.sigma > 0)) throw new InputError('Conductivity must be more than 0.', ['The wall loss is set by the metal’s conductivity: 58 MS/m for copper. Enter the conductivity of the inner wall.']);
  if (!(st.len >= 0)) throw new InputError('Guide length cannot be negative.', ['The length only scales the total loss; enter 0 to skip it.']);
  if (rect && !(st.ebd > 0)) throw new InputError('Breakdown E must be more than 0.', ['The power rating is the power that puts this peak field in the guide: about 3 MV/m for dry air. Enter a positive field.']);
  const md = selectedMode(st);
  if (rect) {
    if (!Number.isInteger(md.i) || !Number.isInteger(md.j) || md.i < 0 || md.j < 0) throw new InputError('Mode indices must be whole numbers from 0 up.', ['Each index counts half-wave variations of the field across one wall, so it is 0, 1, 2 …']);
    if (st.mode === 'TE' && md.i + md.j === 0) throw new InputError('There is no TE₀₀ mode.', ['A TE mode with no variation across either wall would be a uniform field along the guide, which a closed metal pipe cannot carry (it is the TEM wave of a two-conductor line). The lowest TE mode is TE₁₀.', 'To fix it, set at least one index to 1 or more.']);
    if (st.mode === 'TM' && (md.i < 1 || md.j < 1)) throw new InputError(`There is no ${modeName('TM', md.i, md.j)} mode.`, ['A TM mode has its electric field along the guide, and that field must vanish on all four walls, so it needs at least one half-wave across each wall. The lowest TM mode is TM₁₁.', 'To fix it, set both indices to 1 or more.']);
  } else {
    if (!Number.isInteger(md.i) || !Number.isInteger(md.j) || md.i < 0 || md.i > 10 || md.j < 1 || md.j > 10) throw new InputError('Mode indices must be whole numbers: 0 to 10 around and 1 to 10 radially.', ['The first index counts field cycles around the pipe (0, 1, 2 …); the second counts the roots of the Bessel function from the first (1, 2 …). This page tabulates roots up to 10 for each.']);
  }
  if (st.solveFor === 'size' && !(st.fc > 0)) throw new InputError('Cutoff frequency must be more than 0.', [FC_IS, rect ? FC_RECT : FC_CIRC, 'Enter the cutoff you want for the selected mode, such as 6.5 GHz.']);
  if ((st.solveFor === 'f' || st.solveFor === 'sizeLg') && !(st.lg > 0)) throw new InputError('Guide wavelength must be more than 0.', [LG_IS, LG_EQ, 'Enter the guide wavelength you want, such as 40 mm.']);
}

/** Snap a solved value that rounding put a hair outside its field limits back onto the limit. */
const snap = (v: number, lo: number, hi: number) => (v < lo && v >= lo * (1 - 1e-9) ? lo : v > hi && v <= hi * (1 + 1e-9) ? hi : v);

function run(st: WaveguideState): CalcReport {
  validate(st);
  const s: WaveguideState = { ...st };
  const rect = s.shape === 'rect';
  const md = selectedMode(s);
  const nm = modeName(md.type, md.i, md.j);
  const sizeLabel = rect ? 'broad wall' : 'inner radius';
  const [sLo, sHi] = rect ? LIM.a : LIM.rad;
  const fcEq = rect ? FC_RECT : FC_CIRC;
  const fail = (msg: string, detail: ErrorDetailItem[]) => failReport(ID, msg, detail, { solveFor: s.solveFor });
  // the mode's Bessel zero (circular) or its narrow-wall term (rectangular), independent of the solved size
  const pz = rect ? 0 : modeInfo('circ', md, { a: 1 }, 1).p!;
  const kcOfSize = (size: number) => (rect ? Math.PI * Math.hypot(md.i / size, md.j / s.b) : pz / size);
  const sizeForKc = (kc: number) => (rect ? rectAForKc(kc, md.i, md.j, s.b) : pz / kc);
  const nbTerm = rect ? fcFromKc((Math.PI * md.j) / s.b, s.er) : 0; // cutoff the narrow wall alone sets

  // ── solve
  if (s.solveFor === 'size' || s.solveFor === 'sizeLg') {
    if (rect && md.i === 0)
      return fail(`The broad wall cannot be solved for ${nm}: this mode has no variation across it.`, [
        `With m = 0 the field of ${nm} is uniform across the broad wall, so its cutoff depends on the narrow wall only:`,
        { eq: `f_c = n × c / (2 b √ε_r)` },
        'To fix it, solve with a mode that varies across the broad wall (m ≥ 1, such as TE₁₀), or set the narrow wall for the cutoff you need.',
      ]);
    let kc: number;
    if (s.solveFor === 'size') kc = kcFromFc(s.fc, s.er);
    else {
      kc = kcForLg(s.lg, s.f, s.er);
      const lam = C0 / (s.f * Math.sqrt(s.er));
      if (!(kc > 0))
        return fail(`The target guide wavelength (${fmtLen(s.lg)}) must be longer than the wavelength in the filling (${fmtLen(lam)}).`, [
          LG_IS,
          LG_EQ,
          `However large the guide, λ_g never drops below λ = ${fmtLen(lam)} at ${fmtF(s.f)}. To fix it, enter a longer guide wavelength, or raise the frequency.`,
        ]);
    }
    const fcT = fcFromKc(kc, s.er);
    if (rect && md.j > 0 && !(fcT > nbTerm))
      return fail(`The ${s.solveFor === 'size' ? 'target cutoff' : 'cutoff this guide wavelength needs'} (${fmtF(fcT)}) is below what the narrow wall alone gives ${nm} (${fmtF(nbTerm)}).`, [
        FC_IS,
        FC_RECT,
        `With n = ${md.j} the narrow wall of ${fmtLen(s.b)} already puts the cutoff at ${fmtF(nbTerm)}, even with an infinitely wide broad wall. To fix it, make the narrow wall larger than ${fmtLen((md.j * C0) / (2 * fcT * Math.sqrt(s.er)))}, aim for a higher cutoff, or use a mode with n = 0.`,
      ]);
    const size = snap(sizeForKc(kc), sLo, sHi);
    if (!(size >= sLo && size <= sHi))
      return fail(`The ${s.solveFor === 'size' ? `target cutoff (${fmtF(s.fc)})` : `target guide wavelength (${fmtLen(s.lg)})`} would need ${rect ? 'a broad wall' : 'an inner radius'} of ${fmtLen(size)}, outside the range this calculator accepts (${fmtLen(sLo)} to ${fmtLen(sHi)}).`, [
        FC_IS,
        fcEq,
        `For ${nm} that cutoff (${fmtF(fcT)}) needs a ${sizeLabel} of ${fmtLen(size)}. To fix it, check the target and the units, or choose a mode with ${size > sHi ? 'a higher' : 'a lower'} cutoff for its size.`,
      ]);
    if (rect) s.a = size;
    else s.rad = size;
  }
  const size = rect ? s.a : s.rad;
  const kc = kcOfSize(size);
  const fc = fcFromKc(kc, s.er);
  if (s.solveFor === 'f') {
    const f = snap(fForLg(s.lg, kc, s.er), LIM.f[0], LIM.f[1]);
    if (!(f >= LIM.f[0] && f <= LIM.f[1]))
      return fail(`The target guide wavelength (${fmtLen(s.lg)}) would need a frequency of ${fmtF(f)}, outside the range this calculator accepts (1 MHz to 3 THz).`, [
        LG_IS,
        LG_EQ,
        `${nm} in this guide cuts off at ${fmtF(fc)}; λ_g = ${fmtLen(s.lg)} is reached at ${fmtF(f)}. To fix it, check the target and its unit, or change the size.`,
      ]);
    s.f = f;
  }
  if (s.solveFor !== 'size') s.fc = fc;
  return report(s, md, nm, kc, fc, pz);
}

function report(s: WaveguideState, md: Mode, nm: string, kc: number, fc: number, pz: number): CalcReport {
  const rect = s.shape === 'rect';
  const sizeArg = rect ? { a: s.a, b: s.b } : { a: s.rad };
  const warnings: string[] = [];
  const notes: string[] = [];
  const pr = propagate(s.f, fc, s.er, md.type);
  const { rs, delta } = surface(s.f, s.sigma);
  const condLoss = (mode: Mode, p: Propagation, z: number) => (rect ? rectCondLoss(mode, s.a, s.b, p, rs) : circCondLoss(mode, s.rad, p, rs, z));
  const ac = pr.beta > 0 ? condLoss(md, pr, pz) : NaN;
  const ad = pr.beta > 0 ? dielLoss(pr, s.tanD) : NaN;
  const ratio = s.f / fc;
  const near = !pr.cutoff && !pr.atCutoff && ratio < 1.05;

  // ── mode list and exact count
  const low = lowestModes(s.shape, sizeArg, s.er, 16);
  const dom = low[0];
  const distinct = low.filter((x, i) => i === 0 || x.kc > low[i - 1].kc * (1 + 1e-12));
  const second = low.find((x) => x.kc > dom.kc * (1 + 1e-12))!;
  const degenerateDom = low[1].kc <= dom.kc * (1 + 1e-12);
  const count: ModeCount = rect ? rectModeCount(s.a, s.b, s.er, s.f) : circModeCount(pr.k * s.rad);
  const prop = low.filter((x) => x.fc < s.f);
  const selIsProp = !pr.cutoff && !pr.atCutoff;

  // ── results
  const R: ResultItem[] = [];
  const add = (it: ResultItem) => R.push(it);
  const fcNote = rect ? `λ_c = ${fmtLen((C0 / Math.sqrt(s.er)) / fc)}` : `λ_c = ${fmtLen((C0 / Math.sqrt(s.er)) / fc)} · ${md.type === 'TE' ? 'p′' : 'p'} = ${pz.toFixed(4)}`;
  if (s.solveFor === 'size' || s.solveFor === 'sizeLg') {
    const v = rect ? s.a : s.rad;
    add({ key: rect ? 'a' : 'rad', label: rect ? 'Broad wall' : 'Inner radius', symbol: 'a', value: v, unit: 'm', display: fmtLen(v), primary: true, solved: true, note: rect ? `${(v / IN).toFixed(4)} in · a/b = ${(s.a / s.b).toFixed(3)}` : `diameter ${fmtLen(2 * v)}` });
  }
  if (s.solveFor === 'f') add({ key: 'f', label: 'Frequency', symbol: 'f', value: s.f, unit: 'Hz', display: fmtF(s.f), primary: true, solved: true, note: `f/f_c = ${ratio4(ratio)}` });
  add({ key: 'fc', label: `Cutoff, ${nm}`, symbol: 'f_c', value: fc, unit: 'Hz', display: fmtF(fc), primary: true, solved: s.solveFor !== 'size', note: s.solveFor === 'size' ? `target · ${fcNote}` : fcNote });
  const lgSolved = s.solveFor === 'fc' || s.solveFor === 'size';
  const lgOk = selIsProp && pr.lg <= LIM.lg[1];
  add({
    key: 'lg',
    label: 'Guide wavelength',
    symbol: 'λ_g',
    value: lgSolved ? (lgOk ? pr.lg : null) : s.lg,
    unit: 'm',
    display: pr.cutoff ? 'cut off' : pr.atCutoff ? '∞ (at cutoff)' : fmtLen(pr.lg),
    primary: true,
    solved: lgSolved,
    tone: pr.cutoff || pr.atCutoff ? 'fail' : '',
    note: selIsProp ? `${(pr.lg / pr.lambda).toFixed(4)} × λ in the filling${lgSolved ? '' : ' · target'}` : `below cutoff: no wave travels`,
  });
  const lenTxt = s.len > 0 ? ` · ${(db(selIsProp ? ac + ad : pr.alphaEv) * s.len).toPrecision(4)} dB over ${fmtLen(s.len)}` : '';
  if (selIsProp) add({ key: 'alpha', label: 'Attenuation', symbol: 'α', value: db(ac + ad), unit: 'dB/m', display: fmtDbm(db(ac + ad)), primary: true, tone: near ? 'warn' : '', note: `conductor + dielectric${lenTxt}` });
  else add({ key: 'decay', label: 'Evanescent decay', symbol: 'α_ev', value: db(pr.alphaEv), unit: 'dB/m', display: pr.atCutoff ? '0 dB/m (at cutoff)' : `${db(pr.alphaEv).toPrecision(4)} dB/m`, primary: true, tone: 'fail', note: `${(db(pr.alphaEv) / 1000).toPrecision(4)} dB/mm${lenTxt}` });
  add({
    key: 'smBand',
    label: 'Single-mode band',
    symbol: 'f_c1…f_c2',
    value: degenerateDom ? null : second.fc,
    unit: 'Hz',
    display: degenerateDom ? 'none' : fmtRange(dom.fc, second.fc),
    primary: true,
    note: degenerateDom ? `${dom.name} and ${low[1].name} cut in together` : `${dom.name} only · ratio ${(second.fc / dom.fc).toFixed(3)}`,
  });

  // group: the selected mode
  const G = `Mode ${nm}`;
  add({ key: 'fRatio', label: 'f / f_c', symbol: 'f/f_c', value: ratio, unit: '', display: ratio4(ratio), group: G, tone: ratio <= 1 ? 'fail' : ratio < 1.05 ? 'warn' : '' });
  add({ key: 'lambda', label: 'Wavelength in filling', symbol: 'λ', value: pr.lambda, unit: 'm', display: fmtLen(pr.lambda), group: G, note: s.er > 1 ? `free space ${fmtLen(C0 / s.f)}` : undefined });
  if (selIsProp) {
    add({ key: 'beta', label: 'Phase constant', symbol: 'β', value: pr.beta, unit: 'rad/m', display: `${pr.beta.toPrecision(5)} rad/m`, group: G, note: `${((pr.beta * 180) / Math.PI).toPrecision(5)} °/m` });
    add({ key: 'vp', label: 'Phase velocity', symbol: 'v_p', value: pr.vp, unit: 'm/s', display: `${(pr.vp / C0).toFixed(4)} c`, group: G });
    add({ key: 'vg', label: 'Group velocity', symbol: 'v_g', value: pr.vg, unit: 'm/s', display: `${(pr.vg / C0).toFixed(4)} c`, group: G, note: `delay ${si(1 / pr.vg, 's', 4)}/m` });
    add({ key: 'zw', label: 'Wave impedance', symbol: `Z_${md.type}`, value: pr.zw, unit: 'Ω', display: si(pr.zw, 'Ω', 4), group: G, note: `η = ${si(pr.eta, 'Ω', 4)}` });
  } else {
    add({ key: 'zw', label: 'Wave impedance', symbol: `Z_${md.type}`, value: null, unit: 'Ω', display: pr.atCutoff ? `at cutoff (${md.type === 'TE' ? 'Z_TE → ∞' : 'Z_TM → 0'})` : `${md.type === 'TE' ? '+' : '−'}j${si(Math.abs(pr.zReactive), 'Ω', 4)} (${md.type === 'TE' ? 'inductive' : 'capacitive'})`, group: G, note: 'reactive: no power flows' });
    add({ key: 'alphaEv', label: 'Evanescent decay', symbol: 'α', value: pr.alphaEv, unit: 'Np/m', display: `${pr.alphaEv.toPrecision(4)} Np/m`, group: G });
  }
  if (!rect) add({ key: 'p', label: `Zero of J${String(md.i).replace(/\d/g, (d) => '₀₁₂₃₄₅₆₇₈₉'[+d])}${md.type === 'TE' ? '′' : ''}`, symbol: md.type === 'TE' ? 'p′' : 'p', value: pz, unit: '', display: pz.toFixed(5), group: G, note: `root number ${md.j}` });

  // group: loss
  const GL = 'Loss';
  add({ key: 'rs', label: 'Surface resistance', symbol: 'R_s', value: rs, unit: 'Ω', display: si(rs, 'Ω', 4), group: GL, note: `skin depth ${fmtLen(delta)}` });
  if (selIsProp) {
    add({ key: 'alphaC', label: 'Conductor loss', symbol: 'α_c', value: db(ac), unit: 'dB/m', display: fmtDbm(db(ac)), group: GL, note: 'smooth walls' });
    add({ key: 'alphaD', label: 'Dielectric loss', symbol: 'α_d', value: db(ad), unit: 'dB/m', display: fmtDbm(db(ad)), group: GL });
  }
  add({ key: 'lossLen', label: selIsProp ? 'Loss over length' : 'Decay over length', symbol: 'L', value: db(selIsProp ? ac + ad : pr.alphaEv) * s.len, unit: 'dB', display: `${(db(selIsProp ? ac + ad : pr.alphaEv) * s.len).toPrecision(4)} dB`, group: GL, note: `ℓ = ${fmtLen(s.len)}` });

  // group: guide
  const GG = 'Guide';
  const names = prop.slice(0, 6).map((x) => x.name).join(', ');
  const more = count.total > 6 ? ` … (${count.total - 6} more)` : '';
  add({ key: 'dominant', label: 'Dominant mode', symbol: 'f_c1', value: dom.fc, unit: 'Hz', display: `${dom.name}, ${fmtF(dom.fc)}`, group: GG });
  add({ key: 'nextMode', label: 'Next mode', symbol: 'f_c2', value: second.fc, unit: 'Hz', display: `${low.filter((x) => Math.abs(x.kc - second.kc) <= second.kc * 1e-12).map((x) => x.name).join(' / ')}, ${fmtF(second.fc)}`, group: GG, note: `${(second.fc / dom.fc).toFixed(3)} × f_c1` });
  add({
    key: 'nModes',
    label: 'Propagating modes',
    symbol: 'N',
    value: count.total,
    unit: '',
    display: count.total === 0 ? 'none' : `${count.total.toLocaleString('en-US')}: ${names}${more}`,
    group: GG,
    tone: count.total === 0 ? 'fail' : count.total > 1 ? 'warn' : 'pass',
    note: !rect && count.patterns !== count.total ? `${count.patterns.toLocaleString('en-US')} field patterns counting both polarisations of n ≥ 1` : undefined,
  });
  let te10: number | undefined;
  if (rect) {
    te10 = fcFromKc(Math.PI / s.a, s.er);
    add({ key: 'te10Band', label: 'Recommended TE₁₀ band', symbol: 'f', value: 1.25 * te10, unit: 'Hz', display: fmtRange(1.25 * te10, 1.9 * te10), group: GG, note: '1.25 to 1.9 × f_c,TE₁₀', tone: md.type === 'TE' && md.i === 1 && md.j === 0 && (s.f < 1.25 * te10 || s.f > 1.9 * te10) ? 'warn' : '' });
    const w = WR[s.wr];
    if (w) {
      const out = s.f < w.lo * 1e9 * (1 - 1e-3) || s.f > w.hi * 1e9 * (1 + 1e-3);
      add({ key: 'wrBand', label: `${s.wr} band`, symbol: 'f', value: w.lo * 1e9, unit: 'Hz', display: `${w.lo}–${w.hi} GHz`, group: GG, tone: out ? 'warn' : '' });
    }
  } else {
    const c = (t: ModeType, n: number, m: number) => modeInfo('circ', { type: t, i: n, j: m }, sizeArg, s.er);
    const te11 = c('TE', 1, 1);
    const tm01 = c('TM', 0, 1);
    const te01 = c('TE', 0, 1);
    add({ key: 'diameter', label: 'Inner diameter', symbol: '2a', value: 2 * s.rad, unit: 'm', display: fmtLen(2 * s.rad), group: GG });
    add({ key: 'fcTE11', label: 'TE₁₁ cutoff (dominant)', symbol: 'f_c', value: te11.fc, unit: 'Hz', display: fmtF(te11.fc), group: GG });
    add({ key: 'fcTM01', label: 'TM₀₁ cutoff (second)', symbol: 'f_c', value: tm01.fc, unit: 'Hz', display: fmtF(tm01.fc), group: GG });
    add({ key: 'fcTE01', label: 'TE₀₁ / TM₁₁ cutoff', symbol: 'f_c', value: te01.fc, unit: 'Hz', display: fmtF(te01.fc), group: GG });
    const GC = 'Mode comparison (same pipe)';
    for (const [mi, key] of [[te11, 'acTE11'], [te01, 'acTE01']] as const) {
      const p = propagate(s.f, mi.fc, s.er, mi.type);
      const v = p.beta > 0 ? db(circCondLoss(mi, s.rad, p, rs, mi.p!)) : null;
      add({ key, label: `${mi.name} conductor loss`, symbol: 'α_c', value: v, unit: 'dB/m', display: v == null ? `cuts in at ${fmtF(mi.fc)}` : fmtDbm(v), group: GC });
    }
  }
  if (rect) {
    const pw = te10Power(s.a, s.b, s.f, s.er, s.ebd);
    add({ key: 'pmax', label: 'TE₁₀ breakdown power', symbol: 'P_max', value: pw > 0 ? pw : null, unit: 'W', display: pw > 0 ? si(pw, 'W', 4) : 'TE₁₀ cut off', group: 'Power (TE₁₀, matched)', note: `peak field ${si(s.ebd, 'V/m', 3)} · derate ≥ 2× in practice` });
  }

  // ── warnings
  const deg = low.filter((x) => Math.abs(x.kc - kc) <= kc * 1e-12 && !(x.type === md.type && x.i === md.i && x.j === md.j));
  if (pr.cutoff) warnings.push(`${nm} is cut off at ${fmtF(s.f)} (cutoff ${fmtF(fc)}): the field decays by ${(db(pr.alphaEv) / 1000).toPrecision(3)} dB per mm instead of travelling. To carry this mode, raise the frequency above ${fmtF(fc)} or make the guide larger.`);
  else if (pr.atCutoff) warnings.push(`${fmtF(s.f)} is exactly at the ${nm} cutoff: no power travels (group velocity 0). Move the frequency at least 25 % above cutoff.`);
  else if (near) warnings.push(`f is only ${((ratio - 1) * 100).toFixed(2)} % above the ${nm} cutoff: the group velocity is tiny (${(pr.vg / C0).toFixed(4)} c), the loss rises steeply and the low-loss formulas lose accuracy. Operate at least 25 % above cutoff.`);
  if (count.total > 1) {
    const sq = rect && Math.abs(s.a - s.b) <= 1e-12 * s.a;
    const isDom = Math.abs(kc - dom.kc) <= dom.kc * 1e-12;
    const above = low.find((x) => x.kc > kc * (1 + 1e-12));
    const advice =
      rect && sq
        ? 'In a square guide TE₁₀ and TE₀₁ share the cutoff, so there is no single-mode band: make the broad wall differ from the narrow wall (standard guides use b ≈ a/2).'
        : isDom
          ? `For single-mode ${nm} operation stay below the ${second.name} cutoff (${fmtF(second.fc)}).`
          : `${nm} is not the dominant mode (${dom.name}), so the guide is overmoded by design: launch it with a mode transducer and keep bends, steps and dents to a minimum (mode filters help)${above ? `; the next mode above it, ${above.name}, cuts in at ${fmtF(above.fc)}` : ''}.`;
    warnings.push(`${count.total.toLocaleString('en-US')} modes propagate (${names}${more}): any bend, step or flange can convert power between them. ${advice}${deg.length ? ` ${nm} is degenerate with ${deg.map((x) => x.name).join(', ')}.` : ''}`);
  }
  if (rect && md.type === 'TE' && md.i === 1 && md.j === 0 && selIsProp && te10) {
    const r10 = s.f / te10;
    if (r10 >= 1.05 && r10 < 1.25) warnings.push(`f = ${ratio4(r10)} × the TE₁₀ cutoff, below the recommended 1.25: the loss and dispersion are high this close to cutoff. Use a slightly larger guide or a higher frequency.`);
    if (r10 > 1.9 && s.f < second.fc) warnings.push(`f = ${ratio4(r10)} × the TE₁₀ cutoff, above the recommended 1.9: the next mode (${second.name}, ${fmtF(second.fc)}) is close and any discontinuity can excite it. Use a smaller guide.`);
  }
  if (rect && s.b > s.a) warnings.push(`The narrow wall (${fmtLen(s.b)}) is larger than the broad wall (${fmtLen(s.a)}): the guide is on its side, so TE₀₁ is the dominant mode. Swap a and b to use the usual TE₁₀ naming.`);
  else if (rect && s.b > s.a / 2 && s.b < s.a) notes.push(`b > a/2: TE₀₁ (${fmtF(fcFromKc(Math.PI / s.b, s.er))}) cuts in before twice the TE₁₀ cutoff, which narrows the single-mode band.`);
  if (rect) {
    const w = WR[s.wr];
    if (w && (s.f < w.lo * 1e9 * (1 - 1e-3) || s.f > w.hi * 1e9 * (1 + 1e-3))) warnings.push(`${fmtF(s.f)} is outside the ${s.wr} standard band (${w.lo}–${w.hi} GHz). Pick the WR size whose band holds the frequency.`);
  } else if (md.type === 'TE' && md.i === 1 && md.j === 1 && count.total === 1 && s.f > 0.95 * second.fc) warnings.push(`f is within ${(((second.fc - s.f) / second.fc) * 100).toFixed(2)} % of the TM₀₁ cutoff (${fmtF(second.fc)}): a small bump or a dent in the pipe can already excite TM₀₁. Use a slightly smaller radius.`);
  if (s.tanD > 0.05) warnings.push(`tan δ = ${s.tanD} is high: the dielectric-loss formula assumes a low-loss filling (tan δ ≪ 1) and becomes inaccurate. Treat the dielectric loss as an estimate.`);
  const minDim = rect ? Math.min(s.a, s.b) : s.rad;
  if (selIsProp && delta > 0.01 * minDim) warnings.push(`The skin depth (${fmtLen(delta)}) is more than 1 % of the smallest dimension (${fmtLen(minDim)}): the surface-resistance loss formula assumes a much thinner current layer. Treat the conductor loss as approximate.`);

  // ── notes
  if (s.er > 1) notes.push(`The filling lowers every cutoff by √εr = ${Math.sqrt(s.er).toFixed(4)} compared with an empty guide.`);
  notes.push('Smooth walls, bulk conductivity: surface roughness and plating typically add 10–50 % to the conductor loss.');
  if (rect) notes.push('The TE₁₀ power rating is the theoretical value for a matched, dry guide; reflections raise the peak field.');
  else {
    if (md.i === 0 && md.type === 'TE') notes.push('TE₀ₘ modes have no wall current along the guide: their conductor loss falls as f^−3/2. TE₀₁ is degenerate with TM₁₁, so bends couple the two.');
    if (md.type === 'TM' && md.i === 0 && md.j === 1) notes.push('TM₀₁ is rotationally symmetric, which is why rotary joints use it; TE₁₁ propagates too and must be suppressed by the transitions.');
    if (md.i >= 1) notes.push(`${nm} has two polarisations (rotated by 90°/n); an out-of-round pipe couples them.`);
  }

  // ── status and summary
  const status = !selIsProp ? { text: `${nm} CUT OFF`, tone: 'fail' as const } : count.total > 1 ? { text: 'MULTIMODE', tone: 'warn' as const } : { text: 'SINGLE MODE', tone: 'pass' as const };
  const fillName = FILLS[s.fill] ? s.fill.replace(' (Teflon)', '') : `εr ${+s.er.toPrecision(4)}`;
  const sizeTxt = rect ? `${s.wr !== 'Custom' && WR[s.wr] ? `${s.wr} · ` : ''}${si(s.a, 'm', 4)} × ${si(s.b, 'm', 4)}` : `radius ${si(s.rad, 'm', 4)}`;
  const summary = `${sizeTxt} · ${fillName} · ${nm} at ${fmtF(s.f)} · f_c ${fmtF(fc)}`;

  const rep: CalcReport = { calc: ID, ok: true, solveFor: s.solveFor, status, summary, results: R, warnings, notes, graphs: [], tables: [] };
  rep.tables = [modeTable(s, md, low, condLoss)];
  rep.graphs = graphs(s, md, nm, fc, pz, low, distinct, condLoss, rs);
  rep.details = { kc, fc, k: pr.k, beta: pr.beta, alphaC: ac, alphaD: ad, alphaEv: pr.alphaEv, rs, delta, count, lowest: low.map((x) => ({ name: x.name, fc: x.fc, p: x.p })), solved: { a: s.a, rad: s.rad, f: s.f, fc } };
  return rep;
}

function modeTable(s: WaveguideState, md: Mode, low: ModeInfo[], condLoss: (m: Mode, p: Propagation, z: number) => number): TableSpec {
  const rect = s.shape === 'rect';
  const lim = 2.2 * Math.max(s.f, low[0].fc);
  const rows = low.filter((x) => x.fc <= lim);
  const isSel = (x: Mode) => x.type === md.type && x.i === md.i && x.j === md.j;
  if (!rows.some(isSel)) rows.push(modeInfo(s.shape, md, rect ? { a: s.a, b: s.b } : { a: s.rad }, s.er));
  rows.sort((x, y) => x.kc - y.kc);
  const domFc = low[0].fc;
  const raw: Record<string, number | string | null>[] = [];
  const disp: Record<string, string>[] = [];
  const tones: ('pass' | 'warn' | 'fail' | '')[] = [];
  for (const x of rows) {
    const p = propagate(s.f, x.fc, s.er, x.type);
    const goes = p.beta > 0;
    const loss = goes ? db(condLoss(x, p, x.p ?? 0) + dielLoss(p, s.tanD)) : db(p.alphaEv);
    raw.push({ mode: x.name, p: x.p ?? null, fc: x.fc, ratio: s.f / x.fc, lg: goes ? p.lg : null, loss, z: goes ? p.zw : null, selected: isSel(x) ? 'yes' : '' });
    disp.push({
      mode: `${x.name}${isSel(x) ? ' ◂' : ''}`,
      p: x.p != null ? x.p.toFixed(4) : '',
      fc: fmtF(x.fc),
      ratio: ratio4(s.f / x.fc),
      lg: goes ? fmtLen(p.lg) : 'cut off',
      loss: goes ? fmtDbm(loss) : `${loss.toPrecision(3)} dB/m decay`,
      z: goes ? si(p.zw, 'Ω', 4) : 'reactive',
      selected: isSel(x) ? 'yes' : '',
    });
    // tones judge single-mode use: the dominant mode should propagate with margin; higher modes should be cut off
    const r = s.f / x.fc;
    if (Math.abs(x.fc - domFc) <= domFc * 1e-12) tones.push(r >= 1.1 ? 'pass' : r > 0.9 ? 'warn' : 'fail');
    else tones.push(goes ? 'fail' : r > 1 / 1.1 ? 'warn' : '');
  }
  const cols = [
    { key: 'mode', label: 'Mode', align: 'left' as const },
    ...(rect ? [] : [{ key: 'p', label: 'Bessel zero' }]),
    { key: 'fc', label: 'f_c', unit: 'Hz' },
    { key: 'ratio', label: 'f/f_c' },
    { key: 'lg', label: 'λ_g', unit: 'm' },
    { key: 'loss', label: 'Loss or decay', unit: 'dB/m' },
    { key: 'z', label: 'Wave Z', unit: 'Ω' },
  ];
  return {
    id: 'modes',
    title: `Modes up to ${fmtF(lim)}`,
    columns: cols,
    rows: raw,
    display: disp,
    rowTones: tones,
    note: `Ordered by cutoff, so the first row is the dominant mode; ◂ marks the selected mode. Green: the dominant mode propagates at least 10 % above cutoff. Yellow: a cutoff within 10 % of f. Red: the dominant mode is cut off, or a higher mode also propagates (the guide is multimode). Uncoloured higher modes are safely cut off.${rect ? '' : ' Each n ≥ 1 mode has two polarisations.'}`,
  };
}

function graphs(s: WaveguideState, md: Mode, nm: string, fc: number, pz: number, low: ModeInfo[], distinct: ModeInfo[], condLoss: (m: Mode, p: Propagation, z: number) => number, _rs: number): GraphSpec[] {
  const rect = s.shape === 'rect';
  const dom = low[0];
  const out: GraphSpec[] = [];
  const isSel = (x: Mode) => x.type === md.type && x.i === md.i && x.j === md.j;
  // 1. dispersion
  const fMax = Math.max(1.4 * s.f, 2.2 * dom.fc, 1.15 * fc);
  const N = 240;
  const fs = Array.from({ length: N + 1 }, (_, i) => (fMax * i) / N);
  const lines = distinct.slice(0, 6).filter((x) => x.fc < fMax);
  const selInfo = low.find(isSel) ?? modeInfo(s.shape, md, rect ? { a: s.a, b: s.b } : { a: s.rad }, s.er);
  if (!lines.some((x) => Math.abs(x.kc - selInfo.kc) <= selInfo.kc * 1e-12)) lines.push(selInfo);
  const series = lines.map((x) => {
    const same = low.filter((y) => Math.abs(y.kc - x.kc) <= x.kc * 1e-12).map((y) => y.name);
    const sel = Math.abs(x.kc - selInfo.kc) <= selInfo.kc * 1e-12;
    const xs = [x.fc, ...fs.filter((f) => f > x.fc)];
    return { label: same.join(' / '), x: xs, y: xs.map((f) => propagate(f, x.fc, s.er, x.type).beta), axis: 'b', width: sel ? 2.6 : 1.3 };
  });
  const kLine = fs.map((f) => kcFromFc(f, s.er));
  const pr = propagate(s.f, fc, s.er, md.type);
  out.push({
    id: 'dispersion',
    title: 'Mode dispersion',
    subtitle: `${nm} thick`,
    x: { label: 'Frequency', unit: 'Hz' },
    y: [{ id: 'b', label: 'Phase constant β', unit: 'rad/m', includeZero: true }],
    series: [...series, { label: s.er > 1 ? 'light line (filling)' : 'light line', x: fs, y: kLine, axis: 'b', color: '#9a8f7a', dash: [5, 4], width: 1.2 }],
    vlines: [{ value: s.f, label: `f = ${si(s.f, 'Hz', 3)}`, color: '#9a8f7a' }],
    markers: pr.beta > 0 ? [{ x: s.f, y: pr.beta, axis: 'b', label: `β = ${pr.beta.toPrecision(3)}` }] : [],
    xRange: [0, fMax],
  });

  // 2. attenuation vs frequency
  const atten = (m: Mode, mfc: number, z: number, f: number) => {
    const p = propagate(f, mfc, s.er, m.type);
    return { c: db(condLoss(m, p, z)), d: db(dielLoss(p, s.tanD)) };
  };
  const fLo = 1.03 * fc;
  const fHi = Math.max(3 * fc, 1.5 * s.f, rect ? 0 : 6 * dom.fc);
  const logs = (a: number, b: number, n = 160) => Array.from({ length: n }, (_, i) => a * (b / a) ** (i / (n - 1)));
  const fa = logs(fLo, fHi);
  const ref = s.f > fLo ? atten(md, fc, pz, s.f) : atten(md, fc, pz, 1.25 * fc);
  const scale = ref.c + ref.d >= 0.1 ? 1 : ref.c + ref.d >= 1e-3 ? 100 : 1000;
  const unit = scale === 1 ? 'dB/m' : scale === 100 ? 'dB/100 m' : 'dB/km';
  const sa = fa.map((f) => atten(md, fc, pz, f));
  const aSeries: GraphSpec['series'] = [
    { label: `${nm} total`, x: fa, y: sa.map((v) => (v.c + v.d) * scale), axis: 'a', width: 2.4 },
    { label: `${nm} conductor`, x: fa, y: sa.map((v) => v.c * scale), axis: 'a', color: '#4f8a8b', dash: [6, 3], width: 1.4 },
  ];
  if (s.tanD > 0) aSeries.push({ label: `${nm} dielectric`, x: fa, y: sa.map((v) => v.d * scale), axis: 'a', color: '#c47b17', width: 1.4 });
  if (!rect) {
    // the classic comparison in a round pipe: TE₁₁, TM₀₁ and the low-loss TE₀₁ (conductor loss)
    const cmp: [ModeType, number, number, string][] = [['TE', 1, 1, '#6b5b95'], ['TM', 0, 1, '#2f7d4f'], ['TE', 0, 1, '#8b1e1e']].filter(([t, n, m]) => !(t === md.type && n === md.i && m === md.j)) as any;
    for (const [t, n, m, col] of cmp) {
      const mi = modeInfo('circ', { type: t, i: n, j: m }, { a: s.rad }, s.er);
      const xs = logs(1.05 * mi.fc, Math.max(fHi, 1.6 * mi.fc), 120);
      aSeries.push({ label: `${mi.name} conductor`, x: xs, y: xs.map((f) => atten(mi, mi.fc, mi.p!, f).c * scale), axis: 'a', color: col, width: 1.1, dash: [2, 3] });
    }
  }
  const vl: GraphSpec['vlines'] = [{ value: s.f, label: `f = ${si(s.f, 'Hz', 3)}`, color: '#9a8f7a' }];
  const nxt = low.find((x) => x.kc > dom.kc * (1 + 1e-12));
  if (nxt && nxt.fc > fLo && nxt.fc < fHi) vl.push({ value: nxt.fc, label: `${nxt.name} cuts in`, color: '#8b1e1e', dash: [5, 4] });
  const opA = pr.beta > 0 && s.f >= fLo ? atten(md, fc, pz, s.f) : null;
  out.push({
    id: 'attenuation',
    title: 'Attenuation vs frequency',
    subtitle: rect ? `${nm}, smooth walls` : `${nm} and the classic round-guide modes, smooth walls`,
    x: { label: 'Frequency', unit: 'Hz', log: fHi / fLo > 10 },
    y: [{ id: 'a', label: 'Attenuation', unit, log: true }],
    series: aSeries,
    vlines: vl,
    markers: opA ? [{ x: s.f, y: (opA.c + opA.d) * scale, axis: 'a', label: `${((opA.c + opA.d) * scale).toPrecision(3)} ${unit}` }] : [],
  });

  // 3. guide wavelength and impedance
  const g0 = 1.02 * fc;
  const g1 = Math.max(3 * fc, 1.3 * s.f);
  const fg = logs(g0, g1, 160);
  const pg = fg.map((f) => propagate(f, fc, s.er, md.type));
  const lgUnit = pg[pg.length - 1].lg >= 1 ? { k: 1, u: 'm' } : pg[pg.length - 1].lg >= 1e-3 ? { k: 1e3, u: 'mm' } : { k: 1e6, u: 'µm' };
  out.push({
    id: 'lg-z',
    title: 'λg and impedance',
    subtitle: nm,
    x: { label: 'Frequency', unit: 'Hz' },
    y: [
      { id: 'l', label: 'Wavelength', unit: lgUnit.u, includeZero: true },
      { id: 'z', label: `Z_${md.type}`, unit: 'Ω', side: 'right', includeZero: true },
    ],
    series: [
      { label: 'λg', x: fg, y: pg.map((p) => p.lg * lgUnit.k), axis: 'l', width: 2.2 },
      { label: 'λ in filling', x: fg, y: pg.map((p) => p.lambda * lgUnit.k), axis: 'l', dash: [5, 3], color: '#9a8f7a', width: 1.2 },
      { label: `Z_${md.type}`, x: fg, y: pg.map((p) => p.zw), axis: 'z', color: '#c47b17', width: 1.6 },
    ],
    vlines: s.f > g0 ? [{ value: s.f, label: `f = ${si(s.f, 'Hz', 3)}`, color: '#9a8f7a' }] : [],
    markers: s.f > g0 && pr.beta > 0 ? [{ x: s.f, y: pr.lg * lgUnit.k, axis: 'l', label: `λg = ${si(pr.lg, 'm', 3)}` }] : [],
  });
  return out;
}

export const def: CalcDef<WaveguideState> = {
  id: ID,
  version: '0.1.1',
  method:
    'Hollow rectangular or circular guide with a homogeneous filling: cutoff, β, λg, v_p, v_g, Z_TE/Z_TM and evanescent decay (Pozar, Microwave Engineering 4th ed., §3.1, §3.3, §3.4); conductor loss of any TE/TM mode by the power-loss method with smooth walls (Collin, Foundations for Microwave Engineering; Ramo–Whinnery–Van Duzer §8.4; Marcuvitz, Waveguide Handbook §2.2–2.3; = Pozar 3.96 and 3.133); dielectric loss k²tanδ/2β (Pozar 3.29); Bessel zeros by Miller recurrence and bisection (DLMF §3.6, §10.21; A&S Table 9.5) and an exact count of propagating modes. Solve-for uses the exact inverse of the cutoff relation.',
  fields,
  defaults,
  solve: {
    default: 'fc',
    analysis: 'fc',
    options: [
      { key: 'fc', label: 'Cutoff and λg from the size (analysis)' },
      { key: 'size', label: 'Size for a target cutoff' },
      { key: 'f', label: 'Frequency for a target λg' },
      { key: 'sizeLg', label: 'Size for a target λg at f' },
    ],
  },
  compute,
  sync: (s) => {
    const w = WR[s.wr];
    if (w && (Math.abs(w.a * IN - s.a) > 1e-9 * s.a || Math.abs(w.b * IN - s.b) > 1e-9 * s.b)) s.wr = 'Custom';
    const fl = FILLS[s.fill];
    if (fl && (Math.abs(fl.er - s.er) > 1e-12 || Math.abs(fl.tanD - s.tanD) > 1e-15)) s.fill = 'Custom';
    const mt = METALS[s.metal];
    if (mt && Math.abs(mt - s.sigma) > 1e-6 * mt) s.metal = 'Custom';
  },
  examples: [
    { id: 'wr90', label: 'WR-90 (X band) at 10 GHz, TE₁₀', state: defaults() },
    { id: 'pozar-3-1', label: 'Pozar ex. 3.1: PTFE-filled 10.7 × 4.3 mm guide at 15 GHz', state: { ...defaults(), wr: 'Custom', a: 10.7e-3, b: 4.3e-3, f: 15e9, fill: 'PTFE (Teflon)', er: 2.08, tanD: 0.0004, metal: 'Custom', sigma: 5.8e7 } },
    { id: 'design-a', label: 'Design: broad wall for a 6.5 GHz TE₁₀ cutoff (b = 15 mm, aluminium)', state: { ...defaults(), solveFor: 'size', wr: 'Custom', a: 25e-3, b: 15e-3, fc: 6.5e9, f: 9e9, metal: 'Aluminium', sigma: 3.816e7 } },
    { id: 'pozar-3-2', label: 'Pozar ex. 3.2: PTFE-filled round guide, a = 5 mm, gold, 14 GHz, 30 cm', state: { ...defaults(), shape: 'circ', rad: 5e-3, cn: 1, cm: 1, f: 14e9, fill: 'PTFE (Teflon)', er: 2.08, tanD: 0.0004, metal: 'Gold', sigma: 4.098e7, len: 0.3 } },
    { id: 'te01', label: 'Round guide, low-loss TE₀₁ at 60 GHz (a = 6 mm, 10 m, multimode)', state: { ...defaults(), shape: 'circ', rad: 6e-3, cn: 0, cm: 1, f: 60e9, len: 10 } },
    { id: 'vent', label: 'Below cutoff: 3 mm-radius vent cell at 10 GHz, 15 mm deep', state: { ...defaults(), shape: 'circ', rad: 3e-3, cn: 1, cm: 1, f: 10e9, metal: 'Aluminium', sigma: 3.816e7, len: 15e-3, lenUnit: 'mm' } },
  ],
};
