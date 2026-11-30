/** Accelerometer sensitivity — calculator definition (inputs, solve-for, report). DOM-free. */

import type { CalcDef, CalcReport, GraphSpec, ResultItem } from '@/core/calc/types';
import { InputError, emptyReport, errorReport, failReport, type ErrorDetailItem } from '@/core/calc/types';
import type { FieldSpec } from '@/core/form/form';
import { si } from '@/core/units';
import { U_CAP, U_OHM } from '@/core/unitsets';
import { G0, enbwFactor, resp, tiltRes, usableFreq } from './model';

export const ID = 'sensor/accelerometer-sensitivity';

export type Solve = 'out' | 'acc' | 'bw';
export type Sensor = 'analog' | 'digital' | 'iepe' | 'charge';

export interface AccState {
  solveFor: Solve;
  sensor: Sensor;
  part: string;
  input: 'accel' | 'tilt';
  /** Acceleration along the sensing axis, m/s² */
  acc: number;
  accUnit: string;
  /** Tilt from horizontal, degrees */
  theta: number;
  /** Voltage sensitivity (analog at V_nom, IEPE), V/(m/s²) */
  sensV: number;
  sensVUnit: string;
  /** Charge sensitivity, C/(m/s²) */
  sensQ: number;
  sensQUnit: string;
  /** Digital sensitivity, LSB per g */
  lsbg: number;
  /** Digital output word, bits */
  word: number;
  vs: number;
  ratio: boolean;
  vnom: number;
  /** Zero-g output at V_nom, V */
  v0: number;
  vlo: number;
  vhi: number;
  /** IEPE bias and output swing (±), discharge time constant */
  vbias: number;
  vswing: number;
  tau: number;
  /** Charge amplifier */
  cf: number;
  cfUnit: string;
  rf: number;
  rfUnit: string;
  cs: number;
  csUnit: string;
  cc: number;
  ccUnit: string;
  /** Charge-amp input voltage noise, V/√Hz */
  en: number;
  enUnit: string;
  /** Measurement range of the sensor (±), m/s² */
  range: number;
  rangeUnit: string;
  gain: number;
  bits: number;
  vref: number;
  /** Noise density, (m/s²)/√Hz */
  nd: number;
  ndUnit: string;
  bw: number;
  filt: 'brick' | 'rc1' | 'bw2';
  /** Total rms resolution, m/s² */
  res: number;
  resUnit: string;
  fn: number;
  zeta: number;
  /** Amplitude-error tolerance for the usable band, % */
  tol: number;
  vout: number;
  code: number;
}

const gU = (x: number) => x * G0;
const U_ACC: Record<string, number> = { g: G0, mg: 1e-3 * G0, 'µg': 1e-6 * G0, 'm/s²': 1 };
const U_RES: Record<string, number> = { mg: 1e-3 * G0, 'µg': 1e-6 * G0, g: G0 };
const U_SV: Record<string, number> = { 'mV/g': 1e-3 / G0, 'V/g': 1 / G0, 'mV/(m/s²)': 1e-3 };
const U_SQ: Record<string, number> = { 'pC/g': 1e-12 / G0, 'pC/(m/s²)': 1e-12 };
const U_ND: Record<string, number> = { 'µg/√Hz': 1e-6 * G0, 'mg/√Hz': 1e-3 * G0, '(m/s²)/√Hz': 1 };
const U_EN: Record<string, number> = { 'nV/√Hz': 1e-9, 'µV/√Hz': 1e-6 };

interface Part { label: string; sensor: Sensor; set: Partial<AccState> }
/** Data-sheet typical values (ADI ADXL335 Rev. 0, ADXL354/355 Rev. A; ST LIS3DH; PCB 352C33 Rev. H, 357B11). */
export const PARTS: Record<string, Part> = {
  adxl335: { label: 'ADXL335 (±3 g, 300 mV/g at 3 V)', sensor: 'analog', set: { sensV: 0.3 / G0, vnom: 3, vs: 3, ratio: true, v0: 1.5, vlo: 0.1, vhi: 2.8, range: gU(3.6), nd: 150e-6 * G0, fn: 5.5e3 } },
  adxl355: { label: 'ADXL355 ±2 g (256 000 LSB/g, 20 bit)', sensor: 'digital', set: { lsbg: 256000, word: 20, range: gU(2.048), nd: 25e-6 * G0, fn: 2.4e3 } },
  lis3dh: { label: 'LIS3DH ±2 g high-res. (1 mg/LSB, 12 bit)', sensor: 'digital', set: { lsbg: 1000, word: 12, range: gU(2), nd: 220e-6 * G0 } },
  pcb352c33: { label: 'PCB 352C33 IEPE (100 mV/g, ±50 g)', sensor: 'iepe', set: { sensV: 0.1 / G0, range: gU(50), vbias: 10, vswing: 5, tau: 1, nd: 1.4e-6 * G0, fn: 50e3 } },
  pcb357b11: { label: 'PCB 357B11 charge (3.0 pC/g, 485 pF)', sensor: 'charge', set: { sensQ: 3e-12 / G0, cs: 485e-12, range: gU(2300), fn: 50e3 } },
};
// LIS3DH: the data sheet gives no resonant frequency, so the preset leaves f_n unchanged (see NOTES)

export const defaults = (): AccState => ({
  solveFor: 'out',
  sensor: 'analog',
  part: 'adxl335',
  input: 'accel',
  acc: G0,
  accUnit: 'g',
  theta: 30,
  sensV: 0.3 / G0,
  sensVUnit: 'mV/g',
  sensQ: 3e-12 / G0,
  sensQUnit: 'pC/g',
  lsbg: 256000,
  word: 20,
  vs: 3,
  ratio: true,
  vnom: 3,
  v0: 1.5,
  vlo: 0.1,
  vhi: 2.8,
  vbias: 10,
  vswing: 5,
  tau: 1,
  cf: 1e-9,
  cfUnit: 'nF',
  rf: 1e9,
  rfUnit: 'GΩ',
  cs: 485e-12,
  csUnit: 'pF',
  cc: 300e-12,
  ccUnit: 'pF',
  en: 5e-9,
  enUnit: 'nV/√Hz',
  range: gU(3.6),
  rangeUnit: 'g',
  gain: 1,
  bits: 12,
  vref: 3,
  nd: 150e-6 * G0,
  ndUnit: 'µg/√Hz',
  bw: 50,
  filt: 'rc1',
  res: 1.5045e-3 * G0,
  resUnit: 'mg',
  fn: 5.5e3,
  zeta: 0.05,
  tol: 5,
  vout: 1.8,
  code: 2457,
});

