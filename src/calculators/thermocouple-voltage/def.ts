/** Thermocouple Voltage — calculator definition (NIST ITS-90 functions, cold-junction compensation, IEC 60584-1 tolerances). DOM-free. */

import type { CalcDef, CalcReport, GraphSpec, ResultItem, TableSpec } from '@/core/calc/types';
import { InputError } from '@/core/calc/types';
import type { FieldSpec } from '@/core/form/form';
import { si } from '@/core/units';
import { type TcType, type TolClass, LEGS, TOL, TYPES, emf, nistInverse, seebeck, tInvLo, tOfE, tRange, tolerance } from './model';

export type TcSolve = 'v' | 'thot';

export interface TcState {
  solveFor: TcSolve;
  tcType: TcType;
  tolClass: TolClass;
  /** Hot (measuring) junction, °C */
  thot: number;
  /** Cold (reference) junction, °C */
  tcj: number;
  /** Voltage at the cold junction terminals, V */
  vMeas: number;
  vUnit: string;
  tLo: number;
  tHi: number;
  adcSpan: number;
  adcBits: number;
}

const ID = 'sensor/thermocouple-voltage';

export const defaults = (): TcState => ({
  solveFor: 'v',
  tcType: 'K',
  tolClass: '2',
  thot: 400,
  tcj: 25,
  vMeas: 15.397249e-3,
  vUnit: 'mV',
  tLo: 0,
  tHi: 1000,
  adcSpan: 2.5,
  adcBits: 16,
});

/**
 * A type switch keeps every temperature inside the new type's range (style guide §5a: no red error after a
 * switch): the range is clipped (or reset to the full range), the junctions clamped, and a reading that the
 * new type cannot produce falls back to forward analysis of the hot-junction temperature.
 */
function fitToType(s: TcState, ty: TcType): void {
  const [a, b] = tRange(ty);
  const clamp = (x: number) => Math.min(Math.max(x, a), b);
  s.tLo = clamp(s.tLo);
  s.tHi = clamp(s.tHi);
  if (!(s.tHi - s.tLo >= 10) || emf(ty, s.tHi) <= emf(ty, s.tLo)) [s.tLo, s.tHi] = [Math.max(a, ty === 'B' ? 0 : a), b];
  s.tcj = clamp(s.tcj);
  // type B is single-valued and above its 50 °C warning only from 50 °C (minimum of E(t) at 21 °C)
  s.thot = Math.max(clamp(s.thot), ty === 'B' ? 50 : a);
  if (s.solveFor === 'thot' && tOfE(ty, s.vMeas * 1e3 + emf(ty, s.tcj)) == null) s.solveFor = 'v';
}

const U_V: Record<string, number> = { mV: 1e-3, 'µV': 1e-6, V: 1 };
const fields: FieldSpec[] = [
  {
    kind: 'section',
    title: 'Thermocouple',
    fields: [
      {
        kind: 'select', key: 'tcType', label: 'Type',
        options: TYPES.map((t) => ({ value: t, label: `Type ${t} (${LEGS[t][0]} / ${LEGS[t][1]}), ${tRange(t)[0].toString().replace('-', '−')}…${tRange(t)[1]} °C` })),
        apply: (v: TcType, st) => fitToType(st as TcState, v),
        help: 'Letter types of IEC 60584-1 and NIST Monograph 175. K is the general-purpose choice; T for low temperatures; R, S, B (platinum) for high temperatures.',
      },
      {
        kind: 'select', key: 'tolClass', label: 'Tolerance class',
        options: [
          { value: '1', label: 'Class 1' },
          { value: '2', label: 'Class 2 (standard)' },
          { value: '3', label: 'Class 3 (below 0 °C)' },
        ],
        help: 'IEC 60584-1. Class 1 is about half of class 2; class 3 covers −200…+40 °C. Not every class exists for every type (no class 1 for B, no class 3 for J, R, S).',
      },
    ],
  },
  {
    kind: 'section',
    title: 'Junctions & voltage',
    fields: [
      { kind: 'number', key: 'thot', symbol: 'T_hot', label: 'Hot junction', suffix: '°C', min: -270, max: 1820, limitNote: 'The NIST reference functions span −270 °C (types E, K, N, T) to 1820 °C (type B); each type has its own narrower range.', solvable: true, solvedWhen: (_s, root) => root.solveFor === 'thot', onSolve: (_s, root) => (root.solveFor = 'thot'), onUnsolve: (_s, root) => (root.solveFor = 'v'), help: 'Temperature of the measuring junction.' },
      { kind: 'number', key: 'tcj', symbol: 'T_cj', label: 'Cold junction', suffix: '°C', min: -270, max: 1820, help: 'Temperature where the thermocouple wires meet copper: the terminal block or connector, measured by the CJC sensor.' },
      { kind: 'number', key: 'vMeas', symbol: 'V_m', label: 'Measured voltage', units: U_V, unitKey: 'vUnit', min: -0.1, max: 0.1, solvable: true, solvedWhen: (_s, root) => root.solveFor === 'v', onSolve: (_s, root) => (root.solveFor = 'v'), onUnsolve: (_s, root) => (root.solveFor = 'thot'), help: 'Voltage across the copper terminals at the cold junction. Type a reading to get the hot-junction temperature.' },
    ],
  },
  {
    kind: 'section',
    title: 'Amplifier & ADC',
    collapsed: true,
    fields: [
      { kind: 'number', key: 'tLo', symbol: 'T_lo', label: 'Range low end', suffix: '°C', min: -270, max: 1820, help: 'Temperature that maps to 0 V at the ADC; also the span of the graphs and the table.' },
      { kind: 'number', key: 'tHi', symbol: 'T_hi', label: 'Range high end', suffix: '°C', min: -270, max: 1820, help: 'Temperature that maps to the ADC full scale.' },
      { kind: 'number', key: 'adcSpan', symbol: 'V_FS', label: 'ADC full scale', unit: 'V', min: 1e-3, max: 100 },
      { kind: 'number', key: 'adcBits', symbol: 'N', label: 'ADC resolution', suffix: 'bit', integer: true, min: 1, max: 32 },
    ],
  },
];

