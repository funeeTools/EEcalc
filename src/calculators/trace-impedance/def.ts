/** Trace impedance — calculator definition (inputs, solve-for, report). DOM-free. */

import { invert } from '@/core/calc/solve';
import { type CalcDef, type CalcReport, type ErrorDetailItem, type GraphSpec, type ResultItem, type TableSpec, InputError, errorReport, failReport } from '@/core/calc/types';
import type { FieldSpec } from '@/core/form/form';
import { si } from '@/core/units';
import { U_COND, U_FREQ, U_LEN, U_LEN_PCB, U_ROUGH, U_THICK } from '@/core/unitsets';
import {
  C0,
  type Geom,
  LINE_TYPES,
  type LineResult,
  type LineType,
  alphaConductor,
  alphaDielectric,
  analyse,
  broadside,
  copperRatio,
  fParallelPlate,
  fTE1,
  isMicrostrip,
  isStripline,
  kjEps,
  planeSpacing,
  skinDepth,
  roughness,
  striplineSides,
  zCentred,
} from './model';

export const ID = 'pcb/trace-impedance';
const NP_DB = 20 / Math.LN10;

export type SolveKey = 'z0' | 'w' | 'h' | 'h1' | 'h2' | 'er' | 'g';

export interface TzState {
  lineType: LineType;
  solveFor: SolveKey;
  /** what εr is fitted to when solving it: the target Z₀, a measured delay or a measured εeff */
  erFrom: 'z0' | 'delay' | 'eps';
  z0: number;
  z02: number;
  w: number;
  wUnit: string;
  w2: number;
  w2Unit: string;
  g: number;
  gUnit: string;
  h: number;
  hUnit: string;
  h1: number;
  h1Unit: string;
  d: number;
  dUnit: string;
  h2: number;
  h2Unit: string;
  t: number;
  tUnit: string;
  c: number;
  cUnit: string;
  em: number;
  hc: number;
  hcUnit: string;
  ec: number;
  laminate: string;
  er: number;
  tanD: number;
  tpdMeas: number;
  tpdUnit: string;
  epsMeas: number;
  f: number;
  fUnit: string;
  len: number;
  lenUnit: string;
  sigma: number;
  sigmaUnit: string;
  rough: number;
  roughUnit: string;
}

export const TYPE_LABEL: Record<LineType, string> = {
  ms: 'Surface microstrip (bare)',
  mask: 'Microstrip under solder mask',
  emb: 'Embedded microstrip',
  sl: 'Stripline, centred',
  osl: 'Stripline, off-centre',
  dsl: 'Dual stripline',
  cpwg: 'Grounded coplanar (CPWG)',
};
const TYPE_PHRASE: Record<LineType, string> = { ms: 'bare microstrip', mask: 'microstrip under solder mask', emb: 'embedded microstrip', sl: 'centred stripline', osl: 'off-centre stripline', dsl: 'dual stripline', cpwg: 'grounded coplanar waveguide' };
const TYPE_SHORT: Record<LineType, string> = { ms: 'Bare microstrip', mask: 'Under mask', emb: 'Embedded', sl: 'Centred stripline', osl: 'Off-centre stripline', dsl: 'Dual stripline (layer 1)', cpwg: 'CPWG' };

/** Which solve options exist on each line type. */
export const SOLVES: Record<LineType, SolveKey[]> = {
  ms: ['z0', 'w', 'h', 'er'],
  mask: ['z0', 'w', 'h', 'er'],
  emb: ['z0', 'w', 'h', 'er'],
  sl: ['z0', 'w', 'h', 'er'],
  osl: ['z0', 'w', 'h1', 'h2', 'er'],
  dsl: ['z0', 'w', 'h1', 'h2', 'er'],
  cpwg: ['z0', 'w', 'h', 'er', 'g'],
};

/** Laminate presets: design Dk and loss tangent, about 1–10 GHz (manufacturer data sheets; see NOTES for what is verified). */
export const LAMINATES: Record<string, { er: number; tanD?: number }> = {
  'FR-4 (generic)': { er: 4.4, tanD: 0.02 },
  'FR-4 prepreg (~1 GHz)': { er: 4.2, tanD: 0.02 },
  'RO4350B': { er: 3.66, tanD: 0.0037 },
  'RO4003C': { er: 3.55, tanD: 0.0027 },
  'RO3003': { er: 3.0, tanD: 0.001 },
  'RT/duroid 5880': { er: 2.2, tanD: 0.0009 },
  'Polyimide (Kapton HN)': { er: 3.4 },
  'PTFE (unfilled)': { er: 2.1, tanD: 0.0002 },
  'Alumina 99.6 %': { er: 9.9, tanD: 0.0001 },
};

export const defaults = (): TzState => ({
  lineType: 'mask',
  solveFor: 'w',
  erFrom: 'z0',
  z0: 50,
  z02: 50,
  w: 0.35e-3,
  wUnit: 'mm',
  w2: 0.12e-3,
  w2Unit: 'mm',
  g: 0.2e-3,
  gUnit: 'mm',
  h: 0.2e-3,
  hUnit: 'mm',
  h1: 0.125e-3,
  h1Unit: 'mm',
  d: 0.25e-3,
  dUnit: 'mm',
  h2: 0.25e-3,
  h2Unit: 'mm',
  t: 35e-6,
  tUnit: 'µm',
  c: 20e-6,
  cUnit: 'µm',
  em: 3.5,
  hc: 0.1e-3,
  hcUnit: 'mm',
  ec: 4.2,
  laminate: 'FR-4 prepreg (~1 GHz)',
  er: 4.2,
  tanD: 0.02,
  tpdMeas: 6e-9,
  tpdUnit: 'ps/mm',
  epsMeas: 3,
  f: 1e9,
  fUnit: 'GHz',
  len: 0.1,
  lenUnit: 'mm',
  sigma: 58e6,
  sigmaUnit: 'MS/m',
  rough: 0,
  roughUnit: 'µm',
});

export const LEN: [number, number] = [1e-6, 0.05];
export const ER: [number, number] = [1, 100];
export const Z_LIM: [number, number] = [1, 500];
/** Stripline copper limit: T/(2H_near + T) above this is refused (the thickness model is checked to 0.45). */
export const CU_REFUSE = 0.45;
export const CU_WARN = 0.2;
/** Delay per length in s/m; a local table (ps/mm is the PCB habit). */
const U_DELAY: Record<string, number> = { 'ps/mm': 1e-9, 'ps/in': 1e-12 / 0.0254, 'ns/ft': 1e-9 / 0.3048, 'ns/m': 1e-9 };

/** Line type each live state was last computed with (recorded in sync), to tell a real type change from a fresh state. */
const SEEN_TYPE = new WeakMap<object, LineType>();

const T = (s: { lineType: LineType }, ...types: LineType[]) => types.includes(s.lineType);
const dual = (s: { lineType: LineType }) => s.lineType === 'dsl';
const measuring = (s: TzState) => s.solveFor === 'er' && s.erFrom !== 'z0';

/** Z₀ (layer 1) is computed rather than a target. */
const z0Computed = (s: TzState) => s.solveFor === 'z0' || measuring(s) || (dual(s) && s.solveFor === 'h2');
/** Z₀₂ is a target only when solving the widths or H₂ on dual stripline. */
const z02Computed = (s: TzState) => !(s.solveFor === 'w' || s.solveFor === 'h2');

const lenField = (key: string, symbol: string, label: string, help: string, extra: Record<string, unknown> = {}): FieldSpec =>
  ({ kind: 'number', key, symbol, label, units: U_LEN_PCB, unitKey: `${key}Unit`, min: LEN[0], max: LEN[1], help, ...extra }) as FieldSpec;

