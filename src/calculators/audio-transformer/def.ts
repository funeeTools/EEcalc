/** Audio transformer — calculator definition (line/matching transformer and 70 V / 100 V speaker lines). DOM-free. */

import type { CalcDef, CalcReport, GraphSpec, ResultItem } from '@/core/calc/types';
import { InputError, errorReport, failReport } from '@/core/calc/types';
import type { FieldSpec } from '@/core/form/form';
import { si } from '@/core/units';
import { U_CAP, U_IND, U_OHM } from '@/core/unitsets';
import { type LineXfmr, abs, band, fHighLeak, fLowEst, fRes, inputImpedance, insertionLossDb, logspace, ratioMid, relDb, tapImpedance, tapPower, zinMid } from './model';

export type Mode = 'line' | 'cv';

export interface XfmrState {
  solveFor: 'n' | 'z1' | 'z2' | 'ztap' | 'ptap';
  mode: Mode;
  // ── line / matching transformer
  /** turns ratio N₁/N₂ */
  n: number;
  z1: number;
  z1Unit: string;
  z2: number;
  z2Unit: string;
  /** mid-band rms voltage at the primary terminals */
  v1: number;
  v1Unit: string;
  rs: number;
  rsUnit: string;
  r1: number;
  r1Unit: string;
  r2: number;
  r2Unit: string;
  lp: number;
  lpUnit: string;
  /** leakage inductance referred to the primary; null = not modelled */
  llk: number | null;
  llkUnit: string;
  /** shunt capacitance across the secondary; null = none */
  c2: number | null;
  c2Unit: string;
  // ── constant-voltage line
  lineStd: '70.7' | '100' | '25' | 'custom';
  vline: number;
  ptap: number;
  ztap: number;
  ztapUnit: string;
  nspk: number;
  zspk: number;
  pamp: number;
}

export const defaults = (): XfmrState => ({
  solveFor: 'n',
  mode: 'line',
  n: 25,
  z1: 5000,
  z1Unit: 'kΩ',
  z2: 8,
  z2Unit: 'Ω',
  v1: 150,
  v1Unit: 'V',
  rs: 2000,
  rsUnit: 'kΩ',
  r1: 150,
  r1Unit: 'Ω',
  r2: 0.4,
  r2Unit: 'Ω',
  lp: 15,
  lpUnit: 'H',
  llk: 10e-3,
  llkUnit: 'mH',
  c2: 200e-9,
  c2Unit: 'nF',
  lineStd: '70.7',
  vline: 70.7,
  ptap: 5,
  ztap: 1000,
  ztapUnit: 'Ω',
  nspk: 8,
  zspk: 8,
  pamp: 60,
});

const ID = 'audio/audio-transformer';
const LINE_V: Record<string, number> = { '70.7': 70.7, '100': 100, '25': 25 };
const U_Z = { ...U_OHM, 'GΩ': 1e9, 'TΩ': 1e12, 'µΩ': 1e-6 };
const U_L = { ...U_IND, H: 1 };
const U_C = { ...U_CAP };
const U_V = { V: 1, mV: 1e-3, 'µV': 1e-6, kV: 1e3 };
const analysisOf = (s: { mode?: string }) => (s.mode === 'cv' ? 'ztap' : 'z1');
const isLine = (s: Record<string, any>) => s.mode !== 'cv';

