/** Q factor — calculator definition (inputs, solve-for, report). DOM-free. */

import { type CalcDef, type CalcReport, type GraphSpec, type ResultItem, InputError, errorReport, failReport } from '@/core/calc/types';
import type { FieldSpec } from '@/core/form/form';
import { si } from '@/core/units';
import { U_FREQ } from '@/core/unitsets';
import { TWO_PI, halfPower, reactance, resonator, s21dB, seriesZ, toParallel } from './model';

export const ID = 'rf/q-factor';

export type Mode = 'part' | 'res';
export type PartSolve = 'q' | 'esr' | 'df' | 'f' | 'l' | 'c';
export type ResSolve = 'bw' | 'qE' | 'qU';

export interface QState {
  mode: Mode;
  solveFor: PartSolve | ResSolve;
  kind: 'L' | 'C';
  l: number;
  lUnit: string;
  c: number;
  cUnit: string;
  f: number;
  fUnit: string;
  lossForm: 'esr' | 'df';
  esr: number;
  esrUnit: string;
  df: number;
  q: number;
  f0: number;
  f0Unit: string;
  qU: number;
  qE: number;
  bw: number;
  bwUnit: string;
  il: number;
}

export const defaults = (): QState => ({
  mode: 'part',
  solveFor: 'q',
  kind: 'L',
  // a 100 nH chip inductor at 100 MHz with 1 Ω ESR: X = 62.8 Ω, Q ≈ 63 (a typical 0603 wire-wound part)
  l: 100e-9,
  lUnit: 'nH',
  c: 100e-12,
  cUnit: 'pF',
  f: 100e6,
  fUnit: 'MHz',
  lossForm: 'esr',
  esr: 1,
  esrUnit: 'Ω',
  df: 0.001,
  q: 62.83,
  f0: 1e9,
  f0Unit: 'MHz',
  qU: 500,
  qE: 50,
  bw: 22e6,
  bwUnit: 'MHz',
  il: 0.83,
});

const U_L: Record<string, number> = { nH: 1e-9, 'µH': 1e-6, mH: 1e-3, H: 1, pH: 1e-12 };
const U_C: Record<string, number> = { pF: 1e-12, nF: 1e-9, 'µF': 1e-6, mF: 1e-3, fF: 1e-15 };
const U_R: Record<string, number> = { 'Ω': 1, 'mΩ': 1e-3, 'µΩ': 1e-6, 'kΩ': 1e3, 'MΩ': 1e6 };
const U_F: Record<string, number> = { ...U_FREQ, THz: 1e12, mHz: 1e-3 };

const PART_SOLVES: PartSolve[] = ['q', 'esr', 'df', 'f', 'l', 'c'];
const RES_SOLVES: ResSolve[] = ['bw', 'qE', 'qU'];
export const analysisOf = (s: Pick<QState, 'mode'>): string => (s.mode === 'res' ? 'bw' : 'q');

const isPart = (_s: unknown, r: Record<string, any>) => r.mode !== 'res';
const isRes = (_s: unknown, r: Record<string, any>) => r.mode === 'res';
const isL = (s: unknown, r: Record<string, any>) => isPart(s, r) && r.kind !== 'C';
const isC = (s: unknown, r: Record<string, any>) => isPart(s, r) && r.kind === 'C';
const dfForm = (r: Record<string, any>) => r.kind === 'C' && r.lossForm === 'df';
/**
 * ◎ on f or C while the loss is a dissipation factor: Q = 1/tan δ would not depend on them, so switch the loss to the
 * equivalent ESR (tan δ · X_C at the present values, same Q) and solve with the ESR held instead.
 */
const solveVia = (key: 'f' | 'c') => (_s: unknown, r: Record<string, any>) => {
  if (dfForm(r) && r.c > 0 && r.f > 0 && r.df > 0) {
    r.esr = r.df / (TWO_PI * r.f * r.c);
    r.q = 1 / r.df;
    r.lossForm = 'esr';
  }
  r.solveFor = key;
};