const fields: FieldSpec[] = [
  {
    kind: 'section',
    title: 'Line',
    fields: [
      {
        kind: 'select',
        key: 'lineType',
        label: 'Line type',
        structural: true,
        options: LINE_TYPES.map((v) => ({ value: v, label: TYPE_LABEL[v] })),
        apply: (v: LineType, s) => {
          // keep the unknown when it exists on the new type (a Z₀ target means the same on every type); otherwise analyse
          if (!SOLVES[v]?.includes(s.solveFor)) s.solveFor = 'z0';
          // untouched default copper follows the layer: 1 oz plated outer (35 µm), ½ oz inner (17.5 µm)
          const inner = isStripline(v);
          if (inner && s.t === 35e-6) s.t = 17.5e-6;
          else if (!inner && s.t === 17.5e-6) s.t = 35e-6;
          // a measured delay or εeff belongs to the line it was measured on: a real change of type analyses instead.
          // A state never computed (a fresh API call carrying type and measurement together) keeps the measurement.
          const prev = SEEN_TYPE.get(s);
          if (s.solveFor === 'er' && s.erFrom !== 'z0' && prev !== undefined && prev !== v) {
            s.solveFor = 'z0';
            s.erFrom = 'z0'; // a later ◎ εr then fits the new line’s own Z₀, not the old measurement
          }
        },
        help: 'Outer layers: bare microstrip, microstrip under solder mask, or embedded under a further dielectric layer. Inner layers: stripline centred between two planes, off-centre, or two signal layers between one pair of planes (dual stripline, routed at right angles). Grounded coplanar waveguide has ground pours beside the trace, stitched to the plane below.',
      },
      {
        kind: 'number',
        key: 'z0',
        symbol: 'Z₀',
        label: 'Impedance',
        unit: 'Ω',
        solvable: true,
        solvedWhen: (_x, s) => z0Computed(s as TzState),
        onSolve: (_x, s) => {
          s.solveFor = 'z0';
        },
        min: Z_LIM[0],
        max: Z_LIM[1],
        limitNote: 'Printed lines reach roughly 10–200 Ω; 1–500 Ω covers every geometry this page accepts.',
        help: 'Single-ended characteristic impedance: computed, or the target when you solve for a dimension or εr. On dual stripline this is layer 1 (the layer nearer H₁).',
      },
      {
        kind: 'number',
        key: 'z02',
        symbol: 'Z₀₂',
        label: 'Impedance, layer 2',
        unit: 'Ω',
        solvable: true,
        visible: (_x, s) => dual(s as TzState),
        solvedWhen: (_x, s) => z02Computed(s as TzState),
        onSolve: (_x, s) => {
          s.solveFor = 'z0';
        },
        min: Z_LIM[0],
        max: Z_LIM[1],
        limitNote: 'Printed lines reach roughly 10–200 Ω; 1–500 Ω covers every geometry this page accepts.',
        help: 'Impedance of the layer-2 trace (nearer H₂): computed, or its own target when you solve for the widths or for H₂.',
      },
      lenField('w', 'W', 'Trace width', 'Width of the copper trace (layer 1 on dual stripline). Use the finished width; the etch profile is not modelled (traces are taken rectangular).', {
        solvable: true,
        limitNote: 'A trace needs a width; 1 µm (thin film) to 50 mm covers every printed line.',
      }),
      lenField('w2', 'W₂', 'Width, layer 2', 'Width of the layer-2 trace. It is solved together with W when you solve for the width.', {
        solvable: true,
        visible: (_x: unknown, s: TzState) => dual(s),
        solvedWhen: (_x: unknown, s: TzState) => s.solveFor === 'w',
        onSolve: (_x: unknown, s: TzState) => {
          s.solveFor = 'w';
        },
        limitNote: 'A trace needs a width; 1 µm to 50 mm covers every printed line.',
      }),
      lenField('g', 'G', 'Gap to ground pour', 'Edge-to-edge gap from the trace to the coplanar ground pour, the same on both sides. The pours are taken wide and stitched to the plane below.', {
        solvable: true,
        visible: (_x: unknown, s: TzState) => s.lineType === 'cpwg',
        limitNote: 'A gap of zero would short the trace to the pour; 1 µm to 50 mm covers real layouts.',
      }),
    ],
  },
  {
    kind: 'section',
    title: 'Stack-up',
    fields: [
      lenField('h', 'H', 'Dielectric height', 'Microstrip and CPWG: dielectric between the trace and the plane under it. Centred stripline: dielectric between the trace and each plane (plane spacing 2H + T).', {
        solvable: true,
        visible: (_x: unknown, s: TzState) => T(s, 'ms', 'mask', 'emb', 'sl', 'cpwg'),
        limitNote: 'The dielectric needs a thickness; 1 µm to 50 mm covers films to thick boards.',
      }),
      lenField('h1', 'H₁', 'Height below', 'Dielectric from the lower plane to the bottom of the trace (layer 1 on dual stripline).', {
        solvable: true,
        visible: (_x: unknown, s: TzState) => T(s, 'osl', 'dsl'),
        limitNote: 'The dielectric needs a thickness; 1 µm to 50 mm.',
      }),
      lenField('d', 'D', 'Gap between layers', 'Dielectric from the top of the layer-1 trace to the bottom of the layer-2 trace.', {
        visible: (_x: unknown, s: TzState) => dual(s),
        limitNote: 'The two signal layers need dielectric between them; 1 µm to 50 mm.',
      }),
      lenField('h2', 'H₂', 'Height above', 'Dielectric from the top of the trace (layer 2 on dual stripline) to the upper plane.', {
        solvable: true,
        visible: (_x: unknown, s: TzState) => T(s, 'osl', 'dsl'),
        limitNote: 'The dielectric needs a thickness; 1 µm to 50 mm.',
      }),
      { kind: 'number', key: 't', symbol: 'T', label: 'Copper thickness', units: U_THICK, unitKey: 'tUnit', min: 0, max: 0.5e-3, limitNote: 'Copper is 0 (an ideal flat strip) or thicker; above 0.5 mm it is a bar, not a printed trace.', help: '35 µm = 1 oz, 17.5 µm = ½ oz. Plated outer copper is often 45–50 µm finished. 0 gives the zero-thickness result (no conductor loss then).' },
      { kind: 'number', key: 'c', symbol: 'C', label: 'Mask thickness', units: U_THICK, unitKey: 'cUnit', min: 0, max: 0.2e-3, visible: (_x, s) => T(s as TzState, 'mask'), limitNote: 'A mask is 0 (none) or thicker; liquid photo-imageable mask is about 10–30 µm.', help: 'Solder mask over the trace and the laminate beside it.' },
      { kind: 'number', key: 'em', symbol: 'ε_m', label: 'Mask permittivity', min: 1, max: 10, visible: (_x, s) => T(s as TzState, 'mask'), limitNote: 'No dielectric has a permittivity below vacuum (1); solder masks are about 3–4.5.', help: 'Typical LPI solder mask: 3.3–4.0.' },
      lenField('hc', 'H_c', 'Cover above trace', 'Dielectric over the top of the trace (prepreg or coverlay); the cover also fills the space beside the trace.', {
        min: 0,
        visible: (_x: unknown, s: TzState) => T(s, 'emb'),
        limitNote: 'The cover is 0 (level with the trace top) or thicker, up to 50 mm.',
      }),
      { kind: 'number', key: 'ec', symbol: 'ε_c', label: 'Cover permittivity', min: 1, max: 100, visible: (_x, s) => T(s as TzState, 'emb'), limitNote: 'No dielectric has a permittivity below vacuum (1).', help: 'Permittivity of the cover layer; often the same prepreg as the substrate.' },
    ],
  },
  {
    kind: 'section',
    title: 'Material',
    fields: [
      {
        kind: 'select',
        key: 'laminate',
        label: 'Laminate preset',
        options: ['Custom', ...Object.keys(LAMINATES)],
        apply: (v: string, s) => {
          const m = LAMINATES[v];
          if (!m) return;
          s.er = m.er;
          if (m.tanD != null) s.tanD = m.tanD;
          // a preset sets εr: it cannot also be the unknown, and an old measurement no longer applies
          if (s.solveFor === 'er') s.solveFor = 'z0';
          s.erFrom = 'z0';
        },
        help: 'Typical design Dk and loss tangent at about 1–10 GHz. Use your fabricator’s stack-up value: FR-4 ranges about 3.6–4.6 with resin content and frequency.',
      },
      { kind: 'number', key: 'er', symbol: 'ε_r', label: 'Permittivity', solvable: true, min: ER[0], max: ER[1], limitNote: 'No dielectric has a permittivity below vacuum (1); 100 covers ceramics.', help: 'Relative permittivity (Dk) of the substrate; on stripline types, of all the dielectric between the planes.' },
      {
        kind: 'select',
        key: 'erFrom',
        label: 'Fit εr to',
        visible: (_x, s) => s.solveFor === 'er',
        options: [
          { value: 'z0', label: 'Target impedance' },
          { value: 'delay', label: 'Measured delay' },
          { value: 'eps', label: 'Measured εeff' },
        ],
        apply: (v: string, s) => {
          // start the measurement at what the present line gives, so the fit returns the present εr
          if (v === 'z0') return;
          try {
            const st = s as TzState;
            const r = analyse(geomOf(st));
            const eps = waveEps(st, r);
            if (v === 'delay') st.tpdMeas = Math.min(34e-9, Math.max(3.34e-9, +(Math.sqrt(eps) / C0).toPrecision(4)));
            else st.epsMeas = Math.min(100, Math.max(1, +eps.toPrecision(4)));
          } catch {
            /* keep the old value */
          }
        },
        help: 'What εr is solved from: the target impedance, a measured delay per length (TDR, VNA phase) or a measured effective permittivity. The geometry is taken as exact.',
      },
      { kind: 'number', key: 'tpdMeas', symbol: 't_pd', label: 'Measured delay', units: U_DELAY, unitKey: 'tpdUnit', unitFamily: 'none', min: 3.3e-9, max: 34e-9, visible: (_x, s) => s.solveFor === 'er' && s.erFrom === 'delay', limitNote: 'Nothing travels faster than light (3.336 ns/m, 3.336 ps/mm); 34 ns/m is a line in εr ≈ 100.', help: 'Delay per unit length measured on this line at the frequency below.' },
      { kind: 'number', key: 'epsMeas', symbol: 'ε_eff,m', label: 'Measured εeff', min: 1, max: 100, visible: (_x, s) => s.solveFor === 'er' && s.erFrom === 'eps', limitNote: 'An effective permittivity lies between 1 (air) and the highest εr this page accepts (100).', help: 'Effective permittivity measured on this line at the frequency below, e.g. (c·t_pd)².' },
      { kind: 'number', key: 'tanD', symbol: 'tan δ', label: 'Loss tangent', min: 0, max: 1, limitNote: 'A loss tangent is 0 (lossless) or more; even lossy FR-4 is about 0.02.', help: 'Dissipation factor of the substrate, for the dielectric loss.' },
    ],
  },
  {
    kind: 'section',
    title: 'Operating point',
    fields: [
      { kind: 'number', key: 'f', symbol: 'f', label: 'Frequency', units: U_FREQ, unitKey: 'fUnit', min: 1, max: 1e12, limitNote: 'Wavelength and loss need a frequency above 0 Hz; 1 THz is far beyond any PCB line.', help: 'Sets the wavelength, the loss and the dispersion of bare microstrip, and is checked against the surface-wave and parallel-plate mode limits.' },
      { kind: 'number', key: 'len', symbol: 'ℓ', label: 'Line length', units: U_LEN, unitKey: 'lenUnit', min: 1e-6, max: 100, limitNote: 'A line needs a length; 1 µm to 100 m.', help: 'For the delay, electrical length and insertion loss of the whole line.' },
    ],
  },
  {
    kind: 'section',
    title: 'Conductor',
    collapsed: true,
    fields: [
      { kind: 'number', key: 'sigma', symbol: 'σ', label: 'Conductivity', units: U_COND, unitKey: 'sigmaUnit', min: 1e3, max: 1e9, limitNote: 'Metals lie between about 1 MS/m and 63 MS/m (silver); 1 kS/m to 1 GS/m accepts anything resistive.', help: 'Annealed copper 58 MS/m; electrodeposited copper about 50–58 MS/m.' },
      { kind: 'number', key: 'rough', symbol: 'Δ', label: 'RMS roughness', units: U_ROUGH, unitKey: 'roughUnit', min: 0, max: 50e-6, limitNote: 'Roughness is 0 (smooth) or more; standard foils are 0.3–3 µm RMS.', help: 'RMS surface roughness of the copper. Raises conductor loss once it is comparable with the skin depth.' },
    ],
  },
];

// ─── helpers ──────────────────────────────────────────────────────────────────

const fLen = (m: number) => si(m, 'm', 4);
const mil = (m: number) => `${(m / 25.4e-6).toPrecision(4)} mil`;
const ohm = (z: number) => si(z, 'Ω', 4);
const pct = (x: number, d = 1) => `${(x * 100).toFixed(d)} %`;
const item = (key: string, label: string, value: number | null, unit: string, display: string, extra: Partial<ResultItem> = {}): ResultItem => ({ key, label, value, unit, display, ...extra });

export const geomOf = (s: TzState): Geom => ({ type: s.lineType, w: s.w, w2: s.w2, t: s.t, er: s.er, h: s.h, h1: s.h1, h2: s.h2, d: s.d, c: s.c, em: s.em, hc: s.hc, ec: s.ec, g: s.g });

/** εeff that sets the delay at f: Kirschning–Jansen for bare microstrip, the static value for every other type. */
export function waveEps(s: TzState, r: LineResult): number {
  if (s.lineType !== 'ms') return r.epsEff;
  return kjEps(s.f, s.w / s.h, s.h, s.er, r.epsEff);
}

const WHY: Record<LineType, string> = {
  ms: 'A microstrip’s impedance is set by the width-to-height ratio W/H and by how much of its field runs in the substrate rather than the air above:',
  mask: 'A microstrip’s impedance is set by W/H and by how much of its field runs in the substrate; solder mask replaces some of the air above and lowers Z₀ a little:',
  emb: 'An embedded microstrip’s impedance is set by W/H and by how much of its field runs in the substrate and the cover rather than air:',
  sl: 'A stripline’s impedance is set by the trace width against the plane spacing; its field runs entirely in the dielectric:',
  osl: 'An off-centre stripline’s impedance is set by the trace width against both heights; the nearer plane dominates:',
  dsl: 'Each trace of a dual stripline is an off-centre stripline between the two planes; the other signal layer counts as plain dielectric:',
  cpwg: 'A grounded coplanar line’s impedance is set by the trace width against the gaps to the ground pours and by the height to the plane below:',
};
const EQ: Record<LineType, string> = {
  ms: 'Z₀ = Z₀,air(W/H) / √ε_eff',
  mask: 'Z₀ = Z₀,bare · √(ε_eff,bare / ε_eff)',
  emb: 'Z₀ = Z₀,bare · √(ε_eff,bare / ε_eff)',
  sl: 'Z₀ = (η₀ / 4√ε_r) · K(k)/K(k′),  k = sech(πW/2b)',
  osl: 'Z₀ = Z₀,air(W, H₁, H₂, T) / √ε_r',
  dsl: 'Z₀ = Z₀,air(W, H_below, H_above, T) / √ε_r',
  cpwg: 'Z₀ = η₀ / √(C·C_air),  k = W / (W + 2G)',
};
const explain = (t: LineType): ErrorDetailItem[] => [WHY[t], { eq: EQ[t] }];

