/** Coplanar waveguide — calculator definition (inputs, solve-for, report). DOM-free. */

import { invert } from '@/core/calc/solve';
import { type CalcDef, type CalcReport, type GraphSpec, type ResultItem, InputError, errorReport, failReport } from '@/core/calc/types';
import type { FieldSpec } from '@/core/form/form';
import { si } from '@/core/units';
import { U_FREQ, U_LEN_PCB, U_THICK } from '@/core/unitsets';
import { MATERIALS } from '../controlled-impedance/def';
import { C0, type CpwGeom, type CpwKind, alphaDielectric, analyse, fTE1 } from './model';

export const ID = 'rf/coplanar-waveguide';
const NP_DB = 20 / Math.LN10;

export interface CpwState {
  solveFor: 'z0' | 'w' | 'g' | 'h';
  kind: CpwKind;
  z0: number;
  w: number;
  wUnit: string;
  g: number;
  gUnit: string;
  material: string;
  er: number;
  h: number;
  hUnit: string;
  t: number;
  tUnit: string;
  tanD: number;
  cover: boolean;
  hc: number;
  hcUnit: string;
  f: number;
  fUnit: string;
}

export const defaults = (): CpwState => ({
  solveFor: 'z0',
  kind: 'cpwg',
  z0: 50,
  w: 0.9e-3,
  wUnit: 'mm',
  g: 0.3e-3,
  gUnit: 'mm',
  material: 'RO4350B',
  er: 3.66,
  h: 0.508e-3,
  hUnit: 'mm',
  t: 35e-6,
  tUnit: 'µm',
  tanD: 0.0037,
  cover: false,
  hc: 2e-3,
  hcUnit: 'mm',
  f: 10e9,
  fUnit: 'GHz',
});

export const LIM = { len: [1e-6, 0.05] as [number, number] };
const NAME: Record<string, string> = { z0: 'Characteristic impedance', w: 'Strip width', g: 'Gap', h: 'Substrate height', er: 'Relative permittivity', t: 'Copper thickness', tanD: 'Loss tangent', hc: 'Cover height', f: 'Frequency' };

