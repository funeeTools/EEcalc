/** I²S timing — calculator definition (inputs, solve-for, report). DOM-free. */

import type { CalcDef, CalcReport, GraphSpec, ResultItem, TableSpec } from '@/core/calc/types';
import { InputError, emptyReport, errorReport, failReport } from '@/core/calc/types';
import type { FieldSpec } from '@/core/form/form';
import { si } from '@/core/units';
import { U_FREQ, withDefault } from '@/core/unitsets';
import { type Edge, type Format, SPEC, divider, margins, msbOffset, sckOf, tdtr, thtr, type TimingIn } from './model';

export const ID = 'protocol/i2s-timing';

type TxKey = 'pcm1808t' | 'pcm1808c' | 'nxp' | 'custom';
type RxKey = 'pcm5242' | 'nxp' | 'custom';
type Role = 'tx' | 'rx' | 'ext';

export interface I2sState {
  solveFor: 'margin' | 'fs';
  /** Setup margin at the receiver: always an output (its ◎ selects the margin analysis) */
  setup: number;
  setupUnit: string;
  format: Format;
  fs: number;
  fsUnit: string;
  /** Bits per slot (SCK cycles per channel) */
  slot: number;
  /** Data word length, bits */
  word: number;
  /** Slots per frame (TDM); 2 for I²S, left- and right-justified */
  ch: number;
  mclk: number;
  mclkUnit: string;
  /** Allowed sample-rate error from the MCLK divider, fraction */
  fsTol: number;
  fsTolUnit: string;
  /** Which device generates SCK and WS */
  role: Role;
  /** SCK high time, % */
  duty: number;
  txDev: TxKey;
  tdMax: number;
  tdMaxUnit: string;
  tdMin: number;
  tdMinUnit: string;
  ref: Edge;
  /** Shortest SCK high/low the transmitter accepts as a target */
  tpwTx: number;
  tpwTxUnit: string;
  rxDev: RxKey;
  tSu: number;
  tSuUnit: string;
  tH: number;
  tHUnit: string;
  tpwRx: number;
  tpwRxUnit: string;
  /** Receiver maximum SCK, optional */
  fRx: number | null;
  fRxUnit: string;
  tpd: number;
  tpdUnit: string;
  lenCkTx: number;
  lenCkTxUnit: string;
  lenCkRx: number;
  lenCkRxUnit: string;
  lenSd: number;
  lenSdUnit: string;
}

const TX: Record<Exclude<TxKey, 'custom'>, { label: string; tdMax: number; tdMin: number; ref: Edge; tpwTx: number | null; controller: boolean }> = {
  pcm1808t: { label: 'TI PCM1808 ADC as target', tdMax: 40e-9, tdMin: -10e-9, ref: 'fall', tpwTx: null, controller: false },
  pcm1808c: { label: 'TI PCM1808 ADC as controller', tdMax: 20e-9, tdMin: -10e-9, ref: 'fall', tpwTx: 65e-9, controller: true },
  nxp: { label: 'UM11732 Table 1 transmitter (2.5 MHz)', tdMax: 300e-9, tdMin: 100e-9, ref: 'rise', tpwTx: 160e-9, controller: true },
};
const RX: Record<Exclude<RxKey, 'custom'>, { label: string; tSu: number; tH: number; tpwRx: number; fRx: number }> = {
  pcm5242: { label: 'TI PCM5242 DAC (3.3 V)', tSu: 8e-9, tH: 8e-9, tpwRx: 16e-9, fRx: 24.576e6 },
  nxp: { label: 'UM11732 Table 2 receiver (2.5 MHz)', tSu: 60e-9, tH: 0, tpwRx: 110e-9, fRx: 1 / 360e-9 },
};

export const defaults = (): I2sState => ({
  solveFor: 'margin',
  setup: 0,
  setupUnit: 'ns',
  format: 'i2s',
  fs: 48e3,
  fsUnit: 'kHz',
  slot: 32,
  word: 24,
  ch: 2,
  mclk: 12.288e6,
  mclkUnit: 'MHz',
  fsTol: 1e-4,
  fsTolUnit: '%',
  role: 'ext',
  duty: 50,
  txDev: 'pcm1808t',
  tdMax: 40e-9,
  tdMaxUnit: 'ns',
  tdMin: -10e-9,
  tdMinUnit: 'ns',
  ref: 'fall',
  tpwTx: 1.5 / 12.288e6,
  tpwTxUnit: 'ns',
  rxDev: 'pcm5242',
  tSu: 8e-9,
  tSuUnit: 'ns',
  tH: 8e-9,
  tHUnit: 'ns',
  tpwRx: 16e-9,
  tpwRxUnit: 'ns',
  fRx: 24.576e6,
  fRxUnit: 'MHz',
  tpd: 6.5e-9,
  tpdUnit: 'ps/mm',
  lenCkTx: 0.05,
  lenCkTxUnit: 'mm',
  lenCkRx: 0.05,
  lenCkRxUnit: 'mm',
  lenSd: 0.08,
  lenSdUnit: 'mm',
});

