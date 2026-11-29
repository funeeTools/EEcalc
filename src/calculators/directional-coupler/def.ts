/** Directional coupler (coupled-line and branch-line) — calculator definition. DOM-free. */

import { type CalcDef, type CalcReport, type ErrorDetailItem, type GraphSpec, type ResultItem, InputError, errorReport, failReport } from '@/core/calc/types';
import type { FieldSpec } from '@/core/form/form';
import { si } from '@/core/units';
import { U_FREQ, U_LEN_PCB, U_THICK } from '@/core/unitsets';
import { MATERIALS } from '../microstrip/def';
import { TB_MAX } from '../stripline-diff/model';
import { type PhysLine, W_LO, lineZ, physLine } from '../wilkinson-power-divider/lines';
import { db } from '../wilkinson-power-divider/network';
import { type EvenOdd, type FourPort, RANGE, type Structure, abs, branchArms, branchResponse, coupledLength, coupledResponse, evenOddFor, pair, phaseDeg, synthesize } from './model';

const ID = 'rf/directional-coupler';

export interface CouplerState {
  type: 'coupled' | 'branch';
  solveFor: 'ws' | 'c';
  z0: number;
  c: number;
  f0: number;
  f0Unit: string;
  structure: Structure;
  w: number;
  wUnit: string;
  s: number;
  sUnit: string;
  wa: number;
  waUnit: string;
  wb: number;
  wbUnit: string;
  material: string;
  er: number;
  h: number;
  hUnit: string;
  b: number;
  bUnit: string;
  t: number;
  tUnit: string;
}

export const defaults = (): CouplerState => ({
  type: 'coupled',
  solveFor: 'ws',
  z0: 50,
  c: 20,
  f0: 2.4e9,
  f0Unit: 'GHz',
  structure: 'ms',
  w: 1.5e-3,
  wUnit: 'mm',
  s: 0.5e-3,
  sUnit: 'mm',
  wa: 1e-3,
  waUnit: 'mm',
  wb: 1e-3,
  wbUnit: 'mm',
  material: 'RO4350B',
  er: 3.66,
  h: 0.762e-3,
  hUnit: 'mm',
  b: 1.6e-3,
  bUnit: 'mm',
  t: 35e-6,
  tUnit: 'µm',
});

const coupled = (r: Record<string, any>) => r.type === 'coupled';

