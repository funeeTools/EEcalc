/** Phase noise → jitter — calculator definition (inputs, solve-for, report). DOM-free. */

import type { CalcDef, CalcReport, GraphSpec, ResultItem, TableSpec } from '@/core/calc/types';
import { InputError, emptyReport, errorReport, failReport } from '@/core/calc/types';
import type { FieldSpec } from '@/core/form/form';
import { si } from '@/core/units';
import { U_FREQ } from '@/core/unitsets';
import { type PnPoint, type Segment, flatForJitter, integrate, jitterFromPhase, levelAt, phaseRms, snrFromJitter } from './model';

export const ID = 'rf/phase-noise-to-jitter';

export type SolveKey = 'jitter' | 'flat';

export interface PnState {
  solveFor: SolveKey;
  f0: number;
  f0Unit: string;
  profile: 'points' | 'flat';
  points: PnPoint[];
  /** flat SSB level, dBc/Hz */
  flat: number;
  fa: number;
  faUnit: string;
  fb: number;
  fbUnit: string;
  /** rms clock jitter (result, or the target when solving for the flat level) */
  jitter: number;
  fin: number;
  finUnit: string;
  /** ADC aperture jitter, s (added in RSS for the SNR) */
  tap: number;
}

/** A 100 MHz low-noise crystal oscillator, integrated over the 12 kHz – 20 MHz telecom band. */
export const defaults = (): PnState => ({
  solveFor: 'jitter',
  f0: 100e6,
  f0Unit: 'MHz',
  profile: 'points',
  points: [
    { f: 10, l: -95 },
    { f: 100, l: -125 },
    { f: 1e3, l: -148 },
    { f: 10e3, l: -160 },
    { f: 100e3, l: -165 },
    { f: 1e6, l: -168 },
    { f: 100e6, l: -168 },
  ],
  flat: -150,
  fa: 12e3,
  faUnit: 'kHz',
  fb: 20e6,
  fbUnit: 'MHz',
  jitter: 50e-15,
  fin: 200e6,
  finUnit: 'MHz',
  tap: 0,
});

const F_MAX = 1e12;
const fF = (f: number) => si(f, 'Hz', 4);
const fT = (t: number) => si(t, 's', 4);

function setProfile(v: string, s: any): void {
  // a level target only exists for a flat profile: back to the jitter analysis otherwise
  if (v === 'points' && s.solveFor === 'flat') s.solveFor = 'jitter';
}

