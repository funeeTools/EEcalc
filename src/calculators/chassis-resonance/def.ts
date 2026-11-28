/** Chassis resonance — calculator definition (inputs, solve-for, report). DOM-free. */

import type { CalcDef, CalcReport, ErrorDetailItem, GraphSpec, ResultItem, TableSpec } from '@/core/calc/types';
import { InputError, errorReport } from '@/core/calc/types';
import type { FieldSpec } from '@/core/form/form';
import { si } from '@/core/units';
import { U_FREQ } from '@/core/unitsets';
import { C_LIGHT } from '@/physics/constants';
import { countModes, firstMode, lowestModes, modeFreq, modeName, modeTypes, slotResonance, stitchSpacing, weylCount, type Mode } from './model';

export const ID = 'emc/chassis-resonance';

const U_BOX: Record<string, number> = { mm: 1e-3, cm: 1e-2, m: 1, in: 0.0254 };
const DIMS = ['a', 'b', 'd'] as const;
type Dim = (typeof DIMS)[number];
export type CrMode = 'f1' | Dim;

export interface CrState {
  /** 'f1': resonances of the given box · 'a' | 'b' | 'd': largest dimension whose first mode stays at f₁ */
  solveFor: CrMode;
  a: number;
  aUnit: string;
  b: number;
  bUnit: string;
  d: number;
  dUnit: string;
  er: number;
  /** first (lowest) cavity resonance, Hz: solved in 'f1', the target otherwise */
  f1: number;
  f1Unit: string;
  fMax: number;
  fMaxUnit: string;
  slot: number;
  slotUnit: string;
  stitch: number;
  stitchUnit: string;
}

export const defaults = (): CrState => ({
  solveFor: 'f1',
  a: 0.16,
  aUnit: 'mm',
  b: 0.1,
  bUnit: 'mm',
  d: 0.04,
  dUnit: 'mm',
  er: 1,
  f1: firstMode(0.16, 0.1, 0.04, 1).f, // exact, so ◎ on a dimension from the defaults round-trips headless too
  f1Unit: 'GHz',
  fMax: 1e9,
  fMaxUnit: 'GHz',
  slot: 12e-3,
  slotUnit: 'mm',
  stitch: 12e-3,
  stitchUnit: 'mm',
});

const DIM_LABEL: Record<Dim, string> = { a: 'Width', b: 'Depth', d: 'Height' };
const dimField = (k: Dim, help: string): FieldSpec => ({
  kind: 'number',
  key: k,
  symbol: k,
  label: DIM_LABEL[k],
  units: U_BOX,
  unitKey: `${k}Unit`,
  unitFamily: 'none',
  min: 1e-4,
  max: 100,
  solvable: true,
  solvedWhen: (_s, r) => r.solveFor === k,
  onSolve: (_s, r) => (r.solveFor = k),
  onUnsolve: (_s, r) => (r.solveFor = 'f1'),
  help,
});

const fields: FieldSpec[] = [
  {
    kind: 'section',
    title: 'Enclosure (inside dimensions)',
    fields: [
      dimField('a', 'Inside width (x). Click ◎ to find the largest width that keeps the first resonance at the target f₁.'),
      dimField('b', 'Inside depth (y).'),
      dimField('d', 'Inside height (z). Mode names TE/TM are taken relative to this axis.'),
      { kind: 'number', key: 'er', symbol: 'εᵣ', label: 'Filling permittivity', min: 1, max: 100, limitNote: 'Air is 1; potting compounds are about 3–5. Nothing passive is below 1.', help: 'Relative permittivity of a filling that fills the whole box (air = 1). Resonances fall by √εr. A partly filled box (a PCB, some potting) lies between the empty and the filled values.' },
    ],
  },
  {
    kind: 'section',
    title: 'Resonance',
    fields: [
      { kind: 'number', key: 'f1', symbol: 'f₁', label: 'First resonance', units: U_FREQ, unitKey: 'f1Unit', min: 1e3, max: 1e13, solvable: true, solvedWhen: (_s, r) => r.solveFor === 'f1', onSolve: (_s, r) => (r.solveFor = 'f1'), onUnsolve: (_s, r) => (r.solveFor = 'a'), help: 'Lowest cavity resonance. Click ◎ on a dimension to make this the target: the page finds the largest dimension that keeps the first mode at this frequency.' },
      { kind: 'number', key: 'fMax', symbol: 'f_max', label: 'Highest frequency', units: U_FREQ, unitKey: 'fMaxUnit', min: 1e3, max: 1e12, help: 'Highest frequency of concern: the top of the emissions test range (1 GHz for CISPR 32 class B without higher clocks, up to 6 GHz) or the highest significant clock harmonic.' },
    ],
  },
  {
    kind: 'section',
    title: 'Seams and ground stitching',
    fields: [
      { kind: 'number', key: 'slot', symbol: 'L_s', label: 'Longest slot or seam', units: U_BOX, unitKey: 'slotUnit', unitFamily: 'none', min: 1e-4, max: 100, help: 'Longest opening in the enclosure: a vent slot, a display window, or a seam between two screws or gasket contacts.' },
      { kind: 'number', key: 'stitch', symbol: 's', label: 'Stitch spacing', units: U_BOX, unitKey: 'stitchUnit', unitFamily: 'none', min: 1e-4, max: 100, help: 'Spacing between the PCB ground-to-chassis connections (screws, standoffs, gasket fingers) or between stitching vias at the board edge.' },
    ],
  },
];

