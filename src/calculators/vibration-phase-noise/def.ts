/** Vibration-induced phase noise — calculator definition (inputs, solve-for, report). DOM-free. */

import type { CalcDef, CalcReport, ErrorDetailItem, GraphSpec, ResultItem, TableSpec } from '@/core/calc/types';
import { InputError, emptyReport, errorReport, failReport } from '@/core/calc/types';
import type { FieldSpec } from '@/core/form/form';
import { si } from '@/core/units';
import { U_FREQ } from '@/core/unitsets';
import { type PnPoint, levelAt } from '../phase-noise-to-jitter/model';
import { type PsdPoint, besselJ, modIndex, psdAt, psdMoment, randomL, sineSpur } from './model';

export const ID = 'rf/vibration-phase-noise';

export type SolveKey = 'spur' | 'pn' | 'gamma' | 'amp' | 'psd';
const SOLVES: SolveKey[] = ['spur', 'pn', 'gamma', 'amp', 'psd'];

export interface VibState {
  solveFor: SolveKey;
  f0: number;
  f0Unit: string;
  /** frequency multiplication factor after the oscillator */
  mult: number;
  /** acceleration sensitivity, 1/g */
  gamma: number;
  gammaUnit: string;
  vib: 'sine' | 'random';
  /** sine amplitude, g */
  amp: number;
  ampForm: 'pk' | 'rms';
  fv: number;
  fvUnit: string;
  psdMode: 'flat' | 'points';
  /** flat PSD, g²/Hz */
  psd: number;
  fLo: number;
  fLoUnit: string;
  fHi: number;
  fHiUnit: string;
  psdPts: PsdPoint[];
  /** offset at which the random-vibration phase noise is read */
  fm: number;
  fmUnit: string;
  /** sinusoidal: first sideband pair, dBc (result, or the target when solving) */
  spur: number;
  /** random: phase noise at f_m, dBc/Hz (result, or the target when solving) */
  pn: number;
  useStatic: boolean;
  staticPts: PnPoint[];
}

const U_GAMMA: Record<string, number> = { 'ppb/g': 1e-9, 'ppt/g': 1e-12, 'ppm/g': 1e-6 };

/** A 100 MHz OCXO of 1 ppb/g on a platform with 0.04 g²/Hz random vibration from 20 Hz to 2 kHz. */
export const defaults = (): VibState => ({
  solveFor: 'pn',
  f0: 100e6,
  f0Unit: 'MHz',
  mult: 1,
  gamma: 1e-9,
  gammaUnit: 'ppb/g',
  vib: 'random',
  amp: 1,
  ampForm: 'pk',
  fv: 100,
  fvUnit: 'Hz',
  psdMode: 'flat',
  psd: 0.04,
  fLo: 20,
  fLoUnit: 'Hz',
  fHi: 2000,
  fHiUnit: 'Hz',
  psdPts: [
    { f: 15, g: 0.01 },
    { f: 100, g: 0.04 },
    { f: 1000, g: 0.04 },
    { f: 2000, g: 0.01 },
  ],
  fm: 100,
  fmUnit: 'Hz',
  spur: -60,
  pn: -77,
  useStatic: true,
  staticPts: [
    { f: 1, l: -95 },
    { f: 10, l: -125 },
    { f: 100, l: -148 },
    { f: 1e3, l: -160 },
    { f: 10e3, l: -168 },
    { f: 100e3, l: -170 },
  ],
});

const fF = (f: number) => si(f, 'Hz', 4);
const SUP = '⁰¹²³⁴⁵⁶⁷⁸⁹';
/** Plain number for 0.001 … 99 999, else m×10ⁿ (3 significant digits). */
export function sci(x: number): string {
  if (x === 0 || (Math.abs(x) >= 1e-3 && Math.abs(x) < 1e5)) return String(+x.toPrecision(4));
  const [m, e] = x.toExponential(2).split('e');
  return `${+m}×10${(+e < 0 ? '⁻' : '') + String(Math.abs(+e)).replace(/\d/g, (d) => SUP[+d])}`;
}
const ppb = (g: number) => `${sci(g * 1e9)} ppb/g`;

const bandOf = (s: VibState): PsdPoint[] =>
  s.psdMode === 'flat' ? [{ f: s.fLo, g: s.psd }, { f: s.fHi, g: s.psd }] : [...(s.psdPts ?? [])].sort((a, b) => a.f - b.f).filter((p, i, a) => i === 0 || !(p.f === a[i - 1].f && p.g === a[i - 1].g));

/** Keep the unknown and the read-out offset meaningful when the vibration type or PSD form changes. */
function fixSolve(s: any): void {
  // a solved Γ is shown in the ppm/ppb/ppt unit that reads 0.1 … 9999 (these are not SI prefixes, so the core cannot)
  if (s.solveFor === 'gamma' && s.gamma > 0 && U_GAMMA[s.gammaUnit]) {
    const shown = s.gamma / U_GAMMA[s.gammaUnit];
    if (!(shown >= 0.1 && shown < 1e4)) {
      const best = Object.keys(U_GAMMA).find((u) => s.gamma / U_GAMMA[u] >= 0.1 && s.gamma / U_GAMMA[u] < 1e4);
      if (best) s.gammaUnit = best;
    }
  }
  if (s.vib === 'random' && (s.solveFor === 'amp' || s.solveFor === 'spur')) s.solveFor = 'pn';
  if (s.vib === 'sine' && (s.solveFor === 'psd' || s.solveFor === 'pn')) s.solveFor = 'spur';
  if (s.psdMode === 'points' && s.solveFor === 'psd') s.solveFor = 'pn';
}
/** After a vibration-type or PSD-form switch the read-out offset moves into the band (its geometric centre). */
function fmIntoBand(s: any): void {
  if (s.vib !== 'random') return;
  const pts = bandOf(s);
  if (pts.length && pts[0].f > 0 && (s.fm < pts[0].f || s.fm > pts[pts.length - 1].f)) {
    s.fm = +Math.sqrt(pts[0].f * pts[pts.length - 1].f).toPrecision(3);
    s.fmUnit = s.fm >= 1e3 ? 'kHz' : 'Hz';
  }
}
function setVib(v: string, s: any): void {
  s.vib = v;
  fixSolve(s);
  fmIntoBand(s);
}

