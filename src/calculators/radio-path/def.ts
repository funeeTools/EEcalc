/** Line of Sight & Fresnel Clearance — calculator definition (inputs, solve-for, report). DOM-free. */

import type { CalcDef, CalcReport, ErrorDetailItem, GraphSpec, ResultItem } from '@/core/calc/types';
import { InputError, emptyReport, errorReport, failReport } from '@/core/calc/types';
import type { FieldSpec } from '@/core/form/form';
import { si } from '@/core/units';
import { U_FREQ } from '@/core/unitsets';
import {
  C0,
  EARTH_RADIUS,
  type Path,
  bulge,
  effRadius,
  elevations,
  fresnelRadius,
  h1ForRay,
  h2ForRay,
  heightForArc,
  horizonArc,
  horizonSlant,
  knifeEdgeApprox,
  knifeEdgeLoss,
  losArc,
  path,
  rayHeight,
  vFromClearance,
} from './model';

export const ID = 'rf/radio-path';

export type SolveKey = 'clr' | 'h1' | 'h2' | 'ho' | 'h1los' | 'h2los';

export interface RadioPathState {
  /**
   * clr: analysis (clearance and line-of-sight distance from the heights) · h1/h2: antenna height for the
   * clearance target · ho: highest obstacle for the clearance target · h1los/h2los: antenna height for the
   * line-of-sight distance target.
   */
  solveFor: SolveKey;
  f: number;
  fUnit: string;
  /** path length (ground distance), m */
  d: number;
  dUnit: string;
  atm: 'std' | 'none' | 'sub' | 'custom';
  k: number;
  /** line-of-sight distance (ground), m: an answer, or the target of h1los/h2los */
  dlos: number;
  dlosUnit: string;
  h1: number;
  h1Unit: string;
  h2: number;
  h2Unit: string;
  /** obstacle distance from antenna 1 (ground), m */
  x: number;
  xUnit: string;
  /** obstacle top above the datum (without the earth bulge), m */
  ho: number;
  hoUnit: string;
  /** clearance of the ray over the obstacle top, % of the first Fresnel radius: an answer, or the target */
  clr: number;
  /** required clearance, % of F₁: the CLEAR verdict and the target of the highest-obstacle solve */
  p: number;
  /** Fresnel zone number reported */
  n: number;
}

export const H_MAX = 100e3;
const D_MAX = 10_000e3;
const DLOS_MAX = 25_000e3;
const CLR_LIM = 1e13;

const U_DIST: Record<string, number> = { km: 1e3, m: 1, mi: 1609.344, nmi: 1852 };
const U_H: Record<string, number> = { m: 1, ft: 0.3048, km: 1e3 };

const PRESET_K: Record<string, number> = { std: 4 / 3, none: 1, sub: 2 / 3 };

export const defaults = (): RadioPathState => ({
  solveFor: 'clr',
  f: 5.8e9,
  fUnit: 'GHz',
  d: 10e3,
  dUnit: 'km',
  atm: 'std',
  k: 4 / 3,
  dlos: 43.19e3,
  dlosUnit: 'km',
  h1: 30,
  h1Unit: 'm',
  h2: 25,
  h2Unit: 'm',
  x: 4e3,
  xUnit: 'km',
  ho: 18,
  hoUnit: 'm',
  clr: 77.1,
  p: 60,
  n: 1,
});

const isLosTarget = (s: Record<string, any>) => s.solveFor === 'h1los' || s.solveFor === 'h2los';