/**
 * Before reading the acceleration back from the output: a clipped output (exactly at a limit) has no
 * answer, so move the reading 95 % of the way from the zero level to that limit (least surprising valid state).
 */
function unclip(r: any): void {
  const out = r.sensor === 'digital' ? r.code : r.vout;
  let zero = 0;
  let lo: number;
  let hi: number;
  if (r.sensor === 'digital') {
    hi = 2 ** (Math.round(r.word) - 1) - 1;
    lo = -(hi + 1);
  } else if (r.sensor === 'analog') {
    zero = r.ratio ? (r.v0 * r.vs) / r.vnom : r.v0;
    lo = r.vlo;
    hi = r.vhi;
  } else {
    lo = -r.vswing;
    hi = r.vswing;
  }
  if (!(out >= hi || out <= lo)) return;
  const lim = out >= hi ? hi : lo;
  const v = zero + 0.95 * (lim - zero);
  if (r.sensor === 'digital') r.code = Math.round(v);
  else r.vout = Number(v.toPrecision(4));
}
const toAcc = (r: any) => {
  unclip(r);
  r.solveFor = 'acc';
};

/** Tilt applies to MEMS parts only: piezo sensors are AC-coupled and do not respond to a static tilt. */
const isTilt = (r: any) => r.input === 'tilt' && (r.sensor === 'analog' || r.sensor === 'digital');
const vis = (...k: Sensor[]) => (_s: any, r: any) => k.includes(r.sensor);
const notDig = (_s: any, r: any) => r.sensor !== 'digital';

