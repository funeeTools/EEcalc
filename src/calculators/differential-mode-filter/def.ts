/** Differential-mode input filter — calculator definition (inputs, solve-for, report). DOM-free. */

import type { CalcDef, CalcReport, ErrorDetailItem, GraphSpec, ResultItem, TableSpec } from '@/core/calc/types';
import { InputError, emptyReport, errorReport, failReport } from '@/core/calc/types';
import { invert } from '@/core/calc/solve';
import { bracketE } from '@/core/eseries';
import type { FieldSpec } from '@/core/form/form';
import { abs } from '@/core/math/complex';
import { si } from '@/core/units';
import { U_CAP, U_FREQ, U_IND, U_OHM, withDefault } from '@/core/unitsets';
import { logspace, nForPeak, peakGain, rdOptimum } from '../emi-filter-lc/model';
import {
  type Detector,
  type DmFilter,
  F_MAX,
  type LimitBand,
  type LisnKind,
  STANDARDS,
  type Standard,
  type Topology,
  type Wave,
  an2162Cfa,
  an2162Vin,
  average,
  boostWave,
  buckWave,
  dbuv,
  harmonic,
  limitAt,
  limitBands,
  lisnPerAmp,
  lisnPerAmpBare,
  worstMargin,
  zOutLisn,
  zOutStiff,
} from './model';

export const ID = 'emc/differential-mode-filter';

export interface DmState {
  solveFor: 'margin' | 'ldm' | 'cx';
  topo: Topology;
  vin: number;
  vout: number;
  iout: number;
  /** efficiency, % */
  eff: number;
  fsw: number;
  fswUnit: string;
  /** inductor ripple, % of the inductor current (pk-pk) */
  ripple: number;
  tr: number;
  trUnit: string;
  cin: number;
  cinUnit: string;
  esrIn: number;
  esrInUnit: string;
  ldm: number;
  ldmUnit: string;
  lleak: number;
  lleakUnit: string;
  rdc: number;
  rdcUnit: string;
  cp: number;
  cpUnit: string;
  cx: number;
  cxUnit: string;
  eslX: number;
  eslXUnit: string;
  damp: 'none' | 'rc';
  cd: number;
  cdUnit: string;
  /** null = the optimum */
  rd: number | null;
  rdUnit: string;
  std: Standard;
  det: Detector;
  /** flat limit (dBµV) for 'Flat limit' */
  flat: number;
  lisn: LisnKind;
  /** margin below the limit at the worst harmonic (dB): the target when L_DM or C_x is solved */
  margin: number;
  eseries: string;
}

export const defaults = (): DmState => ({
  solveFor: 'ldm',
  topo: 'buck',
  vin: 24,
  vout: 5,
  iout: 3,
  eff: 90,
  fsw: 500e3,
  fswUnit: 'kHz',
  ripple: 30,
  tr: 20e-9,
  trUnit: 'ns',
  cin: 10e-6,
  cinUnit: 'µF',
  esrIn: 0.005,
  esrInUnit: 'mΩ',
  ldm: 5.936e-6,
  ldmUnit: 'µH',
  lleak: 0,
  lleakUnit: 'µH',
  rdc: 0.02,
  rdcUnit: 'mΩ',
  cp: 2e-12,
  cpUnit: 'pF',
  cx: 2.2e-6,
  cxUnit: 'µF',
  eslX: 1e-9,
  eslXUnit: 'nH',
  damp: 'rc',
  cd: 47e-6,
  cdUnit: 'µF',
  rd: null,
  rdUnit: 'Ω',
  std: 'CISPR 32 Class B',
  det: 'av',
  flat: 40,
  lisn: 'amn50',
  margin: 6,
  eseries: 'E12',
});

const LISNS: { value: LisnKind; label: string }[] = [
  { value: 'amn50', label: '50 Ω ∥ (50 µH + 5 Ω), CISPR 16' },
  { value: 'an5', label: '50 Ω ∥ 5 µH, CISPR 25' },
  { value: 'ideal', label: 'Ideal 50 Ω' },
];
const U_T = { ns: 1e-9, 'µs': 1e-6 };