const finite = (x: unknown) => typeof x === 'number' && Number.isFinite(x);
const fmtC = (c: number) => `${(Math.abs(c) < 100 ? c.toFixed(2) : c.toFixed(1)).replace('-', '−')} °C`;
const mi = (n: number) => String(n).replace('-', '−');
const fmtMV = (mv: number) => si(mv * 1e-3, 'V', 5);
const LABEL: Record<string, string> = { thot: 'Hot junction', tcj: 'Cold junction', vMeas: 'Measured voltage', tLo: 'Range low end', tHi: 'Range high end', adcSpan: 'ADC full scale', adcBits: 'ADC resolution' };
const LAW = 'A thermocouple produces a voltage only from the temperature difference along its wires. The voltage at the copper terminals is the difference of the reference function at the two junctions:';

export function compute(st: TcState): CalcReport {
  const s: TcState = { ...st };
  for (const k of ['thot', 'tcj', 'vMeas', 'tLo', 'tHi', 'adcSpan', 'adcBits'] as const) if (!finite(s[k])) throw new InputError(`${LABEL[k]} is not a number.`, [`${LABEL[k]} needs a finite number, such as 25, 10m or 2.5.`]);
  const ty = s.tcType;
  const [rLo, rHi] = tRange(ty);
  const rangeText = `${mi(rLo)} to ${mi(rHi)} °C`;
  const typeRange = (what: string, t: number) =>
    new InputError(`The ${what} (${fmtC(t)}) is outside the type ${ty} range (${rangeText}).`, [
      `NIST and IEC 60584-1 define the type ${ty} reference function only from ${rangeText}; beyond it the polynomials mean nothing and the alloys are not specified.`,
      ty === 'B' || ty === 'R' || ty === 'S' ? 'Platinum types start at −50 °C (R, S) or 0 °C (B). For colder points use type T, E, K or N.' : 'Choose a type whose range covers this temperature: B, R or S for the highest temperatures, T, E, K or N down to −270 °C.',
    ]);
  if (s.tcj < rLo || s.tcj > rHi) throw typeRange('cold junction', s.tcj);
  if (!(s.tHi > s.tLo)) throw new InputError(`The range high end (${fmtC(s.tHi)}) must be above the low end (${fmtC(s.tLo)}).`, ['The range maps onto the ADC: the low end gives 0 V, the high end the full scale. Enter the lowest temperature as the low end.']);
  if (s.tLo < rLo || s.tHi > rHi) throw new InputError(`The range (${fmtC(s.tLo)} to ${fmtC(s.tHi)}) goes beyond the type ${ty} range (${rangeText}).`, [`The type ${ty} reference function is defined only from ${rangeText}.`, 'Narrow the range to what you need to measure, or choose another type.']);
  if (!(emf(ty, s.tHi) > emf(ty, s.tLo))) throw new InputError(`Type B gives no more voltage at the range high end (${fmtC(s.tHi)}) than at the low end (${fmtC(s.tLo)}).`, ['Type B’s voltage dips slightly below zero up to about 21 °C and only rises above 0 mV near 42 °C, so a range inside 0…42 °C has no usable span. Type B is meant for 600–1700 °C; raise the range high end.']);
  if (!(s.adcSpan > 0)) throw new InputError('ADC full scale must be more than 0.', ['The amplifier gain is set so that the range fills the ADC input span.']);
  if (!(s.adcBits >= 1)) throw new InputError('ADC resolution must be at least 1 bit.', ['Enter the converter’s resolution in bits, such as 12, 16 or 24.']);
  const warnings: string[] = [];
  const notes: string[] = [];
  const eCj = emf(ty, s.tcj);
  let eHot: number;
  if (s.solveFor === 'v') {
    if (s.thot < rLo || s.thot > rHi) throw typeRange('hot junction', s.thot);
    eHot = emf(ty, s.thot);
    s.vMeas = (eHot - eCj) * 1e-3;
  } else {
    eHot = s.vMeas * 1e3 + eCj;
    const loE = emf(ty, tInvLo(ty));
    const hiE = emf(ty, rHi);
    const t = tOfE(ty, eHot);
    if (t == null)
      throw new InputError(`The measured voltage plus the cold-junction voltage (${fmtMV(eHot)}) is outside what type ${ty} gives (${fmtMV(loE)} to ${fmtMV(hiE)}).`, [
        LAW,
        { eq: `V_m = E(T_hot) − E(T_cj)  →  E(T_hot) = ${fmtMV(s.vMeas * 1e3)} + ${fmtMV(eCj)} = ${fmtMV(eHot)}` },
        `Type ${ty} spans only ${fmtMV(loE)} (${fmtC(tInvLo(ty))}) to ${fmtMV(hiE)} (${fmtC(rHi)}). Check the thermocouple type, the voltage unit (mV or µV) and the polarity, or look for an open or shorted loop.`,
      ], 'NO SOLUTION');
    s.thot = t;
  }

  // ── sensitivity, tolerance, compensation
  const sHot = seebeck(ty, s.thot);
  const sCj = seebeck(ty, s.tcj);
  const tol = tolerance(ty, s.tolClass, s.thot);
  const spec = TOL[ty][s.tolClass];
  const vSpan = emf(ty, s.tHi) - emf(ty, s.tLo);
  const gain = (s.adcSpan / vSpan) * 1e3;
  const vOut = (gain * (eHot - emf(ty, s.tLo))) / 1e3;
  const lsb = s.adcSpan / 2 ** s.adcBits;
  const perLsb = lsb / (gain * sHot * 1e-3);
  const code = Math.round((vOut / s.adcSpan) * 2 ** s.adcBits);
  const tNoCjc = tOfE(ty, s.vMeas * 1e3);
  const tNaive = tNoCjc == null ? null : tNoCjc + s.tcj;
  const inv = nistInverse(ty, eHot);

  // ── checks
  if (!spec) warnings.push(`IEC 60584-1 defines no class ${s.tolClass} for type ${ty}. ${ty === 'B' ? 'Use class 2 or 3.' : 'Use class 1 or 2.'}`);
  else if (tol == null) warnings.push(`At ${fmtC(s.thot)} the class ${s.tolClass} tolerance for type ${ty} is not specified: it covers ${mi(spec.lo)} to ${mi(spec.hi)} °C only.${s.thot < -40 && spec.lo === -40 && TOL[ty]['3'] ? ' Below −40 °C use class 3.' : ''}`);
  if (ty === 'B' && s.thot < 50) warnings.push(`Type B gives almost no voltage below 50 °C and its curve has a minimum at ${fmtC(tInvLo('B'))}: below about 42 °C one voltage belongs to two temperatures. Type B is meant for 600–1700 °C.`);
  if (ty === 'J' && s.thot > 760) notes.push('Type J above 760 °C: iron changes phase there; after such use the wire may no longer follow the curve below 760 °C (IEC 60584-1).');
  if (s.thot < s.tLo || s.thot > s.tHi) warnings.push(`The hot junction (${fmtC(s.thot)}) is outside the amplifier range (${fmtC(s.tLo)} to ${fmtC(s.tHi)}): the ADC would be over or under range.`);
  if (Math.abs(sHot) < 0.005) notes.push(`The Seebeck coefficient here is only ${(sHot * 1e3).toFixed(2)} µV/°C: a 1 µV offset in the amplifier is ${(1 / Math.abs(sHot * 1e3)).toFixed(2)} °C.`);
  notes.push('The voltage is E(T_hot) − E(T_cj); a cold-junction sensor error appears almost one-to-one in the result (scaled by the ratio of the Seebeck coefficients).');

  const item = (key: string, label: string, value: number | null, unit: string, display: string, extra: Partial<ResultItem> = {}): ResultItem => ({ key, label, value, unit, display, ...extra });
  const vItem = item('vMeas', 'Measured voltage', s.vMeas, 'V', fmtMV(s.vMeas * 1e3), { symbol: 'V_m', primary: true, solved: s.solveFor === 'v', note: `E(T_hot) − E(T_cj) = ${eHot.toFixed(4)} − ${eCj.toFixed(4)} mV` });
  const tItem = item('thot', 'Hot junction', s.thot, '°C', fmtC(s.thot), { symbol: 'T_hot', primary: true, solved: s.solveFor === 'thot', note: `from E = ${fmtMV(eHot)} vs 0 °C` });
  const results: ResultItem[] = [
    ...(s.solveFor === 'v' ? [vItem] : [tItem]),
    item('eHot', 'Voltage vs 0 °C reference', eHot * 1e-3, 'V', fmtMV(eHot), { symbol: 'E(T_hot)', primary: true, note: `table value at ${fmtC(s.thot)}` }),
    item('seebeck', 'Seebeck coefficient', sHot * 1e-3, 'V/K', `${(sHot * 1e3).toFixed(3)} µV/°C`, { symbol: 'S', primary: true, note: `dE/dT at ${fmtC(s.thot)}` }),
    item('tol', `Tolerance class ${s.tolClass}`, tol, 'K', tol == null ? 'not specified' : `±${tol.toFixed(2)} °C`, { primary: true, tone: tol == null ? 'warn' : '', note: tol == null ? (spec ? `class covers ${mi(spec.lo)}…${mi(spec.hi)} °C` : `no class ${s.tolClass} for type ${ty}`) : `±${(tol * Math.abs(sHot) * 1e3).toFixed(1)} µV · ${mi(spec!.lo)}…${mi(spec!.hi)} °C` }),
    ...(s.solveFor === 'v' ? [{ ...tItem, primary: false, group: 'Junctions' }] : [{ ...vItem, primary: false, group: 'Junctions' }]),
    item('eCj', 'Cold-junction voltage', eCj * 1e-3, 'V', fmtMV(eCj), { symbol: 'E(T_cj)', group: 'Junctions', note: 'what the compensation must add' }),
    item('seebeckCj', 'Seebeck at the cold junction', sCj * 1e-3, 'V/K', `${(sCj * 1e3).toFixed(3)} µV/°C`, { group: 'Junctions' }),
    item('tNoCjc', 'Reading without compensation', tNoCjc, '°C', tNoCjc == null ? '— (out of range)' : fmtC(tNoCjc), { group: 'Cold-junction compensation', note: 'E⁻¹(V_m): as if T_cj were 0 °C' }),
    item('tNaive', 'Adding T_cj instead of E(T_cj)', tNaive, '°C', tNaive == null ? '—' : `${fmtC(tNaive)} (${(tNaive - s.thot >= 0 ? '+' : '−') + Math.abs(tNaive - s.thot).toFixed(2)} K)`, { group: 'Cold-junction compensation', note: 'a common shortcut, exact only for a linear curve' }),
    item('nistInv', 'NIST inverse polynomial', inv ? inv.t : null, '°C', inv ? `${fmtC(inv.t)} (${(inv.t - s.thot >= 0 ? '+' : '−') + Math.abs(inv.t - s.thot).toFixed(3)} K)` : '— (outside its range)', { group: 'Cold-junction compensation', note: inv ? `stated error ${inv.err[0]}…+${inv.err[1]} °C; this page inverts exactly` : 'the page inverts the reference function exactly' }),
    item('gain', 'Amplifier gain', gain, '', `${gain.toPrecision(4)} V/V (${(20 * Math.log10(gain)).toFixed(1)} dB)`, { symbol: 'G', group: 'Amplifier & ADC', note: `${fmtMV(vSpan)} span → ${si(s.adcSpan, 'V', 3)}` }),
    item('vOut', 'Amplifier output (after CJC)', vOut, 'V', si(vOut, 'V', 4), { group: 'Amplifier & ADC', note: `G·(V_m + E(T_cj) − E(T_lo)) · ADC code ${code} of ${2 ** s.adcBits}`, tone: vOut < 0 || vOut > s.adcSpan ? 'warn' : '' }),
    item('perLsb', 'Temperature per LSB', sHot > 0 ? perLsb : null, 'K', sHot > 0 ? si(perLsb, 'K', 3) : '—', { group: 'Amplifier & ADC', note: `1 LSB = ${si(lsb, 'V', 3)} at the ADC, ${si(lsb / gain, 'V', 3)} at the input` }),
    item('offset', 'Input offset to remove', (emf(ty, s.tLo) - eCj) * 1e-3, 'V', fmtMV(emf(ty, s.tLo) - eCj), { group: 'Amplifier & ADC', note: `V_m at T_lo with T_cj = ${fmtC(s.tcj)}; the CJC adds its negative` }),
  ];

  // ── table
  const step = niceStep((s.tHi - s.tLo) / 20);
  const rows: Record<string, number | string | null>[] = [];
  const disp: Record<string, string>[] = [];
  for (let t = Math.ceil(s.tLo / step) * step; t <= s.tHi + 1e-9; t += step) {
    const e = emf(ty, t);
    const sb = seebeck(ty, t);
    const tl = tolerance(ty, s.tolClass, t);
    rows.push({ t, e: e * 1e-3, v: (e - eCj) * 1e-3, s: sb * 1e-3, tol: tl });
    disp.push({ t: `${+t.toFixed(3)} °C`, e: `${e.toFixed(3)} mV`, v: `${(e - eCj).toFixed(3)} mV`, s: `${(sb * 1e3).toFixed(2)} µV/°C`, tol: tl == null ? '—' : `±${tl.toFixed(2)} °C` });
  }
  const tables: TableSpec[] = [
    {
      id: 'emf-table',
      title: `Type ${ty} voltage table`,
      columns: [
        { key: 't', label: 'T', unit: '°C' },
        { key: 'e', label: 'E vs 0 °C', unit: 'V' },
        { key: 'v', label: `V_m at T_cj = ${+s.tcj.toFixed(2)} °C`, unit: 'V' },
        { key: 's', label: 'Seebeck', unit: 'V/K' },
        { key: 'tol', label: `Class ${s.tolClass}`, unit: 'K' },
      ],
      rows,
      display: disp,
      note: 'E from the NIST ITS-90 reference function (matches the NIST printed tables to their 0.001 mV). Tolerance shown only inside the class range.',
    },
  ];
  return {
    calc: ID,
    ok: true,
    solveFor: s.solveFor,
    results,
    graphs: graphs(s, eHot),
    tables,
    warnings,
    notes,
    summary: `Type ${ty} · ${fmtC(s.thot)} with cold junction at ${fmtC(s.tcj)} ↔ ${fmtMV(s.vMeas * 1e3)}`,
    details: { eHot, eCj, seebeckHot: sHot, seebeckCj: sCj, tol, gain, vOut, perLsb, tNoCjc, tNaive, nistInverse: inv },
  };
}