const fields: FieldSpec[] = [
  {
    kind: 'section',
    title: 'What to calculate',
    fields: [
      {
        kind: 'select',
        key: 'mode',
        label: 'Calculate',
        options: [
          { value: 'part', label: 'Q of an inductor or capacitor' },
          { value: 'res', label: 'Resonator: loaded, unloaded, external Q' },
        ],
        apply: (v, s) => {
          s.solveFor = analysisOf({ mode: v });
        },
        help: 'A component’s own Q from its reactance and loss, or the Q relations of a resonator coupled to a source and a load (bandwidth, insertion loss).',
      },
    ],
  },
  {
    kind: 'section',
    title: 'Component',
    visible: isPart,
    fields: [
      {
        kind: 'select',
        key: 'kind',
        label: 'Part',
        options: [
          { value: 'L', label: 'Inductor' },
          { value: 'C', label: 'Capacitor' },
        ],
        apply: (_v, s) => {
          if (['l', 'c', 'df', 'f'].includes(s.solveFor)) s.solveFor = 'q';
        },
      },
      { kind: 'number', key: 'l', symbol: 'L', label: 'Inductance', units: U_L, unitKey: 'lUnit', solvable: true, visible: isL, min: 1e-15, max: 1e3, limitNote: 'An inductance must be more than zero; 1 fH to 1 kH covers every real coil.', help: 'Series inductance at the test frequency (the datasheet value).' },
      { kind: 'number', key: 'c', symbol: 'C', label: 'Capacitance', units: U_C, unitKey: 'cUnit', solvable: true, onSolve: solveVia('c'), visible: isC, min: 1e-18, max: 10, limitNote: 'A capacitance must be more than zero; 1 aF to 10 F covers every real capacitor.', help: 'Series capacitance at the test frequency.' },
      { kind: 'number', key: 'f', symbol: 'f', label: 'Frequency', units: U_F, unitKey: 'fUnit', solvable: true, onSolve: solveVia('f'), visible: isPart, min: 1e-3, max: 1e13, limitNote: 'Q is defined for a sinusoid; at 0 Hz there is no reactance, so the frequency must be more than 0.', help: 'Frequency at which Q is wanted. The ESR is taken as constant when you solve for the frequency.' },
      {
        kind: 'select',
        key: 'lossForm',
        label: 'Loss given as',
        visible: isC,
        options: [
          { value: 'esr', label: 'ESR' },
          { value: 'df', label: 'Dissipation factor tan δ' },
        ],
        apply: (v, s) => {
          // keep the same loss: convert between ESR and tan δ = ESR·2πfC at the present values (the answer must not change)
          const xc = s.c > 0 && s.f > 0 ? 1 / (TWO_PI * s.f * s.c) : NaN;
          if (Number.isFinite(xc)) {
            if (v === 'esr' && s.df > 0) s.esr = Math.min(Math.max(s.df * xc, 1e-9), 1e9);
            if (v === 'df' && s.esr > 0) s.df = Math.min(Math.max(s.esr / xc, 1e-9), 100);
          }
          if (v === 'df' && ['esr', 'f', 'c'].includes(s.solveFor)) s.solveFor = 'q';
          if (v === 'esr' && s.solveFor === 'df') s.solveFor = 'q';
        },
        help: 'Capacitor datasheets give either the ESR at a frequency (ceramic RF parts) or the dissipation factor DF = tan δ (film, electrolytic, ceramic at 1 kHz).',
      },
      { kind: 'number', key: 'esr', symbol: 'ESR', label: 'Series resistance', units: U_R, unitKey: 'esrUnit', solvable: true, visible: (s, r) => isPart(s, r) && !dfForm(r), min: 1e-9, max: 1e9, limitNote: 'Every real part has some loss; a resistance of 0 would give an infinite Q, so the ESR must be more than 0.', help: 'Equivalent series resistance at this frequency: copper, skin and core loss of a coil, or dielectric and electrode loss of a capacitor.' },
      { kind: 'number', key: 'df', symbol: 'tan δ', label: 'Dissipation factor', solvable: true, visible: (s, r) => isPart(s, r) && dfForm(r), min: 1e-9, max: 100, limitNote: 'tan δ = ESR/X is above 0 for any real capacitor (about 0.0001 for C0G, 0.01–0.03 for X7R, 0.1 for aluminium electrolytics).', help: 'DF = tan δ = ESR / X_C = 1/Q, as a ratio (0.001 = 0.1 %).' },
      { kind: 'number', key: 'q', symbol: 'Q', label: 'Quality factor', solvable: true, visible: isPart, min: 1e-6, max: 1e12, limitNote: 'Q is the ratio of reactance to resistance, so it is more than 0.', help: 'Q = X / ESR. Calculated, or the target when you solve for ESR, the frequency or the part value.' },
    ],
  },
  {
    kind: 'section',
    title: 'Resonator',
    visible: isRes,
    fields: [
      { kind: 'number', key: 'f0', symbol: 'f₀', label: 'Resonant frequency', units: U_F, unitKey: 'f0Unit', visible: isRes, min: 1e-3, max: 1e13, limitNote: 'A resonator resonates at a frequency above 0 Hz.' },
      {
        kind: 'number',
        key: 'qU',
        symbol: 'Q_U',
        label: 'Unloaded Q',
        solvable: true,
        visible: isRes,
        min: 1e-6,
        max: 1e12,
        onUnsolve: (_s, r) => (r.solveFor = 'qE'),
        limitNote: 'The unloaded Q is the resonator’s own Q (its stored energy over the energy it loses per radian), so it is more than 0.',
        help: 'Q of the resonator alone, from its own loss (conductor, dielectric, radiation).',
      },
      {
        kind: 'number',
        key: 'qE',
        symbol: 'Q_E',
        label: 'External Q',
        solvable: true,
        visible: isRes,
        solvedWhen: (_s, r) => r.solveFor === 'qE' || r.solveFor === 'qU',
        onSolve: (_s, r) => (r.solveFor = 'qE'),
        onUnsolve: (_s, r) => (r.solveFor = 'bw'),
        min: 1e-6,
        max: 1e12,
        limitNote: 'The external Q describes how strongly the ports load the resonator, so it is more than 0.',
        help: 'Q set by the source and load alone (both ports together, equal coupling at each port).',
      },
      {
        kind: 'number',
        key: 'bw',
        symbol: 'BW',
        label: '3 dB bandwidth',
        units: U_F,
        unitKey: 'bwUnit',
        solvable: true,
        visible: isRes,
        onUnsolve: (_s, r) => (r.solveFor = 'qE'),
        min: 1e-6,
        max: 1e14,
        limitNote: 'A bandwidth is the distance between the two half-power frequencies, so it is more than 0.',
        help: 'Width of the loaded response between its −3 dB points; Q_L = f₀ / BW.',
      },
      {
        kind: 'number',
        key: 'il',
        symbol: 'IL',
        label: 'Insertion loss at f₀',
        suffix: 'dB',
        solvable: true,
        visible: isRes,
        solvedWhen: (_s, r) => r.solveFor === 'bw' || r.solveFor === 'qE',
        onSolve: (_s, r) => (r.solveFor = r.solveFor === 'qU' ? 'qE' : 'bw'),
        onUnsolve: (_s, r) => (r.solveFor = 'qU'),
        min: 0,
        max: 300,
        limitNote: 'A passive resonator cannot give gain, so its insertion loss is 0 dB or more.',
        help: 'Loss through the resonator at resonance, −20·log|S₂₁|. Measured with the bandwidth, it gives the unloaded Q.',
      },
    ],
  },
];