const NAME: Record<string, string> = {
  z0: 'Impedance',
  z02: 'Impedance of layer 2',
  w: 'Trace width',
  w2: 'Width of layer 2',
  g: 'Gap to the ground pour',
  h: 'Dielectric height',
  h1: 'Height below',
  h2: 'Height above',
  d: 'Gap between layers',
  t: 'Copper thickness',
  c: 'Mask thickness',
  em: 'Mask permittivity',
  hc: 'Cover above the trace',
  ec: 'Cover permittivity',
  er: 'Permittivity',
  tanD: 'Loss tangent',
  tpdMeas: 'Measured delay',
  epsMeas: 'Measured εeff',
  f: 'Frequency',
  len: 'Line length',
  sigma: 'Conductivity',
  rough: 'RMS roughness',
};

/** Keys each type reads (besides the common ones). */
function usedKeys(s: TzState): string[] {
  const k = ['w', 't', 'er', 'tanD', 'f', 'len', 'sigma', 'rough', 'z0'];
  if (T(s, 'ms', 'mask', 'emb', 'sl', 'cpwg')) k.push('h');
  if (T(s, 'osl', 'dsl')) k.push('h1', 'h2');
  if (dual(s)) k.push('d', 'w2', 'z02');
  if (T(s, 'mask')) k.push('c', 'em');
  if (T(s, 'emb')) k.push('hc', 'ec');
  if (T(s, 'cpwg')) k.push('g');
  if (s.solveFor === 'er' && s.erFrom === 'delay') k.push('tpdMeas');
  if (s.solveFor === 'er' && s.erFrom === 'eps') k.push('epsMeas');
  return k;
}

function validate(s: TzState): void {
  if (!LINE_TYPES.includes(s.lineType)) throw new InputError('The line type is not one this page knows.', ['Choose one of the line types in the list: bare microstrip, under solder mask, embedded, centred, off-centre or dual stripline, or grounded coplanar waveguide.']);
  const zeroOk = new Set(['t', 'c', 'hc', 'tanD', 'rough']);
  const permit = new Set(['er', 'em', 'ec']);
  const solvedNow = new Set<string>([s.solveFor]);
  if (z0Computed(s)) solvedNow.add('z0');
  if (dual(s) && z02Computed(s)) solvedNow.add('z02');
  if (s.solveFor === 'w') solvedNow.add('w2');
  for (const k of usedKeys(s)) {
    if (solvedNow.has(k)) continue;
    const v = (s as unknown as Record<string, number>)[k];
    if (typeof v !== 'number' || !Number.isFinite(v)) throw new InputError(`${NAME[k]} is not a number.`, [`${NAME[k]} needs a finite number, such as 0.2m (0.2 mm), 35u or 4.2.`, 'Engineering notation and unit suffixes are accepted (10 mil, 1.6 mm, 2.4G).']);
    if (permit.has(k)) {
      if (v < 1) throw new InputError(`${NAME[k]} (${+v.toPrecision(4)}) cannot be less than 1.`, [...explain(s.lineType), 'Vacuum and air have a relative permittivity of exactly 1; every real dielectric is higher (FR-4 about 4, solder mask about 3.5).', `Enter the ${NAME[k].toLowerCase()} from the material data sheet.`]);
    } else if (zeroOk.has(k) ? v < 0 : !(v > 0)) {
      throw new InputError(`${NAME[k]} must be ${zeroOk.has(k) ? '0 or more' : 'more than 0'}.`, [...explain(s.lineType), `A negative or zero ${NAME[k].toLowerCase()} has no physical meaning here. Enter a ${zeroOk.has(k) ? 'value of 0 or more' : 'positive value'}.`]);
    }
  }
}

/** Refusal when the copper is too thick for the stripline model (T/(2H_near + T) above 0.45). */
function copperCheck(s: TzState, g: Geom): CalcReport | null {
  if (!isStripline(g.type)) return null;
  for (const layer of dual(s) ? ([1, 2] as const) : ([1] as const)) {
    const r = copperRatio(g, layer);
    if (r <= CU_REFUSE) continue;
    const sd = striplineSides(g, layer);
    const hn = Math.min(sd.below, sd.above);
    const hMin = (g.t * (1 - CU_REFUSE)) / (2 * CU_REFUSE);
    const tMax = (2 * hn * CU_REFUSE) / (1 - CU_REFUSE);
    const where = dual(s) ? ` on layer ${layer}` : '';
    return failReport(ID, `The copper (${fLen(g.t)}) is too thick for the dielectric beside it${where} (${fLen(hn)}): this stripline model needs at least ${fLen(hMin)} of dielectric to the nearer plane, or copper of at most ${fLen(tMax)}.`, [
      ...explain(g.type),
      `The thickness correction treats the copper as a thin addition to a flat strip. It is checked against field solutions only while the copper is at most ${CU_REFUSE} of the spacing of a centred line at the nearer height, T/(2H + T) ≤ ${CU_REFUSE}; here it is ${r.toFixed(2)}.`,
      { eq: `T / (2H_near + T) = ${r.toFixed(3)} > ${CU_REFUSE}` },
      `To fix it, make the nearer dielectric at least ${fLen(hMin)} or use copper of at most ${fLen(tMax)}. Copper this thick against so little dielectric is also hard to laminate; check the stack-up with the fabricator.`,
    ], { solveFor: s.solveFor });
  }
  return null;
}

function copperWidthCheck(s: TzState, g: Geom): CalcReport | null {
  const widths = dual(s) ? [g.w, g.w2] : [g.w];
  for (const w of widths) {
    if (g.t > 3 * w)
      return failReport(ID, `The copper (${fLen(g.t)}) is more than three times as thick as the trace is wide (${fLen(w)}).`, [
        ...explain(g.type),
        'The models on this page treat the trace as a flat strip with a thickness correction. A conductor much taller than it is wide is a wall, and its side faces carry most of the field; no closed-form strip model covers that.',
        `To fix it, use a trace at least ${fLen(g.t / 3)} wide or thinner copper; a field solver handles tall conductors.`,
      ], { solveFor: s.solveFor });
  }
  return null;
}

// ─── compute ──────────────────────────────────────────────────────────────────

export function compute(st: TzState): CalcReport {
  try {
    return run(st);
  } catch (err) {
    return errorReport(ID, err);
  }
}

interface SolveSpec {
  key: 'w' | 'w2' | 'h' | 'h1' | 'h2' | 'er' | 'g';
  layer: 1 | 2;
  target: number;
  lo: number;
  hi: number;
  /** lower bound set by a copper limit rather than the field range */
  limitedBy?: 'cu-strip' | 'cu-width';
}

const SOLVE_WORD: Record<string, string> = { w: 'trace width', w2: 'layer-2 width', h: 'dielectric height', h1: 'height below', h2: 'height above', er: 'permittivity', g: 'gap' };

function solveOne(s: TzState, sp: SolveSpec): { ok: true; note?: string } | { ok: false; report: CalcReport } {
  const zAt = (x: number) => analyse(geomOf({ ...s, [sp.key]: x }), sp.layer).z0;
  const inv = invert(zAt, sp.target, { lo: sp.lo, hi: sp.hi, log: sp.key !== 'er', samples: 160 });
  if (inv.ok) {
    const cur = (s as unknown as Record<string, number>)[sp.key];
    // several roots should not happen with these monotonic models; if one does, keep the root nearest the present value and say so
    const dist = (x: number) => (sp.key === 'er' ? Math.abs(x - cur) : Math.abs(Math.log(x / cur)));
    const roots = inv.roots.filter((x, i, a) => i === 0 || Math.abs(x / a[i - 1] - 1) > 1e-6);
    const pick = Number.isFinite(cur) && cur > 0 ? roots.reduce((a, b) => (dist(b) < dist(a) ? b : a)) : roots[0];
    (s as unknown as Record<string, number>)[sp.key] = pick;
    if (roots.length > 1)
      return { ok: true, note: `Several values of the ${SOLVE_WORD[sp.key]} give ${ohm(sp.target)} here (${roots.map((x) => (sp.key === 'er' ? x.toPrecision(4) : fLen(x))).join(', ')}); the one nearest the present value is shown. Treat the result with care.` };
    return { ok: true };
  }
  const zLo = zAt(sp.lo);
  const zHi = zAt(sp.hi);
  const zMin = Math.min(zLo, zHi);
  const zMax = Math.max(zLo, zHi);
  const high = sp.target > zMax;
  const word = SOLVE_WORD[sp.key];
  const fmt = (x: number) => (sp.key === 'er' ? (+x.toPrecision(4)).toString() : fLen(x));
  const tgt = dual(s) ? `target impedance of layer ${sp.layer}` : 'target impedance';
  const atEnd = high === zHi > zLo ? sp.hi : sp.lo;
  // the copper limit, not the range, stops the solve (only when a smaller value would have reached the target)
  let zFloor = NaN;
  try {
    zFloor = analyse(geomOf({ ...s, [sp.key]: LEN[0], t: sp.limitedBy === 'cu-strip' ? 0 : s.t }), sp.layer).z0;
  } catch {
    /* no value */
  }
  const reachBelow = Number.isFinite(zFloor) && (high ? zFloor >= sp.target : zFloor <= sp.target);
  if (sp.limitedBy && atEnd === sp.lo && reachBelow) {
    const cu = sp.limitedBy === 'cu-width';
    return {
      ok: false,
      report: failReport(ID, cu ? `The ${tgt} (${ohm(sp.target)}) needs a trace narrower than a third of the copper thickness (${fLen(s.t / 3)}), which this page does not model.` : `The ${tgt} (${ohm(sp.target)}) needs less dielectric than the copper limit allows: the ${word} cannot go below ${fLen(sp.lo)} with ${fLen(s.t)} copper.`, [
        ...explain(s.lineType),
        cu ? 'A trace narrower than a third of its own thickness is a wall rather than a strip, and no strip model covers it.' : `The stripline thickness correction is checked only while T/(2H_near + T) ≤ ${CU_REFUSE}, so the height is not searched below ${fLen(sp.lo)}. There Z₀ is ${ohm(zAt(sp.lo))}.`,
        cu ? `To fix it, use thinner copper, a ${high ? 'lower' : 'higher'} target, or change the stack-up.` : `To fix it, use thinner copper, a ${high ? 'lower' : 'higher'} target impedance, or a ${high ? 'narrower' : 'wider'} trace.`,
      ], { solveFor: s.solveFor }),
    };
  }
  const how: Record<string, string> = {
    w: high ? 'a thicker dielectric' : 'a thinner dielectric or a higher permittivity',
    w2: high ? 'a thicker dielectric' : 'a thinner dielectric or a higher permittivity',
    h: high ? 'a narrower trace or a lower permittivity' : 'a wider trace or a higher permittivity',
    h1: high ? 'a narrower trace' : 'a wider trace',
    h2: high ? 'a narrower trace' : 'a wider trace',
    er: high ? 'a narrower trace or a thicker dielectric' : 'a wider trace or a thinner dielectric',
    g: high ? 'a narrower trace or a thicker dielectric' : 'a wider trace or a thinner dielectric',
  };
  const plane = sp.key === 'h2' && s.lineType === 'dsl' && sp.layer === 2;
  return {
    ok: false,
    report: failReport(ID, `The ${tgt} (${ohm(sp.target)}) is ${high ? 'above' : 'below'} what any ${word} gives here (${ohm(high ? zMax : zMin)} at ${fmt(atEnd)}).`, [
      ...explain(s.lineType),
      `With everything else fixed, the ${word} moves Z₀ only between ${ohm(zMin)} and ${ohm(zMax)} over the range this page accepts (${fmt(sp.lo)} to ${fmt(sp.hi)}).${sp.key === 'g' ? ' A wide gap turns the line into a microstrip, which sets the upper limit.' : ''}${plane || sp.key === 'h1' || sp.key === 'h2' ? ' The nearer plane sets most of the impedance, so the far height has little effect once it is a few times the near one.' : ''}`,
      `To fix it, change the target or use ${how[sp.key]}.`,
    ], { solveFor: s.solveFor }),
  };
}

