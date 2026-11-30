/** VFD motor speed (V/f control) — calculator definition. DOM-free. */

import type { CalcDef, CalcReport, GraphSpec, ResultItem } from '@/core/calc/types';
import { InputError, errorReport, failReport } from '@/core/calc/types';
import { brent } from '@/core/calc/solve';
import type { FieldSpec } from '@/core/form/form';
import { si } from '@/core/units';
import { U_SPEED } from '@/calculators/dc-motor-speed/def';
import { HP, U_POWER } from '@/calculators/induction-motor-slip/def';
import { RPM, syncRpm } from '@/calculators/induction-motor-slip/model';
import { type LoadKind, type VfdMotor, loadTorque, ratedSlipRpm, speedAt, torqueAvail, voltageAt } from './model';

export type VfdSolve = 'nOut' | 'f';
const U_PCT: Record<string, number> = { '%': 0.01, 'p.u.': 1 };
const U_HZ: Record<string, number> = { Hz: 1, kHz: 1e3 };

export interface VfdState {
  solveFor: VfdSolve;
  vN: number;
  fN: number;
  p: number;
  nN: number;
  nNUnit?: string;
  pN: number;
  pNUnit?: string;
  kb: number;
  boost: number;
  boostUnit?: string;
  fMax: number;
  f: number;
  fUnit?: string;
  load: LoadKind;
  tl: number;
  tlUnit?: string;
  ratio: number;
  nOut: number;
  nOutUnit?: string;
}

/** A 7.5 kW, 400 V, 50 Hz, 4-pole motor (1455 rpm nameplate) on a drive at 40 Hz with its rated torque. */
export const defaults = (): VfdState => ({
  solveFor: 'nOut',
  vN: 400,
  fN: 50,
  p: 4,
  nN: 1455 * RPM,
  nNUnit: 'rpm',
  pN: 7500,
  pNUnit: 'kW',
  kb: 2.5,
  boost: 0.03,
  boostUnit: '%',
  fMax: 100,
  f: 40,
  fUnit: 'Hz',
  load: 'ct',
  tl: 1,
  tlUnit: '%',
  ratio: 1,
  nOut: 1155 * RPM,
  nOutUnit: 'rpm',
});

const fields: FieldSpec[] = [
  {
    kind: 'section',
    title: 'Motor nameplate',
    fields: [
      { kind: 'number', key: 'vN', symbol: 'V_N', label: 'Rated voltage', unit: 'V', min: 1, max: 1e5, help: 'Line voltage at base frequency (the drive’s output at and above base).' },
      { kind: 'number', key: 'fN', symbol: 'f_N', label: 'Base frequency', unit: 'Hz', min: 1, max: 1000, help: 'Rated frequency of the motor (50 or 60 Hz): the end of the constant-torque region.' },
      { kind: 'number', key: 'p', symbol: 'p', label: 'Number of poles', integer: true, min: 2, max: 96, limitNote: 'Each pole pair has a north and a south pole, so a winding has at least 2 poles.' },
      { kind: 'number', key: 'nN', symbol: 'n_N', label: 'Rated speed', units: U_SPEED, unitKey: 'nNUnit', min: 1e-3, max: 1e5, help: 'Full-load nameplate speed; with the base frequency and poles it gives the rated slip.' },
      { kind: 'number', key: 'pN', symbol: 'P_N', label: 'Rated output', units: U_POWER, unitKey: 'pNUnit', min: 1e-3, max: 1e9, help: 'Shaft power; the rated torque is P_N/ω_N.' },
      { kind: 'number', key: 'kb', symbol: 'T_b/T_N', label: 'Breakdown torque ratio', min: 0, max: 10, help: 'Pull-out torque over rated torque, from the data sheet (often 2–3.5); the default 2.5 is illustrative. 0 ignores the pull-out limit.' },
    ],
  },
  {
    kind: 'section',
    title: 'Drive',
    fields: [
      { kind: 'number', key: 'f', symbol: 'f', label: 'Output frequency', units: U_HZ, unitKey: 'fUnit', min: 0.01, max: 1000, solvable: true, help: 'Drive output frequency. Click ◎ to find the frequency for a target output speed.' },
      { kind: 'number', key: 'boost', symbol: 'V_boost', label: 'Low-speed boost', units: U_PCT, unitKey: 'boostUnit', min: 0, max: 0.5, help: 'Voltage at 0 Hz as a share of V_N; the V/f line runs from it to V_N at base frequency. The default 3 % is illustrative: use the drive setting.' },
      { kind: 'number', key: 'fMax', symbol: 'f_max', label: 'Maximum frequency', unit: 'Hz', min: 1, max: 1000, help: 'Drive maximum output frequency (the graph range and the limit for the frequency solve).' },
    ],
  },
  {
    kind: 'section',
    title: 'Load and output',
    fields: [
      { kind: 'select', key: 'load', label: 'Load type', options: [{ value: 'ct', label: 'Constant torque (conveyor, hoist)' }, { value: 'fan', label: 'Quadratic (fan, centrifugal pump)' }] },
      { kind: 'number', key: 'tl', symbol: 'T_L', label: 'Load torque', units: U_PCT, unitKey: 'tlUnit', min: 0, max: 5, help: 'Share of the rated torque. For a quadratic load: the torque at rated speed (it scales with speed²).' },
      { kind: 'number', key: 'ratio', symbol: 'i', label: 'Gear / pulley ratio', min: 1e-3, max: 1e4, help: 'Motor speed ÷ output speed (driven pulley ÷ driving pulley diameter). 1 for direct drive.' },
      { kind: 'number', key: 'nOut', symbol: 'n_out', label: 'Output speed', units: U_SPEED, unitKey: 'nOutUnit', min: 0, max: 1e6, solvable: true, help: 'Speed after the gearbox or pulleys. Enter a target and click ◎ on f to find the frequency.' },
    ],
  },
];

