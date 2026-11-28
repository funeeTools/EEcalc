/** Horn antenna (pyramidal / sectoral) — calculator definition (inputs, solve-for, report). DOM-free. */

import type { CalcDef, CalcReport, GraphSpec, ResultItem } from '@/core/calc/types';
import { InputError, emptyReport, errorReport, failReport, type ErrorDetailItem } from '@/core/calc/types';
import type { FieldSpec } from '@/core/form/form';
import { si } from '@/core/units';
import { U_FREQ, U_LEN, withDefault } from '@/core/unitsets';
import { WR_SIZES } from '../waveguide-cutoff/model';
import {
  C0,
  apexDistance,
  balanisDesign,
  beamSplit,
  beamwidth,
  designOptimum,
  directivity,
  flareLength,
  lengthForDirectivity,
  patternE,
  patternH,
  phaseErrors,
  type HornGeom,
  type HornType,
} from './model';

export const ID = 'antenna/horn-antenna';
const INCH = 0.0254;
const DEG = 180 / Math.PI;
/** Free-space wavelength at 10 GHz (for examples given in wavelengths). */
const LAM10 = C0 / 10e9;

export type SolveKey = 'gain' | 'design' | 'len';

export interface HornState {
  solveFor: SolveKey;
  f: number;
  fUnit: string;
  /** gain, dBi: target (design / len) or result */
  gain: number;
  type: HornType;
  lenMode: 'L' | 'rho';
  wr: string;
  a: number;
  aUnit: string;
  b: number;
  bUnit: string;
  a1: number;
  a1Unit: string;
  b1: number;
  b1Unit: string;
  len: number;
  lenUnit: string;
  rho1: number;
  rho1Unit: string;
  rho2: number;
  rho2Unit: string;
}

export const defaults = (): HornState => ({
  solveFor: 'gain',
  f: 10e9,
  fUnit: 'GHz',
  gain: 18.8,
  type: 'pyramidal',
  lenMode: 'L',
  wr: 'WR-90',
  a: 0.9 * INCH,
  aUnit: 'mm',
  b: 0.4 * INCH,
  bUnit: 'mm',
  a1: 100e-3,
  a1Unit: 'mm',
  b1: 75e-3,
  b1Unit: 'mm',
  len: 150e-3,
  lenUnit: 'mm',
  rho1: 173.5e-3,
  rho1Unit: 'mm',
  rho2: 194.4e-3,
  rho2Unit: 'mm',
});

const U_DIM = withDefault(U_LEN, 'mm');
const LIM = { a1: [1e-4, 10] as const, len: [1e-5, 100] as const, rho: [1e-5, 1e6] as const };
/**
 * Gain box range. Within the input limits (f ≥ 100 MHz, a₁ ≥ 0.1 mm, b₁ ≥ 10 µm; a₁, b₁ ≤ 10 m, f ≤ 1 THz) the
 * aperture-model gain stays between about −90 and +101 dBi, so every analysis result fits.
 */
const G_LIM = [-150, 150] as const;
const TYPES: { value: HornType; label: string }[] = [
  { value: 'pyramidal', label: 'Pyramidal (both planes flared)' },
  { value: 'e-sectoral', label: 'E-plane sectoral (b flared)' },
  { value: 'h-sectoral', label: 'H-plane sectoral (a flared)' },
];
const isDesign = (r: Record<string, any>) => r.solveFor === 'design';
const lenSolved = (r: Record<string, any>) => r.solveFor === 'design' || r.solveFor === 'len';

