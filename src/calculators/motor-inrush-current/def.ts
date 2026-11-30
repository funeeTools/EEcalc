/** Motor inrush current — calculator definition (AC locked-rotor inrush with first peak; DC start with a ramp). DOM-free. */

import type { CalcDef, CalcReport, GraphSpec, ResultItem, TableSpec } from '@/core/calc/types';
import { InputError, errorReport, failReport } from '@/core/calc/types';
import { brent } from '@/core/calc/solve';
import type { FieldSpec } from '@/core/form/form';
import { si } from '@/core/units';
import { U_IND } from '@/core/unitsets';
import { U_POWER } from '@/calculators/induction-motor-slip/def';
import { CODE_LETTERS, iLrFromKva, letterKva, letterNote, letterOf, letterRange } from '@/calculators/motor-starting-torque/model';
import { type DcMotor, HP, NEC, type NecType, SQ3, dcStart, peakFactor, waveform } from './model';

export type InSolve = 'ipk' | 'tr';
export interface InState {
  solveFor: InSolve;
  kind: 'ac' | 'dc';
  pN: number;
  pNUnit?: string;
  vl: number;
  f: number;
  iN: number;
  lrBy: 'ratio' | 'letter';
  iRatio: number;
  letter: string;
  pfLR: number;
  necType: NecType;
  v: number;
  r: number;
  rUnit?: string;
  l: number;
  lUnit?: string;
  kt: number;
  kUnit?: string;
  j: number;
  jUnit?: string;
  tl: number;
  tlUnit?: string;
  tr: number;
  trUnit?: string;
  iMax: number;
}

const ID = 'motor/motor-inrush-current';
const U_R: Record<string, number> = { 'Ω': 1, 'mΩ': 1e-3 };
const U_KT: Record<string, number> = { 'N·m/A': 1, 'mN·m/A': 1e-3 };
const U_J: Record<string, number> = { 'kg·m²': 1, 'g·cm²': 1e-7 };
const U_TQ: Record<string, number> = { 'N·m': 1, 'mN·m': 1e-3 };
const U_T: Record<string, number> = { s: 1, ms: 1e-3 };

/** 15 kW 400 V 50 Hz motor, I_LR = 7 × 28.5 A, locked-rotor power factor 0.35; the DC side a 24 V 250 W brushed motor. */
export const defaults = (): InState => ({
  solveFor: 'ipk', kind: 'ac', pN: 15000, pNUnit: 'kW', vl: 400, f: 50, iN: 28.5, lrBy: 'ratio', iRatio: 7, letter: 'G', pfLR: 0.35, necType: 'ac',
  v: 24, r: 0.1, rUnit: 'Ω', l: 80e-6, lUnit: 'µH', kt: 0.05, kUnit: 'N·m/A', j: 2e-4, jUnit: 'kg·m²', tl: 0.3, tlUnit: 'N·m', tr: 0.2, trUnit: 's', iMax: 40,
});