const ID = 'motor/vfd-motor-speed';
const rpmT = (n: number) => `${n.toFixed(Math.abs(n) < 100 ? 2 : 1).replace('-', '−')} rpm`;
const NAME: Record<string, string> = { vN: 'Rated voltage', fN: 'Base frequency', p: 'Number of poles', nN: 'Rated speed', pN: 'Rated output', kb: 'Breakdown torque ratio', boost: 'Low-speed boost', fMax: 'Maximum frequency', f: 'Output frequency', tl: 'Load torque', ratio: 'Gear / pulley ratio', nOut: 'Output speed' };

export function compute(st: VfdState): CalcReport {
  try {
    return run(st);
  } catch (err) {
    return errorReport(ID, err);
  }
}

function run(st: VfdState): CalcReport {
  for (const k of Object.keys(NAME) as (keyof VfdState)[])
    if (typeof st[k] !== 'number' || !Number.isFinite(st[k] as number)) throw new InputError(`${NAME[k]} is not a number.`, [`${NAME[k]} needs a finite number.`]);
  const sv = st.solveFor === 'f' ? 'f' : 'nOut';
  if (!(st.p >= 2) || st.p % 2 !== 0)
    throw new InputError(`The number of poles (${st.p}) must be an even number of at least 2.`, ['Every pole pair has one north and one south pole, so the pole count is even: 2, 4, 6… A 1450 rpm (50 Hz) or 1750 rpm (60 Hz) motor has 4 poles.']);
  const nsN = syncRpm(st.fN, st.p);
  const nN = st.nN / RPM;
  if (!(nN < nsN))
    throw new InputError(`The rated speed (${rpmT(nN)}) must be below the synchronous speed (${rpmT(nsN)}).`, [
      'An induction motor always runs a little slower than its rotating field; the difference (the slip) is what makes its torque.',
      { eq: `n_s = 120 × f_N / p = 120 × ${+st.fN.toPrecision(4)} / ${st.p} = ${rpmT(nsN)}` },
      `Check the pole count and base frequency against the nameplate: the rated speed is usually 1–5 % below n_s.`,
    ]);
  if (!(st.fMax > 0)) throw new InputError('Maximum frequency must be more than 0.', ['Enter the drive’s maximum output frequency.']);
  const tN = st.pN / st.nN;
  const m: VfdMotor = { vN: st.vN, fN: st.fN, p: st.p, nN, tN, kb: st.kb, boost: st.boost };
  const tLoad = st.tl * tN;
  if (m.kb > 0 && m.kb <= 1)
    throw new InputError(`The breakdown torque ratio (${st.kb}) must be more than 1.`, ['The pull-out torque is the most torque the motor can make; a motor that can carry its rated torque has a pull-out torque above it (2–3.5 times on most data sheets). Enter the data-sheet ratio, or 0 to ignore the limit.']);

  // ── solve
  let f = st.f;
  if (sv === 'f') {
    // Harness note (error-after-switch, legitimate): ◎ on f after a maximum frequency below the entered f was typed asks
    // for a speed the drive cannot reach; the ◎ click reports that.
    const nt = (st.nOut / RPM) * st.ratio; // motor speed for the target
    if (!(nt > 0))
      throw new InputError('Output speed must be more than 0 when solving for the frequency.', ['The frequency is found from the output speed you want; at 0 rpm there is nothing to solve. Enter the target speed of the driven machine.']);
    const g = (x: number) => speedAt(m, x, st.load, tLoad).n - nt;
    // In field weakening the slip speed grows as f², so n(f) can peak below f_max (review 2026-11-30): bracket the
    // root on the rising branch, up to the speed maximum. Harness note (roundtrip, legitimate): a state on the falling
    // branch (absurd rated slip) solves to the lower of the two frequencies with that speed.
    const fPk = peakF((x) => speedAt(m, x, st.load, tLoad).n, st.fN, st.fMax);
    if (g(fPk) < 0)
      return failReport(ID, `The target output speed (${rpmT(st.nOut / RPM)}) is more than the drive can reach (${rpmT(Math.max(0, speedAt(m, fPk, st.load, tLoad).n) / st.ratio)} at ${si(fPk, 'Hz', 3)}).`, [
        'The motor speed is the synchronous speed 120·f/p less the slip speed, and the output speed is the motor speed divided by the ratio. Above base frequency the slip speed grows with the square of the frequency, so under load the speed stops rising at some frequency:',
        { eq: `n_out = (120 × f / p − Δn) / i  →  at most ${rpmT(Math.max(0, speedAt(m, fPk, st.load, tLoad).n) / st.ratio)}` },
        fPk < st.fMax * 0.999 ? 'A higher frequency does not help here: reduce the load, change the gear or pulley ratio, or use a motor with fewer poles.' : 'Raise the maximum frequency (within the motor’s mechanical speed limit), change the gear or pulley ratio, or use a motor with fewer poles.',
      ], { solveFor: sv });
    f = brent(g, 1e-6, fPk, 1e-12);
  }
  const op = speedAt(m, f, st.load, tLoad);
  const ns = syncRpm(f, st.p);
  const av = torqueAvail(m, f);
  if (op.t > av.pull * (1 + 1e-12)) {
    const above = f > st.fN;
    const tB = st.kb * tN;
    return failReport(ID, `The load torque (${si(op.t, 'N·m', 3)}) is more than the motor’s pull-out torque at ${si(f, 'Hz', 3)} (${si(av.pull, 'N·m', 3)}).`, above
      ? [
          'Above base frequency the drive cannot raise the voltage any further, so the flux falls as f_N/f and the pull-out torque as its square:',
          { eq: `T_pull = T_b/T_N × T_N × (f_N/f)² = ${si(av.pull, 'N·m', 3)}` },
          op.t <= tB ? `Run at a lower frequency (the pull-out torque equals this load at ${si(st.fN * Math.sqrt(tB / op.t), 'Hz', 3)}), reduce the load, or choose a larger motor or a different gear ratio.` : `The load is above the pull-out torque even at base frequency (${si(tB, 'N·m', 3)}): reduce the load, or choose a larger motor or a different gear ratio.`,
        ]
      : [
          'Up to base frequency the drive keeps the flux at its rated value, so the pull-out torque is the same at every frequency:',
          { eq: `T_pull = T_b/T_N × T_N = ${si(av.pull, 'N·m', 3)}` },
          'Changing the frequency does not help: reduce the load, use a gear or pulley ratio that lowers the torque at the motor, or choose a larger motor.',
        ], { solveFor: sv });
  }
  if (op.n <= 0)
    return failReport(ID, `At ${si(f, 'Hz', 3)} the field turns at only ${rpmT(ns)}, less than the slip speed the load needs (${rpmT(ns - op.n)}), so the motor cannot turn it.`, [
      'Under V/f control the slip speed for a given torque is the same at every frequency (the torque–speed curve only shifts along the speed axis). At very low frequency the whole synchronous speed is smaller than that slip:',
      { eq: `Δn = Δn_N × T_L / T_N = ${rpmT(ns - op.n)}` },
      `Raise the frequency above about ${si((st.p * (ns - op.n)) / 120, 'Hz', 3)}, or use the drive’s slip compensation or vector control, which hold the speed at low frequency.`,
    ], { solveFor: sv });

  const v = voltageAt(m, f);
  const nOut = op.n / st.ratio;
  const slip = (ns - op.n) / ns;
  const w = op.n * RPM;
  const pLoad = op.t * w;
  const warnings: string[] = [];
  const notes: string[] = [];
  const report: CalcReport = { calc: ID, ok: true, solveFor: sv, results: [], graphs: [], tables: [], warnings, notes };
  const item = (key: string, label: string, value: number | string | null, unit: string, display: string, extra: Partial<ResultItem> = {}): ResultItem => ({ key, label, value, unit, display, ...extra });
  const R = report.results;
  if (sv === 'f') R.push(item('f', 'Output frequency', f, 'Hz', si(f, 'Hz', 5), { symbol: 'f', solved: true, primary: true, note: `for n_out = ${rpmT(st.nOut / RPM)}` }));
  R.push(item('nOut', 'Output speed', nOut * RPM, 'rad/s', rpmT(nOut), { symbol: 'n_out', solved: sv === 'nOut', primary: true, note: st.ratio !== 1 ? `motor ÷ ${+st.ratio.toPrecision(4)}` : 'direct drive' }));
  R.push(item('n', 'Motor speed', w, 'rad/s', rpmT(op.n), { symbol: 'n', primary: true, note: `n_s ${rpmT(ns)} − slip ${rpmT(ns - op.n)}` }));
  R.push(item('v', 'Drive output voltage', v, 'V', si(v, 'V', 4), { symbol: 'V', primary: true, note: f <= st.fN ? 'V/f region' : 'held at V_N (field weakening)' }));
  R.push(item('tAvail', 'Available torque', av.cont, 'N·m', si(av.cont, 'N·m', 4), { symbol: 'T_avail', primary: true, note: `${((100 * av.cont) / tN).toFixed(0)} % of rated${f > st.fN ? ' (constant power)' : ''}` }));
  const gS = 'Speed and slip';
  R.push(
    item('ns', 'Synchronous speed', ns * RPM, 'rad/s', rpmT(ns), { symbol: 'n_s', group: gS, note: '120·f/p' }),
    item('dn', 'Slip speed', (ns - op.n) * RPM, 'rad/s', rpmT(ns - op.n), { symbol: 'Δn', group: gS, note: `rated ${rpmT(ratedSlipRpm(m))} at T_N` }),
    item('slip', 'Slip', slip, '', `${(100 * slip).toFixed(2)} %`, { symbol: 's', group: gS, note: `f_r = ${si(slip * f, 'Hz', 3)}` }),
    item('vf', 'Volts per hertz', v / f, 'V/Hz', `${(v / f).toPrecision(4)} V/Hz`, { symbol: 'V/f', group: gS, note: `rated ${(st.vN / st.fN).toPrecision(4)} V/Hz` }),
  );
  const gT = 'Torque and power';
  R.push(
    item('tN', 'Rated torque', tN, 'N·m', si(tN, 'N·m', 4), { symbol: 'T_N', group: gT, note: 'P_N/ω_N' }),
    item('tLoad', 'Load torque', op.t, 'N·m', si(op.t, 'N·m', 4), { symbol: 'T_L', group: gT, tone: op.t > av.cont * (1 + 1e-9) ? 'warn' : '', note: st.load === 'fan' ? '∝ speed²' : 'constant' }),
    item('tPull', 'Pull-out torque', m.kb > 0 ? av.pull : null, 'N·m', m.kb > 0 ? si(av.pull, 'N·m', 4) : '—', { symbol: 'T_pull', group: gT, note: m.kb > 0 ? 'T_b·(f_N/f)² above base' : 'not given' }),
    item('pLoad', 'Shaft power', pLoad, 'W', si(pLoad, 'W', 4), { symbol: 'P', group: gT, note: `${((100 * pLoad) / st.pN).toFixed(1)} % of rated` }),
    item('pAvail', 'Available power', av.cont * w, 'W', si(av.cont * w, 'W', 4), { symbol: 'P_avail', group: gT, note: f > st.fN ? 'constant above base' : '∝ speed below base' }),
  );
  if (op.t > av.cont * (1 + 1e-9)) warnings.push(`The load torque (${si(op.t, 'N·m', 3)}) is above the continuous torque available at ${si(f, 'Hz', 3)} (${si(av.cont, 'N·m', 3)}): the motor overheats if it runs here for long. Reduce the load, run nearer base frequency, or choose a larger motor.`);
  if (f < 0.25 * st.fN && st.load === 'ct' && st.tl > 0.5) warnings.push('Below about a quarter of base frequency a self-cooled (shaft-fan) motor loses most of its cooling: at high constant torque derate it or fit a separately powered fan (Hughes & Drury ch. 7).');
  if (m.kb > 0 && f > st.fN * st.kb) notes.push(`Above ${si(st.fN * st.kb, 'Hz', 3)} the pull-out limit, not the current, sets the available torque (it falls as 1/f² there).`);
  const sN = ratedSlipRpm(m) / nsN;
  if (slip > 3 * sN) warnings.push(`The slip (${(100 * slip).toFixed(1)} %) is more than three times the rated slip (${(100 * sN).toFixed(1)} %): the linear slip model is outside its range and the motor is near or past pull-out${m.kb > 0 ? '' : ' (no breakdown torque ratio entered, so no pull-out limit is applied)'}. Reduce the load or the frequency.`);
  if (m.kb === 0 && f > st.fN) notes.push('No breakdown torque ratio entered: the pull-out limit in field weakening is not checked.');
  if (f > st.fMax) warnings.push(`The output frequency (${si(f, 'Hz', 3)}) is above the drive maximum (${si(st.fMax, 'Hz', 3)}).`);
  if (f > 2 * st.fN) warnings.push('Above twice base frequency check the motor’s maximum mechanical speed (bearings, rotor balance) on its data sheet.');
  notes.push('Steady-state V/f model: the slip speed for a given torque is constant up to base frequency and grows as (f/f_N)² above it; stator resistance is assumed to be made up by the boost.');

  report.summary = `${si(f, 'Hz', 3)} → motor ${rpmT(op.n)}, output ${rpmT(nOut)} · ${si(v, 'V', 3)} · load ${si(op.t, 'N·m', 3)} of ${si(av.cont, 'N·m', 3)} available`;
  report.details = { f, v, n: op.n, nOut, ns, tN, tLoad: op.t, tAvail: av.cont, tPull: av.pull, slip };
  report.graphs = graphs(st, m, f, op, tLoad, nOut);
  return report;
}

