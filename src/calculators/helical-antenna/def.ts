/** Axial-mode helical antenna — calculator definition (inputs, solve-for turns, report). DOM-free. */

import { invert } from '@/core/calc/solve';
import type { CalcDef, CalcReport, GraphSpec, ResultItem } from '@/core/calc/types';
import { InputError, failReport } from '@/core/calc/types';
import type { FieldSpec } from '@/core/form/form';
import { si } from '@/core/units';
import { U_FREQ, U_LEN, withDefault } from '@/core/unitsets';
import { C0, circLambda, dB, emersonDbi, gainDbi, kingWongG, krausAR, krausD, krausHpbw, krausR, pitchAngle, spaceLambda, type GainModel, type HelixGeom } from './model';

export const ID = 'antenna/helical-antenna';
const DEG = 180 / Math.PI;

export interface HelixState {
  solveFor: 'gain' | 'n';
  model: GainModel;
  /** gain, dBi: result (analysis) or target (solve for N) */
  gain: number;
  f: number;
  fUnit: string;
  dia: number;
  diaUnit: string;
  s: number;
  sUnit: string;
  n: number;
  wire: number;
  wireUnit: string;
  gp: number;
  gpUnit: string;
}

export const defaults = (): HelixState => ({
  solveFor: 'gain',
  model: 'kw',
  gain: 11.91,
  f: 2.4e9,
  fUnit: 'GHz',
  dia: 40e-3,
  diaUnit: 'mm',
  s: 29e-3,
  sUnit: 'mm',
  n: 10,
  wire: 2e-3,
  wireUnit: 'mm',
  gp: 100e-3,
  gpUnit: 'mm',
});

const U_DIM = withDefault(U_LEN, 'mm');
const MODEL_NAME: Record<GainModel, string> = { kraus: 'Kraus', kw: 'King & Wong', emerson: 'Emerson (best possible)' };
const N_MIN = 1;
const N_MAX = 200;

const fields: FieldSpec[] = [
  {
    kind: 'section',
    title: 'Gain',
    fields: [
      {
        kind: 'select',
        key: 'model',
        label: 'Gain model',
        options: [
          { value: 'kw', label: 'King & Wong (measured fit)' },
          { value: 'emerson', label: 'Emerson (NEC, best possible)' },
          { value: 'kraus', label: 'Kraus (15 C²NS, optimistic)' },
        ],
        // a gain target set for one model means something else in another: go back to analysis
        apply: (_v, s) => {
          s.solveFor = 'gain';
        },
      },
      { kind: 'number', key: 'gain', symbol: 'G', label: 'Gain', suffix: 'dBi', solvable: true, min: -150, max: 150, help: 'Gain of the helix by the chosen model. Click ◎ on N to make it a target and solve for the number of turns.' },
    ],
  },
  {
    kind: 'section',
    title: 'Helix',
    fields: [
      { kind: 'number', key: 'f', symbol: 'f', label: 'Frequency', units: U_FREQ, unitKey: 'fUnit', min: 1e6, max: 1e11, help: 'Operating frequency. The axial mode works for circumferences of 3/4 to 4/3 wavelengths.' },
      { kind: 'number', key: 'dia', symbol: 'D', label: 'Helix diameter', units: U_DIM, unitKey: 'diaUnit', min: 1e-5, max: 100, limitNote: 'The helix diameter is measured to the wire centre; it must be positive.', help: 'Diameter to the centre of the wire. Circumference C = πD ≈ λ for the axial mode.' },
      { kind: 'number', key: 's', symbol: 'S', label: 'Turn spacing', units: U_DIM, unitKey: 'sUnit', min: 1e-6, max: 100, limitNote: 'The turn spacing (pitch distance) must be positive; at 0 the helix is a stack of loops.', help: 'Axial distance between turns. The pitch angle α = atan(S/πD) should be 12° to 14°: S ≈ 0.23λ for C = λ.' },
      { kind: 'number', key: 'n', symbol: 'N', label: 'Turns', solvable: true, onSolve: (_s, r) => solveFrom(r as unknown as HelixState), min: N_MIN, max: N_MAX, limitNote: 'The formulas are fits for helices of a few to a few tens of turns; below one turn there is no helix, above 200 the page stops.', help: 'Number of turns (fractions allowed). When solved: the turns that reach the target gain by the chosen model; round up to build it.' },
      { kind: 'number', key: 'wire', symbol: 'd', label: 'Wire diameter', units: U_DIM, unitKey: 'wireUnit', min: 1e-6, max: 1, limitNote: 'The conductor diameter must be positive and much smaller than the helix.', help: 'Conductor diameter. It hardly changes the gain or pattern (Emerson); it changes the impedance slightly. Used for the drawing and the wire length check.' },
      { kind: 'number', key: 'gp', symbol: 'G_P', label: 'Ground plane', units: U_DIM, unitKey: 'gpUnit', min: 0, max: 1000, limitNote: 'The ground plane size cannot be negative.', help: 'Diameter (or side) of the flat reflector at the feed end. At least λ/2: smaller planes let radiation leak backward.' },
    ],
  },
];

