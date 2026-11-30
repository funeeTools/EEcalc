/** Rotary phase converter — calculator definition (idler sizing and the generated leg). DOM-free. */

import type { CalcDef, CalcReport, GraphSpec, ResultItem } from '@/core/calc/types';
import { InputError, errorReport, failReport } from '@/core/calc/types';
import type { FieldSpec } from '@/core/form/form';
import { si } from '@/core/units';
import { U_CAP, U_OHM } from '@/core/unitsets';
import { HP } from '@/calculators/induction-motor-slip/def';
import { KRAUSE_3HP, type Machine, SQ3, curvePoints } from '@/calculators/induction-motor-slip/model';
import { CAT_FACTOR, type Category, TOTAL_FACTOR, idlerAt, largestFor, minConverter, noLoadSlip } from './model';

export type RpcSolve = 'check' | 'idler' | 'largest' | 'c13';
const U_HP: Record<string, number> = { hp: HP, kW: 1e3, W: 1 };

export interface RpcState {
  solveFor: RpcSolve;
  cat: Category;
  largest: number;
  largestUnit?: string;
  group: number;
  groupUnit?: string;
  total: number;
  totalUnit?: string;
  idler: number;
  idlerUnit?: string;
  leg: boolean;
  v: number;
  f: number;
  p: number;
  r1: number;
  x1: number;
  r2: number;
  x2: number;
  xm: number;
  pRot: number;
  c13: number;
  c13Unit?: string;
  c23: number;
  c23Unit?: string;
}

/** A workshop: 2 hp lathe without a clutch (category 2), 4 hp of motors in all, on a 3 hp idler (Krause’s 3 hp 220 V machine). */
export const defaults = (): RpcState => ({
  solveFor: 'idler',
  cat: '2',
  largest: 2 * HP,
  largestUnit: 'hp',
  group: 2 * HP,
  groupUnit: 'hp',
  total: 4 * HP,
  totalUnit: 'hp',
  idler: 3 * HP,
  idlerUnit: 'hp',
  leg: true,
  v: 220,
  f: 60,
  p: 4,
  ...KRAUSE_3HP,
  pRot: 0,
  c13: 40e-6,
  c13Unit: 'µF',
  c23: 0,
  c23Unit: 'µF',
});

const legOn = (s: any) => !!s.leg;
const ohm = (key: keyof Machine, symbol: string, label: string, min: number): FieldSpec => ({ kind: 'number', key, symbol, label, units: U_OHM, unitKey: `${key}Unit`, min, max: 1e6, visible: legOn });
const pow = (key: string, symbol: string, label: string, help: string, extra: Partial<FieldSpec> = {}): FieldSpec => ({ kind: 'number', key, symbol, label, units: U_HP, unitKey: `${key}Unit`, min: 0, max: 1e7, help, ...extra }) as FieldSpec;

