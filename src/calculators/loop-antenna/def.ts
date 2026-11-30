/** Small (magnetic) loop antenna — calculator definition (inputs, solve-for, report). DOM-free. */

import { brent } from '@/core/calc/solve';
import type { CalcDef, CalcReport, GraphSpec, ResultItem } from '@/core/calc/types';
import { InputError, failReport } from '@/core/calc/types';
import type { FieldSpec } from '@/core/form/form';
import { si } from '@/core/units';
import { U_CAP, U_COND, U_FREQ, U_LEN, withDefault } from '@/core/unitsets';
import { MATERIALS } from '@/calculators/dipole-antenna/def';
import { C0, calcLoop, matchedBw, type LoopInputs, type Shape } from './model';

export interface LoopState {
  solveFor: 'c' | 'f';
  shape: Shape;
  size: number;
  sizeUnit: string;
  f: number;
  fUnit: string;
  d: number;
  dUnit: string;
  n: number;
  pitch: number;
  pitchUnit: string;
  material: string;
  sigma: number;
  sigmaUnit: string;
  prox: number;
  c: number;
  cUnit: string;
  qc: number;
  p: number;
}

export const defaults = (): LoopState => ({
  solveFor: 'c',
  shape: 'circle',
  size: 1,
  sizeUnit: 'm',
  f: 7.1e6,
  fUnit: 'MHz',
  d: 22e-3,
  dUnit: 'mm',
  n: 1,
  pitch: 66e-3,
  pitchUnit: 'mm',
  material: 'Copper',
  sigma: 5.8e7,
  sigmaUnit: 'MS/m',
  prox: 0,
  c: 100e-12,
  cUnit: 'pF',
  qc: 5000,
  p: 100,
});

const multi = (_s: unknown, r: any) => (r as LoopState).n > 1;

const fields: FieldSpec[] = [
  {
    kind: 'section',
    title: 'Loop',
    fields: [
      {
        kind: 'select',
        key: 'shape',
        label: 'Shape',
        options: [
          { value: 'circle', label: 'Circle' },
          { value: 'square', label: 'Square' },
        ],
      },
      { kind: 'number', key: 'size', symbol: 'D', label: 'Diameter or side', units: withDefault(U_LEN, 'm'), unitKey: 'sizeUnit', min: 1e-3, max: 100, help: 'Loop diameter (circle, centre of the conductor) or side length (square). The radiation resistance grows with the area squared.' },
      { kind: 'number', key: 'f', symbol: 'f', label: 'Frequency', units: U_FREQ, unitKey: 'fUnit', solvable: true, min: 1, max: 1e10, help: 'Operating frequency. When solved: the frequency at which the loop resonates with the tuning capacitor C.' },
    ],
  },
  {
    kind: 'section',
    title: 'Conductor',
    fields: [
      { kind: 'number', key: 'd', symbol: 'd', label: 'Conductor diameter', units: withDefault(U_LEN, 'mm'), unitKey: 'dUnit', min: 1e-5, max: 1, help: 'Outer diameter of the tube or wire. The loss resistance falls in proportion to it, so transmitting loops use thick tubing.' },
      { kind: 'number', key: 'n', symbol: 'N', label: 'Turns', integer: true, min: 1, max: 100, help: 'Number of turns. R_r grows with N² and the loss with N, so more turns help a loop that is small for its frequency.' },
      { kind: 'number', key: 'pitch', symbol: 'p', label: 'Turn spacing', units: withDefault(U_LEN, 'mm'), unitKey: 'pitchUnit', visible: multi, min: 1e-5, max: 10, help: 'Centre-to-centre spacing of the turns along the loop axis. Closer turns raise the inductance and the proximity loss.' },
      { kind: 'number', key: 'prox', symbol: 'R_p/R_0', label: 'Proximity factor', visible: multi, min: 0, max: 10, help: 'Extra loss from the turns crowding each other’s current, as a fraction of the skin-effect loss (R_p/R₀ from Smith 1972, plotted in Balanis §5.2 against spacing/wire diameter). 0 ignores it.' },
      {
        kind: 'select',
        key: 'material',
        label: 'Conductor',
        options: Object.keys(MATERIALS),
        apply: (v, s) => {
          const m = MATERIALS[v];
          if (m) s.sigma = m;
        },
      },
      { kind: 'number', key: 'sigma', symbol: 'σ', label: 'Conductivity', units: U_COND, unitKey: 'sigmaUnit', min: 1e4, max: 1e9, limitNote: 'Metals range from about 1 MS/m (stainless steel) to 63 MS/m (silver); copper is 58 MS/m.', help: 'Sets the skin-effect loss, which usually dominates a small loop.' },
    ],
  },
  {
    kind: 'section',
    title: 'Tuning & power',
    fields: [
      { kind: 'number', key: 'c', symbol: 'C', label: 'Tuning capacitor', units: U_CAP, unitKey: 'cUnit', solvable: true, min: 1e-15, max: 1e-3, help: 'Capacitor across the gap that resonates the loop inductance. When solved: the value for resonance at f. Stray and self-capacitance of the loop are not included.' },
      { kind: 'number', key: 'qc', symbol: 'Q_C', label: 'Capacitor Q', min: 1, max: 1e7, limitNote: 'A capacitor’s Q is its reactance divided by its series loss resistance; 1 would be as lossy as it is reactive.', help: 'Unloaded Q of the tuning capacitor at f; its loss X_C/Q_C adds to the loop. Vacuum and air variables are high; take the value from the data sheet.' },
      { kind: 'number', key: 'p', symbol: 'P', label: 'Transmit power', unit: 'W', min: 0, max: 1e5, help: 'Power delivered to the tuned loop. Sets the loop current and the voltage across the capacitor (0 for a receive-only loop).' },
    ],
  },
];