/**
 * ◎ N from analysis: a gain left over from analysis that the chosen model cannot reach with this helix (e.g. a
 * King & Wong value shown while Emerson is out of range) is pulled to the nearest reachable gain, as the dipole
 * page does with an unreachable reactance, so the click gives an answer instead of an error.
 */
function solveFrom(s: HelixState): void {
  s.solveFor = 'n';
  if (!(s.f > 0 && s.dia > 0 && s.s > 0) || !Number.isFinite(s.gain)) return;
  const base = { dia: s.dia, s: s.s, f: s.f };
  if (solveTurns(base, s.model, s.gain, s.n) != null) return;
  let lo = Infinity;
  let hi = -Infinity;
  for (let i = 0; i <= 200; i++) {
    const g = gainDbi({ ...base, n: N_MIN * (N_MAX / N_MIN) ** (i / 200) }, s.model);
    if (g == null) continue;
    lo = Math.min(lo, g);
    hi = Math.max(hi, g);
  }
  if (Number.isFinite(lo)) s.gain = +Math.min(Math.max(s.gain, lo + 1e-3), hi - 1e-3).toFixed(4);
}

const LABEL = { gain: 'Gain', f: 'Frequency', dia: 'Helix diameter', s: 'Turn spacing', n: 'Turns', wire: 'Wire diameter', gp: 'Ground plane' } as const;

/** Turns for a target gain; when the gain is not monotonic in N (C < λ, short helices) the root nearest `near`. */
function solveTurns(g: Omit<HelixGeom, 'n'>, m: GainModel, target: number, near: number): number | null {
  const r = invert((n) => gainDbi({ ...g, n }, m) ?? NaN, target, { lo: N_MIN, hi: N_MAX, samples: 400, log: true });
  if (!r.ok) return null;
  const ref = Number.isFinite(near) && near > 0 ? near : 10;
  return r.roots.reduce((a, b) => (Math.abs(Math.log(b / ref)) < Math.abs(Math.log(a / ref)) ? b : a));
}

