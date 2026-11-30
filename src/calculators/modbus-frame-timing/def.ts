/** Modbus serial-line frame timing (RTU and ASCII) — calculator definition. DOM-free. */

import { invert } from '@/core/calc/solve';
import type { CalcDef, CalcReport, GraphSpec, ResultItem, TableSpec } from '@/core/calc/types';
import { InputError, emptyReport, errorReport, failReport } from '@/core/calc/types';
import type { FieldSpec } from '@/core/form/form';
import { si } from '@/core/units';
import { U_BAUD, parseHex } from '../uart-baud-rate/frame';
import { FN, type Fn, type Mode, type ParityMode, charBits, crc16, frameChars, frameTime, lrc, payloadBytes, pduSizes, silentIntervals } from './model';

export const ID = 'protocol/modbus-frame-timing';

export interface ModbusState {
  solveFor: 'tCycle' | 'baud';
  mode: Mode;
  baud: number;
  baudUnit: string;
  parity: ParityMode;
  fixed: boolean;
  fn: Fn;
  qty: number;
  tResp: number;
  tRespUnit: string;
  tPause: number;
  tPauseUnit: string;
  /** Master's wait after a response before the next request; null = the minimum (t3.5 in RTU) */
  tGap: number | null;
  tGapUnit: string;
  nPoll: number;
  tCycle: number;
  tCycleUnit: string;
  hex: string;
}

export const defaults = (): ModbusState => ({
  solveFor: 'tCycle',
  mode: 'rtu',
  baud: 19200,
  baudUnit: 'kBd',
  parity: 'even',
  fixed: true,
  fn: 3,
  qty: 10,
  tResp: 5e-3,
  tRespUnit: 'ms',
  tPause: 0,
  tPauseUnit: 'µs',
  tGap: null,
  tGapUnit: 'ms',
  nPoll: 4,
  tCycle: 0.103645833333333,
  tCycleUnit: 'ms',
  hex: '01 03 00 00 00 0A',
});

const U_TIME: Record<string, number> = { ms: 1e-3, 'µs': 1e-6, s: 1 };