function niceStep(x: number): number {
  for (const s of [1, 2, 5, 10, 20, 25, 50, 100, 200]) if (s >= x) return s;
  return Number.isFinite(x) ? 10 ** Math.ceil(Math.log10(x)) : 100;
}

const COLORS: Record<TcType, string> = { K: '#1f4e5f', J: '#c47b17', T: '#4f8a8b', E: '#8b1e1e', N: '#6b5b95', R: '#2f7d4f', S: '#9a8f7a', B: '#5b6b7a' };

function graphs(s: TcState, eHot: number): GraphSpec[] {
  const ty = s.tcType;
  const sweep = (t: TcType, n = 240) => {
    const [a, b] = tRange(t);
    return Array.from({ length: n + 1 }, (_, i) => a + ((b - a) * i) / n);
  };
  const eGraph: GraphSpec = {
    id: 'emf',
    title: 'Thermoelectric voltage vs temperature (0 °C reference)',
    subtitle: `type ${ty} bold; others for comparison`,
    x: { label: 'Temperature', unit: '°C' },
    y: [{ id: 'e', label: 'E', unit: 'mV' }],
    series: TYPES.map((t) => {
      const xs = sweep(t);
      return { label: `Type ${t}`, x: xs, y: xs.map((x) => emf(t, x)), width: t === ty ? 2.6 : 1, color: COLORS[t], dash: t === ty ? undefined : [4, 3] };
    }),
    markers: [
      { x: s.thot, y: eHot, label: `${fmtC(s.thot)}, ${eHot.toFixed(3)} mV`, color: '#c47b17' },
      { x: s.tcj, y: emf(ty, s.tcj), label: 'cold junction', color: '#8b1e1e' },
    ],
  };
  const xs = sweep(ty, 300);
  const sGraph: GraphSpec = {
    id: 'seebeck',
    title: `Type ${ty} Seebeck coefficient`,
    x: { label: 'Temperature', unit: '°C' },
    y: [{ id: 's', label: 'S = dE/dT', unit: 'µV/°C', includeZero: true }],
    series: [{ label: `Type ${ty}`, x: xs, y: xs.map((x) => seebeck(ty, x) * 1e3), width: 2.2, color: COLORS[ty] }],
    markers: [{ x: s.thot, y: seebeck(ty, s.thot) * 1e3, label: `${(seebeck(ty, s.thot) * 1e3).toFixed(1)} µV/°C`, color: '#c47b17' }],
  };
  const tolSeries = (['1', '2', '3'] as TolClass[]).flatMap((c, j) => {
    const sp = TOL[ty][c];
    if (!sp) return [];
    const ts = Array.from({ length: 121 }, (_, i) => sp.lo + ((sp.hi - sp.lo) * i) / 120);
    return [{ label: `Class ${c}`, x: ts, y: ts.map((t) => tolerance(ty, c, t)!), width: c === s.tolClass ? 2.4 : 1.2, color: ['#2f7d4f', '#1f4e5f', '#6b5b95'][j], dash: c === s.tolClass ? undefined : [4, 3] }];
  });
  const tl = tolerance(ty, s.tolClass, s.thot);
  const tGraph: GraphSpec = {
    id: 'tolerance',
    title: `Type ${ty} tolerance classes (IEC 60584-1)`,
    x: { label: 'Temperature', unit: '°C' },
    y: [{ id: 'k', label: 'Tolerance ±', unit: '°C', includeZero: true }],
    series: tolSeries,
    vlines: [{ value: s.thot, label: fmtC(s.thot), color: '#9a8f7a' }],
    markers: tl == null ? [] : [{ x: s.thot, y: tl, label: `±${tl.toFixed(2)} °C`, color: '#c47b17' }],
  };
  return [eGraph, sGraph, tGraph];
}