// Fields of one application are hidden in the other; each section keeps at least one visible row in both.
const onlyLine = (f: FieldSpec): FieldSpec => ({ ...f, visible: isLine } as FieldSpec);
const onlyCv = (f: FieldSpec): FieldSpec => ({ ...f, visible: (s: Record<string, any>) => s.mode === 'cv' } as FieldSpec);
const fields: FieldSpec[] = [
  {
    kind: 'section',
    title: 'Transformer',
    fields: [{
        kind: 'select', key: 'mode', label: 'Transformer',
        options: [
          { value: 'line', label: 'Line / matching transformer' },
          { value: 'cv', label: '70 V / 100 V speaker line' },
        ],
        help: 'Line / matching: one transformer between a source and a load (microphone, line, DI, valve output). Speaker line: constant-voltage distribution with a tapped transformer at every loudspeaker.',
        // the targets of the other application do not carry over: analyse the entered values instead
        apply: (_v, s) => {
          s.solveFor = analysisOf(s);
        },
      },
      ...([{ kind: 'number', key: 'n', symbol: 'n', label: 'Turns ratio N₁/N₂', suffix: ': 1', solvable: true, min: 1e-3, max: 1e3, limitNote: 'A turns ratio is a positive number from 1 : 1000 to 1000 : 1; 0.1 means a 1 : 10 step-up.', help: 'Primary turns divided by secondary turns. Above 1 steps the voltage down (valve output, DI), below 1 steps it up (microphone input: 0.1 = 1 : 10). Impedances scale by n².' },
      { kind: 'number', key: 'z1', symbol: 'Z₁', label: 'Primary impedance', units: U_Z, unitKey: 'z1Unit', solvable: true, min: 1e-9, max: 1e15, limitNote: 'An impedance must be more than 0 Ω.', help: 'Nominal impedance the source sees at the primary: the load reflected through the ratio, Z₁ = n²·Z₂ (ideal windings).' },
      { kind: 'number', key: 'z2', symbol: 'Z₂', label: 'Secondary load', units: U_Z, unitKey: 'z2Unit', solvable: true, min: 1e-3, max: 1e9, limitNote: 'A load must be more than 0 Ω; a short circuit draws no voltage.', help: 'Load on the secondary (loudspeaker, preamp input, line input), taken as a resistance.' }] as FieldSpec[]).map(onlyLine),
      ...([{
        kind: 'select', key: 'lineStd', label: 'Line voltage',
        options: [
          { value: '70.7', label: '70.7 V (70 V line)' },
          { value: '100', label: '100 V' },
          { value: '25', label: '25 V' },
          { value: 'custom', label: 'Custom' },
        ],
        help: 'Rated rms line voltage at full amplifier output. 70.7 V is the North-American “70 V” system, 100 V is common in Europe and Asia, 25 V is a low-voltage variant.',
        apply: (v, s) => {
          if (LINE_V[v] != null) s.vline = LINE_V[v];
        },
      },
      { kind: 'number', key: 'vline', symbol: 'V_line', label: 'Line voltage', unit: 'V', min: 1, max: 1000, limitNote: 'Constant-voltage lines run at tens of volts (25, 70.7 or 100 V); this page accepts 1 V to 1 kV.' },
      { kind: 'number', key: 'ptap', symbol: 'P_tap', label: 'Tap power', unit: 'W', solvable: true, min: 1e-4, max: 1e5, limitNote: 'A tap delivers some power, more than 0 W.', help: 'Power the selected transformer tap draws at the rated line voltage (the tap label: 1 W, 2 W, 5 W…).' },
      { kind: 'number', key: 'ztap', symbol: 'Z_tap', label: 'Tap impedance', units: U_Z, unitKey: 'ztapUnit', solvable: true, min: 1e-5, max: 1e10, limitNote: 'An impedance must be more than 0 Ω.', help: 'Primary impedance of that tap: Z = V²/P. Some transformers are labelled in ohms instead of watts.' }] as FieldSpec[]).map(onlyCv),
    ],
  },
  {
    kind: 'section',
    title: 'Circuit',
    fields: [
      ...([{ kind: 'number', key: 'v1', symbol: 'V₁', label: 'Primary voltage', units: U_V, unitKey: 'v1Unit', min: 0, max: 1e5, help: 'Mid-band rms signal at the primary terminals. Sets the secondary voltage, the currents and the power.' },
      { kind: 'number', key: 'rs', symbol: 'R_s', label: 'Source resistance', units: U_OHM, unitKey: 'rsUnit', min: 0, max: 1e9, limitNote: 'A resistance cannot be negative; 0 Ω is an ideal voltage source.', help: 'Output impedance of whatever drives the primary: op-amp output resistor, microphone, valve plate resistance. A lower source impedance extends the bass.' },
      { kind: 'number', key: 'r1', symbol: 'R₁', label: 'Primary DC resistance', units: U_OHM, unitKey: 'r1Unit', min: 0, max: 1e7, limitNote: 'A winding resistance cannot be negative; 0 Ω is an ideal winding.', help: 'Copper resistance of the primary winding (data sheet or ohmmeter).' },
      { kind: 'number', key: 'r2', symbol: 'R₂', label: 'Secondary DC resistance', units: U_OHM, unitKey: 'r2Unit', min: 0, max: 1e7, limitNote: 'A winding resistance cannot be negative; 0 Ω is an ideal winding.', help: 'Copper resistance of the secondary winding.' },
      { kind: 'number', key: 'lp', symbol: 'L_p', label: 'Primary inductance', units: U_L, unitKey: 'lpUnit', min: 1e-6, max: 1e5, limitNote: 'Every real transformer has finite primary inductance; it sets the low-frequency limit.', help: 'Open-circuit inductance of the primary (the magnetising inductance). It falls at very low signal levels and near saturation; use the value at the level of interest.' },
      { kind: 'number', key: 'llk', symbol: 'L_lk', label: 'Leakage inductance', units: U_L, unitKey: 'llkUnit', min: 0, max: 100, optional: true, zeroHint: 'none', help: 'Leakage inductance referred to the primary (measured at the primary with the secondary shorted). Blank = not modelled.' },
      { kind: 'number', key: 'c2', symbol: 'C₂', label: 'Secondary capacitance', units: U_C, unitKey: 'c2Unit', min: 0, max: 1e-3, optional: true, zeroHint: 'none', help: 'Shunt capacitance across the secondary: winding capacitance referred there plus cable and load capacitance. It resonates with the leakage inductance. Blank = none.' }] as FieldSpec[]).map(onlyLine),
      ...([{ kind: 'number', key: 'nspk', symbol: 'N', label: 'Number of speakers', min: 1, max: 10000, integer: true, limitNote: 'At least one loudspeaker is on the line.', help: 'Loudspeakers on the line, all on this tap.' },
      { kind: 'number', key: 'zspk', symbol: 'Z_spk', label: 'Speaker impedance', unit: 'Ω', min: 0.5, max: 1000, limitNote: 'A loudspeaker impedance must be more than 0 Ω.', help: 'Nominal impedance of each loudspeaker on its transformer’s secondary (4, 8 or 16 Ω).' },
      { kind: 'number', key: 'pamp', symbol: 'P_amp', label: 'Amplifier rating', unit: 'W', min: 1e-3, max: 1e6, limitNote: 'The amplifier must deliver more than 0 W.', help: 'Rated output power of the amplifier at this line voltage.' }] as FieldSpec[]).map(onlyCv),
    ],
  },
];