const fields: FieldSpec[] = [
  {
    kind: 'section',
    title: 'Coupler',
    fields: [
      {
        kind: 'select',
        key: 'type',
        label: 'Type',
        options: [{ value: 'coupled', label: 'Coupled-line λ/4' }, { value: 'branch', label: 'Branch-line (90° hybrid)' }],
        structural: true,
        help: 'Coupled-line: two parallel lines a quarter wave long; loose coupling (10–30 dB), broadband, the coupled port is at the input end. Branch-line: a square of four λ/4 lines; tight coupling (3 dB hybrid), narrow band, outputs 90° apart.',
      },
      { kind: 'number', key: 'z0', symbol: 'Z₀', label: 'System impedance', unit: 'Ω', min: 1, max: 500, limitNote: 'The port impedance must be a positive resistance; printed lines cover roughly 10 to 200 Ω.' },
      {
        kind: 'number',
        key: 'c',
        symbol: 'C',
        label: 'Coupling',
        suffix: 'dB',
        solvable: true,
        solvedWhen: (_s, r) => r.type === 'coupled' && r.solveFor === 'c',
        onSolve: (_s, r) => {
          if (r.type === 'coupled') r.solveFor = 'c';
        },
        onUnsolve: (_s, r) => {
          r.solveFor = 'ws';
        },
        min: 0.5,
        max: 60,
        limitNote: 'Coupling is the power ratio input/coupled port in dB: 3 dB splits the power equally, and below 0.5 dB almost all power would cross over, which no passive coupler of this kind does.',
        help: 'Power at the input over power at the coupled port. 3 dB is an equal (hybrid) split; 20 dB taps off 1 %.',
      },
      { kind: 'number', key: 'f0', symbol: 'f₀', label: 'Centre frequency', units: U_FREQ, unitKey: 'f0Unit', min: 1e5, max: 3e11, limitNote: 'The lines are a quarter wavelength at this frequency; it must be above 0.' },
    ],
  },
  {
    kind: 'section',
    title: 'Lines',
    fields: [
      { kind: 'select', key: 'structure', label: 'Line type', options: [{ value: 'ms', label: 'Microstrip' }, { value: 'sl', label: 'Stripline (centred)' }], help: 'Microstrip: the even and odd modes travel at different speeds, which limits the directivity of a coupled-line coupler. Stripline is homogeneous and ideal in that respect.' },
      {
        kind: 'number',
        key: 'w',
        symbol: 'W',
        label: 'Trace width',
        units: U_LEN_PCB,
        unitKey: 'wUnit',
        solvable: true,
        visible: (_s, r) => coupled(r),
        solvedWhen: (_s, r) => r.solveFor === 'ws',
        onSolve: (_s, r) => (r.solveFor = 'ws'),
        onUnsolve: (_s, r) => (r.solveFor = 'c'),
        min: 1e-6,
        max: 0.1,
        limitNote: 'Each coupled trace needs a width; the models are not meant for traces wider than 10 cm.',
        help: 'Width of each of the two coupled traces. Solved together with the gap for the coupling and Z₀ targets.',
      },
      {
        kind: 'number',
        key: 's',
        symbol: 'S',
        label: 'Gap',
        units: U_LEN_PCB,
        unitKey: 'sUnit',
        solvable: true,
        visible: (_s, r) => coupled(r),
        solvedWhen: (_s, r) => r.solveFor === 'ws',
        onSolve: (_s, r) => (r.solveFor = 'ws'),
        onUnsolve: (_s, r) => (r.solveFor = 'c'),
        min: 1e-6,
        max: 0.1,
        limitNote: 'The traces must not touch; a gap below 1 µm cannot be etched.',
        help: 'Edge-to-edge spacing of the coupled traces.',
      },
      { kind: 'number', key: 'wa', symbol: 'W_a', label: 'Series arm width', units: U_LEN_PCB, unitKey: 'waUnit', output: true, visible: (_s, r) => !coupled(r), min: 0, max: 1, help: 'Width of the two through (series) arms, Z_a = Z₀·√(1 − c²).' },
      { kind: 'number', key: 'wb', symbol: 'W_b', label: 'Shunt arm width', units: U_LEN_PCB, unitKey: 'wbUnit', output: true, visible: (_s, r) => !coupled(r), min: 0, max: 1, help: 'Width of the two cross (shunt) arms, Z_b = Z_a/c. 0 when no printable width gives Z_b (see the warning).' },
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
      { kind: 'number', key: 'er', symbol: 'εᵣ', label: 'Relative permittivity', min: 1, max: 20, limitNote: 'The relative permittivity is 1 for air and higher for any laminate; the coupled-microstrip fit covers εr up to 18.' },
      { kind: 'number', key: 'h', symbol: 'H', label: 'Substrate height', units: U_LEN_PCB, unitKey: 'hUnit', visible: (_s, r) => r.structure === 'ms', min: 1e-5, max: 0.02, limitNote: 'The dielectric between the traces and the ground plane must have a thickness.' },
      { kind: 'number', key: 'b', symbol: 'b', label: 'Plane spacing', units: U_LEN_PCB, unitKey: 'bUnit', visible: (_s, r) => r.structure === 'sl', min: 2e-5, max: 0.02, limitNote: 'The two ground planes must be apart; the traces sit midway between them.', help: 'Ground plane to ground plane; the traces are centred between them.' },
      { kind: 'number', key: 't', symbol: 'T', label: 'Copper thickness', units: U_THICK, unitKey: 'tUnit', min: 0, max: 2e-4, limitNote: 'Copper cannot be thinner than nothing; above 200 µm the thin-strip corrections no longer apply.', help: '35 µm = 1 oz; 0 for ideal thin strips.' },
    ],
  },
];

const NAME: Record<string, string> = { z0: 'System impedance', c: 'Coupling', f0: 'Centre frequency', w: 'Trace width', s: 'Gap', er: 'Relative permittivity', h: 'Substrate height', b: 'Plane spacing', t: 'Copper thickness' };
const fmtL = (m: number) => si(m, 'm', 4);
const dbs = (v: number) => `${v.toFixed(2)} dB`;

export function compute(st: CouplerState): CalcReport {
  try {
    return run(st);
  } catch (err) {
    return errorReport(ID, err);
  }
}

const height = (s: CouplerState) => (s.structure === 'ms' ? s.h : s.b);

