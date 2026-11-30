/** Motor starting torque — calculator definition (DOL, star–delta, autotransformer, soft starter). DOM-free. */

import type { CalcDef, CalcReport, GraphSpec, ResultItem, TableSpec } from '@/core/calc/types';
import { InputError, errorReport, failReport } from '@/core/calc/types';
import type { FieldSpec } from '@/core/form/form';
import { si } from '@/core/units';
import { U_OHM } from '@/core/unitsets';
import { U_SPEED } from '@/calculators/dc-motor-speed/def';
import { U_POWER, U_TORQUE } from '@/calculators/induction-motor-slip/def';
import { CHAPMAN_25HP, type Machine, operate, torqueAt } from '@/calculators/induction-motor-slip/model';
import { CODE_LETTERS, HP, type LoadKind, type Method, RPM, SQ3, iLrFromKva, integ, letterKva, letterNote, letterOf, letterRange, loadTorque, methodRatios, plateCurve, scan } from './model';

export type StSolve = 'ta' | 'j';
export interface StState {
  solveFor: StSolve;
  model: 'plate' | 'circuit';
  pN: number;
  pNUnit?: string;
  vl: number;
  f: number;
  p: number;
  nN: number;
  nNUnit?: string;
  iN: number;
  lrBy: 'ratio' | 'letter';
  iRatio: number;
  letter: string;
  tLR: number;
  tB: number;
  conn: 'wye' | 'delta';
  r1: number;
  x1: number;
  r2: number;
  x2: number;
  xm: number;
  method: Method;
  k: number;
  kUnit?: string;
  u: number;
  uUnit?: string;
  load: LoadKind;
  tl0: number;
  tl0Unit?: string;
  tlN: number;
  tlNUnit?: string;
  j: number;
  ta: number;
}

const ID = 'motor/motor-starting-torque';
const U_RATIO: Record<string, number> = { '%': 0.01, 'p.u.': 1 };

/** 15 kW 4-pole 400 V 50 Hz IE3 motor (catalogue-typical ratios) starting a fan direct on line. */
export const defaults = (): StState => ({
  solveFor: 'ta', model: 'plate', pN: 15000, pNUnit: 'kW', vl: 400, f: 50, p: 4, nN: 1465 * RPM, nNUnit: 'rpm', iN: 28.5, lrBy: 'ratio', iRatio: 7, letter: 'G', tLR: 2.3, tB: 2.8,
  conn: 'delta', ...CHAPMAN_25HP, method: 'dol', k: 0.65, kUnit: '%', u: 0.5, uUnit: '%', load: 'quad', tl0: 5, tl0Unit: 'N·m', tlN: 88, tlNUnit: 'N·m', j: 2.5, ta: 1,
});

