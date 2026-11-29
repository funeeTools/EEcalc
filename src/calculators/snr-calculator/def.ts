/** SNR calculator — definition (inputs, solve-for, report). DOM-free. */

import { invert } from '@/core/calc/solve';
import type { CalcDef, CalcReport, ErrorDetailItem, GraphSpec, ResultItem } from '@/core/calc/types';
import { InputError, failReport } from '@/core/calc/types';
import type { FieldSpec } from '@/core/form/form';
import { si } from '@/core/units';
import { U_FREQ, U_OHM } from '@/core/unitsets';
import { K_B, T0, db, dbmToW, enobOf, metricOffset, metrics, noiseForms, noisePower, scalesWithB, shannon, wToDbm, type LinkMetrics, type NoiseForm, type NoiseValue } from './model';

const ID = 'signal/snr-calculator';

export type OtherForm = 'dbm' | 'v' | 'dbmhz' | 'vhz';
export interface Contribution {
  name: string;
  form: OtherForm;
  p: number;
  v: number;
  d: number;
  e: number;
}

export interface SnrState {
  solveFor: 'snr' | 'sig' | 'noise' | 'bw';
  /** which form of the target the user types when solving */
  targetAs: keyof LinkMetrics;
  snr: number;
  ebn0: number;
  cn0: number;
  esn0: number;
  sigAs: 'dbm' | 'w' | 'v';
  sDbm: number;
  sW: number;
  sV: number;
  noiseAs: NoiseForm;
  nf: number;
  ts: number;
  nDbm: number;
  nV: number;
  nD: number;
  nE: number;
  others: Contribution[];
  bw: number;
  bwUnit: string;
  rb: number;
  rbUnit: string;
  bps: number;
  r: number;
  rUnit: string;
}

const item = (name: string, form: OtherForm, p: number): Contribution => ({ name, form, p, v: 0, d: p, e: 0 });

/**
 * A 1 MHz receiver channel: −90 dBm signal, 6 dB noise figure from a 290 K source, plus LO reciprocal mixing
 * (−112 dBm) and the ADC’s noise floor referred to the antenna (−170 dBm/Hz). QPSK at 1.5 Mb/s.
 */
export const defaults = (): SnrState => {
  const s: SnrState = {
    solveFor: 'snr',
    targetAs: 'snr',
    snr: 15,
    ebn0: 13,
    cn0: 75,
    esn0: 16,
    sigAs: 'dbm',
    sDbm: -90,
    sW: 1e-12,
    sV: 7.07e-6,
    noiseAs: 'nf',
    nf: 6,
    ts: 290,
    nDbm: -108,
    nV: 0,
    nD: -168,
    nE: 0,
    others: [item('Reciprocal mixing', 'dbm', -112), { ...item('ADC noise floor', 'dbmhz', -110), d: -170 }],
    bw: 1e6,
    bwUnit: 'MHz',
    rb: 1.5e6,
    rbUnit: 'Mb/s',
    bps: 2,
    r: 50,
    rUnit: 'Ω',
  };
  syncState(s);
  return s;
};

const U_RATE: Record<string, number> = { 'Mb/s': 1e6, 'kb/s': 1e3, 'b/s': 1, 'Gb/s': 1e9 };
const NOISE_FORMS = [
  { value: 'nf', label: 'Noise figure (kT₀BF)' },
  { value: 'dbm', label: 'Power in B (dBm)' },
  { value: 'v', label: 'Voltage in B (V rms)' },
  { value: 'dbmhz', label: 'Density (dBm/Hz)' },
  { value: 'vhz', label: 'Density (V/√Hz)' },
];
const OTHER_FORMS = NOISE_FORMS.slice(1);

const targetIsSolved = (form: keyof LinkMetrics) => (_s: any, root: any) => root.solveFor === 'snr' || root.targetAs !== form;
const targetField = (key: keyof LinkMetrics, symbol: string, label: string, suffix: string, min: number, max: number, help: string): FieldSpec => ({
  kind: 'number', key, symbol, label, suffix, min, max, solvable: true,
  solvedWhen: targetIsSolved(key),
  onSolve: (_s, root) => (root.solveFor = 'snr'),
  onUnsolve: (_s, root) => {
    if (root.solveFor === 'snr') root.solveFor = 'sig';
    root.targetAs = key;
    // a target form that cannot change with B cannot be met by solving B: solve the signal instead
    if (root.solveFor === 'bw' && !dependsOnB(root, key)) root.solveFor = 'sig';
  },
  help,
});
const usesV = (root: any) => root.sigAs === 'v' || root.noiseAs === 'v' || root.noiseAs === 'vhz' || (root.others ?? []).some((o: Contribution) => o.form === 'v' || o.form === 'vhz');
const sigSolved = (_s: any, root: any) => root.solveFor === 'sig';
const noiseSolved = (_s: any, root: any) => root.solveFor === 'noise';
const setSolve = (k: SnrState['solveFor']) => (_s: any, root: any) => (root.solveFor = k);

/**
 * ◎ on the bandwidth: the SNR depends on B only through densities, C/N0-type ratios only through fixed powers.
 * If the current target form cannot depend on B, switch it to one that does (its value is already consistent),
 * so the click gives an answer instead of an error (§5a).
 */
function dependsOnB(root: any, form: string): boolean {
  const forms: string[] = [root.noiseAs, ...(root.others ?? []).map((o: Contribution) => o.form)];
  return form === 'snr' ? forms.some((f) => scalesWithB(f as NoiseForm)) : forms.some((f) => !scalesWithB(f as NoiseForm));
}
function solveBw(_s: any, root: any): void {
  root.solveFor = 'bw';
  if (!dependsOnB(root, root.targetAs)) root.targetAs = root.targetAs === 'snr' ? 'cn0' : 'snr';
}

