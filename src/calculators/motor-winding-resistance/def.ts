/** Motor winding resistance — calculator definition. DOM-free. */

import type { CalcDef, CalcReport, ResultItem } from '@/core/calc/types';
import { InputError, errorReport, failReport } from '@/core/calc/types';
import type { FieldSpec } from '@/core/form/form';
import { si } from '@/core/units';
import { U_LEN, U_OHM } from '@/core/unitsets';
import { type Conn, K_IEC, type Material, MATERIALS, areaOf, awgDiameter, copperLoss, llFromPhase, phaseFromLl, rAt, tempFrom, wireR20 } from './model';

export type WrSolve = 't2' | 'r2';
export interface WrState {
  solveFor: WrSolve;
  source: 'measured' | 'wire';
  conn: Conn;
  mat: Material;
  k: number;
  r1: number;
  r1Unit?: string;
  len: number;
  lenUnit?: string;
  sizeBy: 'mm2' | 'awg';
  area: number;
  areaUnit?: string;
  awg: number;
  par: number;
  t1: number;
  r2: number;
  r2Unit?: string;
  t2: number;
  ta: number;
  iL: number;
}

const ID = 'motor/motor-winding-resistance';
const U_AREA: Record<string, number> = { 'mm²': 1e-6 };

/** 7.5 kW 400 V star motor: 1.20 Ω line-to-line cold at 20 °C, 1.52 Ω after a full-load heat run in 40 °C air. */
export const defaults = (): WrState => ({
  solveFor: 't2', source: 'measured', conn: 'wye', mat: 'cu', k: 235, r1: 1.2, r1Unit: 'Ω', len: 120, lenUnit: 'm', sizeBy: 'mm2', area: 1e-6, areaUnit: 'mm²', awg: 17, par: 1,
  t1: 20, r2: 1.52, r2Unit: 'Ω', t2: 88, ta: 40, iL: 14.5,
});