const fields: FieldSpec[] = [
  {
    kind: 'section',
    title: 'Path',
    fields: [
      { kind: 'number', key: 'f', symbol: 'f', label: 'Frequency', units: U_FREQ, unitKey: 'fUnit', min: 1e6, max: 1e12, limitNote: 'Below 1 MHz radio travels as a ground wave or by the ionosphere, so line of sight is not what limits it; above 1 THz is optics.', help: 'Carrier frequency. It sets the wavelength and so the size of the Fresnel zones; the line-of-sight distance does not depend on it.' },
      { kind: 'number', key: 'd', symbol: 'd', label: 'Path length', units: U_DIST, unitKey: 'dUnit', unitFamily: 'none', min: 1, max: D_MAX, limitNote: 'A path must be at least 1 m long; beyond 10 000 km no radio path is line of sight.', help: 'Distance between the two antennas measured along the ground (great-circle distance, as read from a map).' },
      {
        kind: 'select',
        key: 'atm',
        label: 'Atmosphere',
        options: [
          { value: 'std', label: 'Standard, k = 4/3' },
          { value: 'none', label: 'No refraction, k = 1' },
          { value: 'sub', label: 'Sub-refraction, k = 2/3' },
          { value: 'custom', label: 'Custom k' },
        ],
        apply: (v: string, s) => {
          if (PRESET_K[v] != null) s.k = PRESET_K[v];
        },
        help: 'Refraction bends radio waves gently back towards the earth, so they reach past the geometric horizon. The model replaces the earth radius by k × 6371 km and treats the ray as straight. k = 4/3 is the median for a standard atmosphere; low k (sub-refraction) is the design case for clearance in bad months.',
      },
      { kind: 'number', key: 'k', symbol: 'k', label: 'Earth-radius factor', suffix: '×', min: 0.1, max: 100, limitNote: 'k is the effective earth radius over the true one. Values below about 0.1 do not occur; when the refractivity falls faster than 157 N-units/km (ducting) the ray bends more than the earth and no k describes it. 100 is in practice a flat earth.', help: 'Effective earth radius a_e = k × 6371 km. 4/3 for a standard atmosphere; P.530 gives the low value to design clearance for (about 0.5 to 0.8, depending on path length).' },
      {
        kind: 'number',
        key: 'dlos',
        symbol: 'd_LOS',
        label: 'Line-of-sight distance',
        units: U_DIST,
        unitKey: 'dlosUnit',
        unitFamily: 'none',
        solvable: true,
        min: 0,
        max: DLOS_MAX,
        limitNote: 'Two antennas at most 100 km high cannot see further than about 25 000 km along the ground, even on a nearly flat effective earth.',
        solvedWhen: (_s, r) => !isLosTarget(r),
        onSolve: (_s, r) => (r.solveFor = 'clr'),
        onUnsolve: (_s, r) => {
          if (r.solveFor === 'h1') r.solveFor = 'h1los';
          else if (r.solveFor === 'h2') r.solveFor = 'h2los';
        },
        help: 'Farthest ground distance at which the two antennas still see each other over the smooth earth: the sum of their radio horizons. An answer, or the target when solving an antenna height for a distance (click ◎ here while an antenna height is solved).',
      },
    ],
  },
  {
    kind: 'section',
    title: 'Antennas and obstacle',
    note: 'Heights are above one datum, the smooth earth: add a site’s ground elevation to its height.',
    fields: [
      {
        kind: 'number',
        key: 'h1',
        symbol: 'h₁',
        label: 'Antenna 1 height',
        units: U_H,
        unitKey: 'h1Unit',
        unitFamily: 'none',
        solvable: true,
        min: 0,
        max: H_MAX,
        limitNote: 'Heights cannot be negative on a smooth earth; above 100 km the antenna is in space and the atmosphere model no longer applies.',
        solvedWhen: (_s, r) => r.solveFor === 'h1' || r.solveFor === 'h1los',
        onSolve: (_s, r) => (r.solveFor = isLosTarget(r) ? 'h1los' : 'h1'),
        onUnsolve: (_s, r) => (r.solveFor = 'clr'),
        help: 'Height of antenna 1 above the datum (mast height plus the ground elevation of the site). Solved: for the clearance target, or for the line-of-sight distance when that is the target.',
      },
      {
        kind: 'number',
        key: 'h2',
        symbol: 'h₂',
        label: 'Antenna 2 height',
        units: U_H,
        unitKey: 'h2Unit',
        unitFamily: 'none',
        solvable: true,
        min: 0,
        max: H_MAX,
        limitNote: 'Heights cannot be negative on a smooth earth; above 100 km the antenna is in space and the atmosphere model no longer applies.',
        solvedWhen: (_s, r) => r.solveFor === 'h2' || r.solveFor === 'h2los',
        onSolve: (_s, r) => (r.solveFor = isLosTarget(r) ? 'h2los' : 'h2'),
        onUnsolve: (_s, r) => (r.solveFor = 'clr'),
        help: 'Height of antenna 2 above the datum, measured the same way as antenna 1.',
      },
      { kind: 'number', key: 'x', symbol: 'd₁', label: 'Obstacle distance', units: U_DIST, unitKey: 'xUnit', unitFamily: 'none', min: 1e-3, max: D_MAX, limitNote: 'The obstacle must lie between the antennas: at an antenna the Fresnel zone has no width, so a clearance in percent means nothing there.', help: 'Ground distance from antenna 1 to the obstacle (a ridge, building or tree line). Must be less than the path length.' },
      { kind: 'number', key: 'ho', symbol: 'h_o', label: 'Obstacle height', units: U_H, unitKey: 'hoUnit', unitFamily: 'none', solvable: true, min: 0, max: H_MAX, limitNote: 'Heights cannot be negative on a smooth earth; 100 km is the top of the range of this page.', onUnsolve: (_s, r) => (r.solveFor = 'clr'), help: 'Top of the obstacle above the same datum, without the earth bulge (the page adds it). 0 = no obstacle: only the smooth earth is checked. Solved: the highest obstacle that still leaves the clearance target.' },
    ],
  },
  {
    kind: 'section',
    title: 'Fresnel clearance',
    fields: [
      {
        kind: 'number',
        key: 'clr',
        symbol: 'c',
        label: 'Clearance',
        suffix: '% F₁',
        solvable: true,
        min: -CLR_LIM,
        max: CLR_LIM,
        solvedWhen: (_s, r) => r.solveFor === 'clr' || r.solveFor === 'ho' || isLosTarget(r),
        onSolve: (_s, r) => (r.solveFor = 'clr'),
        onUnsolve: (_s, r) => {
          if (r.solveFor === 'h1los') r.solveFor = 'h1';
          else if (r.solveFor === 'h2los') r.solveFor = 'h2';
        },
        help: 'Gap between the ray and the obstacle top, in percent of the first Fresnel radius there (negative: the obstacle blocks the ray). An answer, or the target when solving an antenna height. 60 % keeps the path loss at free space; ITU-R P.530 asks 100 % at k = 4/3.',
      },
      { kind: 'number', key: 'p', symbol: 'c_req', label: 'Required clearance', suffix: '% F₁', min: 0, max: 200, limitNote: 'Design rules ask between 0 % (grazing over an isolated obstacle at the lowest k) and 100 % of the first Fresnel zone; above 200 % no rule applies.', help: 'Clearance the link must keep: the CLEAR verdict, the highest obstacle and the advice use it, and it is the target of the highest-obstacle solve. 60 % keeps the knife-edge loss near 0 dB; ITU-R P.530 asks 100 % at k = 4/3, and 0 % / 30 % / 60 % at the lowest k (isolated obstacle / extended obstruction / long tropical paths).' },
      { kind: 'number', key: 'n', symbol: 'n', label: 'Zone number', integer: true, min: 1, max: 20, help: 'Fresnel zone whose radius is reported (1 = first zone). The clearance always refers to the first zone.' },
    ],
  },
];

const LABEL: Record<SolveKey, string> = { clr: 'Clearance', h1: 'Antenna 1 height', h2: 'Antenna 2 height', ho: 'Obstacle height', h1los: 'Antenna 1 height', h2los: 'Antenna 2 height' };

