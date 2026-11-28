/** Ferrite bead — calculator definition (inputs, solve-for, report). DOM-free. */

import type { CalcDef, CalcReport, ErrorDetailItem, GraphSpec, ResultItem } from '@/core/calc/types';
import { InputError, emptyReport, errorReport, failReport } from '@/core/calc/types';
import { invert } from '@/core/calc/solve';
import type { FieldSpec } from '@/core/form/form';
import { abs } from '@/core/math/complex';
import { si } from '@/core/units';
import { U_CAP, U_FREQ, U_IND, U_OHM, withDefault } from '@/core/unitsets';
import {
  type BeadParams,
  type Damping,
  type FilterParams,
  F_DS,
  F_LO,
  beadIL,
  filterIL,
  fitDatasheet,
  lFromBiasedZ,
  optimumDamping,
  peakGain,
  selfResonance,
  zBead,
} from './model';

export const ID = 'emc/ferrite-bead';

/**
 * Real parts. Würth values are from the WE-CBF datasheets (|Z| at 100 MHz, Z_max at f_max, R_dc max, rated
 * current I_R1 for ΔT = 20 K); the page fits L, C_p and R_ac to them. The TE part is the AN-1368 fit itself.
 * The 742792510 bias point (|Z(100 MHz)| 70 Ω → 15 Ω at 3 A) is the one AN-1368 reads off the Würth bias curve;
 * AN-1368 calls 3 A half the rating because it quotes I_R2 = 6 A (40 K rise). The presets use I_R1 (20 K rise:
 * 5 A for this part), the more conservative heating limit, for every Würth part.
 */
export interface Preset {
  model: 'datasheet' | 'circuit';
  z100: number;
  zmax: number;
  fmax: number;
  rdc: number;
  irated: number;
  l?: number;
  cp?: number;
  rac?: number;
  bias?: { mode: 'z100'; idc: number; z100b: number };
}
export const PRESETS: Record<string, Preset | null> = {
  Custom: null,
  'Würth 742792040 · 0805 · 600 Ω · 1.5 A': { model: 'datasheet', z100: 600, zmax: 700, fmax: 150e6, rdc: 0.15, irated: 1.5 },
  'Würth 742792641 · 0603 · 300 Ω · 1.5 A': { model: 'datasheet', z100: 300, zmax: 450, fmax: 250e6, rdc: 0.15, irated: 1.5 },
  'Würth 742792510 · 1812 · 70 Ω · 5 A (at 3 A bias)': { model: 'datasheet', z100: 70, zmax: 120, fmax: 1e9, rdc: 0.03, irated: 5, bias: { mode: 'z100', idc: 3, z100b: 15 } },
  'TE BMB2A1000LN2 · 0805 · 1 kΩ (AN-1368 fit)': { model: 'circuit', z100: 1000, zmax: 1082.3, fmax: 111.8e6, rdc: 0.3, irated: 0.35, l: 1.208e-6, cp: 1.678e-12, rac: 1082 },
};

export interface BeadState {
  solveFor: 'gpk' | 'rd';
  preset: string;
  model: 'datasheet' | 'circuit';
  z100: number;
  z100Unit: string;
  zmax: number;
  zmaxUnit: string;
  fmax: number;
  fmaxUnit: string;
  l: number;
  lUnit: string;
  cp: number;
  cpUnit: string;
  rac: number;
  racUnit: string;
  rdc: number;
  rdcUnit: string;
  irated: number;
  bias: 'none' | 'pct' | 'z100';
  idc: number;
  kL: number;
  z100b: number;
  z100bUnit: string;
  rs: number;
  rsUnit: string;
  rl: number;
  rlUnit: string;
  c: number;
  cUnit: string;
  esr: number;
  esrUnit: string;
  esl: number;
  eslUnit: string;
  f: number;
  fUnit: string;
  damping: Damping;
  rd: number;
  rdUnit: string;
  cd: number;
  cdUnit: string;
  /** Peak gain of the filter (dB): computed in analysis, the target when solving for R_d */
  gpk: number;
}

const P0 = 'Würth 742792040 · 0805 · 600 Ω · 1.5 A';

export const defaults = (): BeadState => {
  const s: BeadState = {
  solveFor: 'gpk',
  preset: P0,
  model: 'datasheet',
  z100: 600,
  z100Unit: 'Ω',
  zmax: 700,
  zmaxUnit: 'Ω',
  fmax: 150e6,
  fmaxUnit: 'MHz',
  l: 1e-6,
  lUnit: 'µH',
  cp: 1e-12,
  cpUnit: 'pF',
  rac: 700,
  racUnit: 'Ω',
  rdc: 0.15,
  rdcUnit: 'mΩ',
  irated: 1.5,
  bias: 'none',
  idc: 0.2,
  kL: 100,
  z100b: 300,
  z100bUnit: 'Ω',
  rs: 0.02,
  rsUnit: 'mΩ',
  rl: 100,
  rlUnit: 'Ω',
  c: 1e-6,
  cUnit: 'µF',
  esr: 0.005,
  esrUnit: 'mΩ',
  esl: 0.5e-9,
  eslUnit: 'nH',
  f: 2e6,
  fUnit: 'MHz',
  damping: 'none',
  rd: 0.6,
  rdUnit: 'Ω',
  cd: 4.7e-6,
  cdUnit: 'µF',
  gpk: 0,
  };
  syncCircuit(s);
  return s;
};

const U_FHI = withDefault(U_FREQ, 'MHz');
const isDs = (s: Record<string, any>) => s.model === 'datasheet';
/** A damping resistor exists and does something (in series with C it needs a capacitor). */
const hasRd = (s: BeadState) => s.damping !== 'none' && !(s.damping === 'esr' && !(s.c > 0));

/** The bead's equivalent circuit for a state (fitted in datasheet mode); null when the datasheet numbers cannot be fitted. */
export function beadOf(s: BeadState): BeadParams | null {
  if (s.model === 'circuit') return { l: s.l, cp: s.cp, rac: s.rac, rdc: s.rdc };
  const r = fitDatasheet(s.z100, s.zmax, s.fmax, s.rdc);
  return r.ok ? r.p : null;
}