const ac = (s: any) => s.kind === 'ac';
const dc = (s: any) => s.kind === 'dc';
const fields: FieldSpec[] = [
  {
    kind: 'section', title: 'Motor', fields: [
      { kind: 'select', key: 'kind', label: 'Motor type', options: [{ value: 'ac', label: 'Three-phase induction (AC)' }, { value: 'dc', label: 'Brushed DC' }], apply: (v, _s, r) => { r.solveFor = 'ipk'; r.necType = v === 'dc' ? 'dc' : 'ac'; } },
      { kind: 'number', key: 'pN', symbol: 'P_N', label: 'Rated output', units: U_POWER, unitKey: 'pNUnit', min: 1, max: 1e8, visible: ac, help: 'Nameplate power; with a code letter it sets the locked-rotor kVA.' },
      { kind: 'number', key: 'vl', symbol: 'V_L', label: 'Line voltage', unit: 'V', min: 1, max: 1e5, visible: ac },
      { kind: 'number', key: 'f', symbol: 'f', label: 'Frequency', unit: 'Hz', min: 1, max: 400, visible: ac },
      { kind: 'number', key: 'iN', symbol: 'I_FL', label: 'Full-load current', unit: 'A', min: 1e-3, max: 1e5, help: 'Full-load current: for the NEC device sizing use the NEC table value (Tables 430.247–430.250), not the nameplate.' },
    ],
  },
  {
    kind: 'section', title: 'Locked rotor', visible: ac, fields: [
      { kind: 'select', key: 'lrBy', label: 'Starting current from', visible: ac, options: [{ value: 'ratio', label: 'I_LR/I_N ratio' }, { value: 'letter', label: 'NEMA code letter (kVA/hp)' }] },
      { kind: 'number', key: 'iRatio', symbol: 'I_LR/I_N', label: 'Locked-rotor current', min: 1, max: 20, visible: (s) => ac(s) && s.lrBy === 'ratio', help: 'Catalogue starting-current ratio (IE3 motors typically 6–8).', limitNote: 'An induction motor at standstill draws several times its rated current; ratios outside 1–20 are not real motors.' },
      { kind: 'select', key: 'letter', label: 'Code letter', visible: (s) => ac(s) && s.lrBy === 'letter', options: CODE_LETTERS.map(([l]) => { const [lo, hi] = letterRange(l); return { value: l, label: `${l}: ${lo}${hi != null ? `–${(hi - 0.01).toFixed(2)}` : ' and up'} kVA/hp` }; }) },
      { kind: 'number', key: 'pfLR', symbol: 'cos φ_LR', label: 'Locked-rotor PF', min: 0.02, max: 1, visible: ac, help: 'Power factor at standstill (catalogue or locked-rotor test): about 0.2–0.5, lower for large and high-efficiency motors. It sets X/R and so the DC offset of the first peak.', limitNote: 'Every winding has some resistance, so the power factor is above 0; 0.02 corresponds to X/R = 50.' },
      { kind: 'select', key: 'necType', label: 'NEC motor type', visible: ac, options: [{ value: 'ac', label: 'Squirrel cage, single-phase, synchronous' }, { value: 'wound', label: 'Wound rotor' }] },
    ],
  },
  {
    kind: 'section', title: 'DC motor', visible: dc, fields: [
      { kind: 'number', key: 'v', symbol: 'V', label: 'Supply voltage', unit: 'V', min: 0.1, max: 1e4, visible: dc },
      { kind: 'number', key: 'r', symbol: 'R', label: 'Terminal resistance', units: U_R, unitKey: 'rUnit', min: 1e-6, max: 1e4, visible: dc, help: 'Winding plus brush resistance (data sheet "terminal resistance").', limitNote: 'Every winding has resistance; without it the stall current would be infinite.' },
      { kind: 'number', key: 'l', symbol: 'L', label: 'Terminal inductance', units: U_IND, unitKey: 'lUnit', min: 0, max: 10, visible: dc, help: 'Armature inductance (data sheet); 0 ignores it.' },
      { kind: 'number', key: 'kt', symbol: 'K', label: 'Torque constant', units: U_KT, unitKey: 'kUnit', min: 1e-6, max: 100, visible: dc, help: 'Torque per ampere = back-EMF per rad/s.' },
      { kind: 'number', key: 'j', symbol: 'J', label: 'Total inertia', units: U_J, unitKey: 'jUnit', min: 1e-12, max: 1e4, visible: dc, help: 'Rotor plus load inertia at the motor shaft.' },
      { kind: 'number', key: 'tl', symbol: 'T_L', label: 'Load torque', units: U_TQ, unitKey: 'tlUnit', min: 0, max: 1e5, visible: dc },
    ],
  },
  {
    kind: 'section', title: 'Soft start', visible: dc, fields: [
      { kind: 'number', key: 'tr', symbol: 't_r', label: 'Voltage ramp time', units: U_T, unitKey: 'trUnit', min: 0, max: 1e4, solvable: true, visible: dc, help: 'Time for the drive to ramp the voltage from 0 to V (0 = switched on directly).' },
    ],
  },
  {
    kind: 'section', title: 'Peak', fields: [
      // AC: always the solved worst-case first peak; DC: solved from the ramp, or the limit when solving for the ramp time.
      {
        kind: 'number', key: 'iMax', symbol: 'i_pk', label: 'Peak current', unit: 'A', min: 1e-6, max: 1e7, solvable: true,
        solvedWhen: (_s, r) => r.solveFor === 'ipk',
        onSolve: (_s, r) => (r.solveFor = 'ipk'),
        onUnsolve: (_s, r) => { if (r.kind === 'dc') r.solveFor = 'tr'; }, help: 'Highest instantaneous current at switch-on. AC: the worst-case first peak. DC: solved from the ramp, or a limit (supply, fuse, driver) when solving for the ramp time.' },
    ],
  },
];