export function compute(st: HelixState): CalcReport {
  for (const k of Object.keys(LABEL) as (keyof typeof LABEL)[]) {
    if (typeof st[k] !== 'number' || !Number.isFinite(st[k])) throw new InputError(`${LABEL[k]} is not a number.`, [`${LABEL[k]} needs a finite number.`]);
  }
  if (!(st.f > 0)) throw new InputError('Frequency must be more than 0.', ['The frequency sets the wavelength, and every helix dimension is judged in wavelengths.']);
  if (!(st.dia > 0)) throw new InputError('Helix diameter must be more than 0.', ['The circumference πD sets the mode of the helix: about one wavelength for the axial (beam) mode.']);
  if (!(st.s > 0)) throw new InputError('Turn spacing must be more than 0.', ['The spacing sets the pitch angle; with no spacing the helix is a flat stack of loops.']);
  if (st.solveFor !== 'n' && !(st.n >= N_MIN)) throw new InputError('Turns must be at least 1.', ['A helix needs at least one turn; the gain formulas were fitted for several turns.']);
  if (!(st.wire > 0)) throw new InputError('Wire diameter must be more than 0.', ['The conductor needs a positive diameter.']);
  if (!(st.gp >= 0)) throw new InputError('Ground plane cannot be negative.', ['0 means no ground plane; a real one has a positive size.']);

  const s: HelixState = { ...st };
  const lam = C0 / s.f;
  const base = { dia: s.dia, s: s.s, f: s.f };
  const warnings: string[] = [];
  const notes: string[] = [];

  if (s.wire >= s.dia / 2)
    throw new InputError(`The wire diameter (${si(s.wire, 'm', 3)}) is too thick for a helix of ${si(s.dia, 'm', 3)} diameter.`, [
      'The helix diameter is measured to the centre of the wire, so a wire as thick as the radius would fill the inside of the helix.',
      'Axial-mode helices use wire or tube of a few percent of the wavelength at most. Check the units, or use a thinner conductor.',
    ]);
  if (s.wire >= s.s)
    throw new InputError(`The wire diameter (${si(s.wire, 'm', 3)}) is not smaller than the turn spacing (${si(s.s, 'm', 3)}): the turns would touch.`, [
      'The turns of a helix are spaced S apart along the axis. A conductor at least that thick makes neighbouring turns touch, which shorts them.',
      'Use a thinner conductor or a larger spacing (about 0.23 wavelengths for a 13° pitch).',
    ]);

  // Far outside the axial mode none of the formulas means anything (and King & Wong's power law runs away)
  const C0l = (Math.PI * s.dia) / lam;
  if (C0l < 0.5 || C0l > 2)
    throw new InputError(`The circumference (${C0l.toPrecision(3)} wavelengths) is far from the one wavelength an axial-mode helix needs.`, [
      'An axial-mode helix radiates its beam along the axis only when each turn is about one wavelength round (3/4 to 4/3 λ). Much smaller helices radiate broadside (normal mode); much larger ones break up into many lobes. The gain formulas here are fits for the axial mode only.',
      { eq: `C/λ = π × ${si(s.dia, 'm', 3)} / ${si(lam, 'm', 4)} = ${C0l.toPrecision(3)}` },
      `To fix it, use a helix diameter near ${si(lam / Math.PI, 'm', 3)} at this frequency (C = λ), or check the units.`,
    ]);
  const a0 = (Math.atan(s.s / (Math.PI * s.dia)) * 180) / Math.PI;
  if (a0 < 5 || a0 > 30)
    throw new InputError(`The pitch angle (${a0.toPrecision(3)}°) is far outside the 12° to 14° of an axial-mode helix.`, [
      'The pitch angle α = atan(S/πD) sets how far apart the turns are. Near 0° the helix becomes a stack of loops; near 90° it becomes a straight wire. The axial mode and its gain formulas belong to pitch angles of about 12° to 14°.',
      `To fix it, use a turn spacing near ${si(Math.PI * s.dia * Math.tan((13 * Math.PI) / 180), 'm', 3)} (13°) for this diameter.`,
    ]);

  if (s.solveFor === 'n') {
    const n = solveTurns(base, s.model, s.gain, s.n);
    if (n == null) {
      const g1 = gainDbi({ ...base, n: N_MIN }, s.model);
      const g2 = gainDbi({ ...base, n: N_MAX }, s.model);
      if (s.model === 'emerson') {
        const lo = emersonDbi(2)!;
        const hi = emersonDbi(7)!;
        return failReport(ID, `Emerson's fit cannot reach a gain of ${+s.gain.toPrecision(4)} dBi: it covers ${lo.toFixed(1)} to ${hi.toFixed(1)} dBi.`, [
          'Emerson’s formula is the best gain a helix of a given axial length can reach, found by computer modelling of about 10 000 helices. It is fitted for axial lengths of 2 to 7 wavelengths only:',
          { eq: 'G_max = 10.25 + 1.22 L − 0.0726 L²  dBi,  2 ≤ L ≤ 7' },
          `So it can only answer targets between ${lo.toFixed(2)} and ${hi.toFixed(2)} dBi. To fix it, choose a target in that range, or switch to the King & Wong model.`,
        ], { solveFor: s.solveFor });
      }
      const span = [g1, g2].filter((v): v is number => v != null);
      return failReport(ID, `No number of turns gives ${+s.gain.toPrecision(4)} dBi with this helix: from 1 to 200 turns the ${MODEL_NAME[s.model]} gain runs from ${Math.min(...span).toFixed(1)} to ${Math.max(...span).toFixed(1)} dBi.`, [
        'The gain of an axial-mode helix grows with its axial length N·S, so the number of turns is the usual way to reach a target. This page searches 1 to 200 turns.',
        `With this diameter, spacing and frequency the ${MODEL_NAME[s.model]} model gives ${Math.min(...span).toFixed(2)} dBi at the shortest and ${Math.max(...span).toFixed(2)} dBi at the longest.`,
        'To fix it, choose a target in that range. For much more gain use an array of helices or a dish fed by a short helix.',
      ], { solveFor: s.solveFor });
    }
    s.n = n;
  }
  const g: HelixGeom = { ...base, n: s.n };
  const C = circLambda(g);
  const Sl = spaceLambda(g);
  const alpha = pitchAngle(g) * DEG;
  const L = s.n * Sl;
  const gK = dB(krausD(g));
  const gKW = dB(kingWongG(g));
  const gE = emersonDbi(L);
  // Emerson's fit is defined for 2 ≤ L ≤ 7 only; outside it the page reports King & Wong's gain and says so
  // (a model switch must not turn a working page into an error, style guide §5a).
  const emersonOut = s.model === 'emerson' && gE == null;
  const gSel = s.model === 'kraus' ? gK : s.model === 'kw' || emersonOut ? gKW : gE!;
  if (emersonOut) warnings.push(`Emerson’s fit covers axial lengths of 2 to 7 wavelengths; this helix is ${L.toFixed(2)}λ long, so the gain shown is King & Wong’s. For Emerson’s value use ${Math.ceil((2 / Sl) * 100) / 100} to ${Math.floor((7 / Sl) * 100) / 100} turns.`);
  if (s.solveFor === 'gain') s.gain = gSel;
  const hp = krausHpbw(g);
  const R = krausR(g);
  const ar = krausAR(s.n);
  const turnLen = Math.hypot(Math.PI * s.dia, s.s);

  // ── validity (Kraus: 3/4 < C/λ < 4/3, 12°–14° pitch, N > 3)
  if (C < 0.75 || C > 4 / 3) warnings.push(`Circumference ${C.toFixed(3)}λ is outside 3/4–4/3 λ: the helix is not in the axial (beam) mode there, and none of the formulas apply. Use D ≈ ${si(lam / Math.PI, 'm', 3)} (C = λ).`);
  if (alpha < 12 - 1e-9 || alpha > 14 + 1e-9) warnings.push(`Pitch angle ${alpha.toFixed(1)}° is outside 12°–14°, where Kraus's formulas were established; for 13° use S = ${si(Math.PI * s.dia * Math.tan((13 * Math.PI) / 180), 'm', 3)}.`);
  if (s.n < 3) warnings.push(`${+s.n.toPrecision(3)} turns: the formulas assume more than 3 turns.`);
  if (s.gp < lam / 2) warnings.push(`Ground plane ${si(s.gp, 'm', 3)} is smaller than λ/2 (${si(lam / 2, 'm', 3)}): more power leaks backward and the gain falls. Use at least λ/2, often 0.8λ to 1λ.`);
  if (gK - gKW > 1.5) notes.push(`Kraus's formula gives ${(gK - gKW).toFixed(1)} dB more than King & Wong here: it is known to be optimistic for long helices.`);
  if (gE != null && gKW - gE > 1) notes.push(`King & Wong gives ${(gKW - gE).toFixed(1)} dB more than Emerson’s modelled maximum for this length; measured and modelled helices differ by 1–2 dB, so treat the lower value as the safer estimate.`);
  if (s.model === 'kw' && (C < 0.8 || C > 1.25)) notes.push('King & Wong’s fit gives the gain at the frequency of peak gain (λ = λp), which is near C ≈ 1.1λ; away from it the value is less reliable.');
  notes.push(
    'Directivity and gain are taken equal: wire and ground-plane losses of a helix are small. Matching loss is not included.',
    `Input resistance ${si(R, 'Ω', 3)} is Kraus’s axial-feed value (±20 %); a quarter-wave transformer or a tapered first turn matches it to 50 Ω.`,
  );

  const item = (key: string, label: string, value: number | null, unit: string, display: string, extra: Partial<ResultItem> = {}): ResultItem => ({ key, label, value, unit, display, ...extra });
  const fmtG = (v: number | null) => (v == null ? '— (L outside 2–7λ)' : `${v.toFixed(2)} dBi`);
  const results: ResultItem[] = [];
  if (s.solveFor === 'n') results.push(item('n', 'Turns', s.n, '', `${s.n.toFixed(2)} turns`, { symbol: 'N', solved: true, primary: true, note: `build ${Math.ceil(s.n - 1e-9)} · axial length ${si(s.n * s.s, 'm', 4)}` }));
  results.push(
    item('gain', 'Gain', s.gain, 'dBi', `${s.gain.toFixed(2)} dBi`, { symbol: 'G', primary: true, solved: s.solveFor === 'gain', note: s.solveFor === 'gain' ? (emersonOut ? 'King & Wong (Emerson out of range)' : MODEL_NAME[s.model]) : `target · ${MODEL_NAME[s.model]}` }),
    item('hpbw', 'Half-power beamwidth', hp, '°', `${hp.toFixed(1)}°`, { symbol: 'θ_HP', primary: true, note: 'Kraus' }),
    item('rin', 'Input resistance', R, 'Ω', si(R, 'Ω', 3), { symbol: 'R_in', primary: true, note: 'axial feed (Kraus)' }),
    item('ar', 'Axial ratio', ar, '', `${ar.toFixed(3)} (${(20 * Math.log10(ar)).toFixed(2)} dB)`, { symbol: 'AR', primary: true, note: 'on axis (Kraus)' }),
    item('gainKraus', 'Kraus (15 C²NS)', gK, 'dBi', `${gK.toFixed(2)} dBi`, { group: 'Gain by model' }),
    item('gainKW', 'King & Wong', gKW, 'dBi', `${gKW.toFixed(2)} dBi`, { group: 'Gain by model' }),
    item('gainEmerson', 'Emerson, best for this length', gE, 'dBi', fmtG(gE), { group: 'Gain by model' }),
    item('lambda', 'Wavelength', lam, 'm', si(lam, 'm', 4), { symbol: 'λ', group: 'Geometry' }),
    item('cl', 'Circumference', C, '', `${C.toFixed(3)} λ (${si(Math.PI * s.dia, 'm', 4)})`, { symbol: 'C/λ', group: 'Geometry', tone: C < 0.75 || C > 4 / 3 ? 'warn' : '' }),
    item('sl', 'Spacing', Sl, '', `${Sl.toFixed(4)} λ`, { symbol: 'S/λ', group: 'Geometry' }),
    item('alpha', 'Pitch angle', alpha, '°', `${alpha.toFixed(2)}°`, { symbol: 'α', group: 'Geometry', tone: alpha < 12 - 1e-9 || alpha > 14 + 1e-9 ? 'warn' : '' }),
    item('axial', 'Axial length', s.n * s.s, 'm', `${si(s.n * s.s, 'm', 4)} (${L.toFixed(3)} λ)`, { symbol: 'N·S', group: 'Geometry' }),
    item('wireLen', 'Conductor length', s.n * turnLen, 'm', si(s.n * turnLen, 'm', 4), { symbol: 'ℓ', group: 'Geometry', note: `${si(turnLen, 'm', 4)} per turn` }),
    item('gpMin', 'Minimum ground plane', lam / 2, 'm', si(lam / 2, 'm', 4), { symbol: 'λ/2', group: 'Geometry', tone: s.gp < lam / 2 ? 'warn' : '' }),
  );
  return {
    calc: ID,
    ok: true,
    solveFor: s.solveFor,
    results,
    graphs: graphs(s, base),
    tables: [],
    warnings,
    notes,
    summary: `${+s.n.toPrecision(4)} turns, C = ${C.toFixed(3)}λ, α = ${alpha.toFixed(1)}° at ${si(s.f, 'Hz', 4)} · ${s.gain.toFixed(1)} dBi (${emersonOut ? 'King & Wong' : MODEL_NAME[s.model]})`,
    details: { C, Sl, alpha, L, gK, gKW, gE, hp, R, ar, n: s.n },
  };
}

