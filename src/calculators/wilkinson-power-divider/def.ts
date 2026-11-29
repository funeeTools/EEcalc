/** Wilkinson power divider — calculator definition (inputs, report). DOM-free. */

import { type CalcDef, type CalcReport, type GraphSpec, type ResultItem, type TableSpec, InputError, errorReport } from '@/core/calc/types';
import { nearestE } from '@/core/eseries';
import type { FieldSpec } from '@/core/form/form';
import { si } from '@/core/units';
import { U_FREQ, U_LEN_PCB, U_THICK } from '@/core/unitsets';
import { MATERIALS } from '../microstrip/def';
import { type PhysLine, W_LO, lineZ, physLine } from './lines';
import { type WilkDesign, bands, design, hasTransformers, sAt, sweep } from './model';
import { abs, db } from './network';

const ID = 'rf/wilkinson-power-divider';

export interface WilkState {
  z0: number;
  /** P₃/P₂ in dB (0 = equal split) */
  ratioDb: number;
  outputs: 'z0' | 'direct';
  eseries: 'ideal' | 'E24' | 'E96';
  f0: number;
  f0Unit: string;
  rl: number;
  material: string;
  er: number;
  h: number;
  hUnit: string;
  t: number;
  tUnit: string;
}

export const defaults = (): WilkState => ({
  z0: 50,
  ratioDb: 0,
  outputs: 'z0',
  eseries: 'E24',
  f0: 2.4e9,
  f0Unit: 'GHz',
  rl: 20,
  material: 'FR-4 (generic)',
  er: 4.4,
  h: 1.6e-3,
  hUnit: 'mm',
  t: 35e-6,
  tUnit: 'µm',
});

const MAT_NAMES = Object.keys(MATERIALS);

const fields: FieldSpec[] = [
  {
    kind: 'section',
    title: 'Divider',
    fields: [
      { kind: 'number', key: 'z0', symbol: 'Z₀', label: 'System impedance', unit: 'Ω', min: 1, max: 1000, limitNote: 'The port impedance of the system the divider sits in, usually 50 Ω or 75 Ω; it must be a positive resistance.', help: 'Impedance of the input and output ports.' },
      { kind: 'number', key: 'ratioDb', symbol: 'P₃/P₂', label: 'Power split', suffix: 'dB', min: -15, max: 15, limitNote: 'At a 15 dB split the high-impedance arm is already 13.5 Z₀ (677 Ω in a 50 Ω system; a 10 dB split needs 5.9 Z₀), far beyond any printed line; for larger ratios use a coupler instead.', help: 'Power to port 3 over power to port 2, in dB. 0 dB is an equal split (−3.01 dB to each port); +4.77 dB sends three times the power to port 3.' },
      { kind: 'select', key: 'outputs', label: 'Unequal outputs', options: [{ value: 'z0', label: 'λ/4 transformers to Z₀' }, { value: 'direct', label: 'ports at R₂ and R₃' }], help: 'An unequal divider’s arms end in R₂ = Z₀·K and R₃ = Z₀/K. Add a quarter-wave transformer on each output to bring both to Z₀, or connect loads of R₂ and R₃ directly. Ignored for an equal split.' },
      { kind: 'select', key: 'eseries', label: 'Isolation resistor', options: [{ value: 'ideal', label: 'exact value' }, { value: 'E24', label: 'nearest E24 (5 %)' }, { value: 'E96', label: 'nearest E96 (1 %)' }], help: 'The response and isolation are computed with the resistor value chosen here.' },
    ],
  },
  {
    kind: 'section',
    title: 'Frequency',
    fields: [
      { kind: 'number', key: 'f0', symbol: 'f₀', label: 'Centre frequency', units: U_FREQ, unitKey: 'f0Unit', min: 1e3, max: 3e11, limitNote: 'The quarter-wave lines are sized for this frequency; it must be above 0.', help: 'Every line is a quarter wavelength long here.' },
      { kind: 'number', key: 'rl', symbol: 'RL', label: 'Return-loss target', suffix: 'dB', min: 3, max: 60, limitNote: 'A return loss below 3 dB is no match at all, and above 60 dB no real divider holds it over any band.', help: 'The bandwidth is where the input and output return losses and the isolation are all at least this. 20 dB (VSWR 1.22) is a common specification.' },
    ],
  },
  {
    kind: 'section',
    title: 'Substrate (microstrip)',
    fields: [
      {
        kind: 'select',
        key: 'material',
        label: 'Material preset',
        options: MAT_NAMES,
        apply: (v, s) => {
          const m = MATERIALS[v];
          if (m) s.er = m.er;
        },
        help: 'Fills εr with a typical design value. Check the fabricator’s stack-up.',
      },
      { kind: 'number', key: 'er', symbol: 'εᵣ', label: 'Relative permittivity', min: 1, max: 30, limitNote: 'The relative permittivity is 1 for air and higher for every laminate; above 30 the microstrip model is far outside its fitted range.' },
      { kind: 'number', key: 'h', symbol: 'H', label: 'Substrate height', units: U_LEN_PCB, unitKey: 'hUnit', min: 1e-5, max: 0.02, limitNote: 'The dielectric between the lines and the ground plane must have a thickness; laminates run from about 50 µm to a few millimetres.' },
      { kind: 'number', key: 't', symbol: 'T', label: 'Copper thickness', units: U_THICK, unitKey: 'tUnit', min: 0, max: 2e-4, limitNote: 'Copper cannot be thinner than nothing; above 200 µm the thin-strip thickness correction no longer applies.', help: '35 µm = 1 oz copper; 0 for an ideal thin strip.' },
    ],
  },
];

