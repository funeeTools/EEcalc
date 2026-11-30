/** Load-cell amplifier — full-scale signal, in-amp gain to fill an ADC, counts per load, noise-free resolution, OIML scale intervals. DOM-free. */

import type { CalcDef, CalcReport, GraphSpec, ResultItem } from '@/core/calc/types';
import { InputError, emptyReport, errorReport, failReport } from '@/core/calc/types';
import { nearestE } from '@/core/eseries';
import type { FieldSpec } from '@/core/form/form';
import { si } from '@/core/units';
import { hexCode, readout } from '../wheatstone-bridge/model';
import { AMPS, type AmpKey, PP_RMS, classesFor, cornerHz, flickerK, gainFor, noise, rgFor } from './model';

export const ID = 'sensor/load-cell-amplifier';

export interface LoadCellState {
  solveFor: 'fill' | 'gain' | 'vex';
  cap: number;
  capUnit: string;
  /** Rated output, V/V */
  sens: number;
  sensUnit: string;
  rb: number;
  vex: number;
  load: number;
  loadUnit: string;
  amp: AmpKey;
  gain: number;
  en: number;
  enUnit: string;
  vpp: number;
  vppUnit: string;
  ratiometric: boolean;
  kref: number;
  vref: number;
  bits: number;
  adcRange: 'uni' | 'bi';
  adcNoise: number;
  adcNoiseUnit: string;
  /** Full-load signal as a fraction of the ADC’s positive range, % */
  fill: number;
  fH: number;
  fL: number;
  /** Verification scale interval e (kg); null = no scale check */
  e: number | null;
  eUnit: string;
}

export const defaults = (): LoadCellState => ({
  solveFor: 'fill',
  cap: 10,
  capUnit: 'kg',
  sens: 2e-3,
  sensUnit: 'mV/V',
  rb: 350,
  vex: 5,
  load: 5,
  loadUnit: 'kg',
  amp: 'hx711',
  gain: 128,
  en: 0,
  enUnit: 'nV/√Hz',
  vpp: 0,
  vppUnit: 'µV',
  ratiometric: true,
  kref: 0.5,
  vref: 2.5,
  bits: 24,
  adcRange: 'bi',
  adcNoise: 6.4e-6,
  adcNoiseUnit: 'µV',
  fill: 51.2,
  fH: 10,
  fL: 0.1,
  e: 1e-3,
  eUnit: 'g',
});

const U_MASS = { kg: 1, g: 1e-3, t: 1e3, lb: 0.45359237 };
const U_SENS = { 'mV/V': 1e-3, 'µV/V': 1e-6 };
const U_EN = { 'nV/√Hz': 1e-9, 'µV/√Hz': 1e-6 };
const U_UV = { 'µV': 1e-6, nV: 1e-9, mV: 1e-3 };

function applyAmp(v: AmpKey, s: Record<string, any>): void {
  const p = AMPS[v];
  if (!p) return;
  // every choice, the generic one included, brings its own noise figures (the generic ones are typical placeholders)
  const wasHx = s.adcNoise === AMPS.hx711.totalRms! * 128;
  s.en = p.en;
  s.vpp = p.vpp;
  // The HX711 data sheet gives total input noise (ADC included) at gain 128: entered as ADC noise at the PGA output.
  if (v === 'hx711') Object.assign(s, { gain: 128, ratiometric: true, kref: 0.5, bits: 24, adcRange: 'bi', adcNoise: p.totalRms! * 128, solveFor: 'fill' });
  else if (wasHx) s.adcNoise = 0;
}