const NAME: Record<string, string> = { pN: 'Rated output', vl: 'Line voltage', f: 'Frequency', iN: 'Full-load current', iRatio: 'Locked-rotor current', pfLR: 'Locked-rotor PF', v: 'Supply voltage', r: 'Terminal resistance', l: 'Terminal inductance', kt: 'Torque constant', j: 'Total inertia', tl: 'Load torque', tr: 'Voltage ramp time', iMax: 'Peak current' };

export function compute(st: InState): CalcReport {
  try {
    return st.kind === 'dc' ? runDc(st) : runAc(st);
  } catch (err) {
    return errorReport(ID, err);
  }
}
const check = (s0: InState) => { for (const k of Object.keys(NAME) as (keyof InState)[]) if (typeof s0[k] !== 'number' || !Number.isFinite(s0[k] as number)) throw new InputError(`${NAME[k]} is not a number.`, [`${NAME[k]} needs a finite number.`]); };
const item = (key: string, label: string, value: number | string | null, unit: string, display: string, extra: Partial<ResultItem> = {}): ResultItem => ({ key, label, value, unit, display, ...extra });

function necTable(type: NecType, fl: number): TableSpec {
  const p = NEC[type];
  const rows = [
    { dev: 'Non-time-delay fuse', pct: p.ntd, amps: (p.ntd / 100) * fl },
    { dev: 'Dual-element (time-delay) fuse', pct: p.td, amps: (p.td / 100) * fl },
    { dev: 'Inverse-time circuit breaker', pct: p.itb, amps: (p.itb / 100) * fl },
  ];
  return {
    id: 'nec', title: `NEC Table 430.52(C)(1) maximum device rating (${type === 'ac' ? 'AC motors other than wound rotor' : type === 'wound' ? 'wound-rotor motors' : 'DC motors'})`,
    columns: [{ key: 'dev', label: 'Device', align: 'left' }, { key: 'pct', label: '% of FLC' }, { key: 'amps', label: 'Max rating' }],
    rows, display: rows.map((r) => ({ dev: r.dev, pct: `${r.pct} %`, amps: si(r.amps, 'A', 3) })),
    note: 'Branch-circuit short-circuit and ground-fault protection, NEC 2023 numbering (Table 430.52 in earlier editions), based on the NEC table full-load current. Where the value is not a standard size the next higher standard rating may be used; if the motor still cannot start, 430.52(C)(1) Exception allows more. Instantaneous-trip breakers are not listed here (their column could not be verified). Overload protection (430.32) is separate.',
  };
}

