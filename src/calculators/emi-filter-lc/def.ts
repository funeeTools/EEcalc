/** EMI filter LC — calculator definition (inputs, solve-for, report). DOM-free. */

import type { CalcDef, CalcReport, ErrorDetailItem, GraphSpec, ResultItem } from '@/core/calc/types';
import { InputError, emptyReport, errorReport, failReport } from '@/core/calc/types';
import { invert } from '@/core/calc/solve';
import { bracketE } from '@/core/eseries';
import type { FieldSpec } from '@/core/form/form';
import { abs } from '@/core/math/complex';
import { si } from '@/core/units';
import { U_CAP, U_FREQ, U_IND, U_OHM, withDefault } from '@/core/unitsets';
import { type LcParts, type Topo, f0Of, insertionLoss, logspace, outputImpedance, peakGain, qIdeal, r0Of, rdOptimum, zPeakOptimum } from './model';

export const ID = 'emc/emi-filter-lc';

/** Source / load terminations. CISPR 17 measures filters in 50 Ω and in the 0.1 Ω / 100 Ω “approximate worst case”. */
export const SYSTEMS: Record<string, { rs: number; rl: number } | null> = {
  Custom: null,
  '50 Ω / 50 Ω (CISPR 17)': { rs: 50, rl: 50 },
  '0.1 Ω / 100 Ω (CISPR 17 worst case)': { rs: 0.1, rl: 100 },
  '100 Ω / 0.1 Ω (CISPR 17 worst case)': { rs: 100, rl: 0.1 },
  'Converter 0.1 Ω → LISN 50 Ω': { rs: 0.1, rl: 50 },
  'LISN 50 Ω → converter 0.1 Ω': { rs: 50, rl: 0.1 },
};

export const TOPOS: { value: Topo; label: string }[] = [
  { value: 'lc', label: 'LC: L toward source' },
  { value: 'cl', label: 'CL: C toward source' },
  { value: 'pi', label: 'π: C–L–C' },
  { value: 't', label: 'T: L–C–L' },
];

export interface LcState {
  solveFor: 'il' | 'l' | 'c';
  topo: Topo;
  system: string;
  rs: number;
  rsUnit: string;
  rl: number;
  rlUnit: string;
  f: number;
  fUnit: string;
  /** insertion loss at f (dB): the target when solving for L or C */
  il: number;
  l: number;
  lUnit: string;
  c: number;
  cUnit: string;
  rdc: number;
  rdcUnit: string;
  cp: number;
  cpUnit: string;
  esr: number;
  esrUnit: string;
  esl: number;
  eslUnit: string;
  damp: 'none' | 'rc';
  /** C_d / C */
  n: number;
  /** damping resistor; null = the optimum */
  rd: number | null;
  rdUnit: string;
  idc: number;
  eseries: string;
}

export const defaults = (): LcState => ({
  solveFor: 'l',
  topo: 'lc',
  system: '50 Ω / 50 Ω (CISPR 17)',
  rs: 50,
  rsUnit: 'Ω',
  rl: 50,
  rlUnit: 'Ω',
  f: 150e3,
  fUnit: 'kHz',
  il: 40,
  l: 219.5e-6,
  lUnit: 'µH',
  c: 1e-6,
  cUnit: 'µF',
  rdc: 0.02,
  rdcUnit: 'mΩ',
  cp: 3e-12,
  cpUnit: 'pF',
  esr: 0.01,
  esrUnit: 'mΩ',
  esl: 1e-9,
  eslUnit: 'nH',
  damp: 'none',
  n: 4,
  rd: null,
  rdUnit: 'Ω',
  idc: 1,
  eseries: 'E12',
});

const U_R = { ...U_OHM };
const U_L = withDefault(U_IND, 'µH');
const U_C = withDefault(U_CAP, 'µF');
const nL = (t: Topo) => (t === 't' ? 2 : 1);
const nC = (t: Topo) => (t === 'pi' ? 2 : 1);

