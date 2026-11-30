/** CAN / CAN FD bit timing — calculator definition (inputs, solve-for, report). DOM-free. */

import type { CalcDef, CalcReport, ErrorDetailItem, GraphSpec, ResultItem, TableSpec } from '@/core/calc/types';
import { InputError, emptyReport, errorReport, failReport } from '@/core/calc/types';
import type { FieldSpec } from '@/core/form/form';
import { si } from '@/core/units';
import { U_FREQ, U_LEN, withDefault } from '@/core/unitsets';
import { CTL, IPT, type Cand, type CtlKey, type Proto, type Seg, design, dfClassic, dfFd, maxLength, maxLengthTol, nbtOf, propNeeded, rateOf, spOf, split, tProp, tqOf } from './model';

export const ID = 'protocol/can-bus-timing';

export interface CanState {
  /** 'timing': find BRP and segments for the target rates; 'rate': analyse the entered registers */
  solveFor: 'timing' | 'rate';
  proto: Proto;
  ctl: CtlKey;
  fclk: number;
  fclkUnit: string;
  /** Nominal (arbitration) bit rate, bit/s */
  rate: number;
  rateUnit: string;
  /** Nominal sample point, % */
  sp: number;
  brp: number;
  /** Prop_Seg + Phase_Seg1, tq */
  tseg1: number;
  /** Phase_Seg2, tq */
  tseg2: number;
  sjw: number;
  drate: number;
  drateUnit: string;
  dsp: number;
  dbrp: number;
  dtseg1: number;
  dtseg2: number;
  dsjw: number;
  /** Bus length between the two most distant nodes, m */
  len: number;
  lenUnit: string;
  /** Cable propagation delay, s/m */
  tCable: number;
  tCableUnit: string;
  /** Transceiver loop delay TXD → bus → RXD, s */
  tLoop: number;
  tLoopUnit: string;
  /** Extra delay per node, out and back (isolator channels, controller pins), s */
  tExtra: number;
  tExtraUnit: string;
  /** Clock tolerance of each node, fraction */
  dfOsc: number;
  dfOscUnit: string;
}

export const defaults = (): CanState => ({
  solveFor: 'timing',
  proto: 'classic',
  ctl: 'iso',
  fclk: 16e6,
  fclkUnit: 'MHz',
  rate: 500e3,
  rateUnit: 'kbit/s',
  sp: 87.5,
  brp: 2,
  tseg1: 13,
  tseg2: 2,
  sjw: 2,
  drate: 2e6,
  drateUnit: 'Mbit/s',
  dsp: 80,
  dbrp: 1,
  dtseg1: 31,
  dtseg2: 8,
  dsjw: 8,
  len: 40,
  lenUnit: 'm',
  tCable: 5e-9,
  tCableUnit: 'ns/m',
  tLoop: 255e-9,
  tLoopUnit: 'ns',
  tExtra: 0,
  tExtraUnit: 'ns',
  dfOsc: 100e-6,
  dfOscUnit: 'ppm',
});

const U_RATE: Record<string, number> = { 'kbit/s': 1e3, 'Mbit/s': 1e6, 'bit/s': 1 };
const U_T: Record<string, number> = { ns: 1e-9, 'µs': 1e-6 };
const U_TPL: Record<string, number> = { 'ns/m': 1e-9, 'ns/ft': 1e-9 / 0.3048 };
const U_TOL: Record<string, number> = { ppm: 1e-6, '%': 1e-2 };
const isTiming = (_s: unknown, r: any) => r.solveFor === 'timing';
const isRate = (_s: unknown, r: any) => r.solveFor === 'rate';
const toTiming = (_s: unknown, r: any) => (r.solveFor = 'timing');
const toRate = (_s: unknown, r: any) => (r.solveFor = 'rate');
const reg = { solvable: true, solvedWhen: isTiming, onSolve: toTiming, onUnsolve: toRate, integer: true } as const;
const tgt = { solvable: true, solvedWhen: isRate, onSolve: toRate, onUnsolve: toTiming } as const;
const fd = (s: any) => s.proto === 'fd';