const otherFields: FieldSpec[] = [
  { kind: 'text', key: 'name', label: 'Name', maxLength: 32 },
  { kind: 'select', key: 'form', label: 'Given as', structural: true, options: OTHER_FORMS },
  { kind: 'number', key: 'p', symbol: 'N', label: 'Power in B', suffix: 'dBm', min: -400, max: 100, visible: (s) => s.form === 'dbm', help: 'Noise power inside the noise bandwidth B, in dBm. It does not change with B.' },
  { kind: 'number', key: 'v', symbol: 'v_n', label: 'Voltage in B (rms)', unit: 'V', min: 0, max: 1e7, visible: (s) => s.form === 'v', help: 'RMS noise voltage inside the noise bandwidth B, across the impedance R. 0 = none.' },
  { kind: 'number', key: 'd', symbol: 'N₀', label: 'Density', suffix: 'dBm/Hz', min: -450, max: 50, visible: (s) => s.form === 'dbmhz', help: 'White noise density, dBm per hertz. Its power grows with B (−174 dBm/Hz is kT₀ at 290 K).' },
  { kind: 'number', key: 'e', symbol: 'e_n', label: 'Density', unit: 'V/√Hz', min: 0, max: 1, visible: (s) => s.form === 'vhz', help: 'White noise voltage density across R (an op-amp’s e_n, a resistor’s √(4kTR)). Its power grows with B. 0 = none.' },
];

const fields: FieldSpec[] = [
  {
    kind: 'section',
    title: 'Signal-to-noise',
    fields: [
      targetField('snr', 'SNR', 'Signal-to-noise ratio', 'dB', -1000, 1000, 'S/N in the noise bandwidth B, as a power ratio. When solving, type the target here or in one of the other three forms.'),
      targetField('ebn0', 'E_b/N₀', 'Energy per bit / N₀', 'dB', -1200, 1200, 'Energy per bit over the noise density: SNR + 10·log10(B/R_b). What BER curves are plotted against.'),
      targetField('cn0', 'C/N₀', 'Carrier / noise density', 'dB-Hz', -1200, 1200, 'Carrier power over the noise density, independent of any bandwidth choice: SNR + 10·log10(B).'),
      targetField('esn0', 'E_s/N₀', 'Energy per symbol / N₀', 'dB', -1200, 1200, 'Energy per symbol: E_b/N₀ + 10·log10(k) for k bits per symbol. Equals the SNR in a noise bandwidth equal to the symbol rate.'),
    ],
  },
  {
    kind: 'section',
    title: 'Signal',
    fields: [
      { kind: 'select', key: 'sigAs', label: 'Signal given as', structural: true, options: [{ value: 'dbm', label: 'Power (dBm)' }, { value: 'w', label: 'Power (W)' }, { value: 'v', label: 'Voltage (V rms)' }] },
      { kind: 'number', key: 'sDbm', symbol: 'S', label: 'Signal power', suffix: 'dBm', min: -300, max: 100, solvable: true, solvedWhen: sigSolved, onSolve: setSolve('sig'), visible: (_s, r) => r.sigAs === 'dbm', help: 'Signal (carrier) power at the same point as the noise, e.g. at the receiver input. When solved: the level that meets the target.' },
      { kind: 'number', key: 'sW', symbol: 'S', label: 'Signal power', unit: 'W', min: 1e-33, max: 1e7, solvable: true, solvedWhen: sigSolved, onSolve: setSolve('sig'), visible: (_s, r) => r.sigAs === 'w', limitNote: 'A signal power of 0 W has no signal-to-noise ratio (minus infinity dB).', help: 'Signal power in watts. When solved: the level that meets the target.' },
      { kind: 'number', key: 'sV', symbol: 'V_s', label: 'Signal voltage (rms)', unit: 'V', min: 1e-18, max: 1e7, solvable: true, solvedWhen: sigSolved, onSolve: setSolve('sig'), visible: (_s, r) => r.sigAs === 'v', limitNote: 'A signal voltage of 0 V has no signal-to-noise ratio (minus infinity dB).', help: 'RMS signal voltage across the impedance R (the same node as the noise voltages). When solved: the level that meets the target.' },
    ],
  },
  {
    kind: 'section',
    title: 'Main noise',
    fields: [
      { kind: 'select', key: 'noiseAs', label: 'Noise given as', structural: true, options: NOISE_FORMS },
      { kind: 'number', key: 'nf', symbol: 'NF', label: 'Noise figure', suffix: 'dB', min: 0, max: 100, solvable: true, solvedWhen: noiseSolved, onSolve: setSolve('noise'), visible: (_s, r) => r.noiseAs === 'nf', limitNote: 'A noise figure below 0 dB would mean the receiver removes noise from the source, which no amplifier can do.', help: 'Receiver noise figure, input-referred. The noise is k·B·(T_s + (F − 1)·290 K): kT₀B·F when the source is at 290 K. When solved: the highest NF that meets the target.' },
      { kind: 'number', key: 'ts', symbol: 'T_s', label: 'Source temperature', suffix: 'K', min: 0, max: 1e6, visible: (_s, r) => r.noiseAs === 'nf', limitNote: 'Temperatures are absolute (kelvin) and cannot be below 0 K.', help: 'Noise temperature of the source (antenna or generator). 290 K is the standard reference; a sky-pointing antenna may be 20–100 K. °C + 273.15.' },
      { kind: 'number', key: 'nDbm', symbol: 'N', label: 'Noise power in B', suffix: 'dBm', min: -400, max: 100, solvable: true, solvedWhen: noiseSolved, onSolve: setSolve('noise'), visible: (_s, r) => r.noiseAs === 'dbm', help: 'Noise power inside the noise bandwidth B. It does not change with B. When solved: the most noise that meets the target.' },
      { kind: 'number', key: 'nV', symbol: 'v_n', label: 'Noise voltage (rms)', unit: 'V', min: 1e-25, max: 1e7, solvable: true, solvedWhen: noiseSolved, onSolve: setSolve('noise'), visible: (_s, r) => r.noiseAs === 'v', limitNote: 'With no noise the signal-to-noise ratio is infinite: enter the noise you expect, however small.', help: 'RMS noise voltage inside B, across R. When solved: the most noise that meets the target.' },
      { kind: 'number', key: 'nD', symbol: 'N₀', label: 'Noise density', suffix: 'dBm/Hz', min: -450, max: 50, solvable: true, solvedWhen: noiseSolved, onSolve: setSolve('noise'), visible: (_s, r) => r.noiseAs === 'dbmhz', help: 'White noise density in dBm/Hz; −174 dBm/Hz is kT₀ at 290 K. When solved: the highest density that meets the target.' },
      { kind: 'number', key: 'nE', symbol: 'e_n', label: 'Noise density', unit: 'V/√Hz', min: 1e-25, max: 1, solvable: true, solvedWhen: noiseSolved, onSolve: setSolve('noise'), visible: (_s, r) => r.noiseAs === 'vhz', limitNote: 'With no noise the signal-to-noise ratio is infinite: enter the noise you expect, however small.', help: 'White noise voltage density across R. When solved: the highest density that meets the target.' },
    ],
  },
  {
    kind: 'section',
    title: 'Other noise (uncorrelated)',
    fields: [
      {
        kind: 'list',
        key: 'others',
        addLabel: 'Add noise source',
        minItems: 0,
        maxItems: 8,
        itemTitle: (s, i) => `${i + 2} · ${s.name || 'Noise'}`,
        create: (prev) => (prev ? { ...structuredClone(prev), name: 'Noise' } : item('Noise', 'dbm', -120)),
        fields: [{ kind: 'group', fields: otherFields }],
      },
    ],
  },
  {
    kind: 'section',
    title: 'Bandwidth & link',
    fields: [
      { kind: 'number', key: 'bw', symbol: 'B', label: 'Noise bandwidth', units: U_FREQ, unitKey: 'bwUnit', min: 1, max: 1e12, solvable: true, onSolve: solveBw, limitNote: 'The noise bandwidth must be positive: densities are multiplied by it and the metrics divide by it.', help: 'Equivalent noise bandwidth of the channel filter (about 1.1× the 3 dB bandwidth for a few-pole filter). Densities and the noise figure scale with it. When solved: the bandwidth that meets the target.' },
      { kind: 'number', key: 'rb', symbol: 'R_b', label: 'Bit rate', units: U_RATE, unitKey: 'rbUnit', unitFamily: 'none', min: 1, max: 1e12, limitNote: 'The bit rate must be positive: E_b/N₀ divides the carrier power by it.', help: 'Information bit rate, for E_b/N₀ (include coding overhead if you want E_b per coded bit).' },
      { kind: 'number', key: 'bps', symbol: 'k', label: 'Bits per symbol', suffix: 'bit', integer: true, min: 1, max: 20, help: 'log2 of the constellation size: 1 BPSK, 2 QPSK, 4 16-QAM, 6 64-QAM, 8 256-QAM. Sets E_s/N₀ and the symbol rate.' },
      { kind: 'number', key: 'r', symbol: 'R', label: 'Impedance', units: U_OHM, unitKey: 'rUnit', min: 1e-3, max: 1e9, visible: (_s, root) => usesV(root), limitNote: 'Power is V²/R, so the impedance must be positive.', help: 'Resistance across which the voltages are measured (system impedance, 50 Ω in RF). Used only to turn voltages into powers.' },
    ],
  },
];

