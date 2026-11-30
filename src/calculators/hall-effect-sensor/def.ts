/** Hall-effect sensor — calculator definition (inputs, solve-for, report). DOM-free. */

import type { CalcDef, CalcReport, GraphSpec, ResultItem } from '@/core/calc/types';
import { InputError, emptyReport, errorReport, failReport, type ErrorDetailItem } from '@/core/calc/types';
import type { FieldSpec } from '@/core/form/form';
import { si } from '@/core/units';
import { U_LEN, withDefault } from '@/core/unitsets';
import { type Magnet, adcCode, bAxis, brAt, gapFor, linearOut, plateSens } from './model';

export const ID = 'sensor/hall-effect-sensor';

export type Solve = 'vout' | 'gapB' | 'gapV';
export type Kind = 'linear' | 'element' | 'switch';
export type ShapeOpt = 'cyl' | 'block' | 'none';

export interface HallState {
  solveFor: Solve;
  shape: ShapeOpt;
  grade: string;
  /** Remanence at 20 °C, T */
  br: number;
  brUnit: string;
  /** Reversible temperature coefficient of B_r, %/°C */
  alpha: number;
  /** Cylinder diameter, m */
  dia: number;
  diaUnit: string;
  /** Block width, m */
  wa: number;
  waUnit: string;
  /** Block depth, m */
  depthB: number;
  depthBUnit: string;
  /** Length along the magnetisation, m */
  len: number;
  lenUnit: string;
  pole: 'S' | 'N';
  /** Air gap: magnet face to package face, m */
  gap: number;
  gapUnit: string;
  /** Hall element below the package face, m */
  elem: number;
  elemUnit: string;
  /** Field at the Hall element, T (signed: + = south pole towards the marked face) */
  b: number;
  bUnit: string;
  /** Temperature of magnet and sensor, °C */
  temp: number;
  kind: Kind;
  /** Linear-IC preset */
  part: string;
  /** Switch preset */
  sw: string;
  vcc: number;
  ratio: boolean;
  /** Supply the sensitivity and quiescent voltage are specified at, V */
  vnom: number;
  /** Sensitivity at V_nom and 25 °C, V/T */
  sens: number;
  sensUnit: string;
  /** Sensitivity temperature coefficient, %/°C */
  stc: number;
  /** Quiescent output at V_nom (B = 0), V */
  vq: number;
  /** Linear output range */
  vl: number;
  vh: number;
  /** Hall plate: control current A, thickness m, carrier density 1/m³, amplifier gain */
  ictl: number;
  ictlUnit: string;
  tplate: number;
  tplateUnit: string;
  ncar: number;
  gain: number;
  /** Switch operate / release points, T */
  bop: number;
  bopUnit: string;
  brp: number;
  brpUnit: string;
  /** Data-sheet worst case: maximum operate point, minimum release point (T) */
  bopMax: number;
  bopMaxUnit: string;
  brpMin: number;
  brpMinUnit: string;
  vout: number;
  bits: number;
  vref: number;
  /** Input-referred noise density, T/√Hz */
  nd: number;
  ndUnit: string;
  /** Noise bandwidth, Hz */
  bw: number;
}

// ── presets ─────────────────────────────────────────────────────────────────────────
/** Magnet grades: B_r (T) and α (%/°C). NdFeB: Eclipse Magnetics NdFeB data sheet (Chinese-standard minimum B_r,
 *  α over 20–100 °C); SmCo and ferrite: MMPA Standard 0100-00 tables IV-1/IV-4 and III-1/III-5 (typical values). */
export const GRADES: Record<string, { label: string; br: number; alpha: number }> = {
  n35: { label: 'NdFeB N35 (1.17 T min)', br: 1.17, alpha: -0.12 },
  n42: { label: 'NdFeB N42 (1.28 T min)', br: 1.28, alpha: -0.12 },
  n52: { label: 'NdFeB N52 (1.43 T min)', br: 1.43, alpha: -0.12 },
  smco5: { label: 'SmCo₅ 18/30 (0.87 T)', br: 0.87, alpha: -0.04 },
  smco17: { label: 'Sm₂Co₁₇ 26/26 (1.07 T)', br: 1.07, alpha: -0.035 },
  ferrite: { label: 'Ferrite C8 (0.385 T)', br: 0.385, alpha: -0.2 },
};

interface LinPart { label: string; sens: number; vq: number; vl: number; vh: number; vnom: number; ratio: boolean; stc: number; nd: number; bw: number; elem?: number }
/** Linear Hall ICs, typical values from the data sheets (TI SBAS640C, SLIS153D; Allegro A1324/5/6). */
export const LINEAR: Record<string, LinPart> = {
  'drv5055a1-5': { label: 'DRV5055A1, 5 V (100 mV/mT)', sens: 100, vq: 2.5, vl: 0.2, vh: 4.8, vnom: 5, ratio: true, stc: 0.12, nd: 130e-9, bw: 20e3 },
  'drv5055a2-5': { label: 'DRV5055A2, 5 V (50 mV/mT)', sens: 50, vq: 2.5, vl: 0.2, vh: 4.8, vnom: 5, ratio: true, stc: 0.12, nd: 130e-9, bw: 20e3 },
  'drv5055a3-5': { label: 'DRV5055A3, 5 V (25 mV/mT)', sens: 25, vq: 2.5, vl: 0.2, vh: 4.8, vnom: 5, ratio: true, stc: 0.12, nd: 130e-9, bw: 20e3 },
  'drv5055a4-5': { label: 'DRV5055A4, 5 V (12.5 mV/mT)', sens: 12.5, vq: 2.5, vl: 0.2, vh: 4.8, vnom: 5, ratio: true, stc: 0.12, nd: 130e-9, bw: 20e3 },
  'drv5055a3-3': { label: 'DRV5055A3, 3.3 V (15 mV/mT)', sens: 15, vq: 1.65, vl: 0.2, vh: 3.1, vnom: 3.3, ratio: true, stc: 0.12, nd: 215e-9, bw: 20e3 },
  'drv5055z3-5': { label: 'DRV5055Z3, 5 V (no tempco)', sens: 25, vq: 2.5, vl: 0.2, vh: 4.8, vnom: 5, ratio: true, stc: 0, nd: 130e-9, bw: 20e3 },
  // DRV5053: fixed 1 V offset, not ratiometric; noise density from 0.49 mT p-p over 20 kHz (÷ 6.6 ÷ √20 kHz)
  'drv5053va': { label: 'DRV5053VA, 3.3 V (−90 mV/mT)', sens: -90, vq: 1.02, vl: 0.2, vh: 1.8, vnom: 3.3, ratio: false, stc: 0, nd: 525e-9, bw: 20e3 },
  'drv5053ea': { label: 'DRV5053EA, 3.3 V (+45 mV/mT)', sens: 45, vq: 1.02, vl: 0.2, vh: 1.8, vnom: 3.3, ratio: false, stc: 0, nd: 525e-9, bw: 20e3 },
  a1324: { label: 'A1324LLH, 5 V (5 mV/G)', sens: 50, vq: 2.5, vl: 0.3, vh: 4.7, vnom: 5, ratio: true, stc: 0, nd: 130e-9, bw: 17e3, elem: 0.28e-3 },
  a1325: { label: 'A1325LLH, 5 V (3.125 mV/G)', sens: 31.25, vq: 2.5, vl: 0.3, vh: 4.7, vnom: 5, ratio: true, stc: 0, nd: 130e-9, bw: 17e3, elem: 0.28e-3 },
  a1326: { label: 'A1326LLH, 5 V (2.5 mV/G)', sens: 25, vq: 2.5, vl: 0.3, vh: 4.7, vnom: 5, ratio: true, stc: 0, nd: 130e-9, bw: 17e3, elem: 0.28e-3 },
};
/** Hall switches, typical B_OP / B_RP (TI DRV5023 data sheet SLIS151G). */
/** Typical B_OP / B_RP and the data-sheet max B_OP / min B_RP (SLIS151G §6.7). */
export const SWITCHES: Record<string, { label: string; bop: number; brp: number; bopMax: number; brpMin: number }> = {
  'drv5023fa': { label: 'DRV5023FA (3.5 / 2 mT)', bop: 3.5e-3, brp: 2e-3, bopMax: 6.8e-3, brpMin: 0.5e-3 },
  'drv5023aj': { label: 'DRV5023AJ (6.9 / 3.2 mT)', bop: 6.9e-3, brp: 3.2e-3, bopMax: 12e-3, brpMin: 1e-3 },
  'drv5023bi': { label: 'DRV5023BI (14.5 / 6 mT)', bop: 14.5e-3, brp: 6e-3, bopMax: 24e-3, brpMin: 3e-3 },
};