const fields: FieldSpec[] = [
  {
    kind: 'section',
    title: 'Operating point',
    note: 'Analyse a horn, or ◎ the aperture for an optimum-gain design, or ◎ the length for a target gain.',
    fields: [
      { kind: 'number', key: 'f', symbol: 'f', label: 'Frequency', units: U_FREQ, unitKey: 'fUnit', min: 1e8, max: 1e12 },
      { kind: 'number', key: 'gain', symbol: 'G', label: 'Gain', suffix: 'dBi', solvable: true, min: G_LIM[0], max: G_LIM[1], help: 'Boresight gain of a lossless horn (= directivity). Calculated in analysis; the target when designing an optimum horn or solving the length.' },
    ],
  },
  {
    kind: 'section',
    title: 'Feed waveguide',
    fields: [
      { kind: 'select', key: 'wr', label: 'Standard size', options: Object.keys(WR_SIZES).map((k) => ({ value: k, label: WR_SIZES[k] ? `${k} (${WR_SIZES[k]!.lo}–${WR_SIZES[k]!.hi} GHz)` : k })), apply: (v, s) => setFeed(s as HornState, v), help: 'Rectangular feed guide carrying TE₁₀ (inner a × b). A feed larger than the aperture scales the horn up with it.' },
      { kind: 'number', key: 'a', symbol: 'a', label: 'Feed width', units: U_DIM, unitKey: 'aUnit', min: 1e-4, max: 2 },
      { kind: 'number', key: 'b', symbol: 'b', label: 'Feed height', units: U_DIM, unitKey: 'bUnit', min: 1e-5, max: 2 },
    ],
  },
  {
    kind: 'section',
    title: 'Horn',
    fields: [
      // A different horn type is a different antenna: a gain target set for the old one (design / length
      // solve) may be out of reach for the new one, so go back to analysis of the dimensions entered.
      { kind: 'select', key: 'type', label: 'Horn type', options: TYPES, structural: true, apply: (_v, s) => { s.solveFor = 'gain'; }, help: 'A sectoral horn flares in one plane only; the other aperture dimension stays equal to the feed.' },
      { kind: 'select', key: 'lenMode', label: 'Length given as', options: [{ value: 'L', label: 'Axial length L (physical horn)' }, { value: 'rho', label: 'Apex distances ρ₁, ρ₂ (Balanis)' }], structural: true, help: 'A real pyramidal horn has one axial length L. Giving the two apex distances separately (as in Balanis) may describe a horn that cannot be built; the page then checks p_e = p_h.' },
      {
        kind: 'number', key: 'a1', symbol: 'a₁', label: 'Aperture (H)', units: U_DIM, unitKey: 'a1Unit', solvable: true, min: LIM.a1[0], max: LIM.a1[1],
        visible: (s) => s.type !== 'e-sectoral', solvedWhen: (_s, r) => isDesign(r), onSolve: (_s, r) => { r.solveFor = 'design'; }, onUnsolve: (_s, r) => { r.solveFor = 'gain'; },
        help: 'Aperture dimension in the H-plane (parallel to the feed’s broad wall). ◎ designs an optimum-gain horn for the target gain: a₁, b₁ and L are then solved.',
      },
      {
        kind: 'number', key: 'b1', symbol: 'b₁', label: 'Aperture (E)', units: U_DIM, unitKey: 'b1Unit', solvable: true, min: LIM.a1[0], max: LIM.a1[1],
        visible: (s) => s.type !== 'h-sectoral', solvedWhen: (_s, r) => isDesign(r), onSolve: (_s, r) => { r.solveFor = 'design'; }, onUnsolve: (_s, r) => { r.solveFor = 'gain'; },
        help: 'Aperture dimension in the E-plane (parallel to the feed’s narrow wall, along the E-field).',
      },
      {
        kind: 'number', key: 'len', symbol: 'L', label: 'Flare length', units: U_DIM, unitKey: 'lenUnit', solvable: true, min: LIM.len[0], max: LIM.len[1],
        visible: (_s, r) => r.lenMode !== 'rho', solvedWhen: (_s, r) => lenSolved(r), onSolve: (_s, r) => { r.solveFor = 'len'; }, onUnsolve: (_s, r) => { r.solveFor = 'gain'; },
        help: 'Length of the flared section along the axis, from the end of the feed guide to the aperture (Balanis p_e = p_h). ◎ solves the length that gives the target gain with the aperture held.',
      },
      {
        kind: 'number', key: 'rho1', symbol: 'ρ₁', label: 'E apex dist.', units: U_DIM, unitKey: 'rho1Unit', solvable: true, min: LIM.rho[0], max: LIM.rho[1],
        visible: (s, r) => r.lenMode === 'rho' && s.type !== 'h-sectoral', solvedWhen: (_s, r) => lenSolved(r), onSolve: (_s, r) => { r.solveFor = 'len'; }, onUnsolve: (_s, r) => { r.solveFor = 'gain'; },
        help: 'Axial distance from the apex of the E-plane flare (where its walls would meet) to the aperture.',
      },
      {
        kind: 'number', key: 'rho2', symbol: 'ρ₂', label: 'H apex dist.', units: U_DIM, unitKey: 'rho2Unit', solvable: true, min: LIM.rho[0], max: LIM.rho[1],
        visible: (s, r) => r.lenMode === 'rho' && s.type !== 'e-sectoral', solvedWhen: (_s, r) => lenSolved(r), onSolve: (_s, r) => { r.solveFor = 'len'; }, onUnsolve: (_s, r) => { r.solveFor = 'gain'; },
        help: 'Axial distance from the apex of the H-plane flare to the aperture.',
      },
    ],
  },
];

/**
 * Standard feed sizes. A feed larger than the aperture (WR-90 → WR-650 under a 100 mm mouth) would be a red
 * error after a switch: then scale the aperture and the length by the feed's growth, so the horn keeps its
 * proportions around the new feed. A feed that fits leaves the horn as it is.
 */
export function setFeed(s: HornState, wr: string): void {
  const w = WR_SIZES[wr];
  if (!w) return;
  const a = w.a * INCH;
  const b = w.b * INCH;
  const fitsA = s.type === 'e-sectoral' || s.a1 >= a * (s.type === 'h-sectoral' ? 1.000001 : 1);
  const fitsB = s.type === 'h-sectoral' || s.b1 >= b * (s.type === 'e-sectoral' ? 1.000001 : 1);
  const k = Math.max(a / s.a, b / s.b);
  if (!(fitsA && fitsB) && Number.isFinite(k) && k > 1) {
    s.a1 *= k;
    s.b1 *= k;
    s.len *= k;
    s.rho1 *= k;
    s.rho2 *= k;
  }
  s.a = a;
  s.b = b;
}

const fLen = (v: number, d = 4) => si(v, 'm', d);
const fDeg = (r: number | null) => (r == null ? '> 180°' : `${(r * DEG).toFixed(1)}°`);
const dB = (x: number) => 10 * Math.log10(x);
/** A gain for messages: up to 4 significant digits, typographic minus. */
const fG = (g: number) => `${+g.toPrecision(4)} dBi`.replace('-', '−');

function finite(name: string, v: unknown): number {
  if (typeof v !== 'number' || !Number.isFinite(v)) throw new InputError(`${name} is not a number.`, [`${name} needs a finite number, such as 10G, 22.86m or 150m.`]);
  return v;
}

/** No answer for valid inputs (style guide §5b). The solved boxes keep their last value. */
function fail(s: HornState, msg: string, detail: ErrorDetailItem[]): CalcReport {
  return failReport(ID, msg, detail, { solveFor: s.solveFor });
}

const positive = (name: string, why: string) => new InputError(`${name} must be more than 0.`, [why]);
const FLARES = 'A horn is a waveguide whose walls flare out to a larger mouth, the aperture. The aperture is where the horn ends, so in each flared plane it must be larger than the feed guide it grows from.';
const APERTURE_GAIN = 'A horn\'s gain is set mainly by the area of its mouth measured in wavelengths. A long flare keeps the wave front nearly flat across the mouth; a short one makes it curved (phase error), which costs gain:';
const APERTURE_EQ = { eq: 'G ≈ ε_ap × 4π a₁ b₁ / λ²,  ε_ap ≤ 0.81' };

export function compute(st: HornState): CalcReport {
  try {
    return run(st);
  } catch (e) {
    return { ...errorReport(ID, e), solveFor: st.solveFor };
  }
}

