/**
 * Time unit converter (with frequency ↔ period) — calculator definition. DOM-free. Built on the shared converter kit.
 *
 * Every time row is an exact multiple of the second; the frequency rows are the reciprocal f = 1/T.
 * Sources:
 *   BIPM, The International System of Units (SI Brochure), 9th ed. 2019: second (base unit, §2.3.1), hertz
 *     (Hz = s⁻¹, Table 4), SI prefixes (Table 7), minute = 60 s, hour = 3600 s, day = 86 400 s (Table 8).
 *   NIST SP 811 (2008), Appendix B.9 “Time”: minute 6.0 E+01 s, hour 3.6 E+03 s, day 8.64 E+04 s and
 *     year (365 days) 3.1536 E+07 s, all exact.
 *   Julian year: 365.25 d = 31 557 600 s exactly, symbol a (IAU Style Manual, 1989; from memory, NOTES).
 *   Week: 7 d = 604 800 s (ISO 8601 calendar week; from memory, NOTES).
 */

import { type ConverterSpec, type ConvState, fmtNum, logGraph, makeConverterDef, siText, spanAround } from '../resistance-units/kit';

export const ID = 'unit-conversion/time-units';

const JULIAN = 31_557_600;

/** “1 d 02 h 03 min 04.5 s”: whole days, hours, minutes and decimal seconds (seconds rounded to 1 ns). */
export function dhms(t: number): string {
  const sign = t < 0 ? '−' : '';
  let rest = Math.round(Math.abs(t) * 1e9) / 1e9;
  const d = Math.floor(rest / 86400);
  rest -= d * 86400;
  const h = Math.floor(rest / 3600);
  rest -= h * 3600;
  const m = Math.floor(rest / 60);
  const s = Math.round((rest - m * 60) * 1e9) / 1e9;
  const parts: string[] = [];
  if (d) parts.push(`${d} d`);
  if (d || h) parts.push(`${d ? String(h).padStart(2, '0') : h} h`);
  if (d || h || m) parts.push(`${d || h ? String(m).padStart(2, '0') : m} min`);
  parts.push(`${d || h || m ? (s < 10 ? '0' : '') : ''}${fmtNum(s, 12)} s`);
  return sign + parts.join(' ');
}