const fields: FieldSpec[] = [
  {
    kind: 'section',
    title: 'Oscillator',
    fields: [
      { kind: 'number', key: 'f0', symbol: 'f₀', label: 'Carrier frequency', units: U_FREQ, unitKey: 'f0Unit', min: 1, max: F_MAX, help: 'Frequency of the clock or LO whose phase noise is given. The same phase error is less time at a higher frequency: σ_t = σ_φ / (2π f₀).' },
      { kind: 'select', key: 'profile', label: 'Phase noise given as', options: [{ value: 'points', label: 'Offset / level points' }, { value: 'flat', label: 'One flat level' }], apply: setProfile, help: 'A list of points from a datasheet or measurement, joined by straight lines on the log-log plot, or a single flat level over the whole band.' },
      {
        kind: 'list',
        key: 'points',
        visible: (_s, root) => root.profile === 'points',
        itemTitle: (it) => `${si(Number(it.f), 'Hz', 3)} offset`,
        addLabel: '+ Add point',
        minItems: 1,
        maxItems: 16,
        variant: 'sub',
        create: (prev) => (prev ? { f: Math.min(Number(prev.f) * 10, 1e11), l: Number(prev.l) } : { f: 1e3, l: -140 }),
        fields: [
          { kind: 'number', key: 'f', symbol: 'f_m', label: 'Offset', unit: 'Hz', min: 1e-3, max: 1e11, help: 'Offset from the carrier. Points are sorted by offset; two points at the same offset are refused.' },
          { kind: 'number', key: 'l', symbol: 'ℒ', label: 'Phase noise', suffix: 'dBc/Hz', min: -250, max: 0, limitNote: 'ℒ(f) is the noise in a 1 Hz band relative to the whole carrier; above 0 dBc/Hz the small-angle definition no longer means anything.', help: 'Single-sideband phase noise ℒ(f) at that offset.' },
        ],
      },
      { kind: 'number', key: 'flat', symbol: 'ℒ_0', label: 'Flat phase noise', suffix: 'dBc/Hz', min: -250, max: 0, solvable: true, visible: (s) => s.profile === 'flat', limitNote: 'ℒ(f) is the noise in a 1 Hz band relative to the whole carrier; above 0 dBc/Hz the small-angle definition no longer means anything.', help: 'One level over the whole integration band (a noise floor, or a mask). When solved: the flat level that gives the target jitter.' },
    ],
  },
  {
    kind: 'section',
    title: 'Integration band',
    fields: [
      { kind: 'number', key: 'fa', symbol: 'f_a', label: 'From offset', units: U_FREQ, unitKey: 'faUnit', min: 1e-3, max: F_MAX, help: 'Lower offset limit. 12 kHz for SONET/SDH and most telecom clocks; 1 kHz or 10 kHz for many ADC and SerDes specs. Slow wander below it is tracked by the receiving PLL or is not jitter.' },
      { kind: 'number', key: 'fb', symbol: 'f_b', label: 'To offset', units: U_FREQ, unitKey: 'fbUnit', min: 1e-3, max: F_MAX, help: 'Upper offset limit: 20 MHz for the telecom band, or about half the sampling rate for an ADC clock (wider noise aliases in).' },
      { kind: 'number', key: 'jitter', symbol: 'σ_t', label: 'RMS jitter', unit: 's', min: 1e-18, max: 1, solvable: true, help: 'RMS time jitter from the integrated phase noise. Solved by default; with one flat level, type a target here and click ◎ on the level.' },
    ],
  },
  {
    kind: 'section',
    title: 'Sampling ADC',
    fields: [
      { kind: 'number', key: 'fin', symbol: 'f_in', label: 'Input frequency', units: U_FREQ, unitKey: 'finUnit', min: 1, max: F_MAX, help: 'Frequency of the analog signal the clock samples (not the clock frequency). The jitter-limited SNR falls 20 dB per decade of it.' },
      { kind: 'number', key: 'tap', symbol: 't_ap', label: 'Aperture jitter', unit: 's', min: 0, max: 1e-6, help: 'The ADC’s own aperture jitter from its datasheet (40–100 fs for GSPS converters); 0 to leave it out. Adds in root-sum-square to the clock jitter.' },
    ],
  },
];

function finite(name: string, v: unknown): number {
  if (typeof v !== 'number' || !Number.isFinite(v)) throw new InputError(`${name} is not a number.`, [`${name} needs a finite number.`]);
  return v;
}

const JIT_EQ = { eq: 'σ_t = √(2 × ∫ ℒ(f) df) / (2π f₀)' };
const WHY = 'The rms jitter comes from the phase noise added up over the offset band, counting both sidebands, then turned from radians into seconds at the carrier frequency:';

export function compute(st: PnState): CalcReport {
  try {
    return run(st);
  } catch (e) {
    return { ...errorReport(ID, e), solveFor: st.solveFor };
  }
}

