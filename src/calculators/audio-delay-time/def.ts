/** Audio delay time: loudspeaker alignment, samples, phase and tempo-synced delays — calculator definition. DOM-free. */

import type { CalcDef, CalcReport, GraphSpec, ResultItem, TableSpec } from '@/core/calc/types';
import { InputError, emptyReport, errorReport, failReport } from '@/core/calc/types';
import type { FieldSpec } from '@/core/form/form';
import { si } from '@/core/units';
import { type Feel, type NoteValue, FEEL_FACTOR, NOTE_QUARTERS, alignDelay, noteFactor, noteTime, phaseDeg, soundSpeed, tempoFor, wrap180 } from './model';

export const ID = 'audio/audio-delay-time';

export interface DelayState {
  solveFor: 'delay' | 'dMain' | 'dFill';
  dMain: number;
  dMainUnit: string;
  dFill: number;
  dFillUnit: string;
  offset: number;
  delay: number;
  fs: number;
  freq: number;
  /** which of tempo and note delay is typed: 'bpm' (note delay solved) or 'time' (tempo solved) */
  tempoBy: 'bpm' | 'time';
  bpm: number;
  note: NoteValue;
  feel: Feel;
  tNote: number;
  temp: number;
}

/** Delay tower 40 m in front of the stage, listener 60 m from the main PA (20 m from the tower), 10 ms precedence offset. */
export const defaults = (): DelayState => ({
  solveFor: 'delay',
  dMain: 60,
  dMainUnit: 'm',
  dFill: 20,
  dFillUnit: 'm',
  offset: 0.01,
  delay: 0.1266,
  fs: 48000,
  freq: 100,
  tempoBy: 'bpm',
  bpm: 120,
  note: '1/8',
  feel: 'dotted',
  tNote: 0.375,
  temp: 20,
});

/** Distances: metres to kilometres or feet (no mil, which the harness found unreadable). */
const U_M: Record<string, number> = { m: 1, km: 1e3, cm: 0.01, mm: 1e-3, ft: 0.3048, in: 0.0254 };
const DIST_NOTE = 'Distances run from 0 (the loudspeaker at the listener) to 2 km; sound needs about 6 s to travel that far, more than any sound system delays.';
const NOTE_OPTS: { value: NoteValue; label: string }[] = [
  { value: '1', label: 'Whole note' },
  { value: '1/2', label: 'Half note' },
  { value: '1/4', label: 'Quarter note (beat)' },
  { value: '1/8', label: 'Eighth note' },
  { value: '1/16', label: 'Sixteenth note' },
  { value: '1/32', label: 'Thirty-second note' },
];

