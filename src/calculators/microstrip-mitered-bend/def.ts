/** Microstrip mitered bend — calculator definition (inputs, solve-for, report). DOM-free. */

import { invert } from '@/core/calc/solve';
import { type CalcDef, type CalcReport, type ErrorDetailItem, type GraphSpec, type ResultItem, InputError, errorReport, failReport } from '@/core/calc/types';
import type { FieldSpec } from '@/core/form/form';
import { si } from '@/core/units';
import { U_FREQ, U_LEN_PCB, U_THICK } from '@/core/unitsets';
import { MATERIALS } from '../microstrip/def';
import { microstripStatic } from '../microstrip/model';
import { DJ, KJK, WH_LNEG, WH_M100, bendLC, bendS11, miterGeometry, optimumMiter, rlDb } from './model';

const ID = 'rf/microstrip-mitered-bend';

export interface BendState {
  solveFor: 'w' | 'z0' | 'h';
  z0: number;
  w: number;
  wUnit: string;
  h: number;
  hUnit: string;
  t: number;
  tUnit: string;
  material: string;
  er: number;
  f: number;
  fUnit: string;
}

export const defaults = (): BendState => ({
  solveFor: 'w',
  z0: 50,
  w: 3e-3,
  wUnit: 'mm',
  h: 1.6e-3,
  hUnit: 'mm',
  t: 35e-6,
  tUnit: 'µm',
  material: 'FR-4 (generic)',
  er: 4.4,
  f: 2.4e9,
  fUnit: 'GHz',
});

const fields: FieldSpec[] = [
  {
    kind: 'section',
    title: 'Line',
    fields: [
      { kind: 'number', key: 'z0', symbol: 'Z₀', label: 'Line impedance', unit: 'Ω', solvable: true, min: 1, max: 300, limitNote: 'A microstrip line’s impedance is positive; printed lines reach roughly 10 to 200 Ω.', help: 'Target impedance when solving for W or H; otherwise calculated from the width (Hammerstad–Jensen).' },
      { kind: 'number', key: 'w', symbol: 'W', label: 'Trace width', units: U_LEN_PCB, unitKey: 'wUnit', solvable: true, min: 1e-6, max: 0.1, limitNote: 'A trace needs a width; the page accepts 1 µm to 10 cm.', help: 'Width of both legs of the bend (a symmetric bend: equal widths).' },
      { kind: 'number', key: 'h', symbol: 'H', label: 'Substrate height', units: U_LEN_PCB, unitKey: 'hUnit', solvable: true, min: 1e-6, max: 0.02, limitNote: 'The dielectric between trace and ground must have a thickness; the page accepts 1 µm to 20 mm.' },
      { kind: 'number', key: 't', symbol: 'T', label: 'Copper thickness', units: U_THICK, unitKey: 'tUnit', min: 0, max: 2e-4, limitNote: 'Copper cannot be thinner than nothing; above 200 µm the thin-strip correction no longer applies.', help: 'Used only for the line impedance. 35 µm = 1 oz; 0 = ideal thin strip.' },
    ],
  },
  {
    kind: 'section',
    title: 'Substrate',
    fields: [
      {
        kind: 'select',
        key: 'material',
        label: 'Material preset',
        options: Object.keys(MATERIALS),
        apply: (v, s) => {
          const m = MATERIALS[v];
          if (m) s.er = m.er;
        },
        help: 'Fills εr with a typical design value.',
      },
      { kind: 'number', key: 'er', symbol: 'εᵣ', label: 'Relative permittivity', min: 1, max: 50, limitNote: 'The relative permittivity is 1 for air and higher for any laminate; the miter fit was measured up to 25.' },
      { kind: 'number', key: 'f', symbol: 'f', label: 'Frequency', units: U_FREQ, unitKey: 'fUnit', min: 1e6, max: 1e11, limitNote: 'The bend’s reflection is evaluated at this frequency; it must be above 0.', help: 'For the reflection of the unmitered and the 50 %-mitered bend.' },
    ],
  },
];