const NAME: Record<string, string> = { l: 'Inductance', c: 'Capacitance', f: 'Frequency', esr: 'Series resistance', df: 'Dissipation factor', q: 'Quality factor', f0: 'Resonant frequency', qU: 'Unloaded Q', qE: 'External Q', bw: '3 dB bandwidth', il: 'Insertion loss' };

export function compute(st: QState): CalcReport {
  try {
    return st.mode === 'res' ? runRes(st) : runPart(st);
  } catch (err) {
    return errorReport(ID, err);
  }
}

const RES_INPUT = [
  'A resonator’s Q values are ratios of stored energy to the energy lost per cycle (Q_U: in the resonator, Q_E: into the ports); the loaded Q follows from the measured −3 dB bandwidth:',
  { eq: '1/Q_L = 1/Q_U + 1/Q_E,  Q_L = f₀ / BW' },
];
function num(st: QState, k: keyof QState, solved: boolean, zeroOk = false): number {
  const v = st[k] as unknown as number;
  if (solved) return v;
  if (typeof v !== 'number' || !Number.isFinite(v)) throw new InputError(`${NAME[k as string]} is not a number.`, [`${NAME[k as string]} needs a finite number, such as 100n, 50 or 1G.`]);
  const why = st.mode === 'res' ? RES_INPUT : [Q_IS, Q_EQ];
  if (zeroOk ? v < 0 : !(v > 0))
    throw new InputError(`${NAME[k as string]} must be ${zeroOk ? '0 or more' : 'more than 0'}.`, [...why, zeroOk ? `A passive resonator cannot give gain, so the ${NAME[k as string].toLowerCase()} is 0 dB or more.` : `Every one of these quantities is positive; enter a positive ${NAME[k as string].toLowerCase()}.`]);
  return v;
}

const Q_IS = 'The quality factor compares the energy a part or resonator stores with the energy it loses in each cycle. For a coil or capacitor it is the reactance divided by the series resistance:';
const Q_EQ = { eq: 'Q = X / ESR,  X_L = 2π f L,  X_C = 1 / (2π f C)' };
const item = (key: string, label: string, value: number, unit: string, display: string, extra: Partial<ResultItem> = {}): ResultItem => ({ key, label, value, unit, display, ...extra });
const fmtQ = (q: number) => (q >= 1e5 ? q.toExponential(3).replace('e+', ' × 10^') : q >= 100 ? q.toFixed(1) : q.toPrecision(4));
const pct = (x: number) => `${+(x * 100).toPrecision(3)} %`;

