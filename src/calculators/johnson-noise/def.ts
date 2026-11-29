/** Johnson noise — definition (inputs, solve-for, report). DOM-free. */

import { invert } from '@/core/calc/solve';
import type { CalcDef, CalcReport, ErrorDetailItem, GraphSpec, ResultItem } from '@/core/calc/types';
import { InputError, failReport } from '@/core/calc/types';
import type { FieldSpec } from '@/core/form/form';
import { si } from '@/core/units';
import { U_CAP } from '@/core/unitsets';
import { H, K_B, enSymmetrized, johnson, wToDbm, type JnInputs, type Load, type Network } from './model';

const ID = 'signal/johnson-noise';

export interface JnState {
  solveFor: 'vn' | 'r1' | 'b' | 't' | 'c';
  /** which form of the target the user types when solving */
  targetAs: 'vn' | 'en';
  vn: number;
  en: number;
  net: Network;
  r1: number;
  r1Unit: string;
  r2: number;
  r2Unit: string;
  t: number;
  b: number;
  bUnit: string;
  load: Load;
  c: number;
  cUnit: string;
}

/** 1 kΩ at room temperature (300 K) in 1 MHz: 4.07 nV/√Hz, 4.07 µV rms open circuit. */
export const defaults = (): JnState => ({
  solveFor: 'vn',
  targetAs: 'vn',
  vn: 4.07e-6,
  en: 4.07e-9,
  net: 'single',
  r1: 1e3,
  r1Unit: 'kΩ',
  r2: 1e3,
  r2Unit: 'kΩ',
  t: 300,
  b: 1e6,
  bUnit: 'MHz',
  load: 'open',
  c: 1e-12,
  cUnit: 'pF',
});

const U_R: Record<string, number> = { 'Ω': 1, 'kΩ': 1e3, 'MΩ': 1e6, 'GΩ': 1e9, 'TΩ': 1e12, 'mΩ': 1e-3 };
const U_B: Record<string, number> = { MHz: 1e6, kHz: 1e3, Hz: 1, GHz: 1e9, THz: 1e12, mHz: 1e-3 };
const U_C: Record<string, number> = { ...U_CAP, aF: 1e-18 };

const targetIsSolved = (form: 'vn' | 'en') => (_s: any, root: any) => root.solveFor === 'vn' || root.targetAs !== form;
/** B and C cannot be solved for a density target (the density does not depend on them): switch the target to v_n. */
const toBVn = (k: 'b' | 'c') => (_s: any, root: any) => {
  root.solveFor = k;
  if (root.targetAs === 'en') root.targetAs = 'vn';
};
const toAnalysis = (_v: unknown, _s: any, root: any) => (root.solveFor = 'vn');

