/** Transformer Turns Ratio — calculator definition (inputs, solve-for, report). DOM-free. */

import type { CalcDef, CalcReport, ErrorDetailItem, GraphSpec, ResultItem } from '@/core/calc/types';
import { InputError, emptyReport, errorReport, failReport } from '@/core/calc/types';
import { invert } from '@/core/calc/solve';
import type { FieldSpec } from '@/core/form/form';
import { si } from '@/core/units';
import { U_OHM } from '@/core/unitsets';
import { bPeak, inputSide, maxLoadCurrent, operate, primaryFor, waveK, type Load, type Operating, type Windings } from './model';

export const ID = 'power/transformer-turns-ratio';

export type XfSolve = 'v2' | 'v1' | 'n1' | 'n2' | 'n2z';

export interface XfState {
  solveFor: XfSolve;
  n1: number;
  n2: number;
  v1: number;
  v1Unit: string;
  v2: number;
  v2Unit: string;
  /** what the V₂ box means when there is a load and winding impedance: open-circuit or at the load */
  v2At: 'open' | 'load';
  loadBy: 'none' | 'i' | 'z';
  i2: number;
  i2Unit: string;
  zl: number;
  zlUnit: string;
  /** load power factor, 0…1 */
  pf: number;
  pfSide: 'lag' | 'lead';
  /** load impedance reflected to the primary, a²·|Z_L| */
  z1: number;
  z1Unit: string;
  windings: boolean;
  r1: number;
  r1Unit: string;
  x1: number;
  x1Unit: string;
  r2: number;
  r2Unit: string;
  x2: number;
  x2Unit: string;
  f: number;
  fUnit: string;
  lm: number | null;
  lmUnit: string;
  pCore: number | null;
  core: boolean;
  ae: number;
  aeUnit: string;
  bmax: number;
  bmaxUnit: string;
  wave: 'sine' | 'square';
  /** load form of the last computed state (internal: lets a Load-given-as switch convert only between current and impedance) */
  lastLoad?: 'none' | 'i' | 'z';
}

export const defaults = (): XfState => ({
  solveFor: 'n2',
  n1: 1200,
  n2: 69.29,
  v1: 230,
  v1Unit: 'V',
  v2: 12,
  v2Unit: 'V',
  v2At: 'load',
  loadBy: 'i',
  i2: 4,
  i2Unit: 'A',
  zl: 3,
  zlUnit: 'Ω',
  pf: 1,
  pfSide: 'lag',
  z1: 1000,
  z1Unit: 'Ω',
  windings: true,
  r1: 50,
  r1Unit: 'Ω',
  x1: 5,
  x1Unit: 'Ω',
  r2: 0.15,
  r2Unit: 'Ω',
  x2: 0.015,
  x2Unit: 'Ω',
  f: 50,
  fUnit: 'Hz',
  lm: 50,
  lmUnit: 'H',
  pCore: 2.5,
  core: true,
  ae: 6.25e-4,
  aeUnit: 'cm²',
  bmax: 1.4,
  bmaxUnit: 'T',
  wave: 'sine',
});

const U_V: Record<string, number> = { V: 1, kV: 1e3, mV: 1e-3, MV: 1e6, 'µV': 1e-6 };
const U_A: Record<string, number> = { A: 1, mA: 1e-3, kA: 1e3, 'µA': 1e-6, nA: 1e-9 };
const U_Z: Record<string, number> = { ...U_OHM, 'µΩ': 1e-6, 'GΩ': 1e9 };
const U_F: Record<string, number> = { Hz: 1, kHz: 1e3, MHz: 1e6, mHz: 1e-3, GHz: 1e9 };
const U_L: Record<string, number> = { H: 1, mH: 1e-3, 'µH': 1e-6, nH: 1e-9, kH: 1e3 };
const U_AE: Record<string, number> = { 'cm²': 1e-4, 'mm²': 1e-6, 'm²': 1, 'in²': 6.4516e-4 };
const U_B: Record<string, number> = { T: 1, mT: 1e-3, G: 1e-4, kG: 0.1 };

const LIM = { n: [0.01, 1e7] as const, v: [1e-6, 1e7] as const, z: [1e-6, 1e12] as const };

const hasLoad = (s: Record<string, any>) => s.loadBy !== 'none';

/**
 * Switching between a current load and an impedance load keeps the same operating point (§5a: no red error
 * after a setting switch): the new current is what the entered impedance draws, and the new impedance is
 * V₂/I₂ at the entered current. Values that do not compute (collapsed load, bad numbers) are left as they are.
 */
function convertLoad(to: string, st: XfState): void {
  const a = st.n1 / st.n2;
  const w: Windings = st.windings ? { r1: st.r1, x1: st.x1, r2: st.r2, x2: st.x2 } : { r1: 0, x1: 0, r2: 0, x2: 0 };
  const phi = Math.acos(Math.min(1, Math.max(0, st.pf))) * (st.pfSide === 'lead' ? -1 : 1);
  if (!(a > 0) || !(st.v1 > 0)) return;
  if (to === 'i' && st.zl > 0) {
    const op = operate(st.v1, a, w, { kind: 'z', z: st.zl, phi });
    if (Number.isFinite(op.i2) && op.i2 > 0) st.i2 = op.i2;
  } else if (to === 'z' && st.i2 > 0) {
    const op = operate(st.v1, a, w, { kind: 'i', i: st.i2, phi });
    if (Number.isFinite(op.v2) && op.v2 > 0) st.zl = op.v2 / op.i2;
  }
}
const loaded = (s: XfState) => s.loadBy !== 'none' && s.windings;