const NAME: Record<string, string> = { z0: 'Line impedance', w: 'Trace width', h: 'Substrate height', t: 'Copper thickness', er: 'Relative permittivity', f: 'Frequency' };
const RANGE = { w: { lo: 1e-6, hi: 0.1 }, h: { lo: 1e-6, hi: 0.02 } };
const fmtL = (m: number) => si(m, 'm', 4);

export function compute(st: BendState): CalcReport {
  try {
    return run(st);
  } catch (err) {
    return errorReport(ID, err);
  }
}

function run(st: BendState): CalcReport {
  for (const k of Object.keys(NAME) as (keyof BendState)[]) {
    const v = st[k];
    if (typeof v !== 'number' || !Number.isFinite(v)) throw new InputError(`${NAME[k]} is not a number.`, [`${NAME[k]} needs a finite number.`, 'The input boxes refuse such values; this happens only through the AI API or a damaged saved calculation. Enter a real value.']);
  }
  const s: BendState = { ...st };
  if (s.solveFor === 'w' || s.solveFor === 'h') {
    const key = s.solveFor;
    const g = (x: number) => microstripStatic(key === 'w' ? x : s.w, key === 'h' ? x : s.h, s.t, s.er).z0;
    const r = invert(g, s.z0, { lo: RANGE[key].lo, hi: RANGE[key].hi, log: true, samples: 160 });
    if (!r.ok) return failReport(ID, ...noLine(key, s.z0, g(RANGE[key].lo), g(RANGE[key].hi)), { solveFor: key });
    s[key] = r.roots[0];
  }
  const z0 = microstripStatic(s.w, s.h, s.t, s.er).z0;
  if (s.solveFor === 'z0') {
    if (!(z0 >= 1 && z0 <= 300))
      return failReport(ID, `This trace and substrate give a line impedance of ${si(z0, 'Ω', 3)}, outside the 1 to 300 Ω this page handles.`, [
        'A microstrip’s impedance falls as the trace gets wider compared with the substrate height (Hammerstad–Jensen).',
        { eq: `W/H = ${(s.w / s.h).toPrecision(3)}  →  Z₀ = ${si(z0, 'Ω', 3)}` },
        z0 < 1 ? 'The trace is far wider than the substrate is thick: use a thicker substrate or a narrower trace.' : 'The trace is far narrower than the substrate is thick: use a thinner substrate or a wider trace.',
      ], { solveFor: 'z0' });
    s.z0 = z0;
  }
  const wh = s.w / s.h;
  const m = optimumMiter(wh);
  if (m >= 1)
    return failReport(ID, `This trace is too narrow for a miter: at W/H = ${wh.toPrecision(3)} the fit asks for a cut of ${(m * 100).toFixed(1)} % of the diagonal, past the inner corner.`, [
      'The miter fit gives the cut as a fraction M of the corner diagonal, from the outer corner towards the inner one. It rises as the trace gets narrower compared with the substrate height:',
      { eq: `M = 52 % + 65 % × exp(−1.35 × W/H) = ${(m * 100).toFixed(1)} %` },
      `Above 100 % the cut would sever the trace. The fit was only measured for W/H from 0.25 to 2.75; below W/H ≈ ${WH_M100.toFixed(3)} it has no meaning.`,
      'Narrow, high-impedance lines reflect little at a sharp corner. Use a rounded bend (radius ≥ 3 W) or no miter, or a thinner substrate so W/H rises above 0.25.',
    ], { solveFor: s.solveFor });

  const warnings: string[] = [];
  const notes: string[] = [];
  const geo = miterGeometry(s.w, m);
  if (wh < DJ.whMin) warnings.push(`W/H = ${wh.toPrecision(3)} is below 0.25, the lower limit of the Douville–James miter fit: the cut is an extrapolation. A rounded bend is safer for narrow lines.`);
  else if (wh > DJ.whMeasMax) notes.push(`W/H = ${wh.toPrecision(3)} is above 2.75, the widest bend Douville and James measured; M is extrapolated (it tends to 52 %).`);
  if (s.er > DJ.erMax) warnings.push(`εr = ${s.er} is above 25, the limit of the miter fit.`);
  else if (s.er < DJ.erMin) notes.push(`εr = ${s.er} is below 2.5, the lowest permittivity Douville and James measured; the fit does not depend on εr, but it was not checked there.`);
  const fLim = KJK.fhMax / s.h;
  const kjkOut = wh < KJK.whMin || wh > KJK.whMax || s.er < KJK.erMin || s.er > KJK.erMax || s.f > fLim;
  if (kjkOut) warnings.push(`The bend equivalent circuits are fitted for 0.2 ≤ W/H ≤ 6, 2.36 ≤ εr ≤ 10.4 and f·H ≤ 12 MHz·m (here f ≤ ${si(fLim, 'Hz', 3)}); these inputs (W/H ${wh.toPrecision(3)}, εr ${s.er}, f ${si(s.f, 'Hz')}) are outside, so the C, L and reflection values are extrapolated.`);
  const hOverL = (s.h * s.f * Math.sqrt(s.er)) / 299_792_458;
  if (hOverL > 0.1) warnings.push(`The substrate is ${hOverL.toFixed(2)} wavelengths thick in the dielectric: the corner is no longer small and lumped bend models do not hold. Use a field solver.`);

  const un = bendLC(s.w, s.h, s.er, false);
  const mi = bendLC(s.w, s.h, s.er, true);
  const gUn = bendS11(un, z0, s.f);
  const gMi = bendS11(mi, z0, s.f);
  const item = (key: string, label: string, value: number | null, unit: string, display: string, extra: Partial<ResultItem> = {}): ResultItem => ({ key, label, value, unit, display, ...extra });
  const results: ResultItem[] = [];
  if (s.solveFor === 'w') results.push(item('w', 'Trace width', s.w, 'm', fmtL(s.w), { symbol: 'W', primary: true, solved: true, note: `W/H = ${wh.toPrecision(4)}` }));
  if (s.solveFor === 'h') results.push(item('h', 'Substrate height', s.h, 'm', fmtL(s.h), { symbol: 'H', primary: true, solved: true, note: `W/H = ${wh.toPrecision(4)}` }));
  if (s.solveFor === 'z0') results.push(item('z0', 'Line impedance', z0, 'Ω', si(z0, 'Ω', 4), { symbol: 'Z₀', primary: true, solved: true }));
  results.push(
    item('m', 'Optimum miter', m * 100, '%', `${(m * 100).toFixed(1)} %`, { symbol: 'M', primary: true, note: 'of the corner diagonal' }),
    item('x', 'Cut depth along the diagonal', geo.x, 'm', fmtL(geo.x), { symbol: 'x = M·d', primary: true }),
    item('a', 'Chamfer along each outer edge', geo.a, 'm', fmtL(geo.a), { symbol: 'a = x√2', primary: true }),
    item('rest', 'Diagonal left at the corner', geo.rest, 'm', fmtL(geo.rest), { symbol: 'd − x', primary: true, note: `${((geo.rest / s.w) * 100).toFixed(0)} % of W` }),
    item('d', 'Corner diagonal', geo.d, 'm', fmtL(geo.d), { symbol: 'd = W√2', group: 'Geometry' }),
    item('cut', 'Length of the cut edge', geo.cut, 'm', fmtL(geo.cut), { symbol: '2x', group: 'Geometry' }),
    item('wh', 'Width / height', wh, '', wh.toPrecision(4), { symbol: 'W/H', group: 'Geometry' }),
  );
  if (s.solveFor !== 'z0') results.push(item('z0Line', 'Line impedance', z0, 'Ω', si(z0, 'Ω', 4), { symbol: 'Z₀', group: 'Geometry', note: 'target' }));
  const lcRows = (key: string, name: string, lc: { c: number; l: number }, g: { re: number; im: number }) => [
    item(`${key}C`, 'Shunt capacitance', lc.c, 'F', si(lc.c, 'F', 3), { symbol: 'C', group: name }),
    item(`${key}L`, 'Series inductance (each arm)', lc.l, 'H', si(lc.l, 'H', 3), { symbol: 'L', group: name }),
    item(`${key}Rl`, `Return loss at ${si(s.f, 'Hz')}`, rlDb(g), 'dB', `${rlDb(g).toFixed(1)} dB`, { symbol: 'RL', group: name, note: `|Γ| ${Math.hypot(g.re, g.im).toFixed(4)}` }),
  ];
  results.push(...lcRows('un', 'Unmitered bend', un, gUn), ...lcRows('mi', '50 % mitered bend', mi, gMi));
  if (un.l < 0) notes.push(`The unmitered bend’s fitted series inductance is negative here (W/H below ${WH_LNEG.un.toFixed(2)}): it is an excess over the fit’s reference planes, not a physical part.`);
  if (mi.l < 0) notes.push(`The 50 %-mitered bend’s fitted series inductance is negative here (W/H below ${WH_LNEG.mi.toFixed(2)}): an excess over the fit’s reference planes, not a physical part.`);
  notes.push('Douville–James measured the optimum miter as the cut that gave the lowest reflection; they report a VSWR below 1.1 for cuts within about 4 % of it. It does not depend on εr.', 'Bend equivalent circuits exist only for the unmitered and the 50 % mitered corner, not for the optimum miter.');
  return {
    calc: ID,
    ok: true,
    solveFor: s.solveFor,
    results,
    graphs: graphs(s, wh, m, z0),
    tables: [],
    warnings,
    notes,
    summary: `W/H ${wh.toPrecision(3)} · M ${(m * 100).toFixed(1)} % · Z₀ ${si(z0, 'Ω', 4)} on εr ${s.er}`,
    details: { geo, un, mi, gUn, gMi, z0 },
  };
}

