/** Radio line of sight over a smooth earth with a k-factor — calculator definition. DOM-free. */

import { type CalcDef, type CalcReport, type GraphSpec, type ResultItem, InputError, errorReport, failReport } from '@/core/calc/types';
import type { FieldSpec } from '@/core/form/form';
import { si } from '@/core/units';
import { U_FREQ } from '@/core/unitsets';
import { C_LIGHT } from '@/physics/constants';
import { bulge, effRadius, fresnelRadius, heightForHorizon, horizon, lineOfSight, rayHeight } from './model';

export const ID = 'rf/line-of-sight';

/** Path distances: km first; no global preference (the "length" family is mm-scale). */
export const U_DIST: Record<string, number> = { km: 1e3, m: 1, mi: 1609.344, nmi: 1852 };
/** Antenna heights: metres first. */
export const U_HGT: Record<string, number> = { m: 1, ft: 0.3048, km: 1e3 };

export interface LosState {
  solveFor: 'dLos' | 'h1' | 'h2';
  h1: number;
  h1Unit: string;
  h2: number;
  h2Unit: string;
  kPreset: string;
  k: number;
  dLos: number;
  dLosUnit: string;
  d: number;
  dUnit: string;
  x: number;
  xUnit: string;
  f: number;
  fUnit: string;
  /** Required clearance at the point, percent of the first Fresnel radius */
  p: number;
}

export const K_PRESETS: Record<string, number> = { std: 4 / 3, geo: 1, sub: 2 / 3 };

export const defaults = (): LosState => ({
  solveFor: 'dLos',
  h1: 40,
  h1Unit: 'm',
  h2: 15,
  h2Unit: 'm',
  kPreset: 'std',
  k: 4 / 3,
  dLos: 42.06e3,
  dLosUnit: 'km',
  d: 25e3,
  dUnit: 'km',
  x: 10e3,
  xUnit: 'km',
  f: 5.8e9,
  fUnit: 'GHz',
  p: 60,
});

const H_MAX = 100e3;
const D_MAX = 1e7;

const fields: FieldSpec[] = [
  {
    kind: 'section',
    title: 'Antennas',
    fields: [
      { kind: 'number', key: 'h1', symbol: 'h₁', label: 'Antenna 1 height', units: U_HGT, unitKey: 'h1Unit', solvable: true, min: 0, max: H_MAX, limitNote: 'Heights are above the local ground under each antenna (the smooth earth). The effective-earth model is meant for terrestrial and airborne links: up to 100 km.', help: 'Height of the antenna centre above the ground below it. Add the site elevation only if the whole path is level with it.' },
      { kind: 'number', key: 'h2', symbol: 'h₂', label: 'Antenna 2 height', units: U_HGT, unitKey: 'h2Unit', solvable: true, min: 0, max: H_MAX, limitNote: 'Heights are above the local ground under each antenna (the smooth earth). The effective-earth model is meant for terrestrial and airborne links: up to 100 km.' },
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
        help: 'Refraction bends radio rays down, as if the earth were flatter. k = 4/3 is the standard atmosphere (dN/dh = −40 N/km), k = 1 the straight-line geometry, k < 1 sub-refraction (2/3 is a common example; ITU-R P.530 takes the low k_e for a clearance check from the path length).',
      },
      { kind: 'number', key: 'k', symbol: 'k', label: 'Earth-radius factor', min: 0.1, max: 100, help: 'Effective earth radius a_e = k × 6371 km. k = 157 / (157 + dN/dh), with the refractivity gradient dN/dh in N-units per km.', limitNote: 'k below 0.1 would mean an extremely sub-refractive atmosphere that does not occur. A gradient below −157 N/km (ducting) makes k infinite or negative: rays then follow the earth and the line-of-sight model no longer applies; 100 is effectively a flat earth.' },
    ],
  },
  {
    kind: 'section',
    title: 'Path',
    fields: [
      { kind: 'number', key: 'dLos', symbol: 'd_LOS', label: 'Line-of-sight distance', units: U_DIST, unitKey: 'dLosUnit', solvable: true, min: 0, max: D_MAX, help: 'The longest path over which the two antennas still see each other: the sum of their radio horizons. Target value when solving for an antenna height.' },
      { kind: 'number', key: 'd', symbol: 'd', label: 'Path length', units: U_DIST, unitKey: 'dUnit', min: 1, max: D_MAX, help: 'Your actual link distance, checked against the line-of-sight distance.' },
      { kind: 'number', key: 'x', symbol: 'd₁', label: 'Point from antenna 1', units: U_DIST, unitKey: 'xUnit', min: 0, max: D_MAX, help: 'Where along the path to report the earth bulge, the ray height and the Fresnel clearance, e.g. a ridge or building. Half the path length is where the bulge is largest.' },
    ],
  },
  {
    kind: 'section',
    title: 'Clearance at the point',
    fields: [
      { kind: 'number', key: 'f', symbol: 'f', label: 'Frequency', units: U_FREQ, unitKey: 'fUnit', min: 1e6, max: 1e12, limitNote: 'The Fresnel-zone picture needs a wavelength much shorter than the path; below 1 MHz ground wave and ionospheric propagation dominate.' },
      { kind: 'number', key: 'p', symbol: 'p', label: 'Required clearance', suffix: '% F₁', min: 0, max: 200, help: 'Clearance below the ray as a share of the first Fresnel-zone radius: 60 % keeps the diffraction loss near 0 dB. ITU-R P.530: 100 % at k = 4/3; at the low k_e 0 % (isolated obstacle), 30 % (extended obstruction) or 60 % (tropical paths > 30 km). 0 = grazing.' },
    ],
  },
];