const fields: FieldSpec[] = [
  {
    kind: 'section',
    title: 'Oscillator',
    fields: [
      { kind: 'number', key: 'f0', symbol: 'f₀', label: 'Oscillator frequency', units: U_FREQ, unitKey: 'f0Unit', min: 1e3, max: 1e12, help: 'Output frequency of the crystal or other oscillator that is shaken.' },
      { kind: 'number', key: 'mult', symbol: 'N', label: 'Multiplication', min: 1e-6, max: 1e6, help: 'Frequency multiplication after the oscillator (a PLL locked to it inside its bandwidth, or a multiplier chain): the output is N·f₀ and every level rises by 20·log₁₀ N. 1 for the oscillator itself; below 1 for a divider.' },
      { kind: 'number', key: 'gamma', symbol: 'Γ', label: 'g-sensitivity', units: U_GAMMA, unitKey: 'gammaUnit', min: 1e-15, max: 1e-3, solvable: true, help: 'Acceleration sensitivity Δf/f per g along the vibration (the magnitude of the Γ vector for the worst direction). SC-cut OCXOs 0.1–1 ppb/g, AT-cut XOs and TCXOs 1–5 ppb/g, MEMS 0.1–1 ppb/g. When solved: the largest Γ that meets the level.' },
    ],
  },
  {
    kind: 'section',
    title: 'Vibration',
    fields: [
      { kind: 'select', key: 'vib', label: 'Vibration type', options: [{ value: 'random', label: 'Random (PSD)' }, { value: 'sine', label: 'Sinusoidal' }], apply: setVib, help: 'Sinusoidal vibration (a fan, a motor, a rotor) makes discrete sidebands at ±f_v; random vibration (vehicles, aircraft) raises the phase-noise floor across its band.' },
      { kind: 'number', key: 'amp', symbol: 'A', label: 'Amplitude', suffix: 'g', min: 1e-6, max: 1e4, solvable: true, visible: (s) => s.vib === 'sine', help: 'Acceleration amplitude of the sine. When solved: the largest amplitude that meets the level.' },
      { kind: 'select', key: 'ampForm', label: 'Amplitude is', options: [{ value: 'pk', label: 'Peak' }, { value: 'rms', label: 'RMS (× √2)' }], visible: (s) => s.vib === 'sine', help: 'The formulas use the peak acceleration; an rms figure is multiplied by √2.' },
      { kind: 'number', key: 'fv', symbol: 'f_v', label: 'Vibration frequency', units: U_FREQ, unitKey: 'fvUnit', min: 1e-3, max: 1e7, visible: (s) => s.vib === 'sine', help: 'Frequency of the sinusoidal vibration; the sidebands sit at this offset from the carrier.' },
      { kind: 'select', key: 'psdMode', label: 'PSD given as', options: [{ value: 'flat', label: 'Flat level over a band' }, { value: 'points', label: 'Frequency / PSD points' }], apply: (v, s) => { s.psdMode = v; fixSolve(s); fmIntoBand(s); }, visible: (s) => s.vib === 'random', help: 'A flat acceleration PSD between two frequencies, or a profile of points joined by straight lines on log-log axes (constant dB/octave slopes, as in test standards).' },
      { kind: 'number', key: 'psd', symbol: 'G', label: 'Acceleration PSD', suffix: 'g²/Hz', min: 1e-12, max: 1e4, solvable: true, visible: (s) => s.vib === 'random' && s.psdMode === 'flat', help: 'One-sided acceleration spectral density. When solved: the largest PSD that meets the level at the read-out offset.' },
      { kind: 'number', key: 'fLo', symbol: 'f_1', label: 'Band from', units: U_FREQ, unitKey: 'fLoUnit', min: 1e-3, max: 1e7, visible: (s) => s.vib === 'random' && s.psdMode === 'flat' },
      { kind: 'number', key: 'fHi', symbol: 'f_2', label: 'Band to', units: U_FREQ, unitKey: 'fHiUnit', min: 1e-3, max: 1e7, visible: (s) => s.vib === 'random' && s.psdMode === 'flat' },
      {
        kind: 'list',
        key: 'psdPts',
        visible: (_s, root) => root.vib === 'random' && root.psdMode === 'points',
        itemTitle: (it) => `${si(Number(it.f), 'Hz', 3)}`,
        addLabel: '+ Add point',
        minItems: 2,
        maxItems: 16,
        variant: 'sub',
        create: (prev) => (prev ? { f: Math.min(Number(prev.f) * 2, 1e7), g: Number(prev.g) } : { f: 100, g: 0.01 }),
        fields: [
          { kind: 'number', key: 'f', symbol: 'f', label: 'Frequency', unit: 'Hz', min: 1e-3, max: 1e7 },
          { kind: 'number', key: 'g', symbol: 'G', label: 'PSD', suffix: 'g²/Hz', min: 1e-12, max: 1e4 },
        ],
      },
      { kind: 'number', key: 'fm', symbol: 'f_m', label: 'Read-out offset', units: U_FREQ, unitKey: 'fmUnit', min: 1e-3, max: 1e7, visible: (s) => s.vib === 'random', help: 'Offset from the carrier at which the vibration-induced phase noise is given (and the target applies when solving). It must lie inside the vibration band.' },
    ],
  },
  {
    kind: 'section',
    title: 'Result and comparison',
    fields: [
      { kind: 'number', key: 'spur', symbol: 'ℒ(f_v)', label: 'Sideband level', suffix: 'dBc', min: -400, max: 400, solvable: true, visible: (s) => s.vib === 'sine', help: 'Level of each sideband of the first pair, at ±f_v, relative to the carrier. Solved by default; type a spec here and click ◎ on Γ or the amplitude.' },
      { kind: 'number', key: 'pn', symbol: 'ℒ_v(f_m)', label: 'Phase noise at f_m', suffix: 'dBc/Hz', min: -400, max: 400, solvable: true, visible: (s) => s.vib === 'random', help: 'Phase noise the vibration adds at the read-out offset. Solved by default; type a spec here and click ◎ on Γ or the PSD.' },
      { kind: 'toggle', key: 'useStatic', label: 'Static phase noise', on: 'Yes', off: 'No', help: 'Enter the oscillator’s phase noise at rest to see how much the vibration degrades it.' },
      {
        kind: 'list',
        key: 'staticPts',
        visible: (_s, root) => !!root.useStatic,
        itemTitle: (it) => `${si(Number(it.f), 'Hz', 3)} offset`,
        addLabel: '+ Add point',
        minItems: 1,
        maxItems: 16,
        variant: 'sub',
        create: (prev) => (prev ? { f: Math.min(Number(prev.f) * 10, 1e9), l: Number(prev.l) } : { f: 100, l: -140 }),
        fields: [
          { kind: 'number', key: 'f', symbol: 'f_m', label: 'Offset', unit: 'Hz', min: 1e-3, max: 1e9 },
          { kind: 'number', key: 'l', symbol: 'ℒ', label: 'Phase noise', suffix: 'dBc/Hz', min: -250, max: 0 },
        ],
      },
    ],
  },
];

