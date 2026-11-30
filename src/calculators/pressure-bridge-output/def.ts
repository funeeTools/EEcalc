/** Pressure-sensor bridge — piezoresistive sensor output vs pressure and temperature, error band, optional ADC. DOM-free. */

import type { CalcDef, CalcReport, GraphSpec, ResultItem } from '@/core/calc/types';
import { InputError, emptyReport, errorReport, failReport } from '@/core/calc/types';
import type { FieldSpec } from '@/core/form/form';
import { si } from '@/core/units';
import { hexCode, readout } from '../wheatstone-bridge/model';
import { type Excitation, type PressureSensor, bridgeVolts, pressureFrom, rBridge, spanChange, spanRef, thermalBand, thermalError, vOut } from './model';

export const ID = 'sensor/pressure-bridge-output';

export interface PressureState {
  solveFor: 'vout' | 'p';
  preset: 'mpx10' | 'spx50' | 'custom';
  pfs: number;
  pfsUnit: string;
  specForm: 'mv' | 'mvv';
  vds: number;
  spanAt: number;
  offAt: number;
  tcoAt: number;
  span: number;
  off: number;
  tco: number;
  tcs: number;
  tcsUnit: string;
  tcr: number;
  tcrUnit: string;
  rb: number;
  lin: number;
  hyst: number;
  excKind: 'v' | 'i';
  vex: number;
  iex: number;
  p: number;
  pUnit: string;
  temp: number;
  vout: number;
  tRef: number;
  tMin: number;
  tMax: number;
  readout: boolean;
  offNull: boolean;
  gain: number;
  vref: number;
  bits: number;
  tcoAtUnit: string;
  spanUnit: string;
  offUnit: string;
  tcoUnit: string;
}

type Preset = Pick<PressureState, 'pfs' | 'vds' | 'spanAt' | 'offAt' | 'tcoAt' | 'tcs' | 'tcr' | 'rb' | 'lin' | 'hyst' | 'tMin' | 'tMax'>;
/**
 * Data-sheet values. MPX10 (NXP, Rev. 15, Table 7, V_S = 3 V): span 35 mV typ, offset 20 mV typ, TCO ±15 µV/°C typ;
 * TCS (−0.22…−0.16 %/°C), TCR (0.21…0.27 %/°C) and Z_in (400…550 Ω) have only min/max, so the midpoints are used;
 * linearity ±1 %FS (max), pressure + temperature hysteresis 0.1 + 0.5 %FS. SPX50 (SenSym, V_S = 3 V): span 60 mV,
 * offset 20 mV, TCO ±15 µV/°C, TCS −2350 ppm/°C, TCR 1350 ppm/°C, R_in 500 Ω, combined nonlinearity and hysteresis 0.1 %FS (typ).
 */
export const PRESETS: Record<'mpx10' | 'spx50', Preset & { label: string }> = {
  mpx10: { label: 'NXP MPX10 (10 kPa, uncompensated)', pfs: 10e3, vds: 3, spanAt: 35e-3, offAt: 20e-3, tcoAt: 15e-6, tcs: -0.0019, tcr: 0.0024, rb: 475, lin: 1, hyst: 0.6, tMin: 0, tMax: 85 },
  spx50: { label: 'SenSym SPX50 (50 kPa, uncompensated)', pfs: 50e3, vds: 3, spanAt: 60e-3, offAt: 20e-3, tcoAt: 15e-6, tcs: -2350e-6, tcr: 1350e-6, rb: 500, lin: 0.1, hyst: 0, tMin: 0, tMax: 70 },
};
const PRESET_KEYS: (keyof Preset)[] = ['pfs', 'vds', 'spanAt', 'offAt', 'tcoAt', 'tcs', 'tcr', 'rb', 'lin', 'hyst', 'tMin', 'tMax'];

function applyPreset(v: string, s: Record<string, any>): void {
  const p = PRESETS[v as 'mpx10'];
  if (!p) return;
  for (const k of PRESET_KEYS) s[k] = p[k];
  s.specForm = 'mv';
  perVoltFromAt(s);
}
function perVoltFromAt(s: Record<string, any>): void {
  s.span = s.spanAt / s.vds;
  s.off = s.offAt / s.vds;
  s.tco = s.tcoAt / s.vds;
}
/**
 * Convert the entered values to the other form. A conversion that would leave a field's range (a huge tempco at a
 * tiny supply, say) keeps the old form instead, so no value is ever outside its limits (mode-switch harness).
 */
