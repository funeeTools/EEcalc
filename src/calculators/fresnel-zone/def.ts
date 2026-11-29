/** Fresnel-zone clearance over an obstacle with earth bulge and knife-edge diffraction — calculator definition. DOM-free. */

import { type CalcDef, type CalcReport, type GraphSpec, type ResultItem, InputError, errorReport, failReport } from '@/core/calc/types';
import type { FieldSpec } from '@/core/form/form';
import { si } from '@/core/units';
import { U_FREQ } from '@/core/unitsets';
import { C_LIGHT } from '@/physics/constants';
import { effRadius } from '../line-of-sight/model';
import { bulge, clearance, fresnelRadius, knifeEdgeLoss, knifeEdgeLossApprox, rayHeight } from './model';

export const ID = 'rf/fresnel-zone';

const U_DIST: Record<string, number> = { km: 1e3, m: 1, mi: 1609.344, nmi: 1852 };
const U_HGT: Record<string, number> = { m: 1, ft: 0.3048, km: 1e3 };

export interface FzState {
  solveFor: 'clr' | 'ht' | 'hr' | 'ho';
  f: number;
  fUnit: string;
  d: number;
  dUnit: string;
  n: number;
  kPreset: string;
  k: number;
  ht: number;
  htUnit: string;
  hr: number;
  hrUnit: string;
  d1: number;
  d1Unit: string;
  ho: number;
  hoUnit: string;
  /** Clearance of the ray over the obstacle, percent of the first Fresnel radius */
  clr: number;
}

const K_PRESETS: Record<string, number> = { std: 4 / 3, geo: 1, sub: 2 / 3 };
const H_MAX = 20e3;
const CLR_LIM = 1e9;

export const defaults = (): FzState => ({
  solveFor: 'clr',
  f: 5.8e9,
  fUnit: 'GHz',
  d: 10e3,
  dUnit: 'km',
  n: 1,
  kPreset: 'std',
  k: 4 / 3,
  ht: 30,
  htUnit: 'm',
  hr: 25,
  hrUnit: 'm',
  d1: 4e3,
  d1Unit: 'km',
  ho: 18,
  hoUnit: 'm',
  clr: 77.1,
});

const HGT_NOTE = 'Heights are above one common datum (sea level, or the lowest point of the path) and must not be negative. 20 km covers the highest mountain sites and aircraft.';

