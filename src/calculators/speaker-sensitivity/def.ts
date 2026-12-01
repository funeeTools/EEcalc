/** Loudspeaker sensitivity and SPL — calculator definition (inputs, solve-for, report). DOM-free. */

import type { CalcDef, CalcReport, GraphSpec, ResultItem } from '@/core/calc/types';
import { InputError, emptyReport, errorReport, failReport } from '@/core/calc/types';
import type { FieldSpec } from '@/core/form/form';
import { si } from '@/core/units';
import { U_OHM, withDefault } from '@/core/unitsets';
import { type SumMode, V_REF, base, distanceFor, powerFor, sensVFromW, sensWFromV, sineRatingFor, splAt, sumGain } from './model';

export const ID = 'audio/speaker-sensitivity';

type Solve = 'spl' | 'p' | 'd';
type SensAs = 'w' | 'v';

export interface SpkState {
  solveFor: Solve;
  /** Which sensitivity form is typed: per 1 W or per 2.83 V */
  sensAs: SensAs;
  /** dB SPL at 1 m for 1 W into the nominal impedance */
  sensW: number;
  /** dB SPL at 1 m for 2.83 V rms */
  sensV: number;
  /** Nominal impedance, Ω */
  z: number;
  /** Number of identical speakers, each fed P */
  n: number;
  sum: SumMode;
  /** Placement / boundary correction, dB */
  gb: number;
  /** Average electrical power per speaker, W */
  p: number;
  /** Listening distance, m */
  d: number;
  dUnit?: string;
  /** Average SPL at the listener, dB re 20 µPa */
  spl: number;
  /** Programme crest factor (peak/rms), dB */
  cf: number;
}

/** A 89 dB/W/m 8 Ω bookshelf speaker at 3 m on 5 W of programme with 15 dB peaks. */
export const defaults = (): SpkState => ({
  solveFor: 'spl',
  sensAs: 'w',
  sensW: 89,
  sensV: sensVFromW(89, 8),
  z: 8,
  n: 1,
  sum: 'power',
  gb: 0,
  p: 5,
  d: 3,
  dUnit: 'm',
  spl: splAt(89, 5, 3, 1, 'power', 0),
  cf: 15,
});

/** Distance units (exact: 1 ft = 0.3048 m). No miles: the core cannot move a solved value from mi to ft, and short
 * solved distances in miles were unreadable (harness); solved distances beyond 30 km show as > 99 999 ft (rare). Own table: listening distances are metres, not PCB millimetres. */
const U_DIST: Record<string, number> = { m: 1, cm: 1e-2, km: 1e3, ft: 0.3048 };

const P_MIN = 1e-6;
const P_MAX = 1e6;
const D_MIN = 0.01;
const D_MAX = 1e5;