function runPart(st: QState): CalcReport {
  const s: QState = { ...st };
  if (!PART_SOLVES.includes(s.solveFor as PartSolve)) s.solveFor = 'q';
  if (s.kind !== 'L' && s.kind !== 'C') throw new InputError('The part must be an inductor or a capacitor.', ['Choose Inductor or Capacitor.']);
  const isCap = s.kind === 'C';
  const df = isCap && s.lossForm === 'df';
  const sv = s.solveFor as PartSolve;
  if (sv === 'l' && isCap) s.solveFor = 'c';
  if (sv === 'c' && !isCap) s.solveFor = 'l';
  if (sv === 'df' && !df) s.solveFor = 'q';
  if (sv === 'esr' && df) s.solveFor = 'q';
  const solve = s.solveFor as PartSolve;
  const valKey = isCap ? 'c' : 'l';
  if (df && (solve === 'f' || solve === valKey))
    return failReport(ID, `With the loss given as a dissipation factor, Q does not depend on the ${solve === 'f' ? 'frequency' : 'capacitance'}.`, [
      'A dissipation factor tan δ is the ratio of the capacitor’s series resistance to its reactance, so the capacitor’s Q is simply its inverse:',
      { eq: 'Q = 1 / tan δ' },
      `Changing the frequency or the capacitance changes the reactance and the resistance together, so neither one can be solved for a target Q. To fix it, solve for the dissipation factor instead, or switch “Loss given as” to ESR, which stays fixed while the reactance changes.`,
    ], { solveFor: solve });

  // inputs (the unknown is not read)
  const v = num(s, valKey, solve === valKey);
  const f = num(s, 'f', solve === 'f');
  if (solve !== 'q') num(s, 'q', false);
  if (!df && solve !== 'esr') num(s, 'esr', false);
  if (df && solve !== 'df') num(s, 'df', false);

  // solve (closed-form inverses of Q = X/ESR, exact)
  if (solve === 'esr') s.esr = reactance(s.kind, v, f) / s.q;
  else if (solve === 'df') s.df = 1 / s.q;
  else if (solve === 'f') s.f = isCap ? 1 / (TWO_PI * s.c * s.esr * s.q) : (s.q * s.esr) / (TWO_PI * s.l);
  else if (solve === 'l') s.l = (s.q * s.esr) / (TWO_PI * s.f);
  else if (solve === 'c') s.c = 1 / (TWO_PI * s.f * s.esr * s.q);

  const x = reactance(s.kind, isCap ? s.c : s.l, s.f);
  const esr = df ? s.df * x : s.esr;
  const q = x / esr;
  if (solve === 'q') s.q = q;
  const par = toParallel(esr, x);
  const w = TWO_PI * s.f;
  const partner = isCap ? 1 / (w * w * s.c) : 1 / (w * w * s.l);
  const hp = halfPower(s.f, q);

  const warnings: string[] = [];
  const notes: string[] = [];
  if (q < 1) warnings.push(`Q = ${fmtQ(q)} is below 1: at ${si(s.f, 'Hz', 3)} this ${isCap ? 'capacitor' : 'inductor'} behaves more like a resistor than a reactance. Check the ESR and the frequency, or choose a part with less loss.`);
  if (q < 0.5) warnings.push('Resonated with an ideal partner it would be overdamped (Q < ½): the response still has a −3 dB band, but it no longer rings.');
  notes.push(
    'Series model: the reactance in series with its ESR. The parallel equivalent is exact at this frequency only.',
    isCap ? 'Q of a capacitor is 1/tan δ; real ESR varies with frequency, so use the datasheet value at your frequency. Self-resonance (ESL) is not included.' : 'Coil ESR rises with frequency (skin and proximity effect, core loss), so use the value at your frequency. Self-resonance is not included: stay well below the coil’s SRF.',
  );

  const partSym = isCap ? 'C' : 'L';
  const unitV = isCap ? 'F' : 'H';
  const results: ResultItem[] = [];
  const solvedNote = 'for the target Q';
  if (solve === valKey) results.push(item(valKey, isCap ? 'Capacitance' : 'Inductance', isCap ? s.c : s.l, unitV, si(isCap ? s.c : s.l, unitV, 4), { symbol: partSym, solved: true, primary: true, note: solvedNote }));
  if (solve === 'f') results.push(item('f', 'Frequency', s.f, 'Hz', si(s.f, 'Hz', 4), { symbol: 'f', solved: true, primary: true, note: `where Q = ${fmtQ(q)} with constant ESR` }));
  if (solve === 'esr') results.push(item('esr', 'Series resistance', s.esr, 'Ω', si(s.esr, 'Ω', 4), { symbol: 'ESR', solved: true, primary: true, note: 'largest ESR for the target Q' }));
  if (solve === 'df') results.push(item('df', 'Dissipation factor', s.df, '', `${s.df.toPrecision(4)} (${pct(s.df)})`, { symbol: 'tan δ', solved: true, primary: true, note: 'largest DF for the target Q' }));
  results.push(item('q', 'Quality factor', q, '', fmtQ(q), { symbol: 'Q', solved: solve === 'q', primary: true, note: solve === 'q' ? (df ? '1 / tan δ' : 'X / ESR') : 'target' }));
  results.push(item('x', isCap ? 'Capacitive reactance' : 'Inductive reactance', x, 'Ω', si(x, 'Ω', 4), { symbol: isCap ? 'X_C' : 'X_L', primary: true, note: `at ${si(s.f, 'Hz', 4)}` }));
  results.push(item('bwRes', 'Bandwidth if resonated', s.f / q, 'Hz', si(s.f / q, 'Hz', 4), { symbol: 'BW', primary: true, note: `f/Q, with an ideal ${isCap ? 'inductor' : 'capacitor'}` }));
  const gLoss = 'Loss';
  if (solve !== 'esr') results.push(item('esrOut', 'Series resistance', esr, 'Ω', si(esr, 'Ω', 4), { symbol: 'ESR', group: gLoss, note: df ? 'tan δ × X_C' : 'input' }));
  if (solve !== 'df') results.push(item('dfOut', isCap ? 'Dissipation factor' : 'Loss factor 1/Q', 1 / q, '', `${(1 / q).toPrecision(4)} (${pct(1 / q)})`, { symbol: isCap ? 'tan δ' : '1/Q', group: gLoss }));
  results.push(item('lossAngle', 'Loss angle', (Math.atan(1 / q) * 180) / Math.PI, '°', `${((Math.atan(1 / q) * 180) / Math.PI).toPrecision(4)}°`, { symbol: 'δ', group: gLoss, note: 'phase short of an ideal 90°' }));
  results.push(item('zMag', 'Impedance magnitude', Math.hypot(x, esr), 'Ω', si(Math.hypot(x, esr), 'Ω', 4), { symbol: '|Z|', group: gLoss }));
  const gPar = 'Equivalent parallel model';
  results.push(item('rp', 'Parallel resistance', par.rp, 'Ω', si(par.rp, 'Ω', 4), { symbol: 'R_p', group: gPar, note: 'ESR·(1 + Q²)' }));
  if (isCap) results.push(item('cp', 'Parallel capacitance', s.c / (1 + 1 / (q * q)), 'F', si(s.c / (1 + 1 / (q * q)), 'F', 5), { symbol: 'C_p', group: gPar, note: 'C / (1 + 1/Q²)' }));
  else results.push(item('lp', 'Parallel inductance', s.l * (1 + 1 / (q * q)), 'H', si(s.l * (1 + 1 / (q * q)), 'H', 5), { symbol: 'L_p', group: gPar, note: 'L·(1 + 1/Q²)' }));
  results.push(item('xp', 'Parallel reactance', par.xp, 'Ω', si(par.xp, 'Ω', 4), { symbol: 'X_p', group: gPar }));
  const gRes = `Resonated at ${si(s.f, 'Hz', 4)} with an ideal ${isCap ? 'inductor' : 'capacitor'}`;
  results.push(item('partner', isCap ? 'Inductor needed' : 'Capacitor needed', partner, isCap ? 'H' : 'F', si(partner, isCap ? 'H' : 'F', 4), { symbol: isCap ? 'L' : 'C', group: gRes }));
  results.push(item('f1', 'Lower −3 dB frequency', hp.f1, 'Hz', si(hp.f1, 'Hz', 5), { symbol: 'f₁', group: gRes }));
  results.push(item('f2', 'Upper −3 dB frequency', hp.f2, 'Hz', si(hp.f2, 'Hz', 5), { symbol: 'f₂', group: gRes }));
  results.push(item('vMag', 'Voltage magnification', q, '', `${fmtQ(q)} ×`, { symbol: 'V_X/V', group: gRes, note: 'series circuit: voltage across L or C at f₀' }));

  return {
    calc: ID,
    ok: true,
    solveFor: solve,
    results,
    graphs: partGraphs(s, q, esr, x, hp),
    tables: [],
    warnings,
    notes,
    summary: `${isCap ? 'Capacitor' : 'Inductor'} ${si(isCap ? s.c : s.l, unitV, 4)} at ${si(s.f, 'Hz', 4)} · X = ${si(x, 'Ω', 4)} · Q = ${fmtQ(q)}`,
    details: { q, x, esr, rp: par.rp, xp: par.xp, f1: hp.f1, f2: hp.f2, partner, solved: { l: s.l, c: s.c, f: s.f, esr: s.esr, df: s.df, q } },
  };
}