const LABEL = { size: 'Diameter or side', f: 'Frequency', d: 'Conductor diameter', n: 'Turns', pitch: 'Turn spacing', prox: 'Proximity factor', sigma: 'Conductivity', c: 'Tuning capacitor', qc: 'Capacitor Q', p: 'Transmit power' } as const;
const fmtLen = (m: number) => si(m, 'm', 4);

const inputsOf = (s: LoopState, f: number): LoopInputs => ({ f, shape: s.shape, size: s.size, d: s.d, n: s.n, pitch: s.pitch, sigma: s.sigma, prox: s.n > 1 ? s.prox : 0 });

/** Frequency at which ωL(f) = 1/(ωC); L depends on f only through the small internal inductance. */
function resonantF(s: LoopState): number {
  const g = (f: number) => {
    const o = calcLoop(inputsOf(s, f));
    return o.xl - 1 / (2 * Math.PI * f * s.c);
  };
  const lExt = calcLoop(inputsOf(s, 1e6)).lExt;
  const f0 = 1 / (2 * Math.PI * Math.sqrt(lExt * s.c));
  let lo = f0 / 2;
  let hi = f0 * 1.01;
  while (g(lo) > 0) lo /= 2;
  while (g(hi) < 0) hi *= 2;
  return brent(g, lo, hi, f0 * 1e-13);
}