const fm = (v: number, d = 4) => si(v, 'm', d);
const fkm = (v: number, d = 4) => (Math.abs(v) >= 1e3 ? `${+(v / 1e3).toPrecision(d)} km` : fm(v, d));
const fpct = (p: number, d = 3) => `${p < 0 ? '−' : ''}${+Math.abs(p).toPrecision(d)} %`;
const fdb = (x: number) => `${x.toFixed(2)} dB`;

function finite(name: string, v: unknown): number {
  if (typeof v !== 'number' || !Number.isFinite(v)) throw new InputError(`${name} is not a number.`, [`${name} needs a finite number. Type a value such as 30, 10k or 5.8G.`]);
  return v;
}

export function compute(st: RadioPathState): CalcReport {
  try {
    return run(st);
  } catch (e) {
    return { ...errorReport(ID, e), solveFor: st.solveFor };
  }
}

/** A solved value a rounding error outside [0, max] is put on the limit (so it never leaves the field's range). */
function snap(v: number, max: number, scale: number): number {
  const eps = 1e-9 * Math.max(scale, 1e-3);
  if (Math.abs(v) < eps) return 0; // rounding noise around 0 (also a hair above, so a round trip from 0 m returns 0)
  if (v > max && v < max + 1e-9 * max) return max;
  return v;
}