function finite(name: string, v: unknown): number {
  if (typeof v !== 'number' || !Number.isFinite(v)) throw new InputError(`${name} is not a number.`, [`${name} needs a finite number.`]);
  return v;
}

const SINE_WHY = 'A crystal’s frequency shifts in proportion to the acceleration on it. A sinusoidal vibration therefore frequency-modulates the oscillator and puts a pair of sidebands at ± the vibration frequency:';
const SINE_EQ = { eq: 'ℒ(f_v) = 20 log₁₀(Γ × A × f₀ / (2 f_v))' };
const RAND_WHY = 'Random vibration modulates the frequency with noise, which shows up as phase noise across the vibration band, falling 20 dB per decade for a flat acceleration PSD:';
const RAND_EQ = { eq: 'ℒ(f) = 20 log₁₀(Γ × f₀ × √(2 G(f)) / (2 f))' };

export function compute(st: VibState): CalcReport {
  try {
    return run(st);
  } catch (e) {
    return { ...errorReport(ID, e), solveFor: st.solveFor };
  }
}

function run(st: VibState): CalcReport {
  const s: VibState = { ...st, psdPts: (st.psdPts ?? []).map((p) => ({ ...p })), staticPts: (st.staticPts ?? []).map((p) => ({ ...p })) };
  const solving = s.solveFor;
  if (!SOLVES.includes(solving)) throw new InputError(`Unknown solve-for choice "${String(solving)}".`, ['Click ◎ beside the vibration level, Γ, the amplitude or the PSD.']);
  if (solving === 'spur' && s.vib !== 'sine') throw new InputError('The sideband level applies to sinusoidal vibration only.', ['With random vibration the result is a phase-noise density; solve for the phase noise at the read-out offset instead.']);
  if (solving === 'pn' && s.vib !== 'random') throw new InputError('The phase-noise density applies to random vibration only.', ['With sinusoidal vibration the result is a pair of discrete sidebands; solve for the sideband level instead.']);
  if (s.vib !== 'sine' && s.vib !== 'random') throw new InputError('The vibration must be sinusoidal or random.', ['Choose the vibration type in the Vibration section.']);
  if (solving === 'amp' && s.vib !== 'sine') throw new InputError('The amplitude can only be solved for with sinusoidal vibration.', ['Random vibration is described by its PSD; solve for the PSD (flat level) or for Γ instead.']);
  if (solving === 'psd' && !(s.vib === 'random' && s.psdMode === 'flat')) throw new InputError('The PSD can only be solved for with a flat random-vibration level.', ['A profile of points has no single level to solve for. Switch the PSD to a flat level, or solve for Γ.']);
  const f0 = finite('Oscillator frequency', s.f0);
  const mult = finite('Multiplication', s.mult);
  if (!(f0 > 0)) throw new InputError('Oscillator frequency must be more than 0.', [SINE_WHY, SINE_EQ]);
  if (!(mult > 0)) throw new InputError('Multiplication must be more than 0.', ['N is the factor by which the oscillator frequency is multiplied (or divided, below 1) before the output.']);
  const fo = f0 * mult;
  if (solving !== 'gamma' && !(finite('g-sensitivity', s.gamma) > 0)) throw new InputError('g-sensitivity must be more than 0.', ['Every crystal resonator shifts frequency under acceleration; the best SC-cut parts reach about 0.1 ppb/g.']);
  const isLevel = solving === 'spur' || solving === 'pn';
  if (!isLevel) finite(s.vib === 'sine' ? 'Sideband level' : 'Phase noise at f_m', s.vib === 'sine' ? s.spur : s.pn);
  const noSol = (msg: string, detail: ErrorDetailItem[]) => failReport(ID, msg, detail, { solveFor: solving });
  const lim = { gamma: [1e-15, 1e-3], amp: [1e-6, 1e4], psd: [1e-12, 1e4] } as const;
  const out = (k: 'gamma' | 'amp' | 'psd', v: number, name: string, show: (x: number) => string, eq: ErrorDetailItem, why: string): CalcReport | null =>
    v >= lim[k][0] * (1 - 1e-9) && v <= lim[k][1] * (1 + 1e-9) ? null : noSol(`The ${name} would be ${show(v)}, outside the range this calculator accepts (${show(lim[k][0])} to ${show(lim[k][1])}).`, [why, eq, 'To fix it, check the vibration level target and the other inputs for a slip.']);

  const report: CalcReport = { ...emptyReport(ID), solveFor: solving };
  const R: ResultItem[] = [];
  const item = (key: string, label: string, value: number | null, unit: string, display: string, extra: Partial<ResultItem> = {}): ResultItem => ({ key, label, value, unit, display, ...extra });
  const W = report.warnings;
  let staticAt: number | null = null;
  let staticPts: PnPoint[] | null = null;
  if (s.useStatic) {
    if (!s.staticPts.length) throw new InputError('The static phase-noise list has no points.', ['Add at least one offset and level of the oscillator at rest, or switch the comparison off.']);
    s.staticPts.forEach((p, i) => {
      finite(`Static point ${i + 1} offset`, p.f);
      finite(`Static point ${i + 1} phase noise`, p.l);
      if (!(p.f > 0)) throw new InputError(`Static point ${i + 1} offset must be more than 0.`, ['Offsets are measured from the carrier and plotted on a log axis, so they must be positive.']);
    });
    staticPts = [...s.staticPts].sort((a, b) => a.f - b.f).filter((p, i, a) => i === 0 || !(p.f === a[i - 1].f && p.l === a[i - 1].l));
    for (let i = 1; i < staticPts.length; i++) if (!(staticPts[i].f > staticPts[i - 1].f)) throw new InputError(`Two static points have the same offset (${fF(staticPts[i].f)}).`, ['Each offset can have only one level. Remove one of them or correct its offset.']);
  }
  // static profile scaled to the output frequency
  const staticOut = (f: number) => (staticPts ? levelAt(staticPts, f) + 20 * Math.log10(mult) : null);

  let sigmaPhi: number;
  let readF: number;
  if (s.vib === 'sine') {
    const fv = finite('Vibration frequency', s.fv);
    if (!(fv > 0)) throw new InputError('Vibration frequency must be more than 0.', [SINE_WHY, SINE_EQ]);
    if (s.ampForm !== 'pk' && s.ampForm !== 'rms') throw new InputError('The amplitude must be peak or rms.', ['Choose whether the amplitude is a peak or an rms value.']);
    const k = s.ampForm === 'rms' ? Math.SQRT2 : 1;
    if (solving !== 'amp' && !(finite('Amplitude', s.amp) > 0)) throw new InputError('Amplitude must be more than 0.', [SINE_WHY, SINE_EQ]);
    if (solving === 'gamma') {
      const g = (2 * fv * 10 ** (s.spur / 20)) / (k * s.amp * fo);
      const bad = out('gamma', g, 'g-sensitivity', ppb, SINE_EQ, SINE_WHY);
      if (bad) return bad;
      s.gamma = g;
    } else if (solving === 'amp') {
      const a = (2 * fv * 10 ** (s.spur / 20)) / (k * s.gamma * fo);
      const bad = out('amp', a, 'amplitude', (x) => `${sci(x)} g`, SINE_EQ, SINE_WHY);
      if (bad) return bad;
      s.amp = a;
    }
    const apk = k * s.amp;
    const beta = modIndex(s.gamma, apk, fo, fv);
    const L = sineSpur(s.gamma, apk, fo, fv);
    if (solving === 'spur') s.spur = L;
    readF = fv;
    sigmaPhi = beta / Math.SQRT2;
    const df = s.gamma * apk * fo;
    const solvedItem: Record<string, ResultItem> = {
      spur: item('spur', 'Sideband level', L, 'dBc', `${L.toFixed(2)} dBc`, { symbol: 'ℒ(f_v)', note: `at ±${fF(fv)} from ${fF(fo)}` }),
      gamma: item('gamma', 'Max g-sensitivity', s.gamma, '1/g', ppb(s.gamma), { symbol: 'Γ', note: `for sidebands at ${s.spur} dBc` }),
      amp: item('amp', 'Max amplitude', s.amp, 'g', `${+s.amp.toPrecision(4)} g ${s.ampForm}`, { symbol: 'A', note: `for sidebands at ${s.spur} dBc` }),
    };
    R.push({ ...solvedItem[solving], solved: true, primary: true });
    if (solving !== 'spur') R.push(item('levelAt', 'Sideband level', L, 'dBc', `${L.toFixed(2)} dBc`, { symbol: 'ℒ(f_v)', group: 'Sidebands' }));
    R.push(item('dfPk', 'Peak frequency deviation', df, 'Hz', fF(df), { symbol: 'Δf', primary: true, note: `Γ·A_pk·N·f₀ · ${(df / fo * 1e9).toPrecision(3)} ppb` }));
    R.push(item('beta', 'Modulation index', beta, 'rad', beta.toPrecision(4), { symbol: 'β', primary: true, note: 'Δf / f_v' }));
    if (beta <= 10) {
      const j0 = besselJ(0, beta);
      for (let n = 1; n <= 3; n++) {
        const jn = besselJ(n, beta);
        const lv = 20 * Math.log10(Math.abs(jn));
        R.push(item(`sb${n}`, `Sideband ${n} (exact)`, Number.isFinite(lv) ? lv : null, 'dBc', Number.isFinite(lv) ? `${lv.toFixed(2)} dBc` : '— (Bessel zero)', { symbol: `J_${n}(β)`, group: 'Sidebands', note: `at ±${fF(n * fv)}` }));
      }
      const lc = 20 * Math.log10(Math.abs(j0));
      R.push(item('carrier', 'Carrier (exact)', Number.isFinite(lc) ? lc : null, 'dBc', Number.isFinite(lc) ? `${lc.toFixed(3)} dBc` : '— (Bessel zero)', { symbol: 'J_0(β)', group: 'Sidebands', note: 'relative to the unmodulated carrier' }));
      report.tables.push(sidebandTable(beta, fv));
    }
    if (beta > 0.2) W.push(`The modulation index is ${beta.toPrecision(3)} rad: the small-index level (${L.toFixed(1)} dBc) no longer equals the first sideband; use the exact Bessel levels${beta > 10 ? ' (too large an index to list here)' : ' in the Sidebands group and the Tables tab'}. Higher sidebands are strong too.`);
    const st = staticOut(fv);
    if (st != null) {
      staticAt = st;
      R.push(item('staticAt', 'Static ℒ at f_v', st, 'dBc/Hz', `${st.toFixed(1)} dBc/Hz`, { group: 'Comparison', note: 'at rest, at the output frequency' }), item('above', 'Spur above static noise', L - st, 'dB', `${(L - st).toFixed(1)} dB`, { group: 'Comparison', tone: L > st ? 'warn' : '', note: 'spur (dBc) vs density (dBc/Hz): as seen in a 1 Hz RBW' }));
    }
  } else {
    if (s.psdMode !== 'flat' && s.psdMode !== 'points') throw new InputError('The PSD must be a flat level or a list of points.', ['Choose how the vibration PSD is given.']);
    if (s.psdMode === 'flat') {
      finite('Band from', s.fLo);
      finite('Band to', s.fHi);
      if (!(s.fLo > 0)) throw new InputError('The lower band frequency must be more than 0.', [RAND_WHY, RAND_EQ]);
      if (!(s.fHi > s.fLo)) throw new InputError(`The upper band frequency (${fF(s.fHi)}) must be above the lower one (${fF(s.fLo)}).`, ['The PSD is flat between the two frequencies. To fix it, swap them or raise the upper one.']);
      if (solving !== 'psd' && !(finite('Acceleration PSD', s.psd) > 0)) throw new InputError('Acceleration PSD must be more than 0.', [RAND_WHY, RAND_EQ]);
    } else {
      if (s.psdPts.length < 2) throw new InputError('A PSD profile needs at least two points.', ['The points mark the corners of the vibration spectrum; the band runs from the first to the last.']);
      s.psdPts.forEach((p, i) => {
        finite(`PSD point ${i + 1} frequency`, p.f);
        finite(`PSD point ${i + 1} level`, p.g);
        if (!(p.f > 0) || !(p.g > 0)) throw new InputError(`PSD point ${i + 1} needs a frequency and a level above 0.`, ['Both axes of a vibration profile are logarithmic, so every point needs a positive frequency and PSD.']);
      });
      const sp = [...s.psdPts].sort((a, b) => a.f - b.f).filter((p, i, a) => i === 0 || !(p.f === a[i - 1].f && p.g === a[i - 1].g));
      if (sp.length < 2) throw new InputError('A PSD profile needs at least two different points.', ['The points mark the corners of the vibration spectrum; the band runs from the first to the last. Change the frequency of the copied point.']);
      for (let i = 1; i < sp.length; i++) if (!(sp[i].f > sp[i - 1].f)) throw new InputError(`Two PSD points have the same frequency (${fF(sp[i].f)}).`, ['Each frequency can have only one PSD level. Remove one of them or correct its frequency.']);
    }
    const fm = finite('Read-out offset', s.fm);
    let pts = bandOf(s);
    if (!(fm >= pts[0].f && fm <= pts[pts.length - 1].f))
      throw new InputError(`The read-out offset (${fF(fm)}) is outside the vibration band (${fF(pts[0].f)} – ${fF(pts[pts.length - 1].f)}).`, [RAND_WHY, RAND_EQ, 'Outside its band the vibration has no energy, so it adds no phase noise there. To fix it, choose an offset inside the band (the phase noise is highest at its low end).']);
    if (solving === 'psd') {
      const g = 2 * ((fm * 10 ** (s.pn / 20)) / (s.gamma * fo)) ** 2;
      const bad = out('psd', g, 'acceleration PSD', (x) => `${sci(x)} g²/Hz`, RAND_EQ, RAND_WHY);
      if (bad) return bad;
      s.psd = g;
      pts = bandOf(s);
    }
    const G = psdAt(pts, fm);
    if (solving === 'gamma') {
      const g = (2 * fm * 10 ** (s.pn / 20)) / (fo * Math.sqrt(2 * G));
      const bad = out('gamma', g, 'g-sensitivity', ppb, RAND_EQ, RAND_WHY);
      if (bad) return bad;
      s.gamma = g;
    }
    const L = randomL(s.gamma, fo, G, fm);
    if (solving === 'pn') s.pn = L;
    readF = fm;
    const gRms = Math.sqrt(psdMoment(pts, 0));
    sigmaPhi = s.gamma * fo * Math.sqrt(psdMoment(pts, -2));
    const solvedItem: Record<string, ResultItem> = {
      pn: item('pn', 'Phase noise from vibration', L, 'dBc/Hz', `${L.toFixed(2)} dBc/Hz`, { symbol: 'ℒ_v(f_m)', note: `at ${fF(fm)} offset, ${fF(fo)} carrier` }),
      gamma: item('gamma', 'Max g-sensitivity', s.gamma, '1/g', ppb(s.gamma), { symbol: 'Γ', note: `for ${s.pn} dBc/Hz at ${fF(fm)}` }),
      psd: item('psd', 'Max acceleration PSD', s.psd, 'g²/Hz', `${+s.psd.toPrecision(4)} g²/Hz`, { symbol: 'G', note: `for ${s.pn} dBc/Hz at ${fF(fm)}` }),
    };
    R.push({ ...solvedItem[solving], solved: true, primary: true });
    if (solving !== 'pn') R.push(item('levelAt', 'Phase noise from vibration', L, 'dBc/Hz', `${L.toFixed(2)} dBc/Hz`, { symbol: 'ℒ_v(f_m)', group: 'Vibration' }));
    R.push(item('gRms', 'Vibration level', gRms, 'g', `${gRms.toPrecision(4)} g rms`, { symbol: 'g_rms', primary: true, note: `√∫G df, ${fF(pts[0].f)} – ${fF(pts[pts.length - 1].f)}` }));
    R.push(item('dfRms', 'RMS frequency deviation', s.gamma * fo * gRms, 'Hz', fF(s.gamma * fo * gRms), { symbol: 'Δf_rms', group: 'Vibration', note: 'Γ·N·f₀·g_rms' }), item('gAt', 'PSD at read-out offset', G, 'g²/Hz', `${+G.toPrecision(4)} g²/Hz`, { symbol: 'G(f_m)', group: 'Vibration' }));
    const st = staticOut(fm);
    if (st != null) {
      staticAt = st;
      const tot = 10 * Math.log10(10 ** (st / 10) + 10 ** (L / 10));
      R.push(
        item('staticAt', 'Static ℒ at f_m', st, 'dBc/Hz', `${st.toFixed(1)} dBc/Hz`, { group: 'Comparison', note: 'at rest, at the output frequency' }),
        item('total', 'Total under vibration', tot, 'dBc/Hz', `${tot.toFixed(1)} dBc/Hz`, { group: 'Comparison' }),
        item('degr', 'Degradation', tot - st, 'dB', `${(tot - st).toFixed(1)} dB`, { group: 'Comparison', tone: tot - st > 3 ? 'warn' : '', note: 'total − static' }),
      );
    }
    report.tables.push(psdTable(pts, s.gamma, fo, staticOut));
  }
  const jit = sigmaPhi / (2 * Math.PI * fo);
  R.push(
    item('phiRms', 'RMS phase from vibration', sigmaPhi, 'rad', `${sigmaPhi.toPrecision(4)} rad (${((sigmaPhi * 180) / Math.PI).toPrecision(3)}°)`, { symbol: 'σ_φ', group: 'Integrated', note: s.vib === 'sine' ? 'β/√2' : 'over the vibration band' }),
    item('jitter', 'RMS jitter from vibration', jit, 's', si(jit, 's', 4), { symbol: 'σ_t', primary: true, note: 'integrated, independent of N' }),
    item('fout', 'Output frequency', fo, 'Hz', fF(fo), { symbol: 'N·f₀', group: 'Integrated', note: mult !== 1 ? `+${(20 * Math.log10(mult)).toFixed(2)} dB from N` : '' }),
  );
  report.results = R;
  if (sigmaPhi > 0.5 && s.vib === 'random') W.push(`The integrated phase from the vibration (${sigmaPhi.toFixed(2)} rad rms) is not small: ℒ ≈ S_φ/2 overstates the close-in noise and the carrier itself collapses into a broad line. The levels are upper bounds; reduce Γ or isolate the oscillator.`);
  if (staticAt != null && (report.results.find((x) => x.key === 'degr')?.value as number) > 20) W.push('The vibration raises the phase noise by more than 20 dB: a better resting oscillator would not help. Use a lower-Γ part (SC-cut, Γ-compensated) or mechanical isolation.');
  report.notes.push('Γ is taken along the vibration direction; for a three-axis vibration use the magnitude of the Γ vector (worst case).');
  report.notes.push('Mechanical resonances of the crystal mount or the board multiply Γ by their Q near the resonance; measure Γ across the vibration band if a resonance is likely.');
  if (mult !== 1) report.notes.push(`A multiplier or a PLL inside its loop bandwidth raises every level by 20·log₁₀ N = ${(20 * Math.log10(mult)).toFixed(2)} dB; outside the PLL bandwidth its own VCO sets the noise.`);

  report.summary = s.vib === 'sine' ? `${ppb(s.gamma)} at ${fF(fo)}, ${+(s.amp).toPrecision(3)} g ${s.ampForm} at ${fF(s.fv)} → sidebands ${s.spur.toFixed(1)} dBc` : `${ppb(s.gamma)} at ${fF(fo)} → ℒ(${fF(readF)}) = ${s.pn.toFixed(1)} dBc/Hz from vibration`;
  report.details = { fo, sigmaPhi, jitter: jit, level: s.vib === 'sine' ? s.spur : s.pn, readF, staticAt, pts: s.vib === 'random' ? bandOf(s) : null, gamma: s.gamma };
  report.graphs = graphs(s, fo, staticOut);
  return report;
}

