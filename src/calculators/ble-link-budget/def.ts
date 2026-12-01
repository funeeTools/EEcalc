/** Bluetooth LE link budget: PHY + receiver → sensitivity; budget → fade margin, range per PHY, Tx power; packet air time. DOM-free. */

import { type CalcDef, type CalcReport, type GraphSpec, type ResultItem, type TableSpec, InputError, errorReport, failReport } from '@/core/calc/types';
import type { FieldSpec } from '@/core/form/form';
import { brent } from '@/core/calc/solve';
import { si } from '@/core/units';
import { C0, dbmToW } from '@/calculators/free-space-path-loss/model';
import type { PathParams } from '@/calculators/rf-link-budget/model';
import { type Budget, PAYLOAD_MAX, PHYS, PHY_NAME, PMAX, PT_SPEC, type Phy, RATE, type Radio, SENS, T_IFS, airtime, budget, powerClass, pduBytes, throughputCeiling } from './model';

const U_DIST: Record<string, number> = { km: 1e3, m: 1 };
// MHz and GHz only: 2.4 GHz in Hz or kHz cannot be shown readably (harness 'unreadable' flag)
const U_F: Record<string, number> = { MHz: 1e6, GHz: 1e9 };

export type Solve = 'margin' | 'd' | 'pt';
export type PathModel = 'fs' | 'res' | 'office' | 'logd';

export interface BleState {
  solveFor: Solve;
  phy: Phy;
  radio: Radio;
  /** Custom receiver sensitivity for the chosen PHY (dBm) */
  sens: number;
  payload: number;
  mic: boolean;
  pt: number;
  gt: number;
  f: number;
  fUnit: string;
  d: number;
  dUnit: string;
  model: PathModel;
  n: number;
  d0: number;
  d0Unit: string;
  lb: number;
  lx: number;
  gr: number;
  /** Fade margin: the result in analysis, the target when solving for the range or the Tx power */
  margin: number;
}

export const defaults = (): BleState => ({
  solveFor: 'margin',
  phy: '1m',
  radio: 'nrf52840',
  sens: -95,
  payload: 27,
  mic: false,
  pt: 0,
  gt: 0,
  f: 2.44e9,
  fUnit: 'GHz',
  d: 20,
  dUnit: 'm',
  model: 'office',
  n: 3,
  d0: 1,
  d0Unit: 'm',
  lb: 0,
  lx: 0,
  gr: 0,
  margin: 16.77,
});

const ID = 'iot/ble-link-budget';
const LIM_D: [number, number] = [1, 1e7];

/** ITU-R P.1238-9 Table 2, distance power loss coefficient N at 2.4 GHz (n = N/10), reference distance 1 m. */
const P1238: Record<'res' | 'office', number> = { res: 2.8, office: 3.0 };

/** ◎ on a solvable input: the analysed margin becomes the target, rounded down to 0.01 dB. */
const solveWithTarget = (key: Solve) => ({
  onSolve: (_scope: Record<string, any>, root: Record<string, any>) => {
    if (root.solveFor === 'margin' && Number.isFinite(root.margin)) root.margin = Math.floor(root.margin * 100 + 1e-9) / 100;
    root.solveFor = key;
  },
});

const RADIO_LABEL: Record<Radio, string> = {
  spec: 'Core Spec minimum (−70 / −70 / −75 / −82 dBm)',
  nrf52840: 'Nordic nRF52840 (−96 / −92 / −99 / −103 dBm)',
  cc2652r: 'TI CC2652R (−97 / −91 / −100 / −105 dBm)',
  custom: 'Custom sensitivity',
};

