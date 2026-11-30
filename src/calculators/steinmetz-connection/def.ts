/** Steinmetz connection (three-phase motor on single phase) — calculator definition. DOM-free. */

import type { CalcDef, CalcReport, GraphSpec, ResultItem } from '@/core/calc/types';
import { InputError, errorReport, failReport } from '@/core/calc/types';
import type { FieldSpec } from '@/core/form/form';
import { si } from '@/core/units';
import { U_CAP, U_OHM } from '@/core/unitsets';
import { U_SPEED } from '@/calculators/dc-motor-speed/def';
import { HP, U_POWER } from '@/calculators/induction-motor-slip/def';
import { KRAUSE_3HP, RPM, type Machine, curvePoints, SQ3, syncRpm } from '@/calculators/induction-motor-slip/model';
import { type Conn, balanceC, balancedAt, bestC, deratedPoint, ruleC, rulePower, steinmetzAt } from './model';

export type StSolve = 'c' | 'pN' | 'an';
export type StMode = 'rule' | 'circuit';

export interface StState {
  solveFor: StSolve;
  mode: StMode;
  vS: number;
  f: number;
  conn: Conn;
  vM: number;
  pN: number;
  pNUnit?: string;
  iN: number;
  c: number;
  cUnit?: string;
  cStart: number;
  cStartUnit?: string;
  p: number;
  nN: number;
  nNUnit?: string;
  n: number;
  nUnit?: string;
  r1: number;
  x1: number;
  r2: number;
  x2: number;
  xm: number;
  pRot: number;
  /** Frequency at which the circuit reactances are given (they are scaled to the supply frequency). */
  fX: number;
}

/** A 1.1 kW 230/400 V motor in delta on a 230 V 50 Hz single-phase supply (rule of thumb). Circuit data: Krause's 3 hp machine. */
export const defaults = (): StState => ({
  solveFor: 'c',
  mode: 'rule',
  vS: 230,
  f: 50,
  conn: 'delta',
  vM: 230,
  pN: 1100,
  pNUnit: 'kW',
  iN: 4.5,
  c: 77e-6,
  cUnit: 'µF',
  cStart: 150e-6,
  cStartUnit: 'µF',
  p: 4,
  nN: 1425 * RPM,
  nNUnit: 'rpm',
  n: 1458 * RPM,
  nUnit: 'rpm',
  ...KRAUSE_3HP,
  pRot: 0,
  fX: 60,
});

const circ = (s: any) => s.mode === 'circuit';
const ohm = (key: keyof Machine, symbol: string, label: string, min: number): FieldSpec => ({ kind: 'number', key, symbol, label, units: U_OHM, unitKey: `${key}Unit`, min, max: 1e6, visible: circ, help: `Per phase of the star equivalent${key.startsWith('x') ? ', at the circuit-data frequency (scaled to the supply frequency)' : ''}.` });

