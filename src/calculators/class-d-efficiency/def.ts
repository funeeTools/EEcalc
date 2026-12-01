/** Class-D efficiency — calculator definition (inputs, solve-for, report). DOM-free. */

import { maxDissipation } from '@/calculators/audio-amp-gain/model';
import type { CalcDef, CalcReport, GraphSpec, ResultItem, TableSpec } from '@/core/calc/types';
import { InputError, emptyReport, errorReport, failReport } from '@/core/calc/types';
import type { FieldSpec } from '@/core/form/form';
import { si } from '@/core/units';
import { U_FREQ, U_OHM, withDefault } from '@/core/unitsets';
import { type Bridge, type Stage, channelLosses, classAB, classD, legs, pMax, vbusFor, vpkMax } from './model';

export const ID = 'audio/class-d-efficiency';

type Solve = 'eta' | 'rds';

export interface ClassDState {
  solveFor: Solve;
  preset: string;
  bridge: Bridge;
  /** Bus (PVCC) voltage, V */
  vbus: number;
  /** Channels per device */
  nch: number;
  /** Quiescent (idle) supply current of the whole device at V_bus, A */
  iq: number;
  /** On-resistance per switch, Ω */
  rds: number;
  rdsUnit?: string;
  /** Switching frequency, Hz */
  fsw: number;
  fswUnit?: string;
  /** Rise + fall time per switching cycle, s */
  tsw: number;
  /** Total gate charge per switch, C */
  qg: number;
  /** Gate-drive voltage, V */
  vdrv: number;
  /** Output capacitance per switch, F */
  coss: number;
  /** Filter inductor DC resistance (each), Ω */
  dcr: number;
  dcrUnit?: string;
  /** Load, Ω */
  rl: number;
  /** Average sine output power per channel, W */
  pout: number;
  /** Efficiency, % */
  eta: number;
  /** Class-AB bias current per channel, for the comparison, A */
  iqAB: number;
  /** Output power typed before a part / stage switch lowered it, and the value it was lowered to (see fitPower) */
  poutWanted?: number;
  poutClamped?: number;
}

/**
 * Integrated-amplifier presets, from the TI data sheets (typical values):
 * TPA3116D2 — SLOS708G (2017): r_DS(on) 120 mΩ pin to pin (PVCC 21 V, 25 °C); I_CC 32 mA at PVCC 24 V (no load or
 *   filter); f_s 400 kHz (typical-characteristics condition); GVDD 6.9 V; BTL into 4 Ω.
 * TPA3255 — SLASEA8A (2016): R_DS(on) 85 mΩ high and low side (25 °C, GVDD 12 V); PVDD 51 V, 4 Ω, f_S 450 kHz
 *   (audio-characteristics conditions, §7.6); I_q = P_idle / PVDD = 2.5 W / 51 V (P_idle 2.5 W, "4 channels
 *   switching", §7.6 — the whole device in 2 × BTL).
 * Rated output from the data-sheet tables (`rating`): TPA3116D2 §6.6 50 W at 10 % THD (21 V, 4 Ω); TPA3255 §7.6
 *   255 W at 1 % and 315 W at 10 % THD (51 V, 4 Ω).
 * Neither data sheet gives switching times, gate charge or C_oss of the integrated switches: they are 0 here, and the
 * idle switching loss is inside I_q.
 */
export const PRESETS: Record<string, { label: string; rating: string } & Pick<ClassDState, 'bridge' | 'vbus' | 'nch' | 'iq' | 'rds' | 'fsw' | 'tsw' | 'qg' | 'vdrv' | 'coss' | 'rl'>> = {
  tpa3116: { label: 'TI TPA3116D2, 24 V, 2 × BTL', rating: 'data sheet: 50 W at 10 % THD (21 V, 4 Ω)', bridge: 'fb', vbus: 24, nch: 2, iq: 0.032, rds: 0.12, fsw: 400e3, tsw: 0, qg: 0, vdrv: 6.9, coss: 0, rl: 4 },
  tpa3255: { label: 'TI TPA3255, 51 V, 2 × BTL', rating: 'data sheet: 255 W at 1 %, 315 W at 10 % THD (51 V, 4 Ω)', bridge: 'fb', vbus: 51, nch: 2, iq: 2.5 / 51, rds: 0.085, fsw: 450e3, tsw: 0, qg: 0, vdrv: 12, coss: 0, rl: 4 },
};
const PRESET_KEYS = ['bridge', 'vbus', 'nch', 'iq', 'rds', 'fsw', 'tsw', 'qg', 'vdrv', 'coss', 'rl'] as const;

