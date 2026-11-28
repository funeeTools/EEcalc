/** Supercapacitor backup — calculator definition (inputs, solve-for, report). DOM-free. */

import { brent } from '@/core/calc/solve';
import type { CalcDef, CalcReport, ErrorDetailItem, GraphSpec, ResultItem } from '@/core/calc/types';
import { InputError, errorReport, failReport } from '@/core/calc/types';
import { bracketE } from '@/core/eseries';
import type { FieldSpec } from '@/core/form/form';
import { U_OHM } from '@/core/unitsets';
import { si } from '@/core/units';
import { type Load, bank, endPoint, holdup, iLoad, secondsPerFarad } from './model';

export type ScSolve = 't' | 'cCell' | 'vMin' | 'vStart';

export interface ScState {
  solveFor: ScSolve;
  cCell: number;
  cCellUnit: string;
  esrCell: number;
  esrCellUnit: string;
  vRated: number;
  ns: number;
  np: number;
  fC: number;
  kEsr: number;
  iLeak: number;
  vStart: number;
  vMin: number;
  load: 'cp' | 'cc';
  pOut: number;
  eta: number;
  iLoad: number;
  t: number;
  tUnit: string;
  iCharge: number;
  /** the last constant-power ↔ constant-current conversion, so switching back restores the entered load exactly */
  loadPair: { p: number; eta: number; i: number } | null;
}

const ID = 'power/supercapacitor-backup';
const U_F: Record<string, number> = { F: 1, mF: 1e-3, 'µF': 1e-6 };
const U_T: Record<string, number> = { s: 1, ms: 1e-3, 'µs': 1e-6, ns: 1e-9, min: 60, h: 3600, d: 86400 };

export const defaults = (): ScState => ({
  solveFor: 't',
  cCell: 10,
  cCellUnit: 'F',
  esrCell: 0.05,
  esrCellUnit: 'mΩ',
  vRated: 2.7,
  ns: 2,
  np: 1,
  fC: 100,
  kEsr: 1,
  iLeak: 20e-6,
  vStart: 5,
  vMin: 2,
  load: 'cp',
  pOut: 2,
  eta: 90,
  iLoad: 0.5,
  t: 20,
  tUnit: 's',
  iCharge: 1,
  loadPair: null,
});

const isCp = (_s: any, r: any) => r.load === 'cp';
const WHY = {
  c: 'The cell capacitance is the rated capacitance of one supercapacitor cell, more than 0.',
  esr: 'The ESR is the cell’s DC series resistance from its datasheet; 0 Ω is allowed for an ideal estimate.',
  v: 'The voltages are the bank’s terminal voltages: the charged start voltage and the lowest voltage the load still works at.',
  t: 'The hold-up time is how long the load keeps running after the supply fails, more than 0.',
  pct: 'Efficiency and capacitance derating are shares from just above 0 up to 100 % (capacitance up to 150 % for a part above nominal).',
} as const;