const fields: FieldSpec[] = [
  {
    kind: 'section',
    title: 'Protocol',
    fields: [
      {
        kind: 'select',
        key: 'proto',
        label: 'Protocol',
        options: [
          { value: 'classic', label: 'Classical CAN (one bit rate)' },
          { value: 'fd', label: 'CAN FD (arbitration + data phase)' },
        ],
        apply: (v, s) => {
          if (v === 'fd' && s.ctl === 'iso') s.ctl = 'fd';
        },
        help: 'CAN FD keeps the nominal bit rate for arbitration and acknowledge, and switches to a faster data bit rate between the BRS bit and the CRC delimiter.',
      },
      {
        kind: 'select',
        key: 'ctl',
        label: 'Register ranges',
        options: (Object.keys(CTL) as CtlKey[]).map((k) => ({ value: k, label: CTL[k].label })),
        apply: (v, s) => {
          if (v === 'iso' && s.proto === 'fd') s.proto = 'classic';
        },
        help: 'Limits the search for settings. CAN 2.0 minimum: BRP 1–32, Prop_Seg and Phase_Seg1 1–8 tq each, Phase_Seg2 2–8 tq, SJW 1–4, 8–25 tq per bit (Bosch). CAN FD controller: BRP 1–256, TSEG1 2–256, TSEG2 1–128, SJW 1–128 nominal; TSEG1 1–32, TSEG2 1–16, SJW 1–16 data (Microchip CAN FD module). Check your controller’s manual.',
      },
    ],
  },
  {
    kind: 'section',
    title: 'Clock and bit rate',
    fields: [
      { kind: 'number', key: 'fclk', symbol: 'f_CAN', label: 'CAN clock', units: withDefault(U_FREQ, 'MHz'), unitKey: 'fclkUnit', unitFamily: 'none', min: 1e5, max: 1e9, help: 'The clock that feeds the baud-rate prescaler (often the oscillator, or the oscillator / 2). One time quantum is BRP / f_CAN.' },
      { kind: 'number', key: 'dfOsc', symbol: 'Δf', label: 'Clock tolerance', units: U_TOL, unitKey: 'dfOscUnit', min: 0, max: 0.05, help: 'Worst-case frequency error of each node’s clock over temperature and ageing: about 50–150 ppm for a crystal, 0.3–0.5 % for a ceramic resonator. Compared with the tolerance the bit timing allows.' },
      { kind: 'number', key: 'rate', symbol: 'f_bit', label: 'Bit rate', units: U_RATE, unitKey: 'rateUnit', ...tgt, min: 0.1, max: 1e9, help: 'Nominal (arbitration) bit rate. Classical CAN runs up to 1 Mbit/s.' },
      { kind: 'number', key: 'sp', symbol: 'SP', label: 'Sample point', suffix: '%', ...tgt, min: 1, max: 99.7, help: 'Position of the sample point in the bit, (1 + TSEG1)/bit. Later sample points allow longer buses; earlier ones leave more phase buffer for clock tolerance. All nodes on a network should use the same value.' },
    ],
  },
  {
    kind: 'section',
    title: 'Nominal bit timing',
    fields: [
      { kind: 'number', key: 'brp', symbol: 'BRP', label: 'Prescaler', ...reg, min: 1, max: 1024, help: 'Baud-rate prescaler: tq = BRP / f_CAN. Enter the functional value (the register usually holds BRP − 1).' },
      { kind: 'number', key: 'tseg1', symbol: 'TSEG1', label: 'Prop + phase seg 1', suffix: 'tq', ...reg, min: 2, max: 256, help: 'Prop_Seg + Phase_Seg1, the time from the end of the sync segment to the sample point. The page splits it: Prop_Seg covers the bus round trip, the rest is Phase_Seg1.' },
      { kind: 'number', key: 'tseg2', symbol: 'TSEG2', label: 'Phase seg 2', suffix: 'tq', ...reg, min: 1, max: 128, help: 'Phase_Seg2, from the sample point to the end of the bit. It may not be shorter than the controller’s information processing time (up to 2 tq).' },
      { kind: 'number', key: 'sjw', symbol: 'SJW', label: 'Sync jump width', suffix: 'tq', ...reg, min: 1, max: 128, help: 'How far one resynchronisation may lengthen Phase_Seg1 or shorten Phase_Seg2. It may not exceed either phase segment; the largest allowed value gives the most clock tolerance.' },
    ],
  },
  {
    kind: 'section',
    title: 'Data phase (CAN FD)',
    visible: fd,
    fields: [
      { kind: 'number', key: 'drate', symbol: 'f_bit,D', label: 'Data bit rate', units: U_RATE, unitKey: 'drateUnit', ...tgt, min: 0.1, max: 1e9, visible: fd },
      { kind: 'number', key: 'dsp', symbol: 'SP_D', label: 'Data sample point', suffix: '%', ...tgt, min: 1, max: 99.7, visible: fd },
      { kind: 'number', key: 'dbrp', symbol: 'BRP_D', label: 'Data prescaler', ...reg, min: 1, max: 1024, visible: fd, help: 'Use the same prescaler as the nominal phase where possible, so the time quantum does not change at the bit-rate switch.' },
      { kind: 'number', key: 'dtseg1', symbol: 'TSEG1_D', label: 'Data prop + seg 1', suffix: 'tq', ...reg, min: 1, max: 64, visible: fd, help: 'Data-phase Prop_Seg + Phase_Seg1. Only one node transmits in the data phase, so the propagation segment may be 0.' },
      { kind: 'number', key: 'dtseg2', symbol: 'TSEG2_D', label: 'Data phase seg 2', suffix: 'tq', ...reg, min: 1, max: 32, visible: fd },
      { kind: 'number', key: 'dsjw', symbol: 'SJW_D', label: 'Data SJW', suffix: 'tq', ...reg, min: 1, max: 32, visible: fd },
    ],
  },
  {
    kind: 'section',
    title: 'Bus',
    fields: [
      { kind: 'number', key: 'len', symbol: 'L', label: 'Bus length', units: withDefault(U_LEN, 'm'), unitKey: 'lenUnit', min: 0, max: 1e4, help: 'Cable length between the two nodes furthest apart, including stubs on the path.' },
      { kind: 'number', key: 'tCable', symbol: 't_cable', label: 'Cable delay', units: U_TPL, unitKey: 'tCableUnit', min: 3.34e-9, max: 20e-9, limitNote: 'Nothing travels faster than light, which needs 3.34 ns per metre; twisted-pair CAN cable is about 5 ns/m.', help: 'Signal delay per metre: about 5 ns/m for CAN cable (velocity factor about 0.67).' },
      { kind: 'number', key: 'tLoop', symbol: 't_loop', label: 'Transceiver loop delay', units: U_T, unitKey: 'tLoopUnit', min: 0, max: 2e-6, help: 'TXD to bus to RXD delay of one transceiver, the larger of the two edges. 255 ns is the maximum the transceiver standard allows; data sheets often give 100–250 ns.' },
      { kind: 'number', key: 'tExtra', symbol: 't_ext', label: 'Extra node delay', units: U_T, unitKey: 'tExtraUnit', min: 0, max: 2e-6, help: 'Any other delay in a node’s transmit plus receive path, such as the two channels of a digital isolator (often 2 × 20–70 ns). Counted for both nodes of the round trip.' },
    ],
  },
];

const fT = (t: number, d = 3) => si(t, 's', d);
const fR = (r: number, d = 4) => si(r, 'bit/s', d);
const fL = (m: number) => si(m, 'm', 3);
const pct = (x: number, d = 3) => `${+(x * 100).toPrecision(d)} %`;
const tol = (x: number) => (x < 1e-3 ? `${+(x * 1e6).toPrecision(3)} ppm` : pct(x));

function finite(name: string, v: unknown): number {
  if (typeof v !== 'number' || !Number.isFinite(v)) throw new InputError(`${name} is not a number.`, [`${name} needs a finite number.`]);
  return v;
}
function whole(name: string, v: unknown, lo: number): number {
  const x = finite(name, v);
  if (!Number.isInteger(x) || x < lo) throw new InputError(`${name} must be a whole number of ${lo} or more (not ${x}).`, ['Bit-timing registers count whole time quanta.']);
  return x;
}