// ── units ──────────────────────────────────────────────────────────────────────────
export const U_B: Record<string, number> = { mT: 1e-3, G: 1e-4, 'µT': 1e-6, T: 1 };
const U_BR: Record<string, number> = { T: 1, kG: 0.1, mT: 1e-3 };
/** Sensitivity: 1 mV/mT = 1 V/T; 1 mV/G = 10 V/T */
export const U_SENS: Record<string, number> = { 'mV/mT': 1, 'mV/G': 10, 'V/T': 1 };
const U_ND: Record<string, number> = { 'nT/√Hz': 1e-9, 'µT/√Hz': 1e-6, 'mG/√Hz': 1e-7 };
const U_MM = withDefault(U_LEN, 'mm');
const U_SMALL: Record<string, number> = { mm: 1e-3, 'µm': 1e-6, mil: 25.4e-6, in: 0.0254 };
const U_I: Record<string, number> = { mA: 1e-3, 'µA': 1e-6, A: 1 };

export const defaults = (): HallState => ({
  solveFor: 'vout',
  shape: 'cyl',
  grade: 'n42',
  br: 1.28,
  brUnit: 'T',
  alpha: -0.12,
  dia: 6e-3,
  diaUnit: 'mm',
  wa: 6e-3,
  waUnit: 'mm',
  depthB: 6e-3,
  depthBUnit: 'mm',
  len: 3e-3,
  lenUnit: 'mm',
  pole: 'S',
  gap: 5e-3,
  gapUnit: 'mm',
  elem: 0.5e-3,
  elemUnit: 'mm',
  b: 0.04141,
  bUnit: 'mT',
  temp: 25,
  kind: 'linear',
  part: 'drv5055a3-5',
  sw: 'drv5023aj',
  vcc: 5,
  ratio: true,
  vnom: 5,
  sens: 25,
  sensUnit: 'mV/mT',
  stc: 0.12,
  vq: 2.5,
  vl: 0.2,
  vh: 4.8,
  ictl: 1e-3,
  ictlUnit: 'mA',
  tplate: 10e-6,
  tplateUnit: 'µm',
  ncar: 1e22,
  gain: 1000,
  bop: 6.9e-3,
  bopUnit: 'mT',
  brp: 3.2e-3,
  brpUnit: 'mT',
  bopMax: 12e-3,
  bopMaxUnit: 'mT',
  brpMin: 1e-3,
  brpMinUnit: 'mT',
  vout: 3.535,
  bits: 12,
  vref: 5,
  nd: 130e-9,
  ndUnit: 'nT/√Hz',
  bw: 1e3,
});

const isMag = (r: any) => r.shape !== 'none';
const isLin = (r: any) => r.kind !== 'switch';
const solvedIn = (...k: Solve[]) => (_s: any, r: any) => k.includes(r.solveFor);
const setCustom = (_v: unknown, s: any) => (s.part = 'custom');