const wire = (s: any) => s.source === 'wire';
const fields: FieldSpec[] = [
  {
    kind: 'section', title: 'Winding', fields: [
      {
        kind: 'select', key: 'source', label: 'Cold resistance', options: [{ value: 'measured', label: 'Measured line-to-line' }, { value: 'wire', label: 'From the wire per phase' }],
        // A hot reading belongs to the old cold value: predict the hot resistance at the current θ₂ instead (harness 2026-11-30),
        // and carry the wire's cold line-to-line value into the measured box.
        apply: (v, s, r) => {
          r.solveFor = 'r2';
          if (v === 'measured' && s.source === 'wire') {
            const a = s.sizeBy === 'awg' ? areaOf(awgDiameter(s.awg)) : s.area;
            const x = llFromPhase(rAt(wireR20(s.mat, s.len, a, s.par), 20, s.t1, s.k), s.conn);
            if (x >= 1e-9 && x <= 1e9) r.r1 = x;
          }
        },
      },
      { kind: 'select', key: 'conn', label: 'Connection', options: [{ value: 'wye', label: 'Star (Y): R_LL = 2·R_ph' }, { value: 'delta', label: 'Delta (Δ): R_LL = ⅔·R_ph' }] },
      { kind: 'select', key: 'mat', label: 'Conductor', options: [{ value: 'cu', label: 'Copper (k = 235)' }, { value: 'al', label: 'Aluminium (k = 225)' }], apply: (v, _s, r) => { r.k = K_IEC[v as Material]; } },
      { kind: 'number', key: 'k', symbol: 'k', label: 'Temperature constant', suffix: '°C', min: 200, max: 300, help: 'Inverse temperature coefficient at 0 °C: 235 for copper and 225 for aluminium (IEC 60034-1); IEEE 112 uses 234.5 for copper.', limitNote: 'k is the temperature at which the metal’s resistance would extrapolate to zero (−k °C): 235 for copper, 225 for aluminium. Values outside 200–300 belong to no winding metal.' },
    ],
  },
  {
    kind: 'section', title: 'Cold resistance', fields: [
      { kind: 'number', key: 'r1', symbol: 'R_LL,1', label: 'Line-to-line (cold)', units: U_OHM, unitKey: 'r1Unit', min: 1e-9, max: 1e9, visible: (s) => !wire(s), help: 'Resistance between two terminals (e.g. U–V) of the cold motor, by a 4-wire (Kelvin) measurement. Average the three pairs.' },
      { kind: 'number', key: 'len', symbol: 'L', label: 'Wire length per phase', units: U_LEN, unitKey: 'lenUnit', min: 1e-3, max: 1e6, visible: wire, help: 'Total conductor length of one phase: turns × mean turn length × coils in series.' },
      { kind: 'select', key: 'sizeBy', label: 'Wire size', options: [{ value: 'mm2', label: 'Cross-section (mm²)' }, { value: 'awg', label: 'AWG' }], visible: wire },
      { kind: 'number', key: 'area', symbol: 'A', label: 'Conductor area', units: U_AREA, unitKey: 'areaUnit', min: 1e-10, max: 1e-3, visible: (s) => wire(s) && s.sizeBy === 'mm2', help: 'Copper cross-section of one wire (without the enamel).' },
      { kind: 'number', key: 'awg', symbol: 'AWG', label: 'Gauge', min: -3, max: 46, visible: (s) => wire(s) && s.sizeBy === 'awg', help: 'American Wire Gauge (bare diameter per ASTM B258). 0000 = −3, 00 = −1.', limitNote: 'The AWG scale runs from 0000 (entered as −3) to 46 here.' },
      { kind: 'number', key: 'par', symbol: 'a', label: 'Parallel wires', integer: true, min: 1, max: 1000, visible: wire, help: 'Wires in hand times parallel paths per phase: they share the current and divide the resistance.' },
      { kind: 'number', key: 't1', symbol: 'θ₁', label: 'Cold temperature', suffix: '°C', min: -200, max: 400, help: 'Winding temperature at the cold measurement: the room temperature after the motor has stood long enough to settle.' },
    ],
  },
  {
    kind: 'section', title: 'Hot resistance', fields: [
      { kind: 'number', key: 'r2', symbol: 'R_LL,2', label: 'Line-to-line (hot)', units: U_OHM, unitKey: 'r2Unit', min: 1e-9, max: 1e9, solvable: true, help: 'Same terminal pair measured right after switching off from the heat run (extrapolate back to the switch-off instant).' },
      { kind: 'number', key: 't2', symbol: 'θ₂', label: 'Hot temperature', suffix: '°C', min: -200, max: 1000, solvable: true, help: 'Average winding temperature by the resistance method. Solved from the hot resistance, or entered to predict the hot resistance.' },
      { kind: 'number', key: 'ta', symbol: 'θ_a', label: 'Coolant at the end', suffix: '°C', min: -60, max: 200, help: 'Cooling-air temperature at the end of the heat run; the rise is θ₂ − θ_a.' },
      { kind: 'number', key: 'iL', symbol: 'I_L', label: 'Line current', unit: 'A', min: 0, max: 1e5, help: 'Line current at the operating point, for the copper loss.' },
    ],
  },
];

const degC = (t: number) => `${t.toFixed(1).replace('-', '−')} °C`;
const NAME: Record<string, string> = { k: 'Temperature constant', r1: 'Line-to-line (cold)', len: 'Wire length per phase', area: 'Conductor area', awg: 'Gauge', par: 'Parallel wires', t1: 'Cold temperature', r2: 'Line-to-line (hot)', t2: 'Hot temperature', ta: 'Coolant at the end', iL: 'Line current' };

export function compute(st: WrState): CalcReport {
  try {
    return run(st);
  } catch (err) {
    return errorReport(ID, err);
  }
}

