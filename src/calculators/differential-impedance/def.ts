/** Differential pair impedance — calculator definition (inputs, solve-for, report). DOM-free. */

import { invert } from '@/core/calc/solve';
import { type CalcDef, type CalcReport, type ErrorDetailItem, type GraphSpec, type ResultItem, type TableSpec, InputError, errorReport, failReport } from '@/core/calc/types';
import type { FieldSpec } from '@/core/form/form';
import { si } from '@/core/units';
import { U_FREQ, U_LEN_PCB, U_THICK } from '@/core/unitsets';
import { bandOf } from './bands';
import { C0, type Topology, broadsidePair, cohn55, microstripPair, microstripSingle, offsetPair, offsetSingle, striplineSingle } from './model';

export const ID = 'pcb/differential-impedance';

export type Unknown = 'zd' | 'w' | 's' | 'h' | 'b' | 'h1' | 'h2';

export interface DiffState {
  topology: Topology;
  solveFor: Unknown;
  zd: number;
  w: number;
  wUnit: string;
  s: number;
  sUnit: string;
  h: number;
  hUnit: string;
  hc: number;
  hcUnit: string;
  b: number;
  bUnit: string;
  h1: number;
  h1Unit: string;
  h2: number;
  h2Unit: string;
  t: number;
  tUnit: string;
  material: string;
  er: number;
  cover: string;
  erc: number;
  f: number;
  fUnit: string;
}

/** Design Dk of common laminates (manufacturer data sheets, about 1–10 GHz; FR-4 values are nominal). */
export const LAMINATES: Record<string, number> = {
  'FR-4 (generic)': 4.4,
  'FR-4 prepreg (~1 GHz)': 4.2,
  RO4350B: 3.66,
  RO4003C: 3.55,
  RO3003: 3.0,
  'RT/duroid 5880': 2.2,
  'Megtron 6 R-5775(N) (13 GHz)': 3.34,
  'Megtron 6 R-5775(K) (13 GHz)': 3.62,
  'Polyimide (Kapton HN)': 3.4,
  'PTFE (unfilled)': 2.1,
  'Alumina 99.6 %': 9.9,
};
/** Cover presets for a buried pair ('same' follows the substrate). Nominal values. */
export const COVERS: Record<string, number | null> = { same: null, prepreg: 4.2, mask: 3.5, custom: null };
const COVER_NAME: Record<string, string> = { same: 'Same as substrate', prepreg: 'FR-4 prepreg (4.2)', mask: 'LPI solder mask (3.5)', custom: 'Custom' };

export const TOPO_NAME: Record<Topology, string> = {
  ms: 'Edge-coupled microstrip (surface)',
  ems: 'Edge-coupled embedded microstrip',
  ss: 'Edge-coupled stripline, centred',
  oss: 'Edge-coupled stripline, off-centre',
  bc: 'Broadside-coupled stripline',
};
const TOPO_SHORT: Record<Topology, string> = { ms: 'Surface microstrip pair', ems: 'Embedded microstrip pair', ss: 'Centred stripline pair', oss: 'Off-centre stripline pair', bc: 'Broadside stripline pair' };

/** Which unknowns each topology offers (besides Zdiff). */
export const SOLVABLE: Record<Topology, Unknown[]> = {
  ms: ['zd', 'w', 's', 'h'],
  ems: ['zd', 'w', 's', 'h'],
  ss: ['zd', 'w', 's', 'b'],
  oss: ['zd', 'w', 's', 'h1', 'h2'],
  bc: ['zd', 'w', 's', 'h'],
};

export const isMicrostrip = (t: Topology) => t === 'ms' || t === 'ems';

export const defaults = (): DiffState => ({
  topology: 'ms',
  solveFor: 'w',
  zd: 100,
  w: 0.2e-3,
  wUnit: 'mm',
  s: 0.2e-3,
  sUnit: 'mm',
  h: 0.2e-3,
  hUnit: 'mm',
  hc: 0.1e-3,
  hcUnit: 'mm',
  b: 0.4e-3,
  bUnit: 'mm',
  h1: 0.15e-3,
  h1Unit: 'mm',
  h2: 0.3e-3,
  h2Unit: 'mm',
  t: 35e-6,
  tUnit: 'µm',
  material: 'FR-4 prepreg (~1 GHz)',
  er: 4.2,
  cover: 'same',
  erc: 4.2,
  f: 5e9,
  fUnit: 'GHz',
});

/** Model limits (ratios): see NOTES. */
export const LIM = {
  len: [1e-6, 0.05] as [number, number],
  /** microstrip W/H (Kirschning–Jansen fit 0.1–10; Zdiff stops being monotonic in S above W/H ≈ 15) */
  msU: [0.02, 12] as [number, number],
  /** microstrip S/H */
  msG: [0.02, 50] as [number, number],
  /** stripline W and S over the plane spacing */
  sl: [1e-4, 100] as [number, number],
  /** copper over (copper + twice the dielectric on one side), stripline family: refuse above */
  slT: 0.45,
};

const sh = (t: Topology, ...k: Topology[]) => k.includes(t);

/** A mainstream geometry per topology, used when the entered one does not work in the new topology. */
const SEED: Record<Topology, Partial<DiffState>> = {
  ms: { w: 0.2e-3, s: 0.2e-3, h: 0.2e-3, t: 35e-6 },
  ems: { w: 0.15e-3, s: 0.2e-3, h: 0.2e-3, hc: 0.1e-3, t: 17.5e-6 },
  ss: { w: 0.1e-3, s: 0.2e-3, b: 0.4e-3, t: 17.5e-6 },
  oss: { w: 0.1e-3, s: 0.15e-3, h1: 0.125e-3, h2: 0.3425e-3, t: 17.5e-6 },
  bc: { w: 0.115e-3, s: 0.2e-3, h: 0.3e-3, t: 17.5e-6 },
};

/**
 * Topology switch (§5a): the target's dimensions mean something else in the new stack-up, so go back to analysis
 * of the entered geometry; if that geometry does not work there (copper too thick for a gap, ratios out of range),
 * start from that topology's mainstream geometry instead of showing a red error.
 */
function switchTopology(s: DiffState): void {
  s.solveFor = 'zd';
  if (!compute({ ...s }).ok) Object.assign(s, SEED[s.topology]);
}
const vis = (...k: Topology[]) => (_s: unknown, r: Record<string, any>) => sh(r.topology, ...k);

