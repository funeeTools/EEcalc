/** LIN bus timing (LIN 2.2A / ISO 17987) — calculator definition. DOM-free. */

import type { CalcDef, CalcReport, GraphSpec, ResultItem, TableSpec } from '@/core/calc/types';
import { InputError, emptyReport, errorReport, failReport } from '@/core/calc/types';
import type { FieldSpec } from '@/core/form/form';
import { si } from '@/core/units';
import { U_CAP, U_LEN, U_OHM, withDefault } from '@/core/unitsets';
import { parseHex, receiverTolerance, sampling } from '../uart-baud-rate/frame';
import { LIN, breakLimits, bus, frameMaxBits, frameTimes, maxLength, maxSlaves, protectedId, rateForSlot } from './model';

export const ID = 'protocol/lin-bus-timing';

export interface LinState {
  solveFor: 'slot' | 'rate' | 'jitter';
  rate: number;
  rateUnit: string;
  nData: number;
  fid: number;
  /** Data bytes in hex for the checksum (optional) */
  hex: string;
  jitter: number;
  jitterUnit: string;
  tBase: number;
  tBaseUnit: string;
  slot: number;
  slotUnit: string;
  tolM: number;
  slave: 'sync' | 'res';
  tolUnsync: number;
  tolS: number;
  /** Some frames carry data from one slave to another (F_TOL_SL_to_SL applies) */
  slToSl: boolean;
  nSlaves: number;
  rM: number;
  rMUnit: string;
  rS: number;
  rSUnit: string;
  cM: number;
  cMUnit: string;
  cS: number;
  cSUnit: string;
  cLine: number;
  cLineUnit: string;
  len: number;
  lenUnit: string;
}

export const defaults = (): LinState => ({
  solveFor: 'slot',
  rate: 19200,
  rateUnit: 'kbit/s',
  nData: 8,
  fid: 0x10,
  hex: '',
  jitter: 0.1e-3,
  jitterUnit: 'ms',
  tBase: 5e-3,
  tBaseUnit: 'ms',
  slot: 0.00914166666666667,
  slotUnit: 'ms',
  tolM: 0.1,
  slave: 'sync',
  tolUnsync: 5,
  tolS: 0.5,
  slToSl: false,
  nSlaves: 4,
  rM: 1e3,
  rMUnit: 'kΩ',
  rS: 30e3,
  rSUnit: 'kΩ',
  cM: 220e-12,
  cMUnit: 'pF',
  cS: 220e-12,
  cSUnit: 'pF',
  cLine: 100e-12,
  cLineUnit: 'pF/m',
  len: 10,
  lenUnit: 'm',
});

const U_RATE: Record<string, number> = { 'kbit/s': 1e3, 'bit/s': 1 };
const U_TIME: Record<string, number> = { ms: 1e-3, 'µs': 1e-6, s: 1 };
const U_CLINE: Record<string, number> = { 'pF/m': 1e-12, 'nF/m': 1e-9 };