function geometryOf(s: HornState, lambda: number): HornGeom & { L: number | null; pe: number | null; ph: number | null } {
  const a1 = s.type === 'e-sectoral' ? s.a : s.a1;
  const b1 = s.type === 'h-sectoral' ? s.b : s.b1;
  let rho1: number;
  let rho2: number;
  if (s.lenMode === 'rho') {
    rho1 = s.type === 'h-sectoral' ? Infinity : s.rho1;
    rho2 = s.type === 'e-sectoral' ? Infinity : s.rho2;
  } else {
    rho1 = s.type === 'h-sectoral' ? Infinity : apexDistance(b1, s.b, s.len);
    rho2 = s.type === 'e-sectoral' ? Infinity : apexDistance(a1, s.a, s.len);
  }
  const pe = Number.isFinite(rho1) ? flareLength(b1, s.b, rho1) : null;
  const ph = Number.isFinite(rho2) ? flareLength(a1, s.a, rho2) : null;
  const L = s.lenMode === 'rho' ? (pe != null && ph != null ? Math.max(pe, ph) : pe ?? ph) : s.len;
  return { a1, b1, rho1, rho2, lambda, L, pe, ph };
}

function run(st: HornState): CalcReport {
  const s: HornState = { ...st };
  if (!['gain', 'design', 'len'].includes(s.solveFor)) throw new InputError(`Unknown solve-for choice "${String(s.solveFor)}".`, ['Click ◎ beside the gain (analysis), an aperture side (optimum design) or the flare length to choose what to solve for.']);
  if (!['pyramidal', 'e-sectoral', 'h-sectoral'].includes(s.type)) throw new InputError(`Unknown horn type "${String(s.type)}".`, ['Choose pyramidal, E-plane sectoral or H-plane sectoral in the Horn type list.']);
  const WHY: Record<'f' | 'a' | 'b', string> = {
    f: 'The frequency sets the wavelength, and a horn\'s gain depends on its size in wavelengths. At 0 Hz there is no wave to radiate.',
    a: 'The feed is the rectangular waveguide the horn grows from; its broad-wall width a sets the TE₁₀ cutoff frequency. WR-90 is 22.86 mm wide.',
    b: 'The feed is the rectangular waveguide the horn grows from; b is its narrow-wall height. WR-90 is 10.16 mm high.',
  };
  for (const [k, name] of [['f', 'Frequency'], ['a', 'Feed width'], ['b', 'Feed height']] as const) if (!(finite(name, s[k]) > 0)) throw positive(name, WHY[k]);
  const lambda = C0 / s.f;
  const { a, b, type } = s;
  const solveDesign = s.solveFor === 'design';
  const solveLen = s.solveFor === 'len';
  if (solveDesign || solveLen) {
    finite('Target gain', s.gain); // any value: too low or too high a target gets a specific "no solution" message
  }
  if (!solveDesign) {
    if (type !== 'e-sectoral' && !(finite('Aperture width', s.a1) > 0)) throw positive('Aperture width', FLARES);
    if (type !== 'h-sectoral' && !(finite('Aperture height', s.b1) > 0)) throw positive('Aperture height', FLARES);
    const smaller = (what: string, ap: number, feed: number) =>
      new InputError(`The aperture ${what} (${fLen(ap)}) must be at least the feed ${what} (${fLen(feed)}).`, [FLARES, `To fix it, make the aperture ${what} ${fLen(feed)} or more, or choose a smaller feed guide. Check the units too: mm, not m.`]);
    if (type !== 'e-sectoral' && s.a1 < a) throw smaller('width', s.a1, a);
    if (type !== 'h-sectoral' && s.b1 < b) throw smaller('height', s.b1, b);
    if (type === 'pyramidal' && s.a1 <= a && s.b1 <= b)
      throw new InputError(`The aperture is the same size as the feed (${fLen(a)} × ${fLen(b)}), so there is no horn.`, ['With no flare this is an open-ended waveguide, which radiates a broad beam of about 5–7 dBi, and the horn formulas do not apply.', `To fix it, make the aperture width larger than ${fLen(a)} or the aperture height larger than ${fLen(b)}.`]);
    const sectoral = (plane: 'E' | 'H', what: string, feed: number) =>
      new InputError(`An ${plane}-plane sectoral horn needs an aperture ${what} larger than the feed ${what} (${fLen(feed)}).`, [`An ${plane}-plane sectoral horn flares in one plane only, so its aperture ${what} is the only dimension that grows. With it equal to the feed there is no flare at all, just an open-ended waveguide.`, `To fix it, make the aperture ${what} larger than ${fLen(feed)}.`]);
    if (type === 'e-sectoral' && !(s.b1 > b)) throw sectoral('E', 'height', b);
    if (type === 'h-sectoral' && !(s.a1 > a)) throw sectoral('H', 'width', a);
  }
  if (!solveDesign && !solveLen) {
    if (s.lenMode === 'rho') {
      const APEX = 'The apex distance is measured along the axis from the point where the flared walls would meet to the aperture. It is always longer than the flare itself, so it must be more than 0.';
      if (type !== 'h-sectoral' && !(finite('E-plane apex distance', s.rho1) > 0)) throw positive('E-plane apex distance', APEX);
      if (type !== 'e-sectoral' && !(finite('H-plane apex distance', s.rho2) > 0)) throw positive('H-plane apex distance', APEX);
    } else if (!(finite('Flare length', s.len) > 0)) throw positive('Flare length', 'The flare length runs along the axis from the end of the feed guide to the aperture. A horn with no length would jump from the feed to the aperture in a step, which is not a horn.');
  }

  // ── solve
  const d0 = 10 ** (s.gain / 10);
  if (solveDesign) {
    const xMax = Math.min(LIM.a1[1], 400 * lambda);
    const res = designOptimum(type, d0, a, b, lambda, xMax);
    const OPTIMUM = 'An optimum horn is the one that gives the most gain for its length: the flare is chosen so the phase error across the mouth is just right (Balanis §13.4). Its gain rises steadily with its size.';
    if ('error' in res) {
      if (s.gain < dB(res.dMin))
        return fail(s, `The target gain (${fG(s.gain)}) is below what the smallest optimum horn on this feed gives (about ${dB(res.dMin).toFixed(1)} dBi).`, [
          OPTIMUM,
          `On this ${fLen(a, 3)} × ${fLen(b, 3)} feed at ${si(s.f, 'Hz', 4)} even the smallest optimum horn, barely flared, gives about ${dB(res.dMin).toFixed(1)} dBi, so a lower gain has no optimum design.`,
          `To fix it, ask for ${dB(res.dMin).toFixed(1)} dBi or more, use a smaller feed (a higher waveguide band) or a lower frequency, or enter a short horn and solve for its gain instead.`,
        ]);
      return fail(s, `The target gain (${fG(s.gain)}) needs an aperture wider than this calculator allows (${fLen(xMax, 3)}).`, [
        APERTURE_GAIN,
        APERTURE_EQ,
        `This calculator designs horns with an aperture up to ${fLen(xMax, 3)} (10 m, or 400 wavelengths at most). The largest optimum horn it can build here gives about ${dB(res.dMax).toFixed(1)} dBi.`,
        'To fix it, lower the target gain; for more gain a designer uses a reflector antenna (a dish) fed by a small horn.',
      ]);
    }
    const g = res.geom;
    if (g.a1 > LIM.a1[1] || g.b1 > LIM.a1[1] || g.L > LIM.len[1])
      return fail(s, `The optimum horn for the target gain (${fG(s.gain)}) is too large for this calculator (aperture ${fLen(g.a1, 3)} × ${fLen(g.b1, 3)}, length ${fLen(g.L, 3)}).`, [
        OPTIMUM,
        'This calculator accepts apertures up to 10 m and flare lengths up to 100 m. An optimum horn grows much longer than it is wide as the gain rises, because its flare must stay gentle.',
        'To fix it, lower the target gain or raise the frequency; for very high gain a designer uses a reflector antenna (a dish) fed by a small horn.',
      ]);
    if (g.L < LIM.len[0])
      return fail(s, `The optimum horn for the target gain (${fG(s.gain)}) is barely larger than the feed (flare length ${fLen(g.L, 3)}).`, [
        OPTIMUM,
        `A flare shorter than 10 µm is no horn at all: the target is about what the open-ended feed gives by itself. To fix it, ask for more gain.`,
      ]);
    if (type !== 'e-sectoral') s.a1 = g.a1;
    if (type !== 'h-sectoral') s.b1 = g.b1;
    s.len = g.L;
    if (Number.isFinite(g.rho1)) s.rho1 = g.rho1;
    if (Number.isFinite(g.rho2)) s.rho2 = g.rho2;
  } else if (solveLen) {
    const a1 = type === 'e-sectoral' ? a : s.a1;
    const b1 = type === 'h-sectoral' ? b : s.b1;
    const lMax = Math.min(LIM.len[1], 2e4 * lambda);
    const res = lengthForDirectivity(type, d0, a1, b1, a, b, lambda, lMax);
    if ('error' in res) {
      if (s.gain >= dB(res.dInf))
        return fail(s, `Even an infinitely long horn with this aperture (${fLen(a1, 3)} × ${fLen(b1, 3)}) gives only ${dB(res.dInf).toFixed(2)} dBi, less than the target gain (${fG(s.gain)}).`, [
          APERTURE_GAIN,
          APERTURE_EQ,
          `A longer flare only removes phase error; once it is gone the gain stops rising, at ${dB(res.dInf).toFixed(2)} dBi for this mouth (81 % efficiency, from the way the field tapers across the mouth).`,
          `To fix it, lower the target gain, or make the aperture about ${(10 ** ((s.gain - dB(res.dInf)) / 10)).toPrecision(3)} times larger in area (plus a little more, since a real length leaves some phase error).`,
        ]);
      return fail(s, `No flare length up to ${fLen(lMax, 3)} gives the target gain (${fG(s.gain)}) with this aperture.`, [
        APERTURE_GAIN,
        APERTURE_EQ,
        `Even the shortest flare gives about ${dB(res.dMin).toFixed(2)} dBi with this ${fLen(a1, 3)} × ${fLen(b1, 3)} aperture, and the gain only rises from there as the flare gets longer.`,
        'To fix it, raise the target gain, or use a smaller aperture.',
      ]);
    }
    s.len = res.L;
    if (type !== 'h-sectoral') s.rho1 = apexDistance(b1, b, res.L);
    if (type !== 'e-sectoral') s.rho2 = apexDistance(a1, a, res.L);
    if (res.L < LIM.len[0])
      return fail(s, `The target gain (${fG(s.gain)}) needs a flare only ${fLen(res.L, 3)} long: this aperture gives it almost with no horn.`, [
        APERTURE_GAIN,
        'A flare shorter than 10 µm is a step from the feed to the mouth, not a horn, and the phase-error model does not hold there.',
        'To fix it, raise the target gain or use a smaller aperture.',
      ]);
    const rhoMax = Math.max(type !== 'h-sectoral' ? s.rho1 : 0, type !== 'e-sectoral' ? s.rho2 : 0);
    if (rhoMax > LIM.rho[1])
      return fail(s, `The solved flare length puts the point where the walls would meet ${fLen(rhoMax, 3)} away: the aperture is barely wider than the feed.`, [
        'The apex distance is where the flared walls, extended backwards, would meet. When the aperture is only a hair wider than the feed, the walls are almost parallel and that point is very far away; this calculator stops at 1000 km.',
        'To fix it, widen the aperture so the horn has a real flare.',
      ]);
  }

  // ── forward (in "rho" mode the solved / designed horn is described by its apex distances)
  const geomState: HornState = solveDesign || solveLen ? { ...s, lenMode: 'L' } : s;
  const geo = geometryOf(geomState, lambda);
  const D = directivity(geo);
  const G = dB(D);
  const gInBox = G >= G_LIM[0] && G <= G_LIM[1];
  if (s.solveFor === 'gain' && gInBox) s.gain = G;
  const pe = phaseErrors(geo);
  const patE = (th: number) => patternE(geo, th);
  const patH = (th: number) => patternH(geo, th);
  const hpE = beamwidth(patE, -3.0103);
  const hpH = beamwidth(patH, -3.0103);
  const bw10E = beamwidth(patE, -10);
  const bw10H = beamwidth(patH, -10);
  const area = geo.a1 * geo.b1;
  const eap = (D * lambda * lambda) / (4 * Math.PI * area);
  const ae = (D * lambda * lambda) / (4 * Math.PI);
  const diag = Math.hypot(geo.a1, geo.b1);
  const rff = (2 * diag * diag) / lambda;
  const fcFeed = C0 / (2 * a);
  const fcFeed2 = Math.min(C0 / a, C0 / (2 * b));
  const rhoE = Number.isFinite(geo.rho1) ? Math.hypot(geo.rho1, geo.b1 / 2) : null;
  const rhoH = Number.isFinite(geo.rho2) ? Math.hypot(geo.rho2, geo.a1 / 2) : null;
  const psiE = Number.isFinite(geo.rho1) ? Math.atan(geo.b1 / 2 / geo.rho1) : 0;
  const psiH = Number.isFinite(geo.rho2) ? Math.atan(geo.a1 / 2 / geo.rho2) : 0;

  const report: CalcReport = { ...emptyReport(ID), solveFor: s.solveFor };
  const { warnings, notes } = report;
  const item = (key: string, label: string, value: number | string | boolean | null, unit: string, display: string, extra: Partial<ResultItem> = {}): ResultItem => ({ key, label, value, unit, display, ...extra });

  // ── headline
  const primary: ResultItem[] = [];
  if (solveDesign) {
    if (type !== 'e-sectoral') primary.push(item('a1', 'Aperture width (H)', geo.a1, 'm', fLen(geo.a1), { symbol: 'a₁', primary: true, solved: true, note: `${(geo.a1 / lambda).toFixed(3)} λ` }));
    if (type !== 'h-sectoral') primary.push(item('b1', 'Aperture height (E)', geo.b1, 'm', fLen(geo.b1), { symbol: 'b₁', primary: true, solved: true, note: `${(geo.b1 / lambda).toFixed(3)} λ` }));
  }
  if (solveDesign || solveLen) primary.push(item('len', 'Axial flare length', s.len, 'm', fLen(s.len), { symbol: 'L', primary: true, solved: true, note: `${(s.len / lambda).toFixed(3)} λ (p_e = p_h)` }));
  primary.push(item('gain', 'Gain', gInBox ? G : null, 'dBi', `${G.toFixed(2)} dBi`, { symbol: 'G', primary: true, solved: s.solveFor === 'gain', note: !gInBox ? 'outside the ±150 dBi box range' : s.solveFor === 'gain' ? `${D.toPrecision(4)} × isotropic` : 'target (met exactly)' }));
  // beamwidths and efficiency are cards while there is room (at most 5 cards), otherwise table rows
  const extras: ResultItem[] = [
    item('hpbwE', 'E-plane beamwidth', hpE != null ? hpE * DEG : null, '°', fDeg(hpE), { symbol: 'θ_E', note: '−3 dB, full width', group: 'Pattern' }),
    item('hpbwH', 'H-plane beamwidth', hpH != null ? hpH * DEG : null, '°', fDeg(hpH), { symbol: 'θ_H', note: '−3 dB, full width', group: 'Pattern' }),
    item('eap', 'Aperture efficiency', eap, '', `${(eap * 100).toFixed(1)} %`, { symbol: 'ε_ap', note: 'G λ²/(4π a₁b₁); optimum horns ≈ 50 %', group: 'Aperture' }),
  ];
  const extraRows: ResultItem[] = [];
  for (const x of extras) {
    if (primary.length < 5) primary.push({ ...x, primary: true, group: undefined });
    else extraRows.push(x);
  }

  const gA = 'Aperture';
  const rest: ResultItem[] = [...extraRows];
  if (!solveDesign) {
    if (type !== 'e-sectoral') rest.push(item('a1', 'Aperture width (H)', geo.a1, 'm', fLen(geo.a1), { symbol: 'a₁', group: gA, note: `${(geo.a1 / lambda).toFixed(3)} λ` }));
    if (type !== 'h-sectoral') rest.push(item('b1', 'Aperture height (E)', geo.b1, 'm', fLen(geo.b1), { symbol: 'b₁', group: gA, note: `${(geo.b1 / lambda).toFixed(3)} λ` }));
  }
  rest.push(
    item('lambda', 'Wavelength', lambda, 'm', fLen(lambda), { symbol: 'λ', group: gA }),
    item('ae', 'Effective area', ae, 'm²', ae >= 1e-2 ? `${ae.toPrecision(4)} m²` : `${(ae * 1e4).toPrecision(4)} cm²`, { symbol: 'A_e', group: gA }),
    item('rff', 'Far-field distance', rff, 'm', fLen(rff), { symbol: '2D²/λ', group: gA, note: `D = diagonal ${fLen(diag, 3)}` }),
  );
  const gF = 'Flare geometry';
  rest.push(
    item('s', 'E-plane phase error', pe.s, 'λ', `s = ${pe.s.toFixed(4)} (${(pe.s * 360).toFixed(1)}°)`, { group: gF, note: 'optimum 1/4', tone: pe.s > 0.5 ? 'warn' : '' }),
    item('t', 'H-plane phase error', pe.t, 'λ', `t = ${pe.t.toFixed(4)} (${(pe.t * 360).toFixed(1)}°)`, { group: gF, note: 'optimum 3/8', tone: pe.t > 0.75 ? 'warn' : '' }),
  );
  const rhoItem = (key: 'rho1' | 'rho2', label: string, v: number) =>
    item(key, label, Number.isFinite(v) ? v : null, 'm', Number.isFinite(v) ? fLen(v) : '∞ (not flared)', { symbol: key === 'rho1' ? 'ρ₁' : 'ρ₂', group: gF, solved: (solveDesign || solveLen) && Number.isFinite(v) });
  rest.push(rhoItem('rho1', 'E-plane apex distance', geo.rho1), rhoItem('rho2', 'H-plane apex distance', geo.rho2));
  if (rhoE != null) rest.push(item('rhoE', 'E-plane slant length', rhoE, 'm', fLen(rhoE), { symbol: 'ρ_e', group: gF, note: `half-angle ${(psiE * DEG).toFixed(1)}°` }));
  if (rhoH != null) rest.push(item('rhoH', 'H-plane slant length', rhoH, 'm', fLen(rhoH), { symbol: 'ρ_h', group: gF, note: `half-angle ${(psiH * DEG).toFixed(1)}°` }));
  let realizable = true;
  if (s.lenMode === 'rho' && !solveDesign && !solveLen && type === 'pyramidal' && geo.pe != null && geo.ph != null) {
    const mis = Math.abs(geo.pe - geo.ph) / Math.max(geo.pe, geo.ph);
    realizable = mis <= 0.01;
    rest.push(
      item('pe', 'E-plane flare length', geo.pe, 'm', fLen(geo.pe), { symbol: 'p_e', group: 'Realisability (pe = ph)' }),
      item('ph', 'H-plane flare length', geo.ph, 'm', fLen(geo.ph), { symbol: 'p_h', group: 'Realisability (pe = ph)' }),
      item('realizable', 'Buildable as one horn', realizable, '', realizable ? 'yes' : `no (differ by ${(mis * 100).toFixed(1)} %)`, { group: 'Realisability (pe = ph)', tone: realizable ? 'pass' : mis <= 0.05 ? 'warn' : 'fail' }),
    );
  } else if (!(solveDesign || solveLen) && s.lenMode !== 'rho') {
    // nothing: one axial length is buildable by construction
  }
  rest.push(
    item('bw10E', 'E-plane −10 dB width', bw10E != null ? bw10E * DEG : null, '°', fDeg(bw10E), { group: 'Pattern' }),
    item('bw10H', 'H-plane −10 dB width', bw10H != null ? bw10H * DEG : null, '°', fDeg(bw10H), { group: 'Pattern', note: 'edge taper for a reflector feed' }),
    item('fcFeed', 'Feed TE₁₀ cutoff', fcFeed, 'Hz', si(fcFeed, 'Hz', 4), { group: 'Feed', tone: s.f <= fcFeed ? 'fail' : '' }),
    item('fFeedMax', 'Feed single-mode limit', fcFeed2, 'Hz', si(fcFeed2, 'Hz', 4), { group: 'Feed', note: 'TE₂₀ / TE₀₁ cutoff', tone: s.f >= fcFeed2 ? 'warn' : '' }),
  );

  // Balanis’ closed-form procedure, for comparison with the exact solve
  if (solveDesign && type === 'pyramidal') {
    const bd = balanisDesign(d0, lambda, a, b);
    if (bd) {
      const L = (bd.pe + bd.ph) / 2;
      const gBal = dB(directivity({ a1: bd.a1, b1: bd.b1, rho1: apexDistance(bd.b1, b, L), rho2: apexDistance(bd.a1, a, L), lambda }));
      const g = 'Balanis closed-form design (ε_ap = 0.51)';
      rest.push(
        item('balChi', 'χ (eq. 13-56)', bd.chi, '', bd.chi.toFixed(4), { group: g }),
        item('balA1', 'a₁', bd.a1, 'm', `${fLen(bd.a1)} (${(bd.a1 / lambda).toFixed(4)} λ)`, { group: g }),
        item('balB1', 'b₁', bd.b1, 'm', `${fLen(bd.b1)} (${(bd.b1 / lambda).toFixed(4)} λ)`, { group: g }),
        item('balPe', 'p_e = p_h', bd.pe, 'm', `${fLen(bd.pe)} / ${fLen(bd.ph)}`, { group: g }),
        item('balGain', 'Its gain (aperture model)', gBal, 'dBi', `${gBal.toFixed(2)} dBi`, { group: g, note: `target ${s.gain} dBi` }),
      );
    }
  }
  report.results = [...primary, ...rest];

  // ── warnings
  if (s.f <= fcFeed) warnings.push(`The feed guide is below its TE₁₀ cutoff (${si(fcFeed, 'Hz', 4)}): nothing reaches the horn. Use a larger feed or a higher frequency.`);
  else if (s.f < 1.25 * fcFeed) warnings.push(`f is only ${(s.f / fcFeed).toFixed(2)} × the feed cutoff: the feed is lossy and dispersive there. Use the feed inside its recommended band (1.25–1.9 f_c).`);
  if (s.f >= fcFeed2) warnings.push(`The feed is overmoded at this frequency (TE₂₀/TE₀₁ cut in at ${si(fcFeed2, 'Hz', 4)}); the horn pattern will be distorted by higher modes. Use a smaller feed.`);
  const flaredSmall = (type !== 'e-sectoral' && geo.a1 < lambda) || (type !== 'h-sectoral' && geo.b1 < lambda);
  if (flaredSmall) warnings.push(`A flared aperture dimension is under one wavelength (λ = ${fLen(lambda, 3)}): the aperture-field model ignores edge diffraction and reflections at the mouth, and can be off by more than 1 dB. Treat the result as approximate or enlarge the aperture.`);
  if (pe.s > 0.5 || pe.t > 0.75) warnings.push(`Phase error is more than twice the optimum (s = ${pe.s.toFixed(2)}, t = ${pe.t.toFixed(2)}; optimum 0.25 / 0.375): the horn is too short for its aperture, so the gain is below its peak and the beam broadens. Lengthen the horn or reduce the aperture.`);
  if (beamSplit(patE) || beamSplit(patH)) warnings.push('The pattern rises off boresight: the phase error is so large that the main beam splits. Lengthen the horn.');
  if (!realizable) warnings.push(`p_e = ${fLen(geo.pe!)} and p_h = ${fLen(geo.ph!)} differ: no single pyramidal horn has these apex distances (Balanis §13.3). Adjust ρ₁ or ρ₂ until p_e = p_h, or enter the axial length instead.`);
  if (hpE == null || hpH == null) notes.push('The pattern does not fall to −3 dB within ±90° in one plane: the aperture is too small to form a beam there.');
  notes.push(
    'Aperture model of Balanis ch. 13: TE₁₀ amplitude with a quadratic phase across the mouth and the Huygens factor (1 + cos θ)/2. It is accurate for the main beam and first sidelobes; back lobes and the E-plane edge diffraction are not modelled.',
    'Gain equals directivity: wall loss of a horn is usually below 0.1 dB, and the feed is assumed matched.',
  );
  if (solveDesign) notes.push(type === 'pyramidal' ? 'Optimum design: t = 3/8 and s = 1/4 exactly, with p_e = p_h; the aperture is sized so that the full aperture-model gain hits the target (Balanis’ closed form, shown below, assumes ε_ap = 0.51).' : `Optimum sectoral horn: ${type === 'e-sectoral' ? 's = 1/4 (b₁ = √(2λρ₁))' : 't = 3/8 (a₁ = √(3λρ₂))'}, sized for the target gain.`);
  if (solveLen) notes.push('Length solve: the longest length that gives the target with this aperture (beyond it the gain only rises toward the zero-phase-error limit).');

  report.status = s.f <= fcFeed ? { text: 'FEED CUT OFF', tone: 'fail' } : !realizable ? { text: 'NOT BUILDABLE', tone: 'fail' } : undefined;
  report.summary = `${TYPES.find((t) => t.value === type)!.label.split(' (')[0]} horn · ${fLen(geo.a1, 3)} × ${fLen(geo.b1, 3)} aperture · L ${geo.L != null ? fLen(geo.L, 3) : '—'} · ${si(s.f, 'Hz', 4)} · ${G.toFixed(2)} dBi`;
  report.details = { geom: geo, D, G, s: pe.s, t: pe.t, hpbwE: hpE, hpbwH: hpH, eap, lambda };
  report.graphs = graphs(s, geo, G, hpE, hpH, fcFeed);
  return report;
}

