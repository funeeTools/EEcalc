/** Photodiode transimpedance amplifier — calculator definition. DOM-free. */

import type { CalcDef, CalcReport, ErrorDetailItem, GraphSpec, ResultItem } from '@/core/calc/types';
import { InputError, emptyReport, errorReport, failReport } from '@/core/calc/types';
import { brent } from '@/core/calc/solve';
import { bracketE, nearestE } from '@/core/eseries';
import type { FieldSpec } from '@/core/form/form';
import { si } from '@/core/units';
import { U_CAP, U_FREQ, U_OHM, withDefault } from '@/core/unitsets';
import { NOISE_KEYS, Q_E, type NoiseKey, type Tia, cfButterworth, cfForPm, cfSboa055, coeffs, densities, enGain2, f3dB, integrate, loopGain, noiseGainMag, phaseMargin, zt2 } from './model';

export const ID = 'sensor/photodiode-transimpedance';

export type CfMode = 'bw' | 'pm45' | 'manual';

export interface TiaState {
  /** rf: feedback resistor for the output swing · vout: output from R_f (analysis) · gbw: op-amp GBW for a target bandwidth */
  solveFor: 'rf' | 'vout' | 'gbw';
  popt: number;
  poptUnit: string;
  /** A/W */
  resp: number;
  pd: string;
  cd: number;
  cdUnit: string;
  idark: number;
  idarkUnit: string;
  /** Ω, null = not given (ideal diode, no shunt-resistance noise) */
  rsh: number | null;
  rshUnit: string;
  opamp: string;
  gbw: number;
  gbwUnit: string;
  /** V/√Hz */
  en: number;
  enUnit: string;
  /** A/√Hz */
  inoise: number;
  inUnit: string;
  ccm: number;
  ccmUnit: string;
  cdiff: number;
  cdiffUnit: string;
  /** smallest stable noise gain (decompensated parts) */
  gmin: number;
  /** largest output above the zero-light level (V): the swing to the rail */
  vsw: number;
  /** photodiode reverse bias (V), 0 = photovoltaic; drawn, and C_d must be the value at this bias */
  vbias: number;
  cs: number;
  csUnit: string;
  rf: number;
  rfUnit: string;
  vout: number;
  cfMode: CfMode;
  cf: number;
  cfUnit: string;
  /** −3 dB bandwidth: an answer, or the target when solving for GBW */
  bw: number;
  bwUnit: string;
  /** brick-wall noise bandwidth limit (Hz), null = the TIA's own response */
  fn: number | null;
  fnUnit: string;
  /** °C */
  temp: number;
}

interface OpampPreset {
  gbw: number;
  en: number;
  inoise: number;
  ccm: number;
  cdiff: number;
  gmin: number;
  vsw: number;
}
/**
 * Typical 25 °C values read from the TI data sheets (SBOS291G OPA380, SBOS197F OPA657). Output swing: OPA380 on 5 V,
 * at most 600 mV from the positive rail (4.4 V); OPA657 on ±5 V, 3.5 V typ into 100 Ω.
 */
export const OPAMPS: Record<string, OpampPreset | null> = {
  Custom: null,
  OPA380: { gbw: 90e6, en: 5.8e-9, inoise: 10e-15, ccm: 3e-12, cdiff: 1.1e-12, gmin: 1, vsw: 4.4 },
  OPA657: { gbw: 1.6e9, en: 4.8e-9, inoise: 1.3e-15, ccm: 4.5e-12, cdiff: 0.7e-12, gmin: 7, vsw: 3.5 },
};

interface PdPreset {
  cd: number;
  idark: number;
  resp: number;
  vbias: number;
}
/** Vishay BPW34 (doc. 81521 rev. 2.1) and Hamamatsu S5971 (KPIN1025E) data sheets, typical values. */
export const PDS: Record<string, PdPreset | null> = {
  Custom: null,
  'BPW34, 0 V (photovoltaic)': { cd: 70e-12, idark: 0, resp: 0.67, vbias: 0 },
  'BPW34, 3 V reverse': { cd: 25e-12, idark: 2e-9, resp: 0.67, vbias: 3 },
  'S5971, 10 V reverse': { cd: 3e-12, idark: 0.07e-9, resp: 0.6, vbias: 10 },
};

export const defaults = (): TiaState => ({
  solveFor: 'rf',
  popt: 20e-6,
  poptUnit: 'µW',
  resp: 0.6,
  pd: 'S5971, 10 V reverse',
  cd: 3e-12,
  cdUnit: 'pF',
  idark: 0.07e-9,
  idarkUnit: 'nA',
  rsh: null,
  rshUnit: 'MΩ',
  opamp: 'OPA380',
  gbw: 90e6,
  gbwUnit: 'MHz',
  en: 5.8e-9,
  enUnit: 'nV/√Hz',
  inoise: 10e-15,
  inUnit: 'fA/√Hz',
  ccm: 3e-12,
  ccmUnit: 'pF',
  cdiff: 1.1e-12,
  cdiffUnit: 'pF',
  gmin: 1,
  vsw: 4.4,
  vbias: 10,
  cs: 0.5e-12,
  csUnit: 'pF',
  rf: 333.3e3,
  rfUnit: 'kΩ',
  vout: 4,
  cfMode: 'bw',
  cf: 0.3e-12,
  cfUnit: 'pF',
  bw: 2e6,
  bwUnit: 'MHz',
  fn: null,
  fnUnit: 'MHz',
  temp: 25,
});