const U_T: Record<string, number> = { ns: 1e-9, 'µs': 1e-6, ps: 1e-12 };
const U_L: Record<string, number> = { mm: 1e-3, cm: 1e-2, m: 1, in: 0.0254 };
const U_TPD: Record<string, number> = { 'ps/mm': 1e-9, 'ps/in': 1e-12 / 0.0254, 'ns/m': 1e-9 };
const U_FS: Record<string, number> = { kHz: 1e3, Hz: 1, MHz: 1e6 };
const U_F = withDefault(U_FREQ, 'MHz');
const isTdm = (s: any) => s.format === 'tdm';

function applyTx(v: TxKey, s: any) {
  if (v === 'custom') return;
  const p = TX[v];
  Object.assign(s, { tdMax: p.tdMax, tdMin: p.tdMin, ref: p.ref });
  if (p.tpwTx != null) s.tpwTx = p.tpwTx;
  if (p.controller) s.role = 'tx';
  else if (s.role === 'tx') s.role = 'ext';
}
function applyRx(v: RxKey, s: any) {
  if (v === 'custom') return;
  Object.assign(s, RX[v]);
}

const fields: FieldSpec[] = [
  {
    kind: 'section',
    title: 'Audio format',
    fields: [
      {
        kind: 'select',
        key: 'format',
        label: 'Format',
        options: [
          { value: 'i2s', label: 'I²S (MSB one SCK after WS)' },
          { value: 'lj', label: 'Left-justified (MSB at WS)' },
          { value: 'rj', label: 'Right-justified (LSB at WS)' },
          { value: 'tdm', label: 'TDM (several slots per frame)' },
        ],
        apply: (v, s) => {
          if (v !== 'tdm') s.ch = 2;
          else if (s.ch < 4) s.ch = 8;
        },
        help: 'Where the data word sits in its slot. All formats latch data on the rising SCK edge. TDM layouts differ between devices; this page assumes the I²S-style one-SCK delay after a frame-sync edge.',
      },
      { kind: 'number', key: 'fs', symbol: 'f_s', label: 'Sample rate', units: U_FS, unitKey: 'fsUnit', solvable: true, min: 100, max: 1e8 },
      { kind: 'number', key: 'slot', symbol: 'N_slot', label: 'Bits per slot', integer: true, min: 4, max: 64, help: 'SCK cycles per channel: 16, 24 or 32 for most devices (32 → SCK = 64 fs in stereo).' },
      { kind: 'number', key: 'word', symbol: 'N_word', label: 'Data word', integer: true, min: 4, max: 64, help: 'Bits of audio data. When shorter than the slot, the unused bits are zero (I²S and left-justified pad after the LSB, right-justified before the MSB).' },
      { kind: 'number', key: 'ch', symbol: 'N_ch', label: 'Slots per frame', integer: true, min: 1, max: 32, visible: isTdm },
      { kind: 'number', key: 'mclk', symbol: 'MCLK', label: 'Master clock', units: U_F, unitKey: 'mclkUnit', unitFamily: 'none', min: 1e4, max: 1e9, help: 'The clock SCK is divided from: 12.288 MHz = 256 × 48 kHz, 11.2896 MHz = 256 × 44.1 kHz, 24.576 and 22.5792 MHz for 512 fs.' },
      { kind: 'number', key: 'fsTol', symbol: 'ε_fs', label: 'Allowed rate error', units: { '%': 1e-2, ppm: 1e-6 }, unitKey: 'fsTolUnit', min: 0, max: 0.1, help: 'How far the divided-down sample rate may be from the nominal one.' },
    ],
  },
  {
    kind: 'section',
    title: 'Clock',
    fields: [
      {
        kind: 'select',
        key: 'role',
        label: 'Clock source',
        options: [
          { value: 'ext', label: 'Separate controller (MCU, FPGA)' },
          { value: 'tx', label: 'Transmitter is controller' },
          { value: 'rx', label: 'Receiver is controller' },
        ],
        help: 'The device that drives SCK and WS. Its SCK reaches the other devices through their SCK traces; the transmitter’s data then travels to the receiver over SD.',
      },
      {
        kind: 'number', key: 'setup', symbol: 'M_su', label: 'Setup margin', units: U_T, unitKey: 'setupUnit', min: -1, max: 1,
        // always computed; ◎ switches to the margin analysis at the entered sample rate
        solvable: true, solvedWhen: () => true, onUnsolve: (_s, r) => (r.solveFor = 'margin'),
        help: 'Time to spare at the receiver between SD becoming valid and its setup window before the rising SCK edge. Always computed; click ◎ to analyse the entered sample rate.',
      },
      { kind: 'number', key: 'duty', symbol: 'D', label: 'SCK high time', suffix: '%', min: 5, max: 95, help: 'The specification asks for HIGH and LOW each at least 35 % of the period.' },
    ],
  },
  {
    kind: 'section',
    title: 'Transmitter',
    fields: [
      { kind: 'select', key: 'txDev', label: 'Device', options: [...(Object.keys(TX) as (keyof typeof TX)[]).map((k) => ({ value: k, label: TX[k].label })), { value: 'custom', label: 'Custom (data sheet)' }], apply: (v, s) => applyTx(v, s) },
      { kind: 'number', key: 'tdMax', symbol: 't_d,max', label: 'Data delay (max)', units: U_T, unitKey: 'tdMaxUnit', min: -1e-6, max: 1e-5, help: 'Latest SD change after the reference SCK edge.' },
      { kind: 'number', key: 'tdMin', symbol: 't_d,min', label: 'Data delay (min)', units: U_T, unitKey: 'tdMinUnit', min: -1e-6, max: 1e-5, help: 'Earliest SD change after the reference edge (the output hold). It may be negative: the PCM1808 can change its data 10 ns before the falling edge.' },
      { kind: 'select', key: 'ref', label: 'Delays measured from', options: [{ value: 'fall', label: 'SCK falling edge' }, { value: 'rise', label: 'SCK rising edge (spec style)' }], help: 'Codec data sheets usually give the delay from the falling edge, on which they change data; the I²S specification measures t_dtr and t_htr from the rising edge.' },
      { kind: 'number', key: 'tpwTx', symbol: 't_pw,TX', label: 'Min SCK high/low', units: U_T, unitKey: 'tpwTxUnit', min: 0, max: 1e-5, enabled: (s) => s.txDev !== 'pcm1808t', help: 'Shortest SCK high or low time the transmitter accepts when it is a target. For the PCM1808 it is 1.5 MCLK periods.' },
    ],
  },
  {
    kind: 'section',
    title: 'Receiver',
    fields: [
      { kind: 'select', key: 'rxDev', label: 'Device', options: [...(Object.keys(RX) as (keyof typeof RX)[]).map((k) => ({ value: k, label: RX[k].label })), { value: 'custom', label: 'Custom (data sheet)' }], apply: (v, s) => applyRx(v, s) },
      { kind: 'number', key: 'tSu', symbol: 't_su', label: 'Data setup time', units: U_T, unitKey: 'tSuUnit', min: -1e-6, max: 1e-5 },
      { kind: 'number', key: 'tH', symbol: 't_h', label: 'Data hold time', units: U_T, unitKey: 'tHUnit', min: -1e-6, max: 1e-5 },
      { kind: 'number', key: 'tpwRx', symbol: 't_pw,RX', label: 'Min SCK high/low', units: U_T, unitKey: 'tpwRxUnit', min: 0, max: 1e-5 },
      { kind: 'number', key: 'fRx', symbol: 'f_SCK,max', label: 'Max SCK', units: U_F, unitKey: 'fRxUnit', unitFamily: 'none', min: 1e3, max: 1e9, optional: true, zeroHint: 'none', help: 'Optional: the highest bit clock in the receiver’s data sheet.' },
    ],
  },
  {
    kind: 'section',
    title: 'Board',
    fields: [
      { kind: 'number', key: 'tpd', symbol: 't_pd', label: 'Trace delay', units: U_TPD, unitKey: 'tpdUnit', min: 3.34e-9, max: 20e-9, limitNote: 'Nothing travels faster than light, 3.34 ps per mm; PCB traces are about 5.5–7 ps/mm.' },
      { kind: 'number', key: 'lenCkTx', symbol: 'L_CK,TX', label: 'SCK trace to TX', units: U_L, unitKey: 'lenCkTxUnit', unitFamily: 'none', min: 0, max: 100, visible: (s) => s.role !== 'tx' },
      { kind: 'number', key: 'lenCkRx', symbol: 'L_CK,RX', label: 'SCK trace to RX', units: U_L, unitKey: 'lenCkRxUnit', unitFamily: 'none', min: 0, max: 100, visible: (s) => s.role !== 'rx' },
      { kind: 'number', key: 'lenSd', symbol: 'L_SD', label: 'SD trace TX → RX', units: U_L, unitKey: 'lenSdUnit', unitFamily: 'none', min: 0, max: 100 },
    ],
  },
];

