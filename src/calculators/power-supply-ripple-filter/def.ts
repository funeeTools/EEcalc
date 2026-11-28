/** Power-supply ripple filter — calculator definition (inputs, solve-for, report). DOM-free. */

import type { CalcDef, CalcReport, GraphSpec, ResultItem } from '@/core/calc/types';
import { InputError, emptyReport, errorReport, failReport } from '@/core/calc/types';
import { invert } from '@/core/calc/solve';
import { bracketE } from '@/core/eseries';
import type { FieldSpec } from '@/core/form/form';
import { abs } from '@/core/math/complex';
import { si } from '@/core/units';
import { U_CAP, U_FREQ, U_IND, U_OHM, withDefault } from '@/core/unitsets';
import { logspace, peakGain, rdOptimum } from '../emi-filter-lc/model';
import { type RippleParts, type Shape, type Topo, dcGain, inputWave, outputWave, rSeriesDc, rippleHarmonics, transfer, zBead } from './model';

export const ID = 'emc/power-supply-ripple-filter';

export interface RippleState {
  solveFor: 'vout' | 'c' | 'l' | 'r';
  topo: Topo;
  vin: number;
  vinUnit: string;
  fsw: number;
  fswUnit: string;
  shape: Shape;
  rsrc: number;
  rsrcUnit: string;
  r: number;
  rUnit: string;
  l: number;
  lUnit: string;
  rdc: number;
  rdcUnit: string;
  bRdc: number;
  bRdcUnit: string;
  bL: number;
  bLUnit: string;
  bRac: number | null;
  bRacUnit: string;
  bCpar: number;
  bCparUnit: string;
  c: number;
  cUnit: string;
  esr: number;
  esrUnit: string;
  esl: number;
  eslUnit: string;
  vdc: number;
  iload: number;
  load: 'resistive' | 'current';
  damp: 'none' | 'rc';
  /** C_d / C */
  n: number;
  /** damping resistor; null = the optimum */
  rd: number | null;
  rdUnit: string;
  /** output ripple, peak-to-peak: the target when C, L or R is solved */
  vout: number;
  voutUnit: string;
  eseries: string;
}

export const defaults = (): RippleState => ({
  solveFor: 'c',
  topo: 'lc',
  vin: 30e-3,
  vinUnit: 'mV',
  fsw: 500e3,
  fswUnit: 'kHz',
  shape: 'parabolic',
  rsrc: 0.01,
  rsrcUnit: 'mΩ',
  r: 1,
  rUnit: 'Ω',
  l: 2.2e-6,
  lUnit: 'µH',
  rdc: 0.03,
  rdcUnit: 'mΩ',
  bRdc: 0.05,
  bRdcUnit: 'mΩ',
  bL: 1e-6,
  bLUnit: 'µH',
  bRac: 300,
  bRacUnit: 'Ω',
  bCpar: 1.5e-12,
  bCparUnit: 'pF',
  c: 1.261e-6,
  cUnit: 'µF',
  esr: 0.005,
  esrUnit: 'mΩ',
  esl: 0.5e-9,
  eslUnit: 'nH',
  vdc: 3.3,
  iload: 0.2,
  load: 'resistive',
  damp: 'rc',
  n: 10,
  rd: null,
  rdUnit: 'Ω',
  vout: 1e-3,
  voutUnit: 'mV',
  eseries: 'E12',
});

const U_V = { mV: 1e-3, 'µV': 1e-6, V: 1, nV: 1e-9 };
const TOPOS: { value: Topo; label: string }[] = [
  { value: 'lc', label: 'LC: inductor + C' },
  { value: 'bead', label: 'Ferrite bead + C' },
  { value: 'rc', label: 'RC: resistor + C' },
];

