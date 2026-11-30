/** Gear ratio — calculator definition (stages list, solve-for, report). DOM-free. */

import type { CalcDef, CalcReport, GraphSpec, ResultItem, TableSpec } from '@/core/calc/types';
import { InputError, errorReport, failReport } from '@/core/calc/types';
import type { FieldSpec } from '@/core/form/form';
import { si } from '@/core/units';
import { U_SPEED, U_TORQUE as U_T_MOTOR } from '@/calculators/dc-motor-speed/def';
import { RPM } from '@/calculators/dc-motor-speed/model';
import { loadAccel, minTeethNoUndercut, optimumRatio, stageEff, stageRatio, train, type Mesh, type Stage } from './model';

export type SolveKey = 'out' | 'in' | 'z2';

export interface GearState {
  solveFor: SolveKey;
  stages: Stage[];
  nIn: number;
  nInUnit: string;
  tIn: number;
  tInUnit: string;
  nOut: number;
  nOutUnit: string;
  tOut: number;
  tOutUnit: string;
  jM: number;
  jL: number;
  jUnit: string;
}

/** Gear outputs reach kN·m and MN·m, so the motor torque table gets those prefixes too. */
export const U_TORQUE: Record<string, number> = { ...U_T_MOTOR, 'kN·m': 1e3, 'MN·m': 1e6 };

export const U_J: Record<string, number> = { 'kg·cm²': 1e-4, 'g·cm²': 1e-7, 'kg·m²': 1, 'oz·in²': 0.028349523125 * 0.0254 ** 2 };

export const Z_MIN = 4;
export const Z_MAX = 2000;
const ID = 'motor/gear-ratio';

const stage = (z1: number, z2: number, mesh: Mesh = 'external', eta = 98, idlers = 0): Stage => ({ z1, z2, mesh, idlers, eta });

/** Two-stage spur reduction 18:72 · 20:60 (12:1) behind a 3000 rpm servo motor. */
export const defaults = (): GearState => ({
  solveFor: 'out',
  stages: [stage(18, 72), stage(20, 60)],
  nIn: 3000 * RPM,
  nInUnit: 'rpm',
  tIn: 0.5,
  tInUnit: 'N·m',
  nOut: 250 * RPM,
  nOutUnit: 'rpm',
  tOut: 0.5 * 12 * 0.98 ** 2,
  tOutUnit: 'N·m',
  jM: 1e-4,
  jL: 0.02,
  jUnit: 'kg·cm²',
});

const isOut = (root: any) => root.solveFor === 'out' || root.solveFor === 'z2';
const isLast = (scope: any, root: any) => Array.isArray(root.stages) && root.stages[root.stages.length - 1] === scope;

const stageFields: FieldSpec[] = [
  {
    kind: 'select',
    key: 'mesh',
    label: 'Stage type',
    options: [
      { value: 'external', label: 'External gears (spur, helical)' },
      { value: 'internal', label: 'Internal (pinion and ring)' },
      { value: 'belt', label: 'Belt or chain' },
    ],
    help: 'External gears turn opposite ways. A pinion and its ring gear, and two pulleys on an open belt or chain, turn the same way. In an internal stage the gear with more teeth is the ring: a pinion driving its ring reduces the speed, a ring driving its pinion steps it up.',
    // A ring and its pinion cannot have the same number of teeth: switching a stage with equal counts to internal
    // doubles the driven gear instead of turning a working page red (style guide §5a). Unequal counts are kept as
    // they are (either gear may be the ring), so the ratio never changes on a switch.
    apply: (v, scope) => {
      if (v !== 'internal' || scope.z2 !== scope.z1) return;
      if (scope.z1 * 2 <= Z_MAX) scope.z2 = scope.z1 * 2;
      else scope.z1 = Math.floor(scope.z2 / 2);
    },
  },
  { kind: 'number', key: 'z1', symbol: 'z₁', label: 'Driver teeth', integer: true, min: Z_MIN, max: Z_MAX, limitNote: `Real gears, sprockets and toothed pulleys have between ${Z_MIN} and ${Z_MAX} teeth on this page.`, help: 'Teeth on the driving gear (the one nearer the motor). For a flat or V-belt, enter the pitch diameters as whole numbers in one unit instead (2.5 in : 7.5 in → 25 : 75): only their ratio counts.' },
  {
    kind: 'number', key: 'z2', symbol: 'z₂', label: 'Driven teeth', integer: true, min: Z_MIN, max: Z_MAX, solvable: true,
    limitNote: `Real gears, sprockets and toothed pulleys have between ${Z_MIN} and ${Z_MAX} teeth on this page.`,
    solvedWhen: (scope, root) => root.solveFor === 'z2' && isLast(scope, root),
    onSolve: (_s, root) => (root.solveFor = 'z2'),
    enabled: () => true,
    help: 'Teeth on the driven gear. Solving for it (last stage only) gives the nearest whole number of teeth for the target output speed.',
  },
  { kind: 'number', key: 'idlers', symbol: 'n_idl', label: 'Idler gears', integer: true, min: 0, max: 3, visible: (s) => s.mesh === 'external', help: 'Idlers between the driver and the driven gear. Each one reverses the direction and adds one mesh loss, but none changes the ratio.' },
  { kind: 'number', key: 'eta', symbol: 'η', label: 'Efficiency per mesh', suffix: '%', min: 1, max: 100, limitNote: 'An efficiency is a share of the power: more than 0 % and at most 100 %.', help: 'Power out ÷ power in for one mesh (or one belt). Use the gear or belt maker’s figure; well-lubricated spur and helical meshes are usually quoted at about 97–99 %.' },
];

