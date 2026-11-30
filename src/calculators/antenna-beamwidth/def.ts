/** Antenna beamwidth ↔ gain, aperture size, footprint and linear-array beamwidth — calculator definition. DOM-free. */

import type { CalcDef, CalcReport, GraphSpec, ResultItem, TableSpec } from '@/core/calc/types';
import { InputError, emptyReport, errorReport, failReport } from '@/core/calc/types';
import { invert } from '@/core/calc/solve';
import type { FieldSpec } from '@/core/form/form';
import { si } from '@/core/units';
import { U_FREQ } from '@/core/unitsets';
import {
  C0,
  CIRCULAR,
  DIRECTIONAL,
  FORMULA_LABEL,
  FORMULA_SHORT,
  OMNI,
  apertureFor,
  arrayBeta,
  arrayAF,
  arrayDirectivity,
  arrayHPBW,
  balanisHPBW,
  beamFactor,
  cosNDirectional,
  cosNOmni,
  directivity,
  gratingLobes,
  groundFootprint,
  maxSpacing,
  perpWidth,
  taperEfficiency,
  taylorParams,
  type ArrayMode,
  type FormulaId,
  type TaperId,
} from './model';

export const ID = 'antenna/antenna-beamwidth';
export type SolveKey = 'g' | 'thE' | 'thH';

export interface BeamState {
  solveFor: SolveKey;
  beam: 'directional' | 'omni';
  formula: FormulaId;
  /** −3 dB full widths, degrees */
  thE: number;
  thH: number;
  /** radiation efficiency, % */
  eta: number;
  /** gain, dBi: result (analysis) or target */
  g: number;
  f: number;
  fUnit: string;
  taper: TaperId;
  sll: number;
  nbar: number;
  fp: 'perp' | 'ground';
  R: number;
  RUnit: string;
  eps: number;
  N: number;
  dLam: number;
  arr: ArrayMode;
  th0: number;
}

export const defaults = (): BeamState => ({
  solveFor: 'g',
  beam: 'directional',
  formula: 'kraus',
  thE: 18,
  thH: 20,
  eta: 100,
  g: 20.59,
  f: 10e9,
  fUnit: 'GHz',
  taper: 'cosine',
  sll: 30,
  nbar: 5,
  fp: 'perp',
  R: 1000,
  RUnit: 'm',
  eps: 30,
  N: 8,
  dLam: 0.5,
  arr: 'broadside',
  th0: 60,
});

const U_R: Record<string, number> = { m: 1, km: 1e3, mm: 1e-3, ft: 0.3048, mi: 1609.344 };
const TH_MIN = 0.01;
const G_LIM = [-60, 120] as const;
const TAPERS: { value: TaperId; label: string }[] = [
  { value: 'uniform', label: 'Line: uniform' },
  { value: 'cosine', label: 'Line: cosine' },
  { value: 'cos2', label: 'Line: cosine²' },
  { value: 'taylor', label: 'Line: Taylor n̄' },
  { value: 'circ0', label: 'Circular: uniform' },
  { value: 'circ1', label: 'Circular: 1 − r²' },
  { value: 'circ2', label: 'Circular: (1 − r²)²' },
];
const isOmni = (r: Record<string, any>) => r.beam === 'omni';
const LIMIT_TH = 'A −3 dB beamwidth is a full angle between the two half-power directions. It must be more than 0°; above 180° a beam is no longer a beam in that plane (use the omnidirectional type for an antenna that covers all of azimuth).';