function logspace(a: number, b: number, n: number): number[] {
  return Array.from({ length: n }, (_, i) => a * (b / a) ** (i / (n - 1)));
}

function partGraphs(s: QState, q: number, esr: number, x: number, hp: { f1: number; f2: number }): GraphSpec[] {
  // resonance curve: the part with an ideal partner, |Z| of the series loop
  const span = Math.min(Math.max(4 / q, 0.02), 0.95);
  const lo = s.f * (1 - span);
  const hi = s.f * (1 + span);
  const fs = [...Array.from({ length: 301 }, (_, i) => lo + ((hi - lo) * i) / 300), s.f, hp.f1, hp.f2].filter((v) => v > 0).sort((a, b) => a - b);
  const zs = fs.map((f) => seriesZ(esr, s.f, q, f));
  const isCap = s.kind === 'C';
  const df = isCap && s.lossForm === 'df';
  // Q vs frequency at constant ESR (or constant tan δ)
  const fq = logspace(s.f / 1000, s.f * 1000, 241);
  const qf = fq.map((f) => (df ? 1 / s.df : reactance(s.kind, isCap ? s.c : s.l, f) / esr));
  return [
    {
      id: 'resonance',
      title: 'Resonance curve',
      subtitle: `series loop with an ideal ${isCap ? 'inductor' : 'capacitor'}`,
      x: { label: 'Frequency', unit: 'Hz' },
      y: [{ id: 'z', label: '|Z|', unit: 'Ω', log: true }],
      series: [{ label: '|Z|', x: fs, y: zs, axis: 'z', width: 2.2 }],
      hlines: [{ value: esr * Math.SQRT2, label: '√2 · ESR (−3 dB)', axis: 'z', color: '#9a8f7a', dash: [4, 3] }],
      vlines: [
        { value: hp.f1, label: 'f₁', color: '#c47b17', dash: [4, 3] },
        { value: hp.f2, label: 'f₂', color: '#c47b17', dash: [4, 3] },
      ],
      markers: [{ x: s.f, y: esr, axis: 'z', label: `BW = ${si(s.f / q, 'Hz', 3)}` }],
    },
    {
      id: 'q-vs-f',
      title: 'Q vs frequency',
      subtitle: df ? 'constant tan δ' : `constant ESR = ${si(esr, 'Ω', 3)}`,
      x: { label: 'Frequency', unit: 'Hz', log: true },
      y: [{ id: 'q', label: 'Q', unit: '', log: true }],
      series: [{ label: 'Q', x: fq, y: qf, axis: 'q', width: 2.2 }],
      vlines: [{ value: s.f, label: `f = ${si(s.f, 'Hz', 3)}`, color: '#9a8f7a' }],
      markers: [{ x: s.f, y: x / esr, axis: 'q', label: `Q = ${fmtQ(q)}` }],
    },
  ];
}

