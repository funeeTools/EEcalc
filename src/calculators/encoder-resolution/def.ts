/** Encoder resolution — calculator definition: counts, resolution, frequencies and bandwidth limits, speed measurement. DOM-free. */

import type { CalcDef, CalcReport, GraphSpec, ResultItem } from '@/core/calc/types';
import { errorReport, failReport } from '@/core/calc/types';
import type { FieldSpec } from '@/core/form/form';
import { si } from '@/core/units';
import { RPM, countsPerRev, crossover, mResolution, tResolution } from './model';

export type EncType = 'incremental' | 'absolute';
export type Load = 'rotary' | 'screw' | 'wheel';

export interface EncoderState {
  type: EncType;
  solveFor: 'res' | 'ppr';
  ppr: number;
  decode: number;
  bits: number;
  res: number;
  resUnit: string;
  gear: number;
  load: Load;
  lead: number;
  leadUnit: string;
  dia: number;
  diaUnit: string;
  n: number;
  nUnit: string;
  fEnc: number | null;
  fCnt: number | null;
  fUnit: string;
  ts: number;
  tsUnit: string;
  fClk: number;
  fClkUnit: string;
}

const U_RES: Record<string, number> = { '°': Math.PI / 180, arcmin: Math.PI / 10800, arcsec: Math.PI / 648000, mrad: 1e-3, 'µrad': 1e-6, nrad: 1e-9 };
const U_LEN: Record<string, number> = { mm: 1e-3, in: 0.0254, m: 1 };
const U_SPD: Record<string, number> = { rpm: RPM, krpm: 1000 * RPM, 'rev/s': 2 * Math.PI, 'rad/s': 1 };
const U_F: Record<string, number> = { kHz: 1e3, MHz: 1e6, Hz: 1 };
const U_TS: Record<string, number> = { ms: 1e-3, 'µs': 1e-6, s: 1 };

/** Broadcom HEDS-5540 #A: 500 lines (Broadcom “500 CPR”), count frequency 100 kHz (data sheet), ×4 decoder, 3000 rpm motor. */
export const defaults = (): EncoderState => ({
  type: 'incremental',
  solveFor: 'res',
  ppr: 500,
  decode: 4,
  bits: 17,
  res: (2 * Math.PI) / 2000,
  resUnit: '°',
  gear: 1,
  load: 'rotary',
  lead: 5e-3,
  leadUnit: 'mm',
  dia: 50e-3,
  diaUnit: 'mm',
  n: 3000 * RPM,
  nUnit: 'rpm',
  fEnc: 100e3,
  fCnt: null,
  fUnit: 'kHz',
  ts: 1e-3,
  tsUnit: 'ms',
  fClk: 10e6,
  fClkUnit: 'MHz',
});

const ID = 'motor/encoder-resolution';
const inc = (s: any) => s.type !== 'absolute';