const U_POW: Record<string, number> = { 'µW': 1e-6, nW: 1e-9, pW: 1e-12, mW: 1e-3, W: 1 };
const U_I: Record<string, number> = { nA: 1e-9, pA: 1e-12, 'µA': 1e-6, mA: 1e-3 };
const U_EN: Record<string, number> = { 'nV/√Hz': 1e-9, 'µV/√Hz': 1e-6 };
const U_IN: Record<string, number> = { 'fA/√Hz': 1e-15, 'pA/√Hz': 1e-12 };
const U_F = { ...withDefault(U_FREQ, 'MHz'), mHz: 1e-3 };
const U_R = { ...U_OHM, 'GΩ': 1e9, 'TΩ': 1e12 };

const CAP_NOTE = 'A capacitance cannot be negative; above 1 µF the value is almost certainly a unit slip.';
const fields: FieldSpec[] = [
  {
    kind: 'section',
    title: 'Light and photodiode',
    fields: [
      { kind: 'number', key: 'popt', symbol: 'P_opt', label: 'Optical power (max)', units: U_POW, unitKey: 'poptUnit', min: 1e-15, max: 1, limitNote: 'The optical power on the diode must be more than 0; above 1 W a photodiode is far into saturation.', help: 'Largest optical power on the diode’s active area; sets the full-scale photocurrent.' },
      { kind: 'number', key: 'resp', symbol: 'ℛ', label: 'Responsivity', suffix: 'A/W', min: 1e-4, max: 1.5, limitNote: 'Silicon reaches about 0.7 A/W near 900 nm; no photodiode without internal gain exceeds about 1.3 A/W (the quantum limit at 1.6 µm).', help: 'Photocurrent per watt at your wavelength, from the data sheet’s spectral response.' },
      {
        kind: 'select', key: 'pd', label: 'Photodiode preset', options: Object.keys(PDS),
        apply: (v, s) => {
          const p = PDS[v as string];
          if (!p) return;
          s.cd = p.cd;
          s.idark = p.idark;
          s.resp = p.resp;
          s.vbias = p.vbias;
        },
        help: 'Typical values: BPW34 (Vishay 81521: 70 pF at 0 V, 25 pF at 3 V, 2 nA dark at 10 V; 0.67 A/W at 950 nm from its 50 µA at 1 mW/cm² on 7.5 mm²); S5971 (Hamamatsu: 3 pF and 0.07 nA at 10 V, 0.6 A/W at 830 nm).',
      },
      { kind: 'number', key: 'vbias', symbol: 'V_R', label: 'Reverse bias', unit: 'V', min: 0, max: 200, limitNote: 'Enter the size of the reverse bias, 0 for photovoltaic mode; above 200 V is beyond silicon PIN diodes.', help: 'Reverse voltage across the diode (0 = photovoltaic mode). Drawn in the circuit; C_d and the dark current must be the data-sheet values at this bias.' },
      { kind: 'number', key: 'cd', symbol: 'C_d', label: 'Diode capacitance', units: U_CAP, unitKey: 'cdUnit', min: 0, max: 1e-6, limitNote: CAP_NOTE, help: 'Junction capacitance at your bias; it falls with reverse voltage.' },
      { kind: 'number', key: 'idark', symbol: 'I_d', label: 'Dark current', units: U_I, unitKey: 'idarkUnit', min: 0, max: 1e-3, limitNote: 'Dark current cannot be negative; above 1 mA it is not a photodiode’s leakage.', help: 'Leakage at your reverse bias (adds shot noise). About 0 in photovoltaic (0 V) mode.' },
      { kind: 'number', key: 'rsh', symbol: 'R_sh', label: 'Shunt resistance', units: U_R, unitKey: 'rshUnit', optional: true, zeroHint: 'ideal', min: 1, max: 1e15, limitNote: 'A shunt resistance must be more than 0.', help: 'Optional. The diode’s zero-bias resistance: adds thermal noise and raises the low-frequency noise gain to 1 + R_f/R_sh.' },
    ],
  },
  {
    kind: 'section',
    title: 'Op-amp',
    fields: [
      {
        kind: 'select', key: 'opamp', label: 'Op-amp preset', options: Object.keys(OPAMPS),
        apply: (v, s) => {
          const p = OPAMPS[v as string];
          if (!p) return;
          Object.assign(s, p);
          if (s.solveFor === 'gbw') s.solveFor = 'vout'; // a part swap is a new analysis, not a GBW target
        },
        help: 'Typical data-sheet values: OPA380 (TI SBOS291G, unity-gain stable) and OPA657 (TI SBOS197F, stable for noise gains of 7 or more).',
      },
      { kind: 'number', key: 'gbw', symbol: 'GBW', label: 'Gain-bandwidth product', units: U_F, unitKey: 'gbwUnit', unitFamily: 'none', solvable: true, min: 1e3, max: 1e11, limitNote: 'Op-amps have gain-bandwidth products from about 1 kHz to tens of GHz.', onUnsolve: (_s, r) => (r.solveFor = 'vout') },
      { kind: 'number', key: 'en', symbol: 'e_n', label: 'Voltage noise density', units: U_EN, unitKey: 'enUnit', min: 0, max: 1e-5, limitNote: 'Noise density cannot be negative; above 10 µV/√Hz it is not an op-amp’s white noise.', help: 'White (high-frequency) input voltage noise.' },
      { kind: 'number', key: 'inoise', symbol: 'i_n', label: 'Current noise density', units: U_IN, unitKey: 'inUnit', min: 0, max: 1e-9, limitNote: 'Noise density cannot be negative; above 1 nA/√Hz it is a bipolar part far from TIA territory.' },
      { kind: 'number', key: 'ccm', symbol: 'C_cm', label: 'Common-mode input C', units: U_CAP, unitKey: 'ccmUnit', min: 0, max: 1e-6, limitNote: CAP_NOTE },
      { kind: 'number', key: 'cdiff', symbol: 'C_diff', label: 'Differential input C', units: U_CAP, unitKey: 'cdiffUnit', min: 0, max: 1e-6, limitNote: CAP_NOTE },
      { kind: 'number', key: 'gmin', symbol: 'G_min', label: 'Min. stable gain', suffix: 'V/V', min: 1, max: 1000, limitNote: 'Any op-amp is stable at some gain of 1 or more; decompensated parts need 2–50.', help: '1 for unity-gain-stable parts; decompensated op-amps (OPA657: 7) need this much high-frequency noise gain.' },
      { kind: 'number', key: 'vsw', symbol: 'V_sw', label: 'Output swing (max)', unit: 'V', min: 1e-3, max: 1e3, limitNote: 'The output swing must be more than 0.', help: 'Largest output above the zero-light level before the op-amp clips: the supply minus the data-sheet swing to the rail (OPA380 on 5 V: 4.4 V).' },
    ],
  },
  {
    kind: 'section',
    title: 'Feedback',
    fields: [
      { kind: 'number', key: 'rf', symbol: 'R_f', label: 'Feedback resistor', units: U_R, unitKey: 'rfUnit', solvable: true, min: 1, max: 1e12, limitNote: 'A feedback resistor must be more than 0; above 1 TΩ leakage dominates.', onUnsolve: (_s, r) => (r.solveFor = 'vout') },
      { kind: 'number', key: 'vout', symbol: 'V_out', label: 'Output at max power', unit: 'V', solvable: true, min: 1e-6, max: 1e3, limitNote: 'The output swing must be more than 0.', onUnsolve: (_s, r) => (r.solveFor = 'rf'), help: 'Output voltage above the zero-light level at the maximum optical power; leave headroom to the rail.' },
      { kind: 'number', key: 'cs', symbol: 'C_s', label: 'Stray capacitance', units: U_CAP, unitKey: 'csUnit', min: 0, max: 1e-6, limitNote: CAP_NOTE, help: 'Board and cable capacitance at the inverting input (0.2–1 pF for a compact layout).' },
      {
        kind: 'select', key: 'cfMode', label: 'Feedback capacitor', options: [{ value: 'bw', label: 'Butterworth (maximally flat)' }, { value: 'pm45', label: '45° phase margin' }, { value: 'manual', label: 'Entered value' }],
        help: 'Butterworth: the widest response without peaking (Q = 0.707). 45° phase margin: a little faster, with some peaking and overshoot. Or enter your own capacitor.',
      },
      { kind: 'number', key: 'cf', symbol: 'C_f', label: 'Feedback capacitor', units: U_CAP, unitKey: 'cfUnit', solvable: true, min: 0, max: 1e-6, limitNote: CAP_NOTE, solvedWhen: (s) => s.cfMode !== 'manual', onSolve: (s) => (s.cfMode = 'bw'), onUnsolve: (s) => (s.cfMode = 'manual') },
      { kind: 'number', key: 'bw', symbol: 'f_−3dB', label: 'Bandwidth (−3 dB)', units: U_F, unitKey: 'bwUnit', unitFamily: 'none', solvable: true, min: 1e-3, max: 1e11, solvedWhen: (_s, r) => r.solveFor !== 'gbw', onSolve: (_s, r) => (r.solveFor = 'vout'), onUnsolve: (_s, r) => (r.solveFor = 'gbw'), help: 'An answer; the bandwidth you need when solving for GBW.' },
      { kind: 'number', key: 'fn', symbol: 'f_N', label: 'Noise bandwidth limit', units: U_F, unitKey: 'fnUnit', unitFamily: 'none', optional: true, zeroHint: 'TIA only', min: 1e-3, max: 1e11, help: 'Optional brick-wall filter after the TIA. Blank: integrate the noise over the TIA’s own response.' },
      { kind: 'number', key: 'temp', symbol: 'T', label: 'Temperature', suffix: '°C', min: -273.15, max: 300, limitNote: 'Below −273.15 °C is below absolute zero.' },
    ],
  },
];