/** TPA3116D2 at 24 V into 4 Ω, 20 W per channel, 20 mΩ filter inductors. */
export const defaults = (): ClassDState => {
  const { label: _l, rating: _r, ...p } = PRESETS.tpa3116;
  const s: ClassDState = { solveFor: 'eta', preset: 'tpa3116', ...p, rdsUnit: 'mΩ', fswUnit: 'kHz', dcr: 0.02, dcrUnit: 'mΩ', pout: 20, eta: 0, iqAB: 0.05 };
  s.eta = 100 * classD(stageOf(s), s.pout, s.nch, s.iq).eta;
  return s;
};

const stageOf = (s: ClassDState): Stage => ({ bridge: s.bridge === 'hb' ? 'hb' : 'fb', vbus: s.vbus, rl: s.rl, rds: s.rds, dcr: s.dcr, fsw: s.fsw, tsw: s.tsw, qg: s.qg, vdrv: s.vdrv, coss: s.coss });

/**
 * A setting switch (part, output stage) must not leave an output power the new stage cannot reach (style guide §5a):
 * only when the power is above the new unclipped limit, bring it to 80 % of that limit (two digits) and remember the
 * typed value; a later switch restores it if it fits again and the power was not edited meanwhile (A → B → A).
 */
function fitPower(r: ClassDState): void {
  const st = { ...stageOf(r), bridge: (r.bridge === 'hb' ? 'hb' : 'fb') as Bridge };
  if (!(r.vbus > 0 && r.rl > 0 && r.rds >= 0 && r.dcr >= 0)) return;
  const pm = pMax(st);
  const untouched = r.poutClamped != null && r.pout === r.poutClamped;
  if (!untouched) r.poutWanted = r.poutClamped = undefined;
  if (untouched && r.poutWanted! <= pm) {
    r.pout = r.poutWanted!;
    r.poutWanted = r.poutClamped = undefined;
  } else if (r.pout > pm) {
    if (!untouched) r.poutWanted = r.pout;
    r.pout = r.poutClamped = Number((0.8 * pm).toPrecision(2));
  }
}