function run(st: PnState): CalcReport {
  const s: PnState = { ...st, points: (st.points ?? []).map((p) => ({ ...p })) };
  const solving = s.solveFor;
  if (solving !== 'jitter' && solving !== 'flat') throw new InputError(`Unknown solve-for choice "${String(solving)}".`, ['Click ◎ beside the rms jitter or the flat phase-noise level.']);
  if (s.profile !== 'points' && s.profile !== 'flat') throw new InputError('Phase noise must be given as points or as one flat level.', ['Choose how the phase noise is given in the Oscillator section.']);
  if (solving === 'flat' && s.profile !== 'flat') throw new InputError('Only a single flat phase-noise level can be solved for.', ['A list of points has no single level to solve for. Switch “Phase noise given as” to one flat level, or solve for the rms jitter.']);
  const f0 = finite('Carrier frequency', s.f0);
  const fa = finite('From offset', s.fa);
  const fb = finite('To offset', s.fb);
  const fin = finite('Input frequency', s.fin);
  const tap = finite('Aperture jitter', s.tap);
  if (!(f0 > 0)) throw new InputError('Carrier frequency must be more than 0.', [WHY, JIT_EQ, 'The carrier frequency turns the phase error into time.']);
  if (!(fin > 0)) throw new InputError('Input frequency must be more than 0.', ['The jitter-limited SNR depends on how fast the sampled signal changes, so it needs the input frequency.']);
  if (!(tap >= 0)) throw new InputError('Aperture jitter cannot be negative.', ['Enter the ADC’s aperture jitter from its datasheet, or 0 to leave it out.']);
  if (!(fa > 0)) throw new InputError('The lower integration offset must be more than 0.', ['Phase noise rises steeply towards the carrier, so the integral from 0 Hz has no finite value. Real specifications start at 1 Hz to 12 kHz.']);
  if (!(fb > fa))
    throw new InputError(`The upper integration offset (${fF(fb)}) must be above the lower one (${fF(fa)}).`, [WHY, JIT_EQ, 'The band is the range of offsets added up. To fix it, swap the two limits or raise the upper one.']);

  let pts: PnPoint[];
  if (s.profile === 'points') {
    if (!s.points.length) throw new InputError('The phase-noise profile has no points.', ['Add at least one offset and level from the datasheet or measurement.']);
    s.points.forEach((p, i) => {
      finite(`Point ${i + 1} offset`, p.f);
      finite(`Point ${i + 1} phase noise`, p.l);
      if (!(p.f > 0)) throw new InputError(`Point ${i + 1} offset must be more than 0.`, ['Offsets are measured from the carrier and plotted on a log axis, so they must be positive.']);
    });
    // an exact copy of a point (the list's duplicate button) is dropped; the same offset with two levels is an error
    pts = [...s.points].sort((a, b) => a.f - b.f).filter((p, i, a) => i === 0 || !(p.f === a[i - 1].f && p.l === a[i - 1].l));
    for (let i = 1; i < pts.length; i++)
      if (pts[i].f <= pts[i - 1].f * (1 + 1e-12)) throw new InputError(`Two points have the same offset (${fF(pts[i].f)}).`, ['Each offset can have only one level; the line between two points at the same offset would be vertical.', 'To fix it, remove one of them or correct its offset.']);
  } else {
    if (solving === 'flat') {
      const j = finite('RMS jitter', s.jitter);
      if (!(j > 0)) throw new InputError('The target rms jitter must be more than 0.', [WHY, JIT_EQ, 'Zero jitter would need no phase noise at all. Enter the jitter your system allows, such as 100 fs.']);
      s.flat = flatForJitter(j, f0, fa, fb);
      if (!(s.flat <= 1e-9))
        return failReport(ID, `The jitter target (${fT(j)}) is so large that the flat phase noise would be above 0 dBc/Hz (${s.flat.toFixed(1)} dBc/Hz).`, [WHY, JIT_EQ, `At ${fF(f0)} that jitter is ${(2 * Math.PI * f0 * j).toFixed(2)} rad of phase. Phase noise above 0 dBc/Hz has no meaning: the small-angle model behind ℒ(f) needs rms phase well below 1 rad.`, 'To fix it, lower the jitter target, the carrier frequency or the bandwidth.'], { solveFor: solving });
      if (!(s.flat >= -250 * (1 + 1e-12)))
        return failReport(ID, `The flat phase noise would be ${s.flat.toFixed(1)} dBc/Hz, below the lowest level this calculator accepts (−250 dBc/Hz).`, [WHY, JIT_EQ, 'To fix it, check the jitter target and the band for a missing or extra prefix (f, p, n).'], { solveFor: solving });
    }
    finite('Flat phase noise', s.flat);
    pts = [{ f: fa, l: s.flat }];
  }

  const { area, segments } = integrate(pts, fa, fb);
  const phi = phaseRms(area);
  const jit = jitterFromPhase(phi, f0);
  if (solving === 'jitter') {
    if (!(jit >= 1e-18 * (1 - 1e-9) && jit <= 1 + 1e-9))
      return failReport(ID, `The rms jitter would be ${jit < 1e-15 ? `${jit.toExponential(2)} s` : fT(jit)}, outside the range this calculator accepts (1 as to 1 s).`, [WHY, JIT_EQ, 'To fix it, check the phase-noise levels and the carrier frequency for a slip.'], { solveFor: solving });
    s.jitter = jit;
  }
  const aDb = 10 * Math.log10(area);
  const total = Math.sqrt(jit * jit + tap * tap);
  const snr = snrFromJitter(fin, total);
  const snrClk = snrFromJitter(fin, jit);
  const lEq = 10 * Math.log10(area / (fb - fa));

  const report: CalcReport = { ...emptyReport(ID), solveFor: solving };
  const item = (key: string, label: string, value: number | null, unit: string, display: string, extra: Partial<ResultItem> = {}): ResultItem => ({ key, label, value, unit, display, ...extra });
  const R: ResultItem[] = [];
  if (solving === 'flat') R.push(item('flat', 'Flat phase noise', s.flat, 'dBc/Hz', `${s.flat.toFixed(2)} dBc/Hz`, { symbol: 'ℒ_0', solved: true, primary: true, note: `for ${fT(jit)} rms over ${fF(fa)} – ${fF(fb)}` }));
  else R.push(item('jitter', 'RMS jitter', jit, 's', fT(jit), { symbol: 'σ_t', solved: true, primary: true, note: `${fF(fa)} – ${fF(fb)} at ${fF(f0)}` }));
  R.push(
    item('phiDeg', 'RMS phase error', (phi * 180) / Math.PI, '°', `${((phi * 180) / Math.PI).toPrecision(4)}°`, { symbol: 'σ_φ', primary: true, note: `${phi.toPrecision(4)} rad` }),
    item('aDb', 'Integrated phase noise', aDb, 'dBc', `${aDb.toFixed(2)} dBc`, { symbol: 'A', primary: true, note: `SSB area · ${(aDb + 10 * Math.log10(2)).toFixed(2)} dBc both sidebands` }),
    item('snr', 'Jitter-limited SNR', snr, 'dB', `${snr.toFixed(2)} dB`, { symbol: 'SNR_j', primary: true, note: `full-scale sine at ${fF(fin)}${tap > 0 ? ` · with ${fT(tap)} aperture` : ''}` }),
  );
  if (solving === 'flat') R.push(item('jitterAt', 'RMS jitter', jit, 's', fT(jit), { symbol: 'σ_t', group: 'Phase and jitter' }));
  R.push(
    item('phiRad', 'RMS phase (rad)', phi, 'rad', `${phi.toPrecision(5)} rad`, { symbol: 'σ_φ', group: 'Phase and jitter' }),
    item('aDsb', 'Integrated, both sidebands', aDb + 10 * Math.log10(2), 'dBc', `${(aDb + 10 * Math.log10(2)).toFixed(2)} dBc`, { symbol: '2A', group: 'Phase and jitter', note: '10·log₁₀ σ_φ²' }),
    item('lEq', 'Equivalent flat level', lEq, 'dBc/Hz', `${lEq.toFixed(2)} dBc/Hz`, { group: 'Phase and jitter', note: 'same area spread evenly over the band' }),
    item('jitUi', 'Jitter in clock periods', jit * f0, 'UI', `${(jit * f0 * 1e3).toPrecision(4)} mUI`, { group: 'Phase and jitter' }),
    item('snrClk', 'SNR from clock alone', snrClk, 'dB', `${snrClk.toFixed(2)} dB`, { group: 'Sampling ADC' }),
    item('totalJ', 'Total sampling jitter', total, 's', fT(total), { symbol: '√(σ_t² + t_ap²)', group: 'Sampling ADC' }),
    item('enob', 'Jitter-limited ENOB', (snr - 1.7609) / 6.0206, 'bits', `${((snr - 1.7609) / 6.0206).toFixed(2)} bits`, { group: 'Sampling ADC', note: '(SNR − 1.76)/6.02' }),
  );
  report.results = R;

  // ── warnings and notes
  const W = report.warnings;
  if (s.profile === 'points') {
    if (fa < pts[0].f) W.push(`The band starts at ${fF(fa)}, below the first point (${fF(pts[0].f)}): the level there is held at ${pts[0].l} dBc/Hz, which underestimates the close-in noise of a real oscillator. Add a point at or below the lower limit.`);
    if (fb > pts[pts.length - 1].f) W.push(`The band ends at ${fF(fb)}, above the last point (${fF(pts[pts.length - 1].f)}): the level is held flat at ${pts[pts.length - 1].l} dBc/Hz out there. Check the noise floor of the oscillator or its output buffer.`);
  }
  if (phi > 0.2) W.push(`The rms phase (${phi.toFixed(2)} rad) is not small: ℒ(f) ≈ S_φ/2 and the jitter formula assume rms phase well below 1 rad, so the result overstates the accuracy. Narrow the band or check the levels.`);
  if (fb > f0 / 2) W.push(`The upper limit (${fF(fb)}) is above half the carrier frequency (${fF(f0 / 2)}): offsets beyond that are not phase noise of this carrier in the usual sense. Limit the band to below f₀/2.`);
  if (2 * Math.PI * fin * total >= 1) W.push('The jitter is so large compared with the input period that the SNR is 0 dB or less: the small-jitter SNR formula no longer applies.');
  report.notes.push('Spurs are not included: integrate them separately (a spur of S dBc adds 2·10^(S/10) rad² to σ_φ²).');
  report.notes.push('ℒ(f) is joined by straight lines on log-log axes between the points and integrated exactly on each segment.');
  report.notes.push('RMS (phase) jitter only; for peak-to-peak jitter at a bit error ratio and period jitter, see the Clock jitter page.');

  report.summary = `${fF(f0)} carrier · ${fF(fa)} – ${fF(fb)} → A = ${aDb.toFixed(1)} dBc, σ_φ = ${((phi * 180) / Math.PI).toPrecision(3)}°, σ_t = ${fT(jit)}`;
  report.details = { area, aDb, phi, jitter: jit, total, snr, lEq, points: pts, segments, fa, fb, f0 };
  report.tables = [segTable(segments, area, f0)];
  report.graphs = graphs(s, pts, fa, fb, f0);
  return report;
}

