/** Capacitor code — calculator definition (read or make a capacitance marking). DOM-free. */

import type { CalcDef, CalcReport, GraphSpec, ResultItem, TableSpec } from '@/core/calc/types';
import { InputError, emptyReport, errorReport } from '@/core/calc/types';
import type { FieldSpec } from '@/core/form/form';
import { U_CAP } from '@/core/unitsets';
import { si } from '@/core/units';
import { SERIES, SERIES_NAMES, nearestIn, seriesOf } from '@/calculators/resistor-color-code/model';
import { type Decoded, type Dielectric, TOLS, decodeCode, decodeDielectric, encodeDigits, encodeLetter, tolOf, tolRange } from './model';

export const ID = 'unit-conversion/capacitor-code';

export type Mode = 'decode' | 'encode';

export interface CapCodeState {
  /** decode: read the printed code; encode: make the code for a capacitance */
  mode: Mode;
  /** the printed code, e.g. "104K" (decode) */
  code: string;
  /** capacitance, F */
  c: number;
  cUnit: string;
  /** tolerance letter for encode ('' = none) */
  tol: string;
  /** EIA temperature characteristic code, e.g. "X7R" ('' = none) */
  diel: string;
  eseries: string;
}

export const defaults = (): CapCodeState => ({
  mode: 'decode',
  code: '104K',
  c: 100e-9,
  cUnit: 'nF',
  tol: 'K',
  diel: 'X7R',
  eseries: 'E12',
});

const C_MIN = 1e-15;
const C_MAX = 10;

/** Best code for a value: the 3-digit code when it is exact, else the 4-digit one, else the rounded 3-digit one. */
export function bestCode(cF: number): string | null {
  const pF = cF * 1e12;
  const c3 = encodeDigits(pF, 2);
  const c4 = encodeDigits(pF, 3);
  const exact = (e: { pF: number } | null) => e != null && Math.abs(e.pF - pF) <= 1e-9 * pF;
  if (exact(c3)) return c3!.code;
  if (exact(c4)) return c4!.code;
  return c3?.code ?? c4?.code ?? encodeLetter(pF, false, false)?.code ?? null;
}

/** Switch read ↔ make keeping the same part: decode gets the code of the value, encode gets the code’s tolerance. */
function toMode(root: any, mode: Mode): void {
  root.mode = mode;
  if (mode === 'decode') {
    const code = Number.isFinite(root.c) && root.c > 0 ? bestCode(root.c) : null;
    if (code) root.code = code + (tolOf(root.tol) ? root.tol : '');
  } else {
    try {
      const d = decodeCode(root.code);
      root.tol = d.tol?.letter ?? '';
    } catch {
      /* unreadable code: keep the tolerance as it was */
    }
  }
}