const NAME: Record<string, string> = { z0: 'System impedance', ratioDb: 'Power split', f0: 'Centre frequency', rl: 'Return-loss target', er: 'Relative permittivity', h: 'Substrate height', t: 'Copper thickness' };

const fmtL = (m: number) => si(m, 'm', 4);
const pct = (x: number) => `${(x * 100).toFixed(1)} %`;

export function compute(st: WilkState): CalcReport {
  try {
    return run(st);
  } catch (err) {
    return errorReport(ID, err);
  }
}

interface LineRow {
  id: string;
  name: string;
  z: number;
  line: PhysLine | null;
}

function run(s: WilkState): CalcReport {
  for (const k of Object.keys(NAME) as (keyof WilkState)[]) {
    const v = s[k];
    if (typeof v !== 'number' || !Number.isFinite(v)) throw new InputError(`${NAME[k]} is not a number.`, [`${NAME[k]} needs a finite number.`, 'The input boxes refuse such values; this happens only through the AI API or a damaged saved calculation. Enter a real value.']);
  }
  const ratio = 10 ** (s.ratioDb / 10);
  const d = design(s.z0, ratio);
  const tr = hasTransformers(d, s.outputs === 'z0');
  const rIso = s.eseries === 'ideal' ? d.r : nearestE(d.r, s.eseries);
  const warnings: string[] = [];
  const notes: string[] = [];

  // physical lines
  const lines: LineRow[] = [
    { id: '02', name: d.equal ? 'Arms (×2)' : 'Arm to port 2', z: d.z02, line: physLine('ms', d.z02, s.h, s.t, s.er, s.f0) },
  ];
  if (!d.equal) lines.push({ id: '03', name: 'Arm to port 3', z: d.z03, line: physLine('ms', d.z03, s.h, s.t, s.er, s.f0) });
  if (tr) {
    lines.push({ id: 'T2', name: 'Transformer, port 2', z: d.zt2, line: physLine('ms', d.zt2, s.h, s.t, s.er, s.f0) });
    lines.push({ id: 'T3', name: 'Transformer, port 3', z: d.zt3, line: physLine('ms', d.zt3, s.h, s.t, s.er, s.f0) });
  }
  lines.unshift({ id: 'feed', name: 'Port lines (Z₀)', z: s.z0, line: physLine('ms', s.z0, s.h, s.t, s.er, s.f0) });

  for (const l of lines) {
    if (!l.line) warnings.push(`${l.name}: no microstrip width between 1 µm and 1 m gives ${si(l.z, 'Ω', 4)} on this substrate. ${l.z > lineZ('ms', W_LO, s.h, s.t, s.er) ? 'Use a thicker or lower-permittivity substrate' : 'Use a thinner or higher-permittivity substrate'}, or a smaller split.`);
    else if (l.z > 150 || l.z < 20) warnings.push(`${l.name}: ${si(l.z, 'Ω', 4)} is outside the 20–150 Ω that microstrip makes well (W = ${fmtL(l.line.w)}). Etching tolerance will shift the impedance; consider a smaller split or another substrate.`);
    else if (l.line.ratio < 0.1 || l.line.ratio > 20) warnings.push(`${l.name}: W/H = ${l.line.ratio.toPrecision(3)} is far from usual layouts; check the line can be made.`);
  }

  // response at f₀ and bands
  const S0 = sAt(s.z0, d, 1, rIso, s.outputs === 'z0');
  const b = bands(s.z0, d, rIso, s.outputs === 'z0', s.rl);
  const inter = (() => {
    const all = [b.input, b.output, b.isolation];
    if (all.some((x) => !x)) return null;
    return { lo: Math.max(...all.map((x) => x!.lo)), hi: Math.min(...all.map((x) => x!.hi)) };
  })();
  const bwFrac = inter ? inter.hi - inter.lo : 0;
  const iso0 = -db(S0[1][2]);
  if (!inter) warnings.push(`The divider does not reach ${s.rl} dB return loss and isolation even at f₀ (isolation ${iso0.toFixed(1)} dB with R = ${si(rIso, 'Ω', 3)}). Use the exact resistor value, a finer E-series or a lower target.`);
  const hOverL = (s.h * s.f0 * Math.sqrt(s.er)) / 299_792_458;
  if (hOverL > 0.1) warnings.push(`The substrate is ${hOverL.toFixed(2)} wavelengths thick in the dielectric at f₀: the T-junction and the resistor pads are no longer small, and the ideal-line response is optimistic. Use a thinner substrate.`);
  const tr2 = d.equal ? 'equal split' : `${s.ratioDb > 0 ? 'port 3' : 'port 2'} gets ${Math.abs(s.ratioDb).toFixed(2)} dB more`;

  const line02 = lines.find((l) => l.id === '02')!.line;
  const line03 = (lines.find((l) => l.id === '03') ?? lines.find((l) => l.id === '02'))!.line;
  const item = (key: string, label: string, value: number | null, unit: string, display: string, extra: Partial<ResultItem> = {}): ResultItem => ({ key, label, value, unit, display, ...extra });
  const wTxt = (l: PhysLine | null) => (l ? `W = ${fmtL(l.w)}` : 'no microstrip width');
  const results: ResultItem[] = [
    item('z02', d.equal ? 'Arm impedance' : 'Arm impedance to port 2', d.z02, 'Ω', si(d.z02, 'Ω', 4), { symbol: 'Z₀₂', primary: true, note: d.equal ? `√2·Z₀ · ${wTxt(line02)}` : wTxt(line02) }),
  ];
  if (!d.equal) results.push(item('z03', 'Arm impedance to port 3', d.z03, 'Ω', si(d.z03, 'Ω', 4), { symbol: 'Z₀₃', primary: true, note: wTxt(line03) }));
  results.push(
    item('r', 'Isolation resistor', rIso, 'Ω', si(rIso, 'Ω', 4), { symbol: 'R', primary: true, note: s.eseries === 'ideal' ? `Z₀·(K + 1/K)` : `${s.eseries} · exact ${si(d.r, 'Ω', 4)}` }),
    item('len02', d.equal ? 'Arm length λ/4' : 'Arm length λ/4, port 2', line02 ? line02.quarter : null, 'm', line02 ? fmtL(line02.quarter) : '—', { symbol: 'ℓ', primary: true, note: line02 ? `εeff ${line02.eeff.toPrecision(4)} at ${si(s.f0, 'Hz')}` : 'no microstrip width' }),
    item('bw', `Bandwidth, RL ≥ ${s.rl} dB`, inter ? bwFrac * s.f0 : 0, 'Hz', inter ? si(bwFrac * s.f0, 'Hz', 3) : 'none', { symbol: 'BW', primary: true, note: inter ? `${pct(bwFrac)} · ${si(inter.lo * s.f0, 'Hz', 4)} – ${si(inter.hi * s.f0, 'Hz', 4)}` : 'target not met at f₀' }),
  );

  const g = (grp: string) => (x: ResultItem) => ({ ...x, group: grp });
  const split = [
    item('p2', 'Power to port 2', 10 * Math.log10(d.p2), 'dB', `${(10 * Math.log10(d.p2)).toFixed(3)} dB`, { symbol: 'P₂/P₁', note: pct(d.p2) }),
    item('p3', 'Power to port 3', 10 * Math.log10(d.p3), 'dB', `${(10 * Math.log10(d.p3)).toFixed(3)} dB`, { symbol: 'P₃/P₁', note: pct(d.p3) }),
    item('k', 'Voltage ratio K', d.k, '', d.k.toPrecision(5), { symbol: 'K', note: 'K² = P₃/P₂' }),
  ].map(g('Power split'));
  const ports = (d.equal
    ? [item('rPort', 'Output port impedance', s.z0, 'Ω', si(s.z0, 'Ω', 4), { symbol: 'R₂ = R₃' })]
    : [
        item('r2', 'Arm 2 load', d.r2, 'Ω', si(d.r2, 'Ω', 4), { symbol: 'R₂', note: 'Z₀·K' }),
        item('r3', 'Arm 3 load', d.r3, 'Ω', si(d.r3, 'Ω', 4), { symbol: 'R₃', note: 'Z₀/K' }),
        ...(tr
          ? [
              item('zt2', 'Transformer to port 2', d.zt2, 'Ω', si(d.zt2, 'Ω', 4), { symbol: 'Z_T2', note: `√(Z₀R₂) · ${wTxt(lines.find((l) => l.id === 'T2')!.line)}` }),
              item('zt3', 'Transformer to port 3', d.zt3, 'Ω', si(d.zt3, 'Ω', 4), { symbol: 'Z_T3', note: `√(Z₀R₃) · ${wTxt(lines.find((l) => l.id === 'T3')!.line)}` }),
            ]
          : []),
      ]
  ).map(g('Ports'));
  const dbs = (v: number) => `${v.toFixed(2)} dB`;
  const atF0 = [
    item('s21', 'Through to port 2', db(S0[1][0]), 'dB', dbs(db(S0[1][0])), { symbol: 'S₂₁' }),
    item('s31', 'Through to port 3', db(S0[2][0]), 'dB', dbs(db(S0[2][0])), { symbol: 'S₃₁' }),
    item('iso', 'Isolation 2–3', iso0, 'dB', iso0 > 150 ? '> 150 dB (ideal)' : dbs(iso0), { symbol: '−S₂₃', note: `with R = ${si(rIso, 'Ω', 4)}` }),
    item('rlOut', 'Output return loss (worst)', Math.min(-db(S0[1][1]), -db(S0[2][2])), 'dB', Math.min(-db(S0[1][1]), -db(S0[2][2])) > 150 ? '> 150 dB (ideal)' : dbs(Math.min(-db(S0[1][1]), -db(S0[2][2]))), { symbol: 'RL₂,₃' }),
  ].map(g(`At f₀ = ${si(s.f0, 'Hz')}`));
  const band = (key: string, label: string, bb: ReturnType<typeof bands>['input']) =>
    item(key, label, bb ? (bb.hi - bb.lo) * s.f0 : 0, 'Hz', bb ? `${pct(bb.hi - bb.lo)} (${si(bb.lo * s.f0, 'Hz', 4)} – ${si(bb.hi * s.f0, 'Hz', 4)})` : 'not met at f₀', { group: `Bandwidth for ${s.rl} dB` });
  const bandRows = [band('bwIn', 'Input match', b.input), band('bwOut', 'Output match', b.output), band('bwIso', 'Isolation', b.isolation)];

  const table: TableSpec = {
    id: 'lines',
    title: 'Microstrip lines',
    columns: [
      { key: 'line', label: 'Line', align: 'left' },
      { key: 'z', label: 'Z', unit: 'Ω' },
      { key: 'w', label: 'Width W', unit: 'm' },
      { key: 'wh', label: 'W/H' },
      { key: 'eeff', label: 'εeff(f₀)' },
      { key: 'len', label: 'λ/4 length', unit: 'm' },
    ],
    rows: lines.map((l) => ({ line: l.name, z: l.z, w: l.line?.w ?? null, wh: l.line?.ratio ?? null, eeff: l.line?.eeff ?? null, len: l.id === 'feed' ? null : l.line?.quarter ?? null })),
    display: lines.map((l) => ({ line: l.name, z: si(l.z, 'Ω', 4), w: l.line ? fmtL(l.line.w) : '—', wh: l.line ? l.line.ratio.toPrecision(3) : '—', eeff: l.line ? l.line.eeff.toPrecision(4) : '—', len: l.id === 'feed' ? 'any' : l.line ? fmtL(l.line.quarter) : '—' })),
    note: 'Hammerstad–Jensen widths with Kirschning–Jansen εeff at f₀. Each λ/4 length is for its own width; the port lines may be any length.',
  };

  notes.push(
    'The response is the exact solution of ideal lossless lines and an ideal resistor; the T-junction, the resistor pads, line loss and dispersion across the band are not included.',
    'For an unequal split the line lengths differ because each width has its own εeff: keep each arm λ/4 at its own εeff.',
  );
  if (!d.equal && !tr) notes.push(`Ports 2 and 3 are referenced to R₂ = ${si(d.r2, 'Ω', 4)} and R₃ = ${si(d.r3, 'Ω', 4)}: a Z₀ load there is mismatched.`);

  return {
    calc: ID,
    ok: true,
    results: [...results, ...split, ...ports, ...atF0, ...bandRows],
    graphs: graphs(s, d, rIso, inter),
    tables: [table],
    warnings,
    notes,
    summary: `${tr2} · Z₀ ${si(s.z0, 'Ω', 4)} · λ/4 at ${si(s.f0, 'Hz')} · ${tr ? 'λ/4 output transformers' : d.equal ? 'equal split' : 'outputs at R₂, R₃'}`,
    details: { design: d, rIso, transformers: tr, lines, bands: b, band: inter, s0: S0.map((r) => r.map((c) => ({ mag: abs(c), db: db(c) }))) },
  };
}