function run(st: CouplerState): CalcReport {
  for (const k of Object.keys(NAME) as (keyof CouplerState)[]) {
    const v = st[k];
    if (typeof v !== 'number' || !Number.isFinite(v)) throw new InputError(`${NAME[k]} is not a number.`, [`${NAME[k]} needs a finite number.`, 'The input boxes refuse such values; this happens only through the AI API or a damaged saved calculation. Enter a real value.']);
  }
  const s: CouplerState = { ...st };
  const h = height(s);
  if (s.structure === 'sl' && s.t / s.b > TB_MAX)
    throw new InputError(`The copper (${si(s.t, 'm', 3)}) is too thick for the plane spacing (${si(s.b, 'm', 3)}).`, [
      'The stripline coupled-line model corrects for copper thickness with Cohn’s fringing-capacitance terms, which were checked against a field solver only up to a copper thickness of a fifth of the plane spacing.',
      { eq: `T / b = ${(s.t / s.b).toPrecision(3)} (limit ${TB_MAX})` },
      `Use thinner copper or a plane spacing above ${si(s.t / TB_MAX, 'm', 3)}.`,
    ]);
  return s.type === 'branch' ? branch(s) : coupledLine(s, h);
}

function coupledLine(s: CouplerState, h: number): CalcReport {
  const warnings: string[] = [];
  const notes: string[] = [];
  let eo: EvenOdd;
  if (s.solveFor === 'ws') {
    const tgt = evenOddFor(s.z0, s.c);
    const syn = synthesize(s.structure, s.z0, tgt.c, h, s.t, s.er);
    if (!syn.ok) return failReport(ID, ...synthFail(s, syn), { solveFor: 'ws' });
    s.w = syn.w;
    s.s = syn.s;
    eo = pair(s.structure, s.w, s.s, h, s.t, s.er);
    if (syn.stepC != null)
      warnings.push(`This coupling falls in the step of the stripline copper-thickness correction, which changes formula at a gap of 5 T (Cohn 1955): the nearest design couples ${(-20 * Math.log10(syn.stepC)).toFixed(2)} dB, not ${s.c} dB. Try a slightly different coupling or copper thickness, or T = 0.`);
  } else {
    // Analysis: the pair's own impedance √(Z₀ₑZ₀ₒ) need not equal the system Z₀, so solving W and S from here
    // (which targets Z₀) can give another geometry: a legitimate mode-switch-harness round-trip flag.
    const rg = RANGE[s.structure];
    const bad = (v: number, lim: [number, number]) => v < lim[0] || v > lim[1];
    if (bad(s.w / h, rg.u) || bad(s.s / h, rg.g)) {
      const which = bad(s.w / h, rg.u) ? 'trace width' : 'gap';
      const ratio = (which === 'gap' ? s.s : s.w) / h;
      const ms = s.structure === 'ms';
      const hName = ms ? 'substrate height' : 'plane spacing';
      const span = `${ms ? 0.05 : which === 'gap' ? 0.005 : 0.01} to 20`;
      return failReport(ID, `The ${which} (${fmtL(which === 'gap' ? s.s : s.w)}) is ${ratio >= 100 ? ratio.toFixed(0) : ratio.toPrecision(3)} times the ${hName}, outside what the coupled-${ms ? 'microstrip' : 'stripline'} model covers.`, [
        ms
          ? 'The coupled-microstrip equations (Kirschning and Jansen) are a curve fit to field-solver results for widths and gaps of 0.1 to 10 times the substrate height. This page accepts 0.05 to 20 times; beyond that the fit gives meaningless impedances.'
          : 'The coupled-stripline model (Cohn) is exact for thin strips, but its copper-thickness correction and this page’s design search cover widths of 0.01 to 20 and gaps of 0.005 to 20 times the plane spacing; beyond that the pair is no longer a practical coupler (a few ohms, or uncoupled).',
        { eq: `W/${ms ? 'H' : 'b'} = ${(s.w / h).toPrecision(3)},  S/${ms ? 'H' : 'b'} = ${(s.s / h).toPrecision(3)}` },
        `Bring the ${which} within ${span} times the ${hName}, or change the ${hName}.`,
      ], { solveFor: 'c' });
    }
    eo = pair(s.structure, s.w, s.s, h, s.t, s.er);
    const kb = (eo.ze - eo.zo) / (eo.ze + eo.zo);
    s.c = -20 * Math.log10(kb);
    if (!(s.c <= 60)) return failReport(ID, `These traces couple too weakly for this page: the coupling would be ${Number.isFinite(s.c) ? `${s.c.toFixed(1)} dB` : 'immeasurably small'}.`, [
      'The coupling of two parallel lines is set by how much more the even mode’s impedance is than the odd mode’s. Far-apart traces barely couple; touching traces would couple almost everything.',
      { eq: `C = −20·log₁₀((Z₀ₑ − Z₀ₒ)/(Z₀ₑ + Z₀ₒ)) = ${Number.isFinite(s.c) ? `${s.c.toFixed(1)} dB` : '∞ dB'}` },
      'The page accepts couplings up to 60 dB. Narrow the gap, or bring it closer to the trace width.',
    ], { solveFor: 'c' });
  }
  const zc = Math.sqrt(eo.ze * eo.zo);
  const len = coupledLength(s.f0, eo.ee, eo.eo);
  const r0 = coupledResponse(eo, s.z0, len, s.f0);
  const cDb = -db(r0.s31);
  const iso = -db(r0.s41);
  const dir = db(r0.s31) - db(r0.s41);
  const thru = -db(r0.s21);
  const rl = -db(r0.s11);

  // validity
  const u = s.w / h;
  const g = s.s / h;
  if (s.structure === 'ms') {
    if (u < 0.1 || u > 10) warnings.push(`W/H = ${u.toPrecision(3)} is outside 0.1–10, the range the Kirschning–Jansen coupled-microstrip fit covers. Confirm with a field solver.`);
    if (g < 0.1 || g > 10) warnings.push(`S/H = ${g.toPrecision(3)} is outside 0.1–10, the range the Kirschning–Jansen coupled-microstrip fit covers. Confirm with a field solver.`);
    if (s.er > 18) warnings.push('εr above 18 is outside the coupled-microstrip fit.');
  }
  if (s.s < 75e-6) warnings.push(`The gap (${fmtL(s.s)}) is below about 75 µm (3 mil), finer than most PCB processes etch reliably. For couplings tighter than about 8 dB use a branch-line hybrid, a Lange coupler or broadside-coupled stripline.`);
  if (s.structure === 'ms' && dir < 20) warnings.push(`Directivity is only ${dir.toFixed(1)} dB: in microstrip the odd mode travels faster than the even mode, so the isolated port is not a null. Stripline, a dielectric cover, or capacitive compensation at the line ends improves it.`);
  if (s.solveFor === 'c' && Math.abs(zc / s.z0 - 1) > 0.05) warnings.push(`The pair’s impedance √(Z₀ₑZ₀ₒ) = ${si(zc, 'Ω', 4)} is not the system’s ${si(s.z0, 'Ω', 4)}: the ports are mismatched (return loss ${rl.toFixed(1)} dB at f₀).`);
  const hOverL = (h * s.f0 * Math.sqrt(s.er)) / 299_792_458;
  if (hOverL > 0.1) warnings.push(`The ${s.structure === 'ms' ? 'substrate' : 'plane spacing'} is ${hOverL.toFixed(2)} wavelengths in the dielectric at f₀: the quasi-static line model and the ideal response are optimistic. Use a thinner dielectric.`);

  const item = (key: string, label: string, value: number | null, unit: string, display: string, extra: Partial<ResultItem> = {}): ResultItem => ({ key, label, value, unit, display, ...extra });
  const solved = s.solveFor;
  const results: ResultItem[] = [];
  if (solved === 'ws') {
    results.push(item('w', 'Trace width', s.w, 'm', fmtL(s.w), { symbol: 'W', primary: true, solved: true, note: `W/${s.structure === 'ms' ? 'H' : 'b'} = ${u.toPrecision(4)}` }));
    results.push(item('s', 'Gap', s.s, 'm', fmtL(s.s), { symbol: 'S', primary: true, solved: true, note: `S/${s.structure === 'ms' ? 'H' : 'b'} = ${g.toPrecision(4)}` }));
  } else results.push(item('c', 'Coupling', s.c, 'dB', dbs(s.c), { symbol: 'C', primary: true, solved: true, note: `c = ${(10 ** (-s.c / 20)).toPrecision(4)}` }));
  results.push(
    item('len', 'Coupled length λ/4', len, 'm', fmtL(len), { symbol: 'ℓ', primary: true, note: `at ${si(s.f0, 'Hz')}` }),
    item('ze', 'Even-mode impedance', eo.ze, 'Ω', si(eo.ze, 'Ω', 4), { symbol: 'Z₀ₑ', primary: true }),
    item('zo', 'Odd-mode impedance', eo.zo, 'Ω', si(eo.zo, 'Ω', 4), { symbol: 'Z₀ₒ', primary: true }),
  );
  const grp = (gname: string, xs: ResultItem[]) => xs.map((x) => ({ ...x, group: gname }));
  results.push(
    ...grp(`At f₀ = ${si(s.f0, 'Hz')}`, [
      item('cAct', 'Coupled port', -cDb, 'dB', dbs(-cDb), { symbol: 'S₃₁' }),
      item('thru', 'Through port', -thru, 'dB', dbs(-thru), { symbol: 'S₂₁', note: `ideal ${(10 * Math.log10(1 - 10 ** (-s.c / 10))).toFixed(3)} dB` }),
      item('iso', 'Isolation', iso, 'dB', iso > 150 ? '> 150 dB (ideal)' : dbs(iso), { symbol: '−S₄₁' }),
      item('dir', 'Directivity', dir, 'dB', dir > 150 ? '> 150 dB (ideal)' : dbs(dir), { symbol: 'D', note: 'S₃₁/S₄₁' }),
      item('rl', 'Return loss', rl, 'dB', rl > 150 ? '> 150 dB (ideal)' : dbs(rl), { symbol: 'RL' }),
    ]),
    ...grp('Modes', [
      item('zc', 'Pair impedance √(Z₀ₑZ₀ₒ)', zc, 'Ω', si(zc, 'Ω', 4), { symbol: 'Z_c' }),
      item('ee', 'Even-mode εeff', eo.ee, '', eo.ee.toPrecision(4), { symbol: 'εeff,e' }),
      item('eo', 'Odd-mode εeff', eo.eo, '', eo.eo.toPrecision(4), { symbol: 'εeff,o' }),
      item('vratio', 'Odd/even phase velocity', Math.sqrt(eo.ee / eo.eo), '', Math.sqrt(eo.ee / eo.eo).toFixed(4), { symbol: 'v_o/v_e' }),
    ]),
  );
  const band = couplingBand(eo, s.z0, len, s.f0, -cDb);
  results.push(item('bw1', 'Coupling within ±1 dB', band ? band.hi - band.lo : 0, 'Hz', band ? `${si(band.lo, 'Hz', 4)} – ${si(band.hi, 'Hz', 4)}` : '—', { group: 'Bandwidth', note: band ? `${(((band.hi - band.lo) / s.f0) * 100).toFixed(0)} % of f₀` : '' }));
  if (s.structure === 'ms') notes.push('Microstrip: the even and odd modes are given their own εeff (Kirschning–Jansen, static); the length is a quarter wave for their mean phase constant, so the coupling peak sits at f₀ and the isolation shows the real directivity.');
  else notes.push('Stripline is a homogeneous medium: both modes travel at the same speed and the ideal coupler response applies (perfect isolation at every frequency for matched Z₀ₑ, Z₀ₒ).');
  notes.push('Ideal lossless lines; the bends that bring the coupled lines out to the ports, and the line ends, add parasitics not modelled here.');

  return {
    calc: ID,
    ok: true,
    solveFor: solved,
    results,
    graphs: coupledGraphs(s, eo, len),
    tables: [],
    warnings,
    notes,
    summary: `${s.c.toFixed(2)} dB coupled-line coupler · ${s.structure === 'ms' ? 'microstrip' : 'stripline'} · ℓ = λ/4 at ${si(s.f0, 'Hz')}`,
    details: { eo, len, zc, at: r0 },
  };
}

