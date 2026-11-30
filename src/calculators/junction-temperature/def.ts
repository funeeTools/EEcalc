/** Junction temperature from θJA, θJC + θCS + θSA or a measured Ψ — calculator definition, DOM-free. */

import type { CalcDef, CalcReport, ErrorDetailItem, GraphSpec, ResultItem } from '@/core/calc/types';
import { InputError, errorReport, failReport } from '@/core/calc/types';
import type { FieldSpec } from '@/core/form/form';
import { si } from '@/core/units';
import { type JtInputs, type JtMethod, junction, pathTheta, sinkNodes, sinkStack, thetaSAfor } from './model';

export const ID = 'thermal/junction-temperature';

export type JtSolve = 'tj' | 'p' | 'ta' | 'tt' | 'tb' | 'thetaSA';

export interface JtState {
  solveFor: JtSolve;
  method: JtMethod;
  p: number;
  ta: number;
  tt: number;
  tb: number;
  tj: number;
  tjMax: number;
  pkg: string;
  thetaJA: number;
  thetaJC: number;
  psiJT: number;
  psiJB: number;
  thetaCS: number;
  thetaSA: number;
  board: boolean;
}

interface Pkg {
  thetaJA: number;
  /** θJC used for a heatsink: RθJC(bot) (the tab or pad) where the data sheet gives it, else RθJC(top) */
  thetaJC: number;
  psiJT: number;
  psiJB: number;
  tjMax: number;
}

/**
 * Thermal Information tables of TI data sheets (values typed from the PDFs, 2026-11-30):
 * LM317 SLVS044Z (Apr 2025) §6.4 legacy chip (KCS, KTT) and §6.5 new chip (DCY); LM358 SLOS068AB (Oct 2024) §5.4;
 * TLV755P SBVS320D (Sep 2024) §5.4, JEDEC board and TI EVM rows (the EVM row has no RθJC; the package value is
 * kept). T_J,max is the top of the recommended operating range (LM358: the absolute maximum, its table has no
 * recommended T_J).
 */
export const PACKAGES: Record<string, Pkg | null> = {
  Custom: null,
  'LM317 · SOT-223 (DCY, new chip)': { thetaJA: 59.6, thetaJC: 39.3, psiJT: 1.8, psiJB: 8.3, tjMax: 125 },
  'LM317 · TO-220 (KCS, legacy chip)': { thetaJA: 23.5, thetaJC: 0.1, psiJT: 3.0, psiJB: 7.8, tjMax: 125 },
  'LM317 · TO-263 (KTT, legacy chip)': { thetaJA: 38.0, thetaJC: 1.1, psiJT: 6.9, psiJB: 17.9, tjMax: 125 },
  'LM358 · SOIC-8 (D)': { thetaJA: 124.7, thetaJC: 66.9, psiJT: 19.2, psiJB: 67.2, tjMax: 150 },
  'TLV755P · SOT-23-5, JEDEC board': { thetaJA: 231.1, thetaJC: 118.4, psiJT: 28.4, psiJB: 63.8, tjMax: 125 },
  'TLV755P · SOT-23-5, TI EVM': { thetaJA: 100.8, thetaJC: 118.4, psiJT: 23.3, psiJB: 67.8, tjMax: 125 },
};

const RENAMED: Record<string, string> = { 'LM317 · SOT-223 (DCY)': 'LM317 · SOT-223 (DCY, new chip)', 'LM317 · TO-220 (KCS)': 'LM317 · TO-220 (KCS, legacy chip)', 'LM317 · TO-263 (KTT)': 'LM317 · TO-263 (KTT, legacy chip)' };

export const METHODS: { value: JtMethod; label: string }[] = [
  { value: 'ja', label: 'θJA, no heatsink' },
  { value: 'sink', label: 'Heatsink θJC + θCS + θSA' },
  { value: 'psiJT', label: 'ΨJT from measured top' },
  { value: 'psiJB', label: 'ΨJB from measured board' },
];

const SOLVES: Record<JtMethod, JtSolve[]> = { ja: ['tj', 'p', 'ta'], sink: ['tj', 'p', 'ta', 'thetaSA'], psiJT: ['tj', 'tt'], psiJB: ['tj', 'tb'] };

export const defaults = (): JtState => ({
  solveFor: 'tj',
  method: 'ja',
  p: 1,
  ta: 50,
  tt: 70,
  tb: 75,
  tj: 125,
  tjMax: 125,
  pkg: 'LM317 · SOT-223 (DCY, new chip)',
  thetaJA: 59.6,
  thetaJC: 39.3,
  psiJT: 1.8,
  psiJB: 8.3,
  thetaCS: 0.5,
  thetaSA: 10,
  board: false,
});

const is = (...m: JtMethod[]) => (_s: unknown, root: any) => m.includes(root.method);
const ABS0 = -273.15;
const ABS0_NOTE = 'Nothing is colder than absolute zero (−273.15 °C).';