const fields: FieldSpec[] = [
  {
    kind: 'section',
    title: 'Path',
    fields: [
      { kind: 'number', key: 'f', symbol: 'f', label: 'Frequency', units: U_FREQ, unitKey: 'fUnit', min: 1e6, max: 1e12, limitNote: 'The Fresnel-zone and knife-edge picture needs a wavelength far shorter than the path; below 1 MHz ground-wave propagation dominates instead.' },
      { kind: 'number', key: 'd', symbol: 'd', label: 'Path length', units: U_DIST, unitKey: 'dUnit', min: 1, max: 2e6, help: 'Distance between the two antennas.' },
      { kind: 'number', key: 'n', symbol: 'n', label: 'Fresnel zone number', integer: true, min: 1, max: 20, help: 'Which zone radius to report and draw. The clearance rule always uses the first zone (n = 1); higher zones matter for reflections off flat ground or water.' },
      {
        kind: 'select',
        key: 'kPreset',
        label: 'Atmosphere',
        options: [
          { value: 'std', label: 'Standard, k = 4/3' },
          { value: 'geo', label: 'No refraction, k = 1' },
          { value: 'sub', label: 'Sub-refraction, k = 2/3' },
          { value: 'custom', label: 'Custom k' },
        ],
        apply: (v: string, s) => {
          if (K_PRESETS[v] != null) s.k = K_PRESETS[v];
        },
        help: 'Refraction sets the effective earth radius a_e = k × 6371 km used for the bulge. 4/3 is the standard atmosphere; ITU-R P.530 also checks clearance at a low k_e exceeded 99.9 % of the worst month, read from its Fig. 2 for the path length (2/3 is only an example).',
      },
      { kind: 'number', key: 'k', symbol: 'k', label: 'Earth-radius factor', min: 0.1, max: 100, limitNote: 'k below 0.1 does not occur; a refractivity gradient below −157 N/km (ducting) makes k infinite or negative, and 100 is effectively a flat earth.' },
    ],
  },
  {
    kind: 'section',
    title: 'Antennas and obstacle',
    note: 'Heights are above one datum, such as sea level.',
    fields: [
      { kind: 'number', key: 'ht', symbol: 'h_t', label: 'Tx antenna height', units: U_HGT, unitKey: 'htUnit', solvable: true, min: 0, max: H_MAX, limitNote: HGT_NOTE, help: 'Ground elevation at the Tx site plus the mast height.' },
      { kind: 'number', key: 'hr', symbol: 'h_r', label: 'Rx antenna height', units: U_HGT, unitKey: 'hrUnit', solvable: true, min: 0, max: H_MAX, limitNote: HGT_NOTE, help: 'Ground elevation at the Rx site plus the mast height.' },
      { kind: 'number', key: 'd1', symbol: 'd₁', label: 'Obstacle from Tx', units: U_DIST, unitKey: 'd1Unit', min: 0, max: 2e6, help: 'Distance from the Tx antenna to the obstacle (ridge, building, tree line). It must lie between the antennas.' },
      { kind: 'number', key: 'ho', symbol: 'h_o', label: 'Obstacle height', units: U_HGT, unitKey: 'hoUnit', solvable: true, min: 0, max: H_MAX, limitNote: HGT_NOTE, help: 'Top of the obstacle above the datum, without the earth bulge (the page adds it). 0 = flat ground: only the bulge is checked.' },
      { kind: 'number', key: 'clr', symbol: 'c/F₁', label: 'Clearance', suffix: '% F₁', solvable: true, min: -CLR_LIM, max: CLR_LIM, help: 'Height of the ray above the obstacle top as a share of the first Fresnel radius there; negative = the obstacle blocks the ray. 60 % is the classic rule; ITU-R P.530 asks 100 % at k = 4/3 and, at its low k_e, 0 % (isolated obstacle), 30 % (extended obstruction) or 60 % (tropical, > 30 km). Target value when solving for a height.' },
    ],
  },
];

const NAME: Record<string, string> = { f: 'Frequency', d: 'Path length', n: 'Fresnel zone number', k: 'Earth-radius factor', ht: 'Tx antenna height', hr: 'Rx antenna height', d1: 'Obstacle from Tx', ho: 'Obstacle height', clr: 'Clearance' };

export const fmtDist = (m: number) => (m < 1e3 ? si(m, 'm', 4) : `${+(m / 1e3).toPrecision(4)} km`);
export const fmtH = (m: number) => (Math.abs(m) < 1e3 ? `${+m.toPrecision(4)} m` : `${+(m / 1e3).toPrecision(4)} km`).replace(/-/g, '−');
export const fmtPct = (p: number) => (Math.abs(p) < 1e5 ? `${+p.toPrecision(4)} %` : `${p.toExponential(2)} %`).replace(/-/g, '−');
const fmtDb = (x: number) => `${x.toFixed(2)} dB`.replace('-', '−');
const kText = (k: number) => (Math.abs(k - 4 / 3) < 1e-9 ? '4/3' : Math.abs(k - 2 / 3) < 1e-9 ? '2/3' : `${+k.toPrecision(4)}`);

const CLEAR_TXT = 'The radio energy between two antennas travels in a cigar-shaped region around the straight ray, the first Fresnel ellipsoid. An obstacle top must stay a chosen share of its radius below the ray; the ray height at the obstacle is set by the two antenna heights:';
const CLEAR_EQ = { eq: 'c = h_t + (h_r − h_t) d₁/d − (h_o + d₁d₂ / 2ka) = (c/F₁) × √(λ d₁ d₂ / d)' };