const fields: FieldSpec[] = [
  {
    kind: 'section',
    title: 'Beam and gain',
    fields: [
      {
        kind: 'select', key: 'beam', label: 'Pattern type', structural: true,
        options: [{ value: 'directional', label: 'Directional (one main beam)' }, { value: 'omni', label: 'Omnidirectional (azimuth)' }],
        // a gain target set for one kind of pattern means nothing for the other: back to analysis
        apply: (v, s) => { s.formula = v === 'omni' ? 'pozar' : 'kraus'; s.solveFor = 'g'; },
        help: 'Directional: a pencil or fan beam with E- and H-plane widths. Omnidirectional: uniform in azimuth (a vertical dipole or collinear array); only the elevation beamwidth counts.',
      },
      {
        kind: 'select', key: 'formula', label: 'Formula',
        options: [...DIRECTIONAL, ...OMNI].map((k) => ({ value: k, label: FORMULA_LABEL[k] })),
        help: 'How directivity follows from the beamwidths. Kraus treats the beam as a block of solid angle; Tai & Pereira as a Gaussian main lobe; the sector form (ITU-R F.1336) as a flat azimuth sector with a Gaussian elevation beam. The Tables tab compares all of them.',
      },
      { kind: 'number', key: 'thE', symbol: 'θ_E', label: 'E-plane beamwidth', suffix: '°', solvable: true, min: TH_MIN, max: 180, limitNote: LIMIT_TH, help: 'Full −3 dB width in the E-plane (for an omnidirectional antenna: the elevation beamwidth). On the footprint this plane is the vertical one.' },
      { kind: 'number', key: 'thH', symbol: 'θ_H', label: 'H-plane beamwidth', suffix: '°', solvable: true, min: TH_MIN, max: 180, limitNote: LIMIT_TH, visible: (_s, r) => !isOmni(r), help: 'Full −3 dB width in the H-plane (azimuth for a sector antenna).' },
      { kind: 'number', key: 'eta', symbol: 'η', label: 'Radiation efficiency', suffix: '%', min: 0.1, max: 100, limitNote: 'Radiation efficiency is the share of the input power that is radiated (the rest is lost as heat in conductors and dielectrics). It is between 0 and 100 %.', help: 'Gain = efficiency × directivity. Aperture taper is already in the beamwidth, so this is only the ohmic and mismatch loss.' },
      { kind: 'number', key: 'g', symbol: 'G', label: 'Gain', suffix: 'dBi', solvable: true, min: G_LIM[0], max: G_LIM[1], help: 'Boresight gain. Calculated from the beamwidths, or the target when ◎ solves a beamwidth.' },
    ],
  },
  {
    kind: 'section',
    title: 'Aperture for this beam',
    fields: [
      { kind: 'number', key: 'f', symbol: 'f', label: 'Frequency', units: U_FREQ, unitKey: 'fUnit', min: 1e3, max: 1e13, limitNote: 'The frequency sets the wavelength, which scales every aperture size. It must be more than 0.' },
      { kind: 'select', key: 'taper', label: 'Aperture taper', options: TAPERS, structural: true, help: 'Illumination across the aperture. A stronger taper lowers the sidelobes but widens the beam, so it needs a larger aperture for the same beamwidth.' },
      { kind: 'number', key: 'sll', symbol: 'SLL', label: 'Taylor sidelobe level', suffix: 'dB', min: 13.5, max: 60, visible: (s) => s.taper === 'taylor', limitNote: 'A uniform line source already has −13.3 dB sidelobes; a Taylor taper is only defined for lower ones.', help: 'Design sidelobe level below the main beam (positive number).' },
      { kind: 'number', key: 'nbar', symbol: 'n̄', label: 'Taylor n̄', integer: true, min: 2, max: 20, visible: (s) => s.taper === 'taylor', help: 'Number of nearly equal sidelobes next to the main beam. Typical 4–8.' },
    ],
  },
  {
    kind: 'section',
    title: 'Footprint',
    visible: (_s, r) => !isOmni(r),
    fields: [
      { kind: 'select', key: 'fp', label: 'Footprint on', structural: true, options: [{ value: 'perp', label: 'Plane square to the beam' }, { value: 'ground', label: 'Flat ground (beam looking down)' }] },
      { kind: 'number', key: 'R', symbol: 'R', label: 'Slant range', units: U_R, unitKey: 'RUnit', unitFamily: 'none', min: 1e-3, max: 1e8, limitNote: 'The range is the distance along the beam axis from the antenna to where the footprint is measured. It must be more than 0.', help: 'Distance along the beam axis to the footprint centre.' },
      { kind: 'number', key: 'eps', symbol: 'ε', label: 'Grazing angle', suffix: '°', min: 0.01, max: 90, visible: (s) => s.fp === 'ground', limitNote: 'The grazing angle is how steeply the beam axis meets the ground: 90° looks straight down, and at 0° the axis never reaches the ground.', help: 'Angle between the beam axis and the ground at the footprint centre (90° = straight down). The E-plane is taken as the vertical plane.' },
    ],
  },
  {
    kind: 'section',
    title: 'Uniform linear array',
    fields: [
      { kind: 'number', key: 'N', symbol: 'N', label: 'Elements', integer: true, min: 2, max: 1000 },
      { kind: 'number', key: 'dLam', symbol: 'd', label: 'Spacing', suffix: 'λ', min: 0.01, max: 20, limitNote: 'Elements need a spacing of more than 0; this page accepts 0.01 λ to 20 λ.', help: 'Centre-to-centre spacing in wavelengths.' },
      { kind: 'select', key: 'arr', label: 'Beam direction', structural: true, options: [{ value: 'broadside', label: 'Broadside (β = 0)' }, { value: 'endfire', label: 'Ordinary endfire (β = −kd)' }, { value: 'scan', label: 'Scanned to θ₀' }] },
      { kind: 'number', key: 'th0', symbol: 'θ₀', label: 'Scan angle from axis', suffix: '°', min: 0, max: 180, visible: (s) => s.arr === 'scan', help: 'Beam direction measured from the array axis (90° = broadside, 0° = endfire).' },
    ],
  },
];

const fDeg = (v: number, d = 2) => `${v.toFixed(d)}°`;
const fdB = (v: number, d = 2) => `${v.toFixed(d)}`.replace('-', '−');
const dB = (x: number) => 10 * Math.log10(x);
const fL = (v: number) => si(v, 'm', 4);

export function compute(st: BeamState): CalcReport {
  try {
    return run(st);
  } catch (e) {
    return { ...errorReport(ID, e), solveFor: st.solveFor };
  }
}

