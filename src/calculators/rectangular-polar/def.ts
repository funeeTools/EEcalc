/** Rectangular ↔ polar converter — calculator definition (inputs, report). DOM-free. */

import type { CalcDef, CalcReport, GraphSpec, ResultItem } from '@/core/calc/types';
import { InputError, emptyReport, errorReport } from '@/core/calc/types';
import type { FieldSpec, NumberField } from '@/core/form/form';
import { U_FREQ } from '@/core/unitsets';
import { si } from '@/core/units';
import { fmtNum } from '@/calculators/angle-units/def';
import { type AngleRange, normDeg, quadrantOf, reciprocal, toPolar, toRect } from './model';

export const ID = 'unit-conversion/rectangular-polar';

export type Given = 'rect' | 'deg' | 'rad';

export interface RpState {
  /** 'complex': a plain complex number; 'impedance': R + jX in ohms, with admittance and L/C equivalents */
  quantity: 'complex' | 'impedance';
  /** which form is typed: rectangular, or polar with the angle in degrees or radians */
  given: Given;
  a: number;
  b: number;
  mag: number;
  deg: number;
  rad: number;
  range: AngleRange;
  /** frequency for the impedance equivalents, Hz */
  f: number;
  fUnit: string;
}

export const defaults = (): RpState => ({
  quantity: 'complex',
  given: 'rect',
  a: 3,
  b: 4,
  mag: 5,
  deg: 53.130102354156,
  rad: 0.927295218002,
  range: 'pm180',
  f: 1e6,
  fUnit: 'MHz',
});

/** Largest part or magnitude accepted (a typo guard; the maths has no limit). */
const LIM = 1e15;
/** Largest angle accepted: a million turns (as the angle converter), so the normalised angle keeps its digits. */
const ANG_LIM = 360e6;

const imp = (s: any) => s.quantity === 'impedance';

const rectField = (key: 'a' | 'b', symbol: string, label: string, help: string): NumberField => ({
  kind: 'number', key, symbol, label, min: -LIM, max: LIM, help, digits: 12,
  solvable: true,
  solvedWhen: (_s, root) => root.given !== 'rect',
  onSolve: (_s, root) => (root.given = 'deg'),
  onUnsolve: (_s, root) => (root.given = 'rect'),
});

const fields: FieldSpec[] = [
  {
    kind: 'section',
    title: 'Number',
    fields: [
      {
        kind: 'select', key: 'quantity', label: 'Treat as', structural: true,
        options: [{ value: 'complex', label: 'Complex number' }, { value: 'impedance', label: 'Impedance R + jX (Ω)' }],
        help: 'Impedance adds the admittance, Q, power factor and the series and parallel L or C at a frequency.',
      },
      { kind: 'select', key: 'range', label: 'Angle range', options: [{ value: 'pm180', label: '−180° … +180°' }, { value: '0to360', label: '0° … 360°' }], help: 'Range for computed angles. The two describe the same direction: −90° is 270°.' },
    ],
  },
  {
    kind: 'section',
    title: 'Rectangular form',
    fields: [
      rectField('a', 'a', 'Real part', 'a in z = a + jb; for an impedance, the resistance R in ohms.'),
      rectField('b', 'b', 'Imaginary part', 'b in z = a + jb; for an impedance, the reactance X in ohms: positive X is inductive, negative capacitive.'),
    ],
  },
  {
    kind: 'section',
    title: 'Polar form',
    fields: [
      {
        kind: 'number', key: 'mag', symbol: '|z|', label: 'Magnitude', min: 0, max: LIM, digits: 12,
        limitNote: 'A magnitude is a length, so it cannot be negative. A negative value usually means the angle is off by 180°: enter the positive magnitude and add 180° to the angle.',
        help: '|z| = √(a² + b²), the length of the phasor.',
        solvable: true,
        solvedWhen: (_s, root) => root.given === 'rect',
        onSolve: (_s, root) => (root.given = 'rect'),
        onUnsolve: (_s, root) => (root.given = 'deg'),
      },
      {
        kind: 'number', key: 'deg', symbol: 'θ', label: 'Angle (degrees)', suffix: '°', min: -ANG_LIM, max: ANG_LIM, digits: 12,
        help: 'Angle from the positive real axis, counter-clockwise positive. Any value is accepted; computed angles are shown in the chosen range.',
        solvable: true,
        solvedWhen: (_s, root) => root.given !== 'deg',
        onSolve: (_s, root) => (root.given = 'rect'),
        onUnsolve: (_s, root) => (root.given = 'deg'),
      },
      {
        kind: 'number', key: 'rad', symbol: 'θ', label: 'Angle (radians)', suffix: 'rad', min: (-ANG_LIM * Math.PI) / 180, max: (ANG_LIM * Math.PI) / 180, digits: 12,
        help: 'The same angle in radians (π rad = 180°).',
        solvable: true,
        solvedWhen: (_s, root) => root.given !== 'rad',
        onSolve: (_s, root) => (root.given = 'rect'),
        onUnsolve: (_s, root) => (root.given = 'rad'),
      },
    ],
  },
  {
    kind: 'section',
    title: 'Impedance',
    visible: imp,
    fields: [
      { kind: 'number', key: 'f', symbol: 'f', label: 'Frequency', units: U_FREQ, unitKey: 'fUnit', min: 1e-3, max: 1e12, limitNote: 'An inductance or capacitance only has a reactance at a frequency above 0 Hz; at DC the reactance of either is 0 or infinite.', help: 'Frequency at which X is turned into an equivalent inductance or capacitance.' },
    ],
  },
];