/** Band where the coupling stays within 1 dB of its value at f₀ (scan outward). */
function couplingBand(eo: EvenOdd, z0: number, len: number, f0: number, cpl: number): { lo: number; hi: number } | null {
  const ok = (f: number) => Math.abs(db(coupledResponse(eo, z0, len, f).s31) - cpl) <= 1;
  const edge = (dir: 1 | -1) => {
    let a = 1;
    for (let x = 1 + dir * 0.005; x > 0.005 && x < 1.995; x += dir * 0.005) {
      if (!ok(x * f0)) {
        let lo = a;
        let hi = x;
        for (let i = 0; i < 30; i++) {
          const m = (lo + hi) / 2;
          if (ok(m * f0)) lo = m;
          else hi = m;
        }
        return (lo + hi) / 2;
      }
      a = x;
    }
    return null;
  };
  const lo = edge(-1);
  const hi = edge(1);
  return lo && hi ? { lo: lo * f0, hi: hi * f0 } : null;
}

function synthFail(s: CouplerState, f: Extract<ReturnType<typeof synthesize>, { ok: false }>): [string, ErrorDetailItem[]] {
  const how = 'Two parallel lines couple through the difference between their even-mode impedance (both lines driven alike) and odd-mode impedance (driven in opposition). Bringing the lines closer lowers the odd-mode impedance and couples more; the width then sets the average impedance √(Z₀ₑZ₀ₒ) to the system Z₀.';
  const tgt = evenOddFor(s.z0, s.c);
  const eq = { eq: `Z₀ₑ = ${si(tgt.ze, 'Ω', 4)},  Z₀ₒ = ${si(tgt.zo, 'Ω', 4)}  for C = ${s.c} dB` };
  if (f.why === 'tight')
    return [
      `A coupling of ${s.c} dB needs a gap below ${si(f.sLo, 'm', 3)}: edge-coupled lines cannot couple this tightly on this substrate.`,
      [how, eq, `Even at the smallest gap searched (${si(f.sLo, 'm', 3)}) the coupling is only ${(-20 * Math.log10(f.cAtLo)).toFixed(1)} dB.`, 'Edge-coupled lines are practical down to about 8–10 dB. For 3 dB use the branch-line type above, a Lange coupler, or broadside-coupled stripline; or choose a looser coupling.'],
    ];
  if (f.why === 'loose')
    return [
      `A coupling of ${s.c} dB needs a gap above ${si(f.sHi, 'm', 3)}: the lines would hardly be coupled at all.`,
      [how, eq, `Even at the largest gap searched (${si(f.sHi, 'm', 3)}) the coupling is still ${(-20 * Math.log10(f.cAtHi)).toFixed(1)} dB.`, 'Choose a tighter coupling, or a thinner substrate so the same gap couples less.'],
    ];
  return [
    `No trace width gives a ${si(s.z0, 'Ω', 4)} coupled pair on this ${s.structure === 'ms' ? 'substrate' : 'stripline'}.`,
    [how, eq, `The width search covers ${s.structure === 'ms' ? '0.05 to 20 times the substrate height' : '0.01 to 20 times the plane spacing'}; the impedance needed is outside what that range gives.`, `Use a ${s.z0 > 100 ? 'thicker' : 'thinner'} dielectric or a system impedance nearer 50 Ω.`],
  ];
}

