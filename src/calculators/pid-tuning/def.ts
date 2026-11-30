/** PID tuning — calculator definition (FOPDT model, tuning rules, closed-loop simulation). DOM-free. */

import type { CalcDef, CalcReport, GraphSpec, ResultItem, TableSpec } from '@/core/calc/types';
import { InputError, errorReport, failReport } from '@/core/calc/types';
import type { FieldSpec } from '@/core/form/form';
import { si } from '@/core/units';
import { RULES, fromStepTest, horizonFor, simulate, stepTimes, toSeries, tune, ultimate, type Ctrl, type Fopdt, type Gains, type RuleKey, type SimResult } from './model';

export interface PidState {
  solveFor: 'gains';
  modelForm: 'direct' | 'step';
  k: number;
  tau: number;
  theta: number;
  t28: number;
  t63: number;
  tauUnit: string;
  thetaUnit: string;
  t28Unit: string;
  t63Unit: string;
  tauCUnit: string;
  ctrl: Ctrl;
  rule: RuleKey;
  tauC: number | null;
  test: 'setpoint' | 'load';
  osMax: number;
}

/** Each time field has its own unit, so a solved time can move to a readable one (µs … h). */
export const U_TIME: Record<string, number> = { s: 1, 'µs': 1e-6, ms: 1e-3, min: 60, h: 3600 };
const ID = 'motor/pid-tuning';

/** A lag-dominant process such as a small heater or a speed loop with a slow sensor: K = 1, τ = 10 s, θ = 2 s. */
export const defaults = (): PidState => ({
  solveFor: 'gains',
  modelForm: 'direct',
  k: 1,
  tau: 10,
  theta: 2,
  ...stepTimes(10, 2),
  tauUnit: 's',
  thetaUnit: 's',
  t28Unit: 's',
  t63Unit: 's',
  tauCUnit: 's',
  ctrl: 'PID',
  rule: 'amigo',
  tauC: null,
  test: 'setpoint',
  osMax: 20,
});

const stepGiven = (root: any) => root.modelForm === 'step';

const fields: FieldSpec[] = [
  {
    kind: 'section',
    title: 'Process model (FOPDT)',
    fields: [
      { kind: 'number', key: 'k', symbol: 'K', label: 'Process gain', min: 1e-9, max: 1e9, limitNote: 'The process must respond to the controller output. For a process that falls when the output rises, enter the size of the gain and set the controller to reverse acting.', help: 'Steady change of the measurement per unit change of the controller output (e.g. °C per % heater power), from an open-loop step test.' },
      {
        kind: 'number', key: 'tau', symbol: 'τ', label: 'Time constant', units: U_TIME, unitKey: 'tauUnit', min: 1e-9, max: 1e9, solvable: true, limitNote: 'A first-order process always has some lag.',
        solvedWhen: (_s, root) => stepGiven(root), onSolve: (_s, root) => (root.modelForm = 'step'), onUnsolve: (_s, root) => (root.modelForm = 'direct'),
        help: 'Time from the end of the dead time to 63.2 % of the final change. Solved when the model is fitted from a step test.',
      },
      {
        kind: 'number', key: 'theta', symbol: 'θ', label: 'Dead time', units: U_TIME, unitKey: 'thetaUnit', min: 1e-9, max: 1e9, solvable: true,
        limitNote: 'The tuning rules all divide by the dead time; every real loop has some (sensor lag, sampling, transport).',
        solvedWhen: (_s, root) => stepGiven(root), onSolve: (_s, root) => (root.modelForm = 'step'), onUnsolve: (_s, root) => (root.modelForm = 'direct'),
        help: 'Time after the step before the measurement starts to move (plus the smaller lags lumped in). A digital loop adds about half a sample period.',
      },
      {
        kind: 'number', key: 't28', symbol: 't₂₈', label: 'Time to 28.3 %', units: U_TIME, unitKey: 't28Unit', min: 1e-9, max: 3e9, solvable: true,
        solvedWhen: (_s, root) => !stepGiven(root), onSolve: (_s, root) => (root.modelForm = 'direct'), onUnsolve: (_s, root) => (root.modelForm = 'step'),
        help: 'From an open-loop step test: time from the step until the measurement has made 28.3 % of its final change.',
      },
      {
        kind: 'number', key: 't63', symbol: 't₆₃', label: 'Time to 63.2 %', units: U_TIME, unitKey: 't63Unit', min: 1e-9, max: 3e9, solvable: true,
        solvedWhen: (_s, root) => !stepGiven(root), onSolve: (_s, root) => (root.modelForm = 'direct'), onUnsolve: (_s, root) => (root.modelForm = 'step'),
        help: 'Time from the step until the measurement has made 63.2 % of its final change. The page fits τ and θ to these two points.',
      },
    ],
  },
  {
    kind: 'section',
    title: 'Controller',
    fields: [
      { kind: 'select', key: 'ctrl', label: 'Controller', options: [{ value: 'PID', label: 'PID' }, { value: 'PI', label: 'PI' }, { value: 'P', label: 'P only' }] },
      { kind: 'select', key: 'rule', label: 'Rule shown', options: RULES.map((r) => ({ value: r.key, label: r.name })), help: 'The rule whose gains fill the result cards and the drawing. The table and the graph compare all of them.' },
      { kind: 'number', key: 'tauC', symbol: 'τ_c', label: 'SIMC closed-loop τ', units: U_TIME, unitKey: 'tauCUnit', min: 0, max: 1e9, optional: true, zeroHint: '= θ', help: 'Desired closed-loop time constant for the SIMC rule. Blank uses τ_c = θ, Skogestad’s choice for a fast response with good robustness; larger is slower and more robust.' },
    ],
  },
  {
    kind: 'section',
    title: 'Simulation',
    fields: [
      { kind: 'select', key: 'test', label: 'Step applied to', options: [{ value: 'setpoint', label: 'Setpoint (tracking)' }, { value: 'load', label: 'Load at the process input' }] },
      { kind: 'number', key: 'osMax', symbol: 'M_p,max', label: 'Overshoot limit', suffix: '%', min: 0, max: 200, visible: (s) => s.test !== 'load', help: 'Largest setpoint overshoot you accept: rules above it are marked red in the table.' },
    ],
  },
];