export const spec: ConverterSpec = {
  id: ID,
  version: '0.1.1',
  method:
    'Exact multiples of the second: SI prefixes, min = 60 s, h = 3600 s, d = 86 400 s (BIPM SI Brochure 9th ed., Tables 7–8; NIST SP 811 App. B.9), week = 7 d, year = 365 d (SP 811), Julian year = 365.25 d (IAU); frequency f = 1/T in hertz.',
  quantity: 'Time',
  symbol: 'T',
  base: 's',
  recip: { quantity: 'Frequency', symbol: 'f', base: 'Hz' },
  units: [
    { key: 'ps', sym: 'ps', name: 'Picoseconds', m: 1, e: -12, help: '1 ps = 10⁻¹² s. Jitter, rise times of fast logic, skew.' },
    { key: 'ns', sym: 'ns', name: 'Nanoseconds', m: 1, e: -9, help: '1 ns = 10⁻⁹ s. Propagation delays, logic timing.' },
    { key: 'us', sym: 'µs', name: 'Microseconds', m: 1, e: -6, help: '1 µs = 10⁻⁶ s. PWM periods, settling times.' },
    { key: 'ms', sym: 'ms', name: 'Milliseconds', m: 1, e: -3, help: '1 ms = 10⁻³ s. Mains cycles (20 ms at 50 Hz), debounce times.' },
    { key: 's', sym: 's', name: 'Seconds', m: 1, help: 'The SI base unit of time (BIPM SI Brochure, §2.3.1).' },
    { key: 'min', sym: 'min', name: 'Minutes', m: 60, help: '1 min = 60 s exactly (SI Brochure, Table 8; NIST SP 811).', note: 'exact' },
    { key: 'h', sym: 'h', name: 'Hours', m: 3600, help: '1 h = 60 min = 3600 s exactly (SI Brochure, Table 8). Battery capacities are in A·h.', note: 'exact' },
    { key: 'd', sym: 'd', name: 'Days', m: 86400, help: '1 d = 24 h = 86 400 s exactly (SI Brochure, Table 8). A calendar day with a leap second is 86 401 s; this page uses the defined day.', note: 'exact' },
    { key: 'week', sym: 'wk', name: 'Weeks', m: 604800, help: '1 week = 7 d = 604 800 s (calendar week).', note: '7 d' },
    { key: 'year', sym: 'yr', name: 'Years (365 d)', m: 31536000, help: 'Common calendar year of 365 d = 31 536 000 s exactly (NIST SP 811, App. B.9). Used for “per year” ratings such as failure rates.', note: '365 d' },
    { key: 'julian', sym: 'a', name: 'Julian years', m: JULIAN, help: 'Julian year a = 365.25 d = 31 557 600 s exactly, the year of astronomy (IAU) and the average calendar year over leap years (ignoring the Gregorian century rule).', note: '365.25 d' },
    { key: 'THz', sym: 'THz', name: 'Terahertz', m: 1, e: 12, dim: 'recip', help: '1 THz = 10¹² Hz, the frequency of a 1 ps period.' },
    { key: 'GHz', sym: 'GHz', name: 'Gigahertz', m: 1, e: 9, dim: 'recip', help: '1 GHz = 10⁹ Hz, the frequency of a 1 ns period.' },
    { key: 'MHz', sym: 'MHz', name: 'Megahertz', m: 1, e: 6, dim: 'recip', help: '1 MHz = 10⁶ Hz, the frequency of a 1 µs period.' },
    { key: 'kHz', sym: 'kHz', name: 'Kilohertz', m: 1, e: 3, dim: 'recip', help: '1 kHz = 10³ Hz, the frequency of a 1 ms period.' },
    { key: 'Hz', sym: 'Hz', name: 'Hertz', m: 1, dim: 'recip', help: 'Frequency f = 1/T. The SI unit: 1 Hz = 1 s⁻¹, one cycle per second (BIPM SI Brochure, Table 4).' },
    { key: 'mHz', sym: 'mHz', name: 'Millihertz', m: 1, e: -3, dim: 'recip', help: '1 mHz = 10⁻³ Hz, the frequency of a 1000 s period.' },
  ],
  sections: [
    { title: 'Time', units: ['ps', 'ns', 'us', 'ms', 's'] },
    { title: 'Longer units', units: ['min', 'h', 'd', 'week', 'year', 'julian'] },
    { title: 'Frequency (1/T)', units: ['THz', 'GHz', 'MHz', 'kHz', 'Hz', 'mHz'] },
  ],
  range: { lo: 1e-15, hi: 1e12 },
  limitNote: 'Time is taken as a duration from 0 up to 10¹² s (about 31 700 years), and frequency up to 10¹⁵ Hz: a period is never negative, and anything larger is almost always a typing slip.',
  defaults: { given: 'ms', value: 20 },
  examples: [
    { id: 'default', label: '20 ms mains period = 50 Hz (ms in)', given: 'ms', value: 20 },
    { id: 'clock', label: '16 MHz clock = 62.5 ns (MHz in)', given: 'MHz', value: 16 },
    { id: 'hours', label: '1000 h battery life in days (h in)', given: 'h', value: 1000 },
    { id: 'seconds', label: '1 000 000 s in d h min s (s in)', given: 's', value: 1e6 },
    { id: 'julian', label: '1 Julian year = 31 557 600 s (a in)', given: 'julian', value: 1 },
  ],
  primary: [],
  handover: ['s', 'ms'],
  cardText: (v, key) => (key === 'siRecip' ? siText(v, 'Hz', 12) : Math.abs(v) < 60 ? siText(v, 's', 12) : Math.abs(v) < 1e9 ? dhms(v) : `${fmtNum(v / JULIAN, 10)} a`),
  ticks: [
    [1e-12, 'ps'],
    [1e-9, 'ns'],
    [1e-6, 'µs'],
    [1e-3, 'ms'],
    [1, 's'],
    [60, 'min'],
    [3600, 'h'],
    [86400, 'd'],
    [JULIAN, 'a'],
  ],
  recipTicks: [
    [1e12, 'THz'],
    [1e9, 'GHz'],
    [1e6, 'MHz'],
    [1e3, 'kHz'],
    [1, 'Hz'],
    [1e-3, 'mHz'],
    [1e-6, 'µHz'],
  ],
  scale: [-12, 8],
  part: 'wave',
  readout: ['ms', 's', 'min', 'Hz', 'kHz'],
  extra: (T, f) => {
    const [from, to] = spanAround(T, 3, 3, 1e-15, 1e12, 1e-3);
    const res = [];
    // the headline card already shows d h min s below 10⁹ s (then Julian years): give the breakdown here only above that
    if (T !== null && T >= 1e9) res.push({ key: 'dhms', label: 'Days, hours, min, s', value: dhms(T), unit: '', display: dhms(T), group: 'Period and frequency' });
    res.push(
      f !== null
        ? { key: 'omega', label: 'Angular frequency', symbol: 'ω', value: 2 * Math.PI * f, unit: 'rad/s', display: siText(2 * Math.PI * f, 'rad/s', 8), group: 'Period and frequency', note: 'ω = 2πf' }
        : { key: 'omega', label: 'Angular frequency', symbol: 'ω', value: null, unit: 'rad/s', display: '∞ rad/s', group: 'Period and frequency', note: 'ω = 2πf' },
    );
    return {
      results: res,
      graphs: [
        logGraph({
          id: 'frequency',
          title: 'Frequency f = 1/T',
          x: { label: 'Period T', unit: 's', from, to },
          y: { label: 'Frequency f', unit: 'Hz' },
          curves: [{ label: 'f = 1/T', f: (t) => 1 / t }],
          point: T !== null && T > 0 ? { x: T, y: 1 / T, label: siText(1 / T, 'Hz', 4) } : undefined,
        }),
      ],
    };
  },
};

export const def = makeConverterDef(spec);
export type TimeState = ConvState;