const fields: FieldSpec[] = [
  {
    kind: 'section',
    title: 'Magnet',
    fields: [
      {
        kind: 'select', key: 'shape', label: 'Field source',
        options: [{ value: 'cyl', label: 'Cylinder magnet (axial)' }, { value: 'block', label: 'Block magnet' }, { value: 'none', label: 'Field given directly' }],
        apply: (_v, s) => (s.solveFor = 'vout'),
        help: 'A permanent magnet magnetised along its length, with the sensor on its axis; or enter the field at the sensor directly (from a current, a coil or a measurement).',
      },
      {
        kind: 'select', key: 'grade', label: 'Grade', visible: (_s, r) => isMag(r),
        options: [...Object.entries(GRADES).map(([value, g]) => ({ value, label: g.label })), { value: 'custom', label: 'Custom' }],
        apply: (v, s) => {
          const g = GRADES[v as string];
          if (g) {
            s.br = g.br;
            s.alpha = g.alpha;
          }
        },
        help: 'Fills the remanence B_r and its temperature coefficient. NdFeB values are the guaranteed minimum (typical parts are 1–3 % stronger); SmCo and ferrite are typical values.',
      },
      { kind: 'number', key: 'br', symbol: 'B_r', label: 'Remanence', units: U_BR, unitKey: 'brUnit', min: 0.01, max: 2, visible: (_s, r) => isMag(r), limitNote: 'No permanent magnet material has a remanence above about 1.5 T (the best NdFeB grades); ferrites are about 0.4 T.', help: 'Residual flux density B_r at 20 °C from the magnet data sheet (1 kG = 0.1 T).' },
      { kind: 'number', key: 'alpha', symbol: 'α_Br', label: 'B_r tempco', suffix: '%/°C', min: -1, max: 0.1, visible: (_s, r) => isMag(r), help: 'Reversible change of B_r per °C: about −0.12 %/°C for NdFeB, −0.035 %/°C for Sm₂Co₁₇, −0.2 %/°C for ferrite.' },
      { kind: 'number', key: 'dia', symbol: 'D', label: 'Diameter', units: U_MM, unitKey: 'diaUnit', min: 1e-5, max: 1, visible: (_s, r) => r.shape === 'cyl', help: 'Diameter of the cylinder (disc or rod) magnet.' },
      { kind: 'number', key: 'wa', symbol: 'a', label: 'Width', units: U_MM, unitKey: 'waUnit', min: 1e-5, max: 1, visible: (_s, r) => r.shape === 'block', help: 'One side of the block face that points at the sensor.' },
      { kind: 'number', key: 'depthB', symbol: 'b', label: 'Depth', units: U_MM, unitKey: 'depthBUnit', min: 1e-5, max: 1, visible: (_s, r) => r.shape === 'block', help: 'The other side of the face that points at the sensor.' },
      { kind: 'number', key: 'len', symbol: 'L', label: 'Length (N–S)', units: U_MM, unitKey: 'lenUnit', min: 1e-5, max: 1, visible: (_s, r) => isMag(r), help: 'Length along the magnetisation, from the north to the south face (the "A" dimension in catalogues: D10 × 2 mm A is 2 mm long).' },
      {
        kind: 'select', key: 'pole', label: 'Pole facing sensor', visible: (_s, r) => isMag(r),
        options: [{ value: 'S', label: 'South (B positive)' }, { value: 'N', label: 'North (B negative)' }],
        help: 'Data sheets count B positive when a south pole faces the marked side of the package.',
      },
    ],
  },
  {
    kind: 'section',
    title: 'Position',
    fields: [
      {
        kind: 'number', key: 'gap', symbol: 'g', label: 'Air gap', units: U_MM, unitKey: 'gapUnit', min: 0, max: 1, visible: (_s, r) => isMag(r),
        solvable: true, solvedWhen: solvedIn('gapB', 'gapV'), onSolve: (_s, r) => (r.solveFor = r.kind === 'switch' || !(r.vout > r.vl && r.vout < r.vh) ? 'gapB' : 'gapV'), onUnsolve: (_s, r) => (r.solveFor = 'vout'),
        help: 'Distance from the magnet face to the face of the sensor package. Click ◎ to find the gap for a target field or output.',
      },
      { kind: 'number', key: 'elem', symbol: 'e', label: 'Element depth', units: U_SMALL, unitKey: 'elemUnit', min: 0, max: 0.01, visible: (_s, r) => isMag(r), help: 'How far the Hall element sits below the package face ("active area depth" in the package drawing): 0.28 mm for Allegro’s LH (SOT-23W), 0.5 mm for its UA (TO-92). The field is evaluated at gap + depth.' },
      {
        kind: 'number', key: 'b', symbol: 'B', label: 'Field at element', units: U_B, unitKey: 'bUnit', min: -10, max: 10,
        solvable: true,
        solvedWhen: (_s, r) => (isMag(r) ? r.solveFor !== 'gapB' : r.solveFor === 'gapV'),
        onSolve: (_s, r) => (r.solveFor = isMag(r) ? 'vout' : 'gapV'),
        onUnsolve: (_s, r) => (r.solveFor = isMag(r) ? 'gapB' : 'vout'),
        help: 'Flux density perpendicular to the package at the Hall element; positive for a south pole. Computed from the magnet, or a target when solving for the gap.',
      },
      { kind: 'number', key: 'temp', symbol: 'T', label: 'Temperature', suffix: '°C', min: -273, max: 400, limitNote: 'Below −273 °C is below absolute zero, and above 400 °C every magnet grade listed here has lost its magnetisation.', help: 'Temperature of the magnet and the sensor. B_r follows its tempco from 20 °C; the sensitivity follows the sensor’s tempco from 25 °C.' },
    ],
  },
  {
    kind: 'section',
    title: 'Sensor',
    fields: [
      {
        kind: 'select', key: 'kind', label: 'Sensor type',
        options: [{ value: 'linear', label: 'Linear Hall IC' }, { value: 'element', label: 'Hall plate + amplifier' }, { value: 'switch', label: 'Hall switch' }],
        apply: (v, s) => {
          s.solveFor = 'vout';
          if (v === 'linear') Object.assign(s, partState('drv5055a3-5'));
          if (v === 'element') Object.assign(s, { part: 'custom', vcc: 5, vq: 2.5, vl: 0.1, vh: 4.9, vnom: 5, ratio: false });
          if (v === 'switch') Object.assign(s, { sw: 'drv5023aj', bop: SWITCHES.drv5023aj.bop, brp: SWITCHES.drv5023aj.brp, bopMax: SWITCHES.drv5023aj.bopMax, brpMin: SWITCHES.drv5023aj.brpMin });
        },
        help: 'A linear IC gives an output voltage proportional to B; a bare Hall plate needs a bias current and an amplifier; a switch turns on at the operate point and off at the release point.',
      },
      {
        kind: 'select', key: 'part', label: 'Part', visible: (_s, r) => r.kind === 'linear',
        options: [...Object.entries(LINEAR).map(([value, p]) => ({ value, label: p.label })), { value: 'custom', label: 'Custom' }],
        apply: (v, s) => Object.assign(s, partState(v as string)),
        help: 'Fills the data-sheet typical values. Check the element depth against the package drawing.',
      },
      {
        kind: 'select', key: 'sw', label: 'Part', visible: (_s, r) => r.kind === 'switch',
        options: [...Object.entries(SWITCHES).map(([value, p]) => ({ value, label: p.label })), { value: 'custom', label: 'Custom' }],
        apply: (v, s) => {
          const p = SWITCHES[v as string];
          if (p) Object.assign(s, { bop: p.bop, brp: p.brp, bopMax: p.bopMax, brpMin: p.brpMin });
        },
        help: 'Typical and worst-case (max operate, min release) points from the data sheet.',
      },
      { kind: 'number', key: 'vcc', symbol: 'V_CC', label: 'Supply', unit: 'V', min: 0.5, max: 40, visible: (_s, r) => isLin(r), help: 'Supply voltage. A ratiometric sensor scales its quiescent voltage and sensitivity with V_CC.' },
      { kind: 'toggle', key: 'ratio', label: 'Ratiometric', visible: (_s, r) => r.kind === 'linear', apply: setCustom, help: 'On for sensors whose offset and sensitivity scale with the supply (DRV5055, A1324). Feed the ADC reference from the same supply and supply drift cancels.' },
      { kind: 'number', key: 'vnom', symbol: 'V_nom', label: 'Specified at', unit: 'V', min: 0.5, max: 40, visible: (_s, r) => r.kind === 'linear' && r.ratio, help: 'Supply at which the data sheet gives the sensitivity and quiescent voltage.' },
      { kind: 'number', key: 'sens', symbol: 'S', label: 'Sensitivity', units: U_SENS, unitKey: 'sensUnit', unitFamily: 'none', min: -1e4, max: 1e4, visible: (_s, r) => r.kind === 'linear', help: 'Output change per unit field at V_nom and 25 °C (1 mV/G = 10 mV/mT). Negative for parts whose output falls with a south pole (DRV5053 OA–VA).' },
      { kind: 'number', key: 'stc', symbol: 'STC', label: 'Sensitivity tempco', suffix: '%/°C', min: -2, max: 2, visible: (_s, r) => r.kind === 'linear', help: 'Change of sensitivity per °C from 25 °C. DRV5055A parts rise by +0.12 %/°C to cancel the fall of an NdFeB magnet’s B_r.' },
      { kind: 'number', key: 'ictl', symbol: 'I', label: 'Control current', units: U_I, unitKey: 'ictlUnit', min: 1e-7, max: 1, visible: (_s, r) => r.kind === 'element', help: 'Bias current through the Hall plate (1–10 mA for discrete InSb/GaAs elements, less for silicon plates).' },
      { kind: 'number', key: 'tplate', symbol: 't', label: 'Plate thickness', units: U_SMALL, unitKey: 'tplateUnit', min: 1e-8, max: 0.01, visible: (_s, r) => r.kind === 'element', help: 'Thickness of the conducting layer of the plate (the active layer of a thin-film element).' },
      { kind: 'number', key: 'ncar', symbol: 'n', label: 'Carrier density', suffix: '1/m³', min: 1e18, max: 1e30, visible: (_s, r) => r.kind === 'element', limitNote: 'Semiconductor Hall plates have 10²⁰–10²⁴ carriers per m³; metals about 10²⁹, which gives a Hall voltage too small to use.', help: 'Free carriers per m³ in the plate: about 10²² m⁻³ (10¹⁶ cm⁻³) for an n-type silicon Hall plate; copper has 8.5 × 10²⁸.' },
      { kind: 'number', key: 'gain', symbol: 'G', label: 'Amplifier gain', suffix: 'V/V', min: 1e-3, max: 1e7, visible: (_s, r) => r.kind === 'element', help: 'Gain from the Hall voltage to the output.' },
      { kind: 'number', key: 'vq', symbol: 'V_Q', label: 'Zero-field output', unit: 'V', min: -50, max: 50, visible: (_s, r) => isLin(r), help: 'Output with no field (quiescent voltage): V_CC/2 for ratiometric parts (at V_nom), 1 V for the DRV5053, the amplifier reference for a Hall plate.' },
      { kind: 'number', key: 'vl', symbol: 'V_L', label: 'Linear out, low', unit: 'V', min: -50, max: 50, visible: (_s, r) => isLin(r), help: 'Lowest output of the linear range (data sheet V_L or output saturation low). Below it the output clips.' },
      { kind: 'number', key: 'vh', symbol: 'V_H', label: 'Linear out, high', unit: 'V', min: -50, max: 50, visible: (_s, r) => isLin(r), help: 'Highest output of the linear range (data sheet V_L(max) or saturation high).' },
      { kind: 'number', key: 'bop', symbol: 'B_OP', label: 'Operate point', units: U_B, unitKey: 'bopUnit', min: -1, max: 1, visible: (_s, r) => r.kind === 'switch', help: 'Field at which the output turns on (pulls low on an open-drain switch).' },
      { kind: 'number', key: 'bopMax', symbol: 'B_OP,max', label: 'Operate point, max', units: U_B, unitKey: 'bopMaxUnit', min: -1, max: 1, visible: (_s, r) => r.kind === 'switch', help: 'Data-sheet maximum operate point: every part operates at or below it, so it sets the guaranteed operating distance.' },
      { kind: 'number', key: 'brp', symbol: 'B_RP', label: 'Release point', units: U_B, unitKey: 'brpUnit', min: -1, max: 1, visible: (_s, r) => r.kind === 'switch', help: 'Field at which the output turns off again. Negative for a latch: it releases only on the opposite pole.' },
      { kind: 'number', key: 'brpMin', symbol: 'B_RP,min', label: 'Release point, min', units: U_B, unitKey: 'brpMinUnit', min: -1, max: 1, visible: (_s, r) => r.kind === 'switch', help: 'Data-sheet minimum release point: every part has released below it, so it sets the guaranteed release distance.' },
      {
        kind: 'number', key: 'vout', symbol: 'V_out', label: 'Output voltage', unit: 'V', min: -50, max: 50, visible: (_s, r) => isLin(r),
        solvable: true, solvedWhen: (_s, r) => r.solveFor !== 'gapV', onSolve: (_s, r) => (r.solveFor = 'vout'),
        onUnsolve: (_s, r) => {
          // a clipped output cannot be read back to a field: start the target just inside the linear range
          const vq = r.kind === 'linear' && r.ratio ? (r.vq * r.vcc) / r.vnom : r.vq;
          if (r.vout >= r.vh || r.vout <= r.vl) {
            const lim = r.vout >= r.vh ? r.vh : r.vl;
            if (lim !== vq) r.vout = Number((vq + 0.95 * (lim - vq)).toPrecision(4));
          }
          r.solveFor = 'gapV';
        },
        help: 'Sensor output. Click its ◎ off to enter a target output and solve for the gap (or the field).',
      },
    ],
  },
  {
    kind: 'section',
    title: 'Readout',
    fields: [
      { kind: 'number', key: 'bits', symbol: 'N', label: 'ADC bits', suffix: 'bits', integer: true, min: 1, max: 32, visible: (_s, r) => isLin(r) },
      { kind: 'number', key: 'vref', symbol: 'V_ref', label: 'ADC reference', unit: 'V', min: 1e-3, max: 100, visible: (_s, r) => isLin(r), help: 'Unipolar ADC: 0 V gives code 0, V_ref gives full scale. Use V_CC for a ratiometric sensor.' },
      { kind: 'number', key: 'nd', symbol: 'B_ND', label: 'Noise density', units: U_ND, unitKey: 'ndUnit', min: 0, max: 1e-3, help: 'Input-referred rms noise density of the sensor: 130 nT/√Hz for the DRV5055 at 5 V, 1.3 mG/√Hz (130 nT/√Hz) for the A1324.' },
      { kind: 'number', key: 'bw', symbol: 'BW', label: 'Noise bandwidth', unit: 'Hz', min: 1e-3, max: 1e7, help: 'Equivalent noise bandwidth of the measurement: the brick-wall bandwidth, or 1.57 × f₋₃dB for a single RC filter.' },
    ],
  },
];

