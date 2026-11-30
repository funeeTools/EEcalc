import { describe, expect, it } from 'vitest';
import { def, dhms, spec } from '@/calculators/time-units/def';
import { converterSuite, val } from './conv-kit-suite';

const run = (given: string, x: number) => def.compute({ ...def.defaults(), given, [given]: x });

// published lines (1 from = factor to), typed from the SP 811 table, not from the page's unit list
converterSuite(spec, def, [
  { source: 'NIST SP 811 App. B.9', from: 'd', to: 's', factor: 86400.0, exact: true },
  { source: 'NIST SP 811 App. B.9', from: 'h', to: 's', factor: 3600.0, exact: true },
  { source: 'NIST SP 811 App. B.9', from: 'min', to: 's', factor: 60, exact: true },
  { source: 'NIST SP 811 App. B.9', from: 'year', to: 's', factor: 31536000.0, exact: true },
]);

describe('time units', () => {
  it('NIST SP 811 App. B.9 (Time): min 6.0 E+01 s, h 3.6 E+03 s, d 8.64 E+04 s, year (365 d) 3.1536 E+07 s, all exact', () => {
    expect(val(run('min', 1), 's')).toBe(60);
    expect(val(run('h', 1), 's')).toBe(3600);
    expect(val(run('d', 1), 's')).toBe(86400);
    expect(val(run('year', 1), 's')).toBe(31536000);
    expect(val(run('julian', 1), 'd')).toBe(365.25); // IAU Julian year
    expect(val(run('week', 1), 'h')).toBe(168);
  });

  it('matches the independent Python reference', () => {
    expect(val(run('MHz', 16), 'ns')).toBeCloseTo(62.5, 12);
    expect(val(run('h', 1000), 'd')).toBeCloseTo(41.666666666666664, 12);
    expect(val(run('ms', 20), 'Hz')).toBeCloseTo(50, 12);
    expect(val(run('ms', 20), 'omega')).toBeCloseTo(314.1592653589793, 10);
  });

  it('days–hours–minutes–seconds text', () => {
    expect(dhms(1e6)).toBe('11 d 13 h 46 min 40 s');
    expect(dhms(3725.5)).toBe('1 h 02 min 05.5 s');
    expect(dhms(59.25)).toBe('59.25 s');
    expect(run('s', 1e6).results[0].display).toBe('11 d 13 h 46 min 40 s');
    expect(run('ms', 20).results[0].display).toBe('20 ms');
    expect(run('julian', 1e3).results[0].display).toBe('1000 a');
  });

  it('frequency ↔ period: 0 s has infinite frequency; tiny values are refused with a reason', () => {
    expect(val(run('s', 0), 'Hz')).toBeNull();
    expect(run('Hz', 0).results[0].display).toBe('∞ s');
    expect(run('ps', 1e-6).error).toBe('The time (10⁻⁶ ps) is below the smallest non-zero time this page converts (0.001 ps).');
    expect(run('Hz', 1e-15).error).toBe('The frequency (10⁻¹⁵ Hz) is below the smallest non-zero frequency this page converts (10⁻¹² Hz).');
  });
});