export function compute(st: CanState): CalcReport {
  try {
    return run(st);
  } catch (e) {
    return { ...errorReport(ID, e), solveFor: st.solveFor };
  }
}

interface Phase {
  seg: Seg;
  tq: number;
  nbt: number;
  rate: number;
  sp: number;
  prop: number;
  ps1: number;
}

function run(st: CanState): CalcReport {
  const s: CanState = { ...st };
  if (!CTL[s.ctl]) throw new InputError(`Unknown register range "${String(s.ctl)}".`, ['Choose the CAN 2.0 minimum ranges or the CAN FD controller ranges.']);
  if (s.proto !== 'classic' && s.proto !== 'fd') throw new InputError(`Unknown protocol "${String(s.proto)}".`, ['Choose classical CAN or CAN FD.']);
  const isFd = s.proto === 'fd';
  if (isFd && s.ctl === 'iso')
    throw new InputError('The CAN 2.0 register ranges have no data phase.', ['CAN FD needs a controller with a second set of bit-timing registers for the data phase.', 'To fix it, choose the CAN FD controller ranges, or classical CAN.']);
  const c = CTL[s.ctl];
  const fclk = finite('CAN clock', s.fclk);
  if (!(fclk > 0)) throw new InputError('CAN clock must be more than 0.', ['The prescaler divides this clock into time quanta.']);
  const len = finite('Bus length', s.len);
  const tCable = finite('Cable delay', s.tCable);
  const tLoop = finite('Transceiver loop delay', s.tLoop);
  const tExtra = finite('Extra node delay', s.tExtra);
  const dfOsc = finite('Clock tolerance', s.dfOsc);
  if (len < 0 || tLoop < 0 || tExtra < 0 || dfOsc < 0 || !(tCable > 0)) throw new InputError('Delays, length and tolerance cannot be negative.', ['Enter the bus length, the delays and the clock tolerance as positive values (0 is allowed).']);
  const tp = tProp(len, tCable, tLoop, tExtra);
  const tNode = tLoop + tExtra;
  let cands: Cand[] = [];

  if (s.solveFor === 'timing') {
    const rate = finite('Bit rate', s.rate);
    const sp = finite('Sample point', s.sp) / 100;
    const drate = isFd ? finite('Data bit rate', s.drate) : 0;
    const dsp = isFd ? finite('Data sample point', s.dsp) / 100 : 0;
    if (!(rate > 0) || (isFd && !(drate > 0))) throw new InputError('Bit rate must be more than 0.', ['Enter the bit rate the network runs at, for example 500 kbit/s.']);
    cands = design({ proto: s.proto, ctl: s.ctl, nom: { fclk, rate, sp }, data: isFd ? { fclk, rate: drate, sp: dsp } : undefined, tp, tLoopTotal: tNode });
    if (!cands.length) return fail(s, noDesign(s, c.nom, fclk, rate, sp, isFd ? { rate: drate } : null));
    const b = cands[0];
    Object.assign(s, { brp: b.n.brp, tseg1: b.n.tseg1, tseg2: b.n.tseg2, sjw: b.n.sjw });
    if (b.d) Object.assign(s, { dbrp: b.d.brp, dtseg1: b.d.tseg1, dtseg2: b.d.tseg2, dsjw: b.d.sjw });
  } else if (s.solveFor !== 'rate') {
    throw new InputError(`Unknown solve-for choice "${String(s.solveFor)}".`, ['Click ◎ beside the prescaler (find the register settings) or beside the bit rate (analyse the entered registers).']);
  }

  const nSeg: Seg = { brp: whole('Prescaler', s.brp, 1), tseg1: whole('Prop + phase seg 1', s.tseg1, 2), tseg2: whole('Phase seg 2', s.tseg2, 1), sjw: whole('Sync jump width', s.sjw, 1) };
  checkSjw(nSeg, '');
  const n = phase(fclk, nSeg, propNeeded(tp, tqOf(fclk, nSeg.brp)), c.nom);
  let d: Phase | null = null;
  if (isFd) {
    const dSeg: Seg = { brp: whole('Data prescaler', s.dbrp, 1), tseg1: whole('Data prop + seg 1', s.dtseg1, 1), tseg2: whole('Data phase seg 2', s.dtseg2, 1), sjw: whole('Data SJW', s.dsjw, 1) };
    checkSjw(dSeg, 'data ');
    d = phase(fclk, dSeg, 0, c.data);
  }
  s.rate = n.rate;
  s.sp = n.sp * 100;
  if (d) {
    s.drate = d.rate;
    s.dsp = d.sp * 100;
  }

  // ── clock tolerance
  const dfs = d
    ? dfFd({ brp: n.seg.brp, nbt: n.nbt, ps1: n.ps1, ps2: n.seg.tseg2, sjw: n.seg.sjw }, { brp: d.seg.brp, nbt: d.nbt, ps1: d.ps1, ps2: d.seg.tseg2, sjw: d.seg.sjw })
    : Object.values(dfClassic(n.ps1, n.seg.tseg2, n.seg.sjw, n.nbt));
  const df = Math.min(...dfs);
  const err = s.solveFor === 'timing' ? n.rate / st.rate - 1 : 0;
  const derr = s.solveFor === 'timing' && d ? d.rate / st.drate - 1 : 0;
  const need = dfOsc + Math.max(Math.abs(err), Math.abs(derr));
  const dfOk = need <= df * (1 + 1e-9);

  // ── propagation
  const propOk = n.prop * n.tq >= tp * (1 - 1e-9) && n.ps1 >= 1 && n.prop <= c.nom.propMax;
  const dfAt = (ps1: number) =>
    Math.min(...(d ? dfFd({ brp: n.seg.brp, nbt: n.nbt, ps1, ps2: n.seg.tseg2, sjw: n.seg.sjw }, { brp: d.seg.brp, nbt: d.nbt, ps1: d.ps1, ps2: d.seg.tseg2, sjw: d.seg.sjw }) : Object.values(dfClassic(ps1, n.seg.tseg2, n.seg.sjw, n.nbt))));
  const lm = maxLengthTol(n.seg.tseg1, n.seg.sjw, n.tq, c.nom, tCable, tNode, need, dfAt);
  const lMax = lm.len;
  const sjwOk = n.seg.sjw <= n.ps1;

  // ── TDC (data phase)
  const tSpD = d ? (1 + d.seg.tseg1) * d.tq : 0;
  const tdcNeeded = d ? tNode > tSpD * (1 - 1e-12) : false;
  const tSsp = tNode + tSpD;

  const pass = propOk && dfOk && sjwOk;
  const report: CalcReport = { ...emptyReport(ID), solveFor: s.solveFor };
  const { warnings, notes } = report;
  report.status = pass ? { text: 'TIMING OK', tone: 'pass' } : { text: 'CHECK TIMING', tone: 'fail' };
  const solvedT = s.solveFor === 'timing';
  const item = (key: string, label: string, value: number | string | null, unit: string, display: string, extra: Partial<ResultItem> = {}): ResultItem => ({ key, label, value, unit, display, ...extra });
  const segTxt = (p: Phase) => `BRP ${p.seg.brp} · 1 + ${p.seg.tseg1} + ${p.seg.tseg2} tq · SJW ${p.seg.sjw}`;
  const R: ResultItem[] = [];
  const settings = [
    item('settings', isFd ? 'Nominal settings' : 'Register settings', segTxt(n), '', segTxt(n), { primary: true, tone: solvedT ? 'solved' : '', note: `tq ${fT(n.tq)} · ${n.nbt} tq per bit` }),
    ...(d ? [item('dsettings', 'Data settings', segTxt(d), '', segTxt(d), { primary: true, tone: solvedT ? 'solved' : '', note: `tq ${fT(d.tq)} · ${d.nbt} tq per bit` })] : []),
  ];
  const rateItems = [
    item('rate', isFd ? 'Nominal bit rate' : 'Bit rate', n.rate, 'bit/s', fR(n.rate), { symbol: 'f_bit', solved: !solvedT, primary: !isFd || !solvedT, note: err ? `${pct(err, 3)} from ${fR(st.rate)}` : `bit time ${fT(1 / n.rate)}`, tone: Math.abs(err) > 1e-9 ? 'warn' : '' }),
    item('sp', 'Sample point', n.sp * 100, '%', pct(n.sp), { symbol: 'SP', solved: !solvedT, primary: !isFd, note: solvedT && Math.abs(n.sp * 100 - st.sp) > 1e-9 ? `target ${st.sp} %` : `${1 + n.seg.tseg1} of ${n.nbt} tq` }),
    ...(d
      ? [
          item('drate', 'Data bit rate', d.rate, 'bit/s', fR(d.rate), { symbol: 'f_bit,D', solved: !solvedT, primary: !solvedT, note: derr ? `${pct(derr, 3)} from ${fR(st.drate)}` : `bit time ${fT(1 / d.rate)}`, tone: Math.abs(derr) > 1e-9 ? 'warn' : '' }),
          item('dsp', 'Data sample point', d.sp * 100, '%', pct(d.sp), { symbol: 'SP_D', solved: !solvedT, note: `${1 + d.seg.tseg1} of ${d.nbt} tq` }),
        ]
      : []),
  ];
  // in analysis mode the solved rate comes first
  if (solvedT) R.push(...settings, ...rateItems);
  else R.push(...rateItems, ...settings.map((x) => ({ ...x, primary: false })));
  R.push(
    item('lMax', 'Max bus length', lMax, 'm', lMax > 0 ? fL(lMax) : 'none', { symbol: 'L_max', primary: true, tone: propOk ? (len > lMax ? 'warn' : '') : 'fail', note: `bus ${fL(len)} ${propOk ? 'fits' : 'too long'} · limit: ${lm.by}` }),
    item('df', 'Allowed clock tolerance', df, '', tol(df), { symbol: 'Δf_max', primary: true, tone: dfOk ? 'pass' : 'fail', note: `needs ${tol(need)}${err || derr ? ' incl. bit-rate error' : ''}` }),
  );
  if (d) R.push(item('tdc', 'Transmitter delay comp.', tdcNeeded ? 'needed' : 'not needed', '', tdcNeeded ? 'needed' : 'not needed', { primary: !solvedT ? false : true, tone: tdcNeeded ? 'warn' : '', note: `loop ${fT(tNode)} vs data SP ${fT(tSpD)}` }));
  // register write-back (solved in the design mode)
  const regs = (p: Phase, pre: string, grp: string) => [
    item(`${pre}brp`, 'Prescaler BRP', p.seg.brp, '', String(p.seg.brp), { group: grp, solved: solvedT, note: `register ${p.seg.brp - 1}` }),
    item(`${pre}tseg1`, 'TSEG1 = Prop + Phase 1', p.seg.tseg1, 'tq', `${p.seg.tseg1} tq`, { group: grp, solved: solvedT, note: `register ${p.seg.tseg1 - 1}` }),
    item(`${pre}tseg2`, 'TSEG2 = Phase 2', p.seg.tseg2, 'tq', `${p.seg.tseg2} tq`, { group: grp, solved: solvedT, note: `register ${p.seg.tseg2 - 1}` }),
    item(`${pre}sjw`, 'SJW', p.seg.sjw, 'tq', `${p.seg.sjw} tq`, { group: grp, solved: solvedT, note: `register ${p.seg.sjw - 1}` }),
    item(`${pre}tq`, 'Time quantum', p.tq, 's', fT(p.tq), { group: grp, symbol: 'tq' }),
    item(`${pre}nbt`, 'Bit length', p.nbt, 'tq', `${p.nbt} tq = ${fT(p.nbt * p.tq)}`, { group: grp }),
  ];
  R.push(...regs(n, '', isFd ? 'Nominal bit' : 'Bit timing'));
  R.push(
    item('prop', 'Prop_Seg (assigned)', n.prop, 'tq', `${n.prop} tq = ${fT(n.prop * n.tq)}`, { group: 'Propagation', tone: propOk ? '' : 'fail', note: `needed ${propNeeded(tp, n.tq)} tq${n.prop > propNeeded(tp, n.tq) ? `; the rest of TSEG1 beyond Phase_Seg1 ≤ ${c.nom.ps1Max} tq` : ''}` }),
    item('ps1', 'Phase_Seg1 (rest)', n.ps1, 'tq', `${n.ps1} tq`, { group: 'Propagation', tone: n.ps1 >= 1 && sjwOk ? '' : 'fail' }),
    item('tProp', 'Round-trip delay', tp, 's', fT(tp), { group: 'Propagation', symbol: 'T_PROP', note: `2 × (${fT(tLoop)} + ${fT(tExtra)} + ${fL(len)} × ${si(tCable, 's/m', 3)})` }),
    item('propMargin', 'Prop_Seg margin', n.prop * n.tq - tp, 's', fT(n.prop * n.tq - tp), { group: 'Propagation', tone: propOk ? '' : 'fail' }),
  );
  if (d) {
    R.push(...regs(d, 'd', 'Data bit'));
    R.push(
      item('tSpD', 'Data sample point time', tSpD, 's', fT(tSpD), { group: 'Transmitter delay compensation', note: '(1 + TSEG1_D) × tq_D' }),
      item('tSsp', 'Secondary sample point', tSsp, 's', fT(tSsp), { group: 'Transmitter delay compensation', note: 'loop delay + data SP offset, from the start of the transmitted bit' }),
      item('sspBits', 'SSP in data bits', tSsp * d.rate, '', `${(tSsp * d.rate).toFixed(2)} bit`, { group: 'Transmitter delay compensation' }),
      item('tdcoClk', 'SSP offset', (1 + d.seg.tseg1) * d.seg.brp, 'clk', `${(1 + d.seg.tseg1) * d.seg.brp} CAN clocks`, { group: 'Transmitter delay compensation', note: 'register encoding varies by controller' }),
    );
  }
  const condNames = d ? ['1: SJW, arbitration', '2: phase segs, arbitration', '3: SJW, data', '4: error flag after data', '5: bit-rate switch'] : ['II: SJW (10 bits)', 'I: phase segments (13 bits)']; // dfClassic order: [SJW, phase segments]
  const order = d ? [0, 1, 2, 3, 4] : [1, 0];
  for (const i of order) R.push(item(`df${i + 1}`, `Condition ${condNames[i]}`, dfs[i], '', tol(dfs[i]), { group: 'Clock tolerance', tone: dfs[i] === df ? 'warn' : '' }));
  R.push(item('dfNeed', 'Clock error to cover', need, '', tol(need), { group: 'Clock tolerance', note: err || derr ? 'oscillator + bit-rate error' : 'oscillator', tone: dfOk ? '' : 'fail' }));
  report.results = R;

  // ── warnings
  if (!propOk)
    warnings.push(
      n.ps1 < 1
        ? `The round trip ${fT(tp)} needs all of TSEG1 (${n.seg.tseg1} tq = ${fT(n.seg.tseg1 * n.tq)}) and leaves no phase segment 1: arbitration fails at this length. Shorten the bus below ${lMax > 0 ? fL(lMax) : '0 m'}, move the sample point later or lower the bit rate.`
        : `Prop_Seg can be at most ${c.nom.propMax} tq here, less than the ${propNeeded(tp, n.tq)} tq the round trip of ${fT(tp)} needs. Use the CAN FD controller ranges, a longer tq or a shorter bus.`,
    );
  else if (!sjwOk) warnings.push(`Only ${n.ps1} tq of phase segment 1 is left after the round trip, less than SJW = ${n.seg.sjw} tq: a resynchronisation could move the sample point into the propagation segment. Lower SJW to ${Math.max(1, n.ps1)} or shorten the bus below ${fL(lMax)}.`);
  if (!dfOk) warnings.push(`These settings allow only ${tol(df)} clock error, but the clocks may be ${tol(need)} off${err || derr ? ' (including the bit-rate error)' : ''}. Use a better oscillator, a larger SJW and phase segments, or ${isFd ? 'equal prescalers in both phases' : 'more tq per bit'}.`);
  if (Math.abs(err) > 1e-9 || Math.abs(derr) > 1e-9) warnings.push(`No prescaler divides ${si(fclk, 'Hz', 6)} into a whole number of tq per bit at the target: the bit rate is ${pct(Math.abs(err) > 1e-9 ? err : derr, 3)} off, which uses up clock tolerance. Pick a CAN clock that is a multiple of the bit rate (16, 20, 40 or 80 MHz for the common rates).`);
  if (n.seg.tseg2 < IPT) warnings.push(`Phase segment 2 of ${n.seg.tseg2} tq is shorter than the 2 tq information processing time some controllers need; use at least 2 tq.`);
  if (n.rate > 1e6 * (1 + 1e-9)) warnings.push(`${fR(n.rate)} is above the 1 Mbit/s that classical CAN arbitration is specified for. For faster data use CAN FD with a nominal rate of 1 Mbit/s or less.`);
  if (s.solveFor === 'rate') {
    const outside = rangeIssues(n, c.nom, '').concat(d ? rangeIssues(d, c.data, 'data ') : []);
    if (outside.length) warnings.push(`Outside the ${c.label}: ${outside.join(', ')}. Check that your controller accepts these values.`);
  }
  if (d) {
    if (d.tq < n.tq * (1 - 1e-9)) warnings.push(`The data time quantum (${fT(d.tq)}) is shorter than the nominal one (${fT(n.tq)}): the phase error left at the bit-rate switch can be a whole nominal tq. Use equal prescalers, or a smaller nominal prescaler.`);
    if (d.rate < n.rate * (1 - 1e-9)) warnings.push(`The data bit rate (${fR(d.rate)}) is below the nominal bit rate: the data phase would slow the frame down. Use the bit-rate switch only for a faster data phase.`);
    if (tdcNeeded) warnings.push(`The loop delay (${fT(tNode)}) is longer than the time to the data sample point (${fT(tSpD)}), so the transmitter would see its own bits late and flag bit errors. Enable transmitter delay compensation (automatic measurement) with the secondary sample point offset at the data sample point.`);
  }
  if (solvedT && cands.length > 1) notes.push(`${cands.length} register settings meet the targets; the table lists them, best first (usable, exact rate, closest sample point, most clock tolerance, smallest prescaler).`);
  notes.push(
    'Prop_Seg is the whole number of tq that covers the round trip; the rest of TSEG1 is Phase_Seg1, which the clock-tolerance conditions use (Bosch 1999, Microchip DS70005629C).',
    'The maximum bus length lets Prop_Seg grow while Phase_Seg1 stays at least SJW and the clock tolerance still covers the oscillators. Stubs, connectors and slow edges add delay that is not modelled.',
  );
  report.summary = `${isFd ? 'CAN FD' : 'CAN'} · ${si(fclk, 'Hz', 4)} · ${fR(n.rate)}${d ? ` / ${fR(d.rate)}` : ''} · SP ${pct(n.sp)}${d ? ` / ${pct(d.sp)}` : ''} · ${fL(len)} bus · Δf ≤ ${tol(df)}`;
  report.details = { nom: n, data: d, dfs, df, tProp: tp, lMax, need, tSsp, tdcNeeded };
  if (solvedT) report.tables.push(candTable(cands, need, isFd));
  report.graphs = graphs(n, d, df, tp, need, c.nom, tCable, tLoop, tExtra, len, (f) => maxLengthTol(n.seg.tseg1, n.seg.sjw, 1 / (f * n.nbt), c.nom, tCable, tNode, need, dfAt).len);
  return report;
}

