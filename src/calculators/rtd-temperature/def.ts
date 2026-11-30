/** RTD Temperature — calculator definition (IEC 60751 Callendar–Van Dusen, tolerance classes, wiring, self-heating). DOM-free. */

import type { CalcDef, CalcReport, GraphSpec, ResultItem, TableSpec } from '@/core/calc/types';
import { InputError } from '@/core/calc/types';
import type { FieldSpec } from '@/core/form/form';
import { si } from '@/core/units';
import { U_OHM } from '@/core/unitsets';
import {
  type Build, type Circuit, type Cvd, type Excite, type TolClass, type TolTable, type Wires,
  IEC, T_HI, T_LO, className, current, dRdT, dVdR, leadResidual, monotonic, rFromV, rOfT, tOfR, tolerance, vMeas, validity,
} from './model';

export type RtdSolve = 'r' | 'temp' | 'tempFromV';
export type Element = 'pt100' | 'pt500' | 'pt1000' | 'custom';

export interface RtdState {
  solveFor: RtdSolve;
  element: Element;
  r0: number;
  r0Unit: string;
  coef: 'iec' | 'custom';
  cvdA: number;
  cvdB: number;
  cvdC: number;
  tolClass: TolClass;
  tolTable: TolTable;
  build: Build;
  /** Element temperature, °C */
  temp: number;
  r: number;
  rUnit: string;
  vMeas: number;
  wires: Wires;
  rLead: number;
  rLeadUnit: string;
  /** 3-wire lead mismatch, % of one lead */
  mismatch: number;
  excite: Excite;
  iExc: number;
  iExcUnit: string;
  vs: number;
  rRef: number;
  rRefUnit: string;
  /** Dissipation constant, W/K */
  delta: number;
  deltaUnit: string;
  tLo: number;
  tHi: number;
}

const ID = 'sensor/rtd-temperature';
const PRESET: Record<Exclude<Element, 'custom'>, number> = { pt100: 100, pt500: 500, pt1000: 1000 };

export const defaults = (): RtdState => ({
  solveFor: 'r',
  element: 'pt100',
  r0: 100,
  r0Unit: 'Ω',
  coef: 'iec',
  cvdA: IEC.a,
  cvdB: IEC.b,
  cvdC: IEC.c,
  tolClass: 'B',
  tolTable: 'thermometer',
  build: 'film',
  temp: 100,
  r: 138.5055,
  rUnit: 'Ω',
  vMeas: 0.1385105,
  wires: '3',
  rLead: 0.5,
  rLeadUnit: 'Ω',
  mismatch: 1,
  excite: 'current',
  iExc: 1e-3,
  iExcUnit: 'mA',
  vs: 3.3,
  rRef: 4.7e3,
  rRefUnit: 'kΩ',
  delta: 2e-3,
  deltaUnit: 'mW/K',
  tLo: 0,
  tHi: 200,
});

const U_I: Record<string, number> = { mA: 1e-3, 'µA': 1e-6, A: 1 };
const U_DISS: Record<string, number> = { 'mW/K': 1e-3, 'W/K': 1 };
const U_R: Record<string, number> = { ...U_OHM, 'GΩ': 1e9 };
const given = (root: any): 'temp' | 'r' | 'vMeas' => (root.solveFor === 'temp' ? 'r' : root.solveFor === 'tempFromV' ? 'vMeas' : 'temp');