const fields: FieldSpec[] = [
  {
    kind: 'section',
    title: 'Cells and bank',
    fields: [
      { kind: 'number', key: 'cCell', symbol: 'C_cell', label: 'Cell capacitance', units: U_F, unitKey: 'cCellUnit', min: 1e-9, max: 1e5, limitNote: WHY.c, solvable: true, help: 'Rated capacitance of one cell. Solve for it to get the cell needed for a hold-up target.' },
      { kind: 'number', key: 'esrCell', symbol: 'ESR', label: 'Cell ESR (DC)', units: U_OHM, unitKey: 'esrCellUnit', min: 0, max: 1e4, limitNote: WHY.esr, help: 'DC equivalent series resistance of one cell from the datasheet (IEC 62391-1 method), not the 1 kHz AC value.' },
      { kind: 'number', key: 'vRated', symbol: 'V_R', label: 'Cell rated voltage', unit: 'V', min: 0.1, max: 100, help: 'Maximum continuous voltage of one cell: 2.5–3.0 V for EDLCs.' },
      { kind: 'number', key: 'ns', symbol: 'n_s', label: 'Cells in series', min: 1, max: 1000, integer: true, help: 'Series cells add voltage: C/n_s, ESR × n_s. Series stacks need cell balancing.' },
      { kind: 'number', key: 'np', symbol: 'n_p', label: 'Strings in parallel', min: 1, max: 1000, integer: true, help: 'Parallel strings add capacitance and divide the ESR.' },
      { kind: 'number', key: 'fC', symbol: 'f_C', label: 'Capacitance kept', suffix: '%', min: 1, max: 150, limitNote: WHY.pct, help: 'Share of the rated capacitance to design with: tolerance (often −10…+30 %) and end-of-life loss from the datasheet’s life-test limits.' },
      { kind: 'number', key: 'kEsr', symbol: 'k_ESR', label: 'ESR growth', suffix: '×', min: 1, max: 10, help: 'Multiplier on the ESR for end of life or cold operation, from the datasheet (life-test and temperature curves). 1 = as new at 25 °C.' },
      { kind: 'number', key: 'iLeak', symbol: 'I_leak', label: 'Cell leakage current', unit: 'A', min: 0, max: 10, help: 'Leakage of one cell from the datasheet (usually after 72 h on charge; higher just after charging). Cells in series carry the same leakage, parallel strings add: bank leakage = n_p × I_leak.' },
    ],
  },
  {
    kind: 'section',
    title: 'Voltages',
    fields: [
      { kind: 'number', key: 'vStart', symbol: 'V_start', label: 'Charged voltage', unit: 'V', min: 1e-3, max: 1e4, limitNote: WHY.v, solvable: true, help: 'Bank voltage when the supply fails (no load current yet). Keep it at or below n_s × V_R.' },
      { kind: 'number', key: 'vMin', symbol: 'V_min', label: 'Minimum voltage', unit: 'V', min: 0, max: 1e4, limitNote: WHY.v, solvable: true, help: 'Lowest terminal voltage the load or its converter still works at (e.g. a buck-boost’s minimum input).' },
    ],
  },
  {
    kind: 'section',
    title: 'Load',
    fields: [
      {
        kind: 'select',
        key: 'load',
        label: 'Load type',
        options: [{ value: 'cp', label: 'Constant power (DC-DC converter)' }, { value: 'cc', label: 'Constant current (LDO / direct)' }],
        // carry the load over at the mean bank voltage, so a switch keeps a comparable load instead of a leftover default;
        // the pair is remembered, so switching back (A → B → A) restores the entered load exactly
        apply: (v: string, _s, r) => {
          const pair = r.loadPair;
          if (v === 'cc' && pair && pair.p === r.pOut && pair.eta === r.eta) return void (r.iLoad = pair.i);
          if (v === 'cp' && pair && pair.i === r.iLoad) return void Object.assign(r, { pOut: pair.p, eta: pair.eta });
          const vAvg = (r.vStart + r.vMin) / 2;
          if (!(vAvg > 0)) return;
          if (v === 'cp' && r.iLoad > 0) r.pOut = +((r.iLoad * vAvg * (r.eta || 100)) / 100).toPrecision(3);
          if (v === 'cc' && r.pOut > 0) r.iLoad = +(r.pOut / ((r.eta || 100) / 100) / vAvg).toPrecision(3);
          r.loadPair = { p: r.pOut, eta: r.eta, i: r.iLoad };
        },
        help: 'A switching converter draws constant power: its input current rises as the bank discharges. An LDO or a resistive-ish load draws roughly constant current.',
      },
      { kind: 'number', key: 'pOut', symbol: 'P_out', label: 'Load power', unit: 'W', min: 1e-9, max: 1e6, visible: isCp, help: 'Power the converter delivers to the load during hold-up.' },
      { kind: 'number', key: 'eta', symbol: 'η', label: 'Converter efficiency', suffix: '%', min: 1, max: 100, limitNote: WHY.pct, visible: isCp, help: 'At the hold-up load and low input voltage (it usually falls as the input drops).' },
      { kind: 'number', key: 'iLoad', symbol: 'I_load', label: 'Load current', unit: 'A', min: 1e-12, max: 1e4, visible: (_s, r) => r.load === 'cc', help: 'Current drawn from the bank (LDO: load current plus its ground current).' },
      { kind: 'number', key: 't', symbol: 't_hold', label: 'Hold-up time', units: U_T, unitKey: 'tUnit', min: 1e-9, max: 1e9, limitNote: WHY.t, solvable: true, help: 'Calculated, or the target hold-up when solving for the capacitance or a voltage.' },
      { kind: 'number', key: 'iCharge', symbol: 'I_ch', label: 'Charge current', unit: 'A', min: 0, max: 1e4, help: 'Charger’s constant current, for the recharge times. 0 hides them.' },
    ],
  },
];