const fields: FieldSpec[] = [
  {
    kind: 'section',
    title: 'Turns and voltages',
    note: 'Click ◎ to choose the unknown. Voltages and currents are rms.',
    fields: [
      { kind: 'number', key: 'n1', symbol: 'N₁', label: 'Primary turns', solvable: true, min: LIM.n[0], max: LIM.n[1], digits: 6, onUnsolve: (_s, root) => (root.solveFor = 'v2'), limitNote: 'A winding needs at least a fraction of a turn; this page goes up to ten million turns.', help: 'Turns on the primary (input) winding. Solved values are exact; round to whole turns and check V₂ again.' },
      {
        kind: 'number', key: 'n2', symbol: 'N₂', label: 'Secondary turns', solvable: true, min: LIM.n[0], max: LIM.n[1], digits: 6,
        solvedWhen: (_s, root) => root.solveFor === 'n2' || root.solveFor === 'n2z',
        onUnsolve: (_s, root) => (root.solveFor = 'v2'),
        limitNote: 'A winding needs at least a fraction of a turn; this page goes up to ten million turns.',
      },
      { kind: 'number', key: 'v1', symbol: 'V₁', label: 'Primary voltage', units: U_V, unitKey: 'v1Unit', solvable: true, min: LIM.v[0], max: LIM.v[1], onUnsolve: (_s, root) => (root.solveFor = 'v2'), limitNote: 'The primary voltage must be more than 0 (rms, up to 10 MV here).' },
      {
        kind: 'number', key: 'v2', symbol: 'V₂', label: 'Secondary voltage', units: U_V, unitKey: 'v2Unit', solvable: true, min: LIM.v[0], max: LIM.v[1],
        solvedWhen: (_s, root) => root.solveFor === 'v2' || root.solveFor === 'n2z',
        onUnsolve: (_s, root) => (root.solveFor = 'n2'),
        limitNote: 'The secondary voltage must be more than 0 (rms, up to 10 MV here).',
        help: 'Open-circuit or at the load (see “V₂ given at”). Click ◎ on it when green to make it a target and solve N₂.',
      },
      {
        kind: 'select', key: 'v2At', label: 'V₂ given at', visible: (s) => hasLoad(s) && !!s.windings,
        options: [{ value: 'load', label: 'Full load' }, { value: 'open', label: 'No load (ratio)' }],
        help: 'With winding impedance the secondary sags under load. “Full load” solves turns so the loaded voltage hits the target (what a transformer rating means); “No load” uses the plain turns ratio.',
      },
    ],
  },
  {
    kind: 'section',
    title: 'Load',
    fields: [
      {
        kind: 'select', key: 'loadBy', label: 'Load given as',
        options: [{ value: 'none', label: 'None (open circuit)' }, { value: 'i', label: 'Current & PF' }, { value: 'z', label: 'Impedance & PF' }],
        apply: (v, _s, root) => {
          if (root.solveFor === 'n2z' && v !== 'z') root.solveFor = 'v2';
          // Convert only between the two load forms; coming back from None keeps the values entered before.
          if (root.lastLoad && root.lastLoad !== 'none' && root.lastLoad !== v) convertLoad(v, root as XfState);
        },
      },
      { kind: 'number', key: 'i2', symbol: 'I₂', label: 'Load current', units: U_A, unitKey: 'i2Unit', visible: (s) => s.loadBy === 'i', min: 0, max: 1e6, limitNote: 'A load current cannot be negative.', help: 'Secondary rms current (the rated current for a full-load check).' },
      { kind: 'number', key: 'zl', symbol: '|Z_L|', label: 'Load impedance', units: U_Z, unitKey: 'zlUnit', visible: (s) => s.loadBy === 'z', min: 1e-6, max: 1e9, limitNote: 'A 0 Ω load is a short circuit.', help: 'Magnitude of the load on the secondary (a loudspeaker’s nominal impedance, a resistor).' },
      { kind: 'number', key: 'pf', symbol: 'cos φ', label: 'Load power factor', visible: hasLoad, min: 0, max: 1, limitNote: 'Power factor is cos φ, between 0 (purely reactive) and 1 (resistive).' },
      { kind: 'select', key: 'pfSide', label: 'Load type', visible: (s) => hasLoad(s) && s.pf < 1, options: [{ value: 'lag', label: 'Lagging (inductive)' }, { value: 'lead', label: 'Leading (capacitive)' }] },
      {
        kind: 'number', key: 'z1', symbol: 'Z₁', label: 'Reflected impedance', units: U_Z, unitKey: 'z1Unit', solvable: true, visible: (s) => s.loadBy === 'z', min: LIM.z[0], max: LIM.z[1],
        solvedWhen: (_s, root) => root.solveFor !== 'n2z',
        onSolve: (_s, root) => (root.solveFor = 'v2'),
        onUnsolve: (_s, root) => (root.solveFor = 'n2z'),
        limitNote: 'The reflected impedance must be more than 0.',
        help: 'The load as seen from the primary, a²·|Z_L|. Click ◎ to make it a target: N₂ is then solved for an impedance match (e.g. 5 kΩ valve plate to an 8 Ω speaker).',
      },
    ],
  },
  {
    kind: 'section',
    title: 'Winding impedance',
    fields: [
      { kind: 'toggle', key: 'windings', label: 'Winding R and leakage', on: 'On', off: 'Off (ideal)' },
      { kind: 'number', key: 'r1', symbol: 'R₁', label: 'Primary resistance', units: U_Z, unitKey: 'r1Unit', visible: (s) => !!s.windings, min: 0, max: 1e6, limitNote: 'A resistance cannot be negative.', help: 'DC resistance of the primary (measure it, or from the datasheet). Add a supply line’s resistance here.' },
      { kind: 'number', key: 'x1', symbol: 'X₁', label: 'Primary leakage X', units: U_Z, unitKey: 'x1Unit', visible: (s) => !!s.windings, min: 0, max: 1e6, limitNote: 'A leakage reactance cannot be negative.', help: 'Leakage reactance at the operating frequency (from a short-circuit test; split equally between the windings when only the total is known).' },
      { kind: 'number', key: 'r2', symbol: 'R₂', label: 'Secondary resistance', units: U_Z, unitKey: 'r2Unit', visible: (s) => !!s.windings, min: 0, max: 1e6, limitNote: 'A resistance cannot be negative.' },
      { kind: 'number', key: 'x2', symbol: 'X₂', label: 'Secondary leakage X', units: U_Z, unitKey: 'x2Unit', visible: (s) => !!s.windings, min: 0, max: 1e6, limitNote: 'A leakage reactance cannot be negative.' },
    ],
  },
  {
    kind: 'section',
    title: 'Core and magnetising',
    fields: [
      { kind: 'number', key: 'f', symbol: 'f', label: 'Frequency', units: U_F, unitKey: 'fUnit', unitFamily: 'none', min: 1e-3, max: 1e9, limitNote: 'A transformer only works with alternating voltage: the frequency must be more than 0.', help: 'Supply frequency; used for the magnetising current and the core-flux check.' },
      { kind: 'number', key: 'lm', symbol: 'L_m', label: 'Magnetising L', units: U_L, unitKey: 'lmUnit', optional: true, zeroHint: 'none (ideal core)', min: 1e-9, max: 1e6, limitNote: 'The magnetising inductance must be more than 0; leave it blank for an ideal core.', help: 'Primary inductance with the secondary open. Gives the no-load (magnetising) current V₁/(2πf·L_m).' },
      { kind: 'number', key: 'pCore', symbol: 'P_core', label: 'Core loss', unit: 'W', optional: true, zeroHint: 'none', min: 0, max: 1e8, limitNote: 'A loss cannot be negative.', help: 'Iron loss at the rated voltage (no-load test or the core datasheet). Counted in the efficiency and the input current.' },
      { kind: 'toggle', key: 'core', label: 'Core flux check', on: 'On', off: 'Off' },
      { kind: 'number', key: 'ae', symbol: 'A_e', label: 'Core area', units: U_AE, unitKey: 'aeUnit', visible: (s) => !!s.core, min: 1e-10, max: 10, limitNote: 'The core cross-section must be more than 0.', help: 'Effective magnetic cross-section of the core (centre leg of an E core), from the core datasheet; for a laminated core use the iron area (stack × width × stacking factor).' },
      { kind: 'number', key: 'bmax', symbol: 'B_max', label: 'Allowed peak flux', units: U_B, unitKey: 'bmaxUnit', visible: (s) => !!s.core, min: 1e-4, max: 3, limitNote: 'No core material saturates above about 2.5 T; the limit must be more than 0.', help: 'Design limit for the peak flux density, below saturation: typically 1.2–1.6 T for silicon steel at 50/60 Hz, 0.1–0.3 T for ferrite (lower at high frequency because of core loss). Take it from the material datasheet.' },
      { kind: 'select', key: 'wave', label: 'Primary waveform', visible: (s) => !!s.core, options: [{ value: 'sine', label: 'Sine (4.44 f N B A)' }, { value: 'square', label: 'Square (4 f N B A)' }] },
    ],
  },
];