const fields: FieldSpec[] = [
  {
    kind: 'section',
    title: 'Sensor',
    fields: [
      {
        kind: 'select', key: 'element', label: 'Element',
        options: [
          { value: 'pt100', label: 'Pt100 (R₀ = 100 Ω)' },
          { value: 'pt500', label: 'Pt500 (R₀ = 500 Ω)' },
          { value: 'pt1000', label: 'Pt1000 (R₀ = 1 kΩ)' },
          { value: 'custom', label: 'Other R₀' },
        ],
        apply: (v: Element, s) => {
          if (v !== 'custom') {
            s.r0 = PRESET[v];
            s.r0Unit = v === 'pt1000' ? 'kΩ' : 'Ω';
          }
        },
        help: 'IEC 60751 applies to any R₀: the standard table values scale by R₀/100 Ω. Pt200 and Pt2000 exist too; pick “Other R₀”.',
      },
      { kind: 'number', key: 'r0', symbol: 'R₀', label: 'Resistance at 0 °C', units: U_OHM, unitKey: 'r0Unit', min: 0.1, max: 1e5, limitNote: 'Platinum RTDs are made from about 10 Ω to 10 kΩ at 0 °C; the limits only catch typing slips.' },
      {
        kind: 'select', key: 'coef', label: 'R–T curve',
        options: [
          { value: 'iec', label: 'IEC 60751 (α = 0.00385)' },
          { value: 'custom', label: 'Calibrated A, B, C' },
        ],
        help: 'IEC 60751 is the standard curve for industrial platinum sensors. A calibration certificate may give the sensor’s own Callendar–Van Dusen coefficients.',
      },
      { kind: 'number', key: 'cvdA', symbol: 'A', label: 'Coefficient A', suffix: '1/°C', min: 1e-3, max: 1e-2, visible: (s) => s.coef === 'custom', help: 'IEC value 3.9083e-3. R = R₀(1 + At + Bt²) above 0 °C.' },
      { kind: 'number', key: 'cvdB', symbol: 'B', label: 'Coefficient B', suffix: '1/°C²', min: -1e-5, max: 1e-5, visible: (s) => s.coef === 'custom', help: 'IEC value −5.775e-7.' },
      { kind: 'number', key: 'cvdC', symbol: 'C', label: 'Coefficient C', suffix: '1/°C⁴', min: -1e-9, max: 1e-9, visible: (s) => s.coef === 'custom', help: 'IEC value −4.183e-12. Used below 0 °C only: + C(t − 100)t³.' },
      {
        kind: 'select', key: 'tolClass', label: 'Tolerance class',
        options: [
          { value: 'AA', label: 'AA / F 0.1 / W 0.1: ±(0.1 + 0.0017|t|)' },
          { value: 'A', label: 'A / F 0.15 / W 0.15: ±(0.15 + 0.002|t|)' },
          { value: 'B', label: 'B / F 0.3 / W 0.3: ±(0.3 + 0.005|t|)' },
          { value: 'C', label: 'C / F 0.6 / W 0.6: ±(0.6 + 0.01|t|)' },
        ],
        help: 'Tolerance in °C, t in °C. AA, A, B, C mark complete thermometers (IEC 60751 Table 2); F/W 0.1…0.6 mark bare film or wire-wound elements (Table 1).',
      },
      {
        kind: 'select', key: 'tolTable', label: 'Device',
        options: [
          { value: 'thermometer', label: 'Thermometer (probe)' },
          { value: 'resistor', label: 'Bare element' },
        ],
        help: 'Sets the temperature range over which the class tolerance is valid (IEC 60751 Tables 1 and 2).',
      },
      {
        kind: 'select', key: 'build', label: 'Construction',
        options: [
          { value: 'film', label: 'Thin film' },
          { value: 'wire', label: 'Wire wound' },
        ],
      },
    ],
  },
  {
    kind: 'section',
    title: 'Operating point',
    fields: [
      { kind: 'number', key: 'temp', symbol: 'T', label: 'Temperature', suffix: '°C', min: T_LO, max: T_HI, limitNote: 'IEC 60751 defines the platinum curve from −200 °C to +850 °C only.', solvable: true, solvedWhen: (_s, root) => given(root) !== 'temp', onSolve: (_s, root) => (root.solveFor = 'temp'), onUnsolve: (_s, root) => (root.solveFor = 'r'), help: 'Temperature of the sensing element.' },
      { kind: 'number', key: 'r', symbol: 'R_T', label: 'RTD resistance', units: U_R, unitKey: 'rUnit', min: 1e-3, max: 1e9, solvable: true, solvedWhen: (_s, root) => given(root) !== 'r', onSolve: (_s, root) => (root.solveFor = 'r'), onUnsolve: (_s, root) => (root.solveFor = 'temp'), help: 'Resistance of the element itself, leads excluded. Type a measured value to get the temperature.' },
      { kind: 'number', key: 'vMeas', symbol: 'V_m', label: 'Measured voltage', unit: 'V', min: 0, max: 1000, solvable: true, solvedWhen: (_s, root) => given(root) !== 'vMeas', onSolve: (_s, root) => (root.solveFor = 'r'), onUnsolve: (_s, root) => (root.solveFor = 'tempFromV'), help: 'Voltage at the instrument, leads included as wired. Type a reading to get the temperature.' },
    ],
  },
  {
    kind: 'section',
    title: 'Wiring & excitation',
    fields: [
      {
        kind: 'select', key: 'wires', label: 'Connection',
        options: [
          { value: '2', label: '2-wire' },
          { value: '3', label: '3-wire' },
          { value: '4', label: '4-wire' },
        ],
        help: '2-wire: both leads add to the reading. 3-wire: lead compensation leaves the lead mismatch (current excitation) or one lead (divider). 4-wire: the leads drop out.',
      },
      { kind: 'number', key: 'rLead', symbol: 'R_L', label: 'Resistance per lead', units: U_OHM, unitKey: 'rLeadUnit', min: 0, max: 1e4, zeroHint: 'no leads', help: 'One conductor, sensor to instrument. Copper 0.5 mm² (20 AWG): about 0.035 Ω/m; 0.22 mm² (24 AWG): about 0.08 Ω/m.' },
      { kind: 'number', key: 'mismatch', symbol: 'ΔR_L', label: 'Lead mismatch', suffix: '%', min: 0, max: 100, visible: (s) => s.wires === '3' && s.excite === 'current', help: 'Difference between the leads, in % of one lead: what 3-wire compensation cannot remove. Same cable, same length: about 1–5 %.' },
      {
        kind: 'select', key: 'excite', label: 'Excitation',
        options: [
          { value: 'current', label: 'Current source' },
          { value: 'divider', label: 'Voltage divider' },
        ],
        help: 'Current source: V = I·R (e.g. an ADC’s excitation current). Divider: a reference resistor from a supply in series with the RTD.',
      },
      { kind: 'number', key: 'iExc', symbol: 'I_exc', label: 'Excitation current', units: U_I, unitKey: 'iExcUnit', min: 1e-9, max: 0.1, visible: (s) => s.excite === 'current', help: 'Usually 0.1–1 mA for a Pt100 and 0.1–0.3 mA for a Pt1000.' },
      { kind: 'number', key: 'vs', symbol: 'V_S', label: 'Divider supply', unit: 'V', min: 1e-3, max: 1000, visible: (s) => s.excite === 'divider' },
      { kind: 'number', key: 'rRef', symbol: 'R_ref', label: 'Reference resistor', units: U_OHM, unitKey: 'rRefUnit', min: 1e-3, max: 1e9, visible: (s) => s.excite === 'divider', help: 'From the supply to the RTD; the RTD (with its leads) goes to ground.' },
    ],
  },
  {
    kind: 'section',
    title: 'Self-heating & range',
    fields: [
      { kind: 'number', key: 'delta', symbol: 'δ', label: 'Dissipation constant', units: U_DISS, unitKey: 'deltaUnit', min: 1e-6, max: 10, limitNote: 'Every sensor warms when it dissipates power; a dissipation constant of zero would mean unlimited self-heating.', help: 'Power that warms the element 1 K above the medium. Data sheets often give the inverse, the self-heating coefficient in K/mW: δ = 1/E. Small film elements: about 1–3 mW/K in still air, more in flowing liquid.' },
      { kind: 'number', key: 'tLo', symbol: 'T_lo', label: 'Range low end', suffix: '°C', min: T_LO, max: T_HI, help: 'Span of the graphs and the R–T table.' },
      { kind: 'number', key: 'tHi', symbol: 'T_hi', label: 'Range high end', suffix: '°C', min: T_LO, max: T_HI },
    ],
  },
];