const fields: FieldSpec[] = [
  {
    kind: 'section',
    title: 'Radio',
    fields: [
      { kind: 'select', key: 'phy', label: 'PHY', options: PHYS.map((p) => ({ value: p, label: `${PHY_NAME[p]} (${si(RATE[p], 'b/s', 3)})` })), help: 'LE 1M is the mandatory PHY; LE 2M halves the air time; LE Coded repeats each bit 2 or 8 times (S = 2, S = 8) at 500 or 125 kb/s: real chips gain about 3 dB (S=2) and 7–8 dB (S=8) of sensitivity ("long range").' },
      { kind: 'select', key: 'radio', label: 'Receiver', structural: true, options: (Object.keys(RADIO_LABEL) as Radio[]).map((value) => ({ value, label: RADIO_LABEL[value] })), help: 'Sensitivity for 1M / 2M / S=2 / S=8. The Core Specification minimum is what every qualified receiver must reach; real chips are 21–27 dB better (typical data-sheet values, conducted).' },
      { kind: 'number', key: 'sens', symbol: 'P_min', label: 'Sensitivity', suffix: 'dBm', min: -130, max: -40, visible: (s) => s.radio === 'custom', help: 'Receiver sensitivity on the chosen PHY, from the data sheet (typical, at 0.1 % BER).', limitNote: 'Bluetooth LE receivers lie between about −110 dBm and the −70 dBm the specification requires; the page accepts −130 to −40 dBm.' },
      { kind: 'number', key: 'payload', symbol: 'N_pl', label: 'Payload', suffix: 'bytes', integer: true, min: 0, max: PAYLOAD_MAX, help: 'Link-layer payload of a data packet. 27 bytes without data length extension (20 bytes of ATT data), up to 251 with it. The 2-byte header and 3-byte CRC are added.', limitNote: 'A data-channel payload is 0 to 251 bytes (Core 5.4 Vol 6 Part B §2.4).' },
      { kind: 'toggle', key: 'mic', label: 'Encrypted (MIC)', on: 'Yes', off: 'No', help: 'An encrypted link adds a 4-byte message integrity check to every packet with a payload.' },
    ],
  },
  {
    kind: 'section',
    title: 'Transmitter',
    fields: [
      { ...solveWithTarget('pt'), kind: 'number', key: 'pt', symbol: 'P_t', label: 'Transmit power', suffix: 'dBm', solvable: true, min: -40, max: 30, help: 'Conducted power at the antenna port. At its maximum setting a transmitter must give −20 to +20 dBm (lower settings are allowed); nRF52840 reaches +8 dBm, CC2652R +5 dBm. Solved, it is the power that keeps the fade margin at this distance.', limitNote: 'The Core Specification allows at most +20 dBm (100 mW); the page accepts −40 to +30 dBm.' },
      { kind: 'number', key: 'gt', symbol: 'G_t', label: 'Tx antenna gain', suffix: 'dBi', min: -30, max: 20, help: 'Net of matching and cable losses. Use the antenna data sheet; small chip and PCB antennas are usually below 0 dBi.' },
    ],
  },
  {
    kind: 'section',
    title: 'Path',
    fields: [
      { kind: 'number', key: 'f', symbol: 'f', label: 'Frequency', units: U_F, unitKey: 'fUnit', unitFamily: 'none', min: 2.3e9, max: 2.6e9, help: 'Channel centre: 2402 to 2480 MHz in 2 MHz steps. The path loss changes by only 0.3 dB across the band.', limitNote: 'Bluetooth LE uses 2402–2480 MHz; the page accepts 2.3 to 2.6 GHz.' },
      { ...solveWithTarget('d'), kind: 'number', key: 'd', symbol: 'd', label: 'Distance', units: U_DIST, unitKey: 'dUnit', unitFamily: 'none', solvable: true, min: LIM_D[0], max: LIM_D[1], help: 'Between the two devices. Solved, it is the maximum range that keeps the fade margin.', limitNote: 'The page covers 1 m to 10 000 km; closer than a metre the path-loss laws do not hold.' },
      {
        kind: 'select', key: 'model', label: 'Path-loss model', structural: true,
        options: [
          { value: 'fs', label: 'Free space (line of sight)' },
          { value: 'res', label: 'Indoor, residential: n = 2.8 (ITU-R P.1238)' },
          { value: 'office', label: 'Indoor, office: n = 3.0 (ITU-R P.1238)' },
          { value: 'logd', label: 'Log-distance, custom exponent' },
        ],
        help: 'Free space for a clear line of sight. The indoor models are ITU-R P.1238 at 2.4 GHz on one floor: free space to 1 m, then 28 or 30 dB per decade, walls included on average.',
      },
      { kind: 'number', key: 'n', symbol: 'n', label: 'Path-loss exponent', min: 1, max: 8, visible: (s) => s.model === 'logd', help: '2 is free space; ITU-R P.1238 gives 2.8 (homes) and 3.0 (offices) at 2.4 GHz; heavily obstructed paths reach 4–6.', limitNote: 'Measured exponents lie between about 1.6 and 6; the page accepts 1 to 8.' },
      { kind: 'number', key: 'd0', symbol: 'd₀', label: 'Reference distance', units: U_DIST, unitKey: 'd0Unit', unitFamily: 'none', min: 1, max: 1e5, visible: (s) => s.model === 'logd', help: 'Free space up to here, then 10·n dB per decade. 1 m indoors.', limitNote: 'The reference distance must be at least 1 m, in the far field of the antennas.' },
      { kind: 'number', key: 'lb', symbol: 'L_body', label: 'Body / enclosure loss', suffix: 'dB', min: 0, max: 60, help: 'A hand, wrist or pocket around a phone or wearable, and the product’s housing, both ends together. Measure it for your product.', limitNote: 'A loss is 0 dB or more.' },
      { kind: 'number', key: 'lx', symbol: 'L_x', label: 'Walls / floors / other', suffix: 'dB', min: 0, max: 100, help: 'Losses the path model leaves out. ITU-R P.1238 gives 14 dB for one floor of an office and 5–10 dB for a floor of a house or apartment at 2.4 GHz.', limitNote: 'A loss is 0 dB or more.' },
    ],
  },
  {
    kind: 'section',
    title: 'Receiver',
    fields: [
      { kind: 'number', key: 'gr', symbol: 'G_r', label: 'Rx antenna gain', suffix: 'dBi', min: -30, max: 30, help: 'Net of matching and cable losses. Phones are typically a few dB below 0 dBi.' },
      { kind: 'number', key: 'margin', symbol: 'M', label: 'Fade margin', suffix: 'dB', solvable: true, min: -1e4, max: 1e4, help: 'Received power above the sensitivity. Solved, it is the margin at this distance; when you solve for the range or the power it is the margin you want to keep for fading and shadowing (10–20 dB is common; see the link-margin page).' },
    ],
  },
];