const fields: FieldSpec[] = [
  {
    kind: 'section',
    title: 'Input ripple',
    note: 'The switcher’s output ripple that the filter must remove.',
    fields: [
      { kind: 'number', key: 'vin', symbol: 'ΔV_in', label: 'Input ripple (p-p)', units: U_V, unitKey: 'vinUnit', min: 1e-9, max: 100, limitNote: 'The ripple is a peak-to-peak size from 1 nV to 100 V.', help: 'Peak-to-peak ripple at the switcher output, with no filter attached.' },
      { kind: 'number', key: 'fsw', symbol: 'f_sw', label: 'Ripple frequency', units: U_FREQ, unitKey: 'fswUnit', min: 1, max: 1e9, limitNote: 'The ripple frequency is from 1 Hz to 1 GHz.', help: 'The switching frequency (or twice the line frequency after a rectifier).' },
      {
        kind: 'select',
        key: 'shape',
        label: 'Ripple shape',
        options: [
          { value: 'parabolic', label: 'Parabolic (buck, ceramic C)' },
          { value: 'triangle', label: 'Triangle (ESR × ΔI_L)' },
          { value: 'square', label: 'Square (ESL or pulsed I)' },
          { value: 'sine', label: 'Sine (fundamental only)' },
        ],
        help: 'Sets the harmonics. A buck with ceramic output capacitors has a parabolic ripple, ΔI_L/(8·f·C) p-p: the integral of the triangular capacitor current. With a high-ESR capacitor the ripple is ΔI_L·ESR, a triangle. A square wave comes from ESL steps or from a boost’s pulsed output current through ESR. Triangle and square are conservative for the same p-p (more harmonics).',
      },
      { kind: 'number', key: 'rsrc', symbol: 'R_src', label: 'Source resistance', units: withDefault(U_OHM, 'mΩ'), unitKey: 'rsrcUnit', min: 0, max: 1e3, limitNote: 'A resistance cannot be negative: 0 Ω is an ideal source.', help: 'Output impedance of the switcher at the ripple frequency, roughly its output capacitors’ ESR. It adds a little damping.' },
    ],
  },
  {
    kind: 'section',
    title: 'Filter',
    note: 'Click ◎ on C (or L, R) to size it for the output ripple.',
    fields: [
      {
        kind: 'select',
        key: 'topo',
        label: 'Topology',
        options: TOPOS,
        apply: (v: Topo, s) => {
          if ((s.solveFor === 'l' && v !== 'lc') || (s.solveFor === 'r' && v !== 'rc')) s.solveFor = 'vout';
        },
        help: 'LC gives 40 dB/decade with almost no DC drop; RC is cheap but drops I·R; a ferrite bead is a lossy inductor that also absorbs high-frequency noise.',
      },
      { kind: 'number', key: 'r', symbol: 'R', label: 'Series resistor', units: U_OHM, unitKey: 'rUnit', solvable: true, min: 1e-3, max: 1e6, visible: (s) => s.topo === 'rc', limitNote: 'The series resistor is a real part from 1 mΩ to 1 MΩ.', help: 'Drops I_load·R of DC. Keep it small enough for the load’s supply tolerance.' },
      { kind: 'number', key: 'l', symbol: 'L', label: 'Inductance', units: withDefault(U_IND, 'µH'), unitKey: 'lUnit', solvable: true, min: 1e-9, max: 1, visible: (s) => s.topo === 'lc', limitNote: 'The inductor is a real part from 1 nH to 1 H.' },
      { kind: 'number', key: 'rdc', symbol: 'R_dc', label: 'Inductor DCR', units: withDefault(U_OHM, 'mΩ'), unitKey: 'rdcUnit', min: 0, max: 1e3, visible: (s) => s.topo === 'lc', limitNote: 'A resistance cannot be negative: 0 Ω is an ideal inductor.' },
      { kind: 'number', key: 'bRdc', symbol: 'R_DC', label: 'Bead DC resistance', units: withDefault(U_OHM, 'mΩ'), unitKey: 'bRdcUnit', min: 0, max: 1e3, visible: (s) => s.topo === 'bead', limitNote: 'A resistance cannot be negative.', help: 'From the bead data sheet (R_DC max).' },
      { kind: 'number', key: 'bL', symbol: 'L_b', label: 'Bead inductance', units: withDefault(U_IND, 'µH'), unitKey: 'bLUnit', min: 1e-10, max: 1e-3, visible: (s) => s.topo === 'bead', limitNote: 'The bead’s low-frequency inductance is a positive value, from 0.1 nH to 1 mH.', help: 'Low-frequency inductance of the bead: from its |Z| curve where it rises at 20 dB/decade, L_b = |Z|/(2πf). Falls with DC current.' },
      { kind: 'number', key: 'bRac', symbol: 'R_ac', label: 'Bead loss resistance', units: U_OHM, unitKey: 'bRacUnit', optional: true, zeroHint: 'lossless', min: 1e-3, max: 1e6, visible: (s) => s.topo === 'bead', help: 'Resistance across L_b: about the peak |Z| on the data-sheet curve. Leave blank for a lossless bead.' },
      { kind: 'number', key: 'bCpar', symbol: 'C_par', label: 'Bead capacitance', units: withDefault(U_CAP, 'pF'), unitKey: 'bCparUnit', min: 0, max: 1e-9, visible: (s) => s.topo === 'bead', limitNote: 'A capacitance cannot be negative: 0 is ideal.', help: 'Sets where |Z| peaks: C_par = 1/((2π·f_peak)²·L_b).' },
      { kind: 'number', key: 'c', symbol: 'C', label: 'Capacitance', units: withDefault(U_CAP, 'µF'), unitKey: 'cUnit', solvable: true, min: 1e-12, max: 1, limitNote: 'The capacitor is a real part from 1 pF to 1 F.', help: 'Filter capacitor, derated for DC bias if ceramic.' },
      { kind: 'number', key: 'esr', symbol: 'ESR', label: 'Capacitor ESR', units: withDefault(U_OHM, 'mΩ'), unitKey: 'esrUnit', min: 0, max: 100, limitNote: 'A resistance cannot be negative: 0 Ω is an ideal capacitor.', help: 'Damps the LC resonance (ESR near √(L/C) gives Q ≈ 1) but sets a floor on the attenuation: above f = 1/(2π·ESR·C) the capacitor looks resistive.' },
      { kind: 'number', key: 'esl', symbol: 'ESL', label: 'Capacitor ESL', units: withDefault(U_IND, 'nH'), unitKey: 'eslUnit', min: 0, max: 1e-6, limitNote: 'An inductance cannot be negative: 0 is an ideal capacitor.', help: 'Series inductance with pads and vias (about 0.3–1 nH for SMD ceramics).' },
    ],
  },
  {
    kind: 'section',
    title: 'Damping',
    visible: (s) => s.topo !== 'rc',
    fields: [
      {
        kind: 'select',
        key: 'damp',
        label: 'Damping leg',
        options: [
          { value: 'none', label: 'None (ESR only)' },
          { value: 'rc', label: 'R_d + C_d across C' },
        ],
        help: 'A resistor R_d in series with a larger capacitor C_d across C (Middlebrook; Erickson & Maksimović §10.4.1). C_d blocks DC, so R_d takes no DC power. In practice C_d is often an electrolytic or polymer part and R_d its ESR.',
      },
      { kind: 'number', key: 'n', symbol: 'n', label: 'Damping C ratio', min: 0.05, max: 1000, visible: (s) => s.damp === 'rc', limitNote: 'The damping capacitor is sized as a multiple of C, from 0.05 to 1000 times.', help: 'C_d = n·C. Larger n damps better: n = 4 is common for EMI filters; here n = 10 (a 10–22 µF polymer or electrolytic) keeps the peak below 3 dB.' },
      { kind: 'number', key: 'rd', symbol: 'R_d', label: 'Damping resistor', units: U_OHM, unitKey: 'rdUnit', optional: true, zeroHint: 'optimum', min: 1e-4, max: 1e6, visible: (s) => s.damp === 'rc', help: 'Leave blank for the optimum R₀·√((2+n)(4+3n)/(2n²(4+n))) with R₀ = √(L/C) (Erickson & Maksimović §10.4.1).' },
    ],
  },
  {
    kind: 'section',
    title: 'Load and target',
    fields: [
      { kind: 'number', key: 'vdc', symbol: 'V_DC', label: 'DC voltage', unit: 'V', min: 1e-3, max: 1000, limitNote: 'The supply voltage is positive, up to 1000 V.' },
      { kind: 'number', key: 'iload', symbol: 'I_load', label: 'Load current', unit: 'A', min: 0, max: 100, limitNote: 'The load current is 0 A or more.' },
      {
        kind: 'select',
        key: 'load',
        label: 'Load model',
        options: [
          { value: 'resistive', label: 'Resistive (V/I)' },
          { value: 'current', label: 'Constant current' },
        ],
        help: 'A resistive load R = V/I damps the resonance; a regulated load (LDO, digital IC) draws constant current and does not, which is the worst case.',
      },
      { kind: 'number', key: 'vout', symbol: 'ΔV_out', label: 'Output ripple (p-p)', units: U_V, unitKey: 'voutUnit', solvable: true, min: 0, max: 1e4, help: 'Peak-to-peak ripple at the load. It is the target when C, L or R is solved.' },
      { kind: 'select', key: 'eseries', label: 'Preferred values', options: ['E6', 'E12', 'E24'], help: 'Series used to round a solved part to a value you can buy.' },
    ],
  },
];