const fields: FieldSpec[] = [
  {
    kind: 'section',
    title: 'Amplifier',
    fields: [
      {
        kind: 'select', key: 'preset', label: 'Part',
        options: [...Object.entries(PRESETS).map(([value, p]) => ({ value, label: p.label })), { value: 'custom', label: 'Custom (discrete MOSFETs)' }],
        apply: (v: string, _s, r) => {
          const p = PRESETS[v];
          if (!p) return;
          for (const k of PRESET_KEYS) (r as any)[k] = p[k];
          // a new part: analyse it (a target R_DS(on) would overwrite the part's own value, §5a)
          r.solveFor = 'eta';
          fitPower(r as ClassDState);
        },
        help: 'Typical data-sheet values of two TI integrated class-D amplifiers. Their switching times and gate charge are not published: the idle switching loss is in the quiescent current. Editing a value switches to Custom.',
      },
      { kind: 'select', key: 'bridge', label: 'Output stage', options: [{ value: 'fb', label: 'Full bridge (BTL)' }, { value: 'hb', label: 'Half bridge (single-ended)' }], apply: (_v: string, _s, r) => fitPower(r as ClassDState), help: 'A full bridge has two legs (four switches) and drives the speaker differentially: the current passes two switches and two inductors. A half bridge has one leg and needs split rails or a DC-blocking capacitor.' },
      { kind: 'number', key: 'vbus', symbol: 'V_bus', label: 'Supply (PVCC)', unit: 'V', min: 1, max: 500, help: 'Voltage across each leg (PVCC). A half bridge on ±V rails has V_bus = 2V.' },
      { kind: 'number', key: 'nch', symbol: 'N_ch', label: 'Channels', min: 1, max: 16, integer: true, help: 'Channels in the device, all driven to the same power; the quiescent current is for the whole device.' },
      { kind: 'number', key: 'iq', symbol: 'I_q', label: 'Quiescent current', unit: 'A', min: 0, max: 20, help: 'Idle supply current of the whole device at V_bus (switching, no signal). Data sheets quote it with or without the output filter; with the filter it also covers the idle ripple loss.' },
    ],
  },
  {
    kind: 'section',
    title: 'Switches',
    fields: [
      { kind: 'number', key: 'rds', symbol: 'R_DS(on)', label: 'On-resistance', units: withDefault(U_OHM, 'mΩ'), unitKey: 'rdsUnit', solvable: true, min: 1e-5, max: 100, help: 'Per switch, at the operating temperature (it rises about 1.5× from 25 °C to 100 °C in silicon MOSFETs; data sheets give the curve).' },
      { kind: 'number', key: 'fsw', symbol: 'f_sw', label: 'Switching frequency', units: withDefault(U_FREQ, 'kHz'), unitKey: 'fswUnit', min: 1e3, max: 1e8, help: 'PWM carrier frequency: usually 300 kHz – 1.2 MHz.' },
      { kind: 'number', key: 'tsw', symbol: 't_r+t_f', label: 'Rise + fall time', unit: 's', min: 0, max: 1e-5, help: 'Sum of the switch-node rise and fall times (MOSFET data sheet or measured). The V·I overlap during these edges is the switching loss. 0 for the integrated presets (not published).' },
      { kind: 'number', key: 'qg', symbol: 'Q_g', label: 'Gate charge', unit: 'C', min: 0, max: 1e-5, help: 'Total gate charge per switch at the drive voltage (MOSFET data sheet).' },
      { kind: 'number', key: 'vdrv', symbol: 'V_drv', label: 'Gate drive', unit: 'V', min: 0, max: 30, help: 'Gate-driver supply voltage.' },
      { kind: 'number', key: 'coss', symbol: 'C_oss', label: 'Output capacitance', unit: 'F', min: 0, max: 1e-7, help: 'Per switch, at the bus voltage (MOSFET data sheet). Charged and discharged every cycle.' },
    ],
  },
  {
    kind: 'section',
    title: 'Filter and load',
    fields: [
      { kind: 'number', key: 'dcr', symbol: 'DCR', label: 'Inductor resistance', units: withDefault(U_OHM, 'mΩ'), unitKey: 'dcrUnit', min: 0, max: 10, help: 'DC resistance of each output-filter inductor (inductor data sheet; class-D filter chokes are typically some tens of mΩ). Core loss is not included.' },
      { kind: 'number', key: 'rl', symbol: 'R_L', label: 'Load', units: withDefault(U_OHM, 'Ω'), unitKey: 'rlUnit', min: 0.5, max: 1000, limitNote: 'Speakers are rated from 2 Ω upwards; below 0.5 Ω the load is close to a short circuit.', help: 'Speaker impedance, treated as a resistor.' },
    ],
  },
  {
    kind: 'section',
    title: 'Operating point',
    fields: [
      { kind: 'number', key: 'pout', symbol: 'P_out', label: 'Output per channel', unit: 'W', min: 1e-6, max: 1e5, help: 'Average sine output power of each channel. Music averages far below the rated power, where the fixed losses dominate.' },
      { kind: 'number', key: 'eta', symbol: 'η', label: 'Efficiency', suffix: '%', solvable: true, min: 0, max: 100, help: 'Output power over supply power for the whole device. Solve for the on-resistance to find the largest R_DS(on) that still reaches a target.' },
      { kind: 'number', key: 'iqAB', symbol: 'I_q,AB', label: 'Class-AB bias', unit: 'A', min: 0, max: 10, help: 'For the comparison: quiescent current of a class-AB output stage per channel (typically tens of mA), on the same supply.' },
    ],
  },
];

const fW = (p: number, d = 3) => si(p, 'W', d);
const fR = (r: number) => si(r, 'Ω', 3);
const fPct = (x: number, d = 1) => `${(100 * x).toFixed(d)} %`;

function finite(name: string, v: unknown): number {
  if (typeof v !== 'number' || !Number.isFinite(v)) throw new InputError(`${name} is not a number.`, [`${name} needs a finite number, such as 24, 0.12 or 400k.`]);
  return v;
}
const notNegative = (name: string, why: string) => new InputError(`${name} cannot be negative.`, [why]);
const LOSS = 'The output stage loses power in the switches’ on-resistance and the filter inductors (both grow with the square of the current), in every switching edge, in charging the gate and output capacitances (both fixed by the frequency), and in the idle current:';
const LOSS_EQ = { eq: 'η = N·P_out / (N·P_out + N·(P_cond + P_L + P_sw + P_oss + P_g) + V_bus·I_q)' };