const fields: FieldSpec[] = [
  {
    kind: 'section',
    title: 'Gear train',
    fields: [
      {
        kind: 'list',
        key: 'stages',
        addLabel: 'Add stage',
        minItems: 1,
        maxItems: 4,
        itemTitle: (s, i) => `Stage ${i + 1} · ${s.z1}:${s.z2}`,
        create: (prev) => (prev ? { ...structuredClone(prev) } : stage(20, 60)),
        fields: [{ kind: 'group', fields: stageFields }],
      },
    ],
  },
  {
    kind: 'section',
    title: 'Motor (input shaft)',
    fields: [
      { kind: 'number', key: 'nIn', symbol: 'n_in', label: 'Input speed', units: U_SPEED, unitKey: 'nInUnit', min: 0, max: 1e6, solvable: true, solvedWhen: (_s, root) => root.solveFor === 'in', onSolve: (_s, root) => (root.solveFor = 'in'), help: 'Motor shaft speed. Solved: the motor speed the train needs for the wanted output speed.' },
      { kind: 'number', key: 'tIn', symbol: 'T_in', label: 'Input torque', units: U_TORQUE, unitKey: 'tInUnit', min: 0, max: 1e5, solvable: true, solvedWhen: (_s, root) => root.solveFor === 'in', onSolve: (_s, root) => (root.solveFor = 'in'), help: 'Motor torque into the first stage. It is also the torque used for the acceleration figures.' },
      { kind: 'number', key: 'jM', symbol: 'J_M', label: 'Motor inertia', units: U_J, unitKey: 'jUnit', min: 1e-10, max: 100, limitNote: 'Every rotor has some inertia.', help: 'Rotor inertia from the motor data sheet (plus the first gear, if it is large).' },
    ],
  },
  {
    kind: 'section',
    title: 'Load (output shaft)',
    fields: [
      { kind: 'number', key: 'nOut', symbol: 'n_out', label: 'Output speed', units: U_SPEED, unitKey: 'nOutUnit', min: 0, max: 1e6, solvable: true, solvedWhen: (_s, root) => root.solveFor === 'out', onSolve: (_s, root) => (root.solveFor = 'out'), help: 'Speed of the last driven gear. Enter a target here and solve for the input speed or the last driven gear.' },
      { kind: 'number', key: 'tOut', symbol: 'T_out', label: 'Output torque', units: U_TORQUE, unitKey: 'tOutUnit', min: 0, max: 1e9, solvable: true, solvedWhen: (_s, root) => isOut(root), onSolve: (_s, root) => (root.solveFor = 'out'), help: 'Torque at the output shaft after the mesh losses. Enter the torque the load needs and solve for the input to find the motor torque.' },
      { kind: 'number', key: 'jL', symbol: 'J_L', label: 'Load inertia', units: U_J, unitKey: 'jUnit', min: 0, max: 1e6, help: 'Inertia on the output shaft. 0 skips the inertia figures.' },
    ],
  },
];