const fT = (x: number, d = 3) => (x === 0 ? '0 ns' : si(x, 's', d));
const fF = (x: number, d = 4) => si(x, 'Hz', d);
const pct = (x: number, d = 3) => `${+(x * 100).toPrecision(d)} %`;
const lc = (x: string) => x[0].toLowerCase() + x.slice(1);

function finite(name: string, v: unknown): number {
  if (typeof v !== 'number' || !Number.isFinite(v)) throw new InputError(`${name} is not a number.`, [`${name} needs a finite number.`]);
  return v;
}

export function compute(st: I2sState): CalcReport {
  try {
    return run(st);
  } catch (e) {
    return { ...errorReport(ID, e), solveFor: st.solveFor };
  }
}

function sync(s: I2sState) {
  if (s.txDev !== 'custom' && TX[s.txDev]) {
    const p = TX[s.txDev];
    if (s.tdMax !== p.tdMax || s.tdMin !== p.tdMin || s.ref !== p.ref || (p.tpwTx != null && s.tpwTx !== p.tpwTx)) s.txDev = 'custom';
  }
  if (s.rxDev !== 'custom' && RX[s.rxDev]) {
    const p = RX[s.rxDev];
    if (s.tSu !== p.tSu || s.tH !== p.tH || s.tpwRx !== p.tpwRx || s.fRx !== p.fRx) s.rxDev = 'custom';
  }
}

function timing(s: I2sState, T: number): TimingIn {
  const cTx = s.role === 'tx' ? 0 : s.lenCkTx * s.tpd;
  const cRx = s.role === 'rx' ? 0 : s.lenCkRx * s.tpd;
  return { T, d: s.duty / 100, cTx, cRx, sd: s.lenSd * s.tpd, tdMax: s.tdMax, tdMin: s.tdMin, ref: s.ref, tSu: s.tSu, tH: s.tH };
}