const fields: FieldSpec[] = [
  {
    kind: 'section',
    title: 'Pair',
    fields: [
      {
        kind: 'select',
        key: 'topology',
        label: 'Topology',
        options: (Object.keys(TOPO_NAME) as Topology[]).map((k) => ({ value: k, label: TOPO_NAME[k] })),
        apply: (_v, s) => switchTopology(s as DiffState),
        help: 'Where the pair sits: on an outer layer (surface), on an outer layer buried under prepreg or solder mask (embedded), between two planes side by side (centred or off-centre), or stacked one above the other between two planes (broadside).',
      },
      { kind: 'number', key: 'zd', symbol: 'Z_diff', label: 'Diff. impedance', unit: 'Ω', solvable: true, min: 1, max: 1000, limitNote: 'Printed pairs reach roughly 30–250 Ω; 1–1000 Ω covers every geometry this page accepts.', help: 'Differential impedance, Zdiff = 2·Z₀ₒ: calculated, or the target when you solve for a dimension. Common targets: 85 Ω (PCIe, DDR5), 90 Ω (USB), 100 Ω (Ethernet, LVDS, HDMI).' },
      { kind: 'number', key: 'w', symbol: 'W', label: 'Trace width', units: U_LEN_PCB, unitKey: 'wUnit', solvable: true, min: LIM.len[0], max: LIM.len[1], limitNote: 'A trace must have a width; 1 µm to 50 mm covers printed and thin-film lines.', help: 'Width of each trace (both equal).' },
      { kind: 'number', key: 's', symbol: 'S', label: 'Gap', units: U_LEN_PCB, unitKey: 'sUnit', solvable: true, min: LIM.len[0], max: LIM.len[1], limitNote: 'Two separate traces need a gap between them; 1 µm to 50 mm.', help: 'Edge-coupled: spacing between the facing edges (not the pitch). Broadside: the dielectric between the two traces (from the top of the lower copper to the bottom of the upper copper).' },
    ],
  },
  {
    kind: 'section',
    title: 'Stack-up',
    fields: [
      { kind: 'number', key: 'h', symbol: 'H', label: 'Height to plane', units: U_LEN_PCB, unitKey: 'hUnit', solvable: true, min: LIM.len[0], max: LIM.len[1], visible: vis('ms', 'ems', 'bc'), limitNote: 'The dielectric needs a thickness; 1 µm to 50 mm.', help: 'Microstrip: dielectric from the underside of the copper to the plane below. Broadside: dielectric from each trace’s outer face to its plane (the same on both sides).' },
      { kind: 'number', key: 'hc', symbol: 'H_c', label: 'Cover above copper', units: U_LEN_PCB, unitKey: 'hcUnit', min: 0, max: LIM.len[1], visible: vis('ems'), limitNote: 'A cover depth is 0 (cover only between the traces, up to the copper top) or more; 50 mm is far past where it still matters.', help: 'Thickness of the cover (prepreg, mask, coating) above the top of the copper. The cover also fills the gap between the traces. Beyond about 2H more cover changes little.' },
      { kind: 'number', key: 'b', symbol: 'b', label: 'Plane spacing', units: U_LEN_PCB, unitKey: 'bUnit', solvable: true, min: LIM.len[0], max: LIM.len[1], visible: vis('ss'), limitNote: 'The planes must be apart; 1 µm to 50 mm.', help: 'Total dielectric between the two planes, copper included; the pair sits half-way.' },
      { kind: 'number', key: 'h1', symbol: 'H₁', label: 'Dielectric below', units: U_LEN_PCB, unitKey: 'h1Unit', solvable: true, min: LIM.len[0], max: LIM.len[1], visible: vis('oss'), limitNote: 'The dielectric needs a thickness; 1 µm to 50 mm.', help: 'From the underside of the copper to the plane below.' },
      { kind: 'number', key: 'h2', symbol: 'H₂', label: 'Dielectric above', units: U_LEN_PCB, unitKey: 'h2Unit', solvable: true, min: LIM.len[0], max: LIM.len[1], visible: vis('oss'), limitNote: 'The dielectric needs a thickness; 1 µm to 50 mm.', help: 'From the top of the copper to the plane above, including any other layer in between (a routed layer without copper over the pair counts as dielectric).' },
      { kind: 'number', key: 't', symbol: 'T', label: 'Copper thickness', units: U_THICK, unitKey: 'tUnit', min: 0, max: 0.5e-3, limitNote: 'Copper is 0 (ideal thin strip) or thicker; above 0.5 mm a trace is a bus bar, not a printed line.', help: '35 µm = 1 oz, 17.5 µm = ½ oz (inner layers are often ½ oz). 0 gives the zero-thickness result.' },
    ],
  },
  {
    kind: 'section',
    title: 'Material',
    fields: [
      {
        kind: 'select',
        key: 'material',
        label: 'Laminate',
        options: ['Custom', ...Object.keys(LAMINATES)],
        apply: (v, s) => {
          const e = LAMINATES[v];
          if (e != null) s.er = e;
          if (s.cover === 'same') s.erc = s.er;
        },
        help: 'Design Dk of common laminates (manufacturer data, about 1–10 GHz; FR-4 values are nominal and vary with resin content). Check your laminate’s data sheet at your frequency.',
      },
      { kind: 'number', key: 'er', symbol: 'εᵣ', label: 'Permittivity', min: 1, max: 100, limitNote: 'No dielectric has a permittivity below that of vacuum (1); 100 covers high-k ceramics.', help: 'Relative permittivity (Dk) of the dielectric around the pair. For microstrip the coupled-line fit covers εr up to 18.' },
      {
        kind: 'select',
        key: 'cover',
        label: 'Cover',
        visible: vis('ems'),
        options: Object.keys(COVERS).map((k) => ({ value: k, label: COVER_NAME[k] })),
        apply: (v, s) => {
          if (v === 'same') s.erc = s.er;
          else if (COVERS[v] != null) s.erc = COVERS[v];
        },
        help: 'What the pair is buried under: prepreg of the same laminate, another prepreg, or liquid photo-imageable solder mask (nominal Dk, check the data sheet).',
      },
      { kind: 'number', key: 'erc', symbol: 'ε_r,c', label: 'Cover permittivity', min: 1, max: 18, visible: vis('ems'), enabled: (_s, r) => r.cover !== 'same', limitNote: 'No dielectric has a permittivity below 1; covers above 18 are outside the model.', help: 'Relative permittivity of the cover. Follows the substrate while the cover is “Same as substrate”.' },
    ],
  },
  {
    kind: 'section',
    title: 'Operating point',
    fields: [{ kind: 'number', key: 'f', symbol: 'f', label: 'Frequency', units: U_FREQ, unitKey: 'fUnit', min: 1, max: 1e12, limitNote: 'A wavelength needs a frequency above 0 Hz; 1 THz is far past any PCB pair.', help: 'Sets the wavelengths and the higher-mode checks. The impedances are quasi-static (no dispersion).' }],
  },
];

// ─────────────────────────── geometry and physics ───────────────────────────

const fLen = (m: number) => si(m, 'm', 4);
const pct = (x: number) => `${x >= 0 ? '+' : '−'}${Math.abs(x * 100).toFixed(1)} %`;
const NAME: Record<string, string> = { zd: 'Differential impedance', w: 'Trace width', s: 'Gap', h: 'Height to plane', hc: 'Cover above copper', b: 'Plane spacing', h1: 'Dielectric below', h2: 'Dielectric above', t: 'Copper thickness', er: 'Permittivity', erc: 'Cover permittivity', f: 'Frequency' };

export interface Pair {
  ze: number;
  zo: number;
  eeE: number;
  eeO: number;
  /** stripline: S < 5T, Cohn’s close-gap odd-mode form */
  inStep: boolean;
  /** broadside / off-centre: the odd mode uses the thin-wire limit */
  narrow?: boolean;
  beq?: number;
  bare?: { ze: number; zo: number; eeE: number; eeO: number };
  fill?: number;
}

/** Plane spacing (stripline family) or total dielectric height (microstrip). */
export function planeSpacing(s: DiffState): number {
  switch (s.topology) {
    case 'ss':
      return s.b;
    case 'oss':
      return s.h1 + s.h2 + s.t;
    case 'bc':
      return 2 * s.h + 2 * s.t + s.s;
    default:
      return s.h;
  }
}

export function pairOf(s: DiffState): Pair {
  switch (s.topology) {
    case 'ms':
    case 'ems': {
      const r = microstripPair({ w: s.w, s: s.s, h: s.h, t: s.t, er: s.er, hc: s.topology === 'ems' ? s.hc : 0, erc: s.topology === 'ems' ? s.erc : 1 });
      return { ...r, inStep: false };
    }
    case 'ss': {
      const r = cohn55(s.w, s.s, s.b, s.t, s.er);
      return { ...r, eeE: s.er, eeO: s.er };
    }
    case 'oss': {
      const r = offsetPair(s.w, s.s, s.t, s.h1, s.h2, s.er);
      return { ...r, eeE: s.er, eeO: s.er };
    }
    case 'bc': {
      const r = broadsidePair(s.w, s.s, s.h, s.t, s.er);
      return { ...r, eeE: s.er, eeO: s.er, inStep: false };
    }
  }
}