const fields: FieldSpec[] = [
  {
    kind: 'section',
    title: 'Marking',
    fields: [
      {
        kind: 'select', key: 'mode', label: 'Read or make', structural: true,
        options: [{ value: 'decode', label: 'Read a printed code' }, { value: 'encode', label: 'Make the code for a value' }],
        apply: (v, _s, root) => toMode(root, v),
        help: 'Read: type the code on the part to get its capacitance. Make: type a capacitance to get the codes that mark it.',
      },
      {
        kind: 'text', key: 'code', label: 'Printed code', maxLength: 8, visible: (s) => s.mode !== 'encode',
        help: '104 = 10 × 10⁴ pF = 100 nF; 229 = 2.2 pF (9 means ×0.1, 8 means ×0.01); 4-digit 4702 = 47 nF; letter codes 4R7, 4p7, 4n7, 2u2; 47 alone = 47 pF. A tolerance letter may follow (104K).',
      },
      {
        kind: 'number', key: 'c', symbol: 'C', label: 'Capacitance', units: U_CAP, unitKey: 'cUnit', min: C_MIN, max: C_MAX, digits: 6,
        solvable: true,
        solvedWhen: (_s, root) => root.mode !== 'encode',
        onSolve: (_s, root) => toMode(root, 'decode'),
        onUnsolve: (_s, root) => toMode(root, 'encode'),
        limitNote: 'Marked capacitors run from a fraction of a picofarad (RF ceramics) to farads (supercapacitors, which carry their value in plain text). This page accepts 1 fF to 10 F.',
        help: 'Computed from the code when reading; type it to make the code.',
      },
      {
        kind: 'select', key: 'tol', label: 'Tolerance', visible: (s) => s.mode === 'encode',
        options: [{ value: '', label: 'none (no letter)' }, ...TOLS.map((t) => ({ value: t.letter, label: `${t.letter} · ${t.text}` }))],
        help: 'Letter added after the code. B, C and D are absolute (pF) tolerances for small values; F to M are percentages; Z (+80/−20 %) is for general-purpose Class III ceramics.',
      },
      {
        kind: 'text', key: 'diel', label: 'Dielectric code', maxLength: 4,
        help: 'EIA temperature characteristic, optional: Class II/III such as X7R, X5R, Y5V, Z5U (temperature range and capacitance change) or Class I such as C0G (= NP0), U2J (temperature coefficient). Leave blank to skip.',
      },
    ],
  },
  {
    kind: 'section',
    title: 'Preferred values',
    fields: [
      { kind: 'select', key: 'eseries', label: 'Compare with series', options: SERIES_NAMES.map((n) => ({ value: n, label: n })), help: 'IEC 60063 series for the nearest standard value. Ceramic and film capacitors are mostly E6, E12 or E24.' },
    ],
  },
];

const fC = (cF: number, d = 4) => si(cF, 'F', d);
const pct = (x: number) => `${x >= 0 ? '+' : '−'}${Math.abs(x).toFixed(2)} %`;

export function compute(st: CapCodeState): CalcReport {
  try {
    return run(st);
  } catch (e) {
    return errorReport(ID, e);
  }
}