function segTable(segs: Segment[], area: number, f0: number): TableSpec {
  let cum = 0;
  const rows = segs.map((g) => {
    cum += g.area;
    return { f0: g.f0, f1: g.f1, l0: g.l0, l1: g.l1, slope: g.slope, area: g.area, share: (g.area / area) * 100, cum: jitterFromPhase(phaseRms(cum), f0) };
  });
  return {
    id: 'segments',
    title: 'Contribution of each segment',
    columns: [
      { key: 'f0', label: 'From', unit: 'Hz' },
      { key: 'f1', label: 'To', unit: 'Hz' },
      { key: 'l0', label: 'ℒ start', unit: 'dBc/Hz' },
      { key: 'l1', label: 'ℒ end', unit: 'dBc/Hz' },
      { key: 'slope', label: 'Slope', unit: 'dB/dec' },
      { key: 'share', label: 'Share of σ_φ²', unit: '%' },
      { key: 'cum', label: 'Jitter so far', unit: 's' },
    ],
    rows,
    display: rows.map((r) => ({ f0: fF(r.f0), f1: fF(r.f1), l0: r.l0.toFixed(1), l1: r.l1.toFixed(1), slope: r.slope.toFixed(1), area: r.area.toExponential(3), share: r.share.toFixed(1), cum: fT(r.cum) })),
    note: 'Each segment is a power law between two profile points (or a band edge), integrated exactly. Jitter so far: from the lower limit up to the end of the row.',
  };
}

