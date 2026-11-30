/** UART baud-rate generator and receiver-tolerance budget — calculator definition. DOM-free. */

import type { CalcDef, CalcReport, GraphSpec, ResultItem, TableSpec } from '@/core/calc/types';
import { InputError, emptyReport, errorReport, failReport } from '@/core/calc/types';
import type { FieldSpec } from '@/core/form/form';
import { si } from '@/core/units';
import { U_FREQ, withDefault } from '@/core/unitsets';
import { type Parity, U_BAUD, dataParityBits, frameBits, receiverTolerance, sampling } from './frame';
import { GEN, type GenKind, STANDARD_BAUDS, hasFraction, stmTolerance, worstSample, baudOf, baudRange, budget, clockFor, design, exactDivisor, maxClockTolerance, quantise, registerText, representable } from './model';

export const ID = 'protocol/uart-baud-rate';

export interface UartState {
  solveFor: 'div' | 'fclk' | 'baud';
  gen: GenKind;
  fclk: number;
  fclkUnit: string;
  baud: number;
  baudUnit: string;
  /** Nominal rate the link is meant to run at; the error reference in the analysis mode */
  nominal: number;
  nominalUnit: string;
  /** Divisor register value (DL, USARTDIV or UBRR) */
  div: number;
  data: number;
  parity: Parity;
  stop: number;
  vote: 'majority' | 'single';
  /** This end's clock tolerance, ± % */
  tol1: number;
  /** Other end's total bit-rate error, ± % */
  tol2: number;
}

export const defaults = (): UartState => ({
  solveFor: 'div',
  gen: 'stm16',
  fclk: 16e6,
  fclkUnit: 'MHz',
  baud: 115200,
  baudUnit: 'kBd',
  nominal: 115200,
  nominalUnit: 'kBd',
  div: 8.6875,
  data: 8,
  parity: 'none',
  stop: 1,
  vote: 'majority',
  tol1: 0.01,
  tol2: 1,
});