const fV = (v: number, d = 4) => si(v, 'V', d);
const fC = (c: number) => si(c, 'F', 4);
const fL = (h: number) => si(h, 'H', 4);
const fR = (r: number, d = 4) => si(r, 'Ω', d);
const fF = (f: number, d = 4) => si(f, 'Hz', d);
/** Two values that round to the same text get more digits, so a message never reads “1 mV … at best 1 mV”. */
const fV2 = (a: number, b: number): [string, string] => {
  for (const d of [3, 4, 6, 9]) if (fV(a, d) !== fV(b, d)) return [fV(a, d), fV(b, d)];
  return [fV(a, 9), fV(b, 9)];
};
const fDb = (d: number) => `${d < 0 ? '−' : ''}${Math.abs(d).toFixed(1)} dB`;

function finite(name: string, v: unknown): number {
  if (typeof v !== 'number' || !Number.isFinite(v)) throw new InputError(`${name} is not a number.`, [`${name} needs a finite number, such as 10u, 500k or 3.3.`]);
  return v;
}

export const partsOf = (s: RippleState): RippleParts => ({
  topo: s.topo,
  r: s.r,
  l: s.l,
  rdc: s.rdc,
  bead: { rdc: s.bRdc, l: s.bL, rac: s.bRac ?? Infinity, cpar: s.bCpar },
  c: s.c,
  esr: s.esr,
  esl: s.esl,
  rsrc: s.rsrc,
  rload: s.load === 'resistive' && s.iload > 0 ? s.vdc / s.iload : null,
  damp: s.damp === 'rc' && s.topo !== 'rc' ? { cd: s.n * s.c, rd: s.rd ?? rdOptimum(Math.sqrt((s.topo === 'lc' ? s.l : s.bL) / s.c), s.n) } : null,
});

const ppOf = (s: RippleState) => outputWave(partsOf(s), s.shape, s.vin, s.fsw).pp;

export function compute(st: RippleState): CalcReport {
  try {
    return run(st);
  } catch (e) {
    return { ...errorReport(ID, e), solveFor: st.solveFor };
  }
}

const RANGE = { c: [1e-12, 1], l: [1e-9, 1], r: [1e-3, 1e6] } as const;
const NAME = { c: 'capacitance', l: 'inductance', r: 'series resistor' } as const;