const NAME: Record<string, string> = { sens: 'Sensitivity', payload: 'Payload', pt: 'Transmit power', gt: 'Tx antenna gain', f: 'Frequency', d: 'Distance', n: 'Path-loss exponent', d0: 'Reference distance', lb: 'Body / enclosure loss', lx: 'Walls / floors / other', gr: 'Rx antenna gain', margin: 'Fade margin' };
const BUDGET = 'The power reaching the receiver is the transmit power plus both antenna gains minus the body, path and other losses. The receiver decodes the packet while that power stays above its sensitivity, which depends on the PHY: the coded PHYs repeat each bit and so work at a lower power.';
const BUDGET_EQ = { eq: 'M = P_t + G_t − L_body − L_path − L_x + G_r − P_min' };

const fmtDist = (m: number) => (m < 1e3 ? `${+m.toPrecision(4)} m` : `${+(m / 1e3).toPrecision(4)} km`);
const mn = (v: number | string) => String(v).replace(/^-/, '−');
const db = (v: number) => `${mn(v.toFixed(2))} dB`;
const dbm = (v: number) => `${mn(v.toFixed(2))} dBm`;
const fmtT = (t: number) => si(t, 's', 4);
const MODEL_NAME: Record<PathModel, string> = { fs: 'free space', res: 'P.1238 residential', office: 'P.1238 office', logd: 'log-distance' };

export function compute(st: BleState): CalcReport {
  try {
    return run(st);
  } catch (err) {
    return errorReport(ID, err);
  }
}

const pathOf = (s: BleState): PathParams =>
  s.model === 'fs' ? { model: 'fs', f: s.f, n: 2, d0: 1, ht: 1, hr: 1 } : s.model === 'logd' ? { model: 'logd', f: s.f, n: s.n, d0: s.d0, ht: 1, hr: 1 } : { model: 'logd', f: s.f, n: P1238[s.model], d0: 1, ht: 1, hr: 1 };
const budgetIn = (s: BleState) => ({ pt: s.pt, gt: s.gt, gr: s.gr, lb: s.lb, lx: s.lx });
/** Sensitivity of a PHY for the chosen receiver, or null (custom receiver, other PHY). */
const sensOf = (s: BleState, phy: Phy): number | null => (s.radio === 'custom' ? (phy === s.phy ? s.sens : null) : SENS[s.radio][phy]);