// ── conversions shared by sync and compute ─────────────────────────────────────────────────────────
const sigPower = (s: SnrState) => (s.sigAs === 'dbm' ? dbmToW(s.sDbm) : s.sigAs === 'w' ? s.sW : (s.sV * s.sV) / s.r);
const mainNoise = (s: SnrState): NoiseValue => ({ form: s.noiseAs, p: s.nDbm, v: s.nV, d: s.nD, e: s.nE, nf: s.nf, ts: s.ts });
const otherNoise = (o: Contribution): NoiseValue => ({ form: o.form, p: o.p, v: o.v, d: o.d, e: o.e });
const fin = (x: unknown): x is number => typeof x === 'number' && Number.isFinite(x);

/** Limits of the boxes, so the forms kept in sync never show a value a box would refuse. */
const LIM: Record<string, [number, number]> = { sDbm: [-300, 100], sW: [1e-33, 1e7], sV: [1e-18, 1e7], nDbm: [-400, 100], nV: [1e-25, 1e7], nD: [-450, 50], nE: [1e-25, 1], nf: [0, 100], p: [-400, 100], v: [0, 1e7], d: [-450, 50], e: [0, 1] };
const clampTo = (k: string, v: number) => Math.min(LIM[k][1], Math.max(LIM[k][0], v));

/**
 * Keep the forms that are not being typed equal to the one that is, so a "given as" switch keeps the answer.
 * Only an extreme value (one that another form's box cannot show, e.g. 1 MV across 1 mΩ) is clamped to that box.
 */
function syncState(s: SnrState): void {
  if (!(s.bw > 0) || !(s.r > 0) || !fin(s.bw) || !fin(s.r)) return;
  const S = fin(s.sDbm) && fin(s.sW) && fin(s.sV) ? sigPower(s) : NaN;
  if (S > 0 && Number.isFinite(S)) {
    if (s.sigAs !== 'dbm') s.sDbm = clampTo('sDbm', wToDbm(S));
    if (s.sigAs !== 'w') s.sW = clampTo('sW', S);
    if (s.sigAs !== 'v') s.sV = clampTo('sV', Math.sqrt(S * s.r));
  }
  const N = noisePower(mainNoise(s), s.bw, s.r);
  if (N > 0 && Number.isFinite(N)) {
    const f = noiseForms(N, s.bw, s.r, fin(s.ts) ? s.ts : T0);
    if (s.noiseAs !== 'dbm') s.nDbm = clampTo('nDbm', f.p);
    if (s.noiseAs !== 'v') s.nV = clampTo('nV', f.v);
    if (s.noiseAs !== 'dbmhz') s.nD = clampTo('nD', f.d);
    if (s.noiseAs !== 'vhz') s.nE = clampTo('nE', f.e);
    // a noise below the source's own k·T_s·B has no noise figure; keep the last one
    if (s.noiseAs !== 'nf' && f.nf != null) s.nf = clampTo('nf', f.nf);
  }
  for (const o of s.others ?? []) {
    const P = noisePower(otherNoise(o), s.bw, s.r);
    if (!(P >= 0) || !Number.isFinite(P)) continue;
    if (P === 0) {
      if (o.form === 'v') o.e = 0;
      if (o.form === 'vhz') o.v = 0;
      continue;
    }
    const f = noiseForms(P, s.bw, s.r, T0);
    if (o.form !== 'dbm') o.p = clampTo('p', f.p);
    if (o.form !== 'v') o.v = clampTo('v', f.v);
    if (o.form !== 'dbmhz') o.d = clampTo('d', f.d);
    if (o.form !== 'vhz') o.e = clampTo('e', f.e);
  }
  if (s.solveFor !== 'snr' && fin(s[s.targetAs]) && fin(s.rb) && s.rb > 0 && s.bps >= 1) {
    const snr = s[s.targetAs] - metricOffset(s.targetAs, s.bw, s.rb, s.bps);
    const m = metrics(snr, s.bw, s.rb, s.bps);
    for (const k of ['snr', 'ebn0', 'cn0', 'esn0'] as const) if (k !== s.targetAs) s[k] = m[k];
  }
}