interface Lim {
  key: string;
  label: string;
  tMin: number;
}

/** Each check as T ≥ tMin; every margin is linear in the SCK period. */
function limits(s: I2sState, tpwTx: number): Lim[] {
  const p0 = timing(s, 0);
  const m0 = margins(p0);
  const d = p0.d;
  const sSlope = s.ref === 'fall' ? 1 - d : 1;
  const hSlope = s.ref === 'fall' ? d : 0;
  const lin = (c0: number, k: number) => (k > 0 ? -c0 / k : c0 >= 0 ? -Infinity : Infinity);
  const out: Lim[] = [
    { key: 'setup', label: 'Setup at the receiver', tMin: lin(m0.setup, sSlope) },
    { key: 'hold', label: 'Hold at the receiver', tMin: lin(m0.hold, hSlope) },
    { key: 'pwRx', label: 'Receiver SCK high/low', tMin: s.role === 'rx' ? -Infinity : s.tpwRx / Math.min(d, 1 - d) },
    { key: 'pwTx', label: 'Transmitter SCK high/low', tMin: s.role === 'tx' ? -Infinity : tpwTx / Math.min(d, 1 - d) },
  ];
  if (s.fRx != null && s.fRx > 0) out.push({ key: 'fRx', label: 'Receiver maximum SCK', tMin: 1 / s.fRx });
  return out;
}

