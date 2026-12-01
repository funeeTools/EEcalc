/** Amplifier clipping and headroom — calculator definition (inputs, solve-for, report). DOM-free. */

import type { CalcDef, CalcReport, GraphSpec, ResultItem } from '@/core/calc/types';
import { InputError, emptyReport, errorReport, failReport } from '@/core/calc/types';
import type { FieldSpec } from '@/core/form/form';
import { si } from '@/core/units';
import { U_OHM, withDefault } from '@/core/unitsets';
import { type Supply, type Topology, clipPoint, clippedSine, dropCount, headroomDb, rails } from './model';

export const ID = 'audio/amplifier-clipping';

// option keys are the state keys of the solvable fields (the ◎ button sets solveFor = field key)
type Solve = 'headroom' | 'rail' | 'vin' | 'gainDb';

export interface ClipState {
  solveFor: Solve;
  supply: Supply;
  topology: Topology;
  /** Loaded supply rail: ±V for split rails, V_CC for a single supply, V */
  rail: number;
  /** Output-stage dropout at peak current, V */
  vdrop: number;
  /** Load, Ω */
  rl: number;
  /** Output current limit, A (null = none) */
  ilim: number | null;
  /** Voltage gain, dB */
  gainDb: number;
  /** Input level (rms), V */
  vin: number;
  /** Programme crest factor (peak/rms), dB */
  cf: number;
  /** Headroom of the programme peaks below the clip level, dB */
  headroom: number;
}

const SINE_CF = 20 * Math.log10(Math.SQRT2);

/** ±35 V rails, 4 V dropout, 8 Ω, 27 dB gain, 0.25 V rms of music with 12 dB crest factor. */
export const defaults = (): ClipState => ({
  solveFor: 'headroom',
  supply: 'split',
  topology: 'se',
  rail: 35,
  vdrop: 4,
  rl: 8,
  ilim: null,
  gainDb: 27,
  vin: 0.25,
  cf: 12,
  headroom: headroomDb(31, 10 ** (27 / 20) * 0.25 * 10 ** (12 / 20)),
});