function graphs(s: HelixState, base: Omit<HelixGeom, 'n'>): GraphSpec[] {
  const ns = Array.from({ length: 120 }, (_, i) => 1 + (i * Math.max(40, s.n * 1.3) - i) / 119);
  const yK = ns.map((n) => dB(krausD({ ...base, n })));
  const yKW = ns.map((n) => dB(kingWongG({ ...base, n })));
  const eN = ns.filter((n) => emersonDbi(n * spaceLambda({ ...base, n })) != null);
  const g1: GraphSpec = {
    id: 'gain-vs-n',
    title: 'Gain vs number of turns',
    subtitle: `C = ${circLambda({ ...base, n: 1 }).toFixed(3)}λ, α = ${(pitchAngle({ ...base, n: 1 }) * DEG).toFixed(1)}°`,
    x: { label: 'Turns N', unit: '' },
    y: [{ id: 'g', label: 'Gain', unit: 'dBi' }],
    series: [
      { label: 'King & Wong', x: ns, y: yKW, axis: 'g', width: s.model === 'kw' ? 2.4 : 1.4 },
      { label: 'Emerson (best possible)', x: eN, y: eN.map((n) => emersonDbi(n * spaceLambda({ ...base, n }))!), axis: 'g', color: '#2f7d4f', width: s.model === 'emerson' ? 2.4 : 1.4 },
      { label: 'Kraus', x: ns, y: yK, axis: 'g', color: '#c47b17', width: s.model === 'kraus' ? 2.4 : 1.4, dash: [5, 3] },
    ],
    markers: [{ x: s.n, y: s.gain, axis: 'g', label: `${s.gain.toFixed(1)} dBi` }],
    legend: 'below',
  };
  const g2: GraphSpec = {
    id: 'hpbw-vs-n',
    title: 'Beamwidth and axial ratio vs turns (Kraus)',
    x: { label: 'Turns N', unit: '' },
    y: [
      { id: 'b', label: 'Half-power beamwidth', unit: '°', min: 0 },
      { id: 'a', label: 'Axial ratio', unit: 'dB', side: 'right', min: 0 },
    ],
    series: [
      { label: 'θ_HP', x: ns, y: ns.map((n) => krausHpbw({ ...base, n })), axis: 'b', width: 2.2 },
      { label: 'AR', x: ns, y: ns.map((n) => 20 * Math.log10(krausAR(n))), axis: 'a', color: '#c47b17', width: 1.8 },
    ],
    vlines: [{ value: s.n, label: `N = ${+s.n.toPrecision(3)}` }],
    legend: 'below',
  };
  return [g1, g2];
}