const fields: FieldSpec[] = [
  {
    kind: 'section',
    title: 'Bead',
    note: 'R_dc in series with L ∥ R_ac ∥ C_p (AN-1368 model).',
    fields: [
      {
        kind: 'select',
        key: 'preset',
        label: 'Part',
        options: Object.keys(PRESETS),
        apply: (v, st) => {
          const p = PRESETS[v];
          if (!p) return;
          const s = st as BeadState;
          Object.assign(s, { model: p.model, z100: p.z100, zmax: p.zmax, fmax: p.fmax, rdc: p.rdc, irated: p.irated });
          if (p.l != null) Object.assign(s, { l: p.l, cp: p.cp, rac: p.rac });
          if (p.bias) Object.assign(s, { bias: p.bias.mode, idc: p.bias.idc, z100b: p.bias.z100b });
          else s.bias = 'none';
          if (p.model === 'datasheet') syncCircuit(s);
        },
        help: 'Würth WE-CBF parts: |Z| at 100 MHz, Z_max and its frequency, R_dc (max) and the 20 K-rise current from the datasheets; the page fits L, C_p and R_ac to them. TE BMB2A1000LN2: the equivalent circuit fitted in ADI AN-1368.',
      },
      {
        kind: 'select',
        key: 'model',
        label: 'Bead given as',
        options: [
          { value: 'datasheet', label: 'Datasheet |Z| points' },
          { value: 'circuit', label: 'Equivalent circuit' },
        ],
        apply: (v, st) => {
          const s = st as BeadState;
          // carry the same bead across, so the answer does not jump
          if (v === 'circuit') {
            const p = fitDatasheet(s.z100, s.zmax, s.fmax, s.rdc);
            if (p.ok) Object.assign(s, { l: p.p.l, cp: p.p.cp, rac: p.p.rac });
          } else {
            const f0 = selfResonance(s.l, s.cp);
            const p = { l: s.l, cp: s.cp, rac: s.rac, rdc: s.rdc };
            const z100 = abs(zBead(p, F_DS));
            if (Math.abs(f0 / F_DS - 1) >= 0.01 && f0 >= 1e6 && f0 <= 1e10) Object.assign(s, { z100, zmax: s.rac + s.rdc, fmax: f0 });
          }
        },
        help: 'Datasheet: |Z| at 100 MHz plus the peak Z_max and its frequency (Würth lists all three; read Z_max off the curve for other makers). Equivalent circuit: L, C_p and R_ac fitted to the measured curve as in AN-1368.',
      },
      { kind: 'number', key: 'z100', symbol: 'Z_100', label: '|Z| at 100 MHz', units: U_OHM, unitKey: 'z100Unit', min: 0.1, max: 1e5, visible: isDs, help: 'The impedance every bead datasheet quotes (typically ±25 %).' },
      { kind: 'number', key: 'zmax', symbol: 'Z_max', label: 'Peak |Z|', units: U_OHM, unitKey: 'zmaxUnit', min: 0.1, max: 1e5, visible: isDs, help: 'Height of the impedance peak on the datasheet curve (Würth: “Maximum impedance”). At the peak the bead is purely resistive.' },
      { kind: 'number', key: 'fmax', symbol: 'f_max', label: 'Peak frequency', units: U_FHI, unitKey: 'fmaxUnit', min: 1e6, max: 1e10, visible: isDs, help: 'Frequency of the impedance peak: the bead’s self-resonance. It must differ from 100 MHz, or |Z| at 100 MHz carries no information about L.' },
      { kind: 'number', key: 'l', symbol: 'L', label: 'Inductance', units: withDefault(U_IND, 'µH'), unitKey: 'lUnit', min: 1e-10, max: 1e-3, visible: (s) => !isDs(s), help: 'From the inductive region of the measured curve: L = X/(2πf) well below the peak.' },
      { kind: 'number', key: 'cp', symbol: 'C_p', label: 'Parallel C', units: U_CAP, unitKey: 'cpUnit', min: 1e-15, max: 1e-9, visible: (s) => !isDs(s), help: 'From the capacitive region above the peak: C_p = 1/(2πf|X|).' },
      { kind: 'number', key: 'rac', symbol: 'R_ac', label: 'Loss resistance', units: U_OHM, unitKey: 'racUnit', min: 0.1, max: 1e6, visible: (s) => !isDs(s), help: 'Core loss: the peak impedance minus R_dc.' },
      { kind: 'number', key: 'rdc', symbol: 'R_dc', label: 'DC resistance', units: withDefault(U_OHM, 'mΩ'), unitKey: 'rdcUnit', min: 0, max: 100, help: 'Datasheet maximum DC resistance.' },
      { kind: 'number', key: 'irated', symbol: 'I_R', label: 'Rated current', unit: 'A', min: 1e-3, max: 100, help: 'Datasheet rated current (Würth I_R1: 20 K self-heating). It is a heating limit: the impedance has already collapsed well before it.' },
    ],
  },
  {
    kind: 'section',
    title: 'DC bias',
    note: 'DC current lowers L; take the derating from the datasheet bias curve.',
    fields: [
      { kind: 'number', key: 'idc', symbol: 'I_dc', label: 'DC current', unit: 'A', min: 0, max: 100, help: 'DC load current through the bead.' },
      {
        kind: 'select',
        key: 'bias',
        label: 'Derating given as',
        options: [
          { value: 'none', label: 'None (zero-bias curve)' },
          { value: 'pct', label: 'L at I_dc, % of L(0)' },
          { value: 'z100', label: '|Z| at 100 MHz at I_dc' },
        ],
        apply: (v, st) => {
          // keep the biased |Z| reachable for the bead now entered (below its zero-bias |Z| at 100 MHz)
          if (v !== 'z100') return;
          const b = beadOf(st as BeadState);
          if (!b) return;
          const z = abs(zBead(b, F_DS));
          if (!(st.z100b < z && st.z100b > b.rdc)) st.z100b = +(z / 2).toPrecision(2);
        },
        help: 'Bead datasheets show |Z| or L against DC current. AN-1368 measured two power beads losing up to 90 % of their inductance at half the rated current.',
      },
      { kind: 'number', key: 'kL', symbol: 'L/L_0', label: 'L at I_dc', suffix: '%', min: 0.1, max: 100, visible: (s) => s.bias === 'pct', limitNote: 'The inductance under DC bias is a share of the zero-bias value, between a fraction of a percent and 100 %: bias only ever lowers the permeability.', help: 'Inductance at the DC current as a percentage of the zero-bias inductance, read from the datasheet bias curve.' },
      { kind: 'number', key: 'z100b', symbol: 'Z_100,dc', label: '|Z| 100 MHz at I_dc', units: U_OHM, unitKey: 'z100bUnit', min: 0.01, max: 1e5, visible: (s) => s.bias === 'z100', help: '|Z| at 100 MHz with the DC current flowing, from the datasheet “impedance vs DC current” curve. The page keeps R_ac and C_p and lowers L to match it.' },
    ],
  },
  {
    kind: 'section',
    title: 'Circuit',
    note: 'Source R_s → bead → decoupling C ∥ load R_L.',
    fields: [
      { kind: 'number', key: 'rs', symbol: 'R_s', label: 'Source resistance', units: withDefault(U_OHM, 'mΩ'), unitKey: 'rsUnit', min: 1e-4, max: 1e4, help: 'Output resistance of what drives the bead: a regulator output is a few to tens of mΩ; 50 Ω for an RF test.' },
      { kind: 'number', key: 'rl', symbol: 'R_L', label: 'Load resistance', units: U_OHM, unitKey: 'rlUnit', min: 1e-3, max: 1e7, help: 'Load as a resistance: rail voltage ÷ load current. Light loads (high R_L) damp the resonance least.' },
      { kind: 'number', key: 'c', symbol: 'C', label: 'Decoupling C', units: U_CAP, unitKey: 'cUnit', min: 0, max: 0.1, help: 'Capacitor after the bead (on the load side). 0 = none: the bead alone.' },
      { kind: 'number', key: 'esr', symbol: 'ESR', label: 'Capacitor ESR', units: withDefault(U_OHM, 'mΩ'), unitKey: 'esrUnit', min: 0, max: 100, visible: (s) => s.c > 0, help: 'MLCCs: a few mΩ. Tantalum and electrolytics: 0.1–2 Ω, which damps the resonance by itself.' },
      { kind: 'number', key: 'esl', symbol: 'ESL', label: 'Capacitor ESL', units: withDefault(U_IND, 'nH'), unitKey: 'eslUnit', min: 0, max: 1e-6, visible: (s) => s.c > 0, help: 'Mounted inductance of the capacitor: about 0.5–1 nH for 0402–0805 MLCCs with short vias.' },
      { kind: 'number', key: 'f', symbol: 'f', label: 'Frequency of interest', units: U_FHI, unitKey: 'fUnit', min: 1, max: 1e10, help: 'Spot frequency for the impedance and insertion loss: a switching frequency, a clock, 100 MHz.' },
    ],
  },
  {
    kind: 'section',
    title: 'Damping',
    note: 'Bead + C resonate; damping limits the peak. Click ◎ to solve.',
    fields: [
      {
        kind: 'select',
        key: 'damping',
        label: 'Damping',
        options: [
          { value: 'none', label: 'None' },
          { value: 'rc', label: 'R_d + C_d across the load' },
          { value: 'par', label: 'R_d across the bead' },
          { value: 'esr', label: 'R_d in series with C' },
        ],
        apply: (v, st) => {
          if (!hasRd({ ...st, damping: v } as BeadState)) st.solveFor = 'gpk';
        },
        help: 'AN-1368’s three options. R_d + C_d across the load (C_d several times C) damps without spoiling the high-frequency filtering; a resistor across the bead also lowers its high-frequency impedance; a resistor in series with C weakens the bypass.',
      },
      { kind: 'number', key: 'rd', symbol: 'R_d', label: 'Damping resistor', units: U_OHM, unitKey: 'rdUnit', solvable: true, min: 1e-3, max: 1e5, visible: (s) => hasRd(s as BeadState), onUnsolve: (_s, root) => (root.solveFor = 'gpk'), help: 'Solve (◎) for the resistor that holds the peak gain to the target below.' },
      { kind: 'number', key: 'cd', symbol: 'C_d', label: 'Damping C', units: U_CAP, unitKey: 'cdUnit', min: 1e-12, max: 0.1, visible: (s) => s.damping === 'rc', help: 'Blocking capacitor in series with R_d. It must be much larger than C (n = C_d/C of 4 or more), so R_d is what the resonance sees.' },
      { kind: 'number', key: 'gpk', symbol: 'G_pk', label: 'Peak gain', suffix: 'dB', solvable: true, min: -200, max: 200, help: 'Highest gain of the filter over frequency, relative to the source wired straight to the load (> 0 dB means the filter amplifies noise there). Calculated in analysis; the target when solving for R_d.' },
    ],
  },
];