function graphs(st: VfdState, m: VfdMotor, f: number, op: { n: number; t: number }, tLoad: number, nOut: number): GraphSpec[] {
  const fTop = Math.max(st.fMax, f) * 1.0;
  const fs = Array.from({ length: 161 }, (_, k) => (fTop * k) / 160);
  const ok = (x: number) => (Number.isFinite(x) ? x : 0);
  const vt: GraphSpec = {
    id: 'v-torque',
    title: 'Voltage and torque vs frequency',
    x: { label: 'Output frequency', unit: 'Hz' },
    y: [{ id: 'v', label: 'Voltage', unit: 'V', includeZero: true }, { id: 't', label: 'Torque', unit: 'N·m', side: 'right', includeZero: true, max: 1.15 * Math.max(m.kb > 0 ? m.kb * m.tN : m.tN, op.t, m.tN) }],
    series: [
      { label: 'V', x: fs, y: fs.map((x) => voltageAt(m, x)), color: '#1f4e5f', width: 2.2 },
      { label: 'T_avail', x: fs, y: fs.map((x) => (x === 0 ? m.tN : torqueAvail(m, x).cont)), axis: 't', color: '#2f7d4f', width: 2 },
      { label: 'T_load', x: fs, y: fs.map((x) => (x === 0 ? loadTorque(st.load, tLoad, 0, m.nN) : ok(speedAt(m, x, st.load, tLoad).t))), axis: 't', color: '#c47b17', width: 1.6 },
    ],
    vlines: [{ value: f, label: `f = ${si(f, 'Hz', 3)}` }, { value: st.fN, label: 'f_N', color: '#9a8f7a', dash: [4, 3] }],
    markers: [{ x: f, y: voltageAt(m, f), label: si(voltageAt(m, f), 'V', 3) }, { x: f, y: op.t, axis: 't', label: si(op.t, 'N·m', 3) }],
  };
  if (m.kb > 0) vt.series!.push({ label: 'T_pull', x: fs, y: fs.map((x) => (x === 0 ? m.kb * m.tN : torqueAvail(m, x).pull)), axis: 't', color: '#8b1e1e', width: 1.2, dash: [5, 3] });
  const sp: GraphSpec = {
    id: 'speed',
    title: 'Speed vs frequency',
    x: { label: 'Output frequency', unit: 'Hz' },
    y: [{ id: 'n', label: 'Speed', unit: 'rpm', includeZero: true }],
    series: [
      { label: 'n_s', x: fs, y: fs.map((x) => syncRpm(x, m.p)), color: '#9a8f7a', width: 1.2, dash: [5, 3] },
      { label: 'n (loaded)', x: fs, y: fs.map((x) => Math.max(0, ok(speedAt(m, x, st.load, tLoad).n))), color: '#1f4e5f', width: 2.2 },
    ],
    markers: [{ x: f, y: op.n, label: `${op.n.toFixed(0)} rpm` }],
    vlines: [{ value: f, label: `f = ${si(f, 'Hz', 3)}` }],
  };
  if (st.ratio !== 1) {
    sp.series!.push({ label: 'n_out', x: fs, y: fs.map((x) => Math.max(0, ok(speedAt(m, x, st.load, tLoad).n)) / st.ratio), color: '#c47b17', width: 1.8 });
    sp.markers!.push({ x: f, y: nOut, label: `${nOut.toFixed(0)} rpm out` });
  }
  return [vt, sp];
}