const fields: FieldSpec[] = [
  {
    kind: 'section',
    title: 'Supply and motor',
    fields: [
      { kind: 'number', key: 'vS', symbol: 'V', label: 'Supply voltage', unit: 'V', min: 1, max: 1e5, help: 'Single-phase supply, connected across two motor terminals.' },
      { kind: 'number', key: 'f', symbol: 'f', label: 'Frequency', unit: 'Hz', min: 1, max: 1000 },
      {
        kind: 'select', key: 'mode', label: 'Method',
        options: [{ value: 'rule', label: 'Rule of thumb from the rating' }, { value: 'circuit', label: 'Equivalent circuit (unbalance, derating)' }],
        apply: (v, _s, r) => {
          // keep the speeds below synchronous speed when the frequency or poles changed while in rule mode
          const ns = (120 * r.f) / r.p;
          if (v === 'circuit' && Number.isFinite(ns) && ns > 0) {
            if (!(r.nN / RPM < ns)) r.nN = 0.95 * ns * RPM;
            if (!(r.n / RPM < ns)) r.n = 0.972 * ns * RPM;
          }
          if (v === 'circuit' && r.solveFor === 'pN') r.solveFor = 'an';
          if (v === 'rule' && r.solveFor === 'an') r.solveFor = 'c';
        },
      },
      { kind: 'select', key: 'conn', label: 'Winding connection', options: [{ value: 'delta', label: 'Delta (Δ)' }, { value: 'wye', label: 'Star (Y)' }] },
      { kind: 'number', key: 'vM', symbol: 'V_N', label: 'Motor voltage', unit: 'V', min: 1, max: 1e5, help: 'Rated line voltage for the chosen connection: 230 V for a 230 V Δ / 400 V Y motor in delta. It should match the supply.' },
      { kind: 'number', key: 'pN', symbol: 'P_N', label: 'Rated output', units: U_POWER, unitKey: 'pNUnit', min: 0, max: 1e7, solvable: true, visible: (s) => !circ(s), help: 'Nameplate shaft power (three-phase rating).' },
      { kind: 'number', key: 'iN', symbol: 'I_N', label: 'Rated current', unit: 'A', min: 0, max: 1e5, visible: (s) => !circ(s), help: 'Nameplate line current for the chosen connection. Gives the balance-formula capacitor I_N/(ωV), valid only if the motor runs at PF 0.5; 0 skips it.' },
    ],
  },
  {
    kind: 'section',
    title: 'Capacitors',
    fields: [
      { kind: 'number', key: 'c', symbol: 'C_run', label: 'Run capacitor', units: U_CAP, unitKey: 'cUnit', min: 0, max: 1, solvable: true, help: 'From the free motor terminal to one supply line. The rule of thumb or, in circuit mode, the value for the least voltage unbalance at the running speed.' },
      { kind: 'number', key: 'cStart', symbol: 'C_start', label: 'Start capacitor', units: U_CAP, unitKey: 'cStartUnit', min: 0, max: 1, visible: circ, help: 'Switched in parallel with the run capacitor during run-up only (centrifugal switch, relay or timer).' },
    ],
  },
  {
    kind: 'section',
    title: 'Equivalent circuit (per phase, star equivalent)',
    collapsed: false,
    visible: circ,
    fields: [
      { kind: 'number', key: 'p', symbol: 'p', label: 'Number of poles', integer: true, min: 2, max: 96, visible: circ, limitNote: 'Each pole pair has a north and a south pole, so a winding has at least 2 poles.' },
      { kind: 'number', key: 'nN', symbol: 'n_N', label: 'Rated speed', units: U_SPEED, unitKey: 'nNUnit', min: 1e-3, max: 1e5, visible: circ, help: 'Full-load speed on a balanced supply: sets the rated winding current used for the derating.' },
      { kind: 'number', key: 'n', symbol: 'n', label: 'Running speed', units: U_SPEED, unitKey: 'nUnit', min: 0, max: 1e5, visible: circ, help: 'Speed on the single-phase supply at which the unbalance and currents are shown.' },
      ohm('r1', 'R₁', 'Stator resistance', 0),
      ohm('x1', 'X₁', 'Stator leakage', 0),
      ohm('r2', 'R₂', 'Rotor resistance', 1e-6),
      ohm('x2', 'X₂', 'Rotor leakage', 0),
      ohm('xm', 'X_M', 'Magnetising X', 1e-6),
      { kind: 'number', key: 'pRot', symbol: 'P_rot', label: 'Rotational loss', unit: 'W', min: 0, max: 1e9, visible: circ },
      { kind: 'number', key: 'fX', symbol: 'f_X', label: 'Circuit data at', unit: 'Hz', min: 1, max: 1000, visible: circ, help: 'Frequency at which the reactances were measured or published (60 Hz for the default Krause machine). They are scaled by f/f_X.' },
    ],
  },
];

const ID = 'motor/steinmetz-connection';
const pct = (x: number) => `${(100 * x).toFixed(1)} %`;
const rpmT = (n: number) => `${n.toFixed(Math.abs(n) < 100 ? 2 : 0)} rpm`;
const NAME: Record<string, string> = { vS: 'Supply voltage', f: 'Frequency', vM: 'Motor voltage', pN: 'Rated output', iN: 'Rated current', c: 'Run capacitor', cStart: 'Start capacitor', p: 'Number of poles', nN: 'Rated speed', n: 'Running speed', r1: 'Stator resistance', x1: 'Stator leakage', r2: 'Rotor resistance', x2: 'Rotor leakage', xm: 'Magnetising X', pRot: 'Rotational loss', fX: 'Circuit data frequency' };

