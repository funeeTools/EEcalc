/** Induction motor slip & torque — calculator definition (inputs, solve-for, report). DOM-free. */

import type { CalcDef, CalcReport, GraphSpec, ResultItem } from '@/core/calc/types';
import { InputError, errorReport, failReport } from '@/core/calc/types';
import { brent } from '@/core/calc/solve';

/** Golden-section maximum of f on [a, b] (unimodal). */
function golden(f: (x: number) => number, a: number, b: number): number {
  const k = (Math.sqrt(5) - 1) / 2;
  for (let i = 0; i < 200 && b - a > 1e-14 * Math.max(1, Math.abs(b)); i++) {
    const x1 = b - k * (b - a);
    const x2 = a + k * (b - a);
    if (f(x1) > f(x2)) b = x2;
    else a = x1;
  }
  return (a + b) / 2;
}
import type { FieldSpec } from '@/core/form/form';
import { si } from '@/core/units';
import { U_OHM } from '@/core/unitsets';
import { U_SPEED } from '@/calculators/dc-motor-speed/def';
import { CHAPMAN_25HP, RPM, SQ3, type Machine, curvePoints, operate, syncRpm } from './model';

export type ImSolve = 's' | 'n' | 'op';
export type ImMode = 'plate' | 'circuit';

export interface ImState {
  solveFor: ImSolve;
  mode: ImMode;
  f: number;
  p: number;
  n: number;
  nUnit?: string;
  s: number;
  sUnit?: string;
  pOut: number;
  pOutUnit?: string;
  vl: number;
  conn: 'wye' | 'delta';
  r1: number;
  x1: number;
  r2: number;
  x2: number;
  xm: number;
  pRot: number;
  tL: number;
  tLUnit?: string;
}

/** Shared unit tables (also used by the VFD, Steinmetz and rotary-converter pages). 1 hp = 745.699 871 582 270 22 W (NIST SP 811 B.8, 550 ft·lbf/s). */
export const HP = 745.69987158227022;
export const U_POWER: Record<string, number> = { kW: 1e3, W: 1, hp: HP };
export const U_TORQUE: Record<string, number> = { 'N·m': 1, 'mN·m': 1e-3, 'kN·m': 1e3, 'MN·m': 1e6, 'lbf·ft': 1.3558179483314004 };
export const U_SLIP: Record<string, number> = { '%': 0.01, 'p.u.': 1 };

/** Chapman, Electric Machinery Fundamentals 4th ed., ch. 7 worked example (example numbering unverified): 460 V, 25 hp, 60 Hz, 4-pole Y motor at s = 2.2 %. */
export const defaults = (): ImState => ({
  solveFor: 's',
  mode: 'circuit',
  f: 60,
  p: 4,
  n: 1760.4 * RPM,
  nUnit: 'rpm',
  s: 0.022,
  sUnit: '%',
  pOut: 25 * HP,
  pOutUnit: 'hp',
  vl: 460,
  conn: 'wye',
  ...CHAPMAN_25HP,
  pRot: 1100,
  tL: 56.84,
  tLUnit: 'N·m',
});

const circ = (s: any) => s.mode === 'circuit';
const ohm = (key: keyof Machine, symbol: string, label: string, min: number, help: string): FieldSpec => ({ kind: 'number', key, symbol, label, units: U_OHM, unitKey: `${key}Unit`, min, max: 1e6, help, visible: circ });