const fields: FieldSpec[] = [
  {
    kind: 'section',
    title: 'Method',
    fields: [
      {
        kind: 'select',
        key: 'method',
        label: 'Junction from',
        options: METHODS,
        apply: (v: JtMethod, s) => {
          if (!SOLVES[v].includes(s.solveFor)) s.solveFor = 'tj';
        },
        help: 'θJA: the data-sheet junction-to-ambient value (JEDEC test board). Heatsink: junction-to-case, interface and heatsink in series, optionally with the board in parallel. ΨJT / ΨJB: back-calculate the junction from a measured package-top or board temperature.',
      },
    ],
  },
  {
    kind: 'section',
    title: 'Operating point',
    fields: [
      { kind: 'number', key: 'p', symbol: 'P_D', label: 'Power dissipated', unit: 'W', solvable: true, visible: is('ja', 'sink'), min: 0, max: 1e5, limitNote: 'Power here is the heat the device turns out; a negative value would mean the device cools itself.', help: 'Average power turned into heat in the device. For Ψ methods it is the total power, not just the part crossing the measured surface.' },
      { kind: 'number', key: 'p', symbol: 'P_D', label: 'Power dissipated', unit: 'W', visible: is('psiJT', 'psiJB'), min: 0, max: 1e5, limitNote: 'Power here is the heat the device turns out; a negative value would mean the device cools itself.', help: 'Total power dissipated in the device while the surface temperature was measured. Ψ is defined with the whole power, whatever share of it crosses the measured surface.' },
      { kind: 'number', key: 'ta', symbol: 'T_A', label: 'Ambient temperature', suffix: '°C', solvable: true, visible: is('ja', 'sink'), min: ABS0, max: 500, limitNote: ABS0_NOTE, help: 'Still air around the board (θJA) or entering the heatsink (heatsink method), inside the enclosure.' },
      { kind: 'number', key: 'tt', symbol: 'T_T', label: 'Measured top temp.', suffix: '°C', solvable: true, visible: is('psiJT'), min: ABS0, max: 1000, limitNote: ABS0_NOTE, help: 'Temperature at the centre of the package top, with a fine (36 AWG or thinner) thermocouple glued on or an IR camera, in the running circuit (JESD51-2A). An IR gun’s spot is too large for small packages.' },
      { kind: 'number', key: 'tb', symbol: 'T_B', label: 'Measured board temp.', suffix: '°C', solvable: true, visible: is('psiJB'), min: ABS0, max: 1000, limitNote: ABS0_NOTE, help: 'PCB surface temperature about 1 mm from the package edge, centred on it, in the running circuit (JESD51-6; TI data sheets).' },
      // max covers every analysed answer (1e5 W × 1e4 °C/W above a 1000 °C reference), so a switch never trips the range guard
      { kind: 'number', key: 'tj', symbol: 'T_J', label: 'Junction temperature', suffix: '°C', solvable: true, min: ABS0, max: 2e9, limitNote: ABS0_NOTE, help: 'Calculated in analysis. When solving for something else, the junction temperature to design to, usually 10–25 °C below the rating.' },
      { kind: 'number', key: 'tjMax', symbol: 'T_J,max', label: 'Max junction rating', suffix: '°C', min: ABS0, max: 1000, limitNote: ABS0_NOTE, help: 'From the data sheet: the top of the recommended operating range (not the thermal-shutdown point). Drives the verdict and the derating curve.' },
    ],
  },
  {
    kind: 'section',
    title: 'Package',
    fields: [
      {
        kind: 'select',
        key: 'pkg',
        label: 'Data-sheet preset',
        options: Object.keys(PACKAGES),
        apply: (v: string, s) => {
          const p = PACKAGES[v];
          if (p) Object.assign(s, p, { board: false });
        },
        help: 'Thermal Information tables of TI data sheets (LM317 SLVS044Z, LM358 SLOS068AB, TLV755P SBVS320D). The two TLV755P rows show the same package on the JEDEC board and on TI’s evaluation board: θJA differs by more than 2×.',
      },
      { kind: 'number', key: 'thetaJA', symbol: 'θ_JA', label: 'Junction–ambient', suffix: '°C/W', visible: (_s, r: any) => r.method === 'ja' || (r.method === 'sink' && r.board), min: 1e-3, max: 1e4, limitNote: 'A 0 °C/W path would hold the junction at ambient whatever the power; real packages on real boards are at least a few °C/W.', help: 'Data-sheet RθJA, measured on a JEDEC test board (JESD51-7 high-K 2s2p, or JESD51-3 low-K) in still air. It describes that board, not yours: use it to compare packages, or a value measured on your own board.' },
      { kind: 'number', key: 'thetaJC', symbol: 'θ_JC', label: 'Junction–case', suffix: '°C/W', visible: is('sink'), min: 0, max: 1e4, limitNote: 'A thermal resistance can only slow the heat, so it is 0 °C/W or more.', help: 'Data-sheet RθJC of the surface the heatsink touches: RθJC(bot) for a tab or exposed pad (TO-220, D²PAK), RθJC(top) for a heatsink glued to the top of a plastic package.' },
      { kind: 'number', key: 'psiJT', symbol: 'Ψ_JT', label: 'Junction–top (Ψ)', suffix: '°C/W', visible: is('psiJT'), min: 0, max: 1e4, limitNote: 'Ψ is the junction-to-surface difference per watt of total power, so it is 0 °C/W or more.', help: 'Data-sheet ψJT: (T_J − T_T)/P on the JEDEC board. Not a thermal resistance, so do not add it to anything (SPRA953 §3).' },
      { kind: 'number', key: 'psiJB', symbol: 'Ψ_JB', label: 'Junction–board (Ψ)', suffix: '°C/W', visible: is('psiJB'), min: 0, max: 1e4, limitNote: 'Ψ is the junction-to-surface difference per watt of total power, so it is 0 °C/W or more.', help: 'Data-sheet ψJB: (T_J − T_B)/P on the JEDEC board. Close to RθJB because most of the heat leaves through the board.' },
    ],
  },
  {
    kind: 'section',
    title: 'Heatsink',
    visible: is('sink'),
    fields: [
      { kind: 'number', key: 'thetaCS', symbol: 'θ_CS', label: 'Case–sink interface', suffix: '°C/W', min: 0, max: 1e4, limitNote: 'A thermal resistance can only slow the heat, so it is 0 °C/W or more.', help: 'Grease, pad or insulator between case and heatsink (heatsink calculator has measured presets). Soldered: about 0.' },
      { kind: 'number', key: 'thetaSA', symbol: 'θ_SA', label: 'Heatsink–ambient', suffix: '°C/W', solvable: true, min: 1e-3, max: 1e5, limitNote: 'A 0 °C/W heatsink would be infinitely large; liquid cold plates reach about 0.01 °C/W.', help: 'From the heatsink data sheet at your airflow.' },
      { kind: 'toggle', key: 'board', label: 'Board path in parallel', on: 'Yes', off: 'No', help: 'Also let heat leave through the leads and board, as a θJA path in parallel with the heatsink stack (TI SPRA953 eq. 6). Off: all heat goes through the heatsink (eq. 5, conservative).' },
    ],
  },
];