const fields: FieldSpec[] = [
  {
    kind: 'section',
    title: 'Frame',
    fields: [
      { kind: 'number', key: 'rate', symbol: 'F_nom', label: 'Bit rate', units: U_RATE, unitKey: 'rateUnit', solvable: true, min: 1e3, max: 20e3, limitNote: 'LIN runs at 1 to 20 kbit/s (LIN 2.2A §6.3); the physical layer is not specified above 20 kbit/s.', help: 'Nominal bit rate of the cluster, set by the master: 19.2, 10.4 (10.417) and 9.6 kbit/s are common. When solved: the lowest rate whose longest frame fits the slot.' },
      { kind: 'number', key: 'nData', symbol: 'N', label: 'Data bytes', min: 1, max: 8, integer: true, limitNote: 'A LIN frame carries 1 to 8 data bytes.' },
      { kind: 'number', key: 'fid', symbol: 'ID', label: 'Frame identifier', min: 0, max: 63, integer: true, limitNote: 'LIN frame identifiers are 6 bits: 0 to 63.', help: '0–59 signal frames, 60/61 diagnostic (always 8 bytes, classic checksum), 62/63 reserved. Sets the protected identifier in the drawing.' },
      { kind: 'text', key: 'hex', label: 'Data (hex, optional)', maxLength: 40, help: 'Data bytes such as "4A 55 93 E5" for the classic and enhanced checksums. Leave empty to skip.' },
    ],
  },
  {
    kind: 'section',
    title: 'Schedule',
    fields: [
      { kind: 'number', key: 'slot', symbol: 'T_slot', label: 'Frame slot', units: U_TIME, unitKey: 'slotUnit', solvable: true, min: 1e-4, max: 10, help: 'Time from one schedule entry to the next (a whole number of time-base ticks). When solved: the shortest slot that holds jitter + T_Frame_Maximum.' },
      { kind: 'number', key: 'jitter', symbol: 'jitter', label: 'Master jitter', units: U_TIME, unitKey: 'jitterUnit', solvable: true, min: 0, max: 1, help: 'Spread of the delay from the time-base tick to the falling edge of the break. When solved: the most jitter the slot allows.' },
      { kind: 'number', key: 'tBase', symbol: 'T_base', label: 'Time base', units: U_TIME, unitKey: 'tBaseUnit', min: 1e-4, max: 1, limitNote: 'Schedule time bases are usually 5 or 10 ms.', help: 'Tick of the master’s schedule; every slot is a whole number of ticks (usually 5 or 10 ms).' },
    ],
  },
  {
    kind: 'section',
    title: 'Clock tolerance',
    fields: [
      { kind: 'number', key: 'tolM', symbol: 'δ_M', label: 'Master clock ±', suffix: '%', min: 0, max: 20, help: 'Deviation of the master bit rate from nominal; LIN 2.2A requires below 0.5 % (a crystal or resonator).' },
      { kind: 'select', key: 'slave', label: 'Slave clock', options: [{ value: 'sync', label: 'Synchronises on the sync byte' }, { value: 'res', label: 'Crystal / resonator, no sync' }] },
      { kind: 'number', key: 'tolUnsync', symbol: 'δ_U', label: 'Slave unsynced ±', suffix: '%', min: 0, max: 50, visible: (s) => s.slave === 'sync', help: 'Slave oscillator deviation before it measures the sync byte (RC oscillator); must be below 14 %.' },
      { kind: 'toggle', key: 'slToSl', label: 'Slave-to-slave frames', on: 'Yes', off: 'No', help: 'Whether one slave reads data another slave sends. Only then does the 2 % slave-to-slave limit (Table 6.3) apply.' },
      { kind: 'number', key: 'tolS', symbol: 'δ_S', label: 'Slave synced ±', suffix: '%', min: 0, max: 20, help: 'Synchronising slave: deviation from the master after the sync byte, below 2 %. Resonator slave: deviation from nominal, below 1.5 %.' },
    ],
  },
  {
    kind: 'section',
    title: 'Bus',
    fields: [
      { kind: 'number', key: 'nSlaves', symbol: 'n', label: 'Slave nodes', min: 1, max: 30, integer: true, help: 'Slaves on the bus, besides the master. LIN 2.2A recommends at most 16 nodes in all.' },
      { kind: 'number', key: 'len', symbol: 'L', label: 'Bus length', units: withDefault(U_LEN, 'm'), unitKey: 'lenUnit', unitFamily: 'none', min: 0, max: 1000, help: 'Total length of the bus wire; LIN 2.2A allows at most 40 m.' },
      { kind: 'number', key: 'cLine', symbol: 'C′', label: 'Wire capacitance', units: U_CLINE, unitKey: 'cLineUnit', min: 1e-12, max: 1e-9, help: 'Capacitance per metre of the bus wire to ground: 100 pF/m typical, 150 pF/m at most (Table 6.11).' },
      { kind: 'number', key: 'rM', symbol: 'R_M', label: 'Master pull-up', units: withDefault(U_OHM, 'kΩ'), unitKey: 'rMUnit', min: 100, max: 1e6, help: 'Master termination: 1 kΩ (900–1100 Ω) in series with a diode to the supply.' },
      { kind: 'number', key: 'rS', symbol: 'R_S', label: 'Slave pull-up', units: withDefault(U_OHM, 'kΩ'), unitKey: 'rSUnit', min: 1e3, max: 1e6, help: 'Built-in pull-up of each slave transceiver: 30 kΩ typical (20–60 kΩ).' },
      { kind: 'number', key: 'cM', symbol: 'C_M', label: 'Master capacitance', units: withDefault(U_CAP, 'pF'), unitKey: 'cMUnit', min: 0, max: 100e-9, help: 'Everything on the master’s LIN pin: transceiver, ESD part, filter capacitor. 220 pF typical.' },
      { kind: 'number', key: 'cS', symbol: 'C_S', label: 'Slave capacitance', units: withDefault(U_CAP, 'pF'), unitKey: 'cSUnit', min: 0, max: 10e-9, help: 'Per slave: 220 pF typical, 250 pF at most (Table 6.11).' },
    ],
  },
];

