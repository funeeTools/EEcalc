/** Two-tone intermodulation distortion — calculator definition (inputs, solve-for, report). DOM-free. */

import type { CalcDef, CalcReport, ErrorDetailItem, GraphSpec, ResultItem, TableSpec } from '@/core/calc/types';
import { InputError, emptyReport, errorReport, failReport } from '@/core/calc/types';
import type { FieldSpec } from '@/core/form/form';
import { si } from '@/core/units';
import { U_FREQ } from '@/core/unitsets';
import { P1DB_REL, type Product, iip3FromTest, im2In, im3Dbc, im3In, noiseFloor, pinForIm3, products, sfdr2, sfdr3 } from './model';

export const ID = 'rf/intermodulation-distortion';

export type SolveKey = 'im3' | 'ip3' | 'pin';

export interface ImdState {
  solveFor: SolveKey;
  f1: number;
  f1Unit: string;
  f2: number;
  f2Unit: string;
  /** input power per tone, dBm */
  pin: number;
  /** gain, dB */
  gain: number;
  /** intercepts given at the input or the output */
  ipRef: 'in' | 'out';
  /** IP3 in dBm (IIP3 or OIP3 per ipRef) */
  ip3: number;
  /** IM3 relative to one tone, dBc (result, measured or target) */
  im3: number;
  useIp2: boolean;
  /** IP2 in dBm (IIP2 or OIP2 per ipRef) */
  ip2: number;
  noiseFrom: 'nf' | 'level';
  nf: number;
  bw: number;
  bwUnit: string;
  /** input-referred noise floor, dBm (noiseFrom = 'level') */
  floor: number;
  useBand: boolean;
  bandLo: number;
  bandLoUnit: string;
  bandHi: number;
  bandHiUnit: string;
}

/** A 20 dB gain block with OIP3 +30 dBm and OIP2 +50 dBm, two −20 dBm tones at 100 and 101 MHz. */
export const defaults = (): ImdState => ({
  solveFor: 'im3',
  f1: 100e6,
  f1Unit: 'MHz',
  f2: 101e6,
  f2Unit: 'MHz',
  pin: -20,
  gain: 20,
  ipRef: 'out',
  ip3: 30,
  im3: -60,
  useIp2: true,
  ip2: 50,
  noiseFrom: 'nf',
  nf: 3,
  bw: 1e6,
  bwUnit: 'MHz',
  floor: -111,
  useBand: false,
  bandLo: 95e6,
  bandLoUnit: 'MHz',
  bandHi: 105e6,
  bandHiUnit: 'MHz',
});

const LIM = { p: [-200, 60], ip: [-100, 100], im: [-1000, 1000] } as const;
const fF = (f: number) => si(f, 'Hz', 6);
const dB = (x: number, d = 2) => `${x.toFixed(d)} dB`;
const dBm = (x: number, d = 2) => `${x.toFixed(d)} dBm`;
const dBc = (x: number, d = 2) => `${x.toFixed(d)} dBc`;

/** Switching the reference keeps the same physical intercepts (IIP = OIP − G). */
function setRef(v: 'in' | 'out', s: any): void {
  if (v === s.ipRef) return;
  const k = v === 'out' ? 1 : -1;
  s.ip3 = +(s.ip3 + k * s.gain).toFixed(6);
  s.ip2 = +(s.ip2 + k * s.gain).toFixed(6);
}