const LABEL: Record<string, string> = { p: 'Power dissipated', ta: 'Ambient temperature', tt: 'Measured top temp.', tb: 'Measured board temp.', tj: 'Junction temperature', tjMax: 'Max junction rating', thetaJA: 'Junction–ambient', thetaJC: 'Junction–case', psiJT: 'Junction–top (Ψ)', psiJB: 'Junction–board (Ψ)', thetaCS: 'Case–sink interface', thetaSA: 'Heatsink–ambient' };
const REF_NAME: Record<JtMethod, string> = { ja: 'ambient temperature', sink: 'ambient temperature', psiJT: 'measured top temperature', psiJB: 'measured board temperature' };
const EQ: Record<JtMethod, (b: boolean) => string> = {
  ja: () => 'T_J = T_A + P × θ_JA',
  sink: (b) => (b ? 'T_J = T_A + P × (θ_JA ∥ (θ_JC + θ_CS + θ_SA))' : 'T_J = T_A + P × (θ_JC + θ_CS + θ_SA)'),
  psiJT: () => 'T_J = T_T + P × Ψ_JT',
  psiJB: () => 'T_J = T_B + P × Ψ_JB',
};

const degC = (t: number, d = 1) => `${t.toFixed(d)} °C`.replace('-', '−');
const cw = (x: number) => `${+x.toPrecision(3)} °C/W`;
const fW = (p: number) => si(p, 'W', 3);

const toInputs = (s: JtState): JtInputs => ({ method: s.method, p: s.p, ta: s.ta, tt: s.tt, tb: s.tb, thetaJA: s.thetaJA, thetaJC: s.thetaJC, thetaCS: s.thetaCS, thetaSA: s.thetaSA, psiJT: s.psiJT, psiJB: s.psiJB, board: s.board });
const refKey = (m: JtMethod): 'ta' | 'tt' | 'tb' => (m === 'psiJT' ? 'tt' : m === 'psiJB' ? 'tb' : 'ta');

export function compute(st: JtState): CalcReport {
  try {
    return run(st);
  } catch (e) {
    return { ...errorReport(ID, e), solveFor: st.solveFor };
  }
}