const LABEL = { a: 'Width', b: 'Depth', d: 'Height', er: 'Filling permittivity', f1: 'First resonance', fMax: 'Highest frequency', slot: 'Longest slot or seam', stitch: 'Stitch spacing' } as const;
const fmtF = (f: number) => si(f, 'Hz', 4);
/** Two frequencies with enough digits to tell them apart (never "1.768 GHz below 1.768 GHz"). */
function pairF(a: number, b: number): [string, string] {
  for (let d = 4; d < 13; d++) {
    const x = si(a, 'Hz', d);
    const y = si(b, 'Hz', d);
    if (x !== y || d === 12) return [x, y];
  }
  return [fmtF(a), fmtF(b)];
}
const fmtL = (m: number) => si(m, 'm', 4);
const SUBS = '₀₁₂₃₄₅₆₇₈₉';
const sub = (n: number) => (n < 10 ? SUBS[n] : `,${n}`);
export const modeLabel = (md: Mode) => {
  const name = modeName(md).replace(/\d+$/, '');
  const idx = md.m < 10 && md.n < 10 && md.p < 10 ? `${sub(md.m)}${sub(md.n)}${sub(md.p)}` : `(${md.m},${md.n},${md.p})`;
  return `${name}${idx}`;
};

function fail(msg: string, detail: ErrorDetailItem[]): never {
  throw new InputError(msg, detail, 'NO SOLUTION');
}

export function compute(st: CrState): CalcReport {
  try {
    return computeInner(st);
  } catch (e) {
    return { ...errorReport(ID, e), solveFor: st.solveFor };
  }
}