const fHz = (f: number, d = 4) => si(f, 'Hz', d);
const dB = (x: number) => 20 * Math.log10(x);
const NOISE_LABEL: Record<NoiseKey, string> = { rf: 'R_f thermal', rsh: 'R_sh thermal', shot: 'Shot (I_p + I_d)', in: 'Op-amp i_n', en: 'Op-amp e_n' };
const NOISE_COLOR: Record<NoiseKey, string> = { rf: '#c47b17', rsh: '#9a8f7a', shot: '#2f7d4f', in: '#6b5b95', en: '#4f8a8b' };

export function compute(st: TiaState): CalcReport {
  try {
    return run(st);
  } catch (e) {
    return { ...errorReport(ID, e), solveFor: st.solveFor };
  }
}

function num(name: string, v: unknown): number {
  if (typeof v !== 'number' || !Number.isFinite(v)) throw new InputError(`${name} is not a number.`, [`${name} needs a finite number.`]);
  return v;
}

/** C_f from the chosen rule. */
function cfFor(s: TiaState, rf: number, ci: number, rsh: number, gbw: number): number {
  if (s.cfMode === 'manual') return s.cf;
  if (s.cfMode === 'bw') return cfButterworth(rf, ci, rsh, gbw);
  const c = cfForPm(rf, ci, rsh, gbw, 45);
  if (!Number.isFinite(c)) throw new InputError('No feedback capacitor gives a 45° phase margin here.', ['The phase-margin search did not converge for these values.', 'Choose the Butterworth rule or enter a capacitor.']);
  return c;
}

