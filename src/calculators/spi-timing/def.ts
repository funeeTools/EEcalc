/** SPI timing — calculator definition (inputs, solve-for, report). DOM-free. */

import type { CalcDef, CalcReport, GraphSpec, ResultItem } from '@/core/calc/types';
import { InputError, emptyReport, errorReport, failReport } from '@/core/calc/types';
import type { FieldSpec } from '@/core/form/form';
import { si } from '@/core/units';
import { U_CAP, U_FREQ, U_OHM, withDefault } from '@/core/unitsets';
import { type Mode, type Sampling, type SpiIn, csActive, leadingPhase, margins as rawMargins, maxLine, periodLimits } from './model';

/** Margins with floating-point residue below 1 fs snapped to 0 (a solved limit lands exactly on zero). */
const margins = (p: SpiIn) => {
  const m = rawMargins(p);
  for (const k of Object.keys(m) as (keyof typeof m)[]) if (Math.abs(m[k]) < 1e-15) m[k] = 0;
  return m;
};

export const ID = 'protocol/spi-timing';

export interface SpiState {
  solveFor: 'f' | 'len' | 'margin';
  /** MISO setup margin: always an output (its ◎ selects the margin analysis) */
  misoSetup: number;
  misoSetupUnit: string;
  mode: Mode;
  sampling: Sampling;
  f: number;
  fUnit: string;
  /** SCLK high time, % of the period */
  duty: number;
  tCk: number;
  tCkUnit: string;
  tSuM: number;
  tSuMUnit: string;
  tHM: number;
  tHMUnit: string;
  tMoV: number;
  tMoVUnit: string;
  tMoH: number;
  tMoHUnit: string;
  tV: number;
  tVUnit: string;
  tOH: number;
  tOHUnit: string;
  tSuS: number;
  tSuSUnit: string;
  tHS: number;
  tHSUnit: string;
  /** Slave maximum SCLK, optional */
  fSlv: number | null;
  fSlvUnit: string;
  /** Slave CS-to-output-valid, optional (first bit in modes 0 and 2) */
  tCsv: number | null;
  tCsvUnit: string;
  /** Trace length master ↔ slave, one way, m */
  len: number;
  lenUnit: string;
  /** Trace delay per length, s/m */
  tpd: number;
  tpdUnit: string;
  tIso: number;
  tIsoUnit: string;
  rOut: number;
  rOutUnit: string;
  cLoad: number;
  cLoadUnit: string;
  bits: number;
  nDev: number;
  lenHop: number;
  lenHopUnit: string;
  tLead: number;
  tLeadUnit: string;
  tLag: number;
  tLagUnit: string;
  tIdle: number;
  tIdleUnit: string;
  /** Target frame rate, optional (sets the longest chain) */
  fFrame: number | null;
  fFrameUnit: string;
}

const ns = (v: number) => v * 1e-9;
export const defaults = (): SpiState => ({
  solveFor: 'f',
  misoSetup: 0,
  misoSetupUnit: 'ns',
  mode: 0,
  sampling: 'half',
  f: 44.247787610619476e6,
  fUnit: 'MHz',
  duty: 50,
  tCk: 0,
  tCkUnit: 'ns',
  tSuM: ns(5),
  tSuMUnit: 'ns',
  tHM: 0,
  tHMUnit: 'ns',
  tMoV: ns(7.375),
  tMoVUnit: 'ns',
  tMoH: ns(2.375),
  tMoHUnit: 'ns',
  tV: ns(5),
  tVUnit: 'ns',
  tOH: ns(2),
  tOHUnit: 'ns',
  tSuS: ns(2),
  tSuSUnit: 'ns',
  tHS: ns(1),
  tHSUnit: 'ns',
  fSlv: 100e6,
  fSlvUnit: 'MHz',
  tCsv: null,
  tCsvUnit: 'ns',
  len: 0.1,
  lenUnit: 'mm',
  tpd: 6.5e-9,
  tpdUnit: 'ps/mm',
  tIso: 0,
  tIsoUnit: 'ns',
  rOut: 25,
  rOutUnit: 'Ω',
  cLoad: 0,
  cLoadUnit: 'pF',
  bits: 32,
  nDev: 1,
  lenHop: 0.02,
  lenHopUnit: 'mm',
  tLead: ns(20),
  tLeadUnit: 'ns',
  tLag: ns(20),
  tLagUnit: 'ns',
  tIdle: ns(50),
  tIdleUnit: 'ns',
  fFrame: null,
  fFrameUnit: 'kHz',
});

const U_T: Record<string, number> = { ns: 1e-9, ps: 1e-12, 'µs': 1e-6 };
const U_TL: Record<string, number> = { ns: 1e-9, 'µs': 1e-6, ms: 1e-3 };
const U_L: Record<string, number> = { mm: 1e-3, cm: 1e-2, m: 1, km: 1e3, in: 0.0254 };
const U_TPD: Record<string, number> = { 'ps/mm': 1e-9, 'ps/in': 1e-12 / 0.0254, 'ns/m': 1e-9 };
const U_F = withDefault(U_FREQ, 'MHz');
const t = (key: string, symbol: string, label: string, help: string, extra: Record<string, unknown> = {}): FieldSpec =>
  ({ kind: 'number', key, symbol, label, units: U_T, unitKey: `${key}Unit`, min: 0, max: 1e-6, help, ...extra }) as FieldSpec;