function finite(name: string, v: unknown): number {
  if (typeof v !== 'number' || !Number.isFinite(v)) throw new InputError(`${name} is not a number.`, [`${name} needs a finite number, such as 3, −4.5 or 1e-3.`]);
  return v;
}

/** "3 + j4", "3 − j4", "−j2", with ~10 significant digits. */
export function rectText(a: number, b: number, digits = 10): string {
  const fa = fmtNum(a, digits);
  const fb = fmtNum(Math.abs(b), digits);
  if (b === 0) return fa;
  if (a === 0) return `${b < 0 ? '−' : ''}j${fb}`;
  return `${fa} ${b < 0 ? '−' : '+'} j${fb}`;
}
/** A value just below 360° would print as “360°”: show more digits until it does not. */
const degText = (d: number | null, digits = 10) => (d == null ? 'not defined' : `${[digits, 15, 17].map((n) => fmtNum(d, n)).find((t) => t !== '360') ?? '359.99999999999994'}°`);

export interface Solved {
  a: number;
  b: number;
  mag: number;
  /** angle in degrees: the typed one when polar is given, else the normalised one; null for z = 0 */
  deg: number | null;
  rad: number | null;
  /** normalised angle in the chosen range (null for z = 0) */
  norm: number | null;
}

/** The four values from whichever form is typed. */
export function solveForms(s: RpState): Solved {
  const range: AngleRange = s.range === '0to360' ? '0to360' : 'pm180';
  if (s.given === 'rect') {
    const a = finite('Real part', s.a);
    const b = finite('Imaginary part', s.b);
    const p = toPolar(a, b, range);
    const ohm = s.quantity === 'impedance' ? ' Ω' : '';
    if (p.mag > LIM * (1 + 1e-12))
      throw new InputError(`The magnitude (${fmtNum(p.mag, 6).replace("e+", "e")}${ohm}) is more than this calculator accepts (${fmtNum(LIM, 3).replace("e+", "e")}${ohm}).`, [
        'The magnitude is the length of the phasor, √(a² + b²), so it is larger than either part.',
        `To fix it, keep the real and imaginary parts below about ${fmtNum(LIM / Math.SQRT2, 3).replace("e+", "e")} each, or scale both down by the same factor.`,
      ]);
    return { a, b, mag: p.mag, deg: p.deg, rad: p.deg == null ? null : (p.deg * Math.PI) / 180, norm: p.deg };
  }
  const mag = finite('Magnitude', s.mag);
  if (mag < 0) throw new InputError('Magnitude cannot be negative.', ['A magnitude is a length, so it cannot be negative. A negative value usually means the angle is off by 180°: enter the positive magnitude and add 180° to the angle.']);
  const deg = s.given === 'rad' ? (finite('Angle (radians)', s.rad) * 180) / Math.PI : finite('Angle (degrees)', s.deg);
  const rad = s.given === 'rad' ? s.rad : (deg * Math.PI) / 180;
  if (Math.abs(deg) > ANG_LIM * (1 + 1e-12))
    throw new InputError(`The angle (${fmtNum(deg / 360, 9)} turns) is more than this calculator accepts (a million turns either way).`, [
      'Only the direction matters for a complex number, so whole turns can be removed; at a million turns the remainder would lose its last digits.',
      'To fix it, subtract whole turns of 360° (2π rad) first.',
    ]);
  const { a, b } = toRect(mag, deg);
  return { a, b, mag, deg, rad, norm: mag === 0 ? null : normDeg(deg, range) };
}