// Mode-switch harness: its error-after-edit flags are typed numbers at a field's min/max (1 fW of light, 1 TΩ) that
// would need a feedback resistor or output outside the accepted ranges; the core names the impossible value.
function run(st: TiaState): CalcReport {
  const s: TiaState = { ...st };
  for (const [k, n] of [['popt', 'Optical power'], ['resp', 'Responsivity'], ['cd', 'Diode capacitance'], ['idark', 'Dark current'], ['en', 'Voltage noise density'], ['inoise', 'Current noise density'], ['ccm', 'Common-mode input C'], ['cdiff', 'Differential input C'], ['cs', 'Stray capacitance'], ['temp', 'Temperature']] as const) num(n, s[k]);
  const rsh = s.rsh == null ? Infinity : s.rsh;
  const ci = s.cd + s.ccm + s.cdiff + s.cs;
  const ip = s.popt * s.resp;
  const tK = s.temp + 273.15;

  if (s.solveFor === 'rf' && s.vout > s.vsw * (1 + 1e-12))
    return failReport(ID, `Output at max power (${si(s.vout, 'V', 3)}) is more than the op-amp’s output swing (${si(s.vsw, 'V', 3)}).`, [
      'The feedback resistor turns the largest photocurrent into the full output swing, V_out = I_p × R_f. The op-amp’s output can only move up to its rail minus the data-sheet swing; above that it clips and the light level is lost.',
      { eq: `V_out = ${si(s.vout, 'V', 3)} > V_sw = ${si(s.vsw, 'V', 3)}` },
      `To fix it, ask for at most ${si(s.vsw, 'V', 3)} (leave some headroom), or use a higher supply or a rail-to-rail op-amp and enter its swing.`,
    ], { solveFor: s.solveFor });
  if (s.solveFor === 'rf') s.rf = s.vout / ip;
  else s.vout = ip * s.rf;

  if (s.solveFor === 'gbw') {
    const target = s.bw;
    const bwAt = (lg: number) => {
      const g = 10 ** lg;
      return f3dB({ rf: s.rf, cf: cfFor(s, s.rf, ci, rsh, g), ci, rsh, gbw: g });
    };
    const h = (lg: number) => Math.log(bwAt(lg) / target);
    const LO = 3;
    const HI = 11;
    const detail = (extra: string[]): ErrorDetailItem[] => [
      'A transimpedance amplifier’s bandwidth is set by the feedback resistor, the capacitance at the inverting input and the op-amp’s gain-bandwidth product. With a maximally flat feedback capacitor it is about',
      { eq: 'f_−3dB ≈ √(GBW / (2π · R_f · C_i))' },
      ...extra,
    ];
    if (h(LO) > 1e-9) {
      return failReport(ID, `The bandwidth you need (${fHz(target, 3)}) is below what even a 1 kHz op-amp gives (${fHz(bwAt(LO), 3)}).`, detail([
        'Every real op-amp is faster than that, so the gain-bandwidth product is not the way to narrow the response.',
        'To fix it, choose “Entered value” for the feedback capacitor and use a larger one (f_−3dB ≈ 1/(2π·R_f·C_f)), or add a low-pass filter after the TIA.',
      ]), { solveFor: s.solveFor });
    }
    // f_−3dB(GBW) is not monotonic with an entered C_f (peaking widens it at moderate GBW), so take the
    // smallest GBW that reaches the target: scan up in log steps (fine for an entered C_f, where each step is a
    // closed form; coarse for the rules, which are monotonic), then Brent inside the first bracket. When the scan
    // finds no bracket, a golden-section search refines the highest sample, so a target equal to the peak
    // (a round trip from an analysed state) is still found.
    // Mode-switch harness: a round trip of the GBW solve can return a different GBW than the state's when the
    // bandwidth hardly depends on GBW (an entered C_f much larger than needed sets f₋₃dB ≈ 1/(2πR_fC_f)); the page
    // returns the smallest GBW that gives the target, which is the design answer.
    const N = s.cfMode === 'pm45' ? 64 : 320;
    const step = (HI - LO) / N;
    let a = LO;
    let ha = h(LO);
    let b = NaN;
    let top = ha;
    let xTop = LO;
    for (let i = 1; i <= N && ha < 0; i++) {
      const x = LO + step * i;
      const hx = h(x);
      if (hx > top) [top, xTop] = [hx, x];
      if (hx >= 0) {
        b = x;
        break;
      }
      a = x;
      ha = hx;
    }
    if (ha < 0 && !Number.isFinite(b)) {
      let p = Math.max(LO, xTop - step);
      let q2 = Math.min(HI, xTop + step);
      const gr = (Math.sqrt(5) - 1) / 2;
      for (let i = 0; i < 80; i++) {
        const m1 = q2 - gr * (q2 - p);
        const m2 = p + gr * (q2 - p);
        if (h(m1) > h(m2)) q2 = m2;
        else p = m1;
      }
      const xm = (p + q2) / 2;
      const hm = h(xm);
      if (hm > top) top = hm;
      if (hm >= 0) {
        a = Math.max(LO, xTop - step);
        b = xm;
        ha = h(a);
        if (ha >= 0) b = a; // the bracket starts at the scan point itself
      }
    }
    if (ha < 0 && !Number.isFinite(b)) {
      const best = target * Math.exp(top);
      return failReport(ID, `The bandwidth you need (${fHz(target, 3)}) is out of reach: no op-amp up to 100 GHz gets above ${fHz(best, 3)}.`, detail([
        s.cfMode === 'manual' ? `With the feedback capacitor you entered (${si(s.cf, 'F', 3)}) the bandwidth can never exceed about 1/(2π·R_f·C_f) = ${fHz(1 / (2 * Math.PI * s.rf * Math.max(s.cf, 1e-30)), 3)}, however fast the op-amp.` : `The input capacitance (${si(ci, 'F', 3)}) and the ${si(s.rf, 'Ω', 3)} feedback resistor limit it.`,
        `To fix it, lower the feedback resistor (and gain the signal back in a second stage), reduce the input capacitance (reverse-bias the diode, a smaller diode), ${s.cfMode === 'manual' ? 'use a smaller feedback capacitor, ' : ''}or relax the bandwidth.`,
      ]), { solveFor: s.solveFor });
    }
    s.gbw = ha >= 0 || ha > -1e-12 ? 10 ** a : 10 ** brent(h, a, b, 1e-14);
  }
  s.cf = cfFor(s, s.rf, ci, rsh, s.gbw);
  const t: Tia = { rf: s.rf, cf: s.cf, ci, rsh, gbw: s.gbw };
  const { f0, q } = coeffs(t);
  const bw = f3dB(t);
  const target = s.solveFor === 'gbw' ? st.bw : null;
  s.bw = bw;
  const { fc, pm } = phaseMargin(t);
  const ngHf = s.cf > 0 ? 1 + ci / s.cf : Infinity;
  const peakDb = q > Math.SQRT1_2 ? -10 * Math.log10(1 - 1 / (4 * q * q)) + 20 * Math.log10(q) : 0;
  const fMax = s.fn == null ? Infinity : s.fn;
  const nin = { t, temp: tK, ishot: ip + s.idark, en: s.en, inoise: s.inoise };
  const v2 = integrate(nin, fMax);
  const vTot = Math.sqrt(NOISE_KEYS.reduce((a, k) => a + v2[k], 0));
  const vSig = ip * s.rf;
  const clipped = s.vout > s.vsw * (1 + 1e-12);
  const snr = dB(vSig / vTot);
  const inRms = vTot / s.rf;
  const fLowRef = Math.min(bw, fc) * 1e-3;
  const dLow = densities(nin, fLowRef);
  const inDens = Math.sqrt(NOISE_KEYS.reduce((a, k) => a + dLow[k], 0) / zt2(t, fLowRef));
  const nep = inDens / s.resp;
  const pMin = inRms / s.resp;

  const report: CalcReport = { ...emptyReport(ID), solveFor: s.solveFor };
  const { warnings, notes } = report;
  const item = (key: string, label: string, value: number | null, unit: string, display: string, extra: Partial<ResultItem> = {}): ResultItem => ({ key, label, value, unit, display, ...extra });
  const res: ResultItem[] = [];
  const sv = s.solveFor;
  if (sv === 'gbw') res.push(item('gbw', 'Required GBW', s.gbw, 'Hz', fHz(s.gbw), { symbol: 'GBW', solved: true, primary: true, note: `for ${fHz(target!, 3)} with ${s.cfMode === 'manual' ? 'the entered C_f' : s.cfMode === 'bw' ? 'a Butterworth C_f' : 'a 45° C_f'}` }));
  if (sv === 'rf') res.push(item('rf', 'Feedback resistor', s.rf, 'Ω', si(s.rf, 'Ω', 4), { symbol: 'R_f', solved: true, primary: true, note: `${si(s.vout, 'V', 3)} / ${si(ip, 'A', 3)}; E96 below: ${si(nearestBelow(s.rf), 'Ω', 3)}` }));
  if (sv !== 'rf') res.push(item('vout', 'Output at max power', s.vout, 'V', si(s.vout, 'V', 4), { symbol: 'V_out', solved: true, primary: sv === 'vout', note: `I_p·R_f = ${si(ip, 'A', 3)} × ${si(s.rf, 'Ω', 3)}` }));
  res.push(item('bw', 'Bandwidth (−3 dB)', bw, 'Hz', fHz(bw), { symbol: 'f_−3dB', solved: sv !== 'gbw', primary: true, note: `Q = ${q.toPrecision(3)}${peakDb > 0.01 ? `, ${peakDb.toFixed(2)} dB peaking` : ''}` }));
  res.push(item('cf', 'Feedback capacitor', s.cf, 'F', s.cf > 0 ? si(s.cf, 'F', 4) : '0 (none needed)', { symbol: 'C_f', solved: s.cfMode !== 'manual', primary: true, note: s.cf > 0 ? `nearest E12: ${si(nearestE(s.cf, 'E12'), 'F', 2)}` : 'the loop is damped without one' }));
  res.push(item('snr', 'SNR at max power', clipped ? null : snr, 'dB', clipped ? '— (output clips)' : `${snr.toFixed(1)} dB`, { tone: clipped ? 'fail' : '', symbol: 'SNR', primary: true, note: `${si(vSig, 'V', 3)} signal / ${si(vTot, 'V', 3)} rms noise` }));
  const gS = 'Signal';
  res.push(
    item('ip', 'Photocurrent at max power', ip, 'A', si(ip, 'A', 4), { symbol: 'I_p', group: gS, note: 'ℛ·P_opt' }),
    item('ci', 'Total input capacitance', ci, 'F', si(ci, 'F', 4), { symbol: 'C_i', group: gS, note: 'C_d + C_cm + C_diff + C_s' }),
    item('fz', 'Feedback corner', s.cf > 0 ? 1 / (2 * Math.PI * s.rf * s.cf) : null, 'Hz', s.cf > 0 ? fHz(1 / (2 * Math.PI * s.rf * s.cf), 3) : '—', { symbol: '1/(2πR_fC_f)', group: gS }),
  );
  const gT = 'Stability';
  res.push(
    item('pm', 'Phase margin', pm, '°', `${pm.toFixed(1)}°`, { symbol: 'φ_m', group: gT, tone: pm < 35 ? 'fail' : pm < 45 ? 'warn' : '' }),
    item('fc', 'Loop crossover', fc, 'Hz', fHz(fc, 3), { symbol: 'f_c', group: gT }),
    item('f0', 'Natural frequency', f0, 'Hz', fHz(f0, 3), { symbol: 'f₀ = √(GBW/(2πR_fC_t))', group: gT }),
    item('nghf', 'High-frequency noise gain', Number.isFinite(ngHf) ? ngHf : null, 'V/V', Number.isFinite(ngHf) ? `${ngHf.toPrecision(4)} V/V` : 'rises until f_c (no C_f)', { symbol: '1 + C_i/C_f', group: gT, tone: ngHf < s.gmin ? 'fail' : '' }),
    item('cfSboa', 'C_f, SBOA055 eq. 5 (for comparison)', cfSboa055(s.rf, ci, s.gbw), 'F', si(cfSboa055(s.rf, ci, s.gbw), 'F', 3), { group: gT, note: 'zero of 1/β on the open-loop line' }),
  );
  const gN = 'Noise';
  res.push(item('vn', 'Output noise (rms)', vTot, 'V', si(vTot, 'V', 4), { symbol: 'v_n,out', group: gN, note: s.fn == null ? 'over the whole TIA response' : `0 – ${fHz(s.fn, 3)}` }));
  for (const k of NOISE_KEYS) {
    if (k === 'rsh' && !Number.isFinite(rsh)) continue;
    res.push(item(`vn_${k}`, `  from ${NOISE_LABEL[k]}`, Math.sqrt(v2[k]), 'V', `${si(Math.sqrt(v2[k]), 'V', 3)} (${((100 * v2[k]) / (vTot * vTot)).toFixed(1)} %)`, { group: gN }));
  }
  res.push(
    item('inRms', 'Input-referred noise current', inRms, 'A', si(inRms, 'A', 3), { symbol: 'i_n,in', group: gN, note: 'v_n,out / R_f (rms)' }),
    item('inDens', 'Input noise density (low f)', inDens, 'A/√Hz', si(inDens, 'A/√Hz', 3), { group: gN }),
    item('nep', 'NEP (low f)', nep, 'W/√Hz', si(nep, 'W/√Hz', 3), { symbol: 'NEP', group: gN, note: 'input noise density / ℛ' }),
    item('pmin', 'Min. detectable power', pMin, 'W', si(pMin, 'W', 3), { symbol: 'P_min', group: gN, note: 'SNR = 1 over the noise bandwidth' }),
  );
  report.results = res;

  // ── warnings & notes
  if (clipped) warnings.push(`The output at max power (${si(s.vout, 'V', 3)}) is beyond the op-amp’s swing (${si(s.vsw, 'V', 3)}): it clips, so the SNR is not shown. Lower R_f to at most ${si(s.vsw / ip, 'Ω', 3)}, or reduce the light.`);
  if (ngHf < s.gmin) warnings.push(`The high-frequency noise gain (${ngHf.toPrecision(3)} V/V) is below the op-amp’s minimum stable gain (${s.gmin} V/V): the real part will ring or oscillate. Use a smaller C_f (at most ${si(ci / (s.gmin - 1), 'F', 3)}), add input capacitance, or choose a unity-gain-stable op-amp.`);
  if (pm < 35) warnings.push(`Phase margin is only ${pm.toFixed(0)}°: about ${peakDb.toFixed(1)} dB of peaking and a ringing step. Use a larger feedback capacitor (Butterworth gives ${si(cfButterworth(s.rf, ci, rsh, s.gbw), 'F', 3)}).`);
  if (s.cf > 0 && s.cf < 0.2e-12) notes.push(`C_f (${si(s.cf, 'F', 3)}) is in the range of a resistor’s own parasitic capacitance (0.05–0.2 pF for 0603/0805): the real bandwidth may be lower. Lay R_f out carefully, or split it in series parts.`);
  if (bw > 0.3 * s.gbw) warnings.push('The bandwidth is close to the op-amp’s GBW, where its higher poles (ignored by the single-pole model) set the response. Check the data sheet’s TIA plots or simulate.');
  if (vTot > 0 && Number.isFinite(ngHf) && v2.en / (vTot * vTot) > 0.5 && ngHf > 10) notes.push(`Op-amp e_n dominates through the noise gain 1 + C_i/C_f = ${ngHf.toPrecision(3)}: less input capacitance (reverse bias, a smaller diode, a lower-C_in op-amp) lowers the noise most.`);
  if ((4 * K_B_T(tK)) / s.rf > 2 * Q_E * ip) notes.push('R_f’s thermal noise current exceeds the signal’s shot noise: a larger R_f (more transimpedance gain) would improve the SNR if the swing allows.');
  if (s.fn != null && s.fn > 3 * bw) notes.push(`The noise bandwidth limit (${fHz(s.fn, 3)}) is well above the TIA’s ${fHz(bw, 3)}: the e_n noise between them still counts.`);
  notes.push('Single-pole op-amp model; e_n and i_n are white (no 1/f). Dark current flows through R_f too and shifts the zero-light output by I_d·R_f.');
  report.summary = `${s.opamp !== 'Custom' ? s.opamp : 'Op-amp'} · R_f ${si(s.rf, 'Ω', 3)} · C_f ${si(s.cf, 'F', 3)} · f₋₃dB ${fHz(bw, 3)} · SNR ${snr.toFixed(1)} dB`;
  report.details = { ip, ci, f0, q, fc, pm, ngHf, noise2: v2, vTot, state: s };
  report.graphs = [noiseGraph(nin, bw, s.fn), responseGraph(t, bw), stabilityGraph(t, fc, pm)];
  return report;
}