function runAc(s0: InState): CalcReport {
  check(s0);
  let iLR: number;
  if (s0.lrBy === 'letter') {
    const [lo] = letterRange(s0.letter);
    if (!Number.isFinite(lo)) throw new InputError(`Code letter (${s0.letter}) is not a NEMA code letter.`, ['Use A–H, J–N, P or R–V.']);
    iLR = iLrFromKva(letterKva(s0.letter), s0.pN, s0.vl);
  } else iLR = s0.iRatio * s0.iN;
  const pk = peakFactor(s0.pfLR);
  const iPk = Math.SQRT2 * iLR * pk.k;
  const xr = Math.tan(Math.acos(s0.pfLR));
  const tau = xr / (2 * Math.PI * s0.f);
  const kva = (SQ3 * s0.vl * iLR) / 1000;
  const R: ResultItem[] = [
    item('iLR', 'Locked-rotor current', iLR, 'A', si(iLR, 'A', 4), { symbol: 'I_LR', primary: true, note: `rms, ${(iLR / s0.iN).toFixed(2)} × I_FL` }),
    item('iMax', 'First peak (worst case)', iPk, 'A', si(iPk, 'A', 4), { symbol: 'i_pk', solved: true, primary: true, note: `${(iPk / iLR).toFixed(2)} × I_LR rms` }),
    item('kPk', 'Asymmetry factor', pk.k, '', pk.k.toFixed(3), { symbol: 'κ', primary: true, note: `i_pk / (√2·I_LR), X/R ${xr.toFixed(2)}` }),
    item('iSym', 'Symmetrical peak', Math.SQRT2 * iLR, 'A', si(Math.SQRT2 * iLR, 'A', 4), { symbol: '√2·I_LR', group: 'Inrush', note: 'peak without DC offset' }),
    item('tau', 'DC-offset time constant', tau, 's', si(tau, 's', 3), { symbol: 'τ', group: 'Inrush', note: `X/(ωR) · decays in about ${si(3 * tau, 's', 2)}` }),
    item('kva', 'Locked-rotor kVA', kva * 1000, 'VA', si(kva * 1000, 'VA', 4), { symbol: 'S_LR', group: 'Inrush', note: `${(kva / (s0.pN / HP)).toFixed(2)} kVA/hp, code ${letterOf(kva / (s0.pN / HP))}` }),
    item('closing', 'Worst closing angle', (pk.a * 180) / Math.PI, '°', `${((pk.a * 180) / Math.PI).toFixed(1)}°`, { symbol: 'α − φ', group: 'Inrush', note: 'voltage angle at contact closure minus φ_LR' }),
  ];
  const warnings: string[] = [];
  const notes: string[] = [];
  if (s0.lrBy === 'letter') notes.push(letterNote(s0.letter));
  notes.push('Worst-case single phase: the peak needs closure at the worst point on the wave; with three poles closing together, at most one phase reaches it. The steady locked-rotor current flows until the motor is near full speed.');
  notes.push('Compare the first peak with the instantaneous pick-up of the breaker (or the let-through of the fuse) from its data sheet; high-efficiency motors have lower locked-rotor power factors and so higher peaks.');
  if (s0.pfLR > 0.6) warnings.push(`A locked-rotor power factor of ${s0.pfLR} is high for an induction motor (typically 0.2–0.5); check the value — it sets the DC offset.`);
  const ts = Array.from({ length: 401 }, (_, k) => (k * 4) / (400 * s0.f));
  const g: GraphSpec = {
    id: 'waveform', title: 'Inrush current, worst-case phase',
    x: { label: 'Time', unit: 's' },
    y: [{ id: 'i', label: 'Current', unit: 'A', includeZero: true }],
    series: [
      { label: 'i(t)', x: ts, y: ts.map((t) => waveform(t, iLR, s0.f, s0.pfLR, pk.a)), color: '#1f4e5f', width: 2 },
      { label: '±√2·I_LR', x: ts, y: ts.map(() => Math.SQRT2 * iLR), color: '#9a8f7a', width: 1, dash: [4, 3] },
      { label: '', x: ts, y: ts.map(() => -Math.SQRT2 * iLR), color: '#9a8f7a', width: 1, dash: [4, 3] },
    ],
    markers: [{ x: pk.xPk / (2 * Math.PI * s0.f), y: waveform(pk.xPk / (2 * Math.PI * s0.f), iLR, s0.f, s0.pfLR, pk.a), label: `i_pk ${si(iPk, 'A', 3)}` }],
    legend: 'below',
  };
  return {
    calc: ID, ok: true, solveFor: 'ipk', results: R, graphs: [g], tables: [necTable(s0.necType, s0.iN)], warnings, notes,
    summary: `I_LR ${si(iLR, 'A', 3)} rms (${(iLR / s0.iN).toFixed(1)} × I_FL) · first peak up to ${si(iPk, 'A', 3)} (κ ${pk.k.toFixed(2)})`,
    details: { iLR, iPk, k: pk.k, a: pk.a, tau, xr },
  };
}