function run(st: JtState): CalcReport {
  const s: JtState = { ...st };
  if (!METHODS.some((m) => m.value === s.method)) throw new InputError('Choose how the junction temperature is found.', ['The method picks the data-sheet metric: θJA, the heatsink stack, or ΨJT / ΨJB with a measured temperature.']);
  for (const k of ['p', 'ta', 'tt', 'tb', 'tj', 'tjMax', 'thetaJA', 'thetaJC', 'psiJT', 'psiJB', 'thetaCS', 'thetaSA'] as const)
    if (typeof s[k] !== 'number' || !Number.isFinite(s[k])) throw new InputError(`${LABEL[k]} is not a number.`, [`${LABEL[k]} needs a finite number, such as 1, 50 or 59.6.`]);
  if (!SOLVES[s.method].includes(s.solveFor)) s.solveFor = 'tj';
  const m = s.method;
  const rk = refKey(m);
  const eq = { eq: EQ[m](s.board) };
  const fail = (msg: string, detail: ErrorDetailItem[]) => failReport(ID, msg, detail, { solveFor: s.solveFor });
  if (s.solveFor !== 'p' && s.p < 0) throw new InputError('Power dissipated cannot be negative.', ['The power is the heat the device turns out, 0 W or more.']);
  for (const k of ['thetaJC', 'thetaCS', 'psiJT', 'psiJB'] as const) if (s[k] < 0) throw new InputError(`${LABEL[k]} cannot be negative.`, ['A thermal resistance or Ψ is 0 °C/W or more. Take it from the data sheet.']);
  if ((m === 'ja' || (m === 'sink' && s.board)) && !(s.thetaJA > 0)) throw new InputError('Junction–ambient must be more than 0.', ['A 0 °C/W path would hold the junction at ambient whatever the power. Take θJA from the data sheet.']);
  if (m === 'sink' && s.solveFor !== 'thetaSA' && !(s.thetaSA > 0)) throw new InputError('Heatsink–ambient must be more than 0.', ['A 0 °C/W heatsink would be infinitely large. Take θSA from the heatsink data sheet.']);

  const report: CalcReport = { calc: ID, ok: true, solveFor: s.solveFor, results: [], graphs: [], tables: [], warnings: [], notes: [] };
  const target = s.tj;
  let noSink = false;
  let almost = 0;

  // ── solve: every form is T_J = T_ref + P·θ_path, inverted in closed form (exact, so a solved value round-trips)
  switch (s.solveFor) {
    case 'p': {
      if (!(target > s.ta))
        return fail(`The junction temperature target (${degC(target)}) must be above the ambient temperature (${degC(s.ta)}).`, [
          'Heat only flows from hot to cold, so a junction that dissipates power is always warmer than the air that cools it:',
          eq,
          `To fix it, raise the junction target above ${degC(s.ta)} (the rating minus a margin) or lower the ambient temperature.`,
        ]);
      s.p = (target - s.ta) / pathTheta(toInputs(s));
      break;
    }
    case 'ta':
    case 'tt':
    case 'tb': {
      const rise = s.p * pathTheta(toInputs(s));
      const t = target - rise;
      if (t < ABS0)
        return fail(`No ${REF_NAME[m]} can hold the junction at ${degC(target)}: the power heats it ${degC(rise)} above that temperature.`, [
          'The junction is always warmer than the reference point by power × thermal resistance:',
          eq,
          `Here that rise (${degC(rise)}) is bigger than the gap between the target and absolute zero, so the answer would be colder than −273.15 °C.`,
          `To fix it, lower the power or the thermal resistance, or raise the junction target above ${degC(rise + ABS0)}.`,
        ]);
      s[rk] = t;
      break;
    }
    case 'thetaSA': {
      if (!(s.p > 0)) throw new InputError('Power dissipated must be more than 0 to size a heatsink.', ['With no heat to remove, any heatsink, or none, keeps the junction at ambient.']);
      if (!(target > s.ta))
        return fail(`The junction temperature target (${degC(target)}) must be above the ambient temperature (${degC(s.ta)}).`, [
          'A heatsink only slows the rise above ambient; it cannot cool the junction below the air around it:',
          eq,
          `To fix it, raise the junction target above ${degC(s.ta)} or lower the ambient temperature. Cooling below ambient needs a Peltier module or a chiller.`,
        ]);
      const th = thetaSAfor(toInputs(s), target);
      if (th === Infinity || th > 1e5) {
        // > 1e5 °C/W (the field maximum): the board alone almost meets the target; report it, do not trip the range guard
        noSink = true;
        almost = th !== Infinity ? th : 0;
        break;
      }
      if (!(th >= 1e-3)) {
        const floor = s.ta + s.p * pathTheta(toInputs({ ...s, thetaSA: 0 }));
        return fail(`Even a perfect heatsink cannot hold the junction at ${degC(target)}: the case and interface alone bring it to ${degC(floor)}.`, [
          'All the heat that goes through the heatsink first crosses the package (θJC) and the interface (θCS), and each adds power × resistance:',
          eq,
          `With θSA = 0 the junction still reaches ${degC(floor)} at ${fW(s.p)}.`,
          'To fix it, lower the power, raise the junction target, use a better interface (grease instead of an insulator, or solder) or a device with a lower junction–case resistance.',
        ]);
      }
      s.thetaSA = th;
      break;
    }
  }

  const i = toInputs(s);
  const iEff = noSink ? { ...i, method: 'ja' as JtMethod } : i;
  const theta = pathTheta(iEff);
  const tj = junction(iEff);
  const analysis = s.solveFor === 'tj';
  if (analysis) s.tj = tj;
  const ref = i.method === 'psiJT' ? s.tt : i.method === 'psiJB' ? s.tb : s.ta;
  const margin = s.tjMax - tj;
  const over = tj > s.tjMax + 1e-9;
  const thetaMethod = m === 'ja' || m === 'sink';
  const pMax = thetaMethod ? Math.max(0, (s.tjMax - s.ta) / theta) : NaN;
  const taMax = s.tjMax - s.p * theta;
  const refMax = s.tjMax - s.p * theta;

  // ── results
  const R: ResultItem[] = [];
  const item = (key: string, label: string, value: number | null, unit: string, display: string, extra: Partial<ResultItem> = {}): ResultItem => ({ key, label, value, unit, display, ...extra });
  const forT = `for T_J = ${degC(target, 0)}`;
  if (s.solveFor === 'p') R.push(item('p', 'Maximum power', s.p, 'W', si(s.p, 'W', 4), { symbol: 'P_D', solved: true, primary: true, note: forT }));
  if (s.solveFor === 'ta') R.push(item('ta', 'Maximum ambient', s.ta, '°C', degC(s.ta), { symbol: 'T_A', solved: true, primary: true, note: forT }));
  if (s.solveFor === 'tt') R.push(item('tt', 'Max top temperature', s.tt, '°C', degC(s.tt), { symbol: 'T_T', solved: true, primary: true, note: `reading that means T_J = ${degC(target, 0)}` }));
  if (s.solveFor === 'tb') R.push(item('tb', 'Max board temperature', s.tb, '°C', degC(s.tb), { symbol: 'T_B', solved: true, primary: true, note: `reading that means T_J = ${degC(target, 0)}` }));
  if (s.solveFor === 'thetaSA')
    R.push(noSink ? item('thetaSA', 'Required heatsink θSA', null, '°C/W', 'none needed', { symbol: 'θ_SA', solved: true, primary: true, note: 'the board alone is enough' }) : item('thetaSA', 'Required heatsink θSA', s.thetaSA, '°C/W', cw(s.thetaSA), { symbol: 'θ_SA', solved: true, primary: true, note: `at or below this ${forT}` }));
  R.push(
    item('tj', 'Junction temperature', tj, '°C', degC(tj), { symbol: 'T_J', solved: analysis, primary: true, tone: over ? 'fail' : analysis && margin < 10 ? 'warn' : '', note: analysis ? `${degC(tj - ref)} above the ${REF_NAME[m].replace(' temperature', '')}` : 'target' }),
    item('margin', 'Margin to T_J,max', margin, '°C', degC(margin), { symbol: 'ΔT', primary: true, tone: over ? 'fail' : margin < 10 ? 'warn' : 'pass', note: `rating ${degC(s.tjMax, 0)}` }),
  );
  if (thetaMethod) R.push(item('pMax', 'Max power at T_J,max', pMax, 'W', pMax > 0 ? fW(pMax) : '0 W', { symbol: 'P_max', primary: s.solveFor !== 'p', note: `at T_A = ${degC(s.ta, 0)}` }));
  else R.push(item(m === 'psiJT' ? 'ttMax' : 'tbMax', m === 'psiJT' ? 'Top-temp. limit' : 'Board-temp. limit', refMax, '°C', degC(refMax), { symbol: m === 'psiJT' ? 'T_T,max' : 'T_B,max', primary: true, note: `reading at which T_J = ${degC(s.tjMax, 0)}` }));

  const gP = 'Thermal path';
  R.push(item('thetaPath', m === 'psiJT' || m === 'psiJB' ? 'Ψ used' : 'Junction–ambient total', theta, '°C/W', cw(theta), { group: gP, note: noSink ? 'board only, no heatsink' : m === 'sink' && s.board ? 'θJA ∥ (θJC + θCS + θSA)' : undefined }));
  R.push(item('rise', `Rise above ${REF_NAME[m].replace(' temperature', '')}`, tj - ref, '°C', degC(tj - ref), { group: gP }));
  if (m === 'sink' && !noSink) {
    const n = sinkNodes(i);
    R.push(
      item('tc', 'Case temperature', n.tc, '°C', degC(n.tc), { symbol: 'T_C', group: gP }),
      item('ts', 'Heatsink temperature', n.ts, '°C', degC(n.ts), { symbol: 'T_S', group: gP }),
      item('stack', 'Heatsink stack', sinkStack(i), '°C/W', cw(sinkStack(i)), { group: gP, note: 'θJC + θCS + θSA' }),
    );
    if (s.board) R.push(item('shareSink', 'Heat through heatsink', s.p > 0 ? (n.pSink / s.p) * 100 : 0, '%', `${s.p > 0 ? ((n.pSink / s.p) * 100).toFixed(1) : '—'} % (${fW(n.pSink)})`, { group: gP }), item('shareBoard', 'Heat through board', s.p > 0 ? (n.pBoard / s.p) * 100 : 0, '%', `${s.p > 0 ? ((n.pBoard / s.p) * 100).toFixed(1) : '—'} % (${fW(n.pBoard)})`, { group: gP }));
  }
  if (thetaMethod) {
    const gL = `Limits at T_J,max = ${degC(s.tjMax, 0)}`;
    R.push(item('taMax', 'Max ambient', taMax, '°C', degC(taMax), { group: gL, note: `at ${fW(s.p)}` }));
    if (m === 'sink') {
      const thMax = s.p > 0 ? thetaSAfor(i, s.tjMax) : Infinity;
      R.push(item('thetaSAmax', 'Max heatsink θSA', Number.isFinite(thMax) ? thMax : null, '°C/W', thMax === Infinity ? 'any (board alone is enough)' : thMax > 0 ? cw(thMax) : 'none works', { group: gL, tone: thMax <= 0 ? 'fail' : '' }));
    }
  }
  report.results = R;

  // ── verdict, warnings, notes
  const W = report.warnings;
  if (over) {
    report.status = { text: 'TOO HOT', tone: 'fail' };
    W.push(thetaMethod && s.ta >= s.tjMax ? `The ambient temperature (${degC(s.ta)}) is at or above the ${degC(s.tjMax, 0)} junction rating: the device cannot run here at any power. Lower the ambient (cooler enclosure, airflow) or choose a part rated hotter.` : thetaMethod ? `T_J = ${degC(tj)} is above the ${degC(s.tjMax, 0)} rating. Keep the power below ${fW(pMax)} at this ambient, or lower the thermal resistance (more copper, a heatsink, airflow).` : `T_J = ${degC(tj)} is above the ${degC(s.tjMax, 0)} rating: the measured surface must stay below ${degC(refMax)} at this power. Reduce the power or improve the cooling.`);
  } else if (analysis) report.status = margin < 10 ? { text: 'MARGINAL', tone: 'warn' } : { text: 'PASS', tone: 'pass' };
  if (analysis && !over && margin < 10) W.push(`Only ${degC(margin)} below the rating. Data-sheet θ values and real boards easily differ by that much; aim for 10–25 °C.`);
  if (!analysis && target > s.tjMax) W.push(`The junction target (${degC(target)}) is above the ${degC(s.tjMax, 0)} rating.`);
  if (noSink) {
    report.status = { text: 'NO HEATSINK NEEDED', tone: 'pass' };
    W.push(almost > 0 ? `Almost no heatsink is needed: through the board path alone (θJA ${cw(s.thetaJA)}) the junction reaches ${degC(tj)}, a hair above the ${degC(target)} target; any heatsink better than ${cw(almost)} meets it.` : `No heatsink is needed: through the board path alone (θJA ${cw(s.thetaJA)}) the junction reaches ${degC(tj)}, below the ${degC(target)} target.`);
  }
  if (s.solveFor === 'thetaSA' && !noSink && s.thetaSA < 0.3) W.push(`θSA = ${cw(s.thetaSA)} is beyond natural-convection extrusions: it needs forced air, a large extrusion, a heat pipe or liquid cooling.`);
  if (m === 'sink' && s.board && s.pkg !== 'Custom')
    W.push(`The board path uses the data-sheet θJA (${cw(s.thetaJA)}), measured on a JEDEC board without a heatsink. Part of that path is the package’s own surface and tab, which the heatsink now covers, so the parallel path is counted twice and T_J comes out too low${s.thetaJC < 0.1 * s.thetaJA ? ' (badly so for a tab package with a small θJC)' : ''}. Enter a θJA for your board without the heatsink, or turn the board path off for a conservative answer.`);
  if (m === 'sink' && s.board && !noSink) {
    const n = sinkNodes(i);
    if (n.pBoard > n.pSink) W.push('More heat leaves through the board than through the heatsink, so the answer depends on θJA. Use a θJA measured or simulated for your board, not the JEDEC value, or turn the board path off for a conservative answer.');
  }
  if (m === 'ja') report.notes.push('θJA is measured on a JEDEC test board (JESD51-7 high-K or JESD51-3 low-K) in still air; “almost 70%–95%” of the power leaves through that board in that test (TI SPRA953D §1; §2.2 gives 60–95 % for typical plastic packages). Your board can be much better or worse, so treat the answer as an estimate and confirm with ΨJT and a measured top temperature.');
  if (m === 'sink') report.notes.push(s.board ? 'Board path in parallel: TI SPRA953 eq. 6, an approximation that uses the board-specific θJA.' : 'All the heat goes through the heatsink (TI SPRA953 eq. 5): conservative, most accurate when θJC is small next to θJA (a tab or pad on a heatsink).');
  if (m === 'psiJT' || m === 'psiJB') {
    report.notes.push(`${m === 'psiJT' ? 'ΨJT' : 'ΨJB'} is not a thermal resistance: it divides the junction-to-surface difference by the whole power, although most of the heat takes another path (JESD51-2A, TI SPRA953 §3 and §5). It holds best on a board and airflow like the JEDEC test.`);
    if (m === 'psiJT') report.notes.push('Do not use θJC with a measured top temperature: it assumes all the heat leaves through the top and overestimates the junction. With a heatsink on the top use the heatsink method instead (SPRA953 §3.2).');
  }
  report.summary = `${fW(s.p)} · ${METHODS.find((x) => x.value === m)!.label}${noSink ? ' · no heatsink needed' : ''} · ${REF_NAME[m].replace(' temperature', '')} ${degC(ref, 0)}`;
  report.details = { theta, tj, ref, pMax: thetaMethod ? pMax : null, refMax, noSink, ...(m === 'sink' && !noSink ? sinkNodes(i) : {}) };
  report.graphs = graphs(s, noSink ? { ...i, method: 'ja' } : i, tj, target);
  return report;
}