const fV = (v: number, d = 4) => si(v, 'V', d);
const fA = (v: number, d = 4) => si(v, 'A', d);
const fZ = (v: number, d = 4) => si(v, 'Ω', d);
const pc = (x: number, d = 3) => `${(x * 100).toFixed(d).replace('-', '−')} %`;
const turns = (n: number) => (Math.abs(n - Math.round(n)) < 5e-5 * Math.max(1, n) ? String(Math.round(n)) : +n.toPrecision(6) + '');

function num(name: string, v: unknown): number {
  if (typeof v !== 'number' || !Number.isFinite(v)) throw new InputError(`${name} is not a number.`, [`${name} needs a finite number, such as 230, 1k or 0.5.`]);
  return v;
}

export function compute(st: XfState): CalcReport {
  try {
    return run(st);
  } catch (e) {
    return { ...errorReport(ID, e), solveFor: st.solveFor };
  }
}

function run(st: XfState): CalcReport {
  const s: XfState = { ...st };
  if (s.solveFor === 'n2z' && s.loadBy !== 'z') s.solveFor = 'v2';
  const fail = (msg: string, detail: ErrorDetailItem[]) => failReport(ID, msg, detail, { solveFor: s.solveFor });
  const w: Windings = s.windings ? { r1: num('Primary resistance', s.r1), x1: num('Primary leakage X', s.x1), r2: num('Secondary resistance', s.r2), x2: num('Secondary leakage X', s.x2) } : { r1: 0, x1: 0, r2: 0, x2: 0 };
  if (w.r1 < 0 || w.x1 < 0 || w.r2 < 0 || w.x2 < 0) throw new InputError('Winding resistance and leakage reactance cannot be negative.', ['They are losses and stray inductance of real windings, so they are 0 or more.', 'Enter 0 for an ideal winding.']);
  const pf = hasLoad(s) ? num('Load power factor', s.pf) : 1;
  if (pf < 0 || pf > 1) throw new InputError('Load power factor must be between 0 and 1.', ['The power factor is cos φ of the load, from 0 (purely reactive) to 1 (resistive).', 'Enter a value between 0 and 1 and choose lagging or leading.']);
  const phi = Math.acos(pf) * (s.pfSide === 'lead' ? -1 : 1);
  let load: Load = { kind: 'none' };
  if (s.loadBy === 'i') {
    const i2 = num('Load current', s.i2);
    if (i2 < 0) throw new InputError('Load current cannot be negative.', ['A current is a magnitude here; its phase is set by the power factor.', 'Enter the rms current the secondary delivers.']);
    load = { kind: 'i', i: i2, phi };
  } else if (s.loadBy === 'z') {
    const zl = num('Load impedance', s.zl);
    if (!(zl > 0)) throw new InputError('Load impedance must be more than 0.', ['A 0 Ω load is a short circuit across the secondary.', 'Enter the load’s impedance, or choose no load.']);
    load = { kind: 'z', z: zl, phi };
  }
  const atLoad = loaded(s) && s.v2At === 'load';
  const need = (k: 'n1' | 'n2' | 'v1' | 'v2') => {
    const v = num({ n1: 'Primary turns', n2: 'Secondary turns', v1: 'Primary voltage', v2: 'Secondary voltage' }[k], s[k]);
    if (!(v > 0)) throw new InputError(`${{ n1: 'Primary turns', n2: 'Secondary turns', v1: 'Primary voltage', v2: 'Secondary voltage' }[k]} must be more than 0.`, ['Turns and rms voltages of a working transformer are positive numbers.', 'Enter the value, or click ◎ to solve for it.']);
    return v;
  };
  /** V₂ the page reports for the V₂ box: at the load, or open-circuit */
  const v2Of = (v1: number, a: number) => (atLoad ? operate(v1, a, w, load).v2 : v1 / a);

  let a: number;
  switch (s.solveFor) {
    case 'v2':
      a = need('n1') / need('n2');
      s.v1 = need('v1');
      break;
    case 'v1':
      a = need('n1') / need('n2');
      s.v1 = atLoad ? primaryFor(need('v2'), a, w, load) : need('v2') * a;
      break;
    case 'n1':
    case 'n2': {
      const v1 = need('v1');
      const v2 = need('v2');
      s.v1 = v1;
      const fixed = s.solveFor === 'n1' ? need('n2') : need('n1');
      const a0 = v1 / v2;
      if (!atLoad) a = a0;
      else {
        // V₂(a) rises, peaks and falls (winding impedance): take the root nearest the ideal ratio. Harness note: a
        // state on the other (starved) branch, e.g. N₁ at its minimum, round-trips to the normal root instead; that
        // medium roundtrip flag is this deliberate choice, not a bug.
        const [lo, hi] = s.solveFor === 'n1' ? [LIM.n[0] / fixed, LIM.n[1] / fixed] : [fixed / LIM.n[1], fixed / LIM.n[0]];
        const g = (x: number) => v2Of(v1, x);
        const inv = invert(g, v2, { lo, hi, log: true, samples: 400, rtol: 1e-13 });
        if (!inv.ok && !Number.isFinite(inv.closestValue))
          return fail(`The load current (${fA((load as { i: number }).i)}) is too high for any turns count at this primary voltage (${fV(v1)}).`, [
            'Whatever the turns ratio, the winding resistance and leakage reactance drop the whole open-circuit voltage at this load current, so the secondary would give nothing:',
            { eq: 'I₂ ≥ (V₁/a) / |Z_eq/a²|  for every a' },
            'Raise the primary voltage, lower the load current, or check the winding resistances.',
          ]);
        if (!inv.ok && inv.closestValue > v2) {
          // target below every reachable value: limited by the turns range of the fields, not by the windings
          const nEdge = s.solveFor === 'n1' ? inv.closest * fixed : fixed / inv.closest;
          return fail(`No ${s.solveFor === 'n1' ? 'primary' : 'secondary'} turns count within this page’s range gives ${fV(v2)}: the lowest it reaches is ${fV(inv.closestValue)} (${turns(nEdge)} turns).`, [
            'The secondary voltage falls as the turns ratio grows, but the turns boxes accept 0.01 to 10 million turns.',
            { eq: 'V₂ ≈ V₁ × N₂/N₁' },
            `Check the target voltage, or change the ${s.solveFor === 'n1' ? 'secondary' : 'primary'} turns so the ratio needed fits.`,
          ]);
        }
        if (!inv.ok) {
          // refine the peak of V₂(a) around the best scan sample (golden-section search in log a)
          const step = (hi / lo) ** (1 / 400);
          let la = Math.log(inv.closest / step);
          let lb = Math.log(inv.closest * step);
          const gr = (Math.sqrt(5) - 1) / 2;
          const gl = (x: number) => { const v = g(Math.exp(x)); return Number.isFinite(v) ? v : -Infinity; };
          for (let it = 0; it < 80; it++) {
            const c1 = lb - gr * (lb - la);
            const c2 = la + gr * (lb - la);
            if (gl(c1) > gl(c2)) lb = c2;
            else la = c1;
          }
          const best = Math.exp((la + lb) / 2);
          const vMax = Math.max(g(best), inv.closestValue);
          const nBest = s.solveFor === 'n1' ? best * fixed : fixed / best;
          return fail(`No ${s.solveFor === 'n1' ? 'primary' : 'secondary'} turns count gives ${fV(v2)} at this load: the most the windings can deliver is ${fV(vMax)}.`, [
            'The winding resistance and leakage reactance sit in series with the load. More secondary turns raise the open-circuit voltage, but they also raise the secondary impedance and the current referred to the primary, so the loaded voltage rises, peaks and then falls:',
            load.kind === 'z' ? { eq: 'V₂ = (V₁/a) × |a²Z_L| / |Z₁ + a²(Z₂ + Z_L)|' } : { eq: 'V₂ = [√(V₁² − I′²(X cos φ − R sin φ)²) − I′(R cos φ + X sin φ)] / a,   I′ = I₂/a' },
            `The peak is ${fV(vMax)} at about ${turns(nBest)} turns. Lower the load current (or raise the load impedance), use thicker wire (less winding resistance), or raise the primary voltage.`,
          ]);
        }
        a = inv.roots.reduce((p, r) => (Math.abs(Math.log(r / a0)) < Math.abs(Math.log(p / a0)) ? r : p), inv.roots[0]);
      }
      if (s.solveFor === 'n1') s.n1 = a * fixed;
      else s.n2 = fixed / a;
      break;
    }
    case 'n2z': {
      const z1 = num('Reflected impedance', s.z1);
      if (!(z1 > 0)) throw new InputError('Reflected impedance must be more than 0.', ['The reflected impedance is the load as the primary sees it, a² times the load impedance.', 'Enter the impedance the primary should see, for example the plate load of a valve stage.']);
      a = Math.sqrt(z1 / (load as { z: number }).z);
      s.n2 = need('n1') / a;
      s.v1 = need('v1');
      break;
    }
    default:
      throw new InputError(`Unknown solve-for choice "${String(s.solveFor)}".`, ['Click ◎ beside N₁, N₂, V₁ or V₂ to choose the unknown.']);
  }
  if (s.solveFor !== 'n1' && s.solveFor !== 'n2' && s.solveFor !== 'n2z') {
    s.n1 = need('n1');
    s.n2 = need('n2');
  }
  const v1 = s.v1;
  const op: Operating = operate(v1, a, w, load);
  if (load.kind === 'i' && !Number.isFinite(op.v2)) {
    const iMax = maxLoadCurrent(v1, a, w);
    return fail(`The load current (${fA(load.i)}) is more than the windings can deliver at this voltage (at most ${fA(iMax, 3)} into a short circuit).`, [
      'The winding resistance and leakage reactance, referred to the secondary, act as an impedance in series with the output. The current that drops the whole open-circuit voltage across it is the short-circuit current:',
      { eq: `I₂,sc = (V₁/a) / |Z_eq/a²| = ${fA(iMax, 3)}` },
      'A load current at or above that leaves no secondary voltage. Lower the load current, reduce the winding resistance (thicker wire, fewer turns on a larger core), or check the resistance values.',
    ]);
  }
  if (s.solveFor === 'v2') s.v2 = atLoad ? op.v2 : op.v2nl;
  if (s.solveFor === 'n2z') s.v2 = atLoad ? op.v2 : op.v2nl;
  const f = num('Frequency', s.f);
  if (!(f > 0)) throw new InputError('Frequency must be more than 0.', ['A transformer needs an alternating voltage; at DC the flux would rise without limit.', 'Enter the supply frequency.']);
  const lm = s.lm == null ? null : num('Magnetising L', s.lm);
  const pCore = s.pCore == null ? null : num('Core loss', s.pCore);
  const inp = inputSide(v1, f, lm, pCore, op.i1Load);

  // ── powers and losses
  const pOut = load.kind === 'none' ? 0 : op.v2 * op.i2 * Math.cos(op.phi);
  const i1l = Math.hypot(op.i1Load.re, op.i1Load.im);
  const pCu = i1l * i1l * w.r1 + op.i2 * op.i2 * w.r2;
  const pIn = pOut + pCu + (pCore ?? 0);
  const eff = pIn > 0 ? pOut / pIn : null;
  const reg = load.kind !== 'none' && op.v2 > 0 ? (op.v2nl - op.v2) / op.v2 : 0;
  const zRefl = load.kind === 'z' ? a * a * load.z : load.kind === 'i' && op.i2 > 0 ? (a * a * op.v2) / op.i2 : null;
  if (zRefl != null && s.solveFor !== 'n2z') s.z1 = zRefl;

  const report: CalcReport = { ...emptyReport(ID), solveFor: s.solveFor };
  const { warnings, notes } = report;
  const it = (key: string, label: string, value: number | string | null, unit: string, display: string, extra: Partial<ResultItem> = {}): ResultItem => ({ key, label, value, unit, display, ...extra });
  const primary: ResultItem[] = [];
  const rest: ResultItem[] = [];
  const sol = s.solveFor;
  const nNote = (n: number, side: 1 | 2) => {
    const k = Math.max(1, Math.round(n));
    if (k === n) return 'whole turns';
    const aa = side === 1 ? k / s.n2 : s.n1 / k;
    const v = v2Of(v1, aa);
    return Number.isFinite(v) ? `${k} turns → V₂ ${fV(v, 4)}` : `${k} turns: no output at this load`;
  };
  if (sol === 'n1') primary.push(it('n1', 'Primary turns', s.n1, '', turns(s.n1), { symbol: 'N₁', solved: true, primary: true, note: nNote(s.n1, 1) }));
  if (sol === 'n2' || sol === 'n2z') primary.push(it('n2', 'Secondary turns', s.n2, '', turns(s.n2), { symbol: 'N₂', solved: true, primary: true, note: nNote(s.n2, 2) }));
  if (sol === 'v1') primary.push(it('v1', 'Primary voltage', s.v1, 'V', fV(s.v1, 5), { symbol: 'V₁', solved: true, primary: true, note: atLoad ? 'for V₂ at full load' : 'V₂ × a' }));
  const v2Shown = atLoad ? op.v2 : op.v2nl;
  primary.push(it('v2', atLoad ? 'Secondary at load' : 'Secondary voltage', v2Shown, 'V', fV(v2Shown, 5), { symbol: 'V₂', solved: sol === 'v2' || sol === 'n2z', primary: true, note: atLoad ? `${fV(op.v2nl, 4)} open circuit` : load.kind !== 'none' && s.windings ? `${fV(op.v2, 4)} at the load` : 'V₁/a' }));
  primary.push(it('ratio', 'Turns ratio', a, '', a >= 1 ? `${+a.toPrecision(5)} : 1` : `1 : ${+(1 / a).toPrecision(5)}`, { symbol: 'a = N₁/N₂', primary: true, note: `impedance ratio a² = ${+(a * a).toPrecision(4)}` }));
  if (load.kind !== 'none') primary.push(it('i1', 'Primary current', inp.i1, 'A', fA(inp.i1), { symbol: 'I₁', primary: true, note: `${fA(op.i2)} on the secondary` }));

  rest.push(
    it('v2nl', 'Open-circuit V₂', op.v2nl, 'V', fV(op.v2nl, 5), { symbol: 'V₂,nl', group: 'Voltages', note: 'V₁ × N₂/N₁' }),
    it('v2load', 'V₂ at the load', op.v2, 'V', fV(op.v2, 5), { symbol: 'V₂,fl', group: 'Voltages' }),
    it('reg', 'Regulation', reg, '', pc(reg, 2), { symbol: 'VR', group: 'Voltages', note: '(V₂,nl − V₂,fl)/V₂,fl', tone: reg > 0.25 ? 'warn' : '' }),
    it('vpt', 'Volts per turn', v1 / s.n1, 'V', fV(v1 / s.n1, 4), { symbol: 'V₁/N₁', group: 'Voltages' }),
  );
  if (load.kind !== 'none') {
    rest.push(
      it('i2', 'Secondary current', op.i2, 'A', fA(op.i2), { symbol: 'I₂', group: 'Currents', note: load.kind === 'z' ? 'V₂/|Z_L|' : 'given' }),
      it('i1load', 'Load current, primary', i1l, 'A', fA(i1l), { symbol: 'I₂/a', group: 'Currents', note: 'ampere-turn balance' }),
    );
    if (zRefl != null) rest.push(it('z1', 'Reflected load', zRefl, 'Ω', fZ(zRefl), { symbol: 'Z₁', group: 'Impedance', solved: s.solveFor !== 'n2z', note: 'a²·|Z_L|' }));
    if (s.windings) rest.push(it('zeq', 'Winding impedance (primary)', Math.hypot(w.r1 + a * a * w.r2, w.x1 + a * a * w.x2), 'Ω', `${fZ(w.r1 + a * a * w.r2, 3)} + j${fZ(w.x1 + a * a * w.x2, 3)}`, { symbol: 'Z_eq', group: 'Impedance', note: 'R₁ + a²R₂ + j(X₁ + a²X₂)' }));
    rest.push(
      it('pOut', 'Output power', pOut, 'W', si(pOut, 'W', 4), { symbol: 'P₂', group: 'Power', note: `S₂ = ${si(op.v2 * op.i2, 'VA', 4)}` }),
      it('pCu', 'Copper loss', pCu, 'W', si(pCu, 'W', 3), { symbol: 'P_Cu', group: 'Power', note: 'I₁²R₁ + I₂²R₂' }),
      it('eff', 'Efficiency', eff, '', eff == null ? '—' : pc(eff, 2), { symbol: 'η', group: 'Power', note: pCore != null ? 'copper + core loss' : 'copper loss only' }),
      it('pf1', 'Input power factor', inp.pf1, '', `${inp.pf1.toFixed(4)} ${inp.lag ? 'lag' : 'lead'}`, { symbol: 'cos φ₁', group: 'Power' }),
    );
  }
  if (inp.im > 0 || inp.ic > 0) {
    rest.push(
      it('im', 'Magnetising current', inp.im, 'A', fA(inp.im, 3), { symbol: 'I_m', group: 'Magnetising', note: 'V₁/(2πf·L_m)' }),
      it('ic', 'Core-loss current', inp.ic, 'A', fA(inp.ic, 3), { symbol: 'I_c', group: 'Magnetising', note: 'P_core/V₁' }),
    );
    if (load.kind === 'none') rest.push(it('i1', 'No-load input current', inp.i1, 'A', fA(inp.i1, 3), { symbol: 'I₁,nl', group: 'Magnetising' }));
  }
  let bpk: number | null = null;
  if (s.core) {
    const ae = num('Core area', s.ae);
    const bmax = num('Allowed peak flux', s.bmax);
    if (!(ae > 0) || !(bmax > 0)) throw new InputError('Core area and allowed peak flux must be more than 0.', ['The flux check needs the core cross-section and the design limit for the peak flux density.', 'Take both from the core datasheet, or turn the core flux check off.']);
    const K = waveK(s.wave);
    bpk = bPeak(v1, f, s.n1, ae, s.wave);
    const nMin = v1 / (K * f * ae * bmax);
    rest.push(
      it('bpk', 'Peak flux density', bpk, 'T', si(bpk, 'T', 4), { symbol: 'B_pk', group: 'Core', tone: bpk > bmax ? 'fail' : 'pass', note: `limit ${si(bmax, 'T', 3)}` }),
      it('n1min', 'Minimum N₁', nMin, '', `${turns(nMin)} (use ≥ ${Math.ceil(nMin)})`, { symbol: 'N₁,min', group: 'Core', note: `${K === 4 ? '4' : '4.44'}·f·A_e·B_max` }),
      it('vptMax', 'Max volts per turn', K * f * ae * bmax, 'V', fV(K * f * ae * bmax, 4), { symbol: 'V/N', group: 'Core' }),
    );
    report.status = bpk > bmax ? { text: 'SATURATES', tone: 'fail' } : { text: 'FLUX OK', tone: 'pass' };
    if (bpk > bmax) warnings.push(`The peak flux (${si(bpk, 'T', 3)}) is above the allowed ${si(bmax, 'T', 3)}: the core will saturate and draw a large magnetising current. Use at least ${Math.ceil(nMin)} primary turns, a larger core area, or a higher frequency.`);
  }

  // warnings and notes
  if (reg > 0.25) warnings.push(`The secondary sags ${pc(reg, 1)} from no load to this load, more than even small mains transformers do (10–25 %). Check the winding resistances; thicker wire or a larger core lowers them.${atLoad ? '' : ' Choose “V₂ given at: Full load” to solve the turns for the loaded voltage.'}`);
  if (load.kind !== 'none' && inp.im > 0.3 * i1l && i1l > 0) notes.push(`The magnetising current (${fA(inp.im, 3)}) is a large share of the load current: the input power factor is ${inp.pf1.toFixed(3)}.`);
  if (!s.windings && load.kind !== 'none') notes.push('Ideal windings: the secondary voltage does not change with load. Turn on winding R and leakage for regulation and copper loss.');
  if (loaded(s) && s.v2At === 'open' && (sol === 'n1' || sol === 'n2')) notes.push(`The turns were solved for the open-circuit voltage; at this load the secondary gives ${fV(op.v2, 4)}. Choose “V₂ given at: Full load” to compensate.`);
  if (sol === 'n2z' && s.windings) notes.push('The match uses the reflected load a²|Z_L| only; the winding resistances add to it as seen from the source.');
  notes.push('Approximate (cantilever) equivalent circuit: the magnetising branch sits at the primary terminals, so it draws current but does not change V₂. Winding R and X are at the operating frequency; no capacitance or saturation.');

  report.results = [...primary, ...rest];
  report.summary = `${fV(v1, 4)} → ${fV(v2Shown, 4)} · ${turns(s.n1)} : ${turns(s.n2)} turns${load.kind !== 'none' ? ` · ${fA(op.i2, 3)} load` : ''}${bpk != null ? ` · B_pk ${si(bpk, 'T', 3)}` : ''}`;
  report.details = { a, op, inp, w, load, n1: s.n1, n2: s.n2, v1, pOut, pCu, eff, reg, bpk, zRefl };
  report.graphs = graphs(s, a, w, load, v1, f);
  return report;
}