const fields: FieldSpec[] = [
  {
    kind: 'section',
    title: 'Sensor',
    fields: [
      {
        kind: 'select', key: 'sensor', label: 'Sensor type',
        options: [{ value: 'analog', label: 'MEMS, analog output' }, { value: 'digital', label: 'MEMS, digital output' }, { value: 'iepe', label: 'Piezo IEPE (ICP)' }, { value: 'charge', label: 'Piezo, charge output' }],
        apply: (v, s) => {
          s.solveFor = 'out';
          const first = Object.entries(PARTS).find(([, p]) => p.sensor === v);
          if (first) applyPart(first[0], s);
          if (v === 'iepe' || v === 'charge') Object.assign(s, { bits: 16, vref: 5, gain: 1, bw: 5e3, filt: 'brick' });
          if (v === 'analog') Object.assign(s, { bits: 12, vref: s.vs, bw: 50, filt: 'rc1' });
          if (v === 'digital') Object.assign(s, { bw: 50, filt: 'brick' });
        },
        help: 'MEMS parts measure down to DC (tilt, motion); piezoelectric sensors measure vibration and shock but not static acceleration.',
      },
      {
        kind: 'select', key: 'part', label: 'Part',
        options: [...Object.entries(PARTS).map(([value, p]) => ({ value, label: p.label })), { value: 'custom', label: 'Custom' }],
        apply: (v, s) => applyPart(v as string, s),
        help: 'Fills the data-sheet typical values (and switches the sensor type to match).',
      },
      { kind: 'number', key: 'sensV', symbol: 'S', label: 'Sensitivity', units: U_SV, unitKey: 'sensVUnit', unitFamily: 'none', min: 1e-9, max: 10, visible: vis('analog', 'iepe'), help: 'Output per g: 300 mV/g for the ADXL335 at 3 V, 100 mV/g for a general-purpose IEPE sensor.' },
      { kind: 'number', key: 'sensQ', symbol: 'S_q', label: 'Charge sensitivity', units: U_SQ, unitKey: 'sensQUnit', unitFamily: 'none', min: 1e-18, max: 1e-6, visible: vis('charge'), help: 'Charge per g from the sensor data sheet (pC/g).' },
      { kind: 'number', key: 'lsbg', symbol: 'S_d', label: 'Sensitivity', suffix: 'LSB/g', min: 1, max: 1e8, visible: vis('digital'), help: 'Counts per g in the chosen range (the inverse of the scale factor: 3.9 µg/LSB = 256 000 LSB/g).' },
      { kind: 'number', key: 'word', symbol: 'N_d', label: 'Output word', suffix: 'bits', integer: true, min: 4, max: 32, visible: vis('digital'), help: 'Bits of the output data in the chosen mode (two’s complement).' },
      { kind: 'number', key: 'range', symbol: 'a_FS', label: 'Range (±)', units: U_ACC, unitKey: 'rangeUnit', min: 1e-3, max: 1e6, help: 'Measurement range of the sensor from the data sheet.' },
      { kind: 'number', key: 'vs', symbol: 'V_S', label: 'Supply', unit: 'V', min: 0.5, max: 40, visible: vis('analog'), help: 'Supply voltage of an analog MEMS sensor.' },
      { kind: 'toggle', key: 'ratio', label: 'Ratiometric', visible: vis('analog'), help: 'Sensitivity and zero-g level scale with the supply (ADXL335).' },
      { kind: 'number', key: 'vnom', symbol: 'V_nom', label: 'Specified at', unit: 'V', min: 0.5, max: 40, visible: (_s, r) => r.sensor === 'analog' && r.ratio, help: 'Supply at which the sensitivity and zero-g level are specified (3 V for the ADXL335).' },
      { kind: 'number', key: 'v0', symbol: 'V_0g', label: 'Zero-g output', unit: 'V', min: -50, max: 50, visible: vis('analog'), help: 'Output at 0 g (at V_nom for a ratiometric part).' },
      { kind: 'number', key: 'vlo', symbol: 'V_lo', label: 'Output swing low', unit: 'V', min: -50, max: 50, visible: vis('analog'), help: 'Lowest output the sensor can drive (0.1 V for the ADXL335).' },
      { kind: 'number', key: 'vhi', symbol: 'V_hi', label: 'Output swing high', unit: 'V', min: -50, max: 50, visible: vis('analog'), help: 'Highest output (2.8 V for the ADXL335 at 3 V).' },
      { kind: 'number', key: 'vbias', symbol: 'V_bias', label: 'Bias voltage', unit: 'V', min: 0, max: 30, visible: vis('iepe'), help: 'DC level the IEPE output sits at (7–12 V for the 352C33); the signal rides on it and is AC-coupled.' },
      { kind: 'number', key: 'vswing', symbol: 'V_sw', label: 'Output swing (±)', unit: 'V', min: 1e-3, max: 50, visible: vis('iepe', 'charge'), help: 'Largest signal the sensor’s amplifier (IEPE) or the charge amplifier can output either way.' },
      { kind: 'number', key: 'tau', symbol: 'τ', label: 'Discharge time const.', unit: 's', min: 1e-4, max: 1e4, visible: vis('iepe'), help: 'Sets the low-frequency corner f_L = 1/(2πτ): 1.0–2.5 s for the 352C33.' },
      { kind: 'number', key: 'cs', symbol: 'C_s', label: 'Sensor capacitance', units: U_CAP, unitKey: 'csUnit', min: 0, max: 1e-6, visible: vis('charge'), help: 'Capacitance of the piezo element (485 pF for the 357B11).' },
    ],
  },
  {
    kind: 'section',
    title: 'Charge amplifier',
    visible: vis('charge'),
    fields: [
      { kind: 'number', key: 'cf', symbol: 'C_f', label: 'Feedback C', units: U_CAP, unitKey: 'cfUnit', min: 1e-15, max: 1e-3, help: 'Feedback capacitor: the output is q/C_f, independent of the cable.' },
      { kind: 'number', key: 'rf', symbol: 'R_f', label: 'Feedback R', units: { ...U_OHM, 'GΩ': 1e9 }, unitKey: 'rfUnit', min: 1, max: 1e15, help: 'Resistor across C_f that sets the DC level; low corner 1/(2πR_fC_f).' },
      { kind: 'number', key: 'cc', symbol: 'C_c', label: 'Cable C', units: U_CAP, unitKey: 'ccUnit', min: 0, max: 1e-6, help: 'Cable capacitance (about 100 pF/m for low-noise coax). It does not change the gain but raises the noise.' },
      { kind: 'number', key: 'en', symbol: 'e_n', label: 'Amp voltage noise', units: U_EN, unitKey: 'enUnit', min: 0, max: 1e-5, help: 'Input voltage noise density of the charge amplifier op amp.' },
    ],
  },
  {
    kind: 'section',
    title: 'Acceleration',
    fields: [
      { kind: 'select', key: 'input', label: 'Input', visible: (_s, r) => r.sensor === 'analog' || r.sensor === 'digital', options: [{ value: 'accel', label: 'Acceleration' }, { value: 'tilt', label: 'Tilt angle (gravity)' }], help: 'Tilt: a single sensing axis at θ from horizontal sees g·sin θ.' },
      {
        kind: 'number', key: 'acc', symbol: 'a', label: 'Acceleration', units: U_ACC, unitKey: 'accUnit', min: -1e6, max: 1e6, visible: (_s, r) => !isTilt(r),
        solvable: true, solvedWhen: (_s, r) => r.solveFor === 'acc', onSolve: (_s, r) => toAcc(r), onUnsolve: (_s, r) => (r.solveFor = 'out'),
        help: 'Acceleration along the sensing axis (1 g = 9.80665 m/s²). Click ◎ to find it from an output reading.',
      },
      {
        kind: 'number', key: 'theta', symbol: 'θ', label: 'Tilt angle', suffix: '°', min: -90, max: 90, visible: (_s, r) => isTilt(r),
        solvable: true, solvedWhen: (_s, r) => r.solveFor === 'acc', onSolve: (_s, r) => toAcc(r), onUnsolve: (_s, r) => (r.solveFor = 'out'),
        limitNote: 'One axis measures g·sin θ, which covers −90° to +90°; beyond that the same reading repeats, so a second axis is needed to tell the angles apart.',
        help: 'Angle of the sensing axis above horizontal. Click ◎ to find it from an output reading.',
      },
    ],
  },
  {
    kind: 'section',
    title: 'Signal chain',
    fields: [
      { kind: 'number', key: 'gain', symbol: 'G', label: 'Gain', suffix: 'V/V', min: 1e-3, max: 1e6, visible: notDig, help: 'Gain between the sensor (or charge amplifier) and the ADC. For an analog MEMS part it is taken about the zero-g level.' },
      { kind: 'number', key: 'bits', symbol: 'N', label: 'ADC bits', suffix: 'bits', integer: true, min: 2, max: 32, visible: notDig },
      { kind: 'number', key: 'vref', symbol: 'V_ref', label: 'ADC reference', unit: 'V', min: 1e-3, max: 100, visible: notDig, help: 'Analog MEMS: unipolar ADC 0…V_ref (use V_S for a ratiometric part). Piezo: bipolar ADC ±V_ref after AC coupling.' },
      {
        kind: 'number', key: 'vout', symbol: 'V_out', label: 'Output', unit: 'V', min: -1e3, max: 1e3, visible: notDig,
        solvable: true, solvedWhen: (_s, r) => r.solveFor !== 'acc', onSolve: (_s, r) => (r.solveFor = 'out'), onUnsolve: (_s, r) => toAcc(r),
        help: 'Analog MEMS: the sensor output voltage. IEPE: the AC signal on top of the bias. Charge: the charge-amplifier output. Click its ◎ off to enter a reading and solve for the acceleration.',
      },
      {
        kind: 'number', key: 'code', symbol: 'code', label: 'Output code', suffix: 'LSB', min: -2.2e9, max: 2.2e9, visible: (_s, r) => r.sensor === 'digital',
        solvable: true, solvedWhen: (_s, r) => r.solveFor !== 'acc', onSolve: (_s, r) => (r.solveFor = 'out'), onUnsolve: (_s, r) => toAcc(r),
        help: 'Signed output word (two’s complement). Click its ◎ off to enter a reading and solve for the acceleration.',
      },
    ],
  },
  {
    kind: 'section',
    title: 'Noise and bandwidth',
    fields: [
      { kind: 'number', key: 'nd', symbol: 'a_nd', label: 'Noise density', units: U_ND, unitKey: 'ndUnit', min: 0, max: 10, visible: (_s, r) => r.sensor !== 'charge', help: 'Rms noise density: 150 µg/√Hz ADXL335 (X, Y), 25 µg/√Hz ADXL355, 220 µg/√Hz LIS3DH, 1.4 µg/√Hz for the 352C33 at 1 kHz.' },
      { kind: 'number', key: 'bw', symbol: 'BW', label: 'Bandwidth', unit: 'Hz', min: 1e-3, max: 1e6, solvable: true, solvedWhen: (_s, r) => r.solveFor === 'bw', onSolve: (_s, r) => (r.solveFor = 'bw'), onUnsolve: (_s, r) => (r.solveFor = 'out'), help: 'Measurement bandwidth (−3 dB): ADXL335 1/(2π·32 kΩ·C_X); digital parts about ODR/2. Click ◎ for the bandwidth that meets a target resolution.' },
      { kind: 'select', key: 'filt', label: 'Filter', options: [{ value: 'brick', label: 'Brick wall (×1)' }, { value: 'rc1', label: 'Single pole (×π/2)' }, { value: 'bw2', label: '2-pole Butterworth (×1.11)' }], help: 'The filter that sets the bandwidth: its noise bandwidth is this factor times BW.' },
      { kind: 'number', key: 'res', symbol: 'σ_a', label: 'Resolution (rms)', units: U_RES, unitKey: 'resUnit', min: 1e-12, max: 1e6, solvable: true, solvedWhen: (_s, r) => r.solveFor !== 'bw', onSolve: (_s, r) => (r.solveFor = 'out'), onUnsolve: (_s, r) => (r.solveFor = 'bw'), help: 'Total rms noise in the bandwidth, sensor and quantisation together. A target when solving for the bandwidth.' },
      { kind: 'number', key: 'fn', symbol: 'f_n', label: 'Resonance', unit: 'Hz', min: 1, max: 1e7, help: 'Mounted resonant frequency of the sensor (5.5 kHz ADXL335, ≥ 50 kHz for the PCB sensors).' },
      { kind: 'number', key: 'zeta', symbol: 'ζ', label: 'Damping ratio', suffix: '', min: 1e-4, max: 2, help: 'Damping of the seismic mass: about 0.01–0.05 for piezoelectric sensors; gas-damped MEMS are higher.' },
      { kind: 'number', key: 'tol', symbol: 'ε', label: 'Flatness limit', suffix: '%', min: 0.01, max: 50, help: 'Amplitude error accepted at the top of the usable band (±5 % and ±10 % are the usual data-sheet limits).' },
    ],
  },
];