const LABEL: Record<string, string> = {
  snr: 'Signal-to-noise ratio', ebn0: 'Energy per bit / N₀', cn0: 'Carrier / noise density', esn0: 'Energy per symbol / N₀',
  sDbm: 'Signal power', sW: 'Signal power', sV: 'Signal voltage (rms)', nf: 'Noise figure', ts: 'Source temperature', nDbm: 'Noise power in B', nV: 'Noise voltage (rms)', nD: 'Noise density', nE: 'Noise density',
  bw: 'Noise bandwidth', rb: 'Bit rate', bps: 'Bits per symbol', r: 'Impedance',
};
const METRIC_NAME: Record<keyof LinkMetrics, string> = { snr: 'SNR', ebn0: 'Eb/N0', cn0: 'C/N0', esn0: 'Es/N0' };
const METRIC_UNIT: Record<keyof LinkMetrics, string> = { snr: 'dB', ebn0: 'dB', cn0: 'dB-Hz', esn0: 'dB' };
const mDb = (v: number, u = 'dB') => `${v.toFixed(2).replace('-', '−')} ${u}`;
const dbm = (p: number) => `${wToDbm(p).toFixed(1).replace('-', '−')} dBm`;
const SUM_EQ = { eq: 'N_total = N₁ + N₂ + … (uncorrelated noises add in power)' };
const SNR_EQ = { eq: 'SNR = S / N_total,   E_b/N₀ = SNR + 10 log₁₀(B / R_b),   C/N₀ = SNR + 10 log₁₀(B)' };