const fields: FieldSpec[] = [
  {
    kind: 'section',
    title: 'Load cell',
    fields: [
      { kind: 'number', key: 'cap', symbol: 'W_max', label: 'Capacity', units: U_MASS, unitKey: 'capUnit', unitFamily: 'none', min: 1e-6, max: 1e7, limitNote: 'A load cell needs a positive rated capacity.', help: 'Rated capacity (Max of the scale), the load that gives the rated output.' },
      { kind: 'number', key: 'sens', symbol: 'C', label: 'Rated output', units: U_SENS, unitKey: 'sensUnit', unitFamily: 'none', min: 1e-6, max: 0.1, limitNote: 'Foil load cells give 1–3 mV/V; semiconductor cells up to about 100 mV/V. Zero would be no output at all.', help: 'Output at capacity per volt of excitation, from the calibration certificate (typically 1, 2 or 3 mV/V).' },
      { kind: 'number', key: 'rb', symbol: 'R_b', label: 'Bridge resistance', unit: 'Ω', min: 1, max: 1e6, help: 'Output resistance of the cell (typically 350 Ω or 1 kΩ). Sets the bridge’s thermal noise and the excitation current.' },
      { kind: 'number', key: 'vex', symbol: 'E', label: 'Excitation voltage', unit: 'V', solvable: true, min: 1e-3, max: 100, limitNote: 'A bridge needs a positive excitation; load cells are rated up to about 15–20 V.',
        // With a ratiometric reference the excitation cancels out of the fill; solving for it fixes the reference at its present value first.
        onSolve: (_s, root) => {
          if (root.ratiometric) Object.assign(root, { ratiometric: false, vref: root.kref * root.vex });
          root.solveFor = 'vex';
        }, help: 'Voltage across the cell’s excitation leads (sensed at the cell with 6-wire connection).' },
      { kind: 'number', key: 'load', symbol: 'W', label: 'Applied load', units: U_MASS, unitKey: 'loadUnit', unitFamily: 'none', min: -1e7, max: 1e7, help: 'A load to follow through the chain to an ADC code.' },
    ],
  },
  {
    kind: 'section',
    title: 'Amplifier',
    fields: [
      { kind: 'select', key: 'amp', label: 'Amplifier', options: (Object.keys(AMPS) as AmpKey[]).map((k) => ({ value: k, label: k === 'hx711' ? 'HX711 (PGA + 24-bit ADC)' : AMPS[k].label })), apply: (v: AmpKey, s) => applyAmp(v, s), help: 'A preset fills the noise from its data sheet and gives the gain resistor for its gain equation. The HX711 has a fixed-gain PGA (32, 64, 128) and its own ADC.' },
      { kind: 'number', key: 'gain', symbol: 'G', label: 'Gain', suffix: 'V/V', solvable: true, min: 1e-3, max: 1e7, help: 'Differential gain from the cell to the ADC input.' },
      { kind: 'number', key: 'en', symbol: 'e_n', label: 'Noise density', units: U_EN, unitKey: 'enUnit', unitFamily: 'none', min: 0, max: 1e-5, visible: (s) => s.amp !== 'hx711', help: 'Input voltage noise density in the flat (white) region, referred to the input at high gain.' },
      { kind: 'number', key: 'vpp', symbol: 'v_pp', label: '0.1–10 Hz noise', units: U_UV, unitKey: 'vppUnit', unitFamily: 'none', min: 0, max: 1e-3, visible: (s) => s.amp !== 'hx711', help: 'Peak-to-peak input noise from 0.1 to 10 Hz, from the data sheet. Sets the 1/f noise; 0 = white noise only.' },
    ],
  },
  {
    kind: 'section',
    title: 'ADC',
    fields: [
      { kind: 'toggle', key: 'ratiometric', label: 'Reference from excitation', on: 'Ratiometric', off: 'Fixed', apply: (v, _s, root) => { if (v && root.solveFor === 'vex') root.solveFor = 'fill'; }, help: 'Ratiometric: the ADC reference is derived from the excitation, so excitation drift cancels and the reading depends only on the load.' },
      { kind: 'number', key: 'kref', symbol: 'k', label: 'Reference / excitation', min: 0.01, max: 10, visible: (s) => s.ratiometric, help: 'V_ref = k·E. The HX711’s ±0.5·AVDD/G input range is k = 0.5 with the excitation equal to AVDD.' },
      { kind: 'number', key: 'vref', symbol: 'V_ref', label: 'ADC reference', unit: 'V', min: 1e-3, max: 100, visible: (s) => !s.ratiometric },
      { kind: 'number', key: 'bits', symbol: 'N', label: 'ADC resolution', suffix: 'bit', integer: true, min: 1, max: 32 },
      { kind: 'select', key: 'adcRange', label: 'ADC input range', options: [{ value: 'bi', label: '± V_ref' }, { value: 'uni', label: '0 … V_ref' }], help: 'The load uses the positive half of a bipolar range.' },
      { kind: 'number', key: 'adcNoise', symbol: 'σ_ADC', label: 'ADC noise (rms)', units: U_UV, unitKey: 'adcNoiseUnit', unitFamily: 'none', min: 0, max: 1, help: 'Rms noise at the ADC input at your data rate, from its data sheet (quantisation is added separately). For the HX711 this holds its total input noise × 128.' },
      { kind: 'number', key: 'fill', symbol: 'η_FS', label: 'Full-load fill', suffix: '%', solvable: true, min: 1e-6, max: 1e8, help: 'Full-load signal after the gain as a share of the ADC’s positive range. Leave 10–20 % headroom for overload and offset.' },
    ],
  },
  {
    kind: 'section',
    title: 'Noise band and scale',
    fields: [
      { kind: 'number', key: 'fH', symbol: 'f_H', label: 'Noise bandwidth', unit: 'Hz', min: 1e-3, max: 1e6, help: 'Equivalent noise bandwidth of the filter and data rate (brick wall). A first-order RC filter has 1.57 × its −3 dB frequency.' },
      { kind: 'number', key: 'fL', symbol: 'f_L', label: 'Low-frequency limit', unit: 'Hz', min: 1e-6, max: 1e5, help: 'Lowest frequency that counts as noise: about 1/(time between tare operations). Data sheets use 0.1 Hz.' },
      { kind: 'number', key: 'e', symbol: 'e', label: 'Scale interval', units: U_MASS, unitKey: 'eUnit', unitFamily: 'none', optional: true, zeroHint: 'none', min: 1e-9, max: 1e6, help: 'Verification scale interval e of the scale (OIML R 76). Leave blank to skip the scale check.' },
    ],
  },
];