const fields: FieldSpec[] = [
  {
    kind: 'section',
    title: 'Loudspeakers and listener',
    fields: [
      { kind: 'number', key: 'dMain', symbol: 'd_main', label: 'Main to listener', units: U_M, unitKey: 'dMainUnit', min: 0, max: 2000, solvable: true, limitNote: DIST_NOTE, help: 'Path length from the main loudspeaker (the one the delayed speaker is aligned to) to the listening position.' },
      { kind: 'number', key: 'dFill', symbol: 'd_fill', label: 'Delayed spk to listener', units: U_M, unitKey: 'dFillUnit', min: 0, max: 2000, solvable: true, limitNote: DIST_NOTE, help: 'Path length from the delayed loudspeaker (delay tower, front fill, under-balcony) to the same position. Set it to 0 to turn a distance into a time.' },
    ],
  },
  {
    kind: 'section',
    title: 'Delay',
    fields: [
      { kind: 'number', key: 'offset', symbol: 't_H', label: 'Precedence offset', unit: 's', min: 0, max: 0.05, limitNote: 'The precedence offset is a small extra delay of 0–50 ms; beyond about 30–40 ms the two arrivals are heard as an echo instead of one source.', help: 'Extra delay so the main system’s sound arrives first and the image stays on stage (Haas / precedence effect). Typically 5–20 ms; 0 for time-aligning drivers or subwoofers.' },
      { kind: 'number', key: 'delay', symbol: 't_d', label: 'Delay to set', unit: 's', min: -10, max: 10, solvable: true, help: 'The delay to set on the delayed loudspeaker’s processor. Negative: delay the main instead.' },
      { kind: 'select', key: 'fs', label: 'Sample rate', options: [44100, 48000, 88200, 96000, 192000].map((v) => ({ value: v, label: `${v / 1000} kHz` })), help: 'Sample rate of the DSP, for the delay in samples.' },
      { kind: 'number', key: 'freq', symbol: 'f', label: 'Phase at frequency', unit: 'Hz', min: 1, max: 1e5, help: 'Frequency at which the delay’s phase shift is shown, e.g. the crossover between subwoofer and tops.' },
    ],
  },
  {
    kind: 'section',
    title: 'Tempo-synced delay',
    fields: [
      { kind: 'number', key: 'bpm', symbol: 'BPM', label: 'Tempo', suffix: 'BPM', min: 20, max: 400, solvable: true, solvedWhen: (_s, root) => root.tempoBy === 'time', onSolve: (_s, root) => (root.tempoBy = 'time'), onUnsolve: (_s, root) => (root.tempoBy = 'bpm'), help: 'Beats (quarter notes) per minute. Click ◎ to work out the tempo from a note delay instead.', limitNote: 'Music runs from about 20 BPM (very slow) to 400 BPM; outside that a beat is no longer heard as a beat.' },
      // A note-value or feel switch changes what a typed note delay means: go back to the tempo (the last
      // solved tempo is already in the state), so the switch never lands on an out-of-range tempo (§5a).
      { kind: 'select', key: 'note', label: 'Note value', options: NOTE_OPTS, apply: (_v, _s, root) => (root.tempoBy = 'bpm') },
      { kind: 'select', key: 'feel', label: 'Feel', apply: (_v, _s, root) => (root.tempoBy = 'bpm'), options: [{ value: 'straight', label: 'Straight' }, { value: 'dotted', label: 'Dotted (× 1.5)' }, { value: 'triplet', label: 'Triplet (× 2/3)' }] },
      { kind: 'number', key: 'tNote', symbol: 't_note', label: 'Note delay', unit: 's', min: 1e-3, max: 60, solvable: true, solvedWhen: (_s, root) => root.tempoBy !== 'time', onSolve: (_s, root) => (root.tempoBy = 'bpm'), onUnsolve: (_s, root) => (root.tempoBy = 'time'), help: 'Delay time of the chosen note value at the tempo. Click ◎ on the tempo to type a delay and get the tempo.' },
    ],
  },
  {
    kind: 'section',
    title: 'Air',
    collapsed: true,
    fields: [{ kind: 'number', key: 'temp', symbol: 'T', label: 'Air temperature', suffix: '°C', min: -30, max: 50, help: 'Sets the speed of sound: 331.3 m/s at 0 °C, 343.2 m/s at 20 °C, about 0.6 m/s more per °C.', limitNote: 'Outdoor and indoor events run between about −30 °C and 50 °C.' }],
  },
];

const fT = (t: number, d = 4) => (Math.abs(t) < 1e-12 ? '0 s' : si(t, 's', d).replace('-', '−'));
const fM = (d: number, k = 4) => si(d, 'm', k).replace('-', '−');
const finite = (name: string, v: unknown): number => {
  if (typeof v !== 'number' || !Number.isFinite(v)) throw new InputError(`${name} is not a number.`, [`${name} needs a finite number.`]);
  return v;
};
const ALIGN = 'The delayed loudspeaker is nearer the listener than the main one, so its sound would arrive first. Delaying it by the travel-time difference plus a small precedence offset makes the main system’s sound arrive first, so the image stays on the main system:';
const ALIGN_EQ = { eq: 't_d = (d_main − d_fill) / c + t_H' };

export function compute(st: DelayState): CalcReport {
  try {
    return run(st);
  } catch (e) {
    return { ...errorReport(ID, e), solveFor: st.solveFor };
  }
}