const K_B_T = (tK: number) => 1.380649e-23 * tK;

/** Largest E96 value not above x (so the output swing is not exceeded). */
const nearestBelow = (x: number): number => bracketE('E96', x)[0];

function logspace(a: number, b: number, k: number): number[] {
  return Array.from({ length: k }, (_, i) => a * (b / a) ** (i / (k - 1)));
}

function noiseGraph(n: { t: Tia; temp: number; ishot: number; en: number; inoise: number }, bw: number, fn: number | null): GraphSpec {
  const fs = logspace(bw / 1e4, Math.max(bw, n.t.gbw) * 30, 260);
  const d = fs.map((f) => densities(n, f));
  const series = NOISE_KEYS.filter((k) => d.some((x) => x[k] > 0)).map((k) => ({ label: NOISE_LABEL[k], x: fs, y: d.map((x) => Math.sqrt(x[k])), axis: 'v', color: NOISE_COLOR[k], width: 1.5 }));
  series.unshift({ label: 'Total', x: fs, y: d.map((x) => Math.sqrt(NOISE_KEYS.reduce((a, k) => a + x[k], 0))), axis: 'v', color: '#1f4e5f', width: 2.4 });
  const fsY = series.flatMap((s) => s.y).filter((y) => y > 0);
  const yMax = Math.max(...fsY);
  return {
    id: 'noise',
    title: 'Output noise density',
    subtitle: 'Each source referred to the output; e_n peaks with the noise gain 1 + C_i/C_f',
    x: { label: 'Frequency', unit: 'Hz', log: true },
    y: [{ id: 'v', label: 'Noise density', unit: 'V/√Hz', log: true, min: yMax * 1e-4 }],
    // a source that falls below the plotted floor ends there instead of running along it
    series: series.map((s) => {
      const keep = s.y.map((y, i) => (y >= yMax * 1e-4 ? i : -1)).filter((i) => i >= 0);
      return { ...s, x: keep.map((i) => s.x[i]), y: keep.map((i) => s.y[i]) };
    }).filter((s) => s.x.length > 1),
    vlines: [{ value: bw, label: `f₋₃dB`, color: '#9a8f7a', dash: [4, 4] }, ...(fn != null ? [{ value: fn, label: 'f_N', color: '#8b1e1e', dash: [4, 4] }] : [])],
  };
}