const finite = (x: unknown): x is number => typeof x === 'number' && Number.isFinite(x);
const fmtF = (f: number | null) => (f == null ? '—' : si(f, 'Hz', 4));
const fmtDb = (x: number) => `${x >= 0 ? '+' : '−'}${Math.abs(x).toFixed(2)} dB`;
const fmtRatio = (n: number) => (n >= 1 ? `${+n.toPrecision(4)} : 1` : `1 : ${+(1 / n).toPrecision(4)}`);
const dBu = (v: number) => 20 * Math.log10(v / Math.sqrt(0.6));
const LABEL: Record<string, string> = { n: 'Turns ratio', z1: 'Primary impedance', z2: 'Secondary load', v1: 'Primary voltage', rs: 'Source resistance', r1: 'Primary DC resistance', r2: 'Secondary DC resistance', lp: 'Primary inductance', llk: 'Leakage inductance', c2: 'Secondary capacitance', vline: 'Line voltage', ptap: 'Tap power', ztap: 'Tap impedance', nspk: 'Number of speakers', zspk: 'Speaker impedance', pamp: 'Amplifier rating' };

export function compute(st: XfmrState): CalcReport {
  try {
    return st.mode === 'cv' ? runCv(st) : runLine(st);
  } catch (e) {
    return { ...errorReport(ID, e), solveFor: st.solveFor };
  }
}

const item = (key: string, label: string, value: number | null, unit: string, display: string, extra: Partial<ResultItem> = {}): ResultItem => ({ key, label, value: value != null && Number.isFinite(value) ? value : null, unit, display, ...extra });