function run(st: RadioPathState): CalcReport {
  const s: RadioPathState = { ...st };
  const sf = s.solveFor;
  if (!(['clr', 'h1', 'h2', 'ho', 'h1los', 'h2los'] as string[]).includes(sf)) throw new InputError(`Unknown solve-for choice "${String(sf)}".`, ['Click ◎ beside the clearance, the line-of-sight distance, an antenna height or the obstacle height to choose what to solve for.']);
  const f = finite('Frequency', s.f);
  const k = finite('Earth-radius factor', s.k);
  const d = finite('Path length', s.d);
  const x = finite('Obstacle distance', s.x);
  const n = finite('Zone number', s.n);
  const solvingH1 = sf === 'h1' || sf === 'h1los';
  const solvingH2 = sf === 'h2' || sf === 'h2los';
  let h1 = solvingH1 ? 0 : finite('Antenna 1 height', s.h1);
  let h2 = solvingH2 ? 0 : finite('Antenna 2 height', s.h2);
  let ho = sf === 'ho' ? 0 : finite('Obstacle height', s.ho);
  const pReq = finite('Required clearance', s.p);
  if (pReq < 0) throw new InputError('Required clearance cannot be negative.', ['The required clearance is how much of the first Fresnel zone must stay free: 0 % (grazing) or more.']);
  const clrT = sf === 'h1' || sf === 'h2' ? finite('Clearance', s.clr) : sf === 'ho' ? pReq : NaN;
  const dlosT = isLosTarget(s) ? finite('Line-of-sight distance', s.dlos) : NaN;

  if (!(f > 0)) throw new InputError('Frequency must be more than 0.', ['The Fresnel zones scale with the wavelength c/f, which needs a positive frequency.']);
  if (!(k > 0)) throw new InputError('Earth-radius factor must be more than 0.', ['k is the effective earth radius divided by the true one. A standard atmosphere gives 4/3; it never reaches 0.']);
  if (!(d > 0)) throw new InputError('Path length must be more than 0.', ['The two antennas must be some distance apart.']);
  if (!(n >= 1) || !Number.isInteger(n)) throw new InputError('Zone number must be a whole number of at least 1.', ['Fresnel zones are numbered 1, 2, 3 … outward from the ray.']);
  for (const [name, v] of [['Antenna 1 height', h1], ['Antenna 2 height', h2], ['Obstacle height', ho]] as [string, number][])
    if (v < 0) throw new InputError(`${name} cannot be negative.`, ['All heights are measured upward from the datum, the smooth earth surface. Put the ground elevation of a site into its height instead.']);
  if (!(x > 0) || x >= d)
    throw new InputError(`The obstacle distance (${fkm(x)}) must be less than the path length (${fkm(d)}).`, [
      'The obstacle is a point between the two antennas, measured from antenna 1. At an antenna, or beyond the far one, there is no Fresnel zone to clear.',
      `Move the obstacle to between 0 and ${fkm(d)}, or lengthen the path.`,
    ]);

  const ae = effRadius(k);
  if (d / ae >= Math.PI)
    throw new InputError(`The path length (${fkm(d)}) is more than half way round the effective earth (${fkm(Math.PI * ae)} at k = ${+k.toPrecision(4)}).`, [
      `With k = ${+k.toPrecision(4)} the model replaces the earth by a sphere of radius ${fkm(ae)}. No two points on it are further apart along the ground than half its circumference, so this path cannot be drawn on it.`,
      'Use a realistic k (4/3 for a standard atmosphere, about 2/3 for the worst months), or a shorter path.',
    ]);

  const lambda = C0 / f;
  const d1 = x;
  const d2 = d - x;
  const r1 = fresnelRadius(1, lambda, d1, d2);
  const rn = fresnelRadius(n, lambda, d1, d2);
  const fail = (msg: string, detail: ErrorDetailItem[]) => failReport(ID, msg, detail, { solveFor: sf });
  const pathOf = (a: number, b: number): Path => path(d, a, b, ae);

  // ── solve
  if (sf === 'h1' || sf === 'h2') {
    const which = sf === 'h1' ? 'antenna 1' : 'antenna 2';
    const other = sf === 'h1' ? 'antenna 2' : 'antenna 1';
    const H = ho + (clrT / 100) * r1;
    const inv = (p: Path) => (sf === 'h1' ? h1ForRay(p, x, H) : h2ForRay(p, x, H));
    const atH = (h: number) => (sf === 'h1' ? pathOf(h, h2) : pathOf(h1, h));
    let h = inv(pathOf(h1, h2));
    if (Number.isFinite(h)) h = snap(h, H_MAX, Math.max(Math.abs(H), r1));
    if (Number.isFinite(h) && h < 0) {
      const c0 = ((rayHeight(atH(0), x) - ho) / r1) * 100;
      return fail(`Even with ${which} at 0 m the clearance (${fpct(c0)} of F₁) is more than the target (${fpct(clrT)}).`, [
        `The ray runs from one antenna to the other. With ${other} where it is, lowering ${which} lowers the ray at the obstacle, but even at ground level it still passes ${fm(rayHeight(atH(0), x) - ho, 3)} from the obstacle top, ${fpct(c0)} of the first Fresnel radius (${fm(r1, 3)}).`,
        `So no height of ${which} gives exactly ${fpct(clrT)}. Lower ${other}, raise the target to at least ${fpct(c0)}, or solve for the highest obstacle instead.`,
      ]);
    }
    if (!Number.isFinite(h) || h > H_MAX) {
      const cMax = ((rayHeight(atH(H_MAX), x) - ho) / r1) * 100;
      return fail(`${which[0].toUpperCase()}${which.slice(1)} would have to be higher than ${fkm(H_MAX)} to give a clearance of ${fpct(clrT)}.`, [
        `Raising ${which} lifts the ray at the obstacle, but less and less the further the obstacle is from it. Even at ${fkm(H_MAX)} the clearance would be ${fpct(cMax)} of F₁.`,
        `Raise ${other} as well, lower the obstacle or the target, or move the link so the obstacle is nearer ${which}.`,
      ]);
    }
    if (sf === 'h1') h1 = s.h1 = h;
    else h2 = s.h2 = h;
  } else if (sf === 'ho') {
    const v = snap(rayHeight(pathOf(h1, h2), x) - (clrT / 100) * r1, H_MAX, Math.max(r1, Math.abs(rayHeight(pathOf(h1, h2), x))));
    if (v < 0) {
      const c0 = (rayHeight(pathOf(h1, h2), x) / r1) * 100;
      return fail(`Even flat ground (obstacle height 0 m) leaves less clearance (${fpct(c0)} of F₁) than the target (${fpct(clrT)}).`, [
        `With no obstacle the ray passes ${fm(rayHeight(pathOf(h1, h2), x), 3)} above the smooth earth at ${fkm(x)}; the earth bulge there is already counted. That is ${fpct(c0)} of the first Fresnel radius (${fm(r1, 3)}).`,
        `Any obstacle would only reduce it, so no obstacle height meets ${fpct(clrT)}. Raise an antenna, or lower the target to ${fpct(c0)} or less.`,
      ]);
    }
    if (v > H_MAX) return fail(`The obstacle would have to be higher than ${fkm(H_MAX)} to leave a clearance of ${fpct(clrT)}.`, ['A negative clearance target means the obstacle top is above the ray. This one would put it more than 100 km high, out of the range of this page.', 'Use a clearance target between about −100 % and +100 %.']);
    ho = s.ho = v;
  } else if (sf === 'h1los' || sf === 'h2los') {
    const which = sf === 'h1los' ? 'antenna 1' : 'antenna 2';
    const other = sf === 'h1los' ? 'antenna 2' : 'antenna 1';
    const hOther = sf === 'h1los' ? h2 : h1;
    const dOther = horizonArc(hOther, ae);
    let need = dlosT - dOther;
    if (need < 0 && need > -1e-9 * Math.max(dlosT, 1)) need = 0;
    if (need < 0)
      return fail(`${other[0].toUpperCase()}${other.slice(1)} alone already sees farther (${fkm(dOther)}) than the line-of-sight distance asked for (${fkm(dlosT)}).`, [
        `The line-of-sight distance is the sum of the two radio horizons. ${other[0].toUpperCase()}${other.slice(1)} at ${fm(hOther)} has a horizon of ${fkm(dOther)} on its own, so even with ${which} at ground level the antennas see each other over ${fkm(dOther)}.`,
        `Any height of ${which} gives more than ${fkm(dlosT)}. Raise the target above ${fkm(dOther)}, or lower ${other}.`,
      ]);
    const h = snap(heightForArc(need, ae), H_MAX, need);
    if (!(h <= H_MAX))
      return fail(`${which[0].toUpperCase()}${which.slice(1)} would have to be higher than ${fkm(H_MAX)} to see ${fkm(dlosT)} far.`, [
        `${which[0].toUpperCase()}${which.slice(1)} needs a radio horizon of ${fkm(need)} (the target minus the ${fkm(dOther)} horizon of ${other}). At k = ${+k.toPrecision(4)} even ${fkm(H_MAX)} gives only ${fkm(horizonArc(H_MAX, ae))}.`,
        `Raise ${other}, add a relay station part way, or shorten the target.`,
      ]);
    if (sf === 'h1los') h1 = s.h1 = h;
    else h2 = s.h2 = h;
  }

  // ── forward analysis (one set of equations for every solve)
  const P = pathOf(h1, h2);
  const hr = rayHeight(P, x);
  const clrM = hr - ho;
  const clrPct = (clrM / r1) * 100;
  if (sf === 'clr' || sf === 'ho' || isLosTarget(s)) {
    if (!(Math.abs(clrPct) <= CLR_LIM))
      return fail(`The clearance (${fpct(clrPct)} of F₁) is beyond what this page shows (±${CLR_LIM.toExponential(0)} %).`, ['The first Fresnel radius here is tiny compared with the heights, so the ratio is enormous. The path is simply clear (or blocked); use more realistic distances or frequency.']);
    s.clr = clrPct;
  }
  const b = bulge(P, x);
  const dl = losArc(h1, h2, ae);
  const hz1 = horizonArc(h1, ae);
  const hz2 = horizonArc(h2, ae);
  if (!isLosTarget(s)) s.dlos = dl;
  const within = d <= dl * (1 + 1e-12) + 1e-9;
  const v = vFromClearance(clrM, r1);
  const J = knifeEdgeLoss(v);
  const Ja = knifeEdgeApprox(v);
  const [el1, el2] = elevations(P);
  const mid = bulge(P, d / 2);
  const worst = worstEarth(P, lambda);
  const ae1 = effRadius(1);
  const dl1 = losArc(h1, h2, ae1);

  const report: CalcReport = { ...emptyReport(ID), solveFor: sf };
  const { warnings, notes } = report;
  const item = (key: string, label: string, value: number | string | boolean | null, unit: string, display: string, extra: Partial<ResultItem> = {}): ResultItem => ({ key, label, value, unit, display, ...extra });

  // ── headline
  const res: ResultItem[] = [];
  if (sf !== 'clr') {
    const key = sf === 'h1los' ? 'h1' : sf === 'h2los' ? 'h2' : sf;
    const val = s[key as 'h1' | 'h2' | 'ho'];
    res.push(item(key, LABEL[sf], val, 'm', fm(val), { symbol: key === 'h1' ? 'h₁' : key === 'h2' ? 'h₂' : 'h_o', solved: true, primary: true, note: isLosTarget(s) ? `for d_LOS = ${fkm(dlosT)} at k = ${+k.toPrecision(4)}` : `for c = ${fpct(clrT)} of F₁${sf === 'ho' ? ' (required)' : ''}` }));
  }
  const clrSolved = sf === 'clr' || sf === 'ho' || isLosTarget(s);
  const clrTone = clrPct >= pReq * (1 - 1e-9) - 1e-9 ? 'pass' : clrPct >= 0 ? 'warn' : 'fail';
  res.push(
    item('clr', 'Clearance', clrPct, '%', `${fpct(clrPct, 4)} F₁`, {
      symbol: 'c',
      primary: true,
      solved: clrSolved,
      tone: clrSolved ? clrTone : '',
      note: `${fm(Math.abs(clrM), 3)} ${clrM >= 0 ? 'below the ray' : 'above the ray'} · F₁ = ${fm(r1, 3)}`,
    }),
  );
  const spare = dl - d;
  res.push(
    item('dlos', 'Line-of-sight distance', dl, 'm', fkm(dl), {
      symbol: 'd_LOS',
      primary: true,
      solved: !isLosTarget(s),
      tone: within ? 'pass' : 'fail',
      note: within ? `path ${fkm(d)}: ${fkm(spare, 3)} to spare` : `path ${fkm(d)} is ${fkm(-spare, 3)} beyond`,
    }),
  );
  res.push(item('loss', 'Knife-edge loss', J, 'dB', fdb(J), { symbol: 'J(v)', primary: true, tone: J > 3 ? 'fail' : J > 0.5 ? 'warn' : '', note: `v = ${v.toFixed(3)}${J < 0 ? ' · slight gain' : ''}` }));

  // ── groups
  res.push(
    item('within', 'Path within line of sight', within, '', within ? 'yes' : 'no', { group: 'Line of sight', tone: within ? 'pass' : 'fail' }),
    item('hz1', 'Radio horizon of antenna 1', hz1, 'm', fkm(hz1), { group: 'Line of sight', symbol: 'd_h1', note: `tangent ${fkm(horizonSlant(h1, ae))} long` }),
    item('hz2', 'Radio horizon of antenna 2', hz2, 'm', fkm(hz2), { group: 'Line of sight', symbol: 'd_h2', note: `tangent ${fkm(horizonSlant(h2, ae))} long` }),
    item('dlosSlant', 'Line of sight, slant', horizonSlant(h1, ae) + horizonSlant(h2, ae), 'm', fkm(horizonSlant(h1, ae) + horizonSlant(h2, ae)), { group: 'Line of sight', note: 'sum of the two tangent lengths' }),
    item('dlos1', 'Line of sight at k = 1', dl1, 'm', fkm(dl1), { group: 'Line of sight', note: 'no refraction' }),
    item('ae', 'Effective earth radius', ae, 'm', fkm(ae), { group: 'Line of sight', symbol: 'a_e', note: `k × ${fkm(EARTH_RADIUS)}` }),
    item('bulgeMid', 'Earth bulge at mid-path', mid, 'm', fm(mid), { group: 'Line of sight', note: 'the largest' }),
    item('worstEarth', 'Smooth-earth clearance', worst.pct, '%', `${fpct(worst.pct)} F₁`, { group: 'Line of sight', tone: worst.pct < 0 ? 'fail' : worst.pct < 60 ? 'warn' : '', note: `worst point, ${fkm(worst.x, 3)} from antenna 1` }),
  );
  res.push(
    item('rayH', 'Ray height', hr, 'm', fm(hr), { group: 'At the obstacle', note: 'above the datum (smooth earth)', tone: hr < 0 ? 'fail' : '' }),
    item('bulgeX', 'Earth bulge', b, 'm', fm(b), { group: 'At the obstacle', note: 'above the chord between the antenna feet' }),
    item('topChord', 'Obstacle top with bulge', ho + b, 'm', fm(ho + b), { group: 'At the obstacle', note: 'above the chord' }),
    item('clrM', 'Clearance', clrM, 'm', fm(clrM), { group: 'At the obstacle', tone: clrM < 0 ? 'fail' : '', note: 'ray minus obstacle top' }),
    item('hMax', `Highest obstacle for ${fpct(pReq)} F₁`, hr - (pReq / 100) * r1, 'm', fm(hr - (pReq / 100) * r1), { group: 'At the obstacle', tone: hr - (pReq / 100) * r1 < 0 ? 'fail' : '', note: hr - (pReq / 100) * r1 < 0 ? 'even flat ground is too high' : 'top above the datum' }),
    item('v', 'Diffraction parameter', v, '', v.toFixed(4), { group: 'At the obstacle', symbol: 'v' }),
    item('lossApprox', 'Loss, P.526 approximation', Ja, 'dB', fdb(Ja), { group: 'At the obstacle', note: 'eq. 31; 0 dB for v ≤ −0.78' }),
    item('d2', 'Distance from antenna 2', d2, 'm', fkm(d2), { group: 'At the obstacle', symbol: 'd₂' }),
  );
  const rnMid = fresnelRadius(n, lambda, d / 2, d / 2);
  res.push(
    item('lambda', 'Wavelength', lambda, 'm', fm(lambda), { group: 'Fresnel zone', symbol: 'λ' }),
    item('r1', 'First zone radius', r1, 'm', fm(r1), { group: 'Fresnel zone', symbol: 'F₁', note: 'at the obstacle' }),
    item('rReq', `${fpct(pReq)} of the first zone`, (pReq / 100) * r1, 'm', fm((pReq / 100) * r1), { group: 'Fresnel zone', note: 'required clearance' }),
    item('rn', `Zone ${n} radius`, rn, 'm', fm(rn), { group: 'Fresnel zone', symbol: `F${sub(n)}`, note: 'at the obstacle' }),
    item('rnMid', `Zone ${n} radius at mid-path`, rnMid, 'm', fm(rnMid), { group: 'Fresnel zone', note: 'the largest' }),
  );
  report.results = res;

  // ── status
  if (!within) report.status = { text: 'BEYOND HORIZON', tone: 'fail' };
  else if (clrPct < 0) report.status = { text: 'OBSTRUCTED', tone: 'fail' };
  else if (clrPct < pReq * (1 - 1e-9) - 1e-9) report.status = { text: 'PARTLY CLEAR', tone: 'warn' };
  else report.status = { text: 'CLEAR', tone: 'pass' };

  // ── warnings
  if (!within)
    warnings.push(`The path (${fkm(d)}) is ${fkm(-spare, 3)} beyond the line-of-sight distance (${fkm(dl)}): the earth itself blocks the ray, and the signal arrives only by diffraction over the earth, typically tens of dB below free space (ITU-R P.526 §3, not computed here). Raise an antenna (the ◎ on the line-of-sight distance solves the height for the path length) or add a relay.`);
  if (clrPct < 0) {
    const fix60 = heightsFor(P, x, ho + (pReq / 100) * r1, pReq);
    warnings.push(`The obstacle rises ${fm(-clrM, 3)} above the ray: a sharp edge costs ${fdb(J)}, and a rounded hill or a wide building more. ${fix60}`);
  } else if (clrPct < pReq * (1 - 1e-9) - 1e-9) {
    warnings.push(`Only ${fpct(clrPct)} of the first Fresnel zone is clear, less than the required ${fpct(pReq)} (${fdb(J)} knife-edge loss). ITU-R P.530 asks 100 % at k = 4/3 and 0–60 % at the lowest k, by obstacle type. ${heightsFor(P, x, ho + (pReq / 100) * r1, pReq)}`);
  }
  if (within && worst.pct < Math.max(pReq, 1e-9) && worst.pct >= 0 && Math.abs(worst.x - x) > 1e-3 * d)
    warnings.push(`The smooth earth itself comes within ${fpct(worst.pct)} of F₁ of the ray at ${fkm(worst.x, 3)} from antenna 1: the earth bulge enters the Fresnel zone there, which adds diffraction loss not counted in the knife-edge figure. Raise the antennas.`);
  if (clrPct < 0) {
    const alpha = -clrM * (1 / d1 + 1 / d2);
    if (alpha > 0.2) warnings.push(`The ray bends ${(alpha * 180 / Math.PI).toFixed(1)}° over the obstacle, more than about 12° (0.2 rad): the knife-edge result is only indicative there. Treat the figure as a rough lower bound.`);
  }
  if (Math.max(r1, rn) > 0.1 * Math.min(d1, d2))
    warnings.push(`The Fresnel radius (${fm(Math.max(r1, rn), 3)}) is more than 10 % of the distance to the nearer antenna (${fkm(Math.min(d1, d2), 3)}): the zone formula assumes the distances are much larger than the radius. Move the obstacle away from the antenna, or treat the result as approximate.`);
  const elMax = Math.max(Math.abs(el1), Math.abs(el2));
  if (elMax > (5 * Math.PI) / 180)
    warnings.push(`The ray climbs ${(elMax * 180 / Math.PI).toFixed(1)}° from the horizontal at one end: the k-factor model assumes a nearly horizontal ray, so refraction is overstated and the clearance is only approximate. For steep paths (aircraft, satellites) use ray tracing through the real atmosphere.`);
  if (Math.max(h1, h2) > 3e3 && Math.abs(k - 1) > 1e-9)
    warnings.push(`An antenna is above 3 km: the refractivity gradient weakens with height, so one k does not hold along the whole ray. The true horizon lies between the k = 1 value (${fkm(dl1)}) and this one (${fkm(dl)}).`);
  if (f < 30e6)
    warnings.push(`Below 30 MHz radio travels beyond the horizon as a ground wave and by the ionosphere (sky wave), so line of sight is not what limits the range. Use ground-wave curves (ITU-R P.368) or HF prediction instead.`);
  if (J < 0 && clrPct > 0) notes.push(`A clearance near ${fpct(clrPct)} gives slight gain (${fdb(-J)}): the obstacle reflects a little energy in phase with the direct wave. Do not count on it.`);
  notes.push(
    'Smooth sphere of radius k × 6371 km with one k along the whole path; no terrain other than the single obstacle, no trees, ducting or ground reflection.',
    'Distances are along the ground; horizons are ground distances to the tangent point, with the straight tangent lengths given beside them.',
    'Knife-edge loss assumes one sharp, thin edge; rounded hills, several obstacles and smooth-earth diffraction need ITU-R P.526 §3–4. Enter the loss as “other losses” on the link-budget page.',
  );

  report.summary = `${si(f, 'Hz', 4)} · path ${fkm(d)} · obstacle at ${fkm(x)} · F₁ ${fm(r1, 3)} · k = ${+k.toPrecision(4)} (a_e ${fkm(ae)})`;
  report.details = { lambda, ae, theta: P.th, rayHeight: hr, bulge: b, clearanceM: clrM, v, r1, rn, hz1, hz2, el1, el2, worstEarth: worst, h1, h2, ho, dlos: dl };
  report.graphs = graphs(s, P, lambda, ae, hr, r1, v, J, pReq);
  return report;
}