const MODE_LABEL = ['Mode 0 (CPOL 0, CPHA 0)', 'Mode 1 (CPOL 0, CPHA 1)', 'Mode 2 (CPOL 1, CPHA 0)', 'Mode 3 (CPOL 1, CPHA 1)'];

const fields: FieldSpec[] = [
  {
    kind: 'section',
    title: 'Clock and mode',
    fields: [
      { kind: 'select', key: 'mode', label: 'SPI mode', options: MODE_LABEL.map((l, i) => ({ value: i, label: l })), help: 'CPOL sets the idle level of SCLK; CPHA = 0 samples on the first (leading) edge and changes data on the trailing edge, CPHA = 1 the other way round. With a 50 % clock all modes give the same margins; with another duty cycle the mode decides whether the high or the low phase carries the data.' },
      {
        kind: 'select',
        key: 'sampling',
        label: 'Master samples MISO',
        options: [
          { value: 'half', label: 'On the opposite edge (standard)' },
          { value: 'full', label: 'One full cycle later (delayed capture)' },
        ],
        help: 'Standard SPI: the master samples half a period after the slave launched the bit, so the whole read loop must fit in half a period. Some masters can sample one edge later (delayed or late sampling): the loop then gets a full period, but the hold check relies on the slave’s output hold time.',
      },
      { kind: 'number', key: 'f', symbol: 'f_SCLK', label: 'SCLK frequency', units: U_F, unitKey: 'fUnit', unitFamily: 'none', solvable: true, min: 1e3, max: 2e9 },
      {
        kind: 'number', key: 'misoSetup', symbol: 'M_su', label: 'MISO setup margin', units: U_T, unitKey: 'misoSetupUnit', min: -1, max: 1,
        // always computed; ◎ switches to the margin analysis at the entered SCLK and trace length
        solvable: true, solvedWhen: () => true, onUnsolve: (_s, r) => (r.solveFor = 'margin'),
        help: 'Time to spare between MISO becoming valid at the master and the master’s setup window. Always computed; click ◎ to analyse the entered SCLK and trace length.',
      },
      { kind: 'number', key: 'duty', symbol: 'D', label: 'SCLK high time', suffix: '%', min: 5, max: 95, help: 'High time as a share of the period. Many masters generate exactly 50 %; a divided-down odd clock may not.' },
    ],
  },
  {
    kind: 'section',
    title: 'Master',
    fields: [
      t('tSuM', 't_su,M', 'MISO setup time', 'Master input setup time before its sampling edge (data sheet).'),
      t('tHM', 't_h,M', 'MISO hold time', 'Master input hold time after its sampling edge.'),
      t('tMoV', 't_V,MOSI', 'MOSI valid delay', 'Maximum delay from the master’s launching SCLK edge to valid MOSI, at the pins.'),
      t('tMoH', 't_H,MOSI', 'MOSI hold (min delay)', 'Minimum time MOSI stays unchanged after the launching edge.'),
      t('tCk', 't_CK', 'SCLK output delay', 'Delay from the master’s internal clock to the SCLK pin. Leave 0 when the master’s setup time is given relative to its SCLK pin, as most data sheets do.'),
    ],
  },
  {
    kind: 'section',
    title: 'Slave',
    fields: [
      t('tV', 't_V', 'Output valid (t_CO)', 'Maximum delay from the slave’s launching SCLK edge to valid MISO (t_V, t_CO, t_DO in data sheets).'),
      t('tOH', 't_OH', 'Output hold', 'Minimum time MISO stays valid after the launching edge.'),
      t('tSuS', 't_su,S', 'Input setup', 'Slave MOSI setup time before its sampling edge (t_DS, t_SU).'),
      t('tHS', 't_h,S', 'Input hold', 'Slave MOSI hold time after its sampling edge (t_DH).'),
      { kind: 'number', key: 'fSlv', symbol: 'f_max,S', label: 'Slave max SCLK', units: U_F, unitKey: 'fSlvUnit', unitFamily: 'none', min: 1e3, max: 2e9, optional: true, zeroHint: 'none', help: 'Optional: the highest SCLK in the slave’s data sheet. Leave blank to ignore.' },
      t('tCsv', 't_CSV', 'CS to output valid', 'Optional: delay from CS falling to the first MISO bit. In modes 0 and 2 the first bit is sampled on the first edge, so it must arrive within the CS lead time. Leave blank to skip.', { optional: true, zeroHint: 'skip' }),
    ],
  },
  {
    kind: 'section',
    title: 'Board',
    fields: [
      { kind: 'number', key: 'len', symbol: 'L', label: 'Trace length', units: U_L, unitKey: 'lenUnit', unitFamily: 'none', solvable: true, min: 0, max: 1e5, help: 'One-way trace length between master and slave; SCLK goes out and MISO comes back over about this length.' },
      { kind: 'number', key: 'tpd', symbol: 't_pd', label: 'Trace delay', units: U_TPD, unitKey: 'tpdUnit', min: 3.34e-9, max: 20e-9, limitNote: 'Nothing travels faster than light, 3.34 ps per mm; PCB traces are about 5.5–7 ps/mm.', help: 'About 5.5–6 ps/mm for outer-layer FR-4 microstrip, 6.5–7 ps/mm for inner-layer stripline, about 5 ns/m for cable.' },
      t('tIso', 't_iso', 'Isolator delay', 'Propagation delay of one digital-isolator channel, if SCLK and MISO pass through one. Counted on both the SCLK and the MISO channel.'),
      { kind: 'number', key: 'rOut', symbol: 'R_o', label: 'Driver resistance', units: withDefault(U_OHM, 'Ω'), unitKey: 'rOutUnit', min: 0, max: 1e4, help: 'Output resistance of the SCLK and MISO drivers (often 15–50 Ω for a CMOS output).' },
      { kind: 'number', key: 'cLoad', symbol: 'C_L', label: 'Extra load capacitance', units: U_CAP, unitKey: 'cLoadUnit', min: 0, max: 1e-9, help: 'Load beyond the one the data-sheet delays were measured with. It adds ln2·R_o·C_L to each line’s 50 % crossing. Leave 0 if the data sheet’s test load matches your board.' },
    ],
  },
  {
    kind: 'section',
    title: 'Frame',
    fields: [
      { kind: 'number', key: 'bits', symbol: 'N', label: 'Bits per device', integer: true, min: 1, max: 4096 },
      { kind: 'number', key: 'nDev', symbol: 'n', label: 'Devices in chain', integer: true, min: 1, max: 256, help: 'Daisy chain: each device’s data output feeds the next one’s input, all on one CS, so a frame carries n × N bits. 1 = a single slave.' },
      { kind: 'number', key: 'lenHop', symbol: 'L_hop', label: 'Chain hop length', units: U_L, unitKey: 'lenHopUnit', unitFamily: 'none', min: 0, max: 100, visible: (s) => s.nDev > 1, help: 'Trace from one device’s data output to the next device’s input.' },
      { kind: 'number', key: 'tLead', symbol: 't_lead', label: 'CS lead time', units: U_TL, unitKey: 'tLeadUnit', min: 0, max: 1, help: 'From CS active to the first SCLK edge.' },
      { kind: 'number', key: 'tLag', symbol: 't_lag', label: 'CS lag time', units: U_TL, unitKey: 'tLagUnit', min: 0, max: 1, help: 'From the last SCLK edge to CS inactive.' },
      { kind: 'number', key: 'tIdle', symbol: 't_CSH', label: 'CS idle time', units: U_TL, unitKey: 'tIdleUnit', min: 0, max: 1, help: 'CS inactive between frames (at least the slave’s minimum deselect time).' },
      { kind: 'number', key: 'fFrame', symbol: 'f_frame', label: 'Frame rate target', units: { kHz: 1e3, Hz: 1, MHz: 1e6 }, unitKey: 'fFrameUnit', min: 1e-3, max: 1e9, optional: true, zeroHint: 'none', help: 'Optional: required frames per second. Gives the longest daisy chain that still fits.' },
    ],
  },
];