function runLine(st: XfmrState): CalcReport {
  const s: XfmrState = { ...st };
  if (!['n', 'z1', 'z2'].includes(s.solveFor)) s.solveFor = 'z1';
  for (const k of (['n', 'z1', 'z2', 'v1', 'rs', 'r1', 'r2', 'lp'] as const).filter((k) => k !== s.solveFor)) if (!finite(s[k])) throw new InputError(`${LABEL[k]} is not a number.`, [`${LABEL[k]} needs a finite number, such as 25, 4k7 or 15.`]);
  for (const k of ['n', 'z1', 'z2'] as const) if (k !== s.solveFor && !(s[k] > 0)) throw new InputError(`${LABEL[k]} must be more than 0.`, ['The impedance ratio of a transformer is the square of its turns ratio, Z₁ = n² × Z₂, so the ratio and both impedances must be above 0.']);
  for (const k of ['rs', 'r1', 'r2', 'v1'] as const) if (s[k] < 0) throw new InputError(`${LABEL[k]} cannot be negative.`, [`${LABEL[k]} is 0 or more.`]);
  if (!(s.lp > 0)) throw new InputError('Primary inductance must be more than 0.', ['The primary inductance carries the magnetising current; without it the transformer would short the source at every frequency.']);
  for (const k of ['llk', 'c2'] as const) if (s[k] != null && !(finite(s[k]) && s[k]! >= 0)) throw new InputError(`${LABEL[k]} cannot be negative.`, ['Enter 0 or more, or leave the box blank to leave it out of the model.']);

  // ── solve the ideal impedance relation Z₁ = n²·Z₂
  if (s.solveFor === 'n') s.n = Math.sqrt(s.z1 / s.z2);
  else if (s.solveFor === 'z1') s.z1 = s.n * s.n * s.z2;
  else s.z2 = s.z1 / (s.n * s.n);

  const k: LineXfmr = { n: s.n, rs: s.rs, r1: s.r1, r2: s.r2, rl: s.z2, lp: s.lp, llk: s.llk ?? 0, c2: s.c2 ?? 0 };
  const zin = zinMid(k);
  const ratio = ratioMid(k);
  const v2 = s.v1 * ratio;
  const i1 = s.v1 / zin;
  const i2 = v2 / s.z2;
  const p2 = (v2 * v2) / s.z2;
  const p1 = s.v1 * i1;
  const il = insertionLossDb(k);
  const b = band(k);
  const fLe = fLowEst(k);
  const fHe = fHighLeak(k);
  const fr = fRes(k);
  const warnings: string[] = [];
  const notes: string[] = [];

  const results: ResultItem[] = [];
  if (s.solveFor === 'n') results.push(item('n', 'Turns ratio N₁/N₂', s.n, '', fmtRatio(s.n), { symbol: 'n', primary: true, solved: true, note: `impedance ratio ${+(s.n * s.n).toPrecision(5)} : 1` }));
  if (s.solveFor === 'z1') results.push(item('z1', 'Primary impedance', s.z1, 'Ω', si(s.z1, 'Ω', 4), { symbol: 'Z₁', primary: true, solved: true, note: `n²·Z₂, ratio ${fmtRatio(s.n)}` }));
  if (s.solveFor === 'z2') results.push(item('z2', 'Secondary load', s.z2, 'Ω', si(s.z2, 'Ω', 4), { symbol: 'Z₂', primary: true, solved: true, note: `Z₁/n², ratio ${fmtRatio(s.n)}` }));
  results.push(
    item('v2', 'Secondary voltage', v2, 'V', si(v2, 'V', 4), { symbol: 'V₂', primary: true, note: `${fmtDb(20 * Math.log10(ratio))} from V₁${v2 > 0 ? ` · ${dBu(v2).toFixed(1)} dBu` : ''}` }),
    item('fL', 'Low −3 dB frequency', b.fL, 'Hz', b.noPassband ? '— (no passband)' : b.fL == null ? '< 1 mHz' : fmtF(b.fL), { symbol: 'f_L', primary: true, tone: b.fL != null && b.fL > 20 ? 'warn' : '' }),
    item('fH', 'High −3 dB frequency', b.fH, 'Hz', b.noPassband ? '— (no passband)' : b.fH == null ? 'not limited (no L_lk, C₂)' : fmtF(b.fH), { symbol: 'f_H', primary: true, tone: b.fH != null && b.fH < 20e3 ? 'warn' : '' }),
    item('il', 'Insertion loss', il, 'dB', fmtDb(il), { primary: true, note: 'winding resistance, against an ideal transformer' }),
  );
  const gl = 'Levels';
  results.push(
    item('ratioDb', 'Level change V₂/V₁', 20 * Math.log10(ratio), 'dB', fmtDb(20 * Math.log10(ratio)), { group: gl, note: `ideal ${fmtDb(-20 * Math.log10(s.n))}` }),
    item('i1', 'Primary current', i1, 'A', si(i1, 'A', 4), { symbol: 'I₁', group: gl }),
    item('i2', 'Secondary current', i2, 'A', si(i2, 'A', 4), { symbol: 'I₂', group: gl }),
    item('p2', 'Power into the load', p2, 'W', si(p2, 'W', 4), { symbol: 'P₂', group: gl }),
    item('eff', 'Efficiency (mid-band)', p1 > 0 ? p2 / p1 : null, '', p1 > 0 ? `${((p2 / p1) * 100).toFixed(1)} %` : '—', { symbol: 'η', group: gl, note: 'copper loss only' }),
    item('v1dBu', 'Primary level', s.v1 > 0 ? dBu(s.v1) : null, 'dBu', s.v1 > 0 ? `${dBu(s.v1).toFixed(1)} dBu` : '—', { group: gl, note: '0 dBu = 0.7746 V' }),
  );
  const gz = 'Impedances';
  results.push(
    item('zin', 'Input impedance (mid-band)', zin, 'Ω', si(zin, 'Ω', 4), { symbol: 'Z_in', group: gz, note: 'R₁ + n²(R₂ + Z₂)' }),
    item('zoutSrc', 'Source seen from the load', (s.rs + s.r1) / (s.n * s.n) + s.r2, 'Ω', si((s.rs + s.r1) / (s.n * s.n) + s.r2, 'Ω', 4), { symbol: 'Z_out', group: gz, note: '(R_s + R₁)/n² + R₂' }),
    item('xlpAt20', 'Reactance of L_p at 20 Hz', 2 * Math.PI * 20 * s.lp, 'Ω', si(2 * Math.PI * 20 * s.lp, 'Ω', 4), { group: gz }),
  );
  const gb = 'Bandwidth estimates';
  results.push(
    item('fLest', 'f_L from L_p (first order)', fLe, 'Hz', fmtF(fLe), { group: gb, note: '(R_s + R₁) ‖ n²(R₂ + Z₂) / 2πL_p' }),
    item('fHleak', 'f_H from L_lk alone', Number.isFinite(fHe) ? fHe : null, 'Hz', Number.isFinite(fHe) ? fmtF(fHe) : '—', { group: gb, note: '(R_s + Z_in)/2πL_lk' }),
    item('fRes', 'L_lk–C₂ resonance', Number.isFinite(fr) ? fr : null, 'Hz', Number.isFinite(fr) ? fmtF(fr) : '—', { group: gb, note: '1/(2π√(L_lk·C₂/n²))' }),
    item('peakDb', 'Largest rise above mid-band', b.peakDb > 0.01 ? b.peakDb : 0, 'dB', b.peakDb > 0.01 ? `${fmtDb(b.peakDb)} at ${fmtF(b.fPeak)}` : 'none', { group: gb, tone: b.peakDb > 1 ? 'warn' : '' }),
  );

  if (b.noPassband) warnings.push('The response never comes within 3 dB of the mid-band level: the low-frequency corner from L_p lies above the high-frequency limit. Raise the primary inductance or lower the leakage inductance and capacitance.');
  if (b.fL != null && b.fL > 20) warnings.push(`The bass is 3 dB down at ${fmtF(b.fL)}, above 20 Hz. More primary inductance or a lower source impedance extends it (f_L ∝ (R_s + R₁) ‖ n²Z₂ / L_p).`);
  if (b.fH != null && b.fH < 20e3) warnings.push(`The treble is 3 dB down at ${fmtF(b.fH)}, below 20 kHz. Lower the leakage inductance or the capacitance on the secondary, or the impedances around them.`);
  if (b.peakDb > 1) warnings.push(`The leakage inductance and the secondary capacitance ring: the response rises ${fmtDb(b.peakDb)} at ${fmtF(b.fPeak)}. Load the secondary properly or add a damping RC network across it.`);
  if (il < -3) notes.push(`The windings lose ${fmtDb(-il).slice(1)}: their resistance is a large part of the impedances. Use a transformer with lower DC resistance or higher-impedance source and load.`);
  if (s.llk == null && s.c2 == null) notes.push('No leakage inductance or capacitance entered: the high-frequency limit is not modelled.');
  notes.push('Linear model: core loss, saturation and the fall of inductance at very low levels are not included; check the maker’s maximum level at the lowest frequency.');

  return {
    calc: ID,
    ok: true,
    solveFor: s.solveFor,
    results,
    graphs: lineGraphs(k, b),
    tables: [],
    warnings,
    notes,
    summary: `${fmtRatio(s.n)} · ${si(s.z1, 'Ω', 3)} : ${si(s.z2, 'Ω', 3)} · ${b.fL != null ? fmtF(b.fL) : '—'} … ${b.fH != null ? fmtF(b.fH) : '∞'} (−3 dB)`,
    details: { mode: 'line', n: s.n, zin, ratio, v2, band: b, fLest: fLe, fHleak: fHe, fRes: fr, il },
  };
}