const rpm = (w: number) => `${+(w / RPM).toPrecision(5)} rpm`;
const fmtT = (t: number) => si(t, 'N·m', 4);
const ratioText = (i: number) => (i >= 1 ? `${+i.toPrecision(5)} : 1` : `1 : ${+(1 / i).toPrecision(5)}`);
const MESH_NAME: Record<Mesh, string> = { external: 'external', internal: 'internal', belt: 'belt' };

export function compute(st: GearState): CalcReport {
  try {
    return run(st);
  } catch (e) {
    return { ...errorReport(ID, e), solveFor: st.solveFor };
  }
}

function checkStages(stages: Stage[]): void {
  if (!Array.isArray(stages) || stages.length < 1) throw new InputError('The gear train needs at least one stage.', ['A stage is one pair of gears (or two pulleys) in mesh. Add a stage with its driver and driven teeth.']);
  stages.forEach((s, k) => {
    for (const key of ['z1', 'z2', 'eta'] as const)
      if (typeof s[key] !== 'number' || !Number.isFinite(s[key])) throw new InputError(`Stage ${k + 1}: ${key === 'eta' ? 'the efficiency' : key === 'z1' ? 'the driver teeth' : 'the driven teeth'} is not a number.`, ['Every stage needs whole tooth counts and an efficiency in %.']);
    if (!(s.z1 > 0) || !(s.z2 > 0)) throw new InputError(`Stage ${k + 1}: tooth counts must be more than 0.`, ['A gear has a whole, positive number of teeth. Enter the counts from the drawing or count them on the part.']);
    if (!(s.eta > 0) || s.eta > 100) throw new InputError(`Stage ${k + 1}: the efficiency must be more than 0 % and at most 100 %.`, ['Efficiency is the share of the input power that comes out of the stage. No passive gear stage can give out more power than it takes in.']);
  });
}

function internalCheck(stages: Stage[]): CalcReport | null {
  const k = stages.findIndex((s) => s.mesh === 'internal' && s.z2 === s.z1);
  if (k < 0) return null;
  const s = stages[k];
  return failReport(ID, `Stage ${k + 1}: an internal stage needs a ring with more teeth than its pinion, but both gears have ${s.z1} teeth.`, [
    'In an internal stage one gear is a ring with its teeth on the inside and the other, the pinion, runs inside it. The pinion has to fit within the ring, so the ring always has more teeth; as a typical guideline about ten more, to keep the tips clear.',
    'Either gear may drive: a pinion driving its ring reduces the speed, a ring driving its pinion steps it up.',
    'To fix it, give one of the two gears more teeth, or change the stage type to external gears.',
  ]);
}

