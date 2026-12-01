/** LoRa link budget: modulation (SF, BW, CR) → sensitivity and time on air → link margin, range, duty cycle. DOM-free. */

import { type CalcDef, type CalcReport, type GraphSpec, type ResultItem, type TableSpec, InputError, errorReport, failReport } from '@/core/calc/types';
import type { FieldSpec } from '@/core/form/form';
import { brent } from '@/core/calc/solve';
import { si } from '@/core/units';
import { U_FREQ } from '@/core/unitsets';
import { C0, dbmToW } from '@/calculators/free-space-path-loss/model';
import type { PathParams } from '@/calculators/rf-link-budget/model';
import { type Budget, DS_SENS, LDRO_TS, type Ldro, type LoraParams, type Modulation, SFS, SF_MAX, SF_MIN, SNR_LIMIT, budget, dutyCycle, modulation } from './model';

// no feet: a solved range in ft cannot be moved to a readable prefix (harness 'unreadable' flag)
const U_DIST: Record<string, number> = { km: 1e3, m: 1, mi: 1609.344 };

export type Solve = 'margin' | 'd' | 'sf';
export type PathModel = 'fs' | 'logd';
export type Band = 'M' | 'L' | 'N' | 'P' | 'Q5' | 'Q' | 'custom' | 'none';

export interface LoraState {
  solveFor: Solve;
  sf: number;
  bw: number;
  cr: number;
  pl: number;
  preamble: number;
  header: boolean;
  crc: boolean;
  ldro: Ldro;
  pt: number;
  ltx: number;
  gt: number;
  f: number;
  fUnit: string;
  d: number;
  dUnit: string;
  model: PathModel;
  n: number;
  d0: number;
  d0Unit: string;
  lx: number;
  gr: number;
  lrx: number;
  nf: number;
  /** Fade margin: the result in analysis, the target when solving for the range or the SF */
  margin: number;
  band: Band;
  /** Custom duty-cycle limit (fraction) */
  dc: number;
  dcUnit: string;
}

export const defaults = (): LoraState => ({
  solveFor: 'margin',
  sf: 9,
  bw: 125e3,
  cr: 1,
  pl: 20,
  preamble: 8,
  header: true,
  crc: true,
  ldro: 'auto',
  pt: 14,
  ltx: 0.5,
  gt: 2.15,
  f: 868.1e6,
  fUnit: 'MHz',
  d: 5000,
  dUnit: 'km',
  model: 'logd',
  n: 3.5,
  d0: 100,
  d0Unit: 'm',
  lx: 0,
  gr: 5,
  lrx: 1.5,
  nf: 6,
  margin: 17.97,
  band: 'M',
  dc: 0.01,
  dcUnit: '%',
});

const ID = 'iot/lora-link-budget';
const LIM_D: [number, number] = [1, 1e7];

/**
 * ETSI EN 300 220-2 V3.2.1 (2018-06) Table B.1, non-specific SRD bands in 863–870 MHz: duty cycle and maximum e.r.p.
 * (each band also allows polite spectrum access instead of the duty cycle, which this page does not model).
 */
export const BANDS: Record<Exclude<Band, 'custom' | 'none'>, { dc: number; erpMw: number; fLo: number; fHi: number; label: string }> = {
  // labels carry the band numbers of EC Decision 2017/1483/EU (last column of Table B.1); dc = 1 means no duty-cycle limit
  L: { dc: 0.01, erpMw: 25, fLo: 865e6, fHi: 868e6, label: '865–868 MHz (band 47): 1 %, 25 mW' },
  M: { dc: 0.01, erpMw: 25, fLo: 868e6, fHi: 868.6e6, label: '868.0–868.6 MHz (band 48): 1 %, 25 mW' },
  N: { dc: 0.001, erpMw: 25, fLo: 868.7e6, fHi: 869.2e6, label: '868.7–869.2 MHz (band 50): 0.1 %, 25 mW' },
  P: { dc: 0.1, erpMw: 500, fLo: 869.4e6, fHi: 869.65e6, label: '869.4–869.65 MHz (band 54): 10 %, 500 mW' },
  Q5: { dc: 1, erpMw: 5, fLo: 869.7e6, fHi: 870e6, label: '869.7–870 MHz (band 56a): no limit, 5 mW' },
  Q: { dc: 0.01, erpMw: 25, fLo: 869.7e6, fHi: 870e6, label: '869.7–870 MHz (band 56b): 1 %, 25 mW' },
};
const dcOf = (s: LoraState) => (s.band === 'custom' ? s.dc : s.band === 'none' ? 1 : BANDS[s.band]?.dc ?? 0.01);

/**
 * ◎ on a solvable input: solve for it, with the analysed margin as the target, rounded DOWN to 0.01 dB so the
 * entered link still meets it (rounding up made the SF solve fail by 0.003 dB; harness 2026-11-30).
 * Round trips from an SF solve do not return the target exactly (SF is whole, the margin lands at or above it):
 * those harness 'roundtrip' flags are expected.
 */
const solveWithTarget = (key: Solve) => ({
  onSolve: (_scope: Record<string, any>, root: Record<string, any>) => {
    if (root.solveFor === 'margin' && Number.isFinite(root.margin)) root.margin = Math.floor(root.margin * 100 + 1e-9) / 100;
    root.solveFor = key;
  },
});

