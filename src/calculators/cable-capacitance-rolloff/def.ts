/** Cable capacitance roll-off — calculator definition (inputs, solve-for, report). DOM-free. */

import { brent } from '@/core/calc/solve';
import type { CalcDef, CalcReport, GraphSpec, ResultItem } from '@/core/calc/types';
import { InputError, errorReport, failReport } from '@/core/calc/types';
import type { FieldSpec } from '@/core/form/form';
import { si } from '@/core/units';
import { U_CAP, U_FREQ, U_IND, U_OHM } from '@/core/unitsets';
import { C0, type Circuit, dcGainDb, f3db, logspace, peak, resonance, responseDb } from './model';

export type Source = 'line' | 'pickup';

export interface CableState {
  solveFor: 'fc' | 'len' | 'cpm';
  source: Source;
  /** upper −3 dB frequency (result, or the target when solving for length / capacitance) */
  fc: number;
  fcUnit: string;
  rs: number;
  rsUnit: string;
  /** pickup inductance (pickup source only) */
  lpu: number;
  lpuUnit: string;
  /** pickup self-capacitance; null = not modelled */
  cpu: number | null;
  cpuUnit: string;
  cable: string;
  /** cable capacitance per metre, F/m */
  cpm: number;
  cpmUnit: string;
  len: number;
  lenUnit: string;
  rl: number;
  rlUnit: string;
  /** load input capacitance; null = none */
  cin: number | null;
  cinUnit: string;
}

const FT = 0.3048;
/**
 * Cable capacitance from the makers' data sheets (nominal, 1 kHz). Belden 8451: 34 pF/ft conductor to conductor,
 * 67 pF/ft conductor to the other conductor and shield. Balanced use takes the listed conductor-to-conductor value
 * as the capacitance the pair presents to a differential source (assumption: the data-sheet measurement is made with
 * the shield in place, so it already includes the path through the shield; review 2026-11-30).
 */
export const CABLES: Record<string, { label: string; cpm: number; note: string; balanced?: boolean }> = {
  gs6: { label: 'Canare GS-6 instrument', cpm: 160e-12, note: 'core to shield, 160 pF/m' },
  w2524: { label: 'Mogami W2524 instrument', cpm: 130e-12, note: '130 pF/m at 1 kHz' },
  w2319: { label: 'Mogami W2319 instrument', cpm: 155e-12, note: '155 pF/m at 1 kHz' },
  b8451u: { label: 'Belden 8451, unbalanced', cpm: 67e-12 / FT, note: 'one conductor to the other + shield, 67 pF/ft' },
  b8451b: { label: 'Belden 8451, balanced pair', cpm: 34e-12 / FT, note: 'conductor to conductor, 34 pF/ft', balanced: true },
};

export const defaults = (): CableState => ({
  solveFor: 'fc',
  source: 'pickup',
  fc: 5000,
  fcUnit: 'kHz',
  rs: 6000,
  rsUnit: 'kΩ',
  lpu: 2.5,
  lpuUnit: 'H',
  cpu: 100e-12,
  cpuUnit: 'pF',
  cable: 'gs6',
  cpm: 160e-12,
  cpmUnit: 'pF/m',
  len: 6,
  lenUnit: 'm',
  rl: 200e3,
  rlUnit: 'kΩ',
  cin: null,
  cinUnit: 'pF',
});

const ID = 'audio/cable-capacitance-rolloff';
const U_CPM: Record<string, number> = { 'pF/m': 1e-12, 'pF/ft': 1e-12 / FT, 'nF/m': 1e-9, 'fF/m': 1e-15 };
const U_FC = { ...U_FREQ, mHz: 1e-3 };
const U_L = { ...U_IND, H: 1 };
const U_C = { ...U_CAP };
// Cable runs: metric with prefixes the core can move a solved length between, plus feet (mil and inches dropped:
// a solved run of tens of metres would read 787 400 mil).
const U_LENGTH: Record<string, number> = { m: 1, km: 1e3, cm: 1e-2, mm: 1e-3, ft: FT };
const LEN_MAX = 1e5;
const CPM_MAX = 1e-6;