const fT = (x: number, d = 3) => (x === 0 ? '0 ns' : si(x, 's', d));
const fF = (x: number, d = 4) => si(x, 'Hz', d);
const fL = (x: number) => si(x, 'm', 3);
const LN2 = Math.LN2;

function finite(name: string, v: unknown): number {
  if (typeof v !== 'number' || !Number.isFinite(v)) throw new InputError(`${name} is not a number.`, [`${name} needs a finite number.`]);
  return v;
}

export function compute(st: SpiState): CalcReport {
  try {
    return run(st);
  } catch (e) {
    return { ...errorReport(ID, e), solveFor: st.solveFor };
  }
}

function inputs(s: SpiState): SpiIn {
  return {
    mode: s.mode,
    sampling: s.sampling,
    T: 1 / s.f,
    d: s.duty / 100,
    tCk: s.tCk,
    tSuM: s.tSuM,
    tHM: s.tHM,
    tMoV: s.tMoV,
    tMoH: s.tMoH,
    tV: s.tV,
    tOH: s.tOH,
    tSuS: s.tSuS,
    tHS: s.tHS,
    tLine: s.len * s.tpd,
    tIso: s.tIso,
    tRc: LN2 * s.rOut * s.cLoad,
    tHop: s.lenHop * s.tpd,
  };
}