export function compute(st: LoopState): CalcReport {
  for (const k of Object.keys(LABEL) as (keyof typeof LABEL)[]) {
    if (typeof st[k] !== 'number' || !Number.isFinite(st[k])) throw new InputError(`${LABEL[k]} is not a number.`, [`${LABEL[k]} needs a finite number, such as 7.1M, 1 or 22m.`]);
  }
  if (!(st.size > 0)) throw new InputError('Diameter or side must be more than 0.', ['The loop’s area sets its radiation resistance. A loop of zero size encloses no magnetic flux and radiates nothing.']);
  if (!(st.d > 0)) throw new InputError('Conductor diameter must be more than 0.', ['The current flows on the surface of the conductor; a conductor of zero thickness would have infinite resistance and inductance.']);
  if (st.solveFor !== 'f' && !(st.f > 0)) throw new InputError('Frequency must be more than 0.', ['The frequency sets the wavelength, and a small loop’s radiation resistance depends on its size in wavelengths. At 0 Hz nothing radiates.']);
  if (st.solveFor !== 'c' && !(st.c > 0)) throw new InputError('Tuning capacitor must be more than 0.', ['The capacitor resonates the loop inductance; with no capacitance there is no resonance.']);
  if (!(st.sigma > 0)) throw new InputError('Conductivity must be more than 0.', ['The conductivity sets the skin-effect loss. Copper is 58 MS/m, aluminium 35 MS/m.']);
  if (!(st.n >= 1) || !Number.isInteger(st.n)) throw new InputError('Turns must be a whole number of at least 1.', ['A loop has one or more complete turns of conductor.']);
  if (st.d >= st.size / 4)
    throw new InputError(`The conductor diameter (${si(st.d, 'm', 3)}) must be much smaller than the loop size (${fmtLen(st.size)}).`, [
      'The inductance formulas treat the conductor as thin compared with the loop: the current runs round a ring much larger than the tube it flows in. A conductor a quarter of the loop size or more is a thick ring, not a loop, and the formulas fail.',
      `Check the units (mm, not m). Transmitting loops typically use tubing about 1/50 of the loop diameter; use a conductor well below ${si(st.size / 10, 'm', 3)}.`,
    ]);
  if (st.n > 1 && st.pitch < st.d)
    throw new InputError(`The turn spacing (${si(st.pitch, 'm', 3)}) cannot be less than the conductor diameter (${si(st.d, 'm', 3)}).`, [
      'The spacing is measured from the centre of one turn to the centre of the next, so turns closer than one conductor diameter would overlap.',
      `To fix it, set the spacing to at least ${si(st.d, 'm', 3)} (close-wound); two to three diameters keeps the proximity loss down.`,
    ]);

  const s: LoopState = { ...st };
  const calc = 'antenna/loop-antenna';
  const warnings: string[] = [];
  const notes: string[] = [];
  const report: CalcReport = { calc, ok: true, solveFor: s.solveFor, results: [], graphs: [], tables: [], warnings, notes };

  if (s.solveFor === 'f') s.f = resonantF(s);
  const o = calcLoop(inputsOf(s, s.f));
  const lenL = o.len / o.lambda;
  if (lenL > 0.5) {
    const SMALL = 'A small (magnetic) loop carries the same current all the way round. That holds only while the total conductor length is a small part of a wavelength; near half a wavelength the winding resonates on its own (self-resonance) and the current varies strongly along it, so the lumped inductance and the tuning capacitor no longer describe it.';
    if (s.solveFor === 'f') {
      // the user entered C, not f: say how much capacitance keeps the resonance where the loop is still small
      const fMax = (0.5 * C0) / o.len;
      const cMin = 1 / (2 * Math.PI * fMax * calcLoop(inputsOf(s, fMax)).xl);
      return failReport(calc, `The tuning capacitor (${si(s.c, 'F', 3)}) is too small for this loop: use at least ${si(cMin, 'F', 3)}.`, [
        SMALL,
        `With ${si(s.c, 'F', 3)} the loop would resonate at ${si(s.f, 'Hz', 4)}, where its ${fmtLen(o.len)} of conductor is ${lenL.toPrecision(3)} wavelengths long. This calculator stops at half a wavelength of conductor (${si(fMax, 'Hz', 4)} for this loop).`,
        `To fix it, use a tuning capacitor of at least ${si(cMin, 'F', 3)}, or more turns or a bigger loop for higher inductance.`,
      ], { solveFor: s.solveFor });
    }
    const maxPerim = (0.5 * o.lambda) / s.n;
    const maxSize = s.shape === 'circle' ? maxPerim / Math.PI : maxPerim / 4;
    throw new InputError(`The loop is too large for ${si(s.f, 'Hz', 4)}: its conductor is ${lenL.toPrecision(3)} wavelengths long.`, [
      SMALL,
      { eq: `N × perimeter / λ = ${s.n} × ${fmtLen(o.perim)} / ${fmtLen(o.lambda)} = ${lenL.toPrecision(3)}` },
      `This calculator stops at 0.5 λ of conductor. At this frequency that means a ${s.shape === 'circle' ? 'diameter' : 'side'} below ${fmtLen(maxSize)} with ${s.n} turn${s.n > 1 ? 's' : ''}. Use a smaller loop or fewer turns, or a large-loop (resonant) model.`,
    ]);
  }
  const omega = 2 * Math.PI * s.f;
  if (s.solveFor === 'c') s.c = 1 / (omega * o.xl);
  const xc = 1 / (omega * s.c);
  const rc = xc / s.qc;
  const rTot = o.rr + o.rLoss + rc;
  const eff = o.rr / rTot;
  const q = o.xl / rTot;
  const bw2 = matchedBw(q, 2);
  const bwHalf = 2 / q;
  const iRms = Math.sqrt(s.p / rTot);
  const vcRms = iRms * xc;
  const vcPk = Math.SQRT2 * vcRms;
  const gain = 1.5 * eff;

  // ── validity
  if (lenL > 0.1) warnings.push(`The conductor is ${lenL.toFixed(3)} λ long (above λ/10): the current is no longer uniform round the loop, so R_r and the efficiency are optimistic estimates and the loop’s self-capacitance lowers the tuning capacitance needed. Treat results above about λ/4 with caution.`);
  if (o.skinDepth > s.d / 6) warnings.push(`Skin depth ${si(o.skinDepth, 'm', 3)} is not small compared with the conductor radius; the loss resistance and internal inductance are approximate.`);
  if (s.size / s.d < 10) warnings.push(`D/d = ${(s.size / s.d).toFixed(1)}: a fat conductor for the loop size. The thin-conductor inductance formula loses accuracy below about 10.`);
  if (s.n > 1 && s.prox === 0) notes.push('Proximity loss is ignored (factor 0). Closely spaced turns crowd the current and raise the loss; enter R_p/R₀ from Smith’s curves (Balanis §5.2) for spacings under about three conductor diameters.');
  if (eff < 0.01) notes.push(`Less than 1 % efficient: the loop is very small for this frequency (normal for receive loops, where the signal-to-noise ratio rather than efficiency matters).`);

  const item = (key: string, label: string, value: number | null, unit: string, display: string, extra: Partial<ResultItem> = {}): ResultItem => ({ key, label, value, unit, display, ...extra });
  const pct = (x: number) => (x >= 0.1 ? `${(x * 100).toFixed(1)} %` : `${(x * 100).toPrecision(3)} %`);
  const primary: ResultItem[] = [];
  if (s.solveFor === 'c') primary.push(item('c', 'Tuning capacitor', s.c, 'F', si(s.c, 'F', 4), { symbol: 'C', solved: true, primary: true, note: `X_C = ${si(xc, 'Ω', 4)}` }));
  else primary.push(item('f', 'Resonant frequency', s.f, 'Hz', si(s.f, 'Hz', 5), { symbol: 'f', solved: true, primary: true, note: `with C = ${si(s.c, 'F', 4)}` }));
  primary.push(item('eff', 'Efficiency', eff, '', pct(eff), { symbol: 'η', primary: true, note: `gain ${(10 * Math.log10(gain)).toFixed(1)} dBi` }));
  primary.push(item('rr', 'Radiation resistance', o.rr, 'Ω', si(o.rr, 'Ω', 4), { symbol: 'R_r', primary: true, note: `loss ${si(o.rLoss + rc, 'Ω', 3)}` }));
  primary.push(item('bw2', 'Bandwidth (SWR ≤ 2)', bw2 * s.f, 'Hz', si(bw2 * s.f, 'Hz', 3), { symbol: 'BW', primary: true, note: `matched · Q = ${q.toFixed(0)}` }));
  primary.push(item('vcPk', 'Capacitor voltage', vcPk, 'V', si(vcPk, 'V', 3), { symbol: 'V_C,pk', primary: true, note: `peak at ${si(s.p, 'W', 3)} · I = ${si(iRms, 'A', 3)} (rms)` }));

  const rest: ResultItem[] = [
    item('lambda', 'Wavelength', o.lambda, 'm', fmtLen(o.lambda), { symbol: 'λ', group: 'Size' }),
    item('perim', s.shape === 'circle' ? 'Circumference' : 'Perimeter', o.perim, 'm', fmtLen(o.perim), { symbol: 'C_loop', group: 'Size', note: `${(o.perim / o.lambda).toFixed(4)} λ` }),
    item('lenL', 'Conductor length / λ', lenL, '', lenL.toFixed(4), { symbol: 'Nℓ/λ', group: 'Size', note: 'small loop below 0.1', tone: lenL > 0.1 ? 'warn' : '' }),
    item('area', 'Area', o.area, 'm²', si(o.area, 'm²', 4), { symbol: 'S', group: 'Size' }),
    item('rLoss', 'Conductor loss', o.rLoss, 'Ω', si(o.rLoss, 'Ω', 4), { symbol: 'R_loss', group: 'Resistance', note: s.n > 1 && s.prox > 0 ? `skin ${si(o.rSkin, 'Ω', 3)} × (1 + ${s.prox})` : 'skin effect' }),
    item('rc', 'Capacitor loss', rc, 'Ω', si(rc, 'Ω', 4), { symbol: 'R_C', group: 'Resistance' }),
    item('rTot', 'Total resistance', rTot, 'Ω', si(rTot, 'Ω', 4), { symbol: 'R_tot', group: 'Resistance', note: 'what the coupling network must match' }),
    item('skinDepth', 'Skin depth', o.skinDepth, 'm', si(o.skinDepth, 'm', 3), { symbol: 'δ', group: 'Resistance' }),
    item('lTot', 'Inductance', o.lTot, 'H', si(o.lTot, 'H', 4), { symbol: 'L', group: 'Tuning', note: `external ${si(o.lExt, 'H', 4)} + internal ${si(o.lInt, 'H', 3)}` }),
    item('xl', 'Inductive reactance', o.xl, 'Ω', si(o.xl, 'Ω', 4), { symbol: 'X_L', group: 'Tuning' }),
    item('q', 'Quality factor', q, '', q.toFixed(1), { symbol: 'Q', group: 'Tuning', note: 'X_L / R_tot' }),
    item('bwHalf', 'Half-power bandwidth', bwHalf * s.f, 'Hz', si(bwHalf * s.f, 'Hz', 3), { symbol: 'BW_3dB', group: 'Tuning', note: 'matched, 2f/Q' }),
    item('iRms', 'Loop current', iRms, 'A', si(iRms, 'A', 3), { symbol: 'I', group: 'Power', note: 'rms' }),
    item('vcRms', 'Capacitor voltage (rms)', vcRms, 'V', si(vcRms, 'V', 3), { symbol: 'V_C', group: 'Power' }),
    item('gain', 'Gain', 10 * Math.log10(gain), 'dBi', `${(10 * Math.log10(gain)).toFixed(2)} dBi`, { symbol: 'G', group: 'Power', note: 'D = 1.5 (1.76 dBi) × η' }),
  ];
  report.results = [...primary, ...rest];
  report.summary = `${s.n > 1 ? `${s.n}-turn ` : ''}${fmtLen(s.size)} ${s.shape} loop at ${si(s.f, 'Hz', 4)} · C = ${si(s.c, 'F', 3)} · η ${pct(eff)} · BW ${si(bw2 * s.f, 'Hz', 3)}`;
  notes.push(
    'Electrically small loop with a uniform current (Balanis §5.2): R_r depends only on the enclosed area, the directivity is 1.5 and the pattern is that of a magnetic dipole (null along the loop axis).',
    'The tuning capacitance ignores the loop’s own distributed capacitance and the coupling network; expect to need somewhat less in practice.',
  );
  report.details = { ...o, c: s.c, f: s.f, xc, rc, rTot, eff, q, bw2, iRms, vcPk };
  report.graphs = graphs(s);
  return report;
}