export function compute(st: RpState): CalcReport {
  try {
    return run(st);
  } catch (e) {
    return errorReport(ID, e);
  }
}

function run(s: RpState): CalcReport {
  if (!['rect', 'deg', 'rad'].includes(s.given)) throw new InputError(`Unknown input form "${String(s.given)}".`, ['Type into the rectangular rows or the polar rows; the other form is then calculated.']);
  const v = solveForms(s);
  const isImp = s.quantity === 'impedance';
  const zero = v.mag === 0;
  const U = isImp ? 'Ω' : '';
  const num = (x: number, d = 10) => (isImp ? si(x, 'Ω', Math.min(d, 6)) : fmtNum(x, d));
  const fmtRect = (a: number, b: number) => (isImp ? `${si(a, 'Ω', 6)} ${b < 0 ? '−' : '+'} j${si(Math.abs(b), 'Ω', 6)}` : rectText(a, b));
  const polarStr = zero ? `0 (angle not defined)` : `${num(v.mag)} ∠ ${degText(v.norm)}`;
  const rect = s.given === 'rect';
  const report: CalcReport = { ...emptyReport(ID) };
  const R: ResultItem[] = [];
  const und = 'not defined (z = 0)';
  const item = (key: string, label: string, value: number | string | null, unit: string, display: string, extra: Partial<ResultItem> = {}): ResultItem => ({ key, label, value, unit, display, ...extra });

  if (rect) {
    R.push(item('mag', 'Magnitude', v.mag, U, num(v.mag, 12), { symbol: '|z|', primary: true, solved: true }));
    R.push(item('deg', 'Angle', v.deg, '°', zero ? und : degText(v.deg, 12), { symbol: 'θ', primary: true, solved: true, note: zero ? 'a zero phasor has no direction' : s.range === '0to360' ? '0° … 360°' : '−180° … +180°' }));
    R.push(item('rad', 'Angle (radians)', v.rad, 'rad', zero ? und : `${fmtNum(v.rad!, 12)} rad`, { symbol: 'θ', primary: true, solved: true, note: zero ? undefined : `${fmtNum(v.rad! / Math.PI, 8)}·π` }));
    R.push(item('a', 'Real part', v.a, U, num(v.a, 12), { symbol: 'a', group: 'Forms', note: 'input' }));
    R.push(item('b', 'Imaginary part', v.b, U, num(v.b, 12), { symbol: 'b', group: 'Forms', note: 'input' }));
  } else {
    R.push(item('a', 'Real part', v.a, U, num(v.a, 12), { symbol: 'a', primary: true, solved: true }));
    R.push(item('b', 'Imaginary part', v.b, U, num(v.b, 12), { symbol: 'b', primary: true, solved: true }));
    R.push(item('mag', 'Magnitude', v.mag, U, num(v.mag, 12), { symbol: '|z|', group: 'Forms', note: 'input' }));
    const other: Given = s.given === 'deg' ? 'rad' : 'deg';
    R.push(item(other, other === 'deg' ? 'Angle (degrees)' : 'Angle (radians)', other === 'deg' ? v.deg : v.rad, other === 'deg' ? '°' : 'rad', other === 'deg' ? `${fmtNum(v.deg!, 12)}°` : `${fmtNum(v.rad!, 12)} rad`, { symbol: 'θ', solved: true, group: 'Forms', note: 'as typed, not normalised' }));
  }
  R.push(item('rectForm', 'Rectangular', fmtRect(v.a, v.b), '', fmtRect(v.a, v.b), { primary: !rect, group: rect ? 'Forms' : undefined, tone: rect ? '' : 'solved' }));
  R.push(item('polarForm', 'Polar', polarStr, '', polarStr, { primary: rect, group: rect ? undefined : 'Forms', tone: rect ? 'solved' : '' }));
  R.push(item('expForm', 'Exponential', zero ? '0' : `${num(v.mag)} e^(j${fmtNum((v.norm! * Math.PI) / 180, 8)})`, '', zero ? '0' : `${num(v.mag, 8)} · e^(j ${fmtNum((v.norm! * Math.PI) / 180, 8)})`, { group: 'Forms' }));
  if (!rect) R.push(item('norm', 'Normalised angle', v.norm, '°', zero ? und : degText(v.norm, 12), { group: 'Forms', note: s.range === '0to360' ? '0° … 360°' : '−180° … +180°' }));
  else if (!zero) {
    const alt = normDeg(v.deg!, s.range === '0to360' ? 'pm180' : '0to360');
    R.push(item('altAngle', s.range === '0to360' ? 'Angle on ±180°' : 'Angle on 0–360°', alt, '°', degText(alt, 12), { group: 'Forms' }));
  }
  const q = quadrantOf(v.a, v.b);
  R.push(item('quadrant', 'Quadrant', q, '', zero ? 'origin' : q === 0 ? 'on an axis' : ['I', 'II', 'III', 'IV'][q - 1], { group: 'Forms' }));

  const rc = reciprocal(v.a, v.b);
  if (!isImp) {
    const g = 'Related numbers';
    R.push(item('conj', 'Conjugate z*', rectText(v.a, -v.b), '', `${rectText(v.a, -v.b)}${zero ? '' : ` = ${fmtNum(v.mag)} ∠ ${degText(v.norm == null ? null : normDeg(-v.norm, s.range))}`}`, { group: g }));
    R.push(item('recip', 'Reciprocal 1/z', rc ? rectText(rc.a, rc.b) : null, '', rc ? `${rectText(rc.a, rc.b)} = ${fmtNum(1 / v.mag)} ∠ ${degText(normDeg(-v.norm!, s.range))}` : und, { group: g }));
    R.push(item('magSq', '|z|²', v.mag * v.mag, '', fmtNum(v.mag * v.mag), { group: g }));
    R.push(item('magDb', '20·log₁₀|z|', zero ? null : 20 * Math.log10(v.mag), 'dB', zero ? '−∞ dB' : `${(20 * Math.log10(v.mag)).toFixed(4)} dB`, { group: g, note: 'magnitude as a voltage ratio' }));
  } else {
    const f = finite('Frequency', s.f);
    if (!(f > 0)) throw new InputError('Frequency must be more than 0.', ['An inductance or capacitance only has a reactance at a frequency above 0 Hz; at DC the reactance of either is 0 or infinite.']);
    const w = 2 * Math.PI * f;
    const g = 'Admittance Y = 1/Z';
    R.push(item('G', 'Conductance G', rc ? rc.a : null, 'S', rc ? si(rc.a, 'S', 6) : und, { group: g, symbol: 'G' }));
    R.push(item('B', 'Susceptance B', rc ? rc.b : null, 'S', rc ? si(rc.b, 'S', 6) : und, { group: g, symbol: 'B', note: rc ? (rc.b > 0 ? 'capacitive' : rc.b < 0 ? 'inductive' : '') : undefined }));
    R.push(item('Ymag', '|Y|', zero ? null : 1 / v.mag, 'S', zero ? 'infinite (short circuit)' : `${si(1 / v.mag, 'S', 6)} ∠ ${degText(normDeg(-v.norm!, s.range), 8)}`, { group: g }));
    const gs = `Series equivalent at ${si(f, 'Hz', 4)}`;
    const X = v.b;
    R.push(item('Ls', 'Series inductance', X > 0 ? X / w : null, 'H', X > 0 ? si(X / w, 'H', 5) : '— (X ≤ 0)', { group: gs, symbol: 'L_s' }));
    R.push(item('Cs', 'Series capacitance', X < 0 ? -1 / (w * X) : null, 'F', X < 0 ? si(-1 / (w * X), 'F', 5) : '— (X ≥ 0)', { group: gs, symbol: 'C_s' }));
    R.push(item('Q', 'Quality factor |X|/R', v.a !== 0 ? Math.abs(X) / Math.abs(v.a) : null, '', v.a !== 0 ? fmtNum(Math.abs(X) / Math.abs(v.a), 6) : X === 0 ? und : 'infinite (R = 0)', { group: gs, symbol: 'Q' }));
    R.push(item('pf', 'Power factor cos θ', zero ? null : v.a / v.mag, '', zero ? und : `${fmtNum(v.a / v.mag, 6)} ${X > 0 ? 'lagging' : X < 0 ? 'leading' : ''}`.trim(), { group: gs }));
    const gp = 'Parallel equivalent';
    const m2 = v.mag * v.mag;
    R.push(item('Rp', 'Parallel resistance', v.a !== 0 ? m2 / v.a : null, 'Ω', zero ? und : v.a !== 0 ? si(m2 / v.a, 'Ω', 6) : 'infinite (open)', { group: gp, symbol: 'R_p' }));
    R.push(item('Lp', 'Parallel inductance', X > 0 ? m2 / X / w : null, 'H', X > 0 ? si(m2 / X / w, 'H', 5) : '— (X ≤ 0)', { group: gp, symbol: 'L_p' }));
    R.push(item('Cp', 'Parallel capacitance', X < 0 ? -X / m2 / w : null, 'F', X < 0 ? si(-X / m2 / w, 'F', 5) : '— (X ≥ 0)', { group: gp, symbol: 'C_p' }));
    if (v.a < 0) report.warnings.push(`The resistance is negative (${si(v.a, 'Ω', 4)}): a passive part cannot have that. It does occur for active circuits (an oscillator’s negative-resistance port); otherwise check the sign of the real part.`);
    report.graphs.push(freqGraph(v.a, X, f));
  }
  report.results = R;
  if (zero) report.notes.push('z = 0 has no angle: every direction gives the same point. The angle rows show “—”.');
  report.summary = `${fmtRect(v.a, v.b)} = ${polarStr}${isImp ? ` · at ${si(s.f, 'Hz', 4)}` : ''}`;
  report.details = { ...v, reciprocal: rc };
  report.graphs.unshift(componentsGraph(v.mag, v.norm, s.range === '0to360' ? '0to360' : 'pm180', U));
  return report;
}