/** One trace of the pair alone (partner removed). */
export function singleOf(s: DiffState): { z: number; ee: number } {
  switch (s.topology) {
    case 'ms':
    case 'ems':
      return microstripSingle({ w: s.w, h: s.h, t: s.t, er: s.er, hc: s.topology === 'ems' ? s.hc : 0, erc: s.topology === 'ems' ? s.erc : 1 });
    case 'ss':
      return { z: striplineSingle(s.w, s.t, s.b, s.er), ee: s.er };
    case 'oss':
      return { z: offsetSingle(s.w, s.t, s.h1, s.h2, s.er), ee: s.er };
    case 'bc':
      return { z: offsetSingle(s.w, s.t, s.h, s.h + s.t + s.s, s.er), ee: s.er };
  }
}

const zdOf = (s: DiffState) => 2 * pairOf(s).zo;

// ───────────────────────────── validation ─────────────────────────────

const Z_IS = 'A differential pair’s impedance is twice the odd-mode impedance of one trace: the trace’s capacitance to the planes plus its capacitance to the partner, which carries the opposite signal.';
const Z_EQ = { eq: 'Z_diff = 2·Z₀ₒ,  Z_cm = Z₀ₑ / 2' };

function checkInputs(s: DiffState): void {
  const used: (keyof DiffState)[] = ['zd', 'w', 's', 't', 'er', 'f'];
  if (sh(s.topology, 'ms', 'ems', 'bc')) used.push('h');
  if (s.topology === 'ems') used.push('hc', 'erc');
  if (s.topology === 'ss') used.push('b');
  if (s.topology === 'oss') used.push('h1', 'h2');
  for (const k of used) {
    if (k === s.solveFor) continue;
    const v = s[k] as number;
    const name = NAME[k as string];
    if (typeof v !== 'number' || !Number.isFinite(v)) throw new InputError(`${name} is not a number.`, [Z_IS, `${name} needs a finite number, such as 0.2m, 4.2 or 5G.`]);
    if (k === 'er' || k === 'erc') {
      if (v < 1) throw new InputError(`${name} (${+v.toPrecision(4)}) cannot be less than 1.`, [Z_IS, 'Vacuum and air have εr = 1; every dielectric is higher. Enter the laminate’s Dk from its data sheet.']);
    } else if (k === 't' || k === 'hc') {
      if (v < 0) throw new InputError(`${name} must be 0 or more.`, [Z_IS, `Enter a ${name.toLowerCase()} of 0 or more.`]);
    } else if (!(v > 0)) throw new InputError(`${name} must be more than 0.`, [Z_IS, Z_EQ, `Enter a positive ${name.toLowerCase()}.`]);
  }
}

/** Copper and ratio limits of the models; throws InputError with the fix. Skips the unknown (checked by its search range). */
function checkModel(s: DiffState): void {
  const slip = 'A ratio this extreme is usually a unit slip (mm typed for µm, or mil for mm): check the unit boxes.';
  if (isMicrostrip(s.topology)) {
    if (s.solveFor !== 'h' && s.t > s.h)
      throw new InputError(`The copper (${fLen(s.t)}) is thicker than the height to the plane (${fLen(s.h)}).`, [
        Z_IS,
        'The microstrip models describe thin traces over a plane: the copper thickness enters as a correction to the trace’s width and side walls. Copper thicker than the dielectric under it is outside anything the correction can describe.',
        'To fix it, check the copper thickness (35 µm is 1 oz) and the height, or use a thicker dielectric.',
      ]);
    const u = s.w / s.h;
    const g = s.s / s.h;
    const H = s.solveFor === 'h';
    if (!H && s.solveFor !== 'w' && (u < LIM.msU[0] || u > LIM.msU[1]))
      throw new InputError(`The trace width (${fLen(s.w)}) is ${u < LIM.msU[0] ? 'far too narrow' : 'far too wide'} for the height to the plane (${fLen(s.h)}).`, [
        Z_IS,
        `The coupled-microstrip equations are fitted for a width of 0.1–10 times the height. This page extends that to ${LIM.msU[0]}–${LIM.msU[1]} times; beyond it the fit stops behaving (the impedance no longer rises steadily with the gap). Here W/H = ${+u.toPrecision(3)}.`,
        slip,
      ]);
    if (!H && s.solveFor !== 's' && (g < LIM.msG[0] || g > LIM.msG[1]))
      throw new InputError(`The gap (${fLen(s.s)}) is ${g < LIM.msG[0] ? 'far too small' : 'far too large'} for the height to the plane (${fLen(s.h)}).`, [
        Z_IS,
        `The coupled-microstrip equations are fitted for a gap of 0.1–10 times the height; this page accepts ${LIM.msG[0]}–${LIM.msG[1]} times. Here S/H = ${+g.toPrecision(3)}.`,
        g > LIM.msG[1] ? 'At such a gap the traces no longer couple: the pair is two single traces, Zdiff = 2·Z₀.' : slip,
      ]);
    return;
  }
  // stripline family: copper against each dielectric it faces
  const faces: [string, number][] =
    s.topology === 'ss' ? [['plane spacing', (s.b - s.t) / 2]] : s.topology === 'oss' ? [['dielectric below', s.h1], ['dielectric above', s.h2]] : [['height to each plane', s.h], ['gap', s.s / 2]];
  for (const [what, d] of faces) {
    if ((s.topology === 'ss' && s.solveFor === 'b') || (s.topology === 'oss' && ((what.includes('below') && s.solveFor === 'h1') || (what.includes('above') && s.solveFor === 'h2'))) || (s.topology === 'bc' && ((what === 'gap' && s.solveFor === 's') || (what !== 'gap' && s.solveFor === 'h')))) continue;
    const r = s.t / (2 * d + s.t);
    if (!(d > 0) || r > LIM.slT) {
      const minNeed = s.topology === 'ss' ? s.t / LIM.slT : what === 'gap' ? (s.t * (1 - LIM.slT)) / LIM.slT : (s.t * (1 - LIM.slT)) / (2 * LIM.slT);
      throw new InputError(`The copper (${fLen(s.t)}) is too thick for the ${what} (${fLen(what === 'plane spacing' ? s.b : what === 'gap' ? s.s : d)}).`, [
        Z_IS,
        'The stripline models treat copper thickness as a correction to a thin strip between walls (the planes, or the mirror plane between broadside traces). Once the copper fills almost half the space to a wall, that correction no longer describes the field.',
        `To fix it, use a ${what} of at least ${fLen(minNeed)}, or thinner copper.`,
      ]);
    }
  }
  const b = planeSpacing(s);
  for (const [k, v] of [['w', s.w], ['s', s.s]] as const) {
    if (k === s.solveFor) continue;
    const r = v / b;
    if (r < LIM.sl[0] || r > LIM.sl[1])
      throw new InputError(`The ${k === 'w' ? 'trace width' : 'gap'} (${fLen(v)}) is ${r < LIM.sl[0] ? 'far too small' : 'far too large'} for the plane spacing (${fLen(b)}).`, [
        Z_IS,
        `The stripline equations hold from 1/10 000 to 100 times the plane spacing. Here the ratio is ${+r.toPrecision(3)}.`,
        slip,
      ]);
  }
}

// ───────────────────────────── solving ─────────────────────────────