const toCustom = (_v: unknown, s: Record<string, any>) => {
  const c = CABLES[s.cable];
  if (c) s.cpm = c.cpm;
};

const fields: FieldSpec[] = [
  {
    kind: 'section',
    title: 'Source',
    fields: [
      {
        kind: 'select', key: 'source', label: 'Source',
        options: [
          { value: 'pickup', label: 'Magnetic pickup (R + L)' },
          { value: 'line', label: 'Line output (resistive)' },
        ],
        help: 'Pickup: a passive guitar or bass pickup, a coil with inductance and resistance; the cable capacitance makes a resonance with it. Line: any output that behaves as a resistance (op-amp output with its build-out resistor, valve stage, DI).',
        apply: (_v, s) => {
          // a different source changes what the target bandwidth means: analyse the entered cable instead
          s.solveFor = 'fc';
        },
      },
      { kind: 'number', key: 'rs', symbol: 'R_s', label: 'Source resistance', units: U_OHM, unitKey: 'rsUnit', min: 0, max: 1e9, limitNote: 'A resistance cannot be negative; 0 Ω is an ideal voltage source with no roll-off from the cable alone.', help: 'Output impedance of the source. Pickup: DC resistance of the coil. Line: the output resistor of the driver (often 47–100 Ω after an op-amp), or the output impedance of a valve stage or effects pedal.' },
      { kind: 'number', key: 'lpu', symbol: 'L', label: 'Pickup inductance', units: U_L, unitKey: 'lpuUnit', min: 1e-6, max: 100, limitNote: 'A pickup coil has an inductance above 0; use the line source for a resistive output.', visible: (s) => s.source === 'pickup', help: 'Coil inductance, measured with an LCR meter (usually at 1 kHz) or from the pickup maker’s data.' },
      { kind: 'number', key: 'cpu', symbol: 'C_p', label: 'Pickup capacitance', units: U_C, unitKey: 'cpuUnit', min: 0, max: 1e-6, optional: true, zeroHint: 'none', visible: (s) => s.source === 'pickup', help: 'Self-capacitance of the coil winding. Blank = not modelled.' },
    ],
  },
  {
    kind: 'section',
    title: 'Cable',
    fields: [
      {
        kind: 'select', key: 'cable', label: 'Cable type',
        options: [...Object.entries(CABLES).map(([value, c]) => ({ value, label: c.label })), { value: 'custom', label: 'Custom' }],
        help: 'Nominal capacitance from the cable data sheets (1 kHz). Unbalanced: core to shield. Balanced: between the two conductors of the pair, including the shield path.',
        apply: toCustom,
      },
      { kind: 'number', key: 'cpm', symbol: 'c', label: 'Capacitance per length', units: U_CPM, unitKey: 'cpmUnit', solvable: true, min: 1e-15, max: CPM_MAX, limitNote: 'Every cable has some capacitance between its conductors; enter the data-sheet value per metre or per foot.', help: 'From the cable data sheet: core to shield for an unbalanced (instrument) cable, conductor to conductor for a balanced pair. Typical instrument cables are 60–200 pF/m.' },
      { kind: 'number', key: 'len', symbol: 'ℓ', label: 'Cable length', units: U_LENGTH, unitKey: 'lenUnit', solvable: true, min: 1e-3, max: LEN_MAX, limitNote: 'A cable must have some length; for no cable set the length to a few millimetres.', unitFamily: 'none', help: 'Total run from the source to the input, including patch cords.' },
    ],
  },
  {
    kind: 'section',
    title: 'Load and bandwidth',
    fields: [
      { kind: 'number', key: 'rl', symbol: 'R_L', label: 'Load resistance', units: U_OHM, unitKey: 'rlUnit', min: 1, max: 1e12, limitNote: 'An input resistance of 0 Ω would short the signal; enter at least 1 Ω.', help: 'Input resistance of the amplifier or interface. For a passive guitar include the volume and tone pots in parallel: 1 MΩ amp ‖ two 500 kΩ pots = 200 kΩ. Line inputs are usually 10–50 kΩ.' },
      { kind: 'number', key: 'cin', symbol: 'C_in', label: 'Input capacitance', units: U_C, unitKey: 'cinUnit', min: 0, max: 1e-6, optional: true, zeroHint: 'none', help: 'Capacitance of the amplifier input and its jack wiring, added to the cable. Blank = none.' },
      { kind: 'number', key: 'fc', symbol: 'f_−3dB', label: 'Upper −3 dB frequency', units: U_FC, unitKey: 'fcUnit', solvable: true, min: 1e-12, max: 1e21, limitNote: 'A bandwidth must be above 0 Hz.', help: 'Where the response is 3 dB below its low-frequency level. Solve for cable length or capacitance to treat it as the bandwidth you need (20 kHz for full audio).' },
    ],
  },
];