function computeInner(st: CrState): CalcReport {
  for (const k of Object.keys(LABEL) as (keyof typeof LABEL)[]) {
    if (typeof st[k] !== 'number' || !Number.isFinite(st[k])) throw new InputError(`${LABEL[k]} is not a number.`, [`${LABEL[k]} needs a finite number, such as 160m, 1G or 4.`]);
  }
  for (const k of DIMS) if (!(st[k] > 0) && st.solveFor !== k) throw new InputError(`${DIM_LABEL[k]} must be more than 0.`, ['The enclosure is a closed metal box; each inside dimension needs a real length.']);
  if (!(st.er >= 1)) throw new InputError(`Filling permittivity (${st.er}) must be at least 1.`, ['Air is 1 and every real filling is more. The resonances scale as 1/√εr.']);
  if (!(st.fMax > 0)) throw new InputError('Highest frequency must be more than 0.', ['Enter the highest frequency of concern, for example the top of the emissions test range.']);
  if (!(st.slot > 0)) throw new InputError('Longest slot or seam must be more than 0.', ['Enter the length of the longest opening or seam; a very small value (0.1 mm) stands for a fully gasketed box.']);
  if (!(st.stitch > 0)) throw new InputError('Stitch spacing must be more than 0.', ['Enter the distance between ground connections.']);

  const s: CrState = { ...st };
  const warnings: string[] = [];
  const notes: string[] = [];

  // ── solve
  if (s.solveFor !== 'f1') {
    const k = s.solveFor;
    if (!(s.f1 > 0)) throw new InputError('First resonance must be more than 0 to solve for a dimension.', ['Enter the frequency the first cavity mode must stay at or above, usually the highest frequency of concern.']);
    const others = DIMS.filter((x) => x !== k).map((x) => s[x]);
    const v = C_LIGHT / (2 * Math.sqrt(s.er));
    const fOther = v * Math.hypot(1 / others[0], 1 / others[1]);
    const f1At = (x: number) => firstMode(k === 'a' ? x : s.a, k === 'b' ? x : s.b, k === 'd' ? x : s.d, s.er).f;
    const tgt = s.f1 * (1 - 1e-12); // a target equal to f₁ (written back by the analysis) must count as met
    if (fOther < tgt)
      fail(`The other two dimensions (${fmtL(others[0])} × ${fmtL(others[1])}) already resonate at ${pairF(fOther, s.f1)[0]}, below the target ${pairF(fOther, s.f1)[1]}.`, [
        `The lowest mode of a box uses its two largest dimensions. However small the ${DIM_LABEL[k].toLowerCase()} is made, the other two set a mode at`,
        { eq: `f = c / (2√εr) · √(1/${fmtL(others[0])}² + 1/${fmtL(others[1])}²) = ${fmtF(fOther)}` },
        `To fix it, make the other dimensions smaller, divide the box with an internal metal wall, or accept a lower first resonance.`,
      ]);
    if (f1At(100) >= tgt)
      fail(`The ${DIM_LABEL[k].toLowerCase()} can be any length up to 100 m: the first resonance stays above ${fmtF(s.f1)}.`, [
        `When one dimension grows without limit, the first mode tends to c / (2√εr · B), where B is the larger of the other two dimensions (${fmtL(Math.max(...others))}): ${fmtF(v / Math.max(...others))}, above the target. A long, narrow box behaves like a waveguide below cutoff.`,
      ]);
    // f₁ never rises with a dimension, and it is flat while that dimension is not one of the two largest. The answer
    // is the LARGEST value that keeps f₁ ≥ target: bisect the predicate (Brent would stop anywhere on a flat part).
    // So ◎ on the smallest dimension returns the size at which it starts to matter, not the entered size: a
    // harness round-trip flag there is expected.
    let lo = -4;
    let hi = 2;
    for (let i = 0; i < 200 && hi - lo > 1e-15; i++) {
      const mid = (lo + hi) / 2;
      if (f1At(10 ** mid) >= tgt) lo = mid;
      else hi = mid;
    }
    s[k] = 10 ** lo;
    if (s[k] <= Math.min(...others) * (1 + 1e-9)) notes.push(`The ${DIM_LABEL[k].toLowerCase()} is not one of the two largest dimensions, so it does not set the first resonance; it can grow up to ${fmtL(s[k])} before it does.`);
  }
  const fm = firstMode(s.a, s.b, s.d, s.er);
  s.f1 = fm.f;
  const modes = lowestModes(s.a, s.b, s.d, s.er, 12);
  const exact = countModes(s.a, s.b, s.d, s.er, s.fMax);
  const weyl = weylCount(s.a, s.b, s.d, s.er, s.fMax);
  const nBelow = exact ?? Math.round(weyl);
  const fSlot = slotResonance(s.slot);
  const lambdaMax = C_LIGHT / s.fMax;
  const sMax = stitchSpacing(s.fMax);
  const fStitch = C_LIGHT / (20 * s.stitch);
  const seSlot = s.slot < lambdaMax / 2 ? 20 * Math.log10(lambdaMax / (2 * s.slot)) : 0;
  const ok1 = fm.f > s.fMax;

  // ── warnings
  if (!ok1) warnings.push(`The enclosure resonates below f_max: ${nBelow.toLocaleString('en-US')} cavity mode${nBelow === 1 ? '' : 's'} at or below ${fmtF(s.fMax)}, the first at ${fmtF(fm.f)}. At a resonance the inside fields build up and couple strongly to slots, cables and PCBs. Make the box smaller, divide it with internal walls, line it with absorber, or keep strong sources away from the field maxima.`);
  if (fSlot <= s.fMax) warnings.push(`The ${fmtL(s.slot)} slot or seam resonates at ${fmtF(fSlot)}, below f_max: there it gives no shielding. Keep openings below λ/20 at f_max (${fmtL(lambdaMax / 20)}) by adding screws, a gasket or splitting the opening.`);
  else if (s.slot > lambdaMax / 20) warnings.push(`The ${fmtL(s.slot)} slot or seam is longer than λ/20 at f_max (${fmtL(lambdaMax / 20)}): it shields only ${seSlot.toFixed(1)} dB there.`);
  if (s.stitch > sMax) warnings.push(`Ground connections ${fmtL(s.stitch)} apart are wider than λ/20 at f_max (${fmtL(sMax)}): they work only up to ${fmtF(fStitch)}. Add connections to bring the spacing to ${fmtL(sMax)} or less.`);
  if (exact == null) notes.push('The box is many wavelengths across at f_max: the mode count is the asymptotic (Weyl) estimate.');
  if (s.er > 1) notes.push(`Filled completely with εr = ${+s.er.toPrecision(4)}: every resonance is ${(1 / Math.sqrt(s.er)).toFixed(3)} of its empty value.`);
  notes.push('Ideal closed box with perfectly conducting walls. PCBs, cables, apertures and parts inside lower and damp the resonances; treat them as estimates within about 10–20 %.');

  // ── results
  const item = (key: string, label: string, value: number, unit: string, display: string, extra: Partial<ResultItem> = {}): ResultItem => ({ key, label, value, unit, display, ...extra });
  const results: ResultItem[] = [];
  if (s.solveFor !== 'f1') results.push(item(s.solveFor, `Largest ${DIM_LABEL[s.solveFor].toLowerCase()}`, s[s.solveFor], 'm', fmtL(s[s.solveFor]), { symbol: s.solveFor, primary: true, solved: true, note: `first mode at ${fmtF(s.f1)}` }));
  results.push(item('f1', 'First resonance', fm.f, 'Hz', fmtF(fm.f), { symbol: 'f₁', primary: true, solved: s.solveFor === 'f1', tone: ok1 ? 'pass' : 'fail', note: `${modeLabel(fm)} · ${ok1 ? `${((fm.f / s.fMax - 1) * 100).toFixed(1)} % above` : `${((1 - fm.f / s.fMax) * 100).toFixed(1)} % below`} f_max` }));
  results.push(item('nModes', 'Modes up to f_max', nBelow, '', `${exact == null ? '≈ ' : ''}${nBelow.toLocaleString('en-US')}`, { symbol: 'N', primary: true, tone: nBelow > 0 ? 'warn' : '', note: `TE and TM counted separately · Weyl ≈ ${weyl.toFixed(1)}` }));
  results.push(item('sMax', 'Stitch spacing λ/20', sMax, 'm', fmtL(sMax), { symbol: 's_max', primary: true, tone: s.stitch > sMax ? 'fail' : 'pass', note: `at ${fmtF(s.fMax)} · now ${fmtL(s.stitch)}` }));
  results.push(item('fSlot', 'Slot resonance', fSlot, 'Hz', fmtF(fSlot), { symbol: 'f_s', primary: true, tone: fSlot <= s.fMax ? 'fail' : '', note: `L_s = λ/2 for ${fmtL(s.slot)}` }));
  const gC = 'Cavity';
  results.push(
    { key: 'mode1', label: 'First mode', value: modeLabel(fm), display: modeLabel(fm), group: gC, note: 'TE/TM relative to the height axis z' },
    item('f2', 'Second resonance', modes[1].f, 'Hz', fmtF(modes[1].f), { symbol: 'f₂', group: gC, note: modeLabel(modes[1]) }),
    item('lambda1', 'Wavelength at f₁ (in filling)', C_LIGHT / Math.sqrt(s.er) / fm.f, 'm', fmtL(C_LIGHT / Math.sqrt(s.er) / fm.f), { symbol: 'λ₁', group: gC }),
    item('fEmpty', 'First resonance if empty', fm.f * Math.sqrt(s.er), 'Hz', fmtF(fm.f * Math.sqrt(s.er)), { symbol: 'f₁,air', group: gC }),
  );
  const gS = `Slot / seam at f_max = ${fmtF(s.fMax)}`;
  results.push(
    item('lHalf', 'Resonant slot length λ/2', lambdaMax / 2, 'm', fmtL(lambdaMax / 2), { symbol: 'λ/2', group: gS }),
    item('l20', 'Slot length for 20 dB (λ/20)', lambdaMax / 20, 'm', fmtL(lambdaMax / 20), { symbol: 'λ/20', group: gS }),
    item('seSlot', 'Slot shielding at f_max', seSlot, 'dB', `${seSlot.toFixed(1)} dB`, { symbol: 'SE_s', group: gS, note: '20·log(λ/2L_s), far field' }),
  );
  const gG = 'Ground stitching';
  const perim = 2 * (s.a + s.b);
  results.push(
    item('fStitch', 'Spacing is λ/20 at', fStitch, 'Hz', fmtF(fStitch), { symbol: 'f_s,max', group: gG, tone: fStitch < s.fMax ? 'fail' : '' }),
    item('nStitch', 'Connections around a × b', Math.ceil(perim / sMax), '', `${Math.ceil(perim / sMax)}`, { symbol: 'n', group: gG, note: `perimeter ${fmtL(perim)} at λ/20` }),
  );

  const table: TableSpec = {
    id: 'modes',
    title: 'Lowest cavity modes',
    columns: [
      { key: 'mode', label: 'Mode', align: 'left' },
      { key: 'm', label: 'm' },
      { key: 'n', label: 'n' },
      { key: 'p', label: 'p' },
      { key: 'f', label: 'Frequency', unit: 'Hz' },
      { key: 'ratio', label: 'f / f_max' },
    ],
    rows: modes.map((md) => ({ mode: modeLabel(md), m: md.m, n: md.n, p: md.p, f: md.f, ratio: md.f / s.fMax })),
    display: modes.map((md) => ({ mode: modeLabel(md), m: String(md.m), n: String(md.n), p: String(md.p), f: fmtF(md.f), ratio: (md.f / s.fMax).toFixed(3) })),
    rowTones: modes.map((md) => (md.f <= s.fMax ? 'fail' : md.f <= 1.2 * s.fMax ? 'warn' : '')),
    note: `Red: at or below f_max (${fmtF(s.fMax)}); yellow: within 20 % above it. TE/TM relative to the height axis; a TE/TM row is two degenerate modes.`,
  };

  return {
    calc: ID,
    ok: true,
    solveFor: s.solveFor,
    status: ok1 ? { text: 'FIRST MODE ABOVE f_max', tone: 'pass' } : { text: `${nBelow > 999 ? 'MANY' : nBelow} MODE${nBelow === 1 ? '' : 'S'} BELOW f_max`, tone: 'fail' },
    results,
    graphs: graphs(s, fm),
    tables: [table],
    warnings,
    notes,
    summary: `${fmtL(s.a)} × ${fmtL(s.b)} × ${fmtL(s.d)}${s.er > 1 ? `, εr ${+s.er.toPrecision(3)}` : ''} · ${modeLabel(fm)} at ${fmtF(fm.f)} · f_max ${fmtF(s.fMax)}`,
    details: { firstMode: fm, modes, exactCount: exact, weyl },
  };
}

