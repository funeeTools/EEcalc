/** Base-station antenna downtilt — calculator definition (inputs, solve-for, report). DOM-free. */

import type { CalcDef, CalcReport, GraphSpec, ResultItem } from '@/core/calc/types';
import { InputError, emptyReport, errorReport, failReport } from '@/core/calc/types';
import type { FieldSpec } from '@/core/form/form';
import { si } from '@/core/units';
import { R_EARTH, av, depression, distanceAt, horizon, losHorizon, mechTiltAt, slant, type Site } from './model';

export const ID = 'antenna/antenna-downtilt';
export type SolveKey = 'tilt' | 'd';
export type Aim = 'peak' | 'edge';
export type PatternPreset = '36814' | '38901' | 'custom';

export interface TiltState {
  solveFor: SolveKey;
  hb: number;
  hbUnit: string;
  hu: number;
  huUnit: string;
  ground: 'curved' | 'flat';
  k: number;
  preset: PatternPreset;
  th3: number;
  sla: number;
  aim: Aim;
  /** target ground distance, m */
  d: number;
  dUnit: string;
  /** total downtilt, deg */
  tilt: number;
  /** electrical part of the tilt, deg */
  etilt: number;
  /** path-loss exponent for the graph, 0 = off */
  n: number;
}

export const PRESETS: Record<Exclude<PatternPreset, 'custom'>, { th3: number; sla: number; label: string }> = {
  '36814': { th3: 10, sla: 20, label: '3GPP TR 36.814 macro (10°, 20 dB)' },
  '38901': { th3: 65, sla: 30, label: '3GPP TR 38.901 element (65°, 30 dB)' },
};

export const defaults = (): TiltState => ({
  solveFor: 'tilt',
  hb: 30,
  hbUnit: 'm',
  hu: 1.5,
  huUnit: 'm',
  ground: 'curved',
  k: 4 / 3,
  preset: '36814',
  th3: 10,
  sla: 20,
  aim: 'edge',
  d: 1000,
  dUnit: 'km',
  tilt: 6.632,
  etilt: 4,
  n: 3.5,
});

const U_H: Record<string, number> = { m: 1, ft: 0.3048 };
const U_D: Record<string, number> = { km: 1e3, m: 1, mi: 1609.344, ft: 0.3048 };
const TILT_LIM = [-30, 90] as const;
const D_LIM = [1, 1e6] as const;