const finite = (x: unknown): x is number => typeof x === 'number' && Number.isFinite(x);
const fmtF = (f: number) => (Number.isFinite(f) ? si(f, 'Hz', 4) : '∞');
const fmtDb = (x: number) => `${x >= 0 ? '+' : '−'}${Math.abs(x).toFixed(2)} dB`;
const fmtCpm = (c: number) => `${+(c / 1e-12).toPrecision(4)} pF/m`;
const LABEL: Record<string, string> = { fc: 'Upper −3 dB frequency', rs: 'Source resistance', lpu: 'Pickup inductance', cpu: 'Pickup capacitance', cpm: 'Capacitance per length', len: 'Cable length', rl: 'Load resistance', cin: 'Input capacitance' };
/** velocity factor of solid-polyethylene coax (1/√2.25), used only for the lumped-model check */
const VF = 1 / 1.5;

/** Line source with R_s = 0: an ideal voltage source drives any capacitance, so there is no roll-off at all. */
function idealSource(s: CableState, cFix: number): CalcReport {
  const item = (key: string, label: string, value: number | null, unit: string, display: string, extra: Partial<ResultItem> = {}): ResultItem => ({ key, label, value, unit, display, ...extra });
  const results: ResultItem[] = [];
  if (s.solveFor === 'len') results.push(item('len', 'Longest cable', null, 'm', 'any length', { symbol: 'ℓ', primary: true, solved: true, note: 'no roll-off from a 0 Ω source' }));
  if (s.solveFor === 'cpm') results.push(item('cpm', 'Highest capacitance per length', null, 'F/m', 'any', { symbol: 'c', primary: true, solved: true, note: 'no roll-off from a 0 Ω source' }));
  const cTot = cFix + s.cpm * s.len;
  results.push(
    item('fc', 'Upper −3 dB frequency', null, 'Hz', '∞ (no roll-off)', { symbol: 'f_−3dB', primary: true, solved: s.solveFor === 'fc' }),
    item('cTotal', 'Total capacitance', Number.isFinite(cTot) ? cTot : null, 'F', Number.isFinite(cTot) ? si(cTot, 'F', 4) : '—', { symbol: 'C', primary: true }),
    item('at20k', 'Response at 20 kHz', 0, 'dB', '+0.00 dB', { primary: true }),
  );
  const fs = logspace(10, 200e3, 50);
  return {
    calc: ID,
    ok: true,
    solveFor: s.solveFor,
    results,
    graphs: [{ id: 'response', title: 'Frequency response', subtitle: 'ideal 0 Ω source: flat at every length', x: { label: 'Frequency', unit: 'Hz', log: true }, y: [{ id: 'db', label: 'Response', unit: 'dB' }], series: [{ label: 'Any length', x: fs, y: fs.map(() => 0), axis: 'db', width: 2.2, color: '#1f4e5f' }] }],
    tables: [],
    warnings: [],
    notes: ['With a 0 Ω source the cable capacitance causes no roll-off: an ideal voltage source drives any capacitance. Real drivers have an output resistance (often a 47–100 Ω build-out resistor); enter it for a realistic bandwidth.'],
    summary: 'Line source with 0 Ω output: no cable roll-off',
    details: { cTot, fc: null },
  };
}