function run(st: RippleState): CalcReport {
  const s: RippleState = { ...st };
  const k = s.solveFor;
  const pos = (name: string, v: unknown, why: string) => {
    if (!(finite(name, v) > 0)) throw new InputError(`${name} must be more than 0.`, [why]);
  };
  const nonneg = (name: string, v: unknown, why: string) => {
    if (!(finite(name, v) >= 0)) throw new InputError(`${name} cannot be negative.`, [why]);
  };
  if (!TOPOS.some((t) => t.value === s.topo)) throw new InputError(`Unknown topology "${String(s.topo)}".`, ['Choose LC, ferrite bead or RC in the Topology box.']);
  if ((k === 'l' && s.topo !== 'lc') || (k === 'r' && s.topo !== 'rc'))
    throw new InputError(`The ${NAME[k]} can only be solved for the ${k === 'l' ? 'LC' : 'RC'} topology.`, [`This topology has no ${NAME[k]} to size. Click ◎ on the capacitance or on the output ripple instead.`]);
  pos('Input ripple', s.vin, 'The ripple is the peak-to-peak size of the switcher’s output ripple; it must be more than 0.');
  pos('Ripple frequency', s.fsw, 'The ripple frequency is the switching frequency; at 0 Hz there is no ripple to filter.');
  nonneg('Source resistance', s.rsrc, 'The switcher’s output resistance is 0 Ω (ideal) or more.');
  if (s.topo === 'rc' && k !== 'r') pos('Series resistor', s.r, 'An RC filter needs a real series resistor; 0 Ω gives no filtering at all.');
  if (s.topo === 'lc') {
    if (k !== 'l') pos('Inductance', s.l, 'An LC filter needs an inductor; enter its value, e.g. 2.2 µH.');
    nonneg('Inductor DCR', s.rdc, 'The DC resistance is 0 Ω (ideal) or more.');
  }
  if (s.topo === 'bead') {
    nonneg('Bead DC resistance', s.bRdc, 'The DC resistance is 0 Ω (ideal) or more.');
    pos('Bead inductance', s.bL, 'A ferrite bead behaves as an inductor at low frequency; enter its inductance from the |Z| curve.');
    if (s.bRac != null) pos('Bead loss resistance', s.bRac, 'The loss resistance is about the peak |Z| of the bead. Leave the box blank for a lossless bead.');
    nonneg('Bead capacitance', s.bCpar, 'The capacitance is 0 (ideal) or more.');
  }
  if (k !== 'c') pos('Capacitance', s.c, 'The shunt capacitor is what filters the ripple; enter its value, e.g. 10 µF.');
  nonneg('Capacitor ESR', s.esr, 'The ESR is 0 Ω (ideal) or more.');
  nonneg('Capacitor ESL', s.esl, 'The ESL is 0 (ideal) or more.');
  if (s.damp === 'rc' && s.topo !== 'rc') {
    pos('Damping C ratio', s.n, 'The damping capacitor C_d is n times the filter capacitor; n must be positive (4 is typical).');
    if (s.rd != null) pos('Damping resistor', s.rd, 'A 0 Ω damping resistor just puts C_d straight across C and damps nothing. Leave the box blank for the optimum value.');
  }
  pos('DC voltage', s.vdc, 'The DC supply voltage sets the load resistance (V/I) and the DC drop.');
  nonneg('Load current', s.iload, 'The load current is 0 A or more.');
  if (k !== 'vout') nonneg('Output ripple', s.vout, 'The target ripple is a peak-to-peak size, 0 V or more.');
  if (k !== 'vout' && !(s.vout > 0))
    return failReport(ID, 'The target output ripple must be more than 0.', [
      'A passive filter divides the ripple down by a finite factor at every frequency, so some ripple always reaches the load. A target of exactly 0 V would need an infinite part.',
      'Enter the largest ripple the load tolerates, e.g. 1 mV for an analog supply.',
    ], { solveFor: k });
  // A resistive load sags instead (a real, poor answer shown with a warning); a constant-current load cannot.
  if (s.topo === 'rc' && s.load === 'current' && s.iload * s.r >= s.vdc && k !== 'r')
    return failReport(ID, `The series resistor (${fR(s.r, 3)}) would drop all of the DC voltage (${fV(s.vdc, 3)}) at ${si(s.iload, 'A', 3)}.`, [
      'All the load current flows through the RC filter’s resistor, so it drops I·R of the DC supply:',
      { eq: `ΔV = I_load × R = ${si(s.iload, 'A', 3)} × ${fR(s.r, 3)} = ${fV(s.iload * s.r, 3)}` },
      `That is more than the ${fV(s.vdc, 3)} supply. To fix it, use a resistor well below ${fR(s.vdc / Math.max(s.iload, 1e-12), 3)} (and a larger capacitor), or an LC or bead filter, which drops almost nothing.`,
    ], { solveFor: k });

  if (k === 'vout') s.vout = ppOf(s);
  else {
    const target = s.vout;
    const [lo, hi] = RANGE[k];
    const g = (x: number) => Math.log(ppOf({ ...s, [k]: x }));
    const r = invert(g, Math.log(target), { lo, hi, samples: 80, rtol: 1e-11 });
    // the root where a larger part lowers the ripple, the smallest such value
    const falling = r.roots.filter((x) => g(x * (1 + 1e-4)) <= g(x * (1 - 1e-4)));
    const root = falling[0] ?? r.roots[0];
    if (root == null) {
      const xs = logspace(lo, hi, 80);
      const pps = xs.map((x) => Math.exp(g(x)));
      const iMin = pps.indexOf(Math.min(...pps));
      const fmt = k === 'c' ? fC : k === 'l' ? fL : (v: number) => fR(v, 3);
      const [tLo, bLo] = fV2(target, pps[iMin]);
      const [tHi, bHi] = fV2(target, pps[0]);
      if (target < pps[iMin])
        return failReport(ID, `The target ripple (${tLo}) is below what any ${NAME[k]} can reach here (at best ${bLo}).`, [
          'The output ripple is the input ripple times the filter’s transfer at each harmonic. A bigger part lowers it only until a parasitic takes over: the capacitor’s ESR and ESL, the inductor’s DC resistance or the bead’s low inductance set a floor.',
          `Sweeping the ${NAME[k]} from ${fmt(lo)} to ${fmt(hi)}, the lowest ripple is ${bLo} (with ${fmt(xs[iMin])}).`,
          'To fix it, lower the capacitor’s ESR and ESL (several capacitors in parallel), use more inductance, add a second stage, or relax the target.',
        ], { solveFor: k });
      return failReport(ID, `The target ripple (${tHi}) is above what this filter gives even with the smallest ${NAME[k]} (${bHi}).`, [
        'The output ripple is the input ripple times the filter’s transfer. Even the smallest value in the range already filters more than the target asks for, or the target is above the input ripple.',
        `To fix it, lower the target below ${bHi}, or click ◎ on the output ripple to analyse the parts as entered.`,
      ], { solveFor: k });
    }
    s[k] = root;
    if (k === 'r' && s.load === 'current' && s.iload * s.r >= s.vdc)
      return failReport(ID, `The series resistor needed for this ripple (${fR(s.r, 3)}) would drop all of the DC voltage (${fV(s.vdc, 3)}) at ${si(s.iload, 'A', 3)}.`, [
        'An RC filter divides the ripple by about 2πf·R·C, so a small capacitor needs a large resistor. All the load current flows through that resistor:',
        { eq: `ΔV = I_load × R = ${si(s.iload, 'A', 3)} × ${fR(s.r, 3)} = ${fV(s.iload * s.r, 3)}` },
        `That is more than the ${fV(s.vdc, 3)} supply. To fix it, use a larger capacitor (then a smaller resistor is enough), relax the target, or use an LC or bead filter, which drops almost nothing.`,
      ], { solveFor: k });
  }
  return report(s);
}

