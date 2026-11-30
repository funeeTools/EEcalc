/** Thermal resistance network — series and parallel paths from one heat source to the air. DOM-free. */

import { invert } from '@/core/calc/solve';
import type { CalcDef, CalcReport, ErrorDetailItem, GraphSpec, ResultItem, TableSpec } from '@/core/calc/types';
import { InputError, errorReport, failReport } from '@/core/calc/types';
import type { FieldSpec } from '@/core/form/form';
import { si } from '@/core/units';
import { BRANCHES, type Elem, type ElemKind, type PathId, PATHS, elemR, leeSpreading, solveNetwork, totalR } from './model';

export const ID = 'thermal/thermal-resistance-network';

export interface NetElem extends Elem {
  mat: string;
  lUnit: string;
  aUnit: string;
  asUnit: string;
  apUnit: string;
  tUnit: string;
}

export interface NetState {
  solveFor: 'tj' | 'p' | 'ta' | 'r';
  /** Index of the element whose R is solved when solveFor = 'r' */
  solveItem: number;
  p: number;
  ta: number;
  tj: number;
  tjMax: number;
  items: NetElem[];
}

/**
 * Thermal conductivity at 300 K, W/(m·K): Incropera & DeWitt, Fundamentals of Heat and Mass Transfer, 3rd ed.
 * (1990), Tables A.1–A.2, as reproduced in Çengel & Ghajar, Heat and Mass Transfer, 5th ed., Tables A-3 and A-4
 * (read 2026-11-30).
 */
export const MATERIALS: Record<string, number | null> = {
  Custom: null,
  'Copper, pure (401)': 401,
  'Aluminium, pure (237)': 237,
  'Aluminium 2024-T6 (177)': 177,
  'Silicon (148)': 148,
  'Silicon carbide (490)': 490,
  'Beryllium oxide (272)': 272,
  'Alumina, polycryst. (36)': 36.0,
  'Tin (66.6)': 66.6,
  'Stainless steel 304 (14.9)': 14.9,
  'Silica, fused (1.38)': 1.38,
};

export const KINDS: { value: ElemKind; label: string }[] = [
  { value: 'value', label: 'Thermal resistance' },
  { value: 'cond', label: 'Conduction L/(kA)' },
  { value: 'conv', label: 'Convection 1/(hA)' },
  { value: 'spread', label: 'Spreader on sink (Lee)' },
];
const PATH_OPTS: { value: PathId; label: string }[] = [
  { value: 'S', label: 'Shared (from junction)' },
  { value: 'A', label: 'Path A' },
  { value: 'B', label: 'Path B' },
  { value: 'C', label: 'Path C' },
];

const U_L = { mm: 1e-3, 'µm': 1e-6, mil: 25.4e-6, m: 1 };
const U_A = { 'mm²': 1e-6, 'cm²': 1e-4, 'm²': 1 };

const blank = (o: Partial<NetElem>): NetElem => ({
  name: 'Element', path: 'A', kind: 'value', r: 1, mat: 'Copper, pure (401)', k: 401, l: 1e-3, a: 1e-4, h: 10, as: 625e-6, ap: 0.01, t: 1.3e-3, r0: 1,
  lUnit: 'mm', aUnit: 'mm²', asUnit: 'mm²', apUnit: 'cm²', tUnit: 'mm', ...o,
});

export const defaults = (): NetState => ({
  solveFor: 'tj',
  solveItem: 2,
  p: 10,
  ta: 40,
  tj: 100,
  tjMax: 125,
  items: [
    blank({ name: 'Junction–case', path: 'S', kind: 'value', r: 1.0 }),
    blank({ name: 'Alumina insulator', path: 'A', kind: 'cond', mat: 'Alumina, polycryst. (36)', k: 36, l: 1e-3, a: 160e-6 }),
    blank({ name: 'Heatsink', path: 'A', kind: 'value', r: 4.0 }),
    blank({ name: 'Leads + board', path: 'B', kind: 'value', r: 30 }),
  ],
});

const kindIs = (...k: ElemKind[]) => (sc: any) => k.includes(sc.kind);
const POS = 'A size, thickness or resistance of 0 or less has no physical meaning here.';
const itemIndex = (sc: any, root: any) => (root.items as unknown[]).indexOf(sc);