function noLine(key: 'w' | 'h', z0: number, zLo: number, zHi: number): [string, ErrorDetailItem[]] {
  const name = key === 'w' ? 'trace width' : 'substrate height';
  const zMin = Math.min(zLo, zHi);
  const zMax = Math.max(zLo, zHi);
  const { lo, hi } = RANGE[key];
  const hiZ = z0 > zMax;
  const end = key === 'w' ? (hiZ ? 'below' : 'above') : hiZ ? 'above' : 'below';
  const lim = (key === 'w') === hiZ ? lo : hi;
  return [
    `A line impedance of ${si(z0, 'Ω', 4)} needs a ${name} ${end} ${si(lim, 'm')} ${key === 'w' ? 'on this substrate' : 'with this trace'}.`,
    [
      'A microstrip’s impedance falls as the trace gets wider compared with the substrate height, and as the permittivity rises (Hammerstad–Jensen).',
      `A ${name} from ${si(lo, 'm')} to ${si(hi, 'm')} gives ${si(zMin, 'Ω', 4)} to ${si(zMax, 'Ω', 4)}.`,
      hiZ ? 'Use a thicker substrate, a lower permittivity or a lower impedance.' : 'Use a thinner substrate, a higher permittivity or a higher impedance.',
    ],
  ];
}