/** a = |z| cos θ and b = |z| sin θ as the angle turns at the current magnitude. */
function componentsGraph(mag: number, norm: number | null, range: AngleRange, U: string): GraphSpec {
  const lo = range === '0to360' ? 0 : -180;
  const xs = Array.from({ length: 361 }, (_, i) => lo + i);
  const m = mag === 0 ? 1 : mag;
  const pts = xs.map((x) => toRect(mag, x));
  return {
    id: 'components',
    title: 'Real and imaginary parts as the angle turns',
    subtitle: mag === 0 ? 'z = 0: both parts are 0 at every angle' : undefined,
    x: { label: 'Angle θ', unit: '°' },
    y: [{ id: 'y', label: 'Part', unit: U, min: -1.1 * m, max: 1.1 * m }],
    series: [
      { label: 'a = |z| cos θ', x: xs, y: pts.map((p) => p.a), axis: 'y', color: '#1f4e5f', width: 2 },
      { label: 'b = |z| sin θ', x: xs, y: pts.map((p) => p.b), axis: 'y', color: '#c47b17', width: 2 },
    ],
    vlines: norm == null ? [] : [{ value: norm, label: `θ = ${fmtNum(norm, 6)}°`, color: '#4f8a8b' }],
    markers: norm == null ? [] : [
      { x: norm, y: toRect(mag, norm).a, axis: 'y', color: '#1f4e5f' },
      { x: norm, y: toRect(mag, norm).b, axis: 'y', color: '#c47b17' },
    ],
    xRange: [lo, lo + 360],
  };
}