const fV = (v: number, d = 4) => si(v, 'V', d);
function fM(kg: number, d = 4): string {
  const a = Math.abs(kg);
  if (a !== 0 && a < 1) return `${+(kg * 1e3).toPrecision(d)} g`;
  if (a >= 1e3) return `${+(kg / 1e3).toPrecision(d)} t`;
  return `${+kg.toPrecision(d)} kg`;
}

/** OIML R 76-1 4.2.2.1: the scale interval is 1, 2 or 5 × 10ᵏ (here tested in grams, which covers kg and t too). */
export function r76Form(eGram: number): boolean {
  const k = Math.floor(Math.log10(eGram) + 1e-9);
  const m = eGram / 10 ** k;
  return [1, 2, 5, 10].some((x) => Math.abs(m / x - 1) < 1e-6);
}
/** Nearest allowed interval below or at e (kg in, kg out). */
function nearestR76(eKg: number): number {
  const g = eKg * 1e3;
  const k = Math.floor(Math.log10(g) + 1e-9);
  const m = g / 10 ** k;
  return ((m >= 5 ? 5 : m >= 2 ? 2 : 1) * 10 ** k) / 1e3;
}

function num(name: string, v: unknown): number {
  if (typeof v !== 'number' || !Number.isFinite(v)) throw new InputError(`${name} is not a number.`, [`${name} needs a finite number.`]);
  return v;
}

export function compute(st: LoadCellState): CalcReport {
  try {
    return run(st);
  } catch (e) {
    return { ...errorReport(ID, e), solveFor: st.solveFor };
  }
}