/** Search range of an unknown dimension: field limits ∩ model ratio limits. */
function rangeOf(s: DiffState, k: Unknown): [number, number] {
  let [lo, hi] = LIM.len;
  const tb = LIM.slT;
  if (isMicrostrip(s.topology)) {
    if (k === 'w') [lo, hi] = [Math.max(lo, LIM.msU[0] * s.h), Math.min(hi, LIM.msU[1] * s.h)];
    if (k === 's') [lo, hi] = [Math.max(lo, LIM.msG[0] * s.h), Math.min(hi, LIM.msG[1] * s.h)];
    if (k === 'h') {
      lo = Math.max(lo, s.t, s.w / LIM.msU[1], s.s / LIM.msG[1]);
      hi = Math.min(hi, s.w / LIM.msU[0], s.s / LIM.msG[0]);
    }
    return [lo, hi];
  }
  const b = planeSpacing(s);
  if (k === 'w' || k === 's') {
    if (s.topology === 'bc' && k === 's') {
      // b grows with S: W/b and S/b limits, copper against the gap
      lo = Math.max(lo, (s.t * (1 - tb)) / tb);
      hi = Math.min(hi, s.w / LIM.sl[0]);
      return [lo, hi];
    }
    return [Math.max(lo, LIM.sl[0] * b), Math.min(hi, LIM.sl[1] * b)];
  }
  const wsMax = Math.max(s.w, s.s);
  const wsMin = Math.min(s.w, s.s);
  if (k === 'b') return [Math.max(lo, s.t / tb, wsMax / LIM.sl[1]), Math.min(hi, wsMin / LIM.sl[0])];
  if (k === 'h1' || k === 'h2') {
    const other = k === 'h1' ? s.h2 : s.h1;
    return [Math.max(lo, (s.t * (1 - tb)) / (2 * tb), wsMax / LIM.sl[1] - other - s.t), Math.min(hi, wsMin / LIM.sl[0] - other - s.t)];
  }
  // bc height
  return [Math.max(lo, (s.t * (1 - tb)) / (2 * tb), (wsMax / LIM.sl[1] - 2 * s.t - s.s) / 2), Math.min(hi, (s.w / LIM.sl[0] - 2 * s.t - s.s) / 2)];
}

const UNK_NAME: Record<string, string> = { w: 'trace width', s: 'gap', h: 'height to the plane', b: 'plane spacing', h1: 'dielectric below', h2: 'dielectric above' };

/** Which way Zdiff moves as the unknown grows: −1 for W, +1 for the rest. */
const RISES: Record<string, number> = { w: -1, s: 1, h: 1, b: 1, h1: 1, h2: 1 };

interface Solved {
  value: number;
  /** stripline target inside the S = 5T step: S set to 5T */
  stepped: boolean;
}

function solveUnknown(s: DiffState, k: Exclude<Unknown, 'zd'>): Solved | CalcReport {
  const [lo, hi] = rangeOf(s, k);
  const name = UNK_NAME[k];
  if (!(hi > lo))
    return failReport(ID, `No ${name} fits the other dimensions: they are too far apart for the model.`, [
      Z_IS,
      `With the other dimensions as entered, the ${name} would have to be between ${fLen(lo)} and ${fLen(hi)} to keep every ratio inside the model’s range (copper against the dielectric, width and gap against the ${isMicrostrip(s.topology) ? 'height' : 'plane spacing'}). That range is empty.`,
      'This usually means one dimension is in the wrong unit. Check the unit boxes, or bring the width and gap closer to each other.',
    ], { solveFor: k });
  const zAt = (x: number) => zdOf({ ...s, [k]: x });
  // Zdiff is monotonic in every unknown, except across Cohn's S = 5T step: search each side of it separately
  const step = k === 's' && sh(s.topology, 'ss', 'oss') && s.t > 0 && 5 * s.t > lo && 5 * s.t < hi ? 5 * s.t : 0;
  const parts: [number, number][] = step ? [[lo, step * (1 - 1e-12)], [step, hi]] : [[lo, hi]];
  const found = parts.map(([a, b]) => invert(zAt, s.zd, { lo: a, hi: b, log: true, samples: 24 }));
  const inv = { ok: found.some((f) => f.ok), roots: found.flatMap((f) => f.roots) };
  if (inv.ok) {
    // a sign change across the S = 5T jump is not a root: prefer true roots (target met), nearest the present value
    const cur = s[k] as number;
    const near = (r: number) => (Number.isFinite(cur) && cur > 0 ? Math.abs(Math.log(r / cur)) : 0);
    const real = inv.roots.filter((r) => Math.abs(zAt(r) - s.zd) <= 1e-7 * s.zd);
    const pool = real.length ? real : inv.roots;
    const x = pool.reduce((a, r) => (near(r) < near(a) ? r : a), pool[0]);
    return { value: x, stepped: false };
  }
  if (step) {
    const zl = zAt(step * (1 - 1e-12));
    const zr = zAt(step);
    if (s.zd >= Math.min(zl, zr) && s.zd <= Math.max(zl, zr)) return { value: step, stepped: true };
  }
  const zLo = zAt(lo);
  const zHi = zAt(hi);
  const zMin = Math.min(zLo, zHi);
  const zMax = Math.max(zLo, zHi);
  const tooHigh = s.zd > zMax;
  const atX = tooHigh === RISES[k] > 0 ? hi : lo;
  const detail: ErrorDetailItem[] = [
    Z_IS,
    Z_EQ,
    `With the other dimensions fixed, the ${name} can move Zdiff only between ${si(zMin, 'Ω', 4)} and ${si(zMax, 'Ω', 4)} over the range this page accepts (${fLen(lo)} to ${fLen(hi)}).`,
  ];
  if (k === 's' && tooHigh) detail.push(`A wider gap cannot raise Zdiff above twice the single-trace impedance (${si(2 * singleOf(s).z, 'Ω', 4)}): far apart, the traces stop coupling. Use narrower traces or more dielectric to the plane${s.topology === 'ems' ? ', or less cover' : ''}.`);
  else
    detail.push(
      `To fix it, change the target or ${
        k === 'w'
          ? tooHigh
            ? `use a ${isMicrostrip(s.topology) ? 'thicker dielectric to the plane' : 'larger plane spacing'} or a wider gap`
            : `use a ${isMicrostrip(s.topology) ? 'thinner dielectric to the plane' : 'smaller plane spacing'} or a narrower gap`
          : k === 's'
            ? 'use wider traces or a thinner dielectric'
            : tooHigh
              ? 'use narrower traces or a wider gap'
              : 'use wider traces or a narrower gap'
      }.`,
    );
  return failReport(ID, `The target differential impedance (${si(s.zd, 'Ω', 4)}) is ${tooHigh ? 'above' : 'below'} what any ${name} gives here (${si(tooHigh ? zMax : zMin, 'Ω', 4)} at ${fLen(atX)}).`, detail, { solveFor: k });
}

// ───────────────────────────── compute ─────────────────────────────

export function compute(st: DiffState): CalcReport {
  try {
    return run(st);
  } catch (err) {
    return errorReport(ID, err);
  }
}

function run(st: DiffState): CalcReport {
  const s: DiffState = { ...st };
  if (!(s.topology in TOPO_NAME)) throw new InputError('The topology is not one this page knows.', [Z_IS, 'Choose one of the five topologies in the list: surface or embedded microstrip, centred or off-centre stripline, or broadside stripline.']);
  if (!SOLVABLE[s.topology].includes(s.solveFor)) s.solveFor = 'zd';
  checkInputs(s);
  checkModel(s);
  let stepped = false;
  if (s.solveFor !== 'zd') {
    const r = solveUnknown(s, s.solveFor);
    if ('calc' in r) return r;
    (s as any)[s.solveFor] = r.value;
    stepped = r.stepped;
    checkModel(s);
  }
  const p = pairOf(s);
  const zd = 2 * p.zo;
  if (!(zd >= 1 && zd <= 1000) || !Number.isFinite(p.ze))
    return failReport(ID, `The differential impedance (${si(zd, 'Ω', 4)}) is outside the range this page accepts (1–1000 Ω).`, [
      Z_IS,
      Z_EQ,
      'Printed pairs reach roughly 30–250 Ω. A result outside 1–1000 Ω means the dimensions are far from a real pair, usually a unit slip.',
      'Check the unit boxes and bring the dimensions back to realistic values.',
    ], { solveFor: s.solveFor, status: 'OUT OF RANGE' });
  if (s.solveFor === 'zd') s.zd = zd;
  return report(s, p, stepped);
}