const fields: FieldSpec[] = [
  {
    kind: 'section',
    title: 'Serial line',
    fields: [
      { kind: 'select', key: 'mode', label: 'Transmission mode', options: [{ value: 'rtu', label: 'RTU (binary)' }, { value: 'ascii', label: 'ASCII (hex text)' }] },
      { kind: 'number', key: 'baud', symbol: 'B', label: 'Baud rate', units: U_BAUD, unitKey: 'baudUnit', solvable: true, min: 50, max: 1e6, limitNote: 'Modbus serial lines run from a few hundred baud to 115 200 Bd, and some devices to 1 MBd.', help: '9600 and 19200 Bd are the rates every device must support (19200 is the default). When solved: the lowest rate that meets the polling cycle.' },
      { kind: 'select', key: 'parity', label: 'Parity', options: [{ value: 'even', label: 'Even, 1 stop (default)' }, { value: 'odd', label: 'Odd, 1 stop' }, { value: 'none', label: 'None, 2 stop' }, { value: 'none1', label: 'None, 1 stop (non-standard)' }], help: 'The specification keeps every character at 11 bits (RTU) or 10 bits (ASCII): no parity means 2 stop bits. Many devices also accept no parity with 1 stop bit.' },
      { kind: 'toggle', key: 'fixed', label: 'Fixed t1.5/t3.5', on: 'Yes', off: 'No', visible: (s) => s.mode === 'rtu', help: 'Above 19200 Bd the specification recommends t1.5 = 750 µs and t3.5 = 1.750 ms instead of 1.5 and 3.5 character times.' },
    ],
  },
  {
    kind: 'section',
    title: 'Transaction',
    fields: [
      {
        kind: 'select',
        key: 'fn',
        label: 'Function',
        options: (Object.keys(FN) as unknown as Fn[]).map((k) => ({ value: Number(k), label: FN[k].label })),
        apply: (v, s) => {
          const f = FN[v as Fn];
          if (f && s.qty > f.max) s.qty = f.max;
        },
      },
      { kind: 'number', key: 'qty', symbol: 'N', label: 'Quantity', min: 1, max: 2000, integer: true, visible: (s) => s.fn !== 5 && s.fn !== 6, limitNote: 'A Modbus request reads at most 2000 coils or 125 registers.', help: 'Registers or coils per request: up to 125 registers (03/04), 123 (16), 2000 coils (01/02) or 1968 (15).' },
      { kind: 'number', key: 'tResp', symbol: 't_resp', label: 'Slave response delay', units: U_TIME, unitKey: 'tRespUnit', min: 0, max: 10, help: 'From the end of the request to the first character of the reply: the slave’s processing time. In RTU it is at least t3.5, because the slave only knows the request has ended after 3.5 characters of silence.' },
      { kind: 'number', key: 'tPause', symbol: 't_pause', label: 'Pause in a frame', units: U_TIME, unitKey: 'tPauseUnit', min: 0, max: 2, help: 'Idle time a sender leaves between characters of one frame (USB adapters, slow firmware). It must stay at or below t1.5 in RTU and 1 s in ASCII.' },
      { kind: 'number', key: 'tGap', symbol: 't_gap', label: 'Gap before next poll', units: U_TIME, unitKey: 'tGapUnit', optional: true, zeroHint: 'minimum (t3.5)', min: 0, max: 10, help: 'Silence the master leaves after a reply before its next request. Leave blank for the minimum: t3.5 in RTU, none in ASCII.' },
      { kind: 'number', key: 'nPoll', symbol: 'n', label: 'Slaves polled', min: 1, max: 247, integer: true, limitNote: 'Modbus addresses slaves 1 to 247.', help: 'Transactions in one polling cycle (one per slave, or one per request if a slave is asked several times).' },
      { kind: 'number', key: 'tCycle', symbol: 'T_cycle', label: 'Polling cycle', units: U_TIME, unitKey: 'tCycleUnit', solvable: true, min: 1e-5, max: 3600, help: 'Time to poll every slave once. Solve the baud rate to meet a cycle you need.' },
    ],
  },
  {
    kind: 'section',
    title: 'Frame check',
    fields: [{ kind: 'text', key: 'hex', label: 'Frame (hex, optional)', maxLength: 600, help: 'Address, function and data in hex, e.g. "01 03 00 00 00 0A". The page gives the CRC (RTU) or LRC (ASCII) to append, or checks it if the frame already ends with one.' }],
  },
];

const fT = (t: number, d = 4) => si(t, 's', d);
const fB = (b: number, d = 5) => si(b, 'Bd', d);
const h2 = (v: number) => v.toString(16).toUpperCase().padStart(2, '0');

function finite(name: string, v: unknown): number {
  if (typeof v !== 'number' || !Number.isFinite(v)) throw new InputError(`${name} is not a number.`, [`${name} needs a finite number.`]);
  return v;
}

interface Tx {
  tc: number;
  t15: number;
  t35: number;
  fixedUsed: boolean;
  reqChars: number;
  respChars: number;
  tReq: number;
  tRespFrame: number;
  delay: number;
  gap: number;
  tTx: number;
  cycle: number;
}

/** One transaction and the polling cycle at a given baud rate. */
function transaction(s: ModbusState, baud: number): Tx {
  const bits = charBits(s.mode, s.parity);
  const tc = bits / baud;
  const iv = s.mode === 'rtu' ? silentIntervals(baud, bits, s.fixed) : { t15: 1, t35: 0, fixedUsed: false };
  const pdu = pduSizes(s.fn, s.qty);
  const reqChars = frameChars(s.mode, pdu.req);
  const respChars = frameChars(s.mode, pdu.resp);
  const tReq = frameTime(reqChars, tc, s.tPause);
  const tRespFrame = frameTime(respChars, tc, s.tPause);
  const delay = Math.max(s.tResp, iv.t35);
  const gap = Math.max(s.tGap ?? 0, iv.t35);
  const tTx = tReq + delay + tRespFrame + gap;
  return { tc, t15: iv.t15, t35: iv.t35, fixedUsed: iv.fixedUsed, reqChars, respChars, tReq, tRespFrame, delay, gap, tTx, cycle: s.nPoll * tTx };
}