function run(st: LoadCellState): CalcReport {
  const s: LoadCellState = { ...st };
  const preset = AMPS[s.amp] ?? AMPS.generic;
  const cap = num('Capacity', s.cap);
  const sens = num('Rated output', s.sens);
  const rb = num('Bridge resistance', s.rb);
  const bits = Math.round(num('ADC resolution', s.bits));
  const fH = num('Noise bandwidth', s.fH);
  const fL = num('Low-frequency limit', s.fL);
  if (!(cap > 0) || !(sens > 0) || !(rb > 0)) throw new InputError('Capacity, rated output and bridge resistance must be more than 0.', ['A load cell is described by a positive capacity, a positive rated output in mV/V and its bridge resistance.']);
  if (!(fH > fL))
    throw new InputError(`The noise bandwidth (${si(fH, 'Hz', 3)}) must be above the low-frequency limit (${si(fL, 'Hz', 3)}).`, [
      'Noise is counted between a low-frequency limit (set by how often the scale is tared) and the bandwidth of the filter and data rate.',
      { eq: 'σ² = K × ln(f_H / f_L) + e_n² × (f_H − f_L)' },
      'Raise the bandwidth or lower the low-frequency limit (0.1 Hz is the data-sheet convention).',
    ]);
  const en = s.amp === 'hx711' ? 0 : num('Noise density', s.en);
  const vpp = s.amp === 'hx711' ? 0 : num('0.1–10 Hz noise', s.vpp);
  const adcRms = num('ADC noise', s.adcNoise);
  const range = s.adcRange === 'uni' ? 'uni' : 'bi';
  const vrefOf = (vex: number) => (s.ratiometric ? num('Reference / excitation', s.kref) * vex : num('ADC reference', s.vref));

  // ── solve: fill = G·C·E / V_ref (positive range)
  switch (s.solveFor) {
    case 'fill': {
      const g = num('Gain', s.gain);
      const vex = num('Excitation voltage', s.vex);
      s.fill = ((g * sens * vex) / vrefOf(vex)) * 100;
      break;
    }
    case 'gain': {
      const vex = num('Excitation voltage', s.vex);
      const fill = num('Full-load fill', s.fill) / 100;
      s.gain = (fill * vrefOf(vex)) / (sens * vex);
      break;
    }
    case 'vex': {
      const g = num('Gain', s.gain);
      const fill = num('Full-load fill', s.fill) / 100;
      // Reached only through the API or a saved state: the ◎ button and the ratiometric toggle switch the reference to
      // Fixed / the solve to the fill first (the mode-switch harness’s low round-trip flag for this case is expected).
      if (s.ratiometric)
        return failReport(
          ID,
          'The excitation cannot set the fill while the ADC reference follows the excitation.',
          [
            'With a ratiometric reference both the load-cell signal and the ADC reference are proportional to the excitation, so it cancels:',
            { eq: 'fill = G × C × E / (k × E) = G × C / k' },
            `Here the fill is fixed at ${+((g * sens) / s.kref * 100).toPrecision(4)} % whatever the excitation. Solve for the gain instead, or switch the reference to Fixed.`,
          ],
          { solveFor: s.solveFor },
        );
      s.vex = (fill * vrefOf(1)) / (g * sens);
      break;
    }
    default:
      throw new InputError(`Unknown solve-for choice "${String(s.solveFor)}".`, ['Click ◎ beside the gain, the excitation or the full-load fill.']);
  }

  const vex = s.vex;
  const g = s.gain;
  const vref = vrefOf(vex);
  const vfs = sens * vex;
  const fill = s.fill / 100;
  const ro = readout((vfs * num('Applied load', s.load)) / cap, g, vref, bits, range);
  const roFs = readout(vfs, g, vref, bits, range);
  const k = flickerK(en, vpp);
  const nz = noise(en, k, fL, fH, rb, g, adcRms, roFs.lsb);
  const nfCounts = vfs / (PP_RMS * nz.total);
  const nfBits = Math.log2(nfCounts);
  const effBits = Math.log2(vfs / nz.total);
  const countsFull = (g * vfs) / roFs.lsb;
  const countsPerKg = countsFull / cap;
  const nfLoad = cap / nfCounts;
  const iEx = vex / rb;

  const report: CalcReport = { ...emptyReport(ID), solveFor: s.solveFor };
  const it = (key: string, label: string, value: number | string | null, unit: string, display: string, extra: Partial<ResultItem> = {}): ResultItem => ({ key, label, value, unit, display, ...extra });
  const R: ResultItem[] = [];
  if (s.solveFor === 'gain') R.push(it('gain', 'Gain', g, 'V/V', `${+g.toPrecision(5)} V/V`, { symbol: 'G', solved: true, primary: true, note: `${(20 * Math.log10(g)).toFixed(1)} dB` }));
  if (s.solveFor === 'vex') R.push(it('vex', 'Excitation voltage', vex, 'V', fV(vex, 5), { symbol: 'E', solved: true, primary: true, note: `${si(iEx, 'A', 3)} into ${si(rb, 'Ω', 3)}` }));
  if (s.solveFor === 'fill') R.push(it('fill', 'Full-load fill', s.fill, '%', `${+s.fill.toPrecision(4)} %`, { symbol: 'η_FS', solved: true, primary: true, tone: fill > 1 ? 'fail' : fill > 0.9 ? 'warn' : '', note: `of the ADC’s positive range` }));
  R.push(
    it('vfs', 'Full-scale signal', vfs, 'V', fV(vfs, 4), { primary: true, symbol: 'V_FS', note: `C × E · ${fV(vfs / cap, 3)}/kg` }),
    it('nfCounts', 'Noise-free resolution', nfCounts, '', `${Math.round(nfCounts).toLocaleString('en-US')} counts`, { primary: true, note: `${nfBits.toFixed(1)} bits · ${fM(nfLoad, 3)} p-p` }),
  );
  let eKg: number | null = null;
  let nDiv = 0;
  if (s.e != null) {
    eKg = num('Scale interval', s.e);
    if (!(eKg > 0)) throw new InputError('Scale interval must be more than 0.', ['Leave the box blank to skip the scale check.']);
    nDiv = cap / eKg;
    const noiseE = (PP_RMS * nz.total) / (vfs / nDiv);
    R.push(it('nDiv', 'Scale divisions', nDiv, '', `n = ${+nDiv.toPrecision(5)}`, { primary: true, note: `noise ${noiseE.toPrecision(2)} e p-p`, tone: noiseE > 1 ? 'warn' : '' }));
  }
  // amplifier
  const rg = rgFor(preset, g);
  if (preset.b != null) {
    if (rg != null) {
      const rgE = nearestE(rg, 'E96');
      const gE = gainFor(preset, rgE);
      R.push(
        it('rg', 'Gain resistor', rg, 'Ω', si(rg, 'Ω', 4), { group: 'Amplifier', symbol: 'R_G', note: `${preset.label}: G = ${preset.a} + ${si(preset.b!, 'Ω', 3)}/R_G` }),
        it('rgE96', 'Nearest E96', rgE, 'Ω', `${si(rgE, 'Ω', 3)} → G = ${+gE.toPrecision(5)}`, { group: 'Amplifier', note: `fill ${+(((gE * vfs) / vref) * 100).toPrecision(4)} %` }),
      );
    } else R.push(it('rg', 'Gain resistor', null, 'Ω', 'not possible', { group: 'Amplifier', tone: 'warn', note: `${preset.label} gain is at least ${preset.a}` }));
  }
  if (preset.gains) {
    const ok = preset.gains.filter((x) => x <= g * (1 + 1e-9));
    const pick = ok.length ? ok[ok.length - 1] : preset.gains[0];
    R.push(it('pgaGain', 'PGA setting', pick, 'V/V', `${pick}`, { group: 'Amplifier', note: `fill ${+(((pick * vfs) / vref) * 100).toPrecision(4)} %`, tone: pick !== g ? 'warn' : '' }));
  }
  R.push(
    it('vAmpFs', 'Output at full load', g * vfs, 'V', fV(g * vfs, 4), { group: 'Amplifier', symbol: 'G·V_FS', tone: fill > 1 ? 'fail' : '' }),
    it('iEx', 'Excitation current', iEx, 'A', si(iEx, 'A', 3), { group: 'Amplifier', note: `${si(vex * iEx, 'W', 3)} in the cell` }),
  );
  // ADC
  R.push(
    it('vref', 'ADC reference', vref, 'V', fV(vref, 4), { group: 'ADC', symbol: 'V_ref', note: s.ratiometric ? `${+s.kref.toPrecision(4)} × E` : 'fixed' }),
    it('lsbIn', 'LSB at the cell', roFs.lsbIn, 'V', fV(roFs.lsbIn, 4), { group: 'ADC' }),
    it('countsFull', 'Counts at full load', countsFull, '', Math.round(countsFull).toLocaleString('en-US'), { group: 'ADC' }),
    it('countsPerKg', 'Counts per kg', countsPerKg, '1/kg', `${+countsPerKg.toPrecision(5)} /kg`, { group: 'ADC', note: `${fM(1 / countsPerKg, 3)} per count` }),
    it('code', 'Code at applied load', ro.code, '', `${ro.code} (${hexCode(ro.code, bits)})`, { group: 'ADC', tone: ro.clipped ? 'fail' : '', note: `${fV(ro.vAmp, 4)} at the ADC` }),
  );
  // noise
  R.push(
    it('noiseRms', 'Total input noise', nz.total, 'V', `${fV(nz.total, 3)} rms`, { group: 'Noise (input-referred)', note: `${fV(nz.total * PP_RMS, 3)} p-p` }),
    it('noiseWhite', 'Amplifier, white', nz.white, 'V', fV(nz.white, 3), { group: 'Noise (input-referred)' }),
    it('noiseFlicker', 'Amplifier, 1/f', nz.flicker, 'V', fV(nz.flicker, 3), { group: 'Noise (input-referred)', note: en > 0 && k > 0 ? `corner ≈ ${si(cornerHz(en, k), 'Hz', 2)}` : k > 0 ? '1/f only' : 'none' }),
    it('noiseBridge', 'Bridge thermal', nz.bridge, 'V', fV(nz.bridge, 3), { group: 'Noise (input-referred)', note: `4kTR_b at 25 °C` }),
    it('noiseAdc', 'ADC and quantisation ÷ G', nz.adc, 'V', fV(nz.adc, 3), { group: 'Noise (input-referred)' }),
    it('effBits', 'Effective resolution', effBits, 'bit', `${effBits.toFixed(2)} bits`, { group: 'Noise (input-referred)', note: 'log₂(V_FS/σ)' }),
  );
  if (eKg != null) {
    const du = vfs / nDiv;
    const eForm = r76Form(eKg * 1e3);
    const cls = eForm ? classesFor(eKg * 1e3, nDiv) : [];
    R.push(
      it('eGram', 'Scale interval', eKg, 'kg', fM(eKg, 4), { group: 'Scale (OIML R 76)', symbol: 'e' }),
      it('du', 'Signal per interval', du, 'V', `${si(du, 'V', 3)}/e`, { group: 'Scale (OIML R 76)', symbol: 'Δu', note: 'at the cell, C × E / n', tone: du < 1e-6 ? 'warn' : '' }),
      it('countsPerE', 'ADC counts per e', countsFull / nDiv, '', (countsFull / nDiv).toPrecision(4), { group: 'Scale (OIML R 76)' }),
      it('classes', 'Accuracy class (Table 3)', cls.join(', ') || 'none', '', cls.length ? cls.join(', ') : eForm ? 'none fits' : 'e not 1, 2 or 5 × 10ᵏ', { group: 'Scale (OIML R 76)', note: 'from e and n only', tone: cls.length ? '' : 'warn' }),
    );
  }
  report.results = R;

  const w = report.warnings;
  if (fill > 1) w.push(`At full load the amplifier output (${fV(g * vfs, 3)}) exceeds the ADC range (${fV(vref, 3)}): the top ${((1 - 1 / fill) * 100).toFixed(0)} % of the capacity clips. Lower the gain to about ${+((0.85 * vref) / vfs).toPrecision(3)}.`);
  else if (fill > 0.9) w.push(`The full-load signal fills ${(fill * 100).toFixed(0)} % of the ADC range: little headroom for overload, tare offset and the cell’s zero balance (typically ±1–2 % of rated output). Aim for 80–90 %.`);
  if (ro.clipped && fill <= 1) w.push('The applied load drives the ADC past its range: the code is clipped.');
  if (s.load > cap) w.push(`The applied load (${fM(s.load, 3)}) is above the capacity (${fM(cap, 3)}).`);
  if (rg == null && preset.b != null) w.push(`The ${preset.label} cannot go below a gain of ${preset.a}. Use a lower-gain stage or attenuate.`);
  if (preset.gains && !preset.gains.includes(+g.toPrecision(12))) w.push(`The ${preset.label} only offers gains of ${preset.gains.join(', ')}. The results use G = ${+g.toPrecision(4)}; the PGA setting row gives the fill with the nearest gain below.`);
  if (s.amp === 'hx711' && s.gain !== 128) w.push('The HX711 noise figure (50 nV rms) is specified at gain 128 and 10 samples/s; at other gains and rates it is higher.');
  if (eKg != null && (PP_RMS * nz.total) / (vfs / nDiv) > 1) w.push(`Peak-to-peak noise is ${((PP_RMS * nz.total) / (vfs / nDiv)).toFixed(2)} scale intervals, so the display would flicker. Lower the noise bandwidth (filter or average), raise the excitation, or use a coarser interval.`);
  if (eKg != null && !r76Form(eKg * 1e3)) w.push(`A scale interval of ${fM(eKg, 4)} is not allowed for a verified scale: OIML R 76 (4.2.2.1) requires 1, 2 or 5 × 10ᵏ of the unit shown, such as ${fM(nearestR76(eKg), 3)}. The resolution figures still hold; the accuracy class is not given.`);
  if (eKg != null && vfs / nDiv < 1e-6) w.push(`Only ${si(vfs / nDiv, 'V', 3)} per scale interval reaches the indicator. OIML R 76 (C.3.1.1) calls 1 µV/e and below very low: offset drift and thermal EMFs become hard to keep under one interval.`);
  if (vex > 15) w.push(`${fV(vex, 3)} is above the maximum excitation of most load cells (often 15 V; 5–10 V recommended). Check the cell’s data sheet.`);
  report.notes.push('Ideal gain and ADC transfer; offset, gain drift, creep and amplifier output swing are not modelled. Noise specs of in-amps are referred to the input at high gain; at low gain the output stage adds noise.');
  if (s.amp !== 'generic') report.notes.push(`Preset: ${preset.source}.`);

  report.summary = `${fM(cap, 4)} at ${+(sens * 1e3).toPrecision(4)} mV/V · ${fV(vfs, 3)} full scale · G ${+g.toPrecision(4)} · ${Math.round(nfCounts).toLocaleString('en-US')} noise-free counts`;
  report.details = { vfs, vref, noise: nz, k, nfCounts, countsFull, readout: ro, rg };
  report.graphs = graphs(s, vfs, vref, bits, range, en, k, fL, fH, rb, adcRms, cap);
  return report;
}