const fields: FieldSpec[] = [
  {
    kind: 'section',
    title: 'Baud-rate generator',
    fields: [
      {
        kind: 'select',
        key: 'gen',
        label: 'Generator',
        options: (Object.keys(GEN) as GenKind[]).map((k) => ({ value: k, label: GEN[k].label })),
        // A divisor means something else in another generator: recompute it for the target rate. When the new
        // generator cannot reach that rate at this clock, show the nearest setting it has instead (analysis),
        // so a setting switch never ends in an error (§5a).
        apply: (v, s) => {
          const g = GEN[v as GenKind];
          if (!g) return;
          if (design(g, s.fclk, s.baud)) s.solveFor = 'div';
          else {
            s.nominal = s.baud;
            s.solveFor = 'baud';
            s.div = Math.min(g.max, Math.max(g.min, quantise(g, exactDivisor(g, s.fclk, s.baud))));
          }
        },
        help: '16550-type: bit rate = f_clk / (16·DL), DL a whole number. STM32 USART: f_clk / (16·USARTDIV) or, with OVER8 = 1, f_clk / (8·USARTDIV), USARTDIV in steps of 1/16 or 1/8. AVR: f_OSC / (16·(UBRR + 1)), or 8 instead of 16 with U2X = 1.',
      },
      { kind: 'number', key: 'fclk', symbol: 'f_clk', label: 'Peripheral clock', units: withDefault(U_FREQ, 'MHz'), unitKey: 'fclkUnit', solvable: true, min: 1e3, max: 1e9, limitNote: 'UART peripheral clocks run from about 1 kHz (watch crystals) to a few hundred MHz.', help: 'The clock that feeds the baud-rate generator (APB clock on STM32, f_OSC on AVR, XIN on a 16550). When solved: the clock that makes the divisor exact for the target rate.' },
      {
        kind: 'number', key: 'baud', symbol: 'B', label: 'Baud rate', units: U_BAUD, unitKey: 'baudUnit', solvable: true, min: 1, max: 1e8,
        limitNote: 'UART bit rates run from a few baud to tens of megabaud.',
        help: 'The bit rate both ends are set to (the target). When solved: the rate this clock and divisor actually produce; the error is then measured against the nominal rate.',
        // analysing a register setting keeps the rate it is meant to give as the error reference
        onSolve: (s) => {
          s.nominal = s.baud;
          s.solveFor = 'baud';
        },
      },
      { kind: 'number', key: 'nominal', symbol: 'B_nom', label: 'Nominal rate', units: U_BAUD, unitKey: 'nominalUnit', min: 1, max: 1e8, visible: (s) => s.solveFor === 'baud', limitNote: 'UART bit rates run from a few baud to tens of megabaud.', help: 'The rate the link is meant to run at (the other end’s setting). The baud-rate error is the actual rate against this one.' },
      { kind: 'number', key: 'div', symbol: 'DIV', label: 'Divisor register', solvable: true, min: 0, max: 65535, digits: 8, limitNote: 'Divisor registers are at most 16 bits wide.', help: 'DL for a 16550, USARTDIV (mantissa + fraction) for an STM32, UBRR for an AVR. When solved: the nearest setting for the target rate.' },
    ],
  },
  {
    kind: 'section',
    title: 'Frame',
    fields: [
      { kind: 'number', key: 'data', symbol: 'D', label: 'Data bits', min: 5, max: 9, integer: true, limitNote: 'UART characters carry 5 to 9 data bits.' },
      { kind: 'select', key: 'parity', label: 'Parity', options: [{ value: 'none', label: 'None' }, { value: 'even', label: 'Even' }, { value: 'odd', label: 'Odd' }] },
      { kind: 'select', key: 'stop', label: 'Stop bits', options: [{ value: 1, label: '1' }, { value: 1.5, label: '1.5' }, { value: 2, label: '2' }], help: 'The receiver samples only the first stop bit, so more stop bits add idle time but no clock tolerance.' },
    ],
  },
  {
    kind: 'section',
    title: 'Clock tolerance',
    fields: [
      { kind: 'number', key: 'tol1', symbol: 'δ_clk', label: 'This clock ±', suffix: '%', min: 0, max: 20, limitNote: 'Clock tolerances above 20 % leave no UART working at all.', help: 'Tolerance of the peripheral clock over temperature and life: crystal 0.005–0.01 %, ceramic resonator 0.5 %, trimmed RC oscillator 1–3 %.' },
      { kind: 'number', key: 'tol2', symbol: 'δ_far', label: 'Other end ±', suffix: '%', min: 0, max: 20, limitNote: 'Bit-rate errors above 20 % leave no UART working at all.', help: 'Total bit-rate error of the other device: its divisor error plus its clock tolerance. 0 for an exact reference.' },
      { kind: 'select', key: 'vote', label: 'Receiver sampling', options: [{ value: 'majority', label: '3-sample majority' }, { value: 'single', label: 'One sample at centre' }], help: 'Most UARTs vote over three samples at the bit centre (8, 9, 10 of 16 on AVR). Single-sample mode (STM32 ONEBIT) takes sample S/2 + 1 only.' },
    ],
  },
];

const fB = (b: number, d = 5) => si(b, 'Bd', d);
const fT = (t: number) => si(t, 's', 4);
const pct = (x: number, d = 2) => {
  const v = x * 100;
  const a = Math.abs(v);
  const t = a === 0 ? '0' : a < 0.01 ? a.toPrecision(2) : a.toFixed(d);
  return `${v > 0 ? '+' : v < 0 ? '−' : '±'}${t} %`;
};
const fDiv = (kind: GenKind, d: number) => (GEN[kind].step < 1 ? +d.toFixed(4) + '' : String(Math.round(d)));

function finite(name: string, v: unknown): number {
  if (typeof v !== 'number' || !Number.isFinite(v)) throw new InputError(`${name} is not a number.`, [`${name} needs a finite number.`]);
  return v;
}

export function compute(st: UartState): CalcReport {
  try {
    return run(st);
  } catch (e) {
    return { ...errorReport(ID, e), solveFor: st.solveFor };
  }
}

function checkDivisor(kind: GenKind, div: number): void {
  const g = GEN[kind];
  if (div < g.min - 1e-9 || div > g.max + 1e-9)
    throw new InputError(`The divisor (${fDiv(kind, div)}) is outside what this register holds (${g.min} to ${+g.max.toFixed(4)}).`, [
      `The ${g.label} generator divides the clock by a register value between ${g.min} and ${+g.max.toFixed(4)}.`,
      'Enter a divisor in that range, or solve for the divisor from the target baud rate.',
    ]);
  if (!representable(g, div)) {
    const q = quantise(g, div);
    throw new InputError(`The divisor (${+div.toPrecision(8)}) is not a setting this register can hold: the nearest is ${fDiv(kind, q)}.`, [
      g.step === 1 ? `The ${g.label} generator takes whole numbers only.` : `The ${g.label} generator stores the divisor as a whole mantissa plus a fraction in steps of 1/${Math.round(1 / g.step)}.`,
      `Enter ${fDiv(kind, q)}, or solve for the divisor from the target baud rate.`,
    ]);
  }
}