const fields: FieldSpec[] = [
  {
    kind: 'section',
    title: 'LoRa modulation',
    fields: [
      { ...solveWithTarget('sf'), kind: 'number', key: 'sf', symbol: 'SF', label: 'Spreading factor', solvable: true, integer: true, min: SF_MIN, max: SF_MAX, help: 'Chips per symbol = 2^SF. Each step up doubles the time on air and gains 2.5 dB of sensitivity. SF7–SF12 are the LoRaWAN rates; solved, it is the smallest SF that keeps the fade margin at this distance.', limitNote: 'LoRaWAN and most LoRa networks use SF7 to SF12 (SF6, and SF5 on the SX126x, need special radio settings, and on the SX127x SF6 works only with an implicit header).' },
      { kind: 'select', key: 'bw', label: 'Bandwidth', options: [{ value: 125e3, label: '125 kHz' }, { value: 250e3, label: '250 kHz' }, { value: 500e3, label: '500 kHz' }], help: 'Channel bandwidth. 125 kHz is the usual EU868 and US915 uplink; doubling it halves the time on air and costs 3 dB of sensitivity.' },
      { kind: 'select', key: 'cr', label: 'Coding rate', options: [{ value: 1, label: '4/5' }, { value: 2, label: '4/6' }, { value: 3, label: '4/7' }, { value: 4, label: '4/8' }], help: 'Forward error correction: 4 data bits sent as 5…8 coded bits. LoRaWAN uses 4/5. The header always uses 4/8.' },
      { kind: 'number', key: 'pl', symbol: 'PL', label: 'Payload', suffix: 'bytes', integer: true, min: 1, max: 255, help: 'Bytes handed to the radio. For LoRaWAN this is the PHY payload: the application data plus 13 bytes of MAC header, frame header and MIC.', limitNote: 'The LoRa packet length register is 8 bits: 1 to 255 bytes.' },
      { kind: 'number', key: 'preamble', symbol: 'n_pre', label: 'Preamble length', suffix: 'symbols', integer: true, min: 6, max: 65535, help: 'Programmed preamble symbols (LoRaWAN uses 8); the radio adds 4.25 symbols of sync word and start-of-frame.', limitNote: 'The preamble register accepts 6 to 65535 symbols.' },
      { kind: 'toggle', key: 'header', label: 'Header', on: 'Explicit', off: 'Implicit', help: 'Explicit: a header with length, coding rate and CRC flag (LoRaWAN). Implicit: both ends know these in advance, which saves the header symbols.' },
      { kind: 'toggle', key: 'crc', label: 'Payload CRC', on: 'On', off: 'Off', help: 'A 16-bit CRC on the payload. LoRaWAN uplinks use it, downlinks do not.' },
      { kind: 'select', key: 'ldro', label: 'Low data rate opt.', options: [{ value: 'auto', label: 'Auto (T_s > 16 ms)' }, { value: 'on', label: 'On' }, { value: 'off', label: 'Off' }], help: 'Low-data-rate optimisation sends fewer bits per symbol so long symbols tolerate frequency drift. The data sheet mandates it when a symbol lasts more than 16 ms (SF11 and SF12 at 125 kHz).' },
    ],
  },
  {
    kind: 'section',
    title: 'Node (transmitter)',
    fields: [
      { kind: 'number', key: 'pt', symbol: 'P_t', label: 'Transmit power', suffix: 'dBm', min: -30, max: 36, help: 'Conducted power at the radio output: 14 dBm is the usual EU868 setting, SX1276 reaches +20 dBm and SX1262 +22 dBm.', limitNote: 'LoRa radios deliver about −4 to +22 dBm; the page accepts −30 to +36 dBm (the US 4 W EIRP limit).' },
      { kind: 'number', key: 'ltx', symbol: 'L_tx', label: 'Tx cable loss', suffix: 'dB', min: 0, max: 30, help: 'Matching network, connectors and cable between the radio and its antenna.', limitNote: 'A loss is 0 dB or more.' },
      { kind: 'number', key: 'gt', symbol: 'G_t', label: 'Node antenna gain', suffix: 'dBi', min: -30, max: 20, help: 'A quarter-wave whip or dipole is about 2 dBi; small PCB and chip antennas are −2 to −8 dBi.' },
    ],
  },
  {
    kind: 'section',
    title: 'Path',
    fields: [
      { kind: 'number', key: 'f', symbol: 'f', label: 'Frequency', units: U_FREQ, unitKey: 'fUnit', min: 100e6, max: 3e9, help: '868.1 MHz (EU868), 915 MHz (US915), 433 MHz, 2.4 GHz (SX128x).', limitNote: 'LoRa radios work from about 137 MHz to 2.5 GHz; the page accepts 100 MHz to 3 GHz.' },
      { ...solveWithTarget('d'), kind: 'number', key: 'd', symbol: 'd', label: 'Distance', units: U_DIST, unitKey: 'dUnit', unitFamily: 'none', solvable: true, min: LIM_D[0], max: LIM_D[1], help: 'Node to gateway. Solved, it is the maximum range that keeps the fade margin.', limitNote: 'The page covers 1 m to 10 000 km; closer than a metre the antennas are in each other’s near field.' },
      { kind: 'select', key: 'model', label: 'Path-loss model', structural: true, options: [{ value: 'fs', label: 'Free space (line of sight)' }, { value: 'logd', label: 'Log-distance, exponent n' }], help: 'Free space: a clear line of sight with the Fresnel zone free (hilltop, balloon). Log-distance: free space up to d₀, then 10·n dB per decade (n ≈ 2.7–3.5 suburban to urban, 4–5 dense or indoor).' },
      { kind: 'number', key: 'n', symbol: 'n', label: 'Path-loss exponent', min: 1, max: 8, visible: (s) => s.model === 'logd', help: '2 free space, 2.7–3.5 urban, 3–5 shadowed urban, 4–6 obstructed in buildings (Rappaport Table 4.2).', limitNote: 'Measured exponents lie between about 1.6 and 6; the page accepts 1 to 8.' },
      { kind: 'number', key: 'd0', symbol: 'd₀', label: 'Reference distance', units: U_DIST, unitKey: 'd0Unit', unitFamily: 'none', min: 1, max: 1e5, visible: (s) => s.model === 'logd', help: 'Distance up to which the loss is still free space: 1 m indoors, 100 m–1 km outdoors.', limitNote: 'The reference distance must be at least 1 m, in the far field of the antennas.' },
      { kind: 'number', key: 'lx', symbol: 'L_x', label: 'Extra losses', suffix: 'dB', min: 0, max: 100, help: 'Building entry (10–20 dB, a basement 20–30 dB), foliage, body and polarisation losses, all together.', limitNote: 'A loss is 0 dB or more.' },
    ],
  },
  {
    kind: 'section',
    title: 'Gateway (receiver)',
    fields: [
      { kind: 'number', key: 'gr', symbol: 'G_r', label: 'Gateway antenna gain', suffix: 'dBi', min: -30, max: 30, help: 'Outdoor fibreglass collinears are 3–8 dBi; an indoor gateway antenna about 2 dBi.' },
      { kind: 'number', key: 'lrx', symbol: 'L_rx', label: 'Rx cable loss', suffix: 'dB', min: 0, max: 30, help: 'Feeder from the mast antenna to the gateway, plus lightning arrester and connectors.', limitNote: 'A loss is 0 dB or more.' },
      { kind: 'number', key: 'nf', symbol: 'NF', label: 'Noise figure', suffix: 'dB', min: 0, max: 30, help: 'Receiver noise figure. 6 dB puts the computed sensitivity within 1–2.5 dB of the SX1276 data-sheet figures (slightly optimistic); a gateway with a front-end LNA is 2–4 dB.', limitNote: 'A noise figure of 0 dB is a noiseless receiver; it cannot be lower.' },
      { kind: 'number', key: 'margin', symbol: 'M', label: 'Fade margin', suffix: 'dB', solvable: true, min: -1e4, max: 1e4, help: 'Received power above the sensitivity. Solved, it is the margin left at this distance; when you solve for the range or the SF it is the margin you want to keep for fading (10–20 dB is common; see the link-margin page).' },
    ],
  },
  {
    kind: 'section',
    title: 'Regional duty cycle',
    fields: [
      { kind: 'select', key: 'band', label: 'EU868 sub-band', options: [...Object.entries(BANDS).map(([value, b]) => ({ value, label: b.label })), { value: 'custom', label: 'Custom duty cycle' }, { value: 'none', label: 'No duty-cycle limit (e.g. US915)' }], help: 'ETSI EN 300 220-2 Table B.1 limits each sub-band’s duty cycle (or requires listen-before-talk) and its e.r.p. In the US, FCC Part 15 limits the dwell time per channel instead.' },
      { kind: 'number', key: 'dc', symbol: 'δ', label: 'Duty-cycle limit', units: { '%': 0.01, 'p.u.': 1 }, unitKey: 'dcUnit', unitFamily: 'none', min: 1e-5, max: 1, visible: (s) => s.band === 'custom', help: 'Fraction of each hour the node may transmit.', limitNote: 'A duty cycle lies between 0.001 % and 100 %.' },
    ],
  },
];