/** |Z| and phase of the series equivalent (R with the L or C that gives X at f) over four decades around f. */
function freqGraph(R: number, X: number, f: number): GraphSpec {
  const fs = Array.from({ length: 161 }, (_, i) => f * 10 ** (-2 + i / 40));
  const xAt = (fx: number) => (X > 0 ? (X * fx) / f : X < 0 ? (X * f) / fx : 0);
  const mags = fs.map((fx) => Math.hypot(R, xAt(fx)));
  const ph = fs.map((fx) => (Math.atan2(xAt(fx), R) * 180) / Math.PI);
  return {
    id: 'freq',
    title: `Series ${X > 0 ? 'R–L' : X < 0 ? 'R–C' : 'R'} equivalent against frequency`,
    x: { label: 'Frequency', unit: 'Hz', log: true },
    y: [
      { id: 'z', label: '|Z|', unit: 'Ω', log: mags.every((m) => m > 0) },
      { id: 'p', label: 'Phase', unit: '°', side: 'right', min: -90, max: 90 },
    ],
    series: [
      { label: '|Z|', x: fs, y: mags, axis: 'z', color: '#1f4e5f', width: 2 },
      { label: 'phase', x: fs, y: ph, axis: 'p', color: '#c47b17', width: 1.5, dash: [5, 4] },
    ],
    vlines: [{ value: f, label: `f = ${si(f, 'Hz', 4)}`, color: '#4f8a8b' }],
    markers: [{ x: f, y: Math.hypot(R, X), axis: 'z', color: '#2f7d4f' }],
    legend: 'below',
  };
}