const fields: FieldSpec[] = [
  {
    kind: 'section',
    title: 'Two tones',
    fields: [
      { kind: 'number', key: 'f1', symbol: 'f₁', label: 'Tone 1', units: U_FREQ, unitKey: 'f1Unit', min: 1, max: 1e12, help: 'Frequency of the first test tone or interferer.' },
      { kind: 'number', key: 'f2', symbol: 'f₂', label: 'Tone 2', units: U_FREQ, unitKey: 'f2Unit', min: 1, max: 1e12, help: 'Frequency of the second tone. The in-band third-order products fall at 2f₁ − f₂ and 2f₂ − f₁, one tone spacing outside the pair.' },
      { kind: 'number', key: 'pin', symbol: 'P_in', label: 'Input per tone', suffix: 'dBm', min: LIM.p[0], max: LIM.p[1], solvable: true, help: 'Power of each tone at the device input (the two tones equal). When solved: the largest tone power that keeps IM3 at the target.' },
      { kind: 'number', key: 'gain', symbol: 'G', label: 'Gain', suffix: 'dB', min: -50, max: 100, help: 'Small-signal gain from input to output (negative for a mixer or attenuator with conversion loss). Output levels and the input/output intercepts differ by it.' },
    ],
  },
  {
    kind: 'section',
    title: 'Linearity',
    fields: [
      { kind: 'select', key: 'ipRef', label: 'Intercepts given at', options: [{ value: 'out', label: 'Output (OIP3, OIP2)' }, { value: 'in', label: 'Input (IIP3, IIP2)' }], apply: setRef, help: 'Amplifier datasheets usually quote output intercepts, mixers and receivers input intercepts. IIP = OIP − G. Switching converts the values.' },
      { kind: 'number', key: 'ip3', symbol: 'IP3', label: 'Third-order intercept', suffix: 'dBm', min: LIM.ip[0], max: LIM.ip[1], solvable: true, help: 'Where the extrapolated fundamental (slope 1) and IM3 (slope 3) lines meet, at the input or output as chosen above. When solved: the intercept from a measured two-tone test.' },
      { kind: 'number', key: 'im3', symbol: 'IM3', label: 'IM3 relative to tone', suffix: 'dBc', min: LIM.im[0], max: LIM.im[1], solvable: true, help: 'Level of each third-order product (2f₁ − f₂, 2f₂ − f₁) relative to one tone, the same at input and output: −60 dBc = 60 dB below. Solved by default; type a measured value to solve for IP3, or a limit to solve for the input power.' },
      { kind: 'toggle', key: 'useIp2', label: 'Second order (IP2)', on: 'Yes', off: 'No', help: 'Adds the second-order products f₂ − f₁ and f₁ + f₂ and the harmonics. They matter for wideband and direct-conversion receivers; a narrowband stage filters them.' },
      { kind: 'number', key: 'ip2', symbol: 'IP2', label: 'Second-order intercept', suffix: 'dBm', min: LIM.ip[0], max: LIM.ip[1], visible: (s) => s.useIp2, help: 'Where the fundamental (slope 1) and IM2 (slope 2) lines meet, at the input or output as chosen above. Typically 20–40 dB above IP3.' },
    ],
  },
  {
    kind: 'section',
    title: 'Noise floor (SFDR)',
    fields: [
      { kind: 'select', key: 'noiseFrom', label: 'Noise floor from', options: [{ value: 'nf', label: 'Noise figure + bandwidth' }, { value: 'level', label: 'Typed level' }], help: 'The spurious-free dynamic range is measured from the input-referred noise floor in the channel bandwidth.' },
      { kind: 'number', key: 'nf', symbol: 'NF', label: 'Noise figure', suffix: 'dB', min: 0, max: 60, visible: (s) => s.noiseFrom === 'nf', help: 'Noise figure of the device (or the whole receiver up to this point).' },
      { kind: 'number', key: 'bw', symbol: 'B', label: 'Noise bandwidth', units: U_FREQ, unitKey: 'bwUnit', min: 1e-3, max: 1e12, visible: (s) => s.noiseFrom === 'nf', help: 'Channel or resolution bandwidth the noise is measured in. N = −174 dBm/Hz + NF + 10·log₁₀ B.' },
      { kind: 'number', key: 'floor', symbol: 'N_in', label: 'Input noise floor', suffix: 'dBm', min: -300, max: 60, visible: (s) => s.noiseFrom === 'level', help: 'Input-referred noise power in the channel bandwidth.' },
    ],
  },
  {
    kind: 'section',
    title: 'Receive band',
    fields: [
      { kind: 'toggle', key: 'useBand', label: 'Check a band', on: 'Yes', off: 'No', help: 'Flags every product that lands inside a band you care about (your own receive channel, a protected service).' },
      { kind: 'number', key: 'bandLo', symbol: 'f_lo', label: 'Band from', units: U_FREQ, unitKey: 'bandLoUnit', min: 0, max: 1e12, visible: (s) => s.useBand },
      { kind: 'number', key: 'bandHi', symbol: 'f_hi', label: 'Band to', units: U_FREQ, unitKey: 'bandHiUnit', min: 1, max: 1e12, visible: (s) => s.useBand },
    ],
  },
];