/** Distance (m) at which the margin on this sensitivity equals m, or null when outside 1 m … 10 000 km. */
function rangeFor(s: BleState, sens: number, m: number): number | null {
  const p = pathOf(s);
  const g = (lnD: number) => budget(Math.exp(lnD), sens, p, budgetIn(s)).margin - m;
  const [a, b] = [Math.log(LIM_D[0]), Math.log(LIM_D[1])];
  if (g(a) < 0 || g(b) > 0) return null;
  return Math.exp(brent(g, a, b, 1e-13));
}

function run(st: BleState): CalcReport {
  const s: BleState = { ...st };
  for (const k of Object.keys(NAME)) {
    const v = (s as any)[k];
    if (typeof v !== 'number' || !Number.isFinite(v)) throw new InputError(`${NAME[k]} is not a number.`, [`${NAME[k]} needs a finite number; the link budget cannot be added up without it.`, 'Type a plain number in the box (engineering notation such as 2.44G also works).']);
  }
  if (!PHYS.includes(s.phy)) s.phy = '1m';
  if (!['spec', 'nrf52840', 'cc2652r', 'custom'].includes(s.radio)) s.radio = 'spec';
  if (!['fs', 'res', 'office', 'logd'].includes(s.model)) s.model = 'office';
  if (!(Number.isInteger(s.payload) && s.payload >= 0 && s.payload <= PAYLOAD_MAX)) throw new InputError(`Payload must be a whole number from 0 to ${PAYLOAD_MAX} bytes.`, ['A Bluetooth LE data packet carries 0 to 251 bytes of payload after its 2-byte header (Core Specification Vol 6 Part B §2.4); longer data is split across packets.', 'Enter a whole number of bytes: 27 without data length extension, up to 251 with it.']);
  if (s.solveFor !== 'd' && !(s.d > 0)) throw new InputError('Distance must be more than 0.', [BUDGET, 'Enter the distance between the two devices.']);
  if (!(s.f > 0)) throw new InputError('Frequency must be more than 0.', [BUDGET, 'Enter the channel frequency, such as 2440 MHz.']);
  if (s.model === 'logd' && !(s.d0 > 0)) throw new InputError('Reference distance must be more than 0.', ['The log-distance model starts from the free-space loss at a close-in reference distance and adds 10·n dB per decade beyond it, so a 0 m reference has no meaning.', 'Enter one in the far field, such as 1 m indoors.']);

  const p = pathOf(s);
  const sens = sensOf(s, s.phy) as number;
  const target = s.margin;
  const warnings: string[] = [];
  const notes: string[] = [];
  const sv = s.solveFor;

  // ── solve
  if (sv === 'd') {
    const r = rangeFor(s, sens, target);
    if (r == null) {
      const mLo = budget(LIM_D[0], sens, p, budgetIn(s)).margin;
      if (mLo < target)
        return failReport(ID, `Even at 1 m the fade margin would be only ${mn(mLo.toFixed(1))} dB, below the target (${mn(+target.toFixed(2))} dB).`, [
          BUDGET,
          BUDGET_EQ,
          'Moving the devices closer cannot reach the target, and the page does not answer below 1 m: closer than that the antennas are in each other’s near field and the path-loss laws do not hold (for on-body or pocket links, measure). To fix it, raise the transmit power, use a coded PHY or better antennas, reduce the losses, or lower the target margin.',
        ], { solveFor: sv });
      return failReport(ID, `The link keeps more than the target fade margin (${mn(+target.toFixed(2))} dB) beyond 10 000 km.`, [
        BUDGET,
        BUDGET_EQ,
        'That is far outside any Bluetooth link. Check the power, gains and path-loss exponent, or raise the target margin.',
      ], { solveFor: sv });
    }
    s.d = r;
  } else if (sv === 'pt') {
    const m0 = budget(s.d, sens, p, { ...budgetIn(s), pt: 0 }).margin;
    s.pt = target - m0;
  }

  const b = budget(s.d, sens, p, budgetIn(s));
  if (sv === 'margin') s.margin = b.margin;
  const pdu = pduBytes(s.payload, s.mic);
  const tPkt = airtime(s.phy, pdu);
  const thr = throughputCeiling(s.phy, s.payload, s.mic);
  const dMax0 = rangeFor(s, sens, 0);
  const pc = powerClass(s.pt);
  const pmax = PMAX[s.radio];
  const ptFail = s.pt > PT_SPEC[1] + 1e-9 || (pmax != null && s.pt > pmax + 1e-9);

  const item = (key: string, label: string, value: number | null, unit: string, display: string, extra: Partial<ResultItem> = {}): ResultItem => ({ key, label, value, unit, display, ...extra });
  const primary: ResultItem[] = [];
  if (sv === 'd') primary.push(item('d', 'Maximum range at the fade margin', s.d, 'm', fmtDist(s.d), { symbol: 'd', primary: true, solved: true, note: `${PHY_NAME[s.phy]} · ${MODEL_NAME[s.model]} · M = ${target} dB` }));
  if (sv === 'pt') primary.push(item('pt', 'Transmit power needed', s.pt, 'dBm', `${dbm(s.pt)} (${si(dbmToW(s.pt), 'W', 3)})`, { symbol: 'P_t', primary: true, solved: true, tone: ptFail ? 'fail' : '', note: `keeps ${target} dB at ${fmtDist(s.d)}` }));
  primary.push(item('margin', 'Fade margin', b.margin, 'dB', db(b.margin), { symbol: 'M', primary: true, solved: sv === 'margin', tone: sv === 'margin' && b.margin < 0 ? 'fail' : '', note: sv === 'margin' ? `above ${dbm(sens)}` : `target ${target} dB` }));
  primary.push(item('pr', 'Received power', b.pr, 'dBm', dbm(b.pr), { symbol: 'P_r', primary: true, note: si(dbmToW(b.pr), 'W', 3) }));
  if (sv === 'margin') primary.push(item('dMax0', 'Range at 0 dB margin', dMax0, 'm', dMax0 == null ? (budget(LIM_D[0], sens, p, budgetIn(s)).margin < 0 ? '— (never closes)' : '> 10 000 km') : fmtDist(dMax0), { symbol: 'd_0dB', primary: true, note: PHY_NAME[s.phy] }));
  primary.push(item('tPkt', 'Packet air time', tPkt, 's', fmtT(tPkt), { symbol: 'T_pkt', primary: true, note: `${s.payload} B payload, ${PHY_NAME[s.phy]}` }));

  const rest: ResultItem[] = [
    item('sens', 'Receiver sensitivity', sens, 'dBm', dbm(sens), { symbol: 'P_min', group: 'Link', note: s.radio === 'custom' ? 'custom' : s.radio === 'spec' ? 'specification minimum' : RADIO_LABEL[s.radio].split(' (')[0] }),
    item('eirp', 'EIRP', b.eirp, 'dBm', `${dbm(b.eirp)} (${si(dbmToW(b.eirp), 'W', 3)})`, { symbol: 'EIRP', group: 'Link' }),
    item('pl', `Path loss (${MODEL_NAME[s.model]})`, b.pl, 'dB', db(b.pl), { symbol: 'L_path', group: 'Link' }),
    item('pc', 'Power class (if P_t is the maximum setting)', pc == null ? null : Number(pc), '', pc != null ? `Class ${pc}` : s.pt > PT_SPEC[1] ? 'none: above 100 mW' : 'none: a reduced setting below 0.01 mW', { symbol: 'class', group: 'Link', tone: s.pt > PT_SPEC[1] + 1e-9 ? 'fail' : '' }),
    item('rate', 'PHY data rate', RATE[s.phy], 'b/s', si(RATE[s.phy], 'b/s', 3), { symbol: 'R', group: 'Packet' }),
    item('pdu', 'PDU length', pdu, 'bytes', `${pdu} bytes`, { symbol: 'N_PDU', group: 'Packet', note: `header 2 + payload ${s.payload}${s.mic && s.payload > 0 ? ' + MIC 4' : ''}` }),
    item('thr', 'Throughput ceiling', thr, 'b/s', si(thr, 'b/s', 3), { symbol: 'R_max', group: 'Packet', note: 'data + T_IFS + empty ack + T_IFS, back to back' }),
  ];

  // ── warnings
  const lambda = C0 / s.f;
  if (s.pt > PT_SPEC[1] + 1e-9) warnings.push(`A transmit power of ${dbm(s.pt)} is above the +20 dBm (100 mW) the Bluetooth Core Specification allows.`);
  else if (pmax != null && s.pt > pmax + 1e-9) warnings.push(`The ${RADIO_LABEL[s.radio].split(' (')[0]} transmits at most +${pmax} dBm: ${dbm(s.pt)} needs an external power amplifier.`);
  if ((s.model === 'logd' && s.d < s.d0) || ((s.model === 'res' || s.model === 'office') && s.d < 1)) warnings.push('The distance is inside the reference distance: free space is used there.');
  if (s.d < 10 * lambda) warnings.push(`The distance is only ${(s.d / lambda).toPrecision(3)} wavelengths: the path-loss laws assume the far field. Measure instead.`);
  if (sv === 'margin' && b.margin < 0) warnings.push(`The received power is ${db(-b.margin)} below the sensitivity: the link does not close. Use a coded PHY, raise the power or shorten the path${dMax0 != null ? ` to ${fmtDist(dMax0)}` : ''}.`);
  else if (sv === 'margin' && b.margin < 10) warnings.push(`A fade margin of ${db(b.margin)} leaves little for fading, bodies and doors: aim for 10–20 dB, or solve for the range that keeps it.`);
  if (s.f < 2.4e9 || s.f > 2.4835e9) warnings.push('Bluetooth LE works in 2400–2483.5 MHz; the frequency is outside that band.');
  if (s.radio === 'spec') notes.push('The specification sensitivities are the minimum a qualified receiver must meet; real chips are 21–27 dB better. Pick a chip in the Receiver list for a realistic range.');
  if ((s.model === 'res' || s.model === 'office') && s.d > 100) notes.push('ITU-R P.1238 is an indoor model for links within one building; beyond about 100 m use free space or the RF link-budget page.');
  notes.push('Range comes from the median path loss; fading, shadowing and people moving around are covered only by the fade margin you keep.');

  const report: CalcReport = { calc: ID, ok: true, solveFor: sv, results: [...primary, ...rest], graphs: [], tables: [], warnings, notes };
  if (sv === 'margin') report.status = b.margin >= 10 ? { text: 'LINK OK', tone: 'pass' } : b.margin >= 0 ? { text: 'LOW MARGIN', tone: 'warn' } : { text: 'NO LINK', tone: 'fail' };
  report.summary = `${PHY_NAME[s.phy]} · ${dbm(s.pt)} · ${fmtDist(s.d)} ${MODEL_NAME[s.model]} · P_r ${b.pr.toFixed(1)} dBm · M ${b.margin.toFixed(1)} dB`;
  report.details = { budget: b, d: s.d, pt: s.pt, ptFail, sens, dMax0, tPkt, pdu };
  const mReq = sv === 'margin' ? 0 : target;
  report.tables = [phyTable(s, p, mReq), waterfall(s, b)];
  report.graphs = graphs(s, p, b, mReq, pdu);
  return report;
}