/** Cable capacitance (0 … 1 F) that gives the highest −3 dB frequency, and that frequency. */
function bestCable(circ: (c: number) => Circuit, cFix: number): { c: number; f: number } {
  let c = 0;
  let f = f3db(circ(cFix));
  for (let i = 0; i <= 300; i++) {
    const ci = 1e-21 * 1e21 ** (i / 300);
    const fi = f3db(circ(cFix + ci));
    if (fi > f) {
      c = ci;
      f = fi;
    }
  }
  if (c > 0) {
    // refine the maximum by golden-section search on ln C around the best grid point
    let a = Math.log(c) - Math.log(1e21) / 300;
    let b = Math.log(c) + Math.log(1e21) / 300;
    const g = (x: number) => -f3db(circ(cFix + Math.exp(x)));
    const r = (Math.sqrt(5) - 1) / 2;
    for (let i = 0; i < 80; i++) {
      const x1 = b - r * (b - a);
      const x2 = a + r * (b - a);
      if (g(x1) < g(x2)) b = x2;
      else a = x1;
    }
    c = Math.exp((a + b) / 2);
    f = f3db(circ(cFix + c));
  }
  return { c, f };
}

/** Largest cable capacitance (beyond the maximum at cBest) whose −3 dB frequency equals the target. */
function cableFor(circ: (c: number) => Circuit, cFix: number, cBest: number, target: number): number {
  const g = (lnC: number) => Math.log(f3db(circ(cFix + Math.exp(lnC)))) - Math.log(target);
  const lo = Math.log(Math.max(cBest, 1e-21));
  const hi = Math.log(1);
  if (g(lo) <= 0) return Math.exp(lo);
  if (g(hi) > 0) return 1;
  return Math.exp(brent(g, lo, hi, 1e-14));
}

export function compute(st: CableState): CalcReport {
  try {
    return run(st);
  } catch (e) {
    return { ...errorReport(ID, e), solveFor: st.solveFor };
  }
}