const NAME: Record<string, string> = { h1: 'Antenna 1 height', h2: 'Antenna 2 height', k: 'Earth-radius factor', dLos: 'Line-of-sight distance', d: 'Path length', x: 'Point from antenna 1', f: 'Frequency', p: 'Required clearance' };

export const fmtDist = (m: number) => (m < 1e3 ? si(m, 'm', 4) : `${+(m / 1e3).toPrecision(m < 1e8 ? 4 : 6)} km`);
export const fmtH = (m: number) => (Math.abs(m) < 1e3 ? `${+m.toPrecision(4)} m` : `${+(m / 1e3).toPrecision(4)} km`);
const kText = (k: number) => (Math.abs(k - 4 / 3) < 1e-9 ? '4/3' : Math.abs(k - 2 / 3) < 1e-9 ? '2/3' : `${+k.toPrecision(4)}`);

const HORIZON_TXT = 'Each antenna sees the smooth earth up to its radio horizon, where its line of sight grazes the surface. Two antennas see each other while the path is no longer than the two horizon distances added together:';
const HORIZON_EQ = { eq: 'd_LOS = √(2 k a h₁ + h₁²) + √(2 k a h₂ + h₂²),  a = 6371 km' };

export function compute(st: LosState): CalcReport {
  try {
    return run(st);
  } catch (err) {
    return errorReport(ID, err);
  }
}