function sidebandTable(beta: number, fv: number): TableSpec {
  const rows = Array.from({ length: 6 }, (_, n) => {
    const j = besselJ(n, beta);
    return { n, f: n * fv, j, db: 20 * Math.log10(Math.abs(j)) };
  });
  return {
    id: 'sidebands',
    title: 'Sinusoidal FM sidebands (exact)',
    columns: [
      { key: 'n', label: 'Order n' },
      { key: 'f', label: 'Offset ±n·f_v', unit: 'Hz' },
      { key: 'j', label: 'J_n(β)' },
      { key: 'db', label: 'Level', unit: 'dBc' },
    ],
    rows,
    display: rows.map((r) => ({ n: String(r.n), f: fF(r.f), j: r.j.toPrecision(5), db: Number.isFinite(r.db) ? r.db.toFixed(2) : '(zero)' })),
    note: 'Levels relative to the unmodulated carrier: 20·log₁₀|J_n(β)|. n = 0 is the remaining carrier. For small β, J₁ ≈ β/2.',
  };
}

function psdTable(pts: PsdPoint[], gamma: number, fo: number, staticOut: (f: number) => number | null): TableSpec {
  const rows = pts.map((p) => {
    const l = randomL(gamma, fo, p.g, p.f);
    const st = staticOut(p.f);
    return { f: p.f, g: p.g, l, st: st ?? '', d: st == null ? '' : 10 * Math.log10(10 ** (st / 10) + 10 ** (l / 10)) - st };
  });
  return {
    id: 'profile',
    title: 'Phase noise at the PSD corners',
    columns: [
      { key: 'f', label: 'Offset', unit: 'Hz' },
      { key: 'g', label: 'PSD', unit: 'g²/Hz' },
      { key: 'l', label: 'ℒ from vibration', unit: 'dBc/Hz' },
      { key: 'st', label: 'Static ℒ', unit: 'dBc/Hz' },
      { key: 'd', label: 'Degradation', unit: 'dB' },
    ],
    rows,
    display: rows.map((r) => ({ f: fF(r.f), g: String(+r.g.toPrecision(4)), l: r.l.toFixed(1), st: typeof r.st === 'number' ? r.st.toFixed(1) : '—', d: typeof r.d === 'number' ? r.d.toFixed(1) : '—' })),
    note: 'ℒ = 20·log₁₀(Γ·N·f₀·√(2G)/(2f)) at each corner of the vibration profile; static levels at the output frequency.',
  };
}