const finite = (x: unknown) => typeof x === 'number' && Number.isFinite(x);
const fmtC = (c: number) => `${(Math.abs(c) < 100 ? c.toFixed(2) : c.toFixed(1)).replace('-', '−')} °C`;
const fmtR = (r: number) => si(r, 'Ω', 5);
const mi = (n: number) => String(n).replace('-', '−');
const fmtK = (k: number) => `${Math.abs(k) < 0.01 ? k.toFixed(4) : k.toFixed(3)} K`.replace('-', '−');
const LABEL: Record<string, string> = { r0: 'Resistance at 0 °C', temp: 'Temperature', r: 'RTD resistance', vMeas: 'Measured voltage', rLead: 'Resistance per lead', mismatch: 'Lead mismatch', iExc: 'Excitation current', vs: 'Divider supply', rRef: 'Reference resistor', delta: 'Dissipation constant', tLo: 'Range low end', tHi: 'Range high end' };
const PRT = 'A platinum RTD’s resistance rises smoothly with temperature, and IEC 60751 defines that curve from −200 °C (18.52 % of R₀) to +850 °C (390.48 % of R₀).';

function sync(s: RtdState): void {
  if (s.element !== 'custom' && s.r0 !== PRESET[s.element]) s.element = 'custom';
  if (s.element === 'custom') for (const [k, v] of Object.entries(PRESET)) if (s.r0 === v) s.element = k as Element;
}