const fields: FieldSpec[] = [
  {
    kind: 'section',
    title: 'Loudspeaker',
    fields: [
      {
        kind: 'select', key: 'sensAs', label: 'Sensitivity given as',
        options: [{ value: 'w', label: 'dB SPL at 1 W / 1 m' }, { value: 'v', label: 'dB SPL at 2.83 V / 1 m' }],
        // the same speaker in the other form (clamped to the box range, which only extreme impedances reach). The form
        // not typed is a plain result, not written back into its hidden box: 1 W and 2.83 V differ by +9.0 dB (1 Ω) to
        // −21.0 dB (1 kΩ), so a write-back could leave that box's range (harness flag).
        apply: (v: string, _s, r) => {
          const z = r.z > 0 ? r.z : 8;
          if (v === 'v' && Number.isFinite(r.sensW)) r.sensV = Math.min(150, Math.max(0, sensVFromW(r.sensW, z)));
          if (v === 'w' && Number.isFinite(r.sensV)) r.sensW = Math.min(150, Math.max(0, sensWFromV(r.sensV, z)));
        },
        help: 'Data sheets quote one of two: SPL for 1 W into the nominal impedance, or SPL for 2.83 V (1 W only into 8 Ω). A 4 Ω speaker draws 2 W at 2.83 V, so its 2.83 V figure is 3 dB higher than its 1 W figure.',
      },
      { kind: 'number', key: 'sensW', symbol: 'S_1W', label: 'Sensitivity', suffix: 'dB SPL', min: 0, max: 150, visible: (_s, r) => r.sensAs !== 'v', help: 'On-axis SPL at 1 m for 1 W into the nominal impedance. Hi-fi speakers are about 82–92 dB, PA cabinets 95–105 dB, horns over 105 dB.' },
      { kind: 'number', key: 'sensV', symbol: 'S_2.83V', label: 'Sensitivity', suffix: 'dB SPL', min: 0, max: 150, visible: (_s, r) => r.sensAs === 'v', help: 'On-axis SPL at 1 m for 2.83 V rms across the speaker.' },
      { kind: 'number', key: 'z', symbol: 'Z', label: 'Nominal impedance', units: withDefault(U_OHM, 'Ω'), unitKey: 'zUnit', min: 1, max: 1000, limitNote: 'Loudspeakers are rated from about 2 Ω (car audio) to a few hundred ohms (100 V line transformers aside); below 1 Ω the speaker would be a short circuit across the amplifier.', help: 'Rated impedance from the data sheet (usually 4, 6 or 8 Ω). It converts between the 1 W and 2.83 V sensitivities and gives the drive voltage.' },
      { kind: 'number', key: 'n', symbol: 'N', label: 'Number of speakers', min: 1, max: 1000, integer: true, help: 'Identical speakers, each fed the power P, all at about the listening distance.' },
      {
        kind: 'select', key: 'sum', label: 'Summation',
        options: [{ value: 'power', label: 'Uncorrelated: +10·log N' }, { value: 'coherent', label: 'In phase: +20·log N' }],
        visible: (_s, r) => r.n > 1,
        help: 'Uncorrelated signals, or one signal at high frequencies where the path differences scramble the phase, add in power. The same signal in phase (bass, closely spaced cabinets, listener about equidistant) adds in pressure.',
      },
      { kind: 'number', key: 'gb', symbol: 'G_b', label: 'Placement gain', suffix: 'dB', min: -20, max: 20, help: 'Correction for how the speaker is used compared with how it was measured: 0 dB as measured. Bass near a wall or in a corner gains up to +6 dB per boundary; use a negative value for off-axis listening.' },
    ],
  },
  {
    kind: 'section',
    title: 'Drive and listener',
    fields: [
      { kind: 'number', key: 'p', symbol: 'P', label: 'Power per speaker', unit: 'W', solvable: true, min: P_MIN, max: P_MAX, help: 'Average electrical power into each speaker (for a sine, its power). The amplifier rating needed for the peaks follows from the crest factor.' },
      { kind: 'number', key: 'd', symbol: 'd', label: 'Distance', units: U_DIST, unitKey: 'dUnit', unitFamily: 'none', solvable: true, min: D_MIN, max: D_MAX, help: 'From the speaker’s acoustic centre to the listener. The inverse-square law holds in the far field, from about 1 m (and a few cabinet sizes) out.' },
      { kind: 'number', key: 'spl', symbol: 'L', label: 'Average SPL', suffix: 'dB SPL', solvable: true, min: -200, max: 400, help: 'Average (rms) sound pressure level at the listener, dB re 20 µPa. Loud home listening 80–85 dB, a club or concert 100–105 dB.' },
      { kind: 'number', key: 'cf', symbol: 'CF', label: 'Crest factor', suffix: 'dB', min: 0, max: 40, limitNote: 'The crest factor is the ratio of a signal’s peak to its rms value; a peak is never below the rms, so it is 0 dB or more.', help: 'Peak-to-rms ratio of the programme: sine 3.01 dB, pink noise about 12 dB, compressed pop 8–12 dB, dynamic acoustic or film sound 15–20 dB. The peaks need this much more than the average.' },
    ],
  },
];