const fields: FieldSpec[] = [
  {
    kind: 'section',
    title: 'Line',
    fields: [
      {
        kind: 'select',
        key: 'kind',
        label: 'Structure',
        options: [
          { value: 'cpwg', label: 'Grounded CPW (conductor-backed)' },
          { value: 'cpw', label: 'CPW (no ground plane below)' },
        ],
        apply: (_v, s) => {
          if (s.solveFor !== 'z0') s.solveFor = 'z0';
        },
        help: 'Grounded CPW has a ground plane under the substrate, stitched to the top grounds by vias (the usual PCB form). Plain CPW has nothing below the substrate (thin-film, MMIC, probe structures).',
      },
      { kind: 'number', key: 'z0', symbol: 'Z₀', label: 'Characteristic impedance', unit: 'Ω', solvable: true, min: 1, max: 1000, limitNote: 'Planar lines reach roughly 10–200 Ω; 1–1000 Ω covers every geometry this page accepts.', help: 'Calculated, or the target when you solve for W, G or h.' },
      { kind: 'number', key: 'w', symbol: 'W', label: 'Strip width', units: U_LEN_PCB, unitKey: 'wUnit', solvable: true, min: LIM.len[0], max: LIM.len[1], limitNote: 'The strip must have a width; 1 µm (thin film) to 50 mm covers real CPW.', help: 'Width of the centre conductor.' },
      { kind: 'number', key: 'g', symbol: 'G', label: 'Gap', units: U_LEN_PCB, unitKey: 'gUnit', solvable: true, min: LIM.len[0], max: LIM.len[1], limitNote: 'A gap of zero would short the strip to ground; 1 µm to 50 mm covers real CPW.', help: 'Edge-to-edge spacing from the strip to each coplanar ground (both sides equal).' },
    ],
  },
  {
    kind: 'section',
    title: 'Substrate',
    fields: [
      {
        kind: 'select',
        key: 'material',
        label: 'Material',
        options: Object.keys(MATERIALS),
        apply: (v, s) => {
          const e = MATERIALS[v];
          if (e != null) s.er = e;
        },
        help: 'Design Dk of common laminates (manufacturer data, about 1–10 GHz). Check your laminate’s datasheet at your frequency.',
      },
      { kind: 'number', key: 'er', symbol: 'εᵣ', label: 'Relative permittivity', min: 1, max: 100, limitNote: 'No dielectric has a permittivity below that of vacuum (1).' },
      { kind: 'number', key: 'h', symbol: 'h', label: 'Substrate height', units: U_LEN_PCB, unitKey: 'hUnit', solvable: true, min: LIM.len[0], max: LIM.len[1], limitNote: 'The substrate needs a thickness; 1 µm to 50 mm covers films to thick boards.', help: 'Dielectric thickness between the top metal and the ground plane (grounded CPW) or the bottom of the board (plain CPW).' },
      { kind: 'number', key: 't', symbol: 't', label: 'Copper thickness', units: U_THICK, unitKey: 'tUnit', min: 0, max: 1e-3, limitNote: 'A metal thickness is 0 (ideal) or more; above 1 mm the strip is a bar, not a printed line.', help: '35 µm = 1 oz copper. 0 gives the zero-thickness conformal-mapping result.' },
      { kind: 'number', key: 'tanD', symbol: 'tan δ', label: 'Loss tangent', min: 0, max: 0.5, limitNote: 'A loss tangent is 0 (lossless) or more; even lossy FR-4 is about 0.02.', help: 'Only used for the dielectric loss.' },
    ],
  },
  {
    kind: 'section',
    title: 'Options',
    fields: [
      { kind: 'toggle', key: 'cover', label: 'Metal cover above', on: 'Yes', off: 'No', help: 'A shield lid or enclosure wall parallel to the board, air between. It lowers Z₀ once it is closer than a few gap widths.' },
      { kind: 'number', key: 'hc', symbol: 'h_c', label: 'Cover height', units: U_LEN_PCB, unitKey: 'hcUnit', min: LIM.len[0], max: 1, visible: (_s, r) => !!r.cover, limitNote: 'The cover must sit above the metal; 1 µm to 1 m.', help: 'Height of the cover above the top metal.' },
      { kind: 'number', key: 'f', symbol: 'f', label: 'Frequency', units: U_FREQ, unitKey: 'fUnit', min: 1, max: 1e12, limitNote: 'A wavelength needs a frequency above 0 Hz.', help: 'Sets the wavelength and the dielectric loss; Z₀ and εeff are quasi-static.' },
    ],
  },
];

const fLen = (m: number) => si(m, 'm', 4);
const item = (key: string, label: string, value: number, unit: string, display: string, extra: Partial<ResultItem> = {}): ResultItem => ({ key, label, value, unit, display, ...extra });

export const geomOf = (s: CpwState): CpwGeom => ({ kind: s.kind, w: s.w, g: s.g, h: s.h, t: s.t, er: s.er, hc: s.cover ? s.hc : null });

const Z_IS = 'A coplanar line’s impedance is set by the ratio of the strip width to the strip-plus-gaps width, by the substrate under it and, for grounded CPW, by how close the ground plane below is:';
const Z_EQ = { eq: 'Z₀ = η₀ / √(C·C_air),  k = W / (W + 2G)' };

export function compute(st: CpwState): CalcReport {
  try {
    return run(st);
  } catch (err) {
    return errorReport(ID, err);
  }
}