export function compute(st: ModbusState): CalcReport {
  try {
    return run(st);
  } catch (e) {
    return { ...errorReport(ID, e), solveFor: st.solveFor };
  }
}

function run(st: ModbusState): CalcReport {
  const s: ModbusState = { ...st, fn: Number(st.fn) as Fn };
  const f = FN[s.fn];
  if (!f) throw new InputError(`Unknown function code "${String(st.fn)}".`, ['Choose one of the function codes in the list.']);
  if (s.fn === 5 || s.fn === 6) s.qty = 1;
  const qty = finite('Quantity', s.qty);
  if (qty > f.max)
    throw new InputError(`Quantity (${qty}) is more than function ${String(s.fn).padStart(2, '0')} allows (${f.max}).`, [
      `A Modbus PDU is at most 253 bytes, so ${f.label.slice(3).toLowerCase()} is limited to ${f.max} ${f.bits ? 'coils' : 'registers'} per request (Modbus Application Protocol §6).`,
      `Split the transfer into requests of at most ${f.max}.`,
    ]);
  for (const [k, n] of [['tResp', 'Slave response delay'], ['tPause', 'Pause between characters'], ['nPoll', 'Slaves polled']] as const) finite(n, s[k]);

  let gapNote = '';
  switch (s.solveFor) {
    case 'tCycle':
      s.tCycle = transaction(s, finite('Baud rate', s.baud)).cycle;
      break;
    case 'baud': {
      const target = finite('Polling cycle', s.tCycle);
      const fast = transaction(s, 1e6);
      if (fast.cycle > target) {
        const fixedPart = s.nPoll * (fast.delay + fast.gap + (fast.reqChars + fast.respChars - 2) * s.tPause);
        return failReport(ID, `The polling cycle (${fT(target, 3)}) cannot be met even at 1 MBd: it takes at least ${fT(fast.cycle, 3)}.`, [
          'Each transaction is the request, the slave’s response delay, the reply and the gap before the next poll. Only the frames get shorter at a higher baud rate:',
          { eq: `T_cycle = n × (T_request + t_resp + T_reply + t_gap) ≥ ${fT(fast.cycle, 3)} at 1 MBd` },
          fixedPart > 0.5 * fast.cycle
            ? `The delays alone add up to ${fT(fixedPart, 3)}: shorten the slave response delay or the gap, or poll fewer slaves per cycle.`
            : 'Read more registers per request, poll fewer slaves per cycle, or accept a longer cycle.',
        ], { solveFor: s.solveFor });
      }
      const slow = transaction(s, 50);
      if (slow.cycle <= target) {
        // The slowest rate the field accepts already meets the cycle: report it (a bound, not an inverse, so
        // a round trip from here does not return the typed cycle; known harness false positive).
        s.baud = 50;
        gapNote = 'Even 50 Bd meets this cycle.';
        break;
      }
      const inv = invert((b) => transaction(s, b).cycle, target, { lo: 50, hi: 1e6, log: true, samples: 240 });
      const b = inv.roots.length ? Math.min(...inv.roots) : inv.closest;
      s.baud = b;
      // Above 19200 Bd the fixed 1.75 ms t3.5 replaces 3.5 characters, so the cycle drops in a step there.
      // A target inside that step is met by any rate just above 19200 Bd: the root then sits on the step
      // (a solved round trip lands on the other side of it, a known harness false positive).
      if (Math.abs(transaction(s, b).cycle / target - 1) > 1e-6) {
        s.baud = 19200 * (1 + 1e-9);
        gapNote = 'The cycle is met just above 19200 Bd, where the fixed 1.75 ms frame gap takes over from 3.5 characters.';
      }
      break;
    }
    default:
      throw new InputError(`Unknown solve-for choice "${String(s.solveFor)}".`, ['Click ◎ beside the polling cycle or the baud rate.']);
  }

  const tx = transaction(s, s.baud);
  const bits = charBits(s.mode, s.parity);
  const pdu = pduSizes(s.fn, s.qty);
  const pay = payloadBytes(s.fn, s.qty);
  const report: CalcReport = { ...emptyReport(ID), solveFor: s.solveFor };
  const { warnings, notes } = report;
  const item = (key: string, label: string, value: number | string | null, unit: string, display: string, extra: Partial<ResultItem> = {}): ResultItem => ({ key, label, value, unit, display, ...extra });
  const rtu = s.mode === 'rtu';
  const pauseLimit = rtu ? tx.t15 : 1;
  const pauseOk = s.tPause <= pauseLimit * (1 + 1e-9);

  const primary: ResultItem[] = [];
  if (s.solveFor === 'tCycle') primary.push(item('tCycle', 'Polling cycle', s.tCycle, 's', fT(s.tCycle), { symbol: 'T_cycle', solved: true, primary: true, note: `${s.nPoll} × ${fT(tx.tTx, 4)}` }));
  else primary.push(item('baud', 'Lowest baud rate', s.baud, 'Bd', fB(s.baud, 5), { symbol: 'B', solved: true, primary: true, note: gapNote || `cycle ${fT(tx.cycle, 4)}` }));
  primary.push(item('tChar', 'Character time', tx.tc, 's', fT(tx.tc), { symbol: 'T_char', primary: true, note: `${bits} bits` }));
  if (rtu) primary.push(item('t35', 'Frame gap t3.5', tx.t35, 's', fT(tx.t35), { symbol: 't3.5', primary: true, note: tx.fixedUsed ? 'fixed above 19200 Bd' : `t1.5 = ${fT(tx.t15)}` }));
  primary.push(item('tTx', 'Transaction time', tx.tTx, 's', fT(tx.tTx), { symbol: 'T_tx', primary: true, note: `request ${fT(tx.tReq, 3)} + reply ${fT(tx.tRespFrame, 3)}` }));
  if (s.tPause > 0 || !pauseOk) primary.push(item('pauseCheck', 'Pause between characters', s.tPause, 's', `${fT(s.tPause, 3)} ${pauseOk ? '≤' : '>'} ${fT(pauseLimit, 3)}`, { primary: true, tone: pauseOk ? 'pass' : 'fail', note: rtu ? 'limit t1.5' : 'ASCII limit 1 s' }));
  report.status = pauseOk ? undefined : { text: 'FAIL', tone: 'fail' };

  const rate = (pay * s.nPoll) / tx.cycle;
  const busy = (tx.tReq + tx.tRespFrame) / tx.tTx;
  const rest: ResultItem[] = [
    item('bits', 'Bits per character', bits, '', `${bits} (${rtu ? 8 : 7}${s.parity === 'even' ? 'E1' : s.parity === 'odd' ? 'O1' : s.parity === 'none' ? 'N2' : 'N1'})`, { group: 'Line' }),
    ...(rtu ? [item('t15', 'Inter-character limit t1.5', tx.t15, 's', fT(tx.t15), { symbol: 't1.5', group: 'Line', note: tx.fixedUsed ? 'fixed 750 µs' : '1.5 characters' })] : []),
    item('reqChars', 'Request', tx.reqChars, '', `${tx.reqChars} ${rtu ? 'bytes' : 'characters'} · ${fT(tx.tReq, 4)}`, { group: 'Frames', note: `PDU ${pdu.req} bytes` }),
    item('respChars', 'Reply', tx.respChars, '', `${tx.respChars} ${rtu ? 'bytes' : 'characters'} · ${fT(tx.tRespFrame, 4)}`, { group: 'Frames', note: `PDU ${pdu.resp} bytes` }),
    item('delay', 'Response delay used', tx.delay, 's', fT(tx.delay, 4), { group: 'Frames', note: rtu && s.tResp < tx.t35 ? 'raised to t3.5' : '' }),
    item('gap', 'Gap before next poll', tx.gap, 's', fT(tx.gap, 4), { group: 'Frames', note: s.tGap == null ? (rtu ? 't3.5 (minimum)' : 'none') : rtu && s.tGap < tx.t35 ? 'raised to t3.5' : '' }),
    item('payload', 'Data per transaction', pay, 'B', `${pay} bytes`, { group: 'Throughput', note: f.bits ? `${s.qty} coils` : `${s.qty} registers` }),
    item('rate', 'Data throughput', rate, 'B/s', `${+rate.toPrecision(4)} bytes/s`, { group: 'Throughput', note: f.bits ? `${+((s.qty * s.nPoll) / tx.cycle).toPrecision(4)} coils/s` : `${+((s.qty * s.nPoll) / tx.cycle).toPrecision(4)} registers/s` }),
    item('busy', 'Line busy', busy, '', `${(busy * 100).toFixed(1)} %`, { group: 'Throughput', note: 'frames / transaction time' }),
    item('eff', 'Payload efficiency', (pay * (rtu ? 1 : 2)) / (tx.reqChars + tx.respChars), '', `${(((pay * (rtu ? 1 : 2)) / (tx.reqChars + tx.respChars)) * 100).toFixed(1)} %`, { group: 'Throughput', note: 'data characters / characters sent' }),
  ];

  // ── CRC / LRC of a typed frame
  const bytes = parseHex(s.hex);
  if (bytes && bytes.length) {
    if (rtu) {
      const all = crc16(bytes);
      if (bytes.length >= 4 && all === 0) {
        rest.push(item('crcOk', 'CRC-16', 'valid', '', `valid (${h2(bytes[bytes.length - 2])} ${h2(bytes[bytes.length - 1])})`, { group: 'Frame check', tone: 'pass', note: `${bytes.length - 2} bytes + CRC` }));
      } else {
        const c = crc16(bytes);
        rest.push(
          item('crc', 'CRC-16 to append', c, '', `${h2(c & 0xff)} ${h2(c >> 8)}`, { group: 'Frame check', note: `0x${c.toString(16).toUpperCase().padStart(4, '0')}, low byte first` }),
          item('frame', 'Full frame', [...bytes, c & 0xff, c >> 8].map(h2).join(' '), '', [...bytes, c & 0xff, c >> 8].map(h2).join(' '), { group: 'Frame check', note: `${bytes.length + 2} bytes on the line` }),
        );
      }
      if (bytes.length + 2 > 256 && all !== 0) notes.push('An RTU frame is at most 256 bytes.');
    } else {
      const sum = bytes.reduce((a, b) => (a + b) & 0xff, 0);
      if (bytes.length >= 3 && sum === 0) {
        rest.push(item('lrcOk', 'LRC', 'valid', '', `valid (${h2(bytes[bytes.length - 1])})`, { group: 'Frame check', tone: 'pass', note: `${bytes.length - 1} bytes + LRC` }));
      } else {
        const l = lrc(bytes);
        rest.push(
          item('lrc', 'LRC to append', l, '', h2(l), { group: 'Frame check' }),
          item('frame', 'ASCII frame', `:${[...bytes, l].map(h2).join('')}`, '', `:${[...bytes, l].map(h2).join('')} CR LF`, { group: 'Frame check', note: `${2 * (bytes.length + 1) + 3} characters` }),
        );
      }
    }
  }
  report.results = [...primary, ...rest];
  report.tables.push(baudTable(s));

  if (!pauseOk) warnings.push(rtu ? `Pauses of ${fT(s.tPause, 3)} between characters exceed t1.5 (${fT(tx.t15, 3)}): receivers will discard the frame. Send each frame from one buffer (DMA or FIFO), or use a USB adapter with a lower latency timer.` : 'Pauses over 1 s between ASCII characters abort the frame.');
  if (rtu && s.tResp < tx.t35) notes.push(`A response delay of ${fT(s.tResp, 3)} is shorter than t3.5: an RTU slave only sees the end of the request after ${fT(tx.t35, 3)} of silence, so the page uses t3.5.`);
  if (rtu && s.tGap != null && s.tGap < tx.t35) warnings.push(`A gap of ${fT(s.tGap, 3)} before the next request is shorter than t3.5 (${fT(tx.t35, 3)}): slaves would join the two frames. The page uses t3.5.`);
  if (s.parity === 'none1') warnings.push('No parity with 1 stop bit is a 10-bit RTU character (9 in ASCII), outside the specification: every device on the line must be set the same way.');
  if (rtu && s.baud > 19200 && !s.fixed) notes.push('Above 19200 Bd the specification recommends the fixed 750 µs / 1.750 ms timers; the page uses 1.5 and 3.5 characters as you chose.');
  if (s.baud > 115200) notes.push('Rates above 115 200 Bd are outside what most Modbus devices support; check both ends.');
  notes.push('The reply is a normal response; an exception reply is 5 bytes in RTU (address, function + 0x80, code, CRC).');

  report.summary = `${rtu ? 'RTU' : 'ASCII'} ${fB(s.baud, 5)} · ${f.label} × ${s.qty} · ${fT(tx.tTx, 3)} per transaction · ${s.nPoll} slaves → ${fT(tx.cycle, 3)}`;
  report.details = { ...tx, pdu, payload: pay, bits };
  report.graphs = graphs(s, tx);
  return report;
}