const NAME: Record<string, string> = { sf: 'Spreading factor', bw: 'Bandwidth', cr: 'Coding rate', pl: 'Payload', preamble: 'Preamble length', pt: 'Transmit power', ltx: 'Tx cable loss', gt: 'Node antenna gain', f: 'Frequency', d: 'Distance', n: 'Path-loss exponent', d0: 'Reference distance', lx: 'Extra losses', gr: 'Gateway antenna gain', lrx: 'Rx cable loss', nf: 'Noise figure', margin: 'Fade margin', dc: 'Duty-cycle limit' };
const BUDGET = 'The power reaching the gateway is the transmit power plus the antenna gains minus the cable, path and extra losses. The gateway decodes it while it stays above its sensitivity, which is the thermal noise in the channel bandwidth plus the noise figure plus the (negative) SNR the LoRa demodulator needs at this spreading factor:';
const BUDGET_EQ = { eq: 'M = P_t − L_tx + G_t − L_path − L_x + G_r − L_rx − (−174 + 10·log₁₀ BW + NF + SNR_SF)' };

/** 4 significant digits, thousands grouped with a space from 10 000 up (as in the messages). */
export const grp = (x: number) => { const t = String(+x.toPrecision(4)); return Math.abs(x) >= 1e4 ? t.replace(/\B(?=(\d{3})+(?!\d))/g, ' ') : t; };
const fmtDist = (m: number) => (m < 1e3 ? `${grp(m)} m` : `${grp(m / 1e3)} km`);
const db = (v: number) => `${v.toFixed(2)} dB`;
const dbm = (v: number) => `${v.toFixed(2)} dBm`;
const mn = (v: number | string) => String(v).replace(/^-/, '−');
const fmtT = (t: number) => si(t, 's', 4);
const CR_TXT = ['', '4/5', '4/6', '4/7', '4/8'];
const MODEL_NAME: Record<PathModel, string> = { fs: 'free space', logd: 'log-distance' };