function run(st: LosState): CalcReport {
  for (const k of ['h1', 'h2', 'k', 'dLos', 'd', 'x', 'f', 'p'] as const) {
    if (typeof st[k] !== 'number' || !Number.isFinite(st[k])) throw new InputError(`${NAME[k]} is not a number.`, [`${NAME[k]} needs a finite number, such as 30 or 25k.`]);
  }
  if (!['dLos', 'h1', 'h2'].includes(st.solveFor)) throw new InputError(`Unknown solve-for choice "${String(st.solveFor)}".`, ['Choose the line-of-sight distance, antenna 1 height or antenna 2 height as the unknown.']);
  const s: LosState = { ...st };
  if (!(s.k > 0)) throw new InputError('Earth-radius factor must be more than 0.', ['The k-factor scales the earth radius to account for refraction: k = 4/3 is the standard atmosphere and k = 1 straight-line geometry.', 'Enter a value such as 4/3 (1.333), 1 or 2/3.']);
  for (const k of ['h1', 'h2'] as const) if (s.solveFor !== k && s[k] < 0) throw new InputError(`${NAME[k]} cannot be negative.`, ['Heights are measured from the ground under each antenna. Enter 0 for an antenna on the ground.']);
  if (!(s.d > 0)) throw new InputError('Path length must be more than 0.', ['Enter the distance between the two antennas.']);
  // a typed path length shorter than the point is a real conflict of two typed values (harness error-after-edit, kept)
  if (s.x < 0 || s.x > s.d)
    throw new InputError(`The point from antenna 1 (${fmtDist(s.x)}) must lie on the path, between 0 and the path length (${fmtDist(s.d)}).`, ['The point is where the bulge and the Fresnel clearance are reported, measured from antenna 1 along the path.', `To fix it, enter a point between 0 and ${fmtDist(s.d)}; half the path length (${fmtDist(s.d / 2)}) is where the earth bulge is largest.`]);
  if (!(s.f > 0)) throw new InputError('Frequency must be more than 0.', ['The frequency sets the Fresnel-zone radius at the point. Enter the carrier frequency, such as 5.8 GHz.']);
  if (s.p < 0) throw new InputError('Required clearance cannot be negative.', ['The clearance is how far below the ray the ground must stay, as a share of the first Fresnel radius. 0 % means grazing; enter 0 to 200 %.']);

  const ae = effRadius(s.k);
  /** ground (arc) distance under the tangent from height h: a_e · acos(a_e/(a_e + h)) = a_e · atan(d_h / a_e) */
  const arc = (h: number) => ae * Math.atan(horizon(h, s.k) / ae);
  if (s.solveFor !== 'dLos' && !(s.dLos >= 0)) throw new InputError('Line-of-sight distance cannot be negative.', ['Enter the distance the two antennas must see over.']);
  if (s.solveFor === 'h1' || s.solveFor === 'h2') {
    const k = s.solveFor;
    const other = k === 'h1' ? 'h2' : 'h1';
    const dOther = horizon(s[other], s.k);
    const need = s.dLos - dOther;
    const n = k === 'h1' ? 1 : 2;
    const m = k === 'h1' ? 2 : 1;
    if (need < 0)
      return failReport(ID, `Antenna ${m} alone already sees ${fmtDist(dOther)} to its horizon, more than the line-of-sight distance (${fmtDist(s.dLos)}), so no antenna ${n} height gives exactly that distance.`, [
        HORIZON_TXT,
        HORIZON_EQ,
        `Antenna ${m} at ${fmtH(s[other])} reaches ${fmtDist(dOther)} on its own, so even with antenna ${n} on the ground the line of sight is longer than you asked for: any height of antenna ${n} works.`,
        `To size antenna ${n}, enter a line-of-sight distance above ${fmtDist(dOther)}, or lower antenna ${m}.`,
      ], { solveFor: k });
    let h = heightForHorizon(need, s.k);
    if (h > H_MAX && h <= H_MAX * (1 + 1e-9)) h = H_MAX; // a target typed from a 100 km height lands a rounding error above it
    if (h > H_MAX)
      return failReport(ID, `A line-of-sight distance of ${fmtDist(s.dLos)} would need antenna ${n} at ${fmtH(h)}, more than the largest height this calculator accepts (100 km).`, [
        HORIZON_TXT,
        HORIZON_EQ,
        'The horizon grows only with the square root of the height, so every doubling of the distance needs four times the height.',
        `To fix it, raise antenna ${m}, shorten the line-of-sight distance, or use a relay between the two ends.`,
      ], { solveFor: k });
    s[k] = h;
  }
  const los = lineOfSight(s.h1, s.h2, s.k);
  if (s.solveFor === 'dLos') s.dLos = los.dLos;

  const lambda = C_LIGHT / s.f;
  const x = s.x;
  const d2 = s.d - x;
  const b = bulge(x, s.d, s.k);
  const ray = rayHeight(s.h1, s.h2, x, s.d);
  const above = ray - b; // ray above the local smooth-earth surface at the point
  const r1 = fresnelRadius(1, lambda, x, d2);
  const need = b + (s.p / 100) * r1;
  const hObs = above - (s.p / 100) * r1;
  const within = s.d <= los.dLos * (1 + 1e-12);
  const bMid = bulge(s.d / 2, s.d, s.k);

  const warnings: string[] = [];
  const notes: string[] = [];
  const solved = s.solveFor;
  const item = (key: string, label: string, value: number | string, unit: string, display: string, extra: Partial<ResultItem> = {}): ResultItem => ({ key, label, value, unit, display, ...extra });
  const results: ResultItem[] = [];
  if (solved === 'h1' || solved === 'h2')
    results.push(item(solved, NAME[solved], s[solved], 'm', fmtH(s[solved]), { symbol: solved === 'h1' ? 'h₁' : 'h₂', primary: true, solved: true, note: `for d_LOS = ${fmtDist(s.dLos)} at k = ${kText(s.k)}` }));
  results.push(
    item('dLos', NAME.dLos, s.dLos, 'm', fmtDist(s.dLos), { symbol: 'd_LOS', primary: true, solved: solved === 'dLos', note: solved === 'dLos' ? `k = ${kText(s.k)} · ${fmtDist(los.dLosGeo)} with no refraction` : 'target' }),
    item('within', 'Path within line of sight', within ? 'yes' : 'no', '', within ? `Yes (${fmtDist(los.dLos - s.d)} spare)` : `No (${fmtDist(s.d - los.dLos)} beyond)`, { primary: true, tone: within ? 'pass' : 'fail', note: `path ${fmtDist(s.d)}` }),
    item('hObs', 'Highest obstacle at the point', hObs, 'm', fmtH(hObs), { symbol: 'h_obs', primary: true, tone: hObs < 0 ? 'fail' : '', note: `above ground at ${fmtDist(x)}, keeping ${+s.p.toPrecision(3)} % F₁` }),
    item('dh1', 'Radio horizon of antenna 1', los.dh1, 'm', fmtDist(los.dh1), { symbol: 'd_h1', group: 'Horizons', note: 'slant distance to the tangent point' }),
    item('dh2', 'Radio horizon of antenna 2', los.dh2, 'm', fmtDist(los.dh2), { symbol: 'd_h2', group: 'Horizons' }),
    item('dh1Geo', 'Antenna 1 horizon, k = 1', los.dh1Geo, 'm', fmtDist(los.dh1Geo), { symbol: 'd_h1,geo', group: 'Horizons', note: 'geometric, no refraction' }),
    item('dh2Geo', 'Antenna 2 horizon, k = 1', los.dh2Geo, 'm', fmtDist(los.dh2Geo), { symbol: 'd_h2,geo', group: 'Horizons' }),
    item('dLosGeo', 'Line of sight, k = 1', los.dLosGeo, 'm', fmtDist(los.dLosGeo), { symbol: 'd_LOS,geo', group: 'Horizons' }),
    item('dLosArc', 'Line of sight along the ground', arc(s.h1) + arc(s.h2), 'm', fmtDist(arc(s.h1) + arc(s.h2)), { symbol: 'd_LOS,arc', group: 'Horizons', note: 'great-circle distance on the effective earth' }),
    item('ae', 'Effective earth radius', ae, 'm', `${Math.round(ae / 1e3).toLocaleString('en-US')} km`, { symbol: 'a_e', group: 'Horizons', note: `k × 6371 km, k = ${kText(s.k)}` }),
    item('b', 'Earth bulge at the point', b, 'm', fmtH(b), { symbol: 'b', group: 'At the point', note: `at d₁ = ${fmtDist(x)}` }),
    item('bMid', 'Earth bulge at mid-path', bMid, 'm', fmtH(bMid), { symbol: 'b_mid', group: 'At the point', note: 'the largest along the path' }),
    item('rayAbove', 'Ray above the ground', above, 'm', fmtH(above), { symbol: 'h_ray', group: 'At the point', tone: above < 0 ? 'fail' : '', note: 'straight ray minus the bulge' }),
    item('r1', 'First Fresnel radius', r1, 'm', fmtH(r1), { symbol: 'r₁', group: 'At the point', note: `λ = ${si(lambda, 'm', 3)}` }),
    item('need', 'Required clearance height', need, 'm', fmtH(need), { symbol: 'h_req', group: 'At the point', note: `bulge + ${+s.p.toPrecision(3)} % of r₁` }),
  );

  // ── validity
  const slope = Math.abs(s.h2 - s.h1) / s.d;
  if (slope > Math.tan((5 * Math.PI) / 180)) warnings.push(`The path rises ${((Math.atan(slope) * 180) / Math.PI).toFixed(1)}° from one antenna to the other: the bulge and ray-height formulas assume a nearly horizontal path (below about 5°). Use the exact geometry for steep air-to-ground paths.`);
  if (Math.max(s.h1, s.h2) > 3e3 && s.k !== 1) warnings.push(`An antenna at ${fmtH(Math.max(s.h1, s.h2))} is above the layer where a constant k describes refraction (ITU-R P.834): refraction weakens with height, so the true horizon lies between the k = 1 value (${fmtDist(los.dLosGeo)}) and the k = ${kText(s.k)} value.`);
  if (s.f < 30e6) warnings.push(`Below about 30 MHz (here ${si(s.f, 'Hz', 3)}) ground-wave and ionospheric propagation reach far beyond the radio horizon, so line of sight is not the range limit.`);
  if (!within) warnings.push(`The ${fmtDist(s.d)} path is ${fmtDist(s.d - los.dLos)} beyond the line-of-sight distance: the earth blocks the direct ray and the signal arrives only by diffraction (tens of dB of extra loss). Raise an antenna (◎ on a height solves it) or add a relay.`);
  else if (hObs < 0) warnings.push(`At ${fmtDist(x)} the ${+s.p.toPrecision(3)} % Fresnel clearance is not met even over smooth ground: it needs ${fmtH(-hObs)} more height. Raise the antennas.`);
  notes.push(
    'Smooth spherical earth with one k-factor along the whole path: no terrain, buildings, trees or ducting. Add the obstacles yourself at the point, or check them on the Fresnel-zone page.',
    'Horizon distances (and d_LOS) are slant tangent lengths √(2 a_e h + h²); the distance along the ground is given separately (0.8 % shorter at 100 km height). The common √(2 a_e h) (4.12 √h km for k = 4/3) differs only for very high antennas.',
  );

  const report: CalcReport = { calc: ID, ok: true, solveFor: solved, results, graphs: [], tables: [], warnings, notes };
  report.status = within ? (hObs >= 0 ? { text: 'LINE OF SIGHT', tone: 'pass' } : { text: 'LOW CLEARANCE', tone: 'warn' }) : { text: 'BEYOND HORIZON', tone: 'fail' };
  report.summary = `k = ${kText(s.k)} (a_e = ${Math.round(ae / 1e3)} km) · horizons ${fmtDist(los.dh1)} + ${fmtDist(los.dh2)} · path ${fmtDist(s.d)}`;
  report.details = { ...los, ae, b, bMid, ray, above, r1, need, hObs, lambda, h1: s.h1, h2: s.h2 };
  report.graphs = graphs(s, los.dLos);
  return report;
}