function phyTable(s: BleState, p: PathParams, mReq: number): TableSpec {
  const pdu = pduBytes(s.payload, s.mic);
  const rows = PHYS.map((phy) => {
    const sens = sensOf(s, phy);
    const m = sens == null ? null : budget(s.d, sens, p, budgetIn(s)).margin;
    return { phy, rate: RATE[phy], sens, margin: m, range: sens == null ? null : rangeFor(s, sens, mReq), t: airtime(phy, pdu), thr: throughputCeiling(phy, s.payload, s.mic) };
  });
  return {
    id: 'per-phy',
    title: `Every PHY at ${fmtDist(s.d)}`,
    columns: [
      { key: 'phy', label: 'PHY', align: 'left' },
      { key: 'rate', label: 'Rate', unit: 'b/s' },
      { key: 'sens', label: 'Sensitivity', unit: 'dBm' },
      { key: 'margin', label: 'Margin', unit: 'dB' },
      { key: 'range', label: `Range at ${mReq} dB`, unit: 'm' },
      { key: 't', label: 'Air time', unit: 's' },
      { key: 'thr', label: 'Ceiling', unit: 'b/s' },
    ],
    rows,
    display: rows.map((r) => ({ phy: `${PHY_NAME[r.phy]}${r.phy === s.phy ? ' ◀' : ''}`, rate: si(r.rate, 'b/s', 3), sens: r.sens == null ? '—' : mn(r.sens), margin: r.margin == null ? '—' : r.margin.toFixed(1), range: r.range == null ? '—' : fmtDist(r.range), t: fmtT(r.t), thr: si(r.thr, 'b/s', 3) })),
    rowTones: rows.map((r) => (r.margin == null ? '' : r.margin < mReq ? 'fail' : r.margin < mReq + 3 ? 'warn' : 'pass')),
    note: `Green: the margin at this distance meets ${mReq} dB with 3 dB to spare; yellow: within 3 dB; red: below it. Air time for a ${s.payload}-byte payload; ceiling = one-way throughput with packets back to back.${s.radio === 'custom' ? ' A custom sensitivity applies to the chosen PHY only.' : ''}`,
  };
}