function lineGraphs(k: LineXfmr, b: ReturnType<typeof band>): GraphSpec[] {
  const lo = Math.min(10, (b.fL ?? 10) / 5);
  const hi = Math.max(200e3, (b.fH ?? 100e3) * 5, Number.isFinite(fRes(k)) ? fRes(k) * 3 : 0);
  const fs = logspace(Math.max(lo, 1e-3), Math.min(hi, 1e10), 400);
  const k0 = { ...k, rs: 0 };
  const resp: GraphSpec = {
    id: 'response',
    title: 'Frequency response',
    subtitle: 'relative to the mid-band level',
    x: { label: 'Frequency', unit: 'Hz', log: true },
    y: [{ id: 'db', label: 'Response', unit: 'dB' }],
    series: [
      { label: 'This source', x: fs, y: fs.map((f) => Math.max(-60, relDb(k, f))), axis: 'db', width: 2.4, color: '#1f4e5f' },
      ...(k.rs > 0 ? [{ label: 'From a 0 Ω source', x: fs, y: fs.map((f) => Math.max(-60, relDb(k0, f))), axis: 'db', width: 1.3, color: '#9a8f7a', dash: [5, 3] }] : []),
    ],
    hlines: [{ value: -3, label: '−3 dB', axis: 'db', color: '#8b1e1e', dash: [4, 3] }],
    vlines: [20, 20e3].map((v) => ({ value: v, label: si(v, 'Hz', 2), color: '#9a8f7a', dash: [2, 3] })),
    markers: [b.fL, b.fH].filter((f): f is number => f != null && f >= fs[0] && f <= fs[fs.length - 1]).map((f) => ({ x: f, y: -3, axis: 'db', label: si(f, 'Hz', 3), color: '#8b1e1e' })),
  };
  const zin: GraphSpec = {
    id: 'zin',
    title: 'Impedance seen by the source',
    x: { label: 'Frequency', unit: 'Hz', log: true },
    y: [{ id: 'z', label: '|Z_in|', unit: 'Ω', log: true }],
    series: [{ label: '|Z_in|', x: fs, y: fs.map((f) => Math.max(1e-6, abs(inputImpedance(k, f)))), axis: 'z', width: 2.2, color: '#1f4e5f' }],
    hlines: [{ value: zinMid(k), label: `mid-band ${si(zinMid(k), 'Ω', 3)}`, axis: 'z', color: '#9a8f7a', dash: [3, 3] }],
  };
  return [resp, zin];
}