function run(st: UartState): CalcReport {
  const s: UartState = { ...st };
  if (!(s.gen in GEN)) throw new InputError(`Unknown generator "${String(s.gen)}".`, ['Choose one of the generators in the list.']);
  const g = GEN[s.gen];
  const data = finite('Data bits', s.data);
  if (!(data >= 5 && data <= 9 && Number.isInteger(data))) throw new InputError('Data bits must be a whole number from 5 to 9.', ['UART characters carry 5 to 9 data bits.']);
  if (![1, 1.5, 2].includes(s.stop)) throw new InputError('Stop bits must be 1, 1.5 or 2.', ['UARTs send 1, 1.5 or 2 stop bits.']);
  const t1 = finite('This clock tolerance', s.tol1) / 100;
  const t2 = finite('Other end tolerance', s.tol2) / 100;
  if (t1 < 0 || t1 >= 1 || t2 < 0 || t2 >= 1) throw new InputError('Clock tolerances must be between 0 and 100 %.', ['A tolerance is a ± range around the nominal frequency, so it cannot be negative or reach 100 %.']);
  const frame = { data, parity: s.parity, stop: s.stop };

  // ── solve (one forward equation: B = f_clk / (OS·(DIV + offset)))
  switch (s.solveFor) {
    case 'div': {
      const fclk = finite('Peripheral clock', s.fclk);
      const baud = finite('Target baud rate', s.baud);
      const d = design(g, fclk, baud);
      if (!d) {
        const r = baudRange(g, fclk);
        const exact = exactDivisor(g, fclk, baud);
        if (exact < g.min)
          return failReport(ID, `The target baud rate (${fB(baud, 4)}) is too high for a ${si(fclk, 'Hz', 4)} clock: this generator reaches at most ${fB(r.hi, 4)}.`, [
            `The generator divides the clock by ${g.os} times the divisor, and the smallest divisor is ${g.min}${g.offset ? ` (UBRR = 0, dividing by ${g.os})` : ''}:`,
            { eq: `B_max = f_clk / (${g.os} × ${g.min + g.offset}) = ${fB(r.hi, 4)}` },
            `To fix it, raise the peripheral clock above ${si(clockFor(g, baud, g.min), 'Hz', 4)}, choose an 8× generator, or lower the baud rate.`,
          ], { solveFor: s.solveFor });
        return failReport(ID, `The target baud rate (${fB(baud, 4)}) is too low for a ${si(fclk, 'Hz', 4)} clock: this generator reaches down to ${fB(r.lo, 4)}.`, [
          `The divisor register holds at most ${+g.max.toFixed(4)}, so the slowest rate is`,
          { eq: `B_min = f_clk / (${g.os} × ${+(g.max + g.offset).toFixed(4)}) = ${fB(r.lo, 4)}` },
          'To fix it, use a slower peripheral clock (a prescaler) or a higher baud rate.',
        ], { solveFor: s.solveFor });
      }
      s.div = d.div;
      break;
    }
    // Divisor → clock or baud round trips do not return the typed clock or target rate: the divisor is
    // rounded to a register step on purpose (a known mode-switch harness false positive, like E-series parts).
    case 'fclk':
      checkDivisor(s.gen, s.div);
      s.fclk = clockFor(g, finite('Target baud rate', s.baud), s.div);
      break;
    case 'baud':
      checkDivisor(s.gen, s.div);
      finite('Nominal rate', s.nominal);
      s.baud = baudOf(g, finite('Peripheral clock', s.fclk), s.div);
      break;
    default:
      throw new InputError(`Unknown solve-for choice "${String(s.solveFor)}".`, ['Click ◎ beside the divisor, the clock or the baud rate.']);
  }

  const actual = baudOf(g, s.fclk, s.div);
  const target = s.solveFor === 'baud' ? s.nominal : s.baud;
  const err = actual / target - 1;
  const D = dataParityBits(frame);
  const N = frameBits(frame);
  const stm = s.gen === 'stm16' || s.gen === 'stm8';
  const smp = stm ? null : sampling(g.os, s.vote === 'majority');
  const tol = stm ? stmTolerance(g.os, s.vote === 'single', D, hasFraction(s.div)) : receiverTolerance(D, smp!);
  const bud = budget(err, t1, t2, tol);
  const window = Math.min(1 - tol.rSlow, tol.rFast - 1);
  const t1max = maxClockTolerance(err, t2, tol);
  const exact = exactDivisor(g, s.fclk, target);
  const range = baudRange(g, s.fclk);
  const tBit = 1 / actual;

  const S = g.os;
  const worst = worstSample(bud, tol, D, smp);
  const stopOffset = worst.offset;

  const report: CalcReport = { ...emptyReport(ID), solveFor: s.solveFor };
  const item = (key: string, label: string, value: number | string | null, unit: string, display: string, extra: Partial<ResultItem> = {}): ResultItem => ({ key, label, value, unit, display, ...extra });
  const primary: ResultItem[] = [];
  if (s.solveFor === 'div') primary.push(item('div', 'Divisor', s.div, '', fDiv(s.gen, s.div), { symbol: 'DIV', solved: true, primary: true, note: registerText(s.gen, s.div) }));
  if (s.solveFor === 'fclk') primary.push(item('fclk', 'Clock for an exact rate', s.fclk, 'Hz', si(s.fclk, 'Hz', 6), { symbol: 'f_clk', solved: true, primary: true, note: `${g.os} × ${+(s.div + g.offset).toFixed(4)} × ${fB(s.baud, 6)}` }));
  if (s.solveFor === 'baud') primary.push(item('baud', 'Baud rate', s.baud, 'Bd', fB(s.baud, 6), { symbol: 'B', solved: true, primary: true, note: `${registerText(s.gen, s.div)} · nominal ${fB(s.nominal, 6)}` }));
  if (s.solveFor !== 'baud') primary.push(item('actual', 'Actual baud rate', actual, 'Bd', fB(actual, 6), { symbol: 'B_act', primary: true, note: `bit time ${fT(tBit)}` }));
  primary.push(item('err', 'Baud-rate error', err, '', pct(err, 3), { symbol: 'e', primary: true, tone: Math.abs(err) > window / 2 ? (bud.ok ? 'warn' : 'fail') : '', note: `receiver window ${pct(tol.rSlow - 1)} … ${pct(tol.rFast - 1)}` }));
  primary.push(
    item('headroom', 'Worst-case headroom', bud.headroom, '', pct(bud.headroom), {
      primary: true,
      tone: bud.ok ? 'pass' : 'fail',
      note: bud.ok ? `with ±${+(t1 * 100).toPrecision(3)} % here, ±${+(t2 * 100).toPrecision(3)} % there` : 'frames will be lost',
    }),
  );
  report.status = bud.ok ? { text: 'PASS', tone: 'pass' } : { text: 'FAIL', tone: 'fail' };

  const rest: ResultItem[] = [
    item('frameBits', 'Bits per character', N, '', `${N} (${frame.data}${frame.parity === 'none' ? 'N' : frame.parity === 'even' ? 'E' : 'O'}${frame.stop})`, { symbol: 'N', group: 'Frame' }),
    item('tBit', 'Bit time', tBit, 's', fT(tBit), { symbol: 'T_bit', group: 'Frame' }),
    item('tChar', 'Character time', N * tBit, 's', fT(N * tBit), { symbol: 'T_char', group: 'Frame' }),
    item('charRate', 'Characters per second', actual / N, '1/s', `${+(actual / N).toPrecision(5)} /s`, { group: 'Frame', note: 'back to back' }),
    item('throughput', 'Payload rate', (actual / N) * frame.data, 'bit/s', si((actual / N) * frame.data, 'bit/s', 4), { group: 'Frame', note: `${((frame.data / N) * 100).toFixed(1)} % efficiency` }),
    item('exactDiv', 'Exact divisor', exact, '', +exact.toPrecision(7) + '', { group: 'Divisor', note: 'before rounding to the register step' }),
    item('register', 'Register setting', registerText(s.gen, s.div), '', registerText(s.gen, s.div), { group: 'Divisor' }),
    item('bMax', 'Fastest rate at this clock', range.hi, 'Bd', fB(range.hi, 4), { group: 'Divisor', note: `divisor ${g.min}` }),
    item('bMin', 'Slowest rate at this clock', range.lo, 'Bd', fB(range.lo, 4), { group: 'Divisor', note: `divisor ${+g.max.toFixed(4)}` }),
    item('rSlow', 'Slowest stream accepted', tol.rSlow, '', pct(tol.rSlow - 1), { symbol: 'R_slow', group: 'Receiver window', note: `D = ${D}, ${S}× sampling` }),
    item('rFast', 'Fastest stream accepted', tol.rFast, '', pct(tol.rFast - 1), { symbol: 'R_fast', group: 'Receiver window' }),
    item('window', 'Total mismatch allowed', window, '', `±${(window * 100).toFixed(2)} %`, { group: 'Receiver window', note: 'smaller side of the window' }),
    item('perEnd', 'Each end, split evenly', window / 2, '', `±${(window * 50).toFixed(2)} %`, { group: 'Receiver window' }),
    item('t1max', 'Largest clock tolerance here', t1max, '', t1max > 0 ? `±${+(t1max * 100).toPrecision(3)} %` : 'none', { group: 'Receiver window', tone: t1max >= t1 ? '' : 'fail', note: `with ${pct(err, 3)} divisor error and ±${+(t2 * 100).toPrecision(3)} % there` }),
    item('rxLo', 'Receiving: stream/receiver', bud.rx.lo, '', `${pct(bud.rx.lo - 1)} … ${pct(bud.rx.hi - 1)}`, { group: 'Worst case', note: 'other end → this end' }),
    item('txLo', 'Sending: stream/receiver', bud.tx.lo, '', `${pct(bud.tx.lo - 1)} … ${pct(bud.tx.hi - 1)}`, { group: 'Worst case', note: 'this end → other end' }),
    item('stopOffset', 'Stop-bit sample offset', stopOffset, 'bit', `${stopOffset >= 0 ? '+' : '−'}${Math.abs(stopOffset).toFixed(3)} bit`, { group: 'Worst case', note: 'from the stop-bit centre; the edge is ±0.5', tone: Math.abs(stopOffset) > 0.5 ? 'fail' : '' }),
  ];
  report.results = [...primary, ...rest];
  report.tables.push(standardTable(s, t1, t2, (div) => (stm ? stmTolerance(g.os, s.vote === 'single', D, hasFraction(div)) : tol), window));

  const { warnings, notes } = report;
  if (!bud.ok)
    warnings.push(
      Math.abs(err) > window / 2
        ? `The divisor alone is ${pct(err)} off: pick a clock that divides evenly (1.8432, 7.3728, 11.0592, 14.7456 or 18.432 MHz), a fractional generator, U2X / 8× mode, or a lower baud rate.`
        : `The clock tolerances (±${+(t1 * 100).toPrecision(3)} % and ±${+(t2 * 100).toPrecision(3)} %) use up the receiver window: use a crystal instead of an RC oscillator at one end, or auto-baud.`,
    );
  else if (Math.abs(err) > window / 2) warnings.push(`The divisor error (${pct(err)}) takes more than half of the ±${(window * 100).toFixed(2)} % window, leaving the other end less than the usual even split. Prefer a clock that divides evenly.`);
  if (stm && D > 9) warnings.push('An STM32 USART frame holds at most 9 bits including parity: use 8 data bits with parity or 9 without.');
  if (s.stop === 1.5 && (s.gen === 'avr' || s.gen === 'avr2x')) warnings.push('AVR USARTs send 1 or 2 stop bits only; 1.5 is not available there.');
  if (s.stop === 1.5 && s.gen === 'x16' && frame.data !== 5) notes.push('A 16550 sends 1.5 stop bits only with 5 data bits; with more it sends 2.');
  if (g.step === 1 && exact < 8 && Math.abs(err) > 0.005) notes.push(`The exact divisor is only ${+exact.toPrecision(4)}, so one register step changes the rate by ${((1 / Math.max(quantise(g, exact) + g.offset, 1)) * 100).toFixed(1)} %. A faster clock or a fractional generator gives finer steps.`);
  if (actual > 5e6) notes.push('Above a few MBd, cable skew, transceiver delay and the receiver input filter matter more than the divisor.');
  notes.push(
    stm
      ? `Receiver window from the STM32 reference manual’s tolerance table (${S}×, ONEBIT = ${s.vote === 'single' ? 1 : 0}, M = ${D >= 9 ? 1 : 0}, DIV_Fraction ${hasFraction(s.div) ? '≠' : '='} 0).`
      : 'Receiver window from the AVR data sheets: the first voting sample of the stop bit must fall inside it when the stream is slow, the middle sample when it is fast. Applied here to the 16550 too, which is not specified in that detail.',
    'Both ends are assumed to use the same receiver sampling.',
  );

  report.summary = `${g.label} · ${si(s.fclk, 'Hz', 6)} → ${fB(actual, 6)} (${pct(err, 3)}) · ${N}-bit frame`;
  report.details = { exactDiv: exact, tol, bud, os: g.os, D, N, worstR: worst.ratio, stopOffset, smp, target };
  report.graphs = graphs(s, window, err, target);
  return report;
}