const fields: FieldSpec[] = [
  {
    kind: 'section',
    title: 'Site',
    fields: [
      { kind: 'number', key: 'hb', symbol: 'h_BS', label: 'Antenna height', units: U_H, unitKey: 'hbUnit', unitFamily: 'none', min: 0.5, max: 2000, limitNote: 'The antenna height is measured above the ground the users stand on; this page accepts 0.5 m to 2 km.', help: 'Height of the antenna’s electrical centre above local ground.' },
      { kind: 'number', key: 'hu', symbol: 'h_UE', label: 'User height', units: U_H, unitKey: 'huUnit', unitFamily: 'none', min: 0, max: 1000, help: 'Height of the handset or terminal above ground (3GPP uses 1.5 m). Distances are where the rays reach this height.' },
      { kind: 'select', key: 'ground', label: 'Earth', structural: true, options: [{ value: 'curved', label: 'Curved (effective radius kR)' }, { value: 'flat', label: 'Flat' }], help: 'Curvature matters for long cells: at 30 m height a 0.1° ray reaches the radio horizon.' },
      { kind: 'number', key: 'k', symbol: 'k', label: 'Earth-radius factor', min: 0.3, max: 100, visible: (s) => s.ground === 'curved', limitNote: 'The effective-earth factor k scales the 6371 km radius to account for refraction: 4/3 in a standard atmosphere, below 1 in sub-refraction. This page accepts 0.3 to 100.', help: 'Effective earth radius = k × 6371 km. 4/3 for a standard atmosphere.' },
    ],
  },
  {
    kind: 'section',
    title: 'Vertical pattern',
    fields: [
      {
        kind: 'select', key: 'preset', label: 'Pattern', structural: true,
        options: [...Object.entries(PRESETS).map(([value, p]) => ({ value, label: p.label })), { value: 'custom', label: 'Custom' }],
        // a different pattern keeps the cell: re-aim the tilt at the same target distance
        apply: (v, s) => { const p = PRESETS[v as keyof typeof PRESETS]; if (p) { s.th3 = p.th3; s.sla = p.sla; } s.solveFor = 'tilt'; },
        help: 'Parabolic vertical pattern of the 3GPP models. 36.814 is a whole macro panel; 38.901 is a single element of an array.',
      },
      { kind: 'number', key: 'th3', symbol: 'θ_3dB', label: 'Vertical beamwidth', suffix: '°', min: 0.5, max: 180, limitNote: 'The vertical −3 dB beamwidth is a full angle, more than 0° and at most 180°.', help: 'Full −3 dB width of the vertical (elevation) pattern. Macro panels: 4–15°.' },
      { kind: 'number', key: 'sla', symbol: 'SLA_V', label: 'Sidelobe floor', suffix: 'dB', min: 0, max: 100, help: 'Side-lobe attenuation: the pattern never falls lower than this below the peak.' },
    ],
  },
  {
    kind: 'section',
    title: 'Tilt',
    fields: [
      {
        kind: 'select', key: 'aim', label: 'Aim at the target', structural: true,
        options: [{ value: 'edge', label: 'Upper −3 dB edge (cell edge)' }, { value: 'peak', label: 'Beam peak' }],
        // a different aim point means a different tilt for the same target: solve the tilt again
        apply: (_v, s) => { s.solveFor = 'tilt'; },
        help: 'Cell-edge planning puts the upper −3 dB edge on the cell boundary, so the beam peak lands inside the cell and less power spills into the next one.',
      },
      { kind: 'number', key: 'd', symbol: 'd', label: 'Target distance', units: U_D, unitKey: 'dUnit', unitFamily: 'none', solvable: true, min: D_LIM[0], max: D_LIM[1], help: 'Ground distance from the mast to the target (cell edge or beam centre). Solved: where the aimed ray reaches user height.' },
      { kind: 'number', key: 'tilt', symbol: 'θ_tilt', label: 'Total downtilt', suffix: '°', solvable: true, min: TILT_LIM[0], max: TILT_LIM[1], help: 'Beam-peak angle below the horizontal, electrical plus mechanical. Negative = uptilt.' },
      { kind: 'number', key: 'etilt', symbol: 'θ_e', label: 'Electrical part', suffix: '°', min: -30, max: 90, help: 'Tilt built into the antenna (fixed or remote electrical tilt). The rest is mechanical bracket tilt.' },
    ],
  },
  {
    kind: 'section',
    title: 'Graph',
    fields: [{ kind: 'number', key: 'n', symbol: 'n', label: 'Path-loss exponent', min: 0, max: 6, zeroHint: 'off', help: 'Adds a relative received-level curve, antenna pattern minus 10·n·log₁₀(distance): 2 is free space, 3–4 typical urban. 0 hides it.' }],
  },
];

const fDeg = (v: number, d = 2) => `${v.toFixed(d)}°`.replace('-', '−');
const fD = (v: number) => si(v, 'm', 4);
const fdB = (v: number, d = 1) => `${v.toFixed(d)} dB`.replace('-', '−');