function runCv(st: XfmrState): CalcReport {
  const s: XfmrState = { ...st };
  if (s.solveFor !== 'ptap' && s.solveFor !== 'ztap') s.solveFor = 'ztap';
  for (const k of (['vline', 'ptap', 'ztap', 'nspk', 'zspk', 'pamp'] as const).filter((k) => k !== s.solveFor)) if (!finite(s[k])) throw new InputError(`${LABEL[k]} is not a number.`, [`${LABEL[k]} needs a finite number, such as 70.7, 5 or 8.`]);
  if (!(s.vline > 0)) throw new InputError('Line voltage must be more than 0.', ['A constant-voltage line is rated by its rms voltage at full amplifier output: 70.7 V, 100 V or 25 V.']);
  const given = s.solveFor === 'ztap' ? 'ptap' : 'ztap';
  if (!(s[given] > 0)) throw new InputError(`${LABEL[given]} must be more than 0.`, ['Each tap draws P = V²/Z from the line, so both the tap power and its impedance are above 0.']);
  for (const k of ['nspk', 'zspk', 'pamp'] as const) if (!(s[k] > 0)) throw new InputError(`${LABEL[k]} must be more than 0.`, [`${LABEL[k]} is above 0.`]);
  const nspk = Math.round(s.nspk);
  if (s.solveFor === 'ztap') s.ztap = tapImpedance(s.vline, s.ptap);
  else {
    s.ptap = tapPower(s.vline, s.ztap);
    if (s.ptap > 1e5)
      return failReport(ID, `A tap impedance of ${si(s.ztap, 'Ω', 3)} on a ${si(s.vline, 'V', 4)} line would draw ${si(s.ptap, 'W', 3)}, more than any loudspeaker tap.`, [
        'Each tap draws its power from the fixed line voltage, so a lower tap impedance draws more power:',
        { eq: 'P_tap = V_line² / Z_tap' },
        `Check the impedance: on this line a 1 W tap is ${si(s.vline * s.vline, 'Ω', 3)} and a 100 W tap ${si((s.vline * s.vline) / 100, 'Ω', 3)}.`,
      ], { solveFor: s.solveFor });
    if (s.ptap < 1e-4)
      return failReport(ID, `A tap impedance of ${si(s.ztap, 'Ω', 3)} on a ${si(s.vline, 'V', 4)} line would draw only ${si(s.ptap, 'W', 3)}, far less than any loudspeaker tap.`, [
        'Each tap draws its power from the fixed line voltage, so a higher tap impedance draws less power:',
        { eq: 'P_tap = V_line² / Z_tap' },
        `Check the impedance: on this line a 1 W tap is ${si(s.vline * s.vline, 'Ω', 3)}.`,
      ], { solveFor: s.solveFor });
  }

  const pTot = nspk * s.ptap;
  const zTot = s.ztap / nspk;
  const iLine = pTot / s.vline;
  const zMin = (s.vline * s.vline) / s.pamp;
  const use = pTot / s.pamp;
  const vSec = Math.sqrt(s.ptap * s.zspk);
  const nSpkX = s.vline / vSec;
  const maxN = Math.floor(s.pamp / s.ptap + 1e-9);
  const warnings: string[] = [];
  const notes: string[] = [];
  const results: ResultItem[] = [];
  if (s.solveFor === 'ztap') results.push(item('ztap', 'Tap impedance', s.ztap, 'Ω', si(s.ztap, 'Ω', 4), { symbol: 'Z_tap', primary: true, solved: true, note: `V²/P at ${si(s.vline, 'V', 4)}` }));
  else results.push(item('ptap', 'Tap power', s.ptap, 'W', si(s.ptap, 'W', 4), { symbol: 'P_tap', primary: true, solved: true, note: `V²/Z at ${si(s.vline, 'V', 4)}` }));
  results.push(
    item('pTot', 'Total power', pTot, 'W', si(pTot, 'W', 4), { symbol: 'ΣP', primary: true, tone: use > 1 ? 'fail' : '', note: `${nspk} × ${si(s.ptap, 'W', 3)}` }),
    item('zTot', 'Load on the amplifier', zTot, 'Ω', si(zTot, 'Ω', 4), { symbol: 'Z_tot', primary: true, tone: use > 1 ? 'fail' : '', note: `minimum ${si(zMin, 'Ω', 4)} for this amplifier` }),
    item('use', 'Amplifier loading', use, '', `${(use * 100).toFixed(1)} %`, { primary: true, tone: use > 1 ? 'fail' : '', note: `of ${si(s.pamp, 'W', 4)}` }),
  );
  const ga = 'Line and amplifier';
  results.push(
    item('iLine', 'Line current', iLine, 'A', si(iLine, 'A', 4), { symbol: 'I_line', group: ga }),
    item('zMin', 'Smallest load allowed', zMin, 'Ω', si(zMin, 'Ω', 4), { symbol: 'Z_min', group: ga, note: 'V²/P_amp' }),
    item('maxN', 'Speakers on this tap at full rating', maxN, '', `${maxN}`, { group: ga }),
    item('iTap', 'Current per tap', s.ptap / s.vline, 'A', si(s.ptap / s.vline, 'A', 4), { group: ga }),
  );
  const gs = 'Each loudspeaker transformer';
  results.push(
    item('vSec', 'Speaker voltage', vSec, 'V', si(vSec, 'V', 4), { symbol: 'V_spk', group: gs, note: '√(P·Z_spk)' }),
    item('nSpkX', 'Turns ratio for this tap', nSpkX, '', fmtRatio(nSpkX), { symbol: 'n', group: gs, note: 'V_line / V_spk' }),
    item('zRatio', 'Impedance ratio', nSpkX * nSpkX, '', `${si(s.ztap, 'Ω', 4)} : ${si(s.zspk, 'Ω', 3)}`, { group: gs }),
  );
  if (use > 1) warnings.push(`The taps draw ${si(pTot, 'W', 3)}, more than the amplifier’s ${si(s.pamp, 'W', 3)}: the load (${si(zTot, 'Ω', 3)}) is below its minimum (${si(zMin, 'Ω', 3)}). Use lower taps, fewer speakers (at most ${maxN}), or a larger amplifier.`);
  if (Math.abs(s.nspk - nspk) > 1e-9) notes.push(`Number of speakers rounded to ${nspk}.`);
  notes.push('Rated values: real transformers lose about 1 dB (insertion loss), and loudspeaker impedance varies with frequency, so the amplifier sees a little less than the rated load.');

  return {
    calc: ID,
    ok: true,
    solveFor: s.solveFor,
    results,
    graphs: [cvGraph(s, nspk, zMin)],
    tables: [],
    warnings,
    notes,
    summary: `${si(s.vline, 'V', 4)} line · ${nspk} × ${si(s.ptap, 'W', 3)} = ${si(pTot, 'W', 4)} · ${si(zTot, 'Ω', 4)} on a ${si(s.pamp, 'W', 4)} amplifier`,
    details: { mode: 'cv', pTot, zTot, zMin, use, vSec, nSpkX, maxN },
  };
}