function run(st: DelayState): CalcReport {
  const solveFor = st.solveFor === 'dMain' || st.solveFor === 'dFill' ? st.solveFor : 'delay';
  const temp = finite('Air temperature', st.temp);
  if (temp <= -273.15) throw new InputError(`Air temperature (${temp} °C) is below absolute zero.`, ['The speed of sound depends on the absolute air temperature, which cannot be below −273.15 °C.']);
  const c = soundSpeed(temp);
  const offset = finite('Precedence offset', st.offset);
  const fsr = finite('Sample rate', Number(st.fs));
  const f = finite('Phase at frequency', st.freq);
  if (!(fsr > 0)) throw new InputError('Sample rate must be more than 0.', ['The sample rate is how many samples per second the processor takes, such as 48 kHz.']);
  if (!(f > 0)) throw new InputError('Phase at frequency must be more than 0.', ['The phase of a delay is shown at one frequency, such as a 100 Hz crossover.']);
  let dMain = solveFor === 'dMain' ? NaN : finite('Main to listener', st.dMain);
  let dFill = solveFor === 'dFill' ? NaN : finite('Delayed spk to listener', st.dFill);
  let delay: number;
  if (solveFor === 'delay') delay = alignDelay(dMain, dFill, c, offset);
  else {
    delay = finite('Delay to set', st.delay);
    const dd = (delay - offset) * c; // path difference the delay accounts for
    if (solveFor === 'dMain') {
      dMain = dFill + dd;
      if (Math.abs(dMain) < 1e-9) dMain = 0; // float noise of an exact alignment
      if (dMain < 0)
        return failReport(ID, `The delay to set (${fT(delay, 3)}) is shorter than the precedence offset (${fT(offset, 3)}) by more than the delayed speaker's travel time, so the main speaker would have to be ${fM(-dMain, 3)} behind the listener.`, [
          ALIGN, ALIGN_EQ,
          `Solved for the main distance: dmain = dfill + (td − tH) c = ${fM(dFill, 3)} + (${fT(delay, 3)} − ${fT(offset, 3)}) × ${c.toFixed(1)} m/s = ${fM(dMain, 3)}, and a distance cannot be negative.`,
          `To fix it, enter a delay of at least ${fT(offset - dFill / c, 3)}, or a smaller precedence offset.`,
        ], { solveFor });
    } else {
      dFill = dMain - dd;
      if (Math.abs(dFill) < 1e-9) dFill = 0;
      if (dFill < 0)
        return failReport(ID, `The delay to set (${fT(delay, 3)}) is more than the main speaker's travel time plus the offset, so the delayed speaker would have to be ${fM(-dFill, 3)} behind the listener.`, [
          ALIGN, ALIGN_EQ,
          `Solved for the delayed speaker's distance: dfill = dmain − (td − tH) c = ${fM(dMain, 3)} − (${fT(delay, 3)} − ${fT(offset, 3)}) × ${c.toFixed(1)} m/s = ${fM(dFill, 3)}, and a distance cannot be negative.`,
          `To fix it, enter a delay of at most ${fT(dMain / c + offset, 3)}, or a longer main distance.`,
        ], { solveFor });
    }
    if (Math.max(dMain, dFill) > 2000)
      return failReport(ID, `The ${solveFor === 'dMain' ? 'main' : 'delayed'} speaker's distance would be ${fM(Math.max(dMain, dFill), 3)}, more than the 2 km this calculator accepts.`, [ALIGN, ALIGN_EQ, `A delay of ${fT(delay, 3)} corresponds to ${fM((delay - offset) * c, 3)} of path difference at ${c.toFixed(1)} m/s. Check that the delay is in milliseconds, not seconds.`], { solveFor });
  }
  if (Math.abs(delay) > 10)
    return failReport(ID, `The delay would be ${fT(delay, 3)}, more than the 10 s this calculator accepts.`, [ALIGN, ALIGN_EQ, 'Ten seconds is more than three kilometres of sound travel. Check the distances (metres, not millimetres).'], { solveFor });

  // ── tempo
  const note: NoteValue = NOTE_QUARTERS[st.note] ? st.note : '1/4';
  const feel: Feel = FEEL_FACTOR[st.feel] ? st.feel : 'straight';
  let bpm: number;
  let tNote: number;
  if (st.tempoBy === 'time') {
    tNote = finite('Note delay', st.tNote);
    if (!(tNote > 0)) throw new InputError('Note delay must be more than 0.', ['A note lasts a positive time; a dotted eighth at 120 BPM is 375 ms.']);
    bpm = tempoFor(tNote, note, feel);
    if (bpm < 20 || bpm > 400)
      return failReport(ID, `The tempo would be ${Number(bpm.toPrecision(4))} BPM, outside the 20–400 BPM this calculator accepts.`, [
        `A ${NOTE_OPTS.find((o) => o.value === note)!.label.toLowerCase()}${feel === 'straight' ? '' : ` (${feel})`} lasts ${noteFactor(note, feel)} beats, and one beat lasts 60 s divided by the tempo:`,
        { eq: 'BPM = 60 × beats / t_note' },
        `With a note delay of ${fT(tNote, 3)} the tempo comes out at ${Number(bpm.toPrecision(4))} BPM. Check the note value and feel, or the delay (milliseconds, not seconds).`,
      ], { solveFor });
  } else {
    bpm = finite('Tempo', st.bpm);
    if (!(bpm > 0)) throw new InputError('Tempo must be more than 0.', ['Tempo is beats per minute; 120 BPM is a common pop tempo.']);
    tNote = noteTime(bpm, note, feel);
  }

  const dd = dMain - dFill;
  const tMain = dMain / c;
  const tFill = dFill / c;
  const nExact = delay * fsr;
  const nSamp = Math.round(nExact);
  const phi = phaseDeg(delay, f);
  const lam = c / f;
  const quarter = 60 / bpm;

  const report: CalcReport = { ...emptyReport(ID), solveFor };
  const item = (key: string, label: string, value: number | string | null, unit: string, display: string, extra: Partial<ResultItem> = {}): ResultItem => ({ key, label, value, unit, display, ...extra });
  const cards: ResultItem[] = [
    item('delay', 'Delay to set', delay, 's', fT(delay), { symbol: 't_d', note: delay < 0 ? 'negative: delay the main instead' : `incl. ${fT(offset, 3)} offset` }),
    item('dMain', 'Main to listener', dMain, 'm', fM(dMain), { symbol: 'd_main' }),
    item('dFill', 'Delayed spk to listener', dFill, 'm', fM(dFill), { symbol: 'd_fill' }),
  ];
  const solvedCard = cards.find((x) => x.key === solveFor)!;
  report.results = [
    { ...solvedCard, solved: true, primary: true },
    ...(solveFor !== 'delay' ? [{ ...cards[0], key: 'delayCheck', primary: true }] : []),
    item('pathDiff', 'Path difference', dd, 'm', fM(dd), { symbol: 'Δd', primary: true, note: `${fT(dd / c, 4)} of travel` }),
    item('samples', `Samples at ${fsr / 1000} kHz`, nSamp, '', String(nSamp), { symbol: 'N', primary: true, note: `exact ${nExact.toFixed(2)}` }),
    item('phase', `Phase at ${si(f, 'Hz', 3)}`, wrap180(phi), '°', `${wrap180(phi).toFixed(1).replace('-', '−')}°`, { symbol: 'φ', primary: true, note: Math.abs(phi) >= 360 ? `${phi.toFixed(0).replace('-', '−')}° unwrapped` : 'of one period' }),
    ...cards.filter((x) => x.key !== solveFor && x.key !== 'delay').map((x) => ({ ...x, group: 'Propagation' })),
    item('c', 'Speed of sound', c, 'm/s', `${c.toFixed(2)} m/s`, { symbol: 'c', group: 'Propagation', note: `at ${temp} °C` }),
    item('tMain', 'Travel time, main', tMain, 's', fT(tMain), { group: 'Propagation' }),
    item('tFill', 'Travel time, delayed spk', tFill, 's', fT(tFill), { group: 'Propagation' }),
    item('perMetre', 'Delay per metre', 1 / c, 's', fT(1 / c), { group: 'Propagation', note: `${fM(c * 1e-3, 3)} per ms` }),
    item('sampleRes', 'One sample', 1 / fsr, 's', fT(1 / fsr, 3), { group: 'Digital', note: `${fM(c / fsr, 3)} of sound travel` }),
    item('roundErr', 'Rounding error', nSamp / fsr - delay, 's', fT(nSamp / fsr - delay, 3), { group: 'Digital', note: 'whole samples − exact' }),
    item('wavelength', `Wavelength at ${si(f, 'Hz', 3)}`, lam, 'm', fM(lam), { symbol: 'λ', group: 'Digital', note: `Δd = ${(dd / lam).toFixed(2)} λ` }),
    item('bpm', 'Tempo', bpm, 'BPM', `${Number(bpm.toPrecision(5))} BPM`, { symbol: 'BPM', group: 'Tempo', solved: st.tempoBy === 'time' }),
    item('tNote', 'Note delay', tNote, 's', fT(tNote, 5), { symbol: 't_note', group: 'Tempo', solved: st.tempoBy !== 'time', note: `${noteFactor(note, feel)} beats` }),
    item('quarter', 'One beat (quarter note)', quarter, 's', fT(quarter, 5), { group: 'Tempo' }),
    item('noteRate', 'Note rate', 1 / tNote, 'Hz', si(1 / tNote, 'Hz', 4), { group: 'Tempo', note: 'LFO sync rate' }),
  ];

  // ── tables
  const noteTable: TableSpec = {
    id: 'notes',
    title: `Note delays at ${Number(bpm.toPrecision(5))} BPM`,
    columns: [
      { key: 'note', label: 'Note', align: 'left' },
      { key: 'straight', label: 'Straight', unit: 'ms' },
      { key: 'dotted', label: 'Dotted', unit: 'ms' },
      { key: 'triplet', label: 'Triplet', unit: 'ms' },
    ],
    rows: NOTE_OPTS.map((o) => ({ note: o.label, straight: 1e3 * noteTime(bpm, o.value, 'straight'), dotted: 1e3 * noteTime(bpm, o.value, 'dotted'), triplet: 1e3 * noteTime(bpm, o.value, 'triplet') })),
    note: 'One beat is a quarter note. Dotted notes last 1.5 times their value, triplets 2/3.',
  };
  noteTable.display = noteTable.rows.map((r) => ({ note: String(r.note), straight: (r.straight as number).toFixed(1), dotted: (r.dotted as number).toFixed(1), triplet: (r.triplet as number).toFixed(1) }));
  const temps = [-10, 0, 10, 20, 30, 40];
  const tempTable: TableSpec = {
    id: 'temperature',
    title: 'Delay for this path difference vs air temperature',
    columns: [
      { key: 'temp', label: 'Air', unit: '°C' },
      { key: 'c', label: 'c', unit: 'm/s' },
      { key: 'delay', label: 'Delay to set', unit: 'ms' },
      { key: 'change', label: 'Change', unit: 'ms' },
    ],
    rows: temps.map((tc) => ({ temp: tc, c: soundSpeed(tc), delay: 1e3 * alignDelay(dMain, dFill, soundSpeed(tc), offset), change: 1e3 * (alignDelay(dMain, dFill, soundSpeed(tc), offset) - delay) })),
    note: `Path difference ${fM(dd, 4)} and offset ${fT(offset, 3)} held; the change is relative to ${temp} °C.`,
  };
  tempTable.display = tempTable.rows.map((r) => ({ temp: String(r.temp), c: (r.c as number).toFixed(1), delay: (r.delay as number).toFixed(2), change: signed(r.change as number) }));
  report.tables = [noteTable, tempTable];

  // ── warnings and notes
  const w = report.warnings;
  if (delay < 0) w.push(`The delayed speaker is farther from the listener than the main one (${fM(dFill, 3)} vs ${fM(dMain, 3)}): it needs no delay. Delay the main system by ${fT(-delay, 3)} instead, or swap the roles.`);
  if (offset > 0.03) w.push(`A precedence offset of ${fT(offset, 3)} is long: beyond about 30 ms the delayed speaker's sound can be heard as a separate echo, especially on speech (Haas). Use 5–20 ms.`);
  if (dFill > 0 && offset === 0 && dd > 0) report.notes.push('With no precedence offset both arrivals coincide at this seat; listeners nearer the delayed speaker then localise on it. Add 5–20 ms to keep the image on the main system.');
  if (Math.abs(nExact - nSamp) > 1e-9 && Math.abs(nSamp / fsr - delay) * f * 360 > 5) report.notes.push(`Rounding to whole samples shifts the phase at ${si(f, 'Hz', 3)} by ${(Math.abs(nSamp / fsr - delay) * f * 360).toFixed(1)}°.`);
  if (Math.abs(phi) >= 360) report.notes.push(`At ${si(f, 'Hz', 3)} the delay is ${(Math.abs(phi) / 360).toFixed(2)} periods long: aligning by phase alone would be off by whole periods. Align by time (impulse response) first.`);
  report.notes.push('Straight-line paths in still air: wind, temperature layers and processor latency are not included. The delay changes by about 0.17 % per °C (table).');

  report.summary = `Δd ${fM(dd, 4)} at c = ${c.toFixed(1)} m/s (${temp} °C) · delay ${fT(delay)} = ${nSamp} samples at ${fsr / 1000} kHz · ${NOTE_OPTS.find((o) => o.value === note)!.label.toLowerCase()}${feel === 'straight' ? '' : ` ${feel}`} at ${Number(bpm.toPrecision(5))} BPM = ${fT(tNote, 4)}`;
  report.details = { c, dMain, dFill, delay, offset, tMain, tFill, nExact, phi, bpm, tNote };
  report.graphs = graphs(dMain, dFill, offset, delay, temp, bpm, note, feel, tNote);
  return report;
}