function run(s0: WrState): CalcReport {
  for (const k of Object.keys(NAME) as (keyof WrState)[])
    if (typeof s0[k] !== 'number' || !Number.isFinite(s0[k] as number)) throw new InputError(`${NAME[k]} is not a number.`, [`${NAME[k]} needs a finite number.`]);
  const sv = s0.solveFor;
  const k = s0.k;
  if (!(k >= 200 && k <= 300)) throw new InputError(`Temperature constant (${k} °C) must be between 200 and 300.`, ['k is 235 for copper and 225 for aluminium.']);
  // cold resistance (line-to-line) at θ₁
  let r1 = s0.r1;
  let rph20: number | null = null;
  let area = s0.area;
  if (s0.source === 'wire') {
    if (s0.sizeBy === 'awg') area = areaOf(awgDiameter(s0.awg));
    rph20 = wireR20(s0.mat, s0.len, area, s0.par);
    r1 = llFromPhase(rAt(rph20, 20, s0.t1, k), s0.conn);
  }
  let { r2, t2 } = s0;
  if (sv === 't2') {
    t2 = tempFrom(r1, s0.t1, r2, k);
    if (t2 < -200)
      return failReport(ID, `The hot reading (${si(r2, 'Ω', 4)}) is far below the cold one (${si(r1, 'Ω', 4)}): it would mean a winding at ${degC(t2)}, close to −${k} °C where the resistance extrapolates to zero.`, [
        'A metal’s resistance falls in proportion to its temperature above −k (−235 °C for copper, −225 °C for aluminium). A hot reading this small would need a winding colder than any motor can be, so one of the readings is wrong.',
        { eq: `θ₂ = (R₂ / R₁)(k + θ₁) − k = (${si(r2, 'Ω', 4)} / ${si(r1, 'Ω', 4)})(${k} + ${s0.t1}) − ${k}` },
        'Check that both readings are line-to-line between the same terminals, in the same unit, and that the cold value belongs to this winding.',
      ], { solveFor: sv });
  }
  else r2 = rAt(r1, s0.t1, t2, k);
  const rph1 = phaseFromLl(r1, s0.conn);
  const rph2 = phaseFromLl(r2, s0.conn);
  const rise = t2 - s0.ta;
  const pCu = copperLoss(s0.iL, r2);
  const iPh = s0.conn === 'wye' ? s0.iL : s0.iL / Math.sqrt(3);

  const R: ResultItem[] = [];
  const warnings: string[] = [];
  const notes: string[] = [];
  const item = (key: string, label: string, value: number | string | null, unit: string, display: string, extra: Partial<ResultItem> = {}): ResultItem => ({ key, label, value, unit, display, ...extra });
  if (sv === 't2') R.push(item('t2', 'Hot winding temperature', t2, '°C', degC(t2), { symbol: 'θ₂', solved: true, primary: true, note: `R₂/R₁ = ${(r2 / r1).toFixed(4)}` }));
  else R.push(item('r2', 'Hot line-to-line', r2, 'Ω', si(r2, 'Ω', 4), { symbol: 'R_LL,2', solved: true, primary: true, note: `at ${degC(t2)}` }));
  R.push(item('rise', 'Temperature rise', rise, 'K', `${rise.toFixed(1).replace('-', '−')} K`, { symbol: 'Δθ', primary: true, note: `over ${degC(s0.ta)} coolant` }));
  R.push(item('pCu', 'Copper loss (hot)', pCu, 'W', si(pCu, 'W', 4), { symbol: 'P_Cu', primary: true, note: `1.5·I_L²·R_LL,2 · I_ph ${si(iPh, 'A', 3)}` }));
  const gC = 'Cold winding';
  if (s0.source === 'wire') R.push(item('r1', 'Line-to-line (cold)', r1, 'Ω', si(r1, 'Ω', 4), { symbol: 'R_LL,1', group: gC, note: `at ${degC(s0.t1)}` }));
  R.push(item('rph1', 'Per phase (cold)', rph1, 'Ω', si(rph1, 'Ω', 4), { symbol: 'R_ph,1', group: gC, note: s0.conn === 'wye' ? 'R_LL/2' : '1.5·R_LL' }));
  if (rph20 != null) {
    R.push(item('rph20', 'Per phase at 20 °C', rph20, 'Ω', si(rph20, 'Ω', 4), { symbol: 'R_ph,20', group: gC, note: `ρ₂₀ ${(MATERIALS[s0.mat].rho20 * 1e6).toPrecision(4)} Ω·mm²/m` }));
    R.push(item('areaW', 'Conductor area', area, 'm²', `${(area * 1e6).toPrecision(4)} mm²`, { symbol: 'A', group: gC, note: s0.sizeBy === 'awg' ? `AWG ${s0.awg}: Ø ${(awgDiameter(s0.awg) * 1e3).toPrecision(4)} mm` : `× ${s0.par} in parallel` }));
  }
  const gH = 'Hot winding';
  R.push(item('rph2', 'Per phase (hot)', rph2, 'Ω', si(rph2, 'Ω', 4), { symbol: 'R_ph,2', group: gH }));
  R.push(item('ratio', 'Resistance increase', r2 / r1 - 1, '', `${((r2 / r1 - 1) * 100).toFixed(2).replace('-', '−')} %`, { symbol: 'ΔR/R₁', group: gH, note: `${((100 * 1) / (k + s0.t1)).toFixed(3)} %/K at θ₁` }));
  R.push(item('pCu1', 'Copper loss (cold)', copperLoss(s0.iL, r1), 'W', si(copperLoss(s0.iL, r1), 'W', 4), { symbol: 'P_Cu,1', group: gH, note: 'same current, cold winding' }));
  if (t2 < s0.t1 - 0.5 && sv === 't2') warnings.push('The hot resistance is lower than the cold one, so the winding would be colder after the run than before. Check that both readings are between the same terminals and that the cold reading was taken at the stated temperature.');
  if (t2 > 180) warnings.push(`A winding temperature of ${degC(t2)} is above class H (180 °C). Check the readings; if real, the insulation is being overheated.`);
  if (s0.source === 'wire' && s0.conn === 'delta') notes.push('Delta: the meter sees one phase in parallel with the other two in series, so R_LL = ⅔·R_ph.');
  notes.push('Measure the hot resistance as soon as possible after switch-off and extrapolate the cooling curve back to the switch-off instant (IEC 60034-1 clause 8.6.2.3); a late reading underestimates the temperature.');
  if (Math.abs(k - (s0.mat === 'cu' ? 235 : 225)) > 1) notes.push(`k = ${k} °C differs from the IEC value for ${s0.mat === 'cu' ? 'copper (235)' : 'aluminium (225)'}.`);

  return {
    calc: ID, ok: true, solveFor: sv, results: R, tables: [], warnings, notes,
    summary: `${s0.conn === 'wye' ? 'Y' : 'Δ'} ${s0.mat === 'cu' ? 'copper' : 'aluminium'} winding · R_LL ${si(r1, 'Ω', 4)} at ${degC(s0.t1)} → ${si(r2, 'Ω', 4)} at ${degC(t2)} · rise ${rise.toFixed(1)} K · P_Cu ${si(pCu, 'W', 3)}`,
    details: { r1, r2, t2, rph1, rph2, rph20, rise, pCu, k },
    graphs: [{
      id: 'r-vs-t', title: 'Line-to-line resistance vs winding temperature',
      x: { label: 'Winding temperature', unit: '°C' },
      y: [{ id: 'r', label: 'R_LL', unit: 'Ω', includeZero: true }],
      series: [{ label: 'R_LL', x: Array.from({ length: 51 }, (_, j) => -40 + 5 * j), y: Array.from({ length: 51 }, (_, j) => rAt(r1, s0.t1, -40 + 5 * j, k)), color: '#1f4e5f', width: 2 }],
      vlines: [{ value: 130, label: 'B', color: '#8b1e1e', dash: [5, 3] }, { value: 155, label: 'F', color: '#8b1e1e', dash: [5, 3] }, { value: 180, label: 'H', color: '#8b1e1e', dash: [5, 3] }],
      markers: [{ x: s0.t1, y: r1, label: `cold ${si(r1, 'Ω', 3)}` }, { x: t2, y: r2, label: `hot ${si(r2, 'Ω', 3)}`, color: '#2f7d4f' }],
    }],
  };
}