const lin = (a: number, b: number, n: number) => Array.from({ length: n }, (_, k) => a + ((b - a) * k) / (n - 1));

function graphs(s: JtState, i: JtInputs, tj: number, target: number): GraphSpec[] {
  const theta = pathTheta(i);
  const limit = { value: s.tjMax, label: `Tj,max ${s.tjMax.toFixed(0)} °C`, axis: 't', color: '#8b1e1e', dash: [6, 4] };
  const solving = s.solveFor !== 'tj';
  if (i.method === 'psiJT' || i.method === 'psiJB') {
    const sym = i.method === 'psiJT' ? 'Tt' : 'Tb';
    const ref = i.method === 'psiJT' ? s.tt : s.tb;
    const top = Math.max(s.tjMax, tj) + 10;
    const xs = lin(Math.min(ref, s.tjMax - s.p * theta) - 30, top, 81);
    return [
      {
        id: 'tj-vs-surface',
        title: `Tj vs measured ${i.method === 'psiJT' ? 'top' : 'board'} temperature`,
        x: { label: `Measured ${i.method === 'psiJT' ? 'package-top' : 'board'} temperature ${sym}`, unit: '°C' },
        y: [{ id: 't', label: 'Junction temperature', unit: '°C' }],
        series: [
          { label: `Tj at ${si(s.p, 'W', 3)}`, x: xs, y: xs.map((x) => x + s.p * theta), axis: 't', width: 2.2 },
          { label: 'Tj = surface (no power)', x: xs, y: xs, axis: 't', color: '#9a8f7a', width: 1.2, dash: [4, 3] },
        ],
        hlines: [limit, ...(solving && Math.abs(target - s.tjMax) > 1e-9 ? [{ value: target, label: `target ${target.toFixed(0)} °C`, axis: 't', color: '#c47b17', dash: [3, 3] }] : [])],
        vlines: [{ value: s.tjMax - s.p * theta, label: `${sym},max ${(s.tjMax - s.p * theta).toFixed(1)} °C`, color: '#8b1e1e', dash: [3, 3] }],
        markers: [{ x: ref, y: tj, axis: 't', label: `${tj.toFixed(1)} °C` }],
      },
    ];
  }
  // derating: P_max(T_A) = (Tj,max − T_A)/θ, straight down to 0 W at T_A = Tj,max
  const x0 = Math.min(-40, s.ta - 10);
  const x1 = Math.max(s.tjMax, x0 + 20) + 5;
  const tas = lin(x0, x1, 121);
  const pm = (tl: number) => tas.map((t) => Math.max(0, (tl - t) / theta));
  const derating: GraphSpec = {
    id: 'derating',
    title: 'Derating: max power vs ambient',
    x: { label: 'Ambient temperature', unit: '°C' },
    y: [{ id: 'p', label: 'Max power', unit: 'W', includeZero: true }],
    series: [
      { label: `Pmax at Tj,max ${s.tjMax.toFixed(0)} °C`, x: tas, y: pm(s.tjMax), axis: 'p', width: 2.2 },
      ...(solving && Math.abs(target - s.tjMax) > 1e-9 ? [{ label: `at target ${target.toFixed(0)} °C`, x: tas, y: pm(target), axis: 'p', color: '#c47b17', width: 1.4, dash: [5, 3] }] : []),
    ],
    vlines: [{ value: s.ta, label: `Ta ${s.ta.toFixed(0)} °C` }],
    markers: [{ x: s.ta, y: s.p, axis: 'p', label: si(s.p, 'W', 3) }],
    subtitle: `slope −1/θ = −${si(1 / theta, 'W', 3)}/°C · θ = ${cw(theta)}`,
  };
  const pMax = (s.tjMax - s.ta) / theta;
  const pTop = Math.max(s.p * 1.5, pMax > 0 ? pMax * 1.25 : 0) || 1;
  const ps = lin(0, pTop, 101);
  const tVsP: GraphSpec = {
    id: 'tj-vs-power',
    title: 'Tj vs power',
    x: { label: 'Power dissipated', unit: 'W' },
    y: [{ id: 't', label: 'Junction temperature', unit: '°C' }],
    series: [{ label: 'Tj', x: ps, y: ps.map((p) => s.ta + p * theta), axis: 't', width: 2.2 }],
    hlines: [limit, ...(solving && Math.abs(target - s.tjMax) > 1e-9 ? [{ value: target, label: `target ${target.toFixed(0)} °C`, axis: 't', color: '#c47b17', dash: [3, 3] }] : [])],
    vlines: pMax > 0 && pMax < pTop ? [{ value: pMax, label: `Pmax ${si(pMax, 'W', 3)}`, color: '#8b1e1e', dash: [3, 3] }] : [],
    markers: [{ x: s.p, y: tj, axis: 't', label: `${tj.toFixed(1)} °C` }],
  };
  return [derating, tVsP];
}