function phase(fclk: number, seg: Seg, pNeed: number, r: (typeof CTL)['iso']['nom']): Phase {
  const { prop, ps1 } = pNeed > 0 ? split(seg.tseg1, pNeed, r) : { prop: 0, ps1: seg.tseg1 };
  return { seg, tq: tqOf(fclk, seg.brp), nbt: nbtOf(seg), rate: rateOf(fclk, seg), sp: spOf(seg), prop, ps1 };
}

function checkSjw(g: Seg, pre: string) {
  const name = pre ? 'Data SJW' : 'Sync jump width';
  if (g.sjw > g.tseg2)
    throw new InputError(`${name} (${g.sjw} tq) cannot be longer than ${pre}phase segment 2 (${g.tseg2} tq).`, [
      'A resynchronisation shortens phase segment 2 by up to SJW. If SJW were longer than the segment, the bit could end before the sample point.',
      `To fix it, use SJW ≤ ${g.tseg2} tq, or a longer ${pre}phase segment 2.`,
    ]);
  if (g.sjw > g.tseg1)
    throw new InputError(`${name} (${g.sjw} tq) cannot be longer than ${pre}TSEG1 (${g.tseg1} tq).`, [
      'A resynchronisation lengthens phase segment 1 by up to SJW, and phase segment 1 is part of TSEG1.',
      `To fix it, use SJW ≤ ${g.tseg1} tq.`,
    ]);
}