export function compute(st: TiltState): CalcReport {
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

function run(st: TiltState): CalcReport {
  const s: TiltState = { ...st };
  if (s.solveFor !== 'tilt' && s.solveFor !== 'd') throw new InputError(`Unknown solve-for choice "${String(s.solveFor)}".`, ['Click ◎ beside the total downtilt or the target distance to choose what to solve for.']);
  const hb = num('Antenna height', s.hb);
  const hu = num('User height', s.hu);
  const th3 = num('Vertical beamwidth', s.th3);
  const sla = num('Sidelobe floor', s.sla);
  if (!(hb > 0)) throw new InputError('Antenna height must be more than 0.', ['The tilt geometry needs the antenna above the ground.']);
  if (!(hu >= 0)) throw new InputError('User height cannot be negative.', ['The user height is measured up from the ground.']);
  if (!(hu < hb))
    return failReport(ID, `The user height (${fD(hu)}) must be below the antenna height (${fD(hb)}).`, [
      'Downtilt points the beam down from the mast toward users below it. A user at or above the antenna is reached by looking level or up, so no downtilt aims at them.',
      'To fix it, raise the antenna or lower the user height (3GPP uses 1.5 m for a handset).',
    ], { solveFor: s.solveFor });
  if (!(th3 > 0 && th3 <= 180)) throw new InputError('The vertical beamwidth must be more than 0° and at most 180°.', ['It is the full −3 dB width of the vertical pattern.']);
  if (!(sla >= 0)) throw new InputError('The sidelobe floor cannot be negative.', ['It is how far below the peak the pattern levels off, a positive number of dB.']);
  const curved = s.ground !== 'flat';
  if (curved && !(num('Earth-radius factor', s.k) > 0)) throw new InputError('The earth-radius factor must be more than 0.', ['k scales the earth radius for refraction; 4/3 is the standard atmosphere.']);
  const site: Site = { hb, hu, k: curved ? s.k : null };
  const dlos = horizon(site);
  const off = s.aim === 'edge' ? th3 / 2 : 0;
  const aimName = s.aim === 'edge' ? 'upper −3 dB edge' : 'beam peak';

  if (s.solveFor === 'tilt') {
    const d = num('Target distance', s.d);
    if (!(d > 0)) throw new InputError('Target distance must be more than 0.', ['It is the ground distance from the mast to the target.']);
    if (dlos != null && d >= dlos)
      return failReport(ID, `The target distance (${fD(d)}) is beyond the horizon at user height (${fD(dlos)}) for these heights.`, [
        `Over a curved earth the ground drops away from a straight line. A ray from the antenna that just grazes user height does so ${fD(dlos)} out; a user farther away is only reached by a path that skims the earth’s bulge lower than the user height, and every tilt that points at them comes down to user height nearer the mast first.`,
        { eq: `d_h = kR · acos((kR + h_UE)/(kR + h_BS)) = ${fD(dlos)}` },
        'To fix it, shorten the target distance, raise the antenna, or (for refraction studies) raise k.',
      ], { solveFor: s.solveFor });
    s.tilt = depression(site, d) + off;
    if (s.tilt > TILT_LIM[1])
      return failReport(ID, `Aiming the ${aimName} at ${fD(d)} needs a downtilt of ${fDeg(s.tilt, 1)}, more than straight down.`, [
        'With the upper −3 dB edge on the target, the beam peak sits half a beamwidth lower. For a target close to a tall mast and a wide beam that would point the peak past vertical.',
        'To fix it, aim the beam peak instead, use a narrower vertical beamwidth, or move the target farther out.',
      ], { solveFor: s.solveFor });
  } else {
    const tilt = num('Total downtilt', s.tilt);
    const d = distanceAt(site, tilt - off);
    if (d == null) {
      const why = curved ? `rays less than ${fDeg(depression(site, dlos!), 3)} below the horizontal pass over the horizon at user height (${fD(dlos!)})` : 'a ray at or above the horizontal never meets flat ground';
      return failReport(ID, `With a downtilt of ${fDeg(tilt, 1)} the ${aimName} never reaches user height.`, [
        `The ${aimName} points ${tilt - off >= 0 ? `${fDeg(tilt - off, 2)} below` : `${fDeg(off - tilt, 2)} above`} the horizontal${s.aim === 'edge' ? ` (the tilt minus half the ${fDeg(th3, 1)} beamwidth)` : ''}, and ${why}.`,
        `To fix it, increase the downtilt${s.aim === 'edge' ? ` above ${fDeg(off + (curved ? depression(site, dlos! * 0.999) : 0), 2)}` : ''}, or aim the beam peak instead of the edge.`,
      ], { solveFor: s.solveFor });
    }
    if (d < D_LIM[0])
      return failReport(ID, `With a downtilt of ${fDeg(tilt, 1)} the ${aimName} lands within ${fD(D_LIM[0])} of the mast.`, [
        'The aimed ray points so steeply down that it reaches user height almost under the antenna.',
        'To fix it, reduce the downtilt.',
      ], { solveFor: s.solveFor });
    s.d = d;
  }
  const tilt = s.tilt;
  const d = s.d;
  const peak = distanceAt(site, tilt);
  const inner = distanceAt(site, tilt + th3 / 2);
  const outer = distanceAt(site, tilt - th3 / 2);
  const angT = depression(site, d);
  const gT = av(angT, tilt, th3, sla);
  const mech = tilt - s.etilt;

  const report: CalcReport = { ...emptyReport(ID), solveFor: s.solveFor };
  const { warnings, notes } = report;
  const it = (key: string, label: string, value: number | string | boolean | null, unit: string, display: string, extra: Partial<ResultItem> = {}): ResultItem => ({ key, label, value, unit, display, ...extra });
  const tiltItem = it('tilt', 'Total downtilt', tilt, '°', fDeg(tilt), { symbol: 'θ_tilt', primary: true, solved: s.solveFor === 'tilt', note: `aims the ${aimName} at ${fD(d)}` });
  const dItem = it('d', 'Target distance', d, 'm', fD(d), { symbol: 'd', primary: true, solved: s.solveFor === 'd', note: `${aimName} reaches ${fD(hu)} height` });
  const primary = s.solveFor === 'tilt' ? [tiltItem] : [dItem, tiltItem];
  const show = (v: number | null, none: string) => (v == null ? none : fD(v));
  primary.push(
    it('inner', 'Inner −3 dB edge', inner, 'm', show(inner, '—'), { primary: true, note: inner === 0 ? 'beam reaches straight down' : `ray at ${fDeg(tilt + th3 / 2, 1)}` }),
    it('outer', 'Outer −3 dB edge', outer, 'm', show(outer, 'beyond the horizon'), { primary: true, tone: outer == null ? 'warn' : '', note: outer == null ? (curved ? `ray at ${fDeg(tilt - th3 / 2, 1)} misses the earth` : 'ray at or above the horizontal') : `ray at ${fDeg(tilt - th3 / 2, 1)}` }),
  );
  const rest: ResultItem[] = [];
  const gG = 'Geometry';
  if (s.solveFor === 'tilt') rest.push(it('d', 'Target distance', d, 'm', fD(d), { symbol: 'd', group: gG }));
  rest.push(
    it('angT', 'Depression to the target', angT, '°', fDeg(angT, 3), { group: gG, note: curved ? `incl. curvature, k = ${+s.k.toPrecision(4)}` : 'flat earth' }),
    it('peak', 'Beam peak lands at', peak, 'm', show(peak, 'beyond the horizon'), { group: gG }),
    it('slant', 'Slant range to target', slant(site, d), 'm', fD(slant(site, d)), { group: gG }),
  );
  if (dlos != null) {
    const los = losHorizon(site)!;
    rest.push(
      it('dlos', 'Horizon at user height', dlos, 'm', fD(dlos), { group: gG, note: 'farthest point a ray reaches at h_UE' }),
      it('dRadio', 'Radio line of sight', los, 'm', fD(los), { group: gG, note: `≈ √(2kR)(√h_BS + √h_UE) = ${fD(Math.sqrt(2 * s.k * R_EARTH) * (Math.sqrt(hb) + Math.sqrt(hu)))}` }),
    );
  }
  if (curved) {
    const flatAng = Math.atan2(hb - hu, d) * (180 / Math.PI);
    rest.push(it('curv', 'Curvature adds', angT - flatAng, '°', fDeg(angT - flatAng, 3), { group: gG, note: 'to the flat-earth angle' }));
  }
  const gP = 'Pattern at the target';
  rest.push(
    it('gT', 'Relative gain to target', gT, 'dB', fdB(gT, 2), { group: gP, note: '−min(12((θ − θ_tilt)/θ_3dB)², SLA_V)' }),
    it('th3', 'Vertical beamwidth', th3, '°', fDeg(th3, 1), { group: gP }),
  );
  const gM = 'Electrical / mechanical';
  rest.push(
    it('etilt', 'Electrical tilt', s.etilt, '°', fDeg(s.etilt, 1), { group: gM }),
    it('mech', 'Mechanical tilt', mech, '°', fDeg(mech), { group: gM, note: mech < 0 ? 'bracket uptilt' : 'bracket downtilt', tone: mech < 0 ? 'warn' : '' }),
    it('tilt60', 'Tilt at ±60° azimuth', s.etilt + mechTiltAt(mech, 60), '°', fDeg(s.etilt + mechTiltAt(mech, 60)), { group: gM, note: 'electrical + atan(tan β_m cos 60°)' }),
    it('tilt90', 'Tilt at ±90° azimuth', s.etilt + mechTiltAt(mech, 90), '°', fDeg(s.etilt + mechTiltAt(mech, 90)), { group: gM, note: 'mechanical part gone' }),
  );
  report.results = [...primary, ...rest];

  // ── warnings
  if (mech < 0) warnings.push(`The electrical tilt (${fDeg(s.etilt, 1)}) is more than the total (${fDeg(tilt, 1)}): the bracket must tilt the antenna up by ${fDeg(-mech, 2)}. Use a smaller electrical tilt setting if the antenna has one.`);
  if (Math.abs(mech) > 0.5 * th3 && Math.abs(mech) > 3) warnings.push(`The mechanical part (${fDeg(mech, 1)}) is large: a mechanically tilted panel tilts only along its boresight, so toward ±60° the tilt falls to ${fDeg(s.etilt + mechTiltAt(mech, 60), 1)} and the horizontal pattern widens (blooms) at the horizon. Move more of the tilt into electrical tilt.`);
  if (outer == null) warnings.push(`The upper −3 dB edge does not reach the ground: the beam${curved ? ' overshoots the radio horizon' : ' points at or above the horizon'} and will interfere with distant cells. Increase the downtilt to at least ${fDeg(th3 / 2 + (dlos != null ? depression(site, dlos * 0.999) : 0), 2)} if the cell should be contained.`);
  if (s.aim === 'peak' && s.solveFor === 'tilt') notes.push('Aiming the beam peak at the target puts the target 3 dB above the cell-edge design; the upper half of the beam then covers beyond it.');
  if (th3 > 30) notes.push('A wide vertical beam (such as a single 38.901 element) is normally combined with array gain; the tilt geometry here is that of the element pattern.');
  notes.push('Pattern: 3GPP parabolic vertical cut with a sidelobe floor; real antennas have nulls and an upper sidelobe that this model fills in.');
  if (curved) notes.push('Exact ray geometry over a sphere of radius kR; distances are measured along the ground.');

  report.summary = `h_BS ${fD(hb)} · tilt ${fDeg(tilt, 2)} (${fDeg(s.etilt, 1)} electrical) · θ_3dB ${fDeg(th3, 1)} · ${aimName} at ${fD(d)}`;
  report.details = { tilt, d, peak, inner, outer, angT, gT, dlos, mech };
  report.graphs = graphs(s, site, tilt, th3, sla, inner, outer, dlos);
  return report;
}

function graphs(s: TiltState, site: Site, tilt: number, th3: number, sla: number, inner: number | null, outer: number | null, dlos: number | null): GraphSpec[] {
  const out: GraphSpec[] = [];
  const lo = Math.max(1, Math.min(inner ?? s.d, s.d) / 5, (site.hb - site.hu) / 20);
  let hi = Math.max(s.d, outer ?? 0) * 3;
  if (outer == null) hi = Math.max(hi, s.d * 10);
  if (dlos != null) hi = Math.min(hi, dlos * 0.999);
  hi = Math.max(hi, lo * 10);
  const n = 300;
  const xs = Array.from({ length: n }, (_, i) => lo * (hi / lo) ** (i / (n - 1)));
  const g = xs.map((x) => av(depression(site, x), tilt, th3, sla));
  const series: NonNullable<GraphSpec['series']> = [{ label: 'Antenna pattern A_V', x: xs, y: g, color: '#1f4e5f', width: 2.2 }];
  if (s.n > 0) {
    const raw = xs.map((x, i) => g[i] - 10 * s.n * Math.log10(slant(site, x)));
    const mx = Math.max(...raw);
    series.push({ label: `with path loss (n = ${+s.n.toPrecision(3)})`, x: xs, y: raw.map((v) => v - mx), color: '#c47b17', width: 1.6, dash: [6, 3] });
  }
  const vl: NonNullable<GraphSpec['vlines']> = [{ value: s.d, label: `d = ${si(s.d, 'm', 3)}`, color: '#2f7d4f' }];
  if (inner != null && inner > lo) vl.push({ value: inner, label: 'inner', color: '#9a8f7a', dash: [3, 3] });
  if (outer != null && outer < hi) vl.push({ value: outer, label: 'outer', color: '#9a8f7a', dash: [3, 3] });
  out.push({
    id: 'gain-distance',
    title: 'Relative signal vs distance',
    subtitle: `Tilt ${fDeg(tilt, 2)} · θ_3dB ${fDeg(th3, 1)} · SLA_V ${sla} dB${s.n > 0 ? ' · orange: normalised to its peak' : ''}`,
    x: { label: 'Ground distance', unit: 'm', log: true },
    y: [{ id: 'g', label: 'Relative level', unit: 'dB', max: 2 }],
    series,
    hlines: [{ value: -3.0103, label: '−3 dB', color: '#9a8f7a', dash: [3, 3] }],
    vlines: vl,
    markers: [{ x: s.d, y: av(depression(site, s.d), tilt, th3, sla), axis: 'g', label: fdB(av(depression(site, s.d), tilt, th3, sla)) }],
    legend: 'below',
  });
  const span = Math.max(2.5 * th3, 20);
  const a0 = Math.max(-90, tilt - span);
  const a1 = Math.min(90, tilt + span);
  const as = Array.from({ length: 241 }, (_, i) => a0 + ((a1 - a0) * i) / 240);
  out.push({
    id: 'pattern',
    title: 'Vertical pattern',
    subtitle: '3GPP A_V(θ), θ below the horizon',
    x: { label: 'Angle below horizontal θ', unit: '°' },
    y: [{ id: 'p', label: 'Relative gain', unit: 'dB', max: 2 }],
    series: [{ label: 'A_V', x: as, y: as.map((a) => av(a, tilt, th3, sla)), color: '#1f4e5f', width: 2 }],
    hlines: [{ value: -3.0103, label: '−3 dB', color: '#9a8f7a', dash: [3, 3] }],
    vlines: [{ value: depression(site, s.d), label: 'target', color: '#2f7d4f' }, { value: 0, label: 'horizon', color: '#9a8f7a', dash: [2, 3] }],
    markers: [{ x: tilt, y: 0, axis: 'p', label: `tilt ${fDeg(tilt, 1)}` }],
  });
  return out;
}

export const def: CalcDef<TiltState> = {
  id: ID,
  version: '0.1.1',
  method:
    'Exact ray geometry over a flat earth or a sphere of effective radius k·6371 km: depression to a target at user height, ground distance reached by a ray, radio horizon. Tilt = depression to the target (+ θ_3dB/2 when the upper −3 dB edge is aimed). Vertical pattern A_V(θ) = −min(12((θ − θ_tilt)/θ_3dB)², SLA_V) from 3GPP TR 36.814 Table A.2.1.1-2 and TR 38.901 Table 7.3-1; mechanical tilt off boresight from TR 38.901 eq. (7.1-18): atan(tan β cos φ).',
  fields,
  defaults,
  sync: (s) => {
    const p = PRESETS[s.preset as keyof typeof PRESETS];
    if (p && (p.th3 !== s.th3 || p.sla !== s.sla)) s.preset = 'custom';
  },
  solve: {
    default: 'tilt',
    analysis: 'd',
    options: [
      { key: 'tilt', label: 'Downtilt for a target distance' },
      { key: 'd', label: 'Distance the aimed ray reaches for a given tilt' },
    ],
  },
  compute,
  examples: [
    { id: 'macro-1km', label: 'Urban macro 30 m, cell edge at 1 km (36.814 pattern)', state: defaults() },
    { id: 'rural-8km', label: 'Rural macro 60 m, 6° beam, cell edge at 8 km', state: { ...defaults(), hb: 60, d: 8000, th3: 6, sla: 20, preset: 'custom', etilt: 2, n: 3 } },
    { id: 'small-cell', label: 'Small cell 8 m, beam peak at 120 m, 38.901 element', state: { ...defaults(), hb: 8, d: 120, dUnit: 'm', preset: '38901', th3: 65, sla: 30, aim: 'peak', etilt: 0, n: 3 } },
    { id: 'tilt-given', label: 'Given 3° tilt on a 45 m mast: where does the beam land?', state: { ...defaults(), solveFor: 'd', hb: 45, tilt: 3, aim: 'peak', etilt: 2 } },
    { id: 'overshoot', label: 'Overshooting: 3° tilt with a 10° beam, upper edge above the horizon', state: { ...defaults(), solveFor: 'd', hb: 30, tilt: 3, aim: 'peak', etilt: 3 } },
  ],
};