function run(st: CpwState): CalcReport {
  const s: CpwState = { ...st };
  if (s.kind !== 'cpw' && s.kind !== 'cpwg') throw new InputError('The structure must be grounded CPW or CPW.', ['Choose one of the two structures.']);
  for (const k of ['z0', 'w', 'g', 'h', 'er', 't', 'tanD', 'hc', 'f'] as const) {
    if (k === s.solveFor) continue;
    const v = s[k] as number;
    if (typeof v !== 'number' || !Number.isFinite(v)) throw new InputError(`${NAME[k]} is not a number.`, [`${NAME[k]} needs a finite number, such as 0.25m, 3.66 or 10G.`]);
    const zeroOk = k === 't' || k === 'tanD';
    if (k === 'er' ? v < 1 : zeroOk ? v < 0 : !(v > 0)) throw new InputError(k === 'er' ? `Relative permittivity (${+v.toPrecision(4)}) cannot be less than 1.` : `${NAME[k]} must be ${zeroOk ? '0 or more' : 'more than 0'}.`, [Z_IS, Z_EQ, k === 'er' ? 'Vacuum and air have εr = 1; every dielectric is higher.' : `Enter a positive ${NAME[k].toLowerCase()}.`]);
  }

  const solve = s.solveFor;
  if (solve === 'h' && s.kind === 'cpw' && !(s.er > 1 + 1e-9))
    return failReport(ID, 'With a relative permittivity of 1 the substrate is air, so its height does not change the impedance of plain CPW.', [
      Z_IS,
      Z_EQ,
      'Without a ground plane below, the substrate only matters through its permittivity. With εr = 1 it is the same as air, so every height gives the same Z₀ (with or without a cover above) and no height can be solved for.',
      'To fix it, enter the substrate’s real permittivity, or solve for the strip width or the gap instead.',
    ], { solveFor: solve });
  if (solve === 'w' || solve === 'g' || solve === 'h') {
    const zAt = (x: number) => analyse({ ...geomOf(s), [solve]: x }).z0;
    const [lo, hi] = LIM.len;
    const inv = invert(zAt, s.z0, { lo, hi, log: true, samples: 160 });
    if (!inv.ok) {
      const zLo = zAt(lo);
      const zHi = zAt(hi);
      const zMin = Math.min(zLo, zHi);
      const zMax = Math.max(zLo, zHi);
      const tooHigh = s.z0 > zMax;
      const what = solve === 'w' ? 'strip width' : solve === 'g' ? 'gap' : 'substrate height';
      const dir = solve === 'w' ? (tooHigh ? 'a wider gap' : 'a narrower gap') : solve === 'g' ? (tooHigh ? 'a narrower strip' : 'a wider strip') : tooHigh ? 'a wider gap or a narrower strip' : 'a narrower gap or a wider strip';
      return failReport(ID, `The target impedance (${si(s.z0, 'Ω', 4)}) is ${tooHigh ? 'above' : 'below'} what any ${what} gives here (${si(tooHigh ? zMax : zMin, 'Ω', 4)} at ${fLen(tooHigh === (zHi > zLo) ? hi : lo)}).`, [
        Z_IS,
        Z_EQ,
        `With the other dimensions fixed, the ${what} can move Z₀ only between ${si(zMin, 'Ω', 4)} and ${si(zMax, 'Ω', 4)} over the range this page accepts (${si(lo, 'm')} to ${si(hi, 'm')}).`,
        `To fix it, change the target or use ${dir}.`,
      ], { solveFor: solve });
    }
    s[solve] = inv.roots[0];
  }

  const o = analyse(geomOf(s));
  if (solve === 'z0') s.z0 = o.z0;
  const lambda0 = C0 / s.f;
  const lambdaG = lambda0 / Math.sqrt(o.epsEff);
  const vp = C0 / Math.sqrt(o.epsEff);
  const cPer = Math.sqrt(o.epsEff) / (C0 * o.z0);
  const lPer = (o.z0 * Math.sqrt(o.epsEff)) / C0;
  const ad = alphaDielectric(s.f, s.er, o.epsEff, s.tanD) * NP_DB;
  const fte = s.kind === 'cpwg' ? fTE1(s.h, s.er) : NaN;

  const warnings: string[] = [];
  const notes: string[] = [];
  if (s.kind === 'cpwg' && s.g > 1.5 * s.h) warnings.push(`The gap (${fLen(s.g)}) is more than 1.5× the substrate height: the field runs mostly to the plane below, the line is close to a microstrip, and this model reads high (about +2 % at G = 1.5h, +5 % at G = 3h against a field solver). Narrow the gap or check with a field solver.`);
  if (s.t > 0.5 * s.g) warnings.push(`The copper (${fLen(s.t)}) is thick compared with the gap (${fLen(s.g)}): the side-wall term that models the thickness gets rough. Expect Z₀ a few per cent off; a field solver is better here.`);
  if (s.kind === 'cpwg' && Number.isFinite(fte) && s.f >= fte) warnings.push(`${si(s.f, 'Hz', 3)} is above the TE₁ surface-wave cutoff of this substrate (${si(fte, 'Hz', 3)}): the line disperses and power can leak into the substrate. Use a thinner substrate.`);
  if (s.kind === 'cpwg') notes.push('Grounded CPW also carries a parallel-plate mode between the top grounds and the plane below; stitch the grounds with vias at well under a quarter wavelength apart along the line.');
  else if (s.h < s.w + 2 * s.g) notes.push(`The substrate is thinner than the strip plus gaps (${fLen(s.w + 2 * s.g)}): whatever sits under the board (a metal case, a bench) now affects Z₀. Grounded CPW models a metal underside.`);
  notes.push('Quasi-static conformal mapping: no dispersion, coplanar grounds wide (several times W + 2G) and at the same potential, both gaps equal.');

  const solved = s.solveFor;
  const results: ResultItem[] = [];
  const solvedItem = (k: 'w' | 'g' | 'h', label: string, sym: string) => item(k, label, s[k], 'm', fLen(s[k]), { symbol: sym, solved: true, primary: true, note: `${(s[k] / 25.4e-6).toFixed(2)} mil` });
  if (solved === 'w') results.push(solvedItem('w', 'Strip width', 'W'));
  if (solved === 'g') results.push(solvedItem('g', 'Gap', 'G'));
  if (solved === 'h') results.push(solvedItem('h', 'Substrate height', 'h'));
  results.push(item('z0', 'Characteristic impedance', o.z0, 'Ω', si(o.z0, 'Ω', 4), { symbol: 'Z₀', solved: solved === 'z0', primary: true, note: solved === 'z0' ? `k = ${(s.w / (s.w + 2 * s.g)).toFixed(4)}` : 'target' }));
  results.push(item('epsEff', 'Effective permittivity', o.epsEff, '', o.epsEff.toFixed(4), { symbol: 'ε_eff', primary: true, note: `filling factor q = ${o.q.toFixed(3)}` }));
  results.push(item('lambdaG', `Wavelength at ${si(s.f, 'Hz', 3)}`, lambdaG, 'm', fLen(lambdaG), { symbol: 'λ_g', primary: true, note: `λ/4 = ${fLen(lambdaG / 4)}` }));
  results.push(item('delay', 'Delay', 1 / vp, 's/m', `${(1e12 / vp / 1000).toPrecision(4)} ps/mm`, { symbol: 't_pd', primary: true }));
  const gL = 'Line';
  results.push(item('zAir', 'Z₀ with air only', o.zAir, 'Ω', si(o.zAir, 'Ω', 4), { symbol: 'Z₀,air', group: gL }));
  results.push(item('vf', 'Velocity factor', 1 / Math.sqrt(o.epsEff), '', (1 / Math.sqrt(o.epsEff)).toFixed(4), { symbol: 'VF', group: gL }));
  results.push(item('cPer', 'Capacitance per metre', cPer, 'F/m', `${si(cPer, 'F', 4)}/m`, { symbol: "C'", group: gL }));
  results.push(item('lPer', 'Inductance per metre', lPer, 'H/m', `${si(lPer, 'H', 4)}/m`, { symbol: "L'", group: gL }));
  results.push(item('span', 'Strip + both gaps', s.w + 2 * s.g, 'm', fLen(s.w + 2 * s.g), { symbol: 'W+2G', group: gL, note: 'opening in the ground copper' }));
  const gX = `Loss and limits at ${si(s.f, 'Hz', 3)}`;
  results.push(item('alphaD', 'Dielectric loss', ad, 'dB/m', `${(ad / 100).toPrecision(3)} dB/cm`, { symbol: 'α_d', group: gX, note: `per λ_g: ${(ad * lambdaG).toPrecision(3)} dB; conductor loss not included` }));
  if (s.kind === 'cpwg' && Number.isFinite(fte)) results.push(item('fTE1', 'TE₁ surface-wave cutoff', fte, 'Hz', si(fte, 'Hz', 4), { symbol: 'f_TE1', group: gX, tone: s.f >= fte ? 'fail' : '', note: 'grounded slab, c/(4h√(εr−1))' }));
  const pc = (x: number) => `${((x / (o.cTop + o.cWall + o.cBot)) * 100).toFixed(1)} %`;
  const gC = 'Where the capacitance is';
  results.push(item('shareTop', s.cover ? 'Above (air, to the cover)' : 'Above (air)', o.cTop, '', pc(o.cTop), { group: gC }));
  if (o.cWall > 0) results.push(item('shareWall', 'Gap side walls (air)', o.cWall, '', pc(o.cWall), { group: gC }));
  results.push(item('shareBot', s.kind === 'cpwg' ? 'Below (substrate to the plane)' : 'Below (substrate and air)', o.cBot, '', pc(o.cBot), { group: gC }));

  return {
    calc: ID,
    ok: true,
    solveFor: solved,
    results,
    graphs: graphs(s, o.z0),
    tables: [],
    warnings,
    notes,
    summary: `${s.kind === 'cpwg' ? 'Grounded CPW' : 'CPW'} · W ${fLen(s.w)} · G ${fLen(s.g)} · h ${fLen(s.h)} · εr ${+s.er.toPrecision(4)}${s.cover ? ` · cover ${fLen(s.hc)}` : ''}`,
    details: { ...o, fTE1: fte, solved: { w: s.w, g: s.g, h: s.h, z0: o.z0 } },
  };
}