const RAIL_MIN = 0.1;
const RAIL_MAX = 1000;
const fields: FieldSpec[] = [
  {
    kind: 'section',
    title: 'Output stage',
    fields: [
      {
        kind: 'select', key: 'supply', label: 'Supply', options: [{ value: 'split', label: 'Split rails (±V)' }, { value: 'single', label: 'Single supply (+V)' }],
        // keep the total supply voltage (±35 V ↔ 70 V): the clip level stays the same, so the switch never leaves a
        // rail smaller than the dropout (§5a: no red error after a setting switch)
        apply: (v: string, _s, r) => {
          if (!(r.rail > 0)) return;
          r.rail = v === 'single' ? Math.min(RAIL_MAX, 2 * r.rail) : r.rail / 2;
        },
        help: 'A single-supply single-ended stage idles at V_CC/2 and drives the speaker through a coupling capacitor, so it swings only ±V_CC/2. Switching keeps the total supply voltage (±35 V ↔ 70 V).',
      },
      { kind: 'select', key: 'topology', label: 'Topology', options: [{ value: 'se', label: 'Single-ended' }, { value: 'btl', label: 'Bridge-tied load (BTL)' }], help: 'A bridge drives both speaker terminals in antiphase: twice the swing and four times the power from the same rails, but each half carries the full load current and the dropout counts twice.' },
      { kind: 'number', key: 'rail', symbol: 'V_S', label: 'Supply rail', unit: 'V', solvable: true, min: RAIL_MIN, max: RAIL_MAX, help: 'Rail voltage under load: ±V for split rails, V_CC for a single supply. Unregulated supplies sag at full power, so use the loaded value.' },
      { kind: 'number', key: 'vdrop', symbol: 'V_od', label: 'Dropout', unit: 'V', min: 0, max: 50, help: 'How far the output stays from the rail at peak current (data-sheet output swing or dropout): about 2–5 V for bipolar and MOSFET class-AB stages, a few tenths of a volt for class-D bridges.' },
      { kind: 'number', key: 'rl', symbol: 'R_L', label: 'Load', units: withDefault(U_OHM, 'Ω'), unitKey: 'rlUnit', min: 0.5, max: 1e4, limitNote: 'Speakers are rated from 2 Ω upwards; below 0.5 Ω the load is close to a short circuit and the amplifier only current-limits.', help: 'Nominal speaker impedance, treated as a resistor.' },
      { kind: 'number', key: 'ilim', symbol: 'I_lim', label: 'Current limit', unit: 'A', optional: true, zeroHint: 'none', min: 1e-3, max: 1000, help: 'Optional: the peak output current at which the protection limits (data sheet). It caps the load voltage at I_lim·R_L, which matters for low-impedance loads.' },
    ],
  },
  {
    kind: 'section',
    title: 'Signal',
    fields: [
      { kind: 'number', key: 'gainDb', symbol: 'A_v', label: 'Voltage gain', suffix: 'dB', solvable: true, min: -40, max: 100, help: 'Input to speaker terminals (both halves together for BTL). Power amplifiers are usually 26–32 dB.' },
      { kind: 'number', key: 'vin', symbol: 'V_in', label: 'Input level', unit: 'V', solvable: true, min: 1e-7, max: 1000, help: 'rms input level of the signal. +4 dBu = 1.23 V (professional line), −10 dBV = 0.316 V (consumer line).' },
      { kind: 'number', key: 'cf', symbol: 'CF', label: 'Crest factor', suffix: 'dB', min: 0, max: 40, limitNote: 'The crest factor is the ratio of a signal’s peak to its rms value; a peak is never below the rms, so it is 0 dB or more.', help: 'Peak-to-rms ratio of the signal: sine 3.01 dB, pink noise about 12 dB, compressed pop 8–12 dB, dynamic music 15–20 dB.' },
      { kind: 'number', key: 'headroom', symbol: 'H', label: 'Headroom', suffix: 'dB', solvable: true, min: -100, max: 200, help: 'How far the signal peaks stay below the clip level. Negative: the peaks clip by that many dB.' },
    ],
  },
];

const fV = (v: number, d = 4) => si(v, 'V', d);
const fW = (p: number, d = 3) => si(p, 'W', d);
const fA = (i: number) => si(i, 'A', 3);
const fR = (r: number) => si(r, 'Ω', 3);
const fDb = (x: number, d = 2, u = 'dB') => `${x < 0 ? '−' : ''}${Math.abs(x).toFixed(d)} ${u}`;
const V_DBU = Math.sqrt(0.6);

function finite(name: string, v: unknown): number {
  if (typeof v !== 'number' || !Number.isFinite(v)) throw new InputError(`${name} is not a number.`, [`${name} needs a finite number, such as 35, 8 or 0.25.`]);
  return v;
}
const notNegative = (name: string, why: string) => new InputError(`${name} cannot be negative.`, [why]);
const HOW = 'The output can swing from rail to rail less the dropout of the output devices; a signal whose peaks go further is flattened (clipped). The headroom compares the signal’s peak with that clip level:';
const HOW_EQ = { eq: 'H = 20·log₁₀(V_clip / (A_v × V_in × CF))' };
const TOPO: Record<Topology, string> = { se: 'single-ended', btl: 'bridge (BTL)' };

export function compute(st: ClipState): CalcReport {
  try {
    return run(st);
  } catch (e) {
    return { ...errorReport(ID, e), solveFor: st.solveFor };
  }
}