const ruleName = (k: RuleKey) => RULES.find((r) => r.key === k)!.name;
const fmtS = (t: number) => (Number.isFinite(t) ? si(t, 's', 4) : '∞');
const fmtG = (v: number) => (Number.isFinite(v) ? +v.toPrecision(4) + '' : '—');

export function compute(st: PidState): CalcReport {
  try {
    return run(st);
  } catch (e) {
    return { ...errorReport(ID, e), solveFor: st.solveFor };
  }
}

const NAME: Record<string, string> = { k: 'Process gain', tau: 'Time constant', theta: 'Dead time', t28: 'Time to 28.3 %', t63: 'Time to 63.2 %', osMax: 'Overshoot limit' };

function run(st: PidState): CalcReport {
  for (const key of ['k', 'tau', 'theta', 't28', 't63', 'osMax'] as const)
    if (typeof st[key] !== 'number' || !Number.isFinite(st[key])) throw new InputError(`${NAME[key]} is not a number.`, [`${NAME[key]} needs a finite number.`]);
  if (!(st.k > 0)) throw new InputError('Process gain must be more than 0.', ['The process gain is how far the measurement moves per unit of controller output. Enter its size; for a reverse-acting process set the controller to reverse acting.']);
  const s: PidState = { ...st };
  let p: Fopdt;
  if (s.modelForm === 'step') {
    if (!(s.t63 > s.t28))
      return failReport(ID, `The time to 63.2 % (${fmtS(s.t63)}) must be later than the time to 28.3 % (${fmtS(s.t28)}).`, [
        'After a step, the measurement of a first-order process with dead time rises steadily, so it reaches 28.3 % of its final change before 63.2 %.',
        'Read both times from the same step test, measured from the moment of the step.',
      ], { solveFor: s.solveFor });
    const fit = fromStepTest(s.t28, s.t63);
    if (!(fit.theta > 0))
      return failReport(ID, `The step test shows no dead time: the time to 28.3 % (${fmtS(s.t28)}) must be more than a third of the time to 63.2 % (${fmtS(s.t63)}).`, [
        'The two-point fit gives the time constant τ = 1.5 × (t₆₃ − t₂₈) and the dead time θ = t₆₃ − τ.',
        { eq: `θ = 1.5 × t₂₈ − 0.5 × t₆₃ = ${fmtS(1.5 * s.t28 - 0.5 * s.t63)}` },
        'A response that is already at 28.3 % so early rises faster at the start than a first-order lag can, so it does not fit this model (it may have overshoot or an inverse response). Check the readings; if the process really has no dead time, enter the model directly with a small dead time such as the sample period.',
      ], { solveFor: s.solveFor });
    s.tau = fit.tau;
    s.theta = fit.theta;
    p = { k: s.k, tau: s.tau, theta: s.theta };
  } else {
    if (!(s.tau > 0)) throw new InputError('Time constant must be more than 0.', ['A first-order process always has some lag. Read it from a step test: the time from the end of the dead time to 63.2 % of the final change.']);
    if (!(s.theta > 0)) throw new InputError('Dead time must be more than 0.', ['Every tuning rule here divides by the dead time. Every real loop has some: transport delay, sensor lag, or half a sample period for a digital controller.']);
    p = { k: s.k, tau: s.tau, theta: s.theta };
    const tt = stepTimes(s.tau, s.theta);
    s.t28 = tt.t28;
    s.t63 = tt.t63;
  }
  const tauC = s.tauC != null && s.tauC > 0 ? s.tauC : p.theta;
  const ult = ultimate(p);
  const warnings: string[] = [];
  const notes: string[] = [];

  // ── every rule: gains and simulation
  const gainsAll = RULES.map((r) => tune(r.key, s.ctrl, p, tauC));
  const hz = horizonFor(p, tauC, gainsAll);
  const all = RULES.map((r, i) => {
    const g = gainsAll[i];
    const sim = g ? simulate(p, g, s.test, hz) : null;
    return { ...r, g, sim };
  });
  const sel = all.find((x) => x.key === s.rule) ?? all[0];
  const g = sel.g;
  const sim = sel.sim;
  const osLim = s.osMax / 100;
  // the overshoot limit is for setpoint steps; after a load step the peak deviation is not overshoot
  const overLim = (x: SimResult) => s.test === 'setpoint' && x.overshoot > osLim + 1e-12;
  const judge = (x: SimResult | null): 'pass' | 'warn' | 'fail' | '' => (!x ? '' : !x.stable ? 'fail' : overLim(x) ? 'fail' : x.settling == null ? 'warn' : 'pass');

  const ratio = p.theta / p.tau;
  if (ratio < 0.1) warnings.push(`Dead time is under a tenth of the time constant (θ/τ = ${ratio.toPrecision(2)}): the process is lag-dominated. The Ziegler–Nichols and Cohen–Coon rules then give very high gains and oscillation; SIMC or AMIGO are safer.`);
  if (ratio > 1) warnings.push(`Dead time is longer than the time constant (θ/τ = ${ratio.toPrecision(2)}): the process is delay-dominated. Ziegler–Nichols and Cohen–Coon were fitted to processes with less dead time and tend to oscillate here; prefer SIMC or AMIGO.`);
  if (!g) warnings.push(`${ruleName(s.rule)} has no rule for a P-only controller: choose PI or PID, or another rule.`);
  if (sim && !sim.stable) warnings.push(`With the ${ruleName(s.rule)} gains the simulated loop is unstable. Lower the gain (SIMC with a larger τ_c is the most direct knob) or check the model.`);
  else if (sim && overLim(sim)) warnings.push(`${ruleName(s.rule)} overshoots by ${(sim.overshoot * 100).toFixed(1)} %, above the ${s.osMax} % limit. Try SIMC (raise τ_c for less overshoot) or AMIGO.`);
  else if (sim && sim.settling == null) warnings.push(`${ruleName(s.rule)} does not settle within 2 % inside the simulated ${fmtS(hz)}: the response is slow or keeps oscillating.`);
  if (s.ctrl === 'PID' && s.rule === 'simc') notes.push('For a first-order model SIMC gives a PI controller; derivative action appears only for a second-order model (Skogestad 2003). The PI settings are shown.');
  if (s.ctrl === 'P') notes.push('A P-only controller leaves a steady offset: the measurement settles at K·Kp/(1 + K·Kp) of the setpoint. Settling is measured to that final value.');
  notes.push(`Simulation: ideal-form PID, proportional and integral on the error, derivative on the measurement with a filter Td/${10}; no output limit. Step ${fmtS(hz / 20000)}, ${fmtS(hz)} simulated.`);

  const item = (key: string, label: string, value: number | null, unit: string, display: string, extra: Partial<ResultItem> = {}): ResultItem => ({ key, label, value, unit, display, ...extra });
  const ti = g && Number.isFinite(g.ti) ? g.ti : null;
  const td = g && g.td > 0 ? g.td : g ? 0 : null;
  const ser = g ? toSeries(g) : null;
  const osText = (x: SimResult | null) => (!x ? '—' : !x.stable ? 'unstable' : `${(x.overshoot * 100).toFixed(1)} %`);
  const tsText = (x: SimResult | null) => (!x ? '—' : !x.stable ? '—' : x.settling == null ? `> ${fmtS(hz)}` : fmtS(x.settling));
  const tone = judge(sim);
  const results: ResultItem[] = [
    item('kp', 'Proportional gain', g ? g.kp : null, '', g ? fmtG(g.kp) : '—', { symbol: 'K_p', primary: true, note: ruleName(s.rule) + (s.rule === 'simc' ? ` · τ_c = ${fmtS(tauC)}` : '') }),
    item('ti', 'Integral time', ti, 's', ti != null ? fmtS(ti) : g ? 'none' : '—', { symbol: 'T_i', primary: true }),
    item('td', 'Derivative time', td, 's', td ? fmtS(td) : g ? 'none' : '—', { symbol: 'T_d', primary: true }),
    item('overshoot', s.test === 'setpoint' ? 'Overshoot' : 'Peak deviation', sim && sim.stable ? sim.overshoot : null, '', osText(sim), { symbol: 'M_p', primary: true, tone: tone === 'fail' ? 'fail' : '', note: s.test === 'load' ? '% of K × load step' : undefined }),
    item('settling', 'Settling time (2 %)', sim && sim.stable ? sim.settling : null, 's', tsText(sim), { symbol: 't_s', primary: true, tone: tone === 'warn' ? 'warn' : '' }),
    item('ki', 'Integral gain', g && ti ? g.kp / ti : g ? 0 : null, '1/s', g && ti ? si(g.kp / ti, '/s', 4) : g ? '0' : '—', { symbol: 'K_i', group: 'Parallel form (Kp + Ki/s + Kd·s)', note: 'Kp/Ti' }),
    item('kd', 'Derivative gain', g ? g.kp * g.td : null, 's', g ? si(g.kp * g.td, 's', 4) : '—', { symbol: 'K_d', group: 'Parallel form (Kp + Ki/s + Kd·s)', note: 'Kp·Td' }),
    item('kpSeries', 'Series gain', ser ? ser.kp : null, '', ser ? fmtG(ser.kp) : g ? 'no real series form' : '—', { symbol: 'K_c', group: 'Series form Kc(1 + 1/τI s)(1 + τD s)', note: g && !ser ? 'needs Ti ≥ 4·Td' : undefined }),
    item('tiSeries', 'Series integral time', ser && Number.isFinite(ser.ti) ? ser.ti : null, 's', ser && Number.isFinite(ser.ti) ? fmtS(ser.ti) : '—', { symbol: 'τ_I', group: 'Series form Kc(1 + 1/τI s)(1 + τD s)' }),
    item('tdSeries', 'Series derivative time', ser ? ser.td : null, 's', ser ? (ser.td > 0 ? fmtS(ser.td) : 'none') : '—', { symbol: 'τ_D', group: 'Series form Kc(1 + 1/τI s)(1 + τD s)' }),
    item('tau', 'Time constant', p.tau, 's', fmtS(p.tau), { symbol: 'τ', group: 'Process', solved: s.modelForm === 'step', note: s.modelForm === 'step' ? '1.5 × (t₆₃ − t₂₈)' : undefined }),
    item('theta', 'Dead time', p.theta, 's', fmtS(p.theta), { symbol: 'θ', group: 'Process', solved: s.modelForm === 'step', note: s.modelForm === 'step' ? 't₆₃ − τ' : undefined }),
    item('t28', 'Time to 28.3 %', s.t28, 's', fmtS(s.t28), { symbol: 't₂₈', group: 'Process', solved: s.modelForm !== 'step' }),
    item('t63', 'Time to 63.2 %', s.t63, 's', fmtS(s.t63), { symbol: 't₆₃', group: 'Process', solved: s.modelForm !== 'step' }),
    item('ratio', 'Dead-time ratio', ratio, '', `θ/τ = ${ratio.toPrecision(3)}`, { group: 'Process', note: `normalised θ/(θ+τ) = ${(p.theta / (p.theta + p.tau)).toFixed(3)}` }),
    item('ku', 'Ultimate gain', ult.ku, '', fmtG(ult.ku), { symbol: 'K_u', group: 'Process', note: 'P gain at the stability limit' }),
    item('pu', 'Ultimate period', ult.pu, 's', fmtS(ult.pu), { symbol: 'P_u', group: 'Process' }),
    item('iae', 'IAE (unit step)', sim && sim.stable ? sim.iae : null, 's', sim && sim.stable ? fmtS(sim.iae) : '—', { symbol: 'IAE', group: 'Simulation', note: s.ctrl === 'P' ? 'about the final value (offset excluded)' : undefined }),
    item('uPeak', 'Peak controller output', sim && sim.stable ? sim.uPeak : null, '', sim && sim.stable ? fmtG(sim.uPeak) : '—', { symbol: 'u_max', group: 'Simulation', note: 'per unit step' }),
  ];

  const table: TableSpec = {
    id: 'rules',
    title: `All rules, ${s.ctrl} controller (ideal form)`,
    columns: [
      { key: 'rule', label: 'Rule', align: 'left' },
      { key: 'kp', label: 'Kp', align: 'right' },
      { key: 'ti', label: 'Ti', unit: 's', align: 'right' },
      { key: 'td', label: 'Td', unit: 's', align: 'right' },
      { key: 'ki', label: 'Ki', unit: '1/s', align: 'right' },
      { key: 'kd', label: 'Kd', unit: 's', align: 'right' },
      { key: 'os', label: s.test === 'setpoint' ? 'Overshoot' : 'Peak', align: 'right' },
      { key: 'ts', label: 'Settling', unit: 's', align: 'right' },
      { key: 'iae', label: 'IAE', unit: 's', align: 'right' },
    ],
    rows: all.map((x) => ({
      rule: x.short,
      kp: x.g ? x.g.kp : null,
      ti: x.g && Number.isFinite(x.g.ti) ? x.g.ti : null,
      td: x.g ? x.g.td : null,
      ki: x.g && Number.isFinite(x.g.ti) ? x.g.kp / x.g.ti : null,
      kd: x.g ? x.g.kp * x.g.td : null,
      os: x.sim && x.sim.stable ? x.sim.overshoot * 100 : null,
      ts: x.sim && x.sim.stable ? x.sim.settling : null,
      iae: x.sim && x.sim.stable ? x.sim.iae : null,
    })),
    display: all.map((x) => ({
      kp: x.g ? fmtG(x.g.kp) : 'n/a',
      ti: x.g ? (Number.isFinite(x.g.ti) ? fmtS(x.g.ti) : '—') : 'n/a',
      td: x.g ? (x.g.td > 0 ? fmtS(x.g.td) : '—') : 'n/a',
      ki: x.g ? (Number.isFinite(x.g.ti) ? si(x.g.kp / x.g.ti, '/s', 4) : '—') : 'n/a',
      kd: x.g ? (x.g.td > 0 ? si(x.g.kp * x.g.td, 's', 4) : '—') : 'n/a',
      os: osText(x.sim),
      ts: tsText(x.sim),
      iae: x.sim && x.sim.stable ? fmtS(x.sim.iae) : '—',
    })),
    rowTones: all.map((x) => judge(x.sim)),
    note: s.test === 'setpoint' ? `Green: stable, settles within 2 % and overshoots at most ${s.osMax} %. Yellow: does not settle in the simulated ${fmtS(hz)}. Red: unstable or above the overshoot limit.` : `Green: stable and back within 2 % of K after the load step. Yellow: not back within the simulated ${fmtS(hz)}. Red: unstable. Peak: largest deviation in % of K.`,
  };

  return {
    calc: ID,
    ok: true,
    solveFor: s.solveFor,
    status: sim ? (tone === 'pass' && s.test === 'setpoint' ? { text: 'MEETS LIMIT', tone: 'pass' } : tone === 'fail' ? { text: sim.stable ? 'OVERSHOOT' : 'UNSTABLE', tone: 'fail' } : undefined) : undefined,
    results,
    graphs: graphs(all, s, hz),
    tables: [table],
    warnings,
    notes,
    summary: `K ${fmtG(p.k)}, τ ${fmtS(p.tau)}, θ ${fmtS(p.theta)} · ${s.ctrl} by ${ruleName(s.rule)}: Kp ${g ? fmtG(g.kp) : '—'}, Ti ${ti != null ? fmtS(ti) : '—'}, Td ${td ? fmtS(td) : '—'}`,
    details: { gains: Object.fromEntries(all.map((x) => [x.key, x.g])), ku: ult.ku, pu: ult.pu, horizon: hz, tauC },
  };
}