function rangeIssues(p: Phase, r: (typeof CTL)['iso']['nom'], pre: string): string[] {
  const o: string[] = [];
  if (p.seg.brp < r.brp[0] || p.seg.brp > r.brp[1]) o.push(`${pre}BRP ${p.seg.brp}`);
  if (p.seg.tseg1 < r.tseg1[0] || p.seg.tseg1 > r.tseg1[1]) o.push(`${pre}TSEG1 ${p.seg.tseg1}`);
  if (p.seg.tseg2 < r.tseg2[0] || p.seg.tseg2 > r.tseg2[1]) o.push(`${pre}TSEG2 ${p.seg.tseg2}`);
  if (p.seg.sjw > r.sjw) o.push(`${pre}SJW ${p.seg.sjw}`);
  if (p.nbt < r.nbt[0] || p.nbt > r.nbt[1]) o.push(`${pre}${p.nbt} tq per bit`);
  return o;
}

function fail(s: CanState, f: { msg: string; detail: ErrorDetailItem[] }): CalcReport {
  return failReport(ID, f.msg, f.detail, { solveFor: s.solveFor });
}

/** Why no setting was found: no whole tq count, no room for the sample point, or the data phase. */
function noDesign(s: CanState, r: (typeof CTL)['iso']['nom'], fclk: number, rate: number, spT: number, data: { rate: number } | null): { msg: string; detail: ErrorDetailItem[] } {
  const c = CTL[s.ctl];
  const whole = (f: number, rr: typeof r) => {
    for (let b = rr.brp[0]; b <= rr.brp[1]; b++) {
      const x = f / b;
      if (x < rr.nbt[0] - 0.5) break;
      if (Math.round(x) >= rr.nbt[0] && Math.round(x) <= rr.nbt[1] && Math.abs(x / Math.round(x) - 1) < 0.01) return true;
    }
    return false;
  };
  const howTq = (rr: typeof r) => `between ${rr.nbt[0]} and ${rr.nbt[1]} tq per bit with a prescaler of ${rr.brp[0]}–${rr.brp[1]}`;
  if (!whole(fclk / rate, r))
    return {
      msg: `No prescaler gives ${fR(rate)} from a ${si(fclk, 'Hz', 6)} CAN clock.`,
      detail: [
        `A bit is a whole number of time quanta, and a time quantum is a whole number of CAN clock periods (the prescaler). So the clock must divide into the bit rate as BRP × tq-per-bit, ${howTq(r)} (${c.label}), to within 1 %.`,
        { eq: `f_CAN / f_bit = ${+(fclk / rate).toPrecision(6)} clock periods per bit` },
        `To fix it, use a CAN clock that is a multiple of the bit rate (for 500 kbit/s: 8, 16, 20, 40 or 80 MHz), ${s.ctl === 'iso' ? 'choose the CAN FD controller ranges (more tq and a larger prescaler), ' : ''}or a different bit rate.`,
      ],
    };
  if (data && !whole(fclk / data.rate, c.data))
    return {
      msg: `No data prescaler gives ${fR(data.rate)} from a ${si(fclk, 'Hz', 6)} CAN clock.`,
      detail: [
        `The data bit also needs a whole number of time quanta: ${howTq(c.data)} in the data phase, to within 1 %.`,
        { eq: `f_CAN / f_bit,D = ${+(fclk / data.rate).toPrecision(6)} clock periods per bit` },
        'To fix it, use a CAN clock that is a multiple of the data bit rate (40 or 80 MHz suit 1, 2, 4, 5 and 8 Mbit/s), or a different data bit rate.',
      ],
    };
  // a whole tq count exists: either the bit is too short for the segments, or the sample point leaves no room
  let nMax = 0;
  for (let b = r.brp[0]; b <= r.brp[1]; b++) {
    const x = Math.round(fclk / (b * rate));
    if (x >= r.nbt[0] && x <= r.nbt[1]) nMax = Math.max(nMax, x);
  }
  if (nMax >= 5)
    return {
      msg: `The sample point (${+(spT * 100).toPrecision(4)} %) cannot be placed in a ${nMax} tq bit.`,
      detail: [
        'The sample point follows the 1 tq sync segment and TSEG1 (at least 2 tq), and is followed by phase segment 2 (at least 2 tq, the controller’s information processing time), all within the register ranges. A sample point very early or very late in the bit leaves no room for one of them.',
        { eq: `SP = (1 + TSEG1) / (1 + TSEG1 + TSEG2)` },
        'To fix it, use a sample point between about 60 % and 90 % (87.5 % and 80 % are common).',
      ],
    };
  return {
    msg: `${fR(rate)} from a ${si(fclk, 'Hz', 6)} CAN clock leaves too few time quanta per bit for the segments.`,
    detail: [
      'A nominal bit needs the 1 tq sync segment, at least 2 tq for TSEG1 (propagation and phase segment 1) and at least 2 tq for phase segment 2, the controller’s information processing time: 5 tq or more.',
      { eq: `f_CAN / f_bit = ${+(fclk / rate).toPrecision(6)} clock periods per bit` },
      'To fix it, use a faster CAN clock (at least 8 to 10 clock periods per bit) or a lower bit rate.',
    ],
  };
}