function runDc(s0: InState): CalcReport {
  check(s0);
  // Harness note (medium "roundtrip", legitimate): when the limit is above the direct-start peak the ramp solve returns
  // t_r = 0 (no ramp needed), so solving the peak from there gives the direct-start peak, not the limit.
  const sv = s0.solveFor;
  const m: DcMotor = { v: s0.v, r: s0.r, l: s0.l, k: s0.kt, j: s0.j, tl: s0.tl };
  const iStall = s0.v / s0.r;
  const iLoad = s0.tl / s0.kt;
  let tr = s0.tr;
  if (sv === 'tr') {
    if (!(s0.iMax > iLoad * 1.001))
      return failReport(ID, `The current limit (${si(s0.iMax, 'A', 3)}) is not above the current the load torque needs (${si(iLoad, 'A', 3)}).`, [
        'To turn the load the motor must make the load torque, and its torque is the torque constant times the current. Below that current it never moves, however slowly the voltage rises.',
        { eq: `I_load = T_L / K = ${si(s0.tl, 'N·m', 3)} / ${si(s0.kt, 'N·m/A', 3)} = ${si(iLoad, 'A', 3)}` },
        'Raise the current limit, or use a motor with a larger torque constant (a gearbox reduces the torque at the motor).',
      ], { solveFor: sv });
    const p0 = dcStart(m, 0).ipk;
    if (s0.iMax >= p0) tr = 0;
    else {
      let hi = Math.max(1e-6, (s0.j * s0.v) / (s0.kt * s0.kt * Math.max(s0.iMax - iLoad, 1e-12)));
      let n = 0;
      while (dcStart(m, hi).ipk > s0.iMax && n++ < 40) hi *= 2;
      if (hi > 1e4)
        return failReport(ID, `A ramp longer than the largest this page accepts (10 000 s) would be needed to keep the peak below ${si(s0.iMax, 'A', 3)}.`, ['The limit is only just above the load current, so the motor may accelerate only very slowly. Raise the current limit.'], { solveFor: sv });
      tr = brent((t) => dcStart(m, t).ipk - s0.iMax, 0, hi, 1e-9 * hi);
    }
  }
  const sim = dcStart(m, tr, 300);
  const ipk = sim.ipk;
  const R: ResultItem[] = [];
  if (sv === 'tr') R.push(item('tr', 'Voltage ramp time', tr, 's', si(tr, 's', 4), { symbol: 't_r', solved: true, primary: true, note: tr === 0 ? 'no ramp needed' : `keeps the peak at ${si(s0.iMax, 'A', 3)}` }));
  R.push(item('iMax', 'Peak current', ipk, 'A', si(ipk, 'A', 4), { symbol: 'I_pk', solved: sv === 'ipk', primary: true, note: `at ${si(sim.tpk, 's', 3)} · ${(ipk / iStall * 100).toFixed(0)} % of V/R` }));
  R.push(item('iStall', 'Stall current', iStall, 'A', si(iStall, 'A', 4), { symbol: 'V/R', primary: true, note: 'direct start without inductance' }));
  const gD = 'Start-up';
  R.push(
    item('iEnd', 'Running current', sim.iEnd, 'A', si(sim.iEnd, 'A', 4), { symbol: 'I_run', group: gD, note: `T_L/K = ${si(iLoad, 'A', 3)}` }),
    item('nEnd', 'Running speed', sim.wEnd, 'rad/s', `${((sim.wEnd * 60) / (2 * Math.PI)).toFixed(0)} rpm`, { symbol: 'n', group: gD }),
    item('te', 'Electrical time constant', sim.te, 's', si(sim.te, 's', 3), { symbol: 'τ_e', group: gD, note: 'L/R' }),
    item('tm', 'Mechanical time constant', sim.tm, 's', si(sim.tm, 's', 3), { symbol: 'τ_m', group: gD, note: 'J·R/K²' }),
  );
  if (tr > 0) R.push(item('iRampEst', 'Ramp estimate', iLoad + (s0.j * s0.v) / (s0.kt * s0.kt * tr), 'A', si(iLoad + (s0.j * s0.v) / (s0.kt * s0.kt * tr), 'A', 3), { symbol: 'I_ramp', group: gD, note: 'T_L/K + J·V/(K²·t_r), valid for t_r ≫ τ_m' }));
  const warnings: string[] = [];
  const notes: string[] = [];
  if ((s0.kt * iStall) <= s0.tl) warnings.push(`The stall torque at full voltage (${si(s0.kt * iStall, 'N·m', 3)}) does not exceed the load torque (${si(s0.tl, 'N·m', 3)}): the motor never turns and draws the stall current ${si(iStall, 'A', 3)} continuously.`);
  notes.push('The supply is ideal (no source resistance or current limit); a real driver or supply that limits current also limits the peak.');
  notes.push('Brush voltage drop and friction are neglected; the load torque is constant and cannot drive the shaft backwards.');
  const tt = sim.trace.t;
  const g: GraphSpec = {
    id: 'dc-start', title: 'Current and speed during the start',
    x: { label: 'Time', unit: 's' },
    y: [{ id: 'i', label: 'Current', unit: 'A', includeZero: true }, { id: 'n', label: 'Speed (rpm)', unit: '', side: 'right', includeZero: true }],
    series: [
      { label: 'i(t)', x: tt, y: sim.trace.i, color: '#1f4e5f', width: 2 },
      { label: 'n(t)', x: tt, y: sim.trace.w.map((w) => (w * 60) / (2 * Math.PI)), axis: 'n', color: '#c47b17', width: 1.6, dash: [5, 3] },
    ],
    markers: [{ x: sim.tpk, y: ipk, label: `I_pk ${si(ipk, 'A', 3)}` }],
    ...(sv === 'tr' ? { hlines: [{ value: s0.iMax, label: 'limit', color: '#8b1e1e', dash: [6, 4] }] } : {}),
  };
  return {
    calc: ID, ok: true, solveFor: sv, results: R, graphs: [g], tables: [necTable('dc', s0.iN)], warnings, notes,
    summary: `DC ${si(s0.v, 'V', 3)}: stall ${si(iStall, 'A', 3)}, peak ${si(ipk, 'A', 3)} with a ${si(tr, 's', 3)} ramp`,
    details: { iStall, ipk, tpk: sim.tpk, tr, iEnd: sim.iEnd, wEnd: sim.wEnd },
  };
}