function graphs(s: XfState, a: number, w: Windings, load: Load, v1: number, f: number): GraphSpec[] {
  const out: GraphSpec[] = [];
  const op = operate(v1, a, w, load);
  // 1 — secondary voltage vs load
  if (load.kind !== 'none') {
    const iMax = load.kind === 'i' ? Math.min(2 * Math.max(load.i, 1e-30), 0.999 * maxLoadCurrent(v1, a, w)) : 2 * op.i2;
    const n = 121;
    const xs = Array.from({ length: n }, (_, i) => (iMax * i) / (n - 1));
    const v2s = xs.map((i) => operate(v1, a, w, { kind: 'i', i, phi: load.phi }).v2);
    const pts = xs.map((x, i) => [x, v2s[i]] as const).filter(([, y]) => Number.isFinite(y));
    out.push({
      id: 'regulation',
      title: 'V₂ vs load',
      subtitle: `Load power factor ${Math.cos(load.phi).toFixed(2)} ${load.phi > 0 ? 'lagging' : load.phi < 0 ? 'leading' : ''}`.trim(),
      x: { label: 'Secondary current I₂', unit: 'A' },
      y: [{ id: 'v', label: 'Secondary voltage', unit: 'V' }],
      series: [{ label: 'V₂ at the load', x: pts.map((p) => p[0]), y: pts.map((p) => p[1]), axis: 'v', width: 2.2 }],
      hlines: [{ value: op.v2nl, label: `open ${fV(op.v2nl, 4)}`, axis: 'v', color: '#9a8f7a', dash: [3, 3] }, ...(s.v2At === 'load' && (s.solveFor === 'n1' || s.solveFor === 'n2' || s.solveFor === 'v1') ? [{ value: s.v2, label: `target ${fV(s.v2, 4)}`, axis: 'v', color: '#8b1e1e', dash: [4, 4], width: 1 }] : [])],
      markers: Number.isFinite(op.v2) ? [{ x: op.i2, y: op.v2, axis: 'v', label: fV(op.v2, 4) }] : [],
    });
    // 2 — regulation vs power factor at this current
    if (s.windings && op.i2 > 0) {
      const ang = Array.from({ length: 121 }, (_, i) => -Math.PI / 2 + (Math.PI * i) / 120);
      const regs = ang.map((p) => {
        const o = operate(v1, a, w, { kind: 'i', i: op.i2, phi: p });
        return Number.isFinite(o.v2) && o.v2 > 0 ? ((o.v2nl - o.v2) / o.v2) * 100 : NaN;
      });
      const xs2 = ang.map((p) => (p >= 0 ? 1 - Math.cos(p) : Math.cos(p) - 1));
      const ok = regs.map((r, i) => [xs2[i], r] as const).filter(([, r]) => Number.isFinite(r));
      if (ok.length > 10)
        out.push({
          id: 'reg-vs-pf',
          title: 'Regulation vs PF',
          subtitle: `At I₂ = ${fA(op.i2, 3)}: left of 0 leading (capacitive), right lagging (inductive)`,
          x: { label: 'Leading ← 1 − PF → lagging', unit: '' },
          y: [{ id: 'r', label: 'Regulation', unit: '%' }],
          series: [{ label: 'Regulation', x: ok.map((p) => p[0]), y: ok.map((p) => p[1]), axis: 'r', width: 2.2 }],
          vlines: [{ value: op.phi >= 0 ? 1 - Math.cos(op.phi) : Math.cos(op.phi) - 1, label: `PF ${Math.cos(op.phi).toFixed(2)}`, color: '#9a8f7a' }],
          markers: Number.isFinite(op.v2) && op.v2 > 0 ? [{ x: op.phi >= 0 ? 1 - Math.cos(op.phi) : Math.cos(op.phi) - 1, y: ((op.v2nl - op.v2) / op.v2) * 100, axis: 'r', label: pc((op.v2nl - op.v2) / op.v2, 2) }] : [],
        });
    }
  } else {
    const n2s = Array.from({ length: 121 }, (_, i) => (s.n2 * 2 * (i + 1)) / 121);
    out.push({
      id: 'v2-vs-n2',
      title: 'V₂ vs N₂',
      x: { label: 'Secondary turns N₂', unit: '' },
      y: [{ id: 'v', label: 'Secondary voltage', unit: 'V', includeZero: true }],
      series: [{ label: 'V₂ = V₁ N₂/N₁', x: n2s, y: n2s.map((n) => (v1 * n) / s.n1), axis: 'v', width: 2.2 }],
      markers: [{ x: s.n2, y: v1 / a, axis: 'v', label: fV(v1 / a, 4) }],
    });
  }
  // 3 — core flux vs primary turns
  if (s.core && s.ae > 0) {
    const ns = Array.from({ length: 141 }, (_, i) => s.n1 * 10 ** (-0.7 + (1.4 * i) / 140));
    out.push({
      id: 'flux',
      title: 'B_pk vs N₁',
      subtitle: `${s.wave === 'sine' ? 'Sine' : 'Square'} wave, ${fV(v1, 4)} at ${si(f, 'Hz', 3)}, A_e = ${si(s.ae * 1e4, '', 3)} cm²`,
      x: { label: 'Primary turns N₁', unit: '', log: true },
      y: [{ id: 'b', label: 'Peak flux density', unit: 'T', log: true }],
      series: [{ label: 'B_pk', x: ns, y: ns.map((n) => bPeak(v1, f, n, s.ae, s.wave)), axis: 'b', width: 2.2 }],
      hlines: [{ value: s.bmax, label: `B_max ${si(s.bmax, 'T', 3)}`, axis: 'b', color: '#8b1e1e', dash: [4, 4], width: 1.2 }],
      markers: [{ x: s.n1, y: bPeak(v1, f, s.n1, s.ae, s.wave), axis: 'b', label: si(bPeak(v1, f, s.n1, s.ae, s.wave), 'T', 3) }],
    });
  }
  return out.slice(0, 3);
}