const fields: FieldSpec[] = [
  {
    kind: 'section',
    title: 'Converter',
    note: 'The noise source: the converter’s pulsed input current.',
    fields: [
      {
        kind: 'select',
        key: 'topo',
        label: 'Input current',
        options: [
          { value: 'buck', label: 'Buck: pulsed (trapezoid)' },
          { value: 'boost', label: 'Boost: continuous (triangle)' },
        ],
        // A buck steps down and a boost steps up: when the voltages no longer fit the new type, swap input and
        // output and keep the output power (24 V → 5 V, 3 A buck becomes a 5 V → 24 V, 0.625 A boost), so the
        // switch never lands on an error (mode-switch harness, 2026-11-28).
        apply: (v: Topology, s) => {
          if ((v === 'boost' && s.vout <= s.vin) || (v === 'buck' && s.vout >= s.vin)) {
            const p = s.vout * s.iout;
            [s.vin, s.vout] = [s.vout, s.vin];
            if (s.vout > 0) s.iout = Math.min(1000, Math.max(1e-3, p / s.vout));
          }
        },
        help: 'A buck (and forward, flyback in CCM) draws pulses of about I_out from its input during the on-time: a large, sharp-edged noise current. A boost draws its inductor current continuously, so only the triangular ripple is noise.',
      },
      { kind: 'number', key: 'vin', symbol: 'V_in', label: 'Input voltage (min)', unit: 'V', min: 0.5, max: 1000, limitNote: 'The converter needs a positive input voltage, up to 1000 V on this page.', help: 'Use the lowest input voltage: the input current, and the negative input resistance −V²/P that sets stability, are worst there.' },
      { kind: 'number', key: 'vout', symbol: 'V_out', label: 'Output voltage', unit: 'V', min: 0.1, max: 1000, limitNote: 'The output voltage is a positive value up to 1000 V.', help: 'Sets the duty cycle: D = V_out/V_in (buck), 1 − V_in/V_out (boost).' },
      { kind: 'number', key: 'iout', symbol: 'I_out', label: 'Output current', unit: 'A', min: 1e-3, max: 1000, limitNote: 'The output current is a positive value from 1 mA to 1000 A.' },
      { kind: 'number', key: 'eff', symbol: 'η', label: 'Efficiency', suffix: '%', min: 1, max: 100, limitNote: 'Efficiency is a percentage between 1 % and 100 %.', help: 'Sets the input power P = V_out·I_out/η, and so the negative input resistance.' },
      { kind: 'number', key: 'fsw', symbol: 'f_sw', label: 'Switching frequency', units: U_FREQ, unitKey: 'fswUnit', min: 10e3, max: 10e6, limitNote: 'This page models converters switching between 10 kHz and 10 MHz.' },
      { kind: 'number', key: 'ripple', symbol: 'ΔI_L/I_L', label: 'Inductor ripple', suffix: '%', min: 0, max: 200, limitNote: 'Peak-to-peak inductor ripple as a share of the average inductor current: 0 % (ideal) to 200 % (boundary of discontinuous conduction).', help: 'Peak-to-peak ripple of the power inductor as a percentage of its average current, typically 20–40 %.' },
      { kind: 'number', key: 'tr', symbol: 't_r', label: 'Current edge time', units: U_T, unitKey: 'trUnit', min: 0, max: 10e-6, visible: (s) => s.topo === 'buck', limitNote: 'The edge time is 0 (ideal step) or more, up to 10 µs.', help: 'Rise and fall time of the input current pulses (buck only). It shapes the spectrum above 1/(π·t_r).' },
      { kind: 'number', key: 'cin', symbol: 'C_in', label: 'Converter input C', units: withDefault(U_CAP, 'µF'), unitKey: 'cinUnit', min: 1e-9, max: 0.1, limitNote: 'Every converter needs some input capacitance: from 1 nF to 100 mF.', help: 'Ceramic capacitance at the converter’s input pins, derated for DC bias. It carries the AC part of the pulsed current.' },
      { kind: 'number', key: 'esrIn', symbol: 'ESR_in', label: 'Input C ESR', units: withDefault(U_OHM, 'mΩ'), unitKey: 'esrInUnit', min: 0, max: 10, limitNote: 'A resistance cannot be negative: 0 Ω is an ideal capacitor.' },
    ],
  },
  {
    kind: 'section',
    title: 'DM filter',
    note: 'LISN — C_x — L_DM — C_in — converter. Click ◎ to size L_DM or C_x.',
    fields: [
      { kind: 'number', key: 'ldm', symbol: 'L_DM', label: 'DM inductance', units: withDefault(U_IND, 'µH'), unitKey: 'ldmUnit', solvable: true, min: 0, max: 0.1, limitNote: 'The inductance is 0 (no discrete inductor) or more, up to 100 mH.', help: 'Total discrete DM inductance round the loop: one inductor in one line, or the sum of the inductors in both lines.' },
      { kind: 'number', key: 'lleak', symbol: 'L_lk', label: 'CMC leakage', units: withDefault(U_IND, 'µH'), unitKey: 'lleakUnit', min: 0, max: 0.01, limitNote: 'The leakage is 0 (no common-mode choke) or more.', help: 'Leakage inductance of a common-mode choke, as data sheets give it (one winding, the other shorted). For a well-coupled choke it is the inductance the choke adds round the DM loop. 0 = no choke.' },
      { kind: 'number', key: 'rdc', symbol: 'R_dc', label: 'Total DCR', units: withDefault(U_OHM, 'mΩ'), unitKey: 'rdcUnit', min: 0, max: 100, limitNote: 'A resistance cannot be negative: 0 Ω is ideal.', help: 'DC resistance of all inductors and choke windings round the loop, for the DC drop and loss.' },
      { kind: 'number', key: 'cp', symbol: 'C_p', label: 'Winding capacitance', units: withDefault(U_CAP, 'pF'), unitKey: 'cpUnit', min: 0, max: 1e-6, limitNote: 'A capacitance cannot be negative: 0 is an ideal inductor.', help: 'Capacitance across the DM inductance; from a data-sheet SRF, C_p = 1/((2π·SRF)²·L).' },
      { kind: 'number', key: 'cx', symbol: 'C_x', label: 'X capacitor', units: withDefault(U_CAP, 'µF'), unitKey: 'cxUnit', solvable: true, min: 0, max: 0.01, limitNote: 'The capacitance is 0 (none fitted) or more, up to 10 mF.', help: 'Capacitor across the lines on the supply (LISN) side of the inductor. For AC mains use an X-rated part. 0 = none.' },
      { kind: 'number', key: 'eslX', symbol: 'ESL_x', label: 'X capacitor ESL', units: withDefault(U_IND, 'nH'), unitKey: 'eslXUnit', min: 0, max: 1e-6, limitNote: 'An inductance cannot be negative: 0 is an ideal capacitor.', help: 'Series inductance of the X capacitor with its connections; it limits the attenuation above a few MHz.' },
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
          { value: 'rc', label: 'R_d + C_d across C_in' },
        ],
        help: 'A bulk capacitor C_d with series resistance R_d (often an electrolytic’s own ESR) across the converter input. It damps the L_DM–C_in resonance so the filter cannot oscillate with the converter.',
      },
      { kind: 'number', key: 'cd', symbol: 'C_d', label: 'Damping capacitor', units: withDefault(U_CAP, 'µF'), unitKey: 'cdUnit', min: 1e-9, max: 0.1, visible: (s) => s.damp === 'rc', limitNote: 'The damping capacitor is a real part, from 1 nF to 100 mF.', help: 'At least 4 × C_in is the usual choice (TI AN-2162).' },
      { kind: 'number', key: 'rd', symbol: 'R_d', label: 'Damping resistor', units: U_OHM, unitKey: 'rdUnit', optional: true, zeroHint: 'optimum', min: 1e-4, max: 1e4, visible: (s) => s.damp === 'rc', help: 'Leave blank for the optimum (Erickson & Maksimović §10.4.1). With an electrolytic C_d this is its ESR.' },
    ],
  },
  {
    kind: 'section',
    title: 'Limit',
    fields: [
      {
        kind: 'select',
        key: 'std',
        label: 'Standard',
        options: [...STANDARDS],
        apply: (v: string, s) => {
          if (v.startsWith('CISPR 32')) s.lisn = 'amn50';
          else if (v.startsWith('CISPR 25')) s.lisn = 'an5';
        },
        help: 'CISPR 32 (multimedia equipment, mains port, 0.15–30 MHz) or CISPR 25 (vehicle components, voltage method, broadcast bands below 30 MHz). Class B / Class 5 are the strictest.',
      },
      {
        kind: 'select',
        key: 'det',
        label: 'Detector limit',
        options: [
          { value: 'av', label: 'Average' },
          { value: 'qp', label: 'Quasi-peak' },
          { value: 'pk', label: 'Peak' },
        ],
        visible: (s) => s.std !== 'Flat limit',
        help: 'A steady switching harmonic reads the same on every detector, so the strictest one (Average) decides. CISPR 32 has no peak limit: Peak is judged against QP.',
      },
      { kind: 'number', key: 'flat', symbol: 'V_lim', label: 'Flat limit', suffix: 'dBµV', min: -50, max: 200, visible: (s) => s.std === 'Flat limit', help: 'One limit level for 150 kHz–30 MHz, e.g. a customer specification.' },
      { kind: 'select', key: 'lisn', label: 'LISN', options: LISNS, help: 'The network the converter sees in the test. The 50 µH network is about 33 Ω at 150 kHz and 50 Ω above 1 MHz; the 5 µH network is only a few ohms at 150 kHz.' },
      { kind: 'number', key: 'margin', symbol: 'M', label: 'Margin to the limit', suffix: 'dB', solvable: true, min: -300, max: 300, help: 'Limit minus level at the worst harmonic. It is the target when L_DM or C_x is solved; 6 dB is a common design margin.' },
      { kind: 'select', key: 'eseries', label: 'Preferred values', options: ['E6', 'E12', 'E24'], help: 'Series used to round a solved L_DM or C_x to a part you can buy.' },
    ],
  },
];