function report(s: RippleState): CalcReport {
  const rep: CalcReport = { ...emptyReport(ID), solveFor: s.solveFor };
  const k = s.solveFor;
  const p = partsOf(s);
  const out = outputWave(p, s.shape, s.vin, s.fsw);
  const H1 = transfer(p, s.fsw);
  const g0 = dcGain(p);
  const att1 = -20 * Math.log10(abs(H1));
  const lser = s.topo === 'lc' ? s.l : s.topo === 'bead' ? s.bL : null;
  const f0 = lser != null ? 1 / (2 * Math.PI * Math.sqrt(lser * s.c)) : null;
  const fc = s.topo === 'rc' ? 1 / (2 * Math.PI * (s.r + s.rsrc) * s.c) : null;
  const r0 = lser != null ? Math.sqrt(lser / s.c) : null;
  const fRef = f0 ?? fc ?? s.fsw;
  const lo = Math.max(0.1, Math.min(fRef, s.fsw) / 100);
  const hi = Math.min(1e11, Math.max(fRef, s.fsw) * 1000);
  const pk = peakGain((f) => 20 * Math.log10(abs(transfer(p, f)) / g0), lo, Math.min(hi, fRef * 50));
  const peaking = Math.max(0, pk.db);
  const rdcSer = rSeriesDc(p);
  // resistive load: the DC divider R_load/(R_load + R_series) sets the load voltage (it sags instead of failing);
  // constant-current load: the drop is I·R
  const vLoad = p.rload != null ? (s.vdc * p.rload) / (p.rload + rdcSer) : s.vdc - s.iload * rdcSer;
  const iLoad = p.rload != null ? vLoad / p.rload : s.iload;
  const drop = s.vdc - vLoad;
  const item = (key: string, label: string, value: number | string | null, unit: string, display: string, extra: Partial<ResultItem> = {}): ResultItem => ({ key, label, value, unit, display, ...extra });

  const prim: ResultItem[] = [];
  const solvedPart = { c: ['Capacitance', 'C', fC, 'F'], l: ['Inductance', 'L', fL, 'H'], r: ['Series resistor', 'R', (v: number) => fR(v), 'Ω'] } as const;
  if (k !== 'vout') {
    const [lab, sym, fmt, unit] = solvedPart[k];
    prim.push(item(k, lab, s[k], unit, fmt(s[k]), { symbol: sym, primary: true, solved: true, note: `for ${fV(s.vout, 3)} p-p` }));
  }
  prim.push(
    item('vout', 'Output ripple (p-p)', out.pp, 'V', fV(out.pp), { symbol: 'ΔV_out', primary: true, solved: k === 'vout', note: `from ${fV(s.vin, 3)} ${s.shape}` }),
    item('att', `Attenuation at ${fF(s.fsw, 3)}`, att1, 'dB', fDb(att1), { symbol: 'A(f_sw)', primary: true, tone: att1 < 0 ? 'fail' : '', note: 'fundamental, input to output' }),
    item('peak', 'Resonance peak', peaking, 'dB', peaking < 0.05 ? 'none' : `+${peaking.toFixed(1)} dB`, { symbol: 'G_pk', primary: true, tone: peaking > 6 ? 'fail' : peaking > 3 ? 'warn' : '', note: peaking < 0.05 ? 'no gain above DC' : `at ${fF(pk.f, 3)}` }),
  );
  const sec: ResultItem[] = [
    item('ratio', 'Ripple reduction', s.vin / out.pp, '', `${(s.vin / out.pp).toPrecision(4)} × (${fDb(20 * Math.log10(s.vin / out.pp))})`, { group: 'Filter', note: 'input p-p / output p-p' }),
    ...(f0 != null ? [item('f0', 'Resonant frequency', f0, 'Hz', fF(f0), { symbol: 'f₀', group: 'Filter', note: `1/(2π√(${s.topo === 'bead' ? 'L_b' : 'L'}·C))` })] : []),
    ...(fc != null ? [item('fc', 'Corner frequency', fc, 'Hz', fF(fc), { symbol: 'f_c', group: 'Filter', note: '1/(2π(R + R_src)C)' })] : []),
    ...(r0 != null ? [item('r0', 'Characteristic impedance', r0, 'Ω', fR(r0), { symbol: 'R₀', group: 'Filter', note: '√(L/C)' })] : []),
    item('att3', `Attenuation at ${fF(3 * s.fsw, 3)}`, -20 * Math.log10(abs(transfer(p, 3 * s.fsw))), 'dB', fDb(-20 * Math.log10(abs(transfer(p, 3 * s.fsw)))), { symbol: 'A(3f_sw)', group: 'Filter' }),
    item('vout1', 'Fundamental at output', Math.abs(rippleHarmonics(s.shape, s.vin, 1)[0].a) * abs(H1), 'V', fV(Math.abs(rippleHarmonics(s.shape, s.vin, 1)[0].a) * abs(H1), 3) + ' peak', { group: 'Filter' }),
  ];
  if (s.topo === 'bead') {
    const zb = abs(zBead(p.bead, s.fsw));
    sec.push(item('zBead', `Bead |Z| at ${fF(s.fsw, 3)}`, zb, 'Ω', fR(zb, 3), { symbol: '|Z_b|', group: 'Filter' }));
  }
  if (r0 != null) {
    if (p.damp)
      sec.push(
        item('cd', 'Damping capacitor', p.damp.cd, 'F', fC(p.damp.cd), { symbol: 'C_d', group: 'Damping', note: `${+s.n.toPrecision(4)} × C` }),
        item('rdUsed', 'Damping resistor', p.damp.rd, 'Ω', fR(p.damp.rd), { symbol: 'R_d', group: 'Damping', note: s.rd == null ? 'optimum (Erickson §10.4.1)' : `optimum ${fR(rdOptimum(r0, s.n), 3)}` }),
      );
    else {
      const rd = rdOptimum(r0, 4);
      sec.push(
        item('esrQ1', 'ESR for Q ≈ 1', r0, 'Ω', fR(r0, 3), { group: 'Damping', note: 'series R in the C branch ≈ R₀' }),
        item('dampLeg', 'Or a damping leg', rd, 'Ω', `C_d = ${fC(4 * s.c)}, R_d = ${fR(rd, 3)}`, { group: 'Damping', note: 'n = 4, Erickson §10.4.1' }),
      );
    }
  }
  if (k !== 'vout') {
    const [below, above] = bracketE(s.eseries, s[k]);
    const better = above;
    const ppE = ppOf({ ...s, [k]: better });
    const fmt = solvedPart[k][2];
    sec.push(item('eUp', `${s.eseries} value above`, better, solvedPart[k][3], `${fmt(better)} → ${fV(ppE, 3)}`, { group: 'Preferred values', tone: ppE <= s.vout * (1 + 1e-9) ? 'pass' : 'warn', note: `below: ${fmt(below)}` }));
  }
  sec.push(
    item('vdrop', 'DC drop', drop, 'V', fV(drop, 3), { symbol: 'ΔV_DC', group: 'DC', note: `I·${s.topo === 'rc' ? 'R' : 'R_dc'}${p.rload != null ? ', divider with R_load' : ''}`, tone: drop > 0.05 * s.vdc ? 'warn' : '' }),
    item('vload', 'DC at the load', vLoad, 'V', fV(vLoad), { group: 'DC' }),
    item('iLoadDc', 'Load current', iLoad, 'A', si(iLoad, 'A', 4), { group: 'DC', note: p.rload != null ? 'at the sagged voltage' : 'constant' }),
    item('ploss', 'Filter loss', iLoad * iLoad * rdcSer, 'W', si(iLoad * iLoad * rdcSer, 'W', 3), { symbol: 'P', group: 'DC' }),
    item('rload', 'Load resistance', p.rload, 'Ω', p.rload == null ? 'constant current' : fR(p.rload, 4), { group: 'DC' }),
  );
  rep.results = [...prim, ...sec];

  // ── warnings
  if (peaking > 3)
    rep.warnings.push(`The filter resonates with a +${peaking.toFixed(1)} dB peak at ${fF(pk.f, 3)}: ripple or load steps near that frequency are amplified. ${r0 == null ? '' : p.damp ? 'Raise the damping capacitor ratio or bring R_d closer to its optimum (leave it blank).' : `Choose the R_d + C_d damping leg (C_d = ${fC(4 * s.c)}, R_d = ${fR(rdOptimum(r0, 4), 3)}), raise the capacitor’s ESR toward ${fR(r0, 3)} (a polymer or electrolytic in parallel), or use a lossier bead.`}`);
  if (f0 != null && s.fsw < 3 * f0) rep.warnings.push(`The ripple frequency is ${s.fsw < f0 ? 'below' : 'close to'} the filter resonance (${fF(f0, 3)}): it is ${att1 < 0 ? 'amplified' : 'barely attenuated'}. Raise L or C so f₀ is well below ${fF(s.fsw, 3)}.`);
  if (drop > 0.05 * s.vdc) rep.warnings.push(`The filter drops ${fV(drop, 3)} of DC (${((drop / s.vdc) * 100).toFixed(1)} % of the supply${p.rload != null ? `: the load sees ${fV(vLoad, 3)}` : ''}). ${s.topo === 'rc' ? 'Use a smaller R with a larger C, or an LC filter.' : 'Choose a part with lower DC resistance.'}`);
  if (s.topo === 'bead') rep.notes.push('Bead inductance falls with DC current (often by half at the rated current): read L_b from the |Z| curve at your load current.');
  if (s.esl > 0 && 1 / (2 * Math.PI * Math.sqrt(s.esl * s.c)) < 3 * s.fsw) rep.notes.push(`The capacitor’s series resonance (${fF(1 / (2 * Math.PI * Math.sqrt(s.esl * s.c)), 3)}) is near or below the ripple harmonics: its ESL, not C, sets the attenuation there.`);
  rep.notes.push(`The output waveform sums the first ${s.shape === 'sine' ? '1' : '32 odd'} harmonics of the ideal ${s.shape} ripple through the exact transfer function.`, 'The switcher is a ripple source with a resistive output impedance; its control loop is not modelled.');
  rep.summary = `${TOPOS.find((t) => t.value === s.topo)!.label} · ${fV(s.vin, 3)} → ${fV(out.pp, 3)} p-p at ${fF(s.fsw, 3)} · ${f0 != null ? `f₀ ${fF(f0, 3)}` : `f_c ${fF(fc!, 3)}`} · DC drop ${fV(drop, 3)}`;
  rep.details = { f0, fc, r0, att1, peak: pk, parts: p };
  rep.graphs = graphs(s, p, out, fRef, lo, hi);
  return rep;
}