function finite(name: string, v: unknown): number {
  if (typeof v !== 'number' || !Number.isFinite(v)) throw new InputError(`${name} is not a number.`, [`${name} needs a finite number.`]);
  return v;
}

const IM3_WHY = 'A slightly non-linear amplifier mixes two tones into new products. The third-order ones at 2f₁ − f₂ and 2f₂ − f₁ grow three times as fast as the tones (3 dB per dB), so their distance below the tones shrinks by 2 dB for every 1 dB of drive:';

export function compute(st: ImdState): CalcReport {
  try {
    return run(st);
  } catch (e) {
    return { ...errorReport(ID, e), solveFor: st.solveFor };
  }
}

function run(st: ImdState): CalcReport {
  const s: ImdState = { ...st };
  const solving = s.solveFor;
  if (!['im3', 'ip3', 'pin'].includes(solving)) throw new InputError(`Unknown solve-for choice "${String(solving)}".`, ['Click ◎ beside the IM3 level, the third-order intercept or the input power.']);
  if (s.ipRef !== 'in' && s.ipRef !== 'out') throw new InputError('The intercepts must be given at the input or at the output.', ['Choose where the intercept points are referred to: datasheets of amplifiers usually give OIP3, receivers and mixers IIP3.']);
  const f1 = finite('Tone 1', s.f1);
  const f2 = finite('Tone 2', s.f2);
  const g = finite('Gain', s.gain);
  if (!(f1 > 0) || !(f2 > 0)) throw new InputError('Both tone frequencies must be more than 0.', ['The products fall at sums and differences of the two tone frequencies, so both need a real, positive frequency.']);
  if (Math.abs(f1 - f2) <= 1e-12 * Math.max(f1, f2))
    throw new InputError(`The two tones must have different frequencies (both are ${fF(f1)}).`, ['Intermodulation is the mixing of two different frequencies. With one tone there are only harmonics, and the third-order products would sit on top of the tone itself.', 'To fix it, move one tone; a test usually spaces them by 1 MHz or less, close enough that both pass the same filter.']);
  const noSol = (msg: string, detail: ErrorDetailItem[]) => failReport(ID, msg, detail, { solveFor: solving });

  const toIn = (v: number) => (s.ipRef === 'out' ? v - g : v);
  const fromIn = (v: number) => (s.ipRef === 'out' ? v + g : v);
  const ipName = s.ipRef === 'out' ? 'output third-order intercept' : 'input third-order intercept';
  if (solving !== 'pin') finite('Input per tone', s.pin);
  if (solving !== 'ip3') finite('Third-order intercept', s.ip3);
  // A non-negative IM3 (at or past the intercept) is still solved exactly, so a computed value fed back round-trips;
  // the "at or above the intercept" warning explains that no real device gets there.
  if (solving !== 'im3') finite('IM3 level', s.im3);

  // ── solve (closed-form inverses)
  if (solving === 'ip3') {
    const iip3 = iip3FromTest(s.pin, s.im3);
    const v = fromIn(iip3);
    if (!(v >= LIM.ip[0] && v <= LIM.ip[1]))
      return noSol(`The ${ipName} would be ${dBm(v)}, outside the range this calculator accepts (−100 to +100 dBm).`, [IM3_WHY, { eq: `IIP3 = P_in − IM3/2 = ${dBm(s.pin)} + ${(-s.im3 / 2).toFixed(2)} dB` }, 'To fix it, check the input power and the IM3 level for a slip (IM3 in dBc relative to one tone, per-tone input power).']);
    s.ip3 = v;
  }
  const iip3 = toIn(s.ip3);
  if (solving === 'pin') {
    const p = pinForIm3(iip3, s.im3);
    if (!(p >= LIM.p[0] && p <= LIM.p[1]))
      return noSol(`The input per tone would be ${dBm(p)}, outside the range this calculator accepts (−200 to +60 dBm).`, [IM3_WHY, { eq: `P_in = IIP3 + IM3/2 = ${dBm(iip3)} − ${(-s.im3 / 2).toFixed(2)} dB` }, 'To fix it, check the intercept and the IM3 limit for a slip.']);
    s.pin = p;
  }
  const p = s.pin;
  const d3 = im3Dbc(p, iip3);
  if (solving === 'im3') s.im3 = d3;
  const iip2 = s.useIp2 ? toIn(finite('Second-order intercept', s.ip2)) : null;
  const d2 = iip2 != null ? p - iip2 : null;
  // noise
  let nIn: number;
  if (s.noiseFrom === 'level') nIn = finite('Input noise floor', s.floor);
  else {
    finite('Noise figure', s.nf);
    finite('Noise bandwidth', s.bw);
    if (!(s.nf >= 0)) throw new InputError('Noise figure cannot be negative.', ['A noise figure of 0 dB is a noiseless device; no passive or active device adds negative noise.']);
    if (!(s.bw > 0)) throw new InputError('Noise bandwidth must be more than 0.', ['The noise power grows with the bandwidth it is measured in, N = −174 dBm/Hz + NF + 10·log₁₀ B, so it needs a real bandwidth.']);
    nIn = noiseFloor(s.nf, s.bw);
  }
  if (s.useBand) {
    finite('Band from', s.bandLo);
    finite('Band to', s.bandHi);
    if (!(s.bandHi > s.bandLo)) throw new InputError(`The band’s upper edge (${fF(s.bandHi)}) must be above its lower edge (${fF(s.bandLo)}).`, ['The band is the frequency range checked for products. To fix it, swap the two edges or widen the band.']);
  }

  const pim3 = im3In(p, iip3);
  const pim2 = iip2 != null ? im2In(p, iip2) : null;
  const s3 = sfdr3(iip3, nIn);
  const s2 = iip2 != null ? sfdr2(iip2, nIn) : null;
  const pSfdr = (2 * iip3 + nIn) / 3;
  const p1db = iip3 + P1DB_REL;
  const prods = products(f1, f2, d3, d2);
  const inBand = (f: number) => s.useBand && f >= s.bandLo && f <= s.bandHi;
  const bandHits = prods.filter((x) => x.kind !== 'tone' && inBand(x.f));
  const bandAbove = bandHits.filter((x) => p + x.dbc > nIn);

  const report: CalcReport = { ...emptyReport(ID), solveFor: solving };
  const item = (key: string, label: string, value: number | null, unit: string, display: string, extra: Partial<ResultItem> = {}): ResultItem => ({ key, label, value, unit, display, ...extra });
  const ipSymbol = s.ipRef === 'out' ? 'OIP3' : 'IIP3';
  const all: Record<SolveKey, ResultItem> = {
    im3: item('im3', 'IM3 relative to tone', d3, 'dBc', dBc(d3), { symbol: 'IM3', note: `${dBm(pim3 + g)} at the output` }),
    ip3: item('ip3', s.ipRef === 'out' ? 'Output IP3' : 'Input IP3', s.ip3, 'dBm', dBm(s.ip3), { symbol: ipSymbol, note: s.ipRef === 'out' ? `IIP3 = ${dBm(iip3)}` : `OIP3 = ${dBm(iip3 + g)}` }),
    pin: item('pin', 'Max input per tone', p, 'dBm', dBm(p), { symbol: 'P_in', note: `for IM3 ${dBc(s.im3, 1)} · ${dBm(p + g)} out` }),
  };
  const R: ResultItem[] = [{ ...all[solving], solved: true, primary: true }];
  if (solving !== 'im3') R.push({ ...all.im3, key: 'im3At', primary: false, group: 'Third order' });
  R.push(item('pim3Out', 'IM3 at the output', pim3 + g, 'dBm', dBm(pim3 + g), { symbol: 'P_IM3', primary: true, note: `each of 2f₁−f₂, 2f₂−f₁ · ${dBm(pim3)} input-referred` }));
  R.push(item('sfdr3', 'SFDR (third order)', s3, 'dB', dB(s3), { symbol: 'SFDR₃', primary: true, note: `noise floor ${dBm(nIn, 1)} at the input` }));
  if (s2 != null) R.push(item('sfdr2', 'SFDR (second order)', s2, 'dB', dB(s2), { symbol: 'SFDR₂', group: 'Second order', note: '(IIP2 − N)/2' }));
  R.push(
    item('fLo', 'Lower IM3 frequency', Math.abs(2 * f1 - f2), 'Hz', fF(Math.abs(2 * f1 - f2)), { symbol: '2f₁−f₂', group: 'Third order' }),
    item('fHi', 'Upper IM3 frequency', Math.abs(2 * f2 - f1), 'Hz', fF(Math.abs(2 * f2 - f1)), { symbol: '2f₂−f₁', group: 'Third order' }),
    item('iip3', 'Input IP3', iip3, 'dBm', dBm(iip3), { symbol: 'IIP3', group: 'Third order' }),
    item('oip3', 'Output IP3', iip3 + g, 'dBm', dBm(iip3 + g), { symbol: 'OIP3', group: 'Third order' }),
    item('pim3In', 'IM3 input-referred', pim3, 'dBm', dBm(pim3), { symbol: 'P_IM3,in', group: 'Third order', note: '3·P_in − 2·IIP3' }),
    item('pToneOut', 'Tone at the output', p + g, 'dBm', dBm(p + g), { symbol: 'P_out', group: 'Third order', note: 'per tone, small-signal gain' }),
    item('p1db', 'Input P1dB (estimate)', p1db, 'dBm', dBm(p1db), { symbol: 'IP1dB', group: 'Third order', note: 'IIP3 − 9.6 dB, cubic rule of thumb' }),
  );
  if (iip2 != null && pim2 != null && d2 != null) {
    R.push(
      item('im2', 'IM2 relative to tone', d2, 'dBc', dBc(d2), { symbol: 'IM2', group: 'Second order', note: 'f₂ − f₁ and f₁ + f₂' }),
      item('pim2Out', 'IM2 at the output', pim2 + g, 'dBm', dBm(pim2 + g), { symbol: 'P_IM2', group: 'Second order', note: `${dBm(pim2)} input-referred` }),
      item('iip2', 'Input IP2', iip2, 'dBm', dBm(iip2), { symbol: 'IIP2', group: 'Second order' }),
      item('oip2', 'Output IP2', iip2 + g, 'dBm', dBm(iip2 + g), { symbol: 'OIP2', group: 'Second order' }),
      item('fDiff', 'Difference frequency', Math.abs(f2 - f1), 'Hz', fF(Math.abs(f2 - f1)), { symbol: 'f₂−f₁', group: 'Second order' }),
      item('fSum', 'Sum frequency', f1 + f2, 'Hz', fF(f1 + f2), { symbol: 'f₁+f₂', group: 'Second order' }),
    );
  }
  R.push(
    item('nIn', 'Input noise floor', nIn, 'dBm', dBm(nIn), { symbol: 'N_in', group: 'Dynamic range', note: s.noiseFrom === 'nf' ? `−174 + ${s.nf} dB + 10·log₁₀(${si(s.bw, 'Hz', 3)})` : 'typed' }),
    item('pSfdr', 'Input at SFDR', pSfdr, 'dBm', dBm(pSfdr), { symbol: 'P_in,SFDR', group: 'Dynamic range', note: 'IM3 at the noise floor' }),
    item('margin', 'IM3 above noise', pim3 - nIn, 'dB', dB(pim3 - nIn), { group: 'Dynamic range', tone: pim3 > nIn ? 'warn' : '', note: pim3 > nIn ? 'products visible above the floor' : 'products hidden in the noise' }),
  );
  if (s.useBand) R.push(item('inBand', 'Products in the band', bandHits.length, '', `${bandHits.length}${bandAbove.length ? ` (${bandAbove.length} above noise)` : ''}`, { group: 'Dynamic range', tone: bandAbove.length ? 'fail' : bandHits.length ? 'warn' : 'pass', note: `${fF(s.bandLo)} – ${fF(s.bandHi)}` }));
  report.results = R;
  if (s.useBand) report.status = bandAbove.length ? { text: 'PRODUCTS IN BAND', tone: 'fail' } : bandHits.length ? { text: 'IN BAND, BELOW NOISE', tone: 'warn' } : { text: 'BAND CLEAR', tone: 'pass' };

  // ── warnings and notes
  const W = report.warnings;
  if (p > p1db - 3) W.push(`Each tone (${dBm(p)}) is within 3 dB of the estimated 1 dB compression point (${dBm(p1db)}): the slope-3 extrapolation no longer holds and IM3 will be higher than shown. Measure intercepts with IM3 at −40 dBc or lower.`);
  if (d3 >= 0) W.push('The input is at or above the intercept: the IM3 products would be as large as the tones, which a real device never reaches. The intercept is an extrapolation; reduce the input power.');
  const rel = Math.abs(f2 - f1) / Math.min(f1, f2);
  if (rel > 0.5) W.push(`The tones are far apart (${fF(Math.abs(f2 - f1))}): a real device’s gain and IP3 differ at each frequency, and the 2f₁ − f₂ products may fall outside its band. Two-tone tests use a spacing well inside the passband.`);
  if (s.useBand && bandAbove.length) W.push(`${bandAbove.map((x) => `${x.name} (${fF(x.f)}, ${dBm(p + x.dbc + g, 1)})`).join(', ')} ${bandAbove.length > 1 ? 'land' : 'lands'} in the band above the noise floor. Filter the tones before this stage, raise the intercept, or lower the drive.`);
  report.notes.push('Levels follow the memoryless power-series model: IM3 slope 3, IM2 slope 2, harmonics 6.0 dB (2nd) and 9.5 dB (3rd) below the corresponding IM products. Real devices deviate near compression and where memory effects matter.');
  report.notes.push('Per-tone powers: the total input of the two tones is 3 dB higher.');

  report.summary = `Two tones ${dBm(p, 1)} at ${fF(f1)} and ${fF(f2)} · IIP3 ${dBm(iip3, 1)} → IM3 ${dBc(d3, 1)} · SFDR ${dB(s3, 1)}`;
  report.details = { iip3, oip3: iip3 + g, iip2, pim3, pim2, d3, d2, nIn, sfdr3: s3, sfdr2: s2, pSfdr, p1db, products: prods, pin: p, gain: g };
  report.tables = [productTable(prods, p, g, nIn, inBand, s.useBand)];
  report.graphs = graphs(p, g, iip3, iip2, nIn, pSfdr);
  return report;
}