function applyPart(key: string, s: any): void {
  const p = PARTS[key];
  if (!p) return;
  s.part = key;
  s.sensor = p.sensor;
  Object.assign(s, p.set);
  if (p.sensor === 'analog') s.vref = s.vs;
}

const fA = (a: number, d = 4) => {
  const g = a / G0;
  return Math.abs(g) >= 0.1 || g === 0 ? `${+g.toPrecision(d)} g` : Math.abs(g) >= 1e-4 ? `${+(g * 1e3).toPrecision(d)} mg` : `${+(g * 1e6).toPrecision(d)} µg`;
};
const fV = (v: number, d = 4) => si(v, 'V', d);
const finite = (name: string, v: unknown): number => {
  if (typeof v !== 'number' || !Number.isFinite(v)) throw new InputError(`${name} is not a number.`, [`${name} needs a finite number, such as 5, 2.5m or 0.1.`]);
  return v;
};

export function compute(st: AccState): CalcReport {
  try {
    return run(st);
  } catch (e) {
    return { ...errorReport(ID, e), solveFor: st.solveFor };
  }
}
function fail(msg: string, detail: ErrorDetailItem[], s: AccState): CalcReport {
  return failReport(ID, msg, detail, { solveFor: s.solveFor });
}

interface Chain {
  /** Output (V or LSB) per m/s², and the zero output */
  k: number;
  zero: number;
  /** Electrical limits of the output, as accelerations */
  aLo: number;
  aHi: number;
  /** One ADC step (or one LSB) in m/s² */
  q: number;
  /** Noise density in (m/s²)/√Hz at the input */
  nd: number;
  unit: 'V' | 'LSB';
}