const fields: FieldSpec[] = [
  {
    kind: 'section',
    title: 'Supply and machine',
    fields: [
      { kind: 'number', key: 'f', symbol: 'f', label: 'Frequency', unit: 'Hz', min: 0.1, max: 2000, help: 'Stator supply frequency: 50 or 60 Hz on the mains, anything on a drive.' },
      { kind: 'number', key: 'p', symbol: 'p', label: 'Number of poles', integer: true, min: 2, max: 96, help: 'Poles, not pole pairs: a 1500 rpm (50 Hz) or 1800 rpm (60 Hz) motor has 4 poles.', limitNote: 'A rotating field has a north and a south pole for every pole pair, so a winding has at least 2 poles.' },
      {
        kind: 'select',
        key: 'mode',
        label: 'Model',
        options: [{ value: 'plate', label: 'Nameplate (speed and slip only)' }, { value: 'circuit', label: 'Equivalent circuit (torque, current)' }],
        apply: (v, _s, r) => {
          if (v === 'plate' && r.solveFor === 'op') r.solveFor = 's';
        },
      },
    ],
  },
  {
    kind: 'section',
    title: 'Speed',
    fields: [
      {
        kind: 'number', key: 'n', symbol: 'n', label: 'Rotor speed', units: U_SPEED, unitKey: 'nUnit', min: 0, max: 1e5, solvable: true,
        solvedWhen: (_s, r) => r.solveFor === 'n' || r.solveFor === 'op',
        onSolve: (_s, r) => (r.solveFor = 'n'),
        onUnsolve: (_s, r) => (r.solveFor = 's'),
        help: 'Shaft speed, e.g. the nameplate (full-load) speed. Above synchronous speed the machine generates.',
      },
      {
        kind: 'number', key: 's', symbol: 's', label: 'Slip', units: U_SLIP, unitKey: 'sUnit', min: -1, max: 1, solvable: true,
        solvedWhen: (_s, r) => r.solveFor === 's' || r.solveFor === 'op',
        onSolve: (_s, r) => (r.solveFor = 's'),
        onUnsolve: (_s, r) => (r.solveFor = 'n'),
        help: 'Fraction by which the rotor lags the rotating field: 0 at synchronous speed, 1 at standstill, negative when generating. Full-load slip is 1–5 % for most motors.',
        limitNote: 'Slip runs from 1 (standstill) through 0 (synchronous speed) to negative values when the machine generates; this page covers −1 to 1, i.e. speeds from 0 to twice synchronous speed.',
      },
      { kind: 'number', key: 'pOut', symbol: 'P_N', label: 'Rated output', units: U_POWER, unitKey: 'pOutUnit', min: 0, max: 1e9, visible: (s) => !circ(s), help: 'Nameplate shaft power, used only for the rated torque P_N/ω at the entered speed.' },
    ],
  },
  {
    kind: 'section',
    title: 'Equivalent circuit (per phase)',
    visible: circ,
    fields: [
      { kind: 'number', key: 'vl', symbol: 'V_L', label: 'Line voltage', unit: 'V', min: 1, max: 1e5, visible: circ },
      { kind: 'select', key: 'conn', label: 'Winding', options: [{ value: 'wye', label: 'Star (Y): V_φ = V_L/√3' }, { value: 'delta', label: 'Delta (Δ): V_φ = V_L' }], visible: circ },
      ohm('r1', 'R₁', 'Stator resistance', 0, 'Per-phase stator winding resistance (from a DC test, corrected to operating temperature).'),
      ohm('x1', 'X₁', 'Stator leakage', 0, 'Stator leakage reactance at the supply frequency (from the locked-rotor test).'),
      ohm('r2', 'R₂', 'Rotor resistance', 1e-6, 'Rotor resistance referred to the stator (from the locked-rotor test).'),
      ohm('x2', 'X₂', 'Rotor leakage', 0, 'Rotor leakage reactance referred to the stator, at the supply frequency.'),
      ohm('xm', 'X_M', 'Magnetising X', 1e-6, 'Magnetising reactance (from the no-load test).'),
      { kind: 'number', key: 'pRot', symbol: 'P_rot', label: 'Rotational loss', unit: 'W', min: 0, max: 1e9, visible: circ, help: 'Friction, windage and core loss, taken off the converted power (no-load test input power minus stator copper loss).' },
      {
        kind: 'number', key: 'tL', symbol: 'T_L', label: 'Load torque', units: U_TORQUE, unitKey: 'tLUnit', min: -1e7, max: 1e7, solvable: true, visible: circ,
        solvedWhen: (_s, r) => r.solveFor !== 'op',
        onSolve: (_s, r) => (r.solveFor = 's'),
        onUnsolve: (_s, r) => (r.solveFor = 'op'),
        help: 'Shaft torque of the load. Enter it (click ◎ on n or s to release) to find the speed at which the motor carries it; when the speed is given this is the shaft torque there.',
      },
    ],
  },
];