function graphs(s: CrState, fm: Mode): GraphSpec[] {
  const out: GraphSpec[] = [];
  const top = Math.max(1.6 * s.fMax, 1.3 * lowestModes(s.a, s.b, s.d, s.er, 12)[11].f);
  const cnt = countModes(s.a, s.b, s.d, s.er, top, 2e5);
  const fs: number[] = [];
  const ns: number[] = [];
  if (cnt != null && cnt <= 3000) {
    // staircase from the enumerated modes
    const freqs: number[] = [];
    const k = (2 * top * Math.sqrt(s.er)) / C_LIGHT;
    for (let m = 0; m <= Math.floor(k * s.a); m++)
      for (let n = 0; n <= Math.floor(k * s.b); n++)
        for (let p = 0; p <= Math.floor(k * s.d); p++) {
          const t = modeTypes(m, n, p);
          const f = modeFreq(m, n, p, s.a, s.b, s.d, s.er);
          if (f > top) continue;
          if (t.te) freqs.push(f);
          if (t.tm) freqs.push(f);
        }
    freqs.sort((x, y) => x - y);
    fs.push(0);
    ns.push(0);
    freqs.forEach((f, i) => {
      fs.push(f, f);
      ns.push(i, i + 1);
    });
    fs.push(top);
    ns.push(freqs.length);
  }
  const wx = Array.from({ length: 121 }, (_, i) => (top * i) / 120);
  out.push({
    id: 'mode-count',
    title: 'Cavity modes vs frequency',
    subtitle: `${fmtL(s.a)} × ${fmtL(s.b)} × ${fmtL(s.d)}`,
    x: { label: 'Frequency', unit: 'Hz' },
    y: [{ id: 'n', label: 'Number of modes below f', unit: '', min: 0 }],
    series: [...(fs.length ? [{ label: 'Modes (exact)', x: fs, y: ns, axis: 'n', width: 2.2 }] : []), { label: 'Weyl estimate', x: wx, y: wx.map((f) => weylCount(s.a, s.b, s.d, s.er, f)), axis: 'n', color: '#c47b17', width: 1.3, dash: [5, 3] }],
    vlines: [
      { value: s.fMax, label: `f_max ${si(s.fMax, 'Hz', 3)}`, color: '#8b1e1e', dash: [6, 4] },
      { value: fm.f, label: `f₁ ${si(fm.f, 'Hz', 3)}`, color: '#2f7d4f' },
    ],
  });
  const k: 'a' | 'b' | 'd' = s.solveFor !== 'f1' ? s.solveFor : s.a >= s.b && s.a >= s.d ? 'a' : s.b >= s.d ? 'b' : 'd';
  const x0 = Math.max(1e-4, s[k] / 10);
  const x1 = Math.min(100, s[k] * 10);
  const xs = Array.from({ length: 161 }, (_, i) => x0 * (x1 / x0) ** (i / 160));
  const f1At = (x: number) => firstMode(k === 'a' ? x : s.a, k === 'b' ? x : s.b, k === 'd' ? x : s.d, s.er).f;
  out.push({
    id: 'f1-vs-dim',
    title: `First resonance vs ${DIM_LABEL[k].toLowerCase()}`,
    subtitle: `other dimensions fixed`,
    x: { label: DIM_LABEL[k], unit: 'm', log: true },
    y: [{ id: 'f', label: 'First resonance', unit: 'Hz', log: true }],
    series: [{ label: 'f₁', x: xs, y: xs.map(f1At), axis: 'f', width: 2.2 }],
    hlines: [{ value: s.fMax, label: `f_max ${si(s.fMax, 'Hz', 3)}`, axis: 'f', color: '#8b1e1e', dash: [6, 4] }],
    vlines: [{ value: s[k], label: `${k} = ${si(s[k], 'm', 3)}`, color: '#9a8f7a' }],
    markers: [{ x: s[k], y: fm.f, axis: 'f', label: si(fm.f, 'Hz', 3) }],
  });
  return out;
}