function run(st: AccState): CalcReport {
  const s: AccState = { ...st };
  if (!['out', 'acc', 'bw'].includes(s.solveFor)) throw new InputError(`Unknown solve-for choice "${String(s.solveFor)}".`, ['Click ◎ beside the output, the acceleration (or angle) or the bandwidth to choose what to solve for.']);
  const sensor: Sensor = (['analog', 'digital', 'iepe', 'charge'] as const).includes(s.sensor) ? s.sensor : 'analog';
  // piezo (IEPE, charge) sensors cannot see a static tilt: the input select is hidden for them and ignored here
  const tilt = isTilt(s);
  const range = finite('Range', s.range);
  // ── chain
  let ch: Chain;
  const gain = finite('Gain', s.gain);
  const bits = Math.round(finite('ADC bits', s.bits));
  const vref = finite('ADC reference', s.vref);
  let lfc: number | null = null;
  let sensTxt = '';
  if (sensor === 'digital') {
    const lsbg = finite('Sensitivity', s.lsbg);
    const word = Math.round(finite('Output word', s.word));
    const k = lsbg / G0;
    const full = 2 ** (word - 1);
    ch = { k, zero: 0, aLo: -full / k, aHi: (full - 1) / k, q: 1 / k, nd: finite('Noise density', s.nd), unit: 'LSB' };
    sensTxt = `${lsbg} LSB/g (${si(G0 / lsbg / G0, 'g', 3)}/LSB)`;
  } else if (sensor === 'analog') {
    const vs = finite('Supply', s.vs);
    const f = s.ratio ? vs / finite('Specified at', s.vnom) : 1;
    const S = finite('Sensitivity', s.sensV) * f;
    const v0 = finite('Zero-g output', s.v0) * f;
    const vlo = finite('Output swing low', s.vlo);
    const vhi = finite('Output swing high', s.vhi);
    if (!(vhi > vlo)) return fail(`The output swing is empty: its low end (${fV(vlo, 3)}) is not below its high end (${fV(vhi, 3)}).`, ['An analog accelerometer’s output moves between the two ends of its swing, just inside its supply rails (0.1 V and 2.8 V for the ADXL335 at 3 V).', 'Enter the low end below the high end.'], s);
    if (!(v0 > vlo && v0 < vhi)) return fail(`The zero-g output (${fV(v0, 3)}) is outside the output swing (${fV(vlo, 3)} to ${fV(vhi, 3)}).`, ['At 0 g the output sits at its zero-g level, normally half the supply, between the ends of its swing. Outside them the sensor could not output its own resting level.', 'Check the zero-g output and the swing limits (and the supply, for a ratiometric part).'], s);
    ch = { k: S, zero: v0, aLo: (vlo - v0) / S, aHi: (vhi - v0) / S, q: vref / 2 ** bits / (gain * S), nd: finite('Noise density', s.nd), unit: 'V' };
    sensTxt = `${(S * G0 * 1e3).toPrecision(4)} mV/g`;
  } else if (sensor === 'iepe') {
    const S = finite('Sensitivity', s.sensV);
    const sw = finite('Output swing', s.vswing);
    const tau = finite('Discharge time const.', s.tau);
    lfc = 1 / (2 * Math.PI * tau);
    ch = { k: S, zero: 0, aLo: -sw / S, aHi: sw / S, q: (2 * vref) / 2 ** bits / (gain * S), nd: finite('Noise density', s.nd), unit: 'V' };
    sensTxt = `${(S * G0 * 1e3).toPrecision(4)} mV/g`;
  } else {
    const Sq = finite('Charge sensitivity', s.sensQ);
    const cf = finite('Feedback C', s.cf);
    const rf = finite('Feedback R', s.rf);
    const cs = finite('Sensor capacitance', s.cs);
    const cc = finite('Cable C', s.cc);
    const en = finite('Amp voltage noise', s.en);
    const sw = finite('Output swing', s.vswing);
    const S = Sq / cf;
    lfc = 1 / (2 * Math.PI * rf * cf);
    // e_n × noise gain (1 + (C_s + C_c)/C_f) at the output, ÷ S → acceleration noise density
    const nd = (en * (cs + cc + cf)) / Sq;
    ch = { k: S, zero: 0, aLo: -sw / S, aHi: sw / S, q: (2 * vref) / 2 ** bits / (gain * S), nd, unit: 'V' };
    sensTxt = `${(Sq * G0 * 1e12).toPrecision(4)} pC/g → ${(S * G0 * 1e3).toPrecision(4)} mV/g`;
  }

  // ── noise and bandwidth
  const K = enbwFactor(s.filt);
  const sigQ = ch.q / Math.sqrt(12);
  let bw = finite('Bandwidth', s.bw);
  if (s.solveFor === 'bw') {
    const target = finite('Resolution', s.res);
    if (!(target > sigQ))
      return fail(`The target resolution (${fA(target, 3)} rms) is finer than the quantisation noise alone (${fA(sigQ, 3)} rms).`, [
        'The total noise adds the sensor noise, which grows with the square root of the bandwidth, and the quantisation noise of one step (LSB/√12), which does not:',
        { eq: 'σ = √(a_nd² × K × BW + (LSB/√12)²)' },
        sensor === 'digital' ? 'No bandwidth gets below the step of the output word. Use a smaller range (more LSB per g) or average several samples.' : 'No bandwidth gets below the ADC step. Use more gain, more ADC bits or a smaller reference.',
      ], s);
    if (!(ch.nd > 0)) return fail('With no sensor noise the bandwidth does not affect the resolution.', ['The resolution only depends on the bandwidth through the sensor noise density. Enter the noise density from the data sheet.', 'Without it the resolution is the quantisation noise alone.'], s);
    bw = (target ** 2 - sigQ ** 2) / (ch.nd ** 2 * K);
    s.bw = bw;
  }
  const sigN = ch.nd * Math.sqrt(K * bw);
  const sig = Math.hypot(sigN, sigQ);
  // When quantisation dominates, BW = (σ² − σ_q²)/(a_nd²K) cancels digits: the mode-switch harness then reports a
  // bandwidth round-trip "failure" (e.g. 47 Hz for 50 Hz with the sensitivity at its minimum). That is the real
  // ill-conditioning, shown to the user as a warning, not a bug.
  const quantBound = s.solveFor === 'bw' && sigN < 0.3 * sigQ;
  s.res = sig;

  // ── acceleration ↔ output
  let a: number;
  if (s.solveFor === 'acc') {
    const out = sensor === 'digital' ? finite('Output code', s.code) : finite('Output', s.vout);
    const sensorOut = sensor === 'analog' ? out : out; // vout is the sensor output (analog), the AC signal (IEPE) or the charge-amp output
    a = (sensorOut - ch.zero) / ch.k;
    // a reading at the limit is a clipped output: any larger acceleration gives the same value
    if (!(a > ch.aLo * (1 - 1e-12) && a < ch.aHi * (1 - 1e-12))) {
      const lim = sensor === 'digital' ? 'the output word' : sensor === 'analog' ? 'the output swing' : 'the output swing';
      return fail(`The reading (${sensor === 'digital' ? `${out} LSB` : fV(out)}) is at or beyond the end of ${lim}, so the acceleration cannot be read from it.`, [
        sensor === 'digital' ? 'A digital accelerometer’s code is a signed word from −2^(N−1) to 2^(N−1) − 1. A reading at either end means the output is saturated: the true acceleration may be anywhere beyond it.' : 'The output cannot go beyond the levels the amplifier can drive. A reading at those levels means the output is clipped, so the true acceleration may be anywhere beyond it; a reading past them is wrong.',
        'Check the reading and its units.',
      ], s);
    }
    if (tilt) {
      if (Math.abs(a) > G0 * (1 + 1e-12))
        return fail(`The reading means ${fA(a, 3)} along the axis, more than gravity (1 g), so it is not a tilt.`, [
          'At rest a single axis sees g·sin θ, between −1 g and +1 g. A larger reading comes from motion or vibration, or an offset error.',
          { eq: 'a = g × sin θ' },
          'Check the zero-g level and sensitivity, or measure while the sensor is still.',
        ], s);
      s.theta = (Math.asin(Math.max(-1, Math.min(1, a / G0))) * 180) / Math.PI;
    } else s.acc = a;
  } else {
    a = tilt ? G0 * Math.sin((finite('Tilt angle', s.theta) * Math.PI) / 180) : finite('Acceleration', s.acc);
    if (!tilt) s.acc = a;
  }
  const aClip = Math.max(ch.aLo, Math.min(ch.aHi, a));
  const clipped = aClip !== a;
  const outRaw = ch.zero + ch.k * aClip;
  let outVal: number;
  if (sensor === 'digital') outVal = Math.round(outRaw);
  else outVal = outRaw;
  if (s.solveFor !== 'acc') {
    if (sensor === 'digital') s.code = outVal;
    else s.vout = outVal;
  }
  const outShown = sensor === 'digital' ? s.code : s.vout;

  // ADC (analog chain)
  let adc: { code: number; clipped: boolean } | null = null;
  let vAdc = 0;
  if (sensor !== 'digital') {
    const full = 2 ** bits;
    if (sensor === 'analog') {
      vAdc = ch.zero + gain * (outShown - ch.zero);
      const raw = Math.floor((vAdc / vref) * full);
      adc = { code: Math.min(full - 1, Math.max(0, raw)), clipped: raw < 0 || raw > full - 1 };
    } else {
      vAdc = gain * outShown;
      const raw = Math.floor((vAdc / vref) * (full / 2));
      adc = { code: Math.min(full / 2 - 1, Math.max(-full / 2, raw)), clipped: raw < -full / 2 || raw > full / 2 - 1 };
    }
  }
  // usable range: sensor range ∩ electrical limits ∩ ADC
  let aAdcLo = -Infinity;
  let aAdcHi = Infinity;
  if (sensor === 'analog') {
    aAdcLo = (0 - ch.zero) / (gain * ch.k);
    aAdcHi = (vref - ch.zero) / (gain * ch.k);
  } else if (sensor !== 'digital') {
    aAdcLo = -vref / (gain * ch.k);
    aAdcHi = vref / (gain * ch.k);
  }
  const useLo = Math.max(-range, ch.aLo, aAdcLo);
  const useHi = Math.min(range, ch.aHi, aAdcHi);
  const useMag = Math.min(Math.abs(useLo), Math.abs(useHi));
  const dr = useMag > 0 && sig > 0 ? 20 * Math.log10(useMag / sig) : null;

  const fn = finite('Resonance', s.fn);
  const zeta = finite('Damping ratio', s.zeta);
  const tol = finite('Flatness limit', s.tol) / 100;
  const fUse = usableFreq(fn, zeta, tol);
  const thetaRad = tilt ? (s.theta * Math.PI) / 180 : Math.asin(Math.max(-1, Math.min(1, a / G0)));
  const t0 = (tiltRes(0, sig) * 180) / Math.PI;
  const t90 = (tiltRes(Math.PI / 2, sig) * 180) / Math.PI;
  const tAt = (tiltRes(thetaRad, sig) * 180) / Math.PI;

  // ── report
  const report: CalcReport = { ...emptyReport(ID), solveFor: s.solveFor };
  const { warnings, notes } = report;
  const item = (key: string, label: string, value: number | string | null, unit: string, display: string, extra: Partial<ResultItem> = {}): ResultItem => ({ key, label, value, unit, display, ...extra });
  const outCard = sensor === 'digital'
    ? item('code', 'Output code', s.code, 'LSB', `${s.code} LSB`, { symbol: 'code', note: `0x${((s.code < 0 ? 2 ** Math.round(s.word) + s.code : s.code) >>> 0).toString(16).toUpperCase()}`, tone: clipped ? 'fail' : '' })
    : item('vout', sensor === 'iepe' ? 'Output (AC signal)' : sensor === 'charge' ? 'Charge-amp output' : 'Sensor output', s.vout, 'V', fV(s.vout), { symbol: 'V_out', note: sensor === 'iepe' ? `on ${fV(s.vbias, 3)} bias` : sensor === 'charge' ? `q = ${si(Math.abs(a) * s.sensQ, 'C', 3)} (inverting amp: sign flips)` : `${fV(s.vout - ch.zero, 3)} from zero-g`, tone: clipped ? 'fail' : '' });
  const accCard = tilt
    ? item('theta', 'Tilt angle', s.theta, '°', `${s.theta.toFixed(3)}°`, { symbol: 'θ', note: `${fA(a, 4)} along the axis` })
    : item('acc', 'Acceleration', a, 'm/s²', fA(a), { symbol: 'a', note: `${(a).toPrecision(4)} m/s²` });
  const bwCard = item('bw', 'Bandwidth', bw, 'Hz', si(bw, 'Hz', 4), { symbol: 'BW', note: `noise bandwidth ${si(K * bw, 'Hz', 3)}` });
  const resCard = item('res', 'Resolution (rms)', sig, 'm/s²', fA(sig, 3), { symbol: 'σ_a', note: `${fA(6.6 * sig, 3)} p-p (×6.6)` });
  const res: ResultItem[] = [];
  if (s.solveFor === 'out') res.push({ ...outCard, solved: true, primary: true }, { ...resCard, solved: true, primary: true });
  else if (s.solveFor === 'acc') res.push({ ...accCard, solved: true, primary: true }, { ...resCard, solved: true, primary: true });
  else res.push({ ...bwCard, solved: true, primary: true }, { ...outCard, solved: true, primary: true });
  if (s.solveFor === 'bw') res.push({ ...resCard, key: 'resCheck', primary: true });
  const mems = sensor === 'analog' || sensor === 'digital';
  const fUseItem = item('fUse', `Usable to (±${(tol * 100).toPrecision(2)} %)`, fUse, 'Hz', si(fUse, 'Hz', 3), { note: `f_n ${si(fn, 'Hz', 3)}, ζ ${zeta}` });
  // piezo sensors cannot see tilt: their fourth card is the usable band instead
  if (mems) res.push(item('tiltRes', tilt ? 'Tilt resolution at θ' : 'Tilt resolution near 0°', tilt ? tAt : t0, '°', `${(tilt ? tAt : t0).toPrecision(3)}°`, { primary: true, note: `near 90°: ${t90.toPrecision(3)}°` }));
  else res.push({ ...fUseItem, primary: true });
  if (adc) res.push(item('adc', 'ADC code', adc.code, '', `${adc.code}`, { primary: s.solveFor !== 'bw', group: s.solveFor === 'bw' ? 'Signal chain' : undefined, note: `${fV(vAdc, 4)} at the ADC`, tone: adc.clipped ? 'fail' : '' }));
  const g = (group: string) => ({ group });
  res.push(
    ...(s.solveFor === 'out' ? [{ ...accCard, ...g('Acceleration'), key: tilt ? 'thetaIn' : 'accIn' }] : []),
    ...(tilt && s.solveFor !== 'acc' ? [item('aAxis', 'Along the axis', a, 'm/s²', fA(a), { ...g('Acceleration') })] : []),
    item('sens', 'Sensitivity', ch.k * G0, ch.unit === 'V' ? 'V/g' : 'LSB/g', sensTxt, { ...g('Signal chain') }),
    item('step', sensor === 'digital' ? 'One LSB' : 'One ADC step', ch.q, 'm/s²', fA(ch.q, 3), { ...g('Signal chain') }),
    item('useRange', 'Usable range', useMag, 'm/s²', `±${fA(useMag, 3)}`, { ...g('Signal chain'), note: useMag < range * (1 - 1e-9) ? 'limited by the electronics' : 'sensor range' }),
    ...(dr !== null ? [item('dr', 'Dynamic range', dr, 'dB', `${dr.toFixed(1)} dB`, { ...g('Signal chain'), note: 'usable range ÷ rms resolution' })] : []),
    item('sigN', 'Sensor noise (rms)', sigN, 'm/s²', fA(sigN, 3), { ...g('Noise'), note: `density ${fA(ch.nd, 3)}/√Hz × √(${K.toFixed(3)} × BW)` }),
    item('sigQ', 'Quantisation (rms)', sigQ, 'm/s²', fA(sigQ, 3), { ...g('Noise'), note: 'step ÷ √12' }),
    ...(mems
      ? [
          item('t0', 'Tilt resolution near 0°', t0, '°', `${t0.toPrecision(3)}°`, { ...g('Noise') }),
          item('t90', 'Tilt resolution near 90°', t90, '°', `${t90.toPrecision(3)}°`, { ...g('Noise'), note: 'sin θ is flat there' }),
        ]
      : []),
    ...(mems ? [{ ...fUseItem, ...g('Frequency response') }] : []),
    item('hAtBw', 'Response at BW', resp(bw / fn, zeta), '', `${((resp(bw / fn, zeta) - 1) * 100).toFixed(2)} %`, { ...g('Frequency response'), note: 'resonance rise (before the filter)' }),
    ...(lfc !== null ? [item('fL', 'Low corner (−3 dB)', lfc, 'Hz', si(lfc, 'Hz', 3), { ...g('Frequency response'), note: sensor === 'iepe' ? '1/(2πτ)' : '1/(2πR_fC_f)' })] : []),
  );
  if (sensor === 'charge') res.push(item('ndCharge', 'Noise density (from e_n)', ch.nd, '(m/s²)/√Hz', `${fA(ch.nd, 3)}/√Hz`, { ...g('Noise'), note: 'e_n·(C_s + C_c + C_f)/S_q' }));
  report.results = res;

  if (clipped) warnings.push(`${fA(a, 3)} is beyond what the ${sensor === 'digital' ? 'output word' : 'output'} can show (${fA(ch.aLo, 3)} to ${fA(ch.aHi, 3)}): it clips. ${sensor === 'digital' ? 'Choose a larger range.' : 'Use a less sensitive sensor or more supply headroom.'}`);
  else if (Math.abs(a) > range * (1 + 1e-9)) warnings.push(`${fA(a, 3)} is beyond the sensor’s rated range (±${fA(range, 3)}): linearity is not specified there and the sensor may saturate. Use a larger range.`);
  if (adc?.clipped) warnings.push(`The signal at the ADC (${fV(vAdc, 3)}) is outside its input range: the code is pinned. Lower the gain or raise the reference.`);
  if (quantBound) warnings.push(`The quantisation noise (${fA(sigQ, 3)} rms) dominates: the resolution hardly depends on the bandwidth here, so the solved bandwidth is very sensitive to the target. More gain or ADC bits would let the bandwidth matter.`);
  if (bw > fUse) warnings.push(`The bandwidth (${si(bw, 'Hz', 3)}) reaches past the flat part of the response (±${(tol * 100).toPrecision(2)} % up to ${si(fUse, 'Hz', 3)}): the resonance distorts the top of the band. Lower the bandwidth or use a sensor with a higher resonance.`);
  if (lfc !== null && bw < 10 * lfc) notes.push(`The low-frequency corner (${si(lfc, 'Hz', 3)}) is close to the band: slow motion and tilt are lost (piezo sensors do not measure static acceleration).`);
  if (sensor === 'analog' && s.ratio && Math.abs(vref - s.vs) > 1e-9) notes.push('The sensor is ratiometric but the ADC reference is not its supply: supply changes show up as acceleration. Reference the ADC to V_S.');
  if (sensor !== 'digital' && sigQ > sigN) notes.push('Quantisation noise exceeds the sensor noise: more gain or ADC bits would improve the resolution.');
  if (sensor === 'charge') notes.push('Charge-amplifier noise from its voltage noise only (current noise and R_f thermal noise neglected, valid well above the low corner).');
  notes.push('White noise assumed: the density is taken as flat over the band (piezo sensors have more noise at low frequency).');

  report.summary = `${PARTS[s.part]?.label.split(' (')[0] ?? 'Custom'} · ${sensTxt} · ${tilt ? `θ ${s.theta.toFixed(2)}° → ` : ''}${fA(a, 4)} → ${sensor === 'digital' ? `${s.code} LSB` : fV(s.vout, 4)} · ${fA(sig, 3)} rms in ${si(bw, 'Hz', 3)}`;
  report.details = { a, k: ch.k, zero: ch.zero, q: ch.q, nd: ch.nd, sigN, sigQ, sig, bw, fUse, lfc, aLo: ch.aLo, aHi: ch.aHi, useLo, useHi, t0, t90, tAt, theta: tilt ? s.theta : (thetaRad * 180) / Math.PI };
  report.graphs = graphs(s, sensor, ch, a, K, bw, sigQ, fn, zeta, tol, range, tilt);
  return report;
}