export function compute(st: RtdState): CalcReport {
  const s: RtdState = { ...st };
  for (const k of ['r0', 'temp', 'r', 'vMeas', 'rLead', 'mismatch', 'iExc', 'vs', 'rRef', 'delta', 'tLo', 'tHi'] as const) if (!finite(s[k])) throw new InputError(`${LABEL[k]} is not a number.`, [`${LABEL[k]} needs a finite number, such as 100, 1m or 3.3.`]);
  if (!(s.r0 > 0)) throw new InputError('Resistance at 0 °C must be more than 0.', ['This is the sensor’s name value: 100 Ω for a Pt100, 1000 Ω for a Pt1000.']);
  if (!(s.rLead >= 0)) throw new InputError('Resistance per lead cannot be negative.', ['Enter the resistance of one lead wire; 0 means the leads are negligible.']);
  if (!(s.mismatch >= 0)) throw new InputError('Lead mismatch cannot be negative.', ['The mismatch is the size of the difference between two leads, in % of one lead.']);
  if (s.excite === 'current' && !(s.iExc > 0)) throw new InputError('Excitation current must be more than 0.', ['An RTD is read by passing a current through it and measuring the voltage; with no current there is no signal.']);
  if (s.excite === 'divider' && !(s.vs > 0)) throw new InputError('Divider supply must be more than 0.', ['The reference resistor and the RTD share this supply; with none there is no signal.']);
  if (s.excite === 'divider' && !(s.rRef > 0)) throw new InputError('Reference resistor must be more than 0.', ['With a 0 Ω reference resistor the RTD sits straight across the supply and the reading no longer depends on it. A few times R₀ is usual.']);
  if (!(s.delta > 0)) throw new InputError('Dissipation constant must be more than 0.', ['The dissipation constant is the power that warms the element 1 K above its surroundings. Zero would mean any current heats it without limit.']);
  if (!(s.tHi > s.tLo)) throw new InputError(`The range high end (${fmtC(s.tHi)}) must be above the low end (${fmtC(s.tLo)}).`, ['The range sets the span of the graphs and the R–T table. Enter the lowest temperature as the low end.']);
  const k: Cvd = s.coef === 'iec' ? IEC : { a: s.cvdA, b: s.cvdB, c: s.cvdC };
  if (s.coef === 'custom') {
    if (!finite(k.a) || !finite(k.b) || !finite(k.c)) throw new InputError('A Callendar–Van Dusen coefficient is not a number.', ['Enter A, B and C from the calibration certificate, such as 3.9083e-3, −5.775e-7 and −4.183e-12.']);
    if (!monotonic(s.r0, k) || !(rOfT(T_LO, s.r0, k) > 0))
      throw new InputError('These coefficients do not give a resistance that rises steadily from −200 to 850 °C.', [
        PRT,
        { eq: 'R = R₀ (1 + A t + B t² + C (t − 100) t³)' },
        'With these A, B and C the curve turns over somewhere in that range, so one resistance would mean two temperatures. Calibrated platinum sensors have A near 3.9 × 10⁻³, B near −5.8 × 10⁻⁷ and C near −4 × 10⁻¹². Check the exponents and signs.',
      ]);
  }
  const c: Circuit = { excite: s.excite, wires: s.wires, rLead: s.rLead, mismatch: s.mismatch / 100, iExc: s.iExc, vs: s.vs, rRef: s.rRef };
  const rMin = rOfT(T_LO, s.r0, k);
  const rMax = rOfT(T_HI, s.r0, k);
  const warnings: string[] = [];
  const notes: string[] = [];

  // ── operating point from whichever of T, R, V_m is given
  const g = given(s);
  const rx = leadResidual(c);
  if (g === 'temp') {
    s.r = rOfT(s.temp, s.r0, k);
  } else {
    if (g === 'vMeas') {
      const vLo = vMeas(rMin, c);
      const vHi = vMeas(rMax, c);
      if (s.excite === 'divider' && !(s.vMeas < s.vs))
        throw new InputError(`The measured voltage (${si(s.vMeas, 'V', 4)}) must be below the divider supply (${si(s.vs, 'V', 4)}).`, [
          'The reference resistor and the RTD share the supply, so the reading is always a fraction of it:',
          { eq: 'V_m = V_S × (R_T + R_x) / (R_T + 2R_L + R_ref)' },
          'A reading at the full supply means an open sensor or a broken lead. Enter a reading below the supply.',
        ]);
      s.r = rFromV(s.vMeas, c);
      if (!(s.r > 0))
        throw new InputError(`The measured voltage (${si(s.vMeas, 'V', 4)}) is lower than the leads alone would give (${si(vMeas(0, c), 'V', 4)}).`, [
          'The instrument sees the element plus the lead resistance left in series with it by this wiring, so the reading can never fall below what the leads alone produce.',
          'A lower reading means a shorted sensor, a wrong lead resistance or a wrong excitation. Check them, or the wiring choice.',
        ]);
      if (!(s.r >= rMin && s.r <= rMax))
        throw new InputError(`The measured voltage (${si(s.vMeas, 'V', 4)}) is outside what this sensor gives from −200 to 850 °C (${si(vLo, 'V', 4)} to ${si(vHi, 'V', 4)}).`, [
          PRT,
          `This reading means an element resistance of ${fmtR(s.r)}, but the curve spans only ${fmtR(rMin)} to ${fmtR(rMax)} for R₀ = ${fmtR(s.r0)}.`,
          'Check the excitation, the element (Pt100 or Pt1000) and the lead resistance, or look for an open or shorted sensor.',
        ], 'NO SOLUTION');
    }
    if (!(s.r > 0)) throw new InputError('RTD resistance must be more than 0.', [PRT, 'Enter the measured element resistance.']);
    if (s.r < rMin)
      throw new InputError(`The resistance (${fmtR(s.r)}) is below the lowest value of the platinum curve (${fmtR(rMin)} at −200 °C).`, [PRT, `Scaled to R₀ = ${fmtR(s.r0)}, no temperature in the standard range gives less than ${fmtR(rMin)}. Check the element type (a Pt1000 read as a Pt100?) or look for a shorted sensor.`], 'NO SOLUTION');
    if (s.r > rMax)
      throw new InputError(`The resistance (${fmtR(s.r)}) is above the highest value of the platinum curve (${fmtR(rMax)} at 850 °C).`, [PRT, `Scaled to R₀ = ${fmtR(s.r0)}, no temperature in the standard range gives more than ${fmtR(rMax)}. Check the element type (a Pt100 read as a Pt1000?) or look for an open lead.`], 'NO SOLUTION');
    const t = tOfR(s.r, s.r0, k);
    if (t == null) throw new InputError(`The resistance (${fmtR(s.r)}) matches no temperature on this curve.`, [PRT, 'Check the coefficients for a typing slip.'], 'NO SOLUTION');
    s.temp = t;
  }
  if (g !== 'vMeas') s.vMeas = vMeas(s.r, c);

  // ── sensitivity, errors
  const slope = dRdT(s.temp, s.r0, k);
  const alpha = slope / s.r0;
  const alpha0100 = (rOfT(100, s.r0, k) - s.r0) / (100 * s.r0);
  const dvdt = dVdR(s.r, c) * slope;
  const i = current(s.r, c);
  const p = i * i * s.r;
  const selfHeat = p / s.delta;
  if (selfHeat > T_HI - T_LO)
    throw new InputError(`The excitation would heat the sensor by ${si(selfHeat, 'K', 3)}, more than its whole −200…850 °C range.`, [
      `The measuring current dissipates ${si(p, 'W', 3)} in the element, and the dissipation constant (${si(s.delta, 'W/K', 3)}) turns that into a temperature rise of P/δ. A real sensor would burn out long before; the reading would be meaningless.`,
      { eq: 'ΔT = I² × R_T / δ' },
      `RTDs are read with about 0.1–1 mA (microwatts to a milliwatt). Lower the ${s.excite === 'current' ? 'excitation current' : 'divider supply or raise the reference resistor'}, or check the dissipation constant’s unit (mW/K).`,
    ]);
  const tol = tolerance(s.tolClass, s.temp);
  const tolOhm = tol * slope;
  const tUncorr = tOfR(s.r + rx, s.r0, k);
  const leadErr = rx === 0 ? 0 : tUncorr != null ? tUncorr - s.temp : rx / slope;
  const worst = tol + Math.abs(leadErr) + selfHeat;
  const rss = Math.hypot(tol, leadErr, selfHeat);
  const [vLo, vHi] = validity(s.tolClass, s.tolTable, s.build);
  const cname = className(s.tolClass, s.tolTable, s.build);
  const buildName = s.build === 'wire' ? 'wire-wound' : 'film';

  // ── validity checks (IEC 60751 §5.2, §5.3, §5.5)
  if (s.temp < vLo || s.temp > vHi) warnings.push(`At ${fmtC(s.temp)} the ${cname} tolerance (${buildName}) is not specified: it is valid only from ${mi(vLo)} to ${mi(vHi)} °C. Choose a wider class or a ${s.build === 'film' ? 'wire-wound element' : 'sensor rated for this range'}.`);
  if (selfHeat > 0.25 * tol) warnings.push(`Self-heating (${fmtK(selfHeat)}) is more than 25 % of the class tolerance (±${tol.toFixed(3)} K), the IEC 60751 limit for the measuring current. Lower the excitation${s.excite === 'divider' ? ' (raise the reference resistor or lower the supply)' : ''} or improve the thermal contact.`);
  if (s.wires === '2' && (s.tolClass === 'AA' || s.tolClass === 'A')) warnings.push(`IEC 60751 requires 3- or 4-wire connection for classes better than B: the leads of a 2-wire ${s.tolClass} sensor can add more error than its tolerance.`);
  if (Math.abs(leadErr) > tol) warnings.push(`The leads add ${fmtK(leadErr)} if not corrected, more than the class tolerance (±${tol.toFixed(3)} K). Use ${s.wires === '4' ? 'shorter leads' : s.wires === '3' ? (s.excite === 'divider' ? '4-wire or a bridge' : '4-wire or better-matched leads') : '3- or 4-wire'}, or subtract the lead resistance.`);
  if (s.excite === 'divider' && s.vMeas / s.vs > 0.95) notes.push(`The reading is ${((s.vMeas / s.vs) * 100).toFixed(1)} % of the supply, where a divider is insensitive; a reference resistor nearer R_T gives more volts per kelvin.`);
  if (s.coef === 'custom') notes.push('Calibrated coefficients: the class tolerance is then usually replaced by the calibration uncertainty on the certificate.');
  notes.push(
    'T is the element’s own temperature; the medium is about T − ΔT (self-heating) when it is the colder side.',
    s.wires === '3' ? (s.excite === 'current' ? '3-wire with current excitation assumes a lead-compensating input (two matched currents or a two-step measurement): only the lead mismatch stays in the reading.' : '3-wire on a divider: the sense lead removes one lead from the reading, the return lead stays. A bridge or matched currents would cancel it.') : s.wires === '2' ? '2-wire: both leads add to the reading; the lead error shown is what remains if they are not subtracted.' : '4-wire: no lead current flows in the sense wires, so the leads drop out.',
  );

  const item = (key: string, label: string, value: number | null, unit: string, display: string, extra: Partial<ResultItem> = {}): ResultItem => ({ key, label, value, unit, display, ...extra });
  const tItem = item('temp', 'Temperature', s.temp, '°C', fmtC(s.temp), { symbol: 'T', primary: true, solved: g !== 'temp', note: `${(s.temp + 273.15).toFixed(2)} K` });
  const rItem = item('r', 'RTD resistance', s.r, 'Ω', fmtR(s.r), { symbol: 'R_T', primary: true, solved: g !== 'r', note: `R/R₀ = ${(s.r / s.r0).toFixed(5)}` });
  const vItem = item('vMeas', 'Measured voltage', s.vMeas, 'V', si(s.vMeas, 'V', 5), { symbol: 'V_m', primary: true, solved: g !== 'vMeas', note: rx > 0 ? `includes ${fmtR(rx)} of leads` : 'element only' });
  const primary = g === 'temp' ? [rItem, vItem, tItem] : g === 'r' ? [tItem, vItem, rItem] : [tItem, rItem, vItem];
  primary[2].primary = false;
  primary[2].group = 'Operating point';
  const results: ResultItem[] = [
    primary[0],
    primary[1],
    item('tol', `Tolerance (${cname})`, tol, 'K', `±${tol.toFixed(3)} K`, { symbol: 'Δt', primary: true, tone: s.temp < vLo || s.temp > vHi ? 'warn' : '', note: `±${si(tolOhm, 'Ω', 3)} · valid ${mi(vLo)}…${mi(vHi)} °C (${buildName})` }),
    item('worst', 'Worst-case error', worst, 'K', `±${worst.toFixed(3)} K`, { primary: true, tone: selfHeat > 0.25 * tol || Math.abs(leadErr) > tol ? 'warn' : '', note: `tolerance + leads + self-heating · RSS ${rss.toFixed(3)} K` }),
    primary[2],
    item('slope', 'Sensitivity', slope, 'Ω/K', `${si(slope, 'Ω', 4)}/°C`, { symbol: 'dR/dT', group: 'Sensitivity' }),
    item('alpha', 'Local temperature coefficient', alpha * 100, '%/K', `${(alpha * 100).toFixed(4)} %/°C`, { symbol: 'α_T', group: 'Sensitivity', note: '(1/R₀)·dR/dT' }),
    item('alpha0100', 'Mean coefficient 0…100 °C', alpha0100, '1/K', `${alpha0100.toFixed(7)} /°C`, { symbol: 'α', group: 'Sensitivity', note: '(R₁₀₀ − R₀)/(100 °C · R₀)' }),
    item('dvdt', 'Output sensitivity', dvdt, 'V/K', `${si(dvdt, 'V', 4)}/°C`, { symbol: 'dV/dT', group: 'Sensitivity' }),
    item('tolOhm', 'Tolerance in ohms', tolOhm, 'Ω', `±${si(tolOhm, 'Ω', 3)}`, { group: 'Error budget at T' }),
    item('leadErr', 'Lead error if uncorrected', leadErr, 'K', fmtK(leadErr), { group: 'Error budget at T', note: `R_x = ${fmtR(rx)} in series` }),
    item('selfHeat', 'Self-heating', selfHeat, 'K', fmtK(selfHeat), { symbol: 'ΔT', group: 'Error budget at T', tone: selfHeat > 0.25 * tol ? 'warn' : '', note: `${si(p, 'W', 3)} / δ` }),
    item('rss', 'Root-sum-square error', rss, 'K', `±${rss.toFixed(3)} K`, { group: 'Error budget at T' }),
    item('current', 'RTD current', i, 'A', si(i, 'A', 4), { symbol: 'I', group: 'Excitation' }),
    item('power', 'RTD power', p, 'W', si(p, 'W', 3), { symbol: 'P', group: 'Excitation' }),
    item('rx', 'Lead resistance in the reading', rx, 'Ω', fmtR(rx), { symbol: 'R_x', group: 'Excitation', note: s.wires === '4' ? '4-wire' : s.wires === '2' ? '2 × R_L' : s.excite === 'current' ? 'mismatch × R_L' : '1 × R_L' }),
  ];
  if (tUncorr != null && rx > 0) results.push(item('tUncorr', 'Reading with leads ignored', tUncorr, '°C', fmtC(tUncorr), { group: 'Excitation' }));

  // ── R–T table
  const step = niceStep((s.tHi - s.tLo) / 20);
  const rows: Record<string, number | string | null>[] = [];
  const disp: Record<string, string>[] = [];
  for (let t = Math.ceil(s.tLo / step) * step; t <= s.tHi + 1e-9; t += step) {
    const r = rOfT(t, s.r0, k);
    const sl = dRdT(t, s.r0, k);
    const tl = tolerance(s.tolClass, t);
    const v = vMeas(r, c);
    const inRange = t >= vLo && t <= vHi;
    rows.push({ t, r, slope: sl, tol: inRange ? tl : null, tolOhm: inRange ? tl * sl : null, v });
    disp.push({ t: `${+t.toFixed(3)} °C`, r: si(r, 'Ω', 5), slope: si(sl, 'Ω', 4), tol: inRange ? `±${tl.toFixed(3)} K` : '—', tolOhm: inRange ? `±${si(tl * sl, 'Ω', 3)}` : '—', v: si(v, 'V', 4) });
  }
  const tables: TableSpec[] = [
    {
      id: 'rt-table',
      title: `R–T table, R₀ = ${fmtR(s.r0)}`,
      columns: [
        { key: 't', label: 'T', unit: '°C' },
        { key: 'r', label: 'R_T', unit: 'Ω' },
        { key: 'slope', label: 'dR/dT', unit: 'Ω/K' },
        { key: 'tol', label: `Tolerance ${cname}`, unit: 'K' },
        { key: 'tolOhm', label: 'Tolerance', unit: 'Ω' },
        { key: 'v', label: 'V_m', unit: 'V' },
      ],
      rows,
      display: disp,
      note: `${s.coef === 'iec' ? 'IEC 60751 curve' : 'Calibrated coefficients'}; tolerance shown only inside the class’s range of validity. V_m with the current wiring and excitation.`,
    },
  ];
  const summary = `${s.element === 'custom' ? `R₀ = ${fmtR(s.r0)}` : s.element.replace('pt', 'Pt')} · ${cname} · ${s.wires}-wire · ${fmtC(s.temp)} ↔ ${fmtR(s.r)}`;
  return {
    calc: ID,
    ok: true,
    solveFor: s.solveFor,
    results,
    graphs: graphs(s, k, c, cname, vLo, vHi),
    tables,
    warnings,
    notes,
    summary,
    details: { slope, alpha, dvdt, current: i, power: p, selfHeat, tol, tolOhm, leadErr, worst, rss, rx, tUncorr, rMin, rMax, validity: [vLo, vHi] },
  };
}