const COLORS: Record<RuleKey, string> = { 'zn-step': '#4f8a8b', 'zn-ult': '#c47b17', cc: '#6b5b95', simc: '#2f7d4f', amigo: '#1f4e5f' };

function graphs(all: { key: RuleKey; short: string; g: Gains | null; sim: SimResult | null }[], s: PidState, hz: number): GraphSpec[] {
  const ok = all.filter((x) => x.sim && x.sim.stable);
  const series = (pick: (x: SimResult) => number[]) =>
    ok.map((x) => ({ label: x.short, x: x.sim!.t, y: pick(x.sim!), color: COLORS[x.key], width: x.key === s.rule ? 2.6 : 1.4 }));
  const ref = s.test === 'setpoint' ? 1 : 0;
  const selSim = all.find((x) => x.key === s.rule)?.sim;
  const yLim = s.ctrl === 'P' && selSim ? selSim.final : 1;
  const y: GraphSpec = {
    id: 'response',
    title: s.test === 'setpoint' ? 'Setpoint step response' : 'Load step response',
    x: { label: 'Time', unit: 's' },
    y: [{ id: 'y', label: s.test === 'setpoint' ? 'Measurement y / setpoint' : 'Measurement y per unit load', unit: '', includeZero: true }],
    series: [{ label: s.test === 'setpoint' ? 'Setpoint' : 'Setpoint (0)', x: [0, hz], y: [ref, ref], color: '#9a8f7a', dash: [2, 3], width: 1.2, noReadout: true }, ...series((r) => r.y)],
    // a P-only loop settles below the setpoint: the limit is drawn about the shown rule's final value
    hlines: s.test === 'setpoint' && s.osMax > 0 ? [{ value: yLim * (1 + s.osMax / 100), label: `limit ${s.osMax} %`, color: '#8b1e1e', dash: [5, 4] }] : [],
    legend: 'below',
  };
  const u: GraphSpec = {
    id: 'output',
    title: 'Controller output',
    x: { label: 'Time', unit: 's' },
    y: [{ id: 'u', label: 'Controller output u per unit step', unit: '', includeZero: true }],
    series: series((r) => r.u),
    legend: 'below',
  };
  return [y, u];
}