export function compute(st: FzState): CalcReport {
  try {
    return run(st);
  } catch (err) {
    return errorReport(ID, err);
  }
}

function run(st: FzState): CalcReport {
  for (const k of ['f', 'd', 'n', 'k', 'ht', 'hr', 'd1', 'ho', 'clr'] as const) {
    if (typeof st[k] !== 'number' || !Number.isFinite(st[k])) throw new InputError(`${NAME[k]} is not a number.`, [`${NAME[k]} needs a finite number, such as 25 or 5.8G.`]);
  }
  if (!['clr', 'ht', 'hr', 'ho'].includes(st.solveFor)) throw new InputError(`Unknown solve-for choice "${String(st.solveFor)}".`, ['Choose the clearance, the Tx or Rx antenna height or the obstacle height as the unknown.']);
  const s: FzState = { ...st };
  if (!(s.f > 0)) throw new InputError('Frequency must be more than 0.', ['The Fresnel-zone radius grows with the wavelength. Enter the carrier frequency, such as 5.8 GHz.']);
  if (!(s.d > 0)) throw new InputError('Path length must be more than 0.', ['Enter the distance between the two antennas.']);
  if (!(s.n >= 1) || !Number.isInteger(s.n)) throw new InputError('Fresnel zone number must be a whole number of at least 1.', ['Zone 1 is the innermost ellipsoid; zone n is bounded by paths n half-wavelengths longer than the direct ray.']);
  if (!(s.k > 0)) throw new InputError('Earth-radius factor must be more than 0.', ['k scales the earth radius for refraction: 4/3 is the standard atmosphere and 1 straight-line geometry.']);
  // a typed path length shorter than the obstacle distance is a real conflict of typed values (harness error-after-edit, kept)
  if (!(s.d1 > 0 && s.d1 < s.d))
    throw new InputError(`The obstacle (${fmtDist(s.d1)} from the Tx) must lie between the two antennas, which are ${fmtDist(s.d)} apart.`, [
      'The Fresnel zone is a closed ellipsoid with the antennas at its two ends: its radius is zero at each antenna and largest at mid-path. An obstacle at or beyond an antenna has no meaning here.',
      { eq: 'R₁ = √(λ d₁ d₂ / (d₁ + d₂)),  d₂ = d − d₁' },
      `To fix it, enter an obstacle distance between 0 and ${fmtDist(s.d)}, or lengthen the path.`,
    ]);
  for (const k of ['ht', 'hr', 'ho'] as const) if (s.solveFor !== k && s[k] < 0) throw new InputError(`${NAME[k]} cannot be negative.`, ['Heights are measured above one datum, such as sea level. Pick the datum at or below the lowest point of the path.']);

  const lambda = C_LIGHT / s.f;
  const d2 = s.d - s.d1;
  const r1 = fresnelRadius(1, lambda, s.d1, d2);
  const b = bulge(s.d1, s.d, s.k);
  const u = s.d1 / s.d;
  const target = (s.clr / 100) * r1;
  if (s.solveFor !== 'clr') {
    const k = s.solveFor;
    const v0 = k === 'ht' ? (target + s.ho + b - s.hr * u) / (1 - u) : k === 'hr' ? (target + s.ho + b - s.ht * (1 - u)) / u : rayHeight(s.ht, s.hr, s.d1, s.d) - b - target;
    const v = v0 > H_MAX && v0 <= H_MAX * (1 + 1e-9) ? H_MAX : v0 < 0 && v0 > -1e-9 * H_MAX ? 0 : v0; // rounding at a limit
    const what = `${fmtPct(s.clr)} clearance`;
    if (v < 0) {
      const detail = k === 'ho'
        ? [CLEAR_TXT, CLEAR_EQ, `Even with no obstacle (flat ground at the datum) the earth bulge of ${fmtH(b)} leaves less than ${what} at ${fmtDist(s.d1)}: the ray is too low there.`, 'To fix it, raise one of the antennas (◎ on a height solves for it), lower the clearance target, or use a lower k only if your climate allows it.']
        : [CLEAR_TXT, CLEAR_EQ, `Even with the ${k === 'ht' ? 'Tx' : 'Rx'} antenna at the datum (0 m), the ray passes the obstacle higher than ${what} would put it, so reaching exactly the target would need an antenna below the datum.`, `Any ${k === 'ht' ? 'Tx' : 'Rx'} height of 0 or more gives more clearance than the target. Raise the target, or solve for the clearance instead (◎ beside it) to see what you get.`];
      return failReport(ID, k === 'ho' ? `No obstacle height gives ${what}: even flat ground at ${fmtDist(s.d1)} leaves less clearance than that.` : `The ${k === 'ht' ? 'Tx' : 'Rx'} antenna height for ${what} would be below the datum (${fmtH(v)}): even at 0 m the ray passes the obstacle higher than that.`, detail, { solveFor: k });
    }
    if (v > H_MAX)
      return failReport(ID, `${what[0].toUpperCase()}${what.slice(1)} would need an ${k === 'ho' ? 'obstacle' : 'antenna'} height of ${fmtH(v)}, more than the largest height this calculator accepts (20 km).`, [CLEAR_TXT, CLEAR_EQ, 'An obstacle close to one antenna lifts the other antenna by a large lever: the needed height grows as d / d₁ or d / d₂.', 'To fix it, lower the clearance target, raise the other antenna, or move the link so the obstacle sits nearer the middle.'], { solveFor: k });
    s[k] = v;
  }
  const cl = clearance({ lambda, d: s.d, d1: s.d1, ht: s.ht, hr: s.hr, ho: s.ho, k: s.k, n: s.n });
  const pct = cl.frac * 100;
  if (s.solveFor === 'clr') {
    if (!(Math.abs(pct) <= CLR_LIM))
      return failReport(ID, `The clearance (${fmtPct(pct)}) is outside the range this calculator shows.`, [CLEAR_TXT, CLEAR_EQ, 'Such a value means the obstacle or the ray is kilometres from the other on a path whose Fresnel zone is centimetres wide. Check the heights and units.'], { solveFor: 'clr' });
    s.clr = pct;
  }

  const warnings: string[] = [];
  const notes: string[] = [];
  const item = (key: string, label: string, value: number, unit: string, display: string, extra: Partial<ResultItem> = {}): ResultItem => ({ key, label, value, unit, display, ...extra });
  const solved = s.solveFor;
  const results: ResultItem[] = [];
  if (solved !== 'clr') {
    const sym = solved === 'ht' ? 'h_t' : solved === 'hr' ? 'h_r' : 'h_o';
    results.push(item(solved, NAME[solved], s[solved], 'm', fmtH(s[solved]), { symbol: sym, primary: true, solved: true, note: `for ${fmtPct(s.clr)} of F₁` }));
  }
  const ok60 = pct >= 60 - 1e-7; // a solved 60 % target lands a rounding error below 60
  const tone60 = ok60 ? 'pass' : pct >= 0 ? 'warn' : 'fail';
  results.push(
    item('clr', 'Clearance', pct, '%', fmtPct(pct), { symbol: 'c/F₁', primary: true, solved: solved === 'clr', tone: solved === 'clr' ? '' : tone60, note: `${fmtH(cl.c)} over the obstacle · rule ≥ 60 %` }),
    item('j', 'Knife-edge loss', cl.j, 'dB', fmtDb(cl.j), { symbol: 'J(ν)', primary: true, tone: cl.j > 3 ? 'fail' : cl.j > 0.5 ? 'warn' : '', note: `ν = ${cl.nu.toFixed(3).replace('-', '−')}${cl.j < 0 ? ' · negative = slight gain' : ''}` }),
    item('rn', `Zone ${s.n} radius at the obstacle`, cl.rn, 'm', fmtH(cl.rn), { symbol: `r_${s.n}`, primary: true, note: `largest at mid-path: ${fmtH(cl.rnMid)}` }),
    item('lambda', 'Wavelength', lambda, 'm', si(lambda, 'm', 4), { symbol: 'λ', group: 'Fresnel zone' }),
    item('r1', 'First-zone radius at the obstacle', cl.r1, 'm', fmtH(cl.r1), { symbol: 'r₁', group: 'Fresnel zone' }),
    item('r60', '60 % of the first zone', 0.6 * cl.r1, 'm', fmtH(0.6 * cl.r1), { symbol: '0.6 r₁', group: 'Fresnel zone', note: 'classic clearance rule' }),
    item('rnMid', `Zone ${s.n} radius at mid-path`, cl.rnMid, 'm', fmtH(cl.rnMid), { symbol: `r_${s.n},mid`, group: 'Fresnel zone' }),
    item('ray', 'Ray height at the obstacle', cl.ray, 'm', fmtH(cl.ray), { symbol: 'h_ray', group: 'Obstacle', note: 'straight line between the antennas' }),
    item('b', 'Earth bulge at the obstacle', cl.b, 'm', fmtH(cl.b), { symbol: 'b', group: 'Obstacle', note: `d₁d₂/(2ka), a_e = ${Math.round(effRadius(s.k) / 1e3)} km` }),
    item('top', 'Obstacle top with bulge', cl.top, 'm', fmtH(cl.top), { symbol: 'h_o + b', group: 'Obstacle' }),
    item('c', 'Clearance', cl.c, 'm', fmtH(cl.c), { symbol: 'c', group: 'Obstacle', tone: cl.c < 0 ? 'fail' : '', note: cl.c < 0 ? 'obstacle above the ray' : 'ray above the obstacle' }),
    item('nu', 'Diffraction parameter', cl.nu, '', cl.nu.toFixed(4).replace('-', '−'), { symbol: 'ν', group: 'Obstacle', note: '= −√2 · c / r₁' }),
    item('jApprox', 'Loss, P.526 approximation', cl.jApprox, 'dB', fmtDb(cl.jApprox), { symbol: 'J₃₁', group: 'Obstacle', note: cl.nu > -0.78 ? 'eq. (31), ν > −0.78' : 'eq. (31) is 0 dB for ν ≤ −0.78' }),
    item('d2', 'Obstacle from Rx', cl.d2, 'm', fmtDist(cl.d2), { symbol: 'd₂', group: 'Obstacle' }),
  );

  // ── validity and advice
  const theta = Math.abs(cl.c) * (1 / s.d1 + 1 / cl.d2);
  if (cl.c < 0 && theta > 0.2) warnings.push(`The diffraction angle is ${((theta * 180) / Math.PI).toFixed(0)}°, beyond the about 12° (0.2 rad) for which ITU-R P.526 gives the knife-edge formula: the loss is only indicative.`);
  if (cl.rn > 0.1 * Math.min(s.d1, cl.d2)) warnings.push(`The zone radius (${fmtH(cl.rn)}) is not small compared with the distance to the nearer antenna (${fmtDist(Math.min(s.d1, cl.d2))}): the ellipsoid formula assumes d₁, d₂ ≫ r. Move the obstacle point away from the antenna or treat it as near-field blockage.`);
  if (s.f < 30e6) warnings.push(`At ${si(s.f, 'Hz', 3)} ground-wave propagation and the ground constants matter more than a single obstacle; use ITU-R P.368 or P.526 §3 for low frequencies.`);
  if (pct < 0) warnings.push(`The obstacle rises ${fmtH(-cl.c)} above the ray: the path is obstructed and loses about ${cl.j.toFixed(1)} dB to diffraction if the obstacle is a sharp edge (a rounded hill loses more). For 60 % clearance raise the Tx antenna by about ${fmtH((0.6 * cl.r1 - cl.c) / (1 - u))} or the Rx antenna by ${fmtH((0.6 * cl.r1 - cl.c) / u)} (◎ on a height solves it exactly).`);
  else if (!ok60) warnings.push(`Only ${fmtPct(pct)} of the first Fresnel zone is clear: the edge still diffracts (about ${cl.j.toFixed(1)} dB). Aim for at least 60 % (100 % at k = 4/3 for ITU-R P.530 links).`);
  notes.push(
    'Single knife-edge model (ITU-R P.526 §4.1): a sharp, thin obstacle across the whole path width. Rounded hills, several obstacles and ground reflections need P.526 §4.2–4.5 or a terrain tool.',
    'Clearance is measured from the obstacle top plus the earth bulge to the straight ray, both above the same datum.',
  );

  const status = ok60 ? { text: 'CLEAR', tone: 'pass' as const } : pct >= 0 ? { text: 'PARTLY CLEAR', tone: 'warn' as const } : { text: 'OBSTRUCTED', tone: 'fail' as const };
  const report: CalcReport = { calc: ID, ok: true, solveFor: solved, results, graphs: [], tables: [], warnings, notes, status };
  report.summary = `${si(s.f, 'Hz', 4)} over ${fmtDist(s.d)} · obstacle at ${fmtDist(s.d1)} · r₁ = ${fmtH(cl.r1)} · k = ${kText(s.k)}`;
  report.details = { ...cl, lambda, ht: s.ht, hr: s.hr, ho: s.ho, clr: pct };
  report.graphs = graphs(s, lambda, cl);
  return report;
}

