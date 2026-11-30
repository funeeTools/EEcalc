/**
 * Data rate unit converter — calculator definition. DOM-free.
 *
 * Every row is an exact multiple of the bit per second: SI prefixes are powers of 10, IEC binary prefixes powers
 * of 2, and a byte (octet) is 8 bits. A transfer-time helper divides a file size by the rate.
 * Sources:
 *   BIPM SI Brochure, 9th ed. 2019, Table 7 and §3: SI prefixes are powers of ten only and must not be used for
 *     powers of two; the binary prefixes kibi … are defined by the IEC.
 *   IEC 80000-13:2008 (and IEC 60027-2), clause 4: Ki = 2¹⁰, Mi = 2²⁰, Gi = 2³⁰, Ti = 2⁴⁰; bit (bit), byte (B) = octet
 *     = 8 bit in the usual sense. NIST SP 811 (2008) reference [5] note quotes the same prefixes
 *     (“1 KiB = 2¹⁰ B = 1024 B”).
 */

import type { CalcDef, CalcReport, ResultItem } from '@/core/calc/types';
import { InputError, errorReport } from '@/core/calc/types';
import type { FieldSpec } from '@/core/form/form';
import { type ConverterSpec, type ConvState, fmtNum, logGraph, makeConverterDef, siText } from '../resistance-units/kit';

export const ID = 'unit-conversion/data-rate-units';

const KI = 1024;
const MI = KI * KI;
const GI = MI * KI;
const TI = GI * KI;

export const spec: ConverterSpec = {
  id: ID,
  version: '0.1.1',
  method:
    'Exact ratios to the bit per second: SI prefixes are powers of 10 (BIPM SI Brochure 9th ed. Table 7), IEC binary prefixes Ki = 2¹⁰, Mi = 2²⁰, Gi = 2³⁰, Ti = 2⁴⁰ (IEC 80000-13:2008), 1 byte = 8 bits. Transfer time t = 8 × size / (rate × efficiency).',
  quantity: 'Data rate',
  symbol: 'R',
  base: 'bit/s',
  units: [
    { key: 'bps', sym: 'bit/s', name: 'Bits per second', m: 1, help: 'The base unit here: one binary digit per second. Not the same as baud (symbols per second) unless each symbol carries one bit.' },
    { key: 'kbps', sym: 'kbit/s', name: 'Kilobits per second', m: 1, e: 3, help: '1 kbit/s = 1000 bit/s (SI prefix, power of ten). UART, I²C and CAN rates.' },
    { key: 'Mbps', sym: 'Mbit/s', name: 'Megabits per second', m: 1, e: 6, help: '1 Mbit/s = 10⁶ bit/s. Ethernet, USB and internet plans are quoted in decimal Mbit/s.' },
    { key: 'Gbps', sym: 'Gbit/s', name: 'Gigabits per second', m: 1, e: 9, help: '1 Gbit/s = 10⁹ bit/s. Serial links (PCIe lane, SerDes) and Gigabit Ethernet line rates.' },
    { key: 'Tbps', sym: 'Tbit/s', name: 'Terabits per second', m: 1, e: 12, help: '1 Tbit/s = 10¹² bit/s. Backbone and optical links.' },
    { key: 'Bps', sym: 'B/s', name: 'Bytes per second', m: 8, help: '1 B/s = 8 bit/s (one byte or octet of 8 bits per second).', note: '8 bit' },
    { key: 'kBps', sym: 'kB/s', name: 'Kilobytes per second', m: 8, e: 3, help: '1 kB/s = 1000 B/s = 8000 bit/s (SI prefix).' },
    { key: 'MBps', sym: 'MB/s', name: 'Megabytes per second', m: 8, e: 6, help: '1 MB/s = 10⁶ B/s = 8 Mbit/s. Storage and flash throughput is often quoted this way.' },
    { key: 'GBps', sym: 'GB/s', name: 'Gigabytes per second', m: 8, e: 9, help: '1 GB/s = 10⁹ B/s = 8 Gbit/s. Memory and NVMe bandwidth.' },
    { key: 'Kibps', sym: 'Kibit/s', name: 'Kibibits per second', m: KI, help: '1 Kibit/s = 2¹⁰ bit/s = 1024 bit/s (IEC 80000-13 binary prefix).', note: 'binary' },
    { key: 'Mibps', sym: 'Mibit/s', name: 'Mebibits per second', m: MI, help: '1 Mibit/s = 2²⁰ bit/s = 1 048 576 bit/s (IEC 80000-13).', note: 'binary' },
    { key: 'Gibps', sym: 'Gibit/s', name: 'Gibibits per second', m: GI, help: '1 Gibit/s = 2³⁰ bit/s = 1 073 741 824 bit/s (IEC 80000-13).', note: 'binary' },
    { key: 'KiBps', sym: 'KiB/s', name: 'Kibibytes per second', m: 8 * KI, help: '1 KiB/s = 1024 B/s = 8192 bit/s. What many operating systems show as “KB/s”.', note: 'binary' },
    { key: 'MiBps', sym: 'MiB/s', name: 'Mebibytes per second', m: 8 * MI, help: '1 MiB/s = 2²⁰ B/s = 8 388 608 bit/s. What many file managers show as “MB/s”.', note: 'binary' },
    { key: 'GiBps', sym: 'GiB/s', name: 'Gibibytes per second', m: 8 * GI, help: '1 GiB/s = 2³⁰ B/s = 8 589 934 592 bit/s.', note: 'binary' },
  ],
  sections: [
    { title: 'Bits per second (SI)', units: ['bps', 'kbps', 'Mbps', 'Gbps', 'Tbps'] },
    { title: 'Bytes per second (SI)', units: ['Bps', 'kBps', 'MBps', 'GBps'] },
    { title: 'Binary prefixes (IEC)', units: ['Kibps', 'Mibps', 'Gibps', 'KiBps', 'MiBps', 'GiBps'] },
  ],
  range: { hi: 1e16 },
  limitNote:
    'Data rates are converted from 0 up to 10¹⁶ bit/s (10 Pbit/s). Anything larger is almost always a typing slip.',
  defaults: { given: 'Mbps', value: 100 },
  examples: [],
  primary: ['MBps', 'MiBps'],
  handover: ['Mbps', 'MBps'],
  summary: ['Mbps', 'MBps', 'MiBps'],
  ticks: [
    [1, 'bit/s'],
    [1e3, 'kbit/s'],
    [1e6, 'Mbit/s'],
    [1e9, 'Gbit/s'],
    [1e12, 'Tbit/s'],
  ],
  scale: [0, 13],
  part: 'none',
  readout: ['kbps', 'Mbps', 'Gbps', 'MBps', 'MiBps', 'Mibps'],
};