export function compute(st: ClassDState): CalcReport {
  try {
    return run(st);
  } catch (e) {
    return { ...errorReport(ID, e), solveFor: st.solveFor };
  }
}

function run(st: ClassDState): CalcReport {
  const s: ClassDState = { ...st };
  if (!['eta', 'rds'].includes(s.solveFor)) throw new InputError(`Unknown solve-for choice "${String(s.solveFor)}".`, ['Click ◎ beside the efficiency or the on-resistance to choose what to solve for.']);
  const bridge: Bridge = s.bridge === 'hb' ? 'hb' : 'fb';
  const k = legs(bridge);
  const vbus = finite('Supply', s.vbus);
  if (!(vbus > 0)) throw new InputError('Supply must be more than 0.', ['The supply is the voltage each leg switches between; with 0 V there is no output.']);
  const rl = finite('Load', s.rl);
  if (!(rl > 0)) throw new InputError('Load must be more than 0.', ['The load is the speaker impedance, usually 4 or 8 Ω. A 0 Ω load is a short circuit.']);
  const nch = finite('Channels', s.nch);
  if (!(nch >= 1) || !Number.isInteger(nch)) throw new InputError('Channels must be a whole number of 1 or more.', ['The number of channels in the device, each driven to the output power: 1 for mono, 2 for stereo.']);
  const p = finite('Output per channel', s.pout);
  if (!(p > 0)) throw new InputError('Output per channel must be more than 0.', ['Efficiency is output over input power, so it needs some output. Enter the average power per channel, for example 1 W.']);
  const nonneg: [string, keyof ClassDState, string][] = [
    ['Quiescent current', 'iq', 'The quiescent current is the idle supply current, 0 A or more (tens of mA for an integrated class-D amplifier).'],
    ['Rise + fall time', 'tsw', 'The switching edges take a time of 0 s or more (a few ns to some tens of ns).'],
    ['Gate charge', 'qg', 'The gate charge is 0 C or more (a few nC to tens of nC for audio MOSFETs).'],
    ['Gate drive', 'vdrv', 'The gate-drive voltage is 0 V or more (about 5–12 V).'],
    ['Output capacitance', 'coss', 'The output capacitance is 0 F or more (tens to hundreds of pF).'],
    ['Inductor resistance', 'dcr', 'The inductor’s DC resistance is 0 Ω or more (tens of mΩ for class-D filter chokes).'],
    ['Class-AB bias', 'iqAB', 'The class-AB bias current is 0 A or more (tens of mA).'],
  ];
  for (const [name, key, why] of nonneg) if (finite(name, s[key]) < 0) throw notNegative(name, why);
  const fsw = finite('Switching frequency', s.fsw);
  if (!(fsw > 0)) throw new InputError('Switching frequency must be more than 0.', ['A class-D stage switches at a carrier frequency of usually 300 kHz – 1.2 MHz; without switching it is not an amplifier.']);

  const base: Stage = { ...stageOf(s), bridge };
  let rds: number;
  /** R_DS(on) the efficiency target alone would allow, when the output-power limit binds instead */
  let rdsLimit: number | null = null;
  if (s.solveFor === 'rds') {
    const target = finite('Efficiency', s.eta) / 100;
    if (!(target > 0 && target < 1)) throw new InputError('Efficiency target must be between 0 and 100 %.', ['Efficiency is output over supply power; a real amplifier has losses, so it is above 0 % and below 100 %.']);
    const allowed = nch * p * (1 / target - 1);
    const fixed = classD({ ...base, rds: 0 }, p, nch, s.iq);
    const i2 = p / rl;
    rds = (allowed - fixed.loss) / (nch * k * i2);
    // the largest R_DS(on) that still reaches P_out unclipped: V_P·R_L/(R_L + k(R_DS + DCR)) = √(2P·R_L). When it binds,
    // the efficiency shown is above the target, so a round trip from that state returns the higher value (harness
    // roundtrip flag, e.g. a 9.5 % target giving 81 %: legitimate, reviewer item 2026-11-30)
    const vp = bridge === 'fb' ? vbus : vbus / 2;
    const rdsClip = (vp * rl / Math.sqrt(2 * p * rl) - rl) / k - s.dcr;
    if (rds > 0 && rdsClip > 0 && rds > rdsClip) {
      rdsLimit = rds;
      rds = rdsClip;
    }
    if (rdsClip <= 0) rds = 0; // even ideal switches clip: the power error below explains it with R_DS(on) = 0
    else if (!(rds > 0)) {
      const best = fixed.eta;
      return failReport(ID, `Even with zero on-resistance the other losses (${fW(fixed.loss)}) hold the efficiency at ${fPct(best, 2)}, below the target (${fPct(target, 2)}).`, [
        LOSS, LOSS_EQ,
        `At ${fW(p)} per channel the target allows ${fW(allowed)} of loss in total, but the inductors, switching, gate drive and idle current already take ${fW(fixed.loss)}.`,
        'Lower the target, raise the output power (the fixed losses matter less at high power), or cut the fixed losses: lower switching frequency, faster switches, lower-DCR inductors or a part with less idle current.',
      ], { solveFor: s.solveFor });
    }
  } else {
    rds = finite('On-resistance', s.rds);
    if (rds < 0) throw notNegative('On-resistance', 'The on-resistance of a switch is 0 Ω or more (tens to hundreds of mΩ).');
  }
  const stage: Stage = { ...base, rds };
  const pm = pMax(stage);
  if (p > pm * (1 + 1e-9)) {
    const vNeed = vbusFor(stage, p);
    return failReport(ID, `The output power (${fW(p)}) is more than this supply delivers into the load before clipping (${fW(pm)}).`, [
      `Even at 100 % modulation the ${bridge === 'fb' ? 'bridge puts the full supply' : 'half bridge puts half the supply'} across the load, less the drop in the on-resistance and inductor resistance in series with it:`,
      { eq: `V_pk = ${bridge === 'fb' ? 'V_bus' : 'V_bus/2'} × R_L / (R_L + ${k === 2 ? '2' : ''}(R_DS(on) + DCR)) = ${si(vpkMax(stage), 'V', 3)}` },
      `That peak gives at most ${fW(pm)} into ${fR(rl)}. Raise the supply to at least ${si(vNeed, 'V', 3)}, use a lower-impedance load${bridge === 'hb' ? ' or a full bridge' : ''}, or lower the output power.`,
    ], { solveFor: s.solveFor });
  }
  const d = classD(stage, p, nch, s.iq);
  const ab = classAB(bridge, vbus, rl, p, s.iqAB);
  const vpAB = bridge === 'fb' ? vbus : vbus / 2;
  const abMax = maxDissipation(rl, vbus, bridge === 'fb' ? 'btl' : 'se', vpAB);
  s.rds = rds;
  s.eta = 100 * d.eta;
  const L = d.losses;
  const i2 = p / rl;
  const ipk = Math.sqrt(2 * i2);
  const pin = nch * p + d.loss;

  const report: CalcReport = { ...emptyReport(ID), solveFor: s.solveFor };
  const { warnings, notes } = report;
  const item = (key: string, label: string, value: number | string | null, unit: string, display: string, extra: Partial<ResultItem> = {}): ResultItem => ({ key, label, value, unit, display, ...extra });
  const g = (name: string) => ({ group: name });
  const etaItem = item('eta', 'Class-D efficiency', s.eta, '%', `${s.eta.toFixed(2)} %`, { symbol: 'η', note: `${nch} × ${fW(p)} out, ${fW(pin)} in` });
  const rdsItem = item('rds', 'Largest on-resistance', rds, 'Ω', si(rds, 'Ω', 4), { symbol: 'R_DS(on)', note: rdsLimit != null ? `per switch; set by the output-power limit (the target alone allows ${si(rdsLimit, 'Ω', 3)})` : 'per switch, for the target efficiency' });
  const head: ResultItem[] = s.solveFor === 'rds' ? [{ ...rdsItem, primary: true, solved: true }, { ...etaItem, key: 'etaShown', primary: true }] : [{ ...etaItem, primary: true, solved: true }];
  head.push(
    item('heat', 'Heat in the amplifier', d.heatAmp, 'W', fW(d.heatAmp), { symbol: 'P_D', primary: true, note: `+ ${fW(nch * L.dcr)} in the inductors` }),
    item('etaAB', 'Class AB at the same power', 100 * ab.eta, '%', `${(100 * ab.eta).toFixed(1)} %`, { symbol: 'η_AB', primary: true, note: `${fW(nch * ab.pd)} of heat` }),
    item('pmax', 'Unclipped power limit', pm, 'W', fW(pm, 4), { symbol: 'P_max', primary: true, note: `per channel, 100 % modulation${PRESETS[s.preset] ? `; ${PRESETS[s.preset].rating}` : ''}` }),
  );
  const rest: ResultItem[] = [
    item('cond', 'Conduction (R_DS(on))', L.cond, 'W', fW(L.cond), { ...g('Losses per channel'), note: `${k} × ${si(rds, 'Ω', 3)} × ${si(i2, 'A²', 3)}` }),
    item('lossL', 'Inductor DCR', L.dcr, 'W', fW(L.dcr), { ...g('Losses per channel') }),
    item('sw', 'Switching (V·I overlap)', L.sw, 'W', fW(L.sw), { ...g('Losses per channel') }),
    item('oss', 'Output capacitance', L.coss, 'W', fW(L.coss), { ...g('Losses per channel') }),
    item('gate', 'Gate drive', L.gate, 'W', fW(L.gate), { ...g('Losses per channel') }),
    item('chTotal', 'Total per channel', L.total, 'W', fW(L.total), { ...g('Losses per channel') }),
    item('pq', 'Quiescent (whole device)', d.pq, 'W', fW(d.pq), { ...g('Device'), note: `${si(vbus, 'V', 3)} × ${si(s.iq, 'A', 3)}` }),
    item('loss', 'Total loss', d.loss, 'W', fW(d.loss), { ...g('Device') }),
    item('pin', 'Supply power', pin, 'W', fW(pin), { ...g('Device'), note: `${si(pin / vbus, 'A', 3)} from ${si(vbus, 'V', 3)}` }),
    item('irms', 'Load current (rms)', Math.sqrt(i2), 'A', si(Math.sqrt(i2), 'A', 3), { ...g('Output'), note: `peak ${si(ipk, 'A', 3)}` }),
    item('vpk', 'Peak load voltage', ipk * rl, 'V', si(ipk * rl, 'V', 4), { ...g('Output'), note: `limit ${si(vpkMax(stage), 'V', 4)}` }),
    item('load', 'Output vs limit', p / pm, '', fPct(p / pm), { ...g('Output') }),
    item('pdAB', 'Class-AB dissipation', ab.pd, 'W', fW(ab.pd), { ...g('Class AB, same supply'), note: 'per channel, ideal class B plus bias' }),
    item('pdABmax', 'Class-AB worst case', abMax.pd + vbus * s.iqAB, 'W', fW(abMax.pd + vbus * s.iqAB), { ...g('Class AB, same supply'), note: `per channel, at ${fW((abMax.vpAt * abMax.vpAt) / (2 * rl))} out` }),
    item('heatRatio', 'Class-AB heat ÷ class-D heat', (nch * ab.pd) / d.heatAmp, '', `${((nch * ab.pd) / d.heatAmp).toFixed(1)} ×`, { ...g('Class AB, same supply') }),
  ];
  report.results = [...head, ...rest];
  const tbl: TableSpec = {
    id: 'losses',
    title: 'Loss breakdown (whole device)',
    columns: [{ key: 'part', label: 'Loss', align: 'left' }, { key: 'w', label: 'Power', unit: 'W', align: 'right' }, { key: 'share', label: 'Share', unit: '%', align: 'right' }],
    rows: [],
    display: [],
  };
  const parts: [string, number][] = [['Conduction', nch * L.cond], ['Inductor DCR', nch * L.dcr], ['Switching edges', nch * L.sw], ['Output capacitance', nch * L.coss], ['Gate drive', nch * L.gate], ['Quiescent', d.pq], ['Total', d.loss]];
  for (const [part, w] of parts) {
    tbl.rows.push({ part, w, share: d.loss > 0 ? (100 * w) / d.loss : 0 });
    tbl.display!.push({ part, w: fW(w), share: d.loss > 0 ? `${((100 * w) / d.loss).toFixed(1)}` : '—' });
  }
  tbl.note = `${nch} channel${nch > 1 ? 's' : ''} at ${fW(p)} each into ${fR(rl)}.`;
  report.tables = [tbl];

  // ── warnings and notes
  if (rdsLimit != null) warnings.push(`R_DS(on) is capped at ${si(rds, 'Ω', 3)}, the largest value that still delivers ${fW(p)} unclipped; the efficiency target alone would allow ${si(rdsLimit, 'Ω', 3)}. With the cap the efficiency is ${s.eta.toFixed(1)} %, above the target.`);
  else if (p > 0.9 * pm) warnings.push(`The output is ${fPct(p / pm, 0)} of the unclipped limit: real modulators stop short of 100 % duty, so distortion rises here. Leave margin or raise the supply.`);
  if (rl < 2) warnings.push(`A ${fR(rl)} load is below what most class-D stages are rated for (2 Ω, often 4 Ω in a bridge): check the data sheet’s minimum load and current limit.`);
  if (s.preset !== 'custom' && s.tsw === 0) notes.push('Integrated parts do not publish switching times or gate charge: the idle switching loss is inside the quiescent current, but the part that grows with load current is not modelled, so efficiency at high power is slightly optimistic.');
  if (p < 0.05 * pm) notes.push(`At ${fPct(p / pm, 1)} of full power the fixed losses (idle current, gate drive, C_oss) dominate; music spends most of its time here.`);
  notes.push(
    'Resistive load, sine output, constant on-resistance: R_DS(on) rises with temperature, so use the hot value for the thermal design.',
    'Not included: inductor core loss, body-diode reverse recovery and dead-time losses, idle ripple-current loss beyond the quiescent current.',
  );

  report.summary = `${(s.eta).toFixed(1)} % at ${nch} × ${fW(p)} into ${fR(rl)} · ${bridge === 'fb' ? 'full bridge' : 'half bridge'} on ${si(vbus, 'V', 3)} · ${fW(d.heatAmp)} of heat (class AB ${fW(nch * ab.pd)})`;
  report.details = { ...L, loss: d.loss, pq: d.pq, heatAmp: d.heatAmp, eta: d.eta, rds, pmax: pm, vpkMax: vpkMax(stage), etaAB: ab.eta, pdAB: ab.pd, psAB: ab.ps, pin };
  report.graphs = graphs(stage, p, nch, s.iq, s.iqAB, pm);
  return report;
}