export function compute(st: LoraState): CalcReport {
  try {
    return run(st);
  } catch (err) {
    return errorReport(ID, err);
  }
}

const loraOf = (s: LoraState, sf = s.sf): LoraParams => ({ sf, bw: s.bw, cr: s.cr, pl: s.pl, preamble: s.preamble, header: s.header, crc: s.crc, ldro: s.ldro });
const pathOf = (s: LoraState): PathParams => ({ model: s.model, f: s.f, n: s.n, d0: s.d0, ht: 1, hr: 1 });
const budgetIn = (s: LoraState) => ({ pt: s.pt, ltx: s.ltx, gt: s.gt, gr: s.gr, lrx: s.lrx, lx: s.lx, nf: s.nf, bw: s.bw });

/** Distance (m) at which the margin at this SF equals m, or null when outside 1 m … 10 000 km. */
function rangeFor(s: LoraState, sf: number, m: number): number | null {
  const p = pathOf(s);
  const g = (lnD: number) => budget(Math.exp(lnD), sf, p, budgetIn(s)).margin - m;
  const [a, b] = [Math.log(LIM_D[0]), Math.log(LIM_D[1])];
  if (g(a) < 0 || g(b) > 0) return null;
  return Math.exp(brent(g, a, b, 1e-13));
}