const fields: FieldSpec[] = [
  {
    kind: 'section',
    title: 'Filter',
    note: 'Click ◎ on L or C to size it for the insertion loss at f.',
    fields: [
      {
        kind: 'select',
        key: 'topo',
        label: 'Topology',
        options: TOPOS,
        help: 'Put the inductor toward the low-impedance side and the capacitor toward the high-impedance side. π uses two equal capacitors C, T two equal inductors L.',
      },
      { kind: 'number', key: 'l', symbol: 'L', label: 'Inductance (each)', units: U_L, unitKey: 'lUnit', solvable: true, min: 1e-9, max: 1, limitNote: 'The filter needs a real inductor: from 1 nH (a short trace) to 1 H (a large mains choke).', help: 'Series inductance. In the T topology each of the two inductors has this value.' },
      { kind: 'number', key: 'c', symbol: 'C', label: 'Capacitance (each)', units: U_C, unitKey: 'cUnit', solvable: true, min: 1e-12, max: 0.1, limitNote: 'The filter needs a real capacitor: from 1 pF to 100 mF.', help: 'Shunt capacitance. In the π topology each of the two capacitors has this value. Use the value at the working DC bias for ceramics.' },
    ],
  },
  {
    kind: 'section',
    title: 'Target',
    fields: [
      { kind: 'number', key: 'f', symbol: 'f', label: 'Frequency', units: U_FREQ, unitKey: 'fUnit', min: 1, max: 1e9, limitNote: 'The frequency where the attenuation is judged: from 1 Hz to 1 GHz.', help: 'Where the attenuation matters: the lowest noise frequency to suppress, e.g. 150 kHz (start of the CISPR conducted band) or the switching frequency.' },
      { kind: 'number', key: 'il', symbol: 'IL', label: 'Insertion loss at f', suffix: 'dB', solvable: true, min: -100, max: 300, help: 'How much the filter lowers the noise reaching the load at f, compared with no filter (CISPR 17 definition). It is the target when L or C is solved; negative means the filter amplifies (resonance).' },
    ],
  },
  {
    kind: 'section',
    title: 'Source and load',
    fields: [
      {
        kind: 'select',
        key: 'system',
        label: 'Source / load',
        options: Object.keys(SYSTEMS),
        apply: (v, s) => {
          const m = SYSTEMS[v];
          if (m) Object.assign(s, m);
        },
        help: 'The impedances on each side set how well the filter works. CISPR 17 measures filters between 50 Ω terminations and in a 0.1 Ω / 100 Ω worst case. A switching converter is a low-impedance noise source; a LISN is 50 Ω.',
      },
      { kind: 'number', key: 'rs', symbol: 'R_s', label: 'Source resistance', units: U_R, unitKey: 'rsUnit', min: 1e-4, max: 1e6, limitNote: 'Insertion loss compares the load voltage with and without the filter, so it needs a real, positive source resistance (0.1 mΩ to 1 MΩ).', help: 'Resistance of the noise source, on the side of the first part listed in the topology.' },
      { kind: 'number', key: 'rl', symbol: 'R_l', label: 'Load resistance', units: U_R, unitKey: 'rlUnit', min: 1e-4, max: 1e6, limitNote: 'Insertion loss compares the load voltage with and without the filter, so it needs a real, positive load resistance (0.1 mΩ to 1 MΩ).', help: 'Resistance of what the filter protects (a LISN or receiver is 50 Ω).' },
    ],
  },
  {
    kind: 'section',
    title: 'Damping',
    fields: [
      {
        kind: 'select',
        key: 'damp',
        label: 'Damping leg',
        options: [
          { value: 'none', label: 'None' },
          { value: 'rc', label: 'R_d + C_d across C' },
        ],
        help: 'A resistor R_d in series with a large capacitor C_d, across the load-side capacitor (Middlebrook). C_d blocks DC so R_d only dissipates ripple power.',
      },
      { kind: 'number', key: 'n', symbol: 'n', label: 'Damping C ratio', min: 0.05, max: 1000, visible: (s) => s.damp === 'rc', limitNote: 'The blocking capacitor is sized as a multiple of C, from 0.05 to 1000 times.', help: 'C_d = n·C. Larger n damps better: the optimum peak output impedance falls as R₀·√(2(2+n))/n. n = 4 is a common choice.' },
      { kind: 'number', key: 'rd', symbol: 'R_d', label: 'Damping resistor', units: U_R, unitKey: 'rdUnit', optional: true, zeroHint: 'optimum', min: 1e-4, max: 1e6, visible: (s) => s.damp === 'rc', help: 'Leave blank to use the optimum for this n (Erickson & Maksimović §10.4.1). A real part is often the ESR of an electrolytic C_d.' },
    ],
  },
  {
    kind: 'section',
    title: 'Parasitics',
    collapsed: true,
    fields: [
      { kind: 'number', key: 'rdc', symbol: 'R_dc', label: 'Inductor DCR', units: withDefault(U_OHM, 'mΩ'), unitKey: 'rdcUnit', min: 0, max: 1e3, limitNote: 'A resistance cannot be negative: 0 Ω is an ideal inductor.', help: 'DC resistance of each inductor, from its data sheet. Sets the DC drop and copper loss and adds a little damping.' },
      { kind: 'number', key: 'cp', symbol: 'C_p', label: 'Winding capacitance', units: withDefault(U_CAP, 'pF'), unitKey: 'cpUnit', min: 0, max: 1e-6, limitNote: 'A capacitance cannot be negative: 0 is an ideal inductor with no self-resonance.', help: 'Capacitance across each inductor. From a data-sheet self-resonant frequency: C_p = 1/((2π·SRF)²·L). Above SRF the inductor acts as a capacitor.' },
      { kind: 'number', key: 'esr', symbol: 'ESR', label: 'Capacitor ESR', units: withDefault(U_OHM, 'mΩ'), unitKey: 'esrUnit', min: 0, max: 1e3, limitNote: 'A resistance cannot be negative: 0 Ω is an ideal capacitor.', help: 'Series resistance of each capacitor (a few mΩ for ceramics, tens to hundreds of mΩ for electrolytics).' },
      { kind: 'number', key: 'esl', symbol: 'ESL', label: 'Capacitor ESL', units: withDefault(U_IND, 'nH'), unitKey: 'eslUnit', min: 0, max: 1e-6, limitNote: 'An inductance cannot be negative: 0 is an ideal capacitor.', help: 'Series inductance of each capacitor including its pads and vias (about 0.5–2 nH for an SMD ceramic). Above the capacitor’s series resonance it acts as an inductor.' },
      { kind: 'number', key: 'idc', symbol: 'I_DC', label: 'DC current', unit: 'A', min: 0, max: 1e3, limitNote: 'Enter the size of the DC current, 0 A or more.', help: 'Load current through the inductors, for the DC drop and copper loss. Check it against the inductor’s saturation and rated current.' },
      { kind: 'select', key: 'eseries', label: 'Preferred values', options: ['E6', 'E12', 'E24'], help: 'Series used to round a solved L or C up to a part you can buy. Inductors and capacitors are mostly E6/E12.' },
    ],
  },
];