function run(s: CapCodeState): CalcReport {
  const decode = s.mode !== 'encode';
  let dec: Decoded | null = null;
  let cF: number;
  if (decode) {
    dec = decodeCode(s.code);
    cF = dec.pF * 1e-12;
    if (cF > C_MAX * (1 + 1e-12))
      throw new InputError(`The code (${s.code}) gives ${fC(cF)}, more than this page accepts (10 F).`, [
        'Codes are in picofarads: a large multiplier digit or a µ letter quickly reaches very large values.',
        'Check that you have the capacitance part of the marking (not a voltage or date code). Supercapacitors carry their value in plain text, such as 10F.',
      ]);
    if (cF < C_MIN * (1 - 1e-12))
      throw new InputError(`The code (${s.code}) gives ${fC(cF)}, less than this page accepts (1 fF).`, ['No capacitor is made this small; check the position of the R or p decimal letter.']);
  } else {
    if (typeof s.c !== 'number' || !Number.isFinite(s.c)) throw new InputError('Capacitance is not a number.', ['Type a capacitance such as 100n, 4.7u or 22p.']);
    if (s.c < C_MIN || s.c > C_MAX)
      throw new InputError(`Capacitance (${fC(s.c)}) must be between 1 fF and 10 F.`, ['Marked capacitors run from a fraction of a picofarad to farads; outside that range there is no printed code.']);
    cF = s.c;
  }
  const pF = cF * 1e12;
  const tol = decode ? dec!.tol : tolOf(s.tol) ?? null;
  const tolLetter = tol?.letter ?? '';
  const c3 = encodeDigits(pF, 2);
  const c4 = encodeDigits(pF, 3);
  const lc = encodeLetter(pF);
  const rc = pF < 10 ? encodeLetter(pF, true) : null;
  const exact = (e: { pF: number } | null) => e != null && Math.abs(e.pF - pF) <= 1e-9 * pF;
  const near = nearestIn(cF, s.eseries);
  const inSeries = seriesOf(cF);
  const range = tol ? tolRange(pF, tol).map((x) => x * 1e-12) : null;
  const diel = String(s.diel ?? '').trim() ? decodeDielectric(s.diel) : null;

  const report: CalcReport = { ...emptyReport(ID) };
  const R: ResultItem[] = [];
  R.push({ key: 'c', label: 'Capacitance', symbol: 'C', value: cF, unit: 'F', display: fC(cF, 6), primary: true, solved: decode, note: decode ? dec!.reading : 'input' });
  if (!decode) {
    const code3 = c3 ? c3.code + tolLetter : null;
    R.push({ key: 'code3', label: '3-digit code', value: code3, unit: '', display: code3 ?? 'none', primary: true, tone: code3 ? 'solved' : 'warn', note: c3 ? (exact(c3) ? `means ${fC(c3.pF * 1e-12, 4)}` : `means ${fC(c3.pF * 1e-12, 4)} (${pct(((c3.pF - pF) / pF) * 100)})`) : '0.1 pF … 990 µF only' });
    R.push({ key: 'letterCode', label: 'Letter code', value: lc ? lc.code + tolLetter : null, unit: '', display: lc ? lc.code + tolLetter : 'none', primary: true, tone: lc ? 'solved' : 'warn', note: !lc ? 'impractical at this size: print the value in full' : !exact(lc) ? `rounded to 3 digits (${fC(lc.pF * 1e-12, 4)})` : 'IEC 60062' });
  }
  R.push({
    key: 'tolerance', label: 'Tolerance', value: tol ? tol.text : null, unit: '', primary: true,
    display: tol ? `${tol.letter}: ${tol.text}` : 'not marked',
    note: range ? `${fC(range[0], 4)} … ${fC(range[1], 4)}` : decode ? 'no tolerance letter in the code' : 'choose a letter to add one',
  });
  R.push({
    key: 'nearest', label: `Nearest ${s.eseries}`, value: near.near, unit: 'F', display: fC(near.near, 3), primary: decode,
    tone: inSeries.includes(s.eseries) ? 'pass' : '',
    note: inSeries.includes(s.eseries) ? `${fC(cF, 4)} is in ${s.eseries}` : `${pct(((near.near - cF) / cF) * 100)} · below ${fC(near.below, 3)}, above ${fC(near.above, 3)}`,
    group: decode ? undefined : 'Preferred value',
  });
  // the other codes for the same value
  const g = 'Codes for this value';
  if (decode) R.push({ key: 'code3', label: '3-digit code', value: c3?.code ?? null, unit: '', display: c3 ? `${c3.code}${exact(c3) ? '' : ` (${fC(c3.pF * 1e-12, 3)})`}` : 'none', group: g });
  R.push({ key: 'code4', label: '4-digit code', value: c4?.code ?? null, unit: '', display: c4 ? `${c4.code}${exact(c4) ? '' : ` (${fC(c4.pF * 1e-12, 4)})`}` : 'none', group: g });
  if (decode) R.push({ key: 'letterCode', label: 'Letter code', value: lc?.code ?? null, unit: '', display: lc?.code ?? 'none', group: g });
  if (rc) R.push({ key: 'rCode', label: 'R code (EIA, below 10 pF)', value: rc.code, unit: '', display: rc.code, group: g });
  R.push({ key: 'inUnits', label: 'In pF / nF / µF', value: pF, unit: 'pF', display: `${+pF.toPrecision(6)} pF = ${+(pF / 1e3).toPrecision(6)} nF = ${+(pF / 1e6).toPrecision(6)} µF`, group: g });
  R.push({ key: 'series', label: 'Standard series', value: inSeries.join(' '), unit: '', display: inSeries.length ? inSeries.join(', ') : 'none (E6 … E192)', group: 'Preferred value' });
  if (diel) R.push(...dielResults(diel));
  report.results = R;

  const W = report.warnings;
  if (tol?.pF != null && pF >= 10) W.push(`Tolerance letter ${tol.letter} (${tol.text}) is an absolute tolerance meant for values below 10 pF; on ${fC(cF, 3)} it would be unusually tight. Check the letter, or read it as a percentage code from the maker’s data sheet.`);
  if (tol && tol.pF == null && pF < 10) report.notes.push(`Below 10 pF makers usually give the tolerance in pF (B, C, D) rather than as a percentage.`);
  if (decode && dec!.kind === '3-digit' && /0$/.test(dec!.body)) report.notes.push(`A final 0 adds no zeros: ${dec!.body} is ${+dec!.pF.toPrecision(6)} pF, not ${dec!.body} pF.`);
  if (decode && dec!.kind === 'digits') report.notes.push('One or two digits alone are read as picofarads (common on small ceramic discs).');
  if (!decode && c3 && !exact(c3)) W.push(`${fC(cF, 6)} needs more than two significant digits: the 3-digit code ${c3.code} stands for ${fC(c3.pF * 1e-12, 4)}. Use the 4-digit code ${c4 && exact(c4) ? c4.code : c4?.code ?? ''} or the letter code ${lc?.code ?? ''}, or pick the nearest ${s.eseries} value (${fC(near.near, 3)}).`);
  if (!decode && !c3) {
    W.push(`No 3-digit code exists for ${fC(cF, 4)}: the code reaches from 0.1 pF (108) to 990 µF (997). Use the letter code${lc ? ` (${lc.code})` : ''} or print the value in full.`);
    report.status = { text: 'NO 3-DIGIT CODE', tone: 'warn' };
  }
  if (String(s.diel ?? '').trim() && !diel)
    W.push(`The dielectric code “${String(s.diel).trim()}” is not an EIA temperature characteristic code. Class II/III codes are a letter X, Y or Z, a digit 2 or 4–9 and a letter A–F, P, R–V (X7R); Class I codes are a letter, a digit and a letter G–N (C0G). Check the marking or the data sheet.`);
  if (diel?.cls === 'II') report.notes.push('Class II/III ceramics also lose capacitance with DC bias and with age; the temperature code does not cover either. Check the maker’s bias curve.');
  if (!inSeries.includes(s.eseries) && inSeries.length === 0) report.notes.push(`${fC(cF, 6)} is not in any IEC 60063 series.`);

  report.summary = decode ? `${String(s.code).trim()} = ${fC(cF, 6)}${tol ? ` ${tol.text}` : ''}${diel ? ` · ${diel.code}` : ''}` : `${fC(cF, 6)} → ${c3 ? c3.code + tolLetter : lc?.code ?? '—'}${diel ? ` · ${diel.code}` : ''}`;
  report.details = { pF, decoded: dec, code3: c3, code4: c4, letter: lc, rCode: rc, dielectric: diel, range };
  report.graphs = [ladderGraph(cF, s.eseries, range)];
  if (diel) report.graphs.push(dielGraph(diel));
  report.tables = [tolTable(pF)];
  return report;
}