function graphs(s: LoadCellState, vfs: number, vref: number, bits: number, range: 'uni' | 'bi', en: number, k: number, fL: number, fH: number, rb: number, adcRms: number, cap: number): GraphSpec[] {
  const gClip = vref / vfs;
  const gs = Array.from({ length: 141 }, (_, i) => Math.max(1, gClip / 1e3) * 10 ** ((i / 140) * Math.log10(Math.max(10, (3 * gClip) / Math.max(1, gClip / 1e3)))));
  const lsb = readout(1, 1, vref, bits, range).lsb;
  const nf = (g: number) => vfs / (PP_RMS * noise(en, k, fL, fH, rb, g, adcRms, lsb).total);
  const g1: GraphSpec = {
    id: 'resolution-vs-gain',
    title: 'Resolution vs gain',
    x: { label: 'Gain G', unit: 'V/V', log: true },
    y: [{ id: 'n', label: 'Noise-free counts over full load', unit: '', log: true }],
    series: [{ label: 'Noise-free counts', x: gs, y: gs.map(nf), axis: 'n', width: 2.2 }],
    vlines: [
      { value: s.gain, label: `G = ${+s.gain.toPrecision(3)}`, color: '#1f4e5f' },
      { value: gClip, label: 'ADC full', color: '#8b1e1e', dash: [4, 4] },
    ],
    hlines: s.e != null && s.e > 0 ? [{ value: cap / s.e, label: 'n', axis: 'n', color: '#9a8f7a', dash: [3, 3] }] : [],
  };
  const bws = Array.from({ length: 121 }, (_, i) => fL * 1.001 * 10 ** ((i / 120) * Math.log10(Math.max(1e3, (fH * 100) / fL) )));
  const parts = bws.map((f) => noise(en, k, fL, f, rb, s.gain, adcRms, lsb));
  const pos = (v: number) => Math.max(v, 1e-15);
  const g2: GraphSpec = {
    id: 'noise-vs-bandwidth',
    title: 'Noise vs bandwidth',
    subtitle: `Input-referred, from ${si(fL, 'Hz', 2)}, at G = ${+s.gain.toPrecision(3)}`,
    x: { label: 'Noise bandwidth f_H', unit: 'Hz', log: true },
    y: [{ id: 'v', label: 'Rms noise', unit: 'V', log: true }],
    series: [
      { label: 'Total', x: bws, y: parts.map((p) => pos(p.total)), axis: 'v', width: 2.4, color: '#1f4e5f' },
      { label: 'Amp white', x: bws, y: parts.map((p) => pos(p.white)), axis: 'v', width: 1.3, color: '#c47b17', dash: [5, 3] },
      { label: 'Amp 1/f', x: bws, y: parts.map((p) => pos(p.flicker)), axis: 'v', width: 1.3, color: '#6b5b95', dash: [5, 3] },
      { label: 'Bridge 4kTR', x: bws, y: parts.map((p) => pos(p.bridge)), axis: 'v', width: 1.3, color: '#2f7d4f', dash: [2, 3] },
      { label: 'ADC ÷ G', x: bws, y: parts.map((p) => pos(p.adc)), axis: 'v', width: 1.3, color: '#9a8f7a', dash: [2, 3] },
    ],
    vlines: [{ value: fH, label: `f_H = ${si(fH, 'Hz', 3)}`, color: '#1f4e5f' }],
  };
  const ws = Array.from({ length: 121 }, (_, i) => (1.2 * cap * i) / 120);
  const top = readout(vfs, s.gain, vref, bits, range).codeMax;
  const g3: GraphSpec = {
    id: 'code-vs-load',
    title: 'Code vs load',
    x: { label: 'Load W', unit: 'kg' },
    y: [{ id: 'c', label: 'ADC code', unit: '' }],
    series: [{ label: 'ADC code', x: ws, y: ws.map((w) => readout((vfs * w) / cap, s.gain, vref, bits, range).code), axis: 'c', width: 2.2 }],
    hlines: [{ value: top, label: 'full scale', axis: 'c', color: '#8b1e1e', dash: [4, 4] }],
    vlines: [{ value: cap, label: 'capacity', color: '#9a8f7a', dash: [3, 3] }],
    markers: s.load >= 0 && s.load <= 1.2 * cap ? [{ x: s.load, y: readout((vfs * s.load) / cap, s.gain, vref, bits, range).code, axis: 'c', label: `${readout((vfs * s.load) / cap, s.gain, vref, bits, range).code}` }] : [],
  };
  return [g1, g2, g3];
}