const fDb = (x: number, d = 1, u = 'dB') => `${x < 0 ? '−' : x > 0 && u === 'dB' ? '+' : ''}${Math.abs(x).toFixed(d)} ${u}`;
const fSpl = (x: number, d = 1) => `${x < 0 ? '−' : ''}${Math.abs(x).toFixed(d)} dB SPL`;
const fW = (p: number, d = 3) => si(p, 'W', d);
const fD = (m: number, d = 3) => si(m, 'm', d);

function finite(name: string, v: unknown): number {
  if (typeof v !== 'number' || !Number.isFinite(v)) throw new InputError(`${name} is not a number.`, [`${name} needs a finite number, such as 89, 8 or 3.`]);
  return v;
}

const LAW = 'The level at the listener is the sensitivity, plus the power above 1 W, minus the spreading loss from 1 m to the listening distance (6 dB per doubling), plus the gain of several speakers and the placement gain:';
const LAW_EQ = { eq: 'L = S_1W + 10·log₁₀(P / 1 W) − 20·log₁₀(d / 1 m) + G_N + G_b' };

export function compute(st: SpkState): CalcReport {
  try {
    return run(st);
  } catch (e) {
    return { ...errorReport(ID, e), solveFor: st.solveFor };
  }
}

function run(st: SpkState): CalcReport {
  const s: SpkState = { ...st };
  if (!['spl', 'p', 'd'].includes(s.solveFor)) throw new InputError(`Unknown solve-for choice "${String(s.solveFor)}".`, ['Click ◎ beside the power, the distance or the average SPL to choose what to solve for.']);
  const z = finite('Nominal impedance', s.z);
  if (!(z > 0)) throw new InputError('Nominal impedance must be more than 0.', ['The nominal impedance is the speaker’s rated impedance, usually 4, 6 or 8 Ω. A 0 Ω speaker would be a short circuit across the amplifier.']);
  const vForm = s.sensAs === 'v';
  const sW = vForm ? sensWFromV(finite('Sensitivity', s.sensV), z) : finite('Sensitivity', s.sensW);
  const n = finite('Number of speakers', s.n);
  if (!(n >= 1) || !Number.isInteger(n)) throw new InputError('Number of speakers must be a whole number of 1 or more.', ['The page adds up identical speakers, so it needs a count: 1 for a single speaker, 2 for a stereo pair or a stacked pair.']);
  const mode: SumMode = s.sum === 'coherent' ? 'coherent' : 'power';
  const gb = finite('Placement gain', s.gb);
  const cf = finite('Crest factor', s.cf);
  if (cf < 0) throw new InputError('Crest factor cannot be negative.', ['The crest factor is the ratio of a signal’s peak to its rms value, and a peak is never below the rms, so it is 0 dB or more: 3.01 dB for a sine, 12 dB for pink noise, 15–20 dB for dynamic music.']);
  const pIn = () => {
    const p = finite('Power per speaker', s.p);
    if (!(p > 0)) throw new InputError('Power per speaker must be more than 0.', ['With no electrical power the speaker makes no sound. Enter the average power fed to each speaker, for example 1 W.']);
    return p;
  };
  const dIn = () => {
    const d = finite('Distance', s.d);
    if (!(d > 0)) throw new InputError('Distance must be more than 0.', ['The distance runs from the speaker to the listener. At 0 m the inverse-square law would give an infinite level; it only holds from about 1 m out.']);
    return d;
  };
  const lIn = () => finite('Average SPL', s.spl);

  let p: number;
  let d: number;
  let L: number;
  if (s.solveFor === 'spl') {
    p = pIn();
    d = dIn();
    L = splAt(sW, p, d, n, mode, gb);
  } else if (s.solveFor === 'p') {
    d = dIn();
    L = lIn();
    p = powerFor(L, sW, d, n, mode, gb);
    const at = (q: number) => fW(q, 3);
    if (p > P_MAX * (1 + 1e-9)) return failReport(ID, `The target level (${fSpl(L)}) needs ${at(p)} per speaker, more than the ${at(P_MAX)} this calculator accepts.`, [LAW, LAW_EQ, `With these speakers at ${fD(d)} every 10 dB more level costs ten times the power: 1 W gives ${fSpl(splAt(sW, 1, d, n, mode, gb))}, so ${fSpl(L)} needs ${at(p)}.`, 'Lower the target level, move the listener closer, or use more sensitive or more speakers.'], { solveFor: s.solveFor });
    if (p < P_MIN * (1 - 1e-9)) return failReport(ID, `The target level (${fSpl(L)}) needs only ${at(p)} per speaker, less than the ${at(P_MIN)} this calculator accepts.`, [LAW, LAW_EQ, 'A target this low is reached with a vanishing amount of power. Check that the target level is in dB SPL and the distance in the unit shown.'], { solveFor: s.solveFor });
  } else {
    p = pIn();
    L = lIn();
    d = distanceFor(L, sW, p, n, mode, gb);
    const l1 = splAt(sW, p, 1, n, mode, gb);
    if (d < D_MIN * (1 - 1e-9)) return failReport(ID, `The target level (${fSpl(L)}) is more than these speakers reach even at 1 cm (${fSpl(splAt(sW, p, D_MIN, n, mode, gb))}).`, [LAW, LAW_EQ, `With ${fW(p)} per speaker the level at 1 m is ${fSpl(l1)}; going closer adds 6 dB per halving of the distance, and even 1 cm is not enough.`, `Raise the power per speaker (about ${fW(powerFor(L, sW, 1, n, mode, gb))} gives ${fSpl(L)} at 1 m) or lower the target.`], { solveFor: s.solveFor });
    if (d > D_MAX * (1 + 1e-9)) return failReport(ID, `The target level (${fSpl(L)}) is so low that the distance would be more than ${fD(D_MAX)}.`, [LAW, LAW_EQ, `With ${fW(p)} per speaker the level at 1 m is ${fSpl(l1)}, and it falls 6 dB per doubling of distance, so a level this far below it is only reached beyond ${fD(D_MAX)} — where air absorption and the ground would dominate anyway.`, 'Check the target level, or solve for the level at a given distance instead.'], { solveFor: s.solveFor });
  }
  s.p = p;
  s.d = d;
  s.spl = L;
  const sV = sensVFromW(sW, z);
  const gN = sumGain(n, mode);
  const cfLin = 10 ** (cf / 20);
  const lPk = L + cf;
  const rating = sineRatingFor(p, cf);
  const l1 = sW + 10 * Math.log10(p);
  const vrms = Math.sqrt(p * z);
  const pAtVref = (V_REF * V_REF) / z;

  const report: CalcReport = { ...emptyReport(ID), solveFor: s.solveFor };
  const { warnings, notes } = report;
  const item = (key: string, label: string, value: number | string | null, unit: string, display: string, extra: Partial<ResultItem> = {}): ResultItem => ({ key, label, value, unit, display, ...extra });
  const cards: Record<Solve, ResultItem> = {
    spl: item('spl', 'Average SPL at the listener', L, 'dB SPL', fSpl(L), { symbol: 'L', note: `at ${fD(d)}${n > 1 ? `, ${n} speakers` : ''}` }),
    p: item('p', 'Power per speaker', p, 'W', fW(p, 4), { symbol: 'P', note: `${si(vrms, 'V', 3)} rms average into ${si(z, 'Ω', 3)}` }),
    d: item('d', 'Distance', d, 'm', fD(d, 4), { symbol: 'd', note: `for ${fSpl(L)} average` }),
  };
  const order: Solve[] = [s.solveFor, ...(['spl', 'p', 'd'] as Solve[]).filter((k) => k !== s.solveFor)];
  const head: ResultItem[] = [{ ...cards[order[0]], primary: true, solved: true }];
  head.push(
    item('lPk', 'Peak SPL', lPk, 'dB SPL', fSpl(lPk), { symbol: 'L_pk', primary: true, note: `average + ${cf.toFixed(1)} dB crest factor` }),
    item('rating', 'Amplifier rating needed', rating, 'W', fW(rating), { symbol: 'P_amp', primary: true, note: `sine power per speaker, so the peaks just don't clip${n > 1 ? ` · ${fW(rating * n)} for all ${n}` : ''}` }),
  );
  const g = (name: string) => ({ group: name });
  const rest: ResultItem[] = order.slice(1).map((k) => ({ ...cards[k], ...g('Operating point') }));
  rest.push(
    item('vrms', 'Drive voltage (average)', vrms, 'V', `${si(vrms, 'V', 4)} rms`, { symbol: 'V', ...g('Operating point'), note: `peaks ${si(vrms * cfLin, 'V', 3)}` }),
    item('l1', 'SPL at 1 m, one speaker', l1, 'dB SPL', fSpl(l1), { symbol: 'L_1m', ...g('Operating point'), note: 'average, before distance and summation' }),
    item('pTotal', 'Total electrical power', p * n, 'W', fW(p * n), { ...g('Operating point'), note: n > 1 ? `${n} × ${fW(p)}` : 'one speaker' }),
  );
  const sensItems = [
    item('sensW', 'Sensitivity, 1 W / 1 m', sW, 'dB SPL', fSpl(sW, 2), { symbol: 'S_1W', ...g('Sensitivity') }),
    item('sensV', 'Sensitivity, 2.83 V / 1 m', sV, 'dB SPL', fSpl(sV, 2), { symbol: 'S_2.83V', ...g('Sensitivity') }),
  ];
  rest.push(
    ...(vForm ? sensItems : [sensItems[1], sensItems[0]]),
    item('pVref', 'Power at 2.83 V', pAtVref, 'W', fW(pAtVref, 4), { ...g('Sensitivity'), note: `into ${si(z, 'Ω', 3)}` }),
  );
  rest.push(
    item('bPower', 'Power above 1 W', 10 * Math.log10(p), 'dB', fDb(10 * Math.log10(p), 2), { ...g('Level budget') }),
    item('bDist', 'Spreading loss from 1 m', -20 * Math.log10(d), 'dB', fDb(-20 * Math.log10(d), 2), { ...g('Level budget'), note: '−6.02 dB per doubling of distance' }),
    item('gN', `Gain of ${n} speaker${n > 1 ? 's' : ''}`, gN, 'dB', fDb(gN, 2), { symbol: 'G_N', ...g('Level budget'), note: n > 1 ? (mode === 'coherent' ? 'in phase, 20·log N' : 'uncorrelated, 10·log N') : '' }),
    item('gb', 'Placement gain', gb, 'dB', fDb(gb, 2), { symbol: 'G_b', ...g('Level budget') }),
    item('headroom', 'Amplifier headroom over average', 10 * Math.log10(rating / p), 'dB', fDb(10 * Math.log10(rating / p), 2), { ...g('Level budget'), note: 'crest factor − 3.01 dB (sine)' }),
  );
  report.results = [...head, ...rest];

  // ── warnings and notes (each says what to do)
  if (d < 1) warnings.push(`At ${fD(d)} the listener is in the speaker’s near field, where the inverse-square law does not hold (sensitivity is referred to 1 m from far-field measurements). Treat the level as a rough estimate, or measure.`);
  if (sW > 120 || sW < 70) warnings.push(`A sensitivity of ${fSpl(sW)} per watt is outside the usual 70–120 dB range: check the reference (1 W or 2.83 V, 1 m) and that it is not a maximum SPL rating.`);
  // L_pk = L + CF is the peak pressure in dB re 20 µPa; 20·log₁₀(101 325 Pa / 20 µPa) = 194.1 dB is a peak of one
  // atmosphere, where the rarefaction would reach vacuum and air is far from linear
  if (lPk > 194) warnings.push(`The peak level (${fSpl(lPk)}) is above about 194 dB SPL, where the pressure swing would reach one atmosphere: sound in air is no longer linear there and the inverse-square model does not hold. Check the inputs.`);
  if (rating > 5000) warnings.push(`The peaks need ${fW(rating)} of amplifier per speaker: more than most single amplifier channels deliver. Use more speakers, more sensitive speakers, or move the listener closer.`);
  if (vForm && z < 7.5) notes.push(`A ${si(z, 'Ω', 3)} speaker draws ${fW(pAtVref, 3)} at 2.83 V, so its 1 W sensitivity is ${(sV - sW).toFixed(2)} dB below the 2.83 V figure.`);
  if (n > 1 && mode === 'coherent') notes.push(`In-phase summation (+${gN.toFixed(1)} dB) needs all ${n} speakers about equidistant, within a small fraction of a wavelength: true for bass from close-packed cabinets, not for treble, where the sum tends to +${(10 * Math.log10(n)).toFixed(1)} dB.`);
  if (d > 50) notes.push('Over long outdoor paths the air absorbs the high frequencies (ISO 9613-1) and wind and temperature gradients bend the sound; neither is included.');
  if (cf < 3.0103 - 1e-9) notes.push('A crest factor below 3.01 dB (a sine) means square-like signals: the amplifier then delivers more average power than its sine rating suggests, so check the speaker’s thermal rating.');
  notes.push(
    'Free-field inverse-square law, on axis: indoors, beyond the critical distance the reverberant field takes over and the level stops falling 6 dB per doubling.',
    'Sensitivity is a 1 kHz or band-averaged on-axis figure; it says nothing about how much power the speaker can take or about power compression at high levels.',
  );

  report.summary = `${fSpl(L)} average, ${fSpl(lPk)} peaks at ${fD(d)} · ${n} × ${fW(p)} · ${fSpl(sW)}/W/m, ${si(z, 'Ω', 3)}`;
  report.details = { sW, sV, gN, gb, base: base(sW, n, mode, gb), l1, lPk, rating, vrms, cfLin, p, d, spl: L };
  report.graphs = graphs(sW, n, mode, gb, p, d, L, cf, rating);
  return report;
}