function logspace(a: number, b: number, n: number): number[] {
  return Array.from({ length: n }, (_, i) => a * (b / a) ** (i / (n - 1)));
}

function graphs(s: PnState, pts: PnPoint[], fa: number, fb: number, f0: number): GraphSpec[] {
  const lo = Math.min(fa, pts[0].f) / 3;
  const hi = Math.max(fb, pts[pts.length - 1].f) * 3;
  const all = logspace(lo, hi, 241);
  const inside = [fa, ...all.filter((f) => f > fa && f < fb), ...pts.map((p) => p.f).filter((f) => f > fa && f < fb), fb].sort((a, b) => a - b);
  const g1: GraphSpec = {
    id: 'profile',
    title: 'Phase-noise profile',
    subtitle: 'ℒ(f), log-log straight lines between the points; heavy line = integrated band',
    x: { label: 'Offset from carrier', unit: 'Hz', log: true },
    y: [{ id: 'l', label: 'ℒ(f)', unit: 'dBc/Hz' }],
    series: [
      { label: 'Profile', x: all, y: all.map((f) => levelAt(pts, f)), axis: 'l', width: 1.2, color: '#9a8f7a', dash: [4, 3] },
      { label: 'Integrated band', x: inside, y: inside.map((f) => levelAt(pts, f)), axis: 'l', width: 3, color: '#1f4e5f' },
    ],
    vlines: [
      { value: fa, label: `f_a ${si(fa, 'Hz', 3)}`, color: '#4f8a8b' },
      { value: fb, label: `f_b ${si(fb, 'Hz', 3)}`, color: '#4f8a8b' },
    ],
    markers: s.profile === 'points' ? pts.map((p) => ({ x: p.f, y: p.l, axis: 'l', label: '' })) : [],
    legend: 'below',
  };
  // cumulative jitter from fa to f
  const fx = logspace(fa, fb, 161);
  const cum = fx.map((f) => (f <= fa ? 0 : jitterFromPhase(phaseRms(integrate(pts, fa, f).area), f0)));
  const g2: GraphSpec = {
    id: 'cumulative',
    title: 'Jitter vs upper limit',
    subtitle: 'RMS jitter integrated from f_a up to each offset',
    x: { label: 'Upper integration limit', unit: 'Hz', log: true },
    y: [{ id: 'j', label: 'RMS jitter', unit: 's', includeZero: true }],
    series: [{ label: 'σ_t(f_a … f)', x: fx, y: cum, axis: 'j', width: 2.2, color: '#1f4e5f' }],
    markers: [{ x: fb, y: cum[cum.length - 1], axis: 'j', label: si(cum[cum.length - 1], 's', 3) }],
    legend: 'below',
  };
  return [g1, g2];
}