/** Values a linear preset fills (the part key itself included). */
function partState(key: string): Partial<HallState> {
  const p = LINEAR[key];
  if (!p) return { part: 'custom' };
  return { part: key, sens: p.sens, vq: p.vq, vl: p.vl, vh: p.vh, vnom: p.vnom, vcc: p.vnom, ratio: p.ratio, stc: p.stc, nd: p.nd, bw: Math.min(p.bw, 1e3), ...(p.elem !== undefined ? { elem: p.elem } : {}) };
}

const fT = (b: number, d = 4) => si(b, 'T', d);
/** Gradient in T/m shown per mm (1 T/m = 1 mT/mm) with an SI prefix and a typographic minus. */
const fGrad = (g: number) => `${g < 0 ? '−' : ''}${si(Math.abs(g) * 1e-3, 'T', 4)}/mm`;
const fV = (v: number, d = 4) => si(v, 'V', d);
const fmm = (m: number, d = 4) => si(m, 'm', d);
const finite = (name: string, v: unknown): number => {
  if (typeof v !== 'number' || !Number.isFinite(v)) throw new InputError(`${name} is not a number.`, [`${name} needs a finite number, such as 5, 2.5m or 0.1.`]);
  return v;
};
const MAG_TXT = 'A magnet’s field falls quickly with distance along its axis. For a cylinder of radius R and length L, at a distance z from its face:';
const MAG_EQ = { eq: 'B = (B_r/2)·[(z+L)/√(R²+(z+L)²) − z/√(R²+z²)]' };
const LIN_TXT = 'A linear Hall sensor outputs its zero-field voltage plus the field times its sensitivity, but only inside its linear output range:';
const LIN_EQ = { eq: 'V_out = V_Q + S × B,   V_L ≤ V_out ≤ V_H' };

export function compute(st: HallState): CalcReport {
  try {
    return run(st);
  } catch (e) {
    return { ...errorReport(ID, e), solveFor: st.solveFor };
  }
}

interface Ctx {
  mag: Magnet | null;
  sign: number;
  /** Effective sensitivity (V/T) and zero-field output at V_CC and T */
  s: number;
  vq: number;
  vl: number;
  vh: number;
}