const ID = 'motor/induction-motor-slip';
const rpm = (w: number) => `${(w / RPM).toFixed(Math.abs(w / RPM) < 100 ? 2 : 1).replace("-", "−")} rpm`;
const pct = (x: number) => `${(x * 100).toFixed(Math.abs(x) < 0.1 ? 3 : 2).replace('-', '−')} %`;
const NAME: Record<string, string> = { f: 'Frequency', p: 'Number of poles', n: 'Rotor speed', s: 'Slip', pOut: 'Rated output', vl: 'Line voltage', r1: 'Stator resistance', x1: 'Stator leakage', r2: 'Rotor resistance', x2: 'Rotor leakage', xm: 'Magnetising X', pRot: 'Rotational loss', tL: 'Load torque' };

export function compute(st: ImState): CalcReport {
  try {
    return run(st);
  } catch (err) {
    return errorReport(ID, err);
  }
}

/** Significant digits that tell two close values apart (3, or 4–6 when they would round alike). */
const dg = (a: number, b: number) => { for (let d = 3; d < 6; d++) if (a.toPrecision(d) !== b.toPrecision(d)) return d; return 6; };

/** Shaft torque at slip s (induced torque less rotational loss torque). */
const shaftT = (m: Machine, vph: number, ws: number, s: number, pRot: number) => operate(m, vph, ws, s, pRot).tShaft;