export const def: CalcDef<LoadCellState> = {
  id: ID,
  version: '0.1.1',
  method:
    'Full-scale signal C·E; fill = G·C·E/V_ref with ratiometric or fixed reference; in-amp gain equations and noise from the TI INA128/INA129 (SBOS051), INA125 (SBOS060), INA333 (SBOS445) and HX711 data sheets; noise = white + 1/f fitted to the 0.1–10 Hz p-p spec (6.6 p-p/rms, ADI MT-048) + 4kTR + ADC/G; noise-free counts V_FS/(6.6σ); accuracy classes and Δu = V_FS/n from OIML R 76-1:2006 Table 3 and C.1.5.',
  fields,
  defaults,
  solve: {
    default: 'fill',
    analysis: 'fill',
    options: [
      { key: 'fill', label: 'Fill from gain and excitation (analysis)' },
      { key: 'gain', label: 'Gain for a target fill' },
      { key: 'vex', label: 'Excitation for a target fill (fixed reference)' },
    ],
  },
  compute,
  examples: [
    { id: 'hx711', label: '10 kg, 2 mV/V cell on an HX711 (gain 128, 10 SPS), e = 1 g', state: defaults() },
    { id: 'ina128', label: '50 kg platform cell, 2 mV/V, 10 V: INA128 gain for 85 % of a 24-bit ADC', state: { ...defaults(), solveFor: 'gain', cap: 50, sens: 2e-3, vex: 10, load: 20, amp: 'ina128', gain: 100, en: 8e-9, vpp: 0.2e-6, ratiometric: true, kref: 0.25, bits: 24, adcRange: 'bi', adcNoise: 0.5e-6, fill: 85, fH: 10, e: 5e-3 } },
    { id: 'ina125', label: '500 kg S-beam, 3 mV/V, INA125 at 5 V into a 16-bit 0–4.096 V ADC (solve gain)', state: { ...defaults(), solveFor: 'gain', cap: 500, sens: 3e-3, vex: 5, load: 250, amp: 'ina125', gain: 200, en: 38e-9, vpp: 0.8e-6, ratiometric: false, vref: 4.096, bits: 16, adcRange: 'uni', adcNoise: 0, fill: 85, fH: 10, e: 0.1 } },
    { id: 'ina333', label: '5 kg bar cell, 1 mV/V, INA333 at 3.3 V ratiometric, 1 Hz bandwidth', state: { ...defaults(), solveFor: 'gain', cap: 5, sens: 1e-3, vex: 3.3, load: 1, amp: 'ina333', gain: 500, en: 50e-9, vpp: 1e-6, ratiometric: true, kref: 1, bits: 24, adcRange: 'uni', adcNoise: 1e-6, fill: 80, fH: 1, e: 1e-3 } },
    { id: 'vex', label: 'Excitation to reach 80 % of a fixed 2.5 V reference at gain 200 (generic in-amp)', state: { ...defaults(), solveFor: 'vex', amp: 'generic', gain: 200, en: 10e-9, vpp: 0.3e-6, ratiometric: false, vref: 2.5, bits: 24, adcRange: 'bi', adcNoise: 0.5e-6, fill: 80, e: 2e-3 } },
  ],
};