const LIM = { span: [1e-7, 1], off: [-1, 1], tco: [-0.1, 0.1], spanAt: [1e-7, 10], offAt: [-10, 10], tcoAt: [-1, 1] } as const;
function switchForm(v: string, s: Record<string, any>): void {
  const t = { ...s };
  if (v === 'mvv') perVoltFromAt(t);
  else atFromPerVolt(t);
  const keys = v === 'mvv' ? (['span', 'off', 'tco'] as const) : (['spanAt', 'offAt', 'tcoAt'] as const);
  if (keys.every((k) => t[k] >= LIM[k][0] && t[k] <= LIM[k][1])) Object.assign(s, t);
  else s.specForm = v === 'mvv' ? 'mv' : 'mvv';
}
function atFromPerVolt(s: Record<string, any>): void {
  s.spanAt = s.span * s.vds;
  s.offAt = s.off * s.vds;
  s.tcoAt = s.tco * s.vds;
}

export const defaults = (): PressureState => {
  const p = PRESETS.mpx10;
  const s: PressureState = {
    solveFor: 'vout',
    preset: 'mpx10',
    pfs: p.pfs,
    pfsUnit: 'kPa',
    specForm: 'mv',
    vds: p.vds,
    spanAt: p.spanAt,
    offAt: p.offAt,
    tcoAt: p.tcoAt,
    span: 0,
    off: 0,
    tco: 0,
    tcs: p.tcs,
    tcsUnit: '%/°C',
    tcr: p.tcr,
    tcrUnit: '%/°C',
    rb: p.rb,
    lin: p.lin,
    hyst: p.hyst,
    excKind: 'v',
    vex: 3,
    iex: 6e-3,
    p: 5e3,
    pUnit: 'kPa',
    temp: 25,
    vout: 0,
    tRef: 25,
    tMin: p.tMin,
    tMax: p.tMax,
    readout: false,
    offNull: true,
    gain: 100,
    vref: 3.3,
    bits: 12,
    tcoAtUnit: 'µV/°C',
    spanUnit: 'mV/V',
    offUnit: 'mV/V',
    tcoUnit: 'µV/V/°C',
  };
  perVoltFromAt(s);
  return s;
};

const U_P = { kPa: 1e3, Pa: 1, mbar: 100, bar: 1e5, psi: 6894.757293168, MPa: 1e6 };
const U_TC = { '%/°C': 1e-2, 'ppm/°C': 1e-6 };
const mv = (s: Record<string, any>) => s.specForm !== 'mvv';
const T_MIN = -200;
const T_MAX = 500;
const T_NOTE = 'The linear tempco model only holds near the sensor’s rated range; silicon pressure sensors work from about −55 to 150 °C.';