export const def: CalcDef<InState> = {
  id: ID,
  version: '0.1.1',
  method:
    'AC: I_LR from I_LR/I_N or the NEMA code letter (kVA/hp); first peak of the locked-rotor R–L circuit i = √2·I[sin(ωt + α − φ) − sin(α − φ)e^(−t/τ)], τ = tan φ/ω, maximised over the closing angle (up to 2√2·I_LR, US DOE Tip Sheet #6). DC: L·di/dt = V(t) − Ri − Kω, J·dω/dt = Ki − T_L with a linear voltage ramp, exact linear propagator per step; ramp time for a peak by Brent’s method. Device limits: NEC Table 430.52(C)(1) (fuses and inverse-time breakers).',
  fields,
  defaults,
  solve: {
    default: 'ipk',
    analysis: 'ipk',
    options: [
      { key: 'ipk', label: 'Peak current' },
      { key: 'tr', label: 'Ramp time for a peak-current limit (DC)' },
    ],
  },
  sync: (s) => {
    if (s.kind === 'ac' && s.solveFor === 'tr') s.solveFor = 'ipk';
  },
  compute,
  examples: [
    { id: 'default', label: '15 kW 400 V motor, I_LR 7 × I_N, PF_LR 0.35', state: defaults() },
    { id: 'letter-g', label: '20 hp 460 V 60 Hz, code letter G, PF_LR 0.25', state: { ...defaults(), pN: 20 * HP, pNUnit: 'hp', vl: 460, f: 60, iN: 27, lrBy: 'letter', letter: 'G', pfLR: 0.25 } },
    { id: 'large-low-pf', label: '200 kW motor, PF_LR 0.15: first peak 2.3 × I_LR rms', state: { ...defaults(), pN: 200000, iN: 340, iRatio: 7.2, pfLR: 0.15 } },
    { id: 'dc-direct', label: 'DC 24 V motor switched on directly', state: { ...defaults(), kind: 'dc', necType: 'dc', iN: 12, tr: 0 } },
    { id: 'dc-ramp', label: 'DC 24 V: ramp time for a 40 A peak', state: { ...defaults(), kind: 'dc', necType: 'dc', iN: 12, solveFor: 'tr', iMax: 40 } },
  ],
};