function run(st: LoraState): CalcReport {
  const s: LoraState = { ...st };
  for (const k of Object.keys(NAME)) {
    const v = (s as any)[k];
    if (typeof v !== 'number' || !Number.isFinite(v)) throw new InputError(`${NAME[k]} is not a number.`, [`${NAME[k]} needs a finite number; the link budget cannot be added up without it.`, 'Type a plain number in the box (engineering notation such as 868M or 2k also works).']);
  }
  if (!['fs', 'logd'].includes(s.model)) s.model = 'logd';
  // ranges the form enforces, checked here too for the API / headless path (§10)
  if (!(Number.isInteger(s.pl) && s.pl >= 1 && s.pl <= 255)) throw new InputError(`Payload must be a whole number from 1 to 255 bytes (not ${s.pl}).`, ['The LoRa radio holds the payload length in an 8-bit register, so one packet carries 1 to 255 bytes.', 'Split longer data over several packets.']);
  if (!(Number.isInteger(s.preamble) && s.preamble >= 6 && s.preamble <= 65535)) throw new InputError(`Preamble length must be a whole number from 6 to 65535 symbols (not ${s.preamble}).`, ['The preamble register of the SX127x accepts 6 to 65535 programmed symbols; the receiver needs them to detect and synchronise to the packet.', 'LoRaWAN uses 8 symbols.']);
  for (const [k, what] of [['ltx', 'Tx cable loss'], ['lrx', 'Rx cable loss'], ['lx', 'Extra losses'], ['nf', 'Noise figure']] as const)
    if (s[k] < 0) throw new InputError(`${what} cannot be below 0 dB (not ${mn(s[k])} dB).`, [k === 'nf' ? 'A noise figure of 0 dB is a receiver that adds no noise at all; no real receiver can do better.' : 'A cable or path loss takes power away; a negative loss would be a gain, which belongs in the antenna gains.', 'Enter 0 dB or more.']);
  if (s.band === 'custom' && s.dc > 1) throw new InputError('Duty-cycle limit cannot be more than 100 %.', ['The duty cycle is the share of each hour the node may transmit, so it lies between 0 and 100 %.', 'Enter the fraction the band allows, such as 1 %.']);
  if (![125e3, 250e3, 500e3].includes(s.bw)) throw new InputError('Bandwidth must be 125, 250 or 500 kHz.', ['LoRa radios in the sub-GHz bands use these three channel bandwidths for LoRaWAN; narrower ones need a TCXO and are not covered here.', 'Pick 125, 250 or 500 kHz in the Bandwidth list.']);
  if (![1, 2, 3, 4].includes(s.cr)) s.cr = 1;
  if (!['auto', 'on', 'off'].includes(s.ldro)) s.ldro = 'auto';
  if (s.solveFor !== 'sf' && !(Number.isInteger(s.sf) && s.sf >= SF_MIN && s.sf <= SF_MAX)) throw new InputError('Spreading factor must be a whole number from 7 to 12.', ['Each spreading factor sends 2^SF chips per symbol; LoRaWAN uses SF7 to SF12. SF6 (and SF5 on the SX126x) need special radio settings, and on the SX127x SF6 works only with an implicit header; this page does not model them.', 'Enter a whole number from 7 to 12, or solve for the spreading factor with ◎.']);
  if (s.solveFor !== 'd' && !(s.d > 0)) throw new InputError('Distance must be more than 0.', [BUDGET, 'Enter the distance from the node to the gateway.']);
  if (!(s.f > 0)) throw new InputError('Frequency must be more than 0.', [BUDGET, 'Enter the carrier frequency, such as 868.1 MHz.']);
  if (s.model === 'logd' && !(s.d0 > 0)) throw new InputError('Reference distance must be more than 0.', ['The log-distance model starts from the free-space loss at a close-in reference distance and adds 10·n dB per decade beyond it, so a 0 m reference has no meaning.', 'Enter one in the far field, such as 1 m indoors or 100 m outdoors.']);
  if (s.band === 'custom' && !(s.dc > 0)) throw new InputError('Duty-cycle limit must be more than 0.', ['The duty cycle is the share of each hour the node may transmit; at 0 % it may never transmit at all.', 'Enter the fraction the band allows, such as 1 %, or pick an EU868 sub-band.']);

  const p = pathOf(s);
  const target = s.margin;
  const warnings: string[] = [];
  const notes: string[] = [];
  const sv = s.solveFor;

  // ── solve
  if (sv === 'd') {
    const r = rangeFor(s, s.sf, target);
    if (r == null) {
      const mLo = budget(LIM_D[0], s.sf, p, budgetIn(s)).margin;
      if (mLo < target)
        return failReport(ID, `Even at 1 m the fade margin would be only ${mn(mLo.toFixed(1))} dB, below the target (${mn(+target.toFixed(2))} dB).`, [
          BUDGET,
          BUDGET_EQ,
          'Moving the node closer cannot reach the target. To fix it, raise the spreading factor or the transmit power, use better antennas, reduce the losses, or lower the target margin.',
        ], { solveFor: sv });
      return failReport(ID, `The link keeps more than the target fade margin (${mn(+target.toFixed(2))} dB) beyond 10 000 km.`, [
        BUDGET,
        BUDGET_EQ,
        'That is far outside any terrestrial LoRa link. Check the power, gains and path-loss exponent, or raise the target margin.',
      ], { solveFor: sv });
    }
    s.d = r;
  } else if (sv === 'sf') {
    const found = SFS.find((sf) => budget(s.d, sf, p, budgetIn(s)).margin >= target - 1e-9);
    if (found == null) {
      const m12 = budget(s.d, SF_MAX, p, budgetIn(s)).margin;
      const r12 = rangeFor(s, SF_MAX, target);
      return failReport(ID, `Even SF12 leaves only ${mn(m12.toFixed(1))} dB of fade margin at ${fmtDist(s.d)}, below the target (${mn(+target.toFixed(2))} dB).`, [
        BUDGET,
        BUDGET_EQ,
        'SF12 is the slowest and most sensitive LoRaWAN rate; there is no higher one to fall back to.',
        `To fix it, ${r12 != null ? `move the node within ${fmtDist(r12)}, ` : ''}raise the transmit power, use a better gateway antenna or a higher mast, reduce the losses, or accept a smaller margin.`,
      ], { solveFor: sv });
    }
    s.sf = found;
  }

  const lora = loraOf(s);
  const mod = modulation(lora);
  const b = budget(s.d, s.sf, p, budgetIn(s));
  if (sv === 'margin') s.margin = b.margin;
  const dc = dcOf(s);
  const duty = dutyCycle(mod.toa, dc);
  const dMax0 = rangeFor(s, s.sf, 0);
  const dMaxT = sv === 'margin' ? null : s.d;
  const ds = DS_SENS[s.bw]?.[s.sf];

  const item = (key: string, label: string, value: number | null, unit: string, display: string, extra: Partial<ResultItem> = {}): ResultItem => ({ key, label, value, unit, display, ...extra });
  const primary: ResultItem[] = [];
  if (sv === 'd') primary.push(item('d', 'Maximum range at the fade margin', s.d, 'm', fmtDist(s.d), { symbol: 'd', primary: true, solved: true, note: `SF${s.sf} · ${MODEL_NAME[s.model]} · M = ${target} dB` }));
  if (sv === 'sf') primary.push(item('sf', 'Smallest spreading factor', s.sf, '', `SF${s.sf}`, { symbol: 'SF', primary: true, solved: true, note: `keeps ${target} dB at ${fmtDist(s.d)}` }));
  primary.push(item('margin', 'Fade margin', b.margin, 'dB', db(b.margin), { symbol: 'M', primary: true, solved: sv === 'margin', tone: sv === 'margin' && b.margin < 0 ? 'fail' : '', note: sv === 'margin' ? `above ${dbm(b.sens)}` : `target ${target} dB` }));
  primary.push(item('sens', 'Sensitivity', b.sens, 'dBm', dbm(b.sens), { symbol: 'P_min', primary: true, note: `SF${s.sf}, ${si(s.bw, 'Hz', 3)}, SNR ${SNR_LIMIT[s.sf]} dB` }));
  primary.push(item('toa', 'Time on air', mod.toa, 's', fmtT(mod.toa), { symbol: 'T_packet', primary: true, note: `${s.pl} bytes, ${si(mod.rb, 'bit/s', 3)}` }));
  if (primary.length < 5) primary.push(item('perHour', 'Packets per hour', duty.perHour, '', dc >= 1 ? `${duty.perHour} (no limit)` : `${duty.perHour}`, { symbol: 'N_h', primary: true, tone: duty.perHour < 1 ? 'fail' : '', note: dc >= 1 ? 'back to back' : `at ${+(dc * 100).toPrecision(3)} % duty cycle` }));

  const rest: ResultItem[] = [
    item('pr', 'Received power', b.pr, 'dBm', dbm(b.pr), { symbol: 'P_r', group: 'Link', note: si(dbmToW(b.pr), 'W', 3) }),
    item('eirp', 'EIRP', b.eirp, 'dBm', `${dbm(b.eirp)} (${si(dbmToW(b.eirp), 'W', 3)})`, { symbol: 'EIRP', group: 'Link' }),
    item('pl', `Path loss (${MODEL_NAME[s.model]})`, b.pl, 'dB', db(b.pl), { symbol: 'L_path', group: 'Link' }),
    item('snr', 'SNR at the gateway', b.snr, 'dB', db(b.snr), { symbol: 'SNR', group: 'Link', note: `need ${SNR_LIMIT[s.sf]} dB` }),
    item('noise', 'Noise floor kT₀B + NF', b.noise, 'dBm', dbm(b.noise), { symbol: 'N', group: 'Link' }),
    item('dMax0', 'Range at 0 dB margin', dMax0, 'm', dMax0 == null ? (budget(LIM_D[0], s.sf, p, budgetIn(s)).margin < 0 ? '— (never closes)' : '> 10 000 km') : fmtDist(dMax0), { symbol: 'd_0dB', group: 'Link' }),
    item('snrReq', 'Demodulator SNR limit', SNR_LIMIT[s.sf], 'dB', db(SNR_LIMIT[s.sf]), { symbol: 'SNR_SF', group: 'Modulation' }),
    item('ts', 'Symbol time', mod.ts, 's', fmtT(mod.ts), { symbol: 'T_s', group: 'Modulation' }),
    item('rb', 'Equivalent bit rate', mod.rb, 'bit/s', si(mod.rb, 'bit/s', 4), { symbol: 'R_b', group: 'Modulation', note: `CR ${CR_TXT[s.cr]}` }),
    item('nPayload', 'Payload symbols', mod.nPayload, '', `${mod.nPayload}`, { symbol: 'n_payload', group: 'Modulation' }),
    item('tPre', 'Preamble time', mod.tPreamble, 's', fmtT(mod.tPreamble), { symbol: 'T_pre', group: 'Modulation' }),
    item('de', 'Low data rate opt.', mod.de, '', mod.de ? 'on (DE = 1)' : 'off (DE = 0)', { symbol: 'DE', group: 'Modulation', tone: !mod.de && mod.ts > LDRO_TS ? 'warn' : '' }),
    item('dc', 'Duty-cycle limit', dc, '', dc >= 1 ? 'none' : `${+(dc * 100).toPrecision(3)} %`, { symbol: 'δ', group: 'Duty cycle' }),
    item('off', 'Silence after each packet', duty.off, 's', dc >= 1 ? '0 s' : fmtT(duty.off), { symbol: 'T_off', group: 'Duty cycle' }),
  ];
  if (ds != null) rest.push(item('dsSens', 'SX1276 data-sheet sensitivity', ds, 'dBm', `${mn(ds)} dBm`, { symbol: 'P_min,DS', group: 'Link', note: `this page ${mn((b.sens - ds).toFixed(1))} dB from it` }));

  // ── warnings
  const lambda = C0 / s.f;
  if (!mod.de && mod.ts > LDRO_TS) warnings.push(`Low-data-rate optimisation is off but a symbol lasts ${fmtT(mod.ts)}: the data sheet mandates it above 16 ms. Switch it on (or Auto), or the receiver may lose lock on long packets.`);
  if (s.model === 'logd' && s.d < s.d0) warnings.push(`The distance is inside the reference distance d₀ = ${fmtDist(s.d0)}: free space is used there.`);
  if (s.d < 10 * lambda) warnings.push(`The distance is only ${(s.d / lambda).toPrecision(3)} wavelengths: the path-loss laws assume the far field. Measure instead.`);
  if (sv === 'margin' && b.margin < 0) warnings.push(`The received power is ${db(-b.margin)} below the sensitivity: the link does not close. Raise the SF, power or antenna gain, or shorten the path${dMax0 != null ? ` to ${fmtDist(dMax0)}` : ''}.`);
  else if (sv === 'margin' && b.margin < 10) warnings.push(`A fade margin of ${db(b.margin)} leaves little for fading and shadowing: aim for 10–20 dB, or solve for the SF that gives it.`);
  if (duty.perHour < 1) warnings.push(`One packet (${fmtT(mod.toa)}) is longer than the ${fmtT(dc * 3600)} of air time the duty cycle allows per hour: shorten the payload, lower the SF or use a band with a higher duty cycle.`);
  if (s.band !== 'custom' && s.band !== 'none' && BANDS[s.band]) {
    const erp = b.eirp - 2.15;
    const lim = 10 * Math.log10(BANDS[s.band].erpMw);
    if (erp > lim + 1e-9) warnings.push(`The e.r.p. (${erp.toFixed(1)} dBm = EIRP − 2.15 dB) exceeds the ${BANDS[s.band].erpMw} mW (${lim.toFixed(1)} dBm) allowed in this sub-band: lower the transmit power or antenna gain.`);
  }
  if (s.band !== 'custom' && s.band !== 'none' && BANDS[s.band] && (s.f < BANDS[s.band].fLo - 1e-3 || s.f > BANDS[s.band].fHi + 1e-3))
    warnings.push(`The frequency (${si(s.f, 'Hz', 5)}) is outside the chosen EU868 sub-band (${BANDS[s.band].label.split(' (')[0]}), so its duty cycle and e.r.p. limit do not apply: pick the sub-band that holds the frequency, or Custom / No duty-cycle limit for other regions.`);
  if (s.f < 137e6 || s.f > 1020e6) warnings.push(`The demodulator SNR limits and data-sheet sensitivities are those of the SX127x (137–1020 MHz); at ${si(s.f, 'Hz', 4)} another radio (such as the 2.4 GHz SX128x) has its own figures, so treat the sensitivity as approximate.`);
  if (mod.toa > 0.4 && s.band === 'none') notes.push('In the US (FCC Part 15) each channel’s dwell time is limited instead of the duty cycle; long SF11–SF12 packets do not fit US915 uplinks.');
  notes.push(
    `Sensitivity = −173.98 dBm/Hz + 10·log₁₀(${si(s.bw, 'Hz', 3)}) + NF + SNR limit (SX1276 data sheet Table 13). The data sheet’s own typical figures include its real noise figure; compare them in the Tables tab.`,
    'Range comes from the median path loss; fading and shadowing are covered only by the fade margin you keep.',
  );

  const report: CalcReport = { calc: ID, ok: true, solveFor: sv, results: [...primary, ...rest], graphs: [], tables: [], warnings, notes };
  if (sv === 'margin') report.status = b.margin >= 10 ? { text: 'LINK OK', tone: 'pass' } : b.margin >= 0 ? { text: 'LOW MARGIN', tone: 'warn' } : { text: 'NO LINK', tone: 'fail' };
  report.summary = `SF${s.sf} · ${si(s.bw, 'Hz', 3)} · CR ${CR_TXT[s.cr]} · ${fmtDist(s.d)} ${MODEL_NAME[s.model]} · P_r ${b.pr.toFixed(1)} dBm · ToA ${fmtT(mod.toa)}`;
  report.details = { budget: b, mod, d: s.d, sf: s.sf, dMax0, dMaxT, duty, dc };
  report.tables = [sfTable(s, p, dc, sv === 'margin' ? 0 : target), waterfall(s, b)];
  report.graphs = graphs(s, p, b, mod, sv === 'margin' ? 0 : target);
  return report;
}