function run(st: I2sState): CalcReport {
  const s: I2sState = { ...st };
  if (!['i2s', 'lj', 'rj', 'tdm'].includes(s.format)) throw new InputError(`Unknown format "${String(s.format)}".`, ['Choose I²S, left-justified, right-justified or TDM.']);
  if (!['tx', 'rx', 'ext'].includes(s.role)) throw new InputError(`Unknown clock source "${String(s.role)}".`, ['Choose which device drives SCK and WS.']);
  if (s.ref !== 'fall' && s.ref !== 'rise') throw new InputError(`Unknown reference edge "${String(s.ref)}".`, ['Choose the falling or the rising SCK edge.']);
  for (const [k, n] of [['fs', 'Sample rate'], ['slot', 'Bits per slot'], ['word', 'Data word'], ['ch', 'Slots per frame'], ['mclk', 'Master clock'], ['fsTol', 'Allowed rate error'], ['duty', 'SCK high time'], ['tdMax', 'Data delay (max)'], ['tdMin', 'Data delay (min)'], ['tpwTx', 'Transmitter min SCK high/low'], ['tSu', 'Data setup time'], ['tH', 'Data hold time'], ['tpwRx', 'Receiver min SCK high/low'], ['tpd', 'Trace delay'], ['lenCkTx', 'SCK trace to TX'], ['lenCkRx', 'SCK trace to RX'], ['lenSd', 'SD trace']] as [keyof I2sState, string][]) finite(n, s[k]);
  if (!(s.fs > 0) || !(s.mclk > 0) || !(s.slot >= 1) || !(s.ch >= 1) || !(s.duty > 0 && s.duty < 100)) throw new InputError('Sample rate, master clock, slot and channel counts must be more than 0.', ['Enter a sample rate such as 48 kHz, a master clock such as 12.288 MHz, and the slot layout.']);
  const ch = s.format === 'tdm' ? s.ch : 2;
  s.ch = ch;
  if (s.word > s.slot)
    throw new InputError(`Data word (${s.word} bits) cannot be longer than the slot (${s.slot} bits).`, [
      'Each channel gets one slot of SCK cycles between WS edges, and the whole data word must fit in it (MSB first).',
      `To fix it, use at least ${s.word} bits per slot (32 is common), or a shorter data word.`,
    ]);
  if (s.tdMax < s.tdMin)
    throw new InputError(`Data delay max (${fT(s.tdMax)}) cannot be less than the minimum (${fT(s.tdMin)}).`, ['The minimum delay is the earliest the transmitter changes SD after the edge, the maximum the latest. Check the two data-sheet values.']);
  const tpwTx = s.txDev === 'pcm1808t' ? 1.5 / s.mclk : s.tpwTx;
  s.tpwTx = tpwTx;
  const fr = s.slot * ch;

  let lim = limits(s, tpwTx);
  let solvedBy = '';
  if (s.solveFor === 'fs') {
    const worst = lim.reduce((a, b) => (b.tMin > a.tMin ? b : a));
    if (worst.tMin === Infinity)
      return failReport(ID, 'No sample rate meets the receiver’s hold time with these delays.', [
        'With the transmitter delays measured from the rising edge, the time the old bit stays on SD after the receiver’s latching edge does not depend on the clock rate: it is the transmitter’s minimum delay plus the SD trace, minus any SCK skew towards the receiver.',
        { eq: 'hold margin = t_CK,TX + t_d,min + t_SD − t_CK,RX − t_h' },
        'To fix it, use a transmitter with a longer output hold, delay SD (a longer trace), or reduce the receiver’s hold time.',
      ], { solveFor: s.solveFor });
    // SCK is divided from MCLK by a whole number: take the fastest divider the timing allows, an even one (or 1)
    // so the divided clock keeps a 50 % duty cycle; with no timing limit (or a loose one) MCLK itself caps SCK.
    const sckT = worst.tMin > 0 ? 1 / worst.tMin : Infinity;
    let nDiv = Math.max(1, Math.ceil(s.mclk / sckT - 1e-9));
    if (nDiv > 1 && nDiv % 2) nDiv++;
    const fsMax = s.mclk / nDiv / fr;
    solvedBy = nDiv === 1 && s.mclk <= sckT ? `MCLK (SCK cannot be faster than MCLK ${fF(s.mclk)})` : `${lc(worst.label)} · SCK = MCLK / ${nDiv}`;
    if (fsMax > 1e8) return failReport(ID, `MCLK and the timing allow a sample rate above 100 MHz (${fF(fsMax)}).`, ['That is far beyond any audio device; check the master clock and the units of the delays.'], { solveFor: s.solveFor });
    if (fsMax < 100)
      return failReport(ID, `The timing only allows a sample rate of ${fF(fsMax)}, below the 100 Hz this page accepts.`, [
        `The ${lc(worst.label)} limits SCK to ${fF(sckT)}, and every frame needs ${fr} SCK cycles (${s.slot} bits × ${ch} slots).`,
        'Check the device times for a unit slip, or use fewer bits per slot.',
      ], { solveFor: s.solveFor });
    s.fs = fsMax;
  } else if (s.solveFor !== 'margin') {
    throw new InputError(`Unknown solve-for choice "${String(s.solveFor)}".`, ['Click ◎ beside the sample rate to find the highest one, or analyse the entered rate.']);
  }
  const sck = sckOf(s.fs, s.slot, ch);
  if (s.mclk < sck * (1 - 1e-9))
    throw new InputError(`Master clock (${fF(s.mclk)}) is slower than the bit clock it must give (${fF(sck)}).`, [
      `SCK is divided down from MCLK by a whole number, so MCLK must be at least as fast: SCK = f_s × bits per slot × slots = ${fF(s.fs)} × ${s.slot} × ${ch}.`,
      `To fix it, use an MCLK of at least ${fF(sck)} (256 × f_s is usual), fewer bits per slot, or a lower sample rate.`,
    ]);
  const T = 1 / sck;
  const p = timing(s, T);
  const m = margins(p);
  lim = limits(s, tpwTx);
  const tMin = Math.max(...lim.map((x) => x.tMin));
  const lw = lim.reduce((a, b) => (b.tMin > a.tMin ? b : a));
  const sckMax = tMin > 0 ? 1 / tMin : Infinity;
  const dv = divider(s.mclk, sck, s.slot, ch);
  const d = p.d;
  const hi = d * T;
  const lo = (1 - d) * T;
  const pwTxOk = s.role === 'tx' || Math.min(hi, lo) >= tpwTx * (1 - 1e-9);
  const pwRxOk = s.role === 'rx' || Math.min(hi, lo) >= s.tpwRx * (1 - 1e-9);
  const fRxOk = s.fRx == null || !(s.fRx > 0) || sck <= s.fRx * (1 + 1e-9);
  const snap = (x: number) => (Math.abs(x) < 1e-15 ? 0 : x);
  m.setup = snap(m.setup);
  m.hold = snap(m.hold);
  const pass = m.setup >= 0 && m.hold >= 0 && pwTxOk && pwRxOk && fRxOk;
  const dtr = tdtr(p);
  const htr = thtr(p);
  const spec = {
    pulse: Math.min(d, 1 - d) >= SPEC.pulse - 1e-12,
    tdtr: dtr <= SPEC.tdtr * T * (1 + 1e-12),
    thtr: htr >= -1e-15,
    tsr: s.tSu <= SPEC.tsr * T * (1 + 1e-12),
    thr: s.tH <= 1e-15,
  };

  const report: CalcReport = { ...emptyReport(ID), solveFor: s.solveFor };
  const { warnings, notes } = report;
  report.status = pass ? { text: 'TIMING OK', tone: 'pass' } : { text: 'TIMING FAILS', tone: 'fail' };
  const mt = (x: number) => (x >= 0 ? '' : 'fail');
  const item = (key: string, label: string, value: number | string | null, unit: string, display: string, extra: Partial<ResultItem> = {}): ResultItem => ({ key, label, value, unit, display, ...extra });
  const R: ResultItem[] = [];
  if (s.solveFor === 'fs') R.push(item('fs', 'Maximum sample rate', s.fs, 'Hz', fF(s.fs), { symbol: 'f_s,max', solved: true, primary: true, note: `limited by ${solvedBy}` }));
  R.push(
    item('sck', 'Bit clock SCK', sck, 'Hz', fF(sck), { symbol: 'SCK', primary: true, note: `${s.slot} bits × ${ch} slots × f_s · T = ${fT(T)}` }),
    item('setup', 'Setup margin', m.setup, 's', fT(m.setup), { symbol: 'M_su', primary: true, solved: true, tone: mt(m.setup), note: `T − arrival ${fT(m.arrive)} − t_su ${fT(s.tSu)}` }),
    item('hold', 'Hold margin', m.hold, 's', fT(m.hold), { symbol: 'M_h', primary: true, tone: mt(m.hold) }),
    item('div', 'MCLK divider', dv.n, '', `MCLK / ${dv.n}`, { primary: s.solveFor === 'margin', tone: Math.abs(dv.err) > s.fsTol * (1 + 1e-9) ? 'warn' : '', note: `${+(s.mclk / s.fs).toPrecision(6)} × f_s · fs error ${dv.err === 0 ? '0' : pct(dv.err)}` }),
    item('sckMax', 'Maximum SCK', sckMax, 'Hz', Number.isFinite(sckMax) ? fF(sckMax) : 'no limit', { group: 'Limits', tone: sck <= sckMax * (1 + 1e-9) ? '' : 'fail', note: `limited by ${lc(lw.label)}` }),
    item('fsMax', 'Maximum sample rate', sckMax / fr, 'Hz', Number.isFinite(sckMax) ? fF(sckMax / fr) : 'no limit', { group: 'Limits' }),
  );
  for (const l of lim) R.push(item(`lim_${l.key}`, l.label, l.tMin > 0 && Number.isFinite(l.tMin) ? 1 / l.tMin : null, 'Hz', l.tMin === Infinity ? 'never met' : l.tMin > 0 ? `SCK ≤ ${fF(1 / l.tMin)}` : 'no limit', { group: 'Limits', tone: l.tMin === Infinity ? 'fail' : '' }));
  R.push(
    item('ws', 'Word select (WS)', s.fs, 'Hz', fF(s.fs), { group: 'Frame', note: s.format === 'tdm' ? `frame sync, ${fr} SCK per frame` : `${s.slot} SCK low (left), ${s.slot} SCK high (right)` }),
    item('msb', 'MSB position', msbOffset(s.format, s.slot, s.word), 'SCK', `${msbOffset(s.format, s.slot, s.word)} SCK after the WS edge`, { group: 'Frame' }),
    item('mclkRatio', 'MCLK / f_s', s.mclk / s.fs, '', `${+(s.mclk / s.fs).toPrecision(6)}`, { group: 'Frame' }),
    item('fsActual', 'Sample rate from the divider', dv.fs, 'Hz', fF(dv.fs, 6), { group: 'Frame', tone: Math.abs(dv.err) > s.fsTol * (1 + 1e-9) ? 'warn' : '' }),
    item('dataRate', 'Payload per SD line', s.fs * s.word * ch, 'bit/s', si(s.fs * s.word * ch, 'bit/s', 4), { group: 'Frame', note: `${s.word} of ${s.slot} bits used` }),
    item('tHigh', 'SCK high / low', hi, 's', `${fT(hi)} / ${fT(lo)}`, { group: 'Timing at the receiver', tone: pwRxOk && pwTxOk ? '' : 'fail', note: `${s.role !== 'tx' ? `TX needs ${fT(tpwTx)}` : ''}${s.role === 'ext' ? ' · ' : ''}${s.role !== 'rx' ? `RX needs ${fT(s.tpwRx)}` : ''}` }),
    item('tdtr', 't_dtr from rising edge', dtr, 's', fT(dtr), { group: 'Timing at the receiver', note: s.ref === 'fall' ? `high time + ${fT(s.tdMax)}` : 'as entered' }),
    item('arrive', 'Data valid at the receiver', m.arrive, 's', fT(m.arrive), { group: 'Timing at the receiver', note: `SCK skew ${fT(p.cTx - p.cRx)} + t_dtr + SD ${fT(p.sd)}` }),
    item('tpwTx', 'TX min SCK high/low', tpwTx, 's', fT(tpwTx), { group: 'Timing at the receiver', solved: s.txDev === 'pcm1808t', note: s.txDev === 'pcm1808t' ? '1.5 MCLK periods (PCM1808)' : '' }),
    item('specPulse', 'HIGH and LOW ≥ 0.35 T', Math.min(d, 1 - d), '', `${(100 * Math.min(d, 1 - d)).toFixed(1)} % of T`, { group: 'UM11732 limits', tone: spec.pulse ? 'pass' : 'warn' }),
    item('specTdtr', 't_dtr ≤ 0.8 T', dtr / T, '', `${(100 * dtr / T).toFixed(1)} % of T`, { group: 'UM11732 limits', tone: spec.tdtr ? 'pass' : 'warn' }),
    item('specThtr', 't_htr ≥ 0', htr, 's', fT(htr), { group: 'UM11732 limits', tone: spec.thtr ? 'pass' : 'warn' }),
    item('specTsr', 'Receiver t_sr ≤ 0.2 T', s.tSu / T, '', `${(100 * s.tSu / T).toFixed(1)} % of T`, { group: 'UM11732 limits', tone: spec.tsr ? 'pass' : 'warn' }),
    item('specThr', 'Receiver t_hr ≤ 0', s.tH, 's', fT(s.tH), { group: 'UM11732 limits', tone: spec.thr ? 'pass' : 'warn' }),
  );
  report.results = R;

  if (m.setup < 0) warnings.push(`SD arrives ${fT(-m.setup)} too late for the receiver’s setup time: valid ${fT(m.arrive)} after its rising edge, plus ${fT(s.tSu)} setup, is longer than one SCK period (${fT(T)}). Lower the sample rate or slot width below SCK ${Number.isFinite(sckMax) ? fF(sckMax) : ''}, or use faster parts.`);
  if (m.hold < 0) warnings.push(`SD changes ${fT(-m.hold)} before the receiver’s hold time ends. ${s.ref === 'fall' ? 'Lower SCK (the falling-edge data change moves later as the period grows), reduce' : 'Reduce'} the SCK skew towards the transmitter, route SD longer, or check the transmitter’s minimum delay.`);
  if (!pwTxOk) warnings.push(`SCK high/low (${fT(Math.min(hi, lo))}) is shorter than the ${fT(tpwTx)} the transmitter needs${s.txDev === 'pcm1808t' ? ' (1.5 MCLK periods)' : ''}. Lower SCK${s.txDev === 'pcm1808t' ? ' or raise MCLK' : ''}.`);
  if (!pwRxOk) warnings.push(`SCK high/low (${fT(Math.min(hi, lo))}) is shorter than the ${fT(s.tpwRx)} the receiver needs. Lower SCK or bring the duty cycle closer to 50 %.`);
  if (!fRxOk) warnings.push(`SCK (${fF(sck)}) is above the receiver’s maximum of ${fF(s.fRx!)}. Use fewer bits per slot or a lower sample rate.`);
  if (Math.abs(dv.err) > s.fsTol * (1 + 1e-9)) warnings.push(`MCLK (${fF(s.mclk)}) does not divide evenly into SCK: dividing by ${dv.n} gives f_s = ${fF(dv.fs, 6)}, ${pct(dv.err)} off. Use an MCLK that is a multiple of SCK (${fF(sck * Math.max(1, Math.round(256 / fr)), 5)} for 256 f_s), or a fractional PLL.`);
  const out = [!spec.pulse && 'clock HIGH or LOW below 0.35 T', !spec.tdtr && 'transmitter delay above 0.8 T', !spec.thtr && 'transmitter hold below 0', !spec.tsr && 'receiver setup above 0.2 T', !spec.thr && 'receiver hold above 0'].filter(Boolean);
  if (out.length) notes.push(`Outside the I²S specification’s ratios (UM11732 Table 3): ${out.join(', ')}. The spec ratios guarantee that any two compliant parts work together; with these particular parts the margins above decide.`);
  if (dv.n > 1 && dv.n % 2 === 1) notes.push(`MCLK / ${dv.n} is an odd divider: unless the divider is built for 50 %, SCK has a ${Math.round((100 * (dv.n - 1)) / (2 * dv.n))}/${Math.round((100 * (dv.n + 1)) / (2 * dv.n))} % duty cycle. Enter that as the SCK high time.`);
  if ((s.txDev === 'pcm1808t' || s.txDev === 'pcm1808c') && fr !== 64) notes.push('The PCM1808 runs its interface at BCK = 64 f_s only: use 32-bit slots in stereo.');
  notes.push('The receiver latches SD (and WS) on the rising SCK edge. Margins use the SCK trace delays from the controller to each device and the SD trace; WS follows the same rules as SD.');
  if (s.format === 'tdm') notes.push('TDM: frame sync and slot layout vary between devices (one-SCK pulse or 50 % frame sync, MSB with or without a one-SCK delay); check the data sheets.');
  report.summary = `${s.format.toUpperCase()} · f_s ${fF(s.fs)} · ${s.slot}-bit slots × ${ch} · SCK ${fF(sck)} · MCLK/${dv.n} · setup ${fT(m.setup)}, hold ${fT(m.hold)}`;
  report.details = { T, sck, d, ch, setup: m.setup, hold: m.hold, arrive: m.arrive, dtr, htr, cTx: p.cTx, cRx: p.cRx, sd: p.sd, msb: msbOffset(s.format, s.slot, s.word), sckMax, limit: lw.key };
  report.tables.push(rateTable(s, ch));
  report.graphs = graphs(s, sck, sckMax, tpwTx, fr);
  return report;
}