const fT = (t: number, d = 4) => si(t, 's', d);
const fR = (b: number, d = 4) => si(b, 'bit/s', d);
const pctAbs = (x: number, d = 2) => `±${(x * 100).toFixed(d)} %`;

function finite(name: string, v: unknown): number {
  if (typeof v !== 'number' || !Number.isFinite(v)) throw new InputError(`${name} is not a number.`, [`${name} needs a finite number.`]);
  return v;
}

/** LIN checksum: 8-bit sum with carry wrap-around, inverted (§2.3.1.5). */
export function linChecksum(bytes: number[]): number {
  let s = 0;
  for (const b of bytes) {
    s += b;
    if (s >= 256) s -= 255;
  }
  return ~s & 0xff;
}

export function compute(st: LinState): CalcReport {
  try {
    return run(st);
  } catch (e) {
    return { ...errorReport(ID, e), solveFor: st.solveFor };
  }
}

function run(st: LinState): CalcReport {
  const s: LinState = { ...st };
  const nData = finite('Data bytes', s.nData);
  if (!(Number.isInteger(nData) && nData >= 1 && nData <= 8)) throw new InputError('Data bytes must be a whole number from 1 to 8.', ['A LIN frame carries 1 to 8 data bytes.']);
  const fid = finite('Frame identifier', s.fid);
  if (!(Number.isInteger(fid) && fid >= 0 && fid <= 63)) throw new InputError('Frame identifier must be a whole number from 0 to 63.', ['LIN frame identifiers are 6 bits wide.']);
  const tBase = finite('Time base', s.tBase);
  const bits = frameMaxBits(nData);
  let rateNote = '';

  switch (s.solveFor) {
    case 'slot': {
      const tf = frameTimes(finite('Bit rate', s.rate), nData);
      s.slot = finite('Master jitter', s.jitter) + tf.frameMax;
      break;
    }
    case 'rate': {
      const slot = finite('Frame slot', s.slot);
      const jitter = finite('Master jitter', s.jitter);
      if (jitter >= slot)
        return failReport(ID, `The master jitter (${fT(jitter, 3)}) ${jitter > slot ? 'is longer than' : 'fills'} the frame slot (${fT(slot, 3)}), leaving no time for the frame.`, [
          'A frame slot must hold the master’s jitter and the longest allowed frame (LIN 2.2A eq. 10):',
          { eq: 'T_Frame_Slot > jitter + T_Frame_Maximum' },
          'Lengthen the slot or reduce the jitter of the master’s scheduler.',
        ], { solveFor: s.solveFor });
      const r = rateForSlot(slot, jitter, nData);
      if (r > LIN.rateMax * (1 + 1e-12)) {
        const fm = frameTimes(LIN.rateMax, nData).frameMax;
        return failReport(ID, `The frame slot (${fT(slot, 3)}) is too short for ${nData} data bytes even at 20 kbit/s.`, [
          `At the fastest LIN rate, 20 kbit/s, a frame with ${nData} data bytes may take up to`,
          { eq: `T_Frame_Maximum = 1.4 × (34 + 10 × (${nData} + 1)) × 50 µs = ${fT(fm, 4)}` },
          `With ${fT(jitter, 3)} of jitter the slot must be longer than ${fT(fm + jitter, 4)}. Lengthen the slot, send fewer data bytes or split the signals over two frames.`,
        ], { solveFor: s.solveFor });
      }
      // A slot so long that even 1 kbit/s fits: LIN's slowest rate is the answer (a bound, not an inverse;
      // a round trip from here does not return the typed slot — known harness false positive).
      if (r < LIN.rateMin) {
        s.rate = LIN.rateMin;
        rateNote = `any LIN rate fits; 1 kbit/s needs only ${fT(frameMaxBits(nData) / LIN.rateMin + jitter, 3)}`;
      } else s.rate = r;
      break;
    }
    case 'jitter': {
      const slot = finite('Frame slot', s.slot);
      const tf = frameTimes(finite('Bit rate', s.rate), nData);
      const j = slot - tf.frameMax;
      if (j < 0)
        return failReport(ID, `The frame slot (${fT(slot, 3)}) is shorter than the longest allowed frame (${fT(tf.frameMax, 4)}).`, [
          `At ${fR(s.rate)} a frame with ${nData} data bytes may take 1.4 times its nominal ${fT(tf.frameNom, 4)} (LIN 2.2A eq. 6–8):`,
          { eq: `T_Frame_Maximum = 1.4 × ${+(bits / 1.4).toFixed(0)} bits × ${fT(tf.tBit, 4)} = ${fT(tf.frameMax, 4)}` },
          `So no jitter is left. Lengthen the slot to at least ${fT(tf.frameMax, 4)} plus the master’s jitter, raise the bit rate or send fewer bytes.`,
        ], { solveFor: s.solveFor });
      s.jitter = j;
      break;
    }
    default:
      throw new InputError(`Unknown solve-for choice "${String(s.solveFor)}".`, ['Click ◎ beside the slot, the bit rate or the jitter.']);
  }

  const tf = frameTimes(s.rate, nData);
  const pid = protectedId(fid);
  const report: CalcReport = { ...emptyReport(ID), solveFor: s.solveFor };
  const { warnings, notes } = report;
  const item = (key: string, label: string, value: number | string | null, unit: string, display: string, extra: Partial<ResultItem> = {}): ResultItem => ({ key, label, value, unit, display, ...extra });

  const need = s.jitter + tf.frameMax;
  // Every solve option meets eq. 10 at equality, so the slot always holds the frame; the schedule then
  // rounds it up to whole time-base ticks (strictly longer than the requirement).
  const nTicks = Math.floor(need / tBase + 1e-9) + 1; // strictly longer than jitter + T_Frame_Maximum
  const slotTicks = s.slot / tBase;
  const sched = s.solveFor === 'slot' ? nTicks * tBase : s.slot;
  const primary: ResultItem[] = [];
  if (s.solveFor === 'slot') primary.push(item('slot', 'Shortest frame slot', s.slot, 's', fT(s.slot), { symbol: 'T_slot', solved: true, primary: true, note: `schedule ${fT(nTicks * tBase, 3)} = ${nTicks} × ${fT(tBase, 3)}` }));
  if (s.solveFor === 'rate') primary.push(item('rate', 'Lowest bit rate', s.rate, 'bit/s', fR(s.rate, 5), { symbol: 'F_nom', solved: true, primary: true, note: rateNote || `T_bit ${fT(tf.tBit)}` }));
  if (s.solveFor === 'jitter') primary.push(item('jitter', 'Jitter allowed', s.jitter, 's', fT(s.jitter), { symbol: 'jitter', solved: true, primary: true, note: `in a ${fT(s.slot, 3)} slot` }));
  primary.push(item('frameMax', 'Maximum frame time', tf.frameMax, 's', fT(tf.frameMax), { symbol: 'T_Frame_Max', primary: true, note: `1.4 × ${34 + 10 * (nData + 1)} bits` }));
  primary.push(item('frameNom', 'Nominal frame time', tf.frameNom, 's', fT(tf.frameNom), { symbol: 'T_Frame_Nom', primary: true, note: `header ${fT(tf.headerNom, 3)} + response ${fT(tf.responseNom, 3)}` }));

  // ── clock tolerances
  const tolM = finite('Master clock tolerance', s.tolM) / 100;
  const tolS = finite('Slave tolerance', s.tolS) / 100;
  const tolU = finite('Slave tolerance before sync', s.tolUnsync) / 100;
  const sync = s.slave === 'sync';
  const okM = tolM < LIN.tolMaster;
  const okS = sync ? tolS < LIN.tolSync : tolS < LIN.tolSlaveRes;
  const okU = !sync || tolU < LIN.tolUnsync;
  // worst master corner for each side: a fast master shortens the break, a slow one stretches 9-bit runs
  const brkWorst = { low: breakLimits(tolM).low, high: breakLimits(-tolM).high };
  const brkOk = !sync || (-tolU >= brkWorst.low && tolU < brkWorst.high);
  // byte sampling: 16× UART, majority of samples 8–10 (LIN Table 6.5 example) — shared receiver model
  const win = receiverTolerance(8, sampling(16, true));
  const winMin = Math.min(1 - win.rSlow, win.rFast - 1);
  const mismatch = sync ? tolS : tolM + tolS; // slave vs master (after sync relative to the master)
  const slSl = 2 * tolS; // two slaves at opposite ends of their tolerance (Table 6.3)
  const slOk = slSl < LIN.tolSlToSl;
  // F_TOL_SL_to_SL (Table 6.3) applies to data sent from one slave to another; it counts only when such frames exist
  const tolOk = okM && okS && okU && brkOk && mismatch < winMin && (!s.slToSl || slOk);

  // ── bus
  const n = finite('Slave nodes', s.nSlaves);
  const len = finite('Bus length', s.len);
  const b = bus(n, s.rM, s.rS, s.cM, s.cS, s.cLine, len);
  const lm = maxLength(n, s.rM, s.rS, s.cM, s.cS, s.cLine);
  const lenMax = Math.min(LIN.lenMax, Math.max(lm.len, 0));
  const nMax = maxSlaves(s.rM, s.rS, s.cM, s.cS, s.cLine, len);
  const busOk = b.cBus <= LIN.cBusMax && b.cBus >= LIN.cBusMin && b.tau <= LIN.tauMax && b.tau >= LIN.tauMin && len <= LIN.lenMax && n + 1 <= LIN.nodesMax;
  primary.push(item('tau', 'Bus time constant', b.tau, 's', fT(b.tau, 3), { symbol: 'τ', primary: true, tone: b.tau > LIN.tauMax || b.tau < LIN.tauMin ? 'fail' : '', note: `limit 1 … 5 µs · C_BUS ${si(b.cBus, 'F', 3)}` }));

  const overall = tolOk && busOk;
  report.status = overall ? { text: 'PASS', tone: 'pass' } : { text: 'CHECK', tone: 'fail' };

  const data = parseHex(s.hex);
  const rest: ResultItem[] = [
    item('tBit', 'Bit time', tf.tBit, 's', fT(tf.tBit), { symbol: 'T_bit', group: 'Frame' }),
    item('break', 'Break field (13 bits)', 13 * tf.tBit, 's', fT(13 * tf.tBit), { group: 'Frame', note: '+ ≥ 1 bit delimiter' }),
    item('headerNom', 'Header, nominal / max', tf.headerNom, 's', `${fT(tf.headerNom, 3)} / ${fT(tf.headerMax, 3)}`, { symbol: 'T_Header', group: 'Frame', note: '34 bits' }),
    item('responseNom', 'Response, nominal / max', tf.responseNom, 's', `${fT(tf.responseNom, 3)} / ${fT(tf.responseMax, 3)}`, { symbol: 'T_Response', group: 'Frame', note: `${10 * (nData + 1)} bits` }),
    item('pid', 'Protected identifier', pid, '', `0x${pid.toString(16).toUpperCase().padStart(2, '0')}`, { symbol: 'PID', group: 'Frame', note: `ID ${fid} (0x${fid.toString(16).toUpperCase().padStart(2, '0')}) + parity` }),
  ];
  if (data) {
    const classic = linChecksum(data);
    const enhanced = linChecksum([pid, ...data]);
    const h = (v: number) => `0x${v.toString(16).toUpperCase().padStart(2, '0')}`;
    rest.push(
      item('csClassic', 'Classic checksum', classic, '', h(classic), { group: 'Frame', note: `${data.length} data bytes` }),
      item('csEnhanced', 'Enhanced checksum', enhanced, '', h(enhanced), { group: 'Frame', note: fid >= 60 ? 'not used: IDs 60–61 use classic' : 'LIN 2.x: includes the PID' }),
    );
    if (data.length !== nData) notes.push(`The data box holds ${data.length} bytes but the frame is set to ${nData}: the checksums are for the bytes typed.`);
  }
  rest.push(
    item('slotTicks', 'Schedule slot', nTicks * tBase, 's', `${fT(nTicks * tBase, 3)} = ${nTicks} × ${fT(tBase, 3)}`, { group: 'Schedule', note: 'shortest whole number of ticks' }),
    item('ifs', 'Spare time in the slot', nTicks * tBase - need, 's', fT(nTicks * tBase - need, 3), { group: 'Schedule', note: `${nTicks} ticks − jitter − T_Frame_Max` }),
    item('load', 'Bus load', tf.frameNom / sched, '', `${((tf.frameNom / sched) * 100).toFixed(1)} %`, { group: 'Schedule', note: `nominal frame / ${fT(sched, 3)} slot` }),
    item('fps', 'Frames per second', 1 / sched, '1/s', `${+(1 / sched).toPrecision(4)} /s`, { group: 'Schedule', note: 'this frame, every slot' }),
    item('okM', 'Master tolerance', tolM, '', `${pctAbs(tolM)} ${okM ? '<' : '≥'} 0.5 %`, { group: 'Clock tolerance', tone: okM ? 'pass' : 'fail', symbol: 'F_TOL_RES_MASTER' }),
    item('okS', sync ? 'Slave after sync' : 'Slave (no sync)', tolS, '', `${pctAbs(tolS)} ${okS ? '<' : '≥'} ${sync ? '2' : '1.5'} %`, { group: 'Clock tolerance', tone: okS ? 'pass' : 'fail', symbol: sync ? 'F_TOL_SYNC' : 'F_TOL_RES_SLAVE' }),
  );
  if (sync) rest.push(item('okU', 'Slave before sync', tolU, '', `${pctAbs(tolU)} ${okU ? '<' : '≥'} 14 %`, { group: 'Clock tolerance', tone: okU ? 'pass' : 'fail', symbol: 'F_TOL_UNSYNC' }));
  rest.push(
    item('brk', 'Break detected for slave', brkWorst.low, '', `${(brkWorst.low * 100).toFixed(1)} … +${(brkWorst.high * 100).toFixed(1)} %`, { group: 'Clock tolerance', note: 'slave clock; 11-bit threshold vs 13-bit break and 9-bit runs', tone: sync && !brkOk ? 'fail' : '' }),
    item('win', 'Byte sampling window', winMin, '', `${((win.rSlow - 1) * 100).toFixed(2)} … +${((win.rFast - 1) * 100).toFixed(2)} %`, { group: 'Clock tolerance', note: `16× majority; worst slave–master ${pctAbs(mismatch)}`, tone: mismatch < winMin ? '' : 'fail' }),
    item('slSl', 'Slave to slave', slSl, '', `${pctAbs(slSl)} ${slOk ? '<' : '≥'} 2 %`, { group: 'Clock tolerance', tone: s.slToSl ? (slOk ? 'pass' : 'fail') : '', symbol: 'F_TOL_SL_to_SL', note: s.slToSl ? 'two slaves at opposite limits' : 'only matters for slave-to-slave frames' }),
    item('cBus', 'Bus capacitance', b.cBus, 'F', si(b.cBus, 'F', 3), { symbol: 'C_BUS', group: 'Bus', tone: b.cBus > LIN.cBusMax || b.cBus < LIN.cBusMin ? 'fail' : '', note: 'limit 1 … 10 nF' }),
    item('rBus', 'Pull-up resistance', b.rBus, 'Ω', si(b.rBus, 'Ω', 4), { symbol: 'R_BUS', group: 'Bus', note: `master ∥ ${n} slaves` }),
    item('lenMax', 'Longest bus', lenMax, 'm', `${lenMax.toFixed(1)} m`, { group: 'Bus', note: lm.len >= LIN.lenMax ? 'spec limit 40 m' : lm.by === 'tau' ? 'set by τ ≤ 5 µs' : 'set by C_BUS ≤ 10 nF', tone: len > lenMax ? 'fail' : '' }),
    item('nMax', 'Most slaves at this length', nMax, '', `${nMax}`, { group: 'Bus', note: 'τ and C_BUS limits, ≤ 16 nodes', tone: n > nMax ? 'fail' : '' }),
  );
  report.results = [...primary, ...rest];

  // ── warnings
  if (s.solveFor !== 'slot' && Math.abs(slotTicks - Math.round(slotTicks)) > 1e-6) notes.push(`The slot is not a whole number of ${fT(tBase, 3)} ticks (it is ${slotTicks.toFixed(2)}); schedule slots start on time-base ticks.`);
  if (!okM) warnings.push('The master clock is outside ±0.5 %: LIN masters need a crystal or ceramic resonator.');
  if (!okS) warnings.push(sync ? 'After synchronisation the slave must stay within ±2 % of the master: measure the sync byte with a finer timer or use a more stable oscillator.' : 'A slave that does not synchronise needs a bit rate within ±1.5 %: use a resonator or crystal, or synchronise on the sync byte.');
  if (!okU) warnings.push('Before synchronisation the slave clock must be within ±14 %, or it cannot detect the break reliably: trim the RC oscillator.');
  else if (sync && !brkOk) warnings.push(`A slave clock off by ±${(tolU * 100).toFixed(1)} % can miss the break or mistake a data byte for one: keep it inside ${(brkWorst.low * 100).toFixed(1)} … +${(brkWorst.high * 100).toFixed(1)} %.`);
  if (mismatch >= winMin) warnings.push(`The slave–master mismatch (${pctAbs(mismatch)}) is outside the byte sampling window (${pctAbs(winMin)}): bits will be misread.`);
  if (s.slToSl && !slOk) warnings.push(`Two slaves at opposite limits differ by ${pctAbs(slSl)}, not below 2 % (Table 6.3): slave-to-slave frames may fail. Tighten the slave tolerance below ±1 %.`);
  if (b.tau > LIN.tauMax) warnings.push(`τ = ${fT(b.tau, 3)} is above 5 µs: rising edges are too slow for the duty-cycle limits. Shorten the bus (≤ ${lenMax.toFixed(1)} m), remove slaves or lower the node capacitance.`);
  if (b.tau < LIN.tauMin) warnings.push(`τ = ${fT(b.tau, 3)} is below the 1 µs minimum: the bus is too lightly loaded for the transceivers’ slope control; add capacitance at the master (1–2.2 nF is common).`);
  if (b.cBus > LIN.cBusMax) warnings.push(`C_BUS = ${si(b.cBus, 'F', 3)} exceeds 10 nF: shorten the bus or lower node capacitance.`);
  else if (b.cBus < LIN.cBusMin) warnings.push(`C_BUS = ${si(b.cBus, 'F', 3)} is below the 1 nF minimum of Table 6.11: add capacitance at the master.`);
  if (len > LIN.lenMax) warnings.push(`The bus is ${len.toFixed(1)} m long: LIN 2.2A allows at most 40 m.`);
  if (n + 1 > LIN.nodesMax) warnings.push(`${n + 1} nodes is more than the 16 LIN 2.2A recommends: each slave lowers the bus resistance by about 3 %.`);
  if (s.rM < 900 || s.rM > 1100) notes.push('The master pull-up is outside 900–1100 Ω (Table 6.7).');
  if (s.rS < 20e3 || s.rS > 60e3) notes.push('The slave pull-up is outside 20–60 kΩ (Table 6.7).');
  if (s.cS > 250e-12) notes.push('C_SLAVE is above the 250 pF maximum of Table 6.11.');
  if (s.cLine > 150e-12) notes.push('C′_LINE is above the 150 pF/m maximum of Table 6.11.');
  if (fid >= 60 && nData !== 8) notes.push('Diagnostic frames (ID 60 and 61) always carry 8 data bytes.');
  if (fid >= 62) notes.push('Identifiers 62 and 63 are reserved.');
  notes.push('Nominal frame = exactly the bits sent (no inter-byte space or response space); maximum = 1.4 × nominal; the nodes’ bit-rate tolerances are included in it (LIN 2.2A §2.3.2).');

  report.summary = `${fR(s.rate)} · ${nData} bytes · T_Frame ${fT(tf.frameNom, 3)} nominal, ${fT(tf.frameMax, 3)} max · slot ${fT(sched, 3)}`;
  report.details = { ...tf, pid, need, nTicks, sched, bus: b, busOk, tolOk, lenMax, nMax, win, brk: brkWorst, data, tolM, tolS, tolU, sync, mismatch, winMin, len, n };
  report.tables.push(rateTable(s, nData, sched));
  report.graphs = graphs(s, nData, b.tau, len, sched);
  return report;
}