function run(st: ImState): CalcReport {
  for (const k of Object.keys(NAME) as (keyof ImState)[])
    if (typeof st[k] !== 'number' || !Number.isFinite(st[k] as number)) throw new InputError(`${NAME[k]} is not a number.`, [`${NAME[k]} needs a finite number.`]);
  const s0: ImState = { ...st };
  if (s0.mode !== 'circuit' && s0.solveFor === 'op') s0.solveFor = 's';
  const sv = s0.solveFor;
  if (!(s0.f > 0)) throw new InputError('Frequency must be more than 0.', ['The rotating field turns at the supply frequency divided by the pole pairs; at 0 Hz there is no rotating field.']);
  if (!(s0.p >= 2) || s0.p % 2 !== 0)
    throw new InputError(`The number of poles (${s0.p}) must be an even number of at least 2.`, [
      'Every pole pair of the stator winding has one north and one south pole, so the pole count is always even: 2, 4, 6, 8…',
      'A motor that runs at about 1450 rpm on 50 Hz, or 1750 rpm on 60 Hz, has 4 poles. Enter the poles, not the pole pairs.',
    ]);
  const nsRpm = syncRpm(s0.f, s0.p);
  const ws = (2 * Math.PI * s0.f) / (s0.p / 2); // synchronous speed, rad/s (mechanical)
  const warnings: string[] = [];
  const notes: string[] = [];
  const report: CalcReport = { calc: ID, ok: true, solveFor: sv, results: [], graphs: [], tables: [], warnings, notes };

  const isC = s0.mode === 'circuit';
  const m: Machine = { r1: s0.r1, x1: s0.x1, r2: s0.r2, x2: s0.x2, xm: s0.xm };
  const vph = s0.conn === 'wye' ? s0.vl / SQ3 : s0.vl;
  if (isC) {
    if (!(m.r2 > 0)) throw new InputError('Rotor resistance must be more than 0.', ['Torque comes from the rotor current flowing in the rotor resistance: with none, the model has no slip and no torque. Enter the value from the locked-rotor test.']);
    if (!(m.xm > 0)) throw new InputError('Magnetising X must be more than 0.', ['The magnetising reactance carries the current that sets up the air-gap flux; with none the machine is short-circuited. Enter the value from the no-load test.']);
  }
  const cp = isC ? curvePoints(m, vph, ws) : null;

  // ── solve
  let s = s0.s;
  if (sv === 's') {
    s = (ws - s0.n) / ws;
    if (s < -1)
      return failReport(ID, `The rotor speed (${rpm(s0.n)}) is more than twice the synchronous speed (${nsRpm.toFixed(1)} rpm).`, [
        'The synchronous speed is the speed of the rotating field, set by the supply frequency and the pole count:',
        { eq: `n_s = 120 × f / p = 120 × ${+s0.f.toPrecision(4)} / ${s0.p} = ${nsRpm.toFixed(1)} rpm` },
        'An induction motor runs a few percent below it, and a few percent above it when generating. Check the speed unit, the number of poles and the frequency.',
      ], { solveFor: sv });
  } else if (sv === 'op' && cp) {
    // Harness note (roundtrip, legitimate): a constant load line can cross the torque curve twice; the operating point is
    // the stable crossing (s < s_max), so a state whose speed is beyond breakdown (e.g. after f × 10) does not round-trip,
    // and ◎ on the load torque there may report a stall: the entered speed was on the unstable branch.
    const zx = Math.hypot(cp.rth, cp.xth + m.x2);
    const sG = -m.r2 / zx; // generator pull-out slip (R_TH ≥ 0 makes the generating peak at least as large)
    const g = (x: number) => shaftT(m, vph, ws, x, s0.pRot) - s0.tL;
    // The shaft torque T_ind − P_rot/ω_m peaks at a slightly lower slip than T_ind (review 2026-11-30): search for the
    // shaft-torque extremes on each side instead of evaluating at s_max and the generating pull-out slip.
    const shaft = (x: number) => shaftT(m, vph, ws, x, s0.pRot);
    const hi = golden(shaft, 1e-9, Math.min(cp.sMax, 1)); // a high-resistance rotor peaks beyond standstill
    const lo = golden((x) => -shaft(x), Math.max(3 * sG, -0.999), -1e-12);
    const tHi = shaft(hi);
    const tLo = shaft(lo);
    if (s0.tL > tHi)
      return failReport(ID, `The load torque (${si(s0.tL, 'N·m', dg(s0.tL, tHi))}) is more than the motor can deliver at its breakdown point (${si(tHi, 'N·m', dg(s0.tL, tHi))}), so it stalls.`, [
        'An induction motor’s torque rises with slip up to the breakdown (pull-out) torque and falls beyond it. A load heavier than the breakdown torque pulls the motor down to standstill.',
        { eq: `T_shaft,max = ${si(tHi, 'N·m', 4)} at s = ${pct(hi)}${cp.sMax >= 1 ? ' (high-resistance rotor: the induced torque keeps rising towards standstill)' : ` (induced breakdown torque ${si(cp.tMax, 'N·m', 4)} at s = ${pct(cp.sMax)}, less the rotational-loss torque)`}` },
        ...(s0.pRot > 0 && cp.sMax > 0.5 ? ['The rotational loss is a constant power, so its loss torque P_rot/ω grows without limit towards standstill; for a high-resistance rotor whose torque peaks near standstill this makes the shaft-torque limit pessimistic (real friction falls with speed). Set the rotational loss to 0 to see the induced-torque limit.'] : []),
        `Lower the load torque below ${si(tHi, 'N·m', 4)}, raise the line voltage (torque grows with its square), or choose a larger motor.`,
      ], { solveFor: sv });
    if (s0.tL < tLo)
      return failReport(ID, `The load drives the machine harder (${si(-s0.tL, 'N·m', 3)}) than its generating pull-out torque (${si(-tLo, 'N·m', 3)}).`, [
        'A negative load torque drives the shaft above synchronous speed, and the machine generates. Its braking torque also has a maximum, at a negative slip; beyond it the machine cannot hold the load and runs away.',
        'Reduce the driving torque, or give the speed instead of the torque.',
      ], { solveFor: sv });
    s = g(0) === 0 ? 0 : brent(g, lo, hi, 1e-15);
  }
  if (!(s >= -1 && s <= 1)) throw new InputError(`Slip (${pct(s)}) must be between −100 % and 100 %.`, ['This page covers speeds from standstill to twice synchronous speed.']);
  const n = (1 - s) * ws;
  const fr = s * s0.f;

  // ── results
  const item = (key: string, label: string, value: number | string | null, unit: string, display: string, extra: Partial<ResultItem> = {}): ResultItem => ({ key, label, value, unit, display, ...extra });
  const R = report.results;
  if (sv === 's' || sv === 'op') R.push(item('s', 'Slip', s, '', pct(s), { symbol: 's', solved: true, primary: true, note: `Δn = ${rpm(ws - n)}` }));
  if (sv === 'n' || sv === 'op') R.push(item('n', 'Rotor speed', n, 'rad/s', rpm(n), { symbol: 'n', solved: true, primary: true, note: `${si(n, 'rad/s', 4)}` }));
  R.push(item('ns', 'Synchronous speed', ws, 'rad/s', `${nsRpm.toFixed(nsRpm < 100 ? 2 : 1)} rpm`, { symbol: 'n_s', primary: true, note: '120·f/p' }));
  R.push(item('fr', 'Rotor frequency', fr, 'Hz', si(fr, 'Hz', 4), { symbol: 'f_r', primary: !isC, note: 's·f' }));
  const gS = 'Speed';
  R.push(item('dn', 'Slip speed', ws - n, 'rad/s', rpm(ws - n), { symbol: 'Δn', group: gS, note: 'n_s − n' }));
  if (isC) R.push(item('frSp', 'Rotor frequency', fr, 'Hz', si(fr, 'Hz', 4), { symbol: 'f_r', group: gS, note: 's·f' }));
  if (n > 0) {
    // below n_s (motoring): the largest even p whose n_s is above n; above n_s (generating): the smallest even p whose n_s is below n
    const q = (120 * s0.f) / (n / RPM) / 2;
    const pImpl = 2 * (s >= 0 ? Math.floor(q) : Math.ceil(q));
    if (pImpl >= 2 && pImpl <= 96) R.push(item('pImplied', 'Poles implied by speed', pImpl, '', String(pImpl), { symbol: 'p', group: gS, note: s >= 0 ? `largest even p with n_s above ${rpm(n)}` : `generating: smallest even p with n_s below ${rpm(n)}` }));
    if (!isC && s > 0.1 && pImpl >= 2 && pImpl <= 96 && pImpl !== s0.p) warnings.push(`At ${rpm(n)} on ${si(s0.f, 'Hz', 3)} the motor most likely has ${pImpl} poles (n_s = ${syncRpm(s0.f, pImpl).toFixed(0)} rpm), not ${s0.p}: the slip of ${pct(s)} is far above the 1–5 % of a loaded motor. Check the pole count.`);
  }

  if (!isC) {
    if (s0.pOut > 0 && n > 0) R.push(item('tRated', 'Rated torque', s0.pOut / n, 'N·m', si(s0.pOut / n, 'N·m', 4), { symbol: 'T_N', primary: true, note: `P_N/ω at ${rpm(n)}` }));
    if (s < 0) warnings.push('The rotor speed is above synchronous speed: the machine is generating (negative slip). Check the pole count and frequency if this is a motor nameplate.');
    report.summary = `n_s = ${nsRpm.toFixed(1)} rpm (${s0.p} poles, ${si(s0.f, 'Hz', 3)}) · s = ${pct(s)} · f_r = ${si(fr, 'Hz', 3)}`;
    report.details = { ns: ws, s, n, fr };
    report.graphs = [plateGraph(s0.f, ws, n, s)];
    return report;
  }

  // ── equivalent circuit
  const op = operate(m, vph, ws, s, s0.pRot);
  // over the motoring range (0 < s ≤ 1) the peak is at s_max, or at standstill when s_max > 1 (high-resistance rotor)
  const cur = cp!.sMax >= 1 ? { ...cp!, tMax: cp!.tStart } : cp!;
  const iLine = s0.conn === 'wye' ? op.iA : SQ3 * op.iA;
  const st0 = operate(m, vph, ws, 1, 0);
  const iStart = s0.conn === 'wye' ? st0.iA : SQ3 * st0.iA;
  const tShaft = op.tShaft;
  if (sv !== 'op') R.push(item('tL', 'Shaft torque', tShaft, 'N·m', si(tShaft, 'N·m', 4), { symbol: 'T_L', solved: true, primary: true, note: `T_ind ${si(op.tInd, 'N·m', 4)} − P_rot/ω` }));
  else R.push(item('tInd', 'Induced torque', op.tInd, 'N·m', si(op.tInd, 'N·m', 4), { symbol: 'T_ind', primary: true, note: `load ${si(s0.tL, 'N·m', 3)} + P_rot/ω` }));
  R.push(item('iL', 'Line current', iLine, 'A', si(iLine, 'A', 4), { symbol: 'I_L', primary: true, note: `PF ${op.pf.toFixed(3)} ${op.i1[1] <= 0 ? 'lagging' : 'leading'}` }));
  const gC = 'Torque–speed curve';
  R.push(
    item('tMax', 'Breakdown torque', cur.tMax, 'N·m', si(cur.tMax, 'N·m', 4), { symbol: 'T_max', group: gC, note: tShaft > 0 ? `${(cur.tMax / tShaft).toFixed(2)} × the shaft torque` : 'pull-out torque' }),
    item('sMax', 'Slip at breakdown', cur.sMax, '', pct(cur.sMax), { symbol: 's_max', group: gC, note: cur.sMax >= 1 ? 'beyond standstill: torque peaks at start' : `n = ${rpm((1 - cur.sMax) * ws)}` }),
    item('tStart', 'Starting torque', cur.tStart, 'N·m', si(cur.tStart, 'N·m', 4), { symbol: 'T_start', group: gC, note: 's = 1' }),
    item('iStart', 'Starting current', iStart, 'A', si(iStart, 'A', 4), { symbol: 'I_start', group: gC, note: iLine > 0 ? `${(iStart / iLine).toFixed(2)} × the line current` : 'locked rotor' }),
    item('vth', 'Thevenin voltage', cur.vth, 'V', si(cur.vth, 'V', 4), { symbol: 'V_TH', group: gC, note: `Z_TH = ${si(cur.rth, 'Ω', 3)} + j${si(cur.xth, 'Ω', 3)}` }),
  );
  const gP = 'Power flow (operating point)';
  R.push(
    item('pIn', 'Input power', op.pIn, 'W', si(op.pIn, 'W', 4), { symbol: 'P_in', group: gP, note: `Q = ${si(op.qIn, 'var', 3)}` }),
    item('pScl', 'Stator copper loss', op.pScl, 'W', si(op.pScl, 'W', 4), { symbol: 'P_SCL', group: gP }),
    item('pAg', 'Air-gap power', op.pAg, 'W', si(op.pAg, 'W', 4), { symbol: 'P_AG', group: gP, note: 'T_ind·ω_s' }),
    item('pRcl', 'Rotor copper loss', op.pRcl, 'W', si(op.pRcl, 'W', 4), { symbol: 'P_RCL', group: gP, note: 's·P_AG' }),
    item('pConv', 'Converted power', op.pConv, 'W', si(op.pConv, 'W', 4), { symbol: 'P_conv', group: gP, note: '(1 − s)·P_AG' }),
    item('pOutC', 'Output power', op.pOut, 'W', si(op.pOut, 'W', 4), { symbol: 'P_out', group: gP, note: `${(op.pOut / HP).toFixed(2)} hp` }),
    item('eta', 'Efficiency', op.eta, '', op.eta > 0 ? pct(op.eta) : '—', { symbol: 'η', group: gP }),
  );
  if (s < 0) warnings.push('Negative slip: the machine is driven above synchronous speed and generates (power flows back to the supply).');
  if (s > cur.sMax && s <= 1) warnings.push(`The slip (${pct(s)}) is beyond the breakdown slip (${pct(cur.sMax)}): on this side of the curve the speed is unstable under a constant-torque load, and the current is near the starting current. This is only a transient (starting) condition.`);
  if (op.pOut < 0 && s > 0) notes.push('The rotational losses exceed the converted power at this slip: the shaft can only turn if something drives it.');
  notes.push('Core loss is lumped with friction and windage in P_rot (taken off the converted power), as in Chapman; the circuit has no core-loss resistor.');
  notes.push('Parameters are constant: deep-bar and double-cage rotors (NEMA design B, C) have a higher rotor resistance at standstill, so the real starting torque is higher than the model gives.');

  report.summary = `${s0.conn === 'wye' ? 'Y' : 'Δ'} motor at ${si(s0.vl, 'V', 3)}, ${si(s0.f, 'Hz', 3)}, ${s0.p} poles · s = ${pct(s)}, n = ${rpm(n)} · T = ${si(tShaft, 'N·m', 3)}, I_L = ${si(iLine, 'A', 3)}`;
  report.details = { ns: ws, s, n, fr, vph, curve: cur, op: { ...op, z: undefined, i1: undefined } };
  report.graphs = [circuitGraph(m, vph, ws, s0, s, tShaft, cur), currentGraph(m, vph, ws, s0, s, iLine)];
  return report;
}