const plate = (s: any) => s.model === 'plate';
const circ = (s: any) => s.model === 'circuit';
const ohm = (key: keyof Machine, symbol: string, label: string, min: number): FieldSpec => ({ kind: 'number', key, symbol, label, units: U_OHM, unitKey: `${key}Unit`, min, max: 1e6, visible: circ, help: 'Per-phase equivalent-circuit value (star equivalent), referred to the stator.' });
const fields: FieldSpec[] = [
  {
    kind: 'section', title: 'Motor', fields: [
      { kind: 'select', key: 'model', label: 'Motor data', options: [{ value: 'plate', label: 'Catalogue (ratios or code letter)' }, { value: 'circuit', label: 'Equivalent circuit' }] },
      { kind: 'number', key: 'pN', symbol: 'P_N', label: 'Rated output', units: U_POWER, unitKey: 'pNUnit', min: 1, max: 1e8 },
      { kind: 'number', key: 'vl', symbol: 'V_L', label: 'Line voltage', unit: 'V', min: 1, max: 1e5 },
      { kind: 'number', key: 'f', symbol: 'f', label: 'Frequency', unit: 'Hz', min: 1, max: 400 },
      { kind: 'number', key: 'p', symbol: 'p', label: 'Poles', integer: true, min: 2, max: 48, limitNote: 'A winding has a north and a south pole per pair, so at least 2.' },
      { kind: 'number', key: 'nN', symbol: 'n_N', label: 'Rated speed', units: U_SPEED, unitKey: 'nNUnit', min: 1e-3, max: 1e5, help: 'Nameplate full-load speed; sets the rated torque P_N/ω_N and the end of the run-up.' },
      { kind: 'number', key: 'iN', symbol: 'I_N', label: 'Rated current', unit: 'A', min: 1e-3, max: 1e5, help: 'Nameplate full-load line current, for the current ratios.' },
    ],
  },
  {
    kind: 'section', title: 'Catalogue starting data', visible: plate, fields: [
      { kind: 'select', key: 'lrBy', label: 'Starting current from', visible: plate, options: [{ value: 'ratio', label: 'I_LR/I_N ratio' }, { value: 'letter', label: 'NEMA code letter (kVA/hp)' }] },
      { kind: 'number', key: 'iRatio', symbol: 'I_LR/I_N', label: 'Locked-rotor current', min: 1, max: 20, visible: (s) => plate(s) && s.lrBy === 'ratio', help: 'Catalogue starting-current ratio (IE3 motors: typically 6–8).', limitNote: 'An induction motor at standstill draws several times its rated current; ratios outside 1–20 are not real motors.' },
      { kind: 'select', key: 'letter', label: 'Code letter', visible: (s) => plate(s) && s.lrBy === 'letter', options: CODE_LETTERS.map(([l]) => { const [lo, hi] = letterRange(l); return { value: l, label: `${l}: ${lo}${hi != null ? `–${(hi - 0.01).toFixed(2)}` : ' and up'} kVA/hp` }; }) },
      { kind: 'number', key: 'tLR', symbol: 'T_LR/T_N', label: 'Locked-rotor torque', min: 0.1, max: 10, visible: plate, help: 'Catalogue starting torque as a multiple of rated torque (typically 2–3).' },
      { kind: 'number', key: 'tB', symbol: 'T_b/T_N', label: 'Breakdown torque', min: 1, max: 10, visible: plate, help: 'Catalogue maximum (pull-out) torque as a multiple of rated torque (typically 2.5–3.5).', limitNote: 'The motor carries its rated torque, so its maximum torque is at least 1 × T_N.' },
    ],
  },
  {
    kind: 'section', title: 'Equivalent circuit (per phase)', visible: circ, fields: [
      { kind: 'select', key: 'conn', label: 'Running connection', visible: circ, options: [{ value: 'delta', label: 'Delta (Δ)' }, { value: 'wye', label: 'Star (Y)' }] },
      ohm('r1', 'R₁', 'Stator resistance', 0), ohm('x1', 'X₁', 'Stator leakage', 0), ohm('r2', 'R₂', 'Rotor resistance', 1e-6), ohm('x2', 'X₂', 'Rotor leakage', 0), ohm('xm', 'X_M', 'Magnetising X', 1e-6),
    ],
  },
  {
    kind: 'section', title: 'Starting method', fields: [
      { kind: 'select', key: 'method', label: 'Method', options: [{ value: 'dol', label: 'Direct on line (DOL)' }, { value: 'yd', label: 'Star–delta (1/3 torque)' }, { value: 'auto', label: 'Autotransformer (tap k)' }, { value: 'soft', label: 'Soft starter (voltage u)' }] },
      { kind: 'number', key: 'k', symbol: 'k', label: 'Autotransformer tap', units: U_RATIO, unitKey: 'kUnit', min: 0.2, max: 1, visible: (s) => s.method === 'auto', help: 'Tap as a fraction of line voltage (common taps 50, 65, 80 %). Torque and line current scale with k².', limitNote: 'A tap is a fraction of the line voltage, at most 100 %; below 20 % the motor would not start any load.' },
      { kind: 'number', key: 'u', symbol: 'u', label: 'Soft-start voltage', units: U_RATIO, unitKey: 'uUnit', min: 0.1, max: 1, visible: (s) => s.method === 'soft', help: 'Motor voltage the soft starter holds during the start (as a fraction of line voltage). Torque scales with u², line current with u.', limitNote: 'The soft starter can only reduce the voltage: 10–100 % of the line voltage.' },
    ],
  },
  {
    kind: 'section', title: 'Load', fields: [
      { kind: 'select', key: 'load', label: 'Load type', options: [{ value: 'quad', label: 'Fan / pump (T ∝ n²)' }, { value: 'lin', label: 'Linear (T ∝ n)' }, { value: 'const', label: 'Constant torque (conveyor, hoist)' }] },
      { kind: 'number', key: 'tl0', symbol: 'T_L0', label: 'Breakaway torque', units: U_TORQUE, unitKey: 'tl0Unit', min: 0, max: 1e7, help: 'Load torque at standstill (static friction, a loaded conveyor). The motor must exceed it to start.' },
      { kind: 'number', key: 'tlN', symbol: 'T_LN', label: 'Load at rated speed', units: U_TORQUE, unitKey: 'tlNUnit', min: 0, max: 1e7, help: 'Load torque at rated speed (for a constant load, the torque at any speed).' },
      { kind: 'number', key: 'j', symbol: 'J', label: 'Total inertia', suffix: 'kg·m²', min: 1e-6, max: 1e6, solvable: true, help: 'Motor plus load inertia referred to the motor shaft (load J divided by the gear ratio squared).' },
      { kind: 'number', key: 'ta', symbol: 't_a', label: 'Run-up time', unit: 's', min: 1e-6, max: 1e5, solvable: true, help: 'Time from standstill to rated speed, or to 98 % of the running speed if that is lower (a light load runs above rated speed). Solved, or a target when solving for the largest inertia.' },
    ],
  },
];