const fields: FieldSpec[] = [
  {
    kind: 'section',
    title: 'Loads',
    fields: [
      {
        kind: 'select', key: 'cat', label: 'Starting duty',
        options: [
          { value: '1', label: '1: starts unloaded (clutch lathe, step-pulley mill)' },
          { value: '2', label: '2: no clutch, saws, blowers, flywheels' },
          { value: '3', label: '3: starts loaded, compressors, rigid tapping' },
          { value: '4', label: '4: hoists, elevators, laundry extractors' },
          { value: '5', label: '5: hydraulic, peak load (enter peak A ÷ 2.8 hp)' },
        ],
      },
      pow('largest', 'P_max', 'Largest motor', 'Rating of the largest three-phase motor on the converter. Category 5: the hp developed at peak, peak amps ÷ 2.8.', { min: 1e-3, solvable: true }),
      pow('group', 'P_start', 'Started together', 'Total rating of motors that start at the same moment (at least the largest motor).'),
      pow('total', 'P_tot', 'All running motors', 'Total rating of the motors that may run at the same time.'),
    ],
  },
  {
    kind: 'section',
    title: 'Converter',
    fields: [
      pow('idler', 'P_idler', 'Converter (idler) rating', 'Rating of the idler motor, i.e. of a home-built converter. Click ◎ for the minimum for these loads.', { min: 1e-3, solvable: true }),
      { kind: 'toggle', key: 'leg', label: 'Generated-leg analysis (equivalent circuit)' },
    ],
  },
  {
    kind: 'section',
    title: 'Idler on single phase',
    visible: legOn,
    fields: [
      { kind: 'number', key: 'v', symbol: 'V', label: 'Supply voltage', unit: 'V', min: 1, max: 1e5, visible: legOn, help: 'Single-phase supply across L1–L2; the idler should be rated for this line voltage.' },
      { kind: 'number', key: 'f', symbol: 'f', label: 'Frequency', unit: 'Hz', min: 1, max: 1000, visible: legOn },
      { kind: 'number', key: 'p', symbol: 'p', label: 'Idler poles', integer: true, min: 2, max: 96, visible: legOn, limitNote: 'Each pole pair has a north and a south pole, so a winding has at least 2 poles.' },
      { kind: 'number', key: 'c13', symbol: 'C₁₃', label: 'Capacitor L1–L3', units: U_CAP, unitKey: 'c13Unit', min: 0, max: 1, solvable: true, visible: legOn, help: 'Balancing (run) capacitor from supply line L1 to the generated leg L3. Click ◎ for the least unbalance at no load.' },
      { kind: 'number', key: 'c23', symbol: 'C₂₃', label: 'Capacitor L2–L3', units: U_CAP, unitKey: 'c23Unit', min: 0, max: 1, visible: legOn, help: 'Optional capacitor from L2 to the generated leg; some builders split the balancing capacitance between both sides.' },
      ohm('r1', 'R₁', 'Stator resistance', 0),
      ohm('x1', 'X₁', 'Stator leakage', 0),
      ohm('r2', 'R₂', 'Rotor resistance', 1e-6),
      ohm('x2', 'X₂', 'Rotor leakage', 0),
      ohm('xm', 'X_M', 'Magnetising X', 1e-6),
      { kind: 'number', key: 'pRot', symbol: 'P_rot', label: 'Rotational loss', unit: 'W', min: 0, max: 1e9, visible: legOn, help: 'Friction, windage and core loss of the idler; sets its no-load slip.' },
    ],
  },
];

const ID = 'motor/rotary-phase-converter';
const hp = (w: number) => `${(w / HP).toFixed(w / HP < 10 ? 2 : 1)} hp (${si(w, 'W', 3)})`;
const pct = (x: number) => `${(100 * x).toFixed(1)} %`;
const NAME: Record<string, string> = { largest: 'Largest motor', group: 'Started together', total: 'All running motors', idler: 'Converter rating', v: 'Supply voltage', f: 'Frequency', p: 'Idler poles', r1: 'Stator resistance', x1: 'Stator leakage', r2: 'Rotor resistance', x2: 'Rotor leakage', xm: 'Magnetising X', pRot: 'Rotational loss', c13: 'Capacitor L1–L3', c23: 'Capacitor L2–L3' };

export function compute(st: RpcState): CalcReport {
  try {
    return run(st);
  } catch (err) {
    return errorReport(ID, err);
  }
}