const fields: FieldSpec[] = [
  {
    kind: 'section',
    title: 'Noise at the output',
    fields: [
      {
        kind: 'number', key: 'vn', symbol: 'v_n', label: 'Noise voltage (rms)', unit: 'V', min: 1e-18, max: 1e6, solvable: true,
        solvedWhen: targetIsSolved('vn'),
        onSolve: (_s, root) => (root.solveFor = 'vn'),
        onUnsolve: (_s, root) => {
          if (root.solveFor === 'vn') root.solveFor = 'r1';
          root.targetAs = 'vn';
        },
        help: 'RMS noise voltage at the output within the bandwidth B: open circuit, across the matched load, or across the capacitor. When solving, type the target here or as a density.',
      },
      {
        kind: 'number', key: 'en', symbol: 'e_n', label: 'Noise density', unit: 'V/√Hz', min: 1e-15, max: 1, solvable: true,
        solvedWhen: targetIsSolved('en'),
        onSolve: (_s, root) => (root.solveFor = 'vn'),
        onUnsolve: (_s, root) => {
          if (root.solveFor === 'vn' || root.solveFor === 'b' || root.solveFor === 'c') root.solveFor = 'r1';
          root.targetAs = 'en';
        },
        help: 'Output noise voltage density at low frequency, √(4kTR) for an open circuit (half that into a matched load). Does not depend on B.',
      },
    ],
  },
  {
    kind: 'section',
    title: 'Resistor',
    fields: [
      { kind: 'select', key: 'net', label: 'Resistors', structural: true, apply: toAnalysis, options: [{ value: 'single', label: 'One resistor' }, { value: 'series', label: 'Two in series' }, { value: 'parallel', label: 'Two in parallel' }] },
      { kind: 'number', key: 'r1', symbol: 'R₁', label: 'Resistance', units: U_R, unitKey: 'r1Unit', min: 1e-3, max: 1e13, solvable: true, limitNote: 'A resistance of 0 Ω has no thermal noise voltage; enter the resistor’s value.', help: 'The noisy resistor (or the first of two). When solved: the value that gives the target noise.' },
      { kind: 'number', key: 'r2', symbol: 'R₂', label: 'Second resistor', units: U_R, unitKey: 'r2Unit', min: 1e-3, max: 1e13, visible: (s) => s.net !== 'single', limitNote: 'A resistance of 0 Ω would short the network.', help: 'Second resistor, at the same temperature. The pair has the noise of its equivalent resistance.' },
      { kind: 'number', key: 't', symbol: 'T', label: 'Temperature', suffix: 'K', min: 1e-3, max: 1e5, solvable: true, limitNote: 'Absolute temperature in kelvin: it cannot be 0 K or below.', help: 'Physical temperature of the resistors in kelvin (°C + 273.15). 290 K is the reference T₀ for noise figure; 77 K liquid nitrogen; 4.2 K liquid helium.' },
      { kind: 'number', key: 'b', symbol: 'B', label: 'Bandwidth', units: U_B, unitKey: 'bUnit', unitFamily: 'none', min: 1e-3, max: 1e15, solvable: true, onSolve: toBVn('b'), limitNote: 'The bandwidth must be positive: the noise power is proportional to it.', help: 'Measurement (noise) bandwidth, from DC to B. With a capacitor load the RC filter limits it as well. When solved: the bandwidth that gives the target.' },
    ],
  },
  {
    kind: 'section',
    title: 'Load',
    fields: [
      { kind: 'select', key: 'load', label: 'Output', structural: true, apply: toAnalysis, options: [{ value: 'open', label: 'Open circuit (Thevenin v_n)' }, { value: 'matched', label: 'Matched load R_L = R' }, { value: 'cap', label: 'Capacitor C (RC, kT/C)' }] },
      { kind: 'number', key: 'c', symbol: 'C', label: 'Capacitance', units: U_C, unitKey: 'cUnit', min: 1e-18, max: 1, solvable: true, onSolve: toBVn('c'), visible: (s) => s.load === 'cap', limitNote: 'A capacitance must be positive: the noise across it is kT/C.', help: 'Capacitor the resistor charges, e.g. a sample-and-hold or a pixel. Its total noise is kT/C whatever R is. When solved: the capacitance for the target.' },
    ],
  },
];

const LABEL: Record<string, string> = { vn: 'Noise voltage (rms)', en: 'Noise density', r1: 'Resistance', r2: 'Second resistor', t: 'Temperature', b: 'Bandwidth', c: 'Capacitance' };
const V_EQ = { eq: 'v_n = √(4 k T R B)' };
const KTC_EQ = { eq: 'v_n² = (2kT / πC) × atan(2π R C B)  →  kT/C as B → ∞' };

const inputsOf = (s: JnState): JnInputs => ({ net: s.net, r1: s.r1, r2: s.r2, t: s.t, b: s.b, load: s.load, c: s.c });