const fL = (h: number) => si(h, 'H', 4);
const fC = (c: number) => si(c, 'F', 4);
const fR = (r: number, d = 4) => si(r, 'Ω', d);
const fF = (f: number, d = 4) => si(f, 'Hz', d);
const fDb = (d: number) => `${d < 0 ? '−' : ''}${Math.abs(d).toFixed(1)} dB`;
const fDbuv = (d: number) => `${d < 0 ? "−" : ""}${Math.abs(d).toFixed(1)} dBµV`;

function finite(name: string, v: unknown): number {
  if (typeof v !== 'number' || !Number.isFinite(v)) throw new InputError(`${name} is not a number.`, [`${name} needs a finite number, such as 4.7u, 500k or 12.`]);
  return v;
}

export interface Operating {
  d: number;
  il: number;
  pin: number;
  rn: number;
  wave: Wave;
  tr: number;
}

export function operating(s: DmState): Operating {
  const pin = (s.vout * s.iout) / (s.eff / 100);
  if (s.topo === 'buck') {
    const d = s.vout / s.vin;
    const tr = Math.min(s.tr, 0.98 * d / s.fsw, 0.98 * (1 - d) / s.fsw);
    return { d, il: s.iout, pin, rn: (s.vin * s.vin) / pin, wave: buckWave(s.iout, (s.ripple / 100) * s.iout, d, s.fsw, s.tr), tr };
  }
  const d = 1 - s.vin / s.vout;
  const il = pin / s.vin;
  return { d, il, pin, rn: (s.vin * s.vin) / pin, wave: boostWave(il, (s.ripple / 100) * il, d, s.fsw), tr: 0 };
}

export const filterOf = (s: DmState): DmFilter => {
  const lt = s.ldm + s.lleak;
  const damp = s.damp === 'rc' ? { cd: s.cd, rd: s.rd ?? (lt > 0 ? rdOptimum(Math.sqrt(lt / s.cin), s.cd / s.cin) : 0) } : null;
  return { lt, rdc: s.rdc, cp: s.cp, cx: s.cx, eslX: s.eslX, cin: s.cin, esrIn: s.esrIn, damp, lisn: s.lisn };
};

interface HarmSrc {
  n: number;
  f: number;
  i: number;
  limit: number;
}

/** In-band source harmonics (filter-independent, so a solve evaluates them once). */
function sourceHarmonics(s: DmState, op: Operating, bands: LimitBand[]): HarmSrc[] {
  const out: HarmSrc[] = [];
  const nMax = Math.floor((F_MAX * (1 + 1e-12)) / s.fsw);
  for (let n = 1; n <= nMax; n++) {
    const f = n * s.fsw;
    const limit = limitAt(bands, f);
    if (limit == null) continue;
    const i = harmonic(op.wave, n);
    if (i > 1e-15) out.push({ n, f, i, limit });
  }
  return out;
}

export function compute(st: DmState): CalcReport {
  try {
    return run(st);
  } catch (e) {
    return { ...errorReport(ID, e), solveFor: st.solveFor };
  }
}

const RANGE = { ldm: [1e-9, 0.1], cx: [1e-10, 0.01] } as const;