function graphs(s: RippleState, p: RippleParts, out: { t: number[]; v: number[]; pp: number }, fRef: number, lo: number, hi: number): GraphSpec[] {
  const fs = [...logspace(lo, hi, 300), s.fsw, 3 * s.fsw].sort((a, b) => a - b);
  const db = (f: number) => 20 * Math.log10(abs(transfer(p, f)));
  const hs = s.shape === 'sine' ? [1] : [1, 3, 5, 7];
  const tf: GraphSpec = {
    id: 'transfer',
    title: 'Filter response',
    subtitle: `Gain from switcher to load · ${p.rload == null ? 'constant-current load' : `R_load ${fR(p.rload, 3)}`}`,
    x: { label: 'Frequency', unit: 'Hz', log: true },
    y: [{ id: 'g', label: 'Gain', unit: 'dB', includeZero: true }],
    series: [{ label: 'Gain', x: fs, y: fs.map(db), axis: 'g', width: 2.2 }],
    vlines: [{ value: s.fsw, label: `f_sw ${fF(s.fsw, 3)}` }, ...(fRef !== s.fsw ? [{ value: fRef, label: `${s.topo === 'rc' ? 'f_c' : 'f₀'} ${fF(fRef, 3)}`, color: '#9a8f7a', dash: [2, 3] }] : [])],
    markers: hs.map((n) => ({ x: n * s.fsw, y: db(n * s.fsw), axis: 'g', label: n === 1 ? `${db(s.fsw).toFixed(1)} dB` : '' })),
  };
  // waveform: two periods, input on the left axis, output on the right
  const T = 1 / s.fsw;
  const vin = inputWave(s.shape, s.vin);
  const t2 = [...out.t, ...out.t.map((t) => t + T)];
  const scale = s.vin >= 1 ? 1 : s.vin >= 1e-3 ? 1e3 : 1e6;
  const su = scale === 1 ? 'V' : scale === 1e3 ? 'mV' : 'µV';
  const oScale = out.pp >= 1 ? 1 : out.pp >= 1e-3 ? 1e3 : out.pp >= 1e-6 ? 1e6 : 1e9;
  const ou = oScale === 1 ? 'V' : oScale === 1e3 ? 'mV' : oScale === 1e6 ? 'µV' : 'nV';
  const tScale = T >= 1e-3 ? 1e3 : T >= 1e-6 ? 1e6 : 1e9;
  const tu = tScale === 1e3 ? 'ms' : tScale === 1e6 ? 'µs' : 'ns';
  const wf: GraphSpec = {
    id: 'waveform',
    title: 'Ripple waveforms',
    subtitle: 'Steady state, two periods (DC removed)',
    x: { label: 'Time', unit: tu },
    y: [
      { id: 'in', label: 'Input ripple', unit: su },
      { id: 'out', label: 'Output ripple', unit: ou, side: 'right' },
    ],
    series: [
      { label: 'Input', x: t2.map((t) => t * tScale), y: [...vin, ...vin].map((v) => v * scale), axis: 'in', color: '#9a8f7a', width: 1.4 },
      { label: 'Output', x: t2.map((t) => t * tScale), y: [...out.v, ...out.v].map((v) => v * oScale), axis: 'out', width: 2.2 },
    ],
    legend: 'below',
  };
  const graphsOut = [tf, wf];
  if (s.solveFor !== 'r' || s.topo === 'rc') {
    // output ripple against the capacitance, with the target
    const cs = logspace(Math.max(1e-12, s.c / 100), Math.min(1, s.c * 100), 60);
    graphsOut.push({
      id: 'ripple-vs-c',
      title: 'Ripple vs C',
      x: { label: 'Capacitance C', unit: 'F', log: true },
      y: [{ id: 'v', label: 'Output ripple (p-p)', unit: 'V', log: true }],
      series: [{ label: 'Output ripple', x: cs, y: cs.map((c) => Math.max(1e-15, ppOf({ ...s, c }))), axis: 'v', width: 2.2 }],
      hlines: s.solveFor !== 'vout' ? [{ value: s.vout, label: `target ${fV(s.vout, 3)}`, axis: 'v', color: '#8b1e1e', dash: [6, 3] }] : [],
      vlines: [{ value: s.c, label: `C = ${fC(s.c)}` }],
      markers: [{ x: s.c, y: Math.max(1e-15, out.pp), axis: 'v', label: fV(out.pp, 3) }],
    });
  }
  return graphsOut;
}