export function compute(st: JnState): CalcReport {
  const s: JnState = { ...st };
  if (s.load !== 'cap' && s.solveFor === 'c') s.solveFor = 'vn';
  const solving = s.solveFor !== 'vn';
  for (const k of ['vn', 'en', 'r1', 'r2', 't', 'b', 'c'] as const)
    if (typeof s[k] !== 'number' || !Number.isFinite(s[k])) throw new InputError(`${LABEL[k]} is not a number.`, [`${LABEL[k]} needs a finite number, such as 1k, 300 or 1M.`]);
  const pos = (k: 'r1' | 'r2' | 't' | 'b' | 'c', why: string) => {
    if (s.solveFor !== k && !(s[k] > 0)) throw new InputError(`${LABEL[k]} must be more than 0.`, [why]);
  };
  pos('r1', 'Thermal noise is proportional to the resistance: e_n² = 4kTR. Enter the resistor’s value.');
  if (s.net !== 'single') pos('r2', 'Enter the second resistor’s value, or choose One resistor.');
  pos('t', 'The noise comes from the thermal motion of the charge carriers, which is set by the absolute temperature in kelvin (°C + 273.15).');
  pos('b', 'The noise power is spread evenly over frequency, so the rms voltage depends on how wide a band is measured.');
  if (s.load === 'cap') pos('c', 'The noise across a capacitor charged through a resistor is kT/C, so the capacitance must be positive.');
  if (solving && s.targetAs === 'en' && (s.solveFor === 'b' || s.solveFor === 'c')) s.targetAs = 'vn';

  const warnings: string[] = [];
  const notes: string[] = [];
  const fail = (why: string, detail: ErrorDetailItem[]) => failReport(ID, why, detail, { solveFor: s.solveFor });
  const target = s.targetAs === 'vn' ? s.vn : s.en;
  if (solving && !(target > 0)) throw new InputError(`${LABEL[s.targetAs]} must be more than 0.`, ['The target noise must be a positive rms value.']);
  const tStr = s.targetAs === 'vn' ? si(target, 'V', 4) : si(target, 'V/√Hz', 4);
  const metric = (p: Partial<JnInputs>) => {
    const o = johnson({ ...inputsOf(s), ...p });
    return s.targetAs === 'vn' ? o.vOut : o.enOut;
  };

  const ranges: Record<string, [number, number]> = { r1: [1e-3, 1e13], t: [1e-3, 1e5], b: [1e-3, 1e15], c: [1e-18, 1] };
  if (solving) {
    const k = s.solveFor as 'r1' | 't' | 'b' | 'c';
    const [lo, hi] = ranges[k];
    // the kT/C ceiling: with a capacitor load the noise in B can never exceed √(kT/C)
    if (s.load === 'cap' && s.targetAs === 'vn' && (k === 'r1' || k === 'b')) {
      const ktc = Math.sqrt((K_B * s.t) / s.c);
      if (target >= ktc)
        return fail(`The target (${tStr}) is at or above the total kT/C noise of the capacitor (${si(ktc, 'V', 4)}).`, [
          'A resistor charging a capacitor forms a low-pass filter. A larger resistor makes more noise but also lowers the corner frequency, and the two cancel: the total noise across the capacitor is kT/C whatever the resistance or the bandwidth.',
          KTC_EQ,
          `With ${si(s.c, 'F', 3)} at ${+s.t.toPrecision(4)} K no resistance or bandwidth can give more than ${si(ktc, 'V', 4)}. To fix it, lower the target, use a smaller capacitor, or a higher temperature.`,
        ]);
    }
    if (s.solveFor === 'r1' && s.net !== 'single') {
      // the second resistor bounds what the pair can reach
      const lim = metric({ r1: s.net === 'series' ? lo : hi });
      const tooLow = s.net === 'series' && target < lim;
      const tooHigh = s.net === 'parallel' && target > lim;
      if (tooLow || tooHigh)
        return fail(
          s.net === 'series'
            ? `The target (${tStr}) is below the noise of the second resistor alone (${s.targetAs === 'vn' ? si(lim, 'V', 4) : si(lim, 'V/√Hz', 4)}).`
            : `The target (${tStr}) is above the noise of the second resistor alone (${s.targetAs === 'vn' ? si(lim, 'V', 4) : si(lim, 'V/√Hz', 4)}).`,
          [
            'Two resistors at one temperature make the noise of their equivalent resistance. In series the total is always more than either resistor, and in parallel always less.',
            V_EQ,
            s.net === 'series' ? 'To fix it, use a smaller second resistor, put them in parallel, or raise the target.' : 'To fix it, use a larger second resistor, put them in series, or lower the target.',
          ],
        );
    }
    const r = invert((x) => metric({ [k]: x }), target, { lo, hi, log: true, samples: 240 });
    if (!r.ok) {
      const a = metric({ [k]: lo });
      const b = metric({ [k]: hi });
      const mn = Math.min(a, b);
      const mx = Math.max(a, b);
      const f = (v: number) => (s.targetAs === 'vn' ? si(v, 'V', 4) : si(v, 'V/√Hz', 4));
      const rng = `${k === 'r1' ? si(lo, 'Ω') : k === 't' ? `${lo} K` : k === 'b' ? si(lo, 'Hz') : si(lo, 'F')} to ${k === 'r1' ? si(hi, 'Ω') : k === 't' ? `${hi.toLocaleString('en-US')} K` : k === 'b' ? si(hi, 'Hz') : si(hi, 'F')}`;
      return fail(`The target (${tStr}) is ${target > mx ? 'above' : 'below'} what any ${LABEL[k].toLowerCase()} from ${rng} gives (${f(target > mx ? mx : mn)}).`, [
        s.load === 'cap' ? 'With a capacitor load the noise is shaped by the RC low-pass filter:' : 'The noise voltage grows with the square root of the resistance, the temperature and the bandwidth:',
        s.load === 'cap' ? KTC_EQ : V_EQ,
        'To fix it, change the target or one of the other inputs so the answer falls in a realistic range.',
      ]);
    }
    (s as any)[k] = r.roots[0];
  }

  const o = johnson(inputsOf(s));
  // ── validity: Planck correction where it matters
  const corrQ = 20 * Math.log10(o.vOutQ / o.vOut);
  const quantum = Math.abs(corrQ) > 0.0043; // 0.05 % in voltage
  if (quantum)
    warnings.push(`Quantum regime: hB/kT = ${o.xB.toPrecision(3)}. Above about kT/h (${si((K_B * s.t) / H, 'Hz', 3)}) the noise per hertz falls below kT, so the classical value overstates it by ${(-corrQ).toFixed(2)} dB; the Planck-corrected value is ${si(o.vOutQ, 'V', 4)}.`);
  if (s.load === 'cap' && 1 / (4 * o.req * s.c) > s.b * 10) notes.push(`The RC noise bandwidth (${si(1 / (4 * o.req * s.c), 'Hz', 3)}) is much wider than B: the noise in B is close to the open-circuit value, well below the full kT/C.`);
  if (s.t > 1000) notes.push('Above about 1000 K most resistor materials change value or fail; the formula itself still holds.');

  const it = (key: string, label: string, value: number | string | null, unit: string, display: string, extra: Partial<ResultItem> = {}): ResultItem => ({ key, label, value, unit, display, ...extra });
  const primary: ResultItem[] = [];
  const solvedLabel: Record<string, [string, string, string, (v: number) => string]> = {
    r1: [s.net === 'single' ? 'Resistance' : 'First resistor', 'R₁', 'Ω', (v) => si(v, 'Ω', 4)],
    t: ['Temperature', 'T', 'K', (v) => `${+v.toPrecision(5)} K`],
    b: ['Bandwidth', 'B', 'Hz', (v) => si(v, 'Hz', 4)],
    c: ['Capacitance', 'C', 'F', (v) => si(v, 'F', 4)],
  };
  if (solving) {
    const [l, sym, u, f] = solvedLabel[s.solveFor];
    const v = (s as any)[s.solveFor] as number;
    primary.push(it(s.solveFor, l, v, u, f(v), { symbol: sym, solved: true, primary: true, note: `for ${s.targetAs === 'vn' ? 'v_n' : 'e_n'} = ${tStr}` }));
  }
  const where = s.load === 'open' ? 'open circuit' : s.load === 'matched' ? 'across R_L = R' : 'across C';
  primary.push(it('vn', 'Noise voltage', o.vOut, 'V', `${si(o.vOut, 'V', 4)} rms`, { symbol: 'v_n', solved: !solving || s.targetAs !== 'vn', primary: true, note: `${where}, in ${si(s.b, 'Hz', 3)}` }));
  primary.push(it('en', 'Noise density', o.enOut, 'V/√Hz', si(o.enOut, 'V/√Hz', 4), { symbol: 'e_n', solved: !solving || s.targetAs !== 'en', primary: true, note: s.load === 'matched' ? 'half of √(4kTR)' : '√(4kTR), low frequency' }));
  if (s.load === 'cap') primary.push(it('ktc', 'kT/C noise', o.vKtc, 'V', `${si(o.vKtc!, 'V', 4)} rms`, { symbol: '√(kT/C)', primary: true, note: 'sampled, all frequencies' }));
  // available power: Nyquist's Planck form kTB·D(X)/X, equal to kTB to rounding unless the page is in the quantum regime
  else primary.push(it('pAvailDbm', 'Available power', wToDbm(o.pAvailQ), 'dBm', `${wToDbm(o.pAvailQ).toFixed(2).replace('-', '−')} dBm`, { symbol: 'kTB', primary: true, note: quantum ? `Planck form; classical kTB ${wToDbm(o.pAvail).toFixed(2).replace('-', '−')} dBm` : `${si(o.pAvailQ, 'W', 4)} into a matched load` }));

  const gS = 'Noise source';
  const gP = 'Power';
  const rest: ResultItem[] = [
    it('req', 'Equivalent resistance', o.req, 'Ω', si(o.req, 'Ω', 4), { symbol: 'R', group: gS, note: s.net === 'single' ? '' : s.net === 'series' ? 'R₁ + R₂' : 'R₁ ∥ R₂' }),
    it('enSrc', 'Voltage density', o.en, 'V/√Hz', si(o.en, 'V/√Hz', 4), { symbol: 'e_n', group: gS, note: '√(4kTR), Thevenin' }),
    it('inD', 'Current density', o.inD, 'A/√Hz', si(o.inD, 'A/√Hz', 4), { symbol: 'i_n', group: gS, note: '√(4kT/R), Norton' }),
    it('vOpen', 'Open-circuit voltage', o.vOpen, 'V', `${si(o.vOpen, 'V', 4)} rms`, { symbol: 'v_oc', group: gS, note: `in ${si(s.b, 'Hz', 3)}` }),
    it('iShort', 'Short-circuit current', o.iShort, 'A', `${si(o.iShort, 'A', 4)} rms`, { symbol: 'i_sc', group: gS }),
    it('pAvail', 'Available noise power', o.pAvailQ, 'W', si(o.pAvailQ, 'W', 4), { symbol: 'kTB', group: gP, note: quantum ? 'kTB·D(X)/X (Nyquist, Planck form)' : '' }),
    it('n0', 'Power density', wToDbm(K_B * s.t), 'dBm/Hz', `${wToDbm(K_B * s.t).toFixed(2).replace('-', '−')} dBm/Hz`, { symbol: 'kT', group: gP, note: quantum ? 'low frequency; falls above kT/h' : '−173.98 dBm/Hz at 290 K' }),
  ];
  if (s.load === 'cap') {
    const tau = o.req * s.c;
    rest.push(
      it('fc', 'RC corner', 1 / (2 * Math.PI * tau), 'Hz', si(1 / (2 * Math.PI * tau), 'Hz', 4), { symbol: 'f_c', group: 'RC filter', note: '1/(2πRC)' }),
      it('enbw', 'Noise bandwidth', 1 / (4 * tau), 'Hz', si(1 / (4 * tau), 'Hz', 4), { symbol: 'B_n', group: 'RC filter', note: '1/(4RC) = (π/2)·f_c' }),
      it('fracKtc', 'Share of kT/C in B', (o.vOut / o.vKtc!) ** 2, '', `${(100 * (o.vOut / o.vKtc!) ** 2).toFixed(2)} %`, { group: 'RC filter' }),
      it('qn', 'Charge noise', Math.sqrt(K_B * s.t * s.c), 'C', `${si(Math.sqrt(K_B * s.t * s.c), 'C', 4)} = ${(Math.sqrt(K_B * s.t * s.c) / 1.602176634e-19).toPrecision(4)} e⁻`, { symbol: '√(kTC)', group: 'RC filter', note: 'reset noise of a pixel / S&H' }),
    );
  }
  if (s.load === 'matched') rest.push(it('vLoad', 'Voltage across R_L', o.vOut, 'V', `${si(o.vOut, 'V', 4)} rms`, { symbol: 'v_L', group: gP, note: 'v_oc/2, power kTB' }));
  if (s.net !== 'single') {
    // each resistor's own noise and its share at the output terminals
    const g1 = s.net === 'series' ? 1 : s.r2 / (s.r1 + s.r2);
    const g2 = s.net === 'series' ? 1 : s.r1 / (s.r1 + s.r2);
    const e1 = Math.sqrt(4 * K_B * s.t * s.r1);
    const e2 = Math.sqrt(4 * K_B * s.t * s.r2);
    rest.push(
      it('en1', 'R₁ own density', e1, 'V/√Hz', si(e1, 'V/√Hz', 4), { symbol: 'e_n1', group: 'Each resistor', note: `${si(e1 * g1, 'V/√Hz', 3)} at the terminals` }),
      it('en2', 'R₂ own density', e2, 'V/√Hz', si(e2, 'V/√Hz', 4), { symbol: 'e_n2', group: 'Each resistor', note: `${si(e2 * g2, 'V/√Hz', 3)} at the terminals` }),
      it('share1', 'R₁ share of the power', (e1 * g1) ** 2 / ((e1 * g1) ** 2 + (e2 * g2) ** 2), '', `${((100 * (e1 * g1) ** 2) / ((e1 * g1) ** 2 + (e2 * g2) ** 2)).toFixed(1)} %`, { group: 'Each resistor' }),
    );
  }
  if (quantum) {
    rest.push(
      it('xB', 'hB / kT', o.xB, '', o.xB.toPrecision(4), { group: 'Quantum correction' }),
      it('vnPlanck', 'Planck-corrected v_n', o.vOutQ, 'V', `${si(o.vOutQ, 'V', 4)} rms`, { group: 'Quantum correction', note: `${corrQ.toFixed(3)} dB vs classical (Nyquist 1928)` }),
      it('enSym', 'Symmetrized e_n at f = B', enSymmetrized(o.req, s.b, s.t), 'V/√Hz', si(enSymmetrized(o.req, s.b, s.t), 'V/√Hz', 4), { group: 'Quantum correction', note: 'Callen–Welton, open circuit, incl. zero-point hf/2: delivers no power' }),
    );
  }
  const report: CalcReport = { calc: ID, ok: true, solveFor: s.solveFor, results: [...primary, ...rest], graphs: [], tables: [], warnings, notes };
  report.summary = `${si(o.req, 'Ω', 4)} at ${+s.t.toPrecision(5)} K · ${si(o.en, 'V/√Hz', 3)} · ${si(o.vOut, 'V', 4)} rms ${where} in ${si(s.b, 'Hz', 3)}`;
  notes.push('Classical Johnson–Nyquist noise: white up to about kT/h (6 THz at 290 K); excess (1/f, current) noise of real resistors with DC across them is not included.');
  report.details = { ...o, quantum };
  report.graphs = graphs(s, o.vOut, o.req);
  return report;
}