function sweepGraph(id: string, title: string, xs: number[], f0: number, at: (x: number) => FourPort, cTarget: number): GraphSpec {
  const fs = xs.map((x) => x * f0);
  const r = xs.map(at);
  const clip = (v: number) => Math.max(v, -80);
  return {
    id,
    title,
    x: { label: 'Frequency', unit: 'Hz' },
    y: [{ id: 'db', label: 'Magnitude', unit: 'dB', min: -60, max: 0 }],
    series: [
      { label: 'S₂₁ through', x: fs, y: r.map((p) => clip(db(p.s21))), width: 2, color: '#2f7d4f' },
      { label: 'S₃₁ coupled', x: fs, y: r.map((p) => clip(db(p.s31))), width: 2.4, color: '#1f4e5f' },
      { label: 'S₄₁ isolated', x: fs, y: r.map((p) => clip(db(p.s41))), width: 2, color: '#c47b17' },
      { label: 'S₁₁ input', x: fs, y: r.map((p) => clip(db(p.s11))), width: 1.4, color: '#6b5b95', dash: [5, 3] },
    ],
    hlines: [{ value: -cTarget, label: `C = ${cTarget.toFixed(2)} dB`, color: '#9a8f7a', dash: [3, 3] }],
    vlines: [{ value: f0, label: `f₀ = ${si(f0, 'Hz')}`, color: '#9a8f7a', dash: [3, 3] }],
    legend: 'below',
  };
}