const RES_IS = 'A resonator connected to a source and a load loses energy in two ways: in itself (unloaded Q, Q_U) and into the ports (external Q, Q_E). The loaded Q you measure from the bandwidth combines both:';
const RES_EQ = { eq: '1/Q_L = 1/Q_U + 1/Q_E,  Q_L = f₀ / BW' };

function runRes(st: QState): CalcReport {
  const s: QState = { ...st };
  if (!RES_SOLVES.includes(s.solveFor as ResSolve)) s.solveFor = 'bw';
  const solve = s.solveFor as ResSolve;
  const f0 = num(s, 'f0', false);
  let r;
  if (solve === 'bw') {
    r = resonator(num(s, 'qU', false), num(s, 'qE', false));
  } else if (solve === 'qE') {
    const qU = num(s, 'qU', false);
    const bw = num(s, 'bw', false);
    const qL = f0 / bw;
    if (!(qL < qU))
      return failReport(ID, `The bandwidth (${si(bw, 'Hz', 4)}) is narrower than the resonator alone allows (${si(f0 / qU, 'Hz', 4)}).`, [
        RES_IS,
        RES_EQ,
        `Coupling the ports to the resonator can only add loss, so the loaded Q is always below the unloaded Q (${fmtQ(qU)}), and the loaded bandwidth is always wider than f₀/Q_U = ${si(f0 / qU, 'Hz', 4)}. A bandwidth of ${si(bw, 'Hz', 4)} would need Q_L = ${fmtQ(qL)}.`,
        `To fix it, ask for a bandwidth wider than ${si(f0 / qU, 'Hz', 4)} (in practice several times wider, or the insertion loss gets large), or use a resonator with a higher unloaded Q.`,
      ], { solveFor: solve });
    r = resonator(qU, 1 / (1 / qL - 1 / qU));
  } else {
    const bw = num(s, 'bw', false);
    const il = num(s, 'il', false, true);
    const qL = f0 / bw;
    if (!(il > 0))
      return failReport(ID, 'An insertion loss of 0 dB means a lossless resonator, whose unloaded Q is infinite.', [
        RES_IS,
        RES_EQ,
        'At resonance the transmission is |S₂₁| = 1 − Q_L/Q_U. It reaches 1 (0 dB loss) only when the resonator itself loses nothing, Q_U → ∞, which has no finite answer.',
        'To fix it, enter the measured loss at the peak, even a small one such as 0.1 dB, after taking out the cable and fixture loss.',
      ], { solveFor: solve });
    const t = 10 ** (-il / 20);
    if (!(t > 0)) throw new InputError(`The insertion loss (${il} dB) is too large to use.`, ['Enter an insertion loss below 300 dB.']);
    // |S21| = Q_L/Q_E = 1 − Q_L/Q_U  →  Q_E = Q_L/|S21|, Q_U = Q_L/(1 − |S21|)
    r = resonator(qL / -Math.expm1(Math.log(t)), qL / t);
  }
  s.qU = r.qU;
  s.qE = r.qE;
  const bw = f0 / r.qL;
  s.bw = bw;
  s.il = r.il;
  const hp = halfPower(f0, r.qL);

  const warnings: string[] = [];
  const notes: string[] = [];
  if (r.il > 10) warnings.push(`The insertion loss is ${r.il.toFixed(1)} dB: the ports are coupled so weakly that the resonator’s own loss dominates (Q_L/Q_U = ${pct(r.qL / r.qU)}). Couple more strongly (lower Q_E) or use a resonator with a higher Q_U.`);
  if (bw > 0.2 * f0) warnings.push(`The bandwidth is ${pct(bw / f0)} of f₀. The single-pole response is exact for a lumped resonator; a line or cavity resonator follows it only near f₀, so treat the curve and the 3 dB points as approximate.`);
  notes.push('Two-port resonator coupled equally to source and load (Q_E is both ports together, each port 2Q_E). Unequal coupling adds a mismatch loss not shown here.', 'Q_L = f₀/BW uses the −3 dB bandwidth of the transmission response; the response is the single-pole one of a lumped resonator.');

  const results: ResultItem[] = [];
  const sv = (k: string) => (solve === 'bw' ? k === 'bw' || k === 'il' : solve === 'qE' ? k === 'qE' || k === 'il' : k === 'qU' || k === 'qE');
  results.push(item('qL', 'Loaded Q', r.qL, '', fmtQ(r.qL), { symbol: 'Q_L', primary: true, note: 'f₀ / BW' }));
  const order: ['qU' | 'qE' | 'bw' | 'il', () => ResultItem][] = [
    ['qU', () => item('qU', 'Unloaded Q', r.qU, '', fmtQ(r.qU), { symbol: 'Q_U', note: sv('qU') ? 'from bandwidth and loss' : 'input' })],
    ['qE', () => item('qE', 'External Q', r.qE, '', fmtQ(r.qE), { symbol: 'Q_E', note: sv('qE') ? `each port ${fmtQ(2 * r.qE)}` : 'input' })],
    ['bw', () => item('bw', '3 dB bandwidth', bw, 'Hz', si(bw, 'Hz', 4), { symbol: 'BW', note: `${pct(bw / f0)} of f₀` })],
    ['il', () => item('il', 'Insertion loss at f₀', r.il, 'dB', `${r.il.toPrecision(4)} dB`, { symbol: 'IL', note: `|S₂₁| = ${r.s21.toPrecision(4)}` })],
  ];
  // solved first, then the inputs
  for (const [k, mk] of [...order.filter(([k]) => sv(k)), ...order.filter(([k]) => !sv(k))]) {
    const it = mk();
    results.push({ ...it, solved: sv(k), primary: sv(k) || k === 'bw' || k === 'il' });
  }
  // move the solved ones to the front
  results.sort((a, b) => Number(!!b.solved) - Number(!!a.solved));
  const g0 = `At resonance (${si(f0, 'Hz', 4)})`;
  results.push(item('s21', 'Transmission |S₂₁|', r.s21, '', r.s21.toPrecision(4), { symbol: '|S₂₁|', group: g0, note: '1 − Q_L/Q_U' }));
  results.push(item('rl', 'Return loss', r.rl, 'dB', `${r.rl.toPrecision(4)} dB`, { symbol: 'RL', group: g0, note: `|S₁₁| = Q_L/Q_U = ${r.s11.toPrecision(4)}` }));
  results.push(item('pDiss', 'Power lost in the resonator', r.pDiss, '', pct(r.pDiss), { symbol: 'P_d/P_in', group: g0 }));
  results.push(item('beta', 'Coupling per port', r.beta, '', r.beta.toPrecision(4), { symbol: 'β', group: g0, note: 'Q_U / (2 Q_E)' }));
  const g1 = 'Half-power points';
  results.push(item('f1', 'Lower −3 dB frequency', hp.f1, 'Hz', si(hp.f1, 'Hz', 6), { symbol: 'f₁', group: g1 }));
  results.push(item('f2', 'Upper −3 dB frequency', hp.f2, 'Hz', si(hp.f2, 'Hz', 6), { symbol: 'f₂', group: g1 }));
  results.push(item('qLqU', 'Loaded-to-unloaded ratio', r.qL / r.qU, '', r.qL / r.qU < 0.001 ? (r.qL / r.qU).toExponential(3) : (r.qL / r.qU).toPrecision(4), { symbol: 'Q_L/Q_U', group: g1 }));

  return {
    calc: ID,
    ok: true,
    solveFor: solve,
    results,
    graphs: resGraphs(f0, r.qL, r.s21, r.qU, hp),
    tables: [],
    warnings,
    notes,
    summary: `f₀ ${si(f0, 'Hz', 4)} · Q_L ${fmtQ(r.qL)} = 1/(1/${fmtQ(r.qU)} + 1/${fmtQ(r.qE)}) · IL ${r.il.toPrecision(3)} dB`,
    details: { ...r, bw, f1: hp.f1, f2: hp.f2, solved: { qU: r.qU, qE: r.qE, bw, il: r.il } },
  };
}