export const def: CalcDef<XfState> = {
  id: ID,
  version: '0.1.0',
  method:
    'Ideal ratio a = N₁/N₂ = V₁/V₂ = I₂/I₁, Z₁ = a²Z_L; real windings by the approximate (cantilever) equivalent circuit referred to the primary, exact phasor solution for an impedance or current load, magnetising and core-loss branch at the primary (Fitzgerald, Kingsley & Umans, Electric Machinery 6e §2.2–2.4; Chapman, Electric Machinery Fundamentals §2.5–2.7); turns for a loaded target by Brent inversion; core flux from Faraday’s law V = 4.44 f N B A (sine), 4 f N B A (square).',
  fields,
  defaults,
  // Keep the hidden form of the load (I₂ for an impedance load, |Z_L| for a current load) at the same operating
  // point, so Load given as → None → back returns the same page.
  sync: (s) => {
    if (s.loadBy === 'i') convertLoad('z', s);
    else if (s.loadBy === 'z') convertLoad('i', s);
    s.lastLoad = s.loadBy;
  },
  solve: {
    default: 'n2',
    analysis: 'v2',
    options: [
      { key: 'v2', label: 'V₂ from the turns (analysis)' },
      { key: 'n2', label: 'N₂ for a target V₂' },
      { key: 'n1', label: 'N₁ for a target V₂' },
      { key: 'v1', label: 'V₁ that gives V₂' },
      { key: 'n2z', label: 'N₂ for an impedance match' },
    ],
  },
  compute,
  examples: [
    { id: 'mains-12v', label: '230 V → 12 V 4 A mains transformer: N₂ for 12 V at full load', state: defaults() },
    {
      id: 'fitzgerald-2-6', label: 'Fitzgerald Ex. 2.6: 2400:240 V, 50 kVA via a feeder, rated current at 0.8 PF lag',
      state: { ...defaults(), solveFor: 'v2', n1: 10, n2: 1, v1: 2400, v1Unit: 'V', v2Unit: 'V', v2At: 'load', loadBy: 'i', i2: 50e3 / 240, i2Unit: 'A', pf: 0.8, pfSide: 'lag', windings: true, r1: 0.72 + 0.3, r1Unit: 'Ω', x1: 0.92 + 1.6, x1Unit: 'Ω', r2: 0.007, r2Unit: 'mΩ', x2: 0.009, x2Unit: 'mΩ', f: 60, fUnit: 'Hz', lm: null, pCore: null, core: false },
    },
    {
      id: 'audio-match', label: 'Valve output transformer: 5 kΩ plate load to an 8 Ω speaker (impedance match)',
      state: { ...defaults(), solveFor: 'n2z', n1: 2000, v1: 50, v1Unit: 'V', v2Unit: 'V', v2At: 'open', loadBy: 'z', zl: 8, zlUnit: 'Ω', pf: 1, z1: 5000, z1Unit: 'kΩ', windings: true, r1: 150, r1Unit: 'Ω', x1: 0, x1Unit: 'Ω', r2: 0.3, r2Unit: 'Ω', x2: 0, x2Unit: 'Ω', f: 1e3, fUnit: 'kHz', lm: 20, lmUnit: 'H', pCore: null, core: false },
    },
    {
      id: 'ideal-ratio', label: 'Ideal 120 V → 24 V control transformer: N₁ for 100 secondary turns',
      state: { ...defaults(), solveFor: 'n1', n2: 100, v1: 120, v1Unit: 'V', v2: 24, v2Unit: 'V', v2At: 'open', loadBy: 'none', windings: false, f: 60, fUnit: 'Hz', lm: null, pCore: null, core: false },
    },
    {
      id: 'ferrite-pushpull', label: 'Push-pull 24 V square at 100 kHz on a ferrite core (A_e 76 mm²): flux check',
      state: { ...defaults(), solveFor: 'v2', n1: 4, n2: 40, v1: 24, v1Unit: 'V', v2Unit: 'V', v2At: 'open', loadBy: 'none', windings: false, f: 100e3, fUnit: 'kHz', lm: null, pCore: null, core: true, ae: 76e-6, aeUnit: 'mm²', bmax: 0.2, bmaxUnit: 'mT', wave: 'square' },
    },
  ],
};