function num(name: string, v: unknown): number {
  if (typeof v !== 'number' || !Number.isFinite(v)) throw new InputError(`${name} is not a number.`, [`${name} needs a finite number.`]);
  return v;
}

function run(st: BeamState): CalcReport {
  const s: BeamState = { ...st };
  const omni = s.beam === 'omni';
  if (!['g', 'thE', 'thH'].includes(s.solveFor)) throw new InputError(`Unknown solve-for choice "${String(s.solveFor)}".`, ['Click ◎ beside the gain or a beamwidth to choose what to solve for.']);
  if (omni && s.solveFor === 'thH') s.solveFor = 'thE';
  const cls = omni ? OMNI : DIRECTIONAL;
  if (!cls.includes(s.formula)) s.formula = cls[0];
  for (const [k, name] of [['eta', 'Radiation efficiency'], ['f', 'Frequency'], ['R', 'Slant range'], ['dLam', 'Spacing']] as const)
    if (!(num(name, s[k]) > 0)) throw new InputError(`${name} must be more than 0.`, [name === 'Radiation efficiency' ? 'Gain is efficiency times directivity; an antenna that radiates nothing has no gain to compute.' : `${name} must be a positive number.`]);
  if (s.eta > 100) throw new InputError(`Radiation efficiency (${s.eta} %) cannot be more than 100 %.`, ['An antenna cannot radiate more power than it is fed, so its efficiency is at most 100 %.', 'To fix it, enter 100 % or less.']);
  const eta = s.eta / 100;
  const solveTh = s.solveFor === 'thE' || s.solveFor === 'thH';
  const D_of = (thE: number, thH: number) => directivity(s.formula, thE, thH);

  // ── solve a beamwidth for the target gain (directivity = gain / efficiency)
  if (solveTh) {
    num('Gain', s.g);
    const Dt = 10 ** (s.g / 10) / eta;
    if (Dt < 1)
      return failReport(ID, `The target gain (${fdB(s.g)} dBi) with ${+s.eta.toPrecision(4)} % efficiency means a directivity below 0 dBi.`, [
        'Directivity compares the peak radiation intensity with its average over all directions. The peak can never be below the average, so directivity is at least 1 (0 dBi), and no beamwidth gives less.',
        { eq: `D = G / η = ${Dt.toPrecision(3)}` },
        `To fix it, ask for at least ${fdB(dB(eta))} dBi, or lower the efficiency if the antenna really is that lossy.`,
      ], { solveFor: s.solveFor });
    const other = s.solveFor === 'thE' ? num('H-plane beamwidth', s.thH) : num('E-plane beamwidth', s.thE);
    if (!omni && !(other >= TH_MIN && other <= 180)) throw new InputError('The other beamwidth must be between 0.01° and 180°.', [LIMIT_TH]);
    const g = (th: number) => dB(s.solveFor === 'thE' ? D_of(th, other) : D_of(other, th));
    const res = invert(g, dB(Dt), { lo: TH_MIN, hi: 180, log: true, samples: 240 });
    if (!res.ok || !res.roots.length) {
      const dHi = g(TH_MIN);
      const which = s.solveFor === 'thE' ? 'E-plane' : 'H-plane';
      if (dB(Dt) > dHi)
        return failReport(ID, `The target gain (${fdB(s.g)} dBi) needs an ${which} beamwidth below 0.01° with the other one at ${+other.toPrecision(4)}°.`, [
          'A narrower beam concentrates the power into a smaller solid angle, so gain rises as the beamwidths shrink. With the other plane held, even a 0.01° beam does not reach this gain.',
          `To fix it, lower the target gain or narrow the other beamwidth (${omni ? 'elevation' : s.solveFor === 'thE' ? 'H-plane' : 'E-plane'}).`,
        ], { solveFor: s.solveFor });
      const dLo = Math.min(...[1, 30, 60, 90, 120, 150, 180].map((t) => g(t)));
      return failReport(ID, `The target gain (${fdB(s.g)} dBi) is too low for this formula: even a 180° ${which} beam gives about ${fdB(dLo, 1)} dBi.`, [
        'Gain falls as the beam widens, but the formula stops at a 180° beamwidth in each plane.',
        omni ? 'An omnidirectional antenna with a very broad elevation beam (a short dipole has 90°) still has about 1.5–1.8 dBi.' : `With the other plane at ${+other.toPrecision(4)}°, even the broadest beam in this plane stays above the target.`,
        'To fix it, raise the target gain, widen the other beamwidth, or lower the radiation efficiency if the antenna is lossy.',
      ], { solveFor: s.solveFor });
    }
    // The F.1336 forms turn upward above ~135°, so a gain can have two beamwidths: keep the one nearest the value
    // already in the box (a consistent state then solves back to itself; the harness round trip relies on this).
    const cur = s.solveFor === 'thE' ? s.thE : s.thH;
    const ref = Number.isFinite(cur) && cur > 0 ? cur : res.roots[0];
    const th = res.roots.reduce((a, b) => (Math.abs(Math.log(b / ref)) < Math.abs(Math.log(a / ref)) ? b : a));
    if (s.solveFor === 'thE') s.thE = th;
    else s.thH = th;
  }
  const thE = num('E-plane beamwidth', s.thE);
  const thH = omni ? thE : num('H-plane beamwidth', s.thH);
  if (!(thE > 0) || !(thH > 0)) throw new InputError('Beamwidths must be more than 0°.', [LIMIT_TH]);
  const D = D_of(thE, thH);
  if (!(D > 0) || !Number.isFinite(D))
    return failReport(ID, `This formula gives no directivity for an elevation beamwidth of ${+thE.toPrecision(4)}°.`, ['The curve fit is only meant for beams up to about 180°. To fix it, narrow the beamwidth or choose another formula.'], { solveFor: s.solveFor });
  const G = dB(D * eta);
  if (s.solveFor === 'g') s.g = G;

  const report: CalcReport = { ...emptyReport(ID), solveFor: s.solveFor };
  const { warnings, notes } = report;
  const it = (key: string, label: string, value: number | string | boolean | null, unit: string, display: string, extra: Partial<ResultItem> = {}): ResultItem => ({ key, label, value, unit, display, ...extra });
  const primary: ResultItem[] = [];
  if (s.solveFor === 'thE') primary.push(it('thE', omni ? 'Elevation beamwidth' : 'E-plane beamwidth', thE, '°', fDeg(thE), { symbol: 'θ_E', primary: true, solved: true, note: `for ${fdB(s.g)} dBi` }));
  if (s.solveFor === 'thH') primary.push(it('thH', 'H-plane beamwidth', thH, '°', fDeg(thH), { symbol: 'θ_H', primary: true, solved: true, note: `for ${fdB(s.g)} dBi` }));
  primary.push(it('g', 'Gain', G, 'dBi', `${fdB(G)} dBi`, { symbol: 'G', primary: true, solved: s.solveFor === 'g', note: s.solveFor === 'g' ? `${FORMULA_SHORT[s.formula]} · η = ${+s.eta.toPrecision(4)} %` : 'target (met exactly)' }));
  primary.push(it('d', 'Directivity', dB(D), 'dBi', `${fdB(dB(D))} dBi`, { symbol: 'D', primary: true, note: `${D.toPrecision(4)} × isotropic` }));
  const rest: ResultItem[] = [];
  const gB = 'Beam';
  if (s.solveFor !== 'thE') rest.push(it('thE', omni ? 'Elevation beamwidth' : 'E-plane beamwidth', thE, '°', fDeg(thE), { symbol: 'θ_E', group: gB }));
  if (!omni && s.solveFor !== 'thH') rest.push(it('thH', 'H-plane beamwidth', thH, '°', fDeg(thH), { symbol: 'θ_H', group: gB }));
  rest.push(it('omegaA', 'Beam solid angle 4π/D', (4 * Math.PI) / D, 'sr', `${((4 * Math.PI) / D).toPrecision(4)} sr`, { symbol: 'Ω_A', group: gB, note: `${(((4 * Math.PI) / D) * (180 / Math.PI) ** 2).toPrecision(4)} deg²` }));
  const ae = (D * eta * (C0 / s.f) ** 2) / (4 * Math.PI);
  rest.push(it('ae', 'Effective area', ae, 'm²', ae >= 1e-2 ? `${ae.toPrecision(4)} m²` : `${(ae * 1e4).toPrecision(4)} cm²`, { symbol: 'A_e', group: gB, note: 'G λ²/4π' }));

  // ── comparison of formulas (Tables) and the exact cosⁿ reference
  const exact = omni ? (thE < 180 ? cosNOmni(thE) : null) : Math.abs(thE - thH) <= 1e-9 * thE && thE < 180 ? cosNDirectional(thE) : null;
  const rows = cls.map((k) => ({ k, d: directivity(k, thE, thH) }));
  const table: TableSpec = {
    id: 'formulas',
    title: 'Directivity by formula',
    columns: [{ key: 'formula', label: 'Formula', align: 'left' }, { key: 'd', label: 'D', unit: 'dBi' }, { key: 'g', label: 'G', unit: 'dBi' }, { key: 'delta', label: 'vs selected', unit: 'dB' }],
    rows: [],
    display: [],
    note: exact != null ? `Exact reference: a ${omni ? 'cosᵐ elevation pattern, uniform in azimuth' : 'round cosⁿ beam'} with the same −3 dB width and no sidelobes (directivity ${omni ? '2Γ((m+3)/2)/(√π Γ((m+2)/2))' : '2(n + 1)'}).` : 'The exact cosⁿ reference needs a round beam (θ_E = θ_H) below 180°.',
  };
  const push = (label: string, d: number) => {
    const ok = d > 0 && Number.isFinite(d);
    table.rows.push({ formula: label, d: ok ? dB(d) : null, g: ok ? dB(d * eta) : null, delta: ok ? dB(d) - dB(D) : null });
    table.display!.push({ formula: label, d: ok ? fdB(dB(d)) : '—', g: ok ? fdB(dB(d * eta)) : '—', delta: ok ? fdB(dB(d) - dB(D)) : '—' });
  };
  for (const r of rows) push(FORMULA_LABEL[r.k] + (r.k === s.formula ? ' (selected)' : ''), r.d);
  if (exact != null) {
    push(omni ? 'Exact cosᵐ elevation pattern' : 'Exact round cosⁿ beam', exact);
    rest.push(it('dExact', 'Exact for a sidelobe-free beam', dB(exact), 'dBi', `${fdB(dB(exact))} dBi`, { group: gB, note: `${omni ? 'cosᵐ' : 'cosⁿ'} pattern, ${fdB(dB(D) - dB(exact))} dB off`, tone: Math.abs(dB(D) - dB(exact)) > 1 ? 'warn' : '' }));
  }
  report.tables.push(table);

  // ── aperture for the beam
  const lambda = C0 / s.f;
  const circ = CIRCULAR.includes(s.taper);
  if (s.taper === 'taylor') {
    num('Taylor sidelobe level', s.sll);
    if (!(s.sll > 13.27)) throw new InputError(`The Taylor sidelobe level (${s.sll} dB) must be more than 13.3 dB.`, ['A uniform line source has −13.3 dB first sidelobes; a Taylor taper lowers them, so its design level must be lower (a larger positive number).', 'To fix it, enter 15 dB or more, or choose the uniform taper.']);
    if (!Number.isInteger(s.nbar) || s.nbar < 2) throw new InputError('Taylor n̄ must be a whole number of 2 or more.', ['n̄ counts the nearly equal sidelobes next to the main beam; 4 to 8 is typical.']);
  }
  const k = beamFactor(s.taper, s.sll, s.nbar);
  const eTaper = taperEfficiency(s.taper, s.sll, s.nbar);
  const LE = apertureFor(k, lambda, thE);
  const LH = apertureFor(k, lambda, thH);
  const gA = 'Aperture';
  rest.push(it('lambda', 'Wavelength', lambda, 'm', fL(lambda), { symbol: 'λ', group: gA }));
  rest.push(it('lE', omni ? 'Vertical aperture (array length)' : circ ? 'Aperture diameter, E-plane' : 'Aperture length, E-plane', LE, 'm', fL(LE), { symbol: 'L_E', group: gA, note: `${(LE / lambda).toPrecision(4)} λ` }));
  if (!omni) rest.push(it('lH', circ ? 'Aperture diameter, H-plane' : 'Aperture length, H-plane', LH, 'm', fL(LH), { symbol: 'L_H', group: gA, note: `${(LH / lambda).toPrecision(4)} λ` }));
  rest.push(it('kTaper', 'Beam factor', k, '', `sin(θ/2) = ${k.toFixed(4)} λ/L`, { group: gA, note: `θ ≈ ${(2 * k * 57.29578).toFixed(1)}° λ/L for a large aperture` }));
  const effAp = circ ? eTaper : eTaper * eTaper;
  if (!omni) {
    const area = circ ? (Math.PI / 4) * LE * LH : LE * LH;
    const dAp = (4 * Math.PI * area * effAp) / lambda ** 2;
    rest.push(it('dAp', 'Aperture directivity', dB(dAp), 'dBi', `${fdB(dB(dAp))} dBi`, { group: gA, note: `4π A ε_t/λ², taper efficiency ${(effAp * 100).toFixed(1)} %` }));
  }
  if (s.taper === 'taylor') {
    const { A } = taylorParams(s.sll, s.nbar);
    if (s.nbar < 2 * A * A + 0.5) warnings.push(`n̄ = ${s.nbar} is below 2A² + ½ = ${(2 * A * A + 0.5).toFixed(2)} for ${s.sll} dB sidelobes: the Taylor distribution then rises toward the aperture edges. Use n̄ ≥ ${Math.ceil(2 * A * A + 0.5)}.`);
  }
  if (Math.min(LE, omni ? LE : LH) < lambda) warnings.push(`An aperture dimension is under one wavelength (λ = ${fL(lambda)}): the scalar aperture model ignores the element pattern and edge effects there, so the size is only indicative.`);
  if (circ && !omni && Math.abs(LE / LH - 1) > 0.02) notes.push('A circular taper with unequal beamwidths gives an elliptical aperture: the E- and H-plane diameters are its two axes.');

  // ── footprint
  if (!omni) {
    const gF = 'Footprint';
    const R = s.R;
    if (s.fp === 'perp') {
      const wE = perpWidth(R, thE);
      const wH = perpWidth(R, thH);
      rest.push(
        it('wE', 'Width, E-plane', wE, 'm', fL(wE), { group: gF, note: `2R tan(θ_E/2) at R = ${fL(R)}` }),
        it('wH', 'Width, H-plane', wH, 'm', fL(wH), { group: gF }),
        it('area', 'Footprint area (ellipse)', (Math.PI / 4) * wE * wH, 'm²', `${si((Math.PI / 4) * wE * wH, 'm²', 4)}`, { group: gF }),
      );
    } else {
      num('Grazing angle', s.eps);
      if (!(s.eps > 0 && s.eps <= 90)) throw new InputError('The grazing angle must be more than 0° and at most 90°.', ['It is the angle between the beam axis and the ground; at 0° the axis runs along the ground and never meets it.']);
      const fp = groundFootprint(R, s.eps, thE, thH);
      rest.push(
        it('h', 'Antenna height', fp.h, 'm', fL(fp.h), { group: gF, note: 'R sin ε' }),
        it('x0', 'Ground distance to centre', fp.x0, 'm', fL(fp.x0), { group: gF }),
        it('near', 'Near −3 dB edge', fp.near, 'm', fL(fp.near), { group: gF, note: fp.near < 0 ? 'behind the point below the antenna' : 'from the point below the antenna' }),
        it('far', 'Far −3 dB edge', fp.far, 'm', fp.far == null ? 'never reaches the ground' : fL(fp.far), { group: gF, tone: fp.far == null ? 'warn' : '' }),
        it('len', 'Footprint length', fp.length, 'm', fp.length == null ? 'unbounded' : fL(fp.length), { group: gF }),
        it('wH', 'Footprint width at centre', fp.width, 'm', fL(fp.width), { group: gF, note: '2R tan(θ_H/2)' }),
      );
      if (fp.far == null) warnings.push(`The upper −3 dB edge points at or above the horizon (grazing angle ${+s.eps.toPrecision(4)}° ≤ θ_E/2 = ${+(thE / 2).toPrecision(4)}°), so the footprint has no far edge on flat ground. Steepen the beam or narrow θ_E.`);
    }
  }

  // ── linear array
  const N = s.N;
  if (!Number.isInteger(N) || N < 2) throw new InputError('The number of elements must be a whole number of 2 or more.', ['An array needs at least two elements.']);
  const th0 = s.arr === 'broadside' ? 90 : s.arr === 'endfire' ? 0 : num('Scan angle', s.th0);
  const beta = arrayBeta(s.dLam, th0);
  const hp = arrayHPBW(N, s.dLam, th0);
  const dArr = arrayDirectivity(N, s.dLam, beta);
  const gl = gratingLobes(s.dLam, th0);
  const dmax = maxSpacing(th0);
  const gL = 'Uniform linear array (isotropic elements)';
  rest.push(
    it('arrHpbw', 'Array −3 dB beamwidth', hp ? hp.hpbw : null, '°', hp ? fDeg(hp.hpbw) : 'no −3 dB point', { group: gL, note: hp && (hp.lo === 0 || hp.hi === 180) ? 'conical beam around the axis' : `${N} × ${+s.dLam.toPrecision(4)} λ, main beam at ${+th0.toPrecision(4)}°` }),
    it('arrD', 'Array directivity', dB(dArr), 'dBi', `${fdB(dB(dArr))} dBi`, { group: gL, note: `≈ ${s.arr === 'endfire' ? '4Nd/λ' : '2Nd/λ'} = ${fdB(dB((s.arr === 'endfire' ? 4 : 2) * N * s.dLam))} dBi` }),
  );
  if (s.arr !== 'scan') {
    const ap = balanisHPBW(N, s.dLam, s.arr);
    rest.push(it('arrHpbwApprox', 'Balanis approximation', ap, '°', ap == null ? 'n/a (array too short)' : fDeg(ap), { group: gL, note: s.arr === 'broadside' ? '2[π/2 − acos(1.391λ/πNd)]' : '2 acos(1 − 1.391λ/πNd)' }));
  }
  rest.push(
    it('dMax', 'Largest spacing, no grating lobe', dmax, 'λ', `${dmax.toFixed(3)} λ`, { group: gL, note: '1/(1 + |cos θ₀|)' }),
    it('grating', 'Grating lobes', gl.length, '', gl.length ? gl.map((g) => fDeg(g, 1)).join(', ') : 'none', { group: gL, tone: gl.length ? 'fail' : 'pass' }),
  );
  if (gl.length) warnings.push(`The array has grating lobes at ${gl.map((g) => fDeg(g, 1)).join(', ')} from the axis: the spacing (${+s.dLam.toPrecision(4)} λ) is above ${dmax.toFixed(3)} λ for a beam at ${+th0.toPrecision(4)}°. Reduce the spacing below that, or use directive elements whose own pattern suppresses those directions.`);

  report.results = [...primary, ...rest];

  // ── warnings on the formula itself
  if (!omni && Math.max(thE, thH) > 90 && s.formula !== 'sector') warnings.push(`A beamwidth above 90° is outside what ${s.formula === 'kraus' ? 'Kraus’' : 'Tai & Pereira’s'} formula was made for (a single narrow main lobe); compare the other rows in the Tables tab and treat the result as rough.`);
  if (exact != null && Math.abs(dB(D) - dB(exact)) > 1) warnings.push(`The selected formula is ${fdB(Math.abs(dB(D) - dB(exact)), 1)} dB ${dB(D) > dB(exact) ? 'above' : 'below'} the exact directivity of a sidelobe-free ${omni ? 'cosᵐ' : 'cosⁿ'} beam of this width. Real antennas with sidelobes sit lower still; use the formula that matches your pattern.`);
  if ((s.formula === 'sector' || s.formula === 'omniGauss') && thE > 45) warnings.push(`The ITU-R F.1336 closed form replaces the elevation integral over ±90° by an infinite one; that is exact to 0.03 % up to a 45° elevation beam but drifts beyond it (and the formula turns upward above 135°). At θ_E = ${+thE.toPrecision(4)}° treat it as rough, or use Tai & Pereira.`);
  if (D < 1) warnings.push(`The formula gives a directivity below 0 dBi (${fdB(dB(D))} dBi), which no antenna can have: the elevation beam is too broad for this curve fit. Narrow it or use another formula.`);
  notes.push(omni ? 'Omnidirectional: uniform in azimuth, θ_E is the elevation −3 dB width.' : 'Beamwidth formulas assume one main lobe and ignore sidelobes; real antennas with sidelobes have less directivity than they predict.');
  if (s.formula === 'sector') notes.push('Sector form: θ_H is the width of a flat azimuth sector (power outside it is zero), θ_E a Gaussian elevation beam.');
  notes.push('Aperture sizes use the scalar pattern of the taper, sin(θ/2) = kλ/L, without the element (obliquity) factor.');

  report.summary = `${omni ? 'Omnidirectional' : 'Directional'} · θ_E ${fDeg(thE, 1)}${omni ? '' : ` × θ_H ${fDeg(thH, 1)}`} · ${fdB(G)} dBi (${FORMULA_SHORT[s.formula]}) · ${si(s.f, 'Hz', 4)}`;
  report.details = { D, G, thE, thH, LE, LH, k, effTaper: eTaper, exact, arrayHpbw: hp, arrayD: dArr, grating: gl };
  report.graphs = graphs(s, thE, thH, D, eta, hp, gl, lambda, LE);
  return report;
}