export function compute(st: StState): CalcReport {
  try {
    return run(st);
  } catch (err) {
    return errorReport(ID, err);
  }
}

function run(st: StState): CalcReport {
  for (const k of Object.keys(NAME) as (keyof StState)[])
    if (typeof st[k] !== 'number' || !Number.isFinite(st[k] as number)) throw new InputError(`${NAME[k]} is not a number.`, [`${NAME[k]} needs a finite number.`]);
  const isC = st.mode === 'circuit';
  let sv: StSolve = st.solveFor;
  if (isC && sv === 'pN') sv = 'an';
  if (!isC && sv === 'an') sv = 'c';
  const warnings: string[] = [];
  const notes: string[] = [];
  const report: CalcReport = { calc: ID, ok: true, solveFor: sv, results: [], graphs: [], tables: [], warnings, notes };
  const item = (key: string, label: string, value: number | string | null, unit: string, display: string, extra: Partial<ResultItem> = {}): ResultItem => ({ key, label, value, unit, display, ...extra });
  const R = report.results;
  const mismatch = Math.abs(st.vM - st.vS) / st.vS;
  if (mismatch > 0.1)
    warnings.push(`The winding is rated ${si(st.vM, 'V', 3)} in this connection but the supply is ${si(st.vS, 'V', 3)}: ${st.vM > st.vS ? 'the motor is under-fluxed and gives far less torque' : 'the windings are over-fluxed and overheat'}. Choose the connection whose voltage matches the supply (delta for a 230 V Δ / 400 V Y motor on 230 V).`);

  if (!isC) {
    let c = st.c;
    let pN = st.pN;
    if (sv === 'c') c = ruleC(pN, st.vS, st.f);
    else {
      if (!(c > 0)) throw new InputError('Run capacitor must be more than 0 when solving for the motor power.', ['The rule of thumb scales the capacitor with the motor power, so a 0 µF capacitor matches no motor. Enter the capacitor you have.']);
      pN = rulePower(c, st.vS, st.f);
      if (pN > 1e7)
        return failReport(ID, `The run capacitor (${si(c, 'F', 3)}) would suit a motor of ${si(pN, 'W', 3)}, far beyond any motor run this way.`, [
          'The rule of thumb is about 70 µF per kW at 230 V and 50 Hz. Check the capacitor’s unit (µF, not mF).',
        ], { solveFor: sv });
    }
    if (sv === 'c') R.push(item('c', 'Run capacitor', c, 'F', si(c, 'F', 4), { symbol: 'C_run', solved: true, primary: true, note: pN > 0 ? `${(c / 1e-6 / (pN / 1000)).toFixed(1)} µF/kW at ${si(st.vS, 'V', 3)}, ${si(st.f, 'Hz', 3)}` : 'no motor power entered' }));
    else R.push(item('pN', 'Motor rating', pN, 'W', si(pN, 'W', 4), { symbol: 'P_N', solved: true, primary: true, note: `${(pN / HP).toFixed(2)} hp` }));
    R.push(item('cStartRule', 'Start capacitor', 2 * c, 'F', `up to ${si(2 * c, 'F', 3)}`, { symbol: 'C_start', primary: true, note: 'about 2 × C_run, run-up only' }));
    R.push(item('pOutRule', 'Usable output', 0.8 * pN, 'W', `≈ ${si(0.8 * pN, 'W', 3)}`, { symbol: 'P', primary: true, note: 'about 80 % of rated' }));
    const g = 'Rules and checks';
    if (st.iN > 0) {
      const cb = balanceC(st.iN, st.vS, st.f);
      R.push(item('cBal', 'Balance-formula C', cb, 'F', si(cb, 'F', 4), { symbol: 'C_bal', group: g, note: `I_N/(ωV): exact only at PF 0.5; too large at light load` }));
      notes.push('The balance formula C = I/(ωV) balances the motor only at the load where its power factor is 0.5. With the rated current it is usually too large at light load and overloads one winding; use the equivalent-circuit method to check a capacitor.');
      if (Math.abs(cb / c - 1) > 0.35) notes.push(`The capacitor from the rated current (${si(cb, 'F', 3)}) and from the per-kW rule (${si(c, 'F', 3)}) differ by more than a third: check the rated current and power for the chosen connection.`);
    }
    R.push(
      item('tStartRule', 'Starting torque', 0.3, '', '≈ 30 % of rated (20–50 %)', { symbol: 'T_start', group: g, note: 'run capacitor only' }),
      item('vCap', 'Capacitor voltage', st.vS, 'V', `≥ ${si(st.vS, 'V', 3)} rms`, { symbol: 'V_C', group: g, note: 'equals V at balance; more at light load' }),
      item('perKw', 'Rule constant', 70e-6, 'F', `70 µF/kW at 230 V, 50 Hz`, { symbol: 'k', group: g, note: 'scaled as 1/(f·V²)' }),
    );
    notes.push('Rule of thumb from secondary citations of German trade textbooks (70 µF/kW, start capacitor up to 2× run, about 80 % output, about 30 % starting torque) are from German trade textbooks; use the equivalent-circuit method to see the real unbalance and derating of a given motor.');
    notes.push('Use AC motor-run capacitors (IEC 60252-1); for the start capacitor a motor-start type, switched out after run-up.');
    report.summary = `${si(st.vS, 'V', 3)} ${si(st.f, 'Hz', 3)} single phase, ${st.conn === 'delta' ? 'Δ' : 'Y'} motor of ${si(pN, 'W', 3)} → C_run ≈ ${si(c, 'F', 3)}`;
    report.details = { c, pN };
    report.graphs = [ruleGraph(st, c, pN)];
    return report;
  }

  // ── equivalent circuit
  if (!(st.p >= 2) || st.p % 2 !== 0) throw new InputError(`The number of poles (${st.p}) must be an even number of at least 2.`, ['Every pole pair has one north and one south pole, so the pole count is even: 2, 4, 6…']);
  const kx = st.f / st.fX; // reactances scale with frequency
  const m: Machine = { r1: st.r1, x1: st.x1 * kx, r2: st.r2, x2: st.x2 * kx, xm: st.xm * kx };
  const ns = syncRpm(st.f, st.p);
  const ws = (4 * Math.PI * st.f) / st.p;
  const sN = (ns - st.nN / RPM) / ns;
  if (!(sN > 0 && sN < 1))
    throw new InputError(`The rated speed (${rpmT(st.nN / RPM)}) must be below the synchronous speed (${rpmT(ns)}).`, ['An induction motor runs a few percent below the speed of its rotating field, 120·f/p. Check the rated speed, the pole count and the frequency.']);
  const s = (ns - st.n / RPM) / ns;
  if (!(s > 0 && s <= 1))
    return failReport(ID, `The running speed (${rpmT(st.n / RPM)}) must be below the synchronous speed (${rpmT(ns)}).`, [
      'On a single-phase supply the motor runs below synchronous speed like on three phases; at or above it the machine makes no driving torque.',
      `Enter a running speed between 0 and ${rpmT(ns)}, usually close to the rated speed (${rpmT(st.nN / RPM)}).`,
    ], { solveFor: sv });
  const rated = balancedAt(m, st.vM, st.f, st.p, sN, st.conn, st.pRot);
  const cHi = 20 * balanceC(rated.iL, st.vS, st.f);
  let c = st.c;
  if (sv === 'c') c = bestC(m, st.vS, st.f, st.p, s, cHi);
  const op = steinmetzAt(m, st.vS, st.f, st.p, c, s, st.conn, st.pRot);
  const cp = curvePoints(m, st.vS / SQ3, ws);
  const der = deratedPoint(m, st.vS, st.f, st.p, c, st.conn, st.pRot, rated.iW, Math.min(cp.sMax, 0.99));
  const t1 = steinmetzAt(m, st.vS, st.f, st.p, c, 1, st.conn, 0).tInd;
  const t2 = steinmetzAt(m, st.vS, st.f, st.p, c + st.cStart, 1, st.conn, 0).tInd;
  const tBal = cp.tStart;

  if (sv === 'c') R.push(item('c', 'Run capacitor', c, 'F', si(c, 'F', 4), { symbol: 'C_run', solved: true, primary: true, note: `least unbalance at ${rpmT(st.n / RPM)}` }));
  R.push(item('vuf', 'Voltage unbalance', op.vuf, '', pct(op.vuf), { symbol: 'V₋/V₊', primary: true, tone: op.vuf > 0.2 ? 'warn' : '', note: `V₂₃ ${si(op.v23, 'V', 3)}, V₃₁ ${si(op.v31, 'V', 3)}` }));
  R.push(item('pDer', 'Derated output', der ? der.pOut : 0, 'W', der ? si(der.pOut, 'W', 3) : '0 W', { symbol: 'P_max', primary: true, note: der && rated.pOut > 0 ? `${pct(der.pOut / rated.pOut)} of the balanced rating` : 'a winding is overloaded at no load' }));
  R.push(item('tStartC', 'Starting torque', t2, 'N·m', si(t2, 'N·m', 3), { symbol: 'T_start', primary: true, note: `${pct(t2 / tBal)} of 3-phase start · ${pct(t1 / tBal)} with C_run only` }));
  const g1 = `At ${rpmT(st.n / RPM)} (s = ${(100 * s).toFixed(2)} %)`;
  const wn = st.conn === 'delta' ? ['I_12', 'I_23', 'I_31'] : ['I_1', 'I_2', 'I_3'];
  R.push(
    item('tInd', 'Torque', op.tInd, 'N·m', si(op.tInd, 'N·m', 4), { symbol: 'T', group: g1, note: `P_out ${si(op.pOut, 'W', 3)}` }),
    ...op.wind.map((x, i) => item(`iw${i + 1}`, `Winding current ${i + 1}`, x, 'A', si(x, 'A', 4), { symbol: wn[i], group: g1, tone: x > rated.iW * 1.0001 ? 'warn' : '', note: i === 0 ? `rated ${si(rated.iW, 'A', 3)}` : '' })),
    item('vC', 'Capacitor voltage', op.vC, 'V', si(op.vC, 'V', 4), { symbol: 'V_C', group: g1, tone: op.vC > 1.1 * st.vS ? 'warn' : '' }),
    item('iSup', 'Supply current', op.iSup, 'A', si(op.iSup, 'A', 4), { symbol: 'I_S', group: g1, note: `PF ${op.pf.toFixed(3)}` }),
  );
  const g2 = 'Reference and derating';
  R.push(
    item('pRated', 'Balanced rated output', rated.pOut, 'W', si(rated.pOut, 'W', 4), { symbol: 'P_N', group: g2, note: `at ${rpmT(st.nN / RPM)}, ${si(st.vM, 'V', 3)} three-phase` }),
    item('iRated', 'Rated winding current', rated.iW, 'A', si(rated.iW, 'A', 4), { symbol: 'I_w,N', group: g2 }),
    item('nDer', 'Speed at derated output', der ? (1 - der.s) * ws : null, 'rad/s', der ? rpmT(((1 - der.s) * ws) / RPM) : '—', { symbol: 'n_max', group: g2, note: der && 'limitedBy' in der ? 'limited by breakdown torque' : 'hottest winding at rated current' }),
    item('cRule', 'Rule-of-thumb C', ruleC(rated.pOut, st.vS, st.f), 'F', si(ruleC(rated.pOut, st.vS, st.f), 'F', 3), { symbol: 'C_rule', group: g2, note: '70 µF/kW, scaled' }),
    item('cBalC', 'Balance-formula C', balanceC(rated.iL, st.vS, st.f), 'F', si(balanceC(rated.iL, st.vS, st.f), 'F', 3), { symbol: 'C_bal', group: g2, note: 'I_L,N/(ωV)' }),
  );
  if (op.wMax > rated.iW * 1.0001) warnings.push(`The hottest winding carries ${si(op.wMax, 'A', 3)}, above its rated ${si(rated.iW, 'A', 3)}, at ${rpmT(st.n / RPM)}: the motor overheats. ${der ? `Load it less (up to ${si(der.pOut, 'W', 3)}) or change the capacitor.` : 'Change the capacitor (solve for the best one).'}`);
  if (op.vC > 1.1 * st.vS) warnings.push(`The capacitor sees ${si(op.vC, 'V', 3)}, more than the supply: choose a capacitor rated for at least that (run capacitors are rated in V AC).`);
  if (!der) warnings.push('Even unloaded, one winding carries more than its rated current with this capacitor: reduce the run capacitor.');
  if (t2 < 0.1 * tBal) warnings.push('The starting torque is under 10 % of the three-phase value: the motor may not start under load. Add or enlarge the start capacitor.');
  if (sN > 0.15) warnings.push(`The rated slip (${(100 * sN).toFixed(1)} %) is implausible for an induction motor (usually 1–8 %): check the rated speed, the pole count and the frequency.`);
  if (c === 0) warnings.push('No run capacitor: once started the motor runs as a single-phase motor (shown here), but it has no starting torque and is heavily unbalanced. Add a run capacitor.');
  if (Math.abs(kx - 1) > 0.01) notes.push(`The circuit reactances (given at ${si(st.fX, 'Hz', 3)}) are scaled by ${kx.toFixed(3)} to ${si(st.f, 'Hz', 3)}; a ${si(st.fX, 'Hz', 3)} motor on ${si(st.f, 'Hz', 3)} also needs its voltage scaled by the same factor to keep its flux.`);
  notes.push('Circuit mode uses the equivalent-circuit motor below (by default Krause’s 3 hp machine), not the rule-mode rating and current.');
  notes.push('Equivalent-circuit analysis with symmetrical components; the negative-sequence impedance is the circuit at slip 2 − s. Saturation and the extra heating from the negative-sequence rotor current at its high frequency are not modelled.');
  report.summary = `${si(st.vS, 'V', 3)} single phase, C_run = ${si(c, 'F', 3)}: unbalance ${pct(op.vuf)} at ${rpmT(st.n / RPM)} · derated to ${der ? si(der.pOut, 'W', 3) : '0 W'}`;
  report.details = { c, s, op, rated, der, tStart: [t1, t2, tBal], vS: st.vS };
  report.graphs = circuitGraphs(st, m, c, s, rated.iW, ws);
  return report;
}