function graphs(s: BendState, wh: number, m: number, z0: number): GraphSpec[] {
  const us = Array.from({ length: 161 }, (_, i) => 0.15 * (10 / 0.15) ** (i / 160));
  const fMax = Math.max(2 * s.f, 6e9);
  const fs = Array.from({ length: 201 }, (_, i) => (fMax * (i + 1)) / 201);
  const un = bendLC(s.w, s.h, s.er, false);
  const mi = bendLC(s.w, s.h, s.er, true);
  return [
    {
      id: 'miter',
      title: 'Optimum miter vs W/H',
      x: { label: 'W/H', unit: '', log: true },
      y: [{ id: 'm', label: 'Miter M', unit: '%', min: 40, max: 110 }],
      series: [
        { label: 'M (Douville–James)', x: us, y: us.map((u) => optimumMiter(u) * 100), width: 2.4 },
        { label: 'measured range', x: [0.25, 2.75], y: [40.5, 40.5], width: 5, color: '#2f7d4f', noReadout: true },
      ],
      hlines: [{ value: 100, label: 'cut reaches the inner corner', color: '#8b1e1e', dash: [6, 4] }],
      vlines: [{ value: wh, label: `W/H = ${wh.toPrecision(3)}`, color: '#9a8f7a', dash: [3, 3] }],
      markers: [{ x: wh, y: m * 100, label: `${(m * 100).toFixed(1)} %` }],
    },
    {
      id: 'reflection',
      title: 'Bend reflection vs frequency',
      x: { label: 'Frequency', unit: 'Hz' },
      y: [{ id: 'rl', label: 'Return loss', unit: 'dB', min: 0, max: 60 }],
      series: [
        { label: 'Unmitered', x: fs, y: fs.map((f) => Math.min(rlDb(bendS11(un, z0, f)), 80)), width: 2.2, color: '#8b1e1e' },
        { label: '50 % mitered', x: fs, y: fs.map((f) => Math.min(rlDb(bendS11(mi, z0, f)), 80)), width: 2.2, color: '#1f4e5f' },
      ],
      vlines: [{ value: s.f, label: `f = ${si(s.f, 'Hz')}`, color: '#9a8f7a', dash: [3, 3] }, ...(fMax > KJK.fhMax / s.h ? [{ value: KJK.fhMax / s.h, label: `fit limit ${si(KJK.fhMax / s.h, 'Hz', 2)}`, color: '#8b1e1e', dash: [2, 3] }] : [])],
      legend: 'below',
    },
  ];
}