function run(st: DmState): CalcReport {
  const s: DmState = { ...st };
  const k = s.solveFor;
  const pos = (name: string, v: unknown, why: string) => {
    if (!(finite(name, v) > 0)) throw new InputError(`${name} must be more than 0.`, [why]);
  };
  const nonneg = (name: string, v: unknown, why: string) => {
    if (!(finite(name, v) >= 0)) throw new InputError(`${name} cannot be negative.`, [why]);
  };
  if (s.topo !== 'buck' && s.topo !== 'boost') throw new InputError(`Unknown converter type "${String(s.topo)}".`, ['Choose Buck or Boost in the Input current box.']);
  if (!STANDARDS.includes(s.std)) throw new InputError(`Unknown standard "${String(s.std)}".`, ['Choose a standard from the list.']);
  pos('Input voltage', s.vin, 'The converter needs a positive input voltage.');
  pos('Output voltage', s.vout, 'The output voltage is a positive value.');
  pos('Output current', s.iout, 'The output current sets the size of the noise current; it must be more than 0.');
  pos('Efficiency', s.eff, 'Efficiency is a percentage above 0 % and at most 100 %.');
  if (s.eff > 100) throw new InputError(`Efficiency (${s.eff} %) cannot be more than 100 %.`, ['A converter cannot deliver more power than it takes in. Typical values are 85–95 %.']);
  pos('Switching frequency', s.fsw, 'The switching frequency sets where the noise harmonics fall.');
  nonneg('Inductor ripple', s.ripple, 'The ripple is a peak-to-peak size, 0 % or more.');
  nonneg('Current edge time', s.tr, 'The edge time is 0 (an ideal step) or more.');
  pos('Converter input C', s.cin, 'Every converter needs input capacitance to carry its pulsed current; enter the derated value.');
  nonneg('Input C ESR', s.esrIn, 'The series resistance is 0 Ω (ideal) or more.');
  if (k !== 'ldm') nonneg('DM inductance', s.ldm, 'The inductance is 0 (none fitted) or more.');
  nonneg('CMC leakage', s.lleak, 'The leakage inductance is 0 (no choke) or more.');
  nonneg('Total DCR', s.rdc, 'The resistance is 0 Ω (ideal) or more.');
  nonneg('Winding capacitance', s.cp, 'The capacitance is 0 (ideal) or more.');
  if (k !== 'cx') nonneg('X capacitor', s.cx, 'The capacitance is 0 (none fitted) or more.');
  nonneg('X capacitor ESL', s.eslX, 'The inductance is 0 (ideal) or more.');
  if (s.damp === 'rc') {
    pos('Damping capacitor', s.cd, 'The damping capacitor is a real part; at least 4 × C_in is usual.');
    if (s.rd != null) pos('Damping resistor', s.rd, 'A 0 Ω damping resistor damps nothing. Leave the box blank for the optimum value.');
  }
  if (s.std === 'Flat limit') finite('Flat limit', s.flat);
  if (k !== 'margin') finite('Margin to the limit', s.margin);

  if (s.topo === 'buck' && s.vout >= s.vin)
    return failReport(ID, `For a buck converter the output voltage (${si(s.vout, 'V', 4)}) must be below the input voltage (${si(s.vin, 'V', 4)}).`, [
      'A buck converter chops the input and averages it, so its output is the input times the duty cycle, which is below 1:',
      { eq: 'V_out = D × V_in,  0 < D < 1' },
      `To fix it, raise the input voltage above ${si(s.vout, 'V', 3)}, lower the output voltage, or choose Boost if the converter steps the voltage up.`,
    ], { solveFor: k });
  if (s.topo === 'boost' && s.vout <= s.vin)
    return failReport(ID, `For a boost converter the output voltage (${si(s.vout, 'V', 4)}) must be above the input voltage (${si(s.vin, 'V', 4)}).`, [
      'A boost converter stores energy in its inductor during the on-time and adds it to the input during the off-time, so its output is always above its input:',
      { eq: 'V_out = V_in / (1 − D)' },
      `To fix it, raise the output voltage above ${si(s.vin, 'V', 3)}, lower the input voltage, or choose Buck if the converter steps the voltage down.`,
    ], { solveFor: k });

  const op = operating(s);
  const bands = limitBands(s.std, s.det, s.flat);
  const hs = sourceHarmonics(s, op, bands);
  // No in-band harmonic is a real answer (nothing to filter below 30 MHz): the analysis passes and keeps the
  // stability check; only sizing a part for a margin has no answer (review 2026-11-28).
  // No in-band harmonic is a real answer (nothing to filter below 30 MHz): the analysis passes and keeps the
  // stability check, and sizing L_DM or C_x returns 0 (none needed; 0 is a valid value of both fields and the
  // circuit model treats it as "not fitted"). Reviewer, 2026-11-28.
  if (!hs.length && (k === 'ldm' || k === 'cx')) {
    s[k] = 0;
    return report(s, op, bands, hs);
  }
  if (k === 'ldm' || k === 'cx') {
    const fail = solveElement(s, k, hs);
    if (fail) return fail;
  } else if (hs.length) s.margin = worstMargin(hs, filterOf(s)).margin;
  return report(s, op, bands, hs);
}

function solveElement(s: DmState, k: 'ldm' | 'cx', hs: HarmSrc[]): CalcReport | null {
  const target = s.margin;
  const g = (x: number) => worstMargin(hs, filterOf({ ...s, [k]: x })).margin;
  const name = k === 'ldm' ? 'DM inductance' : 'X capacitor';
  const fmt = k === 'ldm' ? fL : fC;
  const m0 = g(0);
  if (m0 >= target)
    return failReport(ID, `Without any ${name} the margin is already ${fDb(m0)}, more than the target (${fDb(target)}).`, [
      `The margin is the limit minus the noise level at the worst switching harmonic. With the ${name} left out, the rest of the filter${s.lleak > 0 && k === 'ldm' ? ' (including the choke leakage)' : ''} ${m0 >= 0 ? `already keeps the noise ${fDb(m0)} below the limit` : `leaves the noise ${fDb(-m0)} over the limit, which already meets the target of ${fDb(target)}`}.`,
      `So no ${name} is needed for this target. To size one anyway, raise the target margin above ${fDb(m0)}, or click ◎ on the margin to analyse the filter as entered.`,
    ], { solveFor: k });
  const [lo, hi] = RANGE[k];
  const r = invert(g, target, { lo, hi, samples: 90, rtol: 1e-10 });
  // Smallest root on a rising branch. Above C_x's ESL resonance or the inductor's SRF the margin is not monotonic,
  // so a state built from a larger part can solve back to a smaller one with the same margin (harness "roundtrip").
  const rising = r.roots.filter((x) => g(x * (1 + 1e-4)) >= g(x * (1 - 1e-4)));
  const root = rising[0] ?? r.roots[0];
  if (root == null) {
    const xs = logspace(lo, hi, 90);
    const ms = xs.map(g);
    const iMax = ms.indexOf(Math.max(...ms));
    const detail: ErrorDetailItem[] = [
      'Each harmonic of the switching current reaches the LISN through a current divider: the converter’s input capacitor C_in shunts it, the DM inductance blocks it and the X capacitor shunts what gets through. The filter only helps well above its resonance, and only until the parasitics take over.',
      `Sweeping the ${name} from ${fmt(lo)} to ${fmt(hi)}, the best margin is ${fDb(ms[iMax])} (with ${fmt(xs[iMax])}).`,
      k === 'ldm'
        ? 'To fix it, add or enlarge the X capacitor, lower its ESL, use more input capacitance, add a second filter stage, or lower the target.'
        : 'To fix it, raise the DM inductance (or the choke leakage), lower the X capacitor’s ESL, use more input capacitance, add a second stage, or lower the target.',
    ];
    return failReport(ID, `The target margin (${fDb(target)}) cannot be reached by changing the ${name} alone (at best ${fDb(ms[iMax])}).`, detail, { solveFor: k });
  }
  s[k] = root;
  return null;
}