const signed = (x: number) => (Math.abs(x) < 0.005 ? '0.00' : `${x < 0 ? '−' : '+'}${Math.abs(x).toFixed(2)}`);

function graphs(dMain: number, dFill: number, offset: number, delay: number, temp: number, bpm: number, note: NoteValue, feel: Feel, tNote: number): GraphSpec[] {
  const dd = dMain - dFill;
  const span = Math.max(Math.abs(dd) * 2, 10);
  const xs = Array.from({ length: 101 }, (_, i) => (span * i) / 100);
  const ts = [0, 20, 35].includes(temp) ? [0, 20, 35] : [0, temp, 35].sort((a, b) => a - b);
  const vsDist: GraphSpec = {
    id: 'delay-distance',
    title: 'Delay vs path difference',
    subtitle: `Including the ${si(offset, 's', 3)} precedence offset`,
    x: { label: 'Path difference (main − delayed)', unit: 'm' },
    legend: 'below',
    y: [{ id: 't', label: 'Delay', unit: 's', includeZero: true }],
    series: ts.map((tc, i) => ({ label: `${tc} °C`, x: xs, y: xs.map((x) => x / soundSpeed(tc) + offset), axis: 't', color: tc === temp ? '#1f4e5f' : ['#4f8a8b', '#c47b17', '#6b5b95'][i], width: tc === temp ? 2.4 : 1.3, dash: tc === temp ? undefined : [5, 3] })),
    markers: dd >= 0 ? [{ x: dd, y: delay, axis: 't', label: si(delay, 's', 3) }] : [],
  };
  const tx = Array.from({ length: 71 }, (_, i) => -20 + i);
  const vsTemp: GraphSpec = {
    id: 'delay-temperature',
    title: 'Delay vs temperature',
    subtitle: `Path difference ${si(dd, 'm', 4).replace('-', '−')} held`,
    x: { label: 'Air temperature', unit: '°C' },
    y: [{ id: 't', label: 'Delay', unit: 's' }],
    series: [{ label: 'Delay to set', x: tx, y: tx.map((tc) => alignDelay(dMain, dFill, soundSpeed(tc), offset)), axis: 't', width: 2.2 }],
    markers: [{ x: temp, y: delay, axis: 't', label: si(delay, 's', 4) }],
  };
  const bx = Array.from({ length: 77 }, (_, i) => 20 + 5 * i);
  const vsBpm: GraphSpec = {
    id: 'note-tempo',
    title: 'Note delay vs tempo',
    subtitle: `${NOTE_OPTS.find((o) => o.value === note)!.label}, straight / dotted / triplet`,
    x: { label: 'Tempo', unit: 'BPM', integer: true },
    y: [{ id: 't', label: 'Note delay', unit: 's', log: true }],
    series: (['straight', 'dotted', 'triplet'] as Feel[]).map((fe, i) => ({ label: fe[0].toUpperCase() + fe.slice(1), x: bx, y: bx.map((b) => noteTime(b, note, fe)), axis: 't', color: ['#1f4e5f', '#c47b17', '#6b5b95'][i], width: fe === feel ? 2.4 : 1.2 })),
    markers: [{ x: bpm, y: tNote, axis: 't', label: si(tNote, 's', 3) }],
  };
  return [vsDist, vsTemp, vsBpm];
}