function run(st: SpiState): CalcReport {
  const s: SpiState = { ...st };
  if (![0, 1, 2, 3].includes(s.mode)) throw new InputError(`Unknown SPI mode "${String(s.mode)}".`, ['Choose mode 0, 1, 2 or 3.']);
  if (s.sampling !== 'half' && s.sampling !== 'full') throw new InputError(`Unknown sampling choice "${String(s.sampling)}".`, ['Choose the opposite edge or one full cycle later.']);
  for (const [k, name] of [
    ['f', 'SCLK frequency'],
    ['duty', 'SCLK high time'],
    ['tCk', 'SCLK output delay'],
    ['tSuM', 'MISO setup time'],
    ['tHM', 'MISO hold time'],
    ['tMoV', 'MOSI valid delay'],
    ['tMoH', 'MOSI hold'],
    ['tV', 'Output valid'],
    ['tOH', 'Output hold'],
    ['tSuS', 'Input setup'],
    ['tHS', 'Input hold'],
    ['len', 'Trace length'],
    ['tpd', 'Trace delay'],
    ['tIso', 'Isolator delay'],
    ['rOut', 'Driver resistance'],
    ['cLoad', 'Extra load capacitance'],
    ['bits', 'Bits per device'],
    ['nDev', 'Devices in chain'],
    ['lenHop', 'Chain hop length'],
    ['tLead', 'CS lead time'],
    ['tLag', 'CS lag time'],
    ['tIdle', 'CS idle time'],
  ] as [keyof SpiState, string][])
    finite(name, s[k]);
  if (!(s.f > 0) || !(s.tpd > 0) || !(s.duty > 0 && s.duty < 100)) throw new InputError('SCLK frequency and trace delay must be more than 0, and the high time between 0 and 100 %.', ['Enter a positive clock frequency, a trace delay of about 6.5 ps/mm and a duty cycle near 50 %.']);
  if (s.tV < s.tOH)
    throw new InputError(`Output valid (${fT(s.tV)}) cannot be shorter than output hold (${fT(s.tOH)}).`, [
      'After a launching edge the slave’s old bit stays valid for at least the output hold time, and the new bit is valid at the latest after the output valid time. The new bit cannot be valid before the old one has gone.',
      'To fix it, check the two values in the data sheet: output hold is a minimum, output valid a maximum.',
    ]);
  if (s.tMoV < s.tMoH)
    throw new InputError(`MOSI valid delay (${fT(s.tMoV)}) cannot be shorter than MOSI hold (${fT(s.tMoH)}).`, ['The master’s MOSI hold is the earliest its output can change after the launching edge, and the valid delay the latest. The latest cannot come before the earliest.', 'To fix it, check the two values in the master’s data sheet.']);
  const chain = s.nDev > 1;
  const fSlv = s.fSlv != null && s.fSlv > 0 ? s.fSlv : null;

  let limitKey = '';
  let limits = periodLimits(inputs(s), chain, fSlv);
  if (s.solveFor === 'f') {
    const worst = limits.reduce((a, b) => (b.tMin > a.tMin ? b : a));
    if (worst.tMin === Infinity) {
      const which = limits.find((x) => x.tMin === Infinity)!;
      return failReport(ID, `No SCLK frequency meets the ${which.label} with full-cycle sampling.`, [
        'With delayed capture the master samples a whole period after the slave launched the bit. Then the next bit is launched at the same moment, and the old bit is held at the master only for the minimum loop delay: the SCLK and MISO trace delays plus the slave’s output hold. That time does not depend on the clock rate.',
        { eq: 'hold margin = t_CK + 2·(t_line + t_iso + t_RC) + t_OH − t_h,M' },
        'To fix it, sample on the opposite edge, or use a master with a shorter hold time; longer traces also add hold.',
      ], { solveFor: s.solveFor });
    }
    if (!(worst.tMin > 0)) return failReport(ID, 'These delays put no upper limit on SCLK.', ['Every setup and hold check passes at any clock rate, which only happens with zero or negative delays. Check that the data-sheet times are entered.'], { solveFor: s.solveFor });
    if (1 / worst.tMin < 1e3)
      return failReport(ID, `The timing allows only ${fF(1 / worst.tMin)}, below the 1 kHz this page accepts.`, [`The ${worst.label} needs an SCLK period of at least ${fT(worst.tMin)}; with ${fL(s.len)} of trace the read loop alone takes ${fT(2 * s.len * s.tpd)}.`, 'Check the trace length and the delays for a unit slip.'], { solveFor: s.solveFor });
    if (1 / worst.tMin > 2e9) return failReport(ID, `The timing allows more than 2 GHz (${fF(1 / worst.tMin)}).`, ['That is beyond any SPI device; the delays entered are probably far too small. Check the units of the data-sheet times.'], { solveFor: s.solveFor });
    s.f = 1 / worst.tMin;
    limitKey = worst.key;
  } else if (s.solveFor === 'len') {
    const lMax = maxLine(inputs(s), s.tpd);
    if (lMax < 0) {
      const fZero = 1 / periodLimits({ ...inputs(s), tLine: 0 }, false, null).find((x) => x.key === 'misoSetup')!.tMin;
      return failReport(ID, `Even with no trace at all, SCLK (${fF(s.f)}) is too fast for the read loop.`, [
        'The slave launches each MISO bit on one SCLK edge and the master samples it on the next opposite edge (or a full period later with delayed capture). In between, SCLK must reach the slave and the bit must come back, so the slave’s output delay, the master’s setup time and any isolator or RC delays already fill the time before any trace is added.',
        { eq: 't_s ≥ t_CK + 2·(t_line + t_iso + t_RC) + t_V + t_su,M' },
        `To fix it, lower SCLK below ${fF(fZero)}, use delayed capture, or faster parts.`,
      ], { solveFor: s.solveFor });
    }
    if (lMax > 1e5) return failReport(ID, `At ${fF(s.f)} the read loop allows more than 100 km of trace.`, ['The clock is so slow that trace delay sets no practical limit; ringing, crosstalk and drive strength limit long SPI runs first.'], { solveFor: s.solveFor });
    s.len = lMax;
  } else if (s.solveFor !== 'margin') {
    throw new InputError(`Unknown solve-for choice "${String(s.solveFor)}".`, ['Click ◎ beside the SCLK frequency or the trace length, or the margin results, to choose what to solve for.']);
  }
  const p = inputs(s);
  limits = periodLimits(p, chain, fSlv);
  const m = margins(p);
  const T = p.T;
  const fMax = 1 / Math.max(...limits.map((x) => x.tMin));
  const lim = limits.reduce((a, b) => (b.tMin > a.tMin ? b : a));
  const tRc = p.tRc;
  const bitsTot = s.bits * s.nDev;
  const tCs = csActive(s.mode, p.d, T, bitsTot, s.tLead, s.tLag);
  const tFrame = tCs + s.tIdle;
  const thr = bitsTot / tFrame;
  const lp = leadingPhase(s.mode, p.d);
  const nMax = s.fFrame != null && s.fFrame > 0 ? Math.floor((1 / s.fFrame - s.tLead - s.tLag - s.tIdle - lp * T + T) / (s.bits * T) + 1e-9) : null;
  const cpha0 = s.mode === 0 || s.mode === 2;
  const firstBit = s.tCsv != null && cpha0 ? s.tLead - (s.tCk + s.tCsv + 2 * (p.tLine + p.tIso + tRc) + s.tSuM) : null;
  const edge = 2.2 * s.rOut * s.cLoad;
  const minPhase = Math.min(p.d, 1 - p.d) * T;

  const checks = [m.misoSetup, m.misoHold, m.mosiSetup, m.mosiHold, ...(chain ? [m.chainSetup, m.chainHold] : [])];
  const fOk = fSlv == null || s.f <= fSlv * (1 + 1e-9);
  const pass = checks.every((x) => x >= -1e-15) && fOk && (firstBit == null || firstBit >= -1e-15) && (nMax == null || nMax >= s.nDev);
  const report: CalcReport = { ...emptyReport(ID), solveFor: s.solveFor };
  const { warnings, notes } = report;
  report.status = pass ? { text: 'TIMING OK', tone: 'pass' } : { text: 'TIMING FAILS', tone: 'fail' };
  const mt = (x: number) => (x >= -1e-15 ? '' : 'fail');
  const item = (key: string, label: string, value: number | string | null, unit: string, display: string, extra: Partial<ResultItem> = {}): ResultItem => ({ key, label, value, unit, display, ...extra });
  const R: ResultItem[] = [];
  if (s.solveFor === 'f') R.push(item('f', 'Maximum SCLK', s.f, 'Hz', fF(s.f), { symbol: 'f_SCLK,max', solved: true, primary: true, note: `limited by ${lim.label}` }));
  if (s.solveFor === 'len') R.push(item('len', 'Maximum trace length', s.len, 'm', fL(s.len), { symbol: 'L_max', solved: true, primary: true, note: `MISO setup margin 0 at ${fF(s.f)}` }));
  R.push(
    item('misoSetup', 'MISO setup margin', m.misoSetup, 's', fT(m.misoSetup), { symbol: 'M_su', primary: true, solved: true, tone: mt(m.misoSetup), note: `${fT(m.ts)} available − loop ${fT(m.loopMax)} − setup ${fT(s.tSuM)}` }),
    item('misoHold', 'MISO hold margin', m.misoHold, 's', fT(m.misoHold), { symbol: 'M_h', primary: true, tone: mt(m.misoHold) }),
    item('mosiSetup', 'MOSI setup margin', m.mosiSetup, 's', fT(m.mosiSetup), { symbol: 'M_su,MOSI', primary: s.solveFor === 'margin', tone: mt(m.mosiSetup) }),
  );
  if (s.solveFor !== 'f') R.push(item('fMax', 'Maximum SCLK', fMax, 'Hz', Number.isFinite(fMax) ? fF(fMax) : 'none', { symbol: 'f_max', primary: true, tone: s.f <= fMax * (1 + 1e-9) ? '' : 'fail', note: Number.isFinite(fMax) ? `limited by ${lim.label}` : lim.label }));
  R.push(
    item('throughput', 'Throughput', thr, 'bit/s', si(thr, 'bit/s', 4), { primary: s.solveFor !== 'margin', note: `${bitsTot} bits per ${fT(tFrame)} frame` }),
    item('period', 'SCLK period', T, 's', fT(T), { group: 'Clock', symbol: 'T' }),
    item('tSample', 'Launch to sample (MISO)', m.ts, 's', fT(m.ts), { group: 'Clock', note: s.sampling === 'half' ? `${(m.ks * 100).toFixed(0)} % of T: the ${s.mode === 0 || s.mode === 3 ? 'low' : 'high'} phase` : 'one full period' }),
    item('minPhase', 'Shorter SCLK phase', minPhase, 's', fT(minPhase), { group: 'Clock' }),
    item('loopMax', 'Read loop delay (max)', m.loopMax, 's', fT(m.loopMax), { group: 'MISO read path', symbol: 't_loop', note: `t_CK ${fT(s.tCk)} + 2 × (trace ${fT(p.tLine)} + isolator ${fT(p.tIso)} + RC ${fT(tRc)}) + t_V ${fT(s.tV)}` }),
    item('loopMin', 'Read loop delay (min)', m.loopMin, 's', fT(m.loopMin), { group: 'MISO read path', note: 'with the slave’s output hold' }),
    item('tLine', 'Trace delay, one way', p.tLine, 's', fT(p.tLine), { group: 'MISO read path', note: `${fL(s.len)} × ${si(s.tpd * 1e-3, 's', 3)}/mm` }),
    item('tRc', 'RC delay per line', tRc, 's', fT(tRc), { group: 'MISO read path', note: 'ln2 · R_o · C_L' }),
    item('mosiHold', 'MOSI hold margin', m.mosiHold, 's', fT(m.mosiHold), { group: 'MOSI write path', tone: mt(m.mosiHold) }),
    item('mosiSetup2', 'MOSI setup margin', m.mosiSetup, 's', fT(m.mosiSetup), { group: 'MOSI write path', tone: mt(m.mosiSetup), note: `${fT(m.ks * T)} − ${fT(s.tMoV)} − ${fT(s.tSuS)}` }),
  );
  if (chain)
    R.push(
      item('chainSetup', 'Hop setup margin', m.chainSetup, 's', fT(m.chainSetup), { group: 'Daisy chain', tone: mt(m.chainSetup), note: `t_V + hop ${fT(p.tHop)} + RC + t_su,S` }),
      item('chainHold', 'Hop hold margin', m.chainHold, 's', fT(m.chainHold), { group: 'Daisy chain', tone: mt(m.chainHold) }),
    );
  R.push(
    item('bitsTot', 'Bits per frame', bitsTot, '', String(bitsTot), { group: 'Frame', note: chain ? `${s.nDev} devices × ${s.bits}` : '' }),
    item('tCs', 'CS active time', tCs, 's', fT(tCs), { group: 'Frame', note: 'lead + (bits − 1)·T + first phase + lag' }),
    item('tFrame', 'Frame period', tFrame, 's', fT(tFrame), { group: 'Frame' }),
    item('fFrameMax', 'Frame rate', 1 / tFrame, 'Hz', fF(1 / tFrame), { group: 'Frame' }),
    item('eff', 'Bus efficiency', (bitsTot * T) / tFrame, '', `${((100 * bitsTot * T) / tFrame).toFixed(1)} %`, { group: 'Frame', note: 'clocked time / frame period' }),
  );
  for (const l of limits) R.push(item(`fLim_${l.key}`, l.label, l.tMin > 0 && Number.isFinite(l.tMin) ? 1 / l.tMin : null, 'Hz', l.tMin === Infinity ? 'never met' : l.tMin > 0 ? fF(1 / l.tMin) : 'no limit', { group: 'Max SCLK by check', tone: l.tMin === Infinity ? 'fail' : l.key === lim.key ? 'warn' : '' }));
  if (nMax != null) R.push(item('nMax', 'Longest chain for the target', nMax, '', nMax >= 1 ? `${nMax} devices` : 'none', { group: 'Frame', tone: nMax >= s.nDev ? '' : 'fail', note: `at ${fF(s.fFrame!)} frames` }));
  if (firstBit != null) R.push(item('firstBit', 'First-bit margin (CPHA 0)', firstBit, 's', fT(firstBit), { group: 'Frame', tone: mt(firstBit), note: 'CS lead − (t_CK + t_CSV + 2·(trace + isolator + RC) + setup)' }));
  R.push(item('tEdge', 'Edge time 10–90 %', edge, 's', fT(edge), { group: 'Clock', note: `2.2·R_o·C_L · ${minPhase > 0 ? ((100 * edge) / minPhase).toFixed(0) : '0'} % of the shorter phase` }));
  report.results = R;

  if (m.misoSetup < 0) warnings.push(`MISO arrives ${fT(-m.misoSetup)} too late for the master’s setup time: the read loop (${fT(m.loopMax)}) plus setup does not fit in ${fT(m.ts)}. Lower SCLK below ${fF(fMax)}, shorten the traces, or use delayed capture if the master has it.`);
  if (m.misoHold < 0) warnings.push(`MISO changes ${fT(-m.misoHold)} before the master’s hold time ends${s.sampling === 'full' ? ': with delayed capture the next bit arrives only the minimum loop delay after the sampling edge' : ''}. ${s.sampling === 'full' ? 'Sample on the opposite edge, or add trace length or delay in MISO.' : 'Check the slave’s output hold time.'}`);
  if (m.mosiSetup < 0) warnings.push(`MOSI misses the slave’s setup time by ${fT(-m.mosiSetup)}: master output delay plus slave setup is longer than ${fT(m.ks * T)}. Lower SCLK.`);
  if (m.mosiHold < 0) warnings.push(`MOSI changes ${fT(-m.mosiHold)} before the slave’s hold time ends. Check the master’s MOSI hold and the slave’s input hold.`);
  if (chain && m.chainSetup < 0) warnings.push(`In the daisy chain, a device’s output reaches the next device ${fT(-m.chainSetup)} too late for its setup time. Lower SCLK or shorten the hops.`);
  if (chain && m.chainHold < 0) warnings.push(`In the daisy chain, the next device’s hold time is not met by ${fT(-m.chainHold)}. Check the output hold and input hold times.`);
  if (!fOk) warnings.push(`SCLK (${fF(s.f)}) is above the slave’s maximum of ${fF(fSlv!)}. Lower the clock.`);
  if (firstBit != null && firstBit < 0) warnings.push(`In mode ${s.mode} the first MISO bit is sampled on the first SCLK edge, ${fT(s.tLead)} after CS: it arrives ${fT(-firstBit)} too late. Lengthen the CS lead time.`);
  if (nMax != null && nMax < s.nDev) warnings.push(`At ${fF(s.f)} only ${Math.max(0, nMax)} devices fit in a frame at ${fF(s.fFrame!)}: the ${s.nDev}-device chain needs ${fT(tFrame)} per frame. Raise SCLK, shorten the CS times, or split the chain.`);
  if (edge > minPhase) warnings.push(`The RC edge time (${fT(edge)}) is longer than the shorter SCLK phase (${fT(minPhase)}): the clock no longer reaches full logic levels. Reduce the load, use a stronger driver or lower SCLK.`);
  notes.push(
    'Trace, isolator and RC delays on SCLK and MOSI cancel for the write path, because both travel the same way; MOSI and SCLK are assumed routed together.',
    'Delays are the data-sheet values at the pins; jitter, duty-cycle distortion and ringing are not included, so keep some positive margin.',
  );
  if (s.sampling === 'full') notes.push('Delayed capture: the master samples MISO a full period after the slave launched it; only the read path changes.');
  report.summary = `${MODE_LABEL[s.mode]} · ${fF(s.f)} · ${s.sampling === 'half' ? 'standard sampling' : 'delayed capture'} · loop ${fT(m.loopMax)} · MISO setup ${fT(m.misoSetup)}, hold ${fT(m.misoHold)} · max ${Number.isFinite(fMax) ? fF(fMax) : '—'}`;
  report.details = { ...m, T, fMax, limit: lim.key, limitKey, tLine: p.tLine, tRc, tCs, tFrame, mode: s.mode, d: p.d, firstBit };
  report.graphs = graphs(s, p, fMax, chain, fSlv);
  return report;
}