const NAME: Record<string, string> = { cCell: 'Cell capacitance', esrCell: 'Cell ESR (DC)', vRated: 'Cell rated voltage', ns: 'Cells in series', np: 'Strings in parallel', fC: 'Capacitance kept', kEsr: 'ESR growth', iLeak: 'Cell leakage current', vStart: 'Charged voltage', vMin: 'Minimum voltage', pOut: 'Load power', eta: 'Converter efficiency', iLoad: 'Load current', t: 'Hold-up time', iCharge: 'Charge current' };

export const fT = (t: number) => (t < 1e-3 ? si(t, 's', 4) : t < 120 ? `${+t.toPrecision(4)} s` : t < 7200 ? `${+(t / 60).toPrecision(4)} min` : t < 2 * 86400 ? `${+(t / 3600).toPrecision(4)} h` : `${+(t / 86400).toPrecision(4)} d`);
const pct = (x: number) => `${+(x * 100).toPrecision(3)} %`;

export function compute(st: ScState): CalcReport {
  try {
    return run(st);
  } catch (e) {
    return { ...errorReport(ID, e), solveFor: st.solveFor };
  }
}

function run(st: ScState): CalcReport {
  for (const k of Object.keys(NAME) as (keyof ScState)[]) if (typeof st[k] !== 'number' || !Number.isFinite(st[k] as number)) throw new InputError(`${NAME[k as string]} is not a number.`, [`${NAME[k as string]} needs a finite number, such as 10, 2.7 or 50m.`]);
  const s: ScState = { ...st };
  const sv = s.solveFor;
  const fail = (msg: string, detail: ErrorDetailItem[]) => failReport(ID, msg, detail, { solveFor: sv });
  if (sv !== 'cCell' && !(s.cCell > 0)) throw new InputError('Cell capacitance must be more than 0.', [WHY.c]);
  if (s.esrCell < 0) throw new InputError('Cell ESR (DC) cannot be negative.', [WHY.esr]);
  if (!(s.ns >= 1) || !(s.np >= 1)) throw new InputError('The bank needs at least one cell in series and one string.', ['n_s cells in series form a string; n_p strings in parallel form the bank. Both are whole numbers of 1 or more.']);
  if (!(s.fC > 0)) throw new InputError('Capacitance kept must be more than 0.', [WHY.pct]);
  if (!(s.kEsr >= 1)) throw new InputError(`ESR growth (${s.kEsr}) must be at least 1.`, ['The ESR only grows with age and cold, so the multiplier is 1 (as new) or more.']);
  if (s.iLeak < 0) throw new InputError('Leakage current cannot be negative.', ['Leakage is the small current that discharges the cells by themselves; 0 is allowed.']);
  if (s.load === 'cp' && !(s.pOut > 0)) throw new InputError('Load power must be more than 0.', ['The hold-up time is set by how fast the load empties the bank; with no load it is limited only by leakage. Enter the load power.']);
  if (s.load === 'cp' && !(s.eta > 0 && s.eta <= 100)) throw new InputError(`Converter efficiency (${s.eta} %) must be more than 0 and at most 100 %.`, [WHY.pct]);
  if (s.load === 'cc' && !(s.iLoad > 0)) throw new InputError('Load current must be more than 0.', ['The hold-up time is set by how fast the load empties the bank. Enter the load current.']);
  if (sv !== 'vStart' && !(s.vStart > 0)) throw new InputError('Charged voltage must be more than 0.', [WHY.v]);
  if (sv !== 'vMin' && s.vMin < 0) throw new InputError('Minimum voltage cannot be negative.', [WHY.v]);
  if (sv !== 't' && !(s.t > 0)) throw new InputError('Hold-up time must be more than 0.', [WHY.t]);

  const leakBank = s.iLeak * s.np; // series cells share the leakage current, parallel strings add
  const l: Load = { kind: s.load, p: s.load === 'cp' ? s.pOut / (s.eta / 100) : 0, i: s.iLoad, leak: leakBank };
  const cOf = (cCell: number) => bank(cCell, s.esrCell, s.ns, s.np).c * (s.fC / 100);
  const r = bank(1, s.esrCell, s.ns, s.np).r * s.kEsr;
  const loadName = s.load === 'cp' ? `the load power (${si(l.p, 'W', 3)} at the converter input)` : `the load current (${si(s.iLoad, 'A', 3)})`;
  const DISCHARGE = 'After the supply fails, the bank’s voltage falls as the load takes its charge. The load stops when the voltage at the bank’s terminals, which is the cell voltage minus the drop across the ESR, reaches the minimum voltage.';
  const startCheck = (vStart: number) => {
    if (s.load === 'cp' && vStart * vStart < 4 * r * l.p)
      return fail(`The bank’s ESR (${si(r, 'Ω', 3)}) is too high to deliver ${si(l.p, 'W', 3)} at all: from ${si(vStart, 'V', 3)} it can give at most ${si((vStart * vStart) / (4 * r), 'W', 3)}.`, [
        'A source with internal resistance R delivers the most power when the load takes half its voltage: P_max = V²/(4R). A converter that asks for more cannot be fed, and its input voltage collapses.',
        { eq: `P_max = V_start² / (4·R) = ${si(vStart, 'V', 3)}² / (4 × ${si(r, 'Ω', 3)}) = ${si((vStart * vStart) / (4 * r), 'W', 3)}` },
        `To fix it, lower the ESR (cells with lower ESR, or more strings in parallel), raise the charged voltage, or reduce the load. A bank ESR below ${si((vStart * vStart) / (16 * l.p), 'Ω', 3)} keeps the start drop under a quarter of the voltage.`,
      ]);
    const end = endPoint(s.vMin, l, r);
    if (!(vStart > end.vcEnd))
      return fail(`The charged voltage (${si(vStart, 'V', 3)}) is not above the voltage at which the load stops (${si(end.vcEnd, 'V', 3)}, the minimum voltage plus the ESR drop).`, [
        DISCHARGE,
        { eq: s.load === 'cc' ? `v_end = V_min + I·R = ${si(s.vMin, 'V', 3)} + ${si(s.iLoad, 'A', 3)} × ${si(r, 'Ω', 3)} = ${si(end.vcEnd, 'V', 3)}` : `v_end = V_min + P·R/V_min = ${si(end.vcEnd, 'V', 3)}` },
        `So the load drops out at once. To fix it, charge the bank higher (above ${si(end.vcEnd, 'V', 3)}), lower the minimum voltage, or lower the ESR.`,
      ]);
    return null;
  };

  // ── solve
  if (sv === 'cCell') {
    const bad = startCheck(s.vStart);
    if (bad) return bad;
    const spf = secondsPerFarad(s.vStart, endPoint(s.vMin, l, r).vcEnd, l, r);
    s.cCell = s.t / (spf * cOf(1));
  } else if (sv === 'vMin') {
    const bad = s.load === 'cp' && s.vStart * s.vStart < 4 * r * l.p ? startCheck(s.vStart) : null;
    if (bad) return bad;
    const c = cOf(s.cCell);
    const T = (vMin: number) => c * secondsPerFarad(s.vStart, endPoint(vMin, l, r).vcEnd, l, r);
    if (s.load === 'cc' && s.vStart <= s.iLoad * r)
      return fail(`The ESR drop at the load current (${si(s.iLoad * r, 'V', 3)}) is not below the charged voltage (${si(s.vStart, 'V', 3)}), so the load stops at once.`, [
        DISCHARGE,
        { eq: `I × R = ${si(s.iLoad, 'A', 3)} × ${si(r, 'Ω', 3)} = ${si(s.iLoad * r, 'V', 3)} ≥ V_start = ${si(s.vStart, 'V', 3)}` },
        `Even with the minimum voltage at 0 V the terminals fall to zero the moment the load starts. To fix it, lower the bank ESR below ${si(s.vStart / s.iLoad, 'Ω', 3)} (cells with lower ESR, more strings in parallel), raise the charged voltage or reduce the load current.`,
      ]);
    const vLow = s.load === 'cp' ? Math.sqrt(l.p * r) : 0;
    const tMax = T(vLow);
    if (s.t > tMax * (1 + 1e-12))
      return fail(`Even down to ${s.load === 'cp' && r > 0 ? `the point where the converter collapses (${si(vLow, 'V', 3)})` : '0 V'}, the bank holds up only ${fT(tMax)}, less than the target (${fT(s.t)}).`, [
        DISCHARGE,
        `The longest hold-up this bank can give ${loadName} is ${fT(tMax)}, with the load working right down to ${s.load === 'cp' && r > 0 ? 'the maximum-power point, where the terminal voltage is half the cell voltage' : 'the ESR drop'}.`,
        tMax > 0 ? `To fix it, use more capacitance (about ${+((s.t / tMax) * 1.05).toPrecision(2)} × as much), a higher charged voltage, or a smaller load.` : 'Here the ESR drop at the load current alone takes the whole charged voltage, so the load stops at once. To fix it, lower the ESR, raise the charged voltage or reduce the load.',
      ]);
    // T falls from tMax (at vLow) to 0 where v_end reaches V_start
    let vTop = s.vStart;
    if (s.load === 'cc') vTop = s.vStart - s.iLoad * r;
    else if (r > 0) vTop = (s.vStart + Math.sqrt(s.vStart * s.vStart - 4 * l.p * r)) / 2; // V_min + PR/V_min = V_start, upper root
    s.vMin = s.t >= tMax ? vLow : brent((v) => T(v) - s.t, vLow, vTop, 1e-13 * Math.max(1, vTop));
  } else if (sv === 'vStart') {
    const end = endPoint(s.vMin, l, r);
    const c = cOf(s.cCell);
    const T = (v: number) => c * secondsPerFarad(v, end.vcEnd, l, r);
    let hi = Math.max(end.vcEnd * 2, 1e-3);
    while (T(hi) < s.t && hi < 1e4) hi *= 2;
    if (T(Math.min(hi, 1e4)) < s.t)
      return fail(`No charged voltage up to 10 kV holds the load up for the target (${fT(s.t)}).`, [DISCHARGE, 'Even at 10 kV this bank empties sooner: the capacitance is far too small for the target. Check the units of the capacitance and the hold-up time, or solve for the capacitance instead.']);
    hi = Math.min(hi, 1e4);
    s.vStart = brent((v) => T(v) - s.t, end.vcEnd, hi, 1e-13 * hi);
  } else {
    const bad = startCheck(s.vStart);
    if (bad) return bad;
  }
  if (sv !== 'cCell' && sv !== 't') {
    const bad = startCheck(s.vStart);
    if (bad) return bad;
  }
  const c = cOf(s.cCell);
  const h = holdup(c, r, s.vStart, s.vMin, l);
  if (sv === 't') s.t = h.t;

  // ── checks
  const warnings: string[] = [];
  const notes: string[] = [];
  const vCell = s.vStart / s.ns;
  if (vCell > s.vRated * (1 + 1e-9)) warnings.push(`Over-voltage: ${si(vCell, 'V', 3)} per cell is above the rated ${si(s.vRated, 'V', 3)}. Lower the charged voltage or add a cell in series (${Math.ceil(s.vStart / s.vRated)} cells for ${si(s.vStart, 'V', 3)}).`);
  if (s.ns > 1) notes.push(`Series stack of ${s.ns}: cells with different leakage drift apart and one can exceed its rating. Balance them: resistors across each cell (bleeding several times the leakage) or an active balancing IC.`);
  if (h.collapse) warnings.push(`The ESR limits the end: the converter collapses at the maximum-power point (terminal ${si(h.vtEnd, 'V', 3)}, cells ${si(h.vcEnd, 'V', 3)}) before the minimum voltage. Lower the ESR or the load to use the charge below that.`);
  if (h.eEsr > 0.2 * h.eCap) warnings.push(`${pct(h.eEsr / h.eCap)} of the released energy is lost in the ESR: use lower-ESR cells or more strings in parallel.`);
  const iMean = h.t > 0 ? (h.eCap / h.t) / ((s.vStart + h.vcEnd) / 2) : 0;
  if (leakBank > 0.1 * iMean) notes.push(`Leakage (${si(leakBank, 'A', 3)} for the bank) is ${pct(leakBank / iMean)} of the average discharge current: it matters at this load. Datasheet leakage is after 72 h on charge; it is higher just after charging.`);
  if (s.vMin < 0.3 * s.vStart && s.load === 'cp') notes.push('Below about a third of the start voltage little energy is left (it goes as V²), and converter efficiency usually falls there.');
  if (h.t > 86400) notes.push('Hold-up over a day: leakage and self-discharge dominate; check the datasheet’s self-discharge curve.');
  if (s.kEsr === 1 && s.fC === 100) notes.push('New cells at 25 °C: design with the end-of-life capacitance and ESR (Capacitance kept, ESR growth) for a guaranteed hold-up.');

  // ── results
  const res: ResultItem[] = [];
  const tItem: ResultItem = { key: 't', label: sv === 't' ? 'Hold-up time' : 'Hold-up time (target)', symbol: 't_hold', value: h.t, unit: 's', display: fT(h.t), primary: true, solved: sv === 't' };
  const solvedItem: Record<string, ResultItem> = {
    cCell: { key: 'cCell', label: 'Cell capacitance needed', symbol: 'C_cell', value: s.cCell, unit: 'F', display: si(s.cCell, 'F', 4), primary: true, solved: true, note: `bank ${si(c, 'F', 3)}` },
    vMin: { key: 'vMin', label: 'Lowest voltage reached', symbol: 'V_min', value: s.vMin, unit: 'V', display: si(s.vMin, 'V', 4), primary: true, solved: true, note: 'the load must work down to this' },
    vStart: { key: 'vStart', label: 'Charged voltage needed', symbol: 'V_start', value: s.vStart, unit: 'V', display: si(s.vStart, 'V', 4), primary: true, solved: true, tone: vCell > s.vRated * (1 + 1e-9) ? 'fail' : undefined, note: `${si(vCell, 'V', 3)} per cell` },
  };
  if (sv !== 't') res.push(solvedItem[sv]);
  res.push(tItem);
  res.push({ key: 'eUsable', label: 'Energy released', symbol: 'ΔE', value: h.eCap, unit: 'J', display: si(h.eCap, 'J', 4), primary: true, note: `½C(V_start² − v_end²), ${pct(h.eCap / (0.5 * c * s.vStart * s.vStart))} of stored` });
  res.push({ key: 'vt0', label: 'Voltage at the first instant', symbol: 'V_t0', value: h.vt0, unit: 'V', display: si(h.vt0, 'V', 4), primary: true, note: `ESR step ${si(h.i0 * r, 'V', 3)} at ${si(h.i0, 'A', 3)}` });
  if (sv !== 'cCell') res.push({ key: 'cCell', label: 'Cell capacitance', symbol: 'C_cell', value: s.cCell, unit: 'F', display: si(s.cCell, 'F', 4), group: 'Bank' });
  else {
    const up = bracketE('E6', s.cCell)[1];
    const tUp = h.t * (up / s.cCell);
    res.push({ key: 'cStd', label: 'Next E6 value', value: up, unit: 'F', display: `${si(up, 'F', 3)} → ${fT(tUp)}`, group: 'Bank' });
  }
  res.push({ key: 'cBank', label: 'Bank capacitance', symbol: 'C', value: c, unit: 'F', display: si(c, 'F', 4), group: 'Bank', note: s.fC !== 100 ? `${s.fC} % of nominal` : undefined });
  res.push({ key: 'rBank', label: 'Bank ESR', symbol: 'R', value: r, unit: 'Ω', display: si(r, 'Ω', 4), group: 'Bank' });
  res.push({ key: 'vRatedBank', label: 'Bank rated voltage', value: s.ns * s.vRated, unit: 'V', display: si(s.ns * s.vRated, 'V', 4), group: 'Bank', tone: vCell > s.vRated * (1 + 1e-9) ? 'fail' : undefined });
  res.push({ key: 'eStored', label: 'Energy stored at start', value: 0.5 * c * s.vStart * s.vStart, unit: 'J', display: si(0.5 * c * s.vStart * s.vStart, 'J', 4), group: 'Bank' });
  if (sv !== 'vStart') res.push({ key: 'vStart', label: 'Charged voltage', value: s.vStart, unit: 'V', display: si(s.vStart, 'V', 4), group: 'Discharge', note: `${si(vCell, 'V', 3)} per cell` });
  if (sv !== 'vMin') res.push({ key: 'vMin', label: 'Minimum voltage', value: s.vMin, unit: 'V', display: si(s.vMin, 'V', 4), group: 'Discharge' });
  res.push({ key: 'vcEnd', label: 'Cell voltage at the end', symbol: 'v_end', value: h.vcEnd, unit: 'V', display: si(h.vcEnd, 'V', 4), group: 'Discharge', note: h.collapse ? 'collapse at the maximum-power point' : 'V_min plus the ESR drop' });
  res.push({ key: 'i0', label: 'Current at the start', value: h.i0, unit: 'A', display: si(h.i0, 'A', 4), group: 'Discharge' });
  // constant power with no ESR down to 0 V: the current grows without bound at the very end
  res.push({ key: 'i1', label: 'Current at the end', value: Number.isFinite(h.i1) ? h.i1 : null, unit: 'A', display: Number.isFinite(h.i1) ? si(h.i1, 'A', 4) : 'unbounded (constant power down to 0 V)', group: 'Discharge' });
  res.push({ key: 'eTerm', label: 'Energy to the load terminals', value: h.eTerm, unit: 'J', display: si(h.eTerm, 'J', 4), group: 'Energy', note: s.load === 'cp' ? `${si(h.eTerm * (s.eta / 100), 'J', 3)} after the converter` : undefined });
  res.push({ key: 'eEsr', label: 'Lost in the ESR', value: h.eEsr, unit: 'J', display: si(h.eEsr, 'J', 3), group: 'Energy' });
  res.push({ key: 'eLeak', label: 'Lost to leakage', value: h.eLeak, unit: 'J', display: si(h.eLeak, 'J', 3), group: 'Energy' });
  if (s.iCharge > leakBank) {
    const tRe = (c * (s.vStart - h.vcEnd)) / (s.iCharge - leakBank);
    const t0 = (c * s.vStart) / (s.iCharge - leakBank);
    res.push({ key: 'tRecharge', label: 'Recharge after hold-up', value: tRe, unit: 's', display: fT(tRe), group: 'Charging', note: `at ${si(s.iCharge, 'A', 3)}` });
    res.push({ key: 'tCharge0', label: 'First charge from 0 V', value: t0, unit: 's', display: fT(t0), group: 'Charging', note: `charger peak power ${si(s.iCharge * (s.vStart + s.iCharge * r), 'W', 3)}` });
  } else if (s.iCharge > 0) warnings.push(`The charge current (${si(s.iCharge, 'A', 3)}) does not exceed the bank leakage (${si(leakBank, 'A', 3)}): the bank never charges.`);

  const report: CalcReport = {
    calc: ID,
    ok: true,
    solveFor: sv,
    results: res,
    graphs: [],
    tables: [],
    warnings,
    notes,
    summary: `${s.ns}s${s.np}p × ${si(s.cCell, 'F', 3)} (${si(c, 'F', 3)}, ${si(r, 'Ω', 3)}) · ${si(s.vStart, 'V', 3)} → ${si(s.vMin, 'V', 3)} · ${s.load === 'cp' ? `${si(s.pOut, 'W', 3)} at η ${s.eta} %` : si(s.iLoad, 'A', 3)}`,
  };

  // ── graphs: discharge curve (parametrised by the cell voltage) and hold-up vs capacitance
  const n = 120;
  const ts: number[] = [];
  const vc: number[] = [];
  const vt: number[] = [];
  for (let j = 0; j <= n; j++) {
    const v = s.vStart - ((s.vStart - h.vcEnd) * j) / n;
    ts.push(c * secondsPerFarad(s.vStart, v, l, r));
    vc.push(v);
    vt.push(r > 0 ? v - iLoad(v, l, r) * r : v);
  }
  const g1: GraphSpec = {
    id: 'discharge',
    title: 'Bank voltage during hold-up',
    x: { label: 'Time after the supply fails', unit: 's' },
    y: [{ id: 'v', label: 'Voltage', unit: 'V', includeZero: true }],
    series: [
      { label: 'Terminal voltage', x: ts, y: vt, axis: 'v', width: 2.2 },
      { label: 'Cell voltage (inside the ESR)', x: ts, y: vc, axis: 'v', color: '#9a8f7a', width: 1.2, dash: [5, 4] },
    ],
    hlines: [{ value: s.vMin, label: `V_min ${si(s.vMin, 'V', 3)}`, axis: 'v', color: '#8b1e1e', dash: [5, 4] }, ...(vCell > s.vRated ? [{ value: s.ns * s.vRated, label: 'rated', axis: 'v', color: '#8b1e1e', dash: [2, 3] }] : [])],
    vlines: [{ value: h.t, label: `t ${fT(h.t)}`, color: sv === 't' ? undefined : '#2f7d4f' }],
    markers: [{ x: h.t, y: h.vtEnd, axis: 'v', label: si(h.vtEnd, 'V', 3) }],
    legend: 'below',
  };
  const cs = Array.from({ length: 81 }, (_, j) => s.cCell * Math.pow(100, j / 80 - 0.5));
  const spf = h.t / c;
  const g2: GraphSpec = {
    id: 'tVsC',
    title: 'Hold-up time vs cell capacitance',
    x: { label: 'Cell capacitance', unit: 'F', log: true },
    y: [{ id: 't', label: 'Hold-up time', unit: 's', log: true }],
    series: [{ label: `${s.ns}s${s.np}p, ${si(s.vStart, 'V', 3)} → ${si(s.vMin, 'V', 3)}`, x: cs, y: cs.map((x) => cOf(x) * spf), axis: 't', width: 2.2 }],
    vlines: [{ value: s.cCell, label: si(s.cCell, 'F', 3) }],
    markers: [{ x: s.cCell, y: h.t, axis: 't', label: fT(h.t) }],
  };
  report.graphs = [g1, g2];
  report.details = { ...h, c, r, cCell: s.cCell, vStart: s.vStart, vMin: s.vMin, pIn: l.p };
  return report;
}