function logspace(a: number, b: number, k: number): number[] {
  return Array.from({ length: k }, (_, i) => a * (b / a) ** (i / (k - 1)));
}
const withPt = (xs: number[], x: number) => (xs.includes(x) ? xs : [...xs, x].sort((a, b) => a - b));

function graphs(sW: number, n: number, mode: SumMode, gb: number, p: number, d: number, L: number, cf: number, rating: number): GraphSpec[] {
  const ps = withPt(logspace(Math.max(P_MIN, p / 1000), Math.min(P_MAX, Math.max(p, rating) * 100), 161), p);
  const vsP: GraphSpec = {
    id: 'spl-vs-power',
    title: 'SPL vs power',
    subtitle: `At ${fD(d)}; peaks sit ${cf.toFixed(1)} dB above the average`,
    x: { label: 'Average power per speaker', unit: 'W', log: true },
    y: [{ id: 'l', label: 'SPL', unit: 'dB SPL' }],
    series: [
      { label: 'Average', x: ps, y: ps.map((q) => splAt(sW, q, d, n, mode, gb)), axis: 'l', color: '#1f4e5f', width: 2.2 },
      { label: 'Peaks', x: ps, y: ps.map((q) => splAt(sW, q, d, n, mode, gb) + cf), axis: 'l', color: '#c47b17', width: 1.8, dash: [5, 4] },
    ],
    vlines: [{ value: rating, label: `amp ${fW(rating)}`, color: '#8b1e1e', dash: [5, 4] }],
    markers: [{ x: p, y: L, axis: 'l', label: fSpl(L) }],
  };
  const ds = withPt(logspace(Math.max(D_MIN, d / 10), Math.min(D_MAX, Math.max(d * 10, 10)), 161), d);
  const vsD: GraphSpec = {
    id: 'spl-vs-distance',
    title: 'SPL vs distance',
    subtitle: `${n > 1 ? `${n} × ` : ''}${fW(p)}, free field: −6 dB per doubling of distance`,
    x: { label: 'Distance', unit: 'm', log: true },
    y: [{ id: 'l', label: 'SPL', unit: 'dB SPL' }],
    series: [
      { label: 'Average', x: ds, y: ds.map((x) => splAt(sW, p, x, n, mode, gb)), axis: 'l', color: '#1f4e5f', width: 2.2 },
      { label: 'Peaks', x: ds, y: ds.map((x) => splAt(sW, p, x, n, mode, gb) + cf), axis: 'l', color: '#c47b17', width: 1.8, dash: [5, 4] },
    ],
    vlines: d >= 1 ? [] : [{ value: 1, label: 'near field below ~1 m', color: '#9a8f7a', dash: [2, 3] }],
    markers: [{ x: d, y: L, axis: 'l', label: fSpl(L) }],
  };
  return [vsP, vsD];
}