function logspace(a: number, b: number, n: number): number[] {
  return Array.from({ length: n }, (_, i) => a * (b / a) ** (i / (n - 1)));
}

function graphs(s: CpwState, z0: number): GraphSpec[] {
  const gs = [...logspace(Math.max(s.g / 20, 1e-6), Math.min(s.g * 20, 0.05), 160), s.g].sort((a, b) => a - b);
  const g0 = geomOf(s);
  const zOf = (kind: CpwKind, g: number) => analyse({ ...g0, kind, g });
  const mine = gs.map((g) => zOf(s.kind, g));
  const other: CpwKind = s.kind === 'cpwg' ? 'cpw' : 'cpwg';
  const theirs = gs.map((g) => zOf(other, g));
  const label = (k: CpwKind) => (k === 'cpwg' ? 'Grounded CPW' : 'CPW');
  return [
    {
      id: 'z0-vs-g',
      title: 'Z₀ vs gap',
      subtitle: `W = ${fLen(s.w)}, h = ${fLen(s.h)}`,
      x: { label: 'Gap G', unit: 'm', log: true },
      y: [{ id: 'z', label: 'Z₀', unit: 'Ω' }],
      series: [
        { label: label(s.kind), x: gs, y: mine.map((r) => r.z0), axis: 'z', width: 2.2 },
        { label: label(other), x: gs, y: theirs.map((r) => r.z0), axis: 'z', color: '#9a8f7a', width: 1.3, dash: [5, 3] },
      ],
      hlines: [{ value: z0, label: `Z₀ = ${si(z0, 'Ω', 4)}`, axis: 'z', color: '#9a8f7a', dash: [3, 3] }],
      vlines: [{ value: s.h, label: 'G = h', color: '#c47b17', dash: [2, 4], width: 1 }],
      markers: [{ x: s.g, y: z0, axis: 'z', label: si(z0, 'Ω', 3) }],
    },
    {
      id: 'eps-vs-g',
      title: 'εeff vs gap',
      x: { label: 'Gap G', unit: 'm', log: true },
      y: [{ id: 'e', label: 'ε_eff', unit: '' }],
      series: [
        { label: label(s.kind), x: gs, y: mine.map((r) => r.epsEff), axis: 'e', width: 2.2 },
        { label: label(other), x: gs, y: theirs.map((r) => r.epsEff), axis: 'e', color: '#9a8f7a', width: 1.3, dash: [5, 3] },
      ],
      hlines: [
        { value: s.er, label: `εr = ${+s.er.toPrecision(4)}`, axis: 'e', color: '#8b1e1e', dash: [5, 4] },
        { value: (s.er + 1) / 2, label: '(εr + 1)/2', axis: 'e', color: '#9a8f7a', dash: [2, 3] },
      ],
      markers: [{ x: s.g, y: analyse(g0).epsEff, axis: 'e' }],
    },
  ];
}