const fL = (h: number) => si(h, 'H', 4);
const fC = (c: number) => si(c, 'F', 4);
const fR = (r: number, d = 4) => si(r, 'Ω', d);
const fF = (f: number, d = 4) => si(f, 'Hz', d);
const fDb = (d: number) => `${d < 0 ? '−' : ''}${Math.abs(d).toFixed(2)} dB`;

function finite(name: string, v: unknown): number {
  if (typeof v !== 'number' || !Number.isFinite(v)) throw new InputError(`${name} is not a number.`, [`${name} needs a finite number, such as 10u, 150k or 50.`]);
  return v;
}

export const partsOf = (s: LcState): LcParts => {
  const damp = s.damp === 'rc' ? { cd: s.n * s.c, rd: s.rd ?? rdOptimum(r0Of(s.l, s.c), s.n) } : null;
  return { topo: s.topo, l: s.l, c: s.c, rdc: s.rdc, cp: s.cp, esr: s.esr, esl: s.esl, damp };
};

const ilOf = (s: LcState) => insertionLoss(partsOf(s), s.f, s.rs, s.rl);

export function compute(st: LcState): CalcReport {
  try {
    return run(st);
  } catch (e) {
    return { ...errorReport(ID, e), solveFor: st.solveFor };
  }
}

const RANGE = { l: [1e-9, 1], c: [1e-12, 0.1] } as const;

function run(st: LcState): CalcReport {
  const s: LcState = { ...st };
  const k = s.solveFor;
  if (!TOPOS.some((t) => t.value === s.topo)) throw new InputError(`Unknown topology "${String(s.topo)}".`, ['Choose LC, CL, π or T in the Topology box.']);
  const pos = (name: string, v: unknown, why: string) => {
    if (!(finite(name, v) > 0)) throw new InputError(`${name} must be more than 0.`, [why]);
  };
  const nonneg = (name: string, v: unknown, why: string) => {
    if (!(finite(name, v) >= 0)) throw new InputError(`${name} cannot be negative.`, [why]);
  };
  if (k !== 'l') pos('Inductance', s.l, 'The series inductor is what blocks the noise current; a filter without one is just a capacitor. Enter its value, e.g. 10 µH.');
  if (k !== 'c') pos('Capacitance', s.c, 'The shunt capacitor is what shorts the noise to ground; a filter without one is just an inductor. Enter its value, e.g. 1 µF.');
  pos('Frequency', s.f, 'The insertion loss is worked out at this frequency. At 0 Hz an inductor has no impedance and a capacitor has no admittance, so a low-pass filter does nothing.');
  if (k !== 'il') finite('Insertion loss', s.il);
  pos('Source resistance', s.rs, 'Insertion loss compares the load voltage with and without the filter, so it needs a real source resistance: 50 Ω for CISPR 17, about 0.1 Ω for a converter.');
  pos('Load resistance', s.rl, 'Insertion loss compares the load voltage with and without the filter, so it needs a real load resistance: 50 Ω for a LISN or receiver.');
  nonneg('Inductor DCR', s.rdc, 'The DC resistance of the winding is 0 Ω (ideal) or more.');
  nonneg('Winding capacitance', s.cp, 'The capacitance across the winding is 0 (ideal) or more, typically a few pF.');
  nonneg('Capacitor ESR', s.esr, 'The series resistance of the capacitor is 0 Ω (ideal) or more.');
  nonneg('Capacitor ESL', s.esl, 'The series inductance of the capacitor is 0 (ideal) or more, typically about 1 nH.');
  nonneg('DC current', s.idc, 'Enter the size of the DC load current, 0 A or more.');
  if (s.damp === 'rc') {
    pos('Damping C ratio', s.n, 'The blocking capacitor C_d is n times the filter capacitor; n must be positive (4 is typical).');
    if (s.rd != null) pos('Damping resistor', s.rd, 'A 0 Ω damping resistor just puts C_d straight across C and damps nothing. Leave the box blank for the optimum value.');
  }

  if (k === 'l' || k === 'c') {
    const fail = solveElement(s, k);
    if (fail) return fail;
  } else s.il = ilOf(s);
  return report(s);
}