export function compute(st: SnrState): CalcReport {
  const s: SnrState = { ...st, others: (st.others ?? []).map((o) => ({ ...o })) };
  const solving = s.solveFor !== 'snr';
  // ── validation (§5b)
  const need = ['bw', 'rb', 'bps', 'r', ...(solving ? [s.targetAs] : [])];
  if (s.solveFor !== 'sig') need.push(s.sigAs === 'dbm' ? 'sDbm' : s.sigAs === 'w' ? 'sW' : 'sV');
  if (s.solveFor !== 'noise') need.push(...(s.noiseAs === 'nf' ? ['nf', 'ts'] : [{ dbm: 'nDbm', v: 'nV', dbmhz: 'nD', vhz: 'nE' }[s.noiseAs]]));
  else if (s.noiseAs === 'nf') need.push('ts');
  for (const k of need) if (!fin((s as any)[k])) throw new InputError(`${LABEL[k]} is not a number.`, [`${LABEL[k]} needs a finite number, such as −90, 1M or 50.`]);
  if (!(s.bw > 0)) throw new InputError('Noise bandwidth must be more than 0.', ['Noise densities are multiplied by the noise bandwidth to give a power, and C/N₀ and E_b/N₀ are worked out from it. Enter the equivalent noise bandwidth of the channel filter.']);
  if (!(s.rb > 0)) throw new InputError('Bit rate must be more than 0.', ['E_b/N₀ is the carrier power divided by the bit rate and the noise density, so the bit rate must be positive.']);
  if (!(s.r > 0)) throw new InputError('Impedance must be more than 0.', ['Voltages are turned into powers with P = V²/R, which needs a positive resistance.']);
  if (!Number.isInteger(s.bps) || s.bps < 1) throw new InputError('Bits per symbol must be a whole number of at least 1.', ['A symbol carries a whole number of bits: 1 for BPSK, 2 for QPSK, 4 for 16-QAM.']);
  if (s.solveFor !== 'sig' && s.sigAs !== 'dbm' && !((s.sigAs === 'w' ? s.sW : s.sV) > 0))
    throw new InputError(`${LABEL[s.sigAs === 'w' ? 'sW' : 'sV']} must be more than 0.`, ['With no signal there is no signal-to-noise ratio to work out. Enter the signal level at the point where the noise is given.']);
  if (s.noiseAs === 'nf' && s.ts < 0) throw new InputError('Source temperature cannot be below 0 K.', ['Noise temperatures are absolute: 0 K is a noiseless source, 290 K the standard reference.']);
  if (s.solveFor !== 'noise') {
    if (s.noiseAs === 'nf' && s.nf < 0) throw new InputError('Noise figure cannot be below 0 dB.', ['A noise figure of 0 dB is a noiseless receiver. Below that it would have to remove noise from the source, which no amplifier can do.']);
    if ((s.noiseAs === 'v' || s.noiseAs === 'vhz') && !((s.noiseAs === 'v' ? s.nV : s.nE) > 0))
      throw new InputError(`${LABEL[s.noiseAs === 'v' ? 'nV' : 'nE']} must be more than 0.`, ['The main noise must be some noise, however small; with none the SNR is infinite. To leave it out, give it as a very low power instead.']);
  }
  s.others.forEach((o, i) => {
    const k = o.form === 'dbm' ? 'p' : o.form === 'v' ? 'v' : o.form === 'dbmhz' ? 'd' : 'e';
    const name = `Noise source ${i + 2}${o.name ? ` (${o.name})` : ''}`;
    if (!fin(o[k])) throw new InputError(`${name} is not a number.`, ['Enter its level in the chosen form, or remove it from the list.']);
    if ((k === 'v' || k === 'e') && o[k] < 0) throw new InputError(`${name} cannot be negative.`, ['RMS voltages and densities are never negative. Enter 0 to leave it out.']);
  });

  const warnings: string[] = [];
  const notes: string[] = [];
  const fail = (why: string, detail: ErrorDetailItem[]) => failReport(ID, why, detail, { solveFor: s.solveFor });
  const target = solving ? s[s.targetAs] : NaN;
  const tName = solving ? `The ${METRIC_NAME[s.targetAs]} target (${mDb(target, METRIC_UNIT[s.targetAs])})` : '';

  // noise as a function of the bandwidth: main noise plus the others
  const mainAt = (bw: number) => noisePower(mainNoise(s), bw, s.r);
  const othersAt = (bw: number) => s.others.map((o) => noisePower(otherNoise(o), bw, s.r));
  const sumOthers = (bw: number) => othersAt(bw).reduce((a, b) => a + b, 0);

  if (s.solveFor === 'sig') {
    const N = mainAt(s.bw) + sumOthers(s.bw);
    const snrT = target - metricOffset(s.targetAs, s.bw, s.rb, s.bps);
    const S = N * 10 ** (snrT / 10);
    writeSig(s, S);
  } else if (s.solveFor === 'noise') {
    const S = sigPower(s);
    const snrT = target - metricOffset(s.targetAs, s.bw, s.rb, s.bps);
    const nAllow = S / 10 ** (snrT / 10);
    const rest = sumOthers(s.bw);
    const n1Now = mainAt(s.bw);
    // ◎ from the analysis of a main noise far below the others: the target is the present total to rounding,
    // and the difference nAllow − rest is lost in rounding. Keep the main noise as it is.
    const metNow = Math.abs(n1Now + rest - nAllow) <= 1e-9 * nAllow && n1Now < 1e-6 * rest;
    if (!metNow && !(nAllow > rest * (1 + 1e-12)))
      return fail(`The other noise sources (${dbm(rest)}) already use up the noise the target allows (${dbm(nAllow)}).`, [
        'The noise powers add, so the main noise can only have what is left once the other sources are counted:',
        SUM_EQ,
        `${tName} with this signal allows ${dbm(nAllow)} of noise in ${si(s.bw, 'Hz', 4)} in total, and the other sources already add up to ${dbm(rest)}.`,
        'To fix it, lower the target, raise the signal, narrow the bandwidth, or reduce or remove one of the other noise sources.',
      ]);
    const n1 = metNow ? n1Now : nAllow - rest;
    if (s.noiseAs === 'nf') {
      const src = K_B * s.ts * s.bw;
      if (n1 < src * (1 - 1e-12))
        return fail(`Even a noiseless receiver gets more noise from the source (${dbm(src)} at ${+s.ts.toPrecision(4)} K) than the target leaves for it (${dbm(n1)}).`, [
          'A receiver with a noise figure of 0 dB adds no noise of its own, but the source still delivers its thermal noise:',
          { eq: 'N = k × B × (T_s + (F − 1) × 290 K)' },
          `With F = 1 that is k × ${+s.ts.toPrecision(4)} K × ${si(s.bw, 'Hz', 4)} = ${dbm(src)}, more than the ${dbm(n1)} the target leaves for the main noise.`,
          'To fix it, lower the target, raise the signal, narrow the bandwidth, or use a colder source.',
        ]);
    }
    writeNoise(s, n1);
  } else if (s.solveFor === 'bw') {
    const S = sigPower(s);
    const metricAt = (bw: number) => db(S / (mainAt(bw) + sumOthers(bw))) + metricOffset(s.targetAs, bw, s.rb, s.bps);
    // summed separately (not as a difference), so a tiny density next to a large fixed power still counts
    const part = (grows: boolean, bw: number) => (scalesWithB(s.noiseAs) === grows ? mainAt(bw) : 0) + s.others.reduce((a, o) => a + (scalesWithB(o.form) === grows ? noisePower(otherNoise(o), bw, s.r) : 0), 0);
    const fixed = (bw: number) => part(false, bw);
    const dens = (bw: number) => part(true, bw); // the part that grows with B
    if (s.targetAs === 'snr' && dens(1) === 0)
      return fail('The SNR does not depend on the bandwidth here: every noise source is given as a fixed power.', [
        'A noise given as a power in B (dBm or V rms) is taken as already measured in the bandwidth, so changing B does not change it. Only densities and the noise figure grow with B.',
        'To fix it, give at least one noise source as a density (dBm/Hz or V/√Hz) or a noise figure, or solve for the signal or the noise instead.',
      ]);
    if (s.targetAs !== 'snr' && fixed(1) === 0)
      return fail(`The ${METRIC_NAME[s.targetAs]} does not depend on the bandwidth here: every noise source is a density.`, [
        'C/N₀, E_b/N₀ and E_s/N₀ divide the noise by the bandwidth, so a noise that grows in proportion to B cancels out: they are set by the signal and the noise density alone.',
        `To fix it, give the target as an SNR (which does depend on B), or solve for the signal or the noise instead.`,
      ]);
    const lo = 1;
    const hi = 1e12;
    // ◎ from the analysis makes the present value the target: when the ratio barely depends on B (a tiny
    // density next to a large fixed power) the root is lost in rounding, so keep the present bandwidth
    const metHere = Math.abs(metricAt(s.bw) - target) <= 1e-9 * Math.max(1, Math.abs(target));
    const r = metHere ? { ok: true, roots: [s.bw] } : invert(metricAt, target, { lo, hi, log: true, samples: 240 });
    if (!r.ok) {
      const best = s.targetAs === 'snr' ? metricAt(lo) : metricAt(hi);
      const reach = s.targetAs === 'snr' ? 'even in a 1 Hz bandwidth' : 'even in a 1 THz bandwidth';
      if (target > best)
        return fail(`${tName} is above what these noise sources allow ${reach} (${mDb(best, METRIC_UNIT[s.targetAs])}).`, [
          s.targetAs === 'snr'
            ? 'A narrower bandwidth lets less of the density-type noise through, but the noise given as a fixed power stays, so the SNR cannot rise above signal over that fixed noise.'
            : `A wider bandwidth spreads the fixed-power noise thinner per hertz, but the density-type noise stays, so the ${METRIC_NAME[s.targetAs]} cannot rise above what the signal over that density gives.`,
          SNR_EQ,
          'To fix it, lower the target, raise the signal, or reduce the noise.',
        ]);
      const worst = s.targetAs === 'snr' ? metricAt(hi) : metricAt(lo);
      return fail(`${tName} is already met at every bandwidth from 1 Hz to 1 THz (it is at least ${mDb(worst, METRIC_UNIT[s.targetAs])}).`, [
        'The bandwidth is solved as the value where the target is just met. Here the signal is strong enough that no bandwidth in the range brings the ratio down to the target.',
        'To fix it, raise the target, or solve for the most noise or the least signal instead.',
      ]);
    }
    s.bw = r.roots[0];
  }

  // ── forward analysis at the (solved) state
  const S = sigPower(s);
  const contrib = [{ name: s.noiseAs === 'nf' ? 'Receiver (NF)' : 'Main noise', p: mainAt(s.bw), main: true }, ...s.others.map((o, i) => ({ name: o.name || `Noise ${i + 2}`, p: noisePower(otherNoise(o), s.bw, s.r), main: false }))];
  const N = contrib.reduce((a, c) => a + c.p, 0);
  if (!(N > 0))
    return fail('The total noise is zero, so the signal-to-noise ratio is infinite.', ['Every noise source is set to zero. Enter at least one noise level, however small.']);
  const snr = db(S / N);
  const m = metrics(snr, s.bw, s.rb, s.bps);
  const dom = contrib.reduce((a, c) => (c.p > a.p ? c : a), contrib[0]);
  const rs = s.rb / s.bps;
  const cap = shannon(snr, s.bw);
  const tn = N / (K_B * s.bw);

  // ── warnings
  if (m.ebn0 < 10 * Math.log10(Math.LN2)) warnings.push(`E_b/N₀ is ${mDb(m.ebn0)}, below the Shannon limit of −1.59 dB: no code can carry ${si(s.rb, 'b/s', 3)} reliably at this signal level. Raise the signal or lower the bit rate.`);
  else if (s.rb > cap) warnings.push(`The bit rate (${si(s.rb, 'b/s', 3)}) is above the Shannon capacity of this channel (${si(cap, 'b/s', 3)}): it cannot be carried error-free in ${si(s.bw, 'Hz', 3)}. Widen the bandwidth, raise the SNR or lower the bit rate.`);
  if (rs > s.bw * 1.0000001) notes.push(`The symbol rate (${si(rs, 'Bd', 3)}) is above the noise bandwidth: a matched filter for it needs at least B ≈ R_s, so E_s/N₀ (the SNR in B = R_s) is the more useful figure.`);
  if (s.noiseAs === 'nf' && s.nf > 30) notes.push('A noise figure above 30 dB is unusual for a receiver: check that it is not a gain or a loss.');

  // ── results
  const it = (key: string, label: string, value: number | string | null, unit: string, display: string, extra: Partial<ResultItem> = {}): ResultItem => ({ key, label, value, unit, display, ...extra });
  const metricItem = (k: keyof LinkMetrics, label: string, symbol: string, extra: Partial<ResultItem>) =>
    it(k, label, m[k], METRIC_UNIT[k], mDb(m[k], METRIC_UNIT[k]), { symbol, solved: !solving || s.targetAs !== k, ...extra });
  const primary: ResultItem[] = [];
  if (s.solveFor === 'sig') {
    const key = s.sigAs === 'dbm' ? 'sDbm' : s.sigAs === 'w' ? 'sW' : 'sV';
    const val = (s as any)[key] as number;
    primary.push(it(key, s.sigAs === 'v' ? 'Signal voltage needed' : 'Signal power needed', val, s.sigAs === 'dbm' ? 'dBm' : s.sigAs === 'w' ? 'W' : 'V', s.sigAs === 'dbm' ? dbm(S) : si(val, s.sigAs === 'w' ? 'W' : 'V', 4), { symbol: s.sigAs === 'v' ? 'V_s' : 'S', solved: true, primary: true, note: s.sigAs === 'dbm' ? si(S, 'W', 4) : dbm(S) }));
  } else if (s.solveFor === 'noise') {
    const key = { nf: 'nf', dbm: 'nDbm', v: 'nV', dbmhz: 'nD', vhz: 'nE' }[s.noiseAs];
    const val = (s as any)[key] as number;
    const disp = s.noiseAs === 'nf' ? mDb(val) : s.noiseAs === 'dbm' ? `${val.toFixed(2).replace('-', '−')} dBm` : s.noiseAs === 'dbmhz' ? `${val.toFixed(2).replace('-', '−')} dBm/Hz` : si(val, s.noiseAs === 'v' ? 'V' : 'V/√Hz', 4);
    primary.push(it(key, s.noiseAs === 'nf' ? 'Max noise figure' : 'Max main noise', val, { nf: 'dB', dbm: 'dBm', v: 'V', dbmhz: 'dBm/Hz', vhz: 'V/√Hz' }[s.noiseAs], disp, { symbol: { nf: 'NF', dbm: 'N', v: 'v_n', dbmhz: 'N₀', vhz: 'e_n' }[s.noiseAs], solved: true, primary: true, note: `main noise ${dbm(contrib[0].p)} in B` }));
  } else if (s.solveFor === 'bw') {
    primary.push(it('bw', s.targetAs === 'snr' ? 'Max noise bandwidth' : 'Min noise bandwidth', s.bw, 'Hz', si(s.bw, 'Hz', 4), { symbol: 'B', solved: true, primary: true, note: `for ${METRIC_NAME[s.targetAs]} ${mDb(target, METRIC_UNIT[s.targetAs])}` }));
  }
  primary.push(metricItem('snr', 'SNR', 'SNR', { primary: true, note: `in ${si(s.bw, 'Hz', 3)}` }));
  primary.push(metricItem('ebn0', 'Eb/N0', 'E_b/N₀', { primary: true, note: `at ${si(s.rb, 'b/s', 3)}` }));
  primary.push(it('limitedBy', 'Limited by', dom.name, '', dom.name, { primary: true, note: `${((dom.p / N) * 100).toFixed(0)} % of the noise power` }));
  const gL = 'Link metrics';
  const gS = 'Signal';
  const gN = 'Total noise in B';
  const gB = 'Noise budget (power in B)';
  const rest: ResultItem[] = [
    metricItem('cn0', 'C/N0', 'C/N₀', { group: gL }),
    metricItem('esn0', 'Es/N0', 'E_s/N₀', { group: gL, note: `${s.bps} bit/symbol` }),
    it('rs', 'Symbol rate', rs, 'Bd', si(rs, 'Bd', 4), { symbol: 'R_s', group: gL }),
    it('eff', 'Spectral efficiency', s.rb / s.bw, 'b/s/Hz', `${+(s.rb / s.bw).toPrecision(4)} b/s/Hz`, { symbol: 'R_b/B', group: gL }),
    it('capacity', 'Shannon capacity', cap, 'b/s', si(cap, 'b/s', 4), { symbol: 'C', group: gL, note: 'B·log₂(1 + SNR)' }),
    it('enob', 'ENOB equivalent', enobOf(snr), 'bit', `${enobOf(snr).toFixed(2)} bits`, { symbol: 'ENOB', group: gL, note: '(SNR − 1.76)/6.02' }),
    it('sigDbm', 'Signal power', wToDbm(S), 'dBm', dbm(S), { symbol: 'S', group: gS }),
    it('sigW', 'Signal power', S, 'W', si(S, 'W', 4), { symbol: 'S', group: gS }),
    it('sigV', 'Signal voltage', Math.sqrt(S * s.r), 'V', si(Math.sqrt(S * s.r), 'V', 4), { symbol: 'V_s', group: gS, note: `rms across ${si(s.r, 'Ω', 3)}` }),
    it('noiseDbm', 'Noise power', wToDbm(N), 'dBm', dbm(N), { symbol: 'N', group: gN }),
    it('noiseV', 'Noise voltage', Math.sqrt(N * s.r), 'V', si(Math.sqrt(N * s.r), 'V', 4), { symbol: 'v_n', group: gN, note: `rms across ${si(s.r, 'Ω', 3)}` }),
    it('n0', 'Noise density', wToDbm(N / s.bw), 'dBm/Hz', `${wToDbm(N / s.bw).toFixed(2).replace('-', '−')} dBm/Hz`, { symbol: 'N₀', group: gN }),
    it('tn', 'Noise temperature', tn, 'K', si(tn, 'K', 4), { symbol: 'T_n', group: gN, note: 'N/(kB)' }),
    it('overKt0b', 'Above kT₀B', db(tn / T0), 'dB', mDb(db(tn / T0)), { group: gN, note: `kT₀B = ${dbm(K_B * T0 * s.bw)}` }),
  ];
  contrib.forEach((c, i) => rest.push(it(`share${i}`, c.name, c.p / N, '', `${dbm(c.p)} · ${((c.p / N) * 100).toFixed(1)} %`, { group: gB, tone: c === dom && contrib.length > 1 ? 'warn' : '' })));
  const report: CalcReport = { calc: ID, ok: true, solveFor: s.solveFor, results: [...primary, ...rest], graphs: [], tables: [], warnings, notes };
  report.summary = `S ${dbm(S)}, N ${dbm(N)} in ${si(s.bw, 'Hz', 4)} · SNR ${mDb(snr)} · Eb/N0 ${mDb(m.ebn0)} · ${contrib.length} noise source${contrib.length > 1 ? 's' : ''}`;
  notes.push('The noise sources are taken as uncorrelated, so their powers add. Fully correlated sources (the same noise reaching the node by two paths) add in voltage instead: two equal ones in phase are 3 dB above their power sum (6 dB above one alone), and in antiphase they cancel.');
  report.details = { S, N, contrib: contrib.map((c) => ({ name: c.name, p: c.p, main: c.main })), dominant: dom.name, metrics: m, target: solving ? target : null };
  report.graphs = graphs(s, S, solving ? target : null);
  return report;
}