export const def: CalcDef<CpwState> = {
  id: ID,
  version: '0.1.0',
  method:
    'Quasi-static conformal mapping with exact K(k)/K(k′) (AGM): Wen 1969 (k = W/(W+2G)), Ghione & Naldi 1983/1984 (finite substrate, conductor backing) and 1987 (upper shield), Simons, Coplanar Waveguide Circuits, Components, and Systems, ch. 2; copper thickness as the gap side-wall parallel-plate capacitance (same as the controlled-impedance CPWG model); dielectric loss from the filling factor (Pozar eq. 3.198); W, G or h solved by bracketing + Brent on the one forward model.',
  fields,
  defaults,
  solve: {
    default: 'z0',
    analysis: 'z0',
    options: [
      { key: 'z0', label: 'Z₀ from the geometry (analysis)' },
      { key: 'w', label: 'Strip width W for a target Z₀' },
      { key: 'g', label: 'Gap G for a target Z₀' },
      { key: 'h', label: 'Substrate height h for a target Z₀' },
    ],
  },
  compute,
  sync: (s) => {
    const e = MATERIALS[s.material];
    if (e != null && Math.abs(e - s.er) > 1e-9) s.material = 'Custom';
  },
  examples: [
    { id: 'gcpw-4350', label: 'Grounded CPW on 0.508 mm RO4350B, 1 oz', state: defaults() },
    { id: 'gcpw-fr4-gap', label: 'Design: 50 Ω grounded CPW on 1.6 mm FR-4, W 1.0 mm → G', state: { solveFor: 'g', kind: 'cpwg', z0: 50, w: 1.0e-3, g: 0.2e-3, material: 'FR-4 (generic)', er: 4.4, h: 1.6e-3, t: 35e-6, tanD: 0.02, cover: false, f: 2.4e9, fUnit: 'GHz' } },
    { id: 'cpw-alumina', label: 'Design: 50 Ω CPW on 0.635 mm alumina, 3 µm gold, G 0.1 mm → W', state: { solveFor: 'w', kind: 'cpw', z0: 50, w: 0.2e-3, g: 0.1e-3, material: 'Alumina 99.6 %', er: 9.9, h: 0.635e-3, t: 3e-6, tUnit: 'µm', tanD: 0.0001, cover: false, f: 20e9, fUnit: 'GHz' } },
    { id: 'thick-sub', label: 'CPW on a thick substrate: εeff → (εr + 1)/2', state: { solveFor: 'z0', kind: 'cpw', w: 0.1e-3, g: 0.06e-3, wUnit: 'mm', gUnit: 'mm', material: 'Custom', er: 12.9, h: 10e-3, t: 0, tanD: 0, cover: false, f: 10e9, fUnit: 'GHz' } },
    { id: 'lid', label: 'Grounded CPW under a shield lid 0.5 mm above', state: { ...defaults(), cover: true, hc: 0.5e-3 } },
  ],
};