function standardTable(s: UartState, t1: number, t2: number, tolFor: (div: number) => ReturnType<typeof receiverTolerance>, window: number): TableSpec {
  const g = GEN[s.gen];
  const rows: TableSpec['rows'] = [];
  const display: Record<string, string>[] = [];
  const tones: ('pass' | 'warn' | 'fail' | '')[] = [];
  for (const b of STANDARD_BAUDS) {
    const d = design(g, s.fclk, b);
    if (!d) continue;
    const bu = budget(d.err, t1, t2, tolFor(d.div));
    rows.push({ baud: b, div: d.div, actual: d.actual, err: d.err * 100, headroom: bu.headroom * 100 });
    display.push({ baud: fB(b, 6), div: fDiv(s.gen, d.div), actual: fB(d.actual, 6), err: pct(d.err, 3), headroom: pct(bu.headroom) });
    tones.push(!bu.ok ? 'fail' : Math.abs(d.err) > window / 2 ? 'warn' : 'pass');
  }
  return {
    id: 'standard',
    title: `Standard rates at ${si(s.fclk, 'Hz', 6)} (${g.label})`,
    columns: [
      { key: 'baud', label: 'Baud rate', unit: 'Bd' },
      { key: 'div', label: 'Divisor' },
      { key: 'actual', label: 'Actual', unit: 'Bd' },
      { key: 'err', label: 'Error', unit: '%' },
      { key: 'headroom', label: 'Headroom', unit: '%' },
    ],
    rows,
    display,
    rowTones: tones,
    note: `Rates the register can reach at this clock. Red: the worst case with both clock tolerances leaves the receiver window. Yellow: it fits, but the divisor error alone takes more than half of the ±${(window * 100).toFixed(2)} % window.`,
  };
}