function logspace(a: number, b: number, n: number): number[] {
  return Array.from({ length: n }, (_, i) => a * (b / a) ** (i / (n - 1)));
}

function graphs(s: LoopState): GraphSpec[] {
  const perimOf = (size: number) => (s.shape === 'circle' ? Math.PI * size : 4 * size) * s.n;
  // 1) efficiency and tuning capacitance against frequency, up to 0.3 λ of conductor
  const fMax = (0.3 * C0) / perimOf(s.size);
  const fs = logspace(Math.min(s.f, fMax) / 10, Math.max(fMax, s.f * 1.05), 160);
  const eff: number[] = [];
  const cap: number[] = [];
  for (const f of fs) {
    const o = calcLoop(inputsOf(s, f));
    const w = 2 * Math.PI * f;
    const c = 1 / (w * o.xl);
    const r = o.rr + o.rLoss + o.xl / s.qc;
    eff.push((100 * o.rr) / r);
    cap.push(c);
  }
  const g1: GraphSpec = {
    id: 'eff-vs-f',
    title: 'Efficiency & tuning capacitance vs frequency',
    subtitle: `${fmtLen(s.size)} ${s.shape}, d = ${si(s.d, 'm', 3)}, N = ${s.n}`,
    x: { label: 'Frequency', unit: 'Hz', log: true },
    y: [
      { id: 'e', label: 'Efficiency', unit: '%', log: true, min: 1e-4, max: 100 },
      { id: 'c', label: 'Tuning capacitance', unit: 'F', side: 'right', log: true },
    ],
    series: [
      { label: 'η', x: fs, y: eff.map((e) => Math.max(e, 1e-4)), axis: 'e', width: 2.2 },
      { label: 'C', x: fs, y: cap, axis: 'c', color: '#c47b17', width: 1.6, dash: [5, 3] },
    ],
    vlines: [
      { value: s.f, label: `f = ${si(s.f, 'Hz', 3)}` },
      { value: (0.1 * C0) / perimOf(s.size), label: 'λ/10', color: '#8b1e1e', dash: [5, 4] },
    ],
    legend: 'below',
  };
  // 2) efficiency and bandwidth against loop size at f
  const sizeMax = (0.3 * C0) / s.f / ((s.shape === 'circle' ? Math.PI : 4) * s.n);
  const sizes = logspace(Math.max(s.d * 5, sizeMax / 100), Math.max(sizeMax, s.size * 1.05), 140);
  const e2: number[] = [];
  const b2: number[] = [];
  for (const size of sizes) {
    const o = calcLoop({ ...inputsOf(s, s.f), size });
    const r = o.rr + o.rLoss + o.xl / s.qc;
    e2.push(Math.max((100 * o.rr) / r, 1e-4));
    b2.push(matchedBw(o.xl / r, 2) * s.f);
  }
  const g2: GraphSpec = {
    id: 'eff-vs-size',
    title: 'Efficiency & bandwidth vs loop size',
    subtitle: `at ${si(s.f, 'Hz', 4)}, d = ${si(s.d, 'm', 3)}, N = ${s.n}`,
    x: { label: s.shape === 'circle' ? 'Loop diameter' : 'Loop side', unit: 'm', log: true },
    y: [
      { id: 'e', label: 'Efficiency', unit: '%', log: true, min: 1e-4, max: 100 },
      { id: 'b', label: 'Bandwidth (SWR ≤ 2)', unit: 'Hz', side: 'right', log: true },
    ],
    series: [
      { label: 'η', x: sizes, y: e2, axis: 'e', width: 2.2 },
      { label: 'BW', x: sizes, y: b2, axis: 'b', color: '#4f8a8b', width: 1.6, dash: [5, 3] },
    ],
    vlines: [{ value: s.size, label: `D = ${si(s.size, 'm', 3)}` }],
    legend: 'below',
  };
  return [g1, g2];
}