function coupledGraphs(s: CouplerState, eo: EvenOdd, len: number): GraphSpec[] {
  const xs = Array.from({ length: 241 }, (_, i) => 0.02 + (1.96 * i) / 240);
  const g = [sweepGraph('response', 'Coupling, through and isolation', xs, s.f0, (x) => coupledResponse(eo, s.z0, len, x * s.f0), s.c)];
  if (s.structure === 'ms') {
    const fs = xs.map((x) => x * s.f0);
    g.push({
      id: 'directivity',
      title: 'Directivity vs frequency',
      x: { label: 'Frequency', unit: 'Hz' },
      y: [{ id: 'd', label: 'Directivity', unit: 'dB', includeZero: true }],
      series: [{ label: 'D = S₃₁/S₄₁', x: fs, y: fs.map((f) => { const p = coupledResponse(eo, s.z0, len, f); return Math.min(db(p.s31) - db(p.s41), 80); }), width: 2.2 }],
      vlines: [{ value: s.f0, label: `f₀ = ${si(s.f0, 'Hz')}`, color: '#9a8f7a', dash: [3, 3] }],
    });
  }
  return g;
}

function branch(s: CouplerState): CalcReport {
  const warnings: string[] = [];
  const h = height(s);
  const c = 10 ** (-s.c / 20);
  if (!(c < 1)) throw new InputError('Coupling must be more than 0 dB.', ['A coupling of 0 dB would send all the power to the coupled port.']);
  const { za, zb } = branchArms(s.z0, c);
  const la = physLine(s.structure, za, h, s.t, s.er, s.f0);
  const lb = physLine(s.structure, zb, h, s.t, s.er, s.f0);
  const lp = physLine(s.structure, s.z0, h, s.t, s.er, s.f0);
  const name = s.structure === 'ms' ? 'microstrip' : 'stripline';
  const lineWarn = (n: string, z: number, l: PhysLine | null) => {
    if (!l) warnings.push(`${n}: no ${name} width between 1 µm and 1 m gives ${si(z, 'Ω', 4)}. ${z > lineZ(s.structure, W_LO, h, s.t, s.er) ? 'Use a thicker or lower-permittivity dielectric' : 'Use a thinner or higher-permittivity dielectric'}, or a coupling nearer 3 dB.`);
    else if (z > 150 || z < 20) warnings.push(`${n}: ${si(z, 'Ω', 4)} is outside the 20–150 Ω that printed lines make well (W = ${fmtL(l.w)}). Branch-line couplers are practical for about 3 to 10 dB.`);
  };
  lineWarn('Series arms', za, la);
  lineWarn('Shunt arms', zb, lb);
  s.wa = la ? la.w : 0;
  s.wb = lb ? lb.w : 0;
  const r0 = branchResponse(s.z0, za, zb, 1);
  const lim = 10 ** (-20 / 20);
  const ok = (x: number) => {
    const p = branchResponse(s.z0, za, zb, x);
    return abs(p.s11) < lim && abs(p.s41) < lim;
  };
  // scan up from f₀ and bisect the edge; the response is symmetric about f₀ in θ, so the band is too
  let hi = 1;
  if (ok(1)) {
    let x = 1;
    while (x + 0.002 < 1.99 && ok(x + 0.002)) x += 0.002;
    let a = x;
    let b = Math.min(x + 0.002, 1.99);
    if (ok(b)) a = b;
    else for (let i = 0; i < 40; i++) {
      const m = (a + b) / 2;
      if (ok(m)) a = m;
      else b = m;
    }
    hi = a;
  }
  const bw = ok(1) ? 2 * (hi - 1) : 0;
  const item = (key: string, label: string, value: number | null, unit: string, display: string, extra: Partial<ResultItem> = {}): ResultItem => ({ key, label, value, unit, display, ...extra });
  const results: ResultItem[] = [
    item('wa', 'Series arm width', la ? la.w : 0, 'm', la ? fmtL(la.w) : '— (none)', { symbol: 'W_a', primary: true, solved: true, note: `Z_a = ${si(za, 'Ω', 4)}` }),
    item('wb', 'Shunt arm width', lb ? lb.w : 0, 'm', lb ? fmtL(lb.w) : '— (none)', { symbol: 'W_b', primary: true, solved: true, note: `Z_b = ${si(zb, 'Ω', 4)}` }),
    item('za', 'Series arm impedance', za, 'Ω', si(za, 'Ω', 4), { symbol: 'Z_a', primary: true, note: 'Z₀·√(1 − c²)' }),
    item('zb', 'Shunt arm impedance', zb, 'Ω', si(zb, 'Ω', 4), { symbol: 'Z_b', primary: true, note: 'Z_a/c' }),
    item('lenA', 'Series arm length λ/4', la ? la.quarter : null, 'm', la ? fmtL(la.quarter) : '—', { symbol: 'ℓ_a', group: 'Lengths', note: la ? `εeff ${la.eeff.toPrecision(4)}` : '' }),
    item('lenB', 'Shunt arm length λ/4', lb ? lb.quarter : null, 'm', lb ? fmtL(lb.quarter) : '—', { symbol: 'ℓ_b', group: 'Lengths', note: lb ? `εeff ${lb.eeff.toPrecision(4)}` : '' }),
    item('wPort', 'Port line width (Z₀)', lp ? lp.w : null, 'm', lp ? fmtL(lp.w) : '—', { symbol: 'W₀', group: 'Lengths' }),
    item('thru', 'Through port', db(r0.s21), 'dB', dbs(db(r0.s21)), { symbol: 'S₂₁', group: `At f₀ = ${si(s.f0, 'Hz')}`, note: `${phaseDeg(r0.s21).toFixed(1)}°` }),
    item('cAct', 'Coupled port', db(r0.s31), 'dB', dbs(db(r0.s31)), { symbol: 'S₃₁', group: `At f₀ = ${si(s.f0, 'Hz')}`, note: `${phaseDeg(r0.s31).toFixed(1)}°` }),
    item('phase', 'Output phase difference', phaseDeg(r0.s21) - phaseDeg(r0.s31), '°', `${(((phaseDeg(r0.s21) - phaseDeg(r0.s31) + 540) % 360) - 180).toFixed(1)}°`, { symbol: '∠S₂₁ − ∠S₃₁', group: `At f₀ = ${si(s.f0, 'Hz')}` }),
    item('bw', 'Bandwidth, RL and isolation ≥ 20 dB', bw * s.f0, 'Hz', bw > 0 ? `${si(bw * s.f0, 'Hz', 3)} (${(bw * 100).toFixed(1)} %)` : 'none', { symbol: 'BW', group: 'Bandwidth' }),
  ];
  return {
    calc: ID,
    ok: true,
    solveFor: s.solveFor,
    results,
    graphs: [sweepGraph('response', 'Branch-line response', Array.from({ length: 241 }, (_, i) => 0.5 + i / 240), s.f0, (x) => branchResponse(s.z0, za, zb, x), s.c)],
    tables: [],
    warnings,
    notes: ['Ideal lossless lines, each cut to λ/4 at its own εeff; the T-junctions at the four corners shift the centre frequency slightly and are not modelled.', 'Ports: 1 input, 2 through (−90°), 3 coupled (−180°), 4 isolated.'],
    summary: `${s.c.toFixed(2)} dB branch-line hybrid · ${name} · arms λ/4 at ${si(s.f0, 'Hz')}`,
    details: { za, zb, la, lb, lp, at: r0 },
  };
}