const NAME: Record<string, string> = { pN: 'Rated output', vl: 'Line voltage', f: 'Frequency', p: 'Poles', nN: 'Rated speed', iN: 'Rated current', iRatio: 'Locked-rotor current', tLR: 'Locked-rotor torque', tB: 'Breakdown torque', r1: 'Stator resistance', x1: 'Stator leakage', r2: 'Rotor resistance', x2: 'Rotor leakage', xm: 'Magnetising X', k: 'Autotransformer tap', u: 'Soft-start voltage', tl0: 'Breakaway torque', tlN: 'Load at rated speed', j: 'Total inertia', ta: 'Run-up time' };
const METHOD: Record<Method, string> = { dol: 'DOL', yd: 'Star–delta', auto: 'Autotransformer', soft: 'Soft starter' };
const METHOD_LC: Record<Method, string> = { dol: 'direct-on-line', yd: 'star–delta', auto: 'autotransformer', soft: 'soft-starter' };
const rpm = (w: number) => `${(w / RPM).toFixed(0)} rpm`;
const secs = (t: number) => (t >= 100 ? `${t.toFixed(0)} s` : si(t, 's', 3));

export function compute(st: StState): CalcReport {
  try {
    return run(st);
  } catch (err) {
    return errorReport(ID, err);
  }
}