const N = 241;
const slips = () => Array.from({ length: N }, (_, k) => 1 - k / (N - 1)); // 1 → 0 (standstill → synchronous)

function circuitGraph(m: Machine, vph: number, ws: number, st: ImState, s: number, t: number, cp: ReturnType<typeof curvePoints>): GraphSpec {
  const ss = slips();
  const xs = ss.map((x) => ((1 - x) * ws) / RPM);
  const tInd = ss.map((x) => operate(m, vph, ws, x, 0).tInd);
  const g: GraphSpec = {
    id: 'torque-speed',
    title: 'Torque vs speed',
    x: { label: 'Rotor speed', unit: 'rpm' },
    y: [{ id: 't', label: 'Torque', unit: 'N·m', includeZero: true }],
    series: [{ label: 'T_ind', x: xs, y: tInd, color: '#1f4e5f', width: 2.2 }],
    markers: [
      { x: (1 - s) * ws / RPM, y: t, label: `${si(t, 'N·m', 3)} at ${((1 - s) * ws / RPM).toFixed(0)} rpm` },
      { x: Math.max(0, 1 - cp.sMax) * ws / RPM, y: cp.tMax, label: `T_max ${si(cp.tMax, 'N·m', 3)}`, color: '#8b1e1e' },
    ],
    vlines: [{ value: ws / RPM, label: 'n_s', color: '#9a8f7a', dash: [4, 3] }],
  };
  // load line: constant torque T_L (the operating point is where it crosses the shaft-torque curve)
  const tl = st.solveFor === 'op' ? st.tL : t;
  // P_rot is a running loss (friction and windage fall with speed), so T_shaft = T_ind − P_rot/ω is drawn only above 20 % of n_s
  const hiS = ss.map((x, k) => [x, k] as const).filter(([x]) => x <= 0.8);
  if (st.pRot > 0) g.series!.push({ label: 'T_shaft', x: hiS.map(([, k]) => xs[k]), y: hiS.map(([x]) => operate(m, vph, ws, x, st.pRot).tShaft), color: '#4f8a8b', width: 1.4, dash: [5, 3] });
  g.series!.push({ label: 'load T_L', x: [0, ws / RPM], y: [tl, tl], color: '#c47b17', width: 1.6 });
  if (s < 0) g.x = { label: 'Rotor speed (operating point above n_s, outside the plot)', unit: 'rpm' };
  return g;
}