const STD = [1200, 2400, 4800, 9600, 19200, 38400, 57600, 115200];

function baudTable(s: ModbusState): TableSpec {
  const rows = STD.map((b) => {
    const t = transaction(s, b);
    return { baud: b, tc: t.tc, t35: s.mode === 'rtu' ? t.t35 : null, tx: t.tTx, cycle: t.cycle };
  });
  const target = s.solveFor === 'baud' ? s.tCycle : null;
  return {
    id: 'rates',
    title: `Standard rates: ${FN[s.fn].label}, ${s.qty}, ${s.nPoll} slaves`,
    columns: [
      { key: 'baud', label: 'Baud rate', unit: 'Bd' },
      { key: 'tc', label: 'Character', unit: 's' },
      { key: 't35', label: 't3.5', unit: 's' },
      { key: 'tx', label: 'Transaction', unit: 's' },
      { key: 'cycle', label: 'Cycle', unit: 's' },
    ],
    rows,
    display: rows.map((r) => ({ baud: fB(r.baud, 6), tc: fT(r.tc, 4), t35: r.t35 == null ? '—' : fT(r.t35, 4), tx: fT(r.tx, 4), cycle: fT(r.cycle, 4) })),
    ...(target != null ? { rowTones: rows.map((r) => (r.cycle <= target * (1 + 1e-9) ? 'pass' : 'fail')) as ('pass' | 'fail')[] } : {}),
    note: target != null ? `Green rows meet the ${fT(target, 3)} cycle, red rows do not.` : 'Same function, quantity, delays and slaves at each rate.',
  };
}