function report(s: DmState, op: Operating, bands: LimitBand[], hs: HarmSrc[]): CalcReport {
  const rep: CalcReport = { ...emptyReport(ID), solveFor: s.solveFor };
  const k = s.solveFor;
  const p = filterOf(s);
  const rows = hs.map((h) => {
    const bare = dbuv(h.i * lisnPerAmpBare(p, h.f));
    const filt = dbuv(h.i * lisnPerAmp(p, h.f));
    return { ...h, bare, filt, m: h.limit - filt };
  });
  const none = rows.length === 0;
  let w = 0;
  rows.forEach((r, i) => {
    if (r.m < rows[w].m) w = i;
  });
  const worst = rows[w];
  let dReq = 0;
  rows.forEach((r, i) => {
    if (r.bare - r.limit > rows[dReq].bare - rows[dReq].limit) dReq = i;
  });
  const design = rows[dReq];
  const aReq = none ? 0 : design.bare - design.limit;
  const target = k === 'margin' ? 6 : s.margin;
  // no in-band harmonic: nothing can exceed the limit (margin unbounded, shown as such)
  const margin = none ? Infinity : worst.m;

  // stability (Middlebrook): stiff source and LISN source
  const lt = p.lt;
  const r0 = lt > 0 ? Math.sqrt(lt / s.cin) : 0;
  const f0 = lt > 0 ? 1 / (2 * Math.PI * Math.sqrt(lt * s.cin)) : Infinity;
  const lo = Math.max(10, (Number.isFinite(f0) ? Math.min(f0, s.fsw) : s.fsw) / 30);
  const hiZ = Math.min(1e9, Math.max(Number.isFinite(f0) ? f0 : s.fsw, s.fsw) * 30);
  const zPk = peakGain((f) => abs(zOutStiff(p, f)), lo, hiZ);
  const zPkLisn = peakGain((f) => abs(zOutLisn(p, f)), lo, hiZ);
  const stab = 20 * Math.log10(op.rn / zPk.db);
  const item = (key: string, label: string, value: number | string | null, unit: string, display: string, extra: Partial<ResultItem> = {}): ResultItem => ({ key, label, value, unit, display, ...extra });

  const prim: ResultItem[] = [];
  const noneNote = 'no in-band harmonic: none needed for the limit';
  if (k === 'ldm') prim.push(item('ldm', 'DM inductance', s.ldm, 'H', fL(s.ldm), { symbol: 'L_DM', primary: true, solved: true, note: !hs.length ? noneNote : `for ${fDb(s.margin)} margin${s.lleak > 0 ? ` (+ ${fL(s.lleak)} leakage)` : ''}` }));
  if (k === 'cx') prim.push(item('cx', 'X capacitor', s.cx, 'F', fC(s.cx), { symbol: 'C_x', primary: true, solved: true, note: !hs.length ? noneNote : `for ${fDb(s.margin)} margin` }));
  prim.push(
    none
      ? item('margin', 'Margin at worst harmonic', null, 'dB', 'no in-band harmonic', { symbol: 'M', primary: true, solved: k === 'margin', tone: 'pass', note: `no harmonic of ${fF(s.fsw, 4)} inside a ${s.std} band ≤ 30 MHz` })
      : item('margin', 'Margin at worst harmonic', margin, 'dB', fDb(margin), { symbol: 'M', primary: true, solved: k === 'margin', tone: margin < 0 ? 'fail' : margin < target - 1e-6 ? 'warn' : 'pass', note: `${fDbuv(worst.filt)} vs ${fDbuv(worst.limit)} at ${fF(worst.f, 4)}` }),
    item('aReq', 'Required attenuation', aReq, 'dB', aReq > 0 ? fDb(aReq) : 'none', { symbol: 'A_req', primary: true, note: none ? 'nothing in a limit band' : `${fDbuv(design.bare)} unfiltered at ${fF(design.f, 4)} (n = ${design.n})` }),
    item('stab', 'Stability margin', stab, 'dB', fDb(stab), { symbol: '|R_N|/‖Z_o‖', primary: true, tone: stab < 0 ? 'fail' : stab < 6 ? 'warn' : 'pass', note: `‖Z_o‖ ${fR(zPk.db, 3)} vs |R_N| ${fR(op.rn, 3)}` }),
  );

  const sec: ResultItem[] = [
    item('d', 'Duty cycle', op.d, '', op.d.toFixed(3), { symbol: 'D', group: 'Converter', note: s.topo === 'buck' ? 'V_out/V_in (ideal)' : '1 − V_in/V_out (ideal)' }),
    item('pin', 'Input power', op.pin, 'W', si(op.pin, 'W', 4), { symbol: 'P_in', group: 'Converter' }),
    item('iinAvg', 'Average input current', average(op.wave), 'A', si(average(op.wave), 'A', 4), { symbol: 'I_in', group: 'Converter' }),
    item('i1', 'First harmonic current', harmonic(op.wave, 1), 'A', si(harmonic(op.wave, 1), 'A', 4), { symbol: 'I₁', group: 'Converter', note: `peak, at ${fF(s.fsw)}` }),
    item('rn', 'Negative input resistance', -op.rn, 'Ω', `−${fR(op.rn, 4)}`, { symbol: 'R_N', group: 'Converter', note: '−V_in²/P_in' }),
    ...(none
      ? []
      : [
          item('fDesign', 'Design harmonic', design.f, 'Hz', `${fF(design.f, 4)} (n = ${design.n})`, { group: 'Noise', note: 'largest excess over the limit' }),
          item('bare', 'Unfiltered level', design.bare, 'dBµV', fDbuv(design.bare), { symbol: 'V_0', group: 'Noise', note: 'converter with only C_in' }),
          item('limit', 'Limit there', design.limit, 'dBµV', fDbuv(design.limit), { group: 'Noise', note: `${s.std}${s.std === 'Flat limit' ? '' : ` ${s.det.toUpperCase()}`}` }),
          item('filt', 'Filtered level', design.filt, 'dBµV', fDbuv(design.filt), { group: 'Noise' }),
          item('att', 'Filter attenuation there', design.bare - design.filt, 'dB', fDb(design.bare - design.filt), { group: 'Noise' }),
        ]),
    item('lt', 'Total DM inductance', lt, 'H', fL(lt), { symbol: 'L_t', group: 'Filter', note: 'L_DM + L_lk' }),
    ...(k !== 'ldm' ? [item('ldm', 'DM inductance', s.ldm, 'H', fL(s.ldm), { symbol: 'L_DM', group: 'Filter' })] : []),
    ...(k !== 'cx' ? [item('cx', 'X capacitor', s.cx, 'F', s.cx > 0 ? fC(s.cx) : 'none', { symbol: 'C_x', group: 'Filter' })] : []),
    item('f0', 'L_t–C_in resonance', Number.isFinite(f0) ? f0 : null, 'Hz', Number.isFinite(f0) ? fF(f0) : 'no inductance', { symbol: 'f₀', group: 'Filter', tone: f0 > s.fsw / 3 ? 'warn' : '' }),
    item('r0', 'Characteristic impedance', r0, 'Ω', fR(r0), { symbol: 'R₀', group: 'Filter', note: '√(L_t/C_in)' }),
  ];
  if ((k === 'ldm' || k === 'cx') && hs.length) {
    const [below, above] = bracketE(s.eseries, s[k]);
    const mUp = worstMargin(hs, filterOf({ ...s, [k]: above })).margin;
    const fmt = k === 'ldm' ? fL : fC;
    sec.push(item('eUp', `${s.eseries} value above`, above, k === 'ldm' ? 'H' : 'F', `${fmt(above)} → ${fDb(mUp)}`, { group: 'Filter', tone: mUp >= s.margin - 1e-6 ? 'pass' : 'warn', note: `below: ${fmt(below)}` }));
  }
  // stability details and the damping that would give 6 dB
  sec.push(
    item('zoPk', 'Peak output impedance', zPk.db, 'Ω', fR(zPk.db, 3), { symbol: '‖Z_o‖', group: 'Stability (Middlebrook)', note: `stiff supply, at ${fF(zPk.f, 3)}` }),
    item('zoPkLisn', 'Same on the LISN', zPkLisn.db, 'Ω', fR(zPkLisn.db, 3), { group: 'Stability (Middlebrook)', note: `at ${fF(zPkLisn.f, 3)}` }),
  );
  if (p.damp) sec.push(item('rdUsed', 'Damping resistor', p.damp.rd, 'Ω', fR(p.damp.rd, 3), { symbol: 'R_d', group: 'Stability (Middlebrook)', note: s.rd == null ? `optimum for C_d = ${fC(s.cd)}` : `optimum ${fR(rdOptimum(r0, s.cd / s.cin), 3)}` }));
  let sugN: number | null = null;
  if (stab < 6 && lt > 0) {
    sugN = nForPeak(r0, op.rn / 2);
    sec.push(item('cdSuggest', 'Damping for 6 dB', sugN * s.cin, 'F', `C_d ≥ ${fC(sugN * s.cin)}, R_d = ${fR(rdOptimum(r0, sugN), 3)}`, { group: 'Stability (Middlebrook)', note: 'ideal parts, stiff supply' }));
  }
  // AN-2162 hand estimate
  const vAn = an2162Vin(s.iout, op.d, s.fsw, s.cin);
  const cfa = lt > 0 ? an2162Cfa(s.cin, lt, s.fsw) : null;
  if (s.topo === 'buck') sec.push(item('an2162', 'C_in ripple, 1st harmonic', vAn, 'V', `${si(vAn, 'V', 3)} (${(20 * Math.log10(vAn / 1e-6)).toFixed(1)} dBµV)`, { group: 'Hand estimate (TI AN-2162)', note: 'I·sin(πD)/(π²·f_sw·C_in), peak' }));
  if (s.topo === 'buck') sec.push(item('cfa', 'C_x for f₀ a decade below f_sw', cfa, 'F', cfa == null ? 'none needed' : fC(cfa), { group: 'Hand estimate (TI AN-2162)', note: 'C_in/(C_in·L_t·(2πf_sw/10)² − 1)' }));
  const iDc = average(op.wave);
  sec.push(
    item('vdrop', 'DC drop', iDc * s.rdc, 'V', si(iDc * s.rdc, 'V', 3), { symbol: 'ΔV', group: 'DC', note: `I_in·R_dc at ${si(iDc, 'A', 3)}` }),
    item('pcu', 'Filter loss', iDc * iDc * s.rdc, 'W', si(iDc * iDc * s.rdc, 'W', 3), { symbol: 'P', group: 'DC' }),
  );
  rep.results = [...prim, ...sec];
  rep.status = margin < 0 ? { text: 'FAILS LIMIT', tone: 'fail' } : stab < 0 ? { text: 'UNSTABLE RISK', tone: 'fail' } : { text: margin >= target - 1e-6 && stab >= 6 ? 'PASS' : 'MARGINAL', tone: margin >= target - 1e-6 && stab >= 6 ? 'pass' : 'warn' };

  // table of the lowest in-band harmonics
  const shown = rows.slice(0, 40);
  const tbl: TableSpec = {
    id: 'harmonics',
    title: `Harmonics in the ${s.std} bands`,
    columns: [
      { key: 'n', label: 'n' },
      { key: 'f', label: 'f', unit: 'Hz' },
      { key: 'i', label: 'I_n (peak)', unit: 'A' },
      { key: 'bare', label: 'Unfiltered', unit: 'dBµV' },
      { key: 'filt', label: 'Filtered', unit: 'dBµV' },
      { key: 'limit', label: 'Limit', unit: 'dBµV' },
      { key: 'm', label: 'Margin', unit: 'dB' },
    ],
    rows: shown.map((r) => ({ n: r.n, f: r.f, i: r.i, bare: r.bare, filt: r.filt, limit: r.limit, m: r.m })),
    display: shown.map((r) => ({ n: String(r.n), f: fF(r.f, 4), i: si(r.i, 'A', 3), bare: r.bare.toFixed(1), filt: r.filt.toFixed(1), limit: r.limit.toFixed(1), m: r.m.toFixed(1) })),
    rowTones: shown.map((r) => (r.m < 0 ? 'fail' : r.m < target ? 'warn' : 'pass')),
    note: `Lowest ${shown.length} of ${rows.length} in-band harmonics up to 30 MHz. Green: at least ${fDb(target)} margin; yellow: below that; red: over the limit.`,
  };
  if (!none) rep.tables.push(tbl);

  // ── warnings
  if (margin < 0) rep.warnings.push(`The filtered noise exceeds the limit by ${fDb(-margin)} at ${fF(worst.f, 4)}. Raise L_DM or C_x (click ◎ to size one), or add a second stage.`);
  if (stab < 0) rep.warnings.push(`The filter’s output impedance peak (${fR(zPk.db, 3)}) is above the converter’s negative input resistance (${fR(op.rn, 3)}): the converter and filter can oscillate. Add damping${sugN != null ? ` (C_d ≥ ${fC(sugN * s.cin)} with R_d ≈ ${fR(rdOptimum(r0, sugN), 3)})` : ''} or lower L_DM.`);
  else if (stab < 6) rep.warnings.push(`Only ${fDb(stab)} between the filter’s output impedance peak and |R_N|: aim for at least 6 dB (Middlebrook) so the converter’s loop gain is not disturbed.${sugN != null ? ` C_d ≥ ${fC(sugN * s.cin)} with R_d ≈ ${fR(rdOptimum(r0, sugN), 3)} gives that.` : ''}`);
  if (Number.isFinite(f0) && f0 > s.fsw / 3) rep.warnings.push(`The L_t–C_in resonance (${fF(f0, 3)}) is close to the switching frequency: the filter attenuates little at f_sw and may amplify. Put f₀ at least a decade below f_sw.`);
  if (s.topo === 'buck' && op.tr < s.tr * (1 - 1e-9)) rep.notes.push(`The edge time was shortened to ${si(op.tr, 's', 3)} to fit inside the on- and off-time.`);
  if (none) rep.notes.push(`No harmonic of ${fF(s.fsw, 4)} falls inside a ${s.std} band up to 30 MHz, so the limit is met whatever the filter does there; check the bands above 30 MHz in the real test.`);
  else if (worst.f > 5e6) rep.notes.push('The worst harmonic is above 5 MHz: there layout, the X capacitor’s ESL and common-mode coupling usually dominate, which this DM model only partly covers.');
  rep.notes.push(
    'Narrow-band harmonics read their rms value on every detector, so Average is the binding limit; broadband noise from ringing edges is not modelled.',
    'Differential mode only: common-mode noise (through the switch-node capacitance to ground) needs a common-mode choke and Y capacitors.',
    `Harmonics up to 30 MHz are checked${s.std.startsWith('CISPR 25') ? '; CISPR 25 bands above 30 MHz (FM, VHF) are not' : ''}.`,
  );
  rep.summary = `${s.topo === 'buck' ? 'Buck' : 'Boost'} ${si(s.vin, 'V', 3)} → ${si(s.vout, 'V', 3)}, ${si(s.iout, 'A', 3)} at ${fF(s.fsw, 3)} · ${s.std} · ${none ? 'no in-band harmonic' : `worst margin ${fDb(margin)} at ${fF(worst.f, 3)}`} · stability ${fDb(stab)}`;
  rep.details = { op: { d: op.d, il: op.il, pin: op.pin, rn: op.rn }, worst: none ? null : worst, design: none ? null : design, zPk, f0, r0, filter: p };
  rep.graphs = graphs(s, op, p, bands, none ? null : worst, op.rn, f0, lo, hiZ);
  return rep;
}