function resGraphs(f0: number, qL: number, s21: number, qU: number, hp: { f1: number; f2: number }): GraphSpec[] {
  const span = Math.min(Math.max(5 / qL, 1e-6), 0.95);
  const lo = f0 * (1 - span);
  const hi = f0 * (1 + span);
  const fs = [...Array.from({ length: 301 }, (_, i) => lo + ((hi - lo) * i) / 300), f0, hp.f1, hp.f2].filter((v) => v > 0).sort((a, b) => a - b);
  const il0 = -20 * Math.log10(s21);
  // insertion loss vs unloaded Q for this loaded Q
  const qus = logspace(qL * 1.0001, Math.max(qL * 1e4, qU * 10), 240);
  return [
    {
      id: 's21',
      title: 'Transmission |S₂₁|',
      x: { label: 'Frequency', unit: 'Hz' },
      y: [{ id: 's', label: '|S₂₁|', unit: 'dB' }],
      series: [{ label: '|S₂₁|', x: fs, y: fs.map((f) => s21dB(f0, qL, s21, f)), axis: 's', width: 2.2 }],
      hlines: [{ value: -il0 - 3.0103, label: '−3 dB', axis: 's', color: '#9a8f7a', dash: [4, 3] }],
      vlines: [
        { value: hp.f1, label: 'f₁', color: '#c47b17', dash: [4, 3] },
        { value: hp.f2, label: 'f₂', color: '#c47b17', dash: [4, 3] },
      ],
      markers: [{ x: f0, y: -il0, axis: 's', label: `IL ${il0.toPrecision(3)} dB` }],
    },
    {
      id: 'il-vs-qu',
      title: 'Insertion loss vs Q_U',
      subtitle: `for Q_L = ${fmtQ(qL)} (this bandwidth)`,
      x: { label: 'Unloaded Q', unit: '', log: true },
      y: [{ id: 'il', label: 'Insertion loss', unit: 'dB', log: true }],
      series: [{ label: 'IL = −20·log(1 − Q_L/Q_U)', x: qus, y: qus.map((u) => -20 * Math.log10(1 - qL / u)), axis: 'il', width: 2.2 }],
      vlines: [{ value: qU, label: `Q_U = ${fmtQ(qU)}`, color: '#9a8f7a' }],
      markers: [{ x: qU, y: il0, axis: 'il', label: `${il0.toPrecision(3)} dB` }],
    },
  ];
}