/** Size L or C for the target insertion loss; returns a failure report or null (s updated in place). */
function solveElement(s: LcState, k: 'l' | 'c'): CalcReport | null {
  const target = s.il;
  const [lo, hi] = RANGE[k];
  const g = (x: number) => ilOf({ ...s, [k]: x });
  const r = invert(g, target, { lo, hi, samples: 200 });
  // the root on the rising branch (more L or C gives more loss there), the smallest such value.
  // Above a part's self-resonance IL is not monotonic in L or C, so a state built from a larger part can solve
  // back to a smaller one with the same IL (mode-switch harness "roundtrip" flag on the esl-limit example: both
  // answers are correct; the smallest is the cheaper part).
  const rising = r.roots.filter((x) => g(x * (1 + 1e-4)) >= g(x * (1 - 1e-4)));
  const root = rising[0] ?? r.roots[0];
  const name = k === 'l' ? 'inductance' : 'capacitance';
  const other = k === 'l' ? `the capacitance (${fC(s.c)})` : `the inductance (${fL(s.l)})`;
  if (root == null) {
    const xs = logspace(lo, hi, 200);
    const ils = xs.map(g);
    const iMax = ils.indexOf(Math.max(...ils));
    const best = ils[iMax];
    const fmt = k === 'l' ? fL : fC;
    const explain: ErrorDetailItem[] = [
      'Insertion loss compares the noise voltage on the load without and with the filter. Each series inductor and shunt capacitor adds about 20 dB per decade above the corner frequency, but only until a parasitic takes over:',
      { eq: 'IL = 20·log₁₀ |(A·R_l + B + C·R_s·R_l + D·R_s) / (R_s + R_l)|' },
    ];
    if (target > best) {
      explain.push(
        `Sweeping the ${name} from ${fmt(lo)} to ${fmt(hi)} the most this filter gives at ${fF(s.f)} is ${fDb(best)} (with ${fmt(xs[iMax])}). The capacitor’s ESL and ESR, the inductor’s winding capacitance and the low source or load resistance cap the loss.`,
        `To fix it, raise ${other}, lower the parasitics (smaller ESL, a coil with less winding capacitance), use a π or T section or a second stage, or lower the target.`,
      );
      return failReport(ID, `The target insertion loss (${fDb(target)} at ${fF(s.f)}) is more than this filter can give by changing the ${name} (at most ${fDb(best)}).`, explain, { solveFor: k });
    }
    explain.push(`Even the smallest ${name} (${fmt(lo)}) gives ${fDb(ils[0])} at ${fF(s.f)}: ${other} alone already gives more loss than the target. To fix it, switch to analysis (◎ on the insertion loss), raise the target, or lower ${other}.`);
    return failReport(ID, `The target insertion loss (${fDb(target)}) is lower than what ${other} gives on its own (${fDb(ils[0])}).`, explain, { solveFor: k });
  }
  s[k] = root;
  return null;
}