const fields: FieldSpec[] = [
  {
    kind: 'section',
    title: 'Operating point',
    fields: [
      { kind: 'number', key: 'p', symbol: 'P', label: 'Power dissipated', unit: 'W', solvable: true, min: 0, max: 1e5, limitNote: 'The power is the heat the source turns out; a negative value would mean it cools itself.', help: 'Heat entering the network at the junction (the bottom of the drawing).' },
      { kind: 'number', key: 'ta', symbol: 'T_A', label: 'Ambient temperature', suffix: '°C', solvable: true, min: -273.15, max: 500, limitNote: 'Nothing is colder than absolute zero (−273.15 °C).', help: 'Air (or coolant) temperature at the top of every path.' },
      // max covers every analysed answer (1e5 W through up to 12 × 1e7 °C/W), so a switch never trips the range guard
      { kind: 'number', key: 'tj', symbol: 'T_J', label: 'Junction temperature', suffix: '°C', solvable: true, min: -273.15, max: 1e14, limitNote: 'Nothing is colder than absolute zero (−273.15 °C).', help: 'Calculated in analysis. When solving for power, ambient or one resistance, the junction temperature to design to.' },
      { kind: 'number', key: 'tjMax', symbol: 'T_J,max', label: 'Max junction rating', suffix: '°C', min: -273.15, max: 1000, limitNote: 'Nothing is colder than absolute zero (−273.15 °C).', help: 'Data-sheet rating, for the verdict and the limit lines.' },
    ],
  },
  {
    kind: 'section',
    title: 'Network',
    note: 'Elements of one path are listed from the junction side to the air.',
    fields: [
      {
        kind: 'list',
        key: 'items',
        addLabel: 'Add element',
        minItems: 1,
        maxItems: 12,
        variant: 'sub',
        itemTitle: (l: any, i) => `${i + 1} · ${l.name || 'Element'} · ${PATH_OPTS.find((p) => p.value === l.path)?.label.replace(' (from junction)', '') ?? ''}`,
        create: (prev: any) => (prev ? { ...prev } : blank({})),
        fields: [
          { kind: 'text', key: 'name', label: 'Name', maxLength: 24 },
          { kind: 'select', key: 'path', label: 'Path', options: PATH_OPTS, help: 'Shared: in series from the junction to where the paths split. Paths A–C run in parallel from that split to the air (e.g. A through the heatsink, B through the board).' },
          { kind: 'select', key: 'kind', label: 'Given as', options: KINDS, structural: true, apply: (v: ElemKind, sc: any, root: any) => { if (v !== 'value' && root.solveFor === 'r' && root.items.indexOf(sc) === root.solveItem) root.solveFor = 'tj'; } },
          {
            kind: 'number', key: 'r', symbol: 'R_θ', label: 'Thermal resistance', suffix: '°C/W', visible: kindIs('value'), min: 0, max: 1e7, solvable: true,
            solvedWhen: (sc, root: any) => root.solveFor === 'r' && itemIndex(sc, root) === root.solveItem,
            onSolve: (sc, root: any) => { root.solveFor = 'r'; root.solveItem = itemIndex(sc, root); },
            onUnsolve: (_sc, root: any) => { root.solveFor = 'tj'; },
            limitNote: 'A thermal resistance can only slow the heat, so it is 0 °C/W or more.',
            help: 'From a data sheet (θJC, θSA, a pad) or a measurement. ◎ solves this one value for the junction target.',
          },
          { kind: 'select', key: 'mat', label: 'Material', visible: kindIs('cond', 'spread'), options: Object.keys(MATERIALS), apply: (v: string, sc: any) => { const k = MATERIALS[v]; if (k != null) sc.k = k; }, help: 'Bulk conductivity at 300 K from Incropera (3rd ed., Tables A.1–A.2). Contact resistance at the faces is not included.' },
          { kind: 'number', key: 'k', symbol: 'k', label: 'Conductivity', suffix: 'W/m·K', visible: kindIs('cond', 'spread'), min: 1e-3, max: 5000, limitNote: 'Every material conducts some heat (still air about 0.026 W/m·K); diamond, the best, about 2300 W/m·K.', help: 'Through-thickness conductivity. Laminates and filled pads: use the data-sheet value.' },
          { kind: 'number', key: 'l', symbol: 'L', label: 'Thickness', units: U_L, unitKey: 'lUnit', unitFamily: 'none', visible: kindIs('cond'), min: 1e-9, max: 10, limitNote: POS, help: 'Length of the heat path through the layer.' },
          { kind: 'number', key: 'a', symbol: 'A', label: 'Area', units: U_A, unitKey: 'aUnit', visible: kindIs('cond', 'conv'), min: 1e-12, max: 100, limitNote: POS, help: 'Cross-section the heat crosses (conduction) or the surface wetted by the air (convection, both sides if both are exposed).' },
          { kind: 'number', key: 'h', symbol: 'h', label: 'Heat transfer coeff.', suffix: 'W/m²K', visible: kindIs('conv'), min: 1e-3, max: 1e6, limitNote: 'Any surface exchanges some heat; boiling and jets reach about 10⁵ W/m²K.', help: 'Incropera Table 1.1: free convection in gases 2–25, forced convection in gases 25–250, liquids 50–20 000 W/m²K. Add about 5 W/m²K for radiation from a dark surface near room temperature.' },
          { kind: 'number', key: 'as', symbol: 'A_s', label: 'Source area', units: U_A, unitKey: 'asUnit', visible: kindIs('spread'), min: 1e-12, max: 100, limitNote: POS, help: 'Footprint of the heat source, centred on the plate.' },
          { kind: 'number', key: 'ap', symbol: 'A_p', label: 'Plate area', units: U_A, unitKey: 'apUnit', visible: kindIs('spread'), min: 1e-12, max: 100, limitNote: POS, help: 'Base-plate area. Square-ish shapes only (aspect ratio up to 2.5 for the stated accuracy).' },
          { kind: 'number', key: 't', symbol: 't', label: 'Plate thickness', units: U_L, unitKey: 'tUnit', unitFamily: 'none', visible: kindIs('spread'), min: 1e-9, max: 10, limitNote: POS },
          { kind: 'number', key: 'r0', symbol: 'R₀', label: 'Sink under plate', suffix: '°C/W', visible: kindIs('spread'), min: 1e-6, max: 1e7, limitNote: 'R₀ is the fins’ or cold plate’s own resistance; 0 would be a perfect sink.', help: 'Average resistance from the plate’s far face to the air (fins, cold plate) as if the plate were uniformly heated. The element’s R is R₀ plus the spreading and plate resistance.' },
        ],
      },
    ],
  },
];