function currentGraph(m: Machine, vph: number, ws: number, st: ImState, s: number, iL: number): GraphSpec {
  const ss = slips();
  const k = st.conn === 'wye' ? 1 : SQ3;
  const xs = ss.map((x) => ((1 - x) * ws) / RPM);
  return {
    id: 'current-speed',
    title: 'Current and PF vs speed',
    x: { label: 'Rotor speed', unit: 'rpm' },
    y: [{ id: 'i', label: 'Line current', unit: 'A', includeZero: true }, { id: 'pf', label: 'Power factor', unit: '', side: 'right', min: 0, max: 1 }],
    series: [
      { label: 'I_L', x: xs, y: ss.map((x) => k * operate(m, vph, ws, x, 0).iA), color: '#1f4e5f', width: 2 },
      { label: 'PF', x: xs, y: ss.map((x) => operate(m, vph, ws, x, 0).pf), axis: 'pf', color: '#c47b17', width: 1.6 },
    ],
    markers: s >= 0 ? [{ x: (1 - s) * ws / RPM, y: iL, label: si(iL, 'A', 3) }] : [],
  };
}

function plateGraph(f: number, ws: number, n: number, s: number): GraphSpec {
  const nsR = ws / RPM;
  const xs = Array.from({ length: 101 }, (_, k) => (nsR * k) / 100);
  return {
    id: 'slip-speed',
    title: 'Slip and rotor frequency vs speed',
    x: { label: 'Rotor speed', unit: 'rpm' },
    y: [{ id: 's', label: 'Slip', unit: '%', includeZero: true }, { id: 'fr', label: 'Rotor frequency', unit: 'Hz', side: 'right', includeZero: true }],
    series: [
      { label: 's', x: xs, y: xs.map((x) => (100 * (nsR - x)) / nsR), color: '#1f4e5f', width: 2 },
      { label: 'f_r', x: xs, y: xs.map((x) => (f * (nsR - x)) / nsR), axis: 'fr', color: '#c47b17', width: 1.4, dash: [5, 3] },
    ],
    markers: s >= 0 ? [{ x: n / RPM, y: 100 * s, label: `s = ${(100 * s).toFixed(2)} %` }] : [],
  };
}