function run(s0: StState): CalcReport {
  for (const k of Object.keys(NAME) as (keyof StState)[])
    if (typeof s0[k] !== 'number' || !Number.isFinite(s0[k] as number)) throw new InputError(`${NAME[k]} is not a number.`, [`${NAME[k]} needs a finite number.`]);
  const sv = s0.solveFor;
  if (s0.p < 2 || s0.p % 2 !== 0) throw new InputError(`The number of poles (${s0.p}) must be an even number of at least 2.`, ['Every pole pair has a north and a south pole, so the pole count is even. A motor near 1500 rpm on 50 Hz has 4 poles.']);
  const ws = (4 * Math.PI * s0.f) / s0.p;
  if (!(s0.nN < ws))
    return failReport(ID, `The rated speed (${rpm(s0.nN)}) must be below the synchronous speed (${rpm(ws)}).`, [
      'An induction motor runs a little slower than its rotating field: the slip, typically 1–5 % at rated load, is what induces the rotor current that makes torque.',
      { eq: `n_s = 120 × f / p = 120 × ${s0.f} / ${s0.p} = ${(ws / RPM).toFixed(0)} rpm` },
      'Check the pole count, the frequency and the speed unit.',
    ]);
  const tN = s0.pN / s0.nN;
  const sN = (ws - s0.nN) / ws;
  const isC = s0.model === 'circuit';
  const m: Machine = { r1: s0.r1, x1: s0.x1, r2: s0.r2, x2: s0.x2, xm: s0.xm };
  if (isC && !(m.r2 > 0 && m.xm > 0)) throw new InputError('Rotor resistance and magnetising X must be more than 0.', ['Without rotor resistance there is no slip torque, and without magnetising reactance the machine is short-circuited.']);
  const vph = isC ? (s0.conn === 'wye' ? s0.vl / SQ3 : s0.vl) : 0;
  // full-voltage torque (N·m) vs speed (rad/s), and the DOL locked-rotor line current
  const pc = plateCurve(sN, s0.tB, s0.tLR);
  const tFull = (n: number) => { const s = (ws - n) / ws; return isC ? torqueAt(m, vph, ws, s) : tN * pc.t(s); };
  let iLR: number;
  if (isC) iLR = (s0.conn === 'wye' ? 1 : SQ3) * operate(m, vph, ws, 1, 0).iA;
  else if (s0.lrBy === 'letter') {
    const [lo] = letterRange(s0.letter);
    if (!Number.isFinite(lo)) throw new InputError(`Code letter (${s0.letter}) is not a NEMA code letter.`, ['Use A–H, J–N, P or R–V.']);
    iLR = iLrFromKva(letterKva(s0.letter), s0.pN, s0.vl);
  } else iLR = s0.iRatio * s0.iN;
  const kvaHp = (SQ3 * s0.vl * iLR) / 1000 / (s0.pN / HP);

  // every method
  const tl = (n: number) => loadTorque(s0.load, s0.tl0, s0.tlN, n, s0.nN);
  const methods: Method[] = ['dol', 'yd', 'auto', 'soft'];
  // full voltage: where does the run-up end? (below 95 % of rated speed the motor is too small for the load: it hangs)
  const full = scan(tFull, tl, ws);
  const nEndFull = Math.min(s0.nN, 0.98 * full.nx);
  const runs = methods.map((me) => {
    const r = methodRatios(me, s0.k, s0.u);
    const tm = (n: number) => r.v * r.v * tFull(n);
    const sc = me === 'dol' ? full : scan(tm, tl, ws);
    const hang = sc.starts && full.nx < 0.95 * s0.nN;
    // reduced voltage until its own run-up stalls (98 % of its crossing speed), then full voltage to the end
    const nSw = sc.starts ? Math.min(s0.nN, 0.98 * sc.nx) : 0;
    const sw = sc.starts && me !== 'dol' && nSw < nEndFull * (1 - 1e-9); // no changeover without a start (review 2026-11-30)
    const tPerJ = sc.starts && !hang ? integ(tm, tl, 0, Math.min(nSw, nEndFull)) + (sw ? integ(tFull, tl, nSw, nEndFull) : 0) : null;
    return { me, r, tStart: tm(0), iLine: r.iLine * iLR, su: { starts: sc.starts, nx: sc.nx, nEnd: nEndFull, tPerJ }, hang, tm, nSw: sw ? nSw : null };
  });
  const sel = runs[methods.indexOf(s0.method)];
  let { j, ta } = s0;
  const ok = sel.su.starts && !sel.hang && sel.su.tPerJ != null;
  if (sv === 'j') {
    // Harness note (high "error-after-switch" on ◎ inertia in the no-start example): legitimate — the user asked for the
    // inertia of a start that cannot happen, and §5a lets ◎ clicks report their own errors.
    if (!ok)
      return failReport(ID, sel.su.starts ? `Even at full voltage the motor only reaches ${rpm(full.nx)} against this load, so no inertia gives the target run-up time.` : `With ${METHOD_LC[s0.method]} starting the motor torque at standstill (${si(sel.tStart, 'N·m', 3)}) does not exceed the breakaway torque (${si(s0.tl0, 'N·m', 3)}), so it cannot start.`, [
        'The run-up time is the inertia divided by the accelerating torque (motor minus load), summed over the speed range. If the accelerating torque reaches zero before full speed, the motor never gets there, whatever the inertia.',
        `Use a method with more starting torque (direct on line gives ${si(runs[0].tStart, 'N·m', 3)}), a higher tap or soft-start voltage, or a lighter load.`,
      ], { solveFor: sv });
    j = ta / (sel.su.tPerJ as number);
  } else if (ok) ta = j * (sel.su.tPerJ as number);

  const R: ResultItem[] = [];
  const warnings: string[] = [];
  const notes: string[] = [];
  if (!isC && pc.sk >= 1) warnings.push(`The rated slip (${(100 * sN).toFixed(1)} %) is so large that the Kloss curve through the rated point would peak beyond standstill, so the breakdown is put at standstill and the curve misses the rated point. Check the rated speed and the pole count (synchronous ${(ws / RPM).toFixed(0)} rpm).`);
  const item = (key: string, label: string, value: number | string | null, unit: string, display: string, extra: Partial<ResultItem> = {}): ResultItem => ({ key, label, value, unit, display, ...extra });
  if (sv === 'ta') R.push(item('ta', 'Run-up time', ok ? ta : null, 's', ok ? secs(ta) : sel.su.starts ? `hangs at ${rpm(full.nx)}` : 'does not start', { symbol: 't_a', solved: true, primary: true, tone: ok ? undefined : 'fail', note: ok ? `to ${rpm(sel.su.nEnd)} with ${METHOD[s0.method]}` : 'accelerating torque reaches zero' }));
  else R.push(item('j', 'Largest inertia', j, 'kg·m²', `${j.toPrecision(4)} kg·m²`, { symbol: 'J', solved: true, primary: true, note: `for a ${secs(ta)} run-up` }));
  R.push(item('tStart', 'Starting torque', sel.tStart, 'N·m', si(sel.tStart, 'N·m', 4), { symbol: 'T_st', primary: true, tone: sel.su.starts ? undefined : 'fail', note: `${(sel.tStart / tN).toFixed(2)} × T_N · load ${si(s0.tl0, 'N·m', 3)}` }));
  R.push(item('iStart', 'Starting line current', sel.iLine, 'A', si(sel.iLine, 'A', 4), { symbol: 'I_st', primary: true, note: `${(sel.iLine / s0.iN).toFixed(2)} × I_N` }));
  const gM = 'Motor';
  R.push(
    item('tN', 'Rated torque', tN, 'N·m', si(tN, 'N·m', 4), { symbol: 'T_N', group: gM, note: `P_N/ω_N, s_N ${(100 * sN).toFixed(2)} %` }),
    item('iLR', 'Locked-rotor current (DOL)', iLR, 'A', si(iLR, 'A', 4), { symbol: 'I_LR', group: gM, note: `${(iLR / s0.iN).toFixed(2)} × I_N` }),
    item('kvaHp', 'Locked-rotor kVA/hp', kvaHp, '', `${kvaHp.toFixed(2)} kVA/hp`, { symbol: 'S_LR/P', group: gM, note: `code letter ${letterOf(kvaHp)}` }),
    item('tLRdol', 'Locked-rotor torque (DOL)', runs[0].tStart, 'N·m', si(runs[0].tStart, 'N·m', 4), { symbol: 'T_LR', group: gM, note: `${(runs[0].tStart / tN).toFixed(2)} × T_N` }),
  );
  if (!isC) R.push(item('sk', 'Breakdown slip (Kloss)', pc.sk, '', `${(100 * pc.sk).toFixed(2)} %`, { symbol: 's_k', group: gM, note: `n ${rpm((1 - pc.sk) * ws)}` }));
  const gS = 'Run-up';
  R.push(item('nx', 'Running speed', full.nx, 'rad/s', rpm(full.nx), { symbol: 'n_op', group: gS, note: 'full voltage: motor torque = load torque' }));
  if (sel.nSw != null) {
    R.push(item('nSw', 'Changeover speed', sel.nSw, 'rad/s', rpm(sel.nSw), { symbol: 'n_sw', group: gS, note: `reduced-voltage run-up stalls at ${rpm(sel.su.nx)}` }));
    if (isC) {
      const iSw = (s0.conn === 'wye' ? 1 : SQ3) * operate(m, vph, ws, (ws - sel.nSw) / ws, 0).iA;
      R.push(item('iSw', 'Current after changeover', iSw, 'A', si(iSw, 'A', 4), { symbol: 'I_sw', group: gS, note: `${(iSw / s0.iN).toFixed(2)} × I_N (full voltage at n_sw)` }));
    }
  }
  if (ok) R.push(item('tAvg', 'Mean accelerating torque', (j * sel.su.nEnd) / ta, 'N·m', si((j * sel.su.nEnd) / ta, 'N·m', 4), { symbol: 'T_acc', group: gS, note: 'J·ω_end/t_a' }));

  // table of all methods
  const rows: Record<string, number | string | null>[] = [];
  const disp: Record<string, string>[] = [];
  const tones: ('pass' | 'warn' | 'fail')[] = [];
  for (const r of runs) {
    const t = r.su.starts && !r.hang && r.su.tPerJ != null ? j * r.su.tPerJ : null;
    rows.push({ method: METHOD[r.me], v: r.r.v, tStart: r.tStart, iLine: r.iLine, nx: r.nSw ?? null, ta: t });
    disp.push({ method: METHOD[r.me] + (r.me === 'auto' ? ` ${(100 * s0.k).toFixed(0)} %` : r.me === 'soft' ? ` ${(100 * s0.u).toFixed(0)} %` : ''), v: `${(100 * r.r.v).toFixed(1)} %`, tStart: `${si(r.tStart, 'N·m', 3)} (${(r.tStart / tN).toFixed(2)}×)`, iLine: `${si(r.iLine, 'A', 3)} (${(r.iLine / s0.iN).toFixed(1)}×)`, nx: !r.su.starts ? 'no start' : r.nSw != null ? rpm(r.nSw) : 'not needed', ta: t != null ? secs(t) : '—' });
    tones.push(!r.su.starts || r.hang ? 'fail' : r.tStart < 1.3 * s0.tl0 || (r.nSw != null && r.nSw < 0.8 * s0.nN) ? 'warn' : 'pass');
  }
  const tables: TableSpec[] = [{
    id: 'methods', title: 'Starting methods compared (same motor, load and inertia)',
    columns: [{ key: 'method', label: 'Method', align: 'left' }, { key: 'v', label: 'Motor voltage' }, { key: 'tStart', label: 'Starting torque' }, { key: 'iLine', label: 'Line current' }, { key: 'nx', label: 'Changeover at' }, { key: 'ta', label: 'Run-up' }],
    rows, display: disp, rowTones: tones,
    note: 'Green: starts and reaches rated speed. Yellow: starting torque less than 1.3 × the breakaway torque (little margin for a supply dip, which cuts torque with the voltage squared). Yellow also when a reduced-voltage start stalls below 80 % of rated speed, where the changeover current is close to a direct start. Red: does not start, or even full voltage cannot reach 95 % of rated speed. Reduced voltage is held until the run-up stalls (98 % of the speed where motor and load torque meet), then full voltage.',
  }];
  if (!sel.su.starts) warnings.push(`The motor cannot start: its starting torque (${si(sel.tStart, 'N·m', 3)}) is not above the breakaway torque (${si(s0.tl0, 'N·m', 3)}). Use a method with more torque, a higher tap or voltage, or reduce the breakaway load.`);
  else if (sel.hang) warnings.push(`Even at full voltage the motor reaches only ${rpm(full.nx)} (${((100 * full.nx) / s0.nN).toFixed(0)} % of rated speed): the load needs more torque than the motor has. Choose a larger motor or reduce the load.`);
  else if (sel.nSw != null && sel.nSw < 0.8 * s0.nN) warnings.push(`The reduced-voltage run-up stalls at ${rpm(sel.su.nx)} (${((100 * sel.su.nx) / s0.nN).toFixed(0)} % of rated speed). Switching to full voltage that early draws a current close to a direct start; ${s0.method === 'soft' ? 'ramp the voltage up' : 'use a higher tap'} or reduce the load during starting.`);
  if (s0.method === 'yd' && isC && s0.conn === 'wye') warnings.push('Star–delta starting needs a motor that runs in delta at this line voltage (e.g. 400 V Δ / 690 V Y on a 400 V supply); this motor runs in star.');
  if (ok && ta > 10) warnings.push(`A ${secs(ta)} run-up is long: check that the motor's locked-rotor thermal time (safe stall time) and the overload relay class allow it (class 10 trips in about 10 s at 7.2 × I_N).`);
  if (!isC) notes.push('Catalogue mode: the curve follows the Kloss formula from rated to breakdown torque and a straight line from breakdown to the locked-rotor torque. Real curves dip to a pull-up torque between them, so the run-up time is an estimate (optimistic for a deep pull-up dip).');
  if (isC) notes.push('Equivalent circuit with constant parameters: deep-bar and double-cage rotors (NEMA design B, C) have more starting torque than the model gives.');
  notes.push('Reduced-voltage methods hold their voltage until the run-up stalls, then switch to full voltage (star–delta changeover, autotransformer bypass, soft-starter end of ramp); the changeover transient itself is not modelled.');
  if (!isC && s0.lrBy === 'letter') notes.push(letterNote(s0.letter));

  const status = !sel.su.starts ? { text: 'NO START', tone: 'fail' as const } : sel.hang ? { text: 'HANGS', tone: 'fail' as const } : { text: 'STARTS', tone: 'pass' as const };
  return {
    calc: ID, ok: true, solveFor: sv, results: R, tables, warnings, notes, status,
    summary: `${METHOD[s0.method]}: T_st ${si(sel.tStart, 'N·m', 3)} (${(sel.tStart / tN).toFixed(2)} × T_N), I_st ${si(sel.iLine, 'A', 3)} (${(sel.iLine / s0.iN).toFixed(1)} × I_N) · ${ok ? `run-up ${secs(ta)}` : status.text.toLowerCase()}`,
    details: { tN, sN, ws, iLR, kvaHp, sk: pc.sk, tStart: sel.tStart, iLine: sel.iLine, nx: full.nx, nSw: sel.nSw, ta: ok ? ta : null, j, starts: sel.su.starts, hang: sel.hang },
    graphs: [torqueGraph(runs, tl, ws, s0, tN, sel.nSw), ...(isC ? [currentGraph(m, vph, ws, s0)] : [])],
  };
}