function solveMeasured(s: TzState): CalcReport | null {
  const byDelay = s.erFrom === 'delay';
  if (byDelay && s.tpdMeas < 1 / C0)
    return failReport(ID, `The measured delay (${(s.tpdMeas * 1e9).toPrecision(4)} ps/mm) is shorter than light needs in vacuum (3.336 ps/mm).`, [
      'A wave on any line travels at c/√εeff, and εeff is at least 1 (air), so the delay per length is never below 1/c = 3.336 ns/m = 3.336 ps/mm = 84.7 ps/in.',
      { eq: 't_pd = √ε_eff / c ≥ 1/c' },
      'A shorter measured delay means the line length or the time reference is off. Check the length used to divide the measured time, and the de-embedding of connectors and probes.',
    ], { solveFor: 'er' });
  const target = byDelay ? s.tpdMeas : s.epsMeas;
  const of = (er: number) => {
    const st = { ...s, er };
    const e = waveEps(st, analyse(geomOf(st)));
    return byDelay ? Math.sqrt(e) / C0 : e;
  };
  const inv = invert(of, target, { lo: ER[0], hi: ER[1], log: false, samples: 80 });
  if (inv.ok) {
    s.er = inv.roots[0];
    return null;
  }
  const vLo = of(ER[0]);
  const vHi = of(ER[1]);
  const show = (v: number) => (byDelay ? `${(v * 1e9).toPrecision(4)} ps/mm` : v.toPrecision(4));
  const what = byDelay ? 'measured delay' : 'measured εeff';
  const high = target > vHi;
  return failReport(ID, `The ${what} (${show(target)}) is ${high ? 'above' : 'below'} what this line gives for any permittivity from 1 to 100 (${show(vLo)} to ${show(vHi)}).`, [
    ...explain(s.lineType),
    `The fit keeps the geometry as entered and varies εr from 1 to 100. On this line that moves ${byDelay ? 'the delay' : 'εeff'} only between ${show(vLo)} and ${show(vHi)}${isMicrostrip(s.lineType) || s.lineType === 'cpwg' ? ', because part of the field always runs in the air above (and in the cover, whose permittivity is fixed)' : ''}.`,
    high ? 'To fix it, check the measurement (the length used, the de-embedding) and the line type: a stripline-like delay on an outer-layer trace is a sign the wrong structure is chosen.' : 'To fix it, check the measurement and the line type; a cover or mask with a high permittivity also raises the lowest value reachable.',
  ], { solveFor: 'er' });
}

function run(st: TzState): CalcReport {
  const s: TzState = { ...st };
  validate(s);
  const solve = s.solveFor;
  const solveWarn: string[] = [];
  if (!SOLVES[s.lineType].includes(solve)) {
    if (solve === 'g')
      return failReport(ID, 'The gap can only be solved on grounded coplanar waveguide.', ['The gap G is the distance from the trace to a coplanar ground pour, which only the grounded coplanar line has.', 'To fix it, choose the grounded coplanar line type, or solve for the trace width or the height instead.'], { solveFor: solve });
    // The mode-switch harness tries every solve option on every type; these refusals are its low "roundtrip-error"
    // flags and are correct (the form hides the fields that do not exist on the type).
    return failReport(ID, `The ${SOLVE_WORD[solve] ?? solve} does not exist on ${TYPE_PHRASE[s.lineType]}.`, [
      `Solve options on this line type: ${SOLVES[s.lineType].map((k) => SOLVE_WORD[k] ?? 'impedance').join(', ')}.`,
      'To fix it, choose one of those, or a line type that has this dimension.',
    ], { solveFor: solve });
  }

  // limits that do not depend on the unknown
  const g0 = geomOf(s);
  if (solve !== 'w') {
    const r = copperWidthCheck(s, g0);
    if (r) return r;
  }
  if (!(isStripline(s.lineType) && (solve === 'h' || solve === 'h1' || solve === 'h2'))) {
    const r = copperCheck(s, g0);
    if (r) return r;
  }

  // ── solve
  if (solve === 'er' && s.erFrom !== 'z0') {
    const r = solveMeasured(s);
    if (r) return r;
  } else if (solve !== 'z0') {
    const specs: SolveSpec[] = [];
    const hMinCu = isStripline(s.lineType) && s.t > 0 ? Math.max(LEN[0], ((s.t * (1 - CU_REFUSE)) / (2 * CU_REFUSE)) * (1 + 1e-9)) : LEN[0];
    if (solve === 'w') {
      const lo = Math.max(LEN[0], (s.t / 3) * (1 + 1e-9));
      specs.push({ key: 'w', layer: 1, target: s.z0, lo, hi: LEN[1], limitedBy: lo > LEN[0] ? 'cu-width' : undefined });
      if (dual(s)) specs.push({ key: 'w2', layer: 2, target: s.z02, lo, hi: LEN[1], limitedBy: lo > LEN[0] ? 'cu-width' : undefined });
    } else if (solve === 'er') specs.push({ key: 'er', layer: 1, target: s.z0, lo: ER[0], hi: ER[1] });
    else if (solve === 'g') specs.push({ key: 'g', layer: 1, target: s.z0, lo: LEN[0], hi: LEN[1] });
    else {
      // heights; on dual stripline H₂ belongs to layer 2
      const layer: 1 | 2 = dual(s) && solve === 'h2' ? 2 : 1;
      let lo = LEN[0];
      if (isStripline(s.lineType)) {
        // T/(2H_near + T) ≤ 0.45 on every layer while this height varies
        if (solve === 'h') lo = hMinCu;
        else {
          // the sides that do not move must already meet the copper limit
          const r = copperCheck(s, { ...g0, [solve]: LEN[1] });
          if (r) return r;
          lo = hMinCu;
        }
      }
      specs.push({ key: solve as 'h' | 'h1' | 'h2', layer, target: layer === 2 ? s.z02 : s.z0, lo, hi: LEN[1], limitedBy: lo > LEN[0] ? 'cu-strip' : undefined });
    }
    for (const sp of specs) {
      const r = solveOne(s, sp);
      if (!r.ok) return r.report;
      if (r.note) solveWarn.push(r.note);
    }
    if (isStripline(s.lineType)) {
      const r = copperCheck(s, geomOf(s));
      if (r) return r;
    }
    if (solve === 'w') {
      const r = copperWidthCheck(s, geomOf(s));
      if (r) return r;
    }
  }

  const g = geomOf(s);
  const r1 = analyse(g, 1);
  const r2 = dual(s) ? analyse(g, 2) : null;
  for (const [r, key] of [[r1, 'z0'], [r2, 'z02']] as const) {
    if (!r) continue;
    if (r.z0 < Z_LIM[0] * (1 - 1e-9) || r.z0 > Z_LIM[1] * (1 + 1e-9))
      return failReport(ID, `The ${key === 'z02' ? 'layer-2 ' : ''}impedance of this geometry (${ohm(r.z0)}) is outside the 1–500 Ω this page covers.`, [
        ...explain(s.lineType),
        `With these dimensions the line comes out at ${ohm(r.z0)}. Printed lines are practical between roughly 10 and 200 Ω; the page accepts 1–500 Ω.`,
        r.z0 > Z_LIM[1] ? 'To fix it, use a wider trace or a thinner dielectric.' : 'To fix it, use a narrower trace or a thicker dielectric.',
      ], { solveFor: s.solveFor, status: 'OUT OF RANGE' });
  }
  return report(s, g, r1, r2, solveWarn);
}

// ─── report ───────────────────────────────────────────────────────────────────

const ACCURACY: Record<LineType, string> = {
  ms: 'Hammerstad–Jensen, about ±0.2 % (static)',
  mask: 'reads up to ~2 % high (earlier field check, see theory)',
  emb: 'reads up to ~3 % high (earlier field check, see theory)',
  sl: 'Cohn exact at T = 0; −1.4…0 % with copper (2-D field check)',
  osl: 'W ≥ H_near: −1.4…+0.1 %; narrower −2…+2.8 % (2-D field check)',
  dsl: 'each layer as an off-centre stripline; same band',
  cpwg: 'reads +0.1…+2.4 % high for G ≤ H (earlier 2-D field check)',
};

