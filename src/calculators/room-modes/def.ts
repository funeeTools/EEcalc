/** Rectangular room modes — calculator definition. DOM-free. */

import type { CalcDef, CalcReport, GraphSpec, ResultItem, TableSpec } from '@/core/calc/types';
import { InputError, emptyReport, errorReport, failReport } from '@/core/calc/types';
import type { FieldSpec } from '@/core/form/form';
import { si } from '@/core/units';
import {
  type Mode,
  type ModeType,
  TYPE_ENERGY,
  bonello,
  bandEdges,
  bandIndex,
  bs1116Ratios,
  bs1116Tm,
  countModes,
  listModes,
  modeBandwidth,
  modeCountEstimate,
  schroederFreq,
  soundSpeed,
} from './model';

export const ID = 'audio/room-modes';

export type Preset = 'custom' | 'sepA' | 'sepB' | 'sepC' | 'louden' | 'cube';
export type SketchDim = 'L' | 'W' | 'H';

export interface RoomModesState {
  preset: Preset;
  length: number;
  lengthUnit: string;
  width: number;
  widthUnit: string;
  height: number;
  heightUnit: string;
  fMax: number;
  rt60: number;
  sketchDim: SketchDim;
  sketchN: number;
  temp: number;
}

/** Height : width : length ratios. Sepmeyer (JASA 37, 413, 1965) A, B, C; Louden (Acustica 24, 101, 1971). */
export const PRESETS: Record<Exclude<Preset, 'custom'>, { label: string; w: number; l: number }> = {
  sepA: { label: 'Sepmeyer A 1 : 1.14 : 1.39', w: 1.14, l: 1.39 },
  sepB: { label: 'Sepmeyer B 1 : 1.28 : 1.54', w: 1.28, l: 1.54 },
  sepC: { label: 'Sepmeyer C 1 : 1.60 : 2.33', w: 1.6, l: 2.33 },
  louden: { label: 'Louden 1 : 1.4 : 1.9', w: 1.4, l: 1.9 },
  cube: { label: 'Cube 1 : 1 : 1 (worst case)', w: 1, l: 1 },
};

/** A 5.7 × 4.3 × 2.7 m listening room (24.5 m² floor, inside the ITU-R BS.1116 range), RT60 0.4 s. */
export const defaults = (): RoomModesState => ({
  preset: 'custom',
  length: 5.7,
  lengthUnit: 'm',
  width: 4.3,
  widthUnit: 'm',
  height: 2.7,
  heightUnit: 'm',
  fMax: 200,
  rt60: 0.4,
  sketchDim: 'L',
  sketchN: 1,
  temp: 20,
});

/** Room dimensions: metres or feet (no mil). */
const U_M: Record<string, number> = { m: 1, cm: 0.01, mm: 1e-3, ft: 0.3048, in: 0.0254 };
const DIM_NOTE = 'Room modes are worked out for rooms from 1 m to 30 m. A smaller box is a cabinet or a duct rather than a room, and in a larger hall the modes are so dense that the statistical (RT60) view applies instead.';