function logspace(a: number, b: number, n: number): number[] {
  return Array.from({ length: n }, (_, i) => a * (b / a) ** (i / (n - 1)));
}

function graphs(s: JnState, vOut: number, req: number): GraphSpec[] {
  const kt = K_B * s.t;
  const fq = kt / H;
  const lo = Math.max(1e-3, s.b * 1e-4);
  const hi = Math.min(1e18, Math.max(s.b * 100, fq * 10 < s.b * 1e6 ? fq * 10 : 0));
  const fs = logspace(lo, hi, 241);
  const g = s.load === 'matched' ? 0.5 : 1;
  const tau = req * s.c;
  const rc = (f: number) => (s.load === 'cap' ? 1 / (1 + (2 * Math.PI * f * tau) ** 2) : 1);
  const planck = (f: number) => {
    const x = (H * f) / kt;
    return x < 1e-8 ? 1 - x / 2 : x / Math.expm1(x);
  };
  const en0 = Math.sqrt(4 * kt * req) * g;
  const series: GraphSpec['series'] = [
    { label: 'Classical √(4kTR)', x: fs, y: fs.map((f) => en0 * Math.sqrt(rc(f))), axis: 'd', color: '#9a8f7a', width: 1.4, dash: [5, 3] },
    { label: 'With Planck factor', x: fs, y: fs.map((f) => Math.max(en0 * 1e-4, en0 * Math.sqrt(rc(f) * planck(f)))), axis: 'd', width: 2.4 },
  ];
  series[0].y = series[0].y.map((v) => Math.max(en0 * 1e-4, v)); // floor 80 dB down, so the log axis stays readable
  const g1: GraphSpec = {
    id: 'density',
    title: 'Noise density vs frequency',
    subtitle: `${si(req, 'Ω', 3)} at ${+s.t.toPrecision(4)} K${s.load === 'cap' ? `, RC corner ${si(1 / (2 * Math.PI * tau), 'Hz', 3)}` : ''}; white up to kT/h = ${si(fq, 'Hz', 3)}`,
    x: { label: 'Frequency', unit: 'Hz', log: true },
    y: [{ id: 'd', label: 'Density', unit: 'V/√Hz', log: true, min: en0 * 1e-4, max: en0 * 2 }],
    series,
    vlines: [{ value: s.b, label: `B = ${si(s.b, 'Hz', 3)}` }, ...(fq < hi && fq > lo ? [{ value: fq, label: 'kT/h', color: '#8b1e1e', dash: [2, 3] }] : [])],
  };
  // v_n vs the resistance (or the capacitance with a capacitor load), with the operating point
  const xs = s.load === 'cap' ? logspace(Math.max(1e-18, s.c / 1e3), Math.min(1, s.c * 1e3), 181) : logspace(Math.max(1e-3, req / 1e4), Math.min(1e13, req * 1e4), 181);
  const vAt = (x: number, t: number) => {
    const o = johnson({ net: 'single', r1: s.load === 'cap' ? req : x, r2: 1, t, b: s.b, load: s.load, c: s.load === 'cap' ? x : s.c }, false);
    return o.vOut;
  };
  const temps = [s.t, ...[290, 77].filter((t) => Math.abs(t / s.t - 1) > 0.05)];
  const g2: GraphSpec = {
    id: s.load === 'cap' ? 'vn-vs-c' : 'vn-vs-r',
    title: s.load === 'cap' ? 'Noise vs capacitance' : 'Noise vs resistance',
    subtitle: `rms in ${si(s.b, 'Hz', 3)}, ${s.load === 'open' ? 'open circuit' : s.load === 'matched' ? 'matched load' : 'across C'}`,
    x: { label: s.load === 'cap' ? 'Capacitance' : 'Resistance', unit: s.load === 'cap' ? 'F' : 'Ω', log: true },
    y: [{ id: 'v', label: 'Noise voltage', unit: 'V', log: true }],
    series: temps.map((t, i) => ({ label: `${+t.toPrecision(4)} K`, x: xs, y: xs.map((x) => vAt(x, t)), axis: 'v', width: i === 0 ? 2.4 : 1.3, color: i === 0 ? undefined : ['#c47b17', '#4f8a8b'][i - 1], dash: i === 0 ? undefined : [5, 3] })),
    markers: [{ x: s.load === 'cap' ? s.c : req, y: vOut, axis: 'v', label: si(vOut, 'V', 3) }],
  };
  return [g1, g2];
}