/** Keep the circuit fields equal to the datasheet fit (so a switch to "Equivalent circuit" shows the same bead). */
function syncCircuit(s: BeadState): void {
  const p = fitDatasheet(s.z100, s.zmax, s.fmax, s.rdc);
  if (p.ok) Object.assign(s, { l: p.p.l, cp: p.p.cp, rac: p.p.rac });
}

const fZ = (z: number, d = 4) => si(z, 'Ω', d);
const fF = (f: number, d = 4) => si(f, 'Hz', d);
const fDb = (d: number) => `${Math.abs(d) < 0.005 ? '0.00' : d.toFixed(2)} dB`;
const sgnDb = (d: number) => `${d > 0.005 ? '+' : ''}${fDb(d)}`;

function finite(name: string, v: unknown): number {
  if (typeof v !== 'number' || !Number.isFinite(v)) throw new InputError(`${name} is not a number.`, [`${name} needs a finite number, such as 600, 0.15 or 100M.`]);
  return v;
}

export function compute(st: BeadState): CalcReport {
  try {
    return run(st);
  } catch (e) {
    return { ...errorReport(ID, e), solveFor: st.solveFor };
  }
}

const MODEL_EQ = { eq: 'Z = R_dc + 1 / (1/R_ac + 1/(jωL) + jωC_p)' };