function sfTable(s: LoraState, p: PathParams, dc: number, mReq: number): TableSpec {
  const rows = SFS.map((sf) => {
    const m: Modulation = modulation(loraOf(s, sf));
    const bb: Budget = budget(s.d, sf, p, budgetIn(s));
    const r = rangeFor(s, sf, mReq);
    return { sf, rb: m.rb, toa: m.toa, sens: bb.sens, ds: DS_SENS[s.bw]?.[sf] ?? null, margin: bb.margin, range: r, perHour: dutyCycle(m.toa, dc).perHour };
  });
  return {
    id: 'per-sf',
    title: `Every spreading factor at ${fmtDist(s.d)}`,
    columns: [
      { key: 'sf', label: 'SF', align: 'left' },
      { key: 'rb', label: 'Bit rate', unit: 'bit/s' },
      { key: 'toa', label: 'Time on air', unit: 's' },
      { key: 'sens', label: 'Sensitivity', unit: 'dBm' },
      { key: 'ds', label: 'Data sheet', unit: 'dBm' },
      { key: 'margin', label: 'Margin', unit: 'dB' },
      { key: 'range', label: `Range at ${mReq} dB`, unit: 'm' },
      { key: 'perHour', label: 'Packets/h' },
    ],
    rows,
    display: rows.map((r) => ({ sf: `SF${r.sf}${r.sf === s.sf ? ' ◀' : ''}`, rb: si(r.rb, 'bit/s', 3), toa: fmtT(r.toa), sens: r.sens.toFixed(1), ds: r.ds == null ? '' : mn(r.ds), margin: r.margin.toFixed(1), range: r.range == null ? '—' : fmtDist(r.range), perHour: dc >= 1 ? `${r.perHour}` : `${r.perHour}` })),
    rowTones: rows.map((r) => (r.margin < mReq ? 'fail' : r.margin < mReq + 3 ? 'warn' : 'pass')),
    note: `Green: the margin at this distance meets ${mReq} dB with 3 dB to spare; yellow: within 3 dB; red: below it. Data-sheet column: SX1276 typical sensitivity (HF port, highest LNA gain).`,
  };
}