const RATES = [8e3, 11.025e3, 16e3, 22.05e3, 32e3, 44.1e3, 48e3, 88.2e3, 96e3, 176.4e3, 192e3];

function rateTable(s: I2sState, ch: number): TableSpec {
  const rows = RATES.map((fs) => {
    const sck = sckOf(fs, s.slot, ch);
    const dv = divider(s.mclk, sck, s.slot, ch);
    return { fs, sck, n: s.mclk >= sck ? dv.n : null, fsA: s.mclk >= sck ? dv.fs : null, err: s.mclk >= sck ? dv.err : null };
  });
  return {
    id: 'rates',
    title: `Standard sample rates from MCLK ${fF(s.mclk)}`,
    columns: [
      { key: 'fs', label: 'f_s', unit: 'Hz' },
      { key: 'sck', label: 'SCK', unit: 'Hz' },
      { key: 'n', label: 'MCLK divider' },
      { key: 'fsA', label: 'Actual f_s', unit: 'Hz' },
      { key: 'err', label: 'Error' },
    ],
    rows,
    rowTones: rows.map((r) => (r.err == null ? 'fail' : Math.abs(r.err) <= s.fsTol * (1 + 1e-9) ? 'pass' : Math.abs(r.err) <= 0.01 ? 'warn' : 'fail')),
    display: rows.map((r) => ({ fs: fF(r.fs), sck: fF(r.sck), n: r.n == null ? '—' : String(r.n), fsA: r.fsA == null ? '—' : fF(r.fsA, 6), err: r.err == null ? 'MCLK too slow' : r.err === 0 ? '0' : pct(r.err) })),
    note: `${s.slot}-bit slots × ${ch}. Green: within the allowed ${pct(s.fsTol)}; yellow: within 1 %; red: further off, or MCLK slower than SCK.`,
  };
}