function run(st: CableState): CalcReport {
  const s: CableState = { ...st };
  const pickup = s.source === 'pickup';
  const need: (keyof CableState)[] = ['rs', 'rl', ...(pickup ? (['lpu'] as const) : []), ...(['fc', 'len', 'cpm'] as const).filter((k) => k !== s.solveFor)];
  for (const k of need) if (!finite(s[k])) throw new InputError(`${LABEL[k as string]} is not a number.`, [`${LABEL[k as string]} needs a finite number, such as 6k, 160p or 3.`]);
  if (s.rs < 0) throw new InputError('Source resistance cannot be negative.', ['The source resistance is the output impedance of the pickup or driver, 0 Ω or more.']);
  if (!(s.rl > 0)) throw new InputError('Load resistance must be more than 0.', ['An input resistance of 0 Ω would short the signal to ground.', 'Enter the input resistance of the amplifier, for example 1 MΩ for a guitar amp or 10 kΩ for a line input.']);
  if (pickup && !(s.lpu > 0)) throw new InputError('Pickup inductance must be more than 0.', ['A magnetic pickup is a coil, so it has inductance (a few henries for a guitar pickup).', 'Enter the measured inductance, or choose the line-output source for a resistive output.']);
  for (const k of ['cpu', 'cin'] as const) if (s[k] != null && !(finite(s[k]) && s[k]! >= 0)) throw new InputError(`${LABEL[k]} cannot be negative.`, ['A capacitance is 0 or more. Leave the box blank for none.']);
  if (s.solveFor !== 'cpm' && !(s.cpm > 0)) throw new InputError('Capacitance per length must be more than 0.', ['Every cable has capacitance between its conductors; enter the data-sheet value.']);
  if (s.solveFor !== 'len' && !(s.len > 0)) throw new InputError('Cable length must be more than 0.', ['Enter the cable length; for no cable use a few millimetres.']);

  const l = pickup ? s.lpu : 0;
  const cFix = (pickup ? s.cpu ?? 0 : 0) + (s.cin ?? 0);
  const circ = (c: number): Circuit => ({ rs: s.rs, l, c, rl: s.rl });
  if (!pickup && s.rs === 0) return idealSource(s, cFix);

  // ── solve
  // f₋₃dB(C) falls monotonically for a line source. For a pickup a little capacitance can first raise it (the
  // resonance lifts the response before the roll-off), so the largest cable capacitance that still meets the
  // target lies on the falling side, beyond the maximum of f₋₃dB(C).
  const best = bestCable(circ, cFix);
  if (s.solveFor === 'fc') s.fc = f3db(circ(cFix + s.cpm * s.len));
  else {
    if (!(s.fc > 0)) throw new InputError('Upper −3 dB frequency must be more than 0.', ['The bandwidth you need is a frequency above 0 Hz, such as 20 kHz.']);
    if (s.fc > best.f) {
      const noCable = best.c === 0;
      const bestAs = s.solveFor === 'len' ? `about ${si(best.c / s.cpm, 'm', 3)} of this cable` : `about ${fmtCpm(best.c / s.len)} over this length`;
      return failReport(ID, noCable ? `Even with no cable the −3 dB frequency is only ${fmtF(best.f)}, below the target (${fmtF(s.fc)}).` : `No cable reaches the target (${fmtF(s.fc)}): the highest −3 dB frequency is ${fmtF(best.f)}, with ${bestAs}.`, [
        pickup
          ? 'Without a cable the bandwidth is set by the pickup inductance and resistance against the load and the pickup and input capacitance. A cable adds capacitance: a little can lift the response through the pickup resonance, more always lowers the bandwidth.'
          : 'Without a cable the bandwidth is set by the source resistance and the input capacitance. A cable only adds capacitance, which lowers the bandwidth further.',
        `Lower the target below ${fmtF(best.f)}, or ${pickup ? 'raise the load resistance or use a lower-inductance pickup' : 'lower the source resistance or the input capacitance'}.`,
      ], { solveFor: s.solveFor });
    }
    const cCable = cableFor(circ, cFix, best.c, s.fc);
    // a target so high that even the shortest cable (1 mm) or the lowest capacitance (0.001 pF/m) misses it
    const cMin = s.solveFor === 'len' ? s.cpm * 1e-3 : 1e-15 * s.len;
    if (cCable < cMin) {
      const fAt = f3db(circ(cFix + cMin));
      return failReport(ID, s.solveFor === 'len' ? `Even 1 mm of this cable limits the −3 dB frequency to ${fmtF(fAt)}, below the target (${fmtF(s.fc)}).` : `Even 0.001 pF/m over this length limits the −3 dB frequency to ${fmtF(fAt)}, below the target (${fmtF(s.fc)}).`, [
        'The −3 dB frequency falls as the cable capacitance grows; the target needs less capacitance than the smallest cable this page accepts.',
        { eq: 'f_−3dB = 1 / (2π × (R_s ‖ R_L) × C)' },
        `Lower the target to ${fmtF(fAt)} or less, or lower the source resistance.`,
      ], { solveFor: s.solveFor });
    }
    if (s.solveFor === 'len') s.len = cCable / s.cpm;
    else s.cpm = cCable / s.len;
  }

  const cCable = s.cpm * s.len;
  const cTot = cFix + cCable;
  const k = circ(cTot);
  const fc = f3db(k);
  const pk = peak(k);
  const res = resonance(k);
  const at20k = responseDb(k, 20e3);
  const fMax = f3db(circ(cFix));
  // longest run that still reaches 20 kHz at −3 dB
  const len20k = best.f > 20e3 ? cableFor(circ, cFix, best.c, 20e3) / s.cpm : 0;

  const warnings: string[] = [];
  const notes: string[] = [];
  const item = (key: string, label: string, value: number | null, unit: string, display: string, extra: Partial<ResultItem> = {}): ResultItem => ({ key, label, value: value != null && Number.isFinite(value) ? value : null, unit, display, ...extra });
  const results: ResultItem[] = [];
  const solvedNote = s.solveFor !== 'fc' ? { note: `for f₋₃dB = ${fmtF(s.fc)}` } : {};
  if (s.solveFor === 'len') results.push(item('len', 'Longest cable', s.len, 'm', si(s.len, 'm', 4), { symbol: 'ℓ', primary: true, solved: true, ...solvedNote }));
  if (s.solveFor === 'cpm') results.push(item('cpm', 'Highest capacitance per length', s.cpm, 'F/m', fmtCpm(s.cpm), { symbol: 'c', primary: true, solved: true, ...solvedNote }));
  results.push(item('fc', 'Upper −3 dB frequency', fc, 'Hz', fmtF(fc), { symbol: 'f_−3dB', primary: true, solved: s.solveFor === 'fc', tone: fc < 20e3 ? 'warn' : '', note: pickup ? 'above the resonant peak' : '1/(2π·(R_s ‖ R_L)·C)' }));
  if (pickup) results.push(item('fPeak', 'Resonant peak', pk?.f ?? null, 'Hz', pk ? `${fmtF(pk.f)} (${fmtDb(pk.db)})` : 'none (damped)', { symbol: 'f_pk', primary: true, note: res ? `Q = ${res.q.toPrecision(3)}` : '' }));
  results.push(
    item('cTotal', 'Total capacitance', cTot, 'F', si(cTot, 'F', 4), { symbol: 'C', primary: true, note: `cable ${si(cCable, 'F', 3)}` }),
    item('at20k', 'Response at 20 kHz', at20k, 'dB', fmtDb(at20k), { primary: true, tone: at20k < -3 ? 'warn' : '', note: 'relative to the low-frequency level' }),
  );
  const gc = 'Circuit';
  results.push(
    item('cCable', 'Cable capacitance', cCable, 'F', si(cCable, 'F', 4), { symbol: 'c·ℓ', group: gc, note: `${fmtCpm(s.cpm)} × ${si(s.len, 'm', 4)}` }),
    item('dcGain', 'Low-frequency level', dcGainDb(k), 'dB', fmtDb(dcGainDb(k)), { group: gc, note: 'R_L/(R_s + R_L)' }),
    item('fNoCable', '−3 dB frequency with no cable', fMax, 'Hz', fmtF(fMax), { group: gc }),
    item('len20k', 'Longest cable for −3 dB at 20 kHz', len20k, 'm', len20k === 0 ? '— (below 20 kHz even with no cable)' : Number.isFinite(len20k) ? si(len20k, 'm', 4) : '> 1 F of cable', { group: gc }),
  );
  if (!pickup) results.push(item('tau', 'Time constant', (s.rs * s.rl) / (s.rs + s.rl) * cTot, 's', si(((s.rs * s.rl) / (s.rs + s.rl)) * cTot, 's', 4), { symbol: 'τ', group: gc, note: '(R_s ‖ R_L)·C' }));
  if (res) results.push(
    item('fn', 'Undamped resonance', res.fn, 'Hz', fmtF(res.fn), { symbol: 'f_n', group: gc, note: '√((1 + R_s/R_L)/(L·C))/2π' }),
    item('q', 'Quality factor', res.q, '', res.q.toPrecision(4), { symbol: 'Q', group: gc }),
  );

  // ── validity and advice
  const fTop = Math.max(fc, 20e3);
  const lambda = (C0 * VF) / fTop;
  if (s.len > lambda / 10) warnings.push(`The cable (${si(s.len, 'm', 3)}) is longer than a tenth of a wavelength at ${fmtF(fTop)} (${si(lambda / 10, 'm', 3)}): it no longer acts as one lumped capacitance, and its inductance and termination matter. Treat it as a transmission line.`);
  if (!pickup && fc < 20e3) warnings.push(`The −3 dB point (${fmtF(fc)}) is inside the audio band. Use a shorter or lower-capacitance cable, or drive it from a lower source impedance (a buffer): the bandwidth scales as 1/(R_s·C).`);
  if (pickup && pk && pk.db > 0.5) notes.push(`The cable capacitance tunes the pickup: its response peaks ${fmtDb(pk.db)} at ${fmtF(pk.f)} and falls at 12 dB/octave above. More cable lowers the peak frequency; a lower load resistance damps it.`);
  if (pickup && fc < 20e3) notes.push('A passive pickup always rolls off within the audio band; the cable sets where. A buffer or active DI at the guitar end removes the cable from the tuning.');
  if (s.rs > s.rl) notes.push(`The source resistance is larger than the load: the low-frequency level is already ${fmtDb(dcGainDb(k))}.`);
  notes.push('Lumped model: the cable is one shunt capacitance; its series resistance and inductance are ignored, which is accurate while the run is far shorter than a wavelength.');

  return {
    calc: ID,
    ok: true,
    solveFor: s.solveFor,
    results,
    graphs: graphs(s, circ, cFix, fc),
    tables: [],
    warnings,
    notes,
    summary: `${pickup ? 'Pickup' : 'Line source'} · ${si(s.len, 'm', 3)} at ${fmtCpm(s.cpm)} · C = ${si(cTot, 'F', 3)} · f₋₃dB = ${fmtF(fc)}`,
    details: { cCable, cTot, fc, peak: pk, resonance: res, at20k, len20k, fNoCable: fMax },
  };
}