function logspace(a: number, b: number, n: number): number[] {
  return Array.from({ length: n }, (_, i) => a * (b / a) ** (i / (n - 1)));
}

function graphs(s: UartState, window: number, err: number, target: number): GraphSpec[] {
  const g = GEN[s.gen];
  const lim = Math.max(window * 1.6, Math.min(Math.abs(err) * 1.3, 0.5)) * 100;
  const limits = [
    { value: window * 100, label: `+${(window * 100).toFixed(2)} %`, axis: 'e', color: '#8b1e1e', dash: [5, 4] },
    { value: -window * 100, label: `−${(window * 100).toFixed(2)} %`, axis: 'e', color: '#8b1e1e', dash: [5, 4] },
  ];
  const r = baudRange(g, s.fclk);
  const lo = Math.max(r.lo, 50);
  const hi = Math.max(r.hi, lo * 10);
  const bs = logspace(lo, hi, 1600);
  const errAt = (b: number) => {
    const d = design(g, s.fclk, b);
    return d ? d.err * 100 : NaN;
  };
  const keep = (xs: number[], ys: number[]) => {
    const ok = ys.map(Number.isFinite);
    return { x: xs.filter((_, i) => ok[i]), y: ys.filter((_, i) => ok[i]) };
  };
  const e1 = keep(bs, bs.map(errAt));
  const std = STANDARD_BAUDS.filter((b) => b >= r.lo && b <= r.hi).map((b) => ({ x: b, y: errAt(b) })).filter((p) => Number.isFinite(p.y) && Math.abs(p.y) <= lim);
  const byBaud: GraphSpec = {
    id: 'error-vs-baud',
    title: 'Error vs baud rate',
    subtitle: `${g.label} at ${si(s.fclk, 'Hz', 5)}; dots: standard rates`,
    x: { label: 'Target baud rate', unit: 'Bd', log: true },
    y: [{ id: 'e', label: 'Baud-rate error', unit: '%', min: -lim, max: lim }],
    series: [{ label: 'Error', x: e1.x, y: e1.y, axis: 'e', width: 1.4 }],
    hlines: limits,
    markers: [...std.map((p) => ({ x: p.x, y: p.y, axis: 'e', color: '#4f8a8b' })), ...(target >= lo && target <= hi ? [{ x: target, y: err * 100, axis: 'e', label: fB(target, 4) }] : [])],
  };
  const fs = Array.from({ length: 1601 }, (_, i) => s.fclk * (0.5 + (1.5 * i) / 1600));
  const errF = (f: number) => {
    const d = design(g, f, target);
    return d ? d.err * 100 : NaN;
  };
  const e2 = keep(fs, fs.map(errF));
  const byClock: GraphSpec = {
    id: 'error-vs-clock',
    title: 'Error vs clock',
    subtitle: `${fB(target, 6)} target`,
    x: { label: 'Peripheral clock', unit: 'Hz' },
    y: [{ id: 'e', label: 'Baud-rate error', unit: '%', min: -lim, max: lim }],
    series: e2.x.length > 1 ? [{ label: 'Error', x: e2.x, y: e2.y, axis: 'e', width: 1.4 }] : [],
    hlines: limits,
    vlines: [{ value: s.fclk, label: si(s.fclk, 'Hz', 5), color: '#1f4e5f' }],
    markers: [{ x: s.fclk, y: err * 100, axis: 'e', label: `${(err * 100).toFixed(2)} %` }],
  };
  return e2.x.length > 1 ? [byBaud, byClock] : [byBaud];
}