function report(s: DiffState, p: Pair, stepped: boolean): CalcReport {
  const topo = s.topology;
  const ms = isMicrostrip(topo);
  const zd = 2 * p.zo;
  const zcm = p.ze / 2;
  const single = singleOf(s);
  const k = Math.max((p.ze - p.zo) / (p.ze + p.zo), 0);
  const b = planeSpacing(s);
  const band = bandOf(s, p);
  const warnings: string[] = [];
  const notes: string[] = [];
  const results: ResultItem[] = [];
  const item = (key: string, label: string, value: number | null, unit: string, display: string, extra: Partial<ResultItem> = {}): ResultItem => ({ key, label, value, unit, display, ...extra });
  const solved = s.solveFor;
  if (solved !== 'zd') {
    const v = s[solved] as number;
    results.push(item(solved, NAME[solved], v, 'm', fLen(v), { symbol: ({ w: 'W', s: 'S', h: 'H', b: 'b', h1: 'H₁', h2: 'H₂' } as Record<string, string>)[solved], solved: true, primary: true, tone: stepped ? 'warn' : undefined, note: stepped ? 'in model step: S = 5T' : `${(v / 25.4e-6).toFixed(2)} mil` }));
  }
  results.push(item('zd', 'Differential impedance', zd, 'Ω', si(zd, 'Ω', 4), { symbol: 'Z_diff', solved: solved === 'zd', primary: true, tone: stepped ? 'warn' : undefined, note: `2·Z₀ₒ · model ${band.text(band.zd)}` }));
  results.push(item('zcm', 'Common-mode impedance', zcm, 'Ω', si(zcm, 'Ω', 4), { symbol: 'Z_cm', primary: true, note: `Z₀ₑ/2 · model ${band.text(band.zc)}` }));
  results.push(item('zo', 'Odd-mode impedance', p.zo, 'Ω', si(p.zo, 'Ω', 4), { symbol: 'Z₀ₒ', primary: true }));
  results.push(item('ze', 'Even-mode impedance', p.ze, 'Ω', si(p.ze, 'Ω', 4), { symbol: 'Z₀ₑ', primary: solved === 'zd' }));
  if (solved !== 'zd') results[results.length - 1].group = 'Coupling';

  const gC = 'Coupling';
  results.push(item('z0', 'One trace alone', single.z, 'Ω', si(single.z, 'Ω', 4), { symbol: 'Z₀', group: gC, note: 'partner removed' }));
  results.push(item('k', 'Coupling coefficient', k, '', k > 1e-6 ? `${k.toFixed(4)} (${(20 * Math.log10(k)).toFixed(1)} dB)` : '≈ 0 (no coupling)', { symbol: 'k', group: gC, note: '(Z₀ₑ − Z₀ₒ)/(Z₀ₑ + Z₀ₒ), backward coupling of a λ/4 section' }));
  results.push(item('zdRatio', 'Zdiff / 2·Z₀', zd / (2 * single.z), '', `${(zd / (2 * single.z)).toFixed(4)}`, { group: gC, note: 'how much the partner lowers Zdiff' }));
  results.push(item('zCoupler', 'Coupler impedance', Math.sqrt(p.ze * p.zo), 'Ω', si(Math.sqrt(p.ze * p.zo), 'Ω', 4), { symbol: '√(Z₀ₑZ₀ₒ)', group: gC }));

  const lam = (ee: number) => C0 / (s.f * Math.sqrt(ee));
  if (ms) {
    const gM = `Modes at ${si(s.f, 'Hz', 3)}`;
    const tdO = Math.sqrt(p.eeO) / C0;
    const tdE = Math.sqrt(p.eeE) / C0;
    results.push(item('eeO', 'Odd-mode εeff', p.eeO, '', p.eeO.toFixed(4), { symbol: 'ε_eff,o', group: gM }));
    results.push(item('eeE', 'Even-mode εeff', p.eeE, '', p.eeE.toFixed(4), { symbol: 'ε_eff,e', group: gM }));
    results.push(item('tdO', 'Differential delay', tdO, 's/m', `${(tdO * 1e9).toFixed(3)} ps/mm`, { symbol: 't_pd,o', group: gM, note: 'odd mode' }));
    results.push(item('tdE', 'Common-mode delay', tdE, 's/m', `${(tdE * 1e9).toFixed(3)} ps/mm`, { symbol: 't_pd,e', group: gM }));
    results.push(item('skew', 'Mode velocity mismatch', tdE - tdO, 's/m', `${((tdE - tdO) * 1e9).toFixed(3)} ps/mm`, { symbol: 'Δt_pd', group: gM, note: 'even − odd: far-end crosstalk and mode conversion' }));
    results.push(item('lambda', 'Odd-mode wavelength', lam(p.eeO), 'm', fLen(lam(p.eeO)), { symbol: 'λ_o', group: gM, note: `λ/4 = ${fLen(lam(p.eeO) / 4)}` }));
  } else {
    const gW = `Wave at ${si(s.f, 'Hz', 3)}`;
    const td = Math.sqrt(s.er) / C0;
    const fpp = C0 / (2 * b * Math.sqrt(s.er));
    results.push(item('td', 'Propagation delay', td, 's/m', `${(td * 1e9).toFixed(3)} ps/mm`, { symbol: 't_pd', group: gW, note: 'both modes (εeff = εr)' }));
    results.push(item('vp', 'Phase velocity', 1 / td, 'm/s', `${((1 / td / C0) * 100).toFixed(1)} % of c`, { symbol: 'v_p', group: gW }));
    results.push(item('lambda', 'Wavelength', lam(s.er), 'm', fLen(lam(s.er)), { symbol: 'λ', group: gW, note: `λ/4 = ${fLen(lam(s.er) / 4)}${topo === 'bc' ? ' (broadside coupler length)' : ''}` }));
    results.push(item('fpp', 'Parallel-plate mode onset', fpp, 'Hz', si(fpp, 'Hz', 3), { symbol: 'f_PP', group: gW, tone: s.f >= fpp ? 'fail' : '', note: 'planes half a wavelength apart' }));
  }
  if (topo === 'ems' && p.bare) {
    const gV = 'Cover';
    const zb = 2 * p.bare.zo;
    results.push(item('zdBare', 'Zdiff without cover', zb, 'Ω', si(zb, 'Ω', 4), { group: gV }));
    results.push(item('dCover', 'The cover lowers Zdiff by', zb - zd, 'Ω', si(zb - zd, 'Ω', 3), { group: gV, note: pct((zd - zb) / zb) }));
    results.push(item('fill', 'Cover filling share', p.fill ?? 0, '', (p.fill ?? 0).toFixed(3), { group: gV, note: '1 − exp(−2H_c/H)' }));
  }
  if (topo === 'oss' && p.beq) {
    const gS = 'Off-centre';
    const c = cohn55(s.w, s.s, b, s.t, s.er);
    results.push(item('beq', 'Equivalent centred spacing', p.beq, 'm', fLen(p.beq), { symbol: 'b_eq', group: gS, note: `actual b = ${fLen(b)}` }));
    results.push(item('zdCentred', 'Same pair centred', 2 * c.zo, 'Ω', si(2 * c.zo, 'Ω', 4), { group: gS, note: 'same planes, pair half-way' }));
    const ratio = Math.max(s.h1, s.h2) / Math.min(s.h1, s.h2);
    results.push(item('offset', 'Offset ratio', ratio, '', `${ratio.toFixed(2)} (H_far/H_near)`, { group: gS }));
  }
  const gG = 'Geometry';
  results.push(item('pitch', 'Pitch (centre to centre)', topo === 'bc' ? s.s + s.t : s.w + s.s, 'm', fLen(topo === 'bc' ? s.s + s.t : s.w + s.s), { group: gG, note: topo === 'bc' ? 'vertical, S + T' : 'W + S' }));
  if (ms) {
    results.push(item('wh', 'W/H', s.w / s.h, '', (s.w / s.h).toFixed(3), { group: gG }));
    results.push(item('sh', 'S/H', s.s / s.h, '', (s.s / s.h).toFixed(3), { group: gG }));
    if (topo === 'ems') results.push(item('hch', 'H_c/H', s.hc / s.h, '', (s.hc / s.h).toFixed(3), { group: gG }));
  } else {
    if (topo !== 'ss') results.push(item('bTot', 'Plane spacing', b, 'm', fLen(b), { symbol: 'b', group: gG, note: topo === 'bc' ? '2H + 2T + S' : 'H₁ + T + H₂' }));
    results.push(item('wb', 'W/b', s.w / b, '', (s.w / b).toFixed(4), { group: gG }));
    results.push(item('sb', 'S/b', s.s / b, '', (s.s / b).toFixed(4), { group: gG }));
    results.push(item('tb', 'T/b', s.t / b, '', (s.t / b).toFixed(4), { group: gG }));
    if (topo === 'bc') results.push(item('ws', 'W/S', s.w / s.s, '', (s.w / s.s).toFixed(3), { group: gG, note: 'above 1: tight coupling' }));
  }

  // ── warnings and notes ──
  const fs = si(s.f, 'Hz', 3);
  if (ms) {
    const u = s.w / s.h;
    const g = s.s / s.h;
    if (u < 0.1 || u > 10 || g < 0.1 || g > 10) warnings.push(`W/H = ${u.toPrecision(3)}, S/H = ${g.toPrecision(3)}: outside the 0.1–10 range the coupled-microstrip equations were fitted on, so the result is extrapolated. Check with a field solver.`);
    if (s.er > 18) warnings.push(`εr = ${+s.er.toPrecision(4)} is above the range of the coupled-microstrip fit (1–18). Check with a field solver.`);
    if (s.t > 0.25 * s.h) warnings.push(`The copper (${fLen(s.t)}) is thicker than a quarter of the height (${fLen(s.h)}): the thickness corrections are outside the region checked against a field solver. Use a field solver for the final width.`);
    const fte = C0 / (4 * (s.h + (topo === 'ems' ? s.t + s.hc : 0)) * Math.sqrt(Math.max(s.er, topo === 'ems' ? s.erc : 1) - 1));
    if (Number.isFinite(fte) && s.f >= fte) warnings.push(`${fs} is above the onset of the first transverse-electric surface wave in this dielectric (${si(fte, 'Hz', 3)}): the pair disperses and couples to the substrate. Use a thinner dielectric.`);
    if (topo === 'ms') notes.push('Solder mask over the pair lowers Zdiff by a few ohms (more than for one trace, because mask fills the gap). Model it with the embedded topology and a cover of about the mask thickness, and ask the fabricator for their figure.');
    else {
      const out = s.w / s.h < 0.3 || s.w / s.h > 3 || s.s / s.h < 0.2 || s.s / s.h > 3 || s.t > 0.35 * s.h || s.hc > 2 * s.h || s.er < 3 || s.er > 4.8 || s.erc < 3 || s.erc > 4.8;
      if (out) notes.push('Outside the region the embedded model was checked on against a field solver (W/H 0.3–3, S/H 0.2–3, T ≤ 0.35H, H_c ≤ 2H, εr and cover εr 3–4.8): the accuracy band may be wider here.');
      if (s.cover === 'mask') notes.push('Solder mask is conformal (thinner on top of the copper, thicker between the traces); a flat cover is a first estimate. Mask typically lowers Zdiff by 2–8 Ω.');
    }
    if (s.erc > 18 && topo === 'ems') warnings.push('The cover permittivity is above the range the model was checked on.');
  } else {
    const fpp = C0 / (2 * b * Math.sqrt(s.er));
    if (s.f >= fpp) warnings.push(`${fs} is above the parallel-plate mode onset (${si(fpp, 'Hz', 3)}, planes half a wavelength apart): energy can travel between the planes. Stitch the planes with vias along the pair, closer than a quarter wavelength.`);
    // copper against the dielectric on each side it faces (planes, or the mirror plane between broadside traces)
    const faces = topo === 'ss' ? [(s.b - s.t) / 2] : topo === 'oss' ? [s.h1, s.h2] : [s.h, s.s / 2];
    const tr = Math.max(...faces.map((d) => s.t / (2 * d + s.t)));
    if (tr > 0.2) warnings.push(`Thick copper for the dielectric around it (T/(2d + T) = ${tr.toFixed(2)} on the tightest side; the thick-strip corrections are checked to 0.2 and the error grows beyond, about −1 % at 0.35). Check the final dimensions with a field solver.`);
    if (topo !== 'bc') {
      if (topo === 'ss' && s.w / s.b < 0.15) warnings.push(`Narrow traces for the plane spacing (W/b = ${(s.w / s.b).toFixed(3)}): Cohn’s thick-strip corrections read Z_cm low here (${band.text(band.zc)}). Use a field solver for Z_cm.`);
      if (p.inStep) notes.push(`The gap is under 5× the copper thickness (S < 5T = ${fLen(5 * s.t)}): Cohn’s close-gap odd-mode formula applies. It does not join the wide-gap one, so Zdiff steps by a few per cent at S = 5T.`);
      if (stepped) warnings.push(`The target lies inside the step of the model at S = 5T (${fLen(5 * s.t)}): the gap is set to 5T, which gives ${si(zd, 'Ω', 4)}. Any gap near 5T is as good as the model can tell; check with a field solver.`);
    }
    if (topo === 'oss') {
      const ratio = Math.max(s.h1, s.h2) / Math.min(s.h1, s.h2);
      if (ratio > 5) warnings.push(`The pair is far off-centre (H_far/H_near = ${ratio.toFixed(1)}): the equivalent-spacing method reads Zdiff high here (${band.text(band.zd)} against a field solver). Check with a field solver.`);
      const hn = Math.min(s.h1, s.h2);
      if (s.w < hn / 4) warnings.push(`The traces are narrow for the nearer dielectric (W = ${fLen(s.w)}, under a quarter of ${fLen(hn)}): outside the region the equivalent-spacing method was checked on. Check with a field solver.`);
      if (s.s < 0.25 * hn || s.s > 4 * hn) warnings.push(`The gap is ${s.s < 0.25 * hn ? 'under a quarter' : 'over 4 times'} the nearer dielectric (S/H_near = ${(s.s / hn).toFixed(2)}): outside the region the equivalent-spacing method was checked on${s.s > 4 * hn ? '; the traces barely couple' : ''}. Check with a field solver.`);
      if (s.t > hn / 4) warnings.push(`The copper (${fLen(s.t)}) is thicker than a quarter of the nearer dielectric (${fLen(hn)}): outside the checked region. Check with a field solver.`);
    }
    if (topo === 'bc') {
      if (s.w < s.s / 4) warnings.push(`The traces are very narrow against the gap (W/S = ${(s.w / s.s).toFixed(2)}): the pair is loosely coupled and the common-mode model reads Z_cm low (${band.text(band.zc)}); Zdiff ${band.text(band.zd)}. Use a field solver for Z_cm.`);
      else if (s.w < s.s / 2) warnings.push(`The traces are narrow against the gap (W/S = ${(s.w / s.s).toFixed(2)}): Cohn’s even-mode formula reads Z_cm low here (${band.text(band.zc)}); Zdiff ${band.text(band.zd)}. Use a field solver for Z_cm.`);
      notes.push('Both traces are taken as exactly above each other; a sideways offset (misregistration) lowers the coupling and is not modelled.');
    }
  }
  if (s.s < s.t && topo !== 'bc') warnings.push(`The gap (${fLen(s.s)}) is narrower than the copper is thick (${fLen(s.t)}): the side walls dominate the odd mode and etching rarely makes such a gap cleanly. Check with a field solver and with the fabricator.`);
  if (zd < 70 || zd > 130) notes.push(`Zdiff = ${si(zd, 'Ω', 3)}: most interfaces use 85–100 Ω.`);
  if (zd > 0.98 * 2 * single.z) notes.push('Loosely coupled: Zdiff is within 2 % of twice the single-trace impedance, so the gap barely matters. A tighter gap makes the pair more robust to noise and to neighbours.');
  if (ms) notes.push('Quasi-static: no dispersion. Above a few GHz the mode impedances drift by a few per cent.');
  notes.push(`Model accuracy, against a 2-D field solver for this geometry: Zdiff ${band.text(band.zd)}, Z_cm ${band.text(band.zc)}.`);

  const sum = `${TOPO_SHORT[topo]} · W ${fLen(s.w)} · S ${fLen(s.s)} · ${ms ? `H ${fLen(s.h)}${topo === 'ems' ? ` · cover ${fLen(s.hc)}` : ''}` : topo === 'ss' ? `b ${fLen(s.b)}` : topo === 'oss' ? `H₁ ${fLen(s.h1)} · H₂ ${fLen(s.h2)}` : `H ${fLen(s.h)}`} · εr ${+s.er.toPrecision(4)}`;
  return {
    calc: ID,
    ok: true,
    solveFor: solved,
    status: stepped ? { text: 'IN MODEL STEP', tone: 'warn' } : undefined,
    results,
    graphs: graphs(s, p, single.z),
    tables: [targetTable(s)],
    warnings,
    notes,
    summary: sum,
    details: { ze: p.ze, zo: p.zo, eeE: p.eeE, eeO: p.eeO, inStep: p.inStep, narrow: p.narrow, beq: p.beq, bare: p.bare, single, band, solved: { w: s.w, s: s.s, h: s.h, b: s.b, h1: s.h1, h2: s.h2, zd } },
  };
}