function graphs(st: Stage, p: number, nch: number, iq: number, iqAB: number, pm: number): GraphSpec[] {
  const lo = pm / 1e4;
  const xs = Array.from({ length: 161 }, (_, i) => lo * (pm / lo) ** (i / 160));
  if (!xs.includes(p)) xs.push(p), xs.sort((a, b) => a - b);
  const effD = xs.map((x) => 100 * classD(st, x, nch, iq).eta);
  const effAB = xs.map((x) => 100 * classAB(st.bridge, st.vbus, st.rl, x, iqAB).eta);
  const eff: GraphSpec = {
    id: 'efficiency',
    title: 'Efficiency vs output',
    subtitle: `${nch} channel${nch > 1 ? 's' : ''} driven equally; class AB on the same supply`,
    x: { label: 'Output per channel', unit: 'W', log: true },
    y: [{ id: 'e', label: 'Efficiency', unit: '%', min: 0, max: 100 }],
    series: [
      { label: 'Class D', x: xs, y: effD, axis: 'e', color: '#1f4e5f', width: 2.4 },
      { label: 'Class AB', x: xs, y: effAB, axis: 'e', color: '#c47b17', width: 2 },
    ],
    vlines: [{ value: pm, label: 'P_max', color: '#8b1e1e', dash: [5, 4] }],
    markers: [{ x: p, y: 100 * classD(st, p, nch, iq).eta, axis: 'e', label: `${(100 * classD(st, p, nch, iq).eta).toFixed(1)} %` }],
  };
  const lin = Array.from({ length: 161 }, (_, i) => (pm * i) / 160);
  if (!lin.includes(p)) lin.push(p), lin.sort((a, b) => a - b);
  const heat: GraphSpec = {
    id: 'heat',
    title: 'Heat vs output',
    subtitle: 'Whole device; class-D heat excludes the inductor DCR loss',
    x: { label: 'Output per channel', unit: 'W' },
    y: [{ id: 'w', label: 'Dissipation', unit: 'W', includeZero: true }],
    series: [
      { label: 'Class D (amplifier)', x: lin, y: lin.map((x) => classD(st, x, nch, iq).heatAmp), axis: 'w', color: '#1f4e5f', width: 2.4 },
      { label: 'Class D conduction', x: lin, y: lin.map((x) => nch * channelLosses(st, x).cond), axis: 'w', color: '#4f8a8b', width: 1.4, dash: [4, 3] },
      { label: 'Class AB', x: lin, y: lin.map((x) => nch * classAB(st.bridge, st.vbus, st.rl, x, iqAB).pd), axis: 'w', color: '#c47b17', width: 2 },
    ],
    vlines: [{ value: p, label: fW(p), color: '#9a8f7a' }],
  };
  return [eff, heat];
}