function cvGraph(s: XfmrState, nspk: number, zMin: number): GraphSpec {
  const nMax = Math.max(4, Math.ceil(Math.max(nspk, s.pamp / s.ptap) * 1.5));
  const ns = Array.from({ length: Math.min(nMax, 400) }, (_, i) => 1 + Math.round(((nMax - 1) * i) / Math.max(1, Math.min(nMax, 400) - 1)));
  return {
    id: 'load',
    title: 'Load on the amplifier versus number of speakers',
    x: { label: 'Speakers on the line', unit: '', integer: true },
    y: [{ id: 'z', label: 'Load impedance', unit: 'Ω', log: true }],
    series: [{ label: `${si(s.ptap, 'W', 3)} taps`, x: ns, y: ns.map((n) => s.ztap / n), axis: 'z', width: 2.2, color: '#1f4e5f' }],
    hlines: [{ value: zMin, label: `amplifier minimum ${si(zMin, 'Ω', 3)}`, axis: 'z', color: '#8b1e1e', dash: [4, 3] }],
    markers: [{ x: nspk, y: s.ztap / nspk, axis: 'z', label: `${nspk} → ${si(s.ztap / nspk, 'Ω', 3)}`, color: nspk * s.ptap > s.pamp ? '#8b1e1e' : '#1f4e5f' }],
  };
}