function report(s: TzState, g: Geom, r: LineResult, r2: LineResult | null, solveWarn: string[] = []): CalcReport {
  const type = s.lineType;
  const solve = s.solveFor;
  const strip = isStripline(type);
  const epsW = waveEps(s, r);
  const vp = C0 / Math.sqrt(epsW);
  const tpd = 1 / vp;
  const lambda0 = C0 / s.f;
  const lambdaG = vp / s.f;
  const warnings: string[] = [...solveWarn];
  const notes: string[] = [];
  const results: ResultItem[] = [];
  const hRef = strip ? Math.min(...[striplineSides(g, 1).below, striplineSides(g, 1).above]) : s.h;

  // ── solved items first
  const lenItem = (k: 'w' | 'w2' | 'h' | 'h1' | 'h2' | 'g', label: string, sym: string) => item(k, label, s[k], 'm', fLen(s[k]), { symbol: sym, solved: true, primary: true, note: mil(s[k]) });
  if (solve === 'w') {
    results.push(lenItem('w', dual(s) ? 'Trace width, layer 1' : 'Trace width', dual(s) ? 'W₁' : 'W'));
    if (dual(s)) results.push(lenItem('w2', 'Trace width, layer 2', 'W₂'));
  }
  if (solve === 'h') results.push(lenItem('h', 'Dielectric height', 'H'));
  if (solve === 'h1') results.push(lenItem('h1', 'Height below', 'H₁'));
  if (solve === 'h2') results.push(lenItem('h2', 'Height above', 'H₂'));
  if (solve === 'g') results.push(lenItem('g', 'Gap to ground pour', 'G'));
  if (solve === 'er') results.push(item('er', 'Permittivity', s.er, '', s.er.toPrecision(4), { symbol: 'ε_r', solved: true, primary: true, note: s.erFrom === 'z0' ? 'for the target Z₀' : `from the ${s.erFrom === 'delay' ? 'measured delay' : 'measured εeff'}` }));

  const z1Solved = z0Computed(s);
  results.push(item('z0', dual(s) ? 'Impedance, layer 1' : 'Characteristic impedance', r.z0, 'Ω', ohm(r.z0), { symbol: dual(s) ? 'Z₀₁' : 'Z₀', solved: z1Solved, primary: true, note: z1Solved ? ACCURACY[type] : `target · ${ACCURACY[type]}` }));
  if (r2) {
    const z2Solved = z02Computed(s);
    results.push(item('z02', 'Impedance, layer 2', r2.z0, 'Ω', ohm(r2.z0), { symbol: 'Z₀₂', solved: z2Solved, primary: true, note: z2Solved ? 'computed' : 'target' }));
  }
  if (!dual(s)) results.push(item('epsEff', 'Effective permittivity', r.epsEff, '', r.epsEff.toFixed(4), { symbol: 'ε_eff', primary: true, note: strip ? 'pure TEM: εeff = εr' : type === 'ms' ? `static · ${epsW.toFixed(4)} at ${si(s.f, 'Hz', 3)}` : 'static (quasi-TEM)' }));
  results.push(item('tpd', 'Propagation delay', tpd, 's/m', `${(tpd * 1e9).toPrecision(4)} ps/mm`, { symbol: 't_pd', primary: true, note: `${(tpd * 0.0254 * 1e12).toPrecision(4)} ps/in${type === 'ms' ? ` · at ${si(s.f, 'Hz', 3)}` : ''}` }));

  // ── wave
  const gW = `Wave at ${si(s.f, 'Hz', 3)}`;
  if (dual(s)) results.push(item('epsEff', 'Effective permittivity', r.epsEff, '', r.epsEff.toFixed(4), { symbol: 'ε_eff', group: gW, note: 'pure TEM: εeff = εr' }));
  if (type === 'ms') {
    results.push(item('epsF', 'εeff at f (dispersion)', epsW, '', epsW.toFixed(4), { symbol: 'ε_eff(f)', group: gW, note: `+${pct(epsW / r.epsEff - 1, 2)} over static (Kirschning–Jansen)` }));
  }
  results.push(item('vp', 'Phase velocity', vp, 'm/s', `${si(vp, 'm/s', 4)}`, { symbol: 'v_p', group: gW, note: `${pct(vp / C0)} of c` }));
  results.push(item('lambdaG', 'Guided wavelength', lambdaG, 'm', fLen(lambdaG), { symbol: 'λ_g', group: gW, note: `λ/4 = ${fLen(lambdaG / 4)}` }));
  results.push(item('lambda0', 'Free-space wavelength', lambda0, 'm', fLen(lambda0), { symbol: 'λ₀', group: gW }));
  if (!strip && s.er > 1) results.push(item('q', 'Filling factor', (r.epsEff - 1) / (s.er - 1), '', ((r.epsEff - 1) / (s.er - 1)).toFixed(4), { symbol: 'q', group: gW, note: '(εeff − 1)/(εr − 1), static' }));

  // ── per unit length and loss
  const gU = 'Per unit length';
  const lPer = (r.z0 * Math.sqrt(r.epsEff)) / C0;
  const cPer = Math.sqrt(r.epsEff) / (C0 * r.z0);
  results.push(item('lPer', 'Inductance', lPer, 'H/m', `${si(lPer * 1e-3, 'H', 4)}/mm`, { symbol: "L'", group: gU }));
  results.push(item('cPer', 'Capacitance', cPer, 'F/m', `${si(cPer * 1e-3, 'F', 4)}/mm`, { symbol: "C'", group: gU }));
  // substrate filling factor; bare microstrip uses εeff(f), so loss and delay agree
  const qSub = s.er > 1 ? (strip ? 1 : Math.min(1, Math.max(0, ((type === 'ms' ? epsW : (r.bareEps ?? r.epsEff)) - 1) / (s.er - 1)))) : 1;
  const aD = alphaDielectric(s.f, s.er, qSub, epsW, s.tanD) * NP_DB;
  const aCnp = alphaConductor(g, r.z0, s.f, s.sigma, s.rough, 1);
  const aC = aCnp == null ? null : aCnp * NP_DB;
  results.push(item('alphaD', 'Dielectric loss', aD, 'dB/m', `${(aD / 1000).toPrecision(3)} dB/mm`, { symbol: 'α_d', group: gU, note: `${(aD * 0.0254).toPrecision(3)} dB/in${type === 'mask' || type === 'emb' ? ' · substrate only' : ''}` }));
  results.push(item('alphaC', 'Conductor loss', aC, 'dB/m', aC == null ? 'not defined (T = 0)' : `${(aC / 1000).toPrecision(3)} dB/mm`, { symbol: 'α_c', group: gU, note: aC == null ? 'enter the copper thickness' : `${(aC * 0.0254).toPrecision(3)} dB/in · Wheeler’s rule` }));

  // ── line of length ℓ
  const gL = `Line of ${fLen(s.len)}`;
  results.push(item('delay', 'Delay', tpd * s.len, 's', si(tpd * s.len, 's', 4), { symbol: 't_d', group: gL }));
  const theta = (360 * s.len) / lambdaG;
  results.push(item('theta', 'Electrical length', theta, '°', `${theta.toPrecision(4)}°`, { symbol: 'θ', group: gL, note: `${(s.len / lambdaG).toPrecision(3)} λ` }));
  const il = (aD + (aC ?? 0)) * s.len;
  results.push(item('il', 'Insertion loss', il, 'dB', `${il.toPrecision(3)} dB`, { symbol: 'IL', group: gL, note: aC == null ? 'dielectric only' : 'conductor + dielectric' }));

  // ── conductor
  const dSkin = skinDepth(s.f, s.sigma);
  const gC = 'Conductor';
  results.push(item('skin', 'Skin depth', dSkin, 'm', fLen(dSkin), { symbol: 'δ', group: gC, note: s.t > 0 ? `T = ${(s.t / dSkin).toPrecision(3)} δ` : '' }));
  results.push(item('rs', 'Surface resistance', 1 / (s.sigma * dSkin), 'Ω', si(1 / (s.sigma * dSkin), 'Ω', 4), { symbol: 'R_s', group: gC, note: 'per square' }));
  results.push(item('kRough', 'Roughness factor', roughness(s.rough, dSkin), '', roughness(s.rough, dSkin).toFixed(3), { symbol: 'K_r', group: gC, note: 'Hammerstad' }));

  // ── cover
  if ((type === 'mask' || type === 'emb') && r.bareZ0 != null) {
    const gM = type === 'mask' ? 'Effect of the mask' : 'Effect of the cover';
    results.push(item('z0Bare', 'Z₀ without it', r.bareZ0, 'Ω', ohm(r.bareZ0), { symbol: 'Z₀,bare', group: gM }));
    results.push(item('dz', 'Change in Z₀', r.z0 - r.bareZ0, 'Ω', `${si(r.z0 - r.bareZ0, 'Ω', 3)} (${pct(r.z0 / r.bareZ0 - 1, 2)})`, { symbol: 'ΔZ₀', group: gM }));
    results.push(item('dq', 'Cover filling factor', r.dq ?? 0, '', (r.dq ?? 0).toFixed(4), { symbol: 'Δq', group: gM, note: 'share of the field moved from air into it' }));
  }

  // ── geometry
  const gG = 'Geometry';
  if (!strip) results.push(item('wh', 'Width / height', s.w / s.h, '', (s.w / s.h).toFixed(3), { symbol: 'W/H', group: gG }));
  if (strip) {
    const b = planeSpacing(g);
    results.push(item('b', 'Plane spacing', b, 'm', fLen(b), { symbol: 'b', group: gG, note: type === 'sl' ? '2H + T' : type === 'osl' ? 'H₁ + T + H₂' : 'H₁ + T + D + T + H₂' }));
    const sd = striplineSides(g, 1);
    results.push(item('wh', 'Width / near height', sd.w / Math.min(sd.below, sd.above), '', (sd.w / Math.min(sd.below, sd.above)).toFixed(3), { symbol: 'W/H_near', group: gG }));
    if (type === 'osl') results.push(item('offset', 'Offset ratio', s.h2 / s.h1, '', (s.h2 / s.h1).toFixed(3), { symbol: 'H₂/H₁', group: gG }));
    results.push(item('cuRatio', 'Copper / spacing', copperRatio(g, 1), '', copperRatio(g, 1).toFixed(3), { symbol: 'T/(2H_n+T)', group: gG, tone: copperRatio(g, 1) > CU_WARN ? 'warn' : '', note: `refused above ${CU_REFUSE}` }));
    if (dual(s)) results.push(item('pitch', 'Layer pitch', s.d + s.t, 'm', fLen(s.d + s.t), { symbol: 'D + T', group: gG }));
    if (dual(s)) {
      results.push(item('far1', 'Layer 1 to the upper plane', s.d + s.t + s.h2, 'm', fLen(s.d + s.t + s.h2), { symbol: 'D+T+H₂', group: gG, note: `far/near ${((s.d + s.t + s.h2) / s.h1).toFixed(2)}` }));
      results.push(item('far2', 'Layer 2 to the lower plane', s.h1 + s.t + s.d, 'm', fLen(s.h1 + s.t + s.d), { symbol: 'H₁+T+D', group: gG, note: `far/near ${((s.h1 + s.t + s.d) / s.h2).toFixed(2)}` }));
    }
  }
  if (type === 'cpwg') results.push(item('span', 'Trace + both gaps', s.w + 2 * s.g, 'm', fLen(s.w + 2 * s.g), { symbol: 'W+2G', group: gG, note: 'opening in the pour' }));

  // ── stripline extras
  if (type === 'osl') {
    const b = planeSpacing(g);
    const hc = (b - s.t) / 2;
    const zc = analyse({ ...g, type: 'sl', h: hc }).z0;
    results.push(item('zCentred', 'Same trace centred', zc, 'Ω', ohm(zc), { symbol: 'Z₀,c', group: 'Off-centre', note: `H = ${fLen(hc)} each side, same b` }));
    const zImg = 2 / (1 / zCentred(s.w, s.t, s.h1) + 1 / zCentred(s.w, s.t, s.h2)) / Math.sqrt(s.er);
    results.push(item('zImage', 'Plain image estimate', zImg, 'Ω', ohm(zImg), { symbol: 'Z₀,img', group: 'Off-centre', note: 'mean of the two half-lines’ capacitance; reads high off-centre' }));
  }
  if (type === 'osl' || dual(s)) {
    // image estimate of the return current: each plane carries the share of the capacitance to it
    // each plane carries the share of the charge it would hold in the centred line of that half (image estimate)
    const share = (layer: 1 | 2) => {
      const sd = striplineSides(g, layer);
      const c1 = 1 / zCentred(sd.w, s.t, sd.below);
      const c2 = 1 / zCentred(sd.w, s.t, sd.above);
      return c1 / (c1 + c2);
    };
    const low = share(1);
    results.push(item('iLow', 'Return in lower plane', low, '', pct(low), { group: 'Return current (estimate)', note: dual(s) ? 'layer 1 · image estimate' : 'image estimate' }));
    results.push(item('iHigh', 'Return in upper plane', 1 - low, '', pct(1 - low), { group: 'Return current (estimate)' }));
    if (dual(s)) {
      const low2 = share(2);
      results.push(item('iLow2', 'Layer 2, lower plane', low2, '', pct(low2), { group: 'Return current (estimate)' }));
    }
  }

  // ── dual: parallel run of the two layers (broadside estimate)
  let kb: number | null = null;
  if (dual(s) && r2) {
    const gB = 'If the two layers run parallel';
    const wm = (s.w + s.w2) / 2;
    const hm = (s.h1 + s.h2) / 2;
    if (wm >= s.d / 3) {
      const cb = broadside(wm, s.t, hm, s.d);
      const ze = cb.zEven / Math.sqrt(s.er);
      const zo = cb.zOdd / Math.sqrt(s.er);
      kb = (ze - zo) / (ze + zo);
      results.push(item('kb', 'Broadside coupling', kb, '', pct(kb, 2), { symbol: 'k_b', group: gB, tone: kb > 0.05 ? 'warn' : '', note: 'estimate at mean W and H; reads up to ~15 % low near W = D/3' }));
      results.push(item('zOdd', 'Odd-mode impedance', zo, 'Ω', ohm(zo), { symbol: 'Z_odd', group: gB }));
      results.push(item('zEven', 'Even-mode impedance', ze, 'Ω', ohm(ze), { symbol: 'Z_even', group: gB }));
      results.push(item('zDiff', 'Differential impedance', 2 * zo, 'Ω', ohm(2 * zo), { symbol: 'Z_diff', group: gB }));
      if (kb > 0.05) warnings.push(`Where the two layers run parallel they couple strongly (k_b ≈ ${pct(kb)}): route them at right angles, or design the pair as a broadside-coupled pair on the differential impedance page.`);
    } else results.push(item('kb', 'Broadside coupling', null, '', 'not computed', { symbol: 'k_b', group: gB, note: 'traces narrower than D/3: the broadside formulas do not hold' }));
  }

  // ── limits
  const gX = 'Frequency limits';
  if (!strip) {
    const fte = fTE1(s.h, s.er);
    if (Number.isFinite(fte)) {
      results.push(item('fTE1', 'TE₁ surface-wave onset', fte, 'Hz', si(fte, 'Hz', 4), { symbol: 'f_TE1', group: gX, tone: s.f >= fte ? 'fail' : '', note: 'c / (4H√(εr − 1))' }));
      if (s.f >= fte) warnings.push(`${si(s.f, 'Hz', 3)} is above the TE₁ surface-wave onset of this substrate (${si(fte, 'Hz', 3)}): power leaks into substrate modes and the quasi-TEM results no longer apply. Use a thinner substrate.`);
    }
  }
  if (strip || type === 'cpwg') {
    const b = strip ? planeSpacing(g) : s.h;
    const fpp = fParallelPlate(b, s.er);
    results.push(item('fPP', 'Parallel-plate mode onset', fpp, 'Hz', si(fpp, 'Hz', 4), { symbol: 'f_PP', group: gX, tone: s.f >= fpp ? 'fail' : '', note: strip ? 'c / (2b√εr), planes b apart' : 'between pour and plane' }));
    if (s.f >= fpp) warnings.push(`${si(s.f, 'Hz', 3)} is above the first parallel-plate mode of the ${strip ? 'plane pair' : 'pour-to-plane region'} (${si(fpp, 'Hz', 3)}): stitch the ${strip ? 'planes' : 'pours to the plane'} with vias spaced well under a quarter wavelength along the line.`);
  }

  // ── warnings and notes
  const u = s.w / s.h;
  if (isMicrostrip(type) || type === 'cpwg') {
    if (isMicrostrip(type) && (u < 0.01 || u > 100)) warnings.push(`W/H = ${u.toPrecision(3)} is outside the range Hammerstad and Jensen state for their fit (0.01–100): treat Z₀ as an estimate and check with a field solver.`);
    if (isMicrostrip(type) && s.t > 0.2 * s.h) warnings.push(`The copper is thick for the dielectric (T/H = ${(s.t / s.h).toFixed(2)}): the strip-thickness correction is a first-order term and reads less reliably above about 0.2. Check with a field solver.`);
    if (s.t > s.w) warnings.push(`The copper (${fLen(s.t)}) is thicker than the trace is wide (${fLen(s.w)}): the thickness correction of a flat strip gets rough. Expect Z₀ a few per cent off.`);
  }
  if (type === 'ms') {
    const hl = s.h / lambda0;
    if (hl > 0.13) warnings.push(`H/λ₀ = ${hl.toFixed(3)} is above 0.13, the Kirschning–Jansen limit: the dispersion of εeff is extrapolated. Use a thinner substrate or check with a full-wave solver.`);
    if (u < 0.1 || u > 100 || s.er > 20) notes.push(`The dispersion model is stated for 0.1 ≤ W/H ≤ 100 and εr ≤ 20; here W/H = ${u.toPrecision(3)}, εr = ${+s.er.toPrecision(3)}, so εeff(f) is extrapolated.`);
  } else if (!strip && s.h / lambda0 > 0.13) warnings.push(`H/λ₀ = ${(s.h / lambda0).toFixed(3)}: at this frequency a ${type === 'cpwg' ? 'coplanar' : 'covered'} line disperses noticeably, and its dispersion is not modelled (the values here are quasi-static).`);
  if (type === 'mask') {
    if (s.c > 0.25 * s.h) warnings.push(`The mask is thick for the dielectric (C/H = ${(s.c / s.h).toFixed(2)}): above about 0.25 the cover model is no longer a small correction and reads less reliably.`);
    if (s.em > 5) notes.push(`A mask permittivity of ${+s.em.toPrecision(3)} is unusual; LPI solder masks are about 3.3–4.0.`);
    notes.push('The mask is taken as a flat layer of thickness C over the trace plane; the conformal shape over a thick trace is not modelled.');
  }
  if (type === 'emb' && s.ec > 10) warnings.push(`A cover permittivity of ${+s.ec.toPrecision(3)} is far above the laminates and coverlays the cover model was built for (about 2–10): treat Z₀ as an estimate and check with a field solver.`);
  if (type === 'emb' && (s.t + s.hc) / s.h > 3.2) warnings.push(`The cover is much thicker than the substrate ((T + H_c)/H = ${((s.t + s.hc) / s.h).toFixed(2)}): the cover model reads high here. The line is close to fully embedded; check with a field solver.`);
  if (strip) {
    for (const layer of dual(s) ? ([1, 2] as const) : ([1] as const)) {
      const cr = copperRatio(g, layer);
      if (cr > CU_WARN) warnings.push(`The copper is thick for the dielectric${dual(s) ? ` on layer ${layer}` : ''} (T/(2H_near + T) = ${cr.toFixed(2)}): above ${CU_WARN} the thickness correction carries about 1 % error. Use a field solver for a final design.`);
      const sd = striplineSides(g, layer);
      const hn = Math.min(sd.below, sd.above);
      const hf = Math.max(sd.below, sd.above);
      if (type !== 'sl' && hf / hn > 10) warnings.push(`The trace${dual(s) ? ` on layer ${layer}` : ''} is far off-centre (far/near height ${(hf / hn).toFixed(1)}): beyond 10 the far plane hardly matters and the model is outside its checked range.`);
      if (type !== 'sl' && sd.w < hn / 4) notes.push(`The trace${dual(s) ? ` on layer ${layer}` : ''} is narrow for its near height (W < H_near/4): the off-centre model reads up to about 2 % high here.`);
    }
    notes.push('Stripline is pure TEM: εeff = εr and the delay does not depend on the geometry.');
    if (dual(s)) notes.push('Each layer is computed as an off-centre stripline with the other signal layer as plain dielectric, which holds where the two layers cross at right angles.');
  }
  if (type === 'cpwg') {
    if (s.t > s.g) warnings.push(`The copper (${fLen(s.t)}) is thicker than the gap (${fLen(s.g)}): the side-wall term that models the thickness gets rough. Expect Z₀ a few per cent off.`);
    if (s.g > s.h) warnings.push(`The gap (${fLen(s.g)}) is wider than the dielectric height (${fLen(s.h)}): the field runs mostly to the plane below, the line is close to a microstrip, and the conformal map reads high (a few per cent at G = 1.5H and more beyond).`);
    if (s.g / s.h < 0.1 || s.w / s.h < 0.2) notes.push(`Very fine features for this dielectric (G/H = ${(s.g / s.h).toPrecision(2)}, W/H = ${(s.w / s.h).toPrecision(2)}): the earlier field checks of this model covered few such points, and the copper side-wall term dominates; treat Z₀ as an estimate.`);
    notes.push('Ground pours taken wide (several times W + 2G) and stitched to the plane with vias.');
  }
  if (s.t === 0) warnings.push('With zero copper thickness the conductor loss is not defined (it is left out of the insertion loss): enter the real copper thickness.');
  else if (s.t < 3 * dSkin) notes.push(`The copper is less than three skin depths thick (T = ${(s.t / dSkin).toFixed(2)} δ): the conductor-loss estimate is optimistic.`);
  if (solve === 'er' && s.erFrom !== 'z0') notes.push(`The fitted εr assumes the geometry is exact${strip ? '' : ' (a 5 % error in W/H moves εeff by roughly 0.5 %)'}; laminate Dk also falls with frequency, which is not modelled.`);
  if (isMicrostrip(type) && !(type === 'ms')) notes.push('Dispersion is modelled only for bare microstrip; this line type is quasi-static.');

  return {
    calc: ID,
    ok: true,
    solveFor: solve,
    results,
    graphs: graphs(s, g, r, r2),
    tables: [typeTable(s)],
    warnings,
    notes,
    summary: summary(s, g),
    details: { epsStatic: r.epsEff, epsAtF: epsW, zAir: r.zAir, z02: r2?.z0 ?? null, kb, hRef },
  };
}