function graphs(s: DmState, op: Operating, p: DmFilter, bands: LimitBand[], worst: { f: number; filt: number } | null, rn: number, f0: number, lo: number, hiZ: number): GraphSpec[] {
  // spectrum: every harmonic up to 30 MHz (also between bands), and the limit drawn band by band
  const nMax = Math.min(Math.floor(F_MAX / s.fsw), 3000);
  const ns = Array.from({ length: nMax }, (_, i) => i + 1);
  const fs = ns.map((n) => n * s.fsw);
  const is = ns.map((n) => harmonic(op.wave, n));
  const floor = -40;
  // CISPR 32 and the flat limit are one continuous line; CISPR 25 bands are separate, each named
  const pts = (b: LimitBand) => (b.l1 === b.l2 ? [b.f1, b.f2] : logspace(b.f1, b.f2, 24));
  const lim: NonNullable<GraphSpec['series']> = s.std.startsWith('CISPR 25')
    ? bands.map((b) => ({ label: `${b.name} limit`, x: pts(b), y: pts(b).map((f) => limitAt([b], f)!), axis: 'v', color: '#8b1e1e', width: 1.6, dash: [6, 3] }))
    : [{ label: 'Limit', x: bands.flatMap(pts), y: bands.flatMap((b) => pts(b).map((f) => limitAt([b], f)!)), axis: 'v', color: '#8b1e1e', width: 1.6, dash: [6, 3] }];
  const spec: GraphSpec = {
    id: 'spectrum',
    title: 'Conducted spectrum',
    subtitle: `One LISN, levels below −40 dBµV drawn at −40 · ${s.std}${s.std === 'Flat limit' ? '' : ` ${s.det.toUpperCase()}`} · harmonics of ${fF(s.fsw, 3)}`,
    x: { label: 'Frequency', unit: 'Hz', log: true },
    y: [{ id: 'v', label: 'Level', unit: 'dBµV' }],
    series: [
      { label: 'Unfiltered', x: fs, y: fs.map((f, i) => Math.max(floor, dbuv(is[i] * lisnPerAmpBare(p, f)))), axis: 'v', color: '#9a8f7a', width: 1.2 },
      { label: 'With filter', x: fs, y: fs.map((f, i) => Math.max(floor, dbuv(is[i] * lisnPerAmp(p, f)))), axis: 'v', width: 2 },
      ...lim,
    ],
    xRange: [Math.min(s.fsw, 150e3) * 0.8, F_MAX],
    markers: worst ? [{ x: worst.f, y: worst.filt, axis: 'v', label: fDbuv(worst.filt) }] : [],
    legend: 'below',
  };
  const fz = logspace(lo, hiZ, 300);
  const zG: GraphSpec = {
    id: 'output-impedance',
    title: 'Stability check',
    subtitle: 'Filter output impedance seen by the converter vs its negative input resistance',
    x: { label: 'Frequency', unit: 'Hz', log: true },
    y: [{ id: 'z', label: '|Z|', unit: 'Ω', log: true }],
    series: [
      { label: 'Stiff supply', x: fz, y: fz.map((f) => Math.max(1e-9, abs(zOutStiff(p, f)))), axis: 'z', width: 2.2 },
      { label: 'On the LISN', x: fz, y: fz.map((f) => Math.max(1e-9, abs(zOutLisn(p, f)))), axis: 'z', color: '#4f8a8b', width: 1.4 },
    ],
    hlines: [
      { value: rn, label: `|R_N| ${fR(rn, 3)}`, axis: 'z', color: '#8b1e1e', dash: [6, 3] },
      { value: rn / 2, label: '−6 dB', axis: 'z', color: '#8b1e1e', dash: [2, 3], width: 1 },
    ],
    vlines: [...(Number.isFinite(f0) ? [{ value: f0, label: `f₀ ${fF(f0, 3)}`, color: '#9a8f7a', dash: [2, 3] }] : []), { value: s.fsw, label: `f_sw`, color: '#9a8f7a' }],
  };
  // input current over two periods
  const T = 1 / s.fsw;
  const tx: number[] = [];
  const ty: number[] = [];
  for (const per of [0, 1]) for (const [t, i] of op.wave) {
    tx.push((t + per * T) * 1e6);
    ty.push(i);
  }
  const avg = average(op.wave);
  const iG: GraphSpec = {
    id: 'input-current',
    title: 'Input current',
    subtitle: 'The converter’s input current: the noise source (its average comes from the supply)',
    x: { label: 'Time', unit: 'µs' },
    y: [{ id: 'i', label: 'Current', unit: 'A', includeZero: true }],
    series: [
      { label: 'i_in(t)', x: tx, y: ty, axis: 'i', width: 2 },
      { label: 'Average', x: [0, 2 * T * 1e6], y: [avg, avg], axis: 'i', color: '#9a8f7a', dash: [3, 3], width: 1.2 },
    ],
    legend: 'below',
  };
  return [spec, zG, iG];
}