export const def: CalcDef<TcState> = {
  id: ID,
  version: '0.1.1',
  method: 'NIST ITS-90 thermocouple reference functions E(t) (NIST Monograph 175 / SRD 60, = IEC 60584-1:2013 Tables 2–11) for types B, E, J, K, N, R, S, T; exact inverse by Newton–bisection seeded with the NIST inverse polynomials; cold-junction compensation V = E(T_hot) − E(T_cj); Seebeck coefficient as the analytic dE/dT; IEC 60584-1 class 1–3 tolerances; amplifier gain to fill an ADC span.',
  fields,
  defaults,
  solve: {
    default: 'v',
    analysis: 'v',
    options: [
      { key: 'v', label: 'Voltage from the junction temperatures' },
      { key: 'thot', label: 'Hot-junction temperature from a measured voltage' },
    ],
  },
  compute,
  examples: [
    { id: 'k-400', label: 'Type K at 400 °C, cold junction 25 °C, class 2', state: defaults() },
    { id: 'k-reading', label: 'Type K: temperature from a 10.000 mV reading, terminals at 22 °C', state: { ...defaults(), solveFor: 'thot', vMeas: 10e-3, vUnit: 'mV', tcj: 22 } },
    { id: 'j-600', label: 'Type J at 600 °C, class 1, range 0…750 °C', state: { ...defaults(), tcType: 'J', tolClass: '1', thot: 600, tLo: 0, tHi: 750 } },
    { id: 't-cryo', label: 'Type T at −150 °C, class 3, cold junction 20 °C', state: { ...defaults(), tcType: 'T', tolClass: '3', thot: -150, tcj: 20, tLo: -200, tHi: 100 } },
    { id: 's-1400', label: 'Type S at 1400 °C, class 1, range 0…1600 °C', state: { ...defaults(), tcType: 'S', tolClass: '1', thot: 1400, tLo: 0, tHi: 1600, adcBits: 24 } },
    { id: 'b-low', label: 'Edge case: type B near room temperature', state: { ...defaults(), tcType: 'B', tolClass: '2', thot: 45, tcj: 25, tLo: 0, tHi: 1800 } },
  ],
};