function dielResults(d: Dielectric): ResultItem[] {
  const g = `Dielectric ${d.code}`;
  if (d.cls === 'I')
    return [
      { key: 'dielClass', label: 'Class', value: 'I', unit: '', display: 'Class I (temperature compensating)', group: g },
      { key: 'tc', label: 'Temperature coefficient', value: d.tc! * 1e-6, unit: '1/K', display: `${d.tc! > 0 ? '+' : d.tc! < 0 ? '−' : ''}${Math.abs(d.tc!)} ± ${d.tcTol} ppm/°C`, group: g, note: 'measured between 25 °C and 85 °C' },
    ];
  const sym = d.dPlus === d.dMinus ? `±${d.dPlus} %` : `+${d.dPlus} / −${d.dMinus} %`;
  return [
    { key: 'dielClass', label: 'Class', value: 'II/III', unit: '', display: 'Class II/III (high permittivity)', group: g },
    { key: 'tRange', label: 'Temperature range', value: `${d.tLow} ${d.tHigh}`, unit: '°C', display: `${d.tLow! > 0 ? '+' : '−'}${Math.abs(d.tLow!)} … +${d.tHigh} °C`, group: g },
    { key: 'dC', label: 'Capacitance change', value: sym, unit: '', display: `${sym} max over the range`, group: g, note: 'relative to 25 °C, no DC bias' },
  ];
}