const fields: FieldSpec[] = [
  {
    kind: 'section',
    title: 'Encoder',
    fields: [
      {
        kind: 'select', key: 'type', label: 'Encoder type',
        options: [{ value: 'incremental', label: 'Incremental (A/B quadrature)' }, { value: 'absolute', label: 'Absolute (single turn)' }],
        apply: (_v, s: any) => (s.solveFor = 'res'),
      },
      { kind: 'number', key: 'ppr', symbol: 'N', label: 'Lines per rev (PPR)', min: 1, max: 1e7, solvable: true, visible: inc, limitNote: 'An encoder has at least one line per revolution.', help: 'Pulses (lines, or “cycles”) per revolution on one channel. Broadcom’s “CPR” is this number. ◎ solves for the lines that give the target resolution.' },
      {
        kind: 'select', key: 'decode', label: 'Decoding', visible: inc,
        options: [{ value: 1, label: '×1 (A rising edges)' }, { value: 2, label: '×2 (both A edges)' }, { value: 4, label: '×4 (all A and B edges)' }],
        help: 'Which edges the counter counts. ×4 quadrature decoding gives four counts per line.',
      },
      { kind: 'number', key: 'bits', symbol: 'b', label: 'Resolution bits', min: 1, max: 32, integer: true, visible: (s) => s.type === 'absolute', limitNote: 'Absolute encoders have between 1 and 32 bits per turn in practice.', help: 'Single-turn bits of the absolute encoder: 2^b positions per revolution.' },
      { kind: 'number', key: 'res', symbol: 'Δθ', label: 'Angular resolution', units: U_RES, unitKey: 'resUnit', min: 1e-12, max: 2 * Math.PI, solvable: true, limitNote: 'One count cannot be more than one turn.', help: 'Angle of one count at the encoder shaft. Solved from the lines and decoding; for a target resolution, ◎ the lines instead.' },
    ],
  },
  {
    kind: 'section',
    title: 'Mechanics',
    fields: [
      { kind: 'number', key: 'gear', symbol: 'i', label: 'Gear ratio', min: 1e-4, max: 1e5, limitNote: 'The ratio is encoder turns per output turn and must be more than 0.', help: 'Encoder (motor) turns per turn of the output. An encoder on the motor of a 30:1 gearmotor: 30.' },
      {
        kind: 'select', key: 'load', label: 'Output',
        options: [{ value: 'rotary', label: 'Rotary' }, { value: 'screw', label: 'Lead screw' }, { value: 'wheel', label: 'Wheel / pulley' }],
      },
      { kind: 'number', key: 'lead', symbol: 'p_h', label: 'Screw lead', units: U_LEN, unitKey: 'leadUnit', min: 1e-6, max: 1, visible: (s) => s.load === 'screw', limitNote: 'The lead is the travel per screw turn and must be more than 0.', help: 'Travel per turn of the output screw.' },
      { kind: 'number', key: 'dia', symbol: 'D', label: 'Wheel diameter', units: U_LEN, unitKey: 'diaUnit', min: 1e-5, max: 100, visible: (s) => s.load === 'wheel', limitNote: 'The diameter must be more than 0.', help: 'Rolling (pitch) diameter of the wheel or pulley: travel per turn = π·D.' },
    ],
  },
  {
    kind: 'section',
    title: 'Speed and electronics',
    fields: [
      { kind: 'number', key: 'n', symbol: 'n', label: 'Encoder speed', units: U_SPD, unitKey: 'nUnit', min: 0, max: 1e7, help: 'Speed of the encoder shaft (the motor, before the gear).' },
      { kind: 'number', key: 'fEnc', symbol: 'f_enc', label: 'Encoder max frequency', units: U_F, unitKey: 'fUnit', min: 1e-3, max: 1e10, optional: true, zeroHint: 'not set', visible: inc, help: 'Highest A/B output frequency in the encoder data sheet (HEDS-55xx: 100 kHz). Leave blank to skip.' },
      { kind: 'number', key: 'fCnt', symbol: 'f_cnt', label: 'Counter max count rate', units: U_F, unitKey: 'fUnit', min: 1e-3, max: 1e10, optional: true, zeroHint: 'not set', visible: inc, help: 'Highest count rate (counts per second after decoding) of the counter or MCU input, including its input filter. Leave blank to skip.' },
      { kind: 'number', key: 'ts', symbol: 'T_s', label: 'Speed sample period', units: U_TS, unitKey: 'tsUnit', min: 1e-7, max: 100, limitNote: 'The sample period must be more than 0.', help: 'Period of the speed loop: counts are differenced every T_s (M method).' },
      { kind: 'number', key: 'fClk', symbol: 'f_clk', label: 'Timer clock', units: U_F, unitKey: 'fClkUnit', min: 1, max: 1e10, visible: inc, limitNote: 'The timer clock must be more than 0.', help: 'Clock that times one encoder period in the T method (capture timer).' },
    ],
  },
];