const known = <T extends string>(name: string, ok: readonly T[]) => (raw: unknown): T => {
  const v = String(raw) as T;
  if (!ok.includes(v)) throw new InputError(`${name} must be one of ${ok.map((o) => JSON.stringify(o)).join(', ')}.`, [`${name} accepts only ${ok.map((o) => JSON.stringify(o)).join(', ')}.`]);
  return v;
};

export const def: CalcDef<SpkState> = {
  id: ID,
  version: '0.1.1',
  method:
    'L = S_1W + 10·log₁₀ P − 20·log₁₀ d + G_N + G_b (free-field inverse-square law, JBL Sound System Design Reference Manual 1999 ch. 2; Beranek & Mellow, Acoustics 2012 ch. 4); S_2.83V = S_1W + 10·log₁₀(2.83²/Z); N speakers +10·log N (power sum) or +20·log N (in phase); amplifier sine rating for the programme peaks P·CF²/2.',
  fields,
  defaults,
  solve: {
    default: 'spl',
    analysis: 'spl',
    options: [
      { key: 'spl', label: 'SPL at the listener from power and distance' },
      { key: 'p', label: 'Power per speaker for a target SPL' },
      { key: 'd', label: 'Distance at which the target SPL is reached' },
    ],
  },
  controls: { sensAs: known('sensAs', ['w', 'v'] as const), sum: known('sum', ['power', 'coherent'] as const) },
  compute,
  examples: [
    { id: 'bookshelf', label: '89 dB/W/m bookshelf, 5 W at 3 m, 15 dB peaks (SPL)', state: defaults() },
    { id: 'jbl-30m', label: 'JBL manual: 113 dB horn, 1 W at 30 m → 83.5 dB SPL', state: { solveFor: 'spl', sensAs: 'w', sensW: 113, z: 8, n: 1, sum: 'power', gb: 0, p: 1, d: 30, dUnit: 'm', cf: 3.0103 } },
    { id: 'jbl-120m', label: 'JBL manual: 118 dB driver, 100 W at 120 m → 96 dB SPL', state: { solveFor: 'spl', sensAs: 'w', sensW: 118, z: 8, n: 1, sum: 'power', gb: 0, p: 100, d: 120, dUnit: 'm', cf: 3.0103 } },
    { id: 'pa-power', label: 'PA: 2 × 98 dB/2.83 V 4 Ω boxes, 96 dB SPL at 12 m (power)', state: { solveFor: 'p', sensAs: 'v', sensV: 98, z: 4, n: 2, sum: 'power', gb: 0, d: 12, dUnit: 'm', spl: 96, cf: 12 } },
    { id: 'sub-coherent', label: '4 stacked subwoofers in phase, 100 W each: reach of 110 dB', state: { solveFor: 'd', sensAs: 'w', sensW: 97, z: 8, n: 4, sum: 'coherent', gb: 6, p: 100, dUnit: 'm', spl: 110, cf: 12 } },
    { id: 'near-field', label: 'Desktop monitor at 0.6 m (near-field warning)', state: { solveFor: 'spl', sensAs: 'w', sensW: 85, z: 6, n: 1, sum: 'power', gb: 0, p: 0.5, d: 0.6, dUnit: 'cm', cf: 15 } },
  ],
};