/** The chosen E-series around the value on a log axis, the value and its tolerance limits. */
function ladderGraph(cF: number, series: string, range: number[] | null): GraphSpec {
  const base = SERIES[series];
  const N = base.length;
  const dec = Math.floor(Math.log10(cF));
  const xs: number[] = [];
  const ys: number[] = [];
  for (let k = dec - 1; k <= dec + 1; k++) base.forEach((v, i) => {
    xs.push((k - dec) * N + i);
    ys.push(Number((v * 10 ** k).toPrecision(3)));
  });
  const pos = N * Math.log10(cF / 10 ** dec);
  return {
    id: 'ladder',
    title: `${series} values around ${fC(cF, 3)}`,
    x: { label: `Step in ${series} (0 = ${fC(10 ** dec, 3)})`, unit: '', integer: true },
    y: [{ id: 'c', label: 'Capacitance', unit: 'F', log: true }],
    series: [{ label: series, x: xs, y: ys, axis: 'c', color: '#9a8f7a', width: 1.5 }],
    markers: [{ x: pos, y: cF, axis: 'c', label: fC(cF, 3), color: '#2f7d4f' }],
    hlines: range ? [
      { value: range[0], label: 'min', axis: 'c', color: '#8b1e1e', dash: [5, 4] },
      { value: range[1], label: 'max', axis: 'c', color: '#8b1e1e', dash: [5, 4] },
    ] : [],
    xRange: [Math.floor(pos) - Math.max(3, Math.round(N / 4)), Math.ceil(pos) + Math.max(3, Math.round(N / 4))],
  };
}

/** Allowed capacitance change against temperature: the Class II “box”, or the Class I TC band. */
function dielGraph(d: Dielectric): GraphSpec {
  if (d.cls === 'II') {
    const lo = d.tLow!;
    const hi = d.tHigh!;
    return {
      id: 'tempchar',
      title: `${d.code}: allowed capacitance change`,
      x: { label: 'Temperature', unit: '°C' },
      y: [{ id: 'd', label: 'Capacitance change', unit: '%', min: -Math.max(d.dMinus!, 5) * 1.3, max: Math.max(d.dPlus!, 5) * 1.3 }],
      series: [{ label: 'limit box', x: [lo, lo, hi, hi, lo], y: [-d.dMinus!, d.dPlus!, d.dPlus!, -d.dMinus!, -d.dMinus!], axis: 'd', color: '#8b1e1e', width: 1.5, dash: [5, 4] }],
      vlines: [{ value: 25, label: '25 °C reference', color: '#4f8a8b' }],
      markers: [{ x: 25, y: 0, axis: 'd', color: '#2f7d4f' }],
      xRange: [lo - 20, hi + 20],
    };
  }
  const ts = Array.from({ length: 37 }, (_, i) => -55 + i * 5);
  const f = (tc: number) => ts.map((t) => (tc * (t - 25)) / 1e4);
  return {
    id: 'tempchar',
    title: `${d.code}: capacitance change from the TC`,
    x: { label: 'Temperature', unit: '°C' },
    y: [{ id: 'd', label: 'Capacitance change', unit: '%' }],
    series: [
      { label: `${d.tc} ppm/°C`, x: ts, y: f(d.tc!), axis: 'd', color: '#1f4e5f', width: 2 },
      { label: `±${d.tcTol} ppm/°C`, x: ts, y: f(d.tc! + d.tcTol!), axis: 'd', color: '#8b1e1e', width: 1.2, dash: [5, 4] },
      { label: '', x: ts, y: f(d.tc! - d.tcTol!), axis: 'd', color: '#8b1e1e', width: 1.2, dash: [5, 4], noReadout: false },
    ],
    vlines: [{ value: 25, label: '25 °C', color: '#4f8a8b' }],
    legend: 'below',
    xRange: [-55, 125],
  };
}