const degC = (t: number, d = 1) => `${t.toFixed(d)} °C`.replace('-', '−');
const cw = (x: number) => (x >= 1e4 ? `${x.toExponential(2)} °C/W` : `${+x.toPrecision(3)} °C/W`);
const fW = (p: number) => si(p, 'W', 3);
const pathName = (p: PathId) => (p === 'S' ? 'shared path' : `path ${p}`);
const nm = (e: Elem, i: number) => (e.name?.trim() ? e.name.trim() : `element ${i + 1}`);

function check(s: NetState): void {
  for (const k of ['p', 'ta', 'tj', 'tjMax'] as const) if (typeof s[k] !== 'number' || !Number.isFinite(s[k])) throw new InputError(`${{ p: 'Power dissipated', ta: 'Ambient temperature', tj: 'Junction temperature', tjMax: 'Max junction rating' }[k]} is not a number.`, ['Type a finite number, such as 10, 40 or 125.']);
  if (!Array.isArray(s.items) || s.items.length === 0) throw new InputError('Add at least one thermal resistance.', ['The network needs at least one element between the junction and the air.']);
  s.items.forEach((e, i) => {
    const n = nm(e, i);
    if (!PATHS.includes(e.path)) throw new InputError(`Choose a path for ${n}.`, ['Each element sits on the shared path or on one of the parallel paths A–C.']);
    if (!KINDS.some((k) => k.value === e.kind)) throw new InputError(`Choose how ${n} is given.`, ['An element is a direct thermal resistance, a conducting layer, a convecting surface or a spreader plate.']);
    const need: Record<ElemKind, (keyof Elem)[]> = { value: ['r'], cond: ['k', 'l', 'a'], conv: ['h', 'a'], spread: ['k', 'as', 'ap', 't', 'r0'] };
    for (const f of need[e.kind]) {
      const v = e[f] as number;
      if (typeof v !== 'number' || !Number.isFinite(v)) throw new InputError(`A value of ${n} is not a number.`, ['Type a finite number in every box of this element.']);
      if (f === 'r' ? v < 0 : !(v > 0)) throw new InputError(f === 'r' ? `The thermal resistance of ${n} cannot be negative.` : `Every size and property of ${n} must be more than 0.`, [f === 'r' ? 'A thermal resistance can only slow the heat, so it is 0 °C/W or more.' : POS]);
    }
    if (e.kind === 'spread' && !(e.as < e.ap))
      throw new InputError(`The source area of ${n} (${si(e.as * 1e6, '', 3)} mm²) must be smaller than its plate area (${si(e.ap * 1e6, '', 3)} mm²).`, [
        'A spreader carries heat from a small source out to a larger plate. When the source covers the whole plate there is nothing to spread, and the spreading formula does not apply.',
        'To fix it, enter the real source footprint and plate area, or model the layer as plain conduction L/(kA).',
      ]);
  });
}