function report(s: LcState): CalcReport {
  const rep: CalcReport = { ...emptyReport(ID), solveFor: s.solveFor };
  const k = s.solveFor;
  const p = partsOf(s);
  const undamped: LcParts = { ...p, damp: null };
  const ideal: LcParts = { ...undamped, rdc: 0, cp: 0, esr: 0, esl: 0 };
  const il = insertionLoss(p, s.f, s.rs, s.rl);
  const f0 = f0Of(s.l, s.c);
  const r0 = r0Of(s.l, s.c);
  const q = qIdeal(s.topo, s.l, s.c, s.rs, s.rl);
  const lo = Math.max(1, Math.min(s.f, f0) / 30);
  const hi = Math.min(1e10, Math.max(s.f, f0) * 300);
  const ilDc = insertionLoss(p, lo / 10, s.rs, s.rl);
  const pk = peakGain((f) => -insertionLoss(p, f, s.rs, s.rl), lo, Math.min(hi, f0 * 30));
  const peaking = Math.max(0, pk.db + ilDc);
  const pkUnd = peakGain((f) => -insertionLoss(undamped, f, s.rs, s.rl), lo, Math.min(hi, f0 * 30));
  const zoPk = peakGain((f) => abs(outputImpedance(p, f, 0)), lo, Math.min(hi, f0 * 30));
  const zoPkUnd = peakGain((f) => abs(outputImpedance(undamped, f, 0)), lo, Math.min(hi, f0 * 30));
  const srfL = s.cp > 0 ? f0Of(s.l, s.cp) : Infinity;
  const srfC = s.esl > 0 ? f0Of(s.esl, s.c) : Infinity;
  const item = (key: string, label: string, value: number | string | null, unit: string, display: string, extra: Partial<ResultItem> = {}): ResultItem => ({ key, label, value, unit, display, ...extra });

  const prim: ResultItem[] = [];
  if (k === 'l') prim.push(item('l', `Inductance${nL(s.topo) > 1 ? ' (each)' : ''}`, s.l, 'H', fL(s.l), { symbol: 'L', primary: true, solved: true, note: `for ${fDb(s.il)} at ${fF(s.f)}` }));
  if (k === 'c') prim.push(item('c', `Capacitance${nC(s.topo) > 1 ? ' (each)' : ''}`, s.c, 'F', fC(s.c), { symbol: 'C', primary: true, solved: true, note: `for ${fDb(s.il)} at ${fF(s.f)}` }));
  prim.push(item('il', `Insertion loss at ${fF(s.f)}`, il, 'dB', fDb(il), { symbol: 'IL', primary: true, solved: k === 'il', tone: il < 0 ? 'warn' : '', note: `${fR(s.rs, 3)} → ${fR(s.rl, 3)}` }));
  prim.push(item('f0', 'Corner frequency', f0, 'Hz', fF(f0), { symbol: 'f₀', primary: true, note: '1/(2π√(LC))' }));
  prim.push(item('peak', 'Resonance peak', peaking, 'dB', peaking < 0.05 ? 'none' : `+${peaking.toFixed(2)} dB`, { symbol: 'G_pk', primary: true, tone: peaking > 6 ? 'fail' : peaking > 3 ? 'warn' : '', note: peaking < 0.05 ? 'no gain above DC' : `at ${fF(pk.f, 3)}` }));

  const sec: ResultItem[] = [
    ...(k !== 'l' ? [item('l', 'Inductance', s.l, 'H', fL(s.l), { symbol: 'L', group: 'Section' })] : []),
    ...(k !== 'c' ? [item('c', 'Capacitance', s.c, 'F', fC(s.c), { symbol: 'C', group: 'Section' })] : []),
    item('r0', 'Characteristic impedance', r0, 'Ω', fR(r0), { symbol: 'R₀', group: 'Section', note: '√(L/C)' }),
    item('q', 'Q (ideal parts)', q, '', q == null ? 'n/a for π and T' : q.toPrecision(3), { symbol: 'Q', group: 'Section', note: q == null ? 'see resonance peak' : 'from R_s, R_l and R₀' }),
    item('ilDc', 'Loss at low frequency', ilDc, 'dB', fDb(ilDc), { symbol: 'IL_DC', group: 'Section', note: 'from the DCR' }),
    item('il10', 'Insertion loss at 10·f₀', insertionLoss(p, 10 * f0, s.rs, s.rl), 'dB', fDb(insertionLoss(p, 10 * f0, s.rs, s.rl)), { symbol: 'IL(10f₀)', group: 'Section' }),
    item('ilIdeal', 'Same with ideal parts', insertionLoss(ideal, s.f, s.rs, s.rl), 'dB', fDb(insertionLoss(ideal, s.f, s.rs, s.rl)), { symbol: 'IL_ideal', group: 'Section', note: `at ${fF(s.f)}` }),
  ];
  // damping. Erickson's optimum is for a capacitor at the output (LC, π): with the source shorted, CL and T end in
  // an inductor, so their output impedance rises with f and has no peak to minimise (review 2026-11-28).
  const nSug = 4;
  const zoApplies = s.topo === 'lc' || s.topo === 'pi';
  const rdOpt = rdOptimum(r0, s.damp === 'rc' ? s.n : nSug);
  if (zoApplies) sec.push(item('zoPk', 'Peak output impedance', zoPk.db, 'Ω', fR(zoPk.db, 3), { symbol: '‖Z_o‖max', group: 'Damping', note: `stiff source, at ${fF(zoPk.f, 3)}` }));
  else sec.push(item('zoPk', 'Peak output impedance', null, 'Ω', 'n/a: inductor at the output', { symbol: '‖Z_o‖max', group: 'Damping', note: 'rises with f when the source is shorted' }));
  if (s.damp === 'rc' && p.damp) {
    sec.push(
      item('cd', 'Blocking capacitor', p.damp.cd, 'F', fC(p.damp.cd), { symbol: 'C_d', group: 'Damping', note: `${+s.n.toPrecision(4)} × C` }),
      item('rdUsed', 'Damping resistor', p.damp.rd, 'Ω', fR(p.damp.rd), { symbol: 'R_d', group: 'Damping', note: s.rd == null ? (zoApplies ? 'optimum' : 'Erickson value (derived for LC/π)') : `optimum ${fR(rdOpt, 3)}` }),
      ...(zoApplies
        ? [
            item('zoPkOpt', 'Optimum-damped peak', zPeakOptimum(r0, s.n), 'Ω', fR(zPeakOptimum(r0, s.n), 3), { symbol: '‖Z_o‖mm', group: 'Damping', note: 'R₀√(2(2+n))/n, ideal parts' }),
            item('zoPkUnd', 'Undamped peak', zoPkUnd.db, 'Ω', fR(zoPkUnd.db, 3), { symbol: '‖Z_o‖₀', group: 'Damping' }),
          ]
        : []),
      item('peakUnd', 'Undamped resonance peak', Math.max(0, pkUnd.db + ilDc), 'dB', `+${Math.max(0, pkUnd.db + ilDc).toFixed(2)} dB`, { group: 'Damping' }),
    );
  } else if (zoApplies) {
    sec.push(item('rdSuggest', 'Suggested damping', rdOpt, 'Ω', `C_d = ${fC(nSug * s.c)}, R_d = ${fR(rdOpt, 3)}`, { group: 'Damping', note: `n = 4 → peak ‖Z_o‖ ${fR(zPeakOptimum(r0, nSug), 3)}` }));
  }
  // parts
  if (k === 'l' || k === 'c') {
    const [below, above] = bracketE(s.eseries, s[k]);
    const ilUp = ilOf({ ...s, [k]: above });
    const ilDn = ilOf({ ...s, [k]: below });
    const fmt = k === 'l' ? fL : fC;
    sec.push(
      item('eUp', `${s.eseries} value above`, above, k === 'l' ? 'H' : 'F', `${fmt(above)} → ${fDb(ilUp)}`, { group: 'Preferred values', tone: ilUp >= s.il - 1e-9 ? 'pass' : 'warn' }),
      item('eDown', `${s.eseries} value below`, below, k === 'l' ? 'H' : 'F', `${fmt(below)} → ${fDb(ilDn)}`, { group: 'Preferred values', tone: ilDn >= s.il - 1e-9 ? 'pass' : 'warn' }),
    );
  }
  sec.push(
    item('srfL', 'Inductor self-resonance', Number.isFinite(srfL) ? srfL : null, 'Hz', Number.isFinite(srfL) ? fF(srfL, 3) : 'none (C_p = 0)', { symbol: 'SRF_L', group: 'Parts', tone: srfL < s.f ? 'warn' : '' }),
    item('srfC', 'Capacitor self-resonance', Number.isFinite(srfC) ? srfC : null, 'Hz', Number.isFinite(srfC) ? fF(srfC, 3) : 'none (ESL = 0)', { symbol: 'SRF_C', group: 'Parts', tone: srfC < s.f ? 'warn' : '' }),
    item('vdrop', 'DC drop', nL(s.topo) * s.idc * s.rdc, 'V', si(nL(s.topo) * s.idc * s.rdc, 'V', 3), { symbol: 'ΔV', group: 'Parts', note: `${nL(s.topo)} × I_DC·R_dc` }),
    item('pcu', 'Copper loss', nL(s.topo) * s.idc ** 2 * s.rdc, 'W', si(nL(s.topo) * s.idc ** 2 * s.rdc, 'W', 3), { symbol: 'P_cu', group: 'Parts' }),
  );
  rep.results = [...prim, ...sec];

  // ── warnings
  if (peaking > 3)
    rep.warnings.push(`The filter resonates: noise near ${fF(pk.f, 3)} reaches the load ${peaking.toFixed(1)} dB stronger than with no filter. ${s.damp === 'rc' ? 'Raise the damping capacitor ratio or bring R_d closer to its optimum' : zoApplies ? `Add a damping leg (C_d ≈ ${fC(nSug * s.c)} with R_d ≈ ${fR(rdOpt, 3)}) or use lossy parts` : 'Add a damping leg (R_d + C_d across C, start near R_d ≈ R₀ and C_d ≈ 4C) or use lossy parts'}, and keep switching harmonics away from f₀.`);
  if (s.f < 2 * f0) rep.warnings.push(`f (${fF(s.f)}) is ${s.f < f0 ? 'below' : 'close to'} the corner frequency ${fF(f0, 3)}: an LC section only attenuates well above f₀. Raise L or C to move f₀ at least a few times below f.`);
  if (srfL < s.f) rep.warnings.push(`f is above the inductor’s self-resonance (${fF(srfL, 3)}): the winding capacitance bypasses it. Use a coil with lower winding capacitance, split it into smaller sections, or add a ferrite bead for the high band.`);
  if (srfC < s.f) rep.warnings.push(`f is above the capacitor’s series resonance (${fF(srfC, 3)}): its ESL dominates and it acts as an inductor. Use smaller parallel capacitors, a lower-ESL package, or shorter vias.`);
  const alt: Record<Topo, Topo> = { lc: 'cl', cl: 'lc', pi: 't', t: 'pi' };
  const ilAlt = insertionLoss({ ...p, topo: alt[s.topo] }, s.f, s.rs, s.rl);
  if (ilAlt > il + 6)
    rep.warnings.push(`The ${TOPOS.find((t) => t.value === alt[s.topo])!.label.split(':')[0]} arrangement of the same parts gives ${fDb(ilAlt)} here, ${(ilAlt - il).toFixed(1)} dB more: put the inductor toward the low-impedance side and the capacitor toward the high-impedance side.`);
  if (s.damp === 'rc' && s.rd != null && (s.rd > 3 * rdOpt || s.rd < rdOpt / 3)) rep.notes.push(`R_d is far from the optimum ${fR(rdOpt, 3)} for n = ${+s.n.toPrecision(3)}: the resonance is less damped than it could be.`);
  rep.notes.push(
    'Resistive source and load (CISPR 17 method). Real noise sources and LISNs are reactive, so the loss in a product can be lower.',
    'The damping optimum assumes a stiff source and ideal parts; the curves include the entered parasitics.',
  );
  rep.summary = `${TOPOS.find((t) => t.value === s.topo)!.label.split(':')[0]} · f₀ ${fF(f0, 3)} · R₀ ${fR(r0, 3)} · IL ${fDb(il)} at ${fF(s.f)} · ${fR(s.rs, 3)} → ${fR(s.rl, 3)}`;
  rep.details = { f0, r0, q, il, peak: pk, zoPeak: zoApplies ? zoPk : null, ilAlt, parts: p };
  rep.graphs = graphs(s, p, undamped, ideal, f0, r0, il);
  return rep;
}