const STD_RATES = [2400, 4800, 9600, 10416.67, 19200, 20000];

function rateTable(s: LinState, nData: number, sched: number): TableSpec {
  const rows = STD_RATES.map((r) => {
    const tf = frameTimes(r, nData);
    return { rate: r, tBit: tf.tBit, nom: tf.frameNom, max: tf.frameMax, need: tf.frameMax + s.jitter };
  });
  return {
    id: 'rates',
    title: `Common bit rates with ${nData} data bytes`,
    columns: [
      { key: 'rate', label: 'Bit rate', unit: 'bit/s' },
      { key: 'tBit', label: 'T_bit', unit: 's' },
      { key: 'nom', label: 'Nominal frame', unit: 's' },
      { key: 'max', label: 'Maximum frame', unit: 's' },
      { key: 'need', label: 'Slot needed', unit: 's' },
    ],
    rows,
    display: rows.map((r) => ({ rate: fR(r.rate, 5), tBit: fT(r.tBit, 4), nom: fT(r.nom, 4), max: fT(r.max, 4), need: `> ${fT(r.need, 4)}` })),
    rowTones: rows.map((r) => (sched > r.need * (1 - 1e-9) ? 'pass' : 'fail')),
    note: `Slot needed = jitter + T_Frame_Maximum. Green rows fit the ${fT(sched, 3)} slot, red rows do not. 10.417 kbit/s is the 96 µs bit of the 10.4 kbit/s slope-controlled mode (LIN 2.2A Table 6.9).`,
  };
}