export const def: CalcDef<CrState> = {
  id: ID,
  version: '0.1.0',
  method:
    'Rectangular cavity modes f_mnp = c/(2√εr)·√((m/a)² + (n/b)² + (p/d)²) with TE (p ≥ 1) and TM (m, n ≥ 1) index rules relative to the height axis (Pozar §6.3; Harrington §4.3); exact mode count by enumeration with the Weyl estimate (Liu, Chang & Ma 1983); slot resonance at L = λ/2 and 20·log(λ/2L) shielding (Ott ch. 6); ground-stitch spacing λ/20 (Montrose 2000). A dimension is solved by bisection for the largest value whose first mode stays at or above the target.',
  fields,
  defaults,
  solve: {
    default: 'f1',
    analysis: 'f1',
    options: [
      { key: 'f1', label: 'Resonances of the box' },
      { key: 'a', label: 'Largest width for a first resonance' },
      { key: 'b', label: 'Largest depth for a first resonance' },
      { key: 'd', label: 'Largest height for a first resonance' },
    ],
  },
  compute,
  examples: [
    { id: 'instrument-1ghz', label: '160 × 100 × 40 mm instrument box, 1 GHz', state: defaults() },
    { id: '1u-chassis', label: '1U 19-inch chassis (430 × 300 × 44 mm): modes below 1 GHz', state: { ...defaults(), a: 0.43, b: 0.3, d: 0.044, f1: 0.61e9, slot: 0.1, stitch: 0.05 } },
    { id: 'width-25ghz', label: 'Longest 80 × 20 mm box with its first mode above 2.5 GHz', state: { ...defaults(), solveFor: 'a', a: 0.09, b: 0.08, d: 0.02, f1: 2.5e9, fMax: 2.4e9, slot: 5e-3, stitch: 5e-3 } },
    { id: 'shield-can-6ghz', label: '30 × 30 × 5 mm PCB shield can at 6 GHz', state: { ...defaults(), a: 0.03, b: 0.03, d: 0.005, f1: 7e9, fMax: 6e9, slot: 2e-3, stitch: 2e-3 } },
    { id: 'potted-er4', label: 'Potted module 50 × 40 × 10 mm, εr = 4, 2 GHz', state: { ...defaults(), a: 0.05, b: 0.04, d: 0.01, er: 4, f1: 2.4e9, fMax: 2e9, slot: 5e-3, stitch: 7e-3 } },
  ],
};