function responseGraph(t: Tia, bw: number): GraphSpec {
  const fs = logspace(bw / 1e3, Math.max(bw * 1e3, t.gbw * 3), 260);
  const ideal = fs.map((f) => (t.cf > 0 ? 10 * Math.log10((t.rf * t.rf) / (1 + (2 * Math.PI * f * t.rf * t.cf) ** 2)) : dB(t.rf)));
  return {
    id: 'response',
    title: 'Transimpedance vs frequency',
    subtitle: 'dashed: R_f ∥ C_f alone (an infinitely fast op-amp)',
    x: { label: 'Frequency', unit: 'Hz', log: true },
    y: [{ id: 'z', label: '|Z_T|', unit: 'dBΩ' }],
    series: [
      { label: 'R_f ∥ C_f only', x: fs, y: ideal, axis: 'z', color: '#9a8f7a', width: 1.3, dash: [5, 3] },
      { label: 'Closed loop', x: fs, y: fs.map((f) => 10 * Math.log10(zt2(t, f))), axis: 'z', color: '#1f4e5f', width: 2.2 },
    ],
    markers: [{ x: bw, y: dB(t.rf) - 3.0103, axis: 'z', label: fHz(bw, 3) }],
  };
}

function stabilityGraph(t: Tia, fc: number, pm: number): GraphSpec {
  const fs = logspace(fc / 1e5, Math.max(fc, t.gbw) * 30, 260);
  return {
    id: 'stability',
    title: 'Noise gain and open-loop gain',
    subtitle: `They cross at f_c with ${pm.toFixed(0)}° phase margin (single-pole op-amp)`,
    x: { label: 'Frequency', unit: 'Hz', log: true },
    y: [{ id: 'g', label: 'Gain', unit: 'dB' }],
    series: [
      { label: '|A_OL| = GBW/f', x: fs, y: fs.map((f) => dB(t.gbw / f)), axis: 'g', color: '#9a8f7a', width: 1.5, dash: [5, 3] },
      { label: 'Noise gain |1/β|', x: fs, y: fs.map((f) => dB(noiseGainMag(t, f))), axis: 'g', color: '#c47b17', width: 2.2 },
      { label: 'e_n → output', x: fs, y: fs.map((f) => 10 * Math.log10(enGain2(t, f))), axis: 'g', color: '#1f4e5f', width: 1.8 },
    ],
    markers: [{ x: fc, y: dB(loopGain(t, fc)[0] * noiseGainMag(t, fc)), axis: 'g', label: `f_c ${fHz(fc, 3)}` }],
  };
}