const fields: FieldSpec[] = [
  {
    kind: 'section',
    title: 'Sensor (data sheet)',
    fields: [
      { kind: 'select', key: 'preset', label: 'Sensor', options: [{ value: 'mpx10', label: PRESETS.mpx10.label }, { value: 'spx50', label: PRESETS.spx50.label }, { value: 'custom', label: 'Custom' }], apply: (v, s) => applyPreset(v, s), help: 'Fills the typical data-sheet values. Where the data sheet gives only min and max, the midpoint is used.' },
      { kind: 'number', key: 'pfs', symbol: 'P_FS', label: 'Full-scale pressure', units: U_P, unitKey: 'pfsUnit', unitFamily: 'none', min: 1, max: 1e10, limitNote: 'Piezoresistive sensors start at full scales of about 1 kPa; 1 Pa is far below any real part.', help: 'Rated pressure range; the span is the output change from 0 to P_FS.' },
      { kind: 'select', key: 'specForm', label: 'Values given', options: [{ value: 'mv', label: 'in mV at a supply' }, { value: 'mvv', label: 'per volt (mV/V)' }], apply: (v, s) => switchForm(v, s), help: 'Uncompensated sensors are usually specified in mV at a stated supply (3 V for the MPX10); others in mV/V.' },
      { kind: 'number', key: 'vds', symbol: 'V_S', label: 'Data-sheet supply', unit: 'V', min: 1e-3, max: 100, visible: mv, help: 'Supply at which the span, offset and offset tempco are specified.' },
      { kind: 'number', key: 'spanAt', symbol: 'V_FSS', label: 'Full-scale span', unit: 'V', min: 1e-7, max: 10, visible: mv, help: 'Output change from zero to full-scale pressure at the data-sheet supply.' },
      { kind: 'number', key: 'offAt', symbol: 'V_off', label: 'Offset', unit: 'V', min: -10, max: 10, visible: mv, help: 'Output at zero pressure at the data-sheet supply.' },
      { kind: 'number', key: 'tcoAt', symbol: 'TCO', label: 'Offset tempco', units: { 'µV/°C': 1e-6, 'mV/°C': 1e-3 }, unitKey: 'tcoAtUnit', unitFamily: 'none', min: -1, max: 1, visible: mv, help: 'Offset drift per °C at the data-sheet supply. Data sheets often give ± a typical value: the error band uses both signs.' },
      { kind: 'number', key: 'span', symbol: 'S', label: 'Sensitivity', units: { 'mV/V': 1e-3 }, unitKey: 'spanUnit', unitFamily: 'none', min: 1e-7, max: 1, visible: (s) => !mv(s), help: 'Full-scale span per volt of bridge voltage (mV/V/FS).' },
      { kind: 'number', key: 'off', symbol: 'O', label: 'Offset', units: { 'mV/V': 1e-3 }, unitKey: 'offUnit', unitFamily: 'none', min: -1, max: 1, visible: (s) => !mv(s) },
      { kind: 'number', key: 'tco', symbol: 'TCO', label: 'Offset tempco', units: { 'µV/V/°C': 1e-6 }, unitKey: 'tcoUnit', unitFamily: 'none', min: -0.1, max: 0.1, visible: (s) => !mv(s) },
      { kind: 'number', key: 'tcs', symbol: 'TCS', label: 'Span tempco', units: U_TC, unitKey: 'tcsUnit', unitFamily: 'none', min: -0.01, max: 0.01, limitNote: 'Span tempcos of silicon sensors are a few tenths of a percent per °C; ±1 %/°C covers every practical part.', help: 'Temperature coefficient of span at constant voltage; about −0.2 %/°C for uncompensated silicon.' },
      { kind: 'number', key: 'tcr', symbol: 'TCR', label: 'Resistance tempco', units: U_TC, unitKey: 'tcrUnit', unitFamily: 'none', min: -0.01, max: 0.01, limitNote: 'Bridge resistance tempcos of silicon sensors are a few tenths of a percent per °C; ±1 %/°C covers every practical part.', help: 'Temperature coefficient of the bridge input resistance. It matters with current excitation.' },
      { kind: 'number', key: 'rb', symbol: 'R_b', label: 'Bridge resistance', unit: 'Ω', min: 1, max: 1e7, help: 'Input resistance at the reference temperature.' },
      { kind: 'number', key: 'lin', symbol: 'NL', label: 'Linearity', suffix: '%FS', min: 0, max: 100, help: 'Nonlinearity from the data sheet (end-point or best-fit, as stated), for the error band.' },
      { kind: 'number', key: 'hyst', symbol: 'H', label: 'Hysteresis', suffix: '%FS', min: 0, max: 100, help: 'Pressure and temperature hysteresis together, for the error band.' },
    ],
  },
  {
    kind: 'section',
    title: 'Operating point',
    fields: [
      { kind: 'select', key: 'excKind', label: 'Excitation', options: [{ value: 'v', label: 'Constant voltage' }, { value: 'i', label: 'Constant current' }], help: 'With constant current the bridge voltage rises with the bridge resistance, which offsets the negative span tempco.' },
      { kind: 'number', key: 'vex', symbol: 'E', label: 'Excitation voltage', unit: 'V', min: 1e-3, max: 100, visible: (s) => s.excKind !== 'i', limitNote: 'The bridge needs a positive excitation.' },
      { kind: 'number', key: 'iex', symbol: 'I_ex', label: 'Excitation current', unit: 'A', min: 1e-9, max: 1, visible: (s) => s.excKind === 'i', limitNote: 'The bridge needs a positive excitation current.' },
      { kind: 'number', key: 'p', symbol: 'P', label: 'Pressure', units: U_P, unitKey: 'pUnit', unitFamily: 'none', solvable: true, min: -1e10, max: 1e10, help: 'Applied (differential) pressure.' },
      { kind: 'number', key: 'temp', symbol: 'T', label: 'Temperature', suffix: '°C', min: T_MIN, max: T_MAX, limitNote: T_NOTE, help: 'Sensor temperature.' },
      { kind: 'number', key: 'vout', symbol: 'V_o', label: 'Output voltage', unit: 'V', solvable: true, min: -1e3, max: 1e3, help: 'Bridge output including the offset. Type a reading here to get the pressure, corrected for temperature.' },
    ],
  },
  {
    kind: 'section',
    title: 'Temperature range',
    fields: [
      { kind: 'number', key: 'tRef', symbol: 'T_ref', label: 'Reference (calibration)', suffix: '°C', min: T_MIN, max: T_MAX, limitNote: T_NOTE, help: 'Temperature where the data-sheet values hold and the system is calibrated.' },
      { kind: 'number', key: 'tMin', symbol: 'T_min', label: 'Lowest temperature', suffix: '°C', min: T_MIN, max: T_MAX, limitNote: T_NOTE },
      { kind: 'number', key: 'tMax', symbol: 'T_max', label: 'Highest temperature', suffix: '°C', min: T_MIN, max: T_MAX, limitNote: T_NOTE },
    ],
  },
  {
    kind: 'section',
    title: 'Amplifier and ADC',
    fields: [
      { kind: 'toggle', key: 'readout', label: 'Amplifier and ADC', on: 'Yes', off: 'No' },
      { kind: 'toggle', key: 'offNull', label: 'Offset', on: 'Nulled at T_ref', off: 'Amplified', visible: (s) => s.readout, help: 'Uncompensated sensors have an offset comparable to the span. Nulling it before the gain (reference pin, DAC) lets the span use the ADC range.' },
      { kind: 'number', key: 'gain', symbol: 'G', label: 'Gain', suffix: 'V/V', min: 1e-3, max: 1e6, visible: (s) => s.readout },
      { kind: 'number', key: 'vref', symbol: 'V_ref', label: 'ADC reference', unit: 'V', min: 1e-3, max: 100, visible: (s) => s.readout },
      { kind: 'number', key: 'bits', symbol: 'N', label: 'ADC resolution', suffix: 'bit', integer: true, min: 1, max: 32, visible: (s) => s.readout },
    ],
  },
];