export const def: CalcDef<JnState> = {
  id: ID,
  version: '0.1.0',
  method:
    'Johnson–Nyquist thermal noise e_n² = 4kTR, v_n = √(4kTRB), i_n² = 4kT/R, available power kTB (Johnson 1928; Nyquist 1928); resistor networks at one temperature have the noise of their equivalent resistance; RC load integrated in closed form, (2kT/πC)·atan(2πRCB) → kT/C; Planck correction hf/(e^{hf/kT} − 1) (Nyquist 1928), used for the available power kTB·D(X)/X and shown for v_n when it changes the result; the Callen–Welton zero-point term only as a labelled symmetrized density (it carries no power). Solve-for uses bracketed Brent root finding on the same forward equations.',
  fields,
  defaults,
  solve: {
    default: 'vn',
    analysis: 'vn',
    options: [
      { key: 'vn', label: 'Noise voltage and density (analysis)' },
      { key: 'r1', label: 'Resistance for a target noise' },
      { key: 'b', label: 'Bandwidth for a target noise' },
      { key: 't', label: 'Temperature for a target noise' },
      { key: 'c', label: 'Capacitance for a target (capacitor load)' },
    ],
  },
  compute,
  controls: {
    targetAs: (raw) => {
      const v = String(raw);
      if (!['vn', 'en'].includes(v)) throw new Error('targetAs must be one of "vn", "en"');
      return v;
    },
  },
  examples: [
    { id: 'r1k', label: '1 kΩ at 300 K in 1 MHz: 4.07 µV rms (4.07 nV/√Hz)', state: defaults() },
    { id: 'ktb-50', label: '50 Ω at 290 K, matched: kTB = −114 dBm in 1 MHz', state: { solveFor: 'vn', targetAs: 'vn', net: 'single', r1: 50, r1Unit: 'Ω', t: 290, b: 1e6, bUnit: 'MHz', load: 'matched' } },
    { id: 'ktc-1p', label: 'Sampling capacitor 1 pF at 300 K: kT/C = 64 µV rms', state: { solveFor: 'vn', targetAs: 'vn', net: 'single', r1: 1e3, r1Unit: 'kΩ', t: 300, b: 1e12, bUnit: 'GHz', load: 'cap', c: 1e-12, cUnit: 'pF' } },
    { id: 'r-for-density', label: 'Resistor for 1 nV/√Hz at 300 K (≈ 60 Ω)', state: { solveFor: 'r1', targetAs: 'en', en: 1e-9, net: 'single', r1: 100, r1Unit: 'Ω', t: 300, b: 1e3, bUnit: 'kHz', load: 'open' } },
    { id: 'parallel', label: '10 kΩ ∥ 10 kΩ = 5 kΩ: the noise of the equivalent', state: { solveFor: 'vn', targetAs: 'vn', net: 'parallel', r1: 10e3, r1Unit: 'kΩ', r2: 10e3, r2Unit: 'kΩ', t: 300, b: 20e3, bUnit: 'kHz', load: 'open' } },
    { id: 'cryo', label: '50 Ω at 20 mK in 10 GHz: Planck correction', state: { solveFor: 'vn', targetAs: 'vn', net: 'single', r1: 50, r1Unit: 'Ω', t: 0.02, b: 10e9, bUnit: 'GHz', load: 'matched' } },
  ],
};