const deg = (rad: number, d = 4) => `${+((rad * 180) / Math.PI).toPrecision(d)}°`;
const angText = (rad: number) => {
  const dg = (rad * 180) / Math.PI;
  return dg >= 0.1 ? `${+dg.toPrecision(4)}°` : dg >= 1 / 60 ? `${+(dg * 60).toPrecision(4)} arcmin` : `${+(dg * 3600).toPrecision(4)} arcsec`;
};
const rpm = (w: number) => `${+(w / RPM).toPrecision(4)} rpm`;

export function compute(st: EncoderState): CalcReport {
  try {
    return run(st);
  } catch (e) {
    return { ...errorReport(ID, e), solveFor: st.solveFor };
  }
}

function run(st: EncoderState): CalcReport {
  const s: EncoderState = { ...st };
  const incr = s.type !== 'absolute';
  if (!incr && s.solveFor === 'ppr') s.solveFor = 'res';
  if (s.solveFor === 'ppr') {
    s.ppr = (2 * Math.PI) / (s.res * s.decode);
    if (s.ppr < 1)
      return failReport(ID, `The target resolution (${angText(s.res)}) is coarser than one line per turn with ×${s.decode} decoding can give.`, [
        `With ×${s.decode} decoding an encoder with N lines makes ${s.decode}·N counts per turn, so its coarsest resolution, with a single line, is 360°/${s.decode} = ${deg((2 * Math.PI) / s.decode)}.`,
        { eq: 'N = 360° / (k × Δθ)' },
        'Enter a finer resolution, or use a lower decoding factor.',
      ], { solveFor: s.solveFor });
  }
  const cpr = countsPerRev(incr, s.ppr, s.decode, s.bits);
  if (s.solveFor === 'res') s.res = (2 * Math.PI) / cpr;
  const travel = s.load === 'screw' ? s.lead : s.load === 'wheel' ? Math.PI * s.dia : 0;
  const cOut = cpr * s.gear;
  const rev = s.n / (2 * Math.PI);
  const fA = incr ? s.ppr * rev : 0;
  const fC = cpr * rev;
  const limits: { w: number; what: string }[] = [];
  if (incr && s.fEnc != null && s.fEnc > 0) limits.push({ w: (2 * Math.PI * s.fEnc) / s.ppr, what: 'encoder output frequency' });
  if (incr && s.fCnt != null && s.fCnt > 0) limits.push({ w: (2 * Math.PI * s.fCnt) / cpr, what: 'counter count rate' });
  const lim = limits.length ? limits.reduce((a, b) => (b.w < a.w ? b : a)) : null;
  const over = lim != null && s.n > lim.w * (1 + 1e-12);
  const dM = mResolution(cpr, s.ts);
  const dT = incr && s.n > 0 ? tResolution(s.ppr, s.fClk, s.n) : null;
  const wx = incr ? crossover(cpr, s.ppr, s.ts, s.fClk) : null;
  const perSample = (cpr * rev) * s.ts;

  const warnings: string[] = [];
  const notes: string[] = [];
  let status: CalcReport['status'];
  if (over && lim) {
    warnings.push(`At ${rpm(s.n)} the ${lim.what} limit is exceeded (max ${rpm(lim.w)}): counts will be lost and the position drifts. Use fewer lines, a lower decoding factor, a faster counter, or limit the speed.`);
    status = { text: 'OVER LIMIT', tone: 'fail' };
  } else if (lim) status = { text: 'WITHIN LIMIT', tone: 'pass' };
  if (!incr && perSample > cpr / 2) warnings.push(`The shaft turns ${+(perSample / cpr).toPrecision(3)} rev per sample: more than half a turn, so the direction and turn count of a single-turn absolute reading are ambiguous. Sample faster or count turns.`);
  if (s.solveFor === 'ppr' && Math.abs(s.ppr - Math.round(s.ppr)) > 1e-9) notes.push(`Real encoders have a whole number of lines: use at least ${Math.ceil(s.ppr - 1e-9)} for this resolution (common catalogue values: 100, 256, 360, 500, 512, 1000, 1024, 2000, 2048, 2500, 4096, 5000).`);
  if (incr && s.decode === 4) notes.push('×4 edges are only as evenly spaced as the encoder’s phase and state-width errors allow (HEDS-55xx: up to ±45°e state-width error), so the extra resolution is not extra accuracy; the T method therefore times whole A periods.');
  if (incr && s.n > 0 && dT != null && (s.fClk * 2 * Math.PI) / (s.ppr * s.n) < 2) warnings.push('The timer clock is slower than the encoder period at this speed: the T method cannot measure it. Use the M method or a faster clock.');

  const item = (key: string, label: string, value: number | null, unit: string, display: string, extra: Partial<ResultItem> = {}): ResultItem => ({ key, label, value, unit, display, ...extra });
  const results: ResultItem[] = [];
  if (s.solveFor === 'ppr') results.push(item('ppr', 'Lines per rev', s.ppr, '', `${+s.ppr.toPrecision(6)}`, { symbol: 'N', solved: true, primary: true, note: `use ≥ ${Math.ceil(s.ppr - 1e-9)} lines with ×${s.decode}` }));
  results.push(
    item('res', 'Angular resolution', s.res, 'rad', angText(s.res), { symbol: 'Δθ', solved: s.solveFor === 'res', primary: true, note: `${+cpr.toPrecision(10)} counts/rev` }),
    item('cpr', 'Counts per rev', cpr, '', `${+cpr.toPrecision(10)}`, { symbol: 'C', primary: true, note: incr ? `${+s.ppr.toPrecision(6)} lines × ${s.decode}` : `2^${s.bits}` }),
    ...(travel > 0
      ? [item('linRes', 'Linear resolution', travel / cOut, 'm', si(travel / cOut, 'm', 4), { symbol: 'Δx', primary: true, note: `${si(travel, 'm', 3)} per output turn` })]
      : s.gear !== 1
        ? [item('resOut', 'Output resolution', (2 * Math.PI) / cOut, 'rad', angText((2 * Math.PI) / cOut), { symbol: 'Δθ_out', primary: true, note: `${+cOut.toPrecision(8)} counts per output turn` })]
        : []),
    ...(incr ? [item('fA', 'Output frequency', fA, 'Hz', si(fA, 'Hz', 4), { symbol: 'f_A', primary: true, tone: over && lim?.what.startsWith('encoder') ? 'fail' : '', note: `count rate ${si(fC, 'Hz', 4)}` })] : []),
    item('cOut', 'Counts per output turn', cOut, '', `${+cOut.toPrecision(10)}`, { symbol: 'C_out', group: 'Resolution', note: `gear ${+s.gear.toPrecision(6)}:1` }),
    ...(travel > 0 ? [item('countsPerMm', 'Counts per mm', cOut / travel / 1000, '1/mm', `${+(cOut / travel / 1000).toPrecision(6)}`, { symbol: 'C/mm', group: 'Resolution' })] : []),
    ...(incr
      ? [
          item('fCount', 'Count rate', fC, 'Hz', si(fC, 'Hz', 4), { symbol: 'f_c', group: 'Signals', tone: over && lim?.what.startsWith('counter') ? 'fail' : '' }),
          item('tEdge', 'Time between counts', fC > 0 ? 1 / fC : null, 's', fC > 0 ? si(1 / fC, 's', 4) : '—', { symbol: 't_c', group: 'Signals', note: 'nominal; ×4 edges vary with phase error' }),
          item('nMaxEnc', 'Max speed: encoder', limits.find((l) => l.what.startsWith('encoder'))?.w ?? null, 'rad/s', s.fEnc ? rpm((2 * Math.PI * s.fEnc) / s.ppr) : '—', { symbol: 'n_max,enc', group: 'Signals', note: s.fEnc ? `f_A = ${si(s.fEnc, 'Hz', 3)}` : 'limit not set' }),
          item('nMaxCnt', 'Max speed: counter', limits.find((l) => l.what.startsWith('counter'))?.w ?? null, 'rad/s', s.fCnt ? rpm((2 * Math.PI * s.fCnt) / cpr) : '—', { symbol: 'n_max,cnt', group: 'Signals', note: s.fCnt ? `f_c = ${si(s.fCnt, 'Hz', 3)}` : 'limit not set' }),
        ]
      : [item('posRate', 'Code changes per second', fC, 'Hz', si(fC, 'Hz', 4), { symbol: 'f_LSB', group: 'Signals' })]),
    item('perSample', 'Counts per sample', perSample, '', `${+perSample.toPrecision(4)}`, { symbol: 'm', group: 'Speed measurement', note: `at ${rpm(s.n)}, T_s ${si(s.ts, 's', 3)}` }),
    item('dnM', 'M method resolution', dM, 'rad/s', rpm(dM), { symbol: 'Δn_M', group: 'Speed measurement', note: perSample > 0 ? `${+((100 / perSample)).toPrecision(3)} % of the speed` : 'one count per sample' }),
    ...(incr
      ? [
          item('dnT', 'T method resolution', dT, 'rad/s', dT != null ? rpm(dT) : '—', { symbol: 'Δn_T', group: 'Speed measurement', note: dT != null && s.n > 0 ? `${+((100 * dT) / s.n).toPrecision(3)} % · one A period = ${si((2 * Math.PI) / (s.ppr * s.n), 's', 3)}` : 'needs a speed' }),
          item('nCross', 'M = T crossover', wx, 'rad/s', wx != null ? rpm(wx) : '—', { symbol: 'n_x', group: 'Speed measurement', note: 'T method finer below, M method above' }),
        ]
      : []),
  );

  return {
    calc: ID,
    ok: true,
    solveFor: s.solveFor,
    status,
    results,
    graphs: graphs(s, incr, cpr, lim, limits),
    tables: [],
    warnings,
    notes,
    summary: incr
      ? `${+s.ppr.toPrecision(6)} lines × ${s.decode} = ${+cpr.toPrecision(8)} counts/rev · ${angText(s.res)} · ${si(fA, 'Hz', 3)} at ${rpm(s.n)}`
      : `${s.bits} bit = ${+cpr.toPrecision(10)} positions · ${angText(s.res)}`,
    details: { cpr, cOut, travel, fA, fC, limit: lim?.w ?? null, dM, dT, wx },
  };
}