function graphs(s: SpiState, p: SpiIn, fMax: number, chain: boolean, fSlv: number | null): GraphSpec[] {
  const fTop = Math.max(Number.isFinite(fMax) ? fMax : s.f, s.f) * 1.5;
  const fLo = Math.max(0.3 * Math.min(Number.isFinite(fMax) ? fMax : s.f, s.f), fTop / 200);
  const fs = Array.from({ length: 151 }, (_, k) => fLo + ((fTop - fLo) * k) / 150);
  const at = (f: number) => margins({ ...p, T: 1 / f });
  const ns = (x: number) => x * 1e9;
  const keys: [keyof ReturnType<typeof margins>, string, string][] = [
    ['misoSetup', 'MISO setup', '#1f4e5f'],
    ['misoHold', 'MISO hold', '#4f8a8b'],
    ['mosiSetup', 'MOSI setup', '#c47b17'],
    ['mosiHold', 'MOSI hold', '#9a8f7a'],
    ...(chain ? ([['chainSetup', 'Chain setup', '#6b5b95'], ['chainHold', 'Chain hold', '#2f7d4f']] as [keyof ReturnType<typeof margins>, string, string][]) : []),
  ];
  const g1: GraphSpec = {
    id: 'margins',
    title: 'Margins vs SCLK',
    subtitle: `${MODE_LABEL[s.mode]} · ${s.sampling === 'half' ? 'standard sampling' : 'delayed capture'} · each check passes above 0`,
    x: { label: 'SCLK frequency', unit: 'Hz' },
    y: [{ id: 'm', label: 'Margin', unit: 'ns' }],
    series: keys.map(([k, label, color], i) => ({ label, x: fs, y: fs.map((f) => Math.max(ns(at(f)[k]), -50)), axis: 'm', color, width: i === 0 ? 2.2 : 1.4 })),
    hlines: [{ value: 0, label: 'limit', axis: 'm', color: '#8b1e1e', dash: [6, 4] }],
    vlines: [{ value: s.f, label: `${si(s.f, 'Hz', 3)}`, color: '#9a8f7a' }, ...(fSlv && fSlv < fTop ? [{ value: fSlv, label: 'slave max', color: '#8b1e1e', dash: [3, 3] }] : [])],
    markers: [{ x: s.f, y: ns(at(s.f).misoSetup), axis: 'm', label: `${si(at(s.f).misoSetup, 's', 3)}` }],
  };
  const lTop = Math.max(2 * s.len, 0.3);
  const ls = Array.from({ length: 101 }, (_, k) => (lTop * k) / 100);
  const fAt = (L: number, sampling: Sampling) => {
    const lim = periodLimits({ ...p, sampling, tLine: L * s.tpd }, chain, fSlv);
    return 1 / Math.max(...lim.map((x) => x.tMin));
  };
  const half = ls.map((L) => fAt(L, 'half'));
  const full = ls.map((L) => fAt(L, 'full'));
  const series = [{ label: 'Opposite-edge sampling', x: ls, y: half, axis: 'f', width: s.sampling === 'half' ? 2.2 : 1.4 }];
  if (full.every((y) => Number.isFinite(y) && y > 0)) series.push({ label: 'Delayed capture', x: ls, y: full, axis: 'f', width: s.sampling === 'full' ? 2.2 : 1.4, color: '#c47b17' } as any);
  const g2: GraphSpec = {
    id: 'fmax-len',
    title: 'Max SCLK vs trace length',
    subtitle: `${si(s.tpd * 1e-3, 's', 3)}/mm · all setup and hold checks${fSlv ? ' and the slave maximum' : ''}`,
    x: { label: 'Trace length (one way)', unit: 'm' },
    y: [{ id: 'f', label: 'Maximum SCLK', unit: 'Hz', includeZero: true }],
    series: series.filter((x) => x.y.every((y) => Number.isFinite(y) && y > 0)),
    markers: Number.isFinite(fAt(s.len, s.sampling)) ? [{ x: s.len, y: fAt(s.len, s.sampling), axis: 'f', label: si(fAt(s.len, s.sampling), 'Hz', 3) }] : [],
    hlines: [{ value: s.f, label: `SCLK ${si(s.f, 'Hz', 3)}`, axis: 'f', color: '#9a8f7a', dash: [3, 3] }],
  };
  return g2.series!.length ? [g1, g2] : [g1];
}