const COLORS: Record<Method, string> = { dol: '#1f4e5f', yd: '#4f8a8b', auto: '#6b5b95', soft: '#2f7d4f' };
function torqueGraph(runs: { me: Method; tm: (n: number) => number }[], tl: (n: number) => number, ws: number, s0: StState, tN: number, nSw: number | null): GraphSpec {
  const xs = Array.from({ length: 241 }, (_, k) => (ws * k) / 240);
  return {
    id: 'torque-speed', title: 'Torque vs speed for each starting method',
    x: { label: 'Speed', unit: 'rpm' },
    y: [{ id: 't', label: 'Torque', unit: 'N·m', includeZero: true }],
    series: [
      ...runs.map((r) => ({ label: METHOD[r.me], x: xs.map((x) => x / RPM), y: xs.map((x) => r.tm(x)), color: COLORS[r.me], width: r.me === s0.method ? 2.4 : 1.2, dash: r.me === s0.method ? undefined : [5, 3] })),
      { label: 'load', x: xs.map((x) => x / RPM), y: xs.map((x) => tl(x)), color: '#c47b17', width: 2 },
    ],
    vlines: [{ value: s0.nN / RPM, label: 'n_N', color: '#9a8f7a', dash: [4, 3] }, ...(nSw != null ? [{ value: nSw / RPM, label: 'changeover', color: '#6b5b95', dash: [2, 3] }] : [])],
    markers: [{ x: 0, y: runs.find((r) => r.me === s0.method)!.tm(0), label: `T_st ${(runs.find((r) => r.me === s0.method)!.tm(0) / tN).toFixed(2)}×` }],
  };
}

