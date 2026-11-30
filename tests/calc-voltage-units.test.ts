import { describe, expect, it } from 'vitest';
import { def, spec } from '@/calculators/voltage-units/def';
import { converterSuite, val } from './conv-kit-suite';

const run = (given: string, x: number) => def.compute({ ...def.defaults(), given, [given]: x });

// published lines (1 from = factor to), typed from the SP 811 table, not from the page's unit list
converterSuite(spec, def, [
  { source: 'NIST SP 811 App. B.9', from: 'abvolt', to: 'V', factor: 1e-08, exact: true },
  { source: 'NIST SP 811 App. B.9', from: 'statvolt', to: 'V', factor: 299.7925, digits: 7 },
]);

describe('voltage units', () => {
  it('NIST SP 811 App. B.9: abvolt = 1.0 E−08 V (exact), statvolt = 2.997 925 E+02 V', () => {
    expect(val(run('abvolt', 1), 'nV')).toBe(10);
    expect(val(run('statvolt', 1), 'V')! / 299.7925).toBeCloseTo(1, 6);
  });

  it('matches the independent Python reference', () => {
    expect(val(run('statvolt', 1), 'V')).toBe(299.792458);
    expect(val(run('V', 3.3), 'dbu')).toBeCloseTo(12.588766293721312, 11);
    expect(val(run('uV', 100), 'dbv')).toBeCloseTo(-80, 12);
    expect(val(run('kV', -15), 'V')).toBe(-15000);
  });

  it('level relations: dBµV = dBV + 120, dBu = dBV + 2.2185 (0.7746 V ≈ 0 dBu)', () => {
    const r = run('V', 0.25);
    expect(val(r, 'dbuv')! - val(r, 'dbv')!).toBeCloseTo(120, 12);
    expect(val(r, 'dbu')! - val(r, 'dbv')!).toBeCloseTo(2.2184874961635637, 12);
    expect(Math.abs(val(run('V', Math.sqrt(0.6)), 'dbu')!)).toBeLessThan(1e-12);
  });

  it('zero voltage: levels null with −∞ text; out of range refused', () => {
    const r = run('V', 0);
    expect(val(r, 'dbv')).toBeNull();
    expect(r.results.find((x) => x.key === 'dbu')!.display).toBe('−∞ dBu (zero voltage)');
    expect(run('MV', 2000).error).toBe('Voltage (2000 MV) is beyond the largest size this page converts (1000 MV either way).');
  });
});