const fV = (v: number, d = 4) => si(v, 'V', d);
const pctFS = (x: number, d = 2) => `${x >= 0 ? '+' : '−'}${Math.abs(x * 100).toFixed(d)} %FS`;
const fT = (t: number) => `${+t.toPrecision(4)} °C`.replace('-', '−');

function num(name: string, v: unknown): number {
  if (typeof v !== 'number' || !Number.isFinite(v)) throw new InputError(`${name} is not a number.`, [`${name} needs a finite number.`]);
  return v;
}

export function compute(st: PressureState): CalcReport {
  try {
    return run(st);
  } catch (e) {
    return { ...errorReport(ID, e), solveFor: st.solveFor };
  }
}

/** What dominates the thermal error at (p, t), and what to do about it with the present excitation. */
function thermalAdvice(sensor: PressureSensor, x: Excitation, p: number, t: number): string {
  const offPart = thermalError(sensor, x, 0, t);
  const spanPart = thermalError(sensor, x, p, t) - offPart;
  const tc = (v: number) => `${(v * 100).toFixed(3).replace('-', '−')} %/°C`;
  const spanDominates = Math.abs(spanPart) >= Math.abs(offPart);
  if (x.kind === 'v') {
    if (!spanDominates) return 'Most of it is offset drift (TCO): measure the temperature and correct, or add offset-compensation resistors.';
    if (Math.abs(sensor.tcs + sensor.tcr) < Math.abs(sensor.tcs) / 2) return `Most of it is span drift: constant-current excitation would cut the span tempco from ${tc(sensor.tcs)} to about ${tc(sensor.tcs + sensor.tcr)}, but it also makes the offset follow the bridge resistance. Check both on this page, or measure the temperature and correct.`;
    return 'Most of it is span drift (TCS): measure the temperature and correct, or add a span-compensation network.';
  }
  if (!spanDominates) return `Most of it is offset drift: with constant current the zero-pressure output also follows the bridge resistance (offset × TCR), so null the offset inside the bridge with compensation resistors, or measure the temperature and correct.`;
  return `Most of it is the span drift left with constant current (about ${tc(sensor.tcs + sensor.tcr)}): add a span-compensation resistor, or measure the temperature and correct.`;
}

/** Per-volt span, offset and TCO from whichever form the values are entered in. */
function perVolt(s: PressureState): [number, number, number] {
  return s.specForm === 'mvv' ? [s.span, s.off, s.tco] : [s.spanAt / s.vds, s.offAt / s.vds, s.tcoAt / s.vds];
}
/** The preset whose data-sheet values the state holds (in either form), if any. */
function matchingPreset(s: PressureState): 'mpx10' | 'spx50' | null {
  const close = (a: number, b: number) => Math.abs(a - b) <= 1e-9 * Math.max(Math.abs(a), Math.abs(b), 1e-30);
  const pv = perVolt(s);
  for (const k of ['mpx10', 'spx50'] as const) {
    const p = PRESETS[k];
    const same = (['pfs', 'tcs', 'tcr', 'rb', 'lin', 'hyst', 'tMin', 'tMax'] as const).every((f) => close(s[f], p[f])) && close(pv[0], p.spanAt / p.vds) && close(pv[1], p.offAt / p.vds) && close(pv[2], p.tcoAt / p.vds);
    if (same) return k;
  }
  return null;
}

function sync(s: PressureState): void {
  // Custom whenever an edited value leaves the preset; back to the preset when the values match it again (in either form)
  s.preset = matchingPreset(s) ?? 'custom';
}