function graphs(s: LosState, dLos: number): GraphSpec[] {
  const n = 161;
  const xs = Array.from({ length: n }, (_, i) => (s.d * i) / (n - 1));
  if (!xs.includes(s.x)) xs.push(s.x);
  xs.sort((a, b) => a - b);
  const lambda = C_LIGHT / s.f;
  const earth = xs.map((x) => bulge(x, s.d, s.k));
  const ray = xs.map((x) => rayHeight(s.h1, s.h2, x, s.d));
  const edge = xs.map((x, i) => ray[i] - (s.p / 100) * fresnelRadius(1, lambda, x, s.d - x));
  const km = (v: number) => v / 1e3;
  const hmax = Math.max(s.h1, s.h2, 1) * 1.5;
  const hs = Array.from({ length: 121 }, (_, i) => (hmax * i) / 120);
  const kk = [...new Set([1, 4 / 3, s.k])].sort((a, b) => a - b);
  const colors = ['#9a8f7a', '#1f4e5f', '#c47b17'];
  return [
    {
      id: 'profile',
      title: 'Path profile over the smooth earth',
      subtitle: `k = ${kText(s.k)} · heights above the chord between the antenna feet`,
      x: { label: 'Distance from antenna 1', unit: 'km' },
      y: [{ id: 'h', label: 'Height', unit: 'm' }],
      series: [
        { label: 'Earth surface', x: xs.map(km), y: earth, axis: 'h', color: '#9a8f7a', width: 2 },
        { label: 'Direct ray', x: xs.map(km), y: ray, axis: 'h', color: '#1f4e5f', width: 2 },
        { label: `Ray − ${+s.p.toPrecision(3)} % F₁`, x: xs.map(km), y: edge, axis: 'h', color: '#4f8a8b', width: 1.4, dash: [5, 4] },
      ],
      vlines: [{ value: km(s.x), label: `d₁ = ${fmtDist(s.x)}`, color: '#9a8f7a' }],
      markers: [{ x: km(s.x), y: rayHeight(s.h1, s.h2, s.x, s.d) - (s.p / 100) * fresnelRadius(1, lambda, s.x, s.d - s.x), axis: 'h', label: 'clearance' }],
      legend: 'below',
    },
    {
      id: 'horizon',
      title: 'Radio horizon vs antenna height',
      x: { label: 'Antenna height', unit: 'm' },
      y: [{ id: 'd', label: 'Horizon distance', unit: 'km' }],
      series: kk.map((k, i) => ({ label: `k = ${kText(k)}`, x: hs, y: hs.map((h) => km(horizon(h, k))), axis: 'd', color: k === s.k ? '#c47b17' : colors[i % 2], width: k === s.k ? 2.2 : 1.5 })),
      markers: [
        { x: s.h1, y: km(horizon(s.h1, s.k)), axis: 'd', label: 'h₁' },
        { x: s.h2, y: km(horizon(s.h2, s.k)), axis: 'd', label: 'h₂' },
      ],
      hlines: [{ value: km(dLos), label: `d_LOS = ${fmtDist(dLos)}`, axis: 'd', color: '#8b1e1e', dash: [5, 4] }],
    },
  ];
}