function graphs(s: AccState, sensor: Sensor, ch: Chain, a: number, K: number, bw: number, sigQ: number, fn: number, zeta: number, tol: number, range: number, tilt: boolean): GraphSpec[] {
  const out: GraphSpec[] = [];
  const toG = (x: number) => x / G0;
  if (tilt) {
    const th = Array.from({ length: 181 }, (_, i) => -90 + i);
    const sig = Math.hypot(ch.nd * Math.sqrt(K * bw), sigQ);
    out.push({
      id: 'tilt',
      title: 'Output and tilt resolution vs angle',
      subtitle: 'One axis: a = g·sin θ; the resolution is finest at 0° and coarsest at ±90°',
      legend: 'below',
      x: { label: 'Tilt angle', unit: '°' },
      y: [
        { id: 'o', label: sensor === 'digital' ? 'Output code' : 'Output', unit: sensor === 'digital' ? 'LSB' : 'V' },
        { id: 'r', label: 'Tilt resolution', unit: '°', side: 'right', log: true },
      ],
      series: [
        { label: 'Output', x: th, y: th.map((t) => ch.zero + ch.k * G0 * Math.sin((t * Math.PI) / 180)), axis: 'o', width: 2.2 },
        { label: 'Resolution (rms)', x: th, y: th.map((t) => (tiltRes((t * Math.PI) / 180, sig) * 180) / Math.PI), axis: 'r', color: '#c47b17', width: 1.6 },
      ],
      vlines: [{ value: s.theta, label: `θ = ${s.theta.toFixed(1)}°`, color: '#1f4e5f' }],
    });
  } else {
    const ext = Math.max(range, Math.abs(a)) * 1.2;
    const n = 161;
    const as = Array.from({ length: n }, (_, i) => -ext + (2 * ext * i) / (n - 1));
    const tr = (x: number) => ch.zero + ch.k * Math.max(ch.aLo, Math.min(ch.aHi, x));
    out.push({
      id: 'transfer',
      title: 'Output vs acceleration',
      subtitle: 'Clipped at the output limits; dashed: the sensor’s rated range',
      legend: 'below',
      x: { label: 'Acceleration', unit: 'g' },
      y: [{ id: 'o', label: sensor === 'digital' ? 'Output code' : 'Output', unit: sensor === 'digital' ? 'LSB' : 'V' }],
      series: [{ label: sensor === 'digital' ? 'Code' : 'V_out', x: as.map(toG), y: as.map(tr), axis: 'o', width: 2.2 }],
      vlines: [
        { value: toG(-range), label: '−a_FS', color: '#8b1e1e', dash: [5, 4] },
        { value: toG(range), label: '+a_FS', color: '#8b1e1e', dash: [5, 4] },
      ],
      markers: [{ x: toG(a), y: tr(a), axis: 'o', label: sensor === 'digital' ? `${Math.round(tr(a))}` : fV(tr(a), 3) }],
    });
  }
  // resolution vs bandwidth
  const lo = Math.max(1e-3, bw / 1000);
  const hi = Math.min(1e6, bw * 100, 3 * fn);
  const n2 = 121;
  const bws = Array.from({ length: n2 }, (_, i) => lo * (hi / lo) ** (i / (n2 - 1)));
  const sigAt = (b: number) => Math.hypot(ch.nd * Math.sqrt(K * b), sigQ);
  if (hi > lo && bws.every((b) => sigAt(b) > 0))
    out.push({
      id: 'resolution',
      title: 'Resolution vs bandwidth',
      subtitle: 'rms noise: sensor ∝ √BW, quantisation constant',
      x: { label: 'Bandwidth', unit: 'Hz', log: true },
      y: [{ id: 'r', label: 'Resolution (rms)', unit: 'mg', log: true }],
      series: [
        { label: 'Total', x: bws, y: bws.map((b) => (sigAt(b) / G0) * 1e3), axis: 'r', width: 2.2 },
        ...(sigQ > 0 ? [{ label: 'Quantisation', x: bws, y: bws.map(() => (sigQ / G0) * 1e3), axis: 'r', color: '#9a8f7a', width: 1.4, dash: [4, 3] }] : []),
      ],
      markers: [{ x: bw, y: (sigAt(bw) / G0) * 1e3, axis: 'r', label: fA(sigAt(bw), 3) }],
    });
  // frequency response of the spring–mass system
  const f1 = fn / 1000;
  const f2 = fn * 2;
  const fs = Array.from({ length: 161 }, (_, i) => f1 * (f2 / f1) ** (i / 160));
  const fUse = usableFreq(fn, zeta, tol);
  out.push({
    id: 'response',
    title: 'Mechanical response',
    subtitle: `Single-degree-of-freedom sensor, f_n ${si(fn, 'Hz', 3)}, ζ ${zeta}: flat to ±${(tol * 100).toPrecision(2)} % up to ${si(fUse, 'Hz', 3)}`,
    x: { label: 'Frequency', unit: 'Hz', log: true },
    y: [{ id: 'h', label: 'Amplitude ratio', unit: 'dB' }],
    series: [{ label: '|H|', x: fs, y: fs.map((f) => 20 * Math.log10(resp(f / fn, zeta))), axis: 'h', width: 2.2 }],
    vlines: [
      { value: fUse, label: 'usable', color: '#2f7d4f', dash: [4, 3] },
      ...(bw >= f1 && bw <= f2 ? [{ value: bw, label: 'BW', color: '#1f4e5f' }] : []),
    ],
    hlines: [
      { value: 20 * Math.log10(1 + tol), label: '', color: '#8b1e1e', dash: [5, 4] },
      { value: 20 * Math.log10(Math.max(1e-6, 1 - tol)), label: '', color: '#8b1e1e', dash: [5, 4] },
    ],
  });
  return out;
}