export const def: CalcDef<XfmrState> = {
  id: ID,
  version: '0.1.1',
  method: 'Ideal ratio Z₁ = n²Z₂, V₂ = V₁/n; real response from the exact equivalent circuit referred to the primary (R_s, R₁, shunt L_p, series L_lk, n²R₂, C₂/n², n²R_L) with −3 dB points found on it (Whitlock, “Audio Transformers”, in Ballou, Handbook for Sound Engineers; Fitzgerald & Kingsley §2.4); insertion loss against an ideal transformer; constant-voltage taps Z = V²/P.',
  fields,
  defaults,
  sync: (s) => {
    if (s.lineStd !== 'custom' && LINE_V[s.lineStd] !== s.vline) s.lineStd = 'custom';
  },
  solve: {
    default: 'n',
    analysis: (s) => analysisOf(s),
    options: [
      { key: 'n', label: 'Turns ratio for two impedances' },
      { key: 'z1', label: 'Primary (reflected) impedance' },
      { key: 'z2', label: 'Secondary load for a primary impedance' },
      { key: 'ztap', label: 'Speaker line: tap impedance from tap power' },
      { key: 'ptap', label: 'Speaker line: tap power from tap impedance' },
    ],
  },
  compute,
  examples: [
    { id: 'valve-ot', label: 'Valve output transformer 5 kΩ : 8 Ω (ratio, response)', state: defaults() },
    { id: 'line-to-speaker', label: '600 Ω line to an 8 Ω speaker: turns ratio', state: { mode: 'line', solveFor: 'n', z1: 600, z1Unit: 'Ω', z2: 8, z2Unit: 'Ω', n: 8.66, v1: 0.775, v1Unit: 'V', rs: 600, rsUnit: 'Ω', r1: 20, r1Unit: 'Ω', r2: 0.2, r2Unit: 'Ω', lp: 2, lpUnit: 'H', llk: null, c2: null } },
    { id: 'mic-step-up', label: 'Microphone step-up 1 : 10 into a 15 kΩ preamp input', state: { mode: 'line', solveFor: 'z1', n: 0.1, z2: 15e3, z2Unit: 'kΩ', z1Unit: 'Ω', v1: 2e-3, v1Unit: 'mV', rs: 150, rsUnit: 'Ω', r1: 20, r1Unit: 'Ω', r2: 2000, r2Unit: 'kΩ', lp: 5, lpUnit: 'H', llk: 1e-3, llkUnit: 'mH', c2: 200e-12, c2Unit: 'pF' } },
    { id: 'line-isolation', label: '1 : 1 line isolation, 600 Ω source, 10 kΩ load', state: { mode: 'line', solveFor: 'z1', n: 1, z2: 10e3, z2Unit: 'kΩ', z1Unit: 'kΩ', v1: 1.228, v1Unit: 'V', rs: 600, rsUnit: 'Ω', r1: 40, r1Unit: 'Ω', r2: 40, r2Unit: 'Ω', lp: 10, lpUnit: 'H', llk: 5e-3, llkUnit: 'mH', c2: 1e-9, c2Unit: 'nF' } },
    { id: 'cv-70v', label: '70.7 V line: 8 speakers on 5 W taps, 60 W amplifier', state: { mode: 'cv', solveFor: 'ztap', lineStd: '70.7', vline: 70.7, ptap: 5, ztap: 1000, ztapUnit: 'Ω', nspk: 8, zspk: 8, pamp: 60 } },
    { id: 'cv-100v-over', label: '100 V line overloaded: 20 × 10 W on a 120 W amplifier', state: { mode: 'cv', solveFor: 'ztap', lineStd: '100', vline: 100, ptap: 10, ztap: 1000, ztapUnit: 'Ω', nspk: 20, zspk: 8, pamp: 120 } },
  ],
};