function run(st: BeadState): CalcReport {
  const s: BeadState = { ...st };
  const k = s.solveFor === 'rd' && hasRd(s) ? 'rd' : 'gpk';
  const fail = (msg: string, detail: ErrorDetailItem[]) => failReport(ID, msg, detail, { solveFor: k });
  const pos = (name: string, v: unknown, why: string) => {
    if (!(finite(name, v) > 0)) throw new InputError(`${name} must be more than 0.`, [why]);
  };
  const nonneg = (name: string, v: unknown, why: string) => {
    if (!(finite(name, v) >= 0)) throw new InputError(`${name} cannot be negative.`, [why]);
  };
  nonneg('DC resistance', s.rdc, 'The DC resistance is the copper resistance of the bead, from its datasheet (tens to hundreds of mΩ). It is 0 or more.');
  pos('Rated current', s.irated, 'The rated current is the datasheet DC current limit, used to check the operating current against it.');
  if (s.model === 'datasheet') {
    pos('Impedance at 100 MHz', s.z100, 'The impedance at 100 MHz is the headline datasheet number of every bead, typically 30 Ω to 2 kΩ.');
    pos('Peak impedance', s.zmax, 'The peak impedance is the top of the datasheet |Z| curve, where the bead is purely resistive.');
    pos('Peak frequency', s.fmax, 'The peak frequency is where the datasheet |Z| curve tops out: the bead’s self-resonance, usually 100 MHz–1 GHz.');
  } else {
    pos('Inductance', s.l, 'The inductance is what gives the bead its impedance below the peak: X = 2πfL. Typical beads are 0.1–5 µH.');
    pos('Parallel capacitance', s.cp, 'The parallel capacitance sets where the bead turns capacitive above its peak: typically 0.1–3 pF.');
    pos('Loss resistance', s.rac, 'The loss resistance is the bead’s core loss, equal to the peak impedance minus R_dc: tens of ohms to a few kΩ.');
  }
  nonneg('DC current', s.idc, 'The DC current is the load current through the bead, 0 A or more.');
  pos('Source resistance', s.rs, 'Every source has some output resistance: a regulator a few mΩ, a signal generator 50 Ω. With exactly 0 Ω the insertion loss reference is undefined.');
  pos('Load resistance', s.rl, 'The load is modelled as a resistance: rail voltage ÷ load current. Use a large value (kΩ) for a light load.');
  nonneg('Decoupling capacitance', s.c, 'The decoupling capacitance is the capacitor after the bead, 0 or more (0 = none).');
  nonneg('Capacitor ESR', s.esr, 'The ESR is the capacitor’s series resistance from its datasheet, 0 or more.');
  nonneg('Capacitor ESL', s.esl, 'The ESL is the capacitor’s mounted series inductance, 0 or more.');
  pos('Frequency', s.f, 'The impedance and insertion loss are worked out at this frequency; at 0 Hz the bead is just its DC resistance.');
  if (s.damping !== 'none' && k !== 'rd') pos('Damping resistor', s.rd, 'The damping resistor absorbs the resonance energy; with 0 Ω it would not damp anything (or, across the bead, short it out). Choose “None” to leave it out.');
  if (s.damping === 'rc') pos('Damping capacitance', s.cd, 'The damping capacitor blocks DC through the damping resistor and must be several times the decoupling capacitor.');

  // ── the bead
  let bead: BeadParams;
  if (s.model === 'datasheet') {
    const r = fitDatasheet(s.z100, s.zmax, s.fmax, s.rdc);
    if (!r.ok) {
      if (r.why === 'rdc')
        return fail(`The peak impedance (${fZ(s.zmax)}) must be more than the DC resistance (${fZ(s.rdc)}).`, [
          'At its peak the bead is its DC resistance plus the core loss resistance, so the peak is always above R_dc:',
          { eq: 'Z_max = R_dc + R_ac' },
          'Check both values on the datasheet: R_dc is usually tens to hundreds of mΩ, the peak tens of ohms to kΩ.',
        ]);
      if (r.why === 'f100')
        return fail(`The peak frequency (${fF(s.fmax)}) is too close to 100 MHz to fit the inductance.`, [
          'At its peak the bead is purely resistive, so a peak at 100 MHz makes |Z| at 100 MHz equal the peak, whatever the inductance is. The two numbers then cannot tell L from C_p.',
          'To fix it, read a second point off the datasheet curve and enter the bead as an equivalent circuit: L from the inductive region (L = X/2πf well below the peak) and C_p from the capacitive region above it.',
        ]);
      return fail(`The impedance at 100 MHz (${fZ(s.z100)}) must lie between the DC resistance (${fZ(s.rdc)}) and the peak impedance (${fZ(s.zmax)}).`, [
        'The datasheet peak is the highest impedance the bead reaches, and well away from the peak the impedance falls towards R_dc. So |Z| at 100 MHz is always below the peak:',
        MODEL_EQ,
        'Check the three numbers against the datasheet curve: if 100 MHz is right at the peak, enter a slightly larger peak value.',
      ]);
    }
    bead = r.p;
  } else bead = { l: s.l, cp: s.cp, rac: s.rac, rdc: s.rdc };
  const f0 = selfResonance(bead.l, bead.cp);
  const z100model = abs(zBead(bead, F_DS));

  // ── DC bias
  let kL = 1;
  if (s.bias === 'pct') {
    pos('Inductance at the DC current', s.kL, 'The inductance under bias is a percentage of the zero-bias value read from the datasheet curve, more than 0 %.');
    if (s.kL > 100) return fail(`The inductance at the DC current (${s.kL} %) cannot be more than 100 % of the zero-bias value.`, ['DC current only lowers the ferrite’s permeability, so the inductance under bias is at most the zero-bias value. Enter the percentage read from the datasheet bias curve (100 % for no change).']);
    kL = s.kL / 100;
  } else if (s.bias === 'z100') {
    pos('Impedance at 100 MHz under bias', s.z100b, 'The impedance under bias is read from the datasheet impedance-vs-DC-current curve.');
    const lb = lFromBiasedZ(bead, s.z100b);
    if (lb == null || !(lb <= bead.l * (1 + 1e-9)))
      return fail(`The impedance at 100 MHz under bias (${fZ(s.z100b)}) must be below the zero-bias value (${fZ(z100model)}) and above the DC resistance (${fZ(bead.rdc)}).`, [
        'DC current lowers the bead’s inductance, which only lowers its impedance at 100 MHz (the bead resonates higher and looks more like a small inductor). It can fall towards R_dc but never rise above the zero-bias impedance.',
        'Check the value on the datasheet curve “impedance vs DC current” at your current, or choose a different derating input.',
      ]);
    kL = lb / bead.l;
  }
  const lEff = bead.l * kL;
  const f0b = selfResonance(lEff, bead.cp);

  const fp = (rd: number): FilterParams => ({ bead, kL, rs: s.rs, rl: s.rl, c: s.c, esr: s.esr, esl: s.esl, damping: s.damping, rd, cd: s.cd });
  const resLC = s.c > 0 ? selfResonance(lEff, s.c) : NaN;
  // the bead–capacitor resonance lies below the bead's own self-resonance: the peak is searched up to it
  const fTop = Math.min(1e10, f0b);
  const damp = s.c > 0 ? optimumDamping(lEff, s.c, s.damping === 'rc' ? s.cd / s.c : 4) : null;

  // ── solve for R_d: the peak gain falls and rises again around a minimum (rc), or changes monotonically (par, esr)
  if (k === 'rd') {
    finite('Peak gain', s.gpk);
    const g = (rd: number) => peakGain(fp(rd), fTop).g;
    const RLO = 1e-3;
    const RHI = 1e5;
    const inv = invert(g, s.gpk, { lo: RLO, hi: RHI, samples: 90, rtol: 1e-10 });
    if (!inv.ok) {
      // the undamped filter (no damping network at all) and the low-frequency gain, below which no peak can go
      const und0 = peakGain({ ...fp(1), damping: 'none' }, fTop).g;
      const gLf = -filterIL({ ...fp(1), damping: 'none' }, F_LO);
      let best = { r: RLO, g: Infinity };
      for (let i = 0; i <= 90; i++) {
        const r = RLO * (RHI / RLO) ** (i / 90);
        const v = g(r);
        if (v < best.g) best = { r, g: v };
      }
      if (s.gpk >= und0)
        return fail(`Even without damping the peak gain (${sgnDb(und0)}) is already below the target (${sgnDb(s.gpk)}): no damping resistor is needed.`, [
          'The damping resistor only ever lowers the resonance peak. This filter peaks less than the target with no damping at all, so any resistor works and none is needed.',
          'To find the resistor for a stricter peak, lower the target; or choose “None” under damping.',
        ]);
      if (s.gpk < gLf + 1e-6)
        return fail(`No damping can bring the peak gain below the low-frequency gain (${sgnDb(gLf)}), so the target (${sgnDb(s.gpk)}) is out of reach.`, [
          'At low frequency the bead is just its DC resistance and the capacitor is open, so the filter passes the signal almost unchanged: the gain there is about 0 dB. The peak gain is the highest gain over frequency, so it can never be lower than that.',
          'Damping can only flatten the resonance down towards that level. Set a target of 0 dB or more (1–2 dB is a common choice).',
        ]);
      return fail(`This damping network cannot hold the peak gain to ${sgnDb(s.gpk)}: the lowest it reaches is ${sgnDb(best.g)} (with about ${fZ(best.r, 3)}).`, [
        'The bead’s inductance and the decoupling capacitor form a resonant LC filter. A damping resistor absorbs the energy at resonance, but each network has a best value and a lowest peak it can reach.',
        s.damping === 'rc'
          ? `With an R_d–C_d branch the lowest peak is set by the ratio n = C_d / C (now ${(s.cd / s.c).toPrecision(3)}). Erickson & Maksimović’s optimum for n gives R_d ≈ ${fZ(damp!.rOpt, 3)}. To fix it, raise C_d (n = 4 to 10 is common) or accept a higher peak.`
          : 'To fix it, try the R_d + C_d branch across the load with C_d several times C (it keeps the high-frequency filtering), or accept a higher peak.',
      ]);
    }
    // the root nearest (in log) to the textbook optimum (R_opt for rc, R₀ = √(L/C) otherwise)
    const ref = damp ? (s.damping === 'rc' ? damp.rOpt : damp.r0) : 1;
    s.rd = inv.roots.reduce((a, b) => (Math.abs(Math.log(b / ref)) < Math.abs(Math.log(a / ref)) ? b : a));
  }

  const P = fp(s.rd);
  const pk = peakGain(P, fTop);
  if (k === 'gpk') s.gpk = pk.g;
  const und = s.damping !== 'none' ? peakGain({ ...P, damping: 'none' }, fTop) : pk;
  // above the bead's self-resonance its C_p can resonate with the capacitor's ESL: reported, not used
  const pkHi = s.c > 0 && s.esl > 0 && f0b < 1e10 ? peakGain(P, 1e10, f0b, 80) : null;
  const zf = zBead(bead, s.f, kL);
  const ilBead = beadIL(bead, kL, s.rs, s.rl, s.f);
  const ilF = filterIL(P, s.f);
  const vdrop = s.idc * bead.rdc;
  const pdc = s.idc * s.idc * bead.rdc;

  const rep: CalcReport = { ...emptyReport(ID), solveFor: k };
  const item = (key: string, label: string, value: number | null, unit: string, display: string, extra: Partial<ResultItem> = {}): ResultItem => ({ key, label, value, unit, display, ...extra });
  const peaking = s.c > 0 && pk.g > 0.05;
  const res: ResultItem[] = [];
  if (k === 'rd') res.push(item('rd', 'Damping resistor', s.rd, 'Ω', fZ(s.rd), { symbol: 'R_d', primary: true, solved: true, note: `peak ${sgnDb(s.gpk)} at ${fF(pk.f, 3)}` }));
  res.push(
    item('gpk', 'Peak gain', s.gpk, 'dB', sgnDb(s.gpk), {
      symbol: 'G_pk',
      primary: true,
      solved: k === 'gpk',
      tone: s.gpk > 6 ? 'fail' : s.gpk > 2 ? 'warn' : '',
      note: k === 'rd' ? 'target' : peaking ? `at ${fF(pk.f, 3)}${s.damping !== 'none' ? ` · undamped ${sgnDb(und.g)}` : ''}` : 'no resonance peaking',
    }),
    item('ilF', `Filter insertion loss at ${fF(s.f, 3)}`, ilF, 'dB', fDb(ilF), { symbol: 'IL', primary: true, tone: ilF < 0 ? 'warn' : '', note: s.c > 0 ? 'bead + C vs no filter' : 'bead alone' }),
    item('zf', `Bead |Z| at ${fF(s.f, 3)}`, abs(zf), 'Ω', fZ(abs(zf)), { symbol: '|Z|', primary: true, note: `R ${fZ(zf.re, 3)} · X ${fZ(zf.im, 3)}${kL < 1 ? ' · under bias' : ''}` }),
  );
  if (s.c > 0) res.push(item('fres', 'Bead–C resonance', resLC, 'Hz', fF(resLC), { symbol: 'f_LC', primary: true, note: `√(L·C), L ${si(lEff, 'H', 3)}` }));

  const gB = 'Bead model';
  res.push(
    item('l', 'Inductance (zero bias)', bead.l, 'H', si(bead.l, 'H', 4), { symbol: 'L', group: gB, note: s.model === 'datasheet' ? 'fitted' : undefined }),
    item('cp', 'Parallel capacitance', bead.cp, 'F', si(bead.cp, 'F', 4), { symbol: 'C_p', group: gB, note: s.model === 'datasheet' ? 'fitted' : undefined }),
    item('rac', 'Loss resistance', bead.rac, 'Ω', fZ(bead.rac), { symbol: 'R_ac', group: gB, note: s.model === 'datasheet' ? 'Z_max − R_dc' : undefined }),
    item('f0', 'Self-resonance (zero bias)', f0, 'Hz', fF(f0), { symbol: 'f_0', group: gB, note: 'impedance peak' }),
    item('z100m', '|Z| at 100 MHz (model)', z100model, 'Ω', fZ(z100model), { symbol: 'Z_100', group: gB }),
    item('ilBead', `Bead-alone IL at ${fF(s.f, 3)}`, ilBead, 'dB', fDb(ilBead), { symbol: 'IL_bead', group: gB, note: `${fZ(s.rs, 3)} → ${fZ(s.rl, 3)}` }),
  );
  const gD = 'DC bias';
  const over = s.idc > s.irated;
  res.push(
    item('lEff', 'Inductance at I_dc', lEff, 'H', si(lEff, 'H', 4), { symbol: 'L_dc', group: gD, note: kL < 1 ? `${(kL * 100).toPrecision(3)} % of L(0)` : 'no derating entered' }),
    item('f0b', 'Self-resonance at I_dc', f0b, 'Hz', fF(f0b), { symbol: 'f_0,dc', group: gD }),
    item('iRatio', 'DC current / rated', s.idc / s.irated, '', `${((s.idc / s.irated) * 100).toFixed(1)} %`, { symbol: 'I_dc/I_R', group: gD, tone: over ? 'fail' : s.idc > 0.2 * s.irated ? 'warn' : '' }),
    item('vdrop', 'DC voltage drop', vdrop, 'V', si(vdrop, 'V', 3), { symbol: 'ΔV', group: gD, note: 'I_dc · R_dc (max)' }),
    item('pdc', 'DC power in bead', pdc, 'W', si(pdc, 'W', 3), { symbol: 'P', group: gD }),
  );
  if (s.c > 0 && damp) {
    const gR = 'Resonance and damping';
    const n = s.damping === 'rc' ? s.cd / s.c : 4;
    res.push(
      item('r0', 'Characteristic impedance', damp.r0, 'Ω', fZ(damp.r0, 3), { symbol: 'R_0', group: gR, note: '√(L/C)' }),
      item('fpk', 'Peak gain frequency', pk.f, 'Hz', fF(pk.f), { symbol: 'f_pk', group: gR }),
      ...(s.damping !== 'none' ? [item('gUnd', 'Peak without damping', und.g, 'dB', sgnDb(und.g), { symbol: 'G_pk,0', group: gR })] : []),
      item('rOpt', s.damping === 'rc' ? 'Optimum R_d for this C_d' : 'Optimum R_d (with C_d = 4C)', damp.rOpt, 'Ω', fZ(damp.rOpt, 3), { symbol: 'R_d,opt', group: gR, note: `n = ${+n.toPrecision(3)} (Erickson & Maksimović)` }),
      ...(s.damping !== 'rc' ? [item('cdRec', 'Damping C (n = 4)', 4 * s.c, 'F', si(4 * s.c, 'F', 3), { symbol: 'C_d', group: gR })] : []),
    );
  }
  rep.results = res;

  // ── warnings and notes
  const W = rep.warnings;
  if (over) W.push(`The DC current (${si(s.idc, 'A', 3)}) exceeds the bead’s rated current (${si(s.irated, 'A', 3)}): it overheats. Use a bead with a higher rating.`);
  else if (s.idc > 0.2 * s.irated && kL === 1)
    W.push(`The DC current is ${((s.idc / s.irated) * 100).toFixed(0)} % of the rating, but no bias derating is entered: the real inductance may be far lower (AN-1368 measured up to 90 % less at half the rating). Enter the derating from the datasheet bias curve, or keep below about 20 % of the rated current.`);
  if (peaking && s.gpk > 2 && k === 'gpk')
    W.push(`The bead and the ${si(s.c, 'F', 3)} capacitor resonate at ${fF(pk.f, 3)} with ${sgnDb(pk.g)} of gain: noise there is amplified, not filtered. ${s.damping === 'none' ? `Add damping, e.g. R_d ≈ ${fZ(damp!.rOpt, 3)} in series with C_d ≈ ${si(4 * s.c, 'F', 3)} across the load.` : 'Adjust the damping (click ◎ on R_d to solve for a target peak).'}`);
  if (pkHi && pkHi.g > 3) rep.notes.push(`Above the bead’s self-resonance its parallel capacitance resonates with the capacitor’s ESL (${sgnDb(pkHi.g)} at ${fF(pkHi.f, 3)}). That GHz peak depends on layout parasitics the lumped model does not hold, so it is not counted as the peak gain.`);
  if (s.f > f0b) rep.notes.push(`At ${fF(s.f, 3)} the bead is above its self-resonance (${fF(f0b, 3)}): its parallel capacitance dominates and |Z| falls with frequency.`);
  if (s.damping === 'rc' && s.cd < 2 * s.c && s.c > 0) W.push(`The damping capacitor (${si(s.cd, 'F', 3)}) is not much larger than the decoupling capacitor (${si(s.c, 'F', 3)}): the resonance just moves down. Use C_d of 4 × C or more.`);
  if (s.damping === 'par' && s.c > 0) rep.notes.push(`A resistor across the bead also lowers its high-frequency impedance: at ${fF(s.f, 3)} the combination gives ${fDb(ilF)} instead of ${fDb(filterIL({ ...P, damping: 'none' }, s.f))} undamped.`);
  if (s.model === 'datasheet') rep.notes.push('L, C_p and R_ac are fitted to |Z| at 100 MHz and the peak: the model matches the datasheet exactly there and is a smooth single-resonance curve elsewhere.');
  rep.notes.push(
    'One-resonance model: real ferrite permeability changes with frequency, so expect the model to differ from the measured curve by tens of percent far from the peak; datasheet |Z| tolerance is typically ±25 %.',
    kL < 1 ? 'DC bias lowers L only; R_ac and C_p are kept at their zero-bias values.' : 'Impedance at zero DC bias: enter a derating from the datasheet bias curve for real load currents.',
  );
  rep.summary = `${s.preset !== 'Custom' ? s.preset.split(' · ')[0] + ' · ' : ''}L ${si(lEff, 'H', 3)}${kL < 1 ? ' at bias' : ''} · f₀ ${fF(f0b, 3)}${s.c > 0 ? ` · with ${si(s.c, 'F', 3)}: ${pk.g > 0.05 ? `peak ${sgnDb(pk.g)} at ${fF(pk.f, 3)}` : 'no peaking'}` : ''} · IL ${fDb(ilF)} at ${fF(s.f, 3)}`;
  rep.details = { bead, kL, lEff, f0, f0b, peak: pk, undamped: und, resLC, damp };
  rep.graphs = graphs(s, bead, kL, P, pk);
  return rep;
}