export const def: CalcDef<UartState> = {
  id: ID,
  version: '0.1.1',
  method:
    'Divisor from B = f_clk/(OS·DIV) for 16550 (TI TL16C550D), STM32 USART fractional BRR (RM0402/RM0090 §Fractional baud rate generation) and AVR UBRR with U2X (ATmega8A data sheet, internal clock generation); receiver window R_slow = (D+1)S/(S−1+DS+S_F), R_fast = (D+2)S/((D+1)S+S_M) from the AVR data sheet §24.8.3 (AVR, 16550) or the STM32 tolerance tables (RM0402 Tables 150/151), applied to both directions with both clock tolerances.',
  fields,
  defaults,
  solve: {
    default: 'div',
    analysis: 'baud',
    options: [
      { key: 'div', label: 'Divisor for a target baud rate' },
      { key: 'fclk', label: 'Clock that makes a divisor exact' },
      { key: 'baud', label: 'Baud rate from clock and divisor (analysis)' },
    ],
  },
  compute,
  examples: [
    { id: 'stm32-115k', label: 'STM32 at 16 MHz, 115 200 Bd 8N1 (divisor 8.6875)', state: defaults() },
    { id: 'avr-16m-115k', label: 'AVR at 16 MHz, 115 200 Bd, U2X = 0: −3.5 % (fails)', state: { ...defaults(), gen: 'avr', div: 8, tol1: 0.01, tol2: 1 } },
    { id: 'avr-16m-u2x', label: 'Same with U2X = 1: UBRR 16, +2.1 %', state: { ...defaults(), gen: 'avr2x', div: 16, tol1: 0.01, tol2: 1 } },
    { id: 'avr-crystal', label: 'Crystal for exact rates: UBRR 7 at 115 200 Bd (solve clock)', state: { ...defaults(), solveFor: 'fclk', gen: 'avr', div: 7, fclk: 14.7456e6, tol1: 0.005, tol2: 0.5 } },
    { id: 'stm32-8m-57k6', label: 'STM32 at 8 MHz, 57 600 Bd (RM0402 table: 8.6875, 57.554 kBd)', state: { ...defaults(), fclk: 8e6, baud: 57600, div: 8.6875 } },
    { id: 'x16-rc', label: '16550 at 1.8432 MHz, DL 12, RC-clocked peer 8E1 (analysis)', state: { ...defaults(), solveFor: 'baud', gen: 'x16', fclk: 1.8432e6, baud: 9600, baudUnit: 'Bd', nominal: 9600, nominalUnit: 'Bd', div: 12, parity: 'even', tol1: 0.01, tol2: 3 } },
  ],
};