function candTable(cands: Cand[], need: number, isFd: boolean): TableSpec {
  const rows = cands.slice(0, 14).map((x) => ({
    brp: x.n.brp,
    bits: `1+${x.n.tseg1}+${x.n.tseg2}`,
    sjw: x.n.sjw,
    sp: +(x.sp * 100).toFixed(2),
    err: +(x.err * 100).toPrecision(3),
    ...(isFd ? { dbrp: x.d!.brp, dbits: `1+${x.d!.tseg1}+${x.d!.tseg2}`, dsjw: x.d!.sjw, dsp: +(x.dsp * 100).toFixed(2) } : {}),
    df: x.df,
  }));
  const columns = [
    { key: 'brp', label: 'BRP' },
    { key: 'bits', label: 'Sync+TSEG1+TSEG2', align: 'left' as const },
    { key: 'sjw', label: 'SJW' },
    { key: 'sp', label: 'SP %' },
    ...(isFd ? [{ key: 'dbrp', label: 'BRP_D' }, { key: 'dbits', label: 'Data bit', align: 'left' as const }, { key: 'dsjw', label: 'SJW_D' }, { key: 'dsp', label: 'SP_D %' }] : []),
    { key: 'err', label: 'Rate error %' },
    { key: 'df', label: 'Δf_max' },
  ];
  return {
    id: 'settings',
    title: 'Register settings that meet the targets',
    columns,
    rows,
    rowTones: cands.slice(0, 14).map((x) => (!x.ok || x.df < need ? 'fail' : Math.abs(x.err) + Math.abs(x.derr) > 1e-9 || x.df < 2 * need ? 'warn' : 'pass')),
    display: rows.map((r, i) => ({ ...Object.fromEntries(Object.entries(r).map(([k, v]) => [k, String(v)])), df: tol(cands[i].df), err: cands[i].err === 0 ? '0' : `${r.err}` })),
    note: `Red: the bus does not fit or the clock tolerance (${tol(need)} needed) is not met. Yellow: bit-rate error, or less than twice the needed tolerance. Values are functional; registers usually hold value − 1.`,
  };
}