export const def: CalcDef<BendState> = {
  id: ID,
  version: '0.1.0',
  method: 'Douville & James (1978) optimum miter M = 52 + 65·exp(−1.35 W/h) %; cut geometry x = M·W√2, a = x√2; Hammerstad–Jensen microstrip for W or H from Z₀ (Brent root finding); unmitered and 50 %-mitered bend T-equivalents (Qucs technical documentation, Kirschning–Jansen–Koster fits) for the reflection.',
  fields,
  defaults,
  solve: {
    default: 'w',
    analysis: 'z0',
    options: [
      { key: 'z0', label: 'Z₀ and miter from the width (analysis)' },
      { key: 'w', label: 'Trace width for a target Z₀' },
      { key: 'h', label: 'Substrate height for a target Z₀' },
    ],
  },
  compute,
  sync: (s) => {
    const m = MATERIALS[s.material];
    if (m && Math.abs(m.er - s.er) > 1e-9) s.material = 'Custom';
  },
  examples: [
    { id: 'default', label: '50 Ω bend on 1.6 mm FR-4 (2.4 GHz)', state: defaults() },
    { id: 'ro4350b', label: '50 Ω on 0.508 mm RO4350B at 10 GHz', state: { ...defaults(), z0: 50, h: 0.508e-3, material: 'RO4350B', er: 3.66, f: 10e9 } },
    { id: 'alumina', label: '50 Ω thin film on 0.635 mm alumina (W/H ≈ 1)', state: { ...defaults(), z0: 50, h: 0.635e-3, t: 5e-6, material: 'Alumina 99.6 %', er: 9.9, f: 10e9 } },
    { id: 'narrow-100', label: '100 Ω on 1.6 mm FR-4: narrow line, near the fit limit', state: { ...defaults(), z0: 100, f: 2.4e9 } },
    { id: 'analyse-wide', label: 'Analyse a 5 mm trace on 0.8 mm FR-4', state: { ...defaults(), solveFor: 'z0', w: 5e-3, h: 0.8e-3 } },
  ],
};