const fields: FieldSpec[] = [
  {
    kind: 'section',
    title: 'Room',
    fields: [
      {
        kind: 'select', key: 'preset', label: 'Proportions',
        options: [{ value: 'custom', label: 'Custom' }, ...Object.entries(PRESETS).map(([k, p]) => ({ value: k, label: p.label }))],
        help: 'Published “good” height : width : length ratios. Choosing one keeps the height and sets the width and length from it.',
        apply: (v, scope) => {
          const p = PRESETS[v as Exclude<Preset, 'custom'>];
          if (p && scope.height > 0) {
            // keep the height, but not so tall that the length leaves the 30 m range
            const h = Math.min(scope.height, 30 / Math.max(p.l, p.w));
            scope.height = +h.toPrecision(6);
            scope.width = +(h * p.w).toPrecision(6);
            scope.length = +(h * p.l).toPrecision(6);
            // a smaller room can have its first mode above the listed range: widen the range so the
            // switch shows the room's modes instead of an error (§5a)
            const f1 = soundSpeed(Number.isFinite(scope.temp) ? scope.temp : 20) / (2 * Math.max(scope.length, scope.width, scope.height));
            if (f1 * 1.5 > scope.fMax) scope.fMax = Math.min(500, Math.ceil((f1 * 3) / 10) * 10);
          }
        },
      },
      { kind: 'number', key: 'length', symbol: 'L', label: 'Length', units: U_M, unitKey: 'lengthUnit', min: 1, max: 30, limitNote: DIM_NOTE },
      { kind: 'number', key: 'width', symbol: 'W', label: 'Width', units: U_M, unitKey: 'widthUnit', min: 1, max: 30, limitNote: DIM_NOTE },
      { kind: 'number', key: 'height', symbol: 'H', label: 'Height', units: U_M, unitKey: 'heightUnit', min: 1, max: 30, limitNote: DIM_NOTE },
    ],
  },
  {
    kind: 'section',
    title: 'Analysis',
    fields: [
      { kind: 'number', key: 'fMax', symbol: 'f_max', label: 'List modes up to', unit: 'Hz', min: 20, max: 500, help: 'Top of the frequency range listed and plotted. Room modes matter most below about 200–300 Hz.', limitNote: 'Modes are listed from 20 Hz (the bottom of hearing) to 500 Hz; above a few hundred hertz they overlap so densely in any room that a list says nothing useful.' },
      { kind: 'number', key: 'rt60', symbol: 'T_60', label: 'Reverberation time', unit: 's', min: 0.05, max: 10, help: 'Measured or predicted RT60 at low frequencies. It sets the mode bandwidth and the Schroeder frequency. Listening rooms: 0.2–0.5 s.', limitNote: 'Real rooms have reverberation times from about 0.05 s (an anechoic-like booth) to about 10 s (a cathedral).' },
      { kind: 'select', key: 'sketchDim', label: 'Mode drawn', options: [{ value: 'L', label: 'Axial, along the length' }, { value: 'W', label: 'Axial, along the width' }, { value: 'H', label: 'Axial, along the height' }], help: 'Which axial mode the drawing shows as a pressure sketch.' },
      { kind: 'number', key: 'sketchN', symbol: 'n', label: 'Mode order drawn', integer: true, min: 1, max: 4, help: 'Order of the axial mode in the drawing: 1 is the lowest (half a wavelength across the room).' },
    ],
  },
  {
    kind: 'section',
    title: 'Air',
    collapsed: true,
    fields: [
      { kind: 'number', key: 'temp', symbol: 'T', label: 'Air temperature', suffix: '°C', min: -20, max: 50, help: 'Sets the speed of sound: 343.2 m/s at 20 °C, about 0.6 m/s more per °C.', limitNote: 'Rooms are between −20 °C and 50 °C; the speed of sound formula used holds well over this range.' },
    ],
  },
];

/** Switch the proportions preset back to Custom when the dimensions no longer follow it. */
function sync(st: RoomModesState): void {
  const p = PRESETS[st.preset as Exclude<Preset, 'custom'>];
  if (!p) return;
  const near = (a: number, b: number) => Math.abs(a / b - 1) < 1e-5;
  if (!(near(st.width, st.height * p.w) && near(st.length, st.height * p.l))) st.preset = 'custom';
}

const fHz = (f: number, d = 4) => `${Number(f.toPrecision(d))} Hz`;
const finite = (name: string, v: unknown): number => {
  if (typeof v !== 'number' || !Number.isFinite(v)) throw new InputError(`${name} is not a number.`, [`${name} needs a finite number, such as 4.2 or 200.`]);
  return v;
};
const MODE_EXPL = 'A rectangular room resonates at frequencies where a whole number of half wavelengths fits between its walls, along one dimension (axial modes), two (tangential) or all three (oblique):';
const MODE_EQ = { eq: 'f = (c/2) √((n_x/L)² + (n_y/W)² + (n_z/H)²)' };
/** Most modes listed and plotted (counts by type are exact to fmax regardless). */
const LIST_CAP = 3000;