export const def: CalcDef<HelixState> = {
  id: ID,
  version: '0.1.1',
  method:
    'Axial-mode helix: Kraus’s empirical formulas (D = 15 C_λ² N S_λ, HPBW = 52°/(C_λ√(N S_λ)), R = 140 C_λ, AR = (2N+1)/2N; Kraus 1947, Balanis §10.3.1), King & Wong’s measured peak-gain fit (IEEE Trans. AP-28, 1980) and Emerson’s NEC-based maximum gain vs length (ARRL Antenna Compendium 4, 1995). Turns for a target gain by bracketed Brent root finding on the chosen model.',
  fields,
  defaults,
  // Harness notes (§12.3): switching the gain model goes back to analysis (apply), because a target set for one model is a
  // different helix in another. A "roundtrip" flag for ◎ N from an Emerson state outside 2–7λ (where the page shows King &
  // Wong's gain) is legitimate: Emerson reaches that gain only at another length.
  solve: {
    default: 'gain',
    analysis: 'gain',
    options: [
      { key: 'gain', label: 'Gain of a given helix (analysis)' },
      { key: 'n', label: 'Turns N for a target gain' },
    ],
  },
  compute,
  examples: [
    { id: 'wifi-10', label: '2.4 GHz, 10 turns, C ≈ λ, 13° pitch', state: defaults() },
    { id: 'thesis-12deg', label: '10 turns, 12° pitch, C = 1.15λ (King & Wong 14.3 dB example)', state: { ...defaults(), solveFor: 'gain', model: 'kw', f: (C0 * 1.15) / (2 * Math.PI * 23.873e-3), dia: 2 * 23.873e-3, s: Math.PI * 2 * 23.873e-3 * Math.tan((12 * Math.PI) / 180), n: 10, wire: 2e-3, gp: 120e-3 } },
    { id: 'sat-14dbi', label: '1.7 GHz weather-satellite helix: turns for 14 dBi', state: { ...defaults(), solveFor: 'n', model: 'kw', gain: 14, f: 1.7e9, fUnit: 'GHz', dia: 56e-3, s: 41e-3, wire: 3e-3, gp: 150e-3 } },
    { id: 'emerson-long', label: 'Emerson: best gain of a 5λ helix at 435 MHz', state: { ...defaults(), solveFor: 'gain', model: 'emerson', f: 435e6, fUnit: 'MHz', dia: 0.2413, diaUnit: 'mm', s: 0.1655, sUnit: 'mm', n: 21, wire: 6e-3, gp: 0.6, gpUnit: 'mm' } },
    { id: 'small-gp', label: 'Short helix on a small ground plane (warning)', state: { ...defaults(), solveFor: 'gain', model: 'kw', n: 4, gp: 40e-3 } },
  ],
};