function run(st: ClipState): CalcReport {
  const s: ClipState = { ...st };
  if (!['headroom', 'rail', 'vin', 'gainDb'].includes(s.solveFor)) throw new InputError(`Unknown solve-for choice "${String(s.solveFor)}".`, ['Click ◎ beside the headroom, the supply rail, the input level or the gain to choose what to solve for.']);
  const topo: Topology = s.topology === 'btl' ? 'btl' : 'se';
  const sup: Supply = s.supply === 'single' ? 'single' : 'split';
  const r = finite('Load', s.rl);
  if (!(r > 0)) throw new InputError('Load must be more than 0.', ['The load is the speaker’s nominal impedance, usually 4 or 8 Ω. A 0 Ω load is a short circuit: the amplifier would only current-limit.']);
  const vdrop = finite('Dropout', s.vdrop);
  if (vdrop < 0) throw notNegative('Dropout', 'The dropout is how far the output’s peak stays below the rail, so it is 0 V or more: about 2–5 V for a class-AB stage, a few tenths of a volt for a class-D bridge.');
  const cfDb = finite('Crest factor', s.cf);
  if (cfDb < 0) throw notNegative('Crest factor', 'The crest factor is the ratio of a signal’s peak to its rms value, and a peak is never below the rms, so it is 0 dB or more: 3.01 dB for a sine, 12 dB for pink noise.');
  const ilim = s.ilim == null ? null : finite('Current limit', s.ilim);
  if (ilim != null && !(ilim > 0)) throw new InputError('Current limit must be more than 0.', ['The current limit is the peak output current at which the amplifier’s protection steps in. With 0 A no current reaches the speaker. Leave the box blank if there is no limit to consider.']);
  const cf = 10 ** (cfDb / 20);
  const railIn = () => {
    const v = finite('Supply rail', s.rail);
    if (!(v > 0)) throw new InputError('Supply rail must be more than 0.', ['The rail is the supply voltage the output stage swings from. With 0 V there is no output at all.']);
    return v;
  };
  const vinIn = () => {
    const v = finite('Input level', s.vin);
    if (!(v > 0)) throw new InputError('Input level must be more than 0.', ['With no input there is no output and nothing to clip. Enter the rms input level, for example 0.25 V.']);
    return v;
  };
  const gainIn = () => 10 ** (finite('Voltage gain', s.gainDb) / 20);
  const hIn = () => finite('Headroom', s.headroom);
  const clipOf = (rail: number) => clipPoint(rail, vdrop, r, topo, sup, ilim);
  const swingFail = (rail: number) => {
    const half = sup === 'single' && topo === 'se';
    return failReport(ID, `The dropout (${fV(vdrop, 3)}) uses up the whole ${half ? 'half supply' : 'rail'} (${fV(half ? rail / 2 : rail, 3)}): the output cannot swing at all.`, [
      'The output devices need a few volts between the rail and the output to conduct the peak current, so the output can only swing to the rail minus the dropout.',
      { eq: `V_clip = ${topo === 'btl' ? (sup === 'split' ? '2V_S − 2V_od' : 'V_CC − 2V_od') : sup === 'split' ? 'V_S − V_od' : 'V_CC/2 − V_od'} ≤ 0` },
      `Raise the rail above ${fV(rails(0, vdrop, topo, sup).rail, 3)}, or use an output stage with less dropout.`,
    ], { solveFor: s.solveFor });
  };

  let rail: number;
  let a: number;
  let vin: number;
  let H: number;
  if (s.solveFor === 'rail') {
    // The smallest rail that gives the headroom. When a current limit sets the clip level, any higher rail gives the
    // same headroom, so a round trip from such a state returns this minimum, not the rail typed (harness roundtrip
    // flag on the current-limit example: legitimate).
    a = gainIn();
    vin = vinIn();
    H = hIn();
    const need = a * vin * cf * 10 ** (H / 20);
    if (ilim != null && need > ilim * r * (1 + 1e-12)) {
      return failReport(ID, `The current limit (${fA(ilim)}) caps the output at ${fV(ilim * r, 3)} peak into ${fR(r)}, below the ${fV(need, 3)} this signal and headroom need.`, [
        'The load current is the load voltage divided by the load impedance, and the protection stops it at the current limit, whatever the rail:',
        { eq: `V_pk ≤ I_lim × R_L = ${fA(ilim)} × ${fR(r)} = ${fV(ilim * r, 3)}` },
        'A higher rail cannot help. Lower the input level, the gain or the headroom target, use a higher-impedance speaker, or an amplifier with a higher current limit.',
      ], { solveFor: s.solveFor });
    }
    rail = rails(need, vdrop, topo, sup).rail;
    if (rail < RAIL_MIN * (1 - 1e-9)) {
      return failReport(ID, `The rail would have to be only ${fV(rail, 3)}, less than the ${fV(RAIL_MIN, 3)} this calculator accepts.`, [HOW, HOW_EQ, `The signal peaks at only ${fV(a * vin * cf, 3)} at the load: with ${fDb(H, 1)} headroom and ${fV(vdrop, 3)} dropout a rail of ${fV(rail, 3)} would already be enough, far below any real power amplifier.`, 'Check the input level (mV typed as V?) and the gain, or solve for the headroom on the rail you have instead.'], { solveFor: s.solveFor });
    }
    if (rail > RAIL_MAX * (1 + 1e-9)) {
      return failReport(ID, `The rail would have to be ${fV(rail, 3)}, more than the ${fV(RAIL_MAX, 3)} this calculator accepts.`, [HOW, HOW_EQ, `The signal peaks at ${fV(a * vin * cf, 3)} at the load, plus ${fDb(H, 1)} headroom and the dropout, which no practical audio amplifier supplies.`, 'Check the input level and the gain (a gain in dB typed as V/V gives an enormous swing), or lower the headroom target.'], { solveFor: s.solveFor });
    }
  } else {
    rail = railIn();
    const cp = clipOf(rail);
    if (!(cp.vpk > 0)) return swingFail(rail);
    if (s.solveFor === 'vin') {
      a = gainIn();
      H = hIn();
      vin = cp.vpk / (a * cf * 10 ** (H / 20));
    } else if (s.solveFor === 'gainDb') {
      vin = vinIn();
      H = hIn();
      a = cp.vpk / (vin * cf * 10 ** (H / 20));
    } else {
      a = gainIn();
      vin = vinIn();
      H = headroomDb(cp.vpk, a * vin * cf);
    }
  }
  const cp = clipOf(rail);
  const c = cp.vpk;
  s.rail = rail;
  s.vin = vin;
  s.gainDb = 20 * Math.log10(a);
  s.headroom = H;

  const vout = a * vin;
  const sigPk = vout * cf;
  const pSine = (c * c) / (2 * r);
  const pProg = (c * c) / (cf * cf * r);
  const vinClipSine = c / (Math.SQRT2 * a);
  const vinClipProg = c / (cf * a);
  const ipk = c / r;
  const over = clippedSine(sigPk, c);
  const other: Topology = topo === 'btl' ? 'se' : 'btl';
  const cpOther = clipPoint(rail, vdrop, r, other, sup, ilim);
  const pOther = cpOther.vpk > 0 ? (cpOther.vpk * cpOther.vpk) / (2 * r) : 0;
  const railText = (v: number) => (sup === 'split' ? `±${fV(v, 4)}` : fV(v, 4));

  const report: CalcReport = { ...emptyReport(ID), solveFor: s.solveFor };
  const { warnings, notes } = report;
  const item = (key: string, label: string, value: number | string | null, unit: string, display: string, extra: Partial<ResultItem> = {}): ResultItem => ({ key, label, value, unit, display, ...extra });
  const g = (name: string) => ({ group: name });
  const cards: Record<Solve, ResultItem> = {
    headroom: item('headroom', H >= 0 ? 'Headroom' : 'Clipping by', H, 'dB', fDb(H >= 0 ? H : -H), { symbol: 'H', note: H >= 0 ? 'signal peaks below the clip level' : 'the signal peaks clip', tone: H < 0 ? 'fail' : '' }),
    rail: item('rail', `Supply rail${sup === 'split' ? 's' : ''} (loaded)`, rail, 'V', railText(rail), { symbol: 'V_S', note: `for ${fDb(H, 1)} headroom` }),
    vin: item('vin', 'Input level', vin, 'V', `${fV(vin, 4)} rms`, { symbol: 'V_in', note: `${fDb(20 * Math.log10(vin / V_DBU), 2, 'dBu')} · ${fDb(20 * Math.log10(vin), 2, 'dBV')}` }),
    gainDb: item('gainDb', 'Voltage gain', s.gainDb, 'dB', fDb(s.gainDb), { symbol: 'A_v', note: `${a.toPrecision(4)} V/V` }),
  };
  const head: ResultItem[] = [{ ...cards[s.solveFor], primary: true, solved: true }];
  if (s.solveFor !== 'headroom') head.push({ ...cards.headroom, key: 'hShown', primary: true, note: H >= 0 ? 'target, signal peaks below clip' : 'target' });
  head.push(
    item('pSine', 'Max undistorted sine power', pSine, 'W', fW(pSine, 4), { symbol: 'P_max', primary: true, note: `${fV(c / Math.SQRT2, 4)} rms, ${fV(c, 4)} peak into ${fR(r)}` }),
    item('pProg', 'Programme power at clip', pProg, 'W', fW(pProg, 4), { symbol: 'P_avg', primary: true, note: `average, with ${fDb(cfDb, 1)} crest factor` }),
  );
  const rest: ResultItem[] = [
    item('vclip', 'Clip level (peak)', c, 'V', fV(c, 4), { symbol: 'V_clip', ...g('Clip point'), note: cp.limitedBy === 'current' ? 'set by the current limit' : `set by the rail${topo === 'btl' ? 's, across the bridge' : ''}`, tone: cp.limitedBy === 'current' ? 'warn' : '' }),
    item('vSwing', 'Swing the rails allow', cp.vSwing, 'V', fV(cp.vSwing, 4), { ...g('Clip point'), note: `${dropCount(topo)} × ${fV(vdrop, 3)} dropout` }),
    ...(ilim != null ? [item('vCurrent', 'Swing the current limit allows', cp.vCurrent, 'V', fV(cp.vCurrent, 4), { ...g('Clip point'), note: `${fA(ilim)} × ${fR(r)}` })] : []),
    item('ipk', 'Peak load current at clip', ipk, 'A', fA(ipk), { symbol: 'I_pk', ...g('Clip point'), note: `${fA(c / (0.8 * r))} at 0.8·R_L (impedance minimum)` }),
    item('vinClipSine', 'Sine input that just clips', vinClipSine, 'V', `${fV(vinClipSine, 4)} rms`, { ...g('Clip point'), note: `${fDb(20 * Math.log10(vinClipSine / V_DBU), 1, 'dBu')}: the sensitivity` }),
    item('vinClipProg', 'Programme input that just clips', vinClipProg, 'V', `${fV(vinClipProg, 4)} rms`, { ...g('Clip point'), note: fDb(20 * Math.log10(vinClipProg / V_DBU), 1, 'dBu') }),
  ];
  for (const k of ['rail', 'vin', 'gainDb'] as Solve[]) if (k !== s.solveFor) rest.push({ ...cards[k], ...g('Signal') });
  rest.push(
    item('vout', 'Output level (rms)', vout, 'V', fV(vout, 4), { symbol: 'V_out', ...g('Signal'), note: 'if not clipped' }),
    item('sigPk', 'Signal peak at the load', sigPk, 'V', fV(sigPk, 4), { ...g('Signal'), note: `V_out × CF`, tone: sigPk > c * (1 + 1e-9) ? 'fail' : '' }),
    item('pAvg', 'Average output power', (vout * vout) / r, 'W', fW((vout * vout) / r), { ...g('Signal'), note: 'if not clipped' }),
  );
  if (over.thd > 0) {
    rest.push(
      item('thd', 'THD of a sine clipped this hard', over.thd, '', `${(over.thd * 100).toPrecision(3)} %`, { ...g('Overdrive (sine with the same peak)'), note: `${fDb(-H, 1)} over the clip level` }),
      item('frac', 'Time spent clipped', over.frac, '', `${(over.frac * 100).toFixed(1)} %`, { ...g('Overdrive (sine with the same peak)') }),
      item('pClipped', 'Power of the clipped wave', (over.vrms * over.vrms) / r, 'W', fW((over.vrms * over.vrms) / r), { ...g('Overdrive (sine with the same peak)'), note: `vs ${fW(pSine)} clean` }),
    );
  }
  rest.push(
    item('pOther', `Max sine power as ${TOPO[other]}`, pOther, 'W', pOther > 0 ? fW(pOther, 4) : 'none', { ...g('Topology comparison'), note: `same ${railText(rail)} rail${sup === 'split' ? 's' : ''}, dropout and load` }),
    item('ratio', `${topo === 'btl' ? 'Bridge' : 'Single-ended'} vs ${topo === 'btl' ? 'single-ended' : 'bridge'}`, pOther > 0 ? 10 * Math.log10(pSine / pOther) : null, 'dB', pOther > 0 ? fDb(10 * Math.log10(pSine / pOther)) : '—', { ...g('Topology comparison'), note: 'ideal bridge: +6.02 dB' }),
  );
  report.results = [...head, ...rest];

  // ── warnings (each says what to do)
  if (H < 0) warnings.push(`The signal peaks clip by ${fDb(-H, 1)}: lower the input or the gain by at least that, or raise the rail to ${railText(rails(sigPk, vdrop, topo, sup).rail)}${ilim != null && sigPk > ilim * r ? ' and raise the current limit' : ''}.`);
  else if (H < 1 && s.solveFor === 'headroom') notes.push(`Only ${fDb(H, 1)} of headroom: a slightly louder passage will clip.`);
  if (cp.limitedBy === 'current') warnings.push(`The current limit (${fA(ilim!)}) clips the output at ${fV(c, 3)} peak, below the ${fV(cp.vSwing, 3)} the rails allow: a higher rail will not help. Use a higher-impedance speaker or an amplifier with more output current.`);
  if (topo === 'btl' && r / 2 < 2) warnings.push(`In a bridge each half sees R_L/2 = ${fR(r / 2)}: most amplifier halves are not rated below 2 Ω. Use a higher-impedance speaker or a single-ended output.`);
  else if (topo === 'se' && r < 2) warnings.push(`A ${fR(r)} load is below what most amplifiers are rated for (2 Ω): check the current limit and safe operating area.`);
  if (sup === 'single' && topo === 'se') notes.push('Single supply, single-ended: the output idles at V_CC/2 and drives the speaker through a coupling capacitor, which sets the low-frequency corner (f = 1/(2π·R_L·C)).');
  if (cfDb < SINE_CF - 1e-9) notes.push('A crest factor below 3.01 dB (sine) means a square-like signal: the average power at clip is above the sine rating, so check the thermal design.');
  notes.push(
    'Resistive load and a constant dropout: real dropout rises with current and rail sag at full power lowers the clip level further, so use loaded, worst-case figures.',
    'Hard clipping is the worst case; amplifiers with soft clipping or a limiter round the peaks and produce less high-order distortion.',
  );

  report.summary = `${TOPO[topo]} on ${railText(rail)} · clip ${fV(c, 3)} peak into ${fR(r)} · ${fW(pSine, 3)} sine · ${H >= 0 ? `${fDb(H, 1)} headroom` : `clipping by ${fDb(-H, 1)}`}`;
  report.details = { rail, a, vin, H, c, vSwing: cp.vSwing, vCurrent: Number.isFinite(cp.vCurrent) ? cp.vCurrent : null, limitedBy: cp.limitedBy, pSine, pProg, vinClipSine, vinClipProg, ipk, sigPk, thd: over.thd, frac: over.frac, pOther, cf };
  report.graphs = graphs(a, c, cf, vin, rail, sup, topo, cfDb);
  return report;
}