export function compute(st: RoomModesState): CalcReport {
  try {
    return run(st);
  } catch (e) {
    return errorReport(ID, e);
  }
}

function run(st: RoomModesState): CalcReport {
  const L = finite('Length', st.length);
  const W = finite('Width', st.width);
  const H = finite('Height', st.height);
  for (const [n, v] of [['Length', L], ['Width', W], ['Height', H]] as const) if (!(v > 0)) throw new InputError(`${n} must be more than 0.`, [MODE_EXPL, MODE_EQ, 'A room with no size has no modes. Enter the inside dimensions of the room.']);
  const fMax = finite('List modes up to', st.fMax);
  const t60 = finite('Reverberation time', st.rt60);
  const temp = finite('Air temperature', st.temp);
  if (!(fMax > 0)) throw new InputError('List modes up to must be more than 0.', ['The top frequency sets which modes are listed and plotted; use 200–300 Hz for a listening room.']);
  if (!(t60 > 0)) throw new InputError('Reverberation time must be more than 0.', ['The reverberation time sets how wide each mode is (B ≈ 2.2 / T60) and the Schroeder frequency. Listening rooms are about 0.2–0.5 s.']);
  if (temp <= -273.15) throw new InputError(`Air temperature (${temp} °C) is below absolute zero.`, ['The speed of sound depends on the absolute air temperature, which cannot be below −273.15 °C. Rooms are usually at 15–25 °C.']);
  const c = soundSpeed(temp);
  const dims = { L, W, H };
  const f1 = c / (2 * Math.max(L, W, H));
  if (f1 > fMax)
    return failReport(ID, `No room mode lies below the top frequency (${fHz(fMax, 3)}): the lowest mode of this room is ${fHz(f1, 3)}.`, [
      MODE_EXPL,
      MODE_EQ,
      `The lowest mode is the half wavelength along the longest dimension (${si(Math.max(L, W, H), 'm', 3)}): c / 2L = ${fHz(f1, 3)}, above the ${fHz(fMax, 3)} you asked to list.`,
      `To fix it, raise “List modes up to” above ${fHz(f1, 3)}, or check the room's dimensions (metres, not feet).`,
    ]);

  // ── modes: exact counts to fmax; a sorted list to fmax (capped), extended to cover the first 48 for Bonello
  const counts = countModes(c, L, W, H, fMax);
  const nTotal = counts.axial + counts.tangential + counts.oblique;
  let fList = fMax;
  if (nTotal > LIST_CAP) {
    let lo = f1;
    let hi = fMax;
    for (let i = 0; i < 60; i++) {
      const m = (lo + hi) / 2;
      if (modeCountEstimate(c, L, W, H, m) > LIST_CAP) hi = m;
      else lo = m;
    }
    fList = lo;
  }
  let fB = Math.max(fList, f1 * 2);
  let all = listModes(c, L, W, H, fB);
  while (all.length < 48) {
    fB *= 1.25;
    all = listModes(c, L, W, H, fB);
  }
  const topBand = bandIndex(all[47].f);
  const topEdge = bandEdges(topBand)[1];
  if (topEdge > fB) all = listModes(c, L, W, H, topEdge);
  const listed = all.filter((m) => m.f <= fList * (1 + 1e-12));
  const bon = bonello(all.filter((m) => m.f <= topEdge * (1 + 1e-12)));

  const v = L * W * H;
  const fs = schroederFreq(t60, v);
  const bw = modeBandwidth(t60);
  // BS.1116 uses the entered height (not the smallest dimension); length and width are the larger and smaller plan side
  const hh = H;
  const ll = Math.max(L, W);
  const ww = Math.min(L, W);
  const bs = bs1116Ratios(ll, ww, hh);
  const floor = L * W;
  const tm = bs1116Tm(v);

  // spacing below min(fS, fmax)
  const fSpan = Math.min(fs, fList);
  const below = listed.filter((m) => m.f <= fSpan);
  let gap = 0;
  let gapAt: [number, number] = [0, 0];
  let closePairs = 0;
  for (let i = 1; i < below.length; i++) {
    const d = below[i].f - below[i - 1].f;
    if (d > gap) {
      gap = d;
      gapAt = [below[i - 1].f, below[i].f];
    }
    if (d < bw) closePairs++;
  }
  const coincAxial: string[] = [];
  const ax = listed.filter((m) => m.type === 'axial');
  for (let i = 0; i < ax.length; i++)
    for (let j = i + 1; j < ax.length && ax[j].f - ax[i].f < 0.005 * ax[j].f; j++)
      if ((ax[i].nx > 0) !== (ax[j].nx > 0) || (ax[i].ny > 0) !== (ax[j].ny > 0)) coincAxial.push(`${idx(ax[i])} and ${idx(ax[j])} at ${fHz(ax[i].f, 3)}`);

  const report: CalcReport = { ...emptyReport(ID), status: { text: bon.pass ? 'BONELLO PASS' : 'BONELLO FAIL', tone: bon.pass ? 'pass' : 'warn' } };
  const item = (key: string, label: string, value: number | string | null, unit: string, display: string, extra: Partial<ResultItem> = {}): ResultItem => ({ key, label, value, unit, display, ...extra });
  const failBands = bon.bands.filter((b) => b.drop || b.badCoincidence);
  const longest = L >= W && L >= H ? 'length' : W >= H ? 'width' : 'height';
  report.results = [
    item('fLowest', 'Lowest mode', f1, 'Hz', fHz(f1), { symbol: 'f_1', primary: true, note: `first axial mode along the ${longest}` }),
    item('fSchroeder', 'Schroeder frequency', fs, 'Hz', fHz(fs, 3), { symbol: 'f_S', primary: true, note: 'modes overlap above it' }),
    item('nModes', `Modes up to ${fHz(fMax, 3)}`, nTotal, '', String(nTotal), { symbol: 'N', primary: true, note: `${counts.axial} axial · ${counts.tangential} tang. · ${counts.oblique} oblique` }),
    item('bonello', 'Bonello criterion', bon.pass ? 1 : 0, '', bon.pass ? 'Pass' : 'Fail', { primary: true, tone: bon.pass ? 'pass' : 'warn', note: bon.pass ? `${bon.bands.length} bands, first 48 modes` : `${failBands.map((b) => `${b.nominal} Hz`).join(', ')} band${failBands.length > 1 ? 's' : ''}` }),
    item('fAxL', 'First axial, length', c / (2 * L), 'Hz', fHz(c / (2 * L)), { symbol: 'f_1,0,0', group: 'Axial modes' }),
    item('fAxW', 'First axial, width', c / (2 * W), 'Hz', fHz(c / (2 * W)), { symbol: 'f_0,1,0', group: 'Axial modes' }),
    item('fAxH', 'First axial, height', c / (2 * H), 'Hz', fHz(c / (2 * H)), { symbol: 'f_0,0,1', group: 'Axial modes' }),
    item('c', 'Speed of sound', c, 'm/s', `${c.toFixed(1)} m/s`, { symbol: 'c', group: 'Axial modes', note: `at ${temp} °C` }),
    item('bandwidth', 'Mode bandwidth', bw, 'Hz', fHz(bw, 3), { symbol: 'B', group: 'Spacing', note: '2.2 / T60 (half power)' }),
    item('maxGap', 'Largest gap below fS', gap, 'Hz', below.length > 1 ? fHz(gap, 3) : '—', { group: 'Spacing', note: below.length > 1 ? `${fHz(gapAt[0], 3)} → ${fHz(gapAt[1], 3)}` : 'fewer than 2 modes' }),
    item('meanGap', 'Mean spacing below fS', below.length > 1 ? (below[below.length - 1].f - below[0].f) / (below.length - 1) : 0, 'Hz', below.length > 1 ? fHz((below[below.length - 1].f - below[0].f) / (below.length - 1), 3) : '—', { group: 'Spacing' }),
    item('closePairs', 'Pairs closer than B', closePairs, '', String(closePairs), { group: 'Spacing', note: `below ${fHz(fSpan, 3)}` }),
    item('nEstimate', 'Statistical count to fmax', modeCountEstimate(c, L, W, H, fMax), '', modeCountEstimate(c, L, W, H, fMax).toFixed(1), { group: 'Spacing', note: `exact: ${nTotal}` }),
    item('volume', 'Volume', v, 'm³', `${Number(v.toPrecision(4))} m³`, { symbol: 'V', group: 'Room' }),
    item('ratio', 'Proportions h : w : l', ll / hh, '', `1 : ${(ww / hh).toFixed(2)} : ${(ll / hh).toFixed(2)}`, { group: 'Room' }),
    item('bs1116', 'BS.1116 proportions', bs.ok ? 1 : 0, '', bs.ok ? 'inside' : 'outside', { group: 'Room', tone: bs.ok ? 'pass' : 'warn', note: `needs ${bs.lo.toFixed(2)} ≤ l/h ≤ ${Math.max(bs.hi, 0).toFixed(2)}; l/h = ${bs.lh.toFixed(2)}` }),
    item('floor', 'Floor area', floor, 'm²', `${Number(floor.toPrecision(3))} m²`, { group: 'Room', note: 'BS.1116 stereo room: 20–60 m²' }),
    item('tmBs1116', 'BS.1116 reverberation', tm, 's', si(tm, 's', 3), { group: 'Room', note: '0.25 (V/100 m³)^⅓, 200 Hz–4 kHz' }),
  ];

  // ── tables
  const capped = nTotal > listed.length;
  const modeRows = listed.slice(0, 400);
  const modeTable: TableSpec = {
    id: 'modes',
    title: `Modes up to ${fHz(fList, 3)}`,
    columns: [
      { key: 'i', label: '#' },
      { key: 'n', label: 'nx ny nz', align: 'left' },
      { key: 'type', label: 'Type', align: 'left' },
      { key: 'f', label: 'f', unit: 'Hz' },
      { key: 'gap', label: 'Gap to next', unit: 'Hz' },
    ],
    rows: modeRows.map((m, i) => ({ i: i + 1, n: `${m.nx} ${m.ny} ${m.nz}`, type: m.type, f: m.f, gap: listed[i + 1] ? listed[i + 1].f - m.f : null })),
    display: modeRows.map((m, i) => ({ i: String(i + 1), n: `${m.nx} ${m.ny} ${m.nz}`, type: m.type, f: m.f.toFixed(1), gap: listed[i + 1] ? (listed[i + 1].f - m.f).toFixed(1) : '—' })),
    note: `Mode indices along length, width and height.${listed.length > modeRows.length ? ` First 400 of ${listed.length} listed.` : ''}${capped ? ` The list stops at ${fHz(fList, 3)}, where the room already has about ${LIST_CAP} modes; the counts above are exact to ${fHz(fMax, 3)}.` : ''}`,
  };
  const bonTable: TableSpec = {
    id: 'bonello',
    title: 'Bonello: modes per one-third octave (first 48 modes)',
    columns: [
      { key: 'band', label: 'Band', unit: 'Hz' },
      { key: 'range', label: 'Edges', unit: 'Hz', align: 'left' },
      { key: 'count', label: 'Modes' },
      { key: 'coincident', label: 'Coincident' },
      { key: 'verdict', label: 'Check', align: 'left' },
    ],
    rows: bon.bands.map((b) => ({ band: b.nominal, range: `${b.lo.toFixed(1)}–${b.hi.toFixed(1)}`, count: b.count, coincident: b.coincident, verdict: verdict(b) })),
    display: bon.bands.map((b) => ({ band: String(b.nominal), range: `${b.lo.toFixed(1)}–${b.hi.toFixed(1)}`, count: String(b.count), coincident: String(b.coincident), verdict: verdict(b) })),
    rowTones: bon.bands.map((b) => (b.drop || b.badCoincidence ? 'fail' : 'pass')),
    note: 'A band fails when it holds fewer modes than the band below it, or holds coincident modes with fewer than 5 modes in the band. Coincident here means degenerate: within 0.5 % (pairs merely closer than the mode bandwidth are counted under Spacing).',
  };
  report.tables = [bonTable, modeTable];

  // ── warnings and notes
  const w = report.warnings;
  if (!bon.pass)
    w.push(`Bonello criterion fails in the ${failBands.map((b) => `${b.nominal} Hz`).join(', ')} band${failBands.length > 1 ? 's' : ''}: modes bunch up or leave a band emptier than the one below it, which colours the bass. Change one dimension by a few per cent, or try one of the proportion presets.`);
  if (coincAxial.length) w.push(`Axial modes of different dimensions coincide (${coincAxial.slice(0, 3).join('; ')}): one dimension is a whole-number multiple of another, which doubles up the strongest modes. Avoid dimensions in simple ratios.`);
  if (!bs.ok) w.push(`The proportions (1 : ${bs.wh.toFixed(2)} : ${bs.lh.toFixed(2)}) are outside the ITU-R BS.1116 range for listening rooms (1.1 w/h ≤ l/h ≤ 4.5 w/h − 4, both ratios below 3), chosen for an even spread of low-frequency modes.`);
  if (fs < f1) report.notes.push(`The Schroeder frequency (${fHz(fs, 3)}) is below the lowest mode: this room is large or damped enough that its modes already overlap; the statistical (RT60) view applies.`);
  if (fMax > 2 * fs) report.notes.push(`Above the Schroeder frequency (${fHz(fs, 3)}) modes overlap and the response is statistical; the list there is for counting, not for treating single modes.`);
  if (capped) report.notes.push(`This room has ${nTotal} modes up to ${fHz(fMax, 3)}; the list, the table and the graph stop at ${fHz(fList, 3)} (about ${LIST_CAP} modes).`);
  if (Math.abs(t60 - tm) / tm > 0.5 && floor >= 20 && floor <= 60) report.notes.push(`ITU-R BS.1116 suggests about ${si(tm, 's', 2)} of reverberation for a room of this volume (200 Hz–4 kHz average).`);
  report.notes.push('Rigid walls are assumed: real walls that flex (plasterboard) shift and damp the lowest modes. Mode frequencies do not depend on where the source and listener are, but how strongly each is excited and heard does.');

  report.summary = `${Number(v.toPrecision(3))} m³ room · ${nTotal} modes up to ${fHz(fMax, 3)} · lowest ${fHz(f1, 3)} · Schroeder ${fHz(fs, 3)} · c ${c.toFixed(1)} m/s`;
  report.details = { c, v, fs, bw, f1, fList, counts, modes: listed.slice(0, 200), bonello: bon, dims };
  report.graphs = graphs(listed, bon.bands, fs, fList, f1);
  return report;
}