function logspace(a: number, b: number, n: number): number[] {
  return Array.from({ length: n }, (_, i) => a * (b / a) ** (i / (n - 1)));
}

function graphs(s: BeadState, bead: BeadParams, kL: number, P: FilterParams, pk: { g: number; f: number }): GraphSpec[] {
  const f0 = selfResonance(bead.l * kL, bead.cp);
  const zfs = logspace(1e6, 1e10, 241);
  const zs = zfs.map((f) => zBead(bead, f, kL));
  const z0 = zfs.map((f) => abs(zBead(bead, f)));
  const g1: GraphSpec = {
    id: 'impedance',
    title: 'Bead impedance',
    subtitle: kL < 1 ? `at I_dc = ${si(s.idc, 'A', 3)} (dashed: zero bias)` : 'zero DC bias',
    x: { label: 'Frequency', unit: 'Hz', log: true },
    y: [{ id: 'z', label: 'Impedance', unit: 'Ω', log: true }],
    series: [
      { label: '|Z|', x: zfs, y: zs.map((z) => Math.max(abs(z), 1e-6)), axis: 'z', width: 2.2 },
      { label: 'R', x: zfs, y: zs.map((z) => Math.max(z.re, 1e-6)), axis: 'z', color: '#c47b17', width: 1.5 },
      { label: '|X|', x: zfs, y: zs.map((z) => Math.max(Math.abs(z.im), 1e-6)), axis: 'z', color: '#4f8a8b', width: 1.5, dash: [5, 3] },
      ...(kL < 1 ? [{ label: '|Z| zero bias', x: zfs, y: z0, axis: 'z', color: '#9a8f7a', width: 1.4, dash: [3, 3] }] : []),
    ],
    vlines: [{ value: F_DS, label: '100 MHz', color: '#9a8f7a', dash: [2, 3] }, ...(s.f >= 1e6 && s.f <= 1e10 && Math.abs(s.f / F_DS - 1) > 0.02 ? [{ value: s.f, label: `f = ${fF(s.f, 3)}` }] : [])],
    markers: [{ x: f0, y: abs(zBead(bead, f0, kL)), axis: 'z', label: `f₀ ${fF(f0, 3)}` }],
  };
  const lo = Math.max(1e3, Math.min(s.f, pk.f, f0) / 100);
  const fs = [...logspace(lo, 1e10, 300), s.f, pk.f].filter((f) => f >= lo && f <= 1e10).sort((a, b) => a - b);
  const g2: GraphSpec = {
    id: 'insertion-loss',
    title: 'Insertion loss',
    subtitle: `${fZ(s.rs, 3)} source → ${fZ(s.rl, 3)} load${s.c > 0 ? ` · C ${si(s.c, 'F', 3)}` : ''}`,
    x: { label: 'Frequency', unit: 'Hz', log: true },
    y: [{ id: 'il', label: 'Insertion loss', unit: 'dB', includeZero: true }],
    series: [
      ...(s.c > 0 || s.damping === 'par' ? [{ label: s.damping !== 'none' ? 'Bead + C, damped' : 'Bead + C', x: fs, y: fs.map((f) => filterIL(P, f)), axis: 'il', width: 2.2 }] : []),
      ...(s.damping !== 'none' && s.c > 0 ? [{ label: 'Bead + C, undamped', x: fs, y: fs.map((f) => filterIL({ ...P, damping: 'none' }, f)), axis: 'il', color: '#8b1e1e', width: 1.3, dash: [4, 3] }] : []),
      { label: 'Bead alone', x: fs, y: fs.map((f) => beadIL(bead, kL, s.rs, s.rl, f)), axis: 'il', color: '#c47b17', width: 1.5 },
    ],
    vlines: [{ value: s.f, label: `f = ${fF(s.f, 3)}` }],
    markers: [{ x: s.f, y: filterIL(P, s.f), axis: 'il', label: fDb(filterIL(P, s.f)) }, ...(s.c > 0 && pk.g > 0.05 ? [{ x: pk.f, y: -pk.g, axis: 'il', label: `peak ${sgnDb(pk.g)}`, color: '#8b1e1e' }] : [])],
  };
  return [g2, g1];
}