function waterfall(s: BleState, b: Budget): TableSpec {
  const rows: { item: string; ch: number | null; lvl: number | null }[] = [];
  let lvl = s.pt;
  const step = (item: string, ch: number) => {
    lvl += ch;
    rows.push({ item, ch, lvl });
  };
  rows.push({ item: 'Transmit power P_t', ch: null, lvl });
  step('Tx antenna gain', s.gt);
  rows.push({ item: '= EIRP', ch: null, lvl: b.eirp });
  if (s.lb) step('Body / enclosure loss', -s.lb);
  step(`Path loss (${MODEL_NAME[s.model]})`, -b.pl);
  if (s.lx) step('Walls / floors / other', -s.lx);
  step('Rx antenna gain', s.gr);
  rows.push({ item: '= Received power P_r', ch: null, lvl: b.pr });
  rows.push({ item: `Sensitivity (${PHY_NAME[s.phy]})`, ch: null, lvl: b.sens });
  rows.push({ item: 'Fade margin', ch: b.margin, lvl: null });
  const sgn = (v: number) => `${v >= 0 ? '+' : '−'}${Math.abs(v).toFixed(2)}`;
  return {
    id: 'waterfall',
    title: 'Budget waterfall',
    columns: [
      { key: 'item', label: 'Item', align: 'left' },
      { key: 'ch', label: 'Change', unit: 'dB' },
      { key: 'lvl', label: 'Level', unit: 'dBm' },
    ],
    rows,
    display: rows.map((r) => ({ item: r.item, ch: r.ch == null ? '' : `${sgn(r.ch)} dB`, lvl: r.lvl == null ? '' : dbm(r.lvl) })),
    note: 'Each row adds its change to the running level; rows with no change are subtotals or reference levels.',
  };
}