function graphs(n: Phase, d: Phase | null, df: number, tp: number, need: number, r: (typeof CTL)['iso']['nom'], tCable: number, tLoop: number, tExtra: number, len: number, lAt: (rate: number) => number): GraphSpec[] {
  // 1. tolerance and bus length vs sample point, same BRP and tq per bit
  const xs: number[] = [];
  const dfY: number[] = [];
  const lY: number[] = [];
  const pNeed = propNeeded(tp, n.tq);
  for (let t2 = 1; t2 <= n.nbt - 3; t2++) {
    const t1 = n.nbt - 1 - t2;
    const ps1 = t1 - Math.min(pNeed, t1);
    const sj = Math.max(1, Math.min(r.sjw, ps1, t2));
    const sjL = Math.max(1, Math.min(r.sjw, t2));
    const dfs = d ? dfFd({ brp: n.seg.brp, nbt: n.nbt, ps1, ps2: t2, sjw: sj }, { brp: d.seg.brp, nbt: d.nbt, ps1: d.ps1, ps2: d.seg.tseg2, sjw: d.seg.sjw }) : Object.values(dfClassic(ps1, t2, sj, n.nbt));
    xs.push((100 * (1 + t1)) / n.nbt);
    dfY.push(100 * Math.min(...dfs));
    lY.push(Math.max(0, maxLength(t1, sjL, n.tq, { ...r, propMax: Infinity }, tCable, tLoop, tExtra)));
  }
  const order = xs.map((_, i) => i).sort((a, b) => xs[a] - xs[b]);
  const g1: GraphSpec = {
    id: 'df-sp',
    title: 'Tolerance and length vs sample point',
    subtitle: `BRP ${n.seg.brp}, ${n.nbt} tq per bit · Δf_max at this bus length, L_max with SJW = phase seg 2`,
    x: { label: 'Sample point', unit: '%' },
    y: [
      { id: 'df', label: 'Allowed clock tolerance', unit: '%', includeZero: true },
      { id: 'l', label: 'Max bus length', unit: 'm', side: 'right', includeZero: true },
    ],
    series: [
      { label: 'Δf_max', x: order.map((i) => xs[i]), y: order.map((i) => dfY[i]), axis: 'df', width: 2.2 },
      { label: 'L_max', x: order.map((i) => xs[i]), y: order.map((i) => lY[i]), axis: 'l', color: '#c47b17', width: 1.8 },
    ],
    hlines: [{ value: need * 100, label: `needed ${tol(need)}`, axis: 'df', color: '#8b1e1e', dash: [6, 4] }, ...(len > 0 ? [{ value: len, label: `bus ${fL(len)}`, axis: 'l', color: '#9a8f7a', dash: [3, 3] }] : [])],
    vlines: [{ value: n.sp * 100, label: `SP ${pct(n.sp)}`, color: '#9a8f7a' }],
    markers: [{ x: n.sp * 100, y: df * 100, axis: 'df', label: tol(df) }],
  };
  // 2. max bus length vs bit rate at the same segment proportions
  const frac = Math.max(0, n.seg.tseg1 - Math.max(1, n.seg.sjw)) / n.nbt;
  const rs = Array.from({ length: 121 }, (_, k) => 5e3 * (2e6 / 5e3) ** (k / 120));
  rs.push(n.rate);
  rs.sort((a, b) => a - b);
  // the same limit as the result card (Prop range, PS1 ≥ SJW, clock tolerance), at the same tq counts
  const lOf = (f: number) => Math.max(0, lAt(f));
  const g2: GraphSpec = {
    id: 'len-rate',
    title: 'Max bus length vs bit rate',
    subtitle: `same tq counts (${n.nbt} tq per bit) · Prop_Seg ≤ ${pct(frac)} of the bit · loop delay ${fT(tLoop + tExtra)} · ${si(tCable, 's/m', 3)}`,
    x: { label: 'Nominal bit rate', unit: 'bit/s', log: true },
    y: [{ id: 'l', label: 'Max bus length', unit: 'm', log: true }],
    series: [{ label: 'L_max', x: rs.filter((f) => lOf(f) > 0.1), y: rs.filter((f) => lOf(f) > 0.1).map(lOf), axis: 'l', width: 2.2 }],
    hlines: len > 0 ? [{ value: len, label: `bus ${fL(len)}`, axis: 'l', color: '#9a8f7a', dash: [3, 3] }] : [],
    markers: lOf(n.rate) > 0.1 ? [{ x: n.rate, y: lOf(n.rate), axis: 'l', label: `${fR(n.rate, 3)} · ${fL(lOf(n.rate))}` }] : [],
  };
  return g2.series![0].x.length > 1 ? [g1, g2] : [g1];
}