function summary(s: TzState, g: Geom): string {
  const parts = [TYPE_LABEL[s.lineType]];
  if (isStripline(s.lineType)) parts.push(`b ${fLen(planeSpacing(g))}`);
  else parts.push(`H ${fLen(s.h)}`);
  parts.push(`T ${fLen(s.t)}`, `εr ${+s.er.toPrecision(4)}`, si(s.f, 'Hz', 3));
  return parts.join(' · ');
}

// ─── table ────────────────────────────────────────────────────────────────────

function typeTable(s: TzState): TableSpec {
  const rows: Record<string, number | string | null>[] = [];
  const display: Record<string, string>[] = [];
  for (const t of LINE_TYPES) {
    const st: TzState = { ...s, lineType: t };
    const g = geomOf(st);
    let z: number | null = null;
    try {
      z = copperRatio(g, 1) > CU_REFUSE || g.t > 3 * g.w ? null : analyse(g, 1).z0;
    } catch {
      z = null;
    }
    let w: number | null = null;
    if (copperRatio(g, 1) <= CU_REFUSE) {
      const inv = invert((x) => analyse({ ...g, w: x }, 1).z0, s.z0, { lo: Math.max(LEN[0], (s.t / 3) * (1 + 1e-9)), hi: LEN[1], log: true, samples: 32 });
      w = inv.ok ? inv.roots[0] : null;
    }
    const mark = t === s.lineType ? ' ◀' : '';
    rows.push({ type: TYPE_SHORT[t], z0: z, w });
    display.push({ type: `${TYPE_SHORT[t]}${mark}`, z0: z == null ? '—' : ohm(z), w: w == null ? 'not reachable' : `${fLen(w)} (${mil(w)})` });
  }
  return {
    id: 'types',
    title: 'Same stack-up, every line type',
    columns: [
      { key: 'type', label: 'Line type', align: 'left' },
      { key: 'z0', label: `Z₀ at W = ${fLen(s.w)}`, unit: 'Ω' },
      { key: 'w', label: `W for ${ohm(s.z0)}`, unit: 'm' },
    ],
    rows,
    display,
    note: `Shared values: H ${fLen(s.h)} (microstrip, centred stripline, CPWG), H₁ ${fLen(s.h1)} / H₂ ${fLen(s.h2)} (off-centre, dual with D ${fLen(s.d)}), T ${fLen(s.t)}, εr ${+s.er.toPrecision(4)}, mask ${fLen(s.c)} εm ${+s.em.toPrecision(3)}, cover ${fLen(s.hc)} εc ${+s.ec.toPrecision(3)}, gap ${fLen(s.g)}. ◀ marks the type chosen.`,
  };
}