export function compute(st: NetState): CalcReport {
  try {
    return run(st);
  } catch (e) {
    return { ...errorReport(ID, e), solveFor: st.solveFor };
  }
}

function run(st: NetState): CalcReport {
  const s: NetState = { ...st, items: Array.isArray(st.items) ? st.items.map((e) => ({ ...e })) : st.items };
  check(s);
  if (s.solveFor === 'r' && !(s.items[s.solveItem]?.kind === 'value')) s.solveFor = 'tj';
  const paths = s.items.map((e) => e.path);
  const rs = s.items.map(elemR);
  const fail = (msg: string, detail: ErrorDetailItem[]) => failReport(ID, msg, detail, { solveFor: s.solveFor });
  const EXPL = 'The heat flows from the junction through the shared resistances and then splits between the parallel paths; the junction sits above the air by power × the total resistance:';
  const EQ = { eq: 'T_J = T_A + P × (R_shared + 1 / (1/R_A + 1/R_B + 1/R_C))' };
  const target = s.tj;

  switch (s.solveFor) {
    case 'p': {
      const { rTotal } = totalR(rs, paths);
      if (!(target > s.ta)) return fail(`The junction temperature target (${degC(target)}) must be above the ambient temperature (${degC(s.ta)}).`, [EXPL, EQ, `Heat only flows from hot to cold, so with any power the junction is warmer than the air. Raise the target above ${degC(s.ta)} or lower the ambient.`]);
      if (!(rTotal > 0)) return fail('The network has no thermal resistance, so any power keeps the junction at ambient.', [EXPL, EQ, 'With 0 °C/W from the junction to the air there is no limit to the power. Enter the real resistances (at least one above 0 °C/W).']);
      s.p = (target - s.ta) / rTotal;
      break;
    }
    case 'ta': {
      const { rTotal } = totalR(rs, paths);
      const t = target - s.p * rTotal;
      if (t < -273.15) return fail(`No ambient temperature can hold the junction at ${degC(target)}: the power heats it ${degC(s.p * rTotal)} above the air.`, [EXPL, EQ, `That rise is larger than the gap between the target and absolute zero. Lower the power or the resistances, or raise the target above ${degC(s.p * rTotal - 273.15)}.`]);
      s.ta = t;
      break;
    }
    case 'r': {
      const i = s.solveItem;
      const e = s.items[i];
      const n = nm(e, i);
      const g = (r: number) => solveNetwork(rs.map((x, j) => (j === i ? r : x)), paths, s.p, s.ta).tj;
      const lo = 0;
      const hi = 1e7;
      const gLo = g(lo);
      const gHi = g(hi);
      if (!(target > s.ta))
        return fail(`The junction temperature target (${degC(target)}) must be above the ambient temperature (${degC(s.ta)}).`, [EXPL, EQ, `Heat only flows from hot to cold, so no resistance can hold the junction at or below the air temperature. Raise the target above ${degC(s.ta)} or lower the ambient.`]);
      if (gLo > target)
        return fail(`Even with ${n} at 0 °C/W the junction reaches ${degC(gLo)}, above the target (${degC(target)}).`, [
          EXPL,
          EQ,
          `The other resistances alone already need more than the allowed rise at ${fW(s.p)}, so no value of ${n} can meet the target.`,
          'To fix it, lower the power, raise the target, or lower another resistance (the table shows which element takes the largest rise).',
        ]);
      if (gHi < target) {
        // a parallel element only when another path can carry the heat with this one open
        const open = e.path !== 'S' && paths.some((x) => x !== 'S' && x !== e.path);
        return fail(open ? `${n[0].toUpperCase()}${n.slice(1)} is not needed: with ${pathName(e.path)} open the junction only reaches ${degC(gHi)}, below the target (${degC(target)}).` : `${n[0].toUpperCase()}${n.slice(1)} could be above 10 M°C/W and the junction would still stay below the target (${degC(target)}).`, [
          EXPL,
          EQ,
          open ? `${n} sits on a parallel path. Even with no heat through that path, the other paths keep the junction at ${degC(gHi)}, so any value works.` : 'The power is so small that the junction stays below the target whatever this resistance is.',
          'To size it for a tighter limit, lower the junction target.',
        ]);
      }
      const r = invert(g, target, { lo: 1e-9, hi, log: true, samples: 120 });
      const root = r.ok ? r.roots[0] : gLo === target ? 0 : NaN;
      if (!Number.isFinite(root)) return fail(`No value of ${n} gives a junction temperature of ${degC(target)}.`, [EXPL, EQ, 'Change the target or another resistance.']);
      e.r = root;
      rs[i] = root;
      break;
    }
  }

  const o = solveNetwork(rs, paths, s.p, s.ta);
  const analysis = s.solveFor === 'tj';
  if (analysis) s.tj = o.tj;
  const margin = s.tjMax - o.tj;
  const over = o.tj > s.tjMax + 1e-9;
  const rise = o.tj - s.ta;

  const R: ResultItem[] = [];
  const item = (key: string, label: string, value: number, unit: string, display: string, extra: Partial<ResultItem> = {}): ResultItem => ({ key, label, value, unit, display, ...extra });
  const forT = `for T_J = ${degC(target, 0)}`;
  if (s.solveFor === 'p') R.push(item('p', 'Maximum power', s.p, 'W', si(s.p, 'W', 4), { symbol: 'P', solved: true, primary: true, note: forT }));
  if (s.solveFor === 'ta') R.push(item('ta', 'Maximum ambient', s.ta, '°C', degC(s.ta), { symbol: 'T_A', solved: true, primary: true, note: forT }));
  if (s.solveFor === 'r') R.push(item(`items.${s.solveItem}.r`, `Required ${nm(s.items[s.solveItem], s.solveItem)}`, rs[s.solveItem], '°C/W', cw(rs[s.solveItem]), { symbol: 'R_θ', solved: true, primary: true, note: `at or below this ${forT}` }));
  R.push(
    item('tj', 'Junction temperature', o.tj, '°C', degC(o.tj), { symbol: 'T_J', solved: analysis, primary: true, tone: over ? 'fail' : analysis && margin < 10 ? 'warn' : '', note: analysis ? `${degC(rise)} above ambient` : 'target' }),
    item('rTotal', 'Junction–ambient total', o.rTotal, '°C/W', cw(o.rTotal), { symbol: 'R_JA', primary: true, note: o.branches.length > 1 ? `shared ${cw(o.rShared)} + paths ${cw(o.rPar)}` : 'all in series' }),
    item('margin', 'Margin to T_J,max', margin, '°C', degC(margin), { symbol: 'ΔT', primary: true, tone: over ? 'fail' : margin < 10 ? 'warn' : 'pass', note: `rating ${degC(s.tjMax, 0)}` }),
  );
  const gP = 'Heat paths';
  if (o.branches.length > 1) {
    R.push(item('tSplit', 'Split-node temperature', o.tSplit, '°C', degC(o.tSplit), { group: gP, note: 'where the paths divide' }));
    for (const b of o.branches) R.push(item(`share${b.id}`, `Path ${b.id} (${cw(b.r)})`, b.share * 100, '%', `${(b.share * 100).toFixed(1)} % · ${fW(b.q)}`, { group: gP }));
  }
  const pMax = o.rTotal > 0 ? Math.max(0, (s.tjMax - s.ta) / o.rTotal) : Infinity;
  const gL = `Limits at T_J,max = ${degC(s.tjMax, 0)}`;
  R.push(item('pMax', 'Max power', Number.isFinite(pMax) ? pMax : 0, 'W', Number.isFinite(pMax) ? fW(pMax) : 'unlimited', { group: gL }), item('taMax', 'Max ambient', s.tjMax - s.p * o.rTotal, '°C', degC(s.tjMax - s.p * o.rTotal), { group: gL }));
  for (const [i, e] of s.items.entries()) {
    if (e.kind !== 'spread') continue;
    const sp = leeSpreading(e.as, e.ap, e.t, e.k, e.r0);
    R.push(item(`spread${i}`, `${nm(e, i)}: spreading`, sp.rc, '°C/W', cw(sp.rc), { group: 'Spreading (Lee)', note: `ε ${sp.eps.toFixed(3)} · τ ${sp.tau.toFixed(3)} · Bi ${sp.bi.toPrecision(3)}` }));
  }

  const report: CalcReport = { calc: ID, ok: true, solveFor: s.solveFor, results: R, graphs: [], tables: [], warnings: [], notes: [] };
  const W = report.warnings;
  if (over) {
    report.status = { text: 'TOO HOT', tone: 'fail' };
    W.push(`T_J = ${degC(o.tj)} is above the ${degC(s.tjMax, 0)} rating. Keep the power below ${Number.isFinite(pMax) ? fW(pMax) : '—'}, or lower the element with the largest rise.`);
  } else if (analysis) report.status = margin < 10 ? { text: 'MARGINAL', tone: 'warn' } : { text: 'PASS', tone: 'pass' };
  if (analysis && !over && margin < 10) W.push(`Only ${degC(margin)} below the rating; thermal resistances scatter by more than that. Aim for 10–25 °C.`);
  if (!analysis && target > s.tjMax) W.push(`The junction target (${degC(target)}) is above the ${degC(s.tjMax, 0)} rating.`);
  const usedPaths = new Set(paths.filter((x) => x !== 'S'));
  if (usedPaths.size === 1 && paths.includes('S')) report.notes.push('All elements are in series: the shared path and one parallel path behave as one chain.');
  for (const [i, e] of s.items.entries()) {
    if (e.kind === 'spread') {
      const sp = leeSpreading(e.as, e.ap, e.t, e.k, e.r0);
      // ≈ 5 % holds for τ ≥ 0.1 and Bi ≤ 0.1 (review 2026-11-30, exact Bessel-series check); outside it the closed form drifts
      const where = `τ = ${sp.tau.toPrecision(2)}, Bi = ${sp.bi.toPrecision(2)}, ε = ${sp.eps.toPrecision(2)}`;
      if (sp.tau < 0.1 && sp.bi > 0.1) W.push(`${nm(e, i)}: thin plate on a very good sink (${where}). Here the spreading formula overestimates, by up to about 25 % against the exact solution, so the answer is conservative. It is within about 5 % for τ ≥ 0.1 and Bi ≤ 0.1.`);
      else if (sp.eps < 0.1 && sp.bi <= 0.01) W.push(`${nm(e, i)}: very small source on a weakly cooled plate (${where}). Here the spreading formula can underestimate by about 10 % against the exact solution. It is within about 5 % for τ ≥ 0.1 and Bi ≤ 0.1.`);
      else if (!(sp.tau >= 0.1 && sp.bi <= 0.1)) W.push(`${nm(e, i)}: outside the range where the spreading formula is within about 5 % (τ ≥ 0.1 and Bi ≤ 0.1; here ${where}). Treat the spreading part as an estimate (errors up to about 25 % were found).`);
      report.notes.push(`${nm(e, i)}: Lee et al. (1995) spreading resistance for a centred source and the peak source temperature: within about 5 % of the exact solution for τ ≥ 0.1 and Bi ≤ 0.1 with aspect ratios up to 2.5. An off-centre source spreads worse.`);
    }
    if (e.kind === 'cond' && e.k < 1) report.notes.push(`${nm(e, i)}: a poor conductor (${e.k} W/m·K); heat may also go around it, which this 1-D model ignores.`);
  }
  const big = o.elems.reduce((b, x, i) => (x.dT > o.elems[b].dT ? i : b), 0);
  if (rise > 0) report.notes.push(`Largest rise: ${nm(s.items[big], big)}, ${degC(o.elems[big].dT)} (${((o.elems[big].dT / rise) * 100).toFixed(0)} % of the junction rise). Improving it helps most.`);
  report.notes.push('Steady state, one heat source, each element 1-D with uniform temperature at its faces; contact resistance between layers is not included unless entered as an element.');
  report.summary = `${fW(s.p)} · ${s.items.length} element${s.items.length > 1 ? 's' : ''} · ${o.branches.length > 1 ? `${o.branches.length} parallel paths` : 'one series path'} · T_A ${degC(s.ta, 0)}`;
  report.tables = [elemTable(s, o), ...(o.branches.length > 1 ? [pathTable(o)] : [])];
  report.details = { ...o, rs };
  report.graphs = graphs(s, rs, paths, o.tj, target, big);
  return report;
}