function waterfall(s: LoraState, b: Budget): TableSpec {
  const rows: { item: string; ch: number | null; lvl: number | null }[] = [];
  let lvl = s.pt;
  const step = (item: string, ch: number) => {
    lvl += ch;
    rows.push({ item, ch, lvl });
  };
  rows.push({ item: 'Transmit power P_t', ch: null, lvl });
  step('Tx cable loss', -s.ltx);
  step('Node antenna gain', s.gt);
  rows.push({ item: '= EIRP', ch: null, lvl: b.eirp });
  step(`Path loss (${MODEL_NAME[s.model]})`, -b.pl);
  if (s.lx) step('Extra losses', -s.lx);
  step('Gateway antenna gain', s.gr);
  step('Rx cable loss', -s.lrx);
  rows.push({ item: '= Received power P_r', ch: null, lvl: b.pr });
  rows.push({ item: 'Noise floor kT₀B + NF', ch: null, lvl: b.noise });
  rows.push({ item: `SNR limit SF${s.sf} → sensitivity`, ch: SNR_LIMIT[s.sf], lvl: b.sens });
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
    display: rows.map((r) => ({ item: r.item, ch: r.ch == null ? '' : `${sgn(r.ch)} dB`, lvl: r.lvl == null ? '' : `${r.lvl.toFixed(2)} dBm` })),
    note: 'Each row adds its change to the running level; rows with no change are subtotals or reference levels.',
  };
}

const logspace = (a: number, b: number, n: number) => Array.from({ length: n }, (_, i) => a * (b / a) ** (i / (n - 1)));
const SF_COL: Record<number, string> = { 7: '#4f8a8b', 8: '#2f7d4f', 9: '#1f4e5f', 10: '#6b5b95', 11: '#c47b17', 12: '#9a8f7a' }; // limit red is kept for the target line