export function load(raw: unknown): QState {
  const d = defaults();
  if (!raw || typeof raw !== 'object') return d;
  const m = { ...d, ...(raw as object) } as QState;
  if (m.mode !== 'part' && m.mode !== 'res') m.mode = 'part';
  const ok = m.mode === 'res' ? (RES_SOLVES as string[]) : (PART_SOLVES as string[]);
  if (!ok.includes(m.solveFor)) m.solveFor = analysisOf(m) as QState['solveFor'];
  return m;
}

export const def: CalcDef<QState> = {
  id: ID,
  version: '0.1.0',
  method:
    'Component Q = X/ESR (series model), DF = tan δ = 1/Q, series ↔ parallel R_p = R_s(1+Q²), X_p = X_s(1+1/Q²) (Pozar, Microwave Engineering, §6.1; Bowick, RF Circuit Design); resonator 1/Q_L = 1/Q_U + 1/Q_E, Q_L = f₀/BW, symmetric two-port S₂₁(f₀) = 1 − Q_L/Q_U, single-pole response (Pozar §6.1–6.2; Matthaei, Young & Jones 1964). Exact −3 dB points. Solve-for uses exact closed-form inverses.',
  fields,
  defaults,
  load,
  solve: {
    default: 'q',
    analysis: (s) => analysisOf(s),
    options: [
      { key: 'q', label: 'Q of the part (analysis)' },
      { key: 'esr', label: 'Largest ESR for a target Q' },
      { key: 'df', label: 'Largest dissipation factor for a target Q' },
      { key: 'f', label: 'Frequency where the part reaches a Q' },
      { key: 'l', label: 'Inductance for a target Q' },
      { key: 'c', label: 'Capacitance for a target Q' },
      { key: 'bw', label: 'Resonator: bandwidth and loss from Q_U and Q_E (analysis)' },
      { key: 'qE', label: 'Resonator: external Q for a bandwidth' },
      { key: 'qU', label: 'Resonator: unloaded Q from measured bandwidth and loss' },
    ],
  },
  compute,
  examples: [
    { id: 'chip-l', label: '100 nH chip inductor, 1 Ω ESR at 100 MHz', state: defaults() },
    { id: 'c0g', label: 'C0G 100 pF with tan δ 0.1 % → Q = 1000', state: { mode: 'part', solveFor: 'q', kind: 'C', c: 100e-12, cUnit: 'pF', f: 100e6, fUnit: 'MHz', lossForm: 'df', df: 0.001 } },
    { id: 'pozar-6-1', label: 'Two-port resonator: Q_U 500, Q_E 50 at 1 GHz', state: { mode: 'res', solveFor: 'bw', f0: 1e9, f0Unit: 'MHz', qU: 500, qE: 50, bwUnit: 'MHz' } },
    { id: 'measure-qu', label: 'Measured: 2.4 GHz, BW 12 MHz, IL 1.5 dB → Q_U', state: { mode: 'res', solveFor: 'qU', f0: 2.4e9, f0Unit: 'GHz', bw: 12e6, bwUnit: 'MHz', il: 1.5 } },
    { id: 'esr-for-q', label: 'Design: 10 µH power inductor, ESR for Q = 40 at 1 MHz', state: { mode: 'part', solveFor: 'esr', kind: 'L', l: 10e-6, lUnit: 'µH', f: 1e6, fUnit: 'MHz', q: 40, esrUnit: 'mΩ' } },
    { id: 'coupling', label: 'Design: Q_E for a 10 MHz band at 900 MHz, Q_U 300', state: { mode: 'res', solveFor: 'qE', f0: 900e6, f0Unit: 'MHz', qU: 300, bw: 10e6, bwUnit: 'MHz' } },
  ],
};