function run(st: RpcState): CalcReport {
  for (const k of Object.keys(NAME) as (keyof RpcState)[])
    if (typeof st[k] !== 'number' || !Number.isFinite(st[k] as number)) throw new InputError(`${NAME[k]} is not a number.`, [`${NAME[k]} needs a finite number.`]);
  let sv: RpcSolve = st.solveFor;
  if (sv === 'c13' && !st.leg) sv = 'check';
  const cat: Category = st.cat in CAT_FACTOR ? st.cat : '1';
  const warnings: string[] = [];
  const notes: string[] = [];
  const report: CalcReport = { calc: ID, ok: true, solveFor: sv, results: [], graphs: [], tables: [], warnings, notes };
  const item = (key: string, label: string, value: number | string | null, unit: string, display: string, extra: Partial<ResultItem> = {}): ResultItem => ({ key, label, value, unit, display, ...extra });
  const R = report.results;

  // ── sizing
  let largest = st.largest;
  let idler = st.idler;
  const group = Math.max(st.group, 0);
  if (sv === 'largest') {
    if (!(idler > 0)) throw new InputError('Converter rating must be more than 0.', ['Enter the idler motor’s rating to find the largest motor it can start.']);
    // one motor alone if the running total fits under it; otherwise the several-motor factor applies
    const single = largestFor(idler, cat, false);
    largest = Math.max(st.total, group) <= single * (1 + 1e-9) ? single : largestFor(idler, cat, true);
    if (group > largest * (1 + 1e-9))
      return failReport(ID, `The motors started together (${hp(group)}) already need a larger converter than ${hp(idler)}.`, [
        'Starting several motors at the same moment draws their starting currents together, so the converter is sized for the whole group:',
        { eq: `P_idler ≥ ${Math.max(CAT_FACTOR[cat], 1.5)} × ${hp(group).split(' (')[0]} = ${hp(Math.max(CAT_FACTOR[cat], 1.5) * group).split(' (')[0]}` },
        'Start the motors one after the other (lower “Started together”), or use a larger idler.',
      ], { solveFor: sv });
  }
  const startGroup = Math.max(largest, group);
  const total = Math.max(st.total, startGroup);
  const req = minConverter(largest, startGroup, total, cat);
  if (sv === 'idler') idler = req.min;
  if (sv === 'largest') R.push(item('largest', 'Largest motor', largest, 'W', hp(largest), { symbol: 'P_max', solved: true, primary: true, note: `idler ÷ ${req.factor}` }));
  if (sv === 'idler') R.push(item('idler', 'Minimum converter rating', idler, 'W', hp(idler), { symbol: 'P_idler', solved: true, primary: true, note: req.start >= req.run ? `${req.factor} × ${hp(startGroup).split(' (')[0]} started` : `running total ÷ ${TOTAL_FACTOR}` }));
  const startOk = idler >= req.start * (1 - 1e-9);
  const runOk = idler >= req.run * (1 - 1e-9);
  if (sv !== 'idler') R.push(item('idlerCheck', 'Converter check', startOk && runOk ? 1 : 0, '', startOk && runOk ? 'meets the guideline' : 'too small', { symbol: 'P_idler', primary: true, tone: startOk && runOk ? 'pass' : 'fail', note: `needs ≥ ${hp(req.min).split(' (')[0]}` }));
  const g1 = 'Sizing (manufacturer guideline)';
  R.push(
    item('factor', 'Starting factor', req.factor, '', `${req.factor} ×`, { symbol: 'k', group: g1, note: `category ${cat}${req.multi && CAT_FACTOR[cat] < req.factor ? ', several motors' : ''}` }),
    item('reqStart', 'Needed to start', req.start, 'W', hp(req.start), { symbol: 'P_start', group: g1, tone: startOk ? '' : 'fail' }),
    item('reqRun', 'Needed to run all', req.run, 'W', hp(req.run), { symbol: 'P_tot/3', group: g1, tone: runOk ? '' : 'fail' }),
    item('maxTotal', 'Most running load', TOTAL_FACTOR * idler, 'W', hp(TOTAL_FACTOR * idler), { symbol: '3·P_idler', group: g1, note: 'not heavily loaded, staggered starts' }),
  );
  if (!startOk) warnings.push(`The converter (${hp(idler)}) is smaller than the ${req.factor} × rule for the motors started together (${hp(req.start)}): they may not start, or start slowly. Use a larger idler.`);
  if (!runOk) warnings.push(`The motors running together (${hp(total)}) exceed three times the converter rating: use an idler of at least ${hp(req.run)}.`);
  if (st.group > 0 && st.group < st.largest) notes.push('“Started together” is less than the largest motor, so the largest motor alone is used.');
  notes.push('Sizing factors are one manufacturer’s published guidance for its own converters, not a standard; heavily loaded or simultaneous starts need a larger idler.');

  report.summary = `Category ${cat}: largest ${hp(largest).split(' (')[0]}, ${hp(total).split(' (')[0]} running → converter ≥ ${hp(req.min).split(' (')[0]}`;
  report.details = { req, idler, largest, total };
  report.graphs = [sizingGraph(cat, req.multi, total, idler, largest)];
  if (!st.leg) return report;

  // ── generated leg of the unloaded idler
  if (!(st.p >= 2) || st.p % 2 !== 0) throw new InputError(`The number of idler poles (${st.p}) must be an even number of at least 2.`, ['Every pole pair has one north and one south pole, so the pole count is even: 2, 4, 6…']);
  const m: Machine = { r1: st.r1, x1: st.x1, r2: st.r2, x2: st.x2, xm: st.xm };
  const ws = (4 * Math.PI * st.f) / st.p;
  const sMax = Math.min(curvePoints(m, st.v / SQ3, ws).sMax, 0.99); // high-resistance rotors peak beyond standstill
  let c13 = st.c13;
  const at = (c: number) => {
    const s = noLoadSlip(m, st.v, st.f, st.p, c, st.c23, st.pRot, sMax);
    return s == null ? null : { s, ...idlerAt(m, st.v, st.f, st.p, c, st.c23, s) };
  };
  if (sv === 'c13') {
    // least voltage unbalance at no load: golden-section search on log C₁₃
    const cRef = 1 / (2 * Math.PI * st.f * st.xm);
    const g = (lc: number) => at(Math.exp(lc))?.vuf ?? 10;
    let a = Math.log(cRef * 1e-2);
    let b = Math.log(cRef * 1e2);
    const k = (Math.sqrt(5) - 1) / 2;
    for (let i = 0; i < 100 && b - a > 1e-9; i++) {
      const x1 = b - k * (b - a);
      const x2 = a + k * (b - a);
      if (g(x1) < g(x2)) b = x2;
      else a = x1;
    }
    c13 = Math.exp((a + b) / 2);
  }
  const op = at(c13);
  if (!op) {
    // keep the sizing answer; the leg analysis has no steady state (review 2026-11-30)
    warnings.push(`Generated leg: the idler cannot keep running unloaded on one phase with these capacitors and ${si(st.pRot, 'W', 3)} of losses; the backward field brakes it more than the forward field drives it. Change the balancing capacitors or check the rotational losses.`);
    R.push(item('legStatus', 'Generated leg', null, '', 'idler stalls', { group: 'Generated leg (idler unloaded)', tone: 'fail' }));
    return report;
  }
  const g2 = 'Generated leg (idler unloaded)';
  if (sv === 'c13') R.push(item('c13', 'Capacitor L1–L3', c13, 'F', si(c13, 'F', 4), { symbol: 'C₁₃', solved: true, primary: true, note: 'least unbalance at no load' }));
  R.push(item('v23', 'Generated leg L2–L3', op.v23, 'V', si(op.v23, 'V', 4), { symbol: 'V₂₃', primary: true, note: `${pct(op.v23 / st.v - 1).replace(/^(\d)/, '+$1')} of V₁₂` }));
  R.push(item('v31', 'Generated leg L3–L1', op.v31, 'V', si(op.v31, 'V', 4), { symbol: 'V₃₁', primary: true, note: `${pct(op.v31 / st.v - 1).replace(/^(\d)/, '+$1')} of V₁₂` }));
  R.push(
    item('vuf', 'Voltage unbalance', op.vuf, '', pct(op.vuf), { symbol: 'V₋/V₊', group: g2, tone: op.vuf > 0.05 ? 'warn' : '' }),
    item('i3', 'Generated-leg current', op.il[2], 'A', si(op.il[2], 'A', 4), { symbol: 'I₃', group: g2, note: `I₁ ${si(op.il[0], 'A', 3)}, I₂ ${si(op.il[1], 'A', 3)}` }),
    item('iSup', 'Supply current', op.iSup, 'A', si(op.iSup, 'A', 4), { symbol: 'I_S', group: g2, note: `PF ${op.pf.toFixed(3)}` }),
    item('pIn', 'Idle input power', op.pIn, 'W', si(op.pIn, 'W', 4), { symbol: 'P_idle', group: g2 }),
    item('slip0', 'No-load slip', op.s, '', `${(100 * op.s).toFixed(3)} %`, { symbol: 's₀', group: g2 }),
  );
  const worst = Math.max(Math.abs(op.v23 / st.v - 1), Math.abs(op.v31 / st.v - 1));
  if (worst > 0.05) warnings.push(`A generated leg differs from the supply voltage by ${pct(worst)} at no load. Adjust the balancing capacitors (◎ on C₁₃) so both legs are within a few percent; under load the generated leg sags.`);
  notes.push('The idler is analysed unloaded; connected motors change the generated leg (a running motor also helps to generate it), so measure the leg voltages with the load running.');
  report.summary += ` · idle legs ${si(op.v23, 'V', 3)} / ${si(op.v31, 'V', 3)}`;
  report.details = { ...(report.details as object), leg: { ...op, v3: undefined, c13 } };
  const lg = legGraph(st, m, c13, sMax);
  if (lg.series![0].x.length > 1) report.graphs.unshift(lg); // no curve when the idler stalls at every C₁₃ (review harness)
  return report;
}