function niceStep(x: number): number {
  for (const s of [0.5, 1, 2, 5, 10, 20, 25, 50, 100]) if (s >= x) return s;
  return Number.isFinite(x) ? 10 ** Math.ceil(Math.log10(x)) : 100;
}

function graphs(s: RtdState, k: Cvd, c: Circuit, cname: string, vLo: number, vHi: number): GraphSpec[] {
  const lo = Math.max(Math.min(s.tLo, s.temp), T_LO);
  const hi = Math.min(Math.max(s.tHi, s.temp), T_HI);
  const N = 200;
  const ts = Array.from({ length: N + 1 }, (_, i) => lo + ((hi - lo) * i) / N);
  const inV = (t: number) => t >= vLo && t <= vHi;
  const tv = ts.filter(inV);
  const lim = [vLo, vHi].filter((v) => v > lo && v < hi).map((v) => ({ value: v, label: v === vLo ? `${s.tolClass} from ${mi(v)} °C` : `${s.tolClass} to ${mi(v)} °C`, color: '#8b1e1e', dash: [5, 4] }));
  const rGraph: GraphSpec = {
    id: 'r-vs-t',
    title: 'Resistance vs temperature, with the tolerance band',
    subtitle: `${cname}, ${s.build === 'wire' ? 'wire wound' : 'thin film'} · band on the right axis`,
    x: { label: 'Temperature', unit: '°C' },
    y: [
      { id: 'r', label: 'Resistance', unit: 'Ω' },
      { id: 'tol', label: 'Tolerance band', unit: 'Ω', side: 'right', includeZero: true },
    ],
    series: [
      { label: 'R(T)', x: ts, y: ts.map((t) => rOfT(t, s.r0, k)), axis: 'r', width: 2.2, color: '#1f4e5f' },
      { label: `+${s.tolClass} limit`, x: tv, y: tv.map((t) => tolerance(s.tolClass, t) * dRdT(t, s.r0, k)), axis: 'tol', width: 1.3, color: '#c47b17', dash: [5, 3] },
      { label: `−${s.tolClass} limit`, x: tv, y: tv.map((t) => -tolerance(s.tolClass, t) * dRdT(t, s.r0, k)), axis: 'tol', width: 1.3, color: '#c47b17', dash: [5, 3] },
    ],
    vlines: lim,
    markers: [{ x: s.temp, y: s.r, axis: 'r', label: `${fmtC(s.temp)}, ${si(s.r, 'Ω', 4)}`, color: '#c47b17' }],
  };
  const tolGraph: GraphSpec = {
    id: 'tolerance',
    title: 'Tolerance classes vs temperature',
    subtitle: `IEC 60751 ${s.tolTable === 'thermometer' ? 'Table 2 (thermometers)' : 'Table 1 (elements)'}, ${s.build === 'wire' ? 'wire wound' : 'thin film'}: each drawn over its range of validity`,
    x: { label: 'Temperature', unit: '°C' },
    y: [{ id: 'k', label: 'Tolerance ±', unit: 'K', includeZero: true }],
    series: (['AA', 'A', 'B', 'C'] as TolClass[]).map((cl, j) => {
      const [a, b] = validity(cl, s.tolTable, s.build);
      const xs = Array.from({ length: 101 }, (_, i) => a + ((b - a) * i) / 100);
      return { label: className(cl, s.tolTable, s.build), x: xs, y: xs.map((t) => tolerance(cl, t)), width: cl === s.tolClass ? 2.4 : 1.2, color: ['#2f7d4f', '#1f4e5f', '#c47b17', '#6b5b95'][j], dash: cl === s.tolClass ? undefined : [4, 3] };
    }),
    vlines: [{ value: s.temp, label: fmtC(s.temp), color: '#9a8f7a' }],
    markers: [{ x: s.temp, y: tolerance(s.tolClass, s.temp), label: `±${tolerance(s.tolClass, s.temp).toFixed(2)} K`, color: '#c47b17' }],
  };
  const errGraph: GraphSpec = {
    id: 'errors',
    title: 'Error budget vs temperature',
    subtitle: `${s.wires}-wire, ${s.excite === 'current' ? `I = ${si(s.iExc, 'A', 3)}` : `V_S = ${si(s.vs, 'V', 3)}, R_ref = ${si(s.rRef, 'Ω', 3)}`}, δ = ${si(s.delta, 'W/K', 3)}`,
    x: { label: 'Temperature', unit: '°C' },
    y: [{ id: 'e', label: 'Error', unit: 'K', includeZero: true }],
    series: [
      { label: `Tolerance ${s.tolClass}`, x: ts, y: ts.map((t) => tolerance(s.tolClass, t)), width: 1.4, color: '#1f4e5f', dash: [5, 3] },
      { label: 'Leads (uncorrected)', x: ts, y: ts.map((t) => leadResidual(c) / dRdT(t, s.r0, k)), width: 1.4, color: '#6b5b95', dash: [2, 2] },
      { label: 'Self-heating', x: ts, y: ts.map((t) => { const r = rOfT(t, s.r0, k); const i = current(r, c); return (i * i * r) / s.delta; }), width: 1.4, color: '#8b1e1e', dash: [6, 2] },
      { label: 'Worst case', x: ts, y: ts.map((t) => { const r = rOfT(t, s.r0, k); const i = current(r, c); return tolerance(s.tolClass, t) + leadResidual(c) / dRdT(t, s.r0, k) + (i * i * r) / s.delta; }), width: 2.2, color: '#c47b17' },
    ],
    vlines: [{ value: s.temp, label: fmtC(s.temp), color: '#9a8f7a' }],
  };
  return [rGraph, tolGraph, errGraph];
}