function ruleGraph(st: StState, c: number, pN: number): GraphSpec {
  const top = Math.max(2 * pN, 1000);
  const ps = Array.from({ length: 51 }, (_, k) => (top * k) / 50);
  return {
    id: 'c-vs-power',
    title: 'Run capacitor vs motor power',
    x: { label: 'Motor rated output', unit: 'W' },
    y: [{ id: 'c', label: 'Capacitance', unit: 'F', includeZero: true }],
    series: [
      { label: `C_run at ${si(st.vS, 'V', 3)}`, x: ps, y: ps.map((p) => ruleC(p, st.vS, st.f)), color: '#1f4e5f', width: 2.2 },
      { label: 'C_start (2×)', x: ps, y: ps.map((p) => 2 * ruleC(p, st.vS, st.f)), color: '#c47b17', width: 1.4, dash: [5, 3] },
    ],
    markers: [{ x: pN, y: c, label: si(c, 'F', 3) }],
  };
}

function circuitGraphs(st: StState, m: Machine, c: number, s: number, iW: number, ws: number): GraphSpec[] {
  const N = 121;
  const ss = Array.from({ length: N }, (_, k) => 1 - (k / (N - 1)) * (1 - 1e-4));
  const xs = ss.map((x) => ((1 - x) * ws) / RPM);
  const one = ss.map((x) => steinmetzAt(m, st.vS, st.f, st.p, c, x, st.conn, 0));
  const strt = ss.map((x) => steinmetzAt(m, st.vS, st.f, st.p, c + st.cStart, x, st.conn, 0).tInd);
  const bal = ss.map((x) => balancedAt(m, st.vS, st.f, st.p, x, st.conn, 0).tInd);
  const op = steinmetzAt(m, st.vS, st.f, st.p, c, s, st.conn, 0);
  const tq: GraphSpec = {
    id: 'torque',
    title: 'Torque vs speed',
    x: { label: 'Rotor speed', unit: 'rpm' },
    y: [{ id: 't', label: 'Torque', unit: 'N·m', includeZero: true }],
    series: [
      { label: '3-phase', x: xs, y: bal, color: '#9a8f7a', width: 1.4, dash: [5, 3] },
      { label: 'C_run', x: xs, y: one.map((o) => o.tInd), color: '#1f4e5f', width: 2.2 },
      { label: 'C_run + C_start', x: xs, y: strt, color: '#c47b17', width: 1.6 },
    ],
    markers: [{ x: ((1 - s) * ws) / RPM, y: op.tInd, label: si(op.tInd, 'N·m', 3) }],
  };
  const cur: GraphSpec = {
    id: 'winding-current',
    title: 'Winding currents vs speed',
    x: { label: 'Rotor speed', unit: 'rpm' },
    y: [{ id: 'i', label: 'Winding current', unit: 'A', includeZero: true }],
    series: [0, 1, 2].map((k) => ({ label: `winding ${k + 1}`, x: xs, y: one.map((o) => o.wind[k]), color: ['#1f4e5f', '#4f8a8b', '#6b5b95'][k], width: 1.6 })),
    hlines: [{ value: iW, label: `rated ${si(iW, 'A', 3)}`, color: '#8b1e1e', dash: [6, 4] }],
    vlines: [{ value: ((1 - s) * ws) / RPM, label: rpmT(((1 - s) * ws) / RPM) }],
  };
  return [tq, cur];
}