export const def: CalcDef<RippleState> = {
  id: ID,
  version: '0.1.0',
  method:
    'Exact phasor analysis of an RC, LC or ferrite-bead (R_DC + L∥R∥C equivalent) + C filter with capacitor ESR/ESL, an optional R_d–C_d damping leg, switcher output resistance and a resistive or constant-current load; the parabolic, triangle, square or sine ripple is expanded in its Fourier series (32 odd harmonics) and the output waveform rebuilt to read the peak-to-peak ripple; C, L or R solved numerically for a target output ripple; damping per Erickson & Maksimović §10.4.1.',
  fields,
  defaults,
  solve: {
    default: 'c',
    analysis: 'vout',
    options: [
      { key: 'vout', label: 'Output ripple from the parts (analysis)' },
      { key: 'c', label: 'C for a target output ripple' },
      { key: 'l', label: 'L for a target output ripple (LC)' },
      { key: 'r', label: 'R for a target output ripple (RC)' },
    ],
  },
  compute,
  examples: [
    { id: 'default', label: 'Buck 30 mV at 500 kHz → 1 mV for an analog rail: size C with 2.2 µH, damped', state: defaults() },
    { id: 'lc-undamped', label: 'Same without the damping leg: ceramic C rings at +19 dB', state: { ...defaults(), damp: 'none', c: 1.456e-6 } },
    {
      id: 'bead-adc',
      label: 'Ferrite bead + 10 µF for an ADC supply (constant-current load): resonance',
      state: { ...defaults(), solveFor: 'vout', shape: 'triangle', damp: 'none', topo: 'bead', vin: 20e-3, fsw: 1e6, fswUnit: 'MHz', bRdc: 0.1, bL: 1.2e-6, bRac: 600, bCpar: 1.5e-12, c: 10e-6, esr: 0.003, esl: 0.5e-9, vdc: 1.8, iload: 0.05, load: 'current' },
    },
    {
      id: 'bead-damped',
      label: 'Same bead with a 0.35 Ω-ESR capacitor (≈ R₀): damped',
      state: { ...defaults(), solveFor: 'vout', shape: 'triangle', damp: 'none', topo: 'bead', vin: 20e-3, fsw: 1e6, fswUnit: 'MHz', bRdc: 0.1, bL: 1.2e-6, bRac: 600, bCpar: 1.5e-12, c: 10e-6, esr: 0.35, esl: 0.5e-9, vdc: 1.8, iload: 0.05, load: 'current' },
    },
    {
      id: 'rc-ref',
      label: 'RC for a 10 mA reference: solve R for 100 µV with 22 µF',
      state: { ...defaults(), solveFor: 'r', topo: 'rc', vin: 20e-3, fsw: 400e3, fswUnit: 'kHz', shape: 'triangle', r: 10, c: 22e-6, esr: 0.003, vdc: 5, iload: 0.01, load: 'resistive', vout: 100e-6, voutUnit: 'µV' },
    },
    {
      id: 'lc-solve-l',
      label: 'LC: size L for 500 µV with 22 µF, square ripple at 300 kHz',
      state: { ...defaults(), damp: 'none', solveFor: 'l', topo: 'lc', vin: 50e-3, fsw: 300e3, fswUnit: 'kHz', shape: 'square', l: 4.7e-6, c: 22e-6, esr: 0.005, vout: 500e-6, voutUnit: 'µV', iload: 1, vdc: 5 },
    },
  ],
};