const logspace = (a: number, b: number, n: number) => Array.from({ length: n }, (_, i) => a * (b / a) ** (i / (n - 1)));
const PHY_COL: Record<Phy, string> = { '1m': '#1f4e5f', '2m': '#4f8a8b', s2: '#6b5b95', s8: '#c47b17' }; // limit red is kept for the target line

function graphs(s: BleState, p: PathParams, b: Budget, mReq: number, pdu: number): GraphSpec[] {
  const phys = PHYS.filter((ph) => sensOf(s, ph) != null);
  const ranges = phys.map((ph) => rangeFor(s, sensOf(s, ph) as number, mReq) ?? s.d);
  const lo = Math.max(LIM_D[0], Math.min(s.d, ...ranges) / 4);
  const hi = Math.min(LIM_D[1], Math.max(s.d, ...ranges) * 3);
  const xs = [...logspace(lo, hi, 181), s.d].sort((a, c) => a - c);
  const pls = Array.from({ length: PAYLOAD_MAX + 1 }, (_, i) => i);
  const style = (ph: Phy) => ({ width: ph === s.phy ? 2.6 : 1.2, color: PHY_COL[ph], dash: ph === s.phy ? undefined : [5, 3] });
  return [
    {
      id: 'margin-vs-d',
      title: 'Fade margin vs distance, per PHY',
      subtitle: `${MODEL_NAME[s.model]}${s.model === 'logd' ? ` n = ${s.n}` : ''} · ${si(s.f, 'Hz', 4)} · P_t ${s.pt.toFixed(1)} dBm`,
      x: { label: 'Distance', unit: 'm', log: true },
      y: [{ id: 'm', label: 'Fade margin', unit: 'dB' }],
      series: phys.map((ph) => ({ label: PHY_NAME[ph], x: xs, y: xs.map((d) => budget(d, sensOf(s, ph) as number, p, budgetIn(s)).margin), ...style(ph) })),
      hlines: [{ value: mReq, label: mReq === 0 ? 'sensitivity (0 dB)' : `target ${mReq} dB`, color: '#8b1e1e', dash: [5, 4] }],
      vlines: [{ value: s.d, label: `d = ${fmtDist(s.d)}`, color: '#9a8f7a' }],
      markers: [{ x: s.d, y: b.margin, label: `${PHY_NAME[s.phy]}: ${b.margin.toFixed(1)} dB` }],
    },
    {
      id: 'airtime-vs-payload',
      title: 'Packet air time vs payload, per PHY',
      subtitle: `header 2 B + CRC 3 B${s.mic ? ' + MIC 4 B' : ''} · T_IFS ${si(T_IFS, 's', 3)}`,
      x: { label: 'Payload', unit: 'bytes', integer: true },
      y: [{ id: 't', label: 'Air time', unit: 's', log: true }],
      series: PHYS.map((ph) => ({ label: PHY_NAME[ph], x: pls, y: pls.map((n) => airtime(ph, pduBytes(n, s.mic))), ...style(ph) })),
      vlines: [{ value: s.payload, label: `${s.payload} B`, color: '#9a8f7a' }],
      markers: [{ x: s.payload, y: airtime(s.phy, pdu), label: fmtT(airtime(s.phy, pdu)) }],
    },
  ];
}