function graphs(s: LcState, p: LcParts, und: LcParts, ideal: LcParts, f0: number, r0: number, il: number): GraphSpec[] {
  const lo = Math.max(1, Math.min(s.f, f0) / 30);
  const hi = Math.min(1e10, Math.max(s.f, f0) * 300);
  const fs = [...logspace(lo, hi, 300), s.f].sort((a, b) => a - b);
  const damped = s.damp === 'rc';
  const hasPar = s.rdc > 0 || s.cp > 0 || s.esr > 0 || s.esl > 0;
  const vl = [
    { value: s.f, label: `f = ${fF(s.f, 3)}` },
    { value: f0, label: `f₀ ${fF(f0, 3)}`, color: '#9a8f7a', dash: [2, 3] },
  ];
  const ilG: GraphSpec = {
    id: 'insertion-loss',
    title: 'Insertion loss',
    subtitle: `${fR(s.rs, 3)} source → ${fR(s.rl, 3)} load`,
    x: { label: 'Frequency', unit: 'Hz', log: true },
    y: [{ id: 'il', label: 'Insertion loss', unit: 'dB', includeZero: true }],
    series: [
      { label: damped ? 'With damping' : 'Filter', x: fs, y: fs.map((f) => insertionLoss(p, f, s.rs, s.rl)), axis: 'il', width: 2.2 },
      ...(damped ? [{ label: 'Undamped', x: fs, y: fs.map((f) => insertionLoss(und, f, s.rs, s.rl)), axis: 'il', color: '#c47b17', width: 1.4, dash: [5, 3] }] : []),
      ...(hasPar ? [{ label: 'Ideal parts', x: fs, y: fs.map((f) => insertionLoss(ideal, f, s.rs, s.rl)), axis: 'il', color: '#9a8f7a', width: 1.2, dash: [2, 3] }] : []),
    ],
    vlines: vl,
    markers: [{ x: s.f, y: il, axis: 'il', label: fDb(il) }],
  };
  const zoG: GraphSpec = {
    id: 'output-impedance',
    title: 'Output impedance',
    subtitle: 'Looking back into the filter from the load terminals',
    x: { label: 'Frequency', unit: 'Hz', log: true },
    y: [{ id: 'z', label: '|Z_o|', unit: 'Ω', log: true }],
    series: [
      { label: 'Stiff source (0 Ω)', x: fs, y: fs.map((f) => Math.max(1e-9, abs(outputImpedance(p, f, 0)))), axis: 'z', width: 2.2 },
      { label: `With R_s = ${fR(s.rs, 3)}`, x: fs, y: fs.map((f) => Math.max(1e-9, abs(outputImpedance(p, f, s.rs)))), axis: 'z', color: '#4f8a8b', width: 1.4 },
      ...(damped ? [{ label: 'Undamped, stiff source', x: fs, y: fs.map((f) => Math.max(1e-9, abs(outputImpedance(und, f, 0)))), axis: 'z', color: '#c47b17', width: 1.4, dash: [5, 3] }] : []),
    ],
    hlines: [{ value: r0, label: `R₀ ${fR(r0, 3)}`, axis: 'z', color: '#9a8f7a', dash: [3, 3] }],
    vlines: [{ value: f0, label: `f₀ ${fF(f0, 3)}`, color: '#9a8f7a', dash: [2, 3] }],
  };
  return [ilG, zoG];
}