function sizingGraph(cat: Category, multi: boolean, total: number, idler: number, largest: number): GraphSpec {
  const top = Math.max(2 * largest, idler, 1 * HP) / HP;
  const xs = Array.from({ length: 41 }, (_, k) => (top * k) / 40);
  const f = multi ? Math.max(CAT_FACTOR[cat], 1.5) : CAT_FACTOR[cat];
  return {
    id: 'sizing',
    title: 'Minimum converter vs largest motor',
    x: { label: 'Largest motor', unit: 'hp', prefix: false } as any,
    y: [{ id: 'p', label: 'Converter rating', unit: 'hp', includeZero: true }],
    series: (['1', '2', '3', '4'] as Category[]).map((c, i) => ({ label: `cat. ${c}`, x: xs, y: xs.map((x) => Math.max((multi ? Math.max(CAT_FACTOR[c], 1.5) : CAT_FACTOR[c]) * x, total / HP / 3)), color: ['#4f8a8b', '#1f4e5f', '#c47b17', '#6b5b95', '#9a8f7a'][i], width: c === cat ? 2.4 : 1.1, dash: c === cat ? undefined : [4, 3] })),
    hlines: [{ value: idler / HP, label: `idler ${(idler / HP).toFixed(2)} hp`, color: '#2f7d4f' }],
    markers: [{ x: largest / HP, y: Math.max(f * largest, total / 3) / HP, label: `${(Math.max(f * largest, total / 3) / HP).toFixed(2)} hp` }],
  };
}