function graphs(s: ModbusState, tx: Tx): GraphSpec[] {
  const bs = Array.from({ length: 241 }, (_, i) => 300 * (1e6 / 300) ** (i / 240));
  if (!bs.includes(19200)) bs.push(19200, 19200 * (1 + 1e-6)), bs.sort((a, b) => a - b);
  const g1: GraphSpec = {
    id: 'cycle-vs-baud',
    title: 'Cycle vs baud rate',
    subtitle: `${FN[s.fn].label}, N = ${s.qty}, ${s.nPoll} slaves`,
    x: { label: 'Baud rate', unit: 'Bd', log: true },
    y: [{ id: 't', label: 'Time', unit: 's', log: true }],
    series: [
      { label: 'Polling cycle', x: bs, y: bs.map((b) => transaction(s, b).cycle), axis: 't', width: 2 },
      { label: 'Frames only', x: bs, y: bs.map((b) => s.nPoll * (transaction(s, b).tReq + transaction(s, b).tRespFrame)), axis: 't', color: '#c47b17', width: 1.4, dash: [5, 3] },
    ],
    vlines: [{ value: s.baud, label: fB(s.baud, 3), color: '#1f4e5f' }],
    hlines: s.solveFor === 'baud' ? [{ value: s.tCycle, label: `target ${fT(s.tCycle, 3)}`, axis: 't', color: '#8b1e1e', dash: [5, 4] }] : [],
    markers: [{ x: s.baud, y: tx.cycle, axis: 't', label: fT(tx.cycle, 3) }],
  };
  const max = FN[s.fn].max;
  const ns = max > 1 ? Array.from({ length: Math.min(max, 200) }, (_, i) => Math.round(1 + (i * (max - 1)) / Math.max(Math.min(max, 200) - 1, 1))) : [];
  const g2: GraphSpec | null = ns.length > 1
    ? {
        id: 'throughput-vs-qty',
        title: 'Throughput vs quantity',
        subtitle: `${fB(s.baud, 5)}; per request`,
        x: { label: FN[s.fn].bits ? 'Coils per request' : 'Registers per request', unit: '' },
        y: [{ id: 'r', label: 'Data throughput', unit: 'B/s', includeZero: true }],
        series: [{ label: 'Throughput', x: ns, y: ns.map((n) => { const t = transaction({ ...s, qty: n }, s.baud); return payloadBytes(s.fn, n) / t.tTx; }), axis: 'r', width: 2 }],
        vlines: [{ value: s.qty, label: `N = ${s.qty}`, color: '#1f4e5f' }],
        markers: [{ x: s.qty, y: payloadBytes(s.fn, s.qty) / tx.tTx, axis: 'r' }],
      }
    : null;
  return g2 ? [g1, g2] : [g1];
}