export const def: CalcDef<RtdState> = {
  id: ID,
  version: '0.1.1',
  method: 'IEC 60751:2022 §4.2 Callendar–Van Dusen R(t) (A = 3.9083e-3, B = −5.775e-7, C = −4.183e-12, or calibrated coefficients); exact quadratic inverse above 0 °C, Newton–bisection below; tolerance classes and validity ranges from IEC 60751:2022 Tables 1–2; 2/3/4-wire lead residual; self-heating ΔT = I²R/δ (TI SBAA275A eq. 14) checked against the IEC 60751 §5.3 25 % rule.',
  fields,
  defaults,
  sync,
  solve: {
    default: 'r',
    analysis: 'r',
    options: [
      { key: 'r', label: 'R and V_m at a temperature T' },
      { key: 'temp', label: 'Temperature from a resistance R_T' },
      { key: 'tempFromV', label: 'Temperature (and R_T) from a measured voltage V_m' },
    ],
  },
  compute,
  examples: [
    { id: 'pt100-100c', label: 'Pt100 class B film, 3-wire, 1 mA at 100 °C', state: defaults() },
    { id: 'pt100-lookup', label: 'Pt100 lookup: temperature at 150.00 Ω', state: { ...defaults(), solveFor: 'temp', r: 150, rUnit: 'Ω' } },
    { id: 'cryo', label: 'Below 0 °C: Pt100 wire-wound class A, 4-wire at −150 °C', state: { ...defaults(), build: 'wire', tolClass: 'A', wires: '4', temp: -150, tLo: -200, tHi: 0 } },
    { id: 'pt1000-divider', label: 'Pt1000, 2-wire in a 3.3 V divider with 4.7 kΩ: T from a 0.62 V reading', state: { ...defaults(), solveFor: 'tempFromV', element: 'pt1000', r0: 1000, r0Unit: 'kΩ', wires: '2', excite: 'divider', vs: 3.3, rRef: 4.7e3, rRefUnit: 'kΩ', rLead: 0.2, vMeas: 0.62, tolClass: 'B', tLo: -50, tHi: 150 } },
    { id: 'self-heat', label: 'Edge case: class A at 5 mA in still air, 2-wire', state: { ...defaults(), tolClass: 'A', wires: '2', iExc: 5e-3, delta: 1e-3, temp: 50, rLead: 1 } },
  ],
};