export const def: CalcDef<AccState> = {
  id: ID,
  version: '0.1.1',
  method:
    'Sensitivity chain for MEMS (analog V/g ratiometric, digital LSB/g), IEPE (V/g) and charge (pC/g → q/C_f) accelerometers; rms noise = a_nd·√(K·BW) with K = 1, π/2 or 1.11 (ADXL335 data sheet; Butterworth ENBW), ⊕ quantisation LSB/√12, p-p ≈ 6.6σ; charge-amp noise e_n·(C_s + C_c + C_f)/S_q; single-axis tilt a = g·sin θ (ADI AN-1057); SDOF resonance |H| = 1/√((1 − r²)² + (2ζr)²).',
  fields,
  defaults,
  solve: {
    default: 'out',
    analysis: 'out',
    options: [
      { key: 'out', label: 'Output and resolution' },
      { key: 'acc', label: 'Acceleration (or angle) from a reading' },
      { key: 'bw', label: 'Bandwidth for a target resolution' },
    ],
  },
  compute,
  sync: (s) => {
    const p = PARTS[s.part];
    if (p) {
      const st = s as unknown as Record<string, unknown>;
      const differs = p.sensor !== s.sensor || Object.entries(p.set).some(([k, v]) => typeof v === 'number' && Math.abs((st[k] as number) - v) > 1e-9 * Math.max(1, Math.abs(v)));
      if (differs) s.part = 'custom';
    } else if (s.part !== 'custom') s.part = 'custom';
  },
  examples: [
    { id: 'default', label: 'ADXL335 at 3 V, 1 g, 50 Hz bandwidth, 12-bit ADC', state: defaults() },
    { id: 'adxl335-noise', label: 'ADXL335 noise in 100 Hz: 150 µg/√Hz × √(1.6 × 100) (data sheet formula)', state: { ...defaults(), bw: 100 } },
    { id: 'tilt', label: 'ADXL335 tilt sensor at 30° (solve resolution near 0° and 90°)', state: { ...defaults(), input: 'tilt', theta: 30 } },
    { id: 'adxl355', label: 'ADXL355 ±2 g: angle from a reading of 128 000 LSB (solve θ)', state: { ...defaults(), sensor: 'digital', part: 'adxl355', ...PARTS.adxl355.set, input: 'tilt', solveFor: 'acc', code: 128000, bw: 10, filt: 'brick' } },
    { id: 'iepe', label: 'PCB 352C33 IEPE, 2 g vibration, 5 kHz, 16-bit ±5 V DAQ', state: { ...defaults(), sensor: 'iepe', part: 'pcb352c33', ...PARTS.pcb352c33.set, acc: 2 * G0, bits: 16, vref: 5, gain: 1, bw: 5e3, filt: 'brick', zeta: 0.03 } },
    { id: 'charge', label: 'PCB 357B11 charge sensor, 1 nF charge amp, 3 m cable (bandwidth for 0.4 mg rms)', state: { ...defaults(), sensor: 'charge', part: 'pcb357b11', ...PARTS.pcb357b11.set, acc: 10 * G0, cf: 1e-9, rf: 1e9, cc: 300e-12, en: 5e-9, vswing: 10, bits: 16, vref: 10, gain: 100, solveFor: 'bw', res: 0.4e-3 * G0, filt: 'brick', zeta: 0.03 } },
  ],
};