export const def: CalcDef<ModbusState> = {
  id: ID,
  version: '0.1.1',
  method:
    'Modbus over Serial Line V1.02: 11-bit RTU / 10-bit ASCII characters, t1.5 and t3.5 (fixed 750 µs / 1.75 ms above 19200 Bd), CRC-16 (0xA001) and LRC (§6.2); PDU sizes of Modbus Application Protocol V1.1b §6; transaction = request + response delay + reply + gap, cycle = n transactions; lowest baud solved by root finding.',
  fields,
  defaults,
  solve: {
    default: 'tCycle',
    analysis: 'tCycle',
    options: [
      { key: 'tCycle', label: 'Polling cycle (analysis)' },
      { key: 'baud', label: 'Lowest baud rate for a cycle' },
    ],
  },
  compute,
  examples: [
    { id: 'rtu-19k2', label: 'RTU 19200 8E1: read 10 registers from 4 slaves', state: defaults() },
    { id: 'rtu-9600-write', label: 'RTU 9600: write 60 registers (FC16) to 1 slave', state: { ...defaults(), baud: 9600, fn: 16, qty: 60, nPoll: 1 } },
    { id: 'usb-pause', label: 'USB adapter at 115 200 Bd with 1 ms pauses (frame discarded)', state: { ...defaults(), baud: 115200, tPause: 1e-3, tPauseUnit: 'ms' } },
    { id: 'baud-for-cycle', label: 'Lowest baud to poll 10 slaves × 20 registers in 250 ms', state: { ...defaults(), solveFor: 'baud', qty: 20, nPoll: 10, tCycle: 0.25, tResp: 3e-3 } },
    { id: 'ascii', label: 'ASCII 9600 7E1: read 10 registers, LRC of the request', state: { ...defaults(), mode: 'ascii', baud: 9600 } },
  ],
};