function run(st: GearState): CalcReport {
  for (const k of ['nIn', 'tIn', 'nOut', 'tOut', 'jM', 'jL'] as const)
    if (typeof st[k] !== 'number' || !Number.isFinite(st[k])) throw new InputError(`${LABEL[k]} is not a number.`, [`${LABEL[k]} needs a finite number.`]);
  const s: GearState = { ...st, stages: st.stages.map((x) => ({ ...x })) };
  checkStages(s.stages);
  if (!(s.jM > 0)) throw new InputError('Motor inertia must be more than 0.', ['Every rotor has some inertia. Take it from the motor data sheet.']);
  const warnings: string[] = [];
  const notes: string[] = [];
  const last = s.stages[s.stages.length - 1];

  let zExact: number | null = null;
  if (s.solveFor === 'z2') {
    if (!(s.nOut > 0))
      return failReport(ID, 'The output speed must be more than 0 to size the last gear for it.', [
        'The last driven gear sets the output speed: n_out = n_in ÷ (total ratio). A finite gear cannot bring a turning motor to a standstill.',
        'Enter the output speed you want (more than 0).',
      ], { solveFor: s.solveFor });
    if (!(s.nIn > 0))
      return failReport(ID, 'The input speed must be more than 0 to size the last gear for a target output speed.', [
        'With the motor standing still every gear stands still, so no tooth count gives the target output speed.',
        'Enter the motor speed.',
      ], { solveFor: s.solveFor });
    const others = s.stages.slice(0, -1).reduce((p, x) => p * stageRatio(x), 1);
    const need = s.nIn / s.nOut / others;
    zExact = need * last.z1;
    const z = Math.round(zExact);
    // internal last stage: keep the role the user set up (pinion drives ring = reduction, ring drives pinion = step-up)
    const was = st.stages[st.stages.length - 1];
    if (last.mesh === 'internal' && was.z2 !== was.z1 && z >= Z_MIN && z <= Z_MAX && (was.z2 > was.z1 ? z <= last.z1 : z >= last.z1)) {
      const reduce = was.z2 > was.z1;
      return failReport(ID, `The target output speed needs the last stage to ${reduce ? 'step up' : 'reduce'} the speed (${ratioText(need)}), but in it the ${reduce ? 'pinion drives the ring, which can only reduce it' : 'ring drives the pinion, which can only step it up'}.`, [
        `With the other stages as they are, the last stage has to give ${ratioText(need)}: its driven gear would need ${+zExact.toPrecision(4)} teeth against a ${last.z1}-tooth driver.`,
        'In an internal stage the ring always has more teeth than its pinion. A pinion driving its ring therefore always reduces the speed, and a ring driving its pinion always steps it up.',
        reduce ? 'To fix it, enter the ring as the driver (driver teeth more than driven teeth), change the stage type to external gears, or change the other stages.' : 'To fix it, enter the pinion as the driver, change the stage type to external gears, or change the other stages.',
      ], { solveFor: s.solveFor });
    }
    if (z < Z_MIN || z > Z_MAX) {
      const which = z < Z_MIN ? 'fewer than' : 'more than';
      const zt = +zExact.toPrecision(4);
      return failReport(ID, `The last driven gear would need ${zt} ${zt === 1 ? 'tooth' : 'teeth'}, ${which} this page allows (${z < Z_MIN ? Z_MIN : Z_MAX}).`, [
        `The last stage has to give a ratio of ${+need.toPrecision(4)} : 1, so with a ${last.z1}-tooth driver its driven gear needs ${+zExact.toPrecision(4)} teeth.`,
        { eq: 'z₂ = z₁ × n_in ÷ (n_out × ratio of the other stages)' },
        z < Z_MIN ? 'To fix it, use a larger driver in the last stage, a lower input speed, or remove a stage.' : 'To fix it, add a stage (split the reduction), use a smaller driver in the last stage, or lower the input speed.',
      ], { solveFor: s.solveFor });
    }
    last.z2 = z;
  }
  const bad = internalCheck(s.stages);
  if (bad) return { ...bad, solveFor: s.solveFor };

  const tr = train(s.stages);
  if (s.solveFor === 'in') {
    s.nIn = s.nOut * tr.ratio;
    s.tIn = s.tOut / (tr.ratio * tr.eff);
  } else {
    if (s.solveFor === 'out') s.nOut = s.nIn / tr.ratio;
    s.tOut = s.tIn * tr.ratio * tr.eff;
  }
  const nOutAct = s.nIn / tr.ratio;
  const pIn = s.tIn * s.nIn;
  const pOut = pIn * tr.eff;

  // ── warnings
  // 2/sin²20° = 17.1, quoted in practice as 17 teeth
  const zMin = Math.floor(minTeethNoUndercut(20));
  s.stages.forEach((x, k) => {
    if (x.mesh === 'belt') return;
    const small = Math.min(x.z1, x.z2);
    if (small < zMin) warnings.push(`Stage ${k + 1}: a ${small}-tooth gear is below the 17 teeth a 20° full-depth involute pinion needs to avoid undercut. Use a profile-shifted pinion (ask the gear maker) or at least 17 teeth.`);
    const diff = Math.abs(x.z2 - x.z1);
    if (x.mesh === 'internal' && diff > 0 && diff < 10) warnings.push(`Stage ${k + 1}: the ring has only ${diff} more ${diff === 1 ? "tooth" : "teeth"} than its pinion. A typical guideline for standard 20° internal gears is at least about 10, to avoid tip interference; a smaller difference needs profile-shifted gears designed by the gear maker.`);
  });
  if (s.solveFor === 'z2' && zExact != null) {
    const err = (nOutAct - s.nOut) / s.nOut;
    if (Math.abs(err) > 0.01) warnings.push(`With whole teeth the output speed is ${rpm(nOutAct)}, ${(err * 100).toFixed(1)} % from the target. For a closer match change the driver teeth of the last stage, or split the ratio over another stage.`);
  }
  if (tr.ratio < 1) notes.push('The train steps the speed up (ratio below 1): torque falls by the same factor.');

  // ── inertia
  const hasLoad = s.jL > 0;
  const jRef = s.jL / tr.ratio ** 2;
  const iOpt = hasLoad ? optimumRatio(s.jM, s.jL) : null;
  const iOptEta = hasLoad ? optimumRatio(s.jM, s.jL, tr.eff) : null;
  const acc = loadAccel(s.tIn, s.jM, s.jL, tr.ratio, tr.eff);
  const accBest = iOptEta != null ? loadAccel(s.tIn, s.jM, s.jL, iOptEta, tr.eff) : null;

  const item = (key: string, label: string, value: number | string | null, unit: string, display: string, extra: Partial<ResultItem> = {}): ResultItem => ({ key, label, value, unit, display, ...extra });
  const dirText = tr.dir === 1 ? 'same direction as the input' : 'opposite to the input';
  const primary: ResultItem[] = [];
  if (s.solveFor === 'z2') primary.push(item(`stages.${s.stages.length - 1}.z2`, `Driven teeth, stage ${s.stages.length}`, last.z2, '', `${last.z2} teeth`, { symbol: 'z₂', solved: true, primary: true, note: `exact ${+zExact!.toPrecision(5)} → ${rpm(nOutAct)}` }));
  if (s.solveFor === 'in') {
    primary.push(item('nIn', 'Input speed', s.nIn, 'rad/s', rpm(s.nIn), { symbol: 'n_in', solved: true, primary: true }));
    primary.push(item('tIn', 'Input torque', s.tIn, 'N·m', fmtT(s.tIn), { symbol: 'T_in', solved: true, primary: true, note: `for ${fmtT(s.tOut)} at the output` }));
  }
  primary.push(item('ratio', 'Total ratio', tr.ratio, '', ratioText(tr.ratio), { symbol: 'i', primary: true, note: `${dirText}` }));
  if (s.solveFor !== 'in') {
    primary.push(item('nOut', 'Output speed', s.solveFor === 'out' ? s.nOut : nOutAct, 'rad/s', rpm(s.solveFor === 'out' ? s.nOut : nOutAct), { symbol: 'n_out', solved: s.solveFor === 'out', primary: true, note: `${si(nOutAct, 'rad/s', 4)}` }));
    primary.push(item('tOut', 'Output torque', s.tOut, 'N·m', fmtT(s.tOut), { symbol: 'T_out', solved: true, primary: true, note: `efficiency ${(tr.eff * 100).toFixed(1)} %` }));
  } else primary.push(item('eff', 'Overall efficiency', tr.eff, '', `${(tr.eff * 100).toFixed(2)} %`, { symbol: 'η', primary: true }));

  const g1 = 'Transmission';
  const rest: ResultItem[] = [
    item('direction', 'Output direction', tr.dir, '', tr.dir === 1 ? 'same as input' : 'opposite to input', { group: g1 }),
    ...(s.solveFor !== 'in' ? [item('eff', 'Overall efficiency', tr.eff, '', `${(tr.eff * 100).toFixed(2)} %`, { symbol: 'η', group: g1 })] : []),
    item('pIn', 'Input power', pIn, 'W', si(pIn, 'W', 4), { symbol: 'P_in', group: g1 }),
    item('pOut', 'Output power', pOut, 'W', si(pOut, 'W', 4), { symbol: 'P_out', group: g1 }),
    item('pLoss', 'Power lost in the train', pIn - pOut, 'W', si(pIn - pOut, 'W', 4), { symbol: 'P_loss', group: g1, note: 'heat in the meshes and bearings' }),
    item('ratioNeeded', 'Ratio for the target speed', s.nOut > 0 ? s.nIn / s.nOut : null, '', s.nOut > 0 ? ratioText(s.nIn / s.nOut) : '—', { group: g1, note: 'input speed ÷ output speed' }),
  ];
  const g2 = 'Inertia & acceleration';
  rest.push(
    item('jRef', 'Load inertia at the motor', jRef, 'kg·m²', `${+(jRef / 1e-4).toPrecision(4)} kg·cm²`, { symbol: 'J_L/i²', group: g2 }),
    item('inertiaRatio', 'Inertia ratio', jRef / s.jM, '', `${+(jRef / s.jM).toPrecision(4)} : 1`, { symbol: 'J_L/(i²J_M)', group: g2, note: 'reflected load ÷ motor' }),
    item('iOpt', 'Optimum ratio', iOpt, '', iOpt != null ? ratioText(iOpt) : '—', { symbol: 'i_opt', group: g2, note: hasLoad ? '√(J_L/J_M), lossless' : 'no load inertia given' }),
    item('iOptEta', 'Optimum ratio with losses', iOptEta, '', iOptEta != null ? ratioText(iOptEta) : '—', { symbol: 'i_opt,η', group: g2, note: hasLoad ? '√(J_L/(η·J_M))' : undefined }),
    item('accLoad', 'Load acceleration', acc, 'rad/s²', `${si(acc, 'rad/s²', 4)}`, { symbol: 'α_L', group: g2, note: accBest != null && accBest > 0 ? `from T_in, ${((acc / accBest) * 100).toFixed(1)} % of the best ratio` : 'from T_in, no load inertia' }),
    item('accMotor', 'Motor acceleration', acc * tr.ratio, 'rad/s²', si(acc * tr.ratio, 'rad/s²', 4), { symbol: 'α_M', group: g2 }),
  );
  notes.push('Gear and shaft inertias, backlash and the friction of an unloaded train are not included; add large gear inertias to the motor or load inertia.');

  // ── per-stage table
  const rows: TableSpec['rows'] = [];
  const display: Record<string, string>[] = [];
  let n = s.nIn;
  let t = s.tIn;
  s.stages.forEach((x, k) => {
    n /= stageRatio(x);
    t *= stageRatio(x) * stageEff(x);
    const c = tr.cum[k];
    rows.push({ stage: k + 1, mesh: MESH_NAME[x.mesh], z: `${x.z1}:${x.z2}`, ratio: stageRatio(x), cum: c.ratio, eff: stageEff(x) * 100, n, t, dir: c.dir === 1 ? 'same' : 'opposite' });
    display.push({ ratio: ratioText(stageRatio(x)), cum: ratioText(c.ratio), eff: `${(stageEff(x) * 100).toFixed(2)} %`, n: rpm(n), t: fmtT(t) });
  });
  const table: TableSpec = {
    id: 'stages',
    title: 'Stage by stage',
    columns: [
      { key: 'stage', label: 'Stage', align: 'right' },
      { key: 'mesh', label: 'Type', align: 'left' },
      { key: 'z', label: 'z₁:z₂', align: 'right' },
      { key: 'ratio', label: 'Ratio', align: 'right' },
      { key: 'cum', label: 'Total so far', align: 'right' },
      { key: 'eff', label: 'η stage', align: 'right' },
      { key: 'n', label: 'Speed out', unit: 'rad/s', align: 'right' },
      { key: 't', label: 'Torque out', unit: 'N·m', align: 'right' },
      { key: 'dir', label: 'Turns vs input', align: 'left' },
    ],
    rows,
    display,
  };

  return {
    calc: ID,
    ok: true,
    solveFor: s.solveFor,
    results: [...primary, ...rest],
    graphs: graphs(s, tr.ratio, tr.eff, hasLoad, iOptEta),
    tables: [table],
    warnings,
    notes,
    summary: `${s.stages.length} stage${s.stages.length > 1 ? 's' : ''} · ${ratioText(tr.ratio)} · ${rpm(s.nIn)} → ${rpm(nOutAct)} · ${fmtT(s.tIn)} → ${fmtT(s.tOut)} · ${dirText}`,
    details: { ratio: tr.ratio, eff: tr.eff, dir: tr.dir, cum: tr.cum, jRef, iOpt, iOptEta, acc, accBest, nOutActual: nOutAct, zExact },
  };
}