export const def: CalcDef<LosState> = {
  id: ID,
  version: '0.1.0',
  method: 'Radio horizon √(2 a_e h + h²) over a smooth earth of effective radius a_e = k × 6371 km (ITU-R P.526-16 §1, P.834), line-of-sight distance as the sum of the two horizons, earth bulge d₁d₂/(2a_e) (ITU-R P.530 path profiles) and the first Fresnel radius √(λd₁d₂/d) (P.526-16 eq. 2) at a point. Antenna heights solve in closed form.',
  fields,
  defaults,
  solve: {
    default: 'dLos',
    analysis: 'dLos',
    options: [
      { key: 'dLos', label: 'Line-of-sight distance from the heights' },
      { key: 'h1', label: 'Antenna 1 height for a distance' },
      { key: 'h2', label: 'Antenna 2 height for a distance' },
    ],
  },
  compute,
  sync: (s) => {
    const k = K_PRESETS[s.kPreset];
    if (k != null && Math.abs(k - s.k) > 1e-9) s.kPreset = 'custom';
  },
  examples: [
    { id: 'hop-5g8', label: '5.8 GHz hop, 25 km, 40 m and 15 m masts', state: defaults() },
    { id: 'hop-sub', label: 'Same hop at k = 2/3 with 30 % clearance (P.530, extended obstruction)', state: { ...defaults(), kPreset: 'sub', k: 2 / 3, p: 30 } },
    { id: 'rule-412', label: '100 m mast to the horizon (4.12 √h rule)', state: { ...defaults(), h1: 100, h2: 0, d: 30e3, x: 15e3, kPreset: 'std', k: 4 / 3 } },
    { id: 'marine-vhf', label: 'Marine VHF 156.8 MHz: 50 m coast station to a 3 m boat antenna, 25 km', state: { ...defaults(), h1: 50, h2: 3, d: 25e3, x: 12.5e3, f: 156.8e6, fUnit: 'MHz', p: 60 } },
    { id: 'solve-h2', label: 'Solve: far mast for a 50 km hop from a 60 m tower', state: { ...defaults(), solveFor: 'h2', h1: 60, dLos: 50e3, d: 50e3, x: 25e3, f: 6e9, p: 60 } },
    { id: 'adsb', label: 'ADS-B 1090 MHz: aircraft at 10 km to a 10 m ground antenna', state: { ...defaults(), h1: 10, h2: 10e3, h2Unit: 'km', d: 300e3, x: 150e3, f: 1.09e9, fUnit: 'MHz', p: 0 } },
  ],
};