// ───────────────────────────── graphs and table ─────────────────────────────

function logspace(a: number, b: number, n: number): number[] {
  return Array.from({ length: n }, (_, i) => a * (b / a) ** (i / (n - 1)));
}

function graphs(s: DiffState, p: Pair, z0: number): GraphSpec[] {
  const out: GraphSpec[] = [];
  const zd = 2 * p.zo;
  const oss = s.topology === 'oss';
  const n = oss ? 30 : 70;
  const [wl, wh] = rangeOf(s, 'w');
  const ws = [...logspace(Math.max(wl, s.w / 8), Math.min(wh, s.w * 8), n), s.w].sort((a, b) => a - b);
  const pw = ws.map((w) => ({ p: pairOf({ ...s, w }), z: singleOf({ ...s, w }).z }));
  const series: GraphSpec['series'] = [
    { label: 'Zdiff', x: ws, y: pw.map((r) => 2 * r.p.zo), axis: 'z', width: 2.2 },
    { label: '2·Z₀ (one trace alone)', x: ws, y: pw.map((r) => 2 * r.z), axis: 'z', color: '#9a8f7a', width: 1.3, dash: [5, 3] },
    { label: 'Zcm', x: ws, y: pw.map((r) => r.p.ze / 2), axis: 'z', color: '#c47b17', width: 1.6 },
  ];
  if (oss) {
    const b = planeSpacing(s);
    series.push({ label: 'Zdiff, centred (same b)', x: ws, y: ws.map((w) => 2 * cohn55(w, s.s, b, s.t, s.er).zo), axis: 'z', color: '#4f8a8b', width: 1.3, dash: [3, 3] });
  }
  out.push({
    id: 'zd-vs-w',
    title: 'Zdiff vs trace width',
    subtitle: `S = ${fLen(s.s)}`,
    x: { label: 'Trace width W', unit: 'm', log: true },
    y: [{ id: 'z', label: 'Impedance', unit: 'Ω' }],
    series,
    hlines: s.solveFor !== 'zd' ? [{ value: s.zd, label: `target ${si(s.zd, 'Ω', 3)}`, axis: 'z', color: '#9a8f7a', dash: [3, 3] }] : [],
    vlines: [{ value: s.w, label: '', color: '#9a8f7a', dash: [2, 3], width: 1 }],
    markers: [{ x: s.w, y: zd, axis: 'z', label: si(zd, 'Ω', 3) }],
  });

  const [sl, shi] = rangeOf(s, 's');
  const ss = [...logspace(Math.max(sl, s.s / 10), Math.min(shi, s.s * 10), n), s.s].sort((a, b) => a - b);
  const ps = ss.map((x) => ({ p: pairOf({ ...s, s: x }), z: singleOf({ ...s, s: x }).z }));
  const kk = ps.map((r) => ((r.p.ze - r.p.zo) / (r.p.ze + r.p.zo)) * 100);
  const vl: GraphSpec['vlines'] = [{ value: s.s, label: '', color: '#9a8f7a', dash: [2, 3], width: 1 }];
  if (sh(s.topology, 'ss', 'oss') && s.t > 0 && 5 * s.t > ss[0] && 5 * s.t < ss[ss.length - 1]) vl.push({ value: 5 * s.t, label: 'S = 5T', color: '#8b1e1e', dash: [5, 4], width: 1 });
  out.push({
    id: 'coupling-vs-s',
    title: 'Mode impedances vs gap',
    subtitle: s.topology === 'bc' ? 'planes move apart as S grows' : `W = ${fLen(s.w)}`,
    x: { label: 'Gap S', unit: 'm', log: true },
    y: [
      { id: 'z', label: 'Impedance', unit: 'Ω' },
      { id: 'k', label: 'Coupling k', unit: '%', side: 'right', includeZero: true },
    ],
    series: [
      { label: 'Z₀ₑ', x: ss, y: ps.map((r) => r.p.ze), axis: 'z', color: '#c47b17', width: 2 },
      { label: 'Z₀ₒ', x: ss, y: ps.map((r) => r.p.zo), axis: 'z', color: '#1f4e5f', width: 2 },
      { label: 'Z₀ alone', x: ss, y: ps.map((r) => r.z), axis: 'z', color: '#9a8f7a', width: 1.3, dash: [5, 3] },
      { label: 'k', x: ss, y: kk, axis: 'k', color: '#6b5b95', width: 1.3 },
    ],
    vlines: vl,
    markers: [{ x: s.s, y: p.zo, axis: 'z' }],
  });

  if (s.topology === 'ems') {
    const top = Math.max(3 * s.h, 1.5 * s.hc);
    const hs = [...Array.from({ length: 50 }, (_, i) => (top * i) / 49), s.hc].sort((a, b) => a - b);
    const ph = hs.map((hc) => pairOf({ ...s, hc }));
    out.push({
      id: 'cover',
      title: 'Effect of the cover',
      x: { label: 'Cover above copper H_c', unit: 'm' },
      y: [
        { id: 'z', label: 'Zdiff', unit: 'Ω' },
        { id: 'e', label: 'ε_eff', unit: '', side: 'right' },
      ],
      series: [
        { label: 'Zdiff', x: hs, y: ph.map((r) => 2 * r.zo), axis: 'z', width: 2.2 },
        { label: 'εeff,o', x: hs, y: ph.map((r) => r.eeO), axis: 'e', color: '#1f4e5f', width: 1.3, dash: [4, 3] },
        { label: 'εeff,e', x: hs, y: ph.map((r) => r.eeE), axis: 'e', color: '#c47b17', width: 1.3, dash: [4, 3] },
      ],
      vlines: [{ value: s.hc, label: `H_c = ${fLen(s.hc)}`, color: '#9a8f7a', dash: [2, 3], width: 1 }],
      markers: [{ x: s.hc, y: zd, axis: 'z' }],
    });
  }
  if (oss) {
    const tot = s.h1 + s.h2;
    const lo = Math.max(tot * 0.03, rangeOf(s, 'h1')[0]);
    const xs = [...Array.from({ length: 30 }, (_, i) => lo + ((tot - 2 * lo) * i) / 29), s.h1].sort((a, b) => a - b);
    const pp = xs.map((h1) => pairOf({ ...s, h1, h2: tot - h1 }));
    out.push({
      id: 'position',
      title: 'Zdiff vs position between the planes',
      subtitle: `b = ${fLen(planeSpacing(s))} fixed`,
      x: { label: 'Dielectric below H₁', unit: 'm' },
      y: [{ id: 'z', label: 'Impedance', unit: 'Ω' }],
      series: [
        { label: 'Zdiff', x: xs, y: pp.map((r) => 2 * r.zo), axis: 'z', width: 2.2 },
        { label: 'Zcm', x: xs, y: pp.map((r) => r.ze / 2), axis: 'z', color: '#c47b17', width: 1.6 },
      ],
      vlines: [
        { value: tot / 2, label: 'centred', color: '#9a8f7a', dash: [5, 4], width: 1 },
        { value: s.h1, label: '', color: '#9a8f7a', dash: [2, 3], width: 1 },
      ],
      markers: [{ x: s.h1, y: zd, axis: 'z' }],
    });
  }
  void z0;
  return out;
}