const SUB = '₀₁₂₃₄₅₆₇₈₉';
const rSym = (n: number) => `r${String(n).replace(/\d/g, (c) => SUB[+c])}`;

function graphs(s: FzState, lambda: number, cl: ReturnType<typeof clearance>): GraphSpec[] {
  const N = 161;
  const xs = Array.from({ length: N }, (_, i) => (s.d * i) / (N - 1));
  if (!xs.includes(s.d1)) xs.push(s.d1);
  xs.sort((a, b) => a - b);
  const km = xs.map((x) => x / 1e3);
  const series: NonNullable<GraphSpec['series']> = [{ label: rSym(s.n), x: km, y: xs.map((x) => fresnelRadius(s.n, lambda, x, s.d - x)), width: 2.2 }];
  if (s.n !== 1) series.push({ label: 'r₁', x: km, y: xs.map((x) => fresnelRadius(1, lambda, x, s.d - x)), width: 1.5, color: '#4f8a8b' });
  series.push({ label: '0.6 r₁', x: km, y: xs.map((x) => 0.6 * fresnelRadius(1, lambda, x, s.d - x)), width: 1.5, color: '#c47b17', dash: [5, 4] });
  // loss against the obstacle height: ν from −3 to +5 around the ray
  const base = cl.ray - cl.b;
  const hs = Array.from({ length: 201 }, (_, i) => base + ((-3 + (8 * i) / 200) * cl.r1) / Math.SQRT2).filter((h) => h >= 0);
  if (s.ho >= 0 && !hs.includes(s.ho)) hs.push(s.ho);
  hs.sort((a, b) => a - b);
  const nuOfH = (h: number) => (-(cl.ray - (h + cl.b)) * Math.SQRT2) / cl.r1;
  const lossGraph: GraphSpec = {
    id: 'loss-vs-ho',
    title: 'Knife-edge loss vs obstacle height',
    subtitle: `at ${fmtDist(s.d1)} from the Tx`,
    x: { label: 'Obstacle height', unit: 'm' },
    y: [{ id: 'j', label: 'Diffraction loss', unit: 'dB' }],
    series: [
      { label: 'J(ν), P.526 eq. 30', x: hs, y: hs.map((h) => knifeEdgeLoss(nuOfH(h))), axis: 'j', width: 2.2 },
      { label: 'eq. 31 approximation', x: hs, y: hs.map((h) => knifeEdgeLossApprox(nuOfH(h))), axis: 'j', width: 1.4, color: '#9a8f7a', dash: [4, 3] },
    ],
    vlines: [
      { value: base - 0.6 * cl.r1, label: '60 % F₁', color: '#c47b17', dash: [5, 4] },
      { value: base, label: 'grazing', color: '#8b1e1e', dash: [5, 4] },
    ],
    markers: [{ x: s.ho, y: cl.j, axis: 'j', label: `${cl.j.toFixed(1)} dB` }],
  };
  return [
    {
      id: 'zone-radius',
      title: 'Fresnel-zone radius along the path',
      x: { label: 'Distance from Tx', unit: 'km' },
      y: [{ id: 'r', label: 'Radius', unit: 'm' }],
      series,
      vlines: [{ value: s.d1 / 1e3, label: `obstacle, d₁ = ${fmtDist(s.d1)}`, color: '#9a8f7a' }],
      markers: [{ x: s.d1 / 1e3, y: cl.rn, label: `${rSym(s.n)} = ${fmtH(cl.rn)}` }],
    },
    lossGraph,
  ];
}