const kit = makeConverterDef(spec);

/** File sizes in bytes: SI and IEC binary prefixes. */
export const U_SIZE: Record<string, number> = { B: 1, kB: 1e3, MB: 1e6, GB: 1e9, TB: 1e12, KiB: KI, MiB: MI, GiB: GI, TiB: TI };

export type DataRateState = ConvState & { size: number; sizeUnit: string; eff: number };

const XFER = 'Transfer time';

const transferFields: FieldSpec = {
  kind: 'section',
  title: XFER,
  fields: [
    {
      kind: 'number',
      key: 'size',
      symbol: 'D',
      label: 'File size',
      units: U_SIZE,
      unitKey: 'sizeUnit',
      defaultUnit: 'GB',
      unitFamily: 'none',
      min: 1,
      max: 1e18,
      limitNote: 'The file size runs from 1 byte to 10¹⁸ bytes (1 EB).',
      help: 'Amount of data to move. kB, MB, GB, TB are decimal (10³ …); KiB, MiB, GiB, TiB are binary (2¹⁰ …). Operating systems often show binary sizes with the decimal symbols.',
    },
    {
      kind: 'number',
      key: 'eff',
      symbol: 'η',
      label: 'Link efficiency',
      suffix: '%',
      min: 1,
      max: 100,
      limitNote: 'The share of the line rate that carries your data, from 1 % to 100 %.',
      help: 'Share of the rate that carries payload after line coding, framing and protocol overhead (8b/10b coding alone leaves 80 %). 100 % gives the ideal time.',
    },
  ],
};

/** Human-readable duration: s below a minute, then min, h, days. */
export function durationText(t: number): string {
  if (!Number.isFinite(t)) return '∞';
  if (t < 60) return siText(t, 's', 4);
  if (t < 3600) return `${fmtNum(t / 60, 4)} min`;
  if (t < 86400 * 2) return `${fmtNum(t / 3600, 4)} h`;
  return `${fmtNum(t / 86400, 4)} days`;
}