export const def: CalcDef<StState> = {
  id: ID,
  version: '0.1.1',
  method:
    'Rule of thumb: C_run ≈ 70 µF/kW at 230 V 50 Hz (Springer, Fachkunde Elektrotechnik, after DIN 48501), scaled ∝ P/(f·V²); start capacitor up to 2 × C_run; output ≈ 80 % (Hille). Balance condition derived from KCL at the free terminal: exact balance needs the motor at PF 0.5 and C = I_L/(ωV). Equivalent-circuit method: symmetrical components with Z₊ = Z(s), Z₋ = Z(2 − s) (Fitzgerald & Kingsley; Chapman), torque from the sequence rotor currents, derating where the hottest winding reaches its rated current.',
  fields,
  defaults,
  solve: {
    default: 'c',
    analysis: (s) => (s.mode === 'circuit' ? 'an' : 'c'),
    options: [
      { key: 'c', label: 'Run capacitor (rule of thumb, or least unbalance in circuit mode)' },
      { key: 'pN', label: 'Motor power for a capacitor (rule of thumb)' },
      { key: 'an', label: 'Analyse the entered capacitor (equivalent circuit)' },
    ],
  },
  // Harness notes (legitimate): the circuit-mode analysis option 'an' has no unknown input box (all its answers are
  // results); 'c' in circuit mode is an optimisation (least unbalance), so solving it from an 'an' state with another C
  // does not return the entered C.
  sync: (s) => {
    if (s.mode === 'circuit' && s.solveFor === 'pN') s.solveFor = 'an';
    if (s.mode !== 'circuit' && s.solveFor === 'an') s.solveFor = 'c';
  },
  compute,
  examples: [
    { id: 'default', label: '1.1 kW 230 V Δ motor on 230 V 50 Hz: rule of thumb', state: defaults() },
    { id: 'power-from-c', label: 'Which motor suits a 50 µF capacitor? (230 V 50 Hz)', state: { ...defaults(), solveFor: 'pN', c: 50e-6 } },
    { id: 'krause-best-c', label: 'Krause 3 hp 220 V motor on 220 V 60 Hz: best C at 1750 rpm', state: { ...defaults(), mode: 'circuit', solveFor: 'c', vS: 220, f: 60, fX: 60, conn: 'delta', vM: 220, p: 4, nN: 1710 * RPM, n: 1750 * RPM, cStart: 300e-6, ...KRAUSE_3HP, pRot: 0 } },
    { id: 'krause-bal-c', label: 'Same motor with 107 µF (I_N/ωV): too large, a winding overloads', state: { ...defaults(), mode: 'circuit', solveFor: 'an', vS: 220, f: 60, fX: 60, conn: 'delta', vM: 220, p: 4, nN: 1710 * RPM, n: 1710 * RPM, c: 107e-6, cStart: 200e-6, ...KRAUSE_3HP, pRot: 0 } },
    { id: 'star', label: 'Star-connected 3 hp motor (220 V Y) on 220 V: winding currents', state: { ...defaults(), mode: 'circuit', solveFor: 'an', vS: 220, f: 60, fX: 60, conn: 'wye', vM: 220, p: 4, nN: 1710 * RPM, n: 1750 * RPM, c: 40e-6, cStart: 120e-6, ...KRAUSE_3HP, pRot: 0 } },
  ],
};