function graphs(s: LinState, nData: number, tau: number, len: number, sched: number): GraphSpec[] {
  const rates = Array.from({ length: 161 }, (_, i) => 1e3 * 20 ** (i / 160));
  const timeG: GraphSpec = {
    id: 'frame-vs-rate',
    title: 'Frame time vs bit rate',
    subtitle: `${nData} data bytes`,
    x: { label: 'Bit rate', unit: 'bit/s', log: true },
    y: [{ id: 't', label: 'Time', unit: 's', log: true }],
    series: [
      { label: 'Jitter + maximum frame', x: rates, y: rates.map((r) => frameTimes(r, nData).frameMax + s.jitter), axis: 't', width: 2 },
      { label: 'Nominal frame', x: rates, y: rates.map((r) => frameTimes(r, nData).frameNom), axis: 't', color: '#c47b17', width: 1.5, dash: [5, 3] },
    ],
    hlines: [{ value: sched, label: `slot ${fT(sched, 3)}`, axis: 't', color: '#8b1e1e', dash: [5, 4] }],
    vlines: [{ value: s.rate, label: fR(s.rate, 3), color: '#1f4e5f' }],
    markers: [{ x: s.rate, y: frameTimes(s.rate, nData).frameMax + s.jitter, axis: 't', label: fT(frameTimes(s.rate, nData).frameMax + s.jitter, 3) }],
  };
  const lens = Array.from({ length: 121 }, (_, i) => (60 * i) / 120);
  const busG: GraphSpec = {
    id: 'tau-vs-length',
    title: 'Bus τ vs length',
    subtitle: `master + ${s.nSlaves} slaves`,
    x: { label: 'Bus length', unit: 'm' },
    y: [
      { id: 'tau', label: 'Time constant τ', unit: 's', includeZero: true },
      { id: 'c', label: 'C_BUS', unit: 'F', side: 'right', includeZero: true },
    ],
    series: [
      { label: 'τ', x: lens, y: lens.map((l) => bus(s.nSlaves, s.rM, s.rS, s.cM, s.cS, s.cLine, l).tau), axis: 'tau', width: 2 },
      { label: 'C_BUS', x: lens, y: lens.map((l) => bus(s.nSlaves, s.rM, s.rS, s.cM, s.cS, s.cLine, l).cBus), axis: 'c', color: '#c47b17', width: 1.5, dash: [5, 3] },
    ],
    hlines: [
      { value: LIN.tauMax, label: 'τ ≤ 5 µs', axis: 'tau', color: '#8b1e1e', dash: [5, 4] },
      { value: LIN.tauMin, label: 'τ ≥ 1 µs', axis: 'tau', color: '#8b1e1e', dash: [2, 3] },
    ],
    vlines: [
      { value: LIN.lenMax, label: '40 m', color: '#8b1e1e', dash: [5, 4] },
      { value: len, label: `${+len.toPrecision(3)} m`, color: '#1f4e5f' },
    ],
    markers: [{ x: len, y: tau, axis: 'tau', label: fT(tau, 3) }],
    legend: 'below',
  };
  return [timeG, busG];
}