function tolTable(pF: number): TableSpec {
  const rows = TOLS.map((t) => {
    const [lo, hi] = tolRange(pF, t);
    return { letter: t.letter, tol: t.text, min: lo * 1e-12, max: hi * 1e-12 };
  });
  return {
    id: 'tolerances',
    title: 'Tolerance letters',
    columns: [
      { key: 'letter', label: 'Letter', align: 'left' },
      { key: 'tol', label: 'Tolerance', align: 'left' },
      { key: 'min', label: 'Minimum', unit: 'F' },
      { key: 'max', label: 'Maximum', unit: 'F' },
    ],
    rows,
    display: rows.map((r) => ({ letter: r.letter, tol: r.tol, min: fC(r.min, 4), max: fC(r.max, 4) })),
    note: 'Limits for this capacitance. B, C and D are absolute tolerances, normally used below 10 pF.',
  };
}

function sync(s: CapCodeState): void {
  if (!SERIES_NAMES.includes(s.eseries)) s.eseries = 'E12';
}

export const def: CalcDef<CapCodeState> = {
  id: ID,
  version: '0.1.1',
  method: 'Code in pF: 2 (or 3) significant digits and a multiplier digit (0–7 zeros, 9 = ×0.1, 8 = ×0.01), IEC 60062 letter codes (4p7, 4n7, 2µ2, R for pF); tolerance letters and EIA-198 temperature characteristic codes as quoted in KEMET ordering information and MLCC application notes; IEC 60063 E-series.',
  fields,
  defaults,
  load: (raw) => {
    const d = defaults();
    if (!raw || typeof raw !== 'object') return d;
    const s = { ...d, ...(raw as object) } as CapCodeState;
    if (s.mode !== 'decode' && s.mode !== 'encode') s.mode = 'decode';
    if (typeof s.code !== 'string') s.code = d.code;
    if (typeof s.diel !== 'string') s.diel = '';
    if (typeof s.tol !== 'string' || (s.tol && !tolOf(s.tol))) s.tol = '';
    if (typeof s.c !== 'number' || !Number.isFinite(s.c)) s.c = d.c;
    if (!SERIES_NAMES.includes(s.eseries)) s.eseries = 'E12';
    return s;
  },
  sync,
  compute,
  examples: [
    { id: 'default', label: '104K X7R = 100 nF ±10 %', state: defaults() },
    { id: 'kemet-229', label: '229 = 2.2 pF C0G (KEMET ordering example)', state: { mode: 'decode', code: '229C', diel: 'C0G', c: 2.2e-12, cUnit: 'pF', eseries: 'E12' } },
    { id: 'r-code', label: '4R7 = 4.7 pF (R as the decimal point)', state: { mode: 'decode', code: '4R7D', diel: 'NP0', c: 4.7e-12, cUnit: 'pF', eseries: 'E12' } },
    { id: 'letter', label: '4n7J = 4.7 nF ±5 % (letter code)', state: { mode: 'decode', code: '4n7J', diel: '', c: 4.7e-9, cUnit: 'nF', eseries: 'E24' } },
    { id: 'make', label: 'Make the code for 4.75 nF (needs 4 digits)', state: { mode: 'encode', c: 4.75e-9, cUnit: 'nF', tol: 'F', diel: 'U2J', eseries: 'E96', code: '4751F' } },
    { id: 'y5v', label: '475Z Y5V = 4.7 µF +80/−20 %', state: { mode: 'decode', code: '475Z', diel: 'Y5V', c: 4.7e-6, cUnit: 'µF', eseries: 'E6' } },
  ],
};