function graphs(s: I2sState, sck: number, sckMax: number, tpwTx: number, fr: number): GraphSpec[] {
  const top = Math.max(Number.isFinite(sckMax) ? sckMax : sck, sck) * 1.5;
  const lo = Math.max(0.3 * Math.min(Number.isFinite(sckMax) ? sckMax : sck, sck), top / 200);
  const xs = Array.from({ length: 161 }, (_, k) => lo + ((top - lo) * k) / 160);
  const d = s.duty / 100;
  const at = (f: number) => margins(timing(s, 1 / f));
  const ns = (x: number) => (Number.isFinite(x) ? Math.min(Math.max(x * 1e9, -100), 1e6) : 0);
  const pw = (f: number) => Math.min(d, 1 - d) / f;
  const series = [
    { label: 'Setup', x: xs, y: xs.map((f) => ns(at(f).setup)), axis: 'm', width: 2.2 },
    { label: 'Hold', x: xs, y: xs.map((f) => ns(at(f).hold)), axis: 'm', color: '#4f8a8b', width: 1.6 },
    ...(s.role !== 'rx' ? [{ label: 'SCK high/low − RX need', x: xs, y: xs.map((f) => ns(pw(f) - s.tpwRx)), axis: 'm', color: '#c47b17', width: 1.2, dash: [5, 3] }] : []),
    ...(s.role !== 'tx' ? [{ label: 'SCK high/low − TX need', x: xs, y: xs.map((f) => ns(pw(f) - tpwTx)), axis: 'm', color: '#6b5b95', width: 1.2, dash: [2, 3] }] : []),
  ];
  return [
    {
      id: 'margins',
      title: 'Margins vs bit clock',
      subtitle: `Each check passes above 0 · f_s = SCK / ${fr}`,
      x: { label: 'Bit clock SCK', unit: 'Hz' },
      y: [{ id: 'm', label: 'Margin', unit: 'ns' }],
      series,
      hlines: [{ value: 0, label: 'limit', axis: 'm', color: '#8b1e1e', dash: [6, 4] }],
      vlines: [{ value: sck, label: `SCK ${si(sck, 'Hz', 4)}`, color: '#9a8f7a' }, ...(s.fRx && s.fRx < top ? [{ value: s.fRx, label: 'RX max', color: '#8b1e1e', dash: [3, 3] }] : [])],
      markers: [{ x: sck, y: ns(at(sck).setup), axis: 'm', label: si(at(sck).setup, 's', 3) }],
    },
  ];
}