export const def: CalcDef<CanState> = {
  id: ID,
  version: '0.1.1',
  method:
    'Bosch bit timing (Hartwich & Bassemir, iCC 1999): tq = BRP/f_CAN, bit = 1 + TSEG1 + TSEG2 tq, Prop_Seg ≥ 2·(loop delay + extra + L·t_cable), oscillator conditions min(PS1,PS2)/(2(13·bit − PS2)) and SJW/(20·bit); CAN FD conditions 1–5 of ISO 11898-1:2015 as given in Microchip DS70005629C, transmitter delay compensation after Hartwich (iCC 2013). Design mode searches every prescaler and ranks the settings.',
  fields,
  defaults,
  // Harness notes: the design mode ranks settings (sample point first, then tolerance), so ◎ BRP from an analysed state may pick
  // different registers; the target sample point is rounded to whole tq, so analysing a design can return 75 % for an
  // 80 % target (round-trip flags expected). ◎ on the solved bit rate switches to design on purpose and may report that
  // no prescaler fits a clock the user typed (error after that click is legitimate).
  // different registers that give the same rate and sample point: the harness round-trip flag is expected there.
  solve: {
    default: 'timing',
    analysis: 'rate',
    options: [
      { key: 'timing', label: 'Find prescaler and segments for the bit rate' },
      { key: 'rate', label: 'Bit rate and checks for the entered registers' },
    ],
  },
  compute,
  examples: [
    { id: 'mcp-500k', label: '500 kbit/s from 16 MHz, 87.5 %, 40 m', state: defaults() },
    {
      id: 'mchp-fd',
      label: 'Microchip DS70005629C: CAN FD 500 k / 2 M at 80 MHz, 80 % → 0.78 %',
      state: { ...defaults(), proto: 'fd', ctl: 'fd', fclk: 80e6, rate: 500e3, sp: 80, drate: 2e6, dsp: 80, len: 40, tLoop: 255e-9, tExtra: 0 },
    },
    { id: 'bosch-max', label: 'Bosch 1999: Prop 1, PS1 = PS2 = SJW = 4 → 1.58 % at 125 kbit/s', state: { ...defaults(), solveFor: 'rate', fclk: 1.25e6, brp: 1, tseg1: 5, tseg2: 4, sjw: 4, len: 40, tLoop: 200e-9, tExtra: 0 } },
    { id: 'fd-5m', label: 'CAN FD 1 M / 5 Mbit/s at 40 MHz, isolated nodes (needs TDC)', state: { ...defaults(), proto: 'fd', ctl: 'fd', fclk: 40e6, rate: 1e6, sp: 80, drate: 5e6, dsp: 75, len: 20, tLoop: 190e-9, tExtra: 60e-9 } },
    { id: 'too-long', label: '1 Mbit/s over 60 m (bus too long)', state: { ...defaults(), ctl: 'fd', fclk: 40e6, rate: 1e6, sp: 87.5, len: 60 } },
  ],
};