export const def: CalcDef<TiaState> = {
  id: ID,
  version: '0.1.1',
  method:
    'Photodiode TIA with a single-pole op-amp (A = 2π·GBW/s): exact second-order transimpedance R_f/(1 + b₁s + b₂s²) including C_i = C_d + C_cm + C_diff + C_s and R_sh; C_f for a Butterworth response in closed form or for 45° phase margin numerically (Graeme, Photodiode Amplifiers, 1996; TI SBOA055A, SBOA268B); output noise from R_f and R_sh thermal, shot 2q(I_p + I_d), i_n through |Z_T| and e_n through the noise gain, integrated over the response; NEP and SNR. The GBW solve inverts the same model with Brent’s method.',
  fields,
  defaults,
  solve: {
    default: 'rf',
    analysis: 'vout',
    options: [
      { key: 'rf', label: 'Feedback resistor for the output swing' },
      { key: 'vout', label: 'Output, bandwidth and noise from R_f (analysis)' },
      { key: 'gbw', label: 'Op-amp GBW for a target bandwidth' },
    ],
  },
  compute,
  examples: [
    { id: 'default', label: 'S5971 + OPA380, 20 µW → 4 V, Butterworth C_f', state: defaults() },
    { id: 'sboa268', label: 'TI SBOA268: 50 µA → 5 V, C_f = 150 pF, 1.2 MHz GBW (no op-amp noise)', state: { ...defaults(), solveFor: 'rf', popt: 50e-6, poptUnit: 'µW', resp: 1, pd: 'Custom', cd: 3e-12, idark: 0, rsh: null, opamp: 'Custom', gbw: 1.2e6, gbwUnit: 'MHz', en: 0, inoise: 0, ccm: 3e-12, cdiff: 0, gmin: 1, vsw: 13, vbias: 0, cs: 0, vout: 5, cfMode: 'manual', cf: 150e-12, cfUnit: 'pF' } },
    { id: 'bpw34-pv', label: 'BPW34 at 0 V (70 pF) + OPA380, 1 MΩ: e_n noise gain', state: { ...defaults(), solveFor: 'vout', pd: 'BPW34, 0 V (photovoltaic)', vbias: 0, cd: 70e-12, idark: 0, resp: 0.67, rsh: 1e9, rshUnit: 'GΩ', popt: 3e-6, rf: 1e6, rfUnit: 'MΩ', cfMode: 'bw' } },
    { id: 'opa657-fast', label: 'OPA657, 10 kΩ, 45° phase margin (decompensated part)', state: { ...defaults(), solveFor: 'vout', opamp: 'OPA657', gbw: 1.6e9, en: 4.8e-9, inoise: 1.3e-15, ccm: 4.5e-12, cdiff: 0.7e-12, gmin: 7, vsw: 3.5, pd: 'BPW34, 3 V reverse', vbias: 3, cd: 25e-12, idark: 2e-9, resp: 0.67, rf: 10e3, rfUnit: 'kΩ', popt: 200e-6, cfMode: 'pm45' } },
    { id: 'gbw-for-bw', label: 'GBW needed for 1 MHz with a 25 pF diode and 100 kΩ', state: { ...defaults(), solveFor: 'gbw', opamp: 'Custom', pd: 'BPW34, 3 V reverse', vbias: 3, cd: 25e-12, idark: 2e-9, resp: 0.67, rf: 100e3, rfUnit: 'kΩ', bw: 1e6, bwUnit: 'MHz', cfMode: 'bw' } },
  ],
};