function elemTable(s: NetState, o: ReturnType<typeof solveNetwork>): TableSpec {
  const rise = o.tj - s.ta;
  const rows = s.items.map((e, i) => ({ name: nm(e, i), path: e.path === 'S' ? 'shared' : e.path, kind: KINDS.find((k) => k.value === e.kind)!.label, r: o.elems[i].r, q: o.elems[i].q, dT: o.elems[i].dT, tHot: o.elems[i].tHot, share: rise > 0 ? (o.elems[i].dT / rise) * 100 : 0 }));
  return {
    id: 'elements',
    title: 'Elements (junction side → air)',
    columns: [
      { key: 'name', label: 'Element', align: 'left' },
      { key: 'path', label: 'Path', align: 'left' },
      { key: 'kind', label: 'Given as', align: 'left' },
      { key: 'r', label: 'R', unit: '°C/W' },
      { key: 'q', label: 'Heat', unit: 'W' },
      { key: 'dT', label: 'ΔT', unit: '°C' },
      { key: 'tHot', label: 'Hot side', unit: '°C' },
      { key: 'share', label: 'Share of rise', unit: '%' },
    ],
    rows,
    display: rows.map((r) => ({ ...r, r: cw(r.r), q: fW(r.q), dT: degC(r.dT), tHot: degC(r.tHot), share: `${r.share.toFixed(1)} %` })),
    note: 'Share of rise: the element’s ΔT as a part of T_J − T_A (elements on a parallel path share the rise with the other paths).',
  };
}