function graphs(s: CableState, circ: (c: number) => Circuit, cFix: number, fc: number): GraphSpec[] {
  const mults = [0.5, 1, 2, 4];
  const cols = ['#4f8a8b', '#1f4e5f', '#c47b17', '#8b1e1e'];
  const fHi = Math.min(1e9, Math.max(200e3, 3 * f3db(circ(cFix + s.cpm * s.len * 0.5))));
  const fs = logspace(10, fHi, 400);
  const lenLabel = (m: number) => `${+(s.len * m).toPrecision(3)} m`;
  const resp: GraphSpec = {
    id: 'response',
    title: 'Frequency response for a few cable lengths',
    subtitle: 'relative to the low-frequency level',
    x: { label: 'Frequency', unit: 'Hz', log: true },
    y: [{ id: 'db', label: 'Response', unit: 'dB' }],
    series: [
      ...(cFix > 0 || s.source === 'pickup' ? [{ label: 'No cable', x: fs, y: fs.map((f) => Math.max(-60, responseDb(circ(cFix), f))), axis: 'db', width: 1.2, color: '#9a8f7a', dash: [2, 3] }] : []),
      ...mults.map((m, i) => ({ label: `${lenLabel(m)}${m === 1 ? ' (this cable)' : ''}`, x: fs, y: fs.map((f) => Math.max(-60, responseDb(circ(cFix + s.cpm * s.len * m), f))), axis: 'db', width: m === 1 ? 2.4 : 1.4, color: cols[i] })),
    ],
    hlines: [{ value: -3, label: '−3 dB', axis: 'db', color: '#8b1e1e', dash: [4, 3] }],
    vlines: [{ value: 20e3, label: '20 kHz', color: '#9a8f7a', dash: [3, 3] }],
    markers: Number.isFinite(fc) ? [{ x: fc, y: -3, axis: 'db', label: `f₋₃dB ${si(fc, 'Hz', 3)}`, color: '#1f4e5f' }] : [],
  };
  const ls = logspace(Math.max(1e-3, s.len / 30), Math.min(1e5, s.len * 30), 200);
  const vsLen: GraphSpec = {
    id: 'bandwidth',
    title: '−3 dB frequency versus cable length',
    x: { label: 'Cable length', unit: 'm', log: true },
    y: [{ id: 'f', label: 'f₋₃dB', unit: 'Hz', log: true }],
    series: [{ label: `${fmtCpm(s.cpm)}`, x: ls, y: ls.map((len) => f3db(circ(cFix + s.cpm * len))), axis: 'f', width: 2.2, color: '#1f4e5f' }],
    hlines: [{ value: 20e3, label: '20 kHz', axis: 'f', color: '#8b1e1e', dash: [4, 3] }],
    markers: Number.isFinite(fc) ? [{ x: s.len, y: fc, axis: 'f', label: `${si(s.len, 'm', 3)}, ${si(fc, 'Hz', 3)}`, color: '#8b1e1e' }] : [],
  };
  return [resp, vsLen];
}