const SUBS = '₀₁₂₃₄₅₆₇₈₉';
const sub = (n: number) => String(n).split('').map((c) => SUBS[+c]).join('');

/** "Antenna 1 at 34.2 m or antenna 2 at 41.0 m would give 60 %." (each alone, the other kept) */
function heightsFor(P: Path, x: number, H: number, pct: number): string {
  const a = h1ForRay(P, x, H);
  const b = h2ForRay(P, x, H);
  const ok = (h: number) => Number.isFinite(h) && h >= 0 && h <= H_MAX;
  const parts = [ok(a) ? `antenna 1 at ${fm(a)}` : '', ok(b) ? `antenna 2 at ${fm(b)}` : ''].filter(Boolean);
  return parts.length ? `${parts.join(' or ')} (the other unchanged) would give ${fpct(pct)}.` : `No single antenna within 100 km height gives ${fpct(pct)}: raise both.`;
}

/** Worst clearance of the ray over the smooth earth along the path, in % of the local first Fresnel radius. */
function worstEarth(P: Path, lambda: number): { pct: number; x: number } {
  const g = (x: number) => (rayHeight(P, x) / fresnelRadius(1, lambda, x, P.d - x)) * 100;
  const N = 200;
  let bi = 1;
  let best = Infinity;
  for (let i = 1; i < N; i++) {
    const val = g((P.d * i) / N);
    if (val < best) (best = val), (bi = i);
  }
  // golden-section refinement between the neighbours of the best sample
  let lo = (P.d * (bi - 1)) / N || P.d * 1e-6;
  let hi = (P.d * (bi + 1)) / N;
  if (hi >= P.d) hi = P.d * (1 - 1e-6);
  const gr = (Math.sqrt(5) - 1) / 2;
  for (let it = 0; it < 40; it++) {
    const a = hi - gr * (hi - lo);
    const c = lo + gr * (hi - lo);
    if (g(a) < g(c)) hi = c;
    else lo = a;
  }
  const xm = (lo + hi) / 2;
  const vm = g(xm);
  const r = vm < best ? { pct: vm, x: xm } : { pct: best, x: (P.d * bi) / N };
  if (Math.abs(r.pct) < 1e-9) r.pct = 0; // grazing: rounding noise of the exact tangent
  return r;
}