const KIND: Record<string, string> = { tone: 'tone', im2: 'IM2', hd2: '2nd harmonic', im3: 'IM3', im3sum: 'IM3 (sum)', hd3: '3rd harmonic' };

function productTable(prods: Product[], p: number, g: number, nIn: number, inBand: (f: number) => boolean, useBand: boolean): TableSpec {
  const rows = prods.map((x) => ({ name: x.name, kind: KIND[x.kind], order: x.order, f: x.f, out: p + x.dbc + g, dbc: x.dbc, band: useBand ? (inBand(x.f) ? 'yes' : '') : '' }));
  const t: TableSpec = {
    id: 'products',
    title: 'Products up to third order',
    columns: [
      { key: 'name', label: 'Product', align: 'left' },
      { key: 'kind', label: 'Type', align: 'left' },
      { key: 'order', label: 'Order' },
      { key: 'f', label: 'Frequency', unit: 'Hz' },
      { key: 'out', label: 'Output', unit: 'dBm' },
      { key: 'dbc', label: 'Relative', unit: 'dBc' },
      ...(useBand ? [{ key: 'band', label: 'In band' }] : []),
    ],
    rows,
    display: rows.map((r) => ({ name: r.name, kind: r.kind, order: String(r.order), f: fF(r.f), out: r.out.toFixed(2), dbc: r.dbc.toFixed(2), band: r.band })),
    note: `Levels at the output for the per-tone input and gain above. Harmonics are relative to the two-tone drive.${useBand ? ' Red: product in the band above the noise floor; yellow: in the band but below it.' : ''}`,
  };
  if (useBand) t.rowTones = prods.map((x) => (x.kind !== 'tone' && inBand(x.f) ? (p + x.dbc > nIn ? 'fail' : 'warn') : ''));
  return t;
}