function graphs(s: EncoderState, incr: boolean, cpr: number, lim: { w: number } | null, limits: { w: number; what: string }[]): GraphSpec[] {
  const nTop = Math.max(s.n, lim?.w ?? 0, 1e-6) * 1.25;
  const x = [0, nTop / RPM];
  const out: GraphSpec[] = [];
  if (incr) {
    const hl = [
      ...(s.fEnc ? [{ value: s.fEnc, label: `encoder ${si(s.fEnc, 'Hz', 3)}`, axis: 'f', color: '#8b1e1e', dash: [6, 4] }] : []),
      ...(s.fCnt ? [{ value: s.fCnt, label: `counter ${si(s.fCnt, 'Hz', 3)}`, axis: 'f', color: '#8b1e1e', dash: [2, 3] }] : []),
    ];
    out.push({
      id: 'freq-speed',
      title: 'Frequency vs speed',
      x: { label: 'Encoder speed', unit: 'rpm' },
      y: [{ id: 'f', label: 'Frequency', unit: 'Hz', includeZero: true }],
      series: [
        { label: 'Output f_A', x, y: x.map((n) => (s.ppr * n) / 60), axis: 'f', width: 2.2 },
        { label: `Count rate ×${s.decode}`, x, y: x.map((n) => (cpr * n) / 60), axis: 'f', color: '#c47b17', width: 1.8 },
      ],
      hlines: hl,
      vlines: [{ value: s.n / RPM, label: rpm(s.n) }, ...limits.map((l) => ({ value: l.w / RPM, label: '', color: '#8b1e1e', dash: [2, 3] }))],
      markers: [{ x: s.n / RPM, y: (s.ppr * s.n) / (2 * Math.PI), axis: 'f', label: si((s.ppr * s.n) / (2 * Math.PI), 'Hz', 3) }],
    });
  }
  // speed-measurement resolution, log–log over 4 decades around the operating speed
  const wc = s.n > 0 ? s.n : 1000 * RPM;
  const N = 121;
  const ws = Array.from({ length: N }, (_, i) => wc * 10 ** (-3 + (4 * i) / (N - 1)));
  const dM = mResolution(cpr, s.ts);
  out.push({
    id: 'speed-resolution',
    title: 'Speed measurement resolution (one step, % of the speed)',
    x: { label: 'Encoder speed', unit: 'rpm', log: true },
    y: [{ id: 'd', label: 'Resolution', unit: '%', log: true }],
    series: [
      { label: 'M method (count in T_s)', x: ws.map((w) => w / RPM), y: ws.map((w) => (100 * dM) / w), axis: 'd', width: 2.2 },
      ...(incr ? [{ label: 'T method (time one period)', x: ws.map((w) => w / RPM), y: ws.map((w) => (100 * tResolution(s.ppr, s.fClk, w)) / w), axis: 'd', color: '#c47b17', width: 1.8 }] : []),
    ],
    vlines: s.n > 0 ? [{ value: s.n / RPM, label: rpm(s.n) }] : [],
  });
  return out;
}