function linspace(a: number, b: number, n: number): number[] {
  return Array.from({ length: n }, (_, i) => a + ((b - a) * i) / (n - 1));
}

function graphs(s: HornState, geo: HornGeom, G: number, hpE: number | null, hpH: number | null, fcFeed: number): GraphSpec[] {
  const out: GraphSpec[] = [];
  const th = linspace(-90, 90, 361);
  const toDb = (v: number) => Math.max(20 * Math.log10(Math.max(v, 1e-6)), -60);
  out.push({
    id: 'pattern',
    title: 'Radiation pattern',
    subtitle: `Normalised field, aperture model · −3 dB widths: E ${hpE != null ? `${(hpE * DEG).toFixed(1)}°` : '> 180°'}, H ${hpH != null ? `${(hpH * DEG).toFixed(1)}°` : '> 180°'}`,
    x: { label: 'Angle from boresight θ', unit: '°' },
    y: [{ id: 'p', label: 'Relative level', unit: 'dB', min: -40, max: 0 }],
    series: [
      { label: 'E-plane', x: th, y: th.map((d) => toDb(patternE(geo, Math.abs(d) / DEG))), width: 2, color: '#1f4e5f' },
      { label: 'H-plane', x: th, y: th.map((d) => toDb(patternH(geo, Math.abs(d) / DEG))), width: 2, color: '#c47b17', dash: [6, 3] },
    ],
    hlines: [{ value: -3.0103, label: '−3 dB', color: '#9a8f7a', dash: [3, 3] }],
    markers: [...(hpE != null ? [{ x: (hpE * DEG) / 2, y: -3.0103, axis: 'p', color: '#1f4e5f' }] : []), ...(hpH != null ? [{ x: (-hpH * DEG) / 2, y: -3.0103, axis: 'p', color: '#c47b17' }] : [])],
    xRange: [-90, 90],
  });

  // gain and aperture efficiency vs frequency, same physical horn
  const f0 = Math.max(0.6 * s.f, 1.05 * fcFeed);
  const f1 = Math.max(1.6 * s.f, 1.2 * f0);
  const fs = linspace(f0, f1, 121);
  const gs = fs.map((ff) => directivity({ ...geo, lambda: C0 / ff }));
  out.push({
    id: 'gain-f',
    title: 'Gain vs frequency',
    subtitle: 'Same horn; dimensions fixed',
    x: { label: 'Frequency', unit: 'Hz' },
    y: [
      { id: 'g', label: 'Gain', unit: 'dBi' },
      { id: 'e', label: 'Aperture efficiency', unit: '%', side: 'right', min: 0, max: 100 },
    ],
    series: [
      { label: 'Gain', x: fs, y: gs.map(dB), axis: 'g', width: 2.2, color: '#1f4e5f' },
      { label: 'εap', x: fs, y: gs.map((d, i) => (100 * d * (C0 / fs[i]) ** 2) / (4 * Math.PI * geo.a1 * geo.b1)), axis: 'e', width: 1.5, color: '#c47b17', dash: [5, 3] },
    ],
    vlines: [{ value: s.f, label: `f = ${si(s.f, 'Hz', 3)}`, color: '#9a8f7a' }],
    markers: [{ x: s.f, y: G, axis: 'g', label: `${G.toFixed(2)} dBi` }],
  });

  // directivity vs aperture size with the apex distance fixed (Balanis Figs. 13.8 / 13.15 style)
  const lam = geo.lambda;
  const series: NonNullable<GraphSpec['series']> = [];
  const markers: NonNullable<GraphSpec['markers']> = [];
  if (Number.isFinite(geo.rho1)) {
    const xs = linspace(Math.max(s.b / lam, 0.3), Math.max(3 * Math.sqrt((2 * geo.rho1) / lam), 1.3 * (geo.b1 / lam)), 160);
    series.push({ label: `vary b₁ (ρ₁ = ${(geo.rho1 / lam).toFixed(1)} λ)`, x: xs, y: xs.map((x) => dB(directivity({ ...geo, b1: x * lam }))), width: 2, color: '#1f4e5f' });
    markers.push({ x: geo.b1 / lam, y: G, label: 'b₁', color: '#1f4e5f' });
  }
  if (Number.isFinite(geo.rho2)) {
    const xs = linspace(Math.max(s.a / lam, 0.3), Math.max(3 * Math.sqrt((3 * geo.rho2) / lam), 1.3 * (geo.a1 / lam)), 160);
    series.push({ label: `vary a₁ (ρ₂ = ${(geo.rho2 / lam).toFixed(1)} λ)`, x: xs, y: xs.map((x) => dB(directivity({ ...geo, a1: x * lam }))), width: 2, color: '#c47b17', dash: [6, 3] });
    markers.push({ x: geo.a1 / lam, y: G, label: 'a₁', color: '#c47b17' });
  }
  const vl: NonNullable<GraphSpec['vlines']> = [];
  if (Number.isFinite(geo.rho1)) vl.push({ value: Math.sqrt((2 * geo.rho1) / lam), label: 'b₁ opt', color: '#1f4e5f', dash: [2, 3] });
  if (Number.isFinite(geo.rho2)) vl.push({ value: Math.sqrt((3 * geo.rho2) / lam), label: 'a₁ opt', color: '#c47b17', dash: [2, 3] });
  out.push({
    id: 'gain-aperture',
    title: 'Gain vs aperture',
    subtitle: 'Apex distances held: the peak is the optimum (s = 1/4, t = 3/8)',
    x: { label: 'Aperture dimension / λ', unit: '' },
    y: [{ id: 'y', label: 'Gain', unit: 'dBi' }],
    series,
    vlines: vl,
    markers,
  });
  return out;
}