function pathTable(o: ReturnType<typeof solveNetwork>): TableSpec {
  const rows = o.branches.map((b) => ({ path: b.id, n: b.count, r: b.r, q: b.q, share: b.share * 100 }));
  return {
    id: 'paths',
    title: 'Parallel paths',
    columns: [
      { key: 'path', label: 'Path', align: 'left' },
      { key: 'n', label: 'Elements' },
      { key: 'r', label: 'R', unit: '°C/W' },
      { key: 'q', label: 'Heat', unit: 'W' },
      { key: 'share', label: 'Share of heat', unit: '%' },
    ],
    rows,
    display: rows.map((r) => ({ path: `Path ${r.path}`, n: String(r.n), r: cw(r.r), q: fW(r.q), share: `${r.share.toFixed(1)} %` })),
    note: 'The heat divides in proportion to each path’s conductance 1/R.',
  };
}

const lin = (a: number, b: number, n: number) => Array.from({ length: n }, (_, k) => a + ((b - a) * k) / (n - 1));
const logs = (a: number, b: number, n: number) => Array.from({ length: n }, (_, k) => a * (b / a) ** (k / (n - 1)));

function graphs(s: NetState, rs: number[], paths: PathId[], tj: number, target: number, big: number): GraphSpec[] {
  const solving = s.solveFor !== 'tj';
  const limits = [{ value: s.tjMax, label: `Tj,max ${s.tjMax.toFixed(0)} °C`, axis: 't', color: '#8b1e1e', dash: [6, 4] }, ...(solving && Math.abs(target - s.tjMax) > 1e-9 ? [{ value: target, label: `target ${target.toFixed(0)} °C`, axis: 't', color: '#c47b17', dash: [3, 3] }] : [])];
  // sensitivity to the solved element, or to the one with the largest rise
  const fi = s.solveFor === 'r' ? s.solveItem : big;
  const r0 = rs[fi];
  const name = nm(s.items[fi], fi);
  const span = r0 > 0 ? logs(r0 / 10, r0 * 10, 121) : logs(1e-3, 10, 121);
  const at = (r: number) => solveNetwork(rs.map((x, j) => (j === fi ? r : x)), paths, s.p, s.ta);
  const sens: GraphSpec = {
    id: 'tj-vs-r',
    title: `Tj vs R of ${name}`,
    x: { label: `R of ${name}`, unit: '°C/W', log: true },
    y: [{ id: 't', label: 'Junction temperature', unit: '°C' }],
    series: [{ label: 'Tj', x: span, y: span.map((r) => at(r).tj), axis: 't', width: 2.2 }],
    hlines: limits,
    vlines: r0 > 0 ? [{ value: r0, label: cw(r0) }] : [],
    markers: r0 > 0 ? [{ x: r0, y: tj, axis: 't', label: `${tj.toFixed(1)} °C` }] : [],
  };
  const out: GraphSpec[] = [sens];
  const branches = BRANCHES.filter((b) => paths.includes(b));
  if (branches.length > 1) {
    const colors = ['#1f4e5f', '#c47b17', '#4f8a8b'];
    out.push({
      id: 'share-vs-r',
      title: 'Heat share of each path',
      x: { label: `R of ${name}`, unit: '°C/W', log: true },
      y: [{ id: 'f', label: 'Share of the heat', unit: '%', includeZero: true }],
      series: branches.map((b, k) => ({ label: `Path ${b}`, x: span, y: span.map((r) => (at(r).branches.find((x) => x.id === b)?.share ?? 0) * 100), axis: 'f', color: colors[k], width: 2 })),
      vlines: r0 > 0 ? [{ value: r0, label: '' }] : [],
    });
  }
  const { rTotal } = totalR(rs, paths);
  const pMax = rTotal > 0 ? (s.tjMax - s.ta) / rTotal : 0;
  const pTop = Math.max(s.p * 1.5, pMax > 0 ? pMax * 1.25 : 0) || 1;
  const ps = lin(0, pTop, 101);
  out.push({
    id: 'tj-vs-p',
    title: 'Tj vs power',
    x: { label: 'Power dissipated', unit: 'W' },
    y: [{ id: 't', label: 'Temperature', unit: '°C' }],
    series: [{ label: 'Tj', x: ps, y: ps.map((p) => s.ta + p * rTotal), axis: 't', width: 2.2 }],
    hlines: limits,
    markers: [{ x: s.p, y: tj, axis: 't', label: `${tj.toFixed(1)} °C` }],
  });
  return out;
}