function run(st: HallState): CalcReport {
  const s: HallState = { ...st };
  if (!['vout', 'gapB', 'gapV'].includes(s.solveFor)) throw new InputError(`Unknown solve-for choice "${String(s.solveFor)}".`, ['Click ◎ beside the gap, the field or the output to choose what to solve for.']);
  const kind: Kind = s.kind === 'element' || s.kind === 'switch' ? s.kind : 'linear';
  const shape: ShapeOpt = s.shape === 'block' || s.shape === 'none' ? s.shape : 'cyl';
  // modes that have no meaning here fall back to the forward analysis
  if (shape === 'none' && s.solveFor === 'gapB') s.solveFor = 'vout';
  if (kind === 'switch' && s.solveFor === 'gapV') s.solveFor = 'vout';
  const temp = finite('Temperature', s.temp);
  const sign = s.pole === 'N' ? -1 : 1;
  let mag: Magnet | null = null;
  if (shape !== 'none') {
    const br20 = finite('Remanence', s.br);
    const alpha = finite('B_r tempco', s.alpha) / 100;
    const dia = shape === 'cyl' ? finite('Diameter', s.dia) : finite('Width', s.wa);
    const depthB = finite('Depth', s.depthB);
    const len = finite('Length', s.len);
    if (!(br20 > 0)) throw new InputError('Remanence must be more than 0.', ['The remanence B_r is the flux density the magnet material keeps after magnetisation: about 1.2–1.45 T for NdFeB, 0.4 T for ferrite. Take it from the magnet data sheet.']);
    if (!(dia > 0) || !(len > 0) || (shape === 'block' && !(depthB > 0))) throw new InputError('Magnet dimensions must be more than 0.', ['A magnet needs a size in every direction. Enter its diameter (or width and depth) and its length along the magnetisation.']);
    const br = brAt(br20, alpha, temp);
    if (!(br > 0))
      throw new InputError(`At ${temp} °C the magnet’s remanence falls to zero with this tempco (${s.alpha} %/°C).`, [
        'The remanence falls linearly with temperature at the rate of its tempco: B_r(T) = B_r,20 × (1 + α(T − 20 °C)).',
        `With ${s.alpha} %/°C the remanence would reach zero at ${(20 - 100 / s.alpha).toFixed(0)} °C. Real magnets drift by −0.02 (Alnico) to −0.2 %/°C (ferrite); check the tempco — it is entered in % per °C.`,
      ]);
    mag = { shape, br, a: dia, b: depthB, len };
  }
  const gapIn = finite('Air gap', s.gap);
  const elem = finite('Element depth', s.elem);
  if (mag && gapIn < 0) throw new InputError('Air gap cannot be negative.', ['The gap is measured from the magnet face to the package face, so 0 means touching. The magnet cannot be inside the package.']);

  // sensor transfer
  let ctx: Ctx = { mag, sign, s: 0, vq: 0, vl: 0, vh: 0 };
  let bop = 0;
  let brp = 0;
  let wc = { bopMax: 0, brpMin: 0 };
  if (kind === 'switch') {
    bop = finite('Operate point', s.bop);
    brp = finite('Release point', s.brp);
    if (!(brp < bop))
      return fail(`The release point (${fT(brp, 3)}) must be below the operate point (${fT(bop, 3)}).`, [
        'A Hall switch turns on when the field rises to its operate point and turns off when it falls back to the lower release point. The difference is the hysteresis that stops the output chattering at the threshold.',
        'Enter the release point below the operate point (both from the data sheet).',
      ], s);
    if (bop <= 0) return fail(`The operate point (${fT(bop, 3)}) must be more than 0.`, ['This page models switches that operate on a south pole (positive field), as nearly all unipolar switches and latches do. For a north-pole switch, enter the magnitudes and turn the magnet around.'], s);
    const bopMax = finite('Operate point, max', s.bopMax);
    const brpMin = finite('Release point, min', s.brpMin);
    if (bopMax < bop || brpMin > brp)
      return fail(bopMax < bop ? `The maximum operate point (${fT(bopMax, 3)}) is below the typical one (${fT(bop, 3)}).` : `The minimum release point (${fT(brpMin, 3)}) is above the typical one (${fT(brp, 3)}).`, [
        'Data sheets give each switching point as minimum, typical and maximum over the parts and the temperature range. The worst case for operating is the largest operate point; for releasing, the smallest release point.',
        'Enter the maximum operate point at or above the typical value, and the minimum release point at or below it.',
      ], s);
    wc = { bopMax, brpMin };
  } else {
    const vcc = finite('Supply', s.vcc);
    const vl = finite('Linear out, low', s.vl);
    const vh = finite('Linear out, high', s.vh);
    const vq0 = finite('Zero-field output', s.vq);
    if (!(vh > vl))
      return fail(`The linear output range is empty: its low end (${fV(vl, 3)}) is not below its high end (${fV(vh, 3)}).`, [
        'The output can only follow the field between the low and high ends of its linear range, which lie just inside the supply rails (0.2 V and V_CC − 0.2 V for the DRV5055).',
        'Enter the low end below the high end, as the data sheet gives them.',
      ], s);
    if (kind === 'linear') {
      const vnom = finite('Specified at', s.vnom);
      const k = s.ratio ? vcc / vnom : 1;
      const sens = finite('Sensitivity', s.sens);
      if (sens === 0) throw new InputError('Sensitivity cannot be 0.', [LIN_TXT, LIN_EQ, 'With no sensitivity the output would not respond to the field. Take the sensitivity from the data sheet (mV/mT or mV/G).']);
      ctx = { ...ctx, s: sens * k * (1 + (finite('Sensitivity tempco', s.stc) / 100) * (temp - 25)), vq: vq0 * k, vl, vh };
      if (ctx.s === 0 || Math.sign(ctx.s) !== Math.sign(sens))
        throw new InputError(`At ${temp} °C the sensitivity tempco (${s.stc} %/°C) would take the sensitivity through zero.`, ['The sensitivity changes linearly with temperature at the rate of its tempco: S(T) = S × (1 + STC × (T − 25 °C)).', `With ${s.stc} %/°C it would reach zero at ${(25 - 100 / s.stc).toFixed(0)} °C. Data-sheet tempcos are within about ±0.2 %/°C (0.12 %/°C for the DRV5055A); check the tempco — it is entered in % per °C.`]);
    } else {
      ctx = { ...ctx, s: plateSens(finite('Control current', s.ictl), finite('Carrier density', s.ncar), finite('Plate thickness', s.tplate), finite('Amplifier gain', s.gain)), vq: vq0, vl, vh };
    }
  }

  // ── solve
  let b = 0;
  let gap = gapIn;
  const zEl = (g: number) => g + elem;
  if (s.solveFor === 'vout') {
    if (mag) b = sign * bAxis(mag, zEl(gap));
    else b = finite('Field at element', s.b);
  } else {
    let target: number;
    if (s.solveFor === 'gapB') target = finite('Field at element', s.b);
    else {
      const vout = finite('Output voltage', s.vout);
      if (!(vout > ctx.vl && vout < ctx.vh))
        return fail(`The target output (${fV(vout)}) is outside the linear output range (${fV(ctx.vl, 3)} to ${fV(ctx.vh, 3)}).`, [
          LIN_TXT,
          LIN_EQ,
          vout <= ctx.vl || vout >= ctx.vh
            ? 'At the ends of the range the output clips: every field beyond that point gives the same voltage, so a reading there cannot tell how strong the field is.'
            : '',
          `Choose a target inside the range, or a sensor with a lower sensitivity so the field fits (here ${fT((ctx.vh - ctx.vq) / ctx.s, 3)} to ${fT((ctx.vl - ctx.vq) / ctx.s, 3)} is linear).`,
        ].filter(Boolean) as ErrorDetailItem[], s);
      target = (vout - ctx.vq) / ctx.s;
    }
    if (!mag) b = target;
    else {
      const bmag = target * sign;
      if (target === 0)
        return fail(
          s.solveFor === 'gapB' ? 'A zero field is only reached infinitely far from the magnet.' : `The target output (${fV(s.vout)}) is the zero-field output: that needs an infinitely large gap.`,
          [MAG_TXT, MAG_EQ, 'The field falls towards zero as the gap grows but never reaches it. Choose a target with some field: an output a little away from the zero-field level.'],
          s,
        );
      if (!(bmag > 0))
        return fail(
          s.solveFor === 'gapB'
            ? `The target field (${fT(target, 3)}) has the wrong sign for the ${sign > 0 ? 'south' : 'north'} pole facing the sensor.`
            : `The target output (${fV(s.vout)}) needs a field of ${fT(target, 3)}, the wrong sign for the ${sign > 0 ? 'south' : 'north'} pole facing the sensor.`,
          [
            'On its axis a magnet’s field always points the same way: positive (by the data-sheet convention) when the south pole faces the marked side of the sensor, negative for the north pole. It never changes sign as the gap changes.',
            'Turn the magnet round (change the facing pole) or choose a target on the other side of the zero-field output.',
          ],
          s,
        );
      const bFace = bAxis(mag, zEl(0));
      if (bmag > bFace)
        return fail(`The target field (${fT(target, 3)}) is stronger than the field with the magnet touching the package (${fT(sign * bFace, 3)}).`, [
          MAG_TXT,
          MAG_EQ,
          `The strongest field the element sees is with zero gap, ${fmm(elem, 3)} below the package face. Use a stronger grade, a larger magnet, a part with the element nearer the surface, or a lower target.`,
        ], s);
      const z = gapFor(mag, bmag, 1 + elem);
      if (z === null)
        return fail(`The target field (${fT(target, 3)}) is so weak it is only reached more than 1 m from the magnet.`, [MAG_TXT, MAG_EQ, 'Choose a stronger target field, or a smaller magnet: at that distance stray fields (the earth’s field is about 50 µT) swamp the magnet.'], s);
      gap = Math.max(0, z - elem);
      b = target;
    }
  }
  s.gap = gap;
  s.b = b;

  const report: CalcReport = { ...emptyReport(ID), solveFor: s.solveFor };
  const { warnings, notes } = report;
  const item = (key: string, label: string, value: number | string | null, unit: string, display: string, extra: Partial<ResultItem> = {}): ResultItem => ({ key, label, value, unit, display, ...extra });
  const nd = finite('Noise density', s.nd);
  const bw = finite('Noise bandwidth', s.bw);
  const bRms = nd * Math.sqrt(bw);
  // field gradient on the axis (numerical, centred) → position resolution
  const grad = mag ? (bAxis(mag, zEl(gap) + 1e-6) - bAxis(mag, Math.max(0, zEl(gap) - 1e-6))) / (zEl(gap) + 1e-6 - Math.max(0, zEl(gap) - 1e-6)) : 0;
  const dz = mag && grad !== 0 ? bRms / Math.abs(grad) : null;
  const bFace = mag ? sign * bAxis(mag, zEl(0)) : null;
  const res: ResultItem[] = [];
  const gapCard = mag ? item('gap', 'Air gap', gap, 'm', fmm(gap), { symbol: 'g', note: `element at ${fmm(zEl(gap), 3)} from the magnet` }) : null;
  const bCard = item('b', 'Field at element', b, 'T', fT(b), { symbol: 'B', note: `${(b * 1e4).toPrecision(4)} G` });

  if (kind === 'switch') {
    const zOp = mag ? gapFor(mag, bop * sign, 1 + elem) : null;
    const zRp = mag && brp * sign > 0 ? gapFor(mag, brp * sign, 1 + elem) : null;
    const opGap = zOp !== null ? zOp - elem : null;
    const rpGap = zRp !== null ? zRp - elem : null;
    const state = b >= bop ? 'on' : b <= brp ? 'off' : 'hold';
    const stTxt = state === 'on' ? 'On (operated)' : state === 'off' ? 'Off (released)' : 'Unchanged (in hysteresis)';
    const solved = s.solveFor === 'gapB' ? gapCard! : bCard;
    // with the field given directly nothing is solved: the field is the input and the switch state a
    // result, so the mode-switch harness's "no visible unknown" flag is expected here (see NOTES)
    res.push({ ...solved, primary: true });
    if (s.solveFor === 'gapB') res.push({ ...bCard, primary: true });
    else if (gapCard) res.push({ ...gapCard, primary: true });
    const wcState = b >= wc.bopMax ? 'on' : b <= wc.brpMin ? 'off' : 'unsure';
    res.push(item('state', 'Output state (typical)', state, '', stTxt, { primary: true, tone: state === 'on' ? 'pass' : '' }));
    if (!mag)
      res.push(item('stateWc', 'Every part (worst case)', wcState, '', wcState === 'on' ? 'On' : wcState === 'off' ? 'Off' : 'Not guaranteed', { primary: true, note: `on above B_OP,max ${fT(wc.bopMax, 3)}, off below B_RP,min ${fT(wc.brpMin, 3)}`, tone: wcState === 'unsure' ? 'warn' : '' }));
    if (mag) {
      const dist = (target: number) => {
        const z = target * sign > 0 ? gapFor(mag, target * sign, 1 + elem) : null;
        return z !== null ? z - elem : null;
      };
      const opWc = dist(wc.bopMax);
      const rpWc = dist(wc.brpMin);
      const never = sign < 0 ? 'never (north pole)' : 'never';
      // guaranteed distances (data-sheet max B_OP / min B_RP) are the primary cards; typical ones are grouped
      res.push(item('opGapWc', 'Operates within (guaranteed)', opWc, 'm', opWc === null ? never : opWc < 0 ? 'never (even touching)' : fmm(opWc), { primary: true, note: `B = B_OP,max ${fT(wc.bopMax, 3)}`, tone: opWc === null || opWc < 0 ? 'fail' : '' }));
      res.push(item('rpGapWc', 'Releases beyond (guaranteed)', rpWc, 'm', rpWc === null ? (wc.brpMin <= 0 ? 'needs the opposite pole' : never) : rpWc < 0 ? 'always released' : fmm(rpWc), { primary: true, note: `B = B_RP,min ${fT(wc.brpMin, 3)}` }));
      res.push(item('opGap', 'Operates within (typical)', opGap, 'm', opGap === null ? never : opGap < 0 ? 'never (even touching)' : fmm(opGap), { group: 'Switching', note: `B = B_OP ${fT(bop, 3)}` }));
      res.push(item('rpGap', 'Releases beyond (typical)', rpGap, 'm', rpGap === null ? (brp <= 0 ? 'needs the opposite pole' : never) : rpGap < 0 ? 'always released' : fmm(rpGap), { group: 'Switching', note: `B = B_RP ${fT(brp, 3)}` }));
      if (opGap !== null && rpGap !== null && opGap >= 0) res.push(item('hysGap', 'Hysteresis (distance, typ.)', rpGap - opGap, 'm', fmm(rpGap - opGap), { group: 'Switching' }));
      if (opWc !== null && opWc >= 0 && !(s.gap < opWc) && state === 'on') warnings.push(`At ${fmm(s.gap, 3)} a typical part operates, but one at the data-sheet maximum operate point (${fT(wc.bopMax, 3)}) needs the gap below ${fmm(opWc, 3)}. Design to the guaranteed distance.`);
    }
    res.push(item('bhys', 'Hysteresis (field)', bop - brp, 'T', fT(bop - brp, 3), { group: 'Switching', symbol: 'B_hys' }));
    if (state === 'hold') warnings.push(`The field (${fT(b, 3)}) lies between the release and operate points: the output keeps whatever state it had. At power-up it may come up either way.`);
    if (mag && (opGap === null || opGap < 0)) warnings.push(`This magnet never reaches the operate point (${fT(bop, 3)}) at the element${sign < 0 ? ': the north pole faces the sensor' : `, even touching the package (${fT(bFace!, 3)})`}. Use a stronger or larger magnet, turn it round, or a more sensitive switch.`);
    if (mag && brp <= 0) notes.push('B_RP is negative (a latch): it only releases when the opposite pole comes near, so moving this magnet away leaves it on.');
  } else {
    const out = linearOut(ctx.vq, ctx.s, b, ctx.vl, ctx.vh);
    s.vout = s.solveFor === 'gapV' ? finite('Output voltage', st.vout) : out.v;
    const vref = finite('ADC reference', s.vref);
    const bits = Math.round(finite('ADC bits', s.bits));
    const adc = adcCode(s.vout, vref, bits);
    const lsb = vref / 2 ** bits;
    const bLsb = lsb / Math.abs(ctx.s);
    const bLin1 = (ctx.vl - ctx.vq) / ctx.s;
    const bLin2 = (ctx.vh - ctx.vq) / ctx.s;
    const bLo = Math.min(bLin1, bLin2);
    const bHi = Math.max(bLin1, bLin2);
    const voutCard = item('vout', 'Output voltage', s.vout, 'V', fV(s.vout), { symbol: 'V_out', note: out.clipped ? 'clipped at the linear limit' : `${fV(s.vout - ctx.vq, 3)} from V_Q`, tone: out.clipped ? 'fail' : '' });
    const solvedCard = s.solveFor === 'vout' ? voutCard : mag ? gapCard! : bCard;
    res.push({ ...solvedCard, primary: true });
    if (s.solveFor === 'vout') res.push({ ...bCard, primary: true });
    else if (s.solveFor === 'gapB') res.push({ ...bCard, primary: true }, { ...voutCard, primary: true });
    else if (mag) res.push({ ...bCard, primary: true }, { ...voutCard, primary: true });
    else res.push({ ...voutCard, primary: true });
    if (s.solveFor === 'vout' && gapCard) res.push({ ...gapCard, primary: true });
    res.push(item('code', 'ADC code', adc.code, '', `${adc.code}`, { symbol: 'code', primary: true, note: `0x${adc.code.toString(16).toUpperCase()} of ${2 ** bits} · ${bits}-bit`, tone: adc.clipped ? 'fail' : '' }));
    const g = (group: string) => ({ group });
    res.push(
      item('sEff', 'Sensitivity (at V_CC, T)', ctx.s, 'V/T', `${(ctx.s * 1).toPrecision(4)} mV/mT`, { symbol: 'S', ...g('Sensor'), note: `${(ctx.s / 10).toPrecision(4)} mV/G` }),
      item('vqEff', 'Zero-field output', ctx.vq, 'V', fV(ctx.vq), { symbol: 'V_Q', ...g('Sensor') }),
      item('bLo', 'Linear field range, low', bLo, 'T', fT(bLo, 3), { ...g('Sensor') }),
      item('bHi', 'Linear field range, high', bHi, 'T', fT(bHi, 3), { ...g('Sensor') }),
      item('lsb', 'ADC step', lsb, 'V', fV(lsb, 3), { ...g('Readout') }),
      item('bLsb', 'Field per LSB', bLsb, 'T', fT(bLsb, 3), { ...g('Readout') }),
      item('bRms', 'Noise (rms)', bRms, 'T', fT(bRms, 3), { symbol: 'B_n', ...g('Readout'), note: `${fT(6.6 * bRms, 3)} p-p (×6.6)` }),
    );
    if (kind === 'element') res.push(item('vh', 'Hall voltage', b * ctx.s / finite('Amplifier gain', s.gain), 'V', fV(b * ctx.s / s.gain, 3), { symbol: 'V_H', ...g('Sensor'), note: `R_H = 1/(nq) = ${(1 / (s.ncar * 1.602176634e-19)).toPrecision(3)} m³/C` }));
    if (out.clipped || b < bLo - 1e-15 || b > bHi + 1e-15) warnings.push(`The field (${fT(b, 3)}) is outside the linear range (${fT(bLo, 3)} to ${fT(bHi, 3)}): the output is clipped at ${fV(out.v, 3)} and no longer tells the field. ${mag ? 'Increase the gap, use a weaker magnet' : 'Reduce the field'} or a less sensitive part.`);
    if (adc.clipped) warnings.push(`The output (${fV(s.vout, 3)}) is outside the ADC range 0 to ${fV(vref, 3)}: the code is pinned at its end. Raise the reference or divide the signal down.`);
    if (ctx.vh > vref + 1e-12) notes.push(`The sensor’s linear range reaches ${fV(ctx.vh, 3)}, above the ADC reference (${fV(vref, 3)}): the top of the range is lost.`);
    if (kind === 'linear' && s.ratio && Math.abs(vref - s.vcc) > 1e-9) notes.push('The sensor is ratiometric but the ADC reference is not its supply: supply drift shows up as a field error. Use V_CC as the reference to cancel it.');
    if (kind === 'element') notes.push('Hall plate: ideal long plate (Hall factor and geometry factor 1). Real plates give 10–30 % less, and offset voltage and its drift dominate at low fields; calibrate.');
  }
  if (mag) {
    res.push(
      item('brT', 'Remanence at T', mag.br, 'T', fT(mag.br, 4), { symbol: 'B_r(T)', group: 'Magnet' }),
      item('bFace', 'Field at zero gap', bFace!, 'T', fT(bFace!, 4), { group: 'Magnet', note: `element ${fmm(elem, 3)} below the face` }),
      item('grad', 'Field gradient', sign * grad, 'T/m', fGrad(sign * grad), { symbol: 'dB/dz', group: 'Magnet' }),
    );
    if (dz !== null) res.push(item('dz', 'Position noise (rms)', dz, 'm', fmm(dz, 3), { symbol: 'Δz', group: kind === 'switch' ? 'Switching' : 'Readout', note: 'noise ÷ field gradient' }));
    const tMax = /^n\d/.test(s.grade) ? 80 : null;
    if (tMax !== null && temp > tMax) warnings.push(`Standard N-grade NdFeB is rated to about ${tMax} °C. At ${temp} °C it loses magnetisation for good; use an H, SH or UH grade or SmCo.`);
    if (temp < -40 || temp > 150) notes.push(`The tempcos are straight-line fits over about −40 to +150 °C; ${temp} °C is outside that span.`);
    notes.push('Field on the magnet’s axis, for a uniformly magnetised magnet in free space. A sideways offset, a tilt or nearby steel changes it; the element itself is treated as a point.');
  }
  // every box the page computes is written back (solved), matching the fields' solvedWhen rules
  const computed: Record<string, boolean> = {
    vout: kind !== 'switch' && s.solveFor !== 'gapV',
    b: mag ? s.solveFor !== 'gapB' : s.solveFor === 'gapV',
    gap: !!mag && s.solveFor !== 'vout',
  };
  for (const r of res) if (r.primary && computed[r.key]) r.solved = true;
  report.results = res;
  report.summary = mag
    ? `${shape === 'cyl' ? `Ø${fmm(s.dia, 3)} × ${fmm(s.len, 3)}` : `${fmm(s.wa, 3)} × ${fmm(s.depthB, 3)} × ${fmm(s.len, 3)}`} magnet, B_r ${fT(mag.br, 3)} · gap ${fmm(gap, 3)} → B ${fT(b, 3)}${kind === 'switch' ? '' : ` → ${fV(s.vout, 4)}`}`
    : `B ${fT(b, 3)} → ${fV(s.vout, 4)}`;
  report.details = { b, gap, z: mag ? zEl(gap) : null, sEff: ctx.s, vqEff: ctx.vq, grad: sign * grad, bRms, dz };
  report.graphs = graphs(s, kind, mag, sign, elem, ctx, b, bop, brp);
  return report;
}