function run(st: PressureState): CalcReport {
  const s: PressureState = { ...st };
  const unit = (U_P as Record<string, number>)[s.pUnit] ? s.pUnit : 'kPa';
  const fP = (pa: number, d = 4) => `${+(pa / (U_P as Record<string, number>)[unit]).toPrecision(d)} ${unit}`.replace('-', '−');
  const per = mv(s) ? num('Data-sheet supply', s.vds) : 1;
  if (!(per > 0)) throw new InputError('Data-sheet supply must be more than 0.', ['The span and offset are specified at a positive supply voltage.']);
  const sensor: PressureSensor = {
    pfs: num('Full-scale pressure', s.pfs),
    span: (mv(s) ? num('Full-scale span', s.spanAt) : num('Sensitivity', s.span)) / per,
    off: (mv(s) ? num('Offset', s.offAt) : num('Offset', s.off)) / per,
    tco: (mv(s) ? num('Offset tempco', s.tcoAt) : num('Offset tempco', s.tco)) / per,
    tcs: num('Span tempco', s.tcs),
    tcr: num('Resistance tempco', s.tcr),
    rb: num('Bridge resistance', s.rb),
    tRef: num('Reference temperature', s.tRef),
  };
  if (!(sensor.span > 0) || !(sensor.pfs > 0) || !(sensor.rb > 0)) throw new InputError('Full-scale pressure, span and bridge resistance must be more than 0.', ['A pressure sensor is described by a positive range, a positive span and its bridge resistance.']);
  const x: Excitation = s.excKind === 'i' ? { kind: 'i', i: num('Excitation current', s.iex) } : { kind: 'v', v: num('Excitation voltage', s.vex) };
  if (!((x.kind === 'v' ? x.v : x.i) > 0)) throw new InputError('Excitation must be more than 0.', ['Without excitation the bridge gives no output.']);
  const t = num('Temperature', s.temp);
  const tMin = num('Lowest temperature', s.tMin);
  const tMax = num('Highest temperature', s.tMax);
  if (!(tMax > tMin))
    throw new InputError(`The highest temperature (${fT(tMax)}) must be above the lowest (${fT(tMin)}).`, ['The error band is evaluated over the range from the lowest to the highest operating temperature. Swap the two values.']);
  // the linear tempcos must keep the span and the bridge resistance positive over everything the page evaluates
  for (const tt of [t, tMin, tMax]) {
    const dt = tt - sensor.tRef;
    if (!(1 + sensor.tcs * dt > 0))
      return failReport(ID, `At ${fT(tt)} the span tempco (${`${+(sensor.tcs * 100).toPrecision(3)}`.replace('-', '−')} %/°C) would make the span zero or negative.`, ['The model scales the span linearly with temperature:', { eq: 'S(T) = S × (1 + TCS × (T − T_ref))' }, `That reaches zero ${fT(Math.abs(1 / sensor.tcs))} away from the reference temperature. Linear data-sheet tempcos only hold over the rated range (typically 0 to 85 °C): bring the temperatures or the tempco back to realistic values.`], { solveFor: s.solveFor });
    if (x.kind === 'i' && !(1 + sensor.tcr * dt > 0))
      return failReport(ID, `At ${fT(tt)} the resistance tempco (${`${+(sensor.tcr * 100).toPrecision(3)}`.replace('-', '−')} %/°C) would make the bridge resistance zero or negative.`, ['With current excitation the bridge voltage is I × R_b(T), with R_b(T) = R_b × (1 + TCR × (T − T_ref)).', 'Bring the temperatures or the tempco back to the sensor’s rated range.'], { solveFor: s.solveFor });
  }

  if (s.solveFor === 'vout') s.vout = vOut(sensor, x, num('Pressure', s.p), t);
  else if (s.solveFor === 'p') s.p = pressureFrom(sensor, x, num('Output voltage', s.vout), t);
  else throw new InputError(`Unknown solve-for choice "${String(s.solveFor)}".`, ['Click ◎ beside the pressure or the output voltage.']);

  const p = s.p;
  const v = s.vout;
  const vb = bridgeVolts(sensor, x, t);
  const vbRef = bridgeVolts(sensor, x, sensor.tRef);
  const fsRef = spanRef(sensor, x);
  const spanT = vOut(sensor, x, sensor.pfs, t) - vOut(sensor, x, 0, t);
  const errT = thermalError(sensor, x, p, t);
  const pNaive = (sensor.pfs * (v / vbRef - sensor.off)) / sensor.span; // calibrated at T_ref, no temperature correction
  const band = thermalBand(sensor, x, tMin, tMax);
  const teb = band.band + (s.lin + s.hyst) / 100;
  const rss = Math.sqrt(band.band ** 2 + (s.lin / 100) ** 2 + (s.hyst / 100) ** 2);
  const spanTc = (spanChange(sensor, x, sensor.tRef + 1) - spanChange(sensor, x, sensor.tRef - 1)) / 2;
  const rbT = rBridge(sensor, t);

  const report: CalcReport = { ...emptyReport(ID), solveFor: s.solveFor };
  const it = (key: string, label: string, value: number | string | null, u: string, display: string, extra: Partial<ResultItem> = {}): ResultItem => ({ key, label, value, unit: u, display, ...extra });
  const R: ResultItem[] = [];
  if (s.solveFor === 'vout') R.push(it('vout', 'Output voltage', v, 'V', fV(v, 5), { symbol: 'V_o', solved: true, primary: true, note: `at ${fP(p)}, ${fT(t)}` }));
  else R.push(it('p', 'Pressure', p, 'Pa', fP(p, 5), { symbol: 'P', solved: true, primary: true, note: `temperature-corrected at ${fT(t)}`, tone: p < 0 || p > sensor.pfs ? 'warn' : '' }));
  R.push(
    it('spanT', 'Full-scale span', spanT, 'V', fV(spanT, 4), { primary: true, symbol: 'V_FSS(T)', note: `${fV(fsRef, 4)} at ${fT(sensor.tRef)}` }),
    it('errT', 'Thermal error here', errT, '', pctFS(errT), { primary: true, note: `${fP(errT * sensor.pfs, 3)} if uncorrected`, tone: Math.abs(errT) > 0.01 ? 'warn' : '' }),
    it('teb', 'Error band', teb, '', `±${(teb * 100).toFixed(2)} %FS`, { primary: true, note: `${fT(tMin)} … ${fT(tMax)}, worst case · RSS ±${(rss * 100).toFixed(2)} %`, tone: teb > 0.05 ? 'warn' : '' }),
    it('pNaive', 'Pressure if not corrected', pNaive, 'Pa', fP(pNaive), { group: 'Operating point', note: 'T_ref calibration only' }),
    it('vb', 'Bridge voltage', vb, 'V', fV(vb, 5), { group: 'Operating point', symbol: 'V_b', note: x.kind === 'i' ? `I × R_b(T)` : undefined }),
    it('rbT', 'Bridge resistance', rbT, 'Ω', si(rbT, 'Ω', 4), { group: 'Operating point', symbol: 'R_b(T)' }),
    it('power', 'Sensor power', vb * vb / rbT, 'W', si((vb * vb) / rbT, 'W', 3), { group: 'Operating point' }),
    it('vOffT', 'Offset at T', vOut(sensor, x, 0, t), 'V', fV(vOut(sensor, x, 0, t), 4), { group: 'Operating point' }),
    it('sensT', 'Sensitivity at T', spanT / sensor.pfs, 'V/Pa', `${si(spanT / sensor.pfs * (U_P as Record<string, number>)[unit], 'V', 4)}/${unit}`, { group: 'Operating point' }),
    it('spanTc', 'Span tempco, this excitation', spanTc, '1/°C', `${spanTc >= 0 ? '+' : '−'}${Math.abs(spanTc * 100).toFixed(4)} %/°C`, { group: 'Temperature', note: x.kind === 'i' ? '≈ TCS + TCR' : '= TCS' }),
    it('bandThermal', 'Thermal part of the band', band.band, '', `±${(band.band * 100).toFixed(2)} %FS`, { group: 'Temperature', note: `worst at ${fT(band.atT)}, ${band.atP > 0 ? 'full scale' : 'zero pressure'}` }),
    it('bandPressure', 'Band in pressure', teb * sensor.pfs, 'Pa', `±${fP(teb * sensor.pfs, 3)}`, { group: 'Temperature' }),
    it('linHyst', 'Linearity + hysteresis', (s.lin + s.hyst) / 100, '', `±${(s.lin + s.hyst).toFixed(2)} %FS`, { group: 'Temperature' }),
  );
  let ro: ReturnType<typeof readout> | null = null;
  if (s.readout) {
    const bits = Math.round(num('ADC resolution', s.bits));
    const g = num('Gain', s.gain);
    const vref = num('ADC reference', s.vref);
    const trim = s.offNull ? vbRef * sensor.off : 0;
    ro = readout(v - trim, g, vref, bits, 'uni');
    let vMax = 0;
    let vMin = Infinity;
    for (let i = 0; i <= 40; i++) {
      const tt = tMin + ((tMax - tMin) * i) / 40;
      for (const pp of [0, sensor.pfs])
        for (const sg of [1, -1]) {
          const vv = vOut(sensor, x, pp, tt, sg) - trim;
          vMax = Math.max(vMax, vv);
          vMin = Math.min(vMin, vv);
        }
    }
    const gMax = vMax > 0 ? vref / vMax : Infinity;
    const pLsb = (ro.lsbIn * sensor.pfs) / spanT;
    R.push(
      it('vAmp', 'Amplifier output', ro.vAmp, 'V', fV(ro.vAmp, 4), { group: 'Amplifier and ADC', symbol: 'G·V', tone: ro.clipped ? 'fail' : '' }),
      it('code', 'ADC code', ro.code, '', `${ro.code} (${hexCode(ro.code, bits)})`, { group: 'Amplifier and ADC', tone: ro.clipped ? 'fail' : '', note: ro.clipped ? 'clipped' : undefined }),
      it('pLsb', 'Resolution', pLsb, 'Pa', `${fP(pLsb, 3)} per LSB`, { group: 'Amplifier and ADC' }),
      it('gMax', 'Largest gain without clipping', Number.isFinite(gMax) ? gMax : null, 'V/V', Number.isFinite(gMax) ? `${+gMax.toPrecision(4)} V/V` : '—', { group: 'Amplifier and ADC', note: 'over pressure and temperature range' }),
    );
    if (vMin < 0) report.warnings.push(`Over the temperature range the ${s.offNull ? 'offset-nulled ' : ''}signal goes ${fV(vMin, 3)} below zero, which a unipolar ADC cannot read. Leave a small positive offset or use a bipolar converter.`);
    if (Number.isFinite(gMax) && g > gMax) report.warnings.push(`The gain of ${+g.toPrecision(4)} drives the ADC past ${fV(vref, 3)} somewhere in the range; keep it below ${+gMax.toPrecision(3)}.${s.offNull ? '' : ' Nulling the offset first allows far more gain.'}`);
  }
  report.results = R;

  const w = report.warnings;
  if (Math.abs(errT) > 0.01) w.push(`At ${fT(t)} the uncorrected reading is off by ${pctFS(errT)} (${fP(errT * sensor.pfs, 3)}). ${thermalAdvice(sensor, x, p, t)}`);
  if (x.kind === 'v' && Math.abs(errT) <= 0.01 && Math.abs(sensor.tcs + sensor.tcr) < Math.abs(sensor.tcs) / 2) report.notes.push(`Constant-current excitation would cut the span tempco from ${(sensor.tcs * 100).toFixed(3).replace('-', '−')} %/°C to about ${((sensor.tcs + sensor.tcr) * 100).toFixed(3).replace('-', '−')} %/°C for this sensor.`);
  if (p > sensor.pfs * 1.0001 || p < -1e-9 * sensor.pfs) w.push(`The pressure (${fP(p, 3)}) is outside the rated range 0 … ${fP(sensor.pfs, 3)}; the data-sheet linearity and tempcos do not hold there.`);
  if (t < tMin || t > tMax) w.push(`The temperature (${fT(t)}) is outside the range of the error band (${fT(tMin)} … ${fT(tMax)}).`);
  if (s.preset === 'mpx10' && x.kind === 'v' && x.v > 6) w.push('The MPX10 is rated for 6 V supply at most; above that self-heating adds error.');
  report.notes.push(`Linear data-sheet tempcos around ${fT(sensor.tRef)}; offset and span calibrated at the reference temperature. The error band adds the thermal error, linearity and hysteresis as magnitudes (worst case), and also as RSS.`);

  report.summary = `${fP(p)} at ${fT(t)} → ${fV(v, 4)} · span ${fV(spanT, 3)} · band ±${(teb * 100).toFixed(2)} %FS`;
  report.details = { sensor, vb, spanT, errT, band, teb, rss, pNaive, readout: ro };
  report.graphs = graphs(s, sensor, x, t, tMin, tMax, p, v, unit);
  return report;
}