export const def: CalcDef<PnState> = {
  id: ID,
  version: '0.1.0',
  method: 'σ_φ = √(2∫ℒ(f)df) over the offset band, σ_t = σ_φ/(2π f₀) (ADI MT-008; TI SNAA334); ℒ(f) piecewise linear on log-log axes, each power-law segment integrated exactly, held flat beyond the end points; jitter-limited SNR = −20 log₁₀(2π f_in σ) with ADC aperture jitter in RSS; flat level for a target jitter by the exact inverse.',
  fields,
  defaults,
  solve: {
    options: [
      { key: 'jitter', label: 'RMS jitter' },
      { key: 'flat', label: 'Flat phase-noise level' },
    ],
    default: 'jitter',
    analysis: 'jitter',
  },
  load: (raw) => {
    const d = defaults();
    if (!raw || typeof raw !== 'object') return d;
    const s = { ...d, ...(raw as object) } as PnState;
    if (s.solveFor !== 'jitter' && s.solveFor !== 'flat') s.solveFor = 'jitter';
    if (s.profile !== 'points' && s.profile !== 'flat') s.profile = 'points';
    if (!Array.isArray(s.points) || !s.points.length) s.points = d.points;
    for (const k of Object.keys(d) as (keyof PnState)[]) if (typeof d[k] === 'number' && (typeof s[k] !== 'number' || !Number.isFinite(s[k] as number))) (s as any)[k] = d[k];
    return s;
  },
  sync: (s) => {
    if (s.profile === 'points' && s.solveFor === 'flat') s.solveFor = 'jitter';
  },
  compute,
  examples: [
    { id: 'default', label: '100 MHz XO, 12 kHz – 20 MHz telecom band', state: defaults() },
    { id: 'ti-snaa334', label: 'TI SNAA334: 86 fs at a 5 GHz clock ↔ −51 dBc (both sidebands)', state: { ...defaults(), solveFor: 'flat', profile: 'flat', f0: 5e9, f0Unit: 'GHz', fa: 1e3, faUnit: 'kHz', fb: 2.5e9, fbUnit: 'GHz', jitter: 86e-15, fin: 4e9, finUnit: 'GHz', tap: 50e-15 } },
    { id: 'flat-floor', label: 'Flat −150 dBc/Hz floor, 156.25 MHz, 12 kHz – 20 MHz', state: { ...defaults(), solveFor: 'jitter', profile: 'flat', flat: -150, f0: 156.25e6, f0Unit: 'MHz', fa: 12e3, faUnit: 'kHz', fb: 20e6, fbUnit: 'MHz', fin: 100e6, finUnit: 'MHz', tap: 0 } },
    { id: 'pll-adc', label: 'PLL at 3 GHz clocking an ADC at 1.5 GHz input', state: { ...defaults(), solveFor: 'jitter', profile: 'points', f0: 3e9, f0Unit: 'GHz', points: [{ f: 1e3, l: -100 }, { f: 10e3, l: -108 }, { f: 100e3, l: -110 }, { f: 1e6, l: -130 }, { f: 10e6, l: -150 }, { f: 100e6, l: -156 }, { f: 1e9, l: -156 }], fa: 1e3, faUnit: 'kHz', fb: 1.5e9, fbUnit: 'GHz', fin: 1.5e9, finUnit: 'GHz', tap: 50e-15 } },
    { id: 'close-in', label: 'Same XO from 10 Hz: close-in noise dominates', state: { ...defaults(), fa: 10, faUnit: 'Hz' } },
  ],
};