function graphs(p: number, g: number, iip3: number, iip2: number | null, nIn: number, pSfdr: number): GraphSpec[] {
  const top = Math.max(iip3, iip2 ?? -Infinity, p) + 10;
  const bot = Math.min(nIn - 10, p - 10, pSfdr - 10);
  const xs = Array.from({ length: 241 }, (_, i) => bot + ((top - bot) * i) / 240);
  const yMin = nIn + g - 20;
  const clampY = (v: number) => Math.max(v, yMin);
  // a product line starts where it rises above the bottom of the plot (no flat clamped stretch)
  const from = (x0: number) => [x0, ...xs.filter((x) => x > x0)];
  const x3 = from(Math.min(top, Math.max(bot, (yMin - g + 2 * iip3) / 3)));
  const series = [
    { label: 'Fundamental (slope 1)', x: xs, y: xs.map((x) => x + g), axis: 'o', width: 2.2, color: '#1f4e5f' },
    { label: 'IM3 (slope 3)', x: x3, y: x3.map((x) => clampY(im3In(x, iip3) + g)), axis: 'o', width: 2.2, color: '#c47b17' },
  ];
  if (iip2 != null) {
    const x2 = from(Math.min(top, Math.max(bot, (yMin - g + iip2) / 2)));
    series.push({ label: 'IM2 (slope 2)', x: x2, y: x2.map((x) => clampY(im2In(x, iip2) + g)), axis: 'o', width: 1.6, color: '#6b5b95' });
  }
  const markers = [
    { x: iip3, y: iip3 + g, axis: 'o', label: `IIP3 ${iip3.toFixed(1)}` },
    { x: p, y: p + g, axis: 'o', label: `tone ${(p + g).toFixed(1)} dBm` },
    { x: p, y: clampY(im3In(p, iip3) + g), axis: 'o', label: `IM3 ${(im3In(p, iip3) + g).toFixed(1)} dBm`, color: '#c47b17' },
  ];
  if (iip2 != null) markers.push({ x: iip2, y: iip2 + g, axis: 'o', label: `IIP2 ${iip2.toFixed(1)}`, color: '#6b5b95' });
  const g1: GraphSpec = {
    id: 'intercept',
    title: 'Output vs input power',
    subtitle: 'Extrapolated tone and product lines meeting at the intercepts',
    x: { label: 'Input power per tone', unit: 'dBm' },
    y: [{ id: 'o', label: 'Output power', unit: 'dBm', min: yMin }],
    series,
    hlines: [{ value: nIn + g, label: 'noise floor', axis: 'o', color: '#8b1e1e', dash: [6, 4] }],
    vlines: [{ value: p, label: `P_in ${p.toFixed(1)} dBm`, color: '#4f8a8b' }, { value: pSfdr, label: 'SFDR drive', color: '#9a8f7a', dash: [3, 3] }],
    markers,
    legend: 'below',
  };
  // signal to (noise + IM3) in the IM3 channel
  const sinad = xs.map((x) => x - 10 * Math.log10(10 ** (nIn / 10) + 10 ** (im3In(x, iip3) / 10)));
  let best = 0;
  sinad.forEach((v, i) => (v > sinad[best] ? (best = i) : 0));
  const sinadAt = p - 10 * Math.log10(10 ** (nIn / 10) + 10 ** (im3In(p, iip3) / 10));
  const g2: GraphSpec = {
    id: 'ratio',
    title: 'Tone to noise + IM3',
    subtitle: 'Ratio of a tone to the noise plus IM3 power in one channel; peaks near the SFDR drive',
    x: { label: 'Input power per tone', unit: 'dBm' },
    y: [{ id: 'r', label: 'Ratio', unit: 'dB', min: Math.floor((sinad[best] - 90) / 10) * 10, max: Math.ceil((sinad[best] + 30) / 10) * 10 }],
    series: [
      { label: 'Tone / (N + IM3)', x: xs, y: sinad, axis: 'r', width: 2.2, color: '#1f4e5f' },
      { label: 'Tone / IM3', x: xs, y: xs.map((x) => -im3Dbc(x, iip3)), axis: 'r', width: 1.2, color: '#c47b17', dash: [5, 3] },
      { label: 'Tone / N', x: xs, y: xs.map((x) => x - nIn), axis: 'r', width: 1.2, color: '#9a8f7a', dash: [5, 3] },
    ],
    vlines: [{ value: p, label: `P_in ${p.toFixed(1)} dBm`, color: '#4f8a8b' }],
    markers: [{ x: p, y: sinadAt, axis: 'r', label: `${sinadAt.toFixed(1)} dB` }, { x: xs[best], y: sinad[best], axis: 'r', label: `best ${sinad[best].toFixed(1)} dB`, color: '#2f7d4f' }],
    legend: 'below',
  };
  return [g1, g2];
}