function graphs(s: WilkState, d: WilkDesign, rIso: number, inter: { lo: number; hi: number } | null): GraphSpec[] {
  const n = 281;
  const xs = Array.from({ length: n }, (_, i) => 0.3 + (1.4 * i) / (n - 1));
  const sw = sweep(s.z0, d, rIso, s.outputs === 'z0', xs);
  const fs = xs.map((x) => x * s.f0);
  const clip = (a: number[]) => a.map((v) => Math.max(v, -70));
  const series = [
    { label: 'S₁₁ input', x: fs, y: clip(sw.s11), width: 2.2, color: '#1f4e5f' },
    { label: d.equal ? 'S₂₁ = S₃₁' : 'S₂₁ to port 2', x: fs, y: clip(sw.s21), width: 2, color: '#2f7d4f' },
    ...(d.equal ? [] : [{ label: 'S₃₁ to port 3', x: fs, y: clip(sw.s31), width: 2, color: '#4f8a8b', dash: [6, 3] }]),
    { label: 'S₂₃ isolation', x: fs, y: clip(sw.s23), width: 2, color: '#c47b17' },
    { label: d.equal ? 'S₂₂ = S₃₃' : 'S₂₂ output 2', x: fs, y: clip(sw.s22), width: 1.6, color: '#6b5b95' },
    ...(d.equal ? [] : [{ label: 'S₃₃ output 3', x: fs, y: clip(sw.s33), width: 1.6, color: '#9a8f7a', dash: [4, 3] }]),
  ];
  const vl = [{ value: s.f0, label: `f₀ = ${si(s.f0, 'Hz')}`, color: '#9a8f7a', dash: [3, 3] }];
  if (inter && inter.lo > 0.3 && inter.hi < 1.7) vl.push({ value: inter.lo * s.f0, label: '', color: '#8b1e1e', dash: [2, 3] }, { value: inter.hi * s.f0, label: '', color: '#8b1e1e', dash: [2, 3] });
  return [
    {
      id: 'sparams',
      title: 'S-parameters vs frequency',
      x: { label: 'Frequency', unit: 'Hz' },
      y: [{ id: 'db', label: 'Magnitude', unit: 'dB', min: -60, max: 0 }],
      series,
      hlines: [{ value: -s.rl, label: `−${s.rl} dB target`, color: '#8b1e1e', dash: [6, 4] }],
      vlines: vl,
      legend: 'below',
    },
  ];
}