function graphs(s: PressureState, sensor: PressureSensor, x: Excitation, t: number, tMin: number, tMax: number, p: number, v: number, unit: string): GraphSpec[] {
  const k = (U_P as Record<string, number>)[unit];
  const ps = Array.from({ length: 41 }, (_, i) => (sensor.pfs * i) / 40);
  const temps = [...new Set([tMin, sensor.tRef, t, tMax].map((z) => +z.toPrecision(6)))].sort((a, b) => a - b);
  const colors = ['#1f4e5f', '#2f7d4f', '#c47b17', '#8b1e1e', '#6b5b95'];
  const g1: GraphSpec = {
    id: 'output-vs-pressure',
    title: 'Output vs pressure',
    x: { label: 'Pressure P', unit },
    y: [{ id: 'v', label: 'Output voltage', unit: 'V' }],
    series: temps.map((tt, i) => ({ label: `${+tt.toPrecision(4)} °C`, x: ps.map((q) => q / k), y: ps.map((q) => vOut(sensor, x, q, tt)), axis: 'v', color: colors[i % colors.length], width: tt === t ? 2.4 : 1.3 })),
    markers: [{ x: p / k, y: v, axis: 'v', label: si(v, 'V', 3) }],
  };
  const lo = Math.min(tMin, t) - 5;
  const hi = Math.max(tMax, t) + 5;
  const ok = (tt: number) => 1 + sensor.tcs * (tt - sensor.tRef) > 0 && (x.kind === 'v' || 1 + sensor.tcr * (tt - sensor.tRef) > 0);
  const ts = Array.from({ length: 91 }, (_, i) => lo + ((hi - lo) * i) / 90).filter(ok);
  const band = (thermalBand(sensor, x, tMin, tMax).band + (s.lin + s.hyst) / 100) * 100;
  const g2: GraphSpec = {
    id: 'error-vs-temperature',
    title: 'Error vs temperature',
    subtitle: `After calibration at ${+sensor.tRef.toPrecision(4)} °C, ${x.kind === 'v' ? 'constant voltage' : 'constant current'}`,
    x: { label: 'Temperature T', unit: '°C' },
    y: [{ id: 'e', label: 'Thermal error', unit: '%FS' }],
    series: [
      { label: 'Full scale', x: ts, y: ts.map((tt) => thermalError(sensor, x, sensor.pfs, tt) * 100), axis: 'e', width: 2.2, color: '#1f4e5f' },
      { label: 'Zero pressure', x: ts, y: ts.map((tt) => thermalError(sensor, x, 0, tt) * 100), axis: 'e', width: 1.6, color: '#c47b17' },
    ],
    hlines: [
      { value: band, label: `+${band.toFixed(2)} %FS band`, axis: 'e', color: '#8b1e1e', dash: [4, 4] },
      { value: -band, label: `−${band.toFixed(2)} %FS`, axis: 'e', color: '#8b1e1e', dash: [4, 4] },
    ],
    vlines: [
      { value: tMin, label: '', color: '#9a8f7a', dash: [3, 3] },
      { value: tMax, label: '', color: '#9a8f7a', dash: [3, 3] },
      { value: t, label: `${+t.toPrecision(4)} °C`, color: '#1f4e5f' },
    ],
  };
  const xv: Excitation = { kind: 'v', v: bridgeVolts(sensor, x, sensor.tRef) };
  const xi: Excitation = { kind: 'i', i: bridgeVolts(sensor, x, sensor.tRef) / sensor.rb };
  const tsi = ts.filter((tt) => 1 + sensor.tcr * (tt - sensor.tRef) > 0);
  const g3: GraphSpec = {
    id: 'span-vs-temperature',
    title: 'Span: voltage vs current drive',
    subtitle: 'Same bridge voltage at the reference temperature',
    x: { label: 'Temperature T', unit: '°C' },
    y: [{ id: 's', label: 'Span change', unit: '%' }],
    series: [
      { label: 'Constant voltage', x: ts, y: ts.map((tt) => spanChange(sensor, xv, tt) * 100), axis: 's', width: x.kind === 'v' ? 2.4 : 1.4, color: '#1f4e5f' },
      { label: 'Constant current', x: tsi, y: tsi.map((tt) => spanChange(sensor, xi, tt) * 100), axis: 's', width: x.kind === 'i' ? 2.4 : 1.4, color: '#c47b17' },
    ],
    vlines: [{ value: t, label: `${+t.toPrecision(4)} °C`, color: '#9a8f7a' }],
  };
  return [g1, g2, g3];
}