export const def: CalcDef<DmState> = {
  id: ID,
  version: '0.1.0',
  method:
    'Exact Fourier series of the piecewise-linear converter input current (buck trapezoid, boost triangle); per-harmonic DM circuit current source ∥ C_in → L_DM + CMC leakage → C_x ∥ 2·LISN (TI AN-2162 topology), receiver level on one LISN in dBµV rms against CISPR 32 Class A/B or CISPR 25 voltage-method limits; L_DM or C_x solved numerically for a target worst-harmonic margin; Middlebrook stability from the stiff-source output impedance vs −V²/P with the Erickson & Maksimović §10.4.1 R–C damping optimum.',
  fields,
  defaults,
  solve: {
    default: 'ldm',
    analysis: 'margin',
    options: [
      { key: 'margin', label: 'Margin from the filter as entered (analysis)' },
      { key: 'ldm', label: 'L_DM for a target margin' },
      { key: 'cx', label: 'C_x for a target margin' },
    ],
  },
  compute,
  examples: [
    { id: 'default', label: '24 V → 5 V 3 A buck at 500 kHz, CISPR 32 Class B: size L_DM', state: defaults() },
    {
      id: 'an2162-ex1',
      label: 'TI AN-2162 example 1: 30 V → 3.3 V 3 A, 800 kHz, L_f 1 µH, C_f 4.7 µF',
      state: { ...defaults(), solveFor: 'margin', topo: 'buck', vin: 30, vout: 3.3, iout: 3, eff: 90, fsw: 800e3, fswUnit: 'kHz', ripple: 30, cin: 20e-6, esrIn: 0.003, ldm: 1e-6, lleak: 0, cx: 4.7e-6, damp: 'rc', cd: 150e-6, rd: null, std: 'Flat limit', flat: 40, lisn: 'ideal', margin: 6 },
    },
    {
      id: 'cispr25-auto',
      label: 'Automotive 12 V → 5 V 2 A at 400 kHz, CISPR 25 Class 5: size C_x',
      state: { ...defaults(), solveFor: 'cx', topo: 'buck', vin: 12, vout: 5, iout: 2, eff: 88, fsw: 400e3, fswUnit: 'kHz', ripple: 30, tr: 5e-9, cin: 4.7e-6, esrIn: 0.005, ldm: 2.2e-6, lleak: 0, rdc: 0.02, cx: 1e-6, eslX: 0.8e-9, damp: 'rc', cd: 47e-6, rd: null, std: 'CISPR 25 Class 5', det: 'av', lisn: 'an5', margin: 6 },
    },
    {
      id: 'boost-pfc',
      label: 'Boost 48 V → 200 V 2 A at 100 kHz with CMC leakage: analysis',
      state: { ...defaults(), solveFor: 'margin', topo: 'boost', vin: 48, vout: 200, iout: 2, eff: 95, fsw: 100e3, fswUnit: 'kHz', ripple: 40, cin: 10e-6, esrIn: 0.01, ldm: 10e-6, lleak: 15e-6, rdc: 0.05, cp: 5e-12, cx: 1e-6, eslX: 2e-9, damp: 'rc', cd: 100e-6, rd: null, std: 'CISPR 32 Class A', det: 'av', lisn: 'amn50' },
    },
    {
      id: 'unstable',
      label: 'Undamped 22 µH with 4.7 µF at 12 V, 60 W out: stability problem',
      state: { ...defaults(), solveFor: 'margin', topo: 'buck', vin: 12, vout: 5, iout: 12, eff: 90, fsw: 400e3, fswUnit: 'kHz', cin: 4.7e-6, esrIn: 0.003, ldm: 22e-6, lleak: 0, cx: 2.2e-6, damp: 'none', std: 'CISPR 32 Class B', det: 'av', lisn: 'amn50' },
    },
  ],
};