function graphs(a: number, c: number, cf: number, vin: number, rail: number, sup: Supply, topo: Topology, cfDb: number): GraphSpec[] {
  // 1 — transfer: output peak vs input rms, sine and programme, flat at the clip level
  const xClipSine = c / (Math.SQRT2 * a);
  const xClipProg = c / (cf * a);
  const xMax = Math.max(2 * Math.max(xClipSine, xClipProg), 1.25 * vin);
  const k = 161;
  const xs = Array.from({ length: k }, (_, i) => (xMax * i) / (k - 1));
  const pts = (gain: number, xc: number) => {
    const x = [...xs.filter((v) => v < xc), xc, ...xs.filter((v) => v > xc)];
    return { x, y: x.map((v) => Math.min(gain * v, c)) };
  };
  const sine = pts(Math.SQRT2 * a, xClipSine);
  const prog = pts(cf * a, xClipProg);
  const transfer: GraphSpec = {
    id: 'transfer',
    title: 'Output vs input',
    subtitle: 'Peak at the load; it stops at the clip level (dotted: what an unclipped amplifier would give)',
    legend: 'below',
    x: { label: 'Input level (rms)', unit: 'V' },
    y: [{ id: 'v', label: 'Output peak', unit: 'V', includeZero: true }],
    series: [
      { label: 'Ideal programme peak', x: [0, xMax], y: [0, cf * a * xMax], axis: 'v', color: '#9a8f7a', width: 1.2, dash: [2, 3], noReadout: true },
      { label: 'Sine', x: sine.x, y: sine.y, axis: 'v', color: '#1f4e5f', width: 2 },
      { label: `Programme (CF ${cfDb.toFixed(1)} dB)`, x: prog.x, y: prog.y, axis: 'v', color: '#c47b17', width: 2.2 },
    ],
    hlines: [{ value: c, label: `clip ${fV(c, 3)}`, axis: 'v', color: '#8b1e1e', dash: [5, 4] }],
    vlines: [{ value: vin, label: `input ${fV(vin, 3)}`, color: '#9a8f7a' }],
    markers: [{ x: vin, y: Math.min(cf * a * vin, c), axis: 'v', label: fV(Math.min(cf * a * vin, c), 3) }],
  };
  if (cf * a * xMax > 3 * c) transfer.y![0].max = 3 * c;

  // 2 — waveform: a 1 kHz sine whose peak equals the signal peak, hard-clipped at ±V_clip
  const amp = cf * a * vin;
  const n = 401;
  const t = Array.from({ length: n }, (_, i) => (2e-3 * i) / (n - 1));
  const ideal = t.map((x) => amp * Math.sin(2 * Math.PI * 1000 * x));
  const out = ideal.map((v) => Math.max(-c, Math.min(c, v)));
  const railLines = topo === 'se' && sup === 'split' ? [{ value: rail, label: `+V_S`, axis: 'v', color: '#9a8f7a', dash: [2, 3] }, { value: -rail, label: `−V_S`, axis: 'v', color: '#9a8f7a', dash: [2, 3] }] : [];
  const wave: GraphSpec = {
    id: 'waveform',
    title: 'Clipped waveform',
    subtitle: `1 kHz sine with the signal’s peak (${fV(amp, 3)})${topo === 'btl' ? ', across the bridged load' : ''}`,
    legend: 'below',
    x: { label: 'Time', unit: 's' },
    y: [{ id: 'v', label: 'Load voltage', unit: 'V' }],
    series: [
      { label: 'Unclipped', x: t, y: ideal, axis: 'v', color: '#9a8f7a', width: 1.2, dash: [2, 3], noReadout: true },
      { label: 'Output', x: t, y: out, axis: 'v', color: '#1f4e5f', width: 2.2 },
    ],
    hlines: [{ value: c, label: `+V_clip`, axis: 'v', color: '#8b1e1e', dash: [5, 4] }, { value: -c, label: `−V_clip`, axis: 'v', color: '#8b1e1e', dash: [5, 4] }, ...railLines],
  };
  return [transfer, wave];
}