export const def: CalcDef<HornState> = {
  id: ID,
  version: '0.1.1',
  method:
    'Balanis aperture model (Antenna Theory, ch. 13): TE₁₀ amplitude with quadratic phase k(x²/2ρ₂ + y²/2ρ₁) across the mouth, far field via Fresnel integrals with the (1 + cos θ)/2 Huygens factor; directivity 4π|∫E|²/(λ²∫|E|²) = Balanis eq. 13-52; HPBW from the computed patterns; optimum-gain design with s = 1/4, t = 3/8 and p_e = p_h solved exactly for the target gain, plus Balanis’ closed-form procedure (eqs. 13-56 … 13-58) for comparison; Fresnel integrals per Numerical Recipes §6.8.',
  fields,
  defaults,
  // Round trips from an analysed horn are not expected to return its dimensions: "design" builds the
  // optimum horn for that gain (a different horn unless the analysed one was optimum), and ρ₁, ρ₂ (or L in
  // the ρ mode) are outputs there that the analysis does not write back, so the state keeps older values.
  solve: {
    default: 'gain',
    analysis: 'gain',
    options: [
      { key: 'gain', label: 'Gain and beamwidths from the dimensions (analysis)' },
      { key: 'design', label: 'Optimum-gain horn for a target gain' },
      { key: 'len', label: 'Axial length for a target gain (aperture held)' },
    ],
  },
  compute,
  sync: (s) => {
    const w = WR_SIZES[s.wr];
    if (w && (Math.abs(w.a * INCH - s.a) > 1e-9 || Math.abs(w.b * INCH - s.b) > 1e-9)) s.wr = 'Custom';
  },
  examples: [
    { id: 'x-band-19dbi', label: 'X-band pyramidal horn on WR-90 at 10 GHz', state: defaults() },
    { id: 'balanis-13-6', label: 'Balanis ex. 13.6: optimum 22.6 dBi horn at 11 GHz on WR-90', state: { solveFor: 'design', f: 11e9, gain: 22.6, type: 'pyramidal', lenMode: 'L', wr: 'WR-90', a: 0.9 * INCH, b: 0.4 * INCH } },
    { id: 'e-sectoral', label: 'E-plane sectoral horn, b₁ = 60 mm, L = 100 mm', state: { solveFor: 'gain', f: 10e9, type: 'e-sectoral', lenMode: 'L', wr: 'WR-90', a: 0.9 * INCH, b: 0.4 * INCH, b1: 60e-3, len: 100e-3 } },
    { id: 'h-sectoral-design', label: 'Design: optimum 13 dBi H-plane sectoral horn at 5.8 GHz', state: { solveFor: 'design', f: 5.8e9, gain: 13, type: 'h-sectoral', lenMode: 'L', wr: 'WR-159', a: 1.59 * INCH, b: 0.795 * INCH } },
    { id: 'len-for-gain', label: 'Length for 22 dBi with a 150 × 120 mm aperture (10 GHz)', state: { solveFor: 'len', f: 10e9, gain: 22, type: 'pyramidal', lenMode: 'L', wr: 'WR-90', a: 0.9 * INCH, b: 0.4 * INCH, a1: 150e-3, b1: 120e-3 } },
    { id: 'rho-unbuildable', label: 'Apex distances ρ₁ = 5λ, ρ₂ = 7λ (10 GHz): not buildable', state: { solveFor: 'gain', f: 10e9, type: 'pyramidal', lenMode: 'rho', wr: 'WR-90', a: 0.9 * INCH, b: 0.4 * INCH, a1: 5.5 * LAM10, b1: 2.75 * LAM10, rho1: 5 * LAM10, rho2: 7 * LAM10 } },
  ],
};