export const def: CalcDef<BleState> = {
  id: ID,
  version: '0.1.1',
  method:
    'Bluetooth Core Specification v5.4 Vol 6: receiver sensitivity minimums Part A §4.1 Table 4.2 (−70 dBm uncoded, −75 dBm Coded S=2, −82 dBm Coded S=8), power classes Part A §3 Table 3.1 (−20…+20 dBm); packet air time from Part B §2.1 (preamble 1/2 octets, access address 4, PDU, CRC 3 at 1 or 2 Mb/s) and §2.2 Table 2.1 (Coded: 80 µs preamble, 296 µs FEC block 1 at S=8, (8·PDU + 27)·S µs FEC block 2), T_IFS 150 µs (§4.1.1); typical sensitivities from the nRF52840 Product Brief v2.0 and the CC2652R data sheet SWRS207J §8.10; free-space (ITU-R P.525) or log-distance path loss with ITU-R P.1238-9 indoor exponents. Range by Brent’s method on log d; Tx power directly (the margin is linear in it).',
  fields,
  defaults,
  solve: {
    default: 'margin',
    analysis: 'margin',
    options: [
      { key: 'margin', label: 'Fade margin of the entered link' },
      { key: 'd', label: 'Maximum range for a fade margin' },
      { key: 'pt', label: 'Transmit power for a range' },
    ],
  },
  compute,
  examples: [
    { id: 'office-sensor', label: 'nRF52840 sensor to a phone across an office, LE 1M, 0 dBm, 20 m', state: defaults() },
    { id: 'range-coded', label: 'Same office: maximum range on LE Coded S=8 with a 15 dB fade margin', state: { ...defaults(), solveFor: 'd', phy: 's8', margin: 15 } },
    { id: 'wearable-pt', label: 'Wrist wearable (6 dB body loss, −3 dBi antennas) at home, 10 m, LE 2M: Tx power for 10 dB', state: { ...defaults(), solveFor: 'pt', phy: '2m', model: 'res', d: 10, lb: 6, gt: -3, gr: -3, payload: 244, mic: true, margin: 10 } },
    { id: 'outdoor-cc2652', label: 'CC2652R beacon outdoors, line of sight, LE Coded S=8, +5 dBm, 700 m', state: { ...defaults(), radio: 'cc2652r', phy: 's8', model: 'fs', pt: 5, d: 700, payload: 31 } },
    { id: 'spec-floor', label: 'Specification-minimum receiver, one office floor (14 dB), 15 m', state: { ...defaults(), radio: 'spec', d: 15, lx: 14 } },
  ],
};