export const def: CalcDef<CableState> = {
  id: ID,
  version: '0.1.1',
  method: 'Lumped cable capacitance c·ℓ (data-sheet c) with the source resistance (and pickup inductance) and the load: H = 1/(A + jωB − ω²D); exact −3 dB frequency from the quadratic in ω², first-order RC 1/(2π(R_s‖R_L)C) for a line source, second-order resonance for a pickup (Alexander & Sadiku ch. 14). Length or capacitance for a target bandwidth by Brent root-finding on the same forward equation.',
  fields,
  defaults,
  sync: (s) => {
    const c = CABLES[s.cable];
    if (c && Math.abs(s.cpm / c.cpm - 1) > 1e-9) s.cable = 'custom';
  },
  solve: {
    default: 'fc',
    analysis: 'fc',
    // Harness note: for a heavily loaded pickup f₋₃dB(C) rises then falls, so one bandwidth has two cable lengths;
    // the solver deliberately returns the longer one ("longest cable"). A round trip from a state on the rising
    // side therefore returns a different, longer length — legitimate, not a bug.
    options: [
      { key: 'fc', label: '−3 dB frequency of this cable' },
      { key: 'len', label: 'Longest cable for a target bandwidth' },
      { key: 'cpm', label: 'Highest capacitance per metre for a target bandwidth' },
    ],
  },
  compute,
  examples: [
    { id: 'guitar', label: 'Guitar pickup (2.5 H, 6 kΩ) into 6 m of GS-6 and a 200 kΩ load', state: defaults() },
    { id: 'guitar-long', label: 'Same pickup on a 20 m run of Mogami W2524', state: { ...defaults(), cable: 'w2524', cpm: 130e-12, len: 20 } },
    { id: 'line-snake', label: 'Line output, 100 Ω, into a 100 m Belden 8451 balanced snake', state: { solveFor: 'fc', source: 'line', rs: 100, rsUnit: 'Ω', cable: 'b8451b', cpm: CABLES.b8451b.cpm, cpmUnit: 'pF/m', len: 100, lenUnit: 'm', rl: 10e3, rlUnit: 'kΩ', cin: null, fcUnit: 'kHz' } },
    { id: 'valve-max-len', label: 'Valve preamp output (50 kΩ): longest W2524 run for 20 kHz', state: { solveFor: 'len', source: 'line', rs: 50e3, rsUnit: 'kΩ', cable: 'w2524', cpm: 130e-12, cpmUnit: 'pF/m', len: 3, lenUnit: 'm', rl: 1e6, rlUnit: 'MΩ', cin: null, fc: 20e3, fcUnit: 'kHz' } },
    { id: 'pedal-hiz', label: 'Hi-Z effect output (10 kΩ) into 5 m: highest pF/m for 100 kHz', state: { solveFor: 'cpm', source: 'line', rs: 10e3, rsUnit: 'kΩ', cable: 'custom', cpm: 100e-12, cpmUnit: 'pF/m', len: 5, lenUnit: 'm', rl: 1e6, rlUnit: 'MΩ', cin: null, fc: 100e3, fcUnit: 'kHz' } },
  ],
};