export const def: CalcDef<LcState> = {
  id: ID,
  version: '0.1.0',
  method:
    'Single LC, CL, π or T low-pass section with inductor DCR and winding capacitance and capacitor ESR/ESL, solved exactly with ABCD matrices between resistive source and load; insertion loss per CISPR 17; L or C solved numerically for a target loss at f (rising-branch root); parallel R–C damping with the optimum R_d and peak output impedance of Erickson & Maksimović, Fundamentals of Power Electronics 2e §10.4.1 (Middlebrook).',
  fields,
  defaults,
  solve: {
    default: 'l',
    analysis: 'il',
    options: [
      { key: 'il', label: 'Insertion loss from L and C (analysis)' },
      { key: 'l', label: 'L for a target insertion loss at f' },
      { key: 'c', label: 'C for a target insertion loss at f' },
    ],
  },
  compute,
  sync: (s) => {
    const m = SYSTEMS[s.system];
    if (m && (Math.abs(m.rs - s.rs) > 1e-12 || Math.abs(m.rl - s.rl) > 1e-12)) s.system = 'Custom';
  },
  examples: [
    { id: 'default', label: '40 dB at 150 kHz in 50 Ω: size L with C = 1 µF', state: defaults() },
    {
      id: 'converter-lisn',
      label: 'Converter (0.1 Ω) into a LISN: 10 µH + 10 µF rings, add R–C damping',
      state: { ...defaults(), solveFor: 'il', topo: 'lc', system: 'Converter 0.1 Ω → LISN 50 Ω', rs: 0.1, rl: 50, l: 10e-6, c: 10e-6, f: 500e3, fUnit: 'kHz', damp: 'rc', n: 4, rd: null, rdc: 0.015, esr: 0.005 },
    },
    {
      id: 'undamped-ring',
      label: 'Same filter undamped: +17 dB peak at 16 kHz',
      state: { ...defaults(), solveFor: 'il', topo: 'lc', system: 'Converter 0.1 Ω → LISN 50 Ω', rs: 0.1, rl: 50, l: 10e-6, c: 10e-6, f: 500e3, fUnit: 'kHz', damp: 'none', rdc: 0.015, esr: 0.005 },
    },
    {
      id: 'pi-1mhz',
      label: 'π filter, 60 dB at 1 MHz in 50 Ω: size C with 4.7 µH',
      state: { ...defaults(), solveFor: 'c', topo: 'pi', system: '50 Ω / 50 Ω (CISPR 17)', rs: 50, rl: 50, l: 4.7e-6, c: 100e-9, cUnit: 'nF', f: 1e6, fUnit: 'MHz', il: 60, eseries: 'E12' },
    },
    {
      id: 'wrong-way',
      label: 'CL facing a 0.1 Ω source: the capacitor is wasted',
      state: { ...defaults(), solveFor: 'il', topo: 'cl', system: 'Converter 0.1 Ω → LISN 50 Ω', rs: 0.1, rl: 50, l: 10e-6, c: 1e-6, f: 1e6, fUnit: 'MHz', damp: 'none' },
    },
    {
      id: 'esl-limit',
      label: '30 MHz with 3 nH ESL: the capacitor’s ESL limits the loss',
      state: { ...defaults(), solveFor: 'il', topo: 'lc', l: 30e-6, c: 1e-6, f: 30e6, fUnit: 'MHz', esl: 3e-9, cp: 3e-12 },
    },
  ],
};