function linspace(a: number, b: number, n: number): number[] {
  return Array.from({ length: n }, (_, i) => a + ((b - a) * i) / (n - 1));
}

function graphs(s: RadioPathState, P: Path, lambda: number, ae: number, hr: number, r1: number, v: number, J: number, pReq: number): GraphSpec[] {
  const { d, x, ho } = s;
  // 1 — path profile, heights above the chord joining the antenna feet
  const xs = linspace(0, d, 241);
  if (!xs.includes(x)) xs.push(x), xs.sort((a, b) => a - b);
  const earth = xs.map((t) => bulge(P, t));
  const ray = xs.map((t, i) => earth[i] + rayHeight(P, t));
  const fz = xs.map((t) => fresnelRadius(1, lambda, t, d - t));
  const bx = bulge(P, x);
  const profile: GraphSpec = {
    id: 'profile',
    title: 'Path profile',
    x: { label: 'Distance from antenna 1', unit: 'm' },
    y: [{ id: 'h', label: 'Height above the chord', unit: 'm' }],
    series: [
      { label: 'Direct ray', x: xs, y: ray, axis: 'h', color: '#1f4e5f', width: 2.2 },
      { label: 'F₁ zone', x: xs, y: ray.map((r, i) => r + fz[i]), axis: 'h', color: '#4f8a8b', width: 1.1 },
      { label: 'F₁ zone, lower edge', x: xs, y: ray.map((r, i) => r - fz[i]), axis: 'h', color: '#4f8a8b', width: 1.1, noReadout: true },
      { label: `${fpct(pReq)} F₁ (required)`, x: xs, y: ray.map((r, i) => r - (pReq / 100) * fz[i]), axis: 'h', color: '#c47b17', width: 1.3, dash: [5, 3] },
      { label: 'Earth surface', x: xs, y: earth, axis: 'h', color: '#9a8f7a', width: 2 },
      { label: 'Obstacle', x: [x, x], y: [bx, bx + ho], axis: 'h', color: '#8b1e1e', width: 3 },
    ],
    vlines: [{ value: x, label: '', color: '#9a8f7a', dash: [2, 3] }],
    markers: [{ x, y: bx + ho, axis: 'h', label: `c = ${fpct(s.clr)}` }],
    legend: 'below',
  };

  // 2 — knife-edge loss against the obstacle height
  const vlo = Math.max(-40, Math.min(-3, v - 0.5));
  const vhi = Math.min(40, Math.max(5, v + 0.5));
  const vs = linspace(vlo, vhi, 241);
  const hs = vs.map((t) => hr + (t * r1) / Math.SQRT2);
  const knife: GraphSpec = {
    id: 'knife-edge',
    title: 'Knife-edge loss vs obstacle height',
    x: { label: 'Obstacle height', unit: 'm' },
    y: [{ id: 'j', label: 'Diffraction loss', unit: 'dB' }],
    series: [
      { label: 'J(v), exact', x: hs, y: vs.map(knifeEdgeLoss), axis: 'j', color: '#1f4e5f', width: 2.2 },
      { label: 'P.526 approximation', x: hs, y: vs.map(knifeEdgeApprox), axis: 'j', color: '#9a8f7a', width: 1.3, dash: [5, 3] },
    ],
    vlines: [
      { value: hr - (pReq / 100) * r1, label: `${fpct(pReq)} F₁`, color: '#2f7d4f', dash: [4, 3] },
      { value: hr, label: 'grazing', color: '#8b1e1e', dash: [4, 3] },
    ],
    markers: v >= vlo && v <= vhi ? [{ x: ho, y: J, axis: 'j', label: fdb(J) }] : [],
  };

  // 3 — radio horizon against antenna height
  const top = 1.5 * Math.max(s.h1, s.h2, 10);
  const hh = linspace(0, top, 151);
  const ks: [string, number, string, number][] = [
    ['k = 1', 1, '#9a8f7a', 1.3],
    ['k = 4/3', 4 / 3, '#4f8a8b', 1.3],
  ];
  const kIsPreset = ks.find((e) => Math.abs(e[1] - s.k) < 1e-9);
  const horizon: GraphSpec = {
    id: 'horizon',
    title: 'Radio horizon vs antenna height',
    x: { label: 'Antenna height', unit: 'm' },
    y: [{ id: 'd', label: 'Horizon distance', unit: 'm', includeZero: true }],
    series: [
      ...ks.filter((e) => e !== kIsPreset).map(([label, k, color, width]) => ({ label, x: hh, y: hh.map((h) => horizonArc(h, effRadius(k))), axis: 'd', color, width, dash: [5, 3] })),
      { label: `k = ${+s.k.toPrecision(4)} (this path)`, x: hh, y: hh.map((h) => horizonArc(h, ae)), axis: 'd', color: '#c47b17', width: 2.4 },
    ],
    markers: [
      { x: s.h1, y: horizonArc(s.h1, ae), axis: 'd', label: 'h₁' },
      { x: s.h2, y: horizonArc(s.h2, ae), axis: 'd', label: 'h₂' },
    ],
  };
  return [profile, knife, horizon];
}