export const def: CalcDef<JtState> = {
  id: ID,
  version: '0.1.1',
  method:
    'T_J = T_A + P·θJA (JEDEC JESD51-2A board), T_J = T_A + P·(θJC + θCS + θSA) or with θJA in parallel (TI SPRA953D eqs. 1, 5, 6), and T_J = T_T + P·ΨJT or T_B + P·ΨJB from a measured surface temperature (JESD51-2A / -6; SPRA953D eqs. 8, 9). Each solve is the exact inverse of the same equation. Package presets from TI data sheets (LM317 SLVS044Z, LM358 SLOS068AB, TLV755P SBVS320D).',
  fields,
  defaults,
  solve: {
    default: 'tj',
    analysis: 'tj',
    options: [
      { key: 'tj', label: 'Junction temperature (analysis)' },
      { key: 'p', label: 'Maximum power for a target T_J' },
      { key: 'ta', label: 'Maximum ambient for a target T_J' },
      { key: 'thetaSA', label: 'Required heatsink θSA (heatsink method)' },
      { key: 'tt', label: 'Top-temperature limit (ΨJT method)' },
      { key: 'tb', label: 'Board-temperature limit (ΨJB method)' },
    ],
  },
  compute,
  load: (raw) => {
    const d = defaults();
    if (!raw || typeof raw !== 'object') return d;
    const m = { ...d, ...(raw as object) } as JtState;
    if (!METHODS.some((x) => x.value === m.method)) m.method = d.method;
    if (!SOLVES[m.method].includes(m.solveFor)) m.solveFor = 'tj';
    m.pkg = RENAMED[m.pkg] ?? m.pkg; // 0.1.0 labels did not name the die
    if (!(m.pkg in PACKAGES)) m.pkg = 'Custom';
    m.board = !!m.board;
    return m;
  },
  sync: (s) => {
    const p = PACKAGES[s.pkg];
    if (p && (Object.keys(p) as (keyof Pkg)[]).some((k) => Math.abs(p[k] - s[k]) > 1e-9)) s.pkg = 'Custom';
  },
  examples: [
    { id: 'default', label: 'LM317 in SOT-223 dissipating 1 W at 50 °C (θJA)', state: defaults() },
    {
      id: 'to220-sink',
      label: 'LM317 TO-220 on a 10 °C/W heatsink with greased mica, 5 W at 40 °C',
      state: { ...defaults(), method: 'sink', solveFor: 'tj', pkg: 'LM317 · TO-220 (KCS, legacy chip)', thetaJA: 23.5, thetaJC: 0.1, psiJT: 3.0, psiJB: 7.8, tjMax: 125, p: 5, ta: 40, thetaCS: 1.6, thetaSA: 10, board: false },
    },
    {
      id: 'd2pak-thetasa',
      label: 'Required θSA: TO-263 at 4 W, 60 °C, T_J 110 °C',
      state: { ...defaults(), method: 'sink', solveFor: 'thetaSA', pkg: 'LM317 · TO-263 (KTT, legacy chip)', thetaJA: 38.0, thetaJC: 1.1, psiJT: 6.9, psiJB: 17.9, tjMax: 125, p: 4, ta: 60, tj: 110, thetaCS: 0.5, thetaSA: 10, board: false },
    },
    {
      id: 'psi-jt',
      label: 'ΨJT: SOT-23-5 LDO on TI’s EVM, 0.4 W, thermocouple reads 85 °C',
      state: { ...defaults(), method: 'psiJT', solveFor: 'tj', pkg: 'TLV755P · SOT-23-5, TI EVM', thetaJA: 100.8, thetaJC: 118.4, psiJT: 23.3, psiJB: 67.8, tjMax: 125, p: 0.4, tt: 85, tb: 90 },
    },
    {
      id: 'max-power-jedec',
      label: 'Max power: SOT-23-5 on the JEDEC board at 85 °C ambient',
      state: { ...defaults(), method: 'ja', solveFor: 'p', pkg: 'TLV755P · SOT-23-5, JEDEC board', thetaJA: 231.1, thetaJC: 118.4, psiJT: 28.4, psiJB: 63.8, tjMax: 125, tj: 125, p: 0.1, ta: 85 },
    },
    {
      id: 'opamp-too-hot',
      label: 'LM358 in SOIC-8 at 0.6 W and 85 °C: too hot',
      state: { ...defaults(), method: 'ja', solveFor: 'tj', pkg: 'LM358 · SOIC-8 (D)', thetaJA: 124.7, thetaJC: 66.9, psiJT: 19.2, psiJB: 67.2, tjMax: 150, p: 0.6, ta: 85 },
    },
  ],
};