export const def: CalcDef<RpState> = {
  id: ID,
  version: '0.1.1',
  method: 'z = a + jb = |z|∠θ with |z| = hypot(a, b), θ = atan2(b, a) normalised to ±180° or 0–360° (undefined for z = 0), a = |z| cos θ, b = |z| sin θ; impedance extras Y = 1/Z, L = X/ω, C = −1/(ωX), parallel R_p = |Z|²/R, X_p = |Z|²/X: Kreyszig, Advanced Engineering Mathematics §13.2; Nilsson & Riedel, Electric Circuits ch. 9.',
  fields,
  defaults,
  load: (raw) => {
    const d = defaults();
    if (!raw || typeof raw !== 'object') return d;
    const s = { ...d, ...(raw as object) } as RpState;
    if (!['rect', 'deg', 'rad'].includes(s.given)) s.given = 'rect';
    if (s.quantity !== 'complex' && s.quantity !== 'impedance') s.quantity = 'complex';
    if (s.range !== 'pm180' && s.range !== '0to360') s.range = 'pm180';
    for (const k of Object.keys(d) as (keyof RpState)[]) {
      if (typeof d[k] === 'number' && (typeof s[k] !== 'number' || !Number.isFinite(s[k] as number))) (s as any)[k] = d[k];
    }
    return s;
  },
  compute,
  controls: {
    given: (raw) => {
      if (!['rect', 'deg', 'rad'].includes(raw as string)) throw new Error('given must be rect, deg or rad');
      return raw;
    },
  },
  examples: [
    { id: 'default', label: '3 + j4 = 5 ∠ 53.13°', state: defaults() },
    { id: 'third-quadrant', label: '−1 − j1 = 1.414 ∠ −135° (atan2 quadrant)', state: { quantity: 'complex', given: 'rect', a: -1, b: -1, range: 'pm180' } },
    { id: 'polar-in', label: '10 ∠ 120° → −5 + j8.66 (polar in)', state: { quantity: 'complex', given: 'deg', mag: 10, deg: 120, range: 'pm180' } },
    { id: 'radians-360', label: '2 ∠ −π/2 rad, shown on 0–360°', state: { quantity: 'complex', given: 'rad', mag: 2, rad: -Math.PI / 2, range: '0to360' } },
    { id: 'impedance', label: 'Impedance 50 − j25 Ω at 10 MHz', state: { quantity: 'impedance', given: 'rect', a: 50, b: -25, range: 'pm180', f: 10e6, fUnit: 'MHz' } },
    { id: 'zero', label: 'z = 0: the angle is not defined', state: { quantity: 'complex', given: 'rect', a: 0, b: 0, range: 'pm180' } },
  ],
};