const TARGETS: [string, number][] = [
  ['PCIe / DDR5', 85],
  ['USB 2.0 / 3.x', 90],
  ['Ethernet / LVDS / HDMI', 100],
];

function targetTable(s: DiffState): TableSpec {
  const rows: Record<string, number | string | null>[] = [];
  const display: Record<string, string>[] = [];
  const tones: ('pass' | 'fail' | '')[] = [];
  const [lo, hi] = rangeOf(s, 'w');
  for (const [name, z] of TARGETS) {
    const inv = hi > lo ? invert((w) => zdOf({ ...s, w }), z, { lo, hi, log: true, samples: 12 }) : { ok: false, roots: [] as number[] };
    if (inv.ok) {
      const w = inv.roots[0];
      const p = pairOf({ ...s, w });
      const kx = (p.ze - p.zo) / (p.ze + p.zo);
      rows.push({ iface: name, zd: z, w, zcm: p.ze / 2, k: kx });
      display.push({ iface: name, zd: si(z, 'Ω', 3), w: fLen(w), zcm: si(p.ze / 2, 'Ω', 3), k: kx.toFixed(3) });
      tones.push('pass');
    } else {
      rows.push({ iface: name, zd: z, w: null, zcm: null, k: null });
      display.push({ iface: name, zd: si(z, 'Ω', 3), w: 'not reachable', zcm: '—', k: '—' });
      tones.push('fail');
    }
  }
  return {
    id: 'targets',
    title: 'Trace width for common targets',
    columns: [
      { key: 'iface', label: 'Interface', align: 'left' },
      { key: 'zd', label: 'Zdiff', unit: 'Ω' },
      { key: 'w', label: 'W', unit: 'm' },
      { key: 'zcm', label: 'Zcm', unit: 'Ω' },
      { key: 'k', label: 'k' },
    ],
    rows,
    display,
    rowTones: tones,
    note: `Width that gives each target at the present gap (${fLen(s.s)}), stack-up, copper and εr; red: no width in the model’s range reaches it. Interface impedances are nominal (check the standard’s tolerance, typically ±10–15 %).`,
  };
}