const known = <T extends string>(name: string, ok: readonly T[]) => (raw: unknown): T => {
  const v = String(raw) as T;
  if (!ok.includes(v)) throw new InputError(`${name} must be one of ${ok.map((o) => JSON.stringify(o)).join(', ')}.`, [`${name} accepts only ${ok.map((o) => JSON.stringify(o)).join(', ')}.`]);
  return v;
};

export const def: CalcDef<ClipState> = {
  id: ID,
  version: '0.1.1',
  method:
    'Clip level from the rail less the output dropout (single-ended or bridged, split or single supply, as the LM3886 data-sheet rail rule SNAS091C eq. 9), capped by I_lim·R_L; headroom H = 20·log₁₀(V_clip/(A_v·V_in·CF)); maximum sine power V_clip²/(2R_L), programme power at clip V_clip²/(CF²·R_L) (Self, Audio Power Amplifier Design); THD and clipped fraction of a hard-clipped sine from its Fourier series.',
  fields,
  defaults,
  solve: {
    default: 'headroom',
    analysis: 'headroom',
    options: [
      { key: 'headroom', label: 'Headroom (or clipping) of the signal' },
      { key: 'rail', label: 'Supply rail for a headroom target' },
      { key: 'vin', label: 'Largest input level for a headroom target' },
      { key: 'gainDb', label: 'Gain for a headroom target' },
    ],
  },
  controls: { supply: known('supply', ['split', 'single'] as const), topology: known('topology', ['se', 'btl'] as const) },
  compute,
  examples: [
    { id: 'music-35v', label: '±35 V, 8 Ω, 27 dB, 0.25 V of music (12 dB crest): headroom', state: defaults() },
    { id: 'sine-sens', label: 'Sine that just clips: input sensitivity of a ±28 V, 26 dB amplifier', state: { solveFor: 'vin', supply: 'split', topology: 'se', rail: 28, vdrop: 4, rl: 8, ilim: null, gainDb: 26, cf: 20 * Math.log10(Math.SQRT2), headroom: 0 } },
    { id: 'rail-6db', label: 'Rails for 6 dB headroom: −10 dBu pink noise at 26 dB into 4 Ω', state: { solveFor: 'rail', supply: 'split', topology: 'se', vdrop: 4, rl: 4, ilim: null, gainDb: 26, vin: V_DBU * 10 ** (-10 / 20), cf: 12, headroom: 6 } },
    { id: 'car-btl', label: 'Car BTL on 14.4 V: 4 Ω, 1.5 V dropout, gain for 3 dB headroom', state: { solveFor: 'gainDb', supply: 'single', topology: 'btl', rail: 14.4, vdrop: 1.5, rl: 4, ilim: null, vin: 0.5, cf: 12, headroom: 3 } },
    { id: 'current-limit', label: '±50 V into 2 Ω with a 10 A limit: current-limited (warning)', state: { solveFor: 'headroom', supply: 'split', topology: 'se', rail: 50, vdrop: 4, rl: 2, ilim: 10, gainDb: 29, vin: 0.15, cf: 12, headroom: 0 } },
    { id: 'overdriven', label: 'Overdriven: +4 dBu sine into a ±35 V, 27 dB amplifier (warning)', state: { solveFor: 'headroom', supply: 'split', topology: 'se', rail: 35, vdrop: 4, rl: 8, ilim: null, gainDb: 27, vin: V_DBU * 10 ** (4 / 20), cf: 20 * Math.log10(Math.SQRT2), headroom: 0 } },
  ],
};