export const def: CalcDef<WrState> = {
  id: ID,
  version: '0.1.1',
  method:
    'Wire R = ρ₂₀·L/(a·A) (IEC 60028 copper, AWG per ASTM B258); line-to-line R_LL = 2R_ph (Y) or ⅔R_ph (Δ); temperature by the resistance method (θ₂ + k)/(θ₁ + k) = R₂/R₁ with k = 235 (Cu) or 225 (Al) per IEC 60034-1:2010 clause 8.6.2.2; copper loss 1.5·I_L²·R_LL.',
  fields,
  defaults,
  solve: {
    default: 't2',
    analysis: 't2',
    options: [
      { key: 't2', label: 'Winding temperature from the hot resistance' },
      { key: 'r2', label: 'Hot resistance at a winding temperature' },
    ],
  },
  compute,
  examples: [
    { id: 'default', label: 'Heat run: 1.20 Ω cold (20 °C) → 1.52 Ω hot, star, copper', state: defaults() },
    { id: 'wire-y', label: 'From the wire: 120 m of 1.0 mm² copper per phase, star', state: { ...defaults(), source: 'wire', solveFor: 'r2', t2: 115 } },
    { id: 'awg-delta', label: 'AWG 18 × 2 in hand, 85 m per phase, delta, at 75 °C', state: { ...defaults(), source: 'wire', conn: 'delta', sizeBy: 'awg', awg: 18, par: 2, len: 85, solveFor: 'r2', t2: 75 } },
    { id: 'aluminium', label: 'Aluminium winding: 0.84 Ω → 1.10 Ω', state: { ...defaults(), mat: 'al', k: 225, r1: 0.84, r2: 1.1, t1: 22, ta: 35, iL: 28 } },
  ],
};