export const def: CalcDef<LinState> = {
  id: ID,
  version: '0.1.1',
  method:
    'LIN 2.2A (ISO 17987): T_Header = 34 T_bit, T_Response = 10(N+1) T_bit, maxima 1.4× (eq. 3–8); slot > jitter + T_Frame_Maximum (eq. 10); tolerances of Tables 6.1–6.3; break threshold §2.3.1.1; byte sampling window from the UART receiver model (16×, samples 8–10); C_BUS = C_MASTER + n·C_SLAVE + C′_LINE·LEN, τ = C_BUS·(R_master ∥ R_slaves) with Table 6.11 limits.',
  fields,
  defaults,
  solve: {
    default: 'slot',
    analysis: 'slot',
    options: [
      { key: 'slot', label: 'Shortest slot for the frame (analysis)' },
      { key: 'rate', label: 'Lowest bit rate for a slot' },
      { key: 'jitter', label: 'Jitter a slot allows' },
    ],
  },
  compute,
  examples: [
    { id: 'body-19k2', label: '19.2 kbit/s, 8 bytes, master + 4 slaves on 10 m', state: defaults() },
    { id: 'lin-10k4', label: '10.4 kbit/s (96 µs bit), 4 bytes in a 20 ms slot: jitter allowed', state: { ...defaults(), solveFor: 'jitter', rate: 10416.667, nData: 4, slot: 20e-3, tBase: 10e-3 } },
    { id: 'slow-2k4', label: 'Lowest bit rate for 2 bytes every 50 ms', state: { ...defaults(), solveFor: 'rate', nData: 2, slot: 50e-3, tBase: 10e-3, jitter: 0.5e-3, rate: 2400 } },
    { id: 'checksum', label: 'Spec checksum example: data 4A 55 93 E5 (classic 0xE6)', state: { ...defaults(), nData: 4, fid: 0x10, hex: '4A 55 93 E5' } },
    { id: 'long-bus', label: '15 slaves on 35 m of 150 pF/m wire (τ too long)', state: { ...defaults(), nSlaves: 15, len: 35, cLine: 150e-12, cS: 250e-12 } },
    { id: 'rc-slave', label: 'RC-clocked slave without sync at ±3 % (fails)', state: { ...defaults(), slave: 'res', tolS: 3 } },
  ],
};