export const def: CalcDef<BeadState> = {
  id: ID,
  version: '0.1.0',
  method:
    'Ferrite bead as R_dc + (R_ac ∥ L ∥ C_p) (ADI AN-1368), fitted in closed form to the datasheet |Z| at 100 MHz, peak |Z| and peak frequency; DC-bias derating of L from the datasheet bias curve; transfer of source → bead → decoupling C (ESR, ESL) ∥ load with insertion loss against a direct connection (CISPR 17 definition); peak gain by scan + golden-section search; R–C_b damping optimum from Erickson & Maksimović §10.4.1; R_d solved numerically for a target peak.',
  fields,
  defaults,
  solve: {
    default: 'gpk',
    analysis: 'gpk',
    options: [
      { key: 'gpk', label: 'Peak gain of the bead filter (analysis)' },
      { key: 'rd', label: 'Damping resistor for a target peak gain' },
    ],
  },
  compute,
  sync: (s) => {
    if (s.model === 'datasheet') syncCircuit(s);
    const p = PRESETS[s.preset];
    if (!p) return;
    const near = (a: number, b: number | undefined) => b != null && Math.abs(a - b) <= 1e-9 * Math.max(Math.abs(b), 1e-30);
    const same =
      s.model === p.model &&
      near(s.rdc, p.rdc) &&
      near(s.irated, p.irated) &&
      (p.model === 'datasheet' ? near(s.z100, p.z100) && near(s.zmax, p.zmax) && near(s.fmax, p.fmax) : near(s.l, p.l) && near(s.cp, p.cp) && near(s.rac, p.rac)) &&
      (!p.bias || (s.bias === p.bias.mode && near(s.idc, p.bias.idc) && near(s.z100b, p.bias.z100b)));
    if (!same) s.preset = 'Custom';
  },
  examples: [
    { id: 'default', label: '600 Ω bead + 1 µF on a 3.3 V rail: 2 MHz ripple, resonance peaking', state: defaults() },
    {
      id: 'damped',
      label: 'Same filter damped: solve R_d (with 4.7 µF) for a 1 dB peak',
      state: { ...defaults(), solveFor: 'rd', damping: 'rc', cd: 4.7e-6, cdUnit: 'µF', rd: 0.5, gpk: 1 },
    },
    {
      id: 'an1368',
      label: 'AN-1368 fit (BMB2A1000LN2) at 100 MHz in 50 Ω, no capacitor',
      state: { ...defaults(), preset: 'TE BMB2A1000LN2 · 0805 · 1 kΩ (AN-1368 fit)', model: 'circuit', l: 1.208e-6, lUnit: 'µH', cp: 1.678e-12, cpUnit: 'pF', rac: 1082, racUnit: 'Ω', rdc: 0.3, rdcUnit: 'mΩ', irated: 0.35, z100: 1000, zmax: 1082.3, fmax: 111.8e6, bias: 'none', idc: 0, rs: 50, rsUnit: 'Ω', rl: 50, rlUnit: 'Ω', c: 0, f: 100e6, fUnit: 'MHz', damping: 'none' },
    },
    {
      id: 'bias',
      label: 'Power bead 742792510 at 3 A: |Z| 70 → 15 Ω, 10 µF after it',
      state: { ...defaults(), preset: 'Würth 742792510 · 1812 · 70 Ω · 5 A (at 3 A bias)', model: 'datasheet', z100: 70, zmax: 120, fmax: 1e9, fmaxUnit: 'GHz', rdc: 0.03, irated: 5, bias: 'z100', idc: 3, z100b: 15, rs: 0.01, rl: 1.1, c: 10e-6, cUnit: 'µF', esr: 0.003, esl: 0.8e-9, f: 2e6, damping: 'none' },
    },
    {
      id: 'esr',
      label: '300 Ω bead into 10 µF tantalum (ESR 0.5 Ω damps it)',
      state: { ...defaults(), preset: 'Würth 742792641 · 0603 · 300 Ω · 1.5 A', model: 'datasheet', z100: 300, zmax: 450, fmax: 250e6, rdc: 0.15, irated: 1.5, bias: 'none', idc: 0.1, c: 10e-6, cUnit: 'µF', esr: 0.5, esrUnit: 'Ω', esl: 2e-9, f: 1e6, damping: 'none' },
    },
  ],
};