function logspace(a: number, b: number, n: number): number[] {
  return Array.from({ length: n }, (_, i) => a * (b / a) ** (i / (n - 1)));
}

function graphs(s: BeamState, thE: number, thH: number, D: number, eta: number, hp: ReturnType<typeof arrayHPBW>, gl: number[], lambda: number, LE: number): GraphSpec[] {
  const omni = s.beam === 'omni';
  const out: GraphSpec[] = [];
  const xs = logspace(1, 179.9, 200);
  const cols = ['#1f4e5f', '#c47b17', '#4f8a8b'];
  const series: NonNullable<GraphSpec['series']> = (omni ? OMNI : DIRECTIONAL).map((k, i) => ({
    label: FORMULA_SHORT[k],
    x: xs,
    y: xs.map((t) => dB(Math.max(directivity(k, t, omni ? t : thH), 1e-3))),
    color: cols[i],
    width: k === s.formula ? 2.4 : 1.4,
  }));
  const round = omni || Math.abs(thE - thH) <= 1e-9 * thE;
  if (round) series.push({ label: omni ? 'exact cosᵐ' : 'exact cosⁿ', x: xs, y: xs.map((t) => dB(omni ? cosNOmni(t) : cosNDirectional(t))), color: '#9a8f7a', dash: [5, 3], width: 1.5 });
  out.push({
    id: 'd-vs-bw',
    title: 'Directivity vs beamwidth',
    subtitle: omni ? 'Omnidirectional, vs elevation beamwidth' : round ? 'Round beam (θ_H = θ_E)' : `θ_H held at ${fDeg(thH, 1)}`,
    x: { label: omni ? 'Elevation beamwidth θ_E' : 'E-plane beamwidth θ_E', unit: '°', log: true },
    y: [{ id: 'd', label: 'Directivity', unit: 'dBi' }],
    series,
    markers: [{ x: thE, y: dB(D), label: `${fdB(dB(D), 1)} dBi`, axis: 'd' }],
    vlines: [{ value: thE, label: '', color: '#9a8f7a', dash: [2, 3] }],
  });

  // aperture size vs beamwidth for the tapers of this family
  const fam: TaperId[] = CIRCULAR.includes(s.taper) ? ['circ0', 'circ1', 'circ2'] : ['uniform', 'cosine', 'cos2', 'taylor'];
  const xa = logspace(0.5, 179, 160);
  out.push({
    id: 'aperture',
    title: 'Aperture vs beamwidth',
    subtitle: `L = kλ/sin(θ/2) · λ = ${fL(lambda)}`,
    x: { label: 'Beamwidth θ', unit: '°', log: true },
    y: [{ id: 'l', label: 'Aperture / λ', unit: '', log: true }],
    series: fam.map((t, i) => ({ label: TAPERS.find((o) => o.value === t)!.label.split(': ')[1] + (t === 'taylor' ? ` ${s.sll} dB` : ''), x: xa, y: xa.map((th) => apertureFor(beamFactor(t, s.sll, s.nbar), 1, th)), color: ['#1f4e5f', '#c47b17', '#4f8a8b', '#6b5b95'][i], width: t === s.taper ? 2.4 : 1.4 })),
    markers: [{ x: thE, y: LE / lambda, label: `L_E ${(LE / lambda).toPrecision(3)} λ`, axis: 'l' }],
  });

  // array factor
  const th0 = s.arr === 'broadside' ? 90 : s.arr === 'endfire' ? 0 : s.th0;
  const beta = arrayBeta(s.dLam, th0);
  const n = Math.min(4001, Math.max(721, 40 * s.N * Math.ceil(s.dLam)));
  const ta = Array.from({ length: n }, (_, i) => (180 * i) / (n - 1));
  out.push({
    id: 'array',
    title: 'Array factor',
    subtitle: `${s.N} elements · d = ${+s.dLam.toPrecision(4)} λ · −3 dB ${hp ? fDeg(hp.hpbw, 1) : '—'}`,
    x: { label: 'Angle from array axis θ', unit: '°' },
    y: [{ id: 'af', label: 'Array factor', unit: 'dB', min: -40, max: 0 }],
    series: [{ label: '|AF|', x: ta, y: ta.map((t) => Math.max(20 * Math.log10(Math.max(arrayAF(s.N, s.dLam, beta, (t * Math.PI) / 180), 1e-6)), -60)), color: '#1f4e5f', width: 1.8 }],
    hlines: [{ value: -3.0103, label: '−3 dB', color: '#9a8f7a', dash: [3, 3] }],
    vlines: gl.map((g) => ({ value: g, label: 'grating', color: '#8b1e1e', dash: [5, 3] })),
    markers: hp ? [{ x: hp.lo, y: -3.0103, axis: 'af' }, { x: hp.hi, y: -3.0103, axis: 'af' }] : [],
    xRange: [0, 180],
  });
  void eta;
  return out;
}