export const def: CalcDef<SpiState> = {
  id: ID,
  version: '0.1.1',
  method:
    'Edge timing of the SPI loop: MISO setup = t_s − (t_CK + 2·(trace + isolator + RC) + t_V) − t_su,M with t_s the launch-to-sample phase of the mode (TI SBAS707B, NXP AN4375), MOSI and hold checks from the same edges, CPOL/CPHA edges per the Microchip ATmega8A Table 23-2; every check is linear in the period, so f_max and the trace length are solved exactly.',
  fields,
  defaults,
  // Harness: f and the trace length are maxima, not inverses of the analysis, so round-trip flags from analysed states are
  // expected; ◎ on the trace length when the read loop already fails at zero length reports that (legitimate ◎ error).
  solve: {
    default: 'f',
    analysis: 'margin',
    options: [
      { key: 'f', label: 'Maximum SCLK for these parts and board' },
      { key: 'len', label: 'Longest trace at this SCLK' },
      { key: 'margin', label: 'Setup and hold margins at this SCLK' },
    ],
  },
  compute,
  examples: [
    { id: 'an4375-board', label: 'P1022 eSPI + AT25DF641 flash on 100 mm, standard sampling', state: defaults() },
    { id: 'an4375', label: 'NXP AN4375 parts, delayed capture: 53 MHz here (write path, half period); AN4375’s 100 MHz is the read path', state: { ...defaults(), sampling: 'full', len: 0, fSlv: 100e6 } },
    { id: 'isolated', label: 'Isolated ADC link: 2 × 25 ns isolator, 20 MHz, mode 1 (fails)', state: { ...defaults(), solveFor: 'margin', mode: 1, f: 20e6, tIso: 25e-9, len: 0.05, tV: 12e-9, tOH: 2e-9, tSuM: 5e-9 } },
    { id: 'chain', label: 'Daisy chain of 8 × 16-bit devices at 10 MHz, 1 kHz frame target', state: { ...defaults(), solveFor: 'margin', f: 10e6, nDev: 8, bits: 16, lenHop: 0.03, fFrame: 1e3, tLead: 100e-9, tLag: 100e-9, tIdle: 500e-9 } },
    { id: 'len', label: 'Longest trace at 25 MHz, mode 3', state: { ...defaults(), solveFor: 'len', mode: 3, f: 25e6 } },
  ],
};