// ─── graphs ───────────────────────────────────────────────────────────────────

function logspace(a: number, b: number, n: number): number[] {
  return Array.from({ length: n }, (_, i) => a * (b / a) ** (i / (n - 1)));
}
const NEUTRAL = '#9a8f7a';
const LIMIT = '#8b1e1e';

function zSafe(g: Geom, layer: 1 | 2 = 1): number {
  if (copperRatio(g, layer) > CU_REFUSE) return NaN;
  const z = analyse(g, layer).z0;
  return Number.isFinite(z) ? z : NaN;
}

function graphs(s: TzState, g: Geom, r: LineResult, r2: LineResult | null): GraphSpec[] {
  const type = s.lineType;
  const strip = isStripline(type);
  const out: GraphSpec[] = [];
  // 1 · Z₀ vs W
  const wMin = Math.max(LEN[0], s.t / 3, Math.min(s.w, dual(s) ? s.w2 : s.w) / 10);
  const wMax = Math.min(LEN[1], Math.max(s.w, dual(s) ? s.w2 : s.w) * 10);
  const ws = [...logspace(wMin, wMax, 90), s.w, ...(dual(s) ? [s.w2] : [])].sort((a, b) => a - b);
  const series: GraphSpec['series'] = [];
  if (dual(s)) {
    series.push({ label: 'Layer 1', x: ws, y: ws.map((w) => zSafe({ ...g, w }, 1)), axis: 'z', width: 2.2 });
    series.push({ label: 'Layer 2', x: ws, y: ws.map((w) => zSafe({ ...g, w2: w }, 2)), axis: 'z', width: 2.2, dash: [6, 3], color: '#c47b17' });
  } else {
    series.push({ label: TYPE_SHORT[type], x: ws, y: ws.map((w) => zSafe({ ...g, w })), axis: 'z', width: 2.2 });
    const refs: LineType[] = type === 'ms' ? ['mask', 'sl'] : isMicrostrip(type) ? ['ms', 'sl'] : type === 'cpwg' ? ['ms', 'mask'] : type === 'osl' ? ['sl', 'ms'] : ['ms', 'osl'];
    refs.forEach((t, i) => series.push({ label: TYPE_SHORT[t], x: ws, y: ws.map((w) => zSafe({ ...g, type: t, w })), axis: 'z', width: 1.3, dash: i ? [2, 3] : [5, 3], color: i ? '#4f8a8b' : NEUTRAL }));
  }
  const y: GraphSpec['y'] = [{ id: 'z', label: 'Z₀', unit: 'Ω' }];
  if (!strip) {
    y.push({ id: 'e', label: 'ε_eff (static)', unit: '', side: 'right' });
    series.push({ label: 'εeff', x: ws, y: ws.map((w) => analyse({ ...g, w }).epsEff), axis: 'e', width: 1.2, color: '#6b5b95', dash: [1, 3] });
  }
  const hl: GraphSpec['hlines'] = [{ value: r.z0, label: dual(s) ? `Z₀₁ = ${ohm(r.z0)}` : `Z₀ = ${ohm(r.z0)}`, axis: 'z', color: NEUTRAL, dash: [3, 3] }];
  if (r2 && Math.abs(r2.z0 - r.z0) > 0.01 * r.z0) hl.push({ value: r2.z0, label: `Z₀₂ = ${ohm(r2.z0)}`, axis: 'z', color: NEUTRAL, dash: [3, 3] });
  out.push({
    id: 'z-vs-w',
    title: 'Z₀ vs trace width',
    subtitle: strip ? `b = ${fLen(planeSpacing(g))}, T = ${fLen(s.t)}` : `H = ${fLen(s.h)}, T = ${fLen(s.t)}`,
    x: { label: 'Trace width W', unit: 'm', log: true },
    y,
    series,
    hlines: hl,
    vlines: [{ value: s.w, label: dual(s) ? 'W₁' : `W = ${fLen(s.w)}`, color: '#c47b17', dash: [2, 4], width: 1 }],
    markers: [{ x: s.w, y: r.z0, axis: 'z' }, ...(r2 ? [{ x: s.w2, y: r2.z0, axis: 'z' }] : [])],
  });

  // 2 · type-specific second graph
  if (type === 'sl' || type === 'cpwg' || type === 'mask' || type === 'emb') {
    if (type === 'mask' || type === 'emb') {
      const key = type === 'mask' ? 'c' : 'hc';
      const cur = type === 'mask' ? s.c : s.hc;
      const top = type === 'mask' ? Math.max(4 * cur, 60e-6) : Math.max(4 * cur, 2 * s.h);
      const xs = [...Array.from({ length: 100 }, (_, i) => (top * i) / 99), cur].sort((a, b) => a - b);
      out.push({
        id: 'z-vs-cover',
        title: type === 'mask' ? 'Z₀ vs mask thickness' : 'Z₀ vs cover above the trace',
        x: { label: type === 'mask' ? 'Mask thickness C' : 'Cover above trace H_c', unit: 'm' },
        y: [{ id: 'z', label: 'Z₀', unit: 'Ω' }],
        series: [{ label: TYPE_SHORT[type], x: xs, y: xs.map((x) => analyse({ ...g, [key]: x }).z0), axis: 'z', width: 2.2 }],
        hlines: [{ value: r.bareZ0 ?? r.z0, label: `bare ${ohm(r.bareZ0 ?? r.z0)}`, axis: 'z', color: NEUTRAL, dash: [5, 3] }],
        markers: [{ x: cur, y: r.z0, axis: 'z', label: ohm(r.z0) }],
      });
    } else if (type === 'cpwg') {
      const gs = [...logspace(Math.max(LEN[0], s.g / 20), Math.min(LEN[1], s.g * 20), 120), s.g].sort((a, b) => a - b);
      out.push({
        id: 'z-vs-g',
        title: 'Z₀ vs gap',
        x: { label: 'Gap G', unit: 'm', log: true },
        y: [{ id: 'z', label: 'Z₀', unit: 'Ω' }],
        series: [
          { label: 'CPWG', x: gs, y: gs.map((x) => analyse({ ...g, g: x }).z0), axis: 'z', width: 2.2 },
          { label: 'Bare microstrip', x: gs, y: gs.map(() => analyse({ ...g, type: 'ms' }).z0), axis: 'z', width: 1.3, dash: [5, 3], color: NEUTRAL },
        ],
        vlines: [{ value: s.h, label: 'G = H', color: '#c47b17', dash: [2, 4], width: 1 }],
        markers: [{ x: s.g, y: r.z0, axis: 'z', label: ohm(r.z0) }],
      });
    } else {
      const hs = [...logspace(Math.max(LEN[0], strip ? s.t * 0.62 : 0, s.h / 10), Math.min(LEN[1], s.h * 10), 120), s.h].sort((a, b) => a - b);
      out.push({
        id: 'z-vs-h',
        title: 'Z₀ vs dielectric height',
        x: { label: strip ? 'Height to each plane H' : 'Dielectric height H', unit: 'm', log: true },
        y: [{ id: 'z', label: 'Z₀', unit: 'Ω' }],
        series: [{ label: TYPE_SHORT[type], x: hs, y: hs.map((h) => zSafe({ ...g, h })), axis: 'z', width: 2.2 }],
        hlines: [{ value: r.z0, label: ohm(r.z0), axis: 'z', color: NEUTRAL, dash: [3, 3] }],
        markers: [{ x: s.h, y: r.z0, axis: 'z' }],
      });
    }
  } else if (type === 'osl') {
    // trace position at a fixed plane spacing
    const b = planeSpacing(g);
    const room = b - s.t;
    const lo = Math.max(LEN[0], s.t * 0.62);
    const xs = [...Array.from({ length: 120 }, (_, i) => lo + ((room - 2 * lo) * i) / 119), s.h1].filter((x) => x >= lo && x <= room - lo).sort((a, c) => a - c);
    out.push({
      id: 'z-vs-position',
      title: 'Z₀ vs trace position',
      subtitle: `plane spacing b = ${fLen(b)} held`,
      x: { label: 'Height below H₁', unit: 'm' },
      y: [{ id: 'z', label: 'Z₀', unit: 'Ω' }],
      series: [{ label: 'Off-centre', x: xs, y: xs.map((h1) => zSafe({ ...g, h1, h2: room - h1 })), axis: 'z', width: 2.2 }],
      vlines: [{ value: room / 2, label: 'centred', color: NEUTRAL, dash: [4, 3], width: 1 }],
      markers: [{ x: s.h1, y: r.z0, axis: 'z', label: ohm(r.z0) }],
    });
  } else if (dual(s)) {
    const ds = [...logspace(Math.max(LEN[0], s.d / 10), Math.min(LEN[1], s.d * 10), 100), s.d].sort((a, b) => a - b);
    const kbs = ds.map((d) => {
      const wm = (s.w + s.w2) / 2;
      if (wm < d / 3) return NaN;
      const c = broadside(wm, s.t, (s.h1 + s.h2) / 2, d);
      return (100 * (c.zEven - c.zOdd)) / (c.zEven + c.zOdd);
    });
    out.push({
      id: 'z-vs-d',
      title: 'Z₀ and broadside coupling vs layer gap',
      x: { label: 'Gap between layers D', unit: 'm', log: true },
      y: [
        { id: 'z', label: 'Z₀', unit: 'Ω' },
        { id: 'k', label: 'k_b (parallel run)', unit: '%', side: 'right' },
      ],
      series: [
        { label: 'Layer 1', x: ds, y: ds.map((d) => zSafe({ ...g, d }, 1)), axis: 'z', width: 2.2 },
        { label: 'Layer 2', x: ds, y: ds.map((d) => zSafe({ ...g, d }, 2)), axis: 'z', width: 2.2, dash: [6, 3], color: '#c47b17' },
        { label: 'k_b', x: ds, y: kbs, axis: 'k', width: 1.3, color: '#6b5b95' },
      ],
      hlines: [{ value: 5, label: 'k_b = 5 %', axis: 'k', color: LIMIT, dash: [5, 4] }],
      vlines: [{ value: s.d, label: `D = ${fLen(s.d)}`, color: NEUTRAL, dash: [2, 4], width: 1 }],
    });
  }

  // 3 · εeff vs f (bare microstrip), εeff vs W/H (covered, CPWG), loss vs f (bare microstrip, striplines)
  if (type === 'mask' || type === 'emb' || type === 'cpwg') {
    const us = [...logspace(0.05, 20, 120), s.w / s.h].sort((a, b) => a - b);
    out.push({
      id: 'eps-vs-wh',
      title: 'εeff vs W/H (static)',
      x: { label: 'Width / height W/H', unit: '', log: true },
      y: [{ id: 'e', label: 'ε_eff', unit: '' }],
      series: [
        { label: TYPE_SHORT[type], x: us, y: us.map((u) => analyse({ ...g, w: u * s.h }).epsEff), axis: 'e', width: 2.2 },
        { label: 'Bare microstrip', x: us, y: us.map((u) => analyse({ ...g, type: 'ms', w: u * s.h }).epsEff), axis: 'e', width: 1.3, dash: [5, 3], color: NEUTRAL },
      ],
      hlines: [
        { value: s.er, label: `εr = ${+s.er.toPrecision(4)}`, axis: 'e', color: NEUTRAL, dash: [5, 4] },
        { value: (s.er + 1) / 2, label: '(εr + 1)/2', axis: 'e', color: NEUTRAL, dash: [2, 3] },
      ],
      markers: [{ x: s.w / s.h, y: r.epsEff, axis: 'e' }],
    });
  }
  if (type === 'ms') {
    const fte = fTE1(s.h, s.er);
    const fKJ = (0.13 * C0) / s.h;
    const fs = logspace(Math.max(1e6, s.f / 100), Math.min(1e12, Math.max(s.f * 10, Math.min(fte, fKJ) * 1.5)), 140);
    const bare = analyse({ ...g, type: 'ms' });
    const ser: GraphSpec['series'] = [];
    if (type === 'ms') ser.push({ label: 'εeff(f), Kirschning–Jansen', x: fs, y: fs.map((f) => kjEps(f, s.w / s.h, s.h, s.er, r.epsEff)), axis: 'e', width: 2.2 });
    else {
      ser.push({ label: `${TYPE_SHORT[type]} (quasi-static)`, x: fs, y: fs.map(() => r.epsEff), axis: 'e', width: 2.2 });
      ser.push({ label: 'Bare microstrip, same W/H', x: fs, y: fs.map((f) => kjEps(f, s.w / s.h, s.h, s.er, bare.epsEff)), axis: 'e', width: 1.3, dash: [5, 3], color: NEUTRAL });
    }
    const vl: GraphSpec['vlines'] = [{ value: s.f, label: `f = ${si(s.f, 'Hz', 3)}`, color: '#c47b17', dash: [2, 4], width: 1 }];
    const fHi = fs[fs.length - 1];
    if (fKJ < fHi) vl.push({ value: fKJ, label: 'K–J limit', color: LIMIT, dash: [5, 4], width: 1 });
    if (fte < fHi) vl.push({ value: fte, label: 'TE₁', color: LIMIT, dash: [5, 4], width: 1 });
    out.push({
      id: 'eps-vs-f',
      title: 'εeff vs frequency',
      x: { label: 'Frequency', unit: 'Hz', log: true },
      y: [{ id: 'e', label: 'ε_eff', unit: '' }],
      series: ser,
      hlines: [{ value: s.er, label: `εr = ${+s.er.toPrecision(4)}`, axis: 'e', color: NEUTRAL, dash: [5, 4] }],
      vlines: vl,
      markers: [{ x: s.f, y: waveEps(s, r), axis: 'e' }],
    });
  }
  if (type === 'ms' || strip) {
    const fs = logspace(Math.max(1e6, s.f / 100), Math.min(1e12, s.f * 30), 120);
    const qSub = strip || !(s.er > 1) ? 1 : (r.epsEff - 1) / (s.er - 1);
    const ad = fs.map((f) => alphaDielectric(f, s.er, type === 'ms' ? (kjEps(f, s.w / s.h, s.h, s.er, r.epsEff) - 1) / Math.max(s.er - 1, 1e-12) : qSub, type === 'ms' ? kjEps(f, s.w / s.h, s.h, s.er, r.epsEff) : r.epsEff, s.tanD) * NP_DB);
    // ∂Z_air/∂n does not depend on f: scale the value at f by R_s·K_r
    const a0 = alphaConductor(g, r.z0, s.f, s.sigma, s.rough, 1);
    const rsk = (f: number) => {
      const d = skinDepth(f, s.sigma);
      return roughness(s.rough, d) / (s.sigma * d);
    };
    const ac = fs.map((f) => (a0 == null ? NaN : (a0 * NP_DB * rsk(f)) / rsk(s.f)));
    const ser: GraphSpec['series'] = [
      { label: 'Total', x: fs, y: fs.map((_, i) => ad[i] + (Number.isFinite(ac[i]) ? ac[i] : 0)), axis: 'a', width: 2.2 },
      { label: 'Dielectric', x: fs, y: ad, axis: 'a', width: 1.3, dash: [5, 3], color: '#4f8a8b' },
    ];
    if (s.t > 0) ser.push({ label: 'Conductor', x: fs, y: ac, axis: 'a', width: 1.3, dash: [2, 3], color: '#c47b17' });
    out.push({
      id: 'loss-vs-f',
      title: 'Loss vs frequency',
      subtitle: dual(s) ? 'layer 1' : undefined,
      x: { label: 'Frequency', unit: 'Hz', log: true },
      y: [{ id: 'a', label: 'Loss', unit: 'dB/m', log: true }],
      series: ser,
      vlines: [{ value: s.f, label: `f = ${si(s.f, 'Hz', 3)}`, color: NEUTRAL, dash: [2, 4], width: 1 }],
    });
  }
  // drop points the model refuses (copper limit) so every plotted value is finite
  for (const gr of out)
    for (const se of gr.series ?? []) {
      const keep = se.x.map((x, i) => Number.isFinite(x) && Number.isFinite(se.y[i]));
      se.x = se.x.filter((_, i) => keep[i]);
      se.y = se.y.filter((_, i) => keep[i]);
    }
  return out.slice(0, 3).map((gr) => ({ ...gr, series: (gr.series ?? []).filter((se) => se.x.length > 1) }));
}

