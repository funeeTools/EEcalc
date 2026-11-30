import { describe, expect, it } from 'vitest';
import { def, spec } from '@/calculators/capacitance-units/def';
import { converterSuite, val } from './conv-kit-suite';

const run = (given: string, x: number) => def.compute({ ...def.defaults(), given, [given]: x });

// published lines (1 from = factor to), typed from the SP 811 table, not from the page's unit list
converterSuite(spec, def, [
  { source: 'NIST SP 811 App. B.9', from: 'abfarad', to: 'F', factor: 1000000000.0, exact: true },
  { source: 'NIST SP 811 App. B.9', from: 'statfarad', to: 'F', factor: 1.11265e-12, digits: 7 },
]);

describe('capacitance units', () => {
  it('NIST SP 811 App. B.9: abfarad = 1.0 E+09 F (exact), statfarad = 1.112 650 E−12 F', () => {
    expect(val(run('F', 1), 'abfarad')).toBe(1e-9);
    expect(val(run('abfarad', 1), 'F')).toBe(1e9);
    expect(val(run('statfarad', 1), 'F')! / 1.11265e-12).toBeCloseTo(1, 6);
  });

  it('matches the independent Python reference', () => {
    expect(val(run('statfarad', 1), 'pF')).toBeCloseTo(1.1126500560536185, 14);
    expect(val(run('nF', 100), 'xc1k')).toBeCloseTo(1591.5494309189537, 9);
    expect(val(run('uF', 0.047), 'nF')).toBe(47);
    expect(val(run('pF', 220), 'uF')).toBe(2.2e-4);
  });

  it('legacy markings: .047 mfd is 47 nF and 220 µµF is 220 pF', () => {
    expect(run('uF', 0.047).results[0].display).toBe('47 nF');
    expect(run('pF', 220).results[0].display).toBe('220 pF');
  });

  it('reactance falls as 1/(2πfC); the 50 Ω frequency is consistent', () => {
    const r = run('nF', 100);
    expect(val(r, 'xc1k')! / val(r, 'xc1M')!).toBeCloseTo(1000, 9);
    expect(1 / (2 * Math.PI * val(r, 'f50')! * 100e-9)).toBeCloseTo(50, 9);
  });

  it('0 F computes (open circuit) with a note and no reactance', () => {
    const r = run('nF', 0);
    expect(r.ok).toBe(true);
    expect(r.notes).toEqual(['A capacitance of 0 has no reactance curve (it is an open circuit at every frequency).']);
    expect(run('nF', -1).error).toBe('Capacitance cannot be negative (−1 nF).');
  });
});