export const def: CalcDef<LoopState> = {
  id: 'antenna/loop-antenna',
  version: '0.1.1',
  method:
    'Electrically small loop with uniform current (Balanis, Antenna Theory §5.2): R_r = (8π³η/3)(NS/λ²)², skin-effect loss (ℓ/πd)R_s(1 + R_p/R₀) with a user proximity factor (Smith 1972), external inductance μ0a[ln(8a/b) − 2] (circle) or from Grover’s parallel-filament mutual inductances (square), turn-to-turn mutual inductance by Maxwell’s coaxial-circle formula, internal inductance R_skin/ω; tuning capacitor for resonance (f solved by Brent), capacitor loss X_C/Q_C, Q = X_L/R_tot, matched SWR bandwidth (s − 1)/(Q√s) (Yaghjian & Best 2005), loop current and capacitor voltage at the given power.',
  fields,
  defaults,
  solve: {
    default: 'c',
    analysis: 'c',
    options: [
      { key: 'c', label: 'Tuning capacitor C for frequency f' },
      { key: 'f', label: 'Resonant frequency f with capacitor C' },
    ],
  },
  compute,
  sync: (s) => {
    const m = MATERIALS[s.material];
    if (m != null && Math.abs(m - s.sigma) > 1) s.material = 'Custom';
  },
  examples: [
    { id: 'tx-40m', label: '40 m transmit loop: 1 m, 22 mm copper tube, 100 W', state: defaults() },
    { id: 'tx-20m', label: '20 m: 0.8 m loop, 22 mm tube, 100 W', state: { ...defaults(), f: 14.2e6, size: 0.8, d: 22e-3 } },
    { id: 'tx-80m', label: '80 m: same 1 m loop at 3.6 MHz (inefficient)', state: { ...defaults(), f: 3.6e6 } },
    { id: 'mw-rx', label: 'Medium-wave receive loop: 0.6 m square, 12 turns', state: { ...defaults(), solveFor: 'c', shape: 'square', size: 0.6, f: 1e6, d: 1e-3, n: 12, pitch: 5e-3, prox: 0, p: 0, qc: 1000 } },
    { id: 'tune-100p', label: 'Where does the 1 m loop tune with 100 pF?', state: { ...defaults(), solveFor: 'f', c: 100e-12, cUnit: 'pF' } },
    { id: 'big-loop', label: 'Edge case: 2 m loop at 14 MHz (above λ/10)', state: { ...defaults(), f: 14.2e6, size: 2, d: 22e-3 } },
  ],
};