export const def: CalcDef<BeamState> = {
  id: ID,
  version: '0.1.1',
  method:
    'Directivity from −3 dB beamwidths: Kraus 41 253/(θ_Eθ_H) and Tai & Pereira 72 815/(θ_E² + θ_H²) (Balanis, Antenna Theory §2.7), the ITU-R F.1336-5 Annex 2 sector form 38 750/(φθ)·e^{θ²/36 400}, and for omnidirectional patterns Pozar’s fit (F.1336-5 eq. 5a), McDonald and the Gaussian-elevation form; compared with the exact directivity of a cosⁿ beam. Beamwidths solved by Brent inversion. Aperture size sin(θ/2) = kλ/L from the half-power point of uniform, cosine, cosine², Taylor n̄ line sources and (1 − r²)ⁿ circular tapers. Footprint by cone geometry. Uniform linear array (Balanis ch. 6): exact HPBW from the array factor, exact directivity N²/(N + 2Σ(N − m) sinc(mkd) cos mβ), grating lobes where ψ = 2πm.',
  fields,
  defaults,
  solve: {
    default: 'g',
    analysis: 'g',
    options: [
      { key: 'g', label: 'Gain from the beamwidths' },
      { key: 'thE', label: 'E-plane (elevation) beamwidth for a target gain' },
      { key: 'thH', label: 'H-plane beamwidth for a target gain' },
    ],
  },
  compute,
  examples: [
    { id: 'x-band-horn', label: 'X-band horn, 18° × 20° → gain (Kraus)', state: defaults() },
    { id: 'kraus-30db', label: 'Beamwidth for 30 dBi, round beam (θ_H = 6°, Tai & Pereira)', state: { ...defaults(), solveFor: 'thE', formula: 'tai', thH: 6, thE: 6, g: 30, taper: 'circ1', f: 12e9, fUnit: 'GHz' } },
    { id: 'sector-65', label: 'Cellular sector antenna 65° × 7° at 1.9 GHz, F.1336 sector form', state: { ...defaults(), formula: 'sector', thE: 7, thH: 65, eta: 85, f: 1.9e9, fUnit: 'GHz', taper: 'taylor', sll: 20, nbar: 4, fp: 'ground', R: 600, RUnit: 'm', eps: 4, N: 10, dLam: 0.8, arr: 'scan', th0: 96 } },
    { id: 'omni-collinear', label: 'Omnidirectional collinear, 15° elevation beam (Pozar / F.1336)', state: { ...defaults(), beam: 'omni', formula: 'pozar', thE: 15, eta: 90, f: 2.44e9, fUnit: 'GHz', taper: 'uniform', N: 6, dLam: 0.75, arr: 'broadside' } },
    { id: 'satellite-spot', label: 'Satellite spot beam 0.5° from 36 000 km, footprint', state: { ...defaults(), thE: 0.5, thH: 0.5, formula: 'tai', f: 20e9, fUnit: 'GHz', taper: 'circ1', fp: 'perp', R: 3.6e7, RUnit: 'km' } },
    { id: 'endfire-grating', label: 'Endfire array, 10 elements at 0.6 λ: grating lobe', state: { ...defaults(), N: 10, dLam: 0.6, arr: 'endfire' } },
  ],
};