export const def: CalcDef<CouplerState> = {
  id: ID,
  version: '0.1.0',
  method: 'Pozar, Microwave Engineering 4e §7.6 (coupled-line Z₀ₑ, Z₀ₒ) and §7.5 (branch-line); exact even/odd-mode response with separate even and odd εeff (Kirschning–Jansen coupled microstrip, Cohn coupled stripline), so microstrip directivity is predicted; W and S by nested Brent root finding on the forward models; branch-line response by exact nodal analysis.',
  fields,
  defaults,
  solve: {
    default: 'ws',
    analysis: 'c',
    options: [
      { key: 'ws', label: 'Width and gap for a coupling (design)' },
      { key: 'c', label: 'Coupling from width and gap (analysis)' },
    ],
  },
  compute,
  sync: (s) => {
    const m = MATERIALS[s.material];
    if (m && Math.abs(m.er - s.er) > 1e-9) s.material = 'Custom';
  },
  examples: [
    { id: 'default', label: '20 dB microstrip coupler, 2.4 GHz on 0.762 mm RO4350B', state: defaults() },
    { id: 'pozar-7-7', label: 'Pozar ex. 7.7: 20 dB stripline coupler, b = 3.2 mm, εr 2.2, 3 GHz', state: { ...defaults(), structure: 'sl', c: 20, f0: 3e9, material: 'Custom', er: 2.2, b: 3.2e-3, t: 0 } },
    { id: 'fr4-10db', label: '10 dB coupler on 1.6 mm FR-4 at 1 GHz', state: { ...defaults(), c: 10, f0: 1e9, material: 'FR-4 (generic)', er: 4.4, h: 1.6e-3 } },
    { id: 'hybrid-3db', label: '3 dB branch-line hybrid, 2.4 GHz on 0.762 mm RO4350B', state: { ...defaults(), type: 'branch', c: 3.0103, f0: 2.4e9 } },
    { id: 'analyse', label: 'Analyse: 1.6 mm traces, 0.3 mm gap on 0.762 mm RO4350B', state: { ...defaults(), solveFor: 'c', w: 1.6e-3, s: 0.3e-3 } },
  ],
};