const idx = (m: Mode) => `(${m.nx},${m.ny},${m.nz})`;
const verdict = (b: { drop: boolean; badCoincidence: boolean }) => (b.drop && b.badCoincidence ? 'fewer modes; coincident' : b.drop ? 'fewer than band below' : b.badCoincidence ? 'coincident, < 5 modes' : 'ok');

function graphs(modes: Mode[], bands: ReturnType<typeof bonello>['bands'], fs: number, fList: number, f1: number): GraphSpec[] {
  const stems = (t: ModeType) => {
    const x: number[] = [];
    const y: number[] = [];
    for (const m of modes) if (m.type === t) x.push(m.f, m.f, m.f), y.push(0, TYPE_ENERGY[t], 0);
    return { x, y };
  };
  const lo = Math.max(10, f1 * 0.8);
  const hi = fList;
  const series = (['axial', 'tangential', 'oblique'] as ModeType[])
    .map((t, i) => ({ t, i, ...stems(t) }))
    .filter((s) => s.x.length)
    .map((s) => ({ label: s.t[0].toUpperCase() + s.t.slice(1), x: s.x, y: s.y, axis: 'e', color: ['#1f4e5f', '#c47b17', '#6b5b95'][s.i], width: [2.2, 1.6, 1.1][s.i] }));
  const dist: GraphSpec = {
    id: 'modes',
    title: 'Mode distribution',
    subtitle: 'Stem height: relative energy (axial 1, tangential ½, oblique ¼)',
    x: { label: 'Frequency', unit: 'Hz', log: hi / lo > 10 },
    xRange: [lo, hi],
    y: [{ id: 'e', label: 'Relative energy', unit: '', min: 0, max: 1.15 }],
    legend: 'below',
    series,
    vlines: fs >= lo && fs <= hi ? [{ value: fs, label: `Schroeder ${Math.round(fs)} Hz`, color: '#8b1e1e', dash: [5, 4] }] : [],
  };
  const bx = bands.map((b) => b.nominal);
  const bad = bands.filter((b) => b.drop || b.badCoincidence);
  const bon: GraphSpec = {
    id: 'bonello',
    title: 'Modes per ⅓ octave (Bonello)',
    subtitle: 'The count should not fall from one band to the next; red: failing band',
    x: { label: 'One-third-octave band', unit: 'Hz', log: true },
    y: [{ id: 'n', label: 'Modes in band', unit: '', includeZero: true }],
    series: [{ label: 'Modes per band', x: bx, y: bands.map((b) => b.count), axis: 'n', width: 2 }],
    markers: [
      ...bands.filter((b) => !(b.drop || b.badCoincidence)).map((b) => ({ x: b.nominal, y: b.count, axis: 'n', color: '#2f7d4f' })),
      ...bad.map((b) => ({ x: b.nominal, y: b.count, axis: 'n', color: '#8b1e1e', label: b.drop ? 'drop' : 'coincident' })),
    ],
  };
  return [dist, bon];
}