export const def: CalcDef<PidState> = {
  id: ID,
  version: '0.1.1',
  method:
    'FOPDT model K·e^(−θs)/(τs+1) (optionally fitted from the 28.3 % and 63.2 % step-test times); Ziegler–Nichols step-response and ultimate-gain rules (Ku, Pu exact for the model), Cohen–Coon, SIMC (Skogestad, J. Process Control 13, 2003, eqs. 23–28) and AMIGO (Åström & Hägglund, Advanced PID Control, 2006, eqs. 7.5 and 7.7), all in the ideal form with parallel and series equivalents; closed-loop step responses simulated with the exact plant discretisation and a dead-time buffer.',
  fields,
  defaults,
  solve: { default: 'gains', analysis: 'gains', options: [{ key: 'gains', label: 'Controller gains from the process model' }] },
  compute,
  controls: {
    modelForm: (raw) => {
      const v = String(raw);
      if (!['direct', 'step'].includes(v)) throw new Error('modelForm must be one of "direct", "step"');
      return v;
    },
  },
  examples: [
    { id: 'lag-amigo-pid', label: 'Lag-dominant process (τ 10 s, θ 2 s), AMIGO PID', state: defaults() },
    { id: 'skogestad-case5', label: 'Skogestad 2003 case 5: e^(−s)/(4s+1), SIMC PI, τ_c = θ', state: { ...defaults(), k: 1, tau: 4, theta: 1, ...stepTimes(4, 1), ctrl: 'PI', rule: 'simc', tauC: null } },
    { id: 'amigo-ex71', label: 'Åström–Hägglund ex. 7.1 (K 1, L 0.075, T 1.04), AMIGO PID', state: { ...defaults(), k: 1, tau: 1.04, theta: 0.075, ...stepTimes(1.04, 0.075), ctrl: 'PID', rule: 'amigo' } },
    { id: 'step-test', label: 'From a step test: 28.3 % at 40 s, 63.2 % at 90 s, load step', state: { ...defaults(), modelForm: 'step', k: 2.5, t28: 40, t63: 90, ctrl: 'PI', rule: 'simc', test: 'load' } },
    { id: 'delay-dominant', label: 'Edge case: dead time 3 × τ (delay-dominated), ZN ultimate PID', state: { ...defaults(), k: 1, tau: 1, theta: 3, ...stepTimes(1, 3), ctrl: 'PID', rule: 'zn-ult' } },
  ],
};