export const def: CalcDef<DelayState> = {
  id: ID,
  version: '0.1.0',
  method:
    'Alignment delay t = (dmain − dfill)/c + tH with c = 343.2√(T/293.15 K) (ISO 9613-1 reference, dry air) and a precedence (Haas) offset tH (Haas 1951, JAES 20(2) 1972); samples N = t·f_s; phase 360°·f·t; tempo-synced delays 60/BPM × note length (dotted × 3/2, triplet × 2/3).',
  fields,
  defaults,
  solve: {
    default: 'delay',
    analysis: 'delay',
    options: [
      { key: 'delay', label: 'Delay from the distances' },
      { key: 'dMain', label: 'Main distance a delay aligns' },
      { key: 'dFill', label: 'Delayed speaker distance a delay aligns' },
    ],
  },
  compute,
  controls: {
    tempoBy: (raw) => {
      if (raw !== 'bpm' && raw !== 'time') throw new Error('tempoBy must be "bpm" or "time"');
      return raw;
    },
  },
  examples: [
    { id: 'tower', label: 'Delay tower 40 m out, listener at 60 m, 10 ms offset', state: defaults() },
    { id: 'distance', label: 'Distance to time: 34.3 m at 20 °C (no offset)', state: { ...defaults(), dMain: 34.3, dFill: 0, offset: 0, freq: 1000 } },
    { id: 'hot-day', label: 'Same tower on a 35 °C day (delay shrinks)', state: { ...defaults(), temp: 35 } },
    { id: 'front-fill', label: 'Front fill 3 m from row 1, main 12 m away, 15 ms offset', state: { ...defaults(), dMain: 12, dFill: 3, offset: 0.015, fs: 96000, freq: 2000, tempoBy: 'bpm', bpm: 128, note: '1/4', feel: 'straight' } },
    { id: 'sub-align', label: 'Tops 1.2 m nearer than the subwoofer: delay the tops, phase at 90 Hz', state: { ...defaults(), dMain: 4.2, dFill: 3, offset: 0, freq: 90, note: '1/8', feel: 'triplet', bpm: 90 } },
    { id: 'tap-tempo', label: 'Tempo from a 450 ms dotted-eighth echo', state: { ...defaults(), tempoBy: 'time', tNote: 0.45, note: '1/8', feel: 'dotted' } },
  ],
};