export const def: CalcDef<PressureState> = {
  id: ID,
  version: '0.1.1',
  method:
    'Ratiometric piezoresistive bridge V_o = V_b(T)·[O + TCO·ΔT + S(1 + TCS·ΔT)·P/P_FS], V_b = E or I·R_b(1 + TCR·ΔT); coefficients as defined in the NXP MPX10 (Rev. 15) and SenSym SPX data sheets; exact inverse for pressure; error band = max thermal error after calibration at T_ref (both TCO signs) + linearity + hysteresis.',
  fields,
  defaults,
  sync,
  solve: {
    default: 'vout',
    analysis: 'vout',
    options: [
      { key: 'vout', label: 'Output from pressure and temperature (analysis)' },
      { key: 'p', label: 'Pressure from a reading (temperature-corrected)' },
    ],
  },
  compute,
  examples: [
    { id: 'mpx10', label: 'MPX10 at 3 V, 5 kPa, 25 °C (uncompensated)', state: defaults() },
    { id: 'mpx10-hot', label: 'Same sensor at 60 °C: −1.8 %FS uncorrected', state: { ...defaults(), temp: 60 } },
    { id: 'mpx10-current', label: 'MPX10 on 6.3 mA constant current at 60 °C (3 V at 25 °C)', state: { ...defaults(), temp: 60, excKind: 'i', iex: 3 / 475 } },
    { id: 'spx50-read', label: 'SPX50 at 5 V: pressure from a 41.2 mV reading at 40 °C', state: (() => { const s = { ...defaults(), solveFor: 'p' as const, preset: 'spx50' as const, vex: 5, temp: 40, vout: 41.2e-3, p: 20e3 }; applyPreset('spx50', s); return s; })() },
    { id: 'adc', label: 'MPX10 at 5 V, offset nulled, gain 50 into a 12-bit 3.3 V ADC', state: { ...defaults(), vex: 5, readout: true, offNull: true, gain: 50, vref: 3.3, bits: 12 } },
    { id: 'mvv', label: 'Custom 10 bar sensor, 10 mV/V, ±0.15 %/°C span, 10 V, 1 µV/V/°C offset', state: { ...defaults(), preset: 'custom', specForm: 'mvv', pfs: 10e5, pfsUnit: 'bar', pUnit: 'bar', span: 10e-3, off: 0.2e-3, tco: 1e-6, tcs: -0.0015, tcr: 0.002, rb: 3500, lin: 0.25, hyst: 0.1, vex: 10, p: 6e5, temp: 70, tMin: -20, tMax: 85 } },
  ],
};