function currentGraph(m: Machine, vph: number, ws: number, s0: StState): GraphSpec {
  const xs = Array.from({ length: 121 }, (_, k) => (ws * k) / 121);
  const k = s0.conn === 'wye' ? 1 : SQ3;
  const iFull = xs.map((n) => k * operate(m, vph, ws, (ws - n) / ws, 0).iA);
  return {
    id: 'current-speed', title: 'Line current vs speed',
    x: { label: 'Speed', unit: 'rpm' },
    y: [{ id: 'i', label: 'Line current', unit: 'A', includeZero: true }],
    series: (['dol', 'yd', 'auto', 'soft'] as Method[]).map((me) => {
      const r = methodRatios(me, s0.k, s0.u);
      return { label: METHOD[me], x: xs.map((x) => x / RPM), y: iFull.map((i) => r.iLine * i), color: COLORS[me], width: me === s0.method ? 2.4 : 1.2, dash: me === s0.method ? undefined : [5, 3] };
    }),
    hlines: [{ value: s0.iN, label: 'I_N', color: '#9a8f7a', dash: [4, 3] }],
  };
}

export const def: CalcDef<StState> = {
  id: ID,
  version: '0.1.1',
  method:
    'Starting torque and current per method with torque ∝ V² (DOL, star–delta 1/3, autotransformer k², soft starter u²; line current 1, 1/3, k², u × I_LR); I_LR from I_LR/I_N, the NEMA code letter (kVA/hp, NEC Table 430.7(B)) or the equivalent circuit (Chapman §7-5); catalogue torque curve by the Kloss formula through the rated and breakdown points and a straight line to T_LR; run-up time t = ∫J dω/(T_m − T_L) by Simpson’s rule (Hughes & Drury §1.7, §6.2).',
  fields,
  defaults,
  solve: {
    default: 'ta',
    analysis: 'ta',
    options: [
      { key: 'ta', label: 'Run-up time for the inertia' },
      { key: 'j', label: 'Largest inertia for a run-up time' },
    ],
  },
  compute,
  examples: [
    { id: 'default', label: '15 kW 4-pole motor starting a fan direct on line', state: defaults() },
    { id: 'star-delta-fan', label: 'Same fan with a star–delta starter', state: { ...defaults(), method: 'yd' } },
    { id: 'letter-conveyor', label: '20 hp 460 V 60 Hz, code G, loaded conveyor, autotransformer 80 %', state: { ...defaults(), pN: 20 * HP, pNUnit: 'hp', vl: 460, f: 60, nN: 1760 * RPM, iN: 24.2, lrBy: 'letter', letter: 'G', tLR: 2.2, tB: 2.9, method: 'auto', k: 0.8, load: 'const', tl0: 70, tlN: 60, j: 1.2 } },
    { id: 'chapman-circuit', label: 'Equivalent circuit (Chapman 460 V motor, 10.5 kW point) with autotransformer 65 %', state: { ...defaults(), model: 'circuit', pN: 10500, pNUnit: 'kW', vl: 460, f: 60, p: 4, nN: 1760.4 * RPM, iN: 18.9, conn: 'wye', method: 'auto', k: 0.65, load: 'quad', tl0: 3, tlN: 55, j: 1.5 } },
    { id: 'soft-no-start', label: 'Soft starter at 40 %: a constant load does not start', state: { ...defaults(), method: 'soft', u: 0.4, load: 'const', tl0: 50, tlN: 60 } },
    { id: 'max-inertia', label: 'Largest fan inertia for a 6 s DOL start', state: { ...defaults(), solveFor: 'j', ta: 6 } },
  ],
};