function legGraph(st: RpcState, m: Machine, c13: number, sMax: number): GraphSpec {
  const cRef = 1 / (2 * Math.PI * st.f * st.xm);
  const top = Math.max(3 * c13, 3 * cRef);
  const cs = Array.from({ length: 61 }, (_, k) => (top * (k + 1)) / 61);
  const pts = cs.map((c) => {
    const s = noLoadSlip(m, st.v, st.f, st.p, c, st.c23, st.pRot, sMax);
    return s == null ? null : idlerAt(m, st.v, st.f, st.p, c, st.c23, s);
  });
  const ok = (k: number) => pts[k] != null;
  const xs = cs.filter((_, k) => ok(k)).map((c) => c * 1e6);
  return {
    id: 'leg-vs-c',
    title: 'Generated-leg voltages vs C₁₃',
    x: { label: 'Capacitor L1–L3', unit: 'µF', prefix: false } as any,
    y: [{ id: 'v', label: 'Line voltage', unit: 'V', includeZero: false }],
    series: [
      { label: 'V₂₃', x: xs, y: pts.filter((p) => p).map((p) => p!.v23), color: '#1f4e5f', width: 2 },
      { label: 'V₃₁', x: xs, y: pts.filter((p) => p).map((p) => p!.v31), color: '#c47b17', width: 2 },
    ],
    hlines: [{ value: st.v, label: `V₁₂ = ${si(st.v, 'V', 3)}`, color: '#9a8f7a', dash: [5, 3] }],
    vlines: [{ value: c13 * 1e6, label: `C₁₃ = ${si(c13, 'F', 3)}` }],
  };
}