const LABEL: Record<string, string> = { nIn: 'Input speed', tIn: 'Input torque', nOut: 'Output speed', tOut: 'Output torque', jM: 'Motor inertia', jL: 'Load inertia' };

function graphs(s: GearState, i: number, eta: number, hasLoad: boolean, iOpt: number | null): GraphSpec[] {
  const out: GraphSpec[] = [];
  // shaft by shaft: speed and torque along the train
  const xs = [0];
  const ns = [s.nIn / RPM];
  const ts = [s.tIn];
  let n = s.nIn;
  let t = s.tIn;
  s.stages.forEach((x, k) => {
    n /= stageRatio(x);
    t *= stageRatio(x) * stageEff(x);
    xs.push(k + 1);
    ns.push(n / RPM);
    ts.push(t);
  });
  if (hasLoad && s.tIn > 0) {
    const lo = Math.min(i, iOpt!) / 10;
    const hi = Math.max(i, iOpt!) * 10;
    const N = 241;
    const r = Array.from({ length: N }, (_, k) => lo * (hi / lo) ** (k / (N - 1)));
    out.push({
      id: 'accel',
      title: 'Load acceleration vs ratio',
      x: { label: 'Total ratio i', unit: '', log: true },
      y: [{ id: 'a', label: 'Load acceleration', unit: 'rad/s²', includeZero: true }],
      series: [
        { label: `With losses (η ${(eta * 100).toFixed(1)} %)`, x: r, y: r.map((q) => loadAccel(s.tIn, s.jM, s.jL, q, eta)), width: 2.2 },
        { label: 'Lossless', x: r, y: r.map((q) => loadAccel(s.tIn, s.jM, s.jL, q, 1)), color: '#9a8f7a', dash: [4, 3], width: 1.5 },
      ],
      vlines: [{ value: i, label: `i = ${+i.toPrecision(3)}` }, { value: iOpt!, label: `i_opt = ${+iOpt!.toPrecision(3)}`, color: '#2f7d4f', dash: [2, 3] }],
      markers: [{ x: i, y: loadAccel(s.tIn, s.jM, s.jL, i, eta), label: si(loadAccel(s.tIn, s.jM, s.jL, i, eta), 'rad/s²', 3) }],
    });
  }
  out.push({
    id: 'shafts',
    title: 'Speed & torque along the train',
    x: { label: 'Shaft (0 = motor)', unit: '', integer: true },
    y: [
      { id: 'n', label: 'Speed', unit: 'rpm', includeZero: true },
      { id: 't', label: 'Torque', unit: 'N·m', side: 'right', includeZero: true },
    ],
    series: [
      { label: 'Speed', x: xs, y: ns, axis: 'n', width: 2.2 },
      { label: 'Torque', x: xs, y: ts, axis: 't', color: '#c47b17', width: 1.8 },
    ],
    markers: xs.map((x, k) => ({ x, y: ns[k], axis: 'n', label: '' })),
  });
  return out;
}