function fail(msg: string, detail: ErrorDetailItem[], s: HallState): CalcReport {
  return failReport(ID, msg, detail, { solveFor: s.solveFor });
}

function graphs(s: HallState, kind: Kind, mag: Magnet | null, sign: number, elem: number, ctx: Ctx, b: number, bop: number, brp: number): GraphSpec[] {
  const out: GraphSpec[] = [];
  const mm = (m: number) => m * 1e3;
  const mT = (t: number) => t * 1e3;
  if (mag) {
    const size = Math.max(mag.a, mag.len);
    const xMax = Math.max(2.5 * s.gap, 1.5 * size, 1e-3);
    const n = 161;
    const gs = Array.from({ length: n }, (_, i) => (xMax * i) / (n - 1));
    const bs = gs.map((g) => sign * bAxis(mag, g + elem));
    if (kind === 'switch') {
      const vl: { value: number; label: string; color: string; dash: number[] }[] = [];
      const zOp = gapFor(mag, bop * sign, 1 + elem);
      const zRp = brp * sign > 0 ? gapFor(mag, brp * sign, 1 + elem) : null;
      if (zOp !== null && zOp - elem >= 0 && zOp - elem <= xMax) vl.push({ value: mm(zOp - elem), label: 'on', color: '#2f7d4f', dash: [4, 3] });
      if (zRp !== null && zRp - elem >= 0 && zRp - elem <= xMax) vl.push({ value: mm(zRp - elem), label: 'off', color: '#c47b17', dash: [4, 3] });
      out.push({
        id: 'field-vs-gap',
        title: 'Field vs air gap',
        subtitle: 'Switch turns on where B rises above B_OP and off where it falls below B_RP',
        x: { label: 'Air gap', unit: 'mm' },
        y: [{ id: 'b', label: 'Field at element', unit: 'mT', includeZero: true }],
        series: [{ label: 'B', x: gs.map(mm), y: bs.map(mT), axis: 'b', width: 2.2 }],
        hlines: [
          { value: mT(bop), label: 'B_OP', axis: 'b', color: '#8b1e1e', dash: [5, 4] },
          { value: mT(brp), label: 'B_RP', axis: 'b', color: '#c47b17', dash: [5, 4] },
        ],
        vlines: vl,
        markers: [{ x: mm(s.gap), y: mT(b), axis: 'b', label: `${mT(b).toPrecision(3)} mT` }],
      });
      out.push(hysteresis(b, bop, brp));
      return out;
    }
    const vs = bs.map((x) => linearOut(ctx.vq, ctx.s, x, ctx.vl, ctx.vh).v);
    out.push({
      id: 'output-vs-gap',
      title: 'Output vs air gap',
      subtitle: 'Sensor output (left) and field at the element (right) on the magnet axis',
      legend: 'inside',
      x: { label: 'Air gap', unit: 'mm' },
      y: [
        { id: 'v', label: 'Output', unit: 'V' },
        { id: 'b', label: 'Field', unit: 'mT', side: 'right' },
      ],
      series: [
        { label: 'V_out', x: gs.map(mm), y: vs, axis: 'v', width: 2.2 },
        { label: 'B', x: gs.map(mm), y: bs.map(mT), axis: 'b', color: '#9a8f7a', width: 1.5, dash: [4, 3] },
      ],
      hlines: [
        { value: ctx.vl, label: 'V_L', axis: 'v', color: '#8b1e1e', dash: [5, 4] },
        { value: ctx.vh, label: 'V_H', axis: 'v', color: '#8b1e1e', dash: [5, 4] },
      ],
      markers: [{ x: mm(s.gap), y: s.vout, axis: 'v', label: fV(s.vout, 3) }],
    });
  }
  if (kind === 'switch') out.push(hysteresis(b, bop, brp));
  if (kind !== 'switch') {
    const bLim = Math.max(Math.abs((ctx.vh - ctx.vq) / ctx.s), Math.abs((ctx.vl - ctx.vq) / ctx.s), Math.abs(b)) * 1.3;
    const n = 121;
    const bs = Array.from({ length: n }, (_, i) => -bLim + (2 * bLim * i) / (n - 1));
    out.push({
      id: 'transfer',
      title: 'Output vs field',
      subtitle: 'Linear between V_L and V_H, clipped beyond',
      legend: 'below',
      x: { label: 'Field at element', unit: 'mT' },
      y: [{ id: 'v', label: 'Output', unit: 'V' }],
      series: [
        { label: 'Ideal (unclipped)', x: bs.map(mT), y: bs.map((x) => ctx.vq + ctx.s * x), axis: 'v', color: '#9a8f7a', width: 1.2, dash: [3, 4], noReadout: true },
        { label: 'V_out', x: bs.map(mT), y: bs.map((x) => linearOut(ctx.vq, ctx.s, x, ctx.vl, ctx.vh).v), axis: 'v', width: 2.2 },
      ],
      hlines: [
        { value: ctx.vl, label: 'V_L', axis: 'v', color: '#8b1e1e', dash: [5, 4] },
        { value: ctx.vh, label: 'V_H', axis: 'v', color: '#8b1e1e', dash: [5, 4] },
      ],
      markers: [{ x: mT(b), y: s.vout, axis: 'v', label: `${mT(b).toPrecision(3)} mT` }],
    });
  }
  return out;
}