export const def: CalcDef<VfdState> = {
  id: ID,
  version: '0.1.1',
  method:
    'Scalar V/f control in steady state (Hughes & Drury, Electric Motors and Drives 4th ed. ch. 7; Chapman 4th ed. §7-9): n_s = 120·f/p; below base frequency V rises linearly from the boost voltage to V_N, flux and full torque are kept and the slip speed at torque T is Δn_N·T/T_N; above base V = V_N, flux ∝ f_N/f, available torque T_N·f_N/f (constant power), pull-out torque T_b·(f_N/f)² and slip speed Δn_N·(T/T_N)·(f/f_N)². Quadratic loads use T ∝ n² (affinity laws). The frequency for a target speed is found with Brent’s method.',
  fields,
  defaults,
  solve: {
    default: 'nOut',
    analysis: 'nOut',
    options: [
      { key: 'nOut', label: 'Speed from the drive frequency' },
      { key: 'f', label: 'Frequency for a target output speed' },
    ],
  },
  compute,
  examples: [
    { id: 'default', label: '7.5 kW 4-pole 50 Hz motor at 40 Hz, rated torque', state: defaults() },
    { id: 'target-speed', label: 'Conveyor: frequency for 300 rpm through a 4:1 gearbox', state: { ...defaults(), solveFor: 'f', ratio: 4, nOut: 300 * RPM, tl: 0.8 } },
    { id: 'fan', label: 'Fan at 35 Hz: quadratic load, 90 % torque at rated speed', state: { ...defaults(), solveFor: 'nOut', f: 35, load: 'fan', tl: 0.9 } },
    { id: 'field-weakening', label: 'Field weakening: 60 Hz motor run at 90 Hz, half torque', state: { ...defaults(), vN: 460, fN: 60, nN: 1765 * RPM, pN: 10 * HP, pNUnit: 'hp', f: 90, fMax: 120, tl: 0.5, kb: 2.5 } },
    { id: 'overload-low-speed', label: 'Overload warning: 150 % torque at 10 Hz', state: { ...defaults(), f: 10, tl: 1.5 } },
  ],
};

/** Frequency of the highest speed in [lo, hi] (n(f) rises up to base, may peak in field weakening). */
function peakF(n: (f: number) => number, lo: number, hi: number): number {
  if (hi <= lo) return hi;
  const N = 64;
  let best = hi;
  let bv = n(hi);
  for (let i = 0; i <= N; i++) {
    const x = lo + ((hi - lo) * i) / N;
    const v = n(x);
    if (v > bv) [best, bv] = [x, v];
  }
  let a = Math.max(lo, best - (hi - lo) / N);
  let b = Math.min(hi, best + (hi - lo) / N);
  const k = (Math.sqrt(5) - 1) / 2;
  for (let i = 0; i < 100 && b - a > 1e-10 * b; i++) {
    const x1 = b - k * (b - a);
    const x2 = a + k * (b - a);
    if (n(x1) > n(x2)) b = x2;
    else a = x1;
  }
  const xm = (a + b) / 2;
  return n(hi) >= n(xm) ? hi : xm;
}