const known = <T extends string>(name: string, ok: readonly T[]) => (raw: unknown): T => {
  const v = String(raw) as T;
  if (!ok.includes(v)) throw new InputError(`${name} must be one of ${ok.map((o) => JSON.stringify(o)).join(', ')}.`, [`${name} accepts only ${ok.map((o) => JSON.stringify(o)).join(', ')}.`]);
  return v;
};

/** A preset label stays only while its values are untouched. */
function sync(s: ClassDState): void {
  const p = PRESETS[s.preset];
  if (p && PRESET_KEYS.some((k) => (typeof p[k] === 'number' ? Math.abs((s[k] as number) - (p[k] as number)) > 1e-12 * Math.max(1, Math.abs(p[k] as number)) : s[k] !== p[k]))) s.preset = 'custom';
}

const custom = { preset: 'custom', bridge: 'fb' as Bridge, vbus: 48, nch: 1, iq: 0.02, rds: 0.05, rdsUnit: 'mΩ', fsw: 400e3, fswUnit: 'kHz', tsw: 20e-9, qg: 20e-9, vdrv: 12, coss: 300e-12, dcr: 0.02, dcrUnit: 'mΩ', rl: 8, iqAB: 0.05 };

export const def: CalcDef<ClassDState> = {
  id: ID,
  version: '0.1.1',
  method:
    'Per-switch losses after IR AN-1070 (Cerezo): conduction I_rms²·R_DS(on), switching ½·V_bus·|i|·(t_r + t_f)·f_sw + ½·C_oss·V_bus²·f_sw, gate 2·Q_g·V_drv·f_sw per leg, plus inductor DCR and V_bus·I_q; unclipped power limit from TI TPA3116D2 (SLOS708G) eq. 2; class AB as ideal class B plus bias (Sedra & Smith §12.3); presets from the TPA3116D2 and TPA3255 (SLASEA8A) data sheets.',
  fields,
  defaults,
  solve: {
    default: 'eta',
    analysis: 'eta',
    options: [
      { key: 'eta', label: 'Efficiency and heat at an output power' },
      { key: 'rds', label: 'Largest on-resistance for a target efficiency' },
    ],
  },
  controls: { bridge: known('bridge', ['fb', 'hb'] as const), preset: known('preset', ['tpa3116', 'tpa3255', 'custom'] as const) },
  sync,
  compute,
  examples: [
    { id: 'tpa3116-20w', label: 'TPA3116D2, 24 V, 2 × 20 W into 4 Ω', state: defaults() },
    { id: 'tpa3116-eq2', label: 'TPA3116D2 at 21 V, 4 Ω, no filter R: 49 W limit (data sheet eq. 2)', state: { ...defaults(), vbus: 21, dcr: 0, pout: 1, preset: 'custom' } },
    { id: 'tpa3255-100w', label: 'TPA3255, 51 V, 2 × 100 W into 4 Ω', state: { ...defaults(), preset: 'tpa3255', ...(({ label: _l, rating: _r, ...p }) => p)(PRESETS.tpa3255), pout: 100, dcr: 0.02 } },
    { id: 'idle-1w', label: 'TPA3116D2 at 2 × 1 W: idle current dominates', state: { ...defaults(), pout: 1 } },
    { id: 'discrete-rds', label: 'Discrete 48 V bridge, 8 Ω, 100 W: R_DS(on) for 95 %', state: { ...defaults(), ...custom, solveFor: 'rds', pout: 100, eta: 95 } },
    { id: 'half-bridge', label: 'Half bridge on ±24 V (48 V bus), 4 Ω, 50 W', state: { ...defaults(), ...custom, bridge: 'hb', rl: 4, pout: 50 } },
  ],
};