export const def: CalcDef<NetState> = {
  id: ID,
  version: '0.1.1',
  method:
    'Steady-state thermal circuit (Incropera ch. 3): shared series resistances, then up to three parallel paths to the air; R = L/(kA) for conduction, 1/(hA) for convection, and the Lee–Song–Au–Moran (1995) spreading resistance for a source on a plate over a sink (Lee, Electronics Cooling 1998; ≈ 5 % for τ ≥ 0.1 and Bi ≤ 0.1). Conductivities from Incropera Tables A.1–A.2. Power and ambient are exact inverses; one resistance is found by root finding on the same model.',
  fields,
  defaults,
  solve: {
    default: 'tj',
    analysis: 'tj',
    options: [
      { key: 'tj', label: 'Junction temperature (analysis)' },
      { key: 'p', label: 'Maximum power for a target T_J' },
      { key: 'ta', label: 'Maximum ambient for a target T_J' },
      { key: 'r', label: 'One thermal resistance for a target T_J' },
    ],
  },
  compute,
  load: (raw) => {
    const d = defaults();
    if (!raw || typeof raw !== 'object') return d;
    const m = { ...d, ...(raw as object) } as NetState;
    if (!Array.isArray(m.items) || !m.items.length) m.items = d.items;
    m.items = m.items.map((e) => blank(e));
    if (!['tj', 'p', 'ta', 'r'].includes(m.solveFor)) m.solveFor = 'tj';
    return m;
  },
  sync: (s) => {
    if (!Array.isArray(s.items)) return;
    for (const e of s.items) {
      const k = MATERIALS[e.mat];
      if (k != null && Math.abs(k - e.k) > 1e-9) e.mat = 'Custom';
    }
    if (s.solveFor === 'r' && !(s.items[s.solveItem]?.kind === 'value')) s.solveFor = 'tj';
  },
  examples: [
    { id: 'default', label: 'TO-220 on a heatsink through an alumina insulator, board path in parallel', state: defaults() },
    {
      id: 'solve-heatsink',
      label: 'Required heatsink R for T_J = 100 °C (same network)',
      state: { ...defaults(), solveFor: 'r', solveItem: 2 },
    },
    {
      id: 'lee-1998',
      label: 'Spreading: 25 mm source on a 100 mm aluminium base, R₀ 1 °C/W (Lee 1998)',
      state: {
        ...defaults(), solveFor: 'tj', p: 20, ta: 25, tj: 100, tjMax: 125,
        items: [blank({ name: 'Base + fins', path: 'A', kind: 'spread', mat: 'Custom', k: 200, as: 625e-6, ap: 0.01, t: 1.3e-3, r0: 1, asUnit: 'mm²', apUnit: 'cm²' })],
      },
    },
    {
      id: 'qfn-vias',
      label: 'Exposed-pad QFN: copper vias to a plane, top surface in parallel; max power',
      state: {
        ...defaults(), solveFor: 'p', p: 1, ta: 50, tj: 110, tjMax: 125,
        items: [
          blank({ name: 'Junction–pad', path: 'S', kind: 'value', r: 2.5 }),
          blank({ name: 'Vias, 9 × 0.3 mm', path: 'A', kind: 'cond', mat: 'Copper, pure (401)', k: 401, l: 1.6e-3, a: 0.2297e-6, lUnit: 'mm', aUnit: 'mm²' }),
          blank({ name: 'Plane to air', path: 'A', kind: 'conv', h: 10, a: 3200e-6, aUnit: 'mm²' }),
          blank({ name: 'Top to air', path: 'B', kind: 'conv', h: 10, a: 25e-6, aUnit: 'mm²' }),
        ],
      },
    },
    {
      id: 'max-ambient',
      label: 'Maximum ambient for the default network at 125 °C',
      state: { ...defaults(), solveFor: 'ta', tj: 125 },
    },
  ],
};