export const def: CalcDef<I2sState> = {
  id: ID,
  version: '0.1.1',
  method:
    'NXP UM11732 Rev. 3.0 I²S bus specification: SCK = f_s × bits per slot × slots, MSB one SCK after WS, receiver latches on the rising edge; margins setup = T − (SCK skew + t_dtr + SD delay) − t_su and hold = SCK skew + t_htr + SD delay − t_h with t_dtr, t_htr from the rising edge, checked against Table 3 (0.35T, 0.8T, 0.2T); device presets from TI PCM1808 and PCM5242 data sheets. The maximum sample rate is solved exactly (margins are linear in T).',
  fields,
  defaults,
  sync,
  // Harness: ◎ f_s gives the highest sample rate, not the one entered, so round-trip flags from analysed states are
  // expected; ◎ f_s from states whose hold check cannot be met at any rate reports that (a legitimate ◎ error).
  solve: {
    default: 'margin',
    analysis: 'margin',
    options: [
      { key: 'margin', label: 'Clocks and margins at this sample rate' },
      { key: 'fs', label: 'Highest sample rate the timing allows' },
    ],
  },
  compute,
  examples: [
    { id: 'pcm1808-pcm5242', label: 'PCM1808 ADC → PCM5242 DAC, 48 kHz, 32-bit slots, MCU clocks', state: defaults() },
    {
      id: 'um11732',
      label: 'UM11732 Tables 1–2: 2.5 MHz controller transmitter → target receiver',
      state: { ...defaults(), fs: 2.5e6 / 64, slot: 32, word: 24, mclk: 10e6, role: 'tx', txDev: 'nxp', tdMax: 300e-9, tdMin: 100e-9, ref: 'rise', tpwTx: 160e-9, rxDev: 'nxp', tSu: 60e-9, tH: 0, tpwRx: 110e-9, fRx: 1 / 360e-9, lenSd: 0.05, lenCkRx: 0.05 },
    },
    { id: 'fsmax', label: 'Highest sample rate for PCM1808 → PCM5242 at MCLK 24.576 MHz (even divider)', state: { ...defaults(), solveFor: 'fs', mclk: 24.576e6 } },
    { id: 'tdm8', label: 'TDM, 8 × 32-bit slots at 48 kHz (SCK 12.288 MHz), custom parts', state: { ...defaults(), format: 'tdm', ch: 8, mclk: 24.576e6, txDev: 'custom', tdMax: 15e-9, tdMin: 0, ref: 'fall', tpwTx: 20e-9 } },
    { id: 'cd441', label: '44.1 kHz from a 12.288 MHz MCLK (divider error)', state: { ...defaults(), fs: 44.1e3 } },
  ],
};