export const def: CalcDef<ScState> = {
  id: ID,
  version: '0.1.0',
  method:
    'Hold-up t = C ∫ dv / (i(v) + I_leak) from the end voltage to the charged voltage, with the ESR drop: constant power i = 2P/(v + √(v² − 4RP)) (P = P_out/η), constant current i = I; the load stops when v − iR = V_min (or at the maximum-power point v = 2√(PR)). 48-point Gauss–Legendre quadrature; R = 0 reduces to t = C(V₁² − V₂²)/2P (Maxwell/Eaton sizing notes). Bank n_s × n_p: C = n_p·C/n_s, ESR = n_s·ESR/n_p (IEC 62391-1 definitions). Capacitance is solved in closed form (t ∝ C), voltages by Brent root finding.',
  fields,
  defaults,
  solve: {
    default: 't',
    analysis: 't',
    options: [
      { key: 't', label: 'Hold-up time of this bank (analysis)' },
      { key: 'cCell', label: 'Cell capacitance for a hold-up target' },
      { key: 'vMin', label: 'How low the voltage falls in the target time' },
      { key: 'vStart', label: 'Charged voltage for a hold-up target' },
    ],
  },
  compute,
  controls: { loadPair: (raw) => (raw && typeof raw === 'object' ? raw : null) },
  // a solved hold-up time is shown in a readable unit (s, min, h, d have no common SI prefix for the core to move between)
  sync: (s) => {
    if (s.solveFor !== 't' || !(s.t > 0) || !U_T[s.tUnit]) return;
    const m = s.t / U_T[s.tUnit];
    if (m >= 0.1 && m < 1e4) return;
    s.tUnit = s.t < 1e-6 ? 'ns' : s.t < 1e-3 ? 'µs' : s.t < 1 ? 'ms' : s.t < 120 ? 's' : s.t < 7200 ? 'min' : s.t < 2 * 86400 ? 'h' : 'd';
  },
  examples: [
    { id: 'default', label: '2 × 10 F in series at 5 V, 2 W via buck-boost to 2 V: hold-up', state: defaults() },
    {
      id: 'lastgasp',
      label: 'Last-gasp flash write: 3.3 V LDO, 500 mA for 10 s → cell capacitance',
      state: { ...defaults(), solveFor: 'cCell', cCell: 5, esrCell: 0.08, vRated: 2.7, ns: 2, np: 1, fC: 80, kEsr: 2, iLeak: 10e-6, vStart: 5, vMin: 3.6, load: 'cc', iLoad: 0.5, t: 10, tUnit: 's' },
    },
    {
      id: 'rtc',
      label: 'RTC backup: 1 F coin-type, 3.3 V → 1.8 V at 5 µA',
      state: { ...defaults(), solveFor: 't', cCell: 1, esrCell: 30, vRated: 3.6, ns: 1, np: 1, fC: 100, kEsr: 1, iLeak: 2e-6, vStart: 3.3, vMin: 1.8, load: 'cc', iLoad: 5e-6, pOut: 10e-6, eta: 80, tUnit: 'd', iCharge: 0 },
    },
    {
      id: 'ridethrough',
      label: '24 V ride-through, 10 × 100 F, 60 W for 30 s: charged voltage',
      state: { ...defaults(), solveFor: 'vStart', cCell: 100, esrCell: 0.015, vRated: 2.7, ns: 10, np: 1, fC: 80, kEsr: 1.5, iLeak: 0.2e-3, vStart: 25, vMin: 12, load: 'cp', pOut: 60, eta: 92, t: 30, tUnit: 's', iCharge: 5 },
    },
    // Below the collapse point every V_min gives the same hold-up, so solving V_min from here returns √(PR) = 2.31 V,
    // not the 1 V entered: the harness "roundtrip" flag from this example is legitimate.
    {
      id: 'esr-limit',
      label: 'High-ESR cells at 20 W: the converter collapses before V_min',
      state: { ...defaults(), solveFor: 't', cCell: 1, esrCell: 0.2, vRated: 2.7, ns: 2, np: 1, fC: 100, kEsr: 1, iLeak: 10e-6, vStart: 5.4, vMin: 1, load: 'cp', pOut: 12, eta: 90 },
    },
  ],
};