/** Write a signal power into the box the user types in (the other forms follow in sync). */
function writeSig(s: SnrState, S: number): void {
  if (s.sigAs === 'dbm') s.sDbm = wToDbm(S);
  else if (s.sigAs === 'w') s.sW = S;
  else s.sV = Math.sqrt(S * s.r);
}
function writeNoise(s: SnrState, n1: number): void {
  const f = noiseForms(n1, s.bw, s.r, s.ts);
  if (s.noiseAs === 'nf') s.nf = f.nf ?? 0;
  else if (s.noiseAs === 'dbm') s.nDbm = f.p;
  else if (s.noiseAs === 'v') s.nV = f.v;
  else if (s.noiseAs === 'dbmhz') s.nD = f.d;
  else s.nE = f.e;
}

function logspace(a: number, b: number, n: number): number[] {
  return Array.from({ length: n }, (_, i) => a * (b / a) ** (i / (n - 1)));
}

function graphs(s: SnrState, S: number, target: number | null): GraphSpec[] {
  const lo = Math.max(1, s.bw / 1e3);
  const hi = Math.min(1e12, s.bw * 1e3);
  const bws = logspace(lo, hi, 181);
  const powers = bws.map((b) => [noisePower(mainNoise(s), b, s.r), ...s.others.map((o) => noisePower(otherNoise(o), b, s.r))]);
  const tot = powers.map((p) => p.reduce((a, c) => a + c, 0));
  const snrs = tot.map((n) => db(S / n));
  const snrHere = db(S / (noisePower(mainNoise(s), s.bw, s.r) + s.others.reduce((a, o) => a + noisePower(otherNoise(o), s.bw, s.r), 0)));
  const mHere = metrics(snrHere, s.bw, s.rb, s.bps);
  const tgtLine = target != null ? [{ value: target, label: `target ${METRIC_NAME[s.targetAs]} ${target.toFixed(1)}`, axis: 'db', color: '#8b1e1e', dash: [4, 3] }] : [];
  const g1: GraphSpec = {
    id: 'snr-vs-bw',
    title: 'SNR and Eb/N0 vs noise bandwidth',
    subtitle: `S = ${dbm(S)}; densities and the noise figure grow with B, fixed powers do not`,
    x: { label: 'Noise bandwidth', unit: 'Hz', log: true },
    y: [{ id: 'db', label: 'Ratio', unit: 'dB' }],
    series: [
      { label: 'SNR', x: bws, y: snrs, axis: 'db', width: 2.4 },
      { label: 'Eb/N0', x: bws, y: bws.map((b, i) => metrics(snrs[i], b, s.rb, s.bps).ebn0), axis: 'db', color: '#c47b17', width: 1.8 },
      { label: 'C/N0 (dB-Hz)', x: bws, y: bws.map((b, i) => metrics(snrs[i], b, s.rb, s.bps).cn0), axis: 'db', color: '#4f8a8b', width: 1.4, dash: [5, 3] },
    ],
    hlines: target != null && s.targetAs !== 'esn0' ? tgtLine : [],
    vlines: [{ value: s.bw, label: `B = ${si(s.bw, 'Hz', 3)}` }],
    markers: [{ x: s.bw, y: snrHere, axis: 'db', label: `${snrHere.toFixed(1)} dB` }, { x: s.bw, y: mHere.ebn0, axis: 'db' }],
  };
  const names = [s.noiseAs === 'nf' ? 'Receiver (NF)' : 'Main noise', ...s.others.map((o, i) => o.name || `Noise ${i + 2}`)];
  const palette = ['#6b5b95', '#c47b17', '#4f8a8b', '#2f7d4f', '#9a8f7a', '#1f4e5f', '#8b6b3d', '#5b7d95', '#7a5b6b'];
  const series: GraphSpec['series'] = [{ label: 'Total noise', x: bws, y: tot.map(wToDbm), axis: 'dbm', width: 2.6, color: '#1f4e5f' }];
  names.forEach((nm, j) => {
    if (powers.every((p) => p[j] === 0)) return;
    series.push({ label: nm, x: bws, y: powers.map((p) => (p[j] > 0 ? wToDbm(p[j]) : NaN)).map((v) => (Number.isFinite(v) ? v : -500)), axis: 'dbm', color: palette[j % palette.length], width: 1.4, dash: [5, 3] });
  });
  const yAll = series.flatMap((x) => x.y).filter((v) => v > -499);
  const g2: GraphSpec = {
    id: 'noise-vs-bw',
    title: 'Noise budget vs bandwidth',
    subtitle: 'each source’s power in B and the total, against the signal',
    x: { label: 'Noise bandwidth', unit: 'Hz', log: true },
    y: [{ id: 'dbm', label: 'Power', unit: 'dBm', min: Math.floor((Math.min(...yAll, wToDbm(S)) - 10) / 10) * 10, max: Math.ceil((Math.max(...yAll, wToDbm(S)) + 10) / 10) * 10 }],
    series,
    hlines: [{ value: wToDbm(S), label: `signal ${dbm(S)}`, axis: 'dbm', color: '#2f7d4f' }],
    vlines: [{ value: s.bw, label: `B = ${si(s.bw, 'Hz', 3)}` }],
  };
  return [g1, g2];
}