function logspace(a: number, b: number, n: number): number[] {
  return Array.from({ length: n }, (_, i) => (i === n - 1 ? b : a * (b / a) ** (i / (n - 1))));
}

function graphs(s: VibState, fo: number, staticOut: (f: number) => number | null): GraphSpec[] {
  if (s.vib === 'sine') {
    const k = s.ampForm === 'rms' ? Math.SQRT2 : 1;
    const lo = Math.min(1, s.fv / 10);
    const hi = Math.max(1e4, s.fv * 10);
    const fs = logspace(lo, hi, 161);
    const series = [{ label: 'Sideband level vs f_v (dBc)', x: fs, y: fs.map((f) => sineSpur(s.gamma, k * s.amp, fo, f)), axis: 'l', width: 2.2, color: '#1f4e5f' }];
    if (staticOut(1) != null) series.push({ label: 'Static ℒ (dBc/Hz)', x: fs, y: fs.map((f) => staticOut(f)!), axis: 'l', width: 1.6, color: '#9a8f7a' });
    return [
      {
        id: 'spur',
        title: 'Sideband vs vibration frequency',
        subtitle: `Same amplitude at every frequency: −20 dB/decade (small index)`,
        x: { label: 'Vibration frequency / offset', unit: 'Hz', log: true },
        y: [{ id: 'l', label: 'Level', unit: 'dBc' }],
        series,
        vlines: [{ value: s.fv, label: `f_v ${si(s.fv, 'Hz', 3)}`, color: '#4f8a8b' }],
        markers: [{ x: s.fv, y: s.spur, axis: 'l', label: `${s.spur.toFixed(1)} dBc` }],
        legend: 'below',
      },
    ];
  }
  const pts = bandOf(s);
  const lo = pts[0].f;
  const hi = pts[pts.length - 1].f;
  const fs = logspace(lo, hi, 161);
  const lv = fs.map((f) => randomL(s.gamma, fo, psdAt(pts, f), f));
  const series = [{ label: 'From vibration', x: fs, y: lv, axis: 'l', width: 2.2, color: '#c47b17' }];
  if (staticOut(1) != null) {
    const wide = logspace(Math.min(lo / 10, 1), Math.max(hi * 10, 1e5), 201);
    series.push({ label: 'Static (at rest)', x: wide, y: wide.map((f) => staticOut(f)!), axis: 'l', width: 1.6, color: '#9a8f7a' });
    series.push({ label: 'Total under vibration', x: fs, y: fs.map((f, i) => 10 * Math.log10(10 ** (staticOut(f)! / 10) + 10 ** (lv[i] / 10))), axis: 'l', width: 2.2, color: '#1f4e5f' });
  }
  return [
    {
      id: 'phase-noise',
      title: 'Phase noise under vibration',
      subtitle: `ℒ(f) at ${si(fo, 'Hz', 4)} from the random vibration${staticOut(1) != null ? ', against the oscillator at rest' : ''}`,
      x: { label: 'Offset from carrier', unit: 'Hz', log: true },
      y: [{ id: 'l', label: 'ℒ(f)', unit: 'dBc/Hz' }],
      series,
      vlines: [{ value: s.fm, label: `f_m ${si(s.fm, 'Hz', 3)}`, color: '#4f8a8b' }],
      markers: [{ x: s.fm, y: s.pn, axis: 'l', label: `${s.pn.toFixed(1)} dBc/Hz` }],
      legend: 'below',
    },
    {
      id: 'psd',
      title: 'Vibration PSD',
      subtitle: 'Acceleration spectral density, log-log between the points',
      x: { label: 'Frequency', unit: 'Hz', log: true },
      y: [{ id: 'g', label: 'PSD', unit: 'g²/Hz', log: true }],
      series: [{ label: 'G(f)', x: fs, y: fs.map((f) => psdAt(pts, f)), axis: 'g', width: 2.2, color: '#1f4e5f' }],
      vlines: [{ value: s.fm, label: `f_m`, color: '#4f8a8b' }],
    },
  ];
}