/** Switch output vs field: the hysteresis loop (on above B_OP when rising, off below B_RP when falling). */
function hysteresis(b: number, bop: number, brp: number): GraphSpec {
  const span = Math.max(Math.abs(bop), Math.abs(brp), Math.abs(b)) * 1.5;
  const lo = Math.min(-0.2 * span, brp - 0.3 * span);
  const mT = (t: number) => t * 1e3;
  return {
    id: 'hysteresis',
    title: 'Switch output vs field',
    subtitle: 'Rising field: on at B_OP; falling field: off at B_RP',
    legend: 'below',
    x: { label: 'Field at element', unit: 'mT' },
    y: [{ id: 's', label: 'Output on', unit: '', min: -0.1, max: 1.2 }],
    series: [
      { label: 'Rising', x: [lo, bop, bop, span].map(mT), y: [0, 0, 1, 1], axis: 's', width: 2.2 },
      { label: 'Falling', x: [span, brp, brp, lo].map(mT), y: [1, 1, 0, 0], axis: 's', color: '#c47b17', width: 1.6, dash: [5, 3] },
    ],
    vlines: [{ value: mT(b), label: `B = ${mT(b).toPrecision(3)} mT`, color: '#1f4e5f' }],
  };
}

export const def: CalcDef<HallState> = {
  id: ID,
  version: '0.1.1',
  method:
    'On-axis field of a uniformly magnetised cylinder or block from the equivalent surface-charge model, B = (B_r/4π)(Ω_near − Ω_far) (Furlani, Permanent Magnet and Electromechanical Devices, 2001), with reversible B_r tempco (MMPA 0100-00); linear Hall IC V_out = V_Q + S·B·(1 + STC·ΔT) clipped to its linear range, ratiometric scaling (TI DRV5055 data sheet eq. 1; Allegro A1324); Hall plate V_H = I·B/(nqt) (Popović, Hall Effect Devices); switch operate/release distances where B = B_OP / B_RP; unipolar ADC and noise × √BW.',
  fields,
  defaults,
  solve: {
    default: 'vout',
    analysis: 'vout',
    options: [
      { key: 'vout', label: 'Field and output from the gap' },
      { key: 'gapB', label: 'Gap for a target field' },
      { key: 'gapV', label: 'Gap (or field) for a target output' },
    ],
  },
  compute,
  sync: (s) => {
    const g = GRADES[s.grade];
    if (g && (Math.abs(s.br - g.br) > 1e-9 || Math.abs(s.alpha - g.alpha) > 1e-9)) s.grade = 'custom';
    if (s.kind === 'linear') {
      const p = LINEAR[s.part];
      if (p && (Math.abs(s.sens - p.sens) > 1e-9 || Math.abs(s.vq - p.vq) > 1e-9 || s.vl !== p.vl || s.vh !== p.vh || s.vnom !== p.vnom || s.ratio !== p.ratio || Math.abs(s.stc - p.stc) > 1e-9)) s.part = 'custom';
      if (!p && s.part !== 'custom') s.part = 'custom';
    } else if (s.kind === 'switch') {
      const p = SWITCHES[s.sw];
      if (p && (Math.abs(s.bop - p.bop) > 1e-12 || Math.abs(s.brp - p.brp) > 1e-12 || Math.abs(s.bopMax - p.bopMax) > 1e-12 || Math.abs(s.brpMin - p.brpMin) > 1e-12)) s.sw = 'custom';
      if (!p && s.sw !== 'custom') s.sw = 'custom';
    }
  },
  examples: [
    { id: 'default', label: 'Ø6 × 3 mm N42 disc, 5 mm from a DRV5055A3 at 5 V', state: defaults() },
    { id: 'drv5055-ds', label: 'DRV5055A3 at 3.3 V, 50 °C, 67 mT → 2.685 V (data sheet example)', state: { ...defaults(), shape: 'none', solveFor: 'vout', b: 67e-3, temp: 50, ...partState('drv5055a3-3'), vref: 3.3 } },
    { id: 'gap-for-v', label: 'A1324 with a 10 × 10 × 5 mm N35 block: gap for 4.0 V', state: { ...defaults(), shape: 'block', grade: 'n35', br: 1.17, alpha: -0.12, wa: 10e-3, depthB: 10e-3, len: 5e-3, ...partState('a1324'), solveFor: 'gapV', vout: 4.0 } },
    { id: 'switch', label: 'DRV5023AJ switch and a Ø4 × 2 mm N35 disc: on/off distances', state: { ...defaults(), kind: 'switch', sw: 'drv5023aj', bop: 6.9e-3, brp: 3.2e-3, bopMax: 12e-3, brpMin: 1e-3, grade: 'n35', br: 1.17, dia: 4e-3, len: 2e-3, gap: 6e-3, solveFor: 'vout' } },
    { id: 'plate', label: 'Silicon Hall plate, 1 mA, gain 300, ferrite magnet', state: { ...defaults(), kind: 'element', part: 'custom', grade: 'ferrite', br: 0.385, alpha: -0.2, dia: 10e-3, len: 5e-3, gap: 3e-3, ictl: 1e-3, tplate: 10e-6, ncar: 1e22, gain: 300, vcc: 5, vq: 2.5, vl: 0.1, vh: 4.9, ratio: false, solveFor: 'vout' } },
    { id: 'clip', label: 'DRV5055A1 too close to an N52 magnet (clipping warning)', state: { ...defaults(), grade: 'n52', br: 1.43, ...partState('drv5055a1-5'), gap: 3e-3 } },
  ],
};