export const def: CalcDef<WilkState> = {
  id: ID,
  version: '0.1.0',
  method: 'Pozar, Microwave Engineering 4e §7.3 for the equal and unequal Wilkinson design; exact nodal analysis of the ideal lossless 3-port for S-parameters and bandwidth; Hammerstad–Jensen microstrip widths with Kirschning–Jansen εeff(f₀) for the λ/4 lengths.',
  fields,
  defaults,
  compute,
  sync: (s) => {
    const m = MATERIALS[s.material];
    if (m && Math.abs(m.er - s.er) > 1e-9) s.material = 'Custom';
  },
  examples: [
    { id: 'default', label: 'Equal split, 50 Ω, 2.4 GHz on 1.6 mm FR-4', state: defaults() },
    { id: 'pozar-7-4', label: 'Pozar ex. 7.4: P₃/P₂ = 1/3, 50 Ω (ports at R₂, R₃)', state: { ...defaults(), ratioDb: 10 * Math.log10(1 / 3), outputs: 'direct', eseries: 'ideal', f0: 1e9, f0Unit: 'GHz' } },
    { id: 'unequal-2to1', label: '2:1 split with output transformers, RO4350B, 5.8 GHz', state: { ...defaults(), ratioDb: 10 * Math.log10(2), outputs: 'z0', eseries: 'E96', f0: 5.8e9, material: 'RO4350B', er: 3.66, h: 0.508e-3 } },
    { id: 'catv-75', label: '75 Ω equal split at 600 MHz (cable TV)', state: { ...defaults(), z0: 75, f0: 600e6, f0Unit: 'MHz', rl: 25 } },
    { id: 'big-split', label: '10 dB split: arm impedance beyond microstrip', state: { ...defaults(), ratioDb: 10, outputs: 'z0', eseries: 'E24', material: 'RO4003C', er: 3.55, h: 0.813e-3, f0: 2.4e9 } },
  ],
};