export const def: CalcDef<VibState> = {
  id: ID,
  version: '0.1.0',
  method: 'Δf/f = Γ·a (Filler, IEEE T-UFFC 1988); sinusoidal: ℒ(f_v) = 20 log₁₀(Γ A f₀/(2 f_v)) dBc with exact Bessel J_n(β) sidebands, β = Γ A f₀/f_v; random: ℒ(f) = 20 log₁₀(Γ f₀ √(2G(f))/(2f)) dBc/Hz (both reproduced from the CTS white paper “Vibration Induced Phase Noise in Quartz Oscillators”); +20 log₁₀ N for multiplication; integrated σ_φ² = (Γ N f₀)² ∫G/f² df.',
  fields,
  defaults,
  solve: {
    options: [
      { key: 'spur', label: 'Sideband level (sine)' },
      { key: 'pn', label: 'Phase noise (random)' },
      { key: 'gamma', label: 'g-sensitivity' },
      { key: 'amp', label: 'Sine amplitude' },
      { key: 'psd', label: 'Acceleration PSD' },
    ],
    default: 'pn',
    analysis: (s) => (s.vib === 'sine' ? 'spur' : 'pn'),
  },
  load: (raw) => {
    const d = defaults();
    if (!raw || typeof raw !== 'object') return d;
    const s = { ...d, ...(raw as object) } as VibState;
    if (!SOLVES.includes(s.solveFor)) s.solveFor = s.vib === 'sine' ? 'spur' : 'pn';
    if (s.vib !== 'sine' && s.vib !== 'random') s.vib = 'random';
    if (s.psdMode !== 'flat' && s.psdMode !== 'points') s.psdMode = 'flat';
    if (s.ampForm !== 'pk' && s.ampForm !== 'rms') s.ampForm = 'pk';
    if (!Array.isArray(s.psdPts) || s.psdPts.length < 2) s.psdPts = d.psdPts;
    if (!Array.isArray(s.staticPts) || !s.staticPts.length) s.staticPts = d.staticPts;
    s.useStatic = !!s.useStatic;
    fixSolve(s);
    for (const k of Object.keys(d) as (keyof VibState)[]) if (typeof d[k] === 'number' && (typeof s[k] !== 'number' || !Number.isFinite(s[k] as number))) (s as any)[k] = d[k];
    return s;
  },
  sync: fixSolve,
  compute,
  examples: [
    { id: 'default', label: '100 MHz OCXO, 1 ppb/g, 0.04 g²/Hz random vibration 20 Hz – 2 kHz', state: defaults() },
    { id: 'cts-sine', label: 'CTS paper: 200 MHz, 1 ppb/g, 1 g at 100 Hz → −60 dBc sidebands', state: { ...defaults(), solveFor: 'spur', vib: 'sine', f0: 200e6, f0Unit: 'MHz', mult: 1, gamma: 1e-9, gammaUnit: 'ppb/g', amp: 1, ampForm: 'pk', fv: 100, fvUnit: 'Hz', useStatic: false } },
    { id: 'cts-random', label: 'CTS paper: 10 MHz, 1 ppb/g, 0.1 g²/Hz → −73 dBc/Hz at 10 Hz', state: { ...defaults(), solveFor: 'pn', vib: 'random', psdMode: 'flat', f0: 10e6, f0Unit: 'MHz', mult: 1, gamma: 1e-9, gammaUnit: 'ppb/g', psd: 0.1, fLo: 1, fLoUnit: 'Hz', fHi: 10e3, fHiUnit: 'kHz', fm: 10, fmUnit: 'Hz', useStatic: false } },
    { id: 'radar-x10', label: 'X-band LO: 100 MHz OCXO ×100, fan at 120 Hz, Γ for −70 dBc', state: { ...defaults(), solveFor: 'gamma', vib: 'sine', f0: 100e6, f0Unit: 'MHz', mult: 100, gammaUnit: 'ppb/g', amp: 0.1, ampForm: 'pk', fv: 120, fvUnit: 'Hz', spur: -70, useStatic: true } },
    { id: 'profile', label: 'Vehicle profile from points, 1 ppb/g at 100 MHz', state: { ...defaults(), solveFor: 'pn', vib: 'random', psdMode: 'points', f0: 100e6, f0Unit: 'MHz', mult: 1, gamma: 1e-9, gammaUnit: 'ppb/g', fm: 300, fmUnit: 'Hz', useStatic: true } },
  ],
};