// ─── definition ───────────────────────────────────────────────────────────────

export const def: CalcDef<TzState> = {
  id: ID,
  version: '0.1.0',
  method:
    'Quasi-static closed forms, one forward model per line type, inverted with bracketing + Brent: bare microstrip Hammerstad & Jensen 1980 with thickness correction, dispersion Kirschning & Jansen 1982; mask and embedded microstrip by the Wan & Hoorfar 2000 (Svačina 1992) cover filling factor with the Bahl & Stuchly 1980 air-replacement rule; centred stripline Cohn 1954 exact (T = 0) times the Wheeler 1978 thickness ratio; off-centre and dual stripline from Cohn 1960 (broadside odd mode) with the edge interaction and copper thickness taken from the centred line; grounded CPW by the Ghione & Naldi 1987 conformal map plus side-wall copper; dielectric loss Pozar eq. 3.198, conductor loss by Wheeler’s incremental-inductance rule with Hammerstad roughness.',
  fields,
  defaults,
  load: (raw) => ({ ...defaults(), ...((raw && typeof raw === 'object' ? raw : {}) as Partial<TzState>) }),
  solve: {
    default: 'w',
    analysis: 'z0',
    options: [
      { key: 'z0', label: 'Impedance from the geometry (analysis)' },
      { key: 'w', label: 'Trace width W for a target Z₀' },
      { key: 'h', label: 'Dielectric height H for a target Z₀' },
      { key: 'h1', label: 'Height below H₁ for a target Z₀' },
      { key: 'h2', label: 'Height above H₂ for a target Z₀' },
      { key: 'er', label: 'Permittivity εr (target Z₀ or a measurement)' },
      { key: 'g', label: 'CPWG gap G for a target Z₀' },
    ],
  },
  compute,
  sync: (s) => {
    SEEN_TYPE.set(s, s.lineType);
    const m = LAMINATES[s.laminate];
    if (m && Math.abs(m.er - s.er) > 1e-9) s.laminate = 'Custom';
  },
  examples: [
    { id: 'mask-50', label: '50 Ω under solder mask, 0.2 mm FR-4 prepreg, 1 oz → W', state: defaults() },
    { id: 'measured', label: 'Bare microstrip: εr from a measured 6.0 ps/mm on a 0.38 mm line, 2 GHz', state: { ...defaults(), lineType: 'ms', solveFor: 'er', erFrom: 'delay', tpdMeas: 6e-9, tpdUnit: 'ps/mm', w: 0.38e-3, h: 0.2e-3, t: 35e-6, laminate: 'Custom', er: 4.2, f: 2e9 } },
    { id: 'embedded', label: '50 Ω embedded under 0.1 mm of prepreg, 0.2 mm FR-4 → W', state: { ...defaults(), lineType: 'emb', solveFor: 'w', z0: 50, w: 0.3e-3, h: 0.2e-3, t: 35e-6, hc: 0.1e-3, ec: 4.2 } },
    { id: 'pozar-3-5', label: 'Pozar Ex. 3.5: 50 Ω stripline, b = 3.2 mm, εr 2.2, T = 0 → W', state: { ...defaults(), lineType: 'sl', solveFor: 'w', z0: 50, w: 2.6e-3, h: 1.6e-3, t: 0, laminate: 'RT/duroid 5880', er: 2.2, tanD: 0.0009, f: 4e9 } },
    { id: 'offset-rf', label: 'Off-centre stripline on RO4350B, H₁ 0.254 / H₂ 0.508 mm, 1 oz, 5 GHz → W', state: { ...defaults(), lineType: 'osl', solveFor: 'w', z0: 50, w: 0.3e-3, h1: 0.254e-3, h2: 0.508e-3, t: 35e-6, laminate: 'RO4350B', er: 3.66, tanD: 0.0037, f: 5e9 } },
    { id: 'dual-8', label: 'Dual stripline in an 8-layer board, 50 Ω on both layers → W₁, W₂', state: { ...defaults(), lineType: 'dsl', solveFor: 'w', z0: 50, z02: 50, w: 0.12e-3, w2: 0.12e-3, h1: 0.125e-3, d: 0.25e-3, h2: 0.125e-3, t: 17.5e-6, laminate: 'FR-4 prepreg (~1 GHz)', er: 4.2, tanD: 0.02 } },
    { id: 'cpwg-fr4', label: '50 Ω grounded CPW on 1.6 mm FR-4, W 1.0 mm → G', state: { ...defaults(), lineType: 'cpwg', solveFor: 'g', z0: 50, w: 1.0e-3, g: 0.2e-3, h: 1.6e-3, t: 35e-6, laminate: 'FR-4 (generic)', er: 4.4, tanD: 0.02, f: 1e9 } },
  ],
};