export const def: CalcDef<SnrState> = {
  id: ID,
  version: '0.1.0',
  method:
    'Signal and noise as powers (P = V²/R, densities × noise bandwidth, receiver noise k·B·(T_s + (F − 1)·290 K) per the IEEE noise-factor definition, Pozar §10.2); uncorrelated noises add in power; SNR, C/N₀ = SNR + 10·log10 B, E_b/N₀ = C/N₀ − 10·log10 R_b and E_s/N₀ = E_b/N₀ + 10·log10 k (Sklar §4.3, Proakis & Salehi); Shannon capacity and ENOB = (SNR − 1.76)/6.02 (ADI MT-003). Signal and noise solves are closed-form; the bandwidth solve is a bracketed Brent root.',
  fields,
  defaults,
  load: (raw) => ({ ...defaults(), ...(raw as object) }),
  solve: {
    default: 'snr',
    analysis: 'snr',
    options: [
      { key: 'snr', label: 'SNR, Eb/N0, C/N0 (analysis)' },
      { key: 'sig', label: 'Signal level for a target' },
      { key: 'noise', label: 'Most main noise for a target' },
      { key: 'bw', label: 'Noise bandwidth for a target' },
    ],
  },
  compute,
  controls: {
    targetAs: (raw) => {
      const v = String(raw);
      if (!['snr', 'ebn0', 'cn0', 'esn0'].includes(v)) throw new Error('targetAs must be one of "snr", "ebn0", "cn0", "esn0"');
      return v;
    },
  },
  sync: syncState,
  examples: [
    { id: 'receiver', label: 'Receiver channel: NF 6 dB, LO and ADC noise, 1 MHz', state: defaults() },
    { id: 'ktb', label: 'kTB floor: −174 dBm/Hz + 10 log B (1 MHz → −114 dBm)', state: { solveFor: 'snr', sigAs: 'dbm', sDbm: -100, noiseAs: 'nf', nf: 0, ts: 290, others: [], bw: 1e6, bwUnit: 'MHz', rb: 1e6, rbUnit: 'Mb/s', bps: 1, r: 50, rUnit: 'Ω' } },
    { id: 'gps', label: 'GPS L1 C/A: −130 dBm, NF 2 dB → C/N0 ≈ 42 dB-Hz', state: { solveFor: 'snr', sigAs: 'dbm', sDbm: -130, noiseAs: 'nf', nf: 2, ts: 290, others: [], bw: 2.046e6, bwUnit: 'MHz', rb: 50, rbUnit: 'b/s', bps: 1, r: 50, rUnit: 'Ω' } },
    { id: 'sens', label: 'Sensitivity: signal for Eb/N0 = 9.6 dB (BPSK, BER 1e-5)', state: { solveFor: 'sig', targetAs: 'ebn0', ebn0: 9.6, sigAs: 'dbm', sDbm: -100, noiseAs: 'nf', nf: 5, ts: 290, others: [], bw: 200e3, bwUnit: 'kHz', rb: 100e3, rbUnit: 'kb/s', bps: 1, r: 50, rUnit: 'Ω' } },
    { id: 'audio', label: 'Audio: 1 V rms over op-amp and resistor noise, 20 kHz', state: { solveFor: 'snr', sigAs: 'v', sV: 1, noiseAs: 'vhz', nE: 4e-9, others: [{ name: 'Gain resistor 1 kΩ', form: 'vhz', p: -150, v: 0, d: -170, e: 4.07e-9 }, { name: 'Hum residue', form: 'v', p: -100, v: 2e-6, d: -150, e: 0 }], bw: 20e3, bwUnit: 'kHz', rb: 1e3, rbUnit: 'kb/s', bps: 1, r: 10e3, rUnit: 'kΩ' } },
    { id: 'max-nf', label: 'Highest NF for 10 dB SNR at −100 dBm in 1 MHz', state: { solveFor: 'noise', targetAs: 'snr', snr: 10, sigAs: 'dbm', sDbm: -100, noiseAs: 'nf', nf: 3, ts: 290, others: [], bw: 1e6, bwUnit: 'MHz', rb: 1e6, rbUnit: 'Mb/s', bps: 2, r: 50, rUnit: 'Ω' } },
  ],
};