export const def: CalcDef<ImdState> = {
  id: ID,
  version: '0.1.0',
  method: 'Memoryless power series: P_IM3 = 3·P_in − 2·IIP3, P_IM2 = 2·P_in − IIP2, harmonics −6.02 dB (2nd vs IM2) and −9.54 dB (3rd vs IM3), OIP = IIP + G; IIP3 from a two-tone test = P_in − IM3(dBc)/2; SFDR₃ = ⅔(IIP3 − N), SFDR₂ = ½(IIP2 − N), N = −174 dBm/Hz + NF + 10 log B (Razavi, RF Microelectronics, 2012, §2.2; Pozar, Microwave Engineering, 2012, §10.2); P1dB ≈ IIP3 − 9.6 dB as a cubic estimate.',
  fields,
  defaults,
  solve: {
    options: [
      { key: 'im3', label: 'IM3 level' },
      { key: 'ip3', label: 'IP3 from a two-tone test' },
      { key: 'pin', label: 'Max input per tone' },
    ],
    default: 'im3',
    analysis: 'im3',
  },
  load: (raw) => {
    const d = defaults();
    if (!raw || typeof raw !== 'object') return d;
    const s = { ...d, ...(raw as object) } as ImdState;
    if (!['im3', 'ip3', 'pin'].includes(s.solveFor)) s.solveFor = 'im3';
    if (s.ipRef !== 'in' && s.ipRef !== 'out') s.ipRef = 'out';
    if (s.noiseFrom !== 'nf' && s.noiseFrom !== 'level') s.noiseFrom = 'nf';
    s.useIp2 = !!s.useIp2;
    s.useBand = !!s.useBand;
    for (const k of Object.keys(d) as (keyof ImdState)[]) if (typeof d[k] === 'number' && (typeof s[k] !== 'number' || !Number.isFinite(s[k] as number))) (s as any)[k] = d[k];
    return s;
  },
  compute,
  examples: [
    { id: 'default', label: 'Gain block, OIP3 +30 dBm: two −20 dBm tones at 100/101 MHz', state: defaults() },
    { id: 'two-tone-test', label: 'Two-tone test: −10 dBm tones, IM3 −52 dBc → OIP3', state: { ...defaults(), solveFor: 'ip3', ipRef: 'out', f1: 2.44e9, f1Unit: 'GHz', f2: 2.441e9, f2Unit: 'GHz', pin: -10, gain: 15, im3: -52, useIp2: false, noiseFrom: 'nf', nf: 2, bw: 20e6, bwUnit: 'MHz', useBand: false } },
    { id: 'mixer-limit', label: 'Mixer, IIP3 +5 dBm: largest tones for −70 dBc', state: { ...defaults(), solveFor: 'pin', ipRef: 'in', f1: 900e6, f1Unit: 'MHz', f2: 900.2e6, f2Unit: 'MHz', gain: -7, ip3: 5, im3: -70, useIp2: false, noiseFrom: 'nf', nf: 8, bw: 200e3, bwUnit: 'kHz', useBand: false } },
    { id: 'fm-im2-dab', label: 'Wideband front end: two FM stations, IM2 sum lands in band III', state: { ...defaults(), solveFor: 'im3', ipRef: 'in', f1: 90.2e6, f1Unit: 'MHz', f2: 104.6e6, f2Unit: 'MHz', pin: -20, gain: 15, ip3: 5, useIp2: true, ip2: 35, noiseFrom: 'nf', nf: 4, bw: 1.536e6, bwUnit: 'MHz', useBand: true, bandLo: 174e6, bandLoUnit: 'MHz', bandHi: 240e6, bandHiUnit: 'MHz' } },
    { id: 'hf-sfdr', label: 'HF receiver, IIP3 +25 dBm, NF 10 dB in 2.4 kHz: SFDR', state: { ...defaults(), solveFor: 'im3', ipRef: 'in', f1: 7.05e6, f1Unit: 'MHz', f2: 7.052e6, f2Unit: 'MHz', pin: -30, gain: 0, ip3: 25, useIp2: false, noiseFrom: 'nf', nf: 10, bw: 2400, bwUnit: 'kHz', useBand: true, bandLo: 7.0e6, bandLoUnit: 'MHz', bandHi: 7.2e6, bandHiUnit: 'MHz' } },
  ],
};