export const def: CalcDef<GearState> = {
  id: ID,
  version: '0.1.1',
  method:
    'Simple and compound gear trains: i = Π z₂/z₁, direction from the number of external meshes and idlers (Shigley, Mechanical Engineering Design, §13-13); T_out = η·i·T_in; reflected inertia J_L/i² and the optimum ratio √(J_L/J_M) for the fastest acceleration of an inertia load (Hughes & Drury, Electric Motors and Drives, ch. 1), with losses √(J_L/(η·J_M)). Solving for the last driven gear rounds to whole teeth.',
  fields,
  defaults,
  // Solving for z₂ rounds to whole teeth, so a round trip from a z₂-solved state returns the rounded speed,
  // not the typed target (harness "roundtrip" flags in that direction are expected; style guide §12.3).
  solve: {
    default: 'out',
    analysis: 'out',
    options: [
      { key: 'out', label: 'Output speed and torque from the gears' },
      { key: 'in', label: 'Motor speed and torque for a wanted output' },
      { key: 'z2', label: 'Last driven gear for a target output speed' },
    ],
  },
  compute,
  examples: [
    { id: 'two-stage-spur', label: 'Two-stage spur reduction 18:72 · 20:60 (12 : 1)', state: defaults() },
    { id: 'solve-teeth', label: 'Last gear for 110 rpm from 1500 rpm (whole teeth)', state: { ...defaults(), solveFor: 'z2', stages: [stage(18, 72), stage(20, 75)], nIn: 1500 * RPM, nOut: 110 * RPM, tIn: 2 } },
    { id: 'motor-for-load', label: 'Motor speed and torque for 60 rpm and 20 N·m', state: { ...defaults(), solveFor: 'in', stages: [stage(17, 85), stage(18, 72), stage(20, 60)], nOut: 60 * RPM, tOut: 20, jL: 0.5 } },
    { id: 'planet-belt', label: 'Belt 20:40, then an 18-tooth pinion in a 90-tooth ring', state: { ...defaults(), stages: [stage(20, 40, 'belt', 97), stage(18, 90, 'internal', 98)], nIn: 3000 * RPM, tIn: 0.3 } },
    { id: 'idler-undercut', label: 'Edge case: 12-tooth pinion with an idler (undercut warning)', state: { ...defaults(), stages: [stage(12, 48, 'external', 98, 1)], nIn: 3000 * RPM, tIn: 0.5 } },
  ],
};