function graphs(s: LoraState, p: PathParams, b: Budget, mod: Modulation, mReq: number): GraphSpec[] {
  const r7 = rangeFor(s, SF_MIN, mReq) ?? s.d;
  const r12 = rangeFor(s, SF_MAX, mReq) ?? s.d;
  const lo = Math.max(LIM_D[0], Math.min(s.d, r7) / 4);
  const hi = Math.min(LIM_D[1], Math.max(s.d, r12) * 3);
  const xs = [...logspace(lo, hi, 181), s.d].sort((a, c) => a - c);
  const series = SFS.map((sf) => ({ label: `SF${sf}`, x: xs, y: xs.map((d) => budget(d, sf, p, budgetIn(s)).margin), width: sf === s.sf ? 2.6 : 1.2, color: SF_COL[sf], dash: sf === s.sf ? undefined : [5, 3] }));
  const pls = Array.from({ length: 255 }, (_, i) => i + 1);
  return [
    {
      id: 'margin-vs-d',
      title: 'Fade margin vs distance, per spreading factor',
      subtitle: `${si(s.bw, 'Hz', 3)} · ${MODEL_NAME[s.model]}${s.model === 'logd' ? ` n = ${s.n}` : ''} · ${si(s.f, 'Hz', 4)}`,
      x: { label: 'Distance', unit: 'm', log: true },
      y: [{ id: 'm', label: 'Fade margin', unit: 'dB' }],
      series,
      hlines: [{ value: mReq, label: mReq === 0 ? 'sensitivity (0 dB)' : `target ${mReq} dB`, color: '#8b1e1e', dash: [5, 4] }],
      vlines: [{ value: s.d, label: `d = ${fmtDist(s.d)}`, color: '#9a8f7a' }],
      markers: [{ x: s.d, y: b.margin, label: `SF${s.sf}: ${b.margin.toFixed(1)} dB` }],
    },
    {
      id: 'toa-vs-pl',
      title: 'Time on air vs payload, per spreading factor',
      subtitle: `${si(s.bw, 'Hz', 3)} · CR ${CR_TXT[s.cr]} · preamble ${s.preamble} · ${s.header ? 'explicit' : 'implicit'} header · CRC ${s.crc ? 'on' : 'off'}`,
      x: { label: 'Payload', unit: 'bytes', integer: true },
      y: [{ id: 't', label: 'Time on air', unit: 's', log: true }],
      series: SFS.map((sf) => ({ label: `SF${sf}`, x: pls, y: pls.map((pl) => modulation({ ...loraOf(s, sf), pl }).toa), width: sf === s.sf ? 2.6 : 1.2, color: SF_COL[sf], dash: sf === s.sf ? undefined : [5, 3] })),
      vlines: [{ value: s.pl, label: `${s.pl} B`, color: '#9a8f7a' }],
      markers: [{ x: s.pl, y: mod.toa, label: fmtT(mod.toa) }],
    },
  ];
}

export const def: CalcDef<LoraState> = {
  id: ID,
  version: '0.1.1',
  method:
    'LoRa symbol time 2^SF/BW, bit rate SF·(BW/2^SF)·4/(4+CR), time on air (n_pre + 4.25 + n_payload)·T_s with n_payload = 8 + max(ceil((8PL − 4SF + 28 + 16CRC − 20IH)/(4(SF − 2DE)))·(CR + 4), 0) and low-data-rate optimisation above 16 ms symbols (Semtech SX1276/77/78/79 data sheet Rev. 4 §4.1.1); sensitivity −173.98 dBm/Hz + 10·log BW + NF + demodulator SNR limit (data sheet Table 13); link budget with free-space (ITU-R P.525) or log-distance (Rappaport §4.9.1) path loss; duty cycle per ETSI EN 300 220-2 V3.2.1 Table B.1. Range by Brent’s method on log d; SF by the smallest that meets the margin.',
  fields,
  defaults,
  solve: {
    default: 'margin',
    analysis: 'margin',
    options: [
      { key: 'margin', label: 'Fade margin of the entered link' },
      { key: 'd', label: 'Maximum range for a fade margin' },
      { key: 'sf', label: 'Spreading factor needed for a range' },
    ],
  },
  compute,
  examples: [
    { id: 'eu868-urban', label: 'EU868 urban sensor, SF9, 5 km, n = 3.5 from 100 m', state: defaults() },
    { id: 'range-sf12', label: 'Same link: maximum range at SF12 with a 15 dB fade margin', state: { ...defaults(), solveFor: 'd', sf: 12, margin: 15 } },
    { id: 'sf-basement', label: 'Water meter in a basement (25 dB entry loss), 1.5 km: SF for 10 dB margin', state: { ...defaults(), solveFor: 'sf', d: 1500, lx: 25, gt: -3, margin: 10 } },
    { id: 'hilltop-fs', label: 'Hilltop line of sight, free space, SF7, 30 km', state: { ...defaults(), sf: 7, model: 'fs', d: 30e3, gr: 8, lrx: 2 } },
    { id: 'us915-sf10', label: 'US915 farm sensor, SF10, 20 dBm, rural n = 3, through trees (8 dB), 8 km', state: { ...defaults(), sf: 10, f: 915e6, pt: 20, n: 3, d0: 100, d: 8000, lx: 8, band: 'none' } },
    { id: 'sf12-dutycycle', label: 'SF12 with a 51-byte payload at 0.1 % (band N): duty-cycle limit', state: { ...defaults(), sf: 12, pl: 51, band: 'N', d: 3000 } },
  ],
};