// ───────────────────────────── definition ─────────────────────────────

function syncState(s: DiffState): void {
  const e = LAMINATES[s.material];
  if (s.material !== 'Custom' && (e == null || Math.abs(e - s.er) > 1e-9)) s.material = 'Custom';
  if (s.cover === 'same') s.erc = s.er;
  else {
    const c = COVERS[s.cover];
    if (s.cover !== 'custom' && (c == null || Math.abs(c - s.erc) > 1e-9)) s.cover = 'custom';
  }
  if (!SOLVABLE[s.topology]?.includes(s.solveFor)) s.solveFor = 'zd';
  // a solved dimension under 0.01 in reads better in mil ("0.00065 in" is unreadable)
  const uk = `${s.solveFor}Unit` as keyof DiffState;
  if (s.solveFor !== 'zd' && s[uk] === 'in' && (s[s.solveFor] as number) < 0.01 * 0.0254) (s as any)[uk] = 'mil';
}

export const def: CalcDef<DiffState> = {
  id: ID,
  version: '0.1.1',
  method:
    'Quasi-static even/odd modes. Microstrip (bare or under a cover): Kirschning & Jansen 1984 on the Hammerstad–Jensen 1980 single line, copper thickness on the mode capacitances (Jansen 1978 share of the Hammerstad–Jensen single-line increment, Cohn 1955 side-wall capacitance 2εT/S), cover by filling factors with the 1 − exp(−2H_c/H) burial form attributed to Wadell §3.5.4. Stripline: Cohn 1955 coupled stripline (exact at T = 0; thickness by Cohn with Cohn 1954 fringing and Wheeler 1978); broadside Cohn 1960 as in Rogers design note 3.2.1, odd mode with the exact thin-wire limit for narrow strips; off-centre pair by an equivalent centred plane spacing. Any dimension solved by bracketing + Brent on the same forward model.',
  fields,
  defaults,
  load: (raw) => {
    const s = { ...defaults(), ...((raw as Partial<DiffState>) ?? {}) } as DiffState;
    syncState(s);
    return s;
  },
  solve: {
    default: 'w',
    analysis: 'zd',
    options: [
      { key: 'zd', label: 'Zdiff from the geometry (analysis)' },
      { key: 'w', label: 'Trace width W for a target Zdiff' },
      { key: 's', label: 'Gap S for a target Zdiff' },
      { key: 'h', label: 'Height H to the plane for a target Zdiff' },
      { key: 'b', label: 'Plane spacing b for a target Zdiff' },
      { key: 'h1', label: 'Dielectric below H₁ for a target Zdiff' },
      { key: 'h2', label: 'Dielectric above H₂ for a target Zdiff' },
    ],
  },
  compute,
  sync: syncState,
  examples: [
    { id: 'default', label: '100 Ω surface pair on FR-4 prepreg → W', state: defaults() },
    { id: 'usb-ms', label: 'USB 90 Ω surface pair, S 0.15 mm on 0.1 mm → W', state: { ...defaults(), solveFor: 'w', zd: 90, w: 0.15e-3, s: 0.15e-3, h: 0.1e-3 } },
    { id: 'ddr-ems', label: 'PCIe 85 Ω under solder mask (25 µm LPI) → S', state: { ...defaults(), topology: 'ems', solveFor: 's', zd: 85, w: 0.12e-3, s: 0.12e-3, h: 0.1e-3, hc: 25e-6, hcUnit: 'µm', material: 'FR-4 (generic)', er: 4.4, cover: 'mask', erc: 3.5, f: 8e9 } },
    { id: 'ss-fr4', label: '100 Ω centred stripline, 0.4 mm planes, ½ oz → W', state: { ...defaults(), topology: 'ss', solveFor: 'w', zd: 100, w: 0.1e-3, s: 0.2e-3, b: 0.4e-3, t: 17.5e-6, material: 'FR-4 prepreg (~1 GHz)', er: 4.2 } },
    { id: 'oss-route', label: 'Off-centre stripline pair (H₁ 0.125, H₂ 0.34 mm) → W', state: { ...defaults(), topology: 'oss', solveFor: 'w', zd: 100, w: 0.1e-3, s: 0.15e-3, h1: 0.125e-3, h2: 0.3425e-3, t: 17.5e-6, material: 'FR-4 prepreg (~1 GHz)', er: 4.2 } },
    { id: 'rogers-bc', label: 'Rogers DN 3.2.1 broadside coupler, RT/duroid 5880 (inch)', state: { ...defaults(), topology: 'bc', solveFor: 'zd', w: 0.2 * 0.0254, wUnit: 'in', s: 0.005 * 0.0254, sUnit: 'in', h: 0.031 * 0.0254, hUnit: 'in', t: 0, material: 'RT/duroid 5880', er: 2.2, f: 1e9 } },
  ],
};