export const def: CalcDef<RadioPathState> = {
  id: ID,
  version: '0.1.0',
  method:
    'Exact straight-ray geometry over a smooth effective earth of radius k × 6371 km (ITU-R P.834 effective-earth model; P.530/P.452 path profiles): radio horizons as tangent ground distances, ray height and earth bulge at the obstacle, first-Fresnel-zone clearance (ITU-R P.526-16 eq. 2), and single knife-edge loss J(v) from the Fresnel integrals (P.526-16 eqs. 26, 30, with the eq. 31 approximation beside it). Clearance criteria from ITU-R P.530-19 §2.2.2.',
  fields,
  defaults,
  load(raw) {
    const d = defaults();
    if (!raw || typeof raw !== 'object') return d;
    const m = { ...d, ...(raw as Partial<RadioPathState>) };
    if (!(['clr', 'h1', 'h2', 'ho', 'h1los', 'h2los'] as string[]).includes(m.solveFor)) m.solveFor = 'clr';
    if (!(['std', 'none', 'sub', 'custom'] as string[]).includes(m.atm)) m.atm = 'custom';
    if (typeof m.p !== 'number') m.p = 60;
    return m;
  },
  sync(s) {
    const pk = PRESET_K[s.atm];
    if (pk != null && Math.abs(s.k - pk) > 1e-12 * pk) s.atm = 'custom';
  },
  solve: {
    options: [
      { key: 'clr', label: 'Clearance and line of sight (analysis)' },
      { key: 'h1', label: 'Antenna 1 height for the clearance' },
      { key: 'h2', label: 'Antenna 2 height for the clearance' },
      { key: 'ho', label: 'Highest obstacle for the clearance' },
      { key: 'h1los', label: 'Antenna 1 height for the line-of-sight distance' },
      { key: 'h2los', label: 'Antenna 2 height for the line-of-sight distance' },
    ],
    default: 'clr',
    analysis: 'clr',
  },
  compute,
  examples: [
    { id: 'treeline', label: '5.8 GHz, 10 km hop over an 18 m tree line', state: { ...defaults() } },
    { id: 'p530', label: 'Antenna 1 height for 100 % F₁ (P.530, k = 4/3), 6 GHz, 30 km', state: { ...defaults(), solveFor: 'h1', f: 6e9, d: 30e3, h1: 200, h2: 180, x: 12e3, ho: 210, clr: 100, p: 100 } },
    { id: 'los50', label: 'Antenna 2 height for a 50 km line of sight, 60 m mast', state: { ...defaults(), solveFor: 'h2los', f: 6e9, d: 50e3, dlos: 50e3, h1: 60, h2: 60, x: 25e3, ho: 0, clr: 0 } },
    { id: 'lowk', label: 'Highest obstacle for 30 % F₁ at k = 2/3 (P.530 worst month)', state: { ...defaults(), solveFor: 'ho', atm: 'sub', k: 2 / 3, d: 25e3, h1: 40, h2: 15, x: 10e3, ho: 0, p: 30 } },
    { id: 'lora', label: 'LoRa 868 MHz, 10 km, blocked by a 30 m ridge', state: { ...defaults(), f: 868e6, fUnit: 'MHz', d: 10e3, h1: 40, h2: 5, x: 6e3, ho: 30 } },
    { id: 'adsb', label: 'ADS-B 1090 MHz: ground station to an aircraft at 10 km, 300 km', state: { ...defaults(), f: 1090e6, fUnit: 'MHz', d: 300e3, h1: 10, h2: 10e3, h2Unit: 'km', x: 150e3, ho: 0 } },
  ],
};