export const def: CalcDef<EncoderState> = {
  id: ID,
  version: '0.1.1',
  method:
    'Incremental encoder: counts/rev = lines × decoding (×1/×2/×4), resolution 360°/C, output frequency f_A = N·n/60 and count rate k·N·n/60 against the encoder and counter limits (Broadcom HEDS-55xx data sheet: f = rpm·N/60); absolute: 2^bits positions. Linear resolution through a gear and a screw lead or wheel circumference. Speed measurement: M method Δn = 60/(C·T_s), T method Δn ≈ n²·N/(60·f_clk) (Ohmae et al. 1982; Briz et al. 1994).',
  fields,
  defaults,
  solve: {
    default: 'res',
    analysis: 'res',
    options: [
      { key: 'res', label: 'Resolution from the lines or bits' },
      { key: 'ppr', label: 'Lines for a target resolution (incremental)' },
    ],
  },
  compute,
  sync: (s) => {
    if (s.type === 'absolute' && s.solveFor === 'ppr') s.solveFor = 'res';
  },
  examples: [
    { id: 'heds5540', label: 'HEDS-5540 #A, 500 lines ×4, 3000 rpm, 100 kHz encoder limit', state: defaults() },
    { id: 'gearmotor-hall', label: '12-line Hall encoder on a 30:1 gearmotor, ×4, 6000 rpm motor', state: { ...defaults(), ppr: 12, gear: 30, n: 6000 * RPM, fEnc: null, fCnt: null, ts: 10e-3 } },
    { id: 'ball-screw', label: '2500 lines ×4 on a 5 mm ball screw, 1 MHz counter', state: { ...defaults(), ppr: 2500, load: 'screw', lead: 5e-3, n: 3000 * RPM, fEnc: 500e3, fCnt: 1e6, ts: 250e-6, tsUnit: 'µs' } },
    { id: 'lines-for-res', label: 'Lines for 0.01° with ×4 decoding', state: { ...defaults(), solveFor: 'ppr', res: (0.01 * Math.PI) / 180, resUnit: '°', fEnc: null } },
    { id: 'absolute-17', label: 'Absolute 17-bit encoder at 3000 rpm, 62.5 µs sampling', state: { ...defaults(), type: 'absolute', bits: 17, resUnit: 'arcsec', ts: 62.5e-6, tsUnit: 'µs' } },
    { id: 'over-limit', label: 'Edge case: 2000 lines at 6000 rpm on a 100 kHz encoder', state: { ...defaults(), ppr: 2000, n: 6000 * RPM } },
  ],
};