function compute(s: DataRateState): CalcReport {
  try {
    const size = s.size;
    const eff = s.eff;
    if (typeof size !== 'number' || !Number.isFinite(size) || size < 1 || size > 1e18)
      throw new InputError('File size must be between 1 byte and 10¹⁸ bytes.', ['The transfer time divides the file size by the data rate, so the size must be a positive number of bytes.', 'Enter the size with its unit (for example 4.7 GB or 700 MiB).']);
    if (typeof eff !== 'number' || !Number.isFinite(eff) || eff < 1 || eff > 100)
      throw new InputError(`Link efficiency (${Number.isFinite(eff) ? fmtNum(eff, 4) + ' %' : 'not a number'}) must be between 1 % and 100 %.`, [
        'The efficiency is the share of the line rate that carries your data after coding and protocol overhead. It cannot exceed 100 %.',
        'Use 100 % for the ideal time, or the payload share of your link (80 % for 8b/10b coding).',
      ]);
    const r = kit.compute(s);
    if (!r.ok) return r;
    const R = (r.details as { main: number }).main;
    const bits = size * 8;
    const rEff = (R * eff) / 100;
    const t = rEff > 0 ? bits / rEff : null;
    const unitName = s.sizeUnit && U_SIZE[s.sizeUnit] ? s.sizeUnit : 'GB';
    const sizeTxt = `${fmtNum(size / U_SIZE[unitName], 6)} ${unitName}`;
    const items: ResultItem[] = [
      { key: 'tXfer', label: 'Transfer time', symbol: 't', value: t, unit: 's', display: t === null ? '∞ (rate is 0)' : durationText(t), primary: true, note: `${sizeTxt} at ${eff === 100 ? 'the full rate' : fmtNum(eff, 4) + ' % of the rate'}` },
      { key: 'tXferS', label: 'Transfer time in seconds', symbol: 't', value: t, unit: 's', display: t === null ? '∞ s' : `${fmtNum(t, 8)} s`, group: XFER },
      { key: 'bits', label: 'File size in bits', symbol: 'D', value: bits, unit: 'bit', display: `${fmtNum(bits, 12)} bit`, group: XFER, note: '8 bit per byte' },
      { key: 'payload', label: 'Payload rate', symbol: 'R_eff', value: rEff, unit: 'bit/s', display: siText(rEff, 'bit/s', 6), group: XFER, note: 'R × η' },
    ];
    // the transfer time goes right after the SI card
    r.results.splice(1, 0, items[0]);
    r.results.push(...items.slice(1));
    if (rEff > 0) {
      r.graphs = [
        logGraph({
          id: 'xfer',
          title: 'Transfer time against file size at this rate',
          x: { label: 'File size', unit: 'B', from: 1e3, to: 1e13 },
          y: { label: 'Transfer time t', unit: 's' },
          curves: [{ label: `t at ${siText(rEff, 'bit/s', 4)} payload`, f: (b) => (8 * b) / rEff }],
          point: size >= 1e3 && size <= 1e13 ? { x: size, y: t!, label: `${sizeTxt}: ${durationText(t!)}` } : undefined,
        }),
      ];
    } else r.notes.push('A data rate of 0 never finishes a transfer, so the time is infinite and the graph is hidden.');
    if (t !== null && t > 86400 * 365) r.warnings.push(`The transfer would take more than a year (${durationText(t)}). Check the rate unit: bit/s and B/s differ by a factor of 8, kbit/s and Mbit/s by 1000.`);
    return r;
  } catch (e) {
    return errorReport(ID, e);
  }
}

const defaults = (): DataRateState => ({ ...(kit.defaults() as ConvState), size: 4.7e9, sizeUnit: 'GB', eff: 100 });

export const def: CalcDef<DataRateState> = {
  ...(kit as unknown as CalcDef<DataRateState>),
  fields: [...kit.fields, transferFields],
  defaults,
  load: (raw) => {
    const d = defaults();
    const s = { ...d, ...(kit.load!(raw) as ConvState) } as DataRateState;
    const r = (raw ?? {}) as Partial<DataRateState>;
    s.size = typeof r.size === 'number' && Number.isFinite(r.size) ? r.size : d.size;
    s.eff = typeof r.eff === 'number' && Number.isFinite(r.eff) ? r.eff : d.eff;
    s.sizeUnit = typeof r.sizeUnit === 'string' && U_SIZE[r.sizeUnit] ? r.sizeUnit : d.sizeUnit;
    return s;
  },
  compute,
  examples: [
    { id: 'default', label: '4.7 GB over 100 Mbit/s Ethernet (Mbit/s in)', state: defaults() },
    { id: 'usb2', label: 'USB 2.0 line rate 480 Mbit/s, 1 GB (Mbit/s in)', state: { given: 'Mbps', Mbps: 480, size: 1e9, sizeUnit: 'GB', eff: 100 } },
    { id: 'uart', label: 'UART 115 200 bit/s, 8N1 = 80 % (bit/s in)', state: { given: 'bps', bps: 115200, size: 64 * KI, sizeUnit: 'KiB', eff: 80 } },
    { id: 'mibs', label: 'File manager shows 50 MiB/s (MiB/s in)', state: { given: 'MiBps', MiBps: 50, size: 700 * MI, sizeUnit: 'MiB', eff: 100 } },
    { id: 'pcie', label: 'PCIe 3.0 lane 8 Gbit/s, 128b/130b (Gbit/s in)', state: { given: 'Gbps', Gbps: 8, size: 1e9, sizeUnit: 'GB', eff: (128 / 130) * 100 } },
  ],
};