export const def: CalcDef<FzState> = {
  id: ID,
  version: '0.1.0',
  method: 'Fresnel ellipsoid radius √(nλd₁d₂/(d₁+d₂)) (ITU-R P.526-16 eq. 2), clearance of the straight ray over an obstacle plus the earth bulge d₁d₂/(2ka) with a = 6371 km, and single knife-edge loss J(ν) from the Fresnel integrals (P.526-16 eqs. 26, 30, Boersma coefficients §2.7) with the eq. 31 approximation alongside. Antenna and obstacle heights solve in closed form for a clearance target.',
  fields,
  defaults,
  solve: {
    default: 'clr',
    analysis: 'clr',
    options: [
      { key: 'clr', label: 'Clearance from the heights' },
      { key: 'ht', label: 'Tx antenna height for a clearance' },
      { key: 'hr', label: 'Rx antenna height for a clearance' },
      { key: 'ho', label: 'Highest obstacle for a clearance' },
    ],
  },
  compute,
  sync: (s) => {
    const k = K_PRESETS[s.kPreset];
    if (k != null && Math.abs(k - s.k) > 1e-9) s.kPreset = 'custom';
  },
  examples: [
    { id: 'ptp-5g8', label: '5.8 GHz 10 km hop over an 18 m tree line at 4 km', state: defaults() },
    { id: 'knife-900', label: 'Knife edge 25 m above the ray, λ = 1/3 m, 1 km + 1 km (k = 100, near-flat earth)', state: { ...defaults(), f: C_LIGHT * 3, fUnit: 'MHz', d: 2e3, dUnit: 'km', n: 1, kPreset: 'custom', k: 100, ht: 50, hr: 50, d1: 1e3, ho: 75, solveFor: 'clr' } },
    { id: 'wifi-roof', label: '2.4 GHz Wi-Fi bridge, 1 km roof to roof, 8 m tree at 500 m', state: { ...defaults(), f: 2.44e9, d: 1e3, dUnit: 'm', n: 1, kPreset: 'std', k: 4 / 3, ht: 12, hr: 10, d1: 500, d1Unit: 'm', ho: 8, solveFor: 'clr' } },
    { id: 'solve-ht-p530', label: 'Solve: Tx height for 100 % F₁ over a 210 m ridge, 6 GHz, 30 km', state: { ...defaults(), solveFor: 'ht', f: 6e9, d: 30e3, n: 1, kPreset: 'std', k: 4 / 3, hr: 180, d1: 12e3, ho: 210, clr: 100 } },
    { id: 'lora-hill', label: 'LoRa 868 MHz, 10 km, hill top 12 m above the ray: obstructed', state: { ...defaults(), f: 868e6, fUnit: 'MHz', d: 10e3, n: 1, kPreset: 'std', k: 4 / 3, ht: 40, hr: 5, d1: 6e3, ho: 30, solveFor: 'clr' } },
    { id: 'max-obstacle', label: 'Solve: highest building at mid-path for 60 % F₁, 5.8 GHz, 5 km', state: { ...defaults(), solveFor: 'ho', f: 5.8e9, d: 5e3, n: 1, kPreset: 'std', k: 4 / 3, ht: 35, hr: 35, d1: 2.5e3, clr: 60 } },
  ],
};