export const def: CalcDef<ImState> = {
  id: ID,
  version: '0.1.1',
  method:
    'n_s = 120·f/p, s = (n_s − n)/n_s, f_r = s·f. Torque from the IEEE-recommended per-phase equivalent circuit via its Thevenin equivalent: T = 3·V_TH²·(R₂/s)/(ω_s[(R_TH + R₂/s)² + (X_TH + X₂)²]), s_max = R₂/√(R_TH² + (X_TH + X₂)²); power flow P_AG → P_RCL = s·P_AG → P_conv → P_out = P_conv − P_rot (Chapman, Electric Machinery Fundamentals 4th ed. §7-3 to 7-5; Fitzgerald & Kingsley 6th ed. §6.5–6.6). The operating point for a load torque is found with Brent’s method on the stable branch.',
  fields,
  defaults,
  solve: {
    default: 's',
    analysis: (s) => (s.solveFor === 'n' ? 'n' : 's'),
    options: [
      { key: 's', label: 'Slip from rotor speed' },
      { key: 'n', label: 'Rotor speed from slip' },
      { key: 'op', label: 'Speed and slip for a load torque (equivalent circuit)' },
    ],
  },
  sync: (s) => {
    if (s.mode !== 'circuit' && s.solveFor === 'op') s.solveFor = 's';
  },
  compute,
  examples: [
    { id: 'default', label: 'Chapman ch. 7 example: 460 V 25 hp motor at 2.2 % slip', state: defaults() },
    { id: 'chapman-load', label: 'Same motor: speed for its 56.84 N·m load torque', state: { ...defaults(), solveFor: 'op', tL: 56.84 } },
    { id: 'nameplate-50hz', label: 'Nameplate: 4-pole 7.5 kW motor at 1455 rpm, 50 Hz', state: { ...defaults(), mode: 'plate', solveFor: 's', f: 50, p: 4, n: 1455 * RPM, pOut: 7500, pOutUnit: 'kW' } },
    { id: 'nameplate-60hz-6p', label: 'Nameplate: 6-pole 60 Hz motor at 3 % slip', state: { ...defaults(), mode: 'plate', solveFor: 'n', f: 60, p: 6, s: 0.03, pOut: 10 * HP, pOutUnit: 'hp' } },
    { id: 'generator', label: 'Above synchronous speed: 1830 rpm, generating', state: { ...defaults(), solveFor: 's', n: 1830 * RPM } },
  ],
};