export const def: CalcDef<RpcState> = {
  id: ID,
  version: '0.1.1',
  method:
    'Sizing from a manufacturer’s published guideline (Phase-A-Matic RTN, 2021): converter ≥ 1, 1.5, 2 or 3 × the largest motor by starting duty, ≥ 1.5 × the largest (or simultaneously started) motors when several are connected, and up to 3 × the converter rating running in total. Generated leg: the idler as an unloaded induction machine on a single-phase supply with capacitors to the third terminal, solved with symmetrical components (Z₊ = Z(s), Z₋ = Z(2 − s); Fitzgerald & Kingsley), the no-load slip from the net torque and the rotational losses.',
  fields,
  defaults,
  solve: {
    default: 'idler',
    analysis: 'check',
    options: [
      { key: 'check', label: 'Check the entered converter (analysis)' },
      { key: 'idler', label: 'Minimum converter (idler) rating for the loads' },
      { key: 'largest', label: 'Largest motor a converter can start' },
      { key: 'c13', label: 'Balancing capacitor L1–L3 for the least unbalance' },
    ],
  },
  // Harness notes (legitimate): 'check' is the analysis of an entered converter and has no unknown box; the sizing
  // rules are inequalities, so 'idler'/'largest' from a check state with a non-minimal idler do not round-trip; ◎ on the
  // largest motor while the started-together group already exceeds the idler is an explicit error (review 2026-11-30);
  // the same rules are inequalities: from a check state with a non-minimal idler do not round-trip; 'c13' is
  // an optimisation (least unbalance), not the inverse of an entered C₁₃.
  sync: (s) => {
    if (!s.leg && s.solveFor === 'c13') s.solveFor = 'check';
  },
  compute,
  examples: [
    { id: 'default', label: 'Workshop: 2 hp lathe (no clutch) and 4 hp in all, 3 hp idler', state: defaults() },
    { id: 'pam-compactor', label: 'Category 5: 10 hp compactor peaking at 40 A (40 ÷ 2.8 = 14.3 hp)', state: { ...defaults(), solveFor: 'idler', cat: '5', largest: (40 / 2.8) * HP, group: (40 / 2.8) * HP, total: (40 / 2.8) * HP, leg: false } },
    { id: 'largest-motor', label: 'What can a 10 hp idler start? Category 3 (compressor)', state: { ...defaults(), solveFor: 'largest', cat: '3', idler: 10 * HP, group: 0, total: 5 * HP, leg: false } },
    { id: 'balance-cap', label: '3 hp idler on 220 V 60 Hz: balancing capacitor for the least unbalance', state: { ...defaults(), solveFor: 'c13', leg: true, c23: 0 } },
    { id: 'undersized', label: 'Undersized: 5 hp saw on a 3 hp idler', state: { ...defaults(), solveFor: 'check', cat: '2', idler: 3 * HP, largest: 5 * HP, group: 5 * HP, total: 5 * HP, leg: false } },
  ],
};