export const def: CalcDef<RoomModesState> = {
  id: ID,
  version: '0.1.1',
  method:
    'Rigid-walled rectangular room: f = (c/2)√((nx/L)² + (ny/W)² + (nz/H)²) listed by type (Kuttruff, Room Acoustics, ch. 3; Everest, Master Handbook of Acoustics); c = 343.2√(T/293.15 K) (ISO 9613-1 basis); Bonello criterion over the one-third octaves of the first 48 modes (JAES 29(9), 1981); Schroeder frequency 2000√(T/V); mode bandwidth 2.2/T60; ITU-R BS.1116-3 §8.2 proportions, floor area and reverberation.',
  fields,
  defaults,
  sync,
  compute,
  examples: [
    { id: 'listening', label: 'Listening room 5.7 × 4.3 × 2.7 m (passes BS.1116 and Bonello)', state: defaults() },
    { id: 'sepmeyer-b', label: 'Sepmeyer B ratio 1 : 1.28 : 1.54 with a 2.8 m ceiling', state: { ...defaults(), preset: 'sepB', height: 2.8, width: 3.584, length: 4.312 } },
    { id: 'cube', label: 'A 3 m cube: coincident modes, Bonello fails', state: { ...defaults(), preset: 'cube', length: 3, width: 3, height: 3 } },
    { id: 'bedroom', label: 'Small bedroom studio 3.7 × 3.05 × 2.4 m, RT60 0.3 s', state: { ...defaults(), length: 3.7, width: 3.05, height: 2.4, rt60: 0.3, fMax: 250 } },
    { id: 'control', label: 'Control room 7.2 × 5.4 × 3.0 m: a 4 : 3 plan stacks axial modes', state: { ...defaults(), length: 7.2, width: 5.4, height: 3, rt60: 0.3, sketchDim: 'H', sketchN: 1 } },
  ],
};
